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

// ===== UI 集成回归（秒制时钟 / 离线补偿 / 形状校验 / tick 容错）=====
// 这些测试把 game-ui 块放进与 game-logic 相同的 vm 沙箱，用桩驱动真实 boot/tick/render 路径。
// 此前 UI 秒/毫秒时钟 bug 只能靠真机 interval 循环暴露（Task 9 冒烟测试从未跑过循环），
// 这里用可控 Date.now() + setInterval 捕获让回归可复现。
const SAVE_KEY_UI = 'xiuxian-save'; // Game.SAVE_KEY（定义在逻辑层沙箱内）

function makeElStub() {
  const classList = {
    _set: new Set(),
    add(c) { this._set.add(c); },
    remove(c) { this._set.delete(c); },
    toggle(c, force) {
      const on = force === undefined ? !this._set.has(c) : !!force;
      if (on) this._set.add(c); else this._set.delete(c);
      return on;
    },
    contains(c) { return this._set.has(c); },
    has(c) { return this._set.has(c); },
  };
  const el = {
    id: '', textContent: '', className: '', style: {}, onclick: null,
    childNodes: [], firstChild: null, lastChild: null,
    scrollTop: 0, scrollHeight: 0, _innerHTML: '',
    classList, attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; },
    // 事件监听桩：future 突破仪式点击等测试不因缺少 addEventListener 而抛错
    addEventListener() {}, removeEventListener() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this.childNodes = []; this.firstChild = null; this.lastChild = null; },
    appendChild(c) { this.childNodes.push(c); this.firstChild = this.childNodes[0] || null; this.lastChild = c; return c; },
    removeChild(c) {
      const i = this.childNodes.indexOf(c);
      if (i >= 0) this.childNodes.splice(i, 1);
      this.firstChild = this.childNodes[0] || null;
      this.lastChild = this.childNodes[this.childNodes.length - 1] || null;
      return c;
    },
  };
  return el;
}

// 提取 game-logic + game-ui 两个块到同一沙箱；boot() 在调用捕获的 DOMContentLoaded 回调时执行
function loadUI(opts = {}) {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const logicM = html.match(/<script id="game-logic">([\s\S]*?)<\/script>/);
  const uiM = html.match(/<script id="game-ui">([\s\S]*?)<\/script>/);
  if (!logicM || !uiM) throw new Error('game-logic/game-ui script block not found');

  const state = { fakeNow: opts.now || 0, tickCb: null, domReady: null, pagehide: null, errors: [] };
  const elements = new Map();
  const getEl = id => {
    if (!elements.has(id)) elements.set(id, makeElStub());
    return elements.get(id);
  };

  const storage = (() => {
    const m = new Map(Object.entries(opts.preload || {}));
    return {
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { m.set(k, String(v)); },
      removeItem: k => { m.delete(k); },
    };
  })();

  // Math 的方法是非枚举属性，不能 {...Math} 展开复制；用原型链委托保留全部方法，
  // 只覆盖 random 以便确定性回放
  const math = Object.create(Math);
  math.random = () => (opts.rng ? opts.rng() : 0.5);

  const sandbox = {
    window: { addEventListener: (ev, cb) => { if (ev === 'pagehide') state.pagehide = cb; } },
    Date: { now: () => state.fakeNow },
    document: {
      getElementById: getEl,
      createElement: () => makeElStub(),
      createTextNode: t => ({ nodeType: 3, textContent: String(t) }),
      addEventListener: (ev, cb) => { if (ev === 'DOMContentLoaded') state.domReady = cb; },
    },
    localStorage: storage,
    setInterval: fn => { state.tickCb = fn; return 1; },
    clearInterval: () => {},
    console: { error: (...a) => state.errors.push(a), log: () => {}, warn: () => {} },
    Math: math,
  };
  vm.createContext(sandbox);
  vm.runInContext(logicM[1], sandbox);
  sandbox.Game = sandbox.window.Game; // UI 块以裸标识符引用 Game
  vm.runInContext(uiM[1], sandbox);

  return {
    Game: sandbox.window.Game,
    boot: () => state.domReady(),
    tick: () => state.tickCb(),
    setNow: t => { state.fakeNow = t; },
    pagehide: () => state.pagehide(),
    storage, elements, state,
  };
}

test('UI 回归：秒制时钟 2 tick 走正常分支（非离线）', () => {
  const ui = loadUI();
  ui.boot();                    // fakeNow=0 → newState(lastTick=0, lastBattle=0)
  ui.setNow(1000); ui.tick();   // advance(s, 1)：dt=1 → 正常分支
  ui.setNow(2000); ui.tick();   // advance(s, 2)
  const st = ui.Game.debug.state();
  // 修复前：dt≈1000>60 恒离线 → xiuwei 8000/16000、lifespan 800（坐化）、闭关归来刷屏
  assert.equal(st.xiuwei, 20);      // 2s × 10/s（T1 时 now−lastBattle=1<5 无战斗）
  assert.equal(st.lifespan, 1798);  // 1800 − 2，远高于离线分支的 800
  assert.ok(st.logs.every(l => !l.text.includes('闭关归来')));
});

