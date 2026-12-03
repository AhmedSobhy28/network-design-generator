import type { Project } from '../types/project';
import { DEFAULT_OFFICES, officesProject } from './offices';

/** Optional starting points. The user can change everything. */
export interface Example {
  id: string;
  label: string;
  project: Project;
}

export const EXAMPLES: Example[] = [
  {
    id: 'two-sites',
    label: 'Two sites + internet',
    project: {
      name: 'Two sites',
      baseBlock: '10.0.0.0/16',
      networks: [
        { id: 'n1', name: 'HQ LAN', type: 'LAN', dhcp: true },
        { id: 'n2', name: 'Branch LAN', type: 'LAN', dhcp: true },
        { id: 'n3', name: 'HQ to Branch', type: 'WAN', medium: 'serial' },
        { id: 'n4', name: 'Internet', type: 'WAN', medium: 'ethernet' },
      ],
      devices: [
        { id: 'd1', category: 'router', model: '2911', quantity: 1, networks: ['n1', 'n3', 'n4'] },
        { id: 'd2', category: 'router', model: '1941', quantity: 1, networks: ['n2', 'n3'] },
        { id: 'd3', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
        { id: 'd4', category: 'pc', model: 'PC-PT', quantity: 6, networks: ['n1'] },
        { id: 'd5', category: 'server', model: 'Server-PT', quantity: 1, networks: ['n1'] },
        { id: 'd6', category: 'pc', model: 'PC-PT', quantity: 4, networks: ['n2'] },
        { id: 'd7', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n2'] },
      ],
    },
  },
  {
    id: 'campus',
    label: 'L3 switch + guest LAN',
    project: {
      name: 'Small campus',
      baseBlock: '172.16.0.0/16',
      networks: [
        { id: 'n1', name: 'Staff', type: 'LAN', dhcp: true },
        { id: 'n2', name: 'Servers', type: 'LAN', dhcp: false },
        { id: 'n3', name: 'Guest', type: 'LAN', dhcp: true, isolated: true },
        { id: 'n4', name: 'Core to Edge', type: 'WAN', medium: 'ethernet' },
        { id: 'n5', name: 'Internet', type: 'WAN', medium: 'ethernet' },
      ],
      devices: [
        { id: 'd1', category: 'l3switch', model: '3560-24PS', quantity: 1, networks: ['n1', 'n2', 'n3', 'n4'] },
        { id: 'd2', category: 'router', model: '2911', quantity: 1, networks: ['n4', 'n5'] },
        { id: 'd3', category: 'switch', model: '2960-24TT', quantity: 2, networks: ['n1'] },
        { id: 'd4', category: 'pc', model: 'PC-PT', quantity: 12, networks: ['n1'] },
        { id: 'd5', category: 'laptop', model: 'Laptop-PT', quantity: 3, networks: ['n1'] },
        { id: 'd6', category: 'server', model: 'Server-PT', quantity: 2, networks: ['n2'] },
        { id: 'd7', category: 'laptop', model: 'Laptop-PT', quantity: 4, networks: ['n3'] },
        { id: 'd8', category: 'ap', model: 'AccessPoint-PT', quantity: 1, networks: ['n3'] },
      ],
    },
  },
  {
    id: 'single',
    label: 'Single LAN',
    project: {
      name: 'Home lab',
      baseBlock: '192.168.0.0/16',
      networks: [{ id: 'n1', name: 'Home', type: 'LAN', dhcp: true }],
      devices: [
        { id: 'd1', category: 'router', model: '1941', quantity: 1, networks: ['n1'] },
        { id: 'd2', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n1'] },
        { id: 'd3', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n1'] },
      ],
    },
  },
  {
    id: 'office',
    label: 'Full office (departments)',
    project: {
      name: 'Company office',
      baseBlock: '10.0.0.0/16',
      networks: [
        { id: 'n1', name: 'CEO Office', type: 'LAN', dhcp: false },
        { id: 'n2', name: 'Managers', type: 'LAN', dhcp: false },
        { id: 'n3', name: 'HR', type: 'LAN', dhcp: false },
        { id: 'n4', name: 'Accounting', type: 'LAN', dhcp: false },
        { id: 'n5', name: 'Workers', type: 'LAN', dhcp: false },
        { id: 'n6', name: 'IT and Server Room', type: 'LAN', dhcp: false },
        { id: 'n7', name: 'Core to Edge', type: 'WAN', medium: 'ethernet' },
        { id: 'n8', name: 'Internet', type: 'WAN', medium: 'ethernet' },
      ],
      devices: [
        { id: 'd1', category: 'l3switch', model: '3650-24PS', quantity: 1, networks: ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'] },
        { id: 'd2', category: 'router', model: '2911', quantity: 1, networks: ['n7', 'n8'] },
        { id: 'd3', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n1'] },
        { id: 'd4', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n1'] },
        { id: 'd5', category: 'laptop', model: 'Laptop-PT', quantity: 1, networks: ['n1'] },
        { id: 'd6', category: 'ipphone', model: '7960', quantity: 1, networks: ['n1'] },
        { id: 'd7', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n1'] },
        { id: 'd8', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n2'] },
        { id: 'd9', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n2'] },
        { id: 'd10', category: 'ipphone', model: '7960', quantity: 3, networks: ['n2'] },
        { id: 'd11', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n2'] },
        { id: 'd12', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n3'] },
        { id: 'd13', category: 'pc', model: 'PC-PT', quantity: 2, networks: ['n3'] },
        { id: 'd14', category: 'laptop', model: 'Laptop-PT', quantity: 1, networks: ['n3'] },
        { id: 'd15', category: 'ipphone', model: '7960', quantity: 1, networks: ['n3'] },
        { id: 'd16', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n3'] },
        // Fingerprint attendance terminal at the HR door. Packet Tracer has no biometric
        // device, so this is its generic wired end device - rename it FINGERPRINT-1 in PT.
        { id: 'd17', category: 'other', model: 'WiredEndDevice-PT', quantity: 1, networks: ['n3'] },
        { id: 'd18', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n4'] },
        { id: 'd19', category: 'pc', model: 'PC-PT', quantity: 3, networks: ['n4'] },
        { id: 'd20', category: 'ipphone', model: '7960', quantity: 1, networks: ['n4'] },
        { id: 'd21', category: 'printer', model: 'Printer-PT', quantity: 1, networks: ['n4'] },
        { id: 'd22', category: 'switch', model: '2960-24TT', quantity: 2, networks: ['n5'] },
        { id: 'd23', category: 'pc', model: 'PC-PT', quantity: 8, networks: ['n5'] },
        { id: 'd24', category: 'ipphone', model: '7960', quantity: 2, networks: ['n5'] },
        // Fingerprint attendance terminal at the workers entrance - rename it in PT.
        { id: 'd25', category: 'other', model: 'WiredEndDevice-PT', quantity: 1, networks: ['n5'] },
        { id: 'd26', category: 'switch', model: '2960-24TT', quantity: 1, networks: ['n6'] },
        { id: 'd27', category: 'server', model: 'Server-PT', quantity: 3, networks: ['n6'] },
        { id: 'd28', category: 'pc', model: 'PC-PT', quantity: 1, networks: ['n6'] },
        // Fingerprint attendance terminal at the server room door - rename it in PT.
        { id: 'd29', category: 'other', model: 'WiredEndDevice-PT', quantity: 1, networks: ['n6'] },
      ],
    },
  },
  {
    id: 'offices',
    label: '4 offices (2 PCs, phone, printer each)',
    project: officesProject('Four offices', '10.0.0.0/16', DEFAULT_OFFICES),
  },
];
