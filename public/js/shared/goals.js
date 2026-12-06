/**
 * 每日目标与破产判定（纯逻辑，前后端与 Node 测试共用）
 *
 * 经营层已经有了采购、工资、房租这些「每天都要往外掏钱」的支出，
 * 但光有支出没有后果，亏钱不过是个数字。这个文件补上另一半：
 *
 *   1. 每天开局抽 2 个目标 → 达成给奖金与声望，没达成扣声望；
 *   2. 打烊结算后检查现金与声望 → 见底就真倒闭，不是为了吓唬人。
 *
 * 所有阈值都以「当天要出几单」为基准算，所以第 1 天是 4 单的小目标，
 * 第 9 天是 12 单的大目标，不会出现第 1 天就要 ¥500 营业额这种荒唐考核。
 */

/* ------------------------------------------------------------------ 目标池 */

/**
 * 目标定义。
 * - `target(ctx)` 算今日门槛，ctx = { day, orders }
 * - `actual(stats)` 从当天统计里取实际值
 * - `fmt(a, t)` 给界面用的一行进度文案
 */
export const GOAL_DEFS = [
  {
    id: 'revenue',
    icon: '💰',
    name: '营业额',
    hard: true,
    target: ({ day, orders }) => Math.round((orders * (25 + day * 1.4)) / 5) * 5,
    actual: (s) => s.revenue || 0,
    fmt: (a, t) => `¥${Math.round(a)} / ¥${t}`,
  },
  {
    id: 'avg',
    icon: '⭐',
    name: '平均分',
    hard: true,
    target: ({ day }) => Math.min(84, 70 + day),
    /** accuracy 是 0~1，这里换成百分制并保留一位小数（舍入交给 checkGoals 统一做） */
    actual: (s) => (s.avg || 0) * 100,
    fmt: (a, t) => `${Math.round(a)} / ${t} 分`,
  },
  {
    id: 'combo',
    icon: '🔥',
    name: '连击',
    target: ({ day }) => Math.min(6, 2 + Math.ceil(day / 2)),
    actual: (s) => s.bestCombo || 0,
    fmt: (a, t) => `最高 x${a} / x${t}`,
  },
  {
    id: 'turnover',
    icon: '🍽️',
    name: '翻台',
    fromDay: 3,
    target: ({ day }) => Math.min(4, 1 + Math.floor(day / 2)),
    actual: (s) => s.turnovers || 0,
    fmt: (a, t) => `${a} / ${t} 次`,
  },
  {
    id: 'nowalk',
    icon: '🚶',
    name: '零流失',
    target: () => 0,
    actual: (s) => s.lost || 0,
    /** 流失是「越少越好」，判定方向要反过来 */
    reverse: true,
    fmt: (a) => (a === 0 ? '没有客人走人' : `${a} 位客人走了`),
  },
];

export const GOAL_BY_ID = Object.fromEntries(GOAL_DEFS.map((g) => [g.id, g]));

/* -------------------------------------------------------------- 抽取今日目标 */

/** 每天固定抽几个目标 */
export const GOALS_PER_DAY = 2;

/**
 * 抽当天的目标。必然包含一个「硬指标」（营业额或平均分），
 * 再从剩下的里随机补一个，保证每天既有主心骨又有变化。
 *
 * @param {number} day 第几天
 * @param {() => number} rng 可注入的 PRNG（测试里传固定种子）
 * @param {{ orders?: number }} [opts] 当天预期单数，默认按天数推
 */
export function makeDayGoals(day, rng = Math.random, { orders } = {}) {
  const d = Math.max(1, Math.round(day));
  const dailyOrders = orders ?? Math.min(12, Math.max(4, 3 + d));
  const ctx = { day: d, orders: dailyOrders };

  // 当天可用的池子：带 fromDay 的要到天数才出现
  const pool = GOAL_DEFS.filter((g) => (g.fromDay ?? 1) <= d);

  // ① 主目标：从硬指标里挑一个
  const hard = pool.filter((g) => g.hard);
  const picked = [hard[Math.floor(rng() * hard.length) % hard.length]];

  // ② 副目标：从剩下的**软指标**里洗牌取第一个。
  //    硬指标只放一个，否则一天两个「营业额+平均分」会变成纯考核、没有变化感。
  const rest = pool
    .filter((g) => !g.hard && !picked.includes(g))
    .map((g) => ({ g, k: rng() }))
    .sort((a, b) => a.k - b.k);
  if (rest.length) picked.push(rest[0].g);

  return picked.slice(0, GOALS_PER_DAY).map((g) => ({
    id: g.id,
    icon: g.icon,
    name: g.name,
    reverse: !!g.reverse,
    target: g.target(ctx),
    done: false,
    actual: 0,
  }));
}

