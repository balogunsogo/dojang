import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORNER_COLORS, CHARACTERS, ROSTER } from '../src/game/render/characterFactory';
import { FACIAL_FITS, HAIR_BACK_FITS, type Loadout, REWARDS, SLOT_OPTIONS, type Slot } from '../src/game/cosmetics/catalogue';
import { cornerLocked, resolveLook } from '../src/game/cosmetics/look';
import { defaultLoadout, effectiveLoadout, emptyWardrobe, fit, lookKey, optionsFor, sanitizeLoadout, sanitizeWardrobe, unlockedRewards } from '../src/game/cosmetics/wardrobe';
import { ACHIEVEMENTS } from '../src/game/profile/achievements';
import { Profile } from '../src/game/profile/profile';
import { coreFingerprint } from './helpers/coreFingerprint';
import { MemKV } from './helpers/memkv';
import { MockCloud } from './helpers/mockCloud';

const ALL = new Set(REWARDS.map((r) => r.id));
const NONE = new Set<never>();
const custom: Loadout = { hairStyle: 'sleek', hairBack: 'bun', hairColor: 'auburn', facial: 'clean', dobok: 'black', trim: 'gold', headgear: 'white', gloves: 'black', feet: 'white' };

describe('Phase 17A cosmetics: catalogue and validation', () => {
  it('every reward is an existing achievement and unlocks exactly one item', () => {
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    for (const r of REWARDS) {
      expect(ids.has(r.id)).toBe(true);
      const items = Object.values(SLOT_OPTIONS).flat().filter((o) => o.reward === r.id);
      expect(items.length).toBe(1);
    }
  });

  it("each fighter's default look reproduces the original fighter (no visual change for existing players)", () => {
    for (const id of ROSTER) {
      const d = CHARACTERS[id];
      const look = resolveLook(id, 'chung', null, false);
      expect(look).toMatchObject({ hairStyle: d.hairStyle, hairBack: d.hairBack, hair: d.hair, dobok: d.dobok, trim: null, headgear: CORNER_COLORS.chung, headgearAccent: null, gloves: CORNER_COLORS.chung, glovesAccent: null, feet: '#2a2c30' });
      // The default facial detail keeps the designed beard (only Tunde has one).
      expect(look.beard).toBe(id === 'tunde' ? 0.45 : 0);
      // And the defaults are valid, compatible choices.
      expect(fit(id, defaultLoadout(id))).toEqual(defaultLoadout(id));
    }
  });

  it('sanitizes unknown, malformed and incompatible values', () => {
    expect(sanitizeLoadout('jae', null)).toEqual(defaultLoadout('jae'));
    expect(sanitizeLoadout('jae', { hairStyle: 'mohawk', dobok: 'pink', trim: 7 })).toEqual(defaultLoadout('jae'));
    // A braid needs cornrows; a crop can't be tied back.
    expect(sanitizeLoadout('amara', { hairStyle: 'crop', hairBack: 'braid' }).hairBack).toBe('none');
    expect(sanitizeLoadout('hana', { hairStyle: 'cornrows', hairBack: 'ponytail' }).hairBack).toBe('none');
    // Facial hair only where the face offers it.
    expect(sanitizeLoadout('hana', { facial: 'beard' }).facial).toBe('clean');
    expect(sanitizeLoadout('minjun', { facial: 'beard' }).facial).toBe('beard');
    const w = sanitizeWardrobe({ equipped: { jae: custom, zed: custom, constructor: custom }, presets: { jae: [{ name: '<script>', look: custom }, 'x', null, { name: 'extra', look: custom }] }, updatedAt: 'not a date' });
    expect(Object.keys(w.equipped)).toEqual(['jae']);
    expect(w.presets.jae).toHaveLength(3);
    expect(w.presets.jae![0]!.name).toBe('Preset 1');
    expect(w.presets.jae![1]).toBeNull();
    expect(w.updatedAt).toBeNull();
    expect(sanitizeWardrobe('garbage')).toEqual(emptyWardrobe());
  });

  it('offers only compatible options for every fighter and style', () => {
    for (const id of ROSTER) {
      expect(optionsFor(id, 'facial', defaultLoadout(id)).map((o) => o.id)).toEqual(FACIAL_FITS[id]);
      for (const style of SLOT_OPTIONS.hairStyle) {
        const look = { ...defaultLoadout(id), hairStyle: style.id } as Loadout;
        expect(optionsFor(id, 'hairBack', look).map((o) => o.id)).toEqual(HAIR_BACK_FITS[look.hairStyle]);
      }
    }
  });

  it('locked items are worn as the default until earned; the stored choice is kept', () => {
    const worn = effectiveLoadout('sofia', custom, NONE);
    expect(worn.dobok).toBe('white'); // black dobok: Green belt
    expect(worn.trim).toBe('plain'); // gold trim: first championship
    expect(worn.gloves).toBe('corner'); // black gloves: combination drills
    expect(worn.feet).toBe('graphite'); // white feet: first victory
    expect(worn.hairColor).toBe('auburn'); // free
    expect(worn.headgear).toBe('white'); // free
    expect(effectiveLoadout('sofia', custom, ALL)).toEqual(custom);
  });

  it('unlocks follow earned achievements only', () => {
    expect([...unlockedRewards({ earned: {} })]).toEqual([]);
    expect([...unlockedRewards({ earned: { 'yellow-belt': null, 'first-victory': '2026-12-01T00:00:00Z', 'beat-red': null } })].sort()).toEqual(['first-victory', 'yellow-belt']);
  });
});

