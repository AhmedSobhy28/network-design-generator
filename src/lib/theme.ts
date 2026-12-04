export type Theme = 'dark' | 'light';
const KEY = 'ndg-theme';

export function storedTheme(): Theme | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
}

export function preferredTheme(): Theme {
  return storedTheme() ?? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

let fadeTimer: number | undefined;

export function applyTheme(t: Theme, remember = false): void {
  const root = document.documentElement;
  const animate = remember && root.dataset.theme !== t && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (animate) {
    root.classList.add('theme-fading');
    window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => root.classList.remove('theme-fading'), 400);
  }
  root.dataset.theme = t;
  if (remember) {
    try { window.localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not kept */ }
  }
}

export function initTheme(): void {
  applyTheme(preferredTheme());
}

/** Page background of the active theme, for PNG and PDF exports so they match what is on screen. */
export function exportBackground(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  return v || '#070B14';
}
