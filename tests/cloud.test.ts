import { afterEach, describe, expect, it, vi } from 'vitest';
import { decide, type AccountSide, type DeviceSide, plan } from '../src/game/profile/connect';
import { baselineFromV1, fold } from '../src/game/profile/fold';
import { saveStatus, type SyncFacts } from '../src/game/profile/status';
import type { ProgressEvent } from '../src/game/profile/types';
import { defaultProgress, PROGRESS_KEY } from '../src/game/progress/progress';
import { createOpen, emptySave, TOURNAMENT_KEY } from '../src/game/tournament/tournament';
import { MemKV } from './helpers/memkv';
import { MockCloud } from './helpers/mockCloud';

let t = Date.parse('2026-12-06T10:00:00Z');
const clock = () => new Date((t += 1000));

function v1kv(played: number, won: number, belt: 'white' | 'yellow' | 'green' = 'yellow') {
  const kv = new MemKV();
  kv.setItem(PROGRESS_KEY, JSON.stringify({ ...defaultProgress(), fighter: 'hana', belt, completed: ['body10'], matches: { played, won, wins: { easy: won, normal: 0, hard: 0 }, friendWins: 0 } }));
  kv.setItem(TOURNAMENT_KEY, JSON.stringify(emptySave()));
  return kv;
}

/** One device: fresh modules on its own storage, sharing the mock cloud. */
async function device(kv: MemKV, cloud: MockCloud) {
  vi.resetModules();
  const prof = await import('../src/game/profile/profile');
  const p = new prof.Profile(kv, clock);
  prof.setProfileForTests(p);
  const flow = await import('../src/store/accountFlow');
  const acct = await import('../src/store/useAccount');
  const game = await import('../src/store/useGameStore');
  const sync = await import('../src/game/profile/sync');
  flow.setCloud(cloud);
  return { p, flow, acct, game, sync, kv };
}
type Device = Awaited<ReturnType<typeof device>>;

async function signIn(d: Device, cloud: MockCloud, email: string) {
  d.flow.useFlow.getState().set({ email, codeSentAt: Date.now() });
  await d.flow.verifyCode(cloud.code);
  await d.sync.syncNow();
}

let open: Device[] = [];
afterEach(() => {
  for (const d of open) d.sync.stopSync();
  open = [];
});

// ---- The decision table (handoff §6.4), pure ----

const dev = (o: Partial<DeviceSide> = {}): DeviceSide => ({ events: [], baselines: [], active: null, view: fold([], []), installId: 'install-a', ...o });
const acc = (o: Partial<AccountSide> = {}): AccountSide => ({ events: [], baselines: [], open: { active: null, version: 0 }, ...o });
const legacyDevice = (played: number) => {
  const b = baselineFromV1({ ...defaultProgress(), matches: { played, won: 1, wins: { easy: 1, normal: 0, hard: 0 }, friendWins: 0 } }, emptySave(), 'install-a');
  return dev({ baselines: [b], view: fold([b], []) });
};
const someOpen = (n: number) => createOpen({ number: n, seed: n * 7, fighter: 'jae', difficulty: 'normal', roundSeconds: 90, now: new Date(`2026-12-0${n}T10:00:00Z`) });

