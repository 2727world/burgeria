import { T } from './kit.js';

// A small camera-facing quad per hot surface. The vertex shader projects the
// real 3D anchor and offsets the corners in view space. It doesn't need a copy
// of the screen or a render target, and other food can occlude the vapour.
const strip = new T.PlaneGeometry(1,1);
const vertexShader = `
  varying vec2 vSteam;
  uniform vec2 size;
  void main(){
    vSteam = uv;
    vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
    center.xy += vec2(position.x, position.y+.5) * size;
    gl_Position = projectionMatrix * center;
  }
`;
const fragmentShader = `
  varying vec2 vSteam;
  uniform float clock;
  uniform float heat;
  uniform float charred;
  void main() {
    float y = vSteam.y;
    float x = (vSteam.x-.5)*2.;
    float amount = 0.;
    // Three asymmetric plumes. Cool steam narrows near the grill. Overcooked
    // sides release a dense, darker cloud. No screen-space noise texture.
    for(int i=0; i<3; ++i) {
      float k = float(i)-1.;
      float p = y*(5.8+k) - clock*(2.45+k*.17) + k*3.8;
      float phase = sin(p) + .37*sin(1.95*p+1.2*k);
      float trail = k*.48 + y*.14*phase + sin(p*.7)*.04;
      float width = .025 + .13*y + .047*charred;
      float d = (x - trail)/width;
      float flow = .54 + .34*sin(p+2.3*k) + .12*cos(2.1*p);
      amount += exp(-d*d)*flow;
    }
    float veil = smoothstep(.0,.23,y)*(1.-smoothstep(.32,1.,y));
    vec3 tint = mix(vec3(1.,.98,.82),vec3(.10,.055,.047),charred);
    gl_FragColor = vec4(tint,amount*veil*heat*(.52+.33*charred));
    #include <colorspace_fragment>
  }
`;

export function makeSteam(parent,x,y,z,w,h) {
  const material = new T.ShaderMaterial({
    uniforms:{
      clock:{value:0}, size:{value:new T.Vector2(w,h)},
      heat:{value:0}, charred:{value:0},
    },
    vertexShader,fragmentShader,transparent:true,depthWrite:false,
  });
  const puff = new T.Mesh(strip,material);
  puff.position.set(x,y,z);
  puff.visible=false;
  puff.frustumCulled=false;
  parent.add(puff);
  return puff;
}

export function syncSteam(puff,time,strength,burn=0) {
  puff.visible = strength>.01;
  if (!puff.visible) return;
  const u=puff.material.uniforms;
  u.clock.value=time;
  u.heat.value=strength;
  u.charred.value=burn;
}
