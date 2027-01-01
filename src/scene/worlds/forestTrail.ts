import * as THREE from 'three';
import { AssetScope } from '../real/assets';
import { createPhotoSky } from '../real/sky';
import { createGroundGrid, createGroundMaterial, NOISE_GLSL } from '../real/ground';
import { createMeadow } from '../real/grass';
import { growTree, scatter, twigGeometry } from '../real/props';
import { createSoftGlowTexture } from '../textures';
import { Fish, Stream } from '../real/stream';
import { StepSplash } from '../real/rain';
import { dissolve, Endless, followGround, wrapd } from '../real/endless';
import { disposeWorld, followGrass } from './starryHill';
import { Waters, WorldContext, WorldInstance } from './types';

const sm = THREE.MathUtils.smoothstep;
/** The woodland repeats every P metres both ways; every wave below fits P a whole number of times. */
const P = 72;
const K = (Math.PI * 2) / P;
const pathX = (z: number) => Math.sin(z * 2 * K) * 1.1;
const REST = new THREE.Vector2(2.1, -19);

/** 0 on the trodden path, 1 in the undergrowth. */
function offPath(x: number, z: number): number {
  return sm(Math.abs(wrapd(x - pathX(z), P)) + Math.sin(z * 19 * K + x * 11 * K) * 0.12, 0.55, 1.35);
}
/** A slow, clear river crosses the trail. Wade through and the trail goes on. */
const riverZ = (x: number) => -25.8 + Math.sin(x * 2 * K) * 1.0 + Math.sin(x * K + 1) * 0.5;
const RIVER_Y = -0.2;
/** Signed metres from the middle of the nearest river. */
const bankAt = (x: number, z: number) => wrapd(z - riverZ(x), P);
const fromRiver = (x: number, z: number) => Math.abs(bankAt(x, z));
/** Downstream of the ford the river deepens into a still pool, then breaks up over boulders, then calms again. */
const poolAt = (x: number) => { const l = wrapd(x - 0.4, P); return sm(l, 4, 9) * (1 - sm(l, 17, 21)); };
const rapidAt = (x: number) => { const l = wrapd(x - 0.4, P); return Math.max(sm(l, 22, 27), 1 - sm(l, -22, -16)); };
const RAPID_GLSL = `float l = x - 0.4; l -= ${P.toFixed(1)} * floor(l / ${P.toFixed(1)} + 0.5); return max(smoothstep(22.0, 27.0, l), 1.0 - smoothstep(-22.0, -16.0, l));`;
/** The line the current takes between the stones. */
const laneAt = (x: number) => Math.sin(x * 6 * K) * 0.7;

