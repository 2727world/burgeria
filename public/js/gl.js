/**
 * WebGL2 着色器管线（全部手写 GLSL，无第三方库）
 *
 *  1. SCENE    烤台热浪、色散及震动。画布已完全不透明，可跳过背景绘制。
 *  2. BRIGHT   亮度提取及横向高斯模糊（高清模式）。
 *  3. BLUR     纵向高斯模糊（高清模式）。
 *  4. COMPOSITE 合成辉光、暗角、颗粒与反馈闪光。
 */

const VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG_SCENE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform float uTime;
uniform float uHeat;
uniform float uChroma;
uniform float uShake;
uniform vec4  uHeatRect;   // xy = 左下角(uv), zw = 尺寸(uv)

void main() {
  vec2 uv = vUv;

  // 烤盘区域的热浪：局部坐标 + 双向正弦扰动
  vec2 local = (uv - uHeatRect.xy) / max(uHeatRect.zw, vec2(1e-4));
  float insideX = smoothstep(0.0, 0.12, local.x) * (1.0 - smoothstep(0.88, 1.0, local.x));
  float insideY = smoothstep(0.0, 0.2, local.y) * (1.0 - smoothstep(0.82, 1.0, local.y));
  float inside = insideX * insideY;

  float wave = sin(uv.y * 140.0 + uTime * 7.0) * 0.0011
             + sin(uv.y * 61.0 - uTime * 4.7) * 0.0008;
  uv.x += wave * uHeat * inside * 1.4;
  uv.y += sin(uv.x * 95.0 + uTime * 3.3) * 0.0009 * uHeat * inside;

  // 受击 / 失误抖动
  uv += vec2(sin(uTime * 43.0), cos(uTime * 51.0)) * uShake * 0.0022;

  float ca = uChroma * (0.0007 + inside * 0.0014);
  vec4 c = texture(uScene, uv);
  c.r = texture(uScene, uv + vec2(ca, 0.0)).r;
  c.b = texture(uScene, uv - vec2(ca, 0.0)).b;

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
  vec3 sum = texture(uSrc, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    float o = float(i) * uTexel.x;
    vec3 a = texture(uSrc, vUv + vec2(o, 0.0)).rgb;
    vec3 b = texture(uSrc, vUv - vec2(o, 0.0)).rgb;
    sum += (a + b) * w[i];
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
  vec3 sum = texture(uSrc, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    float o = float(i) * uTexel.y;
    vec3 a = texture(uSrc, vUv + vec2(0.0, o)).rgb;
    vec3 b = texture(uSrc, vUv - vec2(0.0, o)).rgb;
    sum += (a + b) * w[i];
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
uniform float uFever;
uniform vec3  uFlashColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;
  vec3 col = texture(uScene, uv).rgb;
  if (uBloomStrength > 0.0) {
    vec3 bloom = texture(uBloom, uv).rgb;
    col += bloom * uBloomStrength;
    col += bloom * bloom * uBloomStrength * 0.28;
  }

  // 暖色调色
  col = pow(max(col, 0.0), vec3(0.97, 1.0, 1.05));
  col *= vec3(1.04, 1.0, 0.96);

  // 暗角
  vec2 q = uv - 0.5;
  col *= 1.0 - uVignette * smoothstep(0.32, 0.95, length(q * vec2(1.02, 1.18)));

  // The hot streak travels along the rim, leaving recipes and gauges legible.
  if (uFever > 0.0) {
    vec2 d = min(uv,1.0-uv);
    float mask = 1.0-smoothstep(.0,.05,min(d.x,d.y));
    float wave = .54+.33*sin(uv.x*45.0+uv.y*17.0+uTime*6.0);
    float sparks = pow(.5+.5*cos((uv.x-uv.y)*88.0-uTime*5.0),9.0);
    col = mix(col,vec3(1.0,.22,.025), uFever*mask*(.48+.28*wave));
    col += vec3(1.,.81,.18)*uFever*mask*(.24*wave+.44*sparks);
  }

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
   * @param source 2D canvas（已绘制好的不透明场景）
   * @param u { time, heat, heatRect:[x,y,w,h](uv), chroma, shake, flash, flashColor:[r,g,b], bloom, grain }
   */
  render(source, u) {
    const gl = this.gl;
    const { scene, bright, blur } = this.targets;
    const T = this.progs;

    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // The tile surround covers all pixels, even at maximum camera shake.
    this._bindTarget(scene);
    gl.useProgram(T.scene.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(T.scene.uniforms.uScene, 0);
    gl.uniform1f(T.scene.uniforms.uTime, u.time);
    gl.uniform1f(T.scene.uniforms.uHeat, u.heat ?? 0.5);
    gl.uniform1f(T.scene.uniforms.uChroma, u.chroma ?? 0.0);
    gl.uniform1f(T.scene.uniforms.uShake, u.shake ?? 0.0);
    const r = u.heatRect || [0.3, 0.05, 0.4, 0.3];
    gl.uniform4f(T.scene.uniforms.uHeatRect, r[0], r[1], r[2], r[3]);
    this._draw();

    // ---- Bloom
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

    // ---- 最终合成（高清第 4 步，流畅第 2 步）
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
    gl.uniform1f(T.composite.uniforms.uFever, u.fever ?? 0);
    gl.uniform1f(T.composite.uniforms.uFlash, u.flash ?? 0.0);
    const fc = u.flashColor || [1, 0.8, 0.5];
    gl.uniform3f(T.composite.uniforms.uFlashColor, fc[0], fc[1], fc[2]);
    this._draw();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
