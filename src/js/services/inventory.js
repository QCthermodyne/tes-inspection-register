/** inventory.js — plates, cutting operations, leftovers. Every rule about material identity lives here. */
import { state, commit, nextId } from '../core/store.js';
import { AppError, norm, today, mm } from '../core/util.js';
import * as R from '../geometry/region.js';
import { computeCut, describe, validateLayout, weight, placementRegion, sequence, torchPath, componentSize } from '../geometry/cutting.js';

export const byPlate = id => state.plates.find(p => p.id === id);
export const byRemnant = id => state.remnants.find(r => r.id === id);
export const byJob = id => state.jobs.find(j => j.id === id);
export const plateGeometry = p => p.outline && p.outline.length ? [{ outer: p.outline, holes: [] }] : R.rectRegion(0, 0, p.length, p.width);

/** Uniform view of anything that can be cut. */
export function getStock(type, id) {
  const s = type === 'plate' ? byPlate(id) : byRemnant(id);
  if (!s) return null;
  const plate = type === 'plate' ? s : byPlate(s.plateId);
  const geometry = type === 'plate' ? plateGeometry(s) : s.geometry;
  return { type, id, rec: s, plate, geometry, plateId: plate.id, heatNo: plate.heatNo, plateNo: plate.plateNo, grade: plate.grade, thickness: plate.thickness, density: plate.density, status: s.status, bbox: R.bbox(geometry), area: R.area(geometry) };
}
export const plateJobs = plateId => state.jobs.filter(j => j.plateId === plateId);
export const isLive = r => r.status === 'Available' || r.status === 'Reserved';

/* ───────── Plates ───────── */
const text = (v, label, max = 80) => { v = String(v ?? '').trim(); if (!v) throw new AppError(`${label} is required.`); if (v.length > max) throw new AppError(`${label} is too long.`); return v; };
const dim = (v, label, lo, hi) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n)) throw new AppError(`${label} must be a number.`); if (n < lo || n > hi) throw new AppError(`${label} must be between ${mm(lo)} and ${mm(hi)} mm.`); return R.r3(n); };

