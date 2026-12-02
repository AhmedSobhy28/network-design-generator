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

// 24-port access switches reserve Fa0/23-24 as spare capacity (~8% spare), capping at 22 host ports (Fa0/1..Fa0/22).
// Note: Generic port labels (Gi0/0, Gi0/1, Gi1/0/n, Fa0/n) must be mapped to the physical interfaces of the chosen Packet Tracer model.
const MAX_HOST_PORTS_PER_ACCESS_SWITCH = 22;

function addIpOffset(ip: string, offset: number): string {
  const parts = ip.split('.').map(Number);
  const baseInt =
    (((parts[0] ?? 0) << 24) >>> 0) +
    ((parts[1] ?? 0) << 16) +
    ((parts[2] ?? 0) << 8) +
    (parts[3] ?? 0);
  const nextInt = (baseInt + offset) >>> 0;
  return [
    (nextInt >>> 24) & 0xff,
    (nextInt >>> 16) & 0xff,
    (nextInt >>> 8) & 0xff,
    nextInt & 0xff,
  ].join('.');
}

function ipToUint32(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (
    (((parts[0] ?? 0) << 24) >>> 0) +
    ((parts[1] ?? 0) << 16) +
    ((parts[2] ?? 0) << 8) +
    (parts[3] ?? 0)
  ) >>> 0;
}

