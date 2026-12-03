import type { DeviceInput, NetworkInput, Project } from '../types/project';

/** What sits in every office. */
export interface OfficesInput {
  offices: number;
  pcs: number;
  phones: number;
  printers: number;
}

export const DEFAULT_OFFICES: OfficesInput = { offices: 4, pcs: 2, phones: 1, printers: 1 };

/** Two offices per edge router, and the 3 Gigabit ports of the central router carry the edge routers. */
export const MAX_OFFICES = 6;

const clamp = (n: number, lo: number, hi: number): number => (Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.floor(n))) : lo);

/**
 * "Offices" layout, the smart cheap way to cable a small company:
 * - every office gets its own switch, its own LAN (subnet) and its own devices;
 * - every two offices share one edge router (a Cisco 2911 has 3 Gigabit ports: two for the
 *   office switches, one up to the centre), so no serial modules and no extra switch are bought;
 * - when there are two or more edge routers, one more router sits in the middle and joins them
 *   with Gigabit links, so any office reaches any other through it.
 * Switches are the Cisco 2960 (24 ports) so the uplink port always exists.
 */
export function officesProject(name: string, baseBlock: string, input: OfficesInput): Project {
  const offices = clamp(input.offices, 1, MAX_OFFICES);
  const pcs = clamp(input.pcs, 0, 40);
  const phones = clamp(input.phones, 0, 40);
  const printers = clamp(input.printers, 0, 40);
  const networks: NetworkInput[] = [];
  const devices: DeviceInput[] = [];
  let seq = 0;
  const id = (p: string): string => `${p}${(seq += 1)}`;

  const lanIds: string[] = [];
  for (let i = 0; i < offices; i += 1) {
    const lan: NetworkInput = { id: id('n'), name: `Office ${i + 1}`, type: 'LAN', dhcp: false };
    networks.push(lan);
    lanIds.push(lan.id);
  }
  const edges = Math.ceil(offices / 2);
  const wanIds: string[] = [];
  if (edges > 1) {
    for (let e = 0; e < edges; e += 1) {
      const wan: NetworkInput = { id: id('n'), name: `Link R${e + 1}-R${edges + 1}`, type: 'WAN', medium: 'ethernet' };
      networks.push(wan);
      wanIds.push(wan.id);
    }
  }
  for (let e = 0; e < edges; e += 1) {
    const own = lanIds.slice(e * 2, e * 2 + 2);
    devices.push({ id: id('d'), category: 'router', model: '2911', quantity: 1, networks: wanIds.length ? [...own, wanIds[e]] : own });
  }
  if (edges > 1) devices.push({ id: id('d'), category: 'router', model: '2911', quantity: 1, networks: [...wanIds] });
  lanIds.forEach((lan) => {
    devices.push({ id: id('d'), category: 'switch', model: '2960-24TT', quantity: 1, networks: [lan] });
    if (pcs > 0) devices.push({ id: id('d'), category: 'pc', model: 'PC-PT', quantity: pcs, networks: [lan] });
    if (phones > 0) devices.push({ id: id('d'), category: 'ipphone', model: '7960', quantity: phones, networks: [lan] });
    if (printers > 0) devices.push({ id: id('d'), category: 'printer', model: 'Printer-PT', quantity: printers, networks: [lan] });
  });
  return { name, baseBlock, growthPercent: 25, networks, devices };
}
