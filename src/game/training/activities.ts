import type { AttackKind } from '../input/actions';
import { TIER_NAME } from './partner';

export type ActivityKind = 'practice' | 'challenge' | 'drill' | 'advanced';
export type TargetMode = 'none' | 'body' | 'head' | 'alternate' | 'any';

export interface DrillStep {
  /** Accepted techniques for this step, or 'block' for a successful guard. */
  accept: (AttackKind | 'block')[];
  label: string;
}

export interface Activity {
  id: string;
  kind: ActivityKind;
  title: string;
  /** One-line instruction shown before and during the activity. */
  brief: string;
  /** Time limit in seconds (challenges); null = untimed. */
  seconds: number | null;
  /** Challenges: valid hits needed. Drills: clean repetitions needed. */
  goal: number;
  target: TargetMode;
  /** Partner behaviour. */
  partner: 'still' | 'moving' | 'attacking';
  steps?: DrillStep[];
  /** Max time between drill steps (s). */
  window?: number;
  /** Advanced training (Phase 15): the drill family, and the tier count. */
  family?: 'reaction' | 'timing' | 'counter';
  tiers?: 3;
}

const KICKS: AttackKind[] = ['front', 'round', 'side', 'back', 'leadFront', 'leadRound', 'leadSide'];

/** Training programme. Ids are stable: progress and belt requirements reference them. */
export const ACTIVITIES: Activity[] = [
  {
    id: 'practice',
    kind: 'practice',
    title: 'Technique practice',
    brief: 'Free practice on a held target. Try every kick, lead and rear leg, punch, guard and stance switch.',
    seconds: null,
    goal: 0,
    target: 'any',
    partner: 'still',
  },
  {
    id: 'body10',
    kind: 'challenge',
    title: 'Body kick challenge',
    brief: 'Land 10 valid kicks on the trunk protector in 40 seconds.',
    seconds: 40,
    goal: 10,
    target: 'body',
    partner: 'still',
  },
  {
    id: 'head5',
    kind: 'challenge',
    title: 'Head kick challenge',
    brief: 'Land 5 valid head-height kicks in 40 seconds.',
    seconds: 40,
    goal: 5,
    target: 'head',
    partner: 'still',
  },
  {
    id: 'alternate',
    kind: 'challenge',
    title: 'Alternating targets',
    brief: 'Hit the lit target — it switches between head and body after every hit. 8 hits in 45 seconds.',
    seconds: 45,
    goal: 8,
    target: 'alternate',
    partner: 'still',
  },
  {
    id: 'moving',
    kind: 'challenge',
    title: 'Moving target',
    brief: 'Your partner circles and steps away. Land 6 valid kicks in 45 seconds.',
    seconds: 45,
    goal: 6,
    target: 'body',
    partner: 'moving',
  },
  {
    id: 'combo-front-round',
    kind: 'drill',
    title: 'Front kick → Roundhouse',
    brief: 'Land a front kick, then a rear roundhouse within 1.4 s. Three clean repetitions.',
    seconds: null,
    goal: 3,
    target: 'body',
    partner: 'still',
    window: 1.4,
    steps: [
      { accept: ['front', 'leadFront'], label: 'Front kick' },
      { accept: ['round'], label: 'Roundhouse' },
    ],
  },
  {
    id: 'combo-lead-rear',
    kind: 'drill',
    title: 'Lead roundhouse → Rear roundhouse',
    brief: 'Fast lead-leg roundhouse, then the rear-leg roundhouse within 1.4 s. Three repetitions.',
    seconds: null,
    goal: 3,
    target: 'body',
    partner: 'still',
    window: 1.4,
    steps: [
      { accept: ['leadRound'], label: 'Lead roundhouse' },
      { accept: ['round'], label: 'Rear roundhouse' },
    ],
  },
  {
    id: 'combo-side-back',
    kind: 'drill',
    title: 'Side kick → Back kick',
    brief: 'Side kick (either leg), then a spinning back kick within 1.6 s. Three repetitions.',
    seconds: null,
    goal: 3,
    target: 'body',
    partner: 'still',
    window: 1.6,
    steps: [
      { accept: ['side', 'leadSide'], label: 'Side kick' },
      { accept: ['back'], label: 'Back kick' },
    ],
  },
  {
    id: 'block-counter',
    kind: 'drill',
    title: 'Block → Counter',
    brief: 'Your partner attacks with front kicks. Guard to block, then counter with any kick within 1.4 s. Three repetitions.',
    seconds: null,
    goal: 3,
    target: 'body',
    partner: 'attacking',
    window: 1.4,
    steps: [
      { accept: ['block'], label: 'Block' },
      { accept: KICKS, label: 'Counter kick' },
    ],
  },
  // Advanced training (Phase 15). Scripted partner, three tiers each; never a belt requirement.
  {
    id: 'react-defend',
    kind: 'advanced',
    title: 'Read and defend',
    brief: 'Block or step out after the tell',
    seconds: null,
    goal: 8,
    target: 'none',
    partner: 'attacking',
    family: 'reaction',
    tiers: 3,
  },
  {
    id: 'find-opening',
    kind: 'advanced',
    title: 'Find the opening',
    brief: 'A clean kick before the guard returns',
    seconds: null,
    goal: 6,
    target: 'body',
    partner: 'still',
    family: 'timing',
    tiers: 3,
  },
  {
    id: 'counter-recovery',
    kind: 'advanced',
    title: 'Counter the recovery',
    brief: 'Defend, then hit back before they cover',
    seconds: null,
    goal: 6,
    target: 'body',
    partner: 'attacking',
    family: 'counter',
    tiers: 3,
  },
];

