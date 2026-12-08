// Phase 15.3: the copy and cue logic behind the advanced training UI.
import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import { emptyIntent } from '../src/game/input/actions';
import { defaultProgress, type Progress } from '../src/game/progress/progress';
import { Effects } from '../src/game/render/Effects';
import { activityById, tierKey } from '../src/game/training/activities';
import { bestAt, goalText, nextStepLine, outcomeCounts, passedPhrase, recommendedLine, rowProgress, tierStatus, timingFact } from '../src/game/training/advancedCopy';
import type { DrillId, Tier } from '../src/game/training/partner';
import { TrainingController } from '../src/game/training/TrainingController';
import { TrainingRules } from '../src/game/training/TrainingRules';

const rec = (bestScore: number, completions = 1) => ({ completions, attempts: 1, bestAccuracy: 0, bestScore, bestTime: null, bestCombo: 0 });
function saved(passed: [DrillId, Tier][], tried: [DrillId, Tier, number][] = []): Progress {
  const p = defaultProgress();
  for (const [d, t] of passed) {
    p.completed.push(tierKey(d, t));
    p.records[tierKey(d, t)] = rec(80);
  }
  for (const [d, t, s] of tried) p.records[tierKey(d, t)] = rec(s, 0);
  return p;
}

describe('selection copy (handoff §4)', () => {
  it('recommended line follows the five states', () => {
    expect(recommendedLine(saved([]), 'react-defend', 1)).toBe('Recommended — start here.');
    expect(recommendedLine(saved([['react-defend', 1]]), 'react-defend', 2)).toBe('Recommended next — you passed Steady.');
    expect(recommendedLine(saved([]), 'react-defend', 2)).toBe('Open to you. Recommended: Steady.');
    expect(recommendedLine(saved([['react-defend', 1]]), 'react-defend', 1)).toBe('Passed. Play again any time.');
    const all = saved([
      ['react-defend', 1],
      ['react-defend', 2],
      ['react-defend', 3],
    ]);
    all.records[tierKey('react-defend', 3)] = rec(92);
    expect(recommendedLine(all, 'react-defend', 2)).toBe('All tiers passed. Best 92 at Fight Pace.');
  });

  it('row progress, compact status and facts', () => {
    expect(passedPhrase(saved([]), 'find-opening')).toBeNull();
    expect(passedPhrase(saved([['find-opening', 1]]), 'find-opening')).toBe('Steady passed');
    expect(passedPhrase(saved([['find-opening', 1], ['find-opening', 2]]), 'find-opening')).toBe('Steady and Sharp passed');
    expect(passedPhrase(saved([['find-opening', 1], ['find-opening', 2], ['find-opening', 3]]), 'find-opening')).toBe('All tiers passed');
    expect(rowProgress(saved([]), 'find-opening')).toBe('Not started');
    expect(rowProgress(saved([], [['find-opening', 1, 40]]), 'find-opening')).toBe('Not yet passed');
    expect(tierStatus(saved([['react-defend', 1]]), 'react-defend', 2)).toBe('Recommended');
    expect(tierStatus(saved([['react-defend', 1]]), 'react-defend', 3)).toBe('Open');
    expect(tierStatus(saved([['react-defend', 1]]), 'react-defend', 1)).toBe('Passed');
    expect(goalText('react-defend', 3)).toBe('Read 9 of 12');
    expect(goalText('find-opening', 1)).toBe('Land 6 of 8');
    expect(goalText('counter-recovery', 3)).toBe('Counter 8 of 10');
    expect(timingFact('find-opening', 1)).toEqual(['Window', '1 s open']);
    expect(timingFact('find-opening', 2)).toEqual(['Window', '0.7 s open']);
    expect(timingFact('counter-recovery', 2)).toEqual(['Tell', '0.6 s to contact']);
    expect(bestAt(saved([]), 'react-defend', 1)).toBeNull();
    expect(bestAt(saved([], [['react-defend', 1, 55]]), 'react-defend', 1)).toBe(55);
  });
});

describe('results copy (handoff §7)', () => {
  it('outcome counts in drill order, zeros left out', () => {
    expect(outcomeCounts('react-defend', { late: 1, read: 8, held: 1, feint: 0 })).toEqual([
      ['Read', 8],
      ['Guard held', 1],
      ['Late', 1],
    ]);
    expect(outcomeCounts('counter-recovery', undefined)).toEqual([]);
  });

  it('next step from the most common miss; Late depends on the drill; clean runs', () => {
    expect(nextStepLine('react-defend', { read: 8, held: 1, late: 1 })).toMatch(/^One guard was already up/);
    expect(nextStepLine('react-defend', { read: 6, late: 3, held: 1 })).toMatch(/watch the hip, not the foot/);
    expect(nextStepLine('counter-recovery', { counter: 6, late: 2 })).toMatch(/during blockstun; lead kicks are fastest/);
    expect(nextStepLine('find-opening', { clean: 3, early: 3, missed: 2 })).toBe('Kicks hit the guard. Wait for the target to light.');
    expect(nextStepLine('find-opening', { sharp: 4, wrong: 1 })).toBe('Check the hint line before you kick.');
    expect(nextStepLine('counter-recovery', { counter: 4, jumped: 2, undefended: 2 })).toBe('Let them commit first. Defend, then counter.');
    expect(nextStepLine('react-defend', { read: 10 }, 2)).toBe('Clean run. Try the next tier.');
    expect(nextStepLine('react-defend', { read: 12 }, 3)).toBe('Clean run. Try the next drill.');
  });
});

