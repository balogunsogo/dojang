import { type KeyboardEvent, useEffect, useRef } from 'react';
import { audio } from '../../game/audio/AudioEngine';
import { usePadButton } from '../kit';

export interface SectionDef<T extends string> {
  id: T;
  label: string;
  /** Shorter label on phones (Statistics → Stats). */
  short?: string;
}

/**
 * Section tabs (handoff §9): role=tablist, roving tabindex, ←/→ (and
 * Home/End) move and select, LB/RB on a gamepad. Scrolls on phones with the
 * selected tab kept in view.
 */
export function SectionTabs<T extends string>({ sections, value, onChange, label, idPrefix }: { sections: SectionDef<T>[]; value: T; onChange(v: T): void; label: string; idPrefix: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = Math.max(0, sections.findIndex((s) => s.id === value));
  const select = (n: number, focus = true) => {
    const i = (n + sections.length) % sections.length;
    if (i === idx) return;
    audio.click();
    onChange(sections[i].id);
    if (focus) refs.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const k = e.key;
    const n = k === 'ArrowRight' ? idx + 1 : k === 'ArrowLeft' ? idx - 1 : k === 'Home' ? 0 : k === 'End' ? sections.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    e.stopPropagation();
    select(n);
  };
  usePadButton((b) => {
    if (b === 'lb') select(idx - 1, false);
    if (b === 'rb') select(idx + 1, false);
  });
  // ←/→ anywhere on the screen (not in a text field or another control that uses arrows).
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.closest('[role=tablist],[role=radiogroup],input,select,textarea') || a.getAttribute('role') === 'radio')) return;
      e.preventDefault();
      select(idx + (e.key === 'ArrowRight' ? 1 : -1), false);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  useEffect(() => {
    refs.current[idx]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [idx]);
  return (
    <div className="section-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {sections.map((s, i) => (
        <button
          key={s.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${s.id}`}
          aria-selected={s.id === value}
          aria-controls={`${idPrefix}-panel-${s.id}`}
          tabIndex={s.id === value ? 0 : -1}
          className={s.id === value ? 'on' : ''}
          onClick={() => select(i)}
          data-testid={`section-${s.id}`}
        >
          {s.short ? (
            <>
              <span className="full">{s.label}</span>
              <span className="short" aria-hidden>
                {s.short}
              </span>
            </>
          ) : (
            s.label
          )}
        </button>
      ))}
    </div>
  );
}
