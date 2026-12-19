// Thin client for the Netlify functions. The passcode lives in localStorage on her devices only.

const PASS_KEY = 'neet.passcode';

export function getPasscode() {
  return localStorage.getItem(PASS_KEY) || '';
}
export function setPasscode(p) {
  if (p) localStorage.setItem(PASS_KEY, p);
  else localStorage.removeItem(PASS_KEY);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const opts = { method, headers: { 'x-passcode': getPasscode(), ...headers } };
  if (body !== undefined) {
    if (body instanceof Blob || body instanceof ArrayBuffer) {
      opts.body = body;
      opts.headers['content-type'] = 'application/octet-stream';
    } else {
      opts.body = JSON.stringify(body);
      opts.headers['content-type'] = 'application/json';
    }
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError('No internet connection (or the server is unreachable).', 0);
  }
  if (raw) {
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
    return res;
  }
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new CustomEvent('auth-failed'));
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

/** Create a job, kick the background function, and poll until finished. */
export async function runJob(type, input, onProgress) {
  const { id } = await api('/api/jobs', { method: 'POST', body: { type, input } });
  localStorage.setItem('neet.lastJob', JSON.stringify({ id, type, testId: input.testId || '' }));
  await startJob(id);
  return pollJob(id, onProgress);
}

export async function startJob(id) {
  const res = await fetch('/.netlify/functions/process-background', {
    method: 'POST',
    headers: { 'x-passcode': getPasscode(), 'content-type': 'application/json' },
    body: JSON.stringify({ jobId: id }),
  });
  if (!res.ok && res.status !== 202) throw new ApiError(`Could not start the AI job (${res.status}).`, res.status);
}

export async function pollJob(id, onProgress, { stallMs = 4 * 60 * 1000 } = {}) {
  // Resolves with the final job (done / error / paused). onProgress(job, {stalled}) is called on every poll.
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    let job;
    try {
      job = await api(`/api/jobs/${id}`);
    } catch (e) {
      if (e.status === 401 || e.status === 404) throw e;
      continue; // transient network issue; keep polling
    }
    const stalled =
      (job.status === 'running' || job.status === 'queued') &&
      Date.now() - new Date(job.updatedAt).getTime() > stallMs;
    onProgress?.(job, { stalled });
    if (job.status === 'done' || job.status === 'error' || job.status === 'paused') return job;
    if (stalled) return { ...job, status: 'paused', error: job.error || 'The job stopped responding. Tap Resume.' };
  }
}
