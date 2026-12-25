# 海湾餐厅的 WebGL2 后处理

[主循环](../public/js/main.js) 让 [Game](../public/js/game.js) 在 `#scene` 画布上绘制完整的一帧。图层包括地砖、顾客、食物、订单小票和按钮。横屏开启三维时，[Scene3d](../public/js/scene3d.js) 先渲染模型，再将结果画到对应工位。两种视图共用 [ShaderStage](../public/js/gl.js) 的四个片元着色器。

```text
高清    Canvas2D → SCENE ───────────────────→ COMPOSITE → 屏幕
                      └→ BRIGHT → BLUR ──────↗
流畅    Canvas2D → SCENE ───────────────────→ COMPOSITE → 屏幕
无 WebGL2  Canvas2D ───────────────────────────────────→ 屏幕
```

主菜单通过 SVG 和 CSS 绘制，限时叠堡使用独立的 Canvas2D。两者都跳过营业场景的后处理。玩家进入游戏后才创建 WebGL2 舞台，首次选择三维模式时加载 three.js 与模型。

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

## 复验

安装 Playwright Chromium 后启动本地服务，在另一个终端运行以下命令。

```sh
npm run test:3d
npm run test:seaside
```

第一项检查延迟加载、画质切换、三维模型、配料网格复用、窗口 UV、WebGL 错误与跨视图交付。第二项关闭 WebGL，验证竖屏触控、恢复营业、三节练习和叠堡日榜。两项均可在命令后加 `-- http://localhost:端口` 指定测试环境。浏览器测试会写入测试数据，请使用独立数据库。
