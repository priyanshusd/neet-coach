import { api, runJob } from '../api.js';
import { getTest, saveTest, refreshAll } from '../state.js';
import { esc, toast, $, $$, modal, confirmBox, typeset, subjDot, resultPill, errorHtml } from '../ui.js';
import { resultOf, testKpis, normAnswer, parseKeyText } from '../shared/scoring.js';
import { SUBJECTS, SUBJECT_ORDER, MISTAKE_TYPES, SKIP_REASONS, divisionOf, normalizeChapter } from '../shared/taxonomy.js';

const isFlagged = (q) => q.markConfidence === 'low' || q.markConfidence === 'medium' || !!q.markNote || !!q.keyNote;

export async function render(main, { args }) {
  const test = await getTest(args[0], { fresh: true });
  let filter = 'all';
  let dirty = false;

  const draw = () => {
    const k = testKpis(test).overall;
    const flagged = test.questions.filter(isFlagged).length;
    const unkeyed = test.questions.filter((q) => !normAnswer(q.key)).length;
    const list = test.questions.filter((q) => {
      const r = resultOf(q);
      if (filter === 'flag') return isFlagged(q);
      if (filter === 'wrong') return r === 'wrong';
      if (filter === 'skipped') return r === 'skipped';
      if (filter === 'nokey') return r === 'unkeyed';
      return true;
    });

    let html = '';
    let lastGroup = '';
    for (const q of list) {
      const g = `${q.subject} · Section ${q.section}`;
      if (g !== lastGroup) {
        html += `<h3 style="margin:16px 0 8px" class="row">${subjDot(q.subject)} ${esc(g)}</h3>`;
        lastGroup = g;
      }
      html += rowHtml(q);
    }

    main.innerHTML = `
      <div class="page-head">
        <div><h1>Review: ${esc(test.name)}</h1>
        <p class="muted">Check what the AI read. Tap the right option if it misread your mark. Yellow rows need a look.</p></div>
      </div>
      <div class="card flat">
        <div class="row between">
          <div class="row">
            <span class="pill">${test.questions.length} questions</span>
            <span class="pill warn">⚠ ${flagged} to check</span>
            <span class="pill ${unkeyed ? 'bad' : 'good'}">${unkeyed ? `${unkeyed} without key` : '✓ key complete'}</span>
          </div>
          <div class="row">
            <button class="btn small" data-act="paste-key">📋 Paste key</button>
            <button class="btn small" data-act="photo-key">📷 Key photo</button>
            <button class="btn small" data-act="add-q">＋ Questions</button>
          </div>
        </div>
        <div class="seg" style="margin-top:10px">
          ${[['all', 'All'], ['flag', '⚠ Check'], ['wrong', 'Wrong'], ['skipped', 'Skipped'], ['nokey', 'No key']]
            .map(([v, l]) => `<button data-filter="${v}" class="${filter === v ? 'on' : ''}">${l}</button>`)
            .join('')}
        </div>
      </div>
      <div id="qlist">${html || '<div class="empty">Nothing here.</div>'}</div>
      <div class="sticky-actions" id="bar">
        <div class="grow" style="flex:1;min-width:140px">
          <b class="num">${k.score}/${k.max}</b> <span class="tiny">✓${k.correct} ✗${k.wrong} –${k.skipped}${k.unkeyed ? ` ?${k.unkeyed}` : ''}</span>
        </div>
        <button class="btn small" data-act="save">💾 Save</button>
        <button class="btn small primary" data-act="finish">✅ Save & analyse</button>
      </div>`;
    typeset($('#qlist', main));
  };

  const redrawRow = (q) => {
    const el = $(`[data-row="${CSS.escape(q.id)}"]`, main);
    if (!el) return draw();
    el.outerHTML = rowHtml(q, true);
    const fresh = $(`[data-row="${CSS.escape(q.id)}"]`, main);
    typeset(fresh);
    const k = testKpis(test).overall;
    $('#bar .grow', main).innerHTML = `<b class="num">${k.score}/${k.max}</b> <span class="tiny">✓${k.correct} ✗${k.wrong} –${k.skipped}${k.unkeyed ? ` ?${k.unkeyed}` : ''}</span>`;
  };

  const find = (id) => test.questions.find((q) => q.id === id);

  const onClick = async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) {
      filter = f.dataset.filter;
      return draw();
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const q = b.dataset.q ? find(b.dataset.q) : null;
    const act = b.dataset.act;

    if (act === 'mark' || act === 'key') {
      const field = act === 'mark' ? 'marked' : 'key';
      q[field] = q[field] === b.dataset.v ? '' : b.dataset.v;
      if (field === 'marked') {
        q.markConfidence = 'high';
        q.markNote = '';
      } else q.keyNote = '';
      if (resultOf(q) === 'correct') q.mistake = '';
      dirty = true;
      return redrawRow(q);
    }
    if (act === 'tag') {
      q.mistake = q.mistake === b.dataset.v ? '' : b.dataset.v;
      dirty = true;
      return redrawRow(q);
    }
    if (act === 'ok') {
      q.markConfidence = 'high';
      q.markNote = '';
      q.keyNote = '';
      dirty = true;
      return redrawRow(q);
    }
    if (act === 'expand') {
      $(`[data-row="${CSS.escape(q.id)}"] .qtext`, main)?.classList.toggle('clamp');
      return;
    }
    if (act === 'page') return showPage(test, q.page);
    if (act === 'del-q') {
      if (!(await confirmBox(`Remove ${q.subject} Q${q.qno} from this test?`, { ok: 'Remove', danger: true }))) return;
      test.questions = test.questions.filter((x) => x !== q);
      dirty = true;
      return draw();
    }
    if (act === 'paste-key') return pasteKey(test, () => ((dirty = true), draw()));
    if (act === 'photo-key') return photoKey(test, main, async () => {
      const fresh = await getTest(test.id, { fresh: true });
      Object.assign(test, fresh);
      draw();
    });
    if (act === 'add-q') return addQuestions(test, () => ((dirty = true), draw()));
    if (act === 'save') {
      await persist('review');
      toast('Saved');
    }
    if (act === 'finish') return finishReview();
  };

  const onChange = (e) => {
    const el = e.target;
    const q = el.dataset.q ? find(el.dataset.q) : null;
    if (!q) return;
    const field = el.dataset.field;
    if (field === 'marked-num' || field === 'key-num') {
      q[field === 'marked-num' ? 'marked' : 'key'] = el.value.trim();
      if (field === 'marked-num') {
        q.markConfidence = 'high';
        q.markNote = '';
      }
    } else if (field === 'chapter') {
      q.chapter = el.value;
      q.division = divisionOf(q.subject, q.chapter);
    } else if (field === 'subject') {
      q.subject = el.value;
      const n = normalizeChapter(q.chapter, q.subject);
      q.chapter = n.chapter;
      q.division = n.division;
    } else if (field === 'type') {
      q.type = el.value;
      q.marked = '';
      q.key = '';
    } else if (field) {
      q[field] = el.value;
    }
    dirty = true;
    redrawRow(q);
  };

  async function persist(status) {
    test.status = status;
    await saveTest(test);
    dirty = false;
  }

  async function finishReview() {
    const k = testKpis(test).overall;
    if (k.unkeyed) {
      const go = await confirmBox(`${k.unkeyed} question(s) have no answer key, so they won't be scored. Continue anyway?`, { ok: 'Continue' });
      if (!go) return;
    }
    const bar = $('#bar', main);
    bar.innerHTML = `<span class="spinner"></span> <b>Saving…</b>`;
    try {
      await persist('reviewed');
      const toAnalyse = test.questions.filter((q) => ['wrong', 'skipped'].includes(resultOf(q)) && !q.ai).length;
      if (!toAnalyse) {
        location.hash = `#/test/${test.id}`;
        return;
      }
      bar.innerHTML = `<span class="spinner"></span> <b>Analysing ${toAnalyse} mistakes & making memory cards…</b>`;
      const job = await runJob('analyze', { testId: test.id }, (j) => {
        bar.innerHTML = `<span class="spinner"></span> <b>${esc(j.progress?.message || 'Working…')}</b> <a class="btn small" href="#/test/${test.id}">See report now</a>`;
      });
      await refreshAll();
      await getTest(test.id, { fresh: true });
      if (job.status !== 'done') toast(job.error || 'Analysis paused. Use "Analyse mistakes" on the report to resume.', { error: true, ms: 6000 });
      else toast(`Done: ${job.result?.cards || 0} memory cards created`);
      location.hash = `#/test/${test.id}`;
    } catch (e) {
      bar.innerHTML = errorHtml(e);
    }
  }

  main.addEventListener('click', onClick);
  main.addEventListener('change', onChange);
  draw();

  const beforeUnload = (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforeUnload);
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    if (dirty) saveTest(test).then(() => toast('Review changes saved'));
  };
}

