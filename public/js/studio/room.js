/** A sunny, open-front miniature diner. All furnishings use physical space.
 * Tables, meals, customers and their bubbles share the layout of the 2D room. */
import {T,TAU,group,at,zAt,ball,block,drum,ring,batch,contact,texture,face,lightRoom} from './kit.js';
import { makeChef,moveChef,makeGuest,moveGuest } from './people.js';
import { littleBurger } from './food.js';
import { TABLES } from '../restaurant.js';
import { bay } from '../diner.js';

const red='#e44328', sea='#0b9e90', aqua='#3db9a3', deep='#126057', milk='#fff5cf';
const ink='#633127', timber='#b6612f', wood='#e69542', gold='#ffb624', metal='#c0e0ce';
const sides=[-1,1];

function lettering(p,text,x,y,z,w,h,fill=milk,base=red,edge=ink) {
  const map=texture(Math.round(w*4),Math.round(h*4),(c,W,H)=>{
    c.beginPath(); c.roundRect(2,2,W-4,H-4,Math.min(33,H*.26));
    c.fillStyle=base;c.fill();c.lineWidth=6;c.strokeStyle=edge;c.stroke();
    c.textAlign='center';c.textBaseline='middle';
    c.font='900 '+Math.floor(H*.72)+'px "Baloo 2","Microsoft YaHei",sans-serif';
    c.fillStyle=fill;c.fillText(text,W*.5,H*.54,W*.92);
  });
  return face(p,map,x,y,z,w,h,{alpha:true,flat:true});
}

function floor(scene) {
  const tile=texture(1600,1600,(c,w,h)=>{
    c.fillStyle='#c68550';c.fillRect(0,0,w,h);
    const s=100;
    for(let i=0;i<16;i++)for(let j=0;j<16;j++){
      const x=i*s,y=j*s;
      const bright=(i+j)%2===0;
      const g=c.createLinearGradient(x,y,x+s,y+s);
      g.addColorStop(0,bright?'#fff4c3':'#ffbd76');
      g.addColorStop(1,bright?'#ffdfa1':'#f69f5c');
      c.fillStyle=g;c.beginPath();c.roundRect(x+.65,y+.65,s-1.3,s-1.3,4);c.fill();
      c.fillStyle='#fff6dd82';c.fillRect(x+4,y+2,s-8,2.5);
      if((i*5+j*3)%15===0) {
        c.fillStyle='#bb603224';
        for(let k=0;k<6;k++){
          c.beginPath();c.ellipse(x+35+k*4,y+45+Math.cos(k)*11,2.5,2.5,0,0,TAU);c.fill();
        }
      }
    }
    // Afternoon window reflections projected across the tiles.
    for(let i=0;i<4;i++){
      const x=222+i*154;
      const g=c.createLinearGradient(0,478,0,1370);
      g.addColorStop(0,'#fffce444');g.addColorStop(1,'#fff5d300');
      c.fillStyle=g;
      c.beginPath();c.moveTo(x,430);c.lineTo(x+139,430);c.lineTo(x+575,1370);c.lineTo(x+440,1370);c.fill();
    }
    const edge=c.createLinearGradient(0,405,0,610);
    edge.addColorStop(0,'#632e268e');edge.addColorStop(1,'#893e2000');
    c.fillStyle=edge;c.fillRect(0,300,w,350);
    const v=c.createRadialGradient(730,871,250,740,905,1020);
    v.addColorStop(0,'#fff5c600');v.addColorStop(1,'#9d401b49');
    c.fillStyle=v;c.fillRect(0,0,w,h);
  });
  const ground=face(scene,tile,485,0,zAt(395),1028,1540);
  ground.rotation.x=-Math.PI/2;
  const trim=group(scene);
  for (const d of sides) {
    block(trim,'#a86136',485+d*523,20,zAt(500),110,45,995,6);
    block(trim,timber,485+d*463,12,zAt(500),14,25,965,4);
    block(trim,gold,485+d*462,26,zAt(500),10,4,965,2);
    block(trim,red,485+d*451,1,zAt(505),3,1,931);
  }
  const mat=at(scene,453,716,1.5);
  const map=texture(500,230,(c,w,h)=>{
    for (const [color,pad] of [[ink,0],['#17635a',8],['#ece3aa',16],['#219389',21]]) {
      c.fillStyle=color;c.beginPath();c.roundRect(pad,pad,w-2*pad,h-2*pad,46);c.fill();
    }
    c.fillStyle=milk;c.font='900 84px "Baloo 2",sans-serif';c.textAlign='center';
    c.fillText('OPEN',w*.5,h*.64);
    for(let j=0;j<2;j++){c.font='900 41px sans-serif';c.fillText('★',j?422:78,138);}
  });
  face(mat,map,0,0,0,140,109,{alpha:true,flat:true}).rotation.x=-Math.PI/2;
  batch(trim);
}

