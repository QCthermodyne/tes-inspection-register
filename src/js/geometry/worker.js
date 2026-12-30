/** Web Worker: heavy nesting off the main thread. */
import { nest } from './nesting.js';
self.onmessage = e => {
  const { id, stock, comps, params, opts } = e.data;
  try {
    const result = nest(stock, comps, params, { ...opts, onProgress: p => self.postMessage({ id, progress: p }) });
    self.postMessage({ id, result });
  } catch (err) { self.postMessage({ id, error: err.message || String(err) }); }
};
