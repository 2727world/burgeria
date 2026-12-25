/** Original illustrations shared by the route map and the passing shore. */
import { paint, oval, gloss } from './ink.js';

const ink = '#643129', green = '#166458';
const line = (c, d, color, size) => paint(c,d,null,color,size);

export function star(c,x,y,r,filled=true) {
  c.save(); c.translate(x,y); c.scale(r/22,r/22);
  paint(c,'M0-21Q2-22 7-8L21-6Q24-5 12 5L14 20L0 13L-14 20L-12 5Q-26-6-21-6L-7-8Z',
    filled ? gloss(c,-16,34,'#fff67b','#ffc126','#ff8923') : '#bd9b79',ink,2.8);
  if(filled) line(c,'M-13-3L-5-4L-1-13','#fffdec',3);
  c.restore();
}

function palm(c,x,y,s,angle) {
  c.save(); c.translate(x,y); c.scale(s,s); c.rotate(angle);
  paint(c,'M-7 0Q6-36-3-74H4Q15-41 7 0Q0 5-7 0Z','#e3974b',ink,3);
  line(c,'M1-52L7-53M2-34L10-36M-1-15L8-17','#995025',3);
  c.translate(0,-73);
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    for(const [angle,color] of [[-.5,'#54bd66'],[.23,'#87da59'],[.81,'#35ba75']]){
      c.save(); c.rotate(angle);
      paint(c,'M-2 2Q20-20 51 5Q39 5 30 6L29 1L26 7Q10 3-2 2Z',color,green,2.8);
      line(c,'M5-1Q17-7 32-1','#d4f176',2.6);
      c.restore();
    }
    c.restore();
    oval(c,side*6,6,6,7,'#d47630',ink,2.6);
  }
  c.restore();
}

function beacon(c) {
  paint(c,'M-27 0L-15-82H15L27 0Z',gloss(c,-65,58,'#fffcef','#ffeccc'),ink,4);
  paint(c,'M-20-54L15-70L18-51L-23-34ZM-25-21L20-39L24-20L-26-2Z','#ed5238',null);
  paint(c,'M7-80L15-80L25-2H8Z','#8e48482f',null);
  paint(c,'M-14-85V-104H14V-85Z','#ffce40',ink,3.5);
  paint(c,'M-21-105L0-121L21-105Z','#ff5b38',ink,3.6);
  line(c,'M0-128V-121M-7-102V-89M7-102V-89',ink,3);
  paint(c,'M-20-86H20V-79H-20Z','#ea5133',ink,3);
  paint(c,'M-7-1V-14A7 7 0 0 1 7-14V-1Z','#417392',ink,3);
  oval(c,0,-60,5,6,'#3b7793',ink,2.5);
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    line(c,'M25-98L37-102M25-92L32-90','#fff4a0',5);
    c.restore();
  }
}

function stall(c,night) {
  paint(c,'M-46 0V-49H46V0Z','#d68450',ink,3.6);
  paint(c,'M-37-39H37V-14H-37Z','#643e41',ink,2.8);
  line(c,'M-42-12H42','#fee193',6);
  for(let i=-1;i<=1;i++) {
    oval(c,24*i,-19,8,4,'#ebb052',ink,2);
    oval(c,24*i,-25,8,5,'#ffce68',ink,2);
  }
  paint(c,'M-53-50L-40-75H40L53-50Z',night?'#3f6994':'#ff6246',ink,3.8);
  for(let i=-3;i<=3;i++) {
    c.save(); c.translate(i*15,0);
    paint(c,'M-7-48H7V-41Q0-34-7-41Z',i%2?'#fff7de':'#ed5943',ink,2);
    if(i%2) {
      c.beginPath(); c.moveTo(-7,-52); c.lineTo(7,-52);
      c.lineTo(5-i*3.4,-73); c.lineTo(-5-i*3.4,-73);
      c.fillStyle=night?'#7793c9':'#ffefc7'; c.fill();
    }
    c.restore();
  }
  oval(c,0,-75,19,19,'#fff4c9',ink,3); star(c,0,-76,14);
  if(night) for (const side of [-1,1]) {
    c.save(); c.scale(side,1);
    line(c,'M59-1V-102M59-100Q35-88 20-95',ink,3);
    for(const x of [28,46,62]) {
      const y=x===46 ? -77 : -82;
      oval(c,x,y,7,10,'#ff6945',ink,2);
      line(c,x===46?'M46-72V-81':x===28?'M28-77V-86':'M62-77V-86','#ffe766',3);
    }
    c.restore();
  }
}

function coral(c,x,y,s,color) {
  c.save(); c.translate(x,y); c.scale(s,s);
  const path='M-1 0Q-7-15 0-30Q6-43 2-65M-2-26Q-24-26-22-54M2-37Q22-34 23-51V-57M-18-34L-33-38V-45';
  line(c,path,ink,14); line(c,path,color,9);
  line(c,'M1-53V-60M-23-43V-48M22-50V-54','#ffe3c1',3); c.restore();
}

