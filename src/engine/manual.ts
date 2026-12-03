import type { Design, Link, Message } from '../types/project';
import { cableFor, getModel, isEndDevice } from './catalog';

export type LinkCheck =
  | { ok: true; portA: string; portB: string; cable: Link['cable']; warn?: string }
  | { ok: false; reason: string };

const isSwitch = (c: string): boolean => c === 'switch';

/** Ethernet ports of a device that no cable uses yet, in the catalog order. */
export function freePorts(design: Design, device: string): string[] {
  const dev = design.devices.find((d) => d.name === device);
  const model = dev ? getModel(dev.model) : undefined;
  if (!dev || !model) return [];
  const used = new Set<string>();
  for (const l of design.links) {
    if (l.from.device === device) used.add(l.from.port);
    if (l.to.device === device) used.add(l.to.port);
  }
  return model.ports.filter((p) => !used.has(p));
}

/** Switches reachable from `start` over switch-to-switch cables only. */
function switchGroup(design: Design, start: string): Set<string> {
  const cat = new Map(design.devices.map((d) => [d.name, d.category]));
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const l of design.links) {
      const other = l.from.device === cur ? l.to.device : l.to.device === cur ? l.from.device : null;
      if (other && !seen.has(other) && isSwitch(cat.get(other) ?? '')) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return seen;
}

/**
 * Decides whether a cable a person drew between two devices is a good one. Pure: the same
 * answer for the same design. A bad cable is never made; the reason is plain language for the screen.
 */
export function checkLink(design: Design, a: string, b: string): LinkCheck {
  const da = design.devices.find((d) => d.name === a);
  const db = design.devices.find((d) => d.name === b);
  if (!da || !db) return { ok: false, reason: 'One of the two devices is not in the drawing.' };
  if (a === b) return { ok: false, reason: `${a} cannot be cabled to itself.` };
  if (design.links.some((l) => (l.from.device === a && l.to.device === b) || (l.from.device === b && l.to.device === a))) {
    return { ok: false, reason: `${a} and ${b} are already connected by a cable.` };
  }
  if (da.category === 'smartphone' || da.category === 'tablet' || db.category === 'smartphone' || db.category === 'tablet') {
    return { ok: false, reason: 'Smartphones and tablets have no cable port. They join the network over Wi-Fi through an access point.' };
  }
  if (isEndDevice(da.category) && isEndDevice(db.category)) {
    return { ok: false, reason: `${a} and ${b} are both end devices. Plug each one into a switch (or router) instead of cabling them to each other.` };
  }
  const fa = freePorts(design, a);
  const fb = freePorts(design, b);
  if (fa.length === 0) return { ok: false, reason: `${a} has no free port left. Every port on it already has a cable.` };
  if (fb.length === 0) return { ok: false, reason: `${b} has no free port left. Every port on it already has a cable.` };
  if (isSwitch(da.category) && isSwitch(db.category) && switchGroup(design, a).has(b)) {
    return { ok: false, reason: `${a} and ${b} are already joined through other switches. A second cable would make a loop and can freeze the network.` };
  }
  // prefer a Gigabit port for switch-to-switch and router-to-router cables
  const pick = (ports: string[], both: boolean): string => (both ? ports.find((p) => p.startsWith('Gigabit')) ?? ports[0] : ports[0]);
  const net = !isEndDevice(da.category) && !isEndDevice(db.category);
  const endToRouter =
    (isEndDevice(da.category) && (db.category === 'router' || db.category === 'firewall')) || (isEndDevice(db.category) && (da.category === 'router' || da.category === 'firewall'));
  const warn = endToRouter ? `${a} to ${b} plugs an end device straight into a router. It works (cross-over cable), but the usual design puts a switch in between.` : undefined;
  return { ok: true, portA: pick(fa, net), portB: pick(fb, net), cable: cableFor(da.category, db.category, false), ...(warn ? { warn } : {}) };
}

/** Adds the cables the user drew. A cable that no longer makes sense is dropped with a message. */
export function applyManualLinks(design: Design): Design {
  const wanted = design.project.manualLinks ?? [];
  if (wanted.length === 0 || design.messages.some((m) => m.level === 'error')) return design;
  const links = [...design.links];
  const messages: Message[] = [...design.messages];
  let work: Design = { ...design, links };
  let n = 0;
  for (const m of wanted) {
    const r = checkLink(work, m.a, m.b);
    if (!r.ok) {
      messages.push({ level: 'warning', text: `Your cable ${m.a} to ${m.b} was left out: ${r.reason}` });
      continue;
    }
    n += 1;
    const da = work.devices.find((d) => d.name === m.a)!;
    links.push({
      id: `M${n}`,
      from: { device: m.a, port: r.portA },
      to: { device: m.b, port: r.portB },
      cable: r.cable,
      networkId: da.networkIds[0] ?? '',
      kind: 'uplink',
      manual: true,
    });
    messages.push({ level: 'info', text: `Your cable ${m.a} ${r.portA} to ${m.b} ${r.portB} is drawn and exported, but no IP settings or configs are generated for it. Set those in Packet Tracer.` });
    work = { ...work, links: [...links] };
  }
  return { ...work, links, messages };
}
