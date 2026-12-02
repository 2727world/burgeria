/**
 * WebGL2 着色器管线（全部手写 GLSL，无第三方库）
 *
 *  Pass 1  BG      : fbm 噪声 + 流光 + 炉火余晖，生成厨房氛围背景
 *  Pass 2  SCENE   : 把 2D 场景画布当纹理采样，做热浪扰动 / 色散 / 抖动
 *  Pass 3  BRIGHT  : 亮度阈值提取 + 水平高斯模糊（1/4 分辨率）
 *  Pass 4  BLUR    : 垂直高斯模糊
 *  Pass 5  COMPOSITE: 合成 + Bloom 叠加 + 暗角 + 胶片颗粒 + 闪光
 */

const VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG_BG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2  uRes;
uniform vec2  uMouse;
uniform float uTime;
uniform float uHeat;
uniform float uMood;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);

  // 底：深咖色厨房
  vec3 col = mix(vec3(0.045, 0.028, 0.032), vec3(0.10, 0.055, 0.045), smoothstep(0.0, 1.0, uv.y));

  // 缓慢流动的暖光云团
  float t = uTime * 0.05;
  float f1 = fbm(p * 2.2 + vec2(t, -t * 0.55));
  float f2 = fbm(p * 4.6 - vec2(t * 1.3, t * 0.8) + f1 * 0.6);
  vec3 warm = vec3(1.0, 0.40, 0.12);
  vec3 pink = vec3(0.95, 0.18, 0.32);
  col += warm * pow(f1, 2.2) * (0.52 + 0.32 * uMood);
  col += pink * pow(f2, 3.0) * 0.20;

  // 上方吊灯锥形光
  float lamp = smoothstep(0.95, 0.0, length((uv - vec2(0.5, 1.05)) * vec2(1.5, 2.4)));
  col += vec3(1.0, 0.72, 0.42) * lamp * 0.22;

  // 底部烤炉余烬（随 uHeat 呼吸）
  float ember = smoothstep(0.35, 0.0, uv.y) * (0.55 + 0.45 * sin(uTime * 2.1));
  float flick = fbm(vec2(uv.x * 12.0, uv.y * 6.0 - uTime * 1.7));
  col += vec3(1.0, 0.35, 0.08) * ember * (0.10 + 0.28 * flick) * (0.5 + uHeat);

  // 上升的火星
  vec2 gc = uv * vec2(30.0, 17.0);
  gc.y -= uTime * 1.4;
  vec2 gi = floor(gc);
  vec2 gf = fract(gc);
  float rnd = hash21(gi);
  float spark = smoothstep(0.075, 0.0, length(gf - vec2(fract(rnd * 7.3), fract(rnd * 3.1))));
  spark *= step(0.84, rnd) * (0.55 + 0.45 * sin(uTime * 3.0 + rnd * 21.0));
  col += vec3(1.0, 0.62, 0.24) * spark * 1.1;

  // 鼠标光晕（让着色器可交互）
  vec2 mp = (uMouse - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col += vec3(1.0, 0.62, 0.30) * smoothstep(0.40, 0.0, length(p - mp)) * 0.12;

  // 网格瓷砖暗示（很淡）
  vec2 tiles = fract(uv * vec2(26.0, 14.0));
  float grid = smoothstep(0.94, 1.0, tiles.x) + smoothstep(0.94, 1.0, tiles.y);
  col += vec3(0.9, 0.75, 0.6) * grid * 0.012;

  // 暗角
  col *= 1.0 - 0.55 * smoothstep(0.35, 1.05, length(p * 1.15));

  // 抖动，消除色带
  col += (hash21(uv * uRes + uTime) - 0.5) / 255.0;
  fragColor = vec4(col, 1.0);
}`;

const FRAG_SCENE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform vec2  uRes;
uniform float uTime;
uniform float uHeat;
uniform float uChroma;
uniform float uShake;
uniform vec4  uHeatRect;   // xy = 左下角(uv), zw = 尺寸(uv)

void main() {
  vec2 uv = vUv;

  // 烤盘区域的热浪：局部坐标 + 双向正弦扰动
  vec2 local = (uv - uHeatRect.xy) / max(uHeatRect.zw, vec2(1e-4));
  float insideX = smoothstep(-0.15, 0.22, local.x) * smoothstep(1.15, 0.78, local.x);
  float insideY = smoothstep(-0.35, 0.2, local.y) * smoothstep(1.35, 0.8, local.y);
  float inside = insideX * insideY;

  float wave = sin(uv.y * 140.0 + uTime * 7.0) * 0.0011
             + sin(uv.y * 61.0 - uTime * 4.7) * 0.0008;
  uv.x += wave * uHeat * (0.4 + inside * 3.0);
  uv.y += sin(uv.x * 95.0 + uTime * 3.3) * 0.0009 * uHeat * inside;

  // 受击 / 失误抖动
  uv += vec2(sin(uTime * 43.0), cos(uTime * 51.0)) * uShake * 0.0022;

  float ca = uChroma * (0.0007 + inside * 0.0014);
  vec4 c;
  c.r = texture(uScene, uv + vec2(ca, 0.0)).r;
  c.g = texture(uScene, uv).g;
  c.b = texture(uScene, uv - vec2(ca, 0.0)).b;
  c.a = texture(uScene, uv).a;

  // 边缘轻微暗化，让画面更聚焦
  vec2 q = vUv - 0.5;
  float edge = smoothstep(0.35, 0.78, length(q * vec2(1.05, 1.15)));
  c.rgb *= 1.0 - edge * 0.10;

  fragColor = vec4(c.rgb * c.a, c.a); // 预乘 alpha
}`;

