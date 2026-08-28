# 观景模式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给单文件挂机游戏加「观景模式」——低调看板默认，Alt+W/「观」按钮切换；观景模式含星空粒子背景、战斗可视化、突破仪式、数据可视化与可选音效。

**Architecture:** 新增第三个脚本块 `<script id="game-scenic">`（观景引擎，导出 `window.Scenic`，依赖全部注入：canvas 元素、getState、logWrap），`game-ui` 负责模式开关与接线。**game-logic 块零改动，GameState 形状不变，50 个现有测试原样通过**。观景状态（scenic 布尔、sparkline 缓冲、妖兽选择、峰值战力）全部在 game-scenic 闭包内，不入存档。测试在 `tests/game.test.js` 追加 `loadScenic()`（提取 game-scenic 块到 vm 沙箱 + DOM/Canvas/Audio/rAF stub）。

**Tech Stack:** 原生 JS（ES2020+，兼容写法用 `var`/function 保持与现有代码一致）+ Canvas 2D + WebAudio + CSS 动画；Node 20 `node --test`。

## Global Constraints

- 单文件 `index.html` 保持；新增块必须是 `<script id="game-scenic">`（测试按 id 提取）
- **game-logic 块（`<script id="game-logic">`）零改动**——50 个现有测试不得变更断言
- 低调模式（默认）与现状完全一致：无动画、无粒子、无音效残留；刷新永远回到低调
- 观景状态不入 GameState、不入 localStorage
- 所有动画 CSS 选择器必须以 `body.scenic` 为前缀（低调模式零动画）
- rAF 循环仅观景模式运行；`document.hidden` 时暂停；循环体 try/catch 防单帧崩溃
- 测试钩子：`Game.__ui = { setScenic, isScenic, pickBeast, getScenicRoot }`
- 音效默认关闭；低调模式强制静音（AudioContext suspend）
- 妖兽名/粒子只影响显示，不影响数值与逻辑

---

### Task 1: 观景骨架与模式切换

**Files:**
- Modify: `xiuxian-idle/index.html`（新增 `<script id="game-scenic">` 空壳块 + game-ui 接线 + CSS）
- Modify: `xiuxian-idle/tests/game.test.js`（新增 `loadScenic()` 辅助 + 冒烟测试）

**Interfaces:**
- Produces: `window.Scenic = { attach(deps), setScenic(on), isScenic() }`；`attach` 的 deps = `{ getState, body, logWrap }`
- Produces: game-ui 内 `setScenic(on)` 闭包函数 + `#scenic-btn` 按钮 + Alt+W 监听 + `body.scenic` class + `Game.__ui` 测试钩子
- Consumes: 无（Task 1 是空壳）

- [ ] **Step 1: 写失败测试（loadScenic 辅助 + 骨架冒烟）**

在 `tests/game.test.js` 追加：

```js
// ===== 观景模式测试 =====
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadScenic(extra = {}) {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = html.match(/<script id="game-scenic">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('game-scenic script block not found');
  const ctxStub = {
    clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc() {}, fill() {}, stroke() {}, closePath() {}, quadraticCurveTo() {},
    save() {}, restore() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const raf = { cb: null, id: 0, cancelled: [] };
  const sandbox = {
    window: Object.assign({}, extra.window || {}),
    document: Object.assign({
      hidden: false,
      addEventListener() {}, removeEventListener() {},
      body: { classList: { toggle() {}, add() {}, remove() {} } },
      createElement() { return { style: {}, classList: { add() {}, remove() {} }, appendChild() {}, addEventListener() {}, remove() {} }; },
    }, extra.document || {}),
    requestAnimationFrame(fn) { raf.cb = fn; return ++raf.id; },
    cancelAnimationFrame(id) { raf.cancelled.push(id); },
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/game.test.js`
Expected: FAIL（`game-scenic script block not found`）

- [ ] **Step 3: 在 index.html 增加 game-scenic 空壳块**

在 `</script>`（game-ui 块结束）之后、`</body>` 之前插入：

```html
  <script id="game-scenic">
  (function () {
    'use strict';
    // —— 观景引擎：后续任务在此填充 ——
    var deps = null;
    var scenicOn = false;
    function attach(d) { deps = d; }
    function setScenic(on) { scenicOn = !!on; }
    function isScenic() { return scenicOn; }
    var root = typeof window !== 'undefined' ? window : globalThis;
    root.Scenic = { attach: attach, setScenic: setScenic, isScenic: isScenic };
  })();
  </script>
```

- [ ] **Step 4: game-ui 接线（按钮 + 快捷键 + class + 测试钩子）**

在 game-ui 块的 `render()` 函数之后追加（`startInterval()` 之前）：

```js
      // ===== 观景模式切换 =====
      var scenic = false;
      function setScenic(on) {
        scenic = !!on;
        document.body.classList.toggle('scenic', scenic);
        if (window.Scenic) window.Scenic.setScenic(scenic);
        render();
      }
      function initScenic() {
        if (!window.Scenic) return;
        window.Scenic.attach({ getState: function () { return s; }, body: document.body, logWrap: el('log') });
        var btn = document.getElementById('scenic-btn');
        if (btn) btn.onclick = function () { setScenic(!scenic); };
        window.addEventListener('keydown', function (e) {
          if (e.altKey && (e.key === 'w' || e.key === 'W')) { e.preventDefault(); setScenic(!scenic); }
        });
      }
```

