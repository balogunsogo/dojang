import { fallbackOutcome } from '../tournament/simulate';
import { type ActiveOpen, applyResult, boutSeed, fixturesDue, isComplete, type OpenRecord, playerWins, toRecord, walkover } from '../tournament/tournament';
import { achievedIds } from './achievements';
import type { ServerEvent } from './cloudTypes';
import { combinedBaseline, fold, isMeaningful, orderEvents } from './fold';
import { uuid } from './ids';
import type { Baseline, BaselinePolicy, ProfileView, ProgressEvent } from './types';

/**
 * Connecting (handoff §6.4): what happens when a guest signs in. Pure, so
 * the five rows of the decision table are tested directly. Nothing is
 * written to the account before the player has answered any question, so
 * “Stay a guest” leaves both sides untouched.
 */
export interface DeviceSide {
  events: ProgressEvent[];
  baselines: Baseline[];
  active: ActiveOpen | null;
  view: ProfileView;
  installId: string;
}

export interface AccountSide {
  events: ServerEvent[];
  baselines: Baseline[];
  open: { active: ActiveOpen | null; version: number };
}

export type ConnectKind = 'create' | 'upload' | 'download' | 'auto' | 'ask';

export interface LegacyQuestion {
  device: { played: number; won: number };
  account: { played: number; won: number };
  max: { played: number; won: number };
  add: { played: number; won: number };
}

export interface OpenQuestion {
  account: ActiveOpen;
  device: ActiveOpen;
  /** The one further along; a tie defaults to the account's. */
  default: 'account' | 'device';
}

export interface Decision {
  kind: ConnectKind;
  legacy: LegacyQuestion | null;
  open: OpenQuestion | null;
}

export interface Answers {
  legacy?: 'max' | 'add';
  open?: 'account' | 'device';
}

const sameOpen = (a: ActiveOpen, b: ActiveOpen) => a.number === b.number && a.seed === b.seed && a.startedAt === b.startedAt;

export function accountHasProgress(a: AccountSide): boolean {
  return a.events.length > 0 || a.baselines.length > 0 || !!a.open.active;
}

export function deviceIsMeaningful(d: DeviceSide): boolean {
  return isMeaningful(d.view) || !!d.active;
}

/** This device's own legacy baseline (at most one: the v1 save of this install). */
const ownBaseline = (d: DeviceSide) => d.baselines.find((b) => b.installId === d.installId) ?? null;

export function decide(d: DeviceSide, a: AccountSide): Decision {
  const meaningful = deviceIsMeaningful(d);
  if (!accountHasProgress(a)) return { kind: meaningful ? 'upload' : 'create', legacy: null, open: null };
  if (!meaningful) return { kind: 'download', legacy: null, open: null };
  let legacy: LegacyQuestion | null = null;
  const mine = ownBaseline(d);
  // Counters can't be deduplicated: ask only when the account already carries a baseline from a different install.
  if (mine && !a.baselines.some((b) => b.installId === mine.installId) && a.baselines.some((b) => b.installId !== mine.installId)) {
    const acc = combinedBaseline(a.baselines)!;
    const dev = mine.payload.progress.matches;
    const am = acc.progress.matches;
    legacy = {
      device: { played: dev.played, won: dev.won },
      account: { played: am.played, won: am.won },
      max: { played: Math.max(dev.played, am.played), won: Math.max(dev.won, am.won) },
      add: { played: dev.played + am.played, won: dev.won + am.won },
    };
  }
  let open: OpenQuestion | null = null;
  if (d.active && a.open.active && !sameOpen(d.active, a.open.active)) {
    open = { account: a.open.active, device: d.active, default: playerWins(d.active) > playerWins(a.open.active) ? 'device' : 'account' };
  }
  return { kind: legacy || open ? 'ask' : 'auto', legacy, open };
}

