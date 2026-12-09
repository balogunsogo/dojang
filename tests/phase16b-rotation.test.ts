import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import { testStrike } from '../src/game/combat/hit';
import type { FighterStats } from '../src/game/combat/Fighter';
import { aerialLift, MOVES, startupOf } from '../src/game/combat/moves';
import { attackKeys, sampleKeys, STANCE } from '../src/game/anim/poses';
import { AIR_GRAVITY, RootLift } from '../src/game/anim/FighterAnimator';
import { ATTACK_KINDS, type AttackKind, emptyIntent, type FighterIntent, type TargetHeight } from '../src/game/input/actions';
import { InputManager } from '../src/game/input/InputManager';
import { slotKind, slotOf, TECHNIQUE_SETS } from '../src/game/input/techniqueSets';
import { decodeIntent, encodeIntent } from '../src/game/netplay/inputCodec';
import { type NetMsg, Rollback } from '../src/game/netplay/Rollback';
import { checksum, restore, snapshot } from '../src/game/netplay/snapshot';
import { CHARACTERS } from '../src/game/render/characterFactory';
import { FighterView, ROW, writeRow } from '../src/game/replay/format';
import { ArcadeRules } from '../src/game/rules/rules';
import { CompetitiveRules } from '../src/game/rules/competitive/CompetitiveRules';
import { WT_2026 } from '../src/game/rules/competitive/config';
import { isTurningTechnique } from '../src/game/rules/competitive/validation';
import { how } from '../src/game/training/Coach';
import { setActiveTechniqueSet } from '../src/game/input/techniqueSets';
import { TECHNIQUE_NAME } from '../src/game/profile/mastery';
import { coreFingerprint } from './helpers/coreFingerprint';
import golden from './fixtures/core-fingerprint-main.json';

const NEW: AttackKind[] = ['spinHook', 'tornado', 'jumpBack'];
const AERIAL: AttackKind[] = ['tornado', 'jumpBack'];
const STATS: FighterStats = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };

function makeWorld(gap = 1.0, rules: ConstructorParameters<typeof CombatWorld>[0] = ArcadeRules) {
  const w = new CombatWorld(rules, [STATS, STATS]);
  w.skipIntro = true;
  w.resetMatch();
  w.events.length = 0;
  const [a, b] = w.fighters;
  a.x = 0;
  a.z = 0;
  a.yaw = 0;
  b.x = 0;
  b.z = gap;
  b.yaw = Math.PI;
  return w;
}
const atk = (kind: AttackKind, height: TargetHeight = 'body'): FighterIntent => ({ ...emptyIntent(), attack: kind, height });
const idle = () => emptyIntent();
const heightOf = (k: AttackKind): TargetHeight => (MOVES[k].heights.includes('head') && k !== 'tornado' ? 'head' : 'body');
const atkState = (k: AttackKind, h: TargetHeight) => {
  const move = MOVES[k];
  const startup = startupOf(move, h);
  return { move, height: h, startup, total: startup + move.active + move.recovery, hasHit: false, blocked: false, impact: [...move.impact[h]] as [number, number, number], tired: false };
};

describe('Phase 16B: technique ids and data', () => {
  it('appends spinning hook, tornado and jumping back after the 16A techniques', () => {
    expect(ATTACK_KINDS.slice(0, 13)).toEqual(['punch', 'front', 'round', 'side', 'back', 'leadFront', 'leadRound', 'leadSide', 'axe', 'leadAxe', 'hook', 'push', 'twist']);
    expect(ATTACK_KINDS.slice(13, 16)).toEqual(NEW);
    for (const k of NEW) {
      expect(MOVES[k].id).toBe(k);
      expect(MOVES[k].aiWeight).toBeLessThan(0.5);
      expect(TECHNIQUE_NAME[k]).toBeTruthy();
    }
  });

  it('the original eight are unchanged (golden recording from main)', () => {
    expect(coreFingerprint()).toEqual(golden);
  });

  it('codec round-trips the new techniques in five bits', () => {
    const out = emptyIntent();
    for (const k of NEW) {
      decodeIntent(encodeIntent(atk(k, 'head')), out);
      expect(out.attack).toBe(k);
    }
    expect(encodeIntent(atk('jumpBack')) >> 20).toBe(16);
  });
});

