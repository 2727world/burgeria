/** Frame cadence with a real 3D renderer. Report the GPU so that software and
 * hardware browser results are never confused. No pass/fail FPS threshold. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url=new URL(process.argv[2]||'http://localhost:5173');
url.searchParams.set('gpu','1');
const browser=await chromium.launch({...(process.env.SOFTWARE?{}:{channel:'chromium'}),
  args:['--enable-webgl','--enable-gpu','--enable-unsafe-swiftshader',
    ...(process.platform==='win32'&&!process.env.SOFTWARE?['--use-angle=d3d11']:[])]});
const viewport={width:1280,height:760};
const page=await browser.newPage({viewport});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try {
  await page.addInitScript(()=>{
    localStorage.setItem('burgeria.3d','on');
    localStorage.setItem('burgeria.tutorial','done');
  });
  await page.goto(url.href,{waitUntil:'networkidle'});
  await page.click('#btn-solo');
  await page.waitForFunction(()=>window.__burgeria.game.scene3d?.renderer.info.render.frame>0);
  const gpu=await page.evaluate(()=>{
    const gl=window.__burgeria.game.scene3d.renderer.getContext();
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  console.log({gpu,viewport});
  for(const stage of ['lobby','kitchen','lite','handDrawn']){
    const result=await page.evaluate(async stage=>{
      const g=window.__burgeria.game;
      if(stage==='kitchen') {
        g.setView('kitchen');
        g.addRawPatty(0);g.addRawPatty(1);
      } else if(stage==='lite') g.quality=.5;
      else if(stage==='handDrawn') g.toggle3d();
      const frame=()=>new Promise(r=>requestAnimationFrame(r));
      await new Promise(r=>setTimeout(r,900));
      let start=await frame(),now=start;
      const delta=[];
      while(now-start<2500){
        const next=await frame();delta.push(next-now);now=next;
      }
      delta.sort((a,b)=>a-b);
      const info=g.scene3d.renderer.info.render;
      return {
        stage,three:g.is3d(),hd:g.is3d()&&g.scene3d.hd,
        fps:Math.round(delta.length*1000/(now-start)),
        p95ms:+delta[Math.floor(delta.length*.95)].toFixed(2),
        calls:g.is3d()?info.calls:undefined,triangles:g.is3d()?info.triangles:undefined,
      };
    },stage);
    assert.equal(result.three,stage!=='handDrawn');
    assert.equal(result.hd,stage==='lobby'||stage==='kitchen');
    console.log(JSON.stringify(result));
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
