import type { Subnet, Vlan } from '../types/network';
import {
  intToIp,
  ipToInt,
  parseCidr,
  subnetInfo,
} from '../utils/ipv4';

interface AllocationRequest {
  vlan: Vlan;
  blockSize: number;
  prefix: number;
}

interface AllocationResult {
  subnets: Subnet[];
  nextAddress: number;
}

const IPV4_SPACE_SIZE = 0x100000000;
const MIN_VLAN_PREFIX = 30;
const P2P_PREFIX = 30;

/**
 * Calculates the smallest power-of-two block capable of holding
 * the required number of hosts, including network and broadcast.
 *
 * VLAN subnets have a minimum size of /30.
 */
function calculateVlanPrefix(requiredHosts: number): number {
  if (
    !Number.isSafeInteger(requiredHosts) ||
    requiredHosts < 1
  ) {
    throw new Error(
      `Invalid VLAN host requirement: ${requiredHosts}.`,
    );
  }

  const requiredAddresses = requiredHosts + 2;

  let blockSize = 4;
  let prefix = MIN_VLAN_PREFIX;

  while (blockSize < requiredAddresses) {
    blockSize *= 2;
    prefix--;
  }

  if (prefix < 0) {
    throw new Error(
      `VLAN requires ${requiredHosts} hosts, exceeding IPv4 subnet capacity.`,
    );
  }

  return prefix;
}

/**
 * Calculates the size of a CIDR block in IPv4 addresses.
 */
function getBlockSize(prefix: number): number {
  return Math.pow(2, 32 - prefix);
}

/**
 * Aligns an address upward to the next valid subnet boundary.
 *
 * Uses JavaScript numbers rather than signed bitwise arithmetic
 * for block calculations, preserving the complete IPv4 range.
 */
function alignAddress(address: number, blockSize: number): number {
  return Math.ceil(address / blockSize) * blockSize;
}

/**
 * Checks whether an address range fits inside the available block.
 */
function fitsInside(
  address: number,
  blockSize: number,
  baseStart: number,
  baseEnd: number,
): boolean {
  return (
    address >= baseStart &&
    address + blockSize <= baseEnd &&
    address + blockSize <= IPV4_SPACE_SIZE
  );
}

/**
 * Creates a subnet object using the shared IPv4 utility.
 */
function createSubnet(
  name: string,
  vlanId: number | null,
  networkInt: number,
  prefix: number,
  kind: Subnet['kind'],
): Subnet {
  const info = subnetInfo(intToIp(networkInt), prefix);

  return {
    vlanId,
    name,
    network: info.network,
    prefix: info.prefix,
    mask: info.mask,
    wildcard: info.wildcard,
    gateway:
      kind === 'vlan'
        ? info.firstHost
        : null,
    firstHost: info.firstHost,
    lastHost: info.lastHost,
    broadcast: info.broadcast,
    usableHosts: info.usableHosts,
    kind,
  };
}

/**
 * Creates an allocation plan for VLANs, point-to-point links,
 * and loopbacks.
 *
 * Allocation strategy:
 *
 * 1. Canonicalize and validate the base network.
 * 2. Calculate the required size of every VLAN.
 * 3. Sort VLANs by descending block size, then ascending VLAN ID.
 * 4. Allocate VLANs from the beginning of the base block.
 * 5. Allocate /30 point-to-point links after VLANs.
 * 6. Reserve loopback /32 addresses from the end of the base block.
 *
 * Loopbacks are allocated in descending address order from the
 * last /24 (or the available end of smaller base blocks).
 *
 * The first two loopbacks are named LO-R1 and LO-CORE.
 * Additional loopbacks are named LO-3, LO-4, etc.
 *
 * Throws when the base block is invalid, requirements are invalid,
 * or the requested allocations exceed available address space.
 */
