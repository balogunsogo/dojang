import type { AttackKind } from '../input/actions';
import { type ActivityRecord, BELT_ORDER, type Belt, defaultProgress, minMs, type Progress, recordFriendMatch, recordMatch, recordTraining } from '../progress/progress';
import { HISTORY_LIMIT, type OpenRecord, type OpenResult, type TournamentSave } from '../tournament/tournament';
import { ACHIEVEMENTS, achievedIds } from './achievements';
import { contentHash } from './ids';
import type { Baseline, BaselinePayload, BaselinePolicy, MatchStats, ProfileView, ProgressEvent, TournamentTotals } from './types';

/**
 * The pure fold: legacy baselines + unique events → what the game reads.
 * Events are deduplicated by id and applied in (time, id) order, so the
 * same set of events always gives the same profile on every device.
 */
const RANK: Record<OpenResult, number> = { quarterfinalist: 0, semifinalist: 1, 'runner-up': 2, champion: 3 };
const OPEN_ACHIEVEMENTS = new Set(ACHIEVEMENTS.filter((a) => a.group === 'The Dojang Open').map((a) => a.id));

export const emptyStats = (): MatchStats => ({ knockouts: 0, headKicks: 0, counters: 0, landed: {} });
const emptyProgress = (): Omit<Progress, 'fighter'> => {
  const { fighter: _f, ...p } = defaultProgress();
  return p;
};
export const emptyTotals = (): TournamentTotals => ({ entered: 0, titles: 0, best: null });

export function emptyView(): ProfileView {
  return { progress: emptyProgress(), tournament: { nextNumber: 1, history: [], totals: emptyTotals() }, stats: emptyStats(), earned: {} };
}

const bestOf = (a: OpenResult | null, b: OpenResult | null) => (!a ? b : !b ? a : RANK[a] >= RANK[b] ? a : b);
const higherBelt = (a: Belt, b: Belt): Belt => (BELT_ORDER.indexOf(a) >= BELT_ORDER.indexOf(b) ? a : b);
const recordKey = (r: OpenRecord) => `${r.number}|${r.finishedAt}`;
const sortHistory = (h: OpenRecord[]) => [...h].sort((x, y) => (x.finishedAt < y.finishedAt ? 1 : x.finishedAt > y.finishedAt ? -1 : y.number - x.number));

// ---- Legacy baseline (handoff §6.3) -------------------------------------------

/** Turn a v1 save (already migrated by the existing loaders) into this install's baseline. */
export function baselineFromV1(progress: Progress, tournament: TournamentSave, installId: string, now = new Date()): Baseline {
  const { fighter: _f, ...p } = progress;
  const payload: BaselinePayload = {
    progress: p,
    tournament: { nextNumber: tournament.nextNumber, history: tournament.history, totals: { ...tournament.totals } },
    retro: achievedIds({ progress: p, totals: tournament.totals, stats: emptyStats() }),
  };
  return { installId, hash: contentHash(JSON.stringify({ progress: payload.progress, tournament: payload.tournament })), payload, policy: 'adopt', importedAt: now.toISOString() };
}

/** Anything worth keeping: a match, a training record, an Open entered, or a belt above White (handoff §6.4). */
export function isMeaningful(v: Pick<ProfileView, 'progress' | 'tournament'>): boolean {
  const p = v.progress;
  return p.matches.played > 0 || Object.keys(p.records).length > 0 || p.completed.length > 0 || v.tournament.totals.entered > 0 || v.tournament.history.length > 0 || p.belt !== 'white';
}

const counter = (a: number, b: number, policy: BaselinePolicy) => (policy === 'add' ? a + b : Math.max(a, b));

