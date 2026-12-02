import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExportBundle } from './types';
import type { DeviceConfig, NetworkDesign } from '../types/network';

const PAGE_WIDTH = 210;
const MARGIN = 14;
const HEADER_HEIGHT = 22;
const MONO_FONT = 'courier';
const BODY_FONT = 'helvetica';
const HEADER_COLOR: [number, number, number] = [30, 41, 59];

interface TableSpec {
  title: string;
  head: string[];
  body: string[][];
  fontSize?: number;
}

/** Running cursor position (y in mm) on the current page. */
let cursorY = 0;

/**
 * Render the full network design as an A4 portrait PDF: summary, IP plan,
 * VLANs, devices, cabling, connectivity matrix, hardware recommendations and
 * one config per device, with page numbers and footer. Long lines are wrapped
 * so content never overflows the page.
 */
export function exportPdf(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawTitle(doc, bundle.design);

  for (const spec of buildTables(bundle.design, bundle.cabling, bundle.matrix)) {
    drawTable(doc, spec);
  }

  for (const config of bundle.configs) {
    doc.addPage();
    drawConfigPage(doc, config);
  }

  stampPageNumbers(doc);
  return doc.output('blob');
}

/** Build every section table for the report. */
function buildTables(design: NetworkDesign, cabling: ExportBundle['cabling'], matrix: ExportBundle['matrix']): TableSpec[] {
  const req = design.requirements;
  const users = req.departments.reduce((sum, d) => sum + d.pcs, 0);
  const printers = req.departments.reduce((sum, d) => sum + d.printers, 0);
  return [
    {
      title: 'Summary',
      head: ['Section', 'Detail'],
      body: [
        ['Purpose', req.purpose],
        ['Mode', design.mode],
        ['Base block', req.baseBlock],
        ['Departments', req.departments.map((d) => `${d.name} (${d.pcs} PCs)`).join(', ')],
        ['Servers', String(req.servers)],
        ['Guest WiFi', req.guestWifi ? 'Yes' : 'No'],
        ['Redundancy', req.redundancy ? 'Yes' : 'No'],
        ['PCs / Printers', `${users} / ${printers}`],
        ['Devices', String(design.devices.length)],
        ['VLANs', String(design.vlans.length)],
      ],
      fontSize: 8,
    },
    {
      title: 'IP Plan',
      head: ['Name', 'Network', 'Mask', 'Gateway', 'First Host', 'Usable'],
      body: design.subnets.map((s) => [
        s.name,
        `${s.network}/${s.prefix}`,
        s.mask,
        s.gateway ?? '-',
        s.firstHost,
        String(s.usableHosts),
      ]),
    },
    {
      title: 'VLANs',
      head: ['ID', 'Name', 'Devices', 'Required Hosts', 'Subnet'],
      body: design.vlans.map((v) => {
        const subnet = design.subnets.find((s) => s.vlanId === v.id);
        return [String(v.id), v.name, String(v.devices), String(v.requiredHosts), subnet !== undefined ? `${subnet.network}/${subnet.prefix}` : '-'];
      }),
    },
    {
      title: 'Devices',
      head: ['Name', 'Kind', 'Model', 'IP', 'Count', 'VLANs'],
      body: design.devices.map((d) => [
        d.name,
        d.kind,
        d.model,
        d.ip ?? '-',
        d.count !== undefined ? String(d.count) : '-',
        d.vlans !== undefined && d.vlans.length > 0 ? d.vlans.join(', ') : d.vlanId !== undefined ? String(d.vlanId) : '-',
      ]),
    },
    {
      title: 'Cabling',
      head: ['From', 'Port', 'To', 'Port', 'Cable', 'Qty', 'VLANs'],
      body: cabling.map((c) => [c.from, c.fromPort, c.to, c.toPort, c.cable, String(c.cables), c.vlans]),
    },
    {
      title: 'Connectivity Matrix',
      head: ['From', 'To', 'Status', 'Reason', 'Ping Command'],
      body: matrix.map((m) => [m.from, m.to, m.allowed ? 'Allowed' : 'Denied', m.reason, m.pingCommand]),
      fontSize: 7,
    },
    {
      title: 'Hardware Recommendations',
      head: ['Role', 'Model', 'Qty', 'Why'],
      body: design.hardware.map((h) => [h.role, h.model, String(h.quantity), h.why]),
    },
  ];
}

