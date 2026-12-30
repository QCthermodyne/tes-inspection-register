/**
 * nesting.js — rectangular nesting on arbitrary polygon stock (L-shapes, holes, sloping edges).
 *
 * For each component size the set of ALL legal positions is computed exactly as a polygon
 * (material eroded by the rectangle). A part is placed at an extreme vertex of that set, then
 * the zone it blocks is removed. Several orders and fill rules are tried; the best layout wins.
 * Circles and custom shapes are nested by bounding box, but cut by their true outline.
 */
import * as R from './region.js';
import { allowedRotations, componentSize, computeCut, validateLayout } from './cutting.js';

const EPS = 0.01; // lets exact fits (2000 in 2000) survive polygon subtraction

const RULES = {
  length: (x, y, w, h) => [x + w, y],            // fill across the width, consume least length
  width: (x, y, w, h) => [y + h, x],             // fill along the length, consume least width
  corner: (x, y, w, h) => [Math.max((x + w) / 3, y + h), x + y]
};
const ORDERS = [
  (a, b) => b.maxd - a.maxd || b.area - a.area,
  (a, b) => b.area - a.area || b.maxd - a.maxd,
  (a, b) => b.mind - a.mind || b.maxd - a.maxd
];

export function nest(stock, comps, params, { budgetMs = 6000, onProgress } = {}) {
  const t0 = Date.now();
  const inner = params.clearance > 0 ? R.offset(stock, -params.clearance) : R.clone(stock);
  const gap = params.kerf + (params.partGap || 0);
  const items = [];
  for (const c of comps) for (let n = 1; n <= c.qty; n++) {
    const s = componentSize(c, false);
    items.push({ c, n, area: s.w * s.h, maxd: Math.max(s.w, s.h), mind: Math.min(s.w, s.h) });
  }
  const base = new Map();
  const feasible = (w, h) => { const k = w + 'x' + h; if (!base.has(k)) base.set(k, R.rectFeasible(inner, Math.max(w - EPS, EPS), Math.max(h - EPS, EPS))); return base.get(k); };

  const dirs = params.fill && params.fill !== 'auto' ? [params.fill] : ['length', 'width', 'corner'];
  const plans = [];
  for (const dir of dirs) for (let o = 0; o < ORDERS.length; o++) for (const pref of ['best', 'keep', 'turn']) plans.push({ dir, o, pref });
  let best = null, tried = 0;
  for (const plan of plans) {
    if (best && Date.now() - t0 > budgetMs) break;
    const lay = run(plan); tried++;
    if (!best || better(lay, best)) best = lay;
    onProgress && onProgress(tried / plans.length);
  }
  const placements = best ? best.placements : [];
  return { placements, unplaced: best ? best.unplaced : [], tried, ms: Date.now() - t0, validation: validateLayout(stock, comps, placements, params) };

  function better(a, b) {
    if (Math.abs(a.area - b.area) > 1) return a.area > b.area;
    // Same parts placed: prefer the layout that leaves the most valuable leftover.
    return score(a) > score(b) + 1;
  }
  function score(l) {
    if (l.score == null) {
      const cut = computeCut(stock, comps, l.placements, { ...params, trimSlivers: true });
      const big = cut.remnants[0];
      l.score = (big && big.rect ? big.rect.area : 0) + 0.5 * cut.remnantArea - 0.25 * (cut.remnants.length ? cut.remnants.length - 1 : 0) * 1e5;
    }
    return l.score;
  }

  function run({ dir, o, pref }) {
    const rule = RULES[dir], live = new Map(), placed = [], unplaced = {};
    const list = [...items].sort((a, b) => ORDERS[o](a, b) || String(a.c.id).localeCompare(String(b.c.id)) || a.n - b.n);
    const failed = new Set(); let areaSum = 0;
    const avail = (w, h) => {
      const k = w + 'x' + h; let e = live.get(k);
      if (!e) { e = { F: feasible(w, h), upto: 0 }; live.set(k, e); }
      if (e.upto < placed.length) {
        const block = placed.slice(e.upto).map(q => ({ outer: [[q.x - gap - w + EPS, q.y - gap - h + EPS], [q.x + q.w + gap - EPS, q.y - gap - h + EPS], [q.x + q.w + gap - EPS, q.y + q.h + gap - EPS], [q.x - gap - w + EPS, q.y + q.h + gap - EPS]], holes: [] }));
        e.F = R.difference(e.F, block); e.upto = placed.length;
      }
      return e.F;
    };
    for (const it of list) {
      const key = it.c.id;
      if (failed.has(key)) { unplaced[key] = (unplaced[key] || 0) + 1; continue; }
      let rots = allowedRotations(it.c), pick = null;
      if (rots.length > 1 && pref !== 'best') rots = pref === 'keep' ? [false, true] : [true, false];
      for (const rot of rots) {
        const { w, h } = componentSize(it.c, rot);
        for (const poly of avail(w, h)) for (const ring of [poly.outer, ...poly.holes]) for (const [x, y] of ring) {
          const s = rule(x, y, w, h);
          if (!pick || s[0] < pick.s[0] - 0.05 || (Math.abs(s[0] - pick.s[0]) <= 0.05 && s[1] < pick.s[1] - 0.05)) pick = { x, y, w, h, rot, s };
        }
        if (pick && pref !== 'best') break;
      }
      if (!pick) { failed.add(key); unplaced[key] = (unplaced[key] || 0) + 1; continue; }
      const q = snap(pick);
      placed.push({ ...q, compId: it.c.id, n: it.n }); areaSum += it.area;
    }
    const count = {};
    const placements = placed.map(q => { count[q.compId] = (count[q.compId] || 0) + 1; const c = comps.find(z => z.id === q.compId); return { compId: q.compId, x: q.x, y: q.y, rot: q.rot, label: `${c.mark || c.name}${c.qty > 1 ? '-' + count[q.compId] : ''}` }; });
    return { placements, unplaced: Object.entries(unplaced).map(([compId, qty]) => ({ compId, qty })), area: areaSum };

    /** Prefer a clean 0.1 mm coordinate when it is just as legal. */
    function snap(q) {
      for (const g of [10, 100]) {
        const x = Math.round(q.x * g) / g, y = Math.round(q.y * g) / g;
        if (Math.abs(x - q.x) > EPS * 1.5 || Math.abs(y - q.y) > EPS * 1.5) continue;
        return { ...q, x, y };
      }
      return q;
    }
  }
}
