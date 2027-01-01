import { rainFarBuffer, rainNearBuffer } from './foley';

/** Sound for the opening ride: wind that swells with speed, water closing over, leaves, rain. Made live, nothing to download. */
export class RideSound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private muted = false;

  /** Call from the tap itself: some phones only allow sound that a finger asked for. */
  wake(): void {
    try {
      this.ctx ??= new AudioContext();
      void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  /** `cuts`: start of each place in seconds (beach, sunset, forest, garden, hill, rain); `from`: seconds already played. */
  start(cuts: number[], total: number, from = 0): void {
    try {
      this.wake();
      const ctx = this.ctx!;
      const t0 = ctx.currentTime + 0.05 - from;
      const at = (t: number) => Math.max(ctx.currentTime, t0 + t);
      const out = ctx.createGain();
      out.gain.value = this.muted ? 0 : 0.5;
      const soft = ctx.createDynamicsCompressor();
      out.connect(soft).connect(ctx.destination);
      this.out = out;

      const buf = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let b = 0;
        for (let i = 0; i < d.length; i++) {
          const w = Math.random() * 2 - 1;
          b = (b + 0.05 * w) / 1.03;
          d[i] = w * 0.22 + b * 2.2;
        }
      }
      const layer = (type: BiquadFilterType, q: number, points: Array<[number, number, number]>) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        f.frequency.value = points[0][1];
        for (const [t, hz, gain] of points) {
          f.frequency.linearRampToValueAtTime(hz, at(t));
          g.gain.linearRampToValueAtTime(gain, at(t));
        }
        src.connect(f).connect(g).connect(out);
        src.start(ctx.currentTime, Math.random() * 3);
        src.stop(at(total + 0.5));
      };
      const [, sunset, forest, garden, hill, rain] = cuts;
      const plunge = 3.1, burst = sunset + 0.55;
      // Rushing air
      layer('bandpass', 0.7, [
        [0, 260, 0], [1, 420, 0.5], [2.6, 900, 0.9], [plunge, 500, 0.1], [burst, 300, 0.05], [burst + 0.5, 950, 0.9],
        [forest, 420, 0.12], [garden, 460, 0.16], [garden + 2.5, 560, 0.24], [hill, 420, 0.3], [hill + 1.6, 760, 0.8], [rain, 400, 0.4], [rain + 2, 700, 0.6], [total, 300, 0],
      ]);
      // Water: surf, the hush below, the river
      layer('lowpass', 0.4, [
        [0, 1400, 0.12], [2, 2400, 0.55], [plunge, 1800, 0.8], [plunge + 0.25, 260, 1.5], [burst - 0.1, 260, 1.4], [burst + 0.15, 2600, 0.8],
        [forest - 0.3, 1200, 0.3], [forest + 0.8, 1500, 0.38], [garden - 0.3, 1200, 0.16], [garden + 0.4, 400, 0], [total, 400, 0],
      ]);
      // Rain
      for (const [drops, level] of [[rainFarBuffer(ctx, 3), 0.5], [rainNearBuffer(ctx, 4), 3.2]] as Array<[AudioBuffer, number]>) {
        const src = ctx.createBufferSource();
        src.buffer = drops;
        src.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        g.gain.setValueAtTime(0, at(rain - 0.3));
        g.gain.linearRampToValueAtTime(level, at(rain + 0.5));
        g.gain.linearRampToValueAtTime(level * 0.7, at(total - 0.4));
        g.gain.linearRampToValueAtTime(0, at(total + 0.4));
        src.connect(g).connect(out);
        src.start(at(rain - 0.3));
        src.stop(at(total + 0.5));
      }
      // One warm chord that opens toward the white
      [130.8, 196, 261.6, 329.6, 392].forEach((hz, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = hz * (1 + (i - 2) * 0.0008);
        g.gain.value = 0;
        g.gain.setValueAtTime(0, at(0));
        g.gain.linearRampToValueAtTime(0.022, at(total * 0.55));
        g.gain.linearRampToValueAtTime(0.06, at(total - 0.6));
        g.gain.linearRampToValueAtTime(0, at(total + 2.4));
        o.connect(g).connect(out);
        o.start();
        o.stop(at(total + 2.5));
      });
    } catch {
      this.ctx = null; // the ride is fine without sound
    }
  }

  setMuted(v: boolean): void {
    this.muted = v;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(v ? 0 : 0.5, this.ctx.currentTime, 0.08);
  }

  /** Fade away and let go of the audio device. */
  stop(seconds = 2.6): void {
    const { ctx, out } = this;
    this.ctx = null;
    this.out = null;
    if (!ctx) return;
    if (!out) return void ctx.close().catch(() => undefined);
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, seconds / 4);
    window.setTimeout(() => void ctx.close().catch(() => undefined), seconds * 1000);
  }
}
