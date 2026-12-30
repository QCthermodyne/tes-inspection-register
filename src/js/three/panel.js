/** panel.js — viewport + toolbar used by every screen that shows 3D. */
import { PlateViewer } from './viewer.js';
import { $, $$, download } from '../core/util.js';
import { svgLayout } from '../views/drawing.js';

const live = new Set();
export function disposeViewers() { live.forEach(v => v.dispose()); live.clear(); }

export function mountViewer(el, { tools = true, legend = true } = {}) {
  el.classList.add('v3'); 
  el.innerHTML = `<div class="v3-canvas"></div>
  ${tools ? `<div class="v3-bar" role="toolbar" aria-label="3D view controls">
    <div class="seg">${[['iso', '3D'], ['top', 'Top'], ['front', 'Front'], ['right', 'Side'], ['bottom', 'Bottom']].map(([k, t]) => `<button type="button" data-v="${k}">${t}</button>`).join('')}</div>
    <div class="seg"><button type="button" data-z="0.8" aria-label="Zoom in">+</button><button type="button" data-z="1.25" aria-label="Zoom out">−</button><button type="button" data-reset>Reset camera</button></div>
    <label class="v3-sel">Thickness <select data-exag><option value="1">true scale</option><option value="5">× 5 view</option><option value="10">× 10 view</option></select></label>
    <details class="v3-more"><summary>Show</summary><div>
      <label><input type="checkbox" data-t="dimsOn" checked> Overall dimensions</label><label><input type="checkbox" data-t="edgeDimsOn" checked> Edge lengths</label>
      <label><input type="checkbox" data-t="labelsOn" checked> Labels</label><label><input type="checkbox" data-t="linesOn" checked> Cutting lines</label>
      <label>Lift cut parts <input type="range" data-lift min="0" max="1" step="0.05" value="0.15"></label>
      <button type="button" data-png>Save picture</button><button type="button" data-full>Full screen</button></div></details></div>` : ''}
  ${legend ? `<div class="v3-legend"><span class="k steel">Original</span><span class="k used">Used</span><span class="k left">Leftover</span><span class="k scrap">Scrap</span></div>` : ''}
  <div class="v3-note" hidden></div>`;
  let v;
  try { v = new PlateViewer($('.v3-canvas', el)); live.add(v); }
  catch (e) {
    console.warn('3D unavailable', e);
    const box = $('.v3-canvas', el), draw = (sc, st) => { box.innerHTML = `<div class="v3-fallback"><p>3D is not available in this browser (WebGL is off). Showing the exact 2D geometry instead.</p>${svgLayout(sc || { stock: st.geometry, parts: [], cut: { remnants: [], scrap: [] }, plain: !st.leftover, leftover: st.leftover })}</div>`; };
    $('.v3-bar', el)?.remove();
    const nop = () => {};
    return { showStock: s => draw(null, s), showResult: s => draw(s), startSimulation(sc, f) { this.sim = { t: 0, n: sc.parts.length, playing: false, phase: '3D not available' }; draw(sc); f && f(this.sim); }, seek: nop, step: nop, refresh: nop, dispose: nop, note: nop, fallback: true };
  }
  v.note = t => { const n = $('.v3-note', el); n.hidden = !t; n.textContent = t || ''; };
  const exNote = () => { if (tools) { const b = $('[data-exag]', el); b.classList.toggle('warn', v.exag !== 1); } };
  $$('[data-v]', el).forEach(b => b.onclick = () => { v.touched = false; v.view(b.dataset.v); });
  $$('[data-z]', el).forEach(b => b.onclick = () => v.zoom(+b.dataset.z));
  if (tools) {
    $('[data-reset]', el).onclick = () => { v.touched = false; v.view('iso'); };
    $('[data-exag]', el).onchange = e => { v.exag = +e.target.value; exNote(); v.refresh(); };
    $$('[data-t]', el).forEach(c => c.onchange = () => { v[c.dataset.t] = c.checked; v.refresh(); });
    $('[data-lift]', el).oninput = e => { v.lift = +e.target.value; v.sim && v.replay && v.tick ? v.seek(v.sim.t) : v.refresh(); };
    $('[data-png]', el).onclick = async () => download('plate-3d-view.png', await v.snapshot());
    $('[data-full]', el).onclick = () => document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.();
  }
  return v;
}
