import * as THREE from 'three';
import { NOISE_GLSL } from './ground';
import { SKY_GLSL } from './sky';

export interface StreamLook {
  /** Centre line: u runs downstream in metres. */
  centre: (u: number) => [number, number];
  from: number;
  to: number;
  half: number;
  level: (u: number) => number;
  bed: (x: number, z: number) => number;
  speed: number;
  ripple: number;
  sky: THREE.Texture;
  skyV0: number;
  skyGain: number;
  normal: THREE.Texture;
  foam: THREE.Texture;
  deep: THREE.Color;
  absorb: THREE.Vector3;
  sunDir: THREE.Vector3;
  sun: THREE.Color;
  lamps?: THREE.Vector3[];
  lampColor?: THREE.Color;
  rain?: boolean;
  /** Lamp strengths, 0..1. */
  lampW?: number[];
  /** GLSL body returning 0 (still) .. 1 (white water) for world `x`. */
  rapid?: string;
  murk?: THREE.Color;
  murkDensity?: number;
  /** Metres at which the water melts into the distance. */
  fade: [number, number];
}

const RINGS = 10;

/** Clear running water: you see the bed through it, the sky on it, and rings where it is touched. */
export class Stream {
  readonly mesh: THREE.Mesh;
  readonly under: THREE.IUniform = { value: 0 };
  private rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0));
  private next = 0;
  private time = 0;
  private mat: THREE.ShaderMaterial;

  constructor(o: StreamLook) {
    const NU = Math.round((o.to - o.from) * 1.6), NV = 14;
    const p: number[] = [], f: number[] = [], w: number[] = [], ix: number[] = [];
    for (let i = 0; i <= NU; i++) {
      const u = o.from + ((o.to - o.from) * i) / NU;
      const [cx, cz] = o.centre(u), [nx, nz] = o.centre(u + 0.2);
      const l = Math.hypot(nx - cx, nz - cz) || 1;
      const dx = (nx - cx) / l, dz = (nz - cz) / l;
      for (let j = 0; j <= NV; j++) {
        const v = (j / NV - 0.5) * 2 * o.half;
        const x = cx - dz * v, z = cz + dx * v, y = o.level(u);
        p.push(x, y, z);
        f.push(u, v);
        w.push(y - o.bed(x, z), Math.min(1, Math.min(i, NU - i) / 4));
        if (i < NU && j < NV) { const a = i * (NV + 1) + j; ix.push(a, a + 1, a + NV + 1, a + 1, a + NV + 2, a + NV + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('flow', new THREE.Float32BufferAttribute(f, 2));
    g.setAttribute('deepness', new THREE.Float32BufferAttribute(w, 2));
    g.setIndex(ix);
    const lamps = Array.from({ length: 4 }, (_, i) => o.lamps?.[i] ?? new THREE.Vector3(0, -999, 0));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      uniforms: {
        uShift: { value: 0 }, uUnder: this.under, uMurk: { value: o.murk ?? o.deep }, uMurkD: { value: o.murkDensity ?? 0.2 }, uFade: { value: new THREE.Vector2(...o.fade) }, uLampW: { value: o.lampW ?? [1, 1, 1, 1] },
        uT: { value: 0 }, uSkyTex: { value: o.sky }, uSkyV0: { value: o.skyV0 }, uGain: { value: o.skyGain },
        uN: { value: o.normal }, uF: { value: o.foam }, uDeep: { value: o.deep }, uAbs: { value: o.absorb },
        uSun: { value: o.sunDir }, uSunC: { value: o.sun }, uSpeed: { value: o.speed }, uRip: { value: o.ripple },
        uRing: { value: this.rings }, uLamp: { value: lamps }, uLampC: { value: o.lampColor ?? new THREE.Color(0) }, uRain: { value: o.rain ? 1 : 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 flow, deepness; uniform float uShift, uT; varying vec3 vP; varying vec2 vF, vD;
        float rapidAt(float x){ ${o.rapid ?? 'return 0.0;'} }
        void main(){ vP = (modelMatrix * vec4(position, 1.0)).xyz;
          vP.y += rapidAt(vP.x) * (0.050*sin(vP.x*2.6 - uT*3.4) + 0.035*sin(vP.x*1.7 + vP.z*2.3 - uT*2.6)); vF = flow + vec2(uShift, 0.0); vD = deepness; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uFade; uniform float uLampW[4]; uniform float uT, uGain, uSpeed, uRip, uRain; uniform sampler2D uN, uF;
        uniform vec3 uDeep, uAbs, uSun, uSunC, uLamp[4], uLampC; uniform vec4 uRing[${RINGS}];
        varying vec3 vP; varying vec2 vF, vD;
        uniform float uUnder, uMurkD; uniform vec3 uMurk;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        float rapidAt(float x){ ${o.rapid ?? 'return 0.0;'} }
        void main(){
          float rap = rapidAt(vP.x), spd = uSpeed * (1.0 + 2.6 * rap);
          float depth = vD.x + (fbm(vP.xz * 2.3) - 0.5) * 0.05;
          if (depth < 0.0) discard;
          vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
          // Two copies of the flow, cross-faded, so it never visibly repeats or slides as a sheet
          float k = uT * 0.28; float a = fract(k), b = fract(k + 0.5);
          vec2 f1 = vF - vec2(spd * (a - 0.5) / 0.28, 0.0), f2 = vF - vec2(spd * (b - 0.5) / 0.28, 0.0);
          float mixK = abs(a * 2.0 - 1.0);
          vec2 n1 = mix(texture2D(uN, f1 * vec2(0.34, 0.60)).xy, texture2D(uN, f2 * vec2(0.34, 0.60) + 0.37).xy, mixK) - 0.5;
          vec2 n2 = mix(texture2D(uN, f1.yx * 0.17).xy, texture2D(uN, f2.yx * 0.17 + 0.6).xy, mixK) - 0.5;
          vec2 n = (n1 + n2) * uRip * (1.0 + 2.8 * rap);
          n -= rap * vec2(0.13*cos(vP.x*2.6 - uT*3.4) + 0.06*cos(vP.x*1.7 + vP.z*2.3 - uT*2.6), 0.08*cos(vP.x*1.7 + vP.z*2.3 - uT*2.6));
          for (int i = 0; i < ${RINGS}; i++) {
            float age = uT - uRing[i].z; if (age < 0.0 || age > 4.0) continue;
            vec2 d = vP.xz - uRing[i].xy; float l = length(d);
            float w = (l - age * 0.55) * 26.0;
            n += d / max(l, 0.02) * sin(w) * exp(-w * w * 0.016) * exp(-age * 1.1) * 0.30 * uRing[i].w;
          }
          if (uRain > 0.5) {
            vec2 g = vP.xz * 5.5, id = floor(g);
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              vec2 c = id + vec2(i, j); float r = h21(c); float kk = uT * (0.9 + r) + r * 13.0, cy = floor(kk), ph = fract(kk);
              vec2 d = g - c - vec2(h21(c + cy), h21(c.yx + cy * 1.7)); float l = length(d), w = (l - ph) * 22.0;
              n += d / max(l, 0.01) * sin(w) * exp(-w * w * 0.09) * (1.0 - ph) * (1.0 - ph) * 0.30;
            }
          }
          vec3 N = normalize(vec3(n.x, 1.0, n.y));
          if (uUnder > 0.5) {
            vec3 T = refract(-V, -N, 1.33); vec3 c = uMurk * 1.1;
            if (dot(T, T) > 0.01) { vec3 sk = skyAt(normalize(vec3(T.x, abs(T.y), T.z))) * uGain; c = mix(sk, c, 0.02 + 0.98 * pow(1.0 - max(dot(T, N), 0.0), 5.0)); }
            float a2 = exp(-dist*dist*uMurkD*uMurkD) * vD.y;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
            gl_FragColor = vec4(gl_FragColor.rgb * a2, a2);
            return;
          }
          float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0) / 1.35;
          vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
          vec3 sky = skyAt(normalize(R)) * uGain;
          float path = depth * (1.0 + 0.75 / max(V.y, 0.25));
          vec3 T = exp(-uAbs * path);
          vec3 col = uDeep * (1.0 - T) * (1.0 - F) + sky * F;
          float alpha = 1.0 - (1.0 - F) * dot(T, vec3(0.3, 0.45, 0.25));
          vec3 H = normalize(V + uSun);
          col += uSunC * pow(max(dot(N, H), 0.0), 700.0) * 0.55;
          for (int i = 0; i < 4; i++) {
            vec3 L = uLamp[i] - vP; float dl = length(L); L /= dl;
            col += uLampC * uLampW[i] * (pow(max(dot(normalize(V + L), N), 0.0), 260.0) * 1.9) / (1.0 + dl * dl * 0.05);
          }
          // light focused on the bed, and a little froth where it meets the bank
          float ca = min(texture2D(uF, vP.xz * 0.36 + uT * vec2(0.05, 0.02)).g, texture2D(uF, vP.zx * 0.41 - uT * vec2(0.03, 0.05)).g);
          col += uSunC * ca * T * 0.10 * smoothstep(0.03, 0.2, depth) * (1.0 - F);
          float froth = smoothstep(0.07, 0.0, depth) * smoothstep(0.35, 0.8, mix(texture2D(uF, f1 * 0.5).r, texture2D(uF, f2 * 0.5 + 0.3).r, mixK) + 0.15);
          col = mix(col, vec3(0.75) * mix(0.25 + uGain * 0.6, 0.16, uRain), froth * mix(0.5, 0.35, uRain)); alpha = mix(alpha, 1.0, froth * mix(0.5, 0.35, uRain));
          // White water: torn streaks racing down between the stones, thickest on the shoulders of the waves
          if (rap > 0.01) {
            float s1 = mix(texture2D(uF, f1 * vec2(0.20, 0.55)).r, texture2D(uF, f2 * vec2(0.20, 0.55) + 0.4).r, mixK);
            float s2 = mix(texture2D(uF, f1 * vec2(0.55, 0.9) + 0.2).r, texture2D(uF, f2 * vec2(0.55, 0.9) + 0.7).r, mixK);
            float hump = 0.5 + 0.5 * sin(vP.x*2.6 - uT*3.4 + 0.9);
            float wf = smoothstep(0.24, 0.66, s1 * 0.62 + s2 * 0.45 + hump * 0.16 + 0.34 * fbm(vP.xz * vec2(0.55, 0.9)) - 0.12) * rap;
            col = mix(col, vec3(0.80, 0.84, 0.82) * (0.30 + uGain * 0.55), wf * 0.85); alpha = mix(alpha, 1.0, wf * 0.85);
          }
          float soft = smoothstep(0.0, 0.035, depth) * vD.y * (1.0 - smoothstep(uFade.x, uFade.y, dist));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * soft, alpha * soft);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Carry the whole stretch along; the flow pattern stays where it is in the world. */
  shift(x: number, z: number, along: number): void {
    this.mesh.position.set(x, 0, z);
    this.mat.uniforms.uShift.value = along;
  }

  ring(x: number, z: number, strength: number): void {
    this.rings[this.next++ % RINGS].set(x, z, this.time, strength);
  }

  update(t: number): void {
    this.time = t;
    this.mat.uniforms.uT.value = t;
  }
}

/** One fish, 1 m long, nose toward -Z. */
export function fishGeometry(): THREE.BufferGeometry {
  const L = 30, A = 14;
      const p: number[] = [], c: number[] = [], ix: number[] = [];
      for (let i = 0; i <= L; i++) {
        const s = i / L;
        const body = Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + s * 0.97)), 0.75) * (1 - 0.72 * Math.pow(s, 2.2));
        const w = 0.066 * body, h = 0.105 * body + 0.004;
        for (let j = 0; j <= A; j++) {
          const a = (j / A) * Math.PI * 2;
          p.push(Math.sin(a) * w, Math.cos(a) * h, (s - 0.45) * 0.86);
          const top = 0.5 + 0.5 * Math.cos(a);
          const spot = 0.85 + 0.15 * Math.sin(s * 60 + a * 5) * Math.sin(a * 9 + s * 20);
          const v = (1 - 0.72 * Math.pow(top, 0.8)) * spot;
          c.push(v * 0.92, v * 0.9, v * 0.78);
          if (i < L && j < A) { const q = i * (A + 1) + j; ix.push(q, q + A + 1, q + 1, q + 1, q + A + 1, q + A + 2); }
        }
      }
      const fin = (pts: number[][], tone: number) => { const b = p.length / 3; pts.forEach((q) => { p.push(...q); c.push(tone, tone * 0.85, tone * 0.6); }); for (let i = 1; i < pts.length - 1; i++) ix.push(b, b + i, b + i + 1); };
      fin([[0, 0, 0.43], [0, 0.055, 0.50], [0, 0.125, 0.63], [0, 0.03, 0.565], [0, -0.03, 0.565], [0, -0.125, 0.63], [0, -0.055, 0.50]], 0.36);
      fin([[0, 0.09, -0.10], [0, 0.155, -0.02], [0, 0.10, 0.14], [0, 0.07, 0.15]], 0.34);
      for (const s of [-1, 1]) { fin([[0.055 * s, -0.03, -0.20], [0.14 * s, -0.06, -0.10], [0.10 * s, -0.06, -0.06]], 0.42); fin([[0.03 * s, -0.08, 0.06], [0.09 * s, -0.11, 0.14], [0.05 * s, -0.09, 0.15]], 0.42); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      return g;
}

/** River fish: they hold against the current, drift, and dart away from your feet. */
export class Fish {
  readonly group = new THREE.Group();
  /** Which repeat of the river they live in. */
  z = 0;
  private list: Array<{ m: THREE.Mesh; u: number; v: number; home: number; homeV: number; yaw: number; sp: number; ph: number; kick: { value: number }; fear: number }> = [];

  constructor(n: number, private o: { centre: (u: number) => [number, number]; half: number; bed: (x: number, z: number) => number; level: number; from: number; to: number }) {
    const geo = fishGeometry();
    const tones = [0xc9b98a, 0xa9ad88, 0xd6b078, 0xff8a3c, 0xffffff];
    for (let i = 0; i < n; i++) {
      const kick = { value: 0 };
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, color: tones[i % 4 === 3 ? 3 : i % 5 === 2 ? 4 : i % 3], roughness: 0.34, metalness: 0.1, side: THREE.DoubleSide });
      mat.onBeforeCompile = (s) => {
        s.uniforms.uKick = kick;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uKick;').replace('#include <begin_vertex>', `#include <begin_vertex>
          float along = position.z + 0.39;
          transformed.x += sin(uKick - along * 6.0) * 0.085 * along * along * 1.6;`);
      };
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.scale.setScalar(0.62 + Math.random() * 0.42);
      const home = o.from + (o.to - o.from) * (0.15 + 0.7 * ((i + Math.random()) / n));
      const homeV = (Math.random() - 0.5) * o.half * 0.9;
      this.list.push({ m, u: home, v: homeV, home, homeV, yaw: 0, sp: 0, ph: Math.random() * 20, kick, fear: 0 });
      this.group.add(m);
    }
  }

  update(t: number, dt: number, feet: Array<{ x: number; z: number; wet: boolean }>, calm: boolean, me: THREE.Vector3): void {
    const mid = (this.o.from + this.o.to) / 2, span = (this.o.to - this.o.from) * 1.25;
    for (const f of this.list) {
      // Keep the shoal near whoever is watching
      const k = Math.round((me.x - mid - (f.home - mid)) / span) * span;
      f.home += k; f.u += k;
      const slow = calm ? 0.4 : 1;
      let du = (f.home + Math.sin(t * 0.11 + f.ph) * 2.6 - f.u) * 0.22;
      let dv = (f.homeV + Math.sin(t * 0.17 + f.ph * 2) * this.o.half * 0.35 - f.v) * 0.3;
      const [x, z] = this.at(f.u, f.v);
      for (const q of feet) {
        if (!q.wet) continue;
        const d = Math.hypot(x - q.x, z - q.z);
        if (d < 1.5) f.fear = Math.max(f.fear, 1.5 - d), du += Math.sign(x - q.x || 1) * 3.2 * (1.5 - d), dv += Math.sign(z - q.z || 1) * 1.1 * (1.5 - d);
      }
      f.fear *= Math.exp(-dt * 1.2);
      f.u += du * dt * slow;
      f.v = THREE.MathUtils.clamp(f.v + dv * dt * slow, -this.o.half * 0.62, this.o.half * 0.62);
      const speed = Math.hypot(du, dv);
      // Nose into the current unless it is going somewhere
      const want = Math.atan2(-(du - 0.5), -dv * 1.4);
      f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * (1 - Math.exp(-dt * (1.3 + speed * 3)));
      f.kick.value += dt * (4.2 + speed * 9) * slow;
      const [nx, nz] = this.at(f.u, f.v);
      const bed = this.o.bed(nx, nz);
      const y = THREE.MathUtils.clamp(bed + 0.15 + 0.05 * Math.sin(t * 0.5 + f.ph), bed + 0.05, this.o.level - 0.07);
      f.m.position.set(nx, y, nz);
      f.m.rotation.set(0, f.yaw, 0);
    }
  }

  private at(u: number, v: number): [number, number] {
    const [cx, cz] = this.o.centre(u), [nx, nz] = this.o.centre(u + 0.2);
    const l = Math.hypot(nx - cx, nz - cz) || 1;
    return [cx - ((nz - cz) / l) * v, cz + ((nx - cx) / l) * v + this.z];
  }
}
