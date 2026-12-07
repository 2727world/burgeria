# 着色器说明

这个项目的画面不是「用图拼出来的」，最后那层空气感全部来自 `public/js/gl.js` 里手写的 GLSL —— 五个片元着色器、一个顶点着色器，没有 three.js 的 ShaderMaterial，也没有后处理库。

一句话概括数据流：

```
                     ┌──────────────────────────────┐
  game.render()      │  离屏 Canvas2D 1280×760       │   带透明区域的 2D 画面
  每帧重绘            │  前厅 / 厨房 / HUD / 气泡      │   （3D 模式下先 drawImage 合进来）
                     └──────────────┬───────────────┘
                                    │ canvas → texture（每帧 texImage2D 上传）
                                    ▼
  ┌─────────┐   ┌───────────┐   ┌─────────┐   ┌────────┐   ┌────────────┐
  │ Pass 1  │ → │  Pass 2   │ → │ Pass 3  │ → │ Pass 4 │ → │  Pass 5    │ → 屏幕
  │ BG 氛围 │   │ 场景合成   │   │ BRIGHT  │   │ BLUR   │   │ COMPOSITE  │
  │ fbm 噪声│   │ 热浪/色散  │   │ 阈值提取 │   │ 竖向模糊│   │ Bloom/调色 │
  └─────────┘   └───────────┘   └─────────┘   └────────┘   └────────────┘
   全分辨率        全分辨率        1/4 分辨率    1/4 分辨率      全分辨率
```

为什么要绕这一圈：Canvas2D 画图形快、写业务方便（文字、圆角、图标、HUD 全是现成的），但它做不了逐像素的噪声、模糊、色散。于是让 2D 只负责「画对形状」，WebGL 只负责「把这张图弄脏、弄亮、弄晃」—— 两套东西各干自己擅长的，接口就是一张纹理。

---

## 0. 顶点着色器：不用顶点缓冲的全屏三角形

```glsl
vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
vUv = p;
gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
```

`gl_VertexID` 取 0/1/2 时，`p` 依次是 `(0,0) (2,0) (0,2)`，投到裁剪空间变成 `(-1,-1) (3,-1) (-1,3)` —— 一个盖住整个屏幕的大三角形（比两个三角形的四边形少一条对角线接缝，也少一次 `drawElements` 的索引开销）。`vUv = p` 插值后在视口内正好是 0…1，所以五个 pass 共用同一个顶点着色器，`drawArrays(TRIANGLES, 0, 3)` 就画完了，连 VAO 里都没有属性。

---

## 1. Pass 1 · BG：厨房的空气

输出到全分辨率的 `scene` FBO，之后每帧作为「底」被场景叠加。

**噪声函数族**（整个文件里唯一的随机源）：

| 函数 | 做法 |
| --- | --- |
| `hash21(p)` | `fract(p*vec2(123.34,456.21))` → `p += dot(p,p+45.32)` → 再 `fract(p.x*p.y)`。两个常数一乘一加，输出看起来无规律但完全确定 |
| `noise(p)` | 四角 `hash21` 做双线性插值，缓动 `f*f*(3-2f)` 让格子边界不显 |
| `fbm(p)` | 5 个八度：`v += a*noise(p); p *= 2.03; a *= 0.5`。乘 2.03 而不是 2.0，是为了让每层的格子错开，避免叠出规整的方格 |

**五层光，从远到近：**

