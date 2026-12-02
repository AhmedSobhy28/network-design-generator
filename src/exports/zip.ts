import JSZip from 'jszip';
import type { ExportBundle } from './types';
import type { DeviceConfig, NetworkDesign } from '../types/network';
import { exportJson } from './json';
import { cablingToCsv, matrixToCsv } from './csv';

/**
 * Build a downloadable zip archive containing the design as JSON, CSV
 * extracts, per-device configuration templates and a combined config file.
 */
export async function exportZip(bundle: ExportBundle): Promise<Blob> {
  const zip = new JSZip();
  zip.file('README.txt', buildReadme(bundle));
  zip.file('design.json', exportJson(bundle));
  zip.file('ip-plan.csv', buildIpPlanCsv(bundle.design));
  zip.file('cabling.csv', cablingToCsv(bundle.cabling));
  zip.file('connectivity.csv', matrixToCsv(bundle.matrix));

  const configs = zip.folder('configs');
  if (!configs) {
    throw new Error('Could not create the configs folder inside the archive.');
  }
  for (const config of bundle.configs) {
    configs.file(`${safeName(config.hostname)}.txt`, configToText(config));
  }
  configs.file('ALL.txt', bundle.configs.map(configToText).join('\n\n'));

  return zip.generateAsync({ type: 'blob' });
}

/** Readable archive intro: purpose, mode and an important disclaimer. */
function buildReadme(bundle: ExportBundle): string {
  const date = bundle.generatedAt.slice(0, 10);
  return [
    'Network Design Export',
    '=====================',
    '',
    `Purpose: ${bundle.design.requirements.purpose}`,
    `Mode: ${bundle.design.mode}`,
    `Base block: ${bundle.design.requirements.baseBlock}`,
    `Generated: ${date}`,
    '',
    'Contents:',
    '  design.json      - full design data',
    '  ip-plan.csv      - VLANs and subnets',
    '  cabling.csv      - port-to-port cable plan',
    '  connectivity.csv - allowed/denied traffic matrix',
    '  configs/         - one configuration template per device (+ ALL.txt)',
    '',
    'DISCLAIMER: These configurations are TEMPLATES only. Always review and',
    'verify them in Packet Tracer, GNS3 or CML before applying to real',
    'equipment.',
    '',
  ].join('\n');
}

/** Join a VLAN with its subnet row for the IP plan CSV. */
function vlanSubnetRows(design: NetworkDesign): string[][] {
  return design.vlans.map((vlan) => {
    const subnet = design.subnets.find((s) => s.vlanId === vlan.id);
    return [
      String(vlan.id),
      vlan.name,
      subnet?.network ?? '',
      subnet !== undefined ? `/${subnet.prefix}` : '',
      subnet?.mask ?? '',
      subnet?.gateway ?? '',
    ];
  });
}

/** CSV of VLANs and their subnets used by the zip archive. */
function buildIpPlanCsv(design: NetworkDesign): string {
  const header = ['vlanId', 'name', 'network', 'prefix', 'mask', 'gateway'];
  const all = [header, ...vlanSubnetRows(design)];
  return all.map((row) => row.map((f) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(',')).join('\r\n') + '\r\n';
}

/** Render one device config with optional IOS-style "!" reason comments. */
function configToText(config: DeviceConfig): string {
  const header = `! ${config.hostname}`;
  const lines = config.lines.flatMap((line) => {
    const why = line.why !== undefined ? [`! ${line.why}`] : [];
    return [...why, line.cmd];
  });
  return [header, ...lines].join('\n');
}

/** Keep only filename-safe characters and fall back to a generic name. */
function safeName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned : 'device';
}
