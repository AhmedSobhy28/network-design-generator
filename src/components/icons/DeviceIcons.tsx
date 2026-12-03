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
  'ipphone',
  'ap',
  'camera',
  'sensor',
  'smartphone',
  'tablet',
  'other',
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
  ipphone: 'IP phone',
  ap: 'Access point',
  camera: 'IP camera',
  sensor: 'Smart sensor',
  smartphone: 'Smartphone',
  tablet: 'Tablet',
  other: 'End device',
  cloud: 'Internet',
};
const KIND_COLORS: Record<DeviceKind, string> = {
  router: '#2FA8BC',
  switch: '#2FA8BC',
  l3switch: '#2FA8BC',
  firewall: '#D96C4A',
  server: '#5E6B85',
  pc: '#5E6B85',
  laptop: '#5E6B85',
  printer: '#5E6B85',
  ipphone: '#5E6B85',
  ap: '#5E6B85',
  camera: '#5E6B85',
  sensor: '#5E6B85',
  smartphone: '#5E6B85',
  tablet: '#5E6B85',
  other: '#5E6B85',
  cloud: '#8FA3C0',
};
export interface DeviceIconProps {
  kind: DeviceKind;
  size?: number;
  color?: string;
}

/*
 * Icons drawn in the spirit of Packet Tracer (isometric teal gear, blue PC screens) but
 * original artwork: no Cisco assets are copied. Shapes use a light top face, a darker
 * side face and a white glyph, the same visual recipe PT uses, so the drawing reads
 * familiar to a PT student while staying our own.
 */

const EDGE = '#123B45';

/** PT router: a low cylinder ("puck") with four diagonal arrows on the top face. */
function RouterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M9 27 v11 a23 8.5 0 0 0 46 0 v-11 a23 8.5 0 0 0 -46 0 Z" fill="#1B7F93" stroke={EDGE} strokeWidth="1.4" />
      <ellipse cx="32" cy="27" rx="23" ry="8.5" fill={c} stroke={EDGE} strokeWidth="1.4" />
      {/* four arrows on the top face: two point in from the top corners, two out at the bottom corners */}
      <g stroke="#EAFBFD" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M20 21.5 L26 24.5 M26 24.5 L21.5 24.8 M26 24.5 L25.4 20.2" />
        <path d="M44 21.5 L38 24.5 M38 24.5 L42.5 24.8 M38 24.5 L38.6 20.2" />
        <path d="M26 29.5 L20 32.5 M20 32.5 L24.5 32.8 M20 32.5 L20.6 28.2" />
        <path d="M38 29.5 L44 32.5 M44 32.5 L39.5 32.8 M44 32.5 L43.4 28.2" />
      </g>
    </>
  );
}

/** PT switch: a flat isometric slab with two arrows on the top face. */
function SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      {/* left side face */}
      <path d="M8 26 L30 34 L30 42 L8 34 Z" fill="#1B7F93" stroke={EDGE} strokeWidth="1.3" strokeLinejoin="round" />
      {/* right side face */}
      <path d="M30 34 L56 27 L56 35 L30 42 Z" fill="#166A7B" stroke={EDGE} strokeWidth="1.3" strokeLinejoin="round" />
      {/* top face */}
      <path d="M8 26 L34 19 L56 27 L30 34 Z" fill={c} stroke={EDGE} strokeWidth="1.3" strokeLinejoin="round" />
      {/* arrows on the top face: one each way, as on the PT switch */}
      <g stroke="#EAFBFD" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M18 27.5 L36 23.5 M36 23.5 L31.5 22.3 M36 23.5 L33.5 25.8" />
        <path d="M46 29.5 L28 33 M28 33 L32.5 34.3 M28 33 L30.6 30.8" />
      </g>
      {/* port LEDs on the left side face */}
      <g fill="#BDEEF5">
        <circle cx="14" cy="31.6" r="1.1" />
        <circle cx="18.5" cy="33.2" r="1.1" />
        <circle cx="23" cy="34.8" r="1.1" />
      </g>
    </>
  );
}

/** L3 switch: the PT slab plus a small router puck badge above it. */
function L3SwitchIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <g transform="translate(-3 6) scale(0.92)">
        <SwitchIcon c={c} />
      </g>
      <g transform="translate(31 -3) scale(0.52)">
        <path d="M9 27 v11 a23 8.5 0 0 0 46 0 v-11 a23 8.5 0 0 0 -46 0 Z" fill="#1B7F93" stroke={EDGE} strokeWidth="2.4" />
        <ellipse cx="32" cy="27" rx="23" ry="8.5" fill={c} stroke={EDGE} strokeWidth="2.4" />
      </g>
    </>
  );
}

