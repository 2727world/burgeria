/** Kitchen stations share the same hit rectangles as their illustrated controls. */
import { pressure } from './feedback.js';
import { roundRect } from './art.js';
import { drawIcon, drawLayer, drawPatty, drawPlate } from './plating.js';
import { DRINKS, DRINK_IDS } from './shared/business.js';
import { LAYERS, stackOf } from './shared/recipes.js';
import { box, colors, gradient, hover, keycap, label, meter, panelTop, tag, chefArt, fireButton } from './counter.js';

const { ink, soft, paper, light, red, pop, gold, teal, mint } = colors;
const clamp = v => Math.min(1,Math.max(0,v));

function ring(c,g,rect,active,rad = 11) {
  if (!active && !hover(g,rect)) return;
  const {x,y,w,h} = rect;
  box(c,x-1,y-1,w+2,h+2,null,rad+1,active ? '#ae481e' : '#a66037',3);
  box(c,x+1,y+1,w-2,h-2,null,rad,active ? '#ffcf32' : '#ffef92',3);
}

// The green band maps to exactly the same times the scoring code accepts.
export function gauge(c,x,y,w,ratio,lo = .82,hi = 1.03) {
  const scale = w / 1.32;
  box(c,x,y,w,10,'#d0664f',5);
  box(c,x,y,lo*scale+4,10,'#ffbf46',5);
  box(c,x+lo*scale,y,(hi-lo)*scale,10,'#43df9a',2);
  box(c,x+Math.min(w,ratio*scale)-3,y-4,6,18,light,3,ink,1.5);
}

function grill(c,g,L,step) {
  const p = L.plate;
  const model = g.is3d();
  const r = g.receipt;
  const notice = r && g.time-r.t<1.86 ? r.name+' · '+r.review+'　'+r.score+' 分　+¥'+r.pay :
    g.hintLife>0 ? g.hint : '';
  if (!model) {
    panelTop(c,L.grill,'铁板烤台',notice || (g.effect.autoFlip?'厨师正在帮你照看烤台':'轻点慢煎  ·  按住压煎  ·  绿区松手'));
    box(c,p.x-2,p.y-1,p.w+4,p.h+4,'#92644d',15);
  } else {
    const line=notice || (g.effect.autoFlip?'铁板烤台    /    厨师正在帮你照看烤台':'铁板烤台    /    长按加速，绿区松手');
    const width=Math.min(p.w,Math.max(335,line.length*15+26));
    tag(c,line,p.x+(p.w-width)/2,77,width,light,'#44212af5',Math.min(15,(width-20)/line.length),31);
  }
  c.save(); roundRect(c,p.x,p.y+2,p.w,p.h-2,13); c.clip();
  if (!model) {
    c.fillStyle = gradient(c,p.y,p.h,'#544347','#382b32');
    c.fillRect(p.x,p.y,p.w,p.h);
    for (let y=p.y+11;y<p.y+p.h;y+=10) {
      box(c,p.x+9,y,p.w-18,3,'#261c2459',2);
      box(c,p.x+10,y+3,p.w-20,1,'#ffbb8c21',1);
    }
  }
  g.grill.forEach((patty,i) => {
    const {x,y} = g.slotPos(i);
    const rect = {id:'grill',index:i,x:x-59,y:p.y+12,w:118,h:p.h-22};
    const hot = step.id === 'grill' && step.index === i;
    const progress = patty ? patty.flipped ? patty.b : patty.a : 0;
    const held = g.pressing(i);
    const ready = progress >= .82;
    const late = progress > 1.03;
    const tone = late ? '#ff8f78' : ready ? '#70ffba' : '#ffe4af';
    g.hits.push(rect);
    if (!model) {
      box(c,rect.x,rect.y,rect.w,rect.h,hot ? '#ffcc4623' : '#19121b3d',13,'#ffdeb024',1);
      if (patty) {
        if (g.quality>.5) {
          const glow = c.createRadialGradient(x,y,14,x,y,61);
          glow.addColorStop(0,'#ff763384'); glow.addColorStop(1,'#ff6d3100');
          box(c,x-61,y-61,122,122,glow,60);
        }
        const flip = Math.sin(Math.PI*Math.min(1,(g.elapsed-(patty.flippedAt??-1))/.4));
        c.save(); c.translate(x,y-4-18*flip);
        c.scale(1+flip*.07,held?.82:1-flip*.88);
        drawPatty(c,0,0,50,{cook:patty.flipped ? (patty.a+progress)/2 : progress,flipped:patty.flipped});
        c.restore();
        if (held) pressure(c,x,y,1,g.time);
      } else {
        c.save(); c.setLineDash([6,5]); c.beginPath();
        c.ellipse(x,y-1,44,35,0,0,Math.PI*2); c.strokeStyle=hot?'#ffde73':'#eed5b165'; c.lineWidth=2; c.stroke(); c.restore();
      }
    } else {
      if (!held) box(c,x-53,p.y+17,106,32,'#241e29d6',10);
      box(c,x-54,p.y+154,108,patty?43:34,'#241e29e1',10);
    }
    if (!patty) {
      label(c,'烤位 '+(i+1)+' · '+['J','K','L','；'][i],x,p.y+35,14,'#ffe4c6','center');
      label(c,'+',x,y-1,38,hot?'#ffda5a':light,'center');
      label(c,hot?'按住压煎':'放肉饼',x,p.y+174,14,hot?'#ffda5a':'#ffdfbd','center');
    } else {
      if (!held || !model) label(c,patty.flipped?'第二面':'第一面',x,p.y+35,14,light,'center');
      const verb = patty.flipped ? '起锅' : '翻面';
      label(c,late ? '过火 · '+verb : ready ? (held?'松手':'现在')+verb : held?'压煎中':'慢煎 · 可长按',x,p.y+167,14,tone,'center');
      gauge(c,x-46,p.y+181,92,progress);
    }
    ring(c,g,rect,hot || ready || held,13);
  });
  c.restore();
}

