import * as THREE from 'three';
import type { Loadout } from './cosmetics/catalogue';
import { cornerLocked, type Look, resolveLook } from './cosmetics/look';
import { AIController, type Difficulty } from './ai/AIController';
import { FighterAnimator } from './anim/FighterAnimator';
import { audio } from './audio/AudioEngine';
import { CameraRig } from './camera/CameraRig';
import { type CombatEvent, CombatWorld } from './combat/CombatWorld';
import { DT, MAX_STEPS_PER_FRAME } from './config';
import { type ActionState, emptyIntent, type FighterIntent } from './input/actions';
import type { InputManager } from './input/InputManager';
import { approachAngle, wrapAngle } from './math';
import { type NetMsg, Rollback } from './netplay/Rollback';
import { PerfMonitor } from './perf/PerfMonitor';
import { ReplayRecorder } from './replay/recorder';
import { MatchMetricsCollector } from './profile/metrics';
import { type BeltColor, CHARACTERS, nextFighter, type CharacterDef, type CharacterId, type CharacterInstance, createCharacter, loadFighterAsset } from './render/characterFactory';
import { applyArena, buildArena, toArenaId, type ArenaHandle, type ArenaId } from './render/arenas';
import { Effects } from './render/Effects';
import { DynamicResolution, type QualityProfile } from './render/quality';
import { CompetitiveRules } from './rules/competitive/CompetitiveRules';
import { ArcadeRules, type Ruleset } from './rules/rules';
import type { Belt, TrainingResult } from './progress/progress';
import { activityById, parseTier } from './training/activities';
import { loadTuning } from './training/tuning';
import { Coach, type CoachTip, type InputScheme } from './training/Coach';
import { TrainingController, type TrainingHud } from './training/TrainingController';
import { TrainingRules } from './training/TrainingRules';
import type { HudState, Toast } from '../store/useGameStore';
import type { PerfSnapshot } from './perf/PerfMonitor';

export interface SessionCallbacks {
  onHud(h: HudState): void;
  onToast(t: Omit<Toast, 'id'>, ms?: number): void;
  /** Polite screen-reader words (advanced drills: "Tell", then the outcome). */
  onAnnounce?(text: string): void;
  onPerf(p: PerfSnapshot): void;
  onPauseToggle(): void;
  /** Training HUD snapshot (training mode only). */
  onTrainingHud?(h: TrainingHud): void;
  /** Training activity finished (completed, failed or ended by the player). */
  onTrainingEnd?(r: TrainingResult): void;
  /** Arcade/Competitive match finished; `won` is from the player's side. */
  onMatchEnd?(won: boolean): void;
  /** Replay capture for this match or activity (a new recorder on every start / restart). */
  onRecorder?(r: ReplayRecorder): void;
  /** Training coach: the visible tip (or null) and the active input scheme. */
  onCoach?(tip: CoachTip | null, scheme: InputScheme): void;
}

export interface SessionOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  gl: THREE.WebGLRenderer;
  input: InputManager;
  quality: QualityProfile;
  difficulty: Difficulty;
  aiEnabled: boolean;
  mode: MatchMode;
  /** Competitive round length (s). */
  roundSeconds?: 60 | 90 | 120;
  /** Fighter controlled by the player (the other one is the opponent / partner). */
  playerCharacter?: CharacterId;
  /** Player belt (progression), shown on the dobok. */
  playerBelt?: Belt;
  /** Training activity id (training mode). */
  activity?: string;
  /** Who controls the other fighter (default: the AI). */
  opponent?: 'ai' | 'local' | 'online';
  /** Fighters for both corners (versus modes). Overrides playerCharacter. */
  characters?: [CharacterId, CharacterId];
  belts?: [Belt, Belt];
  /** Couch: second player's controls. */
  input2?: InputManager;
  /** Online: which corner this player controls, and the link to the other peer. */
  me?: 0 | 1;
  net?: NetLink;
  /** Online: this player hosts the room (its state wins on a desync). */
  netHost?: boolean;
  /** Online: true while the match is paused for both players (or counting down to resume). */
  netHold?: () => boolean;
  /** Player names shown on the HUD (couch / online). */
  names?: [string, string];
  /** Cosmetic arena (Phase 13). Never enters the simulation; unknown or missing → the Dojang. */
  arena?: ArenaId;
  /**
   * Phase 17A: each corner's chosen look (null: the fighter's default).
   * Presentation only: it reaches createCharacter and the replay meta,
   * never the CombatWorld, rules, AI or netcode.
   */
  looks?: [Loadout | null, Loadout | null];
  callbacks: SessionCallbacks;
}

