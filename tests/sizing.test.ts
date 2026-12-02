import { describe, expect, it } from 'vitest';

import { sizeVlans } from '../src/engine/sizing';
import type { Requirements } from '../src/types/network';

function req(depts: number, extra: Partial<Requirements> = {}): Requirements {
  return {
    purpose: 'office',
    departments: Array.from({ length: depts }, (_, i) => ({
      name: `D${i + 1}`,
      pcs: 10,
      printers: 0,
    })),
    servers: 2,
    guestWifi: true,
    redundancy: false,
    baseBlock: '10.0.0.0/16',
    ...extra,
  } as Requirements;
}

describe('sizeVlans', () => {
  it('numbers departments 10, 20, 30 in input order', () => {
    const ids = sizeVlans(req(3)).filter((v) => v.name.startsWith('D')).map((v) => v.id);
    expect(ids).toEqual([10, 20, 30]);
  });

  it('never gives two VLANs the same id, even with 25 departments', () => {
    const ids = sizeVlans(req(25)).map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('skips the fixed ids 99, 100, 110 and 200 for departments', () => {
    const depts = sizeVlans(req(25)).filter((v) => v.name.startsWith('D'));
    for (const d of depts) {
      expect([99, 100, 110, 200]).not.toContain(d.id);
    }
    expect(depts[9].id).toBe(120);
  });

  it('uses integer math for growth: 100 devices need 131 hosts', () => {
    const vlan = sizeVlans(req(1, { departments: [{ name: 'A', pcs: 100, printers: 0 }] } as Partial<Requirements>)).find((v) => v.name === 'A');
    expect(vlan?.requiredHosts).toBe(131);
  });
});
