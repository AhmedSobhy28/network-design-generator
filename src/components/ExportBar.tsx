import { useState } from 'react';
import type { ReactElement } from 'react';

import type { DesignResult } from '../hooks/useDesign';
import { getFullGraphExporter } from '../utils/canvasExport';

type Kind = 'zip' | 'pdf' | 'png' | 'json' | 'cabling' | 'matrix';

const BUTTONS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'zip', label: 'ZIP', hint: 'Everything: README, JSON, CSVs and one config file per device' },
  { kind: 'pdf', label: 'PDF', hint: 'Printable report with tables and configs' },
  { kind: 'png', label: 'PNG', hint: 'Topology image (switches to the Topology tab first)' },
  { kind: 'json', label: 'JSON', hint: 'The full design as data' },
  { kind: 'cabling', label: 'Cabling CSV', hint: 'Cabling table for a spreadsheet' },
  { kind: 'matrix', label: 'Matrix CSV', hint: 'Ping matrix for a spreadsheet' },
];

interface ExportBarProps {
  result: DesignResult;
  /** Called before a PNG export so the topology canvas is on screen. */
  showTopology: () => void;
}

/** Export buttons. Heavy libraries (jsPDF, JSZip) load only when a button is used. */
export function ExportBar({ result, showTopology }: ExportBarProps): ReactElement {
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: Kind): Promise<void> => {
    setBusy(kind);
    setError(null);
    try {
      const ex = await import('../exports');
      const now = new Date().toISOString();
      const date = now.slice(0, 10);
      const bundle: import('../exports').ExportBundle = {
        design: result.design,
        configs: result.configs,
        matrix: result.matrix,
        cabling: result.cabling,
        generatedAt: now,
      };
      const name = (ext: string): string => ex.exportFilename(result.design, date, ext);
      const text = (s: string, type: string): Blob => new Blob([s], { type });
      if (kind === 'zip') ex.downloadBlob(await ex.exportZip(bundle), name('zip'));
      if (kind === 'pdf') ex.downloadBlob(ex.exportPdf(bundle), name('pdf'));
      if (kind === 'json') ex.downloadBlob(text(ex.exportJson(bundle), 'application/json'), name('json'));
      if (kind === 'cabling') ex.downloadBlob(text(ex.cablingToCsv(result.cabling), 'text/csv'), name('cabling.csv'));
      if (kind === 'matrix') ex.downloadBlob(text(ex.matrixToCsv(result.matrix), 'text/csv'), name('matrix.csv'));
      if (kind === 'png') {
        showTopology();
        await new Promise((r) => window.setTimeout(r, 400));
        const el = document.querySelector<HTMLElement>('[data-testid="topology-canvas"]');
        if (!el) throw new Error('The topology canvas is not on screen.');
        const full = getFullGraphExporter();
        ex.downloadBlob(full ? await full(2) : await ex.exportPng(el), name('png'));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  const [choice, setChoice] = useState('');

  const pick = (kind: string): void => {
    setChoice('');
    if (kind) void run(kind as Kind);
  };

  return (
    <div className="export-bar" role="group" aria-label="Export">
      <select
        aria-label="Download"
        className="download-select"
        value={choice}
        disabled={busy !== null}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">{busy ? 'Working...' : 'Download...'}</option>
        {BUTTONS.map((b) => (
          <option key={b.kind} value={b.kind} title={b.hint}>
            {b.label}
          </option>
        ))}
      </select>
      {error ? <span className="export-error" role="alert">{error}</span> : null}
    </div>
  );
}
