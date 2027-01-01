import * as THREE from 'three';
import { createPaperNoteTexture } from '../textures';
import type { RiteFrame, RitePhase } from './bottleRite';
import { loosePetalGeometry, paperFlowerGeometry } from './flowers';
import { buildPalm } from './hand';

const ss = THREE.MathUtils.smoothstep;
/** High enough to stay clear of the words at the bottom of the screen. */
const HOLD = new THREE.Vector3();
const RUB = new THREE.Vector3(0.015, -0.135, -0.40);
const N = 110;
const RUB_TIME = 5.2;

/**
 * The page folds itself into a paper flower in your hand. You close the other hand
 * over it and rub, slowly, until it is only petals, then open your hands and the
 * petals rise and keep rising.
 */
export class FlowerRite {
  phase: RitePhase = 'roll';
  readonly focus = new THREE.Vector3();
  crouch = 0;
  far = 0;
  afloat = false;
  /** 0..1 while the hands are moving against each other. */
  rubbing = 0;
  private t = 0;
  private bob = 0;
  private right: THREE.Group;
  private left: THREE.Group;
  private sheet: THREE.Mesh;
  private flat: Float32Array;
  private flower: THREE.Mesh;
  private petals: THREE.InstancedMesh;
  private p = new Float32Array(N * 3);
  private v = new Float32Array(N * 3);
  private r = new Float32Array(N * 4);
  private life = new Float32Array(N);
  private used = 0;
  private o = new THREE.Object3D();
  private trash: Array<{ dispose: () => void }> = [];
  private base = new THREE.Vector3();
  private heart = new THREE.Vector3();
  /** How far the rising column has wandered off. */
  private line = new THREE.Vector3();
  private ahead = new THREE.Vector3(0, 0, -1);