function tray(c,g,p,step) {
  const model=g.is3d();
  if(!model) panelTop(c,p,'保温盘');
  else label(c,'保温盘',p.x+57,p.y+27,17,light,'center');
  label(c,'点熟饼 · T 取首片',p.x+13,p.y+53,12,model?'#ffe5a1':soft);
  for (let i=0;i<4;i++) {
    const x = p.x+117+i*111, y=p.y+10;
    const item = g.tray[i];
    const rect = {id:'tray',index:i,x,y,w:102,h:59};
    if(!model) box(c,x,y,rect.w,rect.h,item ? '#ffda84' : '#f5d9ad',12,'#cc9560',1.5);
    if (item) {
      g.hits.push(rect);
      if(model) box(c,x+53,y+6,45,47,'#ffe29e',9,ink,1.2);
      else drawPatty(c,x+30,y+29,25,{cook:item.cook ?? .92});
      const heat = g.mode === 'solo' && Number.isFinite(item.cookedAt)
        ? Math.max(0, g.heat.window - (g.passClock-item.cookedAt)) : null;
      label(c,Math.round(item.quality*100)+'%',x+76,y+(heat===null?31:22),13,ink,'center');
      if (heat!==null) label(c,heat>0 ? '热 '+Math.ceil(heat)+'s' : '已放凉',x+76,y+40,12,heat>0?red:soft,'center');
      ring(c,g,rect,step.id==='tray' && step.index===i);
    } else if (!model) {
      box(c,x+11,y+10,80,39,'#ffecc9',9);
      label(c,'空',x+51,y+30,14,'#ad7d4f','center');
    }
  }
}

export function drawFries(c,x,y,t = .95,scale = 1) {
  c.save(); c.translate(x,y); c.scale(scale,scale);
  const fill = t > 1.25 ? '#a15528' : t>=.85 ? '#ffbd25' : '#ffe894';
  for (let i=-2;i<=2;i++) {
    c.save(); c.rotate(i*.19);
    box(c,i*6-4,-25+Math.abs(i%2)*5,8,34,fill,2,'#89421d',1.7);
    box(c,i*6-2,-22+Math.abs(i%2)*5,2,12,'#fff7b8',1);
    c.restore();
  }
  box(c,-20,-4,40,28,'#ed5033',6,ink,2.2);
  box(c,-18,-2,36,4,'#ffad69',2);
  label(c,'★',0,11,16,'#fff0a1','center');
  c.restore();
}

