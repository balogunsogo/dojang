import { CHARACTERS, CORNER_COLORS, type CharacterId } from '../render/characterFactory';
import type { HairBack, HairStyle } from '../render/hair';
import { BEARD, DOBOKS, FEET, GEAR_STYLES, GLOVE_STYLES, HAIR_COLORS, type Loadout, TRIMS } from './catalogue';
import { defaultLoadout } from './wardrobe';

/**
 * A look resolved to what the renderer needs (sRGB hex strings). With
 * `cornerLock` (Competitive and every match against a friend), headgear
 * and gloves keep the corner's red or blue shell and a chosen colour moves
 * to the rim and cuff, so the corners stay readable at a glance. The hogu
 * is always the corner colour, and the belt is never part of a look.
 */
export interface Look {
  hairStyle: HairStyle;
  hairBack: HairBack;
  hair: string;
  /** Beard shadow strength (face.ts). */
  beard: number;
  dobok: string;
  /** Collar, lapel and hem band colour; null = the dobok's own shade. */
  trim: string | null;
  headgear: string;
  headgearAccent: string | null;
  gloves: string;
  glovesAccent: string | null;
  feet: string;
}

const swatch = (list: { id: string; swatch?: string }[], id: string) => list.find((o) => o.id === id)?.swatch;

/** The off-whites the fighters were designed with keep their own tint for 'white'. */
const dobokHex = (id: CharacterId, d: Loadout['dobok']) => (d === 'white' ? CHARACTERS[id].dobok : (swatch(DOBOKS, d) ?? CHARACTERS[id].dobok));

export function resolveLook(id: CharacterId, corner: 'chung' | 'hong', loadout: Loadout | null | undefined, cornerLock: boolean): Look {
  const l = loadout ?? defaultLoadout(id);
  const def = CHARACTERS[id];
  const cornerHex = CORNER_COLORS[corner];
  const piece = (style: Loadout['headgear'], list: typeof GEAR_STYLES) => {
    const hex = style === 'corner' ? null : (swatch(list, style) ?? null);
    if (!hex) return { shell: cornerHex, accent: null };
    return cornerLock ? { shell: cornerHex, accent: hex } : { shell: hex, accent: cornerHex };
  };
  const hg = piece(l.headgear, GEAR_STYLES);
  const gl = piece(l.gloves, GLOVE_STYLES);
  return {
    hairStyle: l.hairStyle,
    hairBack: l.hairBack,
    hair: l.hairColor === 'natural' ? def.hair : (swatch(HAIR_COLORS, l.hairColor) ?? def.hair),
    beard: l.facial === 'beard' && id === 'tunde' ? 0.45 : BEARD[l.facial],
    dobok: dobokHex(id, l.dobok),
    trim: l.trim === 'plain' ? null : (swatch(TRIMS, l.trim) ?? null),
    headgear: hg.shell,
    headgearAccent: hg.accent,
    gloves: gl.shell,
    glovesAccent: gl.accent,
    feet: swatch(FEET, l.feet) ?? '#2a2c30',
  };
}

/** Matches that keep the red/blue gear readable: Competitive (the Open included) and any match against a friend. */
export const cornerLocked = (mode: 'arcade' | 'competitive' | 'training', vsFriend: boolean) => mode === 'competitive' || vsFriend;
