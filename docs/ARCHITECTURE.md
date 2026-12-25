# 架构说明

## 1. 进程与角色

```
┌──────────────────────────── Browser ────────────────────────────┐
│                                                                  │
│  #scene (Canvas2D)                    #gl (WebGL2)               │
│  ┌────────────────────────┐  纹理    ┌─────────────────────────┐ │
│  │ Game.render()          │ ───────▶ │ ShaderStage.render()    │ │
│  │  · HUD / 小票 / 烤台    │          │  1 SCENE  2 BRIGHT      │ │
│  │  · 装配 / 配料 / 特效   │          │  3 BLUR   4 COMPOSITE   │ │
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
│  · 静态资源 + JSON API → db.js → SQLite / MySQL / PostgreSQL     │
│  · /ws → rooms.js → 厨房匹配、好友房、观战与裁决                  │
│  · /ws?race=1 → regatta.js → 双船模拟、判胜与落库                │
└──────────────────────────────────────────────────────────────────┘
```

营业、练习、竞速由 `Game` 统一更新，`main.js` 协调界面、网络与渲染。`portrait.js` 复用同一批状态、点击指令和计分方法。手绘场景由 `counter.js`、`diner.js`、`guests.js`、`kitchen.js` 和 `plating.js` 合成。横屏用户启用三维模式时才加载 `scene3d.js`。

中途存档由 `shift.js` 实现。只序列化营业数据和顾客的订单、座位标识，恢复时将顾客重新关联到运行中的订单与座位对象。菜单、练习、竞速和叠堡不修改当前店铺的进度。

限时叠堡使用独立的 `RushScreen`。浏览器与服务器运行相同的 `shared/rush.js`，根据北京时间的日期生成配方。每局只提交落料时刻，服务器重放动作并计算得分。

海湾快送由 [VoyageScreen](../public/js/voyage.js) 管理。海图选择航线、装备和涂装，开船后 [Voyage](../public/js/shared/voyage.js) 处理时间和碰撞，[Seascape](../public/js/seascape.js) 合成 WebGL 2 海面和 Canvas2D 前景。快送和叠堡各自维护时钟，退出时取消动画帧。手机旋转后只重新测量画布尺寸。

## 2. 一帧的生命周期

1. 主循环使用 `requestAnimationFrame`，单次模拟步长最高 0.1 秒。主菜单和结算页跳过游戏渲染。
2. `game.update(dt)` 更新烤制进度、订单耐心、顾客、特效和当天结算。
3. `game.render(sceneCtx)` 从不透明地砖开始绘制场景，并刷新可点击区域。
4. `stage.render(sceneCanvas, uniforms)` 更新纹理。高清档走四个阶段，流畅档跳过两次辉光采样。
5. 无 WebGL2 时，页面直接显示 Canvas2D 画布。

## 3. 着色器 uniform 与游戏状态的绑定

| uniform | 来源 | 视觉表现 |
| --- | --- | --- |
| `uTime` | `game.time` | 热浪相位和颗粒 |
| `uHeat` | 横屏厨房正在烤制的肉饼数 | 烤盘区域热浪强度 |
| `uHeatRect` | 烤盘矩形换算到 UV | 限定热浪只发生在烤盘附近 |
| `uChroma` | `0.02 + shake * 0.24` | 出餐或翻面瞬间的 RGB 分离 |
| `uShake` | 翻面 0.25、出餐 0.5、配方出错交付 0.9，每秒衰减 3.2 | UV 抖动 + Canvas 层位移 |
| `uFlash` / `uFlashColor` | 成功金色 / 失败红色 | 全屏闪光叠加 |
| `uFever` | 火力剩余时间，最后半秒淡出 | 画面边缘的暖色光波 |
| `boat` / `surge` | 快艇水平位置和冲浪进度 | 尾流、冲浪时的放射纹 |
| `deep` / `reef` / `glint` / `sunX` | 航线水色、日月颜色与位置 | 水面渐变、焦散和光路 |

## 4. 玩法状态机

```
pending(待进店) → reserved(进店与点单) → waiting(已接单) → 交付 → 结算
                                          ├─ 营业超时 → 顾客离开，声望下降，连击清零
                                          ├─ 竞速超时 → 速度分归零，保留小票
                                          └─ 练习不限时

生肉饼 ──点击──▶ 烤台(a面加热) ──点击──▶ 翻面(b面加热) ──点击──▶ 保温盘 ──点击──▶ 汉堡层

配料格 ──轻点──▶ 快捷加料
   ├──按住──▶ 拿在手上（drag） ──拖到面包上──▶ 松手落位（记录 offset / align）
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

### 营业技能

[flame.js](../public/js/shared/flame.js) 将技能到期的一帧拆成加速段和正常段。加速段把肉饼和薯条分别保持在 0.94 和 0.97 的成熟度，已过火的食物保留旧值。顾客耐心与金牌订单只扣除正常段的时长。练习与联机厨房禁用此技能。

### 快送、回放与个人纪录

```text
海图 → 航行 ⇄ 暂停 → 结算 → 下一站 / 重新挑战
         ↓ 每个检查点按触发时刻插值
         拾取 / 撞击 / 交餐 → 达标且仍有耐久 → 更新本机最高分、星章、最佳航迹
                                             ↓ POST /api/voyage
                                      服务器重放 → 保存最佳纪录
