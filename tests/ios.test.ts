import { describe, expect, it } from 'vitest';
import { ruleReason } from '../src/generators/connectivity';
import { generateConfigs, parsePortRange, portCount, portHeader } from '../src/generators/ios';
import type { AclRule, Device, DeviceConfig, Link, NetworkDesign, Subnet } from '../src/types/network';

type Mode = 'roas' | 'l3core' | 'fw';

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => acc * 256 + Number(o), 0);
}

function toIp(n: number): string {
  return [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
}

function mk(vlanId: number | null, name: string, network: string, prefix: number, kind: Subnet['kind']): Subnet {
  const size = 2 ** (32 - prefix);
  const net = toInt(network);
  const loop = kind === 'loopback';
  return {
    vlanId,
    name,
    network,
    prefix,
    mask: toIp(2 ** 32 - size),
    wildcard: toIp(size - 1),
    gateway: kind === 'vlan' ? toIp(net + 1) : null,
    firstHost: toIp(loop ? net : net + 1),
    lastHost: toIp(loop ? net : net + size - 2),
    broadcast: toIp(net + size - 1),
    usableHosts: loop ? 1 : size - 2,
    kind,

  };
}

const rule = (action: 'permit' | 'deny', srcVlan: number | 'any', dstVlan: number | 'any', note: string): AclRule => ({
  action,
  srcVlan,
  dstVlan,
  note,
});

function makeDesign(mode: Mode): NetworkDesign {
  const roas = mode === 'roas';
  const fw = mode === 'fw';
  const subnets: Subnet[] = [
    mk(10, 'IT', '10.0.0.0', 27, 'vlan'),
    mk(20, 'Sales', '10.0.0.32', 27, 'vlan'),
    mk(30, 'HR', '10.0.0.64', 28, 'vlan'),
    mk(100, 'SERVERS', '10.0.0.96', 29, 'vlan'),
    mk(99, 'MGMT', '10.0.0.104', 29, 'vlan'),
    mk(200, 'GUEST', '10.0.0.112', 28, 'vlan'),
    mk(null, 'Loopback R1', '10.0.1.8', 32, 'loopback'),
  ];
  if (fw) {
    subnets.push(
      mk(null, 'R1-FW1', '10.0.1.0', 30, 'p2p'),
      mk(null, 'FW1-CORE', '10.0.1.4', 30, 'p2p'),
      mk(null, 'Loopback CORE', '10.0.1.9', 32, 'loopback'),
    );
  } else if (!roas) {
    subnets.push(mk(null, 'R1-CORE', '10.0.1.0', 30, 'p2p'), mk(null, 'Loopback CORE', '10.0.1.9', 32, 'loopback'));
  }
  const names: Array<[number, string, number]> = [

    [10, 'IT', 14],
    [20, 'Sales', 5],
    [30, 'HR', 1],
    [99, 'MGMT', 3],
    [100, 'SERVERS', 1],
    [200, 'GUEST', 10],
  ];
  const devices: Device[] = [
    { id: 'R1', name: 'R1', kind: 'router', model: 'ISR 4331' },
    {
      id: 'CORE',
      name: 'CORE',
      kind: roas ? 'switch' : 'l3switch',
      model: roas ? 'Catalyst 2960-24TT' : 'Catalyst 3650-24PS',
      vlans: [10, 20, 30, 99, 100, 200],
    },
    { id: 'SW1', name: 'SW1', kind: 'switch', model: 'Catalyst 2960-24TT', vlans: [10, 20, 30, 99] },
    { id: 'SRV1', name: 'SRV1', kind: 'server', model: 'Server-PT', vlanId: 100, vlans: [100] },
    { id: 'PCS-10', name: 'PCS-10', kind: 'pc', model: 'PC-PT', vlanId: 10, count: 14, vlans: [10] },
    { id: 'PCS-20', name: 'PCS-20', kind: 'pc', model: 'PC-PT', vlanId: 20, count: 5, vlans: [20] },
    { id: 'PCS-30', name: 'PCS-30', kind: 'pc', model: 'PC-PT', vlanId: 30, count: 1, vlans: [30] },
  ];
  if (fw) devices.splice(1, 0, { id: 'FW1', name: 'FW1', kind: 'firewall', model: 'ASA 5506-X' });
  const ln = (id: string, a: string, ap: string, b: string, bp: string, kind: Link['kind'], subnet?: string): Link => ({
    id,
    from: { device: a, port: ap },
    to: { device: b, port: bp },
    kind,
    ...(subnet ? { subnet } : {}),
  });
  const links: Link[] = [];
  if (fw) {

    links.push(
      ln('L1a', 'R1', 'Gi0/1', 'FW1', 'Gi0/0', 'routed', '10.0.1.0/30'),
      ln('L1b', 'FW1', 'Gi0/1', 'CORE', 'Gi1/0/1', 'routed', '10.0.1.4/30'),
    );
  } else if (roas) {
    links.push(ln('L1', 'R1', 'Gi0/1', 'CORE', 'Gi1/0/1', 'trunk'));
  } else {
    links.push(ln('L1', 'R1', 'Gi0/1', 'CORE', 'Gi1/0/1', 'routed', '10.0.1.0/30'));
  }
  links.push(
    ln('L2', 'CORE', 'Gi1/0/2', 'SW1', 'Gi0/1', 'trunk'),
    ln('L3', 'CORE', 'Gi1/0/3', 'SRV1', 'Eth0', 'access'),
    ln('L4', 'SW1', 'Fa0/1-14', 'PCS-10', 'Eth0', 'access'),
    ln('L5', 'SW1', 'Fa0/15-19', 'PCS-20', 'Eth0', 'access'),
    ln('L6', 'SW1', 'Fa0/20', 'PCS-30', 'Eth0', 'access'),
  );
  const acls: AclRule[] = [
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
    rule('deny', 200, 10, 'Guests cannot reach IT'),
    rule('deny', 200, 20, 'Guests cannot reach Sales'),
    rule('deny', 200, 30, 'Guests cannot reach HR'),
    rule('deny', 200, 100, 'Guests cannot reach servers'),

    rule('permit', 200, 'any', 'Guests reach only the internet'),
  ];
  return {
    requirements: {
      purpose: fw ? 'clinic' : 'office',
      departments: [
        { name: 'IT', pcs: 14, printers: 0 },
        { name: 'Sales', pcs: 5, printers: 0 },
        { name: 'HR', pcs: 1, printers: 0 },
      ],
      servers: 1,
      guestWifi: true,
      redundancy: !roas,
      baseBlock: '10.0.0.0/16',
    },
    mode: roas ? 'roas' : 'l3core',
    vlans: names.map(([id, name, devs]) => ({ id, name, devices: devs, requiredHosts: Math.ceil(devs * 1.3) + 1 })),
    subnets,
    devices,
    links,
    acls,
    hardware: [],
    messages: [],
  };
}

const cfgOf = (cfgs: DeviceConfig[], id: string): DeviceConfig => {
  const c = cfgs.find((x) => x.deviceId === id);
  if (!c) throw new Error(`missing config for ${id}`);
  return c;
};
const cmds = (c: DeviceConfig): string[] => c.lines.map((l) => l.cmd.trim());

const section = (all: string[], header: string): string[] => {
  const start = all.indexOf(header);
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < all.length; i += 1) {
    const line = all[i] ?? '';
    if (line.startsWith('ip access-list')) break;
    out.push(line);
  }
  return out;
};
/** Sub-commands of one block, using the raw (indented) text to find where it ends. */
const blockOf = (c: DeviceConfig, header: string): string[] => {
  const start = c.lines.findIndex((l) => l.cmd === header);
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < c.lines.length; i += 1) {
    const cmd = c.lines[i]?.cmd ?? '';
    if (!cmd.startsWith(' ')) break;
    out.push(cmd.trim());
  }
  return out;
};

