import { type KeyboardEvent, useRef } from 'react';
import championship from '../assets/thumbnails/championship.webp';
import courtyard from '../assets/thumbnails/courtyard.webp';
import dojang from '../assets/thumbnails/dojang.webp';
import gym from '../assets/thumbnails/gym.webp';
import { audio } from '../game/audio/AudioEngine';
import { ARENA_IDS, ARENA_INFO, type ArenaId } from '../game/render/arenas/ids';
import { GroupLabel } from './kit';

/** Static thumbnails (320 × 180 WebP build assets): the menu never builds another arena. */
export const ARENA_THUMBS: Record<ArenaId, string> = { dojang, championship, courtyard, gym };

/**
 * Arena picker (Phase 13): a radio group of four thumbnail tiles, the
 * Segmented pattern with pictures. Moving with the arrow keys (or the
 * D-pad, which the menus turn into arrow keys) also selects; ↑ ↓ move
 * between rows in the 2 × 2 grid, and ↓ from the last row goes to the
 * screen's primary button. No animation.
 */
export function ArenaPicker({ value, onChange, testid = 'arena' }: { value: ArenaId; onChange(id: ArenaId): void; testid?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = Math.max(0, ARENA_IDS.indexOf(value));
  const select = (n: number) => {
    onChange(ARENA_IDS[n]);
    refs.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const tiles = refs.current.filter((t): t is HTMLButtonElement => !!t);
    // Columns in the current layout: tiles that share the first tile's row.
    const cols = Math.max(1, tiles.filter((t) => t.offsetTop === tiles[0].offsetTop).length);
    const n = ARENA_IDS.length;
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % n;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + n) % n;
    else if (e.key === 'ArrowDown') {
      if (idx + cols < n) next = idx + cols;
      else {
        const primary = document.querySelector<HTMLButtonElement>('.screen .btn-primary:not(:disabled)');
        if (primary) {
          e.preventDefault();
          primary.focus();
        }
        return;
      }
    } else if (e.key === 'ArrowUp' && idx - cols >= 0) next = idx - cols;
    if (next === null) return;
    e.preventDefault();
    select(next);
  };
  return (
    <>
      <GroupLabel>Arena</GroupLabel>
      <div className="arena-picker" role="radiogroup" aria-label="Arena" onKeyDown={onKey} data-testid={testid}>
        {ARENA_IDS.map((id, i) => (
          <button
            key={id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={value === id}
            tabIndex={value === id ? 0 : -1}
            className={`arena-tile ${value === id ? 'on' : ''}`}
            onClick={() => {
              audio.click();
              onChange(id);
            }}
            data-testid={`${testid}-${id}`}
          >
            <img src={ARENA_THUMBS[id]} alt="" width={320} height={180} decoding="async" draggable={false} />
            <span className="arena-name">{ARENA_INFO[id].name}</span>
          </button>
        ))}
      </div>
    </>
  );
}
