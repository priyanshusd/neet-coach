import { api } from '../api.js';
import { S, settings, saveMeta, refreshAll } from '../state.js';
import { esc, $, toast, confirmBox, errorHtml } from '../ui.js';
import { SUBJECT_ORDER } from '../shared/taxonomy.js';
import { logout } from '../app.js';

const NEET_MAX = { Physics: 180, Chemistry: 180, Biology: 360, Mathematics: 100 };

export async function render(main) {
  const st = settings();
  main.innerHTML = `
    <div class="page-head"><div><h1>Settings</h1></div></div>

    <div class="card">
      <h2>🎯 Target</h2>
      <div class="grid two">
        <label class="field"><span>Target score (at least)</span><input id="ts" type="number" value="${st.targetScore}" /></label>
        <label class="field"><span>Out of</span><input id="tm" type="number" value="${st.targetMax}" /></label>
      </div>
      <p class="tiny">Tests of other sizes are compared as a % of max marks (${st.targetScore}/${st.targetMax} = ${Math.round((st.targetScore / st.targetMax) * 1000) / 10}%).</p>
      <h3>Subject targets (% of that subject's marks)</h3>
      <div class="grid two">
        ${SUBJECT_ORDER.map(
          (s) => `<label class="field"><span>${s} <span class="tiny" data-eq="${s}"></span></span><input type="number" step="0.1" data-sub="${s}" value="${st.subjectTargetPct[s]}" /></label>`,
        ).join('')}
      </div>
      <p class="tiny" id="sumline"></p>
      <label class="field"><span>Exam date (for the countdown)</span><input id="exam" type="date" value="${esc(st.examDate)}" /></label>
    </div>

    <div class="card">
      <h2>🧠 Memory cards</h2>
      <div class="grid two">
        <label class="field"><span>New cards per day</span><input id="dn" type="number" min="0" value="${st.dailyNewCards}" /></label>
        <label class="field"><span>Max reviews per day</span><input id="dr" type="number" min="0" value="${st.dailyReviewCards}" /></label>
      </div>
      <button class="btn primary" id="save">Save settings</button>
    </div>

    <div class="card">
      <h2>🤖 AI connection</h2>
      <p class="tiny">Checks that the Gemini key on Netlify works.</p>
      <button class="btn" id="aicheck">Test AI connection</button>
      <div id="aires" style="margin-top:8px"></div>
    </div>

    <div class="card">
      <h2>💾 Backup</h2>
      <p class="tiny">Download everything (tests, cards, progress) as one file. Keep a copy every few weeks.</p>
      <div class="row">
        <button class="btn" id="export">⬇️ Download backup</button>
        <label class="btn">⬆️ Restore from backup<input type="file" id="import" accept="application/json" hidden /></label>
        <button class="btn" id="refresh">↻ Reload data</button>
      </div>
    </div>

    <div class="card">
      <h2>📱 Install on phone</h2>
      <p class="tiny"><b>Android (Chrome):</b> menu ⋮ → "Add to Home screen". <b>iPhone (Safari):</b> Share → "Add to Home Screen".</p>
      <button class="btn danger" id="logout">Log out of this device</button>
    </div>`;

  const updateEq = () => {
    let sum = 0;
    for (const s of SUBJECT_ORDER) {
      const v = Number($(`[data-sub="${s}"]`, main).value || 0);
      const marks = Math.round((v / 100) * NEET_MAX[s]);
      $(`[data-eq="${s}"]`, main).textContent = `≈ ${marks}/${NEET_MAX[s]}`;
      if (s !== 'Mathematics') sum += marks;
    }
    $('#sumline', main).textContent = `NEET total from subject targets ≈ ${sum}/720 (overall target ${$('#ts', main).value}).`;
  };
  main.addEventListener('input', (e) => {
    if (e.target.dataset.sub || e.target.id === 'ts') updateEq();
  });
  updateEq();

  $('#save', main).addEventListener('click', async () => {
    const subjectTargetPct = {};
    for (const s of SUBJECT_ORDER) subjectTargetPct[s] = Number($(`[data-sub="${s}"]`, main).value || 0);
    await saveMeta({
      settings: {
        targetScore: Number($('#ts', main).value || 650),
        targetMax: Number($('#tm', main).value || 720),
        subjectTargetPct,
        dailyNewCards: Number($('#dn', main).value || 0),
        dailyReviewCards: Number($('#dr', main).value || 0),
        examDate: $('#exam', main).value,
      },
    });
    toast('Settings saved');
  });

  $('#aicheck', main).addEventListener('click', async () => {
    const box = $('#aires', main);
    box.innerHTML = '<span class="spinner"></span>';
    try {
      const r = await api('/api/ai-check');
      box.innerHTML = `<div class="callout">✅ Working. Model: <b>${esc(r.model)}</b> · replied in ${(r.ms / 1000).toFixed(1)}s (“${esc(r.sample)}”)</div>`;
    } catch (e) {
      box.innerHTML = errorHtml(e);
    }
  });

  $('#export', main).addEventListener('click', async () => {
    const data = await api('/api/export');
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `neet-coach-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('#import', main).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!(await confirmBox('Restore this backup? Cards and settings are replaced by the backup; tests in the backup overwrite tests with the same id.', { ok: 'Restore', danger: true }))) return;
    try {
      const data = JSON.parse(await f.text());
      const r = await api('/api/import', { method: 'POST', body: data });
      await refreshAll();
      toast(`Restored ${r.tests} tests and ${r.cards} cards`);
    } catch (err) {
      toast(err.message, { error: true });
    }
  });

  $('#refresh', main).addEventListener('click', async () => {
    await refreshAll();
    toast(`Reloaded: ${S.index.tests.length} tests, ${S.cards.length} cards`);
  });

  $('#logout', main).addEventListener('click', logout);
}