const FRAG_BRIGHT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;

void main() {
  const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float o = float(i) * uTexel.x;
    vec3 a = texture(uSrc, vUv + vec2(o, 0.0)).rgb;
    vec3 b = texture(uSrc, vUv - vec2(o, 0.0)).rgb;
    vec3 c = i == 0 ? a : (a + b);
    sum += c * w[i];
  }
  float lum = dot(sum, vec3(0.2126, 0.7152, 0.0722));
  fragColor = vec4(sum * smoothstep(uThreshold, uThreshold + 0.35, lum), 1.0);
}`;

const FRAG_BLUR = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;

void main() {
  const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float o = float(i) * uTexel.y;
    vec3 a = texture(uSrc, vUv + vec2(0.0, o)).rgb;
    vec3 b = texture(uSrc, vUv - vec2(0.0, o)).rgb;
    sum += (i == 0 ? a : (a + b)) * w[i];
  }
  fragColor = vec4(sum, 1.0);
}`;

const FRAG_COMPOSITE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2  uRes;
uniform float uTime;
uniform float uBloomStrength;
uniform float uGrain;
uniform float uVignette;
uniform float uFlash;
uniform vec3  uFlashColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;
  vec3 col = texture(uScene, uv).rgb;
  vec3 bloom = texture(uBloom, uv).rgb;
  col += bloom * uBloomStrength;
  col += bloom * bloom * 0.35;

  // 暖色调色
  col = pow(max(col, 0.0), vec3(0.97, 1.0, 1.05));
  col *= vec3(1.04, 1.0, 0.96);

  // 暗角
  vec2 q = uv - 0.5;
  col *= 1.0 - uVignette * smoothstep(0.32, 0.95, length(q * vec2(1.02, 1.18)));

  // 闪光（成功/失败反馈）
  col += uFlashColor * uFlash;

  // 胶片颗粒
  col += (hash21(uv * uRes + fract(uTime) * 100.0) - 0.5) * uGrain;

  fragColor = vec4(col, 1.0);
}`;

function compile(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    console.error(`[shader:${label}]`, log);
    throw new Error(`shader ${label} compile failed: ${log}`);
  }
  return sh;
}

function program(gl, vsSrc, fsSrc, label) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc, `${label}.vs`));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc, `${label}.fs`));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`program ${label} link failed: ${gl.getProgramInfoLog(p)}`);
  }
  const uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i += 1) {
    const info = gl.getActiveUniform(p, i);
    uniforms[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { program: p, uniforms };
}

function makeTarget(gl, w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h };
}

export class ShaderStage {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('当前环境不支持 WebGL2');
    this.gl = gl;
    this.canvas = canvas;
    this.progs = {
      bg: program(gl, VERT, FRAG_BG, 'bg'),
      scene: program(gl, VERT, FRAG_SCENE, 'scene'),
      bright: program(gl, VERT, FRAG_BRIGHT, 'bright'),
      blur: program(gl, VERT, FRAG_BLUR, 'blur'),
      composite: program(gl, VERT, FRAG_COMPOSITE, 'composite'),
    };

    this.sceneTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    this.vao = gl.createVertexArray();
    this.targets = null;
    this.quality = 1;
    this.w = 0;
    this.h = 0;
  }

  resize(w, h) {
    const width = Math.max(2, Math.round(w));
    const height = Math.max(2, Math.round(h));
    if (this.w === width && this.h === height && this.targets) return;
    const gl = this.gl;
    this.w = width;
    this.h = height;
    this.canvas.width = width;
    this.canvas.height = height;

    if (this.targets) {
      for (const t of Object.values(this.targets)) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
    }
    const hw = Math.max(2, Math.round(width / 4));
    const hh = Math.max(2, Math.round(height / 4));
    this.targets = {
      scene: makeTarget(gl, width, height),
      bright: makeTarget(gl, hw, hh),
      blur: makeTarget(gl, hw, hh),
    };
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  _bindTarget(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.w, target ? target.h : this.h);
  }

  _draw() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * @param source 2D canvas（已绘制好的场景，带透明区域）
   * @param u { time, heat, heatRect:[x,y,w,h](uv), chroma, shake, flash, flashColor:[r,g,b], bloom, grain, mood }
   */
  render(source, u) {
    const gl = this.gl;
    const { scene, bright, blur } = this.targets;
    const T = this.progs;

    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // ---- Pass 1: 背景
    this._bindTarget(scene);
    gl.useProgram(T.bg.program);
    gl.uniform2f(T.bg.uniforms.uRes, this.w, this.h);
    const mouse = u.mouse || [0.5, 0.5];
    gl.uniform2f(T.bg.uniforms.uMouse, mouse[0], mouse[1]);
    gl.uniform1f(T.bg.uniforms.uTime, u.time);
    gl.uniform1f(T.bg.uniforms.uHeat, u.heat ?? 0.5);
    gl.uniform1f(T.bg.uniforms.uMood, u.mood ?? 0.5);
    this._draw();

    // ---- Pass 2: 场景（热浪/色散/抖动）
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(T.scene.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(T.scene.uniforms.uScene, 0);
    gl.uniform2f(T.scene.uniforms.uRes, this.w, this.h);
    gl.uniform1f(T.scene.uniforms.uTime, u.time);
    gl.uniform1f(T.scene.uniforms.uHeat, u.heat ?? 0.5);
    gl.uniform1f(T.scene.uniforms.uChroma, u.chroma ?? 0.0);
    gl.uniform1f(T.scene.uniforms.uShake, u.shake ?? 0.0);
    const r = u.heatRect || [0.3, 0.05, 0.4, 0.3];
    gl.uniform4f(T.scene.uniforms.uHeatRect, r[0], r[1], r[2], r[3]);
    this._draw();

    // ---- Pass 3/4: Bloom
    gl.disable(gl.BLEND);
    if (this.quality > 0.5) {
      this._bindTarget(bright);
      gl.useProgram(T.bright.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scene.tex);
      gl.uniform1i(T.bright.uniforms.uSrc, 0);
      gl.uniform2f(T.bright.uniforms.uTexel, 1 / bright.w, 1 / bright.h);
      gl.uniform1f(T.bright.uniforms.uThreshold, 0.58);
      this._draw();

      this._bindTarget(blur);
      gl.useProgram(T.blur.program);
      gl.bindTexture(gl.TEXTURE_2D, bright.tex);
      gl.uniform1i(T.blur.uniforms.uSrc, 0);
      gl.uniform2f(T.blur.uniforms.uTexel, 1 / blur.w, 1 / blur.h);
      this._draw();
    }

    // ---- Pass 5: 合成
    this._bindTarget(null);
    gl.useProgram(T.composite.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(T.composite.uniforms.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (this.quality > 0.5 ? blur : bright).tex);
    gl.uniform1i(T.composite.uniforms.uBloom, 1);
    gl.uniform2f(T.composite.uniforms.uRes, this.w, this.h);
    gl.uniform1f(T.composite.uniforms.uTime, u.time);
    gl.uniform1f(T.composite.uniforms.uBloomStrength, this.quality > 0.5 ? (u.bloom ?? 0.85) : 0.0);
    gl.uniform1f(T.composite.uniforms.uGrain, u.grain ?? 0.022);
    gl.uniform1f(T.composite.uniforms.uVignette, u.vignette ?? 0.55);
    gl.uniform1f(T.composite.uniforms.uFlash, u.flash ?? 0.0);
    const fc = u.flashColor || [1, 0.8, 0.5];
    gl.uniform3f(T.composite.uniforms.uFlashColor, fc[0], fc[1], fc[2]);
    this._draw();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
