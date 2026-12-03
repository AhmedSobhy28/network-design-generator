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
  /** What to do in Packet Tracer to make this connection */
  steps: string;
}

const CABLE_HELP: Record<Cable, string> = {
  'Copper straight-through': 'Unlike devices (host or router to switch).',
  'Copper cross-over': 'Like devices (switch to switch, router to router, router to firewall).',
  'Serial DCE': 'Serial link. Pick the DCE cable and start at the DCE device; the other end becomes DTE.',
  Console: 'Rollover cable from a PC RS 232 port to the Console port. Only needed to configure by terminal.',
};

const CABLE_NAME: Record<Cable, string> = {
  'Copper straight-through': 'the Copper Straight-Through cable',
  'Copper cross-over': 'the Copper Cross-Over cable',
  'Serial DCE': 'the Serial DCE cable',
  Console: 'the Console cable',
};

function cableName(c: Cable): string {
  return CABLE_NAME[c];
}

export function cableHelp(cable: Cable): string {
  return CABLE_HELP[cable];
}

/** One row per physical cable, in the order Packet Tracer users connect them: infrastructure first, then hosts. */
export function buildCablingTable(design: Design): CablingRow[] {
  const rank = (k: string): number => (k === 'wan' ? 0 : k === 'uplink' ? 1 : 2);
  const sorted = [...design.links].sort((a, b) => rank(a.kind) - rank(b.kind));
  return sorted.map((l, i) => {
    const swap = l.dce !== undefined && l.dce !== l.from.device;
    const from = swap ? l.to.device : l.from.device;
    const fromPort = swap ? l.to.port : l.from.port;
    const to = swap ? l.from.device : l.to.device;
    const toPort = swap ? l.from.port : l.to.port;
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
      from,
      fromPort,
      to,
      toPort,
      cable: l.cable,
      network: net,
      note,
      steps: `Choose ${cableName(l.cable)}, click ${from}, pick ${fromPort}, then click ${to} and pick ${toPort}.`,
    };
  });
}

/** Port label for diagrams: "Gi0/0". */
export function portLabel(port: string): string {
  return shortPort(port);
}
