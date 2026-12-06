import { buildDesign } from '../engine/build';
import { parseBundleJson } from '../exports/json';
import type { Project } from '../types/project';

/** Browser storage key. Only the design (names, models, counts, cables, positions) is stored. No passwords, no keys. */
export const STORAGE_KEY = 'ndg.design.v1';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface Saved {
  project: Project;
  drawn: Project | null;
  /** True when the builder has changes that are not drawn yet. */
  dirty?: boolean;
}

function isProject(v: unknown): v is Project {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = v as Record<string, unknown>;
  return typeof p.name === 'string' && typeof p.baseBlock === 'string' && Array.isArray(p.devices) && Array.isArray(p.networks);
}

/** A project is safe to restore only if the engine builds it without errors. Never throws. */
export function buildsCleanly(p: Project): boolean {
  try {
    const d = buildDesign(p);
    return d.devices.length > 0 && !d.messages.some((m) => m.level === 'error');
  } catch {
    return false;
  }
}

export function saveDesign(s: Saved, storage: Pick<Storage, 'setItem'> = window.localStorage): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, project: s.project, drawn: s.drawn, dirty: Boolean(s.dirty) }));
  } catch {
    /* storage full or blocked: autosave is a convenience, never an error */
  }
}

/** Returns the saved design, or null when there is none or it is damaged. Never throws. */
export function loadDesign(storage: Pick<Storage, 'getItem'> = window.localStorage): Saved | null {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!isProject(data.project)) return null;
    const drawn = data.drawn === null ? null : isProject(data.drawn) ? data.drawn : undefined;
    if (drawn === undefined) return null;
    if (drawn && !buildsCleanly(drawn)) return null;
    // A builder with no devices cannot make a drawing, so a drawing saved beside one is left over
    // from before the devices were removed: drop it rather than show a network that is not there.
    if (drawn && data.project.devices.length === 0) return { project: data.project, drawn: null, dirty: false };
    return { project: data.project, drawn, dirty: data.dirty === true && drawn !== null };
  } catch {
    return null;
  }
}

/** Reads a design JSON file (the one Download > JSON writes). Throws an Error with a plain message when it is not usable. */
export function projectFromJson(text: string): Project {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('This file is too big to be a saved design.');
  const bundle = parseBundleJson(text);
  const p = (bundle.design as unknown as { project: unknown }).project;
  if (!isProject(p)) throw new Error('This file has no usable design inside.');
  if (!buildsCleanly(p)) throw new Error('This design cannot be built. It may be damaged or from a different version.');
  return p;
}
