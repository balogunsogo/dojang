import type { AttackKind, TargetHeight } from '../input/actions';
import type { V3 } from '../math';

/**
 * Frame data and strike geometry for every technique. Times are in 60 Hz
 * ticks. Geometry is in the attacker's local frame [side(+left), up, forward]
 * for an ORTHODOX stance (left foot forward, kicks thrown with the rear/right
 * leg). Southpaw mirrors the side axis.
 *
 * The same data drives hit detection (sim) and the kick keyframes (animation),
 * so what you see is what is tested.
 */
export interface MoveDef {
  id: AttackKind;
  name: string;
  korean: string;
  limb: 'rearFoot' | 'leadFoot' | 'rearHand';
  startup: number;
  active: number;
  recovery: number;
  stamina: number;
  /** Arcade damage (body). Head hits multiply by HEAD_DAMAGE_MULT. */
  damage: number;
  heights: TargetHeight[];
  /** Strike point at the start of the active window (end of chamber). */
  chamber: V3;
  impact: Record<TargetHeight, V3>;
  /** Strike sphere radius. */
  radius: number;
  hitstun: number;
  blockstun: number;
  /** Knock-back speed applied to the defender on hit (m/s). */
  pushback: number;
  /** Forward travel of the attacker over startup+active (m). */
  advance: number;
  /** Spinning technique (WT awards bonus points for turning kicks). */
  turning: boolean;
  /**
   * How far the body rotates away from the opponent before the strike lands
   * (degrees). Turning-kick eligibility requires >= 180 (back turned to the
   * opponent during delivery); the hip turnover of a roundhouse does not count.
   */
  turnDegrees: number;
  /** Ticks into recovery after which a successful hit can be chained. */
  cancelAfter: number;
  /**
   * Phase 16: a non-linear striking path through the active window, as
   * anchors in the same local frame (the last anchor is the impact). Moves
   * without one keep the original chamber → impact sweep, unchanged.
   *  - descending: the heel drops onto the target from above (axe kicks)
   *  - lateral: the heel sweeps sideways across the target (hook kick)
   *  - angled: the foot arrives across an unusual line (twisting kick)
   *  - arcing: the foot rises as a front kick, then arcs over and down onto
   *    the head as a roundhouse (question-mark kick)
   */
  path?: { kind: StrikePathKind; anchors: Partial<Record<TargetHeight, readonly V3[]>> };
  /** Technique family (presentation, coaching and mastery grouping). */
  family?: Family;
  /**
   * Weight in the AI's tactical choice (1 = as the original eight). New
   * techniques start below 1 and are never used for stop-kicks or punishes.
   */
  aiWeight?: number;
  /**
   * Phase 16B: a short jump, as ticks relative to the start of the active
   * window (takeoff before it, landing after it) and the apex height (m).
   * Phase 16C: `land` may be negative or zero, for a hop that lands before
   * the strike (the skipping cut kick's skip, the double roundhouse's scissor).
   * The height is a fixed parabola of the attack tick (see aerialLift), so it
   * is identical in the simulation, rollback, replays and the renderer; the
   * strike point and the fighter's own hurt volumes rise with it.
   */
  aerial?: { takeoff: number; land: number; lift: number };
  /**
   * Phase 16C: what the technique looks like early on. Until `revealBefore`
   * ticks before the active window it reads as `as` (a front kick for the
   * question-mark kick; null = footwork, no attack yet, for the switch
   * roundhouse). The animation shows the same thing, and the AI perceives
   * the tell rather than the move (Fighter.telegraph), so a feint is a feint
   * for both players.
   */
  tell?: { as: AttackKind | null; revealBefore: number };
  /**
   * Phase 16C: tick of the attack on which the stance changes (the feet swap
   * places). The kick is thrown with the rear leg of the new stance, and the
   * fighter finishes in it.
   */
  switchAt?: number;
  /**
   * Phase 16C: a second kick that only follows `after`. A lone press throws
   * `after` (the first kick). A second press from `accept` ticks before the
   * end of the first kick's active window starts this one, at the earliest on
   * the first kick's last active tick + 1 and at the latest `latest` ticks
   * after it. A press earlier than that (mashing) cancels the follow-up for
   * that kick. Each kick is its own attack, with its own single contact.
   */
  followUp?: { after: AttackKind; accept: number; latest: number };
}

