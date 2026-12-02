import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { ExportBundle } from '../src/exports';
import { exportJson, parseBundleJson, cablingToCsv, matrixToCsv, exportFilename, exportZip, exportPdf } from '../src/exports';

const design: ExportBundle['design'] = {
  requirements: {
    purpose: 'clinic',
    departments: [
      { name: 'Reception', pcs: 6, printers: 1 },
      { name: 'Consultation', pcs: 8, printers: 1 },
    ],
    servers: 1,
    guestWifi: true,
    redundancy: false,
    baseBlock: '10.0.0.0/16',
  },
  mode: 'roas',
  vlans: [
    { id: 10, name: 'Staff', devices: 14, requiredHosts: 18 },
    { id: 20, name: 'Guest', devices: 6, requiredHosts: 10 },
  ],
  subnets: [
    {
      vlanId: 10,
      name: 'Staff',
      network: '10.0.10.0',
      prefix: 27,
      mask: '255.255.255.224',
      wildcard: '0.0.0.31',
      gateway: '10.0.10.1',
      firstHost: '10.0.10.1',
      lastHost: '10.0.10.30',
      broadcast: '10.0.10.31',
      usableHosts: 30,
      kind: 'vlan',
    },
    {
      vlanId: 20,
      name: 'Guest',
      network: '10.0.20.0',
      prefix: 28,
      mask: '255.255.255.240',
      wildcard: '0.0.0.15',
      gateway: '10.0.20.1',
      firstHost: '10.0.20.1',
      lastHost: '10.0.20.14',
      broadcast: '10.0.20.15',
      usableHosts: 14,
      kind: 'vlan',
    },
  ],
  devices: [
    { id: 'rtr-1', name: 'RTR-1', kind: 'router', model: 'ISR 4331' },
    { id: 'core-1', name: 'CORE-SW-1', kind: 'l3switch', model: 'Catalyst 3560', vlans: [10, 20] },
    { id: 'acc-1', name: 'ACC-SW-1', kind: 'switch', model: 'Catalyst 2960-24TT', vlans: [10, 20] },
    { id: 'grp-staff', name: 'Staff PCs', kind: 'pc', model: 'PC', count: 14, vlanId: 10 },
  ],
  links: [
    {
      id: 'l1',
      from: { device: 'RTR-1', port: 'Gi0/0' },
      to: { device: 'CORE-SW-1', port: 'Gi0/1' },
      kind: 'routed',
      subnet: '10.0.0.0/30',
    },
  ],
  acls: [
    { action: 'deny', srcVlan: 20, dstVlan: 10, note: 'Guest cannot reach staff' },
    { action: 'permit', srcVlan: 'any', dstVlan: 'any', note: 'Default allow elsewhere' },
  ],
  hardware: [
    { role: 'router', model: 'Cisco ISR 4331', quantity: 1, why: 'Enough throughput for a clinic of 14 staff PCs with headroom' },
    { role: 'access-switch', model: 'Catalyst 2960-24TT', quantity: 1, why: '24 access ports cover both departments' },
  ],
  messages: [{ level: 'info', text: 'Guest wifi isolated from staff by ACL.' }],
};

const configs: ExportBundle['configs'] = [
  {
    deviceId: 'rtr-1',
    hostname: 'RTR-1',
    lines: [
      { cmd: 'hostname RTR-1', why: 'name the device' },
      { cmd: 'enable secret cisco' },
    ],
  },
];

const matrix: ExportBundle['matrix'] = [
  {
    from: 'Guest',
    to: 'Staff',
    allowed: false,
    reason: 'Guest is isolated from staff',
    pingCommand: 'ping 10.0.10.1 source vlan20',
  },
  {
    from: 'Staff, "quoted"',
    to: 'Guest',
    allowed: true,
    reason: 'line with\nnewline and, comma',
    pingCommand: 'ping 10.0.20.1',
  },
];

const cabling: ExportBundle['cabling'] = [
  {
    from: 'RTR-1',
    fromPort: 'Gi0/0',
    to: 'CORE-SW-1',
    toPort: 'Gi0/1',
    cable: 'Copper straight-through',
    cables: 1,
    vlans: 'routed',
  },
];

const bundle: ExportBundle = {
  design,
  configs,
  matrix,
  cabling,
  generatedAt: '2026-12-02T10:00:00.000Z',
};

describe('csv', () => {
  it('quotes fields with commas, quotes and newlines and uses CRLF', () => {
    const csv = matrixToCsv(matrix);
    const lines = csv.split('\r\n');
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(lines[0]).toBe('from,to,allowed,reason,pingCommand');
    expect(lines[1]).toBe('Guest,Staff,no,Guest is isolated from staff,ping 10.0.10.1 source vlan20');
    expect(lines[2]).toContain('"Staff, ""quoted"""');
    expect(lines[2]).toContain('"line with\nnewline and, comma"');
  });

  it('builds cabling csv with header and values', () => {
    const csv = cablingToCsv(cabling);
    expect(csv.split('\r\n')[0]).toBe('from,fromPort,to,toPort,cable,cables,vlans');
    expect(csv.split('\r\n')[1]).toBe('RTR-1,Gi0/0,CORE-SW-1,Gi0/1,Copper straight-through,1,routed');
  });
});

describe('json', () => {
  it('round-trips a bundle', () => {
    const text = exportJson(bundle);
    const parsed = parseBundleJson(text);
    expect(parsed).toEqual(bundle);
  });

  it('produces stable key order', () => {
    expect(exportJson(bundle)).toBe(exportJson(parseBundleJson(exportJson(bundle))));
  });

  it('rejects invalid input with a clear error', () => {
    expect(() => parseBundleJson('not json')).toThrow(/Invalid JSON/);
    expect(() => parseBundleJson('[]')).toThrow(/expected a JSON object/);
    expect(() => parseBundleJson('{}')).toThrow(/missing required field/);
    expect(() => parseBundleJson('{"design":{},"configs":[],"matrix":[],"cabling":[],"generatedAt":"x"}')).toThrow(/"design" is missing/);
  });
});

describe('exportFilename', () => {
  it('builds a slug from the purpose and the date', () => {
    expect(exportFilename(design, '2026-12-03', 'zip')).toBe('network-design-clinic-2026-12-03.zip');
  });

  it('uses the purpose of a different design in the filename', () => {
    const empty = { ...design, requirements: { ...design.requirements, purpose: 'office' as const } };
    expect(exportFilename(empty, '2026-12-03', 'pdf')).toBe('network-design-office-2026-12-03.pdf');
  });
});

describe('exportZip', () => {
  it('contains the expected file names', async () => {
    const blob = await exportZip(bundle);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const names = Object.keys(zip.files).sort();
    expect(names).toContain('README.txt');
    expect(names).toContain('design.json');
    expect(names).toContain('ip-plan.csv');
    expect(names).toContain('cabling.csv');
    expect(names).toContain('connectivity.csv');
    expect(names).toContain('configs/RTR-1.txt');
    expect(names).toContain('configs/ALL.txt');
  });

  it('writes why comments as IOS comment lines', async () => {
    const blob = await exportZip(bundle);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const text = await zip.files['configs/RTR-1.txt'].async('string');
    expect(text).toContain('! name the device');
    expect(text).toContain('hostname RTR-1');
  });
});

describe('exportPdf', () => {
  it('returns a PDF blob over 1000 bytes', () => {
    const blob = exportPdf(bundle);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('starts with the PDF magic bytes', async () => {
    const blob = exportPdf(bundle);
    const head = await blob.slice(0, 5).text();
    expect(head.startsWith('%PDF')).toBe(true);
  });
});
