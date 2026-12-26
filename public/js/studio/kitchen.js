/** One continuous 3D counter. The press, pass, prep bins and plate share
 * physical lighting, while the timer and input overlay stays pin sharp. */
import {T,TAU,angle,depth,zAt,group,at,ball,block,drum,ring,batch,texture,face,contact,lightRoom} from './kit.js';
import { makeSteam,syncSteam } from './steam.js';
import { makeSides,syncSides } from './sides.js';
import { ingredient, layerH } from './food.js';

const steel='#bac4c4',ink='#50292a', dark='#2e2632', chrome='#edf6e8';
const clamp = t => Math.min(1,Math.max(0,t));
export const grillX = i => 427 + i*126;
export const plate = {x:505,y:671,r:108};
const turn = -.21;
const plateRise = Math.cos(angle+turn);

function grain() {
  return texture(900,450,(c,w,h)=>{
    c.fillStyle='#e8a35d';c.fillRect(0,0,w,h);
    for(let i=0;i<9;i++) {
      const y=i*50;
      c.fillStyle=['#f7c577','#ecad65','#fabd74','#f6b869'][i%4];c.fillRect(0,y,w,49);
      c.fillStyle='#b96434';c.fillRect(0,y+49,w,1);
      c.fillStyle='#ffe3a7';c.fillRect(0,y+1,w,2);
      for(let j=0;j<8;j++) {
        const a=(i*79+j*233)%860;
        c.strokeStyle=j%3?'#9750252b':'#ffeaa553';c.lineWidth=1+j%3;
        c.beginPath();c.moveTo(a,y+6+j*5);
        c.bezierCurveTo(a+36,y+6+j*5,a+76,y-6+j*5,a+144,y+4+j*5);
        c.stroke();
      }
    }
  });
}

function base(scene) {
  const solid=group(scene);
  const tiles=texture(768,512,c=>{
    c.fillStyle='#438e82';c.fillRect(0,0,768,512);
    for(let i=0;i<8;i++) for(let j=0;j<6;j++){
      const x=i*96,y=j*96;
      c.fillStyle=(i+j)%2?'#71c4af':'#79cdb4';
      c.beginPath();c.roundRect(x+2,y+2,92,92,7);c.fill();
      c.fillStyle='#a5e3ca';c.fillRect(x+8,y+4,78,2);
      c.fillStyle='#5aa596';c.fillRect(x+8,y+90,78,2);
    }
  });
  tiles.wrapS=tiles.wrapT=T.RepeatWrapping;
  tiles.repeat.set(2.7,4);
  face(scene,tiles,640,-30,0,1360,1550).rotation.x=-Math.PI/2;
  const board=at(solid,616,602);
  block(board,'#99502e',0,-9,0,578,37,552,17);
  block(board,'#ffdb91',0,6,0,570,16,549,8);
  face(scene,grain(),616,14.1,zAt(602),559,539).rotation.x=-Math.PI/2;
  block(board,'#b96c35',0,13,0,551,5,514,2);
  block(board,'#ffce77',0,13.2,0,546,5,509,2);
  // Cover the inset with the same grain, leaving a routed groove at the edge.
  face(scene,grain(),616,15.9,zAt(602),542,505).rotation.x=-Math.PI/2;
  // A folded napkin sits under the plate.
  const napkin=at(scene,451,644,15);
  napkin.rotation.y=.22;
  const check=texture(192,192,c=>{
    c.fillStyle='#ffefd1';c.fillRect(0,0,192,192);
    c.fillStyle='#ee472e9e';
    for(let i=0;i<6;i++){ c.fillRect(i*32,0,16,192);c.fillRect(0,i*32,192,16); }
  });
  face(napkin,check,0,0,0,149,261).rotation.x=-Math.PI/2;
  // Opposite corners hold two little condiment mills.
  for (let i=0;i<2;i++) {
    const x=374+i*39,y=548+i*12;
    const b=at(solid,x,y,14);
    drum(b,i?'#ffe7ae':'#9e4931',0,21,0,13,36,15);
    drum(b,'#f8fbec',0,42,0,14,9,14);
    ball(b,'#e4f1eb',0,46,0,14,6,14);
    for(let j=0;j<5;j++)ball(b,ink,6*Math.sin(j*TAU/5),51,6*Math.cos(j*TAU/5),1.6);
    contact(b,0,2,0,55,47,.56);
  }
  const pass=at(solid,616,396);
  block(pass,ink,0,-3,0,573,36,141,14);
  block(pass,steel,0,8,0,566,27,137,13);
  block(pass,'#8b5340',0,17,0,557,13,124,6);
  for(let i=0;i<4;i++){
    const x=498+111*i;
    block(pass,'#ffd08a',x-616,18,4,104,19,102,8);
    block(pass,'#ad593a',x-616,21,4,99,15,96,7);
    for(let j=-3;j<=3;j++)block(pass,'#ffc573',x-616+12*j,27,6,5,4,84,2);
  }
  batch(solid);
}

