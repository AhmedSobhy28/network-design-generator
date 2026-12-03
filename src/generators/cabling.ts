import { shortPort } from '../engine/catalog';
import type { Cable, Design } from '../types/project';

export interface CablingRow {
  n: number;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  cable: Cable;
  network: string;
  note: string;
}

const CABLE_HELP: Record<Cable, string> = {
  'Copper straight-through': 'Unlike devices (host or router to switch).',
  'Copper cross-over': 'Like devices (switch to switch, router to router, router to firewall).',
  'Serial DCE': 'Serial link. Pick the DCE cable and start at the DCE device; the other end becomes DTE.',
  Console: 'Rollover cable from a PC RS 232 port to the Console port. Only needed to configure by terminal.',
};

export function cableHelp(cable: Cable): string {
  return CABLE_HELP[cable];
}

/** One row per physical cable, in the order Packet Tracer users connect them: infrastructure first, then hosts. */
export function buildCablingTable(design: Design): CablingRow[] {
  const rank = (k: string): number => (k === 'wan' ? 0 : k === 'uplink' ? 1 : 2);
  const sorted = [...design.links].sort((a, b) => rank(a.kind) - rank(b.kind));
  return sorted.map((l, i) => {
    const net = design.networks.find((n) => n.id === l.networkId)?.name ?? '';
    let note = '';
    if (l.cable === 'Serial DCE') {
      const dte = l.dce === l.from.device ? l.to.device : l.from.device;
      note = `Start the cable at ${l.dce} (DCE, set "clock rate 64000"); ${dte} is DTE.`;
    } else if (l.kind === 'uplink') {
      note = 'Uplink';
    }
    return {
      n: i + 1,
      from: l.dce && l.dce !== l.from.device ? l.to.device : l.from.device,
      fromPort: l.dce && l.dce !== l.from.device ? l.to.port : l.from.port,
      to: l.dce && l.dce !== l.from.device ? l.from.device : l.to.device,
      toPort: l.dce && l.dce !== l.from.device ? l.from.port : l.to.port,
      cable: l.cable,
      network: net,
      note,
    };
  });
}

/** Port label for diagrams: "Gi0/0". */
export function portLabel(port: string): string {
  return shortPort(port);
}
