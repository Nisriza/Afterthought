import * as THREE from 'three';
import { SKY_GLSL } from './sky';

/** Sea is toward -Z. Shoreline metre mark when the water is fully drawn back. */
export const SHORE_Z = -12;
export const WAVE_PERIOD = 8;
const WAVE_SPEED = 2.1;
const WAVE_LENGTH = WAVE_PERIOD * WAVE_SPEED;

const fract = (v: number) => v - Math.floor(v);
const sstep = THREE.MathUtils.smoothstep;

export function beachHeight(x: number, z: number): number {
  const s = z - SHORE_Z;
  if (s < 0) return Math.max(-7, s * 0.07);
  const dune =
    (Math.sin(x * 0.1 + 0.8) * 0.16 + Math.sin(x * 0.1 + z * 0.09) * 0.3 + 0.3) * sstep(s, 9, 26);
  // The rise levels out inland, so the dunes can go on and on
  const rise = s < 40 ? s : 40 + 30 * (1 - Math.exp((40 - s) / 30));
  return rise * 0.052 + dune + sstep(s, 22, 60) * 2.4;
}

const cusp = (x: number) =>
  Math.sin(x * 0.21) * 0.7 + Math.sin(x * 0.083 + 1.7) * 1.5 + Math.sin(x * 0.47 + 0.6) * 0.3;

/** How far up the sand (metres past SHORE_Z) the water reaches right now. Mirrors the shader. */
export function swashFront(x: number, t: number): number {
  const f = (cusp(x) + WAVE_SPEED * t) / WAVE_LENGTH;
  const id = Math.floor(f);
  const u = fract(f);
  const reach = 4.2 + 1.25 * Math.sin(id * 2.4 + 0.5) + Math.sin(x * 0.55 + id * 1.9) * 0.45 + Math.sin(x * 1.3 + id) * 0.16;
  const rise = u < 0.27 ? Math.sin((u / 0.27) * 1.5708) : Math.pow(Math.cos(((u - 0.27) / 0.73) * 1.5708), 1.15);
  return reach * rise;
}

/** Fraction 0..1 through the current wave at x: 0 is the moment it reaches the sand. */
export function wavePhase(x: number, t: number): number {
  return (cusp(x) + WAVE_SPEED * t) / WAVE_LENGTH;
}

/** Water level, and how close the nearest crest is, at any point of the sea. Mirrors the shader. */
export function seaSurface(x: number, z: number, t: number): { y: number; crest: number } {
  const s = z - SHORE_Z;
  const f = (-s + cusp(x) + WAVE_SPEED * t) / WAVE_LENGTH;
  const q = fract(f);
  const crest = Math.exp(-q * 5) + Math.exp(-(1 - q) * 22);
  const along = 0.62 + 0.38 * Math.sin(x * 0.16 + f * 1.9);
  const amp = 1.8 * sstep(-s, 0.2, 5.5) * (1 - 0.76 * sstep(-s, 13, 40)) * along * (0.85 + 0.15 * Math.sin(f * 2.3));
  const off = sstep(-s, 4, 26);
  const h = amp * (crest - 0.28) + off * (0.07 * Math.sin(x * 0.19 + z * 0.33 + t * 0.95) + 0.05 * Math.sin(-x * 0.37 + z * 0.49 + t * 1.25) + 0.035 * Math.sin(x * 0.71 + z * 0.27 + t * 1.6));
  const bed = s < 0 ? Math.max(-7, s * 0.07) : s * 0.052;
  const film = 0.007 + 0.095 * THREE.MathUtils.clamp((swashFront(x, t) - s) / 3.5, 0, 1);
  return { y: Math.max(h, bed + film), crest };
}