describe('generateConfigs: roas office with 3 departments', () => {
  const design = makeDesign('roas');
  const cfgs = generateConfigs(design);

  it('returns configs only for network devices, in R1, CORE, SWn order', () => {
    expect(cfgs.map((c) => c.deviceId)).toEqual(['R1', 'CORE', 'SW1']);
    expect(cfgs.map((c) => c.hostname)).toEqual(['R1', 'CORE', 'SW1']);
  });


  it('gives every line a command and a reason', () => {
    for (const c of cfgs) {
      for (const l of c.lines) {
        expect(l.cmd.length).toBeGreaterThan(0);
        expect((l.why ?? '').length).toBeGreaterThan(0);
      }
    }
  });

  it('is deterministic', () => {
    expect(generateConfigs(makeDesign('roas'))).toEqual(cfgs);
  });

  it('uses only placeholder passwords', () => {
    for (const c of cfgs) {
      for (const cmd of cmds(c)) {
        if (/(secret|password)/.test(cmd) && cmd !== 'service password-encryption') {
          expect(cmd).toContain('CHANGE_ME');
        }
      }
    }
  });

  it('hardens every device: hostname, no lookup, banner, SSH only, RSA 2048, password encryption', () => {
    for (const c of cfgs) {
      const all = cmds(c);
      expect(all).toContain(`hostname ${c.hostname}`);
      expect(all).toContain('no ip domain-lookup');
      expect(all).toContain('enable secret CHANGE_ME');
      expect(all).toContain('transport input ssh');
      expect(all).toContain('crypto key generate rsa modulus 2048');

      expect(all).toContain('ip domain-name lab.local');
      expect(all).toContain('service password-encryption');
      expect(all.some((l) => l.startsWith('banner motd'))).toBe(true);
    }
  });

  it('builds one dot1q sub-interface per VLAN on R1 with the gateway address', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    expect(all.filter((l) => l.startsWith('encapsulation dot1q'))).toHaveLength(6);
    expect(all).toContain('interface GigabitEthernet0/1.10');
    expect(all).toContain('encapsulation dot1q 10');
    expect(all).toContain('ip address 10.0.0.1 255.255.255.224');
    expect(all).toContain('ip address 10.0.0.33 255.255.255.224');
    expect(all).toContain('ip access-group ACL_VLAN20_IN in');
  });

  it('configures NAT overload on the WAN with an access-list', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    expect(all).toContain('ip nat outside');
    expect(all).toContain('ip nat inside');
    expect(all).toContain('ip nat inside source list NAT_INSIDE interface GigabitEthernet0/0 overload');
    expect(all).toContain('permit 10.0.0.32 0.0.0.31');
    expect(all).toContain('ip route 0.0.0.0 0.0.0.0 203.0.113.1');
  });

  it('creates DHCP pools with excluded ranges, but none for SERVERS or MGMT', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    expect(all).toContain('ip dhcp pool VLAN20_Sales');
    expect(all).toContain('ip dhcp pool VLAN200_GUEST');
    expect(all).not.toContain('ip dhcp pool VLAN100_SERVERS');
    expect(all).not.toContain('ip dhcp pool VLAN99_MGMT');
    expect(all).toContain('ip dhcp excluded-address 10.0.0.1 10.0.0.8');

    expect(all).toContain('ip dhcp excluded-address 10.0.0.65 10.0.0.68');
    expect(all).toContain('network 10.0.0.32 255.255.255.224');
    expect(all).toContain('default-router 10.0.0.33');
  });

  it('writes ACLs in design order, with narrow DHCP allowances and a final deny', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    const guest = section(all, 'ip access-list extended ACL_VLAN200_IN');
    expect(guest).toContain('permit udp host 0.0.0.0 eq 68 host 255.255.255.255 eq 67');
    expect(guest).toContain('permit udp 10.0.0.112 0.0.0.15 eq 68 host 10.0.0.113 eq 67');
    expect(guest[guest.length - 1]).toBe('deny ip any any');
    const denySales = guest.indexOf('deny ip 10.0.0.112 0.0.0.15 10.0.0.32 0.0.0.31');
    const permitAny = guest.indexOf('permit ip 10.0.0.112 0.0.0.15 any');
    expect(denySales).toBeGreaterThan(-1);
    expect(permitAny).toBeGreaterThan(denySales);
    // No broad "any any" DHCP/ICMP/TCP exceptions that could bypass a deny.
    for (const l of guest) {
      expect(l).not.toBe('permit udp any eq bootpc any eq bootps');
      expect(l).not.toBe('permit icmp any any echo-reply');
      expect(l).not.toBe('permit tcp any any established');
    }
  });

  it('explains each ACL line with the same text as the connectivity matrix', () => {
    const r1 = cfgOf(cfgs, 'R1');
    const line = r1.lines.find((l) => l.cmd.trim() === 'deny ip 10.0.0.32 0.0.0.31 10.0.0.64 0.0.0.15');
    expect(line?.why).toBe(ruleReason(design.acls[6] as AclRule, 6));
    expect(line?.why).toContain('rule #7');
  });

  it('adds return-traffic lines only where the design is silent and the other VLAN may start sessions', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));

    const mgmt = section(all, 'ip access-list extended ACL_VLAN99_IN');
    const finalDeny = mgmt.indexOf('deny ip any any');
    const echo = mgmt.indexOf('permit icmp 10.0.0.104 0.0.0.7 10.0.0.0 0.0.0.31 echo-reply');
    const tcp = mgmt.indexOf('permit tcp 10.0.0.104 0.0.0.7 10.0.0.0 0.0.0.31 established');
    expect(echo).toBeGreaterThan(-1);
    expect(tcp).toBeGreaterThan(-1);
    expect(echo).toBeLessThan(finalDeny);
    expect(tcp).toBeLessThan(finalDeny);
    expect(all.filter((l) => l.endsWith('established'))).toHaveLength(1);
    expect(all.filter((l) => l.endsWith('echo-reply'))).toHaveLength(1);
  });

  it('does not use the routed or OSPF features in roas mode', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    expect(all).not.toContain('router ospf 1');
    expect(all).not.toContain('default-information originate');
  });

  it('keeps CORE a layer-2 switch: trunk to R1, VLANs, root bridge, management SVI', () => {
    const all = cmds(cfgOf(cfgs, 'CORE'));
    expect(all).not.toContain('ip routing');
    expect(all).not.toContain('switchport trunk encapsulation dot1q');
    expect(all).toContain('switchport trunk allowed vlan 10,20,30,99,100,200');
    expect(all).toContain('spanning-tree vlan 10,20,30,99,100,200 root primary');
    expect(all).toContain('vlan 100');
    expect(all).toContain('name SERVERS');
    expect(all).toContain('interface Vlan99');
    expect(all).toContain('ip address 10.0.0.106 255.255.255.248');
    expect(all).toContain('ip default-gateway 10.0.0.105');
  });

  it('puts the server on a single CORE access port without port-security', () => {

    const block = blockOf(cfgOf(cfgs, 'CORE'), 'interface GigabitEthernet1/0/3');
    expect(block).toContain('switchport mode access');
    expect(block).toContain('switchport access vlan 100');
    expect(block).toContain('spanning-tree bpduguard enable');
    expect(block).not.toContain('switchport port-security');
  });

  it('configures grouped hosts with interface range, portfast, bpduguard and port-security', () => {
    const sw = cfgOf(cfgs, 'SW1');
    const block = blockOf(sw, 'interface range FastEthernet0/1 - 14');
    expect(block).toContain('switchport mode access');
    expect(block).toContain('switchport access vlan 10');
    expect(block).toContain('spanning-tree portfast');
    expect(block).toContain('spanning-tree bpduguard enable');
    expect(block).toContain('switchport port-security');
    expect(block).toContain('switchport port-security violation restrict');
    expect(blockOf(sw, 'interface range FastEthernet0/15 - 19')).toContain('switchport access vlan 20');
  });

  it('uses a plain interface for a single host port and never writes a range label', () => {
    const sw = cfgOf(cfgs, 'SW1');
    expect(blockOf(sw, 'interface FastEthernet0/20')).toContain('switchport access vlan 30');
    for (const cmd of cmds(sw)) {
      expect(cmd).not.toMatch(/Fa\d+\/\d+-\d+/);
      expect(cmd).not.toMatch(/^interface \S+\d-\d+$/);
    }
  });

  it('gives the access switch a pruned trunk, native VLAN and management address', () => {
    const all = cmds(cfgOf(cfgs, 'SW1'));
    expect(all).toContain('interface GigabitEthernet0/1');
    expect(all).toContain('switchport trunk allowed vlan 10,20,30,99');

    expect(all).toContain('switchport trunk native vlan 999');
    expect(all).toContain('ip address 10.0.0.107 255.255.255.248');
    expect(all).toContain('ip default-gateway 10.0.0.105');
    expect(all).toContain('vlan 20');
    expect(all).toContain('name Sales');
    expect(all).not.toContain('vlan 100');
  });

  it('keeps the raw text valid: sub-commands are indented', () => {
    const r1 = cfgOf(cfgs, 'R1');
    const line = r1.lines.find((l) => l.cmd.trim() === 'encapsulation dot1q 10');
    expect(line?.cmd.startsWith(' ')).toBe(true);
  });

  it('has no duplicate interface blocks', () => {
    for (const c of cfgs) {
      const headers = c.lines.map((l) => l.cmd).filter((x) => x.startsWith('interface '));
      expect(new Set(headers).size).toBe(headers.length);
    }
  });
});

