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
      onClick={() => { applyTheme(next, true); setTheme(next); }}
    >
      {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.75} aria-hidden="true" />}
      <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </button>
  );
}
