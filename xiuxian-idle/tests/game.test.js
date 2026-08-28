// xiuxian-idle/tests/game.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const HTML_PATH = path.join(__dirname, '..', 'index.html');

function loadGame() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = html.match(/<script id="game-logic">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('game-logic script block not found');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(m[1], sandbox);
  return sandbox.window.Game;
}

test('逻辑层可提取且导出 Game 对象', () => {
  const Game = loadGame();
  assert.ok(Game && typeof Game === 'object');
});

// ===== 数值函数测试 =====
const S = () => ({
  world: 1, dao: 0, realmIdx: 0, xiuwei: 0,
  lifespan: 1800, hp: 100,
  gongfa: { jian: 0, ti: 0, dan: 0, zhen: 0 },
  fabao: [], linggen: 0, pending: [], logs: [],
});

test('境界名称', () => {
  const Game = loadGame();
  assert.equal(Game.realmLabel(0), '炼气·前期');
  assert.equal(Game.realmLabel(3), '筑基·前期');
  assert.equal(Game.realmLabel(26), '渡劫·后期');
});

test('数字格式化 K/M', () => {
  const Game = loadGame();
  assert.equal(Game.formatNum(999), '999');
  assert.equal(Game.formatNum(1234), '1.2K');
  assert.equal(Game.formatNum(1234567), '1.2M');
});

test('效率与修为速率', () => {
  const Game = loadGame();
  assert.equal(Game.effXiuwei(S()), 10);
  assert.equal(Game.effXiuwei({ ...S(), gongfa: { jian:0, ti:0, dan:0, zhen:1 } }), 12.5);
  assert.equal(Game.effXiuwei({ ...S(), linggen: 2 }), 12);
});

test('战力（含剑修联动与诛仙剑）', () => {
  const Game = loadGame();
  assert.equal(Game.power(S()), 10);
  assert.equal(Game.power({ ...S(), gongfa: { jian:4, ti:0, dan:0, zhen:0 } }), 27);
  assert.equal(Game.power({ ...S(), fabao: ['zhuxian'] }), 20);
});

test('突破门槛（含阵修联动）', () => {
  const Game = loadGame();
  assert.equal(Game.gate(S()), 50);
  assert.equal(Game.gate({ ...S(), realmIdx: 1 }), 100); // gateRate 2.0（Task 10 节奏验收调整）
  assert.equal(Game.gate({ ...S(), gongfa: { jian:0, ti:0, dan:0, zhen:3 } }), 42.5);
});

test('寿元消耗系数（混沌钟/诛仙剑）', () => {
  const Game = loadGame();
  assert.equal(Game.drainFactor(S()), 1);
  assert.equal(Game.drainFactor({ ...S(), fabao: ['huntun'] }), 0.8);
  assert.equal(Game.drainFactor({ ...S(), fabao: ['zhuxian'] }), 1.1);
});

test('寿元上限与血量回复', () => {
  const Game = loadGame();
  assert.equal(Game.maxLifespan({ ...S(), gongfa: { jian:0, ti:1, dan:0, zhen:0 } }), 2250);
  assert.equal(Game.maxHp(S()), 100);
  assert.equal(Game.hpRegen(S()), 1);
  assert.equal(Game.hpRegen({ ...S(), gongfa: { jian:0, ti:0, dan:3, zhen:0 } }), 3.5);
});

// ===== 战斗系统测试 =====
test('妖兽战力随 rng 浮动', () => {
  const Game = loadGame();
  const s = S();
  assert.equal(Game.beastPower(s, () => 0), Game.power(s) * 0.8);
  assert.equal(Game.beastPower(s, () => 0.5), Game.power(s) * 1.0);
  // 浮点注意：0.8+0.4*1 得 1.2000000000000002，与字面量 1.2 不同，期望值按同路径计算
  assert.equal(Game.beastPower(s, () => 1), Game.power(s) * (0.8 + 0.4 * 1));
});

test('战斗胜利：得修为、耗寿元、更新 lastBattle', () => {
  const Game = loadGame();
  const s = S(); const now = 1000;
  const r = Game.battle(s, now, () => 0.2); // 妖兽 = 0.88×战力 → 胜
  assert.equal(r.win, true);
  assert.equal(s.xiuwei, 50);
  assert.equal(s.lifespan, 1798);
  assert.equal(s.lastBattle, now);
});

