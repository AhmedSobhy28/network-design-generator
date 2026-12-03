import { buildDesign } from '../engine/build';
import { isEndDevice } from '../engine/catalog';
import type { Design, DeviceInput, Project } from '../types/project';

export type MoveResult = { ok: true; project: Project; text: string } | { ok: false; reason: string };

const autoSwitchesIn = (design: Design, lanId: string): number =>
  design.devices.filter((d) => d.category === 'switch' && d.auto === true && d.networkIds[0] === lanId).length;

/**
 * Moves one end device (for example "PC3") into another LAN, if that LAN still has room on its
 * switches. "Room" means the move does not make the program add another switch to the target LAN.
 * Pure: returns a new project and leaves the input alone.
 */
export function moveDevice(project: Project, design: Design, name: string, targetLan: string): MoveResult {
  const dev = design.devices.find((d) => d.name === name);
  if (!dev || !isEndDevice(dev.category) || dev.auto) return { ok: false, reason: `${name} is not an end device that can be moved.` };
  const target = project.networks.find((n) => n.id === targetLan);
  if (!target || target.type !== 'LAN') return { ok: false, reason: 'Drop it on a device of a LAN, not a WAN link.' };
  if (dev.networkIds[0] === targetLan) return { ok: false, reason: `${name} is already in ${target.name}.` };
  if ((project.manualLinks ?? []).length > 0) return { ok: false, reason: 'Hand-made cables are named after the device numbers, so remove them before moving a device between networks.' };
  const n = Number(/(\d+)$/.exec(name)?.[1]);
  let seen = 0;
  let rowIdx = -1;
  project.devices.forEach((d, i) => {
    if (rowIdx >= 0 || d.category !== dev.category) return;
    if (n <= seen + d.quantity) rowIdx = i;
    seen += d.quantity;
  });
  if (rowIdx < 0) return { ok: false, reason: `Could not find ${name} in the device list.` };
  const row = project.devices[rowIdx];
  let devices: DeviceInput[] = project.devices.map((d, i) => (i === rowIdx ? { ...d, quantity: d.quantity - 1 } : d)).filter((d) => d.quantity > 0);
  const same = devices.findIndex((d) => d.category === row.category && d.model === row.model && d.networks[0] === targetLan);
  if (same >= 0) devices = devices.map((d, i) => (i === same ? { ...d, quantity: d.quantity + 1 } : d));
  else {
    let k = devices.length + 1;
    while (devices.some((d) => d.id === `d${k}`)) k += 1;
    devices = [...devices, { id: `d${k}`, category: row.category, model: row.model, quantity: 1, networks: [targetLan] }];
  }
  const next: Project = { ...project, devices, positions: {} };
  const after = buildDesign(next);
  if (after.messages.some((m) => m.level === 'error')) return { ok: false, reason: after.messages.find((m) => m.level === 'error')!.text };
  if (autoSwitchesIn(after, targetLan) > autoSwitchesIn(design, targetLan)) return { ok: false, reason: `${target.name} has no free switch port left for ${name}.` };
  return { ok: true, project: next, text: `${name} moved to ${target.name}. Device numbers may shift, so the drawing was re-laid out.` };
}
