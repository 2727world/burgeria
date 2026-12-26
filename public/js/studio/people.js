/** Jointed, original characters built at counter scale. Heads face slightly
 * upwards so the cook can see a customer's expression from the high camera. */
import { TAU,group,ball,block,drum,ring,path,batch,contact,zAt,shade } from './kit.js';
import { littleBurger } from './food.js';

const pearl='#fff7dc', white='#fffdf1', dark='#36202a', blush='#ff8165', carrot='#ff8720';
const mint='#13a182', honey='#ffb311', tomato='#ec392c', navy='#253855';
const sides=[-1,1];
const clamp=t=>Math.min(1,Math.max(0,t));
const pulse=(time,dur)=>time>=0 && time<dur ? Math.sin(Math.PI*time/dur) : 0;

function eyes(head,x,y,z,r) {
  return sides.map(d=>{
    const eye=group(head,d*x,y,z);
    eye.rotation.y=d*.29;
    ball(eye,dark,0,0,0,r,r*1.37,r*.58);
    ball(eye,white,-r*.36,r*.5,r*.51,r*.36,r*.42,r*.18);
    ball(eye,'#b76b45',r*.32,-r*.56,r*.54,r*.24,r*.19,r*.11);
    batch(eye);return eye;
  });
}
function mouth(head,y,z,r) {
  const lips=group(head,0,y,z);
  ball(lips,dark,0,0,0,r,r*.89,r*.37);
  ball(lips,'#ff7573',0,-r*.35,r*.29,r*.64,r*.37,r*.14);
  batch(lips);
  return lips;
}

function star(p,x,y,z,r) {
  const g=group(p,x,y,z);
  for(let i=0;i<5;i++) {
    const dot=group(g);dot.rotation.z=i*TAU/5;
    ball(dot,honey,0,r*.44,0,r*.34,r*.62,r*.22);
  }
}

function catHead(root) {
  const head=group(root,0,118,6);
  head.name='MisoHead';
  const shell=group(head);
  ball(shell,pearl,0,0,0,53,41,40);
  // A rounded triangular cheek line, orange patches, inner ears and muzzle.
  for(const d of sides){
    const ear=group(shell,36*d,28,-4);ear.rotation.z=-d*.38;
    drum(ear,carrot,0,8,0,4,38,21,12);
    ball(ear,carrot,0,26,0,4.3,5,4.3);
    drum(ear,'#fb8a78',0,6,9,1.8,26,13,12);
    ball(shell,carrot,d*26,22,-7,21,16,30).rotation.z=-d*.39;
    ball(shell,pearl,d*24,-8,5,30,24,30);
    ball(shell,blush,d*31,-9,31,8,4,3).rotation.y=d*.52;
    for(let k=0;k<2;k++){
      path(shell,'#58291e',[[d*39,-5-k*7,24],[d*53,-6-k*8,17],[d*62,-2-14*k,11]],1.05);
      ball(shell,pearl,d*(29+k*5),-7,34-k*2,1.1);
    }
    path(shell,dark,[[d*12,13,37],[d*17,15,35],[d*22,14,32]],1.22);
    ball(shell,pearl,d*6,-9,37,10,7.6,5.2);
  }
  ball(shell,dark,0,-6,42,4.5,3,2.5);
  ball(shell,'#fc9e89',-1,-5,44,1.2,.8,.6);
  // Chef's toque with a fluted band.
  const hat=group(shell,-2,32,-3);
  hat.rotation.z=.09;
  for(let i=0;i<14;i++){
    const a=i*TAU/14;
    ball(hat,white,29*Math.sin(a),9,26*Math.cos(a),6.5,12,6.5);
  }
  drum(hat,white,0,8,0,35,20,33);
  drum(hat,tomato,0,3,0,34,5,34);
  for(const d of sides) ball(hat,white,d*23,24,0,21,21,26);
  ball(hat,white,0,30,-1,26,24,34);
  drum(hat,'#dc721b',3,9,35,11,3).rotation.x=Math.PI/2;
  drum(hat,'#fff6bb',3,9,37,9.5,2).rotation.x=Math.PI/2;
  star(hat,3,9,39,8);
  batch(shell);
  const pupils=eyes(head,17,1,38.4,5.7);
  const smile=mouth(head,-15.3,37.4,7.6);
  return {head,eyes:pupils,smile};
}