function plant(parent,x,y,z,scale=1,flowers=false) {
  const p=group(parent,x,y,z);p.scale.setScalar(scale);
  drum(p,flowers?milk:red,0,14,0,20,28,15);
  drum(p,flowers?gold:milk,0,27,0,22,7,22);
  drum(p,'#714130',0,31,0,18,2);
  for(let i=0;i<9;i++){
    const branch=group(p,0,31,0);
    branch.rotation.y=i*TAU/9;
    const h=flowers?15:23+8*(i%3);
    const color=['#007966','#50b441','#2db06e'][i%3];
    const leaf=ball(branch,color,0,h*.55,16,10,h,.14*h);
    leaf.rotation.x=.54+.41*Math.sin(i*10);
    if(flowers && i%3===0) {
      drum(branch,'#328551',0,17,5,1.65,37);
      const bloom=group(branch,0,39,5);
      bloom.rotation.x=-.53;
      for(let j=0;j<5;j++)ball(bloom,red,9*Math.sin(j*TAU/5),9*Math.cos(j*TAU/5),0,6.3,6.3,5);
      ball(bloom,gold,0,0,4,7);
    }
  }
  contact(p,0,.3,0,76,63,.58);
}

function awning(root,x,y,z,width,n) {
  const frame=group(root,x,y,z);
  for(let i=0;i<n;i++) {
    const w=width/n;
    const slab=group(frame,(i-(n-1)/2)*w,0,0);slab.rotation.x=.32;
    const c=i%2?milk:red;
    block(slab,c,0,0,0,w-.7,11,41,3);
    block(slab,c,0,-5,19,w,18,12,6);
    ball(slab,c,0,-12,19,w/2,7,6);
  }
  return frame;
}

function windows(scene,room,wall) {
  const map=texture(1200,650,(c,w,h)=>{
    const sky=c.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,'#66d0ee');sky.addColorStop(.58,'#fef5c0');sky.addColorStop(.6,'#10aca7');sky.addColorStop(1,'#007e96');
    c.fillStyle=sky;c.fillRect(0,0,w,h);
  });
  const clock={value:0}, dusk={value:0};
  room.glass={clock,dusk};
  function paint() {
    if(!bay.naturalWidth) return;
    const c=map.image.getContext('2d');
    c.drawImage(bay,0,0,1200,650);
    c.fillStyle='#fffcea30';
    for(const x of [215,264,810]) {
      c.beginPath();c.moveTo(x,0);c.lineTo(x+34,0);c.lineTo(x-249,650);c.lineTo(x-283,650);c.fill();
    }
    map.needsUpdate=true;
  }
  if (bay.complete) paint(); else bay.addEventListener('load',paint,{once:true});
  for (let i=0;i<2;i++) {
    const b=group(scene,354,0,wall);
    const w=i?402:350,h=i?196:155,y=i?128:141;
    block(b,ink,0,y,19,w+26,h+24,15,7);
    block(b,wood,0,y,28,w+18,h+16,13,6);
    const window=face(b,map,0,y,36,w,h,{flat:true});
    window.name='Bay';
    // Distort only UVs between the horizon and the near seawall. Keep the
    // lighthouse still, and color the sky and its reflections as service ends.
    window.material.onBeforeCompile = shader => {
      shader.uniforms.uServiceTime=clock;
      shader.uniforms.uDusk=dusk;
      shader.fragmentShader='uniform float uServiceTime; uniform float uDusk;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', `
          vec2 bayUV=vMapUv;
          float water=smoothstep(.14,.19,bayUV.y)*(1.-smoothstep(.36,.44,bayUV.y));
          float ripple=sin(bayUV.y*118.+.7*sin(13.*bayUV.x)+uServiceTime*2.3);
          float glint=sin(37.*bayUV.x+9.*ripple+uServiceTime*1.36);
          bayUV.x+=.0045*water*ripple;
          vec3 bay=texture2D(map,bayUV).rgb;
          float height=smoothstep(.32,.95,bayUV.y);
          vec3 sky=mix(vec3(1.,.43,.18),vec3(.37,.16,.62),height);
          vec3 late=mix(bay*vec3(1.23,.57,.59),sky,.43*smoothstep(.39,.72,bayUV.y));
          late+=vec3(1.,.52,.18)*.58*exp(-55.*dot(bayUV-vec2(.58,.68),bayUV-vec2(.58,.68)));
          vec3 color=mix(bay,late,uDusk);
          color+=vec3(1.,.88,.49)*water*smoothstep(.78,1.,ripple*glint)*.78;
          diffuseColor.rgb*=color;
        `);
    };
    for(const x of [-w*.25,0,w*.25])block(b,milk,x,y,39,6,h,8,2);
    block(b,wood,0,y-h/2-3,41,w+27,13,42,5);
    block(b,milk,0,y-h/2,41,w+24,8,42,4);
    plant(b,-w*.39,y-h/2+4,52,.54,true);
    plant(b,w*.37,y-h/2+4,52,.55,true);
    batch(b);
    if(i) room.decor.window=b;
    else room.window=b;
  }
}

