/**
 * region.js — exact 2D polygon engine.
 *
 * A REGION is an array of { outer:[[x,y],…], holes:[[[x,y],…],…] } in millimetres.
 * Every boolean / offset operation runs on integers (1 unit = 0.001 mm) in Clipper,
 * so results never accumulate floating-point drift between successive cuts.
 *
 * Coordinates are ALWAYS those of the original plate (origin = bottom-left corner,
 * X = original length). Leftovers keep those coordinates for life, which is what
 * makes geometric traceability possible.
 */
import C from '../../vendor/clipper.js';

export const SCALE = 1000;                 // 1 µm resolution
const MITER = 12;
const toI = p => p.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const toF = p => p.map(({ X, Y }) => [X / SCALE, Y / SCALE]);

function regionToPaths(region) {
  const out = [];
  for (const poly of region) {
    const o = toI(poly.outer);
    if (!C.Clipper.Orientation(o)) o.reverse();
    out.push(o);
    for (const h of poly.holes || []) {
      const hi = toI(h);
      if (C.Clipper.Orientation(hi)) hi.reverse();
      out.push(hi);
    }
  }
  return out;
}

function treeToRegion(tree) {
  const region = [];
  const visit = node => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) {
        const poly = { outer: simplify(toF(child.Contour())), holes: [] };
        for (const h of child.Childs()) {
          const hh = simplify(toF(h.Contour()));
          if (hh.length > 2) poly.holes.push(hh);
          visit(h);
        }
        if (poly.outer.length > 2) region.push(poly);
      } else visit(child);
    }
  };
  visit(tree);
  return region;
}

/** Remove consecutive duplicate and exactly collinear points. */
function simplify(pts) {
  let a = pts, changed = true;
  while (changed && a.length > 3) {
    changed = false;
    const b = [];
    for (let i = 0; i < a.length; i++) {
      const p = b.length ? b[b.length - 1] : a[a.length - 1], q = a[i], r = a[(i + 1) % a.length];
      const cross = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      const len = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
      if (Math.abs(cross) / len < 0.0006) { changed = true; continue; }
      b.push(q);
    }
    if (b.length < 3) return b;
    a = b;
  }
  return a;
}

function bool(type, a, b) {
  if (type === C.ClipType.ctDifference && !b.length) return clone(a);
  const c = new C.Clipper();
  c.StrictlySimple = true;
  const pa = regionToPaths(a), pb = regionToPaths(b);
  if (pa.length) c.AddPaths(pa, C.PolyType.ptSubject, true);
  if (pb.length) c.AddPaths(pb, C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(type, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return treeToRegion(tree);
}

export const clone = r => r.map(p => ({ outer: p.outer.map(q => [...q]), holes: (p.holes || []).map(h => h.map(q => [...q])) }));
export const union = (a, b = []) => bool(C.ClipType.ctUnion, a, b);
export const difference = (a, b) => bool(C.ClipType.ctDifference, a, b);
export const intersection = (a, b) => bool(C.ClipType.ctIntersection, a, b);

/** Offset a region (+ grows, − shrinks). Square corners stay square (mitred). */
export function offset(region, d) {
  if (!region.length) return [];
  if (!d) return clone(region);
  const co = new C.ClipperOffset(MITER, 0.01 * SCALE);
  co.AddPaths(regionToPaths(region), C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const tree = new C.PolyTree();
  co.Execute(tree, d * SCALE);
  return treeToRegion(tree);
}

const ringArea = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
export const polyArea = p => Math.abs(ringArea(p.outer)) - (p.holes || []).reduce((s, h) => s + Math.abs(ringArea(h)), 0);
/** Area in mm². */
export const area = region => region.reduce((s, p) => s + polyArea(p), 0);
export const perimeter = pts => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);

export function bbox(region) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of region) for (const [x, y] of p.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x0 === Infinity) return { x0: 0, y0: 0, x1: 0, y1: 0, w: 0, h: 0 };
  return { x0, y0, x1, y1, w: r3(x1 - x0), h: r3(y1 - y0) };
}
export const r3 = v => Math.round(v * 1000) / 1000;

export const rectRegion = (x, y, w, h) => [{ outer: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], holes: [] }];
export const translate = (region, dx, dy) => region.map(p => ({ outer: p.outer.map(([x, y]) => [r3(x + dx), r3(y + dy)]), holes: (p.holes || []).map(h => h.map(([x, y]) => [r3(x + dx), r3(y + dy)])) }));

/** All positions of the lower-left corner for which a w×h rectangle lies inside `region`. */
export function rectFeasible(region, w, h) {
  if (!region.length) return [];
  // Forbidden positions = boundary ⊕ (−rect): union of convex hulls swept along each edge.
  const sweep = [];
  for (const poly of region) for (const ring of [poly.outer, ...(poly.holes || [])]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const pts = [];
      for (const q of [a, b]) pts.push([q[0], q[1]], [q[0] - w, q[1]], [q[0] - w, q[1] - h], [q[0], q[1] - h]);
      sweep.push({ outer: hull(pts), holes: [] });
    }
  }
  return difference(region, union(sweep));
}