describe('connect decision table', () => {
  it('row 1: nothing here, empty account → create (Connected)', () => {
    expect(decide(dev(), acc()).kind).toBe('create');
  });
  it('row 2: progress here, empty account → upload (Connected)', () => {
    expect(decide(legacyDevice(5), acc()).kind).toBe('upload');
  });
  it('row 3: nothing here, account has progress → download (Restored)', () => {
    const other = baselineFromV1({ ...defaultProgress(), matches: { played: 3, won: 1, wins: { easy: 1, normal: 0, hard: 0 }, friendWins: 0 } }, emptySave(), 'install-b');
    expect(decide(dev(), acc({ baselines: [other] })).kind).toBe('download');
  });
  it('row 4: both, no conflict → auto-merge (status line only)', () => {
    const e = { id: 'e1', kind: 'match.finished', payload: { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true }, at: '2026-12-01T00:00:00Z', deviceId: 'x', acked: true, receivedAt: '2026-12-01T00:00:01Z' } as never;
    const d = dev({ events: [{ ...(e as object), id: 'e2' } as ProgressEvent], view: fold([], [{ ...(e as object), id: 'e2' } as ProgressEvent]) });
    expect(decide(d, acc({ events: [e] }))).toEqual({ kind: 'auto', legacy: null, open: null });
  });
  it('row 5: both + two legacy baselines and two active Opens → ask exactly those questions', () => {
    const other = baselineFromV1({ ...defaultProgress(), matches: { played: 23, won: 15, wins: { easy: 15, normal: 0, hard: 0 }, friendWins: 0 } }, emptySave(), 'install-b');
    const d = { ...legacyDevice(9), active: someOpen(1) };
    const r = decide(d, acc({ baselines: [other], open: { active: someOpen(5), version: 3 } }));
    expect(r.kind).toBe('ask');
    expect(r.legacy).toMatchObject({ device: { played: 9 }, account: { played: 23 }, max: { played: 23 }, add: { played: 32 } });
    expect(r.open?.default).toBe('account');
    // Only the Open question when the counters come from the same install.
    const same = { ...other, installId: 'install-a' };
    expect(decide(d, acc({ baselines: [same], open: { active: someOpen(5), version: 3 } })).legacy).toBeNull();
  });
  it('keeping one Open finishes the other as abandoned, in history', () => {
    const d = { ...legacyDevice(1), active: someOpen(1) };
    const a = acc({ baselines: [], events: [{ id: 'x', kind: 'match.finished', payload: { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true }, at: '2026-12-01T00:00:00Z', deviceId: 'b', acked: true, receivedAt: '2026-12-01T00:00:01Z' }], open: { active: someOpen(5), version: 2 } });
    const dec = decide(d, a);
    const pl = plan(dec, { open: 'device' }, d, a);
    expect(pl.active?.number).toBe(1);
    expect(pl.openWrite).toEqual({ active: d.active, version: 2 });
    const fin = pl.eventsToUpload.find((e) => e.kind === 'open.finished');
    expect(fin?.payload).toMatchObject({ record: { number: 5, abandoned: true } });
  });
});

// ---- Full flows against the mock cloud ----

