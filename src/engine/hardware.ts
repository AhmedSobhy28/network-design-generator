/*
 * Hardware recommendation engine.
 *
 * Datasheet grounding. These pages came back in a web search. I read the
 * excerpts the search returned and did not open the full pages myself.
 * - Catalyst 1000 (L2 only, 24 GE, 4 SFP uplinks; C1000-24T-4G-L has no PoE,
 *   C1000-24P-4G-L is PoE+ with a 195 W budget):
 *   https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-1000-series-switches/nb-06-cat1k-ser-switch-ds-cte-en.html
 *   https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/hardware/installation/24_48_port_hig/b_c1000_24_48_hig/product_overview.html
 * - Catalyst 9200 / 9200L (L3: OSPF, EIGRP, RIP, routed access; 24/48 ports;
 *   -E = Network Essentials, -A = Network Advantage):
 *   https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html
 * - ISR 1100 (C1111-8P: 8 GE LAN, 2 GE WAN, about 1.67 Gbps IPv4 IMIX
 *   forwarding, 100K NAT sessions). Only seen in a mirror of the Cisco 1000
 *   Series ISR data sheet: https://vnsup.com/wp-content/uploads/2024/08/Cisco-1000-Series-Integrated-Services-Routers-Data-Sheet.pdf
 *
 * Unverified (no official page was read for these):
 * - ISR 4321 / ISR 4331 throughput and onboard port counts. The tiers below
 *   use them as "typical branch router" classes only.
 * - Cisco Secure Firewall 1010 / 1120 throughput and port counts.
 * - Packet Tracer model availability varies by PT version. The ISR 4331, 2960-24TT,
 *   3650-24PS and ASA 5506-X names are the models used in the generated design.
 * - Exact C9200L PoE variants and orderable SKUs. Check Cisco's current
 *   ordering guide before buying.
 */
import type {
  Device,
  HardwareRecommendation,
  Requirements,
  TopologyMode,
} from '../types/network';

// Matches the topology contract: 22 host ports per 24-port access switch
// (Fa0/1-22), one uplink, one spare port.
const ACCESS_PORTS = 24;
const ACCESS_UPLINKS = 2;
const SPARE_FACTOR = 1.2;

function countOf(device: Device): number {
  return device.count ?? 1;
}

function sumCount(devices: Device[], kind: Device['kind']): number {
  return devices
    .filter((d) => d.kind === kind)
    .reduce((acc, d) => acc + countOf(d), 0);
}

function needsPoe(req: Requirements): boolean {
  return req.purpose === 'clinic' || req.purpose === 'cafe' || req.guestWifi;
}

function routerRecommendation(
  req: Requirements,
  devices: Device[],
  mode: TopologyMode,
  endpoints: number,
): HardwareRecommendation {
  const fromTopology = devices.filter((d) => d.kind === 'router').length;
  const quantity = Math.max(1, fromTopology);
  let model: string;
  let tier: string;
  const ptModel = 'Cisco ISR 4331 (the model drawn in this design)';
  if (endpoints <= 100) {
    model = 'Cisco ISR 1100 (C1111-8P)';
    tier = 'a small-branch ISR 1100, which does routing, NAT and ACLs with ample headroom (about 1.67 Gbps IMIX per the datasheet)';
  } else if (endpoints <= 300) {
    model = 'Cisco ISR 4321';
    tier = 'a mid-size ISR 4321 class router with more throughput headroom (unverified figure)';
  } else {
    model = 'Cisco ISR 4331';
    tier = 'a larger ISR 4331 class router for heavier traffic (unverified figure)';
  }
  const lan =
    mode === 'roas'
      ? 'one trunk with a sub-interface per VLAN (router-on-a-stick)'
      : 'one routed /30 link to the L3 core switch';
  const redundancy = req.redundancy
    ? ' Redundancy was requested, which forces a layer 3 core. The generated design still has ONE edge router (R1); a second router for failover is not generated.'
    : '';
  return {
    role: 'router',
    model,
    quantity,
    why:
      `${endpoints} end devices need ${tier}. Its LAN side uses ${lan}, ` +
      `and it does NAT toward the internet.${redundancy} ` +
      `Packet Tracer equivalent: ${ptModel}.`,
  };
}

function firewallRecommendation(
  req: Requirements,
  devices: Device[],
  endpoints: number,
): HardwareRecommendation | null {
  if (req.purpose !== 'clinic' && req.purpose !== 'school') {
    return null;
  }
  const fromTopology = devices.filter((d) => d.kind === 'firewall').length;
  const quantity = Math.max(1, fromTopology);
  const model =
    endpoints <= 100
      ? 'Cisco Secure Firewall 1010'
      : 'Cisco Secure Firewall 1120';
  const reason =
    req.purpose === 'clinic'
      ? 'a clinic holds patient data, so traffic should be inspected and filtered at the edge'
      : 'a school needs content and threat filtering between students and the internet';
  return {
    role: 'firewall',
    model,
    quantity,
    why:
      `${endpoints} end devices and ${reason}. The ${model} class is sized for this ` +
      `user count (throughput unverified). The ASA 5506-X is end-of-life, so it is not recommended for a real purchase; it is used only because it is the firewall model available in Packet Tracer. ` +
      `Packet Tracer equivalent: ASA 5506-X.`,
  };
}

