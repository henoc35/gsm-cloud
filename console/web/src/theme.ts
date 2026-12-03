/**
 * Light, dark, or the system's mode. The console has no colour themes of its own: index.css holds the Navirack
 * palettes, and the mode is a per-browser preference (localStorage), applied before the first render.
 */
import { useSyncExternalStore } from 'react';

export type Mode = 'light' | 'dark' | 'system';
const KEY = 'navirack.console.mode';
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)');
const subs = new Set<() => void>();
let current: Mode = 'light';

function paint() {
  document.documentElement.dataset.mode = current === 'dark' || (current === 'system' && media()?.matches) ? 'dark' : 'light';
}
export function setMode(m: Mode) {
  current = m;
  try { localStorage.setItem(KEY, m); } catch { /* private window */ }
  paint();
  subs.forEach((f) => f());
}
export function bootMode() {
  let m: string | null = null;
  try { m = localStorage.getItem(KEY); } catch { /* private window */ }
  current = m === 'dark' || m === 'system' ? m : 'light';
  paint();
  media()?.addEventListener?.('change', () => { if (current === 'system') paint(); });
}
export const useMode = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current);
