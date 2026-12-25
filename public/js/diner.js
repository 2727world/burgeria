/** Seaside dining room. The walls, windows and floor are cached at display resolution. */
import { roundRect, drawMiniBurger } from './art.js';
import { box, colors, label, gradient, chefArt } from './counter.js';
import { oval, paint, ink } from './ink.js';
import { drawDecor } from './decor.js';

export const bay = new Image();
bay.src = '/art/bay.svg';
const {light,paper,gold,red,teal} = colors;
const wood='#a6552b';
const trim='#643528';
const turquoise='#25a696';

function canopy(c,x,y,w,n) {
  const step=w/n;
  box(c,x-1,y+7,w+2,22,'#692c2357',9);
  for(let i=0;i<n;i++) {
    const xx=x+i*step;
    const a=i%2;
    box(c,xx,y,step,24,a?'#fff5d2':'#f35337',10,trim,1.6);
    c.fillStyle = gradient(c,y,16,a?'#fff1b6':'#ff8659',a?'#fffbe9':'#fc5537');
    c.fillRect(xx,y,step,14);
  }
  box(c,x-1,y-3,w+2,4,trim,2);
}

function windows(c,wide) {
  const x=160,y=88,h=139,w=wide ? 398 : 355;
  box(c,x-5,y-2,w+10,h+7,'#a1683d',15,ink,2.6);
  box(c,x,y,w,h,'#93e3e6',11,light,4);
  c.save(); roundRect(c,x+1,y,w-2,h,10); c.clip();
  if(bay.naturalWidth) c.drawImage(bay,100,140,1400,535,x,y,w,h);
  c.translate(x,y);
  paint(c,'M100 0H150L54 139H3ZM166 0H181L87 139H72ZM303 0H325L231 139H209Z','#ffffff38',null);
  c.restore();
  for(let i=1;i<(wide?4:3);i++) box(c,x+i*w/(wide?4:3)-3,y+10,7,130,'#fff0c6',2,wood,1.5);
  box(c,x-10,222,w+20,12,'#ffe19d',4,trim,2);
  box(c,x-7,231,w+14,5,'#d8793d',2);
  canopy(c,x-8,86,w+16,13);
}

function posy(c,x,y,s=1) {
  c.save(); c.translate(x,y); c.scale(s,s);
  oval(c,1,0,10,3,'#5722164d');
  paint(c,'M0-6L-2-19M0-4L6-15M0-5L-8-12',null,'#396139',2);
  oval(c,5,-10,6,3,'#73b946','#477530',1,-.7);
  oval(c,-5,-10,6,3,'#7dc145','#477530',1,.7);
  for(const [a,b] of [[-7,-15],[4,-19],[-2,-22]]) {
    oval(c,a,b,4.2,4.2,'#ff6661','#983632',1.1); oval(c,a,b,2,2,gold);
  }
  paint(c,'M-6-9H6L5-2Q4 2-5-1Z','#e2f9e9',trim,1.4);
  c.restore();
}

function menu(c,owned) {
  box(c,589,91,226,138,'#cb733e',12,ink,3);
  box(c,596,98,212,124,'#235357',8,'#ffdc8a',3);
  label(c,'★  BURGERIA  ★',702,119,20,'#ffda69','center',800);
  box(c,607,134,188,2,'#9acabb',1);
  drawMiniBurger(c,['bun_bottom','patty','cheese','lettuce','tomato','bun_top'],647,203,80,9.1);
  for(const [i,str] of ['海湾招牌堡','香脆薯条','冰柠檬水'].entries()) {
    label(c,str,692,156+i*21,13,light);
    label(c,'✦',787,156+i*21,13,'#ffce72','right');
  }
  if(owned.poster) drawDecor(c,'poster',646,214,.66);
  if(owned.neon) drawDecor(c,'neon',757,215,.59);
  if(owned.lamp) drawDecor(c,'lamp',536,85,.82);
  posy(c,841,233,1.45);
  box(c,820,232,115,10,'#e68950',4,trim,2);
  for (let i=0;i<3;i++) {
    const x=866+i*24;
    box(c,x+3,209-i*4,9,22,[teal,'#ffb020',red][i],3,trim,1.5);
    box(c,x,215-i*4,15,16+i*4,[turquoise,'#ffbd33','#ec6041'][i],3,trim,1.5);
    box(c,x+2,219,11,6,light,2);
  }
  oval(c,881,144,39,39,'#c67543',ink,2.6);
  oval(c,881,141,35,35,light,trim,2);
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/6;
    oval(c,881+28*Math.cos(a),141+28*Math.sin(a),i%3?1.4:2,i%3?1.4:2,trim);
  }
}