export const WAVE_GLSL = /* glsl */ `
  const float SZ = ${SHORE_Z.toFixed(1)};
  const float WL = ${WAVE_LENGTH.toFixed(3)};
  const float WC = ${WAVE_SPEED.toFixed(3)};
  float cusp(float x){ return sin(x*0.21)*0.7 + sin(x*0.083+1.7)*1.5 + sin(x*0.47+0.6)*0.3; }
  float bedH(float s){ return s < 0.0 ? max(-7.0, s*0.07) : s*0.052; }
  float front(float x, float t){
    float f = (cusp(x) + WC*t)/WL, id = floor(f), u = fract(f);
    float reach = 4.2 + 1.25*sin(id*2.4+0.5) + sin(x*0.55+id*1.9)*0.45 + sin(x*1.3+id)*0.16;
    return reach * (u < 0.27 ? sin(u/0.27*1.5708) : pow(max(cos((u-0.27)/0.73*1.5708), 0.0), 1.15));
  }
  float maxReach(float x, float t){
    float id = floor((cusp(x) + WC*t)/WL);
    float a = 4.2 + 1.25*sin(id*2.4+0.5), b = 4.2 + 1.25*sin((id-1.0)*2.4+0.5);
    return max(a, b);
  }
  // x: crest profile, y: position inside the wave (0 = on the crest, growing behind it)
  vec2 crest(float x, float s, float t){
    float q = fract((-s + cusp(x) + WC*t)/WL);
    return vec2(exp(-q*5.0) + exp(-(1.0-q)*22.0), q);
  }
  float waveAmp(float x, float s, float t){
    float f = (-s + cusp(x) + WC*t)/WL;
    float along = 0.62 + 0.38*sin(x*0.16 + f*1.9);
    return 1.8 * smoothstep(0.2, 5.5, -s) * mix(1.0, 0.24, smoothstep(13.0, 40.0, -s)) * along * (0.85 + 0.15*sin(f*2.3));
  }
  float seaH(vec2 p, float t){
    float s = p.y - SZ;
    float h = waveAmp(p.x, s, t) * (crest(p.x, s, t).x - 0.28);
    float off = smoothstep(4.0, 26.0, -s);
    h += off * (0.07*sin(p.x*0.19 + p.y*0.33 + t*0.95) + 0.05*sin(-p.x*0.37 + p.y*0.49 + t*1.25) + 0.035*sin(p.x*0.71 + p.y*0.27 + t*1.6));
    return h;
  }
  float waterY(vec2 p, float t){
    float s = p.y - SZ;
    float film = 0.007 + 0.095 * clamp((front(p.x, t) - s) / 3.5, 0.0, 1.0);
    return max(seaH(p, t), bedH(s) + film);
  }
`;

export interface OceanLook {
  sky: THREE.Texture;
  skyV0: number;
  waterNormal: THREE.Texture;
  foam: THREE.Texture;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunPower: number;
  deep: THREE.Color;
  glow: THREE.Color;
  absorb: THREE.Vector3;
  foamColor: THREE.Color;
  haze: THREE.Color;
  glitter: number;
  /** Colour and density of the water seen from below. */
  murk: THREE.Color;
  murkDensity: number;
}

