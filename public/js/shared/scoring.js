// Scoring, KPIs and hierarchical aggregation. Shared by browser and functions.
import { SUBJECT_ORDER, divisionOf } from './taxonomy.js';

export const LEVELS = ['subject', 'division', 'chapter', 'topic', 'concept'];
export const LEVEL_LABEL = {
  subject: 'Subject',
  division: 'Division',
  chapter: 'Chapter',
  topic: 'Topic',
  concept: 'Concept / formula',
};

export function normAnswer(a) {
  if (a === null || a === undefined) return '';
  let s = String(a).trim().toUpperCase();
  if (!s) return '';
  if (s === 'BONUS' || s === 'DROP' || s === 'DROPPED') return 'BONUS';
  // Keep decimal points inside numbers ("2.5"), drop brackets/spaces and a trailing dot ("B.").
  s = s.replace(/[()\s]/g, '').replace(/\.$/, '');
  // Numeric-vs-letter mapping (1 -> A) happens in resultOf(), since numerical answers can be "1".
  return s;
}

function optionLetter(s, type) {
  if (type === 'NUMERICAL') return s;
  const map = { 1: 'A', 2: 'B', 3: 'C', 4: 'D' };
  return map[s] || s;
}

function sameNumber(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) < 1e-9;
  return a === b;
}

/** 'correct' | 'wrong' | 'skipped' | 'unkeyed' */
export function resultOf(q) {
  const key = normAnswer(q.key);
  const marked = normAnswer(q.marked);
  if (!key) return 'unkeyed';
  if (key === 'BONUS') return 'correct';
  if (!marked) return 'skipped';
  const options = key.split(/[\/,|]|OR/).filter(Boolean).map((k) => optionLetter(k, q.type));
  const m = optionLetter(marked, q.type);
  const ok = q.type === 'NUMERICAL' ? options.some((k) => sameNumber(k, m)) : options.includes(m);
  return ok ? 'correct' : 'wrong';
}

export function marksOf(q, marking) {
  const r = resultOf(q);
  const mk = marking || { correct: 4, wrong: -1 };
  if (r === 'correct') return Number(mk.correct ?? 4);
  if (r === 'wrong') return Number(mk.wrong ?? -1);
  return 0;
}

function emptyStats() {
  return {
    n: 0,
    keyed: 0,
    correct: 0,
    wrong: 0,
    skipped: 0,
    unkeyed: 0,
    score: 0,
    max: 0,
    negLost: 0,
    easyWrong: 0,
    mistakes: {},
    errorPatterns: {},
  };
}

function addQ(st, q, marking) {
  const r = resultOf(q);
  const mk = marking || { correct: 4, wrong: -1 };
  st.n++;
  st[r]++;
  if (r !== 'unkeyed') {
    st.keyed++;
    st.max += Number(mk.correct ?? 4);
    st.score += marksOf(q, mk);
  }
  if (r === 'wrong') {
    st.negLost += Math.abs(Number(mk.wrong ?? -1));
    if (q.difficulty === 'easy') st.easyWrong++;
  }
  if ((r === 'wrong' || r === 'skipped') && (q.mistake || q.ai?.suggestedMistake)) {
    const m = q.mistake || q.ai.suggestedMistake;
    st.mistakes[m] = (st.mistakes[m] || 0) + 1;
  }
  if ((r === 'wrong' || r === 'skipped') && q.ai?.errorPattern) {
    st.errorPatterns[q.ai.errorPattern] = (st.errorPatterns[q.ai.errorPattern] || 0) + 1;
  }
}

export function finalize(st) {
  const attempted = st.correct + st.wrong;
  st.attempted = attempted;
  st.accuracy = attempted ? st.correct / attempted : null;
  st.attemptRate = st.keyed ? attempted / st.keyed : null;
  st.pct = st.max ? st.score / st.max : null;
  st.lost = st.max - st.score;
  st.potential = st.score + st.negLost;
  return st;
}

/** Per-test KPIs, overall and per subject. */
export function testKpis(test) {
  const overall = emptyStats();
  const bySubject = {};
  for (const q of test.questions || []) {
    addQ(overall, q, test.marking);
    const s = q.subject || 'Other';
    bySubject[s] = bySubject[s] || emptyStats();
    addQ(bySubject[s], q, test.marking);
  }
  finalize(overall);
  for (const s of Object.keys(bySubject)) finalize(bySubject[s]);
  return { overall, bySubject };
}

/** Target for a test, scaled from "at least 650/720" plus per-subject targets. */
export function targetFor(stats, settings, subject) {
  if (!stats.max) return null;
  if (subject && settings.subjectTargetPct?.[subject]) {
    return (stats.max * settings.subjectTargetPct[subject]) / 100;
  }
  return (stats.max * settings.targetScore) / settings.targetMax;
}

