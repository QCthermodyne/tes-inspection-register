import { state } from '../core/store.js';
import { $, $$, esc, num, fdate, today, download, slug, debounce } from '../core/util.js';
import { REPORTS, run } from '../reports/definitions.js';
import { reportPdf } from '../reports/export-pdf.js';
import { reportXlsx, reportCsv } from '../reports/export-table.js';
import { act, toast } from './ui.js';
let F = { from: '', to: '', q: '', all: false }, key = 'receiving';
export default {
  title: 'Reports', live: true,
  render(el, [k]) {
    if (REPORTS[k]) key = k; const R0 = REPORTS[key];
    el.innerHTML = `<div class="reps"><nav class="card replist" aria-label="Reports">${Object.entries(REPORTS).map(([i, r]) => `<a href="#/reports/${i}" class="${i === key ? 'on' : ''}">${r.title}</a>`).join('')}</nav><section class="card"><header><div><h2>${R0.title}</h2><p class="small muted">${esc(state.settings.company.name)}, report date ${fdate(today())}. ${esc(R0.note)}</p></div><div class="row"><button class="btn sm" data-x="xlsx">Excel</button><button class="btn sm" data-x="pdf">PDF</button><button class="btn sm" data-x="csv">CSV</button></div></header>
      <div class="body row"><input type="search" name="q" style="max-width:280px" value="${esc(F.q)}" placeholder="Heat, plate, job, grade" aria-label="Filter report">${R0.nodate ? '' : `<label class="row small">From <input type="date" name="from" value="${F.from}" style="width:auto"></label><label class="row small">To <input type="date" name="to" value="${F.to}" style="width:auto"></label>`}${key === 'leftover' ? `<label class="check"><input type="checkbox" name="all"${F.all ? ' checked' : ''}><span>Include consumed and scrapped</span></label>` : ''}</div><div class="tbl" data-t style="max-height:70vh;overflow:auto"></div></section></div>`;
    let rep; const f = (v, d) => v == null || v === '' ? '' : d != null ? num(v, d) : esc(v);
    const draw = () => { rep = run(key, F); $('[data-t]', el).innerHTML = rep.rows.length ? `<table><thead><tr>${rep.cols.map(c => `<th class="${c.d != null ? 'n' : ''}">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rep.rows.map(r => `<tr${r.head ? ' style="background:#e8eff9;font-weight:600"' : ''}>${rep.cols.map(c => `<td class="${c.d != null ? 'n' : ''}">${f(r[c.k], c.d)}</td>`).join('')}</tr>`).join('')}</tbody>${Object.keys(rep.tot).length ? `<tfoot><tr>${rep.cols.map((c, i) => `<td class="${c.d != null ? 'n' : ''}">${c.sum ? f(rep.tot[c.k], c.d) : i ? '' : 'Total'}</td>`).join('')}</tr></tfoot>` : ''}</table>` : '<div class="empty">No records for this selection.</div>'; };
    el.oninput = debounce(e => { const t = e.target; if (t.name) { F[t.name] = t.type === 'checkbox' ? t.checked : t.value; draw(); } }, 150);
    $$('[data-x]', el).forEach(b => b.onclick = act(async () => { const x = b.dataset.x, blob = x === 'pdf' ? await reportPdf(rep) : x === 'xlsx' ? await reportXlsx(rep) : reportCsv(rep); download(`${slug(rep.title)}_${today()}.${x}`, blob); toast(`${rep.title} exported`); }));
    draw(); return () => el.oninput = null;
  }
};
