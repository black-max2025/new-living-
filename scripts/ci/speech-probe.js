// diagnosis only: does system speech (Windows voices through the browser engine) start, and if not, with which error?
const { chromium } = require('playwright');
(async () => {
  const br = await chromium.launch({ headless: false, args: ['--autoplay-policy=no-user-gesture-required'] }); const pg = await br.newPage(); await pg.goto('about:blank');
  const r = await pg.evaluate(async () => { await new Promise((r) => setTimeout(r, 1500)); const v = speechSynthesis.getVoices(); const o = { count: v.length, voices: v.map((x) => x.name + '|' + x.lang).slice(0, 10), ev: [] };
    await new Promise((res) => { const u = new SpeechSynthesisUtterance('This is a speech output test. The quick brown fox jumps over the lazy dog.'); u.onstart = () => o.ev.push('start'); u.onend = () => { o.ev.push('end'); res(); }; u.onerror = (e) => { o.ev.push('error:' + e.error); res(); }; speechSynthesis.speak(u); setTimeout(() => { o.speakingAt2s = speechSynthesis.speaking; }, 2000); setTimeout(res, 12000); }); return o; });
  console.log('SPEECH ' + JSON.stringify(r)); await br.close();
})();
