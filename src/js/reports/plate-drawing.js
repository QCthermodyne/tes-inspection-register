/**
 * plate-drawing.js — original plate drawing generated from the registered size.
 * One list of primitives (A4 landscape, paper mm) feeds both the screen (SVG) and the PDF,
 * so they can never differ. It is always built from the current record. DXF is full size, 1 unit = 1 mm.
 */
import { state } from '../core/store.js';
import { logo } from '../core/logo.js';
import { mm, kg, m2, fdate, esc } from '../core/util.js';
import * as R from '../geometry/region.js';
import { weight } from '../geometry/cutting.js';
import { plateGeometry } from '../services/inventory.js';

const SCALES = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 150, 200];
const cut = (s, n) => { s = String(s || '-'); return s.length > n ? s.slice(0, n - 3) + '...' : s; };

export function plateSheet(p) {
  const g = plateGeometry(p), o = g[0].outer, b = R.bbox(g), a = R.area(g), rect = !(p.outline && p.outline.length), c = state.settings.company, out = [];
  const line = (x1, y1, x2, y2, w = .18, col = 'ink') => out.push({ k: 'l', x1, y1, x2, y2, w, col }), text = (x, y, s, z = 3, q = {}) => out.push({ k: 't', x, y, s: String(s), z, ...q });
  const N = SCALES.find(s => b.w / s <= 215 && b.h / s <= 82) || 300, W = b.w / N, H = b.h / N, x0 = 148.5 - W / 2 + 4, y0 = 67 - H / 2, X = v => x0 + (v - b.x0) / N, Y = v => y0 + H - (v - b.y0) / N;
  const arrow = (x, y, dx, dy) => out.push({ k: 'f', pts: [[x, y], [x - dx * 2.6 - dy * .5, y - dy * 2.6 + dx * .5], [x - dx * 2.6 + dy * .5, y - dy * 2.6 - dx * .5]] });
  const hdim = (xa, xb, y, from, s) => { line(xa, from, xa, y + Math.sign(y - from) * 1.5); line(xb, from, xb, y + Math.sign(y - from) * 1.5); line(xa, y, xb, y); arrow(xa, y, -1, 0); arrow(xb, y, 1, 0); text((xa + xb) / 2, y - 1.3, s, 3.4, { al: 'c', b: 1 }); };
  out.push({ k: 'p', pts: [[7, 7], [290, 7], [290, 203], [7, 203]], w: .5 });
  text(12, 14, 'PLAN VIEW', 3, { b: 1 }); text(12, 18.5, `Scale 1:${N}`, 2.7);
  // plan view
  out.push({ k: 'p', pts: o.map(([x, y]) => [X(x), Y(y)]), w: .5, fill: 1 });
  hdim(x0, x0 + W, y0 + H + 10, y0 + H + 1.2, mm(p.length));
  const xd = x0 - 10; line(x0 - 1.2, y0, xd - 1.5, y0); line(x0 - 1.2, y0 + H, xd - 1.5, y0 + H); line(xd, y0, xd, y0 + H); arrow(xd, y0, 0, -1); arrow(xd, y0 + H, 0, 1); text(xd - 1.3, y0 + H / 2, mm(p.width), 3.4, { al: 'c', b: 1, rot: 90 });
  if (!rect) o.forEach((q, i) => { // irregular plate: every edge length, just inside the edge
    const r = o[(i + 1) % o.length], L = Math.hypot(r[0] - q[0], r[1] - q[1]), s = R.r3(L), len = L / N; if (len < 9) return;
    const ccw = o.reduce((t, u, j) => { const v = o[(j + 1) % o.length]; return t + u[0] * v[1] - v[0] * u[1]; }, 0) > 0 ? 1 : -1, nx = -(r[1] - q[1]) / L * ccw, ny = (r[0] - q[0]) / L * ccw;
    let rot = Math.atan2(r[1] - q[1], r[0] - q[0]) * 180 / Math.PI; if (rot > 90.01) rot -= 180; if (rot < -89.99) rot += 180;
    text(X((q[0] + r[0]) / 2 + nx * 3 * N), Y((q[1] + r[1]) / 2 + ny * 3 * N), mm(Math.round(s * 10) / 10), 2.7, { al: 'c', rot, mid: 1 });
  });
  if (H > 14) { text(x0 + W / 2, y0 + H / 2 - 1, `HEAT ${cut(p.heatNo, 28)}`, 3.4, { al: 'c', b: 1 }); text(x0 + W / 2, y0 + H / 2 + 4, `PLATE ${cut(p.plateNo, 28)}`, 3.2, { al: 'c' }); }
  // edge view: length to scale, thickness widened when it would be too thin to see
  const t = p.thickness / N, T = Math.max(t, 1.6), ye = 135; text(12, 128, 'EDGE VIEW', 3, { b: 1 }); if (T > t) text(12, 132.5, 'Thickness not to scale', 2.7);
  out.push({ k: 'p', pts: [[x0, ye], [x0 + W, ye], [x0 + W, ye + T], [x0, ye + T]], w: .4, fill: 1 });
  const xt = x0 + W + 5; line(x0 + W + 1, ye, xt + 1.5, ye); line(x0 + W + 1, ye + T, xt + 1.5, ye + T); line(xt, ye - 6, xt, ye); arrow(xt, ye, 0, 1); line(xt, ye + T, xt, ye + T + 6); arrow(xt, ye + T, 0, -1); text(xt + 2.5, ye + T / 2, `t ${mm(p.thickness)}`, 3.4, { b: 1, mid: 1 });
  // title block
  const cols = [7, 101, 196, 290], rows = [150, 163, 173, 183, 193, 203]; rows.slice(0, -1).forEach(y => line(7, y, 290, y, y === 150 ? .5 : .18)); cols.slice(1, 3).forEach(x => line(x, 163, x, 203));
  out.push({ k: 'i', x: 10, y: 151, w: 24, h: 11 }); text(37, 156, cut(c.name, 60), 4.4, { b: 1, col: 'navy' }); text(37, 160.5, cut([c.department, c.address].filter(Boolean).join(', '), 100), 2.6); text(286, 156, 'ORIGINAL PLATE DRAWING', 4.4, { b: 1, al: 'r' }); text(286, 160.5, 'All dimensions in mm', 2.6, { al: 'r' });
  [['Plate ID', p.id || 'Given on registration'], ['Material grade', p.grade], ['Area', m2(a) + ' m²'], ['Heat number', p.heatNo], ['Thickness', mm(p.thickness) + ' mm'], [`Weight at ${mm(p.density)} kg/m³`, kg(weight(a, p.thickness, p.density)) + ' kg (theoretical)'], ['Plate number', p.plateNo], ['Size (L × W × T)', `${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}`], ['Received', fdate(p.receivedDate)], ['Supplier', p.supplier], ['Purchase order', p.poNo], ['Shape', rect ? 'Rectangular' : 'Irregular, edge lengths shown']].forEach(([h, v], i) => { const x = cols[i % 3] + 4, y = rows[1 + Math.floor(i / 3)]; text(x, y + 3.6, h, 2.4, { col: 'grey' }); text(x, y + 8, cut(v, 44), 3.3, { b: 1 }); });
  return out;
}
const COL = { ink: [23, 34, 47], navy: [18, 48, 90], grey: [90, 102, 117] };

