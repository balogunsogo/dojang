import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addResult, type GameResult, isDone, MAX_GAMES, mergeSeries, newSeries, sanitizeSeries, score, seriesWinner } from '../src/game/challenge/series';
import { emptyRivalries, mergeRivalries, recordFromSeries, rivals, sanitizeRivalries, upsert } from '../src/game/challenge/rivalry';
import { cardModel } from '../src/ui/resultCard';
import { MemKV } from './helpers/memkv';
import { MockCloud } from './helpers/mockCloud';

const clock = () => new Date('2026-12-24T12:00:00Z');
const g = (n: number, winner: 'h' | 'g' | null, over: Partial<GameResult> = {}): GameResult => ({ n, winner, hostCorner: (n % 2) as 0 | 1, rounds: winner === 'h' ? [2, 1] : winner === 'g' ? [1, 2] : [1, 1], points: [0, 0], fighters: ['jae', 'hana'], ...over });

describe('Phase 17B series rules', () => {
  it('best of five ends at three wins; best of three at two; a single match at one', () => {
    let s = newSeries('bo5', 'series-abc');
    for (const [n, w] of [[1, 'h'], [2, 'g'], [3, 'h'], [4, 'g']] as const) s = addResult(s, g(n, w));
    expect(isDone(s)).toBe(false);
    expect(score(s)).toEqual({ h: 2, g: 2 });
    s = addResult(s, g(5, 'g'));
    expect(seriesWinner(s)).toBe('g');
    let t = newSeries('bo3', 'series-def');
    t = addResult(addResult(t, g(1, 'h')), g(2, 'h'));
    expect(seriesWinner(t)).toBe('h');
    expect(seriesWinner(addResult(newSeries('single', 'series-ghi'), g(1, 'g')))).toBe('g');
  });

  it('counts each match id once, and nothing after the series is decided', () => {
    let s = newSeries('bo3', 'series-dup');
    s = addResult(s, g(1, 'h'));
    const again = addResult(s, g(1, 'g')); // the same match reported again (rollback re-report, second peer, reconnect)
    expect(again).toBe(s);
    s = addResult(s, g(2, 'h'));
    expect(seriesWinner(s)).toBe('h');
    expect(addResult(s, g(3, 'g'))).toBe(s);
    expect(s.games.map((x) => x.n)).toEqual([1, 2]);
  });

  it('a drawn game does not count; a level series at the game limit is drawn', () => {
    let s = newSeries('bo5', 'series-draw');
    s = addResult(s, g(1, null));
    expect(score(s)).toEqual({ h: 0, g: 0 });
    expect(isDone(s)).toBe(false);
    for (let n = 2; n <= MAX_GAMES; n++) s = addResult(s, g(n, null));
    expect(seriesWinner(s)).toBe('draw');
  });

  it('merges two copies of a series by match id; different series never mix', () => {
    const host = addResult(addResult(newSeries('bo5', 'series-mrg'), g(1, 'h')), g(3, 'g'));
    const guest = addResult(addResult(newSeries('bo5', 'series-mrg'), g(1, 'g')), g(2, 'g'));
    const m = mergeSeries(host, guest);
    expect(m.games.map((x) => [x.n, x.winner])).toEqual([
      [1, 'h'], // the host's copy wins a disagreement
      [2, 'g'],
      [3, 'g'],
    ]);
    expect(mergeSeries(host, { ...guest, uid: 'series-other' })).toBe(host);
  });

  it('rejects malformed series from the network or storage', () => {
    expect(sanitizeSeries(null)).toBeNull();
    expect(sanitizeSeries({ uid: 'x', format: 'bo5', games: [] })).toBeNull();
    expect(sanitizeSeries({ uid: 'series-ok1', format: 'bo7', games: [] })).toBeNull();
    expect(sanitizeSeries({ uid: 'series-ok1', format: 'bo5', games: [{ ...g(1, 'h'), fighters: ['<img>', 'hana'] }] })).toBeNull();
    const ok = sanitizeSeries({ uid: 'series-ok1', format: 'bo5', games: [g(2, 'g'), g(1, 'h'), g(1, 'g')], startedAt: 5, extra: 'dropped' });
    expect(ok?.games.map((x) => x.n)).toEqual([1, 2]);
    expect(Object.keys(ok!)).toEqual(['uid', 'format', 'games', 'startedAt']);
  });
});

