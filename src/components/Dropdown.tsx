import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';

export interface DropdownOption {
  value: string;
  label: string;
  title?: string;
}

interface DropdownProps {
  /** Accessible name of the button. */
  label: string;
  options: DropdownOption[];
  value?: string;
  onChange: (value: string) => void;
  /** Text on the button when it should not show the selected option (for example "Download..."). */
  buttonText?: string;
  /** Shown when nothing is selected. */
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** Open the list aligned to the right edge of the button (keeps it on screen). */
  alignRight?: boolean;
}

/**
 * A small dropdown that opens right under its button. It replaces the browser's own select
 * popup, which some screen recorders draw far away from the page. Keyboard: Enter, Space or
 * Arrow Down opens; Arrow keys and Home/End move; Enter picks; Escape closes; a letter jumps.
 */
export function Dropdown({ label, options, value, onChange, buttonText, placeholder, className, disabled, alignRight }: DropdownProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; minWidth: number; maxHeight: number }>({ top: 0, minWidth: 0, maxHeight: 320 });
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const selected = options.findIndex((o) => o.value === value);

  const show = (): void => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const room = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const flip = room < 160 && above > room;
    const maxHeight = Math.max(120, Math.min(320, flip ? above : room));
    setPos({
      top: flip ? Math.max(8, r.top - Math.min(maxHeight, options.length * 36 + 8) - 4) : r.bottom + 4,
      ...(alignRight ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 160) - 8)) }),
      minWidth: r.width,
      maxHeight,
    });
    setActive(selected >= 0 ? selected : 0);
    setOpen(true);
  };
  const close = (focus = true): void => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };
  const pick = (i: number): void => {
    const o = options[i];
    if (!o) return;
    close();
    onChange(o.value);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const move = (e: Event): void => {
      if (e.target instanceof Node && list.current?.contains(e.target)) return;
      setOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', move);
    window.addEventListener('scroll', move, true);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', move);
      window.removeEventListener('scroll', move, true);
    };
  }, [open]);

  useEffect(() => {
    // keep the active option visible by scrolling only the list, never the page
    const ul = list.current;
    const el = open ? ul?.querySelector<HTMLElement>('[data-active="true"]') : null;
    if (ul && el) {
      if (el.offsetTop < ul.scrollTop) ul.scrollTop = el.offsetTop;
      else if (el.offsetTop + el.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = el.offsetTop + el.offsetHeight - ul.clientHeight;
    }
  }, [open, active]);

  const onKey = (e: KeyboardEvent): void => {
    if (disabled) return;
    if (!open) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active); }
    else if (e.key.length === 1) {
      const k = e.key.toLowerCase();
      const from = options.findIndex((o, i) => i > active && o.label.toLowerCase().startsWith(k));
      const any = from >= 0 ? from : options.findIndex((o) => o.label.toLowerCase().startsWith(k));
      if (any >= 0) setActive(any);
    }
  };

  const text = buttonText ?? (selected >= 0 ? options[selected].label : placeholder ?? '');
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`dd-btn ${className ?? ''}`.trim()}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={onKey}
      >
        <span className="dd-text">{text}</span>
        <span className="dd-caret" aria-hidden="true">▾</span>
      </button>
      {open ? createPortal(
        <ul ref={list} id={id} className="dd-list" role="listbox" aria-label={label} style={{ position: 'fixed', top: pos.top, left: pos.left, right: pos.right, minWidth: pos.minWidth, maxHeight: pos.maxHeight }}>
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={i === selected}
              data-active={i === active}
              title={o.title}
              className={i === active ? 'dd-opt active' : 'dd-opt'}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              {o.label}
            </li>
          ))}
        </ul>,
        document.body,
      ) : null}
    </>
  );
}
