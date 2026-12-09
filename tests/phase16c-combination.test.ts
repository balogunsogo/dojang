import { describe, expect, it } from 'vitest';
import { AIController, AI_PROFILES, reachOf } from '../src/game/ai/AIController';
import { attackFrameSouthpaw, attackKeys, mirrorPose, sampleKeys, STANCE } from '../src/game/anim/poses';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import type { FighterStats } from '../src/game/combat/Fighter';
import { MOVES, resolveHeight, staminaCost, startupOf } from '../src/game/combat/moves';
import { ATTACK_KINDS, type AttackKind, emptyIntent, type FighterIntent, type TargetHeight } from '../src/game/input/actions';
import { InputManager } from '../src/game/input/InputManager';
import { setActiveTechniqueSet, slotKind, slotOf, TECHNIQUE_SET_IDS, TECHNIQUE_SETS } from '../src/game/input/techniqueSets';
import { decodeIntent, encodeIntent } from '../src/game/netplay/inputCodec';
import { type NetMsg, Rollback } from '../src/game/netplay/Rollback';
import { checksum, restore, snapshot } from '../src/game/netplay/snapshot';
import { TECHNIQUE_NAME } from '../src/game/profile/mastery';
import { CHARACTERS } from '../src/game/render/characterFactory';
import { FighterView, ROW, writeRow } from '../src/game/replay/format';
import { scoreHit } from '../src/game/replay/highlights';
import { CompetitiveRules } from '../src/game/rules/competitive/CompetitiveRules';
import { WT_2026 } from '../src/game/rules/competitive/config';
import { isTurningTechnique } from '../src/game/rules/competitive/validation';
import { ArcadeRules } from '../src/game/rules/rules';
import { how } from '../src/game/training/Coach';
import { coreFingerprint } from './helpers/coreFingerprint';
import golden from './fixtures/core-fingerprint-main.json';

const NEW: AttackKind[] = ['questionMark', 'switchRound', 'skipCut', 'doubleRound'];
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
const guard = () => ({ ...emptyIntent(), guard: true });
const atkState = (k: AttackKind, h: TargetHeight) => {
  const move = MOVES[k];
  const height = resolveHeight(move, h);
  const startup = startupOf(move, height);
  return { move, height, startup, total: startup + move.active + move.recovery, hasHit: false, blocked: false, impact: [...move.impact[height]] as [number, number, number], tired: false };
};
type Ev = CombatWorld['events'][number];
/** Run a scripted exchange: attacker presses on the given ticks; returns the events with their tick. */
function run(presses: Record<number, FighterIntent> | ((t: number, w: CombatWorld) => FighterIntent | undefined), gap: number, n = 80, def: (t: number) => FighterIntent = idle, rules?: ConstructorParameters<typeof CombatWorld>[0]) {
  const w = makeWorld(gap, rules);
  const evs: { t: number; e: Ev }[] = [];
  for (let t = 0; t < n; t++) {
    w.events.length = 0;
    const p = typeof presses === 'function' ? presses(t, w) : presses[t];
    w.step([p ?? idle(), def(t)]);
    for (const e of w.events) evs.push({ t, e });
  }
  return { w, evs, of: (type: string) => evs.filter((x) => x.e.type === type) };
}
/**
 * Double roundhouse script: the first press at tick 0, the second when the
 * first kick (fighter 0's current attack, `after`) reaches stateTick `k`
 * outside hitstop, i.e. the press the fighter processes on its attack tick k.
 */
function pair(k: number, height: TargetHeight = 'body', after: AttackKind = 'round', first: AttackKind = 'doubleRound') {
  let done = false;
  return (t: number, w: CombatWorld) => {
    if (t === 0) return atk(first);
    const f = w.fighters[0];
    if (!done && w.hitstop === 0 && f.attack?.move.id === after && f.stateTick === k - 1) {
      done = true;
      return atk('doubleRound', height);
    }
    return undefined;
  };
}

