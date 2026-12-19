import { S, settings, reviewedTests, saveMeta } from '../state.js';
import { testKpis, targetFor, resultOf, todayStr, addDays, buildTree } from '../shared/scoring.js';
import { SUBJECT_ORDER } from '../shared/taxonomy.js';
import { lineChart, subjectColor } from '../charts.js';
import { fmtDate } from '../ui.js';

export const asTest = (c) => ({ ...c, questions: c.q || c.questions || [] });

/** KPIs for every reviewed test, oldest first. */
export function testsWithKpis() {
  return reviewedTests().map((t) => ({ t, k: testKpis(asTest(t)) }));
}

/** Score-equivalent on the 720 scale (for comparing tests of different sizes). */
export function equiv720(stats) {
  const s = settings();
  return stats.max ? Math.round((stats.score / stats.max) * s.targetMax) : null;
}

export function targetPct(subject) {
  const s = settings();
  if (subject && s.subjectTargetPct[subject]) return s.subjectTargetPct[subject] / 100;
  return s.targetScore / s.targetMax;
}

export function trendChart({ bySubject = false, height = 220 } = {}) {
  const rows = testsWithKpis();
  if (!rows.length) return '';
  const labels = rows.map((r) => shortLabel(r.t));
  if (!bySubject) {
    return lineChart({
      labels,
      height,
      target: targetPct(),
      targetLabel: `Target ≥ ${settings().targetScore}`,
      series: [
        {
          name: 'Score',
          color: 'var(--accent)',
          points: rows.map((r, i) => ({
            i,
            y: r.k.overall.pct,
            tip: `${r.k.overall.score}/${r.k.overall.max} (≈${equiv720(r.k.overall)}/720)`,
          })),
        },
      ],
    });
  }
  const subjects = SUBJECT_ORDER.filter((s) => rows.some((r) => r.k.bySubject[s]));
  return lineChart({
    labels,
    height,
    series: subjects.map((s) => ({
      name: s,
      color: subjectColor(s),
      points: rows.map((r, i) => {
        const st = r.k.bySubject[s];
        return { i, y: st ? st.pct : null, tip: st ? `${st.score}/${st.max} · acc ${Math.round((st.accuracy || 0) * 100)}%` : '' };
      }),
    })),
  });
}

export function shortLabel(t) {
  const d = t.date ? fmtDate(t.date).replace(/ \d{4}$/, '') : '';
  return d || (t.name || '').slice(0, 10);
}

// ---------------- topic revision schedule (1, 3, 7, 14, 30 days) ----------------

export const STAGES = [1, 3, 7, 14, 30];

export function topicRevisions() {
  const reviews = S.meta.topicReviews || {};
  const items = new Map();
  for (const t of reviewedTests()) {
    for (const q of t.q || []) {
      const r = resultOf(q);
      if (r !== 'wrong' && r !== 'skipped') continue;
      const topic = q.topic || q.chapter;
      if (!topic) continue;
      const key = [q.subject, q.chapter, topic].join(' › ');
      const it = items.get(key) || { key, subject: q.subject, chapter: q.chapter, topic, count: 0, lastError: '', tests: new Set() };
      it.count++;
      it.tests.add(t.id);
      if (String(t.date) > it.lastError) it.lastError = t.date;
      items.set(key, it);
    }
  }
  const today = todayStr();
  const out = [];
  for (const it of items.values()) {
    const rv = reviews[it.key];
    let stage = 0;
    let next = addDays(it.lastError || today, STAGES[0]);
    let lastDone = '';
    if (rv) {
      lastDone = rv.lastDone || '';
      if (it.lastError > lastDone) {
        // new mistakes after the last revision: restart the ladder
        stage = 0;
        next = addDays(it.lastError, STAGES[0]);
      } else {
        stage = rv.stage;
        next = rv.next;
      }
    }
    if (!next) continue; // ladder finished
    out.push({ ...it, tests: it.tests.size, stage, next, lastDone, due: next <= today });
  }
  out.sort((a, b) => String(a.next).localeCompare(String(b.next)) || b.count - a.count);
  return out;
}

export async function markTopicDone(item) {
  const reviews = { ...(S.meta.topicReviews || {}) };
  const today = todayStr();
  const stage = item.stage + 1;
  reviews[item.key] = {
    stage,
    lastDone: today,
    next: stage < STAGES.length ? addDays(today, STAGES[stage]) : null,
  };
  await saveMeta({ topicReviews: reviews });
}

export function treeFor(range = 'all') {
  let tests = reviewedTests();
  if (range === 'last5') tests = tests.slice(-5);
  else if (range === 'last3') tests = tests.slice(-3);
  else if (range !== 'all') tests = tests.filter((t) => t.id === range);
  return { tree: buildTree(tests), tests };
}

export function daysToExam() {
  const d = settings().examDate;
  if (!d) return null;
  return Math.ceil((new Date(d + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 86400000);
}

export { targetFor };
