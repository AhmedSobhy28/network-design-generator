import { intToIp, ipToInt, parseCidr, subnetInfo } from '../utils/ipv4';
import type {
  Address,
  Category,
  Design,
  Link,
  Message,
  NetworkInput,
  PlacedDevice,
  Project,
  Route,
  Subnet,
} from '../types/project';
import { cableFor, getModel, isEndDevice, isGateway } from './catalog';
import type { CatalogModel } from './catalog';
import { recommendHardware } from './hardware';

const PREFIX: Record<Category, string> = {
  router: 'R',
  switch: 'SW',
  l3switch: 'MLS',
  firewall: 'FW',
  pc: 'PC',
  laptop: 'LAP',
  server: 'SRV',
  printer: 'PRN',
  ap: 'AP',
};

const MAX_QUANTITY = 500;
const MAX_TOTAL = 1000;
const DEFAULT_SWITCH = '2960-24TT';
const DEFAULT_ISP = '2911';
/** Fixed order in which static addresses are handed out inside a LAN. */
const STATIC_ORDER: Category[] = ['server', 'printer', 'ap'];

class BuildError extends Error {}

export interface Inst {
  dev: PlacedDevice;
  model: CatalogModel;
  used: Set<string>;
  serialUsed: number;
}

/** Allocates the next free port. "first" fills from the start of the list, "last" from the end (uplinks). */
export function takePort(inst: Inst, want: 'first' | 'last' | 'serial'): string {
  const m = inst.model;
  if (want === 'serial') {
    const list = m.serial?.ports ?? [];
    if (inst.serialUsed >= list.length) {
      throw new BuildError(
        `${inst.dev.name} (${m.label}) has no free serial port. ${
          m.serial ? `With two ${m.serial.module} modules it has ${list.length}.` : 'This model has no serial support.'
        } Use another router model or an Ethernet WAN.`,
      );
    }
    const port = list[inst.serialUsed];
    inst.serialUsed += 1;
    return port;
  }
  const free = m.ports.filter((p) => !inst.used.has(p));
  if (free.length === 0) {
    throw new BuildError(
      `${inst.dev.name} (${m.label}) has run out of Ethernet ports (${m.ports.length} in total). Pick a model with more ports, split the devices over more switches, or add another device.`,
    );
  }
  const port = want === 'first' ? free[0] : free[free.length - 1];
  inst.used.add(port);
  return port;
}

function freePorts(inst: Inst): number {
  return inst.model.ports.length - inst.used.size;
}

function parseBase(block: string): { network: string; prefix: number } {
  if (typeof block !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(block.trim())) {
    throw new BuildError(`Invalid base block "${String(block)}". Use a form like 10.0.0.0/16.`);
  }
  let parsed;
  try {
    parsed = parseCidr(block.trim());
  } catch {
    throw new BuildError(`Invalid base block "${block}". Use a form like 10.0.0.0/16.`);
  }
  if (parsed.prefix < 8 || parsed.prefix > 29) {
    throw new BuildError('The base block prefix must be between /8 and /29.');
  }
  return parsed;
}

function prefixForHosts(hosts: number): number {
  for (let p = 30; p >= 8; p -= 1) {
    if (Math.pow(2, 32 - p) - 2 >= hosts) return p;
  }
  throw new BuildError(`A network with ${hosts} hosts is too large.`);
}

function emptyDesign(project: Project, messages: Message[]): Design {
  return {
    project,
    networks: project?.networks ?? [],
    devices: [],
    links: [],
    subnets: [],
    addresses: [],
    routes: [],
    hardware: [],
    messages,
  };
}

