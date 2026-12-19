// Expandable drill-down table: Subject -> Division -> Chapter -> Topic -> Concept.
import { esc, subjDot } from '../ui.js';
import { fmtPct, LEVELS, LEVEL_LABEL } from '../shared/scoring.js';
import { sparkline, subjectColor } from '../charts.js';

const SORTS = {
  priority: (a, b) => b.priority - a.priority || b.stats.lost - a.stats.lost,
  lost: (a, b) => b.stats.lost - a.stats.lost,
  accuracy: (a, b) => (a.stats.accuracy ?? 2) - (b.stats.accuracy ?? 2),
  questions: (a, b) => b.stats.n - a.stats.n,
};

export function mountTree(container, tree, { showTrend = false, sort = 'priority', openLevel = 0 } = {}) {
  const expanded = new Set(tree.all.filter((n) => LEVELS.indexOf(n.level) < openLevel).map((n) => n.key));
  const maxPriority = Math.max(1, ...tree.all.filter((n) => n.level === 'chapter').map((n) => n.priority));

  const rowsFor = (nodes, depth) => {
    let html = '';
    for (const n of [...nodes].sort(SORTS[sort])) {
      const hasKids = n.kids.length > 0;
      const open = expanded.has(n.key);
      const st = n.stats;
      const subject = n.path[0];
      const accSeries = n.series.map((p) => p.s.accuracy);
      const pr = Math.min(100, (n.priority / maxPriority) * 100);
      html += `<tr class="lvl-${depth} ${hasKids ? 'clickable' : ''}" data-node="${esc(n.key)}">
        <td><div class="tree-name"><span class="tw">${hasKids ? (open ? '▾' : '▸') : ''}</span>${depth === 0 ? subjDot(subject) : ''}<span>${esc(n.name)}${
          n.repeat > 1 ? ` <span class="pill bad" title="Lost marks here in ${n.repeat} different tests">×${n.repeat} tests</span>` : ''
        }${st.easyWrong ? ` <span class="pill warn" title="Easy questions answered wrong">${st.easyWrong} easy ✗</span>` : ''}</span></div></td>
        <td class="num">${st.n}</td>
        <td class="num">${fmtPct(st.accuracy)}</td>
        <td class="num">${st.max ? `${st.score}/${st.max}` : '–'}</td>
        <td class="num"><b>${st.lost || 0}</b></td>
        <td class="num">${st.negLost ? `−${st.negLost}` : '0'}</td>
        ${showTrend ? `<td>${n.series.length > 1 ? sparkline(accSeries, subjectColor(subject)) : '<span class="tiny">1 test</span>'}</td>` : ''}
        <td style="min-width:70px"><div class="bar-track" title="Priority score ${n.priority.toFixed(1)}"><i style="width:${pr}%;background:${n.priority > 0 ? 'var(--critical)' : 'var(--neutral)'}"></i></div></td>
      </tr>`;
      if (hasKids && open) html += rowsFor(n.kids, depth + 1);
    }
    return html;
  };

  const draw = () => {
    container.innerHTML = tree.roots.length
      ? `<div class="table-wrap"><table>
        <thead><tr><th>${LEVELS.map((l) => LEVEL_LABEL[l]).join(' › ')}</th><th class="num">Qs</th><th class="num">Accuracy</th><th class="num">Score</th><th class="num" title="Max marks minus marks scored">Marks lost</th><th class="num">−ve</th>${
          showTrend ? '<th>Accuracy trend</th>' : ''
        }<th>Priority</th></tr></thead>
        <tbody>${rowsFor(tree.roots, 0)}</tbody></table></div>
        <p class="tiny" style="margin-top:8px">Tap a row to drill down. <b>Marks lost</b> = max marks − marks scored (wrong answers cost 5 vs. a correct answer; skips cost 4). <b>Priority</b> weighs marks lost (recent tests count more), repeats across tests and easy questions missed.</p>`
      : '<div class="empty">No analysed questions yet.</div>';
  };

  container.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-node]');
    if (!tr) return;
    const key = tr.dataset.node;
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    draw();
  });

  draw();
  return {
    setSort(s) {
      sort = s;
      draw();
    },
    expandAll(level) {
      expanded.clear();
      for (const n of tree.all) if (LEVELS.indexOf(n.level) < level) expanded.add(n.key);
      draw();
    },
  };
}
