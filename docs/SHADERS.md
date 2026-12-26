# 汉堡工坊的 WebGL 2 着色器

## 三维营业中的三个着色器

在横屏「开始营业」点右上角 3D。先转动前厅，再接一单压煎。桌面版使用同一套 three.js 相机投影和自定义 GLSL 材质，主菜单保持手绘。

| 可观察的变化 | 程序位置 | 驱动方式 |
| --- | --- | --- |
| 铁板与新鲜汉堡升起热汽，过火后变成浓烟 | [steam.js](../public/js/studio/steam.js) | 顶点阶段将物体锚点变换到观察空间，在相机平面展开四边形。片元阶段叠加三缕不同相位的正弦轨迹与高斯截面。透明度受熟度、压煎和剩余热度控制 |
| 米酥、餐桌和食物的边沿有暖色反光 | [kit.js](../public/js/studio/kit.js) | 在 Lambert 材质的光照计算后，通过观察空间法向量的 Z 分量形成边缘权重，再用方向点积限制受光面 |
| 前厅从午后转为傍晚，海面出现细碎反光 | [room.js](../public/js/studio/room.js) | 窗景材质使用 `uServiceTime` 驱动水波，`uDusk` 控制日落色调。主光方向和颜色随当日已处理订单数同步变化 |

![热汽、火候和预留夹层](screenshots/grill3d.jpg)

在 [Scene3d](../public/js/scene3d.js) 中，前厅与厨房共用一个绘图缓冲区和正交相机。先在三维场景中处理遮挡与阴影，再将画面与二维票据、计时条合成，最后经过 [gl.js](../public/js/gl.js) 的后处理。流畅档降低分辨率、关闭实时阴影与辉光。持续低帧率时可自动减轻三维负担，必要时回到手绘。

可运行 `npm run test:3d` 检查真实着色器编译、蒸汽状态、转动期间交付热区、切换画质以及两个 WebGL 上下文的错误标志。运行 `node scripts/perf.mjs` 可以查看本机显卡、每秒帧数、第 95 百分位帧耗时和绘制调用数量。

## 海湾快送的实时水面

打开「海湾快送」，选择椰风码头并开船。按方向键换道时，两条白色浪脊会跟着船尾移动。充满能量按空格，海面出现青色放射线。单人模式暂停后，点「海水效果」可在同一帧切换 WebGL 2 和手绘，便于观察光路、纹理和尾流变化。

![快艇在水面冲浪](screenshots/voyage.jpg)

[SeaSurface](../public/js/sea.js) 只在地平线以下绘制一个全屏三角形，顶点着色器用 `gl_VertexID` 建立从左上开始的 UV。片元着色器用屏幕纵坐标近似水面深度。横坐标乘以宽高比，避免竖屏把波纹拉长。

```glsl
float depth = max(.03,uv.y);
float x = (uv.x-.5)*aspect;
float z = 1.0/(.24+depth);
vec2 p = vec2(x*9.0,6.0)*z + vec2(time*.43, time*3.7);
float a = chop(p);
float b = chop(vec2(1.53*p.x,-1.24*p.y)+vec2(time*.22, time*1.36)+a*.24);
float foam = ridge(a+.55*b,.26)*smoothstep(-.35,1.94,b);
```

- `z` 随深度递减，使远处波纹密、近处波纹疏。两个不同方向的三角函数波场互相扰动，用窄脊函数和亮度阈值近似泡沫与水面焦散。
- `sunX` 与天空中日月的位置共用同一航线的配色参数。横向距离经指数衰减后乘以波场明暗，形成断续的光路。这里使用程序化近似，没有追踪真实反射光线。
- `boat` 由当帧插值后的船身位置换算而来。船尾后方用两组随纵向距离增宽的浪脊勾出尾流。`surge` 由冲浪剩余时间决定，最后 270 毫秒逐渐减弱。
- [Seascape](../public/js/seascape.js) 将海岛、快艇、顾客和道具画在上层透明画布。水面像素预算从 92 万起步，持续慢帧时降到 28.5 万。图标、文字和碰撞判定保持原精度。关闭 WebGL 2 或发生上下文丢失时，改用渐变和随时间滚动的手绘高光。

## 营业场景的渲染管线

[主循环](../public/js/main.js) 让 [Game](../public/js/game.js) 在 `#scene` 画布上绘制完整的一帧。图层包括地砖、顾客、食物、订单小票和按钮。横屏开启三维时，[Scene3d](../public/js/scene3d.js) 先渲染模型，再将结果画到对应工位。两种视图共用 [ShaderStage](../public/js/gl.js) 的四个片元着色器。

```text
高清    Canvas2D → SCENE ───────────────────→ COMPOSITE → 屏幕
                      └→ BRIGHT → BLUR ──────↗
流畅    Canvas2D → SCENE ───────────────────→ COMPOSITE → 屏幕
无 WebGL2  Canvas2D ───────────────────────────────────→ 屏幕
```

主菜单通过 SVG 和 CSS 绘制，限时叠堡使用独立的 Canvas2D。两者都跳过营业场景的后处理。玩家进入游戏后才创建 WebGL2 舞台，首次选择三维模式时加载 three.js 与建模代码。

## 坐标与纹理

横屏逻辑尺寸为 1280 × 760，竖屏逻辑宽度为 420，高度根据屏幕比例限制在 780 到 960 之间。画布的实际像素尺寸还乘以设备像素比，最高取 2。指针命中始终用逻辑坐标计算。

`resize()` 在尺寸改变时创建目标纹理，释放旧帧缓冲。场景纹理由 `texImage2D` 分配空间，之后每帧使用 `texSubImage2D` 更新内容。画布从不透明地砖开始铺满，屏幕震动时边缘也有颜色，省去了原来被地砖遮住的全屏背景绘制。