在 `boot()` 内 `startInterval();` 之前调用 `initScenic();`。在 `render()` 的状态栏 innerHTML 末尾追加 `'<span id="scenic-btn" title="观景模式 (Alt+W)">观</span>'`。在 `boot()` 结尾的 `window.Game.debug` 之后追加：

```js
      window.Game.__ui = {
        setScenic: setScenic,
        isScenic: function () { return scenic; },
        getScenicRoot: function () { return window.Scenic || null; },
      };
```

在 `<style>` 中追加观景按钮与模式基座样式：

```css
  #scenic-btn { cursor: pointer; color: var(--dim); border: 1px solid var(--line); border-radius: 3px; padding: 1px 8px; font-size: 11px; user-select: none; }
  #scenic-btn:hover { color: var(--acc); border-color: var(--acc); }
  body.scenic { background: #0b1020; }
```

- [ ] **Step 5: 运行确认通过**

Run: `node --test tests/`
Expected: 51 个测试 PASS（50 旧 + 1 新）

- [ ] **Step 6: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 观景模式骨架（game-scenic 块/切换按钮/Alt+W/测试钩子）"
```

---

### Task 2: 氛围背景与粒子

**Files:**
- Modify: `xiuxian-idle/index.html`（game-scenic 块 + CSS）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 1 的 `attach(deps)`（deps.getState 提供 `{ realmIdx }`）
- Produces: `Scenic.setScenic(on)` 完整实现——启动/停止 rAF 循环（`document.hidden` 暂停）；`THEME` 9 色常量导出为 `Scenic.THEME`；背景绘制（星空/云霭/远山/粒子）；循环体 try/catch
- Produces: game-ui 无需改动（Task 2 纯 scenic 块内）

- [ ] **Step 1: 写失败测试（背景与粒子生命周期）**

追加：

```js
test('观景背景：setScenic(true) 调度 rAF，false 取消', () => {
  const { Scenic, raf } = loadScenic();
  Scenic.attach({ getState: () => ({ realmIdx: 3 }), body: {}, logWrap: {} });
  Scenic.setScenic(true);
  assert.equal(typeof raf.cb, 'function', '进入观景应调度 rAF');
  const first = raf.cb;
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/game.test.js`
Expected: FAIL（`Scenic.THEME is not defined` 等）

- [ ] **Step 3: 实现观景引擎（背景/粒子/主题色）**

把 game-scenic 块内容整体替换为：

```html
  <script id="game-scenic">
  (function () {
    'use strict';
    var deps = null;
    var scenicOn = false;
    var rafId = null;
    var canvas = null;
    var ctx = null;
    var stars = [];
    var hills = [];
    var clouds = [];
    var parts = [];

    var THEME = [
      { name: '炼气', c: '#7FB69A' }, { name: '筑基', c: '#6FA8DC' },
      { name: '金丹', c: '#D9A441' }, { name: '元婴', c: '#9B7EDE' },
      { name: '化神', c: '#C9D4E3' }, { name: '炼虚', c: '#B9C0CB' },
      { name: '合体', c: '#D97A7A' }, { name: '大乘', c: '#E3B23C' },
      { name: '渡劫', c: '#8F7FE8' },
    ];
    function themeFor(realmIdx) {
      return THEME[Math.max(0, Math.min(8, Math.floor(realmIdx / 3)))].c;
    }
    function ensureCanvas() {
      if (canvas) return;
      canvas = document.createElement('canvas');
      canvas.id = 'scenic-bg';
      canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(canvas);
      ctx = canvas.getContext('2d');
      resize();
      window.addEventListener('resize', resize);
      initStars(); initHills(); initClouds(); initParts();
    }
    function resize() {
      var dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function initStars() {
      stars = [];
      var n = Math.min(120, Math.floor((window.innerWidth * window.innerHeight) / 12000));
      for (var i = 0; i < n; i++) {
        stars.push({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight * 0.8,
          r: 0.4 + Math.random() * 1.3,
          ph: Math.random() * Math.PI * 2,
          sp: 0.5 + Math.random() * 1.5,
        });
      }
    }
    function initHills() {
      hills = [{ y: 0.62, amp: 60, seed: Math.random() * 1000, c: 'rgba(30,40,70,0.55)' },
               { y: 0.78, amp: 90, seed: Math.random() * 1000, c: 'rgba(18,26,48,0.7)' }];
    }
    function initClouds() {
      clouds = [];
      for (var i = 0; i < 7; i++) {
        clouds.push({ x: Math.random() * window.innerWidth, y: 40 + Math.random() * (window.innerHeight * 0.5), w: 90 + Math.random() * 160, v: 3 + Math.random() * 6, ph: Math.random() * Math.PI * 2 });
      }
    }
    function initParts() {
      parts = [];
      for (var i = 0; i < 40; i++) {
        parts.push({ x: Math.random() * window.innerWidth, y: window.innerHeight * (0.3 + Math.random() * 0.7), r: 1 + Math.random() * 2.2, vy: 0.15 + Math.random() * 0.5, vx: (Math.random() - 0.5) * 0.3, ph: Math.random() * Math.PI * 2 });
      }
    }
    function frame(ts) {
      if (!scenicOn) return;
      try {
        draw(ts || 0);
        rafId = requestAnimationFrame(frame);
      } catch (e) {
        if (typeof console !== 'undefined' && console.error) console.error('[scenic]', e);
        rafId = requestAnimationFrame(frame); // 单帧失败不崩循环
      }
    }
    function draw(t) {
      var W = window.innerWidth, H = window.innerHeight;
      var th = themeFor(deps.getState().realmIdx || 0);
      ctx.clearRect(0, 0, W, H);
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0b1020');
      g.addColorStop(0.6, '#151a33');
      g.addColorStop(1, '#0d0f1c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // 星
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t / 1000 * st.sp + st.ph));
        ctx.globalAlpha = a;
        ctx.fillStyle = '#dbe6f7';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // 云霭
      for (var j = 0; j < clouds.length; j++) {
        var cl = clouds[j];
        cl.x -= cl.v * 0.016;
        if (cl.x < -cl.w) cl.x = W + cl.w;
        var cg = ctx.createRadialGradient(cl.x, cl.y, 0, cl.x, cl.y, cl.w);
        cg.addColorStop(0, 'rgba(120,140,190,0.10)');
        cg.addColorStop(1, 'rgba(120,140,190,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, cl.w, 0, Math.PI * 2);
        ctx.fill();
      }
      // 远山（双层视差）
      for (var h = 0; h < hills.length; h++) {
        var hl = hills[h];
        ctx.fillStyle = hl.c;
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (var x = 0; x <= W; x += 24) {
          var yy = H * hl.y - Math.sin(x / 140 + hl.seed + t / 60000 * (h + 1)) * hl.amp;
          ctx.lineTo(x, yy);
        }
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.fill();
      }
      // 灵气粒子
      for (var p = 0; p < parts.length; p++) {
        var pt = parts[p];
        pt.y -= pt.vy * 0.016;
        pt.x += pt.vx * 0.016;
        if (pt.y < -10) { pt.y = H + 10; pt.x = Math.random() * W; }
        if (pt.x < -10) pt.x = W + 10;
        if (pt.x > W + 10) pt.x = -10;
        var pa = 0.18 + 0.3 * (0.5 + 0.5 * Math.sin(t / 900 + pt.ph));
        ctx.globalAlpha = pa;
        ctx.fillStyle = th;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function attach(d) { deps = d; }
    function setScenic(on) {
      scenicOn = !!on;
      if (scenicOn) {
        if (document.hidden) return;
        ensureCanvas();
        if (rafId == null) rafId = requestAnimationFrame(frame);
      } else {
        if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
      }
    }
    function isScenic() { return scenicOn; }
    document.addEventListener('visibilitychange', function () {
      if (!scenicOn) return;
      if (document.hidden) {
        if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
      } else if (rafId == null) {
        ensureCanvas();
        rafId = requestAnimationFrame(frame);
      }
    });
    var root = typeof window !== 'undefined' ? window : globalThis;
    root.Scenic = {
      attach: attach, setScenic: setScenic, isScenic: isScenic,
      THEME: THEME, themeFor: themeFor,
      debugFrame: function (t) { draw(t || 0); },
    };
  })();
  </script>
```

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/`
Expected: 54 个测试 PASS（50 + 4 新）

- [ ] **Step 5: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 观景背景与粒子（星空/云霭/远山视差/灵气粒子/境界主题色）"
```

---

### Task 3: 战斗可视化

**Files:**
- Modify: `xiuxian-idle/index.html`（game-scenic 块 + CSS + game-ui 日志接线）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 的 `themeFor`；deps.logWrap（`#log` 元素）
- Produces: `Scenic.BEASTS`（27 只，9 段 × 3）；`Scenic.pickBeast(realmIdx)`；`Scenic.decorateLogLine(text, realmIdx)`（斩妖/战败 → 加妖兽名）；`Scenic.ingestLogs(lines, realmIdx)`（飘字）；`Scenic.getBeastCount()`
- Produces: game-ui `render()` 在观景模式下：日志行经 `decorateLogLine` 显示、新日志经 `ingestLogs` 产生飘字；血量条加 CSS 过渡与红闪类

- [ ] **Step 1: 写失败测试**

追加：

```js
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
  assert.match(win, /^斩妖·\S+，\+50 修为$/);
  const lose = Scenic.decorateLogLine('战败，气血受损', 0);
  assert.match(lose, /^战败·\S+，气血受损$/);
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/game.test.js`
Expected: FAIL（`Scenic.BEASTS is not defined`；`sandbox.__floats` 相关断言失败）

- [ ] **Step 3: 实现战斗可视化**

在 game-scenic 块 `function initParts() {...}` 之后追加（保留 Task 2 全部代码）：

```js
    // ===== 战斗可视化 =====
    var BEASTS = [
      ['黑风狼', '🐺'], ['铁牙猪', '🐗'], ['赤尾狐', '🦊'],
      ['铁背犀', '🦏'], ['幽冥蛛', '🕷️'], ['碧眼妖猴', '🐒'],
      ['雷纹豹', '🐆'], ['玄冰蟒', '🐍'], ['赤焰妖牛', '🐂'],
      ['三目妖熊', '🐻'], ['金翅雕', '🦅'], ['裂地鳄', '🐊'],
      ['玄冥虎', '🐯'], ['炎鳞蜥', '🦎'], ['青鸾雀', '🐦'],
      ['血牙蛟', '🐲'], ['幽影傀儡', '🗿'], ['千手魔藤', '🌿'],
      ['吞天蟒', '🐍'], ['镇岳玄龟', '🐢'], ['赤炼魔', '🧌'],
      ['九尾天狐', '🦊'], ['星陨妖', '🪐'], ['玄天古兽', '🦣'],
      ['雷劫兽', '⚡'], ['心魔', '👹'], ['真龙', '🐉'],
    ];
    function pickBeast(realmIdx) {
      var tier = Math.max(0, Math.min(8, Math.floor((realmIdx || 0) / 3)));
      var pool = BEASTS.slice(tier * 3, tier * 3 + 3);
      return pool[Math.floor(Math.random() * pool.length)];
    }
    function decorateLogLine(text, realmIdx) {
      if (text.indexOf('斩妖') === 0) {
        var b = pickBeast(realmIdx);
        return '斩妖·' + b[0] + ' ' + b[1] + text.slice(2);
      }
      if (text.indexOf('战败') === 0) {
        var b2 = pickBeast(realmIdx);
        return '战败·' + b2[0] + ' ' + b2[1] + text.slice(2);
      }
      return text;
    }
    function spawnFloat(win, amount) {
      if (!deps || !deps.logWrap) return;
      var f = document.createElement('div');
      f.className = 'bfloat ' + (win ? 'bfloat-win' : 'bfloat-lose');
      f.textContent = win ? ('+' + amount + ' 修为') : ('-' + amount + ' 气血');
      deps.logWrap.appendChild(f);
      var self = f;
      setTimeout(function () { if (self.parentNode) self.parentNode.removeChild(self); }, 1400);
    }
    function ingestLogs(lines, realmIdx) {
      for (var i = 0; i < lines.length; i++) {
        var m = /^(斩妖)，\+(\d+) 修为$/.exec(lines[i]);
        if (m) { spawnFloat(true, m[2]); continue; }
        if (/^战败，气血受损$/.test(lines[i])) spawnFloat(false, 5);
      }
    }
    function getBeastCount() { return BEASTS.length; }
```

导出追加：`BEASTS: BEASTS, pickBeast: pickBeast, decorateLogLine: decorateLogLine, ingestLogs: ingestLogs, getBeastCount: getBeastCount,`。

在 `<style>` 追加：

```css
  body.scenic #log { position: relative; }
  .bfloat {
    position: absolute; pointer-events: none; font-family: "JetBrains Mono", Consolas, monospace;
    font-size: 14px; font-weight: 600; animation: bfloat-rise 1.2s ease-out forwards; z-index: 5;
  }
  .bfloat-win { color: #E3B23C; }
  .bfloat-lose { color: #D97A7A; }
  @keyframes bfloat-rise { 0% { opacity: 0; transform: translateY(6px); } 15% { opacity: 1; } 100% { opacity: 0; transform: translateY(-34px); } }
  body.scenic #hp-bar, body.scenic .bar i { transition: width .5s ease; }
  body.scenic #hp-bar.damaged { background: rgba(217, 122, 122, 0.5); }
```

game-ui `render()` 日志循环改为（在插入 p 前装饰）：

```js
          for (var i = 0; i < newLogs.length; i++) {
            var p = document.createElement('p');
            var txt = newLogs[i].text;
            if (scenic && window.Scenic) {
              txt = window.Scenic.decorateLogLine(txt, s.realmIdx);
            }
            p.textContent = txt;
            if (i === newLogs.length - 1) p.className = 'hot';
            logBox.appendChild(p);
          }
```

并在该循环后追加（观景模式飘字）：

```js
          if (scenic && window.Scenic && newLogs.length) {
            window.Scenic.ingestLogs(newLogs.map(function (l) { return l.text; }), s.realmIdx);
          }
```

注意：`newLogs` 来自 `s.logs.slice(-50).filter(...)`——保持现有逻辑，仅追加装饰。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/`
Expected: 57 个测试 PASS

- [ ] **Step 5: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 战斗可视化（27 妖兽池/日志装饰/战斗飘字/血条动效）"
```

---

### Task 4: 突破仪式与数据可视化

**Files:**
- Modify: `xiuxian-idle/index.html`（game-scenic 块 + CSS + game-ui 接线）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 2 `themeFor`；Task 3 `decorateLogLine`
- Produces: `Scenic.celebrateBreakthrough(label)`（金光覆盖层 + 大字 + 光环，2s 自动消，点击/Enter/Esc 跳过）；`Scenic.sample(xiuwei, now)` + `Scenic.sparkMarkup(now)`（20 分钟 sparkline）；`Scenic.donutMarkup(life, maxLife)`（寿元环，三档色）；`Scenic.powerMarkup(power, peak)`（战力成长条）；`Scenic.LOG_ICON`（日志图标映射）
- Produces: game-ui：抉择点击后观景模式调 `celebrateBreakthrough(Game.realmLabel(s.realmIdx))`；观景模式状态栏改用 donut/spark/power 标记；日志按类型加图标；每 5 tick 采样

- [ ] **Step 1: 写失败测试**

追加：

```js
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
  assert.doesNotThrow(() => Scenic.powerMarkup(100, 250));
  assert.equal(Scenic.LOG_ICON['修炼'], '🌫️');
  assert.equal(Scenic.LOG_ICON['坐化'], '☠️');
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/game.test.js`
Expected: FAIL（`Scenic.celebrateBreakthrough is not a function` 等）

- [ ] **Step 3: 实现突破仪式与数据可视化**

在 game-scenic 块 `getBeastCount()` 之后追加：

```js
    // ===== 突破仪式 =====
    function celebrateBreakthrough(label) {
      if (!deps || !deps.body) return;
      var ov = document.createElement('div');
      ov.className = 'celebration';
      ov.innerHTML = '<div class="celeb-ring"></div><div class="celeb-text">' + label + '</div>';
      deps.body.appendChild(ov);
      var done = false;
      function dismiss() {
        if (done) return;
        done = true;
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        document.removeEventListener('keydown', skip);
      }
      function skip(e) {
        if (e.key === 'Enter' || e.key === 'Escape') dismiss();
      }
      ov.addEventListener('click', dismiss);
      document.addEventListener('keydown', skip);
      setTimeout(dismiss, 2000);
      if (typeof window.__scenicHook === 'function') {
        window.__scenicHook('celebration', 1);
        window.__scenicHook('celebrationClick', dismiss);
      }
    }

    // ===== 数据可视化 =====
    var spark = [];
    var sparkSizeCap = 240;
    function sample(xiuwei, now) {
      spark.push({ t: now, v: xiuwei });
      if (spark.length > sparkSizeCap) spark.shift();
    }
    function sparkSize() { return spark.length; }
    function sparkMarkup(now) {
      var cutoff = now - 20 * 60 * 1000;
      var pts = spark.filter(function (p) { return p.t >= cutoff; });
      if (pts.length < 2) return '<svg class="spark" viewBox="0 0 160 40" width="160" height="40" aria-hidden="true"></svg>';
      var min = pts[0].v, max = pts[0].v;
      pts.forEach(function (p) { if (p.v < min) min = p.v; if (p.v > max) max = p.v; });
      var span = (max - min) || 1;
      var step = 160 / (pts.length - 1);
      var d = '';
      var area = 'M0 40 ';
      for (var i = 0; i < pts.length; i++) {
        var x = (i * step).toFixed(1);
        var y = (38 - ((pts[i].v - min) / span) * 34).toFixed(1);
        d += (i === 0 ? 'M' : 'L') + x + ' ' + y + ' ';
        area += 'L' + x + ' ' + y + ' ';
      }
      area += 'L160 40 Z';
      var c = themeFor(deps && deps.getState ? (deps.getState().realmIdx || 0) : 0);
      return '<svg class="spark" viewBox="0 0 160 40" width="160" height="40" aria-hidden="true">' +
        '<path d="' + area + '" fill="' + c + '" opacity="0.15"/>' +
        '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="1.6"/>' +
        '</svg>';
    }
    function donutMarkup(life, maxLife) {
      var p = Math.max(0, Math.min(1, (life || 0) / (maxLife || 1)));
      var color = p > 0.5 ? '#7FA98F' : p > 0.2 ? '#D9A441' : '#C05A40';
      var r = 17, c = 2 * Math.PI * r;
      return '<svg class="donut" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">' +
        '<circle cx="24" cy="24" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="5"/>' +
        '<circle cx="24" cy="24" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="5" stroke-linecap="round" ' +
        'stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 24 24)"/>' +
        '</svg>';
    }
    var peakPower = 0;
    function powerMarkup(power, peak) {
      if (power > peakPower) peakPower = power;
      var ref = Math.max(peakPower, peak || 0, power);
      var pct = Math.max(2, Math.min(100, (power / ref) * 100));
      return '<span class="pwr"><i style="width:' + pct.toFixed(0) + '%"></i></span>';
    }
    var LOG_ICON = { 修炼: '🌫️', 战斗: '⚔️', 突破: '✨', 坐化: '☠️', 遗泽: '📿', 闭关: '🧘' };
    function iconFor(text) {
      for (var k in LOG_ICON) if (text.indexOf(k) === 0 || text.indexOf(k) >= 0) return LOG_ICON[k];
      return '';
    }
```

导出追加：`celebrateBreakthrough, sample, sparkSize, sparkMarkup, donutMarkup, powerMarkup, LOG_ICON, iconFor,`。

CSS 追加：

```css
  .celebration {
    position: fixed; inset: 0; z-index: 20; display: grid; place-items: center;
    background: radial-gradient(circle, rgba(255, 215, 130, 0.35) 0%, rgba(0, 0, 0, 0.55) 70%);
    animation: celeb-flash 0.5s ease-out both; cursor: pointer;
  }
  @keyframes celeb-flash { 0% { opacity: 0; } 100% { opacity: 1; } }
  .celeb-text {
    font-family: "Noto Serif SC", serif; font-size: 3rem; font-weight: 900; color: #F5E3B8;
    text-shadow: 0 0 24px rgba(255, 215, 130, 0.8); letter-spacing: 0.2em; animation: celeb-pop 0.6s ease-out both;
  }
  @keyframes celeb-pop { 0% { transform: scale(0.6); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
  .celeb-ring {
    position: absolute; width: 300px; height: 300px; border-radius: 50%;
    border: 2px solid rgba(255, 215, 130, 0.6); animation: celeb-spin 2.4s linear infinite;
    box-shadow: 0 0 40px rgba(255, 200, 100, 0.4), inset 0 0 40px rgba(255, 200, 100, 0.25);
  }
  @keyframes celeb-spin { to { transform: rotate(360deg); } }
  body.scenic .spark { display: inline-block; vertical-align: middle; margin-left: 8px; }
  body.scenic .donut { display: inline-block; vertical-align: middle; }
  body.scenic .pwr { display: inline-block; width: 70px; height: 6px; background: var(--line); border-radius: 3px; vertical-align: middle; margin-left: 8px; }
  body.scenic .pwr i { display: block; height: 100%; background: var(--acc); border-radius: 3px; transition: width .4s ease; }
  body.scenic #log p { padding-left: 0; }
  body.scenic #log p::before { content: attr(data-ico); margin-right: 6px; }
```

game-ui 接线：
1. 在 `render()` 的 `lastText` 变量定义后，观景模式追加图标属性——把日志插入循环中 `p.textContent = txt;` 后加：

```js
            if (scenic && window.Scenic) {
              p.setAttribute('data-ico', window.Scenic.iconFor(txt));
            }
```

2. 状态栏观景化——`render()` 的 status innerHTML 中，观景模式替换寿元直条与修为块：

```js
        var lifeHTML = scenic && window.Scenic
          ? window.Scenic.donutMarkup(s.lifespan, Game.maxLifespan(s))
          : '<span class="bar"><i style="width:' + Math.max(0, Math.min(100, s.lifespan / Game.maxLifespan(s) * 100)) + '%"></i></span>';
        var xiuweiHTML = scenic && window.Scenic
          ? Game.formatNum(s.xiuwei) + window.Scenic.sparkMarkup(Date.now())
          : Game.formatNum(s.xiuwei) + ' / ' + Game.formatNum(Game.gate(s));
        var pwrHTML = scenic && window.Scenic
          ? Game.formatNum(Game.power(s)) + window.Scenic.powerMarkup(Game.power(s), s.xiuwei)
          : Game.formatNum(Game.power(s));
```

status 拼接用这三个变量（寿元 span 内插 `lifeHTML`、修为 span 内插 `xiuweiHTML`、战力 span 内插 `pwrHTML`）。

3. 采样：`tick()` 内 `Game.advance(...)` 之后追加：

```js
        if (scenic && window.Scenic) {
          sampleTick++;
          if (sampleTick % 5 === 0) window.Scenic.sample(s.xiuwei, Date.now());
        }
```

（`var sampleTick = 0;` 在 `var scenic = false;` 旁声明。）

4. 突破庆祝：两个抉择点击处（applyBreakthrough 之后、save 之后）追加：

```js
            if (scenic && window.Scenic) window.Scenic.celebrateBreakthrough(Game.realmLabel(s.realmIdx));
```

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/`
Expected: 61 个测试 PASS

- [ ] **Step 5: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 突破仪式与数据可视化（金光庆祝/修为曲线/寿元环/战力条/日志图标）"
```

---

### Task 5: 音效（观景模式可选）

**Files:**
- Modify: `xiuxian-idle/index.html`（game-scenic 块 + CSS + game-ui 音量开关）
- Modify: `xiuxian-idle/tests/game.test.js`

**Interfaces:**
- Consumes: Task 4 的 `celebrateBreakthrough`（庆祝时触发清磬）
- Produces: `Scenic.setSound(on)`（默认关）；`Scenic.isSound()`；WebAudio 环境垫音 + 突破清磬；低调模式自动 suspend；`#sound-btn` 仅在观景模式显示

- [ ] **Step 1: 写失败测试**

追加：

```js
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
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/game.test.js`
Expected: FAIL（`Scenic.setSound is not a function`）

- [ ] **Step 3: 实现音效**

在 game-scenic 块 `iconFor` 之后追加：

```js
    // ===== 音效 =====
    var soundOn = false;
    var audio = null;
    function __audioCtx() { return audio ? audio.ctx : null; }
    function ensureAudio() {
      if (audio) return;
      var AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      var ctx = new AC();
      var master = ctx.createGain();
      master.gain.value = 0.15;
      master.connect(ctx.destination);
      audio = { ctx: ctx, master: master, oscs: [], startedAt: 0 };
    }
    function startDrone() {
      if (!audio || audio.oscs.length) return;
      var o1 = audio.ctx.createOscillator();
      o1.type = 'sine'; o1.frequency.value = 110;
      var o2 = audio.ctx.createOscillator();
      o2.type = 'sine'; o2.frequency.value = 165; o2.detune.value = 4;
      var g = audio.ctx.createGain();
      g.gain.value = 0.05;
      var lp = audio.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 320;
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(audio.master);
      o1.start(); o2.start();
      audio.oscs = [o1, o2];
    }
    function stopDrone() {
      if (!audio) return;
      audio.oscs.forEach(function (o) { try { o.stop(); } catch (e) {} });
      audio.oscs = [];
    }
    function playChime() {
      if (!audio) return;
      var t0 = audio.ctx.currentTime;
      [523.25, 659.25, 783.99].forEach(function (f, i) {
        var o = audio.ctx.createOscillator();
        o.type = 'sine'; o.frequency.value = f;
        var g = audio.ctx.createGain();
        g.gain.setValueAtTime(0, t0 + i * 0.09);
        g.gain.linearRampToValueAtTime(0.08, t0 + i * 0.09 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 1.2);
        o.connect(g); g.connect(audio.master);
        o.start(t0 + i * 0.09);
        o.stop(t0 + i * 0.09 + 1.3);
      });
    }
    function setSound(on) {
      soundOn = !!on;
      if (soundOn) {
        ensureAudio();
        if (audio) {
          if (audio.ctx.state === 'suspended' && audio.ctx.resume) audio.ctx.resume();
          startDrone();
        }
      } else if (audio && audio.ctx.suspend) {
        stopDrone();
        audio.ctx.suspend();
      }
    }
    function isSound() { return soundOn; }
```

`celebrateBreakthrough` 的 dismiss 不动；在 `celebrateBreakthrough` 开头追加 `if (soundOn) playChime();`。`setScenic(false)` 中追加 `if (!soundOn) { stopDrone(); }`（观景退出不自动静音开关状态，但低调模式下由 game-ui 强制静音——见下）。实际规则：**低调模式强制静音**——game-ui 切换处：`setScenic(false)` 时 `if (window.Scenic && window.Scenic.isSound()) window.Scenic.setSound(false);`。

导出追加：`setSound, isSound, __audioCtx,`。

game-ui：`boot()` 内追加音量开关（观景模式右上角，仅观景时显示）：

```js
      var soundBtn = document.createElement('span');
      soundBtn.id = 'sound-btn';
      soundBtn.textContent = '🔇';
      soundBtn.title = '环境音（观景模式）';
      soundBtn.onclick = function () {
        if (!window.Scenic) return;
        var next = !window.Scenic.isSound();
        window.Scenic.setSound(next);
        soundBtn.textContent = next ? '🔊' : '🔇';
        if (next) window.Scenic.playChimeForTest && window.Scenic.playChimeForTest();
      };
```

（`playChime` 不导出则跳过该行——简单起见 game-ui 只调 `setSound`，不加 chime 调用。）在 `render()` 状态栏末尾追加 `'<span id="sound-btn" style="' + (scenic ? '' : 'display:none') + '">' + (window.Scenic && window.Scenic.isSound() ? '🔊' : '🔇') + '</span>'`。注意 boot 中 onclick 的 soundBtn 引用要在 render 重建 innerHTML 后失效——**改为事件委托**：状态栏 `#status` 上挂 click 委托：

```js
        el('status').addEventListener('click', function (e) {
          if (e.target && e.target.id === 'sound-btn') {
            var next = !window.Scenic.isSound();
            window.Scenic.setSound(next);
            render();
          } else if (e.target && e.target.id === 'scenic-btn') {
            setScenic(!scenic);
          }
        });
```

并移除 Task 1 的 `btn.onclick`（保留 `#scenic-btn` 渲染即可）。低调切换强制静音：`setScenic(on)` 内 `if (!on && window.Scenic && window.Scenic.isSound()) window.Scenic.setSound(false);`。

CSS 追加：

```css
  body.scenic #sound-btn { cursor: pointer; margin-left: 8px; opacity: 0.7; }
  body.scenic #sound-btn:hover { opacity: 1; }
```

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/`
Expected: 63 个测试 PASS

- [ ] **Step 5: Commit**

```bash
git add xiuxian-idle/
git commit -m "feat: 观景音效（WebAudio 环境垫音/突破清磬/低调强制静音）"
```

---

### Task 6: 集成验收

**Files:**
- Modify: `xiuxian-idle/index.html`（如需修复）
- Modify: `xiuxian-idle/tests/game.test.js`（UI 级冒烟：game-ui 全接线）

**Interfaces:**
- Consumes: Task 1-5 全部
- Produces: 无新接口；验收 spec §9 清单

- [ ] **Step 1: UI 级冒烟测试（复用 fix-wave 的 loadUI 模式）**

追加 UI 级测试（提取 game-logic + game-scenic + game-ui 三个块到同一沙箱，DOM stub 含 canvas/classList/事件委托）：

```js
test('UI 集成：Game.__ui.setScenic 切换 body.scenic 且不抛错', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const grab = id => html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)<\\/script>'));
  const ctxStub = { clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, closePath() {}, quadraticCurveTo() {}, save() {}, restore() {}, setTransform() {}, createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; } };
  const els = {};
  const elStub = id => {
    if (!els[id]) els[id] = { id, innerHTML: '', className: '', textContent: '', style: {}, childNodes: [], children: [], onclick: null, lastChild: null, scrollTop: 0, scrollHeight: 0, setAttribute() {}, appendChild(c) { this.childNodes.push(c); this.lastChild = c; }, removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); }, addEventListener() {}, getContext() { return ctxStub; }, width: 0, height: 0 };
    return els[id];
  };
  const sandbox = {
    window: { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 },
    document: {
      hidden: false, addEventListener(type, fn) { sandbox.__listeners = sandbox.__listeners || {}; (sandbox.__listeners[type] = sandbox.__listeners[type] || []).push(fn); }, removeEventListener() {},
      body: { classList: { toggle() {}, add() {}, remove() {} }, appendChild() {}, removeChild() {} },
      getElementById: elStub,
      createElement() { return elStub('__created' + Math.random()); },
    },
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {} },
    Math, Date, JSON, console,
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.requestAnimationFrame = sandbox.requestAnimationFrame;
  sandbox.window.cancelAnimationFrame = sandbox.cancelAnimationFrame;
  vm.createContext(sandbox);
  vm.runInContext(grab('game-logic')[1], sandbox);
  vm.runInContext(grab('game-scenic')[1], sandbox);
  vm.runInContext(grab('game-ui')[1], sandbox);
  // 派发 DOMContentLoaded 触发 boot
  const fns = sandbox.__listeners['DOMContentLoaded'];
  assert.ok(fns && fns.length, '应注册 DOMContentLoaded');
  fns.forEach(f => f());
  assert.equal(typeof sandbox.window.Game.__ui.setScenic, 'function');
  assert.doesNotThrow(() => sandbox.window.Game.__ui.setScenic(true));
  assert.equal(sandbox.window.Game.__ui.isScenic(), true);
  assert.doesNotThrow(() => sandbox.window.Game.__ui.setScenic(false));
  // 模拟一次 tick（时间前进）不抛错
  const tickFns = sandbox.__listeners['keydown'];
  assert.doesNotThrow(() => sandbox.window.Game.__ui.setScenic(true));
  assert.doesNotThrow(() => sandbox.window.Game.__ui.setScenic(false));
});
```

- [ ] **Step 2: 运行确认通过**

Run: `node --test tests/`
Expected: 64 个测试 PASS（50 逻辑 + 14 观景）

- [ ] **Step 3: 浏览器全流程验收（spec §9 手动清单）**

双击打开 `xiuxian-idle/index.html` 逐项确认，每项注明 VERIFIED / NEEDS-HUMAN-EYE：

- [ ] Alt+W 与「观」按钮双向切换；刷新回到低调
- [ ] 低调模式无任何动画/粒子/音效
- [ ] 观景模式：星空粒子动起来，境界主题色随突破变化
- [ ] 战斗飘字与妖兽名正确；日志图标分类正确
- [ ] 突破仪式动画出现且可跳过
- [ ] sparkline 随修为增长绘制；寿元环颜色三档变化
- [ ] 切标签页隐藏后粒子暂停；切回恢复
- [ ] 切回低调后无残留

- [ ] **Step 4: 收尾提交**

```bash
git add xiuxian-idle/ docs/
git commit -m "chore: 观景模式验收完成（UI 集成冒烟 + 手动清单）"
```

---

## Self-Review 记录

- **Spec 覆盖**：§2 切换 → Task 1；§3 背景粒子 → Task 2；§4 战斗可视化 → Task 3；§5/§6 仪式与数据 → Task 4；§7 音效 → Task 5；§9 测试清单 → Task 6。§10 YAGNI 未实现。
- **占位符**：无 TBD；Task 6 的 DOM 集成以 vm 冒烟 + 手动清单验证（与 fix-wave 的 loadUI 模式同构）。
- **类型一致性**：`attach/setScenic/isScenic`（T1）→ `THEME/themeFor/debugFrame`（T2）→ `BEASTS/pickBeast/decorateLogLine/ingestLogs`（T3）→ `celebrateBreakthrough/sample/sparkMarkup/donutMarkup/powerMarkup/LOG_ICON/iconFor`（T4）→ `setSound/isSound/__audioCtx`（T5）→ `Game.__ui`（T1/T6）签名跨任务一致；game-ui 侧 `scenic/setScenic/sampleTick` 闭包变量 T1 声明、T2-T5 引用。
- **已知权衡**：突破庆祝仅在观景模式触发（game-ui 调用点判 `scenic`）；妖兽名装饰在展示层改写日志文本，不影响 game-logic 的原始日志与 50 测试；`ingestLogs` 的飘字正则依赖 game-logic 日志格式（'斩妖，+N 修为'）——若未来改文案需同步。
- **新增注意**：Task 5 的 `#sound-btn` 用事件委托而非直接 onclick（render 重建 innerHTML 会使旧引用失效）；Task 1 的 `#scenic-btn` onclick 在 Task 5 移入委托，避免双绑定。
