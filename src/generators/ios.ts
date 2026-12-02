import type { ConfigLine, Device, DeviceConfig, Link, NetworkDesign, Subnet } from '../types/network';
import { intToIp, ipToInt } from '../utils/ipv4';
import { MGMT_VLAN, SERVERS_VLAN, excludedCount, isDhcpVlan, replyAllowed, ruleReason } from './connectivity';

const DOMAIN = 'lab.local';
const NATIVE_VLAN = 999;
const OSPF_PROCESS = 1;
const WAN_PORT = 'Gi0/0';
const WAN_IP = '203.0.113.2';
const WAN_MASK = '255.255.255.252';
const WAN_GATEWAY = '203.0.113.1';
const DNS_SERVER = '8.8.8.8';

/** Models that support both ISL and 802.1Q: they need an explicit encapsulation before "mode trunk". */
const ENCAP_MODELS = /(3550|3560|3750|4500|6500)/;

const STATIC_WHY =
  'Static routing is used in firewall designs: R1 - FW1 - CORE is a single chain with no alternative path, and static routes stay predictable across a firewall. Specific prefixes (no summary) avoid routing loops for unused address space. OSPF is used only when there is no firewall.';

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

export interface PortRange {
  prefix: string;
  first: number;
  last: number;
}

/** Parses a grouped-endpoint label such as 'Fa0/1-14'. Returns null for a plain port. */
export function parsePortRange(port: string): PortRange | null {
  const m = /^([A-Za-z]+\d+(?:\/\d+)*\/)(\d+)-(\d+)$/.exec(port.trim());
  if (!m) return null;
  const [, prefix = '', a = '', b = ''] = m;
  const first = Number(a);
  const last = Number(b);

  if (last < first) throw new Error(`Invalid port range "${port}": the end is below the start`);
  return { prefix, first, last };
}

/** Number of physical ports (and cables) a link label stands for. */
export function portCount(port: string): number {
  const r = parsePortRange(port);
  return r ? r.last - r.first + 1 : 1;
}

/** The IOS interface header for a link label: 'interface range FastEthernet0/1 - 14' or 'interface GigabitEthernet0/1'. */
export function portHeader(port: string): string {
  const r = parsePortRange(port);
  if (!r) return `interface ${longPort(port)}`;
  if (r.first === r.last) return `interface ${longPort(`${r.prefix}${r.first}`)}`;
  return `interface range ${longPort(`${r.prefix}${r.first}`)} - ${r.last}`;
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

/** 'switchport trunk encapsulation dot1q' is needed only on switch platforms that also speak ISL. */
function needsEncap(dev: Device): boolean {
  return isSwitchKind(dev) && ENCAP_MODELS.test(dev.model);
}

/* ------------------------------------------------------------------ */
/* Context                                                            */
/* ------------------------------------------------------------------ */

interface BaseBlock {
  network: string;
  mask: string;
}

interface Ctx {
  design: NetworkDesign;
  /** true only for router-on-a-stick designs (a firewall always forces l3core) */
  roas: boolean;
  fw: Device | undefined;
  devices: Map<string, Device>;

  vlanSubnets: Map<number, Subnet>;
  vlanIds: number[];
  vlanNames: Map<number, string>;
  p2p: Subnet[];
  loopbacks: Subnet[];
  mgmt: Subnet | undefined;
  mgmtIps: Map<string, string>;
  base: BaseBlock | undefined;
}

interface Entry {
  link: Link;
  port: string;
  peerId: string;
  peerPort: string;
  peer: Device | undefined;
}

function parseBase(cidr: string): BaseBlock | undefined {
  const [ip, p] = cidr.trim().split('/');
  const prefix = Number(p);
  if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return undefined;
  }
  const size = 2 ** (32 - prefix);
  return { network: intToIp(Math.floor(ipToInt(ip) / size) * size), mask: intToIp(2 ** 32 - size) };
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
  const fw = design.devices.find((d) => d.kind === 'firewall');
  const roas = design.mode === 'roas' && !fw;
  return {
    design,
    roas,
    fw,
    devices,
    vlanSubnets,
    vlanIds: allVlanIds(design),
    vlanNames,
    p2p: design.subnets.filter((s) => s.kind === 'p2p'),
    loopbacks: design.subnets.filter((s) => s.kind === 'loopback'),
    mgmt,
    mgmtIps: assignMgmtIps(design, mgmt, roas),
    base: parseBase(design.requirements.baseBlock),
  };
}

