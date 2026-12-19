import { S, deleteTest } from '../state.js';
import { esc, fmtDate, confirmBox, toast } from '../ui.js';
import { testKpis, fmtPct } from '../shared/scoring.js';
import { resultBar } from '../charts.js';
import { asTest, equiv720 } from './common.js';

const KIND = { full: 'Full mock', chapter: 'Chapter / part test', past: 'Past paper', other: 'Other' };

export async function render(main) {
  const tests = [...S.index.tests].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  main.innerHTML = `
    <div class="page-head">
      <div><h1>Tests</h1><p class="muted">${tests.length} test${tests.length === 1 ? '' : 's'}</p></div>
      <a class="btn primary" href="#/new">＋ New test</a>
    </div>
    ${
      tests.length
        ? tests.map(row).join('')
        : `<div class="card empty"><div class="big">📝</div><p>No tests yet.</p><a class="btn primary" href="#/new">Add your first test</a></div>`
    }`;

  main.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    e.preventDefault();
    const t = S.index.tests.find((x) => x.id === b.dataset.del);
    if (!(await confirmBox(`Delete "${t?.name}"? Its photos are removed too. Memory cards made from it are kept.`, { ok: 'Delete', danger: true }))) return;
    await deleteTest(b.dataset.del, false);
    toast('Test deleted');
    render(main);
  });
}

function row(t) {
  const k = testKpis(asTest(t)).overall;
  const link = t.status === 'reviewed' ? `#/test/${t.id}` : t.status === 'review' ? `#/review/${t.id}` : `#/new?resume=${t.id}`;
  const status =
    t.status === 'reviewed'
      ? ''
      : t.status === 'review'
        ? '<span class="pill warn">Needs review</span>'
        : '<span class="pill">Not processed</span>';
  return `
    <div class="card">
      <div class="row between">
        <a href="${link}" style="color:inherit;flex:1;min-width:0">
          <b>${esc(t.name)}</b> ${status}
          <div class="tiny">${fmtDate(t.date)} · ${KIND[t.kind] || ''} · ${(t.q || []).length} questions · ${(t.subjects || []).join(', ')}</div>
        </a>
        <button class="iconbtn" data-del="${t.id}" title="Delete test" aria-label="Delete test">🗑️</button>
      </div>
      ${
        t.status === 'reviewed' && k.max
          ? `<div class="row" style="margin-top:8px;gap:14px">
              <div><b class="num" style="font-size:20px">${k.score}</b><span class="muted">/${k.max}</span> <span class="tiny">≈${equiv720(k)}/720</span></div>
              <span class="tiny">acc ${fmtPct(k.accuracy)} · −${k.negLost} negative</span>
            </div>
            <div style="margin-top:6px">${resultBar(k)}</div>
            <div class="tiny" style="margin-top:4px">✓ ${k.correct} correct · ✗ ${k.wrong} wrong · – ${k.skipped} skipped</div>`
          : ''
      }
    </div>`;
}