1. **底色**：竖向渐变，`vec3(0.045,0.028,0.032)` → `vec3(0.10,0.055,0.045)`，深咖，一眼是厨房而不是黑屏。
2. **暖光云团**：`f1 = fbm(p*2.2 + t)` 缓慢平移（`t = uTime*0.05`，约 20 秒走一个周期），第二个 `f2` 用 `f1*0.6` 偏移后再采样，形成「云推着云」的层次。`col += warm * pow(f1, 2.2) * (0.52 + 0.32*uMood)` —— 指数 2.2 把低亮度压掉，只留云心；`uMood` 跟声望走（0…1），口碑越好背景越暖亮，这是玩家能「感觉到」但说不出来的正反馈。
3. **吊灯锥光**：`smoothstep(0.95, 0, length((uv - vec2(0.5,1.05)) * vec2(1.5,2.4)))` —— 圆心放在屏幕上边界之外，`y` 方向拉伸 2.4 倍，得到一个从顶部照下来的锥形，`*0.22` 只作氛围不抢戏。
4. **炉底余烬**：贴着画面底部 `smoothstep(0.35,0,uv.y)`，亮度 `0.55 + 0.45*sin(uTime*2.1)` 呼吸，再叠加一层 12×6 的高频 `fbm` 当火苗抖动，整体乘 `(0.5 + uHeat)` —— 烤盘越忙，炉子越旺。
5. **上升火星**：把屏幕切成 30×17 的格子，每格用 `hash21` 决定「有没有火星」（`step(0.84, rnd)`，约 16% 的格子）和「火星在格内的位置」，再 `smoothstep(0.075,0,length(...))` 得到一个小亮点，`gc.y -= uTime*1.4` 让整张网格往上滚 —— 火星就升起来了，而且每颗的闪烁相位 `sin(uTime*3 + rnd*21)` 各不相同。

**两层收尾：**

- **瓷砖网格**：`fract(uv * vec2(26,14))` 取到 0.94 以上才亮，`*0.012` 极淡 —— 只是让平整的背景有一点「墙」的暗示，不仔细看会以为是噪点。
- **抖动**：`col += (hash21(uv*uRes + uTime) - 0.5) / 255.0`。深色渐变在 8bit 输出上会出现一圈圈的色带（banding），加 ±0.5/255 的逐像素随机能把它打散，这是最便宜也最有效的一招。

---

## 2. Pass 2 · SCENE：把 2D 画面按进这口气里

这一步开了混合：

```js
gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // 预乘 alpha
```

离屏画布是透明底（只有画到的图形才有像素），上传时 `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false`、`UNPACK_FLIP_Y_WEBGL = true`（Canvas 的 y 轴朝下，纹理朝上）。片元输出 `vec4(c.rgb * c.a, c.a)` 手动预乘，于是：**场景半透明的地方会透出 Pass 1 的背景**，背景不是贴在后头的一张图，而是从画面缝隙里透出来的。

三件事同时发生：

**① 烤盘局部热浪**

`uHeatRect` 是烤盘在 uv 空间里的矩形（`main.js` 每帧从逻辑坐标换算，含 y 翻转）：

```js
heatRect: [pl.x / 1280, 1 - (pl.y + pl.h) / 760, pl.w / 1280, pl.h / 760]
```

片元把它归一化成 `local`（矩形内 0…1），再用两对反向的 `smoothstep` 做**羽化权重**：

```glsl
float insideX = smoothstep(-0.15, 0.22, local.x) * smoothstep(1.15, 0.78, local.x);
float insideY = smoothstep(-0.35, 0.20, local.y) * smoothstep(1.35, 0.80, local.y);
float inside  = insideX * insideY;
```

`smoothstep(1.15, 0.78, x)` 的边界是反的（edge0 > edge1），所以它在矩形内侧为 1、越界外越接近 0 —— 得到一个矩形内实、边缘羽化的遮罩。**不能让热浪糊到整屏**：HUD、小票、文字都必须保持锐利，只有烤盘上方的空气是歪的。

扰动是两条不同频率的正弦叠加，避免看出周期性：

```glsl
float wave = sin(uv.y * 140.0 + uTime * 7.0) * 0.0011
           + sin(uv.y * 61.0  - uTime * 4.7) * 0.0008;
uv.x += wave * uHeat * (0.4 + inside * 3.0);
uv.y += sin(uv.x * 95.0 + uTime * 3.3) * 0.0009 * uHeat * inside;
```

