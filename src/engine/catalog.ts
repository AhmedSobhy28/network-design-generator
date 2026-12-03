import type { Cable, Category } from '../types/project';

/**
 * How well a model entry is backed:
 * - "docs": model name and port names match the Packet Tracer MCP device catalog
 *   (mats2208.github.io/MCP-Packet-Tracer) and, for cables, the Packet Tracer help.
 * - "recalled": model exists in Packet Tracer but the port layout comes from the
 *   common default and was not confirmed against a source. Check the device's
 *   Physical tab in Packet Tracer.
 */
export type Evidence = 'docs' | 'recalled';

export interface SerialSupport {
  /** Module to install in Packet Tracer's Physical tab */
  module: string;
  /** Slot names to put it in, in order */
  slots: string[];
  /** Serial interface names the modules give, in order */
  ports: string[];
}

export interface CatalogModel {
  id: string;
  category: Category;
  label: string;
  ptName: string;
  /** Ethernet-type ports in the order the generator uses them */
  ports: string[];
  serial?: SerialSupport;
  evidence: Evidence;
  note: string;
}

function range(prefix: string, from: number, to: number): string[] {
  const out: string[] = [];
  for (let i = from; i <= to; i += 1) out.push(`${prefix}${i}`);
  return out;
}

const g2Serial: SerialSupport = {
  module: 'HWIC-2T',
  slots: ['0/0', '0/1'],
  ports: ['Serial0/0/0', 'Serial0/0/1', 'Serial0/1/0', 'Serial0/1/1'],
};
const isr4kSerial: SerialSupport = {
  module: 'NIM-2T',
  slots: ['0/1', '0/2'],
  ports: ['Serial0/1/0', 'Serial0/1/1', 'Serial0/2/0', 'Serial0/2/1'],
};

export const CATALOG: CatalogModel[] = [
  {
    id: '2911',
    category: 'router',
    label: 'Cisco 2911',
    ptName: '2911',
    ports: range('GigabitEthernet0/', 0, 2),
    serial: g2Serial,
    evidence: 'docs',
    note: '3 Gigabit ports. The usual router in Packet Tracer labs. Serial needs a HWIC-2T module.',
  },
  {
    id: '1941',
    category: 'router',
    label: 'Cisco 1941',
    ptName: '1941',
    ports: range('GigabitEthernet0/', 0, 1),
    serial: g2Serial,
    evidence: 'docs',
    note: '2 Gigabit ports. Serial needs a HWIC-2T module.',
  },
  {
    id: '2901',
    category: 'router',
    label: 'Cisco 2901',
    ptName: '2901',
    ports: range('GigabitEthernet0/', 0, 1),
    serial: g2Serial,
    evidence: 'docs',
    note: '2 Gigabit ports. Serial needs a HWIC-2T module.',
  },
  {
    id: 'ISR4321',
    category: 'router',
    label: 'Cisco ISR 4321',
    ptName: 'ISR4321',
    ports: range('GigabitEthernet0/0/', 0, 1),
    serial: isr4kSerial,
    evidence: 'recalled',
    note: 'Gigabit ports start at GigabitEthernet0/0/0 (docs). The count of 2 onboard ports is recalled, not confirmed. Serial needs a NIM-2T module.',
  },
  {
    id: 'ISR4331',
    category: 'router',
    label: 'Cisco ISR 4331',
    ptName: 'ISR4331',
    ports: range('GigabitEthernet0/0/', 0, 1),
    serial: isr4kSerial,
    evidence: 'recalled',
    note: 'Gigabit ports start at GigabitEthernet0/0/0 (docs). The count of 2 onboard ports is recalled, not confirmed. Serial needs a NIM-2T module.',
  },
  {
    id: '2960-24TT',
    category: 'switch',
    label: 'Catalyst 2960-24TT',
    ptName: '2960-24TT',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'docs',
    note: '24 FastEthernet ports and 2 Gigabit uplinks. The default switch in Packet Tracer.',
  },
  {
    id: '2950-24',
    category: 'switch',
    label: 'Catalyst 2950-24',
    ptName: '2950-24',
    ports: range('FastEthernet0/', 1, 24),
    evidence: 'recalled',
    note: '24 FastEthernet ports, no Gigabit uplinks (recalled).',
  },
  {
    id: '2950T-24',
    category: 'switch',
    label: 'Catalyst 2950T-24',
    ptName: '2950T-24',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'recalled',
    note: '24 FastEthernet ports and 2 Gigabit uplinks (recalled).',
  },
  {
    id: '3560-24PS',
    category: 'l3switch',
    label: 'Catalyst 3560-24PS',
    ptName: '3560-24PS',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'recalled',
    note: 'Layer 3 capable (docs). Port layout of 24 FastEthernet + 2 Gigabit is recalled.',
  },
  {
    id: '3650-24PS',
    category: 'l3switch',
    label: 'Catalyst 3650-24PS',
    ptName: '3650-24PS',
    ports: [...range('GigabitEthernet1/0/', 1, 24), ...range('GigabitEthernet1/1/', 1, 4)],
    evidence: 'recalled',
    note: 'Layer 3 capable (docs). 24 Gigabit + 4 uplink ports are recalled, not confirmed.',
  },
  {
    id: '5506-X',
    category: 'firewall',
    label: 'Cisco ASA 5506-X',
    ptName: '5506-X',
    ports: range('GigabitEthernet1/', 1, 8),
    evidence: 'recalled',
    note: 'ASA firewall (docs). Port names GigabitEthernet1/1 to 1/8 are recalled, not confirmed.',
  },
  {
    id: 'PC-PT',
    category: 'pc',
    label: 'PC',
    ptName: 'PC-PT',
    ports: ['FastEthernet0'],
    evidence: 'docs',
    note: 'One FastEthernet0 port.',
  },
  {
    id: 'Laptop-PT',
    category: 'laptop',
    label: 'Laptop',
    ptName: 'Laptop-PT',
    ports: ['FastEthernet0'],
    evidence: 'docs',
    note: 'FastEthernet0 per the catalog. If your Laptop only shows a wireless card, swap it for PT-LAPTOP-NM-1CFE in the Physical tab.',
  },
  {
    id: 'Server-PT',
    category: 'server',
    label: 'Server',
    ptName: 'Server-PT',
    ports: ['FastEthernet0'],
    evidence: 'docs',
    note: 'One FastEthernet0 port.',
  },
  {
    id: 'Printer-PT',
    category: 'printer',
    label: 'Printer',
    ptName: 'Printer-PT',
    ports: ['FastEthernet0'],
    evidence: 'docs',
    note: 'One FastEthernet0 port.',
  },
  {
    id: 'AccessPoint-PT',
    category: 'ap',
    label: 'Access Point',
    ptName: 'AccessPoint-PT',
    ports: ['Port 0'],
    evidence: 'recalled',
    note: 'Wired uplink is "Port 0" (recalled). Wireless clients are not modeled by this tool.',
  },
];

