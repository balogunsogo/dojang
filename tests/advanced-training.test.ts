import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import { type AttackKind, emptyIntent, type FighterIntent } from '../src/game/input/actions';
import { ACHIEVEMENTS } from '../src/game/profile/achievements';
import { applyEvent, combineBaseline, emptyView, fold } from '../src/game/profile/fold';
import { Profile } from '../src/game/profile/profile';
import type { ProgressEvent } from '../src/game/profile/types';
import { BELT_REQUIREMENTS, defaultProgress, migrate, recordTraining, type TrainingResult } from '../src/game/progress/progress';
import { ReplayRecorder } from '../src/game/replay/recorder';
import { ACTIVITIES, activityById, ADVANCED_ACTIVITIES, advancedProgress, advancedTitle, CORE_ACTIVITIES, highestTierPassed, parseTier, recommendedTier } from '../src/game/training/activities';
import { Coach, type InputScheme } from '../src/game/training/Coach';
import { applyTuning, type DrillId, FEINT_PARITY_TICKS, PartnerScript, planRun, type Tier, TIERS } from '../src/game/training/partner';
import type { FeedbackCode } from '../src/game/training/TrainingController';
import { TrainingController } from '../src/game/training/TrainingController';
import { TrainingRules } from '../src/game/training/TrainingRules';
import { MemKV } from './helpers/memkv';

const STATS = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };
const TICK_MS = 1000 / 60;

interface Ctx {
  w: CombatWorld;
  t: TrainingController;
  s: PartnerScript;
  now: number;
}
type Policy = (c: Ctx, me: FighterIntent) => void;

function makeWorld(dist: number) {
  const w = new CombatWorld(new TrainingRules(), [STATS, STATS]);
  w.skipIntro = true;
  w.resetMatch();
  w.fighters[0].x = w.fighters[1].x = 0;
  w.fighters[0].z = -dist / 2;
  w.fighters[1].z = dist / 2;
  w.events.length = 0;
  return w;
}

/**
 * Drive a whole advanced run: the controller supplies the partner's intent
 * (before world.step, as GameSession does), `policy` the player's.
 * `edit` may rewrite the seeded plan before the run (forcing a technique).
 */
function run(drill: DrillId, tier: Tier, policy: Policy, opts: { seed?: number; edit?: (s: PartnerScript) => void; max?: number; onStep?: (w: CombatWorld, codes: string[]) => void } = {}) {
  const w = makeWorld(drill === 'find-opening' ? 1.0 : 1.25);
  const t = new TrainingController(activityById(drill), { tier, seed: opts.seed ?? 7 });
  const s = t.script!;
  opts.edit?.(s);
  const me = emptyIntent();
  const log: string[] = [];
  /** Find the opening: contact tick − opening tick of each right-zone valid hit. */
  const ds: number[] = [];
  let ticks = 0;
  for (; ticks < (opts.max ?? 8000) && !t.finished; ticks++) {
    const pi = t.partnerIntent(w);
    me.moveX = me.moveZ = 0;
    me.attack = null;
    me.guard = me.dash = me.switchStance = false;
    me.height = 'body';
    policy({ w, t, s, now: w.tick + 1 }, me);
    w.fighters[0].stamina = w.fighters[1].stamina = 100;
    w.fighters[0].health = w.fighters[1].health = 100;
    w.step([me, pi]);
    if (s.drill === 'find-opening' && s.openTick >= 0)
      for (const e of w.events) if (e.type === 'hit' && e.attacker === 0 && e.valid && e.zone === s.zone) ds.push(w.tick - s.openTick);
    const n = t.feedback.length;
    t.update(w);
    for (let k = n; k < t.feedback.length; k++) log.push(t.feedback[k].text);
    opts.onStep?.(
      w,
      t.feedback.slice(n).map((f) => f.code ?? ''),
    );
    w.events.length = 0;
  }
  return { t, s, w, log, ds, ticks };
}

/** Unit vector from the partner to the player, and the distance. */
function away(w: CombatWorld) {
  const [p, q] = w.fighters;
  const d = Math.hypot(p.x - q.x, p.z - q.z) || 1;
  return { x: (p.x - q.x) / d, z: (p.z - q.z) / d, d };
}
/** Step out from the tell until the partner's kick is spent (cue, startup and active). */
function evade(w: CombatWorld, s: PartnerScript, me: FighterIntent) {
  const q = w.fighters[1];
  const coming = s.phase === 'cue' || (q.state === 'attack' && q.attackPhase !== 'recovery');
  if (!coming) return false;
  // Just out of reach is enough.
  const a = away(w);
  if (a.d < 1.75) {
    me.moveX = a.x;
    me.moveZ = a.z;
  }
  return true;
}
/** Walk back toward the start spot (between attempts). */
function home(w: CombatWorld, me: FighterIntent, z = -0.625) {
  const p = w.fighters[0];
  if (Math.abs(p.z - z) > 0.05) me.moveZ = Math.sign(z - p.z) * 0.6;
  if (Math.abs(p.x) > 0.05) me.moveX = -Math.sign(p.x) * 0.6;
}

