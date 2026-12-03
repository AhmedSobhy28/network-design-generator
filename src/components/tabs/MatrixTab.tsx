import { useState } from 'react';
import type { ReactElement } from 'react';

import type { MatrixRow } from '../../generators/matrix';

export function MatrixTab({ rows }: { rows: MatrixRow[] }): ReactElement {
  const [filter, setFilter] = useState<'all' | 'allowed' | 'denied'>('all');
  const shown = rows.filter((r) => filter === 'all' || (filter === 'allowed') === r.allowed);
  return (
    <div className="table-wrap">
      <div className="chips">
        {(['all', 'allowed', 'denied'] as const).map((f) => (
          <button key={f} className={filter === f ? 'chip active' : 'chip'} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
        <span className="count">{shown.length} of {rows.length} pairs</span>
      </div>
      <table>
        <thead>
          <tr><th>From</th><th>To</th><th>Result</th><th>Why</th><th>Type in the PC's Command Prompt</th></tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>
              <td>{r.from} <span className="dim">({r.fromNetwork})</span></td>
              <td>{r.to} <span className="dim">({r.toNetwork})</span></td>
              <td><span className={r.allowed ? 'tag ok' : 'tag bad'}>{r.allowed ? 'allowed' : 'denied'}</span></td>
              <td>{r.reason}</td>
              <td className="mono">{r.pingCommand}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        This is a prediction from the generated design (gateways, WAN links, static routes and isolation lists), not
        a simulation. The first ping may time out while ARP completes. Run it twice before judging.
      </p>
    </div>
  );
}