describe('Phase 16B: turning eligibility follows the delivered rotation', () => {
  // Facing angle of the body (wrapped to ±180) sampled through startup and the active window.
  const backShown = (k: AttackKind) => {
    const a = atkState(k, MOVES[k].heights[0]);
    const keys = attackKeys(a, 'hit', 0);
    for (let t = 0; t <= a.startup + a.move.active; t += 0.5) {
      const y = ((((sampleKeys(keys, t).yaw + 180) % 360) + 360) % 360) - 180;
      if (Math.abs(y) >= 150) return true;
    }
    return false;
  };

  it('a technique is a turning kick exactly when its animation turns the back to the opponent before contact', () => {
    for (const k of ATTACK_KINDS) {
      expect(backShown(k), k).toBe(MOVES[k].turning);
      expect(isTurningTechnique(MOVES[k], WT_2026), k).toBe(MOVES[k].turning);
    }
  });

  it('the spins complete: recovery ends a full clockwise turn later, facing the opponent', () => {
    for (const k of NEW) {
      const a = atkState(k, MOVES[k].heights[0]);
      for (const o of ['hit', 'blocked', 'whiff'] as const) {
        const end = sampleKeys(attackKeys(a, o, 5), a.total);
        expect(end.yaw, `${k} ${o}`).toBeCloseTo(STANCE.yaw - 360, 6);
      }
      // Monotonic clockwise turn through startup and the active window (no snapping back).
      const keys = attackKeys(a, 'hit', 0);
      let prev = STANCE.yaw;
      for (let t = 1; t <= a.startup + a.move.active; t++) {
        const y = sampleKeys(keys, t).yaw;
        expect(y, `${k} t${t}`).toBeLessThanOrEqual(prev + 1e-6);
        prev = y;
      }
    }
  });

  it('competitive scores turning trunk 4 and turning head 6 for the new techniques', () => {
    const cases: [AttackKind, TargetHeight, number][] = [
      ['tornado', 'body', 4],
      ['jumpBack', 'body', 4],
      ['tornado', 'head', 6],
      ['spinHook', 'head', 6],
    ];
    for (const [k, h, pts] of cases) {
      const w = makeWorld(k === 'spinHook' ? 0.9 : 1.05, new CompetitiveRules({ roundSeconds: 60 }));
      const hits: { points: number; valid?: boolean; turning?: boolean; zone: string }[] = [];
      for (let t = 0; t < 60; t++) {
        w.events.length = 0;
        w.step([t === 0 ? atk(k, h) : idle(), idle()]);
        for (const e of w.events) if (e.type === 'hit') hits.push(e);
      }
      expect(hits.length, k).toBe(1);
      expect(hits[0].zone, k).toBe(h);
      expect(hits[0].turning, k).toBe(true);
      expect(hits[0].valid, k).toBe(true);
      expect(hits[0].points, `${k} ${h}`).toBe(pts);
    }
  });
});

