import type { NetLink } from '../GameSession';
import type { ArenaId } from '../render/arenas/ids';
import type { Belt } from '../progress/progress';
import { type CharacterId, isCharacterId } from '../render/characterFactory';
import type { NetMsg } from './Rollback';
import { type GameResult, type Series, type SeriesFormat, addResult, FORMATS, isDone, mergeSeries, newSeries, sameSeries, sanitizeSeries } from '../challenge/series';

/** Multiplayer server (a Cloudflare Worker). Online play is hidden when unset. */
export const NET_URL = (import.meta.env.VITE_NET_URL as string | undefined)?.replace(/\/$/, '') ?? '';
/** Optional base for invite links (set for embedded builds such as itch.io). */
const INVITE_URL = (import.meta.env.VITE_INVITE_URL as string | undefined) ?? '';
/** Both players must run the same build (the simulation must match exactly). */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
/**
 * Online input protocol. Raised when the encoded intent changes meaning
 * (Phase 16: 5-bit attack field, new techniques). It is part of the version
 * the room server compares, so even two `dev` builds of different protocols
 * are refused before a match starts. Phase 17B (3): friend-challenge series
 * messages and the series result flow.
 */
export const NET_PROTOCOL = 3;
/** What the room server compares between host and guest (at most 32 characters). */
export const NET_VERSION = `p${NET_PROTOCOL}.${BUILD_ID}`.slice(0, 32);

/** Online play is behind a flag until it has been tested: `?online=1` turns it on for this browser. */
export function onlineEnabled(): boolean {
  if (!NET_URL) return false;
  const q = new URLSearchParams(location.search);
  try {
    if (q.get('online') === '1') localStorage.setItem('dojang.online', '1');
    if (q.get('online') === '0') localStorage.removeItem('dojang.online');
    return import.meta.env.VITE_ONLINE === '1' || q.has('room') || localStorage.getItem('dojang.online') === '1';
  } catch {
    return import.meta.env.VITE_ONLINE === '1' || q.has('room') || q.get('online') === '1';
  }
}

export type InputKind = 'keyboard' | 'touch' | 'gamepad';
export interface PeerInfo {
  nick: string;
  fighter: CharacterId;
  belt: Belt;
  ready: boolean;
  input: InputKind;
  /** Set when this client can't load the other player's fighter (different roster): the match is blocked until someone refreshes. */
  incompatible?: boolean;
  /** Phase 17B: an opaque random id for rivalry history (never an account id or a room credential). */
  rid?: string;
}
export interface MatchCfg {
  mode: 'arcade' | 'competitive';
  round: 60 | 90 | 120;
  /**
   * The host's arena (Phase 13). Cosmetic: never part of the input stream,
   * snapshots or rollback state. An older peer omits it and a newer one may
   * send an id this build doesn't know; both play in the Dojang.
   */
  arena?: ArenaId;
  /** Phase 17B: the challenge format (the host's choice; best of 5 by default). */
  series?: SeriesFormat;
}

export interface NetState {
  status: 'idle' | 'connecting' | 'lobby' | 'countdown' | 'playing' | 'error';
  role: 'host' | 'guest' | null;
  code: string | null;
  error: string | null;
  /** The other player is connected to the room. */
  peerPresent: boolean;
  /** When the other player dropped (ms timestamp), null while connected. */
  peerGoneAt: number | null;
  /** Our own connection to the server is down and retrying. */
  reconnecting: boolean;
  me: PeerInfo;
  peer: PeerInfo | null;
  cfg: MatchCfg;
  /** Round-trip time (ms). */
  ping: number | null;
  /** Direct peer-to-peer link open (otherwise traffic is relayed). */
  direct: boolean;
  /** Corner the host fights in (swaps on every rematch). */
  hostCorner: 0 | 1;
  countdownEnd: number | null;
  rematch: { me: boolean; peer: boolean };
  /** Bumps on every new match start. */
  matchId: number;
  /** The other player's fighter isn't in this build's roster: never start (or substitute) until a refresh. */
  peerFighterUnknown: boolean;
  /** Online pause: both players are paused; it resumes on its own at `until` (ms timestamp). */
  pause: { by: 'me' | 'peer'; until: number } | null;
  /** After a resume, play continues at this time (a short countdown on both screens). */
  resumeAt: number | null;
  /** Phase 17B: the challenge series in this room (null for a guest until the host's copy arrives). */
  series: Series | null;
  /** Both players must agree to restart the series (or start a new one once it is over). */
  restart: { me: boolean; peer: boolean };
  /** A one-off message for the lobby (a game that was not counted). */
  notice: string | null;
  /** The friend this challenge is against (kept after they drop, and across a resume) for rivalry history. */
  rival: { rid: string; nick: string } | null;
}

