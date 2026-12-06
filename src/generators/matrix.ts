import { isEndDevice, isGateway } from '../engine/catalog';
import type { Design, PlacedDevice } from '../types/project';
import { intToIp, ipToInt } from '../utils/ipv4';

export interface MatrixRow {
  from: string;
  fromNetwork: string;
  to: string;
  toNetwork: string;
  /** Address to ping from the source device */
  target: string;
  allowed: boolean;
  reason: string;
  pingCommand: string;
}

/** Gateway devices that are linked to each other, by WAN links that do not go to the ISP stand-in. */
function gatewayGraph(design: Design): Map<string, Set<string>> {
  const g = new Map<string, Set<string>>();
  const gws = design.devices.filter((d) => isGateway(d.category));
  for (const d of gws) g.set(d.name, new Set());
  const isp = new Set(design.devices.filter((d) => d.auto && d.name.startsWith('ISP')).map((d) => d.name));
  for (const l of design.links.filter((x) => x.kind === 'wan')) {
    if (isp.has(l.from.device) || isp.has(l.to.device)) continue;
    g.get(l.from.device)?.add(l.to.device);
    g.get(l.to.device)?.add(l.from.device);
  }
  return g;
}

function reachable(g: Map<string, Set<string>>, from: string, to: string): boolean {
  if (from === to) return true;
  const seen = new Set([from]);
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    for (const n of g.get(cur) ?? []) {
      if (n === to) return true;
      if (!seen.has(n)) {
        seen.add(n);
        q.push(n);
      }
    }
  }
  return false;
}

/**
 * Static analysis of reachability between LANs: gateways, WAN links, routes and isolation.
 * This is a prediction from the generated design, not a simulation.
 */
