import type { ReactElement } from 'react';

import type { Design } from '../../types/project';

export function IpPlanTab({ design }: { design: Design }): ReactElement {
  const netName = (id: string): string => design.networks.find((n) => n.id === id)?.name ?? '';
  const modeLabel: Record<string, string> = { static: 'static', dhcp: 'DHCP', gateway: 'gateway', mgmt: 'management', wan: 'link' };
  return (
    <div className="table-wrap">
      <h3 className="sub">Networks</h3>
      <table>
        <thead>
          <tr>
            <th>Network</th><th>Type</th><th>VLAN</th><th>Subnet</th><th>Mask</th><th>Gateway</th><th>Usable range</th><th>DHCP pool</th><th>Hosts</th>
          </tr>
        </thead>
        <tbody>
          {design.subnets.map((s) => (
            <tr key={s.networkId}>
              <td>{s.name}</td>
              <td><span className={`tag ${s.type === 'LAN' ? 'vlan' : 'p2p'}`}>{s.type}</span></td>
              <td>{s.vlanId ?? '-'}</td>
              <td className="mono">{s.network}/{s.prefix}</td>
              <td className="mono">{s.mask}</td>
              <td className="mono">{s.gateway ?? '-'}</td>
              <td className="mono">{s.firstHost} - {s.lastHost}</td>
              <td className="mono">{s.dhcpRange ? `${s.dhcpRange.first} - ${s.dhcpRange.last}` : '-'}</td>
              <td>{s.usableHosts}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="sub">Device addresses</h3>
      <table>
        <thead>
          <tr><th>Device</th><th>Network</th><th>Interface</th><th>IP address</th><th>Mask</th><th>How</th></tr>
        </thead>
        <tbody>
          {design.addresses.map((a, i) => (
            <tr key={i}>
              <td>{a.device}</td>
              <td>{netName(a.networkId)}</td>
              <td className="mono">{a.port ?? 'FastEthernet0'}</td>
              <td className="mono">{a.ip || 'from DHCP'}</td>
              <td className="mono">{a.mask}</td>
              <td>{modeLabel[a.mode]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        Subnets come from {design.project.baseBlock} with VLSM (largest first, aligned to size). Each LAN holds its
        devices plus {design.project.growthPercent ?? 25}% growth. In Packet Tracer open a PC, go to Desktop, IP
        Configuration, and type the static address, or choose DHCP.
      </p>
    </div>
  );
}
