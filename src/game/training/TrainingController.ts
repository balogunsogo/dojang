import type { CombatWorld } from '../combat/CombatWorld';
import { TICK_HZ } from '../config';
import { type AttackKind, emptyIntent, type FighterIntent } from '../input/actions';
import { createRng } from '../math';
import type { TrainingResult } from '../progress/progress';
import { type Activity } from './activities';
import { type DrillId, PartnerScript, type Tier, TIER_NAME } from './partner';

/** What happened, for the coach (observation only; outcomes are decided elsewhere). */
export type FeedbackCode =
  | 'whiff'
  | 'blocked'
  | 'invalid'
  | 'too-close'
  | 'wrong-target'
  | 'hit'
  | 'step'
  | 'rep'
  | 'broken'
  | 'slow'
  | 'complete'
  | 'timeup'
  // Advanced training outcomes (one per attempt).
  | 'read'
  | 'held'
  | 'late'
  | 'feint'
  | 'early'
  | 'sharp'
  | 'clean'
  | 'missed'
  | 'counter'
  | 'jumped'
  | 'cover'
  | 'undefended'
  | 'wrong-response';

/**
 * Advanced training: the named outcome of one attempt (the keys of
 * TrainingResult.outcomes). Read and defend: read, held, late, feint,
 * wrongresp (the player struck, so the partner's attack never came).
 * Find the opening: sharp, clean, early, wrong, nopoint, missed.
 * Counter the recovery: counter, late, jumped, undefended, nopoint (and held).
 */
export type Outcome = 'read' | 'held' | 'late' | 'feint' | 'wrongresp' | 'sharp' | 'clean' | 'early' | 'wrong' | 'nopoint' | 'missed' | 'counter' | 'jumped' | 'undefended';
const GOOD: Record<Outcome, boolean> = {
  read: true,
  sharp: true,
  clean: true,
  counter: true,
  held: false,
  late: false,
  feint: false,
  wrongresp: false,
  early: false,
  wrong: false,
  nopoint: false,
  missed: false,
  jumped: false,
  undefended: false,
};
const PROGRESS_WORD: Record<DrillId, string> = { 'react-defend': 'Read', 'find-opening': 'Opening', 'counter-recovery': 'Counter' };
const MS_PER_TICK = 1000 / TICK_HZ;

const median = (xs: number[]): number | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface TrainingFeedback {
  text: string;
  sub?: string;
  good: boolean;
  code?: FeedbackCode;
}

export interface TrainingHud {
  title: string;
  kind: Activity['kind'];
  /** e.g. "4 / 10" or "Rep 1 / 3". */
  progress: string;
  secondsLeft: number | null;
  attempts: number;
  hits: number;
  accuracy: number;
  combo: number;
  /** Current lit target zone, or null when any zone counts. */
  target: 'body' | 'head' | null;
  /** Drill: the next required step. */
  nextStep: string | null;
  done: boolean;
  failed: boolean;
}

const KICK_NAME: Record<AttackKind, string> = {
  punch: 'Punch',
  front: 'Front kick',
  round: 'Roundhouse',
  side: 'Side kick',
  back: 'Back kick',
  leadFront: 'Lead front kick',
  leadRound: 'Lead roundhouse',
  leadSide: 'Lead side kick',
  axe: 'Axe kick',
  leadAxe: 'Lead axe kick',
  hook: 'Hook kick',
  push: 'Push kick',
  twist: 'Twisting kick',
  spinHook: 'Spinning hook kick',
  tornado: 'Tornado kick',
  jumpBack: 'Jumping back kick',
  questionMark: 'Question-mark kick',
  switchRound: 'Switch roundhouse',
  skipCut: 'Skipping cut kick',
  doubleRound: 'Double roundhouse',
};

/**
 * Runs one training activity on top of the shared combat simulation. It
 * reads the same combat events a match produces (attack, hit with validity,
 * whiff, block), so targets are hit with the real contact mechanics.
 * Fighter 1 is the training partner holding the target; this controller
 * supplies its intents. Pure TypeScript: no rendering.
 */
