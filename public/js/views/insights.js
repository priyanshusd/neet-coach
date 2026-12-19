import { getTest, reviewedTests } from '../state.js';
import { esc, $, subjDot, fmtDate, typeset, plural } from '../ui.js';
import { resultOf, topPriorities, fmtPct, LEVEL_LABEL } from '../shared/scoring.js';
import { SUBJECT_ORDER, MISTAKE_TYPES, SKIP_REASONS, MISTAKE_LABEL } from '../shared/taxonomy.js';
import { bindCharts } from '../charts.js';
import { mountTree } from './tree.js';
import { treeFor, trendChart, targetPct } from './common.js';

export async function render(main, { query }) {
  const tab = query.get('tab') || 'analysis';
  let range = query.get('range') || 'all';
  const tests = reviewedTests();

  if (!tests.length) {
    main.innerHTML = `<div class="page-head"><h1>Insights</h1></div><div class="card empty"><div class="big">📊</div><p>Analyse your first test to see insights.</p><a class="btn primary" href="#/new">＋ New test</a></div>`;
    return;
  }

  const head = () => `
    <div class="page-head">
      <div><h1>Insights</h1><p class="muted">${plural(tests.length, 'analysed test')}</p></div>
      <div class="seg">
        <button data-tab="analysis" class="${tab === 'analysis' ? 'on' : ''}">Weak areas & trends</button>
        <button data-tab="mistakes" class="${tab === 'mistakes' ? 'on' : ''}">Recurring mistakes</button>
      </div>
    </div>
    <div class="card flat"><label class="field" style="margin:0"><span>Tests included</span>
      <select id="range">
        <option value="all" ${range === 'all' ? 'selected' : ''}>All tests (${tests.length})</option>
        <option value="last5" ${range === 'last5' ? 'selected' : ''}>Last 5 tests</option>
        <option value="last3" ${range === 'last3' ? 'selected' : ''}>Last 3 tests</option>
        ${[...tests].reverse().map((t) => `<option value="${t.id}" ${range === t.id ? 'selected' : ''}>Only: ${esc(t.name)} (${fmtDate(t.date)})</option>`).join('')}
      </select></label></div>`;

  main.innerHTML = head() + '<div id="body"></div>';
  main.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) location.hash = `#/insights?tab=${b.dataset.tab}&range=${range}`;
  });
  $('#range', main).addEventListener('change', (e) => {
    range = e.target.value;
    location.hash = `#/insights?tab=${tab}&range=${range}`;
  });

  const body = $('#body', main);
  if (tab === 'mistakes') await renderMistakes(body, range);
  else renderAnalysis(body, range);
  bindCharts(body);
}

