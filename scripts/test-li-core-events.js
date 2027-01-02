/* LiCore.selfTest must deliver every progress event even when the call's reply overtakes them (Electron sends events and the invoke reply on different paths).
   The fake desktop bridge below is adversarial: the reply is sent immediately, events arrive later and at random delays (but in order among themselves). */
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../web-src/li-core.js', 'utf8'); let bad = 0;
(async () => {
  for (let run = 0; run < 200; run++) {
    const listeners = [], jitter = () => Math.floor(Math.random() * 25);
    const win = { liDesk: { core: {
      onProgress: cb => { listeners.push(cb); return () => listeners.splice(listeners.indexOf(cb), 1); },
      selfTest: arg => { let t = 0; for (let i = 1; i <= arg.steps + 1; i++) { t += jitter() + 1; const m = { id: arg.id, step: Math.min(i, arg.steps), total: arg.steps, state: i <= arg.steps ? 'running' : 'done' }; setTimeout(() => listeners.slice().forEach(l => l(m)), t + 5); } return Promise.resolve({ state: 'done' }); },
    } }, setTimeout, clearTimeout, Promise, Date };
    win.window = win; vm.createContext(win); vm.runInContext(src, win);
    const seen = []; const st = await win.LiCore.selfTest({ steps: 3, stepMs: 40 }, e => seen.push(e.state));
    if (st !== 'done' || seen.filter(x => x === 'running').length !== 3 || seen[seen.length - 1] !== 'done') { bad++; if (bad < 4) console.log('FAIL run', run, st, seen.join()); }
  }
  console.log(bad ? 'FAILED ' + bad + '/200' : 'ok   200/200 runs: all 3 running events + final event delivered although the reply came first'); process.exit(bad ? 1 : 0);
})();
