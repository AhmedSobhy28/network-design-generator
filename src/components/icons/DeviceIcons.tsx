import type { ReactElement, ReactNode } from 'react';
import type { Category } from '../../types/project';

export type DeviceKind = Category | 'cloud';
export const DEVICE_KINDS: readonly DeviceKind[] = [
  'router',
  'switch',
  'l3switch',
  'firewall',
  'server',
  'pc',
  'laptop',
  'printer',
  'ap',
  'cloud',
] as const;
const KIND_LABELS: Record<DeviceKind, string> = {
  router: 'Router',
  switch: 'Switch',
  l3switch: 'Layer 3 Switch',
  firewall: 'Firewall',
  server: 'Server',
  pc: 'PC',
  laptop: 'Laptop',
  printer: 'Printer',
  ap: 'Access point',
  cloud: 'Internet',
};
const KIND_COLORS: Record<DeviceKind, string> = {
  router: '#38BDF8',
  switch: '#2DD4BF',
  l3switch: '#2DD4BF',
  firewall: '#FF6B8B',
  server: '#A78BFA',
  pc: '#FB923C',
  laptop: '#FBBF24',
  printer: '#8493B0',
  ap: '#34D399',
  cloud: '#94A3B8',
};
export interface DeviceIconProps {
  kind: DeviceKind;
  size?: number;
  color?: string;
}

const SW = 2.4;
function P({ d, c, w = SW }: { d: string; c: string; w?: number }): ReactElement {
  return <path d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />;
}
function Dot({ x, y, c }: { x: number; y: number; c: string }): ReactElement {
  return <circle cx={x} cy={y} r="1.8" fill={c} stroke="none" />;
}
function Rect({ x, y, w, h, c, r = 2.5 }: { x: number; y: number; w: number; h: number; c: string; r?: number }): ReactElement {
  return <rect x={x} y={y} width={w} height={h} rx={r} fill="none" stroke={c} strokeWidth={SW} />;
}

/** Packet Tracer router: circle with two arrows in from the top corners, two arrows out at the bottom corners. */
function RouterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <circle cx="32" cy="32" r="21" fill="none" stroke={c} strokeWidth={SW} />
      {/* arrows coming in from top */}
      <P d="M18 18 L27 27 M27 27 L19 27 M27 27 L27 19" c={c} />
      <P d="M46 18 L37 27 M37 27 L45 27 M37 27 L37 19" c={c} />
      {/* arrows going out at bottom */}
      <P d="M27 37 L18 46 M18 46 L26 46 M18 46 L18 38" c={c} />
      <P d="M37 37 L46 46 M46 46 L38 46 M46 46 L46 38" c={c} />
    </>
  );
}

/** Packet Tracer switch: flat box, two arrows left-to-right on top, two arrows right-to-left underneath. */
function SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={8} y={25} w={48} h={14} c={c} />
      {/* forward arrows above */}
      <P d="M16 21 L30 21 M30 21 L26 17 M30 21 L26 25" c={c} />
      <P d="M32 21 L46 21 M46 21 L42 17 M46 21 L42 25" c={c} />
      {/* reverse arrows below */}
      <P d="M46 43 L32 43 M32 43 L36 39 M32 43 L36 47" c={c} />
      <P d="M30 43 L16 43 M16 43 L20 39 M16 43 L20 47" c={c} />
      <Dot x={14} y={32} c={c} />
      <Dot x={22} y={32} c={c} />
      <Dot x={30} y={32} c={c} />
      <Dot x={38} y={32} c={c} />
      <Dot x={46} y={32} c={c} />
    </>
  );
}

/** L3 switch: the switch plus a small router badge top-right. */
function L3SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <SwitchIcon c={c} />
      <circle cx="50" cy="14" r="10" fill="#0F172A" stroke={c} strokeWidth={SW} />
      <P d="M45 12 L48 15 M48 15 L45 15 M48 15 L48 12" c={c} w={1.8} />
      <P d="M52 16 L55 13 M55 13 L52 13 M55 13 L55 16" c={c} w={1.8} />
    </>
  );
}

/** Firewall: brick wall with a flame over it. */
function FirewallIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <P d="M32 6 C36 11 39 14 39 18 C39 21 37 24 34 24 C33 24 32 23 32 21 C32 23 31 24 30 24 C27 24 25 21 25 18 C25 14 28 11 32 6 Z" c={c} />
      <Rect x={10} y={27} w={44} h={27} c={c} r={3} />
      <P d="M10 36 L54 36 M10 45 L54 45" c={c} />
      <P d="M21 27 L21 36 M37 27 L37 36 M29 36 L29 45 M45 36 L45 45 M21 45 L21 54 M37 45 L37 54" c={c} />
    </>
  );
}

