/**
 * Design -> Packet Tracer XML. Fills the token templates in public/pkt (made by
 * scripts/gen-pkt-data.py from pktlib's MIT-licensed data) with the devices, cables, addresses and
 * IOS config of a design, using plain string work so it runs the same in a browser and in tests.
 *
 * BETA: the file opens in real Packet Tracer (confirmed by the user on the office sample made the
 * same way), but behaviour of every model and config line there is not verified.
 */
import { getModel } from '../../engine/catalog';
import type { Category, DeviceConfig, Design, Link, PlacedDevice } from '../../types/project';
import { buildGraph } from '../../utils/layout';
import { zlibDecompress } from './codec';

export interface PortInfo {
  n: string;
  t: string;
  /** Switch-like port (kept for reference; the design's own cable choice is used). */
  s: boolean;
  /** Takes a cable. */
  c: boolean;
}

export interface ModelTemplate {
  device: string;
  node: string;
  parent: string;
  run: string[];
  vlans: string[];
  ports: PortInfo[];
  ios: boolean;
  kind: string;
  hasIp: boolean;
  macs: number;
}

export interface PktIndex {
  models: Record<string, string>;
  catalog: Record<string, { key: string; standIn: boolean; serialKey?: string }>;
}

export interface PktData {
  base: string;
  index: PktIndex;
  models: Record<string, ModelTemplate>;
}

/** Reads one JSON file from the template folder (fetch in the browser, fs in tests). */
export type PktLoader = (file: string) => Promise<unknown>;

function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function unpack(s: string): Promise<string> {
  return new TextDecoder().decode(await zlibDecompress(b64ToBytes(s), 'gzip'));
}

/** The browser loader: files live next to the site under pkt/. */
export function fetchLoader(baseUrl: string): PktLoader {
  return async (file) => {
    const res = await fetch(`${baseUrl}pkt/${file}`);
    if (!res.ok) throw new Error(`Could not load the Packet Tracer templates (${file}: HTTP ${res.status}).`);
    return res.json();
  };
}

/** Loads the base workspace and only the template chunks the design needs. */
export async function loadPktData(design: Design, load: PktLoader): Promise<PktData> {
  const index = (await load('index.json')) as PktIndex;
  const base = await unpack(((await load('base.json')) as { base: string }).base);
  const need = new Set<string>();
  for (const d of design.devices) {
    const e = index.catalog[d.model] ?? index.catalog[getModel(d.model)?.ptName ?? ''] ?? index.catalog[fallbackModel(d.category)];
    need.add(e.key);
    if (e.serialKey) need.add(e.serialKey);
  }
  const files = new Set([...need].map((k) => index.models[k]));
  const models: Record<string, ModelTemplate> = {};
  for (const f of files) {
    const chunk = (await load(f)) as Record<string, string>;
    for (const [k, v] of Object.entries(chunk)) {
      if (need.has(k)) models[k] = JSON.parse(await unpack(v)) as ModelTemplate;
    }
  }
  return { base, index, models };
}

function fallbackModel(c: Category): string {
  const map: Record<Category, string> = {
    router: '2911',
    switch: '2960-24TT',
    l3switch: '3560-24PS',
    firewall: '5506-X',
    pc: 'PC-PT',
    laptop: 'Laptop-PT',
    server: 'Server-PT',
    printer: 'Printer-PT',
    ipphone: '7960',
    ap: 'AccessPoint-PT',
    camera: 'WiredEndDevice-PT',
    sensor: 'WiredEndDevice-PT',
    smartphone: 'WiredEndDevice-PT',
    tablet: 'WiredEndDevice-PT',
    other: 'WiredEndDevice-PT',
  };
  return map[c];
}

// ---------------------------------------------------------------- ids

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

