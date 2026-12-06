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
  WanMedium,
  WirelessLink,
} from '../types/project';
import { cableFor, CATEGORY_LABELS, getModel, isEndDevice, isGateway } from './catalog';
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
  ipphone: 'PH',
  ap: 'AP',
  camera: 'CAM',
  sensor: 'SNS',
  smartphone: 'SPH',
  tablet: 'TAB',
  other: 'DEV',
};

const MAX_QUANTITY = 500;
const WIRELESS = new Set<Category>(['smartphone', 'tablet']);
const MAX_TOTAL = 1000;
const DEFAULT_SWITCH = '2960-24TT';
const DEFAULT_ISP = '2911';
/** Fixed order in which static addresses are handed out inside a LAN. */
const STATIC_ORDER: Category[] = ['server', 'printer', 'ap', 'camera', 'sensor', 'ipphone', 'smartphone', 'tablet', 'other'];

import { applyManualLinks } from './manual';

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

export interface RowError {
  text: string;
  /** Device row the message belongs to, when there is one. */
  deviceId?: string;
}

/**
 * Beginner inference when no networks exist at all: every router (or layer 3 switch, or
 * firewall) is the head of its own LAN. Switches and end devices are spread over the LANs
 * round-robin. The routers are then linked to each other: one-to-one /30 WAN links in a star
 * around the router with the most ports when every router can carry the cables, otherwise a
 * small meeting-point switch (a "core" LAN), because a two-port router cannot head a LAN and
 * also carry two router cables.
 */
function inferRouterLans(
  networks: NetworkInput[],
  devices: Project['devices'],
  notes: string[],
): { networks: NetworkInput[]; devices: Project['devices'] } | null {
  const gates: Project['devices'] = [];
  const switchRows: Project['devices'] = [];
  const endRows: Project['devices'] = [];
  let uid = 0;
  for (const d of devices) {
    const q = Number.isInteger(d.quantity) ? Math.max(0, Math.min(MAX_QUANTITY, d.quantity)) : 1;
    for (let i = 0; i < q; i += 1) {
      uid += 1;
      const one = { ...d, id: `${d.id}~${uid}`, quantity: 1, networks: [] as string[] };
      if (isGateway(d.category)) gates.push(one);
      else if (d.category === 'switch') switchRows.push(one);
      else endRows.push(one);
    }
  }
  const G = gates.length;
  if (gates.some((g) => (getModel(g.model)?.ports.length ?? 0) < 2)) return null;
  const usedIds = new Set(networks.map((n) => n.id));
  let seq = 1;
  const newId = (): string => {
    while (usedIds.has(`n${seq}`)) seq += 1;
    const id = `n${seq}`;
    usedIds.add(id);
    return id;
  };
  const lanIds = gates.map((_, i) => {
    const id = newId();
    networks.push({ id, name: `LAN ${i + 1}`, type: 'LAN', dhcp: false });
    return id;
  });
  const model = (d: Project['devices'][number]) => getModel(d.model);
  const ethCap = (d: Project['devices'][number]): number => Math.max(0, (model(d)?.ports.length ?? 0) - 1); // one port heads the LAN
  const serCap = (d: Project['devices'][number]): number => model(d)?.serial?.ports.length ?? 0;
  // Chain of routers, best-equipped router in the middle (R2 - R1 - R3): a chain keeps every
  // link a short horizontal line in the drawing and needs at most two router ports per router.
  const byCap = [...gates].sort((a, b) => ethCap(b) + serCap(b) - (ethCap(a) + serCap(a)));
  const order: Project['devices'] = [];
  byCap.forEach((g, k) => (k % 2 === 0 ? order.push(g) : order.unshift(g)));
  const degree = (idx: number): number => (idx > 0 ? 1 : 0) + (idx < order.length - 1 ? 1 : 0);
  const ethOk = order.every((g, k) => degree(k) <= ethCap(g));
  const serOk = order.every((g, k) => degree(k) <= serCap(g));
  const medium: WanMedium | null = ethOk ? 'ethernet' : serOk ? 'serial' : null;
  if (medium === null) return null;
  gates.forEach((g, i) => {
    g.networks = [lanIds[i]];
  });
  for (let k = 0; k + 1 < order.length; k += 1) {
    const wid = newId();
    networks.push({ id: wid, name: `WAN ${k + 1}`, type: 'WAN', medium });
    order[k].networks.push(wid);
    order[k + 1].networks.push(wid);
  }
  notes.push(
    `Every router is the head of its own LAN (LAN 1 to LAN ${G}) with its own switches below it. The routers are linked directly in a row (${order.map((_, k) => `R${gates.indexOf(order[k]) + 1}`).join(' - ')}) with /30 ${medium === 'serial' ? 'serial' : 'Gigabit'} links.${medium === 'serial' ? ' Their Gigabit ports are used by the LANs, so each router gets a serial module (see the Devices to buy tab).' : ''}`,
  );
  // Switches go to the routers in turn (R1, R2, R3, R1, ...), so the first router - the head of
  // the design - takes the odd one out. End devices are grouped by type and filled into the
  // switches in order, a fair share each (2 per switch when the numbers allow), so the two
  // printers share one switch and the PCs share another.
  const ENDS: Category[] = ['pc', 'laptop', 'server', 'printer', 'ipphone', 'ap', 'camera', 'sensor', 'smartphone', 'tablet', 'other'];
  endRows.sort((a, b) => ENDS.indexOf(a.category) - ENDS.indexOf(b.category));
  switchRows.forEach((sw, k) => {
    sw.networks = [lanIds[k % G]];
  });
  const chunk = switchRows.length > 0 ? Math.max(1, Math.ceil(endRows.length / switchRows.length)) : 0;
  endRows.forEach((e, k) => {
    e.networks = chunk > 0 ? [switchRows[Math.min(switchRows.length - 1, Math.floor(k / chunk))].networks[0]] : [lanIds[k % G]];
  });
  return { networks, devices: [...gates, ...switchRows, ...endRows] };
}

