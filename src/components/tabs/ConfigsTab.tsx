import { useState } from 'react';
import type { ReactElement } from 'react';

import type { DeviceConfig } from '../../types/project';

export function ConfigsTab({ configs }: { configs: DeviceConfig[] }): ReactElement {
  const [selected, setSelected] = useState(configs[0]?.deviceId ?? '');
  const [showWhy, setShowWhy] = useState(true);
  const [copied, setCopied] = useState(false);
  const current = configs.find((c) => c.deviceId === selected) ?? configs[0];

  if (!current) return <p className="note">No configurations were generated.</p>;

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(current.lines.map((l) => l.cmd).join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="configs">
      <div className="config-bar">
        <div className="chips" role="tablist" aria-label="Devices">
          {configs.map((c) => (
            <button
              key={c.deviceId}
              role="tab"
              aria-selected={c.deviceId === current.deviceId}
              className={c.deviceId === current.deviceId ? 'chip active' : 'chip'}
              onClick={() => setSelected(c.deviceId)}
            >
              {c.hostname}
            </button>
          ))}
        </div>
        <label className="toggle small">
          <input type="checkbox" checked={showWhy} onChange={(e) => setShowWhy(e.target.checked)} />
          <span>Explain each line</span>
        </label>
        <button type="button" className="chip" onClick={copy}>{copied ? 'Copied' : 'Copy config'}</button>
      </div>
      <pre className="code" aria-label={`Configuration for ${current.hostname}`}>
        {current.lines.map((l, i) => (
          <div className="code-line" key={i}>
            <code>{l.cmd}</code>
            {showWhy && l.why ? <span className="why">! {l.why}</span> : null}
          </div>
        ))}
      </pre>
      <p className="note">
        Generated configs are templates. Passwords are CHANGE_ME placeholders. In Packet Tracer, open the device, choose the CLI tab, press Enter,
        type enable, then configure terminal and paste. End devices are set from the IP plan tab.
      </p>
    </div>
  );
}
