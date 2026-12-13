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
const fs = require('fs'), vm = require('vm'), path = require('path');
const HTML = process.env.COMP_INDEX_HTML || path.join(process.env.HOME, 'Downloads/redrock-comp/public/index.html');
const OUT = process.env.OUT || path.join(__dirname, '../src/comp/__fixtures__');
const { getCompDb } = require(path.join(process.cwd(), 'src/config/compFirebase'));

function loadLegacyCode() {
  const src = fs.readFileSync(HTML, 'utf8');
  const grab = (name) => { const i = src.indexOf('function ' + name + '('); let d = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (d === 0) return src.slice(i, k + 1); } } };
  const names = [...src.matchAll(/\nfunction ([A-Za-z0-9_]+)\(/g)].map(m => m[1]);
  let code = ''; for (const n of names) { try { code += grab(n) + '\n'; } catch (e) {} } return code;
}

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

function runLegacy(code, fx) {
  const S = JSON.parse(JSON.stringify(fx.comp)); const scores = JSON.parse(JSON.stringify(fx.scores.ifsc)); scores.spider = JSON.parse(JSON.stringify(fx.scores.spider)); scores.rumble = JSON.parse(JSON.stringify(fx.scores.rumble));
  const ctx = { console, S, scores, MODE_IFSC: 'ifsc', MODE_RUMBLE: 'rumble', MODE_SPIDER: 'spider', RK: ['Q', 'S', 'F'], window: {} };
  vm.createContext(ctx); vm.runInContext('var RK=["Q","S","F"];' + code, ctx);
  return vm.runInContext(`(function(){
    var out={rounds:{},standings:{},final:{},orders:{}};
    var oid=function(id){var a=S.athletes[id];return a.origId||id;};
    S.categories.forEach(function(cat,ci){
      ['Q','S','F'].forEach(function(r){
        if(!cfg(ci,r).enabled)return;
        var d=getSortedAthletes(r,ci);
        out.rounds[ci+'_'+r]=d.map(function(x){return{id:oid(x.id),score:x.score,attempts:x.attempts,rank:x.rank,adv:!!x.adv,advExtra:!!x.advExtra,honorary:!!x.honorary}});
      });
      var st=computeCategoryStandings(ci);
      out.standings[ci]={activeRound:st.activeRound,list:st.athletes.map(function(a){return{id:a.origId||a.id,round:a.round,rank:a._rank===undefined?null:a._rank,honorary:!!a.honorary}})};
      var fs=computeFinalStandings(ci);
      out.final[ci]={participantCount:fs.participantCount,results:fs.results.map(function(r){return{id:r.origId,rank:r.rank}})};
      // 出場序：把「上一輪」晉級者重排下一輪出場序（在副本上做）
      var enabled=enabledR(ci);
      enabled.forEach(function(r,i){
        if(r==='F'&&false)return;
        var nxt=getNextRound(ci,r);if(!nxt)return;
        var adv=getSortedAthletes(r,ci).filter(function(d){return d.adv});
        if(!adv.length)return;
        var backup={};Object.keys(S.athletes).forEach(function(id){backup[id]=S.athletes[id].order});
        assignNextRoundOrder(adv,ci,r,nxt);
        out.orders[ci+'_'+r+'>'+nxt]=Object.keys(S.athletes).filter(function(id){var a=S.athletes[id];return a.catIdx===ci&&a.round===nxt}).map(function(id){return{id:oid(id),order:S.athletes[id].order}});
        Object.keys(backup).forEach(function(id){S.athletes[id].order=backup[id]});
      });
    });
    return out;})()`, ctx);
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