/** Message link to the other player (online). */
export interface NetLink {
  send(m: NetMsg): void;
  onMessage: ((m: NetMsg) => void) | null;
}

/** Opponent belt by AI difficulty (presentation; matches the menu labels). */
const AI_BELT: Record<Difficulty, BeltColor> = { easy: 'white', normal: 'red', hard: 'black' };

const _ap = new THREE.Vector3();

export type MatchMode = 'arcade' | 'competitive' | 'training';

interface Prev {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Orchestrates one sparring session: fixed-step simulation, AI, input
 * mapping, animation, camera, effects, audio and HUD publishing. React only
 * mounts it; nothing here runs inside React render.
 */
export class GameSession {
  readonly world: CombatWorld;
  readonly ai: AIController;
  readonly camRig = new CameraRig();
  readonly perf = new PerfMonitor();
  private readonly o: SessionOptions;
  private chars: CharacterInstance[] = [];
  private anims: FighterAnimator[] = [];
  private env: ArenaHandle | null = null;
  private restoreArena: (() => void) | null = null;
  /** The arena this session shows (presentation only). */
  readonly arena: ArenaId;
  private fx: Effects | null = null;
  /** OS reduced motion, read once: the Steady tell ring stays still. */
  private readonly reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  private acc = 0;
  private prev: [Prev, Prev] = [
    { x: 0, z: 0, yaw: 0 },
    { x: 0, z: 0, yaw: 0 },
  ];
  private hudTimer = 0;
  private perfTimer = 0;
  private lastPhase = '';
  private dynRes: DynamicResolution;
  paused = false;
  ready = false;
  /** Visual yaw per fighter, smoothed toward the sim yaw. */
  private visYaw = [0, Math.PI];
  readonly defs: [CharacterDef, CharacterDef];
  /** Training activity controller (training mode only). */
  training: TrainingController | null = null;
  /** Training coach (observes only; never changes outcomes). */
  coach: Coach | null = null;
  private coachPrefs = { enabled: true, showTouch: false, controlScheme: 'compact' as 'compact' | 'classic' };
  private lastScheme: InputScheme | null = null;
  private trainingReported = false;
  private matchReported = false;
  /** Corner this player controls (0 unless playing online as the guest). */
  readonly me: 0 | 1;
  /** Online rollback (null offline). */
  readonly net: Rollback | null = null;
  private seenEvents = new Map<string, number>();
  /** Replay capture (observational: reads the world after each authoritative tick). */
  recorder: ReplayRecorder;
  /** Phase 14 statistics for this device's player (observational; never feeds the simulation). */
  metrics: MatchMetricsCollector = new MatchMetricsCollector(0, false);
  /** The replay viewer has the scene: live fighters and effects hidden, no camera or animation updates. */
  private held = false;
  private overFrame: number | null = null;

  constructor(o: SessionOptions) {
    this.o = o;
    this.me = o.me ?? 0;
    this.arena = toArenaId(o.arena);
    const pc = o.playerCharacter ?? 'jae';
    // Default opponent: the next fighter in roster order (any of the six can be either corner).
    const ids = o.characters ?? [pc, nextFighter(pc)];
    this.defs = [CHARACTERS[ids[0]], CHARACTERS[ids[1]]];
    const rules: Ruleset =
      o.mode === 'competitive'
        ? new CompetitiveRules(o.roundSeconds ? { roundSeconds: o.roundSeconds } : {})
        : o.mode === 'training'
          ? new TrainingRules()
          : ArcadeRules;
    this.world = new CombatWorld(rules, [this.defs[0].stats, this.defs[1].stats]);
    if (o.mode === 'training') {
      this.training = this.newTraining();
      this.coach = new Coach(this.training.activity, 'keyboard', true);
      this.world.skipIntro = true;
      this.resetTraining();
    }
    this.ai = new AIController(o.difficulty, (Date.now() & 0xffff) + 1);
    this.recorder = this.newRecorder();
    if (o.opponent === 'online' && o.net) {
      const net = new Rollback(this.world, this.me, (m) => o.net!.send(m), { host: !!o.netHost });
      this.net = net;
      o.net.onMessage = (m) => net.receive(m);
      // Replay: stage every simulated tick; commit only confirmed ones (see netFrame).
      net.onSim = (f, w) => {
        this.recorder.stage(f, w);
        this.metrics.stage(f, w.events);
      };
    }
    this.dynRes = new DynamicResolution(o.quality, window.devicePixelRatio || 1);
  }

