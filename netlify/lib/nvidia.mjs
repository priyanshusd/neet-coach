// NVIDIA API catalog (build.nvidia.com) client: OpenAI-compatible chat completions with image input.
import { parseModelJSON } from './jsonfix.mjs';

const BASE = 'https://integrate.api.nvidia.com/v1';
let lastCallAt = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debug = (msg) => {
  if (process.env.AI_DEBUG) console.error(`[nvidia ${new Date().toISOString().slice(11, 19)}] ${msg}`);
};

export function nvidiaModel() {
  return (process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b').trim();
}

/** Gemini-style schema (uppercase types) -> standard JSON Schema text for the prompt. */
function toJsonSchema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'type') out.type = String(v).toLowerCase();
    else if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, toJsonSchema(pv)]));
    else if (k === 'items') out.items = toJsonSchema(v);
    else out[k] = v;
  }
  return out;
}

function toMessages({ system, parts, schema }) {
  const content = [];
  for (const p of parts) {
    if (p.text) content.push({ type: 'text', text: p.text });
    else if (p.inlineData) {
      content.push({ type: 'image_url', image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
    }
  }
  const sys =
    (system || '') +
    `\n\nOUTPUT FORMAT: reply with ONE JSON object only (no markdown fences, no commentary) that validates against this JSON Schema. In JSON strings, write every LaTeX backslash doubled (e.g. "\\\\frac{1}{2}").\n` +
    JSON.stringify(toJsonSchema(schema));
  return [
    { role: 'system', content: sys },
    { role: 'user', content },
  ];
}

export async function nvidiaJSON({ system, parts, schema, deadline, maxOutputTokens = 16384 }, AiError) {
  const key = process.env.NVIDIA_API_KEY;
  if (!key) throw new AiError('NVIDIA_API_KEY is not set.', { fatal: true });
  const minGap = Number(process.env.NVIDIA_MIN_GAP_MS || 1600); // free tier ~40 requests/min
  const body = {
    model: nvidiaModel(),
    messages: toMessages({ system, parts, schema }),
    max_tokens: maxOutputTokens,
    temperature: 0.2,
    stream: false,
  };

  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const gap = lastCallAt + minGap - Date.now();
    if (gap > 0) await sleep(gap);
    lastCallAt = Date.now();
    const t0 = Date.now();
    let res;
    try {
      res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 240000)),
      });
    } catch (e) {
      debug(`${body.model} attempt ${attempt + 1}: network/timeout after ${Date.now() - t0}ms: ${e.message}`);
      lastErr = new AiError(`Network error or timeout talking to NVIDIA: ${e.message}`, { retryable: true });
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.ok) {
      const data = await res.json();
      const choice = data.choices?.[0];
      debug(`${body.model} attempt ${attempt + 1}: OK in ${Date.now() - t0}ms, finish=${choice?.finish_reason}, usage ${JSON.stringify(data.usage || {})}`);
      if (choice?.finish_reason === 'length') {
        throw new AiError('NVIDIA output was too long and got cut off.', { retryable: false });
      }
      const text = choice?.message?.content || '';
      try {
        return parseModelJSON(text);
      } catch (e) {
        debug(`unparseable output (${e.message}): ${e.snippet}`);
        lastErr = new AiError('NVIDIA model returned malformed JSON.', { retryable: true });
        continue;
      }
    }
    const text = await res.text();
    debug(`${body.model} attempt ${attempt + 1}: HTTP ${res.status} after ${Date.now() - t0}ms: ${text.slice(0, 400)}`);
    if (res.status === 401 || res.status === 403) {
      throw new AiError('NVIDIA rejected the API key (or the key has no access to this model).', { fatal: true });
    }
    if (res.status === 404) throw new AiError(`NVIDIA model "${body.model}" not found. Set NVIDIA_MODEL.`, { fatal: true });
    if (res.status === 413) throw new AiError('Image too large for the NVIDIA model.', { fatal: true });
    if (res.status === 402) throw new AiError('NVIDIA free credits are used up.', { retryable: true });
    if ([429, 500, 502, 503, 504].includes(res.status)) {
      const wait = Math.min(60000, 4000 * 2 ** attempt);
      lastErr = new AiError(res.status === 429 ? 'NVIDIA rate limit hit; waiting…' : `NVIDIA is busy (${res.status}); retrying…`, { retryable: true });
      if (deadline && Date.now() + wait > deadline) throw lastErr;
      await sleep(wait);
      continue;
    }
    throw new AiError(`NVIDIA error ${res.status}: ${text.slice(0, 300)}`);
  }
  throw lastErr || new AiError('NVIDIA call failed.');
}
