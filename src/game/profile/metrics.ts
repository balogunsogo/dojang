import type { CombatEvent } from '../combat/CombatWorld';
import { TICK_HZ } from '../config';
import type { MatchMetrics } from './types';

/** The Block → Counter drill's window: a hit within 1.4 s of the player's successful block. */
export const COUNTER_WINDOW_TICKS = Math.round(1.4 * TICK_HZ);

export const emptyMetrics = (): MatchMetrics => ({ knockouts: 0, headKicks: 0, counters: 0, landed: {} });

/**
 * Counts the new Phase 14 statistics from a match's combat events, for one
 * player. Read-only: it observes events after each tick and never feeds
 * anything back into the simulation.
 *
 * Online, events are staged per simulated frame (a rollback re-simulates and
 * overwrites them) and counted only once the frame is confirmed, as the replay
 * recorder does, so a mispredicted frame is never counted.
 */
export class MatchMetricsCollector {
  private m = emptyMetrics();
  private lastBlock = -Infinity;
  private staged = new Map<number, CombatEvent[]>();
  private committed = -1;

  constructor(
    private readonly me: 0 | 1,
    /** Knockouts count in Arcade only (handoff §5.1). */
    private readonly arcade: boolean,
  ) {}

  /** Offline: the events of the tick just simulated. */
  observe(events: readonly CombatEvent[], tick: number) {
    for (const e of events) this.count(e, tick);
  }

  /** Online: every simulated frame (re-simulation replaces a frame's events). */
  stage(f: number, events: readonly CombatEvent[]) {
    if (f <= this.committed) return;
    this.staged.set(f, events.length ? events.slice() : []);
  }

  /** Online: count frames up to `f` once every input up to them is known. */
  commitThrough(f: number) {
    while (this.committed < f) {
      const next = this.committed + 1;
      const evs = this.staged.get(next);
      if (!evs) return; // not simulated yet
      for (const e of evs) this.count(e, next);
      this.staged.delete(next);
      this.committed = next;
    }
  }

  private count(e: CombatEvent, tick: number) {
    if (e.type === 'block' && e.defender === this.me) this.lastBlock = tick;
    else if (e.type === 'hit' && e.attacker === this.me) {
      const k = e.move.id;
      this.m.landed[k] = (this.m.landed[k] ?? 0) + 1;
      if (e.zone === 'head' && e.move.limb !== 'rearHand') this.m.headKicks++;
      if (tick - this.lastBlock <= COUNTER_WINDOW_TICKS) {
        this.m.counters++;
        this.lastBlock = -Infinity; // one counter per block
      }
    } else if (e.type === 'round-end' && this.arcade && e.reason === 'ko' && e.winner === this.me) this.m.knockouts++;
  }

  result(): MatchMetrics {
    return { knockouts: this.m.knockouts, headKicks: this.m.headKicks, counters: this.m.counters, landed: { ...this.m.landed } };
  }
}
