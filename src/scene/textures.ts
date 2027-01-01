import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
  anisotropy = 4
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (repeatX > 1 || repeatY > 1) tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createSoftGlowTexture(
  innerColor = 'rgba(255,244,218,1)',
  midColor = 'rgba(255,210,150,0.45)',
  outerColor = 'rgba(255,180,100,0)'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.35, midColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(canvas, 1, 1, true, 1);
}

export function createSandTexture(baseHex: string, speckHex: string, anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Gentle wind ripples
  for (let y = 0; y < 512; y += 6) {
    const alpha = 0.03 + 0.035 * Math.sin((y / 512) * Math.PI * 12);
    ctx.fillStyle = `rgba(255, 248, 232, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, y, 512, 3);
  }

  // Fine mineral grain speckles
  ctx.fillStyle = speckHex;
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random() < 0.85 ? 1 : 1.7;
    ctx.globalAlpha = 0.05 + Math.random() * 0.14;
    ctx.fillRect(x, y, r, r);
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, 12, 12, true, anisotropy);
}

export function createGrassTexture(baseHex: string, darkHex: string, lightHex: string, anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const w = 14 + Math.random() * 34;
    ctx.fillStyle = Math.random() > 0.5 ? darkHex : lightHex;
    ctx.globalAlpha = 0.06 + Math.random() * 0.08;
    ctx.beginPath();
    ctx.ellipse(x, y, w, w * 0.55, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = Math.random() > 0.45 ? lightHex : darkHex;
    ctx.globalAlpha = 0.15;
    ctx.fillRect(x, y, 1.5, 5 + Math.random() * 5);
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, 14, 14, true, anisotropy);
}

export function createWetRoadTexture(anisotropy = 4): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [colorC, cctx] = makeCanvas(512, 512);
  const [roughC, rctx] = makeCanvas(512, 512);

  cctx.fillStyle = '#191f28';
  cctx.fillRect(0, 0, 512, 512);

  // Subtle stone paving seams
  cctx.strokeStyle = 'rgba(8, 12, 18, 0.45)';
  cctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 32) {
    cctx.beginPath();
    cctx.moveTo(0, y);
    cctx.lineTo(512, y);
    cctx.stroke();
    const offset = ((y / 32) % 2) * 32;
    for (let x = offset; x < 512; x += 64) {
      cctx.beginPath();
      cctx.moveTo(x, y);
      cctx.lineTo(x, y + 32);
      cctx.stroke();
    }
  }

  // Asphalt micro-grain
  for (let i = 0; i < 5000; i++) {
    const v = 22 + Math.floor(Math.random() * 28);
    cctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
    cctx.globalAlpha = 0.25;
    cctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  cctx.globalAlpha = 1;

  // Roughness map: darker = glossier wet puddles
  rctx.fillStyle = 'rgb(110,110,110)';
  rctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const rad = 30 + Math.random() * 75;
    const g = rctx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    g.addColorStop(0, 'rgba(18,18,18,0.92)');
    g.addColorStop(0.65, 'rgba(35,35,35,0.65)');
    g.addColorStop(1, 'rgba(110,110,110,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  return {
    map: finalizeTexture(colorC, 10, 14, true, anisotropy),
    roughnessMap: finalizeTexture(roughC, 10, 14, false, anisotropy),
  };
}

export function createWoodTexture(baseHex = '#6a4d37', grainHex = '#3e2c1e', anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 60; i++) {
    ctx.globalAlpha = 0.08 + Math.random() * 0.14;
    ctx.lineWidth = 1 + Math.random() * 2;
    const y = (i / 60) * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + (Math.random() - 0.5) * 14, 170, y + (Math.random() - 0.5) * 14, 256, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, 2, 1, true, anisotropy);
}

export function createBarkTexture(anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#403429';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 95; i++) {
    const x = Math.random() * 256;
    const w = 3 + Math.random() * 9;
    ctx.fillStyle = Math.random() > 0.45 ? '#2d241b' : '#574839';
    ctx.globalAlpha = 0.35 + Math.random() * 0.4;
    ctx.fillRect(x, 0, w, 512);
  }
  // Subtle mossy patches
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = '#465839';
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.ellipse(Math.random() * 256, 360 + Math.random() * 140, 26, 40, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, 1, 2, true, anisotropy);
}

/**
 * Cream stationery texture with faint ruled lines and abstract ink strokes
 * (never renders the user's actual text into WebGL memory for strict privacy).
 */
export function createPaperNoteTexture(anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 640);
  ctx.fillStyle = '#f5eee0';
  ctx.fillRect(0, 0, 512, 640);

  // Subtle fiber vignette
  const grad = ctx.createRadialGradient(256, 320, 80, 256, 320, 420);
  grad.addColorStop(0, 'rgba(255,253,248,0.4)');
  grad.addColorStop(1, 'rgba(182,162,130,0.32)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 640);

  // Ruled lines
  ctx.strokeStyle = 'rgba(130, 114, 92, 0.22)';
  ctx.lineWidth = 2;
  for (let y = 96; y < 580; y += 44) {
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(466, y);
    ctx.stroke();
  }

  // Delicate abstract ink handwriting strokes representing released words
  ctx.strokeStyle = 'rgba(58, 48, 38, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  const rows = [1, 2, 3, 4, 5, 6];
  rows.forEach((row, idx) => {
    const baseY = 96 + row * 44 - 11;
    const endX = idx === 5 ? 290 : 390 + Math.sin(idx * 2.1) * 45;
    ctx.beginPath();
    ctx.moveTo(68, baseY);
    for (let x = 78; x < endX; x += 14) {
      const dip = Math.sin(x * 0.23 + idx) * 4 + (Math.random() - 0.5) * 4;
      ctx.quadraticCurveTo(x - 6, baseY + dip - 3, x, baseY + Math.sin(x * 0.1) * 2);
    }
    ctx.stroke();
  });

  return finalizeTexture(canvas, 1, 1, true, anisotropy);
}

export function createCityWindowTexture(anisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#0e1420';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 18; y < 498; y += 22) {
    for (let x = 14; x < 242; x += 24) {
      const lit = Math.random();
      if (lit > 0.62) {
        const warm = Math.random();
        if (warm > 0.25) {
          ctx.fillStyle = `rgba(255, ${198 + Math.floor(Math.random() * 35)}, ${128 + Math.floor(Math.random() * 45)}, ${0.55 + Math.random() * 0.4})`;
        } else {
          ctx.fillStyle = `rgba(182, 212, 245, ${0.42 + Math.random() * 0.35})`;
        }
        ctx.fillRect(x, y, 12, 9);
      } else {
        ctx.fillStyle = 'rgba(20, 28, 44, 0.85)';
        ctx.fillRect(x, y, 12, 9);
      }
    }
  }
  return finalizeTexture(canvas, 1, 1, true, anisotropy);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.48)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(canvas, 1, 1, true, 1);
}

/**
 * Creates a smooth sky-dome gradient shader with optional sun/moon glow halo.
 */
export function createSkyDome(opts: {
  topColor: number;
  midColor: number;
  bottomColor: number;
  sunDir?: THREE.Vector3;
  sunColor?: number;
  sunSize?: number;
  starIntensity?: number;
}): THREE.Mesh {
  const geo = new THREE.SphereGeometry(260, 40, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(opts.topColor) },
      uMidColor: { value: new THREE.Color(opts.midColor) },
      uBottomColor: { value: new THREE.Color(opts.bottomColor) },
      uSunDir: { value: (opts.sunDir ?? new THREE.Vector3(0, 0.3, -1)).clone().normalize() },
      uSunColor: { value: new THREE.Color(opts.sunColor ?? 0xffe4b8) },
      uSunSize: { value: opts.sunSize ?? 0.0 },
      uStarIntensity: { value: opts.starIntensity ?? 0.0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunSize;
      uniform float uStarIntensity;
      uniform float uTime;
      varying vec3 vWorldDir;

      void main() {
        float h = clamp(vWorldDir.y, -0.25, 1.0);
        float t1 = smoothstep(-0.08, 0.28, h);
        float t2 = smoothstep(0.18, 0.85, h);
        vec3 col = mix(uBottomColor, uMidColor, t1);
        col = mix(col, uTopColor, t2);

        if (uSunSize > 0.001) {
          float sunDot = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          float halo = pow(sunDot, 10.0) * 0.38;
          float glow = pow(sunDot, 90.0) * 0.72;
          float disc = smoothstep(1.0 - uSunSize * 0.015, 1.0 - uSunSize * 0.004, sunDot);
          col += uSunColor * (halo + glow + disc * 1.15);
        }

        // Subtle horizon atmospheric haze
        float milky = exp(-pow((vWorldDir.x * 0.65 + vWorldDir.z * 0.35 - 0.12) * 3.8, 2.0));
        col += vec3(0.06, 0.08, 0.14) * milky * smoothstep(0.05, 0.55, h) * uStarIntensity;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  return mesh;
}
