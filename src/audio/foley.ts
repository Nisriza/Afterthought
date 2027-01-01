/**
 * Sounds built sample by sample from physical ideas (drops, grains, bubbles,
 * gusts) instead of steady filtered noise, so they do not sound like static.
 * Everything is made on the device; no recordings are downloaded.
 */
import type { Surface } from '../scene/worlds/types';

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function pinkInto(d: Float32Array, gain: number): void {
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    d[i] += (b0 + b1 + b2 + w * 0.1848) * gain;
  }
}

/** One-pole low-passed noise burst: a single drop or grain. */
function grain(d: Float32Array, at: number, len: number, gain: number, bright: number, wrap: boolean): void {
  let y = 0;
  const n = d.length;
  const k = 5 / len;
  for (let i = 0; i < len; i++) {
    y += (Math.random() * 2 - 1 - y) * bright;
    const p = at + i;
    if (p >= n && !wrap) return;
    d[p % n] += y * gain * Math.exp(-i * k) * Math.min(1, i / 6);
  }
}

/** A bubble closing under water: a short rising tone. */
function bubble(d: Float32Array, at: number, sr: number, f: number, dur: number, gain: number, wrap: boolean): void {
  const len = Math.floor(dur * sr);
  let ph = 0;
  const n = d.length;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    ph += (TAU * f * (1 + t * t * 0.9)) / sr;
    const p = at + i;
    if (p >= n && !wrap) return;
    d[p % n] += Math.sin(ph) * gain * Math.exp(-t * 5) * Math.min(1, i / 20);
  }
}

/** Fold the end of a buffer into its start so that it loops without a seam. */
function seamless(ctx: BaseAudioContext, long: Float32Array[], fade: number): AudioBuffer {
  const n = long[0].length - fade;
  const b = ctx.createBuffer(long.length, n, ctx.sampleRate);
  long.forEach((src, c) => {
    const o = b.getChannelData(c);
    o.set(src.subarray(0, n));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      o[i] = src[i] * Math.sqrt(t) + src[n + i] * Math.sqrt(1 - t);
    }
  });
  return b;
}

export function windBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const ch = [0, 1].map(() => {
    const d = new Float32Array(sr * 9);
    pinkInto(d, 0.09);
    return d;
  });
  return seamless(ctx, ch, sr);
}

/** The whole street raining at once, far enough away to blur: soft, dark, and never quite even. */
export function rainFarBuffer(ctx: BaseAudioContext, sec = 8): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * (sec + 1));
  const shared = new Float32Array(n);
  pinkInto(shared, 0.05);
  const ch = [0, 1].map((c) => {
    const d = new Float32Array(n);
    pinkInto(d, 0.07);
    let a = 0, b = 0, h = 0;
    const p = rnd(0, 6), q = rnd(0, 6);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const x = d[i] + shared[i];
      a += (x - a) * 0.34;
      b += (a - b) * 0.44;
      h += (b - h) * 0.045;
      // Sheets of rain drift past
      const sheet = 0.78 + 0.14 * Math.sin(t * 0.83 + p) + 0.10 * Math.sin(t * 2.1 + q + c);
      d[i] = (b - h) * sheet;
    }
    // Drops too far to tell apart still give it a grain
    for (let k = 0; k < 260 * sec; k++) grain(d, Math.floor(Math.random() * (n - 900)), Math.floor(sr * rnd(0.002, 0.007)), 0.05 * Math.pow(Math.random(), 2), rnd(0.12, 0.34), false);
    return d;
  });
  return seamless(ctx, ch, Math.floor(sr * 0.9));
}

/**
 * Drops close enough to hear one by one. Each is a tiny knock; those that fall in
 * water also leave a bubble behind, and the bubble is what makes rain sound wet.
 */
export function rainNearBuffer(ctx: BaseAudioContext, sec = 11): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * sec);
  const buf = ctx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < 125 * sec; i++) {
    const at = Math.floor(Math.random() * n);
    // Most fall a few metres off, a few right beside you
    const near = Math.pow(Math.random(), 6);
    const size = Math.pow(Math.random(), 1.8);
    const g = 0.018 + 0.20 * near;
    const pan = rnd(0.08, 0.92);
    const lag = Math.round((pan - 0.5) * sr * 0.0011);
    const gl = g * Math.sqrt(1 - pan), gr = g * Math.sqrt(pan);
    const r = at + 40 - lag, l = at + 40 + lag;
    // the knock: darker when far or large
    const dark = (0.16 + 0.42 * near) * (1 - 0.45 * size);
    const len = Math.floor(sr * (0.0025 + 0.008 * size));
    grain(L, l, len, gl * 1.5, dark, true);
    grain(R, r, len, gr * 1.5, dark, true);
    if (Math.random() < 0.42) {
      const f = 620 + 2900 * Math.pow(1 - size, 1.6) * rnd(0.6, 1);
      const dur = Math.min(0.09, 38 / f) * rnd(0.7, 1.4);
      const wait = Math.floor(sr * rnd(0.004, 0.016));
      const k = 0.55 * Math.sqrt(900 / (f + 500));
      bubble(L, l + wait, sr, f, dur, gl * k, true);
      bubble(R, r + wait, sr, f, dur, gr * k, true);
    }
    if (near > 0.45 && Math.random() < 0.7) {
      // the crown of the splash falls back a moment later
      for (let m = 0; m < 5; m++) {
        const w = Math.floor(sr * rnd(0.03, 0.13));
        grain(L, l + w, Math.floor(sr * 0.002), gl * 0.28, 0.5, true);
        grain(R, r + w, Math.floor(sr * 0.002), gr * 0.28, 0.5, true);
      }
    }
  }
  return buf;
}

