/** Runs nesting in a Web Worker, falling back to the main thread where workers are blocked. */
import { nest } from './nesting.js';
let worker = null, dead = false, seq = 0;
const jobs = new Map();
function start() {
  if (worker || dead) return;
  try {
    const src = globalThis.__NEST_WORKER_SRC__; // set only in the single-file build
    worker = src ? new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
      : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const j = jobs.get(data.id); if (!j) return;
      if (data.progress != null) return j.onProgress && j.onProgress(data.progress);
      jobs.delete(data.id);
      data.error ? j.reject(new Error(data.error)) : j.resolve(data.result);
    };
    worker.onerror = () => { dead = true; worker = null; for (const [id, j] of jobs) { jobs.delete(id); local(j); } };
  } catch { dead = true; worker = null; }
}
const local = j => setTimeout(() => { try { j.resolve(nest(j.stock, j.comps, j.params, j.opts)); } catch (e) { j.reject(e); } }, 20);
export function nestAsync(stock, comps, params, { onProgress, ...opts } = {}) {
  start();
  return new Promise((resolve, reject) => {
    const j = { stock, comps, params, opts, resolve, reject, onProgress };
    if (!worker) return local(j);
    const id = ++seq; jobs.set(id, j);
    worker.postMessage({ id, stock, comps, params, opts });
  });
}
