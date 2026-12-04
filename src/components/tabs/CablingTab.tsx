import type { ReactElement } from 'react';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { cableHelp } from '../../generators/cabling';
import type { CablingRow } from '../../generators/cabling';
import type { Cable } from '../../types/project';

export function CablingTab({ rows }: { rows: CablingRow[] }): ReactElement {
  const kinds = [...new Set(rows.map((r) => r.cable))] as Cable[];
  return (
    <div className="table-wrap">
      <Table>
        <TableHeader>
          <TableRow><TableHead>#</TableHead><TableHead>From</TableHead><TableHead>Port</TableHead><TableHead>To</TableHead><TableHead>Port</TableHead><TableHead>Cable</TableHead><TableHead>Network</TableHead><TableHead>Note</TableHead><TableHead>In Packet Tracer</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.n}>
              <TableCell className="tnum">{r.n}</TableCell>
              <TableCell>{r.from}</TableCell>
              <TableCell className="mono">{r.fromPort}</TableCell>
              <TableCell>{r.to}</TableCell>
              <TableCell className="mono">{r.toPort}</TableCell>
              <TableCell className="whitespace-nowrap">{r.cable}</TableCell>
              <TableCell>{r.network}</TableCell>
              <TableCell>{r.note}</TableCell>
              <TableCell className="steps">{r.steps}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
