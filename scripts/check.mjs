// Quick self-check: syntax of every JS file + unit tests of the shared logic.
// Run: npm run check
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (f === 'node_modules' || f.startsWith('.')) continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(f)) files.push(p);
  }
};
walk(join(root, 'public'));
walk(join(root, 'netlify'));
walk(join(root, 'scripts'));

let bad = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    bad++;
    console.error(`✗ ${f}\n${e.stderr}`);
  }
}
console.log(`syntax: ${files.length - bad}/${files.length} files OK`);

const { resultOf, testKpis, buildTree, parseKeyText, topPriorities } = await import('../public/js/shared/scoring.js');
const { normalizeChapter, canonicalSubject } = await import('../public/js/shared/taxonomy.js');

// --- scoring ---
assert.equal(resultOf({ type: 'MCQ', key: 'B', marked: 'B' }), 'correct');
assert.equal(resultOf({ type: 'MCQ', key: '2', marked: 'B' }), 'correct');
assert.equal(resultOf({ type: 'MCQ', key: 'A/C', marked: 'C' }), 'correct');
assert.equal(resultOf({ type: 'MCQ', key: 'B', marked: 'C' }), 'wrong');
assert.equal(resultOf({ type: 'MCQ', key: 'B', marked: '' }), 'skipped');
assert.equal(resultOf({ type: 'MCQ', key: '', marked: 'A' }), 'unkeyed');
assert.equal(resultOf({ type: 'MCQ', key: 'BONUS', marked: '' }), 'correct');
assert.equal(resultOf({ type: 'NUMERICAL', key: '23', marked: '23.0' }), 'correct');
assert.equal(resultOf({ type: 'NUMERICAL', key: '2.5', marked: '2.5' }), 'correct');
assert.equal(resultOf({ type: 'NUMERICAL', key: '5', marked: '7' }), 'wrong');

const q = (subject, chapter, topic, key, marked, difficulty = 'medium') => ({
  subject, chapter, topic, concept: topic + ' c', key, marked, type: 'MCQ', difficulty,
});
const t1 = {
  id: 't1', date: '2026-12-01', marking: { correct: 4, wrong: -1 },
  questions: [
    q('Physics', 'Laws of Motion', 'Friction', 'A', 'A'),
    q('Physics', 'Laws of Motion', 'Friction', 'B', 'C', 'easy'),
    q('Chemistry', 'Structure of Atom', 'Bohr Model', 'C', ''),
    q('Chemistry', 'Structure of Atom', 'Bohr Model', 'D', 'D'),
  ],
};
const k = testKpis(t1).overall;
assert.equal(k.score, 4 - 1 + 0 + 4);
assert.equal(k.max, 16);
assert.equal(k.negLost, 1);
assert.equal(k.easyWrong, 1);
assert.equal(k.accuracy, 2 / 3);
assert.equal(k.potential, 8);

const t2 = { ...t1, id: 't2', date: '2026-12-08', questions: [q('Physics', 'Laws of Motion', 'Friction', 'A', 'B')] };
const tree = buildTree([t1, t2].map((t) => ({ ...t, q: t.questions })));
const lom = tree.all.find((n) => n.level === 'chapter' && n.name === 'Laws of Motion');
assert.equal(lom.path[1], 'Mechanics', 'division filled from taxonomy');
assert.equal(lom.repeat, 2);
assert.equal(lom.series.length, 2);
assert.equal(topPriorities(tree, 'chapter', 1)[0].name, 'Laws of Motion');
assert.deepEqual(tree.roots.map((r) => r.name), ['Physics', 'Chemistry']);

// --- key parsing ---
assert.deepEqual(parseKeyText('1-C 2-A 3. (4) 4) B'), ['C', 'A', '4', 'B']);
assert.deepEqual(parseKeyText('ABCD DCBA'), ['A', 'B', 'C', 'D', 'D', 'C', 'B', 'A']);
assert.deepEqual(parseKeyText('1. 23\n2. 50\n3. bonus'), ['23', '50', 'BONUS']);
assert.deepEqual(parseKeyText('7 - A,C'), ['A/C']);

// --- taxonomy ---
assert.equal(canonicalSubject('CHEMISTRY'), 'Chemistry');
assert.equal(canonicalSubject('Zoology'), 'Biology');
assert.equal(normalizeChapter('Mole concept', 'Chemistry').chapter, 'Some Basic Concepts of Chemistry (Mole Concept)');
assert.equal(normalizeChapter('Circular Motion', 'Physics').chapter, 'Motion in a Plane');
assert.equal(normalizeChapter('chemical bonding', 'Chemistry').division, 'Inorganic Chemistry');
assert.equal(normalizeChapter('Laws of Motion', 'Physics').division, 'Mechanics');
assert.equal(normalizeChapter('Human Reproduction', 'Biology').division, 'Reproduction');

// --- spaced repetition (srs.js has no DOM dependency) ---
const { schedule, buildQueue } = await import('../public/js/srs.js');
const card = { id: 'x', ease: 2.5, reps: 0, interval: 0 };
const ivs = [];
for (let i = 0; i < 5; i++) ivs.push(schedule(card, 2).interval);
assert.deepEqual(ivs.slice(0, 3), [1, 3, 8]);
assert.ok(ivs[4] > ivs[3]);
schedule(card, 0);
assert.equal(card.interval, 0);
assert.equal(card.lapses, 1);
const queue = buildQueue(
  [{ id: 'n1', created: '2026-01-01' }, { id: 'n2', created: '2026-01-02' }],
  { dailyNewCards: 1, dailyReviewCards: 10 },
);
assert.equal(queue.length, 1);

console.log('unit tests: all passed');
if (bad) process.exit(1);
