import type { CombatWorld } from '../combat/CombatWorld';
import type { AttackKind, FighterIntent, TargetHeight } from '../input/actions';
import { createRng } from '../math';

/**
 * Phase 15 advanced training: a seeded, deterministic partner script.
 *
 * Per tick it moves through `wait → cue → attack | open | feint → cover → wait`
 * and writes the partner's FighterIntent into the slot TrainingController
 * hands it (no allocation per tick). The whole schedule (techniques, zones,
 * feints, waits) is drawn from the seed at construction, so a tier and seed
 * always give the same run.
 *
 * The tell: the partner guards while waiting; the cue drops the guard and
 * takes a half step in (existing footwork, no new animation). A feint runs
 * the same cue routine and simply throws nothing.
 */
export type DrillId = 'react-defend' | 'find-opening' | 'counter-recovery';
export type Tier = 1 | 2 | 3;
export type Zone = 'body' | 'head';

export const TIER_NAME: Record<Tier, string> = { 1: 'Steady', 2: 'Sharp', 3: 'Fight Pace' };
export const TIERS_LIST: Tier[] = [1, 2, 3];

export interface TierSpec {
  /** Attempts in a run (feints are extra cues, not attempts). */
  attempts: number;
  /** Good outcomes needed to pass. */
  pass: number;
  /** Ticks from the cue to the attack starting (Read and defend, Counter the recovery). */
  cueLead: number;
  /** Ticks the opening stays open (Find the opening). */
  window: number;
  /** Ticks after the partner's recovery before it re-guards (Counter the recovery). */
  cover: number;
  techniques: AttackKind[];
  zones: Zone[];
  /** Chance of a feint before an attack (not before the first). */
  feint: number;
  /** Partner circles (the existing moving script). */
  moving: boolean;
}

/**
 * Tier table: the values of the Phase 15 technical discovery. Initial tuning
 * constants, to be confirmed in playtest (partner-side values only).
 * Counter the recovery doesn't state a cue lead; it uses Read and defend's,
 * matching the design's “≈ 0.9 / 0.57 / 0.4 s to contact”.
 *
 * Approved deviation: Fight Pace's cover is 8 ticks, not 0 (provisional,
 * 15.2 review; to be confirmed on a physical phone in 15.4). Measured on the
 * real simulation, a buffered fast counter can't beat a cover of 0–1 after
 * a blocked front kick, roundhouse or lead roundhouse, so 8 / 10 was out of
 * reach. At 3 every technique is punishable with a press during blockstun;
 * 8 also admits a press up to about 300 ms after the block (a realistic touch
 * reaction). Engine timing is unchanged.
 *
 * Adjustable for device UAT: see `applyTuning` (dev / UAT builds only).
 */
export const TIERS: Record<DrillId, Record<Tier, TierSpec>> = {
  'react-defend': {
    1: { attempts: 10, pass: 8, cueLead: 45, window: 0, cover: 0, techniques: ['front'], zones: ['body'], feint: 0, moving: false },
    2: { attempts: 10, pass: 8, cueLead: 24, window: 0, cover: 0, techniques: ['front', 'round'], zones: ['body'], feint: 0, moving: false },
    3: { attempts: 12, pass: 9, cueLead: 12, window: 0, cover: 0, techniques: ['front', 'round', 'leadRound'], zones: ['body', 'head'], feint: 0.25, moving: false },
  },
  'find-opening': {
    1: { attempts: 8, pass: 6, cueLead: 0, window: 60, cover: 0, techniques: [], zones: ['body'], feint: 0, moving: false },
    2: { attempts: 8, pass: 6, cueLead: 0, window: 42, cover: 0, techniques: [], zones: ['body', 'head'], feint: 0, moving: false },
    3: { attempts: 10, pass: 8, cueLead: 0, window: 30, cover: 0, techniques: [], zones: ['body', 'head'], feint: 0, moving: true },
  },
  'counter-recovery': {
    1: { attempts: 8, pass: 6, cueLead: 45, window: 0, cover: 36, techniques: ['front'], zones: ['body'], feint: 0, moving: false },
    2: { attempts: 8, pass: 6, cueLead: 24, window: 0, cover: 12, techniques: ['front', 'round'], zones: ['body'], feint: 0, moving: false },
    3: { attempts: 10, pass: 8, cueLead: 12, window: 0, cover: 8, techniques: ['front', 'round', 'side', 'leadRound'], zones: ['body', 'head'], feint: 0, moving: false },
  },
};

