import { describe, expect, it } from 'vitest';
import { AIController, AI_PROFILES } from '../src/game/ai/AIController';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import type { FighterStats } from '../src/game/combat/Fighter';
import { MOVES, resolveHeight, startupOf } from '../src/game/combat/moves';
import { ATTACK_KINDS, type AttackKind, CORE_KINDS, emptyIntent, type FighterIntent, type TargetHeight } from '../src/game/input/actions';
import { InputManager } from '../src/game/input/InputManager';
import { SLOTS, slotKind, slotOf, TECHNIQUE_SETS } from '../src/game/input/techniqueSets';
import { ATTACK_MASK, decodeIntent, encodeIntent } from '../src/game/netplay/inputCodec';
import { NET_VERSION } from '../src/game/netplay/NetClient';
import { TECHNIQUE_NAME } from '../src/game/profile/mastery';
import { FighterView, ROW, writeRow } from '../src/game/replay/format';
import { ArcadeRules } from '../src/game/rules/rules';
import { how } from '../src/game/training/Coach';
import { setActiveTechniqueSet } from '../src/game/input/techniqueSets';
import { migrateSettings } from '../src/store/useGameStore';
import { coreFingerprint } from './helpers/coreFingerprint';
import golden from './fixtures/core-fingerprint-main.json';

const NEW: AttackKind[] = ['axe', 'leadAxe', 'hook', 'push', 'twist'];
const STATS: FighterStats = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };

function makeWorld(gap = 1.0, x = 0) {
  const w = new CombatWorld(ArcadeRules, [STATS, STATS]);
  w.skipIntro = true;
  w.resetMatch();
  w.events.length = 0;
  const [a, b] = w.fighters;
  a.x = 0;
  a.z = 0;
  a.yaw = 0;
  b.x = x;
  b.z = gap;
  b.yaw = Math.PI;
  return w;
}
const atk = (kind: AttackKind, height: TargetHeight = 'body'): FighterIntent => ({ ...emptyIntent(), attack: kind, height });
const idle = () => emptyIntent();

describe('Phase 16A: technique ids', () => {
  it('appends the five techniques after the original eight (never reordered)', () => {
    expect(ATTACK_KINDS.slice(0, 8)).toEqual(['punch', 'front', 'round', 'side', 'back', 'leadFront', 'leadRound', 'leadSide']);
    expect(CORE_KINDS).toEqual(ATTACK_KINDS.slice(0, 8));
    expect(ATTACK_KINDS.slice(8, 13)).toEqual(NEW);
    for (const k of ATTACK_KINDS) expect(MOVES[k].id).toBe(k);
  });

  it('the new techniques are not turning techniques and use the documented limbs', () => {
    for (const k of NEW) {
      expect(MOVES[k].turning).toBe(false);
      expect(MOVES[k].turnDegrees).toBe(0);
      expect(MOVES[k].aiWeight).toBeLessThan(1);
      expect(TECHNIQUE_NAME[k]).toBeTruthy();
    }
    expect(MOVES.axe.limb).toBe('rearFoot');
    expect(MOVES.leadAxe.limb).toBe('leadFoot');
    expect(MOVES.push.limb).toBe('leadFoot');
  });

  it('head-only techniques promote a body request to head; others keep the request', () => {
    expect(resolveHeight(MOVES.axe, 'body')).toBe('head');
    expect(resolveHeight(MOVES.hook, 'body')).toBe('head');
    expect(resolveHeight(MOVES.push, 'head')).toBe('body');
    expect(resolveHeight(MOVES.twist, 'head')).toBe('head');
    expect(resolveHeight(MOVES.round, 'head')).toBe('head');
    expect(resolveHeight(MOVES.punch, 'head')).toBe('body');
  });
});

describe('Phase 16A: the original eight are unchanged', () => {
  it('strike points and a scripted exchange match the values recorded on main', () => {
    expect(coreFingerprint()).toEqual(golden);
  });
});

