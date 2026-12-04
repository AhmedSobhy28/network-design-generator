import { exportBackground } from '../lib/theme';
import { toBlob } from 'html-to-image';

interface PngOptions {
  scale?: number;
  background?: string;
}

/**
 * Render a DOM element to a PNG blob using html-to-image. Throws a clear
 * Error when the browser fails to produce an image.
 */
export async function exportPng(element: HTMLElement, opts?: PngOptions): Promise<Blob> {
  const blob = await toBlob(element, {
    pixelRatio: opts?.scale ?? 2,
    backgroundColor: opts?.background ?? exportBackground(),
  });
  if (blob === null) {
    throw new Error('PNG export failed: the browser could not render the element to an image.');
  }
  return blob;
}