test('UI 回归：第 5 秒战斗触发并弹出突破抉择', () => {
  const ui = loadUI();
  ui.boot();
  for (let t = 1; t <= 5; t++) { ui.setNow(t * 1000); ui.tick(); }
  const st = ui.Game.debug.state();
  assert.equal(st.xiuwei, 100);      // 5×10 + 战斗胜利 50
  assert.equal(st.lifespan, 1793);   // 1800 − 5 − 2
  assert.ok(st.pending.some(p => p.type === 'breakthrough'));
  assert.ok(st.logs.some(l => l.text.includes('斩妖')));
  assert.ok(st.logs.some(l => l.text.includes('修为圆满')));
});

test('UI 回归：10 tick 完整循环（战斗 / 突破可推进 / 寿元 ~1/s）', () => {
  // 确定性回放（Math.random=0.5）的已实测轨迹（见 final-fix-report）：
  //   T5 战斗胜利（now−lastBattle=5≥5）→ xiuwei 100 ≥ gate(0)=50 → 突破挂起
  //   T5 点击 → realmIdx 1（lastBattle 重置为 5）
  //   T6 修为 110 ≥ gate(1)=100 → 突破挂起 → 点击 → realmIdx 2（lastBattle=6）
  //   T7-T10 修为 < gate(2)=200，无战斗（T10 距 lastBattle=6 仅 4s）
  //   下一次战斗应在 T11（11−6=5）
  const ui = loadUI();
  ui.boot();
  for (let t = 1; t <= 10; t++) {
    ui.setNow(t * 1000);
    ui.tick();
    const st = ui.Game.debug.state();
    const pend = st.pending.find(p => p.type === 'breakthrough');
    if (pend) { // 模拟点击第一张突破卡（游戏唯一的交互循环）
      const card = ui.elements.get('choices').childNodes[0];
      assert.ok(card && typeof card.onclick === 'function');
      card.onclick();
    }
  }
  const st = ui.Game.debug.state();
  assert.equal(st.xiuwei, 150);    // 10×10 + 1×50（T5 一场战斗）
  assert.equal(st.lifespan, 1668); // 1800 − 10×1 − 1×2 − 2×60
  assert.equal(st.realmIdx, 2);    // 突破 2 次（T5、T6）
  assert.equal(st.gongfa.jian + st.gongfa.ti + st.gongfa.dan + st.gongfa.zhen, 2);
  assert.equal(st.world, 1);       // 未误触发轮回
  assert.equal(st.logs.filter(l => l.text.includes('斩妖')).length, 1); // T5
  assert.ok(st.logs.every(l => !l.text.includes('闭关归来')));
});

test('UI 回归：重开保留 lastTick，120s 离线补偿生效', () => {
  const preload = {};
  preload[SAVE_KEY_UI] = JSON.stringify({
    world: 1, dao: 0, realmIdx: 0, xiuwei: 0, lifespan: 1800, hp: 100,
    gongfa: { jian: 0, ti: 0, dan: 0, zhen: 0 }, fabao: [], linggen: 0,
    pending: [], lastTick: -120, // 关闭 2 分钟前
  });
  const ui = loadUI({ preload });
  ui.boot(); // fakeNow=0 → 离线 120s
  const st = ui.Game.debug.state();
  assert.equal(st.xiuwei, 120 * 10 * 0.8); // 960
  assert.ok(st.logs.some(l => l.text.includes('闭关归来')));
  assert.equal(st.lifespan, 1800 - 120);   // 未坐化
});

test('UI 回归：gongfa:null 坏形状存档可加载，tick 不抛异常', () => {
  const preload = {};
  preload[SAVE_KEY_UI] = JSON.stringify({ world: 1, realmIdx: 0, gongfa: null });
  const ui = loadUI({ preload });
  assert.doesNotThrow(() => ui.boot());
  const st = ui.Game.debug.state();
  assert.equal(st.gongfa.jian, 0); // 白名单：坏形状落到新档默认值
  ui.setNow(1000);
  assert.doesNotThrow(() => ui.tick());
  assert.equal(ui.Game.debug.state().xiuwei, 10);
});

test('UI 回归：tick 内 render 异常被捕获，循环不中断（规格 §6）', () => {
  const ui = loadUI();
  ui.boot();
  // 绕过白名单直接注入会让 render 抛错的状态（突破选项为 null）
  ui.Game.debug.state().pending.push({ type: 'breakthrough', options: [null] });
  ui.setNow(1000);
  assert.doesNotThrow(() => ui.tick());
  assert.ok(ui.state.errors.length >= 1, 'console.error 应被记录');
  ui.setNow(2000);
  assert.doesNotThrow(() => ui.tick()); // 循环继续
  assert.ok(ui.state.errors.length >= 2);
});

