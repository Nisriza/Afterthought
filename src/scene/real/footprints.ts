import * as THREE from 'three';

/** Shoe prints pressed into sand, lit by the same sun, washed out by the tide. */
export class Footprints {
  readonly mesh: THREE.InstancedMesh;
  private fade: THREE.InstancedBufferAttribute;
  private where: Array<{ x: number; z: number } | null>;
  private head = 0;
  private o = new THREE.Object3D();

  constructor(normal: THREE.Texture, shade: THREE.Texture, sunDir: THREE.Vector3, private max = 90) {
    const g = new THREE.PlaneGeometry(0.155, 0.335);
    g.rotateX(-Math.PI / 2);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fade', this.fade);
    const m = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide, // left and right prints are mirror images
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      // result = 2 * print * ground, so a print can brighten a lip as well as shade a hollow
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      uniforms: { uN: { value: normal }, uS: { value: shade }, uSun: { value: sunDir } },
      vertexShader: /* glsl */ `
        attribute float fade; varying vec2 vUv; varying float vF; varying vec3 vX, vZ;
        void main(){
          vUv = uv; vF = fade; mat3 m = mat3(instanceMatrix);
          vX = normalize(m * vec3(1.0, 0.0, 0.0)); vZ = normalize(m * vec3(0.0, 0.0, 1.0));
          gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uN, uS; uniform vec3 uSun; varying vec2 vUv; varying float vF; varying vec3 vX, vZ;
        void main(){
          vec4 t = texture2D(uN, vUv); vec3 n = t.xyz * 2.0 - 1.0;
          vec3 w = normalize(vX * n.x + vec3(0.0, n.z, 0.0) - vZ * n.y);
          vec3 s = normalize(vec3(uSun.x, max(uSun.y, 0.32), uSun.z));
          float rel = (max(dot(w, s), 0.0) + 0.55) / (s.y + 0.55);
          vec3 k = clamp(texture2D(uS, vUv).rgb * mix(1.0, rel, 0.8), 0.25, 1.7);
          gl_FragColor = vec4(mix(vec3(1.0), k, t.a * vF * 0.68) * 0.5, 1.0);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, m, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.where = new Array(max).fill(null);
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.o.matrix);
  }

  add(x: number, z: number, yaw: number, side: number, heightAt: (x: number, z: number) => number): void {
    const i = this.head++ % this.max;
    // The print sits under the middle of the shoe, not under the ankle
    const cx = x - Math.sin(yaw) * 0.058;
    const cz = z - Math.cos(yaw) * 0.058;
    const e = 0.15;
    const n = new THREE.Vector3(heightAt(cx - e, cz) - heightAt(cx + e, cz), 2 * e, heightAt(cx, cz - e) - heightAt(cx, cz + e)).normalize();
    this.o.position.set(cx, heightAt(cx, cz) + 0.004, cz);
    this.o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    this.o.scale.set(side, 1, 1);
    this.o.updateMatrix();
    this.mesh.setMatrixAt(i, this.o.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.setX(i, 1);
    this.fade.needsUpdate = true;
    this.where[i] = { x: cx, z: cz };
  }

  /** Erase prints wherever `covered` says water is on top of them. */
  wash(dt: number, covered: (x: number, z: number) => boolean): void {
    let dirty = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.where[i];
      if (!p || !covered(p.x, p.z)) continue;
      const f = this.fade.getX(i) - dt * 0.55;
      this.fade.setX(i, Math.max(0, f));
      if (f <= 0) this.where[i] = null;
      dirty = true;
    }
    if (dirty) this.fade.needsUpdate = true;
  }
}
