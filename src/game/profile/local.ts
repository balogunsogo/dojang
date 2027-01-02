import type { ActiveOpen } from '../tournament/tournament';
import { uuid } from './ids';
import type { Baseline, ProfileView, ProgressEvent } from './types';

/**
 * Local storage for Phase 14 (handoff §6.1). Everything progression-related
 * is stored per owner ('guest:<uuid>' or 'user:<auth uid>'). Every read and
 * write takes the owner explicitly and builds that owner's keys: there is no
 * function that lists or reads another owner's data, so accounts never mix.
 *
 * The v1 keys (dojang.progress.v1, dojang.tournament.v1), settings and the
 * online nickname are never written or deleted here.
 */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  readonly length?: number;
  key?(i: number): string | null;
}

export const KEYS = {
  install: 'dojang.install.v1',
  owner: 'dojang.owner.v1',
  invite: 'dojang.invite.v1',
  /** Device-local choices that are not progression (the selected fighter). */
  device: 'dojang.device.v1',
} as const;

export type SignInMethod = 'google' | 'email';

export interface OwnerRecord {
  /** 'guest:<uuid>' or 'user:<auth uid>'. */
  owner: string;
  /** Account email (masked copies are derived for display). */
  email?: string;
  method?: SignInMethod;
  connectedAt?: string;
}

export const isUser = (o: string) => o.startsWith('user:');
export const userIdOf = (o: string) => (isUser(o) ? o.slice(5) : null);
export const newGuest = (): OwnerRecord => ({ owner: `guest:${uuid()}` });

export function ownerKeys(owner: string) {
  if (!/^(guest|user):[A-Za-z0-9-]+$/.test(owner)) throw new Error('invalid owner');
  return {
    profile: `dojang.profile.${owner}.v2`,
    events: `dojang.events.${owner}.v1`,
    baseline: `dojang.baseline.${owner}.v1`,
    /** Sync bookkeeping: pull cursor, last acknowledgement, open_state version. */
    sync: `dojang.sync.${owner}.v1`,
    /** Phase 17A: fighter looks and presets (cosmetic only). */
    wardrobe: `dojang.wardrobe.${owner}.v1`,
    /** Phase 17B: friend-challenge rivalry history. */
    rivals: `dojang.rivals.${owner}.v1`,
    backupPrefix: `dojang.backup.${owner}.`,
  };
}

/** The folded view plus the active Open: what the game reads for this owner. */
export interface ProfileSnapshot {
  version: 2;
  view: ProfileView;
  active: ActiveOpen | null;
  savedAt: string;
}

export interface SyncMeta {
  /** Highest server received_at seen (pull cursor). */
  cursor: string | null;
  /** When the server last acknowledged a push with an empty queue. */
  lastSyncedAt: string | null;
  /** open_state version this device last saw (optimistic concurrency). */
  openVersion: number;
  /** Baselines uploaded for this account (install ids). */
  uploadedBaselines: string[];
  /** The active Open changed here and hasn't been written to open_state yet. */
  openDirty: boolean;
  /** Phase 17A: cosmetics row version this device last saw, and an unsent local change. */
  wardrobeVersion: number;
  wardrobeDirty: boolean;
  /** Phase 17B: rivalry row version this device last saw, and unsent local records. */
  rivalsVersion?: number;
  rivalsDirty?: boolean;
}

export const emptySyncMeta = (): SyncMeta => ({ cursor: null, lastSyncedAt: null, openVersion: 0, uploadedBaselines: [], openDirty: false, wardrobeVersion: 0, wardrobeDirty: false });

export interface OwnerData {
  events: ProgressEvent[];
  baselines: Baseline[];
  snapshot: ProfileSnapshot | null;
  sync: SyncMeta;
}

