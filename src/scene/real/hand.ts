import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Radius of the bottle the hand closes around, in metres. */
export const BOTTLE_R = 0.036;

type P = [number, number, number, number]; // x, y, z, radius

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Distance to a chain of tapered capsules, softly joined like flesh over joints. */
function chain(pts: P[], x: number, y: number, z: number, k: number): number {
  let d = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
    const e = Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (a[3] + (b[3] - a[3]) * h);
    d = i ? smin(d, e, k) : e;
  }
  return d;
}

/** Turns a distance field into one smooth, shaded skin. */
function skinMesh(sdf: (x: number, y: number, z: number) => number, min: number[], size: number[], warmAt: P[]): THREE.BufferGeometry {
  // ---- surface nets
  const H = 0.0026;
  const n = size.map((v) => Math.ceil(v / H));
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const D = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) D[at(i, j, k)] = sdf(min[0] + i * H, min[1] + j * H, min[2] + k * H);
  const vid = new Int32Array(D.length).fill(-1);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, x = 0, y = 0, z = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = e & 1, w = (e >> 1) & 1;
      const o = ax === 0 ? [0, u, w] : ax === 1 ? [u, 0, w] : [u, w, 0];
      const q = [o[0] + (ax === 0 ? 1 : 0), o[1] + (ax === 1 ? 1 : 0), o[2] + (ax === 2 ? 1 : 0)];
      const d0 = D[at(i + o[0], j + o[1], k + o[2])], d1 = D[at(i + q[0], j + q[1], k + q[2])];
      if (d0 < 0 === d1 < 0) continue;
      const t = d0 / (d0 - d1);
      x += i + o[0] + (q[0] - o[0]) * t; y += j + o[1] + (q[1] - o[1]) * t; z += k + o[2] + (q[2] - o[2]) * t; c++;
    }
    if (!c) continue;
    x = min[0] + (x / c) * H; y = min[1] + (y / c) * H; z = min[2] + (z / c) * H;
    const e = 0.0012;
    const g = new THREE.Vector3(sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)).normalize();
    vid[at(i, j, k)] = pos.length / 3;
    pos.push(x, y, z); nor.push(g.x, g.y, g.z); uv.push(Math.atan2(z, x) * 1.6, y * 22);
    // Blood near the surface at joints and fingertips, shade between the fingers
    let warm = 0;
    for (const m of warmAt) warm = Math.max(warm, 1 - Math.hypot(x - m[0], y - m[1], z - m[2]) / 0.017);
    const gap = Math.min(1, Math.max(0, sdf(x + g.x * 0.006, y + g.y * 0.006, z + g.z * 0.006) / 0.006));
    const s = 0.52 + 0.48 * gap;
    col.push(s, s * (1 - 0.13 * Math.max(0, warm)), s * (1 - 0.17 * Math.max(0, warm)));
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = D[at(i, j, k)] < 0;
    if (s !== D[at(i + 1, j, k)] < 0) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !s);
    if (s !== D[at(i, j + 1, k)] < 0) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !s);
    if (s !== D[at(i, j, k + 1)] < 0) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !s);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Hoodie sleeve with a ribbed cuff, long enough to leave the view. */
function sleeveMesh(a: THREE.Vector3, dir: THREE.Vector3): THREE.BufferGeometry {
  const LEN = 0.95;
  const cloth = new THREE.CylinderGeometry(1, 1, 1, 40, 80, true);
  const cp = cloth.attributes.position as THREE.BufferAttribute;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const v = new THREE.Vector3();
  for (let i = 0; i < cp.count; i++) {
    const t = cp.getY(i) + 0.5;
    const ang = Math.atan2(cp.getZ(i), cp.getX(i));
    const cuff = t < 0.065;
    const r = cuff
      ? 0.0305 + 0.0011 * Math.cos(ang * 34) + 0.002 * Math.sin((t / 0.065) * Math.PI)
      : 0.033 + 0.017 * THREE.MathUtils.smoothstep(t, 0.065, 0.16) + t * 0.020 + 0.0030 * Math.sin(t * 92 + Math.sin(ang * 2) * 1.7) * Math.exp(-Math.max(0, t - 0.08) * 3.2) + 0.002 * Math.sin(ang * 3 + t * 9);
    v.set(Math.cos(ang) * r, t * LEN, Math.sin(ang) * r).applyQuaternion(q).add(a);
    cp.setXYZ(i, v.x, v.y, v.z);
  }
  cloth.computeVertexNormals();
  return cloth;
}

