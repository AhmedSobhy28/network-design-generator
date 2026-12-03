import { describe, expect, it } from 'vitest';
import { buildDesign } from '../src/engine/build';
import { buildAll } from '../src/hooks/useDesign';
import { autoNetworks } from '../src/utils/autonets';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { decodePkt, exportPkt } from '../src/exports/pkt';
import type { Project } from '../src/types/project';

const proj = (devs: Array<[string, string, number]>, wanted?: number): Project => ({
  name: 't',
  baseBlock: '10.0.0.0/16',
  networks: [],
  devices: devs.map(([category, model, quantity], i) => ({ id: `d${i}`, category: category as never, model, quantity, networks: [] })),
  wantedNetworks: wanted,
});

describe('one switch = one network', () => {
  it('1 router, 2 switches, 4 PCs makes 3 networks with 2 PCs per switch', () => {
    const a = autoNetworks(proj([['router', '2911', 1], ['switch', '2960-24TT', 2], ['pc', 'PC-PT', 4]], 3));
    expect(a.networkCount).toBe(3);
    expect(a.notes.some((n) => n.includes('asked'))).toBe(false);
    const r = buildAll(a.project);
    expect(r.errors).toEqual([]);
    const perLan = (id: string) => r.design.devices.filter((d) => d.category === 'pc' && d.networkIds[0] === id).length;
    expect(a.project.networks.map((n) => perLan(n.id))).toEqual([2, 2]);
  });
  it('shares an odd number evenly', () => {
    const a = autoNetworks(proj([['router', '2911', 1], ['switch', '2960-24TT', 3], ['pc', 'PC-PT', 7]]));
    const r = buildAll(a.project);
    expect(r.errors).toEqual([]);
    expect(a.project.networks.map((n) => r.design.devices.filter((d) => d.category === 'pc' && d.networkIds[0] === n.id).length)).toEqual([3, 2, 2]);
  });
  it('notes a mismatch with the number the person asked for, and still builds', () => {
    const a = autoNetworks(proj([['router', '2911', 1], ['switch', '2960-24TT', 2], ['pc', 'PC-PT', 4]], 5));
    expect(a.notes.join(' ')).toContain('asked for 5');
    expect(buildAll(a.project).errors).toEqual([]);
  });
  it('no switch or several routers fall back to one network without failing', () => {
    expect(buildAll(autoNetworks(proj([['router', '2911', 1], ['pc', 'PC-PT', 3]])).project).errors).toEqual([]);
    expect(buildAll(autoNetworks(proj([['router', '2911', 2], ['switch', '2960-24TT', 2], ['pc', 'PC-PT', 3]])).project).errors).toEqual([]);
  });
  it('mixed device kinds stay in blocks and every device is kept', () => {
    const a = autoNetworks(proj([['router', '2911', 1], ['switch', '2960-24TT', 2], ['pc', 'PC-PT', 3], ['printer', 'Printer-PT', 1]]));
    const r = buildAll(a.project);
    expect(r.errors).toEqual([]);
    expect(r.design.devices.filter((d) => d.category === 'pc')).toHaveLength(3);
    expect(r.design.devices.filter((d) => d.category === 'printer')).toHaveLength(1);
  });
});

const pktFiles = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const loadPkt = async (file: string): Promise<unknown> => JSON.parse(pktFiles[`../public/pkt/${file}`]);

