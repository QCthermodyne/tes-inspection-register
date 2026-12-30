/** app.js — shell, navigation and page life-cycle. */
import { initStore, onChange, state, storage } from './core/store.js';
import { logo } from './core/logo.js';
import { $, $$, esc, norm, debounce } from './core/util.js';
import { disposeViewers } from './three/panel.js';
import { dialog, toast } from './views/ui.js';
import dashboard from './views/dashboard.js';
import register from './views/register.js';
import inventory from './views/inventory.js';
import cutting from './views/cutting.js';
import editor from './views/editor.js';
import view3d from './views/view3d.js';
import leftover from './views/leftover.js';
import reports from './views/reports.js';
import settings from './views/settings.js';

const I = { dash: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-5H3zM13 8h8V3h-8z"/>', add: '<path d="M4 6h16v12H4zM12 9v6M9 12h6"/>', inv: '<path d="M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"/>', cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8L21 18M8.5 16L21 6"/>', cube: '<path d="M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>', left: '<path d="M4 4h7v9h9v7H4z"/>', rep: '<path d="M6 2h9l4 4v16H6zM9 11h7M9 15h7M9 7h3"/>', set: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>' };
const NAV = [['dashboard', 'Dashboard', 'dash'], ['register', 'Plate Registration', 'add'], ['inventory', 'Plate Inventory', 'inv'], ['cutting', 'Cutting Management', 'cut'], ['view', '3D Cutting View', 'cube'], ['leftover', 'Leftover Inventory', 'left'], ['reports', 'Reports', 'rep'], ['settings', 'Settings', 'set']];
const PAGES = { dashboard, register, inventory, cutting, editor, view: view3d, leftover, reports, settings };
let installEvent = null, installed = false;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if ($('.store')) chrome(); });
window.addEventListener('appinstalled', () => { installEvent = null; installed = true; chrome(); toast('Plate Register is installed'); });
let page = null, cleanup = null, path = '';

