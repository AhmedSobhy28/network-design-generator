import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { getModel } from '../src/engine/catalog';
import { ipToInt } from '../src/utils/ipv4';
import type { Category, DeviceInput, NetworkInput, Project } from '../src/types/project';

/**
 * Random designs, checked for the things that must always hold however the input is mixed:
 * no port carries two cables, no two devices share an address, every address sits inside its
 * own subnet, no two subnets overlap, and a design that the engine accepts never throws.
 *
 * The generator is seeded, so a failure names the same design every run.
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
  ap: ['AccessPoint-PT', 'AP-PT-A'],
  smartphone: ['Smartphone-WiFi'],
  tablet: ['Tablet-WiFi'],
  camera: ['IP-Camera'],
  sensor: ['Smart-Sensor'],
  ipphone: ['7960'],
};

const END_CATEGORIES: Category[] = ['pc', 'pc', 'laptop', 'server', 'printer', 'ap', 'smartphone', 'tablet', 'camera', 'sensor', 'ipphone'];
const GATEWAY_CATEGORIES: Category[] = ['router', 'router', 'l3switch', 'firewall'];
const BLOCKS = ['10.0.0.0/16', '192.168.0.0/24', '172.16.0.0/20', '10.10.0.0/22', '192.168.1.0/26'];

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
    networks.push({ id: `n${i + 1}`, name: `LAN ${i + 1}`, type: 'LAN', dhcp: rnd() < 0.35, isolated: rnd() < 0.1 });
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
    const category = pick(GATEWAY_CATEGORIES, rnd);
    const nets = [...lanIds, ...wanIds.filter(() => rnd() < 0.7)];
    add(category, 1, [...new Set(nets)]);
  }
  for (let i = 0; i < Math.floor(rnd() * 4); i += 1) add('switch', 1 + Math.floor(rnd() * 2), [pick(lanIds, rnd)]);
  for (let i = 0; i < Math.floor(rnd() * 5); i += 1) {
    add(pick(END_CATEGORIES, rnd), 1 + Math.floor(rnd() * 4), [pick(lanIds, rnd)]);
  }
  return { name: `random ${seed}`, baseBlock: pick(BLOCKS, rnd), growthPercent: Math.floor(rnd() * 60), networks, devices };
}

describe('every random design keeps the same invariants', () => {
  it('ports, addresses and subnets stay consistent', () => {
    const failures: string[] = [];
    let checked = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const project = randomProject(seed);
      const design = buildDesign(project);
      const bad = design.messages.filter((m) => m.level === 'error');
      if (bad.length > 0) {
        // The engine is allowed to refuse an impossible mix; it is not allowed to say something else.
        if (!GUIDANCE.test(bad[0].text)) failures.push(`seed ${seed}: unexpected error "${bad[0].text}"`);
        continue;
      }
      checked += 1;
      const byName = new Map(design.devices.map((d) => [d.name, d]));

      const used = new Map<string, Set<string>>();
      for (const link of design.links) {
        for (const side of [link.from, link.to]) {
          const dev = byName.get(side.device);
          if (!dev) {
            failures.push(`seed ${seed}: cable names unknown device ${side.device}`);
            continue;
          }
          const model = getModel(dev.model)!;
          const known = [...model.ports, ...(model.serial?.ports ?? [])];
          if (!known.includes(side.port)) failures.push(`seed ${seed}: ${side.device} (${model.id}) has no port ${side.port}`);
          const seen = used.get(side.device) ?? new Set<string>();
          if (seen.has(side.port)) failures.push(`seed ${seed}: ${side.device} port ${side.port} carries two cables`);
          seen.add(side.port);
          used.set(side.device, seen);
        }
      }

      const subnets = new Map(design.subnets.map((s) => [s.networkId, s]));
      const seenIp = new Map<string, string>();
      for (const address of design.addresses) {
        const subnet = subnets.get(address.networkId);
        if (!subnet) {
          failures.push(`seed ${seed}: address for a subnet that was never made (${address.networkId})`);
          continue;
        }
        if (address.mode === 'dhcp') continue;
        const ip = ipToInt(address.ip);
        if (ip <= ipToInt(subnet.network) || ip >= ipToInt(subnet.broadcast)) {
          failures.push(`seed ${seed}: ${address.device} ${address.ip} is outside ${subnet.network}/${subnet.prefix}`);
        }
        const key = `${address.networkId}|${address.ip}`;
        if (seenIp.has(key)) failures.push(`seed ${seed}: ${address.ip} handed to both ${seenIp.get(key)} and ${address.device}`);
        seenIp.set(key, address.device);
      }

      for (let i = 0; i < design.subnets.length; i += 1) {
        for (let j = i + 1; j < design.subnets.length; j += 1) {
          const a = design.subnets[i];
          const b = design.subnets[j];
          if (ipToInt(a.network) <= ipToInt(b.broadcast) && ipToInt(b.network) <= ipToInt(a.broadcast)) {
            failures.push(`seed ${seed}: ${a.network}/${a.prefix} overlaps ${b.network}/${b.prefix}`);
          }
        }
      }

      for (const subnet of design.subnets) {
        if (subnet.dhcpRange && ipToInt(subnet.dhcpRange.first) > ipToInt(subnet.dhcpRange.last)) {
          failures.push(`seed ${seed}: DHCP pool runs backwards on ${subnet.name}`);
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // A generator that stopped building anything would pass the checks above for nothing.
    expect(checked).toBeGreaterThan(100);
  });
});
