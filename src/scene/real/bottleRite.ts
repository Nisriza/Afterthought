import * as THREE from 'three';
import { createPaperNoteTexture } from '../textures';
import { BOTTLE_R, buildHand } from './hand';
import { seaSurface, SHORE_Z, swashFront } from './ocean';

/**
 * The note is rolled up and corked into a bottle in your own hand. You carry
 * it to the sea, set it down at the edge, and the waves take it.
 */
export type RitePhase = 'roll' | 'hold' | 'place' | 'drift' | 'done';

const PAPER_W = 0.18;
const PAPER_H = 0.13;
const ss = THREE.MathUtils.smoothstep;
const HOLD = new THREE.Vector3(0.125, -0.215, -0.47);
const HOLD_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, 0.12, 0.10));

export interface RiteFrame {
  camera: THREE.PerspectiveCamera;
  /** Feet of the visitor. */
  me: THREE.Vector3;
  sea: number;
  calm: boolean;
  heightAt: (x: number, z: number) => number;
  walk: number;
}

export class BottleRite {
  phase: RitePhase = 'roll';
  /** Where the eyes should rest while letting go. */
  readonly focus = new THREE.Vector3();
  /** 0 standing … 1 crouched at the water. */
  crouch = 0;
  /** 0..1, narrows the view a little as the bottle gets small. */
  far = 0;
  /** Set for one frame when the bottle first floats. */
  afloat = false;
  private root = new THREE.Group(); // bottle with everything inside
  private hands: THREE.Group[];
  private handRoot = new THREE.Group();
  private paper: THREE.Mesh;
  private flat: Float32Array;
  private scroll = new THREE.Group();
  private cork: THREE.Mesh;
  private glint: THREE.Sprite;
  private fadeMats: THREE.Material[] = [];
  private t = 0;
  private bob = 0;
  private from = new THREE.Vector3();
  private fromQ = new THREE.Quaternion();
  private spot = new THREE.Vector3();
  private vz = 0;
  private vx = 0;
  private head = 0.25;
  private roll = 0;
  private wetOnce = false;
  private trash: Array<{ dispose: () => void }> = [];

