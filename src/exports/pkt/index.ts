export { encodePkt, decodePkt } from './codec';
export { buildPktXml, loadPktData, fetchLoader } from './build';
export type { BuildResult, PktLoader } from './build';

import type { ExportBundle } from '../types';
import { encodePkt } from './codec';
import { buildPktXml, loadPktData } from './build';
import type { BuildResult, PktLoader } from './build';

/** Builds the .pkt file bytes for a bundle. `load` reads the template files (see fetchLoader). */
export async function exportPkt(bundle: ExportBundle, load: PktLoader): Promise<{ bytes: Uint8Array; result: BuildResult }> {
  const data = await loadPktData(bundle.design, load);
  const result = buildPktXml(bundle.design, bundle.configs, data);
  return { bytes: await encodePkt(result.xml), result };
}
