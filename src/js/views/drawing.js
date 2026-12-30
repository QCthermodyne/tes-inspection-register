/** drawing.js — exact 2D SVG drawings: thumbnails, layout previews, drag editor base. */
import * as R from '../geometry/region.js';
import { mm, esc } from '../core/util.js';
const f = v => Math.round(v * 1000) / 1000;
export const pathD = region => region.map(p => [p.outer, ...(p.holes || [])].map(r => 'M' + r.map(([x, y]) => f(x) + ' ' + f(-y)).join('L') + 'Z').join('')).join('');

export function svgThumb(region, { w = 120, h = 64, cls = 'left', frame } = {}) {
  const b = R.bbox(frame || region), pad = Math.max(b.w, b.h) * .03;
  return `<svg class="thumb" width="${w}" height="${h}" viewBox="${b.x0 - pad} ${-b.y1 - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}" role="img" aria-label="Leftover shape">${frame ? `<path d="${pathD(frame)}" class="ghost" vector-effect="non-scaling-stroke"/>` : ''}<path d="${pathD(region)}" class="${cls}" fill-rule="evenodd" vector-effect="non-scaling-stroke"/></svg>`;
}
/** Full layout: stock outline, green leftovers, blue parts, amber scrap, cutting lines, dimensions. */
export function svgLayout(sc, { errors = [], sel = -1, interactive = false } = {}) {
  const b = R.bbox(sc.stock), m = Math.max(b.w, b.h), pad = m * .075, fs = m * .0165;
  const bad = new Set(errors.flatMap(e => [e.index, e.other]).filter(i => i != null));
  const t = (x, y, s, c = '', rot = 0, size = fs) => `<text x="${x}" y="${-y}" font-size="${size}" class="${c}" text-anchor="middle" dominant-baseline="central"${rot ? ` transform="rotate(${rot} ${x} ${-y})"` : ''}>${s}</text>`;
  let o = `<svg class="layout" viewBox="${b.x0 - pad} ${-b.y1 - pad * .5} ${b.w + pad * 2.1} ${b.h + pad * 1.7}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Cutting layout"><path d="${pathD(sc.stock)}" class="${sc.leftover ? 'left' : 'stock'}" fill-rule="evenodd" vector-effect="non-scaling-stroke"/>`;
  sc.cut.remnants.forEach((r, i) => { o += `<path d="${pathD(r.geometry)}" class="left" fill-rule="evenodd" vector-effect="non-scaling-stroke"/>`; if (r.rect) { const q = r.rect; o += t(q.x + q.w / 2, q.y + q.h / 2, `${mm(r.bbox.w)} × ${mm(r.bbox.h)} overall`, 'lt', q.h > q.w * 1.6 ? -90 : 0, Math.min(fs, Math.max(q.w, q.h) / 14)); } });
  if (sc.cut.scrap.length) o += `<path d="${pathD(sc.cut.scrap)}" class="scrap" fill-rule="evenodd" vector-effect="non-scaling-stroke"/>`;
  sc.parts.forEach((p, i) => {
    const s = Math.min(fs, p.w / 7, p.h / 2.6);
    const turn = p.h > p.w * 2, z = turn ? Math.min(fs, p.h / 9, p.w / 2.6) : s;
    o += `<g class="part${bad.has(i) ? ' bad' : ''}${i === sel ? ' sel' : ''}" data-i="${i}"${interactive ? ` tabindex="0" role="button" aria-label="${esc(p.label)}"` : ''}><path d="${pathD(p.region)}" vector-effect="non-scaling-stroke"/>${turn ? t(p.x + p.w / 2, p.y + p.h / 2, `${esc(p.label)}  ${mm(p.h)} × ${mm(p.w)}`, 'pt', -90, z) : t(p.x + p.w / 2, p.y + p.h / 2 + z * .62, esc(p.label), 'pt b', 0, z) + t(p.x + p.w / 2, p.y + p.h / 2 - z * .62, p.comp.shape === 'circle' ? 'Ø ' + mm(p.w) : `${mm(p.w)} × ${mm(p.h)}`, 'pt', 0, z)}</g>`;
  });
  const y = b.y0 - pad * .5, x = b.x1 + pad * .5;
  o += `<g class="dims"><path d="M${b.x0} ${-y}H${b.x1}M${b.x0} ${-(b.y0 - pad * .1)}V${-(y - pad * .12)}M${b.x1} ${-(b.y0 - pad * .1)}V${-(y - pad * .12)}M${x} ${-b.y0}V${-b.y1}M${b.x1 + pad * .1} ${-b.y0}H${x + pad * .12}M${b.x1 + pad * .1} ${-b.y1}H${x + pad * .12}" vector-effect="non-scaling-stroke"/>${t((b.x0 + b.x1) / 2, y - fs * .95, mm(b.w) + ' mm')}${t(x + fs * .95, (b.y0 + b.y1) / 2, mm(b.h) + ' mm', '', -90)}</g></svg>`;
  return o;
}