function spatula(p) {
  const s=group(p,0,-29,4);
  s.rotation.z=.57;
  block(s,'#773321',0,-8,0,8,36,8,3);
  block(s,'#b1c4d3',0,-31,0,6,18,5,2);
  block(s,'#8c989f',0,-51,0,27,36,6,3);
  block(s,'#eef5ed',0,-51,3,26,35,3,1.4);
  for(let j=-1;j<=1;j++) block(s,'#777984',j*7,-51,5,3,22,1);
}

export function makeChef(parent) {
  const root=group(parent,747,0,zAt(436));
  const body=group(root);
  drum(body,white,0,59,0,29,67,39);
  ball(body,white,0,78,0,38,22,28);
  block(body,mint,0,56,28,55,52,16,7.6);
  block(body,'#00c098',0,49,37,34,20,5,2.5);
  ring(body,tomato,0,86,0,27,8);
  ball(body,tomato,-5,81,30,10);
  star(body,0,50,41,7);
  for(const d of sides){
    block(body,mint,d*19,79,26,8,27,6,3).rotation.z=-d*.18;
    ball(body,honey,d*18,70,32,3.2);
  }
  batch(body);
  const arm=sides.map(d=>{
    const joint=group(root,d*31,78,0);
    ball(joint,white,d*3,-9,0,16,21,15);
    drum(joint,tomato,0,-20,0,14,4);
    ball(joint,carrot,0,-31,0,12.4,15,13);
    ball(joint,pearl,0,-46,0,16,16,16);
    for(let i=-1;i<=1;i++) {
      ball(joint,pearl,i*9,-53,5,6.3,9,8);
      if(d===1)ball(joint,'#ffada1',i*9,-54,12,3.5,4.4,3.4);
    }
    if(d===1)ball(joint,'#fb978a',0,-45,14,7.8,6.5,3.8);
    else spatula(joint);
    batch(joint);
    return joint;
  });
  const tail=group(root,19,52,-9);
  path(tail,carrot,[[0,0,0],[34,-13,-5],[58,6,-8],[54,27,-7]],11);
  ball(tail,pearl,53,28,-8,11,13,11);
  batch(tail);
  return {root,arm,tail,...catHead(root)};
}

export function moveChef(chef,t,chat,hand) {
  const {root,head,arm,tail,eyes,smile}=chef;
  const bounce=hand?Math.abs(Math.sin(t*6)) : 0;
  root.position.y=2*Math.sin(2.7*t)+7*bounce;
  root.rotation.y=-.15+.04*Math.sin(t*1.6);
  head.rotation.x=-.4+.04*Math.cos(3*t);
  head.rotation.z=.05*Math.sin(t*1.8)-.065*bounce;
  head.rotation.y=-.08+Math.sin(.91*t)*.16;
  arm[0].rotation.set(-.36+.15*Math.sin(4*t),.18,-1.73+.14*Math.sin(2.8*t));
  arm[1].rotation.set(-.8,-.31,chat||hand?2.01+.37*Math.cos(8*t):.89+.31*Math.sin(2*t));
  tail.rotation.z=.31*Math.sin(t*2.62);
  smile.scale.y=.98+.14*Math.sin(t*6)+.17*bounce;
  for(const e of eyes) e.scale.y=.055+.945*clamp(Math.abs(t%4.6-2)*11);
}

