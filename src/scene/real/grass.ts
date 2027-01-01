import * as THREE from 'three';
import { NOISE_GLSL } from './ground';

export interface GrassOptions {
  count: number;
  radius: number;
  heightAt: (x: number, z: number) => number;
  /** 0 = bare ground, 1 = full height. */
  densityAt: (x: number, z: number) => number;
  centre: THREE.Vector2;
  extent: number;
  segments?: number;
  /** Leave the middle to a finer layer. */
  hollow?: number;
  blade: [number, number]; // min / max height in metres
  width: number;
  root: THREE.Color;
  tip: THREE.Color;
  dry: THREE.Color;
  sunDir: THREE.Vector3;
  sun: THREE.Color;
  ambient: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
}

export interface GrassField {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
}

/** Height and growth of the land, looked up by every blade. */
function landField(o: GrassOptions): THREE.DataTexture {
  const N = 192;
  const data = new Uint16Array(N * N * 4);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = o.centre.x + ((i + 0.5) / N - 0.5) * o.extent;
      const z = o.centre.y + ((j + 0.5) / N - 0.5) * o.extent;
      const k = (j * N + i) * 4;
      data[k] = THREE.DataUtils.toHalfFloat(o.heightAt(x, z));
      data[k + 1] = THREE.DataUtils.toHalfFloat(o.densityAt(x, z));
      data[k + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  const field = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  field.minFilter = field.magFilter = THREE.LinearFilter;
  // The land repeats with this extent, so the field never runs out
  field.wrapS = field.wrapT = THREE.RepeatWrapping;
  field.needsUpdate = true;
  return field;
}

/**
 * Real blades of grass that follow the visitor. Each blade bends in the wind,
 * is pressed flat under shoes and under the body when lying down.
 */
export function createGrass(o: GrassOptions, field = landField(o)): GrassField {
  const SEG = o.segments ?? 4;
  const geo = new THREE.InstancedBufferGeometry();
  const pts: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < SEG; i++) pts.push(-1, i / SEG, 0, 1, i / SEG, 0);
  pts.push(0, 1, 0);
  for (let i = 0; i < SEG - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  idx.push(SEG * 2 - 2, SEG * 2 - 1, SEG * 2);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setIndex(idx);
  const spread = 0.11 / o.radius;
  const seed = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i++) {
    // Blades grow in loose clumps
    const clump = Math.random() < 0.45;
    const cx = Math.random(), cz = Math.random();
    seed[i * 4] = clump && i > 6 ? (seed[(i - 1) * 4] + (Math.random() - 0.5) * spread + 1) % 1 : cx;
    seed[i * 4 + 1] = clump && i > 6 ? (seed[(i - 1) * 4 + 1] + (Math.random() - 0.5) * spread + 1) % 1 : cz;
    seed[i * 4 + 2] = Math.random();
    seed[i * 4 + 3] = Math.random();
  }
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = o.count;
  geo.userData.full = o.count;

  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uField: { value: field },
    uArea: { value: new THREE.Vector3(o.centre.x, o.centre.y, o.extent) },
    uMe: { value: new THREE.Vector3() },
    uRad: { value: o.radius },
    uHollow: { value: o.hollow ?? 0 },
    uBlade: { value: new THREE.Vector3(o.blade[0], o.blade[1], o.width) },
    uFeet: { value: [new THREE.Vector4(0, -99, 0, 0), new THREE.Vector4(0, -99, 0, 0)] },
    uLieA: { value: new THREE.Vector4(0, -99, 0, 0) },
    uLieB: { value: new THREE.Vector3() },
    uRoot: { value: o.root },
    uTip: { value: o.tip },
    uDry: { value: o.dry },
    uSunD: { value: o.sunDir },
    uSun: { value: o.sun },
    uAmb: { value: o.ambient },
    uFogC: { value: o.fog },
    uFogD: { value: o.fogDensity },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime, uWind, uRad, uHollow;
      uniform sampler2D uField;
      uniform vec3 uArea, uMe, uBlade, uLieB;
      uniform vec4 uFeet[2], uLieA;
      varying vec3 vN, vP; varying vec3 vT;
      ${NOISE_GLSL}
      void main(){
        float D = uRad * 2.0;
        vec2 b = seed.xy * D;
        b = mod(b - uMe.xz + uRad, D) - uRad;
        float r = length(b);
        vec2 w = b + uMe.xz;
        vec4 f = texture2D(uField, (w - uArea.xy) / uArea.z + 0.5);
        float keep = step(seed.w, f.g * 1.15) * step(r, uRad) * smoothstep(uHollow * 0.65, uHollow + 0.001, r + 0.001);
        float patchy = 0.55 + 0.75 * vnoise(w * 0.55);
        float H = mix(uBlade.x, uBlade.y, seed.z * seed.z * 0.7 + 0.3 * patchy) * patchy * smoothstep(0.0, 0.5, f.g);
        H *= keep * (1.0 - smoothstep(uRad * 0.72, uRad, r));

        float t = position.y;
        float ang = seed.w * 61.0 + seed.z * 17.0;
        vec2 face = vec2(cos(ang), sin(ang));
        vec2 lean = vec2(-face.y, face.x) * (0.22 + 0.95 * fract(seed.z * 7.3));

        // Gusts rolling across the field
        float g = vnoise(w * 0.16 - uTime * vec2(0.42, 0.25));
        float flut = sin(uTime * (2.2 + seed.z * 2.0) + seed.w * 40.0) * 0.07;
        lean += vec2(0.86, 0.5) * uWind * ((g * g) * 0.85 + flut * (0.4 + g));

        // Anything resting on the grass presses it down and outward
        float press = 0.0;
        for (int i = 0; i < 2; i++) {
          vec2 dv = w - uFeet[i].xz; float dd = length(dv);
          float pr = (1.0 - smoothstep(0.05, 0.19, dd)) * uFeet[i].w;
          press = max(press, pr); lean += dv / max(dd, 0.02) * pr * 1.3;
        }
        vec2 ab = uLieB.xz - uLieA.xz;
        float q = clamp(dot(w - uLieA.xz, ab) / max(dot(ab, ab), 0.01), 0.0, 1.0);
        vec2 dv = w - (uLieA.xz + ab * q); float dd = length(dv);
        float pr = (1.0 - smoothstep(0.17, 0.36, dd)) * uLieA.w;
        press = max(press, pr); lean += dv / max(dd, 0.02) * pr * 1.1;

        float L = length(lean);
        float bend = atan(L) * 1.1;
        vec2 dir = lean / max(L, 0.001);
        float th = bend * t;
        vec2 arc = bend < 0.02 ? vec2(0.0, t) : vec2(1.0 - cos(th), sin(th)) / bend;
        float hgt = H * (1.0 - press * 0.82);
        vec3 p = vec3(w.x, f.r - 0.012, w.y);
        p.xz += dir * arc.x * H;
        p.y += arc.y * hgt;
        float wid = uBlade.z * (0.6 + 0.7 * seed.z) * (1.0 - t * t * 0.9) * (1.0 + r * 0.22) * step(0.002, H);
        p.xz += face * position.x * wid;
        vec3 tang = normalize(vec3(dir.x * sin(th), cos(th), dir.y * sin(th)));
        vec3 n = normalize(cross(vec3(face.x, 0.0, face.y), tang));
        vN = normalize(n + vec3(face.x, 0.0, face.y) * position.x * 0.55);
        vP = p;
        vT = vec3(t, seed.z, fract(seed.w * 13.7) * 0.7 + vnoise(w * 0.8) * 0.6);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uRoot, uTip, uDry, uSunD, uSun, uAmb, uFogC;
      uniform float uFogD;
      varying vec3 vN, vP, vT;
      void main(){
        vec3 V = normalize(cameraPosition - vP);
        vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
        vec3 alb = mix(uRoot, uTip, pow(vT.x, 0.8));
        alb = mix(alb, uDry, smoothstep(0.86, 1.15, vT.z) * 0.75 + 0.35 * smoothstep(0.8, 1.0, vT.x) * step(0.6, vT.y));
        alb *= 0.78 + 0.44 * vT.y;
        float ao = mix(0.34, 1.0, smoothstep(0.0, 0.75, vT.x));
        float nl = dot(N, uSunD);
        float front = max(nl, 0.0) * 0.75 + 0.12;
        float through = pow(max(dot(-V, uSunD), 0.0), 3.0) * 1.1 + max(-nl, 0.0) * 0.55;
        vec3 c = alb * uAmb * ao * (0.72 + 0.28 * N.y);
        c += alb * uSun * front * ao;
        c += alb * vec3(1.25, 1.2, 0.45) * uSun * through * ao * vT.x;
        vec3 H = normalize(V + uSunD);
        c += uSun * 0.05 * pow(max(dot(N, H), 0.0), 26.0) * ao;
        float d = length(cameraPosition - vP);
        c = mix(uFogC, c, exp(-d * d * uFogD * uFogD));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const dispose = geo.dispose.bind(geo);
  geo.dispose = () => { field.dispose(); dispose(); };
  return { mesh, uniforms };
}

/** Fine blades around the visitor plus a coarser ring further out. */
export function createMeadow(o: GrassOptions, quality: number, density = 1): { meshes: THREE.Mesh[]; layers: GrassField[] } {
  // Fewer blades are drawn a little broader, so the ground stays covered
  const n = (count: number) => Math.round(count * density);
  o = { ...o, width: o.width / Math.sqrt(density) };
  const field = landField(o);
  const near = createGrass({ ...o, radius: 3.2, segments: 3, count: n(34000 + 46000 * quality) }, field);
  const far = createGrass({ ...o, hollow: 2.3, segments: 2, width: o.width * 1.7, count: n(70000 + 110000 * quality) }, field);
  // Seen from afar a blade is a single sliver, so the field can run on to the trees
  const horizon = createGrass({ ...o, radius: o.radius * 2.3, hollow: o.radius * 0.62, segments: 1, width: o.width * 3.0, count: n(110000 + 120000 * quality) }, field);
  // One clock and one set of contact points for all
  for (const k of ['uTime', 'uWind', 'uMe', 'uFeet', 'uLieA', 'uLieB']) {
    for (const l of [far, horizon]) {
      (l.mesh.material as THREE.ShaderMaterial).uniforms[k] = near.uniforms[k];
      l.uniforms[k] = near.uniforms[k];
    }
  }
  return { meshes: [near.mesh, far.mesh, horizon.mesh], layers: [near, far, horizon] };
}
