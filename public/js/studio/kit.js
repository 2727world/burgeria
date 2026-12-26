/**
 * Small solid modelling vocabulary for Burgeria. Y points up, +Z towards the
 * diner. The projection helpers keep every clickable foot on the 2D floor.
 */
import * as T from '../../vendor/three.module.js';
export { T };
export const TAU = 2*Math.PI;
export const angle = 32*Math.PI/180, depth = Math.sin(angle), up = Math.cos(angle);
export const zAt = y => (y-380)/depth;
export const height = h => h/up;
export const shade = (hex,amount) => new T.Color(hex).multiplyScalar(amount);
const parts = new Map();
const sphere = new T.SphereGeometry(1,16,11);
const unit = new T.BoxGeometry();
const diffuse = new T.MeshLambertMaterial({ vertexColors:true });

// Deliberately soft warm silhouette light rather than an outline pass. Normals
// are already in view space. Orthographic camera rays are parallel to +Z.
diffuse.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float edge = pow(1. - max(0., normal.z), 3.1);
    float key = smoothstep(-.65, .9, dot(normal, normalize(vec3(-.42,.83,.35))));
    vec3 sun = vec3(1.,.82,.58);
    outgoingLight += edge * (.014 + .105*key) * sun * (.32 + diffuseColor.rgb);
    outgoingLight += .056 * pow(max(0., dot(normal,normalize(vec3(-.30,.44,.85)))),35.) * sun;
    #include <opaque_fragment>
  `);
};

export function group(parent,x=0,y=0,z=0) {
  const o = new T.Group();
  o.position.set(x,y,z);
  parent?.add(o);
  return o;
}
export const at=(parent,x,y,h=0)=>group(parent,x,height(h),zAt(y));

function cached(key, create) {
  if (!parts.has(key)) parts.set(key,create());
  return parts.get(key);
}

export function solid(parent,geo,tint,x=0,y=0,z=0) {
  let material=tint;
  if (!material?.isMaterial) {
    const color = new T.Color(tint).getHex();
    material=geo.attributes.color ? diffuse : cached('m'+color,()=>new T.MeshLambertMaterial({color}));
  }
  const o = new T.Mesh(geo, material);
  o.position.set(x,y,z);
  o.castShadow = o.receiveShadow = !material.isMeshBasicMaterial;
  parent.add(o);
  return o;
}

export function ball(p,color,x,y,z,rx,ry=rx,rz=rx) {
  const o=solid(p,sphere,color,x,y,z);
  o.scale.set(rx,ry,rz);
  return o;
}

// Nonuniform subdivisions put polygons in the bevel and leave a wide flat face.
function rounded(w,h,d,r) {
  r=Math.min(w/2,h/2,d/2,r);
  return cached([w,h,d,r].join(':'),()=>{
    const geo=new T.BoxGeometry(2,2,2,5,5,5);
    const pos=geo.attributes.position, norm=geo.attributes.normal;
    const half=new T.Vector3(w/2,h/2,d/2).addScalar(-r);
    const a=new T.Vector3(),n=new T.Vector3();
    const axis = val=>Math.sign(val)*Math.max(0,(Math.abs(val)-.20001)*1.25);
    for(let i=0;i<pos.count;i++){
      a.fromBufferAttribute(pos,i);
      n.set(axis(a.x),axis(a.y),axis(a.z)).normalize();
      pos.setXYZ(i,Math.sign(a.x)*half.x+r*n.x,Math.sign(a.y)*half.y+r*n.y,Math.sign(a.z)*half.z+r*n.z);
      norm.setXYZ(i,n.x,n.y,n.z);
    }
    return geo;
  });
}
export function block(p,c,x,y,z,w,h,d,r=0) {
  const o=solid(p,r?rounded(w,h,d,r):unit,c,x,y,z);
  if(!r) o.scale.set(w,h,d);
  return o;
}
export function drum(p,c,x,y,z,r,h,r2=r,n=28) {
  const geo=cached('c'+[r/r2,n],()=>new T.CylinderGeometry(r/r2,1,1,n));
  const o=solid(p,geo,c,x,y,z);
  o.scale.set(r2,h,r2);
  return o;
}
export function ring(p,c,x,y,z,r,tube,n=36) {
  const geo=cached('r'+[r,tube,n],()=>new T.TorusGeometry(r,tube,7,n));
  const o=solid(p,geo,c,x,y,z);
  o.rotation.x=-Math.PI/2;
  return o;
}
export function path(p,c,points,r,steps=12) {
  const curve=new T.CatmullRomCurve3(points.map(q=>new T.Vector3(...q)));
  return solid(p,new T.TubeGeometry(curve,steps,r,6,false),c);
}
export function profile(p,c,points,n=36) {
  return solid(p,new T.LatheGeometry(points.map(q=>new T.Vector2(...q)),n),c);
}

/** Bake solid children into one vertex-colour mesh. Leave decals, transparent
 * shadows and articulated subgroups separate. Shared primitives are never mutated. */
export function batch(root) {
  const mesh=[];
  root.updateWorldMatrix(true,true);
  root.traverse(o=>{
    if (o.isMesh && !o.material.map && o.material.isMeshLambertMaterial) mesh.push(o);
  });
  if (!mesh.length) return;
  const v=mesh.reduce((a,m)=>a+m.geometry.attributes.position.count,0);
  const f=mesh.reduce((a,m)=>a+(m.geometry.index?.count || m.geometry.attributes.position.count),0);
  const pos=new T.BufferAttribute(new Float32Array(v*3),3);
  const norm=new T.BufferAttribute(new Float32Array(v*3),3);
  const rgb=new T.BufferAttribute(new Float32Array(v*3),3);
  const idx=new T.BufferAttribute(v<65536?new Uint16Array(f):new Uint32Array(f),1);
  const inv=root.matrixWorld.clone().invert();
  const relative=new T.Matrix4(), normalMatrix=new T.Matrix3(), a=new T.Vector3();
  let vi=0,fi=0;
  for (const o of mesh) {
    const g=o.geometry, {position,normal,color}=g.attributes;
    relative.multiplyMatrices(inv,o.matrixWorld);
    normalMatrix.getNormalMatrix(relative);
    const c=o.material.color;
    const end=g.index?.count ?? position.count;
    for(let i=0;i<end;i++) idx.setX(fi++,vi+(g.index?g.index.getX(i):i));
    for(let i=0;i<position.count;i++,vi++){
      a.fromBufferAttribute(position,i).applyMatrix4(relative);
      pos.setXYZ(vi,a.x,a.y,a.z);
      a.fromBufferAttribute(normal,i).applyNormalMatrix(normalMatrix);
      norm.setXYZ(vi,a.x,a.y,a.z);
      if(color) rgb.setXYZ(vi,color.getX(i)*c.r,color.getY(i)*c.g,color.getZ(i)*c.b);
      else rgb.setXYZ(vi,c.r,c.g,c.b);
    }
    o.removeFromParent();
  }
  const result=new T.BufferGeometry();
  result.setAttribute('position',pos);
  result.setAttribute('normal',norm);
  result.setAttribute('color',rgb);
  result.setIndex(idx);
  result.computeBoundingSphere();
  return solid(root,result,diffuse);
}

export function texture(w,h,paint) {
  const cv=document.createElement('canvas');
  cv.width=w; cv.height=h;
  paint(cv.getContext('2d'),w,h);
  const map=new T.CanvasTexture(cv);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

export function face(p,map,x,y,z,w,h,{flat=false,alpha=false}={}) {
  const props={map,transparent:alpha,depthWrite:!alpha};
  const m=flat?new T.MeshBasicMaterial(props):new T.MeshLambertMaterial(props);
  const o=solid(p,new T.PlaneGeometry(w,h),m,x,y,z);
  o.castShadow=false;
  return o;
}

export function contact(p,x,y,z,w,d,opacity=.54) {
  const tex=cached('contact',()=>texture(128,128,c=>{
    const g=c.createRadialGradient(64,64,0,64,64,64);
    for(const [t,a] of [[0,.98],[.27,.88],[.57,.52],[.81,.13],[1,0]]) g.addColorStop(t,'rgba(89,36,23,'+a+')');
    c.fillStyle=g;c.fillRect(0,0,128,128);
  }));
  const mat=cached('blob'+opacity,()=>new T.MeshBasicMaterial({map:tex,opacity,transparent:true,depthWrite:false}));
  const o=solid(p,cached('quad',()=>new T.PlaneGeometry()),mat,x,y,z);
  o.scale.set(w,d,1); o.rotation.x=-Math.PI/2;
  return o;
}

export function lightRoom(scene, {shadows=false, extent=840}={}) {
  const hemi=new T.HemisphereLight('#fffbfa','#efcbd3',1.73);
  const sun=new T.DirectionalLight('#ffefd4',1.78);
  sun.position.set(170,980,370);
  sun.target.position.set(595,0,0);
  sun.castShadow=shadows;
  sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{near:10,far:2400,left:-extent,right:extent,top:extent,bottom:-extent});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=1.6;
  sun.shadow.bias=-.00025;
  const bounce=new T.DirectionalLight('#a7efff',.82);
  bounce.position.set(3,1,-3);
  scene.add(hemi,sun,sun.target,bounce);
  return sun;
}