// Every guest has a different silhouette as well as a palette. Bangs and
// glasses follow the shape of the head and never float in screen space.
function faceOfGuest(shell,c) {
  const hair=c.hair || '#7b3928', cut=c.hairstyle || 0, skin=c.skin || '#f2bb8c';
  const tint=c.shirt || '#34a6a1';
  const mode = c.kind==='student' ? 0 : [4,2,3,1][cut];
  ball(shell,skin,0,0,0,31,27,27);
  ball(shell,hair,0,6,-7,32,27,26);
  for(const d of sides) {
    ball(shell,skin,29*d,-3,1,5.6,7.4,6);
    ball(shell,blush,31*d,-3,5,2,4,2);
    ball(shell,'#fc7962',d*18,-8,19.5,5.5,2.6,2).rotation.y=.58*d;
    ball(shell,hair,27*d,6,3,5.4,13,9);
    path(shell,hair,[[d*7,8,24.5],[d*11,10,23.7],[d*15,9,21.6]],.96);
  }
  if(mode===0) {
    ball(shell,tint,0,20,-2,34,18,31);
    const peak=ball(shell,shade(tint,.72),2,15,21,33,4,17);
    peak.rotation.z=-.06;
    ball(shell,'#ffda52',0,38,-3,4,2,4);
    ball(shell,pearl,1,24,26,8,8,3);
    star(shell,1,24,29,5.4);
  } else {
    for(let i=-2;i<=2;i++){
      const x=i*10;
      const front=ball(shell,hair,x,mode===1?19:20-Math.abs(i)*1.7,17-.014*x*x,10.4,10+i,8.8);
      front.rotation.z=-.26+i*.06;
    }
    if(mode===1){
      for(const d of sides) ball(shell,hair,25*d,-1,-9,9,20,16);
      ball(shell,hair,8,30,-12,19,17,17);
      ring(shell,tint,7,27,-12,16,3);
    } else if(mode===2) {
      for(const d of sides) {
        ball(shell,hair,29*d,-3,-10,13,23,15);
        ball(shell,'#ffac19',d*31,12,2,5.5);
      }
    } else if(mode===3) {
      for(let i=-2;i<=2;i++) ball(shell,hair,i*13,26-i*i*2,-2,12,12,21);
    }
  }
  if(c.kind==='critic'){
    ball(shell,'#a92e2b',0,28,-1,33,12,28).rotation.z=.13;
    ball(shell,'#de4531',0,40,0,4);
  }
  if(c.face===2 || c.kind==='critic' || c.kind==='regular') {
    for (const d of sides) ring(shell,'#512e31',d*12,0,26,10.6,1.54).rotation.set(0,d*.32,0);
    block(shell,'#592d27',0,1,29,5,2,1);
  }
  if (c.kind==='influencer' || c.kind==='foodie') {
    ring(shell,'#ffda59',-30,-10,7,5,1.6).rotation.x=0;
    star(shell,-21,14,22,7);
  }
}

