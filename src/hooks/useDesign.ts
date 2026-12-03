import { useMemo } from 'react';

import { buildDesign } from '../engine/build';
import { buildCablingTable } from '../generators/cabling';
import type { CablingRow } from '../generators/cabling';
import { generateConfigs } from '../generators/configs';
import { buildMatrix } from '../generators/matrix';
import type { MatrixRow } from '../generators/matrix';
import type { Design, DeviceConfig, Project } from '../types/project';

export interface DesignResult {
  design: Design;
  configs: DeviceConfig[];
  matrix: MatrixRow[];
  cabling: CablingRow[];
  /** Set when generation failed; the other fields are then empty. */
  errors: string[];
}

/** Runs the whole pipeline for a project. Pure and synchronous. */
export function buildAll(project: Project): DesignResult {
  const design = buildDesign(project);
  const errors = design.messages.filter((m) => m.level === 'error').map((m) => m.text);
  if (errors.length > 0 || design.devices.length === 0) {
    return { design, configs: [], matrix: [], cabling: [], errors: errors.length > 0 ? errors : ['Could not generate a design.'] };
  }
  return {
    design,
    configs: generateConfigs(design),
    matrix: buildMatrix(design),
    cabling: buildCablingTable(design),
    errors: [],
  };
}

export function useDesign(project: Project): DesignResult {
  return useMemo(() => buildAll(project), [project]);
}
