'use strict';
// Phase 8: the one gate in front of the native document core for calls that come from the renderer.
// The page may report events and read status, and it needs sec_export/sec_import to keep the security state between runs (the rules inside are re-verified
// against the pinned keys on import); it may never wipe or downgrade protection: reset, rule rollback and the test-only background reset stay closed.
const BLOCKED = new Set(['sec_reset', 'sec_rules_rollback', 'bg_reset']);
function trustedSender(e) { try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^(app|file):/i.test(e.senderFrame.url); } catch (x) { return false; } }
// returns null when the call may go on, otherwise the JSON reply to give back
function refuse(e, json) {
  if (!trustedSender(e)) return JSON.stringify({ ok: false, error: 'untrusted-sender' });
  let op; try { op = JSON.parse(json).op; } catch (x) { return JSON.stringify({ ok: false, error: 'bad-request' }); }
  if (BLOCKED.has(op)) return JSON.stringify({ ok: false, error: 'op-not-allowed' });
  return null;
}
module.exports = { refuse, BLOCKED, trustedSender };
