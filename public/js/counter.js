import { roundRect, text, drawCustomer, drawIcon, drawMiniBurger } from './art.js';
import { LAYERS, stackOf } from './shared/recipes.js';
import { planBurger, WISHES } from './shared/service.js';
import { DRINKS } from './shared/business.js';
import { LESSONS } from './guidance.js';
import { paint } from './ink.js';
import { HOT_SECONDS, PRIORITY_BONUS } from './shared/flame.js';

export const colors = {
  ink:'#532f2b', soft:'#886043', paper:'#fff7dc', light:'#fffdf2', line:'#7c422c',
  peach:'#ffe2ae', red:'#c83526', pop:'#ff643e', gold:'#ffc439', teal:'#08796c', mint:'#a8efd7',
};
const {ink, soft, paper, light, line, peach, red, pop, gold, teal, mint} = colors;
export const chefArt = new Image();
chefArt.src = '/art/miso.svg';

export function label(c, str, x, y, size = 15, color = ink, align = 'left', weight = 750) {
  text(c, str, x, y, {size, color, align, weight});
}

export function box(c, x, y, w, h, fill, r = 12, edge = null, lw = 2) {
  if (w <= 0 || h <= 0) return;
  roundRect(c,x,y,w,h,r);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (edge) { c.lineWidth = lw; c.strokeStyle = edge; c.stroke(); c.lineWidth = 1; }
}

export function gradient(c, y, h, top, bottom) {
  const g = c.createLinearGradient(0,y,0,y+h);
  g.addColorStop(0,top); g.addColorStop(1,bottom);
  return g;
}

export function meter(c, x, y, w, h, ratio, color, bg = '#e9cca3') {
  box(c,x,y,w,h,bg,h/2);
  box(c,x,y,w * Math.min(1,Math.max(0,ratio)),h,color,h/2);
}

export function hover(g, b) {
  return g.inRect(g.pointer.x,g.pointer.y,b.x,b.y,b.w,b.h);
}

export function tag(c, str, x, y, w, color, bg, size = 12, height = 22) {
  box(c,x,y,w,height,bg,8);
  label(c,str,x+w/2,y+height/2+1,size,color,'center');
}

export function panelTop(c,p,title,info = '',fill = paper) {
  box(c,p.x,p.y+4,p.w,p.h,'#72342287',18);
  box(c,p.x,p.y,p.w,p.h,fill,18,line,2.5);
  const y = p.y + 20;
  box(c,p.x+14,y-7,5,15,pop,3);
  label(c,title,p.x+26,y+1,17,ink,'left',800);
  if (info) label(c,info,p.x+p.w-15,y+1,13,soft,'right');
}

export function keycap(c, g, id, str, x, y, w, h, tone = 'plain', size = 15) {
  const rect = { id,x,y,w,h };
  const hot = hover(g,rect);
  const [base, bottom, fg] = ({
    primary: ['#ff7746','#ec4029','#fffaf1'], gold:['#ffde65','#ffb731',ink],
    mint:['#4ed4b3','#1b9f8e',light], danger:['#ffe3cf','#ffbea1','#ad281d'],
    plain:[light,'#ffe6b2',ink], quiet:['#f5e6ce','#eed8b9','#8d6452'],
  })[tone];
  const top = hot ? y-2 : y;
  box(c,x,y+3,w,h,line,11);
  box(c,x,top,w,h,gradient(c,top,h,base,bottom),11,ink,1.9);
  box(c,x+8,top+3,w-16,2,'#ffffff5e',1);
  label(c,str,x+w/2,top+h/2+1,size,fg,'center',800);
  g.hits.push(rect);
}

/** Real hit target in both layouts. The meter counts down while the skill is active. */
export function fireButton(c,g,x,y,w,h) {
  const {charge,left}=g.flame;
  const on=left>0, ready=charge===100, compact=w<150;
  const rect={id:'fire',x,y,w,h};
  const top=hover(g,rect)?y-2:y;
  const fill=on?['#ff844c','#e3321b']:ready?['#fff16b','#ffb324']:['#fffde6','#ffecbf'];
  box(c,x,y+3,w,h,'#7d3926',10);
  box(c,x,top,w,h,gradient(c,top,h,...fill),10,ready?'#c93d13':ink,2);
  c.save();
  c.translate(x+(compact?14:25),top+h*.43);
  const s=(compact?.56:.88)*(ready?1+.1*Math.sin(9*g.time):1);
  c.scale(s,s); c.lineJoin='round';
  paint(c,'M-14 5Q-16-2-6-10L-5-2Q2-10-2-21Q10-17 10-4L14-9Q24 17 2 18Q-12 18-14 5Z','#ff5222',ink,2.3);
  paint(c,'M-6 9L-4 3L-1 7L4-5Q16 12 3 16Q-6 17-6 9Z','#ffec53',null);
  c.restore();
  const value=on?left.toFixed(1)+' 秒':ready?'点燃！':charge+'%';
  const str=compact?value:on?'火力全开 · 保温 '+value:ready?'火力全开   F  ·  点燃！':'火力 '+value+'  ·  绿区翻面或加料蓄力';
  label(c,str,x+w/2+(compact?9:15),top+h*.4,compact?13:on||ready?17:14,on?light:ink,'center',800);
  meter(c,x+9,top+h-11,w-18,6,on?left/HOT_SECONDS:charge/100,
    on?'#fff28c':red,on?'#9b3524':'#ddb488');
  g.hits.push(rect);
}

