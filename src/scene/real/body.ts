import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Posture } from '../../types/afterthought';
import { AssetScope } from './assets';

/**
 * The visitor's own body: jeans, sneakers and a hoodie hem, seen from the eyes.
 * Feet are planted in WORLD space and stay locked there while the other foot
 * swings, so shoes really press on the ground instead of sliding over it.
 */

const RINGS = 44;
const SEGS = 22;
const THIGH = 0.44;
const SHIN = 0.43;
const ANKLE = 0.085;

type V3 = THREE.Vector3;
const v = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function table(xs: number[], ys: number[], t: number): number {
  if (t <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (t <= xs[i]) {
      const k = (t - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return ys[i - 1] + (ys[i] - ys[i - 1]) * k * k * (3 - 2 * k);
    }
  }
  return ys[ys.length - 1];
}

/** A cloth tube re-shaped every frame along a bent limb, with folds that react to the bend. */
class ClothTube {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private c = v();
  private c2 = v();
  private t = v();
  private side = v();
  private front = v();
  private a = v();
  private b = v();

  constructor(
    material: THREE.Material,
    private radius: (t: number) => [number, number],
    private folds: (t: number, ang: number, bend: number) => number,
    uvScale: [number, number]
  ) {
    const geo = new THREE.BufferGeometry();
    const n = (RINGS + 1) * (SEGS + 1);
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(n * 2);
    const idx: number[] = [];
    for (let i = 0; i <= RINGS; i++) {
      for (let j = 0; j <= SEGS; j++) {
        const k = i * (SEGS + 1) + j;
        uv[k * 2] = (j / SEGS) * uvScale[0];
        uv[k * 2 + 1] = (i / RINGS) * uvScale[1];
        if (i < RINGS && j < SEGS) idx.push(k, k + 1, k + SEGS + 1, k + 1, k + SEGS + 2, k + SEGS + 1);
      }
    }
    geo.setAttribute('position', this.pos);
    geo.setAttribute('normal', this.nor);
    geo.setAttribute('color', this.col);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  private sample(p0: V3, p1: V3, p2: V3, t: number, out: V3): V3 {
    // Polyline softened around the middle joint
    const w = 0.13;
    const k = THREE.MathUtils.clamp((t - (0.5 - w)) / (2 * w), 0, 1);
    if (k <= 0) return out.copy(p0).lerp(p1, t * 2);
    if (k >= 1) return out.copy(p1).lerp(p2, t * 2 - 1);
    this.a.copy(p0).lerp(p1, (0.5 - w) * 2);
    this.b.copy(p1).lerp(p2, w * 2);
    const m = 1 - k;
    return out
      .set(0, 0, 0)
      .addScaledVector(this.a, m * m)
      .addScaledVector(p1, 2 * m * k)
      .addScaledVector(this.b, k * k);
  }

  shape(p0: V3, p1: V3, p2: V3, right: V3, wet = 0): void {
    const u1 = this.c.copy(p1).sub(p0).normalize();
    const u2 = this.c2.copy(p2).sub(p1).normalize();
    const bend = Math.acos(THREE.MathUtils.clamp(u1.dot(u2), -1, 1));
    const P = this.pos.array as Float32Array;
    const C = this.col.array as Float32Array;
    const W = SEGS + 1;
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS;
      this.sample(p0, p1, p2, Math.min(1, t + 0.01), this.t);
      this.sample(p0, p1, p2, Math.max(0, t - 0.01), this.c2);
      this.t.sub(this.c2).normalize();
      this.sample(p0, p1, p2, t, this.c);
      this.side.copy(right).addScaledVector(this.t, -right.dot(this.t)).normalize();
      this.front.crossVectors(this.side, this.t).normalize();
      const [ra, rb] = this.radius(t);
      // Water climbs the cloth with a ragged edge
      const soak = (a: number) => 1 - 0.56 * wet * THREE.MathUtils.smoothstep(t + 0.022 * Math.sin(a * 3) + 0.014 * Math.sin(a * 7 + 1), 0.90 - 0.24 * wet, 0.97 - 0.24 * wet);
      for (let j = 0; j <= SEGS; j++) {
        const ang = ((j % SEGS) / SEGS) * Math.PI * 2;
        const f = this.folds(t, ang, bend);
        const cs = Math.cos(ang) * (ra + f);
        const sn = Math.sin(ang) * (rb + f);
        const k = (i * W + j) * 3;
        P[k] = this.c.x + this.side.x * cs + this.front.x * sn;
        P[k + 1] = this.c.y + this.side.y * cs + this.front.y * sn;
        P[k + 2] = this.c.z + this.side.z * cs + this.front.z * sn;
        const shade = THREE.MathUtils.clamp(1 + f * 42, 0.5, 1.12);
        C[k] = C[k + 1] = C[k + 2] = shade * (wet > 0 ? soak(ang) : 1);
      }
    }
    const N = this.nor.array as Float32Array;
    for (let i = 0; i <= RINGS; i++) {
      const i0 = Math.max(0, i - 1) * W;
      const i1 = Math.min(RINGS, i + 1) * W;
      for (let j = 0; j <= SEGS; j++) {
        const jm = (j + SEGS - 1) % SEGS;
        const jp = (j + 1) % SEGS;
        const a0 = (i * W + jm) * 3;
        const a1 = (i * W + jp) * 3;
        const b0 = (i0 + j) * 3;
        const b1 = (i1 + j) * 3;
        const ax = P[a1] - P[a0], ay = P[a1 + 1] - P[a0 + 1], az = P[a1 + 2] - P[a0 + 2];
        const bx = P[b1] - P[b0], by = P[b1 + 1] - P[b0 + 1], bz = P[b1 + 2] - P[b0 + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        const k = (i * W + j) * 3;
        N[k] = nx; N[k + 1] = ny; N[k + 2] = nz;
      }
    }
    this.pos.needsUpdate = this.nor.needsUpdate = this.col.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- sneakers

const shoeHalf = (s: number) =>
  table([0, 0.12, 0.3, 0.48, 0.68, 0.84, 1], [0.034, 0.037, 0.0345, 0.038, 0.0485, 0.046, 0.036], s) *
  Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * s - 1), 7)), 0.5);
