/** backup.js — JSON backup (including attached files) and validated restore. */
import { state, getFile, replaceAll, DEFAULT_SETTINGS } from '../core/store.js';
import { AppError, download, today, slug, uid } from '../core/util.js';
const FORMAT = 'steel-plate-manager-backup';
const toB64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(b); });
const fromB64 = (s, t) => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: t }); };

export async function makeBackup(withFiles = true) {
  const files = [];
  if (withFiles) for (const d of state.docs) { const b = await getFile(d.id); if (b) files.push({ id: d.id, type: b.type, data: await toB64(b) }); }
  return { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), plates: state.plates, remnants: state.remnants, jobs: state.jobs, docs: withFiles ? state.docs : [], log: state.log, settings: state.settings, counters: state.counters, files };
}
export async function saveBackup(withFiles) { const b = await makeBackup(withFiles); download(`${slug(state.settings.company.name)}_plate_backup_${today()}.json`, new Blob([JSON.stringify(b)], { type: 'application/json' })); }
export function readBackup(txt) {
  let b; try { b = JSON.parse(txt); } catch { throw new AppError('This is not a readable JSON file.'); }
  if (b.format !== FORMAT || b.version !== 1) throw new AppError('This file is not a backup from this application.');
  for (const k of ['plates', 'remnants', 'jobs', 'docs', 'log', 'files']) if (!Array.isArray(b[k]) || b[k].some(r => !r || typeof r.id !== 'string')) throw new AppError(`Backup is damaged: "${k}" is not valid.`);
  const P = new Set(b.plates.map(p => p.id)), M = new Set(b.remnants.map(r => r.id));
  if (b.plates.some(p => !(p.length > 0 && p.width > 0 && p.thickness > 0 && p.density > 0 && p.heatNo && p.plateNo))) throw new AppError('Backup is damaged: a plate has missing dimensions or identity.');
  for (const r of b.remnants) if (!P.has(r.plateId) || !Array.isArray(r.geometry)) throw new AppError(`Backup is damaged: leftover ${r.id} has lost its plate or geometry.`);
  for (const j of b.jobs) if (!P.has(j.plateId) || (j.status === 'Confirmed' && j.result.remnantIds.some(i => !M.has(i)))) throw new AppError(`Backup is damaged: cutting record ${j.id} is incomplete.`);
  return b;
}
export async function restore(b) {
  const files = b.files.map(f => ({ id: f.id, blob: fromB64(f.data, f.type) }));
  const log = [...b.log, { id: uid(), at: new Date().toISOString(), seq: 0, type: 'Backup restored', ref: '', text: `Backup of ${b.exportedAt}` }];
  await replaceAll({ plates: b.plates, remnants: b.remnants, jobs: b.jobs, docs: b.docs, log, files, meta: [{ ...DEFAULT_SETTINGS, ...b.settings, id: 'settings' }, { ...b.counters, id: 'counters' }] });
}
export const clearAll = () => replaceAll({ meta: [state.settings], log: [{ id: uid(), at: new Date().toISOString(), seq: 0, type: 'All records cleared', ref: '', text: 'Plates, cutting records, leftovers and documents were erased' }] });
