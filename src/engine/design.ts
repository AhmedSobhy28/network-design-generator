import type {
  AclRule,
  HardwareRecommendation,
  NetworkDesign,
  Requirements,
  Subnet,
  ValidationMessage,
  Vlan,
} from '../types/network';
import { recommendHardware } from './hardware';
import { sizeVlans } from './sizing';
import { buildTopology } from './topology';
import { allocate } from './vlsm';

function buildAcls(req: Requirements, vlans: Vlan[]): AclRule[] {
  const rules: AclRule[] = [];
  const hasServers = vlans.some((v) => v.id === 100);
  const hasGuest = vlans.some((v) => v.id === 200);
  const hasMgmt = vlans.some((v) => v.id === 99);

  const itDeptIndex = req.departments.findIndex(
    (d) => d.name.trim().toUpperCase() === 'IT',
  );
  const itVlanId = itDeptIndex >= 0 ? (itDeptIndex + 1) * 10 : null;

  if (itVlanId !== null) {
    rules.push({
      action: 'permit',
      srcVlan: itVlanId,
      dstVlan: 'any',
      note: 'IT department has unrestricted access to all internal VLANs and the internet.',
    });
  }

  if (hasMgmt) {
    rules.push({
      action: 'deny',
      srcVlan: 'any',
      dstVlan: 99,
      note: 'Block all non-IT traffic from reaching the management VLAN.',
    });
  }

  if (hasGuest) {
    rules.push({
      action: 'deny',
      srcVlan: 200,
      dstVlan: 200,
      note: 'Isolate guest Wi-Fi clients from internal networks.',
    });
    for (const v of vlans) {
      if (v.id !== 200) {
        rules.push({
          action: 'deny',
          srcVlan: 200,
          dstVlan: v.id,
          note: `Deny guest Wi-Fi access to VLAN ${v.id} (${v.name}).`,
        });
      }
    }
    rules.push({
      action: 'permit',
      srcVlan: 200,
      dstVlan: 'any',
      note: 'Allow guest Wi-Fi access to the internet only.',
    });
  }

  req.departments.forEach((dept, idx) => {
    const deptVlanId = (idx + 1) * 10;
    if (deptVlanId === itVlanId) {
      return;
    }

    if (hasServers) {
      rules.push({
        action: 'permit',
        srcVlan: deptVlanId,
        dstVlan: 100,
        note: `Allow ${dept.name} (VLAN ${deptVlanId}) to access internal servers.`,
      });
    }

    for (const other of vlans) {
      if (other.id === deptVlanId || other.id === 100) {
        continue;
      }
      rules.push({
        action: 'deny',
        srcVlan: deptVlanId,
        dstVlan: other.id,
        note: `Isolate ${dept.name} (VLAN ${deptVlanId}) from VLAN ${other.id} (${other.name}).`,
      });
    }

    rules.push({
      action: 'permit',
      srcVlan: deptVlanId,
      dstVlan: 'any',
      note: `Allow ${dept.name} (VLAN ${deptVlanId}) outbound internet access.`,
    });
  });

  return rules;
}

function parseBasePrefix(baseBlock: string): number | null {
  const parts = baseBlock.trim().split('/');
  if (parts.length !== 2) {
    return null;
  }
  const prefix = Number(parts[1]);
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
    return null;
  }
  return prefix;
}

