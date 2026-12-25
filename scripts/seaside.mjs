/** Browser regression for real pointer targets, saved shifts and daily scoring. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base=process.argv[2]||'http://localhost:5173';
const browser=await chromium.launch({args:['--disable-webgl']});
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
const errors=[];
page.setDefaultTimeout(12000);
page.on('pageerror',err=>errors.push(err.message));
page.on('response',r=>{if(r.status()>=400) errors.push(r.status()+' '+r.url());});

const ready=fn=>page.waitForFunction(fn);
const snap=async name=>{
  if(process.env.SHOTS) {
    await page.waitForTimeout(300);
    await page.screenshot({path:'shots/'+name+'.png'});
  }
};
const step=async seconds=>page.evaluate(seconds=>{
  const g=window.__burgeria.game;
  const update=window.advanceLesson || g.update.bind(g);
  while(seconds>0 && g.running) { update(Math.min(seconds,.05)); seconds-=.05; }
},seconds);

async function position(id,index) {
  const args={id,index};
  await page.waitForFunction(({id,index})=>window.__burgeria.game.hits.some(
    h=>h.id===id && (index===undefined||h.index===index)),args);
  return page.evaluate(({id,index})=>{
    const g=window.__burgeria.game;
    const spot=g.hits.slice().reverse().find(h=>h.id===id && (index===undefined||h.index===index));
    const r=document.querySelector('#gl').getBoundingClientRect();
    const {W,H}=g.phone||{W:1280,H:760};
    return [r.left+(spot.x+spot.w/2)/W*r.width,r.top+(spot.y+spot.h/2)/H*r.height];
  },args);
}

async function press(id,index) {
  const [x,y]=await position(id,index);
  assert(x>0 && y>0 && x<page.viewportSize().width && y<page.viewportSize().height,id+' outside the viewport');
  await page.touchscreen.tap(x,y);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
}

async function give() {
  await press('serve');
  await ready(()=>window.__burgeria.game.serving);
  const id=await page.evaluate(()=>window.__burgeria.game.serving.customerId);
  await snap('report-deliver');
  await press('r:hand:'+id);
  await page.locator('#screen-practiced.is-active').waitFor();
  const label=await page.textContent('#practice-score');
  assert(parseInt(label)>=90,label);
  assert(!/undefined|NaN/.test(await page.textContent('#practice-stats')));
  await snap('report-grade');
}

async function solo() {
  await page.click('#btn-solo');
  await snap('report-tutorial');
  await page.click('#btn-tutorial-ok');
  await ready(()=>window.__burgeria.game.running && document.body.classList.contains('no-gl'));
  assert(await page.locator('.fallback-scene').isVisible());
  await step(14);
  await ready(()=>window.__burgeria.game.activeOrder);
  await snap('report-portrait-lobby');
  await press('r:shop');
  await press('r:buy:plaid');
  await press('r:shop');
  await press('r:cook');
  await press('grill',2);
  await step(1.5);
  await press('shelf:cheese');
  await press('quit');
  await page.locator('#btn-continue').waitFor();
  await snap('report-resume');
  await page.reload({waitUntil:'networkidle'});
  await page.click('#btn-continue');
  await ready(()=>window.__burgeria.game.running);
  const restored=await page.evaluate(()=>{
    const g=window.__burgeria.game, o=g.activeOrder;
    return [g.paused,g.day,g.money,g.grill[2]?.a>0,g.stack[0]?.type,g.restaurant.byId(o?.customerId)?.order===o,g.decor.plaid];
  });
  assert.deepEqual(restored,[true,1,80,true,'cheese',true,true]);
  await press('pause');
  const shortage=await page.evaluate(()=>{
    const g=window.__burgeria.game;
    const before=g.activeOrder.recipe;
    const stock=g.inv.cheese;
    g.activeOrder.recipe=['bun_bottom','patty','cheese','bun_top'];
    g.inv.cheese=[];
    g.refreshMenu();
    const result=[g.shelf.includes('cheese'),g.availableToppings.includes('cheese')];
    g.activeOrder.recipe=['bun_bottom','patty','bun_top'];
    result.push(g.availableToppings.includes('cheese'));
    g.activeOrder.recipe=before;
    g.inv.cheese=stock;
    g.refreshMenu();
    return result;
  });
  assert.deepEqual(shortage,[false,true,false]);
  await press('manage');
  await page.locator('#modal-manage.is-active').waitFor();
  await snap('report-manage');
  await page.click('#modal-manage [data-close]');
  await press('quit');
  return page.evaluate(()=>localStorage.getItem('burgeria.save'));
}

async function lessons() {
  // Let frames and pointer events run normally, but advance cooking only in step().
  // Slow rendering on a CI runner should not burn food between two taps.
  await page.evaluate(()=>{
    const g=window.__burgeria.game;
    window.advanceLesson=g.update.bind(g);
    g.update=dt=>{if(g.mode!=='practice') window.advanceLesson(dt);};
  });
  await page.click('#btn-practice');
  await snap('report-lesson');
  await page.click('[data-lesson="0"]');
  await press('grill',1);
  await press('grill',1);
  assert(!(await page.evaluate(()=>window.__burgeria.game.grill[1].flipped)));
  await step(12);
  await snap('report-focus');
  await page.setViewportSize({width:1280,height:760});
  await ready(()=>!window.__burgeria.game.phone);
  assert.equal(await page.evaluate(()=>window.__burgeria.game.grill[1].a),.92);
  await press('grill',1);
  await step(9);
  await press('grill',1);
  await press('tray',0);
  await press('undo');
  await press('tray',0);
  await press('shelf:tomato');
  assert.equal(await page.evaluate(()=>window.__burgeria.game.guidance.id),'undo');
  await press('undo');
  await press('shelf:cheese');
  await press('shelf:lettuce');
  await give();

  await page.click('#practice-next');
  const pos=await position('shelf:sauce');
  const zone=await page.evaluate(()=>window.__burgeria.game.assemblyZone());
  await page.mouse.move(...pos);
  await page.mouse.down();
  await page.mouse.move(zone.cx-zone.halfW,zone.top);
  await page.mouse.move(zone.cx+zone.halfW,zone.top,{steps:10});
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>window.__burgeria.game.stack[0]?.coverage),1);
  await press('grill',0);
  await step(5.4);
  await press('grill',0);
  await press('fry',1);
  await step(5.25);
  await press('grill',0);
  await press('tray',0);
  await press('shelf:bacon');
  await press('shelf:tomato');
  await step(2.1);
  await press('fry',1);
  await give();

  await page.setViewportSize({width:360,height:740});
  await page.click('#practice-next');
  await press('grill',0);
  await press('grill',1);
  await step(5.32);
  await press('grill',0);
  await press('grill',1);
  await press('fry',0);
  await step(5.3);
  await press('grill',0);
  await press('grill',1);
  await press('tray',0);
  await press('shelf:cheese');
  await press('tray',0);
  await press('shelf:pickle');
  await press('shelf:egg');
  await step(2.1);
  await press('fry',0);
  await press('drink',0);
  await step(2.7);
  await snap('report-triple');
  await give();
  await page.click('#practice-home');
  await page.evaluate(()=>{
    window.__burgeria.game.update=window.advanceLesson;
    delete window.advanceLesson;
  });
  for(let i=0;i<3;i++)
    assert(await page.evaluate(i=>Number(localStorage.getItem('burgeria.lesson.'+i))>=90,i));
}

async function timedRound() {
  await page.click('#btn-rush');
  await page.click('#rush-start');
  await page.click('#rush-pause');
  const state=()=>page.evaluate(()=>window.__burgeria.rush.state);
  assert.equal(await state(),'paused');
  await page.keyboard.press('Escape');
  assert.equal(await state(),'playing');
  await page.evaluate(()=>{
    const rush=window.__burgeria.rush;
    rush.startAt=performance.now()-790;
    window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',cancelable:true}));
  });
  assert.equal(await page.evaluate(()=>window.__burgeria.rush.game.score),100);
  assert.equal(await page.evaluate(()=>window.__burgeria.rush.game.drops.length),1);
  const submitted=page.waitForResponse(r=>r.url().endsWith('/api/rush') && r.request().method()==='POST');
  await page.evaluate(()=>{
    const rush=window.__burgeria.rush;
    rush.startAt=performance.now()-60001;
  });
  assert.equal((await submitted).status(),201);
  await ready(()=>document.querySelector('#rush-note').textContent.includes('日榜第'));
  await snap('report-rushdone');
  await page.click('#rush-start');
  assert.equal(await page.evaluate(()=>window.__burgeria.rush.game.score),0);
  await page.click('#rush-home');
  await page.click('#rush-back');
  await page.click('#btn-board');
  await page.click('[data-mode="rush"]');
  await ready(()=>document.querySelector('#board-list .score'));
  assert(await page.locator('#season-tabs').isHidden());
  await snap('report-board');
  await page.keyboard.press('Escape');
}

try {
  await page.addInitScript(()=>localStorage.setItem('burgeria.name','海湾体验员'));
  await page.goto(base,{waitUntil:'networkidle'});
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/vendor/three'))),false);
  const saved=await solo();
  console.log('✓ 竖屏接单、装修、第一天退出和刷新后恢复厨房');
  await lessons();
  console.log('✓ 三课通关、横竖屏切换、翻面保护、纠错、撤销、挤酱、配餐与交付');
  await timedRound();
  console.log('✓ 叠堡暂停、键盘落料、到时交卷、日榜与再来一局');
  assert.equal(await page.evaluate(()=>localStorage.getItem('burgeria.save')),saved);
  assert.deepEqual(errors,[]);
  console.log('✓ 练习和叠堡不会覆盖店铺存档');
} catch (err) {
  console.error(errors);
  console.error(await page.evaluate(()=>{
    const g=window.__burgeria?.game;
    return [g?.mode,g?.lesson,g?.view,g?.paused,g?.guidance,g?.stack,g?.hint];
  }));
  await page.screenshot({path:'shots/seaside-error.png'});
  throw err;
} finally {
  await browser.close();
}
