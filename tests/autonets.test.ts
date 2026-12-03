import { describe, expect, it } from 'vitest';
import { buildAll } from '../src/hooks/useDesign';
import { autoNetworks } from '../src/utils/autonets';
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
