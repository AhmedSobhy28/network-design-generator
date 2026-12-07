import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Network } from 'lucide-react';
import { moveDevice } from '../utils/move';
import { autoNetworks } from '../utils/autonets';
import type { ReactElement } from 'react';

import { ThemeToggle } from '../components/ThemeToggle';
import { Dropdown } from '../components/Dropdown';
import { ExportBar } from '../components/ExportBar';
import type { CanvasEdits } from '../components/TopologyCanvas';

const TopologyCanvas = lazy(() => import('../components/TopologyCanvas').then((m) => ({ default: m.TopologyCanvas })));
// Each panel is its own chunk: a visitor who only looks at the drawing does not parse the config
// renderer, and the chunks are warmed once the page is idle so opening a tab never waits.
const loadCabling = () => import('../components/tabs/CablingTab');
const loadConfigs = () => import('../components/tabs/ConfigsTab');
const loadHardware = () => import('../components/tabs/HardwareTab');
const loadIpPlan = () => import('../components/tabs/IpPlanTab');
const loadMatrix = () => import('../components/tabs/MatrixTab');
const CablingTab = lazy(() => loadCabling().then((m) => ({ default: m.CablingTab })));
const ConfigsTab = lazy(() => loadConfigs().then((m) => ({ default: m.ConfigsTab })));
const HardwareTab = lazy(() => loadHardware().then((m) => ({ default: m.HardwareTab })));
const IpPlanTab = lazy(() => loadIpPlan().then((m) => ({ default: m.IpPlanTab })));
const MatrixTab = lazy(() => loadMatrix().then((m) => ({ default: m.MatrixTab })));
import { PingWhy } from '../components/PingWhy';
import { Builder } from '../components/Builder';
import { Button } from '../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { traceLabel } from '../generators/trace';
import type { CanvasTrace, PingTrace } from '../generators/trace';
import { useDesign } from '../hooks/useDesign';
import type { ConfigMode, Project } from '../types/project';
import { loadDesign, projectFromJson, saveDesign } from '../utils/persist';

const TABS = [
  { id: 'topology', label: 'Drawing' },
  { id: 'cabling', label: 'Cables' },
  { id: 'ip', label: 'IP addresses' },
  { id: 'configs', label: 'Configs' },
] as const;

const MORE_TABS = [
  { id: 'matrix', label: 'Ping tests' },
  { id: 'hardware', label: 'Devices to buy' },
] as const;

type TabId = (typeof TABS)[number]['id'] | (typeof MORE_TABS)[number]['id'];

/** First visit: a small sample is already drawn, so the first screen shows what the tool does. */
const SAMPLE: Project = {
  name: 'Sample network',
  baseBlock: '10.0.0.0/16',
  growthPercent: 25,
  networks: [],
  devices: [
    { id: 'd0', category: 'router', model: '2911', quantity: 1, networks: [] },
    { id: 'd1', category: 'switch', model: '2960-24TT', quantity: 2, networks: [] },
    { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 4, networks: [] },
  ],
  wantedNetworks: 3,
};
const SAMPLE_AUTO = autoNetworks(SAMPLE);

type Snap = { project: Project; drawn: Project | null };

const NOTHING: Project = { name: '', baseBlock: '10.0.0.0/16', networks: [], devices: [] };

const RESTORED = loadDesign();

