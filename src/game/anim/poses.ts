import type { AttackState } from '../combat/Fighter';
import type { MoveDef } from '../combat/moves';
import type { V3 } from '../math';
import { clamp, lerp, smoothstep } from '../math';

/**
 * Procedural pose description, authored for an ORTHODOX stance (left foot
 * forward). Coordinates are metres in the fighter frame [side(+left), up,
 * forward(+towards opponent)]. Angles are degrees.
 *
 * These are hand-authored Taekwondo key poses solved onto the CC0 rig with
 * analytic IK. See docs/ASSET_MANIFEST.md (animation provenance).
 */
export interface LegPose {
  /** Ankle target. */
  p: V3;
  /** Knee direction hint. */
  pole: V3;
  /** 0 = foot flat on the floor with `yaw`, 1 = foot follows the shin, toes pointed. */
  point: number;
  /** Foot yaw when flat (deg, + = turned left). */
  yaw: number;
}
export interface ArmPose {
  /** Wrist target. Chest frame when world = 0; fighter frame when world = 1. */
  p: V3;
  /** Elbow direction hint (chest frame). */
  pole: V3;
  world: number;
}
export interface Pose {
  hips: V3;
  /** Body yaw relative to facing (deg, + = counter-clockwise from above). */
  yaw: number;
  /** Forward lean (deg). */
  pitch: number;
  /** Sideways lean (deg, + = towards the fighter's right). */
  roll: number;
  /** Chest twist relative to hips (deg). */
  twist: number;
  /** Extra head yaw on top of automatic look-at (deg). */
  head: number;
  /** How strongly the head keeps looking at the opponent (0..1). */
  look: number;
  lLeg: LegPose;
  rLeg: LegPose;
  lArm: ArmPose;
  rArm: ArmPose;
}

export const ANKLE_H = 0.104;

const v = (x: number, y: number, z: number): V3 => [x, y, z];
const dirYaw = (deg: number, up = 0): V3 => [Math.sin((deg * Math.PI) / 180), up, Math.cos((deg * Math.PI) / 180)];

export const STANCE: Pose = {
  hips: v(0, 0.865, -0.02),
  yaw: -42,
  pitch: 5,
  roll: 0,
  twist: 8,
  head: 0,
  look: 0.9,
  lLeg: { p: v(0.05, ANKLE_H, 0.31), pole: dirYaw(-10), point: 0, yaw: -12 },
  rLeg: { p: v(-0.17, ANKLE_H, -0.3), pole: dirYaw(-65), point: 0, yaw: -70 },
  lArm: { p: v(0.16, 0.1, 0.3), pole: v(0.6, -1, -0.3), world: 0 },
  rArm: { p: v(-0.07, 0.17, 0.24), pole: v(-0.6, -1, -0.4), world: 0 },
};

export const GUARD: Pose = {
  ...STANCE,
  hips: v(0, 0.84, -0.04),
  pitch: 9,
  twist: 14,
  lArm: { p: v(0.1, 0.2, 0.25), pole: v(0.4, -1, -0.1), world: 0 },
  rArm: { p: v(-0.06, 0.23, 0.21), pole: v(-0.4, -1, -0.1), world: 0 },
};

function copyPose(p: Pose): Pose {
  return {
    ...p,
    hips: [...p.hips] as V3,
    lLeg: { ...p.lLeg, p: [...p.lLeg.p] as V3, pole: [...p.lLeg.pole] as V3 },
    rLeg: { ...p.rLeg, p: [...p.rLeg.p] as V3, pole: [...p.rLeg.pole] as V3 },
    lArm: { ...p.lArm, p: [...p.lArm.p] as V3, pole: [...p.lArm.pole] as V3 },
    rArm: { ...p.rArm, p: [...p.rArm.p] as V3, pole: [...p.rArm.pole] as V3 },
  };
}

type PosePatch = {
  [K in keyof Pose]?: Pose[K] extends object ? Partial<Pose[K]> : Pose[K];
};
/** Derive a pose from a base with partial overrides. */
export function pose(base: Pose, patch: PosePatch): Pose {
  const out = copyPose(base);
  for (const k of Object.keys(patch) as (keyof Pose)[]) {
    const val = patch[k];
    if (val === undefined) continue;
    if (typeof val === 'object' && !Array.isArray(val)) Object.assign(out[k] as object, val);
    else (out as unknown as Record<string, unknown>)[k] = Array.isArray(val) ? [...val] : val;
  }
  return out;
}

const lv = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function lerpLeg(a: LegPose, b: LegPose, t: number): LegPose {
  return { p: lv(a.p, b.p, t), pole: lv(a.pole, b.pole, t), point: lerp(a.point, b.point, t), yaw: lerp(a.yaw, b.yaw, t) };
}
function lerpArm(a: ArmPose, b: ArmPose, t: number): ArmPose {
  return { p: lv(a.p, b.p, t), pole: lv(a.pole, b.pole, t), world: lerp(a.world, b.world, t) };
}
export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return {
    hips: lv(a.hips, b.hips, t),
    yaw: lerp(a.yaw, b.yaw, t),
    pitch: lerp(a.pitch, b.pitch, t),
    roll: lerp(a.roll, b.roll, t),
    twist: lerp(a.twist, b.twist, t),
    head: lerp(a.head, b.head, t),
    look: lerp(a.look, b.look, t),
    lLeg: lerpLeg(a.lLeg, b.lLeg, t),
    rLeg: lerpLeg(a.rLeg, b.rLeg, t),
    lArm: lerpArm(a.lArm, b.lArm, t),
    rArm: lerpArm(a.rArm, b.rArm, t),
  };
}

/** Mirror an orthodox pose into southpaw (swap sides, negate side axis and yaws). */
export function mirrorPose(p: Pose): Pose {
  const mv = (a: V3): V3 => [-a[0], a[1], a[2]];
  const leg = (l: LegPose): LegPose => ({ p: mv(l.p), pole: mv(l.pole), point: l.point, yaw: -l.yaw });
  const arm = (a: ArmPose): ArmPose => ({ p: mv(a.p), pole: mv(a.pole), world: a.world });
  return {
    hips: mv(p.hips),
    yaw: -p.yaw,
    pitch: p.pitch,
    roll: -p.roll,
    twist: -p.twist,
    head: -p.head,
    look: p.look,
    lLeg: leg(p.rLeg),
    rLeg: leg(p.lLeg),
    lArm: arm(p.rArm),
    rArm: arm(p.lArm),
  };
}

export interface Key {
  t: number;
  pose: Pose;
  /** Easing into this key: 'smooth' (default), 'snap' (fast-in, used for strikes), 'linear'. */
  ease?: 'smooth' | 'snap' | 'linear';
}

export function sampleKeys(keys: Key[], t: number): Pose {
  if (t <= keys[0].t) return keys[0].pose;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t <= k.t) {
      const prev = keys[i - 1];
      let u = clamp((t - prev.t) / Math.max(1e-6, k.t - prev.t), 0, 1);
      if (k.ease === 'snap') u = 1 - (1 - u) * (1 - u) * (1 - u);
      else if (k.ease !== 'linear') u = smoothstep(u);
      return lerpPose(prev.pose, k.pose, u);
    }
  }
  return keys[keys.length - 1].pose;
}

/** Ankle target for an impact point: the striking surface sits ahead of the ankle. */
function ankleFor(impact: V3, back: number, drop = 0): V3 {
  return [impact[0], impact[1] - drop, impact[2] - back];
}

export type AttackOutcome = 'pending' | 'hit' | 'blocked' | 'whiff';

/**
 * Should a technique's keys be mirrored (southpaw frame) at this tick?
 * Stance-switching techniques (MoveDef.switchAt) are authored in the stance
 * they finish in, so before the switch the frame is the opposite of the
 * fighter's current stance. The frame never changes mid-technique.
 */
export function attackFrameSouthpaw(stance: 'orthodox' | 'southpaw', move: MoveDef, stateTick: number): boolean {
  const sw = move.switchAt;
  return sw !== undefined && stateTick < sw ? stance === 'orthodox' : stance === 'southpaw';
}

/** Deterministic small jitter so repeated techniques never look identical. */
function jitter(seed: number) {
  let x = (seed * 2654435761) >>> 0 || 1;
  return (amp: number) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (((x >>> 0) / 4294967296) * 2 - 1) * amp;
  };
}

