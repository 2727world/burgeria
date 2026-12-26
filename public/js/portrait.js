/**
 * Portrait controls. Layout is measured in 420 units across. Hit IDs, orders,
 * timers and scoring are shared with the landscape game, including mid-drag.
 */
import { WISHES } from './shared/service.js';
import { pressure } from './feedback.js';
import { colors, label, keycap, box, tag, meter, chefArt, drawStrip, fireButton } from './counter.js';
import { drawCustomer, drawIcon, drawPatty, drawMiniBurger } from './art.js';
import { drawStack, drawFries, drawCup, gauge } from './kitchen.js';
import { DRINK_IDS, DRINKS } from './shared/business.js';
import { LAYERS } from './shared/recipes.js';
import { DECOR, drawShopIcon } from './decor.js';

const {ink, soft, paper, light, teal, mint, gold, red} = colors;

export function portraitLayout(w,h) {
  if (w>h) return null;
  return {W:420, H:Math.max(780,Math.min(960,Math.round(h/w*420)))};
}

function trayTop(g) {
  return g.phone.H - (g.availableToppings.length>8 ? 254 : 222);
}

export function portraitZone(g) {
  const baseY=trayTop(g)-40;
  const step=Math.min(22,(baseY-359)/(Math.max(g.stack.length,3)+4));
  const top=baseY-step*(g.stack.length+1);
  return {cx:137, halfW:84, baseY, top, x0:23, x1:251, y0:top-41, y1:baseY+18};
}

function header(c,g) {
  box(c,-2,-2,424,57,paper,1,ink);
  if (g.mode==='solo') {
    label(c,'第 '+g.day+' 天   ¥'+g.money,12,17,16);
    label(c,'已出 '+g.served+'/'+g.target+' 单  ·  声望 '+Math.round(g.rep),12,39,12,teal);
    keycap(c,g,'manage','经营',192,6,54,39);
  } else if (g.mode==='practice') {
    label(c,'练习厨房',12,17,17,teal);
    label(c,'第 '+(g.lesson+1)+' 课 · 不限时',12,39,13);
    keycap(c,g,'retryPractice','重练',192,6,54,39);
  } else if (g.duel) {
    label(c,'出餐竞速 · '+g.duel.target+' 单',12,17,15);
    label(c,'我方 '+g.duel.you.served+' 单    对手 '+g.duel.opponent.served+' 单',12,38,14,teal);
  }
  keycap(c,g,'view',g.serving?'放回':g.view==='lobby'?'厨房':'前厅',254,6,58,39,'gold');
  keycap(c,g,'pause','Ⅱ',320,6,41,39);
  keycap(c,g,'quit','×',369,6,42,39,'danger',25);
}

function recipe(c,g) {
  const o=g.activeOrder;
  box(c,9,64,402,84,paper,13,ink);
  if (!o) {
    const waiting = g.restaurant.walkers.find(w=>w.stage==='order_chat');
    if (waiting) keycap(c,g,'r:order:'+waiting.id,'接单 · '+waiting.customer.name,35,82,350,43,'gold');
    else label(c,'等待顾客下单，可以先煎肉饼',210,106,18,soft,'center');
    return;
  }
  const n=g.queue.length;
  const width=Math.min(91,376/n);
  for (const [i,t] of g.queue.entries()) {
    const x=18+width*i;
    const selected=i===g.selected;
    box(c,x,70,width-4,30,selected?gold:t.priorityLeft>0?'#ffe38a':'#f2d3a0',7,t.priorityLeft>0?red:null,2);
    const special=t.priorityLeft>0;
    const wish=WISHES[t.wish];
    const info=special?(width>75?'金牌 ':'★')+Math.ceil(t.priorityLeft)+'s':'#'+(t.index+1)+(width>75?' '+(wish?.label||t.customer.name):'');
    label(c,info,x+(width-4)/2,86,13,special?red:ink,'center');
    g.hits.push({id:'ticket',index:i,orderId:t.id,x,y:64,w:width-2,h:40});
  }
  if (n<4) label(c,g.mode==='practice'?'不限时':Math.ceil(o.patienceLeft/1000)+' 秒',396,85,15,teal,'right');
  drawStrip(c,o,g,18,104,284,39,true);
  const sides=[];
  if (o.fries) sides.push('薯条'+(o.friesDone?' ✓':''));
  if (o.drink) sides.push(DRINKS[o.drink].name+(g.drinkReady(o)?' ✓':''));
  label(c,sides[0]||'单点',399,sides.length>1?113:124,13,sides.length?red:teal,'right');
  if (sides[1]) label(c,sides[1],399,134,13,red,'right');
  if (n>=4) meter(c,15,141,385,4,o.patienceLeft/o.maxPatience,teal);
}

