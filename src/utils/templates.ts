import type { Category, Project } from '../types/project';
import { AREA_DEVICES, MAX_AREAS, areasProject } from './offices';
import type { Area } from './offices';

/** A ready-made starting point. Every number can be edited before the network is built. */
export interface Template {
  id: string;
  label: string;
  blurb: string;
  name: string;
  internet: boolean;
  /** Use a Cisco 819HGW home gateway when the network is small enough for one router. */
  homeGateway?: boolean;
  areas: Area[];
}

export const TEMPLATES: Template[] = [
  {
    id: 'home',
    label: 'Home + Wi-Fi',
    blurb: 'One home gateway with Wi-Fi, a few laptops and a printer.',
    name: 'Home network',
    internet: true,
    homeGateway: true,
    areas: [{ name: 'Home', counts: { laptop: 3, pc: 1, printer: 1, ap: 1 } }],
  },
  {
    id: 'smarthome',
    label: 'Smart home',
    blurb: 'Home gateway, Wi-Fi, cameras and sensors.',
    name: 'Smart home',
    internet: true,
    homeGateway: true,
    areas: [{ name: 'Home', counts: { laptop: 2, pc: 1, ap: 1, camera: 3, sensor: 6 } }],
  },
  {
    id: 'office',
    label: 'Office',
    blurb: 'One office floor with PCs, phones, a server and a printer.',
    name: 'Office network',
    internet: true,
    areas: [{ name: 'Office', counts: { pc: 10, ipphone: 4, server: 1, printer: 2, ap: 1 } }],
  },
  {
    id: 'company',
    label: 'Company with branches',
    blurb: 'Head office plus two branches, joined by routers.',
    name: 'Company network',
    internet: true,
    areas: [
      { name: 'Head office', counts: { pc: 12, ipphone: 6, server: 2, printer: 2, ap: 1 } },
      { name: 'Branch 1', counts: { pc: 5, ipphone: 3, printer: 1 } },
      { name: 'Branch 2', counts: { pc: 5, ipphone: 3, printer: 1 } },
    ],
  },
  {
    id: 'school',
    label: 'School',
    blurb: 'Two computer labs and an admin office.',
    name: 'School network',
    internet: true,
    areas: [
      { name: 'Lab 1', counts: { pc: 20, printer: 1 } },
      { name: 'Lab 2', counts: { pc: 20, printer: 1 } },
      { name: 'Admin', counts: { pc: 5, server: 1, printer: 2, ipphone: 3, ap: 1 } },
    ],
  },
];

export const getTemplate = (id: string): Template => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];

/** What the program will add on top of the devices, for the plain-language line under the numbers. */
export function templateSummary(areas: Area[], homeGateway = false): { routers: number; switches: number; devices: number } {
  const n = Math.min(areas.length, MAX_AREAS);
  const edges = Math.ceil(n / 2);
  const ends = areas.slice(0, n).map((a) => AREA_DEVICES.reduce((s, d) => s + (a.counts[d.category as Category] ?? 0), 0));
  const switches = ends.reduce((s, t) => s + Math.max(1, Math.ceil(t / 22)), 0);
  void homeGateway;
  return { routers: edges + (edges > 1 ? 1 : 0), switches, devices: ends.reduce((s, t) => s + t, 0) };
}

export function templateProject(t: Template, areas: Area[], name: string, baseBlock: string, internet: boolean): { project: Project; notes: string[] } {
  const r = areasProject(name.trim() || t.name, baseBlock, areas, { internet, homeGateway: t.homeGateway });
  return r;
}
