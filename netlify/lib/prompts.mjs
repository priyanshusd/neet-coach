import { taxonomyPrompt, ERROR_PATTERNS, MISTAKE_TYPES, SKIP_REASONS } from '../../public/js/shared/taxonomy.js';

const S = (description) => ({ type: 'STRING', description });

// ---------------- page extraction ----------------

export const PAGE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    pageHeader: S('Any subject/section header text printed on this page, else empty'),
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          qno: { type: 'INTEGER', description: 'Question number as printed (or inferred if cut off)' },
          subject: S('Physics | Chemistry | Biology | Mathematics'),
          section: S('Section label, e.g. "I", "II", "A", "B". Use "A" if the paper has no sections.'),
          type: { type: 'STRING', enum: ['MCQ', 'NUMERICAL'] },
          continued: { type: 'BOOLEAN', description: 'True if this question started on the previous page' },
          incomplete: { type: 'BOOLEAN', description: 'True if the question continues on the next page' },
          text: S('Full question text. Math/chemistry in LaTeX inside $...$'),
          options: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Exactly the option texts A..D in order (no "(A)" prefix). Empty for NUMERICAL.' },
          diagram: S('One-line description of any figure/graph needed to solve it, else empty'),
          division: S('Division from the taxonomy'),
          chapter: S('EXACT chapter name from the taxonomy'),
          topic: S('Sub-topic within the chapter, short Title Case'),
          concept: S('The specific concept, law or formula being tested, short'),
          formula: S('Key formula in LaTeX (inside $...$) if the question needs one, else empty'),
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
          markedAnswer: S('Student answer: A/B/C/D for MCQ, the number for NUMERICAL, empty if none'),
          markConfidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          markNote: S('Short note when the mark is unclear, e.g. "B and C both ticked". Else empty'),
        },
        required: [
          'qno', 'subject', 'section', 'type', 'text', 'options', 'division', 'chapter',
          'topic', 'concept', 'difficulty', 'markedAnswer', 'markConfidence',
        ],
      },
    },
    endState: {
      type: 'OBJECT',
      properties: {
        subject: S('Subject in force at the bottom of this page'),
        section: S('Section in force at the bottom of this page'),
        sectionType: { type: 'STRING', enum: ['MCQ', 'NUMERICAL'] },
        lastQno: { type: 'INTEGER' },
      },
      required: ['subject', 'section', 'sectionType', 'lastQno'],
    },
  },
  required: ['questions', 'endState'],
};

