import { describe, expect, it } from 'vitest';

import {
  candidateModels,
  FALLBACK_MODELS,
  generateReview,
  listModels,
  modelId,
  ModelUnavailableError,
  pickFlashModel,
} from '../src/utils/gemini';
import type { ListedModel } from '../src/utils/gemini';

const m = (name: string, methods: string[] = ['generateContent']): ListedModel => ({ name, supportedGenerationMethods: methods });

function fakeResponse(ok: boolean, status: number, body: unknown): Response {
  return {
    ok,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

describe('pickFlashModel', () => {
  it('picks the newest flash that supports generateContent', () => {
    const models = [m('models/gemini-2.0-flash'), m('models/gemini-3.8-flash'), m('models/gemini-3.1-flash'), m('models/gemini-3.8-pro')];
    expect(pickFlashModel(models)).toBe('gemini-3.8-flash');
  });
  it('ignores models without generateContent and non-flash models', () => {
    const models = [m('models/gemini-9.9-flash', ['countTokens']), m('models/embedding-001'), m('models/gemini-9.9-pro'), m('models/gemini-2.5-flash')];
    expect(pickFlashModel(models)).toBe('gemini-2.5-flash');
  });
  it('prefers the plain flash over lite and other variants at the same version', () => {
    const models = [m('models/gemini-3.8-flash-lite'), m('models/gemini-3.8-flash')];
    expect(pickFlashModel(models)).toBe('gemini-3.8-flash');
  });
  it('accepts bare ids and returns null when nothing fits', () => {
    expect(pickFlashModel([m('gemini-2.0-flash')])).toBe('gemini-2.0-flash');
    expect(pickFlashModel([])).toBeNull();
    expect(pickFlashModel([m('models/gemini-3.8-pro')])).toBeNull();
  });
});

describe('candidateModels', () => {
  it('puts the listed pick first, then the fallbacks without duplicates', () => {
    const out = candidateModels([m('models/gemini-3.8-flash'), m('models/gemini-3.8-pro')]);
    expect(out[0]).toBe('gemini-3.8-flash');
    expect(out).toEqual([...new Set(out)]);
    for (const f of FALLBACK_MODELS) expect(out).toContain(f);
  });
  it('uses the fallbacks when the list could not be read', () => {
    expect(candidateModels(null)).toEqual(FALLBACK_MODELS);
  });
});

describe('listModels', () => {
  it('returns the models on success and null on any failure', async () => {
    const ok = listModels('k', () => Promise.resolve(fakeResponse(true, 200, { models: [m('models/gemini-3.8-flash')] })));
    await expect(ok).resolves.toHaveLength(1);
    const denied = listModels('k', () => Promise.resolve(fakeResponse(false, 403, 'denied')));
    await expect(denied).resolves.toBeNull();
    const down = listModels('k', () => Promise.reject(new TypeError('fetch failed')));
    await expect(down).resolves.toBeNull();
  });
});

describe('generateReview', () => {
  const prompt = 'review this';
  it('returns the answer text with the bare model id', async () => {
    const fetchFn = () => Promise.resolve(fakeResponse(true, 200, { candidates: [{ content: { parts: [{ text: 'Looks good.' }] } }] }));
    const r = await generateReview('k', 'models/gemini-3.8-flash', prompt, fetchFn);
    expect(r).toEqual({ text: 'Looks good.', model: 'gemini-3.8-flash' });
  });
  it('throws ModelUnavailableError on 404 and on "no longer available"', async () => {
    const notFound = generateReview('k', 'gemini-2.0-flash', prompt, () => Promise.resolve(fakeResponse(false, 404, 'not found')));
    await expect(notFound).rejects.toBeInstanceOf(ModelUnavailableError);
    const retired = generateReview('k', 'gemini-2.0-flash', prompt, () =>
      Promise.resolve(fakeResponse(false, 400, 'This model models/gemini-2.0-flash is no longer available.')),
    );
    await expect(retired).rejects.toBeInstanceOf(ModelUnavailableError);
  });
  it('keeps key problems as plain errors so they are not retried on other models', async () => {
    const denied = generateReview('k', 'gemini-3.8-flash', prompt, () => Promise.resolve(fakeResponse(false, 403, 'forbidden')));
    await expect(denied).rejects.toThrow(/HTTP 403.*Check the API key/);
    const empty = generateReview('k', 'gemini-3.8-flash', prompt, () => Promise.resolve(fakeResponse(true, 200, { candidates: [] })));
    await expect(empty).rejects.toThrow(/empty answer/);
  });
});

describe('the retry pattern the tab uses', () => {
  it('walks past retired models until one answers', async () => {
    const calls: string[] = [];
    const fetchFn = (url: string): Promise<Response> => {
      calls.push(url);
      if (url.includes('gemini-3.8-flash')) return Promise.resolve(fakeResponse(false, 404, 'no longer available'));
      return Promise.resolve(fakeResponse(true, 200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
    };
    let answer: string | null = null;
    for (const model of candidateModels([m('models/gemini-3.8-flash')])) {
      try {
        answer = (await generateReview('k', model, 'p', fetchFn)).text;
        break;
      } catch (err) {
        if (!(err instanceof ModelUnavailableError)) throw err;
      }
    }
    expect(answer).toBe('ok');
    expect(calls.some((u) => u.includes('gemini-3.1-flash'))).toBe(true);
  });
});

describe('modelId', () => {
  it('strips only the resource prefix', () => {
    expect(modelId('models/gemini-3.8-flash')).toBe('gemini-3.8-flash');
    expect(modelId('gemini-3.8-flash')).toBe('gemini-3.8-flash');
  });
});
