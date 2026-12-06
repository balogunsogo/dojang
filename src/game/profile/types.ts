import type { Difficulty } from '../ai/AIController';
import type { AttackKind } from '../input/actions';
import type { Belt, Progress, TrainingResult } from '../progress/progress';
import type { OpenRecord, OpenResult } from '../tournament/tournament';

/**
 * Phase 14: every progression result is an event with a device-generated
 * id. The server stores each id once; totals are always recomputed by
 * folding events over the legacy baseline, never by adding device totals.
 */
export type EventKind = 'match.finished' | 'training.finished' | 'open.entered' | 'open.bout' | 'open.finished' | 'belt.promoted' | 'achievement.earned' | 'progress.reset';

/** Per-match metrics recorded from this update (never fed back into the simulation). */
export interface MatchMetrics {
  /** Arcade rounds won by the opponent's knockout. */
  knockouts: number;
  /** Kicks landed to the head. */
  headKicks: number;
  /** Hits landed within 1.4 s of the player's successful block. */
  counters: number;
  /** Hits landed, by technique. */
  landed: Partial<Record<AttackKind, number>>;
}

export interface EventPayloads {
  'match.finished': { mode: 'arcade' | 'competitive'; vs: 'ai' | 'friend'; difficulty?: Difficulty; won: boolean; open?: number; metrics?: MatchMetrics };
  'training.finished': { result: TrainingResult };
  'open.entered': { number: number; install: string };
  'open.bout': { number: number; bout: string; install: string };
  'open.finished': { record: OpenRecord; install: string };
  'belt.promoted': { belt: Belt };
  'achievement.earned': { id: string };
  'progress.reset': Record<string, never>;
}

export interface ProgressEvent<K extends EventKind = EventKind> {
  /** uuid generated on the device: the dedupe key, locally and on the server. */
  id: string;
  kind: K;
  payload: EventPayloads[K];
  /** ISO time it happened. */
  at: string;
  deviceId: string;
  /** The server has stored it (or it came from the server). */
  acked: boolean;
}

/** New statistics, counting from Phase 14 (zero before). */
export interface MatchStats {
  knockouts: number;
  headKicks: number;
  counters: number;
  landed: Partial<Record<AttackKind, number>>;
}

export interface TournamentTotals {
  entered: number;
  titles: number;
  best: OpenResult | null;
}

/** The progression part of a legacy save (fighter and settings stay with the device). */
export interface BaselinePayload {
  progress: Omit<Progress, 'fighter'>;
  tournament: { nextNumber: number; history: OpenRecord[]; totals: TournamentTotals };
  /** Achievements this save already proves: shown as “Earned before this update”. */
  retro: string[];
}

export type BaselinePolicy = 'adopt' | 'max' | 'add';

/** One v1 save, imported once per install (server key: user_id + install_id). */
export interface Baseline {
  installId: string;
  hash: string;
  payload: BaselinePayload;
  policy: BaselinePolicy;
  importedAt: string;
}

/** What the game reads: the fold of baselines and events. */
export interface ProfileView {
  progress: Omit<Progress, 'fighter'>;
  tournament: { nextNumber: number; history: OpenRecord[]; totals: TournamentTotals };
  stats: MatchStats;
  /** Achievement id → ISO date earned, or null when earned before this update. */
  earned: Record<string, string | null>;
}