/** The core programme (every kind except 'advanced'): the “x / 9” counts, belts and the summary's Next. */
export const CORE_ACTIVITIES = ACTIVITIES.filter((a) => a.kind !== 'advanced');
export const ADVANCED_ACTIVITIES = ACTIVITIES.filter((a) => a.kind === 'advanced');

/** Look up an activity; a per-tier key such as 'react-defend/2' resolves to its drill. */
export const activityById = (id: string) => {
  const base = id.split('/')[0];
  return ACTIVITIES.find((a) => a.id === base) ?? ACTIVITIES[0];
};

/** The record / completed key of an advanced run: '<id>/<tier>'. */
export const tierKey = (id: string, tier: 1 | 2 | 3) => `${id}/${tier}`;

/**
 * Advanced progress: a drill counts once its Steady (tier 1) key is
 * completed, a tier once its own key is. Separate from the core count.
 */
export function advancedProgress(p: { completed: readonly string[] }): { drills: number; tiers: number } {
  let drills = 0;
  let tiers = 0;
  for (const a of ADVANCED_ACTIVITIES) {
    if (p.completed.includes(tierKey(a.id, 1))) drills++;
    for (const t of [1, 2, 3] as const) if (p.completed.includes(tierKey(a.id, t))) tiers++;
  }
  return { drills, tiers };
}

/** The tier of a per-tier key ('react-defend/2' → 2); undefined for a plain id. */
export function parseTier(key: string): 1 | 2 | 3 | undefined {
  const t = Number(key.split('/')[1]);
  return t === 1 || t === 2 || t === 3 ? t : undefined;
}

/** “Read and defend · Sharp” for an advanced per-tier key (replay title); null for anything else. */
export function advancedTitle(key: string): string | null {
  const tier = parseTier(key);
  const a = activityById(key);
  return tier && a.kind === 'advanced' && a.id === key.split('/')[0] ? `${a.title} · ${TIER_NAME[tier]}` : null;
}

/** The highest tier passed for an advanced drill (0 = not started). */
export function highestTierPassed(p: { completed: readonly string[] }, id: string): 0 | 1 | 2 | 3 {
  let best: 0 | 1 | 2 | 3 = 0;
  for (const t of [1, 2, 3] as const) if (p.completed.includes(tierKey(id, t))) best = t;
  return best;
}

/** The tier the menu pre-selects: the highest passed plus one, capped at Fight Pace. */
export function recommendedTier(p: { completed: readonly string[] }, id: string): 1 | 2 | 3 {
  return Math.min(3, highestTierPassed(p, id) + 1) as 1 | 2 | 3;
}
