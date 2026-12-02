import type { CoachTip, InputScheme } from '../game/training/Coach';
import { toArenaId, type ArenaId } from '../game/render/arenas/ids';
import { create } from 'zustand';
import type { Difficulty } from '../game/ai/AIController';
import type { MatchPhase } from '../game/combat/CombatWorld';
import type { PerfSnapshot } from '../game/perf/PerfMonitor';
import type { QualitySetting } from '../game/render/quality';
import type { CharacterId } from '../game/render/characterFactory';
import type { BoutId, RoundSeconds } from '../game/tournament/tournament';
import {
  type Belt,
  checkPromotion,
  loadProgress,
  type Progress,
  recordFriendMatch,
  recordMatch,
  recordTraining,
  saveProgress,
  defaultProgress,
  type TrainingResult,
} from '../game/progress/progress';
import type { TrainingHud } from '../game/training/TrainingController';

export type GameMode = 'arcade' | 'competitive' | 'training';
export type MenuPanel =
  | 'home'
  | 'spar'
  | 'training'
  | 'fighter'
  | 'progress'
  | 'settings'
  | 'controls'
  | 'friend'
  | 'online'
  // The Dojang Open (Phase 11)
  | 'tournament'
  | 'bracket'
  | 'prematch'
  | 'champion'
  | 'openHistory';

/** A Dojang Open bout: an ordinary Competitive match with these fighters and round length. */
export interface TournamentBout {
  number: number;
  bout: BoutId;
  fighter: CharacterId;
  opponent: CharacterId;
  roundSeconds: RoundSeconds;
}

/** A match against a friend: on this device (couch) or online. */
export interface Versus {
  kind: 'local' | 'online';
  characters: [CharacterId, CharacterId];
  belts: [Belt, Belt];
  names: [string, string];
  /** Corner this device's player controls (online). */
  me: 0 | 1;
  /** Online: this player hosts the room (its state wins on a desync). */
  host?: boolean;
  /** Online: changes on every new match (rebuilds the session). */
  matchId?: number;
  /** Online: the host's arena (from MatchCfg). Couch matches use settings.arena. */
  arena?: ArenaId;
}

export interface HudState {
  names: [string, string];
  shortNames: [string, string];
  health: [number, number];
  maxHealth: [number, number];
  stamina: [number, number];
  seconds: number;
  round: number;
  wins: [number, number];
  roundsToWin: number;
  phase: MatchPhase;
  matchWinner: 0 | 1 | null;
  lastRoundWinner: 0 | 1 | null;
  high: boolean;
  lockOn: boolean;
  stance: 'orthodox' | 'southpaw';
  mode: GameMode;
  points: [number, number];
  gamjeom: [number, number];
  /** Gam-jeom across the whole match (Art. 14 cumulative limit). */
  gamjeomMatch: [number, number];
  lead: boolean;
}

export interface Toast {
  id: number;
  text: string;
  sub?: string;
  side: 0 | 1 | null;
  kind: 'call' | 'hit' | 'info' | 'score' | 'penalty';
}

