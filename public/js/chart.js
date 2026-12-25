import { ROUTES } from './shared/voyage.js';
import { island, ship } from './islands.js';
import { paint, oval } from './ink.js';

const positions=[[.163,.705],[.314,.32],[.49,.655],[.677,.316],[.855,.667]];
const mobile=[[.166,.701],[.243,.277],[.495,.615],[.720,.262],[.85,.704]];

export const medal=filled=>'<svg class="ico '+(filled?'':'empty')+'" aria-hidden="true"><use href="/art/icons.svg#medal"/></svg>';

function compass(c,x,y,s) {
  c.save(); c.translate(x,y); c.scale(s,s); c.globalAlpha=.64;
  oval(c,0,0,37,37,'#0a7cae20','#e7fff7',2.5);
  for(let i=0;i<8;i++){
    c.rotate(Math.PI/4);
    const size = i%2 ? 1 : .65;
    c.save(); c.scale(size,size);
    paint(c,'M0-48L10-9L0 0L-10-9Z','#fffadc','#f7ffed',2);
    paint(c,'M0-48L10-9L0 0Z','#1597ac',null);
    c.restore();
  }
  oval(c,0,0,6,6,'#1597ac','#fffadc',2);
  c.restore();
}

function foam(c,w,h,scale) {
  c.save();
  for(let i=1;i<121;i++) {
    const x=(i*1.618034%1)*w, y=(i*.31831%1)*h;
    c.save(); c.translate(x,y);
    c.scale(scale,scale);
    if(i%6) {
      c.globalAlpha=.39;
      paint(c,'M-13 0Q-7 6 0 0Q7 6 13 0',null,'#effffd',2.5);
    }else{
      paint(c,'M-3-2L0-12L3-2L11 0L3 3L0 12L-3 3L-11 0Z','#eeffffc9',null);
    }
    c.restore();
  }
  c.restore();
}

export function drawChart(canvas,buttons,selected,progress,unlocked) {
  const w=canvas.clientWidth, h=canvas.clientHeight;
  if(!w||!h) return;
  const portrait=matchMedia('(orientation: portrait)').matches;
  const ratio=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(w*ratio);
  canvas.height=Math.round(h*ratio);
  const c=canvas.getContext('2d');
  const s=Math.min(w/(portrait?800:820),h/565);
  c.scale(ratio,ratio); c.lineJoin=c.lineCap='round';
  const sites=(portrait?mobile:positions).map(([x,y])=>[x*w,y*h]);
  foam(c,w,h,s);
  compass(c,.106*w,.203*h,1.1*s);
  ship(c,.375*w,.87*h,1.08*s); ship(c,.53*w,.17*h,.77*s);
  const path = new Path2D();
  path.moveTo(...sites[0]);
  for(let i=1;i<sites.length;i++){
    const [x,y]=sites[i-1], [a,b]=sites[i], dir=i%2?-1:1;
    path.bezierCurveTo(x+w*.12,y+dir*49*s,a-w*.12,b-dir*49*s,a,b);
  }
  c.setLineDash([11*s,16*s]);
  c.lineWidth=10*s; c.strokeStyle='#07627a85'; c.stroke(path);
  c.lineWidth=5.7*s; c.strokeStyle='#fff6cd'; c.stroke(path); c.setLineDash([]);
  for(const [i,[x,y]] of sites.entries()){
    const chosen=i===selected, score=progress[i], locked=i>unlocked;
    c.save();
    if(chosen) {
      const glow=c.createRadialGradient(x,y-24*s,40*s,x,y-24*s,162*s);
      glow.addColorStop(0,'#ffef79e0'); glow.addColorStop(1,'#ffee8100');
      c.fillStyle=glow; c.fillRect(x-162*s,y-187*s,324*s,324*s);
      oval(c,x,y,126*s,43*s,'#ffdd4a88','#fff7b6',6*s);
    }
    island(c,i,x,y-16*s,chosen?1.06*s:.92*s);
    c.restore();
    const button=buttons[i];
    const font=Math.max(portrait?11:10,Math.min(portrait?22:32,21.4*s));
    Object.assign(button.style,{left:x+'px',top:y+'px',width:(215*s)+'px',
      height:Math.max(font*7.8,224*s)+'px',fontSize:font+'px'});
    button.setAttribute('aria-pressed',String(chosen));
    button.classList.toggle('locked',locked);
    button.setAttribute('aria-label',(i+1)+' '+ROUTES[i].name+' '+(locked?'待解锁':score.stars+' 星'));
    button.innerHTML='<b><em>'+(locked?'<i class="v-lock"></i>':i+1)+'</em>'+ROUTES[i].name+
      '</b><span>'+[0,1,2].map(k=>medal(score.stars>k)).join('')+'</span>';
  }
}
