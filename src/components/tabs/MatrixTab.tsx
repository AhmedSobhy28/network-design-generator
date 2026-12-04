import { useState } from 'react';
import type { ReactElement } from 'react';

import { Badge } from '../ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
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
      <Table>
        <TableHeader>
          <TableRow><TableHead>From</TableHead><TableHead>To</TableHead><TableHead>Result</TableHead><TableHead>Why</TableHead><TableHead>Type in the PC&apos;s Command Prompt</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r, i) => (
            <TableRow key={i}>
              <TableCell>{r.from} <span className="dim">({r.fromNetwork})</span></TableCell>
              <TableCell>{r.to} <span className="dim">({r.toNetwork})</span></TableCell>
              <TableCell><Badge variant={r.allowed ? 'ok' : 'bad'}>{r.allowed ? 'allowed' : 'denied'}</Badge></TableCell>
              <TableCell>{r.reason}</TableCell>
              <TableCell className="mono">{r.pingCommand}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="note">
        This is a prediction from the generated design (gateways, WAN links, static routes and isolation lists), not
        a simulation. The first ping may time out while ARP completes. Run it twice before judging.
      </p>
    </div>
  );
}