/** Dark header band with the design title on the first page. */
function drawTitle(doc: jsPDF, design: NetworkDesign): void {
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, PAGE_WIDTH, HEADER_HEIGHT, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(BODY_FONT, 'bold');
  doc.setFontSize(13);
  doc.text('Network Design', MARGIN, 10);
  doc.setFont(BODY_FONT, 'normal');
  doc.setFontSize(9);
  doc.text(`${design.requirements.purpose}  -  ${design.mode}`, MARGIN, 16);
  doc.setTextColor(0, 0, 0);
  cursorY = HEADER_HEIGHT + 4;
}

/** Draw one titled section table, paginating automatically when needed. */
function drawTable(doc: jsPDF, spec: TableSpec): void {
  ensureSpace(doc, 16);
  doc.setFont(BODY_FONT, 'bold');
  doc.setFontSize(10);
  doc.text(spec.title, MARGIN, cursorY + 3);
  cursorY += 6;
  autoTable(doc, {
    startY: cursorY,
    margin: { bottom: MARGIN },
    head: [spec.head],
    body: spec.body,
    theme: 'striped',
    headStyles: { fillColor: HEADER_COLOR },
    styles: { fontSize: spec.fontSize ?? 7.5, cellPadding: 1.2, overflow: 'linebreak' },
  });
  const paged = doc as jsPDF & { lastAutoTable?: { finalY: number } };
  cursorY = (paged.lastAutoTable?.finalY ?? cursorY) + 6;
}

/** Move to a new page when the current one is nearly full. */
function ensureSpace(doc: jsPDF, needed: number): void {
  if (cursorY + needed > doc.internal.pageSize.getHeight() - MARGIN) {
    doc.addPage();
    cursorY = MARGIN;
  }
}

/** One config per page, monospace, hard-wrapped so nothing overflows. */
function drawConfigPage(doc: jsPDF, config: DeviceConfig): void {
  cursorY = MARGIN;
  doc.setFont(BODY_FONT, 'bold');
  doc.setFontSize(10);
  doc.text(`Config - ${config.hostname}`, MARGIN, cursorY + 3);
  cursorY += 8;
  doc.setFont(MONO_FONT, 'normal');
  doc.setFontSize(8);
  const maxWidth = PAGE_WIDTH - MARGIN * 2;
  for (const line of config.lines) {
    if (line.why !== undefined) {
      writeLines(doc, wrapText(`! ${line.why}`, maxWidth));
    }
    writeLines(doc, wrapText(line.cmd, maxWidth));
  }
}

/** Print wrapped monospace lines, paginating when the page fills up. */
function writeLines(doc: jsPDF, lines: string[]): void {
  const lineHeight = 3.6;
  for (const line of lines) {
    if (cursorY + lineHeight > doc.internal.pageSize.getHeight() - MARGIN) {
      doc.addPage();
      cursorY = MARGIN;
    }
    doc.text(line, MARGIN, cursorY);
    cursorY += lineHeight;
  }
}

/** Break a string into chunks that fit the given width in monospace 8pt. */
function wrapText(text: string, maxWidth: number): string[] {
  const charWidth = 1.7;
  const maxChars = Math.max(10, Math.floor(maxWidth / charWidth));
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    if (word.length > maxChars) {
      if (current.length > 0) {
        lines.push(current);
        current = '';
      }
      lines.push(...hardSplit(word, maxChars));
      continue;
    }
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length > maxChars && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

/** Split an over-long word into fixed-size chunks. */
function hardSplit(word: string, maxChars: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < word.length; i += maxChars) {
    chunks.push(word.slice(i, i + maxChars));
  }
  return chunks;
}

/** Add "Page x of y" and the footer line to every page. */
function stampPageNumbers(doc: jsPDF): void {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i += 1) {
    doc.setPage(i);
    const height = doc.internal.pageSize.getHeight();
    doc.setFont(BODY_FONT, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 100, 100);
    doc.text(`Page ${i} of ${total}`, MARGIN, height - 6);
    doc.text('Generated by Network Design Generator', PAGE_WIDTH - MARGIN, height - 6, { align: 'right' });
    doc.setTextColor(0, 0, 0);
  }
}
