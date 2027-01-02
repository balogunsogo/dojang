import { type CloudApi, errorKind } from './cloudTypes';
import type { Profile } from './profile';
import type { SyncFacts } from './status';
import { SYNCING_AFTER_MS } from './status';
import { sanitizeWardrobe, type Wardrobe } from '../cosmetics/wardrobe';
import { mergeRivalries, sameRecords, sanitizeRivalries } from '../challenge/rivalry';

/** True when this device's wardrobe was changed after the account's copy. */
export function newerWardrobe(mine: Wardrobe, theirs: unknown): boolean {
  const t = sanitizeWardrobe(theirs).updatedAt;
  if (!mine.updatedAt) return false;
  return !t || mine.updatedAt > t;
}

/**
 * Sync engine (handoff §6.6). Every result is written locally first; this
 * pushes unacknowledged events (the server ignores duplicate ids), writes
 * the active Open with a version check, and pulls new events.
 *
 * - Push at most every 2 s, never during a match (queued, then flushed when
 *   the match screen closes).
 * - Pull on start, on focus, when back online, after each push, and every
 *   5 minutes while in menus.
 * - Retry backoff: 5 s, 30 s, 2 min, then every 10 min; immediately on
 *   regaining the connection or focus, or on “Retry now”.
 * - “synced” only after the server acknowledges a push that empties the queue.
 */
export interface SyncHooks {
  setFacts(f: Partial<SyncFacts>): void;
  inMatch(): boolean;
  /** Called when the match state changes (to flush the queue after a match). */
  subscribeMatch(cb: () => void): () => void;
}

export const PUSH_INTERVAL_MS = 2000;
export const PULL_INTERVAL_MS = 5 * 60 * 1000;
export const BACKOFF_MS = [5000, 30000, 120000, 600000];

export class SyncEngine {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private lastPushAt = 0;
  private failures = 0;
  private stopped = false;
  private cleanups: (() => void)[] = [];

  constructor(
    private readonly cloud: CloudApi,
    private readonly profile: Profile,
    private readonly userId: string,
    private readonly hooks: SyncHooks,
    private readonly now: () => number = () => Date.now(),
  ) {}

  start() {
    this.profile.onRecorded = () => this.schedule(0);
    this.cleanups.push(this.hooks.subscribeMatch(() => !this.hooks.inMatch() && this.schedule(0)));
    if (typeof window !== 'undefined') {
      const online = () => {
        this.hooks.setFacts({ online: true });
        void this.syncNow();
      };
      const offline = () => this.hooks.setFacts({ online: false });
      const focus = () => document.visibilityState !== 'hidden' && void this.syncNow();
      window.addEventListener('online', online);
      window.addEventListener('offline', offline);
      window.addEventListener('focus', focus);
      document.addEventListener('visibilitychange', focus);
      this.cleanups.push(() => {
        window.removeEventListener('online', online);
        window.removeEventListener('offline', offline);
        window.removeEventListener('focus', focus);
        document.removeEventListener('visibilitychange', focus);
      });
      this.poll = setInterval(() => void this.syncNow(), PULL_INTERVAL_MS);
    }
    void this.syncNow();
  }

  stop() {
    this.stopped = true;
    if (this.profile.onRecorded) this.profile.onRecorded = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    for (const c of this.cleanups) c();
    this.cleanups = [];
  }