function signage(scene,wall,room) {
  const fixed=group(scene,0,0,wall);
  block(fixed,'#c17949',485,161,-12,1260,355,18);
  block(fixed,deep,485,107,0,937,243,14);
  block(fixed,'#ffcb73',485,142,9,935,181,13);
  for(let i=0;i<46;i++) {
    block(fixed,'#ffe594',30+i*21,140,16,5,193,2);
    block(fixed,i%2?sea:aqua,30+i*21,26,18,21,53,9,3);
  }
  block(fixed,timber,485,58,24,939,11,12,4);
  block(fixed,milk,485,63,25,939,6,14,3);
  block(fixed,ink,485,6,18,940,13,12,4);
  windows(scene,room,wall);
  awning(fixed,354,224,47,387,13);
  // The takeaway counter and bakery window.
  block(fixed,ink,91,124,27,124,145,27,10);
  block(fixed,red,91,124,41,116,141,16,8);
  block(fixed,'#853f28',91,114,49,103,102,11,5);
  awning(fixed,91,198,54,126,5);
  lettering(fixed,'外 带',91,147,67,98,38);
  for(let i=0;i<3;i++){
    const x=55+i*36;
    block(fixed,'#ffcb73',x,86,68,31,40,19,4);
    block(fixed,'#fa9f48',x,106,68,30,8,18,3);
    ring(fixed,ink,x,108,68,8,2).rotation.x=0;
    ball(fixed,red,x,86,77,7,8,1.5);
  }
  block(fixed,'#fff0bd',90,60,63,131,11,57,4);

  // A miniature illuminated menu with physical food and brass corner screws.
  block(fixed,ink,704,148,29,274,145,22,11);
  block(fixed,wood,704,148,40,265,139,17,8);
  block(fixed,'#124943',704,148,47,250,128,13,6);
  const emblem=group(scene,632,111,wall+73);
  littleBurger(emblem,0,0,0,43);batch(emblem);room.emblem=emblem;
  for (const [i,name] of ['招牌芝士堡','黄金脆薯','冰柠汽水'].entries()) {
    lettering(fixed,name+'    '+[26,12,8][i],747,163-27*i,56,132,26,'#ffdf90','#124943','#124943');
  }
  lettering(fixed,'★  BURGERIA  ★',705,201,62,221,44,milk,red,'#ffc357');
  for(const d of sides) for (const k of sides) ball(fixed,gold,705+d*119,148+k*57,55,3.7);
  const clock=group(fixed,892,169,31);
  drum(clock,red,0,0,0,40,18).rotation.x=Math.PI/2;
  drum(clock,milk,0,0,10,34,5).rotation.x=Math.PI/2;
  for(let i=0;i<12;i++){
    const a=i*TAU/12;
    ball(clock,ink,Math.sin(a)*28,Math.cos(a)*28,14,i%3?1.5:2.7);
  }
  const hands=group(scene,892,169,wall+47);
  const small=group(hands),big=group(hands);
  block(small,ink,0,9,0,4,18,3,1.5);
  block(big,sea,0,12,2,3,24,3,1);
  ball(hands,red,0,0,4,4);
  room.hands=[small,big];
  block(fixed,wood,895,61,52,119,11,55,5);
  for (let i=0;i<3;i++){
    const x=867+i*25;
    drum(fixed,[red,sea,gold][i],x,85,52,10,39);
    drum(fixed,milk,x,104,52,7,6);
    drum(fixed,ink,x,111,52,2,9,4);
    drum(fixed,milk,x,85,52,10.4,12);
  }
  batch(fixed);
}