function validate(project: Project): string[] {
  const errors: string[] = [];
  if (!project || typeof project !== 'object') return ['No project given.'];
  const networks = Array.isArray(project.networks) ? project.networks : [];
  const devices = Array.isArray(project.devices) ? project.devices : [];
  if (networks.length === 0) errors.push('Add at least one network.');
  if (devices.length === 0) errors.push('Add at least one device.');
  const ids = new Set<string>();
  for (const n of networks) {
    if (ids.has(n.id)) errors.push(`Network id "${n.id}" is used twice.`);
    ids.add(n.id);
    if (!n.name || n.name.trim() === '') errors.push('Every network needs a name.');
    if (n.type !== 'LAN' && n.type !== 'WAN') errors.push(`Network "${n.name}" must be LAN or WAN.`);
  }
  const names = networks.map((n) => n.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) errors.push('Network names must be different from each other.');
  let total = 0;
  for (const d of devices) {
    const model = getModel(d.model);
    if (!model) {
      errors.push(`Unknown model "${d.model}".`);
      continue;
    }
    if (model.category !== d.category) {
      errors.push(`${model.label} is not a ${d.category}.`);
      continue;
    }
    if (!Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > MAX_QUANTITY) {
      errors.push(`${model.label}: quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
      continue;
    }
    total += d.quantity;
    const nets = Array.isArray(d.networks) ? d.networks : [];
    for (const id of nets) {
      if (!ids.has(id)) errors.push(`${model.label} points at a network that does not exist.`);
    }
    if (!isGateway(d.category)) {
      if (nets.length !== 1) {
        errors.push(`${model.label} must belong to exactly one LAN.`);
      } else {
        const net = networks.find((n) => n.id === nets[0]);
        if (net && net.type !== 'LAN') {
          errors.push(`${model.label} cannot sit on the WAN "${net.name}". WAN links connect routers, layer 3 switches and firewalls.`);
        }
      }
    } else if (nets.length === 0) {
      errors.push(`${model.label} needs at least one network.`);
    }
  }
  if (total > MAX_TOTAL) errors.push(`At most ${MAX_TOTAL} devices are supported.`);
  return errors;
}

/** Whole pipeline step 1: validate, place devices, cable them, address them, route them. */
export function buildDesign(project: Project): Design {
  try {
    return build(project);
  } catch (err) {
    const text = err instanceof BuildError ? err.message : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
    return emptyDesign(project, [{ level: 'error', text }]);
  }
}

function build(project: Project): Design {
  const errors = validate(project);
  if (errors.length > 0) {
    return emptyDesign(project, errors.map((text) => ({ level: 'error' as const, text })));
  }
  const messages: Message[] = [];
  const base = parseBase(project.baseBlock);
  const growth = Math.max(0, Math.min(200, project.growthPercent ?? 25));
  const networks = project.networks.map((n) => ({ ...n, name: n.name.trim() }));
  const lans = networks.filter((n) => n.type === 'LAN');
  const wans = networks.filter((n) => n.type === 'WAN');
  const vlanOf = new Map(lans.map((n, i) => [n.id, (i + 1) * 10]));

  // ---- 1. expand quantities into individual devices
  const counters = new Map<Category, number>();
  const insts: Inst[] = [];
  const nameOf = (cat: Category): string => {
    const n = (counters.get(cat) ?? 0) + 1;
    counters.set(cat, n);
    return `${PREFIX[cat]}${n}`;
  };
  const addInst = (cat: Category, modelId: string, nets: string[], extra: Partial<PlacedDevice> = {}, name?: string): Inst => {
    const model = getModel(modelId);
    if (!model) throw new BuildError(`Unknown model ${modelId}`);
    const dev: PlacedDevice = {
      id: name ?? nameOf(cat),
      name: name ?? '',
      category: cat,
      model: model.id,
      ptName: model.ptName,
      networkIds: nets,
      ...extra,
    };
    dev.name = dev.id;
    const inst: Inst = { dev, model, used: new Set(), serialUsed: 0 };
    insts.push(inst);
    return inst;
  };
  for (const d of project.devices) {
    for (let i = 0; i < d.quantity; i += 1) {
      const nets = isGateway(d.category) ? [...new Set(d.networks)] : [d.networks[0]];
      addInst(d.category, d.model, nets);
    }
  }
  // Auto-added switches must not reuse names of user switches: counters already cover that.

  const links: Link[] = [];
  const gatewayPortOfLan = new Map<string, { inst: Inst; port: string }>();
  const connect = (a: Inst, ap: string, b: Inst, bp: string, networkId: string, kind: Link['kind'], serial = false, dce?: string): void => {
    links.push({
      id: `L${links.length + 1}`,
      from: { device: a.dev.name, port: ap },
      to: { device: b.dev.name, port: bp },
      cable: cableFor(a.dev.category, b.dev.category, serial),
      networkId,
      kind,
      dce,
    });
  };

  // ---- 2. LAN wiring
  for (const lan of lans) {
    const members = insts.filter((i) => i.dev.networkIds.includes(lan.id));
    const gws = members.filter((i) => isGateway(i.dev.category));
    if (gws.length > 1) {
      throw new BuildError(
        `LAN "${lan.name}" has more than one gateway (${gws.map((g) => g.dev.name).join(', ')}). Give each LAN one gateway and join routers with a WAN link.`,
      );
    }
    const gw = gws[0];
    const switches = members.filter((i) => i.dev.category === 'switch' && i.dev.networkIds[0] === lan.id);
    const endpoints = members.filter((i) => isEndDevice(i.dev.category) && i.dev.networkIds[0] === lan.id);
    const gwIsL3 = gw?.dev.category === 'l3switch';
    const vlan = vlanOf.get(lan.id) ?? 10;
    if (!gw) {
      messages.push({
        level: 'warning',
        text: `LAN "${lan.name}" has no gateway (router, layer 3 switch or firewall). Its hosts can talk to each other but not to other networks.`,
      });
    }

    // How many ports are left for hosts if we use these hubs?
    const hubModelFor = (list: Inst[]): number => {
      let cap = 0;
      list.forEach((s, idx) => {
        let reserved = 0;
        if (!gwIsL3) {
          if (idx === 0 && gw) reserved += 1; // uplink to router
          if (idx > 0) reserved += 1; // uplink to first switch
          if (idx === 0) reserved += Math.max(0, list.length - 1); // children
        } else {
          reserved += 1; // uplink to layer 3 switch
        }
        cap += Math.max(0, s.model.ports.length - reserved);
      });
      return cap;
    };
    const lastSwitch = switches[switches.length - 1];
    const autoModel = lastSwitch ? lastSwitch.model.id : DEFAULT_SWITCH;
    const sw = [...switches];
    const l3Cap = gwIsL3 && gw ? freePorts(gw) : 0;
    // Layer 3 gateway: every L2 switch takes one of its ports; hosts can also plug straight in.
    const capacity = (): number => (gwIsL3 ? l3Cap - sw.length + hubModelFor(sw) : hubModelFor(sw));
    if (endpoints.length > 0 && sw.length === 0 && !gwIsL3) {
      const inst = addInst('switch', DEFAULT_SWITCH, [lan.id], { auto: true, autoReason: `No switch was given for LAN "${lan.name}", so one was added.` });
      sw.push(inst);
    }
    let guard = 0;
    while (endpoints.length > capacity() && guard < 100) {
      const inst = addInst('switch', autoModel, [lan.id], {
        auto: true,
        autoReason: `The switches in LAN "${lan.name}" ran out of ports for ${endpoints.length} end devices, so another switch was added.`,
      });
      sw.push(inst);
      guard += 1;
    }
    for (const s of sw) s.dev.vlanId = vlan;
    for (const s of sw.filter((x) => x.dev.auto)) {
      messages.push({ level: 'info', text: `${s.dev.name} (${s.model.label}) was added automatically. ${s.dev.autoReason}` });
    }

    // uplinks first so access ports never collide with them
    const root: Inst | undefined = gwIsL3 ? gw : sw[0];
    if (gw && !gwIsL3) {
      const gp = takePort(gw, 'first');
      gatewayPortOfLan.set(lan.id, { inst: gw, port: gp });
      if (sw[0]) {
        connect(gw, gp, sw[0], takePort(sw[0], 'last'), lan.id, 'uplink');
      }
    }
    if (gw && gwIsL3) {
      for (const s of sw) {
        connect(gw, takePort(gw, 'first'), s, takePort(s, 'last'), lan.id, 'uplink');
      }
    } else if (sw.length > 1 && root) {
      for (const s of sw.slice(1)) {
        // Extra switches uplink straight to the gateway while it has free ports (the PT-style
        // star a student draws by hand); only chain to the first switch when the gateway is full.
        const hub = gw && freePorts(gw) > 0 ? gw : root;
        connect(hub, takePort(hub, hub === gw ? 'first' : 'last'), s, takePort(s, 'last'), lan.id, 'uplink');
      }
    }
    const hubs: Inst[] = gwIsL3 && gw ? [gw, ...sw] : sw;
    let h = 0;
    for (const e of endpoints) {
      // Spread end devices over the hubs round-robin, so with two switches each PC sits under
      // its own switch - the picture a student draws by hand in Packet Tracer.
      let tries = 0;
      while (tries < hubs.length && freePorts(hubs[h]) === 0) {
        h = (h + 1) % hubs.length;
        tries += 1;
      }
      const hub = hubs[h];
      if (!hub || freePorts(hub) === 0) throw new BuildError(`Could not find a free switch port for ${e.dev.name} in LAN "${lan.name}".`);
      const ep = takePort(e, 'first');
      connect(e, ep, hub, takePort(hub, 'first'), lan.id, 'access');
      h = (h + 1) % hubs.length;
    }
  }

  // ---- 3. WAN wiring
  const ispOf = new Map<string, Inst>();
  let ispCount = 0;
  for (const wan of wans) {
    let members = insts.filter((i) => i.dev.networkIds.includes(wan.id) && isGateway(i.dev.category));
    if (members.length === 0) {
      messages.push({ level: 'warning', text: `WAN "${wan.name}" has no devices and was ignored.` });
      continue;
    }
    if (members.length > 2) {
      throw new BuildError(`WAN "${wan.name}" joins ${members.length} devices. A WAN here is a point-to-point link between two devices (or one device and the internet). Add more WANs.`);
    }
    const serial = wan.medium === 'serial';
    if (members.length === 1) {
      const edge = members[0];
      if (edge.dev.category === 'l3switch') {
        throw new BuildError(`WAN "${wan.name}" is the internet link, which needs a router or firewall. A layer 3 switch cannot be the edge here.`);
      }
      ispCount += 1;
      const isp = addInst('router', DEFAULT_ISP, [wan.id], { auto: true, autoReason: `Stands in for your internet provider on WAN "${wan.name}".` }, ispCount === 1 ? 'ISP' : `ISP${ispCount}`);
      ispOf.set(wan.id, isp);
      members = [edge, isp];
      messages.push({ level: 'info', text: `${isp.dev.name} (Cisco ${DEFAULT_ISP}) was added as a stand-in for the internet on WAN "${wan.name}".` });
    }
    const [a, b] = members;
    if (serial) {
      for (const m of [a, b]) {
        if (!m.model.serial) {
          throw new BuildError(`WAN "${wan.name}" is serial, but ${m.dev.name} (${m.model.label}) has no serial support. Use a router model with serial modules or switch the WAN to Ethernet.`);
        }
      }
    }
    const ap = serial ? takePort(a, 'serial') : takePort(a, a.dev.category === 'l3switch' ? 'last' : 'first');
    const bp = serial ? takePort(b, 'serial') : takePort(b, b.dev.category === 'l3switch' ? 'last' : 'first');
    const dce = serial ? (ispOf.has(wan.id) ? ispOf.get(wan.id)!.dev.name : a.dev.name) : undefined;
    connect(a, ap, b, bp, wan.id, 'wan', serial, dce);
  }

  // ---- 4. addressing
  interface Need {
    net: NetworkInput;
    required: number;
    prefix: number;
  }
  const needs: Need[] = [];
  const hasGateway = (lanId: string): Inst | undefined => insts.find((i) => isGateway(i.dev.category) && i.dev.networkIds.includes(lanId));
  for (const net of networks) {
    const wanUsed = net.type === 'WAN' && links.some((l) => l.networkId === net.id);
    if (net.type === 'WAN') {
      if (wanUsed) needs.push({ net, required: 2, prefix: 30 });
      continue;
    }
    const members = insts.filter((i) => i.dev.networkIds.includes(net.id));
    const count = members.length; // gateway + switches + endpoints
    const required = Math.max(2, Math.ceil(count * (1 + growth / 100)));
    needs.push({ net, required, prefix: prefixForHosts(required) });
  }
  const baseStart = ipToInt(base.network);
  const baseSize = Math.pow(2, 32 - base.prefix);
  let cursor = baseStart;
  const order = [...needs].sort((x, y) => x.prefix - y.prefix || needs.indexOf(x) - needs.indexOf(y));
  const placed = new Map<string, Subnet>();
  for (const need of order) {
    const size = Math.pow(2, 32 - need.prefix);
    cursor = Math.ceil(cursor / size) * size;
    if (cursor + size > baseStart + baseSize) {
      throw new BuildError(
        `The base block ${project.baseBlock} is too small for this design. Network "${need.net.name}" needs a /${need.prefix} and there is no room left. Use a larger block such as 10.0.0.0/16.`,
      );
    }
    const info = subnetInfo(intToIp(cursor), need.prefix);
    placed.set(need.net.id, {
      networkId: need.net.id,
      name: need.net.name,
      type: need.net.type,
      network: info.network,
      prefix: info.prefix,
      mask: info.mask,
      wildcard: info.wildcard,
      gateway: null,
      firstHost: info.firstHost,
      lastHost: info.lastHost,
      broadcast: info.broadcast,
      usableHosts: info.usableHosts,
      requiredHosts: need.required,
      vlanId: need.net.type === 'LAN' ? vlanOf.get(need.net.id) : undefined,
    });
    cursor += size;
  }
  const subnets: Subnet[] = networks.filter((n) => placed.has(n.id)).map((n) => placed.get(n.id)!);
  const addresses: Address[] = [];
  const addrOf = (device: string, netId: string): Address | undefined =>
    addresses.find((a) => a.device === device && a.networkId === netId);

  for (const net of lans) {
    const sn = placed.get(net.id)!;
    let next = ipToInt(sn.firstHost);
    const take = (): string => {
      const ip = intToIp(next);
      next += 1;
      return ip;
    };
    const gw = hasGateway(net.id);
    const members = insts.filter((i) => i.dev.networkIds.includes(net.id));
    let dhcp = net.dhcp !== false;
    if (dhcp && !gw) dhcp = false;
    if (dhcp && gw?.dev.category === 'firewall') {
      dhcp = false;
      messages.push({ level: 'warning', text: `LAN "${net.name}" is served by a firewall, so DHCP was replaced by static addresses. Configure DHCP on a router or layer 3 switch if you need it.` });
    }
    if (gw) {
      const gp = gw.dev.category === 'l3switch' ? `Vlan${sn.vlanId}` : gatewayPortOfLan.get(net.id)?.port;
      const ip = take();
      sn.gateway = ip;
      addresses.push({ device: gw.dev.name, networkId: net.id, ip, mask: sn.mask, mode: 'gateway', port: gp });
    }
    for (const s of members.filter((i) => i.dev.category === 'switch')) {
      addresses.push({ device: s.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'mgmt', port: `Vlan${sn.vlanId}` });
    }
    for (const cat of STATIC_ORDER) {
      for (const e of members.filter((i) => i.dev.category === cat)) {
        addresses.push({ device: e.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static' });
      }
    }
    const clients = members.filter((i) => i.dev.category === 'pc' || i.dev.category === 'laptop');
    if (dhcp) {
      if (clients.length > 0) {
        sn.dhcpRange = { first: intToIp(next), last: sn.lastHost };
      }
      for (const c of clients) {
        addresses.push({ device: c.dev.name, networkId: net.id, ip: '', mask: sn.mask, mode: 'dhcp' });
      }
    } else {
      for (const c of clients) {
        addresses.push({ device: c.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static' });
      }
    }
  }
  for (const wan of wans) {
    const sn = placed.get(wan.id);
    if (!sn) continue;
    const link = links.find((l) => l.networkId === wan.id);
    if (!link) continue;
    addresses.push({ device: link.from.device, networkId: wan.id, ip: sn.firstHost, mask: sn.mask, mode: 'wan', port: link.from.port });
    addresses.push({ device: link.to.device, networkId: wan.id, ip: sn.lastHost, mask: sn.mask, mode: 'wan', port: link.to.port });
  }

  // ---- 5. routing (static)
  const gateways = insts.filter((i) => isGateway(i.dev.category));
  const adj = new Map<string, { peer: string; peerIp: string; wanId: string }[]>();
  for (const g of gateways) adj.set(g.dev.name, []);
  const ispNames = new Set([...ispOf.values()].map((i) => i.dev.name));
  for (const wan of wans) {
    const link = links.find((l) => l.networkId === wan.id);
    if (!link) continue;
    if (ispNames.has(link.from.device) || ispNames.has(link.to.device)) continue;
    const a = addrOf(link.from.device, wan.id)!;
    const b = addrOf(link.to.device, wan.id)!;
    adj.get(link.from.device)?.push({ peer: link.to.device, peerIp: b.ip, wanId: wan.id });
    adj.get(link.to.device)?.push({ peer: link.from.device, peerIp: a.ip, wanId: wan.id });
  }
  const directNets = (dev: string): Set<string> => {
    const s = new Set<string>();
    for (const a of addresses) if (a.device === dev && (a.mode === 'gateway' || a.mode === 'wan')) s.add(a.networkId);
    return s;
  };
  /** BFS from a gateway: for every other gateway, the first-hop neighbour (name and ip) and hop count. */
  const firstHops = (from: string): Map<string, { ip: string; hops: number }> => {
    const out = new Map<string, { ip: string; hops: number }>();
    const queue: { name: string; ip: string; hops: number }[] = [];
    for (const n of adj.get(from) ?? []) {
      if (!out.has(n.peer)) {
        out.set(n.peer, { ip: n.peerIp, hops: 1 });
        queue.push({ name: n.peer, ip: n.peerIp, hops: 1 });
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const n of adj.get(cur.name) ?? []) {
        if (n.peer === from || out.has(n.peer)) continue;
        out.set(n.peer, { ip: cur.ip, hops: cur.hops + 1 });
        queue.push({ name: n.peer, ip: cur.ip, hops: cur.hops + 1 });
      }
    }
    return out;
  };
  const routes: Route[] = [];
  const edgeOf = new Map<string, { ispName: string; ispIp: string }>();
  for (const [wanId, isp] of ispOf) {
    const link = links.find((l) => l.networkId === wanId)!;
    const edgeName = link.from.device === isp.dev.name ? link.to.device : link.from.device;
    const ispAddr = addrOf(isp.dev.name, wanId)!;
    edgeOf.set(edgeName, { ispName: isp.dev.name, ispIp: ispAddr.ip });
  }
  const hopsOf = new Map<string, Map<string, { ip: string; hops: number }>>();
  for (const g of gateways) if (!ispNames.has(g.dev.name)) hopsOf.set(g.dev.name, firstHops(g.dev.name));
  for (const g of gateways) {
    if (ispNames.has(g.dev.name)) continue;
    const hops = hopsOf.get(g.dev.name)!;
    const mine = directNets(g.dev.name);
    for (const sn of subnets) {
      if (mine.has(sn.networkId)) continue;
      const owners = gateways.filter((o) => !ispNames.has(o.dev.name) && directNets(o.dev.name).has(sn.networkId));
      let best: { ip: string; hops: number; owner: string } | undefined;
      for (const o of owners) {
        const h = hops.get(o.dev.name);
        if (h && (!best || h.hops < best.hops)) best = { ...h, owner: o.dev.name };
      }
      if (best) {
        routes.push({
          device: g.dev.name,
          destination: sn.network,
          mask: sn.mask,
          nextHop: best.ip,
          why: `Reach ${sn.name} (${sn.network}/${sn.prefix}), which sits behind ${best.owner}.`,
        });
      }
    }
    const edge = edgeOf.get(g.dev.name);
    if (edge) {
      routes.push({ device: g.dev.name, destination: '0.0.0.0', mask: '0.0.0.0', nextHop: edge.ispIp, why: `Send everything else to the internet through ${edge.ispName}.` });
    } else if (edgeOf.size > 0) {
      let best: { ip: string; hops: number; edge: string } | undefined;
      for (const e of edgeOf.keys()) {
        const h = hops.get(e);
        if (h && (!best || h.hops < best.hops)) best = { ...h, edge: e };
      }
      if (best) {
        routes.push({ device: g.dev.name, destination: '0.0.0.0', mask: '0.0.0.0', nextHop: best.ip, why: `Send everything else toward the internet edge ${best.edge}.` });
      }
    }
  }

  const design: Design = {
    project,
    networks,
    devices: insts.map((i) => i.dev),
    links,
    subnets,
    addresses,
    routes,
    hardware: [],
    messages,
  };
  design.hardware = recommendHardware(design, insts);

  const used = subnets.reduce((n, s) => n + Math.pow(2, 32 - s.prefix), 0);
  if (used / baseSize > 0.85) {
    messages.push({ level: 'warning', text: `${Math.round((used / baseSize) * 100)}% of ${project.baseBlock} is used. Little room is left for new networks.` });
  }
  messages.push({ level: 'info', text: `Each LAN has ${growth}% growth room on top of its devices. WAN links use /30 subnets.` });
  messages.push({ level: 'info', text: 'Routing is static: the tool computes a route for every network and a default route toward the internet.' });
  messages.push({ level: 'info', text: 'Generated configurations are templates. Paste them into Packet Tracer and check each ping before relying on them.' });
  return design;
}