/* ── Two NetClients over a fake room server (the Worker's pairing and relay rules) ── */
type Sock = { role: string; code: string; id: string; v: string; ws: FakeWS };
class FakeServer {
  rooms = new Map<string, { hostId: string; guestId: string | null; v: string; host?: FakeWS; guest?: FakeWS }>();
  queue: (() => void)[] = [];
  flush() {
    for (let i = 0; i < 2000 && this.queue.length; i++) this.queue.shift()!();
  }
  connect(s: Sock) {
    this.queue.push(() => {
      const ws = s.ws;
      ws.readyState = 1;
      ws.onopen?.();
      let room = this.rooms.get(s.code);
      const err = (code: string) => ws.deliver({ t: 'error', code });
      if (s.role === 'host') {
        if (room && room.hostId !== s.id) return err('taken');
        if (!room) this.rooms.set(s.code, (room = { hostId: s.id, guestId: null, v: s.v }));
      } else {
        if (!room) return err('not-found');
        if (room.v !== s.v) return err('version');
        if (room.guestId && room.guestId !== s.id) return err('full');
        room.guestId = s.id;
      }
      const role = s.role as 'host' | 'guest';
      const other = role === 'host' ? 'guest' : 'host';
      room[role] = ws;
      ws.server = { room, role };
      ws.deliver({ t: 'hello', role, peer: !!room[other] });
      room[other]?.deliver({ t: 'peer', present: true });
    });
  }
  relay(ws: FakeWS, data: string) {
    const r = ws.server;
    if (!r) return;
    const other = r.role === 'host' ? r.room.guest : r.room.host;
    this.queue.push(() => other?.readyState === 1 && other.onmessage?.({ data }));
  }
  drop(ws: FakeWS) {
    const r = ws.server;
    ws.readyState = 3;
    if (!r || r.room[r.role] !== ws) return;
    r.room[r.role] = undefined;
    const other = r.role === 'host' ? r.room.guest : r.room.host;
    other?.deliver({ t: 'peer', present: false });
  }
}
const server = new FakeServer();
class FakeWS {
  static OPEN = 1;
  readyState = 0;
  onmessage: ((e: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  server: { room: NonNullable<ReturnType<FakeServer['rooms']['get']>>; role: 'host' | 'guest' } | null = null;
  constructor(url: string) {
    const u = new URL(url);
    server.connect({ role: u.searchParams.get('role')!, code: u.pathname.split('/').pop()!, id: u.searchParams.get('id')!, v: u.searchParams.get('v')!, ws: this });
  }
  deliver(m: object) {
    server.queue.push(() => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify(m) }));
  }
  send(d: string) {
    if (this.readyState === 1) server.relay(this, d);
  }
  close() {
    server.drop(this);
  }
}