/** Firewall: the same isometric appliance slab in a warm hue, with a small shield on top. */
function FirewallIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M8 30 L30 38 L30 46 L8 38 Z" fill="#A34A2E" stroke="#5A2413" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M30 38 L56 31 L56 39 L30 46 Z" fill="#8A3C24" stroke="#5A2413" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 30 L34 23 L56 31 L30 38 Z" fill={c} stroke="#5A2413" strokeWidth="1.3" strokeLinejoin="round" />
      {/* shield */}
      <path d="M32 8 L40 11.5 V18 C40 23 36.5 26 32 27.5 C27.5 26 24 23 24 18 V11.5 Z" fill="#F0B9A5" stroke="#5A2413" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M28.5 17.5 L31 20 L36 14.5" fill="none" stroke="#8A3C24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

/** Server tower: isometric upright chassis with drive bays. */
function ServerIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M22 12 L40 8 L40 46 L22 50 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M40 8 L46 12 L46 50 L40 46 Z" fill="#424C61" stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M22 12 L28 16 L46 12 L40 8 Z" fill="#75829E" stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <g stroke="#2A3242" strokeWidth="1.3">
        <path d="M22 21 L40 17 M22 30 L40 26 M22 39 L40 35" />
      </g>
      <circle cx="26" cy="16" r="1.3" fill="#7CF5C8" />
      <circle cx="26" cy="25" r="1.3" fill="#7CF5C8" />
      <circle cx="26" cy="34" r="1.3" fill="#FFD166" />
      <path d="M25 44.5 L34 42.8" stroke="#2A3242" strokeWidth="1.6" strokeLinecap="round" />
    </>
  );
}

/** PC-PT: a monitor with a blue screen on a stand, keyboard slab in front. */
function PcIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <rect x="15" y="10" width="34" height="25" rx="2.5" fill={c} stroke="#2A3242" strokeWidth="1.5" />
      <rect x="18" y="13" width="28" height="18" rx="1" fill="#8FC3EE" />
      <path d="M21 17 L41 17 M21 21 L36 21" stroke="#5B93C9" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M30 35 h4 v4 h-4 Z" fill="#424C61" stroke="#2A3242" strokeWidth="1.2" />
      <rect x="24" y="39" width="16" height="3.4" rx="1.4" fill="#424C61" stroke="#2A3242" strokeWidth="1.2" />
      {/* keyboard */}
      <path d="M14 52 L50 52 L44 46 L20 46 Z" fill="#75829E" stroke="#2A3242" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M23 48.6 L41 48.6" stroke="#2A3242" strokeWidth="1.1" strokeLinecap="round" strokeDasharray="2.4 2.2" />
    </>
  );
}

/** Laptop-PT: open lid with blue screen, base slab. */
function LaptopIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M20 12 L46 12 L46 36 L20 36 Z" fill={c} stroke="#2A3242" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="23" y="15" width="20" height="17" rx="1" fill="#8FC3EE" />
      <path d="M12 48 L54 48 L46 36 L20 36 Z" fill="#75829E" stroke="#2A3242" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M26 41 L40 41" stroke="#2A3242" strokeWidth="1.1" strokeLinecap="round" strokeDasharray="2.4 2.2" />
    </>
  );
}

/** Printer-PT: body with paper in the top tray. */
function PrinterIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M24 8 L40 8 L40 20 L24 20 Z" fill="#C7D2E8" stroke="#2A3242" strokeWidth="1.3" />
      <path d="M27 12 L37 12 M27 15.5 L37 15.5" stroke="#8493B0" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M16 24 L48 24 L52 30 L52 42 L12 42 L12 30 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <rect x="20" y="42" width="24" height="9" rx="1.5" fill="#C7D2E8" stroke="#2A3242" strokeWidth="1.3" />
      <path d="M24 45.5 L40 45.5 M24 48 L35 48" stroke="#8493B0" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="46" cy="33" r="1.4" fill="#7CF5C8" />
    </>
  );
}

/** AP-PT: a small box with an antenna and signal arcs. */
function ApIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M20 38 L44 38 L48 42 L48 50 L16 50 L16 42 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M32 38 L32 24" stroke="#2A3242" strokeWidth="2" strokeLinecap="round" />
      <circle cx="32" cy="22" r="2" fill="#7CF5C8" stroke="#2A3242" strokeWidth="1.2" />
      <g stroke="#7DD3FC" strokeWidth="1.8" strokeLinecap="round" fill="none">
        <path d="M25 17 C28 13.5 36 13.5 39 17" />
        <path d="M21 12 C26 6.5 38 6.5 43 12" />
      </g>
      <circle cx="21" cy="45" r="1.3" fill="#7CF5C8" />
    </>
  );
}

