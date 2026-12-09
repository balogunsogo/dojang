import type { AttackKind } from './actions';

/**
 * Phase 16 technique sets. The controls keep their seven kick slots (four
 * rear-leg, three lead-leg: keyboard K L U I and F + K L U, gamepad A B Y RB
 * and D-pad ↑ → ←, the touch wheel and classic buttons). A set says which
 * technique each slot throws. The device maps the slot to a technique before
 * the intent reaches the simulation, so online peers and replays only ever
 * see the final technique, and a set is a local control preference.
 *
 * Core is the original layout, slot for slot, and stays the default.
 */
export type Slot = 'front' | 'round' | 'side' | 'back' | 'leadFront' | 'leadRound' | 'leadSide';
export const SLOTS: readonly Slot[] = ['front', 'round', 'side', 'back', 'leadFront', 'leadRound', 'leadSide'];
export const REAR_SLOTS: readonly Slot[] = ['front', 'round', 'side', 'back'];
export const LEAD_SLOTS: readonly Slot[] = ['leadFront', 'leadRound', 'leadSide'];

export type TechniqueSetId = 'core' | 'precision' | 'rotation' | 'combination';

export interface TechniqueSet {
  id: TechniqueSetId;
  name: string;
  description: string;
  slots: Record<Slot, AttackKind>;
}

export const TECHNIQUE_SETS: Record<TechniqueSetId, TechniqueSet> = {
  core: {
    id: 'core',
    name: 'Core',
    description: 'Front, roundhouse, side and back kicks; lead front, roundhouse and cut kick',
    slots: { front: 'front', round: 'round', side: 'side', back: 'back', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' },
  },
  // Both roundhouses stay where they are (the most-used kicks keep their muscle memory).
  precision: {
    id: 'precision',
    name: 'Precision',
    description: 'Axe, roundhouse, hook and twisting kicks; push kick, lead roundhouse and lead axe',
    slots: { front: 'axe', round: 'round', side: 'hook', back: 'twist', leadFront: 'push', leadRound: 'leadRound', leadSide: 'leadAxe' },
  },
  // Phase 16B: the spinning and jumping kicks on the rear-leg slots; the
  // roundhouse and the quick Core lead-leg kicks stay for probing and range.
  rotation: {
    id: 'rotation',
    name: 'Rotation',
    description: 'Tornado, roundhouse, spinning hook and jumping back kicks; Core lead-leg kicks',
    slots: { front: 'tornado', round: 'round', side: 'spinHook', back: 'jumpBack', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' },
  },
  // Phase 16C: deception and footwork on the rear-leg slots, the skip on the
  // cut-kick slot. Back throws a roundhouse; press it again as that kick lands
  // for the double roundhouse's second kick.
  combination: {
    id: 'combination',
    name: 'Combination',
    description: 'Question-mark, roundhouse, switch roundhouse and double roundhouse; lead front, lead roundhouse and skipping cut kick',
    slots: { front: 'questionMark', round: 'round', side: 'switchRound', back: 'doubleRound', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'skipCut' },
  },
};
export const TECHNIQUE_SET_IDS: readonly TechniqueSetId[] = ['core', 'precision', 'rotation', 'combination'];

export const isTechniqueSet = (v: unknown): v is TechniqueSetId => v === 'core' || v === 'precision' || v === 'rotation' || v === 'combination';

/** The technique a slot throws in a set. */
export const slotKind = (set: TechniqueSetId, slot: Slot): AttackKind => TECHNIQUE_SETS[set].slots[slot];

/** The slot that throws `kind` in a set, or null when the set doesn't carry it. Punch has no slot. */
export function slotOf(set: TechniqueSetId, kind: AttackKind): Slot | null {
  const s = TECHNIQUE_SETS[set].slots;
  for (const slot of SLOTS) if (s[slot] === kind) return slot;
  return null;
}

/**
 * The set the local player's controls use (presentation only: coach tips
 * and labels read it). Gameplay reads the set through InputManager.
 */
let active: TechniqueSetId = 'core';
export const activeTechniqueSet = () => active;
export const setActiveTechniqueSet = (s: TechniqueSetId) => {
  active = s;
};
