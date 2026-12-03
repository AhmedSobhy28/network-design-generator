import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { decodePkt, exportPkt } from '../src/exports/pkt';
import type { ExportBundle } from '../src/exports';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { buildGraph } from '../src/utils/layout';
import { DEFAULT_OFFICES, MAX_OFFICES, officesProject } from '../src/utils/offices';

const files = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = async (file: string): Promise<unknown> => JSON.parse(files[`../public/pkt/${file}`]);

function bundle(offices: number): ExportBundle {
  const design = buildDesign(officesProject('Offices', '10.0.0.0/16', { ...DEFAULT_OFFICES, offices }));
  return { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
}

describe('offices layout', () => {
  it('4 offices: 3 routers, 4 switches, 8 PCs, 4 phones, 4 printers, no errors', () => {
    const d = buildDesign(officesProject('Offices', '10.0.0.0/16', DEFAULT_OFFICES));
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    const count = (c: string): number => d.devices.filter((x) => x.category === c).length;
    expect([count('router'), count('switch'), count('pc'), count('ipphone'), count('printer')]).toEqual([3, 4, 8, 4, 4]);
    expect(d.devices.filter((x) => x.category === 'router').map((x) => x.name)).toEqual(['R1', 'R2', 'R3']);
    // R3 is the centre: it only links to R1 and R2
    const r3 = d.links.filter((l) => l.from.device === 'R3' || l.to.device === 'R3').map((l) => (l.from.device === 'R3' ? l.to.device : l.from.device));
    expect(r3.sort()).toEqual(['R1', 'R2']);
    // every office switch hangs on its own router port, two switches per edge router
    const up = (r: string): string[] => d.links.filter((l) => l.kind === 'uplink' && (l.from.device === r || l.to.device === r)).map((l) => (l.from.device === r ? l.to.device : l.from.device));
    expect(up('R1')).toEqual(['SW1', 'SW2']);
    expect(up('R2')).toEqual(['SW3', 'SW4']);
    // one subnet per office
    expect(d.subnets.filter((s) => s.type === 'LAN')).toHaveLength(4);
    // every PC can reach every other PC
    const pings = buildMatrix(d).filter((m) => m.from.startsWith('PC') && m.to.startsWith('PC'));
    expect(pings.length).toBeGreaterThan(0);
    expect(pings.every((m) => m.allowed)).toBe(true);
  });

  for (const n of [1, 2, 3, 4, 5, MAX_OFFICES]) {
    it(`${n} office(s): builds, exports to PKT with every cable and no warning, positive coordinates`, async () => {
      const b = bundle(n);
      expect(b.design.messages.filter((m) => m.level === 'error')).toEqual([]);
      const { bytes, result } = await exportPkt(b, load);
      expect(result.warnings).toEqual([]);
      expect(result.links).toBe(b.design.links.length);
      const xml = await decodePkt(bytes);
      const xs = [...xml.matchAll(/<LOGICAL>\s*<X>(-?[\d.]+)<\/X>\s*<Y>(-?[\d.]+)<\/Y>/g)];
      expect(xs.length).toBeGreaterThan(0);
      for (const m of xs) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(0);
        expect(Number(m[2])).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it('the drawing is a tree: central router on top, no two devices on the same spot', () => {
    const { nodes } = buildGraph(buildDesign(officesProject('Offices', '10.0.0.0/16', DEFAULT_OFFICES)));
    const at = new Map(nodes.map((n) => [n.id, n]));
    expect(at.get('R3')!.y).toBeLessThan(at.get('R1')!.y);
    expect(at.get('R1')!.y).toBe(at.get('R2')!.y);
    expect(at.get('R1')!.y).toBeLessThan(at.get('SW1')!.y);
    expect(at.get('R3')!.x).toBeCloseTo((at.get('R1')!.x + at.get('R2')!.x) / 2, 5);
    const spots = new Set(nodes.map((n) => `${n.x}|${n.y}`));
    expect(spots.size).toBe(nodes.length);
  });

  it('clamps silly numbers', () => {
    const p = officesProject('x', '10.0.0.0/16', { offices: 99, pcs: -3, phones: 0, printers: 0 });
    expect(p.networks.filter((n) => n.type === 'LAN')).toHaveLength(MAX_OFFICES);
  });
});
