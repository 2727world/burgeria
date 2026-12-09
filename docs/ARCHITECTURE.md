# 架构说明

## 1. 进程与角色

```
┌──────────────────────────── Browser ────────────────────────────┐
│                                                                  │
│  #scene (Canvas2D, 1280×760)          #gl (WebGL2, 满屏)         │
│  ┌────────────────────────┐  纹理    ┌─────────────────────────┐ │
│  │ Game.render()          │ ───────▶ │ ShaderStage.render()    │ │
│  │  · HUD / 小票 / 烤台    │          │  1 BG  2 SCENE 3 BRIGHT │ │
│  │  · 装配 / 配料 / 特效   │          │  4 BLUR 5 COMPOSITE     │ │
│  └────────────────────────┘          └─────────────────────────┘ │
│            ▲                                     ▲               │
│            │ 状态                                │ uniforms      │
│  ┌─────────┴─────────┐                  ┌────────┴────────┐      │
│  │ Game (纯逻辑)      │  game.fx         │ main.js 主循环   │      │
│  │ update(dt)        │ ───────────────▶ │ requestAnimationFrame │
│  └─────────┬─────────┘                  └────────┬────────┘      │
│            │ 事件                                 │ 交互           │
│  ┌─────────▼─────────────────────────────────────▼────────┐     │
│  │ DOM 浮层：菜单 / 新手引导 / 每日结算 / 排行榜 / 对战结果  │     │
│  └─────────┬───────────────────────────────┬──────────────┘     │
└────────────┼───────────────────────────────┼────────────────────┘
             │ REST /api/*                   │ WebSocket /ws
┌────────────▼───────────────────────────────▼────────────────────┐
│ Node.js (server/index.js)                                        │
│  · 静态资源 + JSON API ──▶ db.js ──▶ SQLite (data/burgeria.db)    │
│  · ws 升级 ──▶ rooms.js：队列 → 建房 → 进度广播 → 裁决 → 落库      │
└──────────────────────────────────────────────────────────────────┘
```

关键约束：`Game` 不接触 DOM，也不接触 WebGL；它只维护状态、产出绘制指令和 `fx` 参数。
`main.js` 是唯一的装配层，负责把三者连接起来。这样单机 / 联机 / 训练模式可以共用同一套逻辑。

## 2. 一帧的生命周期

1. `requestAnimationFrame` 回调，`dt` 上限 0.05s（避免切后台后一次跳太多）。
2. `game.update(dt)`：烤制进度、订单耐心、粒子、特效、天数结束判定。
3. `sceneCtx.clearRect()` → `game.render(sceneCtx)`（仅在 `game.running` 时，菜单/结算页只留着色器背景）。
4. `stage.render(sceneCanvas, uniforms)`：把 2D 画布当纹理上传，跑 5 个 pass。
5. `stage.quality` 跟随 `game.quality`（低画质跳过 Bloom 两个 pass）。

## 3. 着色器 uniform 与游戏状态的绑定

| uniform | 来源 | 视觉表现 |
| --- | --- | --- |
| `uTime` | `game.time` | 云团流动、火星上升、热浪相位 |
| `uHeat` | 烤台上饼的数量 / 4（0.25~1.4） | 烤盘区域热浪强度、炉底余烬亮度 |
| `uHeatRect` | 烤盘矩形换算到 UV | 限定热浪只发生在烤盘附近 |
| `uChroma` | `0.45 + shake*2.6` | 出餐/翻面瞬间的 RGB 分离 |
| `uShake` | 翻面 0.25、出餐 0.5、失误 0.9，指数衰减 | UV 抖动 + Canvas 层位移 |
| `uFlash` / `uFlashColor` | 成功金色 / 失败红色 | 全屏闪光叠加 |
| `uMood` | `rep / 100` | 背景暖光亮度（声望高更热闹） |

## 4. 玩法状态机

```
pending(待生成) ──spawn──▶ waiting(排队中) ──serve──▶ 结算 → 完成
                              │
                              └──patience=0──▶ 顾客离开（声望 -6，连击清零）

生肉饼 ──点击──▶ 烤台(a面加热) ──点击──▶ 翻面(b面加热) ──点击──▶ 保温盘 ──点击──▶ 汉堡层

配料格 ──按下──▶ 拿在手上（drag） ──拖到面包上──▶ 松手落位（记录 offset / align）
   │                                   └──没拖到面包上──▶ 退回配料台，不扣料
   └──酱 / 松露酱──▶ 按住横抹 ──▶ coverage 0~1 ──▶ 松手按覆盖度记一层
```

