# 汉堡工坊 · 计算机图形学验收指南

[打开 WorkBuddy 游戏](https://burgeria.app.workbuddy.host/?sharecode=KJBW7CT47Y) · [项目主页](../README.md) · [Git 提交](https://github.com/2727world/burgeria/commits/master/) · [自动化测试](https://github.com/2727world/burgeria/actions)

四项要求都可以在同一套游戏中演示。建议准备一个普通窗口和一个无痕窗口，两个窗口进入同一个服务器。取两个不同的昵称，方便区分。

| 验收项目 | 现场可观察的结果 | 核心实现 |
| --- | --- | --- |
| 着色器、完整可交互游戏 | 压煎时热汽随火候变化，前厅窗外有动态海面反光。方向键控制船尾波纹。接单、料理、端餐、打烊、升级和继续营业形成完整循环 | [烤台蒸汽](../public/js/studio/steam.js) · [海水 GLSL](../public/js/sea.js) · [厨房后处理](../public/js/gl.js) · [游戏逻辑](../public/js/game.js) · [三维场景](../public/js/scene3d.js) |
| Git 版本管理 | 查看真实提交总数、日期和每次修改的文件。对比一次功能演进及其测试 | [提交记录](https://github.com/2727world/burgeria/commits/master/) · [CI 配置](../.github/workflows/ci.yml) |
| 数据库与后端 | Node.js 在服务器重放换道输入。快送通关后，读出该关最高分和星章。重启服务后纪录仍在同一数据库 | [HTTP 接口](../server/index.js) · [数据访问](../server/db.js) · [SQL](../server/sql.js) · [MySQL 驱动](../server/drivers/mysql.js) |
| WebSocket 联机对战 | 用六位房间码开一场双人快送，两艘船同图比赛，双方先后收到方向、比分与最终胜负 | [服务器模拟](../server/regatta.js) · [浏览器同步](../public/js/regatta.js) · [厨房对战与观战](../server/rooms.js) |

## 现场演示，约四分钟

### 1. 看清水面如何跟随玩家

进入「海湾快送」，在第一站选择涡轮机并开船。先留在中间接汉堡，看到第一个挥手的客人后切到右道。用 `←`、`→` 或 `A`、`D` 换道，数字 `1`、`2`、`3` 可选绝对航道。手机支持点击和左右滑动。

按 `P` 暂停，点「海水效果」对比同一帧。WebGL 2 的波纹随透视收密，太阳下方有随波场变化的光路，白浪跟着船尾走。设备不支持 WebGL 2 时会显示手绘海面，答辩前请用支持 WebGL 2 的浏览器检查这个开关。

继续收星星、接汉堡。能量满后按空格冲浪，观察青色速度线，船会短暂无敌并自动收集和交餐。第一关三站送达两单即过关。返回海图点奖杯，查看本关排行。再玩同一关，可用「挑战纪录」和本机最佳航迹同场跑。

| 海面与冲浪 | 章鱼海峡与个人纪录艇 |
| --- | --- |
| ![白天海面](screenshots/voyage.jpg) | ![最佳航迹](screenshots/ghost.jpg) |

### 2. 用两个窗口演示真实联机

1. 两边都进「海湾快送」。房主点「双人赛」和「创建快送房」，另一边点「双人赛」，输入六位码后加入。房码三分钟有效，只能使用一次。
2. 两人就绪后倒计时开船。让两边走不同航道，观察带「对手」标记的小船和顶部实时比分。服务器先比存活，再比送达单数和得分。第一关全程约 23 秒。
3. 两边的结算分数顺序相反，同一场只记录一次。浏览器开发者工具打开「网络 → WS → 消息」可看见 `race_move`、`race_state` 和 `race_finish`。比赛开始后无法暂停，退出或断线按离场处理。
4. 有额外时间可回主菜单打开「好友房」比做菜，先送完三单获胜。厨房与海上使用不同的房码。随机厨房对局能让第三个窗口从「观战」进入，好友厨房不公开。

![两台浏览器同步快送](screenshots/regatta.jpg)

### 3. 展示厨房与三维交互

1. 横屏进入「开始营业」，点右上角 **3D**，左右拖动空地。观察顾客、米酥、收银台与远处海湾的相对位置，松开后回正。交付时客人头顶的热区随相机投影同步移动。
2. 接第一单，按住烤位，看到绿色就松手。第二面慢煎期间把芝士、生菜拖到盘子中央。再按住肉饼加速，进入绿区后直接拖到装配盘。演示旋转汉堡、撤销再夹入和按空格端餐。交给客人后看趁热奖励。
3. 第二单是限时金牌薯条套餐。试试同时下肉和薯条，抹酱后预铺培根与番茄。积满火力按 `F`，观察屏幕边缘流光、烤台热汽和 7.5 秒保温。第三张小票出现后，可把第二片熟饼拖到那张小票，不用先切单。
4. 第四单用两个烤位做双层套餐。观察窗外夕照与收银机累计营业额。打烊后比较购买前后现金，选择设备并继续第二天。第二天部分客人的偏好会改变评分权重。
5. 若只演示模型，可用本地 [三维预览](http://localhost:5173/preview3d.html) 切换装修和日落。要展示真实操作、库存与保存，请用主页营业。

| 拖给另一张小票 | 双层汉堡与打烊结算 |
| --- | --- |
| ![跨单](screenshots/cross.jpg) | ![装配](screenshots/double.jpg) |
| ![三维餐厅](screenshots/lobby3d.jpg) | ![设备与预算](screenshots/dayend.jpg) |

### 4. 展示数据库和 Git

在本地运行时，打开 [健康检查](http://localhost:5173/api/health)、[第一关排行](http://localhost:5173/api/voyage?route=0)、[最近对战](http://localhost:5173/api/stats)。快送个人最佳记在 `voyage_scores`，双人赛记在 `matches`。可在比赛前后各运行一次只读命令。

```bash
npm run db:inspect
git rev-list --count HEAD
git log -15 --oneline --decorate
git log --oneline -- public/js/sea.js server/regatta.js scripts/regatta-browser.mjs
git show --stat 03e5533
```

Git 命令需要完整克隆的仓库。源码 ZIP 不含 `.git`，可直接打开上方提交记录链接。查库命令需连接正在演示的本地数据库，不能用本地文件证明远端战绩。在线演示可在打开分享页后通过开发者工具查看同源 `/api/health`、`/api/voyage` 和 `/api/stats` 的响应。

## 本地运行与复验

建议使用 Node.js 22.13 以上的 LTS 版本。以下命令在仓库根目录执行。使用本地测试文件可以让演示记录和正式战绩分开。若已配置了外部数据库，`DATABASE_URL` 或 `BURGERIA_DB_URL` 优先于本地文件。

```powershell
npm ci
npx playwright install chromium
$env:BURGERIA_DB_PATH = "$PWD\data\course-demo.db"
npm start
```

另开一个 PowerShell 终端，进入同一目录，指定同一个文件。浏览器测试会自动操作该测试服务并写入示例战绩。

```powershell
$env:BURGERIA_DB_PATH = "$PWD\data\course-demo.db"
npm run check
npm run test:voyage
npm run test:sea
npm run test:service
npm run test:line
npm run test:pass
npm run test:flame
npm run test:3d
npm run test:duel
npm run test:friends
npm run test:regatta
npm run test:race
npm run test:storage
npm run db:inspect
```

- `test:sea` 分别在 WebGL 2 和手绘模式下推进游戏时钟、逐关操作，检查 15 星、涂装、重玩和竖屏交互。
- `test:race` 使用两个独立 Chromium 会话按正常速度跑完整场比赛，检查双端比分、入库次数和开赛前退赛。手机画面由浏览器视口及触控模拟产生。
- `test:storage` 默认使用临时 SQLite 旧库验证补列和读写。[GitHub Actions 的 mysql 作业](https://github.com/2727world/burgeria/actions) 使用独立的 MySQL 8.4 服务跑同一个测试。要在自己的服务器切换 MySQL，请先建库，在 `npm ci` 后运行 `npm run db:mysql` 安装可选驱动，按 [README 的数据库章节](../README.md#用别的数据库跑) 设置连接串。
- 通过 `/api/health` 的 `db` 字段核对当前环境。线上默认配置和免安装包使用 SQLite。MySQL 测试库独立，切换数据库不会自动搬迁已有数据。

## 数据与公平性边界

浏览器按站点保存经营中途进度、练习最佳、航线解锁、涂装与个人最佳航迹。排行榜用昵称聚合，同名会合并。单人快送提交输入时序，服务器重演后计分。双人快送由服务器实时模拟两艘船，厨房对战由客户端上报出餐进度、服务器判胜。回放校验可以拒绝无效轨迹或客户端自填分数，但无法识别所有自动化操作。

详细实现见 [渲染流程](SHADERS.md)、[系统架构](ARCHITECTURE.md) 和 [素材说明](ASSETS.md)。