export type StrikePathKind = 'linear' | 'descending' | 'lateral' | 'angled' | 'arcing';
export type Family = 'punch' | 'front' | 'roundhouse' | 'side' | 'back' | 'axe' | 'hook' | 'push' | 'twist';

/** Closest a curved-path technique's impact is pulled in by the distance latch (m). */
export const PATH_MIN_REACH = 0.5;

export const HEAD_DAMAGE_MULT = 1.35;
/** Extra startup ticks for head-height variants (higher chamber). */
export const HEAD_STARTUP_EXTRA = 2;
export const HEAD_STAMINA_EXTRA = 2;

export const MOVES: Record<AttackKind, MoveDef> = {
  punch: {
    id: 'punch',
    name: 'Straight punch',
    korean: 'Jireugi',
    limb: 'rearHand',
    startup: 6,
    active: 3,
    recovery: 12,
    stamina: 5,
    damage: 5,
    heights: ['body'],
    chamber: [-0.16, 1.24, 0.28],
    impact: { body: [-0.04, 1.2, 0.8], head: [-0.04, 1.2, 0.8] },
    radius: 0.08,
    hitstun: 14,
    blockstun: 8,
    pushback: 1.2,
    advance: 0.12,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 4,
  },
  front: {
    id: 'front',
    name: 'Front kick',
    korean: 'Ap chagi',
    limb: 'rearFoot',
    startup: 10,
    active: 4,
    recovery: 16,
    stamina: 10,
    damage: 9,
    heights: ['body', 'head'],
    chamber: [-0.08, 0.78, 0.38],
    impact: { body: [-0.05, 1.12, 1.0], head: [-0.05, 1.5, 0.86] },
    radius: 0.11,
    hitstun: 20,
    blockstun: 10,
    pushback: 2.2,
    advance: 0.15,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
  },
  round: {
    id: 'round',
    name: 'Roundhouse kick',
    korean: 'Dollyeo chagi',
    limb: 'rearFoot',
    startup: 11,
    active: 4,
    recovery: 17,
    stamina: 12,
    damage: 11,
    heights: ['body', 'head'],
    chamber: [-0.42, 1.0, 0.36],
    impact: { body: [0.02, 1.12, 1.02], head: [0.02, 1.52, 0.9] },
    radius: 0.12,
    hitstun: 22,
    blockstun: 11,
    pushback: 2.0,
    advance: 0.1,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
  },
  side: {
    id: 'side',
    name: 'Side kick',
    korean: 'Yeop chagi',
    limb: 'rearFoot',
    startup: 14,
    active: 5,
    recovery: 21,
    stamina: 15,
    damage: 14,
    heights: ['body', 'head'],
    chamber: [-0.04, 0.98, 0.32],
    impact: { body: [0.0, 1.12, 1.2], head: [0.0, 1.48, 1.06] },
    radius: 0.12,
    hitstun: 26,
    blockstun: 13,
    pushback: 3.6,
    advance: 0.2,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 12,
  },
  back: {
    id: 'back',
    name: 'Back kick',
    korean: 'Dwi chagi',
    limb: 'rearFoot',
    startup: 17,
    active: 5,
    recovery: 24,
    stamina: 18,
    damage: 17,
    heights: ['body', 'head'],
    chamber: [0.0, 0.88, 0.28],
    impact: { body: [0.0, 1.1, 1.12], head: [0.0, 1.5, 1.02] },
    radius: 0.13,
    hitstun: 30,
    blockstun: 14,
    pushback: 4.2,
    advance: 0.15,
    turning: true,
    turnDegrees: 180,
    cancelAfter: 99,
  },
  // Lead-leg techniques: thrown with the front leg, weight loaded onto the
  // rear (support) leg. Faster and cheaper than their rear-leg versions,
  // shorter hip drive (less pushback/damage), quicker recovery but a smaller
  // cancel window. Geometry is on the lead (+side) half for orthodox.
  leadFront: {
    id: 'leadFront',
    name: 'Lead front kick',
    korean: 'Apbal ap chagi',
    limb: 'leadFoot',
    startup: 8,
    active: 3,
    recovery: 14,
    stamina: 7,
    damage: 6,
    heights: ['body', 'head'],
    chamber: [0.08, 0.74, 0.46],
    impact: { body: [0.06, 1.1, 1.06], head: [0.06, 1.48, 0.94] },
    radius: 0.1,
    hitstun: 16,
    blockstun: 8,
    pushback: 1.7,
    advance: 0.1,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 6,
  },
  leadRound: {
    id: 'leadRound',
    name: 'Lead roundhouse',
    korean: 'Apbal dollyeo chagi',
    limb: 'leadFoot',
    startup: 7,
    active: 3,
    recovery: 14,
    stamina: 8,
    damage: 7,
    heights: ['body', 'head'],
    chamber: [0.34, 0.96, 0.46],
    impact: { body: [0.0, 1.12, 1.08], head: [0.0, 1.52, 0.96] },
    radius: 0.11,
    hitstun: 16,
    blockstun: 9,
    pushback: 1.4,
    advance: 0.16,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 6,
  },
  leadSide: {
    id: 'leadSide',
    name: 'Lead side kick (cut kick)',
    korean: 'Apbal yeop chagi',
    limb: 'leadFoot',
    startup: 9,
    active: 4,
    recovery: 16,
    stamina: 9,
    damage: 8,
    heights: ['body', 'head'],
    chamber: [0.06, 0.9, 0.4],
    impact: { body: [0.0, 1.1, 1.24], head: [0.0, 1.45, 1.1] },
    radius: 0.11,
    hitstun: 18,
    blockstun: 10,
    pushback: 3.0,
    advance: 0.06,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
  },
  // ---- Phase 16A: grounded techniques ------------------------------------
  // Head-only axe and hook kicks: their striking segment crosses the head
  // first, so a body request is promoted to head (see resolveHeight).
  axe: {
    id: 'axe',
    name: 'Axe kick',
    korean: 'Naeryeo chagi',
    limb: 'rearFoot',
    // Head startup 16 (14 + 2): slower than a head roundhouse (13), faster than a side kick.
    startup: 14,
    active: 4,
    recovery: 22,
    stamina: 15,
    damage: 13,
    heights: ['head'],
    // Top of the rise, foot above head height in front of the target.
    chamber: [-0.04, 1.98, 0.86],
    impact: { body: [-0.04, 1.4, 0.9], head: [-0.04, 1.4, 0.9] },
    radius: 0.12,
    hitstun: 24,
    blockstun: 14,
    pushback: 1.3,
    advance: 0.14,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 14,
    path: { kind: 'descending', anchors: { head: [[-0.04, 1.98, 0.86], [-0.04, 1.76, 0.9], [-0.04, 1.4, 0.9]] } },
    family: 'axe',
    aiWeight: 0.5,
  },
  leadAxe: {
    id: 'leadAxe',
    name: 'Lead-leg axe kick',
    korean: 'Apbal naeryeo chagi',
    limb: 'leadFoot',
    startup: 11,
    active: 3,
    recovery: 17,
    stamina: 11,
    damage: 9,
    heights: ['head'],
    chamber: [0.08, 1.9, 0.9],
    impact: { body: [0.06, 1.42, 0.94], head: [0.06, 1.42, 0.94] },
    radius: 0.11,
    hitstun: 20,
    blockstun: 11,
    pushback: 1.0,
    advance: 0.12,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 10,
    path: { kind: 'descending', anchors: { head: [[0.08, 1.9, 0.9], [0.07, 1.7, 0.93], [0.06, 1.42, 0.94]] } },
    family: 'axe',
    aiWeight: 0.6,
  },
  hook: {
    id: 'hook',
    name: 'Hook kick',
    korean: 'Huryeo chagi',
    limb: 'rearFoot',
    startup: 14,
    active: 4,
    recovery: 20,
    stamina: 14,
    damage: 12,
    heights: ['head'],
    // Side-kick chamber, extended just past the target on the attacker's left;
    // the heel then sweeps back to the right across the head.
    chamber: [0.36, 1.56, 0.96],
    impact: { body: [-0.22, 1.56, 0.92], head: [-0.22, 1.56, 0.92] },
    radius: 0.12,
    hitstun: 22,
    blockstun: 12,
    pushback: 1.6,
    advance: 0.12,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 12,
    path: { kind: 'lateral', anchors: { head: [[0.36, 1.56, 0.96], [0.12, 1.58, 0.96], [-0.22, 1.56, 0.92]] } },
    family: 'hook',
    aiWeight: 0.5,
  },
  push: {
    id: 'push',
    name: 'Push kick',
    korean: 'Mireo chagi',
    limb: 'leadFoot',
    // A stopper: as fast as a lead front kick, little damage, a big shove.
    startup: 8,
    active: 4,
    recovery: 15,
    stamina: 8,
    damage: 4,
    heights: ['body'],
    chamber: [0.07, 0.86, 0.42],
    impact: { body: [0.05, 1.08, 1.06], head: [0.05, 1.08, 1.06] },
    radius: 0.13,
    hitstun: 12,
    blockstun: 10,
    pushback: 4.6,
    advance: 0.12,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
    family: 'push',
    aiWeight: 0.6,
  },
  twist: {
    id: 'twist',
    name: 'Twisting kick',
    korean: 'Bituro chagi',
    limb: 'rearFoot',
    startup: 12,
    active: 4,
    recovery: 18,
    stamina: 12,
    damage: 10,
    heights: ['body', 'head'],
    // Knee crosses to the inside (attacker's left); the foot snaps outward
    // and up into the target, the opposite line to a rear roundhouse.
    chamber: [0.26, 0.98, 0.44],
    impact: { body: [-0.02, 1.12, 1.0], head: [-0.02, 1.5, 0.88] },
    radius: 0.11,
    hitstun: 20,
    blockstun: 11,
    pushback: 1.8,
    advance: 0.08,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 10,
    path: {
      kind: 'angled',
      anchors: {
        body: [[0.26, 0.98, 0.44], [0.2, 1.06, 0.8], [-0.02, 1.12, 1.0]],
        head: [[0.26, 1.38, 0.44], [0.2, 1.46, 0.74], [-0.02, 1.5, 0.88]],
      },
    },
    family: 'twist',
    aiWeight: 0.5,
  },
  // ---- Phase 16B: rotation and aerial techniques ------------------------
  // All three spin clockwise from above (the back-kick direction: the rear
  // shoulder turns away and the back is shown to the opponent), so all three
  // are turning techniques by delivery (turnDegrees >= 180).
  spinHook: {
    id: 'spinHook',
    name: 'Spinning hook kick',
    korean: 'Dwi huryeo chagi',
    limb: 'rearFoot',
    startup: 17,
    active: 4,
    recovery: 24,
    stamina: 18,
    damage: 15,
    heights: ['head'],
    chamber: [0.52, 1.54, 0.7],
    impact: { body: [-0.42, 1.54, 0.8], head: [-0.42, 1.54, 0.8] },
    radius: 0.12,
    hitstun: 26,
    blockstun: 14,
    pushback: 2.4,
    advance: 0.1,
    turning: true,
    turnDegrees: 270,
    cancelAfter: 99,
    // The straight leg is carried round by the spin: the heel sweeps across the
    // front of the head from the attacker's left to right.
    path: { kind: 'lateral', anchors: { head: [[0.52, 1.54, 0.7], [0.06, 1.58, 0.98], [-0.42, 1.54, 0.8]] } },
    family: 'hook',
    aiWeight: 0.35,
  },
  tornado: {
    id: 'tornado',
    name: 'Tornado kick',
    korean: 'Dolgae chagi',
    limb: 'rearFoot',
    startup: 19,
    active: 4,
    recovery: 26,
    stamina: 20,
    damage: 16,
    heights: ['body', 'head'],
    // Local to the airborne root: world height = local + lift (≈0.31 m at contact).
    chamber: [-0.42, 0.72, 0.36],
    impact: { body: [0.02, 0.82, 1.0], head: [0.02, 1.2, 0.88] },
    radius: 0.12,
    hitstun: 28,
    blockstun: 14,
    pushback: 3.4,
    advance: 0.4,
    turning: true,
    turnDegrees: 360,
    cancelAfter: 99,
    family: 'roundhouse',
    aiWeight: 0.2,
    aerial: { takeoff: 8, land: 9, lift: 0.32 },
  },
  jumpBack: {
    id: 'jumpBack',
    name: 'Jumping back kick',
    korean: 'Twieo dwi chagi',
    limb: 'rearFoot',
    startup: 18,
    active: 5,
    recovery: 26,
    stamina: 20,
    damage: 18,
    heights: ['body'],
    chamber: [0.0, 0.6, 0.28],
    impact: { body: [0.0, 0.8, 1.1], head: [0.0, 0.8, 1.1] },
    radius: 0.13,
    hitstun: 30,
    blockstun: 14,
    pushback: 4.4,
    advance: 0.12,
    turning: true,
    turnDegrees: 180,
    cancelAfter: 99,
    family: 'back',
    aiWeight: 0.2,
    aerial: { takeoff: 7, land: 8, lift: 0.3 },
  },
  // ---- Phase 16C: deception, footwork and combinations -------------------
  questionMark: {
    id: 'questionMark',
    name: 'Question-mark kick',
    korean: 'Mureumpyo chagi',
    limb: 'rearFoot',
    // Head startup 17: the feint costs time. It reads as a front kick
    // (startup 10) until 6 ticks before the active window, so a defender
    // doesn't see a slow kick to stop-kick until it is too late to.
    startup: 15,
    active: 4,
    recovery: 19,
    stamina: 14,
    damage: 12,
    heights: ['head'],
    // The knee has risen as for a front kick; the hips have turned over and the
    // foot comes over the top and down across the head.
    chamber: [-0.2, 1.8, 0.6],
    impact: { body: [0.02, 1.52, 0.9], head: [0.02, 1.52, 0.9] },
    radius: 0.12,
    hitstun: 22,
    blockstun: 12,
    pushback: 1.8,
    advance: 0.12,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 10,
    path: { kind: 'arcing', anchors: { head: [[-0.2, 1.8, 0.6], [-0.18, 1.78, 0.72], [0.02, 1.52, 0.9]] } },
    family: 'roundhouse',
    aiWeight: 0.5,
    tell: { as: 'front', revealBefore: 6 },
  },
  switchRound: {
    id: 'switchRound',
    name: 'Switch roundhouse',
    korean: 'Bal bakkwo dollyeo chagi',
    limb: 'rearFoot',
    // The feet swap on tick 5 (a quick scissor step), the new rear leg kicks.
    startup: 14,
    active: 4,
    recovery: 19,
    stamina: 13,
    damage: 12,
    heights: ['body', 'head'],
    chamber: [-0.42, 1.0, 0.36],
    impact: { body: [0.02, 1.12, 1.02], head: [0.02, 1.52, 0.9] },
    radius: 0.12,
    hitstun: 22,
    blockstun: 11,
    pushback: 2.2,
    advance: 0.1,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
    family: 'roundhouse',
    aiWeight: 0.5,
    switchAt: 5,
    tell: { as: null, revealBefore: 9 },
  },
  skipCut: {
    id: 'skipCut',
    name: 'Skipping cut kick',
    korean: 'Kkangchung yeop chagi',
    limb: 'leadFoot',
    // The rear foot skips up behind the lead foot (0.55 m, in the air), the
    // lead leg chambers on landing and cuts in.
    startup: 14,
    active: 4,
    recovery: 18,
    stamina: 12,
    damage: 9,
    heights: ['body', 'head'],
    chamber: [0.06, 0.9, 0.4],
    impact: { body: [0.0, 1.1, 1.24], head: [0.0, 1.45, 1.1] },
    radius: 0.11,
    hitstun: 18,
    blockstun: 10,
    pushback: 3.2,
    advance: 0.55,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 8,
    family: 'side',
    aiWeight: 0.15,
    aerial: { takeoff: 11, land: -4, lift: 0.06 },
  },
  doubleRound: {
    id: 'doubleRound',
    name: 'Double roundhouse (second kick)',
    korean: 'Dubal dollyeo chagi',
    limb: 'rearFoot',
    // The first kick's foot comes down in front as the other leg scissors up
    // (stance changes on tick 3), and the new rear leg kicks.
    startup: 9,
    active: 4,
    recovery: 20,
    stamina: 10,
    damage: 10,
    heights: ['body', 'head'],
    chamber: [-0.42, 1.0, 0.36],
    impact: { body: [0.02, 1.12, 1.02], head: [0.02, 1.52, 0.9] },
    radius: 0.12,
    hitstun: 20,
    blockstun: 11,
    pushback: 2.4,
    advance: 0.3,
    turning: false,
    turnDegrees: 0,
    cancelAfter: 99,
    family: 'roundhouse',
    // Never picked on its own: the chance the AI follows its roundhouse with
    // the second kick is combo × expanded × aiWeight (Black belt ≈ 0.29).
    aiWeight: 0.6,
    switchAt: 3,
    aerial: { takeoff: 8, land: 0, lift: 0.1 },
    followUp: { after: 'round', accept: 6, latest: 8 },
  },
};