type Msg =
  | { t: 'hello'; role: string; peer: boolean }
  | { t: 'peer'; present: boolean }
  | { t: 'error'; code: string }
  | { t: 'info'; p: PeerInfo }
  | { t: 'cfg'; c: MatchCfg }
  | { t: 'start'; hostCorner: 0 | 1; c: MatchCfg; id: number }
  | { t: 'rtc'; sdp?: RTCSessionDescriptionInit; cand?: RTCIceCandidateInit }
  /** Game traffic, tagged with the match it belongs to. */
  | { t: 'g'; m: NetMsg; id: number }
  | { t: 'ping'; ts: number }
  | { t: 'pong'; ts: number }
  | { t: 'rematch'; on: boolean }
  | { t: 'pause'; on: boolean }
  | { t: 'lobby' }
  | { t: 'bye' }
  /** Phase 17B: the sender's copy of the series (merged by match id). */
  | { t: 'series'; s: unknown }
  | { t: 'restart'; on: boolean }
  /** Guest → host: please swap corners. */
  | { t: 'swap' }
  /** Host → guest: the corner the host takes next. */
  | { t: 'corner'; hostCorner: 0 | 1 };

export const ERRORS: Record<string, string> = {
  'not-found': 'That room doesn’t exist (or has closed). Ask your friend for a new link.',
  'bad-code': 'Room codes are 6 letters and numbers, like K7Q2PX. Check the code and try again.',
  full: 'Someone else already joined that room.',
  expired: 'That invite has expired. Ask your friend for a new link.',
  version: 'You and your friend are on different versions of DOJANG. Both of you, please refresh the page.',
  taken: 'That room code is in use. Try again.',
  'host-left': 'The host left, so the room closed.',
  'peer-left': 'Your friend left.',
  network: 'Can’t reach the multiplayer server. Check your connection and try again.',
};

/** Phase 17B: a challenge this browser was in, kept so a player who reloads or drops can rejoin it. */
export interface SavedChallenge {
  code: string;
  role: 'host' | 'guest';
  cfg: MatchCfg;
  series: Series;
  matchId: number;
  hostCorner: 0 | 1;
  peerNick: string;
  peerRid?: string;
  savedAt: number;
}
const CHALLENGE_KEY = 'dojang.challenge.v1';
const RID = /^[A-Za-z0-9-]{8,64}$/;
/** How long a saved challenge can be resumed. The room itself closes 2 minutes after the host leaves. */
export const RESUME_MS = 2 * 60 * 60 * 1000;
export const DROPPED_NOTICE = 'Your friend dropped out, so that game wasn’t counted. The series score is unchanged; it continues when they’re back.';

