// 結賽／重算排名：以舊系統 confirmFinish、recalcAllRankings 原函式當標準答案，逐賽事比對。
// 執行：node --test src/comp/engine/advance.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fromLegacy, planFinish, planRecalc, applyPlan, enabledRounds, nextRound } from './index.js';

const require = createRequire(import.meta.url);
const { loadLegacyCode } = require('../../../scripts/comp-legacy-runner.cjs');
const HTML = process.env.COMP_INDEX_HTML || path.join(os.homedir(), 'Downloads/redrock-comp/public/index.html');
const src = fs.readFileSync(HTML, 'utf8');
const FX = path.join(path.dirname(new URL(import.meta.url).pathname), '../__fixtures__');
const fixtures = fs.readdirSync(FX).filter((f) => /^legacy-.*\.json$/.test(f));
const code = loadLegacyCode();
const grab = (marker) => { // window.xxx=function(){...} 取到對應結尾
  const i = src.indexOf(marker); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (d === 0) return src.slice(i, k + 1); } }
};
const confirmSrc = grab('window.confirmFinish=function');
const recalcSrc = grab('window.recalcAllRankings=function');

function legacyCtx(fx, finished) {
  const S = JSON.parse(JSON.stringify(fx.comp)); S.finishedRounds = { ...finished };
  const scores = JSON.parse(JSON.stringify(fx.scores.ifsc)); scores.spider = JSON.parse(JSON.stringify(fx.scores.spider)); scores.rumble = JSON.parse(JSON.stringify(fx.scores.rumble));
  let n = 0;
  const ctx = { console, S, scores, window: null, document: { getElementById: () => ({ style: {}, textContent: '', innerHTML: '' }) }, alerts: [],
    alert(m) { ctx.alerts.push(m); }, newAthleteId: () => 'new' + (++n), deleteField: () => '__del', saveCompFields() {}, saveScoreField() {},
    renderAthletes() {}, renderLive() {}, renderRanking() {}, currentCompId: 'x', pendingFinish: null };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext('var RK=["Q","S","F"],MODE_IFSC="ifsc",MODE_RUMBLE="rumble",MODE_SPIDER="spider";' + code + '\n' + confirmSrc + '\n' + recalcSrc, ctx);
  // 載入後再覆蓋掉會碰資料庫／畫面的函式
  Object.assign(ctx, { newAthleteId: () => 'new' + (++n), saveCompFields() {}, saveScoreField() {}, renderAthletes() {}, renderLive() {}, renderRanking() {}, renderScoreWrap() {} });
  vm.runInContext('newAthleteId=this.newAthleteId;saveCompFields=this.saveCompFields;saveScoreField=this.saveScoreField;renderAthletes=this.renderAthletes;renderLive=this.renderLive;renderRanking=this.renderRanking;', ctx);
  return ctx;
}
// 取某組某輪的 {origId: order}
const legacyRound = (ctx, ci, r) => { const o = {}; for (const a of Object.values(ctx.S.athletes)) if (a.catIdx === ci && a.round === r) o[a.origId || a.name] = a.order; return o; };

for (const f of fixtures) {
  const fx = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
  const cats = fx.comp.categories.length;
  // 把每組所有非決賽輪次視為已結束（最大化測試涵蓋）
  const finished = {};
  fx.comp.categories.forEach((_, ci) => ['Q', 'S'].forEach((r) => { finished[`${ci}_${r}`] = true; }));

  test(`${f}：重新計算排名 與舊系統一致（下一輪名單與出場序）`, () => {
    const ctx = legacyCtx(fx, finished);
    const before = JSON.stringify(Object.keys(ctx.S.athletes).length);
    vm.runInContext('window.recalcAllRankings=' + recalcSrc.replace('window.recalcAllRankings=', ''), ctx);
    ctx.window.recalcAllRankings ? ctx.window.recalcAllRankings() : vm.runInContext('recalcAllRankings()', ctx);
    const model = fromLegacy({ ...JSON.parse(JSON.stringify(fx.comp)), finishedRounds: finished }, { ...fx.scores.ifsc, spider: fx.scores.spider, rumble: fx.scores.rumble });
    const { model: after } = planRecalc(model);
    for (let ci = 0; ci < cats; ci++) for (const r of ['S', 'F']) {
      const exp = legacyRound(ctx, ci, r);
      const got = {}; for (const a of after.athletes.values()) if (a.catIdx === ci && a.rounds[r]) got[a.origId.startsWith('k:') ? a.name : a.origId] = a.rounds[r].order;
      assert.deepEqual(got, exp, `${f} 組${ci} ${r}`);
    }
    void before;
  });

  test(`${f}：逐組逐輪「確認結束並晉級」與舊系統一致（含逐人移除）`, () => {
    const model = fromLegacy(JSON.parse(JSON.stringify(fx.comp)), { ...fx.scores.ifsc, spider: fx.scores.spider, rumble: fx.scores.rumble });
    for (let ci = 0; ci < cats; ci++) for (const r of ['Q', 'S']) {
      if (!enabledRounds(model, ci).includes(r)) continue;
      for (const removeFirst of [false, true]) {
        const ctx = legacyCtx(fx, {});
        const nxt = nextRound(model, ci, r);
        const autoIds = planFinish(model, ci, r).advList;
        let manual = null;
        if (removeFirst && autoIds.length > 1) manual = autoIds.slice(1);
        ctx.pendingFinish = { ci, round: r, manualAdv: manual === null ? null : manual.map((id) => model.athletes.get(id)).map((a) => legacyIdOf(ctx, ci, r, a)) };
        vm.runInContext('confirmFinish()', ctx);
        const plan = planFinish(model, ci, r, manual ? { manualAdvIds: manual } : {});
        if (plan.error) { assert.ok(ctx.alerts.length, `${f} 舊系統也應拒絕`); continue; }
        const after = applyPlan(model, plan);
        assert.equal(!!ctx.S.finishedRounds[`${ci}_${r}`], !!after.finishedRounds[`${ci}_${r}`]);
        if (!nxt) continue;
        const exp = legacyRound(ctx, ci, nxt);
        const got = {}; for (const a of after.athletes.values()) if (a.catIdx === ci && a.rounds[nxt]) got[a.origId.startsWith('k:') ? a.name : a.origId] = a.rounds[nxt].order;
        assert.deepEqual(got, exp, `${f} 組${ci} ${r}→${nxt} removeFirst=${removeFirst}`);
      }
    }
  });
}
function legacyIdOf(ctx, ci, r, a) { // 新模型選手 → 舊系統該輪文件 id
  for (const [id, x] of Object.entries(ctx.S.athletes)) if (x.catIdx === ci && x.round === r && ((x.origId || x.name) === (a.origId.startsWith('k:') ? a.name : a.origId))) return id;
}