/**
 * Beginner safety net: nobody should have to think about network membership. Devices with no
 * network are placed in the first LAN (round-robin for gateways), and a project with no LAN
 * at all gets one called "My LAN". Returns the normalized input plus plain-language notes.
 */
function normalize(project: Project): { networks: NetworkInput[]; devices: Project['devices']; notes: string[] } {
  const notes: string[] = [];
  const networks = (Array.isArray(project.networks) ? project.networks : []).map((n) => ({ ...n }));
  const devices = (Array.isArray(project.devices) ? project.devices : []).map((d) => ({ ...d, networks: Array.isArray(d.networks) ? [...d.networks] : [] }));
  let lans = networks.filter((n) => n.type === 'LAN');
  if (lans.length === 0 && devices.length > 0) {
    const gateCount = devices.reduce((n, d) => n + (isGateway(d.category) && Number.isInteger(d.quantity) ? Math.max(0, d.quantity) : 0), 0);
    if (gateCount >= 2) {
      const inferred = inferRouterLans(networks, devices, notes);
      if (inferred) return { networks: inferred.networks, devices: inferred.devices, notes };
    }
    let n = networks.length + 1;
    while (networks.some((x) => x.id === `n${n}`)) n += 1;
    const lan: NetworkInput = { id: `n${n}`, name: 'My LAN', type: 'LAN', dhcp: false };
    networks.push(lan);
    lans = [lan];
    notes.push('Everything was placed in one LAN called "My LAN". Add more networks under Advanced options if you ever need separate places.');
  }
  const ids = new Set(networks.map((n) => n.id));
  let assigned = 0;
  let gwCount = 0;
  for (const d of devices) {
    d.networks = d.networks.filter((id) => ids.has(id));
    if (d.networks.length > 0) continue;
    if (lans.length === 0) continue;
    if (isGateway(d.category)) {
      d.networks = [lans[gwCount % lans.length].id];
      gwCount += 1;
    } else {
      d.networks = [lans[0].id];
    }
    assigned += 1;
  }
  if (assigned > 0 && notes.length === 0 && lans.length === 1) {
    notes.push(`Every device was placed in "${lans[0].name}" automatically.`);
  }
  return { networks, devices, notes };
}