/** The shipped table, kept so tuning can always be reset. */
const DEFAULT_TIERS: Record<DrillId, Record<Tier, TierSpec>> = JSON.parse(JSON.stringify(TIERS));
const TUNABLE = ['attempts', 'pass', 'cueLead', 'window', 'cover', 'feint'] as const;
type Tunable = (typeof TUNABLE)[number];

/**
 * Real-device UAT: override partner-side numbers without a rebuild, e.g.
 * `counter-recovery.3.cover=4,react-defend.3.cueLead=14`. Each call starts
 * from the shipped table; unknown or invalid entries are ignored. Runs
 * already in progress keep their values. Returns the overrides applied.
 * Frame data and combat timing are never tunable.
 */
export function applyTuning(spec: string | null | undefined): string[] {
  for (const d of Object.keys(DEFAULT_TIERS) as DrillId[]) for (const t of TIERS_LIST) Object.assign(TIERS[d][t], DEFAULT_TIERS[d][t]);
  const applied: string[] = [];
  for (const part of (spec ?? '').split(/[,;\s]+/)) {
    const m = /^([a-z-]+)\.([123])\.([a-zA-Z]+)=(-?[\d.]+)$/.exec(part);
    if (!m) continue;
    const [, drill, tier, key, raw] = m;
    const row = TIERS[drill as DrillId]?.[Number(tier) as Tier];
    const v = Number(raw);
    if (!row || !(TUNABLE as readonly string[]).includes(key) || !Number.isFinite(v)) continue;
    const ok = key === 'feint' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && v <= 600;
    if (!ok) continue;
    if ((key === 'attempts' || key === 'pass') && v < 1) continue;
    row[key as Tunable] = v;
    if (row.pass > row.attempts) row.pass = row.attempts;
    applied.push(`${drill}.${tier}.${key}=${v}`);
  }
  return applied;
}

/** Waits between attempts (ticks): openings 1.2–2.4 s (discovery); attacks 1.0–1.6 s. */
const OPEN_WAIT: [number, number] = [72, 144];
const ATTACK_WAIT: [number, number] = [60, 96];
/** The half step of the tell: forward footwork for at most this many ticks. */
export const HALF_STEP_TICKS = 12;
const HALF_STEP_SPEED = 0.25;
/** Feint parity is asserted over this many cue ticks. */
export const FEINT_PARITY_TICKS = 12;
/** After a feint, the guard stays down this long before covering. */
const FEINT_HOLD = 18;
/** Standoff for attacking drills: hold it while waiting, attack only within reach. */
const STANDOFF = 1.25;
/** A still opening partner returns to kicking range while guarded (undoing knockback). */
const OPEN_RANGE = 1.0;
const REACH = 1.35;
/** An attack that hasn't started this long after the cue ended was interrupted. */
const ATTACK_GIVE_UP = 20;

export type PartnerPhase = 'wait' | 'cue' | 'attack' | 'open' | 'feint' | 'cover' | 'done';

export interface PlannedCue {
  kind: 'attack' | 'feint' | 'open';
  technique: AttackKind | null;
  zone: Zone;
  /** Ticks to wait (guarded) before this cue or opening. */
  wait: number;
}

/** Build a run's schedule from a seed (exported for tests). */
export function planRun(drill: DrillId, tier: Tier, seed: number): PlannedCue[] {
  const spec = TIERS[drill][tier];
  const rng = createRng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];
  const between = ([a, b]: [number, number]) => a + Math.floor(rng() * (b - a + 1));
  const plan: PlannedCue[] = [];
  for (let i = 0; i < spec.attempts; i++) {
    if (drill === 'find-opening') {
      plan.push({ kind: 'open', technique: null, zone: pick(spec.zones), wait: between(OPEN_WAIT) });
      continue;
    }
    // A feint draws from the same rng stream whatever happens, so the schedule stays aligned.
    const feint = rng() < spec.feint && i > 0;
    if (feint) plan.push({ kind: 'feint', technique: null, zone: 'body', wait: between(ATTACK_WAIT) });
    plan.push({ kind: 'attack', technique: pick(spec.techniques), zone: pick(spec.zones), wait: between(ATTACK_WAIT) });
  }
  return plan;
}

