import { useState } from 'react';
import type { ReactElement } from 'react';

import type { DeviceConfig } from '../../types/project';
import { explainAr } from '../../utils/arabicExplain';

export function ConfigsTab({ configs }: { configs: DeviceConfig[] }): ReactElement {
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
        <label className="toggle small">
          <input type="checkbox" checked={ar} onChange={(e) => setAr(e.target.checked)} />
          <span>شرح بالعربي</span>
        </label>
        {ar ? <button type="button" className="chip" onClick={copyAr}>{copiedAr ? 'Copied' : 'Copy with Arabic'}</button> : null}
        <button type="button" className="chip" onClick={copy}>{copied ? 'Copied' : 'Copy config'}</button>
        {copyNote ? <span className="note" role="alert">{copyNote}</span> : null}
      </div>
      <p className="warn-banner" role="alert"><b>Change every CHANGE_ME password before you use these configs.</b> They are placeholders, not safe passwords.</p>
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
        Generated configs are templates. Passwords are CHANGE_ME placeholders. In Packet Tracer, open the device, choose the CLI tab, press Enter,
        type enable, then configure terminal and paste. End devices are set from the IP plan tab.
      </p>
    </div>
  );
}