const shoeBend = (s: number) => table([0, 0.35, 0.7, 1], [0, 0.002, -0.004, -0.014], s);
const shoeTop = (s: number) =>
  table([0, 0.06, 0.2, 0.34, 0.46, 0.58, 0.72, 0.86, 1], [0.052, 0.07, 0.083, 0.088, 0.078, 0.064, 0.05, 0.041, 0.018], s);
const shoeZ = (s: number) => 0.088 - 0.292 * s;
const shoeSpring = (s: number) => 0.016 * Math.pow(THREE.MathUtils.clamp((s - 0.72) / 0.28, 0, 1), 2);

function upperPoint(s: number, ang: number, inflate: number, mirror: number): V3 {
  const w = shoeHalf(s) * 0.955 + inflate;
  const c = Math.cos(ang);
  const x = shoeBend(s) + w * Math.sign(c) * Math.pow(Math.abs(c), 0.78);
  const y = 0.027 + shoeSpring(s) + (shoeTop(s) + inflate) * Math.pow(Math.max(0, Math.sin(ang)), 0.82);
  return new THREE.Vector3(x * mirror, y, shoeZ(s));
}

function gridGeometry(rows: number, cols: number, fn: (i: number, j: number) => V3, flip: boolean, uv: [number, number]) {
  const g = new THREE.BufferGeometry();
  const p: number[] = [];
  const t: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const q = fn(i / rows, j / cols);
      p.push(q.x, q.y, q.z);
      t.push((i / rows) * uv[0], (j / cols) * uv[1]);
      if (i < rows && j < cols) {
        const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
        if (flip) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildShoe(mirror: 1 | -1, mats: { canvas: THREE.Material; rubber: THREE.Material; lace: THREE.Material; metal: THREE.Material; stripe: THREE.Material }) {
  const shoe = new THREE.Group();
  const flip = mirror > 0;
  const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    shoe.add(mesh);
  };

  add(gridGeometry(44, 26, (a, b) => upperPoint(ease(a), b * Math.PI, 0, mirror), flip, [3.2, 2.2]), mats.canvas);

  // Rubber sidewall wrapped all the way round, slightly proud of the canvas
  const prof: Array<[number, number]> = [[0, 0.0], [0.90, 0.001], [1.0, 0.006], [1.025, 0.017], [1.015, 0.029], [0.985, 0.0335], [0.90, 0.034]];
  const wall = (k: number) => (a: number, b: number) => {
    const s = ease(a);
    const f = b * (prof.length - 1);
    const i = Math.min(prof.length - 2, Math.floor(f));
    const q = f - i;
    const w = shoeHalf(s) + 0.0022;
    const r = THREE.MathUtils.lerp(prof[i][0], prof[i + 1][0], q);
    const y = THREE.MathUtils.lerp(prof[i][1], prof[i + 1][1], q);
    return new THREE.Vector3((shoeBend(s) + k * w * r) * mirror, y + shoeSpring(s), shoeZ(s) + (s - 0.5) * 0.006 * r);
  };
  add(mergeGeometries([gridGeometry(44, 12, wall(1), !flip, [1, 1]), gridGeometry(44, 12, wall(-1), flip, [1, 1])])!, mats.rubber);
  // Thin foxing stripe
  const stripe = (k: number) => (a: number, b: number) => {
    const s = ease(a);
    return new THREE.Vector3((shoeBend(s) + k * ((shoeHalf(s) + 0.0022) * 1.026 + 0.0003)) * mirror, 0.0205 + b * 0.0032 + shoeSpring(s), shoeZ(s) + (s - 0.5) * 0.0066);
  };
  add(mergeGeometries([gridGeometry(44, 1, stripe(1), !flip, [1, 1]), gridGeometry(44, 1, stripe(-1), flip, [1, 1])])!, mats.stripe);

  // Rubber toe cap
  add(gridGeometry(14, 26, (a, b) => {
    const edge = 0.815 + 0.03 * Math.pow(Math.abs(b - 0.5) * 2, 2) * -1;
    return upperPoint(edge + (1 - edge) * Math.sin(a * 1.5708), b * Math.PI, 0.0022 * Math.min(1, a * 6), mirror);
  }, flip, [1, 1]), mats.rubber);

  // Tongue panel, eyelets, laces and a bow
  const laces: THREE.BufferGeometry[] = [];
  const eyelets: THREE.BufferGeometry[] = [];
  const tube = (pts: V3[], r: number, n = 16) => laces.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 6, false));
  for (let i = 0; i < 6; i++) {
    const s = 0.49 + i * 0.05;
    const spread = 0.60 - i * 0.025;
    for (const dir of [1, -1]) {
      const pts: V3[] = [];
      for (let k = 0; k <= 6; k++) {
        const q = k / 6;
        pts.push(upperPoint(s + (q - 0.5) * 0.045 * dir * (i % 2 ? 1 : 0.9), Math.PI / 2 + (q * 2 - 1) * spread, 0.0032 + 0.0028 * Math.sin(q * Math.PI) + (dir > 0 ? 0.0012 : 0), mirror));
      }
      tube(pts, 0.0028);
    }
    for (const side of [1, -1]) {
      const e = new THREE.TorusGeometry(0.0034, 0.0011, 6, 12);
      const c = upperPoint(s, Math.PI / 2 + side * (spread + 0.06), 0.0012, mirror);
      const n = c.clone().sub(new THREE.Vector3(shoeBend(s) * mirror, 0.02, c.z)).normalize();
      e.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n));
      e.translate(c.x, c.y, c.z);
      eyelets.push(e);
    }
  }
  const k0 = upperPoint(0.5, Math.PI / 2, 0.009, mirror);
  for (const d of [1, -1]) {
    tube([k0.clone(), k0.clone().add(new THREE.Vector3(0.018 * d, 0.011, -0.006)), k0.clone().add(new THREE.Vector3(0.039 * d, -0.001, -0.016)), k0.clone().add(new THREE.Vector3(0.033 * d, -0.007, -0.025)), k0.clone().add(new THREE.Vector3(0.013 * d, 0.001, -0.010)), k0.clone()], 0.0027, 28);
    tube([k0.clone(), k0.clone().add(new THREE.Vector3(0.016 * d, 0.002, -0.014)), k0.clone().add(new THREE.Vector3(0.030 * d, -0.013, -0.034)), k0.clone().add(new THREE.Vector3(0.041 * d, -0.026, -0.043))], 0.0025, 20);
  }
  const knot = new THREE.SphereGeometry(0.0058, 10, 8);
  knot.translate(k0.x, k0.y, k0.z);
  laces.push(knot);
  add(mergeGeometries(laces)!, mats.lace);
  add(mergeGeometries(eyelets)!, mats.metal);
  return shoe;
}