test('战斗失败：扣血、耗寿元', () => {
  const Game = loadGame();
  const s = S();
  const r = Game.battle(s, 2000, () => 0.9); // 妖兽 = 1.16×战力 → 败
  assert.equal(r.win, false);
  assert.equal(s.hp, 95);
  assert.equal(s.lifespan, 1798);
});

test('太虚镜胜利修为 ×2', () => {
  const Game = loadGame();
  const s = { ...S(), fabao: ['taixu'] };
  Game.battle(s, 1000, () => 0.2);
  assert.equal(s.xiuwei, 100);
});

test('丹修 3 层联动：战败不耗寿元', () => {
  const Game = loadGame();
  const s = { ...S(), gongfa: { jian: 0, ti: 0, dan: 3, zhen: 0 } };
  Game.battle(s, 2000, () => 0.9);
  assert.equal(s.hp, 95);
  assert.equal(s.lifespan, 1800);
});

test('血量 <30% 闭关：无消耗', () => {
  const Game = loadGame();
  const s = { ...S(), hp: 25 };
  const r = Game.battle(s, 1000, () => 0.2);
  assert.equal(r.closed, true);
  assert.equal(s.xiuwei, 0);
  assert.equal(s.lifespan, 1800);
});

// ===== 轮回与遗泽测试 =====
test('坐化转世：道行结算与状态重置', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 5, xiuwei: 9999, gongfa: { jian: 2, ti: 1, dan: 0, zhen: 0 }, fabao: ['taixu'] };
  Game.reincarnate(s, 1000, () => 0.5);
  assert.equal(s.dao, 50);
  assert.equal(s.world, 2);
  assert.equal(s.realmIdx, 0);
  assert.equal(s.xiuwei, 0);
  assert.equal(s.gongfa.jian, 0);
  assert.equal(s.fabao.length, 0);
  assert.equal(s.prevGongfa.jian, 2);
  assert.equal(s.prevXiuwei, 9999);
  assert.ok(s.pending.some(p => p.type === 'yize'));
});

test('遗泽池：无功法时不含衣钵相传', () => {
  const Game = loadGame();
  const s = { ...S(), prevGongfa: { jian: 0, ti: 0, dan: 0, zhen: 0 }, prevXiuwei: 1000 };
  const opts = Game.rollYizeChoices(s);
  assert.ok(opts.some(o => o.key === 'linggen'));
  assert.ok(opts.some(o => o.key === 'suhui'));
  assert.ok(!opts.some(o => o.key === 'yibo'));
});

test('遗泽：先天灵根跨世叠加', () => {
  const Game = loadGame();
  const s = { ...S(), prevGongfa: { jian: 0, ti: 0, dan: 0, zhen: 0 } };
  Game.applyYize(s, { key: 'linggen', name: '先天灵根' }, () => 0, 1000);
  assert.equal(s.linggen, 1);
  assert.ok(!s.pending.some(p => p.type === 'yize'));
});

test('遗泽：衣钵相传随机保留一个功法', () => {
  const Game = loadGame();
  const s = { ...S(), prevGongfa: { jian: 2, ti: 0, dan: 0, zhen: 0 } };
  Game.applyYize(s, { key: 'yibo', name: '衣钵相传' }, () => 0, 1000);
  assert.equal(s.gongfa.jian, 1);
});

test('遗泽：转世宿慧带入 5% 修为', () => {
  const Game = loadGame();
  const s = { ...S(), prevXiuwei: 10000 };
  Game.applyYize(s, { key: 'suhui', name: '转世宿慧' }, () => 0, 1000);
  assert.equal(s.xiuwei, 500);
});

test('autoYize：挂起未决时随机兜底', () => {
  const Game = loadGame();
  const s = { ...S(), pending: [{ type: 'yize', options: [{ key: 'linggen', name: '先天灵根' }] }] };
  Game.autoYize(s, () => 0, 1000);
  assert.equal(s.linggen, 1);
  assert.ok(!s.pending.some(p => p.type === 'yize'));
});

// ===== 突破抉择测试 =====
test('突破抉择池：3 项不重复', () => {
  const Game = loadGame();
  const s = S();
  const opts = Game.rollBreakthroughChoices(s, () => 0.99);
  assert.equal(opts.length, 3);
  assert.equal(new Set(opts.map(o => o.key)).size, 3);
});