function pressTool(p) {
  const b=group(p);
  block(b,steel,0,0,0,65,7,71,3.4);
  block(b,chrome,0,2,0,60,5,66,2);
  for(let i=-2;i<=2;i++)block(b,'#727b89',i*10,5,0,5,1,42);
  const handle=group(b,0,1,-25);
  handle.rotation.x=-.68;
  block(handle,steel,0,20,0,12,45,6,3);
  block(handle,ink,0,45,0,20,43,15,7);
  block(handle,'#fc5034',0,50,0,20,32,17,8);
  batch(b);
  return b;
}

function range(scene) {
  const root=at(scene,616,229);
  root.rotation.x=.21;
  const fixed=group(root);
  block(fixed,ink,0,-9,0,574,55,320,22);
  block(fixed,'#b83a22',0,-4,0,568,49,316,20);
  block(fixed,'#ff7335',0,5,0,565,29,317,13);
  block(fixed,steel,0,16,0,558,25,305,12);
  block(fixed,chrome,0,26,0,546,10,294,4);
  block(fixed,dark,0,27,0,538,13,285,6);
  for(let j=-10;j<=10;j++){
    block(fixed,'#412d36',0,34,j*12,528,6,7,2.8);
    block(fixed,'#583940',0,36,j*12+1,528,3,3);
  }
  const slots=[];
  for(let i=0;i<4;i++){
    const x=grillX(i)-616;
    if(i<3) block(fixed,'#201c26',x+63,37,1,3,3,241);
    const led=drum(root,'#ffc05b',x,38,144,6,8);
    led.rotation.x=Math.PI/2;
    const anchor=group(root,x,40,31);
    contact(anchor,0,.8,0,139,134,.94);
    for(let n=0;n<18;n++) {
      const a=n*TAU/18;
      block(fixed,'#b6957a',x+51*Math.sin(a),39,31+51*Math.cos(a),10,1.6,2.8).rotation.y=a;
    }
    const pivot=group(anchor,0,6,0);
    const burger=ingredient(pivot,'patty');
    burger.position.y=-6.5;burger.rotation.y=.53;burger.scale.setScalar(.505);
    burger.material=burger.material.clone();
    const glow=ring(anchor,'#ff7438',0,1,0,54,2.4);
    glow.material=new T.MeshBasicMaterial({color:'#ff8032'});
    const spatula=pressTool(anchor);
    led.material=new T.MeshBasicMaterial({color:'#d78433'});
    const steam=makeSteam(anchor,9,18,6,110,64);
    slots.push({pivot,burger,spatula,glow,led,steam});
  }
  batch(fixed);
  return slots;
}

function sandwich(scene) {
  const root=at(scene,plate.x,plate.y+44,23);
  root.rotation.x=-.065;
  const china=group(root);
  drum(china,'#34978c',0,13,0,141,11,131,64);
  drum(china,'#fff4cd',0,17,0,143,10,140,64);
  ring(china,'#fef9da',0,21,0,139,5,64);
  ring(china,'#16897a',0,22,0,128,2.3,64);
  drum(china,'#fbdfae',0,22,0,114,4,120,64);
  batch(china);
  china.scale.z=.79;
  contact(root,0,-7,0,327,272,.38);
  contact(root,0,24.2,0,264,252,.74);
  const base=group(root,0,23,0);
  const body=group(base);
  const lid=ingredient(base,'bun_top');
  return {body,lid,base};
}

