import { useEffect, useState } from 'react';
import { ACHIEVEMENT_GROUPS, ACHIEVEMENTS, type AchievementDef, type AchievementInput, landedTotal } from '../../game/profile/achievements';
import { maskEmail } from '../../game/profile/ids';
import { isUser } from '../../game/profile/local';
import { MASTERY, MASTERY_ORDER, masteryOf, TECHNIQUE_NAME } from '../../game/profile/mastery';
import { profile } from '../../game/profile/profile';
import { ago } from '../../game/profile/status';
import { BELT_ORDER, BELT_REQUIREMENTS, nextBelt } from '../../game/progress/progress';
import { CHARACTERS } from '../../game/render/characterFactory';
import { RESULT_NAME } from '../../game/tournament/tournament';
import { activityById, ADVANCED_ACTIVITIES, advancedProgress, CORE_ACTIVITIES } from '../../game/training/activities';
import { type MenuPanel, useGameStore } from '../../store/useGameStore';
import { useAccount } from '../../store/useAccount';
import { useTournament } from '../../store/useTournament';
import { BeltMarker, GroupLabel, Hints, QuietButton, ScreenShell } from '../kit';
import { SaveStatus } from '../SaveStatus';
import { type SectionDef, SectionTabs } from './SectionTabs';
import './progress.css';

/**
 * Progress (handoff §4.2): was “Belt progression”. Five sections; the save
 * status sits in the identity row and the Overview's save block. Loaded
 * lazily, so the guest startup bundle doesn't carry it.
 */
type Section = 'overview' | 'belts' | 'stats' | 'achievements' | 'techniques';
const SECTIONS: SectionDef<Section>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'belts', label: 'Belts' },
  { id: 'stats', label: 'Statistics', short: 'Stats' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'techniques', label: 'Techniques' },
];

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Parse a requirement status like "2/4" into a fraction for the bar. */
function fraction(status: string, done: boolean) {
  if (done) return 1;
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(status);
  return m ? Number(m[1]) / Number(m[2]) : 0;
}

function useProfileView() {
  // Re-render on any profile change (records, sync, sign-in).
  const [, bump] = useState(0);
  useEffect(() => profile().subscribe(() => bump((n) => n + 1)), []);
  return profile().view;
}

export default function ProgressScreen({ onBack, go }: { onBack(): void; go(p: MenuPanel): void }) {
  const [section, setSection] = useState<Section>('overview');
  const progress = useGameStore((s) => s.progress);
  const tsave = useTournament((s) => s.save);
  const acct = useAccount();
  const view = useProfileView();
  const c = CHARACTERS[progress.fighter];
  const input: AchievementInput = { progress: view.progress, totals: tsave.totals, stats: view.stats };
  const started = progress.completed.length > 0 || Object.keys(progress.records).length > 0;
  // The one-off status line stays until the player leaves the screen.
  useEffect(() => () => useAccount.getState().setStatusLine(null), []);
  const footer =
    section === 'belts' ? (
      <div className="foot-row">
        <QuietButton onClick={() => go('training')}>Go to training</QuietButton>
        <ResetButton connected={isUser(acct.owner.owner)} />
      </div>
    ) : (
      <div className="progress-foot">
        <QuietButton onClick={() => go('training')} testid="progress-training">
          {started ? 'Go to training' : 'Start training'}
        </QuietButton>
        <Hints
          items={[
            ['←→', 'Section'],
            ['Esc', 'Back'],
          ]}
        />
      </div>
    );
  return (
    <ScreenShell title="Progress" titleId="t-progress" onBack={onBack} className="wide progress-screen" footer={footer}>
      <p className="identity" data-testid="progress-identity">
        <strong>{c.name}</strong>
        <BeltMarker belt={progress.belt} />
        <span className="sep" aria-hidden>
          ·
        </span>
        <SaveStatus status={acct.status} />
      </p>
      {acct.statusLine && (
        <p className={`status-line ${acct.statusLine.warn ? 'warn' : ''}`} role="status" data-testid="status-line">
          {acct.statusLine.text}
        </p>
      )}
      <SectionTabs<Section> sections={SECTIONS} value={section} onChange={setSection} label="Progress sections" idPrefix="progress" />
      <div className="section-panel" role="tabpanel" id={`progress-panel-${section}`} aria-labelledby={`progress-tab-${section}`} data-testid={`panel-${section}`}>
        {section === 'overview' && <Overview input={input} go={go} />}
        {section === 'belts' && <Belts />}
        {section === 'stats' && <Statistics input={input} />}
        {section === 'achievements' && <Achievements input={input} earned={view.earned} />}
        {section === 'techniques' && <Techniques input={input} />}
      </div>
    </ScreenShell>
  );
}