export class PartnerScript {
  readonly drill: DrillId;
  readonly tier: Tier;
  readonly spec: TierSpec;
  readonly plan: PlannedCue[];
  /** Index of the planned cue in progress (or next). */
  index = 0;
  phase: PartnerPhase = 'wait';
  private phaseStart = 0;
  /** Tick the current cue began (guard dropped), or -1. */
  cueTick = -1;
  /** Tick the current opening began, or -1. */
  openTick = -1;
  /** Tick the partner re-guarded after its attack (Counter the recovery), or -1. */
  coverTick = -1;
  /** Tick the partner's attack started (seen in state), or -1. */
  attackTick = -1;
  /** Tick the partner's attack recovery ended, or -1. */
  recoveredTick = -1;
  /** The cue or opening began on the tick being simulated (the UI plays the tell sound then). */
  cueStarted = false;
  openStarted = false;
  /** The current opening closed this tick without being taken. */
  openExpired = false;
  /** The planned attack never started (interrupted). */
  aborted = false;
  /** Partner snapshot taken before world.step (state and attack phase as of the previous tick). */
  snapState: string = 'idle';
  snapPhase: string | null = null;
  /** The player's guard as of the previous tick (for the “guard down at the cue” rule). */
  snapPlayerGuard = false;
  private lastTick = 0;
  private moveTimer = 60;
  private moveDir = 1;
  private readonly moveRng: () => number;
  private sawAttack = false;

  constructor(drill: DrillId, tier: Tier, seed = 7) {
    this.drill = drill;
    this.tier = tier;
    this.spec = TIERS[drill][tier];
    this.plan = planRun(drill, tier, seed);
    this.moveRng = createRng(seed ^ 0x5f3759df);
  }

  get current(): PlannedCue | null {
    return this.plan[this.index] ?? null;
  }
  /** The zone lit (or about to be lit) for the current opening. */
  get zone(): Zone | null {
    return this.drill === 'find-opening' ? (this.current?.zone ?? null) : null;
  }
  /** 0..1 through the cue lead (the Steady ring closes over it), or -1 outside a cue. */
  get cueProgress(): number {
    return this.phase === 'cue' && this.spec.cueLead > 0 && this.cueTick >= 0 ? Math.min(1, (this.lastTick - this.cueTick) / this.spec.cueLead) : -1;
  }
  private go(p: PartnerPhase, now: number) {
    this.phase = p;
    this.phaseStart = now;
  }

  /** The planned cue is over: cover (or done after the last; both re-guard). */
  private advance(now: number) {
    this.index++;
    this.go(this.index >= this.plan.length ? 'done' : 'cover', now);
  }

  /** The current attempt is over (the controller judged it): cover, then wait for the next. */
  finishAttempt(now: number) {
    if (this.phase === 'open') {
      this.openTick = -1;
      this.advance(now);
    }
  }

  /** Find the opening: an early kick consumed this attempt before it opened. */
  skipOpening(now: number) {
    if (this.drill !== 'find-opening' || this.phase !== 'wait') return;
    this.index++;
    this.go(this.index >= this.plan.length ? 'done' : 'wait', now);
  }

