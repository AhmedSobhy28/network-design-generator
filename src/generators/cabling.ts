import type { Device, NetworkDesign } from '../types/network';
import { isRoutedLink, linkVlans, portCount } from './ios';

export type CableType = 'Copper straight-through' | 'Copper cross-over';

export interface CablingRow {
  from: string;
  /** Port label exactly as in the link, e.g. 'Gi0/1' or the range 'Fa0/1-14' */
  fromPort: string;
  to: string;
  toPort: string;
  cable: CableType;
  /** Number of physical cables the row stands for (a range such as 'Fa0/1-14' is 14) */
  cables: number;
  /** Comma-separated VLAN ids: the access VLAN, the trunk allowed list, or "routed" */
  vlans: string;
}

/**
 * Classic Packet Tracer pinout classes: switches (MDI-X) versus everything
 * else (routers, firewalls, PCs, servers, printers are MDI).
 * Same class => cross-over, different class => straight-through.
 */
function pinoutClass(d: Device | undefined): 'switch' | 'host' | 'unknown' {
  if (!d) return 'unknown';
  return d.kind === 'switch' || d.kind === 'l3switch' ? 'switch' : 'host';
}

function cableFor(a: Device | undefined, b: Device | undefined): CableType {
  const x = pinoutClass(a);
  const y = pinoutClass(b);
  if (x === 'unknown' || y === 'unknown') return 'Copper straight-through';

  return x === y ? 'Copper cross-over' : 'Copper straight-through';
}

export function buildCablingTable(design: NetworkDesign): CablingRow[] {
  const byId = new Map<string, Device>(design.devices.map((d): [string, Device] => [d.id, d]));
  return design.links.map((link): CablingRow => {
    const a = byId.get(link.from.device);
    const b = byId.get(link.to.device);
    const routed = a && b ? isRoutedLink(design, link, a, b) : link.kind === 'routed';
    return {
      from: a?.name ?? link.from.device,
      fromPort: link.from.port,
      to: b?.name ?? link.to.device,
      toPort: link.to.port,
      cable: cableFor(a, b),
      cables: Math.max(portCount(link.from.port), portCount(link.to.port)),
      vlans: routed ? 'routed' : linkVlans(design, link).join(','),
    };
  });
}
