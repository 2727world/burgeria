# 🍔 Burgeria · 汉堡工坊

> 一个用 **纯手写 WebGL2 着色器** 渲染氛围、用 **Node.js + SQLite** 存档、支持 **WebSocket 实时对战** 的料理经营网页游戏。
> 玩法参考「老爹汉堡店」：接单 → 烤肉饼 → 按顺序叠料 → 出餐赚小费。

所有美术资源都是代码程序化绘制（Canvas2D + GLSL），仓库里没有一张图片、没有一段音频文件。

![主菜单](docs/screenshots/menu.png)
![营业中](docs/screenshots/play.png)

| 每日结算 & 升级 | 联机对战 | 对战结果 |
| --- | --- | --- |
| ![结算](docs/screenshots/dayend.png) | ![对战](docs/screenshots/duel.png) | ![结果](docs/screenshots/result.png) |

---

## 一、评分点对照

| 要求 | 实现情况 | 代码位置 |
| --- | --- | --- |
| **必做项：着色器效果** | 5 段式 WebGL2 后处理管线：fbm 噪声氛围、烤盘热浪 UV 扰动、色散、Bloom、暗角/胶片颗粒；参数随游戏状态实时变化 | `public/js/gl.js` |
| **必做项：完整可交互系统** | 订单队列 / 双面煎烤与熟度判定 / 顺序装配 / 评分结算 / 顾客耐心 / 天数难度曲线 / 厨房升级 / 排行榜 | `public/js/game.js` |
| **加分项：Git 提交** | 按 `feat/fix/style/test/docs` 规范分模块提交，单文件单职责逐步演进 | `git log --oneline` |
| **特别加分项：数据存储** | Node.js 后端 + SQLite（`node:sqlite`）：`runs` / `players` / `matches` 三张表，REST 接口读写 | `server/db.js`、`server/index.js` |
| **终极加分项：联机对战** | WebSocket 匹配房间，双方拿到同一份种子订单实时竞速，服务端裁决胜负并落库 | `server/rooms.js`、`public/js/net.js` |

---

## 二、运行

需要 **Node.js ≥ 22.5**（用到了内置的 `node:sqlite`）。

```bash
npm install
npm start
# 打开 http://localhost:5173
```

开发模式（改代码自动重启）：

```bash
npm run dev
```

端口可通过环境变量覆盖：`PORT=8080 npm start`

> 联机对战需要两个浏览器窗口（或两台设备）都访问同一个地址，分别在菜单点「联机对战」。

---

## 三、玩法

1. **接单**：左侧小票显示配方，从下往上是：面包 →（酱）→ 肉饼 → 芝士/蔬菜 → 面包。点小票切换当前要做的订单。
2. **烤肉饼**：点右侧「生肉饼」放到烤台 → 等到标签显示「完美」→ 点一下饼**翻面** → 另一面也到「完美」→ 再点一下取到保温盘。
   - 单面熟度低于 60% 取出会得到生饼；超过 1.3 倍会**焦掉**，再点一次是丢掉。
3. **装配**：点右侧配料（或保温盘里的肉饼）从下往上叠，顺序必须和小票**完全一致**。
4. **出餐**：点「出餐」递给当前订单的客人。

分数 = 顺序匹配度（56）+ 肉饼熟度（26）+ 出餐速度（18）。
钱 = 基础价 + 分数加成，够钱可以在每天打烊后买升级：

| 升级 | 效果 |
| --- | --- |
| 速烤铁板 | 烤制速度 +45% |
| 保温射灯 | 顾客耐心 +35% |
| 秘制酱料 | 小费 +50% |

快捷键：`1`~`7` 加配料 · `空格` 出餐 · `Z` 撤销 · `R` 上生肉饼 · `Esc` 暂停。

进度会存在浏览器本地：打烊后自动存档，下次打开菜单会多出「继续第 N 天」，不想续了可以点「重新开业」（会二次确认）。

### 重置演示数据

```bash
npm run seed     # 清空战绩表并写入 7 条示例战绩 + 2 场对战
```

---

## 四、技术架构

```
burgeria/
├─ server/
│  ├─ index.js      HTTP 静态服务 + JSON API
│  ├─ db.js         node:sqlite 持久化（runs / players / matches）
│  └─ rooms.js      WebSocket 匹配、进度同步、胜负裁决
├─ public/
│  ├─ index.html    舞台 + 菜单/结算/排行榜等 DOM 浮层
│  ├─ css/app.css   1280×760 固定舞台等比缩放
│  └─ js/
│     ├─ gl.js       ★ WebGL2 着色器管线（5 个 pass）
│     ├─ game.js     ★ 游戏核心：烤制/装配/评分/日循环
│     ├─ art.js      程序化美术：汉堡图层、肉饼、顾客、图标
│     ├─ audio.js    WebAudio 合成音效（无音频文件）
│     ├─ net.js      REST 封装 + WebSocket 客户端
│     ├─ main.js     入口装配：循环、界面流程、网络事件
│     └─ shared/recipes.js  前后端共用的可种子复现配方生成器
└─ scripts/          Playwright 冒烟 / 联机回归测试
```

**渲染架构**：游戏画面先用 Canvas2D 画到离屏画布（逻辑分辨率 1280×760），再作为纹理交给 WebGL2 做后处理，最后满屏合成。

| Pass | 内容 |
| --- | --- |
| 1 · BG | 5 阶 fbm 噪声生成暖光云团、吊灯锥光、炉底余烬、上升火星、鼠标光晕 |
| 2 · SCENE | 场景纹理采样，烤盘区域做双向正弦热浪扰动 + RGB 分离色散 + 抖动 |
| 3 · BRIGHT | 亮度阈值提取 + 水平高斯模糊（1/4 分辨率） |
| 4 · BLUR | 垂直高斯模糊 |
| 5 · COMPOSITE | 场景 + Bloom + 暖色调色 + 暗角 + 胶片颗粒 + 成功/失败闪光 |