function renderAnalysis(body, range) {
  const { tree, tests } = treeFor(range);
  const multi = tests.length > 1;
  body.innerHTML = `
    ${
      multi
        ? `<div class="grid two">
            <div class="card"><h2>Overall score trend</h2><p class="tiny">% of max marks per test · dashed = target ${Math.round(targetPct() * 100)}%</p>${trendChart()}</div>
            <div class="card"><h2>By subject</h2><p class="tiny">% of max marks per subject</p>${trendChart({ bySubject: true })}</div>
          </div>`
        : ''
    }
    <div class="card">
      <div class="card-head"><h2>Drill-down: where you lose marks</h2>
        <div class="row">
          <div class="seg" id="lvl"><button data-l="1" class="on">Subjects</button><button data-l="2">Divisions</button><button data-l="3">Chapters</button><button data-l="4">Topics</button></div>
          <div class="seg" id="sort"><button data-s="priority" class="on">Priority</button><button data-s="lost">Marks lost</button><button data-s="accuracy">Accuracy</button><button data-s="questions">Qs</button></div>
        </div>
      </div>
      <div id="tree"></div>
    </div>
    <div class="card">
      <div class="card-head"><h2>Top priorities</h2>
        <div class="seg" id="plev"><button data-p="division">Division</button><button data-p="chapter" class="on">Chapter</button><button data-p="topic">Topic</button><button data-p="concept">Concept</button></div>
      </div>
      <div id="prio"></div>
    </div>`;

  const tv = mountTree($('#tree', body), tree, { showTrend: multi, openLevel: 1 });
  const seg = (id, attr, fn) =>
    $(id, body).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      for (const x of body.querySelectorAll(`${id} button`)) x.classList.toggle('on', x === b);
      fn(b.dataset[attr]);
    });
  seg('#lvl', 'l', (l) => tv.expandAll(Number(l)));
  seg('#sort', 's', (s) => tv.setSort(s));

  const drawPrio = (level) => {
    const list = topPriorities(tree, level, 10);
    $('#prio', body).innerHTML = list.length
      ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>${LEVEL_LABEL[level]}</th><th class="num">Lost</th><th class="num">Accuracy</th><th class="num">Qs</th><th>Seen in</th><th></th></tr></thead><tbody>${list
          .map(
            (n, i) => `<tr><td>${i + 1}</td><td><div class="row" style="gap:6px">${subjDot(n.path[0])}<b>${esc(n.name)}</b></div><div class="tiny">${esc(n.path.slice(0, -1).join(' › '))}</div></td>
            <td class="num"><b>${n.stats.lost}</b></td><td class="num">${fmtPct(n.stats.accuracy)}</td><td class="num">${n.stats.n}</td>
            <td>${n.repeat > 1 ? `<span class="pill bad">${n.repeat} tests</span>` : '<span class="tiny">1 test</span>'}</td>
            <td><a class="btn small" href="#/revise?${level === 'chapter' ? 'chapter' : level === 'topic' ? 'topic' : level === 'concept' ? 'concept' : 'division'}=${encodeURIComponent(n.name)}">Cards</a></td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : '<p class="muted">No lost marks in this range. 🎉</p>';
  };
  seg('#plev', 'p', drawPrio);
  drawPrio('chapter');
}

async function renderMistakes(body, range) {
  body.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
  const { tests } = treeFor(range);
  const full = [];
  for (const t of tests) full.push(await getTest(t.id));

  const misses = [];
  for (const t of full) {
    for (const q of t.questions) {
      const r = resultOf(q);
      if (r === 'wrong' || r === 'skipped') misses.push({ t, q, r });
    }
  }

  // 1. Mistake type x subject
  const subjects = SUBJECT_ORDER.filter((s) => misses.some((m) => m.q.subject === s));
  const types = [...MISTAKE_TYPES, ...SKIP_REASONS];
  const cell = {};
  let untagged = 0;
  for (const { q } of misses) {
    const m = q.mistake || q.ai?.suggestedMistake;
    if (!m) {
      untagged++;
      continue;
    }
    cell[m] = cell[m] || {};
    cell[m][q.subject] = (cell[m][q.subject] || 0) + 1;
  }
  const typeRows = types
    .filter((t) => cell[t.id])
    .map((t) => ({ ...t, total: Object.values(cell[t.id]).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);

  // 2. Error patterns with occurrences
  const patterns = new Map();
  for (const m of misses) {
    const p = m.q.ai?.errorPattern;
    if (!p) continue;
    const e = patterns.get(p) || { name: p, items: [], tests: new Set(), chapters: {} };
    e.items.push(m);
    e.tests.add(m.t.id);
    e.chapters[m.q.chapter] = (e.chapters[m.q.chapter] || 0) + 1;
    patterns.set(p, e);
  }
  const patList = [...patterns.values()].sort((a, b) => b.items.length - a.items.length);

  // 3. Repeated weak spots: same concept/topic wrong in 2+ tests
  const repeat = new Map();
  for (const m of misses) {
    const k = [m.q.subject, m.q.chapter, m.q.topic || m.q.concept].join(' › ');
    const e = repeat.get(k) || { key: k, subject: m.q.subject, chapter: m.q.chapter, topic: m.q.topic, concepts: new Set(), tests: new Set(), n: 0 };
    e.n++;
    e.tests.add(m.t.id);
    if (m.q.concept) e.concepts.add(m.q.concept);
    repeat.set(k, e);
  }
  const repeats = [...repeat.values()].filter((e) => e.tests.size >= 2).sort((a, b) => b.tests.size - a.tests.size || b.n - a.n);

  // 4. Same error pattern in the same chapter across tests
  const combo = new Map();
  for (const m of misses) {
    if (!m.q.ai?.errorPattern) continue;
    const k = `${m.q.ai.errorPattern}||${m.q.chapter}`;
    const e = combo.get(k) || { pattern: m.q.ai.errorPattern, chapter: m.q.chapter, subject: m.q.subject, tests: new Set(), n: 0, details: [] };
    e.n++;
    e.tests.add(m.t.id);
    if (m.q.ai.errorDetail) e.details.push(m.q.ai.errorDetail);
    combo.set(k, e);
  }
  const habits = [...combo.values()].filter((e) => e.n >= 2).sort((a, b) => b.tests.size - a.tests.size || b.n - a.n).slice(0, 12);

  body.innerHTML = `
    <div class="card">
      <h2>🔁 Habits to break</h2>
      <p class="tiny">The same kind of error in the same chapter, more than once.</p>
      ${
        habits.length
          ? habits
              .map(
                (h) => `<div class="list-item">${subjDot(h.subject)}<div class="grow"><b>${esc(h.pattern)}</b> in <b>${esc(h.chapter)}</b>
                <div class="tiny">${plural(h.n, 'time')} · ${plural(h.tests.size, 'test')}${h.details.length ? ` · e.g. “${esc(h.details[0])}”` : ''}</div></div>
                <span class="pill ${h.tests.size > 1 ? 'bad' : 'warn'}">×${h.n}</span></div>`,
              )
              .join('')
          : '<p class="muted">No repeated error habit yet. It appears once the same kind of error happens twice in a chapter (needs AI analysis).</p>'
      }
    </div>

    <div class="card">
      <h2>Mistake types by subject</h2>
      ${
        typeRows.length
          ? `<div class="table-wrap"><table><thead><tr><th>Type</th>${subjects.map((s) => `<th class="num"><span class="row" style="gap:4px;justify-content:flex-end">${subjDot(s)}${esc(s.slice(0, 4))}</span></th>`).join('')}<th class="num">Total</th></tr></thead>
            <tbody>${typeRows
              .map((t) => `<tr><td>${esc(t.label)}</td>${subjects.map((s) => `<td class="num">${cell[t.id][s] || ''}</td>`).join('')}<td class="num"><b>${t.total}</b></td></tr>`)
              .join('')}</tbody></table></div>`
          : ''
      }
      <p class="tiny">${untagged ? `${untagged} wrong/skipped questions have no tag yet: tag them in review or run the AI analysis. ` : ''}Your own tags are used first; otherwise the AI's guess.</p>
    </div>

    <div class="card">
      <h2>Error patterns</h2>
      ${
        patList.length
          ? patList
              .map((p) => {
                const topCh = Object.entries(p.chapters).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${c} (${n})`).join(', ');
                return `<details class="more" style="border-bottom:1px solid var(--border);padding:8px 0">
                  <summary style="color:var(--text)"><b>${esc(p.name)}</b> <span class="pill">${p.items.length}</span> <span class="tiny">in ${plural(p.tests.size, 'test')} · ${esc(topCh)}</span></summary>
                  ${p.items
                    .map(
                      (m) => `<div class="solution"><div class="row" style="gap:6px">${subjDot(m.q.subject)}<b>${esc(m.t.name)} · ${esc(m.q.subject)} Q${esc(m.q.qno)}</b><span class="tiny">${esc(m.q.chapter)} › ${esc(m.q.topic)}</span></div>
                      <div>${esc(m.q.ai.errorDetail || m.q.ai.whyWrong || '')}</div>${m.q.mistake ? `<span class="pill bad">${esc(MISTAKE_LABEL[m.q.mistake])}</span>` : ''}</div>`,
                    )
                    .join('')}
                </details>`;
              })
              .join('')
          : '<p class="muted">Run "Analyse mistakes" on a test report to detect error patterns.</p>'
      }
    </div>

    <div class="card">
      <h2>Weak spots that keep coming back</h2>
      <p class="tiny">Same topic wrong or skipped in 2+ different tests.</p>
      ${
        repeats.length
          ? `<div class="table-wrap"><table><thead><tr><th>Topic</th><th class="num">Tests</th><th class="num">Misses</th><th>Concepts involved</th></tr></thead><tbody>${repeats
              .slice(0, 25)
              .map(
                (e) => `<tr><td><div class="row" style="gap:6px">${subjDot(e.subject)}<b>${esc(e.topic || '(topic)')}</b></div><div class="tiny">${esc(e.chapter)}</div></td>
                <td class="num"><span class="pill bad">${e.tests.size}</span></td><td class="num">${e.n}</td><td class="tiny">${esc([...e.concepts].slice(0, 3).join('; '))}</td></tr>`,
              )
              .join('')}</tbody></table></div>`
          : '<p class="muted">Needs at least two analysed tests.</p>'
      }
    </div>`;
  typeset(body);
}
