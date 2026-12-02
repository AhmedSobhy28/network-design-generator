import type { AclRule, NetworkDesign, Subnet } from '../types/network';
import { intToIp, ipToInt } from '../utils/ipv4';

export interface ConnectivityRow {
  from: string;
  to: string;
  /** Whether a NEW flow from `from` to `to` is allowed (ACLs are stateless: see replyAllowed). */
  allowed: boolean;
  reason: string;
  pingCommand: string;
}

export type Endpoint = number | 'internet';

export interface AclDecision {
  allowed: boolean;
  /** Index of the matching rule, -1 when the implicit deny applied */
  ruleIndex: number;
  rule: AclRule | null;
}

export const MGMT_VLAN = 99;
export const SERVERS_VLAN = 100;
export const INTERNET_HOST = '8.8.8.8';
export const IMPLICIT_DENY_REASON =
  'No ACL rule matches, so the implicit deny at the end of the ACL drops the traffic.';

export function groupLabel(id: number, name: string): string {
  return `${name} (VLAN ${id})`;
}

/** First match wins, top-down. No match means the implicit deny at the end of the ACL. */

export function evaluateAcl(acls: AclRule[], src: number, dst: Endpoint): AclDecision {
  for (let i = 0; i < acls.length; i += 1) {
    const r = acls[i];
    if (!r) continue;
    const srcMatch = r.srcVlan === 'any' || r.srcVlan === src;
    const dstMatch = r.dstVlan === 'any' || (dst !== 'internet' && r.dstVlan === dst);
    if (srcMatch && dstMatch) {
      return { allowed: r.action === 'permit', ruleIndex: i, rule: r };
    }
  }
  return { allowed: false, ruleIndex: -1, rule: null };
}

/**
 * ACLs are stateless and applied inbound on each VLAN gateway, so a reply
 * leaving VLAN `src` is itself filtered. Replies (ICMP echo-reply and
 * established TCP) from `src` to `dst` are allowed back ONLY when the design
 * says nothing about src -> dst (no rule matched) AND `dst` may start sessions
 * towards `src`. An explicit deny is never overridden.
 */
export function replyAllowed(acls: AclRule[], src: number, dst: number): boolean {
  if (evaluateAcl(acls, src, dst).ruleIndex !== -1) return false;
  return evaluateAcl(acls, dst, src).allowed;
}

export function ruleSummary(r: AclRule): string {
  const s = r.srcVlan === 'any' ? 'any VLAN' : `VLAN ${r.srcVlan}`;
  const d = r.dstVlan === 'any' ? 'any destination' : `VLAN ${r.dstVlan}`;
  return `${r.action} ${s} to ${d}`;
}

/** Shared by the matrix and by the IOS ACL generator, so both explain a rule with the same text. */

export function ruleReason(r: AclRule, index: number): string {
  const verb = r.action === 'permit' ? 'Permitted' : 'Denied';
  const note = (r.note ?? '').trim().replace(/[.\s]+$/, '');
  return `${verb} by ACL rule #${index + 1} (${ruleSummary(r)})${note ? `: ${note}` : ''}.`;
}

/** Servers (static) and MGMT (static) get no DHCP pool; everything else does. */
export function isDhcpVlan(id: number, name: string): boolean {
  if (id === MGMT_VLAN || id === SERVERS_VLAN) return false;
  const n = name.trim().toUpperCase();
  return n !== 'MGMT' && n !== 'SERVERS';
}

/** Addresses excluded from a DHCP pool, counted from the first usable host (the gateway included). */
export function excludedCount(s: Subnet): number {
  const u = s.usableHosts;
  return Math.max(1, Math.min(1 + Math.min(9, Math.floor((u - 2) / 4)), u - 1));
}

function hasIp(ip: string | undefined): ip is string {
  return !!ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip);
}

function realServerIps(design: NetworkDesign, id: number, s: Subnet): string[] {
  const lo = ipToInt(s.firstHost);
  const hi = ipToInt(s.lastHost);
  return design.devices
    .filter((d) => d.kind === 'server' && d.vlanId === id && hasIp(d.ip))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
    .map((d) => d.ip as string)
    .filter((ip) => {
      const n = ipToInt(ip);

      return n >= lo && n <= hi;
    });
}