describe('Phase 16C: ids and data', () => {
  it('appends the four techniques after 16B; the original eight are unchanged', () => {
    expect(ATTACK_KINDS.slice(13, 16)).toEqual(['spinHook', 'tornado', 'jumpBack']);
    expect(ATTACK_KINDS.slice(16)).toEqual(NEW);
    for (const k of NEW) {
      expect(MOVES[k].id).toBe(k);
      expect(TECHNIQUE_NAME[k]).toBeTruthy();
      expect(MOVES[k].aiWeight).toBeLessThan(1);
    }
    expect(coreFingerprint()).toEqual(golden);
  });

  it('codec round-trips all four in five bits', () => {
    const out = emptyIntent();
    for (const k of NEW) {
      decodeIntent(encodeIntent(atk(k, 'head')), out);
      expect(out.attack).toBe(k);
    }
    expect(encodeIntent(atk('doubleRound')) >> 20).toBe(20);
  });

  it('none of them is a turning technique (no automatic bonus)', () => {
    for (const k of NEW) {
      expect(MOVES[k].turning).toBe(false);
      expect(isTurningTechnique(MOVES[k], WT_2026)).toBe(false);
    }
  });

  it('the animated striking foot is at the scored impact at the end of the active window', () => {
    for (const k of NEW) {
      for (const h of MOVES[k].heights) {
        const a = atkState(k, h);
        const p = sampleKeys(attackKeys(a, 'hit', 0), a.startup + a.move.active);
        const limb = a.move.limb === 'leadFoot' ? p.lLeg : p.rLeg;
        const d = Math.hypot(limb.p[0] - a.impact[0], limb.p[1] - a.impact[1], limb.p[2] - a.impact[2]);
        expect(d, `${k} ${h}`).toBeLessThan(0.16);
      }
    }
  });
});

