import { describe, expect, it } from 'vitest';

import { buildAll } from '../src/hooks/useDesign';
import { layoutDevices, levelOf } from '../src/utils/layout';
import { PRESETS } from '../src/utils/presets';

describe('layoutDevices', () => {
  it('places every device exactly once and never on top of another', () => {
    for (const p of PRESETS) {
      const { design } = buildAll(p.requirements);
      const placed = layoutDevices(design.devices);
      expect(placed).toHaveLength(design.devices.length);
      const spots = new Set(placed.map((q) => `${q.x},${q.y}`));
      expect(spots.size).toBe(placed.length);
    }
  });

  it('draws router above firewall above core above access switches above hosts', () => {
    expect(levelOf('router', 'R1')).toBeLessThan(levelOf('firewall', 'FW1'));
    expect(levelOf('firewall', 'FW1')).toBeLessThan(levelOf('l3switch', 'CORE'));
    expect(levelOf('switch', 'CORE')).toBe(levelOf('l3switch', 'CORE'));
    expect(levelOf('l3switch', 'CORE')).toBeLessThan(levelOf('switch', 'SW1'));
    expect(levelOf('switch', 'SW1')).toBeLessThan(levelOf('pc', 'PCS-10'));
  });

  it('is deterministic', () => {
    const { design } = buildAll(PRESETS[2].requirements);
    expect(layoutDevices(design.devices)).toEqual(layoutDevices(design.devices));
  });
});

describe('buildAll', () => {
  it('builds every preset without error and with one config per device', () => {
    for (const p of PRESETS) {
      const r = buildAll(p.requirements);
      expect(r.error).toBeNull();
      expect(r.configs.length).toBe(r.design.devices.filter((d) => ['router', 'switch', 'l3switch', 'firewall'].includes(d.kind)).length);
      expect(r.matrix.length).toBeGreaterThan(0);
      expect(r.cabling.length).toBe(r.design.links.length);
    }
  });

  it('reports an error instead of throwing when the base block is invalid', () => {
    const r = buildAll({ ...PRESETS[0].requirements, baseBlock: 'not-a-cidr' });
    expect(r.error).not.toBeNull();
  });

  it('reports an error when the base block is too small', () => {
    const r = buildAll({ ...PRESETS[2].requirements, baseBlock: '192.168.1.0/24' });
    expect(r.error).not.toBeNull();
  });
});