describe('Phase 16B: aerial model', () => {
  it('lift is a fixed parabola of the attack tick: zero on the mat, positive only between takeoff and landing', () => {
    for (const k of AERIAL) {
      const m = MOVES[k];
      const S = startupOf(m, 'body');
      const air = m.aerial!;
      expect(aerialLift(m, S, S - air.takeoff)).toBe(0);
      expect(aerialLift(m, S, S + air.land)).toBe(0);
      expect(aerialLift(m, S, (2 * S - air.takeoff + air.land) / 2)).toBeCloseTo(air.lift, 9);
      for (let t = S - air.takeoff + 1; t < S + air.land; t++) expect(aerialLift(m, S, t)).toBeGreaterThan(0);
      // Airborne through the whole active window, so the kick is delivered in the air.
      for (let t = S; t <= S + m.active; t++) expect(aerialLift(m, S, t)).toBeGreaterThan(0.15);
      expect(aerialLift(MOVES.back, 17, 18)).toBe(0);
    }
  });

  it('the fighter rises and lands on the planned ticks and travels only while airborne (no sliding)', () => {
    for (const k of AERIAL) {
      const w = makeWorld(3);
      const f = w.fighters[0];
      const m = MOVES[k];
      const S = startupOf(m, 'body');
      w.step([atk(k), idle()]);
      const zs: number[] = [];
      const lifts: number[] = [];
      for (let t = 1; t < S + m.active + m.recovery; t++) {
        lifts[f.stateTick] = f.lift;
        zs[f.stateTick] = f.z;
        w.step([idle(), idle()]);
      }
      const t0 = S - m.aerial!.takeoff;
      const t1 = S + m.aerial!.land;
      // Grounded before takeoff and after landing: no travel.
      for (let t = 2; t < t0; t++) expect(Math.abs(zs[t] - zs[1]), `${k} pre t${t}`).toBeLessThan(1e-6);
      for (let t = t1 + 1; t < zs.length - 1; t++) expect(Math.abs(zs[t] - zs[t1]), `${k} post t${t}`).toBeLessThan(1e-6);
      expect(zs[t1] - zs[t0]).toBeGreaterThan(m.advance * 0.6);
      expect(lifts[t0 - 1]).toBe(0);
      expect(lifts[t1 + 1]).toBe(0);
      expect(Math.max(...lifts.filter((x) => x !== undefined))).toBeGreaterThan(0.25);
    }
  });

  it('the strike point rises with the root, so the airborne kick meets the trunk', () => {
    const w = makeWorld(1.05);
    const f = w.fighters[0];
    w.step([atk('tornado'), idle()]);
    for (let t = 0; t < startupOf(MOVES.tornado, 'body'); t++) w.step([idle(), idle()]);
    const p = f.strikePoint(1);
    expect(p[1]).toBeCloseTo(MOVES.tornado.impact.body[1] + aerialLift(MOVES.tornado, f.attack!.startup, f.attack!.startup + MOVES.tornado.active), 9);
    expect(p[1]).toBeGreaterThan(1.0);
    expect(p[1]).toBeLessThan(1.25);
  });

  it('an airborne fighter\'s hurt volumes rise with the jump (sim passes the lift to the hit test)', () => {
    // A strike at the bottom of the trunk protector touches it on the mat but passes under it 0.3 m up.
    const p0: [number, number, number] = [0, 0.8, -0.5];
    const p1: [number, number, number] = [0, 0.8, -0.05];
    expect(testStrike(p0, p1, 0.12, 0, 0, 0)).toBe('body');
    expect(testStrike(p0, p1, 0.12, 0, 0, 0.3)).toBeNull();
    // And a head-height strike that misses a grounded head meets a jumping one.
    const h0: [number, number, number] = [0, 1.95, -0.5];
    const h1: [number, number, number] = [0, 1.95, 0.5];
    expect(testStrike(h0, h1, 0.12, 0, 0, 0)).toBeNull();
    expect(testStrike(h0, h1, 0.12, 0, 0, 0.3)).toBe('head');
  });

  it('no steering while airborne', () => {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const m = MOVES.tornado;
    const S = startupOf(m, 'body');
    w.step([atk('tornado'), idle()]);
    while (f.stateTick < S - m.aerial!.takeoff + 1) w.step([idle(), idle()]);
    const yaw = f.yaw;
    w.fighters[1].x = 2.5; // the opponent moves to the side mid-jump
    let airborne = 0;
    for (;;) {
      w.step([idle(), idle()]);
      if (f.lift <= 0) break;
      airborne++;
      expect(f.yaw).toBeCloseTo(yaw, 9);
    }
    expect(airborne).toBeGreaterThan(10);
    // Steering resumes on landing.
    for (let t = 0; t < 10; t++) w.step([idle(), idle()]);
    expect(Math.abs(f.yaw - yaw)).toBeGreaterThan(0.05);
  });
});

