import { db, getJSON, setJSON, getTest, saveTest, getCards, mergeCards, mergeMeta, newId } from './store.mjs';
import { generateJSON, AiError } from './ai.mjs';
import {
  PAGE_SCHEMA, pageSystem, pageUserText,
  ANSWERS_SCHEMA, omrSystem, keySystem,
  ANALYZE_SCHEMA, ANALYZE_SYSTEM, analyzeUserText,
  PLAN_SCHEMA, PLAN_SYSTEM,
} from './prompts.mjs';
import { normalizeChapter, canonicalSubject, divisionOf } from '../../public/js/shared/taxonomy.js';
import { resultOf, todayStr } from '../../public/js/shared/scoring.js';

function checkTime(deadline) {
  if (deadline && Date.now() > deadline - 90 * 1000) {
    throw new AiError('Paused to stay inside the 15-minute server limit. Tap Resume to continue where it stopped.', {
      retryable: true,
    });
  }
}

async function imagePart(key) {
  const buf = await db().get(key, { type: 'arrayBuffer' });
  if (!buf) throw new AiError(`Uploaded image missing (${key}). Please re-upload.`, { fatal: true });
  return { inlineData: { mimeType: 'image/jpeg', data: Buffer.from(buf).toString('base64') } };
}

async function knownTopicsText() {
  const index = await getJSON('index', { tests: [] });
  const byChapter = {};
  for (const t of index.tests) {
    for (const q of t.q || []) {
      if (!q.chapter || !q.topic) continue;
      (byChapter[q.chapter] = byChapter[q.chapter] || new Set()).add(q.topic);
    }
  }
  let out = Object.entries(byChapter)
    .map(([c, set]) => `${c}: ${[...set].slice(0, 25).join('; ')}`)
    .join('\n   ');
  if (out.length > 4000) out = out.slice(0, 4000);
  return out;
}

function cleanOption(o) {
  return String(o || '').replace(/^\s*\(?[A-Da-d1-4][).]\s*/, '').trim();
}

function normalizeQuestion(raw, page) {
  const subject = canonicalSubject(raw.subject) || raw.subject || 'Other';
  const tag = normalizeChapter(raw.chapter, subject);
  const section = String(raw.section || 'A').trim().toUpperCase().replace(/^SECTION[-\s]*/, '') || 'A';
  const type = raw.type === 'NUMERICAL' ? 'NUMERICAL' : 'MCQ';
  let marked = String(raw.markedAnswer || '').trim().toUpperCase();
  if (type === 'MCQ') marked = ({ 1: 'A', 2: 'B', 3: 'C', 4: 'D' })[marked] || marked.replace(/[^A-D]/g, '').slice(0, 1);
  return {
    id: `${subject}|${section}|${raw.qno}`,
    subject,
    section,
    qno: raw.qno,
    type,
    text: raw.text || '',
    options: type === 'MCQ' ? (raw.options || []).map(cleanOption) : [],
    diagram: raw.diagram || '',
    division: tag.division || divisionOf(subject, tag.chapter) || raw.division || '',
    chapter: tag.chapter || raw.chapter || '',
    topic: (raw.topic || '').trim(),
    concept: (raw.concept || '').trim(),
    formula: raw.formula || '',
    difficulty: ['easy', 'medium', 'hard'].includes(raw.difficulty) ? raw.difficulty : 'medium',
    marked,
    markConfidence: raw.markConfidence || 'high',
    markNote: raw.markNote || '',
    continued: !!raw.continued,
    key: '',
    mistake: '',
    page,
  };
}

const CONF = { high: 3, medium: 2, low: 1 };

function mergeQuestions(pageResults) {
  const byId = new Map();
  const order = [];
  pageResults.forEach((res, pi) => {
    for (const raw of res?.questions || []) {
      const q = normalizeQuestion(raw, pi + 1);
      const prev = byId.get(q.id);
      if (!prev) {
        byId.set(q.id, q);
        order.push(q.id);
        continue;
      }
      // Same question seen on two pages (split across a page break).
      if (q.continued && !prev.text.includes(q.text)) prev.text = `${prev.text} ${q.text}`.trim();
      else if (q.text.length > prev.text.length) prev.text = q.text;
      if (q.options.length > prev.options.length) prev.options = q.options;
      if (q.diagram && !prev.diagram) prev.diagram = q.diagram;
      if (q.marked && (!prev.marked || CONF[q.markConfidence] > CONF[prev.markConfidence])) {
        prev.marked = q.marked;
        prev.markConfidence = q.markConfidence;
        prev.markNote = q.markNote;
      }
    }
  });
  const list = order.map((id, i) => {
    const q = byId.get(id);
    delete q.continued;
    q.order = i + 1;
    return q;
  });
  return fixDefaultSections(list);
}

