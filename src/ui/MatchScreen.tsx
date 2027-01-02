import type { GameResult } from '../game/challenge/series';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { TechniqueBadge } from './TechniqueSwitcher';
import { audio } from '../game/audio/AudioEngine';
import { MOVES } from '../game/combat/moves';
import { setActiveTechniqueSet } from '../game/input/techniqueSets';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GameSession } from '../game/GameSession';
import { COUCH_P1, COUCH_P2, InputManager } from '../game/input/InputManager';
import { useInputDevice } from '../game/input/device';
import { net } from '../game/netplay/NetClient';
import { ARENA_INFO, toArenaId, type ArenaId } from '../game/render/arenas/ids';
import { isTouchDevice, resolveQuality } from '../game/render/quality';
import { STAGE_NAME, STAGE_OF, venueFor } from '../game/tournament/tournament';
import { useGameStore } from '../store/useGameStore';
import { useTournament } from '../store/useTournament';
import { useReplay } from '../store/useReplay';
import { useWardrobe } from '../store/useWardrobe';
import type { Loadout } from '../game/cosmetics/catalogue';
import type { CharacterId } from '../game/render/characterFactory';
import { ReplayHost, ReplayViewer } from './Replay';
import { Hud } from './Hud';
import { PauseMenu, ResultOverlay } from './Overlays';
import { PerfOverlay } from './PerfOverlay';
import { RotatePrompt } from './RotatePrompt';
import { TouchControls } from './TouchControls';
import { TrainingHudView, TrainingSummary } from './Training';
import { OnlineStatus } from './OnlineStatus';
import { announce } from './announce';

declare global {
  interface Window {
    __dojang?: { session: GameSession; input: InputManager; net?: typeof net };
  }
}

/**
 * Which arena this match shows (cosmetic): The Open's venue by stage, the
 * host's choice online, otherwise the player's setting.
 */
function matchArena(st: ReturnType<typeof useGameStore.getState>): ArenaId {
  if (st.tournament) return venueFor(STAGE_OF[st.tournament.bout]);
  if (st.versus?.kind === 'online') return toArenaId(st.versus.arena);
  return toArenaId(st.settings.arena);
}

/** Looks for both corners: the local player's in their corner, the default in the other. */
function myLooks(me: 0 | 1, id: CharacterId): [Loadout | null, Loadout | null] {
  const look = useWardrobe.getState().look(id);
  return me === 0 ? [look, null] : [null, look];
}