export function plateSvg(p) {
  const rgb = c => `rgb(${COL[c || 'ink']})`;
  return `<svg class="sheet" viewBox="0 0 297 210" role="img" aria-label="Drawing of plate ${esc(mm(p.length))} by ${esc(mm(p.width))} by ${esc(mm(p.thickness))} mm"><rect width="297" height="210" fill="#fff"/>${plateSheet(p).map(e => e.k === 'i' ? `<image x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" preserveAspectRatio="xMidYMid meet" href="${esc(logo())}"/>` : e.k === 'l' ? `<path d="M${e.x1} ${e.y1}L${e.x2} ${e.y2}" stroke="${rgb(e.col)}" stroke-width="${e.w}"/>` : e.k === 'f' ? `<path d="M${e.pts.map(q => q.join(' ')).join('L')}Z" fill="${rgb()}"/>` : e.k === 'p' ? `<path d="M${e.pts.map(q => q.join(' ')).join('L')}Z" fill="${e.fill ? '#eef1f4' : 'none'}" stroke="${rgb()}" stroke-width="${e.w}"/>` : `<text x="${e.x}" y="${e.y}" font-size="${e.z}" fill="${rgb(e.col)}" font-weight="${e.b ? 600 : 400}" text-anchor="${e.al === 'c' ? 'middle' : e.al === 'r' ? 'end' : 'start'}"${e.mid ? ' dominant-baseline="central"' : ''}${e.rot ? ` transform="rotate(${-e.rot} ${e.x} ${e.y})"` : ''}>${esc(e.s)}</text>`).join('')}</svg>`;
}

