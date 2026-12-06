import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { cableFor, CATALOG, CATEGORIES, isEndDevice, modelsFor } from '../src/engine/catalog';
import { buildCablingTable } from '../src/generators/cabling';
import { generateConfigs, portRanges } from '../src/generators/configs';
import { buildMatrix } from '../src/generators/matrix';
import { buildAll } from '../src/hooks/useDesign';
import type { Category, DeviceInput, Project } from '../src/types/project';
import { EXAMPLES } from '../src/utils/examples';
import { intToIp, ipToInt } from '../src/utils/ipv4';

const ex = (id: string): Project => EXAMPLES.find((e) => e.id === id)!.project;
const errors = (p: Project): string[] => buildDesign(p).messages.filter((m) => m.level === 'error').map((m) => m.text);

describe('cable rules', () => {
  it('uses straight-through for unlike devices and cross-over for like devices', () => {
    expect(cableFor('pc', 'switch', false)).toBe('Copper Straight-Through');
    expect(cableFor('router', 'switch', false)).toBe('Copper Straight-Through');
    expect(cableFor('router', 'l3switch', false)).toBe('Copper Straight-Through');
    expect(cableFor('switch', 'switch', false)).toBe('Copper Cross-Over');
    expect(cableFor('router', 'router', false)).toBe('Copper Cross-Over');
    expect(cableFor('l3switch', 'switch', false)).toBe('Copper Cross-Over');
    expect(cableFor('firewall', 'router', false)).toBe('Copper Cross-Over');
    expect(cableFor('ap', 'switch', false)).toBe('Copper Straight-Through');
    expect(cableFor('router', 'router', true)).toBe('Serial DCE');
  });
});

describe('two sites example', () => {
  const d = buildDesign(ex('two-sites'));
  it('builds without errors', () => {
    expect(errors(ex('two-sites'))).toEqual([]);
  });
  it('places every device with a unique name and adds the ISP stand-in', () => {
    const names = d.devices.map((x) => x.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('ISP');
    expect(d.devices.filter((x) => x.category === 'pc')).toHaveLength(10);
  });
  it('adds a switch for the branch LAN that had none', () => {
    const auto = d.devices.filter((x) => x.auto && x.category === 'switch');
    expect(auto).toHaveLength(1);
    expect(auto[0].networkIds).toEqual(['n2']);
  });
  it('never uses a port twice on one device', () => {
    const seen = new Set<string>();
    for (const l of d.links) {
      for (const end of [l.from, l.to]) {
        const key = `${end.device}:${end.port}`;
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
      }
    }
  });
  it('gives the serial link DCE on the first router, serial ports and a cable type', () => {
    const wan = d.links.find((l) => l.networkId === 'n3')!;
    expect(wan.cable).toBe('Serial DCE');
    expect(wan.from.port).toMatch(/^Serial0\/0\/0$/);
    expect(wan.to.port).toMatch(/^Serial0\/0\/0$/);
    expect(wan.dce).toBeDefined();
  });
  it('cross-over between routers on ethernet, straight to switches', () => {
    const toSwitch = d.links.filter((l) => l.kind === 'uplink' && l.from.device.startsWith('R'));
    expect(toSwitch.every((l) => l.cable === 'Copper Straight-Through')).toBe(true);
    const hosts = d.links.filter((l) => l.kind === 'access');
    expect(hosts.every((l) => l.cable === 'Copper Straight-Through')).toBe(true);
  });
  it('carves non-overlapping subnets inside the base block', () => {
    const ranges = d.subnets.map((s) => {
      const parts = s.network.split('.').map(Number);
      const start = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
      return [start, start + Math.pow(2, 32 - s.prefix)];
    });
    ranges.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ranges.length; i += 1) expect(ranges[i][0]).toBeGreaterThanOrEqual(ranges[i - 1][1]);
    expect(d.subnets.every((s) => s.network.startsWith('10.0.'))).toBe(true);
    expect(d.subnets.filter((s) => s.type === 'WAN').every((s) => s.prefix === 30)).toBe(true);
  });
  it('sizes LANs with growth room', () => {
    const hq = d.subnets.find((s) => s.name === 'HQ LAN')!;
    expect(hq.usableHosts).toBeGreaterThanOrEqual(hq.requiredHosts);
    expect(hq.requiredHosts).toBeGreaterThanOrEqual(9 * 1.25);
  });
  it('routes each router to the other LAN and the internet', () => {
    const r1 = d.routes.filter((r) => r.device === 'R1');
    const r2 = d.routes.filter((r) => r.device === 'R2');
    expect(r1.some((r) => r.destination === d.subnets.find((s) => s.name === 'Branch LAN')!.network)).toBe(true);
    expect(r2.some((r) => r.destination === '0.0.0.0')).toBe(true);
    expect(r1.some((r) => r.destination === '0.0.0.0')).toBe(true);
  });
  it('pings: all LAN pairs allowed, internet allowed', () => {
    const m = buildMatrix(d);
    expect(m.length).toBeGreaterThan(0);
    expect(m.every((r) => r.allowed)).toBe(true);
    expect(m.some((r) => r.toNetwork.startsWith('Internet'))).toBe(true);
  });
  it('same-LAN ping to a DHCP host targets its expected pool address, not the gateway', () => {
    const m = buildMatrix(d);
    const row = m.find((r) => r.from === 'PC1' && r.to === 'PC2')!;
    const hq = d.subnets.find((s) => s.name === 'HQ LAN')!;
    const expected = intToIp(ipToInt(hq.dhcpRange!.first) + 1);
    expect(row.target).toBe(expected);
    expect(row.pingCommand).toBe(`ping ${expected}`);
    expect(row.reason).toContain('Expected DHCP address');
  });
  it('config of R1 has serial clock rate only on the DCE side, NAT and routes', () => {
    const cfgs = generateConfigs(d);
    const text = (name: string) => cfgs.find((c) => c.hostname === name)!.lines.map((l) => l.cmd).join('\n');
    const dce = d.links.find((l) => l.networkId === 'n3')!.dce!;
    const other = dce === 'R1' ? 'R2' : 'R1';
    expect(text(dce)).toContain('clock rate');
    expect(text(other)).not.toContain('clock rate');
    expect(text('R1')).toContain('ip nat inside source list 1 interface');
    expect(text('R1')).toContain('ip dhcp pool');
    expect(text('R1')).toContain('ip route 0.0.0.0 0.0.0.0');
    expect(text('R2')).toContain('ip route');
  });
  it('cabling table has one row per link with ports and cable', () => {
    const rows = buildCablingTable(d);
    expect(rows).toHaveLength(d.links.length);
    expect(rows.every((r) => r.fromPort && r.toPort && r.cable)).toBe(true);
  });
});

