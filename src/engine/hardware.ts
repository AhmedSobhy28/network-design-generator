import type { Design, HardwareRecommendation } from '../types/project';
import { CATEGORY_LABELS, getModel } from './catalog';
import type { Inst } from './build';

const ROUTER_ORDER = ['1941', '2901', '2911', 'ISR4321', 'ISR4331'];

function bestRouter(eth: number, serial: number): string | null {
  for (const id of ROUTER_ORDER) {
    const m = getModel(id);
    if (!m) continue;
    if (m.ports.length >= eth && (serial === 0 || (m.serial?.ports.length ?? 0) >= serial)) return id;
  }
  return null;
}

function label(id: string): string {
  return getModel(id)?.label ?? id;
}

/**
 * Suggests the Packet Tracer device for every role in the design. The advice comes from
 * the ports the design really uses, not from a fixed list.
 */
export function recommendHardware(_design: Design, insts: Inst[]): HardwareRecommendation[] {
  const out: HardwareRecommendation[] = [];

  for (const i of insts) {
    const cat = i.dev.category;
    if (cat !== 'router' && cat !== 'l3switch' && cat !== 'firewall') continue;
    const eth = i.used.size;
    const ser = i.serialUsed;
    const auto = i.dev.auto ? ' This device was added by the tool.' : '';
    if (cat === 'router') {
      const best = bestRouter(eth, ser);
      const mod = i.model.serial && ser > 0 ? ` Install ${Math.ceil(ser / 2)} x ${i.model.serial.module} (slots ${i.model.serial.slots.slice(0, Math.ceil(ser / 2)).join(', ')}) before use.` : '';
      const fits = `${i.dev.name} uses ${eth} of ${i.model.ports.length} Ethernet ports${ser > 0 ? ` and ${ser} serial port${ser > 1 ? 's' : ''}` : ''}.`;
      const recId = best ?? i.model.id;
      const recModel = getModel(recId) ?? i.model;
      const same = i.dev.auto === true || recModel.ports.length >= i.model.ports.length || recId === i.model.id;
      out.push({
        role: i.dev.auto ? 'Internet stand-in (ISP)' : 'Router',
        devices: [i.dev.name],
        yourModel: i.model.label,
        recommended: label(i.dev.auto ? i.model.id : recId),
        status: same ? 'ok' : 'change',
        quantity: 1,
        why: `${fits}${mod}${auto} ${same ? '' : `A ${label(recId)} has enough ports for this role, so a smaller model is enough.`} ${i.model.note}`.replace(/\s+/g, ' ').trim(),
      });
    } else if (cat === 'l3switch') {
      const rec = '3560-24PS';
      out.push({
        role: 'Layer 3 switch',
        devices: [i.dev.name],
        yourModel: i.model.label,
        recommended: label(rec),
        status: i.model.id === rec ? 'ok' : 'change',
        quantity: 1,
        why: `${i.dev.name} uses ${eth} of ${i.model.ports.length} ports. The generated config uses classic IOS commands (ip routing, no switchport), which the ${label(rec)} accepts. ${i.model.id === rec ? '' : `Your ${i.model.label} should work too, but its commands differ more and this tool has not checked them.`} ${i.model.note}`.replace(/\s+/g, ' ').trim(),
      });
    } else {
      out.push({
        role: 'Firewall',
        devices: [i.dev.name],
        yourModel: i.model.label,
        recommended: label('5506-X'),
        status: 'ok',
        quantity: 1,
        why: `${i.dev.name} uses ${eth} of ${i.model.ports.length} interfaces. The ASA 5506 is the firewall this tool generates config for. ${i.model.note}`,
      });
    }
  }

  const switches = insts.filter((i) => i.dev.category === 'switch');
  const byModel = new Map<string, Inst[]>();
  for (const s of switches) byModel.set(s.model.id, [...(byModel.get(s.model.id) ?? []), s]);
  for (const [id, list] of byModel) {
    const used = list.map((s) => s.used.size);
    const maxUsed = Math.max(...used);
    const m = list[0].model;
    const noGig = !m.ports.some((p) => p.startsWith('Gigabit'));
    out.push({
      role: 'Access switch',
      devices: list.map((s) => s.dev.name),
      yourModel: m.label,
      recommended: label('2960-24TT'),
      status: id === '2960-24TT' ? 'ok' : 'change',
      quantity: list.length,
      why: `Busiest switch uses ${maxUsed} of ${m.ports.length} ports. ${id === '2960-24TT' ? 'The 2960-24TT is the default Packet Tracer switch, with 24 FastEthernet ports and 2 Gigabit uplinks.' : `The 2960-24TT adds Gigabit uplinks${noGig ? ' (yours has none)' : ''} and is the switch the generated config targets.`} ${list.some((s) => s.dev.auto) ? 'Some of these were added by the tool.' : ''} ${m.note}`.replace(/\s+/g, ' ').trim(),
    });
  }

  const ends = new Map<string, Inst[]>();
  for (const i of insts) {
    if (['pc', 'laptop', 'server', 'printer', 'ap', 'camera', 'sensor', 'smartphone', 'tablet', 'ipphone', 'other'].includes(i.dev.category)) ends.set(i.model.id, [...(ends.get(i.model.id) ?? []), i]);
  }
  for (const [, list] of ends) {
    const m = list[0].model;
    out.push({
      role: CATEGORY_LABELS[m.category],
      devices: list.map((s) => s.dev.name),
      yourModel: m.label,
      recommended: m.label,
      status: 'ok',
      quantity: list.length,
      why: `${m.ptName} in Packet Tracer. ${m.note}`,
    });
  }
  return out;
}
