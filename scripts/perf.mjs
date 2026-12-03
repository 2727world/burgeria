import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.goto('http://localhost:5173', { waitUntil: 'load' });
await page.evaluate(() => localStorage.setItem('burgeria.tutorial', 'done'));
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(600);
await page.click('#btn-solo');
await page.waitForTimeout(3000);

const fps = async () => page.evaluate(() => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n += 1; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(Math.round(n / ((performance.now() - t0) / 1000))); };
  requestAnimationFrame(tick);
}));

const fps3d = await fps();
const is3d = await page.evaluate(() => window.__burgeria.game.is3d());
await page.evaluate(() => { window.__burgeria.game.toggle3d(); });
await page.waitForTimeout(800);
const fps2d = await fps();
const is3dAfter = await page.evaluate(() => window.__burgeria.game.use3d);
await page.screenshot({ path: 'shots/53-2d-fallback.png' });
console.log(JSON.stringify({ is3d, fps3d, is3dAfter, fps2d, errs }));
await browser.close();
