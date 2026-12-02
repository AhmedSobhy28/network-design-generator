import { describe, expect, it } from 'vitest';
import { generateDesign } from '../src/engine/design';
import { sizeVlans } from '../src/engine/sizing';
import { buildTopology } from '../src/engine/topology';
import { allocate } from '../src/engine/vlsm';
import type { Requirements } from '../src/types/network';

function makeReq(overrides: Partial<Requirements> = {}): Requirements {
  return {
    purpose: 'office',
    departments: [
      { name: 'Sales', pcs: 10, printers: 1 },
      { name: 'HR', pcs: 5, printers: 1 },
    ],
    servers: 2,
    guestWifi: true,
    redundancy: false,
    baseBlock: '10.0.0.0/16',
    ...overrides,
  };
}

function expandPortList(portSpec: string): string[] {
  const match = portSpec.match(/^([A-Za-z]+\d+\/)(\d+)-(\d+)$/);
  if (!match) {
    return [portSpec];
  }
  const prefix = match[1];
  const start = Number(match[2]);
  const end = Number(match[3]);
  const expanded: string[] = [];
  for (let p = start; p <= end; p += 1) {
    expanded.push(`${prefix}${p}`);
  }
  return expanded;
}

describe('topology module', () => {
  it('selects roas mode when no firewall, <= 60 end devices, and no redundancy', () => {
    const req = makeReq({
      purpose: 'office',
      departments: [{ name: 'Admin', pcs: 55, printers: 3 }],
      servers: 2,
      redundancy: false,
    });
    const design = generateDesign(req);
    expect(design.mode).toBe('roas');

    const r1 = design.devices.find((d) => d.id === 'R1');
    const core = design.devices.find((d) => d.id === 'CORE');
    expect(r1?.model).toBe('Cisco ISR 4331');
    expect(core?.kind).toBe('switch');
    expect(core?.model).toBe('Catalyst 2960-24TT');

    const r1CoreLink = design.links.find((l) => l.from.device === 'R1' && l.to.device === 'CORE');
    expect(r1CoreLink).toMatchObject({
      from: { device: 'R1', port: 'Gi0/1' },
      to: { device: 'CORE', port: 'Gi1/0/1' },
      kind: 'trunk',
    });
    expect(r1CoreLink?.subnet).toBeUndefined();
  });

  it('switches to l3core mode when total end devices exceed 60', () => {
    const req = makeReq({
      purpose: 'office',
      departments: [{ name: 'Admin', pcs: 56, printers: 3 }],
      servers: 2,
      redundancy: false,
    });
    const design = generateDesign(req);
    expect(design.mode).toBe('l3core');

    const core = design.devices.find((d) => d.id === 'CORE');
    expect(core?.kind).toBe('l3switch');
    expect(core?.model).toBe('Catalyst 3650-24PS');

    const r1CoreLink = design.links.find((l) => l.from.device === 'R1' && l.to.device === 'CORE');
    expect(r1CoreLink).toMatchObject({
      from: { device: 'R1', port: 'Gi0/1' },
      to: { device: 'CORE', port: 'Gi1/0/1' },
      kind: 'routed',
    });
    expect(r1CoreLink?.subnet).toMatch(/\/30$/);
  });

  it('forces l3core mode and inserts FW1 inline for clinic and school even with small device count', () => {
    for (const purpose of ['clinic', 'school'] as const) {
      const req = makeReq({
        purpose,
        departments: [{ name: 'Reception', pcs: 4, printers: 1 }],
        servers: 1,
        redundancy: false,
      });
      const design = generateDesign(req);
      expect(design.mode).toBe('l3core');

      const fw = design.devices.find((d) => d.id === 'FW1');
      expect(fw).toBeDefined();
      expect(fw?.kind).toBe('firewall');
      expect(fw?.model).toBe('ASA 5506-X');

      // R1 Gi0/0 is WAN only (unlinked); R1 Gi0/1 <-> FW1 Gi0/0, FW1 Gi0/1 <-> CORE Gi1/0/1
      expect(design.links.some((l) => l.from.port === 'Gi0/0' && l.from.device === 'R1')).toBe(false);

      const r1FwLink = design.links.find((l) => l.from.device === 'R1' && l.to.device === 'FW1');
      expect(r1FwLink).toMatchObject({
        from: { device: 'R1', port: 'Gi0/1' },
        to: { device: 'FW1', port: 'Gi0/0' },
        kind: 'routed',
      });
      expect(r1FwLink?.subnet).toMatch(/\/30$/);

      const fwCoreLink = design.links.find((l) => l.from.device === 'FW1' && l.to.device === 'CORE');
      expect(fwCoreLink).toMatchObject({
        from: { device: 'FW1', port: 'Gi0/1' },
        to: { device: 'CORE', port: 'Gi1/0/1' },
        kind: 'routed',
      });
      expect(fwCoreLink?.subnet).toMatch(/\/30$/);
      expect(r1FwLink?.subnet).not.toBe(fwCoreLink?.subnet);
    }
  });

  it('caps access switches at 22 host ports (Fa0/1..Fa0/22) and spills onto additional switches', () => {
    const reqExact = makeReq({
      departments: [{ name: 'Lab', pcs: 22, printers: 0 }],
      servers: 0,
    });
    const designExact = generateDesign(reqExact);
    expect(designExact.devices.filter((d) => d.id.startsWith('SW'))).toHaveLength(1);

    const reqOverflow = makeReq({
      departments: [{ name: 'Lab', pcs: 23, printers: 0 }],
      servers: 0,
    });
    const designOverflow = generateDesign(reqOverflow);
    expect(designOverflow.devices.filter((d) => d.id.startsWith('SW'))).toHaveLength(2);
  });

  it('names split endpoint groups with first group PCS-<vlanId> and continuations PCS-<vlanId>-2, -3', () => {
    const req = makeReq({
      departments: [{ name: 'CallCenter', pcs: 50, printers: 0 }],
      servers: 0,
    });
    const design = generateDesign(req);

    const g1 = design.devices.find((d) => d.id === 'PCS-10');
    const g2 = design.devices.find((d) => d.id === 'PCS-10-2');
    const g3 = design.devices.find((d) => d.id === 'PCS-10-3');

    expect(g1?.count).toBe(22);
    expect(g2?.count).toBe(22);
    expect(g3?.count).toBe(6);

    const l1 = design.links.find((l) => l.to.device === 'PCS-10');
    const l2 = design.links.find((l) => l.to.device === 'PCS-10-2');
    const l3 = design.links.find((l) => l.to.device === 'PCS-10-3');

    expect(l1?.from).toEqual({ device: 'SW1', port: 'Fa0/1-22' });
    expect(l1?.to).toEqual({ device: 'PCS-10', port: 'Fa0/1' });
    expect(l2?.from).toEqual({ device: 'SW2', port: 'Fa0/1-22' });
    expect(l2?.to).toEqual({ device: 'PCS-10-2', port: 'Fa0/1' });
    expect(l3?.from).toEqual({ device: 'SW3', port: 'Fa0/1-6' });
    expect(l3?.to).toEqual({ device: 'PCS-10-3', port: 'Fa0/1' });
  });

  it('ensures every physical port on every device is unique with zero port-range overlap', () => {
    const req = makeReq({
      purpose: 'school',
      departments: [
        { name: 'Faculty', pcs: 15, printers: 2 },
        { name: 'Students', pcs: 50, printers: 3 },
        { name: 'IT', pcs: 5, printers: 1 },
      ],
      servers: 4,
    });
    const design = generateDesign(req);

    const usedPhysicalPorts = new Set<string>();
    for (const link of design.links) {
      for (const port of expandPortList(link.from.port)) {
        const key = `${link.from.device}:${port}`;
        expect(usedPhysicalPorts.has(key)).toBe(false);
        usedPhysicalPorts.add(key);
      }
      for (const port of expandPortList(link.to.port)) {
        const key = `${link.to.device}:${port}`;
        expect(usedPhysicalPorts.has(key)).toBe(false);
        usedPhysicalPorts.add(key);
      }
    }
  });

  it('assigns non-colliding management and loopback IPs to router, firewall, core, and access switches', () => {
    const req = makeReq({
      purpose: 'clinic',
      departments: [
        { name: 'WardA', pcs: 25, printers: 2 },
        { name: 'WardB', pcs: 25, printers: 2 },
      ],
      servers: 2,
    });
    const design = generateDesign(req);

    const mgmtSubnet = design.subnets.find((s) => s.vlanId === 99);
    expect(mgmtSubnet).toBeDefined();

    const ips = design.devices
      .map((d) => d.ip)
      .filter((ip): ip is string => Boolean(ip));

    // All assigned device IPs are unique and never equal the MGMT gateway
    expect(new Set(ips).size).toBe(ips.length);
    if (mgmtSubnet?.gateway) {
      expect(ips).not.toContain(mgmtSubnet.gateway);
    }

    const sw1 = design.devices.find((d) => d.id === 'SW1');
    const sw2 = design.devices.find((d) => d.id === 'SW2');
    const fw1 = design.devices.find((d) => d.id === 'FW1');
    expect(fw1?.ip).toBeDefined();
    expect(sw1?.ip).toBeDefined();
    expect(sw2?.ip).toBeDefined();
  });

  it('assigns accurate Packet Tracer models across all device roles', () => {
    const req = makeReq({ purpose: 'school', servers: 1 });
    const design = generateDesign(req);

    expect(design.devices.find((d) => d.kind === 'router')?.model).toBe('Cisco ISR 4331');
    expect(design.devices.find((d) => d.kind === 'firewall')?.model).toBe('ASA 5506-X');
    expect(design.devices.find((d) => d.kind === 'l3switch')?.model).toBe('Catalyst 3650-24PS');
    expect(design.devices.find((d) => d.kind === 'switch')?.model).toBe('Catalyst 2960-24TT');
    expect(design.devices.find((d) => d.kind === 'server')?.model).toBe('Server-PT');
    expect(design.devices.find((d) => d.kind === 'pc')?.model).toBe('PC-PT');
    expect(design.devices.find((d) => d.kind === 'printer')?.model).toBe('Printer-PT');
  });

  it('ensures every device in the topology is reachable from R1 in the link graph', () => {
    const req = makeReq({
      purpose: 'school',
      departments: [
        { name: 'DeptA', pcs: 30, printers: 2 },
        { name: 'DeptB', pcs: 35, printers: 2 },
      ],
      servers: 3,
    });
    const design = generateDesign(req);

    const adj = new Map<string, string[]>();
    for (const dev of design.devices) {
      adj.set(dev.id, []);
    }
    for (const link of design.links) {
      adj.get(link.from.device)?.push(link.to.device);
      adj.get(link.to.device)?.push(link.from.device);
    }

    const visited = new Set<string>(['R1']);
    const queue = ['R1'];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const neighbor of adj.get(curr) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    expect(visited.size).toBe(design.devices.length);
  });

  it('works standalone when calling buildTopology directly with allocated subnets', () => {
    const req = makeReq({ purpose: 'cafe', servers: 0, redundancy: false });
    const vlans = sizeVlans(req);
    const subnets = allocate(req.baseBlock, vlans, 0, 1);
    const topo = buildTopology(req, vlans, subnets);

    expect(topo.mode).toBe('roas');
    expect(topo.links.length).toBe(topo.devices.length - 1);
  });
});
