/** store.js — in-memory view of the database + atomic commits + change events. */
import { IndexedDbAdapter, MemoryAdapter } from './db.js';
import { uid } from './util.js';

export const DEFAULT_SETTINGS = {
  id: 'settings',
  company: { name: 'Thermodyne Engineering Systems', address: '', department: 'Plate Store & Cutting Section', logo: '' },
  grades: [
    { name: 'SA 516 Gr. 70', density: 7850 }, { name: 'SA 516 Gr. 60', density: 7850 },
    { name: 'SA 387 Gr. 11', density: 7850 }, { name: 'SA 240 SS 304', density: 8000 }
  ],
  cutting: { kerf: 3, clearance: 10, partGap: 0, minWidth: 100, minLength: 200, trimSlivers: true, fill: 'auto', torch: 'cw' }
};
let adapter = null, bc = null;
const listeners = new Set();
export const state = { plates: [], remnants: [], jobs: [], docs: [], log: [], settings: structuredClone(DEFAULT_SETTINGS), counters: { id: 'counters' } };
export const storage = () => ({ kind: adapter.kind, volatile: !!adapter.volatile });

export async function initStore() {
  try { adapter = new IndexedDbAdapter(); await adapter.open(); }
  catch (e) { console.warn('IndexedDB unavailable', e); adapter = new MemoryAdapter(); await adapter.open(); }
  await reload();
  try { navigator.storage?.persist?.(); } catch {}
  try { bc = new BroadcastChannel('steel-plate-manager'); bc.onmessage = async () => { await reload(); emit(); }; } catch {}
}
export async function reload() {
  const d = await adapter.loadAll();
  for (const k of ['plates', 'remnants', 'jobs', 'docs', 'log']) state[k] = d[k];
  const s = d.meta.find(m => m.id === 'settings');
  state.settings = s ? { ...structuredClone(DEFAULT_SETTINGS), ...s, company: { ...DEFAULT_SETTINGS.company, ...s.company }, cutting: { ...DEFAULT_SETTINGS.cutting, ...s.cutting } } : structuredClone(DEFAULT_SETTINGS);
  state.counters = d.meta.find(m => m.id === 'counters') || { id: 'counters' };
  sort();
}
const sort = () => { state.plates.sort(byId); state.remnants.sort(byId); state.jobs.sort(byId); state.log.sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq); };
const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
export const onChange = f => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach(f => f());

/**
 * Commit a change. `ids` reserves new record numbers inside the same transaction, `log` writes history.
 * Memory is updated only after the database confirms the write.
 */
export async function commit({ put = {}, del = {}, counters, log }) {
  const p = Object.fromEntries(Object.entries(put).map(([k, v]) => [k, [...v]]));
  p.meta = p.meta || [];
  const c = { ...(counters || state.counters) };
  if (log) { c.log = (c.log || 0) + 1; p.log = [...(Array.isArray(log) ? log : [log]).map((l, i) => ({ id: uid(), at: new Date().toISOString(), seq: c.log * 100 + i, ...l }))]; }
  p.meta.push(c);
  await adapter.commit({ put: p, del });
  for (const k of ['plates', 'remnants', 'jobs', 'docs', 'log']) {
    if (del[k]) state[k] = state[k].filter(r => !del[k].includes(r.id));
    if (p[k]) { const m = new Map(state[k].map(r => [r.id, r])); p[k].forEach(r => m.set(r.id, r)); state[k] = [...m.values()]; }
  }
  const s = p.meta.find(m => m.id === 'settings'); if (s) state.settings = s;
  state.counters = c; sort(); bc?.postMessage('changed'); emit();
}
export function nextId(prefix, counters) {
  const y = new Date().getFullYear(), k = `${prefix}-${y}`;
  counters[k] = (counters[k] || 0) + 1;
  return `${k}-${String(counters[k]).padStart(4, '0')}`;
}
export const getFile = id => adapter.getFile(id);
export async function replaceAll(put) { await adapter.commit({ put, clear: true }); await reload(); bc?.postMessage('changed'); emit(); }
