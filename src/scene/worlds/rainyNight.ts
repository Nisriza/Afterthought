import * as THREE from 'three';
import { AssetScope } from '../real/assets';
import { createPhotoSky, SKY_GLSL } from '../real/sky';
import { createGroundGrid, createGroundMaterial } from '../real/ground';
import { createRain, DryBox, StepSplash } from '../real/rain';
import { createSoftGlowTexture, createWoodTexture } from '../textures';
import { Stream } from '../real/stream';
import { dissolve, Endless, followGround, wrapd } from '../real/endless';
import { disposeWorld } from './starryHill';
import { WorldContext, WorldInstance } from './types';

/** The street pattern repeats every P metres; the gutters and lamp rows every half of that. */
const P = 50.4;
const K = (Math.PI * 2) / P;
const SHELTER = new THREE.Vector3(0.9, 0, -15);
const HALF = new THREE.Vector2(2.3, 1.7);
const DECK = 0.14;

/** Rainwater runs down the left side of the street. */
const gutterX = (z: number) => -4.75 + Math.sin(z * 2 * K) * 0.16;
/** The gutter nearest to x. */
const gutterAt = (x: number, z: number) => x - wrapd(x - gutterX(z), P / 2);
const GUTTER = 0.46;
const inGutter = (x: number, z: number) => Math.abs(x - gutterAt(x, z)) < GUTTER * 0.85;

const inShelter = (x: number, z: number) => Math.abs(wrapd(x - SHELTER.x, P)) < HALF.x && Math.abs(wrapd(z - SHELTER.z, P)) < HALF.y;
function heightAt(x: number, z: number): number {
  const dx = Math.abs(wrapd(x - SHELTER.x, P)) - HALF.x;
  const dz = Math.abs(wrapd(z - SHELTER.z, P)) - HALF.y;
  return DECK * (1 - THREE.MathUtils.smoothstep(Math.max(dx, dz), 0, 0.18));
}

// Puddles sit where this field is high. The same formula runs in the shader.
const puddle = (x: number, z: number) =>
  Math.sin(x * 7 * K + Math.sin(z * 3 * K) * 1.3) * 0.5 + Math.sin(z * 5 * K + 1.1 + Math.sin(x * 4 * K) * 1.1) * 0.5 - 1.4 * Math.exp(-(wrapd(x - 0.9, P) ** 2 + wrapd(z + 13.6, P) ** 2) / 30);