describe('Phase 16B: rendered root height follows the simulation', () => {
  const R = 1 / 120; // a 120 Hz display: two render frames per tick
  /** Drive a fighter through an aerial attack, sampling the rendered root at alpha 0 and 0.5. */
  function render(k: AttackKind) {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const m = MOVES[k];
    const S = startupOf(m, 'body');
    const root = new RootLift();
    const rows: { tick: number; alpha: number; y: number; want: number; sim: number }[] = [];
    w.step([atk(k), idle()]);
    while (f.state === 'attack') {
      for (const alpha of [0, 0.5]) {
        const y = root.step(f, alpha, R);
        rows.push({ tick: f.stateTick, alpha, y, want: aerialLift(m, f.attack!.startup, f.stateTick + alpha), sim: f.lift });
      }
      w.step([idle(), idle()]);
    }
    return { rows, S, air: m.aerial!, root, f };
  }

  for (const k of AERIAL) {
    it(`${k}: takeoff, apex, descent and landing match aerialLift exactly`, () => {
      const { rows, S, air } = render(k);
      const t0 = S - air.takeoff;
      const t1 = S + air.land;
      for (const r of rows) expect(r.y, `${k} t${r.tick}+${r.alpha}`).toBe(r.want);
      // On ticks the rendered root equals the simulation's lift.
      for (const r of rows.filter((x) => x.alpha === 0)) expect(r.y).toBe(r.sim);
      // Takeoff: on the mat through t0, off it right after.
      expect(rows.find((r) => r.tick === t0 && r.alpha === 0)!.y).toBe(0);
      expect(rows.find((r) => r.tick === t0 && r.alpha === 0.5)!.y).toBeGreaterThan(0);
      // Apex: the full planned height at the midpoint.
      expect(Math.max(...rows.map((r) => r.y))).toBeCloseTo(air.lift, 9);
      // Descent: strictly falling on the curve after the apex, with no gravity lag.
      const down = rows.filter((r) => r.tick + r.alpha > (t0 + t1) / 2 && r.tick < t1);
      expect(down.length).toBeGreaterThan(8);
      for (let i = 1; i < down.length; i++) expect(down[i].y).toBeLessThan(down[i - 1].y);
      // Landing: back on the mat on the simulation's landing tick and every frame after.
      for (const r of rows.filter((x) => x.tick >= t1)) expect(r.y, `${k} landed t${r.tick}`).toBe(0);
    });
  }

  it('lands with the simulation even at low frame rates (large dt)', () => {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const root = new RootLift();
    w.step([atk('tornado'), idle()]);
    while (f.state === 'attack') {
      expect(root.step(f, 0, 1 / 20)).toBe(f.lift);
      w.step([idle(), idle()]);
    }
  });

  it('an attack interrupted mid-air falls under gravity to the mat', () => {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const root = new RootLift();
    w.step([atk('tornado'), idle()]);
    while (f.lift < 0.25) {
      root.step(f, 0, 1 / 60);
      w.step([idle(), idle()]);
    }
    const y0 = root.step(f, 0, 1 / 60);
    expect(y0).toBeGreaterThan(0.25);
    // Interrupted: the fighter is in hit-stun, no attack.
    const hit = { state: 'hitstun' as const, attack: null, stateTick: 1 };
    const ys: number[] = [];
    let t = 0;
    while (root.step(hit, 0, 1 / 60) > 0 && t < 120) {
      ys.push(root.y);
      t++;
    }
    // Continuous (no snap to the mat) and accelerating.
    expect(y0 - ys[0]).toBeLessThan(0.01);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThan(ys[i - 1]);
    expect(ys[0] - ys[1]).toBeLessThan(ys[ys.length - 2] - ys[ys.length - 1]);
    // Free fall from y0 takes sqrt(2*y0/g).
    expect(t / 60).toBeCloseTo(Math.sqrt((2 * y0) / AIR_GRAVITY), 1);
    expect(root.y).toBe(0);
    expect(root.vy).toBe(0);
    // A grounded fighter stays on the mat.
    expect(root.step(hit, 0, 1 / 60)).toBe(0);
  });

  it('a real hit mid-air hands over to the fall, then the next jump follows the curve again', () => {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const root = new RootLift();
    w.step([atk('jumpBack'), idle()]);
    while (f.lift < 0.2) {
      root.step(f, 0, 1 / 60);
      w.step([idle(), idle()]);
    }
    root.step(f, 0, 1 / 60);
    f.receiveHit(20, 0, 0, { zone: 'body', heavy: false, fromYaw: Math.PI, kind: 'round', side: 0 });
    expect(f.state).not.toBe('attack');
    expect(f.lift).toBe(0);
    const y = root.step(f, 0, 1 / 60);
    expect(y).toBeGreaterThan(0.15); // falls rather than snapping to the sim's 0
    for (let i = 0; i < 60 && f.state !== 'idle'; i++) {
      w.step([idle(), idle()]);
      root.step(f, 0, 1 / 60);
    }
    expect(root.y).toBe(0);
  });

  it('replay rows drive the rendered root exactly as the live match does', () => {
    for (const k of AERIAL) {
      const w = makeWorld(1.05);
      const v = new FighterView(0);
      const row = new Float32Array(ROW);
      const live = new RootLift();
      const replay = new RootLift();
      for (let t = 0; t < 70; t++) {
        w.step([t === 0 ? atk(k) : idle(), idle()]);
        writeRow(row, 0, w);
        v.read(row, 0);
        const a = live.step(w.fighters[0], 0, 1 / 60);
        const b = replay.step(v as never, 0, 1 / 60);
        expect(b, `${k} t${t}`).toBeCloseTo(a, 6);
      }
    }
  });
});