export function createOcean(look: OceanLook, quality: number): THREE.Mesh {
  const cols = Math.round(110 + 90 * quality);
  const rows = Math.round(130 + 110 * quality);
  const geo = new THREE.PlaneGeometry(2, 1, cols, rows);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i);
    const v = 0.5 - p.getY(i); // 0 on the sand .. 1 at the horizon
    const x = u * 38 + Math.sign(u) * Math.pow(Math.abs(u), 6) * 1400;
    const z = SHORE_Z + 7.0 - v * 54 - Math.pow(v, 7) * 1500;
    p.setXYZ(i, x, 0, z);
  }
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime: { value: 0 },
      uSkyTex: { value: look.sky },
      uSkyV0: { value: look.skyV0 },
      uNrm: { value: look.waterNormal },
      uFoam: { value: look.foam },
      uSun: { value: look.sunDir },
      uSunCol: { value: look.sunColor.clone().multiplyScalar(look.sunPower) },
      uDeep: { value: look.deep },
      uGlow: { value: look.glow },
      uAbs: { value: look.absorb },
      uFoamCol: { value: look.foamColor },
      uHaze: { value: look.haze },
      uGlit: { value: look.glitter },
      uUnder: { value: 0 },
      uMurk: { value: look.murk },
      uMurkD: { value: look.murkDensity },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vP;
      ${WAVE_GLSL}
      void main(){
        vec3 p = position;
        p.x += floor(cameraPosition.x);
        // Swim out and the fine part of the mesh comes along, still joined to the shore
        p.z += min(0.0, floor(cameraPosition.z - (SZ - 15.0))) * smoothstep(0.0, 8.0, SZ + 7.0 - p.z);
        p.y = waterY(p.xz, uTime);
        vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uGlit, uUnder, uMurkD; uniform vec3 uMurk;
      uniform sampler2D uNrm, uFoam;
      uniform vec3 uSun, uSunCol, uDeep, uGlow, uAbs, uFoamCol, uHaze;
      varying vec3 vP;
      ${SKY_GLSL}
      ${WAVE_GLSL}
      void main(){
        vec2 p = vP.xz; float t = uTime;
        float s = p.y - SZ;
        float R = front(p.x, t) + (texture2D(uFoam, p*0.21).b - 0.5) * 0.5;
        float edge = R - s;                         // > 0 inside the water
        if (edge < 0.0 && s > 0.0) discard;

        vec3 toCam = cameraPosition - vP;
        float dist = length(toCam);
        vec3 V = toCam / dist;

        // Shape of the big waves, from the same function that moves the mesh
        float e = 0.08 + dist * 0.006;
        float h0 = waterY(p, t);
        vec3 N = normalize(vec3(h0 - waterY(p + vec2(e, 0.0), t), e, h0 - waterY(p + vec2(0.0, e), t)));

        // Small wind ripples at several scales
        vec2 n1 = texture2D(uNrm, p*0.31 + vec2(0.021, 0.035)*t).xy - 0.5;
        vec2 n2 = texture2D(uNrm, p.yx*0.113 + vec2(-0.011, 0.017)*t).xy - 0.5;
        vec2 n3 = texture2D(uNrm, p*0.027 + vec2(0.004, 0.006)*t).xy - 0.5;
        float shallow = smoothstep(0.5, -7.0, s);
        vec2 rip = (n1*0.62 + n2.yx*0.62 + n3*0.55*smoothstep(8.0, 60.0, dist)) * mix(0.16, 0.62, shallow);
        rip *= 1.0 - 0.55*smoothstep(60.0, 420.0, dist);
        N = normalize(N + vec3(rip.x, 0.0, -rip.y));
        if (uUnder > 0.5) {
          // From below: the whole sky squeezed into one bright round window, silver all around it
          vec3 T = refract(-V, -normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.62)), 1.33);
          vec3 c = uMurk * 1.1;
          if (dot(T, T) > 0.01) {
            vec3 sk = skyAt(normalize(T)); sk /= 1.0 + 0.3 * max(max(sk.r, sk.g), sk.b);
            float ca = max(dot(T, N), 0.0);
            c = mix(sk, uMurk * 1.1, 0.02 + 0.98 * pow(1.0 - ca, 5.0));
            c += uSunCol * 0.5 * pow(max(dot(normalize(T), normalize(vec3(uSun.x, max(uSun.y, 0.35), uSun.z))), 0.0), 90.0);
          }
          float web = min(texture2D(uFoam, p*0.24 + t*vec2(0.02, 0.014)).g, texture2D(uFoam, p.yx*0.29 - t*vec2(0.017, 0.021)).g);
          c += web * 0.22 * (uMurk + 0.25);
          float a = exp(-dist*dist*uMurkD*uMurkD);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a);
          return;
        }
        float NV = max(dot(N, V), 0.0);
        NV = mix(NV, max(V.y, 0.0) + 0.10, smoothstep(50.0, 500.0, dist) * 0.7);

        // Ripples too small to draw still tilt the surface: a real sea is never a flat mirror
        float sg = mix(0.05, 0.20, smoothstep(1.0, 30.0, dist)) * mix(0.5, 1.0, shallow);
        float F = 0.02 + 0.98 * pow(1.0 - clamp(NV, 0.0, 1.0), 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
        vec3 Rf = reflect(-V, N);
        Rf.y = abs(Rf.y) + 0.015 + sg * 0.9;
        vec3 sky = skyAt(normalize(Rf));
        sky /= 1.0 + 0.35 * max(max(sky.r, sky.g), sky.b); // the eye adapts to bright cloud

        // Light travelling down to the sand and back up
        float depth = max(h0 - bedH(s), 0.0);
        float path = depth * (1.0 + 0.75 / max(V.y, 0.22));
        vec3 T = exp(-uAbs * path);
        vec2 cr = crest(p.x, s, t);
        float amp = waveAmp(p.x, s, t);
        float back = pow(max(dot(-V, normalize(vec3(uSun.x, 0.12, uSun.z))), 0.0), 2.0);
        vec3 body = uDeep + uGlow * (0.20 + 1.5 * back) * amp * cr.x * (1.0 - smoothstep(20.0, 70.0, dist)*0.6);

        // Sun glitter
        vec3 H = normalize(V + uSun);
        float a = mix(0.05, 0.16, smoothstep(4.0, 250.0, dist));
        float nh = max(dot(N, H), 0.0);
        float d = nh*nh*(a*a - 1.0) + 1.0;
        float spec = min(a*a / (3.1416*d*d), 14.0) * (0.02 + 0.98*pow(1.0 - max(dot(V, H), 0.0), 5.0)) * max(uSun.y + 0.06, 0.05) * mix(0.10, 1.0, smoothstep(0.02, 0.5, depth));

        // Foam: rolling crest, lace left behind it, and the lip on the sand
        vec3 f1 = texture2D(uFoam, p*0.23 + vec2(0.0, 0.05*t)).rgb;
        vec3 f2 = texture2D(uFoam, p.yx*0.095 + vec2(0.012*t, 0.0)).rgb;
        float f3 = texture2D(uFoam, p*0.83 + vec2(0.0, 0.03*t)).r;
        float lace = (f1.r*0.72 + f2.r*0.32) * (0.72 + 0.40*f3);
        float q = cr.y;
        float broken = smoothstep(17.5, 11.5, -s) * smoothstep(0.22, 0.60, amp*1.3 + f2.b*0.35);
        float surge = smoothstep(9.0, 3.0, -s);
        float roller = (exp(-q*mix(11.0, 5.5, surge)) + exp(-(1.0-q)*(24.0 + 22.0*f1.b))) * broken;
        float trail = exp(-q*2.2) * smoothstep(13.0, 3.0, -s) * smoothstep(0.3, -1.2, s) * 0.94;
        float lip = s > -1.5 ? smoothstep(0.30, 0.02, edge) * 0.95 + smoothstep(3.2, 0.0, edge) * 0.74 : 0.0;
        float sheet = smoothstep(0.0, 1.0, s + 1.0) * 0.42;
        float amt = clamp(max(max(roller*1.25, trail), max(lip, sheet)), 0.0, 1.15);
        float foam = smoothstep(1.0 - amt, 1.34 - amt*0.85, lace + 0.12);
        foam = max(foam, smoothstep(0.75, 1.1, roller + f1.g*0.35));
        foam *= 1.0 - smoothstep(120.0, 400.0, dist);
        float fshade = 0.66 + 0.26*f1.g + 0.20*f3*roller + 0.14*N.z;

        vec3 col = body * (1.0 - T) * (1.0 - F) + sky * F;
        float alpha = 1.0 - (1.0 - F) * dot(T, vec3(0.25, 0.5, 0.25));
        col += uSunCol * spec * (1.0 - foam);
        col = mix(col, uFoamCol * fshade, foam * 0.90);
        alpha = mix(alpha, 1.0, foam * 0.90);

        // Glitter: thousands of tiny facets, each flashing for an instant as it tips toward the sun
        vec2 sd = normalize(uSun.xz), vd = -normalize(toCam.xz);
        float az = atan(sd.x*vd.y - sd.y*vd.x, dot(sd, vd));
        float lane = exp(-pow(az / (0.07 + 1.1 / (1.0 + dist*0.16)), 2.0)) * 0.9 + 0.10 * exp(-pow(az / 0.75, 2.0));
        vec2 gp = vec2(az * 190.0, log(dist + 1.0) * 62.0);
        float gl = 0.0;
        for (int i = 0; i < 2; i++) {
          vec2 gi = floor(gp), gf = fract(gp) - 0.5;
          float r1 = fract(sin(dot(gi, vec2(12.99, 78.23)) + float(i)*3.1) * 43758.5), r2 = fract(r1 * 57.31 + 0.13), r3 = fract(r1 * 131.7);
          vec2 gd = gf - (vec2(r2, r3) - 0.5) * 0.6;
          float flash = pow(0.5 + 0.5*sin(t*(2.2 + 5.0*r2) + r3*40.0), 9.0);
          float star = exp(-dot(gd, gd)*46.0) + 0.35*exp(-abs(gd.x)*26.0 - abs(gd.y)*7.0) + 0.35*exp(-abs(gd.y)*26.0 - abs(gd.x)*7.0);
          gl += step(0.52, r1) * flash * star;
          gp = gp * 0.53 + 17.3;
        }
        col += normalize(uSunCol + 0.001) * vec3(1.5, 1.35, 1.2) * gl * lane * uGlit * 1.7 * smoothstep(0.03, 0.25, depth) * smoothstep(3.0, 7.5, dist) * (1.0 - foam);

        // Air between you and the horizon
        float hz = 1.0 - exp(-dist * 0.0011);
        col = mix(col, uHaze, hz); alpha = mix(alpha, 1.0, smoothstep(18.0, 60.0, -s));
        float inFade = s > 0.0 ? smoothstep(0.0, 0.05, edge) : 1.0;
        gl_FragColor = vec4(col, 1.0) ;
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * inFade, alpha * inFade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Water torn off the breaking crests: heavy drops that arc forward, and mist that hangs behind. */
export function createSpray(color: THREE.Color, count: number): THREE.Points {
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4).map(() => Math.random());
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uTime: { value: 0 }, uC: { value: color }, uH: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform float uTime, uH; varying float vA; varying float vM;
      ${WAVE_GLSL}
      float hs(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        float mist = step(0.72, seed.w);
        float T = mix(0.75 + 0.35 * seed.y, 1.7, mist);
        float k = uTime / T + seed.z * 17.0, id = floor(k), ph = fract(k);
        float tb = (id - seed.z * 17.0) * T;
        float a = hs(seed.x * 91.0 + id * 1.37), b = hs(seed.y * 57.0 + id * 2.11), c = hs(seed.w * 33.0 + id * 3.7);
        float x = cameraPosition.x + (a - 0.5) * (18.0 + 30.0 * c);
        float away = WL * (1.0 - fract((cusp(x) + WC * tb) / WL));
        float s0 = -away;
        float amp = waveAmp(x, s0, tb);
        float live = smoothstep(1.2, 3.0, away) * (1.0 - smoothstep(9.5, 13.0, away)) * smoothstep(0.22, 0.5, amp);
        // Spray comes in bursts where the lip lands
        live *= step(0.35, sin(x * 1.7 + floor(tb * 2.0) * 2.1) * 0.5 + 0.5);
        float tt = ph * T;
        vec3 v = vec3((b - 0.5) * 1.2, (0.7 + 2.6 * c) * (0.5 + amp), WC + 0.3 + 1.5 * b);
        v = mix(v, vec3((b - 0.5) * 0.5, 0.45 + 0.5 * c, WC * 0.72), mist);
        vec3 p = vec3(x, amp * 0.74 + 0.02, SZ + s0 + 0.2) + v * tt;
        p.y -= mix(4.9, 0.25, mist) * tt * tt;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = mix(0.018 + 0.035 * seed.y * seed.y, 0.34 + 0.5 * ph, mist);
        gl_PointSize = live > 0.01 ? clamp(uH * size / -mv.z, 1.2, 90.0) : 0.0;
        vM = mist;
        vA = live * (1.0 - ph) * smoothstep(0.0, 0.08, ph) * mix(0.9, 0.10, mist) * step(-0.05, p.y);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uC; varying float vA; varying float vM;
      void main(){
        float r = length(gl_PointCoord * 2.0 - 1.0);
        float a = mix(smoothstep(1.0, 0.45, r), exp(-r * r * 3.5) - 0.03, vM) * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uC, a);
        #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 8;
  return p;
}