function coreRecommendation(
  devices: Device[],
  mode: TopologyMode,
  accessCount: number,
  serverCount: number,
): HardwareRecommendation {
  const quantity = Math.max(
    1,
    devices.filter((d) => d.kind === 'l3switch' || d.id === 'CORE').length,
  );
  const downlinks = 1 + accessCount + serverCount;
  const portsNeeded = Math.ceil(downlinks * SPARE_FACTOR);
  const big = portsNeeded > 24;
  const portLabel = big ? '48' : '24';
  if (mode === 'roas') {
    return {
      role: 'core-switch',
      model: big ? 'Cisco Catalyst 1000-48T-4G-L' : 'Cisco Catalyst 1000-24T-4G-L',
      quantity,
      why:
        `Mode is roas, so the router does inter-VLAN routing and the core only needs layer 2. ` +
        `It needs ${downlinks} ports (1 router uplink, ${accessCount} access switches, ` +
        `${serverCount} servers), or ${portsNeeded} with 20% spare, so a ${portLabel}-port Catalyst 1000 fits. ` +
        `Packet Tracer equivalent: Catalyst 2960-24TT (the model drawn in this design).`,
    };
  }
  return {
    role: 'core-switch',
    model: big ? 'Cisco Catalyst 9200L-48T-4G-E' : 'Cisco Catalyst 9200L-24T-4G-E',
    quantity,
    why:
      `Mode is l3core, so the core switch holds the VLAN gateways (SVIs) and routes between VLANs. ` +
      `That needs a layer 3 switch such as the Catalyst 9200L. It needs ${downlinks} ports ` +
      `(1 router uplink, ${accessCount} access switches, ${serverCount} servers), or ` +
      `${portsNeeded} with 20% spare, so a ${portLabel}-port model fits. ` +
      `Packet Tracer equivalent: Catalyst 3650-24PS (the model drawn in this design).`,
  };
}

function accessRecommendation(
  req: Requirements,
  devices: Device[],
  wiredHosts: number,
): HardwareRecommendation | null {
  const quantity = devices.filter(
    (d) => d.kind === 'switch' && d.name.startsWith('SW'),
  ).length;
  if (quantity === 0) {
    return null;
  }
  const poe = needsPoe(req);
  const portsWithSpare = wiredHosts; // the 22-port cap already leaves 1 spare port per switch
  const perSwitch = ACCESS_PORTS - ACCESS_UPLINKS;
  const minimum = Math.ceil(portsWithSpare / perSwitch);
  const poeText = poe
    ? 'PoE+ is recommended as an ASSUMPTION: the purpose (clinic, cafe) or guest Wi-Fi suggests access points or phones, but the input does not say how many.'
    : 'PoE is not needed on the information given (no access points or phones were requested).';
  const fit =
    quantity >= minimum
      ? `The topology uses ${quantity}, which covers that.`
      : `The topology uses only ${quantity}, so add switches (at least ${minimum} are needed).`;
  return {
    role: 'access-switch',
    model: poe ? 'Cisco Catalyst 1000-24P-4G-L' : 'Cisco Catalyst 1000-24T-4G-L',
    quantity,
    why:
      `${wiredHosts} wired PCs and printers need ${portsWithSpare} host ports. ` +
      `Each 24-port switch gives ${perSwitch} host ports after 1 uplink and 1 spare port, so at least ${minimum} are needed. ` +
      `${fit} ${poeText} Packet Tracer equivalent: Catalyst 2960-24TT.`,
  };
}

export function recommendHardware(
  req: Requirements,
  devices: Device[],
  mode: TopologyMode,
): HardwareRecommendation[] {
  const pcs = sumCount(devices, 'pc');
  const printers = sumCount(devices, 'printer');
  const servers = sumCount(devices, 'server');
  const wired = pcs + printers;
  const endpoints = wired + servers;
  const accessCount = devices.filter(
    (d) => d.kind === 'switch' && d.name.startsWith('SW'),
  ).length;

  const result: HardwareRecommendation[] = [];
  result.push(routerRecommendation(req, devices, mode, endpoints));
  const firewall = firewallRecommendation(req, devices, endpoints);
  if (firewall) {
    result.push(firewall);
  }
  result.push(coreRecommendation(devices, mode, accessCount, servers));
  const access = accessRecommendation(req, devices, wired);
  if (access) {
    result.push(access);
  }
  return result;
}
