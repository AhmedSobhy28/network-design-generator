import type { ReactElement, ReactNode } from 'react';

import { Badge } from '../ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import type { Design } from '../../types/project';

function Row({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="text-right text-[12px] text-foreground">{children}</dd>
    </div>
  );
}

export function IpPlanTab({ design }: { design: Design }): ReactElement {
  const netName = (id: string): string => design.networks.find((n) => n.id === id)?.name ?? '';
  const modeLabel: Record<string, string> = { static: 'static', dhcp: 'DHCP', gateway: 'gateway', mgmt: 'management', wan: 'link' };
  return (
    <div className="table-wrap ip-plan">
      <h3 className="sub">Networks</h3>

      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Network</TableHead><TableHead>Type</TableHead><TableHead>VLAN</TableHead><TableHead>Subnet</TableHead><TableHead>Mask</TableHead><TableHead>Gateway</TableHead><TableHead>Usable range</TableHead><TableHead>DHCP pool</TableHead><TableHead className="text-right">Hosts</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {design.subnets.map((s) => (
              <TableRow key={s.networkId}>
                <TableCell>{s.name}</TableCell>
                <TableCell><Badge variant={s.type === 'LAN' ? 'ok' : 'info'}>{s.type}</Badge></TableCell>
                <TableCell>{s.vlanId ?? '-'}</TableCell>
                <TableCell className="mono">{s.network}/{s.prefix}</TableCell>
                <TableCell className="mono">{s.mask}</TableCell>
                <TableCell className="mono">{s.gateway ?? '-'}</TableCell>
                <TableCell className="mono">{s.firstHost} - {s.lastHost}</TableCell>
                <TableCell className="mono">{s.dhcpRange ? `${s.dhcpRange.first} - ${s.dhcpRange.last}` : '-'}</TableCell>
                <TableCell className="tnum text-right">{s.usableHosts}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden">
        {design.subnets.map((s) => (
          <div key={s.networkId} className="mb-2 rounded-md border border-border p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12.5px] font-medium">{s.name}</span>
              <Badge variant={s.type === 'LAN' ? 'ok' : 'info'}>{s.type}</Badge>
            </div>
            <dl>
              <Row label="Subnet"><span className="mono">{s.network}/{s.prefix}</span></Row>
              <Row label="Mask"><span className="mono">{s.mask}</span></Row>
              <Row label="Gateway"><span className="mono">{s.gateway ?? '-'}</span></Row>
              <Row label="Usable range"><span className="mono">{s.firstHost} - {s.lastHost}</span></Row>
              <Row label="VLAN / hosts">{`${s.vlanId ?? '-'} / ${s.usableHosts}`}</Row>
            </dl>
          </div>
        ))}
      </div>

      <h3 className="sub">Device addresses</h3>

      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Device</TableHead><TableHead>Network</TableHead><TableHead>Interface</TableHead><TableHead>IP address</TableHead><TableHead>Mask</TableHead><TableHead>How</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {design.addresses.map((a, i) => (
              <TableRow key={i}>
                <TableCell>{a.device}</TableCell>
                <TableCell>{netName(a.networkId)}</TableCell>
                <TableCell className="mono">{a.port ?? 'FastEthernet0'}</TableCell>
                <TableCell className="mono">{a.ip || 'from DHCP'}</TableCell>
                <TableCell className="mono">{a.mask}</TableCell>
                <TableCell>{modeLabel[a.mode]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden">
        {design.addresses.map((a, i) => (
          <div key={i} className="mb-2 rounded-md border border-border p-3">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-[12.5px] font-medium">{a.device}</span>
              <span className="mono text-[12px]">{a.ip || 'from DHCP'}</span>
            </div>
            <dl>
              <Row label="Network">{netName(a.networkId)}</Row>
              <Row label="Interface"><span className="mono">{a.port ?? 'FastEthernet0'}</span></Row>
              <Row label="Mask"><span className="mono">{a.mask}</span></Row>
              <Row label="How">{modeLabel[a.mode]}</Row>
            </dl>
          </div>
        ))}
      </div>

      <p className="note">
        Subnets come from {design.project.baseBlock} with VLSM (largest first, aligned to size). Each LAN holds its
        devices plus {design.project.growthPercent ?? 25}% growth. In Packet Tracer open a PC, go to Desktop, IP
        Configuration, and type the static address, or choose DHCP.
      </p>
    </div>
  );
}
