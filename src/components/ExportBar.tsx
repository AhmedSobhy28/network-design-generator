import { exportBackground } from '../lib/theme';
import { useState } from 'react';
import type { ReactElement } from 'react';

import type { DesignResult } from '../hooks/useDesign';
import { Dropdown } from './Dropdown';
import { getFullGraphExporter } from '../utils/canvasExport';

type Kind = 'zip' | 'pdf' | 'png' | 'pkt' | 'json' | 'cabling' | 'matrix';

const BUTTONS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'zip', label: 'ZIP', hint: 'Everything: README, JSON, CSVs and one config file per device' },
  { kind: 'pdf', label: 'PDF', hint: 'Printable report with tables and configs' },
  { kind: 'png', label: 'PNG', hint: 'Topology image (switches to the Topology tab first)' },
  { kind: 'pkt', label: 'PKT (beta)', hint: 'Packet Tracer file with devices, cables, addresses and configs. Beta: not tested on every model' },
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
  const [note, setNote] = useState<string | null>(null);

  const run = async (kind: Kind): Promise<void> => {
    setBusy(kind);
    setError(null);
    setNote(null);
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
      if (kind === 'pdf') {
        let drawing: { dataUrl: string; width: number; height: number; format: 'JPEG' } | undefined;
        try {
          showTopology();
          await new Promise((r) => window.setTimeout(r, 400));
          const full = getFullGraphExporter();
          if (full) {
            const blob = await full(1.5);
            const bmp = await createImageBitmap(blob);
            // The drawing prints at most about 180 x 150 mm on the page. 200 dpi is sharp enough there,
            // so shrink to that and save as JPEG: a 7000px PNG made the PDF several MB for no visible gain.
            const scale = Math.min(1, 1500 / bmp.width, 1250 / bmp.height);
            const dw = Math.max(1, Math.round(bmp.width * scale));
            const dh = Math.max(1, Math.round(bmp.height * scale));
            const cv = document.createElement('canvas');
            cv.width = dw;
            cv.height = dh;
            const ctx = cv.getContext('2d');
            if (!ctx) throw new Error('canvas');
            ctx.fillStyle = exportBackground();
            ctx.fillRect(0, 0, dw, dh);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bmp, 0, 0, dw, dh);
            const dataUrl = cv.toDataURL('image/jpeg', 0.85);
            drawing = { dataUrl, width: dw, height: dh, format: 'JPEG' };
          }
        } catch {
          drawing = undefined; // the report still has every table and config
        }
        ex.downloadBlob(ex.exportPdf(bundle, drawing), name('pdf'));
      }
      if (kind === 'pkt') {
        const { bytes, result } = await ex.exportPkt(bundle, ex.fetchLoader(import.meta.env.BASE_URL));
        ex.downloadBlob(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), name('pkt'));
        const extra = result.warnings.length ? ` ${result.warnings.length} item(s) were adjusted or left out: ${result.warnings.slice(0, 3).join(' | ')}${result.warnings.length > 3 ? ' ...' : ''}` : '';
        setNote(`PKT is a beta: it is not tested in real Packet Tracer on every model yet.${extra}`);
      }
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

  const pick = (kind: string): void => {
    if (kind) void run(kind as Kind);
  };

  return (
    <div className="export-bar" role="group" aria-label="Export">
      <Dropdown
        label="Download"
        className="download-select"
        alignRight
        disabled={busy !== null}
        buttonText={busy ? 'Working...' : 'Download...'}
        options={BUTTONS.map((b) => ({ value: b.kind, label: b.label, title: b.hint }))}
        onChange={pick}
      />
      {note ? <span className="export-note" role="status">{note}</span> : null}
      {error ? <span className="export-error" role="alert">{error}</span> : null}
    </div>
  );
}