export function checkDuplicate(d, exceptId) {
  const same = state.plates.filter(p => p.id !== exceptId && norm(p.plateNo) === norm(d.plateNo));
  const exact = same.find(p => norm(p.heatNo) === norm(d.heatNo));
  if (exact) return { level: 'block', plate: exact, msg: `Plate ${exact.plateNo} of Heat ${exact.heatNo} is already registered as ${exact.id}.` };
  if (same.length) return { level: 'warn', plate: same[0], msg: `Plate number ${same[0].plateNo} already exists under Heat ${same[0].heatNo} (${same[0].id}). Check that this is a different plate.` };
  return null;
}
export function cleanPlate(d) {
  const out = {
    heatNo: text(d.heatNo, 'Heat Number'), plateNo: text(d.plateNo, 'Plate Number'), grade: text(d.grade, 'Material Grade'),
    thickness: dim(d.thickness, 'Thickness', 0.5, 500), length: dim(d.length, 'Original Length', 50, 30000), width: dim(d.width, 'Original Width', 50, 6000),
    supplier: String(d.supplier || '').trim(), receivedDate: d.receivedDate || '', poNo: String(d.poNo || '').trim(), remarks: String(d.remarks || '').trim(), outline: null
  };
  if (!/^\d{4}-\d\d-\d\d$/.test(out.receivedDate)) throw new AppError('Material Receiving Date is required.');
  if (out.receivedDate > today()) throw new AppError('Material Receiving Date cannot be in the future.');
  if (d.outline && d.outline.length) {
    const e = R.validateOutline(d.outline); if (e) throw new AppError('Irregular outline: ' + e);
    const b = R.bbox([{ outer: d.outline }]);
    if (Math.abs(b.x0) > 0.001 || Math.abs(b.y0) > 0.001) throw new AppError('Irregular outline must start from 0,0 (lowest X and Y must both be 0).');
    if (Math.abs(b.w - out.length) > 0.01 || Math.abs(b.h - out.width) > 0.01) throw new AppError(`Outline measures ${mm(b.w)} × ${mm(b.h)} mm but the entered size is ${mm(out.length)} × ${mm(out.width)} mm.`);
    out.outline = d.outline;
  }
  const g = state.settings.grades.find(g => g.name === out.grade);
  const dens = Number(d.density || (g && g.density));
  if (!(dens > 500 && dens < 25000)) throw new AppError('Enter the density of this grade in kg/m³, for example 7850.');
  out.density = dens;
  return out;
}
export async function registerPlate(d, { allowWarning = false, docs = [], user = '' } = {}) {
  const clean = cleanPlate(d), dup = checkDuplicate(clean);
  if (dup && (dup.level === 'block' || !allowWarning)) { const e = new AppError(dup.msg); e.duplicate = dup; throw e; }
  const counters = { ...state.counters }, id = nextId('PL', counters);
  const plate = { id, ...clean, status: 'Available', createdAt: new Date().toISOString() };
  const { metas, files } = prepDocs(docs, { plateId: id });
  await commit({ put: { plates: [plate], docs: metas, files }, counters, log: { type: 'Plate received', ref: id, plateId: id, text: `${plate.heatNo} / ${plate.plateNo}, ${mm(plate.length)} × ${mm(plate.width)} × ${mm(plate.thickness)} mm, ${plate.grade}`, user } });
  return plate;
}
export async function updatePlate(id, d) {
  const old = byPlate(id), clean = cleanPlate({ ...old, ...d });
  const dup = checkDuplicate(clean, id); if (dup && dup.level === 'block') throw new AppError(dup.msg);
  const locked = plateJobs(id).some(j => j.status !== 'Cancelled' && j.status !== 'Reversed');
  const keys = ['heatNo', 'plateNo', 'grade', 'thickness', 'length', 'width'];
  if (locked && (keys.some(k => clean[k] !== old[k]) || JSON.stringify(clean.outline) !== JSON.stringify(old.outline || null))) throw new AppError('Heat, plate number, grade and dimensions are locked because cutting is recorded against this plate.');
  if (locked) clean.density = old.density;
  const changed = Object.keys(clean).filter(k => JSON.stringify(clean[k]) !== JSON.stringify(old[k] ?? null) && !(clean[k] === '' && !old[k]));
  await commit({ put: { plates: [{ ...old, ...clean }] }, log: { type: 'Plate edited', ref: id, plateId: id, text: changed.length ? 'Changed: ' + changed.map(k => `${k} "${JSON.stringify(old[k] ?? '')}" → "${JSON.stringify(clean[k] ?? '')}"`.replace(/"{1,2}/g, '')).join('; ') : 'Saved without changes' } });
}
export async function deletePlate(id) {
  if (plateJobs(id).some(j => !['Cancelled'].includes(j.status))) throw new AppError('This plate has cutting records. It cannot be deleted because traceability would be lost. Reverse or cancel is recorded in history instead.');
  const p = byPlate(id), docs = state.docs.filter(d => d.plateId === id).map(d => d.id);
  await commit({ del: { plates: [id], jobs: plateJobs(id).map(j => j.id), docs, files: docs }, log: { type: 'Plate deleted', ref: id, plateId: id, text: `${p.heatNo} / ${p.plateNo}` } });
}
export async function scrapStock(type, id, reason) {
  const s = getStock(type, id);
  if (s.status !== 'Available') throw new AppError(`Only Available material can be scrapped. ${id} is ${s.status}.`);
  const rec = { ...s.rec, status: 'Scrapped', scrapReason: reason, scrappedAt: new Date().toISOString() };
  const put = type === 'plate' ? { plates: [rec] } : { remnants: [rec], plates: [withPlateStatus(s.plate, [rec])] };
  await commit({ put, log: { type: 'Material scrapped', ref: id, plateId: s.plateId, text: `${reason || 'No reason given'} (${mm(R.r3(weight(s.area, s.thickness, s.density)))} kg)` } });
}
export async function setReserved(id, on, note = '') {
  const r = byRemnant(id);
  if (on ? r.status !== 'Available' : r.status !== 'Reserved' || r.reservedByJob) throw new AppError(r.reservedByJob ? `${id} is reserved by cutting plan ${r.reservedByJob}. Cancel the plan to release it.` : `${id} is ${r.status}.`);
  await commit({ put: { remnants: [{ ...r, status: on ? 'Reserved' : 'Available', reserveNote: on ? note : '' }] }, log: { type: on ? 'Leftover reserved' : 'Leftover released', ref: id, plateId: r.plateId, text: note } });
}

/** Plate status follows its live leftovers. */
function withPlateStatus(plate, changedRemnants, removed = []) {
  const m = new Map(state.remnants.filter(r => r.plateId === plate.id && !removed.includes(r.id)).map(r => [r.id, r]));
  changedRemnants.forEach(r => m.set(r.id, r));
  const all = [...m.values()];
  if (!all.length) return { ...plate, status: 'Consumed' };
  return { ...plate, status: all.some(isLive) ? 'Partially Consumed' : 'Consumed' };
}

/* ───────── Cutting operations ───────── */
export function cleanComponent(c) {
  const shape = c.shape || 'rect', out = { id: c.id, mark: String(c.mark || '').trim(), name: text(c.name, 'Component Name'), shape, orient: c.orient || 'any' };
  if (shape === 'polygon') {
    const e = R.validateOutline(c.points || []); if (e) throw new AppError(`${out.name}: ${e}`);
    const b = R.bbox([{ outer: c.points }]); out.points = c.points; out.length = b.w; out.width = b.h;
  } else {
    out.length = dim(c.length, `${out.name}: ${shape === 'circle' ? 'Diameter' : 'Length'}`, 5, 30000);
    out.width = shape === 'circle' ? out.length : dim(c.width, `${out.name}: Width`, 5, 30000);
  }
  out.qty = Number(c.qty); if (!Number.isInteger(out.qty) || out.qty < 1 || out.qty > 500) throw new AppError(`${out.name}: Quantity must be a whole number from 1 to 500.`);
  return out;
}
export function cleanParams(p) {
  const f = (k, l, lo, hi) => { const n = Number(p[k]); if (p[k] === '' || !Number.isFinite(n) || n < lo || n > hi) throw new AppError(`${l} must be between ${lo} and ${hi} mm.`); return R.r3(n); };
  return { kerf: f('kerf', 'Cutting kerf', 0, 30), clearance: f('clearance', 'Edge clearance', 0, 200), partGap: f('partGap', 'Extra gap between parts', 0, 200), minWidth: f('minWidth', 'Minimum reusable width', 0, 5000), minLength: f('minLength', 'Minimum reusable length', 0, 20000), trimSlivers: !!p.trimSlivers, fill: p.fill || 'auto', torch: p.torch || 'cw' };
}
const CUTTABLE = ['Available', 'Reserved', 'Under Cutting'];
function assertStock(s, jobId) {
  if (!s) throw new AppError('Select a plate or leftover first.');
  if (!CUTTABLE.includes(s.status)) throw new AppError(`${s.id} is ${s.status} and cannot be cut.`);
  if (s.rec.reservedByJob && s.rec.reservedByJob !== jobId) throw new AppError(`${s.id} is already reserved by cutting plan ${s.rec.reservedByJob}.`);
}
function buildJob(d, s) {
  if (!d.placements || !d.placements.length) throw new AppError('Nothing is placed on the plate yet. Run nesting or place parts first.');
  const params = cleanParams(d.params), components = d.components.map(cleanComponent);
  const v = validateLayout(s.geometry, components, d.placements, params);
  if (!v.ok) throw new AppError('Layout is not cuttable. ' + v.errors[0].msg + '.');
  if (!/^\d{4}-\d\d-\d\d$/.test(d.date || '')) throw new AppError('Cutting date is required.');
  if (s.plate.receivedDate && d.date < s.plate.receivedDate) throw new AppError(`Cutting date is before the plate was received (${s.plate.receivedDate}).`);
  const src = s.type === 'remnant' ? s.rec.cuttingDate : ''; if (src && d.date < src) throw new AppError(`Cutting date is before this leftover was created (${src}).`);
  return { jobNo: text(d.jobNo, 'Job Number'), date: d.date, operator: text(d.operator, 'Operator name'), remarks: String(d.remarks || '').trim(), stockType: s.type, stockId: s.id, plateId: s.plateId, heatNo: s.heatNo, plateNo: s.plateNo, grade: s.grade, thickness: s.thickness, density: s.density, params, components, placements: d.placements.map(p => ({ compId: p.compId, x: R.r3(p.x), y: R.r3(p.y), rot: !!p.rot, label: p.label })), stockGeometry: s.geometry };
}
const stockPut = (s, patch) => { const rec = { ...s.rec, ...patch }; return s.type === 'plate' ? { plates: [rec] } : { remnants: [rec] }; };

/** Save a THEORETICAL layout. Material is reserved, nothing is consumed. */
export async function savePlan(d) {
  const s = getStock(d.stockType, d.stockId); assertStock(s, d.id);
  const old = d.id && byJob(d.id); if (old && !['Planned', 'In Cutting'].includes(old.status)) throw new AppError(`${old.id} is ${old.status} and cannot be changed.`);
  const body = buildJob(d, s), counters = { ...state.counters }, id = old ? old.id : nextId('CT', counters);
  const job = { createdAt: new Date().toISOString(), ...old, ...body, id, status: old ? old.status : 'Planned' };
  const put = stockPut(s, { status: job.status === 'In Cutting' && s.type === 'plate' ? 'Under Cutting' : 'Reserved', reservedByJob: id });
  if (old && old.stockId !== s.id) { const o = getStock(old.stockType, old.stockId); for (const [k, v] of Object.entries(stockPut(o, { status: 'Available', reservedByJob: '' }))) put[k] = [...(put[k] || []), ...v]; }
  await commit({ put: { ...put, jobs: [job] }, counters, log: { type: old ? 'Cutting plan changed' : 'Cutting plan saved', ref: id, plateId: s.plateId, jobNo: job.jobNo, text: `Theoretical layout, ${job.placements.length} part(s) on ${s.id}` } });
  return job;
}
export async function startCutting(id) {
  const j = byJob(id); if (j.status !== 'Planned') throw new AppError(`${id} is ${j.status}.`);
  const s = getStock(j.stockType, j.stockId); assertStock(s, id);
  await commit({ put: { ...stockPut(s, { status: s.type === 'plate' ? 'Under Cutting' : 'Reserved', reservedByJob: id }), jobs: [{ ...j, status: 'In Cutting', startedAt: new Date().toISOString() }] }, log: { type: 'Cutting started', ref: id, plateId: j.plateId, jobNo: j.jobNo, text: `${s.id} on the cutting bed` } });
}
export async function cancelPlan(id) {
  const j = byJob(id); if (!['Planned', 'In Cutting'].includes(j.status)) throw new AppError(`${id} is ${j.status}.`);
  const s = getStock(j.stockType, j.stockId);
  await commit({ put: { ...stockPut(s, { status: 'Available', reservedByJob: '' }), jobs: [{ ...j, status: 'Cancelled', cancelledAt: new Date().toISOString() }] }, log: { type: 'Cutting plan cancelled', ref: id, plateId: j.plateId, jobNo: j.jobNo, text: `${s.id} released` } });
}

/**
 * Record an ACTUAL completed cut: stock is consumed, parts are issued to the job and every
 * separate connected leftover receives its own Remnant ID — all in one database transaction.
 */
export async function confirmCut(d) {
  const s = getStock(d.stockType, d.stockId); assertStock(s, d.id);
  const old = d.id && byJob(d.id); if (old && !['Planned', 'In Cutting'].includes(old.status)) throw new AppError(`${old.id} is already ${old.status}.`);
  if (d.date > today()) throw new AppError('An actual cut cannot be confirmed with a future date. Save it as a plan instead.');
  const body = buildJob(d, s), counters = { ...state.counters }, id = old ? old.id : nextId('CT', counters), now = new Date().toISOString();
  const cut = computeCut(s.geometry, body.components, body.placements, body.params);
  if (Math.abs(cut.balance) > 1) throw new AppError('Material balance check failed. The cut was not recorded.');
  const W = a => weight(a, s.thickness, s.density);
  const remnants = cut.remnants.map(r => ({
    id: nextId('RM', counters), plateId: s.plateId, heatNo: s.heatNo, plateNo: s.plateNo, grade: s.grade, thickness: s.thickness, density: s.density,
    parentType: s.type, parentId: s.id, sourceJobId: id, sourceJobNo: body.jobNo, cuttingDate: body.date, geometry: r.geometry, bbox: r.bbox, area: r.area, usableArea: r.usableArea,
    volume: r.area * s.thickness, weight: W(r.area), rect: r.rect, shape: r.shape, status: 'Available', createdAt: now
  }));
  const job = { createdAt: now, ...old, ...body, id, status: 'Confirmed', confirmedAt: now, confirmedBy: body.operator,
    result: { stockArea: cut.stockArea, usedArea: cut.usedArea, kerfArea: cut.kerfArea, scrapArea: cut.scrapArea, remnantArea: cut.remnantArea, scrap: cut.scrap, remnantIds: remnants.map(r => r.id), weights: { stock: W(cut.stockArea), used: W(cut.usedArea), kerf: W(cut.kerfArea), scrap: W(cut.scrapArea), remnant: W(cut.remnantArea) } } };
  const put = { jobs: [job], remnants: [...remnants] };
  if (s.type === 'plate') put.plates = [{ ...s.rec, reservedByJob: '', consumedByJob: id, status: remnants.length ? 'Partially Consumed' : 'Consumed' }];
  else { const rec = { ...s.rec, reservedByJob: '', consumedByJob: id, status: remnants.length ? 'Partially Consumed' : 'Consumed' }; put.remnants.push(rec); put.plates = [withPlateStatus(s.plate, put.remnants)]; }
  await commit({ put, counters, log: { type: 'Cutting confirmed', ref: id, plateId: s.plateId, jobNo: body.jobNo, user: body.operator, text: `${s.id}: ${body.placements.length} part(s) cut, ${remnants.length ? 'leftover ' + remnants.map(r => r.id).join(', ') : 'no reusable leftover'}` } });
  return { job, remnants };
}
/** Undo a wrong entry. Only possible while its leftovers are untouched. History is kept. */
export async function reverseJob(id, reason) {
  const j = byJob(id); if (j.status !== 'Confirmed') throw new AppError(`${id} is ${j.status}.`);
  const kids = j.result.remnantIds.map(byRemnant), busy = kids.find(r => r.status !== 'Available');
  if (busy) throw new AppError(`Cannot reverse: leftover ${busy.id} is already ${busy.status}. Reverse the later entry first.`);
  const s = getStock(j.stockType, j.stockId), rec = { ...s.rec, status: 'Available', consumedByJob: '' };
  const del = { remnants: j.result.remnantIds };
  const put = { jobs: [{ ...j, status: 'Reversed', reversedAt: new Date().toISOString(), reverseReason: reason }] };
  if (s.type === 'plate') put.plates = [rec]; else { put.remnants = [rec]; put.plates = [withPlateStatus(s.plate, [rec], j.result.remnantIds)]; }
  await commit({ put, del, log: { type: 'Cutting entry reversed', ref: id, plateId: j.plateId, jobNo: j.jobNo, text: `${reason || 'No reason given'}. ${s.id} restored, removed ${j.result.remnantIds.join(', ') || 'no leftovers'}` } });
}

/** Ordered story of one plate: every stock item with the operation that consumed it. */
export function traceTree(plateId) {
  const p = byPlate(plateId); if (!p) return null;
  const node = (type, rec) => {
    const job = state.jobs.find(j => j.status === 'Confirmed' && j.stockId === rec.id);
    const plan = state.jobs.find(j => ['Planned', 'In Cutting'].includes(j.status) && j.stockId === rec.id);
    return { type, rec, plan, job, children: job ? job.result.remnantIds.map(byRemnant).filter(Boolean).map(r => node('remnant', r)) : [] };
  };
  return node('plate', p);
}

/** Everything the 3D scene and drawings need for a job or a preview. */
export function jobScene(j) {
  const cut = computeCut(j.stockGeometry, j.components, j.placements, j.params);
  const order = sequence(j.placements, j.components);
  const parts = j.placements.map((p, i) => { const c = j.components.find(q => q.id === p.compId), region = placementRegion(p, j.components), z = componentSize(c, p.rot); return { index: i, label: p.label, comp: c, region, x: p.x, y: p.y, w: z.w, h: z.h, rot: p.rot, path: torchPath(region, j.params.kerf, j.params.torch) }; });
  return { stock: j.stockGeometry, thickness: j.thickness, density: j.density, parts, order, cut, params: j.params, remnantIds: j.result?.remnantIds || [], theoretical: j.status !== 'Confirmed' };
}
export { describe };

/* ───────── Documents ───────── */
export const DOC_TYPES = ['Material Test Certificate', 'Job drawing', 'Cutting layout', 'Inspection document', 'Other'];
const MAX = 40 * 1048576, OK = /\.(pdf|dwg|dxf|png|jpe?g|webp|xlsx?|docx?|csv|txt|nc|tif?f)$/i;
export function prepDocs(list, ref) {
  const metas = [], files = [];
  for (const { file, category } of list) {
    if (!OK.test(file.name)) throw new AppError(`${file.name}: this file type is not accepted.`);
    if (file.size > MAX) throw new AppError(`${file.name} is larger than 40 MB.`);
    const id = 'DOC-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    metas.push({ id, name: file.name, size: file.size, mime: file.type, category, plateId: ref.plateId || '', jobNo: ref.jobNo || '', jobId: ref.jobId || '', addedAt: new Date().toISOString() });
    files.push({ id, blob: new Blob([file], { type: file.type || 'application/octet-stream' }) });
  }
  return { metas, files };
}
export async function addDocs(list, ref) {
  const { metas, files } = prepDocs(list, ref); if (!metas.length) return;
  await commit({ put: { docs: metas, files }, log: { type: 'Document attached', ref: ref.jobId || ref.plateId, plateId: ref.plateId, jobNo: ref.jobNo, text: metas.map(m => `${m.category}: ${m.name}`).join('; ') } });
}
export async function removeDoc(id) { const d = state.docs.find(x => x.id === id); await commit({ del: { docs: [id], files: [id] }, log: { type: 'Document removed', ref: d.jobId || d.plateId, plateId: d.plateId, jobNo: d.jobNo, text: d.name } }); }