export function loadChallenge(now = Date.now()): SavedChallenge | null {
  try {
    const raw = localStorage.getItem(CHALLENGE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<SavedChallenge>;
    const series = sanitizeSeries(o.series);
    if (!series || typeof o.code !== 'string' || !/^[A-Z0-9]{4,8}$/.test(o.code) || (o.role !== 'host' && o.role !== 'guest')) return null;
    if (typeof o.savedAt !== 'number' || now - o.savedAt > RESUME_MS || isDone(series)) {
      localStorage.removeItem(CHALLENGE_KEY);
      return null;
    }
    const cfg: Partial<MatchCfg> = o.cfg && typeof o.cfg === 'object' ? o.cfg : {};
    return {
      code: o.code,
      role: o.role,
      cfg: { mode: cfg.mode === 'competitive' ? 'competitive' : 'arcade', round: cfg.round === 60 || cfg.round === 120 ? cfg.round : 90, arena: cfg.arena, series: series.format },
      series,
      matchId: typeof o.matchId === 'number' && o.matchId >= 0 ? Math.floor(o.matchId) : 0,
      hostCorner: o.hostCorner === 1 ? 1 : 0,
      peerNick: typeof o.peerNick === 'string' ? o.peerNick.slice(0, 16) : '',
      ...(typeof o.peerRid === 'string' && RID.test(o.peerRid) ? { peerRid: o.peerRid } : {}),
      savedAt: o.savedAt,
    };
  } catch {
    return null;
  }
}
export function clearChallenge() {
  try {
    localStorage.removeItem(CHALLENGE_KEY);
  } catch {
    /* ignore */
  }
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const COUNTDOWN_MS = 3000;
/** How long an online pause lasts before the match resumes on its own. */
export const PAUSE_MS = 30000;
/** Countdown after a resume, so both players are ready. */
export const RESUME_COUNTDOWN_MS = 3000;
const GIVE_UP_MS = 2 * 60 * 1000;

/** Stable per browser, so a friend who closes the tab can rejoin with the same link. */
function clientId() {
  try {
    let id = localStorage.getItem('dojang.netid');
    if (!id) localStorage.setItem('dojang.netid', (id = crypto.randomUUID()));
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * Lobby and connection for one online room. The server pairs the two
 * players and relays messages; game traffic uses a direct WebRTC data
 * channel when one can be opened, and falls back to the relay otherwise.
 */
export class NetClient {
  state: NetState;
  private subs = new Set<() => void>();
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private pingTimer = 0;
  private retry = 0;
  private retryTimer = 0;
  private closedByUs = false;
  private droppedAt = 0;
  private pauseTimer = 0;
  /** This client rejoined a saved challenge: the other side drops any game in progress. */
  private resumed = false;
  /** The running match's link (GameSession sets onMessage). */
  readonly link: NetLink = { send: (m) => this.sendFast({ t: 'g', m, id: this.state.matchId }), onMessage: null };

  constructor() {
    this.state = this.fresh();
  }

  private fresh(): NetState {
    return {
      status: 'idle',
      role: null,
      code: null,
      error: null,
      peerPresent: false,
      peerGoneAt: null,
      reconnecting: false,
      me: { nick: '', fighter: 'jae', belt: 'white', ready: false, input: 'keyboard' },
      peer: null,
      cfg: { mode: 'arcade', round: 90 },
      ping: null,
      direct: false,
      hostCorner: 0,
      countdownEnd: null,
      rematch: { me: false, peer: false },
      matchId: 0,
      peerFighterUnknown: false,
      pause: null,
      resumeAt: null,
      series: null,
      restart: { me: false, peer: false },
      notice: null,
      rival: null,
    };
  }

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  getState = () => this.state;
  private set(p: Partial<NetState>) {
    const prev = this.state;
    this.state = { ...this.state, ...p };
    const s = this.state;
    if (s.code && s.series && s.status !== 'idle' && s.status !== 'error' && (prev.series !== s.series || prev.matchId !== s.matchId || prev.hostCorner !== s.hostCorner || prev.rival !== s.rival)) this.persist();
    for (const fn of this.subs) fn();
  }

  /** Keep the running challenge so it can be resumed after a reload or a dropped connection. */
  private persist() {
    const s = this.state;
    if (!s.code || !s.role || !s.series) return;
    if (isDone(s.series)) return clearChallenge();
    const saved: SavedChallenge = { code: s.code, role: s.role, cfg: s.cfg, series: s.series, matchId: s.matchId, hostCorner: s.hostCorner, peerNick: s.rival?.nick ?? '', ...(s.rival ? { peerRid: s.rival.rid } : {}), savedAt: Date.now() };
    try {
      localStorage.setItem(CHALLENGE_KEY, JSON.stringify(saved));
    } catch {
      /* private mode: no resume */
    }
  }

  // ── Public actions ──────────────────────────────────────────────────
  host(me: PeerInfo, cfg: MatchCfg) {
    let code = '';
    for (let i = 0; i < 6; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    const c = { ...cfg, series: FORMATS.includes(cfg.series as SeriesFormat) ? cfg.series : 'bo5' };
    this.open('host', code, me, c);
    this.set({ series: newSeries(c.series!) });
  }

  /**
   * Rejoin a saved challenge (after a reload or a lost connection). The host
   * reopens its room with the same code; the series, match numbering and
   * corners carry on, and both copies of the series are merged by match id.
   */
  resume(saved: SavedChallenge, me: PeerInfo) {
    this.open(saved.role, saved.code, me, saved.cfg);
    this.resumed = true;
    this.set({ series: saved.series, matchId: saved.matchId, hostCorner: saved.hostCorner, rival: saved.peerRid ? { rid: saved.peerRid, nick: saved.peerNick } : null });
  }

  join(code: string, me: PeerInfo) {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    // Room codes are 4-8 characters; anything else cannot be a room (the server only routes those).
    if (clean.length < 4 || clean.length > 8) {
      this.teardown();
      this.set({ ...this.fresh(), status: 'error', error: ERRORS['bad-code'] });
      return;
    }
    this.open('guest', clean, me, this.state.cfg);
  }

  inviteLink() {
    // An embedded build (itch.io) points invites at the website, not at its own iframe URL.
    const u = new URL(INVITE_URL || location.href);
    u.search = `?room=${this.state.code}`;
    u.hash = '';
    return u.toString();
  }

  updateMe(p: Partial<PeerInfo>) {
    this.set({ me: { ...this.state.me, ...p } });
    this.sendWs({ t: 'info', p: this.state.me });
    this.maybeStart();
  }

  setCfg(c: Partial<MatchCfg>) {
    if (this.state.role !== 'host') return;
    const s = this.state;
    // The format is fixed once a game of the series has been played.
    if (c.series && s.series && s.series.games.length > 0 && c.series !== s.series.format) c = { ...c, series: s.series.format };
    this.set({ cfg: { ...s.cfg, ...c } });
    this.sendWs({ t: 'cfg', c: this.state.cfg });
    if (c.series && (!s.series || s.series.format !== c.series)) {
      this.set({ series: newSeries(c.series) });
      this.sendSeries();
    }
  }

  // ── Phase 17B: challenge series ────────────────────────────────────
  private sendSeries() {
    if (this.state.series) this.sendWs({ t: 'series', s: this.state.series });
  }

  /**
   * A confirmed match result for the running match. Results for another
   * match id, a second report of the same match, or a result after the
   * series is decided change nothing.
   */
  recordResult(r: GameResult) {
    const s = this.state;
    if (!s.series || r.n !== s.matchId || s.status !== 'playing') return;
    const next = addResult(s.series, r);
    if (next === s.series) return;
    this.set({ series: next });
    this.sendSeries();
  }

  /** Ask to restart the series (or play a new one once it is over). Both players must agree. */
  requestRestart() {
    this.set({ restart: { ...this.state.restart, me: true } });
    this.sendWs({ t: 'restart', on: true });
    this.maybeRestart();
  }

  /** In the lobby: swap corners for the next game (either player; the host applies it). */
  swapCorners() {
    const s = this.state;
    if (s.status !== 'lobby') return;
    if (s.role === 'host') this.applySwap();
    else this.sendWs({ t: 'swap' });
  }

  private applySwap() {
    const hostCorner = (1 - this.state.hostCorner) as 0 | 1;
    const me = { ...this.state.me, ready: false };
    this.set({ hostCorner, me });
    this.sendWs({ t: 'corner', hostCorner });
    this.sendWs({ t: 'info', p: me });
  }

  private maybeRestart() {
    const s = this.state;
    if (s.role !== 'host' || !s.restart.me || !s.restart.peer || !s.series) return;
    this.set({ series: newSeries(s.series.format), restart: { me: false, peer: false } });
    this.sendSeries();
    if (s.status === 'playing' && this.compatible()) {
      const hostCorner = (1 - s.hostCorner) as 0 | 1;
      const id = s.matchId + 1;
      this.sendWs({ t: 'start', hostCorner, c: s.cfg, id });
      this.begin(hostCorner, s.cfg, id);
    } else this.sendWs({ t: 'restart', on: false });
  }

  private onSeries(raw: unknown) {
    const theirs = sanitizeSeries(raw);
    const s = this.state;
    if (!theirs) return;
    if (s.role === 'guest') {
      // The host decides which series is running; game results are merged.
      const next = !s.series || s.series.uid !== theirs.uid ? theirs : mergeSeries(theirs, s.series);
      if (!sameSeries(next, s.series)) this.set({ series: next, restart: s.series?.uid === theirs.uid ? s.restart : { me: false, peer: false } });
      return;
    }
    if (!s.series || s.series.uid !== theirs.uid) return this.sendSeries();
    const next = mergeSeries(s.series, theirs);
    if (!sameSeries(next, s.series)) this.set({ series: next });
    if (!sameSeries(next, theirs)) this.sendSeries();
  }

  /** After a match: ask for a rematch (starts when both agree; corners swap). */
  requestRematch() {
    if (this.state.series && isDone(this.state.series)) return;
    this.set({ rematch: { ...this.state.rematch, me: true } });
    this.sendWs({ t: 'rematch', on: true });
    this.maybeRematch();
  }

  /** Pause the match for both players (auto-resumes after PAUSE_MS). */
  pauseMatch() {
    if (this.state.status !== 'playing' || this.state.pause) return;
    this.sendWs({ t: 'pause', on: true });
    this.setPaused('me');
  }

  /** Resume for both players, after a short countdown. Either player can resume. */
  resumeMatch() {
    if (!this.state.pause) return;
    this.sendWs({ t: 'pause', on: false });
    this.setResumed();
  }

  /** The simulation should not advance (paused, or counting down to resume). */
  get holding() {
    const s = this.state;
    return !!s.pause || (s.resumeAt !== null && s.resumeAt > Date.now());
  }

  private setPaused(by: 'me' | 'peer') {
    window.clearTimeout(this.pauseTimer);
    this.pauseTimer = window.setTimeout(() => this.resumeMatch(), PAUSE_MS);
    this.set({ pause: { by, until: Date.now() + PAUSE_MS }, resumeAt: null });
  }

  private setResumed() {
    window.clearTimeout(this.pauseTimer);
    const resumeAt = Date.now() + RESUME_COUNTDOWN_MS;
    this.set({ pause: null, resumeAt });
    window.setTimeout(() => this.state.resumeAt === resumeAt && this.set({ resumeAt: null }), RESUME_COUNTDOWN_MS);
  }

  backToLobby() {
    this.sendWs({ t: 'lobby' });
    this.toLobby();
  }

  leave() {
    this.closedByUs = true;
    this.resumed = false;
    clearChallenge();
    this.sendWs({ t: 'bye' });
    this.teardown();
    this.state = this.fresh();
    this.set({});
  }

  /**
   * The other player stayed away too long during a game. The game is not
   * counted (nothing was confirmed), the room and the series stay, and both
   * go back to the lobby so the friend can rejoin and carry on.
   */
  forfeit() {
    this.sendWs({ t: 'lobby' });
    this.toLobby();
    this.set({ notice: DROPPED_NOTICE });
  }

  // ── Connection ──────────────────────────────────────────────────────
  private open(role: 'host' | 'guest', code: string, me: PeerInfo, cfg: MatchCfg) {
    this.teardown();
    this.closedByUs = false;
    this.retry = 0;
    this.set({ ...this.fresh(), status: 'connecting', role, code, me: { ...me, ready: false }, cfg });
    this.connect();
    this.pingTimer = window.setInterval(() => this.sendFast({ t: 'ping', ts: performance.now() }), 1000);
  }

  private connect() {
    const { role, code } = this.state;
    const url = `${NET_URL.replace(/^http/, 'ws')}/room/${code}?role=${role}&id=${clientId()}&v=${encodeURIComponent(NET_VERSION)}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(e.data as string) as Msg);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onopen = () => {
      this.retry = 0;
      this.droppedAt = 0;
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.closedByUs || this.state.status === 'error') return;
      // Retry with backoff; give up after two minutes.
      if (!this.droppedAt) this.droppedAt = Date.now();
      if (Date.now() - this.droppedAt > GIVE_UP_MS || (this.state.status === 'connecting' && this.retry >= 2)) {
        this.fail('network');
        return;
      }
      this.set({ reconnecting: true });
      this.retryTimer = window.setTimeout(() => this.connect(), Math.min(8000, 1000 * 2 ** this.retry++));
    };
  }

  private fail(code: string) {
    this.closedByUs = true;
    this.resumed = false;
    // A lost connection can be resumed later; a closed, full or expired room can't.
    if (code !== 'network') clearChallenge();
    this.teardown();
    this.set({ status: 'error', error: ERRORS[code] ?? code, reconnecting: false });
  }

  private teardown() {
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.pauseTimer);
    window.clearTimeout(this.retryTimer);
    this.closeRtc();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private sendWs(m: Msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Game traffic and pings: the direct channel when open, else the relay. */
  private sendFast(m: Msg) {
    if (this.dc?.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(m));
        return;
      } catch {
        /* fall back to the relay */
      }
    }
    this.sendWs(m);
  }

  private onMsg(m: Msg) {
    const s = this.state;
    switch (m.t) {
      case 'hello':
        this.set({ status: s.status === 'connecting' ? 'lobby' : s.status, reconnecting: false });
        this.sendWs({ t: 'info', p: this.state.me });
        if (s.role === 'host') this.sendWs({ t: 'cfg', c: s.cfg });
        if (this.resumed) {
          // Rejoining: any game the other player is still showing can't be finished.
          this.resumed = false;
          this.sendWs({ t: 'lobby' });
          this.sendSeries();
        }
        if (m.peer) this.peerArrived();
        break;
      case 'peer':
        if (m.present) this.peerArrived();
        else {
          this.closeRtc();
          this.set({ peerPresent: false, peerGoneAt: Date.now(), ping: null, ...(s.status === 'lobby' || s.status === 'countdown' ? { status: 'lobby', countdownEnd: null, me: { ...s.me, ready: false } } : {}) });
        }
        break;
      case 'error':
        this.fail(m.code);
        break;
      case 'info': {
        // Character data is checked before any match starts. An unknown fighter
        // (the other player is on a different build) blocks Ready and the start;
        // it is never swapped for another fighter, which would desync the match.
        const known = isCharacterId(m.p?.fighter);
        const rid = typeof m.p?.rid === 'string' && RID.test(m.p.rid) ? m.p.rid : null;
        this.set({ peer: m.p, peerFighterUnknown: !known, ...(rid ? { rival: { rid, nick: String(m.p.nick ?? '').slice(0, 16) } } : {}) });
        if (known === !!s.me.incompatible) {
          const me: PeerInfo = { ...s.me, incompatible: known ? undefined : true, ready: known ? s.me.ready : false };
          this.set({ me });
          this.sendWs({ t: 'info', p: me });
        }
        this.maybeStart();
        break;
      }
      case 'cfg':
        if (s.role === 'guest') this.set({ cfg: m.c });
        break;
      case 'series':
        this.onSeries(m.s);
        break;
      case 'restart':
        this.set({ restart: { ...s.restart, peer: m.on } });
        this.maybeRestart();
        break;
      case 'swap':
        if (s.role === 'host' && s.status === 'lobby') this.applySwap();
        break;
      case 'corner':
        if (s.role === 'guest' && (m.hostCorner === 0 || m.hostCorner === 1)) this.set({ hostCorner: m.hostCorner, me: { ...s.me, ready: false } });
        break;
      case 'start':
        if (s.role === 'guest' && this.compatible()) this.begin(m.hostCorner, m.c, m.id);
        break;
      case 'rtc':
        void this.onRtc(m);
        break;
      case 'g':
        // Only the current match's traffic: on a rematch the previous match's
        // last messages (still in flight, or from a peer that has not switched
        // yet) would otherwise reach the new rollback and stall it.
        if (m.id === s.matchId) this.link.onMessage?.(m.m);
        break;
      case 'ping':
        this.sendFast({ t: 'pong', ts: m.ts });
        break;
      case 'pong':
        this.set({ ping: Math.round(performance.now() - m.ts) });
        break;
      case 'pause':
        if (s.status !== 'playing') break;
        if (m.on && !s.pause) this.setPaused('peer');
        else if (!m.on && s.pause) this.setResumed();
        break;
      case 'rematch':
        this.set({ rematch: { ...s.rematch, peer: m.on } });
        this.maybeRematch();
        break;
      case 'lobby':
        if (s.status === 'playing' || s.status === 'countdown') this.toLobby();
        break;
      case 'bye':
        if (s.role === 'guest') this.fail('host-left');
        else {
          this.closeRtc();
          this.set({ peer: null, peerPresent: false, peerGoneAt: null, peerFighterUnknown: false, status: s.status === 'playing' ? s.status : 'lobby', me: { ...s.me, ready: false, incompatible: undefined } });
        }
        break;
    }
  }

  private peerArrived() {
    this.set({ peerPresent: true, peerGoneAt: null });
    this.sendWs({ t: 'info', p: this.state.me });
    if (this.state.role === 'host') {
      // A guest who arrives after the host chose the rules and arena sees them now, not the defaults.
      this.sendWs({ t: 'cfg', c: this.state.cfg });
      this.sendWs({ t: 'corner', hostCorner: this.state.hostCorner });
    }
    // Both copies of the series meet on every (re)connection and merge by match id.
    this.sendSeries();
    if (this.state.role === 'host') {
      void this.startRtc();
    }
  }

  private toLobby() {
    const me = { ...this.state.me, ready: false };
    window.clearTimeout(this.pauseTimer);
    this.set({ status: 'lobby', countdownEnd: null, rematch: { me: false, peer: false }, restart: { me: false, peer: false }, me, pause: null, resumeAt: null });
    this.sendWs({ t: 'info', p: me });
  }

  /** Both clients can build both fighters. */
  compatible() {
    const s = this.state;
    return !s.peerFighterUnknown && !s.me.incompatible && !s.peer?.incompatible && isCharacterId(s.me.fighter) && (!s.peer || isCharacterId(s.peer.fighter));
  }

  /** Host: start when both players are ready. */
  private maybeStart() {
    const s = this.state;
    if (s.role !== 'host' || s.status !== 'lobby' || !s.peerPresent || !s.me.ready || !s.peer?.ready || !this.compatible()) return;
    const id = s.matchId + 1;
    this.sendWs({ t: 'start', hostCorner: s.hostCorner, c: s.cfg, id });
    this.begin(s.hostCorner, s.cfg, id);
  }

  private maybeRematch() {
    const s = this.state;
    if (s.role !== 'host' || !s.rematch.me || !s.rematch.peer || !this.compatible() || (s.series && isDone(s.series))) return;
    const hostCorner = (1 - s.hostCorner) as 0 | 1;
    const id = s.matchId + 1;
    this.sendWs({ t: 'start', hostCorner, c: s.cfg, id });
    this.begin(hostCorner, s.cfg, id);
  }

  /** Start a match after the countdown. The host numbers matches, so both sides agree on the id. */
  private begin(hostCorner: 0 | 1, cfg: MatchCfg, id: number) {
    window.clearTimeout(this.pauseTimer);
    this.set({ status: 'countdown', hostCorner, cfg, countdownEnd: Date.now() + COUNTDOWN_MS, rematch: { me: false, peer: false }, restart: { me: false, peer: false }, pause: null, resumeAt: null, notice: null });
    window.setTimeout(() => {
      if (this.state.status === 'countdown') this.set({ status: 'playing', countdownEnd: null, matchId: id });
    }, COUNTDOWN_MS);
  }

  // ── WebRTC (direct link) ────────────────────────────────────────────
  private newPc() {
    this.closeRtc();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;
    pc.onicecandidate = (e) => e.candidate && this.sendWs({ t: 'rtc', cand: e.candidate.toJSON() });
    pc.ondatachannel = (e) => this.useDc(e.channel);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.set({ direct: false });
    };
    return pc;
  }

  private useDc(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => this.set({ direct: true });
    dc.onclose = () => this.set({ direct: false });
    dc.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(e.data as string) as Msg);
      } catch {
        /* ignore */
      }
    };
  }

  /** `?relay=1` skips the direct link (testing the fallback). */
  private noRtc() {
    return typeof RTCPeerConnection === 'undefined' || new URLSearchParams(location.search).get('relay') === '1';
  }

  private async startRtc() {
    if (this.noRtc()) return;
    try {
      const pc = this.newPc();
      this.useDc(pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription(await pc.createOffer());
      this.sendWs({ t: 'rtc', sdp: pc.localDescription!.toJSON() });
    } catch {
      /* the relay still works */
    }
  }

  private async onRtc(m: { sdp?: RTCSessionDescriptionInit; cand?: RTCIceCandidateInit }) {
    if (this.noRtc()) return;
    try {
      if (m.sdp?.type === 'offer') {
        const pc = this.newPc();
        await pc.setRemoteDescription(m.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        this.sendWs({ t: 'rtc', sdp: pc.localDescription!.toJSON() });
      } else if (m.sdp?.type === 'answer') await this.pc?.setRemoteDescription(m.sdp);
      else if (m.cand) await this.pc?.addIceCandidate(m.cand);
    } catch {
      /* the relay still works */
    }
  }

  private closeRtc() {
    if (this.dc) this.dc.onclose = this.dc.onmessage = null;
    this.dc?.close();
    this.pc?.close();
    this.dc = null;
    this.pc = null;
    if (this.state?.direct) this.set({ direct: false });
  }
}

export const net = new NetClient();
