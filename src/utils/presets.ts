import type { Requirements } from '../types/network';

export interface Preset {
  id: string;
  label: string;
  requirements: Requirements;
}

export const PRESETS: Preset[] = [
  {
    id: 'office',
    label: 'Small office',
    requirements: {
      purpose: 'office',
      departments: [
        { name: 'Sales', pcs: 12, printers: 1 },
        { name: 'IT', pcs: 4, printers: 0 },
      ],
      servers: 2,
      guestWifi: true,
      redundancy: false,
      baseBlock: '10.10.0.0/16',
    },
  },
  {
    id: 'clinic',
    label: 'Clinic',
    requirements: {
      purpose: 'clinic',
      departments: [
        { name: 'Reception', pcs: 8, printers: 1 },
        { name: 'Doctors', pcs: 12, printers: 2 },
        { name: 'IT', pcs: 3, printers: 0 },
      ],
      servers: 2,
      guestWifi: true,
      redundancy: false,
      baseBlock: '10.20.0.0/16',
    },
  },
  {
    id: 'school',
    label: 'School',
    requirements: {
      purpose: 'school',
      departments: [
        { name: 'Teachers', pcs: 40, printers: 4 },
        { name: 'Lab', pcs: 60, printers: 2 },
        { name: 'Admin', pcs: 15, printers: 2 },
        { name: 'IT', pcs: 5, printers: 0 },
      ],
      servers: 4,
      guestWifi: true,
      redundancy: true,
      baseBlock: '10.30.0.0/16',
    },
  },
];