function cook(c,g,step) {
  g.grill.forEach((p,i)=>{
    const x=10+i*102, y=157;
    const rect={id:'grill',index:i,x,y,w:94,h:107};
    const value=p?(p.flipped?p.b:p.a):0;
    const ready=value>=.82;
    const focus=ready || (step.id==='grill' && step.index===i);
    box(c,x,y,94,107,'#412d32',13,focus?gold:ink,focus?4:2);
    if (p) {
      drawPatty(c,x+47,y+39,34,{cook:p.flipped?(p.a+value)/2:value,flipped:p.flipped});
      const held = g.pressing(i);
      if(held) pressure(c,x+47,y+40,.64,g.time);
      const verb=p.flipped?'起锅':'翻面';
      const status=held ? ready?'松手'+verb:'压煎中' : (p.flipped?'第二面':'第一面')+(ready?' '+verb:'');
      label(c,status,x+47,y+73,14,value>1.03?'#ff987d':ready?mint:light,'center');
      gauge(c,x+9,y+87,76,value);
    } else {
      drawIcon(c,'raw',x+47,y+39,56);
      label(c,focus?'按住压煎':'+ 生肉饼',x+47,y+83,15,focus?gold:light,'center');
    }
    g.hits.push(rect);
  });
  const y=274;
  g.fryers.forEach((b,i)=>{
    const x=10+82*i, hot=step.id==='fry' && step.index===i;
    box(c,x,y,76,66,b?.t>=.85?gold:paper,12,hot?gold:ink,hot?4:2);
    drawFries(c,x+18,y+26,b?.t,.62);
    label(c,b?'#'+(b.index+1):'薯条',x+52,y+17,13,ink,'center');
    label(c,b?b.t>=.85?'起锅':'炸制中':'+ 下锅',x+52,y+37,12,teal,'center');
    if (b) gauge(c,x+9,y+48,58,b.t,.85,1.08);
    g.hits.push({id:'fry',index:i,x,y,w:76,h:66});
  });
  DRINK_IDS.forEach((type,i)=>{
    const x=174+81*i,d=g.drinks[type];
    const hot=step.id==='drink' && type===g.activeOrder?.drink;
    box(c,x,y,75,66,d?.ready?mint:paper,12,hot?gold:ink,hot?4:2);
    drawCup(c,type,x+17,y+30,d?.fill,.72);
    label(c,DRINKS[type].name,x+50,y+20,12,ink,'center');
    label(c,d?d.spilled?'重接':d.ready?'满杯':Math.floor(d.fill*100)+'%':'接杯',x+50,y+42,12,teal,'center');
    if (d?.ready) meter(c,x+9,y+54,57,5,1-d.hold/4.2,red);
    g.hits.push({id:'drink',index:i,type,x,y,w:75,h:66});
  });
}

