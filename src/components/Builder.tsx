import { useState } from 'react';
import type { ReactElement } from 'react';

import { CATEGORIES, CATEGORY_LABELS, isGateway, modelsFor } from '../engine/catalog';
import type { Category, DeviceInput, NetworkInput, Project } from '../types/project';
import { EXAMPLES } from '../utils/examples';
import { askGemini } from '../utils/gemini';
import { buildDescribePrompt, extractJson, specToProject } from '../utils/describe';
import { DEFAULT_OFFICES, MAX_OFFICES, officesProject } from '../utils/offices';
import type { OfficesInput, Area } from '../utils/offices';
import { AREA_DEVICES } from '../utils/offices';
import { TEMPLATES, getTemplate, templateProject, templateSummary } from '../utils/templates';

interface BuilderProps {
  value: Project;
  onChange: (next: Project) => void;
  /** First error per device row, shown next to that row. */
  rowErrors?: Record<string, string>;
  /** Called with a finished project when the AI description was understood; the page draws it right away. */
  onDescribe?: (next: Project) => void;
}

const KEY_STORE = 'ndg-gemini-api-key';

interface DescribeState {
  phase: 'idle' | 'busy' | 'done' | 'error';
  message?: string;
  summary?: string[];
  notes?: string[];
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
 * Beginner-first guided builder: 1 name, 2 devices, Draw. Networks are inferred - everything
 * lands in one LAN automatically. Manual LAN/WAN editing lives behind the Advanced toggle
 * with plain explanations, next to the address block, growth and examples.
 */
export function Builder({ value, onChange, rowErrors, onDescribe }: BuilderProps): ReactElement {
  const [advanced, setAdvanced] = useState(false);
  const [text, setText] = useState('');
  const [key, setKey] = useState<string>(() => (typeof window === 'undefined' ? '' : window.localStorage.getItem(KEY_STORE) ?? ''));
  const [desc, setDesc] = useState<DescribeState>({ phase: 'idle' });
  const saveKey = (v: string): void => {
    setKey(v);
    if (v.trim()) window.localStorage.setItem(KEY_STORE, v.trim());
    else window.localStorage.removeItem(KEY_STORE);
  };
  const describe = async (): Promise<void> => {
    if (text.trim().length < 5) {
      setDesc({ phase: 'error', message: 'Write a few words about your network first.' });
      return;
    }
    if (!key.trim()) {
      setDesc({ phase: 'error', message: 'Paste your free Gemini API key first (aistudio.google.com). It stays in this browser only.' });
      return;
    }
    setDesc({ phase: 'busy' });
    try {
      const answer = await askGemini(key.trim(), buildDescribePrompt(text), true);
      const result = specToProject(extractJson(answer.text), value.baseBlock, value.name.trim() || 'My network');
      if (!result) {
        setDesc({ phase: 'error', message: 'The AI answer had no usable devices. Try again with numbers, for example "2 offices, 5 PCs and 1 printer each".' });
        return;
      }
      const project = { ...result.project, name: value.name.trim() || result.project.name };
      onChange(project);
      onDescribe?.(project);
      setDesc({ phase: 'done', summary: result.summary, notes: result.notes });
    } catch (err) {
      setDesc({ phase: 'error', message: err instanceof Error ? err.message : 'The AI did not answer. Try again.' });
    }
  };
  const [tplId, setTplId] = useState<string>('');
  const [tplAreas, setTplAreas] = useState<Area[]>([]);
  const [tplNet, setTplNet] = useState(true);
  const [tplNotes, setTplNotes] = useState<string[]>([]);
  const pickTemplate = (id: string): void => {
    const t = getTemplate(id);
    setTplId(id);
    setTplAreas(t.areas.map((a) => ({ name: a.name, counts: { ...a.counts } })));
    setTplNet(t.internet);
    setTplNotes([]);
  };
  const setTplCount = (i: number, cat: Category, raw: string): void =>
    setTplAreas(tplAreas.map((a, k) => (k === i ? { ...a, counts: { ...a.counts, [cat]: toQty(raw) } } : a)));
  const buildTemplate = (): void => {
    const t = getTemplate(tplId);
    const r = templateProject(t, tplAreas, value.name.trim() || t.name, value.baseBlock, tplNet);
    onChange(r.project);
    onDescribe?.(r.project);
    setTplNotes(r.notes);
  };
  const [off, setOff] = useState<OfficesInput>(DEFAULT_OFFICES);
  const setOffN = (k: keyof OfficesInput, raw: string): void => setOff({ ...off, [k]: toQty(raw) });
  const lans = value.networks.filter((n) => n.type === 'LAN');
  const manyNets = value.networks.length > 1;

  const setNet = (id: string, patch: Partial<NetworkInput>): void =>
    onChange({ ...value, networks: value.networks.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const addNet = (type: 'LAN' | 'WAN'): void => {
    const id = nextId('n', value.networks.map((n) => n.id));
    const count = value.networks.filter((n) => n.type === type).length + 1;
    const net: NetworkInput = type === 'LAN' ? { id, name: `LAN ${count}`, type, dhcp: false } : { id, name: `WAN ${count}`, type, medium: 'ethernet' };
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
      <section className="step" aria-label="Step 1: name">
        <h3><span className="step-num">1</span> Name your project</h3>
        <input className="name-input" aria-label="Project name" value={value.name} placeholder="e.g. My home network" onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </section>

      <section className="step templates" aria-label="Start from a template">
        <h3><span className="step-num">T</span> Start from a ready template</h3>
        <p className="hint">Pick one, change the numbers, press Build. No account or key needed. Or skip this and add your own devices below.</p>
        <div className="tpl-chips" role="group" aria-label="Templates">
          {TEMPLATES.map((t) => (
            <button type="button" key={t.id} className={tplId === t.id ? 'chip on' : 'chip'} aria-pressed={tplId === t.id} onClick={() => pickTemplate(t.id)}>{t.label}</button>
          ))}
        </div>
        {tplId ? (
          <div className="tpl-edit">
            <p className="hint">{getTemplate(tplId).blurb}</p>
            {tplAreas.map((a, i) => (
              <div className="tpl-area" key={i}>
                <input className="tpl-name" aria-label={`Area ${i + 1} name`} value={a.name} onChange={(e) => setTplAreas(tplAreas.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                <div className="tpl-counts">
                  {AREA_DEVICES.filter((d) => d.category !== 'other').map((d) => (
                    <label className="field tiny" key={d.category}>
                      <span className="label">{d.label}</span>
                      <input aria-label={`${a.name} ${d.label}`} type="number" min={0} max={100} value={a.counts[d.category] ?? 0} onChange={(e) => setTplCount(i, d.category, e.target.value)} />
                    </label>
                  ))}
                </div>
                {tplAreas.length > 1 ? <button type="button" className="x" aria-label={`Remove ${a.name}`} onClick={() => setTplAreas(tplAreas.filter((_, k) => k !== i))}>x</button> : null}
              </div>
            ))}
            {tplAreas.length < MAX_OFFICES ? (
              <button type="button" className="chip" onClick={() => setTplAreas([...tplAreas, { name: `Area ${tplAreas.length + 1}`, counts: { pc: 5 } }])}>+ Add an area</button>
            ) : null}
            <label className="inline"><input type="checkbox" checked={tplNet} onChange={(e) => setTplNet(e.target.checked)} /> Connect to the internet</label>
            {(() => {
              const s = templateSummary(tplAreas);
              return <p className="hint">The program adds {s.routers} router{s.routers === 1 ? '' : 's'} and {s.switches} switch{s.switches === 1 ? '' : 'es'} for your {s.devices} devices.</p>;
            })()}
            <button type="button" className="chip add" onClick={buildTemplate}>Build this network</button>
            {tplNotes.map((n, i) => <p className="hint" key={i}>{n}</p>)}
          </div>
        ) : null}
      </section>

      <section className="step describe" aria-label="Describe your network">
        <h3><span className="step-num">AI</span> Describe your network</h3>
        <p className="hint">Write it in your own words, in any language. The AI only reads your description; the program builds the switches, routers, cables and IPs, so the result always opens in Packet Tracer.</p>
        <textarea
          className="describe-text"
          aria-label="Describe your network"
          rows={4}
          placeholder="e.g. A house with 2 floors: 3 laptops, a printer, 2 cameras and Wi-Fi on each floor, plus internet"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {!key ? (
          <input className="describe-key" type="password" aria-label="Gemini API key" placeholder="Your free Gemini API key (stays in this browser)" onChange={(e) => saveKey(e.target.value)} />
        ) : (
          <p className="hint">Gemini key saved in this browser. <button type="button" className="link-btn" onClick={() => saveKey('')}>Forget it</button></p>
        )}
        <button type="button" className="chip add" onClick={() => void describe()} disabled={desc.phase === 'busy'}>
          {desc.phase === 'busy' ? 'Reading your description...' : 'Build it from my description'}
        </button>
        {desc.phase === 'error' ? <p className="row-error" role="alert">{desc.message}</p> : null}
        {desc.phase === 'done' ? (
          <div className="describe-result" role="status">
            <p className="hint">The AI understood this (an AI can be wrong, check the list):</p>
            <ul>{desc.summary?.map((l, i) => <li key={i}>{l}</li>)}</ul>
            {desc.notes?.map((n, i) => <p className="hint" key={i}>{n}</p>)}
          </div>
        ) : null}
      </section>

      <section className="step offices" aria-label="Quick start: offices">
        <h3><span className="step-num">+</span> Quick start: offices</h3>
        <p className="hint">A company with several offices? Every office gets its own switch and network, every two offices share a router, and a central router joins them. Pick the numbers and press Fill in.</p>
        <div className="offices-grid">
          <label className="field"><span className="label">Offices (1-{MAX_OFFICES})</span><input aria-label="Offices" type="number" min={1} max={MAX_OFFICES} value={off.offices} onChange={(e) => setOffN('offices', e.target.value)} /></label>
          <label className="field"><span className="label">PCs each</span><input aria-label="PCs per office" type="number" min={0} max={40} value={off.pcs} onChange={(e) => setOffN('pcs', e.target.value)} /></label>
          <label className="field"><span className="label">Phones each</span><input aria-label="IP phones per office" type="number" min={0} max={40} value={off.phones} onChange={(e) => setOffN('phones', e.target.value)} /></label>
          <label className="field"><span className="label">Printers each</span><input aria-label="Printers per office" type="number" min={0} max={40} value={off.printers} onChange={(e) => setOffN('printers', e.target.value)} /></label>
        </div>
        <button type="button" className="chip add" onClick={() => onChange(officesProject(value.name, value.baseBlock, off))}>Fill in my offices</button>
      </section>

      <section className="step" aria-label="Step 2: devices">
        <h3><span className="step-num">2</span> Add devices</h3>
        <p className="hint">Pick what it is, the Packet Tracer model and how many. Then press Draw my network.</p>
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
            {advanced && isGateway(d.category) && manyNets ? (
              <div className="item-opts">
                <span className="hint">Plugs into:</span>
                {value.networks.map((n) => (
                  <label key={n.id} className={d.networks.includes(n.id) ? 'pill on' : 'pill'}>
                    <input type="checkbox" checked={d.networks.includes(n.id)} onChange={() => toggleNet(d, n.id)} />
                    {n.name} <span className="dim">{n.type}</span>
                  </label>
                ))}
              </div>
            ) : null}
            {advanced && !isGateway(d.category) && lans.length > 1 ? (
              <div className="item-opts">
                <label className="inline">In network
                  <select aria-label="LAN" value={d.networks[0] ?? ''} onChange={(e) => setDev(d.id, { networks: [e.target.value] })}>
                    {d.networks[0] === undefined ? <option value="">Choose a LAN</option> : null}
                    {lans.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                  </select>
                </label>
              </div>
            ) : null}
            {rowErrors?.[d.id] ? <p className="row-error" role="alert">{rowErrors[d.id]}</p> : null}
          </div>
        ))}
        <button type="button" className="chip add" onClick={addDev}>+ Add device</button>
      </section>

      <label className="toggle advanced-toggle">
        <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} />
        <span>Advanced options</span>
      </label>
      {advanced ? (
        <section className="step advanced" aria-label="Advanced options">
          <div className="field">
            <span className="label">Networks (optional)</span>
            <p className="hint">Leave this alone and everything goes in one LAN. A LAN is the devices in one place (one building, one room). A WAN is a link between two places. A WAN with one router is your internet link.</p>
            {value.networks.map((n) => (
              <div className="item" key={n.id}>
                <div className="item-line">
                  <input aria-label="Network name" value={n.name} onChange={(e) => setNet(n.id, { name: e.target.value })} />
                  <select aria-label="Network type" value={n.type} onChange={() => setNet(n.id, n.type === 'LAN' ? { type: 'WAN', medium: 'ethernet' } : { type: 'LAN', dhcp: false })}>
                    <option value="LAN">LAN</option>
                    <option value="WAN">WAN</option>
                  </select>
                  <button type="button" className="x" aria-label={`Remove ${n.name}`} onClick={() => removeNet(n.id)}>x</button>
                </div>
                {n.type === 'LAN' ? (
                  <div className="item-opts">
                    <label className="toggle small"><input type="checkbox" checked={n.dhcp === true} onChange={(e) => setNet(n.id, { dhcp: e.target.checked })} /><span>DHCP for PCs (off: fixed IPs from the plan)</span></label>
                    <label className="toggle small"><input type="checkbox" checked={n.isolated === true} onChange={(e) => setNet(n.id, { isolated: e.target.checked })} /><span>Isolated (internet only)</span></label>
                  </div>
                ) : (
                  <div className="item-opts">
                    <label className="inline">Cable
                      <select value={n.medium ?? 'ethernet'} onChange={(e) => setNet(n.id, { medium: e.target.value as 'ethernet' | 'serial' })}>
                        <option value="ethernet">Ethernet</option>
                        <option value="serial">Serial</option>
                      </select>
                    </label>
                    <span className="hint">One device on a WAN = link to the internet.</span>
                  </div>
                )}
              </div>
            ))}
            <div className="chips">
              <button type="button" className="chip" onClick={() => addNet('LAN')}>+ LAN</button>
              <button type="button" className="chip" onClick={() => addNet('WAN')}>+ WAN</button>
            </div>
          </div>
          <div className="row2">
            <label className="field">
              <span className="label">Address block</span>
              <input className="mono" aria-label="Address block" value={value.baseBlock} onChange={(e) => onChange({ ...value, baseBlock: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Growth room %</span>
              <input type="number" aria-label="Growth room" min={0} max={200} value={value.growthPercent ?? 25} onChange={(e) => onChange({ ...value, growthPercent: toQty(e.target.value) })} />
            </label>
          </div>
          <div className="field">
            <span className="label">Start from an example</span>
            <div className="chips">
              {EXAMPLES.map((e) => (
                <button key={e.id} type="button" className="chip" onClick={() => onChange(e.project)}>{e.label}</button>
              ))}
              <button
                type="button"
                className="chip"
                onClick={() => onChange({ name: value.name, baseBlock: value.baseBlock, networks: [], devices: [] })}
              >
                Clear all
              </button>
            </div>
          </div>
        </section>
      ) : null}
    </form>
  );
}
