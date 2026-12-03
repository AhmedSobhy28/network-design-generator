import { describe, expect, it } from 'vitest';
import { buildAll } from '../src/hooks/useDesign';
import { buildCablingTable } from '../src/generators/cabling';
import { checkLink } from '../src/engine/manual';
import { areasProject } from '../src/utils/offices';

const mk = (counts: Record<string, number>) => buildAll(areasProject('w', '10.0.0.0/16', [{ name: 'A', counts }]).project);

describe('smartphones and tablets (Wi-Fi only)', () => {
  it('attach to the access point of their LAN with no cable', () => {
    const r = mk({ pc: 2, ap: 1, smartphone: 2, tablet: 1 });
    expect(r.errors).toEqual([]);
    const w = r.design.wireless ?? [];
    expect(w).toHaveLength(3);
    const apName = r.design.devices.find((d) => d.category === 'ap')!.name;
    expect(w.every((x) => x.ap === apName)).toBe(true);
    // no cable row and no link for the phones
    const names = new Set(w.map((x) => x.device));
    expect(r.design.links.some((l) => names.has(l.from.device) || names.has(l.to.device))).toBe(false);
    expect(buildCablingTable(r.design).some((c) => names.has(c.from) || names.has(c.to))).toBe(false);
    // they still get an address from the LAN plan
    expect(r.design.addresses.filter((a) => names.has(a.device))).toHaveLength(3);
  });
  it('never forces an access point: with none, phones stay unconnected with a note', () => {
    const r = mk({ pc: 1, smartphone: 1 });
    expect(r.errors).toEqual([]);
    expect(r.design.devices.some((d) => d.category === 'ap')).toBe(false);
    expect(r.design.wireless ?? []).toHaveLength(0);
    expect(r.design.messages.some((m) => m.text.includes('no access point'))).toBe(true);
    expect(r.design.addresses.some((a) => a.device === 'SPH1')).toBe(true);
  });
  it('uses the Wi-Fi of a home gateway when there is no access point', () => {
    const r = buildAll(areasProject('w', '10.0.0.0/16', [{ name: 'A', counts: { pc: 1, smartphone: 1 } }], { homeGateway: true }).project);
    expect(r.errors).toEqual([]);
    expect(r.design.wireless).toEqual([{ device: 'SPH1', ap: 'R1', networkId: expect.any(String) }]);
  });
  it('cannot be cabled by hand', () => {
    const r = mk({ pc: 1, ap: 1, smartphone: 1 });
    const c = checkLink(r.design, 'SPH1', 'SW1');
    expect(c.ok).toBe(false);
  });
});