const inCue = (s: PartnerScript) => s.phase === 'cue' || s.phase === 'attack' || s.phase === 'feint';

/** Raise the guard `delay` ticks after each cue; hold it until the cue is over. */
const guardAfter =
  (delay: number): Policy =>
  ({ s, now }, me) => {
    me.guard = s.cueTick >= 0 && inCue(s) && now - s.cueTick >= delay;
  };

/** Kick the opening `delay` ticks after it opens, at its zone (or the other one). */
const kickOpening =
  (delay: number, kind: AttackKind = 'round', wrongZone = false): Policy =>
  ({ s, now }, me) => {
    if (s.phase === 'open' && s.openTick >= 0 && now - s.openTick === delay) {
      me.attack = kind;
      me.height = wrongZone ? (s.zone === 'head' ? 'body' : 'head') : s.zone!;
    }
  };

/**
 * Counter the recovery: guard `guardDelay` after the cue; in blockstun press
 * `kind` (buffered: it starts on the first free tick), or press it `late`
 * ticks after the blockstun ends.
 */
const counterWith = (kind: AttackKind, late = 0, guardDelay = 4): Policy => {
  let stunEnd = -1;
  return ({ w, s, now }, me) => {
    const p = w.fighters[0];
    if (s.phase === 'cue') stunEnd = -1;
    if (inCue(s) && now - s.cueTick >= guardDelay && p.state !== 'blockstun' && stunEnd < 0) me.guard = true;
    if (p.state === 'blockstun') {
      if (late === 0) me.attack = kind;
      stunEnd = now;
    } else if (late > 0 && stunEnd >= 0 && now - stunEnd === late) me.attack = kind;
  };
};

/** Every planned attack is this technique to the body. */
const force = (technique: AttackKind) => (s: PartnerScript) => {
  for (const c of s.plan) if (c.kind === 'attack') Object.assign(c, { technique, zone: 'body' });
};

const count = (t: TrainingController, o: string) => t.result().outcomes?.[o] ?? 0;

describe('Read and defend', () => {
  it('scores Read when the guard rises after the tell in time, Late when it is too slow', () => {
    const fast = run('react-defend', 1, guardAfter(10));
    expect(fast.t.result()).toMatchObject({ activity: 'react-defend/1', completed: true, attempts: 10, hits: 10, score: 100, tier: 1, outcomes: { read: 10 } });
    // Tier 1: the front kick connects 45 + 10 ticks after the cue.
    const slow = run('react-defend', 1, guardAfter(60));
    expect(slow.t.result()).toMatchObject({ completed: false, score: 0, outcomes: { late: 10 } });
    expect(slow.t.result().medianMs).toBeUndefined();
    expect(slow.log).toEqual(Array(10).fill('Late'));
  });

  it('a guard held all the time blocks but scores Guard held', () => {
    const r = run('react-defend', 2, (_c, me) => void (me.guard = true));
    expect(r.t.result().outcomes).toEqual({ held: 10 });
    expect(r.t.failed).toBe(true);
  });

  it('stepping back so the attack whiffs is a Read (no reaction time)', () => {
    const r = run('react-defend', 1, ({ w, s }, me) => {
      if (!evade(w, s, me) && s.phase === 'wait') home(w, me);
    });
    expect(count(r.t, 'read')).toBe(10);
    expect(r.t.result().medianMs).toBeUndefined();
  });

  it('a guard still up from a feint at the next cue is Bit the feint', () => {
    const seed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((x) => planRun('react-defend', 3, x).some((c) => c.kind === 'feint'))!;
    const feints = planRun('react-defend', 3, seed).filter((c) => c.kind === 'feint').length;
    expect(feints).toBeGreaterThan(0);
    // Guard 2 ticks after every cue; after a feint, keep it up into the next cue.
    let bait = false;
    const r = run(
      'react-defend',
      3,
      ({ s, now }, me) => {
        if (s.phase === 'feint') bait = true;
        if (s.phase === 'attack') bait = false;
        me.guard = bait || (s.cueTick >= 0 && inCue(s) && now - s.cueTick >= 2);
      },
      { seed },
    );
    expect(count(r.t, 'feint')).toBe(feints);
    expect(count(r.t, 'read')).toBe(12 - feints);
    expect(r.log).toContain('Bit the feint');
  });

  it('reports the median reaction time within one tick', () => {
    for (const k of [8, 20, 33]) {
      const ms = run('react-defend', 1, guardAfter(k)).t.result().medianMs!;
      expect(Math.abs(ms - k * TICK_MS)).toBeLessThanOrEqual(TICK_MS);
    }
  });
});