/**
 * A right hand closed around an upright bottle at the origin, built as one
 * smooth skin from a distance field. `open` loosens the fingers to let go.
 */
export function buildHand(skin: THREE.Material, nail: THREE.Material, sleeve: THREE.Material, open: number): THREE.Group {
  const on = (deg: number, r: number, y: number, rad: number): P => {
    const a = (deg * Math.PI) / 180;
    return [Math.cos(a) * r, y, Math.sin(a) * r, rad];
  };
  const lo = open * 0.030;
  const wrap = 1 - open * 0.42;
  const fingers: P[][] = [0, 1, 2, 3].map((i) => {
    const y = 0.034 - i * 0.0205;
    const r = [0.0094, 0.0098, 0.0093, 0.0081][i];
    const R = BOTTLE_R + r - 0.0008;
    const len = [0.93, 1, 0.97, 0.84][i] * wrap;
    return [
      on(-4, R + 0.014, y * 0.94, r * 1.22),
      on(-42, R + 0.010 + lo * 0.4, y + 0.001, r * 1.16),
      on(-42 - 52 * len, R + 0.0015 + lo, y + 0.0005, r),
      on(-42 - 104 * len, R + 0.0012 + lo * 1.1, y - 0.0005, r * 0.96),
      on(-42 - 146 * len, R + lo * 1.1, y - 0.0015, r * 0.84),
    ];
  });
  const T = BOTTLE_R + 0.0112 + lo * 0.9;
  const thumb: P[] = [
    [BOTTLE_R + 0.020, -0.022, 0.026, 0.0165],
    on(56, T + 0.004, 0.000, 0.0138),
    on(92 - open * 20, T, 0.017, 0.0112),
    on(128 - open * 36, T - 0.001, 0.030, 0.0094),
  ];
  const palm: P[][] = [
    [[BOTTLE_R + 0.0145, 0.030, -0.006, 0.0135], [BOTTLE_R + 0.0225, -0.036, 0.022, 0.0175]],
    [[BOTTLE_R + 0.0155, 0.010, -0.010, 0.0145], [BOTTLE_R + 0.0265, -0.044, 0.026, 0.0185]],
    [[BOTTLE_R + 0.0145, -0.012, -0.008, 0.0140], [BOTTLE_R + 0.0280, -0.050, 0.028, 0.0185]],
    [[BOTTLE_R + 0.0125, -0.030, -0.004, 0.0125], [BOTTLE_R + 0.0285, -0.054, 0.030, 0.0180]],
  ];
  const wrist: P[] = [[BOTTLE_R + 0.027, -0.046, 0.026, 0.0210], [BOTTLE_R + 0.043, -0.080, 0.066, 0.0228], [BOTTLE_R + 0.066, -0.118, 0.118, 0.0265]];
  const sdf = (x: number, y: number, z: number) => {
    let f = 1;
    for (const c of fingers) f = smin(f, chain(c, x, y, z, 0.005), 0.0022);
    let p = chain(wrist, x, y, z, 0.01);
    for (const c of palm) p = smin(p, chain(c, x, y, z, 0.01), 0.012);
    p = smin(p, chain(thumb, x, y, z, 0.006), 0.010);
    return smin(f, p, 0.007);
  };

  const geo = skinMesh(sdf, [-0.090, -0.112, -0.090], [0.215, 0.172, 0.205], fingers.flatMap((f) => f.slice(1)));

  const nails = [...fingers, thumb].map((f) => {
    const tip = f[f.length - 1], pre = f[f.length - 2];
    const g = new THREE.SphereGeometry(1, 14, 10);
    const r = tip[3];
    g.scale(r * 0.68, r * 0.24, r * 0.92);
    const out = new THREE.Vector3(tip[0], 0, tip[2]).normalize();
    const along = new THREE.Vector3(tip[0] - pre[0], tip[1] - pre[1], tip[2] - pre[2]).normalize();
    out.addScaledVector(along, -out.dot(along)).normalize();
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(out, along), out, along);
    m.setPosition(tip[0] + out.x * r * 0.83 + along.x * r * 0.25, tip[1] + out.y * r * 0.83 + along.y * r * 0.25, tip[2] + out.z * r * 0.83 + along.z * r * 0.25);
    return g.applyMatrix4(m);
  });

  // ---- hoodie sleeve with a ribbed cuff
  const a = new THREE.Vector3(...(wrist[1].slice(0, 3) as [number, number, number])).lerp(new THREE.Vector3(...(wrist[2].slice(0, 3) as [number, number, number])), 0.15);
  const dir = new THREE.Vector3(0.20, -0.33, 0.62).normalize();
  const cloth = sleeveMesh(a, dir);

  const out = new THREE.Group();
  const merged = mergeGeometries(nails)!;
  nails.forEach((g) => g.dispose());
  for (const [g, m] of [[geo, skin], [merged, nail], [cloth, sleeve]] as Array<[THREE.BufferGeometry, THREE.Material]>) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    out.add(mesh);
  }
  return out;
}