function hull(pts) {
  pts = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** Does a w×h rectangle fit (either orientation unless fixed)? 0.01 mm fit tolerance. */
export const rectFits = (region, w, h) =>
  rectFeasible(region, Math.max(w - 0.01, 0.01), Math.max(h - 0.01, 0.01)).length > 0 ||
  rectFeasible(region, Math.max(h - 0.01, 0.01), Math.max(w - 0.01, 0.01)).length > 0;

/** Largest axis-aligned rectangle inside the region, from its vertex grid (verified by containment). */
export function largestRect(region) {
  let best = null;
  for (const poly of region) {
    const xs = new Set(), ys = new Set();
    for (const ring of [poly.outer, ...(poly.holes || [])]) for (const [x, y] of ring) { xs.add(x); ys.add(y); }
    let X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
    const thin = (A, n) => { if (A.length <= n) return A; const o = []; for (let i = 0; i < n; i++) o.push(A[Math.round(i * (A.length - 1) / (n - 1))]); return o; };
    X = thin(X, 90); Y = thin(Y, 90);
    const nx = X.length - 1, ny = Y.length - 1;
    if (nx < 1 || ny < 1) continue;
    // A grid cell is usable only if it is entirely inside the material.
    const ortho = isOrthogonal(poly) && xs.size <= 90 && ys.size <= 90;
    const heights = new Array(nx).fill(0);
    const one = [poly];
    for (let j = 0; j < ny; j++) {
      const spans = rowSpans(poly, Y[j], Y[j + 1], ortho);
      for (let i = 0; i < nx; i++) {
        const ok = spans.some(([a, b]) => X[i] >= a - 1e-6 && X[i + 1] <= b + 1e-6);
        heights[i] = ok ? heights[i] + 1 : 0;
      }
      const st = [];
      for (let i = 0; i <= nx; i++) {
        const h = i < nx ? heights[i] : 0; let start = i;
        while (st.length && st[st.length - 1][1] >= h) {
          const [s, hh] = st.pop(); start = s;
          if (hh) {
            const y0 = Y[j + 1 - hh], y1 = Y[j + 1], x0 = X[s], x1 = X[i], a = (x1 - x0) * (y1 - y0);
            if (!best || a > best.area) {
              if (ortho || area(difference(rectRegion(x0, y0, x1 - x0, y1 - y0), one)) < 1) best = { x: x0, y: y0, w: r3(x1 - x0), h: r3(y1 - y0), area: a };
            }
          }
        }
        st.push([start, h]);
      }
    }
  }
  return best;
}
const isOrthogonal = poly => [poly.outer, ...(poly.holes || [])].every(r => r.every((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6; }));
/** x-intervals fully inside the polygon over the whole band y0..y1. */
function rowSpans(poly, y0, y1) {
  const bb = bbox([poly]);
  // Remove from the band the x-extent of everything that is NOT material.
  const gaps = difference(rectRegion(bb.x0, y0, bb.w, y1 - y0), [poly]).filter(p => polyArea(p) > 0.01).map(p => { const b = bbox([p]); return [b.x0, b.x1]; }).sort((a, b) => a[0] - b[0]);
  const spans = []; let cur = bb.x0;
  for (const [a, b] of gaps) { if (a > cur + 1e-6) spans.push([cur, a]); cur = Math.max(cur, b); }
  if (cur < bb.x1 - 1e-6) spans.push([cur, bb.x1]);
  return spans;
}

/** Human name for a leftover's shape, from its real vertices. */
export function shapeName(poly) {
  const n = poly.outer.length, holes = (poly.holes || []).length;
  const ortho = isOrthogonal({ outer: poly.outer });
  let s;
  if (ortho && n === 4) s = 'Rectangular';
  else if (ortho && n === 6) s = 'L-shaped';
  else if (ortho && n === 8) {
    const a = poly.outer.map((p, i, r) => { const o = r[(i + n - 1) % n], q = r[(i + 1) % n]; return Math.sign((p[0] - o[0]) * (q[1] - p[1]) - (p[1] - o[1]) * (q[0] - p[0])); });
    const maj = Math.sign(a.reduce((x, y) => x + y, 0)); const ref = a.map((v, i) => v !== maj ? i : -1).filter(i => i >= 0);
    const gap = Math.min((ref[1] - ref[0] + n) % n, (ref[0] - ref[1] + n) % n);
    s = gap === 1 ? 'U-shaped' : gap === 3 ? 'T-shaped' : 'Stepped';
    if (gap === 2) s = 'Stepped'; if (gap === 4) s = 'Z-shaped';
  } else s = ortho ? `Stepped (${n} corners)` : (n > 40 ? "Irregular, curved edges" : `Irregular (${n} corners)`);
  return holes ? `${s} with ${holes} opening${holes > 1 ? 's' : ''}` : s;
}

/** Check that a typed outline is a simple, non-self-intersecting polygon. */
export function validateOutline(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 'At least 3 corner points are needed.';
  if (pts.some(p => p.length !== 2 || p.some(v => !Number.isFinite(v)))) return 'Every point needs a numeric X and Y.';
  const n = pts.length, d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], e = pts[(j + 1) % n];
    if (d(a, b, c) * d(a, b, e) <= 0 && d(c, e, a) * d(c, e, b) <= 0) return 'The outline crosses itself.';
  }
  if (Math.abs(ringArea(pts)) < 1) return 'The outline has no area.';
  return null;
}
/** Parse "0,0; 500,0; 0,300" into points. */
export const parseOutline = txt => String(txt).trim().split(/[;\n]+/).filter(s => s.trim()).map(s => s.trim().split(/[,\s]+/).map(Number));
