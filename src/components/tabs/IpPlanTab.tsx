import type { ReactElement } from 'react';

import type { NetworkDesign } from '../../types/network';

export function IpPlanTab({ design }: { design: NetworkDesign }): ReactElement {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>VLAN</th>
            <th>Name</th>
            <th>Network</th>
            <th>Mask</th>
            <th>Gateway</th>
            <th>Usable range</th>
            <th>Hosts</th>
            <th>Kind</th>
          </tr>
        </thead>
        <tbody>
          {design.subnets.map((s) => (
            <tr key={`${s.kind}-${s.name}`}>
              <td>{s.vlanId ?? '-'}</td>
              <td>{s.name}</td>
              <td className="mono">{s.network}/{s.prefix}</td>
              <td className="mono">{s.mask}</td>
              <td className="mono">{s.gateway ?? '-'}</td>
              <td className="mono">{s.usableHosts > 0 ? `${s.firstHost} - ${s.lastHost}` : s.network}</td>
              <td>{s.usableHosts}</td>
              <td><span className={`tag ${s.kind}`}>{s.kind}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        Subnets are carved from {design.requirements.baseBlock} with VLSM (largest first, aligned to their size).
        Each VLAN holds its devices plus 30% growth and a gateway address.
      </p>
    </div>
  );
}