describe('Wrong response', () => {
  it('striking into the tell so the partner’s attack never lands is Wrong response, not Late; every run still finishes', () => {
    for (const tier of [2, 3] as Tier[]) {
      const r = run('react-defend', tier, ({ s, now }, me) => {
        if (s.phase === 'cue' && now - s.cueTick === 4) me.attack = 'leadRound';
      });
      expect(r.t.finished, `tier ${tier}`).toBe(true);
      expect(r.t.result().outcomes).toEqual({ wrongresp: TIERS['react-defend'][tier].attempts });
      expect(r.t.feedback[0]).toMatchObject({ text: 'Wrong response', good: false, code: 'wrong-response' });
    }
  });

  it('a strike into the tell that the partner kicks through is Late (the hit landed)', () => {
    const r = run('react-defend', 1, ({ s, now }, me) => {
      if (s.phase === 'cue' && now - s.cueTick === 1) me.attack = 'punch';
    });
    expect(r.t.result().outcomes).toEqual({ late: 10 });
  });
});

describe('feints', () => {
  it('a feint and a real attack are identical for the first 12 cue ticks (intent and cue data)', () => {
    const trace = (kind: 'attack' | 'feint') => {
      const w = makeWorld(1.25);
      const s = new PartnerScript('react-defend', 3, 5);
      s.plan[0] = { kind, technique: kind === 'attack' ? 'round' : null, zone: kind === 'attack' ? 'head' : 'body', wait: 70 };
      const it = emptyIntent();
      const me = emptyIntent();
      const rows: unknown[] = [];
      for (let i = 0; i < 200; i++) {
        s.intent(w, it);
        if (s.cueTick >= 0 && s.index === 0 && w.tick + 1 - s.cueTick < FEINT_PARITY_TICKS)
          rows.push([w.tick + 1 - s.cueTick, it.moveX, it.moveZ, it.guard, it.attack, it.height, it.dash, s.phase, s.cueTick, s.cueStarted, s.cueProgress]);
        w.step([me, it]);
        w.events.length = 0;
      }
      return rows;
    };
    const a = trace('attack');
    expect(a).toHaveLength(FEINT_PARITY_TICKS);
    expect(trace('feint')).toEqual(a);
  });
});

describe('Find the opening', () => {
  it('a kick into the guard before the opening is Early', () => {
    const r = run('find-opening', 1, ({ s, now }, me) => {
      if (s.index === 0 && s.phase === 'wait' && now === 20) me.attack = 'round';
    });
    expect(r.log[0]).toBe('Early');
    expect(count(r.t, 'early')).toBe(1);
  });

  it('Sharp in the first half of the window, Clean in the second, scored by the window formula', () => {
    const W = TIERS['find-opening'][1].window;
    const sharp = run('find-opening', 1, kickOpening(0));
    const clean = run('find-opening', 1, kickOpening(30));
    expect(sharp.t.result().outcomes).toEqual({ sharp: 8 });
    expect(clean.t.result().outcomes).toEqual({ clean: 8 });
    for (const r of [sharp, clean]) {
      expect(r.ds).toHaveLength(8);
      const expected = Math.round((100 * r.ds.reduce((n, d) => n + 0.6 + 0.4 * (1 - d / W), 0)) / 8);
      expect(r.t.result().score).toBe(expected);
    }
    expect(sharp.t.result().score).toBeGreaterThan(clean.t.result().score);
    expect(sharp.ds.every((d) => d <= W / 2)).toBe(true);
    expect(clean.ds.every((d) => d > W / 2 && d <= W)).toBe(true);
    expect(sharp.t.result().medianMs).toBeUndefined();
  });

  it('no kick: every opening is Missed', () => {
    const r = run('find-opening', 2, () => {});
    expect(r.t.result()).toMatchObject({ completed: false, score: 0, outcomes: { missed: 8 } });
  });

  it('the other zone is Wrong target; an invalid contact is No point', () => {
    const wrong = run('find-opening', 2, kickOpening(0, 'round', true));
    expect(wrong.t.result().outcomes).toEqual({ wrong: 8 });
    expect(wrong.t.result().landed).toEqual({});
    // Crowd the partner, then kick: too close for impact (the engine's reason, as today).
    const close = run('find-opening', 1, (c, me) => {
      const a = away(c.w);
      me.moveX = -a.x;
      me.moveZ = -a.z;
      kickOpening(0)(c, me);
    });
    expect(count(close.t, 'nopoint')).toBeGreaterThan(0);
    const np = close.t.feedback.find((f) => f.text === 'No point')!;
    expect(np).toMatchObject({ sub: 'Too close — no impact. Give the kick room to extend', code: 'too-close', good: false });
  });

  it('at Fight Pace the partner circles and the opening can still be taken', () => {
    const r = run('find-opening', 3, ({ w, s, now }, me) => {
      const a = away(w);
      if (Math.abs(a.d - 1.05) > 0.08) {
        const k = a.d > 1.05 ? -1 : 1;
        me.moveX = a.x * k;
        me.moveZ = a.z * k;
      }
      if (s.phase === 'open' && now - s.openTick === 0) {
        me.attack = 'round';
        me.height = s.zone!;
      }
    });
    expect(r.t.result().attempts).toBe(10);
    expect(count(r.t, 'sharp') + count(r.t, 'clean')).toBeGreaterThanOrEqual(8);
  });
});

