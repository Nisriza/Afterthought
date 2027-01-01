import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Wings as a fan from the body, so that `uv.x` runs from root to rim and `uv.y` along the edge. */
function wings(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const A = 14, R = 4;
  for (const side of [1, -1]) {
    for (const hind of [0, 1]) {
      const p: number[] = [], uv: number[] = [], w: number[] = [], ix: number[] = [];
      for (let i = 0; i <= A; i++) {
        const t = i / A;
        // angle from straight ahead (-Z) round to the tail
        const a = hind ? 1.35 + t * 1.45 : 0.42 + t * 1.25;
        const len = hind
          ? 0.66 * Math.pow(Math.sin(Math.PI * (0.10 + 0.80 * t)), 0.5) * (1 + 0.05 * Math.cos(t * 22))
          : (0.55 + 0.5 * Math.pow(1 - t, 0.8)) * Math.pow(Math.sin(Math.PI * (0.16 + 0.74 * t)), 0.42) * (1 + 0.025 * Math.cos(t * 26));
        for (let r = 0; r <= R; r++) {
          const q = (r / R) * len;
          p.push(side * (0.03 + Math.sin(a) * q), hind ? -0.008 : 0.004, -Math.cos(a) * q * 0.95);
          uv.push(r / R, t);
          w.push(side * (hind ? 2 : 1));
          if (i < A && r < R) { const k = i * (R + 1) + r; ix.push(k, k + 1, k + R + 1, k + 1, k + R + 2, k + R + 1); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('wing', new THREE.Float32BufferAttribute(w, 1));
      g.setIndex(ix);
      parts.push(g);
    }
  }
  const b = new THREE.SphereGeometry(0.045, 7, 6);
  b.scale(0.8, 0.8, 6.2);
  const feel = [1, -1].map((s) => {
    const f = new THREE.CylinderGeometry(0.005, 0.005, 0.34, 3);
    f.rotateX(-1.2);
    f.rotateY(-s * 0.4);
    f.translate(s * 0.07, 0.07, -0.40);
    return f;
  });
  for (const g of [b, ...feel]) {
    g.deleteAttribute('normal');
    g.setAttribute('wing', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    parts.push(g);
  }
  const m = mergeGeometries(parts)!;
  m.computeVertexNormals();
  return m;
}

interface Fly { pos: THREE.Vector3; vel: THREE.Vector3; goal: THREE.Vector3; yaw: number; wait: number; rest: number; seed: number; size: number; beat: number; open: number }

const KINDS = [
  { a: 0xf58a1c, b: 0x1a0f0a }, // monarch
  { a: 0x3f8ff0, b: 0x0c1230 }, // blue
  { a: 0xfff6dc, b: 0x3a3630 }, // white
  { a: 0xffd83a, b: 0x5a3a08 }, // yellow
  { a: 0xf58a1c, b: 0x1a0f0a },
  { a: 0xd66ae0, b: 0x24102e }, // violet
];

/** Butterflies drifting from flower to flower. Stand still and one may settle on your shoe. */
export class Butterflies {
  readonly mesh: THREE.InstancedMesh;
  private flies: Fly[];
  private phase: THREE.InstancedBufferAttribute;
  private o = new THREE.Object3D();
  private still = 0;
  private last = new THREE.Vector3(NaN);

  constructor(n: number, private ground: (x: number, z: number) => number) {
    const g = wings();
    const tone = new Float32Array(n * 3), edge = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = KINDS[i % KINDS.length];
      new THREE.Color(k.a).toArray(tone, i * 3);
      new THREE.Color(k.b).toArray(edge, i * 3);
    }
    g.setAttribute('tone', new THREE.InstancedBufferAttribute(tone, 3));
    g.setAttribute('edge', new THREE.InstancedBufferAttribute(edge, 3));
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('lift', this.phase);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float wing, lift; attribute vec3 tone, edge; varying vec3 vTone, vEdge; varying vec3 vWing;
          vec3 fold(vec3 p){ float s = sign(wing); float a = lift * (abs(wing) > 1.5 ? 0.86 : 1.0); float x = abs(p.x); return wing == 0.0 ? p : vec3(s * x * cos(a), p.y + x * sin(a), p.z); }`)
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal; if (wing != 0.0) { float s = sign(wing); objectNormal = normalize(vec3(-s * sin(lift), cos(lift), 0.0)); }`)
        .replace('#include <begin_vertex>', `vec3 transformed = fold(position); vTone = tone; vEdge = edge; vWing = vec3(uv, abs(wing));`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTone, vEdge; varying vec3 vWing;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 c = vEdge;
            if (vWing.z > 0.5) {
              float r = vWing.x, t = vWing.y;
              float vein = smoothstep(0.10, 0.03, abs(fract(t * 6.0 + 0.5) - 0.5)) * smoothstep(0.15, 0.5, r);
              float rim = smoothstep(0.74, 0.86, r + 0.05 * cos(t * 37.7));
              if (vWing.z < 1.5) rim = max(rim, smoothstep(0.16, 0.05, t) * smoothstep(0.1, 0.5, r));
              c = mix(vTone * (0.74 + 0.36 * r), vEdge, max(rim, vein * 0.8));
              float dotm = smoothstep(0.30, 0.16, length(vec2((fract(t * 9.0) - 0.5) * 1.0, (r - 0.90) * 7.0)));
              c = mix(c, vec3(0.95, 0.93, 0.88), dotm * 0.9);
            }
            diffuseColor.rgb = c;
          }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (vWing.z > 0.5 ? 0.22 : 0.0);');
    };
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flies = Array.from({ length: n }, () => ({
      pos: new THREE.Vector3(NaN), vel: new THREE.Vector3(), goal: new THREE.Vector3(), yaw: Math.random() * 6, wait: 0, rest: 0,
      seed: Math.random() * 100, size: 0.048 + Math.random() * 0.024, beat: Math.random() * 6, open: 0,
    }));
  }

  private pick(f: Fly, me: THREE.Vector3, first: boolean): void {
    const a = Math.random() * 6.283, d = first ? 1.2 + Math.random() * 6.5 : 0.8 + Math.random() * 3.6;
    const cx = first ? me.x : f.pos.x * 0.45 + me.x * 0.55, cz = first ? me.z : f.pos.z * 0.45 + me.z * 0.55;
    f.goal.set(cx + Math.cos(a) * d, 0, cz + Math.sin(a) * d);
    const perch = Math.random() < 0.5;
    f.goal.y = this.ground(f.goal.x, f.goal.z) + (perch ? 0.38 + Math.random() * 0.22 : 0.7 + Math.random() * 1.5);
    f.rest = perch ? 2.5 + Math.random() * 6 : 0;
    f.wait = 5 + Math.random() * 5;
  }

  /** `calm` slows everything down; `toe` is where a shoe rests, for a visitor who is standing still. */
  update(dt: number, t: number, me: THREE.Vector3, toe: THREE.Vector3 | null, calm: boolean): void {
    const pace = calm ? 0.5 : 1;
    const moved = Number.isFinite(this.last.x) ? this.last.distanceTo(me) : 0;
    this.last.copy(me);
    this.still = moved > dt * 0.05 ? 0 : this.still + dt;
    this.flies.forEach((f, i) => {
      if (!(Math.hypot(f.pos.x - me.x, f.pos.z - me.z) < 11)) { this.pick(f, me, true); f.pos.copy(f.goal); f.pos.y += 0.6; this.pick(f, me, false); }
      const guest = i === 0 && toe && this.still > 5;
      if (guest) { f.goal.copy(toe); f.rest = 3; f.wait = 2; }
      const gap = f.goal.clone().sub(f.pos), d = gap.length();
      f.wait -= dt;
      const landed = d < 0.05 && f.rest > 0;
      if (landed) {
        f.rest -= dt;
        f.pos.lerp(f.goal, 1 - Math.exp(-dt * 6));
        f.vel.multiplyScalar(Math.exp(-dt * 8));
        // Someone walking right up to it
        if (!guest && Math.hypot(f.pos.x - me.x, f.pos.z - me.z) < 0.7 && moved > 0) f.rest = 0;
        if (f.rest <= 0) this.pick(f, me, false);
      } else {
        if (d < 0.25 && f.rest <= 0 || f.wait < 0 && !guest) this.pick(f, me, false);
        const sp = Math.min(1.15, 0.25 + d * 1.1) * pace;
        gap.multiplyScalar(sp / Math.max(d, 0.01));
        // never in a straight line
        const loose = Math.min(1, d * 1.6);
        gap.x += Math.sin(t * 2.9 * pace + f.seed) * 0.75 * loose;
        gap.y += Math.sin(t * 5.3 * pace + f.seed * 2) * 0.55 * loose;
        gap.z += Math.cos(t * 2.3 * pace + f.seed * 3) * 0.75 * loose;
        f.vel.lerp(gap, 1 - Math.exp(-dt * 3.2));
        f.pos.addScaledVector(f.vel, dt);
        const low = this.ground(f.pos.x, f.pos.z) + 0.10;
        if (f.pos.y < low) f.pos.y = low;
        const want = Math.atan2(-f.vel.x, -f.vel.z);
        f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * (1 - Math.exp(-dt * 5));
      }
      f.open += ((landed ? 1 : 0) - f.open) * (1 - Math.exp(-dt * 5));
      f.beat += dt * (calm ? 9 : 25) * (0.8 + 0.3 * Math.sin(t * 1.3 + f.seed));
      const flap = 0.35 + Math.sin(f.beat) * 1.0, slow = 0.95 + Math.sin(t * 1.5 + f.seed) * 0.55;
      this.phase.setX(i, flap * (1 - f.open) + slow * f.open);
      this.o.position.copy(f.pos);
      this.o.position.y += (1 - f.open) * -Math.sin(f.beat) * 0.008;
      this.o.rotation.set(0.35 * (1 - f.open), f.yaw, 0.15 * Math.sin(t * 2 + f.seed) * (1 - f.open), 'YXZ');
      this.o.scale.setScalar(f.size);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.phase.needsUpdate = true;
  }
}
