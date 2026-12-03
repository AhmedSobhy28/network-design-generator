import type { ReactElement } from 'react';

import { cableHelp } from '../../generators/cabling';
import type { CablingRow } from '../../generators/cabling';
import type { Cable } from '../../types/project';

export function CablingTab({ rows }: { rows: CablingRow[] }): ReactElement {
  const kinds = [...new Set(rows.map((r) => r.cable))] as Cable[];
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>From</th><th>Port</th><th>To</th><th>Port</th><th>Cable</th><th>Network</th><th>Note</th><th>In Packet Tracer</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.n}>
              <td>{r.n}</td>
              <td>{r.from}</td>
              <td className="mono">{r.fromPort}</td>
              <td>{r.to}</td>
              <td className="mono">{r.toPort}</td>
              <td>{r.cable}</td>
              <td>{r.network}</td>
              <td>{r.note}</td>
              <td className="steps">{r.steps}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="cable-help">
        {kinds.map((k) => (
          <li key={k}><b>{k}:</b> {cableHelp(k)}</li>
        ))}
      </ul>
      <p className="note">
        {rows.length} cables. Rule used (from the Packet Tracer help): different kinds of device get a Copper
        Straight-Through cable, the same kind get a Copper Cross-Over. Packet Tracer's "Automatically Choose
        Connection Type" (the lightning bolt) picks the right one for you. For console access use the Console
        cable from a PC to the device's Console port.
        Port names come from the catalog: models marked "recalled" in the hardware tab should be checked on the
        device's Physical tab.
      </p>
    </div>
  );
}
