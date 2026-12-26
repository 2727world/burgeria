/** A real primary pointer, touch and keyboard playthrough. Only simulation
 * time is advanced manually, not the food, tickets, timers or result. */
import assert from 'node:assert/strict';
import { UPGRADES } from '../public/js/shared/business.js';
import { line } from './line-tools.mjs';

const {browser,page,read,draw,advance,spot,tap,key,touch,screenshot,errors,open,studio}=await line();

async function play() {
  await open();
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__burgeria.game.phone);
  await draw();
  await touch('touchStart',await spot('grill',0));
  await advance(.4);await touch('touchCancel');
  assert(await read(()=>{const g=window.__burgeria.game;return !g.press&&!g.grill[0].flipped;}));
  await touch('touchStart',await spot('grill',0));await advance(1.3);
  await screenshot('press-touch');
  await touch('touchEnd');await advance(.1);
  assert(await read(()=>window.__burgeria.game.grill[0].flipped));
  await page.setViewportSize({width:1280,height:760});
  await page.waitForFunction(()=>!window.__burgeria.game.phone);
  await draw();
  await tap('shelf:cheese');await tap('shelf:lettuce');
  assert(await read(()=>{const g=window.__burgeria.game;return g.plan.staged && !!g.serveBlock();}));
  await page.mouse.move(...await spot('grill',0));await page.mouse.down();
  await advance(1.49);
  await screenshot('press-staged');
  await page.mouse.up();await advance(.14);
  assert.equal(await read(()=>window.__burgeria.game.tray.length),1);
  await tap('tray',0);
  const first=await read(()=>window.__burgeria.game.stack[0].cookedAt);
  await key('z');
  assert.deepEqual(await read(()=>window.__burgeria.game.stack.map(l=>l.type)),['cheese','lettuce']);
  assert.equal(await read(()=>window.__burgeria.game.tray[0].cookedAt),first);
  await key('t');
  assert(await read(()=>window.__burgeria.game.plan.complete));
  await key('Space');await advance(.4);
  const pass=await read(()=>window.__burgeria.game.passClock);
  await advance(.5);
  assert.equal(await read(()=>window.__burgeria.game.passClock),pass);
  await key('Tab');await key('Space');
  assert(await read(()=>window.__burgeria.game.handoff<1));
  await key('Space');
  const orders=[];
  const result=async()=>{
    orders.push(await read(()=>{const g=window.__burgeria.game,r=g.lastResult;return {index:r.order.index,score:r.score,fresh:r.fresh,seconds:+g.elapsed.toFixed(2)};}));
  };
  await result();
  await advance(1.1);
  for(let i=1;i<4;i++) {
    for(let t=0;t<55 && !(await read(()=>window.__burgeria.game.activeOrder));t++)await advance(.3);
    const o=await read(()=>window.__burgeria.game.activeOrder);
    assert.equal(o?.index,i);
    if(o.fries)await tap('fry',0);
    // Slow cook in parallel, layering cold ingredients and arming drinks
    // before the final flip. Queue #3 is a short, single-serve takeaway.
    const start=await read(()=>window.__burgeria.game.elapsed);
    if(i===2){
      for(const t of ['pickle','onion'])await tap('shelf:'+t);
      for(let n=0;n<2;n++) {
        await page.keyboard.down('j');await advance(1.63);await page.keyboard.up('j');await advance(.12);
      }
      await tap('drink',0);
      await key('t');await advance(2.55);
    }else{
      for(let n=0;n<o.pattyCount;n++)await tap('grill',n);
      for(const type of o.recipe.slice(1,-1))if(type!=='patty')await tap('shelf:'+type);
      const elapsed=await read(()=>window.__burgeria.game.elapsed)-start;
      await advance(5.75-elapsed);
      for(let n=0;n<o.pattyCount;n++)await tap('grill',n);
      await advance(7.76-(await read(()=>window.__burgeria.game.elapsed)-start));
      await tap('fry',0);
      if(o.drink)await tap('drink',1);
      await advance(11.55-(await read(()=>window.__burgeria.game.elapsed)-start));
      for(let n=0;n<o.pattyCount;n++){await tap('grill',n);await key('t');}
    }
    assert.equal(await read(()=>window.__burgeria.game.serveBlock()),'');
    if(i===3)await screenshot('double-ready');
    await key('Space');await advance(.35);
    await tap('r:hand:'+o.customerId);
    await result();
    await advance(1.2);
  }
  await page.locator('#screen-dayend.is-active').waitFor();
  if (studio) assert(await read(()=>{
    const g=window.__burgeria.game;
    return g.is3d() && g.scene3d.renderer.getContext().getError()===0;
  }));
  const summary=await read(()=>window.__burgeria.game.summary());
  console.log(JSON.stringify({orders,seconds:summary.durationMs/1000,tips:summary.freshMoney}));
  const consumed=await read(()=>window.__burgeria.game.consumed);
  assert.equal(consumed.patty,5);
  assert.equal(consumed.potato,2);
  assert.equal(consumed.cola,1);
  assert.equal(consumed.bun,4);
  assert.equal(summary.served,4);
  assert.equal(summary.lost,0);
  assert.equal(summary.freshCount,4);
  assert.equal(summary.freshMoney,28);
  assert.equal(summary.goldTickets,1);
  assert(orders.every(o=>o.score>=85));
  assert(summary.durationMs<50_000);
  const gear=UPGRADES.find(u=>u.id==='fastGrill');
  const budget=page.locator('#upgrade-budget');
  const gearBox=page.locator('#upgrade-list');
  assert.equal(await budget.textContent(),'可用 ¥'+summary.money);
  console.log('打烊资金',summary.money);
  await screenshot('close');
  const buy=page.locator('[data-up="fastGrill"]');
  await buy.click();
  assert(await buy.isDisabled());
  const next=summary.money-gear.price;
  assert.equal(await budget.textContent(),'可用 ¥'+next);
  assert.equal(await gearBox.locator('.is-poor').count(),UPGRADES.filter(u=>u!==gear && u.price>next).length);
  assert(await read(()=>{
    const g=window.__burgeria.game,sv=JSON.parse(localStorage.getItem('burgeria.save'));
    return g.money===sv.money && sv.upgrades.fastGrill && sv.day===2;
  }));
  await screenshot('bought');
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__burgeria.game.phone);
  await draw();
  await screenshot('close-touch');
  await gearBox.scrollIntoViewIfNeeded();
  await screenshot('close-gear');
  assert(await read(()=>{
    const root=document.querySelector('#screen-dayend .dayend');
    const gear=document.querySelector('#upgrade-list .upgrade:last-child');
    const r=gear.getBoundingClientRect();
    const buttons=document.querySelector('#screen-dayend .btns--dock').getBoundingClientRect();
    return root.scrollWidth<=root.clientWidth+1 && root.scrollTop>0 &&
      r.bottom<buttons.top && buttons.bottom<=innerHeight &&
      gear.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  await page.locator('#btn-next-day').click();
  await advance(.4);
  assert(await read(()=>{
    const g=window.__burgeria.game;
    return g.day===2 && g.upgrades.fastGrill && g.target===5 && g.running;
  }));
  assert.deepEqual(errors,[]);
}
try {
  await play();
  console.log('✓ 真实长按、取消、键盘、预铺撤销、双烤位、趁热小费和完整营业日');
} catch(e) {
  console.log(errors,await read(()=>{const g=window.__burgeria.game;return [g.grill,g.press,g.stack,g.tray,g.activeOrder?.recipe,g.view,g.serveBlock(),g.elapsed]}));
  await page.screenshot({path:'shots/cook-error.png'});
  throw e;
} finally {await browser.close();}
