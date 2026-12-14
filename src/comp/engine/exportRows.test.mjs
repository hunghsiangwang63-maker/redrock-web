// Excel 匯出內容：與舊系統 exportOrderExcel／exportIfscOrderExcel／exportResultsExcel 原函式逐表逐格比對。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fromLegacy, orderSheets, ifscOrderSheet, resultSheets, enabledRounds } from './index.js';

const require = createRequire(import.meta.url);
const { loadLegacyCode } = require('../../../scripts/comp-legacy-runner.cjs');
const HTML = process.env.COMP_INDEX_HTML || path.join(os.homedir(), 'Downloads/redrock-comp/public/index.html');
const src = fs.readFileSync(HTML, 'utf8');
const FX = path.join(path.dirname(new URL(import.meta.url).pathname), '../__fixtures__');
const code = loadLegacyCode();
const grab = (marker) => { const i = src.indexOf(marker); let d = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (d === 0) return src.slice(i, k + 1); } } };
const fns = ['window.exportOrderExcel=function', 'window.exportIfscOrderExcel=function', 'window.exportResultsExcel=function'].map(grab).join('\n');

function legacy(fx, extra = {}) {
  const S = JSON.parse(JSON.stringify(fx.comp)); const sc = JSON.parse(JSON.stringify(fx.scores.ifsc)); sc.spider = JSON.parse(JSON.stringify(fx.scores.spider)); sc.rumble = JSON.parse(JSON.stringify(fx.scores.rumble));
  const sheets = [];
  const ctx = { console, S, scores: sc, window: null, alert() {}, ...extra, XLSX: { utils: { book_new: () => ({}), aoa_to_sheet: (rows) => ({ rows }), book_append_sheet: (wb, ws, name) => sheets.push({ name, rows: ws.rows }) }, writeFile() {} } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext('var RN={Q:"資格賽",S:"準決賽",F:"決賽"},RK=["Q","S","F"],MODE_IFSC="ifsc",MODE_RUMBLE="rumble",MODE_SPIDER="spider";' + code + '\n' + fns, ctx);
  return { ctx, sheets };
}
// 去識別化測資的「性別」欄在每個輪次的選手文件上各給了不同的隨機值（真實資料各輪一致），新模型一人一份只能取一個，所以比對時略過「性別」欄
const norm = (sheets) => JSON.stringify(sheets.map((s) => { const skip = s.rows[0].map((h) => h === '性別'); return { name: s.name, rows: s.rows.map((r) => r.map((c, i) => (skip[i] || c === null || c === undefined ? '' : String(c)))) }; }));
const fixtures = fs.readdirSync(FX).filter((f) => /^legacy-.*\.json$/.test(f));

for (const f of fixtures) {
  const fx = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
  const model = fromLegacy(JSON.parse(JSON.stringify(fx.comp)), { ...fx.scores.ifsc, spider: fx.scores.spider, rumble: fx.scores.rumble });
  test(`${f}：成績／出場序匯出與舊系統一致`, () => {
    let { ctx, sheets } = legacy(fx); ctx.exportResultsExcel(); assert.equal(norm(resultSheets(model)), norm(sheets), '成績');
    ({ ctx, sheets } = legacy(fx)); ctx.exportOrderExcel(); assert.equal(norm(orderSheets(model)), norm(sheets), '出場序（全部）');
    model.categories.forEach((_, ci) => enabledRounds(model, ci).forEach((r) => {
      ({ ctx, sheets } = legacy(fx, { liveCat: ci, liveRound: r })); ctx.exportIfscOrderExcel();
      const got = ifscOrderSheet(model, ci, r); assert.equal(norm(got ? [got] : []), norm(sheets), `單一出場序 ${ci}_${r}`);
    }));
  });
}
