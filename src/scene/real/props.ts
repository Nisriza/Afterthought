import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Scatter scanned plants or rocks as instances, optionally moving in the wind. */
export function scatter(
  sources: THREE.Mesh[],
  count: number,
  place: (i: number) => { x: number; y: number; z: number; s: number; tilt?: number } | null,
  tint = 0xffffff,
  opts: { wind?: THREE.IUniform; sway?: number; shadow?: boolean; cutoff?: number; gain?: number; glow?: number } = {}
): THREE.InstancedMesh[] {
  const per: THREE.Matrix4[][] = sources.map(() => []);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = place(i);
    if (!p) continue;
    o.position.set(p.x, p.y, p.z);
    o.rotation.set((Math.random() - 0.5) * (p.tilt ?? 0.12), Math.random() * Math.PI * 2, (Math.random() - 0.5) * (p.tilt ?? 0.12));
    o.scale.setScalar(p.s);
    o.updateMatrix();
    per[i % sources.length].push(o.matrix.clone());
  }
  return sources.map((src, k) => {
    const mat = (src.material as THREE.MeshStandardMaterial).clone();
    mat.color.set(tint).multiplyScalar(opts.gain ?? 1);
    mat.aoMap = null;
    mat.metalness = 0;
    mat.metalnessMap = null;
    if (mat.transparent || mat.alphaTest > 0 || opts.cutoff) {
      mat.transparent = false;
      mat.depthWrite = true;
      mat.alphaTest = opts.cutoff ?? 0.4;
      mat.side = THREE.DoubleSide;
      // Thin leaves let light through, so the shaded side is never black
      mat.emissiveMap = mat.map;
      mat.emissive.copy(mat.color).multiplyScalar(opts.glow ?? 0.14);
    }
    if (opts.wind) {
      const sway = opts.sway ?? 0.1;
      mat.onBeforeCompile = (s) => {
        s.uniforms.uWindT = opts.wind!;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;').replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec2 wb = instanceMatrix[3].xz;
             float gust = 0.55 + 0.45 * sin(uWindT * 0.55 + wb.x * 0.22 + wb.y * 0.15);
             transformed.xz += position.y * ${sway.toFixed(3)} * gust * vec2(sin(uWindT * 2.1 + wb.x * 3.0 + position.y * 5.0), 0.6 * cos(uWindT * 1.7 + wb.y * 3.0)) + position.y * gust * ${(sway * 0.6).toFixed(3)};
           #endif`
        );
      };
      mat.customProgramCacheKey = () => `sway${sway}`;
    }
    const inst = new THREE.InstancedMesh(src.geometry, mat, Math.max(1, per[k].length));
    inst.count = per[k].length;
    per[k].forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = opts.shadow ?? false;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    return inst;
  });
}

/** A ribbed cockle shell lying dome-up, one metre wide (scale it down). */
export function cockleGeometry(): THREE.BufferGeometry {
  const A = 44, R = 12;
  const p: number[] = [], c: number[] = [], ix: number[] = [];
  for (let i = 0; i <= R; i++)
    for (let j = 0; j <= A; j++) {
      const r = i / R;
      const a = (j / A - 0.5) * 2;
      const rib = Math.pow(0.5 + 0.5 * Math.cos(a * 44), 0.7);
      const len = r * (1 - 0.13 * a * a + 0.014 * rib * r);
      const th = a * 1.42;
      const wide = Math.sin(th) * 0.56 * Math.pow(len, 0.86);
      const fwd = (1 - Math.cos(th) * len) * 0.92 - 0.46 - 0.10 * (1 - Math.cos(th)) * r;
      const dome = 0.34 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + (1 - r) * 0.72)), 0.8) * (1 - 0.55 * a * a) * Math.min(1, r * 5);
      p.push(wide, Math.max(0, dome * (r < 1 ? 1 : 0)) + 0.016 * rib * r * (r < 1 ? 1 : 0.3), fwd);
      const band = 0.84 + 0.16 * Math.sin(r * 21 + 0.6 * Math.sin(a * 3));
      const v = (0.72 + 0.28 * rib) * band;
      c.push(v, v * (0.94 + 0.06 * r), v * (0.88 + 0.12 * r));
      if (i < R && j < A) { const q = i * (A + 1) + j; ix.push(q, q + 1, q + A + 1, q + 1, q + A + 2, q + A + 1); }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