export const go = h => { if (location.hash === '#/' + h) route(); else location.hash = '#/' + h; };
function shell() {
  document.body.innerHTML = `<div id="app"><aside class="side" id="side"><div class="brand"></div><nav aria-label="Main">${NAV.map(([k, t, i]) => `${k === 'reports' ? '<hr>' : ''}<a href="#/${k}" data-k="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[i]}</svg>${t}</a>`).join('')}</nav><div class="store"></div></aside>
  <div class="main"><header class="top"><button class="btn burger" aria-label="Open menu" aria-controls="side">☰</button><h1 id="title"></h1><button class="btn getapp" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>Install app</button><div class="find"><input id="find" type="search" placeholder="Search heat, plate, job, leftover ID" aria-label="Search all records" autocomplete="off"><div class="found" hidden></div></div></header><main id="view" tabindex="-1"></main></div>
  <nav class="tabs" aria-label="Quick navigation">${[['dashboard', 'Home', 'dash'], ['register', 'Register', 'add'], ['inventory', 'Plates', 'inv'], ['cutting', 'Cutting', 'cut'], ['leftover', 'Leftover', 'left']].map(([k, t, i]) => `<a href="#/${k}" data-k="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[i]}</svg>${t}</a>`).join('')}</nav></div>`;
  // Phone tables become cards: each cell carries its column name.
  new MutationObserver(() => $$('table.cards').forEach(t => { const h = [...t.tHead.rows[0].cells].map(c => c.textContent); $$('tbody td:not([data-l])', t).forEach(c => { c.dataset.l = h[c.cellIndex] || ''; }); })).observe($('#view'), { childList: true, subtree: true });
  $('.burger').onclick = e => { e.stopPropagation(); $('#side').classList.toggle('open'); };
  document.addEventListener('click', e => { if (!e.target.closest('#side')) $('#side').classList.remove('open'); if (!e.target.closest('.find')) $('.found').hidden = true; });
  $('.getapp').onclick = async () => {
    if (installEvent) { const e = installEvent; installEvent = null; await e.prompt(); return; }
    const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1), and = /Android/.test(ua);
    dialog({ title: 'Install Plate Register', cancel: '', ok: 'Close', body: `<div class="row" style="flex-wrap:nowrap"><img src="icons/icon-192.png" alt="" width="64" height="64" style="border-radius:12px;border:1px solid var(--line)"><p>It opens from its own icon, full screen, and works without internet.</p></div><ol style="margin:0;padding-left:20px;display:grid;gap:8px">${(ios ? ['Open this page in <b>Safari</b>.', 'Press the <b>Share</b> button.', 'Choose <b>Add to Home Screen</b>, then <b>Add</b>.'] : and ? ['Open this page in <b>Chrome</b>.', 'Open the Chrome menu (three dots).', 'Choose <b>Add to Home screen</b> or <b>Install app</b>.'] : ['Open this page in <b>Chrome</b> or <b>Edge</b>.', 'Press the install icon at the right end of the address bar.', 'Choose <b>Install</b>. A desktop icon is created.']).map(x => `<li>${x}</li>`).join('')}</ol>` });
  };
  $('#find').oninput = debounce(search, 120); $('#find').onfocus = search;
  $('#find').onkeydown = e => { if (e.key === 'Enter') $('.found a')?.click(); if (e.key === 'Escape') $('.found').hidden = true; };
}
function chrome() {
  const c = state.settings.company, s = storage();
  $('.brand').innerHTML = `<img src="${esc(logo())}" alt="${esc(c.name)}"><b>Plate Inventory Register</b>`;
  const st = $('.store'); st.className = 'store' + (s.volatile ? ' bad' : '');
  st.innerHTML = s.volatile ? '<b>Not saving.</b> This browser or preview blocks local storage. Open the file in Chrome or Edge.' : '<b>Saved on this device only.</b> Take regular backups in Settings.';
  $('.getapp').hidden = globalThis.__SINGLE_FILE__ || standalone() || installed;
}
function search() {
  const q = norm($('#find').value), box = $('.found'); if (!q) return box.hidden = true;
  const hit = (...v) => v.some(x => norm(x).includes(q));
  const out = [
    ...state.plates.filter(p => hit(p.id, p.heatNo, p.plateNo, p.grade)).map(p => [p.id, p.id, `${p.heatNo} / ${p.plateNo}`]),
    ...state.remnants.filter(r => hit(r.id, r.heatNo, r.plateNo, r.sourceJobNo)).map(r => [r.id, r.id, `${r.heatNo}, ${r.status}`]),
    ...state.jobs.filter(j => hit(j.id, j.jobNo, j.heatNo)).map(j => [j.id, `Job ${j.jobNo}`, `${j.id}, ${j.status}`])].slice(0, 25);
  box.innerHTML = out.length ? out.map(([id, a, b]) => `<a href="#/view/${encodeURIComponent(id)}"><b>${esc(a)}</b><span class="muted">${esc(b)}</span></a>`).join('') : '<div class="empty">No matching record.</div>'; box.hidden = false;
}
async function route(keep = false) {
  const h = location.hash.replace(/^#\/?/, '') || 'dashboard', [name, ...args] = h.split('/').map(decodeURIComponent);
  const P = PAGES[name] || dashboard, el = $('#view');
  if (page && page.leave && !keep && h !== path && !(await page.leave())) { history.replaceState(null, '', '#/' + path.split('/').map(encodeURIComponent).join('/')); return; }
  const y = keep ? el.scrollTop : 0;
  cleanup && cleanup(); cleanup = null; disposeViewers(); page = P; path = h; $('.found').hidden = true; if (!keep) $('#find').value = '';
  $('#side').classList.remove('open');
  $('#title').textContent = P.title; document.title = `${P.title} – Plate Inventory Register`;
  const k = name === 'editor' ? 'cutting' : name in PAGES ? name : 'dashboard';
  $$('.side nav a,.tabs a').forEach(a => { const on = a.dataset.k === k; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  el.innerHTML = ''; cleanup = P.render(el, args) || null; el.scrollTop = y;
}
window.addEventListener('beforeunload', e => { if (page && page.unsaved && page.unsaved()) e.preventDefault(); });
(async () => {
  await initStore(); shell(); chrome();
  onChange(() => { chrome(); if (page && page.live) route(true); });
  window.addEventListener('hashchange', () => route()); route();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !globalThis.__SINGLE_FILE__) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.documentElement.dataset.ready = '1';
})().catch(e => { document.body.innerHTML = `<div style="padding:40px;font:16px system-ui"><h1>The application could not start</h1><p>${esc(e.message)}</p></div>`; console.error(e); });
