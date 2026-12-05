import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';

import { Dropdown } from './Dropdown';
import { isEndDevice } from '../engine/catalog';
import { tracePing } from '../generators/trace';
import type { PingTrace } from '../generators/trace';
import { explainPing } from '../generators/why';
import type { MatrixRow } from '../generators/matrix';
import type { Design } from '../types/project';

/**
 * "Why will A ping B?": pick two end devices and get the reason in plain words, with the
 * route the packet takes drawn on the topology above, hop by hop.
 */
export function PingWhy({
  design,
  matrix,
  onTrace,
  onReplay,
}: {
  design: Design;
  matrix: MatrixRow[];
  /** Hands the route to the drawing. Null clears it. */
  onTrace: (trace: PingTrace | null) => void;
  /** Walks the same route across the drawing again. */
  onReplay: () => void;
}): ReactElement | null {
  const ends = design.devices.filter((d) => isEndDevice(d.category) && !(d.auto && d.name.startsWith('ISP')));
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const res = a && b ? explainPing(design, matrix, a, b) : null;

  // Draw the route as soon as both ends are picked, and redraw it when the design changes.
  useEffect(() => {
    if (!a || !b) {
      onTrace(null);
      return;
    }
    onTrace(tracePing(design, matrix, a, b));
  }, [a, b, design, matrix, onTrace]);

  if (ends.length < 2) return null;
  return (
    <section className="ping-why panel" aria-label="Why will it ping?">
      <h3>Why will it ping?</h3>
      <p className="hint">Pick two devices to see if a ping between them works and why. A prediction from the design, not a simulation. The route is drawn above, one hop at a time.</p>
      <div className="why-pick">
        <Dropdown label="From device" value={a} placeholder="From..." options={ends.map((d) => ({ value: d.name, label: d.name }))} onChange={setA} />
        <span>to</span>
        <Dropdown label="To device" value={b} placeholder="To..." options={ends.map((d) => ({ value: d.name, label: d.name }))} onChange={setB} />
        {res ? (
          <button type="button" className="chip" onClick={() => onReplay()} title="Draw the route on the drawing again">
            Play the route again
          </button>
        ) : null}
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