describe('Phase 16B: contact, block and whiff', () => {
  for (const k of NEW) {
    it(`${k} lands once in range in its active window, is blocked from the front and whiffs out of range`, () => {
      const h = heightOf(k);
      const gap = k === 'spinHook' ? 0.9 : 1.05;
      const run = (g: number, guard: boolean) => {
        const w = makeWorld(g);
        const types: [string, number][] = [];
        for (let t = 0; t < 70; t++) {
          w.events.length = 0;
          w.step([t === 0 ? atk(k, h) : idle(), guard ? { ...emptyIntent(), guard: true } : idle()]);
          for (const e of w.events) types.push([e.type, t]);
        }
        return types;
      };
      const hit = run(gap, false).filter(([e]) => e === 'hit');
      expect(hit.length).toBe(1);
      const S = startupOf(MOVES[k], h);
      expect(hit[0][1]).toBeGreaterThanOrEqual(S - 1);
      expect(hit[0][1]).toBeLessThan(S + MOVES[k].active + 1);
      expect(run(gap, true).map(([e]) => e)).toContain('block');
      const far = run(3, false).map(([e]) => e);
      expect(far).toContain('whiff');
      expect(far).not.toContain('hit');
    });
  }

  it('the spinning hook sweeps laterally across the head from the attacker\'s left to right', () => {
    const w = makeWorld(0.9);
    const f = w.fighters[0];
    w.step([atk('spinHook', 'head'), idle()]);
    for (let t = 0; t < startupOf(MOVES.spinHook, 'head'); t++) w.step([idle(), idle()]);
    const xs = [0, 0.25, 0.5, 0.75, 1].map((p) => f.strikePoint(p)[0] - f.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeLessThan(xs[i - 1]);
    expect(xs[0] - xs[4]).toBeGreaterThan(0.7);
  });
});

describe('Phase 16B: replay and rollback', () => {
  it('replay rows restore the attack, the lift and the hit reaction of every new technique', () => {
    for (const k of NEW) {
      const w = makeWorld(k === 'spinHook' ? 0.9 : 1.05);
      const v = new FighterView(0);
      const d = new FighterView(1);
      const row = new Float32Array(ROW);
      let reaction = false;
      for (let t = 0; t < 70; t++) {
        w.step([t === 0 ? atk(k, heightOf(k)) : idle(), idle()]);
        writeRow(row, 0, w);
        v.read(row, 0);
        d.read(row, 0);
        expect(v.lift, `${k} t${t}`).toBeCloseTo(w.fighters[0].lift, 6);
        if (v.attack) expect(v.attack.move.id).toBe(k);
        if (d.hitReaction?.kind === k) reaction = true;
      }
      expect(reaction, k).toBe(true);
    }
  });

  it('snapshot and restore mid-air reproduce the jump exactly', () => {
    const w = makeWorld(1.05);
    w.step([atk('tornado'), idle()]);
    for (let t = 0; t < 14; t++) w.step([idle(), idle()]);
    expect(w.fighters[0].lift).toBeGreaterThan(0);
    const snap = snapshot(w);
    const trace = () => {
      const out: number[] = [];
      for (let t = 0; t < 30; t++) {
        w.step([idle(), idle()]);
        out.push(w.fighters[0].lift, w.fighters[0].z, w.fighters[1].health);
      }
      return out;
    };
    const first = trace();
    restore(w, snap);
    expect(trace()).toEqual(first);
  });

  it('two rollback peers throwing the new techniques over a lossy link end identical', () => {
    let seed = 5;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    let now = 0;
    const queue: { at: number; to: 0 | 1; m: NetMsg }[] = [];
    const link = (to: 0 | 1) => (m: NetMsg) => {
      if (rand() < 0.1) return;
      queue.push({ at: now + 50 + rand() * 60, to, m: JSON.parse(JSON.stringify(m)) });
    };
    const world = () => new CombatWorld(new CompetitiveRules({ roundSeconds: 60 }), [CHARACTERS.jae.stats, CHARACTERS.hana.stats]);
    const w = [world(), world()];
    const rb = [new Rollback(w[0], 0, link(1), { host: true }), new Rollback(w[1], 1, link(0), { host: false })];
    const script = (i: 0 | 1, f: number): FighterIntent => {
      const it = emptyIntent();
      const phase = (f + i * 23) % 70;
      if (phase === 0) {
        it.attack = NEW[Math.floor((f + i * 41) / 70) % NEW.length];
        it.height = (f / 70) % 2 ? 'head' : 'body';
      } else if (phase < 25) it.moveZ = i ? -0.6 : 0.6;
      else if (phase > 50 && phase < 58) it.guard = true;
      return it;
    };
    const END = 60 * 30;
    let aerialFrames = 0;
    while (rb[0].frame < END || rb[1].frame < END) {
      now += 1000 / 60;
      for (const q of queue.filter((q) => q.at <= now)) rb[q.to].receive(q.m);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > now));
      for (const i of [0, 1] as const) {
        if (rb[i].frame >= END) continue;
        rb[i].tick(script(i, rb[i].frame));
        rb[i].flush();
        rb[i].events.length = 0;
        if (w[i].fighters[i].lift > 0) aerialFrames++;
      }
    }
    for (const q of queue) rb[q.to].receive(q.m);
    rb[0].settle();
    rb[1].settle();
    expect(rb[0].confirmed && rb[1].confirmed).toBe(true);
    expect(rb[0].rollbacks + rb[1].rollbacks).toBeGreaterThan(10);
    expect(aerialFrames).toBeGreaterThan(100);
    expect(checksum(snapshot(w[0]))).toBe(checksum(snapshot(w[1])));
    expect(rb[1].desyncs).toBe(0);
  });
});