export function pageSystem({ subjects, answerMarksOnPaper, knownTopics }) {
  return `You digitise Indian competitive-exam papers (NEET / JEE pattern) from phone photos, for a student's personal analysis app.

You get ONE photo of ONE printed page. Any handwriting is the student's.

1. TRANSCRIBE every question whose number or text appears on this page, in order.
   - Question numbers usually restart per subject and per section (e.g. Section-I 1-20 MCQ, Section-II 1-5 numerical). Use printed headers ("PART-2 : CHEMISTRY", "SECTION-II", "Numerical Value") to set subject/section/type. If there is no header, continue from the previous-page context given below.
   - If the page starts with text/options whose question number is not visible, it is the continuation of the previous page's last question (same qno, continued=true) if that question was marked incomplete, otherwise it is lastQno+1.
   - Write math and chemistry in LaTeX inside $...$ (e.g. $\\frac{1}{2}mv^2$, $\\mathrm{H_2SO_4}$, $\\mathrm{Cr_2O_7^{2-}}$). Keep text faithful; do not solve.
   - For figures, add a one-line description in "diagram" with the numbers/labels needed to solve it.
   - Ignore printed footers, codes, page numbers and "Space for Rough Work".

2. CLASSIFY each question using ONLY these chapters (copy the chapter name exactly; pick the closest one):
${taxonomyPrompt(subjects)}
   "topic" = a sub-topic inside the chapter (e.g. "Projectile Motion", "Hybridisation", "Bohr Model"). ${knownTopics ? 'Re-use one of these existing topic names when it fits:\n   ' + knownTopics : ''}
   "concept" = the exact idea/law/formula tested (e.g. "Range of projectile on level ground", "VSEPR: lone pairs reduce bond angle").
   "difficulty" relative to NEET level.

3. ${
    answerMarksOnPaper
      ? `DETECT THE STUDENT'S ANSWER for each question ("markedAnswer").
   - MCQ: the student marks an option with a tick, slash, cross, circle, underline, or a short dash/hook drawn on or just before the option label "(A)". Return the letter.
   - NUMERICAL: the answer is a number written in the blank, circled, or boxed next to the question (often at the end of the question line). Return just the number.
     Read handwritten digits carefully: 7/9/1/4 and 3/5/8/2 are easily confused, and a circle drawn around a digit can merge with it.
     Cross-check with the student's rough work for that question if visible (e.g. a calculation ending "= 7"). If the rough-work result and the circled digit seem to differ, return the circled digit as you best read it, set markConfidence "low" and put both values in markNote.
   - Calculations in margins or rough-work areas are NOT answers (only a cross-check). Ticks on molecules/words inside the question text are working, not answers.
   - Before saying "high" for an MCQ, look at ALL four option labels: marks are often small and drawn on the bracket "(B" itself. If more than one option label carries any tick/slash/hook, it is NOT high: return the one that looks like the final choice (darker/clearer/later), set markConfidence "low" and say which ones in markNote.
   - If nothing is marked, return "" with markConfidence "high".
   - Use "medium" when a mark is faint or slightly ambiguous.`
      : `The student's answers are on a separate OMR sheet, so return markedAnswer "" and markConfidence "high" for every question.`
  }

Return JSON only, following the schema.`;
}

export function pageUserText({ pageNo, totalPages, context, subjects }) {
  const ctx = context
    ? `Previous-page context: subject=${context.subject}, section=${context.section}, sectionType=${context.sectionType}, lastQno=${context.lastQno}${context.lastIncomplete ? ' (last question continues onto this page)' : ''}.`
    : `This is the first page. Subjects in this paper, in order: ${subjects.join(', ')}.`;
  return `Page ${pageNo} of ${totalPages}. ${ctx}`;
}

// ---------------- OMR + answer key ----------------

export const ANSWERS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    answers: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          i: { type: 'INTEGER', description: 'Row number from the question list' },
          answer: S('A/B/C/D, a number for numerical, "BONUS" if dropped, "A/C" if multiple are correct, "" if blank'),
          confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          note: S('Short note if unclear, else empty'),
        },
        required: ['i', 'answer', 'confidence'],
      },
    },
  },
  required: ['answers'],
};

function questionList(questions) {
  return questions
    .map((q, i) => `${i + 1}. ${q.subject} | Section ${q.section} | Q${q.qno} | ${q.type}`)
    .join('\n');
}

export function omrSystem(questions) {
  return `You read a student's filled OMR answer sheet from photos.
Bubbles: a filled/darkened bubble is the answer. Options may be labelled A-D or 1-4; return A/B/C/D (1=A, 2=B, 3=C, 4=D). Numerical answers may be written in boxes - return the number.
If two bubbles are filled or a bubble is half-filled, return your best guess with confidence "low" and a note. Blank rows return "".
OMR numbering is often continuous (e.g. 1-180) while the paper numbers restart per subject/section. Map OMR rows to this question list IN ORDER (row i of the list = i-th answer position on the OMR, subject by subject, section by section):
${questionList(questions)}
Return one entry per list row. JSON only.`;
}

export function keySystem(questions) {
  return `You read an exam ANSWER KEY (photo, PDF page, or pasted text) and map it onto the question list below.
