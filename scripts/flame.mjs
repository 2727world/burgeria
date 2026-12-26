/** Timing, bonus and storage checks on the actual kitchen. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { HOT_SECONDS, newFlame, cookHeat, prioritySeconds, priorityTip } from '../public/js/shared/flame.js';

assert.deepEqual(newFlame(),{charge:40,left:0,uses:0,specials:0});
assert.equal(cookHeat(1.31,.1,3,3,.94),1.31);
assert.equal(cookHeat(.93,.1,2,1,.94),1.04);
assert.equal(prioritySeconds(1,1),44);
assert.equal(prioritySeconds(4,12),15);
assert.equal(prioritySeconds(3,3),0);
assert.equal(prioritySeconds(2,2),0);
assert(prioritySeconds(4,2)<prioritySeconds(1,1));
assert.equal(prioritySeconds(1,20),15);
assert.equal(priorityTip({priorityLeft:0},99,true),0);
assert.equal(priorityTip({priorityLeft:.01},85,true),16);
assert.equal(priorityTip({priorityLeft:12},84,true),0);
assert.equal(priorityTip({priorityLeft:12},99,false),0);

const origin=process.argv[2]||'http://localhost:5173';
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:760},hasTouch:true});
const errors=[];
page.on('pageerror',err=>errors.push(err.message));
page.setDefaultTimeout(10000);
try {
  await page.goto(origin);
  await page.click('#btn-solo');
  await page.click('#btn-tutorial-ok');
  await page.waitForFunction(()=>window.__burgeria.game.running);
  const ready=await page.evaluate(()=>{
    const g=window.__burgeria.game;
    const step=g.update.bind(g);
    g.update=()=>{};
    window.advanceForTest=seconds=>{while(seconds>0){ step(Math.min(.05,seconds)); seconds-=.05; }};
    for(let t=0;t<60&&!g.queue.some(o=>o.priorityLeft>0);t++) window.advanceForTest(1);
    g.setView('kitchen');
    g.selected=g.queue.findIndex(o=>o.priorityLeft>0);
    const o=g.activeOrder;
    o.recipe=['bun_bottom','cheese','patty','bun_top'];
    o.fries=true; o.drink='cola'; o.pattyCount=1;
    g.pushLayer('cheese',{align:1});
    g.undo(); g.pushLayer('cheese',{align:1});
    const afterRedo=g.flame.charge;
    for(let i=0;i<4;i++) g.clickGrillSlot(i);
    window.advanceForTest(6);
    for(let i=0;i<4;i++) g.clickGrillSlot(i);
    g.clickFry(0);g.clickDrink('cola');
    return [afterRedo,g.flame.charge,o.priorityLeft,o.patienceLeft];
  });
  assert.equal(ready[0],50);
  assert.equal(ready[1],100);
  assert(ready[2]>0);
  await page.keyboard.press('f');
  const state=await page.evaluate(async()=>{
    const g=window.__burgeria.game;
    const {saveShift,restoreShift}=await import('/js/shift.js');
    const before=g.flame.left;
    g.togglePause(); window.advanceForTest(3); g.togglePause();
    const after=g.flame.left;
    window.advanceForTest(4.5);
    const snapshot=JSON.parse(JSON.stringify(saveShift(g)));
    const old={...snapshot};
    delete old.flame;
    const priorSave=restoreShift(g,old)&&g.flame.charge===40&&g.flame.left===0;
    const resumed=restoreShift(g,snapshot)&&g.paused;
    g.togglePause();
    return {before,after,priorSave,resumed,remaining:g.flame.left,cook:g.grill[0].b,
      fries:g.fryers[0].t,drink:g.drinks.cola.ready&&!g.drinks.cola.spilled,
      priority:g.activeOrder.priorityLeft,patience:g.activeOrder.patienceLeft};
  });
  assert.equal(state.before,HOT_SECONDS);
  assert.equal(state.after,HOT_SECONDS);
  assert(state.priorSave&&state.resumed);
  assert(Math.abs(state.remaining-3)<1e-6);
  assert.equal(state.cook,.94);
  assert.equal(state.fries,.97);
  assert(state.drink);
  assert.equal(state.priority,ready[2]);
  assert.equal(state.patience,ready[3]);
  await page.waitForFunction(()=>{
    const s=window.__burgeria.stage(), p=s?.progs.composite;
    return p&&s.gl.getUniform(p.program,p.uniforms.uFever)>0;
  });
  assert.equal(await page.evaluate(()=>window.__burgeria.stage().gl.getError()),0);
  if(process.env.SHOTS){
    await page.waitForFunction(()=>!document.getElementById('toast').classList.contains('is-on'));
    await page.screenshot({path:'shots/heat.jpg',quality:92});
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__burgeria.game.phone);
  const [bonus,uses,earned,spent,runtime]=await page.evaluate(()=>{
    const g=window.__burgeria.game;
    g.clickGrillSlot(0); g.takeTray(0); g.clickFry(0);
    const before=g.money;
    g.serve(g.activeOrder.id);
    const after=g.money;
    const tip=g.lastResult.bonus;
    const spend=g.lastResult.pay;
    const uses=g.summary().fireUps;
    window.advanceForTest(3.5);
    g.addHeat(100);
    return [tip,uses,after-before,spend,g.flame.left];
  });
  assert.equal(bonus,16); assert.equal(uses,1);
  assert.equal(earned,spent); assert.equal(runtime,0);
  await page.waitForFunction(()=>window.__burgeria.game.hits.some(h=>h.id==='fire'&&h.w<100));
  const position=await page.evaluate(()=>{
    const g=window.__burgeria.game;
    const hit=g.hits.find(h=>h.id==='fire');
    const rect=document.querySelector('#gl').getBoundingClientRect();
    return [rect.left+(hit.x+hit.w/2)/g.phone.W*rect.width,rect.top+(hit.y+hit.h/2)/g.phone.H*rect.height];
  });
  await page.touchscreen.tap(...position);
  assert.equal(await page.evaluate(()=>window.__burgeria.game.flame.uses),2);
  const isolated=await page.evaluate(()=>{
    const g=window.__burgeria.game;
    const orders=g.pending.slice(0,1);
    g.startPractice(0);
    g.addHeat(100);
    const noSkill=!g.fireUp()&&g.flame.uses===0;
    g.startDuel({orders,target:1,opponent:{name:'回归测试'}});
    g.addHeat(100);
    return noSkill&&!g.fireUp()&&g.flame.uses===0;
  });
  assert(isolated);
  assert.deepEqual(errors,[]);
  console.log('✓ 火力计时、撤销防重、旧存档、金牌收入、着色器、键盘和触控、对战隔离');
} finally {await browser.close();}
