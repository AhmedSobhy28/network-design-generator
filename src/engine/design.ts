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
  const hasPrinters = vlans.some((v) => v.id === 110);
  const hasGuest = vlans.some((v) => v.id === 200);
  const hasMgmt = vlans.some((v) => v.id === 99);

  const deptEntries = req.departments.map((dept, idx) => ({
    name: dept.name.trim(),
    vlanId: (idx + 1) * 10,
    isIt: dept.name.trim().toUpperCase() === 'IT',
  }));

  const itDept = deptEntries.find((d) => d.isIt);
  const nonItDepts = deptEntries.filter((d) => !d.isIt);

  // 1. IT department (if present) can reach everything
  if (itDept) {
    rules.push({
      action: 'permit',
      srcVlan: itDept.vlanId,
      dstVlan: 'any',
      note: 'IT department has unrestricted access to all internal VLANs and the internet.',
    });
  }

  // 2. MGMT (VLAN 99) reachable only from IT (which already matched above)
  if (hasMgmt) {
    rules.push({
      action: 'deny',
      srcVlan: 'any',
      dstVlan: 99,
      note: 'Restrict management VLAN 99 access exclusively to IT administrators.',
    });
  }

  // 3. GUEST (VLAN 200): deny to every other internal VLAN first, then permit internet
  if (hasGuest) {
    for (const v of vlans) {
      if (v.id === 200 || v.id === 99) {
        continue;
      }
      rules.push({
        action: 'deny',
        srcVlan: 200,
        dstVlan: v.id,
        note: `Block guest Wi-Fi clients from accessing internal VLAN ${v.id} (${v.name}).`,
      });
    }
    rules.push({
      action: 'permit',
      srcVlan: 200,
      dstVlan: 'any',
      note: 'Allow guest Wi-Fi clients outbound access to the internet only.',
    });
  }

  // 4. Each non-IT department: permit SERVERS (100), permit PRINTERS (110) if present,
  //    deny other departments (and guest if present), then permit internet
  for (const dept of nonItDepts) {
    if (hasServers) {
      rules.push({
        action: 'permit',
        srcVlan: dept.vlanId,
        dstVlan: 100,
        note: `Allow ${dept.name} (VLAN ${dept.vlanId}) to reach shared internal servers.`,
      });
    }

    if (hasPrinters) {
      rules.push({
        action: 'permit',
        srcVlan: dept.vlanId,
        dstVlan: 110,
        note: `Allow ${dept.name} (VLAN ${dept.vlanId}) to send print jobs to shared printers.`,
      });
    }

    for (const otherDept of deptEntries) {
      if (otherDept.vlanId === dept.vlanId) {
        continue;
      }
      rules.push({
        action: 'deny',
        srcVlan: dept.vlanId,
        dstVlan: otherDept.vlanId,
        note: `Isolate ${dept.name} (VLAN ${dept.vlanId}) from ${otherDept.name} (VLAN ${otherDept.vlanId}).`,
      });
    }

    if (hasGuest) {
      rules.push({
        action: 'deny',
        srcVlan: dept.vlanId,
        dstVlan: 200,
        note: `Prevent ${dept.name} (VLAN ${dept.vlanId}) from initiating connections into guest Wi-Fi.`,
      });
    }

    rules.push({
      action: 'permit',
      srcVlan: dept.vlanId,
      dstVlan: 'any',
      note: `Allow ${dept.name} (VLAN ${dept.vlanId}) outbound internet access.`,
    });
  }

  // 5. PRINTERS (VLAN 110): permit to SERVERS (100) for print servers/scan-to-folder, deny everything else internal
  if (hasPrinters) {
    if (hasServers) {
      rules.push({
        action: 'permit',
        srcVlan: 110,
        dstVlan: 100,
        note: 'Allow printers to communicate with internal print/file servers.',
      });
    }
    rules.push({
      action: 'deny',
      srcVlan: 110,
      dstVlan: 'any',
      note: 'Prevent printers from initiating unsolicited connections to user VLANs or the internet.',
    });
  }

  // 6. SERVERS (VLAN 100): explicit permits to each department and printers (reply/management traffic),
  //    deny GUEST (and MGMT already denied at top)
  if (hasServers) {
    for (const dept of deptEntries) {
      rules.push({
        action: 'permit',
        srcVlan: 100,
        dstVlan: dept.vlanId,
        note: `Allow servers to send reply and management traffic to ${dept.name} (VLAN ${dept.vlanId}).`,
      });
    }

    if (hasPrinters) {
      rules.push({
        action: 'permit',
        srcVlan: 100,
        dstVlan: 110,
        note: 'Allow servers to manage and spool jobs to shared printers (VLAN 110).',
      });
    }

    if (hasGuest) {
      rules.push({
        action: 'deny',
        srcVlan: 100,
        dstVlan: 200,
        note: 'Deny server-initiated connections to the untrusted guest Wi-Fi VLAN.',
      });
    }
  }

  return rules;
}

