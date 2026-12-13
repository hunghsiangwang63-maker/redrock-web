/**
 * 產生計分引擎的「黃金測資」（去識別化）。
 *
 * 做法：從計分系統（redrock-comp）讀真實賽事＋成績 → 姓名／電話／Email／生日／隊伍全部去識別化 →
 * 存成「舊格式」測資（src/comp/__fixtures__/legacy-*.json）；再把「舊版 index.html 的計分函式」載入沙箱，
 * 對同一份測資執行，把輸出存成預期結果（expected-*.json）。新引擎的測試要與預期結果逐選手一致。
 *
 * 用法（在 redrock-api 資料夾，需要 COMP_FIREBASE_SA）：
 *   COMP_INDEX_HTML=/path/to/redrock-comp/public/index.html OUT=/path/to/redrock-web/src/comp/__fixtures__ \
 *   railway run --service redrock-api node /path/to/redrock-web/scripts/comp-gen-fixtures.cjs
 * 預設只匯出已結束的賽事；testing 賽事需加環境變數 INCLUDE_ALL=1。
 */
const fs = require('fs'), path = require('path');
const { loadLegacyCode, runLegacy } = require('./comp-legacy-runner.cjs');
const OUT = process.env.OUT || path.join(__dirname, '../src/comp/__fixtures__');
const { getCompDb } = require(path.join(process.cwd(), 'src/config/compFirebase'));

function anonymize(compId, comp, sc) {
  // origId（跨輪次穩定識別）→ 代號；沒有 origId 者以「組別＋背號＋姓名」當鍵
  const keyOf = (a) => a.origId || `k:${a.catIdx}|${a.bib || ''}|${a.name || ''}`;
  const anonOf = {}; let n = 0;
  const docs = Object.entries(comp.athletes || {});
  docs.forEach(([id, a]) => { const k = keyOf(a); if (!anonOf[k]) { n++; anonOf[k] = 'P' + String(n).padStart(3, '0'); } });
  const idMap = {}; let m = 0;
  const athletes = {};
  docs.forEach(([id, a]) => {
    m++; const nid = 'd' + String(m).padStart(3, '0'); idMap[id] = nid;
    const p = anonOf[keyOf(a)];
    athletes[nid] = { origId: p, name: '選手' + p.slice(1), bib: a.bib || '', gender: a.gender || '', catIdx: a.catIdx, round: a.round, order: a.order || 0, ...(a.honorary ? { honorary: true } : {}) };
  });
  const remapNode = (node) => { // {athleteId: ...} → 重新鍵入
    if (Array.isArray(node)) return node.map(id => idMap[id] || id);
    const o = {}; Object.keys(node || {}).forEach(k => { o[idMap[k] || k] = node[k]; }); return o;
  };
  const ifsc = {}; Object.keys(sc.ifsc || {}).forEach(k => { if (idMap[k]) ifsc[idMap[k]] = sc.ifsc[k]; });
  const remapRounds = (src) => { const o = {}; Object.keys(src || {}).forEach(r => { o[r] = {}; Object.keys(src[r] || {}).forEach(pi => { o[r][pi] = remapNode(src[r][pi]); }); }); return o; };
  return {
    comp: { eventName: '測試賽事 ' + compId.slice(0, 4), ended: !!comp.ended, categories: comp.categories.map(c => ({ name: c.name, rounds: c.rounds })), finishedRounds: comp.finishedRounds || {}, athletes },
    scores: { ifsc, spider: remapRounds(sc.spider), rumble: remapRounds(sc.rumble) },
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const code = loadLegacyCode();
  const db = getCompDb(); const comps = await db.collection('competitions').get();
  const index = [];
  for (const d of comps.docs) {
    const c = d.data(); if (!c.categories || !Object.keys(c.athletes || {}).length) continue;
    if (!c.ended && !process.env.INCLUDE_ALL) continue;
    const sc = (await d.ref.collection('data').doc('scores').get()).data() || {};
    const fx = anonymize(d.id, c, sc);
    const name = 'comp' + (index.length + 1);
    fs.writeFileSync(path.join(OUT, `legacy-${name}.json`), JSON.stringify(fx));
    const expected = runLegacy(code, fx);
    fs.writeFileSync(path.join(OUT, `expected-${name}.json`), JSON.stringify(expected));
    index.push(name);
    console.log(name, '→', Object.keys(expected.rounds).join(','), '選手文件', Object.keys(fx.comp.athletes).length);
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