export class TrainingController {
  readonly activity: Activity;
  private ticks = 0;
  attempts = 0;
  hits = 0;
  combo = 0;
  bestCombo = 0;
  done = false;
  failed = false;
  doneAt: number | null = null;
  readonly landed: Partial<Record<AttackKind, number>> = {};
  /** Lit target zone (alternating challenge switches it after each hit). */
  target: 'body' | 'head' | null;
  private step = 0;
  private stepTick = 0;
  reps = 0;
  readonly feedback: TrainingFeedback[] = [];
  private rng = createRng(7);
  private partnerTimer = 60;
  private partnerDir = 1;
  private readonly intent: FighterIntent = emptyIntent();

  // Advanced training (kind 'advanced' only; null otherwise).
  readonly script: PartnerScript | null = null;
  readonly tier: Tier | null = null;
  /** Count of each named outcome so far. */
  readonly outcomes: Partial<Record<Outcome, number>> = {};
  /** Attempts resolved, good outcomes, and the opening score sum (Σp). */
  resolved = 0;
  passes = 0;
  private pSum = 0;
  /** Reaction times (blocks) or counter gaps, in ticks. */
  private readonly samples: number[] = [];
  /** The attempt in progress (attacking drills): opened at the cue, closed by its outcome. */
  private open = false;
  private guardAtCue = false;
  private raiseTick = -1;
  private cueTick = -1;
  private partnerAttacked = false;
  private defended = false;
  private freeTick = -1;
  /** Read and defend: the last cue was a feint, and the guard was down when it began. */
  private feintBait = false;
  private bitFeint = false;
  /** Find the opening: the tick this attempt began, and the player's latest attack start. */
  private attemptStart = 0;
  private playerAttackTick = -1;

  constructor(activity: Activity, opts: { tier?: Tier; seed?: number } = {}) {
    this.activity = activity;
    this.target = activity.target === 'head' ? 'head' : activity.target === 'body' || activity.target === 'alternate' ? 'body' : null;
    if (activity.kind === 'advanced') {
      this.tier = opts.tier ?? 1;
      this.script = new PartnerScript(activity.id as DrillId, this.tier, opts.seed ?? 7);
      this.target = null;
    }
  }

  get elapsed() {
    return this.ticks / TICK_HZ;
  }
  get accuracy() {
    return this.attempts ? this.hits / this.attempts : 0;
  }
  get finished() {
    return this.done || this.failed;
  }

  /**
   * The zone the existing target ring marks (no allocation; read every
   * frame). Core activities: as before. Find the opening: the opening's zone
   * while open (and ahead of it below Fight Pace). Other advanced drills: none
   * (their cue ring is 15.3).
   */
  get ringTarget(): 'body' | 'head' | null {
    const s = this.script;
    if (!s) return this.target ?? (this.activity.target === 'any' ? 'body' : null);
    if (s.drill !== 'find-opening' || s.phase === 'done') return null;
    return s.phase === 'open' || !s.spec.moving ? s.zone : null;
  }

  /**
   * The Steady coral cue ring's scale (× the body ring), or -1 for none: it
   * closes 1.9 → 1.0 over the cue lead, holds through the attack's startup and
   * ends at contact. Steady only, attack drills only (handoff §5).
   */
  get tellRing(): number {
    const s = this.script;
    if (!s || s.tier !== 1 || s.drill === 'find-opening' || this.finished) return -1;
    if (s.phase === 'cue') return 1.9 - 0.9 * Math.max(0, s.cueProgress);
    return s.phase === 'attack' && (s.attackTick < 0 || s.snapPhase === 'startup') ? 1 : -1;
  }