/** Drops on the boards overhead: duller, each with the small hollow note of the wood. */
export function rainRoofBuffer(ctx: BaseAudioContext, sec = 7): AudioBuffer {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(2, sr * sec, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < 170 * sec; i++) {
    const near = Math.pow(Math.random(), 5);
    const g = 0.10 * (0.15 + near * 1.5);
    const at = Math.floor(Math.random() * sr * sec);
    const pan = Math.random();
    const len = Math.floor(sr * rnd(0.006, 0.024));
    const br = rnd(0.06, 0.19);
    grain(L, at, len, g * (1 - pan), br, true);
    grain(R, at + Math.floor((pan - 0.5) * 24) + 12, len, g * pan, br, true);
    const f = rnd(170, 420);
    const l = Math.floor(sr * 0.045);
    for (let k = 0; k < l; k++) {
      const s = Math.sin((TAU * f * k) / sr) * Math.exp((-k / l) * 6) * g * 0.55;
      L[(at + k) % L.length] += s * (1 - pan);
      R[(at + k) % R.length] += s * pan;
    }
  }
  return buf;
}

/** Water slipping over stones: a soft body, and bubbles that ring as they close. */
export function brookBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = sr * 9;
  const ch = [0, 1].map(() => {
    const d = new Float32Array(n);
    pinkInto(d, 0.05);
    let lp = 0, hp = 0;
    for (let i = 0; i < n; i++) { lp += (d[i] - lp) * 0.16; hp += (lp - hp) * 0.02; d[i] = (lp - hp) * (0.75 + 0.25 * Math.sin(i / sr * 1.7 + Math.sin(i / sr * 0.6) * 2)); }
    for (let i = 0; i < 620; i++) {
      const f = 260 + 1100 * Math.pow(Math.random(), 1.8);
      bubble(d, Math.floor(Math.random() * (n - sr)), sr, f, rnd(0.03, 0.11), rnd(0.01, 0.05) * (500 / (f + 250)), false);
    }
    return d;
  });
  return seamless(ctx, ch, sr);
}

/** Foam draining back over sand: thousands of popping bubbles that thin out. */
export function fizzBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * 4);
  const b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < 9000; i++) {
      const t = Math.pow(Math.random(), 1.6);
      grain(d, Math.floor(t * (n - 400)), Math.floor(rnd(20, 160)), 0.10 * (1 - t) * Math.random(), rnd(0.5, 0.95), false);
    }
    for (let i = 0; i < 130; i++) bubble(d, Math.floor(Math.pow(Math.random(), 1.3) * n * 0.9), sr, rnd(900, 3200), rnd(0.008, 0.025), 0.018, false);
  }
  return b;
}

