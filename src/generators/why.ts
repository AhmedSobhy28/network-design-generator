import { isEndDevice, isGateway } from '../engine/catalog';
import type { Design, PlacedDevice } from '../types/project';
import type { MatrixRow } from './matrix';

export interface PingWhy {
  ok: boolean;
  /** One line: will it work and why. */
  summary: string;
  /** What happens, in order, in plain words. */
  steps: string[];
  command: string;
}

const ipOf = (design: Design, dev: string): string => design.addresses.find((a) => a.device === dev && a.ip)?.ip ?? '';

/** Devices reachable from `start` over cables, passing through switches only (a layer 2 path). */
function layer2Reach(design: Design, start: string): Set<string> {
  const cat = new Map(design.devices.map((d) => [d.name, d.category]));
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    if (cur !== start && cat.get(cur) !== 'switch') continue;
    for (const l of design.links) {
      const other = l.from.device === cur ? l.to.device : l.to.device === cur ? l.from.device : null;
      if (other && !seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return seen;
}

const gatewayOfNetwork = (design: Design, netId: string): PlacedDevice | undefined =>
  design.devices.find((d) => isGateway(d.category) && design.addresses.some((a) => a.device === d.name && a.networkId === netId && a.mode === 'gateway'));

/**
 * Explains in plain words why a ping from one end device to another will or will not work in
 * the generated design. It is a prediction from the design (cables, gateways, routes, isolation),
 * built on the same rules as the Ping tests tab. It is not a simulation.
 */
export function explainPing(design: Design, matrix: MatrixRow[], fromName: string, toName: string): PingWhy {
  const from = design.devices.find((d) => d.name === fromName);
  const to = design.devices.find((d) => d.name === toName);
  const fail = (summary: string, steps: string[] = []): PingWhy => ({ ok: false, summary, steps, command: '' });
  if (!from || !to) return fail('Pick two devices from the list.');
  if (from.name === to.name) return fail('That is the same device. Pick two different ones.');
  if (!isEndDevice(from.category) || !isEndDevice(to.category)) return fail('Pick two end devices (PCs, servers, printers...). Routers and switches are not ping sources here.');
  const fromNet = design.networks.find((n) => n.id === from.networkIds[0]);
  const toNet = design.networks.find((n) => n.id === to.networkIds[0]);
  const fromIp = ipOf(design, from.name);
  const toIp = ipOf(design, to.name);
  const steps: string[] = [`${from.name} is in "${fromNet?.name ?? '?'}"${fromIp ? ` with address ${fromIp}` : ' (address from DHCP)'}.`];
  steps.push(`${to.name} is in "${toNet?.name ?? '?'}"${toIp ? ` with address ${toIp}` : ' (address from DHCP)'}.`);
  const command = toIp ? `ping ${toIp}` : `ping (the address of ${to.name}, see ipconfig there)`;
  if (!fromNet || !toNet) return fail('One of the devices has no network.', steps);

  const reach = layer2Reach(design, from.name);
  if (fromNet.id === toNet.id) {
    if (!reach.has(to.name)) {
      return fail(`It will fail: there is no cable path from ${from.name} to ${to.name} through switches.`, [...steps, 'Both are in the same LAN, so they should reach each other through the switches, but the cables do not connect them.']);
    }
    steps.push('Same LAN: the switches pass the frame straight across. No router is involved.');
    steps.push('The first ping can time out while ARP learns the address. Run it twice.');
    return { ok: true, summary: `It will work: ${from.name} and ${to.name} are in the same LAN, joined by switches.`, steps, command };
  }

  const srcGw = gatewayOfNetwork(design, fromNet.id);
  if (!srcGw) return fail(`It will fail: "${fromNet.name}" has no gateway, so ${from.name} cannot leave its LAN.`, steps);
  if (!reach.has(srcGw.name)) {
    return fail(`It will fail: ${from.name} has no cable path to its gateway ${srcGw.name}.`, [...steps, `${from.name} must send to its gateway ${srcGw.name}, but the cables do not reach it through switches.`]);
  }
  steps.push(`Different LANs: ${from.name} sends the packet to its gateway ${srcGw.name}${ipOf(design, srcGw.name) ? '' : ''}.`);
  const row = matrix.find((r) => r.fromNetwork === fromNet.name && r.toNetwork === toNet.name);
  if (!row) return fail('There is no routing prediction for these two networks.', steps);
  const dstGw = gatewayOfNetwork(design, toNet.id);
  if (dstGw) {
    const dstReach = layer2Reach(design, to.name);
    if (!dstReach.has(dstGw.name)) {
      return fail(`It will fail: ${to.name} has no cable path to its gateway ${dstGw.name}, so replies cannot come back.`, steps);
    }
  }
  steps.push(row.reason);
  if (!row.allowed) return { ok: false, summary: `It will fail: ${row.reason}`, steps, command };
  const routes = design.routes.filter((r) => r.device === srcGw.name);
  if (srcGw.name !== dstGw?.name && routes.length > 0) steps.push(`${srcGw.name} has ${routes.length} static route${routes.length === 1 ? '' : 's'} in the generated config; paste the configs into Packet Tracer so they exist.`);
  steps.push('Packet Tracer only follows these routes after you paste the configs. Until then a ping between LANs will fail.');
  return { ok: true, summary: `It will work, once the configs are pasted: ${row.reason}`, steps, command };
}
