export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 12);
export const norm = s => String(s ?? '').toUpperCase().replace(/[\s\-_/.]+/g, '');
const nf = d => new Intl.NumberFormat('en-IN', { maximumFractionDigits: d });
const cache = {};
export const num = (v, d = 0) => Number.isFinite(+v) ? (cache[d] ||= nf(d)).format(+v) : '–';
export const mm = v => num(v, 2);
export const kg = v => num(v, v < 100 ? 2 : 1);
export const m2 = v => num(v / 1e6, 3);          // mm² → m²
export const pct = v => num(v, 1) + '%';
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const fdate = s => { if (!s) return '–'; const d = new Date(s.length === 10 ? s + 'T00:00' : s); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
export const fdt = s => { const d = new Date(s); return isNaN(d) ? '–' : fdate(s) + ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
export const fsize = b => b < 1024 ? b + ' B' : b < 1048576 ? num(b / 1024, 1) + ' KB' : num(b / 1048576, 1) + ' MB';
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
export const slug = s => String(s).replace(/[^\w.-]+/g, '_');
export function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export class AppError extends Error {}
