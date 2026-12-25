/**
 * A perspective ocean, rendered independently of the sharp Canvas sprites.
 * The fragment coordinates are normalised to the water rectangle below the horizon.
 * On small GPUs only this pass drops resolution. Steering and collision stay identical.
 */
const quad = `#version 300 es
out vec2 uv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, 1.0-p.y);
  gl_Position = vec4(2.0*p-1.0, 0.0, 1.0);
}`;

const waves = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 deep, reef, glint;
uniform vec2 boat;
uniform float time, aspect, sunX, surge, throttle;

float ridge(float d, float w) { return 1.0-smoothstep(w*.28,w,abs(d)); }
float chop(vec2 p) {
  return sin(p.x+sin(p.y*1.2+time*.9)*1.26)
        +sin(p.y*2.2-time+cos(p.x*1.28-time*.32))
        +cos(dot(p,vec2(-.87,1.5))+time*.46);
}
void main(){
  float depth = max(.03,uv.y);
  float x = (uv.x-.5)*aspect;
  float z = 1.0/(.24+depth);
  // Project onto a scrolling water plane. The two wave fields travel at different angles.
  vec2 p = vec2(x*9.0,6.0)*z + vec2(time*.43, time*3.7);
  float a = chop(p);
  float b = chop(vec2(1.53*p.x,-1.24*p.y)+vec2(time*.22, time*1.36)+a*.24);
  float foam = ridge(a+.55*b,.26)*smoothstep(-.35,1.94,b);
  float glitter = smoothstep(1.0,1.74,a*.32+b*.51);
  vec3 ocean = mix(deep,reef,clamp(.13+depth*.79+.062*a+.036*b,0.,1.));
  ocean += vec3(.10,.23,.19)*(foam*.87+glitter*.8)*smoothstep(.02,.34,depth);
  float dx = (uv.x-sunX)*aspect + a*(.017+.024*depth);
  float path = exp(-abs(dx)/(.082+depth*.18))*(1.-depth*.72);
  float shimmer = .33 + smoothstep(-.35,.66,sin(uv.y*133.0*z+time*2.4+b*.95)+a*.5);
  ocean = mix(ocean,glint,clamp(path*shimmer,0.0,.9));
  ocean = mix(ocean,glint,.37*exp(-depth*14.));
  // Wake follows actual horizontal steering, with split crests behind the hull.
  float tail = uv.y - boat.y;
  float offset = abs((uv.x-boat.x)*aspect);
  float crest = .048+tail*.62 + .013*b;
  float w = smoothstep(-.056,.025,tail);
  float trail = w*(ridge(offset-crest,.041)+.42*ridge(offset-crest*.66,.034));
  ocean = mix(ocean,vec3(.9,1.,.96),clamp(trail*.82,0.,1.));
  // Super surf uses radial current lines and a cyan wake instead of a flat tint.
  float ray = atan(x,uv.y-.01);
  float streak = pow(max(0.,sin(117.*ray+sin(63.*ray))),6.0);
  streak *= smoothstep(.1,.9,sin(32.*z+time*14.+5.*sin(167.*ray)));
  float glow = w*exp(-offset*8.)+streak*depth*.48;
  ocean += vec3(.16,.36,.4)*surge*(glow+depth*.26);
  float edge = pow(abs(uv.x-.5)*2.,3.);
  ocean *= 1.-.09*edge*depth*throttle;
  color = vec4(ocean,1.);
}`;

const rgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255);

function link(gl) {
  const program = gl.createProgram();
  for (const [type,source] of [[gl.VERTEX_SHADER,quad],[gl.FRAGMENT_SHADER,waves]]) {
    const part = gl.createShader(type);
    gl.shaderSource(part,source);
    gl.compileShader(part);
    if (!gl.getShaderParameter(part,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(part));
    gl.attachShader(program,part);
    gl.deleteShader(part);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniforms = {};
  for (const name of ['deep','reef','glint','time','aspect','boat','sunX','surge','throttle']) {
    uniforms[name] = gl.getUniformLocation(program,name);
  }
  return {program,uniforms};
}

export class SeaSurface {
  constructor(canvas) {
    this.canvas = canvas;
    this.high = true;
    this.cap = 920000;
    this.lost = false;
    this.init();
    canvas.addEventListener('webglcontextlost',e => {
      e.preventDefault();
      this.lost = true;
      this.canvas.hidden = true;
    });
    canvas.addEventListener('webglcontextrestored',() => { this.lost = false; this.init(); });
  }

  init() {
    try {
      const gl = this.gl = this.canvas.getContext('webgl2',{
        alpha:false, depth:false, stencil:false, antialias:false, powerPreference:'low-power',
      });
      if (!gl) return;
      const {program,uniforms} = link(gl);
      this.program = program;
      this.u = uniforms;
      this.palette = null;
    } catch (e) {
      this.program = null;
      console.warn('切换到手绘海面',e.message);
    }
  }

  get available() { return !!this.program && !this.lost; }
  get enabled() { return this.high && this.available; }

  draw(c,w,h,top,t,palette,x,y,power) {
    const height = h-top;
    this.canvas.hidden = !this.enabled;
    if (!this.enabled) {
      const gradient = c.createLinearGradient(0,top,0,h);
      gradient.addColorStop(0,palette.deep);
      gradient.addColorStop(1,palette.reef);
      c.fillStyle = gradient;
      c.fillRect(0,top,w,height);
      // Deterministic, inexpensive highlights for devices without WebGL 2.
      for(let i=1;i<160;i++){
        const depth = (i*.067+t*.15)%1, px = (i*.61803)%1;
        const size = (depth*depth+.12)*w*.042;
        c.fillStyle = Math.abs(px-palette.sun)<.09 ? palette.glint+'bb' : '#e4ffff66';
        c.fillRect(px*w,top+height*depth*depth,size,1+depth*2);
      }
      return;
    }
    const {gl,u,canvas} = this;
    const scale = Math.min(1.25,window.devicePixelRatio || 1, Math.sqrt(this.cap/(w*height)));
    const cw = Math.max(2,Math.round(w*scale)), ch = Math.max(2,Math.round(height*scale));
    if (canvas.width!==cw || canvas.height!==ch || this.top!==top) {
      canvas.width=cw;
      canvas.height=ch;
      canvas.style.top=top+'px';
      canvas.style.height=height+'px';
      this.top=top;
    }
    gl.viewport(0,0,cw,ch);
    if (this.palette!==palette) {
      for(const key of ['deep','reef','glint']) gl.uniform3fv(u[key],rgb(palette[key]));
      gl.uniform1f(u.sunX,palette.sun);
      this.palette=palette;
    }
    gl.uniform1f(u.time,t);
    gl.uniform1f(u.aspect,w/height);
    gl.uniform1f(u.throttle,1);
    gl.uniform1f(u.surge,power);
    gl.uniform2f(u.boat,x/w,(y-top)/height);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
}