function heightAt(x: number, z: number): number {
  const dr = fromRiver(x, z) + Math.sin(x * 13 * K + z * 5 * K) * 0.14;
  const g = 1 - sm(dr, 1.5, 3.4);
  const pebble = Math.sin(x * 26 * K) * Math.sin(z * 33 * K + x * 11 * K) * 0.025;
  return landAt(x, z) * sm(dr, 3.0, 7.5) * (1 - g) + g * (-0.64 - rapidAt(x) * 0.14 - poolAt(x) * 1.75 * (1 - sm(dr, 0.5, 2.7)) + pebble);
}
function landAt(x: number, z: number): number {
  const d = wrapd(x - pathX(z), P);
  const bank = sm(Math.abs(d), 1.0, 7) * 0.55;
  const calm = Math.exp(-(wrapd(x - REST.x, P) ** 2 + wrapd(z - REST.y, P) ** 2) / 9);
  return (bank + Math.sin(x * 6 * K + z * 2 * K) * 0.10 * sm(Math.abs(d), 0.6, 2) + Math.sin(z * 3 * K) * 0.10) * (1 - calm * 0.8);
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export async function buildForestTrailWorld(ctx: WorldContext): Promise<WorldInstance> {
  const scope = new AssetScope(ctx.maxAnisotropy);
  const [photo, env, litter, moss, bark, leaves, ferns, tufts, rocks, flowers, trunk] = await Promise.all([
    scope.texture('forest-sky', { srgb: true, mips: false }),
    scope.environment('forest'),
    scope.pbr('forest_leaves_03'),
    scope.texture('leafy_grass-Diffuse', { srgb: true }),
    scope.pbr('pine_bark'),
    scope.texture('leaves', { srgb: true, tile: false }),
    scope.model('fern_02'),
    scope.model('grass_medium_01'),
    scope.model('rock_moss_set_01'),
    scope.model('dandelion_01'),
    scope.model('dead_tree_trunk'),
  ]);
  const [mirror, waterN, foam, pebbles] = await Promise.all([
    scope.texture('forest-reflect', { srgb: true, mips: false }),
    scope.texture('water-normal'),
    scope.texture('foam'),
    scope.texture('coast_sand_01-Diffuse', { srgb: true }),
  ]);
  const root = new THREE.Group();
  const sky = createPhotoSky(photo, 0);
  root.add(sky.mesh);

  // The sun in the photograph sits left of the path, behind the leaves
  const sunDir = new THREE.Vector3(-0.86, 0.72, -0.34).normalize();
  const sun = new THREE.DirectionalLight(0xffe9bd, 3.6);
  root.add(sun);

  const windT = { value: 0 };
  const ground = new THREE.Mesh(
    createGroundGrid(heightAt, { near: 24, far: 33, segments: 150, centreZ: 0 }),
    createGroundMaterial(
      litter,
      1.7,
      {
        uniforms: { uMoss: { value: moss }, uWindT: windT, uPeb: { value: pebbles } },
        head: `uniform sampler2D uMoss, uPeb;
          const float WP = ${P.toFixed(1)}; const float WK = 6.2831853 / WP;
          float wrapd(float d){ return d - WP * floor(d / WP + 0.5); }
          float riverZ(float x){ return -25.8 + sin(x * 2.0 * WK) * 1.0 + sin(x * WK + 1.0) * 0.5; } uniform float uWindT;
          float pathX(float z){ return sin(z * 2.0 * WK) * 1.1; }`,
        color: /* glsl */ `
          float pd = abs(wrapd(vW.x - pathX(vW.z))) + (fbm(vW.xz * 1.4) - 0.5) * 0.9;
          float wild = smoothstep(0.65, 1.7, pd);
          vec3 green = texture2D(uMoss, vW.xz * 0.52).rgb * vec3(0.46, 0.58, 0.28);
          vec3 soil = mix(vec3(0.235, 0.165, 0.115), diffuseColor.rgb, 0.52) * (0.5 + 0.4 * fbm(vW.xz * 3.1));
          diffuseColor.rgb = mix(soil, mix(diffuseColor.rgb * 0.42, green * 0.62, 0.55 + 0.45 * fbm(vW.xz * 0.9)), wild);
          // gravel and rounded stones along the river, dark where they are wet
          float dr = abs(wrapd(vW.z - riverZ(vW.x))) + (fbm(vW.xz * 1.1) - 0.5) * 0.9;
          float shore = 1.0 - smoothstep(2.9, 4.2, dr);
          vec3 peb = texture2D(uPeb, vW.xz * 0.42).rgb * vec3(1.5, 1.42, 1.25);
          vec2 sg = vW.xz * 5.5; vec2 si = floor(sg); float best = 9.0, sid = 0.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = si + vec2(i, j); vec2 o = vec2(h21(c), h21(c.yx + 3.3)); float d = length((sg - c - o) * vec2(1.0, 1.0 + h21(c + 9.0))) / (0.35 + 0.35 * h21(c + 5.0)); if (d < best) { best = d; sid = h21(c + 21.0); } }
          float stoneM = smoothstep(1.0, 0.86, best);
          peb = mix(peb * 0.62, mix(vec3(0.20, 0.19, 0.17), vec3(0.52, 0.47, 0.40), sid) * (1.0 - 0.45 * best * best), stoneM * step(0.25, sid));
          float wetB = 1.0 - smoothstep(-0.16, -0.06, vW.y);
          peb *= mix(1.0, 0.55, wetB);
          diffuseColor.rgb = mix(diffuseColor.rgb, peb, shore); wild *= 1.0 - shore;
          gWet = shore * wetB * 0.8;
          // broken sunlight falling through the canopy, drifting as the branches move
          float dap = smoothstep(0.44, 0.60, fbm(vW.xz * 0.75 + vec2(0.05 * sin(uWindT * 0.4), 0.0)) * 0.6 + vnoise(vW.xz * 2.7 + 0.08 * sin(uWindT * 0.7)) * 0.4);
          diffuseColor.rgb *= mix(0.34, 1.05, dap) * mix(1.0, 0.62, wild);
          // melt into the photographed woodland
          float far = length(vW.xz - cameraPosition.xz) + (fbm(vW.xz * 0.8) - 0.5) * 5.0;
          // past the last blades the ground itself takes the colour of the grass
          float tuft = 0.65 + 0.7 * vnoise(vW.xz * vec2(9.0, 5.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.125, 0.036) * tuft * mix(0.6, 1.2, dap), wild * 0.9 * smoothstep(8.0, 14.0, far));
          diffuseColor.a = 1.0 - smoothstep(20.0, 29.0, far);`,
      },
      { transparent: true }
    )
  );
  ground.receiveShadow = true;
  ground.renderOrder = -10;
  root.add(ground);

  const land = new Endless(P, P);
  const regrid = followGround(ground, heightAt);

  const meadow = createMeadow({
    count: 0,
    radius: 8 + 2 * ctx.quality,
    heightAt,
    densityAt: (x, z) => {
      const rest = Math.exp(-(wrapd(x - REST.x, P) ** 2 + wrapd(z - REST.y, P) ** 2) / 7);
      if (fromRiver(x, z) < 4.6) return 0.75 * sm(fromRiver(x, z) + Math.sin(x * 24 * K) * 0.25, 3.3, 4.4);
      return Math.max(offPath(x, z) * (0.8 + 0.2 * Math.sin(x * 9 * K + z * 6 * K)), rest);
    },
    centre: new THREE.Vector2(0, -13),
    extent: P,
    blade: [0.07, 0.30],
    width: 0.0036,
    root: new THREE.Color(0x2c401a),
    tip: new THREE.Color(0x667a3a),
    dry: new THREE.Color(0x8b8143),
    sunDir,
    sun: new THREE.Color(0xffe9bd).multiplyScalar(0.95),
    ambient: new THREE.Color(0xb9cf9a).multiplyScalar(0.62),
    fog: new THREE.Color(0x8fa07a),
    fogDensity: 0.016,
  }, ctx.quality, ctx.density);
  const grass = meadow.layers[0];
  root.add(...meadow.meshes);
  const wind = grass.uniforms.uTime;

  // ---- trees you can walk up to
  const rng = seeded(11);
  const spots: Array<[number, number]> = [
    [-3.6, -3.4], [4.2, -6.2], [-4.4, -10.2], [4.6, -13.6], [-3.4, -17.2], [6.2, -19.0], [-5.6, 1.2], [5.0, 1.8], [-7.4, -31.0], [6.8, -32.2], [3.4, -35.5],
  ];
  // More of them deeper in the woods and along the trail beyond the river
  for (let tries = 0; tries < 900 && spots.length < 34; tries++) {
    const x = (rng() - 0.5) * P, z = -P / 2 - 13 + rng() * P;
    if (Math.abs(wrapd(x - pathX(z), P)) < 2.6 || fromRiver(x, z) < 4.6) continue;
    if (Math.hypot(wrapd(x - REST.x, P), wrapd(z - REST.y, P)) < 4) continue;
    if (spots.some(([a, b]) => Math.hypot(wrapd(a - x, P), wrapd(b - z, P)) < 6.2)) continue;
    spots.push([x, z]);
  }
  const obstacles: Array<[number, number, number]> = [];
  const barkMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughnessMap: bark.arm, color: new THREE.Color(0xb9bda8).multiplyScalar(1.7), normalScale: new THREE.Vector2(1.3, 1.3) });
  // Moss and pale lichen in patches, thicker near the roots
  barkMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTw = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vTw;\n${NOISE_GLSL}`).replace('#include <map_fragment>', `#include <map_fragment>
      vec2 tq = vec2(vTw.x + vTw.z, vTw.y);
      float mo = smoothstep(0.42, 0.72, fbm(tq * vec2(5.0, 1.6)) + 0.30 * exp(-max(vTw.y, 0.0) * 0.9));
      float li = smoothstep(0.60, 0.74, fbm(tq * vec2(9.0, 5.0) + 9.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.13, 0.035) + diffuseColor.rgb * 0.35, mo * 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.37, 0.30), li * 0.5);`);
  };
  const leafMat = new THREE.MeshStandardMaterial({ map: leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.58, color: 0xdfe8cf });
  leafMat.onBeforeCompile = (s) => {
    s.uniforms.uWindT = wind;
    s.uniforms.uSunD = { value: sunDir };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindT; varying vec3 vLW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wb = instanceMatrix[3].xyz;
        float gu = 0.5 + 0.5 * sin(uWindT * 0.5 + wb.x * 0.3 + wb.z * 0.2);
        transformed += position.y * vec3(sin(uWindT * 2.3 + wb.x * 5.0), 0.4 * sin(uWindT * 3.1 + wb.z * 7.0), cos(uWindT * 1.9 + wb.y * 5.0)) * (0.05 + 0.13 * gu);`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvLW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunD; varying vec3 vLW;')
      // Sunlight glowing through thin leaves
      .replace('#include <emissivemap_fragment>', `
        float thru = pow(max(dot(normalize(vLW - cameraPosition), uSunD), 0.0), 2.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.25, 1.15, 0.45) * (0.30 + 1.6 * thru);`);
  };
  dissolve(barkMat, 21, 28);
  dissolve(leafMat, 21, 28);
  // Eleven different trees, each used about three times and turned another way
  const keep = ctx.quality > 0.5 ? 1 : 0.72;
  const tone = new THREE.Color();
  const twig = twigGeometry();
  const kinds = Array.from({ length: 11 }, (_, i) => {
    const big = i % 3 !== 1;
    const t = growTree(rng, { height: big ? 13 + rng() * 3 : 10.5 + rng() * 2, radius: big ? 0.15 + rng() * 0.08 : 0.08 + rng() * 0.03, lean: 0.5 + rng() * 1.3, limbs: big ? 8 : 6, leafFrom: 0.52 });
    const used = t.twigs.filter(() => rng() < keep);
    const crown = new THREE.InstancedMesh(twig, leafMat, used.length);
    used.forEach((m, j) => {
      crown.setMatrixAt(j, m);
      crown.setColorAt(j, tone.setHSL(0.23 + rng() * 0.05, 0.16 + rng() * 0.2, 0.66 + rng() * 0.26));
    });
    crown.computeBoundingSphere();
    return { wood: t.wood, crown, big };
  });
  spots.forEach(([x, z], i) => {
    const k = kinds[i % kinds.length];
    const tree = new THREE.Group();
    const wood = new THREE.Mesh(k.wood, barkMat);
    const crown = i < kinds.length ? k.crown : new THREE.InstancedMesh(twig, leafMat, k.crown.count);
    if (crown !== k.crown) {
      crown.instanceMatrix = k.crown.instanceMatrix;
      crown.instanceColor = k.crown.instanceColor;
      crown.boundingSphere = k.crown.boundingSphere;
    }
    wood.castShadow = wood.receiveShadow = crown.castShadow = true;
    tree.add(wood, crown);
    tree.position.set(x, heightAt(x, z), z);
    tree.rotation.y = i < kinds.length ? 0 : rng() * 6.28;
    root.add(land.thing(tree, 28));
    obstacles.push([x, z, k.big ? 0.36 : 0.25]);
  });

  const wild = (min: number, r: number) => () => {
    const z = 6 - Math.random() * P;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = pathX(z) + side * (min + Math.pow(Math.random(), 1.3) * r);
    if (Math.hypot(wrapd(x - REST.x, P), wrapd(z - REST.y, P)) < 1.5 || fromRiver(x, z) < 3.5) return null;
    return { x, y: heightAt(x, z) - 0.03, z, s: 1 };
  };
  const sized = (f: ReturnType<typeof wild>, a: number, b: number) => () => {
    const p = f();
    return p && { ...p, s: a + Math.random() * b };
  };
  const q = 0.7 + 0.5 * ctx.quality;
  const plants = [
    ...scatter(ferns, Math.round(600 * q), sized(wild(1.35, 11), 0.75, 0.75), 0xe6f0d2, { wind, sway: 0.05, cutoff: 0.3, shadow: ctx.quality > 0.5, gain: 2.4 }),
    ...scatter(tufts, Math.round(760 * q), sized(wild(0.85, 10), 1.1, 1.3), 0xdbe6bd, { wind, sway: 0.12, gain: 1.7 }),
    ...scatter(rocks, 62, () => { const p = wild(1.5, 9)(); return p && { ...p, y: p.y - 0.07, s: 0.18 + Math.random() * 0.42, tilt: 0.5 }; }, 0xe9efe0, { shadow: true }),
    ...scatter(flowers, 62, sized(wild(0.9, 3), 0.9, 0.5), 0xffffff, { wind, sway: 0.05, cutoff: 0.45, gain: 1.4 }),
    // the woods away from the trail
    ...scatter(ferns, Math.round(620 * q), sized(wild(11, 25), 0.75, 0.85), 0xe6f0d2, { wind, sway: 0.05, cutoff: 0.3, gain: 2.4 }),
    ...scatter(tufts, Math.round(560 * q), sized(wild(9, 27), 1.1, 1.3), 0xdbe6bd, { wind, sway: 0.12, gain: 1.7 }),
  ];
  // ---- the river
  const MURK = new THREE.Color(0x1f4a3c);
  plants.push(
    ...scatter(rocks, 96, (i) => {
      const x = (Math.random() - 0.5) * P;
      const side = Math.random() < 0.5 ? -1 : 1;
      const z = riverZ(x) + side * (i % 4 === 0 ? 0.8 + Math.random() * 1.4 : 2.6 + Math.random() * 1.1);
      if (Math.abs(x - 0.4) < 2.2) return null;
      return { x, y: heightAt(x, z) - 0.05, z, s: 0.16 + Math.random() * 0.42, tilt: 0.5 };
    }, 0xd5dbcc, { shadow: true, gain: 1.2 }),
    ...scatter(tufts, Math.round(320 * q), () => {
      const x = (Math.random() - 0.5) * P;
      const z = riverZ(x) + (Math.random() < 0.5 ? -1 : 1) * (3.0 + Math.random() * 0.9);
      if (Math.abs(x - 0.4) < 1.6) return null;
      return { x, y: heightAt(x, z) - 0.03, z, s: 1.5 + Math.random() * 1.7 };
    }, 0xdbe6bd, { wind, sway: 0.12, gain: 1.6 })
  );
  // Boulders in the fast stretch, clear of the line the current takes
  plants.push(
    ...scatter(rocks, 150, () => {
      const x = (Math.random() - 0.5) * P;
      if (rapidAt(x) < 0.5) return null;
      const v = (Math.random() - 0.5) * 6.4;
      if (Math.abs(v - laneAt(x)) < 1.15) return null;
      const s = 0.45 + Math.random() * 0.75;
      return { x, y: RIVER_Y - 0.30 * s - 0.1, z: riverZ(x) + v, s, tilt: 0.7 };
    }, 0xb9c0b0, { shadow: true, gain: 1.0 })
  );
  const seen = ctx.quality > 0.5 ? 21.5 : 18;
  plants.forEach((m) => dissolve(m.material, seen - 5.5, seen));
  root.add(...land.scatter(plants, seen));
  const river = new Stream({
    centre: (u) => [u, riverZ(u)], from: -P, to: P, half: 3.7, fade: [19, 28], level: () => RIVER_Y, bed: heightAt, speed: 0.34, ripple: 0.13,
    rapid: RAPID_GLSL, murk: MURK, murkDensity: 0.17,
    sky: mirror, skyV0: 0, skyGain: 0.85, normal: waterN, foam, deep: new THREE.Color(0x1f3a2c), absorb: new THREE.Vector3(1.5, 0.75, 1.15),
    sunDir, sun: new THREE.Color(0xffe9bd).multiplyScalar(1.6),
  });
  root.add(river.mesh);
  const fish = new Fish(ctx.quality > 0.5 ? 18 : 12, { centre: (u) => [u, riverZ(u)], half: 3.0, bed: heightAt, level: RIVER_Y, from: -11, to: 11 });
  root.add(fish.group);
  const splash = new StepSplash(new THREE.Color(0xb9c6ae));
  root.add(splash.points);
  const waters: Waters = {
    at: (x, z) => {
      const rush = rapidAt(x);
      const t = clock;
      const v = bankAt(x, z), far = Math.abs(v) > 3.9;
      const pace = far ? 0 : (0.62 * (1 - 0.3 * poolAt(x)) + 1.2 * rush) * (1 - 0.5 * sm(Math.abs(v), 1.2, 3.2));
      const slope = (riverZ(x + 0.2) - riverZ(x - 0.2)) / 0.4;
      return {
        y: far ? -99 : RIVER_Y + rush * (0.05 * Math.sin(x * 2.6 - t * 3.4) + 0.035 * Math.sin(x * 1.7 + z * 2.3 - t * 2.6)),
        still: far ? -99 : RIVER_Y,
        fx: pace,
        fz: far ? 0 : slope * pace + (laneAt(x) - v) * 0.5 * Math.min(1, pace),
        rush,
      };
    },
    look: { water: MURK, light: new THREE.Color(0xa8d6a0), density: 0.17, sunDir },
    under: river.under,
    sky: sky.mesh,
  };
  const inRiver = (x: number, z: number) => heightAt(x, z) < RIVER_Y - 0.015;
  let clock = 0;
  const wade = [0, 0];

  const log = new THREE.Mesh(trunk[0].geometry, trunk[0].material);
  log.position.set(4.3, heightAt(4.3, -20.3) - 0.03, -20.3);
  log.rotation.y = 1.15;
  log.scale.setScalar(0.72);
  log.castShadow = log.receiveShadow = true;
  dissolve(log.material, 20, 26);
  root.add(land.thing(log, 26));

  // Pollen and tiny insects crossing the sunbeams
  const mote = scope.own(createSoftGlowTexture('rgba(255,250,225,1)', 'rgba(255,240,190,0.3)', 'rgba(255,235,180,0)'));
  const mn = 90;
  const base = new Float32Array(mn * 3).map((_, i) => (i % 3 === 1 ? 0.3 + Math.random() * 3 : (Math.random() - 0.5) * 12));
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
  const motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: mote, size: 0.026, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
  motes.frustumCulled = false;
  root.add(motes);

  const resting = new THREE.Vector3(REST.x, heightAt(REST.x, REST.y), REST.y);
  const spot = new THREE.Vector3(0.4, 0, riverZ(0.4) + 2.75);
  return {
    id: 'forest-trail',
    root,
    fog: new THREE.FogExp2(0x8fa07a, 0.014),
    environment: env,
    environmentIntensity: 1.05,
    exposure: 1.0,
    sun,
    sunDir,
    spawnPos: new THREE.Vector3(pathX(1), heightAt(pathX(1), 1), 1),
    spawnYaw: 0,
    restingPos: resting,
    restingYaw: 0.35,
    liePitch: 1.0,
    period: { x: P, z: P },
    listenAt: (x, z) => [0, -25.5 + bankAt(x, z)],
    obstacles,
    groundHeightAt: heightAt,
    surfaceAt: (x, z) => (inRiver(x, z) ? 'water' : fromRiver(x, z) < 3.9 ? 'sand' : offPath(x, z) > 0.55 ? 'grass' : 'leaves'),
    seaTime: () => clock,
    water: waters,
    rite: {
      kind: 'boat',
      spot,
      yaw: 0,
      ready: (p) => bankAt(p.x, p.z) < 3.0 && bankAt(p.x, p.z) > -1.5 && heightAt(p.x, p.z) > -1.05,
      lit: 0.16,
      float: {
        put: (me) => new THREE.Vector3(me.x + 0.1, RIVER_Y - 0.012, me.z - bankAt(me.x, me.z) + Math.min(bankAt(me.x, me.z) - 0.62, 2.35)),
        carry: (p, t, dt) => {
          const v = bankAt(p.x, p.z);
          const pull = 1 - Math.min(0.75, Math.abs(v) / 3.4);
          p.x += (0.16 + 0.42 * pull + 0.06 * Math.sin(t * 0.5)) * (1 + 1.5 * rapidAt(p.x)) * dt;
          const slope = (riverZ(p.x + 0.1) - riverZ(p.x - 0.1)) / 0.2;
          p.z += (slope * 0.4 - (v - 0.5) * 0.13 + 0.05 * Math.sin(t * 0.7)) * dt;
          p.y = RIVER_Y - 0.012 + Math.sin(t * 1.9) * 0.003;
        },
        ring: (x, z, s) => river.ring(x, z, s),
        reach: 13,
        glow: 0.22,
      },
    },
    onStep: (x, z, _yaw, _side, strength) => {
      if (!inRiver(x, z)) return;
      splash.burst(x, RIVER_Y, z, strength * 1.9);
      river.ring(x, z, 1.3 * strength);
    },
    update: ({ time, dt, settings, me, body }) => {
      const t = settings.reducedMotion ? time * 0.35 : time;
      followGrass(grass.uniforms, t, me, body);
      land.update(me.x, me.z);
      land.near(resting, me.x, me.z);
      land.near(spot, me.x, me.z);
      regrid(me.x, me.z);
      const rx = Math.round(me.x / P) * P, rz = Math.round((me.z - riverZ(me.x)) / P) * P;
      river.shift(rx, rz, rx);
      fish.z = rz;
      barkMat.visible = leafMat.visible = river.under.value < 0.5;
      windT.value = t;
      clock = t;
      river.update(t);
      splash.update(dt);
      const feet = (body?.feet ?? []).map((f) => ({ x: f.pos.x, z: f.pos.z, wet: inRiver(f.pos.x, f.pos.z) }));
      fish.update(t, dt, feet, settings.reducedMotion, me);
      feet.forEach((f, i) => {
        if (!f.wet || !body) return;
        body.wetness = Math.min(1, Math.max(0.6, body.wetness) + dt * 0.2);
        // A leg moving through the water leaves rings behind it
        if (body.feet[i].swing >= 0 && t - wade[i] > 0.22) { wade[i] = t; river.ring(f.x, f.z, 0.5); splash.burst(f.x, RIVER_Y, f.z, 0.16); }
        else if (t - wade[i] > 2.2) { wade[i] = t; river.ring(f.x, f.z, 0.22); }
      });
      motes.visible = !settings.reducedVisualEffects;
      if (motes.visible) {
        const p = mg.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < mn; i++) {
          const wrap = (v: number, c: number) => ((((v - c + 6) % 12) + 12) % 12) - 6 + c;
          p.setXYZ(i, wrap(base[i * 3] + t * 0.07 + Math.sin(t * 0.5 + i) * 0.3, me.x), me.y + base[i * 3 + 1] + Math.sin(t * 0.37 + i * 2) * 0.2, wrap(base[i * 3 + 2] + Math.cos(t * 0.4 + i) * 0.3, me.z));
        }
        p.needsUpdate = true;
      }
    },
    dispose: () => disposeWorld(root, scope),
  };
}