export async function platePdf(p) {
  const { jsPDF } = await import('../../vendor/jspdf.js'), d = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  for (const e of plateSheet(p)) {
    if (e.k === 'i') { const q = d.getImageProperties(logo()), s = Math.min(e.w / q.width, e.h / q.height); d.addImage(logo(), 'PNG', e.x + (e.w - q.width * s) / 2, e.y + (e.h - q.height * s) / 2, q.width * s, q.height * s); }
    else if (e.k === 'l') d.setDrawColor(...COL[e.col]).setLineWidth(e.w).line(e.x1, e.y1, e.x2, e.y2);
    else if (e.k === 't') {
      d.setFont('helvetica', e.b ? 'bold' : 'normal').setFontSize(e.z * 2.83 * .96).setTextColor(...COL[e.col || 'ink']);
      const s = e.s.replace(/[–—]/g, '-'), w = d.getTextWidth(s) * (e.al === 'c' ? .5 : e.al === 'r' ? 1 : 0), r = (e.rot || 0) * Math.PI / 180, dn = e.mid ? e.z * .33 : 0;
      d.text(s, e.x - w * Math.cos(r) + dn * Math.sin(r), e.y + w * Math.sin(r) + dn * Math.cos(r), { angle: e.rot || 0 });
    } else { d.setDrawColor(...COL.ink).setLineWidth(e.w || .1).setFillColor(...(e.k === 'f' ? COL.ink : [238, 241, 244])); e.pts.forEach(([x, y], i) => i ? d.lineTo(x, y) : d.moveTo(x, y)); d.close(); e.k === 'f' ? d.fill() : e.fill ? d.fillStroke() : d.stroke(); }
  }
  return d.output('blob');
}

/** Full-size DXF (R12). Outline on layer PLATE, so it can go straight into CAD or nesting software. */
export function plateDxf(p) {
  const g = plateGeometry(p), o = g[0].outer, b = R.bbox(g), h = R.r3(Math.max(b.w, b.h) / 70), L = [], put = (...a) => a.forEach(v => L.push(v)), asc = s => String(s).replace(/×/g, 'x').replace(/[^\x20-\x7e]/g, '-');
  const n = v => String(R.r3(v)), raw = v => String(R.r3(v));
  const line = (y, x1, y1, x2, y2) => put(0, 'LINE', 8, y, 10, n(x1), 20, n(y1), 30, 0, 11, n(x2), 21, n(y2), 31, 0), text = (x, y, s, rot = 0) => put(0, 'TEXT', 8, 'TEXT', 10, n(x), 20, n(y), 30, 0, 40, h, 1, asc(s), 50, rot);
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 3);
  for (const [name, col] of [['PLATE', 7], ['DIM', 1], ['TEXT', 3]]) put(0, 'LAYER', 2, name, 70, 0, 62, col, 6, 'CONTINUOUS'); put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  put(0, 'POLYLINE', 8, 'PLATE', 66, 1, 10, 0, 20, 0, 30, 0, 70, 1); for (const [x, y] of o) put(0, 'VERTEX', 8, 'PLATE', 10, n(x), 20, n(y), 30, 0); put(0, 'SEQEND', 8, 'PLATE');
  const y = b.y0 - h * 4, x = b.x0 - h * 4; line('DIM', b.x0, y, b.x1, y); line('DIM', b.x0, b.y0 - h, b.x0, y - h); line('DIM', b.x1, b.y0 - h, b.x1, y - h); line('DIM', x, b.y0, x, b.y1); line('DIM', b.x0 - h, b.y0, x - h, b.y0); line('DIM', b.x0 - h, b.y1, x - h, b.y1);
  text((b.x0 + b.x1) / 2 - h, y + h * .4, raw(p.length)); text(x - h * .4, (b.y0 + b.y1) / 2 - h, raw(p.width), 90);
  [`PLATE ID ${p.id || '-'}   HEAT ${p.heatNo}   PLATE NO ${p.plateNo}`, `${p.grade}   ${raw(p.length)} x ${raw(p.width)} x ${raw(p.thickness)} THK   ALL DIMENSIONS IN MM`].forEach((s, i) => text(b.x0, y - h * (3 + i * 1.8), s));
  put(0, 'ENDSEC', 0, 'EOF'); return new Blob([L.join('\r\n') + '\r\n'], { type: 'application/dxf' });
}
