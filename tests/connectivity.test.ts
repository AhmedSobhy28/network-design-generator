import { describe, expect, it } from 'vitest';
import {
  IMPLICIT_DENY_REASON,
  buildMatrix,
  evaluateAcl,
  groupLabel,
  replyAllowed,
  ruleReason,
} from '../src/generators/connectivity';
import type { ConnectivityRow } from '../src/generators/connectivity';
import type { AclRule, Device, NetworkDesign, Subnet } from '../src/types/network';

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => acc * 256 + Number(o), 0);
}

function toIp(n: number): string {
  return [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
}

function mk(vlanId: number, name: string, network: string, prefix: number): Subnet {
  const size = 2 ** (32 - prefix);
  const net = toInt(network);
  return {
    vlanId,
    name,
    network,
    prefix,
    mask: toIp(2 ** 32 - size),
    wildcard: toIp(size - 1),
    gateway: toIp(net + 1),
    firstHost: toIp(net + 1),

    lastHost: toIp(net + size - 2),
    broadcast: toIp(net + size - 1),
    usableHosts: size - 2,
    kind: 'vlan',
  };
}

const rule = (action: 'permit' | 'deny', srcVlan: number | 'any', dstVlan: number | 'any', note = ''): AclRule => ({
  action,
  srcVlan,
  dstVlan,
  note,
});

const BASE_ACLS: AclRule[] = [
  rule('permit', 10, 'any', 'IT can reach everything'),
  rule('deny', 'any', 99, 'Management is reachable only from IT'),
  rule('permit', 100, 10, 'Servers reply to IT'),
  rule('permit', 100, 20, 'Servers reply to Sales'),
  rule('permit', 100, 30, 'Servers reply to HR'),
  rule('permit', 20, 100, 'Sales can reach servers'),
  rule('deny', 20, 30, 'Sales cannot reach HR'),
  rule('permit', 20, 'any', 'Sales can reach the internet'),
  rule('permit', 30, 100, 'HR can reach servers'),
  rule('deny', 30, 20, 'HR cannot reach Sales'),
  rule('permit', 30, 'any', 'HR can reach the internet'),
  rule('deny', 200, 10),
  rule('deny', 200, 20),
  rule('deny', 200, 30),
  rule('deny', 200, 100, 'Guests cannot reach servers'),
  rule('permit', 200, 'any', 'Guests reach only the internet'),
];


function makeDesign(
  acls: AclRule[] = BASE_ACLS,
  mode: 'roas' | 'l3core' = 'roas',
  devices: Device[] = [],
): NetworkDesign {
  return {
    requirements: {
      purpose: 'office',
      departments: [],
      servers: 1,
      guestWifi: true,
      redundancy: false,
      baseBlock: '10.0.0.0/16',
    },
    mode,
    vlans: [
      { id: 10, name: 'IT', devices: 14, requiredHosts: 20 },
      { id: 20, name: 'Sales', devices: 20, requiredHosts: 27 },
      { id: 30, name: 'HR', devices: 8, requiredHosts: 12 },
      { id: 99, name: 'MGMT', devices: 3, requiredHosts: 5 },
      { id: 100, name: 'SERVERS', devices: 1, requiredHosts: 3 },
      { id: 200, name: 'GUEST', devices: 10, requiredHosts: 14 },
    ],
    subnets: [
      mk(10, 'IT', '10.0.0.0', 27),
      mk(20, 'Sales', '10.0.0.32', 27),
      mk(30, 'HR', '10.0.0.64', 28),
      mk(100, 'SERVERS', '10.0.0.96', 29),
      mk(99, 'MGMT', '10.0.0.104', 29),
      mk(200, 'GUEST', '10.0.0.112', 28),
    ],

    devices,
    links: [],
    acls,
    hardware: [],
    messages: [],
  };
}

const IT = groupLabel(10, 'IT');
const SALES = groupLabel(20, 'Sales');
const HR = groupLabel(30, 'HR');
const MGMT = groupLabel(99, 'MGMT');
const SERVERS = groupLabel(100, 'SERVERS');
const GUEST = groupLabel(200, 'GUEST');
const NET = 'Internet';

function row(rows: ConnectivityRow[], from: string, to: string): ConnectivityRow {
  const r = rows.find((x) => x.from === from && x.to === to);
  if (!r) throw new Error(`no row ${from} -> ${to}`);
  return r;
}

describe('evaluateAcl', () => {
  it('first match wins', () => {
    const a = evaluateAcl([rule('permit', 20, 30), rule('deny', 20, 30)], 20, 30);
    expect(a.allowed).toBe(true);
    expect(a.ruleIndex).toBe(0);
    const b = evaluateAcl([rule('deny', 20, 30), rule('permit', 20, 30)], 20, 30);
    expect(b.allowed).toBe(false);
    expect(b.ruleIndex).toBe(0);
  });


  it('applies the implicit deny when nothing matches', () => {
    const d = evaluateAcl([rule('permit', 10, 20)], 20, 10);
    expect(d.allowed).toBe(false);
    expect(d.ruleIndex).toBe(-1);
    expect(d.rule).toBeNull();
  });

  it('matches "any" on both sides, and the internet only through dst "any"', () => {
    expect(evaluateAcl([rule('permit', 'any', 'any')], 5, 'internet').allowed).toBe(true);
    expect(evaluateAcl([rule('permit', 20, 100)], 20, 'internet').allowed).toBe(false);
    expect(evaluateAcl([rule('deny', 'any', 99), rule('permit', 20, 'any')], 20, 99).allowed).toBe(false);
  });
});

describe('replyAllowed (stateless return traffic)', () => {
  it('allows replies only when the design is silent and the other side may start sessions', () => {
    expect(replyAllowed(BASE_ACLS, 99, 10)).toBe(true);
  });

  it('never overrides an explicit deny or an explicit permit', () => {
    expect(replyAllowed(BASE_ACLS, 200, 10)).toBe(false);
    expect(replyAllowed(BASE_ACLS, 20, 99)).toBe(false);
    expect(replyAllowed(BASE_ACLS, 10, 20)).toBe(false);
  });

  it('is false when the other side may not start sessions either', () => {
    expect(replyAllowed(BASE_ACLS, 99, 200)).toBe(false);
    expect(replyAllowed([], 20, 30)).toBe(false);
  });
});

describe('ruleReason', () => {

  it('numbers the rule from 1 and ends with exactly one period', () => {
    expect(ruleReason(rule('deny', 20, 30, 'Sales cannot reach HR'), 6)).toBe(
      'Denied by ACL rule #7 (deny VLAN 20 to VLAN 30): Sales cannot reach HR.',
    );
    expect(ruleReason(rule('permit', 'any', 'any', 'All good.'), 0)).toBe(
      'Permitted by ACL rule #1 (permit any VLAN to any destination): All good.',
    );
    expect(ruleReason(rule('permit', 10, 20), 2)).toBe('Permitted by ACL rule #3 (permit VLAN 10 to VLAN 20).');
  });
});

describe('buildMatrix', () => {
  const rows = buildMatrix(makeDesign());

  it('covers every ordered pair of 6 VLAN groups plus the internet (7x7 minus internet->internet)', () => {
    expect(rows).toHaveLength(48);
    const keys = new Set(rows.map((r) => `${r.from}|${r.to}`));
    expect(keys.size).toBe(48);
  });

  it('is deterministic', () => {
    expect(buildMatrix(makeDesign())).toEqual(rows);
  });

  it('always allows traffic inside the same VLAN', () => {
    for (const g of [IT, SALES, HR, MGMT, SERVERS, GUEST]) {
      const r = row(rows, g, g);
      expect(r.allowed).toBe(true);
      expect(r.reason).toMatch(/same vlan/i);
    }
  });


  it('lets IT reach every VLAN and the internet', () => {
    for (const g of [SALES, HR, SERVERS, GUEST, NET]) {
      expect(row(rows, IT, g).allowed).toBe(true);
    }
    expect(row(rows, IT, MGMT).allowed).toBe(true);
  });

  it('isolates departments from each other but lets them reach servers and the internet', () => {
    expect(row(rows, SALES, HR).allowed).toBe(false);
    expect(row(rows, HR, SALES).allowed).toBe(false);
    expect(row(rows, SALES, SERVERS).allowed).toBe(true);
    expect(row(rows, HR, SERVERS).allowed).toBe(true);
    expect(row(rows, SALES, NET).allowed).toBe(true);
  });

  it('puts the deny-management rule before the broad permit (order matters)', () => {
    const r = row(rows, SALES, MGMT);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain('rule #2');
  });

  it('restricts guests to the internet', () => {
    expect(row(rows, GUEST, NET).allowed).toBe(true);
    expect(row(rows, GUEST, SALES).allowed).toBe(false);
    expect(row(rows, GUEST, SERVERS).allowed).toBe(false);
    expect(row(rows, GUEST, MGMT).allowed).toBe(false);
  });

  it('models server replies from the same ACL data and denies the rest by implicit deny', () => {
    expect(row(rows, SERVERS, SALES).allowed).toBe(true);
    const r = row(rows, SERVERS, GUEST);
    expect(r.allowed).toBe(false);

    expect(r.reason).toMatch(/implicit deny/i);
  });

  it('keeps new-flow decisions strict but says when replies are still allowed back', () => {
    const r = row(rows, MGMT, IT);
    expect(r.allowed).toBe(false);
    expect(r.reason.startsWith(IMPLICIT_DENY_REASON)).toBe(true);
    expect(r.reason).toContain(`sessions started by ${IT}`);
    expect(row(rows, MGMT, GUEST).reason).toBe(IMPLICIT_DENY_REASON);
  });

  it('blocks all unsolicited inbound traffic from the internet', () => {
    for (const g of [IT, SALES, HR, MGMT, SERVERS, GUEST]) {
      expect(row(rows, NET, g).allowed).toBe(false);
    }
  });

  it('never produces a double period in a reason', () => {
    const noisy = buildMatrix(makeDesign([rule('permit', 20, 'any', 'Allowed out.')]));
    for (const r of [...rows, ...noisy]) expect(r.reason).not.toContain('..');
  });

  it('pings from the first address a DHCP client really leases to the real destination host', () => {
    // DHCP pools start after the excluded range; static VLANs start at gateway + 1.
    expect(row(rows, SALES, SALES).pingCommand).toBe('PC 10.0.0.41> ping 10.0.0.42');
    expect(row(rows, SALES, SERVERS).pingCommand).toBe('PC 10.0.0.41> ping 10.0.0.98');
    expect(row(rows, GUEST, NET).pingCommand).toBe('PC 10.0.0.117> ping 8.8.8.8');
    expect(row(rows, SERVERS, SALES).pingCommand).toBe('SRV 10.0.0.98> ping 10.0.0.41');
    expect(row(rows, MGMT, IT).pingCommand).toBe('SW 10.0.0.106> ping 10.0.0.9');
    expect(row(rows, NET, SALES).pingCommand).toBe('Internet host> ping 10.0.0.41');
  });


  it('uses the real server address from the design as the ping destination', () => {
    const srv: Device = { id: 'SRV1', name: 'SRV1', kind: 'server', model: 'Server-PT', vlanId: 100, ip: '10.0.0.99' };
    const m = buildMatrix(makeDesign(BASE_ACLS, 'roas', [srv]));
    expect(row(m, SALES, SERVERS).pingCommand).toBe('PC 10.0.0.41> ping 10.0.0.99');
    expect(row(m, SERVERS, SALES).pingCommand).toBe('SRV 10.0.0.99> ping 10.0.0.41');
  });

  it('respects ACL order: permit before deny wins, deny before permit denies', () => {
    const permitFirst = buildMatrix(makeDesign([rule('permit', 20, 'any'), rule('deny', 20, 30)]));
    expect(row(permitFirst, SALES, HR).allowed).toBe(true);
    expect(row(permitFirst, SALES, HR).reason).toContain('rule #1');
    const denyFirst = buildMatrix(makeDesign([rule('deny', 20, 30), rule('permit', 20, 'any')]));
    expect(row(denyFirst, SALES, HR).allowed).toBe(false);
    expect(row(denyFirst, SALES, HR).reason).toContain('rule #1');
    expect(row(denyFirst, SALES, NET).allowed).toBe(true);
  });

  it('denies every inter-VLAN flow with an empty ACL list but keeps same-VLAN traffic', () => {
    const empty = buildMatrix(makeDesign([]));
    for (const r of empty) {
      if (r.from === r.to) {
        expect(r.allowed).toBe(true);
      } else {
        expect(r.allowed).toBe(false);
      }
    }
    expect(row(empty, SALES, NET).reason).toMatch(/implicit deny/i);
  });

  it('names the routing device by mode', () => {
    expect(row(rows, IT, SALES).reason).toContain('R1 sub-interfaces');
    const l3 = buildMatrix(makeDesign(BASE_ACLS, 'l3core'));

    expect(row(l3, IT, SALES).reason).toContain('CORE SVIs');
  });

  it('mentions the firewall on internet flows when one is in the path', () => {
    const fw: Device = { id: 'FW1', name: 'FW1', kind: 'firewall', model: 'ASA 5506-X' };
    const m = buildMatrix(makeDesign(BASE_ACLS, 'l3core', [fw]));
    expect(row(m, SALES, NET).reason).toContain('inspected by FW1');
    expect(row(m, SALES, NET).reason).toContain('CORE SVIs');
    expect(row(m, SALES, SERVERS).reason).not.toContain('FW1');
  });
});
