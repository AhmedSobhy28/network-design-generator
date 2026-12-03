import { buildDesign } from '../engine/build';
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
  const endsFor = (lans: NetworkInput[], lanCount: number): DeviceInput[] => {
    const out: DeviceInput[] = [];
    let seqE = 0;
    const eid = (): string => `e${(seqE += 1)}`;
    // each kind is spread round-robin over the LANs, so every one gets the same mix (and totals stay even)
    const ends = input.devices.filter((d) => !isGateway(d.category) && d.category !== 'switch');
    let rr = 0;
    for (const r of ends) {
      const per = new Array<number>(lanCount).fill(0);
      for (let k = 0; k < r.quantity; k += 1) per[(rr++) % lanCount] += 1;
      per.forEach((n, i) => { if (n > 0) out.push({ id: eid(), category: r.category, model: r.model, quantity: n, networks: [lans[i].id] }); });
    }
    return out;
  };
  const layout = (lanCount: number): { nets: NetworkInput[]; devices: DeviceInput[]; heavy: boolean } => {
    const lans: NetworkInput[] = Array.from({ length: lanCount }, (_, i) => ({ id: `n${i + 1}`, name: `Network ${i + 1}`, type: 'LAN', dhcp: false }));
    const devices: DeviceInput[] = [];
    let seq = 0;
    const nid = (): string => `a${(seq += 1)}`;
    // switches in row order; with fewer LANs than switches, neighbours share a LAN
    let si = 0;
    for (const r of switchRows) for (let k = 0; k < r.quantity; k += 1) devices.push({ id: nid(), category: 'switch', model: r.model, quantity: 1, networks: [lans[Math.floor((si++ * lanCount) / switchCount)].id] });
    const nets: NetworkInput[] = [...lans];
    let heavy = false;
    if (gwCount <= 1) {
      for (const g of gateways) devices.push({ id: nid(), category: g.category, model: g.model, quantity: g.quantity, networks: lans.map((l) => l.id) });
    } else {
      // Several routers: the last one is the centre when there are three or more, the others are
      // edge routers that each head a share of the LANs. Edge routers meet at the centre by a
      // link each; with exactly two routers they are joined directly.
      const list: { category: DeviceInput['category']; model: string }[] = [];
      for (const g of gateways) for (let k = 0; k < g.quantity; k += 1) list.push({ category: g.category, model: g.model });
      if (list.length >= 5) {
        // Five or more routers: a router tree like the sketch on paper. The last router is the top,
        // each router has up to two routers under it, and the routers at the bottom head the LANs.
        const n = list.length;
        const kOf = (j: number): number => n - 1 - j; // list index -> tree position (0 = top)
        const kids = (k: number): number[] => [2 * k + 1, 2 * k + 2].filter((c) => c < n);
        const treeWans: { id: string; a: number; b: number }[] = [];
        for (let k = 1; k < n; k += 1) {
          const par = Math.floor((k - 1) / 2);
          const w: NetworkInput = { id: `w${k}`, name: `Link R${n - par}-R${n - k}`, type: 'WAN', medium: 'ethernet' };
          nets.push(w);
          treeWans.push({ id: w.id, a: par, b: k });
        }
        const eligible = list.map((_, j) => j).filter((j) => kids(kOf(j)).length < 2);
        const ownT = new Map<number, string[]>(eligible.map((j) => [j, []]));
        lans.forEach((l, i) => ownT.get(eligible[Math.min(eligible.length - 1, Math.floor((i * eligible.length) / lans.length))])!.push(l.id));
        list.forEach((r, j) => {
          const k = kOf(j);
          const wans = treeWans.filter((w) => w.a === k || w.b === k).map((w) => w.id);
          devices.push({ id: nid(), category: r.category, model: r.model, quantity: 1, networks: [...(ownT.get(j) ?? []), ...wans] });
        });
        heavy = [...ownT.values()].some((o) => o.length > 2);
        return { nets, devices: [...devices, ...endsFor(lans, lanCount)], heavy };
      }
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
      heavy = own.some((o) => o.length > 2);
    }
    devices.push(...endsFor(lans, lanCount));
    return { nets, devices, heavy };
  };
  let used = switchCount;
  let chosen = layout(used);
  if (gwCount > 0) {
    // A router has a fixed number of Ethernet ports. When the switches are more than it can head,
    // neighbouring switches share one network instead of failing.
    const fails = (c: { nets: NetworkInput[]; devices: DeviceInput[] }): boolean => {
      try {
        return buildDesign({ ...input, networks: c.nets, devices: c.devices }).messages.some((m) => m.level === 'error');
      } catch {
        return true;
      }
    };
    while (used > 1 && fails(chosen)) {
      used -= 1;
      chosen = layout(used);
    }
    if (fails(chosen)) notes.push('The routers cannot be joined with the ports they have. Pick router models with more ports, or use fewer routers.');
  }
  const count = used + gwCount;
  if (used < switchCount) {
    notes.push(`The router${gwCount > 1 ? 's do' : ' does'} not have enough ports for ${switchCount} separate networks, so some neighbouring switches share a network. That makes ${count} networks. Pick a router model with more ports, or add routers, to get ${switchCount + gwCount}.`);
  } else if (gwCount > 1) {
    notes.push(`${switchCount} switches + ${gwCount} routers = ${count} networks. The routers are joined by link networks, so the IP plan also lists those links.`);
  } else {
    notes.push(`${switchCount} switch${switchCount === 1 ? '' : 'es'} means ${switchCount} network${switchCount === 1 ? '' : 's'}${gwCount > 0 ? ', plus the router network, so ' + count + ' in all' : ''}.`);
  }
  return finish({ ...input, networks: chosen.nets, devices: chosen.devices }, count);
}
