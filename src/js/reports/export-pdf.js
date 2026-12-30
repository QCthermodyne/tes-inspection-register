/** export-pdf.js — A4 landscape registers and the cutting layout sheet (vector drawing). */
import { state } from '../core/store.js';
import { logo } from '../core/logo.js';
import { fdate, fdt, mm, kg, m2, num, today } from '../core/util.js';
import * as R from '../geometry/region.js';
import { weight } from '../geometry/cutting.js';
const load = () => import('../../vendor/jspdf.js');
const NAVY = [18, 48, 90];
const T = s => String(s ?? '').replace(/→/g, '>').replace(/−/g, '-').replace(/[–—]/g, '-').replace(/÷/g, '/');
function head(doc, title, sub) {
  const c = state.settings.company, W = doc.internal.pageSize.getWidth(); let x = 10;
  try { const L = logo(), p = doc.getImageProperties(L), h = 15.5, w = Math.min(42, p.width / p.height * h); doc.addImage(L, 'PNG', 10, 4, w, w * p.height / p.width, 'logo'); x = 14 + w; } catch {}
  doc.setTextColor(...NAVY).setFont('helvetica', 'bold').setFontSize(13).text(T(c.name), x, 11.5);
  doc.setTextColor(80).setFont('helvetica', 'normal').setFontSize(8).text(T([c.department, c.address].filter(Boolean).join(', ')), x, 16);
  doc.setTextColor(20).setFont('helvetica', 'bold').setFontSize(13).text(T(title), W - 10, 11.5, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(80).text(T(`Report date ${fdate(today())}${sub ? ', ' + sub : ''}`), W - 10, 16, { align: 'right' });
  doc.setDrawColor(...NAVY).setLineWidth(.6).line(10, 21, W - 10, 21);
}
function foot(doc) { const n = doc.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(); for (let i = 1; i <= n; i++) { doc.setPage(i).setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(110).text(`Printed ${T(fdt(new Date().toISOString()))}`, 10, H - 5).text(`Page ${i} of ${n}`, W - 10, H - 5, { align: 'right' }); } }

export async function reportPdf(rep) {
  const { jsPDF, autoTable } = await load(), doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true }), f = (v, d) => v == null || v === '' ? '' : d != null ? num(v, d) : T(v), tw = rep.cols.reduce((s, c) => s + c.w, 0);
  autoTable(doc, { margin: { top: 25, left: 10, right: 10, bottom: 12 }, head: [rep.cols.map(c => T(c.h))], body: rep.rows.map(r => rep.cols.map(c => f(r[c.k], c.d))), foot: Object.keys(rep.tot).length && rep.rows.length ? [rep.cols.map((c, i) => c.sum ? f(rep.tot[c.k], c.d) : i ? '' : 'Total')] : undefined, showFoot: 'lastPage',
    styles: { font: 'helvetica', fontSize: 7.4, cellPadding: 1.5, lineColor: [205, 212, 222], lineWidth: .1, textColor: 25, overflow: 'linebreak' }, headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold' }, footStyles: { fillColor: [232, 236, 242], textColor: 20, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [247, 249, 251] },
    columnStyles: Object.fromEntries(rep.cols.map((c, i) => [i, { cellWidth: 277 * c.w / tw, halign: c.d != null ? 'right' : 'left' }])),
    didParseCell: d => { if (d.section !== 'body' && rep.cols[d.column.index].d != null) d.cell.styles.halign = 'right'; if (d.section === 'body' && rep.rows[d.row.index].head) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [221, 231, 245]; } }, didDrawPage: () => head(doc, rep.title, rep.filter) });
  if (!rep.rows.length) doc.setFontSize(10).setTextColor(90).text('No records for this selection.', 10, 42);
  const y = (doc.lastAutoTable?.finalY || 40) + 6; if (y < 195) doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(90).text(T(rep.note), 10, y);
  foot(doc); return doc.output('blob');
}

