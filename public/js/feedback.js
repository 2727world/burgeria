/** Feedback is anchored to the same live controls on both layouts. */
import { box, colors, gradient, label, tag } from './counter.js';
const {ink,light,teal,paper,red,gold} = colors;

export function pressure(c,x,y,scale,t) {
  c.save();
  c.translate(x,y + Math.cos(t*19)*1.1);
  c.scale(scale,scale);
  c.lineWidth=2.2;
  for (const side of [-1,1]) {
    c.strokeStyle='#ffdb65';
    for (let i=0;i<4;i++) {
      const a = (t*2.6+.27*i)%1;
      c.globalAlpha=1-a;
      const px=side*(33+15*a),py=(i-1.5)*8-18*Math.sin(a*2.2);
      c.beginPath(); c.moveTo(px,py);c.lineTo(px+side*6,py-4);c.stroke();
    }
  }
  c.globalAlpha=1;
  c.rotate(.32);
  box(c,-31,-19,61,35,'#785043',8,ink,2);
  box(c,-31,-23,61,35,gradient(c,-23,35,'#fff5df','#a9b6c3'),8,ink,2);
  for(let i=-2;i<=2;++i) box(c,i*9-2,-15,4,21,'#7b7774',2);
  box(c,-5,-45,10,27,'#ffefc8',4,ink,2);
  box(c,-9,-65,18,28,'#e24526',6,ink,2);
  box(c,-5,-61,4,17,'#ff8b46',3);
  c.restore();
}

export function feedback(c,g) {
  if (g.paused || g.restaurant.shopOpen) return;
  const phone=!!g.phone;
  if (g.view==='kitchen') {
    for(const f of g.actionFx) {
      const p=(g.time-f.t)/.81;
      if(p>=1) continue;
      const hit=g.hits.find(h=>h.id===f.id && (h.index??0)===f.index);
      const anchor=f.id==='board' ? {x:g.assemblyZone().cx,y:g.assemblyZone().top-23} :
        hit && {x:hit.x+hit.w/2,y:hit.y+13};
      if (!anchor) continue;
      const width=f.text.length*(phone?13:16)+22;
      c.save();
      c.globalAlpha=Math.min(1,(1-p)*4);
      c.translate(anchor.x,anchor.y-15*(1-Math.pow(1-p,3)));
      const pop=1+.16*Math.sin(Math.min(1,p*3)*Math.PI);
      c.scale(pop,pop);
      for(let k=0;k<8;k++) {
        const angle=k*Math.PI/4;
        const r=23+p*33;
        box(c,Math.cos(angle)*r*1.54,Math.sin(angle)*r,4,4,gold,2);
      }
      box(c,-width/2,-13,width,27,f.good?teal:red,12,'#fff3c3',2);
      label(c,f.text,0,1,phone?13:16,light,'center');
      c.restore();
    }
  }
  const r=g.receipt;
  if(!r || g.serving || g.view!=='lobby' || g.time-r.t>1.86) return;
  const a=(g.time-r.t)/1.86;
  const w=phone?320:395;
  c.save();
  c.globalAlpha=Math.min(1,(1-a)*4);
  c.translate(phone?210:482, (phone?89:113)-18*Math.pow(Math.max(0,1-10*a),2));
  const s=1-.16*Math.pow(Math.max(0,1-a*9),2);
  c.scale(s,s);
  box(c,-w/2,-31,w,69,'#62311d59',20);
  box(c,-w/2,-35,w,68,paper,19,ink,2.6);
  const x=-w/2+11,positive=r.score>=85;
  box(c,x,-26,61,50,positive?teal:red,13);
  label(c,r.score+'分',x+30,0,18,light,'center');
  label(c,r.name+' · '+r.review,x+72,-11,phone?14:16,ink);
  const parts=[];
  if (r.streak>1) parts.push(r.streak+' 连击');
  if (r.fresh) parts.push('趁热 +¥'+r.fresh);
  if (r.bonus) parts.push('金牌 +¥'+r.bonus);
  label(c,parts.join('  ') || '经验 +'+r.xp,x+72,13,phone?11:13,teal);
  tag(c,'+¥'+r.pay,w/2-(phone?77:91),-20,phone?67:80,ink,gold,phone?18:22,40);
  c.restore();
}
