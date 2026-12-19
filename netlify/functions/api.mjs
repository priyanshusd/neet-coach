// All synchronous API routes under /api/*. Every route requires the x-passcode header.
import { authorized, json, error } from '../lib/auth.mjs';
import {
  db, getJSON, setJSON, getTest, saveTest, deleteTest, getCards, mergeCards, getMeta, mergeMeta, newId, listKeys,
} from '../lib/store.mjs';
import { generateJSON, currentModel } from '../lib/ai.mjs';

export const config = { path: '/api/*' };

const MAX_UPLOAD = 5 * 1024 * 1024;

export default async (req) => {
  if (!process.env.APP_PASSCODE) {
    return error('APP_PASSCODE is not set. Add it in Netlify > Site configuration > Environment variables, then redeploy.', 500);
  }
  if (!authorized(req)) return error('Wrong passcode', 401);

  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const [resource, id] = parts;
  const method = req.method;

  try {
    // ---- session ----
    if (resource === 'login') return json({ ok: true });

    if (resource === 'bootstrap' && method === 'GET') {
      const [index, cards, meta] = await Promise.all([getJSON('index', { tests: [] }), getCards(), getMeta()]);
      return json({ index, cards: cards.cards, meta });
    }

    // ---- tests ----
    if (resource === 'tests') {
      if (method === 'POST' && !id) {
        const body = await req.json();
        const test = {
          id: newId('t'),
          name: body.name || 'Untitled test',
          date: body.date,
          kind: body.kind || 'full',
          subjects: body.subjects || [],
          marking: body.marking || { correct: 4, wrong: -1 },
          answerSource: body.answerSource || 'paper',
          status: 'draft',
          questions: [],
          createdAt: new Date().toISOString(),
        };
        const compact = await saveTest(test);
        return json({ test, compact });
      }
      if (method === 'GET' && id) {
        const test = await getTest(id);
        return test ? json(test) : error('Not found', 404);
      }
      if (method === 'PUT' && id) {
        const body = await req.json();
        if (body.id !== id) return error('id mismatch');
        const compact = await saveTest(body);
        return json({ ok: true, compact });
      }
      if (method === 'DELETE' && id) {
        await deleteTest(id);
        if (url.searchParams.get('cards') === '1') {
          const { cards } = await getCards();
          await mergeCards({ deletes: cards.filter((c) => c.testId === id).map((c) => c.id) });
        }
        return json({ ok: true });
      }
    }

    // ---- image upload / download (raw JPEG body) ----
    if (resource === 'upload' && method === 'POST') {
      const testId = url.searchParams.get('testId');
      const kind = url.searchParams.get('kind') || 'paper';
      const n = url.searchParams.get('n') || '0';
      if (!testId || !/^[a-z0-9]+$/i.test(testId) || !/^[a-z]+$/.test(kind) || !/^\d+$/.test(n)) {
        return error('Bad upload parameters');
      }
      const buf = await req.arrayBuffer();
      if (buf.byteLength > MAX_UPLOAD) return error('Image too large (max 5 MB after compression)');
      const key = `img/${testId}/${kind}/${n.padStart(3, '0')}`;
      await db().set(key, buf);
      return json({ key });
    }
    if (resource === 'image' && method === 'GET') {
      const key = url.searchParams.get('key') || '';
      if (!key.startsWith('img/')) return error('Bad key');
      const buf = await db().get(key, { type: 'arrayBuffer' });
      if (!buf) return error('Not found', 404);
      return new Response(buf, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
    }
    if (resource === 'images' && method === 'GET') {
      const testId = url.searchParams.get('testId') || '';
      return json({ keys: await listKeys(`img/${testId}/`) });
    }

    // ---- AI jobs ----
    if (resource === 'jobs') {
      if (method === 'POST' && !id) {
        const body = await req.json();
        if (!['pipeline', 'key', 'analyze', 'plan'].includes(body.type)) return error('Unknown job type');
        const job = {
          id: newId('j'),
          type: body.type,
          input: body.input || {},
          status: 'queued',
          progress: { done: 0, total: 0, message: 'Queued…' },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await setJSON(`jobs/${job.id}`, job);
        if (job.input.testId && job.type === 'pipeline') {
          const t = await getTest(job.input.testId);
          if (t) {
            t.lastJobId = job.id;
            await saveTest(t);
          }
        }
        return json({ id: job.id });
      }
      if (method === 'GET' && id) {
        const job = await getJSON(`jobs/${id}`);
        if (!job) return error('Not found', 404);
        const { input, state, ...rest } = job;
        return json(rest);
      }
    }

    // ---- cards ----
    if (resource === 'cards' && method === 'PUT') {
      const body = await req.json();
      const doc = await mergeCards(body);
      return json({ ok: true, count: doc.cards.length });
    }

    // ---- meta: settings, plan, topic revisions ----
    if (resource === 'meta' && method === 'PUT') {
      const patch = await req.json();
      const meta = await mergeMeta(patch);
      return json(meta);
    }

    // ---- AI connectivity check ----
    if (resource === 'ai-check' && method === 'GET') {
      const t0 = Date.now();
      const out = await generateJSON({
        system: 'Reply with JSON only.',
        parts: [{ text: 'Return {"ok": true, "subject": "<the NEET subject that studies cells>"}' }],
        schema: {
          type: 'OBJECT',
          properties: { ok: { type: 'BOOLEAN' }, subject: { type: 'STRING' } },
          required: ['ok', 'subject'],
        },
        deadline: Date.now() + 8000,
        maxOutputTokens: 2048,
      });
      return json({ ok: !!out.ok, model: currentModel(), ms: Date.now() - t0, sample: out.subject });
    }

    // ---- backup ----
    if (resource === 'export' && method === 'GET') {
      const index = await getJSON('index', { tests: [] });
      const tests = [];
      for (const t of index.tests) {
        const full = await getTest(t.id);
        if (full) tests.push(full);
      }
      const [cards, meta] = await Promise.all([getCards(), getMeta()]);
      return json({ exportedAt: new Date().toISOString(), version: 1, tests, cards: cards.cards, meta });
    }
    if (resource === 'import' && method === 'POST') {
      const body = await req.json();
      if (!Array.isArray(body.tests) || !Array.isArray(body.cards)) return error('Not a valid backup file');
      for (const t of body.tests) await saveTest(t);
      await setJSON('cards', { cards: body.cards });
      if (body.meta) await setJSON('meta', body.meta);
      return json({ ok: true, tests: body.tests.length, cards: body.cards.length });
    }

    return error('Not found', 404);
  } catch (e) {
    console.error(e);
    return error(e.message || 'Server error', e.fatal ? 400 : 500);
  }
};
