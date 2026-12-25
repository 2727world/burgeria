/**
 * A tiny kitchen atlas drawn entirely at the output pixel density. All the layers
 * share the same footprint, so the kitchen, recipes and drop game agree visually.
 */
import { paint, oval, gloss, ink } from './ink.js';

export function drawPlate(c, x, y, width) {
  c.save();
  c.translate(x, y);
  c.scale(width / 300, width / 300);
  oval(c, 0, 13, 146, 25, '#602e2a44');
  oval(c, 0, 5, 144, 28, gloss(c, -3, 34, '#fffef5', '#badadb', '#73acb5'), ink, 3);
  oval(c, 0, 0, 145, 24, '#fffced', ink, 3);
  oval(c, 0, 0, 130, 19, '#ffedc3', '#3eb7b0', 3);
  oval(c, 0, 1, 104, 15, '#c7783b7a');
  c.restore();
}

const sesame = [[-70,-23,-.34],[-58,-41,.4],[-35,-26,.24],[-8,-45,-.2],[5,-17,.45],[23,-56,-.3],[44,-30,-.32],[65,-36,.4],[79,-18,-.56],[-22,-59,.12]];

function bun(c) {
  const color = c.createRadialGradient(-22, -53, 1, -16, -45, 103);
  ['#fff69a','#ffc243','#ff8622','#ce491b'].forEach((s, i) => color.addColorStop(i / 3, s));
  paint(c, 'M-98-11C-94-87 88-99 98-11Q104 6 80 6Q-8 12-81 6Q-103 5-98-11Z', color, ink, 3.6);
  paint(c, 'M-93-11Q-84 0 2-3Q89 0 93-11Q99 4 75 3Q-2 9-80 2Q-97 1-93-11Z', '#ffc347', null);
  paint(c, 'M-81-35Q-72-49-47-56M-40-58l6-1', null, '#fff9ba', 4.3);
  for (const [x, y, tilt] of sesame) {
    oval(c, x+1, y+1.7, 4.9, 2.6, '#be5719a6', null, 0, tilt);
    oval(c, x, y, 4.9, 2.4, '#fffbcb', null, 0, tilt);
  }
}