export default function Home(): ReactElement {
  const [project, setProject] = useState<Project>(RESTORED ? RESTORED.project : SAMPLE);
  const [drawn, setDrawn] = useState<Project | null>(RESTORED ? RESTORED.drawn : SAMPLE_AUTO.project);
  const [dirty, setDirty] = useState(Boolean(RESTORED?.dirty));
  const [autoNotes, setAutoNotes] = useState<string[]>(RESTORED ? [] : SAMPLE_AUTO.notes);
  const [isSample, setIsSample] = useState(!RESTORED);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const [revealKey, setRevealKey] = useState(0);
  const [tab, setTab] = useState<TabId>('topology');
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  // Basic is the default: the shortest config that makes the network work. Full adds the hardening.
  const [configMode, setConfigMode] = useState<ConfigMode>('basic');
  // The drawing is the heaviest part of the first paint. Mount it one frame later so the shell,
  // the builder and the stats paint first instead of queueing behind the canvas.
  const [canvasReady, setCanvasReady] = useState(false);
  const result = useDesign(drawn ?? NOTHING, configMode);
  // The ping route the drawing is walking: set from the "Why will it ping?" panel, cleared by the canvas.
  const [trace, setTrace] = useState<CanvasTrace | null>(null);
  const onTrace = useCallback((next: PingTrace | null) => {
    setTrace((prev) => {
      if (!next) return prev === null ? prev : null;
      const same =
        prev !== null &&
        prev.trace.from === next.from &&
        prev.trace.to === next.to &&
        prev.trace.ok === next.ok &&
        prev.trace.reason === next.reason &&
        traceLabel(prev.trace) === traceLabel(next);
      // Same route as the one on screen: keep it (and its animation) untouched.
      return same ? prev : { key: (prev?.key ?? 0) + 1, trace: next };
    });
  }, []);
  // Same route, walked again from the start.
  const replayTrace = useCallback(() => setTrace((prev) => (prev ? { key: prev.key + 1, trace: prev.trace } : prev)), []);

  const remember = (): void => {
    setPast((h) => [...h.slice(-49), { project, drawn }]);
    setFuture([]);
  };
  const undo = (): void => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setFuture((f) => [...f, { project, drawn }]);
    setProject(last.project);
    setDrawn(last.drawn);
  };
  const redo = (): void => {
    const nxt = future[future.length - 1];
    if (!nxt) return;
    setFuture(future.slice(0, -1));
    setPast((h) => [...h, { project, drawn }]);
    setProject(nxt.project);
    setDrawn(nxt.drawn);
  };
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setCanvasReady(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Warm the tab chunks once the page is idle, so opening a tab never shows the placeholder.
  useEffect(() => {
    const warm = (): void => {
      void loadIpPlan();
      void loadConfigs();
      void loadMatrix();
      void loadCabling();
      void loadHardware();
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) {
      const id = idle(warm, { timeout: 3000 });
      return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // On a phone the drawing starts far below the builder: after Draw (or opening a file) bring it into view.
  useEffect(() => {
    if (revealKey === 0 || !window.matchMedia('(max-width: 960px)').matches) return undefined;
    const t = window.setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [revealKey]);

  useEffect(() => {
    if (!isSample) saveDesign({ project, drawn, dirty });
  }, [project, drawn, dirty, isSample]);

  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const p = projectFromJson(await file.text());
      remember();
      setProject(p);
      setDrawn(p);
      setAutoNotes([]);
      setDirty(false);
      setIsSample(false);
      setImportError(null);
      setRevealKey((k) => k + 1);
      setTab('topology');
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Could not open this file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const edit = (next: Project): void => {
    setProject(next);
    setIsSample(false);
    if (next.devices.length === 0) {
      clearDrawing();
      return;
    }
    if (drawn) setDirty(true);
  };
  const draw = (): void => {
    setIsSample(false);
    remember();
    const a = autoNetworks(project);
    setAutoNotes(a.notes);
    setDrawn(a.project);
    setDirty(false);
    setRevealKey((k) => k + 1);
    setTab('topology');
  };
  // Takes the drawing away and keeps the device list, so Draw can put it back. Undo restores both.
  const clearDrawing = (): void => {
    if (!drawn) return;
    remember();
    setDrawn(null);
    setDirty(false);
    setAutoNotes([]);
    setTrace(null);
    setIsSample(false);
  };

  const patchDrawn = (patch: Partial<Project>): void => {
    setDrawn((d) => (d ? { ...d, ...patch } : d));
    setProject((p) => ({ ...p, ...patch }));
  };
  const edits: CanvasEdits = {
    onMove: (pos) => { remember(); patchDrawn({ positions: { ...(drawn?.positions ?? {}), ...pos } }); },
    onLink: (a, b) => { remember(); patchDrawn({ manualLinks: [...(drawn?.manualLinks ?? []), { a, b }] }); },
    onUnlink: (pairs) => {
      remember();
      patchDrawn({ manualLinks: (drawn?.manualLinks ?? []).filter((m) => !pairs.some((p) => (p.a === m.a && p.b === m.b) || (p.a === m.b && p.b === m.a))) });
    },
    onResetLayout: () => { remember(); patchDrawn({ positions: {} }); },
    onMoveDevice: (name, lanId) => {
      if (!drawn) return 'Nothing is drawn yet.';
      const r = moveDevice(drawn, result.design, name, lanId);
      if (!r.ok) return r.reason;
      remember();
      setDrawn(r.project);
      setProject((p) => ({ ...p, devices: r.project.devices, networks: r.project.networks, positions: {} }));
      return null;
    },
    onUndo: undo,
    onRedo: redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="dot" aria-hidden="true"><Network size={14} strokeWidth={1.75} /></span>
          <h1>Network Design Generator</h1>
        </div>
        <p className="tagline">Name it, add your devices, press Draw. Cables, IPs and settings come with it.</p>
        <span className="tab-spacer" />
        <ThemeToggle />
      </header>

      <div className="layout">
        <aside>
          <h2 className="sr-only">Describe your network</h2>
          <Builder value={project} onChange={edit} rowErrors={drawn ? result.rowErrors : undefined} />
          <Button type="button" className="h-10 w-full text-[13.5px]" onClick={draw} disabled={project.devices.length === 0}>
            Draw my network
          </Button>
          {project.devices.length === 0 ? <p className="hint" role="status">Add at least one device to draw a network.</p> : null}
          {drawn !== null ? (
            <div className="open-row">
              <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={clearDrawing}>Clear drawing</Button>
              <span className="hint">Clears the drawing and keeps your devices. Undo brings it back.</span>
            </div>
          ) : null}
          <div className="open-row">
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e.target.files?.[0])} />
            <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={() => fileRef.current?.click()} title="Open a design you saved with Download, JSON">Open saved design (JSON)</Button>
            <span className="hint">Your work is also kept in this browser automatically.</span>
          </div>
          {importError ? <div className="error" role="alert"><strong>Could not open the file.</strong> {importError}</div> : null}
        </aside>

        <main className="panel result" ref={resultRef}>
          <h2 className="sr-only">Your design</h2>
          {drawn === null ? (
            <div className="empty-state">
              <h2>Nothing drawn yet</h2>
              <ol>
                <li>Give the project a name.</li>
                <li>Add your devices - what it is, the Packet Tracer model and how many.</li>
                <li>Press <b>Draw my network</b> and watch it build itself.</li>
              </ol>
              {past.length > 0 ? (
                <p className="empty-undo">
                  <Button type="button" variant="outline" size="sm" onClick={undo}>Undo</Button>
                  <span>Bring back the drawing you cleared.</span>
                </p>
              ) : null}
            </div>
          ) : result.errors.length > 0 ? (
            <div className="error" role="alert">
              <strong>Cannot build this design yet.</strong>
              <ul>{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          ) : (
            <>
              {dirty ? (
                <div className="dirty" role="status">
                  You changed something. <Button type="button" variant="outline" size="sm" onClick={draw}>Draw again</Button> to update the design.
                </div>
              ) : null}
              {isSample ? <div className="dirty" role="status">This is a sample. Change the devices on the left, then press Draw my network to make your own.</div> : null}
              <ul className="stats">
                <li><b>{result.design.project.name.trim() || 'Untitled'}</b><span>project</span></li>
                <li><b>{result.design.devices.length}</b><span>devices</span></li>
                <li><b>{result.design.links.length}</b><span>cables</span></li>
              </ul>
              <Tabs value={tab} onValueChange={(v) => setTab(v as TabId)}>
                <div className="tabs">
                  <TabsList className="tabs-list">
                    {TABS.map((t) => (
                      <TabsTrigger key={t.id} value={t.id} className="tab">
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <Dropdown
                    label="More tabs"
                    className={MORE_TABS.some((t) => t.id === tab) ? 'tab more active' : 'tab more'}
                    buttonText={MORE_TABS.find((t) => t.id === tab)?.label ?? 'More…'}
                    value={MORE_TABS.some((t) => t.id === tab) ? tab : undefined}
                    options={MORE_TABS.map((t) => ({ value: t.id, label: t.label }))}
                    onChange={(v) => setTab(v as TabId)}
                  />
                  <span className="tab-spacer" />
                  <ExportBar result={result} showTopology={() => setTab('topology')} />
                </div>
                <TabsContent value="topology" className="tabpanel">
                  <Suspense fallback={<div className="canvas panel" aria-busy="true" />}>
                    {canvasReady ? (
                      <TopologyCanvas design={result.design} revealKey={revealKey} edits={edits} trace={trace} onClearTrace={() => onTrace(null)} />
                    ) : (
                      <div className="canvas panel" aria-busy="true" />
                    )}
                  </Suspense>
                  {canvasReady ? <PingWhy design={result.design} matrix={result.matrix} onTrace={onTrace} onReplay={replayTrace} /> : null}
                </TabsContent>
                <TabsContent value="ip" className="tabpanel">
                  <Suspense fallback={<div className="panel" aria-busy="true" />}>
                    <IpPlanTab design={result.design} />
                  </Suspense>
                </TabsContent>
                <TabsContent value="configs" className="tabpanel">
                  <Suspense fallback={<div className="panel" aria-busy="true" />}>
                    <ConfigsTab configs={result.configs} mode={configMode} onModeChange={setConfigMode} />
                  </Suspense>
                </TabsContent>
                <TabsContent value="matrix" className="tabpanel">
                  <Suspense fallback={<div className="panel" aria-busy="true" />}>
                    <MatrixTab rows={result.matrix} />
                  </Suspense>
                </TabsContent>
                <TabsContent value="cabling" className="tabpanel">
                  <Suspense fallback={<div className="panel" aria-busy="true" />}>
                    <CablingTab rows={result.cabling} />
                  </Suspense>
                </TabsContent>
                <TabsContent value="hardware" className="tabpanel">
                  <Suspense fallback={<div className="panel" aria-busy="true" />}>
                    <HardwareTab design={result.design} />
                  </Suspense>
                </TabsContent>
              </Tabs>
              {autoNotes.length > 0 ? <ul className="messages">{autoNotes.map((n, i) => <li key={i} className="info">{n}</li>)}</ul> : null}
              <ul className="messages">
                {result.design.messages.map((m, i) => (
                  <li key={i} className={m.level}>{m.text}</li>
                ))}
              </ul>
            </>
          )}
        </main>
      </div>
      <footer className="site-footer">© 2026 Ahmed Sobhy</footer>
    </div>
  );
}