export function buildMatrix(design: Design): MatrixRow[] {
  const rows: MatrixRow[] = [];
  const g = gatewayGraph(design);
  const lans = design.networks.filter((n) => n.type === 'LAN');
  const hostsOf = (netId: string): PlacedDevice[] => design.devices.filter((d) => isEndDevice(d.category) && d.networkIds[0] === netId);
  const gwOf = (netId: string): PlacedDevice | undefined => design.devices.find((d) => isGateway(d.category) && d.networkIds.includes(netId));
  const addr = (dev: string, netId: string) => design.addresses.find((a) => a.device === dev && a.networkId === netId);
  const targetFor = (netId: string): { name: string; ip: string; note: string } | null => {
    const hosts = hostsOf(netId);
    const withIp = hosts.find((h) => addr(h.name, netId)?.ip);
    if (withIp) return { name: withIp.name, ip: addr(withIp.name, netId)!.ip, note: '' };
    const gw = gwOf(netId);
    if (gw) return { name: gw.name, ip: addr(gw.name, netId)!.ip, note: ' (gateway, because every host here uses DHCP)' };
    const any = hosts[0];
    return any ? { name: any.name, ip: addr(any.name, netId)?.ip ?? '', note: '' } : null;
  };
  // Each internet edge router has its own provider stand-in. Pair them here, so a row names the
  // provider on the source's own link instead of whichever one happens to come first.
  const edgeIsp = new Map<string, { isp: PlacedDevice; ip: string }>();
  for (const isp of design.devices.filter((d) => d.auto && d.name.startsWith('ISP'))) {
    const link = design.links.find((l) => l.kind === 'wan' && (l.from.device === isp.name || l.to.device === isp.name));
    if (!link) continue;
    const ip = design.addresses.find((a) => a.device === isp.name && a.networkId === link.networkId)?.ip;
    if (!ip) continue;
    edgeIsp.set(link.from.device === isp.name ? link.to.device : link.from.device, { isp, ip });
  }
  const edges = design.devices.filter((d) => isGateway(d.category) && edgeIsp.has(d.name));

  for (const src of lans) {
    const srcHosts = hostsOf(src.id);
    if (srcHosts.length === 0) continue;
    const from = srcHosts[0];
    const srcGw = gwOf(src.id);
    for (const dst of lans) {
      const dstHosts = hostsOf(dst.id);
      if (dstHosts.length === 0) continue;
      const t = targetFor(dst.id);
      if (!t) continue;
      if (src.id === dst.id) {
        if (srcHosts.length < 2) continue;
        const other = srcHosts[1];
        let ip = addr(other.name, src.id)?.ip || '';
        let note = '';
        if (!ip) {
          // The other host uses DHCP, so its address is not fixed. Packet Tracer hands out the
          // pool in request order, so expect the host's position in the DHCP list and say so.
          const sn = design.subnets.find((s) => s.networkId === src.id);
          if (sn?.dhcpRange) {
            const dhcpHosts = srcHosts.filter((h) => !addr(h.name, src.id)?.ip);
            const idx = Math.max(0, dhcpHosts.findIndex((h) => h.name === other.name));
            if (ipToInt(sn.dhcpRange.first) + idx <= ipToInt(sn.dhcpRange.last)) {
              ip = intToIp(ipToInt(sn.dhcpRange.first) + idx);
              note = ' Expected DHCP address; confirm it with ipconfig on that host.';
            }
          }
        }
        rows.push({
          from: from.name, fromNetwork: src.name, to: other.name, toNetwork: dst.name, target: ip,
          allowed: true, reason: 'Same LAN: switched, no routing needed.' + note,
          pingCommand: ip ? `ping ${ip}` : `ping (the DHCP address of ${other.name}; check it with ipconfig there)`,
        });
        continue;
      }
      const dstGw = gwOf(dst.id);
      let allowed = true;
      let reason: string;
      if (!srcGw) {
        allowed = false;
        reason = `${src.name} has no gateway, so its hosts cannot leave the LAN.`;
      } else if (!dstGw) {
        allowed = false;
        reason = `${dst.name} has no gateway, so replies cannot come back.`;
      } else if (!reachable(g, srcGw.name, dstGw.name)) {
        allowed = false;
        reason = `No WAN path joins ${srcGw.name} and ${dstGw.name}.`;
      } else if (src.isolated && srcGw.category !== 'firewall') {
        allowed = false;
        reason = `${src.name} is isolated: its gateway ${srcGw.name} blocks traffic to other internal networks.`;
      } else if (dst.isolated && dstGw.category !== 'firewall') {
        allowed = false;
        reason = `${dst.name} is isolated: requests arrive, but ${dstGw.name} blocks the replies from leaving it.`;
      } else {
        reason = srcGw.name === dstGw.name ? `Routed by ${srcGw.name}.` : `Routed ${srcGw.name} to ${dstGw.name} over static routes.`;
      }
      rows.push({
        from: from.name, fromNetwork: src.name, to: t.name, toNetwork: dst.name, target: t.ip,
        allowed, reason: reason + t.note, pingCommand: `ping ${t.ip}`,
      });
    }
    // internet
    if (edges.length > 0) {
      // The edge this LAN actually leaves through: its own gateway when that is an edge, else the
      // nearest edge it can reach. Its provider is the address to ping.
      const near = srcGw
        ? edges.find((e) => e.name === srcGw.name) ?? edges.find((e) => reachable(g, srcGw.name, e.name))
        : undefined;
      const isp = near ? edgeIsp.get(near.name) : undefined;
      let allowed = true;
      let reason: string;
      if (!srcGw) {
        allowed = false;
        reason = `${src.name} has no gateway.`;
      } else if (!near || !isp) {
        allowed = false;
        reason = `No WAN path from ${srcGw.name} to the internet edge.`;
      } else {
        reason = `Default route to ${near.name}, which translates addresses (NAT) toward ${isp.isp.name}.`;
      }
      const target = isp?.ip ?? '';
      rows.push({
        from: from.name, fromNetwork: src.name, to: isp?.isp.name ?? 'Internet (stand-in)', toNetwork: 'Internet (stand-in)', target,
        allowed, reason, pingCommand: target ? `ping ${target}` : 'ping (the provider address; see the address table)',
      });
    }
  }
  return rows;
}
