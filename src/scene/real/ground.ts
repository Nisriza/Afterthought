import * as THREE from 'three';

/** Value noise + helpers shared by the ground shaders. */
export const NOISE_GLSL = /* glsl */ `
  float h21(vec2 p){ p = mod(p, 1024.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y);
  }
  float fbm(vec2 p){ return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.29 + vnoise(p * 4.31 + 3.7) * 0.16; }
`;

export interface GroundPatch {
  uniforms: Record<string, THREE.IUniform>;
  /** Declarations placed at the top of the fragment shader. */
  head: string;
  /** Vertex stage: may move `transformed`; `wp` is its world position. */
  vertex?: string;
  /** Runs after the photo colour is known. May set gWet, gFlat and edit diffuseColor. */
  color: string;
  /** Runs before lighting, may edit `normal` (view space) and roughnessFactor. */
  surface?: string;
  /** Runs last, may edit outgoing gl_FragColor (already display encoded). */
  final?: string;
}

/**
 * Photo-scanned ground. Adds world position, a second rotated sample that hides
 * tiling, and a wetness model on top of the standard PBR material.
 */
export function createGroundMaterial(
  tex: { map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture },
  tileMetres: number,
  patch: GroundPatch,
  params: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    roughnessMap: tex.arm,
    roughness: 1,
    metalness: 0,
    ...params,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, patch.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n{ vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz; ${patch.vertex ?? ''} }`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vW;\nfloat gWet = 0.0;\nfloat gFlat = 0.0;\nconst float TILE = ${(1 / tileMetres).toFixed(5)};\n${NOISE_GLSL}\n${patch.head}`
      )
      .replace(
        '#include <map_fragment>',
        `vec2 gUv = vW.xz * TILE;
         vec2 gUv2 = mat2(0.829, 0.559, -0.559, 0.829) * vW.xz * TILE * 0.61 + 0.37;
         float gMix = smoothstep(0.38, 0.62, vnoise(vW.xz * 0.33));
         vec3 gCol = mix(texture2D(map, gUv).rgb, texture2D(map, gUv2).rgb, gMix);
         gCol *= 0.86 + 0.28 * vnoise(vW.xz * 0.09 + 5.0);
         diffuseColor.rgb *= gCol;
         ${patch.color}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * mix(texture2D(roughnessMap, gUv).g, texture2D(roughnessMap, gUv2).g, gMix);
         roughnessFactor = mix(roughnessFactor, 0.24, gWet);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 mapN = mix(texture2D(normalMap, gUv).xyz, texture2D(normalMap, gUv2).xyz, gMix) * 2.0 - 1.0;
         mapN.xy *= normalScale * (1.0 - gFlat);
         // Ground is near level, so world XZ is a good tangent frame.
         vec3 wN = inverseTransformDirection(normal, viewMatrix);
         wN = normalize(wN + vec3(mapN.x, 0.0, -mapN.y));
         ${patch.surface ?? ''}
         normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);`
      )
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${patch.final ?? ''}`);
  };
  return mat;
}

/** A grid that is dense around the walking area and stretches out to the horizon. */
export function createGroundGrid(
  heightAt: (x: number, z: number) => number,
  opts: { near: number; far: number; segments: number; centreZ: number }
): THREE.BufferGeometry {
  const { near, far, segments, centreZ } = opts;
  const g = new THREE.PlaneGeometry(2, 2, segments, segments);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const warp = (t: number) => t * near + Math.sign(t) * Math.pow(Math.abs(t), 5) * (far - near);
  for (let i = 0; i < p.count; i++) {
    const x = warp(p.getX(i));
    const z = warp(p.getZ(i)) + centreZ;
    p.setXYZ(i, x, heightAt(x, z), z);
  }
  g.computeVertexNormals();
  return g;
}