export interface Settings {
  quality: QualitySetting;
  showPerf: boolean;
  volume: number;
  /** Show touch controls even when a keyboard is detected. */
  forceTouch: boolean;
  /** Touch layout: compact (one Kick button + technique wheel) or classic (one button per technique). */
  controlScheme: 'compact' | 'classic';
  /** Technique fired by the compact Kick button (persists). */
  selectedKick: 'front' | 'round' | 'side' | 'back' | 'leadFront' | 'leadRound' | 'leadSide';
  /** Dismissed the "add to home screen" hint. */
  pwaHintDismissed: boolean;
  /** Competitive round length (s): 60, 90 (default) or 120 (WT senior standard). */
  compRoundSeconds: 60 | 90 | 120;
  /** Touch controls: idle opacity (0.35–1) and size (0.85–1.25). */
  controlOpacity: number;
  controlScale: number;
  /** Mirror the touch layout: techniques on the left, joystick on the right. */
  leftHanded: boolean;
  /** Lock-on camera drifts to a side view when you are not steering it. */
  cameraAssist: boolean;
  /** Comfort: reduce camera shake / hit flashes. */
  reduceShake: boolean;
  reduceFlash: boolean;
  /** Audio channels (0–1) and mute. `volume` is the master level. */
  sfxVolume: number;
  ambientVolume: number;
  muted: boolean;
  /** Live 3D dojang behind the main menu (off = still backdrop). */
  menuScene: boolean;
  /** Automatic coaching tips during training (the Hint action always works). */
  trainingTips: boolean;
  /** Arena for Sparring, Training, couch and hosted online matches (Phase 13, cosmetic). */
  arena: ArenaId;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  showPerf: false,
  volume: 0.8,
  forceTouch: false,
  controlScheme: 'compact',
  selectedKick: 'round',
  pwaHintDismissed: false,
  compRoundSeconds: 90,
  controlOpacity: 0.7,
  controlScale: 1,
  leftHanded: false,
  cameraAssist: true,
  reduceShake: false,
  reduceFlash: false,
  sfxVolume: 1,
  ambientVolume: 0.5,
  muted: false,
  menuScene: true,
  trainingTips: true,
  arena: 'dojang',
};

const SETTINGS_KEY = 'dojang.settings.v1';

/**
 * A stored settings object → current settings. Missing keys take their
 * defaults (an existing save gets arena 'dojang'); an unknown arena id
 * (for example from a newer build) falls back to the Dojang.
 */
export function migrateSettings(saved: unknown, def: Settings = DEFAULT_SETTINGS): Settings {
  const s = { ...def, ...(saved && typeof saved === 'object' ? (saved as Partial<Settings>) : {}) };
  s.arena = toArenaId(s.arena);
  return s;
}

function loadSettings(): Settings {
  const def: Settings = { ...DEFAULT_SETTINGS };
  // Respect the OS reduced-motion preference on first run.
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) def.reduceShake = def.reduceFlash = true;
  } catch {
    /* no matchMedia */
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return migrateSettings(JSON.parse(raw), def);
  } catch {
    /* storage unavailable (private mode): defaults */
  }
  return def;
}

interface GameStore {
  /** 'replay': the standalone replay viewer (opened from a menu screen, e.g. Champion). */
  screen: 'menu' | 'match' | 'replay';
  difficulty: Difficulty;
  mode: GameMode;
  paused: boolean;
  loading: boolean;
  loadError: string | null;
  hud: HudState | null;
  toasts: Toast[];
  perf: PerfSnapshot | null;
  settings: Settings;
  /** Player progress (fighter, belt, records), persisted locally. */
  progress: Progress;
  /** True when the last save was refused by the browser (private mode, quota). */
  saveFailed: boolean;
  /** Selected training activity id. */
  activity: string;
  trainingHud: TrainingHud | null;
  trainingResult: TrainingResult | null;
  /** Belt just earned (shown once, then cleared). */
  promotion: Belt | null;
  /** Training coach tip on screen and the active input scheme. */
  coach: { tip: CoachTip | null; scheme: InputScheme } | null;
  setCoach(tip: CoachTip | null, scheme: InputScheme): void;
  /** Friend match setup (null against the AI). */
  versus: Versus | null;
  startVersus(v: Versus, mode: 'arcade' | 'competitive'): void;
  /** Dojang Open bout in progress (null otherwise). */
  tournament: TournamentBout | null;
  startTournamentBout(t: TournamentBout, d: Difficulty): void;
  /** Where Choose fighter returns to (the Open's entry screen when opened from there). */
  fighterFrom: MenuPanel | null;
  /** Current main-menu panel (kept when returning from a match). */
  menuPanel: MenuPanel;
  setMenuPanel(p: MenuPanel): void;
  startMatch(d: Difficulty, mode?: GameMode): void;
  startTraining(activity: string): void;
  setFighter(id: CharacterId): void;
  setTrainingHud(h: TrainingHud | null): void;
  finishTraining(r: TrainingResult): void;
  recordMatchResult(won: boolean): void;
  clearPromotion(): void;
  resetProgress(): void;
  toMenu(panel?: MenuPanel): void;
  setPaused(p: boolean): void;
  /** Pause if there is a match in progress (not over, no training summary showing). */
  requestPause(): void;
  setHud(h: HudState): void;
  pushToast(t: Omit<Toast, 'id'>, ms?: number): void;
  setPerf(p: PerfSnapshot): void;
  setLoading(l: boolean, err?: string | null): void;
  updateSettings(s: Partial<Settings>): void;
}

