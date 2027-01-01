import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AssetScope } from '../real/assets';
import { createPhotoSky, SKY_ONLY_V0 } from '../real/sky';
import { createGroundGrid, createGroundMaterial } from '../real/ground';
import { createMeadow } from '../real/grass';
import { scatter } from '../real/props';
import { dissolve, Endless, followGround, wrapd } from '../real/endless';
import { createSoftGlowTexture } from '../textures';
import { WorldContext, WorldInstance } from './types';

const sm = THREE.MathUtils.smoothstep;

/** Rolling hills that repeat every P metres both ways, crest after crest. */
const P = 96;
const K = (Math.PI * 2) / P;

function heightAt(x: number, z: number): number {
  const crest = Math.exp(-(wrapd(z + 13, P) ** 2) / 420) * 5.4;
  const roll = Math.sin(x * K + 0.6) * 0.5 + Math.cos(z * K) * 0.34 + Math.sin(x * 5 * K + z * 4 * K) * 0.07;
  return crest + roll;
}

export async function buildStarryHillWorld(ctx: WorldContext): Promise<WorldInstance> {
  const scope = new AssetScope(ctx.maxAnisotropy);
  const [skyTex, env, turf, tufts, rocks, lantern, bench] = await Promise.all([
    scope.texture('night-sky', { srgb: true, mips: false }),
    scope.environment('night'),
    scope.pbr('leafy_grass'),
    scope.model('grass_medium_01'),
    scope.model('rock_moss_set_01'),
    scope.model('wooden_lantern_01'),
    scope.model('painted_wooden_bench'),
  ]);
  const root = new THREE.Group();
  const sky = createPhotoSky(skyTex, SKY_ONLY_V0, 0.0003, { turn: 1.66 });
  root.add(sky.mesh);

  const moonDir = new THREE.Vector3(-0.45, 0.72, 0.35).normalize();
  const moon = new THREE.DirectionalLight(0x9fb9e6, 1.0);
  root.add(moon);

  const ground = new THREE.Mesh(
    createGroundGrid(heightAt, { near: 32, far: 420, segments: 130, centreZ: 0 }),
    createGroundMaterial(turf, 2.1, {
      uniforms: {}, head: '',
      // Seen from here the land always falls away to the valley where the city lies
      vertex: 'vec2 o = wp.xz - cameraPosition.xz; float fall = pow(max(0.0, length(o) - 30.0), 1.25) * mix(0.10, 0.34, smoothstep(-0.3, 0.5, -o.y / max(length(o), 1.0))); transformed.y = max(transformed.y - fall, -30.0);',
      color: `diffuseColor.rgb *= vec3(0.58, 0.54, 0.50);
        float away = length(vW.xz - cameraPosition.xz) + (vnoise(vW.xz * 0.9) - 0.5) * 4.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.040, 0.050, 0.026) * (0.6 + 0.8 * vnoise(vW.xz * vec2(8.0, 4.0))), 0.9 * smoothstep(8.0, 15.0, away));` })
  );
  ground.receiveShadow = true;
  root.add(ground);

  const lanternAt = new THREE.Vector3(1.55, 0, -14.6);
  lanternAt.y = heightAt(lanternAt.x, lanternAt.z);

  const fog = new THREE.Color(0x0e1119);
  const land = new Endless(P, P);
  const regrid = followGround(ground, heightAt);
  const meadow = createMeadow({
    count: 0,
    radius: 8.5 + 3 * ctx.quality,
    heightAt,
    densityAt: (x, zz) => {
      const z = wrapd(zz + 13, P) - 13;
      return 1 - 0.75 * (1 - sm(Math.abs(wrapd(x - Math.sin(z * 4 * K) * 0.9, P)), 0.28, 0.75)) * sm(z, -11.5, -9.5) * (1 - sm(z, 26, 34));
    },
    centre: new THREE.Vector2(0, -8),
    extent: P,
    blade: [0.09, 0.33],
    width: 0.0034,
    root: new THREE.Color(0x343624),
    tip: new THREE.Color(0x6d6c4a),
    dry: new THREE.Color(0x77704e),
    sunDir: moonDir,
    sun: new THREE.Color(0x9fb9e6).multiplyScalar(0.8),
    ambient: new THREE.Color(0x55698f).multiplyScalar(1.9),
    fog,
    fogDensity: 0.011,
  }, ctx.quality, ctx.density);
  const grass = meadow.layers[0];
  root.add(...meadow.meshes);

  const wind = grass.uniforms.uTime;
  const plants = [
    ...scatter(tufts, 1150, () => {
      const x = (Math.random() - 0.5) * P;
      const z = -61 + Math.random() * P;
      if (Math.abs(x) < 1.6 && z > -17) return null;
      return { x, y: heightAt(x, z) - 0.02, z, s: 1.3 + Math.random() * 1.5 };
    }, 0x9fb08c, { wind, sway: 0.14, gain: 1.5, glow: 0.012 }),
    ...scatter(rocks, 84, () => {
      const x = (Math.random() - 0.5) * P;
      const z = -61 + Math.random() * P;
      if (Math.hypot(x, z + 15.2) < 4) return null;
      if (Math.abs(x) < 2.6) return null;
      return { x, y: heightAt(x, z) - 0.10, z, s: 0.28 + Math.random() * 0.45, tilt: 0.4 };
    }, 0xffffff),
  ];
  plants.forEach((m) => dissolve(m.material, 22, 29));
  root.add(...land.scatter(plants, 29));

  const place = (src: THREE.Mesh[], x: number, z: number, scale: number, yaw: number) => {
    const g = new THREE.Group();
    src.forEach((m) => {
      const c = new THREE.Mesh(m.geometry, m.material);
      c.applyMatrix4(m.matrixWorld);
      c.castShadow = c.receiveShadow = true;
      g.add(c);
    });
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yaw;
    g.scale.setScalar(scale);
    src.forEach((m) => dissolve(m.material, 22, 29));
    root.add(land.thing(g, 29));
    return g;
  };
  place(lantern, lanternAt.x, lanternAt.z, 1.15, 0.5);
  place(bench, -4.2, -16.4, 1.0, Math.PI + 0.2);

  const glow = scope.own(createSoftGlowTexture('rgba(255,222,170,1)', 'rgba(255,170,90,0.28)', 'rgba(255,150,70,0)'));
  const flame = new THREE.PointLight(0xffa95a, 2.4, 9, 1.9);
  flame.position.copy(lanternAt).add(new THREE.Vector3(0, 0.24, 0));
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.position.copy(flame.position);
  core.scale.setScalar(0.42);
  root.add(land.thing(flame), land.thing(core));

  // The city far below: thousands of street lights laid out along roads, shimmering in the warm air
  const n = Math.round(4200 + 3800 * ctx.quality);
  const cp = new Float32Array(n * 3);
  const cc = new Float32Array(n * 4);
  const warm = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = (Math.random() - 0.5) * 2.1 + (Math.random() - 0.5) * 0.5;
    const d = 300 + Math.pow(Math.random(), 0.9) * 620;
    let x = Math.sin(a) * d;
    let z = -Math.cos(a) * d;
    if (Math.random() < 0.72) {
      const g = 38;
      if (Math.random() < 0.5) x = Math.round(x / g) * g + (Math.random() - 0.5) * 1.6;
      else z = Math.round(z / g) * g + (Math.random() - 0.5) * 1.6;
    }
    const centre = Math.exp(-(a * a) / 0.18);
    cp.set([x, -29.5 + Math.random() * 2 + (Math.random() < 0.13 * centre ? Math.random() * 11 : 0), z], i * 3);
    const r = Math.random();
    warm.set(r < 0.66 ? 0xffb066 : r < 0.88 ? 0xffe2b8 : r < 0.96 ? 0xcfe2ff : 0xff6a50);
    cc.set([warm.r, warm.g, warm.b, 0.25 + Math.pow(Math.random(), 3) * (0.5 + centre)], i * 4);
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
  cg.setAttribute('tone', new THREE.BufferAttribute(cc, 4));
  const cityMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCalm: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 tone; uniform float uTime, uCalm; varying vec4 vC;
      void main(){
        // The city stays on the horizon however far you walk
        vec4 mv = viewMatrix * vec4(position + vec3(cameraPosition.x, 0.0, cameraPosition.z), 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        float tw = 1.0 - uCalm * 0.30 * (0.5 + 0.5 * sin(uTime * (1.3 + fract(position.x * 0.37) * 2.6) + position.z));
        vC = vec4(tone.rgb, 0.95 * tone.a * tw * exp(-d * 0.0012));
        gl_PointSize = clamp(900.0 * (0.9 + tone.a * 1.8) / d, 1.0, 2.6);
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vC;
      void main(){
        float r = length(gl_PointCoord * 2.0 - 1.0);
        gl_FragColor = vec4(vC.rgb * vC.a * (exp(-r * r * 5.0) + 0.6 * smoothstep(0.45, 0.1, r)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const city = new THREE.Points(cg, cityMat);
  city.frustumCulled = false;
  root.add(city);

  const plane = new THREE.Group();
  const lamp = (c: number, x: number, s: number) => {
    const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    q.position.x = x;
    q.scale.setScalar(s);
    plane.add(q);
    return q;
  };
  // An airliner, nose along +X: barely more than a shape against the stars
  const hullMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, fog: false });
  const cabinMat = new THREE.MeshBasicMaterial({ color: 0xffdf9e, transparent: true, fog: false, depthTest: false });
  const hull = new THREE.Mesh(airliner(), hullMat);
  const cabin = new THREE.Mesh(cabinLights(), cabinMat);
  plane.add(hull, cabin);
  const green = lamp(0x4dffa0, -2.2, 3.4), red = lamp(0xff4a3c, -2.2, 3.4);
  green.position.set(-2.4, 0.1, 7.0);
  red.position.set(-2.4, 0.1, -7.0);
  const strobes = [lamp(0xffffff, 0, 4.2), lamp(0xffffff, 0, 4.2), lamp(0xffffff, 0, 3)];
  strobes[0].position.set(-2.7, 0.15, 7.2);
  strobes[1].position.set(-2.7, 0.15, -7.2);
  strobes[2].position.set(-7.4, 0.5, 0);
  const beacon = lamp(0xff5040, 0, 3);
  beacon.position.set(0.5, 1.0, 0);
  hull.renderOrder = -1;
  plane.scale.setScalar(1.9);
  root.add(plane);
  let flight = -7;
  let heard = false;

  const restY = heightAt(0, -15.2);
  const resting = new THREE.Vector3(0, restY, -15.2);
  const spot = resting.clone();
  return {
    id: 'starry-hill',
    root,
    fog: new THREE.FogExp2(fog, 0.0085),
    environment: env,
    environmentIntensity: 0.5,
    exposure: 1.0,
    sun: moon,
    sunDir: moonDir,
    spawnPos: new THREE.Vector3(0.4, heightAt(0.4, 1), 1),
    spawnYaw: 0,
    restingPos: resting,
    restingYaw: 0,
    liePitch: 0.95,
    period: { x: P, z: P },
    listenAt: () => [0, -8],
    obstacles: [[lanternAt.x, lanternAt.z, 0.32], [-4.2, -16.4, 0.75]],
    groundHeightAt: heightAt,
    surfaceAt: () => 'grass',
    rite: { kind: 'wind', spot, yaw: 0, ready: (p) => Math.abs(wrapd(p.z + 15.5, P)) < 6, wind: new THREE.Vector3(0.16, 0, -1).normalize(), lit: 0.13 },
    passing: () => { const now = heard; heard = false; return now; },
    onStep: () => {},
    update: ({ time, dt, settings, me, body }) => {
      const calm = settings.reducedVisualEffects;
      const t = settings.reducedMotion ? time * 0.35 : time;
      followGrass(grass.uniforms, t, me, body);
      land.update(me.x, me.z);
      land.near(resting, me.x, me.z);
      // The crest runs on left and right: let go wherever you reached it
      spot.set(me.x, 0, resting.z);
      regrid(me.x, me.z);
      sky.material.uniforms.uTime.value = time;
      sky.material.uniforms.uTwinkle.value = calm ? 0 : 0.35;
      cityMat.uniforms.uTime.value = time;
      cityMat.uniforms.uCalm.value = calm ? 0 : 1;
      const f = calm ? 1 : 1 + Math.sin(time * 7.1) * 0.05 + Math.sin(time * 12.7 + 1) * 0.04 + Math.sin(time * 2.3) * 0.06;
      flame.intensity = 2.4 * f;
      core.material.opacity = 0.8 * f * (1 - sm(Math.hypot(core.position.x - me.x, core.position.z - me.z), 26, 42));
      // One plane, then a stretch of empty sky
      const was = flight;
      flight += dt;
      if (was < 0 && flight >= 0) heard = true;
      const FLY = 60, along = flight / FLY;
      plane.visible = along > 0 && along < 1;
      if (along > 1.55) flight = -1;
      if (plane.visible) {
        const fade = sm(along, 0, 0.1) * (1 - sm(along, 0.88, 1));
        plane.position.set(me.x - 215 + along * 430, 84 + along * 26, me.z - 205);
        plane.rotation.set(-0.05, 0.06, 0.06);
        hullMat.opacity = fade;
        cabinMat.opacity = 0.75 * fade;
        green.material.opacity = red.material.opacity = fade;
        const blink = (at: number, sharp: number) => Math.pow(Math.max(0, Math.sin(time * 2.7 + at)), sharp);
        for (const l of strobes) l.material.opacity = (calm ? 0.25 : 0.15 + 0.85 * blink(0, 22)) * fade;
        beacon.material.opacity = (calm ? 0.3 : 0.1 + 0.65 * blink(2.2, 12)) * fade;
      }
    },
    dispose: () => disposeWorld(root, scope),
  };
}

/** Fuselage, swept wings, engines and tail, 15 units long, lit from above by the moon. */
function airliner(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.LatheGeometry([[0, 7.6], [0.28, 7.35], [0.55, 6.8], [0.74, 5.9], [0.78, 4.8], [0.78, -3.6], [0.62, -5.4], [0.3, -7], [0.08, -7.6], [0, -7.6]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 14);
  body.rotateZ(-Math.PI / 2);
  parts.push(body.toNonIndexed());
  // A flat swept panel from root to tip, given as [x front, x back, y, z]
  const panel = (a: number[], b: number[], thick: number) => {
    const p: number[] = [];
    const up = Math.abs(a[3] - b[3]) < 0.01;
    const v = (q: number[], back: boolean, s: number) => [back ? q[1] : q[0], q[2] + (up ? 0 : s), q[3] + (up ? s : 0)];
    for (const s of [thick, -thick]) {
      const A = v(a, false, s), B = v(a, true, s), C = v(b, true, s * 0.4), D = v(b, false, s * 0.4);
      // Each face looks outward, so the underside stays dark against the sky
      const e1 = B.map((q, i) => q - A[i]), e2 = C.map((q, i) => q - A[i]);
      const out = up ? e1[0] * e2[1] - e1[1] * e2[0] : e1[2] * e2[0] - e1[0] * e2[2];
      if (out * s > 0) p.push(...A, ...B, ...C, ...A, ...C, ...D);
      else p.push(...A, ...C, ...B, ...A, ...D, ...C);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
    g.computeVertexNormals();
    parts.push(g);
  };
  for (const s of [1, -1]) {
    panel([1.9, -1.3, -0.3, 0.6 * s], [-2.1, -2.9, 0.15, 7.1 * s], 0.12);
    panel([-5.5, -7, 0.25, 0.3 * s], [-7, -7.7, 0.4, 2.7 * s], 0.06);
    const e = new THREE.CylinderGeometry(0.36, 0.28, 1.7, 10);
    e.rotateZ(-Math.PI / 2);
    e.translate(0.9, -0.72, 2.5 * s);
    parts.push(e.toNonIndexed());
  }
  panel([-4.9, -6.9, 0.5, 0], [-7.1, -8.0, 3.2, 0], 0.07);
  const g = mergeGeometries(parts)!;
  const n = g.attributes.normal, c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = 0.5 + 0.5 * n.getY(i), l = 0.018 + 0.075 * k * k;
    c.set([l * 0.78, l * 0.9, l * 1.2], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function cabinLights(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Only the side that faces the hill
  for (let i = 0; i < 26; i++) {
    if ((i * 7) % 5 === 0) continue; // a few blinds are down
    const q = new THREE.PlaneGeometry(0.2, 0.24);
    q.translate(5.2 - i * 0.36, 0.1, 0.79);
    parts.push(q);
  }
  return mergeGeometries(parts)!;
}

/** Keep the grass around the visitor and pressed down where they touch it. */
export function followGrass(
  u: Record<string, THREE.IUniform>,
  t: number,
  me: THREE.Vector3,
  body: import('../real/body').FirstPersonBody | null
): void {
  u.uTime.value = t;
  u.uMe.value.copy(me);
  if (!body) return;
  body.feet.forEach((f, i) => {
    const on = f.swing < 0 ? 1 : Math.max(0, Math.abs(f.swing - 0.5) * 2 - 0.4);
    u.uFeet.value[i].set(f.pos.x - Math.sin(f.yaw) * 0.05, 0, f.pos.z - Math.cos(f.yaw) * 0.05, on);
  });
  u.uLieA.value.set(me.x, 0, me.z, body.lieAmount);
  u.uLieB.value.set(me.x - Math.sin(body.bodyYaw) * 1.25, 0, me.z - Math.cos(body.bodyYaw) * 1.25);
}

export function disposeWorld(root: THREE.Object3D, scope: AssetScope): void {
  scope.dispose();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((q) => q.dispose());
  });
}