describe('Phase 16A: strike paths', () => {
  const sample = (kind: AttackKind, height: TargetHeight, gap = 1.0) => {
    const w = makeWorld(gap);
    w.step([atk(kind, height), idle()]);
    // Past startup, so the impact distance is latched to the opponent.
    for (let t = 0; t < startupOf(MOVES[kind], resolveHeight(MOVES[kind], height)); t++) w.step([idle(), idle()]);
    const f = w.fighters[0];
    // Remove root motion so samples compare across distances.
    return [0, 0.25, 0.5, 0.75, 1].map((p) => {
      const q = f.strikePoint(p);
      return [q[0] - f.x, q[1], q[2] - f.z];
    });
  };

  it('the axe descends onto the head: high to low, no lateral drift', () => {
    const pts = sample('axe', 'head');
    for (let i = 1; i < pts.length; i++) expect(pts[i][1]).toBeLessThanOrEqual(pts[i - 1][1] + 1e-9);
    expect(pts[0][1] - pts[4][1]).toBeGreaterThan(0.5);
    for (const p of pts) expect(Math.abs(p[0] + 0.04)).toBeLessThan(1e-6);
    expect(pts[4][1]).toBeCloseTo(1.4, 6);
  });

  it('the hook sweeps laterally across the head at head height', () => {
    const pts = sample('hook', 'head');
    for (let i = 1; i < pts.length; i++) expect(pts[i][0]).toBeLessThan(pts[i - 1][0]);
    expect(pts[0][0] - pts[4][0]).toBeGreaterThan(0.5);
    for (const p of pts) expect(p[1]).toBeGreaterThan(1.5);
  });

  it('the twisting kick travels on an angle from the inside line out and up', () => {
    const pts = sample('twist', 'body');
    expect(pts[0][0]).toBeGreaterThan(pts[4][0] + 0.2);
    expect(pts[4][2]).toBeGreaterThan(pts[0][2] + 0.4);
    expect(pts[4][1]).toBeGreaterThan(pts[0][1]);
  });

  it('paths mirror for southpaw and rotate with facing', () => {
    const w = makeWorld(1.0);
    const f = w.fighters[0];
    w.step([atk('hook', 'head'), idle()]);
    const ortho = f.strikePoint(0);
    const w2 = makeWorld(1.0);
    w2.fighters[0].stance = 'southpaw';
    w2.step([atk('hook', 'head'), idle()]);
    const south = w2.fighters[0].strikePoint(0);
    expect(south[0]).toBeCloseTo(-ortho[0], 6);
    expect(south[1]).toBeCloseTo(ortho[1], 6);
  });

  it('the distance latch pulls a path in for a close opponent (ends on the target)', () => {
    const near = sample('axe', 'head', 0.8);
    const far = sample('axe', 'head', 1.2);
    expect(near[4][2]).toBeLessThan(far[4][2]);
  });

  it('the push is a straight strike (no path) at body height', () => {
    expect(MOVES.push.path).toBeUndefined();
    expect(MOVES.push.heights).toEqual(['body']);
  });
});

describe('Phase 16A: contact', () => {
  for (const kind of NEW) {
    it(`${kind} lands once in range, only during its active window`, () => {
      const w = makeWorld(1.0);
      const h: TargetHeight = MOVES[kind].heights.includes('head') ? 'head' : 'body';
      const hits: number[] = [];
      for (let t = 0; t < MOVES[kind].startup + MOVES[kind].active + MOVES[kind].recovery + 4; t++) {
        w.events.length = 0;
        w.step([t === 0 ? atk(kind, h) : idle(), idle()]);
        for (const e of w.events) if (e.type === 'hit') hits.push(t);
      }
      expect(hits.length, kind).toBe(1);
      expect(hits[0]).toBeGreaterThanOrEqual(MOVES[kind].startup - 1);
      expect(hits[0]).toBeLessThan(MOVES[kind].startup + MOVES[kind].active + 1);
    });

    it(`${kind} whiffs out of range`, () => {
      const w = makeWorld(2.6);
      const types: string[] = [];
      for (let t = 0; t < 60; t++) {
        w.events.length = 0;
        w.step([t === 0 ? atk(kind) : idle(), idle()]);
        for (const e of w.events) types.push(e.type);
      }
      expect(types).toContain('whiff');
      expect(types).not.toContain('hit');
    });
  }

  it('a guard blocks the new techniques from the front', () => {
    for (const kind of NEW) {
      const w = makeWorld(1.0);
      const types: string[] = [];
      for (let t = 0; t < 40; t++) {
        w.events.length = 0;
        w.step([t === 0 ? atk(kind, 'head') : idle(), { ...emptyIntent(), guard: true }]);
        for (const e of w.events) types.push(e.type);
      }
      expect(types, kind).toContain('block');
    }
  });

  it('the push drives the opponent back further than a lead roundhouse', () => {
    const shove = (kind: AttackKind) => {
      const w = makeWorld(1.0);
      for (let t = 0; t < 40; t++) w.step([t === 0 ? atk(kind) : idle(), idle()]);
      return w.fighters[1].z;
    };
    expect(shove('push')).toBeGreaterThan(shove('leadRound') + 0.1);
  });
});

