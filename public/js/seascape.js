import { paint, oval, gloss } from './ink.js';
import { island, octopus, ship, star } from './islands.js';
import { speedboat, pickup } from './speedboat.js';
import { SeaSurface } from './sea.js';

const palettes = [
  { sky:'#50c9fb',air:'#fff6bd',back:'#7ec2bd',coast:'#388f88',deep:'#167eb7',reef:'#2dd6c2',glint:'#fffdac',sun:.32 },
  { sky:'#fc8177',air:'#ffe89a',back:'#e9977b',coast:'#99547b',deep:'#755494',reef:'#f88575',glint:'#ffef8b',sun:.7 },
  { sky:'#77aafa',air:'#fdfad1',back:'#969ccc',coast:'#57678d',deep:'#2761a3',reef:'#37d4e5',glint:'#ffc8d7',sun:.26 },
  { sky:'#1f2162',air:'#8563b4',back:'#484184',coast:'#35305c',deep:'#182669',reef:'#586cbd',glint:'#feec9f',sun:.71 },
  { sky:'#3e285d',air:'#ffa77b',back:'#a65875',coast:'#593469',deep:'#502469',reef:'#9c58a6',glint:'#ffa792',sun:.27 },
];

const clamp = v => Math.min(1,Math.max(0,v));
const TAU = Math.PI*2;
const mod = (a,b) => ((a%b)+b)%b;

function sky(c,w,top,p,t,id,s,damage,served,goal) {
  c.fillStyle = gloss(c,0,top,p.sky,p.air);
  c.fillRect(0,0,w,top+1);
  const x = w*p.sun, y = top*(id===1?.87:.61);
  const light = c.createRadialGradient(x,y,0,x,y,top*.84);
  light.addColorStop(0,p.glint+'ee'); light.addColorStop(1,p.glint+'00');
  c.fillStyle=light;
  c.fillRect(0,0,w,top);
  if(id>=3) for(let i=0;i<46;i++){
    const px = i*.618033%1*w, py = ((i*7)%31)/44*top;
    oval(c,px,py,1.5+Math.sin(i*33+t),1.5+Math.sin(i*33+t),'#fff5cd');
  }
  oval(c,x,y,.185*top,.185*top,'#fffada');
  for(let i=0;i<6;i++){
    const px = mod(i*.2*w+t*(i%2?4:-3),w+240*s)-120*s;
    c.save(); c.translate(px,(.38+(i%3)*.16)*top); c.scale(s*.82,s*.82);
    c.globalAlpha=id>=3?.13:.73;
    paint(c,'M-145 4Q-142-7-113-6Q-110-32-77-29Q-50-90 2-30Q27-33 39-12Q79-16 90 4Z','#ffffef',null);
    c.restore();
  }
  // Two parallax bands of hills and small waterside houses.
  for(let i=0;i<2;i++){
    const step=Math.max(70,122*s), of=mod(t*(5+7*i),step*2);
    c.fillStyle=i?p.coast:p.back; c.beginPath(); c.moveTo(-3*step,top+1);
    for(let a=-3;a<w/step+4;a++) {
      const px = a*step-of, h=top*(.16+.09*(a%2===0?1:0))*(i?.56:1);
      c.quadraticCurveTo(px-.45*step,top-2*h,px,top-h*.42);
    }
    c.lineTo(w+2,top+2); c.closePath(); c.fill();
  }
  for(let i=0;i<15;i++){
    const px=mod((i*.073+Math.sin(i*25)*.012)*w-t*14,w);
    if(Math.abs(px-w*.5)<w*.21) continue;
    c.save(); c.translate(px,top-4*s); c.scale(s*.82,s*.82);
    c.fillStyle=id>=3?'#44345a':'#fff0bb'; c.fillRect(-10,-17,20,17);
    paint(c,'M-14-16L-4-26H5L14-16Z',id>=3?'#905583':'#e9764c',null);
    c.fillStyle=id>=3?'#ffe790':'#609798'; c.fillRect(-6,-13,4,6); c.fillRect(2,-13,4,6); c.restore();
  }
  if(id<3) for(let i=0;i<3;i++) {
    c.save(); c.translate(w*.58+(i*31+t*12)%(w*.34),(.53-i%2*.14)*top); c.scale(s,s);
    paint(c,'M-11-4Q-4-4 0 2Q3-6 11-8',null,p.coast,2.8);
    c.restore();
  }
  c.fillStyle=p.glint+'bd'; c.fillRect(0,top-1,w,2);
  if(id===4 && served<goal){
    c.save(); c.translate(w*.5,top+4*s);
    const scale=s*(1.04-served*.06);
    c.scale(scale,scale); octopus(c,t,damage);
    for(let i=0;i<goal;i++) {
      oval(c,(i-(goal-1)/2)*21,-7,8,7,i<served?'#713058':'#ffdc48','#61224d',2);
    }
    c.restore();
  }
}

