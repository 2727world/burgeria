/** Guests on the ticket and in the dining room use the same face, outfit and accessories. */
import { paint, oval, ink } from './ink.js';
import { drawLayer } from './plating.js';

const cream='#fff4d8', pupil='#39212b';
const cuts = [
  'M-23 3Q-30-25-7-24L-10-28Q-2-31 4-26Q27-27 23 4L18-10Q12-8 6-14L7-9Q-1-8-7-14L-7-8Q-16-9-20-6Z',
  'M-24 6Q-32-18-13-23Q9-32 18-17Q28-16 23 6Q20-4 14-13Q7-2-6-5L-3-10Q-10-4-20-4Z',
  'M-23 5Q-32-5-26-11Q-29-21-18-21Q-16-28-8-25Q2-32 9-25Q22-26 21-18Q31-14 24-7L23 5L18-6Q12-5 9-12Q1-6-5-12Q-11-7-18-9Z',
  'M-23 4Q-27-9-20-18Q-13-30 7-24Q26-21 24 3Q18-2 15-10L16-5Q1-7-7-13Q-11-6-19-4Z'
];

function face(c,person,mood,look=0,blink=false) {
  const {skin,hair,hairstyle:cut,kind,shirt}=person;
  c.save();
  c.lineJoin=c.lineCap='round';
  if (cut===1 || cut===3) {
    paint(c,'M-23-5Q-23 5-29 15Q-23 23-6 19H17Q31 16 24-6Z',hair,ink,2);
    if (cut===3) oval(c,-16,-18,11,10,hair,ink,2);
  }
  for (const s of [-1,1]) {
    oval(c,s*22,5,5,6,skin,ink,2);
    oval(c,s*23,6,2,3,'#e479608c');
  }
  oval(c,0,1,23,21,skin,ink,2.3);
  paint(c,'M-21 6Q2 30 21 6Q16 21 0 21Q-17 20-21 6','#92342326',null);
  c.save(); c.translate(look*2,0);
  for(const s of [-1,1]) {
    const x=s*9;
    oval(c,s*14,10,5.5,3,'#ef5a4770');
    if(blink) {
      c.save(); c.translate(x,4); paint(c,'M-3 0Q0 2 3 0',null,pupil,1.7); c.restore();
    } else {
      oval(c,x,4,2.65,3.75,pupil);
      oval(c,x-.75,2.8,.9,1.3,'#fff');
    }
    c.save(); c.translate(x,-2); c.scale(s,1);
    c.rotate(mood<.3?-.45:.1);
    paint(c,'M-3 0Q0-2 3 0',null,hair,1.4); c.restore();
  }
  if(kind==='critic'||kind==='regular'||person.face===2) {
    for(const k of [-1,1]) oval(c,k*9,4,7.5,6.4,'#c0fbff31',kind==='regular'?'#ad6922':pupil,1.6);
    paint(c,'M-2 4Q0 2 2 4M16 2L21 0M-16 2L-21 0',null,pupil,1.4);
  }
  if(mood>.65) {
    paint(c,'M-4 11Q0 13 4 11Q0 20-4 11Z','#fc8567',ink,1.5);
  } else paint(c,mood>.3?'M-3 12Q0 14 3 12':'M-3 14Q0 10 3 14',null,ink,1.8);
  c.restore();
  paint(c,cuts[cut] || cuts[0],hair,ink,2);
  paint(c,'M-16-15Q-12-20-7-19M-3-20h3',null,'#fff5d356',2.5);
  if (kind==='student') {
    paint(c,'M-24-11Q-21-29 0-29Q19-29 23-11Q1-16-24-11Z',shirt,ink,2);
    paint(c,'M-12-11Q4-18 23-11L30-8Q30-2 17-5Q6-10-12-11Z','#ffbd46',ink,2);
    oval(c,6,-21,4,4,cream);
    paint(c,'M-16-20Q-13-24-8-24',null,'#ffffff73',2.4);
  } else if (kind==='foodie'||kind==='influencer') {
    paint(c,'M-23-9Q-14-24 9-20',null,'#ffca57',3);
    paint(c,'M-16-19Q-27-36-31-23Q-35-12-16-19Q-5-4-1-15Q0-26-16-19Z','#ff685d',ink,1.8);
    oval(c,-16,-19,4,4,'#ffdc5f',ink,1.6);
  } else if (kind==='critic') {
    paint(c,'M-25-10Q-32-22-8-27Q12-31 21-21L19-14Q-5-12-25-10Z','#b94439',ink,2);
    oval(c,-3,-27,4,2.5,'#9c3725',ink,1.5);
  }
  c.restore();
}

