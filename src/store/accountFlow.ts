import { create } from 'zustand';
import { CloudError, type CloudApi, type CloudErrorKind, type CloudSession, errorKind } from '../game/profile/cloudTypes';
import { type AccountSide, type Answers, connectLine, type Decision, decide, type DeviceSide, plan } from '../game/profile/connect';
import { orderEvents } from '../game/profile/fold';
import { isUser, newGuest, type OwnerData } from '../game/profile/local';
import { profile } from '../game/profile/profile';
import { startSync, stopSync, syncNow } from '../game/profile/sync';
import type { Baseline } from '../game/profile/types';
import { type MenuPanel, useGameStore } from './useGameStore';
import { useAccount } from './useAccount';

/**
 * Sign-in and account flows (lazy-loaded with the Phase 14 screens). Play
 * never waits on any of this; every failure leaves the player a guest with
 * their progress on this device.
 */
let cloudPromise: Promise<CloudApi> | null = null;
export function getCloud(): Promise<CloudApi> {
  cloudPromise ??= import('../game/profile/cloud').then((m) => m.createCloud());
  return cloudPromise;
}
/** Tests: a mock cloud. */
export function setCloud(c: CloudApi | null) {
  cloudPromise = c ? Promise.resolve(c) : null;
}

export const CODE_TTL_MS = 600_000;
export const RESEND_MS = 60_000;
export const RETURN_KEY = 'dojang.auth.return';

export interface PendingMerge {
  session: CloudSession;
  decision: Decision;
  device: DeviceSide;
  account: AccountSide;
}

interface FlowStore {
  /** Email being signed in with (prefilled on “Sign in again”). */
  email: string;
  codeSentAt: number | null;
  resendAt: number | null;
  busy: 'sending' | 'verifying' | 'connecting' | 'google' | null;
  error: CloudErrorKind | null;
  /** “A new code is on its way…” and the Google-cancelled line. */
  notice: string | null;
  pending: PendingMerge | null;
  set(p: Partial<FlowStore>): void;
}

export const useFlow = create<FlowStore>((set) => ({
  email: useAccount.getState().owner.email ?? '',
  codeSentAt: null,
  resendAt: null,
  busy: null,
  error: null,
  notice: null,
  pending: null,
  set: (p) => set(p),
}));

const go = (p: MenuPanel) => useGameStore.getState().setMenuPanel(p);
export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
const errKind = (e: unknown): CloudErrorKind => errorKind(e);

const hooks = {
  setFacts: (f: Parameters<ReturnType<typeof useAccount.getState>['setFacts']>[0]) => useAccount.getState().setFacts(f),
  inMatch: () => useGameStore.getState().screen === 'match',
  subscribeMatch: (cb: () => void) => useGameStore.subscribe((s, prev) => s.screen !== prev.screen && cb()),
};

// ---- Email code ----

export async function sendCode(email: string, resend = false) {
  const f = useFlow.getState();
  email = email.trim();
  if (!looksLikeEmail(email)) return f.set({ error: 'invalid-email' });
  if (f.resendAt && Date.now() < f.resendAt && resend) return;
  f.set({ busy: 'sending', error: null, notice: null, email });
  try {
    const cloud = await getCloud();
    if (!cloud.configured) throw new CloudError('unavailable');
    await cloud.sendCode(email);
    const now = Date.now();
    useFlow.getState().set({ busy: null, codeSentAt: now, resendAt: now + RESEND_MS, notice: resend ? `A new code is on its way to ${email}. The old one no longer works.` : null });
    if (!resend) go('code');
  } catch (e) {
    const kind = errKind(e);
    useFlow.getState().set({ busy: null, error: kind, ...(kind === 'rate' ? { resendAt: Date.now() + RESEND_MS } : {}) });
  }
}

export async function verifyCode(code: string) {
  const f = useFlow.getState();
  if (f.busy) return;
  f.set({ busy: 'verifying', error: null, notice: null });
  try {
    const cloud = await getCloud();
    const session = await cloud.verifyCode(f.email, code);
    await beginSession(session);
  } catch (e) {
    let kind = errKind(e);
    // Supabase reports wrong and expired codes alike: a code older than 10 minutes has expired.
    if (kind === 'wrong-code' && f.codeSentAt && Date.now() - f.codeSentAt > CODE_TTL_MS) kind = 'expired-code';
    useFlow.getState().set({ busy: null, error: kind });
  }
}

// ---- Google (full-page redirect with PKCE) ----

