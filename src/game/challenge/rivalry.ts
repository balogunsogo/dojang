import { type Series, type SeriesFormat, type Side, FORMATS, seriesWinner } from './series';

/**
 * Phase 17B: rivalry history. One record per series, from this player's side.
 *
 * Friends are told apart by an opaque random id (`rid`), never by an account
 * id, e-mail or the room's credentials. Records merge by series id, so the
 * same series seen on two devices (or reported twice) is stored once.
 */
export type SeriesOutcome = 'won' | 'lost' | 'draw' | 'abandoned';

export interface GameLine {
  won: boolean | null;
  /** [rounds, points] for this player and the rival. */
  me: [number, number];
  them: [number, number];
  /** Fighter ids: [mine, theirs]. */
  fighters: [string, string];
}

export interface SeriesRecord {
  uid: string;
  /** Last update (ms). */
  at: number;
  format: SeriesFormat;
  rival: { rid: string; nick: string };
  myNick: string;
  result: SeriesOutcome;
  games: GameLine[];
}

export interface Rivalries {
  version: 1;
  /** This player's own opaque id, shown to friends' devices. */
  rid: string;
  series: SeriesRecord[];
  updatedAt: string | null;
}

export const MAX_RECORDS = 100;
const RID = /^[A-Za-z0-9-]{8,64}$/;

export function emptyRivalries(rid: string): Rivalries {
  return { version: 1, rid, series: [], updatedAt: null };
}

/** A nickname as shown: one line, at most 16 characters, no control characters. */
export const cleanNick = (n: unknown) =>
  typeof n === 'string'
    ? n
        .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 16)
    : '';

/** This player's record of a series (from the room's host/guest view). An unfinished series is recorded as abandoned. */
export function recordFromSeries(s: Series, mine: Side, rival: { rid: string; nick: string }, myNick: string, now = Date.now()): SeriesRecord {
  const me = mine === 'h' ? 0 : 1;
  const them = 1 - me;
  const w = seriesWinner(s);
  const result: SeriesOutcome = w === null ? 'abandoned' : w === 'draw' ? 'draw' : w === mine ? 'won' : 'lost';
  return {
    uid: s.uid,
    at: now,
    format: s.format,
    rival: { rid: rival.rid, nick: cleanNick(rival.nick) || 'Friend' },
    myNick: cleanNick(myNick) || 'Player',
    result,
    games: s.games.map((g) => ({
      won: g.winner === null ? null : g.winner === mine,
      me: [g.rounds[me], g.points[me]],
      them: [g.rounds[them], g.points[them]],
      fighters: [g.fighters[me], g.fighters[them]],
    })),
  };
}

/** A series with no games is never recorded. */
export const recordable = (s: Series) => s.games.length > 0;

const rank = (r: SeriesRecord) => (r.result === 'abandoned' ? 0 : 1);
/** The better of two records of one series: a finished result beats an abandoned one, then more games, then newer. */
function better(a: SeriesRecord, b: SeriesRecord): SeriesRecord {
  if (rank(a) !== rank(b)) return rank(a) > rank(b) ? a : b;
  if (a.games.length !== b.games.length) return a.games.length > b.games.length ? a : b;
  return b.at > a.at ? b : a;
}

function cap(list: SeriesRecord[]) {
  return [...list].sort((x, y) => y.at - x.at).slice(0, MAX_RECORDS);
}

/** Add or update one record. */
export function upsert(r: Rivalries, rec: SeriesRecord): Rivalries {
  const old = r.series.find((x) => x.uid === rec.uid);
  const next = old ? better(old, rec) : rec;
  if (old === next) return r;
  return { ...r, series: cap([...r.series.filter((x) => x.uid !== rec.uid), next]) };
}

/**
 * Merge two copies (this device and the account's): the union of records by
 * series id. The account's own id is kept when it has one, so a player keeps
 * one identity across devices.
 */
export function mergeRivalries(local: Rivalries, server: Rivalries | null): Rivalries {
  if (!server) return local;
  let out: Rivalries = { ...server, series: [...server.series] };
  for (const rec of local.series) out = upsert(out, rec);
  out.updatedAt = [local.updatedAt, server.updatedAt].filter(Boolean).sort().pop() ?? null;
  return out;
}

