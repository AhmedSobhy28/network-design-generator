import { isGateway } from '../engine/catalog';
import type { DeviceInput, NetworkInput, Project } from '../types/project';

export const RULE_LINE = 'Rule: each switch with its end devices is one network. The router joins the networks and counts as one more. End devices are shared evenly over the switches.';

export interface AutoResult {
  project: Project;
  /** Plain-language notes for the screen. */
  notes: string[];
  /** Networks the rule makes: one per switch, plus one for the router(s). */
  networkCount: number;
}

/**
 * Beginner rule: when the person did not make networks by hand, every switch becomes one LAN and
 * the end devices are shared evenly over the switches (same kinds stay together). The router (the
 * gateway) heads all of those LANs. Pure; anything it cannot place sensibly is left to the engine.
 */
export function autoNetworks(input: Project): AutoResult {
  const notes: string[] = [];
  const gateways = input.devices.filter((d) => isGateway(d.category));
  const gwCount = gateways.reduce((s, d) => s + d.quantity, 0);
  const switchRows = input.devices.filter((d) => d.category === 'switch');
  const switchCount = switchRows.reduce((s, d) => s + d.quantity, 0);
  const wanted = input.wantedNetworks;
  const finish = (project: Project, count: number): AutoResult => {
    if (wanted && wanted !== count) {
      notes.push(`You asked for ${wanted} networks, but these devices make ${count}. Add or remove switches to change that.`);
    }
    return { project, notes, networkCount: count };
  };
  if (input.networks.length > 0) return { project: input, notes, networkCount: input.networks.filter((n) => n.type === 'LAN').length };
  if (switchCount === 0) {
    notes.push('No switch yet, so everything is one network and the program adds a switch for you.');
    return finish(input, 1);
  }
  if (gwCount > 1) {
    notes.push('More than one router: they are all placed in one network. Use Advanced options to split the networks and join the routers.');
    return finish(input, 1);
  }
  const lans: NetworkInput[] = Array.from({ length: switchCount }, (_, i) => ({ id: `n${i + 1}`, name: `Network ${i + 1}`, type: 'LAN', dhcp: false }));
  const devices: DeviceInput[] = [];
  let seq = 0;
  const nid = (): string => `a${(seq += 1)}`;
  // one switch per LAN, in the order of the rows
  let li = 0;
  for (const r of switchRows) for (let k = 0; k < r.quantity; k += 1) devices.push({ id: nid(), category: 'switch', model: r.model, quantity: 1, networks: [lans[li++].id] });
  // gateways head every LAN
  for (const g of gateways) devices.push({ id: nid(), category: g.category, model: g.model, quantity: g.quantity, networks: lans.map((l) => l.id) });
  // end devices: share evenly, in blocks
  const ends = input.devices.filter((d) => !isGateway(d.category) && d.category !== 'switch');
  const total = ends.reduce((s, d) => s + d.quantity, 0);
  const base = Math.floor(total / switchCount);
  const extra = total % switchCount;
  const cap = lans.map((_, i) => base + (i < extra ? 1 : 0));
  let lan = 0;
  for (const r of ends) {
    let left = r.quantity;
    while (left > 0) {
      while (lan < cap.length - 1 && cap[lan] === 0) lan += 1;
      const take = Math.min(left, cap[lan]);
      if (take === 0) break;
      devices.push({ id: nid(), category: r.category, model: r.model, quantity: take, networks: [lans[lan].id] });
      cap[lan] -= take;
      left -= take;
    }
  }
  const count = switchCount + (gwCount > 0 ? 1 : 0);
  notes.push(`${switchCount} switch${switchCount === 1 ? '' : 'es'} means ${switchCount} network${switchCount === 1 ? '' : 's'}${gwCount > 0 ? ', plus the router network, so ' + count + ' in all' : ''}.`);
  return finish({ ...input, networks: lans, devices }, count);
}
