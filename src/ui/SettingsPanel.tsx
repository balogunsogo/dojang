import { useState } from 'react';
import { TECHNIQUE_SET_IDS, TECHNIQUE_SETS, type TechniqueSetId } from '../game/input/techniqueSets';
import { PAD_LABELS, PAD_NAME, type PadStyle, useInputDevice } from '../game/input/device';
import { MOVES } from '../game/combat/moves';
import type { QualitySetting } from '../game/render/quality';
import { DEFAULT_SETTINGS, type Settings, useGameStore } from '../store/useGameStore';
import { GroupLabel, QuietButton, SettingChoice, SettingLink, SettingSlider, SettingToggle } from './kit';

const pct = (v: number) => `${Math.round(v * 100)}`;

/**
 * Every game preference, built from the shared setting rows. Used by the
 * main menu (two columns on desktop) and the pause menu (`compact`: the
 * in-match subset, one column). Everything applies immediately and saves.
 */
export function SettingsPanel({ compact = false, onControls, onAccount }: { compact?: boolean; onControls?: () => void; onAccount?: () => void }) {
  const s = useGameStore((st) => st.settings);
  const update = useGameStore((st) => st.updateSettings);
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>);
  return (
    <div className={`settings ${compact ? 'compact' : ''}`} data-testid="settings-panel">
      <div className="settings-col">
        <section>
          <GroupLabel>Controls</GroupLabel>
          <SettingChoice<TechniqueSetId>
            label="Default technique set"
            hint={TECHNIQUE_SETS[s.techniqueSet].description}
            value={s.techniqueSet}
            onChange={set('techniqueSet')}
            options={TECHNIQUE_SET_IDS.map((id) => [id, TECHNIQUE_SETS[id].name])}
            testid="technique-set"
          />
          <SettingChoice
            label="Touch layout"
            value={s.controlScheme}
            onChange={set('controlScheme')}
            options={[
              ['compact', 'Compact'],
              ['classic', 'Classic'],
            ]}
          />
          <SettingToggle label="Kick shortcuts" hint="Briefly show kick bindings when switching sets." checked={s.techniqueHints} onChange={set('techniqueHints')} />
          <SettingToggle label="Vibrate on set change" hint="On supported devices" checked={s.techniqueHaptics} onChange={set('techniqueHaptics')} />
          <SettingSlider label="Button opacity" value={s.controlOpacity} min={0.35} max={1} step={0.05} onChange={set('controlOpacity')} format={pct} />
          <SettingSlider label="Button size" value={s.controlScale} min={0.85} max={1.25} step={0.05} onChange={set('controlScale')} format={pct} />
          <SettingToggle label="Left-handed layout" hint="Techniques on the left, joystick on the right" checked={s.leftHanded} onChange={set('leftHanded')} />
          {!compact && <SettingToggle label="Always show touch controls" checked={s.forceTouch} onChange={set('forceTouch')} />}
          {onControls && <SettingLink label="Control reference" onClick={onControls} testid="open-controls" />}
        </section>
        <section>
          <GroupLabel>Training</GroupLabel>
          <SettingToggle label="Show training tips" hint="A coach suggests fixes during training. Hint is always available." checked={s.trainingTips} onChange={set('trainingTips')} />
        </section>
        <section>
          <GroupLabel>Camera &amp; comfort</GroupLabel>
          <SettingToggle label="Camera assistance" hint="Lock-on view drifts back to the side when you stop steering" checked={s.cameraAssist} onChange={set('cameraAssist')} />
          <SettingToggle label="Reduce camera shake" checked={s.reduceShake} onChange={set('reduceShake')} />
          <SettingToggle label="Reduce hit flashes" checked={s.reduceFlash} onChange={set('reduceFlash')} />
        </section>
      </div>
      <div className="settings-col">
        <section>
          <GroupLabel>Audio</GroupLabel>
          <SettingToggle label="Mute" checked={s.muted} onChange={set('muted')} />
          <SettingSlider label="Master" value={s.volume} min={0} max={1} step={0.05} onChange={set('volume')} format={pct} />
          <SettingSlider label="Effects" value={s.sfxVolume} min={0} max={1} step={0.05} onChange={set('sfxVolume')} format={pct} />
          <SettingSlider label="Ambience" value={s.ambientVolume} min={0} max={1} step={0.05} onChange={set('ambientVolume')} format={pct} />
        </section>
        {!compact && (
          <section>
            <GroupLabel>Graphics</GroupLabel>
            <SettingChoice<QualitySetting>
              label="Quality"
              value={s.quality}
              onChange={set('quality')}
              options={[
                ['auto', 'Auto'],
                ['low', 'Low'],
                ['medium', 'Med'],
                ['high', 'High'],
              ]}
            />
            <SettingToggle label="Animated menu background" hint="Off shows a still backdrop and saves battery" checked={s.menuScene} onChange={set('menuScene')} />
            <SettingToggle label="Performance overlay" checked={s.showPerf} onChange={set('showPerf')} />
          </section>
        )}
        <QuietButton
          onClick={() =>
            update({
              controlOpacity: DEFAULT_SETTINGS.controlOpacity,
              controlScale: DEFAULT_SETTINGS.controlScale,
              leftHanded: false,
              cameraAssist: true,
              reduceShake: false,
              reduceFlash: false,
            })
          }
        >
          Reset controls &amp; comfort
        </QuietButton>
        {!compact && (
          <section className="about">
            <GroupLabel>About</GroupLabel>
            {onAccount && <SettingLink label="Account" onClick={onAccount} testid="settings-account" />}
            <p className="caption">Inspired by Taekwondo — not an official rules reference or grading. Character: CC0 Quaternius mannequin; techniques are original procedural animation.</p>
            <p className="caption">Online play: your nickname, fighter and belt are shared with your friend. Matches connect your two devices directly, which lets each of you see the other’s IP address; if a direct link fails, game traffic goes through our server instead. Nothing is stored after the room closes.</p>
            <p className="caption">Accounts are optional. If you connect one, DOJANG stores your email (from sign-in), your progression events (matches, training, Opens, belts, achievements) and a random id for each device, so your progress can follow you. Settings and your fighter choice stay on each device.</p>
          </section>
        )}
      </div>
    </div>
  );
}