  /**
   * Write this tick's partner intent. Called before world.step, so it sees
   * the state of the previous tick; `now` is the tick about to be simulated.
   */
  intent(world: CombatWorld, it: FighterIntent) {
    const now = world.tick + 1;
    this.lastTick = now;
    const [p, me] = world.fighters;
    this.snapState = me.state;
    this.snapPhase = me.attackPhase;
    this.snapPlayerGuard = p.state === 'guard';
    this.cueStarted = this.openStarted = this.openExpired = false;
    const dx = p.x - me.x;
    const dz = p.z - me.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    const spec = this.spec;
    const cur = this.current;
    it.moveX = it.moveZ = 0;
    it.guard = false;
    it.attack = null;
    it.dash = false;
    it.switchStance = false;
    it.height = 'body';

    if (this.phase === 'done' || !cur) {
      // The schedule is over: stay covered (the last attempt is judged against the guard too).
      this.phase = 'done';
      it.guard = true;
    } else if (this.phase === 'wait') {
      it.guard = true;
      if (this.drill === 'find-opening') {
        if (spec.moving) this.circle(it, ux, uz, d);
        else this.holdRange(it, ux, uz, d, OPEN_RANGE);
        if (now - this.phaseStart >= cur.wait && me.actionable) {
          this.go('open', now);
          this.openTick = now;
          this.openStarted = true;
          it.guard = false;
        }
      } else {
        this.holdRange(it, ux, uz, d, STANDOFF);
        if (now - this.phaseStart >= cur.wait && d <= REACH && me.actionable) {
          this.go('cue', now);
          this.cueTick = now;
          this.coverTick = this.attackTick = this.recoveredTick = -1;
          this.aborted = this.sawAttack = false;
          this.cueStarted = true;
          it.guard = false;
          it.moveX = it.moveZ = 0;
        }
      }
    }

    if (this.phase === 'cue') {
      // The tell: identical for an attack and a feint until the cue lead ends.
      const t = now - this.cueTick;
      if (t < Math.min(HALF_STEP_TICKS, spec.cueLead)) {
        it.moveX = ux * HALF_STEP_SPEED;
        it.moveZ = uz * HALF_STEP_SPEED;
      }
      if (t >= spec.cueLead) {
        if (cur!.kind === 'attack') {
          it.attack = cur!.technique;
          it.height = cur!.zone as TargetHeight;
          this.go('attack', now);
        } else this.go('feint', now);
      }
    } else if (this.phase === 'attack') {
      if (this.snapState === 'attack') {
        if (!this.sawAttack) this.attackTick = now - 1;
        this.sawAttack = true;
      } else if (this.sawAttack) {
        // Keyed off the partner's own state, not wall ticks: recoveredTick is its
        // first free tick (seen in the snapshot), and it re-guards `cover` ticks
        // later. Cover 0 (Fight Pace) means the first tick it can react to being
        // free, which is the tick after (the guard is a per-tick intent).
        if (this.recoveredTick < 0) this.recoveredTick = now - 1;
        const coverAt = this.recoveredTick + Math.max(1, this.drill === 'counter-recovery' ? spec.cover : 0);
        if (now >= coverAt) {
          this.coverTick = now;
          this.advance(now);
          it.guard = true;
        }
      } else if (now - this.phaseStart > ATTACK_GIVE_UP) {
        // The attack never started (the partner was hit or stunned): the attempt is over.
        this.aborted = true;
        this.advance(now);
      }
    } else if (this.phase === 'feint') {
      if (now - this.phaseStart >= FEINT_HOLD) {
        this.advance(now);
        it.guard = true;
      }
    } else if (this.phase === 'open') {
      if (spec.moving) this.circle(it, ux, uz, d);
      if (now - this.openTick >= spec.window) {
        this.openExpired = true;
        this.openTick = -1;
        this.advance(now);
        it.guard = true;
      }
    }

    if (this.phase === 'cover') {
      // Guard back up, then wait for the next planned cue.
      it.guard = true;
      this.go('wait', now);
    }
    // Stay well inside the mat.
    if (Math.abs(me.x) > 2.8) it.moveX -= Math.sign(me.x);
    if (Math.abs(me.z) > 2.8) it.moveZ -= Math.sign(me.z);
  }

  /** Step in or out (guarded) toward distance `want`, with a small dead zone. */
  private holdRange(it: FighterIntent, ux: number, uz: number, d: number, want: number) {
    if (Math.abs(d - want) <= 0.05) return;
    const k = d > want ? 0.6 : -0.6;
    it.moveX = ux * k;
    it.moveZ = uz * k;
  }

  /** The existing moving behaviour (circle and keep 1.6 m), with this script's own seeded rng. */
  private circle(it: FighterIntent, ux: number, uz: number, d: number) {
    if (--this.moveTimer <= 0) {
      this.moveTimer = 40 + Math.floor(this.moveRng() * 50);
      this.moveDir = this.moveRng() < 0.5 ? -1 : 1;
    }
    const want = 1.6;
    it.moveX = uz * this.moveDir * 0.8 + ux * (d - want) * 0.6;
    it.moveZ = -ux * this.moveDir * 0.8 + uz * (d - want) * 0.6;
  }
}
