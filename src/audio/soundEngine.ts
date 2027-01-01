import { AccessibilitySettings, DestinationId } from '../types/afterthought';
import type { Surface } from '../scene/worlds/types';
import { brookBuffer, fizzBuffer, rainFarBuffer, rainNearBuffer, rainRoofBuffer, stepBuffer, windBuffer } from './foley';

/**
 * Zero-dependency spatial 3D ambient audio engine powered by Web Audio API.
 * Uses HRTF PannerNodes synced to camera position/orientation so sounds shift
 * naturally as users walk around, look toward the ocean, or lie back.
 */
export class SpatialSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private intensityFilter: BiquadFilterNode | null = null;
  private activeDestination: DestinationId | null = null;
  private settings: AccessibilitySettings;
  private cleanupFns: Array<() => void> = [];
  private timers: number[] = [];
  private rainRoofGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkBuffer: AudioBuffer | null = null;
  private lastCaption = '';
  private onCaption: ((caption: string) => void) | null = null;
  private isSheltered = false;
  private windBuf: AudioBuffer | null = null;
  private fizzBuf: AudioBuffer | null = null;
  private brookBuf: AudioBuffer | null = null;
  private brook: Array<{ src: AudioBufferSourceNode; g: GainNode; level: number; rate: number }> = [];
  private rush = 0;
  private submerged = false;
  private hush: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private rainBufs: { far: AudioBuffer; near: AudioBuffer; roof: AudioBuffer } | null = null;
  private steps = new Map<Surface, AudioBuffer[]>();
  private openRain: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private lastPhase = -1;
  private surfOn = false;

  constructor(settings: AccessibilitySettings) {
    this.settings = settings;
  }

  public setCaptionListener(cb: ((caption: string) => void) | null): void {
    this.onCaption = cb;
  }

  private emitCaption(text: string): void {
    if (text === this.lastCaption) return;
    this.lastCaption = text;
    if (this.onCaption) this.onCaption(text);
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.ambienceGain = this.ctx.createGain();
      this.intensityFilter = this.ctx.createBiquadFilter();
      this.intensityFilter.type = 'lowpass';
      this.intensityFilter.frequency.value = 14000;
      this.intensityFilter.Q.value = 0.5;

      this.ambienceGain.connect(this.intensityFilter);
      this.intensityFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(3, false);
      this.pinkBuffer = this.createNoiseBuffer(4, true);
      this.applySettings();

      if (this.activeDestination) {
        const dest = this.activeDestination;
        this.activeDestination = null;
        this.setDestination(dest);
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Browser may require another user gesture
      });
    }
  }

  public updateSettings(next: AccessibilitySettings): void {
    this.settings = next;
    this.applySettings();
  }

  private applySettings(): void {
    if (!this.ctx || !this.masterGain || !this.intensityFilter) return;
    const now = this.ctx.currentTime;
    const targetGain = this.settings.muted ? 0 : this.settings.volume * 0.65;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.14);

    // Sensory intensity softens upper frequencies gently for sensitive listeners
    const cutoff = 1800 + Math.pow(this.settings.sensoryIntensity, 1.4) * 14000;
    this.intensityFilter.frequency.setTargetAtTime(this.submerged ? 420 : cutoff, now, 0.18);
  }

  /** Below the surface everything turns soft, low and close. */
  public setSubmerged(v: boolean): void {
    if (this.submerged === v) return;
    this.submerged = v;
    this.applySettings();
    if (!this.ctx || !this.ambienceGain || !this.masterGain) return;
    const t = this.ctx.currentTime;
    if (v && !this.hush) {
      this.brookBuf ??= brookBuffer(this.ctx);
      const src = this.createLoopSource(this.brookBuf);
      src.playbackRate.value = 0.38;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 520;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.masterGain);
      this.hush = { src, g };
    }
    this.hush?.g.gain.setTargetAtTime(v ? 0.9 : 0, t, 0.25);
    this.emitCaption(v ? 'Muffled water · Slow bubbles · Your own easy breath' : 'Breaking the surface · Open air');
  }

  private breathIn = 0;
  private breathWay: 'off' | 'surface' | 'under' = 'off';

  /**
   * Your own breath in the water: slow and easy at the surface, a little quicker when
   * you swim, and below it a long breath out that leaves as bubbles. Called every frame.
   */
  public breathe(dt: number, way: 'off' | 'surface' | 'under', effort: number): void {
    if (way !== this.breathWay) {
      // Coming up is a fuller breath in; going down starts with a breath out
      const rising = this.breathWay === 'under' && way === 'surface';
      this.breathWay = way;
      this.breathIn = rising ? 0.15 : way === 'under' ? 0.3 : 1.2;
    }
    if (way === 'off' || !this.ctx || this.ctx.state !== 'running' || this.settings.muted || !this.pinkBuffer) return;
    this.breathIn -= dt;
    if (this.breathIn > 0) return;
    const pace = way === 'under' ? 7.2 - effort * 1.2 : 5.8 - effort * 1.7;
    this.breathIn = pace * (0.94 + Math.random() * 0.12);
    const t = this.ctx.currentTime + 0.03;
    const soft = (0.75 + 0.35 * effort) * (0.55 + 0.45 * this.settings.sensoryIntensity);
    if (way === 'surface') {
      const inn = pace * 0.27, out = pace * 0.42;
      this.air(t, inn, [[1250, 1750, 1], [2900, 3700, 0.55]], 0.8 * soft, 0.72);
      this.air(t + inn + 0.25, out, [[820, 560, 1], [1900, 1350, 0.5]], 0.9 * soft, 0.22);
    } else {
      this.bubblesOut(t, 2.5, 0.10 * soft);
      this.air(t + 4.1, 1.5, [[620, 840, 1]], 0.75 * soft, 0.65);
    }
  }

  /** Air through the mouth: noise shaped by it, `peak` = where in the breath it is strongest. */
  private air(t: number, dur: number, bands: number[][], level: number, peak: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    const curve = new Float32Array(48);
    for (let i = 0; i < 48; i++) {
      const x = i / 47;
      const up = x < peak ? x / peak : 1 - (x - peak) / (1 - peak);
      curve[i] = level * Math.pow(Math.sin((up * Math.PI) / 2), 1.7);
    }
    g.gain.setValueCurveAtTime(curve, t, dur);
    for (const [from, to, k] of bands) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.5;
      f.frequency.setValueAtTime(from, t);
      f.frequency.linearRampToValueAtTime(to, t + dur);
      const b = ctx.createGain();
      b.gain.value = k;
      src.connect(f).connect(b).connect(g);
    }
    g.connect(this.masterGain!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
    src.onended = () => g.disconnect();
  }

  private bubblesOut(t: number, dur: number, level: number): void {
    const ctx = this.ctx!;
    const bus = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1500;
    bus.connect(f).connect(this.masterGain!);
    const n = 24;
    for (let i = 0; i < n; i++) {
      const x = Math.pow(i / n, 1.25);
      const at = t + x * dur + Math.random() * 0.07;
      const hz = 170 + Math.random() * 260 + x * 240;
      const len = 0.05 + Math.random() * 0.08;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(hz, at);
      o.frequency.exponentialRampToValueAtTime(hz * (1.5 + Math.random() * 0.6), at + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(level * (1 - 0.6 * x) * (0.5 + Math.random() * 0.8), at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(bus);
      o.start(at);
      o.stop(at + len + 0.01);
      if (i === n - 1) o.onended = () => window.setTimeout(() => f.disconnect(), 400);
    }
  }

  /** The river gets louder and brighter where it runs over stones. */
  public setRush(v: number): void {
    if (!this.ctx || Math.abs(v - this.rush) < 0.03) return;
    this.rush = v;
    const t = this.ctx.currentTime;
    for (const b of this.brook) {
      b.g.gain.setTargetAtTime(b.level * (1 + 1.5 * v), t, 0.6);
      b.src.playbackRate.setTargetAtTime(b.rate * (1 + 0.22 * v), t, 0.6);
    }
  }

  public setSheltered(sheltered: boolean): void {
    if (this.isSheltered === sheltered) return;
    this.isSheltered = sheltered;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rainRoofGain?.gain.setTargetAtTime(sheltered ? 0.85 : 0.05, t, 0.3);
    // Under the roof the street rain is still there, only further away and duller
    this.openRain?.gain.gain.setTargetAtTime(sheltered ? 0.34 : 0.8, t, 0.3);
    this.openRain?.filter.frequency.setTargetAtTime(sheltered ? 2600 : 15000, t, 0.3);
  }

  public updateListener(
    px: number,
    py: number,
    pz: number,
    fx: number,
    fy: number,
    fz: number,
    ux: number,
    uy: number,
    uz: number
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const l = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(px, now, 0.06);
      l.positionY.setTargetAtTime(py, now, 0.06);
      l.positionZ.setTargetAtTime(pz, now, 0.06);
      l.forwardX.setTargetAtTime(fx, now, 0.06);
      l.forwardY.setTargetAtTime(fy, now, 0.06);
      l.forwardZ.setTargetAtTime(fz, now, 0.06);
      l.upX.setTargetAtTime(ux, now, 0.06);
      l.upY.setTargetAtTime(uy, now, 0.06);
      l.upZ.setTargetAtTime(uz, now, 0.06);
    }
  }

  private createNoiseBuffer(durationSeconds: number, pink: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const length = ctx.sampleRate * durationSeconds;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (!pink) {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    // Paul Kellet pink noise approximation for organic wind/rain/waves
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private createPanner(x: number, y: number, z: number, refDistance = 6, maxDistance = 90): PannerNode {
    const panner = this.ctx!.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = 0.9;
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    }
    return panner;
  }

  private createLoopSource(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(0, Math.random() * buffer.duration);
    return src;
  }

  public stopSceneAudio(): void {
    for (const id of this.timers) {
      window.clearTimeout(id);
      window.clearInterval(id);
    }
    this.timers = [];
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {
        // Safe cleanup
      }
    }
    this.cleanupFns = [];
    this.rainRoofGain = null;
    this.openRain = null;
    this.surfOn = false;
    this.lastPhase = -1;
  }

  public setDestination(dest: DestinationId): void {
    if (this.activeDestination === dest && this.cleanupFns.length > 0) return;
    this.activeDestination = dest;
    this.stopSceneAudio();

    if (!this.ctx || !this.ambienceGain || !this.pinkBuffer || !this.noiseBuffer) {
      return;
    }

    switch (dest) {
      case 'starry-hill':
        this.buildStarryHill();
        break;
      case 'morning-beach':
        this.buildBeach(false);
        break;
      case 'sunset-beach':
        this.buildBeach(true);
        break;
      case 'rainy-night':
        this.buildRainyNight();
        break;
      case 'forest-trail':
        this.buildForestTrail();
        break;
      case 'flower-garden':
        this.buildFlowerGarden();
        break;
    }
  }

  /**
   * Wind that breathes: gusts swell and fade at random, each ear hears its own
   * air, and a low flutter appears when a gust is strong.
   */
  private startWind(level: number, tone: number, airy: number): void {
    const ctx = this.ctx!;
    this.windBuf ??= windBuffer(ctx);
    const src = this.createLoopSource(this.windBuf);
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = tone;
    body.Q.value = 0.9;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = level * 0.4;
    const air = ctx.createBiquadFilter();
    air.type = 'bandpass';
    air.frequency.value = tone * 6;
    air.Q.value = 0.5;
    const airGain = ctx.createGain();
    airGain.gain.value = airy * 0.3;
    const flutter = ctx.createBiquadFilter();
    flutter.type = 'lowpass';
    flutter.frequency.value = 95;
    const flutterGain = ctx.createGain();
    flutterGain.gain.value = 0;
    src.connect(body).connect(bodyGain).connect(this.ambienceGain!);
    src.connect(air).connect(airGain).connect(this.ambienceGain!);
    src.connect(flutter).connect(flutterGain).connect(this.ambienceGain!);
    let gust = 0.4;
    const step = () => {
      const t = ctx.currentTime;
      gust = Math.max(0.1, Math.min(1, gust + (Math.random() - 0.5) * 0.62 + (0.42 - gust) * 0.22));
      bodyGain.gain.setTargetAtTime(level * (0.25 + gust * gust * 1.25), t, 0.9);
      body.frequency.setTargetAtTime(tone * (0.65 + gust * 0.95), t, 0.8);
      airGain.gain.setTargetAtTime(airy * gust * gust, t, 0.7);
      flutterGain.gain.setTargetAtTime(Math.max(0, gust - 0.62) * level * 3.2, t, 0.25);
    };
    step();
    const id = window.setInterval(step, 1100);
    this.cleanupFns.push(() => {
      window.clearInterval(id);
      src.stop();
      bodyGain.disconnect();
      airGain.disconnect();
      flutterGain.disconnect();
    });
  }

  private buildStarryHill(): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    this.emitCaption('Soft night breeze · Crickets · Distant city glow');

    this.startWind(0.62, 330, 0.10);

    // Warm distant city hum (down in the valley at -Z)
    const citySrc = this.createLoopSource(this.pinkBuffer!);
    const cityFilter = ctx.createBiquadFilter();
    cityFilter.type = 'lowpass';
    cityFilter.frequency.value = 165;
    const cityGain = ctx.createGain();
    cityGain.gain.value = 0.22;
    const cityPanner = this.createPanner(0, -10, -32, 18, 120);
    citySrc.connect(cityFilter);
    cityFilter.connect(cityGain);
    cityGain.connect(cityPanner);
    cityPanner.connect(out);

    // Spatial crickets in the hillside grass
    const cricketSpots = [
      [-5.5, 0.2, -16],
      [6.2, 0.2, -19],
      [-9.0, 0.2, -8],
    ];
    const scheduleCricket = (idx: number) => {
      const delay = 900 + Math.random() * 2400;
      const tid = window.setTimeout(() => {
        if (!this.ctx || this.activeDestination !== 'starry-hill') return;
        const [x, y, z] = cricketSpots[idx];
        this.playCricketChirp(x + (Math.random() - 0.5) * 2, y, z + (Math.random() - 0.5) * 2);
        scheduleCricket(idx);
      }, delay);
      this.timers.push(tid);
    };
    cricketSpots.forEach((_, i) => scheduleCricket(i));

    this.cleanupFns.push(() => {
      citySrc.stop();
    });
  }

  private playCricketChirp(x: number, y: number, z: number): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    const panner = this.createPanner(x, y, z, 5, 45);
    panner.connect(out);

    const pulses = 3 + Math.floor(Math.random() * 3);
    const freq = 3900 + Math.random() * 550;
    const now = ctx.currentTime;

    for (let i = 0; i < pulses; i++) {
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.018 * this.settings.sensoryIntensity, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.045);
      osc.connect(gain);
      gain.connect(panner);
      osc.start(start);
      osc.stop(start + 0.05);
    }
  }

  /** The low, rolling murmur of an airliner far above, following its lights across the sky. */
  public playDistantPlane(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.pinkBuffer || !this.ambienceGain || this.activeDestination !== 'starry-hill') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = 58;
    const panner = this.createPanner(-60, 24, -52, 24, 160);
    if (panner.positionX) {
      panner.positionX.setValueAtTime(-60, now);
      panner.positionX.linearRampToValueAtTime(60, now + dur);
    }
    panner.connect(this.ambienceGain);
    for (const [hz, q, level] of [[120, 0.8, 0.17], [330, 0.7, 0.05]]) {
      const src = this.createLoopSource(this.pinkBuffer);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      // Falls a little as it passes and moves away
      f.frequency.setValueAtTime(hz * 1.12, now);
      f.frequency.linearRampToValueAtTime(hz * 0.84, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(level, now + dur * 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(f);
      f.connect(g);
      g.connect(panner);
      src.stop(now + dur + 0.2);
    }
    this.emitCaption('A plane passing high above the city');
    this.timers.push(window.setTimeout(() => {
      if (this.activeDestination === 'starry-hill') this.emitCaption('Soft night breeze · Crickets · Distant city glow');
    }, 16000));
  }

  private buildBeach(isSunset: boolean): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    this.emitCaption(
      isSunset
        ? 'Slow evening waves · Warm coastal wind · Lapping water'
        : 'Gentle morning waves · Soft sea breeze · Distant seabirds'
    );

    // The open sea far out: a low, wide, constant rumble
    this.windBuf ??= windBuffer(ctx);
    this.fizzBuf ??= fizzBuffer(ctx);
    const sea = this.createLoopSource(this.windBuf);
    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = isSunset ? 260 : 340;
    const seaGain = ctx.createGain();
    seaGain.gain.value = 0.5;
    sea.connect(seaFilter).connect(seaGain).connect(out);
    this.startWind(isSunset ? 0.34 : 0.46, 420, isSunset ? 0.05 : 0.09);
    // Individual waves are triggered by syncWave() when you see them arrive
    this.surfOn = true;

    // Distant seabirds (soft calls overhead)
    const scheduleGull = () => {
      const delay = (isSunset ? 9000 : 5500) + Math.random() * 9000;
      const tid = window.setTimeout(() => {
        if (!this.ctx || (this.activeDestination !== 'morning-beach' && this.activeDestination !== 'sunset-beach')) {
          return;
        }
        this.playSeabirdCall(isSunset);
        scheduleGull();
      }, delay);
      this.timers.push(tid);
    };
    scheduleGull();

    this.cleanupFns.push(() => {
      sea.stop();
      seaGain.disconnect();
    });
  }

  /**
   * Called every frame with the phase of the visible waves. Each wave is heard
   * three times over: it breaks, rushes up the sand, then drains back hissing.
   */
  public syncWave(phase: number, metresFromSea: number): void {
    if (!this.surfOn || !this.ctx || this.ctx.state !== 'running') { this.lastPhase = phase; return; }
    const before = this.lastPhase;
    this.lastPhase = phase;
    if (before < 0 || phase - before > 0.2 || phase < before) return;
    const crossed = (mark: number) => Math.floor(before - mark) !== Math.floor(phase - mark);
    const near = Math.max(0.25, 1 - metresFromSea / 34);
    const big = 0.8 + Math.random() * 0.4;
    if (crossed(0.66)) this.playBreaker(big);
    if (crossed(0.0)) this.playSwash(big * near);
    if (crossed(0.3)) this.playBackwash(big * near);
  }

  private startBrook(spots: number[][], level: number, near: number): void {
    const ctx = this.ctx!;
    this.brookBuf ??= brookBuffer(ctx);
    const made = spots.map(([x, y, z], i) => {
      const src = this.createLoopSource(this.brookBuf!);
      src.playbackRate.value = 0.9 + i * 0.09;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(g).connect(this.createPanner(x, y, z, near, 70)).connect(this.ambienceGain!);
      return { src, g, level, rate: 0.9 + i * 0.09 };
    });
    this.brook = made;
    this.rush = 0;
    this.cleanupFns.push(() => { this.brook = []; });
    this.cleanupFns.push(() => made.forEach(({ src, g }) => { src.stop(); g.disconnect(); }));
  }

  private playBreaker(size: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    // The crest folds along the beach, so it rolls from one side to the other
    const dir = Math.random() < 0.5 ? -1 : 1;
    for (const [x, delay, g] of [[-13 * dir, 0, 0.8], [0, 0.35, 1], [14 * dir, 0.8, 0.75]]) {
      const t = now + delay;
      const src = this.createLoopSource(this.pinkBuffer!);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.3;
      lp.frequency.setValueAtTime(130, t);
      lp.frequency.exponentialRampToValueAtTime(1900 * size, t + 1.15);
      lp.frequency.exponentialRampToValueAtTime(420, t + 4.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.10 * g * size, t + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.92 * g * size, t + 1.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
      const pan = this.createPanner(x, 0.3, -20, 9, 90);
      src.connect(lp).connect(gain).connect(pan).connect(this.ambienceGain!);
      src.stop(t + 4.7);
    }
  }

  private playSwash(size: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const x of [-4.5, 4.5]) {
      const src = this.createLoopSource(this.noiseBuffer!);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 0.35;
      bp.frequency.setValueAtTime(700, t);
      bp.frequency.exponentialRampToValueAtTime(2600, t + 1.5);
      bp.frequency.exponentialRampToValueAtTime(1500, t + 3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16 * size, t + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
      src.connect(bp).connect(g).connect(this.createPanner(x, 0, -10, 5, 50)).connect(this.ambienceGain!);
      src.stop(t + 3.2);
    }
  }

  private playBackwash(size: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.fizzBuf;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const g = ctx.createGain();
    g.gain.value = 1.0 * size;
    src.connect(g).connect(this.ambienceGain!);
    src.start();
  }

  private playSeabirdCall(isSunset: boolean): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    const now = ctx.currentTime;
    const x = (Math.random() - 0.5) * 38;
    const z = -22 - Math.random() * 20;
    const panner = this.createPanner(x, 12 + Math.random() * 6, z, 10, 90);
    panner.connect(out);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = isSunset ? 1320 : 1620;
    osc.frequency.setValueAtTime(base * 0.92, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.18, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(base * 0.78, now + 0.65);

    filter.type = 'bandpass';
    filter.frequency.value = base;
    filter.Q.value = 3.0;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.03 * this.settings.sensoryIntensity, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  private buildRainyNight(): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    this.emitCaption('Calm rainfall · Puddle ripples · Sheltered roof patter');

    // Three depths: the blur of the whole street, single drops around you, and the gutter.
    // The loops have different lengths, so the same moment never comes back.
    this.rainBufs ??= { far: rainFarBuffer(ctx), near: rainNearBuffer(ctx), roof: rainRoofBuffer(ctx) };
    const far = this.createLoopSource(this.rainBufs.far);
    const near = this.createLoopSource(this.rainBufs.near);
    const farGain = ctx.createGain();
    farGain.gain.value = 0.75;
    const nearGain = ctx.createGain();
    nearGain.gain.value = 5;
    const openFilter = ctx.createBiquadFilter();
    openFilter.type = 'lowpass';
    openFilter.frequency.value = this.isSheltered ? 2600 : 15000;
    const openGain = ctx.createGain();
    openGain.gain.value = this.isSheltered ? 0.34 : 0.8;
    far.connect(farGain).connect(openFilter);
    near.connect(nearGain).connect(openFilter);
    openFilter.connect(openGain).connect(out);
    this.openRain = { gain: openGain, filter: openFilter };

    const roofSrc = this.createLoopSource(this.rainBufs.roof);
    this.rainRoofGain = ctx.createGain();
    this.rainRoofGain.gain.value = this.isSheltered ? 0.85 : 0.05;
    roofSrc.connect(this.rainRoofGain).connect(out);
    this.startBrook([[-4.75, 0, 1], [-4.75, 0, -6]], 0.4, 1.6);
    this.startWind(0.2, 260, 0.015);

    // Spatial puddle drops/drips near the streetlamp and eaves
    const scheduleDrop = () => {
      const delay = 220 + Math.random() * 680;
      const tid = window.setTimeout(() => {
        if (!this.ctx || this.activeDestination !== 'rainy-night') return;
        // Water gathers at the eaves and lets go in twos and threes
        const many = Math.random() < 0.3 ? 3 : 1;
        for (let k = 0; k < many; k++) this.playRainDrop(k * (0.07 + Math.random() * 0.09));
        scheduleDrop();
      }, delay);
      this.timers.push(tid);
    };
    scheduleDrop();

    this.cleanupFns.push(() => {
      far.stop();
      near.stop();
      openGain.disconnect();
      roofSrc.stop();
    });
  }

  /** One heavy drip into a puddle: a soft knock, then the bubble it leaves. */
  private playRainDrop(after = 0): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    const now = ctx.currentTime + after;
    const panner = this.createPanner(
      (Math.random() - 0.5) * 11,
      0.1,
      -1.5 - Math.random() * 12,
      3,
      28
    );
    panner.connect(out);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = 380 + Math.random() * Math.random() * 1100;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * (1.35 + Math.random() * 0.5), now + 0.06);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime((0.014 + Math.random() * 0.03) * this.settings.sensoryIntensity, now + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    const knock = ctx.createBufferSource();
    knock.buffer = this.pinkBuffer;
    const kf = ctx.createBiquadFilter();
    kf.type = 'bandpass';
    kf.frequency.value = 1100 + Math.random() * 1400;
    kf.Q.value = 0.8;
    const kg = ctx.createGain();
    kg.gain.setValueAtTime(0.05 * this.settings.sensoryIntensity, now);
    kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
    knock.connect(kf).connect(kg).connect(panner);
    knock.start(now, Math.random(), 0.02);

    osc.connect(gain);
    gain.connect(panner);
    osc.start(now + 0.006);
    osc.stop(now + 0.14);
  }

  private buildForestTrail(): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    this.emitCaption('Leaves rustling overhead · Birdsong · A quiet river at the end of the trail');

    this.startWind(0.3, 380, 0.34);
    // The river can be heard from the trail, and grows as you come down to it
    this.startBrook([[-8, -0.1, -25], [0, -0.1, -25.5], [8, -0.1, -25]], 0.85, 4.5);

    // Spatial birdsong from various branches along the trail
    const birdSpots = [
      [-8, 6, -8],
      [9, 7, -14],
      [-6, 8, -22],
      [7, 6, -26],
    ];
    const scheduleBird = () => {
      const delay = 1800 + Math.random() * 3800;
      const tid = window.setTimeout(() => {
        if (!this.ctx || this.activeDestination !== 'forest-trail') return;
        const [x, y, z] = birdSpots[Math.floor(Math.random() * birdSpots.length)];
        this.playWoodlandBird(x + (Math.random() - 0.5) * 4, y, z + (Math.random() - 0.5) * 4);
        scheduleBird();
      }, delay);
      this.timers.push(tid);
    };
    scheduleBird();

  }

  private buildFlowerGarden(): void {
    const ctx = this.ctx!;
    this.emitCaption('Soft breeze through the flowers · Bees · Birdsong');
    this.startWind(0.36, 430, 0.3);
    // Bees wandering from flower to flower, never close to the ear
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 176 + i * 23;
      const wob = ctx.createOscillator();
      wob.frequency.value = 5.3 + i * 1.7;
      const depth = ctx.createGain();
      depth.gain.value = 5;
      wob.connect(depth).connect(osc.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 620;
      const g = ctx.createGain();
      g.gain.value = 0;
      const a = i * 2.1;
      const p = this.createPanner(Math.cos(a) * 3.5, 0.6, -6 + Math.sin(a) * 3.5, 1.6, 30);
      osc.connect(f).connect(g).connect(p).connect(this.ambienceGain!);
      osc.start();
      wob.start();
      const visit = () => {
        if (!this.ctx || this.activeDestination !== 'flower-garden') return;
        const now = ctx.currentTime, stay = 2.5 + Math.random() * 4;
        g.gain.setTargetAtTime(0.030 * this.settings.sensoryIntensity, now, 0.7);
        g.gain.setTargetAtTime(0, now + stay, 0.8);
        if (p.positionX) {
          p.positionX.setTargetAtTime((Math.random() - 0.5) * 9, now, 1.8);
          p.positionZ.setTargetAtTime(-6 + (Math.random() - 0.5) * 9, now, 1.8);
        }
        this.timers.push(window.setTimeout(visit, (stay + 3 + Math.random() * 7) * 1000));
      };
      this.timers.push(window.setTimeout(visit, 1200 + i * 2600));
      this.cleanupFns.push(() => { osc.stop(); wob.stop(); });
    }
    const sing = () => {
      this.timers.push(window.setTimeout(() => {
        if (!this.ctx || this.activeDestination !== 'flower-garden') return;
        const a = Math.random() * 6.283;
        this.playWoodlandBird(Math.cos(a) * 13, 5, Math.sin(a) * 13 - 6);
        sing();
      }, 2600 + Math.random() * 5200));
    };
    sing();
  }

  private playWoodlandBird(x: number, y: number, z: number): void {
    const ctx = this.ctx!;
    const out = this.ambienceGain!;
    const panner = this.createPanner(x, y, z, 6, 65);
    panner.connect(out);

    const notes = 2 + Math.floor(Math.random() * 3);
    const now = ctx.currentTime;
    let t = now;
    const base = 1950 + Math.random() * 1100;

    for (let i = 0; i < notes; i++) {
      const dur = 0.08 + Math.random() * 0.1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const f1 = base * (0.9 + Math.random() * 0.35);
      const f2 = f1 * (Math.random() > 0.45 ? 1.24 : 0.82);
      osc.frequency.setValueAtTime(f1, t);
      osc.frequency.exponentialRampToValueAtTime(f2, t + dur);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.026 * this.settings.sensoryIntensity, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(gain);
      gain.connect(panner);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      t += dur + 0.05 + Math.random() * 0.06;
    }
  }

  /** One footstep, heard from the foot that made it. */
  public footstep(surface: Surface, side: number, strength: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.settings.muted) return;
    let set = this.steps.get(surface);
    if (!set) this.steps.set(surface, (set = []));
    if (set.length < 5) set.push(stepBuffer(this.ctx, surface));
    const src = this.ctx.createBufferSource();
    src.buffer = set[set.length < 5 ? set.length - 1 : Math.floor(Math.random() * set.length)];
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const g = this.ctx.createGain();
    g.gain.value = (({ water: 0.75, wet: 1.5, puddle: 1.1 } as Partial<Record<Surface, number>>)[surface] ?? 0.6) * strength * (0.85 + Math.random() * 0.3);
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side * 0.2;
    src.connect(g).connect(pan).connect(this.intensityFilter!);
    src.start();
  }

  /**
   * Gentle release foley: paper rustle for wind destinations,
   * soft glass chime + water splash for beach glass-bottle destinations.
   */
  public playReleaseFoley(style: 'bottle' | 'wind' | 'flower'): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.pinkBuffer || this.settings.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (style === 'flower') {
      // Paper rubbed between two palms, round and round, then a breath of air under the petals
      const rub = ctx.createBufferSource();
      rub.buffer = this.pinkBuffer;
      rub.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      f.frequency.setValueAtTime(1900, now);
      for (let i = 0; i < 6; i++) {
        const t = now + 1.4 + i * 0.68;
        g.gain.linearRampToValueAtTime(0.012, t);
        g.gain.linearRampToValueAtTime(0.085, t + 0.3);
        f.frequency.linearRampToValueAtTime(1700, t);
        f.frequency.linearRampToValueAtTime(2700, t + 0.3);
      }
      g.gain.linearRampToValueAtTime(0.01, now + 5.6);
      f.frequency.exponentialRampToValueAtTime(520, now + 6);
      g.gain.linearRampToValueAtTime(0.10, now + 7.6);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 11.5);
      rub.connect(f).connect(g).connect(this.masterGain!);
      rub.start(now);
      rub.stop(now + 11.6);
      return;
    }

    // Soft paper fold / curl rustle
    const paper = ctx.createBufferSource();
    paper.buffer = this.pinkBuffer;
    const pf = ctx.createBiquadFilter();
    pf.type = 'bandpass';
    pf.frequency.setValueAtTime(1600, now);
    pf.frequency.exponentialRampToValueAtTime(2400, now + 0.4);
    pf.Q.value = 1.8;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.0001, now);
    pg.gain.exponentialRampToValueAtTime(0.09, now + 0.15);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    paper.connect(pf);
    pf.connect(pg);
    pg.connect(this.masterGain!);
    paper.start(now, Math.random(), 0.7);

    if (style === 'bottle') {
      // Gentle glass bottle plop/chime into the sea after rolling
      const chime = ctx.createOscillator();
      const cg = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(520, now + 1.85);
      chime.frequency.exponentialRampToValueAtTime(340, now + 2.25);
      cg.gain.setValueAtTime(0.0001, now + 1.85);
      cg.gain.exponentialRampToValueAtTime(0.045, now + 1.9);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);
      chime.connect(cg);
      cg.connect(this.masterGain!);
      chime.start(now + 1.85);
      chime.stop(now + 2.55);

      const splash = ctx.createBufferSource();
      splash.buffer = this.pinkBuffer;
      const sf = ctx.createBiquadFilter();
      sf.type = 'bandpass';
      sf.frequency.setValueAtTime(950, now + 1.9);
      sf.frequency.exponentialRampToValueAtTime(420, now + 2.9);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now + 1.9);
      sg.gain.exponentialRampToValueAtTime(0.11, now + 1.98);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 3.0);
      splash.connect(sf);
      sf.connect(sg);
      sg.connect(this.masterGain!);
      splash.start(now + 1.9, Math.random(), 1.15);
    } else {
      // Rising airy breeze gust carrying the folded paper away
      const gust = ctx.createBufferSource();
      gust.buffer = this.pinkBuffer;
      const gf = ctx.createBiquadFilter();
      gf.type = 'bandpass';
      gf.frequency.setValueAtTime(380, now + 1.0);
      gf.frequency.exponentialRampToValueAtTime(920, now + 2.8);
      gf.frequency.exponentialRampToValueAtTime(480, now + 5.2);
      gf.Q.value = 1.4;
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.0001, now + 1.0);
      gg.gain.exponentialRampToValueAtTime(0.14, now + 2.4);
      gg.gain.exponentialRampToValueAtTime(0.0001, now + 5.4);
      gust.connect(gf);
      gf.connect(gg);
      gg.connect(this.masterGain!);
      gust.start(now + 1.0, Math.random(), 4.5);
    }
  }

  public dispose(): void {
    this.stopSceneAudio();
    this.steps.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
