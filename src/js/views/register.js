import { state } from '../core/store.js';
import { $, $$, esc, today, mm, kg, m2, debounce } from '../core/util.js';
import { registerPlate, updatePlate, checkDuplicate, byPlate, plateJobs } from '../services/inventory.js';
import * as R from '../geometry/region.js';
import { weight } from '../geometry/cutting.js';
import { mountViewer } from '../three/panel.js';
import { plateSvg } from '../reports/plate-drawing.js';
import { act, toast, dialog } from './ui.js';
export default {
  title: 'Plate Registration',
  render(el, [editId]) {
    const old = editId && byPlate(editId), p = old || { receivedDate: today(), grade: state.settings.grades[0]?.name };
    const locked = old && plateJobs(old.id).some(j => !['Cancelled', 'Reversed'].includes(j.status)), lk = locked ? 'readonly' : '';
    const grades = new Map([...state.plates.map(x => [x.grade, x.density]), ...state.settings.grades.map(g => [g.name, g.density])]);
    const sup = [...new Set(state.plates.map(x => x.supplier).filter(Boolean))];
    const f = (n, l, a = '', req = true) => `<label class="f"><span>${l}${req ? ' <i>*</i>' : ''}</span><input name="${n}" value="${esc(p[n] ?? '')}" ${req ? 'required' : ''} ${a}></label>`;
    el.innerHTML = `<div class="reg"><form class="card" novalidate><header><h2>${old ? 'Edit ' + old.id : 'New steel plate'}</h2><span class="muted small">Plate ID is generated automatically</span></header><div class="body grid g2">
      ${locked ? '<div class="msg info span">Heat, plate number, grade and dimensions are locked because cutting is recorded against this plate.</div>' : ''}
      ${f('heatNo', 'Heat Number', lk + ' autocomplete="off" maxlength="80"')}${f('plateNo', 'Plate Number', lk + ' autocomplete="off" maxlength="80"')}<div class="span" data-dup hidden></div>
      <label class="f"><span>Material Grade <i>*</i></span><select name="grade" ${locked ? 'disabled' : ''}>${[...grades.keys()].map(g => `<option${g === p.grade ? ' selected' : ''}>${esc(g)}</option>`).join('')}<option value="+">Other grade…</option></select></label>
      <div class="span grid g2" data-og hidden><label class="f"><span>New Grade Name <i>*</i></span><input name="newGrade" maxlength="60" placeholder="e.g. IS 2062 E250"></label><label class="f"><span>Density (kg/m³) <i>*</i></span><input name="newDensity" type="number" step="any" value="7850"></label></div>
      ${f('thickness', 'Plate Thickness (mm)', lk + ' type="number" step="any" min="0" inputmode="decimal"')}${f('length', 'Original Length (mm)', lk + ' type="number" step="any" min="0" inputmode="decimal"')}${f('width', 'Original Width (mm)', lk + ' type="number" step="any" min="0" inputmode="decimal"')}
      ${f('receivedDate', 'Material Receiving Date', `type="date" max="${today()}"`)}
      <details class="span more" ${old ? 'open' : ''}><summary>More details (supplier, PO, test certificate, remarks)</summary><div class="grid g2">
      ${f('supplier', 'Supplier Name', 'list="sup"', false)}<datalist id="sup">${sup.map(s => `<option value="${esc(s)}">`).join('')}</datalist>${f('poNo', 'Purchase Order Number', '', false)}
      <details class="span" ${p.outline ? 'open' : ''}><summary class="small">Plate is not a full rectangle (corner missing, old offcut)</summary><label class="f" style="margin-top:8px"><span>Corner points X,Y in mm, separated by semicolons. Start from 0,0 at the bottom-left.</span><textarea name="outline" ${lk} placeholder="0,0; 4000,0; 4000,1200; 3100,2000; 0,2000">${p.outline ? p.outline.map(q => q.join(',')).join('; ') : ''}</textarea></label></details>
      ${old ? '' : `<label class="f"><span>Material Test Certificate (PDF)</span><input type="file" name="mtc" accept=".pdf" multiple></label><p class="small muted" style="align-self:end">The plate drawing is made automatically from the sizes entered here.</p>`}
      <label class="f span"><span>Remarks</span><textarea name="remarks">${esc(p.remarks || '')}</textarea></label>
      </div></details>
      <div class="span row"><button class="btn primary" type="submit">${old ? 'Save changes' : 'Register plate'}</button><button class="btn" type="reset">Clear</button><span data-err class="small" style="color:var(--bad)" role="alert"></span></div></div></form>
      <div class="stack"><section class="card"><header><h2>3D plate</h2><span class="muted small" data-w></span></header><div data-v></div></section><section class="card"><header><h2>Original plate drawing</h2><span class="muted small">Drawn from the sizes entered</span></header><div class="body" data-d></div></section></div></div>`;
    const form = $('form', el), v = mountViewer($('[data-v]', el), { legend: false }), err = $('[data-err]', el);
    const read = () => { const d = Object.fromEntries(new FormData(form)); if (locked) d.grade = old.grade; const other = d.grade === '+'; $('[data-og]', el).hidden = !other; if (other) d.grade = (d.newGrade || '').trim(); d.density = locked ? old.density : other ? Number(d.newDensity) : grades.get(d.grade); delete d.newGrade; delete d.newDensity; for (const k of ['thickness', 'length', 'width']) d[k] = d[k] === '' ? '' : Number(d[k]); d.outline = (d.outline || '').trim() ? R.parseOutline(d.outline) : null; return d; };
    const draw = () => {
      const d = read(), ok = d.length >= 50 && d.width >= 50 && d.thickness > 0, demo = !ok;
      let g = R.rectRegion(0, 0, ok ? d.length : 6000, ok ? d.width : 2000); if (ok && d.outline && !R.validateOutline(d.outline)) g = [{ outer: d.outline, holes: [] }];
      const t = ok ? d.thickness : 16, dens = d.density || 7850, a = R.area(g);
      v.showStock({ geometry: g, thickness: t, title: demo ? 'Enter dimensions' : `Heat ${d.heatNo || '–'}  |  Plate ${d.plateNo || '–'}`, sub: demo ? 'Example proportions shown' : `${d.grade}, ${mm(t)} mm thick, original ${mm(d.length)} × ${mm(d.width)}` });
      $('[data-d]', el).innerHTML = demo ? '<p class="muted small">Enter thickness, length and width to see the drawing.</p>' : plateSvg({ ...d, id: old?.id, density: dens, outline: g[0].outer === d.outline ? d.outline : null, heatNo: d.heatNo || '-', plateNo: d.plateNo || '-' });
      $('[data-w]', el).textContent = demo ? '' : `${m2(a)} m², about ${kg(weight(a, t, dens))} kg at ${dens} kg/m³`;
    };
    const dup = () => { const d = read(), box = $('[data-dup]', el), r = d.plateNo && d.heatNo ? checkDuplicate(d, old && old.id) : null; box.hidden = !r; if (r) box.innerHTML = `<div class="msg ${r.level === 'block' ? 'bad' : 'warn'}">${esc(r.msg)}</div>`; };
    const later = debounce(() => { draw(); dup(); }, 180); form.oninput = () => { err.textContent = ''; later(); }; form.onreset = () => setTimeout(() => { draw(); dup(); }); draw();
    form.onsubmit = e => { e.preventDefault(); act(async () => {
      err.textContent = ''; const d = read();
      try {
        if (old) { await updatePlate(old.id, d); toast(old.id + ' updated'); location.hash = '#/view/' + old.id; return; }
        const docs = [...form.mtc.files].map(file => ({ file, category: 'Material Test Certificate' }));
        let plate;
        try { plate = await registerPlate(d, { docs }); }
        catch (x) { if (x.duplicate?.level !== 'warn') throw x; if (!await dialog({ title: 'Possible duplicate plate', body: `<div class="msg warn">${esc(x.message)}</div><p>Register it as a new plate?</p>`, ok: 'Yes, it is a different plate' })) return; plate = await registerPlate(d, { docs, allowWarning: true }); }
        toast(`${plate.id} registered`); location.hash = '#/view/' + plate.id;
      } catch (x) { err.textContent = x.message; throw x; }
    })({ currentTarget: $('[type=submit]', form) }); };
  }
};