function scenery(c,w,top,h,t,id,s) {
  for(const side of [-1,1]) {
    const far = side===1 ? (id===4?1:id) : (id+1)%4;
    const progress = mod(t/8+(side===1?.14:.68),1);
    const z = progress*progress;
    const x = w*.5+side*(w*(.28+.32*z)+80*s*z);
    const posY = top+h*(.007+z*.29);
    const size = (.39+1.03*z)*s;
    island(c,far,x,posY,size,t);
    ship(c,w*(.5+.23*side)+s*Math.cos(t*.6)*16,top+(13+3*Math.cos(t))*s,.55*s);
  }
}

function lanes(c,w,h,top,line,step,s,t,power,boat) {
  const x=w*.5;
  const k=(h-top)/(line-top);
  const laneWidth = p => step*(.285+p*.715);
  const side = laneWidth(k);
  // Keep the steering lanes legible even on a low-contrast display.
  for(let i=0;i<3;i++){
    const a=i-1.5,b=a+1;
    c.beginPath();
    c.moveTo(x+a*laneWidth(0),top);
    c.lineTo(x+b*laneWidth(0),top);
    c.lineTo(x+b*side,h); c.lineTo(x+a*side,h);
    c.closePath(); c.fillStyle=i===boat?'#cafff419':'#102d820c'; c.fill();
  }
  for(const j of [-1.52,-.5,.5,1.52]){
    const outside=Math.abs(j)>1;
    c.beginPath(); c.moveTo(x+j*laneWidth(0),top);
    c.lineTo(x+j*side,h);
    c.strokeStyle=outside?'#fffce7ac':'#d1ffff62';
    c.lineWidth=Math.max(1,s*(outside?3:2)); c.stroke();
    for(let i=0;i<10;i++){
      const d=mod(i*.1+t*.25,1), z=d*d*k;
      const xx=x+j*laneWidth(z), yy=top+z*(line-top);
      const r=(.18+z)*s;
      if(outside) {
        oval(c,xx,yy,11*r,4*r,'#14669b88');
        oval(c,xx,yy-6*r,8*r,9*r,'#ff6643','#743727',1.7*r);
        oval(c,xx,yy-7*r,7.8*r,2*r,'#fff1bf');
      } else {
        c.beginPath(); c.moveTo(xx,yy);
        c.lineTo(xx+j*10*r,yy+21*r);
        c.strokeStyle='#ffffffcf'; c.lineWidth=3*r; c.stroke();
      }
    }
  }
  if(power) {
    c.save(); c.globalAlpha=power*.8;
    for(let i=0;i<24;i++){
      const z=mod(i*.115+t*1.5,1), off=(i%2?1:-1)*(.22+mod(i*.33,.7));
      c.beginPath(); c.moveTo(w*(.5+off*z),top+z*h*.92);
      c.lineTo(w*(.5+off*(z+.19)),top+(z+.19)*h*.92);
      c.strokeStyle=i%3?'#fff6a170':'#e2fffdbe'; c.lineWidth=1+(i%4)*s; c.stroke();
    }
    c.restore();
  }
}

function wake(c,x,y,s,t,power) {
  c.save(); c.translate(x,y); c.scale(s,s);
  oval(c,0,1,65,26,'#06365752');
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    for(let i=0;i<26;i++){
      const d=mod(i*.283+t*(1.2+power*.6),1);
      const px=48+d*(37+Math.sin(i*3)*29);
      const py=-12+d*156-Math.abs(Math.sin(i*7))*40*Math.sin(Math.PI*d);
      c.globalAlpha=(1-d)*.9;
      oval(c,px,py,3+i%6,6+i%7,i%2?'#90ffed':'#fffde8',null,0,-.55);
    }
    c.restore();
  }
  c.restore();
}

function eventEffects(c,g,w,line,step,s,motion) {
  for(const event of g.events) {
    const age=(g.time-event.at)/875;
    if(age>1 || age<0) continue;
    const x=w/2+(event.lane-1)*step, failed=['miss','hit'].includes(event.kind);
    const accent=failed?'#ffb695':event.kind==='delivery'?'#a1ffae':'#ffed6b';
    c.save(); c.translate(x,line); c.scale(s,s);
    c.globalAlpha=clamp((1-age)*2.7);
    if(motion) for(let i=0;i<10;i++) {
      const theta=i*TAU/10+age*.8, r=(age+.15)*(86+i%4*12);
      if(i%3) oval(c,Math.sin(theta)*r,Math.cos(theta)*r-23,3,7,accent,null,0,-theta);
      else star(c,Math.sin(theta)*r,Math.cos(theta)*r-23,8*(1-age)+3);
    }
    const label=(event.text||'')+(event.points?' +'+event.points:'');
    c.font='800 26px "Baloo 2", "Microsoft YaHei", sans-serif';
    c.textAlign='center'; c.lineWidth=6; c.strokeStyle='#572d2b'; c.fillStyle=accent;
    const rise=-35-age*32;
    const side=event.lane===2?-1:1;
    c.translate(side*Math.min(step*.51/s,156),0);
    c.strokeText(label,0,rise,step*.76/s); c.fillText(label,0,rise,step*.76/s);
    c.restore();
  }
}