export async function googleSignIn() {
  const f = useFlow.getState();
  f.set({ busy: 'google', error: null, notice: null });
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ owner: profile().owner.owner, returnTo: 'progress', at: Date.now() }));
  } catch {
    /* sessionStorage blocked: we return to Progress anyway */
  }
  profile().persist(); // flush local saves before leaving the page
  try {
    const cloud = await getCloud();
    if (!cloud.configured) throw new CloudError('unavailable');
    const u = new URL(location.href);
    u.search = '?auth=return';
    u.hash = '';
    await cloud.googleRedirect(u.toString());
  } catch (e) {
    useFlow.getState().set({ busy: null, error: errKind(e) });
  }
}

function cleanAuthUrl() {
  try {
    const u = new URL(location.href);
    for (const k of ['auth', 'code', 'error', 'error_code', 'error_description', 'state']) u.searchParams.delete(k);
    u.hash = '';
    history.replaceState(null, '', u.toString());
  } catch {
    /* ignore */
  }
}

const GOOGLE_CANCELLED = 'Google sign-in was cancelled. Nothing changed; your progress is still on this device.';

/** On load with ?auth=return: let supabase-js exchange the code, then connect. */
export async function completeGoogleReturn() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  try {
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* ignore */
  }
  const cancelled = () => {
    cleanAuthUrl();
    useFlow.getState().set({ busy: null, notice: GOOGLE_CANCELLED, error: null });
    go('connect');
  };
  if (q.get('error') || h.get('error')) return cancelled();
  try {
    const cloud = await getCloud();
    const session = await cloud.getSession();
    cleanAuthUrl();
    if (!session) return cancelled();
    await beginSession(session);
  } catch (e) {
    cleanAuthUrl();
    const kind = errKind(e);
    if (kind === 'offline' || kind === 'unavailable') {
      useFlow.getState().set({ busy: null, error: kind });
      go('connect');
    } else cancelled();
  }
}

// ---- Connecting (decision table, handoff §6.4) ----

async function readAccount(cloud: CloudApi, uid: string): Promise<AccountSide> {
  const [baselines, events, open] = await Promise.all([cloud.listBaselines(uid), cloud.pullEvents(uid, null), cloud.getOpenState(uid)]);
  return { baselines, events, open };
}

export async function beginSession(session: CloudSession) {
  const p = profile();
  const cloud = await getCloud();
  useFlow.getState().set({ busy: 'connecting', error: null });
  const target = `user:${session.userId}`;
  if (isUser(p.owner.owner)) {
    if (p.owner.owner === target) {
      // Signed in again to the same account (an expired session): resume.
      p.updateOwner({ email: session.email, method: session.method });
      useAccount.getState().setFacts({ expired: false, signedIn: true });
      startSync(cloud, p, session.userId, hooks);
      useFlow.getState().set({ busy: null });
      go('progress');
      return;
    }
    // A different account: this device becomes a fresh guest first (accounts never mix).
    signOutLocally(false);
  }
  const account = await readAccount(cloud, session.userId);
  const device: DeviceSide = { events: p.events, baselines: p.baselines, active: p.active, view: p.view, installId: p.installId };
  const decision = decide(device, account);
  if (decision.kind === 'ask') {
    useFlow.getState().set({ busy: null, pending: { session, decision, device, account } });
    go('merge');
    return;
  }
  await applyConnect({ session, decision, device, account }, {});
}