function validate(project: Project): RowError[] {
  const errors: RowError[] = [];
  if (!project || typeof project !== 'object') return [{ text: 'No project given.' }];
  const networks = Array.isArray(project.networks) ? project.networks : [];
  const devices = Array.isArray(project.devices) ? project.devices : [];
  if (devices.length === 0) errors.push({ text: 'Add at least one device.' });
  const ids = new Set<string>();
  for (const n of networks) {
    if (ids.has(n.id)) errors.push({ text: `Network id "${n.id}" is used twice.` });
    ids.add(n.id);
    if (!n.name || n.name.trim() === '') errors.push({ text: 'Every network needs a name.' });
    if (n.type !== 'LAN' && n.type !== 'WAN') errors.push({ text: `Network "${n.name}" must be LAN or WAN.` });
  }
  const names = networks.map((n) => n.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) errors.push({ text: 'Network names must be different from each other.' });
  let total = 0;
  for (const d of devices) {
    const model = getModel(d.model);
    if (!model) {
      errors.push({ text: 'This device model is not in the Packet Tracer list. Pick another model.', deviceId: d.id });
      continue;
    }
    if (model.category !== d.category) {
      errors.push({ text: `${model.label} is not a ${CATEGORY_LABELS[d.category]}. Pick a matching model.`, deviceId: d.id });
      continue;
    }
    if (!Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > MAX_QUANTITY) {
      errors.push({ text: `${model.label}: how many must be a whole number from 1 to ${MAX_QUANTITY}.`, deviceId: d.id });
      continue;
    }
    total += d.quantity;
    const nets = Array.isArray(d.networks) ? d.networks : [];
    for (const id of nets) {
      if (!ids.has(id)) errors.push({ text: `${model.label} points at a network that does not exist.`, deviceId: d.id });
    }
    if (!isGateway(d.category)) {
      if (nets.length > 1) {
        errors.push({ text: `${model.label} can sit in one LAN only. Keep one network ticked.`, deviceId: d.id });
      } else if (nets.length === 1) {
        const net = networks.find((n) => n.id === nets[0]);
        if (net && net.type !== 'LAN') {
          errors.push({
            text: `${model.label} can't plug into the WAN "${net.name}". WAN links only join routers, layer 3 switches and firewalls. Move it to a LAN.`,
            deviceId: d.id,
          });
        }
      }
    }
  }
  if (total > MAX_TOTAL) errors.push({ text: `At most ${MAX_TOTAL} devices are supported.` });
  return errors;
}

/** Whole pipeline step 1: validate, place devices, cable them, address them, route them. */
export function buildDesign(project: Project): Design {
  try {
    return applyManualLinks(build(project));
  } catch (err) {
    const text = err instanceof BuildError ? err.message : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
    return emptyDesign(project, [{ level: 'error', text }]);
  }
}

