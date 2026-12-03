import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { explainPing } from '../src/generators/why';
import { buildMatrix } from '../src/generators/matrix';
import { TEMPLATES, templateProject } from '../src/utils/templates';

const t = TEMPLATES.find((x) => x.id === 'school')!;
const project = templateProject(t, t.areas, t.name, '10.0.0.0/16', true).project;
const design = buildDesign(project);
const matrix = buildMatrix(design);
const pcs = design.devices.filter((d) => d.category === 'pc');
const lan = (d: { networkIds: string[] }) => d.networkIds[0];

describe('why will it ping', () => {
  it('same LAN works and says no router is involved', () => {
    const a = pcs[0];
    const b = pcs.find((p) => p.name !== a.name && lan(p) === lan(a))!;
    const r = explainPing(design, matrix, a.name, b.name);
    expect(r.ok).toBe(true);
    expect(r.steps.join(' ')).toContain('Same LAN');
    expect(r.command).toMatch(/^ping 10\./);
  });
  it('different LANs work through the gateway and mention pasting configs', () => {
    const a = pcs[0];
    const b = pcs.find((p) => lan(p) !== lan(a))!;
    const r = explainPing(design, matrix, a.name, b.name);
    expect(r.ok).toBe(true);
    expect(r.steps.join(' ')).toContain('gateway');
    expect(r.steps.join(' ')).toContain('paste');
  });
  it('an isolated LAN fails with the isolation reason', () => {
    const nets = project.networks.map((n, i) => (n.type === 'LAN' && i === 0 ? { ...n, isolated: true } : n));
    const d = buildDesign({ ...project, networks: nets });
    const m = buildMatrix(d);
    const a = d.devices.find((x) => x.category === 'pc' && x.networkIds[0] === nets[0].id)!;
    const b = d.devices.find((x) => x.category === 'pc' && x.networkIds[0] !== nets[0].id)!;
    const r = explainPing(d, m, a.name, b.name);
    expect(r.ok).toBe(false);
    expect(r.summary).toContain('isolated');
  });
  it('bad input gives a plain message, not a crash', () => {
    expect(explainPing(design, matrix, 'NOPE', pcs[0].name).ok).toBe(false);
    expect(explainPing(design, matrix, pcs[0].name, pcs[0].name).ok).toBe(false);
    expect(explainPing(design, matrix, 'R1', pcs[0].name).ok).toBe(false);
  });
});
