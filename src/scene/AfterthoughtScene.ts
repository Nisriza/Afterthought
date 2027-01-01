import * as THREE from 'three';
import { handheld, inView } from '../view';
import { AccessibilitySettings, DestinationId, Posture } from '../types/afterthought';
import { SpatialSoundEngine } from '../audio/soundEngine';
import { AssetScope } from './real/assets';
import { FirstPersonBody } from './real/body';
import { WetEyes } from './real/rain';
import { BottleRite, RiteFrame } from './real/bottleRite';
import { PaperRite } from './real/paperRite';
import { FlowerRite } from './real/flowerRite';
import { wrapd } from './real/endless';
import { Deep, SwimArms } from './real/deep';
import { SHORE_Z } from './real/ocean';
import { buildBeachWorld } from './worlds/beach';
import { buildFlowerGardenWorld } from './worlds/flowerGarden';
import { buildForestTrailWorld } from './worlds/forestTrail';
import { buildRainyNightWorld } from './worlds/rainyNight';
import { buildStarryHillWorld } from './worlds/starryHill';
import { WorldContext, WorldInstance } from './worlds/types';

export interface WalkInput {
  /** -1 (step back) … 1 (walk). You always walk where you are looking. */
  forward: number;
  /** -1..1, gently turns the head while pushing. */
  turn: number;
}

export interface AfterthoughtSceneCallbacks {
  onArrivalChange: (atRestingSpot: boolean) => void;
  onPostureChange: (p: Posture) => void;
  onReleaseComplete: () => void;
  /** Carrying the bottle and close enough to the sea to let it go. */
  onNearWater: (near: boolean) => void;
  onWaterChange: (state: WaterState) => void;
  onCaptionChange: (caption: string) => void;
  onContextLost: (lost: boolean) => void;
  onLoading: (loading: boolean, failed: boolean) => void;
}

export type WaterState = 'dry' | 'shallow' | 'swim' | 'under';

const WALK_SPEED = 1.45; // metres per second, an unhurried stroll
const PITCH_DOWN = -1.38;
const PITCH_UP = 1.5;