矩形内振幅是矩形外的 8.5 倍（`0.4 + 3.0` vs `0.4`）；`uHeat` 由烤盘占用率驱动（0.25 → 1.4），最热时约 0.7% 屏宽的横向偏移，看上去是空气在抖而不是画面在晃。

**② RGB 色散**

```glsl
float ca = uChroma * (0.0007 + inside * 0.0014);
c.r = texture(uScene, uv + vec2(ca, 0.0)).r;
c.b = texture(uScene, uv - vec2(ca, 0.0)).b;
```

红右蓝左各偏一点，中间通道不动。`uChroma` 平时 0.45、按键堆积时 0.6、失误时随 `uShake` 冲到 2.8 —— 和抖动共用一条「紧张度」，不是两个互不相干的特效。色散同样在烤盘区域更强（热空气的折射），所以它跟热浪是一个物理直觉。

**③ 屏幕抖动**

```glsl
uv += vec2(sin(uTime * 43.0), cos(uTime * 51.0)) * uShake * 0.0022;
```

43 与 51 rad/s（约 6.8 / 8.1 Hz）不整除，两个轴相位差 90°，画出来是一条利萨如轨迹而不是来回直晃。`uShake` 在 0.9（叠错料）时约 2.5 像素，够「疼」但不至于看不见内容。

最后 `c.rgb *= 1.0 - edge * 0.10` 再压一道很轻的边缘，让视线收在画面中间。

---

## 3. Pass 3 / 4 · Bloom：只让真正亮的东西发光

**BRIGHT（1/4 分辨率，横向）**

```glsl
const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
```

这是标准差 ≈ 1.4 像素的高斯核取 5 个采样点（权重和为 1），采样间隔 `i * uTexel.x`。一维采完先不急着竖向，因为**可分离高斯**：一个 N×N 的二维模糊 = 横向 N 次 + 竖向 N 次，25 次采样降到 10 次。

阈值不是硬切，而是软过渡：

```glsl
float lum = dot(sum, vec3(0.2126, 0.7152, 0.0722));        // Rec.709 亮度
fragColor = vec4(sum * smoothstep(uThreshold, uThreshold + 0.35, lum), 1.0);
```

亮度 0.58 以下完全不出，0.93 以上全量参与 —— 硬切的阈值会让「刚好过线」的像素突然整块亮起来，边界一眼可见；软过渡则是渐入。

**BLUR（1/4 分辨率，竖向）** 同一个核，`uTexel.y` 方向。

为什么是 1/4 分辨率：Bloom 本来就要糊，降采样几乎看不出差别，却把这两 pass 的像素量降到 1/16；纹理 `LINEAR` 过滤顺带再糊一层。

---

## 4. Pass 5 · COMPOSITE：调色、暗角、颗粒

```glsl
vec3 col = texture(uScene, uv).rgb;
vec3 bloom = texture(uBloom, uv).rgb;
col += bloom * uBloomStrength;   // 线性叠加，0.9
col += bloom * bloom * 0.35;     // 平方项，给最亮的地方再加一层「溢出」
```

平方项只对亮部有贡献（暗部平方趋近 0），效果是灯和火焰中心有一圈更浓的光晕，而不是整体发灰。

**暖色调色**：

```glsl
col = pow(max(col, 0.0), vec3(0.97, 1.0, 1.05));  // R 提亮、B 压暗，暗部偏暖
col *= vec3(1.04, 1.0, 0.96);
```

指数小于 1 会**提亮**该通道（gamma < 1），大于 1 压暗。R 提、B 压 = 加温，且因为作用在幂函数上，暗部被拉得比亮部多，阴影里会有一点红棕，正好接住 Pass 1 的厨房底色。

**暗角**：`smoothstep(0.32, 0.95, length(q*vec2(1.02,1.18)))`，椭圆而非圆形（横向略压），强度 `uVignette`（0.5）。它和 Pass 1 里那道 0.55 的暗角叠在一起，所以边缘是「本来暗 → 再暗一道」，中心才留得住注意力。

