import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from './ground';

type Blade = { len: number; wide: number; cup: number; curl: number; notch?: number; narrow?: number };

/** One petal growing from the origin toward +Z, one unit = the given length. */
function petal(b: Blade, along: number, across: number, base: number): THREE.BufferGeometry {
  const p: number[] = [], c: number[] = [], m: number[] = [], ix: number[] = [], uv: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    for (let j = 0; j <= across; j++) {
      const s = (j / across) * 2 - 1;
      const w = b.wide * Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.06 + 0.86 * Math.pow(t, b.narrow ?? 0.75))), 0.75);
      const tip = t * b.len * (1 - (b.notch ?? 0) * (0.5 + 0.5 * Math.cos(s * 9)) * t * t * t - 0.10 * s * s * t);
      const rise = b.cup * b.len * Math.sin(t * 1.6) - b.curl * b.len * t * t * t;
      p.push(s * w, rise + 0.22 * b.wide * s * s * (0.3 + b.cup) - 0.012 * b.len * Math.cos(s * 12) * t, tip);
      const v = base + (1 - base) * Math.pow(t, 0.6) - 0.07 * Math.pow(Math.cos(s * 14) * 0.5 + 0.5, 3) * (1 - t);
      c.push(v, v, v);
      m.push(1);
      uv.push(0.5 + s * 0.16, t * 0.4);
      if (i < along && j < across) { const q = i * (across + 1) + j; ix.push(q, q + 1, q + across + 1, q + 1, q + across + 2, q + across + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute('petal', new THREE.Float32BufferAttribute(m, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  return g;
}

/** Give any plain geometry the flower attributes: a fixed colour that the flower's tint does not touch. */
function plain(g: THREE.BufferGeometry, hex: number, shade: (y: number) => number = () => 1): THREE.BufferGeometry {
  const n = g.attributes.position.count, k = new THREE.Color(hex), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const s = shade(g.attributes.position.getY(i)); c.set([k.r * s, k.g * s, k.b * s], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('petal', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

function ring(n: number, b: Blade, along: number, across: number, base: number, turn = 0, lift = 0): THREE.BufferGeometry[] {
  return Array.from({ length: n }, (_, i) => {
    const wob = Math.sin(i * 7.3 + turn * 5);
    const g = petal({ ...b, len: b.len * (1 + 0.07 * wob), curl: b.curl + 0.05 * Math.sin(i * 4.1) }, along, across, base);
    g.rotateZ(0.09 * wob);
    g.rotateY((i / n) * Math.PI * 2 + turn + 0.05 * wob);
    g.translate(0, lift, 0);
    return g;
  });
}

const STEM = 0x4c7a2c;
const dark = (y: number) => 0.35 + 0.65 * Math.min(1, Math.max(0, y) * 1.6);

function stalk(r: number, lean: number, sides: number, rows: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * 0.8, r, 1, sides, rows, true);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + lean * p.getY(i) * p.getY(i));
  return plain(g, STEM, dark);
}

function leaf(len: number, wide: number, y: number, turn: number, up: number): THREE.BufferGeometry {
  const g = petal({ len, wide, cup: up, curl: 0.35, narrow: 0.6 }, 3, 1, 1);
  g.rotateY(turn);
  g.translate(0, y, 0);
  return plain(g, 0x55802f, dark);
}

const centre = (r: number, h: number, y: number, hex: number, detail: number) => {
  const g = new THREE.SphereGeometry(r, detail, Math.max(3, detail >> 1), 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, h, 1);
  g.translate(0, y, 0);
  return plain(g, hex, (v) => 0.6 + 0.4 * Math.min(1, (v - y) / (r * h * 0.8)));
};

export type Species = 'cosmos' | 'poppy' | 'daisy' | 'lavender';

/** One plant, one unit tall. `fine` is for those at your feet. */
function plant(kind: Species, level: number): THREE.BufferGeometry {
  const fine = level === 0, tiny = level === 2;
  const head: THREE.BufferGeometry[] = [], parts: THREE.BufferGeometry[] = [];
  const A = fine ? 4 : tiny ? 1 : 2, B = fine ? 2 : 1;
  const lean = kind === 'lavender' ? 0.03 : 0.08;
  parts.push(stalk(kind === 'lavender' ? 0.006 : 0.0075, lean, fine ? 5 : 3, fine ? 6 : tiny ? 1 : 2));
  if (kind === 'cosmos') {
    head.push(...ring(fine ? 8 : tiny ? 5 : 6, { len: 0.078, wide: fine ? 0.029 : 0.038, cup: 0.22, curl: 0.10, notch: 0.10, narrow: 1.25 }, A, B, 0.72));
    if (!tiny) head.push(centre(0.015, 0.7, 0.002, 0xe7a51c, fine ? 10 : 5));
    if (fine) for (let i = 0; i < 9; i++) parts.push(leaf(0.17, 0.004, 0.18 + i * 0.065, i * 2.4, 0.55));
  } else if (kind === 'poppy') {
    head.push(...ring(4, { len: 0.082, wide: 0.066, cup: 0.62, curl: 0.06, narrow: 1.1 }, A, B, 0.45));
    if (fine) head.push(...ring(3, { len: 0.066, wide: 0.052, cup: 0.8, curl: 0, narrow: 1.1 }, A, B, 0.4, 0.5, 0.003));
    if (!tiny) head.push(centre(0.014, 1.2, 0.004, 0x231a1e, fine ? 10 : 5));
    if (fine) for (let i = 0; i < 6; i++) parts.push(leaf(0.24, 0.018, 0.02 + i * 0.05, i * 2.1, 0.7));
  } else if (kind === 'daisy') {
    head.push(...ring(fine ? 15 : tiny ? 6 : 9, { len: 0.085, wide: fine ? 0.0165 : tiny ? 0.038 : 0.026, cup: 0.10, curl: 0.08, narrow: 0.8 }, fine ? 2 : tiny ? 1 : 2, 1, 0.84));
    head.push(centre(0.030, 0.55, 0.0, 0xefb21e, fine ? 12 : tiny ? 4 : 6));
    if (fine) for (let i = 0; i < 7; i++) parts.push(leaf(0.22, 0.022, 0.02 + i * 0.03, i * 2.3, 0.45));
  } else {
    const rows = fine ? 9 : tiny ? 3 : 5;
    for (let r = 0; r < rows; r++) {
      const y = 0.58 + (r / rows) * 0.42, k = fine ? 6 : 3, s = 0.9 - 0.45 * (r / rows);
      for (const g of ring(k, { len: 0.046 * s, wide: (tiny ? 0.026 : 0.017) * s, cup: 0.7, curl: 0.1, narrow: 0.9 }, 2, 1, 0.6, r * 1.1, 0)) {
        g.translate(lean * y * y, y, 0);
        parts.push(g);
      }
    }
    if (fine) for (let i = 0; i < 8; i++) parts.push(leaf(0.30, 0.008, 0.01 + i * 0.02, i * 2.5, 1.0));
  }
  // The face turns a little toward the light
  for (const g of head) { g.rotateX(0.32); g.translate(lean, 1, 0); }
  const all = [...parts, ...head];
  for (const g of all) if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const g of all) g.deleteAttribute('normal');
  const m = mergeGeometries(all)!;
  m.deleteAttribute('uv');
  m.computeVertexNormals();
  return m;
}

/** Where each flower prefers to grow, shared with the ground so that far hills carry the same colours. */
export const DRIFTS_GLSL = /* glsl */ `
  vec4 drifts(vec2 w){
    float a = vnoise(w * 0.085 + 3.0), b = vnoise(w * 0.11 + 41.0), c = vnoise(w * 0.15 + 87.0), d = vnoise(w * 0.07 + 130.0);
    return vec4(smoothstep(0.24, 0.54, a), smoothstep(0.40, 0.64, b), smoothstep(0.28, 0.54, c), smoothstep(0.42, 0.64, d));
  }`;

export const TINTS: Record<Species, number[]> = {
  cosmos: [0xe86aa6, 0xf6b3d2, 0xfff2f6, 0xb92d76],
  poppy: [0xe8341c, 0xf05a26, 0xd92a2a, 0xff8a4a],
  daisy: [0xffffff, 0xfffdf0, 0xfff6e0, 0xffe9f0],
  lavender: [0x8468cf, 0x6c55b8, 0xa58be0, 0x7f78d8],
};

export interface FlowerOptions {
  /** GLSL body returning the height of the land at `vec2 w`. */
  heightGlsl: string;
  /** GLSL body returning 0..1, where flowers may grow at `vec2 w`. */
  roomGlsl: string;
  sunDir: THREE.Vector3;
  /** Clock and contact points, taken over from the grass. */
  shared: Record<string, THREE.IUniform>;
  quality: number;
  density: number;
}

const LOOK: Record<Species, { h: [number, number]; near: number; mid: number; far: number; ch: string }> = {
  cosmos: { h: [0.42, 0.74], near: 1500, mid: 3400, far: 7200, ch: 'x' },
  poppy: { h: [0.32, 0.54], near: 1200, mid: 2900, far: 6000, ch: 'y' },
  daisy: { h: [0.20, 0.36], near: 1900, mid: 3600, far: 6400, ch: 'z' },
  lavender: { h: [0.34, 0.52], near: 1400, mid: 2900, far: 6000, ch: 'w' },
};

/** Thousands of flowers that surround you wherever you go, lean in the wind and part around your legs. */
export function createFlowers(o: FlowerOptions): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const q = 0.62 + 0.6 * o.quality;
  for (const kind of Object.keys(LOOK) as Species[]) {
    const L = LOOK[kind];
    for (const level of [0, 1, 2]) {
      const fine = level === 0;
      const R = [4.4, 11.5, 27][level], hollow = [0, 3.9, 10.8][level];
      const src = plant(kind, level);
      const g = new THREE.InstancedBufferGeometry();
      g.index = src.index;
      for (const k of ['position', 'normal', 'color', 'petal']) g.setAttribute(k, src.attributes[k]);
      const n = Math.round([L.near, L.mid, L.far][level] * q * Math.pow(o.density, [0.3, 0.7, 1.2][level]));
      const seed = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        // Plants stand together in loose families
        const fam = i % 5 && Math.random() < 0.8;
        const s = [0.34, 0.5, 0.9][level] / (2 * R);
        seed[i * 4] = fam ? (seed[i * 4 - 4] + (Math.random() - 0.5) * s + 1) % 1 : Math.random();
        seed[i * 4 + 1] = fam ? (seed[i * 4 - 3] + (Math.random() - 0.5) * s + 1) % 1 : Math.random();
        seed[i * 4 + 2] = Math.random();
        seed[i * 4 + 3] = Math.random();
      }
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
      g.instanceCount = n;
      g.userData.full = n;
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
      mat.onBeforeCompile = (s) => {
        for (const k of ['uTime', 'uMe', 'uFeet', 'uLieA', 'uLieB']) s.uniforms[k] = o.shared[k];
        s.uniforms.uTint = { value: TINTS[kind].map((h) => new THREE.Color(h)) };
        s.uniforms.uSunW = { value: o.sunDir };
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>
            attribute vec4 seed; attribute float petal; varying float vPetal;
            uniform float uTime; uniform vec3 uMe, uLieB, uTint[4]; uniform vec4 uFeet[2], uLieA;
            ${NOISE_GLSL} ${DRIFTS_GLSL}
            float landAt(vec2 w){ ${o.heightGlsl} }
            float roomAt(vec2 w){ ${o.roomGlsl} }
            vec3 fPos, fNor; float fShade;
            void grow(){
              float D = ${(R * 2).toFixed(1)};
              vec2 b = mod(seed.xy * D - uMe.xz + ${R.toFixed(1)}, D) - ${R.toFixed(1)};
              float r = length(b); vec2 w = uMe.xz + b;
              float want = drifts(w).${L.ch} * roomAt(w);
              float H = mix(${L.h[0].toFixed(2)}, ${L.h[1].toFixed(2)}, seed.z) * step(seed.w * 0.96 + 0.04, want);
              H *= ${fine ? `1.0 - smoothstep(3.7, 4.3, r + seed.z * 0.3)` : `smoothstep(${hollow.toFixed(1)} - 0.3, ${hollow.toFixed(1)} + 0.3, r + seed.z * 0.3) * (1.0 - smoothstep(${(R * (level === 1 ? 0.93 : 0.78)).toFixed(1)}, ${R.toFixed(1)}, r))`};
              float a = (seed.w * 2.0 - 1.0) * 1.5 + 2.2 * (fract(seed.w * 37.0) - 0.5);
              mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
              vec3 p = position; p.xz = rot * p.xz; fNor = normal; fNor.xz = rot * fNor.xz;
              ${['', 'p.xz *= 1.15;', 'p.xz *= 1.7;'][level]}
              p *= H;
              float y = clamp(position.y, 0.0, 1.1), y2 = y * y;
              // wind: long gusts crossing the field, each flower nodding in its own time
              float gust = 0.5 + 0.5 * sin(uTime * 0.7 - w.x * 0.22 - w.y * 0.13 + 1.6 * vnoise(w * 0.12));
              vec2 lean = vec2(0.10, 0.05) * (0.3 + gust) + 0.045 * vec2(sin(uTime * 2.3 + seed.z * 40.0), cos(uTime * 1.9 + seed.w * 50.0)) * (0.4 + gust);
              float press = 0.0;
              ${fine ? `
              for (int i = 0; i < 2; i++) {
                vec2 d = w - uFeet[i].xz; float k = exp(-dot(d, d) / 0.030) * uFeet[i].w;
                lean += normalize(d + 0.001) * k * 0.9; press = max(press, k);
              }
              // legs part the stems
              float leg = exp(-dot(b, b) / 0.10) * (1.0 - uLieA.w); lean += normalize(b + 0.001) * leg * 0.55;
              // and a body lying down makes its own bed
              vec2 ab = uLieB.xz - uLieA.xz; float h = clamp(dot(w - uLieA.xz, ab) / max(dot(ab, ab), 0.01), -0.15, 1.15);
              vec2 dl = w - uLieA.xz - ab * h; float bed = uLieA.w * (1.0 - smoothstep(0.24, 0.46, length(dl)));
              press = max(press, bed); lean += normalize(dl + 0.001) * bed * 0.5;` : ''}
              p.xz += lean * y2 * H; p.y *= (1.0 - 0.86 * press) * (1.0 - 0.35 * dot(lean, lean) * y);
              fNor = normalize(fNor + vec3(lean.x, 0.0, lean.y) * 0.5);
              fPos = vec3(w.x, landAt(w) - 0.012, w.y) + p;
              fShade = 1.0;
            }`)
          .replace('#include <beginnormal_vertex>', 'grow(); vec3 objectNormal = fNor;')
          .replace('#include <begin_vertex>', 'vec3 transformed = fPos; vPetal = petal;')
          .replace('#include <color_vertex>', `#include <color_vertex>
            { float pick = fract(seed.w * 91.7 + seed.z * 3.0); vec3 tn = pick < 0.42 ? uTint[0] : pick < 0.70 ? uTint[1] : pick < 0.88 ? uTint[2] : uTint[3];
              vColor.rgb *= mix(vec3(1.0), tn * (0.86 + 0.28 * seed.z), petal); }`);
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vPetal; uniform vec3 uSunW;')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            { // sunlight glowing through the petals
              float thru = pow(max(dot(normalize(vViewPosition), -normalize((viewMatrix * vec4(uSunW, 0.0)).xyz)), 0.0), 2.0);
              totalEmissiveRadiance += vColor.rgb * mix(0.05, 0.16 + 0.55 * thru, vPetal); }`);
      };
      mat.customProgramCacheKey = () => `flower-${kind}-${level}`;
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      out.push(mesh);
    }
  }
  return out;
}