describe('Phase 16A: input codec and replay', () => {
  it('round-trips all thirteen techniques in five bits and keeps legacy values', () => {
    expect(ATTACK_MASK).toBe(31);
    expect(ATTACK_KINDS.length).toBeLessThanOrEqual(ATTACK_MASK);
    const out = emptyIntent();
    for (const k of ATTACK_KINDS) {
      for (const h of ['body', 'head'] as const) {
        const i = { ...emptyIntent(), moveX: -0.5, moveZ: 1, guard: true, attack: k, height: h };
        const n = encodeIntent(i);
        decodeIntent(n, out);
        expect(out.attack).toBe(k);
        expect(out.height).toBe(h);
        expect(out.guard).toBe(true);
      }
    }
    // An original technique encodes exactly as the 4-bit layout did.
    expect(encodeIntent(atk('leadSide')) >> 20).toBe(8);
    expect(encodeIntent(atk('twist')) >> 20).toBe(13);
  });

  it('online builds carry a protocol tag so mismatched peers are rejected', () => {
    // Phase 16 introduced protocol 2; later phases may only raise it (17B: 3).
    expect(Number(/^p(\d+)\./.exec(NET_VERSION)?.[1])).toBeGreaterThanOrEqual(2);
    expect(NET_VERSION.length).toBeLessThanOrEqual(32);
  });

  it('replay rows store and restore the new techniques and their hit reactions', () => {
    for (const kind of NEW) {
      const w = makeWorld(1.0);
      const v = new FighterView(0);
      const d = new FighterView(1);
      const row = new Float32Array(ROW);
      let seenAttack = false;
      let seenReaction = false;
      for (let t = 0; t < 40; t++) {
        w.step([t === 0 ? atk(kind, 'head') : idle(), idle()]);
        writeRow(row, 0, w);
        v.read(row, 0);
        d.read(row, 0);
        if (v.attack) {
          expect(v.attack.move.id).toBe(kind);
          seenAttack = true;
        }
        if (d.hitReaction) {
          expect(d.hitReaction.kind).toBe(kind);
          seenReaction = true;
        }
      }
      expect(seenAttack, kind).toBe(true);
      expect(seenReaction, kind).toBe(true);
    }
  });
});

describe('Phase 16A: technique sets', () => {
  it('Core maps every slot to itself (the default controls are unchanged)', () => {
    for (const s of SLOTS) expect(slotKind('core', s)).toBe(s);
    expect(migrateSettings({}).techniqueSet).toBe('core');
    expect(migrateSettings({ techniqueSet: 'nonsense' }).techniqueSet).toBe('core');
    expect(migrateSettings({ techniqueSet: 'precision' }).techniqueSet).toBe('precision');
  });

  it('Precision reaches all five new techniques and keeps both roundhouses', () => {
    const kinds = Object.values(TECHNIQUE_SETS.precision.slots);
    for (const k of NEW) expect(kinds).toContain(k);
    expect(slotKind('precision', 'round')).toBe('round');
    expect(slotKind('precision', 'leadRound')).toBe('leadRound');
    expect(slotOf('precision', 'front')).toBeNull();
    expect(slotOf('precision', 'hook')).toBe('side');
  });

  it('the input layer maps slots before the intent leaves the device', () => {
    const im = new InputManager({ pointer: false });
    const take = () => {
      const a = im.poll().attack;
      im.consumeEdges();
      return a;
    };
    im.press('front');
    expect(take()).toBe('front');
    im.techniqueSet = 'precision';
    im.press('front');
    expect(take()).toBe('axe');
    im.press('leadFront');
    expect(take()).toBe('push');
    im.press('back');
    expect(take()).toBe('twist');
    im.press('punch');
    expect(take()).toBe('punch');
  });

  it('coach hints name the slot for the active set, or point to the set that has it', () => {
    setActiveTechniqueSet('precision');
    expect(how('axe', 'keyboard')).toBe('press K');
    expect(how('push', 'keyboard')).toBe('hold F, press K');
    expect(how('hook', 'classic')).toBe('tap Hook');
    expect(how('front', 'keyboard')).toMatch(/Core/);
    setActiveTechniqueSet('core');
    expect(how('front', 'keyboard')).toBe('press K');
    expect(how('axe', 'keyboard')).toMatch(/Precision/);
  });
});

describe('Phase 16A: AI opt-in', () => {
  it('White belt never uses the new techniques; stronger profiles do, sparingly', () => {
    expect(AI_PROFILES.easy.expanded ?? 0).toBe(0);
    const usage = (diff: 'easy' | 'normal' | 'hard') => {
      const w = new CombatWorld(ArcadeRules, [STATS, STATS]);
      w.skipIntro = true;
      w.resetMatch();
      const ai = [new AIController(diff, 11), new AIController(diff, 23)];
      let core = 0;
      let added = 0;
      for (let t = 0; t < 60 * 90 && w.phase !== 'match-over'; t++) {
        w.events.length = 0;
        w.step([ai[0].think(w, w.fighters[0], w.fighters[1]), ai[1].think(w, w.fighters[1], w.fighters[0])]);
        for (const e of w.events) if (e.type === 'attack') (NEW.includes(e.move.id as AttackKind) ? added++ : core++);
      }
      return { core, added };
    };
    expect(usage('easy').added).toBe(0);
    const hard = usage('hard');
    expect(hard.core).toBeGreaterThan(hard.added);
  });
});