  /** Process this tick's combat events (call after world.step, before events are cleared). */
  update(world: CombatWorld) {
    if (this.finished) return;
    this.ticks++;
    if (this.script) return this.updateAdvanced(world, this.script);
    const a = this.activity;
    for (const e of world.events) {
      if (e.type === 'attack' && e.fighter === 0) this.attempts++;
      else if (e.type === 'whiff' && e.fighter === 0) this.miss('Miss', 'Step in: you were out of range', 'whiff');
      else if (e.type === 'block' && e.defender === 0) this.drillStep('block', world.tick);
      else if (e.type === 'block' && e.attacker === 0) this.miss('Blocked', 'Your partner guarded', 'blocked');
      else if (e.type === 'hit' && e.attacker === 0) {
        const kind = e.move.id;
        if (!e.valid) {
          this.miss('No point', e.reason === 'Insufficient impact' ? 'Too close — no impact. Give the kick room to extend' : e.reason, e.reason === 'Insufficient impact' ? 'too-close' : 'invalid');
          continue;
        }
        if (this.target && e.zone !== this.target) {
          this.miss('Wrong target', `Aim for the ${this.target}`, 'wrong-target');
          continue;
        }
        this.landed[kind] = (this.landed[kind] ?? 0) + 1;
        this.hits++;
        this.combo++;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        if (a.kind === 'drill') this.drillStep(kind, world.tick);
        else this.good(`${KICK_NAME[kind]} ✓`, `${e.zone}${this.combo > 2 ? ` · combo ${this.combo}` : ''}`, 'hit');
        if (a.target === 'alternate') this.target = this.target === 'body' ? 'head' : 'body';
      }
    }
    // Drill timing window.
    if (a.kind === 'drill' && this.step > 0 && a.window && world.tick - this.stepTick > a.window * TICK_HZ) {
      this.step = 0;
      this.miss('Too slow', `Follow up within ${a.window} s`, 'slow');
    }
    // Objectives.
    if (a.kind === 'challenge' && this.hits >= a.goal) this.complete();
    if (a.kind === 'drill' && this.reps >= a.goal) this.complete();
    if (a.seconds !== null && !this.done && this.elapsed >= a.seconds) {
      this.failed = true;
      this.feedback.push({ text: "Time's up", sub: `${this.hits} / ${a.goal}`, good: false, code: 'timeup' });
    }
  }

  private drillStep(kind: AttackKind | 'block', tick: number) {
    const steps = this.activity.steps;
    if (!steps) return;
    const want = steps[this.step];
    if (want.accept.includes(kind)) {
      this.step++;
      this.stepTick = tick;
      if (this.step >= steps.length) {
        this.step = 0;
        this.reps++;
        this.good(`Repetition ${this.reps} / ${this.activity.goal}`, steps.map((s) => s.label).join(' → '), 'rep');
      } else this.good(`${want.label} ✓`, `now: ${steps[this.step].label}`, 'step');
    } else if (kind !== 'block') {
      // A technique that isn't the next step breaks the combination; it may start a new one.
      this.step = steps[0].accept.includes(kind) ? 1 : 0;
      this.stepTick = tick;
      this.miss('Combination broken', `Expected ${want.label}`, 'broken');
    }
  }

  private good(text: string, sub?: string, code?: FeedbackCode) {
    this.feedback.push({ text, sub, good: true, code });
  }
  private miss(text: string, sub?: string, code?: FeedbackCode) {
    this.combo = 0;
    this.feedback.push({ text, sub, good: false, code });
  }
  private complete() {
    this.done = true;
    this.doneAt = this.elapsed;
    this.feedback.push({ text: 'Complete!', sub: this.activity.title, good: true, code: 'complete' });
  }

  // ---- Advanced training -------------------------------------------------