class Ids {
  private readonly taken = new Set<string>();
  private readonly r: () => number;
  constructor(seed: string) {
    this.r = rng(hashSeed(seed));
  }
  private uniq(make: () => string): string {
    let v = make();
    while (this.taken.has(v.toUpperCase())) v = make();
    this.taken.add(v.toUpperCase());
    return v;
  }
  private digits(n: number): string {
    let s = String(1 + Math.floor(this.r() * 9));
    while (s.length < n) s += String(Math.floor(this.r() * 10));
    return s;
  }
  addr(): string {
    return this.uniq(() => this.digits(13));
  }
  ref(): string {
    return this.uniq(() => `save-ref-id:${this.digits(19)}`);
  }
  serial(): string {
    return this.uniq(() => `PTT${this.digits(10)}`);
  }
  uuid(): string {
    const hex = (n: number): string => Array.from({ length: n }, () => Math.floor(this.r() * 16).toString(16)).join('');
    return this.uniq(() => `{${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(this.r() * 4)]}${hex(3)}-${hex(12)}}`);
  }
  mac(): string {
    return this.uniq(() => {
      const h = `0002${Array.from({ length: 8 }, () => Math.floor(this.r() * 16).toString(16)).join('')}`.toUpperCase();
      return `${h.slice(0, 4)}.${h.slice(4, 8)}.${h.slice(8, 12)}`;
    });
  }
}

/** EUI-64 link-local Packet Tracer stores for a port: 0090.0CC7.8E5A -> FE80::290:CFF:FEC7:8E5A. */
export function linkLocal(mac: string): string {
  const b = mac.replace(/\./g, '').match(/../g)!.map((x) => parseInt(x, 16));
  b[0] ^= 0x02;
  const w = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]];
  const groups: string[] = [];
  for (let i = 0; i < 8; i += 2) groups.push(((w[i] << 8) | w[i + 1]).toString(16).toUpperCase());
  return `FE80::${groups.join(':')}`;
}

export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------- IOS config merge

/** "interface range FastEthernet0/1 - 4" -> one "interface X" block per port. */
export function expandRanges(lines: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    i += 1;
    const m = /^interface range (.*\/)(\d+)(?: - (\d+))?$/i.exec(line);
    if (!m) {
      out.push(line);
      continue;
    }
    const body: string[] = [];
    while (i < lines.length && lines[i].startsWith(' ')) {
      body.push(lines[i]);
      i += 1;
    }
    const from = Number(m[2]);
    const to = m[3] ? Number(m[3]) : from;
    for (let n = from; n <= to; n += 1) out.push(`interface ${m[1]}${n}`, ...body);
  }
  return out;
}

/** What to keep from design config lines: no comments, no mode changes, no key generation. */
export function prepareConfig(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('!')) continue;
    if (/^(exit|end|conf(igure)?( t(erminal)?)?)$/i.test(line.trim())) continue;
    // The RSA key is not part of a saved config; Packet Tracer would keep the line as text.
    if (/^crypto key generate/i.test(line.trim())) continue;
    out.push(line);
  }
  return expandRanges(out);
}

const MERGEABLE = /^(interface |line |router |ip dhcp pool |ip access-list |route-map |crypto map |class-map |policy-map )/i;
const SINGLE = ['hostname ', 'enable secret ', 'enable password ', 'ip domain-name ', 'spanning-tree mode '];

function settingKind(line: string): string | null {
  const w = line.trim().split(/\s+/);
  if (w[0] === 'shutdown' || (w[0] === 'no' && w[1] === 'shutdown')) return 'shutdown';
  if ((w[0] === 'no' && w[1] === 'ip' && w[2] === 'address') || (w[0] === 'ip' && w[1] === 'address' && !w.includes('secondary'))) {
    return 'ip address';
  }
  if (['password', 'exec-timeout', 'description', 'bandwidth', 'speed', 'duplex', 'clock', 'encapsulation', 'login'].includes(w[0])) return w[0];
  if (w[0] === 'switchport' && (w[1] === 'mode' || (w[1] === 'access' && w[2] === 'vlan') || (w[1] === 'voice' && w[2] === 'vlan'))) {
    return w.slice(0, w[1] === 'mode' ? 2 : 3).join(' ');
  }
  if (w[0] === 'transport' && w[1] === 'input') return 'transport input';
  return null;
}

function key(header: string): string {
  return header.toLowerCase().split(/\s+/).join(' ');
}

interface Block {
  header: string;
  body: string[];
}

function toBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < lines.length; ) {
    const header = lines[i];
    i += 1;
    const body: string[] = [];
    while (i < lines.length && lines[i].startsWith(' ')) {
      body.push(lines[i]);
      i += 1;
    }
    out.push({ header, body });
  }
  return out;
}