export function clockHands(c,t) {
  c.save(); c.translate(881,141); c.lineCap='round';
  c.rotate(t*Math.PI/360-1.2); paint(c,'M0 0V-17',null,ink,4);
  c.rotate(1.2+t*Math.PI*11/360); paint(c,'M0 0V-23',null,teal,2.9);
  oval(c,0,0,4,4,red); c.restore();
}

function bag(c,x,y,k) {
  c.save(); c.translate(x,y); c.scale(k,k);
  paint(c,'M-6-23V-30Q0-36 6-30V-23',null,ink,2.3);
  paint(c,'M-13-25H13L15 0H-15Z','#ffcf76',trim,2);
  paint(c,'M-13-25H13V-19H-13Z','#e99656',trim,1.3);
  oval(c,0,-11,6,6,'#ed5b3e');
  label(c,'★',0,-10,9,light,'center');
  c.restore();
}

export function ledge(c) {
  oval(c,88,333,72,16,'#5324253b');
  box(c,31,298,106,39,'#238e82',8,trim,2.4);
  box(c,36,309,96,24,'#49bba4',6);
  box(c,24,292,120,19,'#eda35d',6,ink,2.3);
  box(c,25,290,118,11,'#ffda86',5,trim,1.7);
  bag(c,54,294,1); bag(c,86,294,1.2); posy(c,121,294,.94);
  label(c,'外带取餐',84,323,13,paper,'center');
}

export function drawRoom(c,room,owned) {
  const {frame:f,wall,floor}=room;
  c.save(); roundRect(c,f.x,f.y,f.w,f.h,16); c.clip();
  c.fillStyle='#ffe4aa'; c.fillRect(f.x,f.y,f.w,wall.h);
  c.fillStyle='#f5ce8999';
  for(let x=16;x<950;x+=27) c.fillRect(x,72,13,195);
  box(c,18,204,940,59,'#38b8a1',1,trim,2);
  for(let x=28;x<950;x+=26) box(c,x,208,3,48,'#208977',1);
  box(c,17,248,940,12,'#ac5c3a',2,trim,2);
  box(c,17,248,940,3,'#f4b363',2);
  c.fillStyle = gradient(c,floor.y,floor.h,'#ffedc8','#ffc98d');
  c.fillRect(floor.x,floor.y,floor.w,floor.h);
  for(let i=0;i<11;i++) for(let j=0;j<16;j++) {
    const x=20+j*62,y=260+i*45;
    if ((i+j)%2===0) { c.fillStyle='#e4845066'; c.fillRect(x,y,62,45); }
    c.strokeStyle='#b6744440'; c.lineWidth=1.5; c.strokeRect(x,y,62,45);
  }
  paint(c,'M162 260H268L137 446H20ZM283 260H391L257 446H151ZM406 260H514L379 446H272Z','#fffbd757',null);
  c.fillStyle=gradient(c,260,32,'#98442b4d','#98442b00'); c.fillRect(18,260,937,32);
  windows(c,owned.window);
  menu(c,owned);
  box(c,29,100,112,130,'#a95331',11,ink,2.2);
  box(c,35,130,100,86,'#764133',5,'#fdba64',3);
  box(c,28,88,114,42,'#ea4c33',10,ink,2.2);
  label(c,'外 带',85,109,17,light,'center',850);
  canopy(c,27,128,115,7);
  box(c,26,208,118,14,'#ffdf89',4,trim,2);
  bag(c,64,208,1.28); bag(c,105,208,1);
  posy(c,179,224,1.1); posy(c,481,224,1.14);
  box(c,397,682,146,62,'#237b75',17,trim,2.4);
  box(c,402,687,136,56,null,13,'#7ad5b5',2.5);
  label(c,'▲   OPEN   ▲',470,713,18,'#fff3bb','center');
  c.restore();
  box(c,f.x,f.y,f.w,f.h,null,16,trim,3);
}