const w_ = new THREE.Vector3(0, 0, -1);
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function readGpu(r: THREE.WebGLRenderer): string {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

export class AfterthoughtSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private world: WorldInstance | null = null;
  private worldId: DestinationId | null = null;
  private loadToken = 0;
  private body: FirstPersonBody | null = null;
  private bodyScope: AssetScope;
  private eyes = new WetEyes();
  private sound: SpatialSoundEngine;
  private settings: AccessibilitySettings;
  private cb: AfterthoughtSceneCallbacks;
  private ctx: WorldContext;
  private disposed = false;

  private pos = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private velocity = 0;
  private posture: Posture = 'stand';
  private atRest = false;
  private glide: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  private ambient = true;
  private rite: BottleRite | PaperRite | FlowerRite | null = null;
  private nearWater = false;
  private waterState: WaterState = 'dry';
  private swimming = false;
  /** Below the surface on purpose, and the eye height being drifted to. */
  private sub = false;
  private sink: number | null = null;
  private eyeY = 0;
  private afloat = false;
  private under = false;
  private drips = 0;
  private odd = false;
  private deep: Deep | null = null;
  private arms: SwimArms | null = null;
  private baseFov = 66;

  private keys = new Set<string>();
  private walk: WalkInput = { forward: 0, turn: 0 };
  private scrollPush = 0;
  private look: { id: number; x: number; y: number } | null = null;
  private lastTime = 0;
  private clock = 0;

  // Resolution follows what the device can comfortably draw
  private maxRatio: number;
  private ratio: number;
  private thin = 1;
  private preparing = false;
  private slow = 0;
  private fast = 0;
  private settle = 0;
  private frameMs = 16;
  private pageShown = true;

  constructor(container: HTMLElement, initial: DestinationId, settings: AccessibilitySettings, cb: AfterthoughtSceneCallbacks) {
    this.container = container;
    this.settings = settings;
    this.cb = cb;
    this.sound = new SpatialSoundEngine(settings);
    this.sound.setCaptionListener((c) => cb.onCaptionChange(c));

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const gpu = readGpu(this.renderer);
    const strong = !handheld && /NVIDIA|GeForce|RTX|Radeon (RX|Pro)|Apple M\d/i.test(gpu);
    const weak = /SwiftShader|llvmpipe|Basic Render|Mali-[GT][0-7]\d?\b|Adreno \(TM\) [3-5]/i.test(gpu);
    const able = /Adreno \(TM\) (7[3-9]|8)\d|Immortalis|Mali-G7[12]\d|Apple/i.test(gpu);
    this.ctx = {
      quality: handheld ? (able ? 0.2 : 0) : strong ? 1 : weak ? 0 : 0.3,
      density: handheld ? (able ? 0.75 : 0.5) : 1,
      maxAnisotropy: Math.min(strong ? 12 : 6, this.renderer.capabilities.getMaxAnisotropy()),
    };
    this.maxRatio = Math.min(window.devicePixelRatio, strong ? 2 : 1.5);
    this.ratio = strong ? this.maxRatio : Math.min(1, this.maxRatio);
    this.bodyScope = new AssetScope(this.ctx.maxAnisotropy);

    this.camera = new THREE.PerspectiveCamera(66, 1, 0.045, 1900);
    this.scene.add(this.camera);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);
    this.handleResize();

    FirstPersonBody.load(this.bodyScope)
      .then((b) => {
        if (this.disposed) return b.dispose();
        this.body = b;
        b.onStep = this.handleStep;
        this.scene.add(b.group);
        if (this.world) b.teleport(this.pos, this.yaw, this.world.groundHeightAt, this.posture);
      })
      .catch((e) => console.warn('Body could not be loaded', e));

    // On a phone the menus stand on pictures, and only the chosen place is ever built
    if (handheld) this.sound.setDestination(initial);
    else this.loadWorld(initial);
    this.bind();
    this.lastTime = performance.now() / 1000;
    this.renderer.setAnimationLoop(this.tick);
  }

  // ------------------------------------------------------------ public API

  public unlockAudio(): void {
    this.sound.unlock();
    if (this.worldId) this.sound.setDestination(this.worldId);
  }

  public setAmbientMode(on: boolean): void {
    this.ambient = on;
    if (on) this.walk = { forward: 0, turn: 0 };
  }

  public updateSettings(next: AccessibilitySettings): void {
    this.settings = next;
    this.sound.updateSettings(next);
  }

  public setWalkInput(input: WalkInput): void {
    this.walk = input;
  }

  /** The place to show, or on a phone only to hear, behind the menus. */
  public preview(id: DestinationId): void {
    if (handheld) this.sound.setDestination(id);
    else void this.loadWorld(id);
  }

  public async loadWorld(id: DestinationId): Promise<void> {
    const token = ++this.loadToken;
    this.clearRelease();
    this.sound.setDestination(id);
    if (this.worldId === id && this.world) {
      this.preparing = false;
      this.cb.onLoading(false, false);
      this.resetToSpawn();
      return;
    }
    this.cb.onLoading(true, false);
    this.preparing = false;
    // Free the old place first: two at once is too much for small graphics memory
    if (this.world) {
      this.scene.remove(this.world.root);
      this.world.dispose();
      this.world = null;
      this.worldId = null;
    }
    try {
      const w = await (id === 'starry-hill'
        ? buildStarryHillWorld(this.ctx)
        : id === 'morning-beach'
          ? buildBeachWorld('morning', this.ctx)
          : id === 'sunset-beach'
            ? buildBeachWorld('sunset', this.ctx)
            : id === 'rainy-night'
              ? buildRainyNightWorld(this.ctx)
              : id === 'flower-garden'
                ? buildFlowerGardenWorld(this.ctx)
                : buildForestTrailWorld(this.ctx));
      if (this.disposed || token !== this.loadToken) return w.dispose();
      w.restingPos.y = w.groundHeightAt(w.restingPos.x, w.restingPos.z);
      w.spawnPos.y = w.groundHeightAt(w.spawnPos.x, w.spawnPos.z);
      this.scene.add(w.root);
      this.scene.fog = w.fog;
      this.scene.environment = w.environment;
      this.scene.environmentIntensity = w.environmentIntensity;
      this.renderer.toneMappingExposure = w.exposure;
      if (w.sun) {
        w.sun.castShadow = true;
        const wide = id === 'forest-trail' || id === 'flower-garden';
        const c = w.sun.shadow.camera;
        const r = wide ? 8 : 4;
        c.left = c.bottom = -r;
        c.right = c.top = r;
        c.near = 1;
        c.far = 42;
        w.sun.shadow.mapSize.setScalar(this.ctx.quality > 0.5 ? 2048 : 1024);
        w.sun.shadow.bias = -0.0006;
        w.sun.shadow.normalBias = 0.012;
        w.sun.shadow.radius = wide ? 2.5 : 3.5;
        this.scene.add(w.sun.target);
      }
      this.world = w;
      this.worldId = id;
      if (this.thin < 1) this.thinPlants();
      this.resetToSpawn();
      // Never wait for ever: a phone short of memory may not answer at all
      this.preparing = true;
      await Promise.race([
        this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined),
        new Promise((r) => window.setTimeout(r, 12000)),
      ]);
      if (this.disposed || token !== this.loadToken) return;
      await this.warmUp(w, () => this.disposed || token !== this.loadToken);
      if (this.disposed || token !== this.loadToken) return;
      this.preparing = false;
      this.settle = 1.5;
      this.cb.onLoading(false, false);
    } catch (e) {
      console.error('Scene could not be loaded', e);
      if (token === this.loadToken) this.cb.onLoading(false, true);
    }
  }

  /** Everything the first step would otherwise stumble over, done in small pieces while the picture is still up. */
  private async warmUp(w: WorldInstance, stale: () => boolean): Promise<void> {
    const breathe = () => new Promise((r) => window.setTimeout(r, 0));
    const seen = new Set<THREE.Texture>();
    w.root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        const own = [...Object.values(mat), ...Object.values((mat as THREE.ShaderMaterial).uniforms ?? {}).map((u) => u?.value)];
        for (const t of own) if (t instanceof THREE.Texture && !t.isRenderTargetTexture && t.image) seen.add(t);
      }
    });
    for (const t of seen) {
      await breathe();
      if (stale()) return;
      this.renderer.initTexture(t);
    }
    if (w.water) this.readyArms();
    await breathe();
    if (stale()) return;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    await breathe();
  }

  private readyArms(): void {
    if (this.arms || !this.body?.cloth) return;
    this.arms = new SwimArms(this.body.cloth.denim, this.body.cloth.leather);
    this.scene.add(this.arms.group);
  }

  private resetToSpawn(): void {
    const w = this.world;
    if (!w) return;
    this.pos.copy(w.spawnPos);
    this.yaw = this.targetYaw = w.spawnYaw;
    this.pitch = this.targetPitch = -0.06;
    this.velocity = 0;
    this.glide = null;
    this.leaveWater();
    this.changePosture('stand');
    this.setAtRest(false);
    this.body?.teleport(this.pos, this.yaw, w.groundHeightAt, 'stand');
  }

  private leaveWater(): void {
    this.swimming = this.sub = this.afloat = false;
    this.sink = null;
    this.drips = 0;
    this.setUnder(false);
    this.setWaterState('dry');
  }

  private setWaterState(s: WaterState): void {
    if (s === this.waterState) return;
    this.waterState = s;
    this.cb.onWaterChange(s);
  }

  private setUnder(v: boolean): void {
    if (v === this.under) return;
    this.under = v;
    const w = this.world;
    if (!w?.water) return;
    w.water.under.value = v ? 1 : 0;
    w.water.sky.visible = !v;
    this.scene.fog = v && this.deep ? this.deep.fog : w.fog;
    this.sound.setSubmerged(v);
    if (!v) this.drips = 2.6;
  }

  /** Sink slowly into the quiet. You can breathe there, and come up whenever you like. */
  public dive(): void {
    const w = this.world;
    if (!w?.water || !this.swimming) return;
    this.changePosture('stand');
    const s = w.water.at(this.pos.x, this.pos.z);
    const g = w.groundHeightAt(this.pos.x, this.pos.z);
    this.sub = true;
    this.sink = Math.max(g + 0.55, s.still - 1.9);
    this.targetPitch = -0.12;
  }

  public rise(): void {
    this.sink = Infinity;
    this.targetPitch = Math.max(this.targetPitch, 0.1);
  }

  private changePosture(p: Posture): void {
    if (this.posture === p) return;
    this.posture = p;
    this.cb.onPostureChange(p);
  }

  private setAtRest(v: boolean): void {
    if (this.atRest === v) return;
    this.atRest = v;
    this.cb.onArrivalChange(v);
  }

  /** The land repeats, so go to whichever copy of a place is closest to where you have wandered. */
  private nearestCopy(p: THREE.Vector3, w: WorldInstance): THREE.Vector3 {
    const to = p.clone();
    const near = (a: number, b: number, per: number) => (per > 0 && per < 1e5 ? b + wrapd(a - b, per) : a);
    to.x = near(p.x, this.pos.x, w.period.x);
    to.z = near(p.z, this.pos.z, w.period.z);
    to.y = w.groundHeightAt(to.x, to.z);
    return to;
  }

  /** An easy walk there; a long way back is shortened so nobody has to wait for it. */
  private startGlide(to: THREE.Vector3, speed: number): void {
    const d = this.pos.distanceTo(to);
    this.glide = { from: this.pos.clone(), to, t: 0, dur: 0.8 + Math.min(d / speed, 9 + d / 12, 16) };
  }

  public goToRestingSpot(): void {
    const w = this.world;
    if (!w) return;
    this.sub = false;
    this.changePosture('stand');
    this.targetYaw = this.yaw + wrap(w.restingYaw - this.yaw);
    this.targetPitch = -0.02;
    const to = this.nearestCopy(w.restingPos, w);
    const d = this.pos.distanceTo(to);
    if (this.settings.reducedMotion || d < 0.3) {
      this.pos.copy(to);
      this.yaw = this.targetYaw;
      this.body?.teleport(this.pos, this.yaw, w.groundHeightAt, 'stand');
      this.setAtRest(true);
    } else {
      this.startGlide(to, 1.9);
    }
  }

  /** Sit or lie down right here, wherever "here" is. */
  public setPosture(p: Posture): void {
    const w = this.world;
    if (!w) return;
    this.glide = null;
    this.changePosture(p);
    if (p === 'lie') this.targetPitch = w.liePitch;
    else if (p === 'sit') this.targetPitch = -0.1;
    else this.targetPitch = -0.03;
  }

  /** The finished note is taken into the hand: in a bottle, as a paper boat, or open to the wind. */
  public startCarry(): void {
    this.clearRelease();
    if (!this.world) return;
    if (this.posture !== 'stand') this.changePosture('stand');
    this.targetPitch = -0.12;
    const way = this.world.rite;
    const denim = this.body?.cloth?.denim ?? null, leather = this.body?.cloth?.leather ?? null;
    this.rite = way.kind === 'bottle'
      ? new BottleRite(this.scene, denim, leather)
      : way.kind === 'flower'
        ? new FlowerRite(this.scene, denim, leather, way.lit)
        : new PaperRite(this.scene, way.float ?? null, way.wind ?? w_, denim, leather, way.lit);
    this.sound.playReleaseFoley('wind');
  }

  /** Crouch, set the bottle down at the edge and let the sea have it. */
  public letGo(): void {
    const f = this.riteFrame();
    if (!this.rite || this.rite.phase !== 'hold' || !f) return;
    this.changePosture('stand');
    this.glide = null;
    this.rite.place(f);
    const kind = this.world!.rite.kind;
    if (kind !== 'boat') this.sound.playReleaseFoley(kind);
  }

  private riteFrame(): RiteFrame | null {
    const w = this.world;
    return w && { camera: this.camera, me: this.pos, sea: w.seaTime?.() ?? this.clock, calm: this.settings.reducedMotion, heightAt: w.groundHeightAt, walk: Math.abs(this.velocity) };
  }

  private endRite(): void {
    this.rite?.dispose();
    this.rite = null;
    if (this.body) this.body.crouch = 0;
    if (this.nearWater) { this.nearWater = false; this.cb.onNearWater(false); }
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  public clearRelease(): void {
    this.endRite();
  }

  // ------------------------------------------------------------ input

  private bind(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    dom.addEventListener('webglcontextlost', this.onLost);
    dom.addEventListener('webglcontextrestored', this.onRestored);
  }

  private onLost = (e: Event): void => { e.preventDefault(); this.cb.onContextLost(true); };
  private onRestored = (): void => this.cb.onContextLost(false);
  private onBlur = (): void => this.keys.clear();
  private onVisibility = (): void => {
    this.pageShown = !document.hidden;
    this.settle = 1.5;
  };

  private onDown = (e: PointerEvent): void => {
    if (this.look) return;
    this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.sound.unlock();
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.look || e.pointerId !== this.look.id || this.ambient) return;
    const k = e.pointerType === 'touch' ? 0.0052 : 0.0036;
    const [dx, dy] = inView(e.clientX - this.look.x, e.clientY - this.look.y);
    this.targetYaw += dx * k;
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * k, PITCH_DOWN, PITCH_UP);
    this.look.x = e.clientX;
    this.look.y = e.clientY;
  };

  private onUp = (e: PointerEvent): void => {
    if (this.look?.id === e.pointerId) this.look = null;
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.ambient) return;
    e.preventDefault();
    // Rolling the wheel away from you pushes you forward
    this.scrollPush = THREE.MathUtils.clamp(this.scrollPush - Math.sign(e.deltaY) * 0.45, -0.5, 1.2);
  };

  private onKey = (e: KeyboardEvent): void => {
    const el = e.target as HTMLElement | null;
    if (el?.closest('textarea, input, [role="dialog"]')) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.fov = this.baseFov = w < h ? 76 : w > h * 1.9 ? 58 : 66;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h);
    this.settle = Math.max(this.settle, 0.6);
  };

  private handleStep = (x: number, z: number, yaw: number, side: number, strength: number): void => {
    const w = this.world;
    if (!w || this.ambient) return;
    w.onStep(x, z, yaw, side, strength);
    this.sound.footstep(w.surfaceAt(x, z), side, strength);
  };

  // ------------------------------------------------------------ frame

  private adapt(dt: number): void {
    // Long gaps are loading or a hidden page, not slow drawing
    if (this.settle > 0 || !this.pageShown || dt > 0.25) { this.settle -= dt; return; }
    this.frameMs += (dt * 1000 - this.frameMs) * 0.06;
    this.slow = this.frameMs > 27 ? this.slow + dt : 0;
    this.fast = this.frameMs < 17.6 ? this.fast + dt : 0;
    let next = this.ratio;
    if (this.slow > 0.9 && handheld && this.thin > 0.5) {
      // On a phone the plants cost more than the pixels: thin them before the view turns soft
      this.thin *= 0.8;
      this.slow = 0;
      this.settle = 0.5;
      this.thinPlants();
    } else if (this.slow > 0.9) next = Math.max(handheld ? 0.7 : 0.55, this.ratio * 0.86);
    else if (this.fast > 6) next = Math.min(this.maxRatio, this.ratio * 1.1);
    if (Math.abs(next - this.ratio) > 0.01) {
      this.ratio = next;
      this.slow = this.fast = 0;
      this.settle = 0.8;
      this.renderer.setPixelRatio(next);
    }
  }

  private thinPlants(): void {
    this.world?.root.traverse((m) => {
      const g = (m as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
      if (g?.userData.full) g.instanceCount = Math.round(g.userData.full * this.thin);
    });
  }

  /** From setting the bottle down until it is out of sight. */
  private get letting(): boolean {
    return !!this.rite && this.rite.phase !== 'roll' && this.rite.phase !== 'hold';
  }

  private move(dt: number, w: WorldInstance): void {
    const k = this.keys;
    let push = this.walk.forward + this.scrollPush;
    if (k.has('KeyW') || k.has('ArrowUp')) push += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) push -= 0.6;
    let turn = this.walk.turn;
    if (k.has('ArrowLeft') || k.has('KeyA') || k.has('KeyQ')) turn -= 1;
    if (k.has('ArrowRight') || k.has('KeyD') || k.has('KeyE')) turn += 1;
    this.scrollPush *= Math.exp(-dt * 1.5);
    if (Math.abs(this.scrollPush) < 0.06) this.scrollPush = 0;
    this.targetYaw -= THREE.MathUtils.clamp(turn, -1, 1) * dt * 1.15;
    push = this.letting ? 0 : THREE.MathUtils.clamp(push, -0.6, 1);

    if (Math.abs(push) > 0.08) {
      this.glide = null;
      if (this.posture !== 'stand') {
        this.changePosture('stand');
        this.targetPitch = -0.05;
      }
    }
    // Get up first, then walk
    const up = this.body ? THREE.MathUtils.smoothstep(this.body.eyeHeight, 1.25, 1.55) : 1;
    const wade = this.waterNow(w);
    const drag = this.swimming ? 0.62 : 1 - 0.45 * THREE.MathUtils.smoothstep(wade.depth, 0.2, 1.2);
    const want = push * WALK_SPEED * drag * (this.settings.reducedMotion ? 0.75 : 1) * up;
    this.velocity += (want - this.velocity) * (1 - Math.exp(-dt * 3.6));
    if (Math.abs(this.velocity) < 0.01) this.velocity = 0;

    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / g.dur);
      const s = g.t * g.t * (3 - 2 * g.t);
      const px = this.pos.x, pz = this.pos.z;
      this.pos.lerpVectors(g.from, g.to, s);
      this.velocity = Math.min(2.2, Math.hypot(this.pos.x - px, this.pos.z - pz) / dt);
      if (g.t >= 1) { this.glide = null; this.velocity = 0; this.setAtRest(true); }
    } else if (this.velocity !== 0) {
      const level = this.sub ? Math.cos(this.pitch) : 1;
      this.pos.x -= Math.sin(this.yaw) * this.velocity * dt * level;
      this.pos.z -= Math.cos(this.yaw) * this.velocity * dt * level;
      for (const [ox, oz, r] of w.obstacles) {
        const dx = wrapd(this.pos.x - ox, w.period.x), dz = wrapd(this.pos.z - oz, w.period.z), d = Math.hypot(dx, dz), m = r + 0.22;
        if (d < m && d > 0.001) { this.pos.x += (dx / d) * (m - d); this.pos.z += (dz / d) * (m - d); }
      }
      { const r = this.nearestCopy(w.restingPos, w); this.setAtRest(Math.hypot(this.pos.x - r.x, this.pos.z - r.z) < 2.2); }
    }
    if (!this.moveInWater(dt, w, Math.abs(push) > 0.08)) {
      const gy = w.groundHeightAt(this.pos.x, this.pos.z);
      this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * 12));
    }
  }

  private waterNow(w: WorldInstance) {
    const ground = w.groundHeightAt(this.pos.x, this.pos.z);
    const s = w.water?.at(this.pos.x, this.pos.z) ?? null;
    return { s, ground, depth: s ? Math.max(0, s.still - ground) : 0 };
  }

  /** Floating, swimming and diving. Returns false when the feet carry you. */
  private moveInWater(dt: number, w: WorldInstance, pushing: boolean): boolean {
    const { s, ground, depth } = this.waterNow(w);
    if (!s) return false;
    const was = this.swimming;
    this.swimming = depth > (was ? 1.14 : 1.34);
    const lying = this.posture === 'lie' && depth > 0.34;
    const eye = this.body?.eyeHeight ?? 1.63;
    const calm = this.settings.reducedMotion ? 0.55 : 1;
    this.sound.setRush(s.rush);
    this.afloat = lying || this.swimming;
    if (!this.afloat) {
      this.sub = false;
      this.sink = null;
      this.setWaterState(depth > 0.34 ? 'shallow' : 'dry');
      return false;
    }
    if (!this.glide) {
      // The current has you
      const hold = lying ? 1 : this.sub ? 0.45 : 0.6;
      this.pos.x += s.fx * dt * calm * hold;
      this.pos.z += s.fz * dt * calm * hold;
    }
    if (lying) {
      this.sub = false;
      this.sink = null;
      this.pos.y += (s.y - 0.13 - this.pos.y) * (1 - Math.exp(-dt * 3.5));
      this.eyeY = this.pos.y + eye;
      this.setWaterState(this.swimming ? 'swim' : 'shallow');
      return true;
    }
    if (!was) this.eyeY = this.pos.y + eye;
    const top = s.y + 0.14;
    if (pushing && this.velocity > 0) {
      if (this.pitch < -0.38) this.sub = true;
      if (this.sub) { this.sink = null; this.eyeY += Math.sin(this.pitch) * this.velocity * dt; }
    }
    if (this.sub) {
      if (this.sink !== null) this.eyeY += THREE.MathUtils.clamp((this.sink - this.eyeY) * 1.4, -0.55, 0.6) * dt;
      if (this.eyeY > top - 0.06 && (this.sink === Infinity || (this.sink === null && this.pitch > -0.3))) { this.sub = false; this.sink = null; }
    } else {
      this.eyeY += (top - this.eyeY) * (1 - Math.exp(-dt * 4.5));
    }
    this.eyeY = Math.max(ground + 0.5, Math.min(this.eyeY, this.sub ? top : Math.max(top, this.eyeY)));
    this.pos.y = this.eyeY - eye;
    this.setWaterState(this.sub ? 'under' : 'swim');
    return true;
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now() / 1000;
    const raw = Math.max(0.001, now - this.lastTime);
    this.lastTime = now;
    const dt = Math.min(0.05, raw);
    this.clock += dt;
    const w = this.world;
    // Drawing while the place is still being prepared would only hold it up
    if (!w || this.preparing || (handheld && this.ambient)) return;
    this.adapt(raw);
    const s = this.settings;

    if (this.ambient) {
      const a = s.reducedMotion ? 0 : 1;
      this.camera.position.set(w.restingPos.x + Math.cos(this.clock * 0.13) * 0.3 * a, w.restingPos.y + 1.5, w.restingPos.z + 1.6);
      this.camera.rotation.set(0.03, w.restingYaw + Math.sin(this.clock * 0.09) * 0.2 * a, 0, 'YXZ');
      if (this.body) this.body.group.visible = false;
    } else {
      this.move(dt, w);
      const lk = 1 - Math.exp(-dt * (s.reducedMotion ? 16 : 11));
      this.yaw += (this.targetYaw - this.yaw) * lk;
      this.pitch += (this.targetPitch - this.pitch) * lk;
      // A seated or lying body does not spin with the head
      if (this.posture !== 'stand' && this.body) {
        const lim = this.posture === 'lie' ? 1.5 : 1.9;
        const off = wrap(this.targetYaw - this.body.bodyYaw);
        if (Math.abs(off) > lim) this.targetYaw = this.targetYaw - off + Math.sign(off) * lim;
      }
      this.body?.update(dt, {
        pos: this.pos,
        lookYaw: this.yaw,
        velocity: this.afloat ? 0 : this.velocity,
        afloat: this.afloat,
        posture: this.posture,
        ambient: false,
        calm: s.reducedMotion,
        heightAt: this.afloat ? () => this.pos.y : w.groundHeightAt,
      });
      const eye = this.body?.eyeHeight ?? 1.63;
      const breath = s.reducedMotion ? 0 : Math.sin(this.clock * 1.35) * 0.003;
      const sway = this.body?.sway ?? 0;
      // The neck bends: looking down carries the eyes forward over the chest
      const lean = Math.max(0, -this.pitch) * 0.035 * THREE.MathUtils.smoothstep(eye, 0.5, 1.5);
      this.camera.position.set(
        this.pos.x + Math.cos(this.yaw) * sway - Math.sin(this.yaw) * lean,
        this.pos.y + eye + (this.body?.bob ?? 0) + breath,
        this.pos.z - Math.sin(this.yaw) * sway - Math.cos(this.yaw) * lean
      );
      const roll = s.reducedMotion ? 0 : -sway * 0.35;
      if (this.rite && this.letting) {
        _m.lookAt(this.camera.position, this.rite.focus, _up);
        this.camera.quaternion.slerp(_q.setFromRotationMatrix(_m), Math.min(1, dt * 2.6));
        const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.targetYaw = this.yaw = this.yaw + wrap(e.y - this.yaw);
        this.targetPitch = this.pitch = e.x;
      } else {
        this.camera.rotation.set(this.pitch, this.yaw, roll, 'YXZ');
      }
    }

    this.camera.updateMatrixWorld();
    if (w.water) this.updateWater(dt, w);
    else if (this.arms) this.arms.group.visible = false;
    w.update({ time: this.clock, dt, settings: s, me: this.ambient ? w.restingPos : this.pos, camera: this.camera, body: this.ambient ? null : this.body });
    this.sound.breathe(dt, this.ambient || !w.water ? 'off' : this.under ? 'under' : this.swimming || (this.afloat && this.posture === 'lie') ? 'surface' : 'off', THREE.MathUtils.clamp(Math.abs(this.velocity) / 0.8, 0, 1));
    if (w.passing?.() && !this.ambient) this.sound.playDistantPlane();
    const rf = this.rite && !this.ambient ? this.riteFrame() : null;
    if (this.rite && rf) {
      const r = this.rite;
      r.update(dt, rf);
      if (this.body) this.body.crouch = r.crouch;
      const fov = THREE.MathUtils.lerp(this.baseFov, 27, r.far);
      if (Math.abs(fov - this.camera.fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      const near = r.phase === 'hold' && w.rite.ready(this.pos);
      if (near !== this.nearWater) { this.nearWater = near; this.cb.onNearWater(near); }
      if (r.afloat && w.rite.kind === 'boat') this.sound.footstep('water', 0, 0.3);
      if (r.phase === 'done') { this.endRite(); this.targetPitch = -0.04; this.cb.onReleaseComplete(); }
    }
    if (w.sun) {
      const c = this.ambient ? w.restingPos : this.pos;
      w.sun.position.copy(c).addScaledVector(w.sunDir, 20);
      w.sun.target.position.copy(c);
    }

    const cp = this.camera.position;
    _fwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const upv = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const [lx, lz] = w.listenAt(cp.x, cp.z);
    this.sound.updateListener(lx, cp.y, lz, _fwd.x, _fwd.y, _fwd.z, upv.x, upv.y, upv.z);
    const out = w.exposedToRain?.(cp.x, cp.z) ?? false;
    this.sound.setSheltered(w.id === 'rainy-night' && !out);
    if (w.wavePhaseAt) this.sound.syncWave(w.wavePhaseAt(cp.x), cp.z - SHORE_Z);

    // Modest graphics chips redraw shadows every other frame
    if (this.ctx.quality < 0.5) {
      this.renderer.shadowMap.autoUpdate = false;
      this.odd = !this.odd;
      if (this.odd) this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);

    this.drips = Math.max(0, this.drips - dt);
    if (w.water && !this.ambient && !this.under) {
      // Water running off your face after coming up
      this.eyes.render(this.renderer, dt, { exposed: this.drips > 0 && !s.reducedVisualEffects ? 1 : 0, blink: false, calm: s.reducedMotion });
    }
    if (w.exposedToRain && !this.ambient) {
      this.eyes.render(this.renderer, dt, {
        exposed: out && !s.reducedVisualEffects ? THREE.MathUtils.clamp(0.62 + this.pitch * 0.5, 0.35, 1) : 0,
        blink: s.rainBlinkingEnabled && out,
        calm: s.reducedMotion,
      });
    }
  };

  private updateWater(dt: number, w: WorldInstance): void {
    const wt = w.water!;
    if (!this.deep || this.deep.group.parent !== w.root) {
      this.deep?.dispose();
      this.deep = new Deep(wt.look);
      w.root.add(this.deep.group);
    }
    this.readyArms();
    const c = this.camera.position;
    const s = wt.at(c.x, c.z);
    this.setUnder(!this.ambient && c.y < s.y - (this.under ? -0.01 : 0.02));
    this.deep.update(dt, this.clock, c, s.y, this.under, this.settings.reducedVisualEffects);
    this.arms?.update(dt, this.camera, !this.ambient && this.swimming && this.posture === 'stand' && !this.rite, THREE.MathUtils.clamp(Math.abs(this.velocity) / 0.8, 0, 1), this.clock, this.settings.reducedMotion);
    if (this.afloat && this.body) this.body.wetness = 1;
  }

  /** Small read-only snapshot used by automated checks. */
  public inspect() {
    return {
      world: this.worldId,
      pos: this.pos.toArray(),
      yaw: this.yaw,
      pitch: this.pitch,
      velocity: this.velocity,
      posture: this.posture,
      eye: this.body?.eyeHeight,
      feet: this.body?.feet.map((f) => ({ p: f.pos.toArray(), swing: f.swing })),
      water: this.waterState,
      ratio: this.ratio,
      thin: this.thin,
      calls: this.renderer.info.render.calls,
      frameMs: this.frameMs,
      triangles: this.renderer.info.render.triangles,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    dom.removeEventListener('webglcontextlost', this.onLost);
    dom.removeEventListener('webglcontextrestored', this.onRestored);
    this.clearRelease();
    this.world?.dispose();
    this.world = null;
    this.arms?.dispose();
    this.deep?.dispose();
    this.body?.dispose();
    this.bodyScope.dispose();
    this.eyes.dispose();
    this.sound.dispose();
    this.renderer.dispose();
  }
}
