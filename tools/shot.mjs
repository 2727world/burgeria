/**
 * 单张截图：node tools/shot.mjs <scene> [outfile]
 *   scene: menu | lobby3d | lobby | kitchen
 * 用来改完 3D 场景后立刻看效果，不用等整套配图重出。
 */
import { chromium } from 'playwright';

const scene = process.argv[2] || 'lobby3d';
const out = process.argv[3] || `tmp/${scene}.jpg`;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.text().slice(0, 200)); });

await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });
await page.evaluate(() => {
  localStorage.setItem('burgeria.tutorial', 'done');
  localStorage.setItem('burgeria.quality', '1');
  localStorage.removeItem('burgeria.save');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

if (scene === 'menu') {
  await page.waitForTimeout(1600);
} else {
  await page.evaluate(() => {
    const btn = document.querySelector('#btn-solo');
    btn?.click();
  });
  await page.waitForTimeout(1500);
  if (scene === 'lobby3d' || scene === 'kitchen') {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3D');
      b?.click();
    });
    await page.waitForTimeout(2200);
    await page.evaluate(() => document.querySelector('#toast')?.classList.remove('is-on'));
// 画布上的提示条也一并收掉，否则截图里总挂着一行「今日目标」
await page.evaluate(() => { const g = window.__burgeria?.game; if (g) { g.hint = ''; g.hintLife = 0; } });
    await page.waitForTimeout(300);
  }
  if (scene === 'kitchen') {
    // 厨房是画布上的大按钮，不是 DOM，直接调 game.setView
    await page.evaluate(() => window.__burgeria.game.setView('kitchen'));
    await page.waitForTimeout(1600);
  }
  await page.evaluate(() => document.querySelector('#toast')?.classList.remove('is-on'));
  await page.waitForTimeout(200);
}

await page.locator('#stage').screenshot({ path: out, type: 'jpeg', quality: 92 });
const info = await page.evaluate(() => ({
  hasKitchen: !!(window.__burgeria?.game?.scene3d?.kitchen),
  fps: document.querySelector('#fps')?.textContent || '',
}));
console.log(scene, '->', out, JSON.stringify(info));
await browser.close();