/**
 * Pages without a visible section header get section "A". If the same subject also has
 * roman-numbered sections (I, II…) and no "B", those "A" questions really belong to section "I".
 */
export function fixDefaultSections(list) {
  const bySubject = {};
  for (const q of list) (bySubject[q.subject] = bySubject[q.subject] || new Set()).add(q.section);
  const seen = new Set();
  const out = [];
  for (const q of list) {
    const secs = bySubject[q.subject];
    if (q.section === 'A' && !secs.has('B') && [...secs].some((s) => /^(I|II|III|IV)$/.test(s))) {
      q.section = 'I';
      q.id = `${q.subject}|I|${q.qno}`;
    }
    if (seen.has(q.id)) continue; // relabel collided with an existing question
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

function applyAnswers(questions, answers, field) {
  for (const a of answers || []) {
    const q = questions[a.i - 1];
    if (!q) continue;
    let v = String(a.answer || '').trim().toUpperCase();
    if (q.type === 'MCQ' && v !== 'BONUS') v = v.replace(/\b([1-4])\b/g, (m) => 'ABCD'[Number(m) - 1]);
    if (field === 'marked') {
      q.marked = q.type === 'MCQ' ? v.replace(/[^A-D]/g, '').slice(0, 1) : v;
      q.markConfidence = a.confidence || 'high';
      q.markNote = a.note || '';
    } else {
      q.key = v;
      q.keyNote = a.confidence === 'low' ? a.note || 'Unclear in key' : '';
    }
  }
}

// --------------------------------------------------------------------------------------------

export async function runPipeline(job, save, deadline) {
  const input = job.input;
  const test = await getTest(input.testId);
  if (!test) throw new AiError('Test not found.', { fatal: true });
  job.state = job.state || {};
  const st = job.state;
  const pages = input.paperPages || [];
  st.pages = st.pages || new Array(pages.length).fill(null);

  const knownTopics = await knownTopicsText();
  const system = pageSystem({
    subjects: input.subjects,
    answerMarksOnPaper: input.answerSource !== 'omr',
    knownTopics,
  });

  const total = pages.length + (input.omrPages?.length ? 1 : 0) + (input.keyPages?.length || input.keyText ? 1 : 0);
  let done = st.pages.filter(Boolean).length;

  for (let i = 0; i < pages.length; i++) {
    if (st.pages[i]) continue;
    checkTime(deadline);
    job.progress = { done, total, message: `Reading page ${i + 1} of ${pages.length}…` };
    await save();
    const prev = i > 0 ? st.pages[i - 1] : null;
    const lastQ = prev?.questions?.[prev.questions.length - 1];
    const context = prev
      ? { ...prev.endState, lastIncomplete: !!lastQ?.incomplete }
      : null;
    const result = await generateJSON({
      system,
      parts: [
        { text: pageUserText({ pageNo: i + 1, totalPages: pages.length, context, subjects: input.subjects }) },
        await imagePart(pages[i]),
      ],
      schema: PAGE_SCHEMA,
      deadline,
    });
    st.pages[i] = result;
    done++;
    await save();
  }

  let questions = st.merged || mergeQuestions(st.pages);
  st.merged = questions;

  if (input.omrPages?.length && !st.omrDone) {
    job.progress = { done, total, message: 'Reading the OMR sheet…' };
    await save();
    const parts = [{ text: 'OMR sheet photo(s) follow.' }];
    for (const k of input.omrPages) parts.push(await imagePart(k));
    const res = await generateJSON({ system: omrSystem(questions), parts, schema: ANSWERS_SCHEMA, deadline });
    applyAnswers(questions, res.answers, 'marked');
    st.omrDone = true;
    done++;
    await save();
  }

  if ((input.keyPages?.length || input.keyText) && !st.keyDone) {
    job.progress = { done, total, message: 'Reading the answer key…' };
    await save();
    const parts = [];
    if (input.keyText) parts.push({ text: `Answer key text:\n${input.keyText}` });
    for (const k of input.keyPages || []) parts.push(await imagePart(k));
    const res = await generateJSON({ system: keySystem(questions), parts, schema: ANSWERS_SCHEMA, deadline });
    applyAnswers(questions, res.answers, 'key');
    st.keyDone = true;
    done++;
    await save();
  }

  test.questions = questions;
  test.status = 'review';
  await saveTest(test);
  job.progress = { done: total, total, message: `Found ${questions.length} questions.` };
  job.result = { testId: test.id, count: questions.length };
}

// --------------------------------------------------------------------------------------------

export async function runKeyOnly(job, save, deadline) {
  const input = job.input;
  const test = await getTest(input.testId);
  if (!test) throw new AiError('Test not found.', { fatal: true });
  job.progress = { done: 0, total: 1, message: 'Reading the answer key…' };
  await save();
  const parts = [];
  if (input.keyText) parts.push({ text: `Answer key text:\n${input.keyText}` });
  for (const k of input.keyPages || []) parts.push(await imagePart(k));
  const res = await generateJSON({ system: keySystem(test.questions), parts, schema: ANSWERS_SCHEMA, deadline });
  applyAnswers(test.questions, res.answers, 'key');
  await saveTest(test);
  job.progress = { done: 1, total: 1, message: 'Answer key added.' };
  job.result = { testId: test.id };
}

// --------------------------------------------------------------------------------------------

const BATCH = 5;

export async function runAnalyze(job, save, deadline) {
  const input = job.input;
  const test = await getTest(input.testId);
  if (!test) throw new AiError('Test not found.', { fatal: true });

  job.state = job.state || {};
  const doneIds = new Set(job.state.doneIds || []);
  const targets = test.questions.filter((q) => {
    if (doneIds.has(q.id)) return false;
    if (input.qids?.length) return input.qids.includes(q.id);
    const r = resultOf(q);
    return (r === 'wrong' || r === 'skipped') && (input.force || !q.ai);
  });
  const total = targets.length;
  if (!total) {
    job.progress = { done: 0, total: 0, message: 'Nothing to analyse: no wrong or skipped questions with a key.' };
    job.result = { testId: test.id, cards: 0 };
    return;
  }

  let done = 0;
  let cardsMade = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    const batch = targets.slice(i, i + BATCH);
    checkTime(deadline);
    job.progress = { done, total, message: `Analysing mistakes ${done + 1}-${Math.min(done + batch.length, total)} of ${total}…` };
    await save();
    const res = await generateJSON({
      system: ANALYZE_SYSTEM,
      parts: [{ text: analyzeUserText(batch) }],
      schema: ANALYZE_SCHEMA,
      deadline,
    });

    const now = todayStr();
    const upserts = [];
    const deletes = [];
    const existing = (await getCards()).cards;
    for (const item of res.items || []) {
      const q = test.questions.find((x) => x.id === item.id);
      if (!q) continue;
      q.ai = {
        solution: item.solution,
        whyWrong: item.whyWrong,
        errorPattern: item.errorPattern,
        errorDetail: item.errorDetail,
        suggestedMistake: item.suggestedMistake,
      };
      for (const c of existing) if (c.testId === test.id && c.qid === q.id && !c.edited) deletes.push(c.id);
      for (const c of item.cards || []) {
        upserts.push({
          id: newId('c'),
          type: c.type,
          front: c.front,
          back: c.back,
          subject: q.subject,
          division: q.division,
          chapter: q.chapter,
          topic: q.topic,
          concept: q.concept,
          testId: test.id,
          qid: q.id,
          created: now,
          due: now,
          interval: 0,
          ease: 2.5,
          reps: 0,
          lapses: 0,
          last: null,
        });
      }
    }
    await mergeCards({ upserts, deletes });
    await saveTest(test);
    cardsMade += upserts.length;
    done += batch.length;
    for (const q of batch) doneIds.add(q.id);
    job.state.doneIds = [...doneIds];
    job.progress = { done, total, message: `Analysed ${done} of ${total}. ${cardsMade} cards so far.` };
    await save();
  }
  test.analyzedAt = new Date().toISOString();
  await saveTest(test);
  job.result = { testId: test.id, cards: cardsMade };
}

// --------------------------------------------------------------------------------------------

export async function runPlan(job, save, deadline) {
  job.progress = { done: 0, total: 1, message: 'Building your 7-day plan…' };
  await save();
  const res = await generateJSON({
    system: PLAN_SYSTEM,
    parts: [{ text: job.input.summary }],
    schema: PLAN_SCHEMA,
    deadline,
  });
  const plan = { ...res, createdAt: new Date().toISOString() };
  await mergeMeta({ plan });
  job.progress = { done: 1, total: 1, message: 'Plan ready.' };
  job.result = { plan };
}

export const RUNNERS = {
  pipeline: runPipeline,
  key: runKeyOnly,
  analyze: runAnalyze,
  plan: runPlan,
};

export { setJSON };
