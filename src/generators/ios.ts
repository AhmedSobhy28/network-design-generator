import type { ConfigLine, Device, DeviceConfig, Link, NetworkDesign, Subnet } from '../types/network';
import { intToIp, ipToInt } from '../utils/ipv4';

const DOMAIN = 'lab.local';
const MGMT_VLAN = 99;
const SERVERS_VLAN = 100;
const NATIVE_VLAN = 999;
const OSPF_PROCESS = 1;
const WAN_PORT = 'Gi0/0';
const WAN_IP = '203.0.113.2';
const WAN_MASK = '255.255.255.252';
const WAN_GATEWAY = '203.0.113.1';
const DNS_SERVER = '8.8.8.8';

/* ------------------------------------------------------------------ */
/* Small helpers                                                      */
/* ------------------------------------------------------------------ */

const L = (cmd: string, why: string): ConfigLine => ({ cmd, why });

const isEnd = (d: Device): boolean => d.kind === 'pc' || d.kind === 'printer' || d.kind === 'server';
const isSwitchKind = (d: Device): boolean => d.kind === 'switch' || d.kind === 'l3switch';
const isRouterish = (d: Device): boolean => d.kind === 'router' || d.kind === 'firewall';
const isCore = (d: Device): boolean => d.id === 'CORE' || d.kind === 'l3switch';

function cleanName(name: string): string {
  const s = name.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return (s || 'VLAN').slice(0, 32);
}

function longPort(port: string): string {
  const m = /^([A-Za-z]+)\s*(\d.*)$/.exec(port.trim());

  if (!m) return port;
  const [, kind = '', rest = ''] = m;
  const map: Record<string, string> = {
    gi: 'GigabitEthernet',
    fa: 'FastEthernet',
    te: 'TenGigabitEthernet',
    eth: 'Ethernet',
    se: 'Serial',
    lo: 'Loopback',
  };
  const full = map[kind.toLowerCase()];
  return full ? `${full}${rest}` : port;
}

function portKey(port: string): number[] {
  return (port.match(/\d+/g) ?? []).map(Number);
}

