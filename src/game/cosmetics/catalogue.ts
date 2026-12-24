import type { CharacterId } from '../render/characterFactory';
import type { HairBack, HairStyle } from '../render/hair';

/**
 * Phase 17A: the cosmetic catalogue. Every option here is presentation
 * only. It changes vertex colours and which hair pieces are built, never
 * a stat, hitbox, move or timing (the simulation never reads it). The belt
 * is not in the catalogue: it always shows the rank the player has earned.
 *
 * Colours are an approved, short list (no free colour picker), so every
 * look still reads as a Taekwondo athlete in a real dobok.
 */
export type HairColorId = 'natural' | 'black' | 'espresso' | 'chestnut' | 'auburn' | 'honey' | 'silver';
export type FacialId = 'clean' | 'stubble' | 'beard';
export type DobokId = 'white' | 'ivory' | 'black';
export type TrimId = 'plain' | 'black' | 'navy' | 'crimson' | 'gold';
export type GearStyleId = 'corner' | 'white' | 'black' | 'gold';
export type FeetId = 'graphite' | 'white';

/** One fighter's chosen look (ids only; resolved to colours by look.ts). */
export interface Loadout {
  hairStyle: HairStyle;
  hairBack: HairBack;
  hairColor: HairColorId;
  facial: FacialId;
  dobok: DobokId;
  trim: TrimId;
  headgear: GearStyleId;
  gloves: GearStyleId;
  feet: FeetId;
}

export type Slot = keyof Loadout;

export interface Option<T extends string = string> {
  id: T;
  label: string;
  /** sRGB swatch for the picker (and the render colour where it is fixed). */
  swatch?: string;
  /** Reward that unlocks it (absent: available from the start). */
  reward?: RewardId;
}

export const HAIR_STYLES: Option<HairStyle>[] = [
  { id: 'crop', label: 'Crop' },
  { id: 'coily', label: 'Coily' },
  { id: 'part', label: 'Side part' },
  { id: 'sleek', label: 'Sleek' },
  { id: 'fringe', label: 'Fringe' },
  { id: 'cornrows', label: 'Cornrows' },
];

export const HAIR_BACKS: Option<HairBack>[] = [
  { id: 'none', label: 'None' },
  { id: 'ponytail', label: 'Ponytail' },
  { id: 'bun', label: 'Bun' },
  { id: 'braid', label: 'Braid' },
];

/** Which back pieces suit each scalp style (a braid needs cornrows; a crop has nothing to tie). */
export const HAIR_BACK_FITS: Record<HairStyle, HairBack[]> = {
  crop: ['none'],
  coily: ['none', 'bun'],
  part: ['none', 'ponytail', 'bun'],
  sleek: ['none', 'ponytail', 'bun'],
  fringe: ['none', 'ponytail', 'bun'],
  cornrows: ['none', 'braid'],
};

/** Natural hair colours; 'natural' is the fighter's own. */
export const HAIR_COLORS: Option<HairColorId>[] = [
  { id: 'natural', label: 'Natural' },
  { id: 'black', label: 'Black', swatch: '#0f0c0b' },
  { id: 'espresso', label: 'Espresso', swatch: '#2b1a12' },
  { id: 'chestnut', label: 'Chestnut', swatch: '#4a2a18' },
  { id: 'auburn', label: 'Auburn', swatch: '#5a2414' },
  { id: 'honey', label: 'Honey', swatch: '#8a6038' },
  { id: 'silver', label: 'Silver', swatch: '#9a9894', reward: 'ten-wins' },
];

export const FACIALS: Option<FacialId>[] = [
  { id: 'clean', label: 'Clean-shaven' },
  { id: 'stubble', label: 'Stubble' },
  { id: 'beard', label: 'Short beard' },
];

/** Beard shadow strength by facial id (face.ts `beard`). */
export const BEARD: Record<FacialId, number> = { clean: 0, stubble: 0.3, beard: 0.6 };

/**
 * Facial hair is offered only on the faces that were designed with a jaw
 * shadow in mind (the others' face masks have no beard zone tuned for it).
 */
export const FACIAL_FITS: Record<CharacterId, FacialId[]> = {
  jae: ['clean', 'stubble', 'beard'],
  hana: ['clean'],
  tunde: ['clean', 'stubble', 'beard'],
  sofia: ['clean'],
  minjun: ['clean', 'stubble', 'beard'],
  amara: ['clean'],
};