/**
 * A host that really exists in the subnet. Servers use the address the design
 * gave them. DHCP VLANs use the first address a client really leases (the
 * pool starts after the excluded range). Static VLANs use first usable + 1.
 */
export function representativeHost(
  design: NetworkDesign,
  id: number,
  name: string,
  s: Subnet,
  nth: number,
): string {
  const real = realServerIps(design, id, s)[nth];
  if (real) return real;
  const first = ipToInt(s.firstHost);
  const start = isDhcpVlan(id, name) ? first + excludedCount(s) : first + 1;
  return intToIp(Math.min(start + nth, ipToInt(s.lastHost)));
}

function hostLabel(id: number): string {
  if (id === SERVERS_VLAN) return 'SRV';
  if (id === MGMT_VLAN) return 'SW';
  return 'PC';
}

interface Group {
  key: Endpoint;
  label: string;

  name: string;
  subnet: Subnet | undefined;
}

export function buildMatrix(design: NetworkDesign): ConnectivityRow[] {
  const subnets = new Map<number, Subnet>();
  for (const s of design.subnets) {
    if (s.kind === 'vlan' && s.vlanId !== null) subnets.set(s.vlanId, s);
  }
  const names = new Map<number, string>();
  for (const v of design.vlans) names.set(v.id, v.name);
  for (const [id, s] of subnets) {
    if (!names.has(id)) names.set(id, s.name);
  }
  const ids = Array.from(names.keys())
    .filter((id) => subnets.has(id))
    .sort((a, b) => a - b);

  const groups: Group[] = ids.map((id) => {
    const name = names.get(id) ?? `VLAN${id}`;
    return { key: id, label: groupLabel(id, name), name, subnet: subnets.get(id) };
  });
  groups.push({ key: 'internet', label: 'Internet', name: 'Internet', subnet: undefined });

  const firewall = design.devices.find((d) => d.kind === 'firewall');
  const via = design.mode === 'roas' && !firewall ? 'R1 sub-interfaces' : 'CORE SVIs';
  const internetPath = firewall
    ? `Routed by ${via}, inspected by ${firewall.name} and NATed at R1.`
    : `Routed by ${via} and NATed at R1.`;
  const rows: ConnectivityRow[] = [];

  const host = (g: Group, nth: number): string => {

    if (typeof g.key !== 'number' || !g.subnet) return INTERNET_HOST;
    return representativeHost(design, g.key, g.name, g.subnet, nth);
  };

  for (const src of groups) {
    for (const dst of groups) {
      if (src.key === 'internet' && dst.key === 'internet') continue;

      // Internet as the source: nothing is exposed inbound.
      if (src.key === 'internet') {
        rows.push({
          from: src.label,
          to: dst.label,
          allowed: false,
          reason: 'Unsolicited inbound traffic from the internet is dropped: NAT overload has no inbound mapping.',
          pingCommand: `Internet host> ping ${host(dst, 0)}`,
        });
        continue;
      }

      if (!src.subnet || typeof src.key !== 'number') continue;
      const label = hostLabel(src.key);
      const srcIp = host(src, 0);

      // Same VLAN: layer-2 switching, no ACL involved.
      if (src.key === dst.key) {
        rows.push({
          from: src.label,
          to: dst.label,
          allowed: true,
          reason: 'Same VLAN: forwarded by the switch at layer 2, ACLs are not involved.',
          pingCommand: `${label} ${srcIp}> ping ${host(src, 1)}`,

        });
        continue;
      }

      const decision = evaluateAcl(design.acls, src.key, dst.key);
      let reason: string;
      if (decision.rule) {
        const base = ruleReason(decision.rule, decision.ruleIndex);
        reason = decision.allowed
          ? `${base} ${dst.key === 'internet' ? internetPath : `Routed by ${via}.`}`
          : base;
      } else {
        reason = IMPLICIT_DENY_REASON;
        if (typeof dst.key === 'number' && replyAllowed(design.acls, src.key, dst.key)) {
          reason += ` Replies to sessions started by ${dst.label} are still allowed back (ICMP echo-reply and established TCP), because ACLs are stateless.`;
        }
      }
      rows.push({
        from: src.label,
        to: dst.label,
        allowed: decision.allowed,
        reason,
        pingCommand: `${label} ${srcIp}> ping ${host(dst, 0)}`,
      });
    }
  }
  return rows;
}
