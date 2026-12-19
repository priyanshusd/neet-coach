// Minimal Gemini REST client with JSON output, pacing and retry for the free tier.

import { parseModelJSON } from './jsonfix.mjs';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
// Each model has its own free daily allowance, so when one runs out we move to the next.
// Ordered best-first for reading handwriting; unknown/retired names are skipped (404).
const FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-3-flash-preview', 'gemini-flash-lite-latest'];
const exhausted = new Set(); // models whose daily quota is used up (this process)

let lastCallAt = 0;
let workingModel = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debug = (msg) => {
  if (process.env.AI_DEBUG) console.error(`[ai ${new Date().toISOString().slice(11, 19)}] ${msg}`);
};

function models() {
  const list = [];
  if (process.env.GEMINI_MODEL) list.push(process.env.GEMINI_MODEL.trim());
  for (const m of FALLBACK_MODELS) if (!list.includes(m)) list.push(m);
  const ordered = workingModel ? [workingModel, ...list.filter((m) => m !== workingModel)] : list;
  return ordered.filter((m) => !exhausted.has(m));
}

export class AiError extends Error {
  constructor(message, { retryable = false, fatal = false } = {}) {
    super(message);
    this.retryable = retryable;
    this.fatal = fatal;
  }
}

function retryDelayMs(errBody) {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(errBody);
  return m ? Math.ceil(Number(m[1]) * 1000) + 500 : null;
}

/** Which quotas a 429 violated, e.g. ["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"]. */
function quotaIds(errBody) {
  try {
    const j = JSON.parse(errBody);
    return (j.error?.details || []).flatMap((d) => (d.violations || []).map((v) => `${v.quotaId || ''} ${v.quotaMetric || ''}`));
  } catch {
    return [];
  }
}

/** Only a per-day quota with no short retry hint means "come back tomorrow". */
function isDailyLimit(errBody) {
  const ids = quotaIds(errBody);
  const daily = ids.some((q) => /PerDay/i.test(q));
  const shortRetry = (retryDelayMs(errBody) ?? Infinity) < 5 * 60 * 1000;
  const minuteToo = ids.some((q) => /PerMinute/i.test(q));
  return daily && !minuteToo && !shortRetry;
}

/**
 * Call Gemini and return parsed JSON.
 * parts: [{text}] and/or [{inlineData:{mimeType, data(base64)}}]
 * schema: Gemini responseSchema (OpenAPI subset, uppercase types)
 * deadline: epoch ms after which we must stop waiting (background function budget)
 */
export async function generateJSON({ system, parts, schema, deadline, maxOutputTokens = 32768 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiError('GEMINI_API_KEY is not set in the Netlify environment variables.', { fatal: true });
  const minGap = Number(process.env.GEMINI_MIN_GAP_MS || 4000);

  const body = {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: schema,
      maxOutputTokens,
    },
  };
  // Small handwritten digits and ticks need the high image resolution (more tokens, still free).
  const mediaRes = process.env.GEMINI_MEDIA_RESOLUTION ?? 'MEDIA_RESOLUTION_HIGH';
  const hasImage = parts.some((p) => p.inlineData);
  if (hasImage && mediaRes) body.generationConfig.mediaResolution = mediaRes;

  let lastErr = null;
  const candidates = models();
  if (!candidates.length) throw dailyLimitError();
  for (let mi = 0; mi < candidates.length; mi++) {
    const model = candidates[mi];
    for (let attempt = 0; attempt < 6; attempt++) {
      const gap = lastCallAt + minGap - Date.now();
      if (gap > 0) await sleep(gap);
      lastCallAt = Date.now();

      let res;
      const t0 = Date.now();
      try {
        res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 240000)),
        });
      } catch (e) {
        debug(`gemini ${model} attempt ${attempt + 1}: network/timeout after ${Date.now() - t0}ms: ${e.message}`);
        lastErr = new AiError(`Network error or timeout talking to Gemini: ${e.message}`, { retryable: true });
        await sleep(3000 * (attempt + 1));
        continue;
      }

      if (res.ok) {
        const data = await res.json();
        debug(`gemini ${model} attempt ${attempt + 1}: OK in ${Date.now() - t0}ms, usage ${JSON.stringify(data.usageMetadata || {})}`);
        workingModel = model;
        try {
          return parseResponse(data);
        } catch (e) {
          if (!e.retryable) throw e;
          debug(`gemini ${model} attempt ${attempt + 1}: ${e.message}; retrying`);
          lastErr = e;
          continue; // ask again: a second answer is usually well-formed
        }
      }

      const text = await res.text();
      debug(`gemini ${model} attempt ${attempt + 1}: HTTP ${res.status} after ${Date.now() - t0}ms: ${text.slice(0, 400)}`);
      if (res.status === 404 || (res.status === 400 && /not found|not supported/i.test(text))) {
        lastErr = new AiError(`Model "${model}" is not available: ${text.slice(0, 200)}`);
        break; // try the next model
      }
      if (res.status === 400 && body.generationConfig.mediaResolution && /media_?resolution/i.test(text)) {
        delete body.generationConfig.mediaResolution; // this model doesn't take it
        continue;
      }
      if (res.status === 400 || res.status === 403 || res.status === 401) {
        throw new AiError(
          res.status === 400 && /API key/i.test(text)
            ? 'Gemini rejected the API key. Check GEMINI_API_KEY in Netlify.'
            : `Gemini error ${res.status}: ${text.slice(0, 300)}`,
          { fatal: true },
        );
      }
      if (res.status === 429) debug(`quota violated: ${quotaIds(text).join(', ') || 'unknown'}; retryDelay ${retryDelayMs(text) ?? 'none'}ms`);
      if (res.status === 429 && isDailyLimit(text)) {
        exhausted.add(model);
        if (workingModel === model) workingModel = null;
        debug(`gemini ${model}: daily quota used up, trying next model`);
        lastErr = dailyLimitError();
        break; // next model has its own allowance
      }
      if ([429, 500, 502, 503, 504].includes(res.status)) {
        const wait = retryDelayMs(text) ?? Math.min(60000, 5000 * 2 ** attempt);
        lastErr = new AiError(
          res.status === 429 ? 'Gemini free-tier rate limit hit; waiting…' : `Gemini is busy (${res.status}); retrying…`,
          { retryable: true },
        );
        if (deadline && Date.now() + wait > deadline) throw lastErr;
        await sleep(wait);
        continue;
      }
      throw new AiError(`Gemini error ${res.status}: ${text.slice(0, 300)}`);
    }
  }
  throw lastErr || new AiError('Gemini call failed.');
}

function dailyLimitError() {
  return new AiError(
    'The free Gemini daily limit is used up on every model. It resets at midnight Pacific time (about 1:30 pm IST). Tap Resume after that.',
    { retryable: true },
  );
}

function parseResponse(data) {
  const cand = data.candidates && data.candidates[0];
  if (!cand) {
    const reason = data.promptFeedback?.blockReason || 'no answer';
    throw new AiError(`Gemini returned no result (${reason}).`);
  }
  if (cand.finishReason === 'MAX_TOKENS') {
    throw new AiError('Gemini output was too long and got cut off. Try fewer pages per photo.', { retryable: false });
  }
  const text = (cand.content?.parts || [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
  try {
    return parseModelJSON(text);
  } catch (e) {
    debug(`unparseable output (${e.message}): ${e.snippet}`);
    throw new AiError('Gemini returned malformed JSON.', { retryable: true });
  }
}

export function currentModel() {
  return workingModel || models()[0];
}
