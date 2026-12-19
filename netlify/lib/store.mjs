import { getStore } from '@netlify/blobs';
import { compactTest } from '../../public/js/shared/scoring.js';

// One private store for everything. Strong consistency so job polling sees fresh writes.
export function db() {
  return getStore({ name: 'neet-prep', consistency: 'strong' });
}

export async function getJSON(key, fallback = null) {
  const v = await db().get(key, { type: 'json' });
  return v ?? fallback;
}

export async function setJSON(key, value) {
  await db().setJSON(key, value);
}

export async function del(key) {
  await db().delete(key);
}

export async function listKeys(prefix) {
  const { blobs } = await db().list({ prefix });
  return blobs.map((b) => b.key);
}

// ---- tests + index ----

export async function getTest(id) {
  return getJSON(`tests/${id}`);
}

export async function saveTest(test) {
  test.updatedAt = new Date().toISOString();
  await setJSON(`tests/${test.id}`, test);
  const index = await getJSON('index', { tests: [] });
  const compact = compactTest(test);
  const i = index.tests.findIndex((t) => t.id === test.id);
  if (i >= 0) index.tests[i] = compact;
  else index.tests.push(compact);
  index.tests.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  await setJSON('index', index);
  return compact;
}

export async function deleteTest(id) {
  await del(`tests/${id}`);
  const index = await getJSON('index', { tests: [] });
  index.tests = index.tests.filter((t) => t.id !== id);
  await setJSON('index', index);
  for (const key of await listKeys(`img/${id}/`)) await del(key);
}

// ---- cards ----

export async function getCards() {
  return getJSON('cards', { cards: [] });
}

export async function mergeCards({ upserts = [], deletes = [] }) {
  const doc = await getCards();
  const byId = new Map(doc.cards.map((c) => [c.id, c]));
  for (const c of upserts) byId.set(c.id, { ...(byId.get(c.id) || {}), ...c });
  for (const id of deletes) byId.delete(id);
  doc.cards = [...byId.values()];
  await setJSON('cards', doc);
  return doc;
}

// ---- meta (settings, plan, topic revision progress) ----

export async function getMeta() {
  return getJSON('meta', {});
}

export async function mergeMeta(patch) {
  const meta = await getMeta();
  const next = { ...meta, ...patch };
  await setJSON('meta', next);
  return next;
}

export function newId(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
