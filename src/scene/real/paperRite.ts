import * as THREE from 'three';
import { createPaperNoteTexture } from '../textures';
import { buildPalm } from './hand';
import type { RiteFrame, RitePhase } from './bottleRite';

/** Where the note goes once it leaves the hand. */
export interface FloatPath {
  /** Point on the water for a visitor standing at `me`. */
  put: (me: THREE.Vector3) => THREE.Vector3;
  /** Moves `p` along with the current for dt seconds. */
  carry: (p: THREE.Vector3, t: number, dt: number) => void;
  ring?: (x: number, z: number, strength: number) => void;
  /** Metres downstream at which it is gone. */
  reach: number;
  glow: number;
}

const ss = THREE.MathUtils.smoothstep;
const REST = new THREE.Vector3(0.10, -0.20, -0.44);
const SPARKS = 260;

/** A classic folded paper boat, about 16 cm long, bow toward -Z. */
function boatGeometry(): THREE.BufferGeometry {
  const A = [0, 0.046, -0.082], B = [0, 0.046, 0.082], k0 = [0, 0.002, -0.040], k1 = [0, 0.002, 0.040];
  const L0 = [-0.030, 0.034, -0.022], L1 = [-0.030, 0.034, 0.022], R0 = [0.030, 0.034, -0.022], R1 = [0.030, 0.034, 0.022];
  const iL = [-0.020, 0.030, 0], iR = [0.020, 0.030, 0], top = [0, 0.082, 0], f0 = [0, 0.016, -0.046], f1 = [0, 0.016, 0.046];
  const tris = [
    [A, k0, L0], [L0, k0, k1], [L0, k1, L1], [L1, k1, B], [A, R0, k0], [R0, k1, k0], [R0, R1, k1], [R1, B, k1],
    [A, L0, f0], [L0, iL, f0], [L0, L1, iL], [L1, f1, iL], [L1, B, f1], [A, f0, R0], [R0, f0, iR], [R0, iR, R1], [R1, iR, f1], [R1, f1, B],
    [f0, iL, top], [iL, f1, top], [f0, top, iR], [iR, top, f1],
  ];
  const p = tris.flat(2);
  const uv: number[] = [];
  for (let i = 0; i < p.length; i += 3) uv.push(0.5 + p[i + 2] * 4.2, 0.35 + p[i + 1] * 4.5 + p[i] * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/**
 * The note rests in your open hand. With water nearby it is folded into a small
 * boat and set on the current; on the hill the wind lifts it from the palm and
 * it comes apart into light.
 */
export class PaperRite {
  phase: RitePhase = 'roll';
  readonly focus = new THREE.Vector3();
  crouch = 0;
  far = 0;
  afloat = false;
  private t = 0;
  private bob = 0;
  private hand: THREE.Group;
  private sheet: THREE.Mesh;
  private flat: Float32Array;
  private note: THREE.Object3D;
  private boat: THREE.Mesh | null = null;
  private sparks: THREE.Points;
  private sv = new Float32Array(SPARKS * 3);
  private life = new Float32Array(SPARKS);
  private sHead = 0;
  private mat: THREE.MeshStandardMaterial;
  private glow: THREE.Sprite;
  private from = new THREE.Vector3();
  private fromQ = new THREE.Quaternion();
  private spot = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private trash: Array<{ dispose: () => void }> = [];
  private ringAt = 0;

  constructor(private scene: THREE.Scene, private path: FloatPath | null, private windDir: THREE.Vector3, denimNormal: THREE.Texture | null, leatherNormal: THREE.Texture | null, lit: number) {
    const keep = <T extends { dispose: () => void }>(o: T): T => { this.trash.push(o); return o; };
    const std = (p: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(p));
    this.hand = buildPalm(
      std({ color: 0xb98362, roughness: 0.56, vertexColors: true, normalMap: leatherNormal, normalScale: new THREE.Vector2(0.28, 0.28) }),
      std({ color: 0x6d7368, roughness: 0.98, normalMap: denimNormal, normalScale: new THREE.Vector2(0.55, 0.55), side: THREE.DoubleSide })
    );
    const tex = keep(createPaperNoteTexture(4));
    this.mat = std({ map: tex, emissiveMap: tex, emissive: new THREE.Color(lit, lit * 0.95, lit * 0.86), roughness: 0.9, side: THREE.DoubleSide, flatShading: !!path, transparent: true });
    const g = keep(new THREE.PlaneGeometry(0.13, 0.17, 12, 16));
    this.flat = (g.attributes.position.array as Float32Array).slice();
    this.sheet = new THREE.Mesh(g, this.mat);
    this.sheet.castShadow = true;
    this.note = this.sheet;
    if (path) {
      this.boat = new THREE.Mesh(keep(boatGeometry()), this.mat);
      this.boat.castShadow = true;
      this.boat.visible = false;
      this.boat.renderOrder = 8;
    }
    const sg = keep(new THREE.BufferGeometry());
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3).fill(-999), 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('life', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    this.sparks = new THREE.Points(sg, keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float life; varying float vL; void main(){ vL = life; vec4 mv = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = life > 0.0 ? clamp(26.0 / -mv.z, 2.0, 11.0) : 0.0; }`,
      fragmentShader: `varying float vL; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); gl_FragColor = vec4(vec3(1.0, 0.80, 0.50) * exp(-r * r * 4.0) * smoothstep(0.0, 0.5, vL) * 0.9, 1.0); }`,
    })));
    this.sparks.frustumCulled = false;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,206,140,0.8)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.glow = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: keep(new THREE.CanvasTexture(c)), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })));
    scene.add(this.hand, this.sheet, this.sparks, this.glow);
    if (this.boat) scene.add(this.boat);
  }

  /** Bend the sheet: `fold` closes it along the middle, `wave` lets air run through it. */
  private bend(fold: number, wave: number, t: number): void {
    const a = this.sheet.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const x = this.flat[i * 3], y = this.flat[i * 3 + 1];
      const th = fold * 1.5;
      a.setXYZ(i, x * Math.cos(th), y, Math.abs(x) * Math.sin(th) + wave * 0.020 * Math.sin(y * 34 - t * 9 + x * 14) + wave * 0.9 * x * x - 0.5 * y * y * (0.5 + wave));
    }
    a.needsUpdate = true;
    this.sheet.geometry.computeVertexNormals();
  }

  place(f: RiteFrame): void {
    if (this.phase !== 'hold') return;
    this.phase = 'place';
    this.t = 0;
    this.from.copy(this.hand.position);
    this.fromQ.copy(this.hand.quaternion);
    if (this.path) { this.spot.copy(this.path.put(f.me)); this.focus.copy(this.spot); }
    else this.focus.copy(f.camera.position).addScaledVector(this.windDir, 2).add(new THREE.Vector3(0, -0.15, 0));
  }

  private spark(p: THREE.Vector3, spread: number, v: THREE.Vector3): void {
    const i = this.sHead++ % SPARKS;
    (this.sparks.geometry.attributes.position as THREE.BufferAttribute).setXYZ(i, p.x + (Math.random() - 0.5) * spread, p.y + (Math.random() - 0.5) * spread, p.z + (Math.random() - 0.5) * spread);
    this.sv.set([v.x * 0.6 + (Math.random() - 0.5) * 0.35, v.y * 0.6 + 0.12 + Math.random() * 0.3, v.z * 0.6 + (Math.random() - 0.5) * 0.35], i * 3);
    this.life[i] = 2.2 + Math.random() * 2.4;
  }

  update(dt: number, f: RiteFrame): void {
    this.t += dt;
    this.afloat = false;
    const t = this.t, cam = f.camera, off = new THREE.Vector3();
    const sp = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      sp.setXYZ(i, sp.getX(i) + this.sv[i * 3] * dt, sp.getY(i) + this.sv[i * 3 + 1] * dt, sp.getZ(i) + this.sv[i * 3 + 2] * dt);
    }
    sp.needsUpdate = true;
    this.sparks.geometry.attributes.life.needsUpdate = true;

    if (this.phase === 'roll' || this.phase === 'hold') {
      this.bob += f.walk * dt * 5.2;
      const sway = f.calm ? 0 : Math.min(1, f.walk) * 0.006;
      const show = this.phase === 'roll' ? 1 : 1 - ss(t, 0, 1.1);
      off.copy(REST);
      off.x = THREE.MathUtils.lerp(off.x, 0.01, show);
      off.y = THREE.MathUtils.lerp(off.y, -0.165, show) - (this.phase === 'roll' ? (1 - ss(t, 0.3, 1.5)) * 0.32 : 0);
      off.x += Math.sin(this.bob) * sway;
      off.y += Math.abs(Math.cos(this.bob)) * sway + (f.calm ? 0 : Math.sin(t * 1.3) * 0.0015);
      this.hand.position.copy(off).applyQuaternion(cam.quaternion).add(cam.position);
      this.hand.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, 0.16, 0.05)));
      const onPalm = (o: THREE.Object3D, lift: number, turn: number) => {
        o.position.set(0.002, 0.020 + lift, -0.040).applyQuaternion(this.hand.quaternion).add(this.hand.position);
        o.quaternion.copy(this.hand.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)));
      };
      const folding = this.phase === 'roll' ? t : 99;
      const k = ss(folding, 1.5, 2.9);
      // The sheet sinks from reading distance into the palm
      const eye = new THREE.Vector3(0, -0.01, -0.34).applyQuaternion(cam.quaternion).add(cam.position);
      const lying = new THREE.Object3D();
      onPalm(lying, this.boat ? 0.03 : 0.002, 0);
      const q = lying.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
      this.sheet.position.copy(eye).lerp(lying.position, k);
      this.sheet.quaternion.copy(cam.quaternion).slerp(q, k);
      if (this.boat) {
        const turnInto = ss(folding, 2.5, 3.1);
        this.bend(ss(folding, 1.3, 2.6), 0, t);
        this.sheet.scale.setScalar(Math.max(0.001, 1 - turnInto));
        this.sheet.visible = turnInto < 1;
        this.boat.visible = turnInto > 0.02;
        this.boat.scale.setScalar(Math.max(0.01, turnInto));
        onPalm(this.boat, -0.004, 0.25);
        this.note = this.boat;
      } else {
        // Loosely folded once, one corner already restless in the wind
        this.bend(0.34 * ss(folding, 1.3, 2.6), f.calm ? 0.1 : 0.30 + 0.2 * Math.sin(t * 0.9), t);
      }
      if (this.phase === 'roll' && t > 3.6) { this.phase = 'hold'; this.t = 0; }
      return;
    }

    if (this.phase === 'place') {
      if (this.boat) {
        this.crouch = ss(t, 0, 1.5);
        const k = ss(t, 0.25, 2.2);
        const level = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.10, 0, 0));
        const under = this.spot.clone().add(new THREE.Vector3(0, -0.014, 0.040));
        this.hand.position.lerpVectors(this.from, under, k);
        this.hand.position.y += Math.sin(Math.PI * k) * 0.05;
        this.hand.quaternion.slerpQuaternions(this.fromQ, level, k);
        const gone = ss(t, 2.7, 3.8);
        if (t > 2.5) {
          if (!this.afloat && t - dt <= 2.5) { this.afloat = true; this.path!.ring?.(this.spot.x, this.spot.z, 1); }
          this.boat.position.lerp(this.spot, 1 - Math.exp(-dt * 6));
          this.hand.position.add(off.set(0.16, -0.05 + 0.30 * gone, 0.62).multiplyScalar(gone));
        } else {
          this.boat.position.set(0.002, 0.016, -0.040).applyQuaternion(this.hand.quaternion).add(this.hand.position);
          this.boat.quaternion.copy(this.hand.quaternion);
        }
        if (gone >= 1) { this.hand.visible = false; this.phase = 'drift'; this.t = 0; }
      } else {
        // Raise the open palm to the wind and wait for a gust
        const k = ss(t, 0, 1.8);
        off.set(0.02, -0.10, -0.50).applyQuaternion(cam.quaternion).add(cam.position);
        this.hand.position.lerpVectors(this.from, off, k);
        this.sheet.position.set(0.002, 0.022, -0.040).applyQuaternion(this.hand.quaternion).add(this.hand.position);
        this.bend(0.34 * (1 - ss(t, 1.2, 3.0)), 0.4 + 0.8 * ss(t, 1.2, 3.2), t * 1.4);
        const lift = ss(t, 2.4, 3.4);
        this.sheet.position.y += lift * 0.06;
        this.sheet.rotateX(lift * 0.02);
        if (t > 3.4) { this.phase = 'drift'; this.t = 0; this.vel.copy(this.windDir).multiplyScalar(0.25).add(off.set(0, 0.25, 0)); this.afloat = true; this.spot.copy(this.sheet.position); this.from.copy(this.hand.position); }
      }
      return;
    }
    if (this.phase !== 'drift') return;

    const p = this.note.position;
    let end: number;
    if (this.boat) {
      const path = this.path!;
      path.carry(p, f.sea, dt);
      const e = Math.min(1, t / 1.5);
      const ahead = p.clone();
      path.carry(ahead, f.sea + 0.3, 0.3);
      const yaw = Math.atan2(-(ahead.x - p.x), -(ahead.z - p.z)) + Math.sin(f.sea * 0.6) * 0.35;
      this.boat.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(f.sea * 1.9) * 0.05, yaw, Math.sin(f.sea * 1.4) * 0.07 * e, 'YXZ')), 1 - Math.exp(-dt * 1.6));
      const gone = p.distanceTo(this.spot);
      this.boat.scale.setScalar(1 + 1.3 * ss(gone, 1, 8));
      this.ringAt -= dt;
      if (this.ringAt < 0) { path.ring?.(p.x, p.z, 0.35); this.ringAt = 0.9; }
      this.crouch = 1 - ss(t, 3, 6.5);
      this.far = f.calm ? 0 : ss(gone, 1.5, path.reach * 0.7);
      end = Math.max(ss(gone, path.reach * 0.72, path.reach), ss(t, 36, 42));
      if (gone > path.reach * 0.55 && Math.random() < dt * 14 * (1 - end)) this.spark(p, 0.10, off.set(0, 0.10, 0));
      this.glow.position.copy(p).add(off.set(0, 0.05, 0));
      this.glow.scale.setScalar(0.34 + gone * 0.02);
      (this.glow.material as THREE.SpriteMaterial).opacity = path.glow * ss(t, 0, 3) * (1 - end);
    } else {
      // Gusts carry it out over the valley, turning, until it is only light among the lights
      const gust = 0.9 + 0.6 * Math.sin(t * 1.1) + 0.4 * Math.sin(t * 2.3 + 1);
      off.copy(this.windDir).multiplyScalar((0.5 + t * 0.34) * gust);
      off.y = 0.22 + 0.30 * Math.sin(t * 0.9 + 0.5) + t * 0.035;
      off.x += Math.sin(t * 0.8) * 0.7;
      this.vel.lerp(off, 1 - Math.exp(-dt * 1.6));
      p.addScaledVector(this.vel, dt * (f.calm ? 0.7 : 1));
      if (!f.calm) { this.sheet.rotateX(dt * (1.1 + Math.sin(t * 1.7) * 1.5)); this.sheet.rotateZ(dt * 0.8 * Math.cos(t * 1.2)); }
      this.bend(0, 1 + 0.4 * Math.sin(t * 3), t * 1.6);
      const low = ss(t, 0.3, 2.2);
      this.hand.position.copy(this.from).add(off.set(0.06, -0.42, 0.10).applyQuaternion(cam.quaternion).multiplyScalar(low));
      this.hand.visible = low < 1;
      const gone = p.distanceTo(this.spot);
      this.far = f.calm ? 0 : ss(gone, 2, 16) * 0.75;
      const melt = ss(t, 7, 15);
      if (Math.random() < dt * 60 * melt * (1 - ss(t, 14, 16))) for (let i = 0; i < 2; i++) this.spark(p, 0.14, this.vel);
      this.sheet.scale.setScalar((1 + 1.6 * ss(gone, 2, 12)) * (1 - 0.6 * melt));
      this.mat.opacity = 1 - ss(t, 12, 15.5);
      this.glow.position.copy(p);
      this.glow.scale.setScalar(0.5 + gone * 0.03);
      (this.glow.material as THREE.SpriteMaterial).opacity = 0.2 * ss(t, 1, 5) * (1 - ss(t, 13, 17));
      end = ss(t, 15, 19);
    }
    if (this.boat) this.mat.opacity = 1 - end;
    this.focus.lerp(p, 1 - Math.exp(-dt * 2.4));
    if (end >= 1) this.phase = 'done';
  }

  dispose(): void {
    this.scene.remove(this.hand, this.sheet, this.sparks, this.glow);
    if (this.boat) this.scene.remove(this.boat);
    this.hand.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.trash.forEach((d) => d.dispose());
  }
}
