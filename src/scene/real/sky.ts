import * as THREE from 'three';

/** Shared GLSL: looks up the photographed panorama in any direction. */
export const SKY_GLSL = /* glsl */ `
  uniform sampler2D uSkyTex;
  uniform float uSkyV0;
  vec3 skyAt(vec3 d){
    float u = atan(d.z, d.x) * 0.15915494 + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
    return textureLod(uSkyTex, vec2(u, clamp((v - uSkyV0) / (1.0 - uSkyV0), 0.002, 0.998)), 0.0).rgb;
  }
`;

/** Panoramas without a ground are stored as the top 17/32 of the sphere. */
export const SKY_ONLY_V0 = 15 / 32;

export interface SkyDome {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

export function createPhotoSky(tex: THREE.Texture, v0: number, drift = 0, night?: { turn: number }): SkyDome {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: {
      uSkyTex: { value: tex },
      uSkyV0: { value: v0 },
      uTwinkle: { value: 0 },
      uTime: { value: 0 },
      uDrift: { value: drift },
      uTurn: { value: night?.turn ?? 0 },
      uNight: { value: night ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform float uTwinkle, uTime, uDrift, uTurn, uNight;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        // Clouds move very slowly, the horizon stays put.
        float a = uTurn + uDrift * uTime * smoothstep(0.02, 0.5, d.y);
        d.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * d.xz;
        vec3 c = skyAt(d);
        if (uNight > 0.5) {
          // Long-exposure haze removed: dark between the stars, as dark-adapted eyes see it
          float l = max(dot(c, vec3(0.3, 0.5, 0.2)), 0.0001);
          c *= 1.35 * smoothstep(0.0, 0.11, l) * mix(0.30, 1.0, smoothstep(0.02, 0.16, l));
          c = mix(c, vec3(0.010, 0.014, 0.027), 1.0 - smoothstep(0.02, 0.30, d.y));
          // Glow of the city on the air above it
          vec3 w = normalize(vDir);
          c += vec3(0.20, 0.105, 0.045) * exp(-max(w.y, 0.0) * 13.0) * exp(-pow(atan(w.x, -w.z) / 0.62, 2.0));
        }
        if (uTwinkle > 0.0) {
          float l = dot(c, vec3(0.33));
          float n = sin(uTime * 2.3 + dot(floor(d * 90.0), vec3(12.9, 78.2, 37.7)));
          c *= 1.0 + uTwinkle * n * smoothstep(0.10, 0.45, l);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, material };
}