  private newRecorder() {
    this.recorder?.dispose();
    this.metrics = new MatchMetricsCollector(this.me ?? 0, this.o.mode === 'arcade');
    const r = new ReplayRecorder({
      ids: [this.defs[0].id, this.defs[1].id],
      belts: [this.beltOf(0), this.beltOf(1)],
      names: this.o.names ?? [this.defs[0].name, this.defs[1].name],
      me: this.me,
      mode: this.o.mode,
      online: this.o.opponent === 'online',
      couch: this.o.opponent === 'local',
      boundary: this.world.rules.boundary,
      arena: this.arena,
      looks: this.looks,
      // Advanced drills only (core training replays are unchanged).
      ...(this.training?.script ? { activity: this.training.result().activity } : {}),
    });
    this.o.callbacks.onRecorder?.(r);
    return r;
  }

  /** Resolved looks for both corners; red/blue gear is kept in Competitive and against a friend. */
  private get looks(): [Look, Look] {
    const lock = cornerLocked(this.o.mode, this.o.opponent === 'local' || this.o.opponent === 'online');
    const corners = ['chung', 'hong'] as const;
    return [0, 1].map((i) => resolveLook(this.defs[i].id, corners[i], this.o.looks?.[i] ?? null, lock)) as [Look, Look];
  }

  private beltOf(i: 0 | 1): BeltColor {
    return this.o.belts?.[i] ?? (i === 0 ? (this.o.playerBelt ?? 'white') : this.training ? 'black' : AI_BELT[this.o.difficulty]);
  }

  /** The replay viewer takes the scene (true) or gives it back (false). Presentation only. */
  setHeld(on: boolean) {
    this.held = on;
    for (const c of this.chars) c.group.visible = !on;
    if (this.fx) this.fx.group.visible = !on;
  }

  async init() {
    const gltf = await loadFighterAsset();
    this.env = buildArena(this.arena, this.o.quality);
    this.o.scene.add(this.env.group);
    this.restoreArena = applyArena(this.o.scene, this.o.gl, this.env);
    const corners = ['chung', 'hong'] as const;
    const looks = this.looks;
    for (let i = 0; i < 2; i++) {
      const belt: BeltColor = this.beltOf(i as 0 | 1);
      const c = createCharacter(gltf, this.defs[i], corners[i], belt, { look: looks[i] });
      this.o.scene.add(c.group);
      this.chars.push(c);
      this.anims.push(new FighterAnimator(c.group, c.model, c.clips, i + 1));
    }
    this.fx = new Effects(!this.o.quality.shadows, this.world.rules.boundary);
    this.o.scene.add(this.fx.group);
    this.syncPrev();
    this.ready = true;
    audio.player = this.me;
    audio.setAmbient(true);
  }

  private syncPrev() {
    this.world.fighters.forEach((f, i) => {
      this.prev[i] = { x: f.x, z: f.z, yaw: f.yaw };
      this.visYaw[i] = f.yaw;
    });
  }

  rematch() {
    if (this.training) {
      this.training = this.newTraining();
      this.coach = new Coach(this.training.activity, this.inputScheme(), this.coachPrefs.enabled);
      this.publishCoach(true);
      this.trainingReported = false;
      this.resetTraining();
    } else this.world.resetMatch();
    this.recorder = this.newRecorder();
    this.matchReported = false;
    this.syncPrev();
    this.lastPhase = '';
  }