export const sameRecords = (a: Rivalries, b: Rivalries) =>
  a.rid === b.rid && a.series.length === b.series.length && a.series.every((x) => b.series.some((y) => y.uid === x.uid && y.result === x.result && y.games.length === x.games.length));

const nat = (x: unknown, max = 1e6) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
const pair = (x: unknown, max: number) => Array.isArray(x) && x.length === 2 && nat(x[0], max) && nat(x[1], max);
const idStr = (x: unknown) => typeof x === 'string' && /^[a-z]{2,12}$/.test(x);
const OUTCOMES: SeriesOutcome[] = ['won', 'lost', 'draw', 'abandoned'];

function sanitizeRecord(x: unknown): SeriesRecord | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const rv = o.rival as Record<string, unknown> | undefined;
  if (typeof o.uid !== 'string' || !/^[A-Za-z0-9-]{6,64}$/.test(o.uid) || !nat(o.at, 1e14) || !FORMATS.includes(o.format as SeriesFormat)) return null;
  if (!rv || typeof rv.rid !== 'string' || !RID.test(rv.rid) || !OUTCOMES.includes(o.result as SeriesOutcome) || !Array.isArray(o.games) || o.games.length > 9) return null;
  const games: GameLine[] = [];
  for (const g of o.games as Record<string, unknown>[]) {
    if (!g || typeof g !== 'object' || !(g.won === null || typeof g.won === 'boolean') || !pair(g.me, 999) || !pair(g.them, 999)) return null;
    if (!Array.isArray(g.fighters) || g.fighters.length !== 2 || !g.fighters.every(idStr)) return null;
    games.push({ won: g.won as boolean | null, me: [...(g.me as [number, number])], them: [...(g.them as [number, number])], fighters: [g.fighters[0], g.fighters[1]] });
  }
  return { uid: o.uid, at: o.at as number, format: o.format as SeriesFormat, rival: { rid: rv.rid, nick: cleanNick(rv.nick) || 'Friend' }, myNick: cleanNick(o.myNick) || 'Player', result: o.result as SeriesOutcome, games };
}

/** Validate stored or downloaded rivalries; bad records are dropped, a bad whole gives an empty history with `fallbackRid`. */
export function sanitizeRivalries(x: unknown, fallbackRid: string): Rivalries {
  if (!x || typeof x !== 'object') return emptyRivalries(fallbackRid);
  const o = x as Record<string, unknown>;
  const rid = typeof o.rid === 'string' && RID.test(o.rid) ? o.rid : fallbackRid;
  const seen = new Set<string>();
  const series: SeriesRecord[] = [];
  for (const r of Array.isArray(o.series) ? o.series : []) {
    const rec = sanitizeRecord(r);
    if (rec && !seen.has(rec.uid)) {
      seen.add(rec.uid);
      series.push(rec);
    }
  }
  return { version: 1, rid, series: cap(series), updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null };
}

export interface RivalSummary {
  rid: string;
  nick: string;
  seriesWon: number;
  seriesLost: number;
  seriesDrawn: number;
  abandoned: number;
  gamesWon: number;
  gamesLost: number;
  last: number;
  records: SeriesRecord[];
}

/** Head-to-head per friend, most recently played first. */
export function rivals(r: Rivalries): RivalSummary[] {
  const by = new Map<string, RivalSummary>();
  for (const rec of [...r.series].sort((a, b) => b.at - a.at)) {
    let s = by.get(rec.rival.rid);
    if (!s) by.set(rec.rival.rid, (s = { rid: rec.rival.rid, nick: rec.rival.nick, seriesWon: 0, seriesLost: 0, seriesDrawn: 0, abandoned: 0, gamesWon: 0, gamesLost: 0, last: rec.at, records: [] }));
    s.records.push(rec);
    if (rec.result === 'won') s.seriesWon++;
    else if (rec.result === 'lost') s.seriesLost++;
    else if (rec.result === 'draw') s.seriesDrawn++;
    else s.abandoned++;
    for (const g of rec.games) {
      if (g.won === true) s.gamesWon++;
      else if (g.won === false) s.gamesLost++;
    }
  }
  return [...by.values()];
}
