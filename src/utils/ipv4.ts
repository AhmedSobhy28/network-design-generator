export interface ParsedCidr {
  network: string;
  prefix: number;
}

export interface SubnetInfo {
  network: string;
  prefix: number;
  mask: string;
  wildcard: string;
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
}

/**
 * Converts a dotted-decimal IPv4 address into an unsigned 32-bit integer.
 * Throws when the address is invalid.
 */
export function ipToInt(ip: string): number {
  if (!isValidIp(ip)) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }

  const octets = ip.split('.').map(Number);

  return (
    (((octets[0] << 24) >>> 0) +
      (octets[1] << 16) +
      (octets[2] << 8) +
      octets[3]) >>>
    0
  );
}

/**
 * Converts an unsigned 32-bit integer into dotted-decimal IPv4 notation.
 * Bitwise operations are used to preserve unsigned IPv4 values.
 */
export function intToIp(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new Error(`Invalid IPv4 integer: ${value}`);
  }

  const ip = value >>> 0;

  return [
    (ip >>> 24) & 255,
    (ip >>> 16) & 255,
    (ip >>> 8) & 255,
    ip & 255,
  ].join('.');
}

/**
 * Converts a CIDR prefix into its dotted-decimal subnet mask.
 */
export function prefixToMask(prefix: number): string {
  validatePrefix(prefix);

  const mask =
    prefix === 0
      ? 0
      : (0xffffffff << (32 - prefix)) >>> 0;

  return intToIp(mask);
}

/**
 * Returns the wildcard mask corresponding to a subnet mask.
 */
export function maskToWildcard(mask: string): string {
  if (!isValidIp(mask)) {
    throw new Error(`Invalid subnet mask: ${mask}`);
  }

  const maskInt = ipToInt(mask);
  const inverted = (~maskInt) >>> 0;

  // A valid subnet mask consists of consecutive leading 1 bits.
  const prefix = maskToPrefix(maskInt);

  if (prefix === null) {
    throw new Error(`Non-contiguous subnet mask: ${mask}`);
  }

  return intToIp(inverted);
}

/**
 * Checks whether a string represents a valid dotted-decimal IPv4 address.
 */
export function isValidIp(ip: string): boolean {
  if (typeof ip !== 'string') {
    return false;
  }

  const octets = ip.split('.');

  if (octets.length !== 4) {
    return false;
  }

  return octets.every((octet) => {
    if (!/^(0|[1-9]\d{0,2})$/.test(octet)) {
      return false;
    }

    const value = Number(octet);

    return value >= 0 && value <= 255;
  });
}

/**
 * Parses a CIDR string and returns its canonical network address and prefix.
 *
 * Host bits are automatically cleared.
 */
export function parseCidr(cidr: string): ParsedCidr {
  if (typeof cidr !== 'string') {
    throw new Error(`Invalid CIDR notation: ${cidr}`);
  }

  const match = /^(.+)\/(\d{1,2})$/.exec(cidr.trim());

  if (!match) {
    throw new Error(`Invalid CIDR notation: ${cidr}`);
  }

  const [, ip, prefixString] = match;

  if (!isValidIp(ip)) {
    throw new Error(`Invalid IPv4 address in CIDR: ${ip}`);
  }

  const prefix = Number(prefixString);

  validatePrefix(prefix);

  const address = ipToInt(ip);
  const mask =
    prefix === 0
      ? 0
      : (0xffffffff << (32 - prefix)) >>> 0;

  const network = (address & mask) >>> 0;

  return {
    network: intToIp(network),
    prefix,
  };
}

/**
 * Calculates the prefix length represented by a valid subnet mask.
 * Returns null when the mask contains non-contiguous bits.
 */
function maskToPrefix(mask: number): number | null {
  let prefix = 0;
  let encounteredZero = false;

  for (let bit = 31; bit >= 0; bit--) {
    const isSet = ((mask >>> bit) & 1) === 1;

    if (isSet) {
      if (encounteredZero) {
        return null;
      }

      prefix++;
    } else {
      encounteredZero = true;
    }
  }

  return prefix;
}

/**
 * Validates a CIDR prefix.
 */
function validatePrefix(prefix: number): void {
  if (
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    prefix > 32
  ) {
    throw new Error(`Invalid CIDR prefix: ${prefix}. Expected 0-32.`);
  }
}

/**
 * Calculates complete subnet information.
 *
 * Special handling:
 * - /31: Both addresses are usable point-to-point addresses.
 * - /32: The single address is usable.
 * - /0 through /30: Network and broadcast addresses are reserved.
 */
export function subnetInfo(
  network: string,
  prefix: number,
): SubnetInfo {
  validatePrefix(prefix);

  if (!isValidIp(network)) {
    throw new Error(`Invalid IPv4 network address: ${network}`);
  }

  const address = ipToInt(network);

  const mask =
    prefix === 0
      ? 0
      : (0xffffffff << (32 - prefix)) >>> 0;

  const networkInt = (address & mask) >>> 0;
  const wildcardInt = (~mask) >>> 0;

  const broadcastInt = (networkInt | wildcardInt) >>> 0;

  let firstHostInt: number;
  let lastHostInt: number;
  let usableHosts: number;

  if (prefix === 32) {
    firstHostInt = networkInt;
    lastHostInt = networkInt;
    usableHosts = 1;
  } else if (prefix === 31) {
    firstHostInt = networkInt;
    lastHostInt = broadcastInt;
    usableHosts = 2;
  } else {
    firstHostInt = (networkInt + 1) >>> 0;
    lastHostInt = (broadcastInt - 1) >>> 0;

    usableHosts = Math.max(
      0,
      Math.pow(2, 32 - prefix) - 2,
    );
  }

  return {
    network: intToIp(networkInt),
    prefix,
    mask: intToIp(mask),
    wildcard: intToIp(wildcardInt),
    firstHost: intToIp(firstHostInt),
    lastHost: intToIp(lastHostInt),
    broadcast: intToIp(broadcastInt),
    usableHosts,
  };
}
