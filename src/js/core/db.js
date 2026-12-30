/**
 * db.js — storage adapter (IndexedDB).
 *
 * The rest of the application only uses the four methods of this class:
 *    open()                      → prepare storage
 *    loadAll()                   → { plates, remnants, jobs, docs, log, meta }
 *    commit({ put, del, clear }) → write everything in ONE atomic transaction
 *    getFile(id)                 → Blob of an attached document
 * To move to a shared cloud database later, write another class with the same four methods
 * and swap it in js/core/store.js. No screen or calculation needs to change.
 */
export const STORES = ['plates', 'remnants', 'jobs', 'docs', 'log', 'meta', 'files'];
const NAME = 'steel-plate-manager', VERSION = 1;

export class IndexedDbAdapter {
  kind = 'IndexedDB (this browser only)';
  async open() {
    this.db = await new Promise((ok, no) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      r.onblocked = () => no(new Error('Close other tabs of this application and reload.'));
    });
    this.db.onversionchange = () => this.db.close();
  }
  async loadAll() {
    const names = STORES.filter(s => s !== 'files');
    const t = this.db.transaction(names, 'readonly');
    const got = await Promise.all(names.map(s => new Promise((ok, no) => { const r = t.objectStore(s).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); })));
    return Object.fromEntries(names.map((n, i) => [n, got[i]]));
  }
  commit({ put = {}, del = {}, clear = false }) {
    return new Promise((ok, no) => {
      const t = this.db.transaction(STORES, 'readwrite', { durability: 'strict' });
      t.oncomplete = () => ok(); t.onabort = () => no(t.error || new Error('Transaction aborted')); t.onerror = () => {};
      try {
        if (clear) for (const s of STORES) t.objectStore(s).clear();
        for (const [s, ids] of Object.entries(del)) for (const id of ids) t.objectStore(s).delete(id);
        for (const [s, rows] of Object.entries(put)) for (const r of rows) t.objectStore(s).put(r);
      } catch (e) { t.abort(); no(e); }
    });
  }
  getFile(id) { return new Promise((ok, no) => { const r = this.db.transaction('files').objectStore('files').get(id); r.onsuccess = () => ok(r.result && r.result.blob); r.onerror = () => no(r.error); }); }
}

/** Used only when the browser blocks IndexedDB (some previews / private modes). Nothing is kept. */
export class MemoryAdapter {
  kind = 'Temporary memory (NOT saved)'; volatile = true; d = Object.fromEntries(STORES.map(s => [s, new Map()]));
  async open() {}
  async loadAll() { return Object.fromEntries(STORES.filter(s => s !== 'files').map(s => [s, [...this.d[s].values()]])); }
  async commit({ put = {}, del = {}, clear }) {
    if (clear) for (const s of STORES) this.d[s].clear();
    for (const [s, ids] of Object.entries(del)) ids.forEach(i => this.d[s].delete(i));
    for (const [s, rows] of Object.entries(put)) rows.forEach(r => this.d[s].set(r.id, r));
  }
  async getFile(id) { return this.d.files.get(id)?.blob; }
}