/** Finish an Open that won't be continued as abandoned: walkover, remaining fixtures by the seeded fallback, then history. */
export function abandonOpen(active: ActiveOpen, now = new Date()): OpenRecord {
  let o: ActiveOpen = walkover(active);
  for (let guard = 0; guard < 8 && !isComplete(o); guard++) {
    const id = fixturesDue(o)[0];
    if (!id) break;
    const b = o.bouts[id];
    const r = fallbackOutcome(b.a!, b.b!, o.roundSeconds, boutSeed(o.seed, id), 'merge');
    o = applyResult(o, id, { winner: r.winner === 0 ? b.a! : b.b!, rounds: r.rounds, score: r.score, source: r.source }) ?? o;
  }
  return toRecord(o, true, now);
}

export interface Plan {
  /** Written to the account (in this order) before this device switches owner. */
  baselinesToUpload: Baseline[];
  eventsToUpload: ProgressEvent[];
  /** null: leave open_state as it is. */
  openWrite: { active: ActiveOpen | null; version: number } | null;
  /** The account's state afterwards (what this device keeps under user:<uid>). */
  events: ProgressEvent[];
  baselines: Baseline[];
  active: ActiveOpen | null;
  /** The status line for Progress. */
  line: 'connected' | 'restored' | 'combined';
}

/** What to write and keep for a decision (and the player's answers, if there were questions). */
export function plan(decision: Decision, answers: Answers, d: DeviceSide, a: AccountSide, now = new Date()): Plan {
  const serverEvents: ProgressEvent[] = a.events.map((e) => ({ id: e.id, kind: e.kind, payload: e.payload, at: e.at, deviceId: e.deviceId, acked: true }));
  if (decision.kind === 'download') {
    // The device had nothing meaningful: the empty guest is discarded.
    return { baselinesToUpload: [], eventsToUpload: [], openWrite: null, events: serverEvents, baselines: a.baselines, active: a.open.active, line: 'restored' };
  }
  const mine = ownBaseline(d);
  const baselinesToUpload: Baseline[] = [];
  if (mine && !a.baselines.some((b) => b.installId === mine.installId)) {
    // First baseline on the account: adopt it. Otherwise the player's answer to Question A (default: the larger of each).
    const policy: BaselinePolicy = a.baselines.length === 0 ? 'adopt' : (answers.legacy ?? 'max');
    baselinesToUpload.push({ ...mine, policy, importedAt: now.toISOString() });
  }
  const known = new Set(serverEvents.map((e) => e.id));
  const eventsToUpload = d.events.filter((e) => !known.has(e.id)).map((e) => ({ ...e, acked: false }));
  let active: ActiveOpen | null = a.open.active ?? d.active;
  let openWrite: Plan['openWrite'] = null;
  if (decision.open) {
    const keep = answers.open ?? decision.open.default;
    active = keep === 'account' ? decision.open.account : decision.open.device;
    const discarded = keep === 'account' ? decision.open.device : decision.open.account;
    eventsToUpload.push({ id: uuid(), kind: 'open.finished', payload: { record: abandonOpen(discarded, now), install: d.installId }, at: now.toISOString(), deviceId: d.installId, acked: false });
    if (keep === 'device') openWrite = { active, version: a.open.version };
  } else if (!a.open.active && d.active) openWrite = { active: d.active, version: a.open.version };
  return {
    baselinesToUpload,
    eventsToUpload,
    openWrite,
    events: orderEvents([...serverEvents, ...eventsToUpload]),
    baselines: [...a.baselines, ...baselinesToUpload],
    active,
    line: decision.kind === 'auto' || decision.kind === 'ask' ? 'combined' : 'connected',
  };
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Status line copy (handoff §10) for the profile after connecting. */
export function connectLine(line: Plan['line'], email: string, v: ProfileView): string {
  if (line === 'connected') return `Connected as ${email}. Your progress is now saved across devices.`;
  const belt = `${cap(v.progress.belt)} belt`;
  if (line === 'restored') {
    const n = achievedIds({ progress: v.progress, totals: v.tournament.totals, stats: v.stats }).length;
    return `Progress restored from your account: ${belt}, ${v.progress.matches.played} match${v.progress.matches.played === 1 ? '' : 'es'}, ${n} achievement${n === 1 ? '' : 's'}.`;
  }
  return `Progress combined: ${belt}, every achievement and record kept.`;
}

/** The account's folded view (for the reconciliation screen's copy). */
export const accountView = (a: AccountSide) => fold(a.baselines, a.events);