/** Write what the plan needs to the account, then switch this device to the account's owner. */
export async function applyConnect(m: PendingMerge, answers: Answers) {
  const p = profile();
  const cloud = await getCloud();
  const uid = m.session.userId;
  const guestOwner = p.owner.owner;
  useFlow.getState().set({ busy: 'connecting', error: null });
  const pl = plan(m.decision, answers, m.device, m.account);
  // Backup before any merge; kept until the server has acknowledged the combined state.
  const backupKey = p.store.backup(guestOwner, p.currentData());
  let openVersion = m.account.open.version;
  try {
    for (const b of pl.baselinesToUpload) await cloud.insertBaseline(uid, b);
    await cloud.pushEvents(uid, pl.eventsToUpload);
    if (pl.openWrite) {
      try {
        openVersion = await cloud.putOpenState(uid, pl.openWrite.active, pl.openWrite.version);
      } catch (e) {
        if (errorKind(e) !== 'conflict') throw e;
        // The account's Open changed on another device meanwhile: read it again and decide again.
        p.store.dropBackup(backupKey);
        useFlow.getState().set({ busy: null });
        await beginSession(m.session);
        return;
      }
    }
  } catch (e) {
    // Nothing on this device changed: it stays a guest with its data (the backup is dropped as unneeded).
    p.store.dropBackup(backupKey);
    useFlow.getState().set({ busy: null, error: errKind(e) });
    go(useGameStore.getState().menuPanel === 'merge' ? 'merge' : 'connect');
    return;
  }
  // Acknowledged: switch owner, keeping any queue this account already had on this device.
  const guestWardrobe = p.wardrobe;
  const guestRivals = p.rivals;
  const uploaded = new Set(pl.eventsToUpload.map((e) => e.id));
  p.switchTo({ owner: `user:${uid}`, email: m.session.email, method: m.session.method, connectedAt: new Date().toISOString() });
  const cached: OwnerData = { events: p.events, baselines: p.baselines, snapshot: null, sync: p.sync };
  const events = orderEvents([...pl.events.map((e) => (uploaded.has(e.id) ? { ...e, acked: true } : e)), ...cached.events]);
  const baselines = [...new Map<string, Baseline>([...cached.baselines, ...pl.baselines].map((b) => [b.installId, b])).values()];
  const cursor = m.account.events.reduce<string | null>((c, e) => (c && c > e.receivedAt ? c : e.receivedAt), cached.sync.cursor);
  p.replaceData({
    events,
    baselines,
    active: pl.active,
    sync: { ...cached.sync, cursor, openVersion, openDirty: false, uploadedBaselines: baselines.map((b) => b.installId), lastSyncedAt: events.every((e) => e.acked) ? new Date().toISOString() : cached.sync.lastSyncedAt },
  });
  p.carryWardrobe(guestWardrobe);
  p.carryRivals(guestRivals);
  p.store.dropBackup(backupKey);
  if (guestOwner !== p.owner.owner && !isUser(guestOwner)) p.store.removeOwner(guestOwner);
  useAccount.getState().setFacts({ signedIn: true, expired: false, refused: false, consecutiveFailures: 0, ackedLatest: events.every((e) => e.acked), queue: p.pending().length });
  useAccount.getState().setStatusLine({ text: connectLine(pl.line, m.session.email, p.view) });
  useFlow.getState().set({ busy: null, pending: null, error: null, notice: null });
  startSync(cloud, p, uid, hooks);
  go('progress');
}

/** “Stay a guest” on the reconciliation screen: sign out; nothing changes on either side. */
export async function stayGuest() {
  const cloud = await getCloud();
  await cloud.signOut();
  useFlow.getState().set({ pending: null, busy: null });
  go('progress');
}

// ---- Signing out ----

function signOutLocally(removeLocal: boolean) {
  const p = profile();
  const prev = p.owner.owner;
  stopSync();
  p.switchTo(newGuest());
  if (removeLocal && isUser(prev)) p.store.removeOwner(prev);
  useAccount.getState().setFacts({ signedIn: false, expired: false, refused: false, consecutiveFailures: 0, ackedLatest: false, inFlightSince: null, queue: 0 });
}

/** Sign out to a fresh guest. “Also remove my progress” deletes this account's local copy after a successful push. */
export async function signOut(opts: { removeLocal: boolean }) {
  const cloud = await getCloud();
  if (opts.removeLocal) {
    await syncNow();
    if (profile().pending().length) throw new CloudError('offline'); // never lose queued changes
  }
  signOutLocally(opts.removeLocal);
  await cloud.signOut();
  useFlow.getState().set({ pending: null, email: '' });
}

export async function switchAccount() {
  await signOut({ removeLocal: false });
  go('connect');
}

// ---- Startup for a signed-in player ----

export async function resume() {
  const p = profile();
  if (!isUser(p.owner.owner)) return;
  try {
    const cloud = await getCloud();
    const s = cloud.configured ? await cloud.getSession() : null;
    if (s && `user:${s.userId}` === p.owner.owner) {
      startSync(cloud, p, s.userId, hooks);
      cloud.onAuthChange((session, reason) => {
        if (reason === 'expired' || (reason === 'signed-out' && isUser(profile().owner.owner))) useAccount.getState().setFacts({ expired: true });
        if (session && reason === 'refreshed') useAccount.getState().setFacts({ expired: false });
      });
    } else useAccount.getState().setFacts({ expired: true });
  } catch {
    useAccount.getState().setFacts({ consecutiveFailures: 4 });
  }
}
