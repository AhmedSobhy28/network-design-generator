import type { Cable, Category } from '../types/project';

/**
 * How well a model entry is backed:
 * - "docs": model name and port layout verified against the Packet Tracer MCP device catalog
 *   (mats2208.github.io/MCP-Packet-Tracer), the Packet Tracer help, or the Cisco datasheet
 *   for the model (Dec 3 2026 datasheet pass; the note names the source).
 * - "pt-user": the model name was seen in the user's own Packet Tracer
 *   (screenshots of his device list, Dec 3 2026). At this level ports come from an
 *   assumption the note spells out (modular chassis: assumed installed modules).
 * - "recalled": Packet Tracer-internal naming that no external source documents
 *   (e.g. AP-PT's "Port 0", PT-Bridge ports). Check the device's Physical tab in PT.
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
    evidence: 'docs',
    note: '2 onboard 10/100/1000 ports (GigabitEthernet0/0/0-1) per the Cisco 4000 family datasheet. Serial needs a NIM-2T module.',
  },
  {
    id: 'ISR4331',
    category: 'router',
    label: 'Cisco ISR 4331',
    ptName: '4331',
    ports: range('GigabitEthernet0/0/', 0, 2),
    serial: isr4kSerial,
    evidence: 'docs',
    note: '3 onboard 10/100/1000 ports (GigabitEthernet0/0/0-2) per the Cisco 4000 family datasheet. Serial needs a NIM-2T module.',
  },
  {
    id: '1841',
    category: 'router',
    label: 'Cisco 1841',
    ptName: '1841',
    ports: range('FastEthernet0/', 0, 1),
    serial: g1Serial,
    evidence: 'docs',
    note: '2 onboard 10/100 FastEthernet ports per the Cisco 1841 datasheet. Serial needs a WIC-2T module.',
  },
  {
    id: '2811',
    category: 'router',
    label: 'Cisco 2811',
    ptName: '2811',
    ports: range('FastEthernet0/', 0, 1),
    serial: g2Serial,
    evidence: 'docs',
    note: '2 onboard 10/100 FastEthernet ports per the Cisco 2800 datasheet ("2811 w/ AC PWR, 2FE, 4HWICs"). Serial needs a HWIC-2T module.',
  },
  {
    id: '2620XM',
    category: 'router',
    label: 'Cisco 2620XM',
    ptName: '2620XM',
    ports: ['FastEthernet0/0'],
    serial: xmSerial,
    evidence: 'docs',
    note: '1 FastEthernet port per the Cisco 2600XM datasheet, so it fits one LAN plus a serial link. Serial needs a WIC-2T module.',
  },
  {
    id: '2621XM',
    category: 'router',
    label: 'Cisco 2621XM',
    ptName: '2621XM',
    ports: range('FastEthernet0/', 0, 1),
    serial: xmSerial,
    evidence: 'docs',
    note: '2 FastEthernet ports per the Cisco 2600XM datasheet. Serial needs a WIC-2T module.',
  },
  {
    id: '819IOX',
    category: 'router',
    label: 'Cisco 819IOX',
    ptName: '819IOX',
    ports: ['GigabitEthernet0', ...range('FastEthernet', 1, 4)],
    evidence: 'docs',
    note: 'Cisco 819 datasheet (3G/WiFi, C78-728353): one Gigabit Ethernet WAN port and a 4-port 10/100 Fast Ethernet LAN switch. Exact port names in Packet Tracer may differ; compare with the Config tab.',
  },
  {
    id: '819HGW',
    category: 'router',
    label: 'Cisco 819HGW',
    ptName: '819HGW',
    ports: ['GigabitEthernet0', ...range('FastEthernet', 1, 4)],
    evidence: 'docs',
    note: 'Cisco 819 datasheet (3G/WiFi, C78-728353): one Gigabit Ethernet WAN port and a 4-port 10/100 Fast Ethernet LAN switch. Exact port names in Packet Tracer may differ; compare with the Config tab.',
  },
  {
    id: '829',
    category: 'router',
    label: 'Cisco 829',
    ptName: '829',
    ports: range('GigabitEthernet', 0, 4),
    evidence: 'docs',
    note: 'Cisco IR829 datasheet: one Gigabit WAN port plus four 10/100/1000 LAN ports with PoE (and an SFP option we do not model). Exact port names in Packet Tracer may differ; compare with the Config tab.',
  },
  {
    id: '1240',
    category: 'router',
    label: 'Cisco 1240',
    ptName: '1240',
    ports: [...range('GigabitEthernet0/', 0, 1), ...range('FastEthernet0/', 0, 3)],
    evidence: 'docs',
    note: 'CGR 1240 hardware guide: 2 Gigabit Ethernet (ETH 2/1-2/2) plus 4 Fast Ethernet (ETH 2/3-2/6) and 2 serial. Exact port names in Packet Tracer may differ; compare with the Config tab.',
  },
  {
    id: 'IR1101',
    category: 'router',
    label: 'Cisco IR1101',
    ptName: 'IR1101',
    ports: ['GigabitEthernet0', ...range('FastEthernet', 1, 4)],
    evidence: 'docs',
    note: 'Catalyst IR1101 datasheet: four Fast Ethernet interfaces plus a Gigabit combo WAN port. Exact port names in Packet Tracer may differ; compare with the Config tab.',
  },
  {
    id: 'IR8340',
    category: 'router',
    label: 'Cisco IR8340',
    ptName: 'IR8340',
    ports: range('GigabitEthernet0/', 0, 7),
    evidence: 'docs',
    note: 'Catalyst IR8300 datasheet: 14 built-in 1GE ports (4 RJ-45 PoE, 4 combo, 4 SFP LAN, 2 combo WAN). We model 8 copper-style ports; exact port names in Packet Tracer may differ.',
  },
  {
    id: 'PT8200',
    category: 'router',
    label: 'PT8200 (modular)',
    ptName: 'PT8200',
    ports: [...range('GigabitEthernet0/', 0, 1), ...range('Serial0/', 0, 1)],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. A modular chassis: in Packet Tracer open the Physical tab and install network modules before cabling. We assume 2 Gigabit and 2 serial modules; the real port names depend on the modules you install.',
  },
  {
    id: 'PT-Router',
    category: 'router',
    label: 'PT-Router (modular)',
    ptName: 'PT-Router',
    ports: [...range('GigabitEthernet0/', 0, 1), ...range('Serial0/', 0, 1)],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. A modular chassis: in Packet Tracer open the Physical tab and install network modules before cabling. We assume 2 Gigabit and 2 serial modules; the real port names depend on the modules you install.',
  },
  {
    id: 'PT-Empty-R',
    category: 'router',
    label: 'PT-Empty (modular)',
    ptName: 'PT-Empty',
    ports: [...range('GigabitEthernet0/', 0, 1), ...range('Serial0/', 0, 1)],
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. A modular chassis: in Packet Tracer open the Physical tab and install network modules before cabling. We assume 2 Gigabit and 2 serial modules; the real port names depend on the modules you install.',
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
    evidence: 'docs',
    note: '24 FastEthernet 10/100 ports, no Gigabit uplinks, per the Cisco Catalyst 2950 datasheet.',
  },
  {
    id: '2950T-24',
    category: 'switch',
    label: 'Catalyst 2950T-24',
    ptName: '2950T',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'docs',
    note: 'Shows as "2950T" in your Packet Tracer. 24x 10/100 plus 2 fixed 10/100/1000 uplinks per the Cisco Catalyst 2950 datasheet.',
  },
  {
    id: 'IE-2000',
    category: 'switch',
    label: 'Cisco IE 2000',
    ptName: 'IE 2000',
    ports: [...range('FastEthernet0/', 1, 8), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'docs',
    note: 'IE 2000 datasheet (IE-2000-8TC-G): 8x 10/100 plus 2 Gigabit uplinks. Exact port names in Packet Tracer may differ.',
  },
  {
    id: 'IE-3400',
    category: 'switch',
    label: 'Cisco IE-3400',
    ptName: 'IE-3400',
    ports: range('GigabitEthernet1/0/', 1, 8),
    evidence: 'docs',
    note: 'IE3400 datasheet (IE-3400-8T2S): 8 GE copper plus 2 GE SFP uplinks. Exact port names in Packet Tracer may differ.',
  },
  {
    id: 'IE-9320',
    category: 'switch',
    label: 'Cisco IE-9320',
    ptName: 'IE-9320',
    ports: range('GigabitEthernet1/0/', 1, 24),
    evidence: 'docs',
    note: 'IE9300 datasheet (IE-9320-24P4S): 24 GE copper plus 4 SFP uplinks. Exact port names in Packet Tracer may differ.',
  },
  {
    id: 'PT-Switch',
    category: 'switch',
    label: 'PT-Switch',
    ptName: 'Switch-PT',
    ports: ['FastEthernet0/1', 'FastEthernet1/1', 'FastEthernet2/1', 'FastEthernet3/1', 'FastEthernet4/1', 'FastEthernet5/1'],
    evidence: 'pt-user',
    note: 'Shows as "Switch-PT" in your Packet Tracer workspace. Packet Tracer names its ports FastEthernet0/1, 1/1, 2/1 ... 5/1, so we plan with those 6 ports (one is the uplink). For more ports use a Cisco 2960.',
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
    label: 'PT-Empty (modular)',
    ptName: 'PT-Empty',
    ports: range('FastEthernet0/', 1, 24),
    evidence: 'pt-user',
    note: 'Name confirmed in your Packet Tracer. A modular chassis: in Packet Tracer open the Physical tab and install switch port modules before cabling. We assume 24 FastEthernet ports; the real port names depend on the modules you install.',
  },
  {
    id: '3560-24PS',
    category: 'l3switch',
    label: 'Catalyst 3560-24PS',
    ptName: '3560-24PS',
    ports: [...range('FastEthernet0/', 1, 24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
    evidence: 'docs',
    note: 'Layer 3 capable. 24x 10/100 PoE plus 2 SFP Gigabit uplinks per the Cisco Catalyst 3560-24PS datasheet.',
  },
  {
    id: '3650-24PS',
    category: 'l3switch',
    label: 'Catalyst 3650-24PS',
    ptName: '3650-24PS',
    ports: [...range('GigabitEthernet1/0/', 1, 24), ...range('GigabitEthernet1/1/', 1, 4)],
    evidence: 'docs',
    note: 'Layer 3 capable. 24x 10/100/1000 PoE+ plus 4 Gigabit uplinks per the Cisco Catalyst 3650 datasheet.',
  },
  {
    id: '5506-X',
    category: 'firewall',
    label: 'Cisco ASA 5506',
    ptName: '5506',
    ports: range('GigabitEthernet1/', 1, 8),
    evidence: 'docs',
    note: 'Shows as "5506" in your Packet Tracer. 8 Gigabit interfaces (GigabitEthernet1/1-1/8) per the ASA 5506-X datasheet.',
  },
  {
    id: '5505',
    category: 'firewall',
    label: 'Cisco ASA 5505',
    ptName: '5505',
    ports: range('Ethernet0/', 0, 7),
    evidence: 'docs',
    note: '8 Fast Ethernet switchports (Ethernet0/0-0/7, 2 with PoE) per the ASA 5505 datasheet and config guide. The generated ASA config targets the 5506 and may need changes for this model.',
  },
  {
    id: 'ISA3000',
    category: 'firewall',
    label: 'Cisco ISA3000',
    ptName: 'ISA3000',
    ports: range('GigabitEthernet1/', 1, 4),
    evidence: 'docs',
    note: '4 Gigabit Ethernet data ports (4 copper or 2 copper + 2 fiber) per the Cisco Secure Firewall ISA3000 datasheet. The generated ASA config targets the 5506 and may need changes for this model.',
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
    id: '7960',
    category: 'ipphone',
    label: 'Cisco 7960 IP phone',
    ptName: '7960',
    ports: ['Port 0', 'PC Port'],
    evidence: 'docs',
    note: 'Cisco 7960 IP phone. Connect Port 0 to the switch; the PC Port can carry a PC through the phone, which this tool does not model (PCs connect straight to the switch here). Port names per the Packet Tracer MCP device catalog. A real office would also use a voice VLAN; this tool puts the phone in the LAN like any host.',
  },
  {
    id: 'WiredEndDevice-PT',
    category: 'other',
    label: 'Generic wired end device',
    ptName: 'WiredEndDevice-PT',
    ports: ['FastEthernet0'],
    evidence: 'docs',
    note: 'A plain wired end device for things Packet Tracer does not have, such as a fingerprint attendance terminal (PT has no biometric device). Drag it in and rename it, e.g. FINGERPRINT-1. One FastEthernet0 port per the Packet Tracer MCP device catalog.',
  },
  {
    id: 'IP-Camera',
    category: 'camera',
    label: 'IP camera',
    ptName: 'WiredEndDevice-PT',
    ports: ['FastEthernet0'],
    evidence: 'recalled',
    note: 'A wired IP camera. Packet Tracer has no IP camera template in this tool, so the .pkt file holds a generic wired end device with this name (CAM1, CAM2...). Rename or swap it for a real PT camera if you want. One FastEthernet0 port.',
  },
  {
    id: 'Smartphone-WiFi',
    category: 'smartphone',
    label: 'Smartphone (Wi-Fi only)',
    ptName: 'WiredEndDevice-PT',
    ports: ['Wireless0'],
    evidence: 'recalled',
    note: 'UNVERIFIED. A smartphone joins the network only through an access point. Packet Tracer has a Smartphone-PT device (name recalled, not checked in your Packet Tracer). The .pkt file holds a generic end device with this name and no cable; add the real smartphone in PT and set its Wi-Fi (SSID of the access point) by hand.',
  },
  {
    id: 'Tablet-WiFi',
    category: 'tablet',
    label: 'Tablet (Wi-Fi only)',
    ptName: 'WiredEndDevice-PT',
    ports: ['Wireless0'],
    evidence: 'recalled',
    note: 'UNVERIFIED. A tablet joins the network only through an access point. Packet Tracer has a Tablet PC device (name recalled, not checked in your Packet Tracer). The .pkt file holds a generic end device with this name and no cable; add the real tablet in PT and set its Wi-Fi by hand.',
  },
  {
    id: 'Smart-Sensor',
    category: 'sensor',
    label: 'Smart sensor (wired)',
    ptName: 'WiredEndDevice-PT',
    ports: ['FastEthernet0'],
    evidence: 'recalled',
    note: 'A wired smart sensor (door, motion, temperature). The .pkt file holds a generic wired end device with this name (SNS1, SNS2...); swap it for a real PT sensor if you want. One FastEthernet0 port.',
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
    evidence: 'docs',
    note: 'One 10/100/1000BASE-T uplink per the Aironet 3700 datasheet. Wireless clients are not modeled by this tool.',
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
  ipphone: 'IP phone',
  ap: 'Access point',
  camera: 'IP camera',
  sensor: 'Smart sensor',
  smartphone: 'Smartphone (Wi-Fi)',
  tablet: 'Tablet (Wi-Fi)',
  other: 'Other end device',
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
  'ipphone',
  'ap',
  'camera',
  'sensor',
  'smartphone',
  'tablet',
  'other',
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
