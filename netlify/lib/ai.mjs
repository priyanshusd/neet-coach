// Provider switch. AI_PROVIDER = gemini | nvidia | auto (default: auto).
// auto = Gemini first; if Gemini fails (rate/daily limit, outage, bad output), retry the same call on NVIDIA.
import { generateJSON as geminiJSON, currentModel as geminiModel, AiError } from './gemini.mjs';
import { nvidiaJSON, nvidiaModel } from './nvidia.mjs';

export { AiError };

let lastUsed = '';

function order() {
  const p = (process.env.AI_PROVIDER || 'auto').toLowerCase();
  const hasG = !!process.env.GEMINI_API_KEY;
  const hasN = !!process.env.NVIDIA_API_KEY;
  if (p === 'gemini') return ['gemini'];
  if (p === 'nvidia') return ['nvidia'];
  const list = [];
  if (hasG) list.push('gemini');
  if (hasN) list.push('nvidia');
  return list.length ? list : ['gemini']; // gemini will raise the "key not set" error
}

export async function generateJSON(args) {
  const providers = order();
  let lastErr;
  for (let i = 0; i < providers.length; i++) {
    const p = providers[i];
    try {
      const out = p === 'nvidia' ? await nvidiaJSON(args, AiError) : await geminiJSON(args);
      lastUsed = p === 'nvidia' ? `nvidia:${nvidiaModel()}` : `gemini:${geminiModel()}`;
      return out;
    } catch (e) {
      lastErr = e;
      const more = i < providers.length - 1;
      // Don't fall back on output-too-long (the other model would likely hit it too).
      if (!more || /too long/.test(e.message)) throw e;
      if (process.env.AI_DEBUG) console.error(`[ai] ${p} failed (${e.message}); falling back to ${providers[i + 1]}`);
    }
  }
  throw lastErr;
}

export function currentModel() {
  return lastUsed || order().map((p) => (p === 'nvidia' ? `nvidia:${nvidiaModel()}` : `gemini:${geminiModel()}`)).join(' → ');
}
