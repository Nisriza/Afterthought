import * as THREE from 'three';
import { buildPalm } from './hand';

export interface DeepLook {
  /** Colour of the water looking level, and straight up toward the light. */
  water: THREE.Color;
  light: THREE.Color;
  density: number;
  sunDir: THREE.Vector3;
}

const MOTES = 420, RAYS = 18, BUBBLES = 46;

/** The quiet under the surface: soft coloured distance, beams of light, drifting specks and slow bubbles. */
export class Deep {
  readonly group = new THREE.Group();
  readonly fog: THREE.FogExp2;
  private u: Record<string, THREE.IUniform>;
  private bub: THREE.Points;
  private bp = new Float32Array(BUBBLES * 3).fill(-999);
  private bs = new Float32Array(BUBBLES);
  private head = 0;
  private breath = 0;
  private trash: Array<{ dispose: () => void }> = [];

  constructor(look: DeepLook) {
    const keep = <T extends { dispose: () => void }>(o: T): T => { this.trash.push(o); return o; };
    this.fog = new THREE.FogExp2(look.water, look.density);
    this.u = {
      uT: { value: 0 }, uTop: { value: 0 }, uWater: { value: look.water }, uLight: { value: look.light },
      uSun: { value: look.sunDir.clone().setY(Math.max(0.6, look.sunDir.y)).normalize() },
    };
    const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(9, 24, 16)), keep(new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uWater, uLight; varying vec3 vD;
        void main(){ float y = normalize(vD).y; gl_FragColor = vec4(mix(uWater * mix(0.55, 1.0, smoothstep(-0.9, 0.0, y)), uLight, smoothstep(0.12, 1.0, y) * 0.75), 1.0);
        #include <colorspace_fragment>
        }`,
    })));
    dome.renderOrder = -999;
    dome.frustumCulled = false;
    const seeds = (n: number) => new THREE.BufferAttribute(new Float32Array(n * 4).map(() => Math.random()), 4);

    const mg = keep(new THREE.BufferGeometry());
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    mg.setAttribute('seed', seeds(MOTES));
    const motes = new THREE.Points(mg, keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: `attribute vec4 seed; uniform float uT, uTop; varying float vA;
        void main(){
          vec3 b = vec3(7.0); vec3 p = seed.xyz * b * 2.0 + vec3(sin(uT*0.13 + seed.w*40.0)*0.5, -uT*0.035 + sin(uT*0.2 + seed.x*30.0)*0.15, cos(uT*0.11 + seed.y*40.0)*0.5);
          p = mod(p - cameraPosition + b, b * 2.0) - b + cameraPosition;
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          float d = length(mv.xyz); vA = smoothstep(7.0, 3.0, d) * smoothstep(0.15, 0.7, d) * step(p.y, uTop - 0.05) * (0.25 + 0.75 * seed.w);
          gl_PointSize = clamp((4.0 + 9.0 * seed.w * seed.w) / d, 1.0, 9.0);
        }`,
      fragmentShader: 'uniform vec3 uLight; varying float vA; void main(){ float r = length(gl_PointCoord*2.0-1.0); gl_FragColor = vec4(uLight * exp(-r*r*3.0) * vA * 0.45, 1.0); }',
    })));
    const rg = keep(new THREE.InstancedBufferGeometry());
    const quad = keep(new THREE.PlaneGeometry(1, 1, 1, 6));
    rg.index = quad.index;
    rg.setAttribute('position', quad.attributes.position);
    rg.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds(RAYS).array, 4));
    rg.instanceCount = RAYS;
    const rays = new THREE.Mesh(rg, keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: `attribute vec4 seed; uniform float uT, uTop; uniform vec3 uSun; varying vec2 vQ; varying float vA;
        void main(){
          vec2 b = vec2(9.0); vec2 c = mod(seed.xy * b * 2.0 + uT * 0.06 - cameraPosition.xz + b, b * 2.0) - b + cameraPosition.xz;
          float down = (0.5 - position.y) * 8.0;
          vec3 mid = vec3(c.x, uTop, c.y);
          vec3 side = normalize(cross(uSun, normalize(mid - cameraPosition + vec3(0.001))));
          vec3 p = mid - uSun * down + side * position.x * (0.35 + 1.3 * seed.z) * (1.0 + down * 0.12);
          float d = length(c - cameraPosition.xz);
          vQ = vec2(position.x * 2.0, down / 8.0);
          vA = (0.35 + 0.65 * sin(uT * (0.25 + 0.3 * seed.w) + seed.z * 40.0)) * smoothstep(9.0, 5.0, d) * smoothstep(0.6, 2.2, d);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'uniform vec3 uLight; varying vec2 vQ; varying float vA; void main(){ float e = 1.0 - vQ.x*vQ.x; gl_FragColor = vec4(uLight * max(vA, 0.0) * e * e * pow(1.0 - vQ.y, 1.4) * smoothstep(0.0, 0.22, vQ.y) * 0.13, 1.0); }',
    })));
    const bg = keep(new THREE.BufferGeometry());
    bg.setAttribute('position', new THREE.BufferAttribute(this.bp, 3).setUsage(THREE.DynamicDrawUsage));
    bg.setAttribute('size', new THREE.BufferAttribute(this.bs, 1).setUsage(THREE.DynamicDrawUsage));
    this.bub = new THREE.Points(bg, keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: 'attribute float size; void main(){ vec4 mv = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size > 0.0 ? clamp(size * 900.0 / -mv.z, 2.0, 46.0) : 0.0; }',
      fragmentShader: `uniform vec3 uLight; void main(){ vec2 q = gl_PointCoord*2.0-1.0; float r = length(q); if (r > 1.0) discard;
        float a = 0.10 + 0.65 * smoothstep(0.62, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r)) + smoothstep(0.28, 0.0, length(q - vec2(-0.35, -0.4))); gl_FragColor = vec4(uLight * 1.1 + 0.2, a * 0.7);
        #include <colorspace_fragment>
        }`,
    })));
    for (const m of [motes, rays, this.bub]) { m.frustumCulled = false; m.renderOrder = 12; }
    this.group.add(dome, motes, rays, this.bub);
    this.group.visible = false;
  }

  update(dt: number, t: number, cam: THREE.Vector3, top: number, under: boolean, simple: boolean): void {
    this.group.visible = under;
    if (!under) return;
    this.u.uT.value = t;
    this.u.uTop.value = top;
    this.group.children[2].visible = !simple;
    // Slow, easy breathing out
    this.breath += dt;
    if (this.breath > 6.5) this.breath = 0;
    if (this.breath > 3.6 && this.breath < 5.2 && Math.random() < dt * 9) {
      const i = this.head++ % BUBBLES;
      this.bp.set([cam.x + (Math.random() - 0.5) * 0.30, cam.y - 0.16, cam.z + (Math.random() - 0.5) * 0.30], i * 3);
      this.bs[i] = 0.005 + Math.random() * Math.random() * 0.018;
    }
    for (let i = 0; i < BUBBLES; i++) {
      if (this.bs[i] <= 0) continue;
      this.bp[i * 3] += Math.sin(t * 5 + i) * dt * 0.10;
      this.bp[i * 3 + 1] += dt * (0.30 + this.bs[i] * 12);
      this.bp[i * 3 + 2] += Math.cos(t * 4 + i * 2) * dt * 0.10;
      if (this.bp[i * 3 + 1] > top) this.bs[i] = 0;
    }
    this.bub.geometry.attributes.position.needsUpdate = true;
    this.bub.geometry.attributes.size.needsUpdate = true;
  }

  dispose(): void { this.trash.forEach((d) => d.dispose()); }
}

