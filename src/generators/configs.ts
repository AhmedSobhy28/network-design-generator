import { getModel } from '../engine/catalog';
import { parseCidr } from '../utils/ipv4';
import type { Address, ConfigLine, ConfigMode, Design, DeviceConfig, Link, PlacedDevice, Subnet } from '../types/project';

type Add = (cmd: string, why?: string) => void;

function slug(name: string): string {
  return name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase() || 'NET';
}

/** Splits "FastEthernet0/12" into a prefix and a number so runs can be grouped. */
function splitPort(port: string): { prefix: string; n: number } | null {
  const m = /^(.*\/)(\d+)$/.exec(port);
  return m ? { prefix: m[1], n: Number(m[2]) } : null;
}

/** "FastEthernet0/1", "FastEthernet0/2", ... -> ["FastEthernet0/1 - 14"] */
export function portRanges(ports: string[]): string[] {
  const parsed = ports
    .map((p) => ({ p, s: splitPort(p) }))
    .sort((a, b) => (a.s && b.s ? (a.s.prefix === b.s.prefix ? a.s.n - b.s.n : a.s.prefix.localeCompare(b.s.prefix)) : 0));
  const out: string[] = [];
  let i = 0;
  while (i < parsed.length) {
    const cur = parsed[i];
    if (!cur.s) {
      out.push(cur.p);
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < parsed.length && parsed[j + 1].s && parsed[j + 1].s!.prefix === cur.s.prefix && parsed[j + 1].s!.n === parsed[j].s!.n + 1) j += 1;
    out.push(j === i ? cur.p : `${cur.p} - ${parsed[j].s!.n}`);
    i = j + 1;
  }
  return out;
}

function baseLines(add: Add, name: string, vty: string, mode: ConfigMode): void {
  add(`hostname ${name}`, mode === 'basic' ? 'Name of this device.' : 'Name the device so prompts and logs show which one you are on.');
  if (mode === 'basic') return;
  add('no ip domain-lookup', 'Stops the CLI freezing when a command is mistyped and read as a hostname.');
  add('enable secret CHANGE_ME', 'Encrypted privileged-mode password. Replace the placeholder.');
  add('service password-encryption', 'Hides plain-text passwords in the configuration.');
  add('ip domain-name lab.local', 'A domain name is needed before RSA keys for SSH can be made.');
  add('username admin secret CHANGE_ME', 'Local admin account for SSH. Replace the placeholder.');
  add('crypto key generate rsa modulus 1024', 'Creates the key SSH needs (1024 bits works in Packet Tracer; use 2048 on real gear).');
  add('ip ssh version 2', 'Allow SSH version 2 only.');
  add('line console 0');
  add(' logging synchronous', 'Keeps log messages from cutting into what you type.');
  add(' exec-timeout 10 0', 'Logs out an idle console after 10 minutes.');
  add(`line vty ${vty}`);
  add(' login local', 'Ask for the local admin account.');
  add(' transport input ssh', 'SSH only, because Telnet sends passwords in clear text.');
}

interface Ctx {
  design: Design;
  dev: PlacedDevice;
  addrs: Address[];
  links: Link[];
  subnet: (id: string) => Subnet | undefined;
  peerOf: (l: Link) => string;
}

function ctxFor(design: Design, dev: PlacedDevice): Ctx {
  return {
    design,
    dev,
    addrs: design.addresses.filter((a) => a.device === dev.name),
    links: design.links.filter((l) => l.from.device === dev.name || l.to.device === dev.name),
    subnet: (id) => design.subnets.find((s) => s.networkId === id),
    peerOf: (l) => (l.from.device === dev.name ? l.to.device : l.from.device),
  };
}

function myPort(c: Ctx, l: Link): string {
  return l.from.device === c.dev.name ? l.from.port : l.to.port;
}