// ===== 读档白名单（形状校验）逻辑层测试 =====
test('读档白名单：gongfa 坏形状 → 默认值', () => {
  const Game = loadGame();
  const st = fakeStorage();
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 1, realmIdx: 0, gongfa: null }));
  const loaded = Game.load(st, 5000);
  assert.equal(loaded.gongfa.jian, 0);
  st.setItem(Game.SAVE_KEY, JSON.stringify({
    world: 1, realmIdx: 0, gongfa: { jian: 'x', ti: 3, dan: {}, zhen: 0 },
  }));
  const loaded2 = Game.load(st, 5000);
  assert.equal(loaded2.gongfa.ti, 3);
  assert.equal(loaded2.gongfa.jian, 0);
  assert.equal(loaded2.gongfa.dan, 0);
});

test('读档白名单：lastTick 保留，非法时回退 now', () => {
  const Game = loadGame();
  const st = fakeStorage();
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 1, realmIdx: 0, lastTick: 1000 }));
  assert.equal(Game.load(st, 5000).lastTick, 1000); // 修复前：恒被 load 重置为 5000
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 1, realmIdx: 0, lastTick: 'bad' }));
  assert.equal(Game.load(st, 5000).lastTick, 5000);
});

test('读档白名单：realmIdx 越界收敛 [0,26]，world 保留', () => {
  const Game = loadGame();
  const st = fakeStorage();
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 1, realmIdx: 999 }));
  assert.equal(Game.load(st, 5000).realmIdx, 26);
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 1, realmIdx: -3 }));
  assert.equal(Game.load(st, 5000).realmIdx, 0);
  st.setItem(Game.SAVE_KEY, JSON.stringify({ world: 7, realmIdx: 0 }));
  assert.equal(Game.load(st, 5000).world, 7);
});

test('读档白名单：prevGongfa/prevXiuwei 跨重开保留', () => {
  const Game = loadGame();
  const st = fakeStorage();
  st.setItem(Game.SAVE_KEY, JSON.stringify({
    world: 1, realmIdx: 0,
    prevGongfa: { jian: 2, ti: 1, dan: 0, zhen: 0 }, prevXiuwei: 9999,
  }));
  const loaded = Game.load(st, 5000);
  assert.equal(loaded.prevGongfa.jian, 2);
  assert.equal(loaded.prevGongfa.ti, 1);
  assert.equal(loaded.prevXiuwei, 9999);
});

test('遗泽：衣钵相传在无前世功法时不崩溃、不改状态', () => {
  const Game = loadGame();
  const s = S(); // 无 prevGongfa
  assert.doesNotThrow(() => Game.applyYize(s, { key: 'yibo', name: '衣钵相传' }, () => 0, 1000));
  assert.equal(s.gongfa.jian + s.gongfa.ti + s.gongfa.dan + s.gongfa.zhen, 0);
});

