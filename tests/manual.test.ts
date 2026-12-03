import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { checkLink, freePorts } from '../src/engine/manual';
import { decodePkt, exportPkt } from '../src/exports/pkt';
import type { ExportBundle } from '../src/exports';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { buildGraph } from '../src/utils/layout';
import { TEMPLATES, templateProject } from '../src/utils/templates';

const files = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = async (file: string): Promise<unknown> => JSON.parse(files[`../public/pkt/${file}`]);

const company = TEMPLATES.find((t) => t.id === 'company')!;
const base = () => templateProject(company, company.areas, company.name, '10.0.0.0/16', true).project;

describe('hand-drawn cables', () => {
  const d = buildDesign(base());
  const sw = d.devices.filter((x) => x.category === 'switch').map((x) => x.name);
  const pcs = d.devices.filter((x) => x.category === 'pc').map((x) => x.name);
  const printers = d.devices.filter((x) => x.category === 'printer').map((x) => x.name);

  it('refuses wrong cables with a plain reason', () => {
    const self = checkLink(d, pcs[0], pcs[0]);
    expect(self.ok).toBe(false);
    const ends = checkLink(d, pcs[0], printers[0]);
    expect(ends.ok === false && ends.reason).toContain('end devices');
    const taken = checkLink(d, pcs[0], sw[1]);
    expect(taken.ok === false && taken.reason).toContain('no free port');
    const dup = d.links.find((l) => l.from.device === sw[0] || l.to.device === sw[0])!;
    const dupR = checkLink(d, dup.from.device, dup.to.device);
    expect(dupR.ok === false && dupR.reason).toContain('already connected');
    expect(checkLink(d, 'NOPE', sw[0]).ok).toBe(false);
  });

  it('refuses a switch loop', () => {
    const p = base();
    expect(checkLink(d, sw[0], sw[2]).ok).toBe(true);
    const d2 = buildDesign({ ...p, manualLinks: [{ a: sw[0], b: sw[2] }] });
    // SW2 hangs off SW1, so a cable from SW2 to SW3 would close a loop
    const loop = checkLink(d2, sw[1], sw[2]);
    expect(loop.ok === false && loop.reason).toContain('loop');
  });

  it('a good cable is added, kept in the cables table and the PKT, and takes a free port', async () => {
    const p = { ...base(), manualLinks: [{ a: sw[0], b: sw[2] }] };
    const design = buildDesign(p);
    expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(design.links.length).toBe(d.links.length + 1);
    const m = design.links.find((l) => l.manual)!;
    expect(m.cable).toBe('Copper Cross-Over');
    expect(freePorts(design, sw[2]).length).toBe(freePorts(d, sw[2]).length - 1);
    const ports = design.links.flatMap((l) => [`${l.from.device}|${l.from.port}`, `${l.to.device}|${l.to.port}`]);
    expect(new Set(ports).size).toBe(ports.length);
    expect(buildCablingTable(design).length).toBe(design.links.length);
    const b: ExportBundle = { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
    const { result } = await exportPkt(b, load);
    expect(result.warnings).toEqual([]);
    expect(result.links).toBe(design.links.length);
  });

  it('a cable that stopped making sense is dropped with a message, not an error', () => {
    const design = buildDesign({ ...base(), manualLinks: [{ a: 'PC1', b: 'PRN1' }, { a: 'GONE', b: 'PC1' }] });
    expect(design.links.length).toBe(d.links.length);
    expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(design.messages.filter((m) => m.text.startsWith('Your cable')).length).toBe(2);
  });

  it('dragged positions are kept in the drawing and the PKT stays valid', async () => {
    const p = { ...base(), positions: { [pcs[0]]: { x: 1234, y: 321 } } };
    const design = buildDesign(p);
    const n = buildGraph(design).nodes.find((x) => x.id === pcs[0])!;
    expect([n.x, n.y]).toEqual([1234, 321]);
    const b: ExportBundle = { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
    const { bytes, result } = await exportPkt(b, load);
    expect(result.warnings).toEqual([]);
    const xml = await decodePkt(bytes);
    for (const m of xml.matchAll(/<LOGICAL>\s*<X>(-?[\d.]+)<\/X>\s*<Y>(-?[\d.]+)<\/Y>/g)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(0);
      expect(Number(m[2])).toBeGreaterThanOrEqual(0);
    }
  });
});
