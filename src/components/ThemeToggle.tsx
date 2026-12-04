import { useState } from 'react';
import type { ReactElement } from 'react';
import { Moon, Sun } from 'lucide-react';

import { applyTheme, currentTheme } from '../lib/theme';
import type { Theme } from '../lib/theme';

export function ThemeToggle(): ReactElement {
  const [theme, setTheme] = useState<Theme>(currentTheme());
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        applyTheme(next, true, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
        setTheme(next);
      }}
    >
      {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.75} aria-hidden="true" />}
      <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </button>
  );
}