const LOOKAHEAD=4000;
export class Seascape {
  constructor(canvas,water) {
    this.canvas=canvas;
    this.c=canvas.getContext('2d');
    this.sea=new SeaSurface(water);
    this.motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  draw(game,paintId,live=null) {
    const {canvas,c,motion,sea}=this;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(3100000/(w*h)));
    const cw=Math.round(w*ratio),ch=Math.round(h*ratio);
    if(canvas.width!==cw||canvas.height!==ch) {canvas.width=cw;canvas.height=ch;}
    c.setTransform(cw/w,0,0,ch/h,0,0); c.clearRect(0,0,w,h);
    c.lineJoin=c.lineCap='round';
    const g=game,t=g.time/1000;
    const s=Math.min(w/555,h/760);
    const top=Math.round(h*(w<h?.265:.255));
    const y=h*.819;
    const line=y-s*85;
    const step=this.step=Math.min(w*.271,h*.406);
    const boatX=w/2+(g.position()-1)*step;
    const lean=g.lane-g.position(Math.max(0,g.time-45));
    const power=g.active ? clamp((g.boostEnd-g.time)/270) : 0;
    const latest=kind=>g.events.findLast(e=>e.kind===kind)?.at ?? -100000;
    const flash=clamp(1-(g.time-latest('hit'))/440);
    const damage=clamp(1-(g.time-latest('delivery'))/620);
    const palette=palettes[g.id];
    sea.draw(c,w,h,top,t,palette,boatX,y,power);
    sky(c,w,top,palette,t,g.id,s,damage,g.delivered,g.route.goal);
    scenery(c,w,top,h,t,g.id,s);
    lanes(c,w,h,top,line,step,s,t,motion?power:0,g.lane);
    // Render from far to near. All lanes meet their checkpoint at exactly time == at.
    for(let i=Math.min(g.gates.length-1,g.index+6);i>=g.index;i--) {
      const gate=g.gates[i], dt=gate.at-g.time;
      if(dt>LOOKAHEAD) continue;
      const f=dt/LOOKAHEAD;
      const z=(1-f)/(1+f*.84);
      const width=step*(.285+z*.715);
      c.globalAlpha=clamp((1-f)*9);
      for (let j=0;j<3;j++){
        pickup(c,gate.cells[j],w*.5+(j-1)*width,top+(line-top)*z,
          s*(.37+.77*z),t,gate,i,g.cargo);
      }
    }
    c.globalAlpha=1;
    if(live) {
      // A smaller ghost lets both players share a lane without hiding a pickup.
      const laneX=w/2+(live.position()-1)*step;
      const together=clamp(1-Math.abs(laneX-boatX)/(step*.87));
      const offset=Math.min(step*.47,116*s)*together;
      const rivalX=laneX+(live.rival.lane===2?-offset:offset);
      const ghostY=y-37*s;
      c.save(); c.globalAlpha=.73;
      speedboat(c,rivalX,ghostY,s*.57,t,0,(paintId+2)%4,false,live.rival.active);
      c.globalAlpha=.96;
      c.fillStyle='#763774'; c.strokeStyle='#fff6d3'; c.lineWidth=4*s;
      c.font='900 '+Math.max(10,16*s)+'px "Microsoft YaHei",sans-serif'; c.textAlign='center';
      const label=live.label || '对手';
      c.strokeText(label,rivalX,ghostY+31*s); c.fillText(label,rivalX,ghostY+31*s);
      c.restore();
    }
    const flight=g.jumping?Math.sin(Math.PI*(g.airEnd-g.time)/1350):0;
    wake(c,boatX,y,s,t,power);
    const bob=motion?Math.sin(t*7)*2+flash*Math.sin(t*76)*8:0;
    speedboat(c,boatX,y+s*(bob-flight*78),s*(1+flight*.13),t,lean,paintId,g.shield,power);
    eventEffects(c,g,w,line,step,s,motion);
    if(flash && motion) { c.fillStyle='rgba(255,59,40,'+flash*.19+')'; c.fillRect(0,0,w,h); }
  }
}