function pantry(scene){
  const frame=at(scene,1089,425);
  block(frame,ink,0,-7,0,345,40,1243,17);
  block(frame,'#ffc979',0,1,0,338,28,1236,13);
  block(frame,'#ffe7b3',0,10,0,323,14,1216,7);
  batch(frame);
  return group(scene);
}

function bin(parent,type,x,y,h) {
  const b=at(parent,x,y+18);
  const shell=group(b);
  block(shell,'#b68754',0,19,0,75,20,(h-4)/depth,9);
  block(shell,chrome,0,24,0,73,17,(h-6)/depth,8);
  block(shell,'#b9c8bf',0,28,0,67,12,(h-14)/depth,6);
  block(shell,'#7d685e',0,31,0,63,8,(h-19)/depth,4);
  const food=group(b,0,53,45);
  food.rotation.x=.41;
  if(type==='sauce'||type==='truffle'){
    const bottle=group(food);
    bottle.rotation.x=.18;
    drum(bottle,type==='sauce'?'#fb4222':'#713e2a',0,5,0,14,36,14);
    drum(bottle,'#fffbee',0,5,0,14.5,17);
    drum(bottle,'#ffc52f',0,26,0,13,8);
    drum(bottle,'#ffa815',0,33,0,3,11,6);
    ball(bottle,'#ff8c0d',0,4,14,5,5,1);
  } else {
    for (let i=0;i<2;i++){
      const m=ingredient(food,type);
      m.position.set(i?3:-3,i*4-2,i?-7:8);
      m.scale.setScalar(.24);
      m.rotation.y=type==='cheese'?-.48+.13*i:.38*i;
    }
  }
  b.userData.shell=batch(shell);
  return food;
}

export function makeKitchen(scene,shadows) {
  scene.background=new T.Color('#5aa78d');
  const sun=lightRoom(scene,{shadows,extent:845});
  base(scene);
  const slots=range(scene);
  const {body,lid,base:baseGroup}=sandwich(scene);
  const shelf=pantry(scene);
  const warmers=slots.map((_,i)=>{
    const burger=ingredient(scene,'patty');
    burger.position.set(478+111*i,31,zAt(407));
    burger.scale.setScalar(.343);burger.rotation.y=-.45;
    return burger;
  });
  const steam=makeSteam(baseGroup,0,0,28,183,59);
  return {slots,body,lid,baseGroup,shelf,warmers,steam,sun,sides:makeSides(scene),menu:'',bins:[]};
}

function refreshBins(k,g) {
  const types=g.availableToppings, id=types.join('/');
  if (k.menu===id) return;
  k.menu=id;
  for(const b of k.shelf.children) b.userData.shell.geometry.dispose();
  k.shelf.clear();
  const h=types.length>8 ? 85 : 102;
  k.bins=types.map((type,i)=>bin(k.shelf,type,967+81*(i%4),
    120+Math.floor(i/4)*(h+7)+h/2,h));
}

export function stackScale(stack) {
  const h = 83 + stack.reduce((s,l)=>s+layerH[l.type],0);
  return Math.min(1,179/h);
}
export function topY(stack) {
  return plate.y - (28+stack.reduce((s,l)=>s+layerH[l.type],0))*stackScale(stack)*plateRise;
}

