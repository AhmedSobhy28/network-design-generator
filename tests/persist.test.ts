import { describe, expect, it } from 'vitest';

import { buildAll } from '../src/hooks/useDesign';
import { exportJson } from '../src/exports/json';
import { autoNetworks } from '../src/utils/autonets';
import { loadDesign, projectFromJson, saveDesign, STORAGE_KEY } from '../src/utils/persist';
import type { Project } from '../src/types/project';

const P: Project = {
  name: 'Lab',
  baseBlock: '10.0.0.0/16',
  growthPercent: 25,
  networks: [],
  devices: [
    { id: 'd0', category: 'router', model: '2911', quantity: 1, networks: [] },
    { id: 'd1', category: 'switch', model: '2960-24TT', quantity: 2, networks: [] },
    { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 4, networks: [] },
  ],
  wantedNetworks: 3,
};

function store(): { m: Map<string, string>; setItem: (k: string, v: string) => void; getItem: (k: string) => string | null } {
  const m = new Map<string, string>();
  return { m, setItem: (k, v) => void m.set(k, v), getItem: (k) => m.get(k) ?? null };
}

describe('autosave', () => {
  it('round-trips the design and the dirty flag', () => {
    const drawn = autoNetworks(P).project;
    const s = store();
    saveDesign({ project: P, drawn, dirty: true }, s);
    const back = loadDesign(s);
    expect(back?.project.name).toBe('Lab');
    expect(back?.drawn?.networks.length).toBeGreaterThan(0);
    expect(back?.dirty).toBe(true);
  });
  it('stores nothing but the design (no passwords or keys)', () => {
    const s = store();
    saveDesign({ project: P, drawn: autoNetworks(P).project }, s);
    const raw = s.m.get(STORAGE_KEY) ?? '';
    expect(raw).not.toMatch(/CHANGE_ME|secret|password|api/i);
  });
  it.each(['', 'not json', '{"project":1}', '{"project":{"name":"x"}}', '[]', 'null'])('ignores damaged storage %j', (bad) => {
    const s = store();
    s.setItem(STORAGE_KEY, bad);
    expect(loadDesign(s)).toBeNull();
  });
  it('ignores a saved design the engine cannot build', () => {
    const s = store();
    const broken = { ...P, devices: [{ id: 'x', category: 'pc', model: 'NOPE', quantity: 1, networks: [] }] };
    s.setItem(STORAGE_KEY, JSON.stringify({ v: 1, project: broken, drawn: broken }));
    expect(loadDesign(s)).toBeNull();
  });
  it('drops a saved drawing when the builder has no devices left', () => {
    // Emptying the device list is not the same as clearing the drawing, and an older save can hold
    // both. The drawing must not come back on the next visit when there is nothing to draw.
    const s = store();
    saveDesign({ project: { ...P, devices: [] }, drawn: autoNetworks(P).project, dirty: true }, s);
    const back = loadDesign(s);
    expect(back?.drawn).toBeNull();
    expect(back?.dirty).toBe(false);
    expect(back?.project.devices).toEqual([]);
  });
  it('survives a storage that throws', () => {
    expect(() => saveDesign({ project: P, drawn: null }, { setItem: () => { throw new Error('full'); } })).not.toThrow();
  });
});

describe('import JSON', () => {
  it('opens what Download > JSON wrote', () => {
    const drawn = autoNetworks(P).project;
    const r = buildAll(drawn);
    const text = exportJson({ design: r.design, configs: r.configs, matrix: r.matrix, cabling: r.cabling, generatedAt: new Date().toISOString() });
    const back = projectFromJson(text);
    expect(back.name).toBe('Lab');
    expect(buildAll(back).errors).toEqual([]);
  });
  it.each(['', 'nope', '{}', '[]', '{"design":{}}'])('gives a clear error for %j', (bad) => {
    expect(() => projectFromJson(bad)).toThrow(/Invalid|too big|usable|built/);
  });
  it('rejects a bundle whose design cannot be built', () => {
    const drawn = autoNetworks(P).project;
    const r = buildAll(drawn);
    const bundle = JSON.parse(exportJson({ design: r.design, configs: [], matrix: [], cabling: [], generatedAt: 'x' }));
    bundle.design.project.devices = [{ id: 'x', category: 'pc', model: 'NOPE', quantity: 1, networks: [] }];
    expect(() => projectFromJson(JSON.stringify(bundle))).toThrow(/cannot be built/);
  });
});
