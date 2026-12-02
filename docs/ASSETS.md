# 外部素材与许可

项目坚持「画面全部由代码绘制」，唯一引入的外部二进制资源是一款开源字体，用于拉丁字母与数字的显示（中文仍用系统字体）。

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

## 没有引入的部分（以及原因）

- **音效 / 音乐**：全部用 WebAudio 实时合成（见 `public/js/audio.js`），没有下载任何音频文件，避免版权与体积问题。
- **图片素材**：汉堡图层、顾客、家具、房间、图标全部是 Canvas2D 程序化绘制（`art.js` / `decor.js` / `restaurant.js`），仓库里没有任何 png/jpg。
- **着色器**：GLSL 全部手写（`gl.js`），没有使用 three.js 等库的现成 shader。

如果想继续替换成美术资源，推荐这些 CC0 来源：

- [Kenney.nl](https://kenney.nl/assets)（CC0，含 UI、家具、食物图标）
- [OpenGameArt](https://opengameart.org/)（注意逐项确认许可）
- [Google Fonts](https://fonts.google.com/)（OFL，字体）
- [Freesound](https://freesound.org/)（CC0 筛选，音效）
