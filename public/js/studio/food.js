/** Edible geometry. One unit burger has a radius of 100. The same ingredients
 * are used on the hot plate, the sandwich, in the prep bins and at the tables. */
import {T, TAU, group, block, ball, ring, drum, solid, path, profile, batch} from './kit.js';

export const layerH = {bun_bottom:28,bun_top:55,patty:25,cheese:7,lettuce:14,tomato:13,
  onion:10,pickle:11,bacon:10,sauce:7,truffle:7,mushroom:14,jalapeno:10,pineapple:12,egg:13};
const recipes = new Map();

function tint(geo,fn){
  const p=geo.attributes.position;
  const values=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++) {
    const color=fn(p.getX(i),p.getY(i),p.getZ(i));
    color.toArray(values,i*3);
  }
  geo.setAttribute('color',new T.BufferAttribute(values,3));
}

function bread(g,top) {
  const shape=top?[[0,0],[91,0],[98,2],[100,7],[99,14],[95,22],[88,31],[79,38],[67,44],[55,48],[40,51],[24,54],[0,55]]
    :[[0,0],[81,0],[91,2],[97,6],[100,13],[100,20],[98,25],[93,28],[0,28]];
  const bun=profile(g,0xffffff,shape,56);
  const crust = new T.Color('#bc411a'), soft = new T.Color('#ffbc50'), edge = new T.Color('#ffde8c');
  tint(bun.geometry,(x,y,z)=>{
    const noise=Math.sin(.28*x+.36*z)*.045;
    const f=top?Math.min(1, Math.abs(y-14)/38):Math.max(0,1-Math.abs(y-14)/13);
    const c=crust.clone().lerp(soft,Math.max(.06,.92-f*.68+noise));
    if (y>(top?40:24) || y<4) c.lerp(edge,top?y<4?.77:.03:.42);
    return c;
  });
  if(!top) {
    ring(g,'#ffe29d',0,24,0,94,3.4);
    drum(g,'#f6ba6e',0,28,0,92,1.6);
    return;
  }
  for(let i=0;i<45;i++) {
    const a=i*2.39996, r=Math.sqrt((i+.3)/45)*91;
    const k=1-Math.pow(r/100,2);
    const seed=ball(g,i%3?'#fff4bf':'#ffe19a',Math.cos(a)*r,9+46*Math.sqrt(k),Math.sin(a)*r,4.7,1.3,2);
    seed.rotation.set(.15*Math.cos(a),i*1.73,-.25*Math.sin(a));
  }
}

function patty(g) {
  const meat=profile(g,0xffffff,[[0,0],[74,0],[88,1],[94,5],[95,12],[94,19],[90,24],[78,25],[0,25]],64);
  const p=meat.geometry.attributes.position;
  for(let i=0;i<p.count;i++) {
    const a=Math.atan2(p.getX(i),p.getZ(i));
    const n=1+.014*Math.sin(a*17)+.012*Math.cos(a*11+p.getY(i)*.12);
    p.setXYZ(i,p.getX(i)*n,p.getY(i)+1.3*Math.sin(a*9),p.getZ(i)*n);
  }
  meat.geometry.computeVertexNormals();
  tint(meat.geometry,(x,y,z)=>new T.Color(y>20?'#b65630':y<6?'#56201c':'#8b3922')
    .multiplyScalar(1+.16*Math.sin(x*.83-z*.37)+.10*Math.cos(y)));
  for(let i=0;i<34;i++){
    const a=i*TAU/34;
    ball(g,i%3?'#7d341e':'#b4572d',Math.sin(a)*92,12+4*Math.cos(a*10),Math.cos(a)*92,4+i%4,4,4+i%4);
  }
  for(let i=-2;i<=2;i++) {
    const z=i*29, l=Math.sqrt(85*85-z*z);
    block(g,'#54231b',0,25,z,l*2,2.8,10,1.3);
  }
  for(let i=0;i<18;i++) {
    const a=i*2.4,r=12+((i*29)%72);
    ball(g,i%3?'#e88f55':'#f5b377',r*Math.sin(a),26,r*Math.cos(a),1.6+i%3,1,1.5);
  }
}

// A wavy closed skin is used for both the irregular lettuce edge and the
// corners of the slice melting over a round patty. Normals follow the bends.
function slice(g,lettuce) {
  const geo = new T.BoxGeometry(174,lettuce?4.7:5,174,26,1,26);
  const pos=geo.attributes.position;
  for (let i=0;i<pos.count;i++) {
    let x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    const a=Math.atan2(z,x);
    if(lettuce) {
      const u=x/87, v=z/87;
      const r=110+6*Math.sin(a*10)+5*Math.cos(a*17);
      x=u*r*Math.sqrt(1-v*v*.5); z=v*r*Math.sqrt(1-u*u*.5);
      const f=Math.hypot(x,z)/110;
      y+=6+f*f*(7*Math.sin(12*a)+5*Math.cos(18*a)-5);
    }else{
      const fall=Math.max(0,Math.hypot(x,z)-85);
      y+=4-.021*fall*fall;
      const k=1-.000091*fall*fall;
      x*=k; z*=k;
    }
    pos.setXYZ(i,x,y,z);
  }
  geo.computeVertexNormals();
  tint(geo,(x,y,z)=>new T.Color(lettuce?'#419c30':'#f78c12')
    .lerp(new T.Color(lettuce?'#b4e732':'#ffdf38'),Math.min(1,Math.hypot(x,z)/110)));
  solid(g,geo,'#ffffff').rotation.y=lettuce?.3:.61;
  if(!lettuce) {
    for(const a of [.19,1.5,2.38,3.4]) {
      const r=96, x=Math.sin(a)*r,z=Math.cos(a)*r;
      ball(g,'#ffbc12',x,-1,z,6,5+4*Math.cos(a*3),5);
    }
  }
}

