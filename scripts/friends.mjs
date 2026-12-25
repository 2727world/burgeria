import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const origin=process.argv[2]||'http://localhost:5173';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname),'请在本地测试');
const browser=await chromium.launch({args:['--disable-webgl']});
const errors=[];
const open=async(name,width,height)=>{
  const p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(12000);
  p.on('pageerror',err=>errors.push(err.message));
  await p.goto(origin);
  await p.locator('#player-name').fill(name);
  await p.locator('#player-name').blur();
  const widths=await p.evaluate(()=>[...document.querySelectorAll('.menu-tools button')].map(b=>b.getBoundingClientRect().width));
  assert(widths.every(width=>width>=29),'所有菜单按钮都应保持触控宽度');
  if(process.env.SHOTS) {
    await p.waitForTimeout(620);
    await p.screenshot({path:'shots/menu-'+width+'.jpg',quality:92});
  }
  await p.click('#btn-friends');
  await p.waitForFunction(()=>!document.getElementById('friend-host').disabled);
  return p;
};
try {
  const [a,b]=await Promise.all([open('松子',1280,760),open('橘糖',390,844)]);
  await b.fill('#friend-code','11ab');
  assert.equal(await b.inputValue('#friend-code'),'11');
  await b.fill('#friend-code','000000');
  await b.click('#friend-join');
  await b.waitForFunction(()=>document.querySelector('#friend-msg').textContent.includes('无效'));
  await a.click('#friend-host');
  await a.locator('#friend-number').waitFor({state:'visible'});
  const code=await a.textContent('#friend-number');
  assert.match(code,/^\d{6}$/);
  await b.fill('#friend-code',code);
  if(process.env.SHOTS) await b.screenshot({path:'shots/room-entry.jpg',quality:92});
  await b.click('#friend-join');
  const both=[a,b];
  await Promise.all(both.map(p=>p.waitForFunction(()=>window.__burgeria.game.duel?.target===3)));
  const states=await Promise.all(both.map(p=>p.evaluate(()=>{
    const g=window.__burgeria.game;
    return {room:g.room,name:g.duel.opponent.name,public:g.spectators};
  })));
  assert.equal(states[0].room,states[1].room);
  assert.deepEqual(states.map(p=>p.name),['橘糖','松子']);
  assert(!(await (await a.request.get(origin+'/api/rooms')).json()).rows.some(row=>row.id===states[0].room));
  await a.evaluate(()=>window.__burgeria.duel.progress({served:1,score:91,lastScore:91}));
  await b.waitForFunction(()=>window.__burgeria.game.duel.opponent.score===91);
  await b.evaluate(()=>window.__burgeria.duel.surrender());
  await Promise.all(both.map(p=>p.locator('#screen-result.is-active').waitFor()));
  assert.match(await a.textContent('#result-title'),/胜/);
  assert.match(await b.textContent('#result-title'),/败/);
  await a.click('#btn-again');
  await a.locator('#friend-host').waitFor({state:'visible'});
  await a.click('#friend-host');
  await a.locator('#friend-number').waitFor({state:'visible'});
  await a.click('#friend-reset');
  await a.click('#btn-switch-lobby');
  await a.waitForFunction(()=>window.__burgeria.duel.status==='queued');
  await a.click('#btn-cancel-queue');
  await a.locator('#screen-menu.is-active').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
  console.log('✓ 两个浏览器会话经好友房连接，昵称、进度、隐私、投降、再开房和切换公开匹配');
} finally { await browser.close(); }
