import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { exportPkt } from '../src/exports/pkt';
import type { ExportBundle } from '../src/exports';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { TEMPLATES, templateProject } from '../src/utils/templates';

const files = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = async (file: string): Promise<unknown> => JSON.parse(files[`../public/pkt/${file}`]);

describe('ready templates', () => {
  for (const t of TEMPLATES) {
    it(`${t.label} builds clean and exports to a PKT without warnings`, async () => {
      const r = templateProject(t, t.areas, t.name, '10.0.0.0/16', t.internet);
      const design = buildDesign(r.project);
      expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
      const ips = design.addresses.filter((a) => a.ip).map((a) => a.ip);
      expect(new Set(ips).size).toBe(ips.length);
      const ports = design.links.flatMap((l) => [`${l.from.device}|${l.from.port}`, `${l.to.device}|${l.to.port}`]);
      expect(new Set(ports).size).toBe(ports.length);
      const b: ExportBundle = { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
      const { result } = await exportPkt(b, load);
      expect(result.warnings).toEqual([]);
      expect(result.links).toBe(design.links.length);
      expect(buildMatrix(design).filter((m) => !m.allowed)).toEqual([]);
    });
  }
  it('smart home uses cameras and sensors, not generic devices, and the home gateway', () => {
    const t = TEMPLATES.find((x) => x.id === 'smarthome')!;
    const design = buildDesign(templateProject(t, t.areas, t.name, '10.0.0.0/16', true).project);
    expect(design.devices.filter((d) => d.model === 'IP-Camera')).toHaveLength(3);
    expect(design.devices.filter((d) => d.model === 'Smart-Sensor')).toHaveLength(6);
    expect(design.devices.some((d) => d.model === '819HGW')).toBe(true);
    expect(design.devices.some((d) => d.name.startsWith('CAM'))).toBe(true);
  });
});
