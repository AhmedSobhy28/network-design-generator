import { isEndDevice, isGateway } from '../engine/catalog';
import type { Category, Design } from '../types/project';
import type { MatrixRow } from './matrix';

/** One device the packet reaches, and the cable it used to get there (none for the first hop). */
export interface TraceStep {
  device: string;
  edgeId?: string;
}

/**
 * The route a ping takes across the drawing, hop by hop, so the canvas can walk the packet
 * along the real cables. Built from the same rules as the "Why will it ping?" answer.
 */
export interface PingTrace {
  ok: boolean;
  from: string;
  to: string;
  /** Devices in order, from the source to where the packet arrives - or stops, when it fails. */
  steps: TraceStep[];
  /** The device where the packet stops, when the ping fails. */
  stopAt?: string;
  /** Plain words for the failure; empty when the ping works. */
  reason: string;
}

type Neighbour = { to: string; edgeId: string };
type Adjacency = Map<string, Neighbour[]>;

/** Cables plus Wi-Fi links, as one graph the packet can walk. */
function buildAdjacency(design: Design): Adjacency {
  const adj: Adjacency = new Map(design.devices.map((d) => [d.name, [] as Neighbour[]]));
  const add = (a: string, b: string, edgeId: string): void => {
    adj.get(a)?.push({ to: b, edgeId });
    adj.get(b)?.push({ to: a, edgeId });
  };
  for (const l of design.links) add(l.from.device, l.to.device, l.id);
  for (const w of design.wireless ?? []) add(w.ap, w.device, `W-${w.device}`);
  return adj;
}

/**
 * Rebuilds the hops from the search tree. Each hop carries the cable the packet used to reach
 * it, so the drawing can light up exactly the links on the route.
 */
function rebuild(cameFrom: Map<string, TraceStep>, start: string, end: string): TraceStep[] {
  const out: TraceStep[] = [];
  let at: string | undefined = end;
  while (at !== undefined) {
    const entry = cameFrom.get(at);
    out.unshift(at === start ? { device: at } : { device: at, edgeId: entry?.edgeId });
    at = entry?.device;
  }
  return out;
}

/** Switches (and access points, which bridge too) pass a frame inside one LAN. */
const bridges = new Set<Category>(['switch', 'l3switch', 'ap']);

/**
 * Shortest path from one device to another, where only `mayPass` devices can sit in the
 * middle. Returns the hops in order, or null when the two are not joined.
 */
function pathBetween(adj: Adjacency, start: string, goal: string, mayPass: (name: string) => boolean): TraceStep[] | null {
  if (start === goal) return [{ device: start }];
  const cameFrom = new Map<string, TraceStep>();
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const n of adj.get(cur) ?? []) {
      if (seen.has(n.to)) continue;
      seen.add(n.to);
      cameFrom.set(n.to, { device: cur, edgeId: n.edgeId });
      if (n.to === goal) return rebuild(cameFrom, start, goal);
      if (mayPass(n.to)) queue.push(n.to);
    }
  }
  return null;
}

/** How far a packet gets when the way ahead is broken: the furthest device it can still reach. */
function furthest(adj: Adjacency, start: string, mayPass: (name: string) => boolean): TraceStep[] {
  const cameFrom = new Map<string, TraceStep>();
  const seen = new Set([start]);
  const queue: { name: string; depth: number }[] = [{ name: start, depth: 0 }];
  let best = start;
  let bestDepth = 0;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const n of adj.get(cur.name) ?? []) {
      if (seen.has(n.to)) continue;
      seen.add(n.to);
      cameFrom.set(n.to, { device: cur.name, edgeId: n.edgeId });
      if (!mayPass(n.to)) continue;
      const depth = cur.depth + 1;
      if (depth > bestDepth) {
        bestDepth = depth;
        best = n.to;
      }
      queue.push({ name: n.to, depth });
    }
  }
  return rebuild(cameFrom, start, best);
}

const gatewayOfNetwork = (design: Design, netId: string): string | undefined =>
  design.devices.find((d) => isGateway(d.category) && design.addresses.some((a) => a.device === d.name && a.networkId === netId && a.mode === 'gateway'))?.name;