describe('Phase 16C: question-mark kick', () => {
  it('reads as a front kick until six ticks before the active window, then as itself', () => {
    const w = makeWorld(1.0);
    const f = w.fighters[0];
    w.step([atk('questionMark', 'head'), idle()]);
    const S = startupOf(MOVES.questionMark, 'head');
    const seen: (AttackKind | null)[] = [];
    while (f.state === 'attack' && f.stateTick <= S) {
      seen[f.stateTick] = f.telegraph;
      w.step([idle(), idle()]);
    }
    for (let t = 0; t < S - 6; t++) expect(seen[t], `t${t}`).toBe('front');
    for (let t = S - 6; t <= S; t++) expect(seen[t], `t${t}`).toBe('questionMark');
    expect(resolveHeight(MOVES.questionMark, 'body')).toBe('head');
  });

  it('the foot comes over the top and down across the head, never through the trunk', () => {
    const w = makeWorld(1.0);
    const f = w.fighters[0];
    w.step([atk('questionMark', 'head'), idle()]);
    for (let t = 0; t < startupOf(MOVES.questionMark, 'head'); t++) w.step([idle(), idle()]);
    const pts = [0, 0.25, 0.5, 0.75, 1].map((p) => {
      const q = f.strikePoint(p);
      return [q[0] - f.x, q[1], q[2] - f.z];
    });
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i][1]).toBeLessThanOrEqual(pts[i - 1][1] + 1e-9); // descending
      expect(pts[i][2]).toBeGreaterThanOrEqual(pts[i - 1][2] - 1e-9); // towards the target
    }
    expect(pts[0][1]).toBeGreaterThan(1.75);
    for (const p of pts) expect(p[1]).toBeGreaterThan(1.45);
    // Arrives from the attacker's right (a rear-leg roundhouse line).
    expect(pts[0][0]).toBeLessThan(pts[4][0] - 0.15);
    // The keyframes show a front-kick chamber during the tell.
    const a = atkState('questionMark', 'head');
    const front = atkState('front', 'body');
    const tell = sampleKeys(attackKeys(a, 'pending', 0), a.startup * 0.42);
    const real = sampleKeys(attackKeys(front, 'pending', 0), front.startup * 0.68);
    expect(Math.abs(tell.yaw - real.yaw)).toBeLessThan(10);
    expect(Math.abs(tell.rLeg.p[0] - real.rLeg.p[0])).toBeLessThan(0.05);
  });

  it('lands once on the head in its window and is blocked by a held guard', () => {
    const S = startupOf(MOVES.questionMark, 'head');
    const hit = run({ 0: atk('questionMark', 'head') }, 1.0).of('hit');
    expect(hit.length).toBe(1);
    expect((hit[0].e as { zone: string }).zone).toBe('head');
    expect(hit[0].t).toBeGreaterThanOrEqual(S);
    expect(hit[0].t).toBeLessThan(S + MOVES.questionMark.active + 1);
    expect(run({ 0: atk('questionMark', 'head') }, 1.0, 60, guard).of('block').length).toBe(1);
    expect(run({ 0: atk('questionMark', 'head') }, 2.4).of('whiff').length).toBe(1);
  });

  it('the feint is mechanical: a reading AI stop-kicks an honest slow kick but not the question mark', () => {
    // A defender that always reads and always prefers a stop-kick when one can land first.
    const stopKicks = (k: AttackKind, h: TargetHeight) => {
      const w = makeWorld(1.0);
      const [a, b] = w.fighters;
      const ai = new AIController('hard', 1);
      ai.profile = { ...AI_PROFILES.hard, read: 1, guard: 1, evade: 0, stopKick: 1, anticipate: 0, aggression: -9 };
      const evs: Ev[] = [];
      for (let t = 0; t < 60; t++) {
        w.events.length = 0;
        const it = ai.think(w, b, a);
        w.step([t === 20 ? atk(k, h) : idle(), { ...it, moveX: 0, moveZ: 0, dash: false }]);
        evs.push(...w.events);
      }
      return { stops: ai.stats.stopKicks, countered: evs.some((e) => e.type === 'hit' && e.attacker === 1) };
    };
    // Slow, honest kicks (startup 18-19) are seen coming and stop-kicked.
    expect(stopKicks('jumpBack', 'body')).toEqual({ stops: 1, countered: true });
    expect(stopKicks('spinHook', 'head')).toEqual({ stops: 1, countered: true });
    // The question mark (startup 17) reads as a front kick: no time to stop-kick, so it guards.
    expect(stopKicks('questionMark', 'head')).toEqual({ stops: 0, countered: false });
  });

  it('counterplay: a lead roundhouse thrown on the late clue counter-hits it', () => {
    const r = run({ 0: atk('questionMark', 'head') }, 1.0, 60, (t) => (t === 8 ? atk('leadRound') : idle()));
    const hits = r.of('hit').map((x) => x.e as Extract<Ev, { type: 'hit' }>);
    expect(hits.length).toBe(1);
    expect(hits[0].attacker).toBe(1);
    expect(hits[0].counter).toBe(true);
  });
});