function read<T>(kv: KV | null, k: string): T | null {
  try {
    const raw = kv?.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export class LocalStore {
  constructor(private readonly kv: KV | null) {}

  /** Last write succeeded (false: private mode or quota; play continues in memory). */
  ok = true;

  private write(k: string, v: unknown): boolean {
    try {
      if (!this.kv) throw new Error('no storage');
      this.kv.setItem(k, JSON.stringify(v));
      this.ok = true;
      return true;
    } catch {
      this.ok = false;
      return false;
    }
  }

  private remove(k: string) {
    try {
      this.kv?.removeItem(k);
    } catch {
      /* ignore */
    }
  }

  /** Random id for this browser profile, created once. Also the device id on events. */
  installId(): string {
    const existing = read<string>(this.kv, KEYS.install);
    if (typeof existing === 'string' && existing) return existing;
    const id = uuid();
    this.write(KEYS.install, id);
    return id;
  }

  readOwner(): OwnerRecord | null {
    const r = read<OwnerRecord>(this.kv, KEYS.owner);
    return r && typeof r.owner === 'string' && /^(guest|user):/.test(r.owner) ? r : null;
  }

  writeOwner(r: OwnerRecord) {
    return this.write(KEYS.owner, r);
  }

  readRaw(k: string): unknown {
    return read<unknown>(this.kv, k);
  }

  readDevice(): { fighter?: string } {
    return read<{ fighter?: string }>(this.kv, KEYS.device) ?? {};
  }

  writeDevice(d: { fighter?: string }) {
    return this.write(KEYS.device, d);
  }

  readInvite(): { dismissed: { promotion: boolean; championship: boolean } } {
    const r = read<{ dismissed?: { promotion?: boolean; championship?: boolean } }>(this.kv, KEYS.invite);
    return { dismissed: { promotion: !!r?.dismissed?.promotion, championship: !!r?.dismissed?.championship } };
  }

  writeInvite(v: { dismissed: { promotion: boolean; championship: boolean } }) {
    return this.write(KEYS.invite, v);
  }

  // ---- Per owner ----

  load(owner: string): OwnerData {
    const k = ownerKeys(owner);
    const events = read<ProgressEvent[]>(this.kv, k.events);
    const baselines = read<Baseline[]>(this.kv, k.baseline);
    return {
      events: Array.isArray(events) ? events.filter((e) => e && typeof e.id === 'string' && typeof e.kind === 'string') : [],
      baselines: Array.isArray(baselines) ? baselines : [],
      snapshot: read<ProfileSnapshot>(this.kv, k.profile),
      sync: { ...emptySyncMeta(), ...(read<SyncMeta>(this.kv, k.sync) ?? {}) },
    };
  }

  saveEvents(owner: string, events: ProgressEvent[]) {
    return this.write(ownerKeys(owner).events, events);
  }

  saveBaselines(owner: string, baselines: Baseline[]) {
    return this.write(ownerKeys(owner).baseline, baselines);
  }

  saveSnapshot(owner: string, s: ProfileSnapshot) {
    return this.write(ownerKeys(owner).profile, s);
  }

  saveSync(owner: string, s: SyncMeta) {
    return this.write(ownerKeys(owner).sync, s);
  }

  /** The owner's wardrobe as stored (validated by the caller). */
  loadWardrobe(owner: string): unknown {
    return read<unknown>(this.kv, ownerKeys(owner).wardrobe);
  }

  saveWardrobe(owner: string, w: unknown) {
    return this.write(ownerKeys(owner).wardrobe, w);
  }

  /** The owner's rivalry history as stored (validated by the caller). */
  loadRivals(owner: string): unknown {
    return read<unknown>(this.kv, ownerKeys(owner).rivals);
  }

  saveRivals(owner: string, r: unknown) {
    return this.write(ownerKeys(owner).rivals, r);
  }

  /** Snapshot before any merge, kept until the server acknowledges the combined state. */
  backup(owner: string, data: OwnerData, now = Date.now()): string {
    const key = `${ownerKeys(owner).backupPrefix}${now}`;
    this.write(key, data);
    return key;
  }

  readBackup(key: string): OwnerData | null {
    return read<OwnerData>(this.kv, key);
  }

  dropBackup(key: string) {
    this.remove(key);
  }

  /** Backups of this owner only (the prefix includes the owner id). */
  backupsOf(owner: string): string[] {
    const prefix = ownerKeys(owner).backupPrefix;
    const out: string[] = [];
    try {
      const n = this.kv?.length ?? 0;
      for (let i = 0; i < n; i++) {
        const k = this.kv?.key?.(i);
        if (k && k.startsWith(prefix)) out.push(k);
      }
    } catch {
      /* ignore */
    }
    return out.sort();
  }

  /** “Also remove my progress from this device”: this owner's keys only. */
  removeOwner(owner: string) {
    const k = ownerKeys(owner);
    for (const key of [k.profile, k.events, k.baseline, k.sync, k.wardrobe, k.rivals, ...this.backupsOf(owner)]) this.remove(key);
  }
}

export function browserKV(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
