/** A real primary pointer, touch and keyboard playthrough. Only simulation
 * time is advanced manually, not the food, tickets, timers or result. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({args:['--disable-webgl']});
const url=process.argv[2]||'http://localhost:5173';
const page=await browser.newPage({viewport:{width:1280,height:760},hasTouch:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(12_000);
const read = fn => page.evaluate(fn);
const draw = () => read(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const advance = async n => {await page.evaluate(t=>window.advance(t),n); await draw();};
const spot = async (id,index) => {
  const result=await page.evaluate(([id,index])=>{
    const {game:g}=window.__burgeria;
    const h=g.hits.find(h=>h.id===id && (index===undefined||h.index===index));
    if(!h) return null;
    const r=document.getElementById('gl').getBoundingClientRect();
    return [r.left+(h.x+h.w/2)*r.width/(g.phone?.W||1280),r.top+(h.y+h.h/2)*r.height/(g.phone?.H||760)];
  },[id,index]);
  assert(result,id+' '+index+' must have a live hit target');return result;
};
async function tap(id,index){
  const pt=await spot(id,index);
  await page.mouse.click(...pt);
  await advance(.16);
}
const key=async k=>{await page.keyboard.press(k);await advance(.12);};
const screenshot=async name=>{
  if(process.env.SHOTS) await page.screenshot({path:'shots/'+name+'.jpg',quality:93});
};

async function play() {
  await page.goto(url,{waitUntil:'networkidle'});
  await page.click('#btn-solo');await page.click('#btn-tutorial-ok');
  await page.waitForFunction(()=>window.__burgeria.game.running);
  await read(()=>{
    const g=window.__burgeria.game,step=g.update.bind(g);
    window.advance=n=>{while (n>1e-6 && g.running){step(Math.min(.025,n));n-=.025;}};
    g.update=()=>{};
    window.advance(.3);
  });
  await draw();
  const id=await read(()=>window.__burgeria.game.restaurant.walkers[0].id);
  await tap('r:order:'+id);
  await tap('r:cook');
  const cd=await page.context().newCDPSession(page);
  const touch=async (type,pt)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[{x:pt[0],y:pt[1]}]:[]});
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
  const summary=await read(()=>window.__burgeria.game.summary());
  console.log(JSON.stringify({orders,seconds:summary.durationMs/1000,tips:summary.freshMoney}));
  assert.equal(summary.served,4);
  assert.equal(summary.lost,0);
  assert.equal(summary.freshCount,4);
  assert.equal(summary.freshMoney,28);
  assert.equal(summary.goldTickets,1);
  assert(orders.every(o=>o.score>=85));
  assert(summary.durationMs<50_000);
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
