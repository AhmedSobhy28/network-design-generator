import { useState } from 'react';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';

import { applyTheme, currentTheme } from '../lib/theme';
import type { Theme } from '../lib/theme';

/** Sliding pill switch: sun on the left, moon on the right, the knob shows the active mode. */
export function ThemeToggle(): ReactElement {
  const [theme, setTheme] = useState<Theme>(currentTheme());
  const dark = theme === 'dark';
  const flip = (e: React.MouseEvent<HTMLElement>): void => {
    const next: Theme = dark ? 'light' : 'dark';
    const knob = e.currentTarget.querySelector('.tt-pill-knob') ?? e.currentTarget;
    const r = knob.getBoundingClientRect();
    applyTheme(next, true, { x: r.left + r.width / 2, y: r.top + r.height / 2 }, () => flushSync(() => setTheme(next)));
  };
  return (
    <button type="button" className="theme-toggle tt-pill" aria-label="Dark mode" aria-pressed={dark} onClick={flip}>
      <Sun className="tt-pill-sun" size={14} strokeWidth={2} aria-hidden="true" />
      <Moon className="tt-pill-moon" size={14} strokeWidth={2} aria-hidden="true" />
      <span className="tt-pill-knob" aria-hidden="true" />
    </button>
  );
}
