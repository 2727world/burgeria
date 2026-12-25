/** Two independent browser sessions race one course at real speed. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base=process.argv[2]||'http://localhost:5173';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'请使用独立本地服务器');
const browser=await chromium.launch({args:['--disable-background-timer-throttling','--disable-renderer-backgrounding',
  process.env.GPU?'--enable-unsafe-swiftshader':'--disable-webgl']});
const errors=[];
const open=async(name,width,height)=>{
  const p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{
    if(r.method()==='POST'&&r.url().endsWith('/api/voyage')) errors.push('双人赛不得写入单人榜');
  });
  await p.goto(base);
  await p.locator('#player-name').fill(name);
  await p.click('#btn-voyage');
  return p;
};
try {
  const [a,b]=await Promise.all([open('海风',1280,760),open('晚霞',390,844)]);
  const both=[a,b];
  const stats=async()=> (await (await a.request.get(base+'/api/stats')).json()).matches;
  const before=await stats();
  const begin=async()=>{
    await Promise.all(both.map(p=>p.click('#v-duo')));
    await a.click('#v-ok');
    await a.waitForSelector('#v-number');
    await b.fill('#v-code',await a.textContent('#v-number'));
    await b.click('#v-join button');
    await Promise.all(both.map(p=>p.waitForFunction(()=>window.__burgeria.voyage.phase==='race')));
  };
  await a.click('[data-gear="2"]');
  await begin();
  const setup=await Promise.all(both.map(p=>p.evaluate(()=>{
    const v=window.__burgeria.voyage;
    return [v.live.opponent,v.game.id,v.game.gear,v.live.side];
  })));
  assert.deepEqual(setup,[['晚霞',0,2,0],['海风',0,2,1]]);
  // Play the same line on both boats, but only the host spends energy.
  // Time, physics and all server packets run at their normal rate.
  await Promise.all(both.map((p,side)=>p.evaluate(side=>{
    const v=window.__burgeria.voyage;
    window.raceTimer=setInterval(()=>{
      if(v.phase!=='race') return clearInterval(window.raceTimer);
      const g=v.game, gate=g.gates[g.index];
      if(!gate || gate.at-g.time>690) return;
      const key=code=>window.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
      if(!side && g.energy===100&&!g.active) key('Space');
      if(g.lane!==gate.lane) key('Digit'+(gate.lane+1));
    },50);
  },side)));
  await Promise.all(both.map(p=>p.waitForFunction(()=>window.__burgeria.voyage.live.rival.score>0)));
  await b.waitForFunction(()=>window.__burgeria.voyage.game.time>7050);
  if(process.env.SHOTS) await Promise.all(both.map((p,i)=>p.screenshot({path:'shots/duo-'+i+'.jpg',quality:92})));
  await Promise.all(both.map(p=>p.waitForFunction(()=>window.__burgeria.voyage.phase==='duoEnd',null,{timeout:30000})));
  const summaries=await Promise.all(both.map(p=>p.evaluate(()=>({
    title:document.getElementById('v-title').textContent,
    scores:[...document.querySelectorAll('.duo-result b')].map(el=>el.textContent),
    stars:window.__burgeria.voyage.total,
  }))));
  console.log(summaries);
  assert.equal(summaries[0].title,'快送冠军！');
  assert.equal(summaries[1].title,'再战一局？');
  assert.deepEqual(summaries[0].scores,[...summaries[1].scores].reverse());
  assert(summaries.every(s=>s.stars===0&&s.scores.every(row=>row.startsWith('3 单'))));
  await Promise.all(both.map(p=>p.click('#v-return')));
  assert.equal(await stats(),before+1);
  await begin();
  await a.keyboard.press('Escape');
  await a.keyboard.press('Escape');
  await b.waitForFunction(()=>window.__burgeria.voyage.phase==='duoEnd');
  assert.match(await b.textContent('#v-note'),/退出/);
  assert.equal(await stats(),before+1);
  assert.deepEqual(errors,[]);
  console.log('✓ 真实倒计时、双端 WebSocket 换道和同步、胜负一致、独立榜单、断开和一次性入库');
} catch (err) {
  console.error(errors);
  for(const ctx of browser.contexts()) for(const p of ctx.pages()) {
    console.error(await p.evaluate(()=>[
      window.__burgeria?.voyage?.phase,document.getElementById('v-title')?.textContent,
      document.getElementById('v-note')?.textContent,
    ]));
  }
  throw err;
} finally {await browser.close();}
