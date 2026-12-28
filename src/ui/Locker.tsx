import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import { audio } from '../game/audio/AudioEngine';
import { type Loadout, type Option, REWARDS, rewardOf, type Slot } from '../game/cosmetics/catalogue';
import { defaultLoadout, effectiveLoadout, isUnlocked, optionsFor, PRESET_SLOTS, sameLook } from '../game/cosmetics/wardrobe';
import { CHARACTERS, type CharacterId } from '../game/render/characterFactory';
import { useGameStore } from '../store/useGameStore';
import { useLockerPreview, useWardrobe } from '../store/useWardrobe';
import { BeltMarker, GroupLabel, Hints, PrimaryButton, QuietButton, ScreenShell, Segmented } from './kit';

/**
 * Customize (Phase 17A): the selected fighter's look, live on the menu
 * stage behind the panel (the same MenuStage, character build and lighting
 * as Choose fighter). Every change is worn at once and saved for this
 * owner; presets keep up to three looks per fighter. Cosmetic only.
 */
type Tab = 'hair' | 'dobok' | 'gear' | 'presets' | 'rewards';

const TABS: [Tab, string][] = [
  ['hair', 'Hair'],
  ['dobok', 'Dobok'],
  ['gear', 'Gear'],
  ['presets', 'Presets'],
  ['rewards', 'Rewards'],
];

const SLOT_LABEL: Record<Slot, string> = {
  hairStyle: 'Style',
  hairBack: 'Tied back',
  hairColor: 'Colour',
  facial: 'Facial hair',
  dobok: 'Dobok',
  trim: 'Trim',
  headgear: 'Headgear',
  gloves: 'Gloves',
  feet: 'Foot protectors',
};

const TAB_SLOTS: Record<'hair' | 'dobok' | 'gear', Slot[]> = {
  hair: ['hairStyle', 'hairBack', 'hairColor', 'facial'],
  dobok: ['dobok', 'trim'],
  gear: ['headgear', 'gloves', 'feet'],
};

