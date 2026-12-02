import type { Device, DeviceKind } from '../types/network';

export interface Placed {
  id: string;
  x: number;
  y: number;
}

const X_GAP = 200;
const Y_GAP = 170;

/** Row in the drawing, top to bottom: edge, firewall, core, access/servers, end devices. */
export function levelOf(kind: DeviceKind, id: string): number {
  if (kind === 'router') return 0;
  if (kind === 'firewall') return 1;
  if (kind === 'l3switch' || id === 'CORE') return 2;
  if (kind === 'switch' || kind === 'server') return 3;
  return 4;
}

/**
 * Deterministic layered layout. Each row is centred on x = 0.
 * End-device groups are ordered by the access switch they hang off (the
 * order of the device list already follows the switches).
 */
export function layoutDevices(devices: Device[]): Placed[] {
  const rows = new Map<number, Device[]>();
  for (const d of devices) {
    const level = levelOf(d.kind, d.id);
    rows.set(level, [...(rows.get(level) ?? []), d]);
  }
  const used = [...rows.keys()].sort((a, b) => a - b);
  const placed: Placed[] = [];
  used.forEach((level, rowIndex) => {
    const row = rows.get(level) ?? [];
    const width = (row.length - 1) * X_GAP;
    row.forEach((d, i) => {
      placed.push({ id: d.id, x: i * X_GAP - width / 2, y: rowIndex * Y_GAP });
    });
  });
  return placed;
}
