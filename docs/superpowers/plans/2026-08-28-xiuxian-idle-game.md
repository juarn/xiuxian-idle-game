# 修仙轮回摸鱼挂机 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用单文件 HTML 实现一个"修仙轮回 + 放置挂机 + 里程碑抉择"的摸鱼小游戏。

**Architecture:** 交付物是 `xiuxian-idle/index.html`，内含两个 script 块：`<script id="game-logic">`（纯逻辑，零 DOM，可被 Node 测试提取运行）与 `<script id="game-ui">`（DOM 渲染与启动）。逻辑层全部为操作单一 `GameState` 对象的纯函数，时间通过参数注入（`now`），随机通过 `rng` 注入（默认 `Math.random`），因此可用 Node 内置测试运行器对核心循环做 TDD。存档用 localStorage（可注入 storage 对象以便测试）。

**Tech Stack:** 原生 JS（ES2020+）+ 原生 CSS，零外部依赖；测试用 Node 20 内置 `node --test` + `vm`（从 index.html 提取 game-logic 块运行）。

## Global Constraints

- 交付物是**单个** `index.html`（`xiuxian-idle/index.html`），`file://` 双击即开，零依赖零构建
- 界面风格：深色极简仪表盘，标题「灵气观测台 v0.1」，**无动画、无音效、无按钮**
- 调试面板：连点版本号 5 次打开；暴露 `window.Game.debug`：`give(n)` / `breakthrough()` / `die()` / `speed(n)` / `state()`
- localStorage key：`'xiuxian-save'`，每 10 秒保存 + `pagehide` 时保存；损坏存档降级为新建
- 隐藏调试面板入口不违反"无按钮"（版本号文本，非按钮）
- 所有随机用 `Math.random`，测试中注入固定 `rng` 保证可断言

### 与 spec 的差异（有依据的修正，已在本文档落实）

| spec 原文 | 修正 | 理由 |
|---|---|---|
| 门槛 = `100 × 2.8ⁿ` | `50 × 2.3ⁿ`（n = realmIdx） | 原式下前 5 次突破需 ~19 分钟，破坏"1~3 分钟节奏"目标 |
| 法宝无解锁条件 | 按 realmIdx 解锁：太虚镜≥3、混沌钟≥6、诛仙剑≥9、玲珑塔≥12 | 否则前期池子过大，且最强法宝开局可拿 |
| 突破暂停修炼战斗 | 暂停时**寿元同步冻结** | 贯彻"摸鱼零损失"原则，防挂机者死于抉择 |
| 离线逻辑未覆盖标签页休眠 | `advance` 中 `dt > 60s` 走 `offlineGain`（0.8 倍、8h 上限） | 标签页休眠恢复时与离线补偿一致，防无上限补发 |

---

### Task 1: 脚手架与测试骨架

**Files:**
- Create: `xiuxian-idle/index.html`
- Create: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Produces: `index.html` 含 `<script id="game-logic">` 与 `<script id="game-ui">` 两个空壳块；logic 块以 `root.Game = Game` 导出（`root = window || globalThis`）；UI 块挂 `DOMContentLoaded` 监听，`window.Game && Game.boot` 存在时调用
- Produces: `tests/game.test.js` 提取逻辑块到 `vm` 沙箱，测试文件约定 `const Game = sandbox.window.Game`