export function drawCounterBase(c,{W=1280,H=760}={}) {
  // A sea-glass tile surround is visible through the gutters between stations.
  c.fillStyle = '#389c91';
  c.fillRect(-8,-8,W+16,H+16);
  c.fillStyle = '#48ab99';
  for (let y=0; y<H+16; y+=42) {
    for (let x=y%84-32; x<W+12; x+=84) c.fillRect(x,y,42,42);
  }
}

function drawSpeaker(c,x,y,on) {
  c.save();
  c.translate(x,y);
  c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth=2.4; c.strokeStyle=ink;
  c.fillStyle = on ? '#ff8759' : '#e3b895';
  c.beginPath(); c.moveTo(-12,-5); c.lineTo(-7,-5); c.lineTo(0,-11); c.lineTo(0,11);
  c.lineTo(-7,5); c.lineTo(-12,5); c.closePath(); c.fill(); c.stroke();
  c.beginPath();
  if (on) {
    c.moveTo(5,-5); c.quadraticCurveTo(10,0,5,5);
    c.moveTo(9,-9); c.quadraticCurveTo(17,0,9,9);
  } else {
    c.moveTo(5,5); c.lineTo(13,-5); c.moveTo(5,-5); c.lineTo(13,5);
  }
  c.stroke(); c.restore();
}

export function drawHeader(c, g) {
  c.fillStyle = paper; c.fillRect(-8,-8,1296,73);
  c.fillStyle = line; c.fillRect(-8,65,1296,3);
  box(c,16,9,150,45,'#d7432e',13,ink,2);
  label(c,'BURGERIA',91,33,27,'#fff1b7','center',800);
  if (g.mode === 'practice') {
    label(c,'练习厨房   /   第 ' + (g.lesson+1) + ' 课',190,22,16,teal);
    label(c,LESSONS[g.lesson].title,190,45,17);
    label(c,LESSONS[g.lesson].detail,414,33,16,soft);
  } else if (g.mode === 'duel' && g.duel) {
    const d = g.duel;
    label(c,'竞速赛 · 先出 ' + d.target + ' 单',184,22,15,red);
    label(c,(g.room || '人机练习') + (g.latency ? ' · ' + g.latency + 'ms' : ''),184,44,13,soft);
    for (const [i,p] of [d.you, d.opponent].entries()) {
      const x = 367+i*216;
      label(c,i ? (p.name||'对手').slice(0,7)+(p.away?' · 掉线':'') : '我方',x,22,14,i?red:teal);
      label(c,p.served+' 单 · '+p.score+' 分',x+179,22,14,ink,'right');
      meter(c,x,37,178,10,p.served/d.target,i?pop:teal);
    }
    if (g.spectators) label(c,g.spectators+' 人围观',786,34,13,soft);
  } else {
    label(c,'Lv.'+g.level+' '+g.title,184,21,14,teal);
    meter(c,184,35,134,9,g.xp/g.xpTarget,'#24b894');
    label(c,g.xp+'/'+g.xpTarget+' XP',251,54,10,soft,'center');
    label(c,'第 '+g.day+' 天',346,21,16);
    label(c,'出餐 '+g.served+'/'+g.target,523,21,14,ink,'right');
    meter(c,346,36,177,11,(g.served+g.lost)/g.target,pop);
    const danger = g.cashWarn === 'danger';
    const cash = '¥ ' + Math.round(g.money*10)/10;
    label(c,cash,550,22,cash.length>8?16:22,danger ? red : '#925019');
    label(c,'声望 '+Math.round(g.rep),550,46,14,soft);
    const goals = g.goalSnapshot();
    const done = goals.filter(t=>t.done).length;
    const pending = goals.filter(t=>!t.done).sort((a,b)=>b.ratio-a.ratio)[0];
    label(c,'今日目标  '+done+'/'+goals.length,666,21,14,teal);
    const alert = g.queue.some(o=>o.customer.kind==='influencer');
    label(c,alert ? '网红探店 · 优先出餐' : pending ? pending.name+' '+pending.text : '已全部达成',666,45,13,alert?red:ink);
    if (g.combo>1) tag(c,g.combo+' 连击',766,10,64,red,'#ffe2a5',12);
  }
  keycap(c,g,'view',g.serving?'放回厨房':g.view==='lobby'?'去厨房':'回前厅',841,12,78,38,'gold',15);
  if (g.mode === 'practice') keycap(c,g,'retryPractice','重练',926,12,57,38,'plain',15);
  else if (g.mode === 'solo') keycap(c,g,'manage','经营',926,12,57,38,'plain',15);
  keycap(c,g,'pause','Ⅱ',990,12,38,38,'plain',17);
  keycap(c,g,'quality',g.quality>.5?'高清':'流畅',1035,12,53,38,'plain',14);
  const on=g.is3d();
  const toggle={id:'toggle3d',x:1095,y:12,w:75,h:38};
  const y=hover(g,toggle)?10:12;
  box(c,toggle.x,15,75,38,line,11);
  box(c,toggle.x,y,75,38,'#fff1c3',11,ink,1.9);
  box(c,toggle.x+(on?38:3),y+3,34,32,gradient(c,y,32,'#29b590','#08776a'),8);
  label(c,'2D',1115,y+20,14,on?soft:light,'center',800);
  label(c,g.loading3d?'…':'3D',1150,y+20,14,on?light:soft,'center',800);
  g.hits.push(toggle);
  keycap(c,g,'toggleAudio','',1177,12,38,38);
  drawSpeaker(c,1196,31,g.audio.enabled);
  keycap(c,g,'quit','×',1224,12,38,38,'danger',25);
}

