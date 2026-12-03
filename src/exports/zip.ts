import JSZip from 'jszip';
import type { ExportBundle } from './types';
import type { Design, DeviceConfig } from '../types/project';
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
  zip.file('addresses.csv', buildAddressCsv(bundle.design));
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
    `Project: ${bundle.design.project.name}`,
    `Base block: ${bundle.design.project.baseBlock}`,
    `Generated: ${date}`,
    '',
    'Contents:',
    '  design.json      - full design data',
    '  ip-plan.csv      - networks and subnets',
    '  addresses.csv    - address of every device',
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

function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map((f) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(',')).join('\r\n') + '\r\n';
}

/** CSV of the subnets used by the zip archive. */
function buildIpPlanCsv(design: Design): string {
  const header = ['name', 'type', 'vlan', 'network', 'prefix', 'mask', 'gateway', 'firstHost', 'lastHost', 'dhcpRange'];
  const rows = design.subnets.map((s) => [
    s.name, s.type, s.vlanId !== undefined ? String(s.vlanId) : '', s.network, String(s.prefix), s.mask, s.gateway ?? '',
    s.firstHost, s.lastHost, s.dhcpRange ? `${s.dhcpRange.first}-${s.dhcpRange.last}` : '',
  ]);
  return toCsv([header, ...rows]);
}

/** CSV of every device address. */
function buildAddressCsv(design: Design): string {
  const header = ['device', 'network', 'ip', 'mask', 'mode', 'port'];
  const rows = design.addresses.map((a) => [
    a.device, design.networks.find((n) => n.id === a.networkId)?.name ?? '', a.ip, a.mask, a.mode, a.port ?? '',
  ]);
  return toCsv([header, ...rows]);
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
