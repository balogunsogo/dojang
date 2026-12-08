/**
 * Phase 15 copy for the advanced drills (design handoff §4 and §7). Pure
 * functions of the saved progress, so the menu and results read the same.
 */
import type { Progress } from '../progress/progress';
import { highestTierPassed, recommendedTier, tierKey } from './activities';
import { type DrillId, type Tier, TIER_NAME, TIERS, TIERS_LIST } from './partner';

type Saved = Pick<Progress, 'completed' | 'records'>;

/** The progress word of each drill (HUD, Goal fact): Read / Land / Counter. */
export const GOAL_VERB: Record<DrillId, string> = { 'react-defend': 'Read', 'find-opening': 'Land', 'counter-recovery': 'Counter' };

/** The Objective paragraph in the detail column (handoff boards C1 and D10). */
export const OBJECTIVE: Record<DrillId, string> = {
  'react-defend': 'Your partner shows a tell — guard drops, half step in — then attacks. Block, or step out of range so it misses. React to the tell, not before it.',
  'find-opening': 'Your partner guards, then opens for a moment and lights a target. Land a clean kick on it before the guard comes back.',
  'counter-recovery': 'Your partner shows a tell, then attacks. Block it or step out, then land a valid hit before they cover again.',
};

/** One sentence for the phone-landscape detail column (board C4). */
export const SHORT_BRIEF: Record<DrillId, string> = {
  'react-defend': 'Block or step out after the tell, not before it.',
  'find-opening': 'Kick the lit target before the guard comes back.',
  'counter-recovery': 'Defend first, then hit back before they cover.',
};

/** Shown under the facts on desktop and on a first run. */
export const GUARD_RULE = 'Guard must be down when the tell starts — holding it the whole time doesn’t count. Sound is optional: every tell is visible.';

/** Seconds from the tell to contact, as the handoff states them (same leads for both attack drills). */
const TELL_S: Record<Tier, string> = { 1: '0.9', 2: '0.6', 3: '0.4' };

export const tierPassed = (p: Saved, id: string, t: Tier) => p.completed.includes(tierKey(id, t));

/** “Read 8 of 10”: the pass mark of a tier. */
export function goalText(id: DrillId, t: Tier): string {
  const s = TIERS[id][t];
  return `${GOAL_VERB[id]} ${s.pass} of ${s.attempts}`;
}

/** Tell (attack drills) or Window (Find the opening) fact for a tier. */
export function timingFact(id: DrillId, t: Tier): [label: string, value: string] {
  if (id === 'find-opening') return ['Window', `${Number((TIERS[id][t].window / 60).toFixed(1))} s open`];
  return ['Tell', `${TELL_S[t]} s to contact`];
}

/** Best score at a tier, or null before any run there. */
export function bestAt(p: Saved, id: string, t: Tier): number | null {
  const r = p.records[tierKey(id, t)];
  return r && r.attempts > 0 ? r.bestScore : null;
}

/** The muted line under the tier control (handoff §4.4). */
export function recommendedLine(p: Saved, id: DrillId, t: Tier): string {
  const high = highestTierPassed(p, id);
  if (TIERS_LIST.every((x) => tierPassed(p, id, x))) return `All tiers passed. Best ${bestAt(p, id, 3) ?? 0} at Fight Pace.`;
  if (tierPassed(p, id, t)) return 'Passed. Play again any time.';
  const rec = recommendedTier(p, id);
  if (t === rec) return high === 0 ? 'Recommended — start here.' : `Recommended next — you passed ${TIER_NAME[high as Tier]}.`;
  return `Open to you. Recommended: ${TIER_NAME[rec]}.`;
}

/** The one-word status for the compact line in an expanded row or landscape. */
export function tierStatus(p: Saved, id: DrillId, t: Tier): string {
  if (tierPassed(p, id, t)) return 'Passed';
  return t === recommendedTier(p, id) ? 'Recommended' : 'Open';
}

/** Tiers passed as a phrase: “Steady passed”, “Steady and Sharp passed”, “All tiers passed”; null for none. */
export function passedPhrase(p: Saved, id: string): string | null {
  const names = TIERS_LIST.filter((t) => tierPassed(p, id, t)).map((t) => TIER_NAME[t]);
  if (names.length === 0) return null;
  if (names.length === 3) return 'All tiers passed';
  return `${names.join(' and ')} passed`;
}

/** Landscape row line: the progress alone. */
export function rowProgress(p: Saved, id: string): string {
  const phrase = passedPhrase(p, id);
  if (phrase) return phrase;
  return TIERS_LIST.some((t) => p.records[tierKey(id, t)]) ? 'Not yet passed' : 'Not started';
}

/* ── Results (handoff §7) ─────────────────────────────────────────── */

/** Outcome words as the toasts show them. */
export const OUTCOME_LABEL: Record<string, string> = {
  read: 'Read',
  held: 'Guard held',
  late: 'Late',
  feint: 'Bit the feint',
  wrongresp: 'Wrong response',
  sharp: 'Sharp',
  clean: 'Clean',
  early: 'Early',
  wrong: 'Wrong target',
  nopoint: 'No point',
  missed: 'Missed',
  counter: 'Counter',
  jumped: 'Jumped in',
  undefended: 'Not defended',
};

const ORDER: Record<DrillId, string[]> = {
  'react-defend': ['read', 'held', 'late', 'feint', 'wrongresp'],
  'find-opening': ['sharp', 'clean', 'early', 'wrong', 'nopoint', 'missed'],
  'counter-recovery': ['counter', 'late', 'jumped', 'undefended', 'nopoint'],
};
const GOOD = new Set(['read', 'sharp', 'clean', 'counter']);

/** Non-zero outcome counts in the drill's order: [label, count]. */
export function outcomeCounts(id: DrillId, outcomes: Record<string, number> | undefined): [string, number][] {
  const o = outcomes ?? {};
  return ORDER[id].filter((k) => (o[k] ?? 0) > 0).map((k) => [OUTCOME_LABEL[k], o[k]]);
}

const NEXT: Record<string, string> = {
  held: 'One guard was already up when the tell began. Let it drop between attacks: you read faster from a relaxed stance.',
  'late/react-defend': 'Raise your guard as the guard drops — watch the hip, not the foot.',
  feint: 'Fakes caught you. After a tell with no attack, let your guard down again.',
  wrongresp: 'Block or step out after the tell — don’t strike.',
  early: 'Kicks hit the guard. Wait for the target to light.',
  wrong: 'Check the hint line before you kick.',
  missed: 'Go the moment the target lights.',
  nopoint: 'Kick from your own distance, fully extended, on the lit zone.',
  'late/counter-recovery': 'Press the counter during blockstun; lead kicks are fastest.',
  jumped: 'Let them commit first. Defend, then counter.',
  undefended: 'Block or step out first, then counter.',
};

/** One next-step line from the most frequent miss (ties: the drill's order). */
export function nextStepLine(id: DrillId, outcomes: Record<string, number> | undefined, tier: Tier = 1): string {
  const o = outcomes ?? {};
  let best: string | null = null;
  for (const k of ORDER[id]) if (!GOOD.has(k) && (o[k] ?? 0) > 0 && (best === null || o[k] > o[best])) best = k;
  if (!best) return tier === 3 ? 'Clean run. Try the next drill.' : 'Clean run. Try the next tier.';
  return NEXT[`${best}/${id}`] ?? NEXT[best];
}