/** base is the contact point with the last layer. */
export function drawLayer(c, type, cx, base, width, height, opts = {}) {
  c.save();
  c.translate(cx, base);
  c.lineJoin = c.lineCap = 'round';
  c.scale(width / 200, height / (type === 'bun_top' ? 64 : 22));
  switch (type) {
    case 'bun_bottom':
      paint(c, 'M-97-22Q-89-31 0-30T97-22Q104 6 67 6Q0 14-67 6Q-101 6-97-22Z',
        gloss(c, -24, 34, '#d96627','#ffbb45','#ed681e','#b83c21'));
      oval(c, 0, -21, 96, 9, '#ffda7c', '#ad491d', 2.3);
      paint(c, 'M-82-9Q-76-4-53-3M-44-2h12', null, '#ffe57d', 3.6);
      for (let i=-3;i<=3;i++) oval(c, i*24, -21+i%2*2, 3.4, 1.9, '#d58639');
      break;
    case 'bun_top':
      bun(c);
      break;
    case 'patty': {
      const burnt = opts.cook > 1.28;
      const raw = opts.cook < .52;
      paint(c, 'M-99-14Q-99-28-74-26Q-51-31-28-25Q6-30 25-25Q47-29 63-26Q94-31 99-14Q104 2 78 3Q62 9 39 4Q16 10 1 5Q-16 11-23 5Q-54 8-64 4Q-103 7-99-14Z',
        burnt ? '#482a23' : raw ? '#ea7057' : gloss(c, -25, 32, '#613226', '#ba5929', '#84331d', '#4b2220'));
      paint(c, 'M-88-13l8-2m9 7 10 2m13-9 7-1m15 5 15 2m22-4h7m22 4 11-5m24 4 6-4', null, burnt ? '#8e6355' : '#ef9d53', 3);
      paint(c, 'M-66-18l7 1m24 15h11m30-2h6m36-1h10m5-11 4-2', null, '#562222', 3.3);
      break;
    }
    case 'cheese':
      paint(c, 'M-102-16Q-99-25 0-26T101-15Q99-4 86-6Q75-4 68 3C52 12 43-3 26 3Q16 7 3 3C-14-5-14 8-14 16Q-23 28-27 15C-29-2-31-7-54 2Q-62 9-74 2Q-101-4-102-16Z',
        gloss(c, -21, 35, '#ffb813','#ffe33b','#ff9e0c'), '#9c411b', 2.5);
      paint(c, 'M-82-12q19 11 31 4m19-4q11 0 11 13m32-11 19-3m27 7 13-6', null, '#fffda2', 4);
      break;
    case 'lettuce':
      paint(c, 'M-100-22q21-13 45-5 27-9 55-4 51-6 95 8 31 20 0 22-17-6-25 1-11 12-31 0-11-8-25 1Q2 13-7 2q-21-16-39 1-10 8-20-1-6-10-21-3-31 8-13-21Z',
        gloss(c, -30, 34, '#e8fd70','#9ed831','#41aa3a'), '#35611f');
      paint(c, 'M-96-11q12-12 25-3m18 5q13-10 26-5m9-5q14 0 19 11m31-5q14-6 23 5m22-6h9', null, '#fbff8b', 4);
      break;
    case 'tomato':
      for (const x of [-50,48]) {
        oval(c,x,-9,52,14,gloss(c,-22,24,'#ff663f','#f13b30','#b32325'),'#772721',3);
        oval(c,x,-17,50,10,'#ff7650','#a32821',2.2);
        oval(c,x,-18,35,5,'#ffd78b');
        oval(c,x,-18,20,5,'#ff4730');
        oval(c,x-18,-6,14,1.8,'#ffad80');
      }
      break;
    case 'onion':
    case 'pineapple':
    case 'pickle':
    case 'jalapeno': {
      const [rim, inside, shine] = {
        onion:['#783969','#e49ee7','#ffe2fa'], pineapple:['#c26b20','#ffc636','#fff884'],
        pickle:['#446529','#94c53a','#ebf48d'], jalapeno:['#245535','#4ba838','#cffa73'],
      }[type];
      const many = type === 'pickle' || type === 'jalapeno';
      for (const x of many ? [-71,-26,24,71] : [-41,41]) {
        const radius = many ? 31 : 59;
        oval(c,x,-11,radius,15,inside,rim,3);
        oval(c,x,-17,radius-2,10,shine,rim);
        oval(c,x,-17,radius*.63,5,inside);
        if (many) for (let i=-1; i<=1; i++) oval(c,x+i*10,-17,2.7,2,rim);
        else oval(c,x,-17,radius*.4,3,rim);
        oval(c,x-10,-4,9,2,shine);
      }
      break;
    }
    case 'bacon':
    case 'sauce':
    case 'truffle': {
      const bacon = type === 'bacon';
      const dark = type === 'truffle';
      c.scale(0.25 + .75 * (opts.coverage ?? 1),1);
      const wave = 'M-94-13Q-77-28-56-15T-16-11Q4-28 23-13T59-11Q78-29 94-15';
      paint(c, wave, null, dark ? '#3f1c22' : '#95281d', bacon ? 24 : 19);
      paint(c, wave, null, dark ? '#674539' : bacon ? '#f45a36' : '#ff862d', bacon ? 19 : 14);
      paint(c, wave, null, dark ? '#cb916e' : '#ffddb2', bacon ? 5 : 3.2);
      break;
    }
    case 'egg':
      paint(c,'M-97-12Q-98-23-66-25Q-42-39-6-30Q37-33 55-25Q101-30 103-13Q99-1 73 0Q52 8 28 4Q-5 11-38 4Q-87 7-97-12Z','#fff8e0', '#a96127');
      oval(c,0,-17,37,15,gloss(c,-32,26,'#ffc616','#ff8621'),'#d97118');
      oval(c,-13,-23,9,3,'#ffffac');
      break;
    case 'mushroom':
      for (const x of [-70,-23,24,71]) {
        c.save(); c.translate(x,0);
        paint(c, 'M-11-13H9V3H-11Z', '#ffe1ae');
        paint(c, 'M-26-12C-27-36 25-33 25-12Q0-4-26-12Z', '#b46a38');
        oval(c,-8,-20,6,2,'#ffc385');
        c.restore();
      }
      break;
  }
  c.restore();
}

/** Searing changes the juice and grill lines as well as the base colour. */
export function drawPatty(c, cx, cy, r, { cook = 0, flipped = false, quality = null } = {}) {
  c.save();
  c.translate(cx,cy);
  c.scale(r/50,r/50);
  c.lineJoin = c.lineCap = 'round';
  oval(c,1,9,52,25,'#140e155e');
  const [top,edge] = cook < .35 ? ['#fb8c79','#b53836'] : cook < .76 ? ['#e07947','#8d3424']
    : cook < 1.12 ? ['#c56635','#71331f'] : cook < 1.32 ? ['#934728','#492322'] : ['#53332e','#261818'];
  oval(c,0,5,50,24,edge,ink,2.5);
  oval(c,0,-3,50,24,gloss(c,-28,49,top,top,edge),ink,2.5);
  for (let i=-2;i<=2;i++) {
    const y = 16 - Math.abs(i)*3;
    c.beginPath();
    c.moveTo(i*15-8,-3+y);
    c.lineTo(i*15+8,-3-y);
    c.strokeStyle = cook > .5 ? '#39161499' : '#93232555';
    c.lineWidth = 4;
    c.stroke();
  }
  for (let i=0; i<9; i++) {
    const a = 2*Math.PI*i/9 + .17;
    oval(c,42*Math.cos(a),-2+18*Math.sin(a), 2.6,1.45, cook < 1.2 ? '#ffdc99' : '#cb9259');
  }
  if (flipped) paint(c, 'M-34-12Q-27-20-7-21', null, '#fff3b265', 3.2);
  if (quality !== null) {
    c.strokeStyle = quality > .85 ? '#67f1bd' : quality > .6 ? '#ffd166' : '#ff7171';
    c.lineWidth = 4;
    c.beginPath(); c.ellipse(0,2,54,34,0,-Math.PI/2,-Math.PI/2+Math.PI*2*Math.max(0,Math.min(1,quality))); c.stroke();
  }
  c.restore();
}