export function moveTotal(m: MoveDef, height: TargetHeight): number {
  return startupOf(m, height) + m.active + m.recovery;
}
export function startupOf(m: MoveDef, height: TargetHeight): number {
  return m.startup + (height === 'head' ? HEAD_STARTUP_EXTRA : 0);
}
export function staminaCost(m: MoveDef, height: TargetHeight): number {
  return m.stamina + (height === 'head' ? HEAD_STAMINA_EXTRA : 0);
}
/**
 * Heights a move can actually target: an unsupported request falls back to
 * the move's first height (body for every original technique; head for the
 * head-only axe and hook kicks).
 */
export function resolveHeight(m: MoveDef, h: TargetHeight): TargetHeight {
  return m.heights.includes(h) ? h : m.heights[0];
}

/**
 * Height (m) of the fighter's root above the mat `tick` ticks into an attack
 * whose active window starts at `startup`: 0 on the ground, a parabola
 * between takeoff and landing. Pure function of the attack, so it never
 * drifts between peers, replays or render rates.
 */
export function aerialLift(m: MoveDef, startup: number, tick: number): number {
  const air = m.aerial;
  if (!air) return 0;
  const t0 = startup - air.takeoff;
  const t1 = startup + air.land;
  if (tick <= t0 || tick >= t1) return 0;
  const u = (tick - t0) / (t1 - t0);
  return 4 * air.lift * u * (1 - u);
}
