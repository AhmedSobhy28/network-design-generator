import { useState } from 'react';
import type { ReactElement } from 'react';

import { ExportBar } from '../components/ExportBar';
import { CablingTab } from '../components/tabs/CablingTab';
import { ConfigsTab } from '../components/tabs/ConfigsTab';
import { HardwareTab } from '../components/tabs/HardwareTab';
import { IpPlanTab } from '../components/tabs/IpPlanTab';
import { MatrixTab } from '../components/tabs/MatrixTab';
import { TopologyCanvas } from '../components/TopologyCanvas';
import { Builder } from '../components/Builder';
import { useDesign } from '../hooks/useDesign';
import type { Project } from '../types/project';
import { EXAMPLES } from '../utils/examples';

const TABS = [
  { id: 'topology', label: 'Topology' },
  { id: 'ip', label: 'IP plan' },
  { id: 'configs', label: 'Configs' },
  { id: 'matrix', label: 'Ping matrix' },
  { id: 'cabling', label: 'Cabling' },
  { id: 'hardware', label: 'Recommended devices' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function Home(): ReactElement {
  const [project, setProject] = useState<Project>(EXAMPLES[0].project);
  const [tab, setTab] = useState<TabId>('topology');
  const result = useDesign(project);
  const { design } = result;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="dot" />
          <h1>Network Design Generator</h1>
        </div>
        <p className="tagline">You choose the devices and networks. It draws the topology and gives the IP plan, configs, cables, ports and ping tests.</p>
      </header>

      <div className="layout">
        <aside>
          <Builder value={project} onChange={setProject} />
        </aside>

        <main className="panel result">
          {result.errors.length > 0 ? (
            <div className="error" role="alert">
              <strong>Cannot build this design yet.</strong>
              <ul>{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          ) : (
            <>
              <ul className="stats">
                <li><b>{design.project.name.trim() || 'Untitled'}</b><span>project</span></li>
                <li><b>{design.networks.length}</b><span>networks</span></li>
                <li><b>{design.devices.length}</b><span>devices</span></li>
                <li><b>{design.links.length}</b><span>cables</span></li>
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
