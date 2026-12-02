import { useState } from 'react';
import type { ReactElement } from 'react';

import type { ConnectivityRow } from '../../generators/connectivity';

export function MatrixTab({ rows }: { rows: ConnectivityRow[] }): ReactElement {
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
          <tr><th>From</th><th>To</th><th>Result</th><th>Why</th><th>Ping from</th></tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>
              <td>{r.from}</td>
              <td>{r.to}</td>
              <td><span className={r.allowed ? 'tag ok' : 'tag bad'}>{r.allowed ? 'allowed' : 'denied'}</span></td>
              <td>{r.reason}</td>
              <td className="mono">{r.pingCommand}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        This matrix is static analysis of the generated ACLs, not a simulation. ACLs are stateless, so a new flow
        and its replies are judged separately.
      </p>
    </div>
  );
}