describe('campus example (layer 3 switch)', () => {
  const p = ex('campus');
  const d = buildDesign(p);
  it('builds', () => expect(errors(p)).toEqual([]));
  it('uses SVIs, access VLAN ports and a routed WAN port on the layer 3 switch', () => {
    const t = generateConfigs(d).find((c) => c.hostname === 'MLS1')!.lines.map((l) => l.cmd).join('\n');
    expect(t).toContain('ip routing');
    expect(t).toContain('interface Vlan10');
    expect(t).toContain('interface Vlan20');
    expect(t).toContain('no switchport');
    expect(t).toContain('switchport access vlan 30');
    expect(t).toContain('ip access-group ISOLATE-GUEST in');
    expect(t).toContain('deny ip');
  });
  it('puts L2 switches in the same VLAN as their LAN', () => {
    const t = generateConfigs(d).find((c) => c.hostname === 'SW1')!.lines.map((l) => l.cmd).join('\n');
    expect(t).toContain('vlan 10');
    expect(t).toContain('switchport access vlan 10');
    expect(t).toContain('ip default-gateway');
  });
  it('isolated guest cannot ping others but others cannot ping it, and internet works', () => {
    const m = buildMatrix(d);
    const guestOut = m.find((r) => r.fromNetwork === 'Guest' && r.toNetwork === 'Staff')!;
    const guestIn = m.find((r) => r.fromNetwork === 'Staff' && r.toNetwork === 'Guest')!;
    const guestNet = m.find((r) => r.fromNetwork === 'Guest' && r.toNetwork.startsWith('Internet'))!;
    expect(guestOut.allowed).toBe(false);
    expect(guestIn.allowed).toBe(false);
    expect(guestNet.allowed).toBe(true);
  });
  it('layer 3 switch to router link is straight-through', () => {
    const wan = d.links.find((l) => l.networkId === 'n4')!;
    expect(wan.cable).toBe('Copper Straight-Through');
  });
  it('server addresses are static and PCs use DHCP in Staff', () => {
    const srv = d.addresses.filter((a) => a.device.startsWith('SRV'));
    expect(srv.every((a) => a.mode === 'static' && a.ip)).toBe(true);
    expect(d.addresses.filter((a) => a.device.startsWith('PC')).every((a) => a.mode === 'dhcp')).toBe(true);
  });
});

