/** The cat's speedboat and pick-ups are drawn in their own local coordinate systems. */
import { paint, oval, gloss } from './ink.js';
import { drawMiniBurger } from './art.js';
import { drawCustomer } from './guests.js';
import { star, tentacle } from './islands.js';

const edge='#592d2c', cream='#fff8dd';
const stripe=(c,d,color,w)=>paint(c,d,null,color,w);
const lunch=['bun_bottom','patty','cheese','tomato','lettuce','bun_top'];
export const PAINTS = [
  {name:'番茄红',stars:0,light:'#ff8655',dark:'#e53429',rim:'#9d2028'},
  {name:'薄荷绿',stars:3,light:'#7bffd3',dark:'#12bb96',rim:'#067771'},
  {name:'蓝莓紫',stars:8,light:'#bc9dff',dark:'#8054ee',rim:'#492d99'},
  {name:'星光金',stars:12,light:'#ffed88',dark:'#ffad14',rim:'#cb580d'},
];

function skipper(c,t,lean) {
  // scarf, vest and paws
  c.save();
  c.translate(0,-36+Math.sin(t*7)*1.4); c.rotate(lean*.065);
  paint(c,'M-29 22Q-29-14-9-16H12Q31-12 30 22Z','#fed459',edge,3);
  stripe(c,'M-16 13V0M16 13V0',cream,6);
  c.save(); c.rotate(.12*Math.sin(t*14));
  paint(c,'M-16-6Q-44 4-62-7L-53-12L-65-22Q-42-9-16-17Z','#eb4a38',edge,3);
  stripe(c,'M-46-12L-32-11','#ffbb5e',3); c.restore();
  oval(c,0,-10,25,8,'#ff5543',edge,3);
  c.translate(0,-33); c.rotate(-lean*.19);
  // a calico face with ears and whiskers
  paint(c,'M-36-6Q-42-44-33-41Q-28-42-13-30Q3-35 14-30Q31-44 36-40Q41-34 36-6L42 4L37 5Q38 15 24 21Q1 32-23 22Q-37 17-38 6L-43 4Z',gloss(c,-29,57,'#fffbe4','#fff9ea','#ffebce'),edge,3.3);
  paint(c,'M-35-11Q-39-40-33-39L-13-28L-4-29Q-5-9-21-8Q-31-7-35-1ZM18-28L35-39Q38-26 35-11Q27-16 18-28Z','#f69837',null);
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    paint(c,'M22-28L32-35L32-23Z','#f48c8b','#b04e35',1.8);
    oval(c,24,7,7,4,'#ffad94');
    if(t%4.7>.13){
      oval(c,15,1,4.2,5.5,'#39202b');
      oval(c,14,-1,1.6,1.9,'#fff');
    } else stripe(c,'M11 2Q15-2 18 2',edge,2.6);
    stripe(c,'M33 6L44 3M32 11L42 13',edge,2);
    c.restore();
  }
  paint(c,'M-7 10L0 7L7 10Q0 25-7 10Z','#ec675e',edge,2);
  paint(c,'M-4 6Q0 4 4 6L0 10Z',edge,edge,1.8);
  stripe(c,'M-10 8Q-6 14 0 9Q6 14 10 8',edge,2.2);
  // goggles with sky reflections
  stripe(c,'M-37-15Q0-33 37-15',edge,10);
  stripe(c,'M-37-15Q0-33 37-15','#f77429',5);
  for(const side of [-1,1]){
    c.save(); c.scale(side,1); c.rotate(.13);
    oval(c,12,-23,14,11,'#ffba27',edge,3);
    oval(c,12,-23,10.5,8.5,gloss(c,-31,17,'#246490','#36cbdf'),edge,1.8);
    stripe(c,'M7-22L12-28M12-19L18-26','#e2fffd',2.5);
    c.restore();
  }
  c.restore();
  for(const side of [-1,1]) oval(c,side*30,-25,9,9,cream,edge,3);
}

export function speedboat(c,x,y,s,t,lean,paintId,shield,boosted) {
  const palette = PAINTS[paintId] || PAINTS[0];
  c.save(); c.translate(x,y); c.scale(s,s); c.rotate(lean*.14);
  if(shield) {
    oval(c,0,-33,83,86,'#a7fff742','#d6fffd',2.4);
    stripe(c,'M-73-63Q-60-95-35-104M-25-109L-16-111','#fff',5);
  }
  if(boosted) {
    for(const side of [-1,1]) {
      c.save(); c.scale(side,1);
      paint(c,'M24 9L50 111L57 54L70 70L52-7Z',gloss(c,0,120,'#fff79e','#fff27600'),null);
      c.restore();
    }
  }
  paint(c,'M-62-4Q-58-49-26-59Q0-67 26-59Q58-49 62-4Z',gloss(c,-49,52,cream,'#ffda90'),edge,4);
  oval(c,0,-31,48,22,'#2a7188',edge,3);
  skipper(c,t,lean);
  paint(c,'M-60-25Q0 4 60-25L53 8Q47 28 0 31Q-47 28-53 8Z',
    gloss(c,-18,45,palette.light,palette.dark,palette.rim),edge,4);
  paint(c,'M-60-24Q0 2 60-24L56-11Q0 12-56-11Z',cream,edge,2.7);
  stripe(c,'M-49 3L-24 10M49 3L24 10','#ffdc68',4);
  for (const side of [-1,1]) {
    oval(c,side*44,12,7,5,'#ffb62b',edge,2.4);
    oval(c,side*44,11,4,2,cream);
  }
  paint(c,'M-16 22V11Q-15 3-8 3H8Q16 3 16 11V22L10 40H-10Z','#364559',edge,3);
  stripe(c,'M-7 30H7M-5 35H5','#99bcca',2);
  star(c,0,14,12);
  c.restore();
}

