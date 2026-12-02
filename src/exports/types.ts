import type { DeviceConfig, NetworkDesign } from '../types/network';
import type { ConnectivityRow } from '../generators/connectivity';
import type { CablingRow } from '../generators/cabling';

export interface ExportBundle {
  design: NetworkDesign;
  configs: DeviceConfig[];
  matrix: ConnectivityRow[];
  cabling: CablingRow[];
  generatedAt: string;
}
