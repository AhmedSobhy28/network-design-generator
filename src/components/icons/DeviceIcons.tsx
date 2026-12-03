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
function P({ d, c }: { d: string; c: string }): ReactElement {
  return <path d={d} fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />;
}
function Dot({ x, y, c }: { x: number; y: number; c: string }): ReactElement {
  return <circle cx={x} cy={y} r="1.5" fill={c} stroke="none" />;
}
function Rect({ x, y, w, h, c }: { x: number; y: number; w: number; h: number; c: string }): ReactElement {
  return <rect x={x} y={y} width={w} height={h} rx="2" fill="none" stroke={c} strokeWidth="2" />;
}
function RouterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <circle cx="32" cy="32" r="20" fill="none" stroke={c} strokeWidth="2" />
      <Dot x={32} y={32} c={c} />
      <P d="M32 32 L44 20 M44 20 L38 20 M44 20 L44 26" c={c} />
      <P d="M32 32 L20 20 M20 20 L26 20 M20 20 L20 26" c={c} />
      <P d="M32 32 L44 44 M44 44 L38 44 M44 44 L44 38" c={c} />
      <P d="M32 32 L20 44 M20 44 L26 44 M20 44 L20 38" c={c} />
    </>
  );
}
function SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={10} y={26} w={44} h={12} c={c} />
      <P d="M18 26 L18 16 M18 16 L15 19 M18 16 L21 19" c={c} />
      <P d="M28 26 L28 16 M28 16 L25 19 M28 16 L31 19" c={c} />
      <P d="M38 38 L38 48 M38 48 L35 45 M38 48 L41 45" c={c} />
      <P d="M48 38 L48 48 M48 48 L45 45 M48 48 L51 45" c={c} />
      <Dot x={18} y={32} c={c} />
      <Dot x={28} y={32} c={c} />
      <Dot x={38} y={32} c={c} />
      <Dot x={48} y={32} c={c} />
    </>
  );
}
function L3SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <SwitchIcon c={c} />
      <P d="M40 10 L54 10 L54 24 M54 10 L48 10 M54 10 L54 16" c={c} />
      <P d="M40 10 L46 16" c={c} />
    </>
  );
}
function FirewallIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <P d="M32 8 C36 13 38 16 38 20 C38 23 36 25 34 25 C33 25 32 24 32 22 C32 24 31 25 30 25 C28 25 26 23 26 20 C26 16 28 13 32 8 Z" c={c} />
      <Rect x={12} y={28} w={40} h={24} c={c} />
      <P d="M12 36 L52 36 M12 44 L52 44" c={c} />
      <P d="M24 28 L24 36 M40 28 L40 36 M32 36 L32 44 M20 44 L20 52 M44 44 L44 52" c={c} />
    </>
  );
}
function ServerIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={20} y={8} w={24} h={48} c={c} />
      <P d="M20 20 L44 20 M20 32 L44 32 M20 44 L44 44" c={c} />
      <Dot x={25} y={14} c={c} />
      <Dot x={25} y={26} c={c} />
      <Dot x={25} y={38} c={c} />
      <Dot x={25} y={50} c={c} />
      <P d="M32 14 L40 14 M32 26 L40 26 M32 38 L40 38 M32 50 L40 50" c={c} />
    </>
  );
}
function PcIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={6} y={12} w={34} h={24} c={c} />
      <P d="M23 36 L23 44 M17 44 L29 44" c={c} />
      <Rect x={46} y={20} w={12} h={32} c={c} />
      <P d="M46 28 L58 28 M46 36 L58 36" c={c} />
      <Dot x={52} y={46} c={c} />
      <P d="M12 20 L28 20 M12 26 L22 26" c={c} />
    </>
  );
}
function PrinterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={20} y={8} w={24} h={14} c={c} />
      <P d="M26 12 L38 12 M26 16 L38 16" c={c} />
      <Rect x={12} y={22} w={40} h={20} c={c} />
      <Dot x={46} y={28} c={c} />
      <P d="M18 32 L34 32" c={c} />
      <Rect x={20} y={42} w={24} h={12} c={c} />
      <P d="M26 47 L38 47 M26 51 L34 51" c={c} />
    </>
  );
}
function LaptopIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={14} y={14} w={36} h={24} c={c} />
      <P d="M8 46 L56 46 L52 40 L12 40 Z" c={c} />
      <P d="M20 22 L40 22 M20 28 L32 28" c={c} />
    </>
  );
}
function ApIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <Rect x={14} y={38} w={36} h={12} c={c} />
      <Dot x={22} y={44} c={c} />
      <P d="M24 30 C28 24 36 24 40 30 M18 24 C26 14 38 14 46 24 M32 38 L32 34" c={c} />
    </>
  );
}
function CloudIcon({ c }: { c: string }): ReactNode {
  return <P d="M18 44 C8 44 8 30 18 30 C18 18 36 16 40 28 C52 26 56 44 44 44 Z" c={c} />;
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
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={KIND_LABELS[kind]} fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