/* ---------------------------------------------------------------- 判定与结算 */

/** 从 game.summary() 里取出判定需要的字段 */
export function goalStats(summary = {}) {
  return {
    revenue: summary.revenue ?? summary.finance?.revenue ?? 0,
    avg: summary.accuracy ?? 0,
    bestCombo: summary.bestCombo ?? 0,
    turnovers: summary.turnovers ?? 0,
    lost: summary.lost ?? 0,
    served: summary.served ?? 0,
  };
}

/**
 * 逐条判定，把实际值与达成状态写回目标副本。
 * 返回新数组，不改入参（测试与存档都希望它是纯函数）。
 */
export function checkGoals(goals = [], stats = {}) {
  return goals.map((g) => {
    const def = GOAL_BY_ID[g.id];
    if (!def) return { ...g, done: false, actual: 0, text: '', ratio: 0 };
    const actual = Math.round(def.actual(stats) * 10) / 10;
    const done = def.reverse ? actual <= g.target : actual >= g.target;
    // ratio 给 HUD 挑「最接近完成的那一条」用，也给进度条当百分比
    const ratio = def.reverse
      ? (actual <= g.target ? 1 : Math.max(0, 1 - actual / Math.max(1, g.target + 1)))
      : Math.min(1, actual / Math.max(1, g.target));
    return {
      ...g,
      actual,
      done,
      ratio: Math.round(ratio * 100) / 100,
      text: def.fmt(actual, g.target),
    };
  });
}

/**
 * 结算奖金与声望。
 * - 单个达成：现金 + 声望
 * - 全部达成：额外一笔「全勤奖」+ 声望
 * - 有目标没达成：声望扣一点（不扣钱，别在亏钱的时候再补一刀）
 */
export function goalPayout(checked = [], day = 1) {
  const d = Math.max(1, Math.round(day));
  // 门槛随天数涨，奖金也要涨，但得封顶 —— 否则第 30 天光奖金就能抵消一整天的开销，
  // 经营压力会凭空消失
  const per = Math.min(70, 18 + d * 5);
  const bonus = Math.min(100, 25 + d * 7);
  const hit = checked.filter((g) => g.done).length;
  const missed = checked.length - hit;

  const cash = hit * per + (checked.length > 0 && missed === 0 ? bonus : 0);
  const rep = hit * 1 + (checked.length > 0 && missed === 0 ? 3 : 0) - missed * 2;
  const allDone = checked.length > 0 && missed === 0;

  return {
    cash: Math.round(cash),
    rep,                       // 可能为负，调用方自己 clamp
    hit,
    missed,
    allDone,
    bonus: allDone ? bonus : 0,
    per,
    text: allDone
      ? `今日目标全达成 · 奖金 ¥${Math.round(cash)}`
      : hit > 0
        ? `完成 ${hit}/${checked.length} 个目标 · 奖金 ¥${Math.round(cash)}`
        : '今天一个目标都没达成',
  };
}

/* ------------------------------------------------------------------ 破产判定 */

/**
 * 打烊结算之后看一眼账本：还开得下去吗？
 * 返回 { bankrupt, title, detail }，没倒闭时 bankrupt 为 false。
 */
export function assessBusiness({ money = 0, rep = 72 } = {}) {
  if (money < 0) {
    const owed = Math.abs(Math.round(money));
    return {
      bankrupt: true,
      reason: 'cash',
      title: '资金链断裂',
      detail: `账上倒欠 ¥${owed}，明天的房租和工资都付不出来。`,
    };
  }
  if (rep <= 0) {
    return {
      bankrupt: true,
      reason: 'rep',
      title: '口碑崩盘',
      detail: '声望跌到 0，门口的队伍散了，再没有客人愿意进来。',
    };
  }
  return { bankrupt: false, reason: null, title: '', detail: '' };
}

/**
 * 危险程度，给 HUD 上色用：
 * - safe：宽裕
 * - tight：钱快见底，还能撑
 * - danger：这一两天就要出事，界面要闪红
 */
export function warnLevel({ money = 0, rep = 72, day = 1 } = {}) {
  const rent = 12 + (Math.max(1, day) - 1) * 3;
  if (money < 0 || rep <= 0) return 'danger';
  // danger：房租一扣就要见底（留 10 块缓冲，别把「刚好够交房租」也判成死刑）
  if (money < rent + 10 || rep < 25) return 'danger';
  if (money < rent * 2 + 40 || rep < 45) return 'tight';
  return 'safe';
}
