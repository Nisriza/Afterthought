import * as THREE from 'three';
import { AssetScope } from '../real/assets';
import { Butterflies } from '../real/butterflies';
import { dissolve, Endless, followGround, wrapd } from '../real/endless';
import { blossomGeometry, createFlowers, DRIFTS_GLSL, Petals } from '../real/flowers';
import { createMeadow } from '../real/grass';
import { createGroundGrid, createGroundMaterial } from '../real/ground';
import { growTree, scatter } from '../real/props';
import { createPhotoSky, SKY_ONLY_V0 } from '../real/sky';
import { disposeWorld, followGrass } from './starryHill';
import { WorldContext, WorldInstance } from './types';

const sm = THREE.MathUtils.smoothstep;
/** Soft hills of flowers that repeat every P metres both ways. */
const P = 96;
const K = (Math.PI * 2) / P;

const heightAt = (x: number, z: number): number =>
  0.9 * Math.sin(2 * K * x + 0.5) + 1.25 * Math.cos(2 * K * z + 1.2 * Math.sin(K * x)) + 0.22 * Math.sin(5 * K * x + 3 * K * z);
const HEIGHT_GLSL = `const float K = ${K.toFixed(8)}; return 0.9 * sin(2.0*K*w.x + 0.5) + 1.25 * cos(2.0*K*w.y + 1.2*sin(K*w.x)) + 0.22 * sin(5.0*K*w.x + 3.0*K*w.y);`;
/** A narrow grassy way winds through, for feet that would rather have one. */
const wayAt = (z: number) => Math.sin(z * 3 * K) * 1.3;
const ROOM_GLSL = `const float KR = ${K.toFixed(8)}; float d = w.x - sin(w.y * 3.0 * KR) * 1.3; d = abs(d - ${P.toFixed(1)} * floor(d / ${P.toFixed(1)} + 0.5)); return 0.34 + 0.66 * smoothstep(0.35, 1.0, d);`;
const TREE = new THREE.Vector2(3.1, -15.5);