describe('Phase 17B challenge flow over the room protocol', () => {
  let NetMod: typeof import('../src/game/netplay/NetClient');
  const kv = new MemKV();
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('WebSocket', FakeWS);
    vi.stubGlobal('localStorage', kv);
    vi.stubGlobal('location', new URL('http://localhost/'));
    vi.stubEnv('VITE_NET_URL', 'http://net.test');
    vi.resetModules();
    NetMod = await import('../src/game/netplay/NetClient');
    server.rooms.clear();
    server.queue = [];
    kv.m.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const me = (nick: string, rid: string) => ({ nick, fighter: 'jae' as const, belt: 'white' as const, ready: false, input: 'keyboard' as const, rid });
  function pair(format: 'bo5' | 'bo3' = 'bo5') {
    const host = new NetMod.NetClient();
    const guest = new NetMod.NetClient();
    host.host(me('Hosty', 'rid-host-0001'), { mode: 'arcade', round: 90, series: format });
    server.flush();
    guest.join(host.state.code!, me('Guesty', 'rid-guest-0001'));
    server.flush();
    return { host, guest };
  }
  const play = (host: InstanceType<typeof NetMod.NetClient>, guest: InstanceType<typeof NetMod.NetClient>) => {
    vi.advanceTimersByTime(3100);
    server.flush();
    expect(host.state.status).toBe('playing');
    expect(guest.state.matchId).toBe(host.state.matchId);
  };
  /** Both peers report the same confirmed result, as GameSession does on each side. */
  const finish = (host: InstanceType<typeof NetMod.NetClient>, guest: InstanceType<typeof NetMod.NetClient>, winner: 'h' | 'g') => {
    const r = g(host.state.matchId, winner);
    host.recordResult(r);
    guest.recordResult(r);
    host.recordResult(r); // a duplicate report changes nothing
    server.flush();
  };

  it('plays a full best-of-five to three wins; both peers agree on every game; corners swap', () => {
    const { host, guest } = pair();
    expect(NetMod.NET_VERSION.startsWith('p3.')).toBe(true);
    expect(guest.state.series?.uid).toBe(host.state.series?.uid);
    expect(guest.state.series?.format).toBe('bo5');
    expect(host.state.rival).toEqual({ rid: 'rid-guest-0001', nick: 'Guesty' });
    host.updateMe({ ready: true });
    guest.updateMe({ ready: true });
    server.flush();
    play(host, guest);
    const corners: number[] = [host.state.hostCorner];
    finish(host, guest, 'h');
    for (const w of ['g', 'h', 'g'] as const) {
      host.requestRematch();
      guest.requestRematch();
      server.flush();
      play(host, guest);
      corners.push(host.state.hostCorner);
      finish(host, guest, w);
    }
    expect(score(host.state.series!)).toEqual({ h: 2, g: 2 });
    host.requestRematch();
    guest.requestRematch();
    server.flush();
    play(host, guest);
    corners.push(host.state.hostCorner);
    finish(host, guest, 'h');
    expect(seriesWinner(host.state.series!)).toBe('h');
    expect(guest.state.series).toEqual(host.state.series);
    expect(corners).toEqual([0, 1, 0, 1, 0]);
    // Series over: "next game" is refused; a rematch is a new series both must agree to.
    host.requestRematch();
    guest.requestRematch();
    server.flush();
    expect(host.state.status).toBe('playing');
    const old = host.state.series!.uid;
    host.requestRestart();
    server.flush();
    expect(host.state.series!.uid).toBe(old);
    guest.requestRestart();
    server.flush();
    expect(host.state.series!.uid).not.toBe(old);
    expect(guest.state.series!.uid).toBe(host.state.series!.uid);
    expect(host.state.series!.games).toEqual([]);
    expect(host.state.status).toBe('countdown');
  });

  it('a result for another match, or before the match starts, is never counted', () => {
    const { host, guest } = pair('bo3');
    host.recordResult(g(0, 'h')); // in the lobby
    host.updateMe({ ready: true });
    guest.updateMe({ ready: true });
    server.flush();
    play(host, guest);
    host.recordResult(g(host.state.matchId + 1, 'h')); // not this match
    server.flush();
    expect(host.state.series!.games).toEqual([]);
    expect(guest.state.series!.games).toEqual([]);
  });

  it('a friend who drops out mid-game: the game is not counted, the series and room are kept, and a rejoin merges both copies', () => {
    const { host, guest } = pair();
    host.updateMe({ ready: true });
    guest.updateMe({ ready: true });
    server.flush();
    play(host, guest);
    finish(host, guest, 'g');
    host.requestRematch();
    guest.requestRematch();
    server.flush();
    play(host, guest);
    const savedByGuest = { code: guest.state.code!, role: 'guest' as const, cfg: guest.state.cfg, series: guest.state.series!, matchId: guest.state.matchId, hostCorner: guest.state.hostCorner, peerNick: 'Hosty', peerRid: 'rid-host-0001', savedAt: Date.now() };
    // The guest's tab closes mid-game.
    (guest as unknown as { ws: FakeWS }).ws.close();
    server.flush();
    expect(host.state.peerPresent).toBe(false);
    host.forfeit(); // after the 15 s wait
    server.flush();
    expect(host.state.status).toBe('lobby');
    expect(host.state.notice).toBe(NetMod.DROPPED_NOTICE);
    expect(score(host.state.series!)).toEqual({ h: 0, g: 1 });
    // They come back with the same link and carry on.
    const back = new NetMod.NetClient();
    back.resume(savedByGuest, me('Guesty', 'rid-guest-0001'));
    server.flush();
    expect(back.state.status).toBe('lobby');
    expect(back.state.series).toEqual(host.state.series);
    host.updateMe({ ready: true });
    back.updateMe({ ready: true });
    server.flush();
    play(host, back);
    expect(back.state.matchId).toBeGreaterThan(savedByGuest.matchId);
  });

  it('a host who reloads reopens the same room and keeps the series and match numbering', () => {
    const { host, guest } = pair('bo3');
    host.updateMe({ ready: true });
    guest.updateMe({ ready: true });
    server.flush();
    play(host, guest);
    finish(host, guest, 'h');
    host.backToLobby();
    server.flush();
    const saved = NetMod.loadChallenge();
    expect(saved?.role).toBe('host');
    expect(saved?.series.games.length).toBe(1);
    expect(saved?.peerRid).toBe('rid-guest-0001');
    (host as unknown as { ws: FakeWS }).ws.close();
    server.flush();
    const again = new NetMod.NetClient();
    again.resume(saved!, me('Hosty', 'rid-host-0001'));
    server.flush();
    expect(again.state.role).toBe('host');
    expect(again.state.peerPresent).toBe(true);
    expect(again.state.series!.games.length).toBe(1);
    again.updateMe({ ready: true });
    guest.updateMe({ ready: false });
    guest.updateMe({ ready: true });
    server.flush();
    play(again, guest);
    expect(again.state.matchId).toBe(saved!.matchId + 1);
  });

  it('swap corners in the lobby (either player) and a guarded format choice', () => {
    const { host, guest } = pair();
    guest.swapCorners();
    server.flush();
    expect(host.state.hostCorner).toBe(1);
    expect(guest.state.hostCorner).toBe(1);
    host.setCfg({ series: 'bo3' });
    server.flush();
    expect(guest.state.series?.format).toBe('bo3');
    expect(guest.state.series?.uid).toBe(host.state.series?.uid);
  });

  it('expired or closed rooms end the saved challenge with a clear message', () => {
    const c = new NetMod.NetClient();
    const saved = { code: 'ZZZZZZ', role: 'guest' as const, cfg: { mode: 'arcade' as const, round: 90 as const }, series: addResult(newSeries('bo5', 'series-gone'), g(1, 'h')), matchId: 1, hostCorner: 0 as const, peerNick: 'Hosty', savedAt: Date.now() };
    localStorage.setItem('dojang.challenge.v1', JSON.stringify(saved));
    expect(NetMod.loadChallenge()?.code).toBe('ZZZZZZ');
    c.resume(saved, me('Guesty', 'rid-guest-0001'));
    server.flush();
    expect(c.state.status).toBe('error');
    expect(c.state.error).toMatch(/doesn’t exist/);
    expect(NetMod.loadChallenge()).toBeNull();
    // Saved challenges older than the resume window are dropped.
    localStorage.setItem('dojang.challenge.v1', JSON.stringify({ ...saved, savedAt: Date.now() - NetMod.RESUME_MS - 1 }));
    expect(NetMod.loadChallenge()).toBeNull();
  });
});

