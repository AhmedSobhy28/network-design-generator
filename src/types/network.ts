export type Purpose = 'office' | 'school' | 'cafe' | 'clinic';
export type DeviceKind = 'router' | 'switch' | 'l3switch' | 'firewall' | 'server' | 'pc' | 'printer';

export interface DepartmentInput {
  name: string;
  pcs: number;
  printers: number;
}

export interface Requirements {
  purpose: Purpose;
  departments: DepartmentInput[];
  servers: number;
  guestWifi: boolean;
  redundancy: boolean;
  /** Base private block the plan is carved from, e.g. 10.0.0.0/16 */
  baseBlock: string;
}

export interface Vlan {
  id: number;
  name: string;
  /** Devices that need an address (before growth allowance) */
  devices: number;
  /** Hosts the subnet must hold (with growth, gateway included) */
  requiredHosts: number;
}

export interface Subnet {
  vlanId: number | null;
  name: string;
  network: string;
  prefix: number;
  mask: string;
  wildcard: string;
  gateway: string | null;
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
  kind: 'vlan' | 'p2p' | 'loopback';
}

export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  /** Short model label, e.g. "Catalyst 2960-24TT" */
  model: string;
  vlanId?: number;
  /** Number of end devices a grouped node stands for (e.g. 14 PCs) */
  count?: number;
  ip?: string;
}

export interface Link {
  id: string;
  from: { device: string; port: string };
  to: { device: string; port: string };
  kind: 'access' | 'trunk' | 'routed' | 'uplink';
  subnet?: string;
}

export interface ConfigLine {
  cmd: string;
  /** Plain-language reason the line exists */
  why?: string;
}

export interface DeviceConfig {
  deviceId: string;
  hostname: string;
  lines: ConfigLine[];
}

export interface AclRule {
  action: 'permit' | 'deny';
  srcVlan: number | 'any';
  dstVlan: number | 'any';
  note: string;
}

export interface HardwareRecommendation {
  role: 'router' | 'core-switch' | 'access-switch' | 'firewall';
  model: string;
  quantity: number;
  why: string;
}

export interface ValidationMessage {
  level: 'error' | 'warning' | 'info';
  text: string;
}

export interface NetworkDesign {
  requirements: Requirements;
  vlans: Vlan[];
  subnets: Subnet[];
  devices: Device[];
  links: Link[];
  acls: AclRule[];
  hardware: HardwareRecommendation[];
  messages: ValidationMessage[];
}
