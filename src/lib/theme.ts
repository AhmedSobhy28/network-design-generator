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

function store(t: Theme): void {
  try { window.localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not kept */ }
}

type VTDocument = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };

/**
 * Switch theme. With `origin` (the toggle button centre) the new theme grows as a circle from that point
 * over the old one, using the View Transitions API so canvas and SVG are part of the reveal. Without the API
 * it falls back to a short fade; with reduced motion it switches instantly.
 */
export function applyTheme(t: Theme, remember = false, origin?: { x: number; y: number }): void {
  const root = document.documentElement;
  const change = (): void => { root.dataset.theme = t; };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const animate = remember && root.dataset.theme !== t && !reduced;
  if (remember) store(t);
  if (!animate) { change(); return; }
  const doc = document as VTDocument;
  if (typeof doc.startViewTransition === 'function') {
    const x = origin?.x ?? window.innerWidth / 2;
    const y = origin?.y ?? 0;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.classList.add('theme-reveal');
    const vt = doc.startViewTransition(change);
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 600, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => { /* transition skipped: the theme is already switched */ });
    vt.finished.finally(() => root.classList.remove('theme-reveal'));
    return;
  }
  root.classList.add('theme-fading');
  window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove('theme-fading'), 400);
  change();
}

export function initTheme(): void {
  applyTheme(preferredTheme());
}

/** Page background of the active theme, for PNG and PDF exports so they match what is on screen. */
export function exportBackground(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  return v || '#070B14';
}