describe('Phase 17B rivalry history', () => {
  const bo5 = [g(1, 'h'), g(2, 'g'), g(3, 'h'), g(4, 'h')].reduce(addResult, newSeries('bo5', 'series-riv1', 1000));
  it('records a series from each side and summarizes head-to-head per friend', () => {
    const asHost = recordFromSeries(bo5, 'h', { rid: 'rid-guest-0001', nick: 'Guesty' }, 'Hosty', 5000);
    const asGuest = recordFromSeries(bo5, 'g', { rid: 'rid-host-0001', nick: 'Hosty' }, 'Guesty', 5000);
    expect(asHost.result).toBe('won');
    expect(asGuest.result).toBe('lost');
    expect(asGuest.games[0]).toEqual({ won: false, me: [1, 0], them: [2, 0], fighters: ['hana', 'jae'] });
    let r = upsert(emptyRivalries('rid-host-0001'), asHost);
    r = upsert(r, asHost); // recorded twice: stored once
    const unfinished = recordFromSeries(addResult(newSeries('bo3', 'series-riv2'), g(1, 'g')), 'h', { rid: 'rid-guest-0001', nick: 'G2' }, 'Hosty', 6000);
    expect(unfinished.result).toBe('abandoned');
    r = upsert(r, unfinished);
    const [x] = rivals(r);
    expect(r.series.length).toBe(2);
    expect(x).toMatchObject({ nick: 'G2', seriesWon: 1, seriesLost: 0, abandoned: 1, gamesWon: 3, gamesLost: 2 });
  });

  it('a finished result replaces an abandoned one for the same series; merges keep both devices\' records', () => {
    const part = recordFromSeries([g(1, 'h')].reduce(addResult, newSeries('bo5', 'series-riv1')), 'h', { rid: 'rid-guest-0001', nick: 'G' }, 'H', 10);
    const full = recordFromSeries(bo5, 'h', { rid: 'rid-guest-0001', nick: 'G' }, 'H', 5);
    expect(upsert(upsert(emptyRivalries('rid-a-000001'), part), full).series[0].result).toBe('won');
    expect(upsert(upsert(emptyRivalries('rid-a-000001'), full), part).series[0].result).toBe('won');
    const other = recordFromSeries(newSeries('bo3', 'series-riv3'), 'g', { rid: 'rid-x-000001', nick: 'X' }, 'H', 20);
    const a = upsert(emptyRivalries('rid-a-000001'), full);
    const b = upsert(emptyRivalries('rid-b-000001'), { ...other, games: [] });
    const m = mergeRivalries(a, b);
    expect(m.rid).toBe('rid-b-000001'); // the account's id is kept
    expect(m.series.map((s) => s.uid).sort()).toEqual(['series-riv1', 'series-riv3']);
  });

  it('drops malformed stored records and nicknames with control characters', () => {
    const r = sanitizeRivalries({ rid: 'rid-a-000001', series: [{ uid: 'bad' }, { ...recordFromSeries(bo5, 'h', { rid: 'rid-g-000001', nick: 'Gu\u202eesty\n' }, 'H', 1) }] }, 'rid-fallback1');
    expect(r.series.length).toBe(1);
    expect(r.series[0].rival.nick).toBe('Guesty');
    expect(sanitizeRivalries('junk', 'rid-fallback1')).toEqual(emptyRivalries('rid-fallback1'));
  });
});

