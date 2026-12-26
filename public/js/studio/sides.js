/** Oil, baskets and three drink taps. Input rectangles match the painted kitchen. */
import {at, group, batch, block, ball, drum, ring} from './kit.js';
import {DRINKS,DRINK_IDS} from '../shared/business.js';

const enamel='#fff2d6', steel='#b8d4ce', dark='#422b28';
const clamp=n=>Math.min(1,Math.max(0,n));

function basket(scene,i) {
  const station=at(scene,96+i*139,570);
  const steelwork=group(station);
  block(steelwork,dark,0,-5,0,134,31,143,14);
  block(steelwork,steel,0,7,0,130,17,138,8);
  block(steelwork,'#6d3821',-31,12,0,63,12,91,6);
  block(steelwork,'#df8112',-31,17,0,55,8,83,4);
  for(let j=-2;j<=2;j++)block(steelwork,'#a86230',-31+j*10,22,0,2,2,81);
  block(steelwork,enamel,25,16,14,65,13,103,6);
  batch(steelwork);
  const tray=group(station,-31,20,4);
  const rails=group(tray);
  for(const d of [-1,1]){
    block(rails,steel,0,8,d*36,55,4,4,2);
    block(rails,steel,d*26,8,0,4,4,75,2);
    for(let j=-2;j<=2;j++)block(rails,steel,j*10,1,d*36,2,14,2);
  }
  block(rails,steel,0,12,49,5,5,28,2);
  block(rails,'#ce351f',0,15,64,13,10,26,5);
  batch(rails);
  const fries=group(tray);
  for(let j=0;j<12;j++) {
    const f=block(fries,j%3?'#ffb908':'#ffdc5c',j%4*11-16,5+j%3*3,Math.floor(j/4)*19-19,8,9,29,1.8);
    f.rotation.y=.36*Math.cos(j*7);f.rotation.x=-.27*Math.sin(j*4);
  }
  const food=batch(fries);
  food.material=food.material.clone();
  const bubbles=group(station,-31,31,5);
  for(let n=0;n<12;n++){
    ball(bubbles,'#fff5b3',20*Math.cos(n*2.06),Math.sin(n)*5,31*Math.sin(n*3.9),1.5+n%3);
  }
  batch(bubbles);
  return {tray,food,bubbles};
}

function dispenser(scene,type,i) {
  const tint=DRINKS[type].color;
  const x=73+i*93;
  const body=at(scene,x,721);
  body.scale.set(1,.94,.82);
  const housing=group(body);
  block(housing,dark,0,0,0,87,28,107,12);
  block(housing,enamel,0,9,0,83,24,105,11);
  block(housing,'#3c9483',-21,17,1,39,12,82,5);
  block(housing,dark,-21,21,1,34,8,68,3);
  block(housing,steel,-21,37,-25,31,41,16,7);
  block(housing,['#da3825','#ffcb2d','#9f572b'][i],-21,58,-9,34,14,48,7);
  drum(housing,dark,-21,50,10,5,9);
  batch(housing);
  const cup=group(body,-21,26,10);
  drum(cup,enamel,0,1,0,12,2);
  for(const x of [-11,11]) block(cup,steel,x,9,0,2,17,3);
  ring(cup,enamel,0,17,0,11,2.1);
  batch(cup);
  const liquid=drum(body,tint,-21,30,10,10,1,10);
  const jet=drum(body,tint,-21,38,10,2.2,17);
  const lid=group(body,-21,44,10);
  drum(lid,enamel,0,0,0,13,4);
  drum(lid,'#ff5633',3,6,0,2,14).rotation.z=-.26;
  batch(lid);
  return {type,liquid,jet,lid};
}

export function makeSides(scene) {
  const cart=group(scene);
  for (const y of [559,690]) {
    const dy=y===559 ? 232 : 215;
    const frame=at(cart,166,y);
    block(frame,dark,0,-3,0,296,37,dy+7,16);
    block(frame,'#ffce77',0,7,0,291,28,dy,13);
  }
  batch(cart);
  return {baskets:[0,1].map(i=>basket(scene,i)),taps:DRINK_IDS.map((type,i)=>dispenser(scene,type,i))};
}

export function syncSides(sides,g) {
  for(const [i,station] of sides.baskets.entries()) {
    const b=g.fryers[i];
    const {tray,food,bubbles}=station;
    food.visible=bubbles.visible=!!b;
    tray.position.y=b ? 24+Math.sin(g.elapsed*15+i)*1.3+(b.t>=.85?6:0) : 23;
    if(!b) continue;
    const burn=clamp((b.t-1.08)*1.7);
    food.material.color.setRGB(1-burn*.73,1.25-.31*clamp(b.t)-burn*.86,1.6-.7*clamp(b.t)-burn*.84);
    bubbles.position.y=32+4*Math.sin(g.elapsed*12);
    bubbles.rotation.y=g.elapsed*2;
    bubbles.scale.setScalar(.82+.18*Math.sin(g.elapsed*8+i));
  }
  for(const {type,liquid,jet,lid} of sides.taps){
    const d=g.drinks[type];
    liquid.visible=!!d;
    jet.visible=!!d && !d.ready;
    lid.visible=!!d?.ready && !d.spilled;
    const h=d?.fill*16 || 0;
    if(d) {
      liquid.scale.y=Math.max(.01,h);
      liquid.position.y=27+h*.5;
      jet.scale.x=jet.scale.z=1+Math.sin(g.elapsed*18)*.17;
    }
  }
}
