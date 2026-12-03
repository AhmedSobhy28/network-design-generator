import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { cablingToCsv, exportFilename, exportJson, exportPdf, exportZip, matrixToCsv, parseBundleJson } from '../src/exports';
import type { ExportBundle } from '../src/exports';
import { buildCablingTable } from '../src/generators/cabling';
import { generateConfigs } from '../src/generators/configs';
import { buildMatrix } from '../src/generators/matrix';
import { EXAMPLES } from '../src/utils/examples';

const design = buildDesign(EXAMPLES[0].project);
const bundle: ExportBundle = {
  design,
  configs: generateConfigs(design),
  matrix: buildMatrix(design),
  cabling: buildCablingTable(design),
  generatedAt: '2026-12-03T10:00:00.000Z',
};

describe('json', () => {
  it('is deterministic and round-trips', () => {
    expect(exportJson(bundle)).toBe(exportJson(bundle));
    const back = parseBundleJson(exportJson(bundle));
    expect(back.design.devices).toHaveLength(design.devices.length);
    expect(back.cabling).toHaveLength(bundle.cabling.length);
  });
  it('rejects bad input with plain messages', () => {
    expect(() => parseBundleJson('nope')).toThrow(/Invalid JSON/);
    expect(() => parseBundleJson('[]')).toThrow(/expected a JSON object/);
    expect(() => parseBundleJson('{"design":{},"configs":[],"matrix":[],"cabling":[],"generatedAt":"x"}')).toThrow(/"design" is missing/);
  });
});

describe('csv', () => {
  it('writes a header and one CRLF row per cable', () => {
    const csv = cablingToCsv(bundle.cabling);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('n,from,fromPort,to,toPort,cable,network,note,steps');
    expect(lines).toHaveLength(bundle.cabling.length + 1);
  });
  it('quotes fields with commas and quotes', () => {
    const csv = matrixToCsv([{ from: 'a', fromNetwork: 'x', to: 'b', toNetwork: 'y', target: '1.1.1.1', allowed: true, reason: 'one, "two"', pingCommand: 'ping 1.1.1.1' }]);
    expect(csv).toContain('"one, ""two"""');
  });
});

describe('filename, zip and pdf', () => {
  it('names files from the project name', () => {
    expect(exportFilename(design, '2026-12-03', 'zip')).toBe('network-design-two-sites-2026-12-03.zip');
    expect(exportFilename({ ...design, project: { ...design.project, name: '' } }, '2026-12-03', 'pdf')).toBe('network-design-design-2026-12-03.pdf');
  });
  it('zip holds design, csvs and one config per device', async () => {
    const blob = await exportZip(bundle);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const names = Object.keys(zip.files);
    expect(names).toContain('design.json');
    expect(names).toContain('addresses.csv');
    expect(names).toContain('configs/R1.txt');
    expect(names).toContain('configs/ALL.txt');
  });
  it('pdf renders to a non-trivial blob', () => {
    const blob = exportPdf(bundle);
    expect(blob.size).toBeGreaterThan(5000);
  });
});