describe('Phase 16C: switch roundhouse', () => {
  it('the feet swap on the switch tick and the fighter finishes in the other stance', () => {
    for (const start of ['orthodox', 'southpaw'] as const) {
      const w = makeWorld(1.05);
      const f = w.fighters[0];
      f.stance = start;
      w.step([atk('switchRound'), idle()]);
      const sw = MOVES.switchRound.switchAt!;
      const stances: string[] = [];
      while (f.state === 'attack') {
        stances[f.stateTick] = f.stance;
        w.step([idle(), idle()]);
      }
      for (let t = 0; t < sw; t++) expect(stances[t]).toBe(start);
      for (let t = sw; t < stances.length; t++) expect(stances[t]).not.toBe(start);
      expect(f.stance).not.toBe(start);
    }
  });

  it('reads as footwork (no attack) until the kick starts; the new rear leg kicks', () => {
    const w = makeWorld(1.05);
    const f = w.fighters[0];
    w.step([atk('switchRound'), idle()]);
    expect(f.telegraph).toBeNull();
    while (f.stateTick < startupOf(MOVES.switchRound, 'body')) w.step([idle(), idle()]);
    expect(f.telegraph).toBe('switchRound');
    // Southpaw now: the chamber is on the (new) rear-leg side, mirrored from an orthodox roundhouse.
    expect(f.stance).toBe('southpaw');
    const p = f.strikePoint(0);
    expect(p[0] - f.x).toBeCloseTo(-MOVES.switchRound.chamber[0], 6);
  });

  it('lands once, ordinary points in Competitive (2 trunk, 3 head), reaction from the new rear side', () => {
    for (const [h, pts] of [
      ['body', 2],
      ['head', 3],
    ] as const) {
      const r = run({ 0: atk('switchRound', h) }, 1.05, 60, idle, new CompetitiveRules({ roundSeconds: 60 }));
      const hits = r.of('hit').map((x) => x.e as Extract<Ev, { type: 'hit' }>);
      expect(hits.length).toBe(1);
      expect(hits[0].zone).toBe(h);
      expect(hits[0].valid).toBe(true);
      expect(hits[0].turning).toBe(false);
      expect(hits[0].points).toBe(pts);
    }
    const r = run({ 0: atk('switchRound') }, 1.05, 18);
    // Southpaw after the switch: a rear-leg roundhouse arrives from the defender's right (side = mirror = -1).
    expect(r.w.fighters[1].hitReaction?.side).toBe(-1);
  });

  it('the animation frame never changes mid-technique and starts and ends in a real stance', () => {
    const a = atkState('switchRound', 'body');
    const keys = attackKeys(a, 'hit', 0);
    for (const start of ['orthodox', 'southpaw'] as const) {
      const end = start === 'orthodox' ? 'southpaw' : 'orthodox';
      const frames = new Set<boolean>();
      for (let t = 0; t <= a.total; t++) frames.add(attackFrameSouthpaw(t < a.move.switchAt! ? start : end, a.move, t));
      expect(frames.size).toBe(1);
      const south = [...frames][0];
      const show = (t: number) => {
        const p = sampleKeys(keys, t);
        return south ? mirrorPose(p) : p;
      };
      // Starts in the stance it was thrown from, ends in the other one.
      const from = start === 'orthodox' ? STANCE : mirrorPose(STANCE);
      const to = end === 'orthodox' ? STANCE : mirrorPose(STANCE);
      expect(show(0).lLeg.p).toEqual(from.lLeg.p);
      expect(show(0).rLeg.p).toEqual(from.rLeg.p);
      expect(show(a.total).lLeg.p).toEqual(to.lLeg.p);
      expect(show(a.total).rLeg.p).toEqual(to.rLeg.p);
    }
    // Feet just off the mat as they pass each other on the switch tick.
    const mid = sampleKeys(keys, a.move.switchAt!);
    expect(mid.lLeg.p[1]).toBeGreaterThan(STANCE.lLeg.p[1] + 0.03);
    expect(mid.rLeg.p[1]).toBeGreaterThan(STANCE.rLeg.p[1] + 0.03);
    // Original techniques keep the stance frame.
    expect(attackFrameSouthpaw('southpaw', MOVES.round, 3)).toBe(true);
    expect(attackFrameSouthpaw('orthodox', MOVES.round, 3)).toBe(false);
  });
});

