import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { CATALOG } from '../src/engine/catalog';
import { exportPkt, decodePkt, encodePkt } from '../src/exports/pkt';
import { expandRanges, linkLocal, mergeConfig, prepareConfig, splitVlans } from '../src/exports/pkt/build';
import { Twofish } from '../src/exports/pkt/twofish';
import type { ExportBundle } from '../src/exports';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { EXAMPLES } from '../src/utils/examples';
import type { Project } from '../src/types/project';

const files = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = async (file: string): Promise<unknown> => JSON.parse(files[`../public/pkt/${file}`]);

function bundleOf(project: Project): ExportBundle {
  const design = buildDesign(project);
  return { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
}

describe('pkt codec', () => {
  it('Twofish matches the official zero-key test vector', () => {
    const ct = new Twofish(new Uint8Array(16)).encryptBlock(new Uint8Array(16));
    expect(Array.from(ct, (b) => b.toString(16).padStart(2, '0')).join('')).toBe('9f589f5cf6122c32b6bfec2f2ae8c35a');
  });
  it('encode then decode returns the same XML, and damage is detected', async () => {
    const xml = '<PACKETTRACER5><VERSION>8.2.0.0162</VERSION>' + 'x'.repeat(5000) + '</PACKETTRACER5>';
    const bytes = await encodePkt(xml);
    expect(await decodePkt(bytes)).toBe(xml);
    bytes[10] ^= 1;
    await expect(decodePkt(bytes)).rejects.toThrow();
  });
});

describe('pkt helpers', () => {
  it('derives the EUI-64 link-local like Packet Tracer', () => {
    expect(linkLocal('0090.0CC7.8E5A')).toBe('FE80::290:CFF:FEC7:8E5A');
  });
  it('expands interface ranges and drops key generation and comments', () => {
    expect(expandRanges(['interface range Fa0/1 - 3', ' switchport mode access'])).toEqual([
      'interface Fa0/1', ' switchport mode access', 'interface Fa0/2', ' switchport mode access', 'interface Fa0/3', ' switchport mode access',
    ]);
    expect(prepareConfig(['! note', 'crypto key generate rsa modulus 1024', 'ip ssh version 2', 'end'])).toEqual(['ip ssh version 2']);
  });
  it('merges into an existing interface block and replaces shutdown', () => {
    const out = mergeConfig(['hostname A', 'interface Gi0/0', ' no ip address', ' shutdown', '!', 'end'], ['hostname B', 'interface Gi0/0', ' ip address 10.0.0.1 255.255.255.0', ' no shutdown']);
    expect(out).toEqual(['hostname B', 'interface Gi0/0', ' ip address 10.0.0.1 255.255.255.0', ' no shutdown', '!', 'end']);
  });
  it('moves VLANs into the database', () => {
    const { rest, vlans } = splitVlans(['vlan 10', ' name HR', 'interface Fa0/1', ' switchport access vlan 20']);
    expect(rest).toEqual(['interface Fa0/1', ' switchport access vlan 20']);
    expect([...vlans]).toEqual([[10, 'HR'], [20, null]]);
  });
});

describe('pkt export of the examples', () => {
  for (const ex of EXAMPLES) {
    it(`${ex.id}: builds, decodes and keeps every device and cable`, async () => {
      const b = bundleOf(ex.project);
      const { bytes, result } = await exportPkt(b, load);
      const xml = await decodePkt(bytes);
      expect(xml).toBe(result.xml);
      expect(xml.startsWith('<PACKETTRACER5>')).toBe(true);
      expect(xml).not.toContain('@@');
      expect((xml.match(/<LINK>/g) ?? []).length).toBe(result.links);
      for (const d of b.design.devices) expect(xml).toContain(`>${d.name}</NAME>`);
      expect(result.devices).toBe(b.design.devices.length);
      // every cable of the design is in the file unless a warning says why not
      expect(result.links + result.warnings.filter((w) => w.startsWith('Cable')).length).toBe(b.design.links.length);
    });
  }
});

describe('pkt export of every catalog model', () => {
  for (const m of CATALOG) {
    it(`${m.id} builds`, async () => {
      const devices: Project['devices'] = [];
      if (m.category === 'router' || m.category === 'l3switch' || m.category === 'firewall') {
        devices.push({ id: 'd1', category: m.category, model: m.id, quantity: 1, networks: ['n1'] }, { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 2, networks: ['n1'] });
      } else if (m.category === 'switch') {
        devices.push({ id: 'd0', category: 'router', model: '2911', quantity: 1, networks: ['n1'] }, { id: 'd1', category: 'switch', model: m.id, quantity: 1, networks: ['n1'] }, { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 2, networks: ['n1'] });
      } else {
        devices.push({ id: 'd0', category: 'router', model: '2911', quantity: 1, networks: ['n1'] }, { id: 'd2', category: m.category, model: m.id, quantity: 2, networks: ['n1'] });
      }
      const b = bundleOf({ name: `t-${m.id}`, baseBlock: '10.0.0.0/16', networks: [{ id: 'n1', name: 'LAN', type: 'LAN' }], devices });
      const { bytes, result } = await exportPkt(b, load);
      const xml = await decodePkt(bytes);
      expect(xml).not.toContain('@@');
      expect(result.devices).toBe(b.design.devices.length);
      const skipped = result.warnings.filter((w) => w.startsWith('Cable'));
      const standIn = result.warnings.some((w) => w.includes('in its place'));
      // a model with real Packet Tracer data loses no cable, except the documented catalog gaps
      // Switch-PT is the one real model whose Packet Tracer ports (FastEthernet0/1, 1/1, 2/1 ...) are fewer than the catalog lists
      if (!standIn && m.id !== 'PT-Switch') expect(skipped, skipped.join('\n')).toEqual([]);
    });
  }
});