function build(rawProject: Project): Design {
  const { networks: normNets, devices: normDevs, notes } = normalize(rawProject);
  const project: Project = { ...rawProject, networks: normNets, devices: normDevs };
  const errors = validate(project);
  if (errors.length > 0) {
    const design = emptyDesign(project, errors.map((e) => ({ level: 'error' as const, text: e.text, deviceId: e.deviceId })));
    design.project = project;
    return design;
  }
  const messages: Message[] = notes.map((text) => ({ level: 'info' as const, text }));
  const base = parseBase(project.baseBlock);
  const growth = Math.max(0, Math.min(200, project.growthPercent ?? 25));
  const networks = project.networks.map((n) => ({ ...n, name: n.name.trim() }));
  const lans = networks.filter((n) => n.type === 'LAN');
  const wans = networks.filter((n) => n.type === 'WAN');
  const vlanOf = new Map(lans.map((n, i) => [n.id, (i + 1) * 10]));

  const counters = new Map<Category, number>();
  const insts: Inst[] = [];
  const wireless: WirelessLink[] = [];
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

  /** Gateways past the first in a LAN: wired like end devices, given a static address. */
  // Keyed by device and LAN: one router can be the spare gateway in more than one LAN, and each
  // of those ports needs its own address.
  const demotedPorts = new Map<string, string>();
  const demotedDevices = new Set<string>();
  for (const lan of lans) {
    const members = insts.filter((i) => i.dev.networkIds.includes(lan.id));
    if (lan.core) {
      // Meeting-point LAN: only routers sit here. One auto switch joins them, one cable each.
      const routers = members.filter((i) => isGateway(i.dev.category));
      if (routers.length > 0) {
        const core = addInst('switch', DEFAULT_SWITCH, [lan.id], {
          auto: true,
          autoReason: 'A meeting-point switch that links the routers together.',
        });
        core.dev.vlanId = vlanOf.get(lan.id) ?? 10;
        messages.push({
          level: 'info',
          text: `${core.dev.name} (${core.model.label}) was added automatically: each router heads its own LAN and has no port left for router-to-router cables, so the routers meet at this switch.`,
        });
        for (const r of routers) {
          connect(r, takePort(r, 'first'), core, takePort(core, 'first'), lan.id, 'access');
        }
      }
      continue;
    }
    const gws = members.filter((i) => isGateway(i.dev.category));
    const gw = gws[0];
    const extras = gws.slice(1);
    if (extras.length > 0) {
      messages.push({
        level: 'info',
        text: `LAN "${lan.name}" has ${gws.length} routers or firewalls. ${gw!.dev.name} is the gateway; ${extras.map((x) => x.dev.name).join(', ')} ${extras.length === 1 ? 'plugs' : 'plug'} into the LAN like ordinary devices.`,
      });
    }
    const switches = members.filter((i) => i.dev.category === 'switch' && i.dev.networkIds[0] === lan.id);
    const wirelessEnds = members.filter((i) => WIRELESS.has(i.dev.category) && i.dev.networkIds[0] === lan.id);
    const endpoints = members.filter((i) => isEndDevice(i.dev.category) && !WIRELESS.has(i.dev.category) && i.dev.networkIds[0] === lan.id);
    const aps = endpoints.filter((i) => i.dev.category === 'ap');
    // An access point is never required: with no AP, phones and tablets use the home gateway's Wi-Fi if the LAN has one.
    const gwIsL3 = gw?.dev.category === 'l3switch';
    const vlan = vlanOf.get(lan.id) ?? 10;
    if (!gw) {
      messages.push({
        level: 'warning',
        text: `LAN "${lan.name}" has no gateway (router, layer 3 switch or firewall). Its hosts can talk to each other but not to other networks.`,
      });
    }

    // How many ports are left for hosts if we use these hubs? Mirrors the wiring below:
    // every switch gives up one port for its uplink, and with no gateway (or a full one)
    // the first switch also gives up ports for the switches chained under it. Two ports per
    // switch are kept aside as a safety margin so the wiring never paints itself into a corner.
    const hubModelFor = (list: Inst[]): number => {
      let cap = 0;
      list.forEach((s, idx) => {
        let reserved: number;
        if (gwIsL3) {
          reserved = 1;
        } else if (gw) {
          reserved = 1; // uplink to the gateway
          // The other switches in the LAN chain off the first one, so it gives up a port each.
          if (idx === 0) reserved += Math.max(0, list.length - 1);
        } else {
          reserved = idx === 0 ? Math.max(0, list.length - 1) : 1;
        }
        reserved += 1; // margin
        cap += Math.max(0, s.model.ports.length - reserved);
      });
      return cap;
    };
    const lastSwitch = switches[switches.length - 1];
    const autoModel = lastSwitch && lastSwitch.model.ports.length >= 8 ? lastSwitch.model.id : DEFAULT_SWITCH;
    const sw = [...switches];
    const l3Cap = gwIsL3 && gw ? freePorts(gw) : 0;
    // Layer 3 gateway: every L2 switch takes one of its ports; hosts can also plug straight in.
    const capacity = (): number => (gwIsL3 ? l3Cap - sw.length + hubModelFor(sw) : hubModelFor(sw));
    if (endpoints.length + extras.length > 0 && sw.length === 0 && !gwIsL3) {
      const inst = addInst('switch', DEFAULT_SWITCH, [lan.id], { auto: true, autoReason: `No switch was given for LAN "${lan.name}", so one was added.` });
      sw.push(inst);
    }
    let guard = 0;
    while (endpoints.length + extras.length > capacity() && guard < 100) {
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
    // keep one port per other network the gateway heads (router links) free of switch uplinks
    // ...and one per other LAN the gateway heads that is not wired yet (its own first port is taken later)
    const reserveGw = gw
      ? Math.max(
          0,
          gw.dev.networkIds.filter((x) => {
            if (x === lan.id) return false;
            const n = networks.find((y) => y.id === x);
            if (!n) return false;
            if (n.type === 'WAN') return n.medium !== 'serial';
            return !gatewayPortOfLan.has(x);
          }).length,
        )
      : 0;
    if (gw && gwIsL3) {
      for (const s of sw) {
        // Star to the layer 3 switch while it has ports; otherwise hang the switch under a
        // sibling that still has one free.
        let hub: Inst | undefined = freePorts(gw) > reserveGw ? gw : undefined;
        if (!hub) hub = sw.find((x) => x !== s && freePorts(x) > 0);
        if (!hub) throw new BuildError(`Could not find a free port to link ${s.dev.name} in LAN "${lan.name}".`);
        connect(hub, takePort(hub, hub === gw ? 'first' : 'last'), s, takePort(s, 'last'), lan.id, 'uplink');
      }
    } else if (sw.length > 1 && root) {
      for (const s of sw.slice(1)) {
        // Every switch in a LAN has to stay in one layer-2 domain, because the gateway holds one
        // address for the LAN. A layer 3 switch can take each switch on its own port: they all
        // land in the same VLAN behind its one SVI. A router or firewall port holds a single
        // address, and a second port in the same subnet is not valid IOS, so the extra switches
        // chain switch to switch under the first one instead.
        let hub: Inst | undefined = gw && gwIsL3 && freePorts(gw) > reserveGw ? gw : undefined;
        if (!hub) hub = sw.find((x) => x !== s && freePorts(x) > 0);
        if (!hub) throw new BuildError(`Could not find a free port to link ${s.dev.name} in LAN "${lan.name}".`);
        connect(hub, takePort(hub, hub === gw ? 'first' : 'last'), s, takePort(s, 'last'), lan.id, 'uplink');
      }
    }
    const hubs: Inst[] = gwIsL3 && gw ? [...sw, gw] : sw;
    // Hosts belong on the access switches. The layer 3 switch's own ports are kept for
    // uplinks and take hosts only when the access switches are full (or the LAN has no
    // switch at all), which is how an engineer would wire it.
    const hostHubs = gwIsL3 && gw && sw.length > 0 ? sw.length : hubs.length;
    // Fair share per hub, filled in order: same-type devices (the list is grouped by type) end
    // up together on one switch, and with two switches and two PCs each PC sits under its own.
    const share = Math.max(1, Math.ceil(([...endpoints, ...extras].length) / Math.max(1, hostHubs)));
    let h = 0;
    let onHub = 0;
    for (const e of [...endpoints, ...extras]) {
      if (onHub >= share && h < hubs.length - 1) {
        h += 1;
        onHub = 0;
      }
      let tries = 0;
      // On a layer 3 gateway the ports reserved for its WAN uplinks are off-limits to hosts.
      const usable = (hub: Inst): number => (gwIsL3 && hub === gw ? Math.max(0, freePorts(hub) - reserveGw) : freePorts(hub));
      while (tries < hubs.length && usable(hubs[h]) === 0) {
        h = (h + 1) % hubs.length;
        onHub = 0;
        tries += 1;
      }
      const hub = hubs[h];
      if (!hub || usable(hub) === 0) throw new BuildError(`Could not find a free switch port for ${e.dev.name} in LAN "${lan.name}".`);
      const ep = takePort(e, 'first');
      connect(e, ep, hub, takePort(hub, 'first'), lan.id, 'access');
      if (isGateway(e.dev.category)) {
        demotedPorts.set(`${e.dev.name}|${lan.id}`, ep);
        demotedDevices.add(e.dev.name);
      }
      onHub += 1;
    }
    const wifiHost = aps.length > 0 ? aps : gw && gw.model.id === '819HGW' ? [gw] : [];
    if (wirelessEnds.length > 0 && wifiHost.length === 0) {
      messages.push({
        level: 'info',
        text: `LAN "${lan.name}" has ${wirelessEnds.length} smartphone or tablet and no access point or home gateway. They are listed with their addresses but are not connected in the drawing. Add an access point if you want them joined over Wi-Fi.`,
      });
    }
    wirelessEnds.forEach((w, i) => {
      if (wifiHost.length > 0) wireless.push({ device: w.dev.name, ap: wifiHost[i % wifiHost.length].dev.name, networkId: lan.id });
    });
  }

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

  for (const i of insts) {
    if (i.serialUsed > 0 && i.model.serial) {
      const n = Math.ceil(i.serialUsed / 2);
      messages.push({
        level: 'info',
        text: `Add ${n} x ${i.model.serial.module} to ${i.dev.name} (${i.model.label}) in the Physical tab: switch it off, drag the module into slot ${i.model.serial.slots.slice(0, n).join(' and ')}, switch it on. It gives the serial ports ${i.model.serial.ports.slice(0, i.serialUsed).join(', ')}.`,
      });
    }
  }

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
  /** The port a device is cabled on inside that network. A wireless client has no cable, so no port. */
  const cablePort = (device: string, netId: string): string | undefined => {
    const l = links.find((x) => x.networkId === netId && (x.from.device === device || x.to.device === device));
    return l ? (l.from.device === device ? l.from.port : l.to.port) : undefined;
  };

  for (const net of lans) {
    const sn = placed.get(net.id)!;
    let next = ipToInt(sn.firstHost);
    const take = (): string => {
      const ip = intToIp(next);
      next += 1;
      return ip;
    };
    const gw = net.core ? undefined : hasGateway(net.id);
    const members = insts.filter((i) => i.dev.networkIds.includes(net.id));
    let dhcp = net.dhcp === true && !net.core;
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
        addresses.push({ device: e.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static', port: cablePort(e.dev.name, net.id) });
      }
    }
    for (const e of members.filter((i) => demotedPorts.has(`${i.dev.name}|${net.id}`))) {
      // Extra routers wired into the LAN get a fixed address on the port that links them in.
      addresses.push({ device: e.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static', port: demotedPorts.get(`${e.dev.name}|${net.id}`) });
    }
    if (net.core) {
      // Meeting-point LAN: every router gets a fixed address on the port facing the core switch.
      for (const r of members.filter((i) => isGateway(i.dev.category))) {
        const link = links.find((l) => l.networkId === net.id && (l.from.device === r.dev.name || l.to.device === r.dev.name));
        const port = link ? (link.from.device === r.dev.name ? link.from.port : link.to.port) : undefined;
        addresses.push({ device: r.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static', port });
      }
    }
    const clients = members.filter((i) => i.dev.category === 'pc' || i.dev.category === 'laptop');
    if (dhcp) {
      if (clients.length > 0) {
        sn.dhcpRange = { first: intToIp(next), last: sn.lastHost };
      }
      for (const c of clients) {
        addresses.push({ device: c.dev.name, networkId: net.id, ip: '', mask: sn.mask, mode: 'dhcp', port: cablePort(c.dev.name, net.id) });
      }
    } else {
      for (const c of clients) {
        addresses.push({ device: c.dev.name, networkId: net.id, ip: take(), mask: sn.mask, mode: 'static', port: cablePort(c.dev.name, net.id) });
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
  // Meeting-point LANs join every router pair through the core switch.
  for (const lan of lans.filter((n) => n.core)) {
    const routers = insts.filter((i) => isGateway(i.dev.category) && i.dev.networkIds.includes(lan.id));
    for (const a of routers) {
      for (const b of routers) {
        if (a === b) continue;
        const bAddr = addrOf(b.dev.name, lan.id);
        if (bAddr) adj.get(a.dev.name)?.push({ peer: b.dev.name, peerIp: bAddr.ip, wanId: lan.id });
      }
    }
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
  for (const g of gateways) if (!ispNames.has(g.dev.name) && !demotedDevices.has(g.dev.name)) hopsOf.set(g.dev.name, firstHops(g.dev.name));
  for (const g of gateways) {
    if (ispNames.has(g.dev.name)) continue;
    if (demotedDevices.has(g.dev.name)) {
      // A spare router wired into a LAN just needs a default route to that LAN's gateway.
      const own = addresses.find((a) => a.device === g.dev.name && a.mode === 'static');
      const sn = own ? placed.get(own.networkId) : undefined;
      if (sn?.gateway) {
        routes.push({ device: g.dev.name, destination: '0.0.0.0', mask: '0.0.0.0', nextHop: sn.gateway, why: `Send everything else to ${sn.gateway}, the gateway of ${sn.name}.` });
      }
      continue;
    }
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
    wireless,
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