describe('Phase 16B: Rotation technique set', () => {
  it('puts all three on rear-leg slots, keeps the roundhouse and Core lead-leg kicks; Core and Precision unchanged', () => {
    expect(TECHNIQUE_SETS.rotation.slots).toEqual({ front: 'tornado', round: 'round', side: 'spinHook', back: 'jumpBack', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' });
    expect(TECHNIQUE_SETS.core.slots).toEqual({ front: 'front', round: 'round', side: 'side', back: 'back', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' });
    expect(TECHNIQUE_SETS.precision.slots).toEqual({ front: 'axe', round: 'round', side: 'hook', back: 'twist', leadFront: 'push', leadRound: 'leadRound', leadSide: 'leadAxe' });
    for (const k of NEW) expect(slotOf('rotation', k)).not.toBeNull();
    expect(slotKind('rotation', 'side')).toBe('spinHook');
  });

  it('keyboard, gamepad and touch slots throw the Rotation techniques', () => {
    const im = new InputManager({ pointer: false });
    im.techniqueSet = 'rotation';
    const take = (slot: string) => {
      im.press(slot);
      const a = im.poll().attack;
      im.consumeEdges();
      return a;
    };
    // press() is the shared entry for keys, gamepad buttons and touch buttons.
    expect(take('front')).toBe('tornado');
    expect(take('side')).toBe('spinHook');
    expect(take('back')).toBe('jumpBack');
    expect(take('leadFront')).toBe('leadFront');
  });

  it('coach hints name the Rotation slot', () => {
    setActiveTechniqueSet('rotation');
    expect(how('tornado', 'keyboard')).toBe('press K');
    expect(how('jumpBack', 'gamepad')).toMatch(/RB|R1/);
    expect(how('spinHook', 'classic')).toBe('tap S·Hook');
    setActiveTechniqueSet('core');
    expect(how('tornado', 'keyboard')).toMatch(/Rotation/);
  });
});
