/**
 * cutting.js — turns a set of placed components into real cut results.
 * remaining = stock − (component ⊕ kerf), computed as polygons, never by area subtraction.
 */
import * as R from './region.js';

export const TOL = 0.02; // mm — verification tolerance
const CIRCLE_N = 180;

/** Local outline of a component before placement: lower-left of its bounding box at 0,0. */
export function componentOutline(c, rotated) {
  let pts;
  if (c.shape === 'circle') {
    const r = c.length / 2;
    pts = Array.from({ length: CIRCLE_N }, (_, i) => { const a = i * 2 * Math.PI / CIRCLE_N; return [r + r * Math.cos(a), r + r * Math.sin(a)]; });
  } else if (c.shape === 'polygon') {
    const b = R.bbox([{ outer: c.points }]);
    pts = c.points.map(([x, y]) => [x - b.x0, y - b.y0]);
  } else pts = [[0, 0], [c.length, 0], [c.length, c.width], [0, c.width]];
  if (rotated) { const h = Math.max(...pts.map(p => p[1])); pts = pts.map(([x, y]) => [h - y, x]); }
  return pts.map(([x, y]) => [R.r3(x), R.r3(y)]);
}
export const componentSize = (c, rotated) => {
  const L = c.length, W = c.shape === 'circle' ? c.length : c.width;
  return rotated ? { w: W, h: L } : { w: L, h: W };
};
export const placementRegion = (p, comps) => {
  const c = comps.find(q => q.id === p.compId);
  return R.translate([{ outer: componentOutline(c, p.rot), holes: [] }], p.x, p.y);
};

/** Orientation rule → allowed rotations. Rolling direction is the original plate length (X). */
export const allowedRotations = c => {
  if (c.shape === 'circle') return [false];
  if (c.orient === 'along') return [false];
  if (c.orient === 'across') return [true];
  return R.r3(c.length) === R.r3(c.width) && c.shape !== 'polygon' ? [false] : [false, true];
};

/** Full validation of a layout. Returns { ok, errors:[{index,msg}] }. */
export function validateLayout(stock, comps, placements, params) {
  const errors = [];
  const inner = params.clearance > 0 ? R.offset(stock, -params.clearance) : stock;
  const gap = params.kerf + (params.partGap || 0);
  const regs = placements.map(p => placementRegion(p, comps));
  const boxes = regs.map(R.bbox);
  placements.forEach((p, i) => {
    const c = comps.find(q => q.id === p.compId);
    if (!allowedRotations(c).includes(!!p.rot)) errors.push({ index: i, msg: `${p.label}: rotation is not permitted for this component` });
    const lim = TOL * R.perimeter(regs[i][0].outer);
    if (R.area(R.difference(regs[i], stock)) > lim) errors.push({ index: i, msg: `${p.label}: outside the available material` });
    else if (R.area(R.difference(regs[i], inner)) > lim) errors.push({ index: i, msg: `${p.label}: closer than ${params.clearance} mm to the material edge` });
  });
  for (let i = 0; i < regs.length; i++) for (let j = i + 1; j < regs.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.x1 + gap <= b.x0 + TOL / 2 || b.x1 + gap <= a.x0 + TOL / 2 || a.y1 + gap <= b.y0 + TOL / 2 || b.y1 + gap <= a.y0 + TOL / 2) continue;
    const over = R.area(R.intersection(regs[i], regs[j]));
    const lim = TOL * R.perimeter(regs[i][0].outer);
    if (over > lim) errors.push({ index: j, other: i, msg: `${placements[i].label} and ${placements[j].label} overlap` });
    else if (gap > 0 && R.area(R.intersection(R.offset(regs[i], gap), regs[j])) > lim) errors.push({ index: j, other: i, msg: `${placements[i].label} and ${placements[j].label} are closer than the ${R.r3(gap)} mm cutting gap` });
  }
  return { ok: !errors.length, errors };
}

/**
 * Compute the material left by a layout.
 * Each connected leftover stays ONE region. Slivers narrower than minWidth become scrap only
 * when removing them does not break a connected leftover apart.
 */
