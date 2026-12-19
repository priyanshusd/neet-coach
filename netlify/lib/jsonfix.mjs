// Robust parsing of JSON written by LLMs, which often contains LaTeX backslashes
// (\frac, \mathrm, \theta …) that are not valid JSON escapes, or code fences.

const CTRL_FIX = [
  [/\f(?=[a-zA-Z])/g, '\\f'], // \frac -> formfeed + "rac"
  [/\x08(?=[a-zA-Z])/g, '\\b'], // \beta, \bar
  [/\t(?=[a-zA-Z]{2})/g, '\\t'], // \theta, \times, \text
  [/\r(?=[a-zA-Z]{2})/g, '\\r'], // \rho, \rightarrow
];

/** Undo LaTeX commands that JSON.parse turned into control characters. */
export function fixLatex(value) {
  if (typeof value === 'string') {
    let s = value;
    for (const [re, rep] of CTRL_FIX) s = s.replace(re, rep);
    return s;
  }
  if (Array.isArray(value)) return value.map(fixLatex);
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) value[k] = fixLatex(value[k]);
  }
  return value;
}

function extractJson(text) {
  let t = String(text || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  // Drop any prose before the first { or [ and after the matching last } or ]
  const start = t.search(/[{[]/);
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (start > 0 || (end >= 0 && end < t.length - 1)) t = t.slice(Math.max(0, start), end + 1);
  return t;
}

/** Parse model output to an object, repairing common problems. Throws if impossible. */
export function parseModelJSON(text) {
  const t = extractJson(text);
  const attempts = [
    t,
    // escape backslashes that are not valid JSON escapes (e.g. \mathrm, \alpha, \(, \cdot)
    t.replace(/\\(?!["\\/bfnrtu])/g, '\\\\'),
    // also catch \u that is not a real unicode escape (e.g. \underline)
    t.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\'),
    // trailing commas
    t.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\').replace(/,\s*([}\]])/g, '$1'),
  ];
  let lastErr;
  for (const a of attempts) {
    try {
      return fixLatex(JSON.parse(a));
    } catch (e) {
      lastErr = e;
    }
  }
  const err = new Error(`malformed JSON (${lastErr?.message})`);
  err.snippet = t.slice(0, 300);
  throw err;
}
