import { describe, expect, it } from 'vitest';

import { buildDesign } from '../src/engine/build';
import { decodePkt, exportPkt } from '../src/exports/pkt';
import type { ExportBundle } from '../src/exports';
import { generateConfigs } from '../src/generators/configs';
import { buildCablingTable } from '../src/generators/cabling';
import { buildMatrix } from '../src/generators/matrix';
import { askGemini } from '../src/utils/gemini';
import { buildDescribePrompt, extractJson, specToProject } from '../src/utils/describe';
import { buildGraph } from '../src/utils/layout';
import { areasProject } from '../src/utils/offices';

const files = import.meta.glob('../public/pkt/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = async (file: string): Promise<unknown> => JSON.parse(files[`../public/pkt/${file}`]);

/** The checks the app promises for every generated design, whoever chose the numbers. */
async function expectSound(raw: unknown): Promise<void> {
  const r = specToProject(raw);
  expect(r).not.toBeNull();
  const design = buildDesign(r!.project);
  expect(design.messages.filter((m) => m.level === 'error')).toEqual([]);
  // unique names and unique IPs
  expect(new Set(design.devices.map((d) => d.name)).size).toBe(design.devices.length);
  const ips = design.addresses.filter((a) => a.ip).map((a) => a.ip);
  expect(new Set(ips).size).toBe(ips.length);
  // every port used once
  const ports = design.links.flatMap((l) => [`${l.from.device}|${l.from.port}`, `${l.to.device}|${l.to.port}`]);
  expect(new Set(ports).size).toBe(ports.length);
  // no two devices on the same spot
  const spots = buildGraph(design).nodes.map((n) => `${n.x}|${n.y}`);
  expect(new Set(spots).size).toBe(spots.length);
  // the PKT keeps every cable, has no warnings and positive coordinates
  const b: ExportBundle = { design, configs: generateConfigs(design), matrix: buildMatrix(design), cabling: buildCablingTable(design), generatedAt: 'x' };
  const { bytes, result } = await exportPkt(b, load);
  expect(result.warnings).toEqual([]);
  expect(result.links).toBe(design.links.length);
  const xml = await decodePkt(bytes);
  for (const m of xml.matchAll(/<LOGICAL>\s*<X>(-?[\d.]+)<\/X>\s*<Y>(-?[\d.]+)<\/Y>/g)) {
    expect(Number(m[1])).toBeGreaterThanOrEqual(0);
    expect(Number(m[2])).toBeGreaterThanOrEqual(0);
  }
  // every end device can reach every other end device
  const pings = buildMatrix(design).filter((m) => !m.allowed);
  expect(pings).toEqual([]);
}

describe('describe your network', () => {
  it('parses fenced and chatty AI answers, rejects garbage', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":2} hope it helps')).toEqual({ a: 2 });
    expect(extractJson('no json here')).toBeNull();
    expect(specToProject(null)).toBeNull();
    expect(specToProject({ areas: [] })).toBeNull();
    expect(specToProject({ areas: [{ name: 'x', devices: { toaster: 3 } }] })).toBeNull();
  });

  it('the prompt carries the description and the rules', () => {
    const p = buildDescribePrompt('a house with two floors');
    expect(p).toContain('a house with two floors');
    expect(p).toContain('JSON only');
  });

  it('a home with Wi-Fi and internet is sound', async () => {
    await expectSound({ name: 'Home', internet: true, areas: [{ name: 'Home', devices: { laptop: 3, ap: 1, other: 4, printer: 1 } }] });
  });
  it('a school with 6 areas is sound', async () => {
    await expectSound({
      name: 'School',
      internet: true,
      areas: ['Lab 1', 'Lab 2', 'Admin', 'Library', 'Teachers', 'Server room'].map((n, i) => ({ name: n, devices: { pc: 5 + i, printer: 1, ap: 1, server: i === 5 ? 3 : 0 } })),
    });
  });
  it('a big area needs more than one switch and stays sound', async () => {
    const r = specToProject({ areas: [{ name: 'Hall', devices: { pc: 60, laptop: 20 } }, { name: 'Office', devices: { pc: 4 } }] });
    expect(r!.project.devices.find((d) => d.category === 'switch' && d.networks[0] === 'n1')!.quantity).toBe(4);
    await expectSound({ areas: [{ name: 'Hall', devices: { pc: 60, laptop: 20 } }, { name: 'Office', devices: { pc: 4 } }] });
  });
  it('silly input is clamped, deduplicated and cut', async () => {
    const raw = {
      name: '<b>x</b>'.repeat(30),
      internet: 'yes',
      areas: Array.from({ length: 9 }, () => ({ name: 'Same', devices: { pc: '7', laptop: -5, ap: 20, server: 'abc' } })),
    };
    const r = specToProject(raw)!;
    expect(r.notes.join(' ')).toContain('left out');
    const names = r.project.networks.filter((n) => n.type === 'LAN').map((n) => n.name);
    expect(new Set(names).size).toBe(names.length);
    expect(r.project.name.length).toBeLessThanOrEqual(60);
    await expectSound(raw);
  });
  it('every shape from 1 to 6 areas, with and without internet, is sound', async () => {
    for (let n = 1; n <= 6; n += 1) {
      for (const internet of [false, true]) {
        const raw = { name: `t${n}`, internet, areas: Array.from({ length: n }, (_, i) => ({ name: `A${i + 1}`, devices: { pc: 1 + (i % 3), ipphone: i % 2, printer: 1, other: i % 4 } })) };
        await expectSound(raw);
      }
    }
  });
  it('tells the user when the internet link does not fit', () => {
    const r = areasProject('x', '10.0.0.0/16', Array.from({ length: 6 }, (_, i) => ({ name: `A${i}`, counts: { pc: 1 } })), { internet: true });
    expect(r.notes.join(' ')).toContain('No internet link');
  });
  it('the Gemini helper asks for JSON and returns the text (mocked network, no real call)', async () => {
    const calls: string[] = [];
    const fetchFn = (url: string, init?: RequestInit): Promise<Response> => {
      calls.push(url);
      if (url.includes('pageSize')) return Promise.resolve(new Response(JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 }));
      const body = JSON.parse(String(init?.body)) as { generationConfig?: { responseMimeType?: string } };
      expect(body.generationConfig?.responseMimeType).toBe('application/json');
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"areas":[{"name":"A","devices":{"pc":2}}]}' }] } }] }), { status: 200 }));
    };
    const out = await askGemini('k', 'p', true, fetchFn);
    expect(specToProject(extractJson(out.text))).not.toBeNull();
    expect(calls.length).toBe(2);
  });
});

import { TEMPLATES, templateProject } from '../src/utils/templates';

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
