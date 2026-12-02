import { describe, expect, it } from 'vitest';
import { generateDesign } from '../src/engine/design';
import type { Requirements } from '../src/types/network';

function makeReq(overrides: Partial<Requirements> = {}): Requirements {
  return {
    purpose: 'office',
    departments: [
      { name: 'Sales', pcs: 10, printers: 1 },
      { name: 'HR', pcs: 8, printers: 1 },
    ],
    servers: 2,
    guestWifi: true,
    redundancy: false,
    baseBlock: '10.0.0.0/16',
    ...overrides,
  };
}

describe('design module and ACL generation', () => {
  it('allocates p2pCount = 0 for roas, 1 for l3core without firewall, and 2 with firewall', () => {
    const roasDesign = generateDesign(
      makeReq({ purpose: 'office', departments: [{ name: 'Ops', pcs: 5, printers: 0 }], servers: 1 }),
    );
    expect(roasDesign.mode).toBe('roas');
    expect(roasDesign.subnets.filter((s) => s.kind === 'p2p')).toHaveLength(0);
    expect(roasDesign.subnets.filter((s) => s.kind === 'loopback')).toHaveLength(1);

    const l3NoFwDesign = generateDesign(
      makeReq({
        purpose: 'office',
        departments: [{ name: 'Ops', pcs: 65, printers: 0 }],
        servers: 1,
      }),
    );
    expect(l3NoFwDesign.mode).toBe('l3core');
    expect(l3NoFwDesign.subnets.filter((s) => s.kind === 'p2p')).toHaveLength(1);
    expect(l3NoFwDesign.subnets.filter((s) => s.kind === 'loopback')).toHaveLength(2);

    const l3FwDesign = generateDesign(
      makeReq({
        purpose: 'clinic',
        departments: [{ name: 'Ops', pcs: 5, printers: 0 }],
        servers: 1,
      }),
    );
    expect(l3FwDesign.mode).toBe('l3core');
    expect(l3FwDesign.subnets.filter((s) => s.kind === 'p2p')).toHaveLength(2);
    expect(l3FwDesign.subnets.filter((s) => s.kind === 'loopback')).toHaveLength(2);
  });

  it('builds consistent top-down ACLs for IT, MGMT, GUEST, departments, PRINTERS, and SERVERS', () => {
    const design = generateDesign(
      makeReq({
        departments: [
          { name: 'Finance', pcs: 10, printers: 1 },
          { name: 'IT', pcs: 4, printers: 0 },
        ],
        servers: 2,
        guestWifi: true,
      }),
    );

    const acls = design.acls;
    expect(acls.every((r) => typeof r.note === 'string' && r.note.length > 0)).toBe(true);

    // IT (VLAN 20) permitted to any at top
    expect(acls[0]).toMatchObject({ action: 'permit', srcVlan: 20, dstVlan: 'any' });

    // MGMT (99) denied from any right after IT
    expect(acls[1]).toMatchObject({ action: 'deny', srcVlan: 'any', dstVlan: 99 });

    // No redundant self-deny 200 -> 200 or per-department deny -> 99
    expect(acls.some((r) => r.srcVlan === 200 && r.dstVlan === 200)).toBe(false);
    expect(acls.some((r) => r.srcVlan === 10 && r.dstVlan === 99)).toBe(false);

    // GUEST (200) denied to internal VLANs (10, 20, 100, 110) before permit any
    const guestRules = acls.filter((r) => r.srcVlan === 200);
    expect(guestRules.map((r) => [r.action, r.dstVlan])).toEqual([
      ['deny', 10],
      ['deny', 20],
      ['deny', 100],
      ['deny', 110],
      ['permit', 'any'],
    ]);

    // Finance (10): permit 100, permit 110, deny 20, deny 200, permit any
    const finRules = acls.filter((r) => r.srcVlan === 10);
    expect(finRules.map((r) => [r.action, r.dstVlan])).toEqual([
      ['permit', 100],
      ['permit', 110],
      ['deny', 20],
      ['deny', 200],
      ['permit', 'any'],
    ]);

    // PRINTERS (110): permit 100, deny any
    const prnRules = acls.filter((r) => r.srcVlan === 110);
    expect(prnRules.map((r) => [r.action, r.dstVlan])).toEqual([
      ['permit', 100],
      ['deny', 'any'],
    ]);

    // SERVERS (100): permit to departments (10, 20), permit to printers (110), deny guest (200)
    const srvRules = acls.filter((r) => r.srcVlan === 100);
    expect(srvRules.map((r) => [r.action, r.dstVlan])).toEqual([
      ['permit', 10],
      ['permit', 20],
      ['permit', 110],
      ['deny', 200],
    ]);
  });

  it('omits printer ACL rules when no printers exist in any department', () => {
    const design = generateDesign(
      makeReq({
        departments: [{ name: 'Dev', pcs: 10, printers: 0 }],
        servers: 1,
        guestWifi: false,
      }),
    );
    expect(design.acls.some((r) => r.srcVlan === 110 || r.dstVlan === 110)).toBe(false);
  });

  it('never throws on invalid user inputs and returns empty design with error message', () => {
    const badInputs: Requirements[] = [
      makeReq({ departments: [] }),
      makeReq({ departments: [{ name: '   ', pcs: 5, printers: 0 }] }),
      makeReq({ departments: [{ name: 'Sales', pcs: -3, printers: 0 }] }),
      makeReq({ departments: [{ name: 'Empty', pcs: 0, printers: 0 }], servers: 0, guestWifi: false }),
      makeReq({ baseBlock: 'not-a-cidr' }),
      makeReq({ baseBlock: '192.168.1.0/29' }),
    ];

    for (const bad of badInputs) {
      expect(() => generateDesign(bad)).not.toThrow();
      const res = generateDesign(bad);
      expect(res.messages.some((m) => m.level === 'error')).toBe(true);
      expect(res.devices).toEqual([]);
      expect(res.subnets).toEqual([]);
    }
  });

  it('produces deterministic output across repeated calls', () => {
    const req = makeReq({
      purpose: 'school',
      departments: [
        { name: 'Staff', pcs: 20, printers: 2 },
        { name: 'Students', pcs: 45, printers: 3 },
        { name: 'IT', pcs: 4, printers: 1 },
      ],
      servers: 3,
      redundancy: true,
    });
    expect(generateDesign(req)).toEqual(generateDesign(req));
  });
});
