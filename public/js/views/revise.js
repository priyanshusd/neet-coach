import { S, settings, touchCard, addCard, removeCard, flushCards } from '../state.js';
import { esc, $, typeset, modal, toast, subjDot, confirmBox, fmtDate } from '../ui.js';
import { buildQueue, schedule, previewIntervals, fmtInterval, dueCounts, isNew } from '../srs.js';
import { CARD_TYPES, SUBJECT_ORDER, chaptersOf } from '../shared/taxonomy.js';
import { todayStr } from '../shared/scoring.js';

const FILTER_KEYS = ['subject', 'division', 'chapter', 'topic', 'concept'];

export async function render(main, { query }) {
  const tab = query.get('tab') || 'review';
  const fkey = FILTER_KEYS.find((k) => query.get(k));
  const fval = fkey ? query.get(fkey) : '';
  const filter = fkey ? (c) => (c[fkey] || '') === fval : () => true;

  main.innerHTML = `
    <div class="page-head">
      <div><h1>Revise</h1><p class="muted">${S.cards.length} memory cards${fkey ? ` · filtered: <b>${esc(fval)}</b> <a href="#/revise">clear</a>` : ''}</p></div>
      <div class="seg"><button data-tab="review" class="${tab === 'review' ? 'on' : ''}">Today's cards</button><button data-tab="browse" class="${tab === 'browse' ? 'on' : ''}">All cards</button></div>
    </div>
    <div id="body"></div>`;
  main.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const q = new URLSearchParams(query);
    q.set('tab', b.dataset.tab);
    location.hash = `#/revise?${q}`;
  });
  const body = $('#body', main);
  if (tab === 'browse') return renderBrowse(body, filter);
  return renderSession(body, filter, fkey);
}

