import type {
  Device,
  Link,
  Requirements,
  Subnet,
  TopologyMode,
  Vlan,
} from '../types/network';

export interface TopologyResult {
  mode: TopologyMode;
  devices: Device[];
  links: Link[];
}

const USABLE_PORTS_PER_ACCESS_SWITCH = 19; // 24 ports minus ~20% spare capacity

export function buildTopology(
  req: Requirements,
  vlans: Vlan[],
  subnets: Subnet[],
): TopologyResult {
  const totalDeptPcs = req.departments.reduce((sum, d) => sum + Math.max(0, d.pcs), 0);
  const totalDeptPrinters = req.departments.reduce((sum, d) => sum + Math.max(0, d.printers), 0);
  const totalServers = Math.max(0, req.servers);
  const totalEndDevices = totalDeptPcs + totalDeptPrinters + totalServers;

  const mode: TopologyMode =
    totalEndDevices <= 60 && !req.redundancy ? 'roas' : 'l3core';

  const devices: Device[] = [];
  const links: Link[] = [];

  const allVlanIds = vlans.map((v) => v.id);
  const vlanSubnets = subnets.filter((s) => s.kind === 'vlan');
  const p2pSubnets = subnets.filter((s) => s.kind === 'p2p');
  const loopbackSubnets = subnets.filter((s) => s.kind === 'loopback');

  const r1Loopback = loopbackSubnets[0]?.firstHost;
  const coreLoopback = loopbackSubnets[1]?.firstHost;

  const r1: Device = {
    id: 'R1',
    name: 'R1',
    kind: 'router',
    model: 'Router',
    ip: r1Loopback ?? p2pSubnets[0]?.firstHost,
    vlans: mode === 'roas' ? [...allVlanIds] : undefined,
  };
  devices.push(r1);

  const hasFirewall = req.purpose === 'clinic' || req.purpose === 'school';
  if (hasFirewall) {
    const fw1: Device = {
      id: 'FW1',
      name: 'FW1',
      kind: 'firewall',
      model: 'Firewall',
    };
    devices.push(fw1);

    const fwP2p = p2pSubnets[1] ?? p2pSubnets[0];
    links.push({
      id: 'R1-FW1',
      from: { device: 'R1', port: 'Gi0/0' },
      to: { device: 'FW1', port: 'Gi0/1' },
      kind: 'routed',
      subnet: fwP2p ? `${fwP2p.network}/${fwP2p.prefix}` : undefined,
    });
  }

  const core: Device = {
    id: 'CORE',
    name: 'CORE',
    kind: mode === 'l3core' ? 'l3switch' : 'switch',
    model: mode === 'l3core' ? 'L3 Switch 24p' : 'Switch 24p',
    ip: mode === 'l3core' ? (coreLoopback ?? vlanSubnets[0]?.gateway ?? undefined) : undefined,
    vlans: [...allVlanIds],
  };
  devices.push(core);

  const coreR1P2p = p2pSubnets[0];
  links.push({
    id: 'R1-CORE',
    from: { device: 'R1', port: 'Gi0/1' },
    to: { device: 'CORE', port: 'Gi1/0/1' },
    kind: mode === 'roas' ? 'trunk' : 'routed',
    subnet:
      mode === 'l3core' && coreR1P2p
        ? `${coreR1P2p.network}/${coreR1P2p.prefix}`
        : undefined,
  });

  let nextCorePortIndex = 2;

  const serverSubnet = vlanSubnets.find((s) => s.vlanId === 100);
  const serverBaseIpParts = serverSubnet ? serverSubnet.firstHost.split('.').map(Number) : null;

  for (let i = 0; i < totalServers; i++) {
    const srvId = `SRV${i + 1}`;
    let srvIp: string | undefined;
    if (serverBaseIpParts && serverSubnet) {
      const offset = i + 1;
      const baseInt =
        ((serverBaseIpParts[0] << 24) >>> 0) +
        (serverBaseIpParts[1] << 16) +
        (serverBaseIpParts[2] << 8) +
        serverBaseIpParts[3];
      const hostInt = (baseInt + offset) >>> 0;
      srvIp = [
        (hostInt >>> 24) & 0xff,
        (hostInt >>> 16) & 0xff,
        (hostInt >>> 8) & 0xff,
        hostInt & 0xff,
      ].join('.');
    }

    devices.push({
      id: srvId,
      name: srvId,
      kind: 'server',
      model: 'Server',
      vlanId: 100,
      ip: srvIp,
      vlans: [100],
    });

    links.push({
      id: `CORE-${srvId}`,
      from: { device: 'CORE', port: `Gi1/0/${nextCorePortIndex++}` },
      to: { device: srvId, port: 'Eth0' },
      kind: 'access',
    });
  }

  interface AccessGroup {
    id: string;
    name: string;
    kind: 'pc' | 'printer';
    model: string;
    vlanId: number;
    count: number;
    portsNeeded: number;
  }

  const groups: AccessGroup[] = [];

  req.departments.forEach((dept, idx) => {
    const vlanId = (idx + 1) * 10;
    const pcs = Math.max(0, dept.pcs);
    if (pcs > 0) {
      groups.push({
        id: `PCS-${vlanId}`,
        name: `${dept.name} PCs`,
        kind: 'pc',
        model: 'PC',
        vlanId,
        count: pcs,
        portsNeeded: pcs,
      });
    }
  });

  if (totalDeptPrinters > 0) {
    groups.push({
      id: 'PRN-110',
      name: 'Printers',
      kind: 'printer',
      model: 'Printer',
      vlanId: 110,
      count: totalDeptPrinters,
      portsNeeded: totalDeptPrinters,
    });
  }

  const totalAccessPortsNeeded = groups.reduce((sum, g) => sum + g.portsNeeded, 0);
  const accessSwitchCount =
    totalAccessPortsNeeded > 0
      ? Math.ceil(totalAccessPortsNeeded / USABLE_PORTS_PER_ACCESS_SWITCH)
      : 0;

  interface AccessSwitchTracker {
    id: string;
    nextFaPort: number;
    carriedVlans: Set<number>;
    device: Device;
  }

  const accessSwitches: AccessSwitchTracker[] = [];
  for (let i = 0; i < accessSwitchCount; i++) {
    const swId = `SW${i + 1}`;
    const swDevice: Device = {
      id: swId,
      name: swId,
      kind: 'switch',
      model: 'Switch 24p',
      vlans: [],
    };
    devices.push(swDevice);
    accessSwitches.push({
      id: swId,
      nextFaPort: 1,
      carriedVlans: new Set<number>([99]),
      device: swDevice,
    });

    links.push({
      id: `CORE-${swId}`,
      from: { device: 'CORE', port: `Gi1/0/${nextCorePortIndex++}` },
      to: { device: swId, port: 'Gi0/1' },
      kind: 'trunk',
    });
  }

  let swCursor = 0;

  for (const group of groups) {
    let remaining = group.count;
    let part = 1;
    const firstSwAvailable =
      swCursor < accessSwitches.length
        ? USABLE_PORTS_PER_ACCESS_SWITCH - (accessSwitches[swCursor].nextFaPort - 1)
        : remaining;
    const needsSplit = remaining > firstSwAvailable;

    while (remaining > 0 && swCursor < accessSwitches.length) {
      const currentSw = accessSwitches[swCursor];
      const availableOnSw = USABLE_PORTS_PER_ACCESS_SWITCH - (currentSw.nextFaPort - 1);

      if (availableOnSw <= 0) {
        swCursor++;
        continue;
      }

      const allocated = Math.min(remaining, availableOnSw);
      const nodeId = needsSplit ? `${group.id}-${part}` : group.id;
      const nodeName = needsSplit ? `${group.name} (${part})` : group.name;

      devices.push({
        id: nodeId,
        name: nodeName,
        kind: group.kind,
        model: group.model,
        vlanId: group.vlanId,
        count: allocated,
        vlans: [group.vlanId],
      });

      const startPort = currentSw.nextFaPort;
      const endPort = startPort + allocated - 1;
      const portLabel =
        allocated === 1 ? `Fa0/${startPort}` : `Fa0/${startPort}-${endPort}`;

      links.push({
        id: `${currentSw.id}-${nodeId}`,
        from: { device: currentSw.id, port: portLabel },
        to: { device: nodeId, port: 'Eth0' },
        kind: 'access',
      });

      currentSw.nextFaPort += allocated;
      currentSw.carriedVlans.add(group.vlanId);
      remaining -= allocated;
      part++;

      if (currentSw.nextFaPort > USABLE_PORTS_PER_ACCESS_SWITCH) {
        swCursor++;
      }
    }
  }

  for (const tracker of accessSwitches) {
    tracker.device.vlans = Array.from(tracker.carriedVlans).sort((a, b) => a - b);
  }

  return {
    mode,
    devices,
    links,
  };
}