describe('Phase 16C: skipping cut kick', () => {
  it('travels only during the skip, lands before the strike and plants for the kick', () => {
    const w = makeWorld(3);
    const f = w.fighters[0];
    const m = MOVES.skipCut;
    const S = startupOf(m, 'body');
    const t0 = S - m.aerial!.takeoff;
    const t1 = S + m.aerial!.land;
    expect(t1).toBeLessThan(S);
    w.step([atk('skipCut'), idle()]);
    const z: number[] = [];
    const lift: number[] = [];
    while (f.state === 'attack') {
      z[f.stateTick] = f.z;
      lift[f.stateTick] = f.lift;
      w.step([idle(), idle()]);
    }
    for (let t = 1; t < t0; t++) expect(z[t]).toBeCloseTo(z[0], 9);
    for (let t = t1 + 1; t < z.length; t++) expect(Math.abs(z[t] - z[t1]), `t${t}`).toBeLessThan(1e-6);
    expect(z[t1] - z[0]).toBeCloseTo(m.advance, 6);
    // Never faster than a dash (no teleport into range).
    for (let t = 1; t < z.length; t++) expect((z[t] - z[t - 1]) * 60).toBeLessThan(5.4);
    for (let t = S; t < z.length; t++) expect(lift[t]).toBe(0);
    expect(Math.max(...lift)).toBeGreaterThan(0.04);
  });

  it('reaches a target a cut kick cannot, and still whiffs from too far', () => {
    expect(run({ 0: atk('leadSide') }, 1.75).of('hit').length).toBe(0);
    const hit = run({ 0: atk('skipCut') }, 1.75).of('hit');
    expect(hit.length).toBe(1);
    expect(run({ 0: atk('skipCut') }, 2.5).of('whiff').length).toBe(1);
    // The AI knows the skip's reach includes its travel.
    expect(reachOf(MOVES.skipCut)).toBeCloseTo(reachOf(MOVES.leadSide) + MOVES.skipCut.advance, 6);
    expect(reachOf(MOVES.tornado)).toBeCloseTo(MOVES.tornado.impact.body[2] + MOVES.tornado.radius + 0.2, 9);
  });

  it('a defender who steps back as the skip starts is out of range (counterplay)', () => {
    const back = (t: number) => (t >= 2 && t < 14 ? { ...emptyIntent(), dash: t === 2, moveZ: 1 } : idle());
    const r = run({ 0: atk('skipCut') }, 1.6, 60, back);
    expect(r.of('hit').length).toBe(0);
    expect(r.of('whiff').length).toBe(1);
  });
});