export function buildTopology(
  req: Requirements,
  vlans: Vlan[],
  subnets: Subnet[],
): TopologyResult {
  const totalDeptPcs = req.departments.reduce((sum, d) => sum + Math.max(0, d.pcs), 0);
  const totalDeptPrinters = req.departments.reduce((sum, d) => sum + Math.max(0, d.printers), 0);
  const totalServers = Math.max(0, req.servers);
  const totalEndDevices = totalDeptPcs + totalDeptPrinters + totalServers;

  const hasFirewall = req.purpose === 'clinic' || req.purpose === 'school';
  const mode: TopologyMode =
    !hasFirewall && totalEndDevices <= 60 && !req.redundancy ? 'roas' : 'l3core';

  const devices: Device[] = [];
  const links: Link[] = [];

  const allVlanIds = vlans.map((v) => v.id);
  const vlanSubnets = subnets.filter((s) => s.kind === 'vlan');
  const p2pSubnets = subnets.filter((s) => s.kind === 'p2p');
  const loopbackSubnets = subnets.filter((s) => s.kind === 'loopback');

  const r1Loopback = loopbackSubnets[0]?.firstHost;
  const coreLoopback = loopbackSubnets[1]?.firstHost;
  const mgmtSubnet = vlanSubnets.find((s) => s.vlanId === 99);

  // Gateway is firstHost on VLAN 99; reserve offset +1 for FW1 (if present), then +2, +3... for switches
  let nextMgmtHostOffset = 1;
  const allocateMgmtIp = (): string | undefined => {
    if (!mgmtSubnet) {
      return undefined;
    }
    const candidate = addIpOffset(mgmtSubnet.firstHost, nextMgmtHostOffset);
    if (ipToUint32(candidate) > ipToUint32(mgmtSubnet.lastHost)) {
      return undefined;
    }
    nextMgmtHostOffset += 1;
    return candidate;
  };

  const r1: Device = {
    id: 'R1',
    name: 'R1',
    kind: 'router',
    model: 'Cisco ISR 4331',
    ip: r1Loopback,
    vlans: mode === 'roas' ? [...allVlanIds] : undefined,
  };
  devices.push(r1);

  if (hasFirewall) {
    const fwIp = allocateMgmtIp() ?? p2pSubnets[0]?.lastHost;
    const fw1: Device = {
      id: 'FW1',
      name: 'FW1',
      kind: 'firewall',
      model: 'ASA 5506-X',
      ip: fwIp,
    };
    devices.push(fw1);

    const p2pR1Fw = p2pSubnets[0];
    const p2pFwCore = p2pSubnets[1];

    // Inline firewall path: R1 Gi0/0 remains WAN only; R1 Gi0/1 <-> FW1 Gi0/0, FW1 Gi0/1 <-> CORE Gi1/0/1
    links.push({
      id: 'R1-FW1',
      from: { device: 'R1', port: 'Gi0/1' },
      to: { device: 'FW1', port: 'Gi0/0' },
      kind: 'routed',
      subnet: p2pR1Fw ? `${p2pR1Fw.network}/${p2pR1Fw.prefix}` : undefined,
    });

    const core: Device = {
      id: 'CORE',
      name: 'CORE',
      kind: 'l3switch',
      model: 'Catalyst 3650-24PS',
      ip: coreLoopback,
      vlans: [...allVlanIds],
    };
    devices.push(core);

    links.push({
      id: 'FW1-CORE',
      from: { device: 'FW1', port: 'Gi0/1' },
      to: { device: 'CORE', port: 'Gi1/0/1' },
      kind: 'routed',
      subnet: p2pFwCore ? `${p2pFwCore.network}/${p2pFwCore.prefix}` : undefined,
    });
  } else {
    const coreMgmtIp = mode === 'roas' ? allocateMgmtIp() : undefined;
    const core: Device = {
      id: 'CORE',
      name: 'CORE',
      kind: mode === 'l3core' ? 'l3switch' : 'switch',
      model: mode === 'l3core' ? 'Catalyst 3650-24PS' : 'Catalyst 2960-24TT',
      ip: mode === 'l3core' ? coreLoopback : coreMgmtIp,
      vlans: [...allVlanIds],
    };
    devices.push(core);

    const p2pR1Core = p2pSubnets[0];
    links.push({
      id: 'R1-CORE',
      from: { device: 'R1', port: 'Gi0/1' },
      to: { device: 'CORE', port: 'Gi1/0/1' },
      kind: mode === 'roas' ? 'trunk' : 'routed',
      subnet:
        mode === 'l3core' && p2pR1Core
          ? `${p2pR1Core.network}/${p2pR1Core.prefix}`
          : undefined,
    });
  }

  let nextCorePortIndex = 2;

  const serverSubnet = vlanSubnets.find((s) => s.vlanId === 100);
  for (let i = 0; i < totalServers; i += 1) {
    const srvId = `SRV${i + 1}`;
    let srvIp: string | undefined;
    if (serverSubnet) {
      const candidate = addIpOffset(serverSubnet.firstHost, i + 1);
      if (ipToUint32(candidate) <= ipToUint32(serverSubnet.lastHost)) {
        srvIp = candidate;
      }
    }

    devices.push({
      id: srvId,
      name: srvId,
      kind: 'server',
      model: 'Server-PT',
      vlanId: 100,
      ip: srvIp,
      vlans: [100],
    });

    links.push({
      id: `CORE-${srvId}`,
      from: { device: 'CORE', port: `Gi1/0/${nextCorePortIndex}` },
      to: { device: srvId, port: 'Fa0/1' },
      kind: 'access',
    });
    nextCorePortIndex += 1;
  }

  interface AccessGroup {
    id: string;
    name: string;
    kind: 'pc' | 'printer';
    model: string;
    vlanId: number;
    count: number;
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
        model: 'PC-PT',
        vlanId,
        count: pcs,
      });
    }
  });

  if (totalDeptPrinters > 0) {
    groups.push({
      id: 'PRN-110',
      name: 'Printers',
      kind: 'printer',
      model: 'Printer-PT',
      vlanId: 110,
      count: totalDeptPrinters,
    });
  }

  const totalAccessPortsNeeded = groups.reduce((sum, g) => sum + g.count, 0);
  const accessSwitchCount =
    totalAccessPortsNeeded > 0
      ? Math.ceil(totalAccessPortsNeeded / MAX_HOST_PORTS_PER_ACCESS_SWITCH)
      : 0;

  interface AccessSwitchTracker {
    id: string;
    nextFaPort: number;
    carriedVlans: Set<number>;
    device: Device;
  }

  const accessSwitches: AccessSwitchTracker[] = [];
  for (let i = 0; i < accessSwitchCount; i += 1) {
    const swId = `SW${i + 1}`;
    const swDevice: Device = {
      id: swId,
      name: swId,
      kind: 'switch',
      model: 'Catalyst 2960-24TT',
      ip: allocateMgmtIp(),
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
      from: { device: 'CORE', port: `Gi1/0/${nextCorePortIndex}` },
      to: { device: swId, port: 'Gi0/1' },
      kind: 'trunk',
    });
    nextCorePortIndex += 1;
  }

  let swCursor = 0;

  for (const group of groups) {
    let remaining = group.count;
    let part = 1;

    while (remaining > 0 && swCursor < accessSwitches.length) {
      const currentSw = accessSwitches[swCursor];
      const availableOnSw = MAX_HOST_PORTS_PER_ACCESS_SWITCH - (currentSw.nextFaPort - 1);

      if (availableOnSw <= 0) {
        swCursor += 1;
        continue;
      }

      const allocated = Math.min(remaining, availableOnSw);
      const nodeId = part === 1 ? group.id : `${group.id}-${part}`;
      const nodeName = part === 1 ? group.name : `${group.name} (${part})`;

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
        to: { device: nodeId, port: 'Fa0/1' },
        kind: 'access',
      });

      currentSw.nextFaPort += allocated;
      currentSw.carriedVlans.add(group.vlanId);
      remaining -= allocated;
      part += 1;

      if (currentSw.nextFaPort > MAX_HOST_PORTS_PER_ACCESS_SWITCH) {
        swCursor += 1;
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
