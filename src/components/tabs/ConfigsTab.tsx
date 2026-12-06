import { useState } from 'react';
import type { ReactElement } from 'react';

import type { ConfigMode, DeviceConfig } from '../../types/project';
import { explainAr } from '../../utils/arabicExplain';

export function ConfigsTab({ configs, mode, onModeChange }: { configs: DeviceConfig[]; mode: ConfigMode; onModeChange: (mode: ConfigMode) => void }): ReactElement {
  const [selected, setSelected] = useState(configs[0]?.deviceId ?? '');
  const [showWhy, setShowWhy] = useState(true);
  const [copied, setCopied] = useState(false);
  const [ar, setAr] = useState(false);
  const [copiedAr, setCopiedAr] = useState(false);
  const [copyNote, setCopyNote] = useState('');
  const current = configs.find((c) => c.deviceId === selected) ?? configs[0];

  if (!current) return <p className="note">No configurations were generated.</p>;

  const copy = async (): Promise<void> => {
    setCopyNote('');
    try {
      await navigator.clipboard.writeText(current.lines.map((l) => l.cmd).join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopyNote('The browser blocked copying. Select the lines and copy them by hand.');
    }
  };

  const copyAr = async (): Promise<void> => {
    setCopyNote('');
    try {
      await navigator.clipboard.writeText(current.lines.map((l) => (l.cmd.trim() ? `${l.cmd}   ! ${explainAr(l.cmd).text}` : l.cmd)).join('\n'));
      setCopiedAr(true);
      window.setTimeout(() => setCopiedAr(false), 1500);
    } catch {
      setCopyNote('The browser blocked copying. Select the lines and copy them by hand.');
    }
  };

  const hasPlaceholder = current.lines.some((l) => l.cmd.includes('CHANGE_ME'));

  return (
    <div className="configs">
      <div className="config-mode">
        <div className="chips" role="group" aria-label="How much to include">
          <button type="button" aria-pressed={mode === 'basic'} className={mode === 'basic' ? 'chip active' : 'chip'} onClick={() => onModeChange('basic')}>Basic</button>
          <button type="button" aria-pressed={mode === 'full'} className={mode === 'full' ? 'chip active' : 'chip'} onClick={() => onModeChange('full')}>Full</button>
        </div>
        <span className="note">
          {mode === 'basic'
            ? 'Basic is on: only what the network needs to work, the way it is taught first.'
            : 'Full is on: passwords, SSH and console timeouts on top of the basic setup.'}
        </span>
      </div>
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
        <label className="toggle small">
          <input type="checkbox" checked={ar} onChange={(e) => setAr(e.target.checked)} />
          <span>شرح بالعربي</span>
        </label>
        {ar ? <button type="button" className="chip" onClick={copyAr}>{copiedAr ? 'Copied' : 'Copy with Arabic'}</button> : null}
        <button type="button" className="chip" onClick={copy}>{copied ? 'Copied' : 'Copy config'}</button>
        {copyNote ? <span className="note" role="alert">{copyNote}</span> : null}
      </div>
      {hasPlaceholder ? (
        <p className="warn-banner" role="alert"><b>Change every CHANGE_ME password before you use these configs.</b> They are placeholders, not safe passwords.</p>
      ) : null}
      <pre className="code" aria-label={`Configuration for ${current.hostname}`}>
        {current.lines.map((l, i) => (
          <div className="code-line" key={i}>
            <code tabIndex={0}>{l.cmd}</code>
            {showWhy && l.why ? <span className="why">! {l.why}</span> : null}
            {ar && l.cmd.trim() ? <span className={explainAr(l.cmd).known ? 'why ar' : 'why ar unknown'} dir="rtl">{explainAr(l.cmd).text}</span> : null}
          </div>
        ))}
      </pre>
      {ar ? <p className="note" dir="rtl">الشرح العربي مبني على جدول أوامر ثابت (من غير AI). الأوامر اللي مش موجودة في الجدول مكتوب عليها "لسه مفيش شرح".</p> : null}
      <p className="note">
        Generated configs are templates. {mode === 'full' ? 'Passwords are CHANGE_ME placeholders. ' : 'Basic has no passwords: switch to Full when you want them. '}In Packet Tracer, open the device, choose the CLI tab, press Enter,
        type enable, then configure terminal and paste. End devices are set from the IP plan tab.
      </p>
    </div>
  );
}