function fryer(c,g,p,step) {
  const model=g.is3d();
  const msg=g.activeOrder?.fries ? g.activeOrder.friesDone?'已装盒':'点炸篮下锅和捞起' : '本单无需薯条';
  if(model) {
    label(c,'炸薯条',p.x+19,p.y+18,17,ink);
    label(c,msg,p.x+p.w-15,p.y+18,13,soft,'right');
  } else panelTop(c,p,'炸薯条',msg);
  g.fryers.forEach((b,i)=>{
    const x=p.x+13+i*139, y=p.y+37;
    const rect={id:'fry',index:i,x,y,w:131,h:79};
    const ready = b?.t>=.85;
    if (!model) box(c,x,y,131,79,ready?'#ffda82':b?'#ffeaaf':'#f9e4ba',12,'#cf985f',1.7);
    if (!model) drawFries(c,x+29,y+35,b?.t,.9);
    if (model) box(c,x+62,y+7,62,47,ready?gold:paper,9);
    label(c,b?'#'+(b.index+1):'炸篮 '+(i+1),x+(model?93:88),y+21,14,soft,'center');
    label(c,b ? b.t>1.08?'过火了':ready?'起锅':'炸制中':'+ 下锅',x+(model?93:87),y+43,15,ready?red:ink,'center');
    if (b) gauge(c,x+12,y+60,107,b.t,.85,1.08);
    g.hits.push(rect);
    ring(c,g,rect,ready || (step.id==='fry' && step.index===i));
  });
}

export function drawCup(c,type,x,y,fill = .91,scale = 1) {
  c.save(); c.translate(x,y); c.scale(scale,scale);
  const tone = DRINKS[type].color;
  c.save(); c.translate(7,-13); c.rotate(.36); box(c,-2,-17,4,22,pop,2,ink,1.5); c.restore();
  box(c,-14,-16,28,37,'#f4fff9',6,ink,2.5);
  const h=clamp(fill)*30;
  box(c,-12,19-h,24,h,tone,4);
  box(c,-17,-18,34,6,'#ffeacf',3,ink,2);
  box(c,-8,-8,4,18,'#ffffff95',2);
  if (type === 'lemonade') box(c,1,0,11,11,'#ffef88',7,'#eee36a');
  c.restore();
}

function drinks(c,g,p,step) {
  const type = g.activeOrder?.drink;
  const model=g.is3d();
  const msg=type?'本单需要'+DRINKS[type].name:'本单无需饮料';
  if(model){
    label(c,'水吧',p.x+19,p.y+17,17,ink);
    label(c,msg,p.x+p.w-15,p.y+17,13,soft,'right');
  } else panelTop(c,p,'水吧',msg);
  DRINK_IDS.forEach((id,i) => {
    const x=p.x+12+93*i,y=p.y+38,d=g.drinks[id];
    const rect={id:'drink',index:i,type:id,x,y,w:86,h:71};
    const active = id===type;
    const bg = d?.spilled?'#ffcfb2':d?.ready?mint:active?'#ffe998':'#fae6c5';
    if(!model) {
      box(c,x,y,86,71,bg,10,'#cf985f',1.5);
      drawCup(c,id,x+21,y+33,d?.fill,.86);
    } else {
      box(c,x+38,y+7,46,49,bg,8);
    }
    const status = d ? d.spilled?'重接':d.ready?'满杯':Math.floor(d.fill*100)+'%' : active?'接杯':'空闲';
    label(c,DRINKS[id].name,x+58,y+23,13,ink,'center');
    label(c,status,x+58,y+45,13,d?.spilled?red:active?teal:soft,'center');
    if (d && !d.spilled) meter(c,x+10,y+58,66,5,d.ready?1-(d.hold||0)/4.2:d.fill,d.ready?pop:teal);
    g.hits.push(rect);
    ring(c,g,rect,step.id==='drink' && active);
  });
}

export function drawStack(c,g,x,base,width,step) {
  const stack=g.stack;
  const lid = g.plan.complete;
  drawPlate(c,x,base+6,width*1.24);
  drawLayer(c,'bun_bottom',x,base,width,step);
  stack.forEach((layer,i)=>{
    const dx = (layer.offset||0)*width*.28;
    const t = Math.min(1,(g.elapsed - (layer.placedAt ?? -1))/.24);
    const fall = (1-t)*(1-t);
    drawLayer(c,layer.type,x+dx,base-(i+1)*step-31*fall,width*(1+.035*Math.sin(t*Math.PI)),step,layer);
  });
  if (lid) drawLayer(c,'bun_top',x,base-(stack.length+1)*step,width,Math.min(61,step*2.65));
}