describe('Phase 17B result cards', () => {
  it('show names, fighters and scores only: no room code, link, ids or account data', () => {
    const s = [g(1, 'h', { points: [12, 8] }), g(2, 'h')].reduce(addResult, newSeries('bo3', 'series-card'));
    const rec = recordFromSeries(s, 'h', { rid: 'rid-secret-0001', nick: 'Guesty' }, 'Hosty', Date.parse('2026-12-24T10:00:00Z'));
    const m = cardModel(rec);
    expect(m).toMatchObject({ headline: 'Series won', format: 'Best of 3', score: [2, 0], date: '2026-12-24', me: { nick: 'Hosty', fighter: 'Kim Jae-won' } });
    expect(m.games[0].detail).toBe('Won · rounds 2–1 · points 12–8');
    const text = JSON.stringify(m);
    for (const secret of ['rid-secret-0001', 'series-card', 'room', 'http', '@']) expect(text).not.toContain(secret);
  });

  it('sharing never attaches the invite link', () => {
    const src = readFileSync('src/ui/resultCard.ts', 'utf8');
    expect(src).not.toMatch(/inviteLink|location\.|url:/);
  });
});

describe('Phase 17B rivalry sync (signed-in players)', () => {
  let stops: (() => void)[] = [];
  afterEach(() => {
    for (const s of stops) s();
    stops = [];
  });
  async function device(kv: MemKV, cloud: MockCloud) {
    vi.resetModules();
    const prof = await import('../src/game/profile/profile');
    const p = new prof.Profile(kv, clock);
    prof.setProfileForTests(p);
    const flow = await import('../src/store/accountFlow');
    const sync = await import('../src/game/profile/sync');
    flow.setCloud(cloud);
    stops.push(() => sync.stopSync());
    return { p, flow, sync };
  }
  type Dev = Awaited<ReturnType<typeof device>>;
  const signIn = async (d: Dev, cloud: MockCloud, email: string) => {
    d.flow.useFlow.getState().set({ email, codeSentAt: Date.now() });
    await d.flow.verifyCode(cloud.code);
    await d.sync.syncNow();
  };
  const rec = (uid: string, at: number) => recordFromSeries([g(1, 'h'), g(2, 'h')].reduce(addResult, newSeries('bo3', uid)), 'h', { rid: 'rid-friend-001', nick: 'Friend' }, 'Me', at);

  it("a guest's history joins the account; two devices' series merge without loss; progress is untouched", async () => {
    const cloud = new MockCloud();
    const a = await device(new MemKV(), cloud);
    a.p.recordSeries(rec('series-dev-a1', 1));
    expect(a.p.sync.rivalsDirty ?? false).toBe(false); // guests keep it locally
    await signIn(a, cloud, 'rival@example.com');
    const uid = cloud.users.get('rival@example.com')!;
    expect(cloud.rivals.get(uid)?.version).toBe(1);
    const events = cloud.rows.length;

    const b = await device(new MemKV(), cloud);
    await signIn(b, cloud, 'rival@example.com');
    expect(b.p.rivals.series.map((s) => s.uid)).toEqual(['series-dev-a1']);
    expect(b.p.rivals.rid).toBe(a.p.rivals.rid);

    // Both devices record a series before syncing.
    b.p.recordSeries(rec('series-dev-b1', 3));
    a.p.recordSeries(rec('series-dev-a2', 2));
    await b.sync.syncNow();
    await a.sync.syncNow();
    await b.sync.syncNow();
    const ids = (d: Dev) => d.p.rivals.series.map((s) => s.uid).sort();
    expect(ids(a)).toEqual(['series-dev-a1', 'series-dev-a2', 'series-dev-b1']);
    expect(ids(b)).toEqual(ids(a));
    expect(cloud.rows.length).toBe(events);
  });

  it('a failed write keeps the records queued', async () => {
    const cloud = new MockCloud();
    const a = await device(new MemKV(), cloud);
    await signIn(a, cloud, 'rival2@example.com');
    a.p.recordSeries(rec('series-fail1', 1));
    cloud.fail = 'unavailable';
    cloud.failTimes = 50;
    await a.sync.syncNow();
    expect(a.p.sync.rivalsDirty).toBe(true);
    cloud.fail = null;
    cloud.failTimes = 0;
    await a.sync.syncNow();
    expect(a.p.sync.rivalsDirty).toBe(false);
  });
});

describe('Phase 17B keeps the simulation apart', () => {
  it('combat, rules, AI, input, rollback and progression never import the challenge code', () => {
    for (const dir of ['combat', 'rules', 'ai', 'input', 'training', 'tournament', 'progress', 'anim']) {
      for (const f of require('node:fs').readdirSync(`src/game/${dir}`, { recursive: true }) as string[]) {
        if (!/\.ts$/.test(f)) continue;
        expect(readFileSync(`src/game/${dir}/${f}`, 'utf8')).not.toMatch(/challenge\//);
      }
    }
    for (const f of ['Rollback.ts', 'snapshot.ts', 'inputCodec.ts']) expect(readFileSync(`src/game/netplay/${f}`, 'utf8')).not.toMatch(/challenge\//);
  });
});