describe('several routers', () => {
  it('Ahmed case exports to PKT with every cable, no warning, and every ping has a reason', async () => {
    const a = autoNetworks(proj([['router', '2911', 3], ['switch', '2960-24TT', 4], ['pc', 'PC-PT', 8], ['ipphone', '7960', 4], ['printer', 'Printer-PT', 4]], 7));
    const r = buildAll(a.project);
    const b = { design: r.design, configs: generateConfigs(r.design), matrix: buildMatrix(r.design), cabling: buildCablingTable(r.design), generatedAt: 'x' };
    const { bytes, result } = await exportPkt(b, loadPkt);
    expect(result.warnings).toEqual([]);
    expect(result.links).toBe(r.design.links.length);
    expect((await decodePkt(bytes)).length).toBeGreaterThan(1000);
    expect(b.matrix.every((m) => m.reason.length > 0)).toBe(true);
    expect(r.design.subnets.filter((x) => x.type === 'LAN')).toHaveLength(4);
  });
  it('3 routers, 4 switches, 8 PCs, 4 phones, 4 printers = 7 networks and builds', () => {
    const a = autoNetworks(proj([['router', '2911', 3], ['switch', '2960-24TT', 4], ['pc', 'PC-PT', 8], ['ipphone', '7960', 4], ['printer', 'Printer-PT', 4]], 7));
    expect(a.networkCount).toBe(7);
    expect(a.notes.some((n) => n.includes('asked'))).toBe(false);
    const r = buildAll(a.project);
    expect(r.errors).toEqual([]);
    expect(r.design.devices.filter((d) => d.category === 'router').length).toBe(3);
    expect(r.design.devices.filter((d) => d.category === 'pc').length).toBe(8);
    expect(r.matrix.length).toBeGreaterThan(0);
    expect(r.matrix.every((m) => m.allowed)).toBe(true);
    for (const n of a.project.networks.filter((x) => x.type === 'LAN')) {
      const inLan = (c: string) => r.design.devices.filter((d) => d.category === c && d.networkIds[0] === n.id).length;
      expect([inLan('pc'), inLan('ipphone'), inLan('printer')]).toEqual([2, 1, 1]);
    }
  });
  it('sweep: 2 to 4 routers with 1 to 4 switches builds without errors', () => {
    const bad: string[] = [];
    for (let rt = 2; rt <= 4; rt += 1) for (let sw = 1; sw <= 4; sw += 1) {
      const a = autoNetworks(proj([['router', '2911', rt], ['switch', '2960-24TT', sw], ['pc', 'PC-PT', 6]]));
      const r = buildAll(a.project);
      if (r.errors.length) bad.push(`${rt}r ${sw}s: ${String(r.errors[0])}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('router ports', () => {
  it('1 router with 8 switches builds: neighbouring switches share a network and a note says so', () => {
    const a = autoNetworks(proj([['router', '2911', 1], ['switch', '2960-24TT', 8], ['pc', 'PC-PT', 16]]));
    const r = buildAll(a.project);
    expect(r.errors).toEqual([]);
    expect(a.networkCount).toBeLessThan(9);
    expect(a.notes.some((n) => n.includes('enough ports'))).toBe(true);
    expect(r.design.devices.filter((d) => d.category === 'pc').length).toBe(16);
  });
  it('sweep: 1 to 4 routers with 1 to 9 switches always builds', () => {
    const bad: string[] = [];
    for (let rt = 1; rt <= 4; rt += 1) for (let sw = 1; sw <= 9; sw += 1) {
      const a = autoNetworks(proj([['router', '2911', rt], ['switch', '2960-24TT', sw], ['pc', 'PC-PT', sw * 2]]));
      const r = buildAll(a.project);
      if (r.errors.length) bad.push(`${rt}r ${sw}s`);
    }
    expect(bad).toEqual([]);
  });
});

describe('router tree', () => {
  it('builds 7 routers, 8 switches and 32 PCs (sketch) without errors', () => {
    const a = autoNetworks(proj([['router', '2911', 7], ['switch', '2960-24TT', 8], ['pc', 'PC-PT', 32]], 15));
    const d = buildDesign(a.project);
    expect(d.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(a.networkCount).toBe(15);
    expect(d.devices.length).toBe(47);
    expect(d.links.filter((l) => l.kind === 'wan').length).toBe(6);
  });
});

describe('router tree sweep', () => {
  it('5 to 8 routers with 1 to 10 switches always builds', () => {
    for (let r = 5; r <= 8; r += 1) {
      for (let sw = 1; sw <= 10; sw += 1) {
        const a = autoNetworks(proj([['router', '2911', r], ['switch', '2960-24TT', sw], ['pc', 'PC-PT', sw * 3]]));
        const errs = buildDesign(a.project).messages.filter((m) => m.level === 'error');
        expect({ r, sw, errs }).toEqual({ r, sw, errs: [] });
      }
    }
  });
});
