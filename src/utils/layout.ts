import { isEndDevice, isGateway } from '../engine/catalog';
import type { Design, PlacedDevice } from '../types/project';

export interface GraphNode {
  id: string;
  label: string;
  /** Packet Tracer model name(s) */
  model: string;
  category: PlacedDevice['category'] | 'cloud';
  /** Device names this node stands for (end devices are grouped per switch) */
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

const X_GAP = 230;
const Y_GAP = 190;

function portSpan(ports: string[]): string {
  if (ports.length === 1) return ports[0];
  const m = /^(.*\/)?(\D*)(\d+)$/.exec(ports[0]);
  const last = /(\d+)$/.exec(ports[ports.length - 1]);
  if (!m || !last) return `${ports[0]} ...`;
  return `${ports[0]} - ${last[1]}`;
}

/**
 * Builds the diagram graph. Network devices are single nodes; end devices that hang off the same
 * switch (or gateway) with the same model are merged into one node so 40 PCs do not hide the picture.
 * The full per-cable table lives in the Cabling tab.
 */
export function buildGraph(design: Design): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const byName = new Map(design.devices.map((d) => [d.name, d]));
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeOfDevice = new Map<string, string>();

  const ipOf = (name: string): string | undefined => {
    const a = design.addresses.find((x) => x.device === name && (x.mode === 'gateway' || x.mode === 'mgmt'));
    return a?.ip || undefined;
  };

  for (const d of design.devices) {
    if (isEndDevice(d.category)) continue;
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
    nodeOfDevice.set(d.name, d.name);
  }

  // group end devices by (hub, model)
  const groups = new Map<string, { hub: string; devs: PlacedDevice[]; ports: string[]; hubPorts: string[]; cable: string }>();
  for (const l of design.links.filter((x) => x.kind === 'access')) {
    const endIsFrom = isEndDevice(byName.get(l.from.device)!.category);
    const end = endIsFrom ? l.from : l.to;
    const hub = endIsFrom ? l.to : l.from;
    const dev = byName.get(end.device)!;
    const key = `${hub.device}|${dev.model}`;
    const g = groups.get(key) ?? { hub: hub.device, devs: [], ports: [], hubPorts: [], cable: l.cable };
    g.devs.push(dev);
    g.ports.push(end.port);
    g.hubPorts.push(hub.port);
    groups.set(key, g);
  }
  // end devices that have no link (should not happen) are still shown
  for (const [key, g] of groups) {
    const id = `grp:${key}`;
    const names = g.devs.map((d) => d.name);
    nodes.push({
      id,
      label: g.devs.length > 1 ? `${g.devs[0].category.toUpperCase()} x${g.devs.length}` : names[0],
      model: g.devs[0].ptName,
      category: g.devs[0].category,
      members: names,
      x: 0,
      y: 0,
    });
    for (const n of names) nodeOfDevice.set(n, id);
    edges.push({
      id: `e:${id}`,
      source: g.hub,
      target: id,
      label: `${portSpan(g.hubPorts)} | ${portSpan(g.ports)}`,
      cable: g.cable,
      kind: 'access',
    });
  }
  for (const l of design.links.filter((x) => x.kind !== 'access')) {
    edges.push({
      id: l.id,
      source: l.from.device,
      target: l.to.device,
      label: `${l.from.port.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se')} | ${l.to.port.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se')}`,
      cable: l.cable,
      kind: l.kind,
    });
  }

  // levels: BFS over the non-end graph from the internet node (or the first gateway)
  const level = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]);
    adj.set(e.target, [...(adj.get(e.target) ?? []), e.source]);
  }
  const isEndNode = (id: string): boolean => id.startsWith('grp:');
  const rootCandidates = nodes.filter((n) => n.category === 'cloud').concat(nodes.filter((n) => isGateway(n.category as PlacedDevice['category']) && n.category !== 'cloud'));
  const rest = nodes.filter((n) => !isEndNode(n.id));
  for (const start of [...rootCandidates, ...rest]) {
    if (level.has(start.id)) continue;
    level.set(start.id, 0);
    const q = [start.id];
    while (q.length) {
      const cur = q.shift()!;
      for (const nb of adj.get(cur) ?? []) {
        if (isEndNode(nb) || level.has(nb)) continue;
        level.set(nb, (level.get(cur) ?? 0) + 1);
        q.push(nb);
      }
    }
  }
  for (const n of nodes.filter((x) => isEndNode(x.id))) {
    const hub = edges.find((e) => e.target === n.id)?.source ?? '';
    level.set(n.id, (level.get(hub) ?? 0) + 1);
  }
  const rows = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const lv = level.get(n.id) ?? 0;
    rows.set(lv, [...(rows.get(lv) ?? []), n]);
  }
  // order each row by the position of the parent to reduce crossings
  const xOf = new Map<string, number>();
  for (const lv of [...rows.keys()].sort((a, b) => a - b)) {
    const row = rows.get(lv)!;
    row.sort((a, b) => {
      const pa = edges.find((e) => e.target === a.id || e.source === a.id);
      const pb = edges.find((e) => e.target === b.id || e.source === b.id);
      const ax = pa ? xOf.get(pa.source === a.id ? pa.target : pa.source) ?? 0 : 0;
      const bx = pb ? xOf.get(pb.source === b.id ? pb.target : pb.source) ?? 0 : 0;
      return ax - bx || a.id.localeCompare(b.id);
    });
    const width = (row.length - 1) * X_GAP;
    row.forEach((n, i) => {
      n.x = i * X_GAP - width / 2;
      n.y = lv * Y_GAP;
      xOf.set(n.id, n.x);
    });
  }
  return { nodes, edges };
}
