# 外部素材与许可

项目坚持「画面全部由代码绘制」：3D 场景里的地板、墙壁、柜台、桌布、地毯、烤盘钢板也都是运行时用 Canvas2D 画出来再当贴图用的，仓库里没有任何 png/jpg。

真正引入的第三方代码 / 二进制资源只有两项：一款开源字体，和 3D 渲染库 three.js。

## Baloo 2

| 项 | 内容 |
| --- | --- |
| 用途 | 标题 `BURGERIA`、数字（金额、分数、连击）等拉丁字符；中文自动回落到系统字体 |
| 文件 | `public/fonts/Baloo2-700-latin.woff2`、`public/fonts/Baloo2-800-latin.woff2` |
| 来源 | Google Fonts（`fonts.googleapis.com` / `fonts.gstatic.com`），字体项目主页 <https://fonts.google.com/specimen/Baloo+2> |
| 作者 | Ek Type |
| 许可 | SIL Open Font License 1.1（OFL-1.1），允许免费用于商业项目、可再分发，不可单独售卖字体文件本身 |
| 体积 | 700 字重 19 KB，800 字重 18 KB（只取拉丁子集，未包含 CJK） |

字体在 `public/css/app.css` 里通过 `@font-face` 声明，并在 `public/js/main.js` 启动时调用 `document.fonts.load()` 预热，保证 Canvas 里也能用上。

## three.js

| 项 | 内容 |
| --- | --- |
| 用途 | 3D 模式（`public/js/scene3d.js`）里的场景图、正交相机、材质与光照；2D 模式完全不依赖它 |
| 文件 | `public/vendor/three.module.js`（r170 的压缩构建，约 676 KB）；npm 侧同时声明了 `three@0.170.0` 依赖 |
| 来源 | <https://github.com/mrdoob/three.js> |
| 作者 | three.js authors（mrdoob 及贡献者） |
| 许可 | MIT License，允许商用、修改、再分发，保留版权声明即可 |
| 加载方式 | `scene3d.js` 里 `import('.../three.module.js')` 动态 import：只有切到 3D 时才下载并解析，2D 玩家不会为它付流量 |

vendor 目录里保留的是构建产物，没有改动任何源码，因此按 MIT 要求只需随仓库保留许可声明（见 `public/vendor/three.module.js` 文件头）。

## 没有引入的部分（以及原因）

- **音效 / 音乐**：全部用 WebAudio 实时合成（见 `public/js/audio.js`），没有下载任何音频文件，避免版权与体积问题。
- **图片素材**：汉堡图层、顾客、家具、房间、图标全部是 Canvas2D 程序化绘制（`art.js` / `decor.js` / `restaurant.js`）；3D 的贴图同理，见 `scene3d.js` 的 `makeTexture()` 系列函数。
- **模型文件**：没有任何 glTF/OBJ，桌椅柜台烤盘都是 `BoxGeometry` / `CylinderGeometry` / `PlaneGeometry` 拼的。
- **着色器**：GLSL 全部手写（`gl.js`），没有使用任何后处理库。

如果想继续替换成美术资源，推荐这些 CC0 来源：

- [Kenney.nl](https://kenney.nl/assets)（CC0，含 UI、家具、食物图标）
- [OpenGameArt](https://opengameart.org/)（注意逐项确认许可）
- [Google Fonts](https://fonts.google.com/)（OFL，字体）
- [Freesound](https://freesound.org/)（CC0 筛选，音效）
