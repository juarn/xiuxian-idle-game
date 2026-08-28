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
  assert.equal(Game.gate({ ...S(), realmIdx: 1 }), 115);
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