function stool(g,x,z) {
  contact(g,x,.8,z,61,62,.66);
  drum(g,ink,x,3,z,16,5);
  drum(g,metal,x,6,z,14,6,16);
  drum(g,'#d38636',x,16,z,5,23);
  ring(g,metal,x,16,z,13,1.5,20);
  drum(g,ink,x,27,z,20,5);
  drum(g,red,x,33,z,19,9,21);
  ball(g,'#ff5b30',x,37,z,19,4.5,19);
}

function table(scene,t) {
  const root=at(scene,t.x,t.y);
  const base=group(root);
  const r=t.r;
  contact(base,0,.2,2,r*3.3,r*3.3,.45);
  contact(base,0,.7,0,87,83,.77);
  drum(base,ink,0,4,0,21,8,26);
  drum(base,timber,0,21,0,10,34);
  drum(base,ink,0,40,0,r,9,r-4);
  drum(base,'#d47735',0,46,0,r+1,9);
  drum(base,'#ffcf83',0,51,0,r,5);
  ring(base,milk,0,54,0,r-4,1.8);
  for (const d of sides) {
    stool(base,d*(r+22),10);
    drum(base,ink,d*r*.57,54,5,15,2.4);
    drum(base,milk,d*r*.57,56,5,15,2.4);
    drum(base,'#fedd9a',d*r*.57,57,5,11,2);
  }
  plant(base,0,54,-14,.42,true);
  batch(base);
  const cloth=group(root);
  drum(cloth,'#e13929',0,50,0,r+1.6,9,r+3);
  const cover=texture(256,256,(c,w,h)=>{
    c.beginPath();c.arc(w*.5,h*.5,127,0,TAU);c.clip();
    c.fillStyle='#fffbcc';c.fillRect(0,0,w,h);c.fillStyle='#e94131a2';
    for(let i=0;i<w;i+=44){c.fillRect(i,0,22,h);c.fillRect(0,i,w,22);}
  });
  face(cloth,cover,0,54.8,0,2*r+5,2*r+5,{alpha:true}).rotation.x=-Math.PI/2;
  const dishes=group(root);
  for (const d of sides) {
    const x=d*r*.57;
    drum(dishes,'#ddd9bf',x,59,5,14,3);
    for(let k=0;k<3;k++)ball(dishes,'#9a5627',x-6+5*k,61,4-k%2*4,2.3,1.3,2.2);
    drum(dishes,red,x,64,-12,5,13,4);
  }
  batch(dishes);
  const meals=sides.map(d=>{
    const meal=littleBurger(root,d*r*.57,58,4,14);
    batch(meal);
    // Model units were baked relative to the miniature. Keep a unit wrapper
    // for the bite animation so meal size never depends on its cached scale.
    const pivot=group(root,...meal.position.toArray());
    meal.position.set(0,0,0);pivot.add(meal);
    return pivot;
  });
  Object.assign(root.userData,{cloth,dishes,meals});
  return root;
}