export const CATEGORY_LABELS: Record<Category, string> = {
  router: 'Router',
  switch: 'Switch',
  l3switch: 'Layer 3 switch',
  firewall: 'Firewall',
  pc: 'PC',
  laptop: 'Laptop',
  server: 'Server',
  printer: 'Printer',
  ap: 'Access point',
};

export const CATEGORIES: Category[] = [
  'router',
  'switch',
  'l3switch',
  'firewall',
  'pc',
  'laptop',
  'server',
  'printer',
  'ap',
];

export function modelsFor(category: Category): CatalogModel[] {
  return CATALOG.filter((m) => m.category === category);
}

export function getModel(id: string): CatalogModel | undefined {
  return CATALOG.find((m) => m.id === id);
}

/** Gateways route between networks. */
export function isGateway(category: Category): boolean {
  return category === 'router' || category === 'l3switch' || category === 'firewall';
}

export function isEndDevice(category: Category): boolean {
  return !isGateway(category) && category !== 'switch';
}

/** Port speed class from the interface name. */
export function portSpeed(port: string): 'gig' | 'fast' | 'serial' | 'other' {
  if (port.startsWith('Gigabit')) return 'gig';
  if (port.startsWith('Fast')) return 'fast';
  if (port.startsWith('Serial')) return 'serial';
  return 'other';
}

/** Short port name as Cisco IOS accepts it: Gi0/0, Fa0/1, Se0/0/0. */
export function shortPort(port: string): string {
  return port
    .replace('GigabitEthernet', 'Gi')
    .replace('FastEthernet', 'Fa')
    .replace('Serial', 'Se');
}

/**
 * Cable rule used by Packet Tracer's own help: devices that work at different
 * layers use straight-through, devices of the same kind use cross-over.
 * Switches (and layer 3 switches) form one group; routers, firewalls, PCs,
 * servers, printers, laptops and access points the other.
 */
export function cableFor(a: Category, b: Category, serial: boolean): Cable {
  if (serial) return 'Serial DCE';
  const aSwitch = a === 'switch' || a === 'l3switch';
  const bSwitch = b === 'switch' || b === 'l3switch';
  return aSwitch === bSwitch ? 'Copper cross-over' : 'Copper straight-through';
}
