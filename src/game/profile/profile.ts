import { isCharacterId } from '../render/characterFactory';
import { loadProgress, type Progress } from '../progress/progress';
import { type ActiveOpen, loadTournament, type TournamentSave } from '../tournament/tournament';
import { applyEvent, baselineFromV1, fold, unearnedAchievements } from './fold';
import { uuid } from './ids';
import { browserKV, isUser, type KV, LocalStore, newGuest, type OwnerData, type OwnerRecord, type SyncMeta } from './local';
import type { Baseline, EventKind, EventPayloads, ProfileView, ProgressEvent } from './types';
import { emptyWardrobe, isCustomized, sanitizeWardrobe, unlockedRewards, type Wardrobe } from '../cosmetics/wardrobe';
import type { RewardId } from '../cosmetics/catalogue';
import { emptyRivalries, mergeRivalries, type Rivalries, sameRecords, sanitizeRivalries, type SeriesRecord, upsert } from '../challenge/rivalry';

/**
 * The current owner's progression: legacy baseline(s) + an append-only event
 * log, folded into the view the game reads. Results are written locally
 * first; the sync engine (loaded only for signed-in players) pushes unacked
 * events later, never during a match.
 */
export class Profile {
  readonly store: LocalStore;
  readonly installId: string;
  owner: OwnerRecord;
  events: ProgressEvent[] = [];
  baselines: Baseline[] = [];
  active: ActiveOpen | null = null;
  sync: SyncMeta;
  view: ProfileView;
  /** Phase 17A: this owner's fighter looks and presets (cosmetic; synced for signed-in players). */
  wardrobe: Wardrobe = emptyWardrobe();
  /** Phase 17B: this owner's friend-challenge history (synced for signed-in players). */
  rivals: Rivalries = emptyRivalries(uuid());
  /** Device-local fighter (not progression; never synced). */
  fighter: Progress['fighter'] = 'jae';
  private listeners = new Set<() => void>();
  /** Called after each locally recorded event (the sync engine schedules a push). */
  onRecorded: (() => void) | null = null;

  constructor(kv: KV | null, private readonly clock: () => Date = () => new Date()) {
    this.store = new LocalStore(kv);
    this.installId = this.store.installId();
    const device = this.store.readDevice();
    let owner = this.store.readOwner();
    if (!owner) {
      // First launch of Phase 14: one guest owner, with the v1 save as its legacy baseline (v1 keys untouched).
      owner = newGuest();
      const v1Progress = loadProgress(kv);
      const v1Open = loadTournament(kv);
      const hasV1 = !!(kv && (safeGet(kv, 'dojang.progress.v1') || safeGet(kv, 'dojang.tournament.v1')));
      if (hasV1) this.store.saveBaselines(owner.owner, [baselineFromV1(v1Progress, v1Open, this.installId, this.clock())]);
      if (v1Open.active) this.store.saveSnapshot(owner.owner, { version: 2, view: fold([], []), active: v1Open.active, savedAt: this.clock().toISOString() });
      if (!device.fighter) this.store.writeDevice({ fighter: v1Progress.fighter });
      this.store.writeOwner(owner);
    }
    const f = this.store.readDevice().fighter;
    if (isCharacterId(f)) this.fighter = f;
    this.owner = owner;
    const d = this.store.load(owner.owner);
    this.sync = d.sync;
    this.view = fold([], []);
    this.adopt(d);
  }

  /** Replace the in-memory state with an owner's data and refold. */
  private adopt(d: OwnerData) {
    this.events = d.events;
    this.baselines = d.baselines;
    this.active = d.snapshot?.active ?? null;
    this.sync = d.sync;
    this.wardrobe = sanitizeWardrobe(this.store.loadWardrobe(this.owner.owner));
    const storedRivals = this.store.loadRivals(this.owner.owner);
    this.rivals = sanitizeRivalries(storedRivals, uuid());
    // A new owner's rivalry id is saved at once, so friends see one id per player.
    if (!storedRivals) this.store.saveRivals(this.owner.owner, this.rivals);
    // Achievement dates found on load are saved at once, so a reload never mints a second id for them.
    if (this.refold()) this.persist();
  }

