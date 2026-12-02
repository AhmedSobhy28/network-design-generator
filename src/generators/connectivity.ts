import type { AclRule, NetworkDesign, Subnet } from '../types/network';
import { intToIp, ipToInt } from '../utils/ipv4';

export interface ConnectivityRow {
  from: string;
  to: string;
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

const INTERNET_HOST = '8.8.8.8';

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

interface Group {
  key: Endpoint;
  label: string;
  subnet: Subnet | undefined;
}

function repHost(s: Subnet, nth: number): string {
  const n = Math.min(ipToInt(s.firstHost) + nth, ipToInt(s.lastHost));
  return intToIp(n);
}

function describe(r: AclRule): string {
  const s = r.srcVlan === 'any' ? 'any VLAN' : `VLAN ${r.srcVlan}`;
  const d = r.dstVlan === 'any' ? 'any destination' : `VLAN ${r.dstVlan}`;
  return `${r.action} ${s} to ${d}`;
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
  const ids = Array.from(new Set<number>([...names.keys()])).filter((id) => subnets.has(id)).sort((a, b) => a - b);

  const groups: Group[] = ids.map((id) => ({
    key: id,
    label: groupLabel(id, names.get(id) ?? `VLAN${id}`),
    subnet: subnets.get(id),
  }));
  groups.push({ key: 'internet', label: 'Internet', subnet: undefined });

  const via = design.mode === 'roas' ? 'R1 sub-interfaces' : 'CORE SVIs';
  const rows: ConnectivityRow[] = [];

  for (const src of groups) {
    for (const dst of groups) {
      if (src.key === 'internet' && dst.key === 'internet') continue;

      // Internet as the source: nothing is exposed inbound.
      if (src.key === 'internet') {
        const dstIp = dst.subnet ? repHost(dst.subnet, 1) : INTERNET_HOST;
        rows.push({
          from: src.label,
          to: dst.label,
          allowed: false,
          reason: 'Unsolicited inbound traffic from the internet is dropped: NAT overload has no inbound mapping.',
          pingCommand: `Internet host> ping ${dstIp}`,
        });
        continue;
      }


      const srcSubnet = src.subnet;
      if (!srcSubnet || typeof src.key !== 'number') continue;
      const srcIp = repHost(srcSubnet, 1);

      // Same VLAN: layer-2 switching, no ACL involved.
      if (src.key === dst.key) {
        const last = ipToInt(srcSubnet.lastHost);
        const first = ipToInt(srcSubnet.firstHost);
        const dstIp = first + 2 <= last ? intToIp(first + 2) : srcSubnet.firstHost;
        rows.push({
          from: src.label,
          to: dst.label,
          allowed: true,
          reason: 'Same VLAN: forwarded by the switch at layer 2, ACLs are not involved.',
          pingCommand: `PC ${srcIp}> ping ${dstIp}`,
        });
        continue;
      }

      const dstIp = dst.subnet ? repHost(dst.subnet, 1) : INTERNET_HOST;
      const decision = evaluateAcl(design.acls, src.key, dst.key);
      let reason: string;
      if (decision.rule) {
        const n = decision.ruleIndex + 1;
        const note = decision.rule.note ? `: ${decision.rule.note}` : '';
        if (decision.allowed) {
          reason =
            dst.key === 'internet'
              ? `Permitted by ACL rule #${n} (${describe(decision.rule)})${note}. Routed by ${via} and NATed at R1.`
              : `Permitted by ACL rule #${n} (${describe(decision.rule)})${note}. Routed by ${via}.`;
        } else {
          reason = `Denied by ACL rule #${n} (${describe(decision.rule)})${note}.`;

        }
      } else {
        reason = 'No ACL rule matches, so the implicit deny at the end of the ACL drops the traffic.';
      }
      rows.push({
        from: src.label,
        to: dst.label,
        allowed: decision.allowed,
        reason,
        pingCommand: `PC ${srcIp}> ping ${dstIp}`,
      });
    }
  }
  return rows;
}