export function generateDesign(req: Requirements): NetworkDesign {
  const messages: ValidationMessage[] = [];

  if (!req || typeof req !== 'object') {
    throw new Error('Requirements object is required.');
  }

  const totalPcs = req.departments.reduce((sum, d) => sum + Math.max(0, d.pcs), 0);
  const totalPrinters = req.departments.reduce((sum, d) => sum + Math.max(0, d.printers), 0);
  const totalServers = Math.max(0, req.servers);
  const totalEndDevices = totalPcs + totalPrinters + totalServers;

  if (req.departments.length === 0) {
    messages.push({
      level: 'error',
      text: 'At least one department is required to generate a network design.',
    });
  }

  if (totalEndDevices === 0 && !req.guestWifi) {
    messages.push({
      level: 'error',
      text: 'Total end devices cannot be zero unless guest Wi-Fi is enabled.',
    });
  }

  for (const dept of req.departments) {
    if (!dept.name || dept.name.trim().length === 0) {
      messages.push({
        level: 'error',
        text: 'All departments must have a non-empty name.',
      });
      break;
    }
    if (dept.pcs < 0 || dept.printers < 0) {
      messages.push({
        level: 'error',
        text: `Department "${dept.name}" cannot have negative PC or printer counts.`,
      });
    }
  }

  if (req.servers < 0) {
    messages.push({
      level: 'error',
      text: 'Server count cannot be negative.',
    });
  }

  const basePrefix = parseBasePrefix(req.baseBlock);
  if (basePrefix === null) {
    messages.push({
      level: 'error',
      text: `Invalid base CIDR block "${req.baseBlock}". Expected format like 10.0.0.0/16.`,
    });
  }

  if (messages.some((m) => m.level === 'error')) {
    return {
      requirements: req,
      mode: 'roas',
      vlans: [],
      subnets: [],
      devices: [],
      links: [],
      acls: [],
      hardware: [],
      messages,
    };
  }

  let vlans: Vlan[] = [];
  let subnets: Subnet[];

  const hasFirewall = req.purpose === 'clinic' || req.purpose === 'school';
  const p2pCount = hasFirewall ? 2 : 1;
  const isL3CoreCandidate = totalEndDevices > 60 || req.redundancy;
  const loopbackCount = isL3CoreCandidate ? 2 : 1;

  try {
    vlans = sizeVlans(req);
    subnets = allocate(req.baseBlock, vlans, p2pCount, loopbackCount);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    messages.push({
      level: 'error',
      text: `Address allocation failed: ${reason}`,
    });
    return {
      requirements: req,
      mode: 'roas',
      vlans,
      subnets: [],
      devices: [],
      links: [],
      acls: [],
      hardware: [],
      messages,
    };
  }

  if (basePrefix !== null) {
    const totalBaseAddresses = Math.pow(2, 32 - basePrefix);
    const allocatedAddresses = subnets.reduce(
      (sum, s) => sum + Math.pow(2, 32 - s.prefix),
      0,
    );
    const utilization = allocatedAddresses / totalBaseAddresses;
    if (utilization > 0.85) {
      messages.push({
        level: 'warning',
        text: `High address space utilization: ${Math.round(utilization * 100)}% of ${req.baseBlock} is allocated, leaving limited room for future subnets.`,
      });
    }
  }

  const topology = buildTopology(req, vlans, subnets);
  const hardware: HardwareRecommendation[] = recommendHardware(
    req,
    topology.devices,
    topology.mode,
  );
  const acls = buildAcls(req, vlans);

  messages.push({
    level: 'info',
    text: 'Subnets include a 30% host growth allowance plus gateway reservation.',
  });

  messages.push({
    level: 'info',
    text: 'Access switches reserve ~20% spare ports (19 of 24 ports allocated per switch) for future expansion.',
  });

  if (req.redundancy) {
    messages.push({
      level: 'info',
      text: 'Redundancy requested: L3 core architecture selected; dual-uplink physical cabling is modeled as a single logical trunk/routed link for MVP.',
    });
  }

  if (hasFirewall) {
    messages.push({
      level: 'info',
      text: `Dedicated perimeter firewall (FW1) included per ${req.purpose} security profile.`,
    });
  }

  messages.push({
    level: 'info',
    text: 'Generated configurations are templates and should be verified in Packet Tracer, GNS3, or CML before deployment.',
  });

  return {
    requirements: req,
    mode: topology.mode,
    vlans,
    subnets,
    devices: topology.devices,
    links: topology.links,
    acls,
    hardware,
    messages,
  };
}
