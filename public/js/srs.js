// Spaced repetition (SM-2 style). Ratings: 0 Again, 1 Hard, 2 Good, 3 Easy.
// New card intervals: Good -> 1 day, then ~3, ~7, ~17, ~40 … (Easy grows faster, Hard slower).
import { todayStr, addDays } from './shared/scoring.js';

export function previewIntervals(card) {
  return [0, 1, 2, 3].map((g) => schedule({ ...card }, g).interval);
}

export function schedule(card, grade) {
  const c = card;
  const today = todayStr();
  c.ease = c.ease || 2.5;
  c.reps = c.reps || 0;
  c.interval = c.interval || 0;

  if (grade === 0) {
    c.lapses = (c.lapses || 0) + 1;
    c.reps = 0;
    c.interval = 0;
    c.ease = Math.max(1.3, c.ease - 0.2);
    c.due = today; // comes back in this session
  } else {
    let next;
    if (c.reps === 0) next = grade === 1 ? 1 : grade === 2 ? 1 : 3;
    else if (c.reps === 1) next = grade === 1 ? 2 : grade === 2 ? 3 : 5;
    else next = Math.round(c.interval * (grade === 1 ? 1.2 : grade === 2 ? c.ease : c.ease * 1.3));
    if (c.reps >= 2 && grade > 1) next = Math.max(next, c.interval + 1);
    if (grade === 1) c.ease = Math.max(1.3, c.ease - 0.15);
    if (grade === 3) c.ease = c.ease + 0.15;
    c.interval = Math.min(next, 180);
    c.reps += 1;
    c.due = addDays(today, c.interval);
  }
  c.last = today;
  if (!c.firstSeen) c.firstSeen = today;
  return c;
}

export function isNew(c) {
  return !c.last;
}

/** Today's queue: due reviews first (most overdue first), then new cards up to the daily cap. */
export function buildQueue(cards, settings, filter = () => true) {
  const today = todayStr();
  const pool = cards.filter((c) => !c.suspended && filter(c));
  const due = pool
    .filter((c) => !isNew(c) && c.due <= today)
    .sort((a, b) => String(a.due).localeCompare(String(b.due)))
    .slice(0, settings.dailyReviewCards);
  const newToday = cards.filter((c) => c.firstSeen === today).length;
  const allowNew = Math.max(0, settings.dailyNewCards - newToday);
  const fresh = pool
    .filter(isNew)
    .sort((a, b) => String(a.created).localeCompare(String(b.created)))
    .slice(0, allowNew);
  return [...due, ...fresh];
}

export function dueCounts(cards, settings) {
  const today = todayStr();
  const live = cards.filter((c) => !c.suspended);
  const due = live.filter((c) => !isNew(c) && c.due <= today).length;
  const newToday = cards.filter((c) => c.firstSeen === today).length;
  const fresh = Math.min(live.filter(isNew).length, Math.max(0, settings.dailyNewCards - newToday));
  return { due: Math.min(due, settings.dailyReviewCards), fresh, totalNew: live.filter(isNew).length };
}

/** Number of cards due on each of the next n days (day 0 includes overdue). */
export function forecast(cards, n = 14) {
  const today = todayStr();
  const out = [];
  for (let i = 0; i < n; i++) out.push({ date: addDays(today, i), count: 0 });
  for (const c of cards) {
    if (c.suspended || isNew(c)) continue;
    const idx = c.due <= today ? 0 : Math.round((new Date(c.due) - new Date(today)) / 86400000);
    if (idx >= 0 && idx < n) out[idx].count++;
  }
  return out;
}

export function fmtInterval(days) {
  if (!days) return '<10m';
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1)}y`;
}
