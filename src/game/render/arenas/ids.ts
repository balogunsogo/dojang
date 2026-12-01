/**
 * Arena identities (Phase 13). Kept free of Three.js so menus, settings,
 * netcode and replay metadata can use them without building anything.
 *
 * Arenas are cosmetic: the id never enters the simulation, the input stream
 * or rollback state.
 */
export type ArenaId = 'dojang' | 'championship' | 'courtyard' | 'gym';

export const ARENA_IDS: readonly ArenaId[] = ['dojang', 'championship', 'courtyard', 'gym'];

export const DEFAULT_ARENA: ArenaId = 'dojang';

export const ARENA_INFO: Record<ArenaId, { name: string; description: string }> = {
  dojang: { name: 'The Dojang', description: 'The training hall where it all started.' },
  championship: { name: 'Championship Arena', description: 'A competition bowl under the lights.' },
  courtyard: { name: 'Courtyard', description: 'A walled training court beside a pavilion, under a morning sky.' },
  gym: { name: 'Community Gym', description: 'An everyday club gym after work.' },
};

export function isArenaId(v: unknown): v is ArenaId {
  return typeof v === 'string' && (ARENA_IDS as readonly string[]).includes(v);
}

/** Any value from storage, the network or an old replay → a known arena (unknown or missing → the Dojang). */
export function toArenaId(v: unknown): ArenaId {
  return isArenaId(v) ? v : DEFAULT_ARENA;
}
