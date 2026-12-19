import { S, settings } from '../state.js';
import { esc, fmtDate, subjDot, plural } from '../ui.js';
import { dueCounts } from '../srs.js';
import { topPriorities, fmtPct } from '../shared/scoring.js';
import { testsWithKpis, equiv720, trendChart, topicRevisions, treeFor, daysToExam, targetPct } from './common.js';

export async function render(main) {
  const st = settings();
  const rows = testsWithKpis();
  const last = rows[rows.length - 1];
  const cards = dueCounts(S.cards, st);
  const topics = topicRevisions().filter((t) => t.due);
  const { tree } = treeFor('last5');
  const focus = topPriorities(tree, 'chapter', 3);
  const drafts = S.index.tests.filter((t) => t.status !== 'reviewed');
  const dte = daysToExam();

  let hero;
  if (last) {
    const o = last.k.overall;
    const eq = equiv720(o);
    const target = st.targetScore;
    const gap = target - eq;
    const pct = Math.max(0, Math.min(100, (eq / st.targetMax) * 100));
    const tpos = (target / st.targetMax) * 100;
    hero = `
      <div class="card hero">
        <div class="row between">
          <div>
            <small>Latest: ${esc(last.t.name)} · ${fmtDate(last.t.date)}</small>
            <div class="hero-num num">${eq}<small> / ${st.targetMax} equiv.</small></div>
            <small>${o.score}/${o.max} marks · accuracy ${fmtPct(o.accuracy)} · attempted ${fmtPct(o.attemptRate)}</small>
          </div>
          <div style="text-align:right">
            <small>Target</small>
            <div style="font-size:26px;font-weight:800">≥ ${target}</div>
            <small>${gap > 0 ? `${gap} marks to go` : `Above target by ${-gap} 🎉`}</small>
          </div>
        </div>
        <div class="progress" aria-label="Progress to target"><i style="width:${pct}%"></i><span class="mark" style="left:${tpos}%"></span></div>
      </div>`;
  } else {
    hero = `
      <div class="card hero">
        <h1 style="color:#fff">Target: ${st.targetScore}+ / ${st.targetMax}</h1>
        <p class="muted">Add your first test: photos of the paper with your marked answers, plus the answer key. The app reads it, scores it and finds your weak areas.</p>
        <a class="btn" href="#/new" style="background:#fff;color:#222;border:0;margin-top:6px">＋ Add first test</a>
      </div>`;
  }

  main.innerHTML = `
    ${hero}
    <div class="grid kpis">
      <a class="kpi" href="#/revise"><div class="label">Cards due today</div><div class="value">${cards.due + cards.fresh}</div><div class="sub">${cards.due} review · ${cards.fresh} new</div></a>
      <a class="kpi" href="#/plan"><div class="label">Topics to revise today</div><div class="value">${topics.length}</div><div class="sub">1-3-7-14-30 day ladder</div></a>
      <a class="kpi" href="#/tests"><div class="label">Tests analysed</div><div class="value">${rows.length}</div><div class="sub">${drafts.length ? `${drafts.length} waiting for review` : 'all reviewed'}</div></a>
      <a class="kpi" href="#/settings"><div class="label">Days to exam</div><div class="value">${dte === null ? '–' : dte}</div><div class="sub">${dte === null ? 'set exam date in ⚙️' : fmtDate(st.examDate)}</div></a>
    </div>

    ${
      drafts.length
        ? `<div class="card"><h2>⏳ Finish reviewing</h2>${drafts
            .map(
              (t) => `<div class="list-item"><div class="grow"><b>${esc(t.name)}</b><div class="tiny">${fmtDate(t.date)} · ${t.status === 'draft' ? 'not processed yet' : 'check answers & key'}</div></div>
              <a class="btn small primary" href="${t.status === 'draft' ? `#/new?resume=${t.id}` : `#/review/${t.id}`}">Continue</a></div>`,
            )
            .join('')}</div>`
        : ''
    }

    <div class="grid two">
      <div class="card">
        <div class="card-head"><h2>🎯 Focus this week</h2><a class="tiny" href="#/insights">All insights →</a></div>
        ${
          focus.length
            ? focus
                .map(
                  (n) => `<div class="list-item">
                  ${subjDot(n.path[0])}
                  <div class="grow"><b>${esc(n.name)}</b><div class="tiny">${esc(n.path[0])} › ${esc(n.path[1])} · lost ${n.stats.lost} marks · accuracy ${fmtPct(n.stats.accuracy)}${n.repeat > 1 ? ` · weak in ${n.repeat} tests` : ''}</div></div>
                  <a class="btn small" href="#/revise?chapter=${encodeURIComponent(n.name)}">Revise</a></div>`,
                )
                .join('')
            : '<p class="muted">Your priority chapters will appear here after your first analysed test.</p>'
        }
      </div>
      <div class="card">
        <div class="card-head"><h2>📚 Revise today</h2><a class="tiny" href="#/plan">Schedule →</a></div>
        ${
          topics.length
            ? topics
                .slice(0, 5)
                .map(
                  (t) => `<div class="list-item">${subjDot(t.subject)}<div class="grow"><b>${esc(t.topic)}</b><div class="tiny">${esc(t.chapter)} · ${plural(t.count, 'mistake')} · round ${t.stage + 1}/5</div></div></div>`,
                )
                .join('') + (topics.length > 5 ? `<p class="tiny">+${topics.length - 5} more in Plan</p>` : '')
            : '<p class="muted">Nothing due. 🎉</p>'
        }
        <a class="btn primary block" href="#/revise" style="margin-top:10px">🧠 Start card revision (${cards.due + cards.fresh})</a>
      </div>
    </div>

    ${
      rows.length >= 1
        ? `<div class="card"><div class="card-head"><h2>📈 Score trend</h2><span class="tiny">% of max marks · dashed line = ${st.targetScore}/${st.targetMax} (${Math.round(targetPct() * 100)}%)</span></div>${trendChart()}</div>`
        : ''
    }`;
}