describe('Phase 17A cosmetics: corners and belts', () => {
  it('Competitive and friend matches keep red/blue headgear and gloves; the colour moves to the rim and cuff', () => {
    for (const corner of ['chung', 'hong'] as const) {
      const locked = resolveLook('jae', corner, custom, true);
      expect(locked.headgear).toBe(CORNER_COLORS[corner]);
      expect(locked.gloves).toBe(CORNER_COLORS[corner]);
      expect(locked.headgearAccent).not.toBeNull();
      expect(locked.glovesAccent).not.toBeNull();
      const free = resolveLook('jae', corner, custom, false);
      expect(free.headgear).not.toBe(CORNER_COLORS[corner]);
      expect(free.headgearAccent).toBe(CORNER_COLORS[corner]);
    }
    expect(cornerLocked('competitive', false)).toBe(true);
    expect(cornerLocked('arcade', true)).toBe(true);
    expect(cornerLocked('arcade', false)).toBe(false);
    expect(cornerLocked('training', false)).toBe(false);
  });

  it('a look has no belt field: the belt always comes from progression', () => {
    for (const slot of Object.keys(SLOT_OPTIONS) as Slot[]) expect(slot).not.toMatch(/belt/i);
    expect(Object.keys(resolveLook('hana', 'chung', custom, false))).not.toContain('belt');
  });
});