describe('generateConfigs: l3core design (no firewall)', () => {
  const cfgs = generateConfigs(makeDesign('l3core'));

  it('turns CORE into the router for the VLANs: ip routing, SVIs, ACLs, DHCP', () => {
    const all = cmds(cfgOf(cfgs, 'CORE'));
    expect(all).toContain('ip routing');
    expect(all).toContain('interface Vlan10');
    expect(all).toContain('ip address 10.0.0.1 255.255.255.224');
    expect(all).toContain('ip access-group ACL_VLAN10_IN in');
    expect(all).toContain('ip dhcp pool VLAN10_IT');

    expect(all).toContain('ip access-list extended ACL_VLAN200_IN');
    expect(all).toContain('interface Vlan99');
  });

  it('uses a routed /30 and OSPF area 0 on CORE', () => {
    const all = cmds(cfgOf(cfgs, 'CORE'));
    expect(all).toContain('no switchport');
    expect(all).toContain('ip address 10.0.1.2 255.255.255.252');
    expect(all).toContain('router ospf 1');
    expect(all).toContain('router-id 10.0.1.9');
    expect(all).toContain('network 10.0.1.0 0.0.0.3 area 0');
    expect(all).toContain('network 10.0.0.32 0.0.0.31 area 0');
    expect(all).toContain('passive-interface default');
    expect(all).toContain('no passive-interface GigabitEthernet1/0/1');
  });

  it('makes R1 a routed edge: /30 LAN link, OSPF default origination, no sub-interfaces or pools', () => {
    const all = cmds(cfgOf(cfgs, 'R1'));
    expect(all).toContain('ip address 10.0.1.1 255.255.255.252');
    expect(all).toContain('router-id 10.0.1.8');
    expect(all).toContain('default-information originate');
    expect(all).toContain('ip route 0.0.0.0 0.0.0.0 203.0.113.1');
    expect(all.some((l) => l.startsWith('encapsulation dot1q'))).toBe(false);
    expect(all.some((l) => l.startsWith('ip dhcp pool'))).toBe(false);
    expect(all.some((l) => l.startsWith('ip route 10.'))).toBe(false);
    expect(all).toContain('ip nat inside source list NAT_INSIDE interface GigabitEthernet0/0 overload');
  });

  it('gives the access switch a default gateway in the MGMT subnet', () => {
    const all = cmds(cfgOf(cfgs, 'SW1'));
    expect(all).toContain('ip default-gateway 10.0.0.105');
    expect(all).toContain('ip address 10.0.0.106 255.255.255.248');

  });
});

