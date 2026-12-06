import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { getModel } from '../src/engine/catalog';
import { generateConfigs } from '../src/generators/configs';
import { EXAMPLES } from '../src/utils/examples';
import { intToIp, ipToInt } from '../src/utils/ipv4';
import type { Category, ConfigMode, DeviceInput, NetworkInput, Project } from '../src/types/project';

/**
 * The config text has to say exactly what the engine planned: the same address on the same port,
 * the same routes, the same VLANs, a DHCP pool that matches the subnet, a NAT list that covers the
 * base block. A student pastes this text into Packet Tracer, so a line that disagrees with the
 * plan is a lab that fails with nothing on screen to explain why.
 *
 * The check runs over the built-in examples and 120 seeded random designs.
 */

const MODELS: Partial<Record<Category, string[]>> = {
  router: ['1841', '1941', '2901', '2911', 'ISR4321', 'ISR4331', '819HGW'],
  switch: ['2960-24TT', '2950-24', '2950T-24'],
  l3switch: ['3560-24PS'],
  firewall: ['5506-X'],
  pc: ['PC-PT'],
  laptop: ['Laptop-PT'],
  server: ['Server-PT'],
  printer: ['Printer-PT'],
  ap: ['AccessPoint-PT'],
  smartphone: ['Smartphone-WiFi'],
  tablet: ['Tablet-WiFi'],
  camera: ['IP-Camera'],
  sensor: ['Smart-Sensor'],
  ipphone: ['7960'],
};

const END_CATEGORIES: Category[] = ['pc', 'pc', 'laptop', 'server', 'printer', 'ap', 'smartphone', 'tablet', 'camera', 'sensor', 'ipphone'];
const GATEWAY_CATEGORIES: Category[] = ['router', 'router', 'l3switch', 'firewall'];
const BLOCKS = ['10.0.0.0/16', '192.168.0.0/24', '172.16.0.0/20', '10.10.0.0/22'];

/** Errors the engine raises on purpose to explain an impossible input. */
const GUIDANCE = /run out of Ethernet ports|has no serial support|is the internet link|Add at least one device|too small for this design|At most |joins \d+ devices/;

function makeRnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pick<T>(list: T[], rnd: () => number): T {
  return list[Math.floor(rnd() * list.length)];
}

function randomProject(seed: number): Project {
  const rnd = makeRnd(seed);
  const lanCount = 1 + Math.floor(rnd() * 3);
  const networks: NetworkInput[] = [];
  for (let i = 0; i < lanCount; i += 1) {
    networks.push({ id: `n${i + 1}`, name: `LAN ${i + 1}`, type: 'LAN', dhcp: rnd() < 0.4, isolated: rnd() < 0.15 });
  }
  const gateways = Math.floor(rnd() * 3);
  const wanCount = gateways >= 2 ? Math.floor(rnd() * 2) : rnd() < 0.4 ? 1 : 0;
  for (let i = 0; i < wanCount; i += 1) {
    networks.push({ id: `w${i + 1}`, name: `WAN ${i + 1}`, type: 'WAN', medium: rnd() < 0.5 ? 'serial' : 'ethernet' });
  }
  const lanIds = networks.filter((n) => n.type === 'LAN').map((n) => n.id);
  const wanIds = networks.filter((n) => n.type === 'WAN').map((n) => n.id);
  const devices: DeviceInput[] = [];
  let id = 0;
  const add = (category: Category, quantity: number, nets: string[]): void => {
    devices.push({ id: `d${(id += 1)}`, category, model: pick(MODELS[category]!, rnd), quantity, networks: nets });
  };
  for (let i = 0; i < gateways; i += 1) {
    add(pick(GATEWAY_CATEGORIES, rnd), 1, [...new Set([...lanIds, ...wanIds.filter(() => rnd() < 0.7)])]);
  }
  for (let i = 0; i < Math.floor(rnd() * 4); i += 1) add('switch', 1 + Math.floor(rnd() * 2), [pick(lanIds, rnd)]);
  for (let i = 0; i < Math.floor(rnd() * 5); i += 1) add(pick(END_CATEGORIES, rnd), 1 + Math.floor(rnd() * 4), [pick(lanIds, rnd)]);
  return { name: `random ${seed}`, baseBlock: pick(BLOCKS, rnd), growthPercent: Math.floor(rnd() * 60), networks, devices };
}

