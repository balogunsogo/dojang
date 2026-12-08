import type { GameSession } from '../game/GameSession';
import { padLabel } from '../game/input/device';
import { BELT_REQUIREMENTS, nextBelt, type Progress } from '../game/progress/progress';
import { useEffect, useState } from 'react';
import { ADVANCED_ACTIVITIES, activityById, CORE_ACTIVITIES, parseTier, recommendedTier, tierKey } from '../game/training/activities';
import { nextStepLine, outcomeCounts } from '../game/training/advancedCopy';
import { type DrillId, type Tier, TIER_NAME, TIERS } from '../game/training/partner';
import { advancedCounts } from './AdvancedTraining';
import { how, type InputScheme } from '../game/training/Coach';
import { useGameStore } from '../store/useGameStore';
import { PrimaryButton, QuietButton, useGamepadNav } from './kit';
import { WatchReplay } from './Replay';
import { useReplay } from '../store/useReplay';
import { PromotionNote } from './Overlays';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Compact top bar for training: activity, objective, clock, accuracy, combo, target, coach. */
export function TrainingHudView() {
  const h = useGameStore((s) => s.trainingHud);
  const toasts = useGameStore((s) => s.toasts);
  const coach = useGameStore((s) => s.coach);
  const activityId = useGameStore((s) => s.activity);
  const session = typeof window !== 'undefined' ? window.__dojang?.session : undefined;
  // H asks the coach for help (keyboard players; not bound to any game action).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'KeyH' && !e.repeat && !useGameStore.getState().paused) window.__dojang?.session.coachHint();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  if (!h) return null;
  const scheme = coach?.scheme ?? 'keyboard';
  const step = h.nextStep ? activityById(activityId).steps?.find((st) => st.label === h.nextStep) : undefined;
  const adv = h.kind === 'advanced' ? activityById(activityId).id : null;
  return (
    <div className={`hud training ${adv ? 'advanced' : ''}`} data-testid="training-hud">
      <div className="hud-top train-bar">
        <div className="train-title">
          <span className="kind">{h.kind === 'practice' ? 'Practice' : h.kind === 'challenge' ? 'Challenge' : h.kind === 'advanced' ? 'Advanced' : 'Drill'}</span>
          <span className="name">{h.title}</span>
        </div>
        <div className="train-goal" data-testid="training-progress">
          {h.progress}
        </div>
        {h.secondsLeft !== null && (
          <div className={`clock ${h.secondsLeft <= 10 ? 'warn' : ''}`}>
            <span className="time">{h.secondsLeft}</span>
          </div>
        )}
        {!adv && (
          <div className="train-stats">
            <span>Acc {pct(h.accuracy)}</span>
            {h.combo > 1 && <span className="combo">×{h.combo}</span>}
          </div>
        )}
        {session && !h.done && !h.failed && (
          <button className="tbtn hint" onPointerDown={() => session.coachHint()} aria-label="Hint" title={scheme === 'keyboard' ? 'Hint (H)' : scheme === 'gamepad' ? `Hint (${padLabel('L3')})` : 'Hint'} data-testid="coach-hint">
            Hint
          </button>
        )}
        {h.kind === 'practice' && session && (
          <button className="tbtn finish" onPointerDown={() => session.finishTraining()} data-testid="finish-practice">
            Finish
          </button>
        )}
      </div>
      <div className="train-hint" data-testid="training-hint">
        {adv ? (
          <AdvancedHint drill={adv} target={h.target} scheme={scheme} />
        ) : h.nextStep ? (
          <>
            Next: <b>{h.nextStep}</b>
            {step && <span className="how"> · {how(step.accept[0], scheme)}</span>}
          </>
        ) : h.target ? (
          <>
            Target: <b className={`tgt ${h.target}`}>{h.target === 'head' ? 'Head' : 'Body'}</b>
            <span className="how"> · {how(h.target, scheme)}</span>
          </>
        ) : (
          'Any technique on the target'
        )}
      </div>
      <CoachTipView />
      {/* Advanced drills announce "Tell" and the outcome word through their own live region. */}
      <div className="toasts" role={adv ? undefined : 'status'} aria-live={adv ? undefined : 'polite'} aria-hidden={adv ? true : undefined}>
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <div className="t">{t.text}</div>
            {t.sub && <div className="s">{t.sub}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Phase 15 hint line (handoff §6.2): one short line plus the scheme-aware how. */
function AdvancedHint({ drill, target, scheme }: { drill: string; target: 'body' | 'head' | null; scheme: InputScheme }) {
  if (drill === 'find-opening')
    return target ? (
      <>
        Target: <b className="tgt adv">{target === 'head' ? 'Head' : 'Body'}</b>
        <span className="how"> · {how(target, scheme)}</span>
      </>
    ) : (
      <>Watch the guard</>
    );
  if (drill === 'counter-recovery')
    return (
      <>
        Defend, then counter<span className="how"> · lead kicks are fastest</span>
      </>
    );
  return (
    <>
      Watch for the tell<span className="how"> · {how('block', scheme)}{scheme === 'keyboard' ? ' to block, or step back' : ''}</span>
    </>
  );
}

/** The single coaching tip: dismiss now, or turn automatic tips off. */
function CoachTipView() {
  const tip = useGameStore((s) => s.coach?.tip ?? null);
  const enabled = useGameStore((s) => s.settings.trainingTips);
  const update = useGameStore((s) => s.updateSettings);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), 3500);
    return () => window.clearTimeout(id);
  }, [note]);
  const session = window.__dojang?.session;
  if (!tip && !note) return null;
  return (
    <div className={`coach-tip ${tip?.tone ?? 'info'}`} role="status" aria-live="polite" data-testid="coach-tip" data-tip={tip?.id ?? 'note'}>
      <p>{tip ? tip.text : note}</p>
      {tip && (
        <div className="coach-actions">
          {enabled && !tip.manual && (
            <button
              onPointerDown={() => {
                update({ trainingTips: false });
                setNote('Tips off. Hint is still here; turn tips back on in Settings.');
              }}
              data-testid="coach-off"
            >
              Turn off tips
            </button>
          )}
          <button onPointerDown={() => session?.coachDismiss()} aria-label="Dismiss tip" data-testid="coach-dismiss">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

/** Compact requirements checklist for the next belt (summary screen). */
export function BeltRequirements({ progress }: { progress: Progress }) {
  const nb = nextBelt(progress.belt);
  if (!nb) return <p className="caption">Green belt reached: every milestone in this version is complete.</p>;
  return (
    <ul className="reqs compact" data-testid="belt-reqs" aria-label={`Toward ${nb} belt`}>
      {BELT_REQUIREMENTS[nb].map((r) => {
        const ok = r.done(progress);
        return (
          <li key={r.id} className={ok ? 'ok' : ''}>
            <span className="req-label">{r.label}</span>
            <span className="req-status">{ok ? 'Done' : r.status(progress)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** End-of-activity summary: what happened, one tip, what unlocks next. */
export function TrainingSummary({ session }: { session: GameSession }) {
  const r = useGameStore((s) => s.trainingResult);
  const progress = useGameStore((s) => s.progress);
  const startTraining = useGameStore((s) => s.startTraining);
  const toMenu = useGameStore((s) => s.toMenu);
  const clearPromotion = useGameStore((s) => s.clearPromotion);
  useGamepadNav(r ? toMenu : undefined);
  if (!r) return null;
  const a = activityById(r.activity);
  if (a.kind === 'advanced') return <AdvancedSummary session={session} />;
  const rec = progress.records[r.activity];
  const idx = CORE_ACTIVITIES.findIndex((x) => x.id === a.id);
  const next = idx >= 0 ? CORE_ACTIVITIES[idx + 1] : undefined;
  const nb = nextBelt(progress.belt);
  const tip =
    r.attempts === 0
      ? 'Throw some techniques at the target.'
      : r.accuracy < 0.5
        ? 'Many techniques missed: step closer before kicking, and wait for the partner to be in range.'
        : r.accuracy < 0.75
          ? 'Good. Tighten your range: stop just outside the partner, then kick.'
          : 'Excellent accuracy.';
  const kind = a.kind === 'practice' ? 'Practice' : a.kind === 'challenge' ? 'Challenge' : 'Drill';
  return (
    <div className="overlay match-panel" role="dialog" aria-modal="true" aria-label="Training summary" data-testid="training-summary">
      <div className="panel-col">
        <p className="context">
          Training · {kind} · {a.title}
        </p>
        <h1 className="title">{a.kind === 'practice' ? 'Practice summary' : r.completed ? 'Complete' : "Time's up"}</h1>
        <div className="panel-scroll">
          <dl className="facts results">
            <div>
              <dt>Techniques</dt>
              <dd>{r.attempts}</dd>
            </div>
            <div>
              <dt>Valid hits</dt>
              <dd>{r.hits}</dd>
            </div>
            <div>
              <dt>Accuracy</dt>
              <dd>{pct(r.accuracy)}</dd>
            </div>
            <div>
              <dt>Best combo</dt>
              <dd>{r.bestCombo}</dd>
            </div>
            {r.time !== null && (
              <div>
                <dt>Time</dt>
                <dd>{r.time.toFixed(1)} s</dd>
              </div>
            )}
            {rec && (
              <div>
                <dt>Best accuracy</dt>
                <dd>{pct(rec.bestAccuracy)}</dd>
              </div>
            )}
          </dl>
          <p className="body-copy">{tip}</p>
          <PromotionNote />
          {nb && <h2 className="group-label">Toward {nb} belt</h2>}
          <BeltRequirements progress={progress} />
        </div>
        <div className="actions">
          <PrimaryButton
            hint="Enter"
            autoFocus
            testid="retry-activity"
            onClick={() => {
              clearPromotion();
              // The summary shows while a result is stored: clear it, or it stays over the new attempt.
              useGameStore.setState({ trainingResult: null, trainingHud: null });
              session.rematch();
            }}
          >
            Retry
          </PrimaryButton>
          <div className="foot-row">
            {next && (
              <QuietButton onClick={() => startTraining(next.id)} testid="next-activity">
                Next: {next.title}
              </QuietButton>
            )}
            <QuietButton
              onClick={() => {
                toMenu();
                useGameStore.getState().setMenuPanel('training');
              }}
            >
              Training menu
            </QuietButton>
            <WatchReplay onWatch={() => useReplay.getState().open({ kind: 'match' })} />
            <QuietButton onClick={toMenu}>Main menu</QuietButton>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Phase 15 results (handoff §7): the same ink column; facts, outcomes, one next step, no belt block. */
function AdvancedSummary({ session }: { session: GameSession }) {
  const r = useGameStore((s) => s.trainingResult)!;
  const progress = useGameStore((s) => s.progress);
  const startTraining = useGameStore((s) => s.startTraining);
  const toMenu = useGameStore((s) => s.toMenu);
  const a = activityById(r.activity);
  const id = a.id as DrillId;
  const tier = (parseTier(r.activity) ?? 1) as Tier;
  const spec = TIERS[id][tier];
  const passed = r.completed;
  const rec = progress.records[r.activity];
  const counts = outcomeCounts(id, r.outcomes);
  const advIdx = ADVANCED_ACTIVITIES.findIndex((x) => x.id === id);
  const nextDrill = ADVANCED_ACTIVITIES[advIdx + 1];
  const retry = () => {
    useGameStore.setState({ trainingResult: null, trainingHud: null });
    session.rematch();
  };
  const trainingMenu = () => {
    toMenu();
    useGameStore.getState().setMenuPanel('training');
  };
  const go = (key: string) => startTraining(key);
  // Title and primary action (§7.2).
  let primary: [string, () => void, string];
  if (!passed) primary = ['Retry', retry, 'retry-activity'];
  else if (tier < 3) primary = [`Next: ${TIER_NAME[(tier + 1) as Tier]}`, () => go(tierKey(id, (tier + 1) as Tier)), 'next-tier'];
  else if (nextDrill) primary = [`Next drill: ${nextDrill.title}`, () => go(tierKey(nextDrill.id, recommendedTier(progress, nextDrill.id))), 'next-drill'];
  else primary = ['Training menu', trainingMenu, 'training-menu'];
  // [label, short label (phone landscape), value, sub-line, short sub-line]
  const median = r.medianMs !== undefined ? `${Math.round(r.medianMs)} ms` : '—';
  const passes = `${r.hits} of ${spec.attempts}`;
  const facts: [string, string, string, string, string][] = [['Score', 'Score', String(r.score), 'out of 100', 'of 100']];
  if (id === 'find-opening') {
    facts.push(['Clean openings', 'Openings', passes, `pass mark ${spec.pass}`, `pass ${spec.pass}`]);
    facts.push(['Sharp', 'Sharp', String(r.outcomes?.sharp ?? 0), 'first half of the window', 'early half']);
  } else if (id === 'react-defend') {
    facts.push(['Reads', 'Reads', passes, `pass mark ${spec.pass}`, `pass ${spec.pass}`]);
    facts.push(['Median reaction', 'Reaction', median, 'from the tell', 'median']);
  } else {
    facts.push(['Counters', 'Counters', passes, `pass mark ${spec.pass}`, `pass ${spec.pass}`]);
    facts.push(['Median counter gap', 'Counter gap', median, 'after you could move', 'median']);
  }
  const bestSub = passed && rec?.completions === 1 ? 'first pass' : rec && rec.bestScore > r.score ? 'earlier run' : 'this run';
  facts.push([`Best at ${TIER_NAME[tier]}`, 'Best', String(rec?.bestScore ?? r.score), bestSub, TIER_NAME[tier]]);
  return (
    <div className="overlay match-panel adv-results" role="dialog" aria-modal="true" aria-label="Training results" data-testid="training-summary">
      <div className="panel-col">
        <div className="adv-main">
          <p className="context">
            Training · Advanced · {a.title} · {TIER_NAME[tier]}
          </p>
          <h1 className="title" data-testid="adv-result-title">
            {passed ? 'Passed' : 'Not yet'}
          </h1>
          <div className="panel-scroll">
            <dl className="facts results adv-facts">
              {facts.map(([k, short, v, sub, shortSub]) => (
                <div key={k}>
                  <dt>
                    <span className="long">{k}</span>
                    <span className="short">
                      {short}
                    </span>
                  </dt>
                  <dd>{v}</dd>
                  <dd className="sub">
                    <span className="long">{sub}</span>
                    <span className="short">
                      {shortSub}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            {counts.length > 0 && (
              <>
                <h2 className="group-label">Outcomes</h2>
                <p className="adv-outcomes" data-testid="adv-outcomes">
                  {counts.map(([label, n]) => (
                    <span key={label}>
                      {label} <b>{n}</b>
                    </span>
                  ))}
                </p>
              </>
            )}
            <h2 className="group-label">Next step</h2>
            <p className="body-copy" data-testid="adv-next-step">
              {nextStepLine(id, r.outcomes, tier)}
            </p>
            <p className="caption adv-progress-line">Advanced training · {advancedCounts(progress)}</p>
          </div>
        </div>
        <div className="actions">
          <PrimaryButton hint="Enter" autoFocus testid={primary[2]} onClick={primary[1]}>
            {primary[0]}
          </PrimaryButton>
          <div className="foot-row">
            {passed && <QuietButton onClick={retry} testid="retry-activity">Retry</QuietButton>}
            {!passed && tier > 1 && (
              <QuietButton onClick={() => go(tierKey(id, (tier - 1) as Tier))} testid="lower-tier">
                Try {TIER_NAME[(tier - 1) as Tier]}
              </QuietButton>
            )}
            {primary[2] !== 'training-menu' && <QuietButton onClick={trainingMenu}>Training menu</QuietButton>}
            <WatchReplay onWatch={() => useReplay.getState().open({ kind: 'match' })} />
            {!(passed && tier === 3) && <QuietButton onClick={toMenu}>Main menu</QuietButton>}
          </div>
        </div>
      </div>
    </div>
  );
}
