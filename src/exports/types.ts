import type { Design, DeviceConfig } from '../types/project';
import type { CablingRow } from '../generators/cabling';
import type { MatrixRow } from '../generators/matrix';

export interface ExportBundle {
  design: Design;
  configs: DeviceConfig[];
  matrix: MatrixRow[];
  cabling: CablingRow[];
  generatedAt: string;
}