**闪光**：`col += uFlashColor * uFlash`，加法混合，`uFlash` 由游戏事件给一个峰值再线性衰减（`-dt*2.4`，约 0.4 秒）。成功是暖金 `[1,0.85,0.4]`，失败是 `[1,0.25,0.2]` 的红 —— 玩家不看文字也知道刚才那一下是好是坏。

**胶片颗粒**：

```glsl
col += (hash21(uv * uRes + fract(uTime) * 100.0) - 0.5) * uGrain;  // 0.02
```

注意是 `uv * uRes` —— 噪声按**物理像素**铺，不随分辨率缩放，所以 2x DPR 屏上颗粒更细而不是更大。`fract(uTime)*100` 让噪声每帧换一次相位，静止画面也不会「冻住」一层噪点。

---

## 5. uniform 全表

| 名称 | 类型 | Pass | 写入方 | 运行时取值 | 作用 |
| --- | --- | --- | --- | --- | --- |
| `uRes` | vec2 | BG / SCENE / COMPOSITE | `stage.resize()` | 画布物理像素 | 宽高比校正、颗粒密度 |
| `uTime` | float | BG / SCENE / COMPOSITE | `game.time` | 秒，累加 | 所有动画的相位 |
| `uMouse` | vec2 | BG | `pointermove` 换算 uv | 0…1 | 鼠标柔光 |
| `uHeat` | float | BG / SCENE | 烤盘占用率 | 0.25 … 1.4 | 热浪强度、余烬亮度 |
| `uHeatRect` | vec4 | SCENE | 烤盘逻辑坐标 | 0…1 | 热浪的作用范围与羽化 |
| `uChroma` | float | SCENE | `0.45 + uShake*2.6` | 0.45 … 2.8 | RGB 分离量 |
| `uShake` | float | SCENE | 失误 / 叠错料 | 0 … 0.9 | 屏幕抖动 |
| `uThreshold` | float | BRIGHT | 常量 | 0.58 | Bloom 亮度门槛 |
| `uScene` / `uSrc` / `uBloom` | sampler2D | — | 各目标纹理 | — | 纹理输入 |
| `uBloomStrength` | float | COMPOSITE | `main.js` | 0.9（低画质 0） | Bloom 叠加强度 |
| `uGrain` | float | COMPOSITE | `main.js` | 0.02 | 颗粒幅度 |
| `uVignette` | float | COMPOSITE | `main.js` | 0.5 | 暗角强度 |
| `uFlash` | float | COMPOSITE | 成功/失败事件 | 0 … 0.6 | 闪光，每帧 −dt·2.4 |
| `uFlashColor` | vec3 | COMPOSITE | 同上 | 暖金 / 红 | 闪光颜色 |
| `uMood` | float | BG | `game.rep / 100` | 0 … 1 | 口碑越好，背景暖光越亮 |

---

## 6. 游戏事件 → 参数

| 事件 | 参数变化 | 玩家看到什么 |
| --- | --- | --- |
| 烤盘上放饼 | `uHeat` ↑（`lerp`，dt·2） | 烤盘上方空气开始抖，炉底更旺 |
| 按键 / 拿料 | `uChroma` = 0.6 | 画面轻微「咔」一下 |
| 叠错料、客人离店 | `uShake` 0.25–0.4，`uFlash` 红光 | 画面抖 + 红闪 |
| 出餐完美（≥85 分） | `uFlash` 0.5 暖金，`uShake` 0.5 | 金色光晕扫过 |
| 出餐失败 | `uShake` 0.9，红闪 | 明显的「错」 |
| 声望上升 | `uMood` ↑ | 背景暖光云团变亮（说不清但感觉得到） |
| 一整天结束 | `uHeat` 回到 0.25 | 画面重新安静下来 |

