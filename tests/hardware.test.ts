import { describe, expect, it } from 'vitest';
import { recommendHardware } from '../src/engine/hardware';
import type { Device, Requirements } from '../src/types/network';

function req(over: Partial<Requirements> = {}): Requirements {
  return {
    purpose: 'office',
    departments: [{ name: 'Sales', pcs: 10, printers: 1 }],
    servers: 1,
    guestWifi: false,
    redundancy: false,
    baseBlock: '10.0.0.0/16',
    ...over,
  };
}

function dev(
  id: string,
  kind: Device['kind'],
  count?: number,
  name: string = id,
): Device {
  return { id, name, kind, model: 'x', count };
}

function build(pcs: number, switches: number, opts: { servers?: number; printers?: number; firewall?: boolean; routers?: number } = {}): Device[] {
  const devices: Device[] = [];
  for (let i = 1; i <= (opts.routers ?? 1); i += 1) {
    devices.push(dev(`R${i}`, 'router'));
  }
  if (opts.firewall) {
    devices.push(dev('FW1', 'firewall'));
  }
  devices.push(dev('CORE', 'switch'));
  for (let i = 1; i <= switches; i += 1) {
    devices.push(dev(`SW${i}`, 'switch'));
  }
  for (let i = 1; i <= (opts.servers ?? 1); i += 1) {
    devices.push(dev(`SRV${i}`, 'server'));
  }
  devices.push(dev('PCS-10', 'pc', pcs));
  if (opts.printers) {
    devices.push(dev('PRN-10', 'printer', opts.printers));
  }
  return devices;
}

const role = (list: ReturnType<typeof recommendHardware>, r: string) =>
  list.find((x) => x.role === r);

describe('recommendHardware', () => {
  it('uses ISR 1100 for a small office', () => {
    const list = recommendHardware(req(), build(10, 1), 'roas');
    expect(role(list, 'router')?.model).toContain('C1111');
  });

  it('uses ISR 4321 for 101-300 end devices', () => {
    const list = recommendHardware(req(), build(150, 7), 'l3core');
    expect(role(list, 'router')?.model).toContain('4321');
  });

  it('uses ISR 4331 above 300 end devices', () => {
    const list = recommendHardware(req(), build(400, 18), 'l3core');
    expect(role(list, 'router')?.model).toContain('4331');
  });

  it('counts printers and servers as end devices', () => {
    const list = recommendHardware(req(), build(95, 4, { printers: 4, servers: 2 }), 'l3core');
    expect(role(list, 'router')?.model).toContain('4321');
  });

  it('recommends an L2 Catalyst 1000 core in roas mode', () => {
    const core = role(recommendHardware(req(), build(10, 1), 'roas'), 'core-switch');
    expect(core?.model).toContain('Catalyst 1000');
    expect(core?.why).toContain('roas');
    expect(core?.why).toContain('2960');
  });

  it('recommends a Catalyst 9200L core in l3core mode', () => {
    const core = role(recommendHardware(req(), build(100, 5), 'l3core'), 'core-switch');
    expect(core?.model).toContain('9200L');
    expect(core?.why).toContain('3650');
  });

  it('picks a 48-port core when downlinks with spare exceed 24', () => {
    const core = role(recommendHardware(req(), build(500, 22, { servers: 2 }), 'l3core'), 'core-switch');
    expect(core?.model).toContain('48T');
  });

  it('keeps a 24-port core for few downlinks', () => {
    const core = role(recommendHardware(req(), build(100, 5), 'l3core'), 'core-switch');
    expect(core?.model).toContain('24T');
  });

  it('matches access switch quantity to SW devices only', () => {
    const devices = build(80, 4);
    const access = role(recommendHardware(req(), devices, 'l3core'), 'access-switch');
    expect(access?.quantity).toBe(4);
  });

  it('does not count CORE as an access switch', () => {
    const access = role(recommendHardware(req(), build(10, 2), 'roas'), 'access-switch');
    expect(access?.quantity).toBe(2);
  });

  it('chooses PoE access switches for a clinic', () => {
    const list = recommendHardware(req({ purpose: 'clinic' }), build(20, 1, { firewall: true }), 'roas');
    expect(role(list, 'access-switch')?.model).toContain('24P');
  });

  it('chooses PoE access switches for a cafe and for guest Wi-Fi', () => {
    const cafe = recommendHardware(req({ purpose: 'cafe' }), build(5, 1), 'roas');
    const guest = recommendHardware(req({ guestWifi: true }), build(5, 1), 'roas');
    expect(role(cafe, 'access-switch')?.model).toContain('24P');
    expect(role(guest, 'access-switch')?.model).toContain('24P');
  });

  it('uses non-PoE access switches for a plain office', () => {
    const access = role(recommendHardware(req(), build(10, 1), 'roas'), 'access-switch');
    expect(access?.model).toContain('24T');
  });

  it('adds a firewall for clinic and school only', () => {
    const clinic = recommendHardware(req({ purpose: 'clinic' }), build(20, 1, { firewall: true }), 'roas');
    const school = recommendHardware(req({ purpose: 'school' }), build(20, 1, { firewall: true }), 'roas');
    const office = recommendHardware(req(), build(20, 1), 'roas');
    const cafe = recommendHardware(req({ purpose: 'cafe' }), build(20, 1), 'roas');
    expect(role(clinic, 'firewall')?.model).toContain('Secure Firewall 1010');
    expect(role(school, 'firewall')).toBeDefined();
    expect(role(office, 'firewall')).toBeUndefined();
    expect(role(cafe, 'firewall')).toBeUndefined();
  });

  it('uses the 1120 class for larger firewalled sites and avoids ASA 5506-X as a model', () => {
    const fw = role(recommendHardware(req({ purpose: 'school' }), build(200, 9, { firewall: true }), 'l3core'), 'firewall');
    expect(fw?.model).toContain('1120');
    expect(fw?.model).not.toContain('5506');
    expect(fw?.why).toContain('5506');
  });

  it('follows the router count in the topology for redundancy', () => {
    const list = recommendHardware(req({ redundancy: true }), build(50, 3, { routers: 2 }), 'l3core');
    expect(role(list, 'router')?.quantity).toBe(2);
  });

  it('puts real numbers in the why text', () => {
    const list = recommendHardware(req(), build(40, 3, { printers: 6 }), 'l3core');
    const access = role(list, 'access-switch');
    expect(access?.why).toContain('46 wired');
    expect(access?.why).toContain('46 host ports');
    expect(access?.why).toContain('at least 3');
    expect(role(list, 'router')?.why).toContain('47 end devices');
  });

  it('warns when the topology has too few access switches', () => {
    const access = role(recommendHardware(req(), build(100, 2), 'l3core'), 'access-switch');
    expect(access?.why).toContain('add switches');
  });

  it('omits the access row when there are no SW devices', () => {
    const list = recommendHardware(req(), build(5, 0), 'roas');
    expect(role(list, 'access-switch')).toBeUndefined();
  });

  it('is deterministic', () => {
    const devices = build(60, 3);
    expect(recommendHardware(req(), devices, 'roas')).toEqual(recommendHardware(req(), devices, 'roas'));
  });

  it('orders roles router, firewall, core, access', () => {
    const list = recommendHardware(req({ purpose: 'clinic' }), build(20, 1, { firewall: true }), 'roas');
    expect(list.map((x) => x.role)).toEqual(['router', 'firewall', 'core-switch', 'access-switch']);
  });
});
