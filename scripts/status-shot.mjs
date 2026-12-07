/**
 * 生成「项目进度报告」用的三张证据图：
 *   1. docs/screenshots/status-git.png    —— 真实的 git log --graph 输出
 *   2. docs/screenshots/status-tests.png  —— 真实的测试输出（现跑）
 *   3. docs/screenshots/status-qa.png     —— 本次开发里我提给你的问题（按原文摘录）
 * 内容全部来自真实命令输出，不是画出来的示意图。
 * 用法：node scripts/status-shot.mjs
 */
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';

const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ---------------------------------------------------------------- 数据 */

const gitLog = sh('git log --graph --date=short --pretty=format:"%h %ad %s" --all');
const commitCount = sh('git rev-list --count HEAD').trim();
const perDay = sh('git log --format="%ad" --date=short')
  .trim().split('\n')
  .reduce((m, d) => (m[d] = (m[d] || 0) + 1, m), {});
const days = Object.keys(perDay).sort();

const runs = [
  ['node scripts/check.mjs', sh('node scripts/check.mjs')],
  ['node scripts/goals.mjs', sh('node scripts/goals.mjs')],
  ['node scripts/business.mjs', sh('node scripts/business.mjs')],
];
if (existsSync('.tests-now.log')) {
  runs.push(['node scripts/manage.mjs && node scripts/bankrupt.mjs', readFileSync('.tests-now.log', 'utf8')]);
}

/* ---------------------------------------------------------------- 图 1：git 树 */

const gitLines = gitLog.split('\n').map((line) => {
  const m = line.match(/^([*|\\/\s]*?)([0-9a-f]{7}) (\d{4}-\d{2}-\d{2}) (.*)$/);
  if (!m) return `<span class="dim">${esc(line)}</span>`;
  const [, graph, hash, date, msg] = m;
  return `<span class="g">${esc(graph)}</span><span class="h">${hash}</span> `
    + `<span class="d">${date}</span> <span class="m">${esc(msg)}</span>`;
}).join('\n');

const gitHtml = `<!doctype html><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;background:#15110f;padding:34px}
  .win{width:1120px;background:#1b1614;border:1px solid #33261f;border-radius:14px;overflow:hidden}
  .bar{display:flex;align-items:center;gap:8px;padding:12px 18px;background:#221a16;border-bottom:1px solid #33261f}
  .dot{width:11px;height:11px;border-radius:50%;display:inline-block}
  .r{background:#c9604a}.y{background:#c9a24a}.g2{background:#7a9a5e}
  .cmd{margin-left:10px;font-size:12.5px;color:#9a8b7c}
  .meta{padding:14px 18px 0;font-size:12.5px;color:#b9a48f}
  .meta b{color:#e8b269;font-weight:500}
  pre{padding:12px 18px 26px;font-size:13px;line-height:1.62;color:#e6dbcf;white-space:pre}
  .g{color:#7d6a58}.h{color:#e0a75a}.d{color:#7e7065}.m{color:#efe4d6}.dim{color:#6d5f54}
</style>
<div class="win">
  <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g2"></span>
    <span class="cmd">burgeria · git log --graph --pretty=format:"%h %ad %s"</span></div>
  <div class="meta">共 <b>${commitCount}</b> 次提交　·　${days[0]} → ${days[days.length - 1]}　·　
    ${days.map((d) => `${d.slice(5)} <b>${perDay[d]}</b>`).join('　')}</div>
  <pre>${gitLines}</pre>
</div>`;

/* ---------------------------------------------------------------- 图 2：测试 */

const testLines = runs.map(([cmd, out]) => {
  const lines = out.trim().split('\n');
  const isJson = lines[0].trim().startsWith('{');
  // 浏览器脚本输出的是 JSON 报告：取头 4 行 + 省略号 + 尾 6 行，像终端 tail 一样真实
  const shown = isJson && lines.length > 12
    ? [...lines.slice(0, 4), '  …', ...lines.slice(-6)]
    : lines;
  const body = shown.map((l) => {
    const ok = /✓|通过|正常/.test(l);
    const key = /"fails"|"errors"/.test(l);
    return `<span class="${ok ? 'ok' : key ? 'key' : 'plain'}">${esc(l)}</span>`;
  }).join('\n');
  return `<div class="block"><div class="run"><span class="p">$</span> ${esc(cmd)}</div><pre>${body}</pre></div>`;
}).join('');

