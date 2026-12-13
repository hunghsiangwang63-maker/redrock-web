// 黃金測試：新引擎對「去識別化真實賽事」的輸出，必須與舊版 index.html 計分函式（__fixtures__/expected-*.json）逐選手一致。
// 執行：node --test src/comp/engine/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromLegacy, rankRound, assignNextRoundOrder, categoryStandings, finalStandings, cfg, enabledRounds, nextRound } from './index.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../__fixtures__');
const names = [...JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')), ...JSON.parse(fs.readFileSync(path.join(dir, 'index-syn.json'), 'utf8'))];

for (const name of names) {
  const fx = JSON.parse(fs.readFileSync(path.join(dir, `legacy-${name}.json`), 'utf8'));
  const ex = JSON.parse(fs.readFileSync(path.join(dir, `expected-${name}.json`), 'utf8'));
  const model = fromLegacy(fx.comp, { ...fx.scores.ifsc, spider: fx.scores.spider, rumble: fx.scores.rumble });

  test(`${name}：各輪次排名／名次／晉級`, () => {
    for (const key of Object.keys(ex.rounds)) {
      const [ci, r] = key.split('_'); const got = rankRound(model, +ci, r).map((d) => ({ id: d.origId, score: d.score, attempts: d.attempts, rank: d.rank, adv: !!d.adv, advExtra: !!d.advExtra, honorary: !!d.honorary }));
      assert.deepEqual(got, ex.rounds[key], `${name} ${key}`);
    }
  });

  test(`${name}：組別排名（standings）`, () => {
    for (const ci of Object.keys(ex.standings)) {
      const st = categoryStandings(model, +ci);
      assert.equal(st.activeRound, ex.standings[ci].activeRound, `${name} cat${ci} activeRound`);
      assert.deepEqual(st.athletes.map((a) => ({ id: a.origId, round: a.round, rank: a._rank, honorary: !!a.honorary })), ex.standings[ci].list, `${name} cat${ci}`);
    }
  });

  test(`${name}：最終名次（回寫用）`, () => {
    for (const ci of Object.keys(ex.final)) {
      const f = finalStandings(model, +ci);
      assert.equal(f.participantCount, ex.final[ci].participantCount);
      assert.deepEqual(f.results.map((r) => ({ id: r.origId, rank: r.rank })), ex.final[ci].results, `${name} cat${ci}`);
    }
  });

  test(`${name}：下一輪出場序`, () => {
    for (const key of Object.keys(ex.orders)) {
      const [left] = key.split('>'); const [ci, r] = left.split('_');
      const adv = rankRound(model, +ci, r).filter((d) => d.adv);
      const got = assignNextRoundOrder(model, +ci, r, adv);
      const exp = Object.fromEntries(ex.orders[key].map((x) => [x.id, x.order]));
      // 舊版只改「晉級者」的出場序，其他人維持原值——只比對晉級者
      // 已晉級但「下一輪在別的組別」（如 8/30 賽事選手 771 資格賽 V2-V3、決賽改在 V4-V5）：舊版不給他出場序，這裡跳過比對
      const nxtR = nextRound(model, +ci, r);
      for (const d of adv.filter((x) => model.athletes.get(x.id).rounds[nxtR])) assert.equal(got.get(d.id), exp[d.origId], `${name} ${key} ${d.origId}`);
    }
  });
}