export function allocate(
  base: string,
  vlans: Vlan[],
  p2pCount: number,
  loopbacks: number,
): Subnet[] {
  if (!Array.isArray(vlans)) {
    throw new Error('Invalid VLAN allocation: expected an array.');
  }

  if (
    !Number.isSafeInteger(p2pCount) ||
    p2pCount < 0
  ) {
    throw new Error(
      `Invalid point-to-point link count: ${p2pCount}.`,
    );
  }

  if (
    !Number.isSafeInteger(loopbacks) ||
    loopbacks < 0
  ) {
    throw new Error(
      `Invalid loopback count: ${loopbacks}.`,
    );
  }

  let parsedBase: ReturnType<typeof parseCidr>;

  try {
    parsedBase = parseCidr(base);
  } catch (error) {
    throw new Error(
      `Invalid base network "${base}": ${
        error instanceof Error ? error.message : 'Invalid CIDR.'
      }`,
      { cause: error },
    );
  }

  const baseStart = ipToInt(parsedBase.network);
  const baseSize = getBlockSize(parsedBase.prefix);
  const baseEnd = baseStart + baseSize;

  if (
    !Number.isSafeInteger(baseEnd) ||
    baseEnd > IPV4_SPACE_SIZE
  ) {
    throw new Error(`Invalid base network range: ${base}.`);
  }

  // Reserve loopbacks before allocating VLANs and point-to-point links.
  // This prevents ordinary subnets from overlapping loopback addresses.
  // The last address of the base block (its broadcast address) is skipped.
  const loopbackStart = baseEnd - loopbacks - 1;

  if (loopbackStart < baseStart) {
    throw new Error(
      `Insufficient address space in ${base} for ${loopbacks} loopbacks.`,
    );
  }

  const seenIds = new Set<number>();
  for (const vlan of vlans) {
    if (vlan && seenIds.has(vlan.id)) {
      throw new Error(`Duplicate VLAN ID ${vlan.id} in the VLAN list.`);
    }
    if (vlan) seenIds.add(vlan.id);
  }

  const requests: AllocationRequest[] = vlans.map((vlan) => {
    if (
      !vlan ||
      !Number.isSafeInteger(vlan.id) ||
      vlan.id < 1 ||
      vlan.id > 4094
    ) {
      throw new Error(`Invalid VLAN ID: ${vlan?.id}.`);
    }

    if (vlan.id === 1 || (vlan.id >= 1002 && vlan.id <= 1005)) {
      throw new Error(`VLAN ${vlan.id} is reserved.`);
    }

    const prefix = calculateVlanPrefix(vlan.requiredHosts);

    return {
      vlan,
      prefix,
      blockSize: getBlockSize(prefix),
    };
  });

  // Largest subnet first. VLAN ID breaks equal-size ties.
  requests.sort((a, b) => {
    if (a.blockSize !== b.blockSize) {
      return b.blockSize - a.blockSize;
    }

    return a.vlan.id - b.vlan.id;
  });

  const allocation: AllocationResult = {
    subnets: [],
    nextAddress: baseStart,
  };

  for (const request of requests) {
    const network = alignAddress(
      allocation.nextAddress,
      request.blockSize,
    );

    if (
      !fitsInside(
        network,
        request.blockSize,
        baseStart,
        loopbackStart,
      )
    ) {
      throw new Error(
        `Address space exhausted while allocating VLAN ${request.vlan.id} (${request.vlan.name}) in ${base}: it needs a /${request.prefix} (${request.blockSize} addresses) but only ${Math.max(0, loopbackStart - allocation.nextAddress)} addresses remain.`,
      );
    }

    const subnet = createSubnet(
      request.vlan.name,
      request.vlan.id,
      network,
      request.prefix,
      'vlan',
    );

    if (subnet.usableHosts < request.vlan.requiredHosts) {
      throw new Error(
        `Allocated subnet for VLAN ${request.vlan.id} cannot hold ${request.vlan.requiredHosts} required hosts.`,
      );
    }

    allocation.subnets.push(subnet);

    allocation.nextAddress = network + request.blockSize;
  }

  // Allocate router-to-core and other point-to-point links.
  const p2pBlockSize = getBlockSize(P2P_PREFIX);

  for (let index = 0; index < p2pCount; index++) {
    const network = alignAddress(
      allocation.nextAddress,
      p2pBlockSize,
    );

    if (
      !fitsInside(
        network,
        p2pBlockSize,
        baseStart,
        loopbackStart,
      )
    ) {
      throw new Error(
        `Address space exhausted while allocating point-to-point link LINK-${index + 1} in ${base}.`,
      );
    }

    allocation.subnets.push(
      createSubnet(
        `LINK-${index + 1}`,
        null,
        network,
        P2P_PREFIX,
        'p2p',
      ),
    );

    allocation.nextAddress = network + p2pBlockSize;
  }

  // Loopbacks use the last available addresses in the base block.
  // This places them inside the last /24 whenever that /24 exists
  // and avoids assuming that 10.255.x.x belongs to the supplied base.
  const loopbackNames = ['LO-R1', 'LO-CORE'];

  for (let index = 0; index < loopbacks; index++) {
    const address = baseEnd - index - 2;

    if (address < loopbackStart || address < baseStart) {
      throw new Error(
        `Address space exhausted while allocating loopback ${index + 1} in ${base}.`,
      );
    }

    allocation.subnets.push(
      createSubnet(
        loopbackNames[index] ?? `LO-${index + 1}`,
        null,
        address,
        32,
        'loopback',
      ),
    );
  }

  return allocation.subnets;
}
