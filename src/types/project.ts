/** Device categories the user can pick from. */
export type Category =
  | 'router'
  | 'switch'
  | 'l3switch'
  | 'firewall'
  | 'pc'
  | 'laptop'
  | 'server'
  | 'printer'
  | 'ipphone'
  | 'ap'
  | 'camera'
  | 'sensor'
  | 'smartphone'
  | 'tablet'
  | 'other';

export type NetworkType = 'LAN' | 'WAN';
export type WanMedium = 'ethernet' | 'serial';

/** One network the user wants: a LAN (a subnet with hosts) or a WAN (a point-to-point link). */
export interface NetworkInput {
  id: string;
  name: string;
  type: NetworkType;
  /** LAN only: when true the gateway hands out addresses to PCs and laptops by DHCP. Default false: every device gets a fixed address from the plan, which keeps the table and ping plan concrete. */
  dhcp?: boolean;
  /** LAN only: hosts here cannot talk to the other internal networks. */
  isolated?: boolean;
  /** WAN only: cable medium of the link. Default ethernet. */
  medium?: WanMedium;
  /**
   * LAN only: a meeting-point network that links routers when their ports cannot carry
   * direct router-to-router cables. Auto-created; holds only routers and one auto switch.
   */
  core?: boolean;
}

/** A line in the "Add device" list: a category, a Packet Tracer model, a quantity and the networks it belongs to. */
export interface DeviceInput {
  id: string;
  category: Category;
  /** Catalog model id, e.g. "2911" */
  model: string;
  quantity: number;
  /**
   * End devices and switches: exactly one LAN.
   * Routers, layer 3 switches and firewalls: every LAN they are the gateway of, plus the WAN links they sit on.
   * A WAN with a single device is the link to the internet (an ISP router is added).
   */
  networks: string[];
}

export interface Project {
  name: string;
  /** Private block the subnets are carved from, e.g. 10.0.0.0/16 */
  baseBlock: string;
  /** Extra host room per LAN, in percent. Default 25. */
  growthPercent?: number;
  /** How many networks the person asked for (only a hint; the rule decides and a note shows any mismatch). */
  wantedNetworks?: number;
  networks: NetworkInput[];
  devices: DeviceInput[];
  /** Cables the user drew by hand on the drawing, by device name. */
  manualLinks?: { a: string; b: string }[];
  /** Where the user dragged devices on the drawing, by device name. */
  positions?: Record<string, { x: number; y: number }>;
}

export type Cable =
  | 'Copper Straight-Through'
  | 'Copper Cross-Over'
  | 'Serial DCE'
  | 'Console';

export interface PlacedDevice {
  id: string;
  name: string;
  category: Category;
  /** Catalog model id */
  model: string;
  /** Packet Tracer device name, e.g. "2911" or "PC-PT" */
  ptName: string;
  /** Networks the device sits on */
  networkIds: string[];
  /** True when the tool added it because the input needed it (switch, ISP router) */
  auto?: boolean;
  autoReason?: string;
  /** Switches: VLAN id of the LAN the switch serves. Layer 3 switches: unused. */
  vlanId?: number;
}

export interface PortRef {
  device: string;
  port: string;
}

export interface Link {
  id: string;
  from: PortRef;
  to: PortRef;
  cable: Cable;
  networkId: string;
  kind: 'access' | 'uplink' | 'wan';
  /** Serial links: the device on the DCE end (needs clock rate) */
  dce?: string;
  /** True for a cable the user drew by hand: it has no generated IP settings. */
  manual?: boolean;
}

/** A Wi-Fi connection from a smartphone or tablet to an access point. No cable, no port. */
export interface WirelessLink {
  device: string;
  ap: string;
  networkId: string;
}

export interface Subnet {
  networkId: string;
  name: string;
  type: NetworkType;
  network: string;
  prefix: number;
  mask: string;
  wildcard: string;
  gateway: string | null;
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
  /** Hosts the subnet had to fit (with growth) */
  requiredHosts: number;
  vlanId?: number;
  dhcpRange?: { first: string; last: string };
}

/** One IP address on one device. */
/**
 * How much a generated config contains. "basic" is the shortest config that makes the network work,
 * the way it is taught first. "full" adds the security hardening on top.
 */
export type ConfigMode = 'basic' | 'full';

export interface Address {
  device: string;
  networkId: string;
  ip: string;
  mask: string;
  /** "static" (typed in), "dhcp" (given by the gateway) or "gateway"/"mgmt" for network gear */
  mode: 'static' | 'dhcp' | 'gateway' | 'mgmt' | 'wan';
  port?: string;
}

export interface Route {
  device: string;
  destination: string;
  mask: string;
  nextHop: string;
  why: string;
}

export interface Message {
  level: 'error' | 'warning' | 'info';
  text: string;
  /** Device row the message is about, when there is one. */
  deviceId?: string;
}

export interface ConfigLine {
  cmd: string;
  why?: string;
}

export interface DeviceConfig {
  deviceId: string;
  hostname: string;
  lines: ConfigLine[];
}

export interface HardwareRecommendation {
  role: string;
  devices: string[];
  yourModel: string;
  recommended: string;
  status: 'ok' | 'change' | 'unknown';
  quantity: number;
  why: string;
}

export interface Design {
  project: Project;
  networks: NetworkInput[];
  devices: PlacedDevice[];
  links: Link[];
  /** Wi-Fi connections (smartphones and tablets to access points). */
  wireless?: WirelessLink[];
  subnets: Subnet[];
  addresses: Address[];
  routes: Route[];
  hardware: HardwareRecommendation[];
  messages: Message[];
}