  /** Training: partner stands in kicking range in front of the player. */
  /**
   * A controller for the selected activity. Advanced drills are selected by
   * their per-tier key ('react-defend/2'); each run (and retry) draws a new
   * partner schedule. Dev / UAT builds pick up timing overrides here.
   */
  private newTraining() {
    const key = this.o.activity ?? 'practice';
    const a = activityById(key);
    if (a.kind !== 'advanced') return new TrainingController(a);
    loadTuning();
    return new TrainingController(a, { tier: parseTier(key) ?? 1, seed: (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0 });
  }

  private resetTraining() {
    this.world.resetMatch();
    const [p, partner] = this.world.fighters;
    p.z = -0.8;
    partner.z = 0.8;
    this.world.events.length = 0;
  }

  /** End the current training activity now (practice has no end condition). */
  finishTraining() {
    if (!this.training || this.trainingReported) return;
    this.trainingReported = true;
    this.recorder.complete(null);
    this.coach?.stop();
    this.publishCoach();
    this.o.callbacks.onTrainingEnd?.(this.training.result());
  }

  /** Which controls the player is using: gamepad or keyboard once used, otherwise the touch layout if shown. */
  inputScheme(): InputScheme {
    const inp = this.o.input;
    if (inp.lastDevice === 'gamepad') return 'gamepad';
    if (inp.lastDevice === 'keyboard' && inp.keyboardUsed) return 'keyboard';
    return this.coachPrefs.showTouch ? this.coachPrefs.controlScheme : 'keyboard';
  }

  /** Training tips preferences and the touch layout (for input-aware wording). */
  setCoachPrefs(p: { enabled: boolean; showTouch: boolean; controlScheme: 'compact' | 'classic' }) {
    this.coachPrefs = p;
    if (this.coach) {
      this.coach.enabled = p.enabled;
      if (!p.enabled && this.coach.current && !this.coach.current.manual) this.coach.dismiss();
    }
    this.publishCoach(true);
  }

  /** Manual help: always available, even with automatic tips off. */
  coachHint() {
    if (!this.coach || !this.training || this.training.finished) return;
    this.coach.scheme = this.inputScheme();
    this.coach.hint(this.training);
    this.publishCoach();
  }

  coachDismiss() {
    this.coach?.dismiss();
    this.publishCoach();
  }

  private publishCoach(force = false) {
    const c = this.coach;
    if (!c) return;
    const scheme = this.inputScheme();
    if (force || c.changed || scheme !== this.lastScheme) {
      c.changed = false;
      this.lastScheme = scheme;
      this.o.callbacks.onCoach?.(c.current, scheme);
    }
  }

  private shakeScale = 1;
  private lastSteps = [0, 0];
  private prevState: string[] = ['', ''];
  private lastWasKick = [false, false];
  private staminaWarned = false;

  /** Comfort and camera preferences (applied live from settings). */
  setPrefs(p: { cameraAssist: boolean; reduceShake: boolean; reduceFlash: boolean }) {
    this.camRig.assist = p.cameraAssist;
    this.shakeScale = p.reduceShake ? 0.15 : 1;
    if (this.fx) this.fx.reduced = p.reduceFlash;
  }

  private shake(amount: number) {
    this.camRig.addShake(amount * this.shakeScale);
  }

  /** Competitive rules instance (null in Arcade). */
  get competitive(): CompetitiveRules | null {
    return this.world.rules instanceof CompetitiveRules ? this.world.rules : null;
  }

  private readonly pIntent: FighterIntent = emptyIntent();
  private readonly p2Intent: FighterIntent = emptyIntent();

  /** Map device actions (camera-relative) to a world-space fighter intent (reused object: no per-tick allocation). */
  private playerIntent(a: ActionState, intent = this.pIntent): FighterIntent {
    const yaw = this.camRig.viewYaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // Camera right = (-fz, fx).
    intent.moveX = -fz * a.moveX + fx * a.moveY;
    intent.moveZ = fx * a.moveX + fz * a.moveY;
    intent.guard = a.guard;
    intent.attack = a.attack;
    intent.height = a.attackHeight ?? (a.high ? 'head' : 'body');
    intent.dash = a.dash;
    intent.switchStance = a.switchStance;
    return intent;
  }

  frame(dtRaw: number) {
    if (!this.ready) return;
    const dt = Math.min(dtRaw, 0.1);
    const t0 = performance.now();
    const actions = this.o.input.poll();
    if (actions.pause) {
      this.o.input.consumeEdges();
      this.o.callbacks.onPauseToggle();
    }
    if (actions.toggleLock) this.camRig.lockOn = !this.camRig.lockOn;
    if (actions.hint) this.coachHint();
    this.camRig.input(actions.camYaw, actions.camPitch, actions.camZoom);

    const w = this.world;
    let p = w.fighters[this.me];
    let o = w.fighters[1 - this.me];
    const a2 = this.o.input2?.poll();
    if (a2?.pause) this.o.callbacks.onPauseToggle();
    if (this.net) this.netFrame(dt, actions);
    // While the replay viewer holds the scene, the (finished) match stands still offline.
    else if (!this.paused && !this.held) {
      this.acc += dt;
      let steps = 0;
      let first = true;
      while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME) {
        this.syncPrevPositions();
        const pi = this.playerIntent(actions);
        if (!first) {
          pi.attack = null;
          pi.dash = false;
          pi.switchStance = false;
        }
        let ai: FighterIntent;
        if (a2) {
          ai = this.playerIntent(a2, this.p2Intent);
          if (!first) ai.attack = null;
          if (!first) ai.dash = ai.switchStance = false;
        } else ai = this.training ? this.training.partnerIntent(w) : this.o.aiEnabled ? this.ai.think(w, o, p) : emptyIntent();
        w.step([pi, ai]);
        this.recorder.tick(w, w.events);
        this.metrics.observe(w.events, w.tick);
        this.trainingTick();
        if (first) this.o.input.consumeEdges();
        if (first) this.o.input2?.consumeEdges();
        first = false;
        this.acc -= DT;
        steps++;
        this.handleEvents();
      }
      if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
    } else {
      this.o.input.consumeEdges();
      this.o.input2?.consumeEdges();
    }
    // A rollback replaces the fighter objects: read them again.
    p = w.fighters[this.me];
    o = w.fighters[1 - this.me];
    const t1 = performance.now();
    if (this.held) {
      // The replay viewer drives the camera and its own fighters meanwhile.
      this.perf.frame(dtRaw, t1 - t0, 0);
      return;
    }

    // Render interpolation.
    const frozen = this.paused;
    // Hit stop only freezes a live fight. A round can end on the same tick as
    // the hit (a KO), and the world then keeps its hit-stop counter until the
    // next round; it must not freeze the fall and the result sequence.
    const stopped = (w.hitstop > 0 && (w.phase === 'fight' || w.phase === 'break')) || frozen;
    const alpha = stopped ? 1 : this.acc / DT;
    const animAlpha = stopped ? 0 : this.acc / DT;
    w.fighters.forEach((f, i) => {
      const pr = this.prev[i];
      const x = pr.x + (f.x - pr.x) * alpha;
      const z = pr.z + (f.z - pr.z) * alpha;
      const yaw = pr.yaw + wrapAngle(f.yaw - pr.yaw) * alpha;
      this.visYaw[i] = approachAngle(this.visYaw[i], yaw, 14 * dt);
      this.anims[i].update(f, animAlpha, x, z, this.visYaw[i], stopped ? 0 : dt);
    });
    const t2 = performance.now();
    this.audioCues();

    const el = this.o.gl.domElement;
    this.camRig.update(this.o.camera, dt, p.x, p.z, o.x, o.z, el.clientWidth, el.clientHeight);
    // Stereo placement and distance for each fighter, from the camera.
    {
      const cam = this.o.camera;
      _ap.set(p.x, 1.0, p.z).project(cam);
      const pan0 = _ap.x;
      const d0 = cam.position.distanceTo(_ap.set(p.x, 1.0, p.z));
      _ap.set(o.x, 1.0, o.z).project(cam);
      const pan1 = _ap.x;
      const d1 = cam.position.distanceTo(_ap.set(o.x, 1.0, o.z));
      audio.setPositions(pan0, d0, pan1, d1);
    }
    if (this.training && this.fx) {
      const t = this.training;
      if (!t.script) this.fx.setTarget(t.finished ? null : t.ringTarget, o.x, o.z, o.yaw);
      else {
        // Phase 15: the Steady tell ring (static 1.35 under reduced motion or Reduce flashes), else the opening marker.
        const k = t.tellRing;
        if (k >= 0) this.fx.setTarget('body', o.x, o.z, o.yaw, 'tell', this.fx.reduced || this.reducedMotion ? 1.35 : k);
        else this.fx.setTarget(t.finished ? null : t.ringTarget, o.x, o.z, o.yaw, 'opening');
      }
    }
    this.fx?.update(dt, this.o.camera, w.fighters);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 12;
      this.publishHud(actions);
    }
    this.perf.frame(dtRaw, t1 - t0, t2 - t1);
    this.perfTimer -= dt;
    if (this.perfTimer <= 0) {
      this.perfTimer = 0.5;
      this.o.callbacks.onPerf(this.perf.sample(this.o.gl, this.o.quality.tier));
      const newDpr = this.dynRes.update(0.5, this.perf.avgMs, window.devicePixelRatio || 1);
      if (newDpr !== null) this.o.gl.setPixelRatio(newDpr);
    }
  }

