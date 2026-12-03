import { useState } from 'react';
import type { ReactElement } from 'react';

import type { Design } from '../../types/project';
import { candidateModels, generateReview, listModels, ModelUnavailableError } from '../../utils/gemini';

const KEY_STORE = 'ndg-gemini-api-key';

function summarize(design: Design): string {
  const lines: string[] = [];
  lines.push(`Project: ${design.project.name || 'Untitled'}`);
  lines.push('');
  lines.push('Devices:');
  for (const d of design.devices) {
    lines.push(`- ${d.name}: ${d.category}, Packet Tracer model "${d.ptName}"${d.auto ? ' (added automatically by the tool)' : ''}`);
  }
  lines.push('');
  lines.push('Cables:');
  const netName = new Map(design.networks.map((n) => [n.id, n.name]));
  for (const l of design.links) {
    lines.push(`- ${l.from.device} ${l.from.port} -> ${l.to.device} ${l.to.port}, ${l.cable} (${netName.get(l.networkId) ?? l.networkId})`);
  }
  lines.push('');
  lines.push('Addressing:');
  for (const s of design.subnets) {
    lines.push(`- ${s.name}: ${s.network}/${s.prefix}${s.gateway ? `, gateway ${s.gateway}` : ''}`);
  }
  return lines.join('\n');
}

const PROMPT = [
  'You are a Cisco Packet Tracer teaching assistant reviewing a student network design.',
  'Be brief and concrete, in short bullet points, one per line, starting with a check mark or a warning sign.',
  'Check: are the device models sensible for the job, are the cable types right for each pair of devices,',
  'is anything missing (redundancy, a switch where a hub of cables appears, a firewall on the internet edge),',
  'and is there anything a student should learn from this design? Do not invent devices that Packet Tracer does not have.',
  '',
].join('\n');

type State =
  | { phase: 'idle' }
  | { phase: 'busy' }
  | { phase: 'done'; text: string; model: string }
  | { phase: 'error'; message: string };

/**
 * Optional AI review. This is the only part of the app that calls out to the internet, and it
 * uses the student's OWN Gemini API key (free tier), typed here and saved only in this browser
 * (localStorage). Nothing is committed to the code and nothing is sent until the button is pressed.
 * The smart arrangement of the drawing itself is a built-in algorithm and works fully offline.
 */
export function AiReviewTab({ design }: { design: Design }): ReactElement {
  const [key, setKey] = useState<string>(() => window.localStorage.getItem(KEY_STORE) ?? '');
  const [state, setState] = useState<State>({ phase: 'idle' });

  const saveKey = (value: string): void => {
    setKey(value);
    if (value.trim()) window.localStorage.setItem(KEY_STORE, value.trim());
    else window.localStorage.removeItem(KEY_STORE);
  };

  const ask = async (): Promise<void> => {
    const k = key.trim();
    if (!k) {
      setState({ phase: 'error', message: 'Paste your Gemini API key first - it is free at aistudio.google.com.' });
      return;
    }
    setState({ phase: 'busy' });
    const prompt = `${PROMPT}\n${summarize(design)}`;
    // Google retires model names without warning, so read the list of models this key can
    // use and pick the newest flash; when the list fails, try the known names newest first.
    const listed = await listModels(k);
    for (const model of candidateModels(listed)) {
      try {
        const result = await generateReview(k, model, prompt);
        setState({ phase: 'done', text: result.text, model: result.model });
        return;
      } catch (err) {
        if (err instanceof ModelUnavailableError) continue; // retired model name: try the next one
        const message =
          err instanceof TypeError
            ? 'Could not reach Google. Check your internet connection and try again.'
            : err instanceof Error
              ? err.message
              : 'Gemini did not answer. Try again.';
        setState({ phase: 'error', message });
        return;
      }
    }
    setState({
      phase: 'error',
      message: 'None of the Gemini models this app knows answered - Google may have renamed them again. Check aistudio.google.com for the current model names and tell the developer.',
    });
  };

  return (
    <div className="ai-review">
      <p className="note">
        <b>What is smart here, honestly:</b> the drawing arranges itself with a built-in algorithm (a tidy tree:
        router in the middle, branches left and right, no crossing lines) and cable types and ports are picked by
        fixed Packet Tracer rules. That part is free, offline and always on.
      </p>
      <p className="note">
        <b>AI review</b> is optional and different: it sends the list of your devices, cables and networks to
        Google Gemini and shows what it suggests. It needs your <b>own</b> API key (free at aistudio.google.com).
        The key is saved only in this browser, never in the app code, and nothing is sent until you press the button.
      </p>
      <label className="field">
        <span className="label">Your Gemini API key</span>
        <input
          type="password"
          aria-label="Gemini API key"
          placeholder="paste it here - stays in your browser"
          value={key}
          onChange={(e) => saveKey(e.target.value)}
        />
      </label>
      <div className="chips">
        <button type="button" className="chip" onClick={() => void ask()} disabled={state.phase === 'busy'}>
          {state.phase === 'busy' ? 'Asking…' : 'Ask AI to review my design'}
        </button>
        {key ? (
          <button type="button" className="chip" onClick={() => saveKey('')}>
            Forget my key
          </button>
        ) : null}
      </div>
      {state.phase === 'error' ? <p className="error" role="alert">{state.message}</p> : null}
      {state.phase === 'done' ? (
        <div className="ai-answer panel-inset">
          <p className="hint">Answer from Google Gemini ({state.model}), about your design - an opinion to discuss with your teacher, not a verified fact:</p>
          <pre className="ai-text">{state.text}</pre>
        </div>
      ) : null}
    </div>
  );
}
