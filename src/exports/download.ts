import { saveAs } from 'file-saver';
import type { NetworkDesign } from '../types/network';

/**
 * Trigger a browser download of a blob under the given filename.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  saveAs(blob, filename);
}

/**
 * Build a filename like 'network-design-clinic-2026-12-03.zip' from the
 * design purpose (sanitised) and a date string.
 */
export function exportFilename(design: NetworkDesign, date: string, ext: string): string {
  const slug = design.requirements.purpose
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const name = slug.length > 0 ? slug : 'design';
  const cleanExt = ext.replace(/^\./, '');
  return `network-design-${name}-${date}.${cleanExt}`;
}
