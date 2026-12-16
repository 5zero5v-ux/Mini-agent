// Buduje model/marek.glb: node narzedzia/marek3d/generuj.js (wymaga Playwright z Chromium).
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { js: 'text/javascript', html: 'text/html', json: 'application/json', png: 'image/png', jpg: 'image/jpeg' };

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.on('console', (m) => console.log('[strona]', m.text()));
  page.on('pageerror', (e) => console.error('[błąd]', e.message));
  await page.route('http://gen.local/**', (r) => {
    const p = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
    if (!fs.existsSync(p)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, body: fs.readFileSync(p), contentType: TYPES[p.split('.').pop()] || 'application/octet-stream' });
  });
  await page.goto(`http://gen.local/narzedzia/marek3d/generuj${process.env.GENERATOR ? '_' + process.env.GENERATOR : ''}.html${process.env.PARAMS ? '?' + process.env.PARAMS : ''}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  console.log('pokrycie tekstur:', JSON.stringify(await page.evaluate(() => window.__stats)));
  if (process.env.DEBUG) {
    const t = await page.evaluate(() => Object.fromEntries(Object.entries(window.__tex).map(([k, c]) => [k, c.toDataURL('image/jpeg', 0.8)])));
    for (const [k, v] of Object.entries(t)) fs.writeFileSync(path.join(process.env.DEBUG, `tex_${k}.jpg`), Buffer.from(v.split(',')[1], 'base64'));
  }
  const b64 = await page.evaluate(() => window.exportGLB());
  const out = process.env.OUT || path.join(ROOT, 'model', 'marek.glb');
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(`zapisano ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
  await browser.close();
})();