评分公式（`Game.serve`，权重按「这单点了什么」动态加权）：

```
权重   = 顺序 40 / 熟度 20 / 速度 18 / 薯条 12（点了才计） / 饮料 10（点了才计）
落位系数 = 0.86 + 0.14 × 平均 align         # align = 1-|off|×0.8，酱按 coverage
顺序分 = 40 × (完全一致 ? 1 : LCS 匹配率 ^ 1.7) × 落位系数
熟度分 = 20 × min(实放饼数/需求, 1) × 平均熟度
速度分 = 18 × 剩余耐心比
总分   = clamp((顺序 + 熟度 + 薯条 + 饮料 + 速度) / 总权重 × 100, 0, 100)
```

## 5. 联机时序

```
A                     Server                      B
│ hello/queue ─────────▶ │ ◀──────── hello/queue │
│                        │ 配对成功（2 人）        │
│ ◀── matched(seed,orders) ── matched(seed,orders) ──▶ │
│ 本地做菜                │                本地做菜  │
│ progress(1,92) ───────▶ │ ── opp(1,92) ─────────▶ │
│ progress(2,180) ──────▶ │ ── opp(2,180) ────────▶ │
│ progress(3,270) ──────▶ │ 先到 3 单 → 结算        │
│ ◀──────── result(youWon) ── result(youWon=false) ──▶ │
│                        │ INSERT INTO matches     │
```

服务端只做三件事：配对、转发进度、裁决。订单由 `seed` 通过 `mulberry32` 复现，双方永远拿到同一份，
不需要在网络上传输做菜过程中的任何细节。

## 6. 数据库

单文件 SQLite（`data/burgeria.db`，WAL 模式），通过 `node:sqlite` 的同步 API 访问，
所有 SQL 与语句预编译集中在 `server/db.js` 顶部，方便日后迁移到 MySQL/PostgreSQL。

- `runs`：每局（每天）一条，含分数、收入、单数、连击、准确率、升级列表。
- `players`：按名字聚合（`runs` / `best_score` / `total_money`），用 `ON CONFLICT` 累加。
- `matches`：联机对战结果，用于「对战排行榜」与服务端统计。
- `events`：埋点，只记 `boot` / `start` / `day` / `bankrupt` 四个节点（`kind`、`day`、`value`、`player`、`created_at`）。
  用它算今日开局数、近七天「开局 → 日结 → 倒闭」漏斗，以及按「进店的不同自然日」算的回访率 ——
  不追踪点击、不存任何身份信息，也不接第三方统计；写在同一张 SQLite 里，`/api/stats` 一并返回。

排行榜使用 `(mode, score DESC)` 索引，提交后立即回传名次。

## 7. 可扩展点

| 想加什么 | 改哪里 |
| --- | --- |
| 新配料 | `shared/recipes.js` 的 `SHELF` + `art.js` 的 `drawIcon` / `drawLayer` |
| 新升级 | `main.js` 的 `UPGRADES` + `game.js` 里的加成读取 |
| 新着色器效果 | `gl.js` 增加 pass，`main.js` 传 uniform |
| 换数据库 | `server/db.js`（接口函数签名不变即可） |
| 3D 化 | 把 `sceneCanvas` 换成离屏 WebGL 场景，后处理管线可原样复用 |
| 加建模件 | `tools/blender/` 写脚本导出 GLB → 放 `public/models/` → `scene3d.js` 里 `loadKitchen()` 同法加载（坐标按屏幕像素写，自动对齐） |
| 改装配台取景 | `scene3d.js` 顶部 `PREP_VIEW`（从画面哪一块裁进窗口）与 `PREP_BASE`（汉堡摆在哪块台面上）；层厚在 `PREP_LAYER_H`，2D 层号、落点判定和 3D 模型共用这一张表 |
| 加人物 / 换人物 | `tools/blender/build_people.py`（厨师与顾客，节点名 `LegL/LegR`、`ArmL/ArmR`、`Cap/Tail/Bun` 与材质名 `Shirt/Skin/Hair/Pants/Shoe` 是 JS 的接口）→ `scene3d.js` 的 `loadPeople()` / `makeCustomer()` |
