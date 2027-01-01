import * as THREE from 'three';
import { AssetScope } from '../real/assets';
import { createPhotoSky, SKY_ONLY_V0 } from '../real/sky';
import { createGroundGrid, createGroundMaterial } from '../real/ground';
import { beachHeight, createOcean, createSpray, seaSurface, SHORE_Z, swashFront, WAVE_GLSL, WAVE_PERIOD, wavePhase } from '../real/ocean';
import { Footprints } from '../real/footprints';
import { StepSplash } from '../real/rain';
import { School } from '../real/deep';
import { fishGeometry } from '../real/stream';
import { cockleGeometry, createGulls, createSailboat, scatter } from '../real/props';
import { dissolve, Endless, followGround, wrapd } from '../real/endless';
import { WorldContext, WorldInstance } from './types';

/** Driftwood, rocks and shells come round again every P metres along the shore. */
const P = 20 * Math.PI;

interface BeachLook {
  id: 'morning-beach' | 'sunset-beach';
  photo: string;
  sun: THREE.Vector3;
  sunLight: number;
  sunIntensity: number;
  env: number;
  exposure: number;
  sunPower: number;
  deep: number;
  glow: number;
  absorb: [number, number, number];
  foam: number;
  haze: number;
  fog: number;
  sandTint: number;
  wetTint: [number, number, number];
  murk: THREE.Color;
  murkLight: THREE.Color;
  murkDensity: number;
}

const LOOKS: Record<'morning' | 'sunset', BeachLook> = {
  morning: {
    id: 'morning-beach',
    photo: 'morning',
    sun: new THREE.Vector3(0.42, 0.62, -0.66).normalize(),
    sunLight: 0xfff0d8,
    sunIntensity: 3.1,
    env: 0.72,
    exposure: 0.92,
    sunPower: 2.2,
    deep: 0x0b6b80,
    glow: 0x2fae9c,
    absorb: [2.1, 0.34, 0.27],
    foam: 0xf4f8f8,
    haze: 0x9fc0dc,
    fog: 0xb9d0e2,
    sandTint: 0xfff4e2,
    wetTint: [0.50, 0.47, 0.44],
    murk: new THREE.Color(0x1187a0),
    murkLight: new THREE.Color(0x9fe6e6),
    murkDensity: 0.062,
  },
  sunset: {
    id: 'sunset-beach',
    photo: 'sunset',
    sun: new THREE.Vector3(0.06, 0.085, -1).normalize(),
    sunLight: 0xff8a3a,
    sunIntensity: 2.1,
    env: 0.5,
    exposure: 0.86,
    sunPower: 5.5,
    deep: 0x2c2430,
    glow: 0xc8713a,
    absorb: [0.95, 0.52, 0.48],
    foam: 0xf0c49c,
    haze: 0xb06a48,
    fog: 0xb0704e,
    sandTint: 0xf6cfae,
    wetTint: [0.46, 0.42, 0.42],
    murk: new THREE.Color(0x8a5238),
    murkLight: new THREE.Color(0xffb070),
    murkDensity: 0.07,
  },
};

