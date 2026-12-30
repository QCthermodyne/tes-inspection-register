import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/geometry/region.js';
import { computeCut, validateLayout, weight, componentOutline, torchPath, sequence } from '../js/geometry/cutting.js';
import { nest } from '../js/geometry/nesting.js';

const P = { kerf: 3, clearance: 10, partGap: 0, minWidth: 100, minLength: 200, trimSlivers: true, fill: 'auto' };
const near = (a, b, t = 0.5) => assert.ok(Math.abs(a - b) <= t, `${a} ≉ ${b}`);
const plate = R.rectRegion(0, 0, 6000, 2000);
const comp = (id, length, width, qty = 1, x = {}) => ({ id, name: id, length, width, qty, shape: 'rect', orient: 'any', ...x });

test('plate area and weight', () => { near(R.area(plate), 12e6, 0); near(weight(12e6, 16, 7850), 1507.2, 1e-6); });

test('hand-calculated L: one corner part, zero clearance', () => {
  const c = [comp('A', 2500, 1200)], pl = [{ compId: 'A', x: 0, y: 0, rot: false, label: 'A' }];
  const r = computeCut(plate, c, pl, { ...P, clearance: 0 });
  assert.equal(r.remnants.length, 1); assert.equal(r.remnants[0].shape, 'L-shaped');
  assert.equal(r.remnants[0].geometry[0].outer.length, 6);
  // swath is 2503 × 1203 → remaining is exactly 12 000 000 − 3 011 109
  near(r.remnantArea, 12e6 - 2503 * 1203, 0.01);
  near(r.kerfArea, 2503 * 1203 - 2500 * 1200, 0.01); near(r.scrapArea, 0, 0.01); near(r.balance, 0, 0.01);
  assert.deepEqual([r.remnants[0].bbox.w, r.remnants[0].bbox.h], [6000, 2000]);
});

test('edge clearance strips are scrap, L stays one connected piece', () => {
  const c = [comp('A', 2500, 1200)], pl = [{ compId: 'A', x: 10, y: 10, rot: false, label: 'A' }];
  const r = computeCut(plate, c, pl, P);
  assert.equal(r.remnants.length, 1); assert.equal(r.remnants[0].shape, 'L-shaped');
  near(r.remnants[0].area, 12e6 - 2513 * 1213, 60); assert.ok(r.scrapArea > 0); near(r.balance, 0, 0.01);
  const keep = computeCut(plate, c, pl, { ...P, trimSlivers: false });
  assert.equal(keep.remnants.length, 1); near(keep.scrapArea, 0, 0.01);
});

test('thin neck does not split a connected leftover', () => {
  const c = [comp('A', 1000, 1950)], pl = [{ compId: 'A', x: 2500, y: 0, rot: false, label: 'A' }];
  const r = computeCut(plate, c, pl, { ...P, clearance: 0 });
  assert.equal(r.remnants.length, 1); assert.equal(r.remnants[0].shape, 'U-shaped');
});

test('redundant thin strips are given up, the leftover stays one piece', () => {
  // part leaves a 7 mm strip on one side and a 60 mm strip on the other
  const c = [comp('A', 1000, 1927)], pl = [{ compId: 'A', x: 2500, y: 10, rot: false, label: 'A' }];
  const r = computeCut(plate, c, pl, P);
  assert.equal(r.remnants.length, 1); assert.equal(r.remnants[0].geometry[0].holes.length, 0); assert.equal(r.remnants[0].shape, 'U-shaped'); near(r.scrapArea, 7 * 1006, 60);
});

test('full-width part separates the plate into two physical pieces', () => {
  const c = [comp('A', 1000, 2000)], pl = [{ compId: 'A', x: 2500, y: 0, rot: false, label: 'A' }];
  const r = computeCut(plate, c, pl, { ...P, clearance: 0 });
  assert.equal(r.remnants.length, 2); near(r.remnants[0].area + r.remnants[1].area, 12e6 - 1006 * 2000, 0.01);
});

test('disc cut from the middle leaves a real opening', () => {
  const c = [{ id: 'D', name: 'D', length: 1000, width: 1000, qty: 1, shape: 'circle', orient: 'any' }];
  const r = computeCut(plate, c, [{ compId: 'D', x: 2500, y: 500, rot: false, label: 'D' }], P);
  assert.equal(r.remnants.length, 1); assert.equal(r.remnants[0].geometry[0].holes.length, 1);
  near(r.usedArea, Math.PI * 500 ** 2, 170); near(r.balance, 0, 0.01);
});

test('validation: outside, clearance, overlap, kerf gap', () => {
  const c = [comp('A', 1000, 500, 2)];
  const v = (a, b) => validateLayout(plate, c, [{ compId: 'A', label: 'A-1', rot: false, ...a }, { compId: 'A', label: 'A-2', rot: false, ...b }], P);
  assert.ok(v({ x: 10, y: 10 }, { x: 1013, y: 10 }).ok);
  assert.match(v({ x: 5500, y: 10 }, { x: 10, y: 10 }).errors[0].msg, /outside/);
  assert.match(v({ x: 5, y: 10 }, { x: 2000, y: 10 }).errors[0].msg, /closer than 10/);
  assert.match(v({ x: 10, y: 10 }, { x: 500, y: 100 }).errors[0].msg, /overlap/);
  assert.match(v({ x: 10, y: 10 }, { x: 1011, y: 10 }).errors[0].msg, /cutting gap/);
});

