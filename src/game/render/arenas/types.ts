import type * as THREE from 'three';

export interface ArenaHandle {
  group: THREE.Group;
  /** The single shadowed key light (as DojangHandle). */
  sun: THREE.DirectionalLight;
  /** Flat clear colour. The Courtyard's sky dome is geometry; its clear colour matches the horizon. */
  background: THREE.Color;
  fog: THREE.Fog | null;
  /** toneMappingExposure while this arena is shown. */
  exposure: number;
  dispose(): void;
}
