// Small dependency-free SVG charts: line (trend), bars (forecast), sparkline, stacked result bar.
// Colour follows the entity (fixed subject slots), 2px lines, >=8px markers, recessive grid,
// a hover crosshair + tooltip on lines, per-bar tooltips on bars.
import { esc } from './ui.js';

const registry = new Map();
let seq = 0;

function tip() {
  return document.getElementById('tooltip');
}
function showTip(html, x, y) {
  const t = tip();
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let left = x + 14;
  let top = y + 14;
  if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
  t.style.left = `${Math.max(8, left)}px`;
  t.style.top = `${Math.max(8, top)}px`;
}
function hideTip() {
  tip().hidden = true;
}

/**
 * series: [{ name, color: 'var(--series-1)', points: [{ i, y (0..1 or null) }] }]
 * labels: x-axis labels (one per index), tips: optional per-index title
 */
export function lineChart({ series, labels, target = null, targetLabel = 'Target', height = 220, yFmt = (v) => `${Math.round(v * 100)}%` }) {
  const id = `c${++seq}`;
  const W = 520;
  const H = height;
  const m = { l: 40, r: 96, t: 12, b: 30 };
  const n = labels.length;
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const x = (i) => m.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v) => m.t + ih - v * ih;

  let g = '';
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
  }
  let axis = '';
  for (const v of [0, 0.5, 1]) axis += `<text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${yFmt(v)}</text>`;
  const step = Math.max(1, Math.ceil(n / 6));
  labels.forEach((lab, i) => {
    if (i % step === 0 || i === n - 1) axis += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>`;
  });

  let tgt = '';
  if (target !== null && target !== undefined) {
    tgt = `<line x1="${m.l}" x2="${W - m.r}" y1="${y(target)}" y2="${y(target)}" stroke="var(--text-3)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  }

  let lines = '';
  const ends = [];
  for (const s of series) {
    const pts = s.points.filter((p) => p.y !== null && p.y !== undefined);
    if (!pts.length) continue;
    const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
    lines += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    for (const p of pts) {
      lines += `<circle cx="${x(p.i)}" cy="${y(p.y)}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`;
    }
    const last = pts[pts.length - 1];
    ends.push({ name: s.name, yy: y(last.y), x: x(last.i), val: yFmt(last.y) });
  }
  // direct end labels, nudged apart
  ends.sort((a, b) => a.yy - b.yy);
  for (let k = 1; k < ends.length; k++) if (ends[k].yy - ends[k - 1].yy < 13) ends[k].yy = ends[k - 1].yy + 13;
  let endLbl = '';
  if (series.length <= 4) {
    for (const e of ends) endLbl += `<text class="lbl" x="${W - m.r + 8}" y="${e.yy + 4}">${esc(e.name)} ${esc(e.val)}</text>`;
  }
  if (target !== null && target !== undefined) {
    endLbl += `<text x="${W - m.r + 8}" y="${y(target) + 4}" style="fill:var(--text-3)">${esc(targetLabel)}</text>`;
  }

  registry.set(id, { type: 'line', series, labels, x, y, W, H, m, yFmt, n });

  const legend =
    series.length >= 2
      ? `<div class="viz-legend">${series
          .map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`)
          .join('')}${target !== null && target !== undefined ? `<span><i class="dash"></i>${esc(targetLabel)}</span>` : ''}</div>`
      : '';

  return `<div class="viz" data-chart="${id}">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend chart">
      <g class="grid">${g}</g>${tgt}<g class="axis">${axis}</g>${lines}${endLbl}
      <line class="xhair" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="var(--text-3)" stroke-width="1" visibility="hidden"/>
      <rect class="hit" x="${m.l - 10}" y="0" width="${iw + 20}" height="${H}" fill="transparent"/>
    </svg>${legend}</div>`;
}

/** data: [{ label, value, tip }] vertical bars. */
export function barChart({ data, height = 160, color = 'var(--seq-3)', fmt = (v) => String(v) }) {
  const id = `c${++seq}`;
  const W = 520;
  const H = height;
  const m = { l: 30, r: 8, t: 16, b: 26 };
  const n = data.length;
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const max = Math.max(1, ...data.map((d) => d.value));
  const bw = Math.min(36, iw / n - 4);
  const x = (i) => m.l + (i + 0.5) * (iw / n);
  const y = (v) => m.t + ih - (v / max) * ih;
  let bars = '';
  data.forEach((d, i) => {
    const h = Math.max(0, m.t + ih - y(d.value));
    const bx = x(i) - bw / 2;
    if (h > 0) {
      const r = Math.min(4, h, bw / 2);
      bars += `<path d="M${bx},${m.t + ih} V${y(d.value) + r} Q${bx},${y(d.value)} ${bx + r},${y(d.value)} H${bx + bw - r} Q${bx + bw},${y(d.value)} ${bx + bw},${y(d.value) + r} V${m.t + ih} Z" fill="${color}"/>`;
    }
    if (d.value && (n <= 14)) bars += `<text class="lbl" x="${x(i)}" y="${y(d.value) - 4}" text-anchor="middle">${esc(fmt(d.value))}</text>`;
    bars += `<rect class="hitbar" data-i="${i}" x="${x(i) - iw / n / 2}" y="${m.t}" width="${iw / n}" height="${ih}" fill="transparent"/>`;
  });
  let axis = `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>`;
  const step = Math.max(1, Math.ceil(n / 7));
  data.forEach((d, i) => {
    if (i % step === 0) axis += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  registry.set(id, { type: 'bar', data });
  return `<div class="viz" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart"><g class="axis">${axis}</g>${bars}</svg></div>`;
}