export function drawStrip(c, order, g, x, y, width, height, active) {
  const types = stackOf(order.recipe);
  const plan = planBurger(order,g.stacks[order.id]);
  const stack = plan.slots;
  const cols = types.length > 7 && height >= 77 ? Math.ceil(types.length/2) : types.length;
  const rows = Math.ceil(types.length/cols);
  const size = Math.min(43,width / cols - 3, height / rows - 3);
  const next = !active ? -1 : plan.wrong >= 0 ? plan.wrong : plan.missing === plan.next && !g.tray.length && g.grill.some(Boolean) && plan.prep >= 0 ? plan.prep : plan.next;
  types.forEach((type,i)=>{
    const left = x + (i%cols)*(size+3);
    const top = y + Math.floor(i/cols)*(size+3);
    const done = stack[i]?.type === type, wrong = stack[i] && !done;
    const fill = done ? mint : wrong ? '#ffb598' : next === i ? '#ffde72' : '#ffedd0';
    const edge = done ? teal : wrong ? red : next === i ? '#c85d23' : '#eabd83';
    box(c,left,top,size,size,fill,8,edge,active && i===next ? 2.3 : 1);
    drawIcon(c,type,left+size/2,top+size/2,size*.8);
    if (plan.staged && !stack[i] && type === 'patty' && size >= 24) {
      tag(c,'留',left+size-13,top-2,15,light,'#c26020',10,15);
    }
    if (stack[i] && size >= 24) {
      box(c,left+size-12,top-2,14,14,edge,7);
      label(c,done?'✓':'×',left+size-5,top+6,11,light,'center');
    }
    if (height-size>18 && rows===1 && size>=36) {
      label(c,LAYERS[type].name,left+size/2,top+size+11,11,done?teal:soft,'center');
    }
  });
}

