/** view3d.js — main workspace: 3D viewport, simulation, traceability chain, history and documents. */
import { state, getFile } from '../core/store.js';
import { $, $$, esc, mm, kg, m2, fdate, fsize, download, num, slug } from '../core/util.js';
import { byPlate, byRemnant, byJob, plateGeometry, traceTree, jobScene, isLive, DOC_TYPES, addDocs, removeDoc, deletePlate, scrapStock, plateJobs, describe } from '../services/inventory.js';
import * as R from '../geometry/region.js';
import { plateArea, plateWeight } from '../services/stats.js';
import { mountViewer } from '../three/panel.js';
import { act, pill, kv, feed, confirmBox, askReason, toast, dialog } from './ui.js';
import { balance } from './editor.js';
import { layoutPdf } from '../reports/export-pdf.js';
import { plateSvg, platePdf, plateDxf } from '../reports/plate-drawing.js';

/** Everything cut so far, merged on the original plate. */
export function plateNow(p) {
  const jobs = state.jobs.filter(j => j.plateId === p.id && j.status === 'Confirmed'); if (!jobs.length) return null;
  const S = jobs.map(jobScene), live = state.remnants.filter(r => r.plateId === p.id && isLive(r)), dead = state.remnants.filter(r => r.plateId === p.id && r.status === 'Scrapped');
  const parts = S.flatMap(s => s.parts), sum = k => S.reduce((a, s) => a + s.cut[k], 0), sa = dead.reduce((a, r) => a + r.area, 0);
  return { stock: plateGeometry(p), thickness: p.thickness, density: p.density, parts: parts.map((q, i) => ({ ...q, index: i })), order: parts.map((_, i) => i), params: jobs[0].params, remnantIds: live.map(r => r.id), theoretical: false,
    cut: { stockArea: plateArea(p), usedArea: sum('usedArea'), kerfArea: sum('kerfArea'), scrapArea: sum('scrapArea') + sa, remnantArea: live.reduce((a, r) => a + r.area, 0), scrap: S.flatMap(s => s.cut.scrap).concat(dead.flatMap(r => r.geometry)), remnants: live } };
}
let last = '';
export default {
  title: '3D Cutting View', live: true,
  render(el, [id]) {
    id = id || last; const rem = byRemnant(id), job = byJob(id), plate = byPlate(id) || (rem && byPlate(rem.plateId)) || (job && byPlate(job.plateId)) || (!id && [...state.plates].reverse().find(p => plateJobs(p.id).length)) || (!id && state.plates.at(-1));
    if (!plate) { last = ''; el.innerHTML = `<div class="card empty"><p>${id ? 'This record does not exist any more.' : 'Register a plate to see it here in 3D.'}</p><a class="btn primary" href="#/register">Register a plate</a></div>`; return; }
    last = rem || job || byPlate(id) ? id : plate.id;
    const now = plateNow(plate), chain = []; let cur = rem ? rem.id : job ? job.id : now ? 'now' : plate.id;
    (function walk(n, d) { chain.push({ id: n.rec.id, cls: n.type === 'plate' ? '' : n.rec.status === 'Scrapped' ? 'scr' : 'rem', a: n.rec.id, b: n.type === 'plate' ? 'Original plate' : `${n.rec.shape}, ${n.rec.status}` }); const j = n.job || n.plan; if (j) chain.push({ id: j.id, cls: 'job', a: j.id, b: `Job ${j.jobNo}${n.plan ? (n.plan.status === 'Planned' ? ', planned' : ', under cutting') : ''}` }); n.children.forEach(c => walk(c, d + 1)); })(traceTree(plate.id), 0);
    if (!['now', ...chain.map(c => c.id)].includes(cur)) chain.push({ id: cur, cls: 'job', a: cur, b: `Job ${job.jobNo}, ${job.status}` });
    const docs = state.docs.filter(d => d.plateId === plate.id), log = state.log.filter(l => l.plateId === plate.id), jobs = plateJobs(plate.id);
    el.innerHTML = `<div class="vw"><div class="stack"><section class="card"><header><div class="row"><select data-pick aria-label="Plate" style="width:auto;max-width:360px">${state.plates.map(p => `<option value="${p.id}"${p === plate ? ' selected' : ''}>${p.id}, Heat ${esc(p.heatNo)} / ${esc(p.plateNo)}</option>`).join('')}</select>${pill(plate.status)}</div><div class="row" data-acts></div></header>
      <div class="chain" aria-label="Traceability chain">${now ? '<button data-c="now"><b>Plate today</b>all cuts together</button><span aria-hidden="true">|</span>' : ''}${chain.map((c, i) => `${i ? '<span aria-hidden="true">→</span>' : ''}<button class="${c.cls}" data-c="${c.id}"><b>${c.a}</b>${esc(c.b)}</button>`).join('')}</div>
      <div data-v></div><div class="simbar" data-sim></div></section>
      <section class="card"><header><h2>Cutting history of ${plate.id}</h2></header><div class="tbl"><table class="cards"><thead><tr><th>Operation</th><th>Job</th><th>Cut from</th><th>Components</th><th>Leftover created</th><th>Date</th><th>Operator</th><th>Status</th></tr></thead><tbody>${jobs.map(j => `<tr class="click" data-c="${j.id}"><td><b>${j.id}</b></td><td>${esc(j.jobNo)}</td><td>${j.stockId}</td><td>${j.components.map(c => `${j.placements.filter(p => p.compId === c.id).length} × ${esc(c.name)} (${c.shape === 'circle' ? 'Ø ' + mm(c.length) : mm(c.length) + ' × ' + mm(c.width)})`).join('<br>')}</td><td>${j.status === 'Confirmed' ? j.result.remnantIds.join(', ') || 'none' : '–'}</td><td class="nowrap">${fdate(j.date)}</td><td>${esc(j.operator)}</td><td>${pill(j.status)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Not cut yet.</td></tr>'}</tbody></table></div></section>
      <section class="card"><header><h2>Transaction history</h2></header>${feed(log.slice(0, 40))}</section></div>
    <div class="stack"><section class="card"><header><h2 data-it></h2></header><div class="body" data-info></div></section><section class="card"><header><h2>Original plate</h2><a class="small" href="#/register/${plate.id}">Edit</a></header><div class="body">${kv([['Plate ID', plate.id], ['Heat Number', esc(plate.heatNo)], ['Plate Number', esc(plate.plateNo)], ['Material Grade', esc(plate.grade)], ['Thickness', mm(plate.thickness) + ' mm'], ['Original size', `${mm(plate.length)} × ${mm(plate.width)} mm`], ['Area', m2(plateArea(plate)) + ' m²'], ['Weight', kg(plateWeight(plate)) + ' kg'], ['Supplier', esc(plate.supplier || '–')], ['Received', fdate(plate.receivedDate)], ['Purchase order', esc(plate.poNo || '–')], plate.remarks && ['Remarks', esc(plate.remarks)]])}</div></section>
      <section class="card"><header><h2>Original plate drawing</h2></header><div class="body stack" style="gap:10px"><button type="button" class="sheetbtn" data-draw="view" aria-label="Enlarge drawing">${plateSvg(plate)}</button><div class="row"><button class="btn sm" data-draw="pdf">PDF</button><button class="btn sm" data-draw="dxf">DXF</button></div><p class="small muted">Made from the registered size. It updates if the plate is edited.</p></div></section>
      <section class="card"><header><h2>Documents</h2></header><div class="body stack" style="gap:10px">${docs.map(d => `<div class="row between" style="flex-wrap:nowrap"><div class="grow small"><button class="btn link small" data-open="${d.id}" style="text-align:left;white-space:normal;overflow-wrap:anywhere">${esc(d.name)}</button><div class="muted">${esc(d.category)}${d.jobNo ? ', job ' + esc(d.jobNo) : ''}, ${fsize(d.size)}</div></div><button class="btn sm danger" data-rmd="${d.id}" aria-label="Remove ${esc(d.name)}">Remove</button></div>`).join('') || '<p class="muted small">No documents attached.</p>'}
        <form class="stack" style="gap:8px" data-df><select name="cat" aria-label="Document type">${DOC_TYPES.map(t => `<option>${t}</option>`).join('')}</select><select name="job" aria-label="Link to job"><option value="">Linked to the plate</option>${jobs.map(j => `<option value="${j.id}"${job && job.id === j.id ? ' selected' : ''}>Job ${esc(j.jobNo)} (${j.id})</option>`).join('')}</select><input type="file" name="file" multiple aria-label="Files" accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx,.doc,.csv,.txt,.nc,.tif,.tiff"><button class="btn sm">Attach</button><p class="small muted">Reference only. File contents are not read or converted to geometry.</p></form></div></section></div></div>`;
    const v = mountViewer($('[data-v]', el)); let sc = null;
    const ttl = `Heat ${plate.heatNo}  |  Plate ${plate.plateNo}`, bar = $('[data-sim]', el);
    function show(c) {
      cur = c; $$('.chain [data-c]', el).forEach(b => b.classList.toggle('on', b.dataset.c === c)); const J = byJob(c), M = byRemnant(c), info = $('[data-info]', el), acts = []; v.sim = null; v.note('');
      if (c === 'now') { sc = now; v.showResult(now); $('[data-it]', el).textContent = 'Plate today'; info.innerHTML = balance(now.cut, plate); }
      else if (J) { sc = jobScene(J); v.showResult(sc); if (J.status !== 'Confirmed') v.note(J.status === 'In Cutting' ? 'Under cutting, not confirmed' : J.status === 'Planned' ? 'Theoretical layout, not cut' : `${J.status} entry, not in stock`);
        $('[data-it]', el).textContent = J.id; info.innerHTML = kv([['Status', pill(J.status)], ['Job Number', esc(J.jobNo)], ['Cut from', J.stockId], ['Date', fdate(J.date)], ['Operator', esc(J.operator)], ['Parts', num(J.placements.length)], ['Kerf', mm(J.params.kerf) + ' mm'], ['Edge clearance', mm(J.params.clearance) + ' mm'], ['Torch path length', num(sc.parts.reduce((a, p) => a + p.path.reduce((s, q, i) => i ? s + Math.hypot(q[0] - p.path[i - 1][0], q[1] - p.path[i - 1][1]) : 0, 0), 0) / 1000, 1) + ' m'], J.reverseReason && ['Reversed because', esc(J.reverseReason)]]) + '<div style="height:10px"></div>' + balance(sc.cut, J);
        acts.push(`<button class="btn sm" data-a="pdf">Cutting layout PDF</button>`); if (['Planned', 'In Cutting'].includes(J.status)) acts.push(`<a class="btn sm go" href="#/editor/${J.id}">Open / confirm cut</a>`); }
      else { sc = null; const g = M ? M.geometry : plateGeometry(plate), d = M || describe(g);
        v.showStock({ geometry: g, thickness: plate.thickness, leftover: !!M, title: M ? M.id : ttl, sub: M ? `${M.shape}, Heat ${M.heatNo}, ${M.grade}, ${mm(M.thickness)} mm` : `${plate.grade}, ${mm(plate.thickness)} mm thick, original ${mm(plate.length)} × ${mm(plate.width)}` });
        $('[data-it]', el).textContent = M ? M.id : 'Uncut plate'; const r = d.rect;
        info.innerHTML = kv([['Status', pill(M ? M.status : plate.status)], ['Shape', esc(d.shape)], ['Overall size', `${mm(d.bbox.w)} × ${mm(d.bbox.h)} mm`], r && ['Largest full rectangle', `${mm(r.w)} × ${mm(r.h)} mm`], ['Total area', m2(d.area) + ' m²'], M && ['Usable area', m2(M.usableArea) + ' m²'], M && ['Volume', num(M.volume / 1e9, 5) + ' m³'], M && ['Weight', kg(M.weight) + ' kg'], M && ['Source job', esc(M.sourceJobNo)], M && ['Created by', M.sourceJobId], M && ['Cut from', M.parentId], M && ['Cutting date', fdate(M.cuttingDate)], M?.scrapReason && ['Scrapped because', esc(M.scrapReason)]]);
        const st = M ? M.status : plate.status, by = (M || plate).reservedByJob;
        if ((st === 'Available' || (M && st === 'Reserved')) && !by) acts.push(`<a class="btn sm go" href="#/editor/new/${M ? M.id : plate.id}">Cut this material</a>`);
        if (st === 'Available') acts.push(`<button class="btn sm danger" data-a="scrap">Scrap</button>`); if (!M && !jobs.some(j => j.status !== 'Cancelled')) acts.push(`<button class="btn sm danger" data-a="del">Delete</button>`); }
      $('[data-acts]', el).innerHTML = acts.join('');
      $$('[data-a]', el).forEach(b => b.onclick = act(async () => {
        if (b.dataset.a === 'pdf') { const pdf = await layoutPdf(J, sc); download(`${slug(J.jobNo)}_${J.id}_layout.pdf`, pdf); }
        if (b.dataset.a === 'scrap') { const r = await askReason('Scrap ' + (M || plate).id, 'The material leaves the usable stock. The record is kept.', 'Move to scrap'); if (r) { await scrapStock(M ? 'remnant' : 'plate', (M || plate).id, r); toast('Moved to scrap'); } }
        if (b.dataset.a === 'del' && await confirmBox(`Delete ${plate.id}?`, `Heat ${plate.heatNo}, plate ${plate.plateNo} and its attached documents will be deleted permanently. This cannot be undone.`, 'Delete permanently')) { last = ''; const pid = plate.id; location.hash = '#/inventory'; await deletePlate(pid); toast(pid + ' deleted'); }
      }));
      simUi(J);
    }
    function simUi(J) {
      bar.hidden = !J || v.fallback; if (!J) return;
      bar.innerHTML = `<button class="btn primary" data-s="play">Play cutting</button><button class="btn sm" data-s="back" aria-label="Step backward">Step back</button><button class="btn sm" data-s="fwd" aria-label="Step forward">Step forward</button><button class="btn sm" data-s="reset">Reset</button><input type="range" min="0" step="0.01" value="0" max="${sc.parts.length + 1}" aria-label="Simulation position"><label class="small row" style="gap:5px">Speed <select data-sp style="width:auto;min-height:30px;padding:2px 6px"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="5">5×</option></select></label><span class="phase" aria-live="polite">Showing final result</span><button class="btn link small" data-s="end">Show result</button>`;
      const rng = $('input', bar), ph = $('.phase', bar), play = $('[data-s=play]', bar);
      const on = s => { rng.value = s.t; if (ph.textContent !== s.phase) ph.textContent = s.phase; play.textContent = s.playing ? 'Pause' : 'Play cutting'; };
      const need = () => { if (!v.sim) { v.startSimulation(sc, on); v.sim.speed = +$('[data-sp]', bar).value; } return v.sim; };
      play.onclick = () => { const s = need(); if (s.t >= s.n + 1) v.seek(0); s.playing = !s.playing; on(s); };
      $('[data-s=back]', bar).onclick = () => { if (!v.sim) { need(); v.seek(sc.parts.length + 1); } v.step(-1); }; $('[data-s=fwd]', bar).onclick = () => { need(); v.step(1); };
      $('[data-s=reset]', bar).onclick = () => { const s = need(); s.playing = false; v.seek(0); }; $('[data-s=end]', bar).onclick = () => { v.sim = null; v.showResult(sc); rng.value = rng.max; play.textContent = 'Play cutting'; ph.textContent = 'Showing final result'; };
      rng.value = rng.max; rng.oninput = () => { const s = need(); s.playing = false; v.seek(+rng.value); }; $('[data-sp]', bar).onchange = e => { if (v.sim) v.sim.speed = +e.target.value; };
    }
    el.onclick = e => { const c = e.target.closest('[data-c]'); if (c) show(c.dataset.c); };
    $('[data-pick]', el).onchange = e => location.hash = '#/view/' + e.target.value;
    $$('[data-draw]', el).forEach(b => b.onclick = act(async () => { const k = b.dataset.draw, name = `${plate.id}_${slug(plate.heatNo)}_${slug(plate.plateNo)}_drawing`; if (k === 'view') return void await dialog({ title: `Drawing of ${plate.id}`, body: plateSvg(plate), ok: 'Close', cancel: '', wide: true }); download(`${name}.${k}`, k === 'pdf' ? await platePdf(plate) : plateDxf(plate)); }));
    $$('[data-open]', el).forEach(b => b.onclick = act(async () => { const d = state.docs.find(x => x.id === b.dataset.open); download(d.name, await getFile(d.id)); }));
    $$('[data-rmd]', el).forEach(b => b.onclick = act(async () => { const d = state.docs.find(x => x.id === b.dataset.rmd); if (await confirmBox('Remove document?', `${d.name} will be deleted from this device.`, 'Remove')) await removeDoc(d.id); }));
    $('[data-df]', el).onsubmit = e => { e.preventDefault(); const f = e.target; act(async () => { const files = [...f.file.files]; if (!files.length) return toast('Choose a file first.', 'warn'); const j = byJob(f.job.value); await addDocs(files.map(file => ({ file, category: f.cat.value })), { plateId: plate.id, jobId: j?.id, jobNo: j?.jobNo }); toast('Document attached'); })(); };
    show(cur); return () => el.onclick = null;
  }
};