/** Management addresses: a switch keeps its Device.ip when it lies inside the MGMT subnet, otherwise it gets the next free one. */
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

function peerIp(sn: Subnet, selfId: string, peerId: string): string {
  return sideIp(sn, peerId, selfId);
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

function findCore(ctx: Ctx): Device | undefined {
  return ctx.devices.get('CORE') ?? Array.from(ctx.devices.values()).find((d) => d.kind === 'l3switch');
}

/**
 * Prefixes that live behind the firewall (static routing designs):
 * every VLAN subnet, the CORE loopback and, for R1 only, the FW1-CORE link.
 */
function lanSubnets(ctx: Ctx, includeCoreLinks: boolean): Subnet[] {
  const map = new Map<string, Subnet>();
  const add = (s: Subnet | undefined): void => {
    if (s) map.set(`${s.network}/${s.prefix}`, s);
  };
  for (const id of ctx.vlanIds) add(ctx.vlanSubnets.get(id));
  const core = findCore(ctx);

  if (core) {
    const r1 = ctx.devices.get('R1');
    const lo = loopbackFor(ctx, core);
    const r1Lo = r1 ? loopbackFor(ctx, r1) : undefined;
    if (lo && lo !== r1Lo) add(lo);
    if (includeCoreLinks) {
      for (const e of linksOf(ctx, core.id)) {
        if (e.peer && isRoutedPair(ctx, e.link)) add(routedSubnet(ctx, e.link));
      }
    }
  }
  return Array.from(map.values());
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

/**
 * One inbound extended ACL per VLAN gateway, generated from design.acls in
 * design order (first match wins, same as the connectivity matrix):
 *  1. DHCP to the local gateway (not a VLAN-to-VLAN flow, so it is outside the matrix)
 *  2. the design rules that apply to this source VLAN, verbatim and in order
 *  3. return-traffic lines, only where the design is silent AND the other VLAN may start sessions here
 *  4. explicit final deny
 * Nothing before step 2 can bypass a design deny, because steps 1 and 3 are narrow.
 */
function aclSection(ctx: Ctx): ConfigLine[] {
  const out: ConfigLine[] = [];
  const acls = ctx.design.acls;
  for (const id of ctx.vlanIds) {
    const src = ctx.vlanSubnets.get(id);
    if (!src) continue;
    out.push(
      L(
        `ip access-list extended ${aclName(id)}`,
        `Filters traffic entering the gateway of VLAN ${id} (${vlanName(ctx, id)}); stateless, so replies are modelled explicitly`,
      ),
    );
    if (isDhcpVlan(id, vlanName(ctx, id))) {
      out.push(
        L(
          ' permit udp host 0.0.0.0 eq 68 host 255.255.255.255 eq 67',

          'DHCP discover/request broadcast from a client with no address yet: without it the VLAN gets no addresses',
        ),
        L(
          ` permit udp ${src.network} ${src.wildcard} eq 68 host ${src.gateway ?? src.firstHost} eq 67`,
          'DHCP renewals, unicast to the DHCP server on this gateway only',
        ),
      );
    }
    acls.forEach((r, i) => {
      if (r.srcVlan !== 'any' && r.srcVlan !== id) return;
      if (r.dstVlan === id) return;
      let dst = 'any';
      if (r.dstVlan !== 'any') {
        const d = ctx.vlanSubnets.get(r.dstVlan);
        if (!d) return;
        dst = `${d.network} ${d.wildcard}`;
      }
      out.push(L(` ${r.action} ip ${src.network} ${src.wildcard} ${dst}`, ruleReason(r, i)));
    });
    for (const dstId of ctx.vlanIds) {
      if (dstId === id) continue;
      const d = ctx.vlanSubnets.get(dstId);
      if (!d || !replyAllowed(acls, id, dstId)) continue;
      const why = `Return traffic only: VLAN ${dstId} (${vlanName(ctx, dstId)}) may start sessions to this VLAN, and an inbound stateless ACL would otherwise drop the replies`;
      out.push(
        L(` permit icmp ${src.network} ${src.wildcard} ${d.network} ${d.wildcard} echo-reply`, why),
        L(` permit tcp ${src.network} ${src.wildcard} ${d.network} ${d.wildcard} established`, why),
      );
    }
    out.push(L(' deny ip any any', 'Explicit final deny (same as the implicit one) so hit counters show what is blocked'));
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

function dhcpSection(ctx: Ctx): ConfigLine[] {
  const excluded: ConfigLine[] = [];
  const pools: ConfigLine[] = [];
  for (const id of ctx.vlanIds) {
    const s = ctx.vlanSubnets.get(id);
    if (!s || !isDhcpVlan(id, vlanName(ctx, id))) continue;
    const gw = s.gateway ?? s.firstHost;
    const n = excludedCount(s);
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

function ospf(rid: string | undefined, activePorts: string[], nets: Subnet[], originate: boolean): ConfigLine[] {
  const out: ConfigLine[] = [L(`router ospf ${OSPF_PROCESS}`, 'Single OSPF process, everything in area 0 (used because there is no firewall in the path)')];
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
    const header = portHeader(e.port);
    const peer = e.peer;
    if (!peer || seen.has(header)) continue;
    seen.add(header);

    if (isEnd(peer)) {
      const vlan = accessVlan(ctx.design, peer);
      const n = portCount(e.port);
      const hosts = n > 1 ? ` (${n} hosts)` : '';
      out.push(
        L(header, n > 1 ? `Ports facing ${peer.name}` : `Port facing ${peer.name}`),
        L(` description ${peer.name}${hosts}`, 'Label the ports for troubleshooting'),
        L(' switchport mode access', 'Fixed access ports: no trunk negotiation with end devices'),
      );
      if (vlan !== undefined) {

        out.push(L(` switchport access vlan ${vlan}`, `Put ${peer.name} in VLAN ${vlan} (${vlanName(ctx, vlan)})`));
      }
      out.push(
        L(' spanning-tree portfast', 'Skip the STP listening/learning delay on host ports'),
        L(' spanning-tree bpduguard enable', 'Err-disable the port if someone plugs a switch into it'),
      );
      if (!isCore(dev)) {
        out.push(
          L(' switchport port-security', 'Limit which devices may use the port'),
          L(' switchport port-security maximum 1', 'One MAC address per port'),
          L(' switchport port-security mac-address sticky', 'Learn the connected MAC and keep it in the running config'),
          L(' switchport port-security violation restrict', 'Drop frames from unknown MACs and log them, without shutting the port'),
        );
      }
      continue;
    }

    if (l3 && isRoutedPair(ctx, e.link)) {
      const sn = routedSubnet(ctx, e.link);
      out.push(
        L(header, `Routed uplink to ${peer.name}`),
        L(` description Routed link to ${peer.name}`, 'Label the port for troubleshooting'),
        L(' no switchport', 'Turn the switch port into a routed port'),
      );
      if (sn) {
        out.push(L(` ip address ${sideIp(sn, dev.id, e.peerId)} ${sn.mask}`, `Point-to-point /30 toward ${peer.name}`));
      }
      out.push(L(' no shutdown', 'Bring the routed port up'));
      continue;
    }

    const vlans = linkVlans(ctx.design, e.link);

    out.push(L(header, `Trunk toward ${peer.name}`), L(` description Trunk to ${peer.name}`, 'Label the port for troubleshooting'));
    if (needsEncap(dev)) {
      out.push(L(' switchport trunk encapsulation dot1q', `${dev.model} supports ISL too, so dot1q must be chosen explicitly`));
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
  const loSubnet = loopbackFor(ctx, dev);
  lines.push(...loopbackLines(loSubnet));
  if (ctx.roas) lines.push(...aclSection(ctx));
  lines.push(...natAcl(ctx));
  if (ctx.roas) lines.push(...dhcpSection(ctx));

  const wan = longPort(WAN_PORT);
  lines.push(
    L(`interface ${wan}`, 'WAN interface toward the ISP (WAN only: nothing else uses this port)'),
    L(' description WAN uplink to the ISP', 'Label the port for troubleshooting'),

    L(` ip address ${WAN_IP} ${WAN_MASK}`, 'Placeholder address (TEST-NET-3): replace with the ISP-provided one'),
    L(' ip nat outside', 'Mark this side as the outside of NAT'),
    L(' no shutdown', 'Bring the WAN port up'),
  );

  const routed = routedIfs(ctx, dev).filter((r) => r.port !== wan);
  if (!ctx.roas && routed.length === 0) {
    routed.push({ port: longPort('Gi0/1'), peerId: ctx.fw ? ctx.fw.id : 'CORE', subnet: ctx.p2p[0] });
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
      lines.push(L(` ip address ${sideIp(r.subnet, dev.id, r.peerId)} ${r.subnet.mask}`, `Point-to-point /30 toward ${r.peerId}`));
    }
    lines.push(
      L(' ip nat inside', 'Mark this side as the inside of NAT'),
      L(' no shutdown', 'Bring the routed port up'),
    );
  }

  lines.push(
    L(`ip nat inside source list NAT_INSIDE interface ${wan} overload`, 'PAT: all inside hosts share the WAN address'),
    L(`ip route 0.0.0.0 0.0.0.0 ${WAN_GATEWAY}`, 'Default route out of the WAN to the ISP (placeholder gateway)'),
  );

  if (ctx.fw) {
    const hop = routed[0];
    const hopIp = hop?.subnet ? peerIp(hop.subnet, dev.id, hop.peerId) : undefined;
    if (hopIp) {
      lanSubnets(ctx, true).forEach((s, i) => {
        lines.push(
          L(
            `ip route ${s.network} ${s.mask} ${hopIp}`,
            i === 0 ? STATIC_WHY : `Reach ${s.network}/${s.prefix} through the firewall`,
          ),
        );

      });
    }
  } else if (!ctx.roas) {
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
    if (ctx.fw) {
      const hop = routed[0];
      const hopIp = hop?.subnet ? peerIp(hop.subnet, dev.id, hop.peerId) : undefined;
      if (hopIp) {
        lines.push(
          L(
            `ip route 0.0.0.0 0.0.0.0 ${hopIp}`,
            'Default route: everything outside the LAN goes to the firewall inside interface (static routing is used in firewall designs)',
          ),
        );
      }
    } else {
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
    }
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

/** ASA 5506-X style (Cisco ASA syntax): outside faces R1, inside faces CORE, static routes both ways. */
function firewallConfig(ctx: Ctx, dev: Device): ConfigLine[] {

  const lines: ConfigLine[] = [
    L(`hostname ${dev.name}`, 'Name the device so prompts and logs are readable'),
    L(`domain-name ${DOMAIN}`, 'A domain name is required before RSA keys for SSH can be generated'),
    L('enable password CHANGE_ME', 'Privileged-mode password (placeholder: replace it)'),
    L('username admin password CHANGE_ME privilege 15', 'Local admin account for SSH logins (placeholder password)'),
    L('aaa authentication ssh console LOCAL', 'Authenticate SSH logins against the local account'),
    L('crypto key generate rsa modulus 2048', 'Create the 2048-bit RSA key pair that SSH needs'),
    L('ssh version 2', 'Allow SSH version 2 only'),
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
    const outside = e.peer?.kind === 'router';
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
      L(` nameif ${i.name}`, 'Security zone name used in policies, ACLs and routes'),
      L(
        ` security-level ${i.level}`,
        i.level === 0 ? 'Least trusted zone: nothing may enter unless it answers inside traffic' : 'Trusted zone: may initiate traffic toward lower levels',
      ),
    );
    if (i.subnet) {
      lines.push(L(` ip address ${sideIp(i.subnet, dev.id, i.peerId)} ${i.subnet.mask}`, 'Point-to-point /30 address from the design'));
    }
    lines.push(L(' no shutdown', 'Bring the interface up'));
  }

  const insideIf = ifs.find((i) => i.name === 'inside');
  const outsideIf = ifs.find((i) => i.name === 'outside');

  if (insideIf) {
    const sources: Array<{ net: string; mask: string }> = [];
    const itId = ctx.vlanIds.find((id) => vlanName(ctx, id).trim().toUpperCase() === 'IT');
    const it = itId === undefined ? undefined : ctx.vlanSubnets.get(itId);
    if (it) sources.push({ net: it.network, mask: it.mask });
    if (ctx.mgmt) sources.push({ net: ctx.mgmt.network, mask: ctx.mgmt.mask });
    if (sources.length === 0 && ctx.base) sources.push({ net: ctx.base.network, mask: ctx.base.mask });
    for (const s of sources) {
      lines.push(L(`ssh ${s.net} ${s.mask} inside`, 'Allow SSH management only from IT / management addresses on the inside'));
    }

    lines.push(L('ssh timeout 10', 'Log out idle SSH sessions after 10 minutes'));
  }

  lines.push(
    L('access-list OUTSIDE_IN extended deny ip any any', 'Nothing unsolicited may enter from the internet side (replies to inside-initiated sessions are allowed by the stateful engine)'),
    L('access-group OUTSIDE_IN in interface outside', 'Apply the inbound policy to the outside interface'),
  );
  if (insideIf) {
    if (ctx.base) {
      lines.push(L(`access-list INSIDE_OUT extended permit ip ${ctx.base.network} ${ctx.base.mask} any`, 'Only addresses from the design block may leave through the firewall (anti-spoofing)'));
    } else {
      for (const id of ctx.vlanIds) {
        const s = ctx.vlanSubnets.get(id);
        if (s) lines.push(L(`access-list INSIDE_OUT extended permit ip ${s.network} ${s.mask} any`, `Let VLAN ${id} leave through the firewall`));
      }
    }
    lines.push(
      L('access-list INSIDE_OUT extended deny ip any any', 'Anything else is dropped'),
      L('access-group INSIDE_OUT in interface inside', 'Apply the outbound policy to the inside interface'),
    );
  }

  lines.push(
    L('policy-map global_policy', 'Default inspection policy'),
    L(' class inspection_default', 'Match the default inspection traffic class'),
    L('  inspect icmp', 'Track ping so echo-replies from the internet are allowed back in'),
    L('service-policy global_policy global', 'Activate the inspection policy on all interfaces (already the default; written out explicitly)'),
  );

  const outHop = outsideIf?.subnet ? peerIp(outsideIf.subnet, dev.id, outsideIf.peerId) : undefined;
  if (outHop) {
    lines.push(L(`route outside 0.0.0.0 0.0.0.0 ${outHop}`, 'Default route out through R1, which does the NAT. ' + STATIC_WHY));

  }
  const inHop = insideIf?.subnet ? peerIp(insideIf.subnet, dev.id, insideIf.peerId) : undefined;
  if (inHop) {
    for (const s of lanSubnets(ctx, false)) {
      lines.push(L(`route inside ${s.network} ${s.mask} ${inHop}`, `Reach ${s.network}/${s.prefix} through CORE`));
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