describe('Phase 16C: double roundhouse', () => {
  const S1 = startupOf(MOVES.round, 'body');
  const end1 = S1 + MOVES.round.active;
  const attacks = (r: ReturnType<typeof run>) => r.of('attack').map((x) => (x.e as Extract<Ev, { type: 'attack' }>).move.id);
  const hitsOf = (r: ReturnType<typeof run>) => r.of('hit').map((x) => x.e as Extract<Ev, { type: 'hit' }>);

  it('a lone press throws one ordinary roundhouse', () => {
    const r = run({ 0: atk('doubleRound') }, 1.05);
    expect(attacks(r)).toEqual(['round']);
    expect(hitsOf(r).map((h) => h.move.id)).toEqual(['round']);
  });

  it('a timed second press throws a second kick: two attacks, two hits, each counted once', () => {
    const r = run(pair(end1 - 3, 'head'), 1.05);
    expect(attacks(r)).toEqual(['round', 'doubleRound']);
    const hits = hitsOf(r);
    expect(hits.map((h) => [h.move.id, h.zone])).toEqual([
      ['round', 'body'],
      ['doubleRound', 'head'],
    ]);
    // Two different attacks (serials) and the stance has switched.
    expect(r.w.fighters[0].attackSerial).toBe(2);
    expect(r.w.fighters[0].stance).toBe('southpaw');
  });

  it('a press made during the first kick\'s hitstop (as it lands) is kept and throws the second kick', () => {
    let pressed = false;
    const r = run((t, w) => {
      if (t === 0) return atk('doubleRound');
      if (!pressed && w.hitstop > 0) {
        pressed = true;
        return atk('doubleRound', 'head');
      }
      return undefined;
    }, 1.05);
    expect(pressed).toBe(true);
    expect(attacks(r)).toEqual(['round', 'doubleRound']);
    // Ordinary presses during hitstop are still dropped, as before.
    let p2 = false;
    const r2 = run((t, w) => {
      if (t === 0) return atk('round');
      if (!p2 && w.hitstop > 0) {
        p2 = true;
        return atk('front');
      }
      return undefined;
    }, 1.05);
    expect(attacks(r2)).toEqual(['round']);
  });

  it('the second kick starts no earlier than the first kick\'s last active tick + 1, and costs its own stamina', () => {
    for (const k of [end1 - 6, end1, end1 + 4, end1 + 8]) {
      const w = makeWorld(2.4); // out of range: no hitstop, the clock is plain
      const f = w.fighters[0];
      const press = pair(k);
      let at = -1;
      let stamina = 0;
      for (let t = 0; t < 50 && at < 0; t++) {
        const tick = f.stateTick;
        w.step([press(t, w) ?? idle(), idle()]);
        if (f.attack?.move.id === 'doubleRound') {
          at = tick + 1;
          stamina = f.stamina;
        }
      }
      expect(at, `press ${k}`).toBe(Math.max(end1, k));
      expect(stamina).toBeLessThan(100 - staminaCost(MOVES.round, 'body') - staminaCost(MOVES.doubleRound, 'body') + 2);
    }
  });

  it('mashing (an early second press) gives a single roundhouse; a late press throws a new roundhouse', () => {
    // An early press locks the chain even if the player presses again in the window.
    let n = 0;
    const mash = run((t, w) => {
      const f = w.fighters[0];
      if (t === 0) return atk('doubleRound');
      if (w.hitstop === 0 && f.attack?.move.id === 'round' && (f.stateTick === 2 || f.stateTick === end1 - 3) && n < 2) {
        n++;
        return atk('doubleRound');
      }
      return undefined;
    }, 1.05);
    expect(n).toBe(2);
    expect(attacks(mash)).toEqual(['round']);
    expect(hitsOf(mash).length).toBe(1);
    const late = run(pair(end1 + MOVES.doubleRound.followUp!.latest + 3), 2.4, 90);
    expect(attacks(late)).toEqual(['round', 'round']);
  });

  it('the second kick is thrown on block and whiff too (pressure), and can be guarded', () => {
    const blocked = run(pair(end1), 1.05, 80, guard);
    expect(blocked.of('block').map((x) => (x.e as Extract<Ev, { type: 'block' }>).move.id)).toEqual(['round', 'doubleRound']);
    const whiff = run(pair(end1), 2.2, 80);
    expect(attacks(whiff)).toEqual(['round', 'doubleRound']);
  });

  it('only follows a rear roundhouse', () => {
    // Pressed as the front kick finishes: no second kick, just a fresh roundhouse once it recovers.
    const fe = startupOf(MOVES.front, 'body') + MOVES.front.active + MOVES.front.recovery;
    const r = run(pair(fe - 3, 'body', 'front', 'front'), 2.4, 80);
    expect(attacks(r)).toEqual(['front', 'round']);
  });

  it('scores two ordinary Competitive points events (2 then 3), and replays label the pair', () => {
    const r = run(pair(end1, 'head'), 1.05, 80, idle, new CompetitiveRules({ roundSeconds: 60 }));
    const hits = hitsOf(r);
    expect(hits.map((h) => [h.points, h.turning, h.valid])).toEqual([
      [2, false, true],
      [3, false, true],
    ]);
    expect(r.w.points[0]).toBe(5);
    const s = scoreHit({ attacker: 0, move: 'doubleRound', zone: 'head', counter: false, turning: false, valid: true, points: 3, combo: 'round' });
    expect(s.label).toBe('Double roundhouse · Head kick');
    expect(s.kind).toBe('head');
  });

  it('the second kick lands from a hop: the root rises, travels in the air and plants for the strike', () => {
    const m = MOVES.doubleRound;
    expect(m.aerial!.land).toBe(0);
    const w = makeWorld(3);
    const f = w.fighters[0];
    w.step([atk('doubleRound'), idle()]);
    const zs: number[] = [];
    let lifted = 0;
    for (let t = 1; t < 60; t++) {
      w.step([t === end1 ? atk('doubleRound') : idle(), idle()]);
      if (f.attack?.move.id === 'doubleRound') {
        zs[f.stateTick] = f.z;
        if (f.lift > 0) lifted++;
        if (f.stateTick >= m.startup) expect(f.lift).toBe(0);
      }
    }
    expect(lifted).toBeGreaterThan(5);
    for (let t = m.startup + 1; t < zs.length; t++) if (zs[t] !== undefined) expect(Math.abs(zs[t] - zs[m.startup])).toBeLessThan(1e-6);
  });
});

