import { isGateway } from '../engine/catalog';
import type { DeviceInput, NetworkInput, Project } from '../types/project';

export const RULE_LINE = 'Rule: each switch with its end devices is one network. Each router counts as one more network (the routers are joined to each other). End devices are shared evenly over the switches.';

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
  const lans: NetworkInput[] = Array.from({ length: switchCount }, (_, i) => ({ id: `n${i + 1}`, name: `Network ${i + 1}`, type: 'LAN', dhcp: false }));
  const devices: DeviceInput[] = [];
  let seq = 0;
  const nid = (): string => `a${(seq += 1)}`;
  // one switch per LAN, in the order of the rows
  let li = 0;
  for (const r of switchRows) for (let k = 0; k < r.quantity; k += 1) devices.push({ id: nid(), category: 'switch', model: r.model, quantity: 1, networks: [lans[li++].id] });
  const nets: NetworkInput[] = [...lans];
  if (gwCount <= 1) {
    // gateways head every LAN
    for (const g of gateways) devices.push({ id: nid(), category: g.category, model: g.model, quantity: g.quantity, networks: lans.map((l) => l.id) });
  } else {
    // Several routers: the last one is the centre when there are three or more, the others are
    // edge routers that each head a share of the switches. Edge routers meet at the centre by a
    // link each; with exactly two routers they are joined directly.
    const list: { category: DeviceInput['category']; model: string }[] = [];
    for (const g of gateways) for (let k = 0; k < g.quantity; k += 1) list.push({ category: g.category, model: g.model });
    const centre = list.length >= 3 ? list[list.length - 1] : null;
    const edges = centre ? list.slice(0, -1) : list;
    const own: string[][] = edges.map(() => []);
    lans.forEach((l, i) => own[Math.min(edges.length - 1, Math.floor((i * edges.length) / lans.length))].push(l.id));
    const wanIds: string[] = [];
    if (centre) {
      edges.forEach((_, e) => {
        const w: NetworkInput = { id: `w${e + 1}`, name: `Link R${e + 1}-R${list.length}`, type: 'WAN', medium: 'ethernet' };
        nets.push(w);
        wanIds.push(w.id);
      });
    } else {
      const w: NetworkInput = { id: 'w1', name: 'Link R1-R2', type: 'WAN', medium: 'ethernet' };
      nets.push(w);
      wanIds.push(w.id);
    }
    edges.forEach((r, e) => devices.push({ id: nid(), category: r.category, model: r.model, quantity: 1, networks: [...own[e], centre ? wanIds[e] : wanIds[0]] }));
    if (centre) devices.push({ id: nid(), category: centre.category, model: centre.model, quantity: 1, networks: [...wanIds] });
    const heavy = own.findIndex((o) => o.length > 2);
    if (heavy >= 0) notes.push('One router has more than two switches under it. Some router models have too few ports for that, so add more routers or use a model with more ports.');
  }
  // end devices: share evenly, in blocks
  const ends = input.devices.filter((d) => !isGateway(d.category) && d.category !== 'switch');
  // each kind is spread round-robin over the switches, so every switch gets the same mix (and totals stay even)
  let rr = 0;
  for (const r of ends) {
    const per = new Array<number>(switchCount).fill(0);
    for (let k = 0; k < r.quantity; k += 1) per[(rr++) % switchCount] += 1;
    per.forEach((n, i) => { if (n > 0) devices.push({ id: nid(), category: r.category, model: r.model, quantity: n, networks: [lans[i].id] }); });
  }
  const count = switchCount + gwCount;
  notes.push(gwCount > 1
    ? `${switchCount} switches + ${gwCount} routers = ${count} networks. The routers are joined by link networks, so the IP plan also lists those links.`
    : `${switchCount} switch${switchCount === 1 ? '' : 'es'} means ${switchCount} network${switchCount === 1 ? '' : 's'}${gwCount > 0 ? ', plus the router network, so ' + count + ' in all' : ''}.`);
  return finish({ ...input, networks: nets, devices }, count);
}
