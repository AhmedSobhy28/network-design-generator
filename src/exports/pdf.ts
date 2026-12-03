import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExportBundle } from './types';
import type { Design, DeviceConfig } from '../types/project';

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
export function exportPdf(bundle: ExportBundle, drawing?: { dataUrl: string; width: number; height: number; format?: 'PNG' | 'JPEG' }): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawTitle(doc, bundle.design);
  if (drawing && drawing.width > 0 && drawing.height > 0) {
    const maxW = PAGE_WIDTH - MARGIN * 2;
    const k = Math.min(maxW / drawing.width, 150 / drawing.height);
    const w = drawing.width * k;
    const h = drawing.height * k;
    doc.addImage(drawing.dataUrl, drawing.format ?? 'PNG', MARGIN + (maxW - w) / 2, cursorY, w, h);
    cursorY += h + 6;
  }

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
function buildTables(design: Design, cabling: ExportBundle['cabling'], matrix: ExportBundle['matrix']): TableSpec[] {
  const netName = (id: string): string => design.networks.find((n) => n.id === id)?.name ?? '';
  return [
    {
      title: 'Summary',
      head: ['Item', 'Detail'],
      body: [
        ['Project', design.project.name],
        ['Base block', design.project.baseBlock],
        ['Networks', design.networks.map((n) => `${n.name} (${n.type})`).join(', ')],
        ['Devices', String(design.devices.length)],
        ['Cables', String(design.links.length)],
      ],
      fontSize: 8,
    },
    {
      title: 'IP Plan',
      head: ['Network', 'Type', 'Subnet', 'Mask', 'Gateway', 'Usable range'],
      body: design.subnets.map((s) => [
        s.name,
        s.type,
        `${s.network}/${s.prefix}`,
        s.mask,
        s.gateway ?? '-',
        `${s.firstHost} - ${s.lastHost}`,
      ]),
    },
    {
      title: 'Addresses',
      head: ['Device', 'Network', 'IP', 'Mask', 'How'],
      body: design.addresses.map((a) => [a.device, netName(a.networkId), a.ip || 'DHCP', a.mask, a.mode]),
    },
    {
      title: 'Devices',
      head: ['Name', 'Category', 'Packet Tracer model', 'Added by tool'],
      body: design.devices.map((d) => [d.name, d.category, d.ptName, d.auto ? 'yes' : '']),
    },
    {
      title: 'Cabling',
      head: ['#', 'From', 'Port', 'To', 'Port', 'Cable', 'Network', 'Note'],
      body: cabling.map((c) => [String(c.n), c.from, c.fromPort, c.to, c.toPort, c.cable, c.network, c.note]),
      fontSize: 7,
    },
    {
      title: 'Routes',
      head: ['Device', 'Destination', 'Mask', 'Next hop', 'Why'],
      body: design.routes.map((r) => [r.device, r.destination, r.mask, r.nextHop, r.why]),
      fontSize: 7,
    },
    {
      title: 'Ping Matrix',
      head: ['From', 'To', 'Target', 'Result', 'Reason'],
      body: matrix.map((m) => [`${m.from} (${m.fromNetwork})`, `${m.to} (${m.toNetwork})`, m.target, m.allowed ? 'Allowed' : 'Denied', m.reason]),
      fontSize: 7,
    },
    {
      title: 'Recommended Packet Tracer devices',
      head: ['Role', 'Devices', 'Your model', 'Suggested', 'Why'],
      body: design.hardware.map((h) => [h.role, h.devices.join(', '), h.yourModel, h.recommended, h.why]),
      fontSize: 7,
    },
  ];
}

/** Dark header band with the design title on the first page. */
function drawTitle(doc: jsPDF, design: Design): void {
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, PAGE_WIDTH, HEADER_HEIGHT, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(BODY_FONT, 'bold');
  doc.setFontSize(13);
  doc.text('Network Design', MARGIN, 10);
  doc.setFont(BODY_FONT, 'normal');
  doc.setFontSize(9);
  doc.text(design.project.name, MARGIN, 16);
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
