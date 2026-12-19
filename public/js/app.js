import { getPasscode, setPasscode, api } from './api.js';
import { loadAll, loadCached, flushCards } from './state.js';
import { esc, toast, errorHtml, loadingHtml } from './ui.js';
import { bindCharts } from './charts.js';

const ROUTES = {
  home: () => import('./views/home.js'),
  tests: () => import('./views/tests.js'),
  new: () => import('./views/newtest.js'),
  review: () => import('./views/review.js'),
  test: () => import('./views/report.js'),
  insights: () => import('./views/insights.js'),
  revise: () => import('./views/revise.js'),
  plan: () => import('./views/plan.js'),
  settings: () => import('./views/settings.js'),
};

const NAV = [
  { r: 'home', label: 'Home', ic: '🏠' },
  { r: 'tests', label: 'Tests', ic: '📝' },
  { r: 'insights', label: 'Insights', ic: '📊' },
  { r: 'revise', label: 'Revise', ic: '🧠' },
  { r: 'plan', label: 'Plan', ic: '🗓️' },
];

const app = document.getElementById('app');
let cleanup = null;

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  const [route = 'home', ...rest] = path.split('/').filter(Boolean);
  return { route: ROUTES[route] ? route : 'home', args: rest, query: new URLSearchParams(query) };
}

function shell() {
  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="#/home"><span class="logo">650+</span> NEET Coach</a>
        <nav class="topnav">${NAV.map((n) => `<a href="#/${n.r}" data-r="${n.r}">${n.label}</a>`).join('')}</nav>
        <span class="spacer"></span>
        <a class="btn small primary" href="#/new">＋ New test</a>
        <a class="iconbtn" href="#/settings" title="Settings" aria-label="Settings">⚙️</a>
      </header>
      <main id="main"></main>
      <nav class="tabbar">${NAV.map(
        (n) => `<a href="#/${n.r}" data-r="${n.r}"><span class="ic" aria-hidden="true">${n.ic}</span>${n.label}</a>`,
      ).join('')}</nav>
    </div>`;
}

async function route() {
  const { route, args, query } = parseHash();
  for (const a of document.querySelectorAll('[data-r]')) {
    const active = a.dataset.r === route || (route === 'test' && a.dataset.r === 'tests') || (route === 'review' && a.dataset.r === 'tests');
    a.classList.toggle('active', active);
  }
  // Fresh <main> per route so listeners from the previous screen never leak.
  const old = document.getElementById('main');
  const main = old.cloneNode(false);
  old.replaceWith(main);
  if (typeof cleanup === 'function') {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
  }
  cleanup = null;
  main.innerHTML = loadingHtml();
  window.scrollTo(0, 0);
  try {
    const mod = await ROUTES[route]();
    cleanup = await mod.render(main, { args, query });
    bindCharts(main);
  } catch (e) {
    console.error(e);
    main.innerHTML = errorHtml(e);
  }
}

function loginScreen(message = '') {
  app.innerHTML = `
    <div class="login">
      <div class="card">
        <div class="brand" style="margin-bottom:10px"><span class="logo">650+</span> NEET Coach</div>
        <p class="muted">Enter your passcode to open your prep space.</p>
        ${message ? `<div class="callout bad" style="margin-bottom:10px">${esc(message)}</div>` : ''}
        <form id="login">
          <label class="field"><span>Passcode</span><input type="password" name="p" autocomplete="current-password" required autofocus /></label>
          <button class="btn primary block" type="submit">Open</button>
        </form>
      </div>
    </div>`;
  document.getElementById('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = new FormData(e.target).get('p');
    setPasscode(p);
    try {
      await api('/api/login', { method: 'POST' });
      await start();
    } catch (err) {
      setPasscode('');
      loginScreen(err.status === 401 ? 'Wrong passcode.' : err.message);
    }
  });
}

async function start() {
  app.innerHTML = loadingHtml('Loading your data…');
  try {
    await loadAll();
  } catch (e) {
    if (e.status === 401) return loginScreen();
    if (!loadCached()) {
      app.innerHTML = `<div class="login">${errorHtml(e)}<button class="btn" onclick="location.reload()">Retry</button></div>`;
      return;
    }
    toast('Offline: showing your last saved copy', { error: true, ms: 5000 });
  }
  shell();
  window.removeEventListener('hashchange', route);
  window.addEventListener('hashchange', route);
  if (!location.hash) location.hash = '#/home';
  else route();
}

window.addEventListener('auth-failed', () => {
  setPasscode('');
  loginScreen('Your session expired. Enter the passcode again.');
});

window.addEventListener('beforeunload', () => flushCards());

if (getPasscode()) start();
else loginScreen();

export function logout() {
  setPasscode('');
  localStorage.removeItem('neet.cache');
  loginScreen();
}
