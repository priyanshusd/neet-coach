import { api, runJob, startJob, pollJob } from '../api.js';
import { upsertIndex, getTest } from '../state.js';
import { esc, toast, $, $$, errorHtml, confirmBox } from '../ui.js';
import { filesToPages, rotatePage } from '../images.js';
import { todayStr, compactTest } from '../shared/scoring.js';
import { SUBJECT_ORDER } from '../shared/taxonomy.js';

export async function render(main, { query }) {
  const resumeId = query.get('resume');
  if (resumeId) return renderResume(main, resumeId);

  const state = { paper: [], omr: [], key: [], keyMode: 'photo' };

  main.innerHTML = `
    <div class="page-head"><div><h1>New test</h1><p class="muted">Upload photos → AI reads questions & your marks → you confirm → analysis + memory cards.</p></div></div>

    <div class="card">
      <h2>1 · Test details</h2>
      <div class="grid two">
        <label class="field"><span>Test name</span><input id="name" placeholder="e.g. ALLEN Major Test 04" /></label>
        <label class="field"><span>Date taken</span><input id="date" type="date" value="${todayStr()}" /></label>
      </div>
      <label class="field"><span>Type</span>
        <div class="inline-choices" id="kind">
          ${[['full', 'Full mock'], ['chapter', 'Chapter / part test'], ['past', 'Past NEET paper'], ['other', 'Other']]
            .map(([v, l], i) => `<label class="choice"><input type="radio" name="kind" value="${v}" ${i === 0 ? 'checked' : ''}/>${l}</label>`)
            .join('')}
        </div>
      </label>
      <label class="field"><span>Subjects in this paper (in order)</span>
        <div class="inline-choices" id="subjects">
          ${SUBJECT_ORDER.map((s) => `<label class="choice"><input type="checkbox" value="${s}" ${s !== 'Mathematics' ? 'checked' : ''}/>${s}</label>`).join('')}
        </div>
      </label>
      <div class="grid two">
        <label class="field"><span>Marks for correct</span><input id="mc" type="number" value="4" step="1" /></label>
        <label class="field"><span>Marks for wrong (negative)</span><input id="mw" type="number" value="-1" step="1" /></label>
      </div>
      <label class="field"><span>Where are your answers marked?</span>
        <div class="inline-choices">
          <label class="choice"><input type="radio" name="src" value="paper" checked /> On the question paper</label>
          <label class="choice"><input type="radio" name="src" value="omr" /> On a separate OMR sheet</label>
        </div>
      </label>
    </div>

    <div class="card">
      <h2>2 · Question paper pages</h2>
      <p class="tiny">Photos (or a PDF) of every page, in order. Flat, bright, all four corners visible. Use ↻ to fix sideways pages.</p>
      ${dropzone('paper', 'Add question paper photos / PDF')}
    </div>

    <div class="card" id="omrCard" hidden>
      <h2>3 · OMR sheet</h2>
      ${dropzone('omr', 'Add OMR sheet photo(s)')}
    </div>

    <div class="card">
      <h2><span id="keyStep">3</span> · Answer key</h2>
      <div class="seg" id="keyMode" style="margin-bottom:10px">
        <button data-m="photo" class="on">Photo / PDF</button><button data-m="text">Paste text</button><button data-m="later">Add later</button>
      </div>
      <div id="keyPhoto">${dropzone('key', 'Add answer key photo / PDF')}</div>
      <div id="keyText" hidden>
        <textarea id="keyTextArea" placeholder="Paste the key in any format, e.g.&#10;Physics: 1-D 2-A 3-C …&#10;or 1. 3  2. 1  3. 4 … (1=A, 2=B…)&#10;Numerical: 1) 5 2) 2 …"></textarea>
      </div>
      <p id="keyLater" class="tiny" hidden>You can add or type the key on the review screen.</p>
    </div>

    <div id="go" class="card">
      <button class="btn primary block" id="start">🔍 Read my paper</button>
      <p class="tiny" style="margin-top:8px">Uses the free Gemini API. Expect ~20–40 seconds per page; a full 180-question paper can take 10+ minutes. You can leave this screen. Progress is saved and you can come back from Home.</p>
    </div>`;

  // --- wiring ---
  for (const r of $$('input[name=src]', main)) {
    r.addEventListener('change', () => {
      const omr = $('input[name=src]:checked', main).value === 'omr';
      $('#omrCard', main).hidden = !omr;
      $('#keyStep', main).textContent = omr ? '4' : '3';
    });
  }
  $('#keyMode', main).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.keyMode = b.dataset.m;
    for (const x of $$('#keyMode button', main)) x.classList.toggle('on', x === b);
    $('#keyPhoto', main).hidden = state.keyMode !== 'photo';
    $('#keyText', main).hidden = state.keyMode !== 'text';
    $('#keyLater', main).hidden = state.keyMode !== 'later';
  });
  for (const kind of ['paper', 'omr', 'key']) bindDropzone(main, kind, state);

  $('#start', main).addEventListener('click', () => start(main, state));
}