function dhcpPools(c: Ctx, add: Add): void {
  for (const a of c.addrs.filter((x) => x.mode === 'gateway')) {
    const sn = c.subnet(a.networkId);
    if (!sn?.dhcpRange || !sn.gateway) continue;
    const net = c.design.networks.find((n) => n.id === a.networkId)!;
    add(`ip dhcp excluded-address ${sn.firstHost} ${lastBefore(sn.dhcpRange.first)}`, `Keep the gateway and the fixed addresses of ${net.name} out of the DHCP pool.`);
    add(`ip dhcp pool ${slug(net.name)}`, `Addresses for PCs and laptops in ${net.name}.`);
    add(` network ${sn.network} ${sn.mask}`);
    add(` default-router ${sn.gateway}`, 'Clients use this device as their gateway.');
  }
}

function lastBefore(ip: string): string {
  const parts = ip.split('.').map(Number);
  let n = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  n = (n - 1) >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

function staticRoutes(c: Ctx, add: Add, asa = false): void {
  const routes = c.design.routes.filter((r) => r.device === c.dev.name);
  for (const r of routes) {
    if (asa) {
      const ifName = asaIfNameForNextHop(c, r.nextHop);
      add(`route ${ifName} ${r.destination} ${r.mask} ${r.nextHop}`, r.why);
    } else {
      add(`ip route ${r.destination} ${r.mask} ${r.nextHop}`, r.why);
    }
  }
}

function isolation(c: Ctx, add: Add): Map<string, string> {
  const acls = new Map<string, string>();
  const baseSn = c.design.subnets;
  if (baseSn.length === 0) return acls;
  const { network, prefix } = baseOf(c.design);
  for (const a of c.addrs.filter((x) => x.mode === 'gateway')) {
    const net = c.design.networks.find((n) => n.id === a.networkId);
    const sn = c.subnet(a.networkId);
    if (!net?.isolated || !sn) continue;
    const name = `ISOLATE-${slug(net.name)}`;
    acls.set(a.networkId, name);
    const wild = wildcardOf(prefix);
    add(`ip access-list extended ${name}`, `Keeps ${net.name} away from the other internal networks (internet stays open).`);
    add(` permit ip ${sn.network} ${sn.wildcard} host ${sn.gateway}`, 'Let hosts reach their own gateway.');
    add(` deny ip ${sn.network} ${sn.wildcard} ${network} ${wild}`, 'Block traffic to every other network inside the base block.');
    add(' permit ip any any', 'Everything else, including the internet and DHCP, is allowed.');
  }
  return acls;
}

/**
 * The base block the config text has to name in access lists and NAT.
 *
 * The engine clears the host bits before it carves subnets (10.0.0.5/16 becomes 10.0.0.0/16),
 * so the text must use the same network address: a list written with 10.0.0.5 and a /16
 * wildcard matches nothing and would leave the network open.
 */
function baseOf(design: Design): { network: string; prefix: number } {
  const raw = design.project.baseBlock.trim();
  const [network, p] = raw.split('/');
  try {
    const parsed = parseCidr(raw);
    return { network: parsed.network, prefix: parsed.prefix };
  } catch {
    // The engine rejects a broken block with its own message; keep the raw text here.
    return { network, prefix: Number(p) };
  }
}

function wildcardOf(prefix: number): string {
  const w = prefix === 0 ? 0xffffffff : (~((0xffffffff << (32 - prefix)) >>> 0)) >>> 0;
  return [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255].join('.');
}

function routerLike(design: Design, dev: PlacedDevice, mode: ConfigMode): ConfigLine[] {
  const lines: ConfigLine[] = [];
  const add: Add = (cmd, why) => lines.push(why ? { cmd, why } : { cmd });
  const say = (full: string, basic: string): string => (mode === 'basic' ? basic : full);
  const c = ctxFor(design, dev);
  const isIsp = dev.auto === true && dev.name.startsWith('ISP');
  baseLines(add, dev.name, '0 4', mode);
  if (isIsp) {
    add('! Stand-in for the internet provider. It only needs its own link address.');
  }
  const acls = isolation(c, add);
  const edgeLink = c.links.find((l) => l.kind === 'wan' && design.devices.find((d) => d.name === c.peerOf(l))?.auto && c.peerOf(l).startsWith('ISP'));
  for (const a of c.addrs) {
    const net = design.networks.find((n) => n.id === a.networkId)!;
    const link = c.links.find((l) => myPort(c, l) === a.port);
    add(`interface ${a.port}`);
    add(
      ` description ${a.mode === 'wan' ? `WAN ${net.name} to ${link ? c.peerOf(link) : '?'}` : net.core ? 'Link to the other routers' : `LAN ${net.name}`}`,
      say('A label shown in "show interfaces description".', 'Label for this port.'),
    );
    add(
      ` ip address ${a.ip} ${a.mask}`,
      say(
        a.mode === 'wan'
          ? 'Address on the point-to-point link.'
          : a.mode === 'gateway'
            ? `Gateway address of ${net.name}.`
            : net.core
              ? 'Its address on the meeting-point network that joins the routers.'
              : `Its fixed address in ${net.name}; another device is the gateway.`,
        a.mode === 'wan'
          ? 'Address of the link to the other router.'
          : a.mode === 'gateway'
            ? `Gateway address of ${net.name}.`
            : net.core
              ? 'Address on the network that joins the routers.'
              : `Fixed address in ${net.name}.`,
      ),
    );
    if (link?.dce === dev.name) add(' clock rate 64000', 'This end is the serial DCE, so it sets the clock.');
    const acl = acls.get(a.networkId);
    if (acl) add(` ip access-group ${acl} in`, say('Apply the isolation list to traffic coming from this LAN.', 'Block traffic from this LAN to the other LANs.'));
    if (!isIsp && edgeLink) {
      if (a.mode === 'wan' && link === edgeLink) add(' ip nat outside', say('Traffic leaving here is translated.', 'Traffic going out here is translated.'));
      else add(' ip nat inside', say('Hosts behind this interface are translated when they go out.', 'Traffic coming in here is translated.'));
    }
    add(' no shutdown', say('Router ports are off until enabled.', 'Turn the port on.'));
  }
  if (!isIsp) dhcpPools(c, add);
  if (edgeLink && !isIsp) {
    const { network, prefix } = baseOf(design);
    const outPort = myPort(c, edgeLink);
    add(`access-list 1 permit ${network} ${wildcardOf(prefix)}`, 'Which inside addresses may use NAT.');
    add(`ip nat inside source list 1 interface ${outPort} overload`, 'Many inside hosts share the one address on the internet link (PAT).');
  }
  staticRoutes(c, add);
  return lines;
}

function layer3Switch(design: Design, dev: PlacedDevice, mode: ConfigMode): ConfigLine[] {
  const lines: ConfigLine[] = [];
  const add: Add = (cmd, why) => lines.push(why ? { cmd, why } : { cmd });
  const say = (full: string, basic: string): string => (mode === 'basic' ? basic : full);
  const c = ctxFor(design, dev);
  baseLines(add, dev.name, '0 15', mode);
  add('ip routing', say('Turns the switch into a router for its VLAN interfaces and routed ports.', 'Lets the switch route between its VLANs.'));
  // A port put into a VLAN that was never created is an error in the CLI, so create every VLAN this
  // switch uses: the ones it is the gateway of, and the ones its access ports sit in.
  const routedStatic = c.addrs.filter((x) => x.mode === 'static' && x.port);
  const lanAddrs = c.addrs.filter((a) => a.mode === 'gateway');
  const nameOf = (networkId: string): string => design.networks.find((n) => n.id === networkId)?.name ?? 'LAN';
  const vlanNames = new Map<number, string>();
  const accessPorts = new Map<number, string[]>();
  for (const a of lanAddrs) {
    const sn = c.subnet(a.networkId);
    if (sn?.vlanId) vlanNames.set(sn.vlanId, nameOf(a.networkId));
  }
  for (const l of c.links.filter((x) => x.kind !== 'wan' && !x.manual)) {
    const port = myPort(c, l);
    if (routedStatic.some((a) => a.port === port)) continue;
    const sn = c.subnet(l.networkId);
    if (!sn?.vlanId) continue;
    vlanNames.set(sn.vlanId, nameOf(l.networkId));
    accessPorts.set(sn.vlanId, [...(accessPorts.get(sn.vlanId) ?? []), port]);
  }
  for (const [vlan, name] of [...vlanNames].sort((a, b) => a[0] - b[0])) {
    add(`vlan ${vlan}`);
    add(` name ${slug(name)}`, say(`VLAN for the LAN ${name}.`, `Name of the VLAN for ${name}.`));
  }
  const acls = isolation(c, add);
  for (const a of lanAddrs) {
    const net = design.networks.find((n) => n.id === a.networkId)!;
    const sn = c.subnet(a.networkId)!;
    add(`interface Vlan${sn.vlanId}`);
    add(` description Gateway of ${net.name}`);
    add(` ip address ${a.ip} ${a.mask}`, 'The gateway address hosts use.');
    const acl = acls.get(a.networkId);
    if (acl) add(` ip access-group ${acl} in`);
    add(' no shutdown');
  }
  // routed WAN ports
  for (const a of c.addrs.filter((x) => x.mode === 'wan')) {
    const net = design.networks.find((n) => n.id === a.networkId)!;
    const link = c.links.find((l) => myPort(c, l) === a.port);
    add(`interface ${a.port}`);
    add(` description WAN ${net.name} to ${link ? c.peerOf(link) : '?'}`);
    add(' no switchport', 'Make this a routed port instead of a switch port.');
    add(` ip address ${a.ip} ${a.mask}`);
    add(' no shutdown');
  }
  // A second gateway (a layer 3 switch) wired into a LAN like an ordinary device: the plan gives
  // it a fixed address on that port, so the port has to be routed and carry the address, or its
  // default route points at a gateway it cannot reach.
  for (const a of routedStatic) {
    const net = design.networks.find((n) => n.id === a.networkId)!;
    const sn = c.subnet(a.networkId);
    add(`interface ${a.port}`);
    add(` description ${net.name} (this switch is not the gateway here)`);
    add(' no switchport', 'Make this a routed port so it can hold the address the plan gives it.');
    add(` ip address ${a.ip} ${a.mask}`, `Its fixed address in ${net.name}; ${sn?.gateway ?? 'the router'} is the gateway.`);
    add(' no shutdown');
  }
  for (const [vlan, ports] of accessPorts) {
    for (const r of portRanges(ports)) {
      add(`interface range ${r}`);
      add(' switchport mode access', 'These ports connect hosts or switches of one LAN.');
      add(` switchport access vlan ${vlan}`, say(`Put them in the LAN's VLAN ${vlan}.`, `Put these ports in VLAN ${vlan}.`));
      add(' spanning-tree portfast', say('Skip the spanning-tree wait on these ports.', 'Skip the waiting time before these ports pass traffic.'));
    }
  }
  dhcpPools(c, add);
  staticRoutes(c, add);
  return lines;
}

function layer2Switch(design: Design, dev: PlacedDevice, mode: ConfigMode): ConfigLine[] {
  const lines: ConfigLine[] = [];
  const add: Add = (cmd, why) => lines.push(why ? { cmd, why } : { cmd });
  const say = (full: string, basic: string): string => (mode === 'basic' ? basic : full);
  const c = ctxFor(design, dev);
  baseLines(add, dev.name, '0 15', mode);
  const mgmt = c.addrs.find((a) => a.mode === 'mgmt');
  const sn = mgmt ? c.subnet(mgmt.networkId) : undefined;
  const net = mgmt ? design.networks.find((n) => n.id === mgmt.networkId) : undefined;
  const vlan = dev.vlanId ?? sn?.vlanId ?? 1;
  add(`vlan ${vlan}`);
  add(` name ${slug(net?.name ?? 'LAN')}`, 'All ports of this switch belong to one LAN.');
  const ports = c.links.map((l) => myPort(c, l));
  for (const r of portRanges(ports)) {
    add(`interface range ${r}`);
    add(' switchport mode access', 'Every cable here carries just this LAN.');
    add(` switchport access vlan ${vlan}`);
    add(' spanning-tree portfast', say('Skip the spanning-tree wait. Remove it on ports that go to another switch if you add a loop.', 'Skip the waiting time before these ports pass traffic.'));
  }
  if (mgmt && sn) {
    add(`interface Vlan${vlan}`);
    add(' description Management address');
    add(` ip address ${mgmt.ip} ${mgmt.mask}`, 'Lets you reach and manage the switch over the network.');
    add(' no shutdown');
    if (sn.gateway) add(`ip default-gateway ${sn.gateway}`, 'Where the switch sends traffic for other networks.');
  }
  return lines;
}

/** ASA interface names: inside, inside2... for LANs and trusted links, outside for the internet link. */
function asaNames(c: Ctx): Map<string, string> {
  const names = new Map<string, string>();
  let inside = 0;
  for (const a of c.addrs) {
    const link = c.links.find((l) => myPort(c, l) === a.port);
    const toIsp = link && c.design.devices.find((d) => d.name === c.peerOf(link))?.name.startsWith('ISP') && c.design.devices.find((d) => d.name === c.peerOf(link))?.auto;
    if (toIsp) names.set(a.port ?? '', 'outside');
    else {
      inside += 1;
      names.set(a.port ?? '', inside === 1 ? 'inside' : `inside${inside}`);
    }
  }
  return names;
}

function asaIfNameForNextHop(c: Ctx, nextHop: string): string {
  const names = asaNames(c);
  for (const a of c.addrs) {
    const sn = c.subnet(a.networkId);
    if (!sn) continue;
    const ipInt = ipNum(nextHop);
    const net = ipNum(sn.network);
    const size = Math.pow(2, 32 - sn.prefix);
    if (ipInt >= net && ipInt < net + size) return names.get(a.port ?? '') ?? 'inside';
  }
  return 'inside';
}

function ipNum(ip: string): number {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

function firewall(design: Design, dev: PlacedDevice): ConfigLine[] {
  const lines: ConfigLine[] = [];
  const add: Add = (cmd, why) => lines.push(why ? { cmd, why } : { cmd });
  const c = ctxFor(design, dev);
  const names = asaNames(c);
  add(`hostname ${dev.name}`, 'Name the device.');
  add('enable password CHANGE_ME', 'Privileged-mode password. Replace the placeholder.');
  add('! Syntax is for the ASA 5506 (5506-X family). This tool could not check it in Packet Tracer.');
  for (const a of c.addrs) {
    const nm = names.get(a.port ?? '') ?? 'inside';
    add(`interface ${a.port}`);
    add(` nameif ${nm}`, 'ASA interfaces need a name.');
    add(` security-level ${nm === 'outside' ? 0 : 100}`, nm === 'outside' ? 'The internet side is the least trusted.' : 'Internal side is trusted. Same level on every inside port.');
    add(` ip address ${a.ip} ${a.mask}`);
    add(' no shutdown');
  }
  add('same-security-traffic permit inter-interface', 'Let the inside networks talk to each other through the firewall.');
  add('policy-map global_policy');
  add(' class inspection_default');
  add('  inspect icmp', 'Allow ping replies back in, so pings started inside work.');
  if (names.has(c.addrs.find((a) => names.get(a.port ?? '') === 'outside')?.port ?? '')) {
    const { network, prefix } = baseOf(design);
    const mask = prefixMask(prefix);
    add('object network INSIDE-NETS');
    add(` subnet ${network} ${mask}`, 'All internal addresses.');
    add(' nat (any,outside) dynamic interface', 'Translate internal hosts to the outside address (PAT).');
  }
  staticRoutes(c, add, true);
  for (const net of design.networks.filter((n) => n.isolated && c.addrs.some((a) => a.networkId === n.id))) {
    add(`! LAN ${net.name} is marked isolated, but this tool does not generate ASA access lists for it.`);
  }
  return lines;
}

function prefixMask(prefix: number): string {
  const m = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [m >>> 24, (m >>> 16) & 255, (m >>> 8) & 255, m & 255].join('.');
}

/** Config for every network device. End devices are set up from the address table instead. */
export function generateConfigs(design: Design, mode: ConfigMode = 'full'): DeviceConfig[] {
  const out: DeviceConfig[] = [];
  for (const dev of design.devices) {
    let lines: ConfigLine[];
    if (dev.category === 'router') lines = routerLike(design, dev, mode);
    else if (dev.category === 'l3switch') lines = layer3Switch(design, dev, mode);
    else if (dev.category === 'switch') lines = layer2Switch(design, dev, mode);
    else if (dev.category === 'firewall') lines = firewall(design, dev);
    else continue;
    if (getModel(dev.model)) out.push({ deviceId: dev.id, hostname: dev.name, lines });
  }
  return out;
}