/** Add `commands` to a default config the way IOS would save them. */
export function mergeConfig(base: string[], commands: string[]): string[] {
  const lines = [...base];
  const beforeEnd = (block: string[]): void => {
    const end = lines.lastIndexOf('end');
    lines.splice(end < 0 ? lines.length : end, 0, ...block, '!');
  };
  for (const { header, body } of toBlocks(commands)) {
    if (header.startsWith(' ')) continue;
    const single = SINGLE.find((s) => header.startsWith(s));
    if (single && body.length === 0) {
      const at = lines.findIndex((l) => l.startsWith(single));
      if (at >= 0) lines[at] = header;
      else beforeEnd([header]);
      continue;
    }
    let at = -1;
    if (MERGEABLE.test(header)) at = lines.findIndex((l) => !l.startsWith(' ') && key(l) === key(header));
    if (at < 0) {
      if (body.length === 0 && lines.some((l) => !l.startsWith(' ') && l.trim() === header.trim())) continue;
      beforeEnd([header, ...body]);
      continue;
    }
    let end = at + 1;
    while (end < lines.length && lines[end].startsWith(' ')) end += 1;
    const kinds = body.map(settingKind);
    const old = lines.slice(at + 1, end).filter((l) => {
      const k = settingKind(l);
      return !(k && kinds.includes(k));
    });
    const add = body.filter((b) => !old.includes(b));
    lines.splice(at + 1, end - at - 1, ...old, ...add);
  }
  return lines;
}

/** Switches keep VLANs in a database: pull `vlan N` / ` name X` out of the config. */
export function splitVlans(commands: string[]): { rest: string[]; vlans: Map<number, string | null> } {
  const vlans = new Map<number, string | null>();
  const rest: string[] = [];
  for (const { header, body } of toBlocks(commands)) {
    const m = /^vlan (\d+)$/i.exec(header);
    if (m) {
      const n = Number(m[1]);
      let name: string | null = null;
      for (const b of body) {
        const nm = /^\s*name (.+)$/i.exec(b);
        if (nm) name = nm[1].trim();
      }
      vlans.set(n, name);
    } else {
      rest.push(header, ...body);
    }
  }
  // an access VLAN that has no `vlan N` block is created, as IOS does
  for (const l of rest) {
    const m = /^\s*switchport access vlan (\d+)$/i.exec(l);
    if (m && !vlans.has(Number(m[1]))) vlans.set(Number(m[1]), null);
  }
  return { rest, vlans };
}

// ---------------------------------------------------------------- build

export interface BuildResult {
  xml: string;
  warnings: string[];
  devices: number;
  links: number;
}

const CABLE_MEDIUM = { straight: 'eCopper', cross: 'eCopper', serial: 'eSerial' } as const;
const CABLE_COLOUR = { straight: '#6ba72e', cross: '#6ba72e', serial: '#1e59a5' } as const;
type CableKind = keyof typeof CABLE_MEDIUM;

function cableKind(l: Link): CableKind {
  if (l.cable === 'Copper Cross-Over') return 'cross';
  if (l.cable === 'Serial DCE') return 'serial';
  return 'straight';
}

const PHONE_PORTS: Record<string, string> = { 'Port 0': 'Switch', 'PC Port': 'PC' };

interface Placed {
  dev: PlacedDevice;
  tpl: ModelTemplate;
  key: string;
  ref: string;
  mem: string;
  devAddr: string;
  standIn: boolean;
}

function hostnameOf(name: string): string {
  return name.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '') || 'Device';
}

function lineXml(lines: string[]): string {
  return lines.map((l) => `<LINE>${xmlEscape(l)}</LINE>`).join('');
}