describe('Counter the recovery', () => {
  it('at Fight Pace (cover 3) a buffered lead roundhouse beats the cover after every partner technique', () => {
    expect(TIERS['counter-recovery'][3].cover).toBe(3);
    for (const tech of TIERS['counter-recovery'][3].techniques) {
      const r = run('counter-recovery', 3, counterWith('leadRound'), { edit: force(tech) });
      expect(r.t.result(), tech).toMatchObject({ activity: 'counter-recovery/3', completed: true, outcomes: { counter: 10 } });
      // Counter gap: from the first free tick to contact.
      expect(r.t.result().medianMs).toBeGreaterThan(0);
      expect(r.t.result().landed.leadRound).toBe(10);
    }
    // The seeded mix (body and head) passes too.
    expect(run('counter-recovery', 3, counterWith('leadRound')).t.result().outcomes).toEqual({ counter: 10 });
  });

  it('Fight Pace is still a punish: a counter pressed after blockstun (not buffered) is Late', () => {
    const r = run('counter-recovery', 3, counterWith('leadRound', 4), { edit: force('front') });
    expect(r.t.result().outcomes).toEqual({ late: 10 });
  });

  it('a counter thrown late is blocked by the cover: Late', () => {
    const r = run('counter-recovery', 2, counterWith('round', 30));
    expect(r.t.result().outcomes).toEqual({ late: 8 });
    expect(r.t.feedback.every((f) => f.sub === 'They covered in time' && f.code === 'cover')).toBe(true);
  });

  it('attacking before the partner does is Jumped in', () => {
    const r = run('counter-recovery', 1, ({ s, now }, me) => {
      if (s.phase === 'cue' && now - s.cueTick === 1) me.attack = 'leadRound';
    });
    expect(r.t.result().outcomes).toEqual({ jumped: 8 });
  });

  it('a defence by evasion (the partner whiffs), then a counter, is a Counter', () => {
    let thrown = false;
    const r = run('counter-recovery', 1, ({ w, s }, me) => {
      if (s.phase === 'cue') thrown = false;
      if (evade(w, s, me)) return;
      if (s.phase === 'attack' && !thrown) {
        // The kick missed and the partner is recovering: step back in and counter.
        const a = away(w);
        if (a.d > 1.05) {
          me.moveX = -a.x;
          me.moveZ = -a.z;
        } else {
          me.attack = 'round';
          thrown = true;
        }
      } else if (s.phase === 'wait') home(w, me);
    });
    expect(r.t.result().outcomes).toEqual({ counter: 8 });
    expect(r.t.feedback.every((f) => f.code === 'counter')).toBe(true);
  });

  it('a hit taken is Not defended', () => {
    const r = run('counter-recovery', 1, () => {});
    expect(r.t.result().outcomes).toEqual({ undefended: 8 });
  });
});

describe('determinism', () => {
  const policies: Record<DrillId, Policy> = {
    'react-defend': guardAfter(9),
    'find-opening': kickOpening(5, 'leadRound'),
    'counter-recovery': counterWith('leadRound'),
  };
  for (const drill of ['react-defend', 'find-opening', 'counter-recovery'] as DrillId[])
    for (const tier of [1, 2, 3] as Tier[])
      it(`${drill} / ${tier}: the same seed replays identically; another seed differs`, () => {
        const a = run(drill, tier, policies[drill], { seed: 42 });
        const b = run(drill, tier, policies[drill], { seed: 42 });
        expect(b.t.result()).toEqual(a.t.result());
        expect(b.log).toEqual(a.log);
        expect(b.ticks).toBe(a.ticks);
        expect(a.t.result().attempts).toBe(TIERS[drill][tier].attempts);
        expect(Object.values(a.t.result().outcomes!).reduce((n, x) => n + x, 0)).toBe(TIERS[drill][tier].attempts);
        expect(planRun(drill, tier, 43)).not.toEqual(planRun(drill, tier, 42));
      });
});