/** Compact a full test for the index (no question text). */
export function compactTest(test) {
  return {
    id: test.id,
    name: test.name,
    date: test.date,
    kind: test.kind,
    status: test.status,
    marking: test.marking,
    subjects: test.subjects,
    q: (test.questions || []).map((q) => ({
      id: q.id,
      subject: q.subject,
      division: q.division,
      chapter: q.chapter,
      topic: q.topic,
      concept: q.concept,
      difficulty: q.difficulty,
      type: q.type,
      key: q.key,
      marked: q.marked,
      mistake: q.mistake || '',
      ai: q.ai ? { errorPattern: q.ai.errorPattern, suggestedMistake: q.ai.suggestedMistake } : null,
    })),
  };
}

function nodeKey(q, depth) {
  return LEVELS.slice(0, depth + 1)
    .map((l) => (q[l] || '(untagged)').trim())
    .join(' › ');
}

/**
 * Build the drill-down tree over many (compact or full) tests.
 * tests: sorted oldest -> newest. Returns { roots, all } where each node has
 * stats, perTest series (for trend), priority and children.
 */
export function buildTree(tests) {
  const nodes = new Map();
  const n = tests.length;
  tests.forEach((t, ti) => {
    const recency = Math.pow(0.8, n - 1 - ti); // newest = 1
    for (const q0 of t.q || t.questions || []) {
      const q = { ...q0 };
      if (!q.division && q.subject && q.chapter) q.division = divisionOf(q.subject, q.chapter);
      let parent = null;
      for (let d = 0; d < LEVELS.length; d++) {
        const key = nodeKey(q, d);
        let node = nodes.get(key);
        if (!node) {
          node = {
            key,
            level: LEVELS[d],
            name: (q[LEVELS[d]] || '(untagged)').trim(),
            path: LEVELS.slice(0, d + 1).map((l) => q[l] || '(untagged)'),
            stats: emptyStats(),
            perTest: new Map(),
            children: new Map(),
            weightedLost: 0,
            testsWithErrors: new Set(),
            parent: parent ? parent.key : null,
          };
          nodes.set(key, node);
          if (parent) parent.children.set(key, node);
        }
        addQ(node.stats, q, t.marking);
        let pt = node.perTest.get(t.id);
        if (!pt) {
          pt = { testId: t.id, date: t.date, name: t.name, s: emptyStats() };
          node.perTest.set(t.id, pt);
        }
        addQ(pt.s, q, t.marking);
        const r = resultOf(q);
        if (r === 'wrong' || r === 'skipped') {
          const lost = r === 'wrong' ? (t.marking?.correct ?? 4) - (t.marking?.wrong ?? -1) : (t.marking?.correct ?? 4);
          node.weightedLost += lost * recency;
          node.testsWithErrors.add(t.id);
        }
        parent = node;
      }
    }
  });

  const all = [...nodes.values()];
  for (const node of all) {
    finalize(node.stats);
    node.series = [...node.perTest.values()].map((p) => ({ ...p, s: finalize(p.s) }));
    const repeat = Math.max(0, node.testsWithErrors.size - 1);
    node.priority = node.weightedLost * (1 + 0.35 * repeat) + 3 * node.stats.easyWrong;
    node.repeat = node.testsWithErrors.size;
    node.kids = [...node.children.values()].sort(sortNodes);
  }
  const roots = all.filter((x) => !x.parent).sort((a, b) => subjIdx(a.name) - subjIdx(b.name));
  return { roots, all };
}

function subjIdx(s) {
  const i = SUBJECT_ORDER.indexOf(s);
  return i < 0 ? 99 : i;
}

function sortNodes(a, b) {
  return b.priority - a.priority || b.stats.lost - a.stats.lost;
}

/** Top-N priority nodes at a given level (e.g. chapter or topic). */
export function topPriorities(tree, level, nTop = 5) {
  return tree.all
    .filter((x) => x.level === level && x.priority > 0 && x.name !== '(untagged)')
    .sort(sortNodes)
    .slice(0, nTop);
}

export function fmtPct(x, digits = 0) {
  return x === null || x === undefined || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(digits)}%`;
}

export function todayStr(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

/** Parse a pasted answer key into answers in order ("1-C 2-A", "1. 3", "ACDB..."). */

export function parseKeyText(text) {
  const t = text.replace(/\r/g, '').trim();
  if (!t) return [];
  // Pure letter string like "ABCDDCBA..."
  const compact = t.replace(/\s+/g, '');
  if (/^[A-Da-d]+$/.test(compact)) return compact.toUpperCase().split('');
  const out = [];
  const re = /(\d{1,3})\s*[).:\-–=]?\s*\(?\s*(bonus|[A-Da-d](?:\s*[\/,&]\s*[A-Da-d])*|-?\d+(?:\.\d+)?)\s*\)?/gi;
  let m;
  while ((m = re.exec(t))) out.push(m[2].replace(/\s+/g, '').replace(/[,&]/g, '/').toUpperCase());
  return out;
}