function syncLayers(k,g) {
  const stack=g.stack, live=g.drag;
  const preview=live?.mode==='squeeze' && live.coverage>0;
  const n=1+stack.length+(preview?1:0);
  const scale=stackScale(stack);
  k.baseGroup.scale.setScalar(scale);
  k.baseGroup.rotation.set(turn+.065,(k.spin || 0)+.13*Math.sin(g.elapsed*.81),0);
  // The burger opens just above a reserved slot. Translate the patty along
  // the plate and let the toppings settle on it, even during fast doubles.
  let y=0, upper=0;
  for (let i=0;i<n;i++) {
    const l=i===0 ? {type:'bun_bottom'} : i>stack.length ? live : stack[i-1];
    const key=l.type+':'+Math.round((l.coverage??1)*18);
    let o=k.body.children[i];
    if(o?.userData.key!==key) {
      while(k.body.children.length>i) k.body.remove(k.body.children.at(-1));
      o=ingredient(k.body,l.type,l.coverage);
      o.userData.key=key;
    }
    const age=g.elapsed-(l.placedAt??-1);
    const slide=l.slidIn && age<.42;
    const t=clamp(age/(slide?.42:.32));
    const rise=(1-t)**2;
    const entry=slide ? 1 - T.MathUtils.smoothstep(t,.12,.72) : 0;
    o.position.set((l.offset||0)*42-54*entry,
      y + upper + (slide?0:rise*36) - (i===0?5:0), 21*entry);
    o.scale.set(1+.06*Math.sin(t*Math.PI),i===0?1.24:1-.15*Math.sin(t*Math.PI),1);
    o.rotation.y=(i%2?.07:-.1)+rise*.45;
    o.rotation.z=slide ? -.045*entry : rise*.23;
    if (slide) upper += 12*Math.sin(t*Math.PI) - layerH[l.type]*(1-T.MathUtils.smoothstep(t,0,.26));
    y+=layerH[l.type];
  }
  while(k.body.children.length>n) k.body.remove(k.body.children.at(-1));
  k.lid.visible=g.plan.complete;
  if(k.lid.visible) {
    const last=Math.max(-1,...stack.map(l=>l.placedAt??-1));
    const t=clamp((g.elapsed-last-.075)/.38);
    k.lid.position.y=y+Math.max(0,upper)+43*(1-t)**2;
    k.lid.rotation.z=.11*(1-t);
  }
  const heat=g.heat;
  k.steam.position.y=y+(k.lid.visible?42:3);
  const plume=heat.active && stack.some(l=>l.type==='patty') ? clamp(heat.left/4) : 0;
  syncSteam(k.steam,g.elapsed,plume*.82);
}

export function syncKitchen(k,g) {
  syncSides(k.sides,g);
  refreshBins(k,g);
  const target=g.guidance;
  const types=g.availableToppings;
  k.bins.forEach((obj,i)=>{
    const focus=target.id==='shelf:'+types[i] || g.drag?.type===types[i];
    obj.position.y=focus ? 59+Math.sin(5*g.elapsed)*2 : 53;
    obj.rotation.y=focus ? .08*Math.sin(g.elapsed*3.2) : 0;
  });
  k.warmers.forEach((m,i)=>{m.visible=!!g.tray[i];});
  const t=g.elapsed;
  for(const [i,s] of k.slots.entries()) {
    const p=g.grill[i];
    const press=g.pressing(i);
    s.pivot.visible=s.glow.visible=!!p;
    s.spatula.visible=press;
    if(!p) {
      s.led.material.color.set('#d78433');
      s.steam.visible=false;
      continue;
    }
    const v=p.flipped?p.b:p.a;
    const cook=p.flipped?p.a:Math.max(.03,p.a*.95);
    const f=clamp((t-(p.flippedAt??-1))/.42);
    const flip=Math.sin(f*Math.PI);
    s.pivot.position.y=(press?3:7)+38*flip;
    // At the halfway point the two-sided patty swaps its visible grill marks.
    s.pivot.rotation.x=f<.5 ? f*Math.PI : (f-1)*Math.PI;
    s.pivot.scale.y=press?.63:1;
    const burn=clamp((Math.max(p.a,p.b)-1.06)*2.7);
    syncSteam(s.steam,t+i*7.27,.13+.51*clamp(v*1.4)+(press?.38:0)+burn*.36,burn);
    s.glow.material.color.set(v>1.03?'#fd452c':v>=.82?'#45f89d':'#ff872f').multiplyScalar(1+.33*Math.sin(t*10));
    s.led.material.color.copy(s.glow.material.color);
    s.burger.material.color.setRGB(2.3-.96*clamp(cook),2.5-1.2*clamp(cook),4.6-3.5*clamp(cook));
    if (cook>1) s.burger.material.color.multiplyScalar(Math.max(.16,1-(cook-1)*1.52));
    s.spatula.position.set(0,12+Math.sin(t*13),0);
    s.spatula.rotation.y=-.38;
  }
  syncLayers(k,g);
}