/** Tiny accuracy sparkline, values 0..1 (nulls skipped). */
export function sparkline(values, color = 'var(--accent)') {
  const pts = values.map((v, i) => ({ v, i })).filter((p) => p.v !== null && p.v !== undefined);
  if (!pts.length) return '<span class="tiny">–</span>';
  const W = 84;
  const H = 24;
  const n = values.length;
  const x = (i) => (n <= 1 ? W / 2 : 4 + (i * (W - 8)) / (n - 1));
  const y = (v) => 3 + (1 - v) * (H - 6);
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  const title = values.map((v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`)).join(' → ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-label="Accuracy trend ${esc(title)}"><title>Accuracy by test: ${esc(title)}</title>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${x(last.i)}" cy="${y(last.v)}" r="3" fill="${color}"/></svg>`;
}

/** Horizontal stacked result bar: correct / wrong / skipped, with status colours + text labels nearby. */
export function resultBar(st) {
  const total = st.correct + st.wrong + st.skipped || 1;
  const seg = (v, color, label) =>
    v ? `<i style="width:${(v / total) * 100}%;background:${color}" title="${label}: ${v}"></i>` : '';
  return `<div class="stackbar" role="img" aria-label="${st.correct} correct, ${st.wrong} wrong, ${st.skipped} skipped">
    ${seg(st.correct, 'var(--good)', 'Correct')}${seg(st.wrong, 'var(--critical)', 'Wrong')}${seg(st.skipped, 'var(--neutral)', 'Skipped')}
  </div>`;
}

/** Attach hover behaviour to any charts rendered inside root. */
export function bindCharts(root) {
  for (const el of root.querySelectorAll('[data-chart]')) {
    const cfg = registry.get(el.dataset.chart);
    if (!cfg || el.dataset.bound) continue;
    el.dataset.bound = '1';
    const svg = el.querySelector('svg');
    if (cfg.type === 'line') {
      const xh = svg.querySelector('.xhair');
      const hit = svg.querySelector('.hit');
      const move = (ev) => {
        const pt = svg.createSVGPoint();
        pt.x = ev.clientX;
        pt.y = ev.clientY;
        const loc = pt.matrixTransform(svg.getScreenCTM().inverse());
        let best = 0;
        let bd = Infinity;
        for (let i = 0; i < cfg.n; i++) {
          const d = Math.abs(cfg.x(i) - loc.x);
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
        xh.setAttribute('x1', cfg.x(best));
        xh.setAttribute('x2', cfg.x(best));
        xh.setAttribute('visibility', 'visible');
        const rows = cfg.series
          .map((s) => {
            const p = s.points.find((q) => q.i === best);
            if (!p || p.y === null || p.y === undefined) return '';
            return `<div class="r"><span><i class="dot" style="background:${s.color}"></i> ${esc(s.name)}</span><b>${esc(p.tip || cfg.yFmt(p.y))}</b></div>`;
          })
          .join('');
        showTip(`<b>${esc(cfg.labels[best])}</b>${rows}`, ev.clientX, ev.clientY);
      };
      hit.addEventListener('pointermove', move);
      hit.addEventListener('pointerdown', move);
      hit.addEventListener('pointerleave', () => {
        xh.setAttribute('visibility', 'hidden');
        hideTip();
      });
    } else if (cfg.type === 'bar') {
      for (const r of svg.querySelectorAll('.hitbar')) {
        const d = cfg.data[Number(r.dataset.i)];
        const show = (ev) => showTip(`<b>${esc(d.label)}</b><div>${esc(d.tip || d.value)}</div>`, ev.clientX, ev.clientY);
        r.addEventListener('pointermove', show);
        r.addEventListener('pointerdown', show);
        r.addEventListener('pointerleave', hideTip);
      }
    }
  }
}

export function subjectColor(subject) {
  const slot = { Physics: 1, Chemistry: 2, Biology: 3, Mathematics: 4 }[subject];
  return slot ? `var(--series-${slot})` : 'var(--text-3)';
}
