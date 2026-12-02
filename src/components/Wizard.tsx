import type { ReactElement } from 'react';

import type { DepartmentInput, Purpose, Requirements } from '../types/network';
import { PRESETS } from '../utils/presets';

interface WizardProps {
  value: Requirements;
  onChange: (next: Requirements) => void;
}

const PURPOSES: { id: Purpose; label: string }[] = [
  { id: 'office', label: 'Office' },
  { id: 'school', label: 'School' },
  { id: 'cafe', label: 'Cafe' },
  { id: 'clinic', label: 'Clinic' },
];

function toCount(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 5000) : 0;
}

/** Requirements form. It is controlled: every edit produces a new Requirements object. */
export function Wizard({ value, onChange }: WizardProps): ReactElement {
  const setDept = (index: number, patch: Partial<DepartmentInput>): void => {
    const departments = value.departments.map((d, i) => (i === index ? { ...d, ...patch } : d));
    onChange({ ...value, departments });
  };
  const removeDept = (index: number): void => {
    onChange({ ...value, departments: value.departments.filter((_, i) => i !== index) });
  };
  const addDept = (): void => {
    const name = `Dept ${value.departments.length + 1}`;
    onChange({ ...value, departments: [...value.departments, { name, pcs: 10, printers: 0 }] });
  };

  return (
    <form className="wizard panel" onSubmit={(e) => e.preventDefault()} aria-label="Network requirements">
      <h2>Requirements</h2>

      <div className="field">
        <span className="label">Quick start</span>
        <div className="chips">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className="chip" onClick={() => onChange(p.requirements)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="label">Purpose</span>
        <div className="chips" role="radiogroup" aria-label="Purpose">
          {PURPOSES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={value.purpose === p.id}
              className={value.purpose === p.id ? 'chip active' : 'chip'}
              onClick={() => onChange({ ...value, purpose: p.id })}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="label">Departments</span>
        {value.departments.map((d, i) => (
          <div className="dept" key={i}>
            <input
              aria-label={`Department ${i + 1} name`}
              value={d.name}
              maxLength={24}
              onChange={(e) => setDept(i, { name: e.target.value })}
            />
            <label>
              PCs
              <input
                type="number"
                min={0}
                value={d.pcs}
                onChange={(e) => setDept(i, { pcs: toCount(e.target.value) })}
              />
            </label>
            <label>
              Printers
              <input
                type="number"
                min={0}
                value={d.printers}
                onChange={(e) => setDept(i, { printers: toCount(e.target.value) })}
              />
            </label>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remove department ${d.name}`}
              onClick={() => removeDept(i)}
              disabled={value.departments.length <= 1}
            >
              x
            </button>
          </div>
        ))}
        <button type="button" className="chip add" onClick={addDept} disabled={value.departments.length >= 20}>
          + Add department
        </button>
      </div>

      <div className="row2">
        <label className="field">
          <span className="label">Servers</span>
          <input
            type="number"
            min={0}
            value={value.servers}
            onChange={(e) => onChange({ ...value, servers: toCount(e.target.value) })}
          />
        </label>
        <label className="field">
          <span className="label">Base block</span>
          <input
            className="mono"
            value={value.baseBlock}
            onChange={(e) => onChange({ ...value, baseBlock: e.target.value.trim() })}
            spellCheck={false}
          />
        </label>
      </div>

      <label className="toggle">
        <input
          type="checkbox"
          checked={value.guestWifi}
          onChange={(e) => onChange({ ...value, guestWifi: e.target.checked })}
        />
        <span>Guest Wi-Fi (isolated VLAN 200, internet only)</span>
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={value.redundancy}
          onChange={(e) => onChange({ ...value, redundancy: e.target.checked })}
        />
        <span>Redundancy requested (forces a layer 3 core)</span>
      </label>
    </form>
  );
}
