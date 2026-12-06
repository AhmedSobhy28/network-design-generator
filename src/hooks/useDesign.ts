import { useMemo } from 'react';

import { buildDesign } from '../engine/build';
import { buildCablingTable } from '../generators/cabling';
import type { CablingRow } from '../generators/cabling';
import { generateConfigs } from '../generators/configs';
import { buildMatrix } from '../generators/matrix';
import type { MatrixRow } from '../generators/matrix';
import type { ConfigMode, Design, DeviceConfig, Project } from '../types/project';

export interface DesignResult {
  design: Design;
  configs: DeviceConfig[];
  matrix: MatrixRow[];
  cabling: CablingRow[];
  /** Set when generation failed; the other fields are then empty. */
  errors: string[];
  /** First error per device row, so the builder can show it next to the row. */
  rowErrors: Record<string, string>;
}

/** Runs the whole pipeline for a project. Pure and synchronous. */
export function buildAll(project: Project, mode: ConfigMode = 'full'): DesignResult {
  const design = buildDesign(project);
  const bad = design.messages.filter((m) => m.level === 'error');
  const errors = bad.map((m) => m.text);
  const rowErrors: Record<string, string> = {};
  for (const m of bad) if (m.deviceId && !rowErrors[m.deviceId]) rowErrors[m.deviceId] = m.text;
  if (errors.length > 0 || design.devices.length === 0) {
    return { design, configs: [], matrix: [], cabling: [], errors: errors.length > 0 ? errors : ['Could not generate a design.'], rowErrors };
  }
  return {
    design,
    configs: generateConfigs(design, mode),
    matrix: buildMatrix(design),
    cabling: buildCablingTable(design),
    errors: [],
    rowErrors,
  };
}

export function useDesign(project: Project, mode: ConfigMode = 'full'): DesignResult {
  return useMemo(() => buildAll(project, mode), [project, mode]);
}