/** Cisco 7960-style IP phone: wedge base with screen, keypad dots and a handset. */
function PhoneIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      {/* base wedge */}
      <path d="M12 46 L52 46 L46 31 L18 31 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      {/* display */}
      <rect x="30" y="34" width="12" height="7" rx="1" fill="#8FC3EE" stroke="#2A3242" strokeWidth="1" />
      {/* keypad dots */}
      <g fill="#B9C4DA">
        <circle cx="22" cy="42" r="1.1" />
        <circle cx="26.5" cy="42" r="1.1" />
        <circle cx="22" cy="38" r="1.1" />
        <circle cx="26.5" cy="38" r="1.1" />
      </g>
      {/* handset resting on the right side */}
      <path d="M39 31 L45 15 L51 18 L46 31 Z" fill="#424C61" stroke="#2A3242" strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="48" cy="15.5" r="3.4" fill="#424C61" stroke="#2A3242" strokeWidth="1.3" />
    </>
  );
}

/** Generic wired end device: a small desktop box under an identification ring (rename it in PT). */
function OtherIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M16 34 L48 34 L52 40 L52 48 L12 48 L12 40 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="32" cy="24" r="9" fill="#75829E" stroke="#2A3242" strokeWidth="1.4" />
      <circle cx="32" cy="24" r="5" fill="none" stroke="#B9C4DA" strokeWidth="1.4" />
      <circle cx="32" cy="24" r="1.6" fill="#B9C4DA" />
      <circle cx="18" cy="44" r="1.3" fill="#7CF5C8" />
    </>
  );
}

/** Wired IP camera: a dome on a bracket. */
function CameraIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <path d="M14 14 L50 14 L50 20 L14 20 Z" fill={c} stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M32 20 L32 28" stroke="#2A3242" strokeWidth="2.4" />
      <path d="M16 30 A16 14 0 0 1 48 30 L48 38 Q32 46 16 38 Z" fill="#75829E" stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="32" cy="36" r="6" fill="#1B2233" stroke="#B9C4DA" strokeWidth="1.4" />
      <circle cx="32" cy="36" r="2" fill="#7CF5C8" />
    </>
  );
}

/** Smart sensor: a small puck with signal arcs. */
function SensorIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <ellipse cx="32" cy="44" rx="16" ry="6" fill={c} stroke="#2A3242" strokeWidth="1.4" />
      <path d="M16 44 L16 38 Q32 30 48 38 L48 44 Q32 52 16 44 Z" fill="#75829E" stroke="#2A3242" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="32" cy="38" r="2.4" fill="#7CF5C8" />
      <path d="M24 26 Q32 18 40 26" stroke="#B9C4DA" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M19 21 Q32 9 45 21" stroke="#B9C4DA" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </>
  );
}

function SmartphoneIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <rect x="22" y="12" width="20" height="40" rx="4" fill="#2A3242" stroke={c} strokeWidth="1.6" />
      <rect x="25" y="17" width="14" height="26" rx="1.5" fill="#1B2A44" stroke="#75829E" strokeWidth="1" />
      <circle cx="32" cy="47.5" r="1.8" fill="#B9C4DA" />
      <path d="M46 22 Q50 26 46 30" stroke="#7CF5C8" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <path d="M50 18 Q56 26 50 34" stroke="#7CF5C8" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </>
  );
}

function TabletIcon({ c }: { c: string }): ReactNode {
  return (
    <>
      <rect x="12" y="14" width="40" height="34" rx="4" fill="#2A3242" stroke={c} strokeWidth="1.6" />
      <rect x="16" y="18" width="32" height="26" rx="1.5" fill="#1B2A44" stroke="#75829E" strokeWidth="1" />
      <circle cx="32" cy="46.2" r="1.2" fill="#B9C4DA" />
      <path d="M54 22 Q58 28 54 34" stroke="#7CF5C8" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </>
  );
}

/** Internet cloud. */
function CloudIcon({ c }: { c: string }): ReactNode {
  return (
    <path
      d="M20 46 C11 46 9.5 35 17.5 32.5 C18 22 32 18 38.5 26.5 C49 23.5 54 40 43.5 44.5 Z"
      fill={c}
      stroke="#3D4A63"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  );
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
    case 'ipphone':
      return <PhoneIcon c={c} />;
    case 'laptop':
      return <LaptopIcon c={c} />;
    case 'ap':
      return <ApIcon c={c} />;
    case 'camera':
      return <CameraIcon c={c} />;
    case 'sensor':
      return <SensorIcon c={c} />;
    case 'smartphone':
      return <SmartphoneIcon c={c} />;
    case 'tablet':
      return <TabletIcon c={c} />;
    case 'other':
      return <OtherIcon c={c} />;
    case 'cloud':
      return <CloudIcon c={c} />;
  }
}

export function DeviceIcon({ kind, size = 64, color }: DeviceIconProps): ReactElement {
  const accent = color ?? KIND_COLORS[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={KIND_LABELS[kind]} fill="none">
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