  /**
   * Online: step through the rollback controller. No pause; a press is kept
   * until a tick actually uses it. Events from re-simulated ticks play once.
   */
  private netFrame(dt: number, actions: ActionState) {
    const net = this.net!;
    // Paused for both players: no ticks, but inputs keep flowing (no false disconnects).
    if (this.o.netHold?.()) {
      this.acc = 0;
      this.o.input.consumeEdges();
    } else this.acc += dt;
    let steps = 0;
    while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME) {
      this.syncPrevPositions();
      const pi = this.playerIntent(actions);
      if (net.tick(pi)) {
        this.o.input.consumeEdges();
        actions.attack = null;
        actions.dash = actions.switchStance = false;
      }
      this.acc -= DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
    // Replay: commit ticks once every input up to them is known and no correction is pending.
    if (!net.pending) {
      this.recorder.commitThrough(Math.min(net.remoteHead, net.frame - 1));
      this.metrics.commitThrough(Math.min(net.remoteHead, net.frame - 1));
    }
    net.flush();
    for (const { f, e } of net.events) {
      const who = 'fighter' in e ? e.fighter : 'attacker' in e ? e.attacker : '';
      const key = `${f}|${e.type}|${who}`;
      if (this.seenEvents.has(key) || e.type === 'match-end') continue;
      this.seenEvents.set(key, f);
      this.onEvent(e);
    }
    net.events.length = 0;
    if (this.seenEvents.size > 400) for (const [k, f] of this.seenEvents) if (f < net.frame - 240) this.seenEvents.delete(k);
    this.handleEvents();
    // The result counts only once every input up to the end of the match is confirmed.
    const w = this.world;
    if (w.phase !== 'match-over') this.overFrame = null;
    else if (this.overFrame === null) this.overFrame = net.frame;
    if (this.overFrame !== null && net.remoteHead >= this.overFrame && !net.pending && !this.matchReported) {
      this.matchReported = true;
      this.recorder.complete(w.matchWinner);
      audio.matchEnd(w.matchWinner === this.me);
      this.o.callbacks.onMatchEnd?.(w.matchWinner === this.me);
    }
  }