// ---------------------------------------------------------------- the body

interface Foot {
  side: 1 | -1;
  pos: V3;
  yaw: number;
  from: V3;
  fromYaw: number;
  swing: number; // -1 planted, else 0..1
  dur: number;
  shoe: THREE.Group;
  leg: ClothTube;
}

export interface BodyFrame {
  pos: V3;
  lookYaw: number;
  velocity: number;
  posture: Posture;
  ambient: boolean;
  calm: boolean;
  /** Carried by water: no footsteps, legs hang and kick gently. */
  afloat?: boolean;
  heightAt: (x: number, z: number) => number;
}

interface Pose { eyeU: number; hipF: number; hipU: number; chestF: number; chestU: number; }
const POSES: Record<Posture, Pose> = {
  stand: { eyeU: 1.63, hipF: -0.14, hipU: 0.9, chestF: -0.17, chestU: 1.34 },
  sit: { eyeU: 0.84, hipF: 0.06, hipU: 0.13, chestF: -0.16, chestU: 0.54 },
  lie: { eyeU: 0.43, hipF: 0.84, hipU: 0.10, chestF: 0.02, chestU: 0.035 },
};

export class FirstPersonBody {
  readonly group = new THREE.Group();
  /** Camera height above the ground, already blended between postures. */
  eyeHeight = POSES.stand.eyeU;
  bob = 0;
  sway = 0;
  bodyYaw = 0;
  onStep: ((x: number, z: number, yaw: number, side: number, strength: number) => void) | null = null;
  readonly feet: [Foot, Foot];
  readonly hip = v();
  /** 0 standing … 1 fully lying */
  lieAmount = 0;
  /** 0 dry … 1 soaked shoes and trouser hems. */
  wetness = 0;
  /** 0 upright … 1 crouched, hands near the ground. */
  crouch = 0;
  /** Shared with the hand that holds the bottle. */
  cloth: { denim: THREE.Texture; leather: THREE.Texture } | null = null;
  private shoeMats: Array<{ m: THREE.MeshStandardMaterial; c: THREE.Color; r: number; dark: number; gloss: number }> = [];