test('exact-fit part nests in full plate width', () => {
  const r = nest(plate, [comp('A', 2000, 2000, 2)], { ...P, clearance: 0 });
  assert.equal(r.placements.length, 2); assert.ok(r.validation.ok);
});

test('impossible part is refused', () => {
  const r = nest(plate, [comp('A', 6500, 500)], P);
  assert.equal(r.placements.length, 0); assert.deepEqual(r.unplaced, [{ compId: 'A', qty: 1 }]);
});

test('rotation restrictions are obeyed', () => {
  assert.equal(nest(plate, [comp('A', 2500, 500, 1, { orient: 'across' })], P).placements.length, 0);
  const along = nest(plate, [comp('A', 1500, 400, 4, { orient: 'along' })], P);
  assert.ok(along.placements.every(p => !p.rot));
  const ac = nest(plate, [comp('A', 1500, 400, 4, { orient: 'across' })], P);
  assert.equal(ac.placements.length, 4); assert.ok(ac.placements.every(p => p.rot));
});

test('second job nests inside an L-shaped leftover, chain mass balance holds', () => {
  const c1 = [comp('A', 2500, 1200)], j1 = computeCut(plate, c1, [{ compId: 'A', x: 10, y: 10, rot: false, label: 'A' }], P);
  const L = j1.remnants[0].geometry;
  const c2 = [comp('B', 1500, 700, 2), comp('C', 900, 600, 3)];
  const n = nest(L, c2, P); assert.equal(n.placements.length, 5); assert.ok(n.validation.ok);
  const j2 = computeCut(L, c2, n.placements, P); near(j2.balance, 0, 0.01);
  near(j1.usedArea + j1.kerfArea + j1.scrapArea + j2.usedArea + j2.kerfArea + j2.scrapArea + j2.remnantArea, 12e6, 1);
  // nothing in job 2 may touch material already cut in job 1
  for (const p of n.placements) assert.ok(p.x >= 2513 - 0.05 || p.y >= 1213 - 0.05);
});

test('nesting on sloping (irregular) stock stays inside', () => {
  const tri = [{ outer: [[0, 0], [4000, 0], [4000, 800], [1500, 2000], [0, 2000]], holes: [] }];
  const c = [comp('A', 700, 400, 12)], n = nest(tri, c, P);
  assert.ok(n.placements.length >= 10); assert.ok(n.validation.ok, JSON.stringify(n.validation.errors));
  const r = computeCut(tri, c, n.placements, P); near(r.balance, 0, 0.01);
});

test('150 random layouts: always legal, always balanced, never overlapping leftover', () => {
  let s = 7; const rnd = (a, b) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a); };
  for (let k = 0; k < 50; k++) {
    let stock = R.rectRegion(0, 0, Math.round(rnd(2000, 8000)), Math.round(rnd(1000, 2500)));
    const p = { ...P, kerf: Math.round(rnd(0, 60)) / 10, clearance: Math.round(rnd(0, 20)), partGap: Math.round(rnd(0, 10)) };
    for (let j = 0; j < 3 && stock.length; j++) {
      const c = [0, 1, 2].map(i => comp('c' + i, Math.round(rnd(150, 1500) * 10) / 10, Math.round(rnd(100, 900) * 10) / 10, 1 + Math.floor(rnd(0, 4))));
      const n = nest(stock, c, p, { budgetMs: 150 });
      assert.ok(n.validation.ok, JSON.stringify([k, j, n.validation.errors]));
      const r = computeCut(stock, c, n.placements, p);
      assert.ok(Math.abs(r.balance) < 0.01 && r.kerfArea >= 0 && r.scrapArea >= -0.01);
      const swath = n.placements.map(q => { const cc = c.find(z => z.id === q.compId); return { outer: componentOutline(cc, q.rot).map(([x, y]) => [x + q.x, y + q.y]), holes: [] }; });
      for (const m of r.remnants) { assert.ok(R.area(R.intersection(m.geometry, R.union(swath))) < 1); assert.equal(m.geometry.length, 1); assert.ok(R.area(R.difference(m.geometry, stock)) < 1); assert.ok(m.rect && R.area(R.difference(R.rectRegion(m.rect.x, m.rect.y, m.rect.w, m.rect.h), m.geometry)) < 1.01); }
      stock = r.remnants[0] ? r.remnants[0].geometry : [];
    }
  }
});

test('100 parts nest in reasonable time', () => {
  const n = nest(plate, [comp('A', 380, 240, 60), comp('B', 200, 150, 40)], P);
  assert.equal(n.placements.length, 100); assert.ok(n.validation.ok); assert.ok(n.ms < 9000, n.ms + ' ms');
});

test('torch path is closed and offset by half the kerf', () => {
  const t = torchPath(R.rectRegion(100, 100, 500, 300), 4); assert.deepEqual(t[0], [98, 98]); assert.deepEqual(t[0], t.at(-1));
  assert.equal(sequence([{ compId: 'A', x: 900, y: 0 }, { compId: 'A', x: 0, y: 0 }], [comp('A', 100, 100)])[0], 1);
});
test('outline check', () => { assert.ok(R.validateOutline([[0, 0], [10, 10], [10, 0], [0, 10]])); assert.equal(R.validateOutline([[0, 0], [10, 0], [0, 10]]), null); });
