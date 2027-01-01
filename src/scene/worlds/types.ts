import * as THREE from 'three';
import { AccessibilitySettings, DestinationId } from '../../types/afterthought';
import { FirstPersonBody } from '../real/body';
import type { FloatPath } from '../real/paperRite';
import type { DeepLook } from '../real/deep';

export interface WorldContext {
  maxAnisotropy: number;
  /** 0 = modest laptop or phone, 1 = strong graphics card. */
  quality: number;
  /** Share of the grass and flowers that is drawn; below 1 on phones. */
  density: number;
}

/** Water you can wade, float, swim and dive in. */
export interface Waters {
  /** Surface height now and at rest, the current in metres per second, and how wild it is (0..1). */
  at: (x: number, z: number) => { y: number; still: number; fx: number; fz: number; rush: number };
  look: DeepLook;
  /** Set to 1 while the eyes are below the surface. */
  under: THREE.IUniform;
  sky: THREE.Object3D;
}

export type Surface = 'sand' | 'grass' | 'stone' | 'leaves' | 'water' | 'wood' | 'wet' | 'puddle';

export interface FrameInfo {
  time: number;
  dt: number;
  settings: AccessibilitySettings;
  /** Where the visitor stands, on the ground. */
  me: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
  body: FirstPersonBody | null;
}

export interface WorldInstance {
  id: DestinationId;
  root: THREE.Group;
  fog: THREE.FogExp2;
  environment: THREE.Texture;
  environmentIntensity: number;
  exposure: number;
  /** Follows the visitor so that their own shadow stays sharp. */
  sun: THREE.DirectionalLight | null;
  sunDir: THREE.Vector3;
  spawnPos: THREE.Vector3;
  spawnYaw: number;
  restingPos: THREE.Vector3;
  restingYaw: number;
  liePitch: number;
  /** The land repeats every x by z metres, so there is no edge (0 = open-ended that way). */
  period: { x: number; z: number };
  water?: Waters;
  /** Where the ears are relative to the fixed sound sources of this place. */
  listenAt: (x: number, z: number) => [number, number];
  /** Circles that cannot be walked through: x, z, radius. */
  obstacles: Array<[number, number, number]>;
  groundHeightAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number) => Surface;
  /** Rain reaches the face here. */
  exposedToRain?: (x: number, z: number) => boolean;
  /** Seconds-based phase of the sea at x, used to time the sound of each wave. */
  wavePhaseAt?: (x: number) => number;
  /** Clock the waves run on, for anything that floats. */
  seaTime?: () => number;
  /** How a written note is let go here. */
  rite: {
    kind: 'bottle' | 'boat' | 'wind' | 'flower';
    /** Where to stand, and which way to face. */
    spot: THREE.Vector3;
    yaw: number;
    ready: (p: THREE.Vector3) => boolean;
    float?: FloatPath;
    wind?: THREE.Vector3;
    /** Light the paper gives back in the dark. */
    lit: number;
  };
  /** True once each time something worth hearing crosses the sky. */
  passing?: () => boolean;
  onStep: (x: number, z: number, yaw: number, side: number, strength: number) => void;
  update: (f: FrameInfo) => void;
  dispose: () => void;
}
