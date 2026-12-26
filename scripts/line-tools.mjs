import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// The CI default uses software WebGL for the short 3D checks. STUDIO=1
// also runs an entire shift with a real 3D renderer on a developer machine.
export async function line({studio=process.env.STUDIO==='1'}={}) {
  const browser=await chromium.launch(studio ? {channel:'chromium',args:['--enable-gpu','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']} : {args:['--disable-webgl']});
  const url=new URL(process.argv[2]||'http://localhost:5173');
  if (studio) url.searchParams.set('gpu','1');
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
      const z=g.assemblyZone();
      const h=id==='center' ? {x:z.cx,y:(z.y0+z.y1)/2,w:0,h:0} : g.hits.find(h=>h.id===id && (index===undefined||h.index===index));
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

  async function open() {
    await page.goto(url.href,{waitUntil:'networkidle'});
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
    if (studio) {
      await tap('toggle3d');
      await page.waitForFunction(()=>window.__burgeria.game.is3d() && window.__burgeria.game.scene3d.renderer.info.render.frame>0);
    }
  }
  const cd=await page.context().newCDPSession(page);
  const touch=async (type,pt)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[{x:pt[0],y:pt[1]}]:[]});
  return {browser,page,read,draw,advance,spot,tap,key,touch,screenshot,errors,open,studio};
}
