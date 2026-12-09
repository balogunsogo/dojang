import { ATTACK_KINDS, type AttackKind } from '../input/actions';

/**
 * Technique mastery (handoff §5.3). Starting thresholds, kept in one place.
 * Levels are personal milestones: they never unlock or change a technique.
 */
export const MASTERY = {
  levels: [
    { name: 'Learning', at: 0 },
    { name: 'Practised', at: 25 },
    { name: 'Confident', at: 100 },
    { name: 'Mastered', at: 250 },
  ],
} as const;

export type MasteryLevel = (typeof MASTERY.levels)[number]['name'];

/** Display order before sorting by landed count (handoff §5.3). New AttackKinds append automatically. */
const ORDER: AttackKind[] = ['round', 'front', 'side', 'punch', 'leadRound', 'leadFront', 'back', 'leadSide'];
export const MASTERY_ORDER: AttackKind[] = [...ORDER, ...ATTACK_KINDS.filter((k) => !ORDER.includes(k))];

export const TECHNIQUE_NAME: Record<AttackKind, string> = {
  round: 'Roundhouse kick',
  front: 'Front kick',
  side: 'Side kick',
  punch: 'Punch',
  leadRound: 'Lead-leg roundhouse',
  leadFront: 'Lead-leg front kick',
  back: 'Back kick',
  leadSide: 'Lead-leg side kick',
  axe: 'Axe kick',
  leadAxe: 'Lead-leg axe kick',
  hook: 'Hook kick',
  push: 'Push kick',
  twist: 'Twisting kick',
  spinHook: 'Spinning hook kick',
  tornado: 'Tornado kick',
  jumpBack: 'Jumping back kick',
  questionMark: 'Question-mark kick',
  switchRound: 'Switch roundhouse',
  skipCut: 'Skipping cut kick',
  // The second kick: the first is a roundhouse and counts as one.
  doubleRound: 'Double roundhouse',
};

export interface MasteryState {
  /** Index into MASTERY.levels. */
  level: number;
  name: MasteryLevel;
  /** Landed needed for the next level, or null at the top level. */
  toNext: number | null;
  nextName: MasteryLevel | null;
}

export function masteryOf(landed: number): MasteryState {
  const L = MASTERY.levels;
  let level = 0;
  for (let i = 0; i < L.length; i++) if (landed >= L[i].at) level = i;
  const next = L[level + 1];
  return { level, name: L[level].name, toNext: next ? next.at - landed : null, nextName: next ? next.name : null };
}
