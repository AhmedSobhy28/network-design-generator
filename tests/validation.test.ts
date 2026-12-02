import { describe, expect, it } from 'vitest';
import { generateDesign } from '../src/engine/design';
import { buildCablingTable } from '../src/generators/cabling';
import { IMPLICIT_DENY_REASON, buildMatrix, groupLabel } from '../src/generators/connectivity';
import { generateConfigs, portCount, portHeader } from '../src/generators/ios';
import type { ConfigLine, Device, DeviceConfig, Requirements, Subnet } from '../src/types/network';

interface Scenario {
  name: string;
  req: Requirements;
  mode: 'roas' | 'l3core';
  firewall: boolean;
}

const SCENARIOS: Scenario[] = [
  {
    name: 'small office (roas)',
    mode: 'roas',
    firewall: false,
    req: {
      purpose: 'office',
      departments: [
        { name: 'IT', pcs: 6, printers: 1 },
        { name: 'Sales', pcs: 10, printers: 0 },
        { name: 'HR', pcs: 5, printers: 0 },
      ],
      servers: 1,
      guestWifi: true,
      redundancy: false,
      baseBlock: '10.0.0.0/16',
    },
  },

  {
    name: 'clinic with inline firewall',
    mode: 'l3core',
    firewall: true,
    req: {
      purpose: 'clinic',
      departments: [
        { name: 'Reception', pcs: 4, printers: 1 },
        { name: 'Doctors', pcs: 10, printers: 1 },
        { name: 'IT', pcs: 3, printers: 0 },
      ],
      servers: 2,
      guestWifi: true,
      redundancy: false,
      baseBlock: '10.10.0.0/16',
    },
  },
  {
    name: 'school with 8 departments and redundancy',
    mode: 'l3core',
    firewall: true,
    req: {
      purpose: 'school',
      departments: [
        { name: 'IT', pcs: 5, printers: 1 },
        { name: 'Admin', pcs: 6, printers: 1 },
        { name: 'Teachers', pcs: 30, printers: 2 },
        { name: 'Library', pcs: 8, printers: 1 },
        { name: 'Lab1', pcs: 30, printers: 1 },
        { name: 'Lab2', pcs: 30, printers: 1 },
        { name: 'Lab3', pcs: 30, printers: 1 },
        { name: 'Staff', pcs: 12, printers: 1 },

      ],
      servers: 3,
      guestWifi: true,
      redundancy: true,
      baseBlock: '172.16.0.0/16',
    },
  },
  {
    name: 'office with redundancy (l3core, no firewall)',
    mode: 'l3core',
    firewall: false,
    req: {
      purpose: 'office',
      departments: [
        { name: 'IT', pcs: 10, printers: 1 },
        { name: 'Sales', pcs: 30, printers: 1 },
        { name: 'HR', pcs: 10, printers: 0 },
        { name: 'Ops', pcs: 12, printers: 0 },
      ],
      servers: 2,
      guestWifi: true,
      redundancy: true,
      baseBlock: '10.20.0.0/16',
    },
  },
];

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => acc * 256 + Number(o), 0);
}

const trimmed = (c: DeviceConfig): string[] => c.lines.map((l) => l.cmd.trim());

const isEndKind = (d: Device): boolean => d.kind === 'pc' || d.kind === 'printer' || d.kind === 'server';

function aclBlock(configs: DeviceConfig[], name: string): ConfigLine[] {
  const header = `ip access-list extended ${name}`;
  const owners = configs.filter((c) => c.lines.some((l) => l.cmd === header));
  expect(owners).toHaveLength(1);
  const lines = owners[0]?.lines ?? [];
  const start = lines.findIndex((l) => l.cmd === header);
  const out: ConfigLine[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (!l || !l.cmd.startsWith(' ')) break;
    out.push(l);
  }
  return out;
}

function parseSpec(t: string[], i: number): { match: (ip: number) => boolean; next: number } {
  if (t[i] === 'any') return { match: () => true, next: i + 1 };
  const net = toInt(t[i] ?? '0.0.0.0');
  const wc = toInt(t[i + 1] ?? '0.0.0.0');
  return { match: (ip) => ((ip | wc) >>> 0) === ((net | wc) >>> 0), next: i + 2 };
}

/** First-match evaluation of the "ip" lines of an extended ACL (new flows). */
function evalIp(lines: ConfigLine[], src: string, dst: string): ConfigLine | undefined {
  for (const l of lines) {
    const t = l.cmd.trim().split(/\s+/);
    if (t[1] !== 'ip') continue;
    const s = parseSpec(t, 2);
    const d = parseSpec(t, s.next);
    if (s.match(toInt(src)) && d.match(toInt(dst))) return l;

  }
  return undefined;
}