/** A wrapping radio group of chips (the Segmented pattern; arrows move, locked chips are skipped). */
function Chips({ slot, options, value, unlocked, onChange }: { slot: Slot; options: Option[]; value: string; unlocked: ReturnType<typeof useWardrobe.getState>['unlocked']; onChange(v: string): void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const open = options.map((o) => isUnlocked(o, unlocked));
  const idx = Math.max(0, options.findIndex((o) => o.id === value));
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    for (let k = 1; k <= options.length; k++) {
      const n = (idx + d * k + options.length * k) % options.length;
      if (!open[n]) continue;
      onChange(options[n].id);
      refs.current[n]?.focus();
      return;
    }
  };
  const locked = options.find((o) => !isUnlocked(o, unlocked));
  return (
    <div className="locker-slot">
      <GroupLabel>{SLOT_LABEL[slot]}</GroupLabel>
      <div className="chips" role="radiogroup" aria-label={SLOT_LABEL[slot]} onKeyDown={onKey} data-testid={`slot-${slot}`}>
        {options.map((o, i) => {
          const can = open[i];
          return (
            <button
              key={o.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={o.id === value}
              aria-disabled={!can}
              tabIndex={o.id === value ? 0 : -1}
              className={`chip ${o.id === value ? 'on' : ''} ${can ? '' : 'locked'}`}
              title={can ? o.label : `${o.label}: ${rewardOf(o.reward!).how}`}
              onClick={() => {
                if (!can) return;
                audio.click();
                onChange(o.id);
              }}
              data-testid={`opt-${slot}-${o.id}`}
            >
              {o.swatch && <i className="sw" style={{ background: o.swatch }} aria-hidden />}
              <span>{o.label}</span>
              {!can && (
                <>
                  <svg className="lock" width="10" height="12" viewBox="0 0 10 12" aria-hidden>
                    <path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                    <rect x="1" y="5" width="8" height="6.2" rx="1" fill="currentColor" />
                  </svg>
                  <span className="sr-only"> (locked: {rewardOf(o.reward!).how})</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {locked && !isUnlocked(locked, unlocked) && (
        <p className="caption locked-note">
          {locked.label}: {rewardOf(locked.reward!).how.toLowerCase()} to unlock.
        </p>
      )}
    </div>
  );
}

function Presets({ id, look }: { id: CharacterId; look: Loadout }) {
  const presets = useWardrobe((s) => s.wardrobe.presets[id]);
  const unlocked = useWardrobe((s) => s.unlocked);
  const { equip, savePreset, deletePreset } = useWardrobe.getState();
  return (
    <ol className="presets" data-testid="presets">
      {Array.from({ length: PRESET_SLOTS }, (_, i) => {
        const p = presets?.[i] ?? null;
        const worn = p ? sameLook(effectiveLoadout(id, p.look, unlocked), look) : false;
        return (
          <li key={i} className={worn ? 'worn' : ''} data-testid={`preset-${i}`}>
            <span className="name">{p ? p.name : `Empty slot ${i + 1}`}</span>
            <span className="state">{worn ? 'Wearing' : ''}</span>
            <span className="actions">
              {p && !worn && (
                <QuietButton onClick={() => equip(id, p.look)} testid={`preset-equip-${i}`}>
                  Equip
                </QuietButton>
              )}
              <QuietButton onClick={() => savePreset(id, i, p?.name ?? `Preset ${i + 1}`, look)} testid={`preset-save-${i}`}>
                {p ? 'Save over' : 'Save current look'}
              </QuietButton>
              {p && (
                <QuietButton className="danger" onClick={() => deletePreset(id, i)} testid={`preset-delete-${i}`}>
                  Delete
                </QuietButton>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Rewards() {
  const unlocked = useWardrobe((s) => s.unlocked);
  return (
    <ul className="rewards" data-testid="rewards">
      {REWARDS.map((r) => {
        const got = unlocked.has(r.id);
        return (
          <li key={r.id} className={got ? 'earned' : 'locked'} data-testid={`reward-${r.id}`}>
            <span className="name">{r.item}</span>
            <span className="how">
              {r.source} · {got ? 'Earned' : r.how}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Drag anywhere off the panel (or use the turn buttons) to turn the fighter; the stage reads the angle each frame. */
function useTurn() {
  const drag = useRef<{ x: number; yaw: number } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, yaw: useLockerPreview.getState().yaw };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    useLockerPreview.getState().setYaw(drag.current.yaw + (e.clientX - drag.current.x) * 0.012);
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
}

export function Locker({ onBack }: { onBack(): void }) {
  const id = useGameStore((s) => s.progress.fighter);
  const belt = useGameStore((s) => s.progress.belt);
  const wardrobe = useWardrobe((s) => s.wardrobe);
  const unlocked = useWardrobe((s) => s.unlocked);
  const look = effectiveLoadout(id, wardrobe.equipped[id], unlocked);
  const headgear = useLockerPreview((s) => s.headgear);
  const [tab, setTab] = useState<Tab>('hair');
  const c = CHARACTERS[id];
  const set = (slot: Slot, v: string) => useWardrobe.getState().equip(id, { ...look, [slot]: v } as Loadout);
  const turn = useTurn();
  const isDefault = sameLook(look, defaultLoadout(id));
  return (
    <>
      <div className="locker-turn" aria-hidden {...turn} data-testid="locker-turn" />
      <ScreenShell
        title="Customize"
        titleId="t-locker"
        context={c.name}
        onBack={onBack}
        backLabel="Choose fighter"
        className="locker"
        footer={
          <div className="locker-foot">
            <PrimaryButton onClick={onBack} hint="Enter" testid="locker-done">
              Done
            </PrimaryButton>
            {!isDefault && (
              <QuietButton className="danger" onClick={() => useWardrobe.getState().equip(id, defaultLoadout(id))} testid="locker-reset">
                Reset look
              </QuietButton>
            )}
          </div>
        }
      >
        <div className="locker-view">
          <QuietButton onClick={() => useLockerPreview.getState().nudge(-0.5)} testid="turn-left">
            <span aria-hidden>↺</span>
            <span className="sr-only">Turn left</span>
          </QuietButton>
          <QuietButton onClick={() => useLockerPreview.getState().nudge(0.5)} testid="turn-right">
            <span aria-hidden>↻</span>
            <span className="sr-only">Turn right</span>
          </QuietButton>
          <label className="locker-toggle">
            <input type="checkbox" checked={headgear} onChange={(e) => useLockerPreview.getState().setHeadgear(e.target.checked)} data-testid="preview-headgear" />
            <span>Headgear</span>
          </label>
        </div>
        <Segmented<Tab> value={tab} options={TABS} onChange={setTab} label="Customize" testid="locker-tab" />
        <div className="locker-panel" key={tab}>
          {tab in TAB_SLOTS &&
            TAB_SLOTS[tab as keyof typeof TAB_SLOTS].map((slot) => {
              const options = optionsFor(id, slot, look);
              if (options.length < 2) return null;
              return <Chips key={slot} slot={slot} options={options} value={look[slot]} unlocked={unlocked} onChange={(v) => set(slot, v)} />;
            })}
          {tab === 'dobok' && (
            <p className="caption belt-line">
              <BeltMarker belt={belt} label={false} />
              <span>The belt always shows your earned rank: {belt[0].toUpperCase() + belt.slice(1)}.</span>
            </p>
          )}
          {tab === 'gear' && <p className="caption">In Competitive and against friends, headgear and gloves stay in your corner's red or blue; a chosen colour moves to the rim and cuff. The trunk protector is always the corner colour.</p>}
          {tab === 'presets' && <Presets id={id} look={look} />}
          {tab === 'rewards' && <Rewards />}
          <p className="caption locker-note">Cosmetic only: looks never change stats, reach, scoring or timing.</p>
        </div>
      </ScreenShell>
      <div className="screen-hints">
        <Hints
          items={[
            ['←→', 'Change'],
            ['Drag', 'Turn'],
            ['Esc', 'Back'],
          ]}
        />
      </div>
    </>
  );
}