describe('Phase 17A cosmetics: purely visual', () => {
  it('the simulation, rules, AI, input, netcode and progression never import cosmetics', () => {
    const roots = ['combat', 'rules', 'ai', 'input', 'netplay', 'training', 'tournament', 'progress', 'anim'].map((d) => join('src/game', d));
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/cosmetics\//);
  });

  it('GameSession only hands looks to the renderer and the replay meta', () => {
    const src = readFileSync('src/game/GameSession.ts', 'utf8');
    const uses = src.split('\n').filter((l) => /\blooks?\b/.test(l) && !/^\s*(\*|\/\/|\/\*|import )/.test(l));
    for (const l of uses) expect(l).toMatch(/looks\?: \[Loadout|looks: this\.looks|get looks|const looks = this\.looks|resolveLook\(|createCharacter\(.*look: looks\[i\]/);
  });

  it('the core technique fingerprint still matches the golden values recorded on main', () => {
    const golden = JSON.parse(readFileSync('tests/fixtures/core-fingerprint-main.json', 'utf8'));
    expect(coreFingerprint()).toEqual(golden);
  });

  it('look keys are stable and distinct', () => {
    expect(lookKey(custom)).toBe(lookKey({ ...custom }));
    expect(lookKey(custom)).not.toBe(lookKey(defaultLoadout('jae')));
  });
});

// ---- Storage and sync ----

let t = Date.parse('2026-12-20T10:00:00Z');
const clock = () => new Date((t += 1000));

describe('Phase 17A cosmetics: guest storage', () => {
  it("a guest's look survives a reload and stays with that owner only", () => {
    const kv = new MemKV();
    const p = new Profile(kv, clock);
    p.setWardrobe({ ...p.wardrobe, equipped: { amara: { ...defaultLoadout('amara'), hairColor: 'honey', trim: 'navy' } } });
    const again = new Profile(kv, clock);
    expect(again.wardrobe.equipped.amara?.hairColor).toBe('honey');
    expect(again.wardrobe.updatedAt).not.toBeNull();
    // Guests never queue a cloud write.
    expect(again.sync.wardrobeDirty).toBe(false);
    // Another owner on the same device starts with the defaults.
    again.switchTo({ owner: 'guest:00000000-0000-4000-8000-00000000beef' });
    expect(again.wardrobe.equipped).toEqual({});
  });

  it('corrupt stored data loads as the defaults', () => {
    const kv = new MemKV();
    const p = new Profile(kv, clock);
    kv.setItem(`dojang.wardrobe.${p.owner.owner}.v1`, '{not json');
    expect(new Profile(kv, clock).wardrobe).toEqual(emptyWardrobe());
  });
});

describe('Phase 17A cosmetics: account sync', () => {
  let stops: (() => void)[] = [];
  afterEach(() => {
    for (const s of stops) s();
    stops = [];
  });

  async function device(kv: MemKV, cloud: MockCloud) {
    vi.resetModules();
    const prof = await import('../src/game/profile/profile');
    const p = new prof.Profile(kv, clock);
    prof.setProfileForTests(p);
    const flow = await import('../src/store/accountFlow');
    const sync = await import('../src/game/profile/sync');
    flow.setCloud(cloud);
    stops.push(() => sync.stopSync());
    return { p, flow, sync };
  }
  type Dev = Awaited<ReturnType<typeof device>>;
  const signIn = async (d: Dev, cloud: MockCloud, email: string) => {
    d.flow.useFlow.getState().set({ email, codeSentAt: Date.now() });
    await d.flow.verifyCode(cloud.code);
    await d.sync.syncNow();
  };

  it("a guest's look comes along when connecting, then reaches a second device", async () => {
    const cloud = new MockCloud();
    const a = await device(new MemKV(), cloud);
    a.p.setWardrobe({ ...a.p.wardrobe, equipped: { tunde: { ...defaultLoadout('tunde'), facial: 'stubble', trim: 'black' } } });
    await signIn(a, cloud, 'player@example.com');
    const uid = cloud.users.get('player@example.com')!;
    expect(cloud.wardrobes.get(uid)?.version).toBe(1);
    expect(a.p.sync.wardrobeDirty).toBe(false);

    const b = await device(new MemKV(), cloud);
    await signIn(b, cloud, 'player@example.com');
    expect(b.p.wardrobe.equipped.tunde?.facial).toBe('stubble');
    expect(b.p.sync.wardrobeVersion).toBe(1);
  });

  it('edits sync with a version check; the most recent edit wins a conflict', async () => {
    const cloud = new MockCloud();
    const a = await device(new MemKV(), cloud);
    await signIn(a, cloud, 'two@example.com');
    a.p.setWardrobe({ ...a.p.wardrobe, equipped: { jae: { ...defaultLoadout('jae'), trim: 'navy' } } });
    await a.sync.syncNow();
    const uid = cloud.users.get('two@example.com')!;
    expect((cloud.wardrobes.get(uid)!.wardrobe as { equipped: { jae: Loadout } }).equipped.jae.trim).toBe('navy');

    // Another device wrote meanwhile (newer edit): this device's older pending change yields.
    a.p.wardrobe = { ...a.p.wardrobe, equipped: { jae: { ...defaultLoadout('jae'), trim: 'black' } }, updatedAt: '2026-12-01T00:00:00.000Z' };
    a.p.sync.wardrobeDirty = true;
    const newer = { version: 1, equipped: { jae: { ...defaultLoadout('jae'), hairColor: 'honey' } }, presets: {}, updatedAt: '2030-01-01T00:00:00.000Z' };
    cloud.wardrobes.set(uid, { wardrobe: newer, version: 2 });
    await a.sync.syncNow();
    expect(a.p.wardrobe.equipped.jae?.hairColor).toBe('honey');
    expect(a.p.sync.wardrobeVersion).toBe(2);
    expect(a.p.sync.wardrobeDirty).toBe(false);

    // A newer local edit wins over an older server copy.
    a.p.setWardrobe({ ...a.p.wardrobe, equipped: { jae: { ...defaultLoadout('jae'), trim: 'black' } } });
    cloud.wardrobes.set(uid, { wardrobe: { ...newer, updatedAt: '2026-01-01T00:00:00.000Z' }, version: 3 });
    await a.sync.syncNow();
    expect(cloud.wardrobes.get(uid)!.version).toBe(4);
    expect((cloud.wardrobes.get(uid)!.wardrobe as { equipped: { jae: Loadout } }).equipped.jae.trim).toBe('black');
  });

  it('progress still syncs when the server has no Phase 17 tables yet; looks upload once they appear', async () => {
    const cloud = new MockCloud();
    cloud.missing = new Set(['wardrobe', 'rivals']);
    const a = await device(new MemKV(), cloud);
    await signIn(a, cloud, 'four@example.com');
    const uid = cloud.users.get('four@example.com')!;
    a.p.setWardrobe({ ...a.p.wardrobe, equipped: { amara: { ...defaultLoadout('amara'), trim: 'navy' } } });
    a.p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    await a.sync.syncNow();
    expect(a.p.pending()).toHaveLength(0);
    expect(cloud.eventsOf(uid).some((e) => e.kind === 'match.finished')).toBe(true);
    expect(a.p.sync.wardrobeDirty).toBe(true);

    // A second, already signed-in device still pulls progress recorded later.
    const b = await device(new MemKV(), cloud);
    await signIn(b, cloud, 'four@example.com');
    const wins = (d: Dev) => d.p.events.filter((e) => e.kind === 'match.finished').length;
    expect(wins(b)).toBe(1);
    a.p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(wins(b)).toBe(2);

    // The migration lands: the queued look uploads on the next sync.
    cloud.missing.clear();
    await a.sync.syncNow();
    expect(a.p.sync.wardrobeDirty).toBe(false);
    expect(cloud.wardrobes.get(uid)?.version).toBe(1);
  });

  it('a failed wardrobe write keeps the change queued without touching progression', async () => {
    const cloud = new MockCloud();
    const a = await device(new MemKV(), cloud);
    await signIn(a, cloud, 'three@example.com');
    const events = cloud.rows.length;
    a.p.setWardrobe({ ...a.p.wardrobe, equipped: { hana: { ...defaultLoadout('hana'), hairColor: 'chestnut' } } });
    cloud.fail = 'unavailable';
    cloud.failTimes = 50;
    await a.sync.syncNow();
    expect(a.p.sync.wardrobeDirty).toBe(true);
    expect(cloud.rows.length).toBe(events);
    cloud.fail = null;
    cloud.failTimes = 0;
    await a.sync.syncNow();
    expect(a.p.sync.wardrobeDirty).toBe(false);
  });
});