  private updateAdvanced(world: CombatWorld, s: PartnerScript) {
    const now = world.tick;
    const player = world.fighters[0];
    if (s.drill === 'find-opening') this.judgeOpening(world, s, now);
    else {
      if (s.cueStarted) this.beginCue(s, now);
      for (const e of world.events) {
        if (e.type === 'attack' && e.fighter === 0) {
          this.attempts++;
          if (this.open && !this.defended && !this.partnerAttacked && s.drill === 'counter-recovery') this.resolve('jumped', now);
        } else if (e.type === 'attack' && e.fighter === 1) this.partnerAttacked = true;
        else if (e.type === 'hit' && e.attacker === 1) {
          if (this.open && !this.defended) this.resolve(s.drill === 'react-defend' ? 'late' : 'undefended', now);
        } else if ((e.type === 'block' && e.defender === 0) || (e.type === 'whiff' && e.fighter === 1)) {
          if (this.open && !this.defended) this.defend(s, now, e.type === 'block');
        } else if (e.type === 'block' && e.attacker === 0) {
          // The cover blocked the counter.
          if (this.open && this.defended) this.resolve('late', now);
        } else if (e.type === 'hit' && e.attacker === 0) {
          if (e.valid) this.land(e.move.id);
          if (this.open && this.defended && s.drill === 'counter-recovery') {
            if (!e.valid) this.noPoint(e.reason, now);
            else {
              this.samples.push(now - (this.freeTick >= 0 ? this.freeTick : now));
              this.resolve('counter', now);
            }
          }
        }
      }
      if (this.open) {
        // Reaction: the first guard raise after the cue (only when it was down at the cue).
        if (!this.guardAtCue && this.raiseTick < 0 && player.state === 'guard') this.raiseTick = now;
        if (this.defended && this.freeTick < 0 && player.actionable) this.freeTick = now;
        // Counter: the partner covered with no counter in flight.
        if (this.defended && s.coverTick >= 0 && now >= s.coverTick && player.state !== 'attack') this.resolve('late', now);
        // The partner's attack never came, or was stopped before contact
        // (the player struck into the tell): the attack is over undefended.
        else if (!this.defended && (s.aborted || s.coverTick >= 0)) this.resolve(s.drill === 'react-defend' ? 'wrongresp' : 'jumped', now);
      }
    }
    if (this.resolved >= s.spec.attempts) {
      this.done = this.passes >= s.spec.pass;
      this.failed = !this.done;
      this.doneAt = this.elapsed;
    }
  }

  /** A cue began (attack or feint). Feints are extra cues, not attempts. */
  private beginCue(s: PartnerScript, now: number) {
    const cur = s.current;
    if (this.open) this.resolve('late', now); // safety: never two attempts at once
    if (cur?.kind === 'feint') {
      this.feintBait = !s.snapPlayerGuard;
      return;
    }
    this.open = true;
    this.cueTick = now;
    this.guardAtCue = s.snapPlayerGuard;
    // Bit the feint: the guard was down at the feint's cue and is still up at this one.
    this.bitFeint = this.guardAtCue && this.feintBait;
    this.feintBait = false;
    this.raiseTick = -1;
    this.partnerAttacked = this.defended = false;
    this.freeTick = -1;
  }

  /** The partner's attack was blocked or whiffed. */
  private defend(s: PartnerScript, now: number, block: boolean) {
    if (this.guardAtCue) {
      // No guard camping: a guard that was already up scores “Guard held”.
      this.resolve(s.drill === 'react-defend' && this.bitFeint ? 'feint' : 'held', now);
      return;
    }
    if (s.drill === 'react-defend') {
      if (block && this.raiseTick >= 0) this.samples.push(this.raiseTick - this.cueTick);
      this.resolve('read', now);
      return;
    }
    this.defended = true;
  }

