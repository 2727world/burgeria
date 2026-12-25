/** Miso's head, tail, toque and paws on the existing chef.glb arm and apron rig. */
import * as THREE from '../vendor/three.module.js';

const sphere=new THREE.SphereGeometry(1,20,14);
const ivory=0xfff5d8, ginger=0xff9430, chocolate=0x421d2a;
const material=(color,roughness=.68)=>new THREE.MeshStandardMaterial({
  color,roughness,envMapIntensity:.5,emissive:color,emissiveIntensity:.12,
});

export function fitMiso(root,shadows) {
  const rig=root.getObjectByName('Chef');
  const original=rig?.getObjectByName('Head');
  if(!original) return null;
  const coat=material(ivory), orange=material(ginger), dark=material(chocolate,.4);
  const white=material(0xfffdf8), rose=material(0xff897a), gold=material(0xffb516);
  const teal=material(0x14aa91), scarf=material(0xe93728);
  const add=(parent,geometry,mat,x,y,z)=>{
    const obj=new THREE.Mesh(geometry,mat);
    obj.castShadow=shadows; obj.position.set(x,y,z); parent.add(obj);
    return obj;
  };
  const ball=(parent,mat,x,y,z,sx,sy,sz)=>{
    const obj=add(parent,sphere,mat,x,y,z); obj.scale.set(sx,sy,sz); return obj;
  };
  const arc=(parent,mat,points,r)=>{
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return add(parent,new THREE.TubeGeometry(curve,12,r,6,false),mat,0,0,0);
  };
  const head=new THREE.Group();
  head.name='MisoHead'; head.position.copy(original.position); head.position.y+=4;
  original.visible=false; rig.add(head);
  // Tilt at the neck so the face is visible to the overhead restaurant camera.
  head.rotation.x=-.39;
  const face=new THREE.SphereGeometry(1,52,34);
  const pos=face.attributes.position, values=[];
  const cream=new THREE.Color(ivory), fur=new THREE.Color(ginger);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i);
    const patch=y>.03 && ((x+.66)**2+(y-.82)**2<.55 || (x-.87)**2+(y-.91)**2<.48);
    const shade=patch?fur:cream;
    values.push(shade.r,shade.g,shade.b);
  }
  face.setAttribute('color',new THREE.Float32BufferAttribute(values,3));
  const faceMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.73,envMapIntensity:.5});
  add(head,face,faceMat,0,0,0).scale.set(19,15.3,14.4);
  const eyes=[];
  for(const d of [-1,1]) {
    const ear=add(head,new THREE.ConeGeometry(7.7,17,6),orange,d*14,11,-.5);
    ear.rotation.z=-d*.4;
    add(head,new THREE.ConeGeometry(4.7,12,6),rose,d*14.5,11.5,4).rotation.z=ear.rotation.z;
    const eye=new THREE.Group(); eye.position.set(d*7.2,.25,13.1);
    head.add(eye); eyes.push(eye);
    ball(eye,dark,0,0,0,2.25,3.25,1.08);
    ball(eye,white,-.76,1.24,.91,.79,.96,.48);
    ball(head,rose,d*11.7,-3,10.8,3.45,1.56,.91).rotation.y=d*.64;
    ball(head,coat,d*2.85,-4.15,12.95,4.3,2.76,1.9);
    arc(head,dark,[[d*5.7,5.55,12.82],[d*7.5,6.18,12.3],[d*9.1,5.8,11.86]],.53);
    for(let k=0;k<2;k++){
      arc(head,dark,[[d*14,-3-2*k,8],[d*18,-3.4-2.5*k,7],[d*22,-3-4*k,5]],.51);
    }
  }
  ball(head,dark,0,-2.55,15.25,1.98,1.3,.96);
  ball(head,dark,0,-6.4,13.63,2.35,2.4,.75);
  ball(head,rose,0,-7.43,14.22,1.57,1,.38);
  const hat=new THREE.Group(); head.add(hat); hat.position.set(-1,13,-2.1); hat.rotation.z=.12;
  add(hat,new THREE.CylinderGeometry(13,13.9,6,28),white,0,2,0);
  add(hat,new THREE.CylinderGeometry(13.5,13.7,1.8,28),teal,0,1,0);
  ball(hat,white,-9,9.8,0,8,7.1,9);
  ball(hat,white,9,9.8,0,8,7.1,9);
  ball(hat,white,0,12,0,10.8,8.75,11.7);
  const badge=new THREE.Shape();
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5,r=i%2?2.15:4.45;
    if(i===0) badge.moveTo(0,r); else badge.lineTo(Math.sin(a)*r,Math.cos(a)*r);
  }
  badge.closePath();
  add(hat,new THREE.ExtrudeGeometry(badge,{depth:1,bevelSize:.36,bevelThickness:.28,bevelSegments:2}),gold,4,3,13.16);

  const tail=new THREE.Group(); tail.name='MisoTail'; tail.position.set(-6,31,-3); rig.add(tail);
  arc(tail,orange,[[0,0,0],[-20,7,-5],[-26,21,-7],[-23,29,-8]],4.25);
  ball(tail,coat,-22,29,-8,4.28,5.75,4.4).rotation.z=-.49;
  ball(tail,scarf,-25.7,22,-7.2,4.5,2.45,4.6);
  for(const name of ['Apron','ApronPocket','ApronTie','ApronStrapL','ApronStrapR']){
    const part=rig.getObjectByName(name);
    if(part?.isMesh) part.material=name==='ApronPocket'?gold:teal;
  }
  for(const name of ['Scarf','ScarfKnot']) {
    const part=rig.getObjectByName(name);
    if(part?.isMesh) part.material=scarf;
  }
  for(const d of ['L','R']){
    const arm=rig.getObjectByName('Arm'+d);
    if(!arm) continue;
    for(const type of ['Thumb','Hand']) {
      const part=arm.getObjectByName(type+d);
      if(part) part.visible=false;
    }
    const forearm=arm.getObjectByName('Forearm'+d);
    if(forearm) forearm.material=orange;
    ball(arm,coat,0,-28,0,4.8,5.5,4.5);
    ball(arm,coat,-2.55,-27.7,3,2.6,3.3,2.2);
  }
  return {head,eyes,tail};
}

export function poseMiso(rig,t,orders,cooking,arms) {
  const {head,eyes,tail}=rig;
  const wave=orders||t%9<1.65;
  head.rotation.x=-.39+.054*Math.sin(t*2.12);
  head.rotation.y=-.13+.18*Math.cos(t*.64);
  head.rotation.z=.06*Math.sin(t*1.42);
  const open=Math.min(1,Math.abs((t%4.6)-1.6)*12+.06);
  for(const eye of eyes) eye.scale.y=open;
  tail.rotation.z=.19*Math.sin(t*3.25);
  arms.forEach((arm,i)=>{
    const raised=wave&&i===0;
    const target=raised?-2.13-.22*Math.cos(8.2*t):i?.28:-.28;
    arm.rotation.z+=(target-arm.rotation.z)*.19;
    arm.rotation.x=-.45+(cooking?.57:.26)*Math.sin(t*(cooking?5.5:1.55)+i*Math.PI);
  });
}