export function makeGuest(parent,c) {
  const root=group(parent);
  const outfit=c.shirt||'#4588b3',skin=c.skin||'#f5c49b';
  contact(root,0,.6,0,87,65,.52);
  const rig=group(root),body=group(rig);
  ball(body,outfit,0,41,1,20,23,15);
  drum(body,outfit,0,39,0,18,27,21);
  drum(body,navy,0,25,0,19,9,18);
  ring(body,'#ffda93',0,57,0,12,3);
  if(c.kind==='student') {
    block(body,'#cf4328',0,40,-14,36,36,17,7);
    for(const d of sides) block(body,'#ef5634',d*12,43,12,5,27,6,2);
    star(body,0,42,16,6);
  } else if (c.kind==='foodie' || c.kind==='influencer') {
    block(body,'#303245',0,42,16,24,16,10,3);
    drum(body,white,0,42,22,6,3).rotation.x=Math.PI/2;
    drum(body,'#2785b5',0,42,24,4,3).rotation.x=Math.PI/2;
  } else {
    for(const d of sides) block(body,pearl,d*5,51,14,9,12,4,1.8).rotation.z=-d*.55;
    block(body,'#ec6d29',0,42,16,6,14,4,2);
  }
  batch(body);
  const head=group(rig,0,82,3);
  const skull=group(head);
  faceOfGuest(skull,c);
  batch(skull);
  const pupils=eyes(head,11,-1,25,4.1);
  const lips=mouth(head,-10,25,4);
  const legs=[],arms=[];
  for (const d of sides) {
    const leg=group(rig,9*d,26,0);
    drum(leg,navy,0,-10,0,8,18,7);
    block(leg,'#6e3730',0,-20,3,16,11,24,5);
    block(leg,pearl,0,-24,3,17,5,25,2);
    batch(leg);legs.push(leg);
    const arm=group(rig,18*d,51,0);
    ball(arm,outfit,0,-6,0,8,12,9);
    drum(arm,skin,0,-17,0,5,12,6);
    ball(arm,skin,0,-24,0,7,8,7);
    batch(arm);arms.push(arm);
  }
  const carry=group(rig,0,47,31);
  drum(carry,pearl,0,0,0,23,3);
  littleBurger(carry,0,2,0,14);
  batch(carry);
  const bite=group(rig);
  littleBurger(bite,0,0,0,13);
  batch(bite);
  return {root,rig,head,arms,legs,eyes:pupils,lips,carry,bite};
}

export function moveGuest(model,w,elapsed) {
  const {root,rig,head,arms,legs,eyes,lips,carry,bite}=model;
  const seated=w.stage==='eat', chat=w.stage==='order_chat',wait=chat || w.stage==='ordering';
  const walking=!seated && Math.hypot(w.x-w.tx,w.y-w.ty)>3;
  const cycle=walking?Math.sin(w.walkPhase || 0):0;
  const walk=walking?Math.abs(cycle):0;
  const t=w.t||0;
  const reaction=w.reaction&&w.reaction.score>=85 ? elapsed-w.reaction.t : -1;
  const happy=pulse(reaction,.63);
  const lift=seated?Math.pow(.5+.5*Math.sin(t*3.3),1.35):0;
  root.position.set(w.x,0,zAt(w.y));
  const dir=w.dir||1;
  rig.rotation.y=seated ? dir*1.02 : wait ? (w.kind==='takeaway'?-.24:.32) : dir*(walking?.82:.34);
  rig.rotation.z=cycle*.048;
  rig.position.y=seated?4:walk*4+happy*11+1.4*Math.sin(t*3);
  head.rotation.x=seated?-.21+.14*lift:-.44+.04*Math.sin(2*t);
  head.rotation.z=.057*Math.sin(t*2.2)+.13*happy;
  head.rotation.y=seated?-.17*dir:wait?-.12+.13*Math.sin(t*1.43):-.17*dir;
  lips.rotation.z=(w.mood??1)<.26?Math.PI:0;
  lips.scale.y=(w.mood??1)<.26?.38:chat?.8+.36*Math.sin(t*9):.78+happy*.33;
  for(const e of eyes) e.scale.y=.07+.93*clamp(Math.abs(t%4.4-1)*12)*(1-happy*.86);
  carry.visible=!!w.carrying&&!seated;
  bite.visible=seated;
  bite.position.set(2,41+21*lift,36-3*lift);
  for(let i=0;i<2;i++) {
    const sign=i===0?-1:1;
    const arm=arms[i];
    legs[i].rotation.x=seated?-1.39:cycle*.58*sign;
    arm.rotation.x=seated?-1.43-.6*lift:carry.visible?-1.42:-.12-cycle*.47*sign;
    arm.rotation.z=sign*(chat && i===1?1.96+.3*Math.sin(t*7):.18);
    if(carry.visible || seated) arm.rotation.z=-sign*.19;
  }
}
