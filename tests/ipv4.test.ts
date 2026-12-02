import { describe, expect, it } from 'vitest';

import {
  intToIp,
  ipToInt,
  isValidIp,
  maskToWildcard,
  parseCidr,
  prefixToMask,
  subnetInfo,
} from '../src/utils/ipv4';

describe('IPv4 utilities', () => {
  describe('ipToInt', () => {
    it('converts 0.0.0.0', () => {
      expect(ipToInt('0.0.0.0')).toBe(0);
    });

    it('converts 255.255.255.255 without signed overflow', () => {
      expect(ipToInt('255.255.255.255')).toBe(0xffffffff);
    });

    it('converts a typical private address', () => {
      expect(ipToInt('192.168.1.1')).toBe(3232235777);
    });

    it('throws for invalid IPv4 addresses', () => {
      expect(() => ipToInt('256.1.1.1')).toThrow();
      expect(() => ipToInt('192.168.1')).toThrow();
      expect(() => ipToInt('192.168.01.1')).toThrow();
    });
  });

  describe('intToIp', () => {
    it('converts zero', () => {
      expect(intToIp(0)).toBe('0.0.0.0');
    });

    it('converts the maximum unsigned 32-bit value', () => {
      expect(intToIp(0xffffffff)).toBe('255.255.255.255');
    });

    it('converts values above the signed 32-bit boundary', () => {
      expect(intToIp(2147483648)).toBe('128.0.0.0');
    });

    it('rejects invalid integers', () => {
      expect(() => intToIp(-1)).toThrow();
      expect(() => intToIp(4294967296)).toThrow();
      expect(() => intToIp(1.5)).toThrow();
    });
  });

  describe('IPv4 conversion round trips', () => {
    it('preserves addresses through integer conversion', () => {
      const addresses = [
        '0.0.0.0',
        '1.2.3.4',
        '10.0.0.1',
        '127.0.0.1',
        '128.0.0.0',
        '172.16.10.20',
        '192.168.1.254',
        '255.255.255.255',
      ];

      for (const address of addresses) {
        expect(intToIp(ipToInt(address))).toBe(address);
      }
    });

    it('round-trips a large deterministic collection', () => {
      let seed = 123456789;

      for (let index = 0; index < 1000; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;

        const address = intToIp(seed);

        expect(ipToInt(address)).toBe(seed);
      }
    });
  });

  describe('isValidIp', () => {
    it.each([
      '0.0.0.0',
      '255.255.255.255',
      '192.168.1.1',
      '10.0.0.1',
      '127.0.0.1',
    ])('accepts valid address %s', (address) => {
      expect(isValidIp(address)).toBe(true);
    });

    it.each([
      '',
      '256.0.0.1',
      '192.168.1',
      '192.168.1.1.1',
      '192.168.-1.1',
      '192.168.1.01',
      '192.168.1.1 ',
      'abc.def.ghi.jkl',
    ])('rejects invalid address %s', (address) => {
      expect(isValidIp(address)).toBe(false);
    });
  });

  describe('prefixToMask', () => {
    it('generates a /0 mask', () => {
      expect(prefixToMask(0)).toBe('0.0.0.0');
    });

    it('generates a /8 mask', () => {
      expect(prefixToMask(8)).toBe('255.0.0.0');
    });

    it('generates a /16 mask', () => {
      expect(prefixToMask(16)).toBe('255.255.0.0');
    });

    it('generates a /24 mask', () => {
      expect(prefixToMask(24)).toBe('255.255.255.0');
    });

    it('generates a /30 mask', () => {
      expect(prefixToMask(30)).toBe('255.255.255.252');
    });

    it('generates a /31 mask', () => {
      expect(prefixToMask(31)).toBe('255.255.255.254');
    });

    it('generates a /32 mask', () => {
      expect(prefixToMask(32)).toBe('255.255.255.255');
    });

    it('rejects invalid prefixes', () => {
      expect(() => prefixToMask(-1)).toThrow();
      expect(() => prefixToMask(33)).toThrow();
      expect(() => prefixToMask(1.5)).toThrow();
    });
  });

  describe('maskToWildcard', () => {
    it('converts a /24 mask', () => {
      expect(maskToWildcard('255.255.255.0')).toBe('0.0.0.255');
    });

    it('converts a /30 mask', () => {
      expect(maskToWildcard('255.255.255.252')).toBe('0.0.0.3');
    });

    it('converts a /32 mask', () => {
      expect(maskToWildcard('255.255.255.255')).toBe('0.0.0.0');
    });

    it('converts a /0 mask', () => {
      expect(maskToWildcard('0.0.0.0')).toBe('255.255.255.255');
    });

    it('rejects non-contiguous masks', () => {
      expect(() => maskToWildcard('255.0.255.0')).toThrow();
      expect(() => maskToWildcard('255.255.254.255')).toThrow();
    });
  });

  describe('parseCidr', () => {
    it('parses a normal network', () => {
      expect(parseCidr('192.168.1.0/24')).toEqual({
        network: '192.168.1.0',
        prefix: 24,
      });
    });

    it('canonicalizes host bits', () => {
      expect(parseCidr('192.168.1.123/24')).toEqual({
        network: '192.168.1.0',
        prefix: 24,
      });
    });

    it('supports /0', () => {
      expect(parseCidr('192.168.1.1/0')).toEqual({
        network: '0.0.0.0',
        prefix: 0,
      });
    });

    it('supports /32', () => {
      expect(parseCidr('10.0.0.5/32')).toEqual({
        network: '10.0.0.5',
        prefix: 32,
      });
    });

    it('rejects invalid CIDR notation', () => {
      expect(() => parseCidr('192.168.1.1')).toThrow();
      expect(() => parseCidr('192.168.1.1/33')).toThrow();
      expect(() => parseCidr('192.168.1.1/-1')).toThrow();
      expect(() => parseCidr('256.0.0.1/24')).toThrow();
      expect(() => parseCidr('192.168.1.1/24/10')).toThrow();
    });
  });

  describe('subnetInfo', () => {
    it('calculates a /24 subnet', () => {
      expect(subnetInfo('192.168.1.0', 24)).toEqual({
        network: '192.168.1.0',
        prefix: 24,
        mask: '255.255.255.0',
        wildcard: '0.0.0.255',
        firstHost: '192.168.1.1',
        lastHost: '192.168.1.254',
        broadcast: '192.168.1.255',
        usableHosts: 254,
      });
    });

    it('calculates a /30 subnet correctly', () => {
      const result = subnetInfo('10.0.0.0', 30);

      expect(result.firstHost).toBe('10.0.0.1');
      expect(result.lastHost).toBe('10.0.0.2');
      expect(result.broadcast).toBe('10.0.0.3');
      expect(result.usableHosts).toBe(2);
    });

    it('treats both /31 addresses as usable', () => {
      const result = subnetInfo('10.0.0.0', 31);

      expect(result.firstHost).toBe('10.0.0.0');
      expect(result.lastHost).toBe('10.0.0.1');
      expect(result.broadcast).toBe('10.0.0.1');
      expect(result.usableHosts).toBe(2);
    });

    it('treats a /32 address as its only usable host', () => {
      const result = subnetInfo('10.0.0.1', 32);

      expect(result.firstHost).toBe('10.0.0.1');
      expect(result.lastHost).toBe('10.0.0.1');
      expect(result.broadcast).toBe('10.0.0.1');
      expect(result.usableHosts).toBe(1);
    });

    it('handles the maximum IPv4 address without overflow', () => {
      const result = subnetInfo('255.255.255.255', 32);

      expect(result.network).toBe('255.255.255.255');
      expect(result.broadcast).toBe('255.255.255.255');
      expect(result.usableHosts).toBe(1);
    });

    it('canonicalizes non-network input', () => {
      const result = subnetInfo('192.168.1.123', 24);

      expect(result.network).toBe('192.168.1.0');
      expect(result.broadcast).toBe('192.168.1.255');
    });

    it('rejects invalid network addresses', () => {
      expect(() => subnetInfo('300.0.0.1', 24)).toThrow();
    });

    it('rejects invalid prefixes', () => {
      expect(() => subnetInfo('10.0.0.0', -1)).toThrow();
      expect(() => subnetInfo('10.0.0.0', 33)).toThrow();
    });

    it('maintains consistent subnet calculations for all prefixes', () => {
      for (let prefix = 0; prefix <= 32; prefix++) {
        const result = subnetInfo('10.20.30.40', prefix);

        expect(result.prefix).toBe(prefix);
        expect(result.mask).toBe(prefixToMask(prefix));
        expect(result.wildcard).toBe(
          maskToWildcard(result.mask),
        );

        expect(
          ipToInt(result.network) & ipToInt(result.mask),
        ).toBe(ipToInt(result.network));

        expect(
          ipToInt(result.broadcast) - ipToInt(result.network) + 1,
        ).toBe(Math.pow(2, 32 - prefix));
      }
    });
  });
});
