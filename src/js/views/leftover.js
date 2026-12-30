import { state } from '../core/store.js';
import { $, $$, esc, norm, mm, kg, m2, fdate, debounce, num } from '../core/util.js';
import { isLive, plateGeometry, byPlate, scrapStock, setReserved } from '../services/inventory.js';
import { pill, act, askReason, toast, kv } from './ui.js';
import { svgThumb } from './drawing.js';
let F = { q: '', st: 'live', l: '', w: '' };
import * as R from '../geometry/region.js';
export default {
  title: 'Leftover Inventory', live: true,
  render(el) {
    el.innerHTML = `<section class="card"><div class="body filters"><label class="f"><span>Search</span><input type="search" name="q" value="${esc(F.q)}" placeholder="Remnant ID, heat, grade, thickness, job no."></label><label class="f"><span>Status</span><select name="st">${[['live', 'In stock'], ['Available', 'Available'], ['Reserved', 'Reserved'], ['Partially Consumed', 'Partially consumed'], ['Consumed', 'Consumed'], ['Scrapped', 'Scrapped'], ['all', 'All']].map(([v, t]) => `<option value="${v}"${v === F.st ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f"><span>Must fit length (mm)</span><input type="number" min="0" name="l" value="${F.l}"></label><label class="f"><span>and width (mm)</span><input type="number" min="0" name="w" value="${F.w}"></label><p class="small muted">Fit is tested against the real shape, in both directions.</p></div></section><p class="muted small" data-n style="margin:14px 2px 10px"></p><div class="lefts" data-g></div>`;
    const draw = () => {
      const q = norm(F.q), L = +F.l, W = +F.w;
      const rows = state.remnants.filter(r => (F.st === 'all' || (F.st === 'live' ? isLive(r) : r.status === F.st)) && (!q || [r.id, r.plateId, r.heatNo, r.plateNo, r.grade, r.thickness + 'mm', r.sourceJobNo].some(v => norm(v).includes(q))) && (!(L || W) || R.rectFits(r.geometry, L || W, W || L))).reverse();
      $('[data-n]', el).textContent = `${num(rows.length)} leftover piece${rows.length === 1 ? '' : 's'}, ${kg(rows.reduce((s, r) => s + r.weight, 0))} kg. Grey outline shows where the piece sits in the original plate.`;
      $('[data-g]', el).innerHTML = rows.map(r => `<article class="leftcard">${svgThumb(r.geometry, { w: 260, h: 104, frame: plateGeometry(byPlate(r.plateId)) })}<div class="row between"><a href="#/view/${r.id}"><b>${r.id}</b></a>${pill(r.status)}</div>${kv([['Shape', esc(r.shape)], ['Overall size', `${mm(r.bbox.w)} × ${mm(r.bbox.h)} × ${mm(r.thickness)} mm`], r.rect && ['Largest full rectangle', `${mm(r.rect.w)} × ${mm(r.rect.h)} mm`], ['Usable / total area', `${m2(r.usableArea)} / ${m2(r.area)} m²`], ['Weight', kg(r.weight) + ' kg'], ['Heat / plate', `${esc(r.heatNo)} / ${esc(r.plateNo)}`], ['Grade', esc(r.grade)], ['Original plate', r.plateId], ['Source job', `${esc(r.sourceJobNo)}, ${fdate(r.cuttingDate)}`], r.reserveNote && ['Reserved for', esc(r.reserveNote)], r.reservedByJob && ['Reserved by plan', r.reservedByJob]])}
      <div class="row">${isLive(r) && !r.reservedByJob ? `<a class="btn go sm" href="#/editor/new/${r.id}">Use for cutting</a>` : ''}<a class="btn sm" href="#/view/${r.id}">View 3D</a>${r.status === 'Available' ? `<button class="btn sm" data-res="${r.id}">Reserve</button><button class="btn sm danger" data-scr="${r.id}">Scrap</button>` : ''}${r.status === 'Reserved' && !r.reservedByJob ? `<button class="btn sm" data-rel="${r.id}">Release</button>` : ''}</div></article>`).join('') || `<div class="card empty" style="grid-column:1/-1"><p>${state.remnants.length ? 'No leftover matches these filters.' : 'Leftovers appear here automatically when a cutting operation is confirmed.'}</p></div>`;
      $$('[data-res]', el).forEach(b => b.onclick = act(async () => { const n = await askReason('Reserve ' + b.dataset.res, 'Enter the job number or purpose this piece is kept for.', 'Reserve', 'primary'); if (n) { await setReserved(b.dataset.res, true, n); toast('Reserved'); } }));
      $$('[data-rel]', el).forEach(b => b.onclick = act(async () => { await setReserved(b.dataset.rel, false); toast('Released'); }));
      $$('[data-scr]', el).forEach(b => b.onclick = act(async () => { const n = await askReason('Scrap ' + b.dataset.scr, 'This piece will leave the usable stock. The record and its traceability are kept.', 'Move to scrap'); if (n) { await scrapStock('remnant', b.dataset.scr, n); toast('Moved to scrap'); } }));
    };
    el.oninput = debounce(e => { if (e.target.name) { F[e.target.name] = e.target.value; draw(); } }, 150); draw(); return () => el.oninput = null;
  }
};