export function diningTable(c,t,plaid) {
  const r=t.r, x=t.x,y=t.y;
  oval(c,x+4,y+6,r+17,16,'#ae532e45');
  oval(c,x,y,r*.5,8,'#7d4b37',trim,2);
  box(c,x-6,y-24,12,24,'#c68142',4,trim,2);
  for(const s of [-1,1]) {
    const a=x+s*(r+22);
    oval(c,a,y+11,24,8,'#ae532e40');
    box(c,a-5,y-10,10,19,'#9e5e37',3,trim,1.8);
    oval(c,a,y+9,13,4,'#a05a39',trim,1.8);
    oval(c,a,y-6,20,11,'#b83222',trim,2.2);
    oval(c,a,y-12,20,10,'#ff6c44',trim,2.1);
    oval(c,a-4,y-15,10,3,'#ffb579');
  }
  oval(c,x,y-21,r,r*.47,'#cb6939',trim,2.6);
  oval(c,x,y-28,r,r*.47,gradient(c,y-49,40,'#ffe2a0','#ffb961'),trim,2.4);
  oval(c,x,y-28,r-6,r*.47-4,'#ffdb90','#e9a155',1.4);
  if (plaid) {
    c.save(); c.clip();
    c.fillStyle='#fff9eb'; c.fillRect(x-r,y-51,2*r,47);
    c.fillStyle='#ec483e55';
    for(let j=-5;j<=5;j++) {
      c.fillRect(x+j*10,y-50,5,45);
      c.fillRect(x-r,y-28+j*7,r*2,3.5);
    }
    c.restore();
  }
  for(const s of [-1,1]) {
    oval(c,x+s*26,y-28,11,6,'#fff7db','#c57844',1.4);
    oval(c,x+s*26,y-28,8,3.5,'#ffd694');
  }
  posy(c,x,y-31,.93);
}

export function drawCounter(c,t,owned) {
  box(c,551,485,386,80,'#8c3b2940',12);
  if(chefArt.naturalWidth) c.drawImage(chefArt,650,314+Math.sin(t*2.7)*3,178,154);
  box(c,549,454,384,100,'#bb542b',13,trim,3);
  box(c,554,464,374,78,'#25a397',9,trim,2.4);
  for(let i=0;i<15;i++) {
    box(c,563+25*i,476,3,60,'#167c6e',1.5);
    box(c,566+25*i,476,3,60,'#49bd9f',1.5);
  }
  box(c,543,445,396,32,'#de773a',9,trim,3);
  box(c,542,439,398,25,gradient(c,439,25,'#fff2cc','#ffbf68'),10,trim,2.5);
  box(c,549,442,384,4,light,2);
  box(c,675,484,151,48,'#f35539',13,trim,2);
  box(c,680,489,141,38,null,10,'#ffdb87',1.5);
  label(c,'★   点单台   ★',750,508,18,light,'center');
  if(owned.register) drawDecor(c,'register',867,448,.84);
  else {
    box(c,848,408,62,35,'#ef4937',7,ink,2.5);
    box(c,853,414,52,16,'#433133',4);
    label(c,'0.00',897,423,13,'#8ef2d7','right');
    box(c,843,437,72,12,'#ffedc3',4,trim,2);
    box(c,857,440,44,3,wood,1);
  }
  oval(c,623,448,23,5,'#89402880');
  oval(c,623,440,15,12,'#ffc13a',trim,2);
  oval(c,623,428,4,3,'#ffc03c',trim,2);
  oval(c,618,435,4,3,'#ffef8a');
  box(c,603,441,40,7,red,3,trim,2);
  posy(c,574,446,1.64);
}
