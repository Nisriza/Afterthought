import * as THREE from 'three';

/** World XZ box that stays dry, plus its roof height. */
export interface DryBox { min: THREE.Vector2; max: THREE.Vector2; roof: number }

const LIGHTS = 4;

export interface RainLook {
  dry: DryBox;
  lamps: THREE.Vector3[];
  /** Strength of each lamp, 0..1. */
  lampW: number[];
  lampColor: THREE.Color;
  ambient: THREE.Color;
}

/** Falling drops around the visitor, lit by the street lamps, and the splashes they make. */
export function createRain(look: RainLook, count: number) {
  const group = new THREE.Group();
  const lamps = Array.from({ length: LIGHTS }, (_, i) => look.lamps[i] ?? new THREE.Vector3(0, -999, 0));
  const shared = {
    uTime: { value: 0 },
    uAmount: { value: 1 },
    uDryA: { value: look.dry.min },
    uDryB: { value: look.dry.max },
    uRoof: { value: look.dry.roof },
    uLamps: { value: lamps },
    uLampW: { value: look.lampW },
    uLampC: { value: look.lampColor },
    uAmb: { value: look.ambient },
  };
  const LIT = /* glsl */ `
    uniform vec3 uLamps[${LIGHTS}]; uniform float uLampW[${LIGHTS}]; uniform vec3 uLampC, uAmb;
    uniform vec2 uDryA, uDryB; uniform float uRoof, uTime, uAmount;
    vec3 litAt(vec3 p){
      vec3 c = uAmb;
      for (int i = 0; i < ${LIGHTS}; i++) { vec3 d = uLamps[i] - p; c += uLampC * uLampW[i] / (1.0 + dot(d, d) * 0.55); }
      return c;
    }
    float isDry(vec3 p){ vec2 a = step(uDryA, p.xz) * step(p.xz, uDryB); return a.x * a.y * step(p.y, uRoof); }
  `;
  const quad = new THREE.PlaneGeometry(1, 1);

  const layer = (n: number, box: [number, number], width: number, length: number, alpha: number) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    const seed = new Float32Array(n * 4).map(() => Math.random());
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { ...shared, uBox: { value: new THREE.Vector2(...box) }, uSize: { value: new THREE.Vector3(width, length, alpha) } },
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform vec2 uBox; uniform vec3 uSize;
        varying vec2 vQ; varying vec3 vC;
        ${LIT}
        void main(){
          float sp = 7.2 + seed.w * 2.2;
          vec3 c = vec3(seed.x * uBox.x, seed.y * uBox.y - uTime * sp, seed.z * uBox.x);
          c.x += uTime * 0.35;
          vec3 half3 = vec3(uBox.x, uBox.y, uBox.x) * 0.5;
          c = mod(c - cameraPosition + half3, half3 * 2.0) - half3 + cameraPosition;
          float on = step(seed.w, uAmount) * (1.0 - isDry(c));
          vec3 fall = normalize(vec3(0.045, -1.0, 0.0));
          vec3 side = normalize(cross(fall, cameraPosition - c));
          float d = length(cameraPosition - c);
          float w = max(uSize.x, d * 0.00085);
          vec3 p = c + side * position.x * w * on + fall * position.y * uSize.y * (0.7 + 0.6 * seed.w);
          vQ = position.xy * 2.0;
          vC = litAt(c) * uSize.z * (uSize.x / w) * smoothstep(0.12, 0.45, d) * (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, d)) * on;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ; varying vec3 vC;
        void main(){
          float a = (1.0 - vQ.x*vQ.x);
          float core = smoothstep(0.9, 0.2, abs(vQ.x + 0.25)) * 0.6 + a * 0.5;
          float end = smoothstep(1.0, 0.45, abs(vQ.y));
          gl_FragColor = vec4(vC * core * end, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    group.add(mesh);
  };
  layer(count, [17, 11], 0.0016, 0.24, 0.6);
  layer(Math.round(count * 0.05), [2.6, 2.6], 0.0014, 0.085, 0.42); // the drops that pass right in front of the eyes

  // Splash crowns
  const sn = Math.round(count * 0.30);
  const sg = new THREE.InstancedBufferGeometry();
  sg.index = quad.index;
  sg.setAttribute('position', quad.attributes.position);
  sg.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(sn * 4).map(() => Math.random()), 4));
  sg.instanceCount = sn;
  const sm = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      varying vec2 vQ; varying vec3 vC; varying vec2 vS;
      ${LIT}
      float hs(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        float T = 0.30 + seed.z * 0.14;
        float k = uTime / T + seed.w * 9.0;
        float id = floor(k), ph = fract(k);
        vec2 o = vec2(hs(seed.x * 91.0 + id * 1.37), hs(seed.y * 57.0 + id * 2.11));
        float R = 6.0;
        vec2 c = mod(o * R * 2.0 - cameraPosition.xz + R, R * 2.0) - R;
        float d = length(c);
        vec3 w = vec3(c.x + cameraPosition.x, 0.012, c.y + cameraPosition.z);
        float on = step(seed.w, uAmount) * (1.0 - isDry(w));
        float size = (0.030 + 0.042 * seed.x) * (0.55 + 0.75 * ph) * on;
        vec3 side = normalize(vec3(-(cameraPosition.z - w.z), 0.0, cameraPosition.x - w.x));
        vec3 p = w + side * position.x * 2.0 * size + vec3(0.0, (position.y + 0.5) * 1.7 * size, 0.0);
        vQ = vec2(position.x * 2.0, position.y + 0.5); vS = vec2(ph, seed.x * 30.0 + id);
        vC = litAt(w) * (1.0 - ph) * 2.4 * (1.0 - smoothstep(R * 0.6, R, d)) * on;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying vec3 vC; varying vec2 vS;
      float hs(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        float ph = vS.x, a = 0.0;
        // thin crown
        float rim = 0.35 + 0.5 * ph, h = 0.55 * sin(3.1416 * min(1.0, ph * 1.3 + 0.1));
        float wall = smoothstep(0.10, 0.0, abs(abs(vQ.x) - rim * (0.7 + 0.4 * vQ.y))) * step(vQ.y, h);
        a += wall * 0.45 + smoothstep(0.08, 0.0, vQ.y) * step(abs(vQ.x), rim) * 0.4;
        // droplets thrown up and falling back
        for (int i = 0; i < 6; i++) {
          float s = float(i) * 3.7 + vS.y;
          float vx = (hs(s) - 0.5) * 1.9, vy = 1.3 + hs(s + 1.0) * 1.9;
          vec2 q = vec2(vx * ph, vy * ph - 2.5 * ph * ph);
          a += smoothstep(0.075, 0.02, length((vQ - q) * vec2(1.15, 1.0)));
        }
        gl_FragColor = vec4(vC * a, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const splash = new THREE.Mesh(sg, sm);
  splash.frustumCulled = false;
  splash.renderOrder = 19;
  group.add(splash);
  return { group, uniforms: shared, splash };
}

/** Real droplets kicked up by a shoe landing in water. */
export class StepSplash {
  readonly points: THREE.Points;
  private n = 700;
  private p = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private max = new Float32Array(this.n).fill(1);
  private head = 0;
  private ground = new Float32Array(this.n);

  constructor(color: THREE.Color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('life', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: { uC: { value: color }, uH: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute float life; varying float vL; uniform float uH;
        void main(){
          vL = life; vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = life > 0.0 ? clamp(uH * 0.0062 / -mv.z, 1.2, 14.0) * (0.5 + fract(life * 37.0) * 0.8) : 0.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uC; varying float vL;
        void main(){
          vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q);
          if (r > 1.0 || vL <= 0.0) discard;
          float hi = smoothstep(0.35, 0.0, length(q - vec2(-0.3, -0.35)));
          gl_FragColor = vec4(uC * (1.15 - 0.5 * r) + hi * 0.4, (1.0 - r * r) * 0.62 * min(1.0, vL * 4.0));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 18;
  }

  burst(x: number, y: number, z: number, strength: number, push = 0): void {
    const count = Math.round(46 * strength);
    for (let i = 0; i < count; i++) {
      const k = this.head++ % this.n;
      const a = Math.random() * Math.PI * 2;
      const out = (0.35 + Math.random() * 0.95) * (0.6 + strength * 0.5);
      this.p.set([x + Math.cos(a) * 0.055, y + 0.01, z + Math.sin(a) * 0.055], k * 3);
      this.vel.set([Math.cos(a) * out, 0.6 + Math.random() * 1.7 * strength, Math.sin(a) * out + push * (0.4 + Math.random())], k * 3);
      this.life[k] = this.max[k] = 0.7 + Math.random() * 0.3;
      this.ground[k] = y;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.vel[i * 3 + 1] -= 9.8 * dt;
      for (let a = 0; a < 3; a++) this.p[i * 3 + a] += this.vel[i * 3 + a] * dt;
      this.life[i] = this.p[i * 3 + 1] < this.ground[i] ? 0 : this.life[i] - dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.life.needsUpdate = true;
  }
}

/**
 * Water on the eyes: drops land on the lashes, bend the view behind them, run
 * down and dry. Optionally the eyelids blink. Drawn over the finished frame.
 */
export class WetEyes {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private frame: THREE.FramebufferTexture | null = null;
  private mat: THREE.ShaderMaterial;
  private geo = new THREE.PlaneGeometry(2, 2);
  private size = new THREE.Vector2();
  private nextBlink = 4;
  private blinkT = -1;
  private wet = 0;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: { uF: { value: null }, uT: { value: 0 }, uWet: { value: 0 }, uLid: { value: 0 }, uAsp: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uF; uniform float uT, uWet, uLid, uAsp; varying vec2 vUv;
        vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
        // returns lens offset (xy) and coverage (z)
        vec3 drops(vec2 uv, float scale, float seed, float amount){
          vec2 g = uv * scale; vec2 id = floor(g); vec3 acc = vec3(0.0);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 c = id + vec2(i, j);
            vec3 r = h3(c + seed);
            float period = 5.0 + r.z * 7.0;
            float k = uT / period + r.x * 10.0; float cyc = floor(k), f = fract(k);
            vec3 r2 = h3(c + seed + cyc * 7.13);
            if (r2.z > amount) continue;
            vec2 o = vec2(r2.x, r2.y) * 0.8 + 0.1;
            float slide = smoothstep(0.45, 1.0, f); o.y -= slide * slide * 0.5 * step(0.5, r.y);
            vec2 d = g - c - o;
            d.x += sin(d.y * 7.0 + r.x * 9.0) * 0.02; d.y *= 0.8; d += 0.035 * sin(d.yx * 17.0 + r.xy * 20.0);
            float rad = (0.11 + 0.20 * r2.x * r2.y) * smoothstep(0.0, 0.015, f) * (1.0 - smoothstep(0.55, 1.0, f));
            float q = length(d) / max(rad, 0.001);
            if (q < 1.0) { float m = smoothstep(1.0, 0.35, q); acc.xy += -d / rad * (0.5 + q) * m; acc.z = max(acc.z, m); }
          }
          return acc;
        }
        void main(){
          vec2 uv = vUv, a = vec2(vUv.x * uAsp, vUv.y);
          // Lashes catch water around the edge of sight, the centre stays clear
          float rim = smoothstep(0.16, 0.62, length((uv - vec2(0.5, 0.46)) * vec2(1.0, 1.15)));
          float w = uWet * mix(0.10, 1.0, rim);
          vec3 d = drops(a, 8.0, 3.1, w * 0.34) + drops(a + 4.3, 15.0, 8.7, w * 0.36);
          vec2 off = d.xy * vec2(0.055 / uAsp, 0.055);
          float cover = min(d.z, 1.0);
          vec3 c = texture2D(uF, uv + off).rgb;
          if (cover > 0.01) {
            // soft, because it is far too close to focus on
            vec2 b = vec2(0.006 / uAsp, 0.006);
            vec3 s = texture2D(uF, uv+off+b).rgb + texture2D(uF, uv+off-b).rgb + texture2D(uF, uv+off+vec2(b.x,-b.y)).rgb + texture2D(uF, uv+off-vec2(b.x,-b.y)).rgb;
            c = mix(c, s * 0.25 * 1.06 + 0.012, cover);
          }
          if (uLid > 0.0) {
            float curve = (uv.x - 0.5) * (uv.x - 0.5) * 0.35;
            float top = mix(1.25, 0.34, uLid) + curve * -1.0, bot = mix(-0.25, 0.30, uLid) + curve * 0.4;
            float open = smoothstep(top, top - 0.10, uv.y) * smoothstep(bot, bot + 0.08, uv.y);
            c *= mix(0.05, 1.0, open);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const m = new THREE.Mesh(this.geo, this.mat);
    m.frustumCulled = false;
    this.scene.add(m);
  }

  render(r: THREE.WebGLRenderer, dt: number, o: { exposed: number; blink: boolean; calm: boolean }): void {
    this.wet += (o.exposed - this.wet) * (1 - Math.exp(-dt * (o.exposed > this.wet ? 0.7 : 0.28)));
    const u = this.mat.uniforms;
    u.uT.value += dt * (o.calm ? 0.4 : 1);
    let lid = 0;
    if (o.blink && !o.calm) {
      this.nextBlink -= dt;
      if (this.nextBlink < 0) { this.blinkT = 0; this.nextBlink = 5 + Math.random() * 6; }
      if (this.blinkT >= 0) {
        this.blinkT += dt / 0.34;
        lid = Math.pow(Math.sin(Math.PI * Math.min(1, this.blinkT)), 0.8);
        if (this.blinkT > 0.5) this.wet *= 1 - Math.min(1, dt * 2.5);
        if (this.blinkT >= 1) this.blinkT = -1;
      }
    }
    if (this.wet < 0.01 && lid === 0) return;
    r.getDrawingBufferSize(this.size);
    if (!this.frame || this.frame.image.width !== this.size.x || this.frame.image.height !== this.size.y) {
      this.frame?.dispose();
      this.frame = new THREE.FramebufferTexture(this.size.x, this.size.y);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
    }
    r.copyFramebufferToTexture(this.frame);
    u.uF.value = this.frame;
    u.uWet.value = this.wet;
    u.uLid.value = lid;
    u.uAsp.value = this.size.x / this.size.y;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.cam);
    r.autoClear = auto;
  }

  dispose(): void {
    this.frame?.dispose();
    this.mat.dispose();
    this.geo.dispose();
  }
}
