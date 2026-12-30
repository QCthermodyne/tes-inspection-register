import { state } from '../core/store.js';
import { $, $$, esc, norm, kg, pct, fdate, num, debounce } from '../core/util.js';
import { startCutting, cancelPlan, reverseJob } from '../services/inventory.js';
import { jobScrapKg, utilisation } from '../services/stats.js';
import { pill, act, confirmBox, askReason, toast } from './ui.js';
let F = { q: '', st: '' };
export default {
  title: 'Cutting Management', live: true,
  render(el) {
    el.innerHTML = `<section class="card"><header><div class="row grow"><input type="search" name="q" style="max-width:340px" placeholder="Job no., heat, plate ID, component, operator" aria-label="Search cutting jobs" value="${esc(F.q)}"><select name="st" aria-label="Status" style="width:auto"><option value="">All statuses</option>${['Planned', 'In Cutting', 'Confirmed', 'Cancelled', 'Reversed'].map(s => `<option${s === F.st ? ' selected' : ''}>${s}</option>`).join('')}</select></div><a class="btn primary" href="#/editor/new">New cutting job</a></header><div class="tbl" data-t></div></section>
    <p class="muted small" style="margin:12px 2px">Planned = theoretical nesting, nothing has been cut. Only Confirmed operations change stock, leftover and reports.</p>`;
    const draw = () => {
      const q = norm(F.q), rows = [...state.jobs].reverse().filter(j => (!F.st || j.status === F.st) && (!q || [j.id, j.jobNo, j.heatNo, j.plateNo, j.plateId, j.stockId, j.operator, j.grade, ...j.components.flatMap(c => [c.name, c.mark])].some(v => norm(v).includes(q))));
      $('[data-t]', el).innerHTML = rows.length ? `<table class="cards"><thead><tr><th>Operation</th><th>Job number</th><th>Cut from</th><th>Heat / plate</th><th class="n">Parts</th><th class="n">Used (kg)</th><th class="n">Yield</th><th>Date</th><th>Operator</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(j => { const w = j.result?.weights; return `<tr><td><a href="#/view/${j.id}"><b>${j.id}</b></a></td><td class="nowrap">${esc(j.jobNo)}</td><td class="nowrap">${j.stockId}</td><td>${esc(j.heatNo)}<br><span class="muted">Plate ${esc(j.plateNo)}</span></td><td class="n">${num(j.placements.length)}</td><td class="n">${w && j.status === 'Confirmed' ? kg(w.used) : '–'}</td><td class="n">${w && j.status === 'Confirmed' ? pct(utilisation(w.used, jobScrapKg(j))) : '–'}</td><td class="nowrap">${fdate(j.date)}</td><td>${esc(j.operator)}</td><td>${pill(j.status)}</td><td class="nowrap right">${j.status === 'Planned' ? `<button class="btn sm" data-start="${j.id}">Start cutting</button> ` : ''}${['Planned', 'In Cutting'].includes(j.status) ? `<a class="btn sm ${j.status === 'In Cutting' ? 'go' : ''}" href="#/editor/${j.id}">${j.status === 'In Cutting' ? 'Confirm cut' : 'Open'}</a> <button class="btn sm danger" data-cancel="${j.id}">Cancel</button>` : ''}${j.status === 'Confirmed' ? `<button class="btn sm" data-rev="${j.id}">Reverse entry</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty"><p>${state.jobs.length ? 'Nothing matches.' : 'No cutting jobs yet. Create one from a plate or a leftover.'}</p></div>`;
      $$('[data-start]', el).forEach(b => b.onclick = act(async () => { await startCutting(b.dataset.start); toast('Marked as under cutting'); }));
      $$('[data-cancel]', el).forEach(b => b.onclick = act(async () => { if (await confirmBox('Cancel ' + b.dataset.cancel + '?', 'The plan is closed and its material becomes available again.', 'Cancel the plan')) { await cancelPlan(b.dataset.cancel); toast('Plan cancelled'); } }));
      $$('[data-rev]', el).forEach(b => b.onclick = act(async () => { const r = await askReason('Reverse ' + b.dataset.rev, 'Use this only for a wrong entry. The material goes back to its size before this cut and the leftovers created by it are removed. The reversal stays in the history.', 'Reverse entry'); if (r) { await reverseJob(b.dataset.rev, r); toast('Entry reversed'); } }));
    };
    el.oninput = debounce(e => { if (e.target.name) { F[e.target.name] = e.target.value; draw(); } }, 120); draw(); return () => el.oninput = null;
  }
};