function prep(c,g,step) {
  const top=trayTop(g);
  const z=portraitZone(g);
  box(c,10,350,253,top-358,'#ffda95',13,ink,2);
  const height=(z.baseY-z.top)/(g.stack.length+1);
  drawStack(c,g,z.cx,z.baseY,172,height);
  if (top>602 && g.stack.length<6) {
    const count=g.activeOrder?.recipe.length-2 || 0;
    label(c,'装配台',27,372,15);
    label(c,g.stack.length+' / '+count,240,372,14,soft,'right');
    meter(c,96,366,103,9,g.plan.filled/(count||1),teal);
    if (top>673 && chefArt.naturalWidth) c.drawImage(chefArt,297,top-144,90,78);
  }
  if (!g.stack.length && !g.drag) {
    label(c,'点选加料或拖到面包上',137,Math.min(z.baseY-88,top>602?436:388),15,soft,'center');
    label(c,'▼',137,z.baseY-53+Math.sin(g.time*4)*3,20,red,'center');
  }
  box(c,271,350,139,top-358,paper,13,ink,2);
  const heat=g.heat;
  const timing=g.mode==='solo' && heat.active;
  label(c,timing ? heat.left>0?'趁热 '+heat.left.toFixed(1)+'s':'已放凉' : g.plan.staged ? '已留肉饼位' : '保温盘',340,369,15,timing?red:ink,'center');
  const slotH=Math.min(71,(top-441)/2);
  for(let i=0;i<4;i++) {
    const patty=g.tray[i],x=279+64*(i%2),y=383+Math.floor(i/2)*(slotH+4);
    const hot=step.id==='tray' && step.index===i;
    box(c,x,y,59,slotH,hot?gold:'#f9d59d',7);
    if (patty) {
      drawPatty(c,x+29,y+slotH/2,Math.min(slotH*.48,26),{cook:patty.cook});
      g.hits.push({id:'tray',index:i,x,y,w:59,h:slotH});
    } else label(c,'空',x+29,y+slotH/2,12,soft,'center');
  }
  keycap(c,g,'undo','撤销',279,top-56,58,38,step.id==='undo'?'gold':'plain',14);
  keycap(c,g,'clear',g.elapsed<g.clearArm?'确认':'清空',344,top-56,58,38,'danger',14);
  const rows=Math.ceil(g.availableToppings.length/4);
  const cellH=(g.phone.H-70-top)/rows;
  const {need,got}=g.needCounts();
  g.availableToppings.forEach((type,i)=>{
    const id='shelf:'+type;
    const x=10+102*(i%4),y=top+Math.floor(i/4)*cellH;
    const h=cellH-7,hot=id===step.id;
    const n=(need[type]||0)-(got[type]||0);
    box(c,x,y,94,h,hot?gold:n>0?'#fff3ab':paper,10,ink,2);
    drawIcon(c,type,x+24,y+h/2,Math.min(h*.78,42));
    label(c,LAYERS[type].name,x+67,y+h/2+1,type==='jalapeno'?11:13,ink,'center');
    if(n>0) tag(c,'×'+n,x+67,y-2,26,light,teal,11,16);
    else if(g.mode==='solo' && g.stock(type)===0) tag(c,'加急',x+58,y-2,34,light,red,11,16);
    g.hits.push({id,x,y,w:94,h});
  });
  const y=g.phone.H-69;
  box(c,9,y,402,61,paper,13,ink);
  label(c,step.label,20,y+19,16,teal);
  const hints={
    grill:step.hint.replace('，或按 R 下肉饼','放肉饼'),
    serve:'点出餐，再把餐交给顾客',
  };
  const hint=hints[step.id]||step.hint;
  label(c,hint,20,y+43,g.mode==='solo'?Math.min(12,183/hint.length):12,ink);
  if(g.mode==='solo') fireButton(c,g,212,y+8,76,42);
  const ready=!g.serveBlock();
  keycap(c,g,'serve',ready?'出餐 ▶':'出餐',294,y+8,108,42,ready?'primary':'quiet',17);
}

function shop(c,g) {
  label(c,'装修商店',15,94,22,light);
  keycap(c,g,'r:shop','回前厅',292,68,116,43,'gold');
  const h=(g.phone.H-137)/DECOR.length;
  for(const [i,item] of DECOR.entries()) {
    const y=127+h*i,owned=g.decor[item.id];
    box(c,10,y,400,h-5,paper,12,ink);
    drawShopIcon(c,item.id,44,y+h/2-3,43);
    label(c,item.name,81,y+h*.3,15);
    label(c,item.tip,81,y+h*.68,12,soft);
    if (owned) label(c,'已购',355,y+h/2,15,teal,'center');
    else keycap(c,g,'r:buy:'+item.id,'¥'+item.price,304,y+h/2-23,96,38,g.money>=item.price?'gold':'quiet');
  }
}