export function drawCustomer(c,person,x,y,r,mood=.8) {
  c.save(); c.translate(x,y); c.scale(r/28,r/28);
  oval(c,0,0,27,27,'#ffd894','#9c5636',2);
  c.clip();
  oval(c,0,28,22,16,person.shirt,ink,2);
  face(c,person,mood);
  c.restore();
}

function limb(c,x,y,phase,shirt,skin,leg=false) {
  c.save(); c.translate(x,y); c.rotate(phase);
  paint(c,'M0 0V18',null,ink,12);
  paint(c,'M0 0V18',null,leg?'#405175':skin,8);
  if (leg) {
    paint(c,'M-6 21Q-6 15-1 14Q9 13 10 21Z',cream,ink,2);
    paint(c,'M-5 19H8',null,shirt,2);
  } else {
    oval(c,0,18,5,5,skin,ink,1.7);
    paint(c,'M0 0V8',null,ink,14); paint(c,'M0 0V8',null,shirt,10);
  }
  c.restore();
}

export function drawWalker(c,person,x,y,{t,dir,scale,mood,walking,sitting,carrying,phase}) {
  const {skin,shirt,kind}=person;
  const swing = walking ? Math.sin(phase)*.59 : 0;
  const bob = walking ? -Math.abs(swing)*6 : Math.sin(t*3)*1.35;
  c.save(); c.translate(x,y); c.scale(dir*scale,scale);
  c.lineJoin=c.lineCap='round';
  oval(c,0,1,27,7,'#692d2344');
  for (let s of [-1,1]) limb(c,s*8,-21,s*swing-(sitting?.65:0),shirt,skin,true);
  c.translate(0,bob);
  if (kind==='student') paint(c,'M-17-49Q-29-50-27-22Q-20-16-14-22Z','#ffae2e',ink,2.3);
  limb(c,15,-46,-.35-swing*.78,shirt,skin);
  paint(c,'M-18-24Q-20-54-8-54H8Q20-52 18-22Q1-15-18-24Z',shirt,ink,2.3);
  paint(c,'M-17-27Q0-21 17-27V-23Q0-17-17-23Z','#ffffff59',null);
  paint(c,'M-11-52L0-38L11-52',cream,ink,1.7);
  if (kind==='worker') paint(c,'M0-44L5-32L1-27L-4-31Z','#ffbf2e',ink,1.5);
  if (kind==='foodie'||kind==='influencer') {
    paint(c,'M-9-48L0-32L11-47',null,pupil,1.8);
    paint(c,'M-7-38H11V-27H-7Z','#526474',ink,2);
    oval(c,3,-32,4,4,'#69e2db',ink,1.5);
  }
  c.save(); c.translate(0,-68);
  c.rotate(walking?swing*.085:Math.sin(t*2)*.043); c.scale(1.09,1.09);
  face(c,person,mood,walking || sitting ? 1 : -.25,t%4.2<.13);
  c.restore();
  const hold = carrying || sitting;
  limb(c,-16,-44,hold?-.98:.25+swing*.7,shirt,skin);
  if (hold) {
    c.save(); c.translate(sitting?17:10,sitting?-42+Math.sin(t*4)*4:-28);
    oval(c,0,4,21,5,cream,ink,1.6);
    for(const [i,type] of ['bun_bottom','patty','lettuce','bun_top'].entries())
      drawLayer(c,type,0,1-4*i,33,type==='bun_top'?9:4,{cook:.95});
    c.restore();
  }
  c.restore();
}