游戏状态实时驱动着色器：烤台上的饼越多 → `uHeat` 越高（热浪更明显）；叠错料/出餐成功 → `uShake`、`uFlash`、`uChroma` 瞬间变化；声望越高 → 背景暖光越亮（`uMood`）。

**数据流**：`Game` 只负责状态与绘制，`main.js` 每帧取 `game.fx` 送给 `ShaderStage`；网络事件只改状态，不直接操作 DOM 或画布。

---

## 五、后端接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（含运行时长、Node 版本、DB 类型） |
| GET | `/api/stats` | 总局数 / 玩家数 / 汉堡总数 / 最近对战 |
| GET | `/api/leaderboard?mode=solo&limit=10` | 排行榜 |
| GET | `/api/players/:name` | 某玩家近期战绩 |
| POST | `/api/runs` | 提交一局战绩 |

```jsonc
// POST /api/runs
{ "player": "铁板小王", "mode": "solo", "score": 480, "money": 294, "orders": 5,
  "day": 3, "bestCombo": 5, "accuracy": 0.96, "durationMs": 182000, "upgrades": ["fastGrill"] }
// → { "ok": true, "rank": 2 }
```

表结构：

```sql
players(name PK, runs, best_score, total_money, created_at, last_seen)
runs(id PK, player, mode, score, money, orders, day, best_combo, accuracy, upgrades, duration_ms, created_at)
matches(id PK, room, winner, score_a, score_b, rounds, duration_ms, created_at)
```

---

## 六、联机对战协议

`ws://<host>/ws`，JSON 消息，`t` 为消息类型。

| 方向 | 消息 | 说明 |
| --- | --- | --- |
| C→S | `{t:'hello', name}` | 报名 |
| C→S | `{t:'queue', name}` | 加入匹配队列 |
| S→C | `{t:'matched', seed, orders, target, opponent}` | 匹配成功，下发同一份订单 |
| C→S | `{t:'progress', served, score, lastScore}` | 上菜进度 |
| S→C | `{t:'opp', served, score}` | 对手进度（实时同步） |
| S→C | `{t:'result', youWon, you, opponent, reason}` | 服务端裁决结果 |
| C→S | `{t:'surrender'}` / `{t:'cancel'}` / `{t:'leave'}` | 认输 / 取消匹配 / 离开 |

判定规则：先上完 3 单者胜；若双方都完成，则总分高者胜。房间结果写入 `matches` 表。
服务端带 25s 心跳，掉线一方会被判定离线并通知对手。

匹配 6 秒没人时，界面会提供「与练习对手开一局」，用本地模拟对手兜底，方便单机演示。

---

## 七、测试

```bash
npm start                 # 另开一个终端先起服务
node scripts/smoke.mjs    # 冒烟：菜单→营业→烤饼→装配→出餐，截图 + 控制台报错检查
node scripts/flow.mjs     # 回归：单机一天结算+升级 / 双端联机对战 / 结果页
```

截图输出在 `shots/`（已 gitignore）。两个脚本都会在存在 `console.error` / 页面异常时以非 0 退出。

---

## 八、演示路线（答辩用）

按下面的顺序走一遍，正好覆盖四个评分点，全程约 3 分钟。

**① 着色器效果（30 秒）**
1. 停在主菜单，看背景里的暖光云团、上升火星、鼠标光晕；
2. 进入营业后点两块「生肉饼」上烤台 —— 热浪扰动明显变强（`uHeat` 随烤台负载上升）；
3. 点 HUD 的「高清 / 流畅」按钮，Bloom 立即开关，可以直接对比；
4. 故意叠错料 —— 画面出现色散加剧与抖动（`uChroma` / `uShake`）。

**② 完整可交互系统（60 秒）**
小票 → 烤肉饼（点一下翻面，等到「完美」再取下）→ 按小票顺序叠料 → 出餐 → 看分数/收入/连击 → 顾客耐心条掉光会流失并扣声望 → 打烊结算 → 买升级 → 「继续营业」进入第 2 天（客人更多）。

**③ 数据存储（30 秒）**
结算页会自动显示「本局得分 xxx · 全服第 N 名」，说明这一局已经写进 SQLite。再用接口验证：

```bash
curl "http://localhost:5173/api/stats"
curl "http://localhost:5173/api/leaderboard?mode=solo&limit=5"
curl "http://localhost:5173/api/players/铁板小王"
```

**④ 联机对战（60 秒）**
开两个浏览器窗口（一个普通、一个隐身），都点「联机对战」，2 秒内自动匹配：

- 两人拿到**同一份种子订单**，先出餐 3 单者胜；
- 顶部 HUD 实时显示对手进度条与分数（WebSocket 双向同步）；
- 结算由**服务端裁决**，结果页同时给出双方分数；
- 战绩落到 `matches` 表：`curl "http://localhost:5173/api/stats"` 里的 `recent` 就有这一场。

> 只有一个窗口时，匹配 6 秒后会提供「与练习对手开一局」，用本地模拟对手兜底演示。

**⑤ Git 提交**
```bash
git log --oneline --graph | head -30
```
提交按 `feat / fix / style / test / docs / chore` 拆分，每个模块独立演进。

---

## 九、可以继续做的事

- 用 `three.js` 换成 3D 场景，把烤盘做成真实网格；
- 存档玩家等级与升级，做「小店经营」长线；
- 对战加入观战、表情、排行榜赛季；
- 把 SQLite 换成 MySQL/PostgreSQL（`server/db.js` 已把 SQL 集中在文件顶部，便于迁移）。
