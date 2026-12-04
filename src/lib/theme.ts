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

const EASE_OUT = 'cubic-bezier(0.6, 0.02, 0.25, 1)';
const EASE_IN = 'cubic-bezier(0.75, 0, 0.4, 0.98)';
const DURATION = 1000;

function farthestCorner(x: number, y: number): number {
  return Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))) + 2;
}

/**
 * Switch theme with a circular reveal tied to the toggle knob (View Transitions API):
 * going dark, the dark page grows out of the knob; going light, the dark page closes back onto the knob's final place.
 * Without the API it falls back to a short fade; with reduced motion it switches instantly.
 * Only clip-path is animated, on the page snapshot, so canvas and SVG are part of the reveal.
 */
export function applyTheme(t: Theme, remember = false, origin?: { x: number; y: number }, update?: () => void): void {
  const root = document.documentElement;
  // `update` lets the caller change its own state in the same step, so the new picture is complete when it is captured.
  const change = (): void => { root.dataset.theme = t; update?.(); };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const animate = remember && root.dataset.theme !== t && !reduced;
  if (remember) store(t);
  if (!animate) { change(); return; }
  const doc = document as VTDocument;
  if (typeof doc.startViewTransition === 'function') {
    const x = origin?.x ?? window.innerWidth / 2;
    const y = origin?.y ?? 0;
    root.classList.add('theme-reveal');
    const vt = doc.startViewTransition(change);
    vt.ready.then(() => {
      if (t === 'dark') {
        root.animate(
          { clipPath: [`circle(14px at ${x}px ${y}px)`, `circle(${farthestCorner(x, y)}px at ${x}px ${y}px)`] },
          { duration: DURATION, easing: EASE_OUT, fill: 'both', pseudoElement: '::view-transition-new(root)' },
        );
      } else {
        root.classList.add('theme-reveal-close');
        // aim at where the knob ends up in the light layout (the header can be taller there), not where it was tapped
        const pill = document.querySelector('.tt-pill')?.getBoundingClientRect();
        const fx = pill ? pill.left + pill.height / 2 : x;
        const fy = pill ? pill.top + pill.height / 2 : y;
        root.animate(
          { clipPath: [`circle(${farthestCorner(fx, fy)}px at ${fx}px ${fy}px)`, `circle(0px at ${fx}px ${fy}px)`] },
          { duration: DURATION, easing: EASE_IN, fill: 'both', pseudoElement: '::view-transition-old(root)' },
        );
      }
    }).catch(() => { /* transition skipped: the theme is already switched */ });
    vt.finished.finally(() => root.classList.remove('theme-reveal', 'theme-reveal-close'));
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
