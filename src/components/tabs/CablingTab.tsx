import type { ReactElement } from 'react';

import type { CablingRow } from '../../generators/cabling';

export function CablingTab({ rows }: { rows: CablingRow[] }): ReactElement {
  const total = rows.reduce((n, r) => n + r.cables, 0);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>From</th><th>Port</th><th>To</th><th>Port</th><th>Cable</th><th>Qty</th><th>VLANs</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.from}</td>
              <td className="mono">{r.fromPort}</td>
              <td>{r.to}</td>
              <td className="mono">{r.toPort}</td>
              <td>{r.cable}</td>
              <td>{r.cables}</td>
              <td className="mono">{r.vlans}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">{total} cables in total. Port names follow the generator; map them to the real interface names of the chosen model.</p>
    </div>
  );
}