function assembly(c,g,L,step) {
  const p=L.board, o=g.activeOrder;
  if(g.is3d()){
    tag(c, o?'#'+(o.index+1)+'   '+o.customer.name+' 的汉堡':'装配台',p.x+12,452,192,light,'#7a3b29',16,30);
  } else {
    panelTop(c,L.assembly,'装配台',o?'小票 #'+(o.index+1)+'  ·  '+o.customer.name:'点击配料或拖到面包上');
    box(c,p.x,p.y+2,p.w,p.h,gradient(c,p.y,p.h,'#ffedb9','#e99e56'),13,'#a85f32',2);
    c.save(); roundRect(c,p.x,p.y+2,p.w,p.h,13); c.clip();
    for(let i=0;i<6;i++) {
      const y=p.y+i*43;
      box(c,p.x,y,p.w,2,'#ce884557',1);
      box(c,p.x,y+2,p.w,1,'#fff9d5af',1);
      for (let j=0;j<4;j++) box(c,p.x+(i*89+j*77)%287,y+j*7+9,20+(i*131+j*13)%60,2,'#b66b2f2b',1);
    }
    const z = g.assemblyZone();
    const lh = (z.baseY-z.top)/(g.stack.length+1);
    drawStack(c,g,z.cx,z.baseY,216,lh);
    if (!g.stack.length && !g.drag) {
      box(c,z.cx-49,z.top-116,98,76,'#fff9dc85',20,'#ffecca',2);
      const next = o && stackOf(o.recipe)[0];
      if (next) drawIcon(c,next,z.cx,z.top-78,64);
      else label(c,'+',z.cx,z.top-76,40,'#c78445','center');
      label(c,'▼',z.cx,z.top-26+Math.sin(g.time*4)*3,16,red,'center');
    }
    c.restore();
  }
  const x=p.x+320,y=p.y+15,w=p.w-334;
  const layers = o ? stackOf(o.recipe) : [];
  const plan = g.plan;
  const progress = plan.filled;
  const wrong = plan.wrong >= 0;
  const heat = g.heat;
  const timing = g.mode === 'solo' && heat.active;
  box(c,x,y,w,158,'#fff9e5',12,'#cc8947',1.6);
  label(c,wrong?'配料有误':plan.staged?'已留肉饼位':'装配进度',x+14,y+24,16,wrong?red:ink);
  label(c,progress+' / '+layers.length,x+w-14,y+24,15,soft,'right');
  meter(c,x+14,y+41,w-28,9,progress/(layers.length||1),wrong?pop:teal);
  label(c,timing?'趁热小费':'落位准度',x+14,y+76,14,soft);
  label(c,timing ? heat.left>0 ? heat.left.toFixed(1)+' 秒' : '已放凉' : g.stack.length ? Math.round(g.stackAlign*100)+'%' : '—',x+w-14,y+76,16,timing?red:teal,'right');
  const advance = !wrong && !g.tray.length && plan.next === plan.missing && plan.prep >= 0 && g.grill.some(Boolean);
  const next=layers[wrong ? plan.wrong : advance ? plan.prep : plan.next];
  if (next) {
    drawIcon(c,next,x+38,y+121,45);
    label(c,wrong?'应为':advance?'先铺配料':'下一层',x+73,y+109,12,soft);
    label(c,LAYERS[next].name,x+73,y+131,17,ink);
  } else {
    tag(c,wrong?'多放了一层':o?'汉堡完成 ✓':'等待小票',x+14,y+103,w-28,o&&!wrong?teal:soft,o&&!wrong?mint:'#f8e1bf',16,39);
  }
  const armed = g.elapsed < g.clearArm;
  keycap(c,g,'undo','撤销  Z',x,p.y+187,97,41,step.id==='undo'?'gold':'plain');
  keycap(c,g,'clear',armed?'确认清空':'清空',x+105,p.y+187,97,41,armed?'danger':'plain');
}