function counter(scene,room) {
  const g=at(scene,738,524);
  const top=group(g,0,-30,0);
  const fixed=group(g);
  fixed.scale.set(1,.75,.65);
  contact(fixed,0,.5,0,560,300,.51);
  block(fixed,ink,0,40,0,384,80,143,18);
  block(fixed,deep,0,47,1,387,79,145,16);
  block(fixed,aqua,0,53,4,380,63,146,15);
  for (let i=0;i<22;i++)block(fixed,sea,-169+16*i,50,77,6,56,4,2);
  for(const y of [17,81]) block(fixed,gold,0,y,77,367,4,5,2);
  block(fixed,ink,0,96,0,402,24,177,12);
  block(fixed,wood,0,105,0,399,19,178,9);
  block(fixed,'#ffd180',0,112,0,397,13,177,6);
  block(fixed,ink,0,48,85,173,57,13,6);
  lettering(fixed,'★  点 单 台  ★',0,49,93,170,54,milk,red,'#ffd572');
  // Gold service bell on a dark plinth.
  const bell=group(top,-122,119,5);
  contact(bell,0,.2,0,72,52,.59);
  drum(bell,ink,0,3,0,22,5);
  drum(bell,red,0,6,0,19,4);
  ball(bell,'#ffbc15',0,11,0,16,12,16);
  drum(bell,ink,0,23,0,3,5);
  drum(bell,gold,0,25,0,6,3);
  plant(top,-172,120,-8,.64,true);

  // A cash register is always visible. The upgrade replaces its enamel
  // housing and mechanical keys with a brass model.
  room.tills=[];
  room.priceTags=[];
  for (const c of [red,gold]){
    const till=group(top,139,119,0);
    contact(till,0,.3,0,120,107,.51);
    block(till,ink,0,5,0,80,11,63,5);
    block(till,c,0,12,0,79,14,61,6);
    block(till,c,0,30,-14,72,45,32,9);
    block(till,deep,0,38,4,60,24,7,3);
    const display=lettering(till,'¥ 0',0,38,8,53,21,'#bcffb7','#12443d','#12443d');
    room.priceTags.push(display.material.map);
    for(let j=0;j<6;j++)for(let k=0;k<2;k++)
      block(till,j===5?gold:milk,j*10-25,19,10+k*11,8,7,8,2.4);
    batch(till);
    room.tills.push(till);
  }
  batch(fixed);
  batch(top);
  const burger=littleBurger(top,-68,121,0,23);batch(burger);
  room.orderUp=burger;

  const pickup=at(scene,87,317);
  block(pickup,deep,0,33,0,105,64,60,12);
  block(pickup,'#ffe4a0',0,65,0,123,14,80,6);
  lettering(pickup,'取 餐',0,31,32,81,32,milk,sea,deep);
  for(const d of sides) {
    block(pickup,'#ffae41',d*21,91,0,34,39,23,5);
    ring(pickup,ink,d*21,113,0,8,1.7).rotation.x=0;
    ball(pickup,red,d*21,91,11,7,7,1.7);
  }
  batch(pickup);
}

function extras(scene,room) {
  const d=room.decor;
  d.plant=at(scene,891,352);
  plant(d.plant,0,0,0,1.42,false);
  d.poster=group(scene,631,144,room.wall+90);
  d.poster.rotation.z=.03;
  block(d.poster,ink,0,0,0,111,98,8,4);
  block(d.poster,'#ffda5b',0,0,5,106,93,5,2);
  littleBurger(d.poster,0,-27,19,33);
  lettering(d.poster,'今日推荐',0,32,9,93,26,red,milk,milk);
  d.rug=at(scene,303,543,1);
  const map=texture(640,512,(c,w,h)=>{
    for(const [s,col] of [[0,'#902c26'],[7,'#ffd566'],[11,'#df4933'],[20,'#ffd468'],[25,'#d33825']]){
      c.fillStyle=col;c.beginPath();c.roundRect(s,s,w-2*s,h-2*s,61);c.fill();
    }
    c.strokeStyle='#ffb95589';c.lineWidth=4;
    for(let i=-3;i<=3;i++){
      c.beginPath();c.moveTo(72+55*(i+3),50);c.lineTo(199+55*(i+3),461);c.stroke();
    }
  });
  face(d.rug,map,0,0,0,247,222,{alpha:true}).rotation.x=-Math.PI/2;
  d.booth=at(scene,635,330);
  block(d.booth,ink,0,21,0,149,42,78,13);
  block(d.booth,red,0,55,-30,153,75,34,17);
  block(d.booth,'#f75c36',0,43,6,147,19,66,9);
  for(let i=-2;i<=2;i++)ball(d.booth,gold,i*23,74,-13,3);
  d.jukebox=at(scene,530,315);
  block(d.jukebox,ink,0,46,0,57,93,44,18);
  block(d.jukebox,red,0,49,8,51,86,39,17);
  block(d.jukebox,deep,0,35,26,38,38,5,2.3);
  for(let i=0;i<6;i++)block(d.jukebox,gold,0,22+i*5,30,33,2,2);
  for(const [i,c] of [gold,milk,ink,sea].entries())drum(d.jukebox,c,0,71,26+i*3,20-i*4,5).rotation.x=Math.PI/2;
  d.lamp=group(scene);
  for(const x of [184,523]){
    const b=group(d.lamp,x,195,room.wall+103);
    drum(b,ink,0,46,0,2.2,84);
    drum(b,red,0,4,0,10,23,27);
    drum(b,milk,0,-8,0,27,3);
    ball(b,'#fffbe1',0,-11,0,12);
  }
  d.neon=group(scene,738,37,zAt(524)+65);
  lettering(d.neon,'★  BURGER  ★',0,0,0,183,58,'#fff788','#ec3065','#ffad50');
  for(const o of [d.plant,d.poster,d.jukebox,d.lamp,d.booth]) batch(o);
}

