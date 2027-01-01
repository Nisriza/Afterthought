import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { handheld } from '../../view';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/** All photographic assets are CC0 scans from polyhaven.com, bundled locally in /public. */
const BASE = `${import.meta.env.BASE_URL}assets/real/`;

/** Pictures too large for a phone's memory have a smaller copy. */
const HEAVY = /-sky$|^coast_sand_01-(Diffuse|nor_gl)$/;

const texLoader = new THREE.TextureLoader();
/** Unpacked away from the main thread, so large pictures do not freeze the view when they are first drawn. */
async function picture(url: string): Promise<THREE.Texture> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const t = new THREE.Texture(await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false; // already turned over
    t.needsUpdate = true;
    t.addEventListener('dispose', () => (t.image as ImageBitmap | null)?.close());
    return t;
  } catch {
    return texLoader.loadAsync(url);
  }
}

const gltfLoader = new GLTFLoader();
const hdrLoader = new HDRLoader();

/**
 * Loads and owns the GPU resources of ONE world, so that leaving a world frees
 * its memory. The browser's HTTP cache makes returning to a place quick.
 */
export class AssetScope {
  private textures = new Map<string, Promise<THREE.Texture>>();
  private owned: Array<{ dispose: () => void }> = [];

  constructor(private anisotropy: number) {}

  own<T extends { dispose: () => void }>(item: T): T {
    this.owned.push(item);
    return item;
  }

  texture(name: string, opts: { srgb?: boolean; tile?: boolean; mips?: boolean } = {}): Promise<THREE.Texture> {
    const { srgb = false, tile = true, mips = true } = opts;
    let pending = this.textures.get(name);
    if (!pending) {
      pending = picture(`${BASE}${name}${handheld && HEAVY.test(name) ? '-phone' : ''}.webp`).then((t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        if (tile) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.generateMipmaps = mips;
        t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        t.anisotropy = mips ? this.anisotropy : 1;
        return this.own(t);
      });
      this.textures.set(name, pending);
    }
    return pending;
  }

  async pbr(name: string): Promise<{ map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture }> {
    const [map, normalMap, arm] = await Promise.all([
      this.texture(`${name}-Diffuse`, { srgb: true }),
      this.texture(`${name}-nor_gl`),
      this.texture(`${name}-arm`),
    ]);
    return { map, normalMap, arm };
  }

  async environment(name: string): Promise<THREE.Texture> {
    const t = await hdrLoader.loadAsync(`${BASE}${name}-env.hdr`);
    t.mapping = THREE.EquirectangularReflectionMapping;
    return this.own(t);
  }

  async model(name: string): Promise<THREE.Mesh[]> {
    const gltf = await gltfLoader.loadAsync(`${BASE}${name}.glb`);
    const meshes: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      this.own(m.geometry);
      const mat = m.material as THREE.MeshStandardMaterial;
      this.own(mat);
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) if (t) this.own(t);
      meshes.push(m);
    });
    return meshes;
  }

  dispose(): void {
    this.owned.forEach((o) => o.dispose());
    this.owned = [];
    this.textures.clear();
  }
}