Keys may be numbered continuously (1-180) or restart per subject/section; may give options as A-D or 1-4 (1=A, 2=B, 3=C, 4=D); numerical answers are numbers. Use subject/section headings in the key when present; otherwise map in order.
"Bonus"/"dropped" questions -> "BONUS". If more than one option is correct, join them like "A/C".
Question list:
${questionList(questions)}
Return one entry per list row (use "" if the key has no answer for it). JSON only.`;
}

// ---------------- analysis + memory cards ----------------

export const ANALYZE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: S('The question id given'),
          solution: S('Brief correct solution, 2-6 short steps, LaTeX in $...$'),
          whyWrong: S('One or two sentences on the most likely reason the student got it wrong / skipped it'),
          errorPattern: { type: 'STRING', enum: ERROR_PATTERNS },
          errorDetail: S('Specific, short: e.g. "Took mg cos37 instead of mg sin37 along incline"'),
          suggestedMistake: { type: 'STRING', enum: [...MISTAKE_TYPES, ...SKIP_REASONS].map((m) => m.id) },
          cards: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                type: { type: 'STRING', enum: ['formula', 'concept', 'trap', 'fact'] },
                front: S('Question side: short, specific, testable recall prompt'),
                back: S('Answer side: crisp answer, formula in LaTeX $...$, max ~40 words'),
              },
              required: ['type', 'front', 'back'],
            },
          },
        },
        required: ['id', 'solution', 'whyWrong', 'errorPattern', 'errorDetail', 'suggestedMistake', 'cards'],
      },
    },
  },
  required: ['items'],
};

export const ANALYZE_SYSTEM = `You are a top NEET coach. For each question the student got wrong or skipped, you diagnose the error and write spaced-repetition memory cards that fix the underlying gap (not the specific numbers of this question).

Rules for cards (1-3 per question):
- "formula": front asks for the formula/relation in words; back gives it in LaTeX with what each symbol means and the condition where it applies.
- "concept": front asks a why/what/which question about the concept; back answers crisply.
- "trap": front describes the trap situation; back states the correct handling (use this for silly/sign/misread errors).
- "fact": NCERT-line facts (especially Biology and Inorganic Chemistry): front is a fill-in or direct question; back is the exact fact.
- Cards must stand alone (no "in this question", no option letters). Each card tests ONE thing. Back <= 40 words.
- Use the answer key as ground truth. If the key looks doubtful, still explain the keyed answer but mention the doubt in whyWrong.
- If the student tagged a mistake type, trust it when choosing errorPattern and suggestedMistake.
Return JSON only.`;

export function analyzeUserText(items) {
  return items
    .map(
      (q) => `### id: ${q.id}
Subject: ${q.subject} > ${q.division} > ${q.chapter} > ${q.topic} > ${q.concept}
Type: ${q.type}
Question: ${q.text}
${q.options?.length ? q.options.map((o, i) => `(${'ABCD'[i]}) ${o}`).join('\n') : ''}
${q.diagram ? 'Figure: ' + q.diagram : ''}
Correct answer (key): ${q.key}
Student answer: ${q.marked || '(skipped)'}
Student's own mistake tag: ${q.mistake || '(none)'}`,
    )
    .join('\n\n');
}

// ---------------- weekly plan ----------------

export const PLAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: S('One-sentence status vs the 650+ target'),
    gap: S('2-4 sentences: where the marks to reach 650+ will come from'),
    days: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          day: S('Day 1..7 label, e.g. "Day 1"'),
          focus: S('Main focus of the day'),
          tasks: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['day', 'focus', 'tasks'],
      },
    },
    habits: { type: 'ARRAY', items: { type: 'STRING' }, description: '3-5 exam-technique habits to fix recurring mistakes' },
  },
  required: ['headline', 'gap', 'days', 'habits'],
};

export const PLAN_SYSTEM = `You are an expert NEET mentor building a realistic 7-day improvement plan for one student targeting AT LEAST 650/720.
Base it strictly on the data provided (scores, weakest areas by marks lost, recurring error patterns, mistake types).
Each day: 3-5 concrete tasks (e.g. "Re-derive and practise 15 PYQs on Projectile Motion", "Revise NCERT Biology Ch. 'Human Reproduction' figures + 30 cards").
Prioritise high marks-lost areas and repeated errors; include daily memory-card revision and one timed mixed practice block; keep one lighter day.
Return JSON only.`;