/** The same right hand open and palm up, fingers toward -Z, ready to hold something light. */
export function buildPalm(skin: THREE.Material, sleeve: THREE.Material): THREE.Group {
  const fingers: P[][] = [0, 1, 2, 3].map((i) => {
    const x = 0.030 - i * 0.0205;
    const fan = (1.5 - i) * 0.0052;
    const len = [0.92, 1, 0.95, 0.77][i];
    const r = [0.0094, 0.0098, 0.0092, 0.0080][i];
    const z = [-0.040, -0.044, -0.040, -0.031][i];
    return [
      [x, 0.001, z, r * 1.2],
      [x + fan * 0.5, 0.0015, z - 0.030 * len, r * 1.03],
      [x + fan, 0.008, z - 0.056 * len, r * 0.96],
      [x + fan * 1.35, 0.019, z - 0.076 * len, r * 0.84],
    ];
  });
  const thumb: P[] = [[0.026, -0.003, 0.030, 0.0165], [0.046, 0.003, 0.006, 0.0135], [0.060, 0.009, -0.018, 0.0110], [0.066, 0.017, -0.040, 0.0094]];
  const palm: P[][] = [0, 1, 2, 3].map((i) => [[0.030 - i * 0.0205, -0.002, -0.036 + i * 0.003, 0.0125], [0.015 - i * 0.0100, -0.004, 0.044, 0.0165]]);
  // soft pads at the base of the thumb and the outer edge
  palm.push([[-0.031, 0.000, -0.010, 0.0120], [-0.020, 0.000, 0.034, 0.0155]]);
  const wrist: P[] = [[0.001, -0.004, 0.044, 0.0220], [0.004, -0.012, 0.090, 0.0230], [0.012, -0.030, 0.140, 0.0265]];
  const sdf = (x: number, y: number, z: number) => {
    let f = 1;
    for (const c of fingers) f = smin(f, chain(c, x, y, z, 0.004), 0.0022);
    let p = chain(wrist, x, y * 1.12, z, 0.01);
    for (const c of palm) p = smin(p, chain(c, x, y * 1.15, z, 0.01), 0.011);
    p = smin(p, chain(thumb, x, y, z, 0.006), 0.012);
    // hollow of the hand, and its creases
    p += 0.0042 * Math.exp(-((x * x) / 0.0005 + ((z + 0.002) ** 2) / 0.0009)) * (y > -0.004 ? 1 : 0);
    if (y > 0) {
      const c1 = Math.abs(z + 0.022 + x * 0.25 + x * x * 5), c2 = Math.abs(z + 0.006 - x * 0.55 + x * x * 7), c3 = Math.abs(x - 0.010 - (z - 0.01) * (z - 0.01) * 9);
      p += 0.0012 * (Math.exp(-c1 * 520) + Math.exp(-c2 * 520) + (z < 0.036 ? Math.exp(-c3 * 520) : 0));
    }
    return smin(f, p, 0.007);
  };
  const geo = skinMesh(sdf, [-0.066, -0.060, -0.140], [0.150, 0.105, 0.285], fingers.flatMap((f) => f.slice(1)));
  const cloth = sleeveMesh(new THREE.Vector3(0.006, -0.017, 0.102), new THREE.Vector3(0.10, -0.36, 0.90).normalize());
  const out = new THREE.Group();
  for (const [g, m] of [[geo, skin], [cloth, sleeve]] as Array<[THREE.BufferGeometry, THREE.Material]>) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    out.add(mesh);
  }
  return out;
}
