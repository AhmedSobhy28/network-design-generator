import { useState } from 'react';
import type { ReactElement } from 'react';

import { ExportBar } from '../components/ExportBar';
import { CablingTab } from '../components/tabs/CablingTab';
import { ConfigsTab } from '../components/tabs/ConfigsTab';
import { HardwareTab } from '../components/tabs/HardwareTab';
import { IpPlanTab } from '../components/tabs/IpPlanTab';
import { MatrixTab } from '../components/tabs/MatrixTab';
import { TopologyCanvas } from '../components/TopologyCanvas';
import { Wizard } from '../components/Wizard';
import { useDesign } from '../hooks/useDesign';
import type { Requirements } from '../types/network';
import { PRESETS } from '../utils/presets';

const TABS = [
  { id: 'topology', label: 'Topology' },
  { id: 'ip', label: 'IP plan' },
  { id: 'configs', label: 'Configs' },
  { id: 'matrix', label: 'Ping matrix' },
  { id: 'cabling', label: 'Cabling' },
  { id: 'hardware', label: 'Recommended hardware' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function Home(): ReactElement {
  const [req, setReq] = useState<Requirements>(PRESETS[1].requirements);
  const [tab, setTab] = useState<TabId>('topology');
  const result = useDesign(req);
  const { design } = result;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="dot" />
          <h1>Network Design Generator</h1>
        </div>
        <p className="tagline">Devices and purpose in. Topology, IP plan, Cisco configs, ping matrix and cabling out.</p>
      </header>

      <div className="layout">
        <aside>
          <Wizard value={req} onChange={setReq} />
        </aside>

        <main className="panel result">
          {result.error ? (
            <div className="error" role="alert">
              <strong>Cannot build this design.</strong> {result.error}
            </div>
          ) : (
            <>
              <ul className="stats">
                <li><b>{design.mode === 'roas' ? 'Router on a stick' : 'Layer 3 core'}</b><span>mode</span></li>
                <li><b>{design.vlans.length}</b><span>VLANs</span></li>
                <li><b>{design.devices.length}</b><span>device nodes</span></li>
                <li><b>{design.links.length}</b><span>links</span></li>
              </ul>
              <ExportBar result={result} showTopology={() => setTab('topology')} />
              <div className="tabs" role="tablist">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    className={tab === t.id ? 'tab active' : 'tab'}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <section className="tabpanel" key={tab}>
                {tab === 'topology' && <TopologyCanvas design={design} />}
                {tab === 'ip' && <IpPlanTab design={design} />}
                {tab === 'configs' && <ConfigsTab configs={result.configs} />}
                {tab === 'matrix' && <MatrixTab rows={result.matrix} />}
                {tab === 'cabling' && <CablingTab rows={result.cabling} />}
                {tab === 'hardware' && <HardwareTab design={design} />}
              </section>
              <ul className="messages">
                {design.messages.map((m, i) => (
                  <li key={i} className={m.level}>{m.text}</li>
                ))}
              </ul>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
