import { CHARACTERS, type CharacterId, isCharacterId, ROSTER } from '../render/characterFactory';
import type { ProfileView } from '../profile/types';
import { FACIAL_FITS, HAIR_BACK_FITS, type Loadout, type Option, type RewardId, REWARDS, type Slot, SLOT_OPTIONS } from './catalogue';

/**
 * A player's wardrobe: the look each fighter wears, and up to three saved
 * presets per fighter. Stored per owner (guests locally, signed-in players
 * also in Supabase), validated on every read so a corrupt, older or newer
 * save can never produce an invalid look.
 */
export const PRESET_SLOTS = 3;

export interface Preset {
  name: string;
  look: Loadout;
}

export interface Wardrobe {
  version: 1;
  /** The look each fighter wears (absent: the fighter's default). */
  equipped: Partial<Record<CharacterId, Loadout>>;
  /** Saved presets per fighter: PRESET_SLOTS entries, null for an empty slot. */
  presets: Partial<Record<CharacterId, (Preset | null)[]>>;
  /** When the player last changed it (ISO). */
  updatedAt: string | null;
}

export const emptyWardrobe = (): Wardrobe => ({ version: 1, equipped: {}, presets: {}, updatedAt: null });

/** The look a fighter was designed with (the Phase 10 defaults). */
export function defaultLoadout(id: CharacterId): Loadout {
  const d = CHARACTERS[id];
  return {
    hairStyle: d.hairStyle,
    hairBack: d.hairBack,
    hairColor: 'natural',
    facial: id === 'tunde' ? 'beard' : 'clean',
    dobok: 'white',
    trim: 'plain',
    headgear: 'corner',
    gloves: 'corner',
    feet: 'graphite',
  };
}

const SLOTS = Object.keys(SLOT_OPTIONS) as Slot[];
const known = (slot: Slot, v: unknown) => typeof v === 'string' && SLOT_OPTIONS[slot].some((o) => o.id === v);

/** Options of a slot that suit this fighter and the rest of the look. */
export function optionsFor(id: CharacterId, slot: Slot, look: Loadout): Option[] {
  const all = SLOT_OPTIONS[slot];
  if (slot === 'hairBack') return all.filter((o) => HAIR_BACK_FITS[look.hairStyle].includes(o.id as Loadout['hairBack']));
  if (slot === 'facial') return all.filter((o) => FACIAL_FITS[id].includes(o.id as Loadout['facial']));
  return all;
}

/** Make any stored value a valid look for this fighter: unknown ids take the default, then fits are enforced. */
export function sanitizeLoadout(id: CharacterId, raw: unknown): Loadout {
  const def = defaultLoadout(id);
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...def };
  for (const s of SLOTS) if (known(s, r[s])) (out as Record<Slot, string>)[s] = r[s] as string;
  return fit(id, out);
}

/** Enforce compatibility: a back piece the scalp style can't carry, a facial detail the face doesn't offer. */
export function fit(id: CharacterId, look: Loadout): Loadout {
  const out = { ...look };
  if (!HAIR_BACK_FITS[out.hairStyle].includes(out.hairBack)) out.hairBack = HAIR_BACK_FITS[out.hairStyle].includes(CHARACTERS[id].hairBack) ? CHARACTERS[id].hairBack : 'none';
  if (!FACIAL_FITS[id].includes(out.facial)) out.facial = FACIAL_FITS[id][0];
  return out;
}

const PRESET_NAME = /^[\p{L}\p{N} '’-]{1,20}$/u;

export function sanitizeWardrobe(raw: unknown): Wardrobe {
  const w = emptyWardrobe();
  if (!raw || typeof raw !== 'object') return w;
  const r = raw as Record<string, unknown>;
  const eq = r.equipped && typeof r.equipped === 'object' ? (r.equipped as Record<string, unknown>) : {};
  const pr = r.presets && typeof r.presets === 'object' ? (r.presets as Record<string, unknown>) : {};
  for (const id of ROSTER) {
    if (eq[id] !== undefined) w.equipped[id] = sanitizeLoadout(id, eq[id]);
    const list = pr[id];
    if (Array.isArray(list)) {
      const slots: (Preset | null)[] = [];
      for (let i = 0; i < PRESET_SLOTS; i++) {
        const p = list[i] as { name?: unknown; look?: unknown } | null | undefined;
        slots.push(p && typeof p === 'object' && p.look ? { name: typeof p.name === 'string' && PRESET_NAME.test(p.name) ? p.name : `Preset ${i + 1}`, look: sanitizeLoadout(id, p.look) } : null);
      }
      if (slots.some(Boolean)) w.presets[id] = slots;
    }
  }
  w.updatedAt = typeof r.updatedAt === 'string' && !Number.isNaN(Date.parse(r.updatedAt)) ? r.updatedAt : null;
  return w;
}

/** True when the wardrobe holds anything other than the defaults. */
export function isCustomized(w: Wardrobe): boolean {
  return Object.keys(w.equipped).length > 0 || Object.keys(w.presets).length > 0;
}

// ── Unlocks ──────────────────────────────────────────────────────────────

/** Rewards earned: each is an achievement the folded profile has earned. */
export function unlockedRewards(view: Pick<ProfileView, 'earned'>): Set<RewardId> {
  return new Set(REWARDS.filter((r) => r.id in view.earned).map((r) => r.id));
}

export const isUnlocked = (o: Option, unlocked: Set<RewardId>) => !o.reward || unlocked.has(o.reward);

/**
 * The look actually worn: any item whose reward isn't earned (for example
 * after a progress reset) falls back to the default for that slot. The
 * stored choice is kept, so it returns once the reward is earned again.
 */
export function effectiveLoadout(id: CharacterId, look: Loadout | undefined, unlocked: Set<RewardId>): Loadout {
  const def = defaultLoadout(id);
  if (!look) return def;
  const out = { ...look };
  for (const s of SLOTS) {
    const o = SLOT_OPTIONS[s].find((x) => x.id === out[s]);
    if (!o || !isUnlocked(o, unlocked)) (out as Record<Slot, string>)[s] = def[s];
  }
  return fit(id, out);
}

/** The worn look for a fighter from a wardrobe (null-safe for any id). */
export function lookOf(w: Wardrobe, id: string, unlocked: Set<RewardId>): Loadout | null {
  if (!isCharacterId(id)) return null;
  return effectiveLoadout(id, w.equipped[id], unlocked);
}

export const sameLook = (a: Loadout, b: Loadout) => SLOTS.every((s) => a[s] === b[s]);

/** Stable short key of a look (render caches). */
export const lookKey = (l: Loadout) => SLOTS.map((s) => l[s]).join('.');