  constructor(private scene: THREE.Scene, denimNormal: THREE.Texture | null, leatherNormal: THREE.Texture | null, lit: number) {
    const keep = <T extends { dispose: () => void }>(o: T): T => { this.trash.push(o); return o; };
    const std = (p: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(p));
    const skin = std({ color: 0xb98362, roughness: 0.56, vertexColors: true, normalMap: leatherNormal, normalScale: new THREE.Vector2(0.28, 0.28) });
    const sleeve = std({ color: 0x6d7368, roughness: 0.98, normalMap: denimNormal, normalScale: new THREE.Vector2(0.55, 0.55), side: THREE.DoubleSide });
    this.right = buildPalm(skin, sleeve);
    // The other hand, mirrored and turned palm down
    const over = this.right.clone();
    over.rotation.z = Math.PI;
    this.left = new THREE.Group();
    this.left.add(over);
    this.left.visible = false;
    const tex = keep(createPaperNoteTexture(4));
    const paper = (vc: boolean) => std({ map: tex, emissiveMap: tex, emissive: new THREE.Color(lit, lit * 0.94, lit * 0.92), roughness: 0.88, side: THREE.DoubleSide, vertexColors: vc });
    const g = keep(new THREE.PlaneGeometry(0.13, 0.17, 12, 16));
    this.flat = (g.attributes.position.array as Float32Array).slice();
    this.sheet = new THREE.Mesh(g, paper(false));
    this.flower = new THREE.Mesh(keep(paperFlowerGeometry()), paper(true));
    this.flower.visible = false;
    this.sheet.castShadow = this.flower.castShadow = true;
    this.petals = new THREE.InstancedMesh(keep(loosePetalGeometry()), paper(true), N);
    this.petals.frustumCulled = false;
    // Thin enough for the sky to shine through
    (this.petals.material as THREE.MeshStandardMaterial).emissive.setScalar(0.34);
    const c = new THREE.Color();
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < N; i++) {
      this.petals.setMatrixAt(i, this.o.matrix);
      // Paper that is turning into the real thing
      this.petals.setColorAt(i, c.set(0xffffff).lerp(new THREE.Color(0xff9cc4), Math.pow(Math.random(), 1.4) * 0.75));
    }
    scene.add(this.right, this.left, this.sheet, this.flower, this.petals);
  }

  place(f: RiteFrame): void {
    if (this.phase !== 'hold') return;
    this.phase = 'place';
    this.t = 0;
    this.left.visible = true;
    // A fixed point ahead and a little down: the hands move with the eyes, so the eyes must not chase them
    const yaw = new THREE.Euler().setFromQuaternion(f.camera.quaternion, 'YXZ').y;
    this.ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.focus.set(this.ahead.x * 2, -0.5, this.ahead.z * 2).add(f.camera.position);
  }

  private shed(from: THREE.Vector3, v: THREE.Vector3, loose: number): void {
    if (this.used >= N) return;
    const i = this.used++;
    this.p.set([from.x + (Math.random() - 0.5) * 0.07, from.y + (Math.random() - 0.5) * 0.015, from.z + (Math.random() - 0.5) * 0.07], i * 3);
    this.v.set([v.x + (Math.random() - 0.5) * loose, v.y + Math.random() * loose * 0.5, v.z + (Math.random() - 0.5) * loose], i * 3);
    this.r.set([Math.random() * 6.3, Math.random() * 6.3, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 5], i * 4);
    this.life[i] = 11 + Math.random() * 6;
  }

  private drift(dt: number, t: number, calm: boolean): void {
    const lifting = this.phase === 'drift' ? ss(this.t, 0.1, 1.6) : 0;
    const open = this.phase === 'drift' ? this.t : 0;
    const carry = 0.62 * ss(open, 0.8, 3.5);
    this.line.addScaledVector(this.ahead, carry * dt * (calm ? 0.7 : 1));
    const { p, v, r, o } = this;
    for (let i = 0; i < this.used; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3, q = i * 4, late = (i % 17) / 17;
      // a slow turning column of air, widening as it climbs
      const x = p[k] - this.heart.x - this.line.x, z = p[k + 2] - this.heart.z - this.line.z, d = Math.max(0.05, Math.hypot(x, z));
      const wide = 0.12 + 0.10 * Math.max(0, p[k + 1] - this.heart.y), swirl = 0.42 * lifting;
      const tx = (-z / d) * swirl + (x / d) * (wide - d) * 0.9 * lifting + this.ahead.x * carry;
      const tz = (x / d) * swirl + (z / d) * (wide - d) * 0.9 * lifting + this.ahead.z * carry;
      const ty = lifting * (0.26 + 0.24 * late + 0.030 * open) + (1 - lifting) * -0.10 + Math.sin(t * 2.2 + i) * 0.07;
      const e = 1 - Math.exp(-dt * (lifting ? 1.9 : 3.5));
      v[k] += (tx - v[k]) * e; v[k + 1] += (ty - v[k + 1]) * e; v[k + 2] += (tz - v[k + 2]) * e;
      const sp = calm ? 0.7 : 1;
      for (let a = 0; a < 3; a++) p[k + a] += v[k + a] * dt * sp;
      r[q] += r[q + 2] * dt * 0.6 * sp;
      r[q + 1] += r[q + 3] * dt * 0.6 * sp;
      o.position.set(p[k], p[k + 1], p[k + 2]);
      o.rotation.set(r[q], r[q + 1], 0);
      o.scale.setScalar(this.life[i] <= 0 ? 0 : (0.72 + 0.5 * late) * Math.min(1, this.life[i] / 2.5) * (1 + 0.9 * ss(p[k + 1] - this.heart.y, 1, 6)));
      o.updateMatrix();
      this.petals.setMatrixAt(i, o.matrix);
    }
    this.petals.instanceMatrix.needsUpdate = true;
  }

  private bend(fold: number): void {
    const a = this.sheet.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const x = this.flat[i * 3], y = this.flat[i * 3 + 1], d = Math.hypot(x, y);
      // gathers toward its middle like a closing bud
      const s = 1 - 0.62 * fold * ss(d, 0, 0.1);
      a.setXYZ(i, x * s, y * s, fold * d * 0.75 + fold * 0.012 * Math.sin(Math.atan2(y, x) * 6) * ss(d, 0.02, 0.07));
    }
    a.needsUpdate = true;
    this.sheet.geometry.computeVertexNormals();
  }

  update(dt: number, f: RiteFrame): void {
    this.t += dt;
    this.afloat = false;
    const t = this.t, cam = f.camera, off = new THREE.Vector3();
    if (cam.aspect < 1) HOLD.set(0.02, -0.055, -0.42);
    else HOLD.set(0.10, -0.115, -0.42);
    const put = (o: THREE.Object3D, at: THREE.Vector3, e: THREE.Euler) => {
      o.position.copy(at).applyQuaternion(cam.quaternion).add(cam.position);
      o.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(e));
    };
    const cup = (o: THREE.Object3D, lift: number, turn: number) => {
      o.position.set(0.002, 0.014 + lift, -0.016).applyQuaternion(this.right.quaternion).add(this.right.position);
      o.quaternion.copy(this.right.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)));
    };
    const sway = f.calm ? 0 : Math.min(1, f.walk) * 0.006;
    this.bob += f.walk * dt * 5.2;

    if (this.phase === 'roll' || this.phase === 'hold') {
      const fold = this.phase === 'roll' ? t : 99;
      const show = this.phase === 'roll' ? 1 : 1 - ss(t, 0, 1.2);
      off.copy(HOLD).lerp(new THREE.Vector3(0.01, -0.15, -0.40), show);
      if (this.phase === 'roll') off.y -= (1 - ss(t, 0.3, 1.5)) * 0.32;
      off.x += Math.sin(this.bob) * sway;
      off.y += Math.abs(Math.cos(this.bob)) * sway + (f.calm ? 0 : Math.sin(t * 1.3) * 0.0015);
      put(this.right, off, new THREE.Euler(0.46, 0.16, 0.05));
      const k = ss(fold, 1.4, 2.8), bloom = ss(fold, 2.5, 3.5);
      const eye = new THREE.Vector3(0, -0.01, -0.34).applyQuaternion(cam.quaternion).add(cam.position);
      cup(this.flower, 0, fold === 99 ? 0.3 : 0.3 - (1 - bloom) * 1.4);
      const q = this.right.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
      this.sheet.position.copy(eye).lerp(this.flower.position, k);
      this.sheet.quaternion.copy(cam.quaternion).slerp(q, k);
      this.bend(ss(fold, 1.1, 2.7));
      this.sheet.scale.setScalar(Math.max(0.001, 1 - bloom));
      this.sheet.visible = bloom < 1;
      this.flower.visible = bloom > 0.01;
      this.flower.scale.set(0.25 + 0.75 * bloom, 0.4 + 0.6 * bloom, 0.25 + 0.75 * bloom).multiplyScalar(Math.min(1, bloom * 3));
      if (this.phase === 'roll' && t > 4) { this.phase = 'hold'; this.t = 0; }
      return;
    }

    if (this.phase === 'place') {
      const k = ss(t, 0, 1.3), on = ss(t, 1.2, 1.9) * (1 - ss(t, RUB_TIME, RUB_TIME + 0.4));
      this.rubbing = on;
      const a = t * (f.calm ? 2.6 : 4.4);
      const cx = Math.sin(a) * 0.017 * on, cz = Math.cos(a) * 0.024 * on;
      off.copy(HOLD).lerp(RUB, k).add(new THREE.Vector3(-cx * 0.5, 0, -cz * 0.5));
      put(this.right, off, new THREE.Euler(0.52, 0.16 + 0.34 * k, 0.05 + 0.05 * k));
      // arrives from the left, palm down, and covers the flower
      const high = THREE.MathUtils.lerp(0.085, 0.019, ss(t, 1.0, 2.0));
      off.copy(RUB).add(new THREE.Vector3(-0.012 + cx, high + (1 - k) * 0.03, cz));
      off.x -= (1 - k) * 0.30;
      off.y -= (1 - k) * 0.24;
      put(this.left, off, new THREE.Euler(0.52, -0.56, -0.05));
      const worn = ss(t, 1.5, RUB_TIME - 0.3);
      cup(this.flower, -0.004 * worn, 0.3 + Math.sin(a) * 0.5 * on);
      this.flower.scale.set(1 - 0.45 * worn, Math.max(0.05, 1 - 1.15 * ss(t, 1.0, 1.9)), 1 - 0.45 * worn);
      this.flower.visible = worn < 0.98;
      this.base.copy(RUB).applyQuaternion(cam.quaternion).add(cam.position);
      this.heart.copy(this.base);
      if (on > 0.3 && this.used < N * 0.34 && Math.random() < dt * 11) this.shed(this.heart, off.set((Math.random() - 0.5) * 0.3, 0.05, (Math.random() - 0.5) * 0.2), 0.16);
      if (t > RUB_TIME + 0.4) { this.phase = 'drift'; this.t = 0; this.flower.visible = false; }
      this.drift(dt, t, f.calm);
      return;
    }
    if (this.phase !== 'drift') return;

    // The hands open like a book and lift everything a little
    const o = ss(t, 0, 1.3), low = ss(t, 3.4, 5.4);
    this.rubbing = 0;
    const level = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0));
    const hand = (g: THREE.Group, s: number) => {
      off.set(0.012 * s + s * 0.075 * o, 0.05 * o - low * 0.42 + (s < 0 ? 0.019 * (1 - o) : 0), -0.01 * o + low * 0.10).applyQuaternion(level).add(this.base);
      g.position.copy(off);
      const turn = s < 0 ? -Math.PI * o * 0.97 : 0;
      g.quaternion.copy(level).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.30, s * (0.5 - 0.35 * o), s * 0.05 + turn, 'YXZ')));
      g.visible = low < 1;
    };
    hand(this.right, 1);
    hand(this.left, -1);
    if (this.used < N && t > 0.25) for (let i = 0; i < 2; i++) if (Math.random() < dt * 42) this.shed(off.copy(this.base).add(new THREE.Vector3(0, 0.03, 0)), new THREE.Vector3(0, 0.35, 0), 0.22);
    this.drift(dt, t, f.calm);
    this.afloat = t < 0.5;
    // Eyes follow the middle of the rising petals
    let n = 0;
    off.set(0, 0, 0);
    for (let i = 0; i < this.used; i++) if (this.life[i] > 3) { off.x += this.p[i * 3]; off.y += this.p[i * 3 + 1]; off.z += this.p[i * 3 + 2]; n++; }
    if (n > 4) this.focus.lerp(off.divideScalar(n), 1 - Math.exp(-dt * 1.5));
    this.far = f.calm ? 0 : ss(t, 5, 13) * 0.35;
    if (t > 17) this.phase = 'done';
  }

  dispose(): void {
    this.scene.remove(this.right, this.left, this.sheet, this.flower, this.petals);
    this.right.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.petals.dispose();
    this.trash.forEach((d) => d.dispose());
  }
}