function parseBasePrefix(baseBlock: string): number | null {
  if (typeof baseBlock !== 'string') {
    return null;
  }
  const parts = baseBlock.trim().split('/');
  if (parts.length !== 2) {
    return null;
  }
  const ipParts = parts[0].split('.');
  if (ipParts.length !== 4) {
    return null;
  }
  for (const octet of ipParts) {
    if (!/^\d+$/.test(octet)) {
      return null;
    }
    const val = Number(octet);
    if (val < 0 || val > 255) {
      return null;
    }
  }
  if (!/^\d+$/.test(parts[1])) {
    return null;
  }
  const prefix = Number(parts[1]);
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
    return null;
  }
  return prefix;
}

function emptyDesign(req: Requirements, messages: ValidationMessage[]): NetworkDesign {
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

export function generateDesign(req: Requirements): NetworkDesign {
  const messages: ValidationMessage[] = [];

  if (!req || typeof req !== 'object') {
    messages.push({
      level: 'error',
      text: 'Invalid requirements input: expected a valid Requirements configuration.',
    });
    return emptyDesign(
      {
        purpose: 'office',
        departments: [],
        servers: 0,
        guestWifi: false,
        redundancy: false,
        baseBlock: '10.0.0.0/16',
      },
      messages,
    );
  }

  const departments = Array.isArray(req.departments) ? req.departments : [];
  const totalPcs = departments.reduce(
    (sum, d) => sum + (Number.isFinite(d.pcs) ? Math.max(0, d.pcs) : 0),
    0,
  );
  const totalPrinters = departments.reduce(
    (sum, d) => sum + (Number.isFinite(d.printers) ? Math.max(0, d.printers) : 0),
    0,
  );
  const totalServers = Number.isFinite(req.servers) ? Math.max(0, req.servers) : 0;
  const totalEndDevices = totalPcs + totalPrinters + totalServers;

  if (departments.length === 0) {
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

  for (const dept of departments) {
    if (!dept || typeof dept.name !== 'string' || dept.name.trim().length === 0) {
      messages.push({
        level: 'error',
        text: 'All departments must have a non-empty name.',
      });
      break;
    }
    if (!Number.isFinite(dept.pcs) || dept.pcs < 0 || !Number.isFinite(dept.printers) || dept.printers < 0) {
      messages.push({
        level: 'error',
        text: `Department "${dept.name}" cannot have negative or invalid PC or printer counts.`,
      });
    }
  }

  if (!Number.isFinite(req.servers) || req.servers < 0) {
    messages.push({
      level: 'error',
      text: 'Server count cannot be negative.',
    });
  }

  const basePrefix = parseBasePrefix(req.baseBlock);
  if (basePrefix === null) {
    messages.push({
      level: 'error',
      text: `Invalid base CIDR block "${String(req.baseBlock)}". Expected format like 10.0.0.0/16.`,
    });
  }

  if (messages.some((m) => m.level === 'error')) {
    return emptyDesign(req, messages);
  }

  const hasFirewall = req.purpose === 'clinic' || req.purpose === 'school';
  const isL3Core = hasFirewall || totalEndDevices > 60 || req.redundancy;
  const p2pCount = !isL3Core ? 0 : hasFirewall ? 2 : 1;
  const loopbackCount = isL3Core ? 2 : 1;

  let vlans: Vlan[];
  let subnets: Subnet[];

  try {
    vlans = sizeVlans(req);
    subnets = allocate(req.baseBlock, vlans, p2pCount, loopbackCount);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    messages.push({
      level: 'error',
      text: `Address allocation failed: ${reason}`,
    });
    return emptyDesign(req, messages);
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
    text:
      topology.mode === 'roas'
        ? 'Router-on-a-Stick (roas) mode selected: <= 60 end devices, no inline firewall, and single-uplink topology.'
        : 'Layer-3 Core (l3core) mode selected: inter-VLAN routing handled by CORE SVIs with routed /30 uplink(s).',
  });

  messages.push({
    level: 'info',
    text: 'Subnets include a 30% host growth allowance plus gateway reservation.',
  });

  messages.push({
    level: 'info',
    text: 'Access switches cap host density at 22 ports (Fa0/1..Fa0/22) per 24-port switch, leaving Fa0/23-24 as spare capacity.',
  });

  if (hasFirewall) {
    messages.push({
      level: 'info',
      text: `Inline perimeter firewall (FW1, ASA 5506-X) placed between R1 and CORE per ${req.purpose} security policy, forcing l3core mode.`,
    });
  }

  if (req.redundancy) {
    messages.push({
      level: 'info',
      text: 'Redundancy requested: l3core architecture enforced; physical dual-uplink cabling is modeled as a single logical link for MVP.',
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
