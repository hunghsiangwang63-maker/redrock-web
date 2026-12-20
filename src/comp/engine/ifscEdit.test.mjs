// 以「直接執行舊系統 index.html 內的原函式」當標準答案，隨機動作序列逐步比對。
// 執行：node --test src/comp/engine/ifscEdit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import os from 'node:os';
import * as E from './ifscEdit.js';

const HTML = process.env.COMP_INDEX_HTML || path.join(os.homedir(), 'Downloads/redrock-comp/public/index.html');
const src = fs.readFileSync(HTML, 'utf8');

// 抽出舊函式原始碼（從 window.modalIfscZone 到 submitIfscModal 結尾）＋ initScoreModalLocal 的 ifsc 分支、calcP、blankIfscProblem
function slice(startMarker, endMarker) {
  const a = src.indexOf(startMarker); if (a < 0) throw new Error('找不到 ' + startMarker);
  const b = src.indexOf(endMarker, a); if (b < 0) throw new Error('找不到 ' + endMarker);
  return src.slice(a, b);
}
const modalCode = slice('window.modalIfscZone=function', 'function renderSpiderModalRoute');
const calcPCode = slice('function calcP(p)', 'function calcIfscTot');
const blankCode = slice('function blankIfscProblem()', 'function makeIfscRound');
const initCode = (() => { const s = slice('function initScoreModalLocal()', 'function renderScoreModalHeader'); return s; })();

function makeLegacy() {
  const win = {};
  const ctx = {
    window: win, console,
    scoreModalState: null,
    S: { athletes: { x: {} } },
    scoreLocked: () => false,
    renderScoreModalBody() {}, renderScoreWrap() {}, renderScoreModalHeader() {}, renderLive() {}, renderRanking() {},
    currentPage: '', closeScoreModal() {}, saveScoreField() {},
    getRumbleEntry: () => ({}), getIfscPS: () => [], ensureIfscScore() {}, scores: { x: { Q: [{}] } },
  };
  vm.createContext(ctx);
  vm.runInContext(calcPCode + blankCode + 'var ifscModalLocked=function(){return false;};\n' + modalCode.replace(/function ifscModalLocked[\s\S]*?\n}\n/, ''), ctx);
  // initScoreModalLocal 需要 getIfscPS：由測試提供
  vm.runInContext(initCode, ctx);
  return { ctx, win };
}

// 可重現的亂數
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const ACTIONS = [
  ['zone', (win) => win.modalIfscZone(), E.toggleZone],
  ['top', (win) => win.modalIfscTop(), E.toggleTop],
  ['tried', (win) => win.modalIfscTried(), E.toggleTried],
  ['fails+', (win) => win.modalIfscFails(1), (l) => E.adjustFails(l, 1)],
  ['fails-', (win) => win.modalIfscFails(-1), (l) => E.adjustFails(l, -1)],
  ['topAtt+', (win) => win.modalIfscAdj('top', 1), (l) => E.adjustAttempts(l, 'top', 1)],
  ['topAtt-', (win) => win.modalIfscAdj('top', -1), (l) => E.adjustAttempts(l, 'top', -1)],
  ['zoneAtt+', (win) => win.modalIfscAdj('zone', 1), (l) => E.adjustAttempts(l, 'zone', 1)],
  ['zoneAtt-', (win) => win.modalIfscAdj('zone', -1), (l) => E.adjustAttempts(l, 'zone', -1)],
];

test('隨機動作序列：新函式與舊程式每一步的暫存狀態完全一致', () => {
  const { ctx, win } = makeLegacy();
  const rand = rng(20261214);
  let steps = 0;
  for (let run = 0; run < 3000; run++) {
    // 起始狀態：空白或隨機既有資料
    const start = run % 3 === 0 ? {} : { top: rand() < .3, zone: rand() < .5, topAttempts: 1 + Math.floor(rand() * 4), zoneAttempts: 1 + Math.floor(rand() * 3), fails: Math.floor(rand() * 4), tried: rand() < .3 };
    let loc = E.initLocal(start);
    ctx.scoreModalState = { id: 'x', round: 'Q', activePi: 0, mode: 'ifsc', local: { ...loc } };
    const len = 1 + Math.floor(rand() * 12);
    const trail = [];
    for (let i = 0; i < len; i++) {
      const [name, runLegacy, runNew] = ACTIONS[Math.floor(rand() * ACTIONS.length)];
      trail.push(name);
      runLegacy(win);
      loc = runNew(loc);
      assert.deepEqual(loc, ctx.scoreModalState.local, `起始 ${JSON.stringify(start)} 動作 ${trail.join(',')}`);
      steps++;
    }
  }
  assert.ok(steps > 10000);
});

