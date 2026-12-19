// In-memory app state, loaded once at start and kept in sync with the server.
import { api } from './api.js';
import { DEFAULT_SETTINGS } from './shared/taxonomy.js';
import { compactTest } from './shared/scoring.js';

export const S = {
  index: { tests: [] },
  cards: [],
  meta: {},
  tests: new Map(), // full test cache
  loaded: false,
};

export function settings() {
  return {
    ...DEFAULT_SETTINGS,
    ...(S.meta.settings || {}),
    subjectTargetPct: { ...DEFAULT_SETTINGS.subjectTargetPct, ...(S.meta.settings?.subjectTargetPct || {}) },
  };
}

function cacheLocally() {
  try {
    localStorage.setItem('neet.cache', JSON.stringify({ index: S.index, cards: S.cards, meta: S.meta }));
  } catch {
    /* storage full: ignore */
  }
}

export async function loadAll() {
  const data = await api('/api/bootstrap');
  S.index = data.index || { tests: [] };
  S.cards = data.cards || [];
  S.meta = data.meta || {};
  S.loaded = true;
  cacheLocally();
}

/** Use the last cached copy (for offline card revision). */
export function loadCached() {
  try {
    const c = JSON.parse(localStorage.getItem('neet.cache') || 'null');
    if (!c) return false;
    Object.assign(S, { index: c.index, cards: c.cards, meta: c.meta, loaded: true });
    return true;
  } catch {
    return false;
  }
}

/** Reviewed tests (with keys), oldest first. */
export function reviewedTests() {
  return S.index.tests
    .filter((t) => t.status === 'reviewed' && (t.q || []).length)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export async function getTest(id, { fresh = false } = {}) {
  if (!fresh && S.tests.has(id)) return S.tests.get(id);
  const t = await api(`/api/tests/${id}`);
  S.tests.set(id, t);
  return t;
}

export async function saveTest(test) {
  const { compact } = await api(`/api/tests/${test.id}`, { method: 'PUT', body: test });
  S.tests.set(test.id, test);
  upsertIndex(compact || compactTest(test));
  cacheLocally();
}

export function upsertIndex(compact) {
  const i = S.index.tests.findIndex((t) => t.id === compact.id);
  if (i >= 0) S.index.tests[i] = compact;
  else S.index.tests.push(compact);
}

export async function deleteTest(id, withCards) {
  await api(`/api/tests/${id}${withCards ? '?cards=1' : ''}`, { method: 'DELETE' });
  S.index.tests = S.index.tests.filter((t) => t.id !== id);
  S.tests.delete(id);
  if (withCards) S.cards = S.cards.filter((c) => c.testId !== id);
  cacheLocally();
}

export async function saveMeta(patch) {
  S.meta = await api('/api/meta', { method: 'PUT', body: patch });
  cacheLocally();
}

export async function refreshAll() {
  await flushCards();
  await loadAll();
}

// ---- card sync queue (ratings are saved in small batches) ----
const dirty = new Map();
const removed = new Set();
let timer = null;

export function touchCard(card) {
  dirty.set(card.id, card);
  scheduleFlush();
}
export function addCard(card) {
  S.cards.push(card);
  touchCard(card);
}
export function removeCard(id) {
  S.cards = S.cards.filter((c) => c.id !== id);
  dirty.delete(id);
  removed.add(id);
  scheduleFlush();
}
function scheduleFlush() {
  clearTimeout(timer);
  timer = setTimeout(flushCards, 2500);
}
export async function flushCards() {
  clearTimeout(timer);
  if (!dirty.size && !removed.size) return;
  const upserts = [...dirty.values()];
  const deletes = [...removed];
  dirty.clear();
  removed.clear();
  try {
    await api('/api/cards', { method: 'PUT', body: { upserts, deletes } });
    cacheLocally();
  } catch {
    // keep for the next try (e.g. offline)
    for (const c of upserts) if (!dirty.has(c.id)) dirty.set(c.id, c);
    for (const id of deletes) removed.add(id);
    timer = setTimeout(flushCards, 15000);
  }
}
window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushCards();
});
window.addEventListener('pagehide', flushCards);
