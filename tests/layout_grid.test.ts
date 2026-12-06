import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import type { Project } from '../src/types/project';
import { autoNetworks } from '../src/utils/autonets';
import { EXAMPLES } from '../src/utils/examples';
import { buildGraph } from '../src/utils/layout';
import type { GraphNode } from '../src/utils/layout';

/** Nodes that share a row, with the horizontal gap between neighbours. */
function rows(nodes: GraphNode[]): { y: number; ids: string[]; gaps: number[] }[] {
  const byRow = new Map<number, GraphNode[]>();
  for (const n of nodes) byRow.set(n.y, [...(byRow.get(n.y) ?? []), n]);
  return [...byRow].map(([y, list]) => {
    const xs = list.map((n) => n.x).sort((a, b) => a - b);
    return { y, ids: list.map((n) => n.label), gaps: xs.slice(1).map((x, i) => x - xs[i]!) };
  });
}

const TWO_OFFICES: Project = {
  name: 'Two offices', baseBlock: '10.0.0.0/16', growthPercent: 25,
  networks: [
    { id: 'n1', name: 'Front office', type: 'LAN', dhcp: true },
    { id: 'n2', name: 'Back office', type: 'LAN', dhcp: true },
  ],
  devices: [
    { id: 'a', category: 'router', model: '2911', quantity: 1, networks: ['n1', 'n2'] },
    { id: 'b', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
    { id: 'c', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n2'] },
    { id: 'd', category: 'pc', model: 'PC-PT', quantity: 6, networks: ['n1'] },
    { id: 'e', category: 'pc', model: 'PC-PT', quantity: 6, networks: ['n2'] },
  ],
};

/** The mix from the report: 7 networks, 3 routers, 4 switches, 12 PCs. */
const WIDE: Project = {
  name: 'Sample network', baseBlock: '10.0.0.0/16', growthPercent: 25, networks: [],
  devices: [
    { id: 'd0', category: 'router', model: '2911', quantity: 3, networks: [] },
    { id: 'd1', category: 'switch', model: 'PT-Switch', quantity: 4, networks: [] },
    { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 12, networks: [] },
  ],
  wantedNetworks: 7,
};

describe('the drawing is a hierarchy, not one long line', () => {
  it('spreads the twelve PCs of the reported design over more than one row', () => {
    const design = buildDesign(autoNetworks(WIDE).project);
    const pcs = buildGraph(design).nodes.filter((n) => n.id.startsWith('PC'));
    expect(pcs).toHaveLength(12);
    expect(new Set(pcs.map((n) => n.y)).size).toBeGreaterThan(1);
    // Twelve PCs in one row is 1540px wide, which is what made the labels collide once the
    // drawing was squeezed into the frame.
    const width = Math.max(...pcs.map((n) => n.x)) - Math.min(...pcs.map((n) => n.x));
    expect(width).toBeLessThan(12 * 140);
  });

  it('keeps every row of a wide design inside a readable width', () => {
    for (const project of [TWO_OFFICES, WIDE]) {
      const nodes = buildGraph(buildDesign(project)).nodes;
      for (const row of rows(nodes)) {
        const list = nodes.filter((n) => n.y === row.y);
        const span = Math.max(...list.map((n) => n.x)) - Math.min(...list.map((n) => n.x));
        expect(span, `row at y=${row.y}`).toBeLessThanOrEqual(7 * 140);
      }
    }
  });

  it('leaves room for the label of every device', () => {
    // Two nodes closer than one column would draw their labels on top of each other.
    for (const project of [TWO_OFFICES, WIDE, ...EXAMPLES.map((e) => e.project)]) {
      for (const row of rows(buildGraph(buildDesign(project)).nodes)) {
        for (const gap of row.gaps) expect(gap, `row at y=${row.y}`).toBeGreaterThanOrEqual(140);
      }
    }
  });
});