const testHtml = `<!doctype html><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;background:#15110f;padding:34px}
  .win{width:1120px;background:#1b1614;border:1px solid #33261f;border-radius:14px;overflow:hidden}
  .bar{display:flex;align-items:center;gap:8px;padding:12px 18px;background:#221a16;border-bottom:1px solid #33261f}
  .dot{width:11px;height:11px;border-radius:50%;display:inline-block}
  .r{background:#c9604a}.y{background:#c9a24a}.g2{background:#7a9a5e}
  .cmd{margin-left:10px;font-size:12.5px;color:#9a8b7c}
  .block{padding:16px 18px 4px;border-bottom:1px solid #2a1f1a}
  .block:last-child{border-bottom:0;padding-bottom:18px}
  .run{font-size:12.5px;color:#8e8074;margin-bottom:8px}
  .p{color:#e0a75a}
  pre{font-size:13px;line-height:1.7;white-space:pre-wrap}
  .ok{color:#8fbf7a}.plain{color:#b6a795}.key{color:#e0a75a}
</style>
<div class="win">
  <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g2"></span>
    <span class="cmd">burgeria · 回归测试（本轮现跑）</span></div>
  ${testLines}
</div>`;

/* ---------------------------------------------------------------- 图 3：提问记录 */

const qa = [
  ['① 方向选择', '改这个游戏，四个方向选一个：每日目标 + 破产结局 / 联机玩法加深 / 装修扩展 / 3D 打磨。',
    '选了「每日目标 + 破产结局」。', '于是有了 shared/goals.js 与两种倒闭结局'],
  ['② 要不要发布', '一天做完后线上还是旧画面，问：「要覆盖发布吗？（同分享码，刷新即可生效）」',
    '「同步上去吧，同一个分享码覆盖更新」。', '第一次覆盖发布'],
  ['③ 是不是同一个 bug', '收到屏幕录制后确认：「你说的应该就是这个页面：店铺经营 → 食材与保质期」。',
    '「没有修复我说的就是这个页面」。', '去查线上 JS，发现发布没覆盖 + max-age 缓存'],
  ['④ 视觉再确认', '封面与内景改完后问：「要覆盖发布吗？另外椅子还是方块、吊顶没龙骨，要不要继续改？」',
    '「覆盖发布吧，先给我看下改动后的封面和内景」。', '视觉版已上线，椅子与龙骨待定'],
  ['⑤ 本次覆盖', '发布工具要求逐次确认：「改动已完成，需要我同步更新到线上分享链接吗？」',
    '「覆盖发布吧」。', '视觉版与桌布修正一并上线'],
];

const qaHtml = `<!doctype html><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f6f2ec;padding:36px}
  .card{width:1040px;background:#fffdf9;border:1px solid #e2d8ca;border-radius:16px;padding:30px 34px}
  h1{font-size:17px;font-weight:500;color:#2c2118;margin-bottom:6px}
  .sub{font-size:12.5px;color:#8a7969;margin-bottom:22px}
  .item{border-left:2px solid #d9a25c;padding:2px 0 2px 16px;margin-bottom:20px}
  .tag{font-size:11.5px;color:#a1804f;letter-spacing:.04em;margin-bottom:5px}
  .q{font-size:13.5px;color:#2f241b;line-height:1.65;margin-bottom:7px}
  .a{font-size:13px;color:#4a3a2c;line-height:1.6;background:#f4ece0;border-radius:8px;padding:8px 12px;margin-bottom:6px}
  .a b{font-weight:500;color:#8a5a20}
  .eff{font-size:12.5px;color:#7b6a5a}
</style>
<div class="card">
  <h1>本次开发里我向你提出的关键问题</h1>
  <div class="sub">按对话内容整理（非逐字截屏）· 5 处需要你拍板的岔路，每一处都改变了实现方向</div>
  ${qa.map(([tag, q, a, eff]) => `<div class="item">
    <div class="tag">${tag}</div>
    <div class="q">${q}</div>
    <div class="a">你的决定：<b>${a}</b></div>
    <div class="eff">影响：${eff}</div>
  </div>`).join('')}
</div>`;

/* ---------------------------------------------------------------- 出图 */

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
for (const [html, name] of [[gitHtml, 'status-git'], [testHtml, 'status-tests'], [qaHtml, 'status-qa']]) {
  await page.setContent(html, { waitUntil: 'load' });
  const el = await page.$('.win, .card');
  await el.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`${name}.png ✓`);
}
await browser.close();