describe('Steady tell ring (handoff §5)', () => {
  const STATS = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };
  function rings(drill: DrillId, tier: Tier, ticks = 1200) {
    const w = new CombatWorld(new TrainingRules(), [STATS, STATS]);
    w.skipIntro = true;
    w.resetMatch();
    w.fighters[0].x = w.fighters[1].x = 0;
    w.fighters[0].z = -0.625;
    w.fighters[1].z = 0.625;
    w.events.length = 0;
    const t = new TrainingController(activityById(drill), { tier, seed: 3 });
    const me = emptyIntent();
    const out: { k: number; phase: string }[] = [];
    for (let i = 0; i < ticks && !t.finished; i++) {
      const pi = t.partnerIntent(w);
      me.guard = t.script!.phase === 'attack';
      w.step([me, pi]);
      t.update(w);
      w.events.length = 0;
      out.push({ k: t.tellRing, phase: t.script!.phase });
    }
    return out;
  }

  it('closes from 1.9× to 1.0× over the cue, holds through startup, then ends', () => {
    const r = rings('react-defend', 1);
    const cue = r.filter((x) => x.phase === 'cue').map((x) => x.k);
    expect(cue.length).toBeGreaterThan(30);
    expect(Math.max(...cue)).toBeLessThanOrEqual(1.9);
    expect(Math.min(...cue)).toBeGreaterThanOrEqual(1);
    // Within one cue it only ever closes.
    for (let i = 1; i < r.length; i++) if (r[i].phase === 'cue' && r[i - 1].phase === 'cue') expect(r[i].k).toBeLessThanOrEqual(r[i - 1].k);
    expect(cue[0]).toBeGreaterThan(1.85);
    const attack = r.filter((x) => x.phase === 'attack').map((x) => x.k);
    expect(attack).toContain(1);
    expect(attack).toContain(-1); // gone once the attack makes contact
    expect(r.filter((x) => x.phase === 'wait').every((x) => x.k === -1)).toBe(true);
  });

  it('never at Sharp or Fight Pace, never in Find the opening', () => {
    expect(rings('react-defend', 2).every((x) => x.k === -1)).toBe(true);
    expect(rings('counter-recovery', 3).every((x) => x.k === -1)).toBe(true);
    expect(rings('find-opening', 1).every((x) => x.k === -1)).toBe(true);
    expect(rings('counter-recovery', 1).some((x) => x.k > 1)).toBe(true);
  });
});

describe('Effects ring styles (handoff §5.2)', () => {
  const ring = (fx: Effects) => (fx as unknown as { target: { visible: boolean; scale: { x: number }; material: { color: { getHexString(): string }; opacity: number } } }).target;
  const cam = { quaternion: { x: 0, y: 0, z: 0, w: 1 } } as never;

  it('core ring unchanged: yellow, pulsing, head 0.8, hides at once', () => {
    const fx = new Effects(false);
    fx.setTarget('head', 0, 0, 0);
    expect(ring(fx).material.color.getHexString()).toBe('f4d35e');
    expect(ring(fx).scale.x).toBeCloseTo(0.8);
    fx.update(0.1, cam, []);
    const a = ring(fx).material.opacity;
    fx.update(0.1, cam, []);
    expect(ring(fx).material.opacity).not.toBeCloseTo(a);
    fx.setTarget(null, 0, 0, 0);
    expect(ring(fx).visible).toBe(false);
  });

  it('opening ring: #ffe27a at 1.0, head 0.95, fades over 120 ms', () => {
    const fx = new Effects(false);
    fx.setTarget('head', 0, 0, 0, 'opening');
    fx.update(0.05, cam, []);
    expect(ring(fx).material.color.getHexString()).toBe('ffe27a');
    expect(ring(fx).material.opacity).toBe(1);
    expect(ring(fx).scale.x).toBeCloseTo(0.95);
    fx.setTarget(null, 0, 0, 0);
    fx.update(0.06, cam, []);
    expect(ring(fx).visible).toBe(true);
    expect(ring(fx).material.opacity).toBeCloseTo(0.5, 1);
    fx.update(0.07, cam, []);
    expect(ring(fx).visible).toBe(false);
  });

  it('tell ring: coral at 0.95, scaled from the body size', () => {
    const fx = new Effects(false);
    fx.setTarget('body', 0, 0, 0, 'tell', 1.9);
    fx.update(0.016, cam, []);
    expect(ring(fx).material.color.getHexString()).toBe('e07a5f');
    expect(ring(fx).material.opacity).toBeCloseTo(0.95);
    expect(ring(fx).scale.x).toBeCloseTo(1.25 * 1.9);
    fx.setTarget('body', 0, 0, 0);
    expect(ring(fx).material.color.getHexString()).toBe('f4d35e');
  });
});