let toastId = 1;

/** Apply progress, check for a belt promotion, and save. */
function commitProgress(p: Progress) {
  const { progress, promotedTo } = checkPromotion(p);
  const ok = saveProgress(progress);
  useGameStore.setState({ progress, saveFailed: !ok, ...(promotedTo ? { promotion: promotedTo } : {}) });
}

export const useGameStore = create<GameStore>((set, get) => ({
  screen: 'menu',
  difficulty: 'normal',
  mode: 'arcade',
  paused: false,
  loading: false,
  loadError: null,
  hud: null,
  toasts: [],
  perf: null,
  settings: loadSettings(),
  progress: loadProgress(),
  saveFailed: false,
  activity: 'practice',
  trainingHud: null,
  trainingResult: null,
  promotion: null,
  coach: null,
  setCoach: (tip, scheme) => set({ coach: { tip, scheme } }),
  versus: null,
  tournament: null,
  fighterFrom: null,
  startTournamentBout: (tournament, difficulty) =>
    set({ screen: 'match', versus: null, tournament, difficulty, mode: 'competitive', paused: false, hud: null, toasts: [], trainingResult: null, trainingHud: null, promotion: null, coach: null }),
  startVersus: (versus, mode) => set({ screen: 'match', versus, tournament: null, mode, paused: false, hud: null, toasts: [], trainingResult: null, trainingHud: null, promotion: null, coach: null }),
  menuPanel: 'home',
  setMenuPanel: (menuPanel) => set({ menuPanel }),
  startMatch: (difficulty, mode = 'arcade') => set({ screen: 'match', versus: null, tournament: null, difficulty, mode, paused: false, hud: null, toasts: [], trainingResult: null, trainingHud: null, promotion: null, coach: null }),
  startTraining: (activity) => set({ screen: 'match', versus: null, tournament: null, mode: 'training', activity, paused: false, hud: null, toasts: [], trainingResult: null, trainingHud: null, promotion: null, coach: null }),
  toMenu: (panel?: MenuPanel) => set({ screen: 'menu', menuPanel: typeof panel === 'string' ? panel : 'home', versus: null, tournament: null, paused: false, hud: null, toasts: [], trainingResult: null, trainingHud: null, promotion: null, coach: null }),
  setFighter: (fighter) => commitProgress({ ...get().progress, fighter }),
  setTrainingHud: (trainingHud) => set({ trainingHud }),
  finishTraining: (r) => {
    set({ trainingResult: r });
    commitProgress(recordTraining(get().progress, r));
  },
  // Friend matches: only this device's player 1 (or the online player) is recorded.
  recordMatchResult: (won) => commitProgress(get().versus ? recordFriendMatch(get().progress, won) : recordMatch(get().progress, get().difficulty, won)),
  clearPromotion: () => set({ promotion: null }),
  resetProgress: () => commitProgress({ ...defaultProgress(), fighter: get().progress.fighter }),
  setPaused: (paused) => set({ paused }),
  requestPause: () => {
    const s = get();
    if (s.screen === 'match' && s.hud && s.hud.phase !== 'match-over' && !s.trainingResult) set({ paused: true });
  },
  setHud: (hud) => set({ hud }),
  pushToast: (t, ms = 1100) => {
    const id = toastId++;
    // Referee calls replace each other (one at a time); at most 3 toasts on screen.
    const keep = get().toasts.filter((x) => !(t.kind === 'call' && x.kind === 'call'));
    set({ toasts: [...keep.slice(-2), { ...t, id }] });
    setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== id) }), ms);
  },
  setPerf: (perf) => set({ perf }),
  setLoading: (loading, err = null) => set({ loading, loadError: err }),
  updateSettings: (s) => {
    const settings = { ...get().settings, ...s };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
    set({ settings });
  },
}));