export const DOBOKS: Option<DobokId>[] = [
  { id: 'white', label: 'Competition white' },
  { id: 'ivory', label: 'Ivory', swatch: '#ece4d2' },
  { id: 'black', label: 'Black', swatch: '#1c1c1f', reward: 'green-belt' },
];

/** Collar, lapel, sleeve and trouser hem bands. 'plain' keeps the dobok's own colour. */
export const TRIMS: Option<TrimId>[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'black', label: 'Black', swatch: '#151517' },
  { id: 'navy', label: 'Navy', swatch: '#1d2a4a' },
  { id: 'crimson', label: 'Crimson', swatch: '#7d1d22', reward: 'yellow-belt' },
  { id: 'gold', label: 'Gold', swatch: '#b48a35', reward: 'first-championship' },
];

/**
 * Headgear and gloves. 'corner' is the classic look: the whole piece in the
 * corner's red or blue. Another colour becomes the shell outside
 * Competitive; in Competitive (and every corner-locked match) the shell
 * stays red or blue and the colour moves to the rim and cuff.
 */
export const GEAR_STYLES: Option<GearStyleId>[] = [
  { id: 'corner', label: 'Corner colour' },
  { id: 'white', label: 'White', swatch: '#e9e8e4' },
  { id: 'black', label: 'Black', swatch: '#1a1b1e', reward: 'target-sweep' },
  { id: 'gold', label: 'Gold', swatch: '#b48a35', reward: 'three-time-champion' },
];

export const GLOVE_STYLES: Option<GearStyleId>[] = [
  { id: 'corner', label: 'Corner colour' },
  { id: 'white', label: 'White', swatch: '#e9e8e4' },
  { id: 'black', label: 'Black', swatch: '#1a1b1e', reward: 'combination-mastery' },
];

export const FEET: Option<FeetId>[] = [
  { id: 'graphite', label: 'Graphite', swatch: '#2a2c30' },
  { id: 'white', label: 'White', swatch: '#e2e1dc', reward: 'first-victory' },
];

// ── Rewards ──────────────────────────────────────────────────────────────

/**
 * Each reward is earned by an existing achievement (Phase 14), so unlocks
 * are a pure function of the folded profile: nothing new is stored or
 * synced to unlock them, and they follow the player to every device.
 */
export type RewardId = 'first-victory' | 'ten-wins' | 'yellow-belt' | 'green-belt' | 'target-sweep' | 'combination-mastery' | 'first-championship' | 'three-time-champion';

export interface RewardDef {
  id: RewardId;
  /** The item it unlocks, as the picker names it. */
  item: string;
  /** How to earn it (shown on the locked item). */
  how: string;
  source: 'Sparring' | 'Belts' | 'Training' | 'The Dojang Open';
}

export const REWARDS: RewardDef[] = [
  { id: 'first-victory', item: 'White foot protectors', how: 'Win a sparring match', source: 'Sparring' },
  { id: 'ten-wins', item: 'Silver hair', how: 'Win ten sparring matches', source: 'Sparring' },
  { id: 'yellow-belt', item: 'Crimson trim', how: 'Earn your Yellow belt', source: 'Belts' },
  { id: 'green-belt', item: 'Black dobok', how: 'Earn your Green belt', source: 'Belts' },
  { id: 'target-sweep', item: 'Black headgear', how: 'Complete all four target challenges', source: 'Training' },
  { id: 'combination-mastery', item: 'Black gloves', how: 'Complete all three combination drills', source: 'Training' },
  { id: 'first-championship', item: 'Gold trim', how: 'Win The Dojang Open', source: 'The Dojang Open' },
  { id: 'three-time-champion', item: 'Gold headgear', how: 'Win The Dojang Open three times', source: 'The Dojang Open' },
];

export const rewardOf = (id: RewardId) => REWARDS.find((r) => r.id === id)!;

/** The options of each slot (hair back and facial are further filtered by fit). */
export const SLOT_OPTIONS: Record<Slot, Option[]> = {
  hairStyle: HAIR_STYLES,
  hairBack: HAIR_BACKS,
  hairColor: HAIR_COLORS,
  facial: FACIALS,
  dobok: DOBOKS,
  trim: TRIMS,
  headgear: GEAR_STYLES,
  gloves: GLOVE_STYLES,
  feet: FEET,
};
