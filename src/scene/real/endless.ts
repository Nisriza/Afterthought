import * as THREE from 'three';

/** Shortest signed distance on a world that repeats every `period` metres (0 = it does not). */
export const wrapd = (d: number, period: number): number => (period ? d - period * Math.round(d / period) : d);

interface Scattered { mesh: THREE.InstancedMesh; base: Float32Array; reach: number; pz: number; zMin: number; zMax: number; y?: (x: number, z: number) => number }
interface Thing { o: THREE.Object3D; x: number; z: number; reach: number }

/**
 * A place without an edge. The land repeats every px by pz metres, and everything
 * standing on it is moved on to the next stretch long before you get there, so you
 * can keep walking for as long as you need.
 */
export class Endless {
  private sets: Scattered[] = [];
  private things: Thing[] = [];
  private cx = Infinity;
  private cz = Infinity;

  constructor(readonly px: number, readonly pz: number) {}

  /** Instances drawn only within `reach`. `pz`/`zMin` let one set repeat inland from a shore. */
  scatter(meshes: THREE.InstancedMesh[], reach: number, own: { pz?: number; zMin?: number; zMax?: number; heightAt?: (x: number, z: number) => number } = {}): THREE.InstancedMesh[] {
    for (const mesh of meshes) {
      mesh.frustumCulled = false;
      this.sets.push({ mesh, base: (mesh.instanceMatrix.array as Float32Array).slice(0, mesh.count * 16), reach, pz: own.pz ?? this.pz, zMin: own.zMin ?? -Infinity, zMax: own.zMax ?? Infinity, y: own.heightAt });
    }
    return meshes;
  }

  /** One object. Without a reach it is never hidden (lights must stay switched on). */
  thing<T extends THREE.Object3D>(o: T, reach = Infinity): T {
    this.things.push({ o, x: o.position.x, z: o.position.z, reach });
    return o;
  }

  near(v: THREE.Vector3, x: number, z: number): void {
    v.x = x + wrapd(v.x - x, this.px);
    v.z = z + wrapd(v.z - z, this.pz);
  }

  update(x: number, z: number): void {
    if (Math.hypot(x - this.cx, z - this.cz) < 1) return;
    this.cx = x;
    this.cz = z;
    for (const t of this.things) {
      const dx = wrapd(t.x - x, this.px), dz = wrapd(t.z - z, this.pz);
      t.o.position.x = x + dx;
      t.o.position.z = z + dz;
      if (t.reach < Infinity) t.o.visible = Math.hypot(dx, dz) < t.reach + 1;
    }
    for (const s of this.sets) {
      const out = s.mesh.instanceMatrix.array as Float32Array;
      const r2 = (s.reach + 1) ** 2;
      let n = 0;
      for (let i = 0; i < s.base.length; i += 16) {
        const dx = wrapd(s.base[i + 12] - x, this.px);
        let dz = wrapd(s.base[i + 14] - z, s.pz);
        if (z + dz < s.zMin) dz += s.pz;
        if (z + dz > s.zMax) dz -= s.pz;
        if (dx * dx + dz * dz > r2) continue;
        for (let k = 0; k < 16; k++) out[n * 16 + k] = s.base[i + k];
        out[n * 16 + 12] = x + dx;
        out[n * 16 + 14] = z + dz;
        if (s.y) out[n * 16 + 13] = s.y(x + dx, z + dz) - 0.02;
        n++;
      }
      s.mesh.count = n;
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

const done = new WeakSet<THREE.Material>();

/** Lets things appear grain by grain between `to` and `from` metres instead of popping up. */
export function dissolve(m: THREE.Material | THREE.Material[], from: number, to: number): void {
  for (const mat of Array.isArray(m) ? m : [m]) {
    if (done.has(mat)) continue;
    done.add(mat);
    const key = mat.customProgramCacheKey();
    const before = mat.onBeforeCompile.bind(mat);
    mat.onBeforeCompile = (s, r) => {
      before(s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, length(vViewPosition)) > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`);
    };
    mat.customProgramCacheKey = () => `${key}|dissolve${from},${to}`;
  }
}

/** Keeps a ground grid under the visitor and reshapes it to the land there. */
export function followGround(mesh: THREE.Mesh, heightAt: ((x: number, z: number) => number) | null, step = 3): (x: number, z: number) => void {
  mesh.frustumCulled = false;
  const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
  let cx = NaN, cz = NaN;
  return (x, z) => {
    const nx = Math.round(x / step) * step, nz = Math.round(z / step) * step;
    // Hysteresis, so that pacing on a border does not rebuild the grid every step
    if (Math.abs(x - cx) < step * 0.8 && Math.abs(z - cz) < step * 0.8) return;
    if (nx === cx && nz === cz) return;
    cx = nx; cz = nz;
    mesh.position.set(cx, 0, cz);
    if (!heightAt) return;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(cx + p.getX(i), cz + p.getZ(i)));
    p.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  };
}
