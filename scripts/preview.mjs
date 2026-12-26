/** Render the standalone diorama views from the same code as live service. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL('/preview3d.html', process.argv[2] || 'http://localhost:5173');
const browser = await chromium.launch({ args:['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport:{ width:1280, height:846 } });
const errors = [];
page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()); });
page.on('response', r=>{ if(r.status()>=400) errors.push(r.status()+' '+r.url()); });
try {
  await page.goto(url.href);
  for(const [v,name] of [['room','60-3d-preview'],['decor','61-3d-preview-decor'],
    ['kitchen','62-3d-preview-grill'],['dusk','63-3d-preview-dusk']]) {
    await page.click('#'+v);
    await page.waitForSelector('#'+v+'[aria-pressed=true]');
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const drawn=await page.evaluate(()=>{
      const c=document.querySelector('canvas');
      return c.getContext('2d').getImageData(100,100,1,1).data[3]===255;
    });
    assert(drawn,'empty scene '+v);
    await page.locator('canvas').screenshot({path:'shots/'+name+'.png'});
  }
  assert.deepEqual(errors,[]);
  console.log('✓ 三维前厅、装修、厨房和傍晚预览');
} finally { await browser.close(); }
