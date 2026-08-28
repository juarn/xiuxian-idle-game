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
  fabao: [], linggen: 0, pending: [],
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