describe('Phase 16C: AI', () => {
  it('perceives feints, never picks the second kick on its own, and throws doubles from its roundhouse', () => {
    const counts: Partial<Record<AttackKind, number>> = {};
    let afterRound = true;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = new CombatWorld(ArcadeRules, [CHARACTERS.jae.stats, CHARACTERS.hana.stats]);
      w.skipIntro = true;
      w.resetMatch();
      const ais = [new AIController('hard', seed), new AIController('hard', seed + 50)];
      let prev: AttackKind[] = ['round', 'round'];
      for (let t = 0; t < 60 * 90 && w.phase !== 'match-over'; t++) {
        w.events.length = 0;
        w.step([ais[0].think(w, w.fighters[0], w.fighters[1]), ais[1].think(w, w.fighters[1], w.fighters[0])]);
        for (const e of w.events)
          if (e.type === 'attack') {
            counts[e.move.id] = (counts[e.move.id] ?? 0) + 1;
            if (e.move.id === 'doubleRound' && prev[e.fighter] !== 'round') afterRound = false;
            prev[e.fighter] = e.move.id;
          }
      }
    }
    expect(afterRound).toBe(true);
    expect(counts.doubleRound ?? 0).toBeGreaterThan(0);
    for (const k of ['questionMark', 'switchRound', 'skipCut'] as const) expect(counts[k] ?? 0, k).toBeGreaterThan(0);
    const total = Object.values(counts).reduce((a, b) => a + b!, 0);
    const added = NEW.reduce((a, k) => a + (counts[k] ?? 0), 0);
    expect(added / total).toBeLessThan(0.3);
  });

  it('White belt never uses them', () => {
    expect(AI_PROFILES.easy.expanded ?? 0).toBe(0);
  });
});

describe('Phase 16C: replay and rollback', () => {
  it('replay rows reproduce the stance switch, the attack and the lift tick by tick', () => {
    for (const presses of [{ 0: atk('switchRound') }, { 0: atk('skipCut') }, { 0: atk('doubleRound'), 15: atk('doubleRound') }, { 0: atk('questionMark', 'head') }] as Record<number, FighterIntent>[]) {
      const w = makeWorld(1.2);
      const v = new FighterView(0);
      const row = new Float32Array(ROW);
      for (let t = 0; t < 70; t++) {
        w.step([presses[t] ?? idle(), idle()]);
        writeRow(row, 0, w);
        v.read(row, 0);
        const f = w.fighters[0];
        expect(v.stance).toBe(f.stance);
        expect(v.stateTick).toBe(f.stateTick);
        expect(v.attack?.move.id ?? null).toBe(f.attack?.move.id ?? null);
        expect(v.lift).toBeCloseTo(f.lift, 6);
        expect(v.attackSerial).toBe(f.attackSerial);
      }
    }
  });

  it('snapshot and restore in the middle of a double reproduce both kicks exactly', () => {
    const w = makeWorld(1.05);
    w.step([atk('doubleRound'), idle()]);
    for (let t = 1; t < end1(); t++) w.step([t === end1() - 2 ? atk('doubleRound') : idle(), idle()]);
    const snap = snapshot(w);
    const trace = () => {
      const out: (number | string)[] = [];
      for (let t = 0; t < 40; t++) {
        w.step([idle(), idle()]);
        out.push(w.fighters[0].z, w.fighters[0].stance, w.fighters[0].attack?.move.id ?? '-', w.fighters[1].health);
      }
      return out;
    };
    const first = trace();
    expect(first).toContain('doubleRound');
    restore(w, snap);
    expect(trace()).toEqual(first);
  });

  it('two rollback peers trading the new techniques and timed doubles over a lossy link end identical', () => {
    let seed = 9;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    let now = 0;
    const queue: { at: number; to: 0 | 1; m: NetMsg }[] = [];
    const link = (to: 0 | 1) => (m: NetMsg) => {
      if (rand() < 0.1) return;
      queue.push({ at: now + 50 + rand() * 60, to, m: JSON.parse(JSON.stringify(m)) });
    };
    const world = () => new CombatWorld(new CompetitiveRules({ roundSeconds: 60 }), [CHARACTERS.tunde.stats, CHARACTERS.sofia.stats]);
    const w = [world(), world()];
    const rb = [new Rollback(w[0], 0, link(1), { host: true }), new Rollback(w[1], 1, link(0), { host: false })];
    const script = (i: 0 | 1, f: number): FighterIntent => {
      const it = emptyIntent();
      const phase = (f + i * 23) % 70;
      const k = NEW[Math.floor((f + i * 41) / 70) % NEW.length];
      if (phase === 0 || (k === 'doubleRound' && phase === 14)) {
        it.attack = k;
        it.height = (f / 70) % 2 ? 'head' : 'body';
      } else if (phase < 25) it.moveZ = i ? -0.6 : 0.6;
      else if (phase > 50 && phase < 58) it.guard = true;
      return it;
    };
    const END = 60 * 30;
    let seconds = 0;
    let switched = 0;
    while (rb[0].frame < END || rb[1].frame < END) {
      now += 1000 / 60;
      for (const q of queue.filter((q) => q.at <= now)) rb[q.to].receive(q.m);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > now));
      for (const i of [0, 1] as const) {
        if (rb[i].frame >= END) continue;
        rb[i].tick(script(i, rb[i].frame));
        rb[i].flush();
        for (const { e } of rb[i].events) if (e.type === 'attack' && e.move.id === 'doubleRound') seconds++;
        rb[i].events.length = 0;
        if (w[i].fighters[i].stance === 'southpaw') switched++;
      }
    }
    for (const q of queue) rb[q.to].receive(q.m);
    rb[0].settle();
    rb[1].settle();
    expect(rb[0].confirmed && rb[1].confirmed).toBe(true);
    expect(rb[0].rollbacks + rb[1].rollbacks).toBeGreaterThan(10);
    expect(seconds).toBeGreaterThan(0);
    expect(switched).toBeGreaterThan(100);
    expect(checksum(snapshot(w[0]))).toBe(checksum(snapshot(w[1])));
    expect(rb[1].desyncs).toBe(0);
  });
});

