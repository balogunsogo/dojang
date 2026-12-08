import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import { emptyIntent, type FighterIntent } from '../src/game/input/actions';
import { activityById } from '../src/game/training/activities';
import { applyTuning, type DrillId, type PartnerScript } from '../src/game/training/partner';
import { TrainingController } from '../src/game/training/TrainingController';
import { TrainingRules } from '../src/game/training/TrainingRules';

/**
 * Fight Pace latency model (Phase 15 touch check). A scripted player on the
 * real simulation responds a fixed number of ticks after each visible event:
 * that delay stands for human reaction plus input latency (touch adds about
 * 50–80 ms). It shows where each drill stops being passable; it is not a
 * substitute for the physical-phone check at 15.4.
 *
 * Always on: a few points that must hold (so tuning can't make Fight Pace
 * unpassable unnoticed). Full table: DOJANG_SWEEP=1 npx vitest run tests/fight-pace-latency.test.ts
 * Try tuning: DOJANG_SWEEP=1 DOJANG_TUNE='counter-recovery.3.cover=6' npx vitest run tests/fight-pace-latency.test.ts
 */
const STATS = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };
type Policy = (w: CombatWorld, s: PartnerScript, now: number, me: FighterIntent) => void;

function run(drill: DrillId, seed: number, policy: Policy) {
  const w = new CombatWorld(new TrainingRules(), [STATS, STATS]);
  w.skipIntro = true;
  w.resetMatch();
  const d0 = drill === 'find-opening' ? 1 : 1.25;
  w.fighters[0].z = -d0 / 2;
  w.fighters[1].z = d0 / 2;
  const t = new TrainingController(activityById(drill), { tier: 3, seed });
  const me = emptyIntent();
  for (let i = 0; i < 9000 && !t.finished; i++) {
    const pi = t.partnerIntent(w);
    me.moveX = me.moveZ = 0;
    me.attack = null;
    me.guard = false;
    me.height = 'body';
    policy(w, t.script!, w.tick + 1, me);
    w.fighters[0].health = w.fighters[1].health = 100;
    w.fighters[0].stamina = w.fighters[1].stamina = 100;
    w.step([me, pi]);
    t.update(w);
    w.events.length = 0;
  }
  return t.result();
}

/** Read and defend: guard `k` ticks after every tell (feints too), down between attacks. */
const react =
  (k: number): Policy =>
  (_w, s, now, me) => {
    me.guard = s.cueTick >= 0 && (s.phase === 'cue' || s.phase === 'attack' || s.phase === 'feint') && now - s.cueTick >= k;
  };
/** Find the opening: lead roundhouse `k` ticks after the guard drops, keeping about 1.05 m. */
const opening =
  (k: number): Policy =>
  (w, s, now, me) => {
    const [p, q] = w.fighters;
    const d = Math.hypot(p.x - q.x, p.z - q.z) || 1;
    if (Math.abs(d - 1.05) > 0.08) {
      const g = d > 1.05 ? 1 : -1;
      me.moveX = ((q.x - p.x) / d) * g;
      me.moveZ = ((q.z - p.z) / d) * g;
    }
    if (s.phase === 'open' && now - s.openTick === k) {
      me.attack = 'leadRound';
      me.height = s.zone!;
    }
  };
/** Counter: guard 8 ticks after the tell; press the lead roundhouse `k` ticks after the block lands. */
const counter = (k: number): Policy => {
  let blockAt = -1;
  return (w, s, now, me) => {
    if (s.phase === 'cue') blockAt = -1;
    if (w.fighters[0].state === 'blockstun' && blockAt < 0) blockAt = now - 1;
    if (blockAt < 0) me.guard = (s.phase === 'cue' || s.phase === 'attack') && now - s.cueTick >= 8;
    else if (now - blockAt === k) me.attack = 'leadRound';
  };
};

const passRate = (drill: DrillId, policy: () => Policy, seeds: number[]) => seeds.filter((sd) => run(drill, sd, policy()).completed).length / seeds.length;
const SEEDS = [101, 108, 115, 122, 129];

describe('Fight Pace latency model', () => {
  it('Read and defend passes with a guard 300 ms after the tell; fails well past the window', () => {
    expect(passRate('react-defend', () => react(18), SEEDS)).toBe(1);
    expect(passRate('react-defend', () => react(26), SEEDS)).toBe(0);
  });
  it('Find the opening passes with a lead kick 300 ms after the opening', () => {
    expect(passRate('find-opening', () => opening(18), SEEDS)).toBeGreaterThanOrEqual(0.8);
    expect(passRate('find-opening', () => opening(22), SEEDS)).toBe(0);
  });
  it('Counter the recovery passes with a press up to 300 ms after the block (cover 8); much later is too late', () => {
    expect(passRate('counter-recovery', () => counter(10), SEEDS)).toBe(1);
    expect(passRate('counter-recovery', () => counter(18), SEEDS)).toBe(1);
    expect(passRate('counter-recovery', () => counter(26), SEEDS)).toBe(0);
  });
});

describe.runIf(process.env.DOJANG_SWEEP)('Fight Pace latency sweep (opt-in)', () => {
  it('prints pass rates by response delay', () => {
    const applied = applyTuning(process.env.DOJANG_TUNE);
    const seeds = Array.from({ length: 20 }, (_, i) => 101 + i * 7);
    const rows: string[] = [`tuning: ${applied.join(', ') || 'shipped table'}`];
    const sweep = (label: string, drill: DrillId, ks: number[], mk: (k: number) => Policy) => {
      for (const k of ks) rows.push(`${label.padEnd(8)} ${String(Math.round((k * 1000) / 60)).padStart(4)} ms  pass ${Math.round(passRate(drill, () => mk(k), seeds) * 100)}%`);
    };
    sweep('react', 'react-defend', [12, 15, 18, 20, 22, 24], react);
    sweep('opening', 'find-opening', [12, 15, 18, 20, 22, 24, 26], opening);
    sweep('counter', 'counter-recovery', [4, 8, 10, 13, 14, 15, 16, 18, 20], counter);
    applyTuning('');
    console.log(rows.join('\n'));
  }, 120_000);
});
