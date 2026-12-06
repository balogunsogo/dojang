import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '../src/game/combat/CombatWorld';
import { MOVES } from '../src/game/combat/moves';
import { COUNTER_WINDOW_TICKS, MatchMetricsCollector } from '../src/game/profile/metrics';

const P = [0, 0, 0] as [number, number, number];
const hit = (attacker: 0 | 1, move: keyof typeof MOVES, zone: 'body' | 'head' = 'body'): CombatEvent => ({ type: 'hit', attacker, defender: (1 - attacker) as 0 | 1, move: MOVES[move], zone, damage: 1, points: 0, counter: false, point: P });
const block = (defender: 0 | 1): CombatEvent => ({ type: 'block', attacker: (1 - defender) as 0 | 1, defender, move: MOVES.front, point: P, guardBreak: false });
const roundEnd = (winner: 0 | 1, reason: 'ko' | 'time'): CombatEvent => ({ type: 'round-end', round: 1, winner, reason });

describe('match metrics (counting from this update)', () => {
  it('counts techniques, head kicks, counters and arcade knockouts for this player only', () => {
    const m = new MatchMetricsCollector(0, true);
    m.observe([hit(0, 'round', 'head'), hit(1, 'round', 'head')], 10);
    m.observe([hit(0, 'punch', 'head')], 20); // a punch to the head is not a head kick
    m.observe([block(0)], 100);
    m.observe([hit(0, 'front')], 100 + COUNTER_WINDOW_TICKS); // within 1.4 s: a counter
    m.observe([hit(0, 'front')], 101 + COUNTER_WINDOW_TICKS); // one counter per block
    m.observe([block(0)], 500);
    m.observe([hit(0, 'side')], 501 + COUNTER_WINDOW_TICKS); // too late
    m.observe([roundEnd(0, 'ko'), roundEnd(1, 'ko'), roundEnd(0, 'time')], 900);
    expect(m.result()).toEqual({ knockouts: 1, headKicks: 1, counters: 1, landed: { round: 1, punch: 1, front: 2, side: 1 } });
  });

  it('knockouts count in Arcade only; corner 1 counts its own hits', () => {
    const m = new MatchMetricsCollector(1, false);
    m.observe([roundEnd(1, 'ko'), hit(1, 'back'), hit(0, 'back')], 5);
    expect(m.result()).toEqual({ knockouts: 0, headKicks: 0, counters: 0, landed: { back: 1 } });
  });

  it('online: counts only confirmed frames; a re-simulated frame replaces its predicted events', () => {
    const m = new MatchMetricsCollector(0, true);
    m.stage(0, []);
    m.stage(1, [hit(0, 'round')]); // predicted
    m.stage(2, [hit(0, 'side')]);
    m.commitThrough(0);
    expect(m.result().landed).toEqual({});
    m.stage(1, []); // rollback: the predicted hit didn't happen
    m.stage(2, [hit(0, 'front')]);
    m.commitThrough(5); // frames 3–5 not simulated yet: stops at 2
    expect(m.result().landed).toEqual({ front: 1 });
    m.stage(1, [hit(0, 'round')]); // late re-sim of a committed frame is ignored
    m.stage(3, [hit(0, 'punch')]);
    m.commitThrough(3);
    expect(m.result().landed).toEqual({ front: 1, punch: 1 });
  });
});