/** Server tower with drive bays. */
function ServerIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={20} y={6} w={24} h={52} c={c} r={3} />
      <P d="M20 18 L44 18 M20 30 L44 30 M20 42 L44 42" c={c} />
      <Dot x={25} y={12} c={c} />
      <Dot x={25} y={24} c={c} />
      <Dot x={25} y={36} c={c} />
      <P d="M30 12 L39 12 M30 24 L39 24 M30 36 L39 36 M26 50 L38 50" c={c} />
    </>
  );
}

/** Desktop PC: monitor with stand plus a small tower. */
function PcIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={5} y={12} w={35} h={25} c={c} r={2.5} />
      <P d="M22.5 37 L22.5 44 M16 44 L29 44" c={c} />
      <P d="M11 20 L32 20 M11 26 L26 26" c={c} w={1.8} />
      <Rect x={46} y={18} w={13} h={34} c={c} r={2.5} />
      <Dot x={52.5} y={24} c={c} />
      <P d="M49 31 L56 31 M49 37 L56 37 M49 43 L56 43" c={c} w={1.8} />
    </>
  );
}

/** Printer with paper in and out. */
function PrinterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={21} y={6} w={22} h={13} c={c} r={2} />
      <P d="M26 10.5 L38 10.5 M26 14.5 L38 14.5" c={c} w={1.8} />
      <Rect x={11} y={21} w={42} h={20} c={c} r={3} />
      <Dot x={46} y={27} c={c} />
      <Rect x={19} y={41} w={26} h={14} c={c} r={2} />
      <P d="M24 46 L40 46 M24 50.5 L34 50.5" c={c} w={1.8} />
    </>
  );
}

/** Open laptop. */
function LaptopIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={14} y={12} w={36} h={26} c={c} r={2.5} />
      <P d="M6 50 L58 50 L51 42 L13 42 Z" c={c} />
      <P d="M20 20 L40 20 M20 26 L33 26" c={c} w={1.8} />
    </>
  );
}

/** Access point: box with antenna waves. */
function ApIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={13} y={39} w={38} h={13} c={c} r={3} />
      <Dot x={20} y={45.5} c={c} />
      <P d="M32 39 L32 34" c={c} />
      <P d="M25 30 C28 26 36 26 39 30" c={c} />
      <P d="M19 24 C25 16 39 16 45 24" c={c} />
      <P d="M28 45.5 L46 45.5" c={c} w={1.8} />
    </>
  );
}

/** Internet cloud. */
function CloudIcon({ c }: { c: string }): ReactNode {
  return <P d="M19 47 C8 47 7 33 17 31 C17 19 34 15 40 27 C53 24 58 44 45 47 Z" c={c} />;
}

function renderKind(kind: DeviceKind, c: string): ReactNode {
  switch (kind) {
    case 'router':
      return <RouterIcon c={c} />;
    case 'switch':
      return <SwitchIcon c={c} />;
    case 'l3switch':
      return <L3SwitchIcon c={c} />;
    case 'firewall':
      return <FirewallIcon c={c} />;
    case 'server':
      return <ServerIcon c={c} />;
    case 'pc':
      return <PcIcon c={c} />;
    case 'printer':
      return <PrinterIcon c={c} />;
    case 'laptop':
      return <LaptopIcon c={c} />;
    case 'ap':
      return <ApIcon c={c} />;
    case 'cloud':
      return <CloudIcon c={c} />;
  }
}

export function DeviceIcon({ kind, size = 56, color }: DeviceIconProps): ReactElement {
  const accent = color ?? KIND_COLORS[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={KIND_LABELS[kind]} fill="none" stroke={accent} strokeWidth={SW} strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="1" width="62" height="62" rx="12" fill="#0F172A" stroke="none" />
      {renderKind(kind, accent)}
    </svg>
  );
}
export function DeviceLegend(): ReactElement {
  return (
    <ul>
      {DEVICE_KINDS.map((kind) => (
        <li key={kind}>
          <DeviceIcon kind={kind} size={32} />
          <span>{KIND_LABELS[kind]}</span>
        </li>
      ))}
    </ul>
  );
}