function guestList(c,g) {
  const r=g.restaurant;
  if (r.shopOpen) { shop(c,g); return; }
  const scale=400/930;
  c.save();
  c.translate(10-20*scale,65-74*scale); c.scale(scale,scale);
  const hits=[];
  r.render(c,hits);
  c.restore();
  for(const h of hits) g.hits.push({...h,x:10+(h.x-20)*scale,y:65+(h.y-74)*scale,w:h.w*scale,h:h.h*scale});
  const serving=g.queue.find(o=>o.id===g.serving?.orderId);
  const people=r.walkers.filter(w=>w.stage==='ordering'||(!serving && w.stage==='order_chat'));
  const text=serving?'交给 #'+(serving.index+1)+' '+serving.customer.name:people.length?'接单与选单':'等待顾客到店';
  label(c,text,12,385,18,light);
  const dirty=hits.find(h=>h.id==='r:clean');
  if (dirty && !serving) {
    keycap(c,g,'r:clean','收桌',200,363,80,38,'gold');
    g.hits.at(-1).index=dirty.index;
  }
  if (g.mode==='solo' && !serving) keycap(c,g,'r:shop','装修商店',289,363,120,38);
  const h=Math.min(89,(g.phone.H-486)/Math.max(1,people.length));
  if (!people.length) {
    const mid=(g.phone.H+360)/2;
    if(chefArt.naturalWidth) c.drawImage(chefArt,118,mid-118,184,159);
    label(c,'客人会在柜台或外带窗口点单',210,mid+72,16,light,'center');
    label(c,'可以先去厨房煎肉饼',210,mid+100,14,paper,'center');
  }
  people.forEach((w,i)=>{
    const o=w.order, y=413+h*i, cy=y+h/2-3;
    const on=!serving && o && o.id===g.activeOrder?.id;
    box(c,10,y,400,h-6,on?'#ffe795':paper,12,ink,2);
    drawCustomer(c,w.customer,42,cy,Math.min(25,h*.39),w.mood);
    label(c,(o?'#'+(o.index+1)+' ':'')+w.customer.name,75,cy-8,15);
    label(c,(w.kind==='takeaway'?'外带':'堂食')+(o && g.mode!=='practice'?'  '+Math.ceil(o.patienceLeft/1000)+' 秒':''),75,cy+11,12,teal);
    const order=o||w.reserved;
    if(order) drawMiniBurger(c,order.recipe,220,cy+h*.29,76,Math.min(8,h*.6/(order.recipe.length+.5)));
    const id=serving?'r:hand:'+w.id:o?'ticket':'r:order:'+w.id;
    tag(c,serving?'交给客人':o?on?'制作中':'选这单':'接单',294,cy-16,104,light,o && !serving?teal:red,15,32);
    g.hits.push({id,index:g.queue.indexOf(o),x:10,y,w:400,h:h-6});
  });
  const y=416+h*people.length, space=g.phone.H-y-78;
  const o=serving || g.activeOrder;
  if (o && space>112) {
    const panelH=Math.min(157,space);
    box(c,10,y,400,panelH,paper,14,ink,2);
    label(c,serving?'核对餐品':'#'+(o.index+1)+'  目标配方',26,y+24,17);
    const sides=[];
    if (o.fries) sides.push('薯条');
    if (o.drink) sides.push(DRINKS[o.drink].name);
    label(c,sides.join(' · ')||'单点汉堡',394,y+24,14,teal,'right');
    drawStrip(c,o,g,26,y+43,372,panelH-50,true);
    if (space-panelH>77) {
      if (chefArt.naturalWidth) c.drawImage(chefArt,22,y+panelH+14,78,68);
      label(c,serving?'点名字与你手上餐品对应的客人':'做好一单就能端回前厅',103,y+panelH+49,15,light);
    }
  }
  keycap(c,g,serving?'r:cancelServe':'r:cook',serving?'放回厨房':'去厨房  ▶',11,g.phone.H-64,398,51,serving?'plain':'primary',21);
}

export function drawPortrait(c,g) {
  header(c,g);
  if (g.view==='lobby') guestList(c,g);
  else {
    const step=g.guidance;
    recipe(c,g);
    cook(c,g,step);
    prep(c,g,step);
    g.drawDrag(c);
  }
  if (g.paused) {
    box(c,-3,-3,426,g.phone.H+6,'#251729a6',1);
    const mid=g.phone.H/2;
    box(c,32,mid-80,356,160,paper,20,ink,3);
    label(c,'暂停休息',210,mid-31,25,ink,'center');
    label(c,g.mode==='duel'?'对手仍可继续出餐':'烤台和顾客等待时间都已暂停',210,mid+9,15,soft,'center');
    label(c,'点画面继续',210,mid+47,18,teal,'center');
  }
}
