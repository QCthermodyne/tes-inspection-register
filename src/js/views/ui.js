/** ui.js — dialogs, messages and small shared fragments. */
import { $, esc, AppError, fdt } from '../core/util.js';
export function toast(text, kind = 'ok') {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  const m = document.createElement('div'); m.className = 'msg ' + kind; m.textContent = text; box.append(m); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => m.remove(), kind === 'bad' ? 8000 : 4500);
}
export function fail(e) { if (!(e instanceof AppError)) console.error(e); toast(e instanceof AppError ? e.message : 'Something went wrong and nothing was saved: ' + (e.message || e), 'bad'); }
/** Wrap an async handler: button is locked while it runs, errors are shown. */
export const act = f => async function (ev) { const b = ev?.currentTarget; if (b?.dataset?.busy) return; if (b?.dataset) { b.dataset.busy = 1; b.setAttribute('aria-busy', 'true'); } try { await f.call(this, ev); } catch (e) { fail(e); } finally { if (b?.dataset) { delete b.dataset.busy; b.removeAttribute('aria-busy'); } } };
export function dialog({ title, body, ok = 'OK', cancel = 'Cancel', kind = 'primary', wide, onOpen, onOk }) {
  return new Promise(res => {
    const d = document.createElement('dialog'); if (wide) d.className = 'wide';
    d.innerHTML = `<form method="dialog"><header><h2>${esc(title)}</h2></header><div class="body">${body}<div class="msg bad" data-err hidden></div></div><footer>${cancel ? `<button type="button" class="btn" data-x>${cancel}</button>` : ''}<button type="submit" class="btn ${kind}" data-ok>${ok}</button></footer></form>`;
    document.body.append(d); let out = null;
    d.addEventListener('close', () => { d.remove(); res(out); });
    $('[data-x]', d)?.addEventListener('click', () => d.close());
    $('form', d).addEventListener('submit', async e => { e.preventDefault(); const b = $('[data-ok]', d); if (b.disabled) return; b.disabled = true; try { out = onOk ? await onOk(d) : true; if (out === undefined) out = true; d.close(); } catch (x) { const m = $('[data-err]', d); m.hidden = false; m.textContent = x.message || String(x); if (!(x instanceof AppError)) console.error(x); b.disabled = false; } });
    d.showModal(); onOpen && onOpen(d);
  });
}
export const confirmBox = (title, text, ok = 'Yes', kind = 'danger') => dialog({ title, body: `<p>${esc(text)}</p>`, ok, kind });
export const askReason = (title, text, ok, kind = 'danger') => dialog({ title, body: `<p>${esc(text)}</p><label class="f"><span>Reason <i>*</i></span><input name="r" maxlength="160" required></label>`, ok, kind, onOk: d => { const v = $('[name=r]', d).value.trim(); if (!v) throw new AppError('Please enter a reason.'); return v; } });
const TONE = { Available: 'ok', Reserved: 'warn', 'Under Cutting': 'warn', 'In Cutting': 'warn', Planned: 'warn', Confirmed: 'blue', 'Partially Consumed': 'blue', Consumed: '', Scrapped: 'bad', Cancelled: '', Reversed: 'bad' };
export const pill = s => `<span class="pill ${TONE[s] ?? ''}">${esc(s === 'Planned' ? 'Planned (theoretical)' : s === 'Confirmed' ? 'Confirmed (actual)' : s)}</span>`;
export const kv = rows => `<dl class="kv">${rows.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
export const feed = (log, none = 'No activity yet.') => log.length ? `<ul class="feed">${log.map(l => `<li><b>${esc(l.type)}${l.ref ? ` <span class="muted">${esc(l.ref)}</span>` : ''}</b><time>${fdt(l.at)}</time><p>${l.jobNo ? `Job ${esc(l.jobNo)}. ` : ''}${esc(l.text)}</p></li>`).join('')}</ul>` : `<div class="empty">${none}</div>`;
export const size = r => r;
