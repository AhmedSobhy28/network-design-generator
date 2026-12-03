import { describe, expect, it } from 'vitest';
import { buildDesign } from '../src/engine/build';
import { AREA_DEVICES } from '../src/utils/offices';
import { areasProject } from '../src/utils/offices';
import { moveDevice } from '../src/utils/move';

void AREA_DEVICES;
describe('moving a device between networks', () => {
  const mk = (a: number, b: number) => areasProject('t', '10.0.0.0/16', [{ name: 'A', counts: { pc: a } }, { name: 'B', counts: { pc: b } }]).project;
  it('moves a PC to a LAN with room', () => {
    const p = mk(3, 3);
    const d = buildDesign(p);
    const lanB = p.networks.find((n) => n.name === 'B')!.id;
    const r = moveDevice(p, d, 'PC1', lanB);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const d2 = buildDesign(r.project);
      expect(d2.devices.filter((x) => x.category === 'pc' && x.networkIds[0] === lanB)).toHaveLength(4);
      expect(d2.devices.filter((x) => x.category === 'pc')).toHaveLength(6);
    }
  });
  it('refuses when the target switch is full', () => {
    // The switches hold a fixed number of PCs; the first count where one more PC would need a new switch must be refused.
    let refused = 0;
    for (let n = 1; n <= 40; n += 1) {
      const p0 = mk(3, n);
      const lanB0 = p0.networks.find((x) => x.name === 'B')!.id;
      // pin B to one switch so a full switch cannot grow silently
      const p = { ...p0, devices: p0.devices.map((x) => (x.category === 'switch' && x.networks[0] === lanB0 ? { ...x, quantity: 1 } : x)) };
      const d = buildDesign(p);
      const lanB = p.networks.find((x) => x.name === 'B')!.id;
      const r = moveDevice(p, d, 'PC1', lanB);
      const autoBefore = d.devices.filter((x) => x.auto && x.category === 'switch' && x.networkIds[0] === lanB).length;
      const after = r.ok ? buildDesign(r.project) : null;
      if (!r.ok) refused += 1;
      else expect(after!.devices.filter((x) => x.auto && x.category === 'switch' && x.networkIds[0] === lanB).length).toBe(autoBefore);
    }
    expect(refused).toBeGreaterThan(0);
  });
  it('refuses a move into the same network and non end devices', () => {
    const p = mk(3, 3);
    const d = buildDesign(p);
    expect(moveDevice(p, d, 'PC1', p.networks[0].id).ok).toBe(false);
    expect(moveDevice(p, d, 'SW1', p.networks[1].id).ok).toBe(false);
  });
});
