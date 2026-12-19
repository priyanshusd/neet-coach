import { runJob } from '../api.js';
import { S, settings, refreshAll } from '../state.js';
import { esc, $, subjDot, fmtDate, plural, toast, errorHtml, typeset } from '../ui.js';
import { forecast, dueCounts } from '../srs.js';
import { barChart, bindCharts } from '../charts.js';
import { topPriorities, fmtPct, todayStr } from '../shared/scoring.js';
import { SUBJECT_ORDER, MISTAKE_LABEL } from '../shared/taxonomy.js';
import { testsWithKpis, equiv720, topicRevisions, markTopicDone, treeFor, daysToExam, STAGES } from './common.js';

// NEET max marks per subject, used to express subject gaps on the 720 scale.
const NEET_MAX = { Physics: 180, Chemistry: 180, Biology: 360, Mathematics: 0 };

export async function render(main) {
  const st = settings();
  const rows = testsWithKpis();
  const recent = rows.slice(-3);
  const avgEq = recent.length ? Math.round(recent.reduce((a, r) => a + equiv720(r.k.overall), 0) / recent.length) : null;
  const dte = daysToExam();

  // subject gaps from the last 3 tests
  const subjGap = SUBJECT_ORDER.map((s) => {
    const xs = recent.map((r) => r.k.bySubject[s]).filter((x) => x && x.max);
    if (!xs.length) return null;
    const pct = xs.reduce((a, x) => a + x.score, 0) / xs.reduce((a, x) => a + x.max, 0);
    const tgt = st.subjectTargetPct[s] / 100;
    const max = NEET_MAX[s] || 0;
    return { s, pct, tgt, gapMarks: max ? Math.max(0, Math.round((tgt - pct) * max)) : null, acc: xs.reduce((a, x) => a + x.correct, 0) / Math.max(1, xs.reduce((a, x) => a + x.attempted, 0)) };
  }).filter(Boolean);

  const topics = topicRevisions();
  const dueTopics = topics.filter((t) => t.due);
  const upcoming = topics.filter((t) => !t.due).slice(0, 8);
  const fc = forecast(S.cards, 14);
  const counts = dueCounts(S.cards, st);
  const plan = S.meta.plan;

  main.innerHTML = `
    <div class="page-head"><div><h1>Plan</h1><p class="muted">Target: at least ${st.targetScore}/${st.targetMax}${dte !== null ? ` · ${dte} days to exam` : ''}</p></div></div>

    <div class="card">
      <h2>🎯 Gap to ${st.targetScore}+</h2>
      ${
        avgEq === null
          ? '<p class="muted">Analyse a test to see your gap.</p>'
          : `<p>Average of your last ${plural(recent.length, 'test')}: <b>≈${avgEq}/${st.targetMax}</b> ${
              avgEq >= st.targetScore ? '<span class="pill good">✓ on target</span>' : `<span class="pill bad">${st.targetScore - avgEq} marks short</span>`
            }</p>
          <div class="table-wrap"><table><thead><tr><th>Subject</th><th class="num">Now</th><th class="num">Target ≥</th><th class="num">Accuracy</th><th class="num">Marks to find (NEET scale)</th></tr></thead><tbody>
          ${subjGap
            .map(
              (g) => `<tr><td><span class="row" style="gap:6px">${subjDot(g.s)}${esc(g.s)}</span></td><td class="num">${fmtPct(g.pct)}</td><td class="num">${fmtPct(g.tgt)}</td><td class="num">${fmtPct(g.acc)}</td>
              <td class="num">${g.gapMarks === null ? '–' : g.gapMarks ? `<b>${g.gapMarks}</b> / ${NEET_MAX[g.s]}` : '<span class="pill good">✓</span>'}</td></tr>`,
            )
            .join('')}</tbody></table></div>
          <p class="tiny">Subject targets (editable in ⚙️ Settings) default to Physics 150, Chemistry 160 and Biology 340 out of 180/180/360, which adds up to 650. Aim above them.</p>`
      }
    </div>

    <div class="grid two">
      <div class="card">
        <div class="card-head"><h2>📚 Topics to revise today (${dueTopics.length})</h2></div>
        <p class="tiny">Each topic you lost marks in comes back after ${STAGES.join(', ')} days. Mark it done after revising its notes + cards.</p>
        <div id="dueTopics">${dueTopics.length ? dueTopics.map(topicRow).join('') : '<p class="muted">All caught up. 🎉</p>'}</div>
        ${
          upcoming.length
            ? `<h3 style="margin-top:14px">Coming up</h3>${upcoming
                .map((t) => `<div class="list-item">${subjDot(t.subject)}<div class="grow"><b>${esc(t.topic)}</b><div class="tiny">${esc(t.chapter)} · round ${t.stage + 1}/${STAGES.length}</div></div><span class="tiny">${fmtDate(t.next)}</span></div>`)
                .join('')}`
            : ''
        }
      </div>
      <div class="card">
        <h2>🧠 Memory cards: next 14 days</h2>
        <p class="tiny">${counts.due} due + ${counts.fresh} new today · ${counts.totalNew} new cards in the pipeline</p>
        ${barChart({ data: fc.map((d, i) => ({ label: i === 0 ? 'Today' : fmtDate(d.date).replace(/ \d{4}$/, ''), value: d.count, tip: `${d.count} reviews due` })) })}
        <a class="btn primary block" href="#/revise" style="margin-top:10px">Revise now</a>
      </div>
    </div>

    <div class="card" id="aiPlan">
      <div class="card-head"><h2>🗓️ AI 7-day improvement plan</h2>
        <button class="btn ${plan ? '' : 'primary'}" id="gen">${plan ? '↻ Regenerate' : 'Generate plan'}</button></div>
      <div id="planBody">${plan ? planHtml(plan) : '<p class="muted">Builds a day-by-day plan from your weakest areas, repeated errors and card backlog.</p>'}</div>
    </div>`;

  bindCharts(main);
  typeset($('#planBody', main));

  $('#dueTopics', main).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    const item = dueTopics.find((t) => t.key === b.dataset.done);
    b.disabled = true;
    await markTopicDone(item);
    toast(`Next revision of “${item.topic}” scheduled`);
    render(main);
  });

  $('#gen', main).addEventListener('click', async () => {
    const pb = $('#planBody', main);
    if (!rows.length) return toast('Analyse at least one test first', { error: true });
    pb.innerHTML = `<div class="row"><span class="spinner"></span><b>Thinking…</b></div>`;
    try {
      const job = await runJob('plan', { summary: buildSummary(st, rows, subjGap, avgEq, dte, counts, dueTopics) }, (j) => {
        pb.innerHTML = `<div class="row"><span class="spinner"></span><b>${esc(j.progress?.message || 'Working…')}</b></div>`;
      });
      if (job.status !== 'done') throw new Error(job.error || 'Could not build the plan');
      await refreshAll();
      render(main);
    } catch (e) {
      pb.innerHTML = errorHtml(e);
    }
  });
}

