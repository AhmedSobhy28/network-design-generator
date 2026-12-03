import type { ReactElement } from 'react';

import { CATEGORIES, CATEGORY_LABELS, isGateway, modelsFor } from '../engine/catalog';
import type { Category, DeviceInput, NetworkInput, Project } from '../types/project';
import { EXAMPLES } from '../utils/examples';

interface BuilderProps {
  value: Project;
  onChange: (next: Project) => void;
}

function nextId(prefix: string, used: string[]): string {
  let n = used.length + 1;
  while (used.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

function toQty(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 500) : 0;
}

/**
 * The user builds the network: a project name, the networks (LAN or WAN) and the devices
 * with a category, a Packet Tracer model, a quantity and the networks each one belongs to.
 */
export function Builder({ value, onChange }: BuilderProps): ReactElement {
  const lans = value.networks.filter((n) => n.type === 'LAN');

  const setNet = (id: string, patch: Partial<NetworkInput>): void =>
    onChange({ ...value, networks: value.networks.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const addNet = (type: 'LAN' | 'WAN'): void => {
    const id = nextId('n', value.networks.map((n) => n.id));
    const count = value.networks.filter((n) => n.type === type).length + 1;
    const net: NetworkInput = type === 'LAN' ? { id, name: `LAN ${count}`, type, dhcp: true } : { id, name: `WAN ${count}`, type, medium: 'ethernet' };
    onChange({ ...value, networks: [...value.networks, net] });
  };
  const removeNet = (id: string): void =>
    onChange({
      ...value,
      networks: value.networks.filter((n) => n.id !== id),
      devices: value.devices.map((d) => ({ ...d, networks: d.networks.filter((x) => x !== id) })),
    });

  const setDev = (id: string, patch: Partial<DeviceInput>): void =>
    onChange({ ...value, devices: value.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
  const addDev = (): void => {
    const id = nextId('d', value.devices.map((d) => d.id));
    const category: Category = 'pc';
    const dev: DeviceInput = { id, category, model: modelsFor(category)[0].id, quantity: 1, networks: lans[0] ? [lans[0].id] : [] };
    onChange({ ...value, devices: [...value.devices, dev] });
  };
  const removeDev = (id: string): void => onChange({ ...value, devices: value.devices.filter((d) => d.id !== id) });
  const changeCategory = (d: DeviceInput, category: Category): void => {
    const keep = d.networks.filter((id) => value.networks.some((n) => n.id === id && (isGateway(category) || n.type === 'LAN')));
    const networks = isGateway(category) ? keep : [keep[0] ?? lans[0]?.id].filter((x): x is string => Boolean(x));
    setDev(d.id, { category, model: modelsFor(category)[0].id, networks });
  };
  const toggleNet = (d: DeviceInput, netId: string): void => {
    const has = d.networks.includes(netId);
    setDev(d.id, { networks: has ? d.networks.filter((x) => x !== netId) : [...d.networks, netId] });
  };

  return (
    <form className="builder panel" onSubmit={(e) => e.preventDefault()} aria-label="Network builder">
      <h2>Your network</h2>

      <label className="field">
        <span className="label">Project name</span>
        <input value={value.name} placeholder="What are you building?" onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </label>
      <div className="row2">
        <label className="field">
          <span className="label">Address block</span>
          <input className="mono" value={value.baseBlock} onChange={(e) => onChange({ ...value, baseBlock: e.target.value })} />
        </label>
        <label className="field">
          <span className="label">Growth room %</span>
          <input type="number" min={0} max={200} value={value.growthPercent ?? 25} onChange={(e) => onChange({ ...value, growthPercent: toQty(e.target.value) })} />
        </label>
      </div>

      <section className="group" aria-label="Networks">
        <div className="group-head">
          <h3>Networks <span className="count">{value.networks.length}</span></h3>
          <div className="chips">
            <button type="button" className="chip" onClick={() => addNet('LAN')}>+ LAN</button>
            <button type="button" className="chip" onClick={() => addNet('WAN')}>+ WAN</button>
          </div>
        </div>
        {value.networks.map((n) => (
          <div className="item" key={n.id}>
            <div className="item-line">
              <input aria-label="Network name" value={n.name} onChange={(e) => setNet(n.id, { name: e.target.value })} />
              <select aria-label="Network type" value={n.type} onChange={() => setNet(n.id, n.type === 'LAN' ? { type: 'WAN', medium: 'ethernet' } : { type: 'LAN', dhcp: true })}>
                <option value="LAN">LAN</option>
                <option value="WAN">WAN</option>
              </select>
              <button type="button" className="x" aria-label={`Remove ${n.name}`} onClick={() => removeNet(n.id)}>x</button>
            </div>
            {n.type === 'LAN' ? (
              <div className="item-opts">
                <label className="toggle small"><input type="checkbox" checked={n.dhcp !== false} onChange={(e) => setNet(n.id, { dhcp: e.target.checked })} /><span>DHCP for PCs</span></label>
                <label className="toggle small"><input type="checkbox" checked={n.isolated === true} onChange={(e) => setNet(n.id, { isolated: e.target.checked })} /><span>Isolated (internet only)</span></label>
              </div>
            ) : (
              <div className="item-opts">
                <label className="inline">Link
                  <select value={n.medium ?? 'ethernet'} onChange={(e) => setNet(n.id, { medium: e.target.value as 'ethernet' | 'serial' })}>
                    <option value="ethernet">Ethernet</option>
                    <option value="serial">Serial</option>
                  </select>
                </label>
                <span className="hint">One device on it = link to the internet.</span>
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="group" aria-label="Devices">
        <div className="group-head">
          <h3>Devices <span className="count">{value.devices.length}</span></h3>
          <button type="button" className="chip" onClick={addDev}>+ Add device</button>
        </div>
        {value.devices.map((d) => (
          <div className="item" key={d.id}>
            <div className="item-line">
              <select aria-label="Category" value={d.category} onChange={(e) => changeCategory(d, e.target.value as Category)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
              <select aria-label="Model" value={d.model} onChange={(e) => setDev(d.id, { model: e.target.value })}>
                {modelsFor(d.category).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <input aria-label="Quantity" className="qty" type="number" min={1} max={500} value={d.quantity} onChange={(e) => setDev(d.id, { quantity: toQty(e.target.value) })} />
              <button type="button" className="x" aria-label="Remove device" onClick={() => removeDev(d.id)}>x</button>
            </div>
            <div className="item-opts">
              {isGateway(d.category) ? (
                <>
                  <span className="hint">Networks:</span>
                  {value.networks.map((n) => (
                    <label key={n.id} className={d.networks.includes(n.id) ? 'pill on' : 'pill'}>
                      <input type="checkbox" checked={d.networks.includes(n.id)} onChange={() => toggleNet(d, n.id)} />
                      {n.name} <span className="dim">{n.type}</span>
                    </label>
                  ))}
                </>
              ) : (
                <label className="inline">In network
                  <select aria-label="LAN" value={d.networks[0] ?? ''} onChange={(e) => setDev(d.id, { networks: [e.target.value] })}>
                    {d.networks[0] === undefined ? <option value="">Choose a LAN</option> : null}
                    {lans.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>
        ))}
      </section>

      <div className="field">
        <span className="label">Start from an example (optional)</span>
        <div className="chips">
          {EXAMPLES.map((e) => (
            <button key={e.id} type="button" className="chip" onClick={() => onChange(e.project)}>{e.label}</button>
          ))}
          <button
            type="button"
            className="chip"
            onClick={() => onChange({ name: '', baseBlock: '10.0.0.0/16', networks: [], devices: [] })}
          >
            Clear all
          </button>
        </div>
      </div>
    </form>
  );
}
