/** editor.js — cutting job workspace: stock → components → nesting → preview → confirm. */
import { state } from '../core/store.js';
import { $, $$, esc, norm, mm, kg, m2, num, pct, today, uid, AppError } from '../core/util.js';
import * as R from '../geometry/region.js';
import { nestAsync } from '../geometry/nest-client.js';
import { computeCut, validateLayout, componentSize, allowedRotations, weight } from '../geometry/cutting.js';
import { getStock, jobScene, cleanComponent, cleanParams, savePlan, confirmCut, byJob, byPlate, plateGeometry } from '../services/inventory.js';
import { utilisation } from '../services/stats.js';
import { mountViewer } from '../three/panel.js';
import { act, dialog, confirmBox, toast, kv, pill } from './ui.js';
import { svgThumb, svgLayout } from './drawing.js';

let D = null, dirty = false, saving = false;
const ORIENT = { any: 'Rotation allowed', along: 'Length along plate length', across: 'Length across plate width' };
const fresh = () => ({ id: '', jobNo: '', date: today(), operator: state.settings.lastOperator || '', remarks: '', stockType: '', stockId: '', components: [], placements: [], params: { ...state.settings.cutting } });

export default {
  title: 'Cutting Job',
  unsaved: () => dirty && !saving,
  leave: async () => !dirty || saving || await confirmBox('Leave this cutting job?', 'The layout has not been saved. It will be lost.', 'Leave without saving'),
  render(el, [arg, stockId]) {
    saving = false; dirty = false; D = fresh();
    if (arg && arg !== 'new') { const j = byJob(arg); if (!j || !['Planned', 'In Cutting'].includes(j.status)) { el.innerHTML = '<div class="card empty"><p>This cutting job is not open for editing.</p><a class="btn" href="#/cutting">Back to cutting jobs</a></div>'; return; } D = structuredClone({ id: j.id, jobNo: j.jobNo, date: j.date, operator: j.operator, remarks: j.remarks, stockType: j.stockType, stockId: j.stockId, components: j.components, placements: j.placements, params: j.params, status: j.status }); }
    else if (stockId) { D.stockId = stockId; D.stockType = stockId.startsWith('PL') ? 'plate' : 'remnant'; if (!getStock(D.stockType, stockId)) D.stockId = D.stockType = ''; }
    let tab = '3d', sel = -1, editC = null, checks = { ok: false, errors: [] }, sc = null, busy = false;
    const P = D.params;
    const pf = (k, l, t = '') => `<label class="f" title="${t}"><span>${l}</span><input type="number" step="any" min="0" name="${k}" value="${P[k]}"></label>`;
    el.innerHTML = `<div class="ws"><div class="stack">
      <section class="card"><header><h2>1. Material</h2></header><div class="body" data-stock></div></section>
      <section class="card"><header><h2>2. Job</h2>${D.id ? `<span class="muted small">${D.id}</span>` : ''}</header><div class="body grid g2" data-job>
        <label class="f"><span>Job Number <i>*</i></span><input name="jobNo" value="${esc(D.jobNo)}" list="jobs" maxlength="80" autocomplete="off"></label><datalist id="jobs">${[...new Set(state.jobs.map(j => j.jobNo))].map(j => `<option value="${esc(j)}">`).join('')}</datalist>
        <label class="f"><span>Cutting Date <i>*</i></span><input type="date" name="date" value="${D.date}"></label><label class="f span"><span>Operator Name <i>*</i></span><input name="operator" value="${esc(D.operator)}" list="ops" maxlength="80"></label><datalist id="ops">${[...new Set(state.jobs.map(j => j.operator))].map(j => `<option value="${esc(j)}">`).join('')}</datalist>
        <label class="f span"><span>Remarks</span><input name="remarks" value="${esc(D.remarks)}" maxlength="300"></label></div></section>
      <section class="card"><header><h2>3. Components</h2></header><div class="body stack"><div class="stack" style="gap:6px" data-comps></div><form class="grid g2" data-cf novalidate></form></div></section>
      <details class="card fold"><summary><h2>4. Cutting parameters</h2><span class="muted small" data-ps></span></summary><div class="body grid g2" data-params>${pf('kerf', 'Cutting kerf (mm)', 'Width of material burnt away by the torch')}${pf('clearance', 'Edge clearance (mm)', 'Parts stay this far from every material edge')}${pf('partGap', 'Extra gap between parts (mm)', '0 = neighbouring parts share one cut line')}
        <label class="f"><span>Nesting direction</span><select name="fill">${[['auto', 'Best of all'], ['length', 'Save plate length'], ['width', 'Save plate width'], ['corner', 'Towards corner']].map(([v, t]) => `<option value="${v}"${P.fill === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>${pf('minWidth', 'Min. reusable width (mm)')}${pf('minLength', 'Min. reusable length (mm)')}
        <label class="f"><span>Torch travel</span><select name="torch"><option value="cw"${P.torch === 'cw' ? ' selected' : ''}>Clockwise</option><option value="ccw"${P.torch === 'ccw' ? ' selected' : ''}>Counter-clockwise</option></select></label>
        <label class="check span"><input type="checkbox" name="trimSlivers"${P.trimSlivers ? ' checked' : ''}><span>Count strips narrower than the minimum width as scrap trim. A strip that joins two reusable areas is always kept.</span></label></div></details>
    </div>
    <div class="stack"><section class="card"><header><div class="seg" data-tabs><button data-tab="3d">3D preview</button><button data-tab="2d">2D layout (move parts)</button></div><button class="btn primary" data-nest>Run nesting</button></header>
      <div data-v3></div><div class="pane2d" data-p2 hidden></div><div class="body" data-sel hidden></div></section><div data-msgs class="stack" style="gap:8px"></div></div>
    <div class="stack"><section class="card"><header><h2>Selected material</h2></header><div class="body" data-info></div></section><section class="card"><header><h2>Result of this layout</h2></header><div class="body" data-res></div></section>
      <section class="card"><div class="body stack" style="gap:8px"><button class="btn" data-plan>Save as theoretical plan</button><button class="btn go" data-confirm>Confirm actual cutting</button><p class="small muted">A plan only reserves the material. Confirm after the plate has really been cut.</p></div></section></div></div>`;
    const v = mountViewer($('[data-v3]', el));
    const stock = () => D.stockId ? getStock(D.stockType, D.stockId) : null;
    const touch = () => { dirty = true; };

    /* ── 1 stock ── */
    let sq = '';
    const usable = () => [...state.remnants.filter(r => r.status === 'Available' || (r.status === 'Reserved' && !r.reservedByJob)).map(r => getStock('remnant', r.id)), ...state.plates.filter(p => p.status === 'Available').map(p => getStock('plate', p.id))];
    function drawStock() {
      const s = stock(), box = $('[data-stock]', el);
      if (s) { box.innerHTML = `<div class="row" style="flex-wrap:nowrap">${svgThumb(s.geometry, { w: 90, h: 46, cls: s.type === 'plate' ? 'steelfill' : 'left' })}<div class="grow"><b>${s.id}</b><div class="small muted">Heat ${esc(s.heatNo)}, plate ${esc(s.plateNo)}<br>${mm(s.bbox.w)} × ${mm(s.bbox.h)} × ${mm(s.thickness)} mm</div></div><button class="btn sm" data-ch>Change</button></div>`; $('[data-ch]', box).onclick = () => { D.stockId = D.stockType = ''; D.placements = []; sel = -1; touch(); drawStock(); update(); }; return; }
      box.innerHTML = `<input type="search" placeholder="Search plate ID, heat, grade, thickness" aria-label="Search material" value="${esc(sq)}"><div class="stock-list" style="margin-top:8px"></div>`;
      const list = () => { const q = norm(sq), l = usable().filter(s => !q || [s.id, s.plateId, s.heatNo, s.plateNo, s.grade, s.thickness + 'mm'].some(x => norm(x).includes(q))).slice(0, 60);
        $('.stock-list', box).innerHTML = l.map(s => `<button type="button" class="stock-opt" data-id="${s.id}" data-ty="${s.type}">${svgThumb(s.geometry, { w: 86, h: 40, cls: s.type === 'plate' ? 'steelfill' : 'left' })}<span class="small"><b>${s.id}</b>${esc(s.heatNo)} / ${esc(s.plateNo)}<br><span class="muted">${mm(s.bbox.w)} × ${mm(s.bbox.h)} × ${mm(s.thickness)}, ${esc(s.grade)}</span></span></button>`).join('') || `<p class="muted small">No available material matches. <a href="#/register">Register a plate</a></p>`;
        $$('.stock-opt', box).forEach(b => b.onclick = () => { D.stockId = b.dataset.id; D.stockType = b.dataset.ty; D.placements = []; touch(); drawStock(); update(); if (D.components.length) $('[data-nest]', el).click(); }); };
      $('input', box).oninput = e => { sq = e.target.value; list(); }; list();
    }
    $('[data-job]', el).oninput = e => { D[e.target.name] = e.target.value; touch(); };
    $('[data-params]', el).onchange = e => { const t = e.target; P[t.name] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; touch(); update(); };

    /* ── 3 components ── */
    function compForm(c = { shape: 'rect', orient: 'any', qty: 1 }) {
      const f = $('[data-cf]', el), s = c.shape;
      f.innerHTML = `<label class="f"><span>Shape</span><select name="shape"><option value="rect">Rectangle</option><option value="circle">Disc</option><option value="polygon">Custom outline</option></select></label><label class="f"><span>Mark</span><input name="mark" maxlength="12" value="${esc(c.mark || '')}" placeholder="e.g. SP1"></label>
      <label class="f span"><span>Component Name <i>*</i></span><input name="name" maxlength="60" value="${esc(c.name || '')}" placeholder="e.g. Shell plate"></label>
      ${s === 'polygon' ? `<label class="f span"><span>Corner points X,Y in mm</span><textarea name="points" placeholder="0,0; 400,0; 0,300">${(c.points || []).map(q => q.join(',')).join('; ')}</textarea></label>` : `<label class="f"><span>${s === 'circle' ? 'Diameter' : 'Length'} (mm) <i>*</i></span><input type="number" step="any" name="length" value="${c.length ?? ''}"></label>${s === 'circle' ? '' : `<label class="f"><span>Width (mm) <i>*</i></span><input type="number" step="any" name="width" value="${c.width ?? ''}"></label>`}`}
      <label class="f"><span>Quantity <i>*</i></span><input type="number" min="1" step="1" name="qty" value="${c.qty ?? 1}"></label>${s === 'circle' ? '' : `<label class="f${s === 'rect' ? ' span' : ''}"><span>Rolling direction / rotation</span><select name="orient">${Object.entries(ORIENT).map(([k, t]) => `<option value="${k}"${c.orient === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`}
      <div class="span row"><button class="btn" type="submit">${editC ? 'Update component' : 'Add component'}</button>${editC ? '<button type="button" class="btn link" data-no>Cancel edit</button>' : ''}</div>`;
      f.shape.value = s; const read = () => { const d = Object.fromEntries(new FormData(f)); return { ...d, length: d.length === '' ? undefined : +d.length, width: d.width === '' ? undefined : +d.width, qty: +d.qty, points: d.points ? R.parseOutline(d.points) : undefined, orient: d.orient || 'any' }; };
      f.shape.onchange = () => compForm(read()); $('[data-no]', f) && ($('[data-no]', f).onclick = () => { editC = null; compForm(); });
      f.onsubmit = e => { e.preventDefault(); act(async () => { const c2 = cleanComponent({ ...read(), id: editC || uid() }); if (editC) D.components = D.components.map(q => q.id === editC ? c2 : q); else D.components.push(c2); editC = null; trim(); touch(); compForm(); drawComps(); $('[name=mark]', f).focus(); if (stock()) await runNest(); else update(); })(); };
    }
    /** Drop placements that no longer match a component or its quantity / allowed rotation. */
    function trim() { const n = {}; D.placements = D.placements.filter(p => { const c = D.components.find(q => q.id === p.compId); if (!c) return false; n[c.id] = (n[c.id] || 0) + 1; return n[c.id] <= c.qty; }); relabel(); }
    function relabel() { const n = {}; D.placements.forEach(p => { const c = D.components.find(q => q.id === p.compId); n[c.id] = (n[c.id] || 0) + 1; p.label = (c.mark || c.name) + (c.qty > 1 ? '-' + n[c.id] : ''); }); }
    const placed = id => D.placements.filter(p => p.compId === id).length;
    function drawComps() {
      const b = $('[data-comps]', el);
      b.innerHTML = D.components.map(c => { const n = placed(c.id), miss = c.qty - n; return `<div class="comp"><b>${esc(c.mark ? c.mark + '  ' : '')}${esc(c.name)}</b><span class="nowrap">${n} of ${c.qty} placed</span><span class="muted">${c.shape === 'circle' ? 'Ø ' + mm(c.length) : mm(c.length) + ' × ' + mm(c.width)} mm${c.shape === 'polygon' ? ', custom outline' : ''}${c.orient !== 'any' ? '<br>' + ORIENT[c.orient] : ''}</span><span class="row" style="gap:10px;justify-content:flex-end">${miss > 0 && stock() ? `<button class="btn link small" data-pl="${c.id}">Place one</button>` : ''}<button class="btn link small" data-ed="${c.id}">Edit</button><button class="btn link small" data-rm="${c.id}">Remove</button></span></div>`; }).join('') || '<p class="muted small">Add every part to be cut from this material.</p>';
      $$('[data-ed]', b).forEach(x => x.onclick = () => { editC = x.dataset.ed; compForm(D.components.find(c => c.id === editC)); $('[data-cf] [name=name]', el).focus(); });
      $$('[data-rm]', b).forEach(x => x.onclick = () => { D.components = D.components.filter(c => c.id !== x.dataset.rm); if (editC === x.dataset.rm) { editC = null; compForm(); } trim(); sel = -1; touch(); drawComps(); update(); });
      $$('[data-pl]', b).forEach(x => x.onclick = () => { const s = stock(), b0 = s.bbox; D.placements.push({ compId: x.dataset.pl, x: b0.x0 + (P.clearance || 0), y: b0.y0 + (P.clearance || 0), rot: allowedRotations(D.components.find(c => c.id === x.dataset.pl))[0], label: '' }); relabel(); sel = D.placements.length - 1; setTab('2d'); touch(); drawComps(); update(); });
    }

    /* ── nesting ── */
    async function runNest() {
      const s = stock(); if (!s) throw new AppError('Select a plate or leftover first.'); if (!D.components.length) throw new AppError('Add at least one component first.'); if (busy) return;
      const params = cleanParams(P), comps = D.components.map(cleanComponent), key = s.id, b = $('[data-nest]', el); busy = true; b.disabled = true;
      try { const r = await nestAsync(s.geometry, comps, params, { budgetMs: 5000, onProgress: p => b.textContent = `Nesting ${Math.round(p * 100)}%` }); if (!el.contains(b) || D.stockId !== key) return; D.placements = r.placements; trim(); sel = -1; touch(); }
      finally { busy = false; b.disabled = false; b.textContent = 'Run nesting'; }
      drawComps(); update();
    }
    $('[data-nest]', el).onclick = act(runNest);

    /* ── preview ── */
    const jobLike = s => ({ stockGeometry: s.geometry, thickness: s.thickness, density: s.density, components: D.components, placements: D.placements, params: cleanParams(P), status: 'Planned' });
    function update(light) {
      const s = stock(); sc = null; checks = { ok: false, errors: [] }; let bad = '';
      if (s) try { const j = jobLike(s); checks = validateLayout(s.geometry, D.components, D.placements, j.params); sc = jobScene(j); } catch (e) { bad = e.message; }
      if (tab === '2d') draw2d(); if (!light && tab === '3d') draw3d(s);
      const miss = D.components.filter(c => placed(c.id) < c.qty), msgs = [];
      if (bad) msgs.push(['bad', bad]);
      checks.errors.slice(0, 5).forEach(e => msgs.push(['bad', e.msg + '.']));
      if (s && miss.length && !busy) msgs.push(['warn', `Not placed: ${miss.map(c => `${c.qty - placed(c.id)} × ${c.mark || c.name}`).join(', ')}. ${D.placements.length ? 'There is no room left for them on this material, or nesting has not been run after a change.' : 'Run nesting, or this part does not fit this material.'}`]);
      if (s && D.placements.length && checks.ok && !bad) msgs.push(['info', 'THEORETICAL LAYOUT. Every part is inside the material, with correct kerf and edge clearance. Nothing has been cut yet.']);
      $('[data-msgs]', el).innerHTML = msgs.map(([k, t]) => `<div class="msg ${k}"${k === 'bad' ? ' role="alert"' : ''}>${esc(t)}</div>`).join('');
      $('[data-ps]', el).textContent = `Kerf ${mm(P.kerf)}, edge ${mm(P.clearance)} mm`;
      const good = checks.ok && !bad && D.placements.length > 0; $('[data-plan]', el).disabled = $('[data-confirm]', el).disabled = !good;
      $('[data-info]', el).innerHTML = s ? kv([['ID', s.id], ['Original plate', s.plateId], ['Heat Number', esc(s.heatNo)], ['Plate Number', esc(s.plateNo)], ['Material Grade', esc(s.grade)], ['Thickness', mm(s.thickness) + ' mm'], ['Overall size', `${mm(s.bbox.w)} × ${mm(s.bbox.h)} mm`], ['Shape', esc(R.shapeName(s.geometry[0]))], ['Area', m2(s.area) + ' m²'], ['Weight', kg(weight(s.area, s.thickness, s.density)) + ' kg'], ['Status', pill(s.status)]]) : '<p class="muted small">Choose the plate or leftover to cut.</p>';
      $('[data-res]', el).innerHTML = sc && D.placements.length ? balance(sc.cut, s) + sc.cut.remnants.map((r, i) => `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line2)"><b class="small">Leftover ${i + 1}: ${esc(r.shape)}</b>${kv([['Overall', `${mm(r.bbox.w)} × ${mm(r.bbox.h)} mm`], r.rect && ['Largest full rectangle', `${mm(r.rect.w)} × ${mm(r.rect.h)} mm`], ['Area', m2(r.area) + ' m²'], ['Weight', kg(weight(r.area, s.thickness, s.density)) + ' kg']])}</div>`).join('') : '<p class="muted small">Used material, kerf, scrap and leftover appear here after nesting.</p>';
    }
    function draw3d(s) { if (!s) { v.showStock({ geometry: R.rectRegion(0, 0, 6000, 2000), thickness: 16, title: 'Select material to begin' }); v.note(''); return; } if (sc && D.placements.length) { v.showResult(sc); v.note('Theoretical preview, not cut'); } else { v.showStock({ geometry: s.geometry, thickness: s.thickness, leftover: s.type === 'remnant', title: s.id, sub: `Heat ${s.heatNo}, ${s.grade}, ${mm(s.thickness)} mm` }); v.note(''); } }
    function setTab(t) { tab = t; $$('[data-tab]', el).forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $('[data-v3]', el).hidden = t !== '3d'; $('[data-p2]', el).hidden = t !== '2d'; $('[data-sel]', el).hidden = t !== '2d'; }
    $$('[data-tab]', el).forEach(b => b.onclick = () => { setTab(b.dataset.tab); update(); });

    /* ── 2D editor ── */
    function draw2d() {
      const p2 = $('[data-p2]', el), box = $('[data-sel]', el);
      if (!sc) { p2.innerHTML = '<div class="empty" style="margin:auto">Select material first.</div>'; box.innerHTML = ''; return; }
      p2.innerHTML = svgLayout(sc, { errors: checks.errors, sel, interactive: true }); const svg = $('svg', p2); svg.classList.add('edit');
      $$('.part', svg).forEach(g => { g.onpointerdown = e => startDrag(e, svg, +g.dataset.i); g.onkeydown = e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!k) return; e.preventDefault(); sel = +g.dataset.i; const q = D.placements[sel], st = e.shiftKey ? 10 : 1; q.x = R.r3(q.x + k[0] * st); q.y = R.r3(q.y + k[1] * st); touch(); update(); $(`.part[data-i="${sel}"]`, p2)?.focus(); }; });
      const q = D.placements[sel]; if (!q) { box.innerHTML = '<p class="small muted">Drag a part to move it. It snaps to legal cut lines. Select a part to type its exact position, or use the arrow keys (Shift = 10 mm).</p>'; return; }
      const c = D.components.find(z => z.id === q.compId), can = allowedRotations(c).length > 1;
      box.innerHTML = `<div class="row" style="align-items:end"><b style="min-width:70px">${esc(q.label)}</b><label class="f" style="width:120px"><span>X (mm)</span><input type="number" step="any" data-x value="${q.x}"></label><label class="f" style="width:120px"><span>Y (mm)</span><input type="number" step="any" data-y value="${q.y}"></label><button class="btn" data-rot ${can ? '' : 'disabled title="Rotation is not permitted for this component"'}>Rotate 90°</button><button class="btn danger" data-del>Take off layout</button></div>`;
      const set = () => { const x = +$('[data-x]', box).value, y = +$('[data-y]', box).value; if (Number.isFinite(x) && Number.isFinite(y)) { q.x = R.r3(x); q.y = R.r3(y); touch(); update(); } }; $('[data-x]', box).onchange = set; $('[data-y]', box).onchange = set;
      $('[data-rot]', box).onclick = () => { q.rot = !q.rot; touch(); update(); }; $('[data-del]', box).onclick = () => { D.placements.splice(sel, 1); sel = -1; relabel(); touch(); drawComps(); update(); };
    }
    function startDrag(e, svg, i) {
      e.preventDefault(); sel = i; const q = D.placements[i], m = svg.getScreenCTM().inverse(), at = ev => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m); return [p.x, -p.y]; }, [sx, sy] = at(e), ox = q.x, oy = q.y, g = $(`.part[data-i="${i}"]`, svg), s = stock();
      const z = componentSize(D.components.find(c => c.id === q.compId), q.rot), gap = P.kerf + P.partGap, near = Math.max(s.bbox.w, s.bbox.h) * .008; let moved = false;
      const X = [], Y = []; for (const poly of s.geometry) for (const r of [poly.outer, ...poly.holes]) for (const [x, y] of r.length > 60 ? [] : r) { X.push(x + P.clearance, x - P.clearance - z.w); Y.push(y + P.clearance, y - P.clearance - z.h); }
      D.placements.forEach((o, k) => { if (k === i) return; const w = componentSize(D.components.find(c => c.id === o.compId), o.rot); X.push(o.x + w.w + gap, o.x - gap - z.w, o.x, o.x + w.w - z.w); Y.push(o.y + w.h + gap, o.y - gap - z.h, o.y, o.y + w.h - z.h); });
      const snap = (val, L) => { let b = Math.round(val), d = near; for (const l of L) if (Math.abs(l - val) < d) { d = Math.abs(l - val); b = l; } return R.r3(b); };
      const mv = ev => { const [x, y] = at(ev); if (!moved && Math.hypot(x - sx, y - sy) < near * .4) return; moved = true; q.x = snap(ox + x - sx, X); q.y = snap(oy + y - sy, Y); g.setAttribute('transform', `translate(${q.x - ox} ${-(q.y - oy)})`); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved) touch(); update(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    }

    /* ── save / confirm ── */
    const payload = () => { const miss = D.components.filter(c => placed(c.id)); return { ...D, components: miss }; };
    $('[data-plan]', el).onclick = act(async () => { const j = await savePlan({ ...D }); saving = true; dirty = false; toast(`${j.id} saved as a theoretical plan. Material is reserved.`); location.hash = '#/view/' + j.id; });
    $('[data-confirm]', el).onclick = act(async () => {
      const s = stock(), miss = D.components.filter(c => placed(c.id) < c.qty);
      if (!D.jobNo.trim()) throw new AppError('Job Number is required.'); if (!D.operator.trim()) throw new AppError('Operator name is required.');
      const r = await dialog({ title: 'Confirm actual cutting', wide: true, ok: 'Confirm and update stock', kind: 'go', body: `<p>This records a <b>completed</b> cut on ${s.id} (Heat ${esc(s.heatNo)}, plate ${esc(s.plateNo)}). ${num(D.placements.length)} part${D.placements.length === 1 ? '' : 's'} go to job <b>${esc(D.jobNo)}</b>.</p>${miss.length ? `<div class="msg warn">Not on this layout, so not recorded as cut: ${esc(miss.map(c => `${c.qty - placed(c.id)} × ${c.mark || c.name}`).join(', '))}.</div>` : ''}${balance(sc.cut, s)}<p>${sc.cut.remnants.length ? `${sc.cut.remnants.length} leftover piece${sc.cut.remnants.length === 1 ? '' : 's'} will receive ${sc.cut.remnants.length === 1 ? 'a new Remnant ID' : 'separate Remnant IDs because the pieces are physically apart'}.` : 'No reusable leftover remains.'}</p><label class="check"><input type="checkbox" name="done"><span>The plate has been physically cut to this layout and the dimensions were checked.</span></label>`,
        onOk: async d => { if (!$('[name=done]', d).checked) throw new AppError('Tick the box only after the plate has really been cut. Otherwise save it as a plan.'); return confirmCut(payload()); } });
      if (r) { saving = true; dirty = false; toast(`${r.job.id} confirmed. ${r.remnants.length ? 'Leftover: ' + r.remnants.map(x => x.id).join(', ') : ''}`); location.hash = '#/view/' + r.job.id; }
    });
    compForm(); drawStock(); drawComps(); setTab('3d'); update();
  }
};
export function balance(cut, s) {
  const W = a => kg(weight(a, s.thickness, s.density)), row = (n, a, c) => `<tr><td><i style="background:${c}"></i>${n}</td><td class="n">${m2(a)} m²</td><td class="n">${W(a)} kg</td></tr>`;
  return `<table class="balance"><tbody>${row('Used in parts', cut.usedArea, 'var(--used)')}${row('Reusable leftover', cut.remnantArea, 'var(--left)')}${row('Scrap trim', cut.scrapArea, 'var(--scrap)')}${row('Kerf loss', cut.kerfArea, '#ff7a1a')}</tbody><tfoot><tr><td>Material before cut</td><td class="n">${m2(cut.stockArea)} m²</td><td class="n">${W(cut.stockArea)} kg</td></tr></tfoot></table><p class="small muted" style="margin-top:6px">Yield ${pct(utilisation(cut.usedArea, cut.scrapArea + cut.kerfArea))} (used ÷ used + scrap + kerf)</p>`;
}