function end1() {
  return startupOf(MOVES.round, 'body') + MOVES.round.active;
}

describe('Phase 16C: Combination technique set', () => {
  it('carries all four; Core, Precision and Rotation are unchanged', () => {
    expect(TECHNIQUE_SET_IDS).toEqual(['core', 'precision', 'rotation', 'combination']);
    expect(TECHNIQUE_SETS.combination.slots).toEqual({ front: 'questionMark', round: 'round', side: 'switchRound', back: 'doubleRound', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'skipCut' });
    expect(TECHNIQUE_SETS.core.slots).toEqual({ front: 'front', round: 'round', side: 'side', back: 'back', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' });
    expect(TECHNIQUE_SETS.precision.slots).toEqual({ front: 'axe', round: 'round', side: 'hook', back: 'twist', leadFront: 'push', leadRound: 'leadRound', leadSide: 'leadAxe' });
    expect(TECHNIQUE_SETS.rotation.slots).toEqual({ front: 'tornado', round: 'round', side: 'spinHook', back: 'jumpBack', leadFront: 'leadFront', leadRound: 'leadRound', leadSide: 'leadSide' });
    for (const k of NEW) expect(slotOf('combination', k)).not.toBeNull();
    expect(slotKind('combination', 'leadSide')).toBe('skipCut');
  });

  it('keyboard, gamepad and touch slots throw them; pressing Double twice throws the pair', () => {
    const im = new InputManager({ pointer: false });
    im.techniqueSet = 'combination';
    const take = (slot: string) => {
      im.press(slot);
      const a = im.poll().attack;
      im.consumeEdges();
      return a;
    };
    expect(take('front')).toBe('questionMark');
    expect(take('side')).toBe('switchRound');
    expect(take('back')).toBe('doubleRound');
    expect(take('leadSide')).toBe('skipCut');
    expect(take('round')).toBe('round');
  });

  it('coach hints name the slot and explain the second press', () => {
    setActiveTechniqueSet('combination');
    expect(how('questionMark', 'keyboard')).toBe('press K');
    expect(how('doubleRound', 'keyboard')).toBe('press I, then again as the first kick lands');
    expect(how('skipCut', 'classic')).toBe('set the Rear/Lead chip to Lead, then tap Skip');
    expect(how('switchRound', 'compact')).toBe('slide from Kick to Switch on the outer ring');
    setActiveTechniqueSet('core');
    expect(how('doubleRound', 'keyboard')).toMatch(/Combination/);
  });
});