export function drawIcon(c, type, x, y, size) {
  c.save();
  c.translate(x,y);
  c.scale(size/50,size/50);
  c.lineCap = c.lineJoin = 'round';
  switch (type) {
    case 'patty': drawPatty(c,0,0,23,{cook:.92}); break;
    case 'raw': drawPatty(c,0,0,23); break;
    case 'cheese':
      paint(c,'M-22 2 6-18Q21-14 22 2V15H-22Z', '#ffaf1d');
      paint(c,'M-22 2 6-18Q21-14 22 2Z','#ffe653');
      oval(c,-11,9,3,3,'#bd581a'); oval(c,8,7,4,3,'#d7701c'); oval(c,4,-6,4,2.5,'#ef9e0b');
      break;
    case 'lettuce':
      paint(c,'M-19 4Q-30-9-17-12Q-16-23-4-18Q5-29 13-16Q25-14 20-6Q31 8 15 13Q-7 29-19 4Z',
        gloss(c,-19,36,'#d4f555','#51af34'),'#3e7026');
      paint(c,'M-14 19Q5 4 11-9M-6 9-8-6m8 9 12-2',null,'#e0ff91',3.2);
      break;
    case 'tomato':
      oval(c,0,3,20,18,gloss(c,-16,35,'#ff8e56','#ed4228','#ad1e2b'),'#762825',3);
      paint(c,'M-16-12-4-14 2-23 5-15 16-16 7-9 9-4-2-9-10-6-7-10Z','#66b637','#485020',2);
      oval(c,-11,1,3,5,'#ffe0a7',null,0,.52);
      break;
    case 'pickle':
    case 'onion':
    case 'jalapeno':
    case 'pineapple': {
      const [edge,base,middle] = {pickle:['#477127','#81b532','#dffe78'],onion:['#7c426e','#d88ad3','#ffdaff'],
        jalapeno:['#105e3a','#3ca640','#9df462'], pineapple:['#bf700e','#ffc02c','#fff584']}[type];
      c.rotate(-.4);
      oval(c,0,3,21,16,base,edge,3); oval(c,0,-2,21,16,middle,edge,3);
      oval(c,0,-2,12,9,base,edge,2);
      if (type === 'pickle') for (const xx of [-6,0,6]) oval(c,xx,-2,1.8,3,middle);
      else oval(c,0,-2,7,5, type === 'onion' ? '#ffddff' : edge);
      break;
    }
    case 'bacon':
      c.rotate(-.38);
      for(const yy of [-8,8]){
        c.save(); c.translate(0,yy);
        const path='M-18 1Q-10-5 0 0T18-1';
        paint(c,path,null,'#802c23',14);paint(c,path,null,'#f66039',10);paint(c,path,null,'#ffcaad',3);
        c.restore();
      }
      break;
    case 'sauce':
    case 'truffle':
      paint(c,'M-12-4Q-12-10-5-11L-3-22H3L5-11Q12-9 12-4V16Q12 22 0 22T-12 16Z',type==='sauce'?'#ff7132':'#75452c');
      paint(c,'M-12-2H12V12H-12Z','#fff5c6',ink,2);
      paint(c,'M-7-10H7',null,'#ffd53e',4);
      oval(c,0,5,4,4,'#fd6331');
      break;
    case 'mushroom':
      paint(c,'M-7-4-10 17Q0 24 10 17L7-4Z','#fff0cf');
      paint(c,'M-21 3C-25-28 23-29 21 3Q0 10-21 3Z', gloss(c,-18,26,'#e6ae64','#9c4728'));
      oval(c,-8,-8,6,3,'#ffe4b0',null,0,-.55);
      break;
    case 'egg':
      paint(c,'M-21 0Q-17-20-2-17Q12-24 20-8Q29 6 13 13Q10 21-6 18Q-27 19-21 0Z','#fffbe4','#b96f37');
      oval(c,2,0,11,10,'#ffae19','#ee872a');
      oval(c,-1,-4,4,2,'#fff69d');
      break;
    case 'bun_top':
    case 'bun_bottom':
      drawLayer(c,type,0,11,46,22);
      break;
  }
  c.restore();
}