const guests=[
  {skin:'#f3bb8d',hair:'#572c26',shirt:'#3078c5',hairstyle:0,kind:'student'},
  {skin:'#ffcc9f',hair:'#6e3932',shirt:'#ff6752',hairstyle:3,kind:'foodie'},
  {skin:'#d9946e',hair:'#3b2533',shirt:'#42b797',hairstyle:2,kind:'regular'},
  {skin:'#ffcf9b',hair:'#9a4e38',shirt:'#bc5eab',hairstyle:1,kind:'critic'},
];

function pier(c,count,index,t,ready) {
  // A floating dock. The sign stays above the floating customer portrait.
  paint(c,'M-70-17H70L80 1V14H-80V1Z','#ab5835',edge,4);
  paint(c,'M-69-21H69L80 1H-80Z','#ffc15e',edge,3.6);
  stripe(c,'M-56-9H56M-23-21L-29 0M23-21L29 0',edge,2.3);
  for(const side of [-1,1]){
    c.save(); c.scale(side,1);
    paint(c,'M53 8V-34H68V8Q61 14 53 8Z','#d56f3d',edge,3);
    oval(c,60,-34,8,4,'#ffcd81',edge,2.7);
    stripe(c,'M54-20H66M54-15H66',cream,4); c.restore();
  }
  drawCustomer(c,guests[index%4],0,-41,32);
  c.save(); c.translate(33,-27); c.rotate(.35*Math.sin(t*12));
  paint(c,'M-5 3Q-18-13-12-15L-6-11V-23Q-4-27 0-22L4-26Q10-27 10-16Q12-20 15-16Q18-10 6 2Z',cream,edge,2.4); c.restore();
  paint(c,'M-35-126H35Q48-126 48-112V-93Q48-81 34-81H10L0-71L-10-81H-34Q-48-81-48-93V-112Q-48-126-35-126Z',
    ready?'#b1ff9a':'#fff6d5',edge,3.6);
  drawMiniBurger(c,lunch,-21,-88,41,5.9);
  c.fillStyle=edge; c.textAlign='center'; c.font='800 28px "Baloo 2",sans-serif';
  c.fillText('×'+count,20,-94);
}

function box(c){
  paint(c,'M-40-68L-28-84H28L40-68V4H-40Z','#bb6237',edge,4);
  paint(c,'M-39-68L-28-84H28L39-68Z','#ffbe65',edge,3);
  stripe(c,'M-32-53H32M-32-34H32M-32-17H32','#7e3e27',2.7);
  for(const side of [-1,1]) {
    c.save(); c.scale(side,1);
    stripe(c,'M-31-61L31-5',edge,18);
    stripe(c,'M-31-61L31-5','#ffa551',12);
    for(const y of [-62,-5]) oval(c,32,y,3.5,3.5,'#6c3b2a');
    c.restore();
  }
  oval(c,0,-33,16,16,'#e23d34',edge,3);
  stripe(c,'M0-42V-32M0-25V-24',cream,5);
}

export function pickup(c,kind,x,y,s,t,gate,idx,cargo) {
  if(kind==='water') return;
  c.save(); c.translate(x,y); c.scale(s,s);
  const pierCell=kind==='pier';
  oval(c,0,6,pierCell?86:43,pierCell?15:11,'#15506c6b');
  oval(c,0,6,pierCell?72:38,7,'#55ccd37a','#dbffffbb',2.2);
  c.translate(0,Math.sin(4.3*t+idx*2.35)*3);
  if(pierCell) pier(c,gate.count,Math.floor(idx/5),t,cargo>=gate.count);
  else if(kind==='arm') tentacle(c,0,0,1.1,Math.cos(t*6+idx));
  else if(kind==='box') box(c);
  else if(kind==='ramp') {
    paint(c,'M-66 8L-44-60H44L66 8Z',gloss(c,-60,66,'#02a580','#85e346','#26af74'),'#1b5739',4.8);
    stripe(c,'M-31-29L0-48L31-29M-35-7L0-26L35-7',cream,8);
  } else {
    c.translate(0,-44+Math.sin(t*4+idx)*4);
    if(kind==='food') {
      oval(c,0,0,52,46,'#fff68d55','#fff8b7',3);
      drawMiniBurger(c,lunch,0,28,93,10.5);
    }
    if(kind==='star') {
      c.rotate(Math.sin(t*3+idx)*.16);
      star(c,0,0,32);
      oval(c,-6,1,2.2,4,edge); oval(c,6,1,2.2,4,edge);
    }
    if(kind==='bolt') {
      oval(c,0,0,34,34,'#41ecf9',edge,3.5);
      paint(c,'M4-32L-23 3H-5L-10 30L23-7H5L15-32Z','#ffdf39',edge,3);
    }
    if(kind==='heart') {
      paint(c,'M0 31Q-58-5-28-25Q-12-35 0-17Q13-35 28-25Q58-5 0 31Z',gloss(c,-26,55,'#ff9165','#fa2743'),edge,4);
      stripe(c,'M-25-9Q-24-19-16-18','#fff2d2',5);
    }
  }
  c.restore();
}
