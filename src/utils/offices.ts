import type { Category, DeviceInput, NetworkInput, Project } from '../types/project';

/** What sits in every office. */
export interface OfficesInput {
  offices: number;
  pcs: number;
  phones: number;
  printers: number;
}

export const DEFAULT_OFFICES: OfficesInput = { offices: 4, pcs: 2, phones: 1, printers: 1 };

/** Two areas per edge router, and the 3 Gigabit ports of the central router carry the edge routers. */
export const MAX_OFFICES = 6;
export const MAX_AREAS = MAX_OFFICES;

/** End devices an area can hold, with the Packet Tracer model each one gets. */
export const AREA_DEVICES: { category: Category; model: string; label: string }[] = [
  { category: 'pc', model: 'PC-PT', label: 'PC' },
  { category: 'laptop', model: 'Laptop-PT', label: 'Laptop' },
  { category: 'server', model: 'Server-PT', label: 'Server' },
  { category: 'printer', model: 'Printer-PT', label: 'Printer' },
  { category: 'ipphone', model: '7960', label: 'IP phone' },
  { category: 'ap', model: 'AccessPoint-PT', label: 'Access point' },
  { category: 'camera', model: 'IP-Camera', label: 'IP camera' },
  { category: 'sensor', model: 'Smart-Sensor', label: 'Smart sensor' },
  { category: 'smartphone', model: 'Smartphone-WiFi', label: 'Smartphone (Wi-Fi)' },
  { category: 'tablet', model: 'Tablet-WiFi', label: 'Tablet (Wi-Fi)' },
  { category: 'other', model: 'WiredEndDevice-PT', label: 'Other wired device' },
];

/** One place (an office, a floor, a room, a building) with the end devices in it. */
export interface Area {
  name: string;
  counts: Partial<Record<Category, number>>;
}

/** A Cisco 2960 has 24 Fast Ethernet ports for devices and a Gigabit uplink. */
const PORTS_PER_SWITCH = 22;

const clamp = (n: number, lo: number, hi: number): number => (Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.floor(n))) : lo);

export interface AreasOptions {
  /** Give the top router a link to the internet (needs a free Gigabit port; skipped with a note when there is none). */
  internet?: boolean;
  /** Use a Cisco 819HGW home gateway (Wi-Fi router) instead of a 2911 when one router is enough (1-2 areas). */
  homeGateway?: boolean;
}

export interface AreasResult {
  project: Project;
  notes: string[];
}

/**
 * The smart cheap way to cable a small company, home or campus, from a list of areas:
 * - every area gets its own switch (more when it holds more than 22 devices), its own LAN
 *   (subnet) and its own devices;
 * - every two areas share one edge router (a Cisco 2911 has 3 Gigabit ports: two for the
 *   area switches, one up to the centre), so no serial modules and no extra switch are bought;
 * - when there are two or more edge routers, one more router sits in the middle and joins them
 *   with Gigabit links, so any area reaches any other through it.
 * Switches are the Cisco 2960 (24 ports) so the uplink port always exists. Pure and
 * deterministic: whatever picks the numbers (a person, an AI), the wiring is always valid.
 */
export function areasProject(name: string, baseBlock: string, areasIn: Area[], options: AreasOptions = {}): AreasResult {
  const notes: string[] = [];
  const areas = areasIn.slice(0, MAX_AREAS);
  if (areasIn.length > MAX_AREAS) notes.push(`Only ${MAX_AREAS} areas are supported, so ${areasIn.length - MAX_AREAS} were left out.`);
  if (areas.length === 0) areas.push({ name: 'Main LAN', counts: { pc: 1 } });
  const networks: NetworkInput[] = [];
  const devices: DeviceInput[] = [];
  let seq = 0;
  const id = (p: string): string => `${p}${(seq += 1)}`;

  const lanIds: string[] = [];
  const used = new Set<string>();
  areas.forEach((a, i) => {
    let nm = (a.name ?? '').trim().slice(0, 40) || `Area ${i + 1}`;
    let k = 2;
    const base = nm;
    while (used.has(nm.toLowerCase())) nm = `${base} ${k++}`;
    used.add(nm.toLowerCase());
    const lan: NetworkInput = { id: id('n'), name: nm, type: 'LAN', dhcp: false };
    networks.push(lan);
    lanIds.push(lan.id);
  });
  const edges = Math.ceil(areas.length / 2);
  const wanIds: string[] = [];
  if (edges > 1) {
    for (let e = 0; e < edges; e += 1) {
      const wan: NetworkInput = { id: id('n'), name: `Link R${e + 1}-R${edges + 1}`, type: 'WAN', medium: 'ethernet' };
      networks.push(wan);
      wanIds.push(wan.id);
    }
  }
  // Free Gigabit ports on the router that sits on top: the only edge router, or the centre.
  const topPorts = edges > 1 ? edges : areas.length;
  let internetId: string | null = null;
  if (options.internet) {
    if (topPorts < 3) {
      const net: NetworkInput = { id: id('n'), name: 'Internet', type: 'WAN', medium: 'ethernet' };
      networks.push(net);
      internetId = net.id;
    } else {
      notes.push('No internet link was added: the top router has no free Gigabit port with this many areas. Add one in Advanced options.');
    }
  }
  for (let e = 0; e < edges; e += 1) {
    const own = lanIds.slice(e * 2, e * 2 + 2);
    const nets = [...own];
    if (wanIds.length) nets.push(wanIds[e]);
    else if (internetId) nets.push(internetId);
    devices.push({ id: id('d'), category: 'router', model: options.homeGateway && edges === 1 ? '819HGW' : '2911', quantity: 1, networks: nets });
  }
  if (edges > 1) devices.push({ id: id('d'), category: 'router', model: '2911', quantity: 1, networks: internetId ? [...wanIds, internetId] : [...wanIds] });
  areas.forEach((a, i) => {
    const lan = lanIds[i];
    const counts = AREA_DEVICES.map((d) => ({ ...d, n: clamp(a.counts?.[d.category] ?? 0, 0, 200) }));
    const total = counts.reduce((s, c) => s + c.n, 0);
    devices.push({ id: id('d'), category: 'switch', model: '2960-24TT', quantity: Math.max(1, Math.ceil(total / PORTS_PER_SWITCH)), networks: [lan] });
    for (const c of counts) if (c.n > 0) devices.push({ id: id('d'), category: c.category, model: c.model, quantity: c.n, networks: [lan] });
  });
  return { project: { name, baseBlock, growthPercent: 25, networks, devices }, notes };
}

/** "Offices" quick start: the same number of PCs, phones and printers in every office. */
export function officesProject(name: string, baseBlock: string, input: OfficesInput): Project {
  const offices = clamp(input.offices, 1, MAX_OFFICES);
  const counts = { pc: clamp(input.pcs, 0, 40), ipphone: clamp(input.phones, 0, 40), printer: clamp(input.printers, 0, 40) };
  const areas: Area[] = Array.from({ length: offices }, (_, i) => ({ name: `Office ${i + 1}`, counts }));
  return areasProject(name, baseBlock, areas).project;
}