test('送出轉換 toStored 與舊 submitIfscModal 一致', () => {
  const m = /scores\[st\.id\]\[st\.round\]\[st\.activePi\]=\{([^}]*)\}/.exec(src);
  assert.ok(m, '找不到舊版送出物件');
  const legacySubmit = new Function('st', `return {${m[1]}};`);
  const rand = rng(7);
  for (let i = 0; i < 2000; i++) {
    const loc = { top: rand() < .4, zone: rand() < .5, topAttempts: 1 + Math.floor(rand() * 5), zoneAttempts: 1 + Math.floor(rand() * 3), fails: Math.floor(rand() * 4), tried: rand() < .5 };
    assert.deepEqual(E.toStored(loc), legacySubmit({ local: loc }));
  }
});

test('initLocal 與舊 initScoreModalLocal 一致（含欄位缺漏）', () => {
  const { ctx } = makeLegacy();
  const cases = [undefined, {}, { top: true }, { zone: true, zoneAttempts: 3 }, { topAttempts: 0, zoneAttempts: 0, fails: 2, tried: true }, { top: true, zone: true, topAttempts: 4, zoneAttempts: 2, fails: 1 }];
  for (const p of cases) {
    ctx.getIfscPS = () => [p || undefined];
    ctx.scoreModalState = { id: 'x', round: 'Q', activePi: 0, mode: 'ifsc', local: null };
    // 舊版缺漏時用 blankIfscProblem()
    ctx.getIfscPS = () => (p === undefined ? [] : [p]);
    vm.runInContext('initScoreModalLocal()', ctx);
    assert.deepEqual(E.initLocal(p), JSON.parse(JSON.stringify(ctx.scoreModalState.local)), JSON.stringify(p));
  }
});

test('previewScore 與舊 calcP 一致', () => {
  const { ctx } = makeLegacy();
  const rand = rng(99);
  for (let i = 0; i < 2000; i++) {
    const loc = { top: rand() < .4, zone: rand() < .5, topAttempts: 1 + Math.floor(rand() * 6), zoneAttempts: 1 + Math.floor(rand() * 4), fails: 0, tried: false };
    ctx.__p = loc;
    assert.equal(E.previewScore(loc), vm.runInContext('calcP(__p)', ctx));
  }
});

test('關鍵情境（人工核對）', () => {
  // 失敗 2 次後直接 Top：Zone、Top 嘗試都是 3
  let l = E.adjustFails(E.adjustFails(E.initLocal({}), 1), 1);
  l = E.toggleTop(l);
  assert.deepEqual(E.toStored(l), { top: true, zone: true, topAttempts: 3, zoneAttempts: 3, fails: 0, tried: false });
  // 先 Zone（1 次）、之後失敗 2 次再 Top：Top 嘗試 = 1 + 2 + 1 = 4
  l = E.toggleZone(E.initLocal({}));
  l = E.adjustFails(E.adjustFails(l, 1), 1);
  l = E.toggleTop(l);
  assert.equal(l.topAttempts, 4); assert.equal(l.zoneAttempts, 1);
  assert.equal(E.previewScore(l), 24.7);
  // 已 Top 時不能取消 Zone、不能改失敗次數
  assert.deepEqual(E.toggleZone(l), l); assert.deepEqual(E.adjustFails(l, 1), l);
  // 取消 Top：Top 嘗試重置 1，Zone 保留
  const u = E.toggleTop(l); assert.equal(u.top, false); assert.equal(u.topAttempts, 1); assert.equal(u.zone, true);
  // tried 只在未過 Zone 時可切換；送出時有 Zone 會清除
  assert.equal(E.toggleTried(E.initLocal({})).tried, true);
  assert.equal(E.toStored({ ...E.initLocal({ zone: true, tried: true }) }).tried, false);
});

test('Zone 後再試一次 Top（第 5 次 Zone、第 6 次 Top）', () => {
  let l = E.initLocal({});
  for (let i = 0; i < 4; i++) l = E.adjustFails(l, 1);
  l = E.toggleZone(l);                       // 第 5 次 Zone
  assert.equal(l.zoneAttempts, 5);
  const t = E.topAfterZoneRetry(l);          // 第 6 次 Top
  assert.deepEqual(E.toStored(t), { top: true, zone: true, topAttempts: 6, zoneAttempts: 5, fails: 0, tried: false });
  assert.equal(E.previewScore(t), 24.5);
  // Zone 後又失敗 1 次再 Top：第 7 次（與 toggleTop 一致）
  const f = E.topAfterZoneRetry(E.adjustFails(l, 1));
  assert.equal(f.topAttempts, 7); assert.deepEqual(f.topAttempts, E.toggleTop(E.adjustFails(l, 1)).topAttempts);
  // 沒有 Zone、或已 Top：不動
  assert.deepEqual(E.topAfterZoneRetry(E.initLocal({})), E.initLocal({}));
  assert.deepEqual(E.topAfterZoneRetry(t), t);
  // 取消 Top 後可再按（取消後 Top 嘗試重置為 1）
  assert.equal(E.topAfterZoneRetry(E.toggleTop(t)).topAttempts, 6);
});