各阶段共用一个顶点着色器。三个顶点由 `gl_VertexID` 生成，在裁剪空间分别位于 `(-1,-1)`、`(3,-1)`、`(-1,3)`。插值后视口内的 UV 恰好覆盖 0 到 1。

```glsl
vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
vUv = p;
gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
```

## 1. SCENE 烤台热浪和操作反馈

上传 Canvas 时开启 `UNPACK_FLIP_Y_WEBGL`。左上角为原点的烤盘矩形 `(x,y,w,h)` 换算成左下角为原点的 UV 后为 `(x/W, 1-(y+h)/H, w/W, h/H)`。横屏厨房的烤盘为 `(346,108,540,214)`。

```glsl
vec2 local = (uv - uHeatRect.xy) / max(uHeatRect.zw, vec2(1e-4));
float insideX = smoothstep(0.0, 0.12, local.x) * (1.0 - smoothstep(0.88, 1.0, local.x));
float insideY = smoothstep(0.0, 0.2, local.y) * (1.0 - smoothstep(0.82, 1.0, local.y));
float inside = insideX * insideY;

float wave = sin(uv.y * 140.0 + uTime * 7.0) * 0.0011
           + sin(uv.y * 61.0 - uTime * 4.7) * 0.0008;
uv.x += wave * uHeat * inside * 1.4;
uv.y += sin(uv.x * 95.0 + uTime * 3.3) * 0.0009 * uHeat * inside;
```

两个方向使用平滑衰减的边界，避免扰动延伸到旁边的小票。四个烤位中有肉饼的比例越高，扰动越明显。切到前厅、竖屏或暂停时，主循环把 `uHeat` 设为 0。

翻面和交付会设置 `game.fx.shake`，之后每秒衰减 3.2。红蓝通道沿相反方向偏移，绿色通道保留中心颜色。正常营业时色散系数为 `0.02 + shake × 0.24`。

```glsl
float ca = uChroma * (0.0007 + inside * 0.0014);
vec4 c = texture(uScene, uv);
c.r = texture(uScene, uv + vec2(ca, 0.0)).r;
c.b = texture(uScene, uv - vec2(ca, 0.0)).b;
```

## 2. BRIGHT 和 BLUR 辉光

两个中间纹理的宽、高各取画布的四分之一。例如画布为 1280 × 760 时，每张中间纹理为 320 × 190，共 60,800 个像素。横向和纵向分别做一次九点采样，每次包含一个中心点和四对对称的邻点。

横向阶段先计算加权平均，再按亮度筛选。亮度低于 0.58 的位置没有辉光贡献，从 0.58 到 0.93 平滑过渡。纵向阶段对筛选结果沿 Y 轴模糊。

```glsl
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
```

## 3. COMPOSITE 最终合成

最终阶段读取全分辨率场景，叠加辉光、暖色调、暗角、瞬时闪光与微弱颗粒。流畅档跳过两个辉光阶段，并把合成强度设为零，因此切换画质后不会残留上一帧的亮斑。

```glsl
vec3 col = texture(uScene, uv).rgb;
if (uBloomStrength > 0.0) {
  vec3 bloom = texture(uBloom, uv).rgb;
  col += bloom * uBloomStrength;
  col += bloom * bloom * uBloomStrength * 0.28;
}
```

| 参数 | 游戏内取值 | 画面效果 |
| --- | --- | --- |
| `uBloomStrength` | 高清 0.065，流畅 0 | 让亮处微微发光，保留小票文字边缘 |
| `uVignette` | 0.06 | 轻微压暗四角 |
| `uGrain` | 0.002 | 添加随时间变化的细颗粒 |
| `uFlashColor` | 由交付和顾客事件决定 | 完成高分订单时闪金色，失误时偏红 |

### 火力全开的边缘流光

普通营业中在绿色区域翻面、起锅，按配方加料，充满后点火焰或按 `F`。[主循环](../public/js/main.js) 将剩余时间转换为 `uFever = min(1, 2 × 剩余秒数)`，最后半秒淡出。暂停时传零。合成阶段用像素到屏幕四边的最小距离建立遮罩，把橙色光波和金色火星限制在距边缘 5% 的区域。

```glsl
vec2 d = min(uv,1.0-uv);
float mask = 1.0-smoothstep(.0,.05,min(d.x,d.y));
float wave = .54+.33*sin(uv.x*45.0+uv.y*17.0+uTime*6.0);
float sparks = pow(.5+.5*cos((uv.x-uv.y)*88.0-uTime*5.0),9.0);
col = mix(col,vec3(1.0,.22,.025), uFever*mask*(.48+.28*wave));
col += vec3(1.,.81,.18)*uFever*mask*(.24*wave+.44*sparks);
```

![厨房火力全开与金牌订单](screenshots/heat.jpg)

## 复验

安装 Playwright Chromium 后启动本地服务，在另一个终端运行以下命令。

```sh
npm run test:3d
npm run test:seaside
npm run test:sea
npm run test:flame
```

- `test:3d` 检查模型、装配网格复用、桌位、WebGL 错误与跨视图交付。
- `test:seaside` 关闭 WebGL，验证竖屏触控、恢复营业、三节练习和叠堡日榜。
- `test:sea` 在 Chromium 分别开启与禁用 WebGL，检查暂停切换、五关三星与纪录艇复赛。
- `test:flame` 读取着色器程序实际收到的 `uFever` 并检查 `gl.getError()`，同时核对保温时间和金牌奖金。

各命令可加 `-- http://localhost:端口` 指定本地测试服务。浏览器测试会写入测试数据，请使用独立数据库。