  private judgeOpening(world: CombatWorld, s: PartnerScript, now: number) {
    const cur = s.current;
    for (const e of world.events) {
      if (e.type === 'attack' && e.fighter === 0) {
        this.attempts++;
        this.playerAttackTick = now;
      } else if (s.phase === 'open' && s.openTick >= 0 && e.type === 'hit' && e.attacker === 0 && cur) {
        const d = now - s.openTick;
        if (!e.valid) this.noPoint(e.reason, now);
        else if (e.zone !== cur.zone) this.resolve('wrong', now, `Aim for the ${cur.zone}`);
        else {
          this.land(e.move.id);
          const W = s.spec.window;
          this.pSum += 0.6 + 0.4 * (1 - Math.min(d, W) / W);
          this.resolve(d <= W / 2 ? 'sharp' : 'clean', now);
        }
        s.finishAttempt(now);
      } else if (s.phase === 'wait' && this.playerAttackTick >= this.attemptStart && ((e.type === 'block' && e.attacker === 0) || (e.type === 'hit' && e.attacker === 0))) {
        // A kick thrown before the opening met the real guard.
        if (e.type === 'hit' && e.valid) this.land(e.move.id);
        this.resolve('early', now);
        s.skipOpening(now);
      }
    }
    if (s.openExpired) this.resolve('missed', now);
  }

  private land(kind: AttackKind) {
    this.landed[kind] = (this.landed[kind] ?? 0) + 1;
  }

  private noPoint(reason: string | undefined, now: number) {
    this.resolve('nopoint', now, reason === 'Insufficient impact' ? 'Too close — no impact. Give the kick room to extend' : reason);
  }

  private static readonly COPY: Record<DrillId, Partial<Record<Outcome, [string, string, FeedbackCode]>>> = {
    'react-defend': {
      read: ['Read', 'Guard up after the tell', 'read'],
      late: ['Late', 'Raise it as the tell starts', 'late'],
      held: ['Guard held', 'Let it drop between attacks', 'held'],
      feint: ['Bit the feint', 'Reset after a fake', 'feint'],
      wrongresp: ['Wrong response', 'Block or step out — don’t strike', 'wrong-response'],
    },
    'find-opening': {
      sharp: ['Sharp', 'First half of the window', 'sharp'],
      clean: ['Clean', 'Landed in time', 'clean'],
      early: ['Early', 'The guard was still up', 'early'],
      wrong: ['Wrong target', 'Aim for the body', 'wrong-target'],
      nopoint: ['No point', '', 'invalid'],
      missed: ['Missed', 'The guard came back', 'missed'],
    },
    'counter-recovery': {
      counter: ['Counter', 'Before they covered', 'counter'],
      late: ['Late', 'They covered in time', 'cover'],
      jumped: ['Jumped in', 'Let them attack first', 'jumped'],
      undefended: ['Not defended', 'Block or step out first', 'undefended'],
      nopoint: ['No point', '', 'invalid'],
      held: ['Guard held', 'Let it drop between attacks', 'held'],
    },
  };

  /** Resolve the current attempt to exactly one named outcome. */
  private resolve(o: Outcome, now: number, sub?: string) {
    const s = this.script!;
    if (this.resolved >= s.spec.attempts) return;
    this.open = false;
    this.defended = false;
    this.attemptStart = now + 1;
    this.resolved++;
    this.outcomes[o] = (this.outcomes[o] ?? 0) + 1;
    const copy = TrainingController.COPY[s.drill][o];
    const good = GOOD[o];
    const code = o === 'nopoint' && sub?.startsWith('Too close') ? 'too-close' : copy?.[2];
    const fb: TrainingFeedback = { text: copy?.[0] ?? o, sub: sub ?? copy?.[1], good, code };
    if (good) {
      this.passes++;
      this.hits++;
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.feedback.push(fb);
    } else {
      this.combo = 0;
      this.feedback.push(fb);
    }
  }

  /** Advanced score, 0–100 (the discovery formulas). */
  get score(): number {
    const s = this.script;
    if (!s) return 0;
    const n = s.spec.attempts;
    return Math.round((100 * (s.drill === 'find-opening' ? this.pSum : this.passes)) / n);
  }

  /** Median reaction time (Read and defend) or counter gap (Counter the recovery), ms. */
  get medianMs(): number | undefined {
    const s = this.script;
    if (!s || s.drill === 'find-opening') return undefined;
    const m = median(this.samples);
    return m === undefined ? undefined : Math.round(m * MS_PER_TICK);
  }