describe('records and progress', () => {
  const adv = (id: string, tier: Tier, completed = true): TrainingResult => ({
    activity: `${id}/${tier}`,
    completed,
    attempts: 10,
    hits: 9,
    accuracy: 0.9,
    score: 90,
    time: 30,
    bestCombo: 5,
    landed: { round: 2 },
    tier,
    outcomes: { read: 9, late: 1 },
    medianMs: 300,
  });

  it('keys records per tier and counts advanced progress separately', () => {
    let p = defaultProgress();
    expect(advancedProgress(p)).toEqual({ drills: 0, tiers: 0 });
    p = recordTraining(p, adv('react-defend', 2));
    expect(advancedProgress(p)).toEqual({ drills: 0, tiers: 1 }); // Steady not yet passed
    expect(recommendedTier(p, 'react-defend')).toBe(3);
    p = recordTraining(p, adv('react-defend', 1));
    p = recordTraining(p, adv('find-opening', 1));
    p = recordTraining(p, adv('find-opening', 3, false));
    expect(advancedProgress(p)).toEqual({ drills: 2, tiers: 3 });
    expect(p.records['react-defend/2']).toMatchObject({ completions: 1, attempts: 1, bestScore: 90 });
    expect(p.records['find-opening/3']).toMatchObject({ completions: 0, attempts: 1 });
    expect(p.completed).toEqual(['react-defend/2', 'react-defend/1', 'find-opening/1']);
    expect(activityById('react-defend/2').id).toBe('react-defend');
    expect(recommendedTier(defaultProgress(), 'counter-recovery')).toBe(1);
    // Mastery: valid hits in the new drills still add to landed.
    expect(p.landed.round).toBe(8);
  });

  it('the core count stays 9 with advanced keys present', () => {
    expect(CORE_ACTIVITIES).toHaveLength(9);
    expect(ADVANCED_ACTIVITIES.map((a) => [a.id, a.kind])).toEqual([
      ['react-defend', 'advanced'],
      ['find-opening', 'advanced'],
      ['counter-recovery', 'advanced'],
    ]);
    let p = { ...defaultProgress(), completed: CORE_ACTIVITIES.map((a) => a.id) };
    for (const a of ADVANCED_ACTIVITIES) for (const t of [1, 2, 3] as Tier[]) p = recordTraining(p, adv(a.id, t));
    expect(CORE_ACTIVITIES.filter((a) => p.completed.includes(a.id))).toHaveLength(9);
    expect(advancedProgress(p)).toEqual({ drills: 3, tiers: 9 });
  });

  it('a real run reports landed hits from the new drills', () => {
    const r = run('find-opening', 1, kickOpening(0));
    expect(r.t.result().landed).toEqual({ round: 8 });
    expect(recordTraining(defaultProgress(), r.t.result()).landed.round).toBe(8);
  });
});

describe('cloud events', () => {
  it('a run finishes once and yields one training.finished event; the fold dedupes by id', () => {
    const r = run('react-defend', 1, guardAfter(10));
    let finishes = 0;
    let was = false;
    // Keep stepping after the end: the controller stays finished and its result stays the same.
    const before = r.t.result();
    for (let i = 0; i < 120; i++) {
      r.w.step([emptyIntent(), r.t.partnerIntent(r.w)]);
      r.t.update(r.w);
      r.w.events.length = 0;
      if (r.t.finished && !was) finishes++;
      was = r.t.finished;
    }
    expect(finishes).toBe(1);
    expect(r.t.result()).toEqual(before);
    const p = new Profile(new MemKV(), () => new Date('2026-12-08T10:00:00Z'));
    const e = p.record('training.finished', { result: r.t.result() });
    expect(p.events.filter((x) => x.kind === 'training.finished')).toHaveLength(1);
    const once = fold(p.baselines, p.events);
    expect(fold(p.baselines, [...p.events, { ...e }])).toEqual(once);
    expect(once.progress.records['react-defend/1'].completions).toBe(1);
  });

  it('post-15 events fold through the pre-15 reducer path without throwing; the new fields are optional', () => {
    const full = run('counter-recovery', 3, counterWith('leadRound'), { edit: force('side') }).t.result();
    const e: ProgressEvent<'training.finished'> = { id: 'x1', kind: 'training.finished', at: '2026-12-08T10:00:00.000Z', deviceId: 'd1', acked: true, payload: { result: full } };
    // A pre-15 client sees the same shape minus the optional fields it doesn't know.
    const { tier: _t, outcomes: _o, medianMs: _m, ...legacy } = full;
    const a = applyEvent(emptyView(), e);
    const b = applyEvent(emptyView(), { ...e, payload: { result: legacy } });
    // Identical apart from the one optional field a pre-15 client never computes (15.2: bestMs).
    const { bestMs, ...rest } = a.progress.records['counter-recovery/3'];
    expect(bestMs).toBe(full.medianMs);
    expect({ ...a, progress: { ...a.progress, records: { 'counter-recovery/3': rest } } }).toEqual(b);
    expect(a.progress.completed).toEqual(['counter-recovery/3']);
    // Garbage in the new fields doesn't break the fold either.
    expect(() => applyEvent(emptyView(), { ...e, payload: { result: { ...full, tier: 9, outcomes: null, medianMs: 'x' } as unknown as TrainingResult } })).not.toThrow();
  });
});