export function tentacle(c,x,y,s,wave) {
  c.save(); c.translate(x,y); c.scale(s,s); c.rotate(wave*.09);
  paint(c,'M-21 0Q-24-44 6-59Q19-65 15-75Q5-84-3-72Q-12-63-17-75Q-18-96 13-96Q42-94 39-68Q38-55 25-44Q7-29 20-2Z',
    gloss(c,-90,88,'#ff93cb','#e04c92','#954196'),'#55234c',4);
  paint(c,'M19 0Q5-28 25-44Q35-54 38-65Q28-57 17-51Q-8-38-4 0Z','#ff9eab',null);
  line(c,'M-9-80Q-2-93 15-89','#ffe1df',4);
  for (const [a,b,r] of [[6,-11,6],[6,-29,5],[15,-42,4],[29,-54,3]]) oval(c,a,b,r,r*.8,'#ffd1b7','#993f64',2);
  c.restore();
}

export function octopus(c,t=0,hurt=0) {
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    tentacle(c,44,0,.82,Math.sin(3*t));
    c.restore();
  }
  c.save(); c.translate(0,3*Math.sin(t*3)); c.rotate(.04*Math.sin(t*2));
  paint(c,'M-55-39Q-54-107 0-107Q58-104 55-39Q57 2 0 2Q-56 3-55-39Z',
    gloss(c,-105,100,'#ff9abd','#f26091','#bb3987'),'#62224a',4.5);
  line(c,'M-38-77Q-29-94-11-96','#ffcad3',6);
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    oval(c,21,-48,16,19,'#fff9d5','#62224a',3);
    if(hurt>0) line(c,'M26-54L16-48L26-42','#50203d',4);
    else{
      oval(c,17,-47,7,10,'#482149');
      oval(c,15,-51,2.6,3.3,'#fff');
      line(c,'M7-58L32-68','#5c243e',6);
    }
    oval(c,39,-31,9,5,'#ff899e');
    c.restore();
  }
  oval(c,0,-24,15,13,'#ff9b91','#672447',3);
  oval(c,0,-23,8,6,'#6a2043');
  paint(c,'M-30-103L-41-122L-24-116L-19-132L-9-116L6-128L4-105Z','#ffcf37',ink,3);
  oval(c,-16,-112,4,4,'#f34f44',ink,1.7);
  c.restore();
}

export function island(c,id,x,y,s,t=0,hurt=0) {
  c.save(); c.translate(x,y); c.scale(s,s); c.lineCap=c.lineJoin='round';
  oval(c,0,7,112,31,'#0b709750');
  oval(c,0,1,104,28,'#89ead8','#e1ffea',3);
  oval(c,0,-4,93,25,'#ed984c','#70392d',3.5);
  oval(c,0,-9,93,24,'#ffe399','#70392d',3.5);
  oval(c,0,-18,80,18,id===4?'#9685b9':'#83d865',green,3);
  for(let i=-2;i<=2;i++) oval(c,i*27,-24,18,21+(i%2)*5,id===4?'#876ba1':'#4eb473',green,2.8);
  c.translate(0,-9);
  switch(id) {
    case 0:
      palm(c,-55,-4,1.1,-.21); palm(c,58,-5,.75,.33);
      c.save(); c.translate(3,1); c.scale(.88,.88); stall(c,false); c.restore();
      break;
    case 1:
      palm(c,47,-2,.71,.38);
      c.save(); c.translate(-9,0); beacon(c); c.restore();
      break;
    case 2:
      coral(c,-46,-2,1.19,'#ff6858'); coral(c,44,-8,1.43,'#ff8e69');
      paint(c,'M-27 0Q-67-59-39-54Q-36-72-19-65Q-4-85 8-68Q27-72 30-53Q59-55 24 0Z','#ffafcc',ink,3.5);
      line(c,'M-36-51L-17-16M-18-61L-6-16M8-61L6-16M29-49L18-15','#da6376',4);
      oval(c,0,-18,21,21,gloss(c,-38,43,'#fff','#fcf8ec','#d5b3e3'),ink,3);
      oval(c,-7,-27,6,5,'#fff'); oval(c,0,0,39,8,'#fa8398',ink,3);
      break;
    case 3: stall(c,true); break;
    case 4: octopus(c,t,hurt); break;
  }
  for(const side of [-1,1]) {
    oval(c,side*72,0,9,5,'#f9bf67'); oval(c,side*59,6,3,2,'#bc7846');
  }
  c.restore();
}

export function ship(c,x,y,s) {
  c.save(); c.translate(x,y); c.scale(s,s); c.lineCap=c.lineJoin='round';
  oval(c,0,4,35,5,'#ffffff90');
  paint(c,'M-23-5H25L16 5H-15Z','#db573c','#743735',2);
  line(c,'M-4-7V-53','#743735',2.4);
  paint(c,'M-8-45L-23-10H-8ZM0-45Q18-28 19-10H0Z','#fffce5','#9f5e47',1.6);
  paint(c,'M-5-50H-20L-5-43Z','#ff5946',null);
  c.restore();
}