  private pose: Pose = { ...POSES.stand };
  private torso: ClothTube;
  private upper: THREE.Mesh;
  private last: 0 | 1 = 1;
  private clock = 0;
  private right = v();
  private fwd = v();
  private chest = v();
  private mid = v();
  private hipJ = v();
  private knee = v();
  private ankle = v();
  private d = v();
  private pole = v();
  private groundMat = new THREE.Quaternion();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private disposables: Array<{ dispose: () => void }> = [];
  private rest = 0;

  static async load(scope: AssetScope): Promise<FirstPersonBody> {
    const [denim, leather] = await Promise.all([scope.pbr('denim_fabric'), scope.pbr('fabric_leather_01')]);
    const b = new FirstPersonBody(denim, leather);
    b.cloth = { denim: denim.normalMap, leather: leather.normalMap };
    return b;
  }

  private constructor(
    denim: { map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture },
    leather: { map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture }
  ) {
    const std = (p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial(p);
      this.disposables.push(m);
      return m;
    };
    const jeans = std({ map: denim.map, normalMap: denim.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.94, vertexColors: true, color: 0xcdb9a6, side: THREE.DoubleSide });
    const hoodie = std({ normalMap: denim.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.98, vertexColors: true, color: 0x6d7368, side: THREE.DoubleSide });
    const mats = {
      canvas: std({ normalMap: denim.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.92, color: 0x2a2f38, side: THREE.DoubleSide }),
      rubber: std({ normalMap: leather.normalMap, normalScale: new THREE.Vector2(0.18, 0.18), roughness: 0.52, color: 0xd8d3c6, side: THREE.DoubleSide }),
      lace: std({ roughness: 0.9, color: 0xe2ddd1 }),
      metal: std({ roughness: 0.34, metalness: 0.9, color: 0xa9abad }),
      stripe: std({ roughness: 0.55, color: 0x31405a, side: THREE.DoubleSide }),
    };

    this.shoeMats = [[mats.canvas, 0.62, 0.34], [mats.lace, 0.42, 0.45], [mats.rubber, 0.10, 0.12], [mats.stripe, 0.3, 0.15]].map(([m, dark, gloss]) => {
      const q = m as THREE.MeshStandardMaterial;
      return { m: q, c: q.color.clone(), r: q.roughness, dark: dark as number, gloss: gloss as number };
    });
    const legR = (t: number): [number, number] => {
      const a = table([0, 0.2, 0.44, 0.52, 0.66, 0.88, 1], [0.080, 0.077, 0.063, 0.061, 0.060, 0.052, 0.054], t);
      return [a, a * 1.04];
    };
    const legFolds = (seed: number) => (t: number, ang: number, bend: number) => {
      const back = 0.5 - 0.5 * Math.sin(ang);
      const knee = Math.exp(-Math.pow((t - 0.5) / 0.085, 2));
      const hem = Math.exp(-Math.pow((t - 0.93) / 0.075, 2));
      const hip = Math.exp(-Math.pow(t / 0.13, 2));
      const w = Math.sin(ang * 2 + seed) * 1.3 + Math.sin(ang * 3 + seed * 2.1) * 0.6;
      return (
        knee * (0.0016 + 0.0052 * Math.min(1, bend) * (0.35 + back)) * Math.sin(t * 118 + w * 1.5) +
        hem * 0.0038 * Math.sin(t * 128 + w * 1.9 + seed) +
        hip * (0.0015 + 0.006 * Math.min(1, bend)) * Math.sin(t * 72 + w) +
        0.0021 * Math.sin(t * 21 + ang * 2 + seed * 3) * Math.sin(ang * 1 + t * 9) +
        // outer seam ridge
        0.0017 * Math.exp(-Math.pow(Math.sin(ang / 2) / 0.09, 2))
      );
    };

    const makeFoot = (side: 1 | -1): Foot => {
      const leg = new ClothTube(jeans, legR, legFolds(side * 1.7 + 2), [2.2, 4.6]);
      const shoe = buildShoe(side, mats);
      this.group.add(leg.mesh, shoe);
      return { side, pos: v(), yaw: 0, from: v(), fromYaw: 0, swing: -1, dur: 0.5, shoe, leg };
    };
    this.feet = [makeFoot(-1), makeFoot(1)];
    this.torso = new ClothTube(
      hoodie,
      // Lying on the back the belly settles flat
      (t) => [table([0, 0.1, 0.5, 1], [0.172, 0.178, 0.168, 0.186], t) * (1 - 0.08 * this.lieAmount), table([0, 0.1, 0.5, 1], [0.118, 0.124, 0.116, 0.122], t) * (1 - 0.36 * this.lieAmount)],
      (t, a, bend) => 0.0034 * Math.sin(t * 40 + Math.sin(a * 2) * 2) * (0.4 + Math.min(1, bend)) + 0.004 * Math.sin(a * 3 + t * 8) + (t < 0.07 ? 0.006 * Math.cos(t * 180) : 0),
      [5, 3.4]
    );
    this.group.add(this.torso.mesh);

    // Head, shoulders and arms are never seen from the eyes, but their shadow is
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.disposables.push(unseen);
    const head = new THREE.SphereGeometry(0.105, 14, 10);
    head.scale(0.82, 1.2, 1);
    head.translate(0, 0.02, 0.09);
    const neck = new THREE.CylinderGeometry(0.055, 0.075, 0.2, 8);
    neck.translate(0, -0.15, 0.1);
    const parts: THREE.BufferGeometry[] = [head, neck];
    for (const s of [-1, 1]) {
      const arm = new THREE.CapsuleGeometry(0.046, 0.56, 4, 8);
      arm.rotateZ(s * 0.1);
      arm.translate(s * 0.235, -0.56, 0.1);
      parts.push(arm);
    }
    const yoke = new THREE.CapsuleGeometry(0.08, 0.3, 4, 8);
    yoke.rotateZ(Math.PI / 2);
    yoke.translate(0, -0.29, 0.1);
    parts.push(yoke);
    this.upper = new THREE.Mesh(mergeGeometries(parts)!, unseen);
    parts.forEach((g) => g.dispose());
    this.upper.castShadow = true;
    this.upper.rotation.order = 'YXZ';
    this.group.add(this.upper);
  }