describe('regression snapshot', () => {
  it('the first nine activities are byte-identical to main; advanced drills are appended', () => {
    const sha = createHash('sha256').update(JSON.stringify(ACTIVITIES.slice(0, 9))).digest('hex');
    expect(sha).toBe('520527e25cbfefc58562172b3fd8bc583513f38581fbbdfc5f4a8a92ad8af0cd');
    expect(ACTIVITIES.slice(0, 9).map((a) => a.id)).toEqual(['practice', 'body10', 'head5', 'alternate', 'moving', 'combo-front-round', 'combo-lead-rear', 'combo-side-back', 'block-counter']);
    expect(ACTIVITIES.slice(9).map((a) => a.id)).toEqual(['react-defend', 'find-opening', 'counter-recovery']);
  });

  it('belt requirements never mention advanced training, and pass/fail exactly as before', () => {
    const ids = Object.fromEntries(Object.entries(BELT_REQUIREMENTS).map(([b, r]) => [b, r.map((x) => x.id)]));
    expect(ids).toEqual({
      yellow: ['practice-basics', 'challenge-body10', 'accuracy-60', 'win-white'],
      green: ['combos', 'accuracy-75', 'defense', 'win-red'],
    });
    // Every advanced tier passed changes no belt requirement.
    let p = defaultProgress();
    const before = Object.values(BELT_REQUIREMENTS).flat().map((r) => r.done(p));
    for (const a of ADVANCED_ACTIVITIES) for (const t of [1, 2, 3] as Tier[]) p = recordTraining(p, { activity: `${a.id}/${t}`, completed: true, attempts: 10, hits: 10, accuracy: 1, score: 100, time: 10, bestCombo: 10, landed: {}, tier: t });
    expect(Object.values(BELT_REQUIREMENTS).flat().map((r) => r.done(p))).toEqual(before);
  });

  it('keeps the 17 achievement ids', () => {
    expect(ACHIEVEMENTS.map((a) => a.id)).toEqual([
      'first-victory',
      'ten-wins',
      'fifty-wins',
      'beat-red',
      'beat-black',
      'friendly-rivalry',
      'first-knockout',
      'first-championship',
      'three-time-champion',
      'first-challenge',
      'target-sweep',
      'combination-mastery',
      'sharp-eye',
      'block-and-counter',
      'roundhouse-250',
      'yellow-belt',
      'green-belt',
    ]);
  });
});

describe('coach', () => {
  /** Feed `codes` (all in one tick) to a fresh coach; return the tip it shows. */
  function tipFor(drill: DrillId, codes: FeedbackCode[], scheme: InputScheme = 'keyboard') {
    const w = makeWorld(1.25);
    const t = new TrainingController(activityById(drill), { tier: 1 });
    const c = new Coach(t.activity, scheme, true);
    c.tick(t, codes.map((code) => ({ text: code, sub: code === 'wrong-target' ? 'Aim for the head' : undefined, good: false, code })), w);
    return c.current;
  }
  const CASES: [DrillId, FeedbackCode, number][] = [
    ['react-defend', 'held', 2],
    ['react-defend', 'late', 2],
    ['react-defend', 'feint', 1],
    ['react-defend', 'read', 3],
    ['react-defend', 'wrong-response', 1],
    ['find-opening', 'early', 2],
    ['find-opening', 'sharp', 1],
    ['find-opening', 'missed', 2],
    ['find-opening', 'wrong-target', 1],
    ['find-opening', 'invalid', 1],
    ['find-opening', 'too-close', 1],
    ['counter-recovery', 'counter', 1],
    ['counter-recovery', 'cover', 2],
    ['counter-recovery', 'jumped', 2],
    ['counter-recovery', 'undefended', 1],
  ];
  it('every common advanced outcome gets a tip at its handoff count, in every scheme', () => {
    for (const [drill, code, n] of CASES)
      for (const scheme of ['keyboard', 'gamepad', 'compact', 'classic'] as InputScheme[]) {
        if (n > 1) expect(tipFor(drill, Array(n - 1).fill(code), scheme), `${code} before ${n}`).toBeNull();
        const tip = tipFor(drill, Array(n).fill(code), scheme);
        expect(tip, `${code} × ${n} (${scheme})`).not.toBeNull();
        expect(tip!.text).not.toMatch(/undefined|null|NaN/);
      }
  });
  it('names the scheme’s real bindings and the lit zone', () => {
    expect(tipFor('react-defend', ['wrong-response'], 'compact')!.text).toContain('hold Guard');
    expect(tipFor('counter-recovery', ['undefended'], 'gamepad')!.text).toMatch(/hold /);
    expect(tipFor('find-opening', ['wrong-target'])!.text).toContain('The target is the head');
  });
  it('advanced drills get their own intro and hint (no combination-drill text)', () => {
    for (const a of ADVANCED_ACTIVITIES) {
      const w = makeWorld(1.25);
      const t = new TrainingController(a, { tier: 2 });
      const c = new Coach(a, 'keyboard', true);
      for (let i = 0; i < 60; i++) c.tick(t, [], w);
      expect(c.current?.id).toBe('intro');
      expect(c.current!.text).not.toMatch(/undefined|repetitions/);
      const h = c.hint(t);
      expect(h.text).toMatch(/to pass/);
      expect(h.text).not.toMatch(/undefined/);
    }
  });
});

