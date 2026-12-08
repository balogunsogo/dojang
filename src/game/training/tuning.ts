import { applyTuning } from './partner';

/** Where device-UAT overrides come from: `?tune=` in the URL, else this storage key. */
export const TUNE_KEY = 'dojang.tune';

/** Tuning is available in dev builds and in builds made with VITE_TUNING=1 (UAT); never in release builds. */
export const TUNING_ENABLED = !!(import.meta.env?.DEV || import.meta.env?.VITE_TUNING === '1');

/**
 * Apply the advanced-training overrides for the run about to start (a
 * no-op in release builds). `?tune=counter-recovery.3.cover=5` also saves
 * the value under TUNE_KEY so it survives reloads; `?tune=` clears it.
 */
export function loadTuning(): string[] {
  if (!TUNING_ENABLED || typeof window === 'undefined') return [];
  let spec: string | null = null;
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.has('tune')) {
      spec = q.get('tune') ?? '';
      if (spec) window.localStorage.setItem(TUNE_KEY, spec);
      else window.localStorage.removeItem(TUNE_KEY);
    } else spec = window.localStorage.getItem(TUNE_KEY);
  } catch {
    // Storage blocked (private mode, sandboxed iframe): URL only.
  }
  const applied = applyTuning(spec);
  if (applied.length) console.info(`[dojang] advanced training tuning: ${applied.join(', ')}`);
  return applied;
}