export function computeCut(stock, comps, placements, params) {
  const parts = placements.map(p => placementRegion(p, comps));
  const allParts = parts.flat();
  const swath = params.kerf > 0 ? R.union(parts.flatMap(p => R.offset(p, params.kerf))) : R.union(allParts);
  const raw = R.difference(stock, swath);
  const stockArea = R.area(stock), usedArea = parts.reduce((s, p) => s + R.area(p), 0);
  const kerfArea = Math.max(0, stockArea - usedArea - R.area(raw));

  const remnants = [], scrap = [];
  const minW = params.minWidth || 0, minL = Math.max(params.minLength || 0, minW);
  for (const poly of raw) {
    const piece = [poly];
    if (R.area(piece) < 1) { scrap.push(poly); continue; }
    if (minW > 0 && !R.rectFits(piece, minL, minW)) { scrap.push(poly); continue; }
    let keep = piece;
    if (params.trimSlivers && minW > 0) {
      const open = R.intersection(R.offset(R.offset(piece, -(minW / 2 - 0.005)), minW / 2 - 0.005), piece);
      const usable = open.filter(p => R.area([p]) > 1);
      const slivers = R.difference(piece, usable).filter(p => R.area([p]) > 1);
      const joins = q => { if (usable.length < 2) return false; const g = R.offset([q], 0.05); return usable.filter(u => R.area(R.intersection(g, [u])) > 0).length > 1; };
      const drop = slivers.filter(q => !joins(q));
      // Where several thin strips hold the same areas together, give up the narrowest ones
      // as long as the leftover is still one connected piece.
      const width = q => 2 * R.polyArea(q) / R.perimeter(q.outer);
      for (const q of slivers.filter(joins).sort((x, y) => width(x) - width(y)))
        if (R.difference(piece, [...drop, q]).filter(p => R.area([p]) > 1).length === 1) drop.push(q);
      if (drop.length) {
        const kept = R.difference(piece, drop).filter(p => R.area([p]) > 1);
        if (kept.length) keep = kept;
      }
      const removed = R.difference(piece, keep);
      scrap.push(...removed);
    }
    for (const k of keep) {
      if (minW > 0 && !R.rectFits([k], minL, minW)) { scrap.push(k); continue; }
      remnants.push(describe([k], params));
    }
  }
  remnants.sort((a, b) => b.area - a.area);
  const remArea = remnants.reduce((s, r) => s + r.area, 0);
  const scrapArea = Math.max(0, R.area(raw) - remArea);
  return { stockArea, usedArea, kerfArea, scrapArea, remnantArea: remArea, scrap: scrap.filter(p => R.area([p]) >= 1), raw, remnants,
    balance: stockArea - usedArea - kerfArea - scrapArea - remArea };
}

export function describe(region, params = {}) {
  const b = R.bbox(region), minW = params.minWidth || 0;
  const usable = minW > 0 ? R.intersection(R.offset(R.offset(region, -(minW / 2 - 0.005)), minW / 2 - 0.005), region) : region;
  return { geometry: region, bbox: b, area: R.area(region), usableArea: R.area(usable), rect: R.largestRect(region), shape: R.shapeName(region[0]) };
}

/** Torch-centre path for one part (offset by half the kerf), starting at its lower-left corner. */
export function torchPath(partRegion, kerf, direction = 'cw') {
  let ring = (kerf > 0 ? R.offset(partRegion, kerf / 2) : partRegion)[0].outer.map(p => [...p]);
  const ccw = ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) > 0;
  if (ccw === (direction === 'cw')) ring.reverse();
  let k = 0; ring.forEach((p, i) => { if (p[0] + p[1] < ring[k][0] + ring[k][1] - 1e-6) k = i; });
  ring = ring.slice(k).concat(ring.slice(0, k));
  return ring.concat([[...ring[0]]]);
}

/** Cutting order: far end of the nest last, nearest next part first. */
export function sequence(placements, comps) {
  const left = placements.map((p, i) => { const s = componentSize(comps.find(c => c.id === p.compId), p.rot); return { i, cx: p.x + s.w / 2, cy: p.y + s.h / 2 }; });
  const out = []; let at = { cx: 0, cy: 0 };
  while (left.length) { let k = 0, d = Infinity; left.forEach((q, i) => { const e = Math.hypot(q.cx - at.cx, q.cy - at.cy); if (e < d) { d = e; k = i; } }); at = left.splice(k, 1)[0]; out.push(at.i); }
  return out;
}

export const weight = (areaMm2, thk, density) => areaMm2 * thk * density / 1e9; // kg (mm² × mm × kg/m³)