describe('tuning (device UAT)', () => {
  it('overrides partner-side numbers from a spec, ignores bad entries, and resets', () => {
    try {
      expect(applyTuning('counter-recovery.3.cover=5, react-defend.3.cueLead=14;find-opening.3.window=36 bogus react-defend.9.cover=1 react-defend.1.attempts=0 find-opening.1.feint=2 counter-recovery.2.speed=4')).toEqual([
        'counter-recovery.3.cover=5',
        'react-defend.3.cueLead=14',
        'find-opening.3.window=36',
      ]);
      expect(TIERS['counter-recovery'][3].cover).toBe(5);
      expect(new PartnerScript('react-defend', 3).spec.cueLead).toBe(14);
      expect(applyTuning('react-defend.1.attempts=6')).toEqual(['react-defend.1.attempts=6']);
      expect(TIERS['react-defend'][1]).toMatchObject({ attempts: 6, pass: 6 }); // pass clamped
      expect(TIERS['counter-recovery'][3].cover).toBe(3); // each call starts from the shipped table
    } finally {
      applyTuning('');
    }
    expect(TIERS['react-defend'][1]).toMatchObject({ attempts: 10, pass: 8 });
  });
});

// ---- Step 15.2: progress and replay ----------------------------------------

const advResult = (activity: string, completed: boolean, medianMs?: number): TrainingResult => ({
  activity,
  completed,
  attempts: 10,
  hits: completed ? 9 : 4,
  accuracy: completed ? 0.9 : 0.4,
  score: completed ? 90 : 40,
  time: 30,
  bestCombo: 3,
  landed: {},
  tier: Number(activity.split('/')[1]) as Tier,
  outcomes: { read: completed ? 9 : 4 },
  ...(medianMs === undefined ? {} : { medianMs }),
});

describe('15.2 records: bestMs', () => {
  it('keeps the lowest median of passed runs per tier; failed runs and drills without a median leave it alone', () => {
    let p = defaultProgress();
    p = recordTraining(p, advResult('react-defend/2', false, 150));
    expect('bestMs' in p.records['react-defend/2']).toBe(false);
    p = recordTraining(p, advResult('react-defend/2', true, 320));
    p = recordTraining(p, advResult('react-defend/2', true, 280));
    p = recordTraining(p, advResult('react-defend/2', true, 300));
    p = recordTraining(p, advResult('react-defend/2', false, 100));
    expect(p.records['react-defend/2'].bestMs).toBe(280);
    p = recordTraining(p, advResult('find-opening/1', true));
    expect('bestMs' in p.records['find-opening/1']).toBe(false);
    p = recordTraining(p, advResult('react-defend/3', true, 400));
    expect(p.records['react-defend/3'].bestMs).toBe(400); // per tier
  });

  it('core records keep their exact shape (no bestMs key)', () => {
    const p = recordTraining(defaultProgress(), { activity: 'body10', completed: true, attempts: 12, hits: 10, accuracy: 0.83, score: 10, time: 31, bestCombo: 4, landed: { round: 10 } });
    expect(Object.keys(p.records.body10).sort()).toEqual(['attempts', 'bestAccuracy', 'bestCombo', 'bestScore', 'bestTime', 'completions']);
  });

  it('migrate keeps a valid bestMs and drops garbage, field by field', () => {
    const m = migrate({
      records: {
        'react-defend/1': { completions: 1, attempts: 2, bestAccuracy: 0.9, bestScore: 90, bestTime: 20, bestCombo: 5, bestMs: 310 },
        'counter-recovery/1': { completions: 1, attempts: 1, bestMs: 'fast' },
        body10: { completions: 1, attempts: 1, bestAccuracy: 0.8, bestScore: 10, bestTime: 30, bestCombo: 3 },
      },
    });
    expect(m.records['react-defend/1'].bestMs).toBe(310);
    expect('bestMs' in m.records['counter-recovery/1']).toBe(false);
    expect('bestMs' in m.records.body10).toBe(false);
  });

  it('baseline merge keeps the lower bestMs (and adds none where neither has one)', () => {
    const rec = (bestMs?: number) => ({ completions: 1, attempts: 1, bestAccuracy: 0, bestScore: 50, bestTime: null, bestCombo: 0, ...(bestMs === undefined ? {} : { bestMs }) });
    const pay = (records: Record<string, ReturnType<typeof rec>>) => ({
      progress: { ...(({ fighter: _f, ...x }) => x)(defaultProgress()), records },
      tournament: { nextNumber: 1, history: [], totals: { entered: 0, titles: 0, best: null } },
      retro: [],
    });
    const out = combineBaseline(pay({ 'react-defend/1': rec(300), body10: rec() }), pay({ 'react-defend/1': rec(260), body10: rec(), 'find-opening/1': rec() }), 'max');
    expect(out.progress.records['react-defend/1'].bestMs).toBe(260);
    expect('bestMs' in out.progress.records.body10).toBe(false);
    expect('bestMs' in out.progress.records['find-opening/1']).toBe(false);
  });

  it('two devices: the same runs fold to the same records, bests and mastery in any order, with no double counting', () => {
    const a = new Profile(new MemKV(), () => new Date('2026-12-08T10:00:00Z'));
    const b = new Profile(new MemKV(), () => new Date('2026-12-08T11:00:00Z'));
    const r1 = run('counter-recovery', 3, counterWith('leadRound'), { seed: 3 }).t.result();
    const r2 = run('react-defend', 1, guardAfter(14), { seed: 4 }).t.result();
    const r3 = run('find-opening', 1, kickOpening(0), { seed: 5 }).t.result();
    a.record('training.finished', { result: r1 });
    a.record('training.finished', { result: r2 });
    b.record('training.finished', { result: r3 });
    b.record('training.finished', { result: { ...r2, medianMs: (r2.medianMs ?? 0) + 50 } });
    const all = [...a.events, ...b.events];
    const v1 = fold([], all);
    const v2 = fold([], [...b.events, ...a.events, ...a.events]); // other order + a resent batch
    expect(v2).toEqual(v1);
    expect(v1.progress.records['react-defend/1']).toMatchObject({ completions: 2, attempts: 2, bestMs: r2.medianMs });
    expect(v1.progress.records['counter-recovery/3'].bestMs).toBe(r1.medianMs);
    expect(v1.progress.landed.leadRound).toBe(r1.landed.leadRound);
    expect(v1.progress.landed.round).toBe(r3.landed.round);
    expect(advancedProgress(v1.progress)).toEqual({ drills: 2, tiers: 3 });
  });
});

