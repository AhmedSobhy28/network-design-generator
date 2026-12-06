import type { ReactElement } from 'react';

import { cableHelp } from '../../generators/cabling';
import type { CablingRow } from '../../generators/cabling';
import type { Cable } from '../../types/project';

export function CablingTab({ rows }: { rows: CablingRow[] }): ReactElement {
  const kinds = [...new Set(rows.map((r) => r.cable))] as Cable[];
  return (
    <div className="cables">
      <div className="table-wrap">
        <ul className="cable-list">
          {rows.map((r) => (
            <li key={r.n} className="cable-row">
              <div className="cable-head">
                <span className="cable-n tnum">{r.n}</span>
                <span className="cable-link">
                  <b>{r.from}</b>
                  <span className="mono">{r.fromPort}</span>
                  <span className="cable-arrow">to</span>
                  <b>{r.to}</b>
                  <span className="mono">{r.toPort}</span>
                </span>
                <span className="cable-kind">{r.cable}</span>
                <span className="cable-net">{r.network}</span>
              </div>
              <p className="cable-steps"><b>In Packet Tracer:</b> {r.steps}</p>
              {r.note ? <p className="cable-note">{r.note}</p> : null}
            </li>
          ))}
        </ul>
      </div>
      <ul className="cable-help">
        {kinds.map((k) => (
          <li key={k}><b>{k}:</b> {cableHelp(k)}</li>
        ))}
      </ul>
      <p className="note">
        {rows.length} cables, one row each: the two devices and the port on each side, the cable to use, then the
        clicks that make it in Packet Tracer. Rule used (from the Packet Tracer help): different kinds of device get
        a Copper Straight-Through cable, the same kind get a Copper Cross-Over. Packet Tracer's "Automatically Choose
        Connection Type" (the lightning bolt) picks the right one for you. For console access use the Console cable
        from a PC to the device's Console port. Port names come from the catalog: models marked "recalled" in the
        hardware tab should be checked on the device's Physical tab.
      </p>
    </div>
  );
}
