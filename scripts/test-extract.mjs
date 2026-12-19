// Try the AI page reader on local photos, without deploying.
// 1) Put GEMINI_API_KEY in a .env file in the project folder (see .env.example)
// 2) node scripts/test-extract.mjs "C:\path\page1.jpg" "C:\path\page2.jpg" ...   (pages in order)
// Prints what the AI read (question, chapter, detected mark, confidence) and saves full JSON in scripts/out/.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateJSON, currentModel } from '../netlify/lib/ai.mjs';
import { PAGE_SCHEMA, pageSystem, pageUserText } from '../netlify/lib/prompts.mjs';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);
if (!process.env.GEMINI_API_KEY && !process.env.NVIDIA_API_KEY) {
  console.error('No AI key: put GEMINI_API_KEY and/or NVIDIA_API_KEY in .env (see .env.example).');
  process.exit(1);
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node scripts/test-extract.mjs page1.jpg page2.jpg ...');
  process.exit(1);
}
const subjects = (process.env.SUBJECTS || 'Physics,Chemistry,Biology').split(',');
const system = pageSystem({ subjects, answerMarksOnPaper: true, knownTopics: '' });
const outDir = fileURLToPath(new URL('./out/', import.meta.url));
mkdirSync(outDir, { recursive: true });

let prev = null;
const all = [];
for (let i = 0; i < files.length; i++) {
  const t0 = Date.now();
  const lastQ = prev?.questions?.[prev.questions.length - 1];
  const context = prev ? { ...prev.endState, lastIncomplete: !!lastQ?.incomplete } : null;
  const res = await generateJSON({
    system,
    parts: [
      { text: pageUserText({ pageNo: i + 1, totalPages: files.length, context, subjects }) },
      { inlineData: { mimeType: 'image/jpeg', data: readFileSync(files[i]).toString('base64') } },
    ],
    schema: PAGE_SCHEMA,
  });
  prev = res;
  all.push(res);
  console.log(`\n=== Page ${i + 1} (${((Date.now() - t0) / 1000).toFixed(1)}s, model ${currentModel()}) ${res.pageHeader || ''}`);
  for (const q of res.questions) {
    const flag = q.markConfidence !== 'high' || q.markNote ? ' ⚠' : '';
    console.log(
      `${q.subject.slice(0, 4)} S${q.section} Q${String(q.qno).padEnd(3)} ${q.type.padEnd(9)} mark=${(q.markedAnswer || '-').padEnd(4)} ${q.markConfidence.padEnd(6)}${flag} | ${q.chapter} › ${q.topic} | ${q.markNote || ''}`,
    );
  }
}
const out = `${outDir}extract-${Date.now()}.json`;
writeFileSync(out, JSON.stringify(all, null, 2));
console.log(`\nFull output: ${out}`);