export async function layoutPdf(j, sc) {
  const { jsPDF, autoTable } = await load(), doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true }), real = j.status === 'Confirmed';
  head(doc, 'Cutting Layout Sheet', `${j.id}, Job ${j.jobNo}`);
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...(real ? [20, 95, 59] : [178, 60, 10])).text(real ? `ACTUAL CONFIRMED CUTTING, ${T(fdate(j.date))}` : j.status === 'Planned' || j.status === 'In Cutting' ? 'THEORETICAL LAYOUT, NOT YET CONFIRMED AS CUT' : `${j.status.toUpperCase()} ENTRY, NOT VALID`, 10, 26.5);
  doc.setFont('helvetica', 'normal').setTextColor(30).setFontSize(8.5).text(T(`Heat ${j.heatNo}   Plate no. ${j.plateNo}   Plate ID ${j.plateId}   Cut from ${j.stockId}   ${j.grade}   ${mm(j.thickness)} mm thick   Kerf ${mm(j.params.kerf)} mm   Edge clearance ${mm(j.params.clearance)} mm   Operator ${j.operator}`), 10, 31.5);
  const b = R.bbox(sc.stock), bx = 18, by = 36, bw = 262, bh = 92, k = Math.min(bw / b.w, bh / b.h), ox = bx + (bw - b.w * k) / 2, oy = by + (bh + b.h * k) / 2, X = x => ox + (x - b.x0) * k, Y = y => oy - (y - b.y0) * k;
  const draw = (reg, fill, stroke) => { doc.setFillColor(...fill).setDrawColor(...stroke).setLineWidth(.18); for (const p of reg) { for (const r of [p.outer, ...(p.holes || [])]) { r.forEach(([x, y], i) => i ? doc.lineTo(X(x), Y(y)) : doc.moveTo(X(x), Y(y))); doc.close(); } doc.fillStrokeEvenOdd(); } };
  draw(sc.stock, [255, 255, 255], [70, 80, 95]); sc.cut.remnants.forEach(r => draw(r.geometry, [43, 168, 100], [15, 82, 50])); if (sc.cut.scrap.length) draw(sc.cut.scrap, [194, 102, 10], [124, 63, 4]); sc.parts.forEach(p => draw(p.region, [31, 111, 214], [11, 58, 122]));
  const cut = sc.order.map((q, i) => [q, i + 1]); doc.setTextColor(255).setFont('helvetica', 'bold');
  for (const [q, i] of cut) { const p = sc.parts[q], w = p.w * k, h = p.h * k, t = [`${i}. ${T(p.label)}`, p.comp.shape === 'circle' ? `Ø ${mm(p.w)}` : `${mm(p.w)} × ${mm(p.h)}`], fs = Math.min(8, w / 7.4 * 2.83, h / 2.5 * 2.83); if (fs >= 3.4) doc.setFontSize(fs).text(t, X(p.x + p.w / 2), Y(p.y + p.h / 2) - fs * .06, { align: 'center' }); }
  sc.cut.remnants.forEach((r, i) => { if (!r.rect) return; const w = r.rect.w * k, h = r.rect.h * k, t = [sc.remnantIds[i] || `Leftover ${i + 1}`, `${T(r.shape)}, overall ${mm(r.bbox.w)} × ${mm(r.bbox.h)}`], fs = Math.min(8, w / 16 * 2.83, h / 2.5 * 2.83); if (fs >= 3.4) doc.setFontSize(fs).text(t, X(r.rect.x + r.rect.w / 2), Y(r.rect.y + r.rect.h / 2) - fs * .06, { align: 'center' }); });
  doc.setTextColor(20).setDrawColor(20).setLineWidth(.15).setFont('helvetica', 'normal').setFontSize(8); const dy = Y(b.y0) + 3.5, dx = X(b.x0) - 3.5; doc.line(X(b.x0), dy, X(b.x1), dy).line(dx, Y(b.y0), dx, Y(b.y1)); for (const x of [b.x0, b.x1]) doc.line(X(x), dy - 2, X(x), dy + 1); for (const y of [b.y0, b.y1]) doc.line(dx - 1, Y(y), dx + 2, Y(y)); doc.text(`${mm(b.w)} mm`, (X(b.x0) + X(b.x1)) / 2, dy + 3.2, { align: 'center' }).text(`${mm(b.h)} mm`, dx - 1.5, (Y(b.y0) + Y(b.y1)) / 2, { angle: 90, align: 'center' });
  const W = a => kg(weight(a, j.thickness, j.density)), y0 = 137, st = { styles: { font: 'helvetica', fontSize: 7.4, cellPadding: 1.2, lineColor: [205, 212, 222], lineWidth: .1, textColor: 25 }, headStyles: { fillColor: NAVY, textColor: 255 } };
  autoTable(doc, { ...st, startY: y0, margin: { left: 192, right: 10, top: 25 }, head: [['Material balance', 'm²', 'kg']], body: [['Used in parts', m2(sc.cut.usedArea), W(sc.cut.usedArea)], ['Reusable leftover', m2(sc.cut.remnantArea), W(sc.cut.remnantArea)], ['Scrap trim', m2(sc.cut.scrapArea), W(sc.cut.scrapArea)], ['Kerf loss', m2(sc.cut.kerfArea), W(sc.cut.kerfArea)], ['Material before cut', m2(sc.cut.stockArea), W(sc.cut.stockArea)]], columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } } });
  let sy = doc.lastAutoTable.finalY + 14; doc.setFontSize(8).setDrawColor(90); ['Operator', 'Supervisor', 'QC / Inspection'].forEach((s, i) => { doc.line(192 + i * 30, sy, 217 + i * 30, sy).text(s, 192 + i * 30, sy + 4); });
  autoTable(doc, { ...st, startY: y0, margin: { left: 10, right: 110, bottom: 12, top: 25 }, head: [['Cut no.', 'Mark', 'Component', 'Size (mm)', 'X (mm)', 'Y (mm)', 'Rotated', 'kg']], body: cut.map(([q, i]) => { const p = sc.parts[q]; return [i, T(p.label), T(p.comp.name), p.comp.shape === 'circle' ? `Ø ${mm(p.comp.length)}` : `${mm(p.comp.length)} × ${mm(p.comp.width)}`, mm(p.x), mm(p.y), p.rot ? '90°' : 'No', W(R.area(p.region))]; }), columnStyles: { 0: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 7: { halign: 'right' } }, didDrawPage: d => { if (d.pageNumber > 1) head(doc, 'Cutting Layout Sheet', `${j.id}, Job ${j.jobNo}`); } });
  foot(doc); return doc.output('blob');
}