/** Builds the Packet Tracer XML for a design. */
export function buildPktXml(design: Design, configs: DeviceConfig[], data: PktData): BuildResult {
  const warnings: string[] = [];
  const ids = new Ids(`${design.project.name}|${design.devices.length}|${design.links.length}`);
  const graph = buildGraph(design);
  const pos = new Map(graph.nodes.map((n) => [n.id, n]));
  // Packet Tracer coordinates must be positive: shift the tidy-tree drawing so its top-left is at (80, 60).
  const minX = Math.min(0, ...graph.nodes.map((nd) => nd.x));
  const minY = Math.min(0, ...graph.nodes.map((nd) => nd.y));
  const placed = new Map<string, Placed>();
  const serialUse = new Set<string>();
  for (const l of design.links) {
    if (l.from.port.startsWith('Serial')) serialUse.add(l.from.device);
    if (l.to.port.startsWith('Serial')) serialUse.add(l.to.device);
  }

  for (const dev of design.devices) {
    const alias = getModel(dev.model)?.ptName ?? '';
    const entry = data.index.catalog[dev.model] ?? data.index.catalog[alias] ?? data.index.catalog[fallbackModel(dev.category)];
    if (!data.index.catalog[dev.model] && !data.index.catalog[alias]) warnings.push(`${dev.name}: model ${dev.model} is not known, drawn as a stand-in.`);
    const key = entry.serialKey && serialUse.has(dev.name) ? entry.serialKey : entry.key;
    const tpl = data.models[key];
    if (entry.standIn) {
      warnings.push(`${dev.name}: Packet Tracer data for ${dev.model} is not available, so a ${entry.key} is drawn in its place. Swap the model in Packet Tracer if you need the real one.`);
    }
    placed.set(dev.name, { dev, tpl, key, ref: ids.ref(), mem: ids.addr(), devAddr: ids.addr(), standIn: entry.standIn });
  }

  // port name in the design -> port name in the Packet Tracer template
  const portMap = (p: Placed, port: string): string | null => {
    const names = new Set(p.tpl.ports.map((x) => x.n));
    if (names.has(port)) return port;
    if (p.dev.model === '7960' && PHONE_PORTS[port] && names.has(PHONE_PORTS[port])) return PHONE_PORTS[port];
    const cat = getModel(p.dev.model);
    const usable = p.tpl.ports.filter((x) => x.c && !x.n.startsWith('Serial')).map((x) => x.n);
    const idx = cat ? cat.ports.indexOf(port) : -1;
    if (idx >= 0 && idx < usable.length && !port.startsWith('Serial')) return usable[idx];
    return null;
  };

  const deviceXml: string[] = [];
  const nodesByParent = new Map<string, string[]>();
  let n = 0;
  for (const dev of design.devices) {
    const p = placed.get(dev.name)!;
    const t = p.tpl;
    const g = pos.get(dev.name);
    const uuid = ids.uuid();
    const macs = Array.from({ length: t.macs }, () => ids.mac());
    const addrs = design.addresses.filter((a) => a.device === dev.name);
    const cfg = configs.find((c) => c.deviceId === dev.id);
    const hostname = hostnameOf(dev.name);
    const tok: Record<string, string> = {
      NAME: xmlEscape(dev.name),
      REF: p.ref,
      UUID: uuid,
      MEM: p.mem,
      DEV: p.devAddr,
      X: String(Math.round(80 + ((g?.x ?? n * 160) - minX) * 0.5)),
      Y: String(Math.round(60 + ((g?.y ?? 0) - minY) * 0.65)),
      SERIAL: ids.serial(),
      IP: '',
      MASK: '',
      PGW: '',
      DHCP: 'false',
      GW: '',
    };
    n += 1;
    macs.forEach((m, i) => {
      tok[`MAC${i}`] = m;
      tok[`LL${i}`] = linkLocal(m);
    });
    if (t.hasIp) {
      const a = addrs.find((x) => x.mode === 'static');
      if (a) {
        const sn = design.subnets.find((s) => s.networkId === a.networkId);
        tok.IP = a.ip;
        tok.MASK = a.mask;
        tok.PGW = sn?.gateway ?? '';
        tok.GW = sn?.gateway ?? '';
      } else if (addrs.some((x) => x.mode === 'dhcp')) {
        tok.DHCP = 'true';
      }
    }
    // config
    let runLines = t.run.map((l) => l.replace(/ZZNAME/g, hostname));
    let vlanXml = t.vlans.join('');
    if (t.ios && cfg) {
      let cmds = prepareConfig(cfg.lines.map((x) => x.cmd));
      if (p.tpl.vlans.length > 0) {
        const { rest, vlans } = splitVlans(cmds);
        cmds = rest;
        const have = new Map<number, string>();
        for (const v of t.vlans) {
          const num = /number="(\d+)"/.exec(v);
          const nm = /name="([^"]*)"/.exec(v);
          if (num) have.set(Number(num[1]), nm ? nm[1] : '');
        }
        for (const [num, name] of vlans) have.set(num, name ?? `VLAN${String(num).padStart(4, '0')}`);
        vlanXml = [...have.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([num, name]) => `<VLAN number="${num}" rspan="0" name="${xmlEscape(name)}" />`)
          .join('');
      }
      cmds = cmds.map((c) => {
        const m = /^interface (\S+)$/i.exec(c);
        if (!m) return c;
        const mapped = portMap(p, m[1]);
        return mapped ? `interface ${mapped}` : c;
      });
      runLines = mergeConfig(runLines, cmds);
    }
    runLines = runLines.map((l) => (l.startsWith('license udi ') ? l.replace(/\bsn \S+/, `sn FTX${tok.SERIAL.slice(3, 11)}`) : l));
    const full: Record<string, string> = { ...tok, RUN: lineXml(runLines), START: lineXml(runLines), CFG: lineXml(runLines), VLANS: vlanXml };
    const fill = (s: string): string => s.replace(/@@([A-Z0-9]+)@@/g, (m, k: string) => (k in full ? full[k] : m));
    deviceXml.push(fill(t.device));
    const nodeXml = fill(t.node);
    const list = nodesByParent.get(t.parent) ?? [];
    list.push(nodeXml);
    nodesByParent.set(t.parent, list);
  }

  // cables
  const linkXml: string[] = [];
  const usedPorts = new Set<string>();
  for (const l of design.links) {
    const pa = placed.get(l.from.device);
    const pb = placed.get(l.to.device);
    if (!pa || !pb) {
      warnings.push(`Cable ${l.id}: a device is missing, skipped.`);
      continue;
    }
    const kind = cableKind(l);
    let [a, b] = [pa, pb];
    let [portA, portB] = [portMap(pa, l.from.port), portMap(pb, l.to.port)];
    if (kind === 'serial' && l.dce === l.to.device) {
      [a, b] = [pb, pa];
      [portA, portB] = [portB, portA];
    }
    if (!portA || !portB) {
      warnings.push(`Cable ${l.from.device} ${l.from.port} - ${l.to.device} ${l.to.port}: Packet Tracer's ${!portA ? a.dev.model : b.dev.model} has no such port here, so this cable is left out.`);
      continue;
    }
    const ka = `${a.dev.name}|${portA}`;
    const kb = `${b.dev.name}|${portB}`;
    if (usedPorts.has(ka) || usedPorts.has(kb)) {
      warnings.push(`Cable ${l.from.device} - ${l.to.device}: a port is already used by another cable, so this one is left out.`);
      continue;
    }
    usedPorts.add(ka);
    usedPorts.add(kb);
    const refA = a.ref;
    const refB = b.ref;
    const parts = [
      '<LINK>',
      `<TYPE>${CABLE_MEDIUM[kind]}</TYPE>`,
      '<CABLE>',
      '<LENGTH>1</LENGTH>',
      '<FUNCTIONAL>true</FUNCTIONAL>',
      `<FROM>${refA}</FROM>`,
      `<PORT>${xmlEscape(portA)}</PORT>`,
      `<TO>${refB}</TO>`,
      `<PORT>${xmlEscape(portB)}</PORT>`,
      `<FROM_DEVICE_MEM_ADDR>${a.devAddr}</FROM_DEVICE_MEM_ADDR>`,
      `<TO_DEVICE_MEM_ADDR>${b.devAddr}</TO_DEVICE_MEM_ADDR>`,
      `<FROM_PORT_MEM_ADDR>${ids.addr()}</FROM_PORT_MEM_ADDR>`,
      `<TO_PORT_MEM_ADDR>${ids.addr()}</TO_PORT_MEM_ADDR>`,
      `<GEO_VIEW_COLOR>${CABLE_COLOUR[kind]}</GEO_VIEW_COLOR>`,
      '<IS_MANAGED_IN_RACK_VIEW>false</IS_MANAGED_IN_RACK_VIEW>',
    ];
    if (kind === 'serial') parts.push(`<DCEDEV>${refA}</DCEDEV>`, `<DCEPORT>${xmlEscape(portA)}</DCEPORT>`);
    else parts.push(`<TYPE>${kind === 'straight' ? 'eStraightThrough' : 'eCrossOver'}</TYPE>`);
    parts.push('</CABLE>', '</LINK>');
    linkXml.push(parts.join(''));
  }

  const xml = data.base
    .replace('@@DEVICES@@', () => deviceXml.join(''))
    .replace('@@LINKS@@', () => linkXml.join(''))
    .replace(/@@NODES:([^@]+)@@/g, (_m, uuid: string) => (nodesByParent.get(uuid) ?? []).join(''));
  return { xml, warnings, devices: deviceXml.length, links: linkXml.length };
}