describe('15.2 keys and titles', () => {
  it('parses per-tier keys and the highest tier passed', () => {
    expect(parseTier('react-defend/2')).toBe(2);
    expect(parseTier('react-defend')).toBeUndefined();
    expect(parseTier('react-defend/7')).toBeUndefined();
    const p = { completed: ['find-opening/1', 'find-opening/3', 'body10'] };
    expect(highestTierPassed(p, 'find-opening')).toBe(3);
    expect(highestTierPassed(p, 'react-defend')).toBe(0);
    expect(advancedTitle('counter-recovery/3')).toBe('Counter the recovery · Fight Pace');
    expect(advancedTitle('body10')).toBeNull();
    expect(advancedTitle('body10/2')).toBeNull();
    expect(advancedTitle('nonsense/1')).toBeNull();
  });

  it('the target ring marks the opening zone (core activities unchanged)', () => {
    expect(new TrainingController(activityById('body10')).ringTarget).toBe('body');
    expect(new TrainingController(activityById('practice')).ringTarget).toBe('body');
    expect(new TrainingController(activityById('head5')).ringTarget).toBe('head');
    expect(new TrainingController(activityById('react-defend'), { tier: 1 }).ringTarget).toBeNull();
    const t2 = new TrainingController(activityById('find-opening'), { tier: 2, seed: 7 });
    expect(t2.ringTarget).toBe(planRun('find-opening', 2, 7)[0].zone);
    expect(new TrainingController(activityById('find-opening'), { tier: 3 }).ringTarget).toBeNull(); // Fight Pace: only once it opens
  });
});

describe('15.2 replay', () => {
  const META = { ids: ['jae', 'hana'] as [string, string], belts: ['white', 'black'] as [string, string], names: ['Jae', 'Ha-na'] as [string, string], me: 0 as const, mode: 'training' as const, online: false, couch: false };
  function recorded(drill: DrillId, tier: Tier, policy: Policy, meta: typeof META & { activity?: string }) {
    const rec = new ReplayRecorder(meta);
    const r = run(drill, tier, policy, {
      onStep: (w, codes) => {
        rec.tick(w, w.events);
        for (const c of codes) rec.training(c);
      },
    });
    rec.complete(null);
    const set = rec.seal();
    return { r, set: set! };
  }

  it('counters and sharp openings become labelled training highlights; other outcomes do not', () => {
    const counter = recorded('counter-recovery', 3, counterWith('leadRound'), { ...META, activity: 'counter-recovery/3' });
    expect(counter.set.clips.length).toBeGreaterThan(0);
    expect(counter.set.clips.every((c) => c.label === 'Counterattack')).toBe(true);
    expect(counter.set.meta.activity).toBe('counter-recovery/3');
    const opening = recorded('find-opening', 1, kickOpening(0), { ...META, activity: 'find-opening/1' });
    expect(opening.set.clips.map((c) => c.label)).toContain('Clean opening');
    // Reads are not highlights (the partner's kick is blocked; nothing scores).
    const react = recorded('react-defend', 1, guardAfter(10), META);
    expect(react.set.clips.some((c) => c.label === 'Counterattack' || c.label === 'Clean opening' || c.label === 'Training combination')).toBe(false);
  });

  it('a set without activity (pre-15 meta) still records and seals; core “rep” is unchanged', () => {
    const rec = new ReplayRecorder(META);
    const w = makeWorld(1.0);
    for (let i = 0; i < 30; i++) {
      w.step([emptyIntent(), emptyIntent()]);
      rec.tick(w, w.events);
      w.events.length = 0;
    }
    rec.training('rep');
    rec.training('read');
    for (let i = 0; i < 200; i++) {
      w.step([emptyIntent(), emptyIntent()]);
      rec.tick(w, w.events);
      w.events.length = 0;
    }
    rec.complete(null);
    const set = rec.seal()!;
    expect(set.meta.activity).toBeUndefined();
    expect(set.clips.map((c) => c.label)).toEqual(['Training combination']);
  });
});
