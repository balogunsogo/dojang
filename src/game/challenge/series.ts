/**
 * Phase 17B: a friend challenge is a series of online matches between the
 * same two players. Pure data and functions, shared by both peers.
 *
 * Results are keyed by the room's match id (the host numbers matches), so a
 * result reported twice — or by both peers, or again after a reconnect — is
 * counted once. Only a confirmed result is ever added (GameSession reports a
 * match only when every input up to its end is confirmed; see netFrame), and
 * the series never changes the simulation.
 *
 * Players are identified by role ('h' host, 'g' guest), not by corner:
 * corners swap between games.
 */
export type SeriesFormat = 'bo5' | 'bo3' | 'single';
export type Side = 'h' | 'g';

export const FORMATS: readonly SeriesFormat[] = ['bo5', 'bo3', 'single'];
export const WINS_NEEDED: Record<SeriesFormat, number> = { bo5: 3, bo3: 2, single: 1 };
export const FORMAT_LABEL: Record<SeriesFormat, string> = { bo5: 'Best of 5', bo3: 'Best of 3', single: 'Single match' };
/** A drawn game doesn't count; play stops here even so (a level series is then drawn). */
export const MAX_GAMES = 9;

export interface GameResult {
  /** The room's match id (unique within a room, increasing). */
  n: number;
  winner: Side | null;
  /** The corner the host fought in. */
  hostCorner: 0 | 1;
  /** Rounds won: [host, guest]. */
  rounds: [number, number];
  /** Competitive points over the match (0 in Arcade): [host, guest]. */
  points: [number, number];
  /** Fighter ids: [host, guest]. */
  fighters: [string, string];
}

export interface Series {
  /** Random id chosen by the host; a restart or rematch starts a new one. */
  uid: string;
  format: SeriesFormat;
  games: GameResult[];
  startedAt: number;
}

export const newSeries = (format: SeriesFormat, uid: string = randomUid(), now = Date.now()): Series => ({ uid, format, games: [], startedAt: now });

export function randomUid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function score(s: Series): { h: number; g: number } {
  let h = 0;
  let g = 0;
  for (const r of s.games) {
    if (r.winner === 'h') h++;
    else if (r.winner === 'g') g++;
  }
  return { h, g };
}

/** The series winner, 'draw' (a level series at MAX_GAMES), or null while it is still going. */
export function seriesWinner(s: Series): Side | 'draw' | null {
  const need = WINS_NEEDED[s.format];
  const { h, g } = score(s);
  if (h >= need) return 'h';
  if (g >= need) return 'g';
  if (s.games.length >= MAX_GAMES) return h === g ? 'draw' : h > g ? 'h' : 'g';
  return null;
}

export const isDone = (s: Series) => seriesWinner(s) !== null;
/** The game number about to be played (1-based). */
export const nextGame = (s: Series) => s.games.length + 1;

/** Who leads, or null when level. */
export function leader(s: Series): Side | null {
  const { h, g } = score(s);
  return h === g ? null : h > g ? 'h' : 'g';
}

/**
 * Sort by match id, drop duplicates (the first copy wins) and anything after
 * the series was decided. Pure; never mutates its input.
 */
export function normalize(s: Series): Series {
  const seen = new Set<number>();
  const sorted = [...s.games].sort((a, b) => a.n - b.n);
  const out: Series = { ...s, games: [] };
  for (const r of sorted) {
    if (seen.has(r.n)) continue;
    seen.add(r.n);
    if (isDone(out)) break;
    out.games = [...out.games, r];
  }
  return out;
}

/** Add one confirmed result. Duplicates and results after the series ended change nothing. */
export function addResult(s: Series, r: GameResult): Series {
  if (s.games.some((g) => g.n === r.n) || isDone(s)) return s;
  return normalize({ ...s, games: [...s.games, r] });
}

/**
 * Combine two copies of the same series (host and guest, or before and after
 * a reconnect): the union of their games by match id. `a`'s copy of a game
 * wins a disagreement (call with the host's copy first). Copies of different
 * series are not merged: `a` is returned.
 */
export function mergeSeries(a: Series, b: Series): Series {
  if (a.uid !== b.uid) return a;
  const byN = new Map<number, GameResult>();
  for (const r of b.games) byN.set(r.n, r);
  for (const r of a.games) byN.set(r.n, r);
  return normalize({ ...a, games: [...byN.values()] });
}

export const sameSeries = (a: Series | null, b: Series | null) =>
  !!a && !!b && a.uid === b.uid && a.format === b.format && a.games.length === b.games.length && a.games.every((g, i) => g.n === b.games[i].n && g.winner === b.games[i].winner);

const isSide = (x: unknown): x is Side | null => x === 'h' || x === 'g' || x === null;
const nat = (x: unknown, max = 1e6) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
const pair = (x: unknown, max: number): x is [number, number] => Array.isArray(x) && x.length === 2 && nat(x[0], max) && nat(x[1], max);
const idStr = (x: unknown) => typeof x === 'string' && /^[a-z]{2,12}$/.test(x);

/** Validate a series from the network or storage; null if it isn't one. */
export function sanitizeSeries(x: unknown): Series | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.uid !== 'string' || !/^[A-Za-z0-9-]{6,64}$/.test(o.uid)) return null;
  if (!FORMATS.includes(o.format as SeriesFormat)) return null;
  if (!Array.isArray(o.games) || o.games.length > MAX_GAMES * 2) return null;
  const games: GameResult[] = [];
  for (const g of o.games as Record<string, unknown>[]) {
    if (!g || typeof g !== 'object') return null;
    if (!nat(g.n) || !isSide(g.winner) || (g.hostCorner !== 0 && g.hostCorner !== 1) || !pair(g.rounds, 9) || !pair(g.points, 999)) return null;
    if (!Array.isArray(g.fighters) || g.fighters.length !== 2 || !g.fighters.every(idStr)) return null;
    games.push({ n: g.n as number, winner: g.winner, hostCorner: g.hostCorner, rounds: [...(g.rounds as [number, number])], points: [...(g.points as [number, number])], fighters: [g.fighters[0] as string, g.fighters[1] as string] });
  }
  return normalize({ uid: o.uid, format: o.format as SeriesFormat, games, startedAt: nat(o.startedAt, 1e14) ? (o.startedAt as number) : 0 });
}