for (const sc of SCENARIOS) {
  describe(`validation: ${sc.name}`, () => {
    const design = generateDesign(sc.req);
    const configs = generateConfigs(design);
    const matrix = buildMatrix(design);
    const cabling = buildCablingTable(design);
    const cfg = (id: string): DeviceConfig => {
      const c = configs.find((x) => x.deviceId === id);
      if (!c) throw new Error(`missing config for ${id}`);
      return c;
    };
    const vlanSubnets: Subnet[] = design.subnets.filter((s) => s.kind === 'vlan' && s.vlanId !== null);
    const nameOf = (id: number): string =>
      design.vlans.find((v) => v.id === id)?.name ?? vlanSubnets.find((s) => s.vlanId === id)?.name ?? `VLAN${id}`;

    it('is a valid design with the expected mode and firewall', () => {
      expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
      expect(design.mode).toBe(sc.mode);
      expect(design.devices.some((d) => d.kind === 'firewall')).toBe(sc.firewall);
    });

    it('generates exactly one config per network device', () => {
      const expected = design.devices.filter((d) => !isEndKind(d)).map((d) => d.id).sort();
      expect(configs.map((c) => c.deviceId).sort()).toEqual(expected);
    });

    it('gives every line a command and a reason', () => {
      for (const c of configs) {

        for (const l of c.lines) {
          expect(l.cmd.length).toBeGreaterThan(0);
          expect((l.why ?? '').length).toBeGreaterThan(0);
        }
      }
    });

    it('never writes a port range outside "interface range"', () => {
      for (const c of configs) {
        for (const l of c.lines) {
          expect(l.cmd).not.toMatch(/[A-Za-z]+\d+(?:\/\d+)*\/\d+-\d+/);
          if (l.cmd.startsWith('interface ')) expect(l.cmd).not.toMatch(/\d-\d+$/);
        }
      }
    });

    it('has no duplicate interface blocks, DHCP pools or ACL names', () => {
      for (const c of configs) {
        const all = c.lines.map((l) => l.cmd);
        const headers = all.filter((x) => x.startsWith('interface '));
        expect(new Set(headers).size).toBe(headers.length);
        const pools = all.filter((x) => x.startsWith('ip dhcp pool '));
        expect(new Set(pools).size).toBe(pools.length);
        const acls = all.filter((x) => /^ip access-list (extended|standard) /.test(x));
        expect(new Set(acls).size).toBe(acls.length);
        const names = acls.map((x) => x.split(' ')[3]);
        expect(new Set(names).size).toBe(names.length);
        const asaNames = new Set(all.filter((x) => x.startsWith('access-list ')).map((x) => x.split(' ')[1]));
        for (const n of asaNames) expect(all.some((x) => x.startsWith(`access-group ${n} `))).toBe(true);
      }
    });


    it('declares every linked interface in the config of both devices', () => {
      for (const link of design.links) {
        for (const end of [link.from, link.to]) {
          const c = configs.find((x) => x.deviceId === end.device);
          if (!c) continue; // end devices have no config
          expect(trimmed(c)).toContain(portHeader(end.port));
        }
      }
    });

    it('generates IOS ACLs that agree with the connectivity matrix for every pair', () => {
      const targets = [
        ...vlanSubnets.map((s) => ({ label: groupLabel(s.vlanId as number, nameOf(s.vlanId as number)), ip: s.lastHost, id: s.vlanId as number })),
        { label: 'Internet', ip: '8.8.8.8', id: -1 },
      ];
      for (const s of vlanSubnets) {
        const sid = s.vlanId as number;
        const lines = aclBlock(configs, `ACL_VLAN${sid}_IN`);
        for (const t of targets) {
          if (t.id === sid) continue;
          const r = matrix.find((x) => x.from === groupLabel(sid, nameOf(sid)) && x.to === t.label);
          expect(r, `${sid} -> ${t.label}`).toBeDefined();
          const hit = evalIp(lines, s.lastHost, t.ip);
          expect(hit, `${sid} -> ${t.label}`).toBeDefined();
          const permit = hit?.cmd.trim().startsWith('permit') ?? false;
          expect(permit, `${sid} -> ${t.label}`).toBe(r?.allowed);
          if (hit?.cmd.trim() === 'deny ip any any') {
            expect(r?.reason.startsWith(IMPLICIT_DENY_REASON)).toBe(true);
          } else {
            expect(r?.reason.startsWith(hit?.why ?? '#')).toBe(true);
          }
        }

      }
    });

    it('uses real addresses in every ping command', () => {
      const byLabel = new Map<string, Subnet>();
      for (const s of vlanSubnets) byLabel.set(groupLabel(s.vlanId as number, nameOf(s.vlanId as number)), s);
      const srv1 = design.devices.find((d) => d.id === 'SRV1' && d.ip);
      for (const r of matrix) {
        const dst = /> ping (\S+)$/.exec(r.pingCommand)?.[1];
        expect(dst, r.pingCommand).toBeDefined();
        const dstSubnet = byLabel.get(r.to);
        if (r.to === 'Internet') {
          expect(dst).toBe('8.8.8.8');
        } else if (dstSubnet && dst) {
          const n = toInt(dst);
          expect(n).toBeGreaterThanOrEqual(toInt(dstSubnet.firstHost));
          expect(n).toBeLessThanOrEqual(toInt(dstSubnet.lastHost));
          expect(dst).not.toBe(dstSubnet.gateway);
          if (srv1 && dstSubnet.vlanId === 100 && r.from !== r.to) expect(dst).toBe(srv1.ip);
        }
        const srcSubnet = byLabel.get(r.from);
        const src = /(\d+\.\d+\.\d+\.\d+)>/.exec(r.pingCommand)?.[1];
        if (srcSubnet && src) {
          expect(toInt(src)).toBeGreaterThanOrEqual(toInt(srcSubnet.firstHost));
          expect(toInt(src)).toBeLessThanOrEqual(toInt(srcSubnet.lastHost));
          expect(src).not.toBe(srcSubnet.gateway);
        }
      }
    });

    it('uses one routing approach per design: static with a firewall, OSPF without, none in roas', () => {
      const ospf = configs.filter((c) => trimmed(c).includes('router ospf 1')).map((c) => c.deviceId);

      if (sc.firewall) {
        expect(ospf).toEqual([]);
        const r1 = trimmed(cfg('R1'));
        expect(r1.some((l) => /^ip route (?!0\.0\.0\.0)/.test(l))).toBe(true);
        expect(r1).toContain('ip route 0.0.0.0 0.0.0.0 203.0.113.1');
        expect(trimmed(cfg('CORE')).some((l) => l.startsWith('ip route 0.0.0.0 0.0.0.0 '))).toBe(true);
        const fw = trimmed(cfg('FW1'));
        expect(fw).toContain('nameif outside');
        expect(fw).toContain('nameif inside');
        expect(fw.some((l) => l.startsWith('route outside 0.0.0.0 0.0.0.0 '))).toBe(true);
        expect(fw.some((l) => l.startsWith('route inside '))).toBe(true);
      } else if (sc.mode === 'l3core') {
        expect(ospf.sort()).toEqual(['CORE', 'R1']);
      } else {
        expect(ospf).toEqual([]);
      }
    });

    it('configures management on every switch with a gateway and the design address', () => {
      const mgmt = design.subnets.find((s) => s.kind === 'vlan' && s.vlanId === 99);
      if (!mgmt) return;
      for (const d of design.devices) {
        if (d.kind !== 'switch' && d.kind !== 'l3switch') continue;
        const all = trimmed(cfg(d.id));
        expect(all).toContain('interface Vlan99');
        if (d.kind === 'switch' || design.mode === 'roas') {
          expect(all.some((l) => l.startsWith('ip default-gateway '))).toBe(true);
        }
        if (d.ip && d.kind === 'switch') {
          const n = toInt(d.ip);
          if (n >= toInt(mgmt.firstHost) && n <= toInt(mgmt.lastHost)) {
            expect(all).toContain(`ip address ${d.ip} ${mgmt.mask}`);

          }
        }
      }
    });

    it('builds a cabling table with one row per link, kept ranges and cable counts', () => {
      expect(cabling).toHaveLength(design.links.length);
      const byId = new Map(design.devices.map((d) => [d.id, d] as const));
      const isSwitch = (d: Device | undefined): boolean => d?.kind === 'switch' || d?.kind === 'l3switch';
      design.links.forEach((link, i) => {
        const r = cabling[i];
        expect(r?.fromPort).toBe(link.from.port);
        expect(r?.toPort).toBe(link.to.port);
        expect(r?.cables).toBe(Math.max(portCount(link.from.port), portCount(link.to.port)));
        const same = isSwitch(byId.get(link.from.device)) === isSwitch(byId.get(link.to.device));
        expect(r?.cable).toBe(same ? 'Copper cross-over' : 'Copper straight-through');
        if (link.kind === 'routed') expect(r?.vlans).toBe('routed');
        if (/\d-\d+$/.test(link.from.port)) expect((r?.cables ?? 0) > 1).toBe(true);
      });
    });
  });
        }
