/** Verify the actual WebGL path, including on machines with a software GPU. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] || 'http://localhost:5173');
url.searchParams.set('gpu', '1');
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1.25 });
page.setDefaultTimeout(60_000);
const errors = [];
const assets = new Set();
page.on('pageerror', e => errors.push(e.message));
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('response', r => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  assets.add(new URL(r.url()).pathname);
});

async function click(id, index) {
  const spot = await page.waitForFunction(({ id, index }) => {
    const hit = window.__burgeria.game.hits.find(h => h.id === id && (index === undefined || h.index === index));
    if (!hit) return false;
    const r = document.querySelector('#gl').getBoundingClientRect();
    return [r.left + (hit.x + hit.w/2) * r.width/1280, r.top + (hit.y + hit.h/2) * r.height/760];
  }, { id, index });
  await page.mouse.click(...await spot.jsonValue());
  await spot.dispose();
}

try {
  await page.goto(url.href, { waitUntil: 'networkidle' });
  await page.click('#btn-practice');
  await page.click('[data-lesson="0"]');
  await page.waitForFunction(() => window.__burgeria.game.hits.length > 10);
  assert.equal([...assets].some(p => /\/(vendor|models)\/|\/scene3d\.js$/.test(p)), false);
  assert(await page.evaluate(() => !!window.__burgeria.stage()?.gl));
  for (const target of [0.5, 1]) {
    await click('quality');
    await page.waitForFunction(q => window.__burgeria.stage().quality === q, target);
  }
  await click('toggle3d');
  await page.waitForFunction(() => {
    const s = window.__burgeria.game.scene3d;
    return !!(s?.station?.shelf && s.miso?.head && s.renderer.info.render.frame>0);
  });
  for (const model of ['kit','food','people','room','kitchen','sides','steam']) assert(assets.has('/js/studio/' + model + '.js'));
  assert(![...assets].some(p=>p.endsWith('.glb')));
  assert(await page.evaluate(()=>{
    const s=window.__burgeria.game.scene3d;
    const rig=s.miso;
    return rig?.eyes.length===2 && rig.head.visible && rig.tail.visible &&
      s.lobby.getObjectByName('MisoHead')===rig.head &&
      s.station.slots.length===4 && s.station.bins.length===7 && s.station.lid.visible===false;
  }));
  console.log('✓ 手绘按需切到三维，真实相机、程序化角色、厨台与七种配料就绪');

  await click('grill', 0);
  await page.waitForFunction(()=>window.__burgeria.game.scene3d.station.slots[0].steam.visible);
  assert(await page.evaluate(()=>{
    const s=window.__burgeria.game.scene3d.station;
    return !s.slots[1].steam.visible && s.slots[0].steam.material.uniforms.heat.value>0;
  }));
  for (let side = 0; side < 2; side++) {
    // Lesson one holds a cooked side at the ideal temperature.
    await page.evaluate(() => {
      const g = window.__burgeria.game;
      for (let i = 0; i < 140; i++) g.update(.05);
    });
    await click('grill', 0);
  }
  await click('tray', 0);
  const layerIds = () => page.evaluate(() => window.__burgeria.game.scene3d.prepBurger.children.map(c => c.id));
  await page.waitForFunction(() => window.__burgeria.game.scene3d.prepBurger.children.length === 2);
  const baseIds = await layerIds();
  await click('shelf:cheese');
  await page.waitForFunction(() => window.__burgeria.game.scene3d.prepBurger.children.length === 3);
  await click('undo');
  await page.waitForFunction(() => window.__burgeria.game.scene3d.prepBurger.children.length === 2);
  assert.deepEqual(await layerIds(), baseIds);
  await click('shelf:cheese');
  await click('shelf:lettuce');
  await page.waitForFunction(() => window.__burgeria.game.scene3d.prepBurger.children.length === 4);
  assert.deepEqual((await layerIds()).slice(0, 2), baseIds);
  assert.equal(await page.evaluate(() => window.__burgeria.game.serveBlock()), '');
  assert(await page.evaluate(()=>window.__burgeria.game.scene3d.station.lid.visible));
  // Spin the physical burger, not the ticket or its hit rectangles.
  await page.mouse.move(498,601); await page.mouse.down();
  await page.mouse.move(565,612,{steps:3});await page.mouse.up();
  assert(await page.evaluate(()=>{
    const g=window.__burgeria.game;return !g.turning && g.scene3d.station.spin>.6 && g.plan.complete;
  }));
  await page.screenshot({ path: 'shots/3d-kitchen.png' });
  await click('serve');
  await page.waitForFunction(() => window.__burgeria.game.hits.some(h => h.id.startsWith('r:hand:')));
  assert(await page.evaluate(() => {
    const { game, stage } = window.__burgeria;
    const s=game.scene3d, sky=s.lobby.getObjectByName('Bay');
    const uv = sky.geometry.attributes.uv.array;
    return uv.length > 0 && uv.every(Number.isFinite) && stage().gl.getError()===0 &&
      s.renderer.getContext().getError()===0 && s.room.guests.size===1;
  }));
  await page.mouse.move(170,480);
  await page.mouse.down();await page.mouse.move(336,489,{steps:4});
  await page.waitForFunction(()=>Math.abs(window.__burgeria.game.scene3d.angle)>.12);
  assert(await page.evaluate(()=>{
    const g=window.__burgeria.game,w=g.restaurant.walkers[0],s=g.scene3d;
    const pt=s.project(w.x,w.y);
    const h=g.hits.find(h=>h.id==='r:hand:'+w.id);
    return Math.abs(pt.x-w.x)>30 && Math.abs(pt.x-h.x-h.w/2)<.01 && Math.abs(pt.y-h.y-116)<.01;
  }));
  await page.screenshot({ path: 'shots/3d-serve.png' });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>{
    const {scene3d:s,restaurant:r}=window.__burgeria.game;
    const guest=r.walkers[0], old={...guest}, seat=r.seats[0], table=s.tableGroups[0].userData;
    Object.assign(guest,{stage:'eat',seat,eating:7}); s.syncLobby(r);
    const served=table.meals[0].visible&&!table.meals[1].visible;
    guest.eating=1.5; s.syncLobby(r);
    const bite=table.meals[0].scale.x<1;
    Object.assign(guest,old,{seat:old.seat}); seat.dirty=8; s.syncLobby(r);
    const dirty=table.dishes.visible&&!table.meals[0].visible;
    seat.dirty=0; s.syncLobby(r);
    return [served,bite,dirty,!table.dishes.visible];
  }),[true,true,true,true]);
  console.log('✓ 三维桌位按堂食状态显示汉堡、进餐、待收餐具和空桌');
  for(const target of [.5,1]) {
    await click('quality');
    await page.waitForFunction(q=>{
      const g=window.__burgeria.game;
      return g.quality===q && g.scene3d.renderer.shadowMap.enabled===(q===1);
    },target);
  }
  await click('toggle3d');
  await page.waitForFunction(() => !window.__burgeria.game.is3d());
  await click('r:hand:' + await page.evaluate(() => window.__burgeria.game.serving.customerId));
  await page.locator('#screen-practiced.is-active').waitFor();
  assert.equal(parseInt(await page.textContent('#practice-score')), 100);
  assert.deepEqual(errors, []);
  console.log('✓ 三维双面煎烤、装配和前厅渲染，切回手绘后正确交付 100 分');
} catch (error) {
  console.error(errors);
  await page.screenshot({ path: 'shots/3d-error.png' });
  throw error;
} finally {
  await browser.close();
}