  /** Put the body down somewhere new without taking a step. */
  teleport(pos: V3, yaw: number, heightAt: (x: number, z: number) => number, posture: Posture): void {
    this.bodyYaw = yaw;
    this.pose = { ...POSES[posture] };
    this.lieAmount = posture === 'lie' ? 1 : 0;
    this.rest = posture === 'stand' ? 0 : 1;
    for (const f of this.feet) {
      this.neutral(f, pos, yaw, posture, heightAt, f.pos);
      f.yaw = yaw - f.side * 0.1;
      f.swing = -1;
    }
  }

  private neutral(f: Foot, pos: V3, yaw: number, posture: Posture, h: BodyFrame['heightAt'], out: V3): V3 {
    let fo = 0.03 + f.side * 0.02;
    let ri = 0.105;
    if (posture === 'sit') { fo = f.side < 0 ? 0.74 : 0.62; ri = 0.15; }
    if (posture === 'lie') { fo = f.side < 0 ? 1.80 : 1.785; ri = 0.15; }
    const sx = -Math.sin(yaw), sz = -Math.cos(yaw);
    out.set(pos.x + sx * fo - sz * ri * f.side, 0, pos.z + sz * fo + sx * ri * f.side);
    out.y = h(out.x, out.z);
    return out;
  }