function combineRecords(a: Record<string, ActivityRecord>, b: Record<string, ActivityRecord>, policy: BaselinePolicy) {
  const out: Record<string, ActivityRecord> = { ...a };
  for (const [k, r] of Object.entries(b)) {
    const x = out[k];
    out[k] = !x
      ? { ...r }
      : {
          completions: counter(x.completions, r.completions, policy),
          attempts: counter(x.attempts, r.attempts, policy),
          bestAccuracy: Math.max(x.bestAccuracy, r.bestAccuracy),
          bestScore: Math.max(x.bestScore, r.bestScore),
          bestTime: x.bestTime === null ? r.bestTime : r.bestTime === null ? x.bestTime : Math.min(x.bestTime, r.bestTime),
          bestCombo: Math.max(x.bestCombo, r.bestCombo),
          ...(minMs(x.bestMs, r.bestMs) === undefined ? {} : { bestMs: minMs(x.bestMs, r.bestMs) }),
        };
  }
  return out;
}

/**
 * Combine one more baseline into the accumulated one. Union-safe facts merge
 * automatically (completed, bests, highest belt, Open history); counters can't
 * be deduplicated, so they follow the stored policy: max (default) or add.
 */
export function combineBaseline(acc: BaselinePayload, b: BaselinePayload, policy: BaselinePolicy): BaselinePayload {
  if (policy === 'adopt') policy = 'max';
  const p = acc.progress;
  const q = b.progress;
  const landed: Partial<Record<AttackKind, number>> = { ...p.landed };
  for (const [k, v] of Object.entries(q.landed)) landed[k as AttackKind] = counter(landed[k as AttackKind] ?? 0, v ?? 0, policy);
  const history = new Map(acc.tournament.history.map((h) => [recordKey(h), h]));
  for (const h of b.tournament.history) history.set(recordKey(h), h);
  return {
    progress: {
      version: 1,
      belt: higherBelt(p.belt, q.belt),
      completed: [...new Set([...p.completed, ...q.completed])],
      records: combineRecords(p.records, q.records, policy),
      landed,
      matches: {
        played: counter(p.matches.played, q.matches.played, policy),
        won: counter(p.matches.won, q.matches.won, policy),
        wins: { easy: counter(p.matches.wins.easy, q.matches.wins.easy, policy), normal: counter(p.matches.wins.normal, q.matches.wins.normal, policy), hard: counter(p.matches.wins.hard, q.matches.wins.hard, policy) },
        friendWins: counter(p.matches.friendWins, q.matches.friendWins, policy),
      },
    },
    tournament: {
      nextNumber: Math.max(acc.tournament.nextNumber, b.tournament.nextNumber),
      history: sortHistory([...history.values()]).slice(0, HISTORY_LIMIT),
      totals: {
        entered: counter(acc.tournament.totals.entered, b.tournament.totals.entered, policy),
        titles: counter(acc.tournament.totals.titles, b.tournament.totals.titles, policy),
        best: bestOf(acc.tournament.totals.best, b.tournament.totals.best),
      },
    },
    retro: [...new Set([...acc.retro, ...b.retro])],
  };
}

