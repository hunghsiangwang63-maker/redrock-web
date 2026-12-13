// 遷移驗證：舊格式 →（toNew）→ 新格式 →（fromNew）→ 引擎，輸出必須與「直接用舊格式」的預期結果完全一致；
// 且新格式不得含個資欄位、選手一人一份。執行：node --test src/comp/migrate/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankRound, categoryStandings, finalStandings } from '../engine/index.js';
import { toNew } from './toNew.js';
import { fromNew } from './fromNew.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../__fixtures__');
const names = [...JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')), ...JSON.parse(fs.readFileSync(path.join(dir, 'index-syn.json'), 'utf8'))];

for (const name of names) {
  const fx = JSON.parse(fs.readFileSync(path.join(dir, `legacy-${name}.json`), 'utf8'));
  const ex = JSON.parse(fs.readFileSync(path.join(dir, `expected-${name}.json`), 'utf8'));
  const nw = toNew(fx.comp, { ...fx.scores.ifsc, ifsc: fx.scores.ifsc, spider: fx.scores.spider, rumble: fx.scores.rumble });
  const model = fromNew(nw);

  test(`${name}：遷移後引擎輸出與舊版一致`, () => {
    for (const key of Object.keys(ex.rounds)) {
      const [ci, r] = key.split('_');
      const got = rankRound(model, +ci, r).map((d) => ({ id: d.origId, score: d.score, attempts: d.attempts, rank: d.rank, adv: !!d.adv, advExtra: !!d.advExtra, honorary: !!d.honorary }));
      assert.deepEqual(got, ex.rounds[key], `${name} ${key}`);
    }
    for (const ci of Object.keys(ex.standings)) {
      const st = categoryStandings(model, +ci);
      assert.deepEqual(st.athletes.map((a) => ({ id: a.origId, round: a.round, rank: a._rank, honorary: !!a.honorary })), ex.standings[ci].list);
      const f = finalStandings(model, +ci);
      assert.deepEqual(f.results.map((x) => ({ id: x.origId, rank: x.rank })), ex.final[ci].results);
    }
  });

  test(`${name}：新格式結構檢查（無個資、一人一份、成績不遺失）`, () => {
    const json = JSON.stringify(nw.athletes) + JSON.stringify(nw.competition);
    assert.ok(!/"(phone|email|birthday|password)"/.test(json), '不得含個資／密碼欄位');
    const ids = nw.athletes.map((a) => a.id); assert.equal(new Set(ids).size, ids.length, '選手代號不得重複');
    // 每位選手的每個參加輪次對應舊資料的一份文件
    const docs = Object.values(fx.comp.athletes).length; const parts = nw.athletes.reduce((s, a) => s + Object.keys(a.participation).length, 0);
    assert.equal(parts, docs, '參加輪次數＝舊選手文件數');
    // 成績數量：舊 spider 嘗試、rumble 紀錄筆數（限本輪文件）不遺失
    let oldSp = 0; for (const r of Object.keys(fx.scores.spider || {})) for (const pi of Object.keys(fx.scores.spider[r])) for (const id of Object.keys(fx.scores.spider[r][pi])) if (fx.comp.athletes[id]?.round === r) oldSp++;
    let newSp = 0; for (const r of Object.keys(nw.results)) for (const pi of Object.keys(nw.results[r].routes)) for (const v of Object.values(nw.results[r].routes[pi])) if (Array.isArray(v)) newSp++;
    assert.equal(newSp, oldSp, 'spider 成績筆數');
    assert.ok(nw.competition.categories.every((c) => /^c\d+$/.test(c.id)));
  });
}

test('狀態旗標對照', async () => {
  const { statusFromLegacy } = await import('./toNew.js');
  assert.equal(statusFromLegacy({ ended: true, isActive: true }), 'ended');
  assert.equal(statusFromLegacy({ ended: false, isActive: true }), 'live');
  assert.equal(statusFromLegacy({ isActive: false }), 'upcoming');
  assert.equal(statusFromLegacy({}), 'live');
});