function tomato(g){
  for(const side of [-1,1]){
    const t=group(g,side*40,0,side*4);
    t.rotation.z=side*.033;
    drum(t,'#dc231a',0,5,0,55,12);
    drum(t,'#ff6540',0,11.5,0,50,1.5);
    ring(t,'#ff9471',0,12,0,47,1.24);
    for(let i=0;i<5;i++){
      const a=i*TAU/5,b=group(t);b.rotation.y=a;
      ball(b,'#c52a1c',0,12,29,16,2,10);
      for(let j=-1;j<=1;j++) ball(b,'#ffd391',j*7,14,30-j*j*2,1.8,1,3);
    }
    ball(t,'#ffce7a',0,12,0,7,2,7);
  }
}

function rings(g,type) {
  if (type==='pineapple'){
    ring(g,'#ffbf05',0,6,0,55,27).scale.z=.27;
    for(let i=0;i<14;i++) {
      const b=group(g);b.rotation.y=i*TAU/14;
      ball(b,'#ffdf3c',0,8,55,9,4,21);
    }
    return;
  }
  for(let i=0;i<3;i++){
    const a=(i+.5)*TAU/3;
    const b=group(g,Math.cos(a)*48,2+i*2,Math.sin(a)*48);
    b.rotation.y=a;
    if(type==='onion'){
      ring(b,'#8b346f',0,2,0,43,7.3).scale.z=.77;
      ring(b,'#f499da',0,5,0,43,5).scale.z=.7;
      ring(b,'#fff0eb',0,8,0,42,1.4);
    }else{
      drum(b,'#40851f',0,2,0,41,9,42,18);
      drum(b,type==='pickle'?'#b0da36':'#55ad31',0,7,0,36,2);
      for(let j=0;j<8;j++){
        const ang=j*TAU/8;
        ball(b,'#ffe58c',18*Math.sin(ang),8,18*Math.cos(ang),2.6,1.4,4.6).rotation.y=ang;
      }
    }
  }
}

function extra(g,type,coverage){
  if(type==='egg'){
    ball(g,'#fffbe5',0,6,0,94,8,88);
    ball(g,'#ffb209',0,11,3,33,16,36);
    ball(g,'#ffe66f',-7,24,7,12,4,5);
  } else if(type==='bacon'){
    for(let i=-1;i<=1;i++) {
      const strip=group(g);strip.rotation.y=.23;
      const geo=new T.BoxGeometry(177,8,48,16,1,6),p=geo.attributes.position;
      for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)+Math.sin(p.getX(j)*.104+i)*5);
      geo.computeVertexNormals();
      tint(geo,(x,y,z)=>new T.Color(Math.abs(Math.abs(z)-9)<4.5?'#ffd29f':'#cc381d'));
      solid(strip,geo,'#fff',0,6,i*51);
    }
  } else if(type==='mushroom') {
    for (let i=0;i<5;i++){
      const side=group(g);side.rotation.y=i*TAU/5;
      ball(side,'#e1a668',0,6,63,30,10,20);
      block(side,'#ffdfb7',0,7,39,21,11,30,5);
    }
  } else {
    const pts=[];
    for(let i=0;i<65;i++) {
      const a=i*.33,r=(6+i*1.29)*Math.max(.18,coverage);
      pts.push([Math.cos(a)*r,4,Math.sin(a)*r]);
    }
    path(g,type==='truffle'?'#5e3123':'#ef4117',pts,8,85);
  }
}

export function ingredient(parent,type,coverage=1) {
  const spread=type==='sauce'||type==='truffle';
  const key=spread ? type+Math.round(coverage*18) : type;
  if(!recipes.has(key)){
    const t=group();
    if(type.startsWith('bun')) bread(t,type==='bun_top');
    else if(type==='patty') patty(t);
    else if(type==='cheese' || type==='lettuce') slice(t,type==='lettuce');
    else if(type==='tomato') tomato(t);
    else if(['pickle','onion','jalapeno','pineapple'].includes(type)) rings(t,type);
    else extra(t,type,coverage);
    const baked=batch(t);
    recipes.set(key,baked);
  }
  const obj=recipes.get(key).clone();
  parent.add(obj); obj.name=type;
  return obj;
}

export function littleBurger(parent,x,y,z,r=17) {
  const b=group(parent,x,y,z);
  b.scale.setScalar(r/100);
  drum(b,'#ee9434',0,12,0,97,24,93,16);
  drum(b,'#84301a',0,36,0,99,26,97,16);
  block(b,'#ffbd16',0,51,0,166,10,166).rotation.y=.32;
  drum(b,'#e6341f',0,61,0,95,14,99,16);
  drum(b,'#83c831',0,72,0,105,11,100,16);
  profile(b,'#f89b24',[[0,77],[98,77],[100,90],[85,110],[58,121],[0,130]],20);
  return b;
}