/** Landing settle: weight drops into the stance, then recovers. */
const settle = (yaw = STANCE.yaw) => pose(STANCE, { yaw, hips: v(0, 0.835, -0.02), pitch: 7 });

/**
 * Build the keyframes for a technique. Key times are placed relative to the
 * attack's actual startup/active/recovery ticks, so the visual extension is
 * synchronized with the active hit window. Only the recovery shape depends on
 * the outcome (landed, blocked, missed); timing never changes.
 *
 * Phases: anticipation (weight onto the support leg, heel lifts) → chamber →
 * snap extension → outcome-specific retraction → landing settle → stance.
 */
export function attackKeys(atk: AttackState, outcome: AttackOutcome = 'pending', seed = 0): Key[] {
  const S = atk.startup;
  const A = atk.move.active;
  const T = atk.total;
  const R = T - S - A;
  const s = (f: number) => S * f;
  const a = (f: number) => S + A * f;
  const r = (f: number) => S + A + R * f;
  const head = atk.height === 'head';
  const imp = atk.impact;
  const j = jitter(seed + 1);

  // Anticipation: shift weight onto the lead (support) leg, rear heel rises.
  const load = pose(STANCE, {
    hips: v(0.035, 0.85, 0.0),
    yaw: STANCE.yaw + 4,
    pitch: STANCE.pitch + 2,
    rLeg: { p: v(-0.16, ANKLE_H + 0.035, -0.28), point: 0.45 },
  });

  // Lead-leg anticipation: weight back onto the rear leg, lead heel rises.
  const loadRear = pose(STANCE, {
    hips: v(-0.05, 0.85, -0.07),
    yaw: STANCE.yaw - 4,
    pitch: STANCE.pitch - 1,
    lLeg: { p: v(0.05, ANKLE_H + 0.03, 0.29), point: 0.45 },
  });

  /** Shared recovery builder: crisp retract after a hit, rebound after a block, follow-through after a whiff. */
  const recover = (chamber: Pose, extend: Pose, follow: Pose, endYaw = STANCE.yaw): Key[] => {
    const end = pose(STANCE, { yaw: endYaw });
    switch (outcome) {
      case 'blocked':
        return [
          { t: r(0.14), pose: pose(chamber, { hips: [chamber.hips[0], chamber.hips[1], chamber.hips[2] - 0.07], pitch: chamber.pitch - 8 }), ease: 'snap' },
          { t: r(0.58), pose: settle(endYaw) },
          { t: T, pose: end },
        ];
      case 'whiff':
        return [
          { t: r(0.3), pose: follow },
          { t: r(0.62), pose: pose(chamber, { pitch: chamber.pitch + 4 }) },
          { t: r(0.88), pose: settle(endYaw) },
          { t: T, pose: end },
        ];
      default:
        return [
          { t: r(0.1), pose: extend },
          { t: r(0.36), pose: chamber },
          { t: r(0.72), pose: settle(endYaw) },
          { t: T, pose: end },
        ];
    }
  };

  switch (atk.move.id) {
    case 'punch': {
      const extend = pose(STANCE, {
        yaw: -8,
        twist: 18,
        pitch: 9,
        hips: v(0, 0.86, 0.06),
        rLeg: { yaw: -40, pole: dirYaw(-30), point: 0.3 },
        rArm: { p: [imp[0], imp[1], imp[2] - 0.04], pole: v(-0.3, -1, -0.6), world: 1 },
        lArm: { p: v(0.06, 0.2, 0.2), pole: v(0.6, -1, -0.2) },
      });
      const cock = pose(STANCE, { yaw: -50, hips: v(0.02, 0.855, -0.03), rArm: { p: v(-0.1, 0.12, 0.14) } });
      const over = pose(extend, { pitch: 16, hips: v(0, 0.85, 0.12), twist: 24 });
      const back: Key[] =
        outcome === 'whiff'
          ? [{ t: r(0.3), pose: over }, { t: r(0.75), pose: settle() }, { t: T, pose: STANCE }]
          : [{ t: r(0.45), pose: pose(STANCE, { twist: 12 }) }, { t: T, pose: STANCE }];
      return [{ t: 0, pose: STANCE }, { t: s(0.5), pose: cock }, { t: a(0.4), pose: extend, ease: 'snap' }, { t: a(1), pose: extend }, ...back];
    }
    case 'front': {
      const chamber = pose(STANCE, {
        hips: v(0, 0.89 + j(0.01), 0.04),
        yaw: -18 + j(5),
        pitch: -4 + j(2),
        twist: 6,
        lLeg: { yaw: -30, pole: dirYaw(-20), point: 0.15 },
        // Knee drives straight up toward the target; the foot tucks under it.
        rLeg: { p: v(-0.07, (head ? 0.78 : 0.66) + j(0.03), 0.2), pole: v(0, 0.65, 1), point: 0.75, yaw: -10 },
        rArm: { p: v(-0.16 + j(0.02), 0.1, 0.14) },
      });
      const extend = pose(chamber, {
        hips: v(0, 0.91, 0.1),
        pitch: head ? -16 : -11,
        lLeg: { point: 0.3 },
        rLeg: { p: ankleFor(imp, 0.11, 0.02), pole: v(0, 1, 0.3), point: 0.95 },
        rArm: { p: v(-0.22, 0.02, 0.0), pole: v(-0.8, -1, 0) },
      });
      // Missed: the leg drops forward and the body is carried over the lead foot.
      const follow = pose(extend, { pitch: 2, hips: v(0, 0.88, 0.16), rLeg: { p: v(-0.06, 0.5, imp[2] - 0.1), pole: v(0, 0.4, 1), point: 0.6 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.28), pose: load },
        { t: s(0.68), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'round': {
      const chamber = pose(STANCE, {
        hips: v(0, 0.9 + j(0.01), 0.04),
        yaw: 20 + j(6),
        pitch: -2 + j(2),
        roll: -8 + j(3),
        twist: -10,
        lLeg: { yaw: 55, pole: dirYaw(45), point: 0.2 },
        rLeg: { p: v(-0.4, (head ? 1.08 : 0.92) + j(0.03), 0.22), pole: v(0.0, 0.3, 1), point: 0.8, yaw: 0 },
        rArm: { p: v(-0.2, 0.06, 0.1) },
      });
      const extend = pose(chamber, {
        hips: v(0.04, 0.92, 0.1),
        yaw: 78,
        pitch: head ? -14 : -8,
        roll: head ? -30 : -24,
        twist: -24,
        head: 0,
        lLeg: { yaw: 105, pole: dirYaw(95), point: 0.35 },
        rLeg: { p: ankleFor(imp, 0.1, 0.0), pole: v(0.7, 0.7, 0), point: 1 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.3, -0.05, -0.1), pole: v(-1, -0.5, 0) },
      });
      // Knee rises in front first (still square), then turns over on the pivot.
      const knee = pose(STANCE, {
        hips: v(0.015, 0.885, 0.03),
        yaw: -12 + j(4),
        pitch: 0,
        twist: 0,
        lLeg: { yaw: 18, pole: dirYaw(12), point: 0.25 },
        rLeg: { p: v(-0.14, (head ? 0.74 : 0.66) + j(0.02), 0.2), pole: v(0, 0.45, 1), point: 0.65, yaw: -12 },
        rArm: { p: v(-0.16, 0.1, 0.14) },
      });
      // Missed: the kick sweeps on across the body and the hips over-rotate.
      const follow = pose(extend, {
        yaw: 118,
        roll: -14,
        twist: -30,
        lLeg: { yaw: 140, pole: dirYaw(130) },
        rLeg: { p: v(0.3, imp[1] - 0.25, imp[2] - 0.3), pole: v(0.6, 0.8, 0), point: 0.9 },
      });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.22), pose: load },
        { t: s(0.5), pose: knee },
        { t: s(0.8), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(pose(chamber, { yaw: 40 }), extend, follow),
      ];
    }
    case 'side': {
      const pivot = pose(STANCE, {
        yaw: 30,
        hips: v(0.02, 0.86, 0.0),
        lLeg: { yaw: 70, pole: dirYaw(60), point: 0.2 },
        rLeg: { p: v(-0.1, 0.3, -0.05), pole: v(0, 0.6, 1), point: 0.3 },
      });
      const chamber = pose(STANCE, {
        hips: v(0.02, 0.89 + j(0.01), 0.0),
        yaw: 72 + j(4),
        pitch: 0,
        roll: -12 + j(3),
        twist: -18,
        lLeg: { yaw: 120, pole: dirYaw(110), point: 0.15 },
        // Knee pulled across the chest, foot blade and heel aimed at the target.
        rLeg: { p: v(0.01, (head ? 0.95 : 0.84) + j(0.03), 0.04), pole: v(0.7, 0.55, 0.45), point: 0.2, yaw: 90 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.04, 0.2, 0.2) },
      });
      const extend = pose(chamber, {
        hips: v(0.1, 0.9, 0.12),
        yaw: 88,
        roll: head ? -42 : -34,
        lLeg: { p: v(0.08, ANKLE_H, 0.22), yaw: 150, pole: dirYaw(130), point: 0.25 },
        rLeg: { p: ankleFor(imp, 0.04, 0.03), pole: v(1, 0.15, 0), point: 0.25 },
        rArm: { p: v(-0.1, -0.12, 0.05), pole: v(-1, -0.5, 0) },
      });
      // Missed: over-commits forward, support leg hops after the kick.
      const follow = pose(extend, { hips: v(0.12, 0.88, 0.2), roll: -26, rLeg: { p: v(-0.02, imp[1] - 0.3, imp[2] - 0.15) } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.35), pose: pivot },
        { t: s(0.8), pose: chamber },
        { t: a(0.6), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    // ---- Lead-leg techniques (front/left leg in orthodox) -------------------
    // Weight loads back onto the rear leg, the rear foot pivots, and the body
    // turns the opposite way to the rear-leg versions (clockwise from above),
    // so the lead hip, not the rear hip, drives the kick. Shorter hip drive
    // and a quicker re-plant of the lead foot.
    case 'leadFront': {
      const chamber = pose(STANCE, {
        hips: v(-0.03 + j(0.01), 0.88, -0.05),
        yaw: -32 + j(4),
        pitch: -5 + j(2),
        rLeg: { yaw: -62, pole: dirYaw(-52), point: 0.15 },
        lLeg: { p: v(0.06, (head ? 0.7 : 0.58) + j(0.03), 0.34), pole: v(0, 0.5, 1), point: 0.7, yaw: -10 },
        lArm: { p: v(0.18, 0.08, 0.2) },
      });
      const extend = pose(chamber, {
        hips: v(-0.02, 0.9, 0.0),
        pitch: head ? -15 : -10,
        rLeg: { point: 0.3 },
        lLeg: { p: ankleFor(imp, 0.11, 0.02), pole: v(0, 1, 0.3), point: 0.95 },
        lArm: { p: v(0.22, 0.0, 0.02), pole: v(0.8, -1, 0) },
      });
      const follow = pose(extend, { pitch: 2, hips: v(0, 0.87, 0.08), lLeg: { p: v(0.06, 0.5, imp[2] - 0.05), pole: v(0, 0.4, 1), point: 0.6 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.3), pose: loadRear },
        { t: s(0.7), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'leadRound': {
      const chamber = pose(STANCE, {
        hips: v(-0.04, 0.9 + j(0.01), -0.03),
        yaw: -78 + j(5),
        pitch: -2 + j(2),
        roll: 8 + j(3),
        twist: 10,
        rLeg: { yaw: -115, pole: dirYaw(-105), point: 0.2 },
        lLeg: { p: v(0.32, (head ? 1.03 : 0.89) + j(0.03), 0.3), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
        lArm: { p: v(0.2, 0.06, 0.12) },
      });
      const extend = pose(chamber, {
        hips: v(-0.06, 0.92, 0.02),
        yaw: -100,
        pitch: head ? -12 : -7,
        roll: head ? 28 : 22,
        twist: 18,
        rLeg: { yaw: -140, pole: dirYaw(-130), point: 0.35 },
        lLeg: { p: ankleFor(imp, 0.1, 0.0), pole: v(-0.7, 0.7, 0), point: 1 },
        rArm: { p: v(-0.18, 0.12, 0.26) },
        lArm: { p: v(0.3, -0.05, -0.1), pole: v(1, -0.5, 0) },
      });
      const follow = pose(extend, {
        yaw: -132,
        roll: 12,
        twist: 24,
        rLeg: { yaw: -165, pole: dirYaw(-150) },
        lLeg: { p: v(-0.28, imp[1] - 0.25, imp[2] - 0.3), pole: v(-0.6, 0.8, 0), point: 0.9 },
      });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.28), pose: loadRear },
        { t: s(0.72), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(pose(chamber, { yaw: -60 }), extend, follow),
      ];
    }
    case 'leadSide': {
      const pivot = pose(STANCE, {
        yaw: -64,
        hips: v(-0.04, 0.86, -0.04),
        rLeg: { yaw: -110, pole: dirYaw(-100), point: 0.2 },
        lLeg: { p: v(0.06, 0.26, 0.3), pole: v(0, 0.6, 1), point: 0.3 },
      });
      const chamber = pose(STANCE, {
        hips: v(-0.04, 0.89 + j(0.01), -0.04),
        yaw: -86 + j(4),
        roll: 10 + j(3),
        twist: 14,
        rLeg: { yaw: -140, pole: dirYaw(-130), point: 0.15 },
        lLeg: { p: v(0.04, (head ? 0.92 : 0.82) + j(0.03), 0.18), pole: v(-0.6, 0.6, 0.6), point: 0.25, yaw: -90 },
        rArm: { p: v(-0.16, 0.12, 0.26) },
      });
      const extend = pose(chamber, {
        hips: v(-0.1, 0.9, -0.02),
        yaw: -90,
        roll: head ? 40 : 32,
        rLeg: { p: v(-0.1, ANKLE_H, -0.28), yaw: -160, pole: dirYaw(-140), point: 0.25 },
        lLeg: { p: ankleFor(imp, 0.04, 0.03), pole: v(-1, 0.15, 0), point: 0.25 },
        lArm: { p: v(0.1, -0.12, 0.05), pole: v(1, -0.5, 0) },
      });
      const follow = pose(extend, { hips: v(-0.08, 0.88, 0.06), roll: 24, lLeg: { p: v(0.02, imp[1] - 0.3, imp[2] - 0.15) } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.32), pose: pivot },
        { t: s(0.78), pose: chamber },
        { t: a(0.6), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    // ---- Phase 16A techniques ------------------------------------------------
    // The path moves (axe, lead axe, hook, twist) key the active window at the
    // first, middle and last anchor of their striking path (moves.ts), so the
    // foot the player sees is the foot the simulation sweeps.
    case 'axe': {
      // Naeryeo chagi: the straight rear leg rises high in front of the body
      // (a slight outside-in arc), then the heel is driven straight down.
      const rise = pose(STANCE, {
        hips: v(0.01, 0.9 + j(0.01), 0.02),
        yaw: -20 + j(4),
        pitch: -6 + j(2),
        twist: 4,
        lLeg: { yaw: -25, pole: dirYaw(-20), point: 0.2 },
        rLeg: { p: v(-0.14, 1.02 + j(0.03), 0.36), pole: v(0, 0.2, 1), point: 0.85, yaw: -10 },
        rArm: { p: v(-0.18, 0.08, 0.12) },
      });
      // Top of the arc: leg near vertical, upper body leaning back to let it rise.
      const top = pose(rise, {
        hips: v(0, 0.93, -0.03),
        pitch: -18,
        lLeg: { point: 0.4 },
        rLeg: { p: v(-0.04, 1.74, 0.62), pole: v(0, 0.3, 1), point: 0.55 },
        lArm: { p: v(0.15, 0.17, 0.3) },
      });
      const drop = pose(top, { pitch: -6, rLeg: { p: v(-0.04, 1.6, 0.82) } });
      // Heel arrives: hips sink, body folds forward over the kick.
      const extend = pose(top, {
        hips: v(0, 0.9, 0.08),
        pitch: 8,
        rLeg: { p: ankleFor(imp, 0.04, -0.03), pole: v(0, 0.5, 1), point: 0.3 },
        rArm: { p: v(-0.2, 0.04, 0.06), pole: v(-0.8, -1, 0) },
      });
      // Missed: the leg keeps falling and lands forward.
      const follow = pose(extend, { pitch: 14, hips: v(0, 0.86, 0.14), rLeg: { p: v(-0.06, 0.55, imp[2] - 0.1), point: 0.4 } });
      const chamber = pose(STANCE, { hips: v(0, 0.88, 0.04), yaw: -18, pitch: 2, rLeg: { p: v(-0.08, 0.62, 0.24), pole: v(0, 0.6, 1), point: 0.6, yaw: -10 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.25), pose: load },
        { t: s(0.62), pose: rise },
        { t: a(0), pose: top },
        { t: a(0.5), pose: drop, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'leadAxe': {
      // Apbal naeryeo chagi: weight rocks back onto the rear leg and the lead
      // leg lifts straight up the centre line; quicker, shorter drop.
      const rise = pose(STANCE, {
        hips: v(-0.04, 0.89 + j(0.01), -0.07),
        yaw: -34 + j(4),
        pitch: -6 + j(2),
        rLeg: { yaw: -62, pole: dirYaw(-52), point: 0.15 },
        lLeg: { p: v(0.08, 0.96 + j(0.03), 0.5), pole: v(0, 0.2, 1), point: 0.85, yaw: -10 },
        lArm: { p: v(0.18, 0.08, 0.2) },
      });
      const top = pose(rise, {
        hips: v(-0.05, 0.92, -0.1),
        pitch: -16,
        rLeg: { point: 0.3 },
        lLeg: { p: v(0.08, 1.66, 0.68), pole: v(0, 0.3, 1), point: 0.55 },
        rArm: { p: v(-0.08, 0.2, 0.24) },
      });
      const drop = pose(top, { pitch: -5, lLeg: { p: v(0.07, 1.54, 0.86) } });
      const extend = pose(top, {
        hips: v(-0.03, 0.89, -0.01),
        pitch: 6,
        lLeg: { p: ankleFor(imp, 0.04, -0.03), pole: v(0, 0.5, 1), point: 0.3 },
        lArm: { p: v(0.22, 0.02, 0.04), pole: v(0.8, -1, 0) },
      });
      const follow = pose(extend, { pitch: 12, hips: v(-0.01, 0.86, 0.05), lLeg: { p: v(0.07, 0.5, imp[2] - 0.08), point: 0.4 } });
      const chamber = pose(STANCE, { hips: v(-0.03, 0.88, -0.04), yaw: -30, pitch: 0, lLeg: { p: v(0.06, 0.56, 0.36), pole: v(0, 0.5, 1), point: 0.6, yaw: -10 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.28), pose: loadRear },
        { t: s(0.66), pose: rise },
        { t: a(0), pose: top },
        { t: a(0.5), pose: drop, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'hook': {
      // Huryeo chagi: side-kick chamber, the leg extends just past the
      // target's far side, then the knee bends and the heel hooks back
      // across the head.
      const pivot = pose(STANCE, {
        yaw: 32,
        hips: v(0.02, 0.86, 0.0),
        lLeg: { yaw: 72, pole: dirYaw(62), point: 0.2 },
        rLeg: { p: v(-0.1, 0.32, -0.04), pole: v(0, 0.6, 1), point: 0.3 },
      });
      const chamber = pose(STANCE, {
        hips: v(0.03, 0.9 + j(0.01), 0.0),
        yaw: 74 + j(4),
        roll: -16 + j(3),
        twist: -18,
        lLeg: { yaw: 122, pole: dirYaw(112), point: 0.15 },
        rLeg: { p: v(0.06, 1.08 + j(0.03), 0.08), pole: v(0.7, 0.55, 0.45), point: 0.2, yaw: 90 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.04, 0.2, 0.2) },
      });
      // Leg out past the far side of the head (first anchor).
      const reach = pose(chamber, {
        hips: v(0.1, 0.92, 0.1),
        yaw: 86,
        roll: -42,
        lLeg: { p: v(0.08, ANKLE_H, 0.22), yaw: 150, pole: dirYaw(130), point: 0.25 },
        rLeg: { p: v(0.32, 1.5, 0.86), pole: v(1, 0.2, 0.1), point: 0.3 },
        rArm: { p: v(-0.1, -0.12, 0.05), pole: v(-1, -0.5, 0) },
      });
      const sweep = pose(reach, { yaw: 92, rLeg: { p: v(0.1, 1.53, 0.86), pole: v(0.8, 0.5, 0.3) } });
      // Heel hooked through: knee bent, hips still turning over.
      const extend = pose(reach, {
        yaw: 98,
        roll: -36,
        rLeg: { p: ankleFor(imp, 0.1, 0.04), pole: v(0.5, 0.7, 0.5), point: 0.2 },
      });
      const follow = pose(extend, { yaw: 108, roll: -24, rLeg: { p: v(-0.3, imp[1] - 0.32, imp[2] - 0.34), pole: v(0.3, 0.6, 0.7) } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.32), pose: pivot },
        { t: s(0.72), pose: chamber },
        { t: a(0), pose: reach, ease: 'snap' },
        { t: a(0.5), pose: sweep },
        { t: a(1), pose: extend, ease: 'snap' },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'push': {
      // Mireo chagi: the lead knee comes up square, the foot flexes, and the
      // sole is driven straight through the body with the hips behind it.
      const chamber = pose(STANCE, {
        hips: v(-0.03, 0.88 + j(0.01), -0.06),
        yaw: -30 + j(4),
        pitch: -2 + j(2),
        rLeg: { yaw: -58, pole: dirYaw(-50), point: 0.15 },
        lLeg: { p: v(0.07, 0.62 + j(0.02), 0.32), pole: v(0, 0.6, 1), point: 0.1, yaw: -10 },
        lArm: { p: v(0.18, 0.1, 0.22) },
      });
      const extend = pose(chamber, {
        hips: v(-0.02, 0.89, 0.12),
        yaw: -28,
        pitch: -12,
        rLeg: { point: 0.4 },
        lLeg: { p: ankleFor(imp, 0.15, 0.05), pole: v(0, 1, 0.4), point: 0.05 },
        lArm: { p: v(0.2, 0.04, 0.06), pole: v(0.8, -1, 0) },
        rArm: { p: v(-0.06, 0.2, 0.22) },
      });
      // Missed: the push over-extends and the lead foot lands well forward.
      const follow = pose(extend, { pitch: 4, hips: v(0, 0.86, 0.2), lLeg: { p: v(0.06, 0.42, imp[2] - 0.05), pole: v(0, 0.5, 1), point: 0.3 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.3), pose: loadRear },
        { t: s(0.75), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'twist': {
      // Bituro chagi: the rear knee comes up across to the inside line, then
      // the hip turns in and the foot snaps outward on an angle, the
      // opposite rotation to a roundhouse.
      const chamber = pose(STANCE, {
        hips: v(0, 0.89 + j(0.01), 0.03),
        yaw: -14 + j(4),
        pitch: -3 + j(2),
        roll: -4,
        twist: 6,
        lLeg: { yaw: -30, pole: dirYaw(-24), point: 0.2 },
        rLeg: { p: v(0.14, (head ? 0.86 : 0.72) + j(0.03), 0.2), pole: v(0.5, 0.5, 0.8), point: 0.6, yaw: 20 },
        rArm: { p: v(-0.18, 0.1, 0.14) },
      });
      const cross = pose(chamber, { rLeg: { p: v(0.24, head ? 1.26 : 0.88, 0.34), pole: v(0.5, 0.5, 0.8), point: 0.7 } });
      const open = pose(cross, { yaw: -24, roll: -9, rLeg: { p: v(0.18, head ? 1.38 : 0.96, 0.64), pole: v(0, 0.6, 0.8), point: 0.8 } });
      const extend = pose(cross, {
        hips: v(-0.02, 0.91, 0.1),
        yaw: -36,
        pitch: head ? -12 : -8,
        roll: head ? -18 : -13,
        twist: 14,
        lLeg: { yaw: -64, pole: dirYaw(-54), point: 0.32 },
        rLeg: { p: ankleFor(imp, 0.1, 0.02), pole: v(-0.5, 0.7, 0.5), point: 0.9 },
        lArm: { p: v(0.2, 0.14, 0.26) },
        rArm: { p: v(-0.26, 0.0, 0.0), pole: v(-1, -0.5, 0) },
      });
      const follow = pose(extend, { yaw: -50, roll: -8, rLeg: { p: v(-0.22, imp[1] - 0.3, imp[2] - 0.26), pole: v(-0.6, 0.6, 0.5) } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.25), pose: load },
        { t: s(0.72), pose: chamber },
        { t: a(0), pose: cross },
        { t: a(0.5), pose: open, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    // ---- Phase 16B: rotation and aerial techniques -------------------------
    // All three turn clockwise from above, like the back kick: the rear
    // shoulder leads, the head looks over it, and the turn always completes,
    // so recovery ends a full turn later (STANCE.yaw - 360). Aerial poses are
    // relative to the root, which the animator raises by aerialLift (the same
    // curve the simulation uses), so the feet leave and meet the mat on the
    // simulation's takeoff and landing ticks.
    case 'spinHook': {
      const sh = imp[2] - atk.move.impact.head[2]; // distance latch shifts the whole sweep
      const turn = pose(STANCE, {
        yaw: -112,
        twist: -24,
        hips: v(0, 0.86, 0.01),
        look: 0.7,
        lLeg: { yaw: -140, pole: dirYaw(-140), point: 0.25 },
        rLeg: { p: v(-0.1, 0.22, -0.14), pole: v(0, 0.5, -1), point: 0.3 },
      });
      // Back to the opponent, eyes over the shoulder; the knee rises behind.
      const spot = pose(STANCE, {
        yaw: -186 + j(4),
        pitch: 8,
        roll: -10,
        twist: -14,
        hips: v(0, 0.88, 0.02),
        look: 0.85,
        lLeg: { p: v(0.04, ANKLE_H, 0.22), yaw: -200, pole: dirYaw(-200), point: 0.2 },
        rLeg: { p: v(0.16, 0.92 + j(0.03), -0.04), pole: v(-0.4, 0.6, -0.7), point: 0.3, yaw: 180 },
        lArm: { p: v(0.16, 0.14, 0.24) },
        rArm: { p: v(-0.16, 0.1, 0.2) },
      });
      // The straight leg is carried round by the hips: heel on the first anchor.
      const reach = pose(spot, {
        yaw: -232,
        pitch: 2,
        roll: -32,
        twist: -8,
        hips: v(0.04, 0.91, 0.06),
        lLeg: { p: v(0.04, ANKLE_H + 0.03, 0.2), yaw: -240, pole: dirYaw(-240), point: 0.32 },
        rLeg: { p: v(0.5, 1.48, 0.66 + sh), pole: v(0, 1, 0.2), point: 0.3 },
      });
      const sweep = pose(reach, { yaw: -268, rLeg: { p: v(0.06, 1.52, 0.92 + sh), pole: v(0, 1, 0.2) } });
      const extend = pose(reach, {
        yaw: -302,
        roll: -26,
        lLeg: { yaw: -300, pole: dirYaw(-300) },
        rLeg: { p: v(imp[0] + 0.02, imp[1] - 0.05, imp[2] - 0.04), pole: v(0, 1, 0.2), point: 0.3 },
      });
      // Missed: the leg keeps travelling round and drops behind.
      const follow = pose(extend, { yaw: -336, roll: -12, rLeg: { p: v(-0.46, 1.1, 0.28), pole: v(0, 0.8, -0.4), point: 0.4 } });
      const rechamber = pose(STANCE, { yaw: -326, hips: v(0, 0.88, 0.02), rLeg: { p: v(-0.16, 0.62, -0.08), pole: v(0, 0.5, 1), point: 0.5, yaw: -70 } });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.2), pose: pose(load, { yaw: STANCE.yaw - 12 }) },
        { t: s(0.5), pose: turn },
        { t: s(0.85), pose: spot },
        { t: a(0), pose: reach, ease: 'snap' },
        { t: a(0.5), pose: sweep, ease: 'linear' },
        { t: a(1), pose: extend, ease: 'linear' },
        ...recover(rechamber, extend, follow, STANCE.yaw - 360),
      ];
    }
    case 'tornado': {
      const air = atk.move.aerial!;
      const tk = S - air.takeoff;
      const ld = S + air.land;
      // Step-through: the rear foot steps in under the body and the turn begins.
      const step = pose(STANCE, {
        yaw: -118 + j(4),
        twist: -22,
        hips: v(0, 0.85, 0.02),
        look: 0.72,
        lLeg: { p: v(0.08, ANKLE_H + 0.04, 0.24), yaw: -130, pole: dirYaw(-130), point: 0.25 },
        rLeg: { p: v(-0.06, ANKLE_H, 0.06), yaw: -150, pole: dirYaw(-150), point: 0 },
      });
      // Back to the opponent, both feet under the hips, knees bent to spring.
      const crouch = pose(STANCE, {
        yaw: -192,
        pitch: 10,
        twist: -12,
        hips: v(0, 0.76, 0.03),
        look: 0.85,
        lLeg: { p: v(0.1, ANKLE_H + 0.03, 0.12), yaw: -200, pole: dirYaw(-200), point: 0.2 },
        rLeg: { p: v(-0.08, ANKLE_H + 0.04, 0.04), yaw: -200, pole: dirYaw(-200), point: 0.25 },
        lArm: { p: v(0.16, 0.14, 0.24) },
        rArm: { p: v(-0.16, 0.1, 0.2) },
      });
      // Takeoff: legs extend through the toes as the root starts to rise.
      const takeoff = pose(crouch, {
        yaw: -214,
        pitch: 2,
        hips: v(0, 0.9, 0.04),
        lLeg: { p: v(0.08, ANKLE_H + 0.13, 0.14), point: 0.8 },
        rLeg: { p: v(-0.06, ANKLE_H + 0.14, 0.05), point: 0.85 },
      });
      // In the air: the lead knee drives up for momentum, the kicking leg chambers.
      const tuck = pose(STANCE, {
        yaw: -236,
        pitch: -2,
        roll: -6,
        twist: -16,
        hips: v(0, 0.9, 0.04),
        look: 0.8,
        lLeg: { p: v(0.1, 0.5, 0.22), pole: v(0, 0.6, 1), point: 0.6, yaw: -230 },
        rLeg: { p: v(-0.22, 0.42, 0.06), pole: v(-0.5, 0.4, 0.8), point: 0.6, yaw: -230 },
        lArm: { p: v(0.18, 0.16, 0.26) },
        rArm: { p: v(-0.2, 0.08, 0.12) },
      });
      const chamber = pose(tuck, {
        yaw: -258,
        roll: -14,
        lLeg: { p: v(0.08, 0.44, 0.16) },
        rLeg: { p: v(-0.4, head ? 1.04 : 0.66, 0.3), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
      });
      // The roundhouse lands at the turn's three-quarter mark (yaw -282 ≡ 78, the roundhouse's own impact angle).
      const extend = pose(chamber, {
        yaw: -282,
        pitch: head ? -12 : -6,
        roll: head ? -28 : -22,
        twist: -22,
        hips: v(0.04, 0.92, 0.08),
        rLeg: { p: ankleFor(imp, 0.1, 0.0), pole: v(0.7, 0.7, 0), point: 1 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.3, -0.05, -0.1), pole: v(-1, -0.5, 0) },
      });
      const retract = (o: AttackOutcome): Pose =>
        o === 'whiff'
          ? pose(extend, { yaw: -318, roll: -12, rLeg: { p: v(0.26, 0.62, 0.1), pole: v(0.6, 0.8, 0), point: 0.8 } })
          : o === 'blocked'
            ? pose(chamber, { yaw: -300, pitch: -10, hips: v(0, 0.88, -0.02) })
            : pose(chamber, { yaw: -306, rLeg: { p: v(-0.24, 0.5, 0.12), pole: v(0, 0.4, 1), point: 0.6 } });
      // Feet reach for the mat, then land on the root's landing tick and absorb.
      const reachDown = pose(STANCE, {
        yaw: outcome === 'whiff' ? -340 : -326,
        pitch: 4,
        hips: v(0, 0.88, 0.02),
        lLeg: { p: v(0.06, 0.2, 0.24), pole: dirYaw(-10), point: 0.4, yaw: -12 },
        rLeg: { p: v(-0.16, 0.26, -0.18), pole: dirYaw(-65), point: 0.4, yaw: -70 },
      });
      const land = pose(STANCE, {
        yaw: outcome === 'whiff' ? -348 : -336,
        pitch: outcome === 'whiff' ? 14 : 9,
        hips: v(0, outcome === 'whiff' ? 0.76 : 0.79, 0.0),
        rLeg: { p: v(-0.17, ANKLE_H, -0.28), pole: dirYaw(-65), point: 0, yaw: -70 },
      });
      const end = STANCE.yaw - 360;
      const L = atk.total - ld;
      return [
        { t: 0, pose: STANCE },
        { t: s(0.22), pose: pose(load, { yaw: STANCE.yaw - 12 }) },
        { t: Math.max(s(0.45), 1), pose: step },
        { t: tk - 2, pose: crouch },
        { t: tk, pose: takeoff, ease: 'linear' },
        { t: tk + (S - tk) * 0.5, pose: tuck },
        { t: a(0), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        { t: a(1) + (ld - 1 - a(1)) * 0.5, pose: retract(outcome) },
        { t: ld - 1, pose: reachDown },
        { t: ld, pose: land, ease: 'linear' },
        { t: ld + L * 0.35, pose: settle(end + 18) },
        { t: ld + L * 0.75, pose: settle(end) },
        { t: atk.total, pose: pose(STANCE, { yaw: end }) },
      ];
    }
    case 'jumpBack': {
      const air = atk.move.aerial!;
      const tk = S - air.takeoff;
      const ld = S + air.land;
      // Pivot on the lead foot, look over the shoulder, sink to spring.
      const turn = pose(STANCE, {
        yaw: -128 + j(4),
        twist: -22,
        pitch: 6,
        hips: v(0, 0.8, 0.0),
        look: 0.7,
        lLeg: { p: v(0.06, ANKLE_H + 0.03, 0.2), yaw: -150, pole: dirYaw(-150), point: 0.25 },
        rLeg: { p: v(-0.08, ANKLE_H + 0.04, -0.12), yaw: -160, pole: dirYaw(-160), point: 0.25 },
      });
      const takeoff = pose(turn, {
        yaw: -158,
        pitch: 10,
        hips: v(0, 0.9, 0.02),
        look: 0.75,
        lLeg: { p: v(0.06, ANKLE_H + 0.13, 0.16), point: 0.8 },
        rLeg: { p: v(-0.06, ANKLE_H + 0.13, -0.06), point: 0.8 },
      });
      // In the air with the back to the opponent: support knee tucked, kicking knee chambered.
      const chamber = pose(STANCE, {
        yaw: -178 + j(3),
        pitch: 18,
        hips: v(0, 0.88, 0.02),
        look: 0.78,
        lLeg: { p: v(0.04, 0.4, 0.18), yaw: -185, pole: v(0, 0.6, -1), point: 0.5 },
        rLeg: { p: v(-0.02, 0.34, 0.02), pole: v(0, 0.3, -1), point: 0.2, yaw: 180 },
        lArm: { p: v(0.16, 0.14, 0.24) },
        rArm: { p: v(-0.16, 0.1, 0.2) },
      });
      const extend = pose(chamber, {
        pitch: 34,
        hips: v(0, 0.9, 0.06),
        lLeg: { p: v(0.04, 0.36, 0.14) },
        rLeg: { p: ankleFor(imp, 0.02, -0.06), pole: v(0, -1, -0.4), point: 0.05 },
      });
      const retract = (o: AttackOutcome): Pose =>
        o === 'whiff'
          ? pose(extend, { yaw: -196, pitch: 26, hips: v(0, 0.88, 0.12) })
          : o === 'blocked'
            ? pose(chamber, { yaw: -190, pitch: 8, hips: v(0, 0.88, -0.04) })
            : pose(chamber, { yaw: -194, pitch: 12 });
      const reachDown = pose(STANCE, {
        yaw: -204,
        pitch: 8,
        hips: v(0, 0.88, 0.02),
        look: 0.7,
        lLeg: { p: v(0.06, 0.18, 0.24), pole: dirYaw(-200), point: 0.4, yaw: -210 },
        rLeg: { p: v(-0.12, 0.24, -0.2), pole: dirYaw(-220), point: 0.4, yaw: -230 },
      });
      // Land on both feet still turned away, absorb, then finish the turn to face.
      const land = pose(STANCE, {
        yaw: outcome === 'whiff' ? -226 : -216,
        pitch: outcome === 'whiff' ? 16 : 11,
        hips: v(0, outcome === 'whiff' ? 0.76 : 0.79, 0.0),
        look: 0.7,
        lLeg: { p: v(0.05, ANKLE_H, 0.26), yaw: -210, pole: dirYaw(-200), point: 0 },
        rLeg: { p: v(-0.14, ANKLE_H, -0.24), yaw: -240, pole: dirYaw(-230), point: 0 },
      });
      const end = STANCE.yaw - 360;
      const L = atk.total - ld;
      return [
        { t: 0, pose: STANCE },
        { t: s(0.2), pose: pose(load, { yaw: STANCE.yaw - 10 }) },
        { t: tk - 3, pose: turn },
        { t: tk, pose: takeoff, ease: 'linear' },
        { t: a(0), pose: chamber },
        { t: a(0.6), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        { t: a(1) + (ld - 1 - a(1)) * 0.5, pose: retract(outcome) },
        { t: ld - 1, pose: reachDown },
        { t: ld, pose: land, ease: 'linear' },
        { t: ld + L * 0.4, pose: settle(-300) },
        { t: ld + L * 0.8, pose: settle(end) },
        { t: atk.total, pose: pose(STANCE, { yaw: end }) },
      ];
    }
    // ---- Phase 16C: deception, footwork and combinations ----------------------
    case 'questionMark': {
      // Mureumpyo chagi. The tell: the knee comes up the centre line exactly as
      // a front kick's does. The clue arrives late: where a front kick would
      // snap out, the knee keeps rising; then the support foot pivots, the hips
      // turn over and the foot comes over the top and down across the head.
      const sh = imp[2] - atk.move.impact.head[2];
      const rv = S - atk.move.tell!.revealBefore;
      const feint = pose(STANCE, {
        hips: v(0, 0.89 + j(0.01), 0.04),
        yaw: -18 + j(4),
        pitch: -4 + j(2),
        twist: 6,
        lLeg: { yaw: -30, pole: dirYaw(-20), point: 0.15 },
        rLeg: { p: v(-0.07, 0.8 + j(0.03), 0.22), pole: v(0, 0.65, 1), point: 0.75, yaw: -10 },
        rArm: { p: v(-0.16, 0.1, 0.14) },
      });
      const rise = pose(feint, { hips: v(0, 0.9, 0.04), yaw: -14, pitch: -8, rLeg: { p: v(-0.1, 1.1, 0.34), pole: v(0, 0.5, 1), point: 0.8 } });
      const turn = pose(STANCE, {
        hips: v(0.02, 0.91, 0.06),
        yaw: 30,
        pitch: -10,
        roll: -18,
        twist: -12,
        lLeg: { yaw: 80, pole: dirYaw(70), point: 0.3 },
        rLeg: { p: v(-0.26, 1.48, 0.44 + sh * 0.5), pole: v(0.3, 0.7, 0.6), point: 0.85, yaw: 0 },
        rArm: { p: v(-0.22, 0.06, 0.1) },
      });
      // Over the top (the path's first anchor), then down across the head.
      const top = pose(turn, { yaw: 52, roll: -28, rLeg: { p: v(-0.2, 1.72, 0.5 + sh), pole: v(0.5, 0.8, 0.3), point: 0.95 } });
      const over = pose(top, { yaw: 62, rLeg: { p: v(-0.18, 1.7, 0.62 + sh) } });
      const extend = pose(top, {
        hips: v(0.04, 0.92, 0.1),
        yaw: 78,
        pitch: -12,
        roll: -30,
        twist: -24,
        lLeg: { yaw: 105, pole: dirYaw(95), point: 0.35 },
        rLeg: { p: ankleFor(imp, 0.1, 0.02), pole: v(0.7, 0.7, 0), point: 1 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.3, -0.05, -0.1), pole: v(-1, -0.5, 0) },
      });
      const follow = pose(extend, {
        yaw: 112,
        roll: -14,
        twist: -30,
        lLeg: { yaw: 136, pole: dirYaw(126) },
        rLeg: { p: v(0.26, imp[1] - 0.42, imp[2] - 0.3), pole: v(0.6, 0.8, 0), point: 0.9 },
      });
      const rechamber = pose(STANCE, {
        hips: v(0, 0.9, 0.04),
        yaw: 40,
        roll: -8,
        twist: -10,
        lLeg: { yaw: 55, pole: dirYaw(45), point: 0.2 },
        rLeg: { p: v(-0.4, 1.0, 0.22), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
      });
      return [
        { t: 0, pose: STANCE },
        { t: s(0.18), pose: load },
        { t: s(0.42), pose: feint },
        { t: rv, pose: rise },
        { t: S - 2.5, pose: turn },
        { t: a(0), pose: top },
        { t: a(0.5), pose: over },
        { t: a(1), pose: extend, ease: 'snap' },
        ...recover(rechamber, extend, follow),
      ];
    }
    // Stance-switching techniques are authored in the stance they finish in
    // (the kick is that stance's rear leg); the animator mirrors them by the
    // final stance throughout (see attackMirror), so the switch is continuous.
    case 'switchRound': {
      const sw = atk.move.switchAt!;
      const pre = mirrorPose(STANCE);
      // A small dip to spring, then the feet scissor past each other just off the mat.
      const dip = pose(pre, { hips: v(0, 0.84, -0.02), pitch: 8, lLeg: { point: 0.25 }, rLeg: { point: 0.25 } });
      const scissor = pose(STANCE, {
        hips: v(0, 0.88, -0.01),
        yaw: 0,
        pitch: 5,
        twist: 0,
        lLeg: { p: v(0.11, ANKLE_H + 0.06, 0.0), pole: dirYaw(0), point: 0.5, yaw: 0 },
        rLeg: { p: v(-0.11, ANKLE_H + 0.06, 0.0), pole: dirYaw(-30), point: 0.5, yaw: -30 },
        lArm: { p: v(0.13, 0.15, 0.27) },
        rArm: { p: v(-0.11, 0.15, 0.26) },
      });
      // Feet planted in the new stance; the weight drops onto the new lead leg.
      const plant = pose(load, { hips: v(0.04, 0.83, 0.0), pitch: STANCE.pitch + 4 });
      const knee = pose(STANCE, {
        hips: v(0.015, 0.885, 0.03),
        yaw: -12 + j(4),
        lLeg: { yaw: 18, pole: dirYaw(12), point: 0.25 },
        rLeg: { p: v(-0.14, (head ? 0.74 : 0.66) + j(0.02), 0.2), pole: v(0, 0.45, 1), point: 0.65, yaw: -12 },
        rArm: { p: v(-0.16, 0.1, 0.14) },
      });
      const chamber = pose(STANCE, {
        hips: v(0, 0.9 + j(0.01), 0.04),
        yaw: 20 + j(6),
        pitch: -2,
        roll: -8,
        twist: -10,
        lLeg: { yaw: 55, pole: dirYaw(45), point: 0.2 },
        rLeg: { p: v(-0.4, (head ? 1.08 : 0.92) + j(0.03), 0.22), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
        rArm: { p: v(-0.2, 0.06, 0.1) },
      });
      const extend = pose(chamber, {
        hips: v(0.04, 0.92, 0.1),
        yaw: 78,
        pitch: head ? -14 : -8,
        roll: head ? -30 : -24,
        twist: -24,
        lLeg: { yaw: 105, pole: dirYaw(95), point: 0.35 },
        rLeg: { p: ankleFor(imp, 0.1, 0.0), pole: v(0.7, 0.7, 0), point: 1 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.3, -0.05, -0.1), pole: v(-1, -0.5, 0) },
      });
      const follow = pose(extend, {
        yaw: 118,
        roll: -14,
        twist: -30,
        lLeg: { yaw: 140, pole: dirYaw(130) },
        rLeg: { p: v(0.3, imp[1] - 0.25, imp[2] - 0.3), pole: v(0.6, 0.8, 0), point: 0.9 },
      });
      return [
        { t: 0, pose: pre },
        { t: sw - 3, pose: dip },
        { t: sw, pose: scissor, ease: 'linear' },
        { t: sw + 2, pose: plant },
        { t: Math.max(sw + 4, s(0.62)), pose: knee },
        { t: s(0.86), pose: chamber },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(pose(chamber, { yaw: 40 }), extend, follow),
      ];
    }
    case 'skipCut': {
      // The rear foot skips up behind the lead foot as the lead knee lifts:
      // both feet leave the mat for the skip (the root rises by aerialLift and
      // travels only then). The rear foot lands on its own stance spot
      // relative to the body, so it never slides, and the cut kick goes in
      // off that support leg.
      const air = atk.move.aerial!;
      const tk = S - air.takeoff;
      const ld = S + air.land;
      const gather = pose(STANCE, {
        hips: v(-0.02, 0.83, -0.03),
        yaw: -54,
        pitch: 7,
        roll: 4,
        lLeg: { yaw: -40, pole: dirYaw(-30), point: 0.2 },
        rLeg: { yaw: -95, pole: dirYaw(-85), point: 0.3 },
      });
      const takeoff = pose(gather, {
        hips: v(-0.02, 0.87, -0.02),
        lLeg: { p: v(0.05, ANKLE_H + 0.04, 0.31), point: 0.75 },
        rLeg: { p: v(-0.17, ANKLE_H + 0.04, -0.3), point: 0.75 },
      });
      const skip = pose(STANCE, {
        hips: v(-0.03, 0.88, -0.03),
        yaw: -72,
        pitch: 2,
        roll: 6,
        twist: 10,
        lLeg: { p: v(0.06, 0.46, 0.3), pole: v(-0.3, 0.6, 1), point: 0.4, yaw: -70 },
        rLeg: { p: v(-0.17, ANKLE_H + 0.08, -0.3), pole: dirYaw(-100), point: 0.55, yaw: -110 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.14, 0.12, 0.24) },
      });
      // Landed on the rear foot, lead knee up in the cut-kick chamber.
      const land = pose(skip, {
        hips: v(-0.05, 0.84, -0.05),
        yaw: -82,
        pitch: 5,
        roll: 8,
        lLeg: { p: v(0.05, (head ? 0.82 : 0.72) + j(0.02), 0.24), pole: v(-0.6, 0.6, 0.6), point: 0.25, yaw: -90 },
        rLeg: { p: v(-0.17, ANKLE_H, -0.3), point: 0, yaw: -120 },
      });
      const chamber = pose(land, {
        hips: v(-0.04, 0.89 + j(0.01), -0.04),
        yaw: -88 + j(3),
        pitch: 0,
        roll: 10,
        twist: 14,
        lLeg: { p: v(0.04, (head ? 0.94 : 0.84) + j(0.02), 0.18) },
        rLeg: { yaw: -140, pole: dirYaw(-130), point: 0.15 },
        rArm: { p: v(-0.16, 0.12, 0.26) },
      });
      const extend = pose(chamber, {
        hips: v(-0.1, 0.9, -0.02),
        yaw: -90,
        roll: head ? 40 : 32,
        rLeg: { yaw: -160, pole: dirYaw(-140), point: 0.25 },
        lLeg: { p: ankleFor(imp, 0.04, 0.03), pole: v(-1, 0.15, 0), point: 0.25 },
        lArm: { p: v(0.1, -0.12, 0.05), pole: v(1, -0.5, 0) },
      });
      const follow = pose(extend, { hips: v(-0.08, 0.88, 0.06), roll: 24, lLeg: { p: v(0.02, imp[1] - 0.3, imp[2] - 0.15) } });
      return [
        { t: 0, pose: STANCE },
        { t: Math.max(1, tk - 2), pose: gather },
        { t: tk, pose: takeoff, ease: 'linear' },
        { t: (tk + ld) / 2, pose: skip },
        { t: ld, pose: land, ease: 'linear' },
        { t: (ld + S) / 2 + 0.5, pose: chamber },
        { t: a(0.6), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(chamber, extend, follow),
      ];
    }
    case 'doubleRound': {
      // The second kick of a double roundhouse (dubal dollyeo chagi). It
      // starts from the first roundhouse's retraction: that foot comes down in
      // front while the other leg scissors up off the mat (the root rises and
      // travels by aerialLift), the hips swivel from one side to the other,
      // and the new rear leg kicks as the landing foot plants.
      const air = atk.move.aerial!;
      const tk = S - air.takeoff;
      const ld = S + air.land;
      // The first kick's retraction, in the first stance (mirrored into this one).
      const first = mirrorPose(
        pose(STANCE, {
          hips: v(0, 0.9, 0.04),
          yaw: 40,
          pitch: -2,
          roll: -8,
          twist: -10,
          lLeg: { yaw: 55, pole: dirYaw(45), point: 0.2 },
          rLeg: { p: v(-0.36, 0.86, 0.3), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
          rArm: { p: v(-0.2, 0.06, 0.1) },
        }),
      );
      const push = pose(first, { hips: v(0, 0.89, 0.05), rLeg: { p: v(-0.05, ANKLE_H + 0.04, 0.31), point: 0.8 } });
      // In the air: the first kicking leg drops, the other knee drives up.
      const scissor = pose(STANCE, {
        hips: v(0, 0.9, 0.04),
        yaw: -12,
        pitch: 0,
        roll: 0,
        twist: 0,
        lLeg: { p: v(0.14, 0.42, 0.3), pole: v(0.2, 0.5, 1), point: 0.6, yaw: 0 },
        rLeg: { p: v(-0.14, 0.5, 0.26), pole: v(0, 0.45, 1), point: 0.65, yaw: -12 },
        lArm: { p: v(0.16, 0.12, 0.26) },
        rArm: { p: v(-0.16, 0.1, 0.14) },
      });
      const reachDown = pose(scissor, {
        yaw: 10,
        roll: -4,
        lLeg: { p: v(0.06, 0.22, 0.31), pole: dirYaw(20), point: 0.45, yaw: 30 },
        rLeg: { p: v(-0.34, (head ? 1.0 : 0.86) + j(0.02), 0.24), pole: v(0, 0.3, 1), point: 0.75, yaw: 0 },
      });
      const chamber = pose(STANCE, {
        hips: v(0, 0.89 + j(0.01), 0.04),
        yaw: 22 + j(4),
        pitch: -2,
        roll: -8,
        twist: -10,
        lLeg: { yaw: 55, pole: dirYaw(45), point: 0.2 },
        rLeg: { p: v(-0.4, (head ? 1.08 : 0.92) + j(0.02), 0.22), pole: v(0, 0.3, 1), point: 0.8, yaw: 0 },
        rArm: { p: v(-0.2, 0.06, 0.1) },
      });
      const extend = pose(chamber, {
        hips: v(0.04, 0.92, 0.1),
        yaw: 78,
        pitch: head ? -14 : -8,
        roll: head ? -30 : -24,
        twist: -24,
        lLeg: { yaw: 105, pole: dirYaw(95), point: 0.35 },
        rLeg: { p: ankleFor(imp, 0.1, 0.0), pole: v(0.7, 0.7, 0), point: 1 },
        lArm: { p: v(0.18, 0.12, 0.26) },
        rArm: { p: v(-0.3, -0.05, -0.1), pole: v(-1, -0.5, 0) },
      });
      const follow = pose(extend, {
        yaw: 118,
        roll: -14,
        twist: -30,
        lLeg: { yaw: 140, pole: dirYaw(130) },
        rLeg: { p: v(0.3, imp[1] - 0.25, imp[2] - 0.3), pole: v(0.6, 0.8, 0), point: 0.9 },
      });
      return [
        { t: 0, pose: first },
        { t: tk, pose: push },
        { t: (tk + ld) / 2, pose: scissor },
        { t: ld - 1, pose: reachDown },
        { t: ld, pose: chamber, ease: 'linear' },
        { t: a(0.5), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(pose(chamber, { yaw: 40 }), extend, follow),
      ];
    }
    case 'back': {
      // Spin clockwise (seen from above), kick straight back, finish the turn.
      const turn = pose(STANCE, {
        yaw: -120,
        // Shoulders and head lead the hips through the turn.
        twist: -22,
        hips: v(0, 0.86, 0.0),
        look: 0.68,
        lLeg: { yaw: -150, pole: dirYaw(-150), point: 0.25 },
        rLeg: { p: v(-0.08, 0.2, -0.12), pole: v(0, 0.5, -1), point: 0.3 },
      });
      const chamber = pose(STANCE, {
        yaw: -178 + j(4),
        pitch: 18 + j(3),
        hips: v(0, 0.88, 0.02),
        look: 0.75,
        lLeg: { p: v(0.02, ANKLE_H, 0.2), yaw: -185, pole: dirYaw(-185), point: 0.15 },
        rLeg: { p: v(-0.02, 0.6 + j(0.03), 0.02), pole: v(0, 0.3, -1), point: 0.2, yaw: 180 },
        lArm: { p: v(0.16, 0.14, 0.24) },
        rArm: { p: v(-0.16, 0.1, 0.2) },
      });
      const extend = pose(chamber, {
        pitch: 34,
        hips: v(0, 0.9, 0.06),
        rLeg: { p: ankleFor(imp, 0.02, -0.06), pole: v(0, -1, -0.4), point: 0.05 },
      });
      const rechamber = pose(chamber, { yaw: -230, pitch: 8 });
      const follow = pose(extend, { yaw: -205, pitch: 26, hips: v(0, 0.88, 0.12) });
      // The spin always completes; the recovery ends a full turn later (-360°).
      return [
        { t: 0, pose: STANCE },
        { t: s(0.18), pose: pose(load, { yaw: STANCE.yaw - 10 }) },
        { t: s(0.45), pose: turn },
        { t: s(0.85), pose: chamber },
        { t: a(0.6), pose: extend, ease: 'snap' },
        { t: a(1), pose: extend },
        ...recover(rechamber, extend, follow, STANCE.yaw - 360),
      ];
    }
  }
}

/**
 * Impulse envelope for reactions: fast rise (about 3 ticks), then an eased
 * decay over the stun. Returns 0..1.
 */
export function reactionEnvelope(t: number, stun: number): number {
  const rise = 3;
  if (t <= 0) return 0;
  if (t < rise) return smoothstep(t / rise);
  const k = clamp((t - rise) / Math.max(1, stun - rise), 0, 1);
  // Late in the recovery the body rocks slightly past neutral and settles:
  // a small balance correction instead of a flat return (0 at k = 0.6 and 1).
  const correct = k > 0.6 ? 0.16 * Math.sin((Math.PI * (k - 0.6)) / 0.4) : 0;
  return 1 - smoothstep(k) - correct;
}

export interface ReactionInfo {
  zone: 'body' | 'head';
  heavy: boolean;
  /** +1 from the defender's left, -1 from the right, 0 straight on. */
  side: number;
}

/**
 * Procedural hit reaction layered on the fighting stance (orthodox frame):
 * body shots fold the trunk and drive the hips back; head shots snap the head
 * and torso away from the strike. The guard is disturbed but kept, so the
 * fighter reads as a fighter rather than a ragdoll.
 */
export function hitPose(base: Pose, r: ReactionInfo, e: number): Pose {
  const k = e * (r.heavy ? 1.45 : 1);
  const sd = r.side;
  if (r.zone === 'body') {
    return pose(base, {
      hips: v(base.hips[0] - sd * 0.03 * k, base.hips[1] - 0.05 * k, base.hips[2] - 0.09 * k),
      pitch: base.pitch + 20 * k,
      roll: base.roll + sd * 6 * k,
      twist: base.twist - sd * 10 * k,
      head: base.head + sd * 8 * k,
      lArm: { p: v(base.lArm.p[0] - 0.04 * k, base.lArm.p[1] - 0.12 * k, base.lArm.p[2] - 0.08 * k) },
      rArm: { p: v(base.rArm.p[0] + 0.04 * k, base.rArm.p[1] - 0.1 * k, base.rArm.p[2] - 0.06 * k) },
    });
  }
  return pose(base, {
    hips: v(base.hips[0] - sd * 0.04 * k, base.hips[1] - 0.03 * k, base.hips[2] - 0.07 * k),
    pitch: base.pitch - 16 * k,
    roll: base.roll + sd * 10 * k,
    twist: base.twist - sd * 18 * k,
    head: base.head - sd * 28 * k,
    look: base.look * (1 - 0.6 * k),
    lArm: { p: v(base.lArm.p[0] + 0.05 * k, base.lArm.p[1] + 0.06 * k, base.lArm.p[2] - 0.1 * k) },
    rArm: { p: v(base.rArm.p[0] - 0.05 * k, base.rArm.p[1] + 0.05 * k, base.rArm.p[2] - 0.1 * k) },
  });
}

/** Blocked strike: forearms driven back into the guard, torso absorbs it. */
export function blockPose(base: Pose, r: ReactionInfo | null, e: number): Pose {
  const sd = r?.side ?? 0;
  return pose(base, {
    hips: v(base.hips[0], base.hips[1] - 0.025 * e, base.hips[2] - 0.06 * e),
    pitch: base.pitch - 9 * e,
    twist: base.twist - sd * 9 * e,
    lArm: { p: v(base.lArm.p[0] - 0.02 * e, base.lArm.p[1] + 0.02 * e, base.lArm.p[2] - 0.07 * e) },
    rArm: { p: v(base.rArm.p[0] + 0.02 * e, base.rArm.p[1] + 0.02 * e, base.rArm.p[2] - 0.06 * e) },
  });
}