export function makeRoom(scene,shadows){
  scene.background=new T.Color('#ffe2a9');
  const room={sun:lightRoom(scene,{shadows,extent:810}),wall:zAt(254),decor:{},guests:new Map()};
  floor(scene);
  signage(scene,room.wall,room);
  counter(scene,room);
  const corners=group(scene);
  plant(corners,60,0,zAt(712),1.16);
  plant(corners,912,0,zAt(713),.87);
  batch(corners);
  room.tables=TABLES.map(t=>table(scene,t));
  room.chef=makeChef(scene);
  room.crowd=group(scene);
  extras(scene,room);
  return room;
}

function guestModel(room,w) {
  const c=w.customer;
  // Reuse a model for the entire visit, including walking, eating and exit.
  // Order IDs are local to a shift, so compare the actual guest object too.
  let entry=room.guests.get(w);
  if(!entry) {
    entry=makeGuest(room.crowd,c);
    room.guests.set(w,entry);
  }
  return entry;
}

export function syncRoom(room,diner,game) {
  const decor=game.decor || {};
  for (const [id,part] of Object.entries(room.decor)) part.visible=!!decor[id];
  room.window.visible=!decor.window;
  room.emblem.visible=!decor.poster;
  room.tills[0].visible=!decor.register;
  room.tills[1].visible=!!decor.register;
  room.orderUp.visible=!!game.serving;
  const time=diner.time||0;
  const dusk=game.mode==='solo' ? Math.min(1,(game.served+game.lost)/Math.max(1,game.target-1))**1.5 : 0;
  room.glass.clock.value=time;
  room.glass.dusk.value=dusk;
  room.sun.color.setRGB(1,.86-.30*dusk,.66-.33*dusk);
  room.sun.position.set(170-289*dusk,980-335*dusk,370-510*dusk);
  const price=game.mode==='solo' ? game.dayRevenue : game.served;
  if(room.displayed!==price){
    room.displayed=price;
    for(const map of room.priceTags) {
      const canvas=map.image,c=canvas.getContext('2d');
      c.fillStyle='#12443d';c.fillRect(0,0,canvas.width,canvas.height);
      c.font='900 59px "Baloo 2",sans-serif';c.textAlign='center';c.textBaseline='middle';
      c.fillStyle='#bcffb7';c.fillText('¥ '+price,canvas.width/2,canvas.height*.55,canvas.width*.93);
      map.needsUpdate=true;
    }
  }
  room.hands[0].rotation.z=1.08-time*.003;
  room.hands[1].rotation.z=-.73-time*.048;
  const walkers=diner.walkers;
  for (const [w,model] of room.guests) {
    if (walkers.includes(w)) continue;
    room.crowd.remove(model.root);
    model.root.traverse(part=>{
      // Only the visitor's batched meshes own geometry. The contact quad is shared.
      if(part.isMesh && !part.material.map) part.geometry.dispose();
    });
    room.guests.delete(w);
  }
  for(const w of walkers) moveGuest(guestModel(room,w),w,game.elapsed);
  moveChef(room.chef,time,walkers.some(w=>w.stage==='order_chat'),!!game.serving);
  for(const [i,table] of room.tables.entries()){
    const t=TABLES[i], {cloth,dishes,meals}=table.userData;
    cloth.visible=!!decor.plaid;
    dishes.visible=!!diner.seats?.some(s=>s.table===t && s.dirty>0);
    for(const [j,meal] of meals.entries()){
      const eater=walkers.find(w=>w.stage==='eat' && w.seat?.table===t && w.seat.face===(j?-1:1));
      meal.visible=!!eater;
      if(eater) meal.scale.setScalar(eater.eating<2.5 ? .58 : eater.eating<5 ? .8 : 1);
    }
  }
}