  /** Run soon (respecting the 2 s push interval and the match rule). */
  schedule(ms: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const wait = Math.max(ms, this.lastPushAt + PUSH_INTERVAL_MS - this.now(), 0);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, wait);
  }

  /** Push and pull now (unless a match is in progress). */
  syncNow(): Promise<void> {
    if (this.stopped || this.hooks.inMatch()) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        this.schedule(PUSH_INTERVAL_MS);
      }
    });
    return this.running;
  }

  private async run() {
    const p = this.profile;
    const uid = this.userId;
    try {
      // 1. Push every unacknowledged event (duplicates are no-ops on the server).
      const pending = p.pending();
      if (pending.length) {
        const started = this.now();
        this.hooks.setFacts({ inFlightSince: started });
        const tick = setTimeout(() => this.hooks.setFacts({}), SYNCING_AFTER_MS + 10); // show “Syncing…” only after 1 s
        try {
          await this.cloud.pushEvents(uid, pending);
        } finally {
          clearTimeout(tick);
        }
        this.lastPushAt = this.now();
        const ids = new Set(pending.map((e) => e.id));
        p.events = p.events.map((e) => (ids.has(e.id) ? { ...e, acked: true } : e));
      }
      // 2. Legacy baselines not yet on the account (each install once: the server key is user_id + install_id).
      for (const b of p.baselines) {
        if (p.sync.uploadedBaselines.includes(b.installId)) continue;
        await this.cloud.insertBaseline(uid, b);
        p.sync.uploadedBaselines = [...p.sync.uploadedBaselines, b.installId];
      }
      // 3. The single active Open (optimistic concurrency).
      if (p.sync.openDirty) {
        try {
          p.sync.openVersion = await this.cloud.putOpenState(uid, p.active, p.sync.openVersion);
        } catch (e) {
          if (errorKind(e) !== 'conflict') throw e;
          // Another device changed it first: the account's Open wins.
          const s = await this.cloud.getOpenState(uid);
          p.active = s.active;
          p.sync.openVersion = s.version;
        }
        p.sync.openDirty = false;
      } else {
        const s = await this.cloud.getOpenState(uid);
        if (s.version !== p.sync.openVersion) {
          p.active = s.active;
          p.sync.openVersion = s.version;
        }
      }
      // 3b–3c run only where their tables exist: a server that hasn't had the
      // Phase 17 migrations yet must not stop progress from syncing. Dirty flags
      // stay set, so the wardrobe and rivals upload once their table appears.
      try {
        // 3b. Phase 17A: the wardrobe (one row, optimistic concurrency like the Open).
        // On a conflict the most recent edit wins (by its updatedAt), so a look changed
        // on another device meanwhile is never overwritten by an older one.
        if (p.sync.wardrobeDirty) {
          try {
            p.sync.wardrobeVersion = await this.cloud.putWardrobe(uid, p.wardrobe, p.sync.wardrobeVersion);
            p.sync.wardrobeDirty = false;
          } catch (e) {
            if (errorKind(e) !== 'conflict') throw e;
            const w = await this.cloud.getWardrobe(uid);
            if (newerWardrobe(p.wardrobe, w.wardrobe)) {
              p.sync.wardrobeVersion = await this.cloud.putWardrobe(uid, p.wardrobe, w.version);
              p.sync.wardrobeDirty = false;
            } else p.adoptWardrobe(w.wardrobe, w.version);
          }
        } else {
          const w = await this.cloud.getWardrobe(uid);
          if (w.version !== p.sync.wardrobeVersion) p.adoptWardrobe(w.wardrobe, w.version);
        }
      } catch (e) {
        if (errorKind(e) !== 'missing') throw e;
      }
      try {
        // 3c. Phase 17B: rivalry history (one row). Records merge by series id, so
        // two devices that both recorded series never lose either one.
        if (p.sync.rivalsDirty) {
          for (let attempt = 0; ; attempt++) {
            const srv = await this.cloud.getRivals(uid);
            const merged = mergeRivalries(p.rivals, srv.version ? sanitizeRivalries(srv.rivals, p.rivals.rid) : null);
            try {
              const v = await this.cloud.putRivals(uid, merged, srv.version);
              p.adoptRivals(merged, v, false);
              break;
            } catch (e) {
              if (errorKind(e) !== 'conflict' || attempt > 0) throw e;
            }
          }
        } else {
          const srv = await this.cloud.getRivals(uid);
          if (srv.version !== (p.sync.rivalsVersion ?? 0)) {
            const theirs = sanitizeRivalries(srv.rivals, p.rivals.rid);
            const merged = mergeRivalries(p.rivals, theirs);
            p.adoptRivals(merged, srv.version, !sameRecords(merged, theirs));
          }
        }
      } catch (e) {
        if (errorKind(e) !== 'missing') throw e;
      }
      // 4. Pull what other devices added, and the server's copy of ours.
      const pulled = await this.cloud.pullEvents(uid, p.sync.cursor);
      if (pulled.length) {
        const byId = new Map(p.events.map((e) => [e.id, e]));
        for (const e of pulled) {
          const mine = byId.get(e.id);
          byId.set(e.id, mine ? { ...mine, acked: true } : { id: e.id, kind: e.kind, payload: e.payload, at: e.at, deviceId: e.deviceId, acked: true });
        }
        p.events = [...byId.values()];
        p.sync.cursor = pulled.reduce((m, e) => (m && m > e.receivedAt ? m : e.receivedAt), p.sync.cursor);
        const baselines = await this.cloud.listBaselines(uid);
        if (baselines.length) {
          const known = new Map(p.baselines.map((b) => [b.installId, b]));
          for (const b of baselines) known.set(b.installId, b);
          p.baselines = [...known.values()];
          p.sync.uploadedBaselines = [...new Set([...p.sync.uploadedBaselines, ...baselines.map((b) => b.installId)])];
        }
      }
      p.refold();
      const queue = p.pending().length;
      if (queue === 0) p.sync.lastSyncedAt = new Date(this.now()).toISOString();
      p.persist();
      this.failures = 0;
      this.hooks.setFacts({ inFlightSince: null, consecutiveFailures: 0, refused: false, expired: false, ackedLatest: queue === 0, queue, online: true });
    } catch (e) {
      const kind = errorKind(e);
      p.persist(); // keep any acknowledgements we did get
      if (kind === 'auth') {
        const s = await this.cloud.getSession().catch(() => null);
        if (!s || s.userId !== uid) {
          // The session can't be refreshed: keep playing under this owner; events stay queued.
          this.hooks.setFacts({ inFlightSince: null, expired: true, ackedLatest: false });
          return;
        }
      }
      this.failures++;
      this.hooks.setFacts({
        inFlightSince: null,
        consecutiveFailures: this.failures,
        refused: kind === 'refused',
        ackedLatest: false,
        online: kind === 'offline' ? false : typeof navigator === 'undefined' || navigator.onLine !== false,
      });
      this.schedule(BACKOFF_MS[Math.min(this.failures - 1, BACKOFF_MS.length - 1)]);
    }
  }
}

let engine: SyncEngine | null = null;

export function startSync(cloud: CloudApi, profile: Profile, userId: string, hooks: SyncHooks) {
  engine?.stop();
  engine = new SyncEngine(cloud, profile, userId, hooks);
  engine.start();
  return engine;
}

export function stopSync() {
  engine?.stop();
  engine = null;
}

/** “Retry now”, and flushing before sign-out. */
export function syncNow(): Promise<void> {
  return engine ? engine.syncNow() : Promise.resolve();
}

export const syncRunning = () => !!engine;