function comparePorts(a: string, b: string): number {
  const x = portKey(a);
  const y = portKey(b);
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i += 1) {
    const diff = (x[i] ?? -1) - (y[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}

function rank(id: string): number {
  if (id === 'R1') return 0;
  if (id === 'FW1') return 1;

  if (id === 'CORE') return 2;
  const m = /^SW(\d+)$/.exec(id);
  return m ? 3 + Number(m[1]) : 1000;
}

function byRank(a: Device, b: Device): number {
  return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id);
}

function findDevice(design: NetworkDesign, id: string): Device | undefined {
  return design.devices.find((d) => d.id === id);
}

function allVlanIds(design: NetworkDesign): number[] {
  const ids = new Set<number>(design.vlans.map((v) => v.id));
  for (const s of design.subnets) {
    if (s.kind === 'vlan' && s.vlanId !== null) ids.add(s.vlanId);
  }
  return Array.from(ids).sort((a, b) => a - b);
}

function accessVlan(design: NetworkDesign, d: Device): number | undefined {
  if (d.vlanId !== undefined) return d.vlanId;
  const first = d.vlans?.[0];
  if (first !== undefined) return first;
  if (d.kind === 'server' && allVlanIds(design).includes(SERVERS_VLAN)) return SERVERS_VLAN;
  return undefined;
}

/**
 * A link is routed when it is flagged so, or when the design is an l3core
 * design and the link joins a router/firewall to the rest of the network.

 */
export function isRoutedLink(design: NetworkDesign, link: Link, a: Device, b: Device): boolean {
  if (link.kind === 'routed') return true;
  if (design.mode !== 'l3core') return false;
  return (isRouterish(a) && !isEnd(b)) || (isRouterish(b) && !isEnd(a));
}

function trunkVlans(design: NetworkDesign, a: Device, b: Device): number[] {
  const all = allVlanIds(design);
  const set = new Set<number>();
  if (isRouterish(a) || isRouterish(b)) {
    all.forEach((v) => set.add(v));
  } else {
    const access = [a, b].filter((d) => !isCore(d));
    if (access.length === 0) {
      all.forEach((v) => set.add(v));
    }
    for (const d of access) {
      const list = d.vlans && d.vlans.length > 0 ? d.vlans : all;
      list.forEach((v) => set.add(v));
    }
  }
  if (all.includes(MGMT_VLAN)) set.add(MGMT_VLAN);
  return Array.from(set).sort((x, y) => x - y);
}

/** VLAN ids a link carries: [] for routed links, [access vlan] for host links, the allowed list for trunks. */
export function linkVlans(design: NetworkDesign, link: Link): number[] {
  const a = findDevice(design, link.from.device);
  const b = findDevice(design, link.to.device);
  if (!a || !b) return [];
  if (isRoutedLink(design, link, a, b)) return [];

  const end = isEnd(a) ? a : isEnd(b) ? b : undefined;
  if (end) {
    const v = accessVlan(design, end);
    return v === undefined ? [] : [v];
  }
  return trunkVlans(design, a, b);
}

/* ------------------------------------------------------------------ */
/* Context                                                            */
/* ------------------------------------------------------------------ */

interface Ctx {
  design: NetworkDesign;
  roas: boolean;
  devices: Map<string, Device>;
  vlanSubnets: Map<number, Subnet>;
  vlanIds: number[];
  vlanNames: Map<number, string>;
  p2p: Subnet[];
  loopbacks: Subnet[];
  mgmt: Subnet | undefined;
  mgmtIps: Map<string, string>;
}

interface Entry {
  link: Link;
  port: string;
  peerId: string;
  peerPort: string;
  peer: Device | undefined;
}


function buildCtx(design: NetworkDesign): Ctx {
  const devices = new Map<string, Device>(design.devices.map((d): [string, Device] => [d.id, d]));
  const vlanSubnets = new Map<number, Subnet>();
  for (const s of design.subnets) {
    if (s.kind === 'vlan' && s.vlanId !== null) vlanSubnets.set(s.vlanId, s);
  }
  const vlanNames = new Map<number, string>();
  for (const v of design.vlans) vlanNames.set(v.id, v.name);
  for (const [id, s] of vlanSubnets) {
    if (!vlanNames.has(id)) vlanNames.set(id, s.name);
  }
  const mgmt = vlanSubnets.get(MGMT_VLAN);
  const roas = design.mode === 'roas';
  return {
    design,
    roas,
    devices,
    vlanSubnets,
    vlanIds: allVlanIds(design),
    vlanNames,
    p2p: design.subnets.filter((s) => s.kind === 'p2p'),
    loopbacks: design.subnets.filter((s) => s.kind === 'loopback'),
    mgmt,
    mgmtIps: assignMgmtIps(design, mgmt, roas),
  };
}

function assignMgmtIps(design: NetworkDesign, mgmt: Subnet | undefined, roas: boolean): Map<string, string> {
  const out = new Map<string, string>();
  if (!mgmt) return out;
  const lo = ipToInt(mgmt.firstHost);

  const hi = ipToInt(mgmt.lastHost);
  const used = new Set<number>([ipToInt(mgmt.gateway ?? mgmt.firstHost)]);
  const targets = design.devices
    .filter((d) => isSwitchKind(d) && !(isCore(d) && !roas))
    .sort(byRank);
  for (const d of targets) {
    if (d.ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(d.ip)) {
      const n = ipToInt(d.ip);
      if (n >= lo && n <= hi && !used.has(n)) {
        used.add(n);
        out.set(d.id, d.ip);
      }
    }
  }
  let next = lo;
  for (const d of targets) {
    if (out.has(d.id)) continue;
    while (next <= hi && used.has(next)) next += 1;
    if (next > hi) break;
    used.add(next);
    out.set(d.id, intToIp(next));
    next += 1;
  }
  return out;
}

function linksOf(ctx: Ctx, id: string): Entry[] {
  const out: Entry[] = [];
  for (const link of ctx.design.links) {
    if (link.from.device === id) {
      out.push({
        link,

        port: link.from.port,
        peerId: link.to.device,
        peerPort: link.to.port,
        peer: ctx.devices.get(link.to.device),
      });
    } else if (link.to.device === id) {
      out.push({
        link,
        port: link.to.port,
        peerId: link.from.device,
        peerPort: link.from.port,
        peer: ctx.devices.get(link.from.device),
      });
    }
  }
  return out.sort((a, b) => comparePorts(a.port, b.port));
}

function vlanName(ctx: Ctx, id: number): string {
  return ctx.vlanNames.get(id) ?? `VLAN${id}`;
}

/* ------------------------------------------------------------------ */
/* Routed links and addressing                                        */
/* ------------------------------------------------------------------ */

function isRoutedPair(ctx: Ctx, link: Link): boolean {
  const a = ctx.devices.get(link.from.device);
  const b = ctx.devices.get(link.to.device);
  return !!a && !!b && isRoutedLink(ctx.design, link, a, b);
}


function p2pForLink(ctx: Ctx, link: Link, fallbackIndex: number): Subnet | undefined {
  if (link.subnet) {
    const key = link.subnet.trim();
    const net = key.split('/')[0] ?? key;
    const hit = ctx.p2p.find((s) => s.network === net || s.name === key);
    if (hit) return hit;
  }
  return ctx.p2p[fallbackIndex];
}

function routedSubnet(ctx: Ctx, link: Link): Subnet | undefined {
  const routed = ctx.design.links.filter((l) => isRoutedPair(ctx, l));
  return p2pForLink(ctx, link, routed.indexOf(link));
}

/** The lower-ranked device (R1 < FW1 < CORE < SWn) takes the first host, the other the last. */
function sideIp(sn: Subnet, selfId: string, peerId: string): string {
  return rank(selfId) <= rank(peerId) ? sn.firstHost : sn.lastHost;
}

interface RoutedIf {
  port: string;
  peerId: string;
  subnet: Subnet | undefined;
}

function routedIfs(ctx: Ctx, dev: Device): RoutedIf[] {
  const out: RoutedIf[] = [];
  const seen = new Set<string>();
  for (const e of linksOf(ctx, dev.id)) {
    if (!e.peer || !isRoutedPair(ctx, e.link)) continue;
    const port = longPort(e.port);

    if (seen.has(port)) continue;
    seen.add(port);
    out.push({ port, peerId: e.peerId, subnet: routedSubnet(ctx, e.link) });
  }
  return out;
}

function loopbackFor(ctx: Ctx, dev: Device): Subnet | undefined {
  const re = new RegExp(`\\b${dev.id}\\b`, 'i');
  const byName = ctx.loopbacks.find((s) => re.test(s.name));
  if (byName) return byName;
  return ctx.loopbacks[dev.id === 'R1' ? 0 : 1];
}

function needsEncap(dev: Device): boolean {
  if (dev.kind === 'l3switch') return !/(3650|3850|9[0-9]{3})/.test(dev.model);
  return /(3560|3750|4500|6500)/.test(dev.model);
}

function carriedVlans(ctx: Ctx, dev: Device): number[] {
  const set = new Set<number>(dev.vlans && dev.vlans.length > 0 ? dev.vlans : ctx.vlanIds);
  if (ctx.vlanIds.includes(MGMT_VLAN)) set.add(MGMT_VLAN);
  return Array.from(set).sort((a, b) => a - b);
}

/* ------------------------------------------------------------------ */
/* Common sections                                                    */
/* ------------------------------------------------------------------ */

function baseLines(host: string, isSwitch: boolean): ConfigLine[] {
  const lines: ConfigLine[] = [
    L(`hostname ${host}`, 'Name the device so prompts and logs are readable'),

    L('no ip domain-lookup', 'Stop the CLI from freezing while it tries to resolve mistyped commands as hostnames'),
    L(`ip domain-name ${DOMAIN}`, 'A domain name is required before RSA keys for SSH can be generated'),
    L('enable secret CHANGE_ME', 'Hashed privileged-mode password (placeholder: replace it)'),
    L('username admin secret CHANGE_ME', 'Local admin account for SSH logins (placeholder password)'),
    L('service password-encryption', 'Obscure any plain-text passwords in the configuration'),
    L('banner motd #Authorized access only. Disconnect now if you are not authorized.#', 'Legal warning shown before login'),
    L('crypto key generate rsa modulus 2048', 'Create the 2048-bit RSA key pair that SSH needs'),
    L('ip ssh version 2', 'Allow SSH version 2 only'),
    L('line console 0', 'Console line settings'),
    L(' logging synchronous', 'Keep log messages from interrupting what you type'),
    L(' exec-timeout 10 0', 'Log out an idle console after 10 minutes'),
    L('line vty 0 15', 'Remote-access lines'),
    L(' login local', 'Authenticate against the local admin account'),
    L(' transport input ssh', 'SSH only: Telnet sends passwords in clear text'),
    L(' exec-timeout 10 0', 'Log out idle remote sessions after 10 minutes'),
  ];
  if (isSwitch) {
    lines.push(
      L('vtp mode transparent', 'Do not learn or overwrite VLANs from other switches via VTP'),
      L('spanning-tree mode rapid-pvst', 'Rapid PVST+ converges in about a second instead of 30-50 seconds'),
    );
  }
  return lines;
}

function vlanDefs(ctx: Ctx, ids: number[]): ConfigLine[] {
  const out: ConfigLine[] = [];
  for (const id of ids) {
    out.push(
      L(`vlan ${id}`, `Create VLAN ${id}`),
      L(` name ${cleanName(vlanName(ctx, id))}`, 'Readable VLAN name shown in show vlan brief'),
    );

  }
  out.push(
    L(`vlan ${NATIVE_VLAN}`, 'Unused VLAN used as native VLAN on trunks (no user traffic rides it)'),
    L(' name NATIVE_UNUSED', 'Marks the VLAN as intentionally empty'),
  );
  return out;
}

function aclName(id: number): string {
  return `ACL_VLAN${id}_IN`;
}

function aclSection(ctx: Ctx): ConfigLine[] {
  const out: ConfigLine[] = [];
  for (const id of ctx.vlanIds) {
    const src = ctx.vlanSubnets.get(id);
    if (!src) continue;
    out.push(
      L(`ip access-list extended ${aclName(id)}`, `Filters traffic entering the gateway of VLAN ${id} (${vlanName(ctx, id)})`),
      L(' permit udp any eq bootpc any eq bootps', 'DHCP requests must reach the DHCP server on this gateway, or clients get no address'),
      L(' permit icmp any any echo-reply', 'ACLs are stateless: ping replies must be allowed back out of this VLAN'),
      L(' permit tcp any any established', 'Return traffic of TCP sessions opened from other VLANs (stateless ACL limitation)'),
    );
    if (id === SERVERS_VLAN) {
      out.push(L(' permit udp any eq domain any', 'DNS answers sent by servers must not be dropped'));
    }
    for (const r of ctx.design.acls) {
      if (r.srcVlan !== 'any' && r.srcVlan !== id) continue;
      if (r.dstVlan === id) continue;
      let dst = 'any';
      if (r.dstVlan !== 'any') {
        const d = ctx.vlanSubnets.get(r.dstVlan);

        if (!d) continue;
        dst = `${d.network} ${d.wildcard}`;
      }
      out.push(L(` ${r.action} ip ${src.network} ${src.wildcard} ${dst}`, r.note || `${r.action} traffic from VLAN ${id}`));
    }
    out.push(L(' deny ip any any', 'Explicit final deny so hit counters show what is blocked'));
  }
  return out;
}

function natAcl(ctx: Ctx): ConfigLine[] {
  const out: ConfigLine[] = [];
  for (const id of ctx.vlanIds) {
    const s = ctx.vlanSubnets.get(id);
    if (!s) continue;
    if (out.length === 0) {
      out.push(L('ip access-list standard NAT_INSIDE', 'Selects which inside subnets are translated to the WAN address'));
    }
    out.push(L(` permit ${s.network} ${s.wildcard}`, `Translate VLAN ${id} (${vlanName(ctx, id)}) when it goes out`));
  }
  return out;
}

function isDhcpVlan(ctx: Ctx, id: number): boolean {
  if (id === MGMT_VLAN || id === SERVERS_VLAN) return false;
  const n = vlanName(ctx, id).toUpperCase();
  return n !== 'MGMT' && n !== 'SERVERS';
}

function dhcpSection(ctx: Ctx): ConfigLine[] {
  const excluded: ConfigLine[] = [];
  const pools: ConfigLine[] = [];

  for (const id of ctx.vlanIds) {
    const s = ctx.vlanSubnets.get(id);
    if (!s || !isDhcpVlan(ctx, id)) continue;
    const gw = s.gateway ?? s.firstHost;
    const n = Math.max(1, Math.min(1 + Math.min(9, Math.floor((s.usableHosts - 2) / 4)), s.usableHosts - 1));
    const last = intToIp(ipToInt(s.firstHost) + n - 1);
    excluded.push(
      L(
        n === 1 ? `ip dhcp excluded-address ${s.firstHost}` : `ip dhcp excluded-address ${s.firstHost} ${last}`,
        `VLAN ${id}: keep the gateway${n === 1 ? '' : ' and a small static range'} out of the pool`,
      ),
    );
    pools.push(
      L(`ip dhcp pool VLAN${id}_${cleanName(vlanName(ctx, id))}`, `Automatic addressing for VLAN ${id}`),
      L(` network ${s.network} ${s.mask}`, 'Subnet handed out to clients'),
      L(` default-router ${gw}`, 'Clients use the VLAN gateway as their default gateway'),
      L(` dns-server ${DNS_SERVER}`, 'Public DNS resolver (placeholder: use your own if you have one)'),
    );
  }
  return [...excluded, ...pools];
}

function ospf(
  rid: string | undefined,
  activePorts: string[],
  nets: Subnet[],
  originate: boolean,
): ConfigLine[] {
  const out: ConfigLine[] = [L(`router ospf ${OSPF_PROCESS}`, 'Single OSPF process, everything in area 0')];
  if (rid) out.push(L(` router-id ${rid}`, 'Fixed router-id so it never changes when interfaces flap'));
  out.push(L(' passive-interface default', 'No OSPF hellos toward user VLANs or the WAN'));
  for (const p of activePorts) {

    out.push(L(` no passive-interface ${p}`, 'Form the OSPF neighbor on this routed link only'));
  }
  for (const s of nets) {
    out.push(L(` network ${s.network} ${s.wildcard} area 0`, `Advertise ${s.network}/${s.prefix} into area 0`));
  }
  if (originate) {
    out.push(L(' default-information originate', 'Tell the rest of the network to send internet traffic here'));
  }
  return out;
}

function loopbackLines(lo: Subnet | undefined): ConfigLine[] {
  if (!lo) return [];
  return [
    L('interface Loopback0', 'Always-up interface used as router-id and management address'),
    L(` ip address ${lo.network} ${lo.mask}`, 'Host address from the loopback block'),
  ];
}

function mgmtSvi(ctx: Ctx, dev: Device): ConfigLine[] {
  const ip = ctx.mgmtIps.get(dev.id);
  if (!ctx.mgmt || !ip) return [];
  return [
    L(`interface Vlan${MGMT_VLAN}`, 'Management SVI: the address you SSH to'),
    L(` description Management for ${dev.name}`, 'Label the interface'),
    L(` ip address ${ip} ${ctx.mgmt.mask}`, 'Static management address in the MGMT subnet'),
    L(' no shutdown', 'Bring the SVI up'),
    L(`ip default-gateway ${ctx.mgmt.gateway ?? ctx.mgmt.firstHost}`, 'A layer-2 switch needs a gateway to be managed from other subnets'),
  ];
}

function portLines(ctx: Ctx, dev: Device): ConfigLine[] {

  const out: ConfigLine[] = [];
  const l3 = isCore(dev) && !ctx.roas;
  const seen = new Set<string>();
  for (const e of linksOf(ctx, dev.id)) {
    const port = longPort(e.port);
    const peer = e.peer;
    if (!peer || seen.has(port)) continue;
    seen.add(port);

    if (isEnd(peer)) {
      const vlan = accessVlan(ctx.design, peer);
      const hosts = peer.count && peer.count > 1 ? ` (${peer.count} hosts)` : '';
      out.push(
        L(`interface ${port}`, `Port facing ${peer.name}`),
        L(` description ${peer.name}${hosts}`, 'Label the port for troubleshooting'),
        L(' switchport mode access', 'Fixed access port: no trunk negotiation with end devices'),
      );
      if (vlan !== undefined) {
        out.push(L(` switchport access vlan ${vlan}`, `Put ${peer.name} in VLAN ${vlan} (${vlanName(ctx, vlan)})`));
      }
      out.push(
        L(' spanning-tree portfast', 'Skip the STP listening/learning delay on host ports'),
        L(' spanning-tree bpduguard enable', 'Err-disable the port if someone plugs a switch into it'),
      );
      continue;
    }

    if (l3 && isRoutedPair(ctx, e.link)) {
      const sn = routedSubnet(ctx, e.link);
      out.push(
        L(`interface ${port}`, `Routed uplink to ${peer.name}`),
        L(` description Routed link to ${peer.name}`, 'Label the port for troubleshooting'),

        L(' no switchport', 'Turn the switch port into a routed port'),
      );
      if (sn) {
        out.push(L(` ip address ${sideIp(sn, dev.id, e.peerId)} ${sn.mask}`, 'Point-to-point /30 toward the router'));
      }
      out.push(L(' no shutdown', 'Bring the routed port up'));
      continue;
    }

    const vlans = linkVlans(ctx.design, e.link);
    out.push(
      L(`interface ${port}`, `Trunk toward ${peer.name}`),
      L(` description Trunk to ${peer.name}`, 'Label the port for troubleshooting'),
    );
    if (needsEncap(dev)) {
      out.push(L(' switchport trunk encapsulation dot1q', 'This platform supports ISL too, so dot1q must be chosen explicitly'));
    }
    out.push(
      L(' switchport mode trunk', 'Fixed trunk: carries several VLANs'),
      L(` switchport trunk native vlan ${NATIVE_VLAN}`, 'Native VLAN is an unused one, so untagged frames go nowhere'),
    );
    if (vlans.length > 0) {
      out.push(L(` switchport trunk allowed vlan ${vlans.join(',')}`, 'Carry only the VLANs that are needed on this link'));
    }
    out.push(L(' switchport nonegotiate', 'Disable DTP: the trunk is configured by hand'));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Per-device builders                                                */
/* ------------------------------------------------------------------ */


function routerConfig(ctx: Ctx, dev: Device): ConfigLine[] {
  const lines = baseLines(dev.name, false);
  const lo = loopbackLines(loopbackFor(ctx, dev));
  const loSubnet = loopbackFor(ctx, dev);
  lines.push(...lo);
  if (ctx.roas) lines.push(...aclSection(ctx));
  lines.push(...natAcl(ctx));
  if (ctx.roas) lines.push(...dhcpSection(ctx));

  const wan = longPort(WAN_PORT);
  lines.push(
    L(`interface ${wan}`, 'WAN interface toward the ISP'),
    L(' description WAN uplink to the ISP', 'Label the port for troubleshooting'),
    L(` ip address ${WAN_IP} ${WAN_MASK}`, 'Placeholder address (TEST-NET-3): replace with the ISP-provided one'),
    L(' ip nat outside', 'Mark this side as the outside of NAT'),
    L(' no shutdown', 'Bring the WAN port up'),
  );

  const routed = routedIfs(ctx, dev).filter((r) => r.port !== wan);
  if (!ctx.roas && routed.length === 0) {
    routed.push({ port: longPort('Gi0/1'), peerId: 'CORE', subnet: ctx.p2p[0] });
  }

  if (ctx.roas) {
    const entry = linksOf(ctx, dev.id).find(
      (e) => longPort(e.port) !== wan && !(e.peer && isRoutedPair(ctx, e.link)),
    );
    const lan = entry ? longPort(entry.port) : longPort('Gi0/1');
    lines.push(
      L(`interface ${lan}`, 'Physical LAN port that carries every VLAN as a trunk'),
      L(' description Trunk to CORE (router-on-a-stick)', 'Label the port for troubleshooting'),

      L(' no shutdown', 'The physical port must be up for the sub-interfaces to work'),
    );
    for (const id of ctx.vlanIds) {
      const s = ctx.vlanSubnets.get(id);
      if (!s) continue;
      lines.push(
        L(`interface ${lan}.${id}`, `Sub-interface = default gateway of VLAN ${id}`),
        L(` description Gateway for VLAN ${id} (${vlanName(ctx, id)})`, 'Label the sub-interface'),
        L(` encapsulation dot1q ${id}`, `Accept and send frames tagged with VLAN ${id}`),
        L(` ip address ${s.gateway ?? s.firstHost} ${s.mask}`, 'Gateway address of the VLAN (first usable host)'),
        L(` ip access-group ${aclName(id)} in`, 'Apply the access policy to traffic entering from this VLAN'),
        L(' ip nat inside', 'Mark this side as the inside of NAT'),
      );
    }
  }

  for (const r of routed) {
    lines.push(
      L(`interface ${r.port}`, `Routed link toward ${r.peerId}`),
      L(` description Routed link to ${r.peerId}`, 'Label the port for troubleshooting'),
    );
    if (r.subnet) {
      lines.push(L(` ip address ${sideIp(r.subnet, dev.id, r.peerId)} ${r.subnet.mask}`, 'Point-to-point /30 toward the LAN'));
    }
    lines.push(
      L(' ip nat inside', 'Mark this side as the inside of NAT'),
      L(' no shutdown', 'Bring the routed port up'),
    );
  }

  lines.push(
    L(`ip nat inside source list NAT_INSIDE interface ${wan} overload`, 'PAT: all inside hosts share the WAN address'),

    L(`ip route 0.0.0.0 0.0.0.0 ${WAN_GATEWAY}`, 'Default route to the ISP (placeholder gateway)'),
  );

  if (!ctx.roas) {
    const nets: Subnet[] = [];
    if (loSubnet) nets.push(loSubnet);
    for (const r of routed) if (r.subnet) nets.push(r.subnet);
    const first = routed[0];
    const rid = loSubnet
      ? loSubnet.network
      : first?.subnet
        ? sideIp(first.subnet, dev.id, first.peerId)
        : undefined;
    lines.push(
      ...ospf(
        rid,
        routed.map((r) => r.port),
        nets,
        true,
      ),
    );
  }
  return lines;
}

function coreConfig(ctx: Ctx, dev: Device): ConfigLine[] {
  const l3 = !ctx.roas;
  const lines = baseLines(dev.name, true);
  if (l3) lines.push(L('ip routing', 'Turn the switch into a layer-3 device so SVIs route between VLANs'));
  lines.push(...vlanDefs(ctx, ctx.vlanIds));
  if (ctx.vlanIds.length > 0) {
    lines.push(L(`spanning-tree vlan ${ctx.vlanIds.join(',')} root primary`, 'CORE is the root bridge for every VLAN'));

  }
  const lo = l3 ? loopbackFor(ctx, dev) : undefined;
  lines.push(...loopbackLines(lo));
  if (l3) lines.push(...aclSection(ctx), ...dhcpSection(ctx));
  lines.push(...portLines(ctx, dev));

  if (l3) {
    for (const id of ctx.vlanIds) {
      const s = ctx.vlanSubnets.get(id);
      if (!s) continue;
      lines.push(
        L(`interface Vlan${id}`, `SVI = default gateway of VLAN ${id}`),
        L(` description Gateway for VLAN ${id} (${vlanName(ctx, id)})`, 'Label the SVI'),
        L(` ip address ${s.gateway ?? s.firstHost} ${s.mask}`, 'Gateway address of the VLAN (first usable host)'),
        L(` ip access-group ${aclName(id)} in`, 'Apply the access policy to traffic entering from this VLAN'),
        L(' no shutdown', 'Bring the SVI up'),
      );
    }
    const routed = routedIfs(ctx, dev);
    const nets: Subnet[] = [];
    for (const id of ctx.vlanIds) {
      const s = ctx.vlanSubnets.get(id);
      if (s) nets.push(s);
    }
    for (const r of routed) if (r.subnet) nets.push(r.subnet);
    if (lo) nets.push(lo);
    const first = routed[0];
    const rid = lo ? lo.network : first?.subnet ? sideIp(first.subnet, dev.id, first.peerId) : undefined;
    lines.push(
      ...ospf(
        rid,
        routed.map((r) => r.port),

        nets,
        false,
      ),
    );
  } else {
    lines.push(...mgmtSvi(ctx, dev));
  }
  return lines;
}

function accessConfig(ctx: Ctx, dev: Device): ConfigLine[] {
  const lines = baseLines(dev.name, true);
  lines.push(...vlanDefs(ctx, carriedVlans(ctx, dev)));
  lines.push(...portLines(ctx, dev));
  lines.push(...mgmtSvi(ctx, dev));
  return lines;
}

function firewallConfig(ctx: Ctx, dev: Device): ConfigLine[] {
  const lines: ConfigLine[] = [
    L(`hostname ${dev.name}`, 'Name the device so prompts and logs are readable'),
    L(`domain-name ${DOMAIN}`, 'A domain name is required before RSA keys for SSH can be generated'),
    L('enable password CHANGE_ME', 'Privileged-mode password (placeholder: replace it)'),
    L('username admin password CHANGE_ME privilege 15', 'Local admin account for SSH logins (placeholder password)'),
    L('aaa authentication ssh console LOCAL', 'Authenticate SSH logins against the local account'),
    L('crypto key generate rsa modulus 2048', 'Create the 2048-bit RSA key pair that SSH needs'),
    L('ssh version 2', 'Allow SSH version 2 only'),
    L('ssh timeout 10', 'Log out idle SSH sessions after 10 minutes'),
    L('banner motd Authorized access only', 'Legal warning shown before login'),
  ];

  interface FwIf {

    port: string;
    name: string;
    level: number;
    peerId: string;
    subnet: Subnet | undefined;
  }
  const ifs: FwIf[] = [];
  let inside = 0;
  const seen = new Set<string>();
  for (const e of linksOf(ctx, dev.id)) {
    const port = longPort(e.port);
    if (seen.has(port)) continue;
    seen.add(port);
    const outside = e.peerId === 'R1' || e.peer?.kind === 'router';
    let name = 'outside';
    let level = 0;
    if (!outside) {
      name = inside === 0 ? 'inside' : `dmz${inside}`;
      level = inside === 0 ? 100 : 50;
      inside += 1;
    }
    ifs.push({ port, name, level, peerId: e.peerId, subnet: routedSubnet(ctx, e.link) });
  }

  for (const i of ifs) {
    lines.push(
      L(`interface ${i.port}`, `Firewall interface toward ${i.peerId}`),
      L(` nameif ${i.name}`, 'Security zone name used in policies and routes'),
      L(` security-level ${i.level}`, i.level === 0 ? 'Least trusted zone' : 'Trusted zone: may initiate traffic toward lower levels'),
    );
    if (i.subnet) {
      lines.push(L(` ip address ${sideIp(i.subnet, dev.id, i.peerId)} ${i.subnet.mask}`, 'Point-to-point /30 address from the design'));

    } else {
      lines.push(L(' ! set the IP address for this link manually', 'The design has no point-to-point subnet for this link'));
    }
    lines.push(L(' no shutdown', 'Bring the interface up'));
  }

  if (ifs.some((i) => i.name === 'inside')) {
    lines.push(
      L(
        ctx.mgmt ? `ssh ${ctx.mgmt.network} ${ctx.mgmt.mask} inside` : 'ssh 0.0.0.0 0.0.0.0 inside',
        'Allow SSH management from the inside only',
      ),
    );
  }
  lines.push(
    L('policy-map global_policy', 'Default inspection policy'),
    L(' class inspection_default', 'Match the default inspection traffic class'),
    L('  inspect icmp', 'Let ping replies back in without opening the outside'),
  );

  if (!ctx.roas) {
    const nets = ifs.map((i) => i.subnet).filter((s): s is Subnet => s !== undefined);
    if (nets.length > 0) {
      lines.push(L(`router ospf ${OSPF_PROCESS}`, 'Exchange routes with R1 and CORE'));
      for (const s of nets) {
        lines.push(L(` network ${s.network} ${s.mask} area 0`, `Run OSPF on ${s.network}/${s.prefix}`));
      }
    }
  } else {
    for (const i of ifs) {
      if (!i.subnet) continue;
      const peerIp = rank(i.peerId) <= rank(dev.id) ? i.subnet.firstHost : i.subnet.lastHost;

      if (i.name === 'outside') {
        lines.push(L(`route outside 0.0.0.0 0.0.0.0 ${peerIp}`, 'Default route toward the edge router'));
      } else if (i.name === 'inside') {
        for (const id of ctx.vlanIds) {
          const s = ctx.vlanSubnets.get(id);
          if (!s) continue;
          lines.push(L(`route inside ${s.network} ${s.mask} ${peerIp}`, `Route to VLAN ${id} via the inside neighbor`));
        }
      }
    }
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

export function generateConfigs(design: NetworkDesign): DeviceConfig[] {
  const ctx = buildCtx(design);
  const targets = design.devices.filter((d) => !isEnd(d)).sort(byRank);
  return targets.map((dev): DeviceConfig => {
    let lines: ConfigLine[];
    if (dev.kind === 'router') lines = routerConfig(ctx, dev);
    else if (dev.kind === 'firewall') lines = firewallConfig(ctx, dev);
    else if (isCore(dev)) lines = coreConfig(ctx, dev);
    else lines = accessConfig(ctx, dev);
    return { deviceId: dev.id, hostname: dev.name, lines };
  });
          }