```

`makeCourse` 使用航线编号与规则版本生成有固定时刻的检查点。换道用 145 毫秒三次平滑插值，单帧越过多个检查点时依次判定。每次操作只记录毫秒和目标航道编号，3 表示使用冲浪。服务器最多接收 850 个操作，检查顺序、代码、充能和通关条件，重新核算得分。回放校验无法区分自动操作和真人输入。

本机把分数最高一次的装备与输入序列保存在 `burgeria.voyage.v1`。读取时先重放校验，格式错误时仍保留星章和分数。开启「挑战纪录」后，[BestBoat](../public/js/ghost.js) 按当前单人局的游戏时间重放旧输入，分数与碰撞独立，暂停时两船同步停止。双人赛不生成纪录艇，也不写个人进度。

## 5. 联机时序

### 厨房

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

随机厨房匹配按队列配对。好友厨房用 `invite_host`、`invite_join` 创建与兑换六位码，私房不进公开列表，服务端也拒绝观战。两人得到同一份订单。客户端负责烹饪和评分并上报进度，服务器据此裁决，厨房对局有 12 秒的断线重连期。观战者只收到公开房间的比分和表情。

### 双人快送

```text
房主                        /ws?race=1                         好友
race_host(航线、装备)   →  返回 race_code
                           校验一次性房码   ←       race_join(房码)
                       ←   race_lineup    →
race_ready             →   两人到齐        ←       race_ready
                       ←   race_begin     →       共同倒计时
race_move(时刻、操作)   →   两份独立 Voyage ←       race_move(时刻、操作)
                       ←   race_turn / race_state   →
                       ←   race_finish    →       一场写一条 matches
```

两种邀请共用 [Invitations](../server/invites.js)，房码按模式隔离，三分钟过期。开局后快送服务器每 60 毫秒推进模拟，预留 420 毫秒接收在途输入，每约 225 毫秒发送双方状态，换道即时转发。先比较存活，再按送达单数、得分判胜。开赛前取消不会写入战绩，开赛后退出或断线即判离场。海上对战需要两个客户端持续联网。

匹配与邀请运行在同一个 Node 进程的内存里。多副本部署需要将同一房间的连接路由到同一进程，或独立运行房间服务。

## 6. 数据库

`server/sql.js` 定义建表与查询语句，`server/db.js` 封装数据访问。默认在 `data/burgeria.db` 使用 SQLite，外部数据库可选 PostgreSQL 或 MySQL。

- `runs`：每局（每天）一条，含分数、收入、单数、连击、准确率、升级列表。
- `players` 按昵称聚合场次、最佳分与收入。SQLite 和 PostgreSQL 用 `ON CONFLICT`，MySQL 用 `ON DUPLICATE KEY UPDATE`。
- `matches` 保存厨房和快送联机结果，快送房间 ID 以 `sea-` 开头。
- `rush_scores` 按日期和玩家名保留当日叠堡最高分，和营业、对战榜分开。
- `voyage_scores` 以航线和昵称作为联合主键，单条 upsert 分别取最高分和最多星章。这两个值可以来自不同的航行。
- `events`：埋点，只记 `boot` / `start` / `day` / `bankrupt` 四个节点（`kind`、`day`、`value`、`player`、`created_at`）。
  这些事件用于统计今日开局、近七天经营流程和按昵称归并的回访情况。`/api/stats` 返回汇总信息。

[db-target.js](../server/db-target.js) 解析环境变量。[db.js](../server/db.js) 先创建缺少的表，再为旧库补列，最后建立索引。`npm run db:inspect` 独立连接数据库，只执行固定的统计查询，跳过建表、迁移和写入。SQLite 检查使用只读连接。测试脚本在临时 SQLite 文件和 GitHub Actions 的 MySQL 8.4 服务上分别验证读写。

浏览器中的营业进度、练习记录和涂装按站点保存。服务器榜单以昵称区分玩家，没有账号认证，同名玩家会共享对应榜单纪录。

## 7. 可扩展点

| 想加什么 | 改哪里 |
| --- | --- |
| 新配料 | `shared/recipes.js` 的 `SHELF` + `art.js` 的 `drawIcon` / `drawLayer` |
| 新升级 | `main.js` 的 `UPGRADES` + `game.js` 里的加成读取 |
| 新着色器效果 | `gl.js` 增加 pass，`main.js` 传 uniform |
| 换数据库 | `server/db.js`（接口函数签名不变即可） |
| 水面与场景 | `sea.js` 管理片元着色器，`seascape.js` 管理天空、海岸、透视与道具，`islands.js` 绘制岛屿 |
| 加建模件 | `tools/blender/` 写脚本导出 GLB → 放 `public/models/` → `scene3d.js` 里 `loadKitchen()` 同法加载（坐标按屏幕像素写，自动对齐） |
| 改装配台取景 | `scene3d.js` 顶部 `PREP_VIEW`（从画面哪一块裁进窗口）与 `PREP_BASE`（汉堡摆在哪块台面上）；层厚在 `PREP_LAYER_H`，2D 层号、落点判定和 3D 模型共用这一张表 |
| 加人物 / 换人物 | `tools/blender/build_people.py`（厨师与顾客，节点名 `LegL/LegR`、`ArmL/ArmR`、`Cap/Tail/Bun` 与材质名 `Shirt/Skin/Hair/Pants/Shoe` 是 JS 的接口）→ `scene3d.js` 的 `loadPeople()` / `makeCustomer()` |
