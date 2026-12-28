'use strict';
// Phase 8: the one gate in front of the native document core for calls that come from the renderer.
// The page may report events and read status, and the security state is saved and restored by the main process itself (sec-native.js),
// so the page gets no export/import/pin/floor either.
const BLOCKED = new Set(['sec_reset', 'sec_rules_rollback', 'sec_pin', 'sec_import', 'sec_export', 'sec_floor', 'bg_reset']);   // the engine's own page gate (li-security::gate) refuses the same; this is the second line
const MAX_SEC = 64 * 1024;   // security and background requests are small; larger ones are never legitimate
function trustedSender(e) { try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^(app|file):/i.test(e.senderFrame.url); } catch (x) { return false; } }
// returns null when the call may go on, otherwise the JSON reply to give back
function refuse(e, json) {
  if (!trustedSender(e)) return JSON.stringify({ ok: false, error: 'untrusted-sender' });
  let op; try { op = JSON.parse(json).op; } catch (x) { return JSON.stringify({ ok: false, error: 'bad-request' }); }
  if (/^(sec|bg)_/.test(op) && String(json).length > MAX_SEC) return JSON.stringify({ ok: false, error: 'too-large' });
  if (BLOCKED.has(op)) return JSON.stringify({ ok: false, error: 'op-not-allowed' });
  return null;
}
// Every channel of the main process (not only licore:doc) answers the app's own top frame only: a frame or window that is not the main frame of the app window gets nothing
// (invoke: a refusal, send/sendSync: dropped with an empty returnValue). Must run before the first ipcMain.handle/on.
function guardAll(ipc) {
  const h = ipc.handle.bind(ipc), o = ipc.on.bind(ipc);
  ipc.handle = (ch, fn) => h(ch, (e, ...a) => { if (!trustedSender(e)) throw new Error('untrusted-sender'); return fn(e, ...a); });
  ipc.on = (ch, fn) => o(ch, (e, ...a) => { if (!trustedSender(e)) { try { e.returnValue = null; } catch (x) { } return; } return fn(e, ...a); });
}
// permission requests (notifications, fullscreen, clipboard write) are granted only to the app's own main frame
function trustedPermission(wc, details) { try { return /^app:/i.test(String(details && details.requestingUrl || wc.getURL())) && (!details || details.isMainFrame !== false); } catch (x) { return false; } }
module.exports = { refuse, BLOCKED, trustedSender, guardAll, trustedPermission };
