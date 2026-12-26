# 外部素材与许可

本版配图由手绘 SVG、Canvas2D 路径与 three.js 场景构成。网页使用仓库内的字体、程序化建模代码和矢量图，介绍页下的 JPEG 是游戏截图。

| 资源 | 文件 |
| --- | --- |
| 海湾背景、猫店长米酥、招牌套餐与交互图标 | `public/art/bay.svg`、`miso.svg`、`special.svg`、`icons.svg` |
| 汉堡分层、配料和角色 | `public/js/ink.js`、`plating.js`、`guests.js` |
| 前厅与厨房 | `diner.js`、`counter.js`、`kitchen.js`、`decor.js` |
| 三维米酥、顾客、餐厅、厨台与配料 | [studio](../public/js/studio/) 中的原创建模和运动代码。通过 three.js 基元、程序化曲面、顶点色与局部画布纹理生成 |
| 打烊设备图标 | [tools.svg](../public/art/tools.svg) 中的烤台、保温灯与秘制酱料 |
| 历史模型与脚本 | `public/models/`、`tools/blender/`、`public/js/miso3d.js` 保留旧版工艺，现行营业不再请求 GLB |
| 海图、五座岛屿和章鱼 | `public/js/chart.js`、`islands.js`，Canvas2D 路径 |
| 猫咪快艇、涂装、道具与顾客码头 | `public/js/speedboat.js`、`seascape.js` |
| 水面、厨房后处理与三维材质 | `public/js/sea.js`、`gl.js`、`scene3d.js` |

截图来自本地测试服务的浏览器画面。部分餐厅截图由 `scripts/shots.mjs` 设置订单、库存和营业进度，方便同时展示多个工位。快送截图取自逐关游玩和双人自动测试，分数只用于演示。

## Baloo 2

| 项 | 内容 |
| --- | --- |
| 用途 | 标题 `BURGERIA`、数字（金额、分数、连击）等拉丁字符；中文自动回落到系统字体 |
| 文件 | `public/fonts/Baloo2-700-latin.woff2`、`public/fonts/Baloo2-800-latin.woff2` |
| 来源 | Google Fonts（`fonts.googleapis.com` / `fonts.gstatic.com`），字体项目主页 <https://fonts.google.com/specimen/Baloo+2> |
| 作者 | Ek Type |
| 许可 | [SIL Open Font License 1.1](../public/fonts/OFL.txt)，允许免费用于商业项目、可再分发，不可单独售卖字体文件本身 |
| 体积 | 700 字重 19 KB，800 字重 18 KB（只取拉丁子集，未包含 CJK） |

字体在 `public/css/app.css` 里通过 `@font-face` 声明，并在 `public/js/main.js` 启动时调用 `document.fonts.load()` 预热，保证 Canvas 里也能用上。

## three.js

| 项 | 内容 |
| --- | --- |
| 用途 | 3D 模式（`public/js/scene3d.js`）里的场景图、正交相机、材质与光照；2D 模式完全不依赖它 |
| 文件 | `public/vendor/three.module.js`（r170 压缩构建，约 676 KB），GLTFLoader 和 BufferGeometryUtils 使用相对路径引用它 |
| 来源 | <https://github.com/mrdoob/three.js> |
| 作者 | three.js authors（mrdoob 及贡献者） |
| 许可 | [MIT License](../public/vendor/THREE-LICENSE.txt)，允许商用、修改、再分发，保留版权声明即可 |
| 加载方式 | `game.js` 按需导入 `scene3d.js`，由场景模块加载 three.js 与 GLTFLoader |

## 音效与字体回退

`public/js/audio.js` 使用 Web Audio 实时合成点击、煎烤、计时和结算等音效。中文文本优先使用操作系统字体。
