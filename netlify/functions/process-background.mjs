// Background function (up to 15 minutes). Runs one AI job and records progress in Blobs.
// The browser starts it with POST /.netlify/functions/process-background {jobId} and then polls /api/jobs/:id.
import { authorized } from '../lib/auth.mjs';
import { getJSON, setJSON } from '../lib/store.mjs';
import { RUNNERS } from '../lib/runners.mjs';

const BUDGET_MS = 13.5 * 60 * 1000;

export default async (req) => {
  if (!authorized(req)) return;
  let jobId;
  try {
    ({ jobId } = await req.json());
  } catch {
    return;
  }
  const key = `jobs/${jobId}`;
  const job = await getJSON(key);
  if (!job || job.status === 'done') return;

  const started = Date.now();
  const deadline = started + BUDGET_MS;
  const save = async () => {
    job.updatedAt = new Date().toISOString();
    await setJSON(key, job);
  };

  job.status = 'running';
  job.error = '';
  job.runs = (job.runs || 0) + 1;
  await save();

  try {
    const run = RUNNERS[job.type];
    if (!run) throw new Error(`Unknown job type ${job.type}`);
    await run(job, save, deadline);
    job.status = 'done';
  } catch (e) {
    job.status = e.retryable && !e.fatal ? 'paused' : 'error';
    job.error = e.message || String(e);
  }
  await save();
};