describe('connecting, syncing and signing out', () => {
  it('meaningful device + empty account: uploads baseline and events, then shows Connected only after the acknowledgement', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(9, 6), cloud);
    open.push(a);
    a.game.useGameStore.getState().recordMatchResult(true);
    await signIn(a, cloud, 'ama@example.com');
    const uid = cloud.users.get('ama@example.com')!;
    expect(a.p.owner.owner).toBe(`user:${uid}`);
    expect(cloud.baselines.size).toBe(1);
    expect(cloud.eventsOf(uid).map((e) => e.kind)).toContain('match.finished');
    expect(a.acct.useAccount.getState().statusLine?.text).toBe('Connected as ama@example.com. Your progress is now saved across devices.');
    expect(a.acct.useAccount.getState().status).toBe('synced');
    expect(a.p.progress().matches).toMatchObject({ played: 10, won: 7 });
    // The v1 keys are still there, untouched.
    expect(JSON.parse(a.kv.getItem(PROGRESS_KEY)!).matches.played).toBe(9);
  });

  it('re-sending the same events (retries, flaky networks) never changes a total', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(2, 1), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    const uid = cloud.users.get('ama@example.com')!;
    const before = cloud.eventsOf(uid).length;
    await cloud.pushEvents(uid, a.p.events);
    await cloud.pushEvents(uid, a.p.events);
    expect(cloud.eventsOf(uid).length).toBe(before);
    const totals = fold(await cloud.listBaselines(uid), await cloud.pullEvents(uid, null)).progress.matches;
    expect(totals).toEqual(a.p.view.progress.matches);
  });

  it('a near-empty second device restores the account (Restored)', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(23, 15), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    a.sync.stopSync();
    const b = await device(new MemKV(), cloud);
    open.push(b);
    await signIn(b, cloud, 'ama@example.com');
    expect(b.p.progress().matches.played).toBe(23);
    expect(b.p.progress().belt).toBe('yellow');
    expect(b.acct.useAccount.getState().statusLine?.text).toMatch(/^Progress restored from your account: Yellow belt, 23 matches, \d+ achievements\.$/);
  });

  it('two installs with old saves: asks about earlier totals; “Add them together” only on explicit choice', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(23, 15), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    a.sync.stopSync();
    const b = await device(v1kv(9, 6), cloud);
    open.push(b);
    await signIn(b, cloud, 'ama@example.com');
    expect(b.game.useGameStore.getState().menuPanel).toBe('merge');
    const pending = b.flow.useFlow.getState().pending!;
    expect(pending.decision.legacy).toMatchObject({ device: { played: 9, won: 6 }, account: { played: 23, won: 15 } });
    await b.flow.applyConnect(pending, { legacy: 'add' });
    await b.sync.syncNow();
    expect(b.p.progress().matches).toMatchObject({ played: 32, won: 21 });
    expect([...cloud.baselines.values()].map((x) => x.policy).sort()).toEqual(['add', 'adopt']);
    expect(b.acct.useAccount.getState().statusLine?.text).toMatch(/^Progress combined: Yellow belt/);
  });

  it('“Stay a guest” leaves both sides untouched', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(23, 15), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    a.sync.stopSync();
    const uid = cloud.users.get('ama@example.com')!;
    const serverBefore = JSON.stringify([cloud.eventsOf(uid), [...cloud.baselines.values()]]);
    const b = await device(v1kv(9, 6), cloud);
    open.push(b);
    const owner = b.p.owner.owner;
    const viewBefore = JSON.stringify(b.p.view);
    await signIn(b, cloud, 'ama@example.com');
    await b.flow.stayGuest();
    expect(b.p.owner.owner).toBe(owner);
    expect(JSON.stringify(b.p.view)).toBe(viewBefore);
    expect(JSON.stringify([cloud.eventsOf(uid), [...cloud.baselines.values()]])).toBe(serverBefore);
    expect(cloud.session).toBeNull();
  });

  it('the same legacy save can never be applied twice, or to a second account', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(9, 6), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    await a.flow.signOut({ removeLocal: false });
    // A later guest on this device has no baseline: connecting to another account uploads none.
    await signIn(a, cloud, 'other@example.com');
    const other = cloud.users.get('other@example.com')!;
    expect([...cloud.baselines.values()].filter((b) => b.userId === other)).toHaveLength(0);
    expect(a.p.progress().matches.played).toBe(0);
    await a.flow.signOut({ removeLocal: false });
    // Signing back in to the first account doesn't upload the baseline again.
    await signIn(a, cloud, 'ama@example.com');
    expect(cloud.baselines.size).toBe(1);
    expect(a.p.progress().matches.played).toBe(9);
  });

  it('accounts never mix; signing back in restores the first account, including changes queued offline', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(9, 6), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    // Offline: a match is recorded and queued.
    cloud.fail = 'offline';
    cloud.failTimes = 1000;
    a.game.useGameStore.getState().recordMatchResult(true);
    await a.sync.syncNow();
    expect(a.acct.useAccount.getState().status).toBe('waiting');
    cloud.failTimes = 0;
    await a.flow.signOut({ removeLocal: false });
    expect(a.p.owner.owner).toMatch(/^guest:/);
    expect(a.p.progress().matches.played).toBe(0);
    await signIn(a, cloud, 'b@example.com');
    expect(a.p.progress().matches.played).toBe(0);
    await a.flow.signOut({ removeLocal: false });
    await signIn(a, cloud, 'ama@example.com');
    expect(a.p.progress().matches.played).toBe(10);
    const uid = cloud.users.get('ama@example.com')!;
    expect(cloud.eventsOf(uid).filter((e) => e.kind === 'match.finished')).toHaveLength(1);
  });

  it('“Also remove my progress from this device” is refused while changes can’t be pushed', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(1, 1), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    cloud.fail = 'offline';
    cloud.failTimes = 1000;
    a.game.useGameStore.getState().recordMatchResult(true);
    await expect(a.flow.signOut({ removeLocal: true })).rejects.toThrow();
    expect(a.p.owner.owner).toMatch(/^user:/);
    cloud.failTimes = 0;
    const uidKey = a.p.owner.owner;
    await a.flow.signOut({ removeLocal: true });
    expect(a.p.owner.owner).toMatch(/^guest:/);
    expect(a.kv.getItem(`dojang.events.${uidKey}.v1`)).toBeNull();
  });

  it('a connected reset is an event, so other devices reset too', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(9, 6), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    a.game.useGameStore.getState().resetProgress();
    await a.sync.syncNow();
    a.sync.stopSync();
    const b = await device(new MemKV(), cloud);
    open.push(b);
    await signIn(b, cloud, 'ama@example.com');
    expect(b.p.progress().matches.played).toBe(0);
    expect(b.p.progress().belt).toBe('white');
  });
});