function topicRow(t) {
  return `<div class="list-item">${subjDot(t.subject)}
    <div class="grow"><b>${esc(t.topic)}</b><div class="tiny">${esc(t.chapter)} · ${plural(t.count, 'miss')} in ${plural(t.tests, 'test')} · round ${t.stage + 1}/${STAGES.length}${t.next < todayStr() ? ' · overdue' : ''}</div></div>
    <a class="btn small" href="#/revise?topic=${encodeURIComponent(t.topic)}">Cards</a>
    <button class="btn small primary" data-done="${esc(t.key)}">Done ✓</button></div>`;
}

function planHtml(p) {
  return `
    <div class="callout" style="margin-bottom:10px"><b>${esc(p.headline)}</b><br>${esc(p.gap)}</div>
    ${(p.days || [])
      .map(
        (d) => `<div class="list-item" style="align-items:flex-start"><div style="min-width:64px"><b>${esc(d.day)}</b></div>
        <div class="grow"><b>${esc(d.focus)}</b><ul style="margin:4px 0 0;padding-left:18px">${(d.tasks || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></div>`,
      )
      .join('')}
    ${p.habits?.length ? `<h3 style="margin-top:12px">Exam habits to fix</h3><ul style="padding-left:18px;margin:0">${p.habits.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    <p class="tiny" style="margin-top:8px">Generated ${fmtDate(p.createdAt?.slice(0, 10))}</p>`;
}

function buildSummary(st, rows, subjGap, avgEq, dte, counts, dueTopics) {
  const { tree } = treeFor('last5');
  const chapters = topPriorities(tree, 'chapter', 10);
  const topics = topPriorities(tree, 'topic', 12);
  const patterns = {};
  const mistakes = {};
  for (const n of tree.roots) {
    for (const [k, v] of Object.entries(n.stats.errorPatterns)) patterns[k] = (patterns[k] || 0) + v;
    for (const [k, v] of Object.entries(n.stats.mistakes)) mistakes[k] = (mistakes[k] || 0) + v;
  }
  const lines = [
    `Target: at least ${st.targetScore}/${st.targetMax}. ${dte !== null ? `Days to exam: ${dte}.` : ''}`,
    `Recent tests (oldest→newest): ${rows.slice(-6).map((r) => `${r.t.name} ${r.k.overall.score}/${r.k.overall.max} (≈${equiv720(r.k.overall)}/720, acc ${fmtPct(r.k.overall.accuracy)}, -${r.k.overall.negLost} negative, ${r.k.overall.skipped} skipped)`).join('; ')}`,
    `Average of last 3 ≈ ${avgEq}/720.`,
    `Subjects (last 3 tests): ${subjGap.map((g) => `${g.s} ${fmtPct(g.pct)} of max vs target ${fmtPct(g.tgt)}, accuracy ${fmtPct(g.acc)}`).join('; ')}`,
    `Weakest chapters by priority (marks lost, accuracy, repeats): ${chapters.map((n) => `${n.path[0]}>${n.name} lost ${n.stats.lost}, acc ${fmtPct(n.stats.accuracy)}, in ${n.repeat} tests`).join('; ')}`,
    `Weakest topics: ${topics.map((n) => `${n.path[2]}>${n.name} lost ${n.stats.lost}`).join('; ')}`,
    `Error patterns: ${Object.entries(patterns).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join('; ') || 'not analysed yet'}`,
    `Mistake types: ${Object.entries(mistakes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${MISTAKE_LABEL[k] || k} ×${v}`).join('; ') || 'not tagged yet'}`,
    `Memory cards: ${counts.due} reviews due today, ${counts.totalNew} new cards not yet studied. Topics due for revision today: ${dueTopics.length}.`,
  ];
  return lines.join('\n');
}
