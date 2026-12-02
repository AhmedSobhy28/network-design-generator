import { describe, expect, it } from 'vitest';

import type { Vlan } from '../src/types/network';

import {
  intToIp,
  ipToInt,
  parseCidr,
} from '../src/utils/ipv4';

import { allocate } from '../src/engine/vlsm';

function createVlan(
  id: number,
  requiredHosts: number,
  name = `VLAN-${id}`,
): Vlan {
  return {
    id,
    name,
    devices: Math.max(0, requiredHosts - 1),
    requiredHosts,
  };
}

function getRange(subnet: {
  network: string;
  broadcast: string;
}): { start: number; end: number } {
  return {
    start: ipToInt(subnet.network),
    end: ipToInt(subnet.broadcast),
  };
}

function expectNoOverlaps(
  subnets: ReturnType<typeof allocate>,
): void {
  const ranges = subnets
    .map((subnet) => ({
      ...getRange(subnet),
      name: subnet.name,
    }))
    .sort((a, b) => a.start - b.start);

  for (let index = 1; index < ranges.length; index++) {
    expect(
      ranges[index].start,
      `${ranges[index - 1].name} overlaps ${ranges[index].name}`,
    ).toBeGreaterThan(ranges[index - 1].end);
  }
}

describe('VLSM allocation', () => {
  describe('basic VLAN allocation', () => {
    it('allocates a single VLAN from a /24', () => {
      const result = allocate(
        '192.168.1.0/24',
        [createVlan(10, 50)],
        0,
        0,
      );

      expect(result).toHaveLength(1);
      expect(result[0].network).toBe('192.168.1.0');
      expect(result[0].prefix).toBe(26);
      expect(result[0].gateway).toBe('192.168.1.1');
      expect(result[0].kind).toBe('vlan');
      expect(result[0].usableHosts).toBe(62);
    });

    it('allocates the minimum /30 for a small VLAN', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 1)],
        0,
        0,
      );

      expect(result[0].prefix).toBe(30);
      expect(result[0].usableHosts).toBe(2);
    });

    it('allocates /30 when exactly two hosts are required', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 2)],
        0,
        0,
      );

      expect(result[0].prefix).toBe(30);
    });

    it('allocates /29 when three hosts are required', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 3)],
        0,
        0,
      );

      expect(result[0].prefix).toBe(29);
      expect(result[0].usableHosts).toBe(6);
    });

    it('allocates /24 when 254 hosts are required', () => {
      const result = allocate(
        '10.0.0.0/16',
        [createVlan(10, 254)],
        0,
        0,
      );

      expect(result[0].prefix).toBe(24);
      expect(result[0].usableHosts).toBe(254);
    });

    it('uses the smallest possible subnet size', () => {
      const result = allocate(
        '10.0.0.0/16',
        [
          createVlan(10, 14),
          createVlan(20, 30),
          createVlan(30, 60),
        ],
        0,
        0,
      );

      expect(result.map((subnet) => subnet.prefix)).toEqual([
        26,
        27,
        28,
      ]);
    });
  });

  describe('VLSM sorting and alignment', () => {
    it('allocates the largest subnet first', () => {
      const result = allocate(
        '10.0.0.0/24',
        [
          createVlan(10, 10),
          createVlan(20, 100),
          createVlan(30, 20),
        ],
        0,
        0,
      );

      expect(result.map((subnet) => subnet.vlanId)).toEqual([
        20,
        30,
        10,
      ]);
    });

    it('breaks equal-size ties by ascending VLAN ID', () => {
      const result = allocate(
        '10.0.0.0/24',
        [
          createVlan(30, 10),
          createVlan(10, 10),
          createVlan(20, 10),
        ],
        0,
        0,
      );

      expect(result.map((subnet) => subnet.vlanId)).toEqual([
        10,
        20,
        30,
      ]);
    });

    it('aligns subnet boundaries correctly', () => {
      const result = allocate(
        '10.0.0.0/24',
        [
          createVlan(10, 30),
          createVlan(20, 10),
          createVlan(30, 10),
        ],
        0,
        0,
      );

      expect(result.map((subnet) => subnet.network)).toEqual([
        '10.0.0.0',
        '10.0.0.32',
        '10.0.0.48',
      ]);
    });

    it('canonicalizes the supplied base CIDR', () => {
      const result = allocate(
        '192.168.1.100/24',
        [createVlan(10, 10)],
        0,
        0,
      );

      expect(result[0].network).toBe('192.168.1.0');
    });

    it('does not mutate the original VLAN array', () => {
      const vlans = [
        createVlan(20, 50),
        createVlan(10, 10),
      ];

      const original = [...vlans];

      allocate('10.0.0.0/24', vlans, 0, 0);

      expect(vlans).toEqual(original);
    });
  });

  describe('point-to-point links', () => {
    it('allocates /30 point-to-point subnets', () => {
      const result = allocate(
        '10.0.0.0/24',
        [],
        2,
        0,
      );

      expect(result).toHaveLength(2);

      expect(result[0].name).toBe('LINK-1');
      expect(result[1].name).toBe('LINK-2');

      expect(result.every((subnet) => subnet.prefix === 30)).toBe(true);
      expect(result.every((subnet) => subnet.kind === 'p2p')).toBe(true);
      expect(result.every((subnet) => subnet.gateway === null)).toBe(true);
    });

    it('allocates links after VLAN subnets', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 30)],
        1,
        0,
      );

      expect(result).toHaveLength(2);
      expect(result[0].kind).toBe('vlan');
      expect(result[1].name).toBe('LINK-1');
      expect(result[1].network).toBe('10.0.0.32');
    });

    it('aligns point-to-point links to /30 boundaries', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 10)],
        2,
        0,
      );

      for (const subnet of result.filter((item) => item.kind === 'p2p')) {
        expect(ipToInt(subnet.network) % 4).toBe(0);
      }
    });
  });

  describe('loopbacks', () => {
    it('allocates router and core loopbacks', () => {
      const result = allocate(
        '10.0.0.0/16',
        [],
        0,
        2,
      );

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('LO-R1');
      expect(result[1].name).toBe('LO-CORE');

      expect(result.every((subnet) => subnet.prefix === 32)).toBe(true);
      expect(result.every((subnet) => subnet.kind === 'loopback')).toBe(true);
    });

    it('allocates loopbacks from the end of the base block', () => {
      const result = allocate(
        '10.0.0.0/16',
        [],
        0,
        2,
      );

      expect(result[0].network).toBe('10.0.255.255');
      expect(result[1].network).toBe('10.0.255.254');
    });

    it('keeps loopbacks inside smaller base networks', () => {
      const result = allocate(
        '192.168.1.0/24',
        [],
        0,
        2,
      );

      expect(result[0].network).toBe('192.168.1.255');
      expect(result[1].network).toBe('192.168.1.254');
    });

    it('does not overlap loopbacks with ordinary subnets', () => {
      const result = allocate(
        '10.0.0.0/24',
        [createVlan(10, 30)],
        2,
        2,
      );

      expectNoOverlaps(result);
    });

    it('supports additional loopbacks deterministically', () => {
      const result = allocate(
        '10.0.0.0/24',
        [],
        0,
        4,
      );

      expect(result.map((subnet) => subnet.name)).toEqual([
        'LO-R1',
        'LO-CORE',
        'LO-3',
        'LO-4',
      ]);
    });
  });

  describe('validation and exhaustion', () => {
    it('rejects an invalid base CIDR', () => {
      expect(() => allocate('invalid', [], 0, 0)).toThrow(
        /Invalid base network/,
      );
    });

    it('rejects an invalid base prefix', () => {
      expect(() => allocate('10.0.0.0/33', [], 0, 0)).toThrow();
    });

    it('rejects negative point-to-point counts', () => {
      expect(() => allocate('10.0.0.0/24', [], -1, 0)).toThrow();
    });

    it('rejects negative loopback counts', () => {
      expect(() => allocate('10.0.0.0/24', [], 0, -1)).toThrow();
    });

    it('rejects invalid VLAN requirements', () => {
      expect(() =>
        allocate(
          '10.0.0.0/24',
          [createVlan(10, 0)],
          0,
          0,
        ),
      ).toThrow();
    });

    it('rejects reserved VLAN IDs', () => {
      expect(() =>
        allocate(
          '10.0.0.0/24',
          [createVlan(1, 10)],
          0,
          0,
        ),
      ).toThrow(/reserved/);
    });

    it('throws when a VLAN cannot fit inside the base block', () => {
      expect(() =>
        allocate(
          '10.0.0.0/30',
          [createVlan(10, 10)],
          0,
          0,
        ),
      ).toThrow(/exhausted/);
    });

    it('throws when point-to-point links exhaust the base block', () => {
      expect(() =>
        allocate(
          '10.0.0.0/30',
          [],
          2,
          0,
        ),
      ).toThrow(/exhausted/);
    });

    it('throws when loopbacks cannot fit inside the base block', () => {
      expect(() =>
        allocate(
          '10.0.0.0/30',
          [],
          0,
          5,
        ),
      ).toThrow(/Insufficient address space/);
    });

    it('throws when a VLAN requires more hosts than IPv4 supports', () => {
      expect(() =>
        allocate(
          '0.0.0.0/0',
          [createVlan(10, 0xffffffff)],
          0,
          0,
        ),
      ).toThrow(/exceeding IPv4 subnet capacity/);
    });
  });

  describe('determinism and properties', () => {
    it('produces identical results for identical inputs', () => {
      const vlans = [
        createVlan(10, 50),
        createVlan(20, 20),
        createVlan(30, 10),
      ];

      const first = allocate('10.0.0.0/16', vlans, 2, 2);
      const second = allocate('10.0.0.0/16', vlans, 2, 2);

      expect(second).toEqual(first);
    });

    it('allocates no overlapping subnets across mixed requirements', () => {
      const result = allocate(
        '10.0.0.0/16',
        [
          createVlan(10, 100),
          createVlan(20, 50),
          createVlan(30, 25),
          createVlan(40, 10),
        ],
        3,
        2,
      );

      expectNoOverlaps(result);
    });

    it('keeps every allocated subnet inside the base network', () => {
      const base = parseCidr('172.16.0.0/20');
      const baseStart = ipToInt(base.network);
      const baseEnd = baseStart + Math.pow(2, 32 - base.prefix);

      const result = allocate(
        '172.16.0.0/20',
        [
          createVlan(10, 200),
          createVlan(20, 100),
          createVlan(30, 50),
        ],
        2,
        2,
      );

      for (const subnet of result) {
        const range = getRange(subnet);

        expect(range.start).toBeGreaterThanOrEqual(baseStart);
        expect(range.end).toBeLessThan(baseEnd);
      }
    });

    it('ensures every VLAN holds its required host count across generated inputs', () => {
      let seed = 987654321;

      for (let iteration = 0; iteration < 100; iteration++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;

        const hostCount = (seed % 500) + 1;
        const vlan = createVlan(10, hostCount);

        const result = allocate(
          '10.0.0.0/8',
          [vlan],
          0,
          0,
        );

        expect(result[0].usableHosts).toBeGreaterThanOrEqual(
          hostCount,
        );
      }
    });

    it('generates non-overlapping subnet collections across multiple deterministic inputs', () => {
      let seed = 123456789;

      for (let iteration = 0; iteration < 50; iteration++) {
        const vlans: Vlan[] = [];

        for (let index = 0; index < 5; index++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;

          vlans.push(
            createVlan(
              (index + 1) * 10,
              (seed % 100) + 1,
            ),
          );
        }

        const result = allocate(
          '10.0.0.0/16',
          vlans,
          2,
          2,
        );

        expectNoOverlaps(result);

        for (const subnet of result) {
          expect(subnet.usableHosts).toBeGreaterThanOrEqual(
            subnet.kind === 'vlan'
              ? vlans.find((vlan) => vlan.id === subnet.vlanId)!
                  .requiredHosts
              : subnet.kind === 'p2p'
                ? 2
                : 1,
          );
        }
      }
    });

    it('preserves unsigned IPv4 arithmetic near the maximum address', () => {
      const result = allocate(
        '255.255.255.0/24',
        [createVlan(10, 10)],
        0,
        2,
      );

      expect(result[0].network).toBe('255.255.255.0');
      expect(result[1].network).toBe('255.255.255.255');
      expect(result[2].network).toBe('255.255.255.254');

      expect(result.every((subnet) => {
        const address = ipToInt(subnet.network);
        return address >= 0 && address <= 0xffffffff;
      })).toBe(true);

      expect(intToIp(0xffffffff)).toBe('255.255.255.255');
    });

    it('keeps every generated subnet correctly aligned', () => {
      const result = allocate(
        '10.0.0.0/16',
        [
          createVlan(10, 100),
          createVlan(20, 50),
          createVlan(30, 20),
          createVlan(40, 10),
        ],
        3,
        2,
      );

      for (const subnet of result) {
        const blockSize = Math.pow(2, 32 - subnet.prefix);

        expect(ipToInt(subnet.network) % blockSize).toBe(0);
      }
    });

    it('returns all VLANs, links, and loopbacks exactly once', () => {
      const result = allocate(
        '10.0.0.0/16',
        [
          createVlan(10, 20),
          createVlan(20, 40),
          createVlan(30, 60),
        ],
        2,
        2,
      );

      expect(result.filter((item) => item.kind === 'vlan')).toHaveLength(3);
      expect(result.filter((item) => item.kind === 'p2p')).toHaveLength(2);
      expect(result.filter((item) => item.kind === 'loopback')).toHaveLength(2);

      expect(new Set(result.map((item) => item.name)).size).toBe(
        result.length,
      );
    });
  });
});
