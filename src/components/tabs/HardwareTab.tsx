import type { ReactElement } from 'react';

import { CATALOG } from '../../engine/catalog';
import type { Design } from '../../types/project';
import { DeviceIcon } from '../icons/DeviceIcons';
import type { DeviceKind } from '../icons/DeviceIcons';

function kindOf(role: string): DeviceKind {
  const r = role.toLowerCase();
  if (r.includes('layer 3')) return 'l3switch';
  if (r.includes('access switch')) return 'switch';
  if (r.includes('firewall')) return 'firewall';
  if (r.includes('internet')) return 'cloud';
  if (r.includes('router')) return 'router';
  if (r.includes('laptop')) return 'laptop';
  if (r.includes('server')) return 'server';
  if (r.includes('printer')) return 'printer';
  if (r.includes('access point')) return 'ap';
  return 'pc';
}

export function HardwareTab({ design }: { design: Design }): ReactElement {
  const unverified = CATALOG.filter((m) => m.evidence === 'recalled' && design.devices.some((d) => d.model === m.id));
  return (
    <div className="hw-grid">
      {design.hardware.map((h, i) => (
        <article className="hw-card" key={`${h.role}-${i}`}>
          <DeviceIcon kind={kindOf(h.role)} size={52} />
          <div>
            <h3>{h.role} <span className="dim">{h.devices.join(', ')}</span></h3>
            <p className="hw-model">
              {h.yourModel} <span className="badge">x{h.quantity}</span>
              {h.status === 'change' ? <span className="tag p2p">suggest: {h.recommended}</span> : <span className="tag ok">fits</span>}
            </p>
            <p className="why">{h.why}</p>
          </div>
        </article>
      ))}
      <p className="note wide">
        Model names come from the Packet Tracer device catalog. Port names for {unverified.length > 0 ? unverified.map((m) => m.label).join(', ') : 'every model used here'}{' '}
        {unverified.length > 0 ? 'are recalled, not confirmed: check the Physical tab of the device in Packet Tracer.' : 'match the catalog.'}
      </p>
    </div>
  );
}