export function stepBuffer(ctx: BaseAudioContext, surface: Surface): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = { water: 0.75, wet: 0.72, puddle: 1.05 }[surface as string] ?? 0.42;
  const b = ctx.createBuffer(1, Math.floor(sr * dur), sr);
  const d = b.getChannelData(0);
  // Heel first, then the sole rolls down to the toes
  const contact = (count: number, t0: number, t1: number, len: [number, number], gain: number, bright: [number, number]) => {
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const env = Math.pow(Math.sin(Math.PI * u), 1.3);
      grain(d, Math.floor((t0 + (t1 - t0) * u) * sr), Math.floor(rnd(len[0], len[1]) * sr), gain * env * Math.random(), rnd(bright[0], bright[1]), false);
    }
  };
  const thump = (f: number, t: number, len: number, g: number) => {
    const o = Math.floor(t * sr);
    const l = Math.floor(len * sr);
    for (let i = 0; i < l && o + i < d.length; i++) d[o + i] += Math.sin((TAU * f * i) / sr) * Math.exp((-i / l) * 6) * Math.min(1, i / 60) * g;
  };
  switch (surface) {
    case 'sand':
      contact(240, 0, 0.1, [0.002, 0.009], 0.16, [0.12, 0.38]);
      contact(360, 0.07, 0.3, [0.001, 0.006], 0.12, [0.2, 0.55]);
      thump(68, 0, 0.09, 0.22);
      break;
    case 'grass':
      contact(260, 0, 0.14, [0.001, 0.005], 0.1, [0.3, 0.7]);
      contact(320, 0.06, 0.33, [0.0008, 0.004], 0.085, [0.4, 0.85]);
      contact(6, 0.03, 0.22, [0.001, 0.003], 0.4, [0.7, 0.95]);
      thump(74, 0, 0.08, 0.2);
      break;
    case 'leaves':
      contact(70, 0, 0.12, [0.0006, 0.004], 0.42, [0.5, 0.95]);
      contact(90, 0.07, 0.34, [0.0005, 0.003], 0.36, [0.55, 0.98]);
      contact(160, 0, 0.3, [0.002, 0.008], 0.06, [0.1, 0.3]);
      thump(82, 0, 0.08, 0.26);
      break;
    case 'stone':
      contact(60, 0, 0.03, [0.002, 0.006], 0.3, [0.2, 0.5]);
      contact(190, 0.04, 0.22, [0.001, 0.005], 0.1, [0.35, 0.8]);
      thump(118, 0, 0.05, 0.3);
      for (let i = 0; i < 7; i++) bubble(d, Math.floor(rnd(0.03, 0.2) * sr), sr, rnd(500, 1500), 0.02, 0.06, false);
      break;
    case 'wood':
      thump(92, 0, 0.16, 0.5);
      thump(188, 0.002, 0.11, 0.28);
      thump(330, 0.002, 0.06, 0.14);
      thump(104, 0.15, 0.13, 0.2);
      contact(70, 0, 0.05, [0.001, 0.004], 0.2, [0.2, 0.5]);
      break;
    case 'wet': {
      // A shoe on rain-covered stone: the sole slaps the film of water, squeezes it out, and peels off again
      thump(104, 0, 0.06, 0.26);
      contact(110, 0, 0.022, [0.002, 0.007], 0.42, [0.4, 0.8]);
      contact(260, 0.01, 0.13, [0.001, 0.006], 0.17, [0.45, 0.9]);
      contact(120, 0.13, 0.19, [0.001, 0.005], 0.2, [0.35, 0.75]);
      contact(200, 0.27, 0.43, [0.002, 0.008], 0.11, [0.15, 0.4]);
      for (let i = 0; i < 9; i++) bubble(d, Math.floor(rnd(0.28, 0.44) * sr), sr, rnd(420, 1100), rnd(0.01, 0.025), rnd(0.03, 0.07), false);
      // Drops thrown forward land one by one
      for (let i = 0; i < 24; i++) {
        const at = Math.floor((0.12 + Math.pow(Math.random(), 1.5) * 0.5) * sr);
        grain(d, at, Math.floor(rnd(0.001, 0.004) * sr), rnd(0.05, 0.2), rnd(0.6, 0.95), false);
        if (i % 2) bubble(d, at + 90, sr, rnd(1500, 3600), rnd(0.005, 0.014), rnd(0.02, 0.06), false);
      }
      break;
    }
    case 'puddle': {
      // Through the surface to the stone, a crown of water going up, then coming back down
      thump(78, 0.012, 0.12, 0.36);
      contact(90, 0, 0.02, [0.002, 0.008], 0.5, [0.3, 0.7]);
      contact(520, 0.01, 0.24, [0.002, 0.012], 0.3, [0.16, 0.55]);
      contact(480, 0.1, 0.55, [0.001, 0.006], 0.15, [0.4, 0.9]);
      for (let i = 0; i < 16; i++) bubble(d, Math.floor((0.03 + Math.random() * 0.22) * sr), sr, rnd(220, 720), rnd(0.03, 0.07), rnd(0.06, 0.15), false);
      for (let i = 0; i < 46; i++) {
        const at = Math.floor((0.22 + Math.pow(Math.random(), 1.4) * 0.72) * sr);
        grain(d, at, Math.floor(rnd(0.001, 0.005) * sr), rnd(0.04, 0.19), rnd(0.5, 0.95), false);
        bubble(d, at + 110, sr, rnd(900, 2800), rnd(0.008, 0.022), rnd(0.025, 0.08), false);
      }
      break;
    }
    case 'water':
      contact(420, 0, 0.16, [0.002, 0.012], 0.26, [0.18, 0.6]);
      contact(520, 0.08, 0.5, [0.001, 0.007], 0.14, [0.35, 0.85]);
      for (let i = 0; i < 26; i++) bubble(d, Math.floor(Math.pow(Math.random(), 1.4) * 0.6 * sr), sr, rnd(320, 1700), rnd(0.015, 0.05), rnd(0.03, 0.11), false);
      thump(85, 0, 0.1, 0.26);
      break;
  }
  return b;
}