- [ ] **Step 1: 创建目录与 index.html 骨架**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>灵气观测台 v0.1</title>
<style>
  :root { --bg:#0f1115; --panel:#171b22; --line:#262c36; --txt:#c8d0da; --dim:#5b6572; --acc:#7fb069; --warn:#e0a458; --bad:#d1685c; }
  * { margin:0; padding:0; box-sizing:border-box; }
  body { background:var(--bg); color:var(--txt); font:13px/1.6 "Cascadia Mono", Consolas, "Microsoft YaHei", monospace; height:100vh; display:flex; flex-direction:column; }
  #status { display:flex; gap:24px; padding:10px 16px; border-bottom:1px solid var(--line); background:var(--panel); flex-wrap:wrap; }
  #status b { color:var(--acc); font-weight:normal; }
  .bar { width:120px; height:6px; background:var(--line); border-radius:3px; display:inline-block; vertical-align:middle; margin-left:6px; }
  .bar i { display:block; height:100%; background:var(--acc); border-radius:3px; transition:width .5s; }
  #log { flex:1; overflow-y:auto; padding:10px 16px; }
  #log p { margin:0 0 2px; color:var(--dim); }
  #log p.hot { color:var(--txt); }
  #choices { display:none; position:fixed; inset:0; background:rgba(8,10,14,.82); align-items:center; justify-content:center; gap:16px; z-index:10; }
  #choices.show { display:flex; }
  .card { width:220px; padding:16px; background:var(--panel); border:1px solid var(--line); border-radius:8px; cursor:pointer; }
  .card:hover { border-color:var(--acc); }
  .card .ico { font-size:26px; }
  .card .tag { color:var(--warn); font-size:11px; }
  .card .desc { color:var(--dim); font-size:12px; margin-top:6px; }
  #yize { display:none; position:fixed; bottom:0; left:0; right:0; background:var(--panel); border-top:1px solid var(--line); padding:10px 16px; gap:12px; align-items:center; z-index:9; }
  #yize.show { display:flex; }
  #yize .mini { cursor:pointer; border:1px solid var(--line); border-radius:6px; padding:4px 10px; font-size:12px; }
  #yize .mini:hover { border-color:var(--acc); }
  #foot { padding:4px 16px; border-top:1px solid var(--line); color:var(--dim); font-size:11px; display:flex; justify-content:space-between; }
  #debug { display:none; color:var(--dim); }
  #debug.show { display:inline; }
</style>
</head>
<body>
  <div id="status"></div>
  <div id="log"></div>
  <div id="choices"></div>
  <div id="yize"></div>
  <div id="foot"><span id="ver">灵气观测台 v0.1</span><span id="debug">debug: give() breakthrough() die() speed(n) state()</span></div>
  <script id="game-logic">
  (function () {
    'use strict';
    // —— 后续任务在此填充逻辑层 ——
    const Game = {};
    const root = typeof window !== 'undefined' ? window : globalThis;
    root.Game = Game;
  })();
  </script>
  <script id="game-ui">
  (function () {
    'use strict';
    document.addEventListener('DOMContentLoaded', function () {
      if (window.Game && typeof window.Game.boot === 'function') window.Game.boot();
    });
  })();
  </script>
</body>
</html>
```

- [ ] **Step 2: 创建测试骨架（提取逻辑块 + 冒烟测试）**

```js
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
```

- [ ] **Step 3: 运行测试确认通过**

Run: `cd xiuxian-idle && node --test tests/`
Expected: `1 passed`

- [ ] **Step 4: Commit**

```bash
git add xiuxian-idle/
git commit -m "chore: 修仙摸鱼游戏脚手架 + 逻辑块提取测试骨架"
```

---

### Task 2: 常量与基础数值函数

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块内）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 1 的提取测试骨架（`loadGame()`）
- Produces: 常量 `REALMS` / `SUB_STAGES` / `CONFIG` / `GONGFA` / `FABAO` / `YIZE`；函数 `realmLabel(idx)`、`formatNum(n)`、`gainMult(s)`、`effXiuwei(s)`、`drainFactor(s)`、`maxLifespan(s)`、`maxHp(s)`、`hpRegen(s)`、`power(s)`、`gate(s)`、`newState(now)`
- Produces: `newState(now)` 返回 `{ world:1, dao:0, realmIdx:0, xiuwei:0, lifespan:1800, hp:100, gongfa:{jian:0,ti:0,dan:0,zhen:0}, fabao:[], linggen:0, pending:[], logs:[], lastTick:now, lastBattle:now }`
- 说明：`maxHp(s)` 恒为 100（体修只加寿元，符合 spec）；`hpRegen(s) = 1 × (1 + 0.5×dan + (dan≥3 ? 1 : 0))`

- [ ] **Step 1: 写失败测试（数值函数）**

```js
// 追加到 game.test.js 底部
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 冒烟测试通过，新测试 FAIL（`Game.realmLabel is not a function`）

- [ ] **Step 3: 实现逻辑层**

把 `'use strict';` 之后、`const Game = {};` 之前插入以下内容（替换 Task 1 的占位注释）：

```js
    // ===== 常量 =====
    const REALMS = ['炼气','筑基','金丹','元婴','化神','炼虚','合体','大乘','渡劫'];
    const SUB_STAGES = ['前期','中期','后期'];
    const CONFIG = {
      baseXiuwei: 10,        // 基础修为/秒
      battleGain: 50,        // 战斗胜利基础修为
      battleEvery: 5,        // 战斗间隔秒
      gateBase: 50,          // 突破门槛基数
      gateRate: 2.3,         // 门槛增长倍率
      lifespan0: 1800,       // 初始寿元秒
      battleLifespan: 2,     // 每次战斗寿元消耗
      breakthroughLifespan: 60,
      hp0: 100, hpRegen0: 1,
      offlineRate: 0.8, offlineCap: 8 * 3600,
      saveEvery: 10,
    };
    const GONGFA = {
      jian: { name: '剑修', icon: '⚔️', tag: '道途', desc: '战力 +30% / 层；3 层后每层再 +50%' },
      ti:   { name: '体修', icon: '🛡️', tag: '道途', desc: '寿元上限 +25% / 层；3 层联动：回复 +100%' },
      dan:  { name: '丹修', icon: '💊', tag: '道途', desc: '血量回复 +50% / 层；3 层联动：战败不耗寿元' },
      zhen: { name: '阵修', icon: '🧿', tag: '道途', desc: '修为效率 +25% / 层；3 层联动：突破门槛 -15%' },
    };
    const FABAO = {
      taixu:    { name: '太虚镜', icon: '🪞', tag: '法宝', desc: '战斗胜利修为 ×2', unlock: 3 },
      huntun:   { name: '混沌钟', icon: '🔔', tag: '法宝', desc: '寿元消耗 -20%', unlock: 6 },
      zhuxian:  { name: '诛仙剑', icon: '🗡️', tag: '法宝', desc: '战力 +100%，寿元消耗 +10%', unlock: 9 },
      linglong: { name: '玲珑塔', icon: '🗼', tag: '法宝', desc: '离线补偿上限 ×2', unlock: 12 },
    };
    const YIZE = {
      yibo:    { name: '衣钵相传', icon: '📜', tag: '遗泽', desc: '随机保留前世 1 个功法' },
      linggen: { name: '先天灵根', icon: '✨', tag: '遗泽', desc: '效率永久 +10%（跨世叠加）' },
      suhui:   { name: '转世宿慧', icon: '🧠', tag: '遗泽', desc: '初始修为 = 前世最终修为 × 5%' },
    };

    // ===== 状态 =====
    function newState(now) {
      return {
        world: 1, dao: 0, realmIdx: 0, xiuwei: 0,
        lifespan: CONFIG.lifespan0, hp: CONFIG.hp0,
        gongfa: { jian: 0, ti: 0, dan: 0, zhen: 0 },
        fabao: [], linggen: 0, pending: [], logs: [],
        lastTick: now, lastBattle: now,
      };
    }

    // ===== 基础数值 =====
    function realmLabel(idx) {
      return REALMS[Math.floor(idx / 3)] + '·' + SUB_STAGES[idx % 3];
    }
    function formatNum(n) {
      if (n < 1000) return String(Math.floor(n));
      if (n < 1e6) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
      if (n < 1e9) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
      return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    }
    function gainMult(s) { return (1 + 0.25 * s.gongfa.zhen) * (1 + 0.1 * s.linggen); }
    function effXiuwei(s) { return CONFIG.baseXiuwei * gainMult(s); }
    function drainFactor(s) {
      let f = 1;
      if (s.fabao.includes('huntun')) f *= 0.8;
      if (s.fabao.includes('zhuxian')) f *= 1.1;
      return f;
    }
    function maxLifespan(s) { return Math.floor(CONFIG.lifespan0 * (1 + 0.25 * s.gongfa.ti)); }
    function maxHp(s) { return CONFIG.hp0; }
    function hpRegen(s) { return CONFIG.hpRegen0 * (1 + 0.5 * s.gongfa.dan + (s.gongfa.dan >= 3 ? 1 : 0)); }
    function power(s) {
      let p = 10 * (1 + 0.1 * s.realmIdx)
        * (1 + 0.3 * s.gongfa.jian + (s.gongfa.jian >= 4 ? 0.5 * (s.gongfa.jian - 3) : 0));
      if (s.fabao.includes('zhuxian')) p *= 2;
      return p;
    }
    function gate(s) {
      return CONFIG.gateBase * Math.pow(CONFIG.gateRate, s.realmIdx)
        * (s.gongfa.zhen >= 3 ? 0.85 : 1);
    }
```

- [ ] **Step 4: 导出新函数**

把 `const Game = {};` 改为：

```js
    const Game = {
      newState, realmLabel, formatNum, gainMult, effXiuwei,
      drainFactor, maxLifespan, maxHp, hpRegen, power, gate,
      CONFIG, REALMS, SUB_STAGES, GONGFA, FABAO, YIZE,
    };
```

- [ ] **Step 5: 运行测试确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（8 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 常量与基础数值函数（境界/格式化/效率/战力/门槛/寿元）"
```

---

### Task 3: 战斗系统

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `power` / `gainMult` / `CONFIG` / `newState`
- Produces: `beastPower(s, rng)` → `power(s) × (0.8 + 0.4×rng())`；`battle(s, now, rng)` → 变异 `s`，返回 `{ win, gain, closed }`：
  - 血量 < 30% maxHp → 闭关：仅返回 `{ closed: true }`，无任何消耗
  - 胜利：`s.xiuwei += 50 × gainMult(s) × (太虚镜?2:1)`（取整）；`dan < 3` 时 `s.lifespan -= 2`
  - 战败：`s.hp = max(1, hp - ceil(maxHp×0.05))`；`dan < 3` 时 `s.lifespan -= 2`
  - 每次调用先更新 `s.lastBattle = now`
- 行为约定：`battle` 只在 `advance` 中每隔 `battleEvery` 秒调用；`rng()` 返回 [0,1)

- [ ] **Step 1: 写失败测试**

```js
test('妖兽战力随 rng 浮动', () => {
  const Game = loadGame();
  const s = S();
  assert.equal(Game.beastPower(s, () => 0), Game.power(s) * 0.8);
  assert.equal(Game.beastPower(s, () => 0.5), Game.power(s) * 1.0);
  assert.equal(Game.beastPower(s, () => 1), Game.power(s) * 1.2);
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.beastPower is not a function`）

- [ ] **Step 3: 实现**

在 `gate` 函数后追加：

```js
    // ===== 战斗 =====
    function beastPower(s, rng) {
      return power(s) * (0.8 + 0.4 * rng());
    }
    function battle(s, now, rng) {
      s.lastBattle = now;
      if (s.hp < maxHp(s) * 0.3) {
        s.logs.push({ t: now, text: '气血不足，闭关疗伤' });
        return { closed: true };
      }
      const bp = power(s);
      const beast = beastPower(s, rng);
      if (beast <= bp) {
        const gain = Math.floor(CONFIG.battleGain * gainMult(s)
          * (s.fabao.includes('taixu') ? 2 : 1));
        s.xiuwei += gain;
        if (s.gongfa.dan < 3) s.lifespan -= CONFIG.battleLifespan;
        s.logs.push({ t: now, text: '斩妖，+' + formatNum(gain) + ' 修为' });
        return { win: true, gain };
      }
      s.hp = Math.max(1, s.hp - Math.ceil(maxHp(s) * 0.05));
      if (s.gongfa.dan < 3) s.lifespan -= CONFIG.battleLifespan;
      s.logs.push({ t: now, text: '战败，气血受损' });
      return { win: false };
    }
```

- [ ] **Step 4: 导出 `beastPower`、`battle`**

在 Game 对象字面量中追加 `beastPower, battle,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（14 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 自动战斗系统（胜负判定/闭关/太虚镜/丹修联动）"
```

---

### Task 4: 轮回与遗泽

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `newState` / `formatNum` / `CONFIG` / `YIZE`
- Produces:
  - `reincarnate(s, now, rng)`：`dao += realmIdx×10`；记录 `s.prevGongfa = {...s.gongfa}`、`s.prevXiuwei = s.xiuwei`；`world += 1`；重置 realmIdx/xiuwei/hp/lifespan/gongfa/fabao/pending；`lastTick = lastBattle = now`；压入 `{type:'yize', options: rollYizeChoices(s)}`；日志 `第 N 世 · 坐化转世，道行 +X`
  - `rollYizeChoices(s)` → 数组：`yibo`（仅当 prevGongfa 有功法时）+ `linggen` + `suhui`（选项带 `note: '≈ X 修为'`）
  - `applyYize(s, opt, rng, now)`：按 key 生效（yibo 随机保留 1 个前世功法 / linggen +1 / suhui 修为 = 前世×5% 取整）；清除所有 yize 挂起；日志 `遗泽：名称`
  - `autoYize(s, rng, now)`：若存在 yize 挂起则随机取一项 applyYize
- 约定：`reincarnate` 内部先算 `const gain = s.realmIdx * 10` 再累加，日志用该 gain（realmIdx 随后被重置）

- [ ] **Step 1: 写失败测试**

```js
test('坐化转世：道行结算与状态重置', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 5, xiuwei: 9999, gongfa: { jian: 2, ti: 1, dan: 0, zhen: 0 }, fabao: ['taixu'] };
  Game.reincarnate(s, 1000, () => 0.5);
  assert.equal(s.dao, 50);
  assert.equal(s.world, 2);
  assert.equal(s.realmIdx, 0);
  assert.equal(s.xiuwei, 0);
  assert.equal(s.gongfa.jian, 0);
  assert.deepEqual(s.fabao, []);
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.reincarnate is not a function`）

- [ ] **Step 3: 实现**

在 `battle` 函数后追加：

```js
    // ===== 轮回与遗泽 =====
    function rollYizeChoices(s) {
      const opts = [];
      if (s.prevGongfa && Object.values(s.prevGongfa).some(v => v > 0)) {
        opts.push({ type: 'yize', key: 'yibo', ...YIZE.yibo });
      }
      opts.push({ type: 'yize', key: 'linggen', ...YIZE.linggen });
      opts.push({
        type: 'yize', key: 'suhui', ...YIZE.suhui,
        note: '≈ ' + formatNum(Math.floor((s.prevXiuwei || 0) * 0.05)) + ' 修为',
      });
      return opts;
    }
    function reincarnate(s, now, rng) {
      const gain = s.realmIdx * 10;
      s.dao += gain;
      s.prevGongfa = { ...s.gongfa };
      s.prevXiuwei = s.xiuwei;
      s.world += 1;
      s.realmIdx = 0;
      s.xiuwei = 0;
      s.hp = CONFIG.hp0;
      s.lifespan = CONFIG.lifespan0;
      s.gongfa = { jian: 0, ti: 0, dan: 0, zhen: 0 };
      s.fabao = [];
      s.pending = [];
      s.logs.push({ t: now, text: '第 ' + s.world + ' 世 · 坐化转世，道行 +' + gain });
      s.pending.push({ type: 'yize', options: rollYizeChoices(s) });
      s.lastTick = now;
      s.lastBattle = now;
    }
    function applyYize(s, opt, rng, now) {
      if (opt.key === 'yibo') {
        const keys = Object.keys(s.prevGongfa).filter(k => s.prevGongfa[k] > 0);
        const k = keys[Math.floor(rng() * keys.length)];
        s.gongfa[k] += 1;
      } else if (opt.key === 'linggen') {
        s.linggen += 1;
      } else if (opt.key === 'suhui') {
        s.xiuwei += Math.floor((s.prevXiuwei || 0) * 0.05);
      }
      s.pending = s.pending.filter(p => p.type !== 'yize');
      s.logs.push({ t: now, text: '遗泽：' + opt.name });
    }
    function autoYize(s, rng, now) {
      const y = s.pending.find(p => p.type === 'yize');
      if (y) {
        s.logs.push({ t: now, text: '遗泽未决，天意随机' });
        applyYize(s, y.options[Math.floor(rng() * y.options.length)], rng, now);
      }
    }
```

- [ ] **Step 4: 导出**

Game 对象追加 `reincarnate, rollYizeChoices, applyYize, autoYize,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（20 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 轮回转世与遗泽抉择（道行结算/灵根/衣钵/宿慧/自动兜底）"
```

---

### Task 5: 突破抉择

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `GONGFA` / `FABAO`；Task 4 的 `autoYize`
- Produces:
  - `rollBreakthroughChoices(s, rng)` → 3 个不重复选项（Fisher-Yates 洗牌取前 3）：所有功法 + 已解锁（`realmIdx >= def.unlock`）且未拥有的法宝
  - `applyBreakthrough(s, opt, rng, now)`：先 `autoYize` 兜底；功法 +1 / 法宝入列；`realmIdx += 1`；`lifespan = max(1, lifespan - 60)`；清除 breakthrough 挂起；`lastTick = lastBattle = now`；日志 `突破 A → B（名称）`

- [ ] **Step 1: 写失败测试**

```js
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
  assert.ok(Game.rollBreakthroughChoices(s2, () => 0.99).some(o => o.key === 'huntun'));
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.rollBreakthroughChoices is not a function`）

- [ ] **Step 3: 实现**

在 `autoYize` 函数后追加：

```js
    // ===== 突破抉择 =====
    function rollBreakthroughChoices(s, rng) {
      const pool = [];
      for (const k of Object.keys(GONGFA)) pool.push({ type: 'gongfa', key: k, ...GONGFA[k] });
      for (const k of Object.keys(FABAO)) {
        if (s.realmIdx >= FABAO[k].unlock && !s.fabao.includes(k)) {
          pool.push({ type: 'fabao', key: k, ...FABAO[k] });
        }
      }
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      }
      return pool.slice(0, 3);
    }
    function applyBreakthrough(s, opt, rng, now) {
      if (s.pending.some(p => p.type === 'yize')) autoYize(s, rng, now);
      if (opt.type === 'gongfa') s.gongfa[opt.key] += 1;
      if (opt.type === 'fabao') s.fabao.push(opt.key);
      const from = realmLabel(s.realmIdx);
      s.realmIdx += 1;
      s.lifespan = Math.max(1, s.lifespan - CONFIG.breakthroughLifespan);
      s.pending = s.pending.filter(p => p.type !== 'breakthrough');
      s.lastTick = now;
      s.lastBattle = now;
      s.logs.push({ t: now, text: '突破 ' + from + ' → ' + realmLabel(s.realmIdx) + '（' + opt.name + '）' });
    }
```

- [ ] **Step 4: 导出**

Game 对象追加 `rollBreakthroughChoices, applyBreakthrough,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（25 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 境界突破抉择（道途功法/法宝池/联动兜底遗泽）"
```

---

### Task 6: 离线补偿

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `gainMult` / `CONFIG`；Task 4 的 `reincarnate`
- Produces: `offlineGain(s, now, rng)`：`elapsed = max(0, now - lastTick)`；`gain = min(elapsed, cap) × 10 × gainMult × 0.8` 取整（`cap = 8h`，玲珑塔 ×2）；`lifespan -= elapsed`；日志 `闭关归来 +X 修为（离线 N小时M分）`；`lifespan <= 0` 时 `reincarnate`；另导出 `formatDur(sec)` → `'N小时M分'` / `'M分钟'`

- [ ] **Step 1: 写失败测试**

```js
test('离线补偿：0.8 倍率、8 小时上限', () => {
  const Game = loadGame();
  const s = S(); // baseXiuwei 10, gainMult 1
  Game.offlineGain(s, 1000 + 3600 * 1000, () => 0);
  assert.equal(s.xiuwei, 3600 * 10 * 0.8); // 28800
  const s2 = S();
  Game.offlineGain(s2, 1000 + 100000 * 1000, () => 0); // 远超 8h
  assert.equal(s2.xiuwei, 8 * 3600 * 10 * 0.8); // 230400
});

test('离线补偿：玲珑塔上限翻倍', () => {
  const Game = loadGame();
  const s = { ...S(), fabao: ['linglong'] };
  Game.offlineGain(s, 1000 + 100000 * 1000, () => 0);
  assert.equal(s.xiuwei, 16 * 3600 * 10 * 0.8);
});

test('离线补偿：寿元照常扣减，耗尽则自动转世', () => {
  const Game = loadGame();
  const s = { ...S(), realmIdx: 3 };
  Game.offlineGain(s, 1000 + 2000 * 1000, () => 0.5);
  assert.equal(s.lifespan, -200); // 1800 - 2000
  assert.equal(s.world, 2);
  assert.equal(s.dao, 30);
  assert.ok(s.pending.some(p => p.type === 'yize'));
});

test('离线时长格式化', () => {
  const Game = loadGame();
  assert.equal(Game.formatDur(3720), '1小时2分');
  assert.equal(Game.formatDur(120), '2分钟');
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.offlineGain is not a function`）

- [ ] **Step 3: 实现**

在 `applyBreakthrough` 函数后追加：

```js
    // ===== 离线补偿 =====
    function formatDur(sec) {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      if (h > 0) return h + '小时' + m + '分';
      return m + '分钟';
    }
    function offlineGain(s, now, rng) {
      const elapsed = Math.max(0, now - s.lastTick);
      if (elapsed < 1) return;
      let cap = CONFIG.offlineCap;
      if (s.fabao.includes('linglong')) cap *= 2;
      const gain = Math.floor(Math.min(elapsed, cap) * CONFIG.baseXiuwei
        * gainMult(s) * CONFIG.offlineRate);
      s.xiuwei += gain;
      s.lifespan -= elapsed;
      s.lastTick = now;
      s.lastBattle = now;
      s.logs.push({ t: now, text: '闭关归来 +' + formatNum(gain) + ' 修为（离线 ' + formatDur(elapsed) + '）' });
      if (s.lifespan <= 0) reincarnate(s, now, rng);
    }
```

- [ ] **Step 4: 导出**

Game 对象追加 `offlineGain, formatDur,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（29 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 离线补偿（0.8倍/8小时上限/玲珑塔翻倍/离线坐化）"
```

---

### Task 7: 主循环 advance

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 `effXiuwei` / `drainFactor` / `hpRegen` / `gate` / `maxHp` / `maxLifespan` / `CONFIG`；Task 3 `battle`；Task 4 `reincarnate`；Task 5 `rollBreakthroughChoices`；Task 6 `offlineGain`
- Produces: `advance(s, now, rng)` → 返回 `{ paused }` 或 `{ offline }` 或 `{}`，规则（按序）：
  1. 若有 breakthrough 挂起：`lastTick = now`，冻结一切（含寿元），返回 `{ paused: true }`
  2. `dt = max(0, now - lastTick)`；`dt > 60` → `offlineGain`，返回 `{ offline: true }`
  3. `dt ≤ 60`：修为 += `effXiuwei × dt`；寿元 -= `dt × drainFactor`；血量回复 `min(maxHp, hp + hpRegen × dt)`
  4. `now - lastBattle >= 5` → `battle(s, now, rng)`
  5. 无 breakthrough 挂起且 `xiuwei >= gate(s)` → 压入 `{type:'breakthrough', options: rollBreakthroughChoices(s, rng)}`，日志 `修为圆满，突破在即（当前境界）`
  6. `lifespan <= 0` → `reincarnate`
- 约定：float 数值直接运算不取整（显示层格式化）；同一 tick 突破与死亡并存时死亡优先（reincarnate 会清空挂起）

- [ ] **Step 1: 写失败测试**

```js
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
  const s = S();
  s.lastTick = 1000;
  const r = Game.advance(s, 1000 + 3600 * 1000, () => 0.2);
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.advance is not a function`）

- [ ] **Step 3: 实现**

在 `offlineGain` 函数后追加：

```js
    // ===== 主循环 =====
    function advance(s, now, rng) {
      if (s.pending.some(p => p.type === 'breakthrough')) {
        s.lastTick = now;
        return { paused: true };
      }
      const dt = Math.max(0, now - s.lastTick);
      if (dt > 60) {
        offlineGain(s, now, rng);
        return { offline: true };
      }
      s.lastTick = now;
      s.xiuwei += effXiuwei(s) * dt;
      s.lifespan -= dt * drainFactor(s);
      s.hp = Math.min(maxHp(s), s.hp + hpRegen(s) * dt);
      if (now - s.lastBattle >= CONFIG.battleEvery) battle(s, now, rng);
      if (s.xiuwei >= gate(s)) {
        s.pending.push({ type: 'breakthrough', options: rollBreakthroughChoices(s, rng) });
        s.logs.push({ t: now, text: '修为圆满，突破在即（' + realmLabel(s.realmIdx) + '）' });
      }
      if (s.lifespan <= 0) reincarnate(s, now, rng);
      return {};
    }
```

- [ ] **Step 4: 导出**

Game 对象追加 `advance,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（34 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 主循环 advance（修为/寿元/战斗调度/突破检测/轮回）"
```

---

### Task 8: 存档

**Files:**
- Modify: `xiuxian-idle/index.html`（game-logic 块）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `newState`
- Produces:
  - `save(s, storage)`：剥离 `logs` 后 `storage.setItem('xiuxian-save', JSON.stringify(rest))`
  - `load(storage, now)`：无存档/解析失败/形状非法（`world`、`realmIdx` 非 number）→ `null`；否则 `newState(now)` 上 `Object.assign` 后 `lastTick = now`、`logs = []` 返回
  - `memoryStorage()`：`{ getItem, setItem, removeItem }` 内存实现（浏览器不可用时降级用）
- 约定：storage 为注入参数（测试传对象字面量），key 常量 `'xiuxian-save'` 导出为 `SAVE_KEY`

- [ ] **Step 1: 写失败测试**

```js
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
  assert.deepEqual(loaded.logs, []);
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/`
Expected: 新测试 FAIL（`Game.save is not a function`）

- [ ] **Step 3: 实现**

在 `advance` 函数后追加：

```js
    // ===== 存档 =====
    const SAVE_KEY = 'xiuxian-save';
    function save(s, storage) {
      const rest = {};
      for (const k of Object.keys(s)) if (k !== 'logs') rest[k] = s[k];
      storage.setItem(SAVE_KEY, JSON.stringify(rest));
    }
    function load(storage, now) {
      try {
        const raw = storage.getItem(SAVE_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (typeof d !== 'object' || d === null) return null;
        if (typeof d.world !== 'number' || typeof d.realmIdx !== 'number') return null;
        const s = newState(now);
        Object.assign(s, d);
        s.lastTick = now;
        s.logs = [];
        return s;
      } catch (e) {
        return null;
      }
    }
    function memoryStorage() {
      const m = {};
      return {
        getItem: k => (k in m ? m[k] : null),
        setItem: (k, v) => { m[k] = String(v); },
        removeItem: k => { delete m[k]; },
      };
    }
```

- [ ] **Step 4: 导出**

Game 对象追加 `save, load, memoryStorage, SAVE_KEY,`。

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 全部 PASS（38 个测试）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 存档系统（localStorage/损坏降级/内存降级）"
```

---

### Task 9: UI 层与启动

**Files:**
- Modify: `xiuxian-idle/index.html`（game-ui 脚本块）
- Modify: 无需测试文件（DOM 部分手动验证，见 Step 5）

**Interfaces:**
- Consumes: Task 1 骨架 DOM（`#status` / `#log` / `#choices` / `#yize` / `#ver` / `#debug`）、Task 2-8 全部逻辑导出
- Produces: `Game.boot()`（UI 块定义）：
  - 读档（localStorage 不可用 → `memoryStorage`）→ 无档新建 → `offlineGain`
  - `setInterval` 每秒 `advance(s, Date.now(), Math.random)`，间隔可被 `speed(n)` 调整（`1000/n` ms，下限 50ms）
  - 每 10 秒 `save`；`pagehide` 时 `save`
  - `render(s)`：状态栏（境界/寿元条/修为/战力/道行/世数）、日志流（追加，保留最近 50 条，连续重复合并，最新一条加 `hot` 类）、突破弹窗（3 卡，点击调用 `applyBreakthrough` 后保存）、遗泽横幅（优先突破弹窗时显示在底部，点击 `applyYize`）
  - 版本号连点 5 次切换 `#debug` 显示；`window.Game.debug = { give, breakthrough, die, speed, state }`

- [ ] **Step 1: 实现 UI 逻辑块**

用以下内容整体替换 `<script id="game-ui">` 块：

```html
  <script id="game-ui">
  (function () {
    'use strict';
    function boot() {
      var storage = Game.storage = (typeof localStorage !== 'undefined' && localStorage)
        ? localStorage : Game.memoryStorage();
      var s = Game.load(storage, Date.now()) || Game.newState(Date.now());
      Game.offlineGain(s, Date.now(), Math.random);

      var speed = 1;
      var intervalId = null;
      var lastSave = Date.now();
      var clickCount = 0;

      function tick() {
        var now = Date.now();
        Game.advance(s, now, Math.random);
        if (now - lastSave >= Game.CONFIG.saveEvery * 1000) {
          Game.save(s, storage);
          lastSave = now;
        }
        render();
      }
      function startInterval() {
        if (intervalId) clearInterval(intervalId);
        intervalId = setInterval(tick, Math.max(50, 1000 / speed));
      }
      function render() {
        var el = function (id) { return document.getElementById(id); };
        var status = el('status');
        status.innerHTML =
          '<span>第 <b>' + s.world + '</b> 世</span>' +
          '<span>境界 <b>' + Game.realmLabel(s.realmIdx) + '</b></span>' +
          '<span>寿元 <b>' + Math.ceil(s.lifespan) + 's</b>' +
            '<span class="bar"><i style="width:' + Math.max(0, Math.min(100, s.lifespan / Game.maxLifespan(s) * 100)) + '%"></i></span></span>' +
          '<span>修为 <b>' + Game.formatNum(s.xiuwei) + '</b> / ' + Game.formatNum(Game.gate(s)) + '</span>' +
          '<span>战力 <b>' + Game.formatNum(Game.power(s)) + '</b></span>' +
          '<span>道行 <b>' + Game.formatNum(s.dao) + '</b></span>';

        var logBox = el('log');
        var lastText = logBox.lastChild ? logBox.lastChild.textContent : '';
        var newLogs = s.logs.slice(-50).filter(function (l) { return l.text !== lastText; });
        if (newLogs.length) {
          for (var i = 0; i < newLogs.length; i++) {
            var p = document.createElement('p');
            p.textContent = newLogs[i].text;
            if (i === newLogs.length - 1) p.className = 'hot';
            logBox.appendChild(p);
          }
          while (logBox.childNodes.length > 60) logBox.removeChild(logBox.firstChild);
          logBox.scrollTop = logBox.scrollHeight;
        }

        var pendB = s.pending.filter(function (p) { return p.type === 'breakthrough'; });
        var pendY = s.pending.filter(function (p) { return p.type === 'yize'; });
        renderChoices(el('choices'), pendB.length ? pendB[0] : null);
        renderYize(el('yize'), pendY.length ? pendY[0] : null);
      }
      function renderChoices(host, pend) {
        host.innerHTML = '';
        if (!pend) { host.className = ''; return; }
        host.className = 'show';
        for (var i = 0; i < pend.options.length; i++) {
          var o = pend.options[i];
          var card = document.createElement('div');
          card.className = 'card';
          card.innerHTML =
            '<div class="ico">' + o.icon + '</div>' +
            '<div class="name">' + o.name + '</div>' +
            '<div class="tag">' + o.tag + (o.note ? ' · ' + o.note : '') + '</div>' +
            '<div class="desc">' + o.desc + '</div>';
          card.onclick = function (opt) { return function () {
            Game.applyBreakthrough(s, opt, Math.random, Date.now());
            Game.save(s, storage);
            render();
          }; }(o);
          host.appendChild(card);
        }
      }
      function renderYize(host, pend) {
        host.innerHTML = '';
        if (!pend) { host.className = ''; return; }
        host.className = 'show';
        host.appendChild(document.createTextNode('遗泽未决：'));
        for (var i = 0; i < pend.options.length; i++) {
          (function (o) {
            var span = document.createElement('span');
            span.className = 'mini';
            span.textContent = o.icon + ' ' + o.name;
            span.onclick = function () {
              Game.applyYize(s, o, Math.random, Date.now());
              Game.save(s, storage);
              render();
            };
            host.appendChild(span);
          })(pend.options[i]);
        }
      }

      document.getElementById('ver').onclick = function () {
        clickCount++;
        if (clickCount >= 5) {
          clickCount = 0;
          document.getElementById('debug').className = 'show';
        }
      };
      startInterval();
      window.addEventListener('pagehide', function () { Game.save(s, storage); });
      render();

      window.Game.debug = {
        give: function (n) { s.xiuwei += n; render(); },
        breakthrough: function () {
          if (!s.pending.some(function (p) { return p.type === 'breakthrough'; })) {
            s.pending.push({ type: 'breakthrough', options: Game.rollBreakthroughChoices(s, Math.random) });
          }
          render();
        },
        die: function () { s.lifespan = 0; Game.advance(s, Date.now(), Math.random); render(); },
        speed: function (n) { speed = Math.max(1, n || 1); startInterval(); },
        state: function () { return s; },
      };
    }
    document.addEventListener('DOMContentLoaded', function () {
      if (window.Game) Game.boot = boot;
      if (window.Game && typeof window.Game.boot === 'function') window.Game.boot();
    });
  })();
  </script>
```

- [ ] **Step 2: 静态检查脚本块配对**

Run: `node --test tests/`（确保逻辑提取仍正常）
Expected: 38 个测试 PASS

- [ ] **Step 3: 浏览器手动验证（启动路径）**

Run: 双击打开 `xiuxian-idle/index.html`
Expected:
- 状态栏显示「第 1 世 / 炼气·前期 / 寿元 1800s（条）/ 修为 0 / 50 / 战力 10 / 道行 0」
- 日志每 5 秒出现「斩妖」，修为增长，寿元下降

- [ ] **Step 4: 浏览器手动验证（抉择与轮回）**

在控制台执行：

```js
Game.debug.give(500);      // 修为超门槛 → 弹出突破弹窗
Game.debug.breakthrough(); // 再弹一次
Game.debug.die();          // 寿元归零 → 转世，底部出现遗泽横幅
Game.debug.speed(20);      // 加速观察
```

Expected:
- 突破弹窗 3 卡可点，点击后境界推进、修为暂停解除
- 遗泽横幅点选后生效（如灵根 → 状态栏效率变化）
- 弹出突破时修炼冻结（修为不再增长）

- [ ] **Step 5: 浏览器手动验证（存档与离线）**

Expected:
- 控制台 `Game.debug.state()` 有值；刷新页面后境界/修为/道行保留
- 关闭页面 2 分钟后重开 → 日志出现「闭关归来 +…（离线 2分钟）」

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: UI 层与启动（状态栏/日志流/抉择弹窗/遗泽横幅/调试面板）"
```

---

### Task 10: 平衡验收与收尾

**Files:**
- Modify: `xiuxian-idle/index.html`（如平衡需要）
- Modify: `xiuxian-idle/tests/game.test.js`（如数值调整）

**Interfaces:**
- Consumes: Task 9 完整可玩版本
- Produces: 无新接口；确认 `CONFIG` 数值满足节奏目标

- [ ] **Step 1: 节奏验证（自动）**

追加测试并运行：

```js
test('节奏目标：前 5 次突破合计 ≤ 3 分钟（效率 10/s 基准）', () => {
  const Game = loadGame();
  // 保守估算：仅挂机修为（无战斗加成），每次突破后效率按 0.25×阵修/次上限估计
  const t = n => Game.CONFIG.gateBase * Math.pow(Game.CONFIG.gateRate, n) / Game.CONFIG.baseXiuwei;
  const sum = [0, 1, 2, 3, 4].map(t).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 180, '前5次突破合计秒数超限: ' + sum);
});
```

Run: `node --test tests/`
Expected: FAIL（`gateRate 2.3` 下合计 ≈ 243.7s > 180s）——按 Step 2 调门槛曲线，这是该测试的预期工作流

- [ ] **Step 2: 若 FAIL 调整门槛曲线**

若 Step 1 FAIL：把 `CONFIG.gateRate` 从 `2.3` 改为 `2.0`（`gateBase` 保持 50），同步更新 Task 2 测试中 `gate(S())` 的期望值（`115 → 100`）与 Task 5/7 中依赖门槛的测试期望，重跑全部测试。
Expected: 全部 PASS，且 `50×(1+2+4+8+16)/10 = 155s ≈ 2.6 分钟`（战斗加成后实际更短，符合 spec"1~3 分钟"）

- [ ] **Step 3: 浏览器全流程验收（spec §7 手动清单）**

双击打开并逐项确认：

- [ ] 突破抉择弹出后修炼暂停（修为数字不动），选择后恢复
- [ ] 战斗胜负交替、闭关（血量 <30% 时日志出现「闭关疗伤」且不再掉血）
- [ ] 寿元归零 → 自动转世、遗泽横幅挂起、道行到账（第 N 世计数 +1）
- [ ] 遗泽不选跨过下一次突破 → 自动随机生效（日志「天意随机」）
- [ ] 离线 5 分钟重开 → 补修为正确（×0.8、8h 上限、玲珑塔翻倍）
- [ ] 刷新后存档保留；删除 localStorage 中 `xiuxian-save` 再刷新 → 正常开新档
- [ ] 抉择池不重复、法宝唯一（多次突破观察）
- [ ] 连点版本号 5 次出现 debug 提示；`Game.debug.speed(60)` 跑 1 分钟观察寿元耗尽转世

- [ ] **Step 4: 最终提交**

```bash
git add xiuxian-idle/ docs/
git commit -m "chore: 平衡验收完成（门槛曲线/节奏目标确认）"
```

---

## Self-Review 记录

- **Spec 覆盖**：核心循环（§2.1-2.4）→ Task 3/6/7/4；抉择体系（§3）→ Task 5/4；界面（§4）→ Task 9；存档（§5）→ Task 8；技术（§6）→ Task 1/9；测试（§7）→ 各 Task TDD + Task 10 清单。Spec 中"砍掉的部分"（§8）未实现，符合。
- **占位符**：无 TBD/TODO；Task 9 的 DOM 部分无自动化测试，以 Step 3-5 的具体预期输出替代，符合单文件项目实际。
- **类型一致性**：`realmLabel/formatNum/gainMult/effXiuwei/drainFactor/maxLifespan/maxHp/hpRegen/power/gate`（Task 2）、`beastPower/battle`（Task 3）、`reincarnate/rollYizeChoices/applyYize/autoYize`（Task 4）、`rollBreakthroughChoices/applyBreakthrough`（Task 5）、`offlineGain/formatDur`（Task 6）、`advance`（Task 7）、`save/load/memoryStorage/SAVE_KEY`（Task 8）在各任务间签名一致；Game 导出按任务逐步追加，最终含全部函数。
- **已知权衡**：`gateRate` 初值 2.3 可能不满足节奏测试（预计 ~4 分钟），Task 10 Step 2 提供确定的降档路径（2.0 → ~2.6 分钟）；这是本计划唯一需要运行后裁决的数值，已写成显式步骤而非隐藏假设。