export async function buildRainyNightWorld(ctx: WorldContext): Promise<WorldInstance> {
  const scope = new AssetScope(ctx.maxAnisotropy);
  const [photo, mirror, env, stone, lamp] = await Promise.all([
    scope.texture('street-sky', { srgb: true, mips: false }),
    scope.texture('street-reflect', { srgb: true, mips: false }),
    scope.environment('street'),
    scope.pbr('cobblestone_floor_08'),
    scope.model('street_lamp_01'),
  ]);
  const root = new THREE.Group();
  const sky = createPhotoSky(photo, 0);
  root.add(sky.mesh);

  const key = new THREE.DirectionalLight(0x8fa6c8, 0.28);
  const keyDir = new THREE.Vector3(0.3, 0.9, 0.25).normalize();
  root.add(key);

  const lampSpots = [0, P / 2].flatMap((a) => [0, -P / 2].flatMap((b) => [[-3.3, -2.4], [3.9, -8.2], [-3.5, -14.5], [3.8, 4.5]].map(([x, z]) => [x + a, z + b] as [number, number])));
  // Four real lights serve the four nearest lamps, and fade before they change places
  const bulbs = lampSpots.slice(0, 4).map(([x, z]) => new THREE.Vector3(x, 3.52, z));
  const lampW = [1, 1, 1, 1];
  const land = new Endless(P, P);
  const warm = new THREE.Color(0xffb061);
  const time = { value: 0 };

  const ground = new THREE.Mesh(
    createGroundGrid(() => 0, { near: 22, far: 34, segments: 40, centreZ: 0 }),
    createGroundMaterial(
      stone,
      1.9,
      {
        uniforms: {
          uTime: time,
          uSkyTex: { value: mirror },
          uSkyV0: { value: 0 },
          uBulb: { value: bulbs },
          uBulbW: { value: lampW },
          uWarm: { value: warm.clone().multiplyScalar(1) },
          uRainOn: { value: 1 },
        },
        head: /* glsl */ `
          uniform float uTime, uRainOn; uniform vec3 uBulb[4]; uniform float uBulbW[4]; uniform vec3 uWarm;
          ${SKY_GLSL}
          float gPud = 0.0; vec3 gN;
          const float WP = ${P.toFixed(2)}; const float WK = 6.2831853 / WP;
          float puddle(vec2 p){
            vec2 o = p - vec2(0.9, -13.6); o -= WP * floor(o / WP + 0.5);
            return sin(p.x*7.0*WK + sin(p.y*3.0*WK)*1.3)*0.5 + sin(p.y*5.0*WK + 1.1 + sin(p.x*4.0*WK)*1.1)*0.5 - 1.4*exp(-dot(o, o)/30.0);
          }
          // rings spreading from every raindrop
          vec2 ripples(vec2 p, float scale, float off){
            vec2 g = p * scale; vec2 id = floor(g); vec2 sum = vec2(0.0);
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              vec2 c = id + vec2(i, j);
              float r = h21(c + off); float k = uTime * (0.9 + r * 0.6) + r * 13.0; float cy = floor(k), f = fract(k);
              vec2 o = vec2(h21(c + cy * 1.7 + off), h21(c.yx + cy * 2.3 + off));
              vec2 d = g - c - o; float l = length(d);
              float w = (l - f * 1.05) * 24.0;
              sum += d / max(l, 0.01) * sin(w) * exp(-w * w * 0.09) * (1.0 - f) * (1.0 - f);
            }
            return sum;
          }`,
        color: /* glsl */ `
          float stoneH = dot(diffuseColor.rgb, vec3(0.5));
          float pf = puddle(vW.xz) + (fbm(vW.xz * 2.2) - 0.5) * 0.5;
          gPud = smoothstep(0.16, 0.40, pf - stoneH * 0.35);
          gWet = mix(0.80, 1.0, gPud); gFlat = gPud * 0.97;
          diffuseColor.rgb *= mix(vec3(0.50, 0.50, 0.53), vec3(0.20, 0.21, 0.24), gPud);
          float far = length(vW.xz - cameraPosition.xz) + (fbm(vW.xz * 0.5) - 0.5) * 4.0;
          diffuseColor.a = 1.0 - smoothstep(17.0, 27.0, far);`,
        surface: /* glsl */ `
          float near = 1.0 - smoothstep(7.0, 16.0, length(vW - cameraPosition));
          vec2 rp = (ripples(vW.xz, 4.2, 0.0) + ripples(vW.xz + 3.3, 6.7, 17.0)) * near * uRainOn;
          wN = normalize(wN + vec3(rp.x, 0.0, rp.y) * mix(0.06, 0.26, gPud));
          roughnessFactor = mix(0.30, 0.05, gPud);
          gN = wN;`,
        final: /* glsl */ `
          // Mirror of the real street, and long streaks of lamp light
          vec3 V = normalize(cameraPosition - vW);
          vec3 R = reflect(-V, gN); R.y = abs(R.y) + 0.01;
          float fr = 0.03 + 0.97 * pow(1.0 - max(dot(V, gN), 0.0), 5.0);
          float amt = fr * mix(0.34, 1.0, gPud);
          vec3 m = skyAt(normalize(R));
          vec3 streak = vec3(0.0);
          for (int i = 0; i < 4; i++) {
            vec3 L = uBulb[i] - vW; float dl = length(L); L /= dl;
            float s = max(dot(normalize(V + L), gN), 0.0);
            streak += uWarm * uBulbW[i] * (pow(s, 900.0) * 3.2 * (0.25 + gPud) + pow(s, 70.0) * 0.20) / (1.0 + dl * dl * 0.03);
          }
          gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(m, 1.0)).rgb, amt * 0.9) + streak * (0.35 + 0.65 * fr) * 0.55;
          // rings catch the glow of the sky even straight below you
          gl_FragColor.rgb += max(0.0, rp.x * 0.5 + rp.y * 0.8) * mix(0.03, 0.20, gPud) * vec3(0.95, 0.85, 0.80);`,
      },
      { transparent: true, envMapIntensity: 0.6 }
    )
  );
  ground.receiveShadow = true;
  ground.renderOrder = -10;
  root.add(ground);

  const regrid = followGround(ground, null);

  const glows: Array<{ s: THREE.Sprite; o: number }> = [];
  const halo = scope.own(createSoftGlowTexture('rgba(255,214,150,1)', 'rgba(255,170,88,0.20)', 'rgba(255,150,70,0)'));
  lampSpots.forEach(([x, z]) => {
    const g = new THREE.Group();
    lamp.forEach((src) => {
      const m = src.material as THREE.MeshStandardMaterial;
      const c = new THREE.Mesh(src.geometry, m);
      c.applyMatrix4(src.matrixWorld);
      dissolve(m, 19, 25);
      if (m.name.includes('bulb') || m.name.includes('glass')) {
        m.emissive.set(0xffb869);
        m.emissiveIntensity = m.name.includes('bulb') ? 6 : 0.5;
      } else c.castShadow = true;
      g.add(c);
    });
    const box = new THREE.Box3().setFromObject(g);
    g.scale.setScalar(3.95 / (box.max.y - box.min.y));
    g.position.set(x, 0, z);
    root.add(land.thing(g, 25));
    // Two layers: the burning mantle, and the glow it throws into wet air
    [[0.55, 0.95], [3.0, 0.12]].forEach(([s, o]) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, opacity: o, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      sp.position.set(x, 3.52, z);
      sp.scale.setScalar(s);
      root.add(land.thing(sp));
      glows.push({ s: sp, o });
    });
  });
  const lights = bulbs.map((b) => {
    const l = new THREE.PointLight(0xffb061, 17, 17, 1.8);
    l.position.copy(b);
    root.add(l);
    return l;
  });

  // ---- a timber shelter, dry inside
  const timberTex = scope.own(createWoodTexture('#6e6558', '#3b342c', ctx.maxAnisotropy));
  timberTex.wrapS = timberTex.wrapT = THREE.RepeatWrapping;
  const wood = new THREE.MeshStandardMaterial({ map: timberTex, bumpMap: timberTex, color: 0xa3a6ab, bumpScale: 3, roughness: 0.66 });
  const wetWood = new THREE.MeshStandardMaterial({ map: timberTex, color: 0x6a6a70, roughness: 0.28 });
  const shelter = new THREE.Group();
  shelter.position.copy(SHELTER);
  const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.rotation.x = rx;
    b.castShadow = b.receiveShadow = true;
    shelter.add(b);
  };
  const boards = 22;
  for (let i = 0; i < boards; i++) {
    const w = (HALF.x * 2) / boards;
    box(wood, w - 0.007, 0.035, HALF.y * 2, -HALF.x + w * (i + 0.5), DECK - 0.018 - (i % 3) * 0.0012, 0);
  }
  box(wetWood, HALF.x * 2, DECK - 0.04, 0.05, 0, (DECK - 0.04) / 2, HALF.y - 0.02);
  for (const x of [-1, 1]) for (const z of [-1, 1]) box(wood, 0.13, 2.55, 0.13, x * (HALF.x - 0.1), 1.27 + DECK, z * (HALF.y - 0.1));
  for (const z of [-1, 1]) box(wood, HALF.x * 2 + 0.3, 0.15, 0.1, 0, 2.62, z * (HALF.y - 0.1));
  for (let i = 0; i < 8; i++) box(wood, 0.06, 0.11, HALF.y * 2 + 0.7, -HALF.x + 0.06 + (i * (HALF.x * 2 - 0.12)) / 7, 2.82, 0, 0.12);
  box(wetWood, HALF.x * 2 + 0.6, 0.045, HALF.y * 2 + 0.95, 0, 2.91, 0, 0.12);
  for (let i = 0; i < 9; i++) box(wood, HALF.x * 2 - 0.3, 0.105, 0.022, 0, 0.42 + DECK + i * 0.125, -HALF.y + 0.1);
  dissolve([wood, wetWood], 19, 25);
  root.add(land.thing(shelter, 27));
  const inside = new THREE.PointLight(0xffc690, 2.6, 7, 1.7);
  inside.position.set(SHELTER.x - 1.3, 2.25, SHELTER.z - 0.9);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffdca8 }));
  bulb.position.copy(inside.position);
  const bulbGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  bulbGlow.position.copy(inside.position);
  bulbGlow.scale.setScalar(0.8);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 6), new THREE.MeshStandardMaterial({ color: 0x15120f }));
  cord.position.copy(inside.position).add(new THREE.Vector3(0, 0.3, 0));
  glows.push({ s: bulbGlow, o: 0.6 });
  root.add(land.thing(inside), land.thing(bulb, 24), land.thing(bulbGlow), land.thing(cord, 24));

  const dry: DryBox = {
    min: new THREE.Vector2(SHELTER.x - HALF.x - 0.25, SHELTER.z - HALF.y - 0.4),
    max: new THREE.Vector2(SHELTER.x + HALF.x + 0.25, SHELTER.z + HALF.y + 0.4),
    roof: 2.9,
  };
  const rain = createRain(
    { dry, lamps: bulbs, lampW, lampColor: warm.clone().multiplyScalar(2.0), ambient: new THREE.Color(0x6f83a3).multiplyScalar(0.75) },
    Math.round(6500 + 5000 * ctx.quality)
  );
  root.add(rain.group);

  // A curtain of drips from the front edge of the roof
  const dn = 54;
  const drip = new THREE.BufferGeometry();
  const dp = new Float32Array(dn * 6);
  const ds = Array.from({ length: dn }, () => [Math.random(), Math.random(), 0.7 + Math.random() * 0.9]);
  drip.setAttribute('position', new THREE.BufferAttribute(dp, 3).setUsage(THREE.DynamicDrawUsage));
  const drips = new THREE.LineSegments(drip, new THREE.LineBasicMaterial({ color: 0xcfd6df, transparent: true, opacity: 0.42, depthWrite: false }));
  drips.frustumCulled = false;
  root.add(drips);

  const [waterN, foam] = await Promise.all([scope.texture('water-normal'), scope.texture('foam')]);
  const gutters = [0, P / 2].map((side) => new Stream({
    centre: (u) => [gutterX(-u) + side, -u], from: -P, to: P, fade: [17, 25], half: GUTTER, level: () => 0.016,
    bed: (x, z) => 0.016 - 0.085 * (1 - Math.pow((x - side - gutterX(z)) / GUTTER, 2)),
    speed: 1.0, ripple: 0.34, sky: mirror, skyV0: 0, skyGain: 1.5, normal: waterN, foam,
    deep: new THREE.Color(0x1a1d22), absorb: new THREE.Vector3(7, 7, 7), sunDir: keyDir, sun: new THREE.Color(0),
    lamps: bulbs, lampW, lampColor: warm.clone().multiplyScalar(2.2), rain: true,
  }));
  root.add(...gutters.map((g) => g.mesh));
  const ring = (x: number, z: number, s: number) => gutters.forEach((g) => g.ring(x, z, s));

  const splash = new StepSplash(new THREE.Color(0xa9a29a));
  root.add(splash.points);

  const wetAt = (x: number, z: number) => !inShelter(x, z) && (puddle(x, z) > 0.22 || inGutter(x, z));
  const resting = new THREE.Vector3(SHELTER.x, DECK, SHELTER.z - 0.75);
  const spot = new THREE.Vector3(-4.2, 0, 0.4);
  return {
    id: 'rainy-night',
    root,
    fog: new THREE.FogExp2(0x1b1c22, 0.017),
    environment: env,
    environmentIntensity: 0.30,
    exposure: 1.0,
    sun: key,
    sunDir: keyDir,
    spawnPos: new THREE.Vector3(0.2, 0, 1.5),
    spawnYaw: 0,
    restingPos: resting,
    restingYaw: Math.PI,
    liePitch: 0.62,
    period: { x: P, z: P },
    listenAt: (x, z) => [-4.75 + x - gutterAt(x, z), -2.5],
    obstacles: [...lampSpots.map(([x, z]) => [x, z, 0.35] as [number, number, number])],
    groundHeightAt: heightAt,
    surfaceAt: (x, z) => (inShelter(x, z) ? 'wood' : wetAt(x, z) ? 'puddle' : 'wet'),
    exposedToRain: (x, z) => !inShelter(x, z),
    seaTime: () => time.value,
    rite: {
      kind: 'boat',
      spot,
      yaw: 0.55,
      ready: (p) => Math.abs(p.x - gutterAt(p.x, p.z)) < 1.25,
      lit: 0.10,
      float: {
        put: (me) => new THREE.Vector3(gutterAt(me.x, me.z - 0.5), 0.006, me.z - 0.5),
        carry: (p, t, dt) => {
          p.z -= (0.62 + 0.20 * Math.sin(t * 0.9)) * dt;
          p.x += (gutterAt(p.x, p.z) + 0.13 * Math.sin(t * 0.8) - p.x) * (1 - Math.exp(-dt * 1.5));
          p.y = 0.006 + Math.sin(t * 5.1) * 0.003;
        },
        ring,
        reach: 17,
        glow: 0.34,
      },
    },
    onStep: (x, z, _yaw, _side, strength) => {
      if (inShelter(x, z)) return;
      if (inGutter(x, z)) ring(x, z, strength);
      splash.burst(x, 0.005, z, strength * (wetAt(x, z) ? 1 : 0.45));
    },
    update: ({ time: now, dt, settings, body, me, camera }) => {
      if (body && !inShelter(me.x, me.z)) body.wetness = Math.min(0.8, body.wetness + dt * (wetAt(me.x, me.z) ? 0.09 : 0.03));
      const t = settings.reducedMotion ? now * 0.55 : now;
      time.value = t;
      rain.uniforms.uTime.value = t;
      gutters.forEach((g) => g.update(t));
      land.update(me.x, me.z);
      land.near(resting, me.x, me.z);
      regrid(me.x, me.z);
      gutters.forEach((g, i) => {
        const gx = Math.round((me.x + 4.75 - (i * P) / 2) / P) * P, gz = Math.round(me.z / P) * P;
        g.shift(gx, gz, -gz);
      });
      spot.set(gutterAt(me.x, me.z - 0.8) + 0.55, 0, me.z - 0.8);
      dry.min.set(shelter.position.x - HALF.x - 0.25, shelter.position.z - HALF.y - 0.4);
      dry.max.set(shelter.position.x + HALF.x + 0.25, shelter.position.z + HALF.y + 0.4);
      // Lamps nearest to a point a little way ahead get the real light
      const ax = me.x - Math.sin(camera.rotation.y) * 4, az = me.z - Math.cos(camera.rotation.y) * 4;
      const order = lampSpots
        .map(([x, z]) => { const dx = wrapd(x - ax, P), dz = wrapd(z - az, P); return { x: ax + dx, z: az + dz, d: Math.hypot(dx, dz) }; })
        .sort((a, b) => a.d - b.d);
      const edge = order[4].d;
      bulbs.forEach((b, i) => {
        const o = order[i];
        b.set(o.x, 3.52, o.z);
        lampW[i] = 1 - THREE.MathUtils.smoothstep(o.d, edge - 2.5, edge);
        lights[i].position.copy(b);
        lights[i].intensity = 17 * lampW[i];
      });
      for (const g of glows) (g.s.material as THREE.SpriteMaterial).opacity = g.o * (1 - THREE.MathUtils.smoothstep(Math.hypot(g.s.position.x - me.x, g.s.position.z - me.z), 17, 24));
      rain.uniforms.uAmount.value = settings.reducedVisualEffects ? 0.45 : 1;
      rain.splash.visible = !settings.reducedVisualEffects;
      splash.update(dt);
      for (let i = 0; i < dn; i++) {
        const f = (t * ds[i][2] + ds[i][1]) % 1;
        const fall = Math.max(0, f - 0.35) / 0.65;
        const y = 2.66 - fall * fall * 2.66;
        const len = 0.02 + fall * 0.11;
        const x = shelter.position.x - HALF.x - 0.25 + ds[i][0] * (HALF.x * 2 + 0.5);
        const z = shelter.position.z + HALF.y + 0.46;
        dp.set([x, y, z, x, Math.max(0, y - len), z], i * 6);
      }
      drip.attributes.position.needsUpdate = true;
    },
    dispose: () => disposeWorld(root, scope),
  };
}