/** Gamepad bindings, labelled for the controller in use (switchable). */
function GamepadReference() {
  const dev = useInputDevice();
  const [style, setStyle] = useState<PadStyle>(dev.pad);
  const L = PAD_LABELS[style];
  return (
    <section data-testid="gamepad-ref">
      <GroupLabel>Gamepad</GroupLabel>
      <SettingChoice<PadStyle>
        label="Controller"
        value={style}
        onChange={(v) => setStyle(v)}
        options={(Object.keys(PAD_NAME) as PadStyle[]).map((k) => [k, PAD_NAME[k]])}
      />
      <ul>
        <li>
          Left stick move · right stick camera · <kbd>{L.X}</kbd> punch · <kbd>{L.A}</kbd> front · <kbd>{L.B}</kbd> round · <kbd>{L.Y}</kbd> side · <kbd>{L.RB}</kbd> back · D-pad ↑ → ← lead-leg kicks
        </li>
        <li>
          Hold <kbd>{L.LB}</kbd> guard · hold <kbd>{L.RT}</kbd> head target · <kbd>{L.LT}</kbd> dash · D-pad ↓ switch stance · <kbd>{L.R3}</kbd> lock-on · <kbd>{L.Start}</kbd> pause · <kbd>{L.L3}</kbd> training hint
        </li>
        <li>
          Tap <kbd>{L.Select}</kbd> to cycle sets. Hold it and aim the right stick, then release to choose.
        </li>
        <li>
          Menus: D-pad to move, <kbd>{L.A}</kbd> to select, <kbd>{L.B}</kbd> to go back. On a phone or tablet the touch controls hide while you use a controller.
        </li>
      </ul>
    </section>
  );
}

/** What each kick slot throws in the chosen technique set (bindings above stay the same). */
function TechniqueSetReference() {
  const id = useGameStore((st) => st.settings.techniqueSet);
  const set = TECHNIQUE_SETS[id];
  const slot = (k: keyof typeof set.slots, key: string) => (
    <>
      <kbd>{key}</kbd> {MOVES[set.slots[k]].name.toLowerCase()}
    </>
  );
  return (
    <section data-testid="technique-set-ref">
      <GroupLabel>Technique set — {set.name}</GroupLabel>
      <ul>
        <li>
          {slot('front', 'K')} · {slot('round', 'L')} · {slot('side', 'U')} · {slot('back', 'I')}
        </li>
        <li>
          Lead leg (<kbd>F</kbd> +): {slot('leadFront', 'K')} · {slot('leadRound', 'L')} · {slot('leadSide', 'U')}
        </li>
        <li>Press <kbd>1–4</kbd> to choose a set or <kbd>R</kbd> to cycle. Player 2 uses <kbd>7–0</kbd>, <kbd>[</kbd> or Num 7.</li>
        <li>Tap the set above the kicks to cycle, swipe left or right, or hold and slide to choose. Each match starts with your default.</li>
      </ul>
    </section>
  );
}

/** Keyboard, touch and gamepad reference (real bindings). */
export function ControlsReference() {
  return (
    <div className="controls-ref">
      <section>
        <GroupLabel>Keyboard</GroupLabel>
        <ul>
          <li>
            <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> footwork, camera-relative (<kbd>D</kbd> steps toward the opponent in the default view) · <kbd>Shift</kbd> dash (no direction = back-step)
          </li>
          <li>
            <kbd>J</kbd> punch · <kbd>K</kbd> front kick · <kbd>L</kbd> roundhouse · <kbd>U</kbd> side kick · <kbd>I</kbd> back kick (turning)
          </li>
          <li>
            Hold <kbd>F</kbd> with <kbd>K</kbd> / <kbd>L</kbd> / <kbd>U</kbd> for lead-leg kicks · hold <kbd>E</kbd> to aim at the head · hold <kbd>Space</kbd> to guard
          </li>
          <li>
            <kbd>Q</kbd> switch stance · <kbd>Tab</kbd> lock-on · mouse drag or wheel for the camera · <kbd>Esc</kbd> pause
          </li>
        </ul>
      </section>
      <TechniqueSetReference />
      <section>
        <GroupLabel>Touch — Compact (default)</GroupLabel>
        <ul>
          <li>Thumb anywhere on your movement side: floating joystick.</li>
          <li>Kick: tap to throw the selected kick. Slide from it (or hold) to open the wheel — inner ring lead-leg kicks, outer ring rear-leg Front / Round / Side / Back, past the dashed ring for head height. The choice is remembered.</li>
          <li>Hold Guard · Dash · Punch · ⇄ switch stance · Body/Head chip · ◎ lock-on · ❚❚ pause · drag anywhere else to orbit the camera.</li>
        </ul>
      </section>
      <section>
        <GroupLabel>Touch — Classic</GroupLabel>
        <ul>
          <li>One button per technique, plus Guard, Dash, Body/Head, a Rear/Lead chip and ⇄. Opacity, size and left-handed layout are in Settings.</li>
        </ul>
      </section>
      <GamepadReference />
    </div>
  );
}
