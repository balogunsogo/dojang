import { create } from 'zustand';
import type { Loadout, RewardId } from '../game/cosmetics/catalogue';
import { fit, lookOf, PRESET_SLOTS, type Wardrobe } from '../game/cosmetics/wardrobe';
import { profile } from '../game/profile/profile';
import type { CharacterId } from '../game/render/characterFactory';

/**
 * Phase 17A: the current owner's wardrobe for the UI. Every change is
 * written through the profile (local first; queued for the account when
 * signed in). Unlocks are derived from the folded profile, never stored.
 */
interface WardrobeStore {
  wardrobe: Wardrobe;
  unlocked: Set<RewardId>;
  /** The look a fighter wears (locked items fall back to the default). */
  look(id: CharacterId): Loadout;
  equip(id: CharacterId, look: Loadout): void;
  savePreset(id: CharacterId, slot: number, name: string, look: Loadout): void;
  deletePreset(id: CharacterId, slot: number): void;
}

const snapshot = () => ({ wardrobe: profile().wardrobe, unlocked: profile().unlocked() });

export const useWardrobe = create<WardrobeStore>((set, get) => ({
  ...snapshot(),
  look: (id) => lookOf(get().wardrobe, id, get().unlocked)!,
  equip: (id, look) => {
    const w = get().wardrobe;
    profile().setWardrobe({ ...w, equipped: { ...w.equipped, [id]: fit(id, look) } });
    set(snapshot());
  },
  savePreset: (id, slot, name, look) => {
    if (slot < 0 || slot >= PRESET_SLOTS) return;
    const w = get().wardrobe;
    const list = [...(w.presets[id] ?? Array<null>(PRESET_SLOTS).fill(null))];
    list[slot] = { name, look: fit(id, look) };
    profile().setWardrobe({ ...w, presets: { ...w.presets, [id]: list } });
    set(snapshot());
  },
  deletePreset: (id, slot) => {
    const w = get().wardrobe;
    const list = [...(w.presets[id] ?? [])];
    if (!list[slot]) return;
    list[slot] = null;
    const presets = { ...w.presets, [id]: list };
    if (!list.some(Boolean)) delete presets[id];
    profile().setWardrobe({ ...w, presets });
    set(snapshot());
  },
}));

// Sync, sign-in, sign-out and new rewards change it outside the UI: publish.
profile().subscribe(() => {
  const next = snapshot();
  const cur = useWardrobe.getState();
  if (cur.wardrobe !== next.wardrobe || [...next.unlocked].join() !== [...cur.unlocked].join()) useWardrobe.setState(next);
});

/** The Customize preview: headgear on or off and the fighter's turn (read by MenuBackdrop). */
interface LockerPreview {
  headgear: boolean;
  yaw: number;
  setHeadgear(on: boolean): void;
  setYaw(y: number): void;
  nudge(d: number): void;
}

const wrap = (y: number) => Math.atan2(Math.sin(y), Math.cos(y));

export const useLockerPreview = create<LockerPreview>((set, get) => ({
  headgear: false,
  yaw: 0,
  setHeadgear: (headgear) => set({ headgear }),
  setYaw: (y) => set({ yaw: wrap(y) }),
  nudge: (d) => set({ yaw: wrap(get().yaw + d) }),
}));