  private begin(f: Foot, dur: number): void {
    f.from.copy(f.pos);
    f.fromYaw = f.yaw;
    f.swing = 0;
    f.dur = dur;
  }

  update(dt: number, fr: BodyFrame): void {
    this.clock += dt;
    const { posture, heightAt: h } = fr;
    const k = 1 - Math.exp(-dt * (fr.calm ? 9 : 3.1));
    const goal = POSES[posture];
    for (const key of Object.keys(goal) as Array<keyof Pose>) this.pose[key] += (goal[key] - this.pose[key]) * k;
    this.lieAmount += ((posture === 'lie' ? 1 : 0) - this.lieAmount) * k;
    this.rest += ((posture === 'stand' ? 0 : 1) - this.rest) * k;
    const cr = this.crouch * (1 - this.rest);
    const hipU = THREE.MathUtils.lerp(this.pose.hipU, 0.36, cr);
    const hipF = THREE.MathUtils.lerp(this.pose.hipF, -0.30, cr);
    this.eyeHeight = THREE.MathUtils.lerp(this.pose.eyeU, 0.92, cr);
    this.wetness = Math.max(0, this.wetness - dt * 0.006);
    for (const s of this.shoeMats) {
      s.m.color.copy(s.c).multiplyScalar(1 - s.dark * this.wetness);
      s.m.roughness = THREE.MathUtils.lerp(s.r, s.gloss, this.wetness);
    }

    const speed = Math.abs(fr.velocity);
    const walking = posture === 'stand' && speed > 0.08;
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    if (posture === 'stand') {
      const off = wrap(fr.lookYaw - this.bodyYaw);
      if (walking) this.bodyYaw += off * (1 - Math.exp(-dt * 7));
      else if (Math.abs(off) > 0.6) this.bodyYaw += (off - Math.sign(off) * 0.58) * (1 - Math.exp(-dt * 6));
    }
    const yaw = this.bodyYaw;
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));

    // ---- footsteps
    const stride = 0.36 + 0.24 * speed;
    const swinging = this.feet.find((f) => f.swing >= 0);
    if (fr.afloat) {
      for (const f of this.feet) {
        this.neutral(f, fr.pos, yaw, posture, h, f.pos);
        const kick = Math.sin(this.clock * (fr.calm ? 1.2 : 2.4) + (f.side > 0 ? Math.PI : 0));
        if (posture === 'stand') f.pos.addScaledVector(this.fwd, -0.16 + kick * 0.16).y += 0.16 + kick * 0.05;
        else f.pos.y += 0.02 + kick * 0.018;
        f.yaw = yaw - f.side * 0.1;
        f.swing = -1;
      }
    } else if (!swinging) {
      if (walking) {
        const next = this.feet[1 - this.last];
        this.begin(next, THREE.MathUtils.clamp(stride / Math.max(speed, 0.5), 0.34, 0.72));
        this.last = (1 - this.last) as 0 | 1;
      } else {
        let worst: Foot | null = null;
        let far = posture === 'stand' ? 0.09 : 0.03;
        for (const f of this.feet) {
          const need = this.neutral(f, fr.pos, yaw, posture, h, this.d).distanceTo(f.pos) + Math.abs(wrap(f.yaw - yaw)) * 0.12;
          if (need > far) { far = need; worst = f; }
        }
        if (worst) {
          this.begin(worst, posture === 'stand' ? 0.42 : 0.6);
          this.last = this.feet.indexOf(worst) as 0 | 1;
        }
      }
    }

    for (const f of this.feet) {
      let lift = 0;
      let pitch = 0;
      if (f.swing >= 0) {
        f.swing = Math.min(1, f.swing + dt / f.dur);
        const t = f.swing;
        const target = this.neutral(f, fr.pos, yaw, posture, h, this.d);
        if (walking) {
          const ahead = fr.velocity * (1 - t) * f.dur + Math.sign(fr.velocity) * stride * 0.5;
          target.addScaledVector(this.fwd, ahead);
          target.y = h(target.x, target.z);
        }
        const s = t * t * (3 - 2 * t);
        f.pos.copy(f.from).lerp(target, s);
        f.yaw = f.fromYaw + wrap(yaw - f.side * 0.1 - f.fromYaw) * s;
        f.pos.y = Math.max(f.pos.y, h(f.pos.x, f.pos.z));
        const high = walking ? 0.055 + 0.03 * speed : 0.05;
        lift = high * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02)), 1.1);
        pitch = walking ? -0.62 * Math.sin(Math.PI * Math.min(1, t * 1.7)) * (t < 0.59 ? 1 : 0) + 0.3 * Math.max(0, Math.sin(Math.PI * (t - 0.5) * 2)) * (t > 0.5 ? 1 : 0) : -0.15 * Math.sin(Math.PI * t);
        if (t >= 1) {
          f.swing = -1;
          if (posture === 'stand') this.onStep?.(f.pos.x, f.pos.z, f.yaw, f.side, walking ? Math.min(1, 0.55 + speed * 0.3) : 0.3);
        }
      } else if (walking) {
        // The heel peels off the ground as the body passes over the foot
        const behind = -this.d.copy(f.pos).sub(fr.pos).dot(this.fwd) * Math.sign(fr.velocity);
        pitch = -0.5 * THREE.MathUtils.smoothstep(behind, 0.16, 0.5);
      }

      if (fr.afloat && posture === 'stand') pitch = -0.75;
      // Toes point to the sky when lying with the leg straight
      const flat = this.lieAmount * (f.side < 0 ? 1 : 0.94);
      pitch += flat * 1.22;
      const splay = -f.side * flat * 0.34;

      // ---- solve the leg
      const hipJ = this.hipJ.copy(fr.pos).addScaledVector(this.fwd, hipF).addScaledVector(this.right, f.side * (0.092 + 0.03 * cr));
      hipJ.y = THREE.MathUtils.lerp(fr.pos.y, h(hipJ.x, hipJ.z), this.rest) + hipU + this.bob * 0.8;

      // Ground tilt under the shoe
      const e = 0.09;
      const gx = h(f.pos.x - e, f.pos.z) - h(f.pos.x + e, f.pos.z);
      const gz = h(f.pos.x, f.pos.z - e) - h(f.pos.x, f.pos.z + e);
      this.groundMat.setFromUnitVectors(UP, this.d.set(gx, 2 * e, gz).normalize());
      this.e.set(pitch, f.yaw + splay, 0);
      this.q.setFromEuler(this.e).premultiply(this.groundMat);

      // Pivot about the ball of the foot when the heel is raised, about the heel otherwise
      const pivotZ = pitch < 0 ? -0.13 : 0.085 * 0.8;
      const piv = this.d.set(0, 0, pivotZ);
      const flatOff = piv.clone().applyAxisAngle(UP, f.yaw + splay);
      const rotOff = piv.applyQuaternion(this.q);
      f.shoe.position.copy(f.pos).add(flatOff).sub(rotOff);
      f.shoe.position.y += lift + 0.001;
      f.shoe.quaternion.copy(this.q);

      const ankle = this.ankle.set(0, ANKLE, 0.004).applyQuaternion(this.q).add(f.shoe.position);
      const to = this.d.copy(ankle).sub(hipJ);
      const maxL = (THIGH + SHIN) * 0.998;
      let L = to.length();
      if (L > maxL) {
        // Let the hip sink a little rather than tearing the leg
        hipJ.addScaledVector(to, (L - maxL) / L);
        to.copy(ankle).sub(hipJ);
        L = maxL;
      }
      const a = (THIGH * THIGH - SHIN * SHIN + L * L) / (2 * L);
      const rise = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
      to.divideScalar(L);
      this.pole.copy(this.fwd).multiplyScalar(1 - this.rest * 0.75).addScaledVector(UP, this.rest).addScaledVector(this.right, f.side * 0.12);
      this.pole.addScaledVector(to, -this.pole.dot(to)).normalize();
      this.knee.copy(hipJ).addScaledVector(to, a).addScaledVector(this.pole, rise);
      // Trouser leg ends over the collar of the shoe
      ankle.addScaledVector(this.d.set(0, -1, 0).applyQuaternion(this.q), 0.018);
      f.leg.shape(hipJ, this.knee, ankle, this.right, this.wetness);
    }

    // ---- head motion comes from the steps themselves
    const sw = this.feet.find((f) => f.swing >= 0);
    const wantBob = walking && sw && !fr.calm ? (Math.sin(Math.PI * sw.swing) - 0.55) * 0.026 : 0;
    const wantSway = walking && sw && !fr.calm ? -sw.side * Math.sin(Math.PI * sw.swing) * 0.014 : 0;
    const bk = 1 - Math.exp(-dt * 14);
    this.bob += (wantBob - this.bob) * bk;
    this.sway += (wantSway - this.sway) * bk;

    // ---- torso, breathing
    const breath = Math.sin(this.clock * 1.35) * (fr.calm ? 0.001 : 0.004);
    const place = (out: V3, f: number, u: number) => {
      out.copy(fr.pos).addScaledVector(this.fwd, f);
      out.y = THREE.MathUtils.lerp(fr.pos.y, h(out.x, out.z), this.rest) + u + this.bob * 0.8;
    };
    place(this.hip, hipF, hipU - 0.02 * (1 - this.rest) + 0.01);
    place(this.chest, THREE.MathUtils.lerp(this.pose.chestF, -0.20, cr), THREE.MathUtils.lerp(this.pose.chestU, 0.68, cr) + breath);
    this.mid.copy(this.hip).lerp(this.chest, 0.5);
    this.mid.y += breath * 1.4;
    // Runs chest → hip so its "front" faces forward / up like the legs do
    this.torso.shape(this.chest, this.mid, this.hip, this.right);
    this.upper.position.copy(fr.pos);
    this.upper.position.y += this.eyeHeight + this.bob;
    this.upper.rotation.set(this.lieAmount * 1.1, yaw, 0);
    this.group.visible = !fr.ambient;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.disposables.forEach((m) => m.dispose());
  }
}