describe('save status', () => {
  const f = (o: Partial<SyncFacts>): SyncFacts => ({ signedIn: true, online: true, queue: 0, inFlightSince: null, consecutiveFailures: 0, refused: false, expired: false, ackedLatest: false, ...o });
  it('never shows synced without a server acknowledgement', () => {
    expect(saveStatus(f({ ackedLatest: false }), 0)).toBe('waiting');
    expect(saveStatus(f({ ackedLatest: true, queue: 1 }), 0)).toBe('waiting');
    expect(saveStatus(f({ ackedLatest: true }), 0)).toBe('synced');
    expect(saveStatus(f({ ackedLatest: true, inFlightSince: 0 }), 500)).toBe('waiting');
  });
  it('maps guest, syncing (> 1 s), offline, failed and expired', () => {
    expect(saveStatus(f({ signedIn: false, ackedLatest: true }), 0)).toBe('local');
    expect(saveStatus(f({ inFlightSince: 0, queue: 2 }), 900)).toBe('waiting');
    expect(saveStatus(f({ inFlightSince: 0, queue: 2 }), 1100)).toBe('syncing');
    expect(saveStatus(f({ online: false, ackedLatest: true }), 0)).toBe('waiting');
    expect(saveStatus(f({ consecutiveFailures: 3 }), 0)).toBe('waiting');
    expect(saveStatus(f({ consecutiveFailures: 4 }), 0)).toBe('failed');
    expect(saveStatus(f({ refused: true }), 0)).toBe('failed');
    expect(saveStatus(f({ expired: true, ackedLatest: true }), 0)).toBe('failed');
  });
  it('the engine: four failures → Could not sync; a later success → Saved across devices', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(1, 1), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    cloud.fail = 'unavailable';
    cloud.failTimes = 1000;
    a.game.useGameStore.getState().recordMatchResult(true);
    for (let i = 0; i < 4; i++) await a.sync.syncNow();
    expect(a.acct.useAccount.getState().status).toBe('failed');
    cloud.failTimes = 0;
    await a.sync.syncNow();
    expect(a.acct.useAccount.getState().status).toBe('synced');
  });
  it('an expired session: Could not sync, events stay queued, play continues under the same owner', async () => {
    const cloud = new MockCloud();
    const a = await device(v1kv(1, 1), cloud);
    open.push(a);
    await signIn(a, cloud, 'ama@example.com');
    const owner = a.p.owner.owner;
    cloud.session = null;
    cloud.fail = 'auth';
    cloud.failTimes = 1;
    a.game.useGameStore.getState().recordMatchResult(true);
    await a.sync.syncNow();
    expect(a.acct.useAccount.getState().facts.expired).toBe(true);
    expect(a.acct.useAccount.getState().status).toBe('failed');
    expect(a.p.owner.owner).toBe(owner);
    expect(a.p.pending().length).toBeGreaterThan(0);
  });
});
