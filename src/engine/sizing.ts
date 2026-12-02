import type { Requirements, Vlan } from '../types/network';

/**
 * Calculates the number of hosts required in a VLAN.
 *
 * The calculation includes:
 * - 30% growth allowance.
 * - One additional address for the default gateway.
 */
function calculateRequiredHosts(devices: number): number {
  // Integer math: ceil(devices * 13 / 10) avoids floating point drift.
  return Math.floor((devices * 13 + 9) / 10) + 1;
}

/**
 * Estimates the number of access switches.
 *
 * Each 24-port access switch reserves:
 * - 1 port for its uplink.
 * - 1 port for operational flexibility.
 *
 * This leaves 22 ports for end devices.
 *
 * This is a planning estimate, not a physical port-allocation
 * calculation. The topology module may use a different distribution
 * when assigning actual devices to switches.
 */
function estimateAccessSwitches(totalEndDevices: number): number {
  return Math.ceil(totalEndDevices / 22);
}

const RESERVED_IDS = new Set([99, 100, 110, 200, 1002, 1003, 1004, 1005]);

/**
 * Department VLAN ids step by 10 in input order and skip the fixed ids
 * (99 MGMT, 100 SERVERS, 110 PRINTERS, 200 GUEST) and the reserved range.
 */
function departmentVlanId(index: number): number {
  let id = 0;
  for (let n = 0; n <= index; n++) {
    do {
      id += 10;
    } while (RESERVED_IDS.has(id));
  }
  return id;
}

/**
 * Validates a device count.
 */
function validateDeviceCount(
  value: number,
  field: string,
): void {
  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new Error(
      `Invalid ${field}: expected a non-negative safe integer.`,
    );
  }
}

/**
 * Creates VLAN definitions from network requirements.
 *
 * VLAN allocation:
 * - Departments: 10, 20, 30... in input order.
 * - SERVERS: 100, when servers exist.
 * - PRINTERS: 110, when printers exist.
 * - MGMT: 99, always present.
 * - GUEST: 200, when guest Wi-Fi is enabled (sized for an ASSUMED 30 concurrent guest devices).
 *
 * Printers are deliberately excluded from department device counts.
 */
export function sizeVlans(req: Requirements): Vlan[] {
  if (!req || !Array.isArray(req.departments)) {
    throw new Error('Invalid network requirements: departments must be an array.');
  }

  validateDeviceCount(req.servers, 'servers');

  let totalPcs = 0;
  let totalPrinters = 0;

  const vlans: Vlan[] = [];

  req.departments.forEach((department, index) => {
    if (!department || typeof department.name !== 'string') {
      throw new Error(`Invalid department at index ${index}.`);
    }

    validateDeviceCount(
      department.pcs,
      `department ${department.name} PCs`,
    );

    validateDeviceCount(
      department.printers,
      `department ${department.name} printers`,
    );

    const id = departmentVlanId(index);

    if (id > 4094 || id === 1002 || id === 1003 ||
      id === 1004 || id === 1005) {
      throw new Error(
        `Cannot allocate department VLAN ${id}: invalid or reserved VLAN ID.`,
      );
    }

    totalPcs += department.pcs;
    totalPrinters += department.printers;

    vlans.push({
      id,
      name: department.name,
      devices: department.pcs,
      requiredHosts: calculateRequiredHosts(department.pcs),
    });
  });

  if (!Number.isSafeInteger(totalPcs + totalPrinters)) {
    throw new Error('Total end-device count exceeds the safe integer range.');
  }

  if (req.servers > 0) {
    vlans.push({
      id: 100,
      name: 'SERVERS',
      devices: req.servers,
      requiredHosts: calculateRequiredHosts(req.servers),
    });
  }

  if (totalPrinters > 0) {
    vlans.push({
      id: 110,
      name: 'PRINTERS',
      devices: totalPrinters,
      requiredHosts: calculateRequiredHosts(totalPrinters),
    });
  }

  if (req.guestWifi) {
    vlans.push({
      id: 200,
      name: 'GUEST',
      devices: 30,
      requiredHosts: calculateRequiredHosts(30),
    });
  }

  const totalEndDevices = totalPcs + totalPrinters + req.servers;

  const networkDeviceCount =
    1 + // Edge router
    1 + // Core switch
    (req.purpose === 'clinic' || req.purpose === 'school' ? 1 : 0) + // Firewall
    estimateAccessSwitches(totalEndDevices) +
    2; // Spare addresses for a second router or extra switches

  vlans.push({
    id: 99,
    name: 'MGMT',
    devices: networkDeviceCount,
    requiredHosts: calculateRequiredHosts(networkDeviceCount),
  });

  return vlans;
}