function chips(q, act, current) {
  const v = normAnswer(current);
  const isKey = act === 'key';
  if (q.type === 'NUMERICAL') {
    return `<input class="numin" inputmode="decimal" data-q="${esc(q.id)}" data-field="${isKey ? 'key-num' : 'marked-num'}" value="${esc(current || '')}" placeholder="${isKey ? 'key' : 'blank'}" />${
      isKey ? `<button class="chip key ${v === 'BONUS' ? 'on' : ''}" data-act="key" data-q="${esc(q.id)}" data-v="BONUS" style="min-width:60px">Bonus</button>` : ''
    }`;
  }
  const keys = isKey ? v.split('/') : [v];
  return (
    ['A', 'B', 'C', 'D']
      .map((o) => `<button class="chip ${isKey ? 'key' : ''} ${keys.includes(o) ? 'on' : ''}" data-act="${act}" data-q="${esc(q.id)}" data-v="${o}">${o}</button>`)
      .join('') +
    (isKey ? `<button class="chip key ${v === 'BONUS' ? 'on' : ''}" data-act="key" data-q="${esc(q.id)}" data-v="BONUS" style="min-width:60px">Bonus</button>` : '')
  );
}

function chapterSelect(q) {
  const subj = SUBJECTS[q.subject];
  if (!subj) return `<input data-q="${esc(q.id)}" data-field="chapter" value="${esc(q.chapter)}" />`;
  const known = Object.values(subj).flat().includes(q.chapter);
  return `<select data-q="${esc(q.id)}" data-field="chapter">
    ${known ? '' : `<option selected>${esc(q.chapter || '(choose)')}</option>`}
    ${Object.entries(subj)
      .map(([d, chs]) => `<optgroup label="${esc(d)}">${chs.map((c) => `<option ${c === q.chapter ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>`)
      .join('')}
  </select>`;
}

function rowHtml(q) {
  const r = resultOf(q);
  const flag = isFlagged(q);
  const tags = r === 'wrong' ? MISTAKE_TYPES : r === 'skipped' ? SKIP_REASONS : [];
  return `
  <div class="qrow ${flag ? 'flag' : ''} res-${r}" data-row="${esc(q.id)}">
    <div class="qhead">
      <span class="qno">Q${esc(q.qno)}</span>
      ${resultPill(r)}
      <span class="pill">${esc(q.chapter || 'untagged')}</span>
      ${q.difficulty === 'easy' ? '<span class="pill accent">easy</span>' : ''}
      ${q.type === 'NUMERICAL' ? '<span class="pill">numerical</span>' : ''}
      ${flag ? `<span class="pill warn">⚠ ${esc(q.markNote || q.keyNote || 'Unclear mark')}</span><button class="btn small" data-act="ok" data-q="${esc(q.id)}">Looks right</button>` : ''}
    </div>
    <div class="qtext clamp" data-act="expand" data-q="${esc(q.id)}">${esc(q.text)}${
      q.options?.length ? `<ul class="opts">${q.options.map((o, i) => `<li><b>(${'ABCD'[i]})</b> ${esc(o)}</li>`).join('')}</ul>` : ''
    }${q.diagram ? `<div class="tiny">🖼 ${esc(q.diagram)}</div>` : ''}</div>
    <div class="ansline"><span class="lab">Yours</span>${chips(q, 'mark', q.marked)}</div>
    <div class="ansline"><span class="lab">Key</span>${chips(q, 'key', q.key)}</div>
    ${
      tags.length
        ? `<div class="tagline"><span class="tiny" style="align-self:center">${r === 'wrong' ? 'Why wrong?' : 'Why skipped?'}</span>${tags
            .map((t) => `<button class="tag ${q.mistake === t.id ? 'on' : ''} ${r === 'skipped' ? 'skip' : ''}" data-act="tag" data-q="${esc(q.id)}" data-v="${t.id}">${t.label}</button>`)
            .join('')}</div>`
        : ''
    }
    <details class="more"><summary>Edit tags / view photo</summary>
      <div class="edit-grid">
        <label class="field"><span>Subject</span><select data-q="${esc(q.id)}" data-field="subject">${SUBJECT_ORDER.map((s) => `<option ${s === q.subject ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field"><span>Chapter ${q.division ? `(${esc(q.division)})` : ''}</span>${chapterSelect(q)}</label>
        <label class="field"><span>Topic</span><input data-q="${esc(q.id)}" data-field="topic" value="${esc(q.topic)}" /></label>
        <label class="field"><span>Concept / formula</span><input data-q="${esc(q.id)}" data-field="concept" value="${esc(q.concept)}" /></label>
        <label class="field"><span>Difficulty</span><select data-q="${esc(q.id)}" data-field="difficulty">${['easy', 'medium', 'hard'].map((d) => `<option ${d === q.difficulty ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="field"><span>Type</span><select data-q="${esc(q.id)}" data-field="type"><option ${q.type === 'MCQ' ? 'selected' : ''}>MCQ</option><option ${q.type === 'NUMERICAL' ? 'selected' : ''}>NUMERICAL</option></select></label>
      </div>
      <div class="row">${q.page ? `<button class="btn small" data-act="page" data-q="${esc(q.id)}">🖼 View page ${q.page} photo</button>` : ''}<button class="btn small danger" data-act="del-q" data-q="${esc(q.id)}">Remove question</button></div>
    </details>
  </div>`;
}

async function showPage(test, page) {
  const res = await api(`/api/images?testId=${test.id}`);
  const key = (res.keys || []).filter((k) => k.includes('/paper/')).sort()[page - 1];
  if (!key) return toast('Photo not found', { error: true });
  const blob = await (await api(`/api/image?key=${encodeURIComponent(key)}`, { raw: true })).blob();
  const url = URL.createObjectURL(blob);
  await modal(`<div class="row between" style="margin-bottom:8px"><b>Page ${page}</b><button class="btn small" data-close="x">Close</button></div><img src="${url}" style="width:100%;border-radius:8px" alt="page photo" />`);
  URL.revokeObjectURL(url);
}

// ---------- paste key (parsed locally, mapped in order) ----------

async function pasteKey(test, done) {
  const subjects = [...new Set(test.questions.map((q) => q.subject))];
  await modal(
    `<h2>Paste answer key</h2>
    <p class="tiny">Any format: "1-C 2-A …", "1. 3  2. 1 …" (1=A … 4=D), or "ACDB…". Answers are applied in question order (section by section).</p>
    <label class="field"><span>Apply to</span><select id="pk-scope"><option value="">All questions (${test.questions.length})</option>${subjects
      .map((s) => `<option>${esc(s)}</option>`)
      .join('')}</select></label>
    <textarea id="pk-text" style="min-height:160px"></textarea>
    <p class="tiny" id="pk-info"></p>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close="x">Cancel</button><button class="btn primary" id="pk-apply">Apply</button></div>`,
    {
      onMount: (el, close) => {
        const info = $('#pk-info', el);
        const upd = () => {
          const ans = parseKeyText($('#pk-text', el).value);
          const scope = $('#pk-scope', el).value;
          const n = test.questions.filter((q) => !scope || q.subject === scope).length;
          info.textContent = ans.length ? `Found ${ans.length} answers for ${n} questions${ans.length !== n ? ' — counts differ, check the order!' : ' ✓'}` : '';
        };
        $('#pk-text', el).addEventListener('input', upd);
        $('#pk-scope', el).addEventListener('change', upd);
        $('#pk-apply', el).addEventListener('click', () => {
          const ans = parseKeyText($('#pk-text', el).value);
          const scope = $('#pk-scope', el).value;
          const qs = test.questions.filter((q) => !scope || q.subject === scope);
          qs.forEach((q, i) => {
            if (ans[i] === undefined) return;
            let a = ans[i];
            if (q.type === 'MCQ' && /^[1-4](\/[1-4])*$/.test(a)) a = a.split('/').map((d) => 'ABCD'[Number(d) - 1]).join('/');
            q.key = a;
            q.keyNote = '';
          });
          close('ok');
          done();
          toast(`Key applied to ${Math.min(ans.length, qs.length)} questions`);
        });
      },
    },
  );
}

async function photoKey(test, main, done) {
  const { filesToPages } = await import('../images.js');
  await modal(
    `<h2>Answer key from photo / PDF</h2>
     <p class="tiny">The AI maps the key onto these ${test.questions.length} questions.</p>
     <label class="btn primary block">Choose photo / PDF<input type="file" id="kp" accept="image/*,application/pdf" multiple hidden /></label>
     <p class="tiny" id="kp-status" style="margin-top:8px"></p>
     <div class="row" style="justify-content:flex-end"><button class="btn" data-close="x">Close</button></div>`,
    {
      onMount: (el, close) => {
        $('#kp', el).addEventListener('change', async (e) => {
          const st = $('#kp-status', el);
          try {
            const pages = await filesToPages(e.target.files, (m) => (st.textContent = m));
            const keys = [];
            for (let i = 0; i < pages.length; i++) {
              st.textContent = `Uploading ${i + 1}/${pages.length}…`;
              const { key } = await api(`/api/upload?testId=${test.id}&kind=key&n=${i}`, { method: 'POST', body: pages[i].blob });
              keys.push(key);
            }
            await saveTest(test); // make sure current edits are saved before the server updates keys
            const job = await runJob('key', { testId: test.id, keyPages: keys }, (j) => (st.textContent = j.progress?.message || 'Working…'));
            if (job.status !== 'done') throw new Error(job.error || 'Could not read the key');
            close('ok');
            toast('Answer key added');
            done();
          } catch (err) {
            st.textContent = `⚠️ ${err.message}`;
          }
        });
      },
    },
  );
}

async function addQuestions(test, done) {
  const subjects = test.subjects?.length ? test.subjects : SUBJECT_ORDER;
  await modal(
    `<h2>Add questions manually</h2>
     <p class="tiny">For pages the AI missed, or to enter a test by hand.</p>
     <div class="edit-grid">
       <label class="field"><span>Subject</span><select id="aq-s">${subjects.map((s) => `<option>${s}</option>`).join('')}</select></label>
       <label class="field"><span>Section</span><input id="aq-sec" value="A" /></label>
       <label class="field"><span>From Q no.</span><input id="aq-from" type="number" value="1" /></label>
       <label class="field"><span>To Q no.</span><input id="aq-to" type="number" value="45" /></label>
       <label class="field"><span>Type</span><select id="aq-t"><option>MCQ</option><option>NUMERICAL</option></select></label>
     </div>
     <div class="row" style="justify-content:flex-end"><button class="btn" data-close="x">Cancel</button><button class="btn primary" id="aq-go">Add</button></div>`,
    {
      onMount: (el, close) => {
        $('#aq-go', el).addEventListener('click', () => {
          const subject = $('#aq-s', el).value;
          const section = $('#aq-sec', el).value.trim().toUpperCase() || 'A';
          const from = Number($('#aq-from', el).value);
          const to = Number($('#aq-to', el).value);
          const type = $('#aq-t', el).value;
          let added = 0;
          for (let n = from; n <= to; n++) {
            const id = `${subject}|${section}|${n}`;
            if (test.questions.some((q) => q.id === id)) continue;
            test.questions.push({
              id, subject, section, qno: n, type, text: '', options: [], diagram: '',
              division: '', chapter: '', topic: '', concept: '', formula: '', difficulty: 'medium',
              marked: '', markConfidence: 'high', markNote: '', key: '', mistake: '', page: 0,
            });
            added++;
          }
          test.questions.sort((a, b) => SUBJECT_ORDER.indexOf(a.subject) - SUBJECT_ORDER.indexOf(b.subject) || a.section.localeCompare(b.section) || a.qno - b.qno);
          if (test.status === 'draft') test.status = 'review';
          close('ok');
          done();
          toast(`Added ${added} questions`);
        });
      },
    },
  );
}
