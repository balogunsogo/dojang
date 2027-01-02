import { TECHNIQUE_SET_IDS as ids, type TechniqueSetId } from './techniqueSets';

export const SET_HOLD_MS = 260;

/** Control state for one local player. Never serialized or sent to the other peer. */
export class QuickSets {
  private state: { id: TechniqueSetId; preview: TechniqueSetId | null; revision: number } = {
    id: 'core', preview: null, revision: 0,
  };
  private listeners = new Set<() => void>();
  private pressedAt: number | null = null;
  private centerStick = false;
  enabled = false;
  blocked?: () => boolean;
  onChange?: (id: TechniqueSetId) => void;
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(id: TechniqueSetId, preview: TechniqueSetId | null, revision: number) {
    this.state = { id, preview, revision };
    for (const listener of this.listeners) listener();
  }

  reset(id: TechniqueSetId) {
    this.pressedAt = null;
    this.centerStick = false;
    this.publish(id, null, 0);
  }

  choose(id: TechniqueSetId) {
    if (!this.enabled || this.blocked?.()) return;
    this.cancel();
    if (id === this.state.id) return;
    this.publish(id, null, this.state.revision + 1);
    this.onChange?.(id);
  }

  cycle(step = 1) {
    this.choose(ids[(ids.indexOf(this.state.id) + ids.length + step) % ids.length]);
  }

  cancel() {
    this.pressedAt = null;
    if (this.state.preview) this.publish(this.state.id, null, this.state.revision);
  }

  /** Return true while the selector owns the right stick, including recentering. */
  pad(down: boolean, edge: boolean, x: number, y: number, now: number) {
    const radius = Math.hypot(x, y);
    if (radius < 0.25) this.centerStick = false;
    if (!this.enabled || this.blocked?.()) {
      this.cancel();
      return false;
    }
    if (edge) this.pressedAt = now;
    if (this.pressedAt === null) return this.centerStick;
    this.centerStick = radius >= 0.25;
    if (!down) {
      if (this.state.preview) this.choose(this.state.preview);
      else if (now - this.pressedAt < SET_HOLD_MS) this.cycle();
      else this.cancel();
    } else if (now - this.pressedAt >= SET_HOLD_MS) {
      // Clockwise from up. Retain the last choice as the stick springs back.
      const pick = radius > 0.55
        ? ids[(Math.round(Math.atan2(x, -y) / (Math.PI / 2)) + 4) % 4]
        : this.state.preview ?? this.state.id;
      if (pick !== this.state.preview) this.publish(this.state.id, pick, this.state.revision);
    }
    return true;
  }
}