  /** Name for calls and tables: the players' own names in couch and online play, else the fighter's. */
  shortName(i: 0 | 1): string {
    return this.o.names?.[i] ?? this.defs[i].short;
  }

  /** Online: ms since the other player was last heard from. */
  get netSilentMs() {
    return this.net ? performance.now() - this.net.lastHeard : 0;
  }

  /** Feed this tick's events to the training controller and surface its feedback. */
  private trainingTick() {
    const t = this.training;
    if (!t) return;
    t.update(this.world);
    const sc = t.script;
    // Phase 15: the tell (or an opening) sounds a tock and the partner's footstep; a feint sounds the same.
    if (sc && (sc.cueStarted || sc.openStarted)) {
      audio.tell(1);
      this.o.callbacks.onAnnounce?.('Tell');
    }
    if (this.coach) {
      this.coach.scheme = this.inputScheme();
      this.coach.tick(t, t.feedback, this.world);
      this.publishCoach();
    }
    for (const f of t.feedback) {
      if (f.code) this.recorder.training(f.code);
      // Restrained training audio: a tock for hits and steps, a soft tick for misses.
      if (f.code === 'hit') {
        audio.trainHit(0);
        const a = t.activity;
        if (a.kind === 'challenge' && t.hits === Math.ceil(a.goal / 2) && t.hits < a.goal) audio.milestone();
      } else if (f.code === 'step') audio.trainHit(1);
      else if (f.code === 'rep') audio.comboDone();
      else if (!f.good && f.code !== 'timeup') audio.trainMiss();
      // Advanced outcomes show for 0.9 s (handoff §6.3) and are announced.
      this.o.callbacks.onToast({ text: f.text, sub: f.sub, side: null, kind: f.good ? 'score' : 'info' }, sc ? 900 : f.good ? 900 : 1100);
      if (sc) this.o.callbacks.onAnnounce?.(f.text);
    }
    t.feedback.length = 0;
    if (t.finished && !this.trainingReported) {
      // A pass plays the chime (advanced: the single existing chime, handoff §7.2).
      if (t.done) {
        if (t.script) audio.milestone();
        else audio.fanfare();
      }
      this.finishTraining();
    }
  }