`uShake` / `uFlash` 在 `Game.update()` 里统一按 `-dt*3.2` / `-dt*2.4` 衰减，所以特效是「给一个峰值，自己落回去」，调用点只写一行 `Math.max()`，不会互相覆盖。

---

## 7. 想改效果，改哪里

| 想要 | 改这里 |
| --- | --- |
| 更亮 / 更闷 | `main.js` 的 `bloom`、`vignette`；或 `FRAG_COMPOSITE` 里的 `uBloomStrength` 系数 |
| 更暖 / 更冷 | `pow(col, vec3(0.97,1.0,1.05))` 与 `vec3(1.04,1.0,0.96)` 两个 vec3 |
| 热浪更明显 | `FRAG_SCENE` 的两个 `0.0011` / `0.0008`（= 振幅），或 `game.js` 的 `targetHeat` |
| 热浪范围不对 | 不是改着色器，改 `main.js` 里 `heatRect` 的那个 `pl` 常量（必须和烤盘布局一致） |
| 颗粒更粗 | `uGrain`（幅度）与 `uv * uRes` 的乘数（密度） |
| 背景更花 | `fbm` 的循环次数（5 → 7 更细但更贵）、`pow(f1, 2.2)` 的指数（越小云越散） |
| Bloom 只给灯 | `BRIGHT` 的 `uThreshold` 提高（0.58 → 0.7） |

---

## 8. 性能与降级

- **全屏三角形 + 无属性 VAO**：五个 pass 都只有一次 `drawArrays`，没有顶点数据上传。
- **Bloom 在 1/4 分辨率**：两个模糊 pass 的实际像素量是全屏的 1/16。
- **低画质（`game.quality = 0.5`）**：直接跳过 BRIGHT/BLUR 两个 pass，`uBloomStrength` 传 0 —— 不是模糊降级，是整段不跑。
- **没有 WebGL2**：`new ShaderStage()` 抛异常，`boot()` 捕获后加 `no-gl` 类，着色器阶段整个跳过，Canvas2D 画面照常显示、玩法不变（见 README「降级」一节）。
- **3D 掉帧**：连续 EMA 低于 20 FPS 自动切回 2D 并提示一次，`?gpu=1` 可强制保留。
- **FBO 跟着画布重建**：`resize()` 里先删旧的纹理/帧缓冲再建新的，DPR 变化不会泄漏显存。

---

## 9. 3D 模式里的另一套「着色器」

`scene3d.js` 用的是 three.js 的 **PBR 材质**（`MeshStandardMaterial`），GLSL 由 three 生成，这里只喂参数：`map` 是程序生成的 Canvas 纹理（木纹、格纹桌布、夜色窗外），`roughness` 0.34–0.95、`metalness` 0–0.6、`envMapIntensity` 控制环境反射占比，加上 `FogExp2` 和 `toneMappingExposure`。它不是手写 GLSL，但和 2D 那条管线的关系是明确的：**three 把场景画到自己的画布 → `drawImage` 合进离屏 2D 画布 → 交给上面这五个 pass**。所以 3D 模式同样吃热浪、Bloom、抖动和颗粒，后处理一行都不用改。

---

## 10. 已知取舍

- Pass 1 每帧在全分辨率上跑 5 阶 fbm（约 100 万像素），是整条管线里最贵的一段；它换来的是「背景会呼吸」，在 1080p 上尚可，4K 屏建议直接降 `uGrain` 或按分辨率减一个八度。
- 暗角做了两道（Pass 1 的 0.55 + Pass 5 的 0.5），这是刻意的叠加，但调参时要一起看，单独调一道容易过头。
- 色散与抖动共用 `uShake` 这条「紧张度」，好处是观感统一，代价是不能单独要「晃但不色散」。
- 热浪矩形是硬编码常量（`pl`），改烤盘布局时两处都要动 —— 这是当前唯一的坐标耦合点。
