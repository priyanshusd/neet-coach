import { SUBJECT_SLOT } from './shared/taxonomy.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toast(msg, { error = false, ms = 3200 } = {}) {
  const box = document.getElementById('toast');
  const el = document.createElement('div');
  el.className = 't' + (error ? ' err' : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

export function modal(innerHtml, { onMount } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${innerHtml}</div>`;
    document.body.appendChild(back);
    const close = (v) => {
      back.remove();
      resolve(v);
    };
    back.addEventListener('click', (e) => {
      if (e.target === back) close(null);
      const b = e.target.closest('[data-close]');
      if (b) close(b.dataset.close);
    });
    onMount?.(back.firstElementChild, close);
    typeset(back);
  });
}

export async function confirmBox(message, { ok = 'OK', danger = false } = {}) {
  const v = await modal(`
    <p>${esc(message)}</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn" data-close="no">Cancel</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-close="yes">${esc(ok)}</button>
    </div>`);
  return v === 'yes';
}

/** Render $...$ LaTeX with KaTeX (loaded from CDN; silently skipped if unavailable). */
export function typeset(el) {
  if (!el || !window.renderMathInElement) {
    if (el && !window.renderMathInElement) setTimeout(() => window.renderMathInElement && typeset(el), 600);
    return;
  }
  try {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
      ],
      throwOnError: false,
      ignoredClasses: ['no-math'],
    });
  } catch {
    /* ignore */
  }
}

export function subjDot(subject) {
  const slot = SUBJECT_SLOT[subject];
  return slot ? `<i class="dot subj-${slot}" aria-hidden="true"></i>` : '<i class="dot" style="background:var(--neutral)"></i>';
}

export function fmtDate(d) {
  if (!d) return '';
  const x = new Date(d + (d.length === 10 ? 'T00:00:00' : ''));
  return x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtNum(x, digits = 0) {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  return Number(x).toFixed(digits).replace(/\.0+$/, '');
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function resultPill(r) {
  if (r === 'correct') return '<span class="pill good">✓ Correct</span>';
  if (r === 'wrong') return '<span class="pill bad">✗ Wrong</span>';
  if (r === 'skipped') return '<span class="pill">– Skipped</span>';
  return '<span class="pill warn">? No key</span>';
}

export function loadingHtml(msg = 'Loading…') {
  return `<div class="empty"><span class="spinner"></span><p style="margin-top:10px">${esc(msg)}</p></div>`;
}

export function errorHtml(e) {
  return `<div class="callout bad">⚠️ ${esc(e?.message || e)}</div>`;
}