  /** Footsteps and the low-stamina warning. */
  private audioCues() {
    for (let i = 0; i < 2; i++) {
      // Footsteps sound when a foot actually plants (pivots scuff instead).
      const n = this.anims[i].plants;
      if (n !== this.lastSteps[i]) {
        this.lastSteps[i] = n;
        audio.footstep(i as 0 | 1, this.anims[i].lastPlantPivot);
      }
      const f = this.world.fighters[i];
      const st = f.state;
      if (st !== this.prevState[i]) {
        // Weight comes back down after a kick; a dash slides on the mat.
        if (this.prevState[i] === 'attack' && this.lastWasKick[i] && st !== 'hitstun' && st !== 'down' && st !== 'ko') audio.land(i as 0 | 1);
        if (st === 'dash') audio.dash(i as 0 | 1);
        this.prevState[i] = st;
      }
      if (st === 'attack' && f.attack) this.lastWasKick[i] = f.attack.move.limb !== 'rearHand';
    }
    const p = this.world.fighters[this.me];
    if (this.world.phase === 'fight' && p.stamina < 15 && !this.staminaWarned && !this.o.input2) {
      this.staminaWarned = true;
      audio.staminaWarning();
      this.o.callbacks.onToast({ text: 'Low stamina', sub: 'Step back and breathe', side: this.me, kind: 'info' }, 1200);
    } else if (p.stamina > 35) this.staminaWarned = false;
  }

  private syncPrevPositions() {
    this.world.fighters.forEach((f, i) => {
      const pr = this.prev[i];
      pr.x = f.x;
      pr.z = f.z;
      pr.yaw = f.yaw;
    });
  }

  private handleEvents() {
    const w = this.world;
    const toast = this.o.callbacks.onToast;
    if (w.phase !== this.lastPhase) {
      if (w.phase === 'intro') toast({ text: `Round ${w.round}`, sub: 'Joon-bi! (Ready)', side: null, kind: 'call' }, 1600);
      if (w.phase === 'fight' && this.lastPhase === 'intro') toast({ text: 'Shi-jak!', sub: 'Begin', side: null, kind: 'call' }, 900);
      if (w.phase === 'fight' && this.lastPhase === 'break') toast({ text: 'Kye-sok!', sub: 'Continue', side: null, kind: 'call' }, 800);
      this.lastPhase = w.phase;
    }
    for (const e of w.events) this.onEvent(e);
    w.events.length = 0;
  }

