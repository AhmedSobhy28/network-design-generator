import type { ReactElement } from 'react';

import { DeviceIcon } from '../icons/DeviceIcons';
import type { DeviceKind, HardwareRecommendation, NetworkDesign } from '../../types/network';

const ROLE_KIND: Record<HardwareRecommendation['role'], DeviceKind> = {
  router: 'router',
  firewall: 'firewall',
  'core-switch': 'l3switch',
  'access-switch': 'switch',
};

const ROLE_LABEL: Record<HardwareRecommendation['role'], string> = {
  router: 'Edge router',
  firewall: 'Firewall',
  'core-switch': 'Core switch',
  'access-switch': 'Access switches',
};

export function HardwareTab({ design }: { design: NetworkDesign }): ReactElement {
  return (
    <div className="hw-grid">
      {design.hardware.map((h) => (
        <article className="hw-card" key={h.role}>
          <DeviceIcon kind={ROLE_KIND[h.role]} size={52} />
          <div>
            <h3>{ROLE_LABEL[h.role]}</h3>
            <p className="hw-model">{h.model} <span className="badge">x{h.quantity}</span></p>
            <p className="why">{h.why}</p>
          </div>
        </article>
      ))}
      <p className="note wide">
        Recommendations come from simple sizing rules. Models marked unverified in the explanation were not checked
        against an official datasheet. Check Cisco's current ordering guide before you buy.
      </p>
    </div>
  );
}
