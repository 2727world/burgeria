/** Two tickets, one hot pass. Cross-ticket drags through real pointer events. */
import assert from 'node:assert/strict';
import { line } from './line-tools.mjs';

const {browser,page,read,draw,advance,spot,tap,key,touch,errors,open}=await line();
const drag = async (from, to) => {
  await page.mouse.move(...await spot(...from));
  await page.mouse.down();
  await page.mouse.move(...await spot(...to),{steps:4});
  await draw();
  await page.mouse.up();
  await advance(.06);
};

async function run() {
  await open();
  await advance(14);
  assert(await read(()=>window.__burgeria.game.queue.length>=2));
  // No beef left, so the first portion has to be bought on the spot.
  const before=await read(()=>{
    const g=window.__burgeria.game;
    g.inv.patty=[];
    return g.money;
  });
  await page.keyboard.down('j');
  await advance(1.65);await page.keyboard.up('j');
  await advance(5.6);
  // No sauce on the second ticket yet. The patty must not disappear.
  await drag(['grill',0],['ticket',1]);
  const stamp=await read(()=>{
    const g=window.__burgeria.game;
    return [g.selected,g.tray.length,g.stack.length,g.stackOfOrder(g.queue[1].id).length,
      g.tray[0]?.cookedAt,g.consumed.patty,g.money,g.spent.emergency];
  });
  assert.deepEqual(stamp.slice(0,4),[0,1,0,0]);
  assert(stamp[4]>0);
  assert.deepEqual(stamp.slice(5),[1,before-5,5]);
  await key('e');await key('t');
  assert(await read(()=>{const g=window.__burgeria.game;return g.selected===1 && !g.stack.length && g.tray.length===1;}));
  // With the 3D camera a visible strip of bun lies above its centerline.
  const y=await read(()=>{const g=window.__burgeria.game;return g.is3d()?616:g.assemblyZone().top-27;});
  await page.mouse.move(...await spot('shelf:sauce'));await page.mouse.down();
  await page.mouse.move(413,y,{steps:10});await page.mouse.move(600,y,{steps:12});
  await page.mouse.up();await advance(.15);
  assert(await read(()=>window.__burgeria.game.stack[0]?.coverage>.91));
  for(const type of ['bacon','tomato'])await tap('shelf:'+type);
  await key('q');
  // Cancelling mid-drag via pause must preserve the paid portion.
  await page.mouse.move(...await spot('tray',0));await page.mouse.down();
  await page.mouse.move(...await spot('ticket',1),{steps:3});
  await key('Escape'); await page.mouse.up();
  assert(await read(()=>{const g=window.__burgeria.game;return g.paused && !g.drag && g.tray[0].paid;}));
  await key('Escape');
  await drag(['tray',0],['ticket',1]);
  assert.deepEqual(await read(()=>{
    const g=window.__burgeria.game,s=g.stackOfOrder(g.queue[1].id);
    return [g.selected,g.tray.length,g.stack.length,s.map(l=>l.type),s[1]?.cookedAt,
      g.actionFx.at(-1)?.id];
  }),[0,0,0,['sauce','patty','bacon','tomato'],stamp[4],'ticket']);
  await key('e');await key('z');
  assert.equal(await read(()=>window.__burgeria.game.tray[0].cookedAt),stamp[4]);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__burgeria.game.phone);
  await draw();
  await touch('touchStart',await spot('tray',0));
  await touch('touchMove',await spot('ticket',0));
  await draw();
  await touch('touchEnd');await advance(.1);
  assert(await read(()=>{
    const g=window.__burgeria.game;
    return g.selected===1 && !g.tray.length && g.stackOfOrder(g.queue[0].id)[0]?.paid && g.stack.length===3;
  }));
  await page.setViewportSize({width:1280,height:760});
  await page.waitForFunction(()=>!window.__burgeria.game.phone);await draw();

  // Pick up a second patty right from the grill and release above the board.
  await tap('fry',0);
  for (let side=0;side<2;side++) {
    await page.mouse.move(...await spot('grill',2));await page.mouse.down();
    await advance(1.65);
    if (side) {
      await page.mouse.move(...await spot('center'),{steps:3});
      assert(await read(()=>{const g=window.__burgeria.game;return !g.grill[2] && g.drag?.mode==='cooked' && g.drag.moved;}));
    }
    await page.mouse.up();await advance(.06);
  }
  assert(await read(()=>{
    const g=window.__burgeria.game;
    return g.plan.complete && !g.tray.length && !g.grill[2] && g.stack[1].paid;
  }));
  await advance(4.3);await tap('fry',0);
  assert.equal(await read(()=>window.__burgeria.game.serveBlock()),'');
  const restored=await read(async()=>{
    const {saveShift,restoreShift}=await import('/js/shift.js');
    const g=window.__burgeria.game;
    const snapshot=JSON.parse(JSON.stringify(saveShift(g)));
    const ok=restoreShift(g,snapshot);
    g.togglePause();
    return [ok,g.stack[1]?.paid,g.activeOrder.friesDone?.paid,g.consumed.potato,g.passClock===snapshot.pass.passClock];
  });
  assert.deepEqual(restored,[true,true,true,1,true]);
  await key('Space');await key('Space');
  assert.deepEqual(await read(()=>{
    const g=window.__burgeria.game;
    return [g.served,g.consumed.patty,g.consumed.potato,g.consumed.bun,g.spent.emergency];
  }),[1,2,1,1,10]);
  // An old save didn't remove heated food from inventory until handoff.
  const legacy=await read(async()=>{
    const {saveShift,restoreShift}=await import('/js/shift.js');
    const g=window.__burgeria.game;
    const old=JSON.parse(JSON.stringify(saveShift(g)));
    delete old.pass;
    const o=old.game.queue[0];
    const patty=old.game.stacks[o.id].find(l=>l.type==='patty');
    delete patty.paid;delete patty.cookedAt;
    if(!restoreShift(g,old))return null;
    g.togglePause();
    const fee=g.spent.emergency;
    g.consumeOrder(g.activeOrder);
    return [g.spent.emergency-fee,g.passClock===g.elapsed,!g.heatOf(g.activeOrder).active];
  });
  assert.deepEqual(legacy,[5,true,true]);

  // The order under the pointer expires. Another ticket may move into
  // exactly the same rectangle, but it must never take the dropped patty.
  await advance(1.2);await key('z');
  await page.mouse.move(...await spot('tray',0));await page.mouse.down();
  await page.mouse.move(...await spot('ticket',1),{steps:3});await draw();
  await read(()=>{
    const g=window.__burgeria.game;
    g.queue[1].patienceLeft=10;
  });
  await advance(.05);await page.mouse.up();
  assert(await read(()=>{
    const g=window.__burgeria.game;
    return g.lost===1 && !g.drag && g.tray.length===1 && !g.stack.length;
  }));
  assert.deepEqual(errors,[]);
}
try{
  await run();
  console.log('✓ 直拖装配、跨单夹肉、触屏、暂停、缺货、撤销、存档与旧版结账');
}catch(error){
  console.error(errors,await read(()=>{
    const g=window.__burgeria.game;
    return [g.elapsed,g.selected,g.queue.map(o=>o.index),g.stack,g.tray,g.drag,g.hint,g.spent,g.consumed];
  }));
  throw error;
}finally{await browser.close();}
