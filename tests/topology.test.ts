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

describe('topology and design generation', () => {
  it('selects roas mode for small networks (<= 60 devices and no redundancy)', () => {
    const req = makeReq({
      departments: [{ name: 'Admin', pcs: 12, printers: 2 }],
      servers: 2,
      redundancy: false,
    });
    const design = generateDesign(req);
    expect(design.mode).toBe('roas');
    const core = design.devices.find((d) => d.id === 'CORE');
    expect(core?.kind).toBe('switch');
    const r1CoreLink = design.links.find((l) => l.from.device === 'R1' && l.to.device === 'CORE');
    expect(r1CoreLink?.kind).toBe('trunk');
    expect(r1CoreLink?.subnet).toBeUndefined();
  });

  it('switches to l3core mode when total end devices exceed 60', () => {
    const req = makeReq({
      departments: [
        { name: 'Engineering', pcs: 45, printers: 2 },
        { name: 'Operations', pcs: 15, printers: 1 },
      ],
      servers: 2,
      redundancy: false,
    });
    const design = generateDesign(req);
    expect(design.mode).toBe('l3core');
    const core = design.devices.find((d) => d.id === 'CORE');
    expect(core?.kind).toBe('l3switch');
    const r1CoreLink = design.links.find((l) => l.from.device === 'R1' && l.to.device === 'CORE');
    expect(r1CoreLink?.kind).toBe('routed');
    expect(r1CoreLink?.subnet).toBeDefined();
  });

  it('switches to l3core mode and adds info message when redundancy is true on small network', () => {
    const req = makeReq({
      departments: [{ name: 'CafeStaff', pcs: 4, printers: 1 }],
      servers: 1,
      redundancy: true,
    });
    const design = generateDesign(req);
    expect(design.mode).toBe('l3core');
    expect(
      design.messages.some(
        (m) => m.level === 'info' && m.text.toLowerCase().includes('redundancy'),
      ),
    ).toBe(true);
  });

  it('includes FW1 only for clinic and school purposes', () => {
    const officeDesign = generateDesign(makeReq({ purpose: 'office' }));
    const cafeDesign = generateDesign(makeReq({ purpose: 'cafe' }));
    const clinicDesign = generateDesign(makeReq({ purpose: 'clinic' }));
    const schoolDesign = generateDesign(makeReq({ purpose: 'school' }));

    expect(officeDesign.devices.some((d) => d.id === 'FW1')).toBe(false);
    expect(cafeDesign.devices.some((d) => d.id === 'FW1')).toBe(false);
    expect(clinicDesign.devices.some((d) => d.id === 'FW1')).toBe(true);
    expect(schoolDesign.devices.some((d) => d.id === 'FW1')).toBe(true);

    const fwDevice = clinicDesign.devices.find((d) => d.id === 'FW1');
    expect(fwDevice?.kind).toBe('firewall');
  });

  it('allocates ~20% spare ports per 24-port access switch (19 usable host ports)', () => {
    const req = makeReq({
      departments: [{ name: 'Lab', pcs: 38, printers: 0 }],
      servers: 0,
    });
    const design = generateDesign(req);
    const accessSwitches = design.devices.filter((d) => d.id.startsWith('SW'));
    expect(accessSwitches).toHaveLength(2);
  });

  it('adds a third access switch as soon as host ports exceed 38', () => {
    const req = makeReq({
      departments: [{ name: 'Lab', pcs: 39, printers: 0 }],
      servers: 0,
    });
    const design = generateDesign(req);
    const accessSwitches = design.devices.filter((d) => d.id.startsWith('SW'));
    expect(accessSwitches).toHaveLength(3);
  });

  it('names ports properly according to contract (Gi0/0, Gi0/1, Gi1/0/n, Fa0/n)', () => {
    const req = makeReq({ purpose: 'clinic' });
    const design = generateDesign(req);

    for (const link of design.links) {
      expect(link.from.port.length).toBeGreaterThan(0);
      expect(link.to.port.length).toBeGreaterThan(0);
    }

    const r1Links = design.links.filter((l) => l.from.device === 'R1');
    expect(r1Links.some((l) => l.from.port === 'Gi0/0' && l.to.device === 'FW1')).toBe(true);
    expect(r1Links.some((l) => l.from.port === 'Gi0/1' && l.to.device === 'CORE')).toBe(true);

    const swUplinks = design.links.filter((l) => l.to.device.startsWith('SW'));
    for (const uplink of swUplinks) {
      expect(uplink.to.port).toBe('Gi0/1');
      expect(uplink.from.device).toBe('CORE');
      expect(uplink.from.port).toMatch(/^Gi1\/0\/\d+$/);
    }

    const hostLinks = design.links.filter((l) => l.from.device.startsWith('SW'));
    for (const hLink of hostLinks) {
      expect(hLink.from.port).toMatch(/^Fa0\/\d+/);
    }
  });

  it('ensures every port on every device is unique across all links', () => {
    const req = makeReq({
      purpose: 'school',
      departments: [
        { name: 'Faculty', pcs: 25, printers: 3 },
        { name: 'Students', pcs: 80, printers: 4 },
        { name: 'IT', pcs: 6, printers: 1 },
      ],
      servers: 4,
    });
    const design = generateDesign(req);

    const usedPorts = new Set<string>();
    for (const link of design.links) {
      const fromKey = `${link.from.device}:${link.from.port}`;
      const toKey = `${link.to.device}:${link.to.port}`;
      expect(usedPorts.has(fromKey)).toBe(false);
      expect(usedPorts.has(toKey)).toBe(false);
      usedPorts.add(fromKey);
      usedPorts.add(toKey);
    }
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

    const visited = new Set<string>();
    const queue = ['R1'];
    visited.add('R1');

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

  it('attaches servers directly to CORE as individual SRVn nodes', () => {
    const req = makeReq({ servers: 3 });
    const design = generateDesign(req);

    const servers = design.devices.filter((d) => d.kind === 'server');
    expect(servers.map((s) => s.id)).toEqual(['SRV1', 'SRV2', 'SRV3']);

    for (const srv of servers) {
      const link = design.links.find((l) => l.to.device === srv.id);
      expect(link?.from.device).toBe('CORE');
      expect(link?.from.port).toMatch(/^Gi1\/0\/\d+$/);
      expect(link?.kind).toBe('access');
    }
  });

  it('groups PCs by department VLAN and printers into PRN-110', () => {
    const req = makeReq({
      departments: [
        { name: 'Alpha', pcs: 8, printers: 2 },
        { name: 'Beta', pcs: 6, printers: 3 },
      ],
      servers: 0,
    });
    const design = generateDesign(req);

    const pcs10 = design.devices.find((d) => d.id === 'PCS-10');
    const pcs20 = design.devices.find((d) => d.id === 'PCS-20');
    const prn110 = design.devices.find((d) => d.id === 'PRN-110');

    expect(pcs10?.count).toBe(8);
    expect(pcs10?.vlanId).toBe(10);
    expect(pcs20?.count).toBe(6);
    expect(pcs20?.vlanId).toBe(20);
    expect(prn110?.count).toBe(5);
    expect(prn110?.vlanId).toBe(110);
  });

  it('produces completely deterministic output across repeated calls', () => {
    const req = makeReq({
      purpose: 'clinic',
      departments: [
        { name: 'Nursing', pcs: 22, printers: 3 },
        { name: 'Billing', pcs: 14, printers: 1 },
        { name: 'IT', pcs: 4, printers: 1 },
      ],
      servers: 3,
      redundancy: true,
    });

    const run1 = generateDesign(req);
    const run2 = generateDesign(req);

    expect(run1).toEqual(run2);
  });

  it('builds ACLs granting IT full access, isolating departments, and restricting guest Wi-Fi', () => {
    const req = makeReq({
      departments: [
        { name: 'Finance', pcs: 10, printers: 1 },
        { name: 'IT', pcs: 4, printers: 0 },
      ],
      servers: 2,
      guestWifi: true,
    });
    const design = generateDesign(req);

    // IT (VLAN 20) permitted to any
    expect(design.acls[0]).toMatchObject({
      action: 'permit',
      srcVlan: 20,
      dstVlan: 'any',
    });

    // MGMT (VLAN 99) denied from any after IT rule
    expect(
      design.acls.some((r) => r.action === 'deny' && r.srcVlan === 'any' && r.dstVlan === 99),
    ).toBe(true);

    // Finance (VLAN 10) permitted to SERVERS (100) and internet, denied to IT (20)
    expect(
      design.acls.some((r) => r.action === 'permit' && r.srcVlan === 10 && r.dstVlan === 100),
    ).toBe(true);
    expect(
      design.acls.some((r) => r.action === 'deny' && r.srcVlan === 10 && r.dstVlan === 20),
    ).toBe(true);
  });

  it('returns error validation messages without throwing on invalid user input', () => {
    const zeroDeviceReq = makeReq({
      departments: [{ name: 'Empty', pcs: 0, printers: 0 }],
      servers: 0,
      guestWifi: false,
    });
    const res1 = generateDesign(zeroDeviceReq);
    expect(res1.messages.some((m) => m.level === 'error')).toBe(true);
    expect(res1.devices).toEqual([]);

    const noDeptReq = makeReq({ departments: [] });
    const res2 = generateDesign(noDeptReq);
    expect(res2.messages.some((m) => m.level === 'error')).toBe(true);

    const tinyBlockReq = makeReq({
      departments: [{ name: 'Huge', pcs: 500, printers: 10 }],
      baseBlock: '192.168.1.0/28',
    });
    const res3 = generateDesign(tinyBlockReq);
    expect(res3.messages.some((m) => m.level === 'error')).toBe(true);
  });

  it('emits a warning when address space utilization exceeds 85%', () => {
    // 1 dept with 160 PCs -> ceil(160*1.3)+1 = 209 hosts -> /24 (256 addrs)
    // + MGMT (/30 = 4), P2P (/30 = 4), Loopback (/32 = 1) = 265 addresses -> won't fit in /24
    // Let's use /23 (512 addrs): 2 dept of 150 PCs -> two /24s = 512 addrs (>85%)
    // Use 1 dept of 160 PCs (/24 = 256) + 1 dept of 80 PCs (ceil(80*1.3)+1 = 105 -> /25 = 128)
    // + 1 dept of 40 PCs (ceil(40*1.3)+1 = 53 -> /26 = 64) -> 256+128+64+4+4+1 = 457 / 512 = 89.2%
    const req = makeReq({
      departments: [
        { name: 'D1', pcs: 160, printers: 0 },
        { name: 'D2', pcs: 80, printers: 0 },
        { name: 'D3', pcs: 40, printers: 0 },
      ],
      servers: 0,
      guestWifi: false,
      baseBlock: '10.10.0.0/23',
    });
    const design = generateDesign(req);
    expect(design.messages.some((m) => m.level === 'error')).toBe(false);
    expect(design.messages.some((m) => m.level === 'warning')).toBe(true);
  });

  it('buildTopology works standalone with pre-computed vlans and subnets', () => {
    const req = makeReq({ purpose: 'office' });
    const vlans = sizeVlans(req);
    const subnets = allocate(req.baseBlock, vlans, 1, 1);
    const topo = buildTopology(req, vlans, subnets);

    expect(topo.mode).toBe('roas');
    expect(topo.devices.length).toBeGreaterThan(0);
    expect(topo.links.length).toBe(topo.devices.length - 1);
  });
});
