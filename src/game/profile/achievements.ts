import type { AttackKind } from '../input/actions';
import { BELT_ORDER, type Progress } from '../progress/progress';
import type { MatchStats, TournamentTotals } from './types';

/**
 * The 17 achievements (handoff §5.2): personal milestones, evaluated by a
 * pure function over the folded profile so they always agree with the data.
 * No points, streaks, rankings, rewards or hidden achievements.
 */
export type AchievementGroup = 'Sparring' | 'The Dojang Open' | 'Training' | 'Techniques' | 'Belts';

export interface AchievementInput {
  progress: Omit<Progress, 'fighter'>;
  totals: TournamentTotals;
  stats: MatchStats;
}

export interface AchievementDef {
  id: string;
  group: AchievementGroup;
  name: string;
  description: string;
  /** Can existing (pre-Phase-14) data prove it? False: “Counting from this update”. */
  retroactive: boolean;
  /** Progress toward the goal: done when value ≥ goal. `percent` shows value as a percentage. */
  measure(i: AchievementInput): { value: number; goal: number; percent?: boolean };
}

export const TARGET_CHALLENGES = ['body10', 'head5', 'alternate', 'moving'];
export const COMBINATION_DRILLS = ['combo-front-round', 'combo-lead-rear', 'combo-side-back'];
const count = (ids: string[], p: AchievementInput['progress']) => ids.filter((id) => p.completed.includes(id)).length;
const bestTargetAccuracy = (p: AchievementInput['progress']) => Math.max(0, ...TARGET_CHALLENGES.map((id) => p.records[id]?.bestAccuracy ?? 0));

/** Techniques landed: training (historical) + matches (from this update). */
export function landedTotal(i: Pick<AchievementInput, 'progress' | 'stats'>, k: AttackKind): number {
  return (i.progress.landed[k] ?? 0) + (i.stats.landed[k] ?? 0);
}

const belt = (i: AchievementInput) => BELT_ORDER.indexOf(i.progress.belt);

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-victory', group: 'Sparring', name: 'First victory', description: 'Win a sparring match', retroactive: true, measure: (i) => ({ value: i.progress.matches.won, goal: 1 }) },
  { id: 'ten-wins', group: 'Sparring', name: 'Ten wins', description: 'Win ten sparring matches', retroactive: true, measure: (i) => ({ value: i.progress.matches.won, goal: 10 }) },
  { id: 'fifty-wins', group: 'Sparring', name: 'Fifty wins', description: 'Win fifty sparring matches', retroactive: true, measure: (i) => ({ value: i.progress.matches.won, goal: 50 }) },
  { id: 'beat-red', group: 'Sparring', name: 'Beat a Red belt', description: 'Win against a Red belt opponent', retroactive: true, measure: (i) => ({ value: i.progress.matches.wins.normal, goal: 1 }) },
  { id: 'beat-black', group: 'Sparring', name: 'Beat a Black belt', description: 'Win against a Black belt opponent', retroactive: true, measure: (i) => ({ value: i.progress.matches.wins.hard, goal: 1 }) },
  { id: 'friendly-rivalry', group: 'Sparring', name: 'Friendly rivalry', description: 'Win a match against a friend', retroactive: true, measure: (i) => ({ value: i.progress.matches.friendWins, goal: 1 }) },
  { id: 'first-knockout', group: 'Sparring', name: 'First knockout', description: 'Win a round by knockout in Arcade', retroactive: false, measure: (i) => ({ value: i.stats.knockouts, goal: 1 }) },
  { id: 'first-championship', group: 'The Dojang Open', name: 'First championship', description: 'Win The Dojang Open', retroactive: true, measure: (i) => ({ value: i.totals.titles, goal: 1 }) },
  { id: 'three-time-champion', group: 'The Dojang Open', name: 'Three-time champion', description: 'Win The Dojang Open three times', retroactive: true, measure: (i) => ({ value: i.totals.titles, goal: 3 }) },
  { id: 'first-challenge', group: 'Training', name: 'First challenge', description: 'Complete a target challenge', retroactive: true, measure: (i) => ({ value: Math.min(1, count(TARGET_CHALLENGES, i.progress)), goal: 1 }) },
  { id: 'target-sweep', group: 'Training', name: 'Target sweep', description: 'Complete all four target challenges', retroactive: true, measure: (i) => ({ value: count(TARGET_CHALLENGES, i.progress), goal: 4 }) },
  { id: 'combination-mastery', group: 'Training', name: 'Combination mastery', description: 'Complete all three combination drills', retroactive: true, measure: (i) => ({ value: count(COMBINATION_DRILLS, i.progress), goal: 3 }) },
  { id: 'sharp-eye', group: 'Training', name: 'Sharp eye', description: 'Reach 90% accuracy in a target challenge', retroactive: true, measure: (i) => ({ value: Math.round(bestTargetAccuracy(i.progress) * 100), goal: 90, percent: true }) },
  { id: 'block-and-counter', group: 'Training', name: 'Block and counter', description: 'Complete the Block → Counter drill', retroactive: true, measure: (i) => ({ value: i.progress.completed.includes('block-counter') ? 1 : 0, goal: 1 }) },
  { id: 'roundhouse-250', group: 'Techniques', name: 'Roundhouse 250', description: 'Land 250 roundhouse kicks', retroactive: true, measure: (i) => ({ value: landedTotal(i, 'round'), goal: 250 }) },
  { id: 'yellow-belt', group: 'Belts', name: 'Yellow belt', description: 'Earn your Yellow belt', retroactive: true, measure: (i) => ({ value: belt(i) >= 1 ? 1 : 0, goal: 1 }) },
  { id: 'green-belt', group: 'Belts', name: 'Green belt', description: 'Earn your Green belt', retroactive: true, measure: (i) => ({ value: belt(i) >= 2 ? 1 : 0, goal: 1 }) },
];

export const ACHIEVEMENT_GROUPS: AchievementGroup[] = ['Sparring', 'The Dojang Open', 'Training', 'Techniques', 'Belts'];

export const isAchieved = (d: AchievementDef, i: AchievementInput) => {
  const m = d.measure(i);
  return m.value >= m.goal;
};

/** Ids of every achievement the data currently proves. */
export function achievedIds(i: AchievementInput): string[] {
  return ACHIEVEMENTS.filter((d) => isAchieved(d, i)).map((d) => d.id);
}
