/**
 * 每日目标与倒闭判定的单元回归。
 * 纯 Node：node scripts/goals.mjs
 */
import {
  GOAL_DEFS, GOAL_BY_ID, GOALS_PER_DAY, makeDayGoals, checkGoals, goalStats,
  goalPayout, assessBusiness, warnLevel,
} from '../public/js/shared/goals.js';
import { mulberry32 } from '../public/js/shared/recipes.js';
import { dayCosts, rentOf } from '../public/js/shared/business.js';

let pass = 0;
const fails = [];
function ok(cond, label) {
  if (cond) { pass += 1; return; }
  fails.push(label);
  console.error('✗', label);
}
function eq(a, b, label) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${label}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`);
}

/* ---------------- 目标抽取 ---------------- */

const g1 = makeDayGoals(1, mulberry32(1));
eq(g1.length, GOALS_PER_DAY, `每天固定 ${GOALS_PER_DAY} 个目标`);
ok(g1.every((g) => GOAL_BY_ID[g.id]), '抽到的目标 id 都合法');
ok(g1.filter((g) => GOAL_BY_ID[g.id].hard).length === 1, '必含且只含一个硬指标（营业额或平均分）');
ok(new Set(g1.map((g) => g.id)).size === g1.length, '同一天不会抽到重复目标');

// 同一天同种子必须一致（重开游戏不该换个考核标准）
eq(
  makeDayGoals(4, mulberry32(444), { orders: 7 }).map((g) => g.id),
  makeDayGoals(4, mulberry32(444), { orders: 7 }).map((g) => g.id),
  '同一天同种子抽到相同目标',
);

// 翻台从第 3 天才出现：前两天的目标池里不该有它
const early = Array.from({ length: 40 }, (_, i) => makeDayGoals(2, mulberry32(i)));
ok(early.every((gs) => gs.every((g) => g.id !== 'turnover')), '第 2 天不会出现翻台目标');
const later = Array.from({ length: 60 }, (_, i) => makeDayGoals(5, mulberry32(900 + i)));
ok(later.some((gs) => gs.some((g) => g.id === 'turnover')), '第 5 天翻台目标会进池子');

/* ---------------- 阈值随天数与单量变化 ---------------- */

const rev1 = makeDayGoals(1, mulberry32(7), { orders: 4 }).find((g) => g.id === 'revenue');
const rev9 = makeDayGoals(9, mulberry32(7), { orders: 12 }).find((g) => g.id === 'revenue');
if (rev1 && rev9) {
  ok(rev9.target > rev1.target, `营业额门槛随天数上涨（${rev1.target} → ${rev9.target}）`);
  ok(rev1.target <= 130, `第 1 天门槛不至于离谱（¥${rev1.target}）`);
  ok(rev1.target % 5 === 0, '营业额门槛取整到 5 的倍数');
} else {
  // 抽签可能没抽到营业额，单独构造一次
  const ctxOrders = 4;
  const t1 = GOAL_BY_ID.revenue.target({ day: 1, orders: ctxOrders });
  const t9 = GOAL_BY_ID.revenue.target({ day: 9, orders: 12 });
  ok(t9 > t1, '营业额门槛随天数与单量上涨');
  ok(t1 <= 130, '第 1 天营业额门槛合理');
}

const avgDef = GOAL_BY_ID.avg;
ok(avgDef.target({ day: 1 }) < avgDef.target({ day: 20 }), '平均分门槛随天数上升');
ok(avgDef.target({ day: 40 }) <= 84, '平均分门槛有上限，不会要 95 分');

/* ---------------- 判定 ---------------- */

const goals = [
  { id: 'revenue', target: 100 },
  { id: 'nowalk', target: 0, reverse: true },
];

const hitStats = { revenue: 120, lost: 0, avg: 0.8, bestCombo: 3, turnovers: 2 };
const c1 = checkGoals(goals, hitStats);
ok(c1[0].done && c1[1].done, '营业额达标且零流失 → 两个目标都达成');
ok(c1[0].text.includes('120') && c1[0].text.includes('100'), '进度文案带实际值与门槛');
eq(c1[0].ratio, 1, '达标目标的完成度封顶 1');

const missStats = { revenue: 70, lost: 2 };
const c2 = checkGoals(goals, missStats);
ok(!c2[0].done, '营业额不够 → 未达成');
ok(c2[0].ratio > 0.6 && c2[0].ratio < 1, '未达成时完成度在 0~1 之间，给进度条用');
ok(!c2[1].done, '有人走人 → 零流失目标失败');

// 零流失目标方向相反：lost 越少越好，0 才是达成
const c3 = checkGoals([{ id: 'nowalk', target: 0, reverse: true }], { lost: 0 });
ok(c3[0].done, 'lost=0 时零流失目标达成');

// 边界：刚好等于门槛算达成
const c4 = checkGoals([{ id: 'revenue', target: 100 }], { revenue: 100 });
ok(c4[0].done, '刚好达到门槛也算达成');

// 取实际值时的舍入：8.333 分不该显示成 8 分
const c5 = checkGoals([{ id: 'avg', target: 70 }], { avg: 0.7333 });
eq(c5[0].actual, 73.3, '平均分保留一位小数');

/* ---------------- 奖励与惩罚 ---------------- */

const all = checkGoals(
  [{ id: 'revenue', target: 100 }, { id: 'avg', target: 70 }],
  { revenue: 200, avg: 0.9 },
);
const pAll = goalPayout(all, 1);
ok(pAll.allDone, '两个都达成 → allDone');
ok(pAll.hit === 2 && pAll.missed === 0, '统计命中与失手数量');
ok(pAll.cash > 0, '达成有现金奖金');
ok(pAll.bonus > 0, '全达成额外有全勤奖');
ok(pAll.rep > 0, '全达成声望上升');

const none = checkGoals(
  [{ id: 'revenue', target: 999 }, { id: 'avg', target: 99 }],
  { revenue: 10, avg: 0.2 },
);
const pNone = goalPayout(none, 3);
ok(!pNone.allDone && pNone.hit === 0, '一个都没达成');
eq(pNone.cash, 0, '一个都没达成不发奖金');
ok(pNone.rep < 0, '一个都没达成扣声望');

// 奖金随天数增长，但别失控
ok(goalPayout(all, 9).cash > goalPayout(all, 1).cash, '后期目标奖金更高');
ok(goalPayout(all, 30).cash <= 400, '奖金不会无限膨胀');

/* ---------------- 倒闭判定 ---------------- */

ok(!assessBusiness({ money: 50, rep: 70 }).bankrupt, '现金为正、声望正常 → 不倒闭');
ok(assessBusiness({ money: -1, rep: 70 }).reason === 'cash', '现金为负 → 资金链断裂');
ok(assessBusiness({ money: 0, rep: 70 }).bankrupt === false, '现金刚好 0 不算倒闭（还能借一天）');
ok(assessBusiness({ money: 50, rep: 0 }).reason === 'rep', '声望归零 → 口碑崩盘');
ok(assessBusiness({ money: -5, rep: 0 }).reason === 'cash', '同时触发时优先报资金链');
ok(assessBusiness({}).bankrupt === false, '空参数不误判');

// 倒闭原因要能直接展示给玩家
const bk = assessBusiness({ money: -12, rep: 40 });
ok(bk.title && bk.detail, '倒闭结论带标题与描述');
ok(bk.detail.includes('-12') || bk.detail.includes('12'), '描述里带上实际亏空金额');

/* ---------------- 危险程度 ---------------- */

eq(warnLevel({ money: 300, rep: 80, day: 1 }), 'safe', '钱多声望好 → safe');
eq(warnLevel({ money: 30, rep: 80, day: 1 }), 'tight', '刚够交房租 → tight');
eq(warnLevel({ money: 5, rep: 80, day: 1 }), 'danger', '房租都交不起 → danger');
eq(warnLevel({ money: 300, rep: 20, day: 5 }), 'danger', '声望快崩 → danger');
eq(warnLevel({ money: -1, rep: 50, day: 2 }), 'danger', '已经欠钱 → danger');

// 房租随天数上涨，警告线也要跟着涨
const rent9 = rentOf(9);
ok(warnLevel({ money: rent9 + 5, rep: 80, day: 9 }) === 'danger', '第 9 天房租更高，同样的钱就更危险');

/* ---------------- 与财务的衔接 ---------------- */

const fin = dayCosts({ revenue: 200, purchases: 40, wages: 30, rent: 12, bonus: 25 });
eq(fin.bonus, 25, '财报里有目标奖金这一行');
eq(fin.net, 200 + 25 - 82, '净额 = 营业收入 + 目标奖金 - 支出');
eq(fin.out, 82, '奖金不算支出');

// 没有奖金时净额与旧版一致
eq(dayCosts({ revenue: 100, purchases: 30 }).net, 70, '不传 bonus 时净额算法不变');

// 目标统计能从 summary 里拿到值（含 finance.revenue 回退）
const fromSummary = goalStats({ finance: { revenue: 88 }, accuracy: 0.82, lost: 1, turnovers: 3, bestCombo: 5 });
eq(fromSummary.revenue, 88, 'summary 没有 revenue 时回退到 finance.revenue');
eq(fromSummary.avg, 0.82, '平均分从 accuracy 取');
eq(fromSummary.turnovers, 3, '翻台从 summary 取');

console.log(`\n每日目标与倒闭：${pass} 项通过，${fails.length} 项失败`);
if (fails.length) {
  console.error(fails.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