test('突破抉择池：法宝按境界解锁且不重复出现', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 3, fabao: ['taixu'] };
  const opts = Game.rollBreakthroughChoices(s, () => 0.99);
  assert.ok(opts.some(o => o.key === 'huntun') === false); // unlock 6 > 3
  assert.ok(!opts.some(o => o.key === 'taixu'));            // 已拥有
  const s2 = { ...S(), realmIdx: 6 };
  // 注：rng=0.99 时 Fisher-Yates 每步都自交换（floor(0.99*(i+1))===i），
  // 池序保持插入序、前 3 全是功法，huntun 永远不出现；改用 0.5 保证 huntun 进入前 3。
  assert.ok(Game.rollBreakthroughChoices(s2, () => 0.5).some(o => o.key === 'huntun'));
});

test('突破：功法叠加与境界推进', () => {
  const Game = loadGame();
  const s = S();
  Game.applyBreakthrough(s, { type: 'gongfa', key: 'jian', name: '剑修' }, () => 0, 1000);
  assert.equal(s.gongfa.jian, 1);
  assert.equal(s.realmIdx, 1);
  assert.equal(s.lifespan, 1740);
  assert.ok(!s.pending.some(p => p.type === 'breakthrough'));
});

test('突破：法宝唯一获取', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 3 };
  Game.applyBreakthrough(s, { type: 'fabao', key: 'taixu', name: '太虚镜' }, () => 0, 1000);
  assert.deepEqual(s.fabao, ['taixu']);
});

test('突破时自动兜底未决遗泽', () => {
  const Game = loadGame();
  const s = { ...S(), pending: [{ type: 'yize', options: [{ key: 'linggen', name: '先天灵根' }] }] };
  Game.applyBreakthrough(s, { type: 'gongfa', key: 'dan', name: '丹修' }, () => 0, 1000);
  assert.equal(s.linggen, 1);
  assert.ok(!s.pending.some(p => p.type === 'yize'));
});

// ===== 离线补偿测试 =====
// 注：游戏时间单位统一为秒（CONFIG.offlineCap = 8*3600），
// 与原计划书 `1000 + 3600 * 1000` 的毫秒写法不同，见任务报告说明。
test('离线补偿：0.8 倍率、8 小时上限', () => {
  const Game = loadGame();
  // 寿元给足（200000s）以避免离线坐化重置修为干扰收益断言；坐化路径由下面第 3 条测试覆盖。
  const s = { ...S(), lastTick: 1000, lifespan: 200000 }; // baseXiuwei 10, gainMult 1
  Game.offlineGain(s, 1000 + 3600, () => 0); // 离线 1 小时
  assert.equal(s.xiuwei, 3600 * 10 * 0.8); // 28800
  const s2 = { ...S(), lastTick: 1000, lifespan: 200000 };
  Game.offlineGain(s2, 1000 + 100000, () => 0); // 远超 8h
  assert.equal(s2.xiuwei, 8 * 3600 * 10 * 0.8); // 230400
});

test('离线补偿：玲珑塔上限翻倍', () => {
  const Game = loadGame();
  const s = { ...S(), fabao: ['linglong'], lastTick: 1000, lifespan: 200000 };
  Game.offlineGain(s, 1000 + 100000, () => 0);
  assert.equal(s.xiuwei, 16 * 3600 * 10 * 0.8);
});

test('离线补偿：寿元照常扣减，耗尽则自动转世', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 3, lastTick: 1000 };
  Game.offlineGain(s, 1000 + 2000, () => 0.5);
  // 注：reincarnate（任务4，未改动）会重置寿元为 CONFIG.lifespan0（1800），
  // 计划书原断言 -200 是「扣减后、转世前」的值，与既有 reincarnate 行为冲突；
  // 寿元耗尽由 reincarnate 被触发证明（world=2 / dao=30 / pending 遗泽）。
  assert.equal(s.lifespan, 1800);
  assert.equal(s.world, 2);
  assert.equal(s.dao, 30);
  assert.ok(s.pending.some(p => p.type === 'yize'));
});

test('离线时长格式化', () => {
  const Game = loadGame();
  assert.equal(Game.formatDur(3720), '1小时2分');
  assert.equal(Game.formatDur(120), '2分钟');
});

// ===== 主循环 advance 测试 =====
test('advance：1 秒修为与寿元推进', () => {
  const Game = loadGame();
  const s = S();
  s.lastTick = 1000;
  Game.advance(s, 1001, () => 0.2);
  assert.equal(s.xiuwei, 10);
  assert.equal(s.lifespan, 1799);
});