export async function buildBeachWorld(kind: 'morning' | 'sunset', ctx: WorldContext): Promise<WorldInstance> {
  const L = LOOKS[kind];
  const scope = new AssetScope(ctx.maxAnisotropy);
  const [skyTex, reflect, env, sand, waterN, foam, printN, printS, trunk, boulder, shell, tufts] = await Promise.all([
    scope.texture(`${L.photo}-sky`, { srgb: true, mips: false }),
    scope.texture(`${L.photo}-reflect`, { srgb: true, mips: false }),
    scope.environment(L.photo),
    scope.pbr('damp_beach_sand'),
    scope.texture('water-normal'),
    scope.texture('foam'),
    scope.texture('footprint', { tile: false }),
    scope.texture('footprint-shade', { tile: false }),
    scope.model('dead_tree_trunk'),
    scope.model('boulder_01'),
    scope.model('lambis_shell'),
    scope.model('grass_medium_01'),
  ]);
  const root = new THREE.Group();

  const sky = createPhotoSky(skyTex, SKY_ONLY_V0, 0.0011);
  root.add(sky.mesh);

  const sun = new THREE.DirectionalLight(L.sunLight, L.sunIntensity);
  root.add(sun);

  const shared = { uTime: { value: 0 }, uFoamTex: { value: foam } };
  const ground = new THREE.Mesh(
    createGroundGrid(beachHeight, { near: 26, far: 420, segments: 150, centreZ: 0 }),
    createGroundMaterial(
      sand,
      1.6,
      {
        uniforms: { ...shared, uWetTint: { value: new THREE.Vector3(...L.wetTint) } },
        head: `uniform float uTime; uniform sampler2D uFoamTex; uniform vec3 uWetTint;\n${WAVE_GLSL}`,
        color: /* glsl */ `
          float lu = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          diffuseColor.rgb = mix(vec3(lu), diffuseColor.rgb, 0.75) * vec3(2.55, 2.40, 2.12) + vec3(0.10, 0.082, 0.055);
          // single grains close up, pale and dark minerals mixed
          float gd = length(vW - cameraPosition);
          float gr = h21(floor(vW.xz * 520.0)), gr2 = vnoise(vW.xz * 190.0);
          diffuseColor.rgb *= 1.0 + ((gr - 0.5) * 0.34 + (gr2 - 0.5) * 0.30) * (1.0 - smoothstep(1.2, 5.5, gd));
          diffuseColor.rgb *= 0.90 + 0.20 * vnoise(vW.xz * 2.6);
          float s = vW.z - SZ;
          float rough1 = (vnoise(vW.xz * 1.3) - 0.5) * 0.5 + (vnoise(vW.xz * 5.0) - 0.5) * 0.14;
          float line = maxReach(vW.x, uTime) + sin(vW.x*0.55)*0.3 + rough1;
          float damp = 1.0 - smoothstep(line - 0.25, line + 1.1, s);
          float fr = front(vW.x, uTime);
          // A mirror-like skin that drains away after each wave
          float sheen = 1.0 - smoothstep(fr + 0.2, fr + 2.1, s + rough1);
          gWet = max(damp * 0.45, sheen * damp);
          gFlat = max(damp * 0.55, sheen * damp * 0.95);
          diffuseColor.rgb *= mix(vec3(1.0), uWetTint, damp);
          // the crumbly high-tide line: bits of shell and dried foam
          float tide = exp(-pow((s - 6.3 - rough1 * 1.6 - sin(vW.x * 0.3) * 0.5) / 0.22, 2.0));
          diffuseColor.rgb *= 1.0 - tide * 0.30 * smoothstep(0.50, 0.66, fbm(vW.xz * 11.0));
          // sunlight focused by the ripples on the shallow bottom
          if (s < 1.0) {
            float c1 = texture2D(uFoamTex, vW.xz * 0.30 + uTime * vec2(0.020, 0.014)).g;
            float c2 = texture2D(uFoamTex, vW.zx * 0.34 - uTime * vec2(0.017, 0.022)).g;
            diffuseColor.rgb *= 1.0 + ${kind === 'sunset' ? '0.5' : '1.4'} * min(c1, c2) * smoothstep(0.6, -1.2, s);
          }`,
        surface: /* glsl */ `
          roughnessFactor = max(roughnessFactor, 0.60);
          // Wind ripples and soft hollows left by other days' footsteps, only where it is dry
          float dryS = 1.0 - clamp(gWet * 2.2, 0.0, 1.0);
          float nearS = 1.0 - smoothstep(6.0, 26.0, length(vW - cameraPosition));
          float wr = vW.z * 46.0 + vW.x * 9.0 + 7.0 * vnoise(vW.xz * 1.3) + 2.0 * vnoise(vW.xz * 5.0);
          float amp = smoothstep(0.35, 0.7, vnoise(vW.xz * 0.45 + 3.0));
          vec2 hol = vec2(vnoise(vW.xz * 3.1 + vec2(0.12, 0.0)) - vnoise(vW.xz * 3.1 - vec2(0.12, 0.0)), vnoise(vW.xz * 3.1 + vec2(0.0, 0.12)) - vnoise(vW.xz * 3.1 - vec2(0.0, 0.12)));
          wN = normalize(wN + vec3(0.04 * cos(wr) * amp - hol.x * 0.9, 0.0, 0.20 * cos(wr) * amp - hol.y * 0.9) * dryS * nearS);`,
      },
      { color: L.sandTint, normalScale: new THREE.Vector2(0.95, 0.95), envMapIntensity: 1 }
    )
  );
  ground.receiveShadow = true;
  root.add(ground);

  const land = new Endless(P, 0);
  const regrid = followGround(ground, beachHeight);

  const sunC = new THREE.Color(L.sunLight);
  const ocean = createOcean(
    {
      sky: reflect,
      skyV0: SKY_ONLY_V0,
      waterNormal: waterN,
      foam,
      sunDir: L.sun,
      sunColor: sunC,
      sunPower: L.sunPower,
      deep: new THREE.Color(L.deep),
      glow: new THREE.Color(L.glow),
      absorb: new THREE.Vector3(...L.absorb),
      foamColor: new THREE.Color(L.foam),
      haze: new THREE.Color(L.haze),
      murk: L.murk,
      murkDensity: L.murkDensity,
      glitter: kind === 'sunset' ? 1 : 0.5,
    },
    ctx.quality
  );
  root.add(ocean);

  const put = (src: THREE.Mesh, x: number, z: number, scale: number, rot: [number, number, number], sink = 0) => {
    const m = new THREE.Mesh(src.geometry, src.material);
    m.position.set(x, beachHeight(x, z) - sink, z);
    m.rotation.set(...rot);
    m.scale.setScalar(scale);
    m.castShadow = m.receiveShadow = true;
    dissolve(m.material, 24, 31);
    root.add(land.thing(m, 31));
    return m;
  };
  // Sun-bleached driftwood
  const drift = trunk[0].material as THREE.MeshStandardMaterial;
  drift.metalness = 0;
  drift.metalnessMap = drift.aoMap = null;
  drift.color.set(0xe8dccb).multiplyScalar(3.2);
  put(trunk[0], 3.6, -4.1, 0.8, [0, 0.5, 0], 0.03);
  const rocks: Array<[number, number, number, number]> = [
    [-13, -10.5, 1.0, 0.4], [-15.2, -12.2, 1.5, 2.1], [-17.5, -9.2, 0.8, 4.0], [-19.5, -14, 2.0, 1.2], [17, -14.5, 1.3, 3.1], [19.4, -12.4, 1.8, 5.2],
  ];
  rocks.forEach(([x, z, s, r]) => put(boulder[0], x, z, s, [0, r, 0], 0.16 * s));
  put(shell[0], -0.85, -6.3, 0.75, [0.05, 1.1, 0.06], 0.008);
  put(shell[0], 2.1, -7.1, 0.5, [0.1, 3.9, -0.1], 0.008);

  const reeds = scatter(tufts, Math.round(520 + 520 * ctx.quality), () => {
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = side * (5 + Math.pow(Math.random(), 1.2) * 26.4);
      const z = 3 + Math.random() * 60;
      return { x, y: beachHeight(x, z) - 0.02, z, s: 1.4 + Math.random() * 1.9 };
    }, kind === 'morning' ? 0xd7cfa0 : 0xb49a84, { wind: shared.uTime, sway: 0.16 });
  reeds.forEach((m) => dissolve(m.material, 23, 30));
  root.add(...land.scatter(reeds, 30, { pz: 60, zMin: 2, heightAt: beachHeight }));

  // ---- life on the sandy bottom, from chest-deep water outward
  const deepFrom = SHORE_Z - 20;
  const weeds = [
    ...scatter(tufts, Math.round(1500 + 900 * ctx.quality), () => {
      const bed = Math.round(Math.random() * 8 - 4) * 7.5;
      return { x: bed + (Math.random() - 0.5) * 5, y: 0, z: deepFrom - Math.round(Math.random() * 7) * 8 - (Math.random() - 0.5) * 5, s: 2.2 + Math.random() * 2.6 };
    }, kind === 'morning' ? 0xb9d98a : 0xd9a878, { wind: shared.uTime, sway: 0.42, gain: 2.6, glow: 0.3 }),
    ...scatter(boulder, 40, () => ({ x: (Math.random() - 0.5) * P, y: 0, z: deepFrom - Math.random() * 60, s: 0.3 + Math.random() * Math.random() * 1.3, tilt: 0.5 }), 0xcbb9a8),
    ...scatter(shell, 40, () => ({ x: (Math.random() - 0.5) * P, y: 0, z: deepFrom + 8 - Math.random() * 60, s: 0.5 + Math.random() * 0.4, tilt: 0.9 }), 0xffffff),
  ];
  root.add(...land.scatter(weeds, 26, { pz: 60, zMax: deepFrom + 6, heightAt: (x, z) => beachHeight(x, z) - 0.05 }));
  const school = new School(fishGeometry(), ctx.quality > 0.5 ? 110 : 64, [0xffd35a, 0xe8f2f6, 0x6fb7e0, 0xffa04a]);
  root.add(school.mesh);

  const gulls = createGulls(kind === 'morning' ? 7 : 6, kind === 'morning' ? 0xe9edf0 : 0x3a3038);
  root.add(gulls.group);
  const boat = kind === 'sunset' ? createSailboat() : null;
  if (boat) {
    boat.position.set(-34, 0, -120);
    root.add(boat);
  }

  const prints = new Footprints(printN, printS, L.sun);
  root.add(prints.mesh);
  // Shells left in drifts along the tide line, a few stray ones higher up
  const cockle = new THREE.Mesh(cockleGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide }));
  const strewn = (lo: number, hi: number) => () => {
    const drift = Math.random() < 0.78;
    const x = drift ? Math.round(Math.random() * 38 - 19) * 1.6 + (Math.random() - 0.5) * 1.5 : (Math.random() - 0.5) * P;
    const line = 6.3 + Math.sin(x * 0.3) * 0.5;
    const z = SHORE_Z + (drift ? line + (Math.random() + Math.random() - 1) * 0.7 : 2.5 + Math.random() * 8);
    return { x, y: beachHeight(x, z) - 0.002, z, s: lo + Math.pow(Math.random(), 2) * (hi - lo), tilt: 0.55 };
  };
  const many = 0.7 + 0.6 * ctx.quality;
  const shells = [
    ...[0xfff6ea, 0xe9bfa6, 0xb98f78, 0xd9d4d6].flatMap((tint) => scatter([cockle], Math.round(440 * many), strewn(0.024, 0.085), tint, { shadow: true })),
    ...scatter(shell, 28, () => ({ ...strewn(0.28, 0.5)(), tilt: 0.9 }), 0xffffff, { shadow: true }),
  ];
  shells.forEach((m) => dissolve(m.material, 11, 15));
  root.add(...land.scatter(shells, 15));
  (cockle.material as THREE.Material).dispose();

  const spray = createSpray(new THREE.Color(L.foam), Math.round(2600 + 3000 * ctx.quality));
  root.add(spray);
  const waterUnder = (ocean.material as THREE.ShaderMaterial).uniforms.uUnder;
  const washed = [false, false];
  let drip = 0;

  const splash = new StepSplash(new THREE.Color(L.foam));
  root.add(splash.points);

  let t = 0;
  const wetAt = (x: number, z: number) => z - SHORE_Z < swashFront(x, t) - 0.05 || z < SHORE_Z;

  const resting = new THREE.Vector3(0.4, 0, -5.4);
  const spot = new THREE.Vector3(0, 0, SHORE_Z + 2.9);
  return {
    id: L.id,
    root,
    fog: new THREE.FogExp2(L.fog, 0.0028),
    environment: env,
    environmentIntensity: L.env,
    exposure: L.exposure,
    sun,
    sunDir: L.sun,
    spawnPos: new THREE.Vector3(0, 0, 3.5),
    spawnYaw: 0,
    restingPos: resting,
    restingYaw: kind === 'sunset' ? -0.05 : -0.12,
    liePitch: 0.62,
    period: { x: P, z: 0 },
    water: {
      at: (x, z) => ({ y: z < SHORE_Z + 1 ? seaSurface(x, z, t).y : -99, still: z < SHORE_Z + 1 ? 0 : -99, fx: 0.06 * Math.sin(t * 0.2), fz: z > SHORE_Z - 40 ? 0.10 * Math.cos((t * Math.PI * 2) / WAVE_PERIOD) : 0, rush: 0 }),
      look: { water: L.murk, light: L.murkLight, density: L.murkDensity, sunDir: L.sun },
      under: waterUnder,
      sky: sky.mesh,
    },
    listenAt: (_x, z) => [0, z],
    obstacles: [[3.6, -4.1, 0.75], ...rocks.map(([x, z, s]) => [x, z, 0.75 * s] as [number, number, number])],
    groundHeightAt: beachHeight,
    surfaceAt: (x, z) => (wetAt(x, z) ? 'water' : 'sand'),
    wavePhaseAt: (x) => wavePhase(x, t),
    seaTime: () => t,
    rite: { kind: 'bottle', spot, yaw: 0, ready: (p) => p.z - SHORE_Z < 3.7 && beachHeight(p.x, p.z) > -1.05, lit: 0.2 },
    onStep: (x, z, yaw, side, strength) => {
      if (wetAt(x, z)) splash.burst(x, seaSurface(x, z, t).y, z, strength * 1.7);
      else prints.add(x, z, yaw, side, beachHeight);
    },
    update: ({ time, dt, settings, body, me }) => {
      t = settings.reducedMotion ? time * 0.6 : time;
      (spray.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      spray.visible = !settings.reducedVisualEffects;
      if (body) {
        drip -= dt;
        const u = ((wavePhase(me.x, t) % 1) + 1) % 1;
        const rushing = u < 0.24 ? 1 - u / 0.24 : 0;
        body.feet.forEach((f, i) => {
          const inside = wetAt(f.pos.x, f.pos.z);
          const top = seaSurface(f.pos.x, f.pos.z, t).y;
          if (inside) {
            body.wetness = Math.min(1, Math.max(body.wetness, 0.55) + dt * 0.25);
            // The wave hits the ankles, then keeps tearing around them
            if (!washed[i] && f.swing < 0) splash.burst(f.pos.x, top, f.pos.z - 0.12, 0.7 + rushing * 1.3, 0.9 * rushing);
            else if (rushing > 0.1 && drip < 0) splash.burst(f.pos.x, top, f.pos.z - 0.14, 0.35 * rushing, 0.8);
          }
          washed[i] = inside;
        });
        if (drip < 0) drip = 0.09;
      }
      land.update(me.x, me.z);
      land.near(resting, me.x, resting.z);
      // Straight down to the water from wherever you are, but not onto the rocks
      const local = wrapd(me.x, P);
      spot.x = me.x - local + THREE.MathUtils.clamp(local, -10, 14);
      regrid(me.x, me.z);
      gulls.group.position.x = me.x;
      school.update(t, me, beachHeight, 0, SHORE_Z - 19);
      shared.uTime.value = t;
      (ocean.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      sky.material.uniforms.uTime.value = settings.reducedMotion ? 0 : time;
      prints.wash(dt, wetAt);
      splash.update(dt);
      gulls.update(time, settings.reducedMotion ? 0.4 : 1);
      if (boat) {
        boat.visible = !waterUnder.value;
        boat.position.x = me.x - 34 + Math.sin(time * 0.006) * 26;
        boat.position.y = Math.sin(time * 0.8) * 0.10;
        boat.rotation.z = Math.sin(time * 0.62) * 0.035;
        boat.rotation.x = Math.sin(time * 0.47 + 1) * 0.02;
      }
    },
    dispose: () => {
      scope.dispose();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((q) => q.dispose());
      });
    },
  };
}