function dropzone(kind, label) {
  return `
    <div class="dropzone" data-dz="${kind}">
      <p style="margin:0 0 8px">📷 ${label}</p>
      <div class="row" style="justify-content:center">
        <label class="btn small primary">Take / choose photos<input type="file" accept="image/*,application/pdf" multiple hidden data-input="${kind}" /></label>
        <label class="btn small">Camera<input type="file" accept="image/*" capture="environment" hidden data-input="${kind}" /></label>
      </div>
      <p class="tiny" data-status="${kind}" style="margin:6px 0 0"></p>
    </div>
    <div class="thumbs" data-thumbs="${kind}"></div>`;
}

function bindDropzone(main, kind, state) {
  const dz = $(`[data-dz="${kind}"]`, main);
  const status = $(`[data-status="${kind}"]`, main);
  const add = async (files) => {
    try {
      const pages = await filesToPages(files, (m) => (status.textContent = m));
      state[kind].push(...pages);
      status.textContent = `${state[kind].length} page(s) ready`;
      drawThumbs(main, kind, state);
    } catch (e) {
      status.textContent = '';
      toast(e.message, { error: true });
    }
  };
  for (const input of $$(`[data-input="${kind}"]`, main)) {
    input.addEventListener('change', () => {
      add(input.files);
      input.value = '';
    });
  }
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('drag');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag');
    add(e.dataTransfer.files);
  });
  $(`[data-thumbs="${kind}"]`, main).addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const i = Number(b.dataset.i);
    const list = state[kind];
    if (b.dataset.act === 'rm') list.splice(i, 1);
    if (b.dataset.act === 'left' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    if (b.dataset.act === 'rot') list[i] = await rotatePage(list[i]);
    drawThumbs(main, kind, state);
    status.textContent = `${list.length} page(s) ready`;
  });
}

function drawThumbs(main, kind, state) {
  $(`[data-thumbs="${kind}"]`, main).innerHTML = state[kind]
    .map(
      (p, i) => `<div class="thumb"><span class="n">${i + 1}</span><img src="${p.url}" alt="page ${i + 1}" />
      <div class="tools"><button data-act="left" data-i="${i}" title="Move earlier">◀</button><button data-act="rot" data-i="${i}" title="Rotate">↻</button><button data-act="rm" data-i="${i}" title="Remove">✕</button></div></div>`,
    )
    .join('');
}

async function start(main, state) {
  const name = $('#name', main).value.trim() || `Test ${todayStr()}`;
  const subjects = $$('#subjects input:checked', main).map((x) => x.value);
  const answerSource = $('input[name=src]:checked', main).value;
  if (!subjects.length) return toast('Pick the subjects in this paper', { error: true });
  if (!state.paper.length) {
    const manual = await confirmBox('No photos added. Create this test and enter answers by hand instead?', { ok: 'Enter manually' });
    if (!manual) return;
    const { test, compact } = await api('/api/tests', {
      method: 'POST',
      body: {
        name,
        date: $('#date', main).value || todayStr(),
        kind: $('input[name=kind]:checked', main).value,
        subjects,
        marking: { correct: Number($('#mc', main).value || 4), wrong: Number($('#mw', main).value || -1) },
        answerSource,
      },
    });
    upsertIndex(compact);
    location.hash = `#/review/${test.id}`;
    return;
  }
  if (answerSource === 'omr' && !state.omr.length) return toast('Add the OMR sheet photo, or choose "on the question paper"', { error: true });
  const keyText = state.keyMode === 'text' ? $('#keyTextArea', main).value.trim() : '';

  const go = $('#go', main);
  const btn = $('#start', main);
  btn.disabled = true;
  try {
    const { test, compact } = await api('/api/tests', {
      method: 'POST',
      body: {
        name,
        date: $('#date', main).value || todayStr(),
        kind: $('input[name=kind]:checked', main).value,
        subjects,
        marking: { correct: Number($('#mc', main).value || 4), wrong: Number($('#mw', main).value || -1) },
        answerSource,
      },
    });
    upsertIndex(compact);

    const total = state.paper.length + state.omr.length + (state.keyMode === 'photo' ? state.key.length : 0);
    let sent = 0;
    const upload = async (kind, pages) => {
      const keys = [];
      for (let i = 0; i < pages.length; i++) {
        go.innerHTML = progressHtml(`Uploading page ${++sent} of ${total}…`, sent - 1, total);
        const { key } = await api(`/api/upload?testId=${test.id}&kind=${kind}&n=${i}`, { method: 'POST', body: pages[i].blob });
        keys.push(key);
      }
      return keys;
    };
    const paperPages = await upload('paper', state.paper);
    const omrPages = answerSource === 'omr' ? await upload('omr', state.omr) : [];
    const keyPages = state.keyMode === 'photo' ? await upload('key', state.key) : [];

    await runPipeline(main, go, {
      testId: test.id,
      paperPages,
      omrPages,
      keyPages,
      keyText,
      answerSource,
      subjects,
    });
  } catch (e) {
    go.innerHTML = errorHtml(e) + '<button class="btn" style="margin-top:8px" onclick="location.reload()">Start over</button>';
  }
}

