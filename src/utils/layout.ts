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
  manual?: boolean;
}

/** Horizontal space between two leaf columns, vertical space between levels. */
const X_GAP = 140;
const Y_GAP = 210;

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
      manual: l.manual,
    });
  }

  for (const w of design.wireless ?? []) {
    edges.push({ id: `W-${w.device}`, source: w.ap, target: w.device, label: 'Wi-Fi | Wi-Fi', cable: 'Wireless', kind: 'access' });
  }

  // Layout by role. Every gateway heads its own branch: a tidy tree of its switches and end
  // devices hangs below it. Gateways share one row (the hub of the router links in the middle),
  // and "top" nodes - the internet cloud and the meeting-point switch that joins routers - sit
  // on a row above, centered over what they connect. No line then crosses another device.
  const isGate = (id: string): boolean => {
    const d = byName.get(id);
    return !!d && isGateway(d.category) && !(d.auto && id.startsWith('ISP'));
  };
  const nbrs = new Map<string, string[]>();
  const manualIds = new Set(design.links.filter((l) => l.manual).map((l) => l.id));
  for (const e of edges.filter((x) => !manualIds.has(x.id))) {
    nbrs.set(e.source, [...(nbrs.get(e.source) ?? []), e.target]);
    nbrs.set(e.target, [...(nbrs.get(e.target) ?? []), e.source]);
  }
  // A central router: it only touches other routers (two or more of them), no switch, no end
  // device. It sits on the top row, centred over the routers it joins, like a hub.
  // Five or more routers form a router tree: every router is placed like any other branch
  // node, level by level under the top router (the last one), so no line crosses another.
  const treeMode = nodes.filter((n) => isGate(n.id)).length >= 5;
  const isCore = (id: string): boolean => {
    if (!isGate(id) || treeMode) return false;
    const ns = nbrs.get(id) ?? [];
    return ns.length >= 2 && ns.every((x) => isGate(x));
  };
  const isGw = (id: string): boolean => isGate(id) && !isCore(id) && !treeMode;
  const isTop = (id: string): boolean => {
    const d = byName.get(id);
    if (!d) return false;
    if (d.auto && id.startsWith('ISP')) return true;
    if (isCore(id)) return true;
    // an auto switch whose neighbours are all gateways is the routers' meeting point
    const ns = nbrs.get(id) ?? [];
    return d.auto === true && d.category === 'switch' && ns.length > 0 && ns.every(isGw);
  };
  const tops = nodes.map((n) => n.id).filter(isTop);
  const gws = nodes.map((n) => n.id).filter(isGw);
  // Routers form a row. When they are linked in a chain (R2 - R1 - R3) the row follows the
  // chain, so every router link is a short horizontal line between neighbours.
  const gwAdj = new Map<string, string[]>();
  for (const g of gws) gwAdj.set(g, (nbrs.get(g) ?? []).filter((x) => isGw(x)));
  const walked: string[] = [];
  const visitedGw = new Set<string>();
  const startsFirst = [...gws].sort((a, b) => (gwAdj.get(a)!.length || 9) - (gwAdj.get(b)!.length || 9) || a.localeCompare(b));
  for (const st of startsFirst) {
    if (visitedGw.has(st)) continue;
    let cur: string | undefined = st;
    while (cur && !visitedGw.has(cur)) {
      visitedGw.add(cur);
      walked.push(cur);
      cur = gwAdj.get(cur)!.filter((x) => !visitedGw.has(x)).sort()[0];
    }
  }
  const row = walked;
  const rest = nodes.map((n) => n.id).filter((id) => !isGw(id) && !isTop(id));
  const seen = new Set<string>([...gws, ...tops]);
  const children = new Map<string, string[]>();
  const grow = (rootId: string): void => {
    const q = [rootId];
    while (q.length) {
      const cur = q.shift()!;
      const nbs = (nbrs.get(cur) ?? [])
        .filter((id) => !seen.has(id))
        .sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b));
      for (const nb of nbs) {
        seen.add(nb);
        children.set(cur, [...(children.get(cur) ?? []), nb]);
        q.push(nb);
      }
    }
  };
  function rankOf(id: string): number {
    const d = byName.get(id);
    if (!d) return 5;
    if (isEndDevice(d.category)) return 4;
    if (isGateway(d.category)) return 2;
    return 3;
  }
  const roots = [...row];
  for (const g of row) grow(g);
  if (treeMode) {
    const gates = nodes.map((n) => n.id).filter(isGate);
    const top = gates[gates.length - 1];
    seen.add(top);
    roots.push(top);
    grow(top);
  }
  // anything not under a gateway (a LAN with no router) becomes its own branch
  for (const id of [...rest].sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b))) {
    if (seen.has(id)) continue;
    seen.add(id);
    roots.push(id);
    grow(id);
  }
  // Positions. A row of twelve PCs is unreadable, so a node's children are laid out as a small
  // grid under it: two columns for three children, three for nine, and so on. Each child still
  // gets a whole column of its own, so nothing overlaps, and the whole drawing stays roughly
  // square instead of one long line.
  const xOf = new Map<string, number>();
  const yOf = new Map<string, number>();
  const perRowOf = (id: string): number => {
    const kids = (children.get(id) ?? []).length;
    return Math.max(1, Math.ceil(Math.sqrt(kids)));
  };
  /** How many columns wide this node's whole subtree is. */
  const colsOf = (id: string): number => {
    const kids = children.get(id) ?? [];
    if (kids.length === 0) return 1;
    const perRow = perRowOf(id);
    let width = 0;
    for (let i = 0; i < kids.length; i += perRow) {
      width = Math.max(width, kids.slice(i, i + perRow).reduce((sum, k) => sum + colsOf(k), 0));
    }
    return width;
  };
  /** Places this node and everything under it. Returns the y of the lowest row it used. */
  const place = (id: string, left: number, top: number): number => {
    const kids = children.get(id) ?? [];
    const width = colsOf(id) * X_GAP;
    xOf.set(id, left + width / 2);
    yOf.set(id, top);
    if (kids.length === 0) return top;
    const perRow = perRowOf(id);
    let rowTop = top + Y_GAP;
    let bottom = top;
    for (let i = 0; i < kids.length; i += perRow) {
      const row = kids.slice(i, i + perRow);
      const rowWidth = row.reduce((sum, k) => sum + colsOf(k) * X_GAP, 0);
      let x = left + (width - rowWidth) / 2;
      let rowBottom = rowTop;
      for (const k of row) {
        rowBottom = Math.max(rowBottom, place(k, x, rowTop));
        x += colsOf(k) * X_GAP;
      }
      bottom = Math.max(bottom, rowBottom);
      rowTop = rowBottom + Y_GAP;
    }
    return bottom;
  };
  // a hub in the middle of a row of three or fewer routers stays in the row; tops go above
  const hasTop = tops.length > 0;
  let cursor = 0;
  for (const r of roots) {
    place(r, cursor, hasTop ? Y_GAP : 0);
    cursor += colsOf(r) * X_GAP + X_GAP / 2; // a little air between branches
  }
  for (const t of tops) {
    const ns = (nbrs.get(t) ?? []).filter((x) => xOf.has(x));
    const xs = ns.map((x) => xOf.get(x)!);
    const sorted = [...xs].sort((p, q) => p - q);
    // median neighbour: the middle router sits straight under the meeting-point switch
    xOf.set(t, sorted.length ? (isCore(t) ? (sorted[0] + sorted[sorted.length - 1]) / 2 : sorted[Math.floor((sorted.length - 1) / 2)]) : 0);
    yOf.set(t, 0);
  }
  // two top nodes (internet cloud and meeting-point switch) must not land on top of each other
  const placedTops: number[] = [];
  for (const t of tops) {
    let x = xOf.get(t)!;
    while (placedTops.some((px) => Math.abs(px - x) < 150)) x += X_GAP;
    placedTops.push(x);
    xOf.set(t, x);
  }
  const all = [...xOf.values()];
  const mid = (Math.min(...all) + Math.max(...all)) / 2;
  for (const n of nodes) {
    n.x = (xOf.get(n.id) ?? 0) - mid;
    n.y = yOf.get(n.id) ?? 0;
  }
  // devices the user dragged keep the place they were dropped on
  const moved = design.project.positions ?? {};
  for (const n of nodes) {
    const p = moved[n.id];
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      n.x = p.x;
      n.y = p.y;
    }
  }
  return { nodes, edges };
}
