/**
 * Phase 15 training selection: the Advanced training group, its tier control
 * and the detail copy (design handoff §4). The tier control lives in the
 * detail column on desktop and in phone landscape, and inside the expanded
 * drill row everywhere else.
 */
import { type KeyboardEvent, useState, useSyncExternalStore } from 'react';
import type { Progress } from '../game/progress/progress';
import { ADVANCED_ACTIVITIES, advancedProgress, recommendedTier } from '../game/training/activities';
import { bestAt, goalText, GUARD_RULE, OBJECTIVE, passedPhrase, recommendedLine, rowProgress, SHORT_BRIEF, tierPassed, tierStatus, timingFact } from '../game/training/advancedCopy';
import { type DrillId, type Tier, TIER_NAME, TIERS_LIST } from '../game/training/partner';
import { GroupLabel, OptionRow, Segmented } from './kit';

/** Where the tier control goes: the detail column on desktop and in phone landscape. */
export const TIER_IN_DETAIL = '(min-width: 1180px) and (min-height: 600px), (max-height: 500px) and (orientation: landscape)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.(query);
      mq?.addEventListener('change', cb);
      return () => mq?.removeEventListener('change', cb);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}

/* The last tier chosen per drill, remembered on this device. */
const TIER_KEY = 'dojang.advancedTier.v1';
function loadChoices(): Record<string, Tier> {
  try {
    const raw = JSON.parse(localStorage.getItem(TIER_KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, Tier> = {};
    for (const [k, v] of Object.entries(raw)) if (v === 1 || v === 2 || v === 3) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Per-drill tier state: the remembered choice, else the recommended tier. */
export function useTierChoices(progress: Progress) {
  const [choices, setChoices] = useState(loadChoices);
  const tierOf = (id: string): Tier => choices[id] ?? recommendedTier(progress, id);
  const pick = (id: string, t: Tier) => {
    const next = { ...choices, [id]: t };
    setChoices(next);
    try {
      localStorage.setItem(TIER_KEY, JSON.stringify(next));
    } catch {
      /* private mode: remembered for this visit only */
    }
  };
  return { tierOf, pick };
}

const cycle = (t: Tier, d: number): Tier => TIERS_LIST[(TIERS_LIST.indexOf(t) + d + 3) % 3];

export function advancedCounts(p: Progress): string {
  const { drills, tiers } = advancedProgress(p);
  return `${drills} of 3 drills · ${tiers} of 9 tiers`;
}

function TierControl({ id, tier, onPick }: { id: DrillId; tier: Tier; onPick(t: Tier): void }) {
  return (
    <div className="tier-control">
      <Segmented<Tier> label="Tier" value={tier} onChange={onPick} options={TIERS_LIST.map((t) => [t, TIER_NAME[t]])} testid={`tier-${id}`} />
    </div>
  );
}

/** “Recommended · read 8 of 10 to pass · best —” (expanded row and landscape). */
function CompactLine({ p, id, tier }: { p: Progress; id: DrillId; tier: Tier }) {
  const best = bestAt(p, id, tier);
  const goal = goalText(id, tier);
  return (
    <p className="tier-line" aria-live="polite" data-testid="tier-line">
      {tierStatus(p, id, tier)} · {goal[0].toLowerCase() + goal.slice(1)}
      <span className="to-pass"> to pass</span> · best {best ?? '—'}
    </p>
  );
}

export function AdvancedGroup({
  progress,
  sel,
  onSelect,
  tierOf,
  pick,
  inDetail,
}: {
  progress: Progress;
  sel: string;
  onSelect(id: string): void;
  tierOf(id: string): Tier;
  pick(id: string, t: Tier): void;
  inDetail: boolean;
}) {
  // ← / → on a drill row change its tier (and the gamepad D-pad, which sends the same keys).
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = e.target as HTMLInputElement;
    if (el.tagName !== 'INPUT' || el.type !== 'radio' || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const id = el.value;
    if (sel !== id) onSelect(id);
    pick(id, cycle(tierOf(id), e.key === 'ArrowRight' ? 1 : -1));
  };
  return (
    <div className="adv-group" data-testid="advanced-group">
      <div className="group-head">
        <GroupLabel>Advanced training</GroupLabel>
        <span className="group-count" data-testid="advanced-counts">
          {advancedCounts(progress)}
        </span>
      </div>
      <div className="option-group advanced" role="group" aria-label="Advanced training" onKeyDown={onKey}>
        {ADVANCED_ACTIVITIES.map((x) => {
          const id = x.id as DrillId;
          const on = sel === id;
          const open = on && !inDetail;
          const phrase = passedPhrase(progress, id);
          return (
            <div key={id} className={`adv-item ${on ? 'on' : ''} ${open ? 'open' : ''}`}>
              <OptionRow
                group="activity"
                name={id}
                checked={on}
                onSelect={() => onSelect(id)}
                title={x.title}
                description={
                  <>
                    <span className="adv-desc">
                      {x.brief}
                      {phrase && ` · ${phrase}`}
                    </span>
                    <span className="adv-progress">{rowProgress(progress, id)}</span>
                  </>
                }
                testid={`activity-${id}`}
              />
              {open && (
                <div className="adv-expand">
                  <TierControl id={id} tier={tierOf(id)} onPick={(t) => pick(id, t)} />
                  <CompactLine p={progress} id={id} tier={tierOf(id)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Desktop detail column: Objective, Tier, recommended line, facts and the guard rule. Phone landscape: the compact form. */
export function AdvancedDetail({ progress, id, tier, onPick }: { progress: Progress; id: DrillId; tier: Tier; onPick(t: Tier): void }) {
  const [tLabel, tValue] = timingFact(id, tier);
  const best = bestAt(progress, id, tier);
  return (
    <div className="adv-detail" data-testid="advanced-detail">
      <div className="wide-only">
        <GroupLabel>Objective</GroupLabel>
        <p className="body-copy strong">{OBJECTIVE[id]}</p>
      </div>
      <GroupLabel>Tier</GroupLabel>
      <TierControl id={id} tier={tier} onPick={onPick} />
      <div className="wide-only">
        <p className="tier-rec" aria-live="polite" data-testid="tier-rec">
          {recommendedLine(progress, id, tier)}
        </p>
        <dl className="facts">
          <div>
            <dt>Goal</dt>
            <dd>{goalText(id, tier)}</dd>
          </div>
          <div>
            <dt>{tLabel}</dt>
            <dd>{tValue}</dd>
          </div>
          <div>
            <dt>Best</dt>
            <dd>{best ?? '—'}</dd>
            {!tierPassed(progress, id, tier) && <dd className="sub">Not yet passed</dd>}
          </div>
        </dl>
        <p className="caption">{GUARD_RULE}</p>
      </div>
      <div className="landscape-only">
        <CompactLine p={progress} id={id} tier={tier} />
        <p className="body-copy">{SHORT_BRIEF[id]}</p>
      </div>
    </div>
  );
}