describe('trunk encapsulation depends on kind and model', () => {
  it('omits it on a Catalyst 3650 core and on 2960 access switches', () => {
    const cfgs = generateConfigs(makeDesign('l3core'));
    expect(cmds(cfgOf(cfgs, 'CORE'))).not.toContain('switchport trunk encapsulation dot1q');
    expect(cmds(cfgOf(cfgs, 'SW1'))).not.toContain('switchport trunk encapsulation dot1q');
  });

  it('adds it on a Catalyst 3560 core trunk, but not on its routed port', () => {
    const d = makeDesign('l3core');
    d.devices = d.devices.map((x) => (x.id === 'CORE' ? { ...x, model: 'Catalyst 3560-24PS' } : x));
    const core = cfgOf(generateConfigs(d), 'CORE');
    expect(blockOf(core, 'interface GigabitEthernet1/0/2')).toContain('switchport trunk encapsulation dot1q');
    expect(blockOf(core, 'interface GigabitEthernet1/0/1')).not.toContain('switchport trunk encapsulation dot1q');
  });

  it('never adds it on routers', () => {
    const r1 = cfgOf(generateConfigs(makeDesign('roas')), 'R1');
    expect(cmds(r1)).not.toContain('switchport trunk encapsulation dot1q');
  });
});