function ResetButton({ connected }: { connected: boolean }) {
  const reset = useGameStore((s) => s.resetProgress);
  return (
    <QuietButton
      className="danger"
      onClick={() => {
        // Only the current owner's profile; when connected it is a progress.reset event, so other devices reset too.
        const q = connected ? 'Reset belt, records and match history on this device and in your account?' : 'Reset belt, records and match history? Your fighter choice and settings are kept.';
        if (confirm(q)) reset();
      }}
    >
      Reset progress
    </QuietButton>
  );
}

/* ── Overview ──────────────────────────────────────────────────────── */
function Numeral({ label, value, sub, testid }: { label: string; value: string; sub: string; testid: string }) {
  return (
    <div className="numeral" data-testid={testid}>
      <dt>{label}</dt>
      <dd>
        <span className="n">{value}</span>
        <span className="sub">{sub}</span>
      </dd>
    </div>
  );
}

function Overview({ input, go }: { input: AchievementInput; go(p: MenuPanel): void }) {
  const p = input.progress;
  const t = input.totals;
  const done = CORE_ACTIVITIES.filter((a) => p.completed.includes(a.id)).length;
  const earned = ACHIEVEMENTS.filter((a) => a.measure(input).value >= a.measure(input).goal).length;
  const adv = advancedProgress(p);
  const nb = nextBelt(p.belt);
  const reqs = nb ? BELT_REQUIREMENTS[nb] : [];
  const full = { ...p, fighter: 'jae' as const };
  return (
    <div className="overview">
      <div className="ov-main">
        <dl className="numerals">
          <Numeral testid="num-matches" label="Matches" value={String(p.matches.played)} sub={p.matches.played ? `${p.matches.won} won · ${pct(p.matches.won, p.matches.played)}` : 'Your first match is one tap away'} />
          <Numeral testid="num-training" label="Training" value={`${done} / ${CORE_ACTIVITIES.length}`} sub="activities completed" />
          <Numeral testid="num-titles" label="Championships" value={String(t.titles)} sub={t.entered ? `from ${t.entered} Open${t.entered === 1 ? '' : 's'}` : 'No Opens yet'} />
          <Numeral testid="num-achievements" label="Achievements" value={`${earned} / ${ACHIEVEMENTS.length}`} sub="earned" />
        </dl>
        <section className="ov-advanced" aria-label="Advanced training" data-testid="advanced-progress">
          <GroupLabel>Advanced training</GroupLabel>
          <dl className="stat-rows">
            <Row label="Drills completed" value={`${adv.drills} / ${ADVANCED_ACTIVITIES.length}`} />
            <Row label="Tiers passed" value={`${adv.tiers} / ${ADVANCED_ACTIVITIES.length * 3}`} />
          </dl>
          <p className="caption">Separate from belts and the core nine. Passing Steady completes a drill.</p>
        </section>
        <GroupLabel>{nb ? `Next milestone · ${cap(nb)} belt` : 'Every milestone complete'}</GroupLabel>
        {nb && (
          <ul className="milestone" data-testid="next-milestone">
            {reqs.map((r) => {
              const ok = r.done(full);
              const st = r.status(full);
              return (
                <li key={r.id} className={ok ? 'ok' : ''}>
                  <span className="req-label">{r.label}</span>
                  <span className="req-status">{ok ? 'Done' : st}</span>
                  <span className="bar" aria-hidden>
                    <i style={{ width: `${fraction(st, ok) * 100}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <SaveBlock go={go} />
    </div>
  );
}

export function SaveBlock({ go }: { go(p: MenuPanel): void }) {
  const a = useAccount();
  const signedIn = isUser(a.owner.owner);
  const pending = a.facts.queue;
  return (
    <aside className="save-block" aria-label="Saving" data-testid="save-block">
      <SaveStatus status={a.status} suffix={signedIn && a.status === 'synced' ? ago(a.lastSyncedAt) : undefined} testid="save-block-status" />
      {!signedIn ? (
        <>
          <p className="save-copy">Connect an account to keep your belt, records and achievements on any device. Nothing changes in the game, and you can keep playing as a guest.</p>
          <QuietButton onClick={() => go('connect')} testid="save-my-progress">
            Save my progress →
          </QuietButton>
        </>
      ) : (
        <>
          {a.facts.expired ? (
            <p className="save-copy">Sign in again to sync your progress.</p>
          ) : a.status === 'failed' ? (
            <p className="save-copy">
              The save service didn’t respond. Your progress is safe on this device; we’ll keep trying.
              {pending > 0 && <span className="muted"> · {pending} change{pending === 1 ? '' : 's'} waiting</span>}
            </p>
          ) : !a.facts.online ? (
            <p className="save-copy">
              You’re offline. Your progress is saved on this device and will sync when you’re back online.
              {a.lastSyncedAt && <span className="muted"> · last synced {ago(a.lastSyncedAt)}</span>}
            </p>
          ) : null}
          <p className="save-who">
            {a.owner.email ? maskEmail(a.owner.email) : ''}
            {a.owner.method && <span className="muted"> · {a.owner.method === 'google' ? 'Google' : 'Email code'}</span>}
          </p>
          <div className="foot-row">
            {a.facts.expired ? (
              <QuietButton onClick={() => go('connect')} testid="sign-in-again">
                Sign in again
              </QuietButton>
            ) : (
              a.status === 'failed' && (
                <QuietButton onClick={() => a.retryNow()} testid="retry-now">
                  Retry now
                </QuietButton>
              )
            )}
            <QuietButton onClick={() => go('account')} testid="open-account">
              Account
            </QuietButton>
          </div>
        </>
      )}
    </aside>
  );
}

/* ── Belts (the existing content, unchanged) ───────────────────────── */
function Belts() {
  const progress = useGameStore((s) => s.progress);
  const idx = BELT_ORDER.indexOf(progress.belt);
  return (
    <>
      <ol className="belt-ladder" aria-label="Belts">
        {BELT_ORDER.map((b, i) => {
          const state = i < idx ? 'earned' : i === idx ? 'current' : i === idx + 1 ? 'next' : 'locked';
          const reqs = i > 0 ? BELT_REQUIREMENTS[b as 'yellow' | 'green'] : [];
          return (
            <li key={b} className={state} aria-current={state === 'current' ? 'step' : undefined}>
              <BeltMarker belt={b} label={false} className="big" />
              <div className="belt-text">
                <span className="name">{cap(b)} belt</span>
                <span className="desc">
                  {state === 'earned' ? 'Earned' : state === 'current' ? 'Current belt' : state === 'next' ? 'Next milestone' : `Locked — reach ${BELT_ORDER[i - 1]} belt first`}
                </span>
                {state === 'next' && (
                  <ul className="reqs" data-testid="belt-reqs">
                    {reqs.map((r) => {
                      const ok = r.done(progress);
                      const st = r.status(progress);
                      return (
                        <li key={r.id} className={ok ? 'ok' : ''}>
                          <span className="req-label">{r.label}</span>
                          <span className="req-status">{ok ? 'Done' : st}</span>
                          <span className="bar" aria-hidden>
                            <i style={{ width: `${fraction(st, ok) * 100}%` }} />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="caption">Belts are gameplay milestones inspired by Taekwondo training, not an official grading.</p>
    </>
  );
}

/* ── Statistics ────────────────────────────────────────────────────── */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Statistics({ input }: { input: AchievementInput }) {
  const p = input.progress;
  const m = p.matches;
  // Core activities only: advanced per-tier records ('<id>/<tier>') don't report accuracy.
  const best = Object.entries(p.records).filter(([id]) => !id.includes('/')).reduce<{ id: string; acc: number } | null>((b, [id, r]) => (r.bestAccuracy > (b?.acc ?? 0) ? { id, acc: r.bestAccuracy } : b), null);
  const completions = Object.values(p.records).reduce((n, r) => n + r.completions, 0);
  const landedTraining = Object.values(p.landed).reduce<number>((n, v) => n + (v ?? 0), 0);
  return (
    <div className="stats-cols" data-testid="stats">
      <div>
        <GroupLabel>Sparring</GroupLabel>
        <dl className="stat-rows">
          <Row label="Matches played" value={String(m.played)} />
          <Row label="Matches won" value={String(m.won)} />
          <Row label="Win rate" value={m.played >= 1 ? pct(m.won, m.played) : '—'} />
          <Row label="Wins v White belt" value={String(m.wins.easy)} />
          <Row label="Wins v Red belt" value={String(m.wins.normal)} />
          <Row label="Wins v Black belt" value={String(m.wins.hard)} />
          <Row label="Wins against friends" value={String(m.friendWins)} />
        </dl>
        <GroupLabel>Counting from this update</GroupLabel>
        <dl className="stat-rows new" data-testid="stats-new">
          <Row label="Knockouts" value={String(input.stats.knockouts)} />
          <Row label="Head kicks landed in matches" value={String(input.stats.headKicks)} />
          <Row label="Counters landed" value={String(input.stats.counters)} />
        </dl>
        <p className="caption">DOJANG didn’t record these before, so they start at zero today.</p>
      </div>
      <div>
        <GroupLabel>Training</GroupLabel>
        <dl className="stat-rows">
          <Row label="Activities completed" value={`${CORE_ACTIVITIES.filter((a) => p.completed.includes(a.id)).length} of ${CORE_ACTIVITIES.length}`} />
          <Row label="Completions, all activities" value={String(completions)} />
          <Row label="Best accuracy" value={best ? `${Math.round(best.acc * 100)}% · ${activityById(best.id).title}` : '—'} />
          <Row label="Techniques landed in training" value={String(landedTraining)} />
        </dl>
        <GroupLabel>The Dojang Open</GroupLabel>
        <dl className="stat-rows">
          <Row label="Opens entered" value={String(input.totals.entered)} />
          <Row label="Championships" value={String(input.totals.titles)} />
          <Row label="Best result" value={input.totals.best ? RESULT_NAME[input.totals.best] : '—'} />
        </dl>
      </div>
    </div>
  );
}

/* ── Achievements ──────────────────────────────────────────────────── */
function AchievementRow({ def, input, date }: { def: AchievementDef; input: AchievementInput; date: string | null | undefined }) {
  const m = def.measure(input);
  const done = m.value >= m.goal;
  const frac = Math.max(0, Math.min(1, m.value / m.goal));
  const counting = !done && !def.retroactive && m.value === 0;
  const showCount = !done && !counting && (m.goal > 1 || m.percent);
  const state = done ? 'done' : showCount && m.value > 0 ? 'partial' : 'todo';
  return (
    <li className={`ach-row ${state}`} data-testid={`ach-${def.id}`} data-state={state}>
      <span className="ach-mark" aria-hidden style={state === 'partial' ? { ['--frac' as string]: `${frac * 360}deg` } : undefined} />
      <span className="ach-text">
        <span className="name">{def.name}</span>
        <span className="desc">{def.description}</span>
      </span>
      <span className="ach-aside">
        {done ? (
          <span className="when">{date ? `Earned ${fmtDate(date)}` : 'Earned before this update'}</span>
        ) : counting ? (
          <span className="when">Counting from this update</span>
        ) : showCount ? (
          <>
            <span className="count">{m.percent ? `${m.value}%` : `${m.value} / ${m.goal}`}</span>
            <span className="bar" aria-hidden>
              <i style={{ width: `${frac * 100}%` }} />
            </span>
          </>
        ) : (
          <span className="sr-only">Not yet</span>
        )}
      </span>
    </li>
  );
}

function Achievements({ input, earned }: { input: AchievementInput; earned: Record<string, string | null> }) {
  const n = ACHIEVEMENTS.filter((a) => a.measure(input).value >= a.measure(input).goal).length;
  const col = (groups: string[]) =>
    groups.map((g) => (
      <section key={g}>
        <GroupLabel>{g}</GroupLabel>
        <ul className="ach-list">
          {ACHIEVEMENTS.filter((a) => a.group === g).map((a) => (
            <AchievementRow key={a.id} def={a} input={input} date={earned[a.id]} />
          ))}
        </ul>
      </section>
    ));
  return (
    <>
      <p className="lead-line" data-testid="ach-summary">
        {n} of {ACHIEVEMENTS.length} earned · personal milestones only: no points, streaks or rankings.
      </p>
      <div className="ach-cols">
        <div>{col(ACHIEVEMENT_GROUPS.slice(0, 2))}</div>
        <div>{col(ACHIEVEMENT_GROUPS.slice(2))}</div>
      </div>
    </>
  );
}

/* ── Techniques ────────────────────────────────────────────────────── */
function Techniques({ input }: { input: AchievementInput }) {
  const rows = MASTERY_ORDER.map((k, i) => ({ k, i, landed: landedTotal(input, k) })).sort((a, b) => b.landed - a.landed || a.i - b.i);
  const L = MASTERY.levels;
  return (
    <>
      <p className="lead-line">Mastery grows with every clean technique you land. Training counts from your first session; matches count from this update. Levels are personal milestones, not gradings, and don’t change how a technique works.</p>
      <table className="mastery" data-testid="mastery">
        <thead>
          <tr>
            <th scope="col">Technique</th>
            <th scope="col">Level</th>
            <th scope="col" className="num">
              Landed
            </th>
            <th scope="col">Next</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ k, landed }) => {
            const ms = masteryOf(landed);
            return (
              <tr key={k} data-testid={`mastery-${k}`}>
                <th scope="row">{TECHNIQUE_NAME[k] ?? k}</th>
                <td>
                  <span className="segs" aria-hidden>
                    {L.map((_, i) => (
                      <i key={i} className={i <= ms.level ? 'on' : ''} />
                    ))}
                  </span>
                  <span className="level">{ms.name}</span>
                </td>
                <td className="num">{landed}</td>
                <td className="next">{ms.toNext === null ? 'Top level' : `${ms.toNext} to ${ms.nextName}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="caption">Levels: Learning · Practised at 25 · Confident at 100 · Mastered at 250 landed. New techniques appear here when DOJANG adds them.</p>
    </>
  );
}
