/**
 * Save status (handoff §6.6). Pure, so the rule “never show synced before
 * the server acknowledges the latest push” is testable.
 */
export type SaveStatusKind = 'local' | 'syncing' | 'synced' | 'waiting' | 'failed';

export interface SyncFacts {
  signedIn: boolean;
  online: boolean;
  /** Events not yet acknowledged. */
  queue: number;
  /** A push started at this time (ms) and hasn't finished. */
  inFlightSince: number | null;
  consecutiveFailures: number;
  /** The server refused a write (RLS, validation). */
  refused: boolean;
  /** The session expired and couldn't be refreshed. */
  expired: boolean;
  /** The server acknowledged a push after which the queue was empty. */
  ackedLatest: boolean;
}

export const SYNCING_AFTER_MS = 1000;
export const FAILED_AFTER = 4;

export function saveStatus(f: SyncFacts, now: number): SaveStatusKind {
  if (!f.signedIn) return 'local';
  if (f.expired || f.refused || f.consecutiveFailures >= FAILED_AFTER) return 'failed';
  if (f.inFlightSince !== null && now - f.inFlightSince > SYNCING_AFTER_MS) return 'syncing';
  if (!f.online) return 'waiting';
  if (f.queue === 0 && f.ackedLatest && f.inFlightSince === null) return 'synced';
  return 'waiting';
}

export const STATUS_TEXT: Record<SaveStatusKind, string> = {
  local: 'Saved on this device',
  syncing: 'Syncing…',
  synced: 'Saved across devices',
  waiting: 'Waiting to sync',
  failed: 'Could not sync',
};

/** “just now”, “2 minutes ago”, “3 hours ago”, “on 4 Dec”. */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `on ${new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}