describe('generateConfigs: inline firewall (R1 - FW1 - CORE)', () => {
  const cfgs = generateConfigs(makeDesign('fw'));

  it('returns R1, FW1, CORE, SW1 in path order', () => {
    expect(cfgs.map((c) => c.deviceId)).toEqual(['R1', 'FW1', 'CORE', 'SW1']);
  });

  it('keeps R1 Gi0/0 WAN-only and puts the firewall link on Gi0/1', () => {

    const r1 = cfgOf(cfgs, 'R1');
    expect(blockOf(r1, 'interface GigabitEthernet0/0')).toContain('ip nat outside');
    expect(blockOf(r1, 'interface GigabitEthernet0/0')).toContain('ip address 203.0.113.2 255.255.255.252');
    const lan = blockOf(r1, 'interface GigabitEthernet0/1');
    expect(lan).toContain('ip address 10.0.1.1 255.255.255.252');
    expect(lan).toContain('ip nat inside');
  });

  it('uses static routing everywhere in a firewall design, never OSPF', () => {
    for (const c of cfgs) expect(cmds(c)).not.toContain('router ospf 1');
    const r1 = cmds(cfgOf(cfgs, 'R1'));
    expect(r1).toContain('ip route 0.0.0.0 0.0.0.0 203.0.113.1');
    expect(r1).toContain('ip route 10.0.0.32 255.255.255.224 10.0.1.2');
    expect(r1).toContain('ip route 10.0.1.4 255.255.255.252 10.0.1.2');
    expect(r1).toContain('ip route 10.0.1.9 255.255.255.255 10.0.1.2');
    const core = cmds(cfgOf(cfgs, 'CORE'));
    expect(core).toContain('ip route 0.0.0.0 0.0.0.0 10.0.1.5');
    expect(core).toContain('ip address 10.0.1.6 255.255.255.252');
    expect(core).toContain('ip routing');
  });

  it('states why static routing was chosen', () => {
    const line = cfgOf(cfgs, 'R1').lines.find((l) => l.cmd.startsWith('ip route 10.0.0.0'));
    expect(line?.why).toContain('Static routing');
  });

  it('configures FW1 ASA-style: nameif, security levels, addresses', () => {
    const fw = cfgOf(cfgs, 'FW1');
    expect(blockOf(fw, 'interface GigabitEthernet0/0')).toEqual([
      'nameif outside',
      'security-level 0',
      'ip address 10.0.1.2 255.255.255.252',

      'no shutdown',
    ]);
    expect(blockOf(fw, 'interface GigabitEthernet0/1')).toEqual([
      'nameif inside',
      'security-level 100',
      'ip address 10.0.1.5 255.255.255.252',
      'no shutdown',
    ]);
  });

  it('routes FW1 both ways, restricts SSH, applies ACLs and inspects ICMP', () => {
    const all = cmds(cfgOf(cfgs, 'FW1'));
    expect(all).toContain('route outside 0.0.0.0 0.0.0.0 10.0.1.1');
    expect(all).toContain('route inside 10.0.0.32 255.255.255.224 10.0.1.6');
    expect(all).toContain('route inside 10.0.1.9 255.255.255.255 10.0.1.6');
    expect(all).toContain('ssh 10.0.0.0 255.255.255.224 inside');
    expect(all).toContain('ssh 10.0.0.104 255.255.255.248 inside');
    expect(all).toContain('access-list OUTSIDE_IN extended deny ip any any');
    expect(all).toContain('access-group OUTSIDE_IN in interface outside');
    expect(all).toContain('access-group INSIDE_OUT in interface inside');
    expect(all).toContain('inspect icmp');
    expect(all).toContain('enable password CHANGE_ME');
    expect(all).toContain('crypto key generate rsa modulus 2048');
    expect(all).toContain('ssh version 2');
  });

  it('uses only placeholder passwords on the firewall too', () => {
    for (const cmd of cmds(cfgOf(cfgs, 'FW1'))) {
      if (/(secret|password)/.test(cmd)) expect(cmd).toContain('CHANGE_ME');
    }
  });
});


describe('port range helpers', () => {
  it('parses ranges and plain ports', () => {
    expect(parsePortRange('Fa0/1-14')).toEqual({ prefix: 'Fa0/', first: 1, last: 14 });
    expect(parsePortRange('Gi1/0/2-5')).toEqual({ prefix: 'Gi1/0/', first: 2, last: 5 });
    expect(parsePortRange('Gi0/1')).toBeNull();
    expect(parsePortRange('Eth0')).toBeNull();
  });

  it('builds valid IOS headers and cable counts', () => {
    expect(portHeader('Fa0/1-14')).toBe('interface range FastEthernet0/1 - 14');
    expect(portHeader('Gi1/0/2-5')).toBe('interface range GigabitEthernet1/0/2 - 5');
    expect(portHeader('Fa0/3-3')).toBe('interface FastEthernet0/3');
    expect(portHeader('Gi0/1')).toBe('interface GigabitEthernet0/1');
    expect(portCount('Fa0/1-14')).toBe(14);
    expect(portCount('Fa0/20')).toBe(1);
  });

  it('rejects a range whose end is below its start', () => {
    expect(() => parsePortRange('Fa0/9-3')).toThrow(/Invalid port range/);
  });
});
