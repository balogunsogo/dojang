import { create } from 'zustand';
import { isUser, type OwnerRecord } from '../game/profile/local';
import { profile } from '../game/profile/profile';
import { type SaveStatusKind, saveStatus, type SyncFacts } from '../game/profile/status';
import { useGameStore } from './useGameStore';

/**
 * Account and save status for the UI. Guests never load the cloud code: the
 * sync engine (and supabase-js) is imported only when the player opens
 * Connect or already has a session.
 */
export type StatusLine = { text: string; warn?: boolean; action?: 'retry' | 'signin' } | null;

export interface AccountStore {
  owner: OwnerRecord;
  facts: SyncFacts;
  status: SaveStatusKind;
  lastSyncedAt: string | null;
  /** One-off line under the Progress identity row (stays until the player leaves the screen). */
  statusLine: StatusLine;
  /** Return target after sign-in. */
  returnTo: 'progress';
  /** Email being signed in (Connect → Code). */
  email: string;
  setFacts(f: Partial<SyncFacts>): void;
  setStatusLine(l: StatusLine): void;
  refresh(): void;
  /** “Retry now”: push and pull immediately (loads the sync engine). */
  retryNow(): void;
}

export const initialFacts = (signedIn: boolean): SyncFacts => ({
  signedIn,
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  queue: 0,
  inFlightSince: null,
  consecutiveFailures: 0,
  refused: false,
  expired: false,
  ackedLatest: false,
});

export const useAccount = create<AccountStore>((set, get) => {
  const p = profile();
  const facts = { ...initialFacts(isUser(p.owner.owner)), queue: p.pending().length };
  return {
    owner: p.owner,
    facts,
    status: saveStatus(facts, Date.now()),
    lastSyncedAt: p.sync.lastSyncedAt,
    statusLine: null,
    returnTo: 'progress',
    email: p.owner.email ?? '',
    setFacts: (f) => {
      const next = { ...get().facts, ...f };
      set({ facts: next, status: saveStatus(next, Date.now()) });
    },
    setStatusLine: (statusLine) => set({ statusLine }),
    retryNow: () => {
      void import('../game/profile/sync').then((m) => m.syncNow());
    },
    refresh: () => {
      const pr = profile();
      const next = { ...get().facts, signedIn: isUser(pr.owner.owner), queue: pr.pending().length };
      set({ owner: pr.owner, facts: next, status: saveStatus(next, Date.now()), lastSyncedAt: pr.sync.lastSyncedAt });
    },
  };
});

profile().subscribe(() => useAccount.getState().refresh());

// Startup: a Google redirect back shows “Signing you in”; a signed-in player resumes syncing in the
// background (the cloud code loads lazily; play never waits for it).
if (typeof window !== 'undefined' && typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search);
  if (q.get('auth') === 'return') useGameStore.setState({ menuPanel: 'authReturn' });
  else if (isUser(profile().owner.owner)) setTimeout(() => void import('./accountFlow').then((m) => m.resume()), 0);
}