describe('growth and auto switches', () => {
  it('adds switches when a switch has too few ports', () => {
    const p: Project = {
      name: 'big',
      baseBlock: '10.0.0.0/16',
      networks: [{ id: 'n1', name: 'Big', type: 'LAN' }],
      devices: [
        { id: 'a', category: 'router', model: '1941', quantity: 1, networks: ['n1'] },
        { id: 'b', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
        { id: 'c', category: 'pc', model: 'PC-PT', quantity: 60, networks: ['n1'] },
      ],
    };
    const d = buildDesign(p);
    expect(errors(p)).toEqual([]);
    expect(d.devices.filter((x) => x.category === 'switch').length).toBeGreaterThanOrEqual(3);
    const seen = new Set<string>();
    for (const l of d.links) for (const e of [l.from, l.to]) {
      const k = `${e.device}:${e.port}`;
      expect(seen.has(k), k).toBe(false);
      seen.add(k);
    }
    expect(d.links.filter((l) => l.kind === 'access')).toHaveLength(60);
  });
});

describe('errors (user is in control, bad input is explained)', () => {
  const base = ex('two-sites');
  it('rejects a bad base block', () => {
    expect(errors({ ...base, baseBlock: 'nope' })[0]).toMatch(/Invalid base block/);
  });
  it('rejects a base block that is too small', () => {
    expect(errors({ ...base, baseBlock: '10.0.0.0/28' }).join(' ')).toMatch(/too small/);
  });
  it('rejects no devices, but invents a LAN when none was given', () => {
    expect(errors({ ...base, devices: [] }).join(' ')).toMatch(/at least one device/);
    const d = buildDesign({ ...base, networks: [], devices: base.devices.map((x) => ({ ...x, networks: [] })) });
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(d.networks.some((n) => n.type === 'LAN')).toBe(true);
  });
  it('accepts two routers in one LAN: first is the gateway, the spare wires in like a device', () => {
    const p: Project = { ...base, devices: [...base.devices, { id: 'x', category: 'router', model: '2901', quantity: 1, networks: ['n1'] }] };
    const d = buildDesign(p);
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(d.addresses.filter((a) => a.mode === 'gateway' && a.networkId === 'n1')).toHaveLength(1);
    // two-sites already has R1 and R2, so the extra router is R3
    const spare = d.addresses.find((a) => a.device === 'R3' && a.networkId === 'n1');
    expect(spare?.mode).toBe('static');
    expect(d.links.some((l) => l.from.device === 'R3' || l.to.device === 'R3')).toBe(true);
  });
  it('rejects a PC placed on a WAN, in plain words', () => {
    const p: Project = { ...base, devices: [...base.devices, { id: 'x', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n3'] }] };
    expect(errors(p).join(' ')).toMatch(/can't plug into the WAN/);
  });
  it('rejects a router that runs out of ports', () => {
    const p: Project = {
      name: 'x', baseBlock: '10.0.0.0/16',
      networks: [1, 2, 3].map((i) => ({ id: `n${i}`, name: `L${i}`, type: 'LAN' as const })),
      devices: [
        { id: 'a', category: 'router', model: '1941', quantity: 1, networks: ['n1', 'n2', 'n3'] },
        { id: 'b', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n1'] },
      ],
    };
    expect(errors(p).join(' ')).toMatch(/run out of Ethernet ports/);
  });
  it('rejects serial on a model without serial and invalid quantity', () => {
    const p: Project = { ...base, networks: base.networks.map((n) => (n.id === 'n3' ? { ...n, medium: 'serial' as const } : n)), devices: base.devices.map((x) => (x.id === 'd2' ? { ...x, model: '5506-X', category: 'firewall' as const } : x)) };
    expect(errors(p).join(' ')).toMatch(/no serial support/);
    expect(errors({ ...base, devices: base.devices.map((x, i) => (i === 3 ? { ...x, quantity: 0 } : x)) }).join(' ')).toMatch(/whole number/);
  });
  it('rejects a WAN with three devices', () => {
    const p: Project = { ...base, devices: [...base.devices, { id: 'x', category: 'router', model: '2901', quantity: 1, networks: ['n3'] }] };
    expect(errors(p).join(' ')).toMatch(/point-to-point/);
  });
});

describe('single LAN and firewall', () => {
  it('single LAN has no routes and no ISP', () => {
    const d = buildDesign(ex('single'));
    expect(d.routes).toHaveLength(0);
    expect(d.devices.some((x) => x.name.startsWith('ISP'))).toBe(false);
    expect(errors(ex('single'))).toEqual([]);
  });
  it('firewall edge gets nameif/security-level and nat, with a LAN behind it', () => {
    const p: Project = {
      name: 'fw', baseBlock: '10.1.0.0/16',
      networks: [{ id: 'n1', name: 'Office', type: 'LAN', dhcp: true }, { id: 'n2', name: 'Net', type: 'WAN' }],
      devices: [
        { id: 'a', category: 'firewall', model: '5506-X', quantity: 1, networks: ['n1', 'n2'] },
        { id: 'b', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n1'] },
      ],
    };
    const d = buildDesign(p);
    expect(errors(p)).toEqual([]);
    const t = generateConfigs(d).find((c) => c.hostname === 'FW1')!.lines.map((l) => l.cmd).join('\n');
    expect(t).toContain('nameif outside');
    expect(t).toContain('security-level 0');
    expect(t).toContain('nameif inside');
    expect(t).toContain('route outside 0.0.0.0 0.0.0.0');
    // dhcp falls back to static behind a firewall
    expect(d.addresses.filter((a) => a.device.startsWith('PC')).every((a) => a.mode === 'static')).toBe(true);
    expect(d.messages.some((m) => /DHCP was replaced/.test(m.text))).toBe(true);
  });
});

describe('base block typed with host bits set', () => {
  // The engine clears the host bits when it carves the subnets, so 10.0.0.5/16 gives the same
  // networks as 10.0.0.0/16. The config text has to use the same address: a list written with
  // 10.0.0.5 and a /16 wildcard matches nothing, so NAT and the isolation list would do nothing.
  const p: Project = {
    name: 'host bits', baseBlock: '10.0.0.5/16', growthPercent: 25,
    networks: [
      { id: 'n1', name: 'Office', type: 'LAN' },
      { id: 'n2', name: 'Guest', type: 'LAN', isolated: true },
      { id: 'n3', name: 'Net', type: 'WAN' },
    ],
    devices: [
      { id: 'd1', category: 'router', model: '2911', quantity: 1, networks: ['n1', 'n2', 'n3'] },
      { id: 'd2', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
      { id: 'd3', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n2'] },
      { id: 'd4', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n1'] },
      { id: 'd5', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n2'] },
    ],
  };
  it('carves the same subnets as the clean block', () => {
    expect(errors(p)).toEqual([]);
    const clean = buildDesign({ ...p, baseBlock: '10.0.0.0/16' });
    expect(buildDesign(p).subnets.map((s) => `${s.network}/${s.prefix}`)).toEqual(clean.subnets.map((s) => `${s.network}/${s.prefix}`));
  });
  it('names the network address in the NAT list and the isolation list', () => {
    const r1 = generateConfigs(buildDesign(p)).find((c) => c.hostname === 'R1')!.lines.map((l) => l.cmd).join('\n');
    expect(r1).toContain('access-list 1 permit 10.0.0.0 0.0.255.255');
    expect(r1).toContain(' deny ip 10.0.0.8 0.0.0.7 10.0.0.0 0.0.255.255');
    expect(r1).not.toContain('10.0.0.5');
  });
});

describe('two internet links', () => {
  // Two routers, each with its own provider stand-in. A ping row must name the provider on the
  // source's own link: the other provider is not reachable from there, so that ping would fail.
  const p: Project = {
    name: 'two isps', baseBlock: '10.0.0.0/16', growthPercent: 25,
    networks: [
      { id: 'n1', name: 'LAN A', type: 'LAN' },
      { id: 'n2', name: 'LAN B', type: 'LAN' },
      { id: 'w1', name: 'Internet A', type: 'WAN', medium: 'ethernet' },
      { id: 'w2', name: 'Internet B', type: 'WAN', medium: 'ethernet' },
    ],
    devices: [
      { id: 'd1', category: 'router', model: '2911', quantity: 1, networks: ['n1', 'w1'] },
      { id: 'd2', category: 'router', model: '2911', quantity: 1, networks: ['n2', 'w2'] },
      { id: 'd3', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
      { id: 'd4', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n2'] },
      { id: 'd5', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n1'] },
      { id: 'd6', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n2'] },
    ],
  };
  const d = buildDesign(p);
  const m = buildMatrix(d);
  const ipOf = (name: string): string => d.addresses.find((a) => a.device === name)!.ip;
  it('builds with one provider stand-in per link', () => {
    expect(errors(p)).toEqual([]);
    expect(d.devices.filter((x) => x.name.startsWith('ISP')).map((x) => x.name)).toEqual(['ISP', 'ISP2']);
  });
  it('each LAN pings the provider on its own edge link', () => {
    const a = m.find((r) => r.fromNetwork === 'LAN A' && r.toNetwork.startsWith('Internet'))!;
    const b = m.find((r) => r.fromNetwork === 'LAN B' && r.toNetwork.startsWith('Internet'))!;
    expect(a.allowed && b.allowed).toBe(true);
    expect(a.to).toBe('ISP');
    expect(a.target).toBe(ipOf('ISP'));
    expect(b.to).toBe('ISP2');
    expect(b.target).toBe(ipOf('ISP2'));
    expect(b.reason).toContain('toward ISP2');
  });
});

describe('catalog vs the user\'s own Packet Tracer (screenshots, Dec 3 2026)', () => {
  // Exactly the models visible in his palette, per category.
  const hisRouters = ['PT8200', '4331', '4321', 'IR8340', '1941', '2901', '2911', '819IOX', '819HGW', '829', '1240', 'IR1101', 'PT-Router', 'PT-Empty', '1841', '2620XM', '2621XM', '2811'];
  const hisSwitches = ['2960', 'Switch-PT', 'PT-Empty', '3560-24PS', '3650-24PS', 'IE 2000', 'IE-3400', 'IE-9320', 'PT-Bridge', '2950-24', '2950T'];
  const hisSecurity = ['ISA3000', '5506', '5505', 'Cyber Observer'];
  const hisWireless = ['Meraki', 'LAP-PT', '3702i', 'WLC', '3504', '2504', 'Home Router', 'AP-PT', 'AP-PT-A', 'AP-PT-AC', 'AP-PT-N', 'WRT300N', 'Home Gateway', 'Cell Tower', 'CO Server'];
  const names = (cats: string[]): string[] => CATALOG.filter((m) => cats.includes(m.category)).map((m) => m.ptName);
  it('offers exactly the routers in his Packet Tracer, no more, no less', () => {
    expect(names(['router']).sort()).toEqual([...hisRouters].sort());
  });
  it('offers exactly the switches in his Packet Tracer (L2 and L3), no more, no less', () => {
    expect(names(['switch', 'l3switch']).sort()).toEqual([...hisSwitches].sort());
  });
  it('offers only security devices from his Packet Tracer', () => {
    // Cyber Observer is a monitoring device that passes no traffic; the engine does not model it.
    const ours = names(['firewall']);
    for (const name of ours) expect(hisSecurity).toContain(name);
    expect(ours).toContain('5506');
  });
  it('offers only access points from his Packet Tracer', () => {
    // Controllers (WLC/3504/2504), consumer gateways, Cell Tower, CO Server, Meraki and LAP-PT
    // are not modeled: the engine only wires standalone AP uplinks.
    const ours = names(['ap']);
    for (const name of ours) expect(hisWireless).toContain(name);
    expect(ours).toContain('AP-PT');
  });
});

describe('every listed model builds (bug audit, Dec 3 2026)', () => {
  // Ahmed picked PT-Switch and got "run out of Ethernet ports (0 in total)": a listed model
  // must never fail to build. Every dropdown model, alone and with 1-2 PCs, must design cleanly.
  const lan = { id: 'n1', name: 'LAN 1', type: 'LAN' as const, dhcp: true };
  const projectFor = (modelId: string, pcs: number): Project => ({
    name: 'audit',
    baseBlock: '10.0.0.0/16',
    networks: [lan],
    devices: [
      { id: 'd1', category: CATALOG.find((m) => m.id === modelId)!.category, model: modelId, quantity: 1, networks: ['n1'] },
      ...(pcs > 0 ? [{ id: 'd2', category: 'pc' as const, model: 'PC-PT', quantity: pcs, networks: ['n1'] }] : []),
    ],
  });
  for (const m of CATALOG) {
    it(`${m.label} builds alone and with 1-2 PCs`, () => {
      for (const pcs of [0, 1, 2]) {
        expect(errors(projectFor(m.id, pcs)), `${m.id} with ${pcs} PCs`).toEqual([]);
      }
    });
  }
});

describe('port ranges', () => {
  it('groups consecutive ports', () => {
    expect(portRanges(['FastEthernet0/1', 'FastEthernet0/2', 'FastEthernet0/3', 'FastEthernet0/7', 'GigabitEthernet0/2'])).toEqual([
      'FastEthernet0/1 - 3',
      'FastEthernet0/7',
      'GigabitEthernet0/2',
    ]);
  });
});

describe('cabling steps', () => {
  it('tells the user what to click in Packet Tracer', () => {
    const rows = buildCablingTable(buildDesign(ex('two-sites')));
    expect(rows[0].steps).toMatch(/^Choose the .* cable, click .*, pick .*, then click .* and pick .*\.$/);
    const serial = rows.find((r) => r.cable === 'Serial DCE')!;
    expect(serial.steps).toContain('Serial DCE');
  });
});

const errorsOf = (p: Project): string[] => buildDesign(p).messages.filter((m) => m.level === 'error').map((m) => m.text);

/** Ahmed's campus design from Dec 3: one LAN "local", devices added with no network picked. */
const campus = (): Project => ({
  name: 'Small campus',
  baseBlock: '10.0.0.0/16',
  growthPercent: 25,
  networks: [],
  devices: [
    { id: 'd1', category: 'router', model: 'ISR4321', quantity: 3, networks: [] },
    { id: 'd2', category: 'switch', model: 'PT-Switch', quantity: 4, networks: [] },
    { id: 'd3', category: 'pc', model: 'PC-PT', quantity: 4, networks: [] },
    { id: 'd4', category: 'laptop', model: 'Laptop-PT', quantity: 2, networks: [] },
    { id: 'd5', category: 'printer', model: 'Printer-PT', quantity: 2, networks: [] },
  ],
});

describe('beginner inference', () => {
  it('builds the campus design with unassigned devices: zero errors', () => {
    expect(errorsOf(campus())).toEqual([]);
  });

  it('gives every router its own LAN and cables every device', () => {
    const d = buildDesign(campus());
    expect(d.devices.filter((x) => x.category === 'router')).toHaveLength(3);
    const gw = d.addresses.filter((a) => a.mode === 'gateway');
    expect(gw.map((a) => a.device).sort()).toEqual(['R1', 'R2', 'R3']);
    expect(d.subnets.filter((s) => s.type === 'LAN' && s.gateway).length).toBeGreaterThanOrEqual(3);
    for (const dev of d.devices) {
      expect(d.links.some((l) => l.from.device === dev.name || l.to.device === dev.name)).toBe(true);
    }
  });

  it('gives each router a switch and groups end devices by type, two per switch', () => {
    const d = buildDesign(campus());
    const swOf = (name: string): string => {
      const l = d.links.find((x) => (x.from.device === name || x.to.device === name));
      return l!.from.device === name ? l!.to.device : l!.from.device;
    };
    const lanOf = (name: string): string => d.devices.find((x) => x.name === name)!.networkIds[0];
    expect(new Set(['SW1', 'SW2', 'SW3', 'SW4'].map(lanOf)).size).toBe(3);
    expect(swOf('PRN1')).toBe(swOf('PRN2'));
    expect(swOf('LAP1')).toBe(swOf('LAP2'));
    expect(swOf('PC1')).toBe(swOf('PC2'));
    expect(swOf('PC3')).toBe(swOf('PC4'));
  });

  it('links the routers directly (R2 - R1 - R3), no switch joins them, serial when Gigabit ports run out', () => {
    const d = buildDesign(campus());
    const wan = d.links.filter((l) => l.kind === 'wan');
    expect(wan).toHaveLength(2);
    const pairs = wan.map((l) => [l.from.device, l.to.device].sort().join('-')).sort();
    expect(pairs).toEqual(['R1-R2', 'R1-R3']);
    expect(wan.every((l) => l.cable === 'Serial DCE' && l.dce)).toBe(true);
    expect(d.devices.filter((x) => x.auto)).toHaveLength(0);
    expect(d.messages.some((m) => m.text.includes('NIM-2T') && m.text.includes('R1'))).toBe(true);
    const subnets = d.subnets.filter((s) => s.type === 'WAN');
    expect(subnets.every((s) => s.prefix === 30)).toBe(true);
  });

  it('every router has routes to every other LAN', () => {
    const r = buildAll(campus());
    expect(r.errors).toEqual([]);
    const lanCount = r.design.subnets.filter((s) => s.type === 'LAN' && s.gateway).length;
    for (const g of ['R1', 'R2', 'R3']) {
      expect(r.design.routes.filter((x) => x.device === g && x.destination !== '0.0.0.0').length).toBeGreaterThanOrEqual(lanCount - 1);
      expect(r.configs.find((c) => c.hostname === g)).toBeDefined();
    }
  });

  it('uses direct /30 router links when the routers have enough ports', () => {
    const p = campus();
    p.devices = p.devices.map((x) => (x.category === 'router' ? { ...x, model: '2911' } : x));
    const d = buildDesign(p);
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(d.links.filter((l) => l.kind === 'wan')).toHaveLength(2);
  });

  it('invents "My LAN" for a single router with no networks', () => {
    const p = campus();
    p.networks = [];
    p.devices = p.devices.map((x) => (x.category === 'router' ? { ...x, quantity: 1 } : x));
    const d = buildDesign(p);
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(d.networks.some((n) => n.type === 'LAN' && n.name === 'My LAN')).toBe(true);
  });

  it('spreads gateways over several LANs instead of erroring', () => {
    const p = campus();
    p.networks = [
      { id: 'n1', name: 'A', type: 'LAN', dhcp: true },
      { id: 'n2', name: 'B', type: 'LAN', dhcp: true },
    ];
    p.devices = [
      { id: 'd1', category: 'router', model: 'ISR4321', quantity: 2, networks: [] },
      { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 2, networks: [] },
    ];
    expect(errorsOf(p)).toEqual([]);
  });

  it('explains in plain words when an end device is pinned to a WAN', () => {
    const p: Project = {
      name: 'x',
      baseBlock: '10.0.0.0/16',
      networks: [
        { id: 'n1', name: 'office', type: 'LAN' },
        { id: 'n2', name: 'uplink', type: 'WAN', medium: 'ethernet' },
      ],
      devices: [
        { id: 'd1', category: 'router', model: 'ISR4321', quantity: 1, networks: ['n1', 'n2'] },
        { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n2'] },
      ],
    };
    const errs = buildAll(p);
    expect(errs.errors.length).toBeGreaterThan(0);
    expect(errs.errors[0]).toContain("can't plug into the WAN");
    expect(errs.rowErrors.d2).toContain("can't plug into the WAN");
  });
});

/** Deterministic RNG so failures reproduce. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('random beginner combos never error', () => {
  const rnd = mulberry32(20261203);
  const pickQty = (cat: Category): number => {
    const caps: Partial<Record<Category, number>> = { router: 3, switch: 4, l3switch: 2, firewall: 2, pc: 6, laptop: 4, printer: 3, server: 2, ap: 3 };
    return Math.floor(rnd() * ((caps[cat] ?? 3) + 1));
  };
  for (let round = 0; round < 60; round += 1) {
    it(`combo ${round + 1}`, () => {
      const devices: DeviceInput[] = [];
      for (const cat of CATEGORIES) {
        const q = pickQty(cat);
        if (q === 0) continue;
        const models = modelsFor(cat);
        const model = models[Math.floor(rnd() * models.length)];
        devices.push({ id: `d${devices.length + 1}`, category: cat, model: model.id, quantity: q, networks: [] });
      }
      if (devices.length === 0) devices.push({ id: 'd1', category: 'pc', model: 'PC-PT', quantity: 1, networks: [] });
      const p: Project = { name: `combo ${round + 1}`, baseBlock: '10.0.0.0/16', growthPercent: 25, networks: [], devices };
      const errs = errorsOf(p);
      expect(errs).toEqual([]);
    });
  }
});

describe('office example (departments behind one layer 3 core)', () => {
  const p = ex('office');
  const d = buildDesign(p);
  it('builds with zero errors', () => expect(errors(p)).toEqual([]));
  it('has the full house: 48 devices, 47 cables, one auto ISP', () => {
    expect(d.devices).toHaveLength(48);
    expect(d.links).toHaveLength(47);
    expect(d.devices.filter((x) => x.name === 'ISP' && x.auto)).toHaveLength(1);
  });
  it('gives every department its own LAN, VLAN and subnet, biggest first', () => {
    const byName = new Map(d.subnets.map((s) => [s.name, s]));
    expect(byName.get('Workers')?.vlanId).toBe(50);
    expect(byName.get('Workers')?.network).toBe('10.0.0.0');
    expect(byName.get('Workers')?.prefix).toBe(27);
    for (const [name, vlan] of [['CEO Office', 10], ['Managers', 20], ['HR', 30], ['Accounting', 40], ['IT and Server Room', 60]] as const) {
      expect(byName.get(name)?.vlanId).toBe(vlan);
      expect(byName.get(name)?.prefix).toBe(28);
    }
  });
  it('keeps hosts off the core: access switches carry every end device', () => {
    const onCore = d.links.filter((l) => l.kind === 'access' && (l.from.device === 'MLS1' || l.to.device === 'MLS1'));
    expect(onCore).toEqual([]);
    const uplinks = d.links.filter((l) => l.kind === 'uplink' && (l.from.device === 'MLS1' || l.to.device === 'MLS1'));
    expect(uplinks).toHaveLength(7);
  });
  it('phones and attendance terminals get fixed addresses so every ping target is known', () => {
    const fixed = d.addresses.filter((a) => a.device.startsWith('PH') || a.device.startsWith('DEV'));
    expect(fixed.length).toBeGreaterThan(0);
    expect(fixed.every((a) => a.mode === 'static' && a.ip !== '')).toBe(true);
  });
  it('uses the PT cable rules: cross-over switch-to-core and router-to-router, straight otherwise', () => {
    const uplink = d.links.find((l) => l.kind === 'uplink')!;
    expect(uplink.cable).toBe('Copper Cross-Over');
    const isp = d.links.find((l) => l.from.device === 'ISP' || l.to.device === 'ISP')!;
    expect(isp.cable).toBe('Copper Cross-Over');
    expect(d.links.filter((l) => l.kind === 'access').every((l) => l.cable === 'Copper Straight-Through')).toBe(true);
  });
  it('edge router carries a route to every department and a default to the internet', () => {
    const routes = d.routes.filter((r) => r.device === 'R1');
    const lans = d.subnets.filter((s) => s.type === 'LAN');
    for (const s of lans) expect(routes.some((r) => r.destination === s.network)).toBe(true);
    expect(routes.some((r) => r.destination === '0.0.0.0')).toBe(true);
  });
  it('core config routes the VLANs; edge config does NAT and the routes', () => {
    const t = generateConfigs(d);
    const mls = t.find((c) => c.hostname === 'MLS1')!.lines.map((l) => l.cmd).join('\n');
    expect(mls).toContain('ip routing');
    for (const v of [10, 20, 30, 40, 50, 60]) expect(mls).toContain(`interface Vlan${v}`);
    expect(mls.match(/ip dhcp pool/g)?.length ?? 0).toBe(0); // static addressing is the default; no DHCP pools
    expect(d.addresses.filter((a) => a.mode === 'dhcp')).toHaveLength(0);
    expect(d.addresses.filter((a) => a.device.startsWith('PC')).every((a) => a.mode === 'static' && a.ip !== '')).toBe(true);
    expect(mls).toContain('no switchport');
    const r1 = t.find((c) => c.hostname === 'R1')!.lines.map((l) => l.cmd).join('\n');
    expect(r1).toContain('ip nat outside');
    expect(r1).toContain('overload');
    expect(r1.match(/ip route 10\.0\.0\./g)?.length).toBe(6);
  });
  it('ping matrix: every department talks to every department, the server room and the internet', () => {
    const m = buildMatrix(d);
    expect(m.length).toBeGreaterThan(30);
    expect(m.filter((r) => !r.allowed)).toEqual([]);
  });
  it('catalog carries the 7960 phone and the generic wired end device, both catalog-sourced', () => {
    const phone = CATALOG.find((m) => m.id === '7960')!;
    expect(phone.category).toBe('ipphone');
    expect(phone.ports[0]).toBe('Port 0');
    const generic = CATALOG.find((m) => m.id === 'WiredEndDevice-PT')!;
    expect(generic.category).toBe('other');
    expect(generic.note).toMatch(/fingerprint/i);
  });
});

describe('the address plan names the interface of every cabled end device', () => {
  it.each(EXAMPLES.map((e) => e.id))('%s', (id) => {
    const design = buildDesign(ex(id));
    let named = 0;
    for (const a of design.addresses) {
      if (a.mode !== 'static' && a.mode !== 'dhcp') continue;
      const dev = design.devices.find((d) => d.name === a.device)!;
      if (!isEndDevice(dev.category)) continue;
      const cable = design.links.find((l) => l.networkId === a.networkId && (l.from.device === a.device || l.to.device === a.device));
      const want = cable ? (cable.from.device === a.device ? cable.from.port : cable.to.port) : undefined;
      // The plan has to name the port the cable is in, so it matches the Cables tab. Only a device
      // with no cable at all (a wireless client) is left without one.
      expect(a.port, `${a.device} in ${a.networkId}`).toBe(want);
      if (want) named += 1;
    }
    expect(named).toBeGreaterThan(0);
  });
});