export function drawTickets(c,g,p) {
  const total = g.queue.length;
  const lobby = g.view === 'lobby';
  panelTop(c,p,'订单小票',total ? total > 1 && !lobby ? 'Q / E  切换订单' : total+' 单待做' : '等候接单','#f6deb2');
  const avail = p.h - 56;
  const x = p.x + 10, w = p.w - 20;
  let y = p.y + 42;
  if (!total) {
    const mid = p.x+p.w/2;
    const checking = g.restaurant.walkers.find(w=>w.stage==='order_chat');
    const near = g.restaurant.pending > 0;
    const preview = checking?.reserved || g.restaurant.walkers.find(w=>w.reserved)?.reserved;
    box(c,x,y,w,avail,paper,14,'#c98b57',1.8);
    if (preview) drawCustomer(c,preview.customer,mid,y+avail*.32,48,1);
    else if (chefArt.naturalWidth) c.drawImage(chefArt,mid-89,y+avail*.32-74,169,147);
    label(c,checking?'点气泡接单':near?'客人正在进店':'等待第一张小票',mid,y+avail*.32+100,19,ink,'center');
    label(c,lobby?'也可以先去厨房预热烤台':'点空烤位，提前煎一片肉饼',mid,y+avail*.32+132,14,soft,'center');
    if (checking) keycap(c,g,'r:order:'+checking.id,'接单 · '+checking.customer.name,mid-96,y+avail*.32+166,192,44,'gold');
    return;
  }

  const gap = 9;
  const even = (avail - gap*(total-1))/total;
  // In a six-ticket rush keep all orders accessible. Only the active one needs a full recipe.
  const dense = even < 102;
  const activeH = dense ? 117 : Math.min(even, lobby ? 206 : 184);
  const otherH = dense ? (avail - activeH - gap*(total-1))/(total-1) : activeH;

  g.queue.forEach((o,index)=>{
    const active = g.selected === index;
    const h = active ? activeH : otherH;
    const rect = {id:'ticket', index, orderId:o.id, x,y,w,h};
    const compact = h < 136;
    const tiny = h < 80;
    const ratio = Math.max(0, o.patienceLeft / o.maxPatience);
    const mood = ratio > .55 ? teal : ratio > .28 ? '#eb9120' : red;
    box(c,x,y+3,w,h,'#d99c62',13);
    box(c,x,y,w,h,active ? '#fff9e7' : hover(g,rect)?'#fffdeb':'#ffedcf',13,active ? '#d35428':'#bd8555',active ? 3:1.5);
    const cy = y+(tiny ? h/2 : compact ? 21 : 32);
    const r = tiny ? 12 : compact ? 15 : 22;
    const tx = x+r*2+24;
    drawCustomer(c,o.customer,x+r+11,cy-1,r,o.mood);
    label(c,'#'+(o.index+1)+'  '+o.customer.name,tx,cy-(tiny?0:6),compact?14:16,ink);
    const special = o.priorityLeft>0;
    const status = special?'金牌':WISHES[o.wish]?.label || (o.takeaway?'外带':o.customer.kind==='influencer'?'网红':'堂食');
    if (!tiny) {
      tag(c,status,x+w-96,cy-17,41,special?'#7e2e13':teal,special?gold:'#d8f1d9',11,19);
      meter(c,tx,cy+7,w-(tx-x)-20,6,ratio,mood);
    }
    label(c,g.mode==='practice'?'不限时':special?(tiny?'金牌 ':'')+Math.ceil(o.priorityLeft)+'s':Math.ceil(o.patienceLeft/1000)+'s',x+w-11,cy-(tiny?0:6),13,special?red:mood,'right');
    if (!tiny) {
      drawStrip(c,o,g,x+12,y+(compact?41:64),w-24,h-(compact?67:98),active);
      const sides = [];
      if (o.fries) sides.push('薯条'+(o.friesDone?' ✓':g.fryers.some(f=>f?.orderId===o.id)?' 炸中':''));
      if (o.drink) sides.push(DRINKS[o.drink].name+(g.drinkReady(o)?' ✓':''));
      label(c,sides.join('  ·  ')||'单点汉堡',x+13,y+h-15,13,sides.length?red:soft);
      const heat = g.heatOf(o);
      const timing = heat.active && g.mode === 'solo';
      const note = timing ? heat.left > 0 ? '趁热 ' + heat.left.toFixed(1) + 's' : '可正常出餐'
        : special ? '85 分 +¥' + PRIORITY_BONUS : active ? '制作中' : '切换';
      label(c,note,x+w-13,y+h-15,12,timing ? (heat.left > 0 ? red : soft) : special ? red : active ? teal : soft,'right');
    }
    g.hits.push(rect);
    y+=h+gap;
  });
  const remaining = p.y+p.h-y-12;
  if (remaining < 106) return;
  const order = g.activeOrder;
  const mid = x + w/2;
  const height = Math.min(lobby ? 233 : 144,remaining);
  box(c,x,y+2,w,height-2,'#fcebc9',14,'#e4b979',1.5);
  const large = height > 180;
  const scale = Math.min(large ? 17 : 11, (height-51) / (order.recipe.length + 1));
  const bw = Math.min(large?168:112,scale*12);
  drawMiniBurger(c,order.recipe,mid,y+height-19,bw,scale);
  label(c,'#'+(order.index+1)+'  目标成品',mid,y+22,14,soft,'center');
  if (remaining > height + 103) {
    const bottom = p.y+p.h-65;
    label(c,g.is3d()?'左右拖动地面旋转视角':'煎肉时就可以先铺配料',mid,bottom-13,16,ink,'center');
    label(c,'点熟饼补位，趁热送达有小费',mid,bottom+13,13,soft,'center');
  }
}
