import { useMemo } from 'react';

import { generateDesign } from '../engine/design';
import { buildCablingTable } from '../generators/cabling';
import type { CablingRow } from '../generators/cabling';
import { buildMatrix } from '../generators/connectivity';
import type { ConnectivityRow } from '../generators/connectivity';
import { generateConfigs } from '../generators/ios';
import type { DeviceConfig, NetworkDesign, Requirements } from '../types/network';

export interface DesignResult {
  design: NetworkDesign;
  configs: DeviceConfig[];
  matrix: ConnectivityRow[];
  cabling: CablingRow[];
  /** Set when generation failed; the other fields are then empty. */
  error: string | null;
}

/**
 * Runs the whole pipeline for a set of requirements. Pure and synchronous:
 * every output is derived from `req`, so it is memoised and never stored.
 */
export function buildAll(req: Requirements): DesignResult {
  const design = generateDesign(req);
  const failed = design.messages.some((m) => m.level === 'error') || design.devices.length === 0;
  if (failed) {
    const first = design.messages.find((m) => m.level === 'error');
    return { design, configs: [], matrix: [], cabling: [], error: first?.text ?? 'Could not generate a design.' };
  }
  return {
    design,
    configs: generateConfigs(design),
    matrix: buildMatrix(design),
    cabling: buildCablingTable(design),
    error: null,
  };
}

export function useDesign(req: Requirements): DesignResult {
  return useMemo(() => buildAll(req), [req]);
}