test('advance：达到门槛压入突破挂起并冻结（寿元不扣）', () => {
  const Game = loadGame();
  const s = S();
  s.lastTick = 1000;
  s.xiuwei = 49; s.lifespan = 1800;
  Game.advance(s, 1001, () => 0.2); // +10 → 59 ≥ 50
  const pend = s.pending.find(p => p.type === 'breakthrough');
  assert.ok(pend);
  assert.equal(pend.options.length, 3);
  const before = s.lifespan;
  Game.advance(s, 1002, () => 0.2); // 冻结
  assert.equal(s.xiuwei, 59);
  assert.equal(s.lifespan, before);
});

test('advance：寿元耗尽触发轮回', () => {
  const Game = loadGame();
  const s = S();
  s.lastTick = 1000; s.realmIdx = 4; s.lifespan = 1;
  Game.advance(s, 1002, () => 0.2);
  assert.equal(s.world, 2);
  assert.equal(s.dao, 40);
});

test('advance：超长 dt（>60s）走离线补偿', () => {
  const Game = loadGame();
  // 注：游戏时间单位统一为秒（见任务 6 报告），原计划书 `1000 + 3600 * 1000` 为毫秒写法；
  // 且寿元须给足（200000s）以避免离线 1 小时扣减寿元触发坐化（reincarnate 会清零修为）干扰收益断言。
  const s = { ...S(), lifespan: 200000 };
  s.lastTick = 1000;
  const r = Game.advance(s, 1000 + 3600, () => 0.2);
  assert.equal(r.offline, true);
  assert.equal(s.xiuwei, 28800);
});

test('advance：每 5 秒触发一次战斗', () => {
  const Game = loadGame();
  const s = S();
  s.lastTick = 1000; s.lastBattle = 1000;
  Game.advance(s, 1002, () => 0.2); // dt=2，未到 5s
  assert.equal(s.xiuwei, 20);
  Game.advance(s, 1006, () => 0.2); // now-lastBattle=6 ≥ 5 → 战斗
  assert.equal(s.xiuwei, 20 + 40 + 50); // dt=4 修为 40 + 战斗胜利 50
});

// ===== 存档系统测试 =====
const fakeStorage = () => { const m = {}; return {
  getItem: k => (k in m ? m[k] : null),
  setItem: (k, v) => { m[k] = String(v); },
  removeItem: k => { delete m[k]; },
}; };

test('存档读档往返：保留字段、剥离日志', () => {
  const Game = loadGame();
  const st = fakeStorage();
  const s = { ...S(), realmIdx: 7, dao: 123, logs: [{ t: 1, text: 'x' }] };
  Game.save(s, st);
  assert.equal(st.getItem(Game.SAVE_KEY).includes('"logs"'), false);
  const loaded = Game.load(st, 5000);
  assert.equal(loaded.realmIdx, 7);
  assert.equal(loaded.dao, 123);
  // 注：loaded 由 vm 沙箱内的 load() 创建，其 [] 属沙箱 realm；
  // deepStrictEqual 会比对原型，与测试 realm 的 [] 不引用相等，
  // 故用 Array.from 转入测试 realm 后再比对（生产行为符合契约：logs 已清空）。
  assert.deepEqual(Array.from(loaded.logs), []);
  assert.equal(loaded.lastTick, 5000);
});

test('读档：无存档返回 null', () => {
  const Game = loadGame();
  assert.equal(Game.load(fakeStorage(), 1000), null);
});

test('读档：损坏 JSON / 非法形状降级为 null', () => {
  const Game = loadGame();
  const st = fakeStorage();
  st.setItem(Game.SAVE_KEY, '{oops');
  assert.equal(Game.load(st, 1000), null);
  st.setItem(Game.SAVE_KEY, JSON.stringify({ foo: 'bar' }));
  assert.equal(Game.load(st, 1000), null);
});

test('内存存储降级实现', () => {
  const Game = loadGame();
  const st = Game.memoryStorage();
  st.setItem('a', 1);
  assert.equal(st.getItem('a'), '1');
  st.removeItem('a');
  assert.equal(st.getItem('a'), null);
});

// ===== 节奏目标（Task 10 平衡验收）=====
test('节奏目标：前 5 次突破合计 ≤ 3 分钟（效率 10/s 基准）', () => {
  const Game = loadGame();
  // 保守估算：仅挂机修为（无战斗加成），每次突破后效率按 0.25×阵修/次上限估计
  const t = n => Game.CONFIG.gateBase * Math.pow(Game.CONFIG.gateRate, n) / Game.CONFIG.baseXiuwei;
  const sum = [0, 1, 2, 3, 4].map(t).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 180, '前5次突破合计秒数超限: ' + sum);
});
