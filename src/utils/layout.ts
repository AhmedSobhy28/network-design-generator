import { isEndDevice, isGateway } from '../engine/catalog';
import type { Design, PlacedDevice } from '../types/project';

export interface GraphNode {
  id: string;
  label: string;
  /** Packet Tracer model name */
  model: string;
  category: PlacedDevice['category'] | 'cloud';
  members: string[];
  ip?: string;
  auto?: boolean;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  cable: string;
  kind: 'access' | 'uplink' | 'wan';
}

/** Horizontal space between two leaf columns, vertical space between levels. */
const X_GAP = 190;
const Y_GAP = 170;

function short(port: string): string {
  return port.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se');
}

/**
 * Builds the diagram graph. Every device is its own node (PT draws each PC individually),
 * and positions come from a tidy-tree walk: depth-first over the spanning tree, leaves take
 * consecutive columns, parents sit centered over their children. For a tree topology that
 * guarantees straight lines with no crossings - the same picture PT gives by hand.
 */
export function buildGraph(design: Design): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const byName = new Map(design.devices.map((d) => [d.name, d]));
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  const ipOf = (name: string): string | undefined => {
    const a = design.addresses.find((x) => x.device === name && (x.mode === 'gateway' || x.mode === 'mgmt'));
    return a?.ip || undefined;
  };

  for (const d of design.devices) {
    nodes.push({
      id: d.name,
      label: d.name,
      model: d.ptName,
      category: d.auto && d.name.startsWith('ISP') ? 'cloud' : d.category,
      members: [d.name],
      ip: ipOf(d.name),
      auto: d.auto,
      x: 0,
      y: 0,
    });
  }

  for (const l of design.links) {
    edges.push({
      id: l.id,
      source: l.from.device,
      target: l.to.device,
      label: `${short(l.from.port)} | ${short(l.to.port)}`,
      cable: l.cable,
      kind: l.kind,
    });
  }

  // spanning tree: BFS from the internet cloud (or the first gateway), children sorted by name
  const parent = new Map<string, string>();
  const level = new Map<string, number>();
  const children = new Map<string, string[]>();
  const adj = new Map<string, { id: string; kind: GraphEdge['kind'] }[]>();
  for (const e of edges) {
    adj.set(e.source, [...(adj.get(e.source) ?? []), { id: e.target, kind: e.kind }]);
    adj.set(e.target, [...(adj.get(e.target) ?? []), { id: e.source, kind: e.kind }]);
  }
  const rankOf = (id: string): number => {
    const d = byName.get(id);
    if (!d) return 5;
    if (d.auto && id.startsWith('ISP')) return 0;
    if (isGateway(d.category)) return 1;
    if (isEndDevice(d.category)) return 4;
    return 3;
  };
  const roots = nodes
    .map((n) => n.id)
    .sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b));
  for (const root of roots) {
    if (level.has(root)) continue;
    level.set(root, 0);
    const q = [root];
    while (q.length) {
      const cur = q.shift()!;
      const nbs = (adj.get(cur) ?? [])
        .map((x) => x.id)
        .filter((id) => !level.has(id))
        .sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b));
      for (const nb of nbs) {
        level.set(nb, (level.get(cur) ?? 0) + 1);
        parent.set(nb, cur);
        children.set(cur, [...(children.get(cur) ?? []), nb]);
        q.push(nb);
      }
    }
  }

  // tidy layout: leaves take consecutive columns; parents center over their children
  const xOf = new Map<string, number>();
  let leaf = 0;
  let cursor = 0; // x offset between disconnected trees
  const place = (id: string, offset: number): number => {
    const kids = children.get(id) ?? [];
    let x: number;
    if (kids.length === 0) {
      x = offset + leaf * X_GAP;
      leaf += 1;
    } else {
      const xs = kids.map((k) => place(k, offset));
      x = (xs[0] + xs[xs.length - 1]) / 2;
    }
    xOf.set(id, x);
    return x;
  };
  for (const root of roots) {
    if (xOf.has(root)) continue;
    leaf = 0;
    place(root, cursor);
    // re-center this tree so its root column count starts right after the previous tree
    const xs = [...xOf.entries()].filter(([id]) => level.get(id) !== undefined).map(([, x]) => x);
    cursor = Math.max(...xs) + X_GAP * 1.5;
  }
  // center the whole drawing on x = 0
  const all = [...xOf.values()];
  const mid = (Math.min(...all) + Math.max(...all)) / 2;
  for (const n of nodes) {
    n.x = (xOf.get(n.id) ?? 0) - mid;
    n.y = (level.get(n.id) ?? 0) * Y_GAP;
  }
  return { nodes, edges };
}