  constructor(private scene: THREE.Scene, denimNormal: THREE.Texture | null, leatherNormal: THREE.Texture | null) {
    const keep = <T extends { dispose: () => void }>(o: T): T => { this.trash.push(o); return o; };
    const std = (p: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(p));
    const skin = std({ color: 0xb98362, roughness: 0.56, vertexColors: true, normalMap: leatherNormal, normalScale: new THREE.Vector2(0.28, 0.28) });
    const nail = std({ color: 0xd3a08a, roughness: 0.30 });
    const sleeve = std({ color: 0x6d7368, roughness: 0.98, normalMap: denimNormal, normalScale: new THREE.Vector2(0.55, 0.55), side: THREE.DoubleSide });
    this.hands = [0, 1].map((open) => buildHand(skin, nail, sleeve, open));
    this.hands[1].visible = false;
    this.handRoot.add(...this.hands);

    // ---- glass, drawn twice (far wall, near wall) instead of a costly refraction pass
    const R = BOTTLE_R;
    const prof: Array<[number, number]> = [[0.001, -0.094], [0.018, -0.097], [R - 0.004, -0.098], [R, -0.093], [R, 0.050], [R - 0.003, 0.066], [R - 0.012, 0.083], [0.0165, 0.096], [0.0145, 0.106], [0.0145, 0.136], [0.0178, 0.138], [0.0182, 0.147], [0.0150, 0.149], [0.0125, 0.147]];
    const curve = new THREE.SplineCurve(prof.map(([x, y]) => new THREE.Vector2(x, y)));
    const glassGeo = keep(new THREE.LatheGeometry(curve.getPoints(70).map((p) => new THREE.Vector2(Math.max(0.0008, p.x), p.y)), 44));
    [THREE.BackSide, THREE.FrontSide].forEach((side, i) => {
      const m = std({ color: i ? 0xd6efe6 : 0x9fc9bb, roughness: 0.05, metalness: 0, transparent: true, opacity: i ? 0.20 : 0.24, depthWrite: false, side, envMapIntensity: 2.4 });
      // Glass is clear face-on and bright at the rim
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
          float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.6);
          diffuseColor.a = opacity * (0.55 + 3.0 * rim) + 0.35 * clamp(dot(outgoingLight - diffuse * 0.4, vec3(0.33)), 0.0, 1.0) * opacity * 2.0;
          #include <opaque_fragment>`);
      };
      const g = new THREE.Mesh(glassGeo, m);
      g.renderOrder = i ? 9 : 7;
      this.root.add(g);
      this.fadeMats.push(m);
    });

    const paperTex = keep(createPaperNoteTexture(4));
    const paperMat = std({ map: paperTex, roughness: 0.9, side: THREE.DoubleSide, emissiveMap: paperTex, emissive: new THREE.Color(0.20, 0.19, 0.17) });
    const pg = keep(new THREE.PlaneGeometry(PAPER_W, PAPER_H, 90, 2));
    this.flat = (pg.attributes.position.array as Float32Array).slice();
    this.paper = new THREE.Mesh(pg, paperMat);
    this.paper.frustumCulled = false;
    // the rolled note: same sheet, fully curled, tied with twine
    const rolled = keep(pg.clone());
    this.curl(rolled, 1);
    const sheet = new THREE.Mesh(rolled, paperMat);
    const twine = std({ color: 0x8f6b47, roughness: 0.95 });
    this.scroll.add(sheet);
    for (const y of [-0.003, 0.003]) {
      const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.0158, 0.0011, 6, 24)), twine);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      this.scroll.add(ring);
    }
    this.scroll.children.forEach((o) => { o.renderOrder = 8; });
    this.scroll.visible = false;
    this.scroll.scale.set(0.84, 0.95, 0.84);
    const corkGeo = keep(new THREE.CylinderGeometry(0.0140, 0.0118, 0.032, 20, 3));
    this.cork = new THREE.Mesh(corkGeo, std({ color: 0xb08458, roughness: 0.95 }));
    this.cork.visible = false;
    this.cork.renderOrder = 8;
    this.root.add(this.scroll, this.cork);
    this.fadeMats.push(paperMat, twine, this.cork.material as THREE.Material);

    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,250,235,0.5)'); gr.addColorStop(1, 'rgba(255,250,235,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const glintMat = keep(new THREE.SpriteMaterial({ map: keep(new THREE.CanvasTexture(c)), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.glint = new THREE.Sprite(glintMat);
    this.glint.renderOrder = 12;
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    scene.add(this.root, this.handRoot, this.paper, this.glint);
  }

  /** Roll the sheet from its left edge; k = 0 flat … 1 a tight scroll centred on the origin. */
  private curl(g: THREE.BufferGeometry, k: number): void {
    const p = g.attributes.position as THREE.BufferAttribute;
    const L = k * PAPER_W;
    const centre = (L - PAPER_W / 2) * (1 - ss(k, 0.75, 1));
    for (let i = 0; i < p.count; i++) {
      const u = this.flat[i * 3] + PAPER_W / 2;
      const y = this.flat[i * 3 + 1];
      if (u >= L) { p.setXYZ(i, u - L + centre, y, -0.0155 * k - 0.006 * Math.sin(((u - L) / PAPER_W) * Math.PI) * (1 - k)); continue; }
      const r = 0.0155 - 0.00085 * ((L - u) / 0.085);
      const a = (L - u) / 0.0140;
      p.setXYZ(i, centre - Math.sin(a) * r, y, -Math.cos(a) * r);
    }
    p.needsUpdate = true;
    g.computeVertexNormals();
  }

  /** Crouch and set the bottle on the wet sand in front of the feet. */
  place(f: RiteFrame): void {
    if (this.phase !== 'hold') return;
    this.phase = 'place';
    this.t = 0;
    this.from.copy(this.root.position);
    this.fromQ.copy(this.root.quaternion);
    this.spot.set(f.me.x + 0.10, 0, f.me.z - 0.66);
    this.spot.y = f.heightAt(this.spot.x, this.spot.z) + BOTTLE_R - 0.004;
    this.focus.copy(this.spot);
  }

  update(dt: number, f: RiteFrame): void {
    this.t += dt;
    this.afloat = false;
    const cam = f.camera;
    const q = new THREE.Quaternion();
    const off = new THREE.Vector3();

    if (this.phase === 'roll' || this.phase === 'hold') {
      const t = this.t;
      const rise = ss(t, 0.3, 1.5);
      this.bob += f.walk * dt * 5.2;
      const sway = f.calm ? 0 : Math.min(1, f.walk) * 0.006;
      off.copy(HOLD);
      // Bring it to the middle while the note goes in, then carry it at your side of view
      const show = this.phase === 'roll' ? 1 : 1 - ss(t, 0, 1.1);
      off.x = THREE.MathUtils.lerp(off.x, 0.02, show);
      off.y = THREE.MathUtils.lerp(off.y, -0.15, show) - (1 - (this.phase === 'roll' ? rise : 1)) * 0.35;
      off.x += Math.sin(this.bob) * sway;
      off.y += Math.abs(Math.cos(this.bob)) * sway + (f.calm ? 0 : Math.sin(t * 1.3) * 0.0015);
      this.root.position.copy(off).applyQuaternion(cam.quaternion).add(cam.position);
      this.root.quaternion.copy(cam.quaternion).multiply(HOLD_Q);
      this.handRoot.position.copy(this.root.position);
      this.handRoot.quaternion.copy(this.root.quaternion);

      if (this.phase === 'roll') {
        const k = ss(t, 0.5, 2.3);
        const into = ss(t, 2.7, 3.9);
        this.paper.visible = t < 2.4;
        this.scroll.visible = !this.paper.visible;
        if (this.paper.visible) {
          this.curl(this.paper.geometry, k);
          // In front of the eyes, then up over the neck of the bottle
          off.set(0, THREE.MathUtils.lerp(-0.02, 0.085, ss(t, 1.4, 2.4)), THREE.MathUtils.lerp(-0.34, -0.47, k));
          const over = new THREE.Vector3(0, 0.255, 0).applyQuaternion(this.root.quaternion).add(this.root.position);
          this.paper.position.copy(off).applyQuaternion(cam.quaternion).add(cam.position).lerp(over, ss(t, 1.5, 2.4));
          this.paper.quaternion.copy(cam.quaternion).slerp(this.root.quaternion, ss(t, 1.5, 2.4));
        } else {
          this.scroll.position.set(0, THREE.MathUtils.lerp(0.255, -0.026, into), 0);
          const thin = 1 - 0.14 * Math.sin(Math.PI * ss(t, 2.7, 3.5));
          this.scroll.scale.set(0.84 * thin, 0.95, 0.84 * thin);
          this.scroll.rotation.set(0.10 * into, 0.6, -0.11 * into);
        }
        this.cork.visible = t > 3.7;
        this.cork.position.y = THREE.MathUtils.lerp(0.215, 0.151, ss(t, 3.8, 4.4));
        if (t > 4.7) { this.phase = 'hold'; this.t = 0; }
      }
      return;
    }

    const lay = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.42, -this.head, 0, 'YXZ'));
    if (this.phase === 'place') {
      const t = this.t;
      this.crouch = ss(t, 0, 1.5);
      const k = ss(t, 0.25, 2.1);
      this.root.position.lerpVectors(this.from, this.spot, k);
      this.root.position.y += Math.sin(Math.PI * k) * 0.06;
      this.root.quaternion.slerpQuaternions(this.fromQ, lay, ss(t, 0.5, 2.0));
      const gone = ss(t, 2.55, 3.7);
      this.hands[0].visible = t < 2.45;
      this.hands[1].visible = !this.hands[0].visible && gone < 1;
      this.handRoot.quaternion.copy(this.root.quaternion);
      off.set(0.12, 0.34, 0.62).multiplyScalar(gone);
      this.handRoot.position.copy(this.root.position).add(off);
      if (gone >= 1) { this.phase = 'drift'; this.t = 0; }
      return;
    }

    if (this.phase !== 'drift') return;
    // ---- the sea decides from here
    const p = this.root.position;
    const s = p.z - SHORE_Z;
    const front = swashFront(p.x, f.sea);
    const speed = (swashFront(p.x, f.sea + 0.05) - front) / 0.05;
    const wet = s < front - 0.05;
    const surf = seaSurface(p.x, p.z, f.sea);
    let want = 0;
    if (wet) {
      if (!this.wetOnce) { this.wetOnce = true; this.afloat = true; this.t = 0; }
      if (s > -0.6) want = speed > 0 ? speed * 0.55 : Math.min(speed * 0.9, -0.55);
      // Offshore each crest lifts it and pushes it back a little before it slides on outward
      else want = surf.crest * 1.25 - 0.95 - Math.min(0.9, this.t * 0.03);
    }
    const drag = wet ? 3.2 : 9;
    this.vz += (want - this.vz) * (1 - Math.exp(-dt * drag));
    this.vx += ((wet ? Math.sin(f.sea * 0.5) * 0.10 : 0) - this.vx) * (1 - Math.exp(-dt * drag));
    p.z = Math.min(p.z + this.vz * dt, f.me.z - 0.42);
    p.x += this.vx * dt;
    const ground = f.heightAt(p.x, p.z) + BOTTLE_R - 0.004;
    const y = wet ? Math.max(ground, surf.y + 0.024) : ground;
    p.y += (y - p.y) * (1 - Math.exp(-dt * 14));
    this.head += (wet ? 0.16 * Math.sin(f.sea * 0.7) + this.vz * 0.10 : 0) * dt;
    this.roll += -this.vz * dt * (wet ? 3 : 0);
    const e = 0.12;
    const slope = wet ? (seaSurface(p.x, p.z - e, f.sea).y - seaSurface(p.x, p.z + e, f.sea).y) / (2 * e) : 0;
    q.setFromEuler(new THREE.Euler(-1.42 + Math.atan(slope) * 0.9 + (wet ? 0.14 * Math.sin(f.sea * 2.3) : 0), -this.head, 0, 'YXZ'));
    lay.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.roll);
    this.root.quaternion.slerp(q.multiply(lay), 1 - Math.exp(-dt * 7));
    this.focus.lerp(p, 1 - Math.exp(-dt * 2.2));
    this.crouch = 1 - ss(this.t, 3.5, 7) * (this.wetOnce ? 1 : 0);

    const away = Math.max(0, -s);
    this.far = f.calm ? 0 : ss(away, 0, 13);
    this.root.scale.setScalar(1 + 0.9 * ss(away, 3, 18));
    const end = this.wetOnce ? Math.max(ss(away, 21, 28), ss(this.t, 31, 35)) : 0;
    this.fadeMats.forEach((m, i) => {
      m.transparent = true;
      m.opacity = (i === 0 ? 0.24 : i === 1 ? 0.20 : 1) * (1 - end);
    });
    // Sunlight catching the glass keeps it findable among the waves
    this.glint.position.copy(p).add(off.set(0, 0.05, 0));
    this.glint.scale.setScalar(0.10 + away * 0.018);
    (this.glint.material as THREE.SpriteMaterial).opacity = ss(away, 2, 7) * (0.35 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(f.sea * 3.1), 4)) * (1 - end);
    if (end >= 1) this.phase = 'done';
  }

  dispose(): void {
    this.scene.remove(this.root, this.handRoot, this.paper, this.glint);
    this.hands.forEach((h) => h.traverse((o) => (o as THREE.Mesh).geometry?.dispose()));
    this.trash.forEach((d) => d.dispose());
  }
}
