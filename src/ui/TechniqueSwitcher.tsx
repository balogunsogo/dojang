import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import type { InputManager } from '../game/input/InputManager';
import { SET_HOLD_MS } from '../game/input/QuickSets';
import { PAD_LABELS, useInputDevice } from '../game/input/device';
import { REAR_SLOTS, TECHNIQUE_SET_IDS as ids, TECHNIQUE_SETS as sets, type TechniqueSetId } from '../game/input/techniqueSets';
import { useGameStore } from '../store/useGameStore';
import { slotLabel } from './wheel';
import './technique-switcher.css';

export function useQuickSet(input: InputManager) {
  return useSyncExternalStore(input.sets.subscribe, input.sets.snapshot);
}

export function TechniqueBadge({ input, right, second = false, training }: {
  input: InputManager; right: boolean; second?: boolean; training?: boolean;
}) {
  const { id, preview, revision } = useQuickSet(input);
  const hints = useGameStore(s => s.settings.techniqueHints);
  const device = useInputDevice();
  const pad = input.lastDevice === 'gamepad' || (!input.keyboardUsed && input.padStyle && device.device === 'gamepad');
  const labels = PAD_LABELS[input.padStyle ?? device.pad];
  const bindings = pad ? [labels.A, labels.B, labels.Y, labels.RB] : second ? ['Num 2', 'Num 3', 'Num 4', 'Num 5'] : ['K', 'L', 'U', 'I'];
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!revision) return setExpanded(false);
    setExpanded(true);
    const timer = window.setTimeout(() => setExpanded(false), 1500);
    return () => clearTimeout(timer);
  }, [revision]);
  const shown = preview ?? id;
  return (
    <div className={`set-badge${right ? ' right' : ''}${training ? ' training' : ''}`} data-testid={second ? 'set-p2' : 'set-p1'}>
      <div className="set-tag" aria-live="polite">
        <kbd>{pad ? labels.Select : second ? '[' : 'R'}</kbd>
        <strong>{sets[shown].name}</strong><span>{ids.indexOf(shown) + 1}/4</span>
      </div>
      {(preview || expanded) && (
        <div className="set-guide">
          <div className="set-options">
            {ids.map((key, i) => <span key={key} className={shown === key ? 'chosen' : ''}>
              <b>{pad ? '↑→↓←'[i] : (second ? '7890' : '1234')[i]}</b> {sets[key].name}
            </span>)}
          </div>
          {preview ? <div className="set-help">Right stick to choose · Release to equip</div> :
            hints && <div className="set-bindings">{REAR_SLOTS.map((slot, i) => (
              <span key={slot}><kbd>{bindings[i]}</kbd> {slotLabel(id, slot)[0]}</span>
            ))}</div>}
        </div>
      )}
    </div>
  );
}

type Gesture = { pointer: number; x: number; y: number; timer: number; held: boolean };

export function TouchSet({ input, lefty }: { input: InputManager; lefty: boolean }) {
  const { id } = useQuickSet(input);
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<TechniqueSetId | null>(null);
  const cancel = () => {
    if (gesture.current) clearTimeout(gesture.current.timer);
    gesture.current = null;
    setOpen(false);
    setPreview(null);
  };
  useEffect(() => {
    const outside = (e: globalThis.PointerEvent) => {
      if (!gesture.current && !root.current?.contains(e.target as Node)) cancel();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      if (gesture.current) clearTimeout(gesture.current.timer);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, []);
  const pick = (e: PointerEvent) => ids.find(key => {
    const r = root.current?.querySelector(`[data-choice="${key}"]`)?.getBoundingClientRect();
    return r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  });
  const start = (e: PointerEvent<HTMLButtonElement>) => {
    if (gesture.current || e.button !== 0) return;
    e.preventDefault();
    input.lastDevice = 'touch';
    e.currentTarget.setPointerCapture(e.pointerId);
    const g: Gesture = { pointer: e.pointerId, x: e.clientX, y: e.clientY, held: open, timer: 0 };
    g.timer = window.setTimeout(() => { g.held = true; setOpen(true); }, SET_HOLD_MS);
    gesture.current = g;
  };
  const move = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.pointer) return;
    if (g.held) setPreview(pick(e) ?? null);
    else if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 12) clearTimeout(g.timer);
  };
  const finish = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.pointer) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    const tapped = Math.hypot(dx, dy) < 14;
    const choice = g.held && pick(e);
    cancel();
    if (choice) input.sets.choose(choice);
    else if (g.held && tapped) setOpen(true);
    else if (!g.held && (tapped || (Math.abs(dx) >= 24 && Math.abs(dx) > Math.abs(dy)))) {
      input.sets.cycle(!tapped && dx < 0 ? -1 : 1);
    }
  };
  return (
    <div ref={root} className="touch-set">
      <button className="set-pill" data-testid="set-switch" aria-expanded={open}
        aria-label={`Technique set: ${sets[id].name}. Tap to cycle, swipe or hold to choose.`}
        onPointerDown={start} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={e => { if (gesture.current?.pointer === e.pointerId) cancel(); }}
        onLostPointerCapture={e => { if (gesture.current?.pointer === e.pointerId) cancel(); }}
        onClick={e => { if (e.detail === 0) input.sets.cycle(); }}>
        <span aria-hidden>‹</span>
        <strong>{sets[id].name}<span className="set-dots" aria-hidden>
          {ids.map(key => <i key={key} className={key === id ? 'chosen' : ''} />)}
        </span></strong>
        <span aria-hidden>›</span>
      </button>
      {open && <div className={`set-picker${lefty ? ' mirror' : ''}`} role="group" aria-label="Choose technique set">
        {ids.map(key => <button key={key} data-choice={key} aria-pressed={key === id}
          className={key === (preview ?? id) ? 'chosen' : ''}
          onClick={() => { input.sets.choose(key); cancel(); }}>{sets[key].name}</button>)}
      </div>}
    </div>
  );
}