function renderSession(body, filter, filtered) {
  const st = settings();
  let queue = buildQueue(S.cards, st, filter);
  let cram = false;
  let done = 0;
  const tally = [0, 0, 0, 0];

  const start = () => {
    if (!queue.length) {
      const pool = S.cards.filter((c) => !c.suspended && filter(c));
      const counts = dueCounts(S.cards, st);
      body.innerHTML = `<div class="card empty">
        <div class="big">${done ? '🎉' : '✅'}</div>
        <h2>${done ? `Session done: ${done} cards` : 'Nothing due right now'}</h2>
        ${done ? `<p class="muted">Again ${tally[0]} · Hard ${tally[1]} · Good ${tally[2]} · Easy ${tally[3]}</p>` : ''}
        ${!filtered && counts.totalNew > counts.fresh ? `<p class="tiny">${counts.totalNew - counts.fresh} new cards wait for later days (daily new-card limit: ${st.dailyNewCards}).</p>` : ''}
        ${filtered && pool.length ? `<button class="btn primary" id="cram">Practise all ${pool.length} cards in this filter anyway</button>` : ''}
        ${!S.cards.length ? '<p class="muted">Cards are created when you analyse a test\'s mistakes.</p>' : ''}
      </div>`;
      const cb = $('#cram', body);
      if (cb)
        cb.addEventListener('click', () => {
          queue = S.cards.filter((c) => !c.suspended && filter(c)).sort(() => Math.random() - 0.5);
          cram = true;
          next();
        });
      flushCards();
      return;
    }
    next();
  };

  const next = () => {
    if (!queue.length) return start();
    const card = queue[0];
    const iv = previewIntervals(card);
    body.innerHTML = `
      <div class="row between" style="margin-bottom:8px">
        <span class="tiny">${queue.length} left${cram ? ' · practice mode' : ''} · ${done} done</span>
        <span class="row" style="gap:6px">${subjDot(card.subject)}<span class="tiny">${esc(card.chapter || '')}${card.topic ? ' › ' + esc(card.topic) : ''}</span></span>
      </div>
      <div class="card flash" id="flash">
        <div><span class="pill accent">${esc(CARD_TYPES[card.type] || card.type)}</span> ${isNew(card) ? '<span class="pill">new</span>' : ''}</div>
        <div class="front" style="margin-top:12px">${esc(card.front)}</div>
        <div class="back" id="back" hidden>${esc(card.back)}</div>
        <p class="tiny" id="hint" style="margin-top:16px">Tap to show answer</p>
      </div>
      <div class="grades" id="grades" hidden>
        <button class="btn g-again" data-g="0">Again<small>${fmtInterval(iv[0])}</small></button>
        <button class="btn g-hard" data-g="1">Hard<small>${fmtInterval(iv[1])}</small></button>
        <button class="btn g-good" data-g="2">Good<small>${fmtInterval(iv[2])}</small></button>
        <button class="btn g-easy" data-g="3">Easy<small>${fmtInterval(iv[3])}</small></button>
      </div>
      <div class="row" style="justify-content:center;margin-top:10px">
        <button class="btn small" id="edit">✏️ Edit</button><button class="btn small" id="skip">Skip</button>
      </div>`;
    typeset(body);
    const reveal = () => {
      $('#back', body).hidden = false;
      $('#hint', body).hidden = true;
      $('#grades', body).hidden = false;
    };
    $('#flash', body).addEventListener('click', reveal);
    $('#grades', body).addEventListener('click', (e) => {
      const b = e.target.closest('[data-g]');
      if (b) grade(Number(b.dataset.g));
    });
    $('#skip', body).addEventListener('click', () => {
      queue.push(queue.shift());
      next();
    });
    $('#edit', body).addEventListener('click', async () => {
      if (await editCard(card)) next();
    });
  };

  const grade = (g) => {
    const card = queue.shift();
    schedule(card, g);
    touchCard(card);
    tally[g]++;
    done++;
    if (g === 0) queue.splice(Math.min(3, queue.length), 0, card); // see it again shortly
    next();
  };

  const onKey = (e) => {
    if (!document.body.contains(body) || e.target.closest('input,textarea,select')) return;
    const grades = $('#grades', body);
    if (!grades) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      $('#flash', body)?.click();
    } else if (!grades.hidden && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  start();
  return () => {
    document.removeEventListener('keydown', onKey);
    flushCards();
  };
}

function renderBrowse(body, filter) {
  let q = '';
  const draw = () => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = S.cards
      .filter(filter)
      .filter((c) => words.every((w) => `${c.front} ${c.back} ${c.chapter} ${c.topic} ${c.subject}`.toLowerCase().includes(w)))
      .sort((a, b) => String(b.created).localeCompare(String(a.created)));
    $('#list', body).innerHTML = list.length
      ? list
          .slice(0, 200)
          .map(
            (c) => `<div class="qrow" ${c.suspended ? 'style="opacity:.55"' : ''}>
          <div class="qhead">${subjDot(c.subject)}<span class="pill accent">${esc(CARD_TYPES[c.type] || c.type)}</span><span class="tiny">${esc(c.chapter || '')}${c.topic ? ' › ' + esc(c.topic) : ''}</span>
            <span class="tiny" style="margin-left:auto">${isNew(c) ? 'new' : `due ${fmtDate(c.due)} · every ${fmtInterval(c.interval)}`}</span></div>
          <div style="margin-top:6px"><b>${esc(c.front)}</b></div>
          <div class="muted" style="margin-top:4px">${esc(c.back)}</div>
          <div class="row" style="margin-top:6px"><button class="btn small" data-edit="${c.id}">Edit</button>
          <button class="btn small" data-susp="${c.id}">${c.suspended ? 'Unsuspend' : 'Suspend'}</button>
          <button class="btn small danger" data-del="${c.id}">Delete</button></div></div>`,
          )
          .join('') + (list.length > 200 ? `<p class="tiny">Showing 200 of ${list.length}. Search to narrow down.</p>` : '')
      : '<div class="empty">No cards match.</div>';
    typeset($('#list', body));
  };
  body.innerHTML = `
    <div class="row" style="margin-bottom:12px"><input id="search" placeholder="Search cards…" style="flex:1;min-width:180px" /><button class="btn primary" id="new">＋ New card</button></div>
    <div id="list"></div>`;
  $('#search', body).addEventListener('input', (e) => {
    q = e.target.value;
    draw();
  });
  $('#new', body).addEventListener('click', async () => {
    const card = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type: 'concept', front: '', back: '', subject: 'Physics', division: '', chapter: '', topic: '', concept: '',
      created: todayStr(), due: todayStr(), interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null, edited: true,
    };
    if (await editCard(card, true)) {
      addCard(card);
      draw();
    }
  });
  body.addEventListener('click', async (e) => {
    const id = e.target.dataset.edit || e.target.dataset.susp || e.target.dataset.del;
    if (!id) return;
    const card = S.cards.find((c) => c.id === id);
    if (!card) return;
    if (e.target.dataset.edit) {
      if (await editCard(card)) draw();
    } else if (e.target.dataset.susp) {
      card.suspended = !card.suspended;
      touchCard(card);
      draw();
    } else if (e.target.dataset.del) {
      if (await confirmBox('Delete this card?', { ok: 'Delete', danger: true })) {
        removeCard(id);
        draw();
      }
    }
  });
  draw();
  return () => flushCards();
}

async function editCard(card, isNewCard = false) {
  const res = await modal(
    `<h2>${isNewCard ? 'New card' : 'Edit card'}</h2>
    <div class="edit-grid">
      <label class="field"><span>Type</span><select id="ec-type">${Object.entries(CARD_TYPES).map(([k, v]) => `<option value="${k}" ${k === card.type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Subject</span><select id="ec-subj">${SUBJECT_ORDER.map((s) => `<option ${s === card.subject ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Chapter</span><input id="ec-ch" list="ec-chs" value="${esc(card.chapter)}" /><datalist id="ec-chs">${chaptersOf(card.subject).map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <label class="field"><span>Front (question)</span><textarea id="ec-front">${esc(card.front)}</textarea></label>
    <label class="field"><span>Back (answer) · use $...$ for formulas</span><textarea id="ec-back">${esc(card.back)}</textarea></label>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close="cancel">Cancel</button><button class="btn primary" id="ec-save">Save</button></div>`,
    {
      onMount: (el, close) => {
        $('#ec-save', el).addEventListener('click', () => {
          const front = $('#ec-front', el).value.trim();
          const back = $('#ec-back', el).value.trim();
          if (!front || !back) return toast('Front and back are both needed', { error: true });
          Object.assign(card, {
            type: $('#ec-type', el).value,
            subject: $('#ec-subj', el).value,
            chapter: $('#ec-ch', el).value.trim(),
            front,
            back,
            edited: true,
          });
          if (!isNewCard) touchCard(card);
          close('saved');
        });
      },
    },
  );
  return res === 'saved';
}
