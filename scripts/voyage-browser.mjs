/** Browser regression. Run against a local, disposable game server. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const url=process.argv[2]||'http://localhost:5173';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname),'请在本地测试，不写入公网榜单');
const errors=[];
const visible=selector=>p.locator(selector).waitFor({state:'visible'});
const click=selector=>p.locator(selector).click();
const shot=async name=>{
  if(!process.env.SHOTS || !webgl) return;
  mkdirSync('shots',{recursive:true});
  await p.screenshot({path:'shots/'+name+'.jpg',quality:92});
};
let p, webgl;
for(webgl of [true,false]){
  const browser=await chromium.launch({args:[webgl?'--enable-unsafe-swiftshader':'--disable-webgl']});
  try {
    p=await browser.newPage({viewport:{width:1280,height:760},hasTouch:true});
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{ if(r.status()>=400) errors.push(r.status()+' '+r.url()); });
    await p.goto(url);
    await visible('#btn-voyage');
    await p.locator('#player-name').fill('航线测试');
    await click('#btn-voyage');
    await visible('#v-go');
    assert(await p.isHidden('#v-ghost'));
    await shot('chart');
    for (const [width,height] of [[320,568],[390,844],[844,390],[1280,760]]) {
      await p.setViewportSize({width,height});
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const clipped=await p.evaluate(()=>[...document.querySelectorAll('#v-map button:not([hidden])')].filter(b=>{
        const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
        return !b.contains(document.elementFromPoint(x,y));
      }).map(b=>b.id||b.title||b.textContent));
      assert.deepEqual(clipped,[],width+' px 的可点击区域');
    }
    await click('#v-routes button:last-child');
    assert(await p.locator('#v-go').isDisabled());
    await click('#v-routes button:first-child');
    await click('#v-colors button:last-child');
    assert.match(await p.textContent('#v-reward'),/还差 12 星/);
    await click('[data-gear="2"]');
    await click('#v-go');
    await visible('#v-world');
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.lane),2);
    await p.keyboard.press('a');
    await p.locator('#v-left').tap();
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.lane),0);
    await p.locator('#v-world').tap({position:{x:1040,y:280}});
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.lane),2);
    await p.mouse.move(960,320); await p.mouse.down();
    await p.mouse.move(834,320); await p.mouse.up();
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.lane),1);
    await p.keyboard.press('Escape');
    await visible('.v-setting');
    const pause=await p.evaluate(()=>{
      const v=window.__burgeria.voyage, sea=v.scene.sea;
      return {time:v.game.time,shader:sea.enabled,err:sea.gl?.getError()||0};
    });
    assert.equal(pause.err,0); assert.equal(pause.shader,webgl);
    if(webgl){
      await click('.v-setting');
      assert(await p.isHidden('#v-water'));
      await click('.v-setting');
      assert(await p.isVisible('#v-water'));
    }else{
      assert(await p.isHidden('#v-water'));
      assert(await p.isDisabled('.v-setting'));
    }
    await p.setViewportSize({width:390,height:844});
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.time),pause.time);
    await click('#v-ok');
    await p.waitForFunction(t=>window.__burgeria.voyage.game.time>t,pause.time);
    await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
    await visible('#v-shade');
    assert.equal(await p.textContent('#v-title'),'暂停航行');
    await click('#v-retry');
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.game.inputs.length),0);

    // Control elapsed time only. All hits are evaluated by the real frame/input path.
    await p.evaluate(()=>{
      const v=window.__burgeria.voyage;
      window.freezeVoyage=()=>{
        const g=v.game;
        cancelAnimationFrame(v.raf);
        let now=g.time;
        v.elapsed=()=>now;
        window.goToTime=to=>{
          while(g.time<to&&!g.ended) {
            now=Math.min(to,g.time+1050);
            v.frame(); cancelAnimationFrame(v.raf);
          }
          if(g.ended) delete v.elapsed;
        };
      };
      window.freezeVoyage();
      window.goToTime(v.game.duration);
    });
    await visible('#v-shade');
    assert.match(await p.textContent('#v-title'),/还差|修理/);
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.total),0);
    await click('#v-ok');

    for(let id=0;id<5;id++){
      if(id>0) {
        await click('#v-ok');
        assert.equal(await p.textContent('#v-place'),['','落日灯塔','珊瑚双湾','星灯夜市','章鱼海峡'][id]);
        if(id===1) await click('#v-colors button:nth-child(2)');
        if(id===4) await click('#v-colors button:last-child');
        await click('#v-go');
      }
      await p.evaluate(()=>window.freezeVoyage());
      const gateCount=await p.evaluate(()=>window.__burgeria.voyage.game.gates.length);
      for(let i=0;i<gateCount;i++){
        const move=await p.evaluate(i=>{
          const g=window.__burgeria.voyage.game;
          const gate=g.gates[i];
          window.goToTime(gate.at-340);
          return {lane:gate.lane,boost:g.energy===100&&!g.active};
        },i);
        if(move.boost) await p.keyboard.press('Space');
        await p.keyboard.press('Digit'+(move.lane+1));
        if(i===2&&id===0){
          await shot('voyage-phone');
          await p.setViewportSize({width:1280,height:760});
        }
        if(i===4&&id===0) await shot('voyage');
        if(i===5&&id===4) await shot('kraken');
      }
      await p.evaluate(()=>window.goToTime(window.__burgeria.voyage.game.duration));
      await p.waitForFunction(()=>document.getElementById('v-note').textContent.includes('本关第'));
      const state=await p.evaluate(()=>{
        const v=window.__burgeria.voyage;
        return {stars:v.game.stars,score:v.game.score,boosts:v.game.boosts,total:v.total};
      });
      assert.equal(state.total,(id+1)*3);
      assert.equal(state.stars,3);
      assert(state.score>0 && state.boosts>0);
      console.log(webgl?'WebGL 2':'Canvas 2D','✓ 航线',id+1,state);
    }
    await shot('voyage-result');
    await click('#v-ok');
    await click('#v-ranks');
    await visible('.v-ranking');
    assert.match(await p.textContent('#v-summary'),/航线测试/);
    await click('#v-ok'); await click('#v-home');
    assert.match(await p.textContent('#btn-voyage'),/15\/15/);
    await p.reload();
    await click('#btn-voyage');
    assert.equal(await p.textContent('#v-total'),'15 / 15');
    assert.equal(await p.getAttribute('#v-colors button:last-child','aria-pressed'),'true');
    await p.waitForTimeout(400);
    await shot('chart-complete');
    await visible('#v-ghost');
    const atBest=await p.evaluate(()=>window.__burgeria.voyage.settings.progress[4].score);
    assert(atBest>0);
    for (const [width,height] of [[320,568],[390,844],[844,390],[1040,760],[1280,760]]) {
      await p.setViewportSize({width,height});
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
      assert.equal(await p.evaluate(()=>{
        const stripe=document.querySelector('.v-stripe');
        const button=document.querySelector('#v-ghost'), box=button.getBoundingClientRect();
        return stripe.scrollWidth <= stripe.clientWidth+1 &&
          button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      }),true,width+' px 的纪录艇开关');
    }
    await click('#v-ghost');
    await click('#v-go');
    assert.equal(await p.evaluate(()=>window.__burgeria.voyage.ghost),null);
    await p.keyboard.press('Escape');
    await click('#v-return');
    assert.equal(await p.getAttribute('#v-ghost','aria-pressed'),'false');
    await click('#v-ghost');
    await click('[data-gear="0"]');
    await click('#v-go');
    await p.evaluate(()=>{
      const v=window.__burgeria.voyage;
      cancelAnimationFrame(v.raf);
      v.game.advance(8740); v.draw();
    });
    await shot('ghost');
    assert.match(await p.textContent('#v-coach'),/纪录艇/);
    assert.deepEqual(await p.evaluate(()=>{
      const v=window.__burgeria.voyage, g=v.ghost.rival;
      v.ghost.advance(g.duration);
      return [g.score,g.gear,v.game.gear,v.settings.progress[4].score];
    }),[atBest,2,0,atBest]);
    await p.keyboard.press('Escape');
    await click('#v-return');
    await p.keyboard.press('Escape');
    await visible('#screen-menu.is-active');
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
console.log('✓ 横竖屏、键盘、触控、失焦、切换水面、失败重试、逐关三星、计分存储、纪录艇复赛与涂装解锁');