/** Gulls that glide on the wind and only beat their wings now and then. */
export function createGulls(n: number, color: number) {
  const wing = (dir: 1 | -1) => {
    const g = new THREE.BufferGeometry();
    // inner arm, outer hand, tapered
    const p = [0, 0, -0.10, 0, 0, 0.10, 0.34, 0.05, -0.12, 0.34, 0.05, 0.07, 0.74, 0.0, 0.06];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p.map((q, i) => (i % 3 === 0 ? q * dir : q)), 3));
    g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    g.computeVertexNormals();
    return g;
  };
  const wl = wing(-1);
  const wr = wing(1);
  const body = new THREE.SphereGeometry(0.07, 10, 8);
  body.scale(0.85, 0.8, 3.1);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const birds = Array.from({ length: n }, (_, i) => {
    const g = new THREE.Group();
    const l = new THREE.Mesh(wl, mat);
    const r = new THREE.Mesh(wr, mat);
    g.add(l, r, new THREE.Mesh(body, mat));
    g.rotation.order = 'YXZ';
    group.add(g);
    return { g, l, r, rad: 14 + i * 6 + Math.random() * 8, h: 7 + Math.random() * 9, sp: (0.10 + Math.random() * 0.06) * (i % 2 ? 1 : -1), ph: Math.random() * 6.28, cx: (Math.random() - 0.5) * 30, cz: -26 - Math.random() * 30 };
  });
  return {
    group,
    update(t: number, m: number) {
      for (const b of birds) {
        const a = t * b.sp * m + b.ph;
        b.g.position.set(b.cx + Math.cos(a) * b.rad, b.h + Math.sin(a * 1.7) * 1.3, b.cz + Math.sin(a) * b.rad * 0.6);
        b.g.rotation.set(0, -a + (b.sp > 0 ? Math.PI : 0), (b.sp > 0 ? 1 : -1) * 0.28);
        const beat = THREE.MathUtils.smoothstep(Math.sin(t * 0.55 + b.ph * 3), 0.1, 0.5);
        const f = (0.14 + Math.sin(t * 8.5 + b.ph) * 0.5 * beat) * (0.4 + 0.6 * m);
        b.l.rotation.z = -f;
        b.r.rotation.z = f;
      }
    },
  };
}

export function createSailboat(): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.BufferGeometry();
  const p: number[] = [];
  const idx: number[] = [];
  const S = 14;
  for (let i = 0; i <= S; i++) {
    const t = i / S;
    const w = 1.25 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)), 0.7);
    const sheer = 0.95 + 0.55 * Math.pow(Math.abs(t - 0.35), 1.8);
    const x = (t - 0.4) * 8;
    p.push(x, sheer, -w, x, -0.25, -w * 0.45, x, -0.25, w * 0.45, x, sheer, w);
    if (i < S) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  }
  hull.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  hull.setIndex(idx);
  hull.computeVertexNormals();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3a2c27, roughness: 0.7, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(hull, wood));
  const mast = new THREE.CylinderGeometry(0.06, 0.09, 9.4, 8);
  mast.translate(0.2, 5.4, 0);
  const boom = new THREE.CylinderGeometry(0.045, 0.045, 3.9, 6);
  boom.rotateZ(Math.PI / 2);
  boom.translate(-1.8, 1.75, 0);
  g.add(new THREE.Mesh(mergeGeometries([mast, boom])!, wood));
  const sail = (pts: Array<[number, number]>, belly: number) => {
    const geo = new THREE.BufferGeometry();
    const v: number[] = [];
    const ix: number[] = [];
    const n = 10;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const a = i / n, b = j / n;
        const x = pts[0][0] * (1 - a) + (pts[1][0] * (1 - b) + pts[2][0] * b) * a;
        const y = pts[0][1] * (1 - a) + (pts[1][1] * (1 - b) + pts[2][1] * b) * a;
        v.push(x, y, belly * Math.sin(Math.PI * b) * Math.sin(Math.PI * Math.min(1, a * 0.9)));
        if (i < n && j < n) { const q = i * (n + 1) + j; ix.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); }
      }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(ix);
    geo.computeVertexNormals();
    return geo;
  };
  const cloth = new THREE.MeshStandardMaterial({ color: 0xe7cdb4, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x6b3b22, emissiveIntensity: 0.35 });
  g.add(new THREE.Mesh(sail([[0.1, 9.7], [0.1, 1.9], [-3.6, 1.9]], 0.5), cloth), new THREE.Mesh(sail([[0.3, 8.6], [0.5, 1.7], [4.2, 1.5]], 0.45), cloth));
  return g;
}

