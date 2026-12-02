import type { ExportBundle } from './types';

/** Keys of ExportBundle in their stable serialisation order. */
const BUNDLE_KEYS = ['design', 'configs', 'matrix', 'cabling', 'generatedAt'] as const;

/** Top-level fields every NetworkDesign must contain. */
const DESIGN_KEYS = [
  'requirements',
  'mode',
  'vlans',
  'subnets',
  'devices',
  'links',
  'acls',
  'hardware',
  'messages',
] as const;

/**
 * Serialise a bundle to pretty JSON with a stable key order (top level and
 * inside every object) so identical bundles always produce identical text.
 */
export function exportJson(bundle: ExportBundle): string {
  return JSON.stringify(sortBundle(bundle), null, 2);
}

/** Recursively order object keys alphabetically for deterministic output. */
function sortValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(sortValue) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortValue((value as Record<string, unknown>)[key]);
    }
    return out as T;
  }
  return value;
}

/** Rebuild a bundle object with top-level keys in canonical order. */
function sortBundle(bundle: ExportBundle): ExportBundle {
  const source = bundle as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of BUNDLE_KEYS) {
    out[key] = sortValue(source[key]);
  }
  return out as unknown as ExportBundle;
}

/**
 * Parse JSON text back into an ExportBundle, validating the overall shape.
 * Throws an Error with a plain-language message when the input is invalid.
 */
export function parseBundleJson(text: string): ExportBundle {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON: could not parse the bundle text.');
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid bundle: expected a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  for (const key of BUNDLE_KEYS) {
    if (!(key in obj)) {
      throw new Error(`Invalid bundle: missing required field "${key}".`);
    }
  }
  if (!isRecord(obj.design)) {
    throw new Error('Invalid bundle: "design" must be an object.');
  }
  if (!Array.isArray(obj.configs) || !Array.isArray(obj.matrix) || !Array.isArray(obj.cabling)) {
    throw new Error('Invalid bundle: "configs", "matrix" and "cabling" must be arrays.');
  }
  if (typeof obj.generatedAt !== 'string') {
    throw new Error('Invalid bundle: "generatedAt" must be a string.');
  }
  for (const key of DESIGN_KEYS) {
    if (!(key in obj.design)) {
      throw new Error(`Invalid bundle: "design" is missing required field "${key}".`);
    }
  }
  if (!isRecord(obj.design.requirements)) {
    throw new Error('Invalid bundle: "design.requirements" must be an object.');
  }
  for (const [field, item] of (['configs', 'matrix', 'cabling'] as const).flatMap((field) =>
    (obj[field] as unknown[]).map((item): [string, unknown] => [field, item]),
  )) {
    if (!isRecord(item)) {
      throw new Error(`Invalid bundle: every entry in "${field}" must be an object.`);
    }
  }
  return obj as unknown as ExportBundle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
