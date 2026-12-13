/** 載入「舊版 index.html 的計分函式」並對一份舊格式測資執行，輸出預期結果（供黃金測試）。 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const HTML = process.env.COMP_INDEX_HTML || path.join(process.env.HOME, 'Downloads/redrock-comp/public/index.html');
function loadLegacyCode() {
  const src = fs.readFileSync(HTML, 'utf8');
  const grab = (name) => { const i = src.indexOf('function ' + name + '('); let d = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (d === 0) return src.slice(i, k + 1); } } };
  const names = [...src.matchAll(/\nfunction ([A-Za-z0-9_]+)\(/g)].map(m => m[1]);
  let code = ''; for (const n of names) { try { code += grab(n) + '\n'; } catch (e) {} } return code;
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
module.exports = { loadLegacyCode, runLegacy };
