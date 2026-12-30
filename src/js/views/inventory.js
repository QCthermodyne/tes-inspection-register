import { state } from '../core/store.js';
import { $, esc, norm, mm, kg, m2, fdate, num, debounce } from '../core/util.js';
import { plateGeometry, plateJobs } from '../services/inventory.js';
import { plateWeight, plateArea } from '../services/stats.js';
import { pill } from './ui.js';
import { svgThumb } from './drawing.js';
let F = { q: '', kind: 'all', thk: '', grade: '', from: '', to: '' };
export const KINDS = [['all', 'All material'], ['available', 'Available plates'], ['partial', 'Partially used plates'], ['leftover', 'Available leftovers'], ['consumed', 'Consumed material'], ['scrapped', 'Scrapped material']];
export function search(f) {
  const jobs = new Map(); state.jobs.forEach(j => jobs.set(j.stockId, [...(jobs.get(j.stockId) || []), j]));
  const rows = [
    ...state.plates.map(p => ({ t: 'Plate', id: p.id, heat: p.heatNo, no: p.plateNo, grade: p.grade, thk: p.thickness, dim: `${mm(p.length)} × ${mm(p.width)}`, area: plateArea(p), w: plateWeight(p), status: p.status, date: p.receivedDate, geo: plateGeometry(p), job: plateJobs(p.id).map(j => j.jobNo + ' ' + j.id).join(' ') })),
    ...state.remnants.map(r => ({ t: 'Leftover', id: r.id, plate: r.plateId, heat: r.heatNo, no: r.plateNo, grade: r.grade, thk: r.thickness, dim: `${mm(r.bbox.w)} × ${mm(r.bbox.h)}`, shape: r.shape, area: r.area, w: r.weight, status: r.status, date: r.cuttingDate, geo: r.geometry, job: r.sourceJobNo + ' ' + (jobs.get(r.id) || []).map(j => j.jobNo).join(' ') }))];
  const terms = f.q.trim().split(/\s+/).map(norm).filter(Boolean);
  return rows.filter(r => {
    if (f.kind === 'available' && !(r.t === 'Plate' && r.status === 'Available')) return false;
    if (f.kind === 'partial' && !(r.t === 'Plate' && r.status === 'Partially Consumed')) return false;
    if (f.kind === 'leftover' && !(r.t === 'Leftover' && r.status === 'Available')) return false;
    if (f.kind === 'consumed' && !(r.status === 'Consumed' || (r.t === 'Leftover' && r.status === 'Partially Consumed'))) return false;
    if (f.kind === 'scrapped' && r.status !== 'Scrapped') return false;
    if (f.thk && r.thk !== +f.thk) return false; if (f.grade && r.grade !== f.grade) return false;
    if (f.from && r.date < f.from) return false; if (f.to && r.date > f.to) return false;
    const hay = [r.id, r.plate, r.heat, r.no, r.grade, r.thk + 'mm', r.job].map(norm).join('|'); return terms.every(t => hay.includes(t));
  });
}
export default {
  title: 'Plate Inventory', live: true,
  render(el, [kind]) {
    if (kind) { F = { q: '', kind, thk: '', grade: '', from: '', to: '' }; history.replaceState(null, '', '#/inventory'); }
    const opt = (l, s) => l.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(s) ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const thks = [...new Set(state.plates.map(p => p.thickness))].sort((a, b) => a - b), grades = [...new Set(state.plates.map(p => p.grade))].sort();
    el.innerHTML = `<section class="card"><div class="body stack" style="gap:10px"><div class="row" style="align-items:end"><label class="f grow" style="min-width:220px"><span>Search</span><input type="search" name="q" value="${esc(F.q)}" placeholder="Heat, plate no., plate ID, grade, job no., remnant ID"></label>
      <label class="f" style="width:220px"><span>Show</span><select name="kind">${opt(KINDS, F.kind)}</select></label><a class="btn primary" href="#/register">Register plate</a></div>
      <details class="more" ${F.thk || F.grade || F.from || F.to ? 'open' : ''}><summary>More filters (thickness, grade, dates)</summary><div class="grid g4"><label class="f"><span>Thickness</span><select name="thk">${opt([['', 'All'], ...thks.map(t => [t, mm(t) + ' mm'])], F.thk)}</select></label>
      <label class="f"><span>Grade</span><select name="grade">${opt([['', 'All'], ...grades.map(g => [g, g])], F.grade)}</select></label><label class="f"><span>From</span><input type="date" name="from" value="${F.from}"></label><label class="f"><span>To</span><input type="date" name="to" value="${F.to}"></label></div></details></div></section>
      <section class="card" style="margin-top:14px"><header><h2 data-n></h2><a class="btn sm" href="#/reports/receiving">Print or export register</a></header><div class="tbl" data-t></div></section>`;
    const draw = () => {
      const rows = search(F); $('[data-n]', el).textContent = `${num(rows.length)} record${rows.length === 1 ? '' : 's'}`;
      $('[data-t]', el).innerHTML = rows.length ? `<table class="cards pic"><thead><tr><th>Shape</th><th>ID</th><th>Heat number</th><th>Plate no.</th><th>Grade</th><th class="n">Thk (mm)</th><th class="n">Overall size (mm)</th><th class="n">Area (m²)</th><th class="n">Weight (kg)</th><th>Date</th><th>Status</th></tr></thead><tbody>${rows.map(r => `<tr class="click" data-id="${r.id}"><td>${svgThumb(r.geo, { w: 74, h: 34, cls: r.t === 'Plate' ? 'steelfill' : 'left' })}</td><td><a href="#/view/${r.id}"><b>${r.id}</b></a><div class="muted small">${r.t === 'Plate' ? 'Original plate' : `${esc(r.shape)}, from ${r.plate}`}</div></td><td class="nowrap">${esc(r.heat)}</td><td class="nowrap">${esc(r.no)}</td><td class="nowrap">${esc(r.grade)}</td><td class="n">${mm(r.thk)}</td><td class="n">${r.dim}</td><td class="n">${m2(r.area)}</td><td class="n">${kg(r.w)}</td><td class="nowrap">${fdate(r.date)}</td><td>${pill(r.status)}</td></tr>`).join('')}</tbody></table>` : `<div class="empty"><p>${state.plates.length ? 'Nothing matches these filters.' : 'No plates registered yet.'}</p></div>`;
    };
    el.oninput = debounce(e => { if (e.target.name) { F[e.target.name] = e.target.value; draw(); } }, 120);
    $('[data-t]', el).onclick = e => { const tr = e.target.closest('[data-id]'); if (tr && !e.target.closest('a')) location.hash = '#/view/' + tr.dataset.id; };
    draw(); return () => el.oninput = null;
  }
};
