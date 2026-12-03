import { useState } from 'react';
import type { ReactElement } from 'react';

import { isEndDevice } from '../engine/catalog';
import { explainPing } from '../generators/why';
import type { MatrixRow } from '../generators/matrix';
import type { Design } from '../types/project';

/** "Why will A ping B?": pick two end devices and get the reason in plain words. */
export function PingWhy({ design, matrix }: { design: Design; matrix: MatrixRow[] }): ReactElement | null {
  const ends = design.devices.filter((d) => isEndDevice(d.category) && !(d.auto && d.name.startsWith('ISP')));
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  if (ends.length < 2) return null;
  const res = a && b ? explainPing(design, matrix, a, b) : null;
  return (
    <section className="ping-why panel" aria-label="Why will it ping?">
      <h3>Why will it ping?</h3>
      <p className="hint">Pick two devices to see if a ping between them works and why. A prediction from the design, not a simulation.</p>
      <div className="why-pick">
        <select aria-label="From device" value={a} onChange={(e) => setA(e.target.value)}>
          <option value="">From...</option>
          {ends.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
        </select>
        <span>to</span>
        <select aria-label="To device" value={b} onChange={(e) => setB(e.target.value)}>
          <option value="">To...</option>
          {ends.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
        </select>
      </div>
      {res ? (
        <div className={res.ok ? 'why-result ok' : 'why-result bad'} role="status">
          <strong>{res.summary}</strong>
          <ol>{res.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {res.command ? <p className="mono">Type in the PC: {res.command}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