// ===== 观景模式测试 =====
// 注：fs/vm/path 与 HTML_PATH 已在文件顶部定义，此处复用，不重复 require。
// Task 2 引擎（ensureCanvas/draw）需要真实 2d 上下文与 canvas 元素的桩：
// 沙箱若不提供 setTransform/setAttribute/getContext/body.appendChild 等，
// setScenic(true) 会在 ensureCanvas 处抛错，故抽出共享桩（测试侧适配，生产代码不变）。
function makeCtxStub() {
  return {
    clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc() {}, fill() {}, stroke() {}, closePath() {}, quadraticCurveTo() {},
    save() {}, restore() {}, setTransform() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
}
function makeCanvasStub(ctxStub) {
  return {
    style: {}, classList: { add() {}, remove() {} },
    appendChild() {}, addEventListener() {}, remove() {},
    setAttribute() {}, getContext() { return ctxStub; },
  };
}

function loadScenic(extra = {}) {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = html.match(/<script id="game-scenic">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('game-scenic script block not found');
  const ctxStub = makeCtxStub();
  const raf = { cb: null, id: 0, cancelled: [] };
  const sandbox = {
    window: Object.assign({
      innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
      addEventListener() {},
    }, extra.window || {}),
    document: Object.assign({
      hidden: false,
      addEventListener() {}, removeEventListener() {},
      body: { classList: { toggle() {}, add() {}, remove() {} }, appendChild() {} },
      createElement() { return makeCanvasStub(ctxStub); },
    }, extra.document || {}),
    requestAnimationFrame(fn) { raf.cb = fn; return ++raf.id; },
    cancelAnimationFrame(id) { raf.cancelled.push(id); },
    // Task 3：spawnFloat 用 setTimeout 做 1400ms 自移除（浏览器行为），vm 沙箱默认无定时器；
    // 桩为 noop（飘字测试只断言创建计数，不驱动动画移除）。
    setTimeout: () => {},
    Math, Date, JSON, console,
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.requestAnimationFrame = sandbox.requestAnimationFrame;
  sandbox.window.cancelAnimationFrame = sandbox.cancelAnimationFrame;
  vm.createContext(sandbox);
  vm.runInContext(m[1], sandbox);
  return { Scenic: sandbox.window.Scenic, raf, sandbox };
}

test('观景骨架：attach/setScenic/isScenic 存在且可切换', () => {
  const { Scenic } = loadScenic();
  const deps = { getState: () => ({}), body: { classList: { add() {}, remove() {}, toggle() {} } }, logWrap: {} };
  Scenic.attach(deps);
  assert.equal(Scenic.isScenic(), false);
  Scenic.setScenic(true);
  assert.equal(Scenic.isScenic(), true);
  Scenic.setScenic(false);
  assert.equal(Scenic.isScenic(), false);
});

test('观景背景：setScenic(true) 调度 rAF，false 取消', () => {
  const { Scenic, raf } = loadScenic();
  Scenic.attach({ getState: () => ({ realmIdx: 3 }), body: {}, logWrap: {} });
  Scenic.setScenic(true);
  assert.equal(typeof raf.cb, 'function', '进入观景应调度 rAF');
  raf.cb(null); // 模拟一帧
  assert.ok(raf.id >= 2, '帧回调应继续调度');
  Scenic.setScenic(false);
  assert.ok(raf.cancelled.length >= 1, '退出观景应取消 rAF');
});

test('观景主题色：9 境界各一，随境界索引变化', () => {
  const { Scenic } = loadScenic();
  assert.equal(Scenic.THEME.length, 9);
  assert.equal(Scenic.THEME[0].c.length, 7);
  assert.notEqual(Scenic.THEME[3].c, Scenic.THEME[4].c);
  const s = Scenic.themeFor(7);
  assert.equal(s, Scenic.THEME[2].c); // realmIdx 7 → 金丹(6~8)
});

test('观景背景：绘制不抛错（ctx stub）', () => {
  const { Scenic } = loadScenic();
  Scenic.attach({ getState: () => ({ realmIdx: 0 }), body: {}, logWrap: {} });
  Scenic.setScenic(true);
  // 直接调帧绘制函数，不得抛错
  assert.doesNotThrow(() => Scenic.debugFrame(null));
  Scenic.setScenic(false);
});

// ===== 观景 UI 接线回归（「观」按钮委托点击修复）=====
// 把 game-logic + game-scenic + game-ui 三块放入同一沙箱，用可捕获 click 监听的元素桩
// 驱动真实 boot/tick 路径。回归对象：旧实现把 onclick 一次性 attach 到 #scenic-btn，
// 而 initScenic() 在首次 render() 之前执行（元素尚未渲染）→ 监听被 if(btn) 守卫静默跳过；
// 且 render() 每 tick 重建 status.innerHTML 会替换按钮元素 → 即使挂上也 1 秒内失效。
function makeClickableElStub() {
  const el = makeElStub();
  el.listeners = { click: null };
  el.addEventListener = (ev, cb) => { if (ev === 'click') el.listeners.click = cb; };
  return el;
}

function loadScenicUI(opts = {}) {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const logicM = html.match(/<script id="game-logic">([\s\S]*?)<\/script>/);
  const scenicM = html.match(/<script id="game-scenic">([\s\S]*?)<\/script>/);
  const uiM = html.match(/<script id="game-ui">([\s\S]*?)<\/script>/);
  if (!logicM || !scenicM || !uiM) throw new Error('game-logic/game-scenic/game-ui script block not found');

  const state = { fakeNow: 0, tickCb: null, domReady: null, pagehide: null, keydown: null, errors: [] };
  const elements = new Map();
  const getEl = id => {
    if (!elements.has(id)) elements.set(id, makeClickableElStub());
    return elements.get(id);
  };
  const bodyClassList = {
    _set: new Set(),
    add(c) { this._set.add(c); },
    remove(c) { this._set.delete(c); },
    toggle(c, force) {
      const on = force === undefined ? !this._set.has(c) : !!force;
      if (on) this._set.add(c); else this._set.delete(c);
      return on;
    },
    has(c) { return this._set.has(c); },
  };
  const storage = (() => {
    const m = new Map();
    return {
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { m.set(k, String(v)); },
      removeItem: k => { m.delete(k); },
    };
  })();
  const math = Object.create(Math);
  math.random = () => (opts.rng ? opts.rng() : 0.5);

  const scenicCtxStub = makeCtxStub();
  const sandbox = {
    window: {
      addEventListener: (ev, cb) => { if (ev === 'pagehide') state.pagehide = cb; if (ev === 'keydown') state.keydown = cb; },
      innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    },
    Date: { now: () => state.fakeNow },
    document: {
      getElementById: getEl,
      createElement: () => { const el = makeElStub(); el.getContext = () => scenicCtxStub; return el; },
      createTextNode: t => ({ nodeType: 3, textContent: String(t) }),
      addEventListener: (ev, cb) => { if (ev === 'DOMContentLoaded') state.domReady = cb; },
      body: { classList: bodyClassList, appendChild() {} },
    },
    localStorage: storage,
    setInterval: fn => { state.tickCb = fn; return 1; },
    clearInterval: () => {},
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    // Task 3 修复回归：spawnFloat 的 1400ms 自移除（浏览器行为），vm 沙箱无定时器 → noop 桩
    setTimeout: () => {},
    console: { error: (...a) => state.errors.push(a), log: () => {}, warn: () => {} },
    Math: math,
  };
  vm.createContext(sandbox);
  vm.runInContext(logicM[1], sandbox);
  vm.runInContext(scenicM[1], sandbox); // 先跑 game-scenic：boot 时 window.Scenic 已存在
  sandbox.Game = sandbox.window.Game;   // UI 块以裸标识符引用 Game
  vm.runInContext(uiM[1], sandbox);

  return {
    Game: sandbox.window.Game,
    boot: () => state.domReady(),
    tick: () => state.tickCb(),
    setNow: t => { state.fakeNow = t; },
    bodyClassList, elements, state,
  };
}

test('UI 接线：观景按钮委托点击 + tick 重建后仍可切换', () => {
  const ui = loadScenicUI();
  ui.boot();
  // 委托挂在 #status 容器上，不依赖 #scenic-btn 在 initScenic() 执行时已渲染
  const status = ui.elements.get('status');
  assert.ok(typeof status.listeners.click === 'function', 'status 上应有委托 click 监听');

  // 1) Game.__ui.setScenic(true) → body.scenic class 切换
  ui.Game.__ui.setScenic(true);
  assert.equal(ui.bodyClassList.has('scenic'), true);

  // 2) 模拟委托点击 #scenic-btn → isScenic 翻转（false）
  status.listeners.click({ target: { id: 'scenic-btn' } });
  assert.equal(ui.Game.__ui.isScenic(), false);

  // 3) 两次 tick（status.innerHTML 每次重建）后委托仍有效 → 再次点击翻转（true）
  ui.setNow(1000); ui.tick();
  ui.setNow(2000); ui.tick();
  status.listeners.click({ target: { id: 'scenic-btn' } });
  assert.equal(ui.Game.__ui.isScenic(), true);

  // 非按钮目标点击不误触发
  status.listeners.click({ target: { id: 'log' } });
  assert.equal(ui.Game.__ui.isScenic(), true);

  // 4) Alt+W 快捷键同样可翻转
  ui.state.keydown({ altKey: true, key: 'W', preventDefault() {} });
  assert.equal(ui.Game.__ui.isScenic(), false);
});

// ===== 战斗可视化测试（Task 3）=====
// 注：与 brief 的两处测试侧差异（见 task-3-report.md）：
// 1) 装饰行正则 \S+ → [^，]+：实现按 brief 逐字输出「斩妖·名字 🐺，+50 修为」（名与表情间有空格），
//    \S+ 无法跨空格匹配，[^，]+ 才是「妖兽名+表情」的正确描述；
// 2) 飘字测试依赖 loadScenic() 沙箱补充 setTimeout（vm 沙箱默认无定时器），spawnFloat 的 1400ms 自移除是浏览器行为。
test('妖兽池：9 段 × 3 只，pickBeast 返回本段成员', () => {
  const { Scenic } = loadScenic();
  assert.equal(Scenic.BEASTS.length, 27);
  for (let tier = 0; tier < 9; tier++) {
    for (let i = 0; i < 20; i++) {
      const b = Scenic.pickBeast(tier * 3 + 1);
      const pool = Scenic.BEASTS.slice(tier * 3, tier * 3 + 3);
      assert.ok(pool.some(p => p[0] === b[0] && p[1] === b[1]), '妖兽应属于本段池');
    }
  }
});

test('日志装饰：斩妖/战败行加妖兽名，其他行不动', () => {
  const { Scenic } = loadScenic();
  const win = Scenic.decorateLogLine('斩妖，+50 修为', 0);
  assert.match(win, /^斩妖·[^，]+，\+50 修为$/);
  const lose = Scenic.decorateLogLine('战败，气血受损', 0);
  assert.match(lose, /^战败·[^，]+，气血受损$/);
  assert.equal(Scenic.decorateLogLine('修为圆满，突破在即（炼气·前期）', 0), '修为圆满，突破在即（炼气·前期）');
});

test('战斗飘字：斩妖/战败行触发飘字元素，其他不触发', () => {
  const { Scenic, sandbox } = loadScenic();
  const logWrap = {
    appendChild() {}, removeChild() {}, lastChild: null, childNodes: [], scrollTop: 0, scrollHeight: 0,
  };
  Scenic.attach({ getState: () => ({ realmIdx: 0 }), body: {}, logWrap: logWrap });
  Scenic.ingestLogs(['斩妖，+50 修为'], 0);
  assert.ok(sandbox.__floats >= 1, '应创建飘字');
  const before = sandbox.__floats || 0;
  Scenic.ingestLogs(['修炼中'], 0);
  assert.equal(sandbox.__floats, before, '非战斗行不触发飘字');
});

// ===== 修复回归：观景模式战斗行/飘字不得每 tick 重复（renderedCount 防重放）=====
// 审查发现（Important）：render() 原用 lastText = logBox.lastChild.textContent（观景下为装饰后文本）
// 对比 s.logs 原始文本 → 恒不相等 → 最新战斗行每 tick 通过过滤重复追加、ingestLogs 每 tick 重复飘字；
// 非观景模式同样每 tick 重放全部旧行（60 节点上限掩盖）。修复：renderedCount 游标只渲染新增行。
// 本测试驱动真实 boot/tick/render（rng 固定 0.5 → T5 战斗必胜），统计 #log 子节点验证无重放。
test('UI 回归：观景模式战斗行与飘字每 tick 不重复', () => {
  const ui = loadScenicUI();
  ui.boot();
  ui.Game.__ui.setScenic(true); // 观景：装饰 + 飘字生效
  const logBox = ui.elements.get('log');

  const battleLines = () => logBox.childNodes.filter(c => c.textContent.includes('斩妖'));
  const floats = () => logBox.childNodes.filter(c => typeof c.className === 'string' && c.className.indexOf('bfloat') === 0);

  for (let t = 1; t <= 5; t++) { ui.setNow(t * 1000); ui.tick(); }
  // T5 战斗胜利（rng=0.5 → 妖兽战力=玩家战力 → 胜）→ 斩妖 + 修为圆满两条新行
  assert.equal(battleLines().length, 1, '战斗行应恰好渲染一次');
  assert.match(battleLines()[0].textContent, /^斩妖·/); // 装饰已生效
  assert.equal(battleLines()[0].getAttribute('data-ico'), '⚔️', '战斗行应有 ⚔️ 图标（修复前 data-ico="" + 6px 空余量）');
  assert.equal(floats().length, 1, '战斗飘字应恰好一个');
  assert.equal(floats()[0].textContent, '+50 修为');     // 胜利飘字内容
  assert.equal(logBox.childNodes.filter(c => c.textContent.includes('修为圆满')).length, 1, '非战斗行正常渲染');

  // 再 tick 3 次：不得重复追加/重复飘字（修复前：每 tick +1 斩妖行 +1 飘字）
  for (let t = 6; t <= 8; t++) { ui.setNow(t * 1000); ui.tick(); }
  assert.equal(battleLines().length, 1, '再 tick 后战斗行不得重复');
  assert.equal(floats().length, 1, '再 tick 后飘字不得重复');
  assert.equal(logBox.childNodes.filter(c => c.textContent.includes('修为圆满')).length, 1);
});

test('UI 回归：观景模式战败触发受伤红闪（#status.damaged）', () => {
  // 规格 §4：受伤红闪。rng=0.9 → 妖兽 = 1.16×战力 → 战败 → hp −5%（T5 战斗）
  const ui = loadScenicUI({ rng: () => 0.9 });
  ui.boot();
  ui.Game.__ui.setScenic(true);
  const status = ui.elements.get('status');
  assert.equal(status.classList.contains('damaged'), false, '初始无红闪类');
  for (let t = 1; t <= 5; t++) { ui.setNow(t * 1000); ui.tick(); }
  const st = ui.Game.debug.state();
  assert.equal(st.hp, 95); // 战败：100 − 5%
  assert.equal(st.logs.some(l => l.text.includes('战败')), true);
  assert.equal(status.classList.contains('damaged'), true, '战败 tick 后 #status 应有 damaged 类');
  // 下一 tick 无新伤害 → 不重复触发（重入守卫）
  ui.setNow(6000); ui.tick();
  assert.equal(status.classList.contains('damaged'), true, '类保持到 400ms 定时器移除（沙箱 setTimeout 为 noop）');
});

test('UI 回归：战力数字变化触发脉冲类（pwr-pulse）', () => {
  // 规格 §4：战力数字变化时轻微放大脉冲。突破点击路径不走 tick，由 render 观景分支补检
  const ui = loadScenicUI();
  ui.boot();
  ui.Game.__ui.setScenic(true);
  const status = ui.elements.get('status');
  for (let t = 1; t <= 5; t++) { ui.setNow(t * 1000); ui.tick(); }
  assert.equal(status.innerHTML.indexOf('pwr-pulse'), -1, '战力未变化时无脉冲类');
  const card = ui.elements.get('choices').childNodes[0]; // T5 修为圆满 → 突破挂起
  card.onclick(); // 突破 → realmIdx 0→1 → 战力 10 → 11
  assert.ok(status.innerHTML.indexOf('pwr-pulse') >= 0, '战力变化后 .pwr 应注入 pwr-pulse');
  ui.setNow(6000); ui.tick(); // 下一 tick：脉冲已过 300ms 有效期，不再注入
  assert.equal(status.innerHTML.indexOf('pwr-pulse'), -1, '脉冲 300ms 后应失效');
});

test('UI 回归：非观景模式旧日志不逐 tick 重放（renderedCount 修复附带缺陷）', () => {
  // 审查附带发现：原 lastText 过滤只排除「最后一行」，所有更旧行每 tick 重放（60 节点上限掩盖）；
  // 修复后渲染游标只处理新增行，非观景模式同样生效。
  const ui = loadUI();
  ui.boot();
  const logBox = ui.elements.get('log');
  for (let t = 1; t <= 5; t++) { ui.setNow(t * 1000); ui.tick(); }
  const battleLines = () => logBox.childNodes.filter(c => c.textContent.includes('斩妖'));
  assert.equal(battleLines().length, 1, 'T5 战斗行应恰好渲染一次');
  for (let t = 6; t <= 8; t++) { ui.setNow(t * 1000); ui.tick(); }
  assert.equal(battleLines().length, 1, '再 tick 后不得重放旧行');
});

// ===== 突破仪式与数据可视化（Task 4）=====
test('突破仪式：创建覆盖层并可跳过，自动移除', () => {
  const counts = { celebrations: 0, click: null };
  const { Scenic, sandbox } = loadScenic({
    window: { __scenicHook: (name, val) => { if (name === 'celebration') counts.celebrations = val; if (name === 'celebrationClick') counts.click = val; } },
    document: {
      hidden: false, addEventListener() {}, removeEventListener() {},
      body: { classList: { toggle() {}, add() {}, remove() {} }, appendChild() {}, removeChild() {} },
      createElement() { return { style: {}, classList: { add() {}, remove() {} }, textContent: '', innerHTML: '', appendChild() {}, addEventListener() {}, onclick: null, remove() {}, parentNode: null }; },
    },
  });
  Scenic.attach({ getState: () => ({ realmIdx: 0 }), body: sandbox.document.body, logWrap: {} });
  Scenic.celebrateBreakthrough('金丹·前期');
  assert.equal(counts.celebrations, 1);
  // 跳过：模拟 dismiss
  assert.doesNotThrow(() => counts.click());
});

test('sparkline：采样环形缓冲 240 点，标记输出不抛错', () => {
  const { Scenic } = loadScenic();
  const now = Date.now();
  for (let i = 0; i < 300; i++) Scenic.sample(i * 10, now + i * 5000);
  assert.equal(Scenic.sparkSize(), 240);
  assert.doesNotThrow(() => Scenic.sparkMarkup(now + 300 * 5000));
});

test('寿元环：三档颜色与进度', () => {
  const { Scenic } = loadScenic();
  assert.match(Scenic.donutMarkup(1500, 1800), /#7FA98F/); // >50% 青玉
  assert.match(Scenic.donutMarkup(600, 1800), /#D9A441/);  // 20~50% 金
  assert.match(Scenic.donutMarkup(100, 1800), /#C05A40/);  // <20% 红
  assert.match(Scenic.donutMarkup(1500, 1800), /stroke-dasharray="\d+\.\d+ /);
});

test('战力成长条与日志图标', () => {
  const { Scenic } = loadScenic();
  assert.doesNotThrow(() => Scenic.powerMarkup(100));
  assert.equal(Scenic.LOG_ICON['修炼'], '🌫️');
  assert.equal(Scenic.LOG_ICON['坐化'], '☠️');
  assert.equal(Scenic.LOG_ICON['斩妖'], '⚔️');
  assert.equal(Scenic.LOG_ICON['战败'], '⚔️');
});

test('战力成长条：相对本世最高战力，resetLife 转世清零', () => {
  // 修复前 render 传 peak=xiuwei（量级可达 1e9）→ ref 恒为修为 → 条钉在 2% 地板不再变化；
  // 修复后基准只取本世战力峰值（powerMarkup 单参），转世（s.world 变化）时 game-ui 调 resetLife() 清零。
  const { Scenic } = loadScenic();
  assert.match(Scenic.powerMarkup(100), /width:100%/); // 首个采样即峰值 → 100%
  assert.match(Scenic.powerMarkup(150), /width:100%/); // 新高 → 仍 100%
  assert.match(Scenic.powerMarkup(120), /width:80%/);  // 峰值后回落 → 相对本世最高战力 80%（修复前此态被修为量级压成 2% 地板）
  Scenic.resetLife();                                   // 转世清零
  assert.match(Scenic.powerMarkup(50), /width:100%/);   // 新世首个采样 100%
  assert.match(Scenic.powerMarkup(25), /width:50%/);    // 相对新峰值显示比例
});

test('sparkline：20 分钟窗口裁剪，过期样本被剪掉（不抛错、无 path）', () => {
  // 规格 §6：只显示最近 20 分钟；sparkMarkup 对全过期样本应走空 SVG 早退
  const { Scenic } = loadScenic();
  const now = Date.now();
  for (let i = 0; i < 8; i++) Scenic.sample(i * 10, now - 30 * 60 * 1000 + i * 1000); // 全部落在 30 分钟前
  const markup = Scenic.sparkMarkup(now);
  assert.doesNotThrow(() => markup);
  assert.ok(markup.indexOf('<path') === -1, '空窗口应返回无 path 的空 SVG');
  assert.match(markup, /^<svg/);
});

// ===== 观景音效（Task 5）=====
test('音效：无 AudioContext 环境静默降级', () => {
  const { Scenic } = loadScenic();
  assert.doesNotThrow(() => Scenic.setSound(true));
  assert.equal(Scenic.isSound(), true);
  Scenic.setSound(false);
  assert.equal(Scenic.isSound(), false);
});

test('音效：有 AudioContext stub 时启动/挂起', () => {
  class StubOsc {
    constructor() { this.frequency = { value: 0 }; this.type = ''; this.detune = { value: 0 }; }
    connect() {} start() {} stop() {}
  }
  class StubGain { constructor() { this.gain = { value: 0 }; } connect() {} }
  class StubFilter { constructor() { this.frequency = { value: 0 }; } connect() {} }
  class StubCtx {
    constructor() { this.currentTime = 0; this.destination = {}; this.suspended = false; this.oscs = 0; }
    createOscillator() { this.oscs++; return new StubOsc(); }
    createGain() { return new StubGain(); }
    createBiquadFilter() { return new StubFilter(); }
    suspend() { this.suspended = true; return Promise.resolve(); }
    resume() { this.suspended = false; return Promise.resolve(); }
  }
  const { Scenic } = loadScenic({ window: { AudioContext: StubCtx } });
  Scenic.attach({ getState: () => ({ realmIdx: 0 }), body: {} });
  Scenic.setSound(true);
  assert.ok(Scenic.__audioCtx() instanceof StubCtx, '应创建 AudioContext');
  Scenic.setSound(false);
  assert.equal(Scenic.__audioCtx().suspended, true, '关闭声音应挂起 ctx');
});

// ===== 观景模式集成验收（Task 6）=====
// UI 级冒烟：复用上面的 loadScenicUI()（game-logic + game-scenic + game-ui 三块同沙箱，
// DOM 桩含 canvas/classList/事件委托捕获），等价于 task-6-brief Step 1 的内联 harness——
// brief 的内联沙箱用 __listeners 数组收集事件，loadScenicUI 用 state.domReady/state.keydown
// 单槽捕获（每事件仅注册一个监听），断言目标一致，故不重复第三套近重复 harness。
// 与 brief 的两处测试侧差异：
// 1) brief 尾部 `const tickFns = sandbox.__listeners['keydown']` 为死代码（赋值未使用），
//    其注释「模拟一次 tick」用真实 tick() 实现（观景开启下走完整 render 路径）；
// 2) brief 的 setScenic 断言只查 isScenic()，此处补查 body.scenic class（setScenic 的实际 DOM 效果）。
test('UI 集成冒烟：Game.__ui.setScenic 切换 body.scenic 且不抛错', () => {
  const ui = loadScenicUI();
  // 1) DOMContentLoaded 已注册（boot 经其触发）
  assert.ok(ui.state.domReady, '应注册 DOMContentLoaded');
  // 2) boot 不抛错，Game.__ui.setScenic/isScenic 已暴露
  assert.doesNotThrow(() => ui.boot());
  assert.equal(typeof ui.Game.__ui.setScenic, 'function');
  assert.equal(typeof ui.Game.__ui.isScenic, 'function');
  // 3) 进入观景：不抛错 + isScenic 为真 + body.scenic class 生效
  assert.doesNotThrow(() => ui.Game.__ui.setScenic(true));
  assert.equal(ui.Game.__ui.isScenic(), true);
  assert.equal(ui.bodyClassList.has('scenic'), true);
  // 4) 退出观景：不抛错 + 状态与 class 回退（无残留）
  assert.doesNotThrow(() => ui.Game.__ui.setScenic(false));
  assert.equal(ui.Game.__ui.isScenic(), false);
  assert.equal(ui.bodyClassList.has('scenic'), false);
  // 5) keydown（Alt+W）监听已注册
  assert.equal(typeof ui.state.keydown, 'function', '应注册 keydown 监听');
  // 6) 观景开启下 tick 前进（时间推进）不抛错：走完整 render 路径
  ui.Game.__ui.setScenic(true);
  ui.setNow(1000);
  assert.doesNotThrow(() => ui.tick());
  ui.setNow(2000);
  assert.doesNotThrow(() => ui.tick());
  assert.equal(ui.Game.__ui.isScenic(), true);
  // 7) 全程零 console.error（harness 把 console.error 收集进 state.errors）
  assert.deepEqual(ui.state.errors, []);
});
