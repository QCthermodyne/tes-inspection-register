/** export-table.js — Excel (.xlsx) and CSV. */
import { state } from '../core/store.js';
import { logo } from '../core/logo.js';
import { fdate, today } from '../core/util.js';
export async function reportXlsx(rep) {
  const { default: ExcelJS } = await import('../../vendor/exceljs.js'), wb = new ExcelJS.Workbook(), c = state.settings.company, n = rep.cols.length;
  wb.creator = c.name; const ws = wb.addWorksheet(rep.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 5 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '5:5', margins: { left: .4, right: .4, top: .5, bottom: .5, header: .2, footer: .2 } }, headerFooter: { oddFooter: '&L' + rep.title.replace(/&/g, '&&') + '&RPage &P of &N' } });
  const put = (r, v, font) => { ws.mergeCells(r, 2, r, n); const q = ws.getCell(r, 2); q.alignment = { vertical: 'middle' }; ws.getRow(r).height = r === 1 ? 22 : 17; q.value = v; q.font = { name: 'Calibri', ...font }; };
  put(1, c.name, { size: 15, bold: true, color: { argb: 'FF12305A' } }); put(2, [c.department, c.address].filter(Boolean).join(', '), { size: 10, color: { argb: 'FF555555' } }); put(3, rep.title, { size: 13, bold: true }); put(4, `Report date ${fdate(today())}${rep.filter ? ', ' + rep.filter : ''}. ${rep.note}`, { size: 9, italic: true, color: { argb: 'FF555555' } });
  { const b = await createImageBitmap(await (await fetch(logo())).blob()), k = Math.min(108 / b.width, 92 / b.height); ws.addImage(wb.addImage({ base64: logo(), extension: 'png' }), { tl: { col: .08, row: .08 }, ext: { width: b.width * k, height: b.height * k } }); }
  const line = { style: 'thin', color: { argb: 'FFD0D7E0' } }, border = { top: line, left: line, bottom: line, right: line }, fmt = d => '#,##0' + (d ? '.' + '0'.repeat(d) : '');
  const h = ws.getRow(5); rep.cols.forEach((q, i) => { const x = h.getCell(i + 1); x.value = q.h; x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12305A' } }; x.alignment = { wrapText: true, vertical: 'middle', horizontal: q.d != null ? 'right' : 'left' }; x.border = border; ws.getColumn(i + 1).width = Math.max(q.w + 3, i ? 0 : 17); }); h.height = 30;
  rep.rows.forEach((r, ri) => rep.cols.forEach((q, i) => { const x = ws.getCell(6 + ri, i + 1); x.value = r[q.k] ?? null; x.border = border; x.alignment = { vertical: 'top', wrapText: q.d == null, horizontal: q.d != null ? 'right' : 'left' }; if (q.d != null) x.numFmt = fmt(q.d); if (r.head) { x.font = { bold: true }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDE7F5' } }; } }));
  const last = 5 + rep.rows.length;
  if (rep.rows.length) { ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: last, column: n } }; if (Object.keys(rep.tot).length) rep.cols.forEach((q, i) => { const x = ws.getCell(last + 1, i + 1), L = ws.getColumn(i + 1).letter; if (q.sum) { x.value = { formula: `SUBTOTAL(109,${L}6:${L}${last})`, result: rep.tot[q.k] }; x.numFmt = fmt(q.d); } else if (!i) x.value = 'Total'; x.font = { bold: true }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECF2' } }; x.border = border; }); }
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
export function reportCsv(rep) {
  const q = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }, c = state.settings.company;
  const L = [[c.name], [rep.title], [`Report date ${fdate(today())}`, rep.filter], [], rep.cols.map(x => x.h), ...rep.rows.map(r => rep.cols.map(x => r[x.k]))];
  if (rep.rows.length && Object.keys(rep.tot).length) L.push(rep.cols.map((x, i) => x.sum ? rep.tot[x.k] : i ? '' : 'Total'));
  return new Blob(['\ufeff' + L.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
