/**
 * viewer.js — interactive 3D plate viewport (Three.js).
 * Every mesh is extruded from the polygons of the 2D engine; nothing is approximated by boxes.
 * Scene unit = 1 metre (mm ÷ 1000). Plate X/Y lie flat, thickness points up.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import * as R from '../geometry/region.js';
import { weight } from '../geometry/cutting.js';
import { mm, m2, kg, esc } from '../core/util.js';

const S = 1 / 1000;
export const COLORS = { used: 0x1a63c8, left: 0x1f9a56, scrap: 0xc2660a, steel: 0x9aa3ad, line: 0x0f2747, torch: 0xff7a1a };

/** Label size without forcing layout. */
function textBox(e) { const rows = e.children.length ? [...e.children] : [e]; return [Math.max(...rows.map((r, i) => r.textContent.length * (i ? 5.6 : 6.6))) + 14, rows.length * 14 + 5]; }
let brushed;
function brushedTexture() {
  if (brushed) return brushed;
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#b4b4b4'; g.fillRect(0, 0, 512, 512);
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) { const v = 120 + rnd() * 110 | 0; g.fillStyle = `rgba(${v},${v},${v},.22)`; g.fillRect(rnd() * 512, rnd() * 512, 60 + rnd() * 300, 1); }
  for (let i = 0; i < 60; i++) { const v = 90 + rnd() * 120 | 0, r = 20 + rnd() * 60, x = rnd() * 512, y = rnd() * 512, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${v},${v},${v},.16)`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  brushed = new THREE.CanvasTexture(c); brushed.wrapS = brushed.wrapT = THREE.RepeatWrapping; brushed.repeat.set(.7, .7); brushed.anisotropy = 8;
  return brushed;
}

export class PlateViewer {
  constructor(el) {
    this.el = el; this.dimsOn = true; this.labelsOn = true; this.edgeDimsOn = true; this.linesOn = true; this.exag = 1; this.lift = 0.15; this.disposables = []; this.pick = [];
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = .95;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.css = new CSS2DRenderer(); this.css.domElement.className = 'v3-labels';
    el.append(this.renderer.domElement, this.css.domElement);
    this.tip = document.createElement('div'); this.tip.className = 'v3-tip'; el.append(this.tip);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0xe9edf2);
    const pm = new THREE.PMREMGenerator(this.renderer); this.env = pm.fromScene(new RoomEnvironment(), .04).texture; this.scene.environment = this.env; this.scene.environmentIntensity = .75; pm.dispose();
    this.sun = new THREE.DirectionalLight(0xffffff, 1.9); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -.0004; this.scene.add(this.sun, this.sun.target);
    this.camera = new THREE.PerspectiveCamera(36, 1, .01, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: .12, screenSpacePanning: true, zoomToCursor: true });
    this.controls.addEventListener('change', () => this.dirty = true);
    this.root = new THREE.Group(); this.root.rotation.x = -Math.PI / 2; this.scene.add(this.root);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: .16 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.floor = floor; this.scene.add(floor);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.onMove = e => this.hover(e); this.onLeave = () => this.tip.style.display = 'none';
    this.renderer.domElement.addEventListener('pointermove', this.onMove); this.renderer.domElement.addEventListener('pointerleave', this.onLeave);
    this.resize(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h); this.css.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true;
    if (this.bb && !this.touched) this.view(this.viewName || 'iso');
  }
  loop(t) {
    if (this.dead) return; this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(.1, (t - (this.last || t)) / 1000); this.last = t;
    if (this.tick && this.tick(dt)) this.dirty = true;
    this.controls.update();
    if (this.dirty) { this.dirty = false; this.cullLabels(); this.renderer.render(this.scene, this.camera); this.css.render(this.scene, this.camera); }
  }
  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.clear(); this.controls.dispose(); this.env.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.el.replaceChildren();
  }
  clear() {
    this.tick = null; this.pick = []; this.labels = [];
    this.root.traverse(o => { if (o.isCSS2DObject) o.element.remove(); if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => m.dispose()); });
    this.root.clear();
  }

  /* ───── building blocks ───── */
  mat(color, { steel = false, opacity = 1 } = {}) {
    return new THREE.MeshStandardMaterial({ color, metalness: steel ? .72 : .12, roughness: steel ? .46 : .78, envMapIntensity: steel ? 1 : .55, roughnessMap: brushedTexture(), bumpMap: brushedTexture(), bumpScale: steel ? .6 : .3, transparent: opacity < 1, opacity });
  }
  geom(region, thk) {
    const shapes = region.map(p => { const s = new THREE.Shape(p.outer.map(([x, y]) => new THREE.Vector2(x * S, y * S))); s.holes = (p.holes || []).map(h => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x * S, y * S)))); return s; });
    return new THREE.ExtrudeGeometry(shapes, { depth: thk * S * this.exag, bevelEnabled: false });
  }
  solid(region, color, opt = {}) {
    const g = new THREE.Group(); if (!region.length) return g;
    const geo = this.geom(region, this.thk), mesh = new THREE.Mesh(geo, this.mat(color, opt)); mesh.castShadow = mesh.receiveShadow = true;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: opt.edge ?? COLORS.line, transparent: true, opacity: opt.edgeOpacity ?? .75 }));
    g.add(mesh, edges); g.userData.mesh = mesh;
    if (opt.info) { mesh.userData.info = opt.info; this.pick.push(mesh); }
    return g;
  }
  line(pts, z, color, { dashed = false, opacity = 1 } = {}) {
    const geo = new THREE.BufferGeometry().setFromPoints(pts.map(([x, y]) => new THREE.Vector3(x * S, y * S, z)));
    const m = dashed ? new THREE.LineDashedMaterial({ color, dashSize: .05, gapSize: .03, transparent: true, opacity }) : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const l = new THREE.Line(geo, m); if (dashed) l.computeLineDistances(); return l;
  }
  label(html, x, y, z, cls = '', span = 0) {
    const d = document.createElement('div'); d.className = 'v3-label ' + cls; d.innerHTML = html;
    const o = new CSS2DObject(d); o.position.set(x * S, y * S, z); o.userData.span = span; this.labels.push(o); return o;
  }
  get top() { return this.thk * S * this.exag; }
  /** Engineering dimension with extension lines and arrow ticks. */
  dim(a, b, off, textHtml, z = 0, cls = 'dim') {
    const g = new THREE.Group(), [x0, y0] = a, [x1, y1] = b, L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy * off, ny = ux * off;
    const A = [x0 + nx, y0 + ny], B = [x1 + nx, y1 + ny], k = Math.min(this.size * 18, L * .2), v = [];
    const P = (p, q) => v.push(p[0] * S, p[1] * S, z, q[0] * S, q[1] * S, z);
    P([x0 + nx * .12, y0 + ny * .12], [x0 + nx * 1.12, y0 + ny * 1.12]); P([x1 + nx * .12, y1 + ny * .12], [x1 + nx * 1.12, y1 + ny * 1.12]); P(A, B);
    for (const [p, s] of [[A, 1], [B, -1]]) for (const t of [.32, -.32]) P(p, [p[0] + s * ux * k - uy * k * t, p[1] + s * uy * k + ux * k * t]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COLORS.line })), this.label(textHtml, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, z, cls));
    return g;
  }
  overall(bb, color = '') {
    const g = new THREE.Group(), o = Math.max(bb.w, bb.h) * .055 + 40;
    g.add(this.dim([bb.x0, bb.y0], [bb.x1, bb.y0], -o, `${mm(bb.w)} mm`, 0, 'dim ' + color), this.dim([bb.x0, bb.y1], [bb.x0, bb.y0], -o, `${mm(bb.h)} mm`, 0, 'dim ' + color));
    const x = (bb.x1 + o * .5) * S, y = bb.y0 * S, h = this.top, v = [bb.x1 * S, y, 0, x * 1.0 + .02, y, 0, bb.x1 * S, y, h, x + .02, y, h, x, y, 0, x, y, h];
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COLORS.line })), this.label(`t ${mm(this.thk)} mm`, bb.x1 + o * 1.15, bb.y0, h / 2, 'dim ' + color));
    return g;
  }
  edgeDims(region, z) {
    const g = new THREE.Group();
    for (const p of region) {
      const n = p.outer.length; if (n > 24) continue;
      const ccw = p.outer.reduce((s, a, i) => { const b = p.outer[(i + 1) % n]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) > 0 ? 1 : -1;
      const inset = Math.min(90, Math.max(this.bb.w, this.bb.h) * .016);
      p.outer.forEach((a, i) => { const b = p.outer[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 60) return; const nx = -(b[1] - a[1]) / L * ccw, ny = (b[0] - a[0]) / L * ccw; g.add(this.label(mm(R.r3(L)), (a[0] + b[0]) / 2 + nx * inset, (a[1] + b[1]) / 2 + ny * inset, z, 'edge', L)); });
    }
    return g;
  }
  setup(stock, thk) { this.clear(); this.stock = stock; this.thk = thk; this.bb = R.bbox(stock); this.size = Math.max(this.bb.w, this.bb.h) * S; this.root.position.set(-(this.bb.x0 + this.bb.w / 2) * S, 0, (this.bb.y0 + this.bb.h / 2) * S); this.floor.position.y = -.002 - this.size * .012;
    const s = this.size; this.sun.position.set(-s * .5, s * 1.3, s * .7); const c = this.sun.shadow.camera; Object.assign(c, { left: -s, right: s, top: s, bottom: -s, near: .01, far: s * 4 }); c.updateProjectionMatrix(); }

  /* ───── scenes ───── */
  /** Uncut material: grey plate, or green leftover. */
  showStock({ geometry, thickness, title, sub, leftover = false, info }) {
    const again = { geometry, thickness, title, sub, leftover, info }; this.replay = () => this.showStock(again);
    this.setup(geometry, thickness);
    this.root.add(this.solid(geometry, leftover ? COLORS.left : COLORS.steel, { steel: !leftover, info }));
    if (title && this.labelsOn) { const r = R.largestRect(geometry) || this.center(); this.root.add(this.label(`<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`, r.x + r.w / 2, r.y + r.h / 2, this.top + .001, 'title')); }
    if (this.dimsOn) { this.root.add(this.overall(this.bb, leftover ? 'g' : '')); if (this.edgeDimsOn && geometry[0].outer.length !== 4) this.root.add(this.edgeDims(geometry, this.top + .001)); }
    this.after();
  }
  center() { return { x: this.bb.x0, y: this.bb.y0, w: this.bb.w, h: this.bb.h }; }

  partInfo(sc, p) { const a = R.area(p.region); return `<b>${esc(p.label)}</b> ${esc(p.comp.name)}<br>${p.comp.shape === 'circle' ? 'Ø ' + mm(p.comp.length) : mm(p.comp.length) + ' × ' + mm(p.comp.width)} × ${mm(sc.thickness)} mm<br>${kg(weight(a, sc.thickness, sc.density))} kg, at X ${mm(p.x)}, Y ${mm(p.y)}`; }
  partText(p) { return `<b>${esc(p.label)}</b><span>${p.comp.shape === 'circle' ? 'Ø ' + mm(p.comp.length) : mm(p.w) + ' × ' + mm(p.h)}</span>`; }

  /** Cut result: blue parts, one green object per connected leftover, amber scrap. */
  showResult(sc, titles = {}) {
    this.replay = () => this.showResult(sc, titles);
    this.setup(sc.stock, sc.thickness); const lift = this.lift * this.size * .45, z = this.top + .0015;
    if (this.linesOn) for (const p of sc.stock) this.root.add(this.line([...p.outer, p.outer[0]], 0, 0x5b6b7f, { opacity: .8 }));
    sc.cut.remnants.forEach((r, i) => {
      const id = sc.remnantIds[i] || (sc.theoretical ? `Leftover ${i + 1} (planned)` : `Leftover ${i + 1}`);
      this.root.add(this.solid(r.geometry, COLORS.left, { info: `<b>${esc(id)}</b><br>${esc(r.shape)}, overall ${mm(r.bbox.w)} × ${mm(r.bbox.h)} mm<br>${m2(r.area)} m², ${kg(weight(r.area, sc.thickness, sc.density))} kg` }));
      if (this.labelsOn && r.rect) this.root.add(this.label(`<b>${esc(id)}</b><span>${esc(r.shape)}, overall ${mm(r.bbox.w)} × ${mm(r.bbox.h)}</span>`, r.rect.x + r.rect.w / 2, r.rect.y + r.rect.h / 2, z, 'left'));
      if (this.dimsOn && this.edgeDimsOn) this.root.add(this.edgeDims(r.geometry, z));
    });
    if (sc.cut.scrap.length) this.root.add(this.solid(sc.cut.scrap, COLORS.scrap, { edgeOpacity: .4, info: `<b>Scrap / trim</b><br>${m2(sc.cut.scrapArea)} m², ${kg(weight(sc.cut.scrapArea, sc.thickness, sc.density))} kg` }));
    for (const p of sc.parts) {
      const g = this.solid(p.region, COLORS.used, { info: this.partInfo(sc, p) }); g.position.z = lift;
      if (this.labelsOn) g.add(this.label(this.partText(p), p.x + p.w / 2, p.y + p.h / 2, z, 'part', Math.min(p.w * 1.2, p.h * 2.6)));
      this.root.add(g);
      if (this.linesOn) this.root.add(this.line(p.path, z, COLORS.torch, { opacity: .95 }));
    }
    if (this.dimsOn) this.root.add(this.overall(this.bb));
    this.after();
  }

  /**
   * Simulation. Time runs 0 … N+1: one unit per part (trace, then separate), one for the final result.
   * The plate shown after step k is stock − kerf swaths of the first k parts, computed by the engine.
   */
  startSimulation(sc, onStep) {
    this.setup(sc.stock, sc.thickness); this.sim = { sc, t: this.sim && this.sim.sc === sc ? this.sim.t : 0, playing: false, speed: 1, stages: [], onStep };
    this.replay = () => { const was = this.sim.playing, sp = this.sim.speed; this.startSimulation(sc, onStep); this.sim.playing = was; this.sim.speed = sp; };
    const sim = this.sim, z = this.top + .002, n = sc.order.length; sim.n = n;
    sim.parts = sc.order.map(k => {
      const p = sc.parts[k], g = this.solid(p.region, COLORS.used, { info: this.partInfo(sc, p) });
      if (this.labelsOn) g.add(this.label(this.partText(p), p.x + p.w / 2, p.y + p.h / 2, z, 'part', Math.min(p.w * 1.2, p.h * 2.6)));
      const plan = this.line(p.path, z, 0x33507a, { dashed: true, opacity: .8 }), hot = this.line(p.path, z + .001, COLORS.torch);
      const len = [0]; p.path.forEach((q, i) => i && len.push(len[i - 1] + Math.hypot(q[0] - p.path[i - 1][0], q[1] - p.path[i - 1][1])));
      this.root.add(g, plan, hot); return { p, g, plan, hot, len };
    });
    sim.final = new THREE.Group(); sc.cut.remnants.forEach((r, i) => { const id = sc.remnantIds[i] || `Leftover ${i + 1}`; sim.final.add(this.solid(r.geometry, COLORS.left)); if (this.labelsOn && r.rect) sim.final.add(this.label(`<b>${esc(id)}</b><span>${esc(r.shape)}, overall ${mm(r.bbox.w)} × ${mm(r.bbox.h)}</span>`, r.rect.x + r.rect.w / 2, r.rect.y + r.rect.h / 2, z, 'left')); if (this.dimsOn && this.edgeDimsOn) sim.final.add(this.edgeDims(r.geometry, z)); });
    if (sc.cut.scrap.length) sim.final.add(this.solid(sc.cut.scrap, COLORS.scrap, { edgeOpacity: .4 })); this.root.add(sim.final);
    const torch = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(.018, .006, .1, 20), new THREE.MeshStandardMaterial({ color: 0x24313f, metalness: .8, roughness: .3 })); body.rotation.x = Math.PI / 2; body.position.z = .065;
    const glow = new THREE.PointLight(0xff8a2a, .7, 1.2); glow.position.z = .03; const spark = new THREE.Mesh(new THREE.SphereGeometry(.009, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffc36b })); torch.add(body, glow, spark); torch.scale.setScalar(Math.max(1, this.size / 3)); this.root.add(torch); sim.torch = torch;
    if (this.dimsOn) this.root.add(this.overall(this.bb));
    this.tick = dt => { if (!sim.playing) return false; const seg = sim.parts[Math.floor(sim.t)], secs = seg ? Math.min(5, Math.max(1.6, seg.len.at(-1) / 1500)) : 1.6; this.seek(sim.t + dt * sim.speed / secs); if (sim.t >= n + 1) { sim.playing = false; onStep && onStep(sim); } return true; };
    this.after(); this.seek(sim.t);
  }
  stage(k) {
    const sim = this.sim; if (sim.stages[k]) return sim.stages[k];
    const swath = sim.parts.slice(0, k).flatMap(q => R.offset(q.p.region, sim.sc.params.kerf));
    const g = this.solid(k ? R.difference(sim.sc.stock, swath) : sim.sc.stock, COLORS.steel, { steel: true }); g.visible = false; this.root.add(g); return sim.stages[k] = g;
  }
  seek(t) {
    const sim = this.sim, n = sim.n; sim.t = t = Math.max(0, Math.min(n + 1, t));
    const i = Math.min(Math.floor(t + 1e-9), n), f = t - i, CUT = .72, up = this.lift * this.size * .45;
    const done = i < n && f >= CUT ? i + 1 : i, fin = i === n && (f > .35 || t >= n + 1);
    const cur = this.stage(done); sim.stages.forEach(s => s && (s.visible = s === cur && !fin)); sim.final.visible = fin; this.showLabels(sim.final, fin);
    sim.torch.visible = false;
    sim.parts.forEach((q, k) => {
      const cut = k < done; q.g.visible = cut; this.showLabels(q.g, cut); q.plan.visible = this.linesOn && !cut;
      let e = k < i ? 1 : cut ? (f - CUT) / (1 - CUT) : 0; e = e * e * (3 - 2 * e); q.g.position.z = e * Math.max(up, .02);
      const m = q.p.path.length;
      if (k === i && !cut && f > 0) {
        const L = q.len[m - 1] * f / CUT; let a = 1; while (a < m - 1 && q.len[a] < L) a++;
        const u = (L - q.len[a - 1]) / (q.len[a] - q.len[a - 1] || 1), P = q.p.path[a - 1], Q = q.p.path[a], x = P[0] + (Q[0] - P[0]) * u, y = P[1] + (Q[1] - P[1]) * u;
        const pos = q.hot.geometry.attributes.position; for (let j = 0; j < m; j++) { const c = j < a ? q.p.path[j] : [x, y]; pos.setXY(j, c[0] * S, c[1] * S); } pos.needsUpdate = true; q.hot.geometry.setDrawRange(0, a + 1); q.hot.visible = true;
        sim.torch.visible = true; sim.torch.position.set(x * S, y * S, this.top); 
      } else { q.hot.visible = this.linesOn && cut; if (cut) { const pos = q.hot.geometry.attributes.position; q.p.path.forEach((c, j) => pos.setXY(j, c[0] * S, c[1] * S)); pos.needsUpdate = true; q.hot.geometry.setDrawRange(0, m); } }
    });
    sim.phase = t >= n + 1 || fin ? 'Finished: blue = used, green = leftover' : i === n ? 'All parts separated' : f === 0 ? (i ? `Part ${i} of ${n} separated` : 'Original plate') : f < CUT ? `Cutting ${sim.parts[i].p.label} (part ${i + 1} of ${n})` : `Separating ${sim.parts[i].p.label}`;
    this.dirty = true; sim.onStep && sim.onStep(sim);
  }
  showLabels(g, on) { g.traverse(o => { if (o.isCSS2DObject) o.userData.off = !on; }); }
  step(d) { const s = this.sim; s.playing = false; this.seek(d > 0 ? Math.floor(s.t + 1e-6) + 1 : Math.ceil(s.t - 1e-6) - 1); }

  after() { if (!this.framed || this.framed !== JSON.stringify(this.bb)) { this.framed = JSON.stringify(this.bb); this.touched = false; this.view(this.viewName || 'iso'); } this.dirty = true; }
  view(name) {
    this.viewName = name; const s = this.size, a = this.camera.aspect, W = this.bb.w * S, H = this.bb.h * S, tan = Math.tan(this.camera.fov * Math.PI / 360);
    const fit = (w, h) => Math.max(h / 2 / tan, w / 2 / tan / a) * 1.32;
    const d = { iso: [-.32, .8, .95], top: [0, 1, .0001], bottom: [0, -1, .0001], front: [0, .06, 1], back: [0, .06, -1], left: [-1, .06, 0], right: [1, .06, 0] }[name], v = new THREE.Vector3(...d).normalize();
    const dist = { iso: fit(W * 1.02 + H * .25, H * .95 + W * .12), top: fit(W, H), bottom: fit(W, H), front: fit(W, s * .15), back: fit(W, s * .15), left: fit(H, s * .15), right: fit(H, s * .15) }[name];
    this.floor.visible = name !== 'bottom'; this.camera.near = Math.max(.004, dist / 400); this.camera.far = dist * 30; this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0); this.camera.position.copy(v.multiplyScalar(dist)); this.controls.update(); this.dirty = true;
  }
  zoom(k) { this.touched = true; this.camera.position.sub(this.controls.target).multiplyScalar(k).add(this.controls.target); this.controls.update(); this.dirty = true; }
  refresh() { if (this.replay) this.replay(); }
  /** Hide labels larger than the object they describe, and lower-priority labels that would overlap. */
  cullLabels() {
    const v = new THREE.Vector3(), H = this.el.clientHeight, W = this.el.clientWidth, taken = [], rank = l => { const c = l.element.classList; return c.contains('dim') ? 0 : c.contains('left') || c.contains('title') ? 1 : c.contains('part') ? 2 : 3; }, tan = Math.tan(this.camera.fov * Math.PI / 360);
    for (const l of [...this.labels].sort((a, b) => rank(a) - rank(b))) { let on = !l.userData.off; if (on && l.userData.span) { l.getWorldPosition(v); const px = l.userData.span * S / (2 * tan * v.distanceTo(this.camera.position)) * H; on = px > (l.element.classList.contains('edge') ? 46 : 66); }
      // An edge length hidden behind a lifted part must not look like that part's dimension.
      if (on && rank(l) === 3) { l.getWorldPosition(v); const ray = (this.ray ||= new THREE.Raycaster()), d = v.distanceTo(this.camera.position); ray.set(this.camera.position, v.clone().sub(this.camera.position).normalize()); on = !ray.intersectObjects(this.pick, false).some(i => i.distance < d - .01 && i.object.parent.visible); }
      if (on) { l.getWorldPosition(v).project(this.camera); const m = l.userData.box ||= textBox(l.element), x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, b = [x - m[0] / 2, y - m[1] / 2, x + m[0] / 2, y + m[1] / 2]; if (rank(l) && taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) on = false; else taken.push(b); }
      l.visible = on; }
  }
  hover(e) {
    if (e.buttons) { this.touched = true; this.tip.style.display = 'none'; return; }
    const r = this.renderer.domElement.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    (this.ray ||= new THREE.Raycaster()).setFromCamera(new THREE.Vector2(x / r.width * 2 - 1, 1 - y / r.height * 2), this.camera);
    const seen = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const h = this.ray.intersectObjects(this.pick, false).find(i => seen(i.object));
    if (!h) { this.tip.style.display = 'none'; return; }
    this.tip.innerHTML = h.object.userData.info; this.tip.style.display = 'block';
    this.tip.style.left = Math.min(x + 14, r.width - this.tip.offsetWidth - 6) + 'px'; this.tip.style.top = Math.min(y + 14, r.height - this.tip.offsetHeight - 6) + 'px';
  }
  async snapshot() {
    this.renderer.render(this.scene, this.camera); const src = this.renderer.domElement, c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d'); g.drawImage(src, 0, 0);
    const k = src.width / this.el.clientWidth, base = this.el.getBoundingClientRect(); g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const l of this.labels) { const e = l.element; if (!l.visible || e.style.display === 'none') continue; const b = e.getBoundingClientRect(), st = getComputedStyle(e); if (!b.width) continue; const x = (b.left - base.left) * k, y = (b.top - base.top) * k; g.fillStyle = st.backgroundColor; g.fillRect(x, y, b.width * k, b.height * k); g.fillStyle = st.color; const rows = e.children.length ? [...e.children].map(q => q.textContent) : [e.textContent]; rows.forEach((t, i) => { g.font = `${i ? 500 : 700} ${parseFloat(st.fontSize) * k * (i ? .9 : 1)}px system-ui, sans-serif`; g.fillText(t, x + b.width * k / 2, y + b.height * k * (i + .5) / rows.length); }); }
    return new Promise(ok => c.toBlob(ok, 'image/png'));
  }
}
