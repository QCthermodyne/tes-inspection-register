import { state } from '../core/store.js';
import { esc, num, kg, pct, fdate, m2 } from '../core/util.js';
import { totals, byHeat, byThickness, byJobNo } from '../services/stats.js';
import { feed } from './ui.js';
const C = { fresh: '#8a96a5', left: 'var(--left)', used: 'var(--used)', scrap: 'var(--scrap)' };
const seg = (v, max, c, t) => v > 0 ? `<div style="width:${v / max * 100}%;background:${c}" title="${esc(t)}: ${kg(v)} kg"></div>` : '';
export default {
  title: 'Dashboard', live: true,
  render(el) {
    if (!state.plates.length) {
el.innerHTML = `<section class="card empty"><h2>The plate register is empty</h2><p style="margin-top:8px">Register your first plate to begin. Cutting, leftover and reports fill in from there.</p><a class="btn primary" href="#/register">Register plate</a><p class="small" style="margin-top:16px">Moving from another device? <a href="#/settings">Restore a backup</a></p></section>`; return;
    }
    const t = totals(), heats = byHeat(), thk = byThickness(), jobs = byJobNo();
    const tile = (l, v, s, href, c) => `<a class="tile" href="#/${href}"><span>${c ? `<i style="background:${c}"></i>` : ''}${l}</span><b>${v}</b><em>${s}</em></a>`;
    const all = t.freshKg + t.leftKg + t.usedKg + t.scrapKg || 1, mt = Math.max(1, ...thk.map(x => x.freshKg + x.leftKg)), mj = Math.max(1, ...jobs.map(x => x.usedKg + x.scrapKg));
    const share = [['Uncut plates', t.freshKg, C.fresh], ['Used', t.usedKg, C.used], ['Scrap and kerf', t.scrapKg, C.scrap], ['Leftover', t.leftKg, C.left]];
    el.innerHTML = `<div class="row quick"><a class="btn primary" href="#/register">Register plate</a><a class="btn" href="#/editor/new">New cutting job</a><a class="btn" href="#/inventory">Open plate register</a></div><div class="tiles">
      ${tile('Total registered plates', num(t.plates), kg(t.receivedKg) + ' kg received', 'inventory')}
      ${tile('Total available plates', num(t.availablePlates), 'uncut and not reserved', 'inventory/available')}
      ${tile('Plates under cutting', num(t.underCutting), `${num(t.planned)} theoretical plan${t.planned === 1 ? '' : 's'} waiting`, 'cutting')}
      ${tile('Total cutting jobs', num(t.jobs), 'confirmed operations only', 'cutting')}
      ${tile('Total used material', `${kg(t.usedKg)} <small>kg</small>`, m2(t.usedArea) + ' m² cut into parts', 'reports/consumption', C.used)}
      ${tile('Total available leftover', `${kg(t.leftKg)} <small>kg</small>`, `${num(t.leftCount)} piece${t.leftCount === 1 ? '' : 's'}${t.reservedCount ? `, ${t.reservedCount} reserved` : ''}, ${m2(t.leftArea)} m²`, 'leftover', C.left)}
      ${tile('Total scrap material', `${kg(t.scrapKg)} <small>kg</small>`, `kerf ${kg(t.kerfKg)}, trim ${kg(t.trimKg)}, scrapped ${kg(t.scrappedKg)}`, 'reports/wastage', C.scrap)}
      ${tile('Material utilisation', pct(t.utilisation), 'used ÷ (used + scrap + kerf)', 'reports/utilisation')}</div>
    <div class="cols">
      <section class="card"><header><h2>Where the received steel is now</h2><span class="muted small">${kg(t.receivedKg)} kg received</span></header><div class="body"><div class="share" role="img" aria-label="${share.map(s => s[0] + ' ' + pct(s[1] / all * 100)).join(', ')}">${share.map(([n, v, c]) => seg(v, all, c, n)).join('')}</div><div class="keys">${share.map(([n, v, c]) => `<div><i style="background:${c}"></i>${n}<b>${pct(v / all * 100)}</b><span class="muted">${kg(v)} kg</span></div>`).join('')}</div></div></section>
      <section class="card"><header><h2>Thickness-wise inventory</h2><div class="lgd"><span><i style="background:${C.fresh}"></i>Uncut plates</span><span><i style="background:${C.left}"></i>Leftover</span></div></header><div class="body bars">${thk.map(x => `<div class="bar"><span class="lab">${num(x.key, 2)} mm</span><div class="t">${seg(x.freshKg, mt, C.fresh, 'Uncut plates')}${seg(x.leftKg, mt, C.left, 'Leftover')}</div><span class="right">${kg(x.freshKg + x.leftKg)} kg</span></div>`).join('')}</div></section>
      <section class="card"><header><h2>Heat number-wise material (kg)</h2><a class="small" href="#/reports/heat">Full report</a></header><div class="tbl"><table class="cards"><thead><tr><th>Heat number</th><th>Grade</th><th class="n">Plates</th><th class="n">Received</th><th class="n">Used</th><th class="n">Leftover</th><th class="n">Scrap</th></tr></thead><tbody>${heats.slice(0, 8).map(h => `<tr><td><b>${esc(h.key)}</b></td><td>${esc([...h.grades].join(', '))}</td><td class="n">${h.plates}</td><td class="n">${kg(h.receivedKg)}</td><td class="n">${kg(h.usedKg)}</td><td class="n">${kg(h.leftKg)}</td><td class="n">${kg(h.scrapKg)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><header><h2>Job-wise material consumption</h2><div class="lgd"><span><i style="background:${C.used}"></i>Used</span><span><i style="background:${C.scrap}"></i>Scrap and kerf</span></div></header><div class="body bars">${jobs.length ? jobs.slice(0, 8).map(j => `<div class="bar"><span class="lab" title="${esc(j.key)}">${esc(j.key)}</span><div class="t">${seg(j.usedKg, mj, C.used, 'Used')}${seg(j.scrapKg, mj, C.scrap, 'Scrap and kerf')}</div><span class="right">${kg(j.usedKg)} kg</span></div>`).join('') : '<div class="empty">No confirmed cutting yet.</div>'}</div></section>
      <section class="card"><header><h2>Recent cutting activities</h2></header>${feed(state.log.filter(l => /^Cutting/.test(l.type)).slice(0, 6), 'No cutting recorded yet.')}</section>
      <section class="card"><header><h2>Recent material entries</h2></header><div class="tbl"><table class="cards"><thead><tr><th>Plate</th><th>Heat / plate no.</th><th>Size (mm)</th><th>Received</th></tr></thead><tbody>${[...state.plates].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6).map(p => `<tr><td><a href="#/view/${p.id}">${p.id}</a></td><td>${esc(p.heatNo)} / ${esc(p.plateNo)}</td><td class="nowrap">${num(p.length, 2)} × ${num(p.width, 2)} × ${num(p.thickness, 2)}</td><td class="nowrap">${fdate(p.receivedDate)}</td></tr>`).join('')}</tbody></table></div></section>
    </div>`;
  }
};
