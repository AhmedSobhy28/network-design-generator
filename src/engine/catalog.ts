import type { Cable, Category } from '../types/project';

/**
 * How well a model entry is backed:
 * - "docs": model name and port names match the Packet Tracer MCP device catalog
 *   (mats2208.github.io/MCP-Packet-Tracer) and, for cables, the Packet Tracer help.
 * - "pt-user": the model name was seen in the user's own Packet Tracer
 *   (screenshots of his device list, Dec 3 2026). Port layouts at this level are
 *   NOT confirmed unless the note says so.
 * - "recalled": the port layout comes from the common default and was not
 *   confirmed against a source. Check the device's Physical tab in Packet Tracer.
 */
export type Evidence = 'docs' | 'pt-user' | 'recalled';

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
const g1Serial: SerialSupport = {
  module: 'WIC-2T',
  slots: ['0/0', '0/1'],
  ports: ['Serial0/0/0', 'Serial0/0/1', 'Serial0/1/0', 'Serial0/1/1'],
};
const xmSerial: SerialSupport = {
  module: 'WIC-2T',
  slots: ['0', '1'],
  ports: ['Serial0/0', 'Serial0/1', 'Serial0/2', 'Serial0/3'],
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
    ptName: '4321',
    ports: range('GigabitEthernet0/0/', 0, 1),
    serial: isr4kSerial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer (shows as "4321"). Port names GigabitEthernet0/0/0 up are recalled, not confirmed. Serial needs a NIM-2T module.',
  },
  {
    id: 'ISR4331',
    category: 'router',
    label: 'Cisco ISR 4331',
    ptName: '4331',
    ports: range('GigabitEthernet0/0/', 0, 1),
    serial: isr4kSerial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer (shows as "4331"). Port names GigabitEthernet0/0/0 up are recalled, not confirmed. Serial needs a NIM-2T module.',
  },
  {
    id: '1841',
    category: 'router',
    label: 'Cisco 1841',
    ptName: '1841',
    ports: range('FastEthernet0/', 0, 1),
    serial: g1Serial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. 2 FastEthernet ports and serial names are recalled, not confirmed. Serial needs a WIC-2T module.',
  },
  {
    id: '2811',
    category: 'router',
    label: 'Cisco 2811',
    ptName: '2811',
    ports: range('FastEthernet0/', 0, 1),
    serial: g2Serial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. 2 FastEthernet ports and serial names are recalled, not confirmed. Serial needs a HWIC-2T module.',
  },
  {
    id: '2620XM',
    category: 'router',
    label: 'Cisco 2620XM',
    ptName: '2620XM',
    ports: ['FastEthernet0/0'],
    serial: xmSerial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. 1 FastEthernet port (recalled), so it fits one LAN plus a serial link. Serial needs a WIC-2T module.',
  },
  {
    id: '2621XM',
    category: 'router',
    label: 'Cisco 2621XM',
    ptName: '2621XM',
    ports: range('FastEthernet0/', 0, 1),
    serial: xmSerial,
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. 2 FastEthernet ports and serial names are recalled, not confirmed. Serial needs a WIC-2T module.',
  },
  {
    id: '819IOX',
    category: 'router',
    label: 'Cisco 819IOX',
    ptName: '819IOX',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: '819HGW',
    category: 'router',
    label: 'Cisco 819HGW',
    ptName: '819HGW',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: '829',
    category: 'router',
    label: 'Cisco 829',
    ptName: '829',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: '1240',
    category: 'router',
    label: 'Cisco 1240',
    ptName: '1240',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: 'IR1101',
    category: 'router',
    label: 'Cisco IR1101',
    ptName: 'IR1101',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: 'IR8340',
    category: 'router',
    label: 'Cisco IR8340',
    ptName: 'IR8340',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: open the device\'s Config tab in Packet Tracer and compare before cabling.',
  },
  {
    id: 'PT8200',
    category: 'router',
    label: 'PT8200 (empty chassis)',
    ptName: 'PT8200',
    ports: [],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. An empty modular chassis: add network modules in the Physical tab before it can be cabled.',
  },
  {
    id: 'PT-Router',
    category: 'router',
    label: 'PT-Router (empty chassis)',
    ptName: 'PT-Router',
    ports: [],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. An empty customizable chassis: add network modules in the Physical tab before it can be cabled.',
  },
  {
    id: 'PT-Empty-R',
    category: 'router',
    label: 'PT-Empty (empty chassis)',
    ptName: 'PT-Empty',
    ports: [],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. An empty customizable chassis: add network modules in the Physical tab before it can be cabled.',
  },
  {
    id: '2960-24TT',
    category: 'switch',
    label: 'Catalyst 2960-24TT',
    ptName: '2960',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'docs',
    note: 'Shows as "2960" in your Packet Tracer. 24 FastEthernet ports and 2 Gigabit uplinks. The default switch in Packet Tracer.',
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
    ptName: '2950T',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'recalled',
    note: 'Shows as "2950T" in your Packet Tracer. 24 FastEthernet ports and 2 Gigabit uplinks (recalled).',
  },
  {
    id: 'IE-2000',
    category: 'switch',
    label: 'Cisco IE 2000',
    ptName: 'IE 2000',
    ports: range('FastEthernet0/', 1, 8),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port layout here is NOT confirmed: check the device\'s Physical tab in Packet Tracer.',
  },
  {
    id: 'IE-3400',
    category: 'switch',
    label: 'Cisco IE-3400',
    ptName: 'IE-3400',
    ports: range('GigabitEthernet1/', 1, 8),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port layout here is NOT confirmed: check the device\'s Physical tab in Packet Tracer.',
  },
  {
    id: 'IE-9320',
    category: 'switch',
    label: 'Cisco IE-9320',
    ptName: 'IE-9320',
    ports: range('GigabitEthernet1/', 1, 8),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port layout here is NOT confirmed: check the device\'s Physical tab in Packet Tracer.',
  },
  {
    id: 'PT-Switch',
    category: 'switch',
    label: 'PT-Switch (empty chassis)',
    ptName: 'PT-Switch',
    ports: [],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. An empty customizable chassis: add port modules in the Physical tab before it can be cabled.',
  },
  {
    id: 'PT-Bridge',
    category: 'switch',
    label: 'PT-Bridge',
    ptName: 'PT-Bridge',
    ports: ['Port 0', 'Port 1'],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. A simple bridge; its port names are NOT confirmed.',
  },
  {
    id: 'PT-Empty-S',
    category: 'switch',
    label: 'PT-Empty (empty chassis)',
    ptName: 'PT-Empty',
    ports: [],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. An empty customizable chassis: add port modules in the Physical tab before it can be cabled.',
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
    label: 'Cisco ASA 5506',
    ptName: '5506',
    ports: range('GigabitEthernet1/', 1, 8),
    evidence: 'recalled',
    note: 'Shows as "5506" in your Packet Tracer. Port names GigabitEthernet1/1 to 1/8 are recalled, not confirmed.',
  },
  {
    id: '5505',
    category: 'firewall',
    label: 'Cisco ASA 5505',
    ptName: '5505',
    ports: range('Ethernet0/', 0, 7),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. Port names Ethernet0/0 to 0/7 are recalled, not confirmed: check the device\'s Config tab. The generated ASA config targets the 5506 and may need changes for this model.',
  },
  {
    id: 'ISA3000',
    category: 'firewall',
    label: 'Cisco ISA3000',
    ptName: 'ISA3000',
    ports: range('GigabitEthernet0/', 0, 1),
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. The port names here are NOT confirmed: check the device\'s Config tab. The generated ASA config targets the 5506 and may need changes for this model.',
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
    ptName: 'AP-PT',
    ports: ['Port 0'],
    evidence: 'recalled',
    note: 'Shows as "AP-PT" in your Packet Tracer. Wired uplink is "Port 0" (recalled). Wireless clients are not modeled by this tool.',
  },
  {
    id: 'AP-PT-A',
    category: 'ap',
    label: 'Access Point (802.11a)',
    ptName: 'AP-PT-A',
    ports: ['Port 0'],
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. Wired uplink "Port 0" is recalled. Wireless clients are not modeled by this tool.',
  },
  {
    id: 'AP-PT-AC',
    category: 'ap',
    label: 'Access Point (802.11ac)',
    ptName: 'AP-PT-AC',
    ports: ['Port 0'],
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. Wired uplink "Port 0" is recalled. Wireless clients are not modeled by this tool.',
  },
  {
    id: 'AP-PT-N',
    category: 'ap',
    label: 'Access Point (802.11n)',
    ptName: 'AP-PT-N',
    ports: ['Port 0'],
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. Wired uplink "Port 0" is recalled. Wireless clients are not modeled by this tool.',
  },
  {
    id: '3702i',
    category: 'ap',
    label: 'Cisco Aironet 3702i',
    ptName: '3702i',
    ports: ['GigabitEthernet0'],
    evidence: 'recalled',
    note: 'Name confirmed in your Packet Tracer. Wired uplink "GigabitEthernet0" is recalled. Wireless clients are not modeled by this tool.',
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
  return aSwitch === bSwitch ? 'Copper Cross-Over' : 'Copper Straight-Through';
}