function prefixMaskInt(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

function maskToPrefix(mask: string): number {
  let bits = 0;
  for (let n = ipToInt(mask); n; n >>>= 1) bits += n & 1;
  return bits;
}

/** Every way the config text of a built design can disagree with the plan behind it. */
function planMismatches(project: Project, mode: ConfigMode = 'full'): string[] {
  const bad: string[] = [];
  const design = buildDesign(project);
  const error = design.messages.find((m) => m.level === 'error');
  if (error) return GUIDANCE.test(error.text) ? [] : [`unexpected error: ${error.text}`];
  const [baseNet, basePrefix] = project.baseBlock.trim().split('/');
  const baseWildcard = intToIp(~prefixMaskInt(Number(basePrefix)) >>> 0);

  for (const config of generateConfigs(design, mode)) {
    const dev = design.devices.find((d) => d.name === config.hostname)!;
    const cmds = config.lines.map((l) => l.cmd);
    const myAddrs = design.addresses.filter((a) => a.device === dev.name);
    const myRoutes = design.routes.filter((r) => r.device === dev.name);

    // Split the config into interface blocks (global lines reset the block).
    const blocks: { name: string; body: string[] }[] = [];
    let cur: { name: string; body: string[] } | null = null;
    for (const cmd of cmds) {
      const header = /^interface (.+)$/.exec(cmd);
      if (header) {
        cur = { name: header[1], body: [] };
        blocks.push(cur);
        continue;
      }
      if (/^\s/.test(cmd)) {
        cur?.body.push(cmd.trim());
        continue;
      }
      cur = null;
    }
    const portsOf = (name: string): string[] => {
      const spec = name.startsWith('range ') ? name.slice(6).trim() : name;
      const rng = /^(\S+\/)(\d+)\s*-\s*(\d+)$/.exec(spec);
      return rng ? Array.from({ length: Number(rng[3]) - Number(rng[2]) + 1 }, (_, i) => `${rng[1]}${Number(rng[2]) + i}`) : [spec];
    };

    for (const b of blocks) {
      if (b.name.startsWith('range ')) {
        const model = getModel(dev.model)!;
        for (const port of portsOf(b.name)) {
          if (!model.ports.includes(port)) bad.push(`${dev.name}: interface range names ${port}, which ${model.id} does not have`);
        }
      }
      const vlanLine = b.body.find((l) => l.startsWith('switchport access vlan '));
      if (vlanLine) {
        const got = Number(vlanLine.split(/\s+/)[3]);
        for (const port of portsOf(b.name)) {
          const link = design.links.find((l) => (l.from.device === dev.name && l.from.port === port) || (l.to.device === dev.name && l.to.port === port));
          if (!link) continue;
          const want = design.subnets.find((s) => s.networkId === link.networkId)?.vlanId;
          if (want !== undefined && want !== got) bad.push(`${dev.name}: ${port} is put in VLAN ${got}, but the cable there belongs to VLAN ${want}`);
        }
      }
      const ipLine = b.body.find((l) => l.startsWith('ip address '));
      if (ipLine) {
        const parts = ipLine.split(/\s+/);
        const ip = parts[2];
        const mask = parts[3];
        if (!myAddrs.some((a) => a.port === b.name && a.ip === ip && a.mask === mask)) {
          bad.push(`${dev.name}: ${b.name} is given ${ip} ${mask}, but the plan has ${JSON.stringify(myAddrs.filter((a) => a.port === b.name).map((a) => `${a.ip}/${a.mask}`))} on that port`);
        }
      }
    }

    // Every cable port must be configured, or Packet Tracer leaves it shut.
    const mentioned = new Set(blocks.flatMap((b) => portsOf(b.name)));
    for (const link of design.links) {
      const side = link.from.device === dev.name ? link.from : link.to.device === dev.name ? link.to : null;
      if (side && !mentioned.has(side.port)) bad.push(`${dev.name}: cable port ${side.port} never appears in the config`);
    }
    // Every address the plan puts on a port must be in the config.
    for (const a of myAddrs) {
      if (!a.port || a.mode === 'dhcp') continue;
      if (!blocks.some((b) => b.name === a.port && b.body.includes(`ip address ${a.ip} ${a.mask}`))) {
        bad.push(`${dev.name}: the plan has ${a.ip}/${a.mask} on ${a.port} (${a.mode}) but the config never sets it`);
      }
    }
    // Every planned route must be in the config, with the plan's next hop.
    const routeLines = cmds.filter((l) => /^(ip route|route \S+)/.test(l));
    for (const r of myRoutes) {
      const found = dev.category === 'firewall'
        ? routeLines.some((l) => l.endsWith(` ${r.destination} ${r.mask} ${r.nextHop}`))
        : routeLines.includes(`ip route ${r.destination} ${r.mask} ${r.nextHop}`);
      if (!found) bad.push(`${dev.name}: the plan route ${r.destination}/${r.mask} via ${r.nextHop} is missing from the config`);
    }
    // A fixed address has to sit on the port cabled into its own network.
    for (const a of myAddrs) {
      if (!a.port || a.mode === 'dhcp' || a.port.startsWith('Vlan')) continue;
      const cable = design.links.find((l) => (l.from.device === dev.name && l.from.port === a.port) || (l.to.device === dev.name && l.to.port === a.port));
      if (cable && cable.networkId !== a.networkId) {
        const on = design.networks.find((n) => n.id === cable.networkId)?.name ?? cable.networkId;
        const want = design.networks.find((n) => n.id === a.networkId)?.name ?? a.networkId;
        bad.push(`${dev.name}: ${a.ip} is put on ${a.port}, but that cable goes into "${on}" and the address belongs to "${want}"`);
      }
    }

    // Anything the config points at has to exist on the same device: an access list, a VLAN, or
    // the interface NAT sends traffic out of. A reference to something never defined is an error
    // in the CLI, and the lab fails with nothing on screen to explain it.
    const globals = cmds.filter((c) => !/^\s/.test(c) && !c.startsWith('!'));
    const aclNames = new Set(globals.filter((g) => g.startsWith('ip access-list extended ')).map((g) => g.split(/\s+/)[3]));
    const vlanIds = new Set(globals.filter((g) => /^vlan \d+$/.test(g)).map((g) => g.split(/\s+/)[1]));
    for (const b of blocks) {
      for (const l of b.body) {
        const group = /^ip access-group (\S+) in$/.exec(l);
        if (group && !aclNames.has(group[1])) bad.push(`${dev.name}: ${b.name} uses access list ${group[1]}, which the config never defines`);
      }
      const svi = /^Vlan(\d+)$/.exec(b.name);
      if (svi && !vlanIds.has(svi[1])) bad.push(`${dev.name}: interface Vlan${svi[1]} is set up but vlan ${svi[1]} is never created`);
      const accessVlan = b.body.find((l) => l.startsWith('switchport access vlan '));
      if (accessVlan && !vlanIds.has(accessVlan.split(/\s+/)[3])) bad.push(`${dev.name}: ${b.name} is put in vlan ${accessVlan.split(/\s+/)[3]}, which is never created`);
    }
    for (const cmd of cmds) {
      const natPort = /^ip nat inside source list \d+ interface (\S+) overload$/.exec(cmd)?.[1];
      if (natPort && !blocks.some((b) => b.name === natPort)) bad.push(`${dev.name}: NAT sends traffic out ${natPort}, which the config never sets up`);
    }
    const poolNames = globals.filter((g) => g.startsWith('ip dhcp pool ')).map((g) => g.split(/\s+/)[3]);
    if (new Set(poolNames).size !== poolNames.length) bad.push(`${dev.name}: two DHCP pools are named the same`);

    // A static route is only usable when the next hop sits on a network this device is attached to.
    const attached = blocks.flatMap((b) => {
      const ip = b.body.find((l) => l.startsWith('ip address '));
      if (!ip) return [];
      const addr = ip.split(/\s+/)[2];
      const mask = ip.split(/\s+/)[3];
      const size = 2 ** (32 - maskToPrefix(mask));
      return [{ net: (ipToInt(addr) & ~(size - 1)) >>> 0, size }];
    });
    for (const cmd of cmds) {
      const route = /^(?:ip route|route \S+) (\S+) (\S+) (\S+)$/.exec(cmd);
      if (!route) continue;
      const hop = ipToInt(route[3]);
      if (!attached.some((n) => hop >= n.net && hop < n.net + n.size)) {
        bad.push(`${dev.name}: route to ${route[1]} goes via ${route[3]}, which is not on any network this device is attached to`);
      }
    }

    // NAT list covers the base block.
    const natLine = cmds.find((l) => l.startsWith('access-list 1 permit '));
    if (natLine) {
      const parts = natLine.split(/\s+/);
      if (parts[3] !== baseNet) bad.push(`${dev.name}: the NAT list permits ${parts[3]}, but the base block is ${baseNet}`);
      if (parts[4] !== baseWildcard) bad.push(`${dev.name}: the NAT list wildcard ${parts[4]} does not match /${basePrefix}`);
    }
    // DHCP pools match a planned subnet with a pool, and exclude the fixed addresses.
    for (let i = 0; i < cmds.length; i += 1) {
      if (!cmds[i].startsWith('ip dhcp pool ')) continue;
      const body: string[] = [];
      for (let j = i + 1; j < cmds.length && /^\s/.test(cmds[j]); j += 1) body.push(cmds[j].trim());
      const net = body.find((l) => l.startsWith('network '))?.split(/\s+/);
      const gateway = body.find((l) => l.startsWith('default-router '))?.split(/\s+/)[1];
      const sn = net ? design.subnets.find((s) => s.network === net[1] && s.mask === net[2]) : undefined;
      if (!sn) {
        bad.push(`${dev.name}: a DHCP pool for ${net?.[1] ?? '?'}/${net?.[2] ?? '?'} has no matching subnet in the plan`);
        continue;
      }
      if (!sn.dhcpRange) bad.push(`${dev.name}: a DHCP pool exists for ${sn.name} but the plan has no pool range`);
      if (sn.gateway !== gateway) bad.push(`${dev.name}: DHCP default-router ${gateway} but the plan gateway is ${sn.gateway}`);
      if (sn.dhcpRange) {
        const excluded = cmds.slice(0, i).reverse().find((l) => l.startsWith('ip dhcp excluded-address '));
        const want = `${sn.firstHost} ${intToIp(ipToInt(sn.dhcpRange.first) - 1)}`;
        if (!excluded || !excluded.endsWith(want)) bad.push(`${dev.name}: excluded-address "${excluded ?? 'none'}" should be ${want} for ${sn.name}`);
      }
    }
  }
  return bad;
}

describe('the config text says what the engine planned', () => {
  it('agrees for every example and 120 random designs', () => {
    const bad: string[] = [];
    for (const example of EXAMPLES) for (const m of planMismatches(example.project)) bad.push(`[${example.id}] ${m}`);
    for (let seed = 1; seed <= 120; seed += 1) for (const m of planMismatches(randomProject(seed))) bad.push(`[seed ${seed}] ${m}`);
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('agrees in basic mode too', () => {
    // Basic drops the hardening lines, so every reference the rest of the text makes still has to
    // land: the VLANs, the access lists, the routes, the DHCP pools and the NAT interface.
    const bad: string[] = [];
    for (const example of EXAMPLES) for (const m of planMismatches(example.project, 'basic')) bad.push(`[${example.id}] ${m}`);
    for (let seed = 1; seed <= 120; seed += 1) for (const m of planMismatches(randomProject(seed), 'basic')) bad.push(`[seed ${seed}] ${m}`);
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('basic keeps what makes the network work and leaves the hardening out', () => {
    const project: Project = {
      name: 'basic', baseBlock: '10.0.0.0/16',
      networks: [
        { id: 'n1', name: 'Office', type: 'LAN', dhcp: true },
        { id: 'n2', name: 'Guest', type: 'LAN', dhcp: true, isolated: true },
        { id: 'n3', name: 'Internet', type: 'WAN', medium: 'ethernet' },
      ],
      devices: [
        { id: 'a', category: 'router', model: '2911', quantity: 1, networks: ['n1', 'n2', 'n3'] },
        { id: 'b', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
        { id: 'c', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n2'] },
        { id: 'd', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n1'] },
        { id: 'e', category: 'pc', model: 'PC-PT', quantity: 2, networks: ['n2'] },
      ],
    };
    const design = buildDesign(project);
    const basic = generateConfigs(design, 'basic').find((c) => c.hostname === 'R1')!.lines.map((l) => l.cmd).join('\n');
    const full = generateConfigs(design, 'full').find((c) => c.hostname === 'R1')!.lines.map((l) => l.cmd).join('\n');
    // Basic: the lecture-style minimum, with no passwords and no SSH.
    expect(basic).toContain('hostname R1');
    expect(basic).toContain('no shutdown');
    expect(basic).toContain('ip route ');
    expect(basic).toContain('ip dhcp pool ');
    expect(basic).toContain('ip access-list extended ');
    expect(basic).toContain('ip nat inside source list 1 interface ');
    expect(basic).not.toMatch(/enable secret|service password-encryption|crypto key|ip ssh|line vty|username admin/);
    // Full still has all of it.
    expect(full).toMatch(/enable secret|ip ssh|line vty/);
    // Both are built from the same plan, so the addresses are the same.
    const gw = design.addresses.find((a) => a.device === 'R1' && a.mode === 'gateway')!;
    expect(basic).toContain(`ip address ${gw.ip} ${gw.mask}`);
    expect(full).toContain(`ip address ${gw.ip} ${gw.mask}`);
    expect(planMismatches(project, 'basic')).toEqual([]);
    expect(planMismatches(project, 'full')).toEqual([]);
  });

  it('keeps several switches in one LAN in a single layer-2 domain', () => {
    // A router holds one address per LAN, so the second switch has to chain off the first. Two
    // cables into the same router LAN would leave the second port with no address and shut,
    // cutting off every host behind it while the ping plan still says the LAN works.
    const project: Project = {
      name: 'two switches', baseBlock: '10.0.0.0/16',
      networks: [{ id: 'n1', name: 'Office', type: 'LAN' }],
      devices: [
        { id: 'a', category: 'router', model: '2911', quantity: 1, networks: ['n1'] },
        { id: 'b', category: 'switch', model: '2960-24TT', quantity: 2, networks: ['n1'] },
        { id: 'c', category: 'pc', model: 'PC-PT', quantity: 4, networks: ['n1'] },
      ],
    };
    const design = buildDesign(project);
    expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
    const routerLinks = design.links.filter((l) => l.from.device === 'R1' || l.to.device === 'R1');
    expect(routerLinks).toHaveLength(1);
    const gatewayAddresses = design.addresses.filter((a) => a.device === 'R1');
    expect(gatewayAddresses).toHaveLength(1);
    const switchLinks = design.links.filter((l) => l.kind === 'uplink');
    expect(switchLinks).toHaveLength(2); // one to the router, one switch to switch
    expect(planMismatches(project)).toEqual([]);
  });

  it('gives a spare gateway one address per LAN it is wired into', () => {
    // The same device can be the spare gateway in two LANs. Each LAN has its own port and its own
    // address, so a map keyed by device alone put both addresses on the same port and left one
    // cable with no address at all.
    const project: Project = {
      name: 'spare in two LANs', baseBlock: '10.0.0.0/16',
      networks: [
        { id: 'n1', name: 'Front office', type: 'LAN' },
        { id: 'n2', name: 'Back office', type: 'LAN' },
      ],
      devices: [
        { id: 'a', category: 'router', model: '2911', quantity: 1, networks: ['n1'] },
        { id: 'b', category: 'router', model: '2911', quantity: 1, networks: ['n2'] },
        { id: 'c', category: 'l3switch', model: '3560-24PS', quantity: 1, networks: ['n1', 'n2'] },
        { id: 'd', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n1'] },
        { id: 'e', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n2'] },
      ],
    };
    const design = buildDesign(project);
    expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
    const spare = design.addresses.filter((a) => a.device === 'MLS1');
    expect(spare).toHaveLength(2);
    expect(new Set(spare.map((a) => a.port)).size).toBe(2);
    for (const a of spare) {
      const cable = design.links.find((l) => (l.from.device === 'MLS1' && l.from.port === a.port) || (l.to.device === 'MLS1' && l.to.port === a.port));
      expect(cable?.networkId).toBe(a.networkId);
    }
    expect(planMismatches(project)).toEqual([]);
  });

  it('gives a second layer 3 switch a routed port with the address the plan holds', () => {
    // Two gateways in one LAN: the router heads it, the layer 3 switch is wired in like a host and
    // gets a fixed address plus a default route. Without the port configured, that route points
    // nowhere and the switch is unreachable.
    const project: Project = {
      name: 'two gateways', baseBlock: '10.0.0.0/16',
      networks: [{ id: 'n1', name: 'Office', type: 'LAN' }],
      devices: [
        { id: 'a', category: 'router', model: '2911', quantity: 1, networks: ['n1'] },
        { id: 'b', category: 'l3switch', model: '3560-24PS', quantity: 1, networks: ['n1'] },
        { id: 'c', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
        { id: 'd', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n1'] },
      ],
    };
    const design = buildDesign(project);
    const address = design.addresses.find((a) => a.device === 'MLS1')!;
    const config = generateConfigs(design).find((c) => c.hostname === 'MLS1')!;
    const text = config.lines.map((l) => l.cmd).join('\n');
    expect(text).toContain(`interface ${address.port}`);
    expect(text).toContain(' no switchport');
    expect(text).toContain(` ip address ${address.ip} ${address.mask}`);
    expect(text).toContain('ip route 0.0.0.0 0.0.0.0');
    expect(planMismatches(project)).toEqual([]);
  });
});
