import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { buildMatrix } from '../src/generators/matrix';
import { traceLabel, tracePing } from '../src/generators/trace';
import type { Design } from '../src/types/project';
import { TEMPLATES, templateProject } from '../src/utils/templates';

const t = TEMPLATES.find((x) => x.id === 'school')!;
const project = templateProject(t, t.areas, t.name, '10.0.0.0/16', true).project;
const design = buildDesign(project);
const matrix = buildMatrix(design);
const pcs = design.devices.filter((d) => d.category === 'pc');
const lan = (d: { networkIds: string[] }) => d.networkIds[0];

/** The cable (or Wi-Fi link) a step says the packet crossed. */
function linkOf(d: Design, id: string): { a: string; b: string } | undefined {
  const l = d.links.find((x) => x.id === id);
  if (l) return { a: l.from.device, b: l.to.device };
  const w = (d.wireless ?? []).find((x) => `W-${x.device}` === id);
  return w ? { a: w.ap, b: w.device } : undefined;
}

/** Every hop after the first must ride a cable that really joins it to the hop before. */
function hopsAreReal(d: Design, trace: ReturnType<typeof tracePing>): boolean {
  return trace.steps.slice(1).every((s, i) => {
    const link = s.edgeId ? linkOf(d, s.edgeId) : undefined;
    const before = trace.steps[i].device;
    return !!link && ((link.a === before && link.b === s.device) || (link.b === before && link.a === s.device));
  });
}

describe('the traced ping route', () => {
  it('walks the cables from one PC to another in the same LAN', () => {
    const a = pcs[0];
    const b = pcs.find((p) => p.name !== a.name && lan(p) === lan(a))!;
    const trace = tracePing(design, matrix, a.name, b.name);
    expect(trace.ok).toBe(true);
    expect(trace.steps[0].device).toBe(a.name);
    expect(trace.steps[trace.steps.length - 1].device).toBe(b.name);
    expect(trace.steps.length).toBeGreaterThanOrEqual(2);
    expect(hopsAreReal(design, trace)).toBe(true);
    expect(traceLabel(trace).startsWith(a.name)).toBe(true);
  });

  it('goes out through the gateway and back in on the other side', () => {
    const a = pcs[0];
    const b = pcs.find((p) => lan(p) !== lan(a))!;
    const trace = tracePing(design, matrix, a.name, b.name);
    expect(trace.ok).toBe(true);
    expect(trace.steps[0].device).toBe(a.name);
    expect(trace.steps[trace.steps.length - 1].device).toBe(b.name);
    expect(hopsAreReal(design, trace)).toBe(true);
    // a router has to be crossed somewhere in the middle
    const middle = trace.steps.slice(1, -1).map((s) => s.device);
    expect(middle.some((n) => design.devices.find((d) => d.name === n && d.category === 'router'))).toBe(true);
  });

  it('stops at the gateway when a LAN is isolated, and says why', () => {
    const nets = project.networks.map((n, i) => (n.type === 'LAN' && i === 0 ? { ...n, isolated: true } : n));
    const d = buildDesign({ ...project, networks: nets });
    const m = buildMatrix(d);
    const a = d.devices.find((x) => x.category === 'pc' && x.networkIds[0] === nets[0].id)!;
    const b = d.devices.find((x) => x.category === 'pc' && x.networkIds[0] !== nets[0].id)!;
    const trace = tracePing(d, m, a.name, b.name);
    expect(trace.ok).toBe(false);
    expect(trace.reason).toContain('isolated');
    const stop = trace.steps[trace.steps.length - 1].device;
    expect(trace.stopAt).toBe(stop);
    expect(d.devices.find((x) => x.name === stop)?.category).toBe('router');
    expect(hopsAreReal(d, trace)).toBe(true);
  });

  it('stops where the cable is missing instead of drawing a path that is not there', () => {
    const d0 = buildDesign(project);
    const victim = d0.devices.find((x) => x.category === 'pc')!;
    const loose: Design = { ...d0, links: d0.links.filter((l) => l.from.device !== victim.name && l.to.device !== victim.name) };
    const a = d0.devices.find((x) => x.category === 'pc' && x.networkIds[0] !== victim.networkIds[0])!;
    const trace = tracePing(loose, buildMatrix(loose), a.name, victim.name);
    expect(trace.ok).toBe(false);
    expect(trace.steps[0].device).toBe(a.name);
    // the route never pretends to arrive
    expect(trace.steps[trace.steps.length - 1].device).not.toBe(victim.name);
    expect(trace.stopAt).toBe(trace.steps[trace.steps.length - 1].device);
    expect(hopsAreReal(loose, trace)).toBe(true);
  });

  it('gives a plain answer for bad input, not a crash', () => {
    expect(tracePing(design, matrix, 'NOPE', pcs[0].name).steps).toEqual([]);
    expect(tracePing(design, matrix, pcs[0].name, pcs[0].name).steps).toEqual([]);
    expect(tracePing(design, matrix, 'R1', pcs[0].name).ok).toBe(false);
  });
});
