/**
 * Gemini model selection for the optional AI review.
 *
 * Google retires and renames models (gemini-2.0-flash went 404 in Dec 2026), so the app
 * never trusts one hardcoded name: it lists the models the user's key can see and picks
 * the newest "flash" that supports generateContent, then falls back to a short known list.
 * This module is pure logic plus thin fetch wrappers, so the picker is unit-tested offline.
 */

export interface ListedModel {
  /** Resource name, e.g. "models/gemini-3.8-flash" */
  name?: string;
  supportedGenerationMethods?: string[];
}

/** Known-good fallbacks, newest first, used when the models list cannot be read. */
export const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.1-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];

/** Thrown when a model name is gone (HTTP 404 or a "no longer available" 400). */
export class ModelUnavailableError extends Error {}

/** Strips the "models/" resource prefix: "models/gemini-3.8-flash" -> "gemini-3.8-flash". */
export function modelId(name: string): string {
  return name.replace(/^models\//, '');
}

interface ParsedName {
  major: number;
  minor: number;
  /** Text after "-flash", e.g. "" for the base model, "-lite" for the light variant. */
  suffix: string;
}

function parseFlashName(id: string): ParsedName | null {
  const m = /^gemini-(\d+)(?:\.(\d+))?-flash(.*)$/.exec(id);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2] ?? '0'), suffix: m[3] ?? '' };
}

/**
 * Pick the newest flash model that supports generateContent.
 * "Newest" = highest version number; at the same version the plain "flash" wins over
 * "-lite" and other variants. Returns the bare model id, or null when nothing fits.
 */
export function pickFlashModel(models: ListedModel[]): string | null {
  const candidates: { id: string; parsed: ParsedName }[] = [];
  for (const m of models) {
    if (!m.name) continue;
    if (!(m.supportedGenerationMethods ?? []).includes('generateContent')) continue;
    const id = modelId(m.name);
    const parsed = parseFlashName(id);
    if (parsed) candidates.push({ id, parsed });
  }
  candidates.sort((a, b) => {
    if (a.parsed.major !== b.parsed.major) return b.parsed.major - a.parsed.major;
    if (a.parsed.minor !== b.parsed.minor) return b.parsed.minor - a.parsed.minor;
    if (a.parsed.suffix !== b.parsed.suffix) return a.parsed.suffix === '' ? -1 : b.parsed.suffix === '' ? 1 : a.parsed.suffix.localeCompare(b.parsed.suffix);
    return a.id.localeCompare(b.id);
  });
  return candidates[0]?.id ?? null;
}

/**
 * The order in which to try models: the listed pick first, then the known fallbacks
 * (without duplicates) in case the list lied or could not be read at all.
 */
export function candidateModels(listed: ListedModel[] | null): string[] {
  const pick = listed ? pickFlashModel(listed) : null;
  const out: string[] = [];
  if (pick) out.push(pick);
  for (const f of FALLBACK_MODELS) if (!out.includes(f)) out.push(f);
  return out;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** GET the models this key can use. Returns null when the list cannot be read. */
export async function listModels(key: string, fetchFn: FetchFn = fetch): Promise<ListedModel[] | null> {
  try {
    const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { models?: ListedModel[] };
    return Array.isArray(data.models) ? data.models : null;
  } catch {
    return null;
  }
}

export interface ReviewResult {
  text: string;
  model: string;
}

/**
 * POST one generateContent request. Throws ModelUnavailableError when this model id is
 * gone (so the caller tries the next candidate), a plain Error with the status otherwise.
 */
export async function generateReview(key: string, model: string, prompt: string, fetchFn: FetchFn = fetch, json = false): Promise<ReviewResult> {
  const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId(model))}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], ...(json ? { generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } } : {}) }),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    const gone = res.status === 404 || /no longer available|not found|is not supported/i.test(body);
    if (gone) throw new ModelUnavailableError(`${model}: HTTP ${res.status}`);
    throw new Error(`Gemini answered with HTTP ${res.status}. ${res.status === 400 || res.status === 403 ? 'Check the API key.' : ''} (${body})`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
  if (!text) throw new Error('Gemini returned an empty answer. Try again.');
  return { text, model: modelId(model) };
}

/**
 * Asks Gemini with the model fallback the review tab uses: the newest listed flash first,
 * then the known names. Throws a plain Error with a beginner message when nothing answers.
 */
export async function askGemini(key: string, prompt: string, json = false, fetchFn: FetchFn = fetch): Promise<ReviewResult> {
  const listed = await listModels(key, fetchFn);
  for (const model of candidateModels(listed)) {
    try {
      return await generateReview(key, model, prompt, fetchFn, json);
    } catch (err) {
      if (err instanceof ModelUnavailableError) continue;
      if (err instanceof TypeError) throw new Error('Could not reach Google. Check your internet connection and try again.', { cause: err });
      throw err;
    }
  }
  throw new Error('None of the Gemini models this app knows answered. Google may have renamed them again.');
}