/** Every baseline attached to the owner, in import order, combined by their policies. */
export function combinedBaseline(baselines: Baseline[]): BaselinePayload | null {
  const sorted = [...baselines].sort((a, b) => (a.importedAt < b.importedAt ? -1 : a.importedAt > b.importedAt ? 1 : a.installId < b.installId ? -1 : 1));
  let acc: BaselinePayload | null = null;
  for (const b of sorted) acc = acc ? combineBaseline(acc, b.payload, b.policy) : structuredCloneSafe(b.payload);
  return acc;
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---- Events ----------------------------------------------------------------

/** Unique by id (first copy wins), in (time, id) order. */
export function orderEvents(events: ProgressEvent[]): ProgressEvent[] {
  const seen = new Map<string, ProgressEvent>();
  for (const e of events) if (!seen.has(e.id)) seen.set(e.id, e);
  return [...seen.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function addLanded(into: Partial<Record<AttackKind, number>>, add: Partial<Record<AttackKind, number>> | undefined) {
  if (!add) return into;
  const out = { ...into };
  for (const [k, v] of Object.entries(add)) if (typeof v === 'number' && Number.isFinite(v)) out[k as AttackKind] = (out[k as AttackKind] ?? 0) + v;
  return out;
}

/** Apply one event to a view (pure). */
export function applyEvent(v: ProfileView, e: ProgressEvent): ProfileView {
  switch (e.kind) {
    case 'match.finished': {
      const m = (e as ProgressEvent<'match.finished'>).payload;
      const withFighter = { ...v.progress, fighter: 'jae' } as Progress;
      const next = m.vs === 'friend' ? recordFriendMatch(withFighter, m.won) : recordMatch(withFighter, m.difficulty ?? 'normal', m.won);
      const { fighter: _f, ...progress } = next;
      const x = m.metrics;
      const stats = x
        ? { knockouts: v.stats.knockouts + (x.knockouts || 0), headKicks: v.stats.headKicks + (x.headKicks || 0), counters: v.stats.counters + (x.counters || 0), landed: addLanded(v.stats.landed, x.landed) }
        : v.stats;
      return { ...v, progress, stats };
    }
    case 'training.finished': {
      const r = (e as ProgressEvent<'training.finished'>).payload.result;
      const { fighter: _f, ...progress } = recordTraining({ ...v.progress, fighter: 'jae' } as Progress, r);
      return { ...v, progress };
    }
    case 'belt.promoted': {
      const b = (e as ProgressEvent<'belt.promoted'>).payload.belt;
      if (!BELT_ORDER.includes(b)) return v;
      return { ...v, progress: { ...v.progress, belt: higherBelt(v.progress.belt, b) } };
    }
    case 'open.entered': {
      const n = (e as ProgressEvent<'open.entered'>).payload.number;
      return { ...v, tournament: { ...v.tournament, nextNumber: Math.max(v.tournament.nextNumber, (n | 0) + 1) } };
    }
    case 'open.finished': {
      const rec = (e as ProgressEvent<'open.finished'>).payload.record;
      if (!rec || v.tournament.history.some((h) => recordKey(h) === recordKey(rec))) return v;
      const t = v.tournament;
      return {
        ...v,
        tournament: {
          nextNumber: Math.max(t.nextNumber, rec.number + 1),
          history: sortHistory([rec, ...t.history]).slice(0, HISTORY_LIMIT),
          totals: { entered: t.totals.entered + 1, titles: t.totals.titles + (rec.result === 'champion' ? 1 : 0), best: bestOf(t.totals.best, rec.result) },
        },
      };
    }
    case 'achievement.earned': {
      const id = (e as ProgressEvent<'achievement.earned'>).payload.id;
      if (id in v.earned) return v;
      return { ...v, earned: { ...v.earned, [id]: e.at } };
    }
    case 'progress.reset': {
      // Belt, records, match history and the new statistics restart; the Open's history is kept (as before Phase 14).
      const earned: Record<string, string | null> = {};
      for (const [k, d] of Object.entries(v.earned)) if (OPEN_ACHIEVEMENTS.has(k)) earned[k] = d;
      return { ...v, progress: emptyProgress(), stats: emptyStats(), earned };
    }
    default:
      return v; // unknown or informational kinds (open.bout) from newer builds
  }
}

/** Baselines + events → the profile view. */
export function fold(baselines: Baseline[], events: ProgressEvent[]): ProfileView {
  const base = combinedBaseline(baselines);
  let v = emptyView();
  if (base) {
    v = { progress: structuredCloneSafe(base.progress), tournament: structuredCloneSafe(base.tournament), stats: emptyStats(), earned: Object.fromEntries(base.retro.map((id) => [id, null])) };
  }
  for (const e of orderEvents(events)) v = applyEvent(v, e);
  return v;
}

/** Achievements the data proves that have no date yet: each gets one achievement.earned event. */
export function unearnedAchievements(v: ProfileView): string[] {
  return achievedIds({ progress: v.progress, totals: v.tournament.totals, stats: v.stats }).filter((id) => !(id in v.earned));
}
