import { STATUS_TEXT, type SaveStatusKind } from '../game/profile/status';

/**
 * Save status (handoff §9): an 8 px mark plus words, never a pill or badge.
 * local = muted ring · syncing = ring with a turning arc · synced = fg dot ·
 * waiting = half-filled ring · failed = warn dot.
 */
export function SaveStatus({ status, suffix, testid = 'save-status' }: { status: SaveStatusKind; suffix?: string; testid?: string }) {
  return (
    <span className={`save-status s-${status}`} role="status" aria-live="polite" data-testid={testid} data-status={status}>
      <i className="mark" aria-hidden />
      <span className="words">{STATUS_TEXT[status]}</span>
      {suffix && <span className="suffix"> · {suffix}</span>}
    </span>
  );
}