function SessionDriver({ input, input2, onReady }: { input: InputManager; input2: InputManager | null; onReady: (s: GameSession) => void }) {
  const { scene, camera, gl } = useThree();
  const sessionRef = useRef<GameSession | null>(null);
  const difficulty = useGameStore((s) => s.difficulty);
  const quality = useGameStore((s) => s.settings.quality);
  const mode = useGameStore((s) => s.mode);
  const activity = useGameStore((s) => s.activity);
  const fighter = useGameStore((s) => s.progress.fighter);
  const versus = useGameStore((s) => s.versus);
  const tournament = useGameStore((s) => s.tournament);

  useEffect(() => {
    const st = useGameStore.getState();
    const params = new URLSearchParams(location.search);
    const session = new GameSession({
      scene,
      camera: camera as THREE.PerspectiveCamera,
      gl,
      input,
      quality: resolveQuality(quality),
      difficulty,
      aiEnabled: params.get('ai') !== 'off',
      mode: useGameStore.getState().mode,
      // A Dojang Open bout fixes its own round length and both fighters.
      roundSeconds: tournament?.roundSeconds ?? useGameStore.getState().settings.compRoundSeconds,
      playerCharacter: tournament?.fighter ?? st.progress.fighter,
      ...(tournament ? { characters: [tournament.fighter, tournament.opponent] as [typeof tournament.fighter, typeof tournament.opponent] } : {}),
      playerBelt: st.progress.belt,
      activity: st.activity,
      arena: matchArena(st),
      ...(versus
        ? {
            opponent: versus.kind,
            characters: versus.characters,
            belts: versus.belts,
            names: versus.names,
            me: versus.me,
            netHost: versus.host,
            input2: input2 ?? undefined,
            net: versus.kind === 'online' ? net.link : undefined,
            netHold: () => net.holding,
          }
        : {}),
      // Phase 17A: this device's player wears their look (the other corner: its default; see docs/PHASE_17.md).
      looks: myLooks(versus?.me ?? 0, versus ? versus.characters[versus.me] : (tournament?.fighter ?? st.progress.fighter)),
      callbacks: {
        onTrainingHud: (h) => useGameStore.getState().setTrainingHud(h),
        onTrainingEnd: (r) => useGameStore.getState().finishTraining(r),
        // Replay capture: the newest match's recorder replaces the previous highlights.
        onRecorder: (r) => useReplay.getState().adopt(r),
        onMatchEnd: (won) => {
          // Phase 17B: a confirmed online result also counts toward the challenge series (once per match id).
          if (versus?.kind === 'online' && versus.matchId !== undefined) net.recordResult(seriesResult(session, versus.me, !!versus.host, versus.matchId));
          if (!tournament) return useGameStore.getState().recordMatchResult(won, session.metrics.result());
          // The Open records the bout (once) and counts it toward the match record.
          const hist = session.competitive?.history ?? [];
          const rounds = hist.map((h) => [h.stats[0].points, h.stats[1].points] as [number, number]);
          void useTournament.getState().finishBout(won, rounds, [session.world.roundWins[0], session.world.roundWins[1]], session.metrics.result());
        },
        onCoach: (tip, scheme) => useGameStore.getState().setCoach(tip, scheme),
        onHud: (h) => useGameStore.getState().setHud(h),
        onToast: (t, ms) => useGameStore.getState().pushToast(t, ms),
        onAnnounce: announce,
        onPerf: (p) => useGameStore.getState().setPerf(p),
        onPauseToggle: () => {
          const s = useGameStore.getState();
          if (s.paused) s.setPaused(false);
          else s.requestPause();
        },
      },
    });
    sessionRef.current = session;
    st.setLoading(true);
    input.attach(gl.domElement);
    input2?.attach(gl.domElement);
    let alive = true;
    session
      .init()
      .then(() => {
        if (!alive) return;
        st.setLoading(false);
        window.__dojang = { session, input, net };
        onReady(session);
      })
      .catch((e: unknown) => st.setLoading(false, String(e)));
    return () => {
      alive = false;
      input.detach();
      input2?.detach();
      if (versus?.kind === 'online') net.link.onMessage = null;
      session.dispose();
      sessionRef.current = null;
      if (window.__dojang?.session === session) delete window.__dojang;
    };
    // Session is rebuilt only when the match configuration changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, quality, mode, activity, fighter, versus, tournament]);

  const paused = useGameStore((s) => s.paused);
  useEffect(() => {
    if (sessionRef.current) sessionRef.current.paused = paused;
  }, [paused]);

  useFrame((_, dt) => sessionRef.current?.frame(dt));
  return null;
}

/**
 * A canvas whose WebGL context is lost paints solid white until the context
 * comes back. Mobile browsers drop contexts under memory or GPU pressure, or
 * briefly on app switches, which showed as white flashes mid-match. Hide the
 * canvas meanwhile so the dark match background shows; Three.js restores the
 * context and the next frame draws as normal.
 */
function hideWhileContextLost(canvas: HTMLCanvasElement) {
  canvas.addEventListener('webglcontextlost', () => (canvas.style.visibility = 'hidden'));
  canvas.addEventListener('webglcontextrestored', () => (canvas.style.visibility = ''));
}

/** A finished online match as a series result, by role (host, guest) rather than corner. */
function seriesResult(session: GameSession, me: 0 | 1, host: boolean, n: number): GameResult {
  const hostCorner = (host ? me : 1 - me) as 0 | 1;
  const guestCorner = (1 - hostCorner) as 0 | 1;
  const w = session.world;
  const hist = session.competitive?.history ?? [];
  const pts = (c: 0 | 1) => hist.reduce((t, h) => t + h.stats[c].points, 0);
  return {
    n,
    winner: w.matchWinner === null ? null : w.matchWinner === hostCorner ? 'h' : 'g',
    hostCorner,
    rounds: [w.roundWins[hostCorner], w.roundWins[guestCorner]],
    points: [pts(hostCorner), pts(guestCorner)],
    fighters: [session.defs[hostCorner].id, session.defs[guestCorner].id],
  };
}

export function MatchScreen() {
  const versus = useGameStore((s) => s.versus);
  const couch = versus?.kind === 'local';
  const input = useMemo(() => new InputManager(couch ? COUCH_P1 : {}), [couch]);
  const input2 = useMemo(() => (couch ? new InputManager(COUCH_P2) : null), [couch]);
  const [session, setSession] = useState<GameSession | null>(null);
  const settings = useGameStore((s) => s.settings);
  const loading = useGameStore((s) => s.loading);
  const loadError = useGameStore((s) => s.loadError);
  const mode = useGameStore((s) => s.mode);
  const tournamentBout = useGameStore((s) => s.tournament);
  // The replay viewer, opened from this match's result screen (it returns there).
  const replayOpen = useReplay((s) => s.origin?.kind === 'match');
  const profile = useMemo(() => resolveQuality(settings.quality), [settings.quality]);
  const touch = useMemo(() => isTouchDevice(), []);
  const device = useInputDevice().device;
  const inactive = useGameStore(s => s.paused || !!s.trainingResult || s.hud?.phase === 'match-over');
  // A controller on a phone or tablet hides the on-screen controls; touching the screen brings them back.
  const showTouch = (touch || settings.forceTouch || new URLSearchParams(location.search).get('touch') === '1') && device !== 'gamepad';

  // A new session (rematch, next bout) closes a viewer opened over the previous one.
  useEffect(() => {
    if (useReplay.getState().origin?.kind === 'match') useReplay.getState().close();
  }, [session]);

  useEffect(() => {
    session?.setPrefs({ cameraAssist: settings.cameraAssist, reduceShake: settings.reduceShake, reduceFlash: settings.reduceFlash });
  }, [session, settings.cameraAssist, settings.reduceShake, settings.reduceFlash]);

  // Technique set: the device maps kick slots before the intent leaves this machine.
  useEffect(() => {
    input.techniqueSet = settings.techniqueSet;
    if (input2) input2.techniqueSet = settings.techniqueSet;
    setActiveTechniqueSet(settings.techniqueSet);
  }, [input, input2, session, settings.techniqueSet]);

  useEffect(() => {
    if (!session || inactive || replayOpen || loading) return;
    const inputs = input2 ? [input, input2] : [input];
    inputs.forEach((controls, index) => {
      controls.sets.enabled = true;
      controls.sets.blocked = () => !!session.net && net.holding;
      controls.sets.onChange = id => {
        if (!index) setActiveTechniqueSet(id);
        audio.nav();
        if (useGameStore.getState().settings.techniqueHaptics) controls.pulseSetChange();
      };
      controls.inDoubleWindow = () => {
        const f = session.world.fighters[index ? 1 : session.me];
        const a = f.attack;
        const chain = MOVES.doubleRound.followUp!;
        return !!a && a.move.id === chain.after && f.stateTick < a.startup + a.move.active + chain.latest;
      };
    });
    return () => {
      for (const controls of inputs) {
        controls.sets.enabled = false;
        controls.sets.blocked = undefined;
        controls.sets.cancel();
        controls.sets.onChange = undefined;
        controls.inDoubleWindow = undefined;
      }
    };
  }, [session, input, input2, inactive, replayOpen, loading]);

  useEffect(() => {
    session?.setCoachPrefs({ enabled: settings.trainingTips, showTouch, controlScheme: settings.controlScheme });
  }, [session, settings.trainingTips, showTouch, settings.controlScheme]);

  // Tell the camera how much of the screen the HUD and touch controls cover,
  // so it frames both fighters inside the unobstructed region.
  useEffect(() => {
    if (!session) return;
    const measure = () => {
      const H = window.innerHeight || 1;
      const hud = document.querySelector('.hud-top')?.getBoundingClientRect();
      const cluster = document.querySelector('.cluster')?.getBoundingClientRect();
      session.camRig.safe.top = hud ? Math.min(0.3, (hud.bottom + 4) / H) : 0.06;
      session.camRig.safe.bottom = cluster && showTouch ? Math.min(0.6, (H - cluster.top) / H) : 0;
      session.camRig.safe.widthFraction = showTouch ? 0.6 : 0.72;
    };
    measure();
    const id = window.setInterval(measure, 1000);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [session, showTouch, settings.controlScheme]);

  return (
    <div className={`match ${session ? 'ready' : ''}`}>
      <Canvas
        className="game-canvas"
        dpr={[profile.minDpr, profile.maxDpr]}
        shadows={profile.shadows ? 'soft' : false}
        gl={{ antialias: profile.antialias, powerPreference: 'high-performance', stencil: false, alpha: false }}
        camera={{ fov: 50, near: 0.1, far: 60, position: [0, 2, -5] }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          hideWhileContextLost(gl.domElement);
        }}
      >
        <color attach="background" args={['#1a1510']} />
        <SessionDriver input={input} input2={input2} onReady={setSession} />
        {session && replayOpen && <ReplayHost session={session} blobShadows={!profile.shadows} />}
      </Canvas>
      {loading && (
        <div className="loading">
          <p className="eyebrow">{mode === 'training' ? 'Training' : tournamentBout ? `The Dojang Open · No. ${tournamentBout.number} · ${STAGE_NAME[STAGE_OF[tournamentBout.bout]]} · ${ARENA_INFO[venueFor(STAGE_OF[tournamentBout.bout])].name}` : mode === 'competitive' ? 'Competitive sparring' : 'Arcade sparring'}</p>
          <p className="enter">Entering the dojang</p>
          <i className="line" aria-hidden />
        </div>
      )}
      {loadError && (
        <div className="loading error" role="alert">
          <p>Could not load the fighters. Check your connection and try again.</p>
          <p className="muted small">{loadError}</p>
          <div className="row">
            <button className="primary" onClick={() => location.reload()}>
              Retry
            </button>
            <button onClick={() => useGameStore.getState().toMenu()}>Back to menu</button>
          </div>
        </div>
      )}
      {session && !replayOpen && (mode === 'training' ? <TrainingHudView /> : <Hud />)}
      {session && showTouch && !replayOpen && <TouchControls input={input} switching={!inactive && !loading} />}
      {session && !inactive && !replayOpen && !loading && <>
        {!showTouch && <TechniqueBadge input={input} right={session.me === 1} training={mode === 'training'} />}
        {input2 && <TechniqueBadge input={input2} right second />}
      </>}
      {session && !replayOpen && <PauseMenu session={session} />}
      {session && mode !== 'training' && !replayOpen && <ResultOverlay session={session} />}
      {session && versus?.kind === 'online' && <OnlineStatus session={session} />}
      {session && mode === 'training' && !replayOpen && <TrainingSummary session={session} />}
      {session && replayOpen && <ReplayViewer onBack={() => useReplay.getState().close()} />}
      {settings.showPerf && <PerfOverlay />}
      {/* Watching a replay is fine in portrait; matches still ask for landscape. */}
      {touch && !replayOpen && <RotatePrompt />}
    </div>
  );
}