export async function buildFlowerGardenWorld(ctx: WorldContext): Promise<WorldInstance> {
  const scope = new AssetScope(ctx.maxAnisotropy);
  const [skyTex, env, turf, bark, rocks, bench] = await Promise.all([
    scope.texture('morning-sky', { srgb: true, mips: false }),
    scope.environment('morning'),
    scope.pbr('leafy_grass'),
    scope.pbr('pine_bark'),
    scope.model('rock_moss_set_01'),
    scope.model('painted_wooden_bench'),
  ]);
  const root = new THREE.Group();
  const sky = createPhotoSky(skyTex, SKY_ONLY_V0, 0.0006);
  root.add(sky.mesh);
  const sunDir = new THREE.Vector3(0.42, 0.62, -0.66).normalize();
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
  root.add(sun, new THREE.HemisphereLight(0xdcebff, 0x9aa86a, 1.15));

  const haze = new THREE.Color(0xc4d8e4);
  const ground = new THREE.Mesh(
    createGroundGrid(heightAt, { near: 30, far: 430, segments: 140, centreZ: 0 }),
    createGroundMaterial(turf, 2.1, {
      uniforms: {},
      head: `${DRIFTS_GLSL} float roomAt(vec2 w){ ${ROOM_GLSL} }`,
      // Far off the land rises into a ring of hills
      vertex: `vec2 o = wp.xz - cameraPosition.xz; float d = length(o); float a = atan(o.y, o.x);
        float rise = smoothstep(60.0, 300.0, d) * (15.0 + 7.0 * sin(a * 3.0 + 1.0) + 5.0 * sin(a * 7.0 + 2.0) + 2.0 * sin(a * 17.0)) + smoothstep(50.0, 120.0, d) * 2.0 * sin(a * 11.0 + d * 0.05);
        transformed.y += rise;`,
      color: /* glsl */ `
        float d = length(vW.xz - cameraPosition.xz);
        vec3 grass = vec3(0.105, 0.190, 0.045) * (0.7 + 0.6 * vnoise(vW.xz * vec2(1.3, 0.9)));
        vec3 near = mix(diffuseColor.rgb * vec3(0.40, 0.66, 0.26), grass, 0.45);
        diffuseColor.rgb = mix(near, grass, smoothstep(6.0, 16.0, d));
        // beyond the last real flower the hills keep their colours
        vec4 k = drifts(vW.xz) * roomAt(vW.xz);
        float wide = smoothstep(60.0, 160.0, d);
        vec4 kw = vec4(smoothstep(0.45, 0.6, vnoise(vW.xz * 0.021 + 3.0)), smoothstep(0.55, 0.68, vnoise(vW.xz * 0.027 + 41.0)), smoothstep(0.5, 0.64, vnoise(vW.xz * 0.033 + 87.0)), smoothstep(0.52, 0.66, vnoise(vW.xz * 0.018 + 130.0)));
        k = mix(k, kw, wide);
        float grain = mix(vnoise(vW.xz * 7.0) * 0.6 + vnoise(vW.xz * 17.0) * 0.4, 0.55, smoothstep(40.0, 110.0, d));
        vec3 bloom = vec3(0.62, 0.13, 0.30) * k.x + vec3(0.72, 0.12, 0.05) * k.y + vec3(0.72, 0.70, 0.60) * k.z * 0.28 + vec3(0.24, 0.14, 0.52) * k.w;
        float sum = k.x + k.y + k.z * 0.28 + k.w;
        float cover = clamp(sum, 0.0, 1.0) * smoothstep(0.42, 0.62, grain) * smoothstep(14.0, 30.0, d) * 0.72;
        diffuseColor.rgb = mix(diffuseColor.rgb, bloom / max(sum, 0.01), cover);`,
    })
  );
  ground.receiveShadow = true;
  root.add(ground);
  const regrid = followGround(ground, heightAt);
  const land = new Endless(P, P);

  const meadow = createMeadow({
    count: 0, // set per layer by createMeadow
    radius: 8 + 3 * ctx.quality,
    heightAt,
    densityAt: (x, z) => 0.55 + 0.45 * sm(Math.abs(wrapd(x - wayAt(z), P)), 0.25, 0.9),
    centre: new THREE.Vector2(0, 0),
    extent: P,
    blade: [0.07, 0.21],
    width: 0.0034,
    root: new THREE.Color(0x24401a),
    tip: new THREE.Color(0x7f9f45),
    dry: new THREE.Color(0xa8a860),
    sunDir,
    sun: new THREE.Color(0xfff0d8).multiplyScalar(1.0),
    ambient: new THREE.Color(0xbfd6ea).multiplyScalar(0.72),
    fog: haze,
    fogDensity: 0.006,
  }, ctx.quality * 0.6 - 0.2, ctx.density);
  const grass = meadow.layers[0];
  root.add(...meadow.meshes);
  root.add(...createFlowers({ heightGlsl: HEIGHT_GLSL, roomGlsl: ROOM_GLSL, sunDir, shared: grass.uniforms, quality: ctx.quality, density: ctx.density }));

  const stones = scatter(rocks, 46, () => {
    const x = (Math.random() - 0.5) * P, z = (Math.random() - 0.5) * P;
    if (Math.hypot(wrapd(x - TREE.x, P), wrapd(z - TREE.y, P)) < 4 || Math.abs(wrapd(x - wayAt(z), P)) < 1.4) return null;
    return { x, y: heightAt(x, z) - 0.1, z, s: 0.2 + Math.random() * 0.35, tilt: 0.4 };
  }, 0xffffff);
  stones.forEach((m) => dissolve(m.material, 22, 28));
  root.add(...land.scatter(stones, 28));

  // ---- the blossom tree
  let seed = 11;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const grown = growTree(rng, { height: 6.4, radius: 0.17, lean: 0.7, limbs: 12, leafFrom: 0.32 });
  const tree = new THREE.Group();
  const barkMat = scope.own(new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughnessMap: bark.arm, color: 0xb39c92 }));
  const wood = new THREE.Mesh(scope.own(grown.wood), barkMat);
  wood.castShadow = wood.receiveShadow = true;
  const bloomMat = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, emissive: 0xff8fb8, emissiveIntensity: 0.22 }));
  const twigs = grown.twigs.filter(() => rng() < 0.75 + 0.25 * ctx.quality);
  const crown = new THREE.InstancedMesh(scope.own(blossomGeometry(rng)), bloomMat, twigs.length);
  const tone = new THREE.Color();
  twigs.forEach((m, i) => { crown.setMatrixAt(i, m); crown.setColorAt(i, tone.setHSL(0.93 + rng() * 0.03, 0.65 + rng() * 0.3, 0.74 + rng() * 0.14)); });
  crown.castShadow = true;
  crown.computeBoundingSphere();
  tree.add(wood, crown);
  tree.position.set(TREE.x, heightAt(TREE.x, TREE.y) - 0.05, TREE.y);
  root.add(land.thing(tree));

  const seat = new THREE.Group();
  bench.forEach((m) => {
    const c = new THREE.Mesh(m.geometry, m.material);
    c.applyMatrix4(m.matrixWorld);
    c.castShadow = c.receiveShadow = true;
    seat.add(c);
  });
  seat.position.set(5.2, heightAt(5.2, -14.2), -14.2);
  seat.rotation.y = -0.35;
  root.add(land.thing(seat, 60));

  const petals = new Petals(heightAt);
  const flies = new Butterflies(Math.round(20 + 16 * ctx.quality), heightAt);
  root.add(petals.mesh, flies.mesh);

  const resting = new THREE.Vector3(1.0, 0, -13.2);
  const spot = new THREE.Vector3();
  const was = new THREE.Vector3(NaN);
  const toe = new THREE.Vector3();
  let gentle = false;
  let due = 0;
  return {
    id: 'flower-garden',
    root,
    fog: new THREE.FogExp2(haze, 0.0030),
    environment: env,
    environmentIntensity: 0.7,
    exposure: 0.9,
    sun,
    sunDir,
    spawnPos: new THREE.Vector3(0.2, 0, 0),
    spawnYaw: -0.08,
    restingPos: resting,
    restingYaw: -0.1,
    liePitch: 0.85,
    period: { x: P, z: P },
    listenAt: (x, z) => [wrapd(x, P), wrapd(z + 12, P) - 12],
    obstacles: [[TREE.x, TREE.y, 0.32], [5.2, -14.2, 0.75]],
    groundHeightAt: heightAt,
    surfaceAt: () => 'grass',
    // The whole garden is the place: wherever you are is right
    rite: { kind: 'flower', spot, yaw: 0, ready: () => true, lit: 0.03 },
    onStep: (x, z, yaw, _side, strength) => petals.burst(x, z, yaw, strength, gentle ? 6 : 24),
    update: ({ time, dt, settings, me, body }) => {
      gentle = settings.reducedVisualEffects || settings.reducedMotion;
      const t = settings.reducedMotion ? time * 0.4 : time;
      followGrass(grass.uniforms, t, me, body);
      land.update(me.x, me.z);
      land.near(resting, me.x, me.z);
      spot.copy(me);
      regrid(me.x, me.z);
      sky.material.uniforms.uTime.value = time;
      const pace = Number.isFinite(was.x) ? was.distanceTo(me) / Math.max(dt, 0.001) : 0;
      was.copy(me);
      // Legs brushing past shake petals loose; the tree and the breeze let go of a few on their own
      due += dt * ((pace > 0.1 && pace < 8 ? 9 : 0) + (body ? 5 : 14)) * (gentle ? 0.35 : 1);
      while (due > 1) {
        due -= 1;
        if (pace > 0.1 && pace < 8 && Math.random() < 0.64) {
          const a = Math.random() * 6.283;
          petals.add(me.x + Math.cos(a) * 0.3, me.y + 0.25 + Math.random() * 0.35, me.z + Math.sin(a) * 0.3, Math.cos(a) * 0.5, 0.5 + Math.random() * 0.9, Math.sin(a) * 0.5);
        } else if (Math.random() < 0.6 && Math.hypot(tree.position.x - me.x, tree.position.z - me.z) < 18) {
          const a = Math.random() * 6.283, r = Math.random() * 2.4;
          petals.add(tree.position.x + Math.cos(a) * r, tree.position.y + 3 + Math.random() * 2.6, tree.position.z + Math.sin(a) * r, 0, 0, 0, Math.random() < 0.6 ? 0 : 8);
        } else {
          const a = Math.random() * 6.283, r = 1.2 + Math.random() * 5;
          const x = me.x + Math.cos(a) * r, z = me.z + Math.sin(a) * r;
          petals.add(x, heightAt(x, z) + 0.5, z, 0.5, 0.7 + Math.random() * 0.8, 0.1);
        }
      }
      petals.update(dt, t);
      let shoe: THREE.Vector3 | null = null;
      if (body) {
        const f = body.feet[1];
        shoe = toe.copy(f.pos);
        const lying = body.lieAmount > 0.5;
        toe.x -= Math.sin(f.yaw) * (lying ? 0 : 0.07);
        toe.z -= Math.cos(f.yaw) * (lying ? 0 : 0.07);
        toe.y += lying ? 0.24 : 0.095;
      }
      flies.update(dt, t, me, shoe, settings.reducedMotion);
    },
    dispose: () => disposeWorld(root, scope),
  };
}