  private onEvent(e: CombatEvent) {
    const toast = this.o.callbacks.onToast;
    switch (e.type) {
      case 'attack': {
        // The whoosh peaks when the technique actually extends (end of startup).
        const atk = this.world.fighters[e.fighter].attack;
        const strikeIn = (atk?.startup ?? 8) / 60;
        const kind = e.move.limb === 'rearHand' ? 'punch' : e.move.turning || e.move.id === 'side' ? 'turning' : e.move.limb === 'leadFoot' ? 'leadKick' : 'kick';
        audio.technique({ kind, strikeIn, who: e.fighter });
        break;
      }
      case 'whiff':
        audio.whiff(e.fighter);
        break;
      case 'hit': {
        const heavy = e.counter || e.zone === 'head' || e.move.pushback > 3;
        // The side a roundhouse arrives from (presentation: a finishing strike turns the fall).
        const mir = this.world.fighters[e.attacker].mirror;
        this.anims[e.defender]?.noteImpact(e.move.id === 'round' ? mir : e.move.id === 'leadRound' ? -mir : 0, e.zone);
        audio.impact(e.move.limb === 'rearHand' ? 'punch' : e.zone, e.counter || !!e.move.turning || (e.zone === 'head' && e.move.limb === 'rearFoot'), e.defender);
        this.fx?.spawn(e.point, heavy ? 'heavy' : 'hit');
        this.shake(heavy ? 0.07 : 0.035);
        if (this.training) break; // training gives its own feedback
        if (e.valid !== undefined) {
          // Competitive: say exactly what scored, or why it did not.
          if (e.valid) {
            audio.score(e.points);
            toast({ text: `+${e.points} ${e.label}`, side: e.attacker, kind: 'score' }, 1300);
          } else toast({ text: 'No point', sub: e.reason, side: e.attacker, kind: 'info' }, 1000);
          break;
        }
        if (e.counter) toast({ text: 'Counter!', side: e.attacker, kind: 'hit' });
        else if (e.zone === 'head') toast({ text: 'Head kick!', side: e.attacker, kind: 'hit' });
        else if (e.move.turning) toast({ text: 'Turning kick!', side: e.attacker, kind: 'hit' });
        break;
      }
      case 'block':
        audio.blocked(e.move.limb === 'rearHand', e.guardBreak, e.defender);
        this.fx?.spawn(e.point, 'block');
        if (e.guardBreak) toast({ text: 'Guard break!', side: e.attacker, kind: 'hit' });
        break;
      case 'ko':
        audio.knockout(e.fighter);
        toast({ text: 'K.O.', side: e.fighter === 0 ? 1 : 0, kind: 'call' }, 2000);
        this.shake(0.1);
        break;
      case 'round-start': {
        if (this.training) break;
        const w = this.world;
        const need = w.rules.roundsToWin - 1;
        audio.roundStart(!!this.competitive, need > 0 && (w.roundWins[0] >= need || w.roundWins[1] >= need));
        break;
      }
      case 'round-end': {
        if (!this.training) audio.roundEnd(!!this.competitive);
        const who = e.winner === null ? 'Round drawn' : `${this.shortName(e.winner)} wins the round`;
        const why = e.detail ?? (e.reason === 'time' ? 'Time' : e.reason === 'ko' ? 'K.O.' : '');
        toast({ text: 'Keu-man!', sub: `${who}${why ? ` — ${why}` : ''}`, side: null, kind: 'call' }, 2600);
        break;
      }
      case 'penalty': {
        audio.penalty();
        const opp = 1 - e.fighter;
        toast({ text: `Gam-jeom · ${this.shortName(e.fighter)}`, sub: `${e.label} — +${e.pointsToOpponent} ${this.shortName(opp as 0 | 1)}`, side: e.fighter, kind: 'penalty' }, 1800);
        if (e.reason === 'boundary') this.fx?.flashBoundary();
        break;
      }
      case 'stoppage':
        toast({ text: 'Kal-yeo!', sub: e.reason, side: null, kind: 'call' }, 900);
        break;
      case 'down':
        audio.thud(e.fighter);
        this.shake(0.06);
        if (e.cause === 'knockdown') toast({ text: 'Knockdown', sub: `${this.shortName(e.fighter)} is down`, side: null, kind: 'call' }, 1400);
        break;
      case 'match-end':
        if (!this.matchReported && !this.training) {
          this.matchReported = true;
          this.recorder.complete(e.winner);
          audio.matchEnd(e.winner === this.me);
          this.o.callbacks.onMatchEnd?.(e.winner === this.me);
        }
        break;
    }
  }

  private publishHud(a: ActionState) {
    if (this.training) this.o.callbacks.onTrainingHud?.(this.training.hud());
    const w = this.world;
    const [p, o] = w.fighters;
    const mine = w.fighters[this.me];
    this.o.callbacks.onHud({
      names: this.o.names ?? [this.defs[0].name, this.defs[1].name],
      shortNames: [this.shortName(0), this.shortName(1)],
      health: [p.health, o.health],
      maxHealth: [p.stats.maxHealth, o.stats.maxHealth],
      stamina: [p.stamina, o.stamina],
      seconds: w.secondsLeft,
      round: w.round,
      wins: [...w.roundWins] as [number, number],
      roundsToWin: w.rules.roundsToWin,
      phase: w.phase,
      matchWinner: w.matchWinner,
      lastRoundWinner: w.lastRoundWinner,
      high: a.high,
      lockOn: this.camRig.lockOn,
      stance: mine.stance,
      mode: this.competitive ? 'competitive' : 'arcade',
      points: [w.points[0], w.points[1]],
      gamjeom: this.competitive ? [this.competitive.stats[0].gamjeom, this.competitive.stats[1].gamjeom] : [0, 0],
      gamjeomMatch: this.competitive ? [this.competitive.matchGamjeom[0], this.competitive.matchGamjeom[1]] : [0, 0],
      lead: a.lead,
    });
  }

  dispose() {
    this.ready = false;
    // A completed match keeps its highlights (sealed now); an unfinished one keeps nothing.
    if (this.recorder.completed) this.recorder.seal();
    else this.recorder.dispose();
    if (this.net) this.net.onSim = null;
    audio.setAmbient(false);
    for (const a of this.anims) a.dispose();
    for (const c of this.chars) c.dispose();
    this.restoreArena?.();
    this.restoreArena = null;
    this.env?.dispose();
    this.fx?.dispose();
    this.chars = [];
    this.anims = [];
  }
}