const MAXP = 420;

/** Loose petals: kicked up by your steps, shaken from the tree, turning on the air and settling again. */
export class Petals {
  readonly mesh: THREE.InstancedMesh;
  private p = new Float32Array(MAXP * 3);
  private v = new Float32Array(MAXP * 3);
  private r = new Float32Array(MAXP * 4);
  private life = new Float32Array(MAXP);
  private size = new Float32Array(MAXP);
  private head = 0;
  private o = new THREE.Object3D();
  private tones: THREE.Color[];

  constructor(private ground: (x: number, z: number) => number) {
    const g = petal({ len: 1, wide: 0.42, cup: 0.35, curl: 0.15, notch: 0.06, narrow: 1.1 }, 3, 2, 0.8);
    g.translate(0, 0, -0.5);
    g.deleteAttribute('petal');
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.0 }), MAXP);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tones = [0xf29ac4, 0xe86aa6, 0xfff2f6, 0xff7a4a, 0xf0452a, 0xffffff, 0xa58be0, 0x8c74d6, 0xffc2dc].map((c) => new THREE.Color(c));
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < MAXP; i++) { this.mesh.setMatrixAt(i, this.o.matrix); this.mesh.setColorAt(i, this.tones[0]); }
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, tone = -1): void {
    const i = this.head++ % MAXP;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.r.set([Math.random() * 6.3, Math.random() * 6.3, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7], i * 4);
    this.life[i] = 6 + Math.random() * 4;
    this.size[i] = 0.024 + Math.random() * 0.020;
    this.mesh.setColorAt(i, this.tones[tone < 0 ? Math.floor(Math.random() * this.tones.length) : tone]);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** A foot comes down among the flowers. */
  burst(x: number, z: number, yaw: number, strength: number, amount: number): void {
    const n = Math.round(amount * (0.6 + strength));
    const y = this.ground(x, z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 0.25 + Math.random() * 0.9;
      this.add(x + Math.cos(a) * 0.13, y + 0.08 + Math.random() * 0.32, z + Math.sin(a) * 0.13,
        Math.cos(a) * s - Math.sin(yaw) * 0.55, 0.9 + Math.random() * 1.5, Math.sin(a) * s - Math.cos(yaw) * 0.55);
    }
  }

  update(dt: number, t: number): void {
    const { p, v, r, o } = this;
    for (let i = 0; i < MAXP; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3, q = i * 4;
      this.life[i] -= dt;
      const gy = this.ground(p[k], p[k + 2]) + 0.012;
      const down = p[k + 1] <= gy;
      if (!down) {
        const drag = Math.exp(-dt * 2.1);
        const wx = 0.28 + 0.25 * Math.sin(t * 0.7 + p[k] * 0.3), wz = 0.10 * Math.sin(t * 0.5 + i);
        v[k] = wx + (v[k] - wx) * drag + Math.sin(t * 3.1 + i * 2.3) * dt * 1.1;
        v[k + 1] = -0.34 + (v[k + 1] + 0.34) * drag + Math.sin(t * 2.3 + i) * dt * 0.5;
        v[k + 2] = wz + (v[k + 2] - wz) * drag + Math.cos(t * 2.7 + i * 1.7) * dt * 1.1;
        for (let a = 0; a < 3; a++) p[k + a] += v[k + a] * dt;
        r[q] += r[q + 2] * dt;
        r[q + 1] += r[q + 3] * dt;
        if (p[k + 1] < gy) { p[k + 1] = gy; r[q] = (Math.random() - 0.5) * 0.5; }
      }
      o.position.set(p[k], p[k + 1], p[k + 2]);
      o.rotation.set(r[q], r[q + 1], 0);
      o.scale.setScalar(this.size[i] * Math.min(1, this.life[i] / 1.2));
      if (this.life[i] <= 0) o.scale.setScalar(0);
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** A small flowering head for the blossom tree: a cluster of open five-petalled flowers. */
export function blossomGeometry(rng: () => number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const s = 0.058 + rng() * 0.026;
    const fl = ring(5, { len: s, wide: s * 0.48, cup: 0.35, curl: 0.05, notch: 0.12, narrow: 1.2 }, 1, 1, 0.8);
    const e = new THREE.Euler((rng() - 0.5) * 2.6, rng() * 6.3, (rng() - 0.5) * 2.6);
    const m = new THREE.Matrix4().makeRotationFromEuler(e).setPosition((rng() - 0.5) * 0.40, (rng() - 0.5) * 0.32, (rng() - 0.5) * 0.40);
    for (const g of fl) { g.applyMatrix4(m); parts.push(g); }
  }
  const g = mergeGeometries(parts)!;
  g.deleteAttribute('petal');
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** The flower a written page becomes: two rings of paper petals, still carrying the lines. */
export function paperFlowerGeometry(): THREE.BufferGeometry {
  const parts = [
    ...ring(7, { len: 0.050, wide: 0.019, cup: 0.42, curl: 0.12, narrow: 1.15 }, 5, 4, 0.52),
    ...ring(6, { len: 0.037, wide: 0.015, cup: 0.85, curl: 0.10, narrow: 1.1 }, 5, 4, 0.46, 0.4, 0.003),
    ...ring(4, { len: 0.022, wide: 0.011, cup: 1.3, curl: 0, narrow: 1.0 }, 4, 3, 0.42, 0.9, 0.006),
  ];
  const g = mergeGeometries(parts)!;
  g.deleteAttribute('petal');
  g.computeVertexNormals();
  return g;
}

export function loosePetalGeometry(): THREE.BufferGeometry {
  const g = petal({ len: 0.046, wide: 0.018, cup: 0.4, curl: 0.12, narrow: 1.1 }, 4, 3, 0.9);
  g.translate(0, 0, -0.023);
  g.deleteAttribute('petal');
  g.computeVertexNormals();
  return g;
}