function progressHtml(msg, done, total) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="row"><span class="spinner"></span><b>${esc(msg)}</b></div>
    <div class="bar-track" style="margin-top:10px"><i style="width:${pct}%"></i></div>
    <p class="tiny" style="margin-top:8px">You can leave this screen. Come back from Home → "Finish reviewing".</p>`;
}

async function runPipeline(main, box, input) {
  const onProgress = (job, { stalled }) => {
    const p = job.progress || {};
    box.innerHTML = progressHtml(stalled ? 'Still working… (taking longer than usual)' : p.message || 'Working…', p.done || 0, p.total || 1);
  };
  box.innerHTML = progressHtml('Starting the AI…', 0, 1);
  const job = await runJob('pipeline', input, onProgress);
  await finish(main, box, job, input.testId);
}

async function finish(main, box, job, testId) {
  if (job.status === 'done') {
    const t = await getTest(testId, { fresh: true });
    upsertIndex(compactTest(t));
    toast(job.progress?.message || 'Done');
    location.hash = `#/review/${testId}`;
    return;
  }
  box.innerHTML = `
    <div class="callout ${job.status === 'paused' ? 'warn' : 'bad'}">${job.status === 'paused' ? '⏸️' : '⚠️'} ${esc(job.error || 'Something went wrong')}</div>
    <p class="tiny" style="margin-top:6px">Pages already read are saved, so Resume continues from where it stopped.</p>
    <div class="row" style="margin-top:10px">
      <button class="btn primary" id="resume">↻ Resume</button>
      <a class="btn" href="#/home">Later</a>
    </div>`;
  $('#resume', box).addEventListener('click', async () => {
    box.innerHTML = progressHtml('Resuming…', 0, 1);
    try {
      await startJob(job.id);
      const j = await pollJob(job.id, (jj, { stalled }) => {
        const p = jj.progress || {};
        box.innerHTML = progressHtml(stalled ? 'Still working…' : p.message || 'Working…', p.done || 0, p.total || 1);
      });
      await finish(main, box, j, testId);
    } catch (e) {
      box.innerHTML = errorHtml(e);
    }
  });
}

async function renderResume(main, testId) {
  const t = S.index.tests.find((x) => x.id === testId);
  main.innerHTML = `<div class="page-head"><div><h1>${esc(t?.name || 'Test')}</h1><p class="muted">Processing status</p></div></div><div class="card" id="box"></div>`;
  const box = $('#box', main);
  let last = null;
  try {
    const full = await getTest(testId, { fresh: true });
    if (full.lastJobId) last = { id: full.lastJobId, testId };
  } catch {
    /* ignore */
  }
  if (!last) {
    box.innerHTML = `<p>This test was created but its photos were never processed on this device.</p>
      <div class="row"><a class="btn primary" href="#/new">Start again with photos</a><a class="btn" href="#/review/${testId}">Enter answers manually</a></div>`;
    return;
  }
  box.innerHTML = progressHtml('Checking…', 0, 1);
  try {
    const job = await api(`/api/jobs/${last.id}`);
    if (job.status === 'running' || job.status === 'queued') {
      const j = await pollJob(last.id, (jj, { stalled }) => {
        const p = jj.progress || {};
        box.innerHTML = progressHtml(stalled ? 'Still working…' : p.message || 'Working…', p.done || 0, p.total || 1);
      });
      await finish(main, box, j, testId);
    } else {
      await finish(main, box, job, testId);
    }
  } catch (e) {
    box.innerHTML = errorHtml(e);
  }
}
