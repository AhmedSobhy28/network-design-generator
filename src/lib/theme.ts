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
// A reveal owns the page for about a second. A tap that lands inside it is dropped: starting a second
// view transition on top of a running one leaves the page with no reveal at all and the class state wrong.
let revealInFlight = false;
let revealTimer: number | undefined;

function endReveal(root: HTMLElement): void {
  revealInFlight = false;
  window.clearTimeout(revealTimer);
  root.classList.remove('theme-reveal', 'theme-reveal-close');
  // the knob is pinned while the reveal runs; release it a frame later so its transition is back in
  // force before the position changes, otherwise it snaps instead of sliding
  requestAnimationFrame(() => requestAnimationFrame(() => { delete root.dataset.reveal; }));
}

function store(t: Theme): void {
  try { window.localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not kept */ }
}

type VTDocument = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };

const EASE_OUT = 'cubic-bezier(0.6, 0.02, 0.25, 1)';
const EASE_IN = 'cubic-bezier(0.75, 0, 0.4, 0.98)';
const DURATION = 1000;

function viewportSize(): { w: number; h: number } {
  // The circle has to cover the page snapshot, which is the layout viewport. On a phone the address
  // bar makes window.innerHeight shorter than that, so take the larger of the two.
  const d = document.documentElement;
  return { w: Math.max(window.innerWidth, d.clientWidth), h: Math.max(window.innerHeight, d.clientHeight) };
}

function farthestCorner(x: number, y: number): number {
  const { w, h } = viewportSize();
  return Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y))) + 2;
}

/**
 * Switch theme with a circular reveal tied to the toggle knob (View Transitions API):
 * going dark, the dark page grows out of the knob; going light, the dark page closes back onto the knob's final place.
 * Without the API it falls back to a short fade; with reduced motion it switches instantly.
 * Only clip-path is animated, on the page snapshot, so canvas and SVG are part of the reveal.
 */
export function applyTheme(t: Theme, remember = false, origin?: { x: number; y: number }, update?: () => void): void {
  const root = document.documentElement;
  if (revealInFlight) return;
  // `update` lets the caller change its own state in the same step, so the new picture is complete when it is captured.
  const change = (): void => { root.dataset.theme = t; update?.(); };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const animate = remember && root.dataset.theme !== t && !reduced;
  if (remember) store(t);
  if (!animate) { change(); return; }
  const doc = document as VTDocument;
  if (typeof doc.startViewTransition === 'function') {
    root.classList.add('theme-reveal');
    root.dataset.reveal = t;
    revealInFlight = true;
    revealTimer = window.setTimeout(() => endReveal(root), DURATION + 800);
    const vt = doc.startViewTransition(change);
    vt.ready.then(() => {
      // Measure the button here rather than at the tap: this is the layout the snapshot is drawn in,
      // and a phone can move the page between the tap and the first frame (address bar, reflow).
      const pill = document.querySelector('.tt-pill')?.getBoundingClientRect();
      const x = origin?.x ?? window.innerWidth / 2;
      const y = pill ? pill.top + pill.height / 2 : origin?.y ?? 0;
      // the knob's place once the switch is done: the close animation aims there
      const closeX = pill ? pill.left + pill.height / 2 : x;
      if (t === 'dark') {
        root.animate(
          { clipPath: [`circle(14px at ${x}px ${y}px)`, `circle(${farthestCorner(x, y)}px at ${x}px ${y}px)`] },
          { duration: DURATION, easing: EASE_OUT, fill: 'both', pseudoElement: '::view-transition-new(root)' },
        );
      } else {
        root.classList.add('theme-reveal-close');
        root.animate(
          { clipPath: [`circle(${farthestCorner(closeX, y)}px at ${closeX}px ${y}px)`, `circle(0px at ${closeX}px ${y}px)`] },
          { duration: DURATION, easing: EASE_IN, fill: 'both', pseudoElement: '::view-transition-old(root)' },
        );
      }
    }).catch(() => { /* transition skipped: the theme is already switched */ });
    vt.finished.finally(() => endReveal(root));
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
