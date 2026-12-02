import * as THREE from 'three';
import { buildDojang } from '../Dojang';
import type { QualityProfile } from '../quality';
import type { ArenaHandle } from './types';

/** Arena 01: the existing training hall, unchanged. Background, fog and exposure are exactly today's match values. */
export function buildDojangArena(q: QualityProfile): ArenaHandle {
  const d = buildDojang(q);
  return { group: d.group, sun: d.sun, background: new THREE.Color('#1a1510'), fog: null, exposure: 1.05, dispose: () => d.dispose() };
}