/** Your own arms: an unhurried breaststroke while you move, a light sculling while you hover. */
export class SwimArms {
  readonly group = new THREE.Group();
  private arms: THREE.Group[] = [];
  private phase = 0;
  private show = 0;
  private mats: THREE.Material[];

  constructor(denim: THREE.Texture | null, leather: THREE.Texture | null) {
    const skin = new THREE.MeshStandardMaterial({ color: 0xb98362, roughness: 0.5, vertexColors: true, normalMap: leather, normalScale: new THREE.Vector2(0.28, 0.28) });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x565c53, roughness: 0.8, normalMap: denim, normalScale: new THREE.Vector2(0.55, 0.55), side: THREE.DoubleSide });
    this.mats = [skin, sleeve];
    const right = buildPalm(skin, sleeve);
    const left = right.clone();
    for (const [a, s] of [[right, 1], [left, -1]] as Array<[THREE.Group, number]>) {
      const turn = new THREE.Group();
      a.rotation.z = Math.PI;
      turn.add(a);
      turn.scale.x = s;
      a.traverse((o) => { o.castShadow = false; });
      this.arms.push(turn);
      this.group.add(turn);
    }
    this.group.visible = false;
  }

  /** push 0..1: how hard you swim. */
  update(dt: number, cam: THREE.PerspectiveCamera, on: boolean, push: number, t: number, calm: boolean): void {
    this.show += ((on ? 1 : 0) - this.show) * (1 - Math.exp(-dt * 3));
    this.group.visible = this.show > 0.02;
    if (!this.group.visible) return;
    this.group.position.copy(cam.position);
    this.group.quaternion.copy(cam.quaternion);
    this.phase = (this.phase + dt * (0.12 + 0.30 * push) * (calm ? 0.6 : 1)) % 1;
    const p = this.phase, sm = THREE.MathUtils.smoothstep;
    // reach 0–.3, sweep out .3–.65, gather .65–1
    const out = sm(p, 0.28, 0.62) * (1 - sm(p, 0.68, 0.92));
    const reach = 1 - sm(p, 0.3, 0.7) + sm(p, 0.78, 1.0);
    const scull = Math.sin(t * 1.4) * 0.04;
    this.arms.forEach((a, i) => {
      const s = i ? -1 : 1;
      const x = THREE.MathUtils.lerp(0.34 + scull, 0.10 + 0.34 * out, push);
      const y = THREE.MathUtils.lerp(-0.27 + scull * 0.4, -0.20 - 0.07 * (1 - reach), push) - (1 - this.show) * 0.5;
      const z = THREE.MathUtils.lerp(-0.42, -0.34 - 0.22 * reach, push);
      a.position.set(x * s, y, z);
      a.rotation.set(0.12 * push, s * (-0.15 + 0.1 * push - 0.55 * out * push), s * (-0.25 - 0.55 * out * push), 'YXZ');
    });
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

/** A shoal that turns together, wherever you are swimming. */
export class School {
  readonly mesh: THREE.InstancedMesh;
  private seed: Float32Array;
  private o = new THREE.Object3D();
  private time = { value: 0 };
  private c = [new THREE.Vector3(NaN), new THREE.Vector3(NaN)];

  constructor(geo: THREE.BufferGeometry, private n: number, tones: number[]) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uT = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `#include <begin_vertex>
        float along = position.z + 0.39;
        transformed.x += sin(uT * 9.0 + float(gl_InstanceID) * 1.7 - along * 6.0) * 0.12 * along * along;`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.seed = new Float32Array(n * 4).map(() => Math.random());
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) this.mesh.setColorAt(i, c.set(tones[i % tones.length]));
  }

  update(t: number, me: THREE.Vector3, bed: (x: number, z: number) => number, top: number, maxZ: number): void {
    this.time.value = t;
    this.mesh.visible = me.z < maxZ + 16;
    if (!this.mesh.visible) return;
    this.c.forEach((c, k) => {
      if (!(Math.hypot(c.x - me.x, c.z - me.z) < 22)) c.set(me.x + (k ? 6 : -5), 0, me.z - 9);
      const a = t * 0.11 + k * 2.6;
      c.x += (me.x + Math.cos(a) * 5.5 - c.x) * 0.006;
      c.z += (Math.min(maxZ - 3, me.z + Math.sin(a) * 5.5 - 1.5) - c.z) * 0.006;
    });
    for (let i = 0; i < this.n; i++) {
      const s = this.seed, j = i * 4, c = this.c[i % 2];
      const w = 0.30 + 0.05 * s[j], a = (i % 2 ? -1 : 1) * t * w + s[j] * 1.9;
      const r = 1.5 + s[j + 1] * 1.5;
      const x = c.x + Math.cos(a) * r, z = Math.min(maxZ, c.z + Math.sin(a) * r);
      const b = bed(x, z), room = Math.max(0.3, top - 0.5 - b);
      const y = b + Math.min(room, 0.35 + room * (0.18 + 0.5 * s[j + 2]) + Math.sin(t * 0.5 + s[j + 3] * 6) * 0.12);
      this.o.position.set(x, y, z);
      // nose is -Z
      const dir = i % 2 ? -1 : 1;
      this.o.rotation.set(0, Math.atan2(Math.sin(a) * dir, -Math.cos(a) * dir), 0);
      this.o.scale.setScalar(0.20 + 0.16 * s[j + 3]);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
