/** stats.js — all totals come from confirmed operations and live stock. Plans never count. */
import { state } from '../core/store.js';
import * as R from '../geometry/region.js';
import { weight } from '../geometry/cutting.js';
import { plateGeometry, isLive } from './inventory.js';

export const plateArea = p => R.area(plateGeometry(p));
export const plateWeight = p => weight(plateArea(p), p.thickness, p.density);
export const confirmed = () => state.jobs.filter(j => j.status === 'Confirmed');
export const jobScrapKg = j => j.result.weights.kerf + j.result.weights.scrap;

/** used ÷ (used + scrap + kerf). Reusable leftover is still stock, so it is not counted as waste. */
export const utilisation = (used, waste) => used + waste > 0 ? used / (used + waste) * 100 : 0;

export function totals({ plates = state.plates, jobs = confirmed(), remnants = state.remnants } = {}) {
  const t = { plates: plates.length, availablePlates: 0, underCutting: 0, jobs: jobs.length, receivedKg: 0, freshKg: 0, usedKg: 0, kerfKg: 0, trimKg: 0, scrappedKg: 0, leftKg: 0, leftArea: 0, leftCount: 0, reservedCount: 0, usedArea: 0 };
  for (const p of plates) {
    const w = plateWeight(p); t.receivedKg += w;
    if (p.status === 'Available') t.availablePlates++;
    if (['Available', 'Reserved', 'Under Cutting'].includes(p.status)) t.freshKg += w;
    if (p.status === 'Scrapped') t.scrappedKg += w;
  }
  for (const j of jobs) { const w = j.result.weights; t.usedKg += w.used; t.kerfKg += w.kerf; t.trimKg += w.scrap; t.usedArea += j.result.usedArea; }
  for (const r of remnants) {
    if (isLive(r)) { t.leftKg += r.weight; t.leftArea += r.area; t.leftCount++; if (r.status === 'Reserved') t.reservedCount++; }
    if (r.status === 'Scrapped') t.scrappedKg += r.weight;
  }
  t.underCutting = new Set(state.jobs.filter(j => j.status === 'In Cutting').map(j => j.plateId)).size;
  t.planned = state.jobs.filter(j => j.status === 'Planned').length;
  t.scrapKg = t.kerfKg + t.trimKg + t.scrappedKg;
  t.utilisation = utilisation(t.usedKg, t.scrapKg);
  return t;
}
function group(key) {
  const m = new Map();
  const g = k => { if (!m.has(k)) m.set(k, { key: k, plates: 0, receivedKg: 0, freshKg: 0, usedKg: 0, scrapKg: 0, leftKg: 0, leftCount: 0, grades: new Set(), thk: new Set() }); return m.get(k); };
  for (const p of state.plates) { const x = g(key(p)), w = plateWeight(p); x.plates++; x.receivedKg += w; x.grades.add(p.grade); x.thk.add(p.thickness); if (['Available', 'Reserved', 'Under Cutting'].includes(p.status)) x.freshKg += w; if (p.status === 'Scrapped') x.scrapKg += w; }
  for (const j of confirmed()) { const x = g(key(j)); x.usedKg += j.result.weights.used; x.scrapKg += jobScrapKg(j); }
  for (const r of state.remnants) { const x = g(key(r)); if (isLive(r)) { x.leftKg += r.weight; x.leftCount++; } if (r.status === 'Scrapped') x.scrapKg += r.weight; }
  return [...m.values()];
}
export const byHeat = () => group(r => r.heatNo).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
export const byThickness = () => group(r => r.thickness).sort((a, b) => a.key - b.key);
export function byJobNo(jobs = confirmed()) {
  const m = new Map();
  for (const j of jobs) { const x = m.get(j.jobNo) || { key: j.jobNo, ops: 0, parts: 0, usedKg: 0, scrapKg: 0, heats: new Set(), last: '' }; x.ops++; x.parts += j.placements.length; x.usedKg += j.result.weights.used; x.scrapKg += jobScrapKg(j); x.heats.add(j.heatNo); if (j.date > x.last) x.last = j.date; m.set(j.jobNo, x); }
  return [...m.values()].sort((a, b) => b.last.localeCompare(a.last) || b.usedKg - a.usedKg);
}
