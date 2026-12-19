import { runJob } from '../api.js';
import { S, getTest, settings, refreshAll, deleteTest } from '../state.js';
import { esc, fmtDate, $, toast, confirmBox, subjDot, typeset, errorHtml, resultPill } from '../ui.js';
import { testKpis, buildTree, resultOf, fmtPct, targetFor } from '../shared/scoring.js';
import { SUBJECT_ORDER, MISTAKE_LABEL } from '../shared/taxonomy.js';
import { resultBar } from '../charts.js';
import { mountTree } from './tree.js';
import { equiv720 } from './common.js';

export async function render(main, { args }) {
  const test = await getTest(args[0], { fresh: true });
  const st = settings();
  const { overall: o, bySubject } = testKpis(test);
  const target = targetFor(o, st);
  const gap = target !== null ? Math.ceil(target - o.score) : null;
  const subjects = SUBJECT_ORDER.filter((s) => bySubject[s]).concat(Object.keys(bySubject).filter((s) => !SUBJECT_ORDER.includes(s)));
  const misses = test.questions.filter((q) => ['wrong', 'skipped'].includes(resultOf(q)));
  const pendingAi = misses.filter((q) => !q.ai).length;
  const cardsFromTest = S.cards.filter((c) => c.testId === test.id).length;

  const mistakeCounts = {};
  for (const q of misses) {
    const m = q.mistake || q.ai?.suggestedMistake;
    if (m) mistakeCounts[m] = (mistakeCounts[m] || 0) + 1;
  }
  const patternCounts = {};
  for (const q of misses) if (q.ai?.errorPattern) patternCounts[q.ai.errorPattern] = (patternCounts[q.ai.errorPattern] || 0) + 1;

  main.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(test.name)}</h1><p class="muted">${fmtDate(test.date)} · ${test.questions.length} questions · +${test.marking?.correct ?? 4}/${test.marking?.wrong ?? -1}</p></div>
      <div class="row">
        <a class="btn small" href="#/review/${test.id}">✏️ Edit answers</a>
        <button class="btn small" id="del">🗑️</button>
      </div>
    </div>

    <div class="card hero">
      <div class="row between">
        <div>
          <small>Score</small>
          <div class="hero-num num">${o.score}<small> / ${o.max}</small></div>
          <small>≈ ${equiv720(o)} / ${st.targetMax} equivalent</small>
        </div>
        <div style="text-align:right">
          <small>Target for this test</small>
          <div style="font-size:26px;font-weight:800">≥ ${target !== null ? Math.ceil(target) : '–'}</div>
          <small>${gap === null ? '' : gap > 0 ? `${gap} marks short` : `Cleared by ${-gap} 🎉`}</small>
        </div>
      </div>
    </div>

    <div class="grid kpis">
      ${kpi('Accuracy', fmtPct(o.accuracy), `${o.correct} of ${o.attempted} attempted`)}
      ${kpi('Attempt rate', fmtPct(o.attemptRate), `${o.skipped} skipped`)}
      ${kpi('Lost to negatives', `−${o.negLost}`, `${o.wrong} wrong answers`)}
      ${kpi('Easy Qs wrong', o.easyWrong, 'quickest marks to win back')}
      ${kpi('Marks left on table', o.lost, 'max − score')}
      ${kpi('Without negatives', o.potential, 'score if wrong ones were left blank')}
      ${kpi('Memory cards', cardsFromTest, pendingAi ? `${pendingAi} mistakes not analysed yet` : 'from this test')}
      ${kpi('Gap to target', gap === null ? '–' : gap > 0 ? gap : '✓', gap > 0 ? 'marks needed' : 'target met')}
    </div>

    ${
      pendingAi
        ? `<div class="card" id="aiBox"><div class="row between"><div><b>🤖 ${pendingAi} mistakes not analysed yet</b><div class="tiny">The AI explains each mistake, finds error patterns and creates memory cards.</div></div>
          <button class="btn primary" id="analyse">Analyse mistakes</button></div></div>`
        : ''
    }

    <div class="card">
      <h2>By subject</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Subject</th><th class="num">Score</th><th class="num">Target ≥</th><th class="num">Accuracy</th><th class="num">Attempted</th><th class="num">−ve</th><th class="num">Easy ✗</th><th style="min-width:120px">Result</th></tr></thead>
        <tbody>${subjects
          .map((s) => {
            const x = bySubject[s];
            const t = targetFor(x, st, s);
            const ok = t !== null && x.score >= t;
            return `<tr><td><span class="row" style="gap:6px">${subjDot(s)}<b>${esc(s)}</b></span></td>
              <td class="num"><b>${x.score}</b>/${x.max}</td>
              <td class="num">${t !== null ? Math.ceil(t) : '–'} ${t !== null ? (ok ? '<span class="pill good">✓</span>' : `<span class="pill bad">−${Math.ceil(t - x.score)}</span>`) : ''}</td>
              <td class="num">${fmtPct(x.accuracy)}</td><td class="num">${fmtPct(x.attemptRate)}</td><td class="num">−${x.negLost}</td><td class="num">${x.easyWrong}</td>
              <td>${resultBar(x)}<div class="tiny">✓${x.correct} ✗${x.wrong} –${x.skipped}</div></td></tr>`;
          })
          .join('')}</tbody>
      </table></div>
    </div>

    <div class="card">
      <div class="card-head"><h2>Where the marks went</h2>
        <div class="seg" id="sort"><button data-s="priority" class="on">Priority</button><button data-s="lost">Marks lost</button><button data-s="accuracy">Accuracy</button></div>
      </div>
      <div id="tree"></div>
    </div>

    <div class="grid two">
      <div class="card"><h2>Mistake types</h2>${countList(mistakeCounts, (k) => MISTAKE_LABEL[k] || k, 'Tag wrong answers in review (or run the AI analysis) to see this.')}</div>
      <div class="card"><h2>Error patterns (AI)</h2>${countList(patternCounts, (k) => k, 'Run "Analyse mistakes" to detect patterns.')}</div>
    </div>

    <div class="card">
      <h2>Wrong & skipped questions (${misses.length})</h2>
      <div id="misses">${misses.map(missHtml).join('') || '<p class="muted">None. Brilliant!</p>'}</div>
    </div>`;

  const tree = buildTree([{ ...test, q: test.questions }]);
  const tv = mountTree($('#tree', main), tree, { openLevel: 1 });
  $('#sort', main).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const x of main.querySelectorAll('#sort button')) x.classList.toggle('on', x === b);
    tv.setSort(b.dataset.s);
  });
  typeset($('#misses', main));

  $('#del', main).addEventListener('click', async () => {
    if (!(await confirmBox(`Delete "${test.name}"? Memory cards made from it are kept.`, { ok: 'Delete', danger: true }))) return;
    await deleteTest(test.id, false);
    location.hash = '#/tests';
  });

  const btn = $('#analyse', main);
  if (btn) {
    btn.addEventListener('click', async () => {
      const box = $('#aiBox', main);
      box.innerHTML = `<div class="row"><span class="spinner"></span><b>Starting…</b></div>`;
      try {
        const job = await runJob('analyze', { testId: test.id }, (j) => {
          box.innerHTML = `<div class="row"><span class="spinner"></span><b>${esc(j.progress?.message || 'Working…')}</b></div>`;
        });
        await refreshAll();
        if (job.status === 'done') toast(`Done: ${job.result?.cards || 0} memory cards created`);
        else toast(job.error || 'Paused; tap Analyse again to continue', { error: true, ms: 6000 });
        render(main, { args });
      } catch (e) {
        box.innerHTML = errorHtml(e);
      }
    });
  }
}

function kpi(label, value, sub) {
  return `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`;
}

function countList(counts, label, emptyMsg) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return `<p class="muted">${esc(emptyMsg)}</p>`;
  const max = entries[0][1];
  return entries
    .map(
      ([k, v]) => `<div style="margin-bottom:8px"><div class="row between"><span>${esc(label(k))}</span><b class="num">${v}</b></div>
      <div class="bar-track"><i style="width:${(v / max) * 100}%"></i></div></div>`,
    )
    .join('');
}

function missHtml(q) {
  const r = resultOf(q);
  return `<div class="qrow res-${r}">
    <div class="qhead"><span class="qno">${esc(q.subject.slice(0, 4))} Q${esc(q.qno)}</span>${resultPill(r)}
      <span class="tiny">${esc([q.chapter, q.topic].filter(Boolean).join(' › '))}</span>
      ${q.mistake ? `<span class="pill bad">${esc(MISTAKE_LABEL[q.mistake] || q.mistake)}</span>` : ''}
      ${q.ai?.errorPattern ? `<span class="pill">${esc(q.ai.errorPattern)}</span>` : ''}</div>
    <div class="qtext clamp" onclick="this.classList.toggle('clamp')">${esc(q.text)}${
      q.options?.length ? `<ul class="opts">${q.options.map((o, i) => `<li><b>(${'ABCD'[i]})</b> ${esc(o)}</li>`).join('')}</ul>` : ''
    }</div>
    <div class="tiny">Yours: <b>${esc(q.marked || '–')}</b> · Key: <b>${esc(q.key || '–')}</b>${q.concept ? ` · Concept: ${esc(q.concept)}` : ''}</div>
    ${
      q.ai
        ? `<details class="more"><summary>Why & solution</summary><div class="solution">
            <p><b>Likely reason:</b> ${esc(q.ai.whyWrong)}</p>
            ${q.ai.errorDetail ? `<p><b>Specifically:</b> ${esc(q.ai.errorDetail)}</p>` : ''}
            <p><b>Solution:</b><br>${esc(q.ai.solution).replace(/\n/g, '<br>')}</p></div></details>`
        : ''
    }
  </div>`;
}