function side(c,g,L,step) {
  const p=L.side, o=g.activeOrder;
  const model=g.is3d();
  if(model) {
    label(c,'配料台',p.x+22,p.y+23,17,ink);
    label(c,'点选或拖动到面包上',p.x+p.w-20,p.y+23,13,soft,'right');
  } else panelTop(c,p,'配料台','轻点添加  ·  拖动可精准落位');
  const {need,got}=g.needCounts();
  const rows = Math.ceil(g.availableToppings.length/4);
  const cellH = rows===3 ? 85 : 102;
  const left = p.x+14, top=p.y+42;
  g.availableToppings.forEach((type,i)=>{
    const x=left+i%4*81,y=top+Math.floor(i/4)*(cellH+7);
    const rect={id:'shelf:'+type,x,y,w:74,h:cellH};
    const count=(need[type]||0)-(got[type]||0);
    const stock=g.stock(type);
    const chosen=step.id===rect.id;
    const bg=chosen?'#ffe891':count>0?'#fff3ba':'#fffaf0';
    if(!model) box(c,x,y+2,74,cellH,'#d19b63',10);
    if(!model) box(c,x,y,74,cellH,bg,10,count>0?'#e18e27':'#d39c69',1.6);
    const mid = x+37;
    if (model) {
      box(c,x+4,y+cellH-31,66,24,chosen?gold:'#fff9df',7,'#895435',1.3);
      if(i<9) box(c,x+2,y+2,16,17,light,5);
      if(!count && g.mode==='solo') box(c,x+36,y+2,35,17,paper,5);
    } else drawIcon(c,type,mid,y+cellH*.405,cellH*.52);
    label(c,LAYERS[type].name,mid,y+cellH-20,14,ink,'center');
    if (i<9) label(c,String(i+1),x+7,y+11,11,model?ink:'#aa734a');
    if (count>0) tag(c,'×'+count,x+47,y+2,26,light,teal,12,18);
    else if (g.mode==='solo') label(c,'余'+stock,x+68,y+11,10,stock<3?red:soft,'right');
    if (g.mode==='solo' && stock<1) tag(c,'需加急',mid-26,y+cellH-29,52,red,'#ffd6c1',12);
    ring(c,g,rect,chosen);
    g.hits.push(rect);
  });
  const rawY=top+rows*(cellH+7)+4;
  const raw={id:'rawPatty',x:left,y:rawY,w:317,h:54};
  box(c,left,rawY,317,54,'#ffdfb9',12,'#c17754',2);
  drawIcon(c,'raw',left+34,rawY+27,43);
  label(c,'生肉饼上烤台',left+66,rawY+28,16,ink);
  if(g.mode==='solo') label(c,'余 '+g.stock('patty'),left+251,rawY+28,13,soft,'right');
  tag(c,'R',left+269,rawY+13,32,ink,light,15,28);
  g.hits.push(raw);
  ring(c,g,raw,step.id==='grill' && !g.grill[step.index]);
  const y=rawY+69, h=L.serveBtn.y-y-14;
  box(c,left,y,317,h,'#d7f3de',14,'#5ba982',2);
  const large = h>150;
  const cy = y+(large&&h>200?59:43);
  if (chefArt.naturalWidth) c.drawImage(chefArt,left+6,cy-37,84,73);
  label(c,'米酥的提示',left+99,cy-15,13,teal);
  label(c,step.label,left+99,cy+12,18,ink);
  const ty=cy+(large?56:49);
  label(c,step.hint,left+158,ty,14,ink,'center');
  if (g.mode==='solo') {
    fireButton(c,g,left+12,y+h-62,293,48);
  } else if (large) {
    const sides = [];
    if (o?.fries) sides.push(o.friesDone?'薯条 ✓':'待炸薯条');
    if (o?.drink) sides.push(DRINKS[o.drink].name + (g.drinkReady(o)?' ✓':' 待接'));
    tag(c,sides.join('   ·   ') || (o?'单点汉堡  ·  不需要配餐':'点空烤位可提前备餐'),left+12,y+h-46,293,teal,'#f7fff0',14,33);
  }
  const b=L.serveBtn;
  const ready=!g.serveBlock();
  keycap(c,g,'serve',ready?'端去前厅  →  SPACE':'出餐   SPACE',b.x,b.y,b.w,b.h,ready?'primary':'quiet',21);
}

export function drawKitchen(c,g,L) {
  const step = g.guidance;
  grill(c,g,L,step);
  tray(c,g,L.tray,step);
  fryer(c,g,L.fry,step);
  drinks(c,g,L.drink,step);
  assembly(c,g,L,step);
  side(c,g,L,step);
}