  /** Training partner behaviour (fighter 1). */
  partnerIntent(world: CombatWorld): FighterIntent {
    const it = this.intent;
    if (this.script && !this.finished) {
      this.script.intent(world, it);
      return it;
    }
    it.moveX = it.moveZ = 0;
    it.attack = null;
    it.guard = false;
    it.dash = false;
    it.switchStance = false;
    it.height = 'body';
    const [p, me] = world.fighters;
    const dx = p.x - me.x;
    const dz = p.z - me.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    const mode = this.finished ? 'still' : this.activity.partner;
    if (mode === 'moving') {
      if (--this.partnerTimer <= 0) {
        this.partnerTimer = 40 + Math.floor(this.rng() * 50);
        this.partnerDir = this.rng() < 0.5 ? -1 : 1;
      }
      const want = 1.6;
      it.moveX = uz * this.partnerDir * 0.8 + ux * (d - want) * 0.6;
      it.moveZ = -ux * this.partnerDir * 0.8 + uz * (d - want) * 0.6;
    } else if (mode === 'attacking') {
      if (d > 1.15) {
        it.moveX = ux * 0.6;
        it.moveZ = uz * 0.6;
      }
      if (--this.partnerTimer <= 0 && d < 1.35 && me.actionable) {
        this.partnerTimer = 120 + Math.floor(this.rng() * 50);
        it.attack = 'front';
      }
    }
    // Stay well inside the mat.
    if (Math.abs(me.x) > 2.8) it.moveX -= Math.sign(me.x);
    if (Math.abs(me.z) > 2.8) it.moveZ -= Math.sign(me.z);
    return it;
  }

  hud(): TrainingHud {
    const a = this.activity;
    const steps = a.steps;
    const s = this.script;
    if (s) {
      return {
        title: `${a.title} · ${TIER_NAME[s.tier]}`,
        kind: a.kind,
        progress: `${PROGRESS_WORD[s.drill]} ${this.passes} / ${s.spec.attempts}`,
        secondsLeft: null,
        attempts: this.resolved,
        hits: this.passes,
        accuracy: this.resolved ? this.passes / this.resolved : 0,
        combo: this.combo,
        target: this.ringTarget,
        nextStep: null,
        done: this.done,
        failed: this.failed,
      };
    }
    return {
      title: a.title,
      kind: a.kind,
      progress: a.kind === 'challenge' ? `${this.hits} / ${a.goal}` : a.kind === 'drill' ? `Rep ${Math.min(this.reps + 1, a.goal)} / ${a.goal}` : `${this.hits} hits`,
      secondsLeft: a.seconds === null ? null : Math.max(0, Math.ceil(a.seconds - this.elapsed)),
      attempts: this.attempts,
      hits: this.hits,
      accuracy: this.accuracy,
      combo: this.combo,
      target: this.target,
      nextStep: steps ? steps[this.step].label : null,
      done: this.done,
      failed: this.failed,
    };
  }

  result(): TrainingResult {
    const s = this.script;
    if (s) {
      const n = s.spec.attempts;
      const r: TrainingResult = {
        activity: `${this.activity.id}/${s.tier}`,
        completed: this.done,
        attempts: n,
        hits: this.passes,
        accuracy: this.passes / n,
        score: this.score,
        time: this.doneAt,
        bestCombo: this.bestCombo,
        landed: { ...this.landed },
        tier: s.tier,
        outcomes: { ...this.outcomes },
      };
      const m = this.medianMs;
      if (m !== undefined) r.medianMs = m;
      return r;
    }
    return {
      activity: this.activity.id,
      completed: this.done || (this.activity.kind === 'practice' && this.hits > 0),
      attempts: this.attempts,
      hits: this.hits,
      accuracy: this.accuracy,
      score: this.activity.kind === 'drill' ? this.reps : this.hits,
      time: this.doneAt,
      bestCombo: this.bestCombo,
      landed: { ...this.landed },
    };
  }
}