/**
 * Walks a ping from one end device to another across the drawn cables.
 *
 * Same LAN: source, through the switches, to the target. Different LANs: source to its
 * gateway, gateway to gateway (through the router links or the meeting-point switch), then
 * the last switch to the target. When something is wrong the trace stops at the device where
 * the packet dies, so the drawing can show the break instead of a path that pretends to work.
 */
export function tracePing(design: Design, matrix: MatrixRow[], fromName: string, toName: string): PingTrace {
  const empty = (reason: string, steps: TraceStep[] = []): PingTrace => ({
    ok: false,
    from: fromName,
    to: toName,
    steps,
    stopAt: steps.length > 0 ? steps[steps.length - 1].device : undefined,
    reason,
  });
  const from = design.devices.find((d) => d.name === fromName);
  const to = design.devices.find((d) => d.name === toName);
  if (!from || !to) return empty('Pick two devices from the list.');
  if (from.name === to.name) return empty('That is the same device.');
  if (!isEndDevice(from.category) || !isEndDevice(to.category)) return empty('A ping here starts and ends on an end device.');

  const adj = buildAdjacency(design);
  const lanOf = (name: string): string | undefined => design.devices.find((d) => d.name === name)?.networkIds[0];
  const fromNet = design.networks.find((n) => n.id === lanOf(from.name));
  const toNet = design.networks.find((n) => n.id === lanOf(to.name));
  const canBridge = (name: string): boolean => {
    const d = design.devices.find((x) => x.name === name);
    return !!d && bridges.has(d.category);
  };
  const canRoute = (name: string): boolean => {
    const d = design.devices.find((x) => x.name === name);
    return !!d && (bridges.has(d.category) || isGateway(d.category));
  };
  if (!fromNet || !toNet) return empty('One of the devices has no network.');

  if (fromNet.id === toNet.id) {
    const p = pathBetween(adj, from.name, to.name, canBridge);
    if (p) return { ok: true, from: from.name, to: to.name, steps: p, reason: '' };
    return empty(`No cable path from ${from.name} to ${to.name} through switches.`, furthest(adj, from.name, canBridge));
  }

  const srcGw = gatewayOfNetwork(design, fromNet.id);
  if (!srcGw) return empty(`"${fromNet.name}" has no gateway, so ${from.name} cannot leave its LAN.`, furthest(adj, from.name, canBridge));
  const toGw = pathBetween(adj, from.name, srcGw, canBridge);
  if (!toGw) return empty(`${from.name} has no cable path to its gateway ${srcGw}.`, furthest(adj, from.name, canBridge));

  const row = matrix.find((r) => r.fromNetwork === fromNet.name && r.toNetwork === toNet.name);
  if (!row) return empty('There is no routing prediction for these two networks.', toGw);
  if (!row.allowed) return empty(row.reason, toGw);

  const dstGw = gatewayOfNetwork(design, toNet.id);
  if (!dstGw) return empty(`"${toNet.name}" has no gateway, so replies cannot come back.`, toGw);
  const between = srcGw === dstGw ? [{ device: srcGw }] : pathBetween(adj, srcGw, dstGw, canRoute);
  if (!between) return empty(`There is no cable path between ${srcGw} and ${dstGw}.`, toGw);
  const last = pathBetween(adj, dstGw, to.name, canBridge);
  if (!last) return empty(`${to.name} has no cable path to its gateway ${dstGw}.`, [...toGw, ...between.slice(1)]);

  return {
    ok: true,
    from: from.name,
    to: to.name,
    steps: [...toGw, ...between.slice(1), ...last.slice(1)],
    reason: '',
  };
}

/** "PC1 → SW1 → R1 → PC4", for a one-line caption under the drawing. */
export function traceLabel(trace: PingTrace): string {
  return trace.steps.map((s) => s.device).join(' → ');
}

/** A route handed to the drawing. `key` changes on every new walk, which restarts the animation. */
export interface CanvasTrace {
  key: number;
  trace: PingTrace;
}
