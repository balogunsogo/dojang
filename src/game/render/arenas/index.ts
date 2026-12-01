import type * as THREE from 'three';
import type { QualityProfile } from '../quality';
import { buildChampionship } from './championship';
import { buildCourtyard } from './courtyard';
import { buildDojangArena } from './dojang';
import { buildGym } from './gym';
import { ARENA_INFO, toArenaId, type ArenaId } from './ids';
import type { ArenaHandle } from './types';

export type { ArenaHandle } from './types';
export * from './ids';

export const ARENAS: Record<ArenaId, { name: string; build(q: QualityProfile): ArenaHandle }> = {
  dojang: { name: ARENA_INFO.dojang.name, build: buildDojangArena },
  championship: { name: ARENA_INFO.championship.name, build: buildChampionship },
  courtyard: { name: ARENA_INFO.courtyard.name, build: buildCourtyard },
  gym: { name: ARENA_INFO.gym.name, build: buildGym },
};

/** Builds one arena. An unknown or missing id builds the Dojang. */
export function buildArena(id: ArenaId | string | undefined | null, q: QualityProfile): ArenaHandle {
  return ARENAS[toArenaId(id)].build(q);
}

/**
 * Applies an arena's background, fog and exposure to the scene and renderer.
 * Returns a function that restores the previous values (only where this
 * arena's values are still the ones in place).
 */
export function applyArena(scene: THREE.Scene, gl: THREE.WebGLRenderer, h: ArenaHandle): () => void {
  const prev = { background: scene.background, fog: scene.fog, exposure: gl.toneMappingExposure };
  scene.background = h.background;
  scene.fog = h.fog;
  gl.toneMappingExposure = h.exposure;
  return () => {
    if (scene.background === h.background) scene.background = prev.background;
    if (scene.fog === h.fog) scene.fog = prev.fog;
    if (gl.toneMappingExposure === h.exposure) gl.toneMappingExposure = prev.exposure;
  };
}