/** A tree grown from a few noisy rules: flared trunk, forking limbs, leafy twigs. */
export function growTree(rng: () => number, o: { height: number; radius: number; lean: number; limbs: number; leafFrom: number }) {
  const wood: THREE.BufferGeometry[] = [];
  const twigs: THREE.Matrix4[] = [];
  const tube = (pts: THREE.Vector3[], r0: number, r1: number, seg: number, flare: number) => {
    const c = new THREE.CatmullRomCurve3(pts);
    const len = c.getLength();
    const rad = 10;
    const fr = c.computeFrenetFrames(seg, false);
    const p: number[] = [], uv: number[] = [], ix: number[] = [];
    const q = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      c.getPointAt(t, q);
      for (let j = 0; j <= rad; j++) {
        const a = ((j % rad) / rad) * Math.PI * 2;
        let r = r0 + (r1 - r0) * Math.pow(t, 0.8);
        r *= 1 + flare * Math.exp(-t * len * 2.6) * (1 + 0.5 * Math.sin(a * 4 + r0 * 90));
        r *= 1 + 0.06 * Math.sin(a * 3 + t * 9) + 0.04 * Math.sin(t * len * 5 + a);
        const n = fr.normals[i], b = fr.binormals[i];
        p.push(q.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * r, q.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * r, q.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * r);
        uv.push((j / rad) * Math.max(1, Math.round(r0 * 9)), t * len * 0.9);
        if (i < seg && j < rad) { const k = i * (rad + 1) + j; ix.push(k, k + 1, k + rad + 1, k + 1, k + rad + 2, k + rad + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    wood.push(g);
    return c;
  };
  const obj = new THREE.Object3D();
  const leafy = (c: THREE.CatmullRomCurve3, from: number, every: number, size: number) => {
    const len = c.getLength();
    for (let d = from * len; d < len; d += every) {
      c.getPointAt(Math.min(1, d / len), obj.position);
      // Leaves fill the air around the limb instead of lining it like a feather
      const out = 0.22 + 0.42 * (d / len);
      obj.position.x += (rng() - 0.5) * 2 * out;
      obj.position.y += (rng() - 0.45) * 1.3 * out;
      obj.position.z += (rng() - 0.5) * 2 * out;
      obj.rotation.set((rng() - 0.5) * 3.0, rng() * 6.28, (rng() - 0.5) * 3.0);
      obj.scale.setScalar(size * (0.7 + rng() * 0.7));
      obj.updateMatrix();
      twigs.push(obj.matrix.clone());
    }
  };
  const dir = rng() * 6.28;
  const trunkPts = Array.from({ length: 6 }, (_, i) => {
    const t = i / 5;
    return new THREE.Vector3(Math.cos(dir) * o.lean * t * t + (rng() - 0.5) * 0.28 * t, o.height * t - 0.15, Math.sin(dir) * o.lean * t * t + (rng() - 0.5) * 0.28 * t);
  });
  const trunk = tube(trunkPts, o.radius, o.radius * 0.3, 26, 0.85);
  leafy(trunk, 0.86, 0.1, 1);
  for (let i = 0; i < o.limbs; i++) {
    const t = o.leafFrom + (0.97 - o.leafFrom) * ((i + rng() * 0.7) / o.limbs);
    const s = trunk.getPointAt(Math.min(0.99, t));
    const a = i * 2.4 + rng();
    const len = o.height * (0.24 + rng() * 0.2) * (1.25 - t * 0.5);
    const pts = [0, 0.34, 0.68, 1].map((k) => new THREE.Vector3(s.x + Math.cos(a + k * 0.35) * len * k, s.y + len * (0.52 * k - 0.16 * k * k) + (rng() - 0.5) * 0.18 * k, s.z + Math.sin(a + k * 0.35) * len * k));
    const r = o.radius * (0.42 - t * 0.2);
    const limb = tube(pts, r, r * 0.22, 10, 0.25);
    leafy(limb, 0.35, 0.085, 1.05);
    for (let j = 0; j < 2; j++) {
      const s2 = limb.getPointAt(0.45 + j * 0.25);
      const a2 = a + (j ? 0.85 : -0.85);
      const l2 = len * 0.48;
      const p2 = [0, 0.5, 1].map((k) => new THREE.Vector3(s2.x + Math.cos(a2) * l2 * k, s2.y + l2 * 0.34 * k, s2.z + Math.sin(a2) * l2 * k));
      leafy(tube(p2, r * 0.45, r * 0.12, 6, 0), 0.1, 0.075, 0.95);
    }
  }
  return { wood: mergeGeometries(wood)!, twigs };
}

/** Curved leaf cards for the twigs, one of four drawings each. */
export function twigGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 2; k++) {
    const g = new THREE.PlaneGeometry(0.36, 0.36, 2, 2);
    g.translate(0, 0.165, 0);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, -0.35 * p.getX(i) * p.getX(i) + 0.12 * p.getY(i) * p.getY(i));
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.49 + 0.005 + (k ? 0.5 : 0), uv.getY(i) * 0.49 + 0.005 + (k ? 0.5 : 0));
    g.rotateY(k * 1.57);
    parts.push(g);
  }
  const m = mergeGeometries(parts)!;
  m.computeVertexNormals();
  return m;
}