  get ok() {
    return this.store.ok;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** Recompute the view from scratch (baselines + every event), then date any newly proven achievement. */
  refold(): boolean {
    this.view = fold(this.baselines, this.events);
    return this.dateAchievements() > 0;
  }

  /** Returns how many achievement.earned events were added. */
  private dateAchievements(): number {
    const ids = unearnedAchievements(this.view);
    for (const id of ids) {
      const e = this.makeEvent('achievement.earned', { id });
      this.events.push(e);
      this.view = applyEvent(this.view, e);
    }
    return ids.length;
  }

  private makeEvent<K extends EventKind>(kind: K, payload: EventPayloads[K]): ProgressEvent<K> {
    return { id: uuid(), kind, payload, at: this.clock().toISOString(), deviceId: this.installId, acked: false };
  }

  /** Append one result for the current owner (written locally first). */
  record<K extends EventKind>(kind: K, payload: EventPayloads[K]): ProgressEvent<K> {
    const e = this.makeEvent(kind, payload);
    this.events.push(e);
    this.view = applyEvent(this.view, e);
    this.dateAchievements();
    this.persist();
    this.onRecorded?.();
    return e;
  }

  setActive(active: ActiveOpen | null) {
    this.active = active;
    if (isUser(this.owner.owner)) this.sync.openDirty = true;
    this.persist();
  }

  /** Rewards the folded profile has earned (cosmetic unlocks). */
  unlocked(): Set<RewardId> {
    return unlockedRewards(this.view);
  }

  /** Save a changed wardrobe for the current owner (and queue it for the account). */
  setWardrobe(w: Wardrobe) {
    this.wardrobe = sanitizeWardrobe({ ...w, updatedAt: this.clock().toISOString() });
    if (isUser(this.owner.owner)) this.sync.wardrobeDirty = true;
    this.store.saveWardrobe(this.owner.owner, this.wardrobe);
    this.store.saveSync(this.owner.owner, this.sync);
    this.emit();
    this.onRecorded?.();
  }

  /**
   * Connecting: a guest's customised wardrobe comes along to the account
   * (queued like any local change). The sync engine keeps whichever copy
   * was edited last, so an account look changed later elsewhere still wins.
   */
  carryWardrobe(w: Wardrobe) {
    if (!isCustomized(w) || !isUser(this.owner.owner)) return;
    if (this.wardrobe.updatedAt && w.updatedAt && this.wardrobe.updatedAt >= w.updatedAt) return;
    this.wardrobe = sanitizeWardrobe(w);
    this.sync.wardrobeDirty = true;
    this.store.saveWardrobe(this.owner.owner, this.wardrobe);
    this.store.saveSync(this.owner.owner, this.sync);
    this.emit();
  }

  /** Adopt a wardrobe from the account (sync, sign-in); never marks it dirty. */
  adoptWardrobe(w: unknown, version: number) {
    this.wardrobe = sanitizeWardrobe(w);
    this.sync.wardrobeVersion = version;
    this.sync.wardrobeDirty = false;
    this.store.saveWardrobe(this.owner.owner, this.wardrobe);
    this.emit();
  }

  /** Record (or update) one friend-challenge series; the same series is stored once. */
  recordSeries(rec: SeriesRecord) {
    const next = upsert(this.rivals, rec);
    if (next === this.rivals) return;
    this.rivals = { ...next, updatedAt: this.clock().toISOString() };
    if (isUser(this.owner.owner)) this.sync.rivalsDirty = true;
    this.store.saveRivals(this.owner.owner, this.rivals);
    this.store.saveSync(this.owner.owner, this.sync);
    this.emit();
    this.onRecorded?.();
  }

  /** Connecting: a guest's rivalry history joins the account's (records merge by series). */
  carryRivals(r: Rivalries) {
    if (!isUser(this.owner.owner) || r.series.length === 0) return;
    const merged = mergeRivalries(r, this.rivals);
    if (sameRecords(merged, this.rivals)) return;
    this.rivals = merged;
    this.sync.rivalsDirty = true;
    this.store.saveRivals(this.owner.owner, this.rivals);
    this.store.saveSync(this.owner.owner, this.sync);
    this.emit();
  }

  /** Adopt rivalries from the account (already merged by the sync engine). */
  adoptRivals(r: Rivalries, version: number, dirty: boolean) {
    this.rivals = r;
    this.sync.rivalsVersion = version;
    this.sync.rivalsDirty = dirty;
    this.store.saveRivals(this.owner.owner, this.rivals);
    this.store.saveSync(this.owner.owner, this.sync);
    this.emit();
  }

  setFighter(f: Progress['fighter']) {
    this.fighter = f;
    this.store.writeDevice({ ...this.store.readDevice(), fighter: f });
    this.emit();
  }

  /** Save events, baselines, the folded snapshot and sync meta for the current owner. */
  persist(): boolean {
    const o = this.owner.owner;
    const a = this.store.saveEvents(o, this.events);
    const b = this.store.saveBaselines(o, this.baselines);
    const c = this.store.saveSnapshot(o, { version: 2, view: this.view, active: this.active, savedAt: this.clock().toISOString() });
    const d = this.store.saveSync(o, this.sync);
    this.emit();
    return a && b && c && d;
  }

  /** Events not yet acknowledged by the server. */
  pending(): ProgressEvent[] {
    return this.events.filter((e) => !e.acked);
  }

  /** The Progress the game uses (fighter from this device). */
  progress(): Progress {
    return { ...this.view.progress, fighter: this.fighter };
  }

  /** The TournamentSave the Open uses: folded history and totals, this owner's active Open. */
  tournament(): TournamentSave {
    const t = this.view.tournament;
    return { version: 1, nextNumber: Math.max(t.nextNumber, (this.active?.number ?? 0) + 1), active: this.active, history: t.history, totals: t.totals };
  }

  /** Record what changed between two TournamentSaves (an Open entered or finished), and keep the active Open. */
  commitTournament(prev: TournamentSave, next: TournamentSave) {
    if (next.active && (!prev.active || prev.active.number !== next.active.number)) {
      this.events.push(this.makeEvent('open.entered', { number: next.active.number, install: this.installId }));
    }
    const rec = next.history[0];
    if (rec && !prev.history.some((h) => h.number === rec.number && h.finishedAt === rec.finishedAt)) {
      this.events.push(this.makeEvent('open.finished', { record: rec, install: this.installId }));
    }
    if (JSON.stringify(this.active) !== JSON.stringify(next.active) && isUser(this.owner.owner)) this.sync.openDirty = true;
    this.active = next.active;
    this.refold();
    const ok = this.persist();
    this.onRecorded?.();
    return ok;
  }

  // ---- Owners (sign-in, sign-out, merge) ----

  /** Switch to another owner's local data (signing in, signing out). Never reads the previous owner's keys again. */
  switchTo(owner: OwnerRecord) {
    this.store.writeOwner(owner);
    this.owner = owner;
    this.adopt(this.store.load(owner.owner));
    this.persist();
  }

  /** Data of the current owner as stored (for backups). */
  currentData(): OwnerData {
    return { events: this.events, baselines: this.baselines, snapshot: { version: 2, view: this.view, active: this.active, savedAt: this.clock().toISOString() }, sync: this.sync };
  }

  /** Replace the current owner's data (after a merge or download) and save. */
  replaceData(d: { events: ProgressEvent[]; baselines: Baseline[]; active: ActiveOpen | null; sync?: SyncMeta }) {
    this.events = d.events;
    this.baselines = d.baselines;
    this.active = d.active;
    if (d.sync) this.sync = d.sync;
    this.refold();
    this.persist();
  }

  updateOwner(patch: Partial<OwnerRecord>) {
    this.owner = { ...this.owner, ...patch };
    this.store.writeOwner(this.owner);
    this.emit();
  }

  notify() {
    this.emit();
  }
}

function safeGet(kv: KV, k: string) {
  try {
    return kv.getItem(k);
  } catch {
    return null;
  }
}

let instance: Profile | null = null;

/** The app's profile (browser storage). */
export function profile(): Profile {
  instance ??= new Profile(browserKV());
  return instance;
}

/** Tests: use a given storage and clock. */
export function setProfileForTests(p: Profile | null) {
  instance = p;
}
