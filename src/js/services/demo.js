/** demo.js — demonstration data, created through the SAME functions operators use. Nothing is faked. */
import { registerPlate, savePlan, startCutting, confirmCut, getStock, scrapStock } from './inventory.js';
import { state } from '../core/store.js';
import { nest } from '../geometry/nesting.js';
const day = n => { const d = new Date(Date.now() - n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
let k = 0;
const C = (mark, name, length, width, qty, x = {}) => ({ id: 'c' + ++k, mark, name, length, width, qty, shape: 'rect', orient: 'any', ...x });

export async function loadDemo() {
  const P = { ...state.settings.cutting, kerf: 3, clearance: 10, partGap: 0, minWidth: 100, minLength: 200, trimSlivers: true, fill: 'auto', torch: 'cw' };
  const reg = (heatNo, plateNo, grade, thickness, length, width, supplier, n, poNo, x = {}) => registerPlate({ heatNo, plateNo, grade, thickness, length, width, supplier, receivedDate: day(n), poNo, remarks: 'Demonstration record', ...x }, { allowWarning: true });
  const cut = async (type, id, jobNo, components, n, operator, mode = 'confirm', params = {}, manual) => {
    const s = getStock(type, id), p = { ...P, ...params };
    const placements = manual ? manual(components) : nest(s.geometry, components, p, { budgetMs: 1200 }).placements;
    const d = { stockType: type, stockId: id, jobNo, date: day(n), operator, components, placements, params: p, remarks: 'Demonstration record' };
    if (mode === 'confirm') return confirmCut(d);
    const j = await savePlan(d); if (mode === 'cutting') await startCutting(j.id); return { job: j };
  };
  const a = await reg('DEMO-H45821', 'P-01', 'SA 516 Gr. 70', 16, 6000, 2000, 'Demo Steel Supplier A', 40, 'PO-1101');
  const b = await reg('DEMO-H45821', 'P-02', 'SA 516 Gr. 70', 16, 6000, 2000, 'Demo Steel Supplier A', 40, 'PO-1101');
  const c = await reg('DEMO-H77310', 'P-11', 'SA 516 Gr. 70', 25, 8000, 2500, 'Demo Steel Supplier B', 31, 'PO-1118');
  const e = await reg('DEMO-H90144', 'P-03', 'SA 387 Gr. 11', 12, 5000, 1500, 'Demo Steel Supplier B', 26, 'PO-1125');
  const f = await reg('DEMO-H33087', 'S-07', 'SA 240 SS 304', 6, 3000, 1500, 'Demo Stainless Supplier', 18, 'PO-1140');
  await reg('DEMO-H77310', 'P-12', 'SA 516 Gr. 70', 25, 8000, 2500, 'Demo Steel Supplier B', 31, 'PO-1118');
  await reg('DEMO-H61209', 'P-21', 'SA 516 Gr. 60', 10, 4000, 2000, 'Demo Steel Supplier A', 12, 'PO-1152', { outline: [[0, 0], [4000, 0], [4000, 1200], [3100, 2000], [0, 2000]], remarks: 'Demonstration record: plate received with one corner already cut' });

  // Plate A: Job 1 leaves an L, Job 2 re-uses that same L.
  const shell = [C('SP1', 'Shell plate', 2500, 1200, 1, { orient: 'along' }), C('EP1', 'End stiffener', 1200, 900, 1, { orient: 'across' })];
  const j1 = await cut('plate', a.id, 'DEMO-JOB-101', shell, 34, 'Demo Operator 1', 'confirm', {}, q => [{ compId: q[0].id, x: 10, y: 10, rot: false, label: 'SP1' }, { compId: q[1].id, x: 2513, y: 10, rot: true, label: 'EP1' }]);
  await cut('remnant', j1.remnants[0].id, 'DEMO-JOB-104', [C('BP1', 'Base plate', 800, 600, 2), C('GP1', 'Gusset plate', 400, 300, 4)], 20, 'Demo Operator 2');
  // Discs: leftover with real curved edges.
  await cut('plate', c.id, 'DEMO-JOB-102', [C('TP', 'Tube plate disc', 1800, 1800, 2, { shape: 'circle' }), C('RP', 'Reinforcing pad', 500, 500, 3)], 28, 'Demo Operator 1', 'confirm', { partGap: 10 });
  const j4 = await cut('plate', e.id, 'DEMO-JOB-103', [C('CS', 'Casing panel', 1450, 1200, 3), C('SF', 'Stiffener flat', 1400, 120, 3)], 22, 'Demo Operator 3');
  if (j4.remnants.length) await scrapStock('remnant', j4.remnants.at(-1).id, 'Demonstration: edge damage found');
  await cut('plate', f.id, 'DEMO-JOB-105', [C('BF', 'Baffle', 900, 450, 4), C('GS', 'Triangular gusset', 400, 300, 4, { shape: 'polygon', points: [[0, 0], [400, 0], [0, 300]] })], 1, 'Demo Operator 2', 'cutting', { kerf: 1.5, clearance: 5 });
  await cut('plate', b.id, 'DEMO-JOB-106', [C('DP', 'Duct plate', 1900, 950, 4), C('CL', 'Cleat', 200, 150, 12)], 0, 'Demo Operator 1', 'plan');
}
