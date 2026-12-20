/**
 * 觀眾端「完全照舊計分系統」的外觀：舊版 index.html 的樣式與 HTML 產生邏輯移植過來（逐項對照舊版 buildAthleteLiveCards／renderRanking／
 * renderSchedule／renderAthletes／comp-card）。資料來源改為新引擎的 model（fromNew）與 rankRound／categoryStandings。
 */
import { cfg, enabledRounds, rankRound, categoryStandings } from '../../comp/engine';
import { normalizeIfscProblems } from '../../comp/engine/model.js';
import { tierColor } from '../../comp/engine/tierColor.js';
import { rumbleCompleters, rumbleRouteScore, spiderRouteScore, spiderAttempts, spiderRouteAttemptCount, athleteResult } from '../../comp/engine/scoring.js';
import { finalPlayerRound } from '../../comp/engine/team.js';

export const RN = { Q: '資格賽', S: '準決賽', F: '決賽' };
export const RK = ['Q', 'S', 'F'];
export const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── 舊版 CSS（觀眾端用到的部分；選擇器全部加上 .rcl 前綴，不影響其他頁面）──
const RAW_CSS = `
.rcl{--bg:#f5f5f7;--bg2:#ffffff;--bg3:#f0f0f3;--border:#d8d8e0;--text:#1a1a2e;--muted:#7a7a8a;--green:#1a9e6e;--amber:#d4820a;--red:#d93025;font-family:system-ui,sans-serif;background:var(--bg);color:var(--text);min-height:100vh;}
.rcl *{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;}
.rcl a{color:inherit;}
.event-banner{position:sticky;top:0;z-index:50;background:var(--bg2);border-bottom:1px solid var(--border);padding:10px 16px;display:flex;align-items:center;gap:10px;}
.banner-name{font-size:14px;font-weight:800;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sync-dot{width:8px;height:8px;border-radius:50%;background:var(--muted);flex-shrink:0;transition:background .3s;}
.sync-dot.ok{background:var(--green);}.sync-dot.err{background:var(--red);}
.bottom-nav{position:fixed;bottom:0;left:0;right:0;background:var(--bg2);border-top:1px solid var(--border);display:flex;z-index:100;}
.nav-btn{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 4px;background:none;border:none;color:var(--muted);font-size:10px;font-weight:600;cursor:pointer;}
.nav-btn.active{color:#4e8ef7;}
.nav-btn svg{width:22px;height:22px;}
.page{padding:16px 16px 90px;min-height:100vh;}
.page-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;}
.page-title{font-size:22px;font-weight:800;}
.seg{display:flex;background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:3px;margin-bottom:12px;overflow-x:auto;gap:2px;}
.seg::-webkit-scrollbar{display:none;}
.seg-btn{flex:0 0 auto;padding:8px 12px;border:none;background:none;color:var(--muted);font-size:12px;font-weight:700;border-radius:9px;cursor:pointer;white-space:nowrap;}
.seg-btn.active{background:var(--bg3);color:var(--text);}
.btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:14px 20px;border-radius:12px;border:1px solid var(--border);background:var(--bg3);color:var(--text);font-size:14px;font-weight:700;cursor:pointer;width:100%;}
.btn:active{opacity:.7;}
.btn-sm{padding:8px 14px;font-size:12px;border-radius:8px;width:auto;}
.comp-card{background:var(--bg2);border:1px solid var(--border);border-radius:16px;padding:16px;margin-bottom:12px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.06);}
.comp-card-header{display:flex;align-items:center;gap:12px;}
.comp-icon{width:44px;height:44px;border-radius:12px;background:rgba(78,142,247,.15);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0;}
.comp-info{flex:1;min-width:0;}
.comp-name{font-size:15px;font-weight:700;}
.comp-meta{font-size:11px;color:var(--muted);margin-top:3px;}
.comp-status{font-size:10px;padding:3px 8px;border-radius:999px;font-weight:700;}
.comp-status.active{background:rgba(62,207,142,.15);color:var(--green);}
.comp-status.ended{background:rgba(122,122,133,.15);color:var(--muted);}
.ath-card{display:flex;align-items:center;gap:12px;background:var(--bg2);border:1px solid var(--border);border-radius:14px;padding:12px 14px;margin-bottom:8px;box-shadow:0 1px 3px rgba(0,0,0,.04);}
.ath-avatar{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:800;flex-shrink:0;}
.ath-info{flex:1;min-width:0;}
.ath-nm{font-size:15px;font-weight:700;}
.ath-meta{font-size:11px;color:var(--muted);margin-top:2px;}
.cat-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;}
.lb-card{background:var(--bg2);border:1.5px solid var(--border);border-radius:16px;padding:12px 14px;margin-bottom:8px;}
.lb-card.adv{border-color:var(--green);background:rgba(26,158,110,.08);}
.lb-hdr{display:flex;align-items:center;gap:10px;margin-bottom:8px;}
.lb-rank{font-size:18px;font-weight:500;min-width:32px;text-align:center;color:var(--muted);}
.lb-rank.gold{color:#f5c842;}.lb-rank.silver{color:#a8a8b3;}.lb-rank.bronze{color:#cd7f32;}
.lb-nm{font-size:15px;font-weight:700;flex:1;display:flex;flex-direction:column;justify-content:center;}
.lb-sc{font-size:18px;font-weight:500;}
.adv-tag{font-size:10px;font-weight:700;padding:3px 8px;border-radius:999px;background:rgba(62,207,142,.15);color:var(--green);border:1px solid rgba(62,207,142,.3);}
.rumble-lb-probs{display:flex;gap:3px;flex-wrap:wrap;margin-top:4px;}
.rumble-lb-prob{width:38px;height:38px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;background:var(--bg3);color:var(--muted);border:1px solid var(--border);position:relative;}
.rumble-lb-prob.done{background:var(--green);color:#fff;border-color:var(--green);}
.rumble-lb-prob.tried{background:#FFE8CC;color:#B45309;border-color:#F5B971;}
.cutline{display:flex;align-items:center;gap:8px;margin:6px 0;}
.cutline-line{flex:1;height:1px;background:var(--amber);opacity:.5;}
.cutline-lbl{font-size:10px;font-weight:700;color:var(--amber);white-space:nowrap;}
.live-pill{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:var(--red);background:rgba(211,48,37,.1);border:1px solid rgba(211,48,37,.25);padding:4px 10px;border-radius:999px;}
.live-pill::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--red);animation:rclblink 1.2s infinite;}
.live-pill.ended{color:var(--muted);background:var(--bg3);border-color:var(--border);}
.live-pill.ended::before{background:var(--muted);animation:none;}
.mode-badge{font-size:10px;padding:2px 8px;border-radius:999px;font-weight:700;}
.mode-ifsc{background:rgba(78,142,247,.12);color:#2e6ed4;}
.mode-rumble{background:rgba(245,166,35,.15);color:var(--amber);}
.empty{text-align:center;padding:40px 20px;color:var(--muted);font-size:14px;}
.empty .ei{font-size:40px;margin-bottom:12px;}
`;
export const LEGACY_CSS = RAW_CSS + '@keyframes rclblink{0%,100%{opacity:1}50%{opacity:.2}}';
// 選擇器加上 .rcl 前綴（:root 變數、.rcl 自己、@keyframes 保持原樣）
export const SCOPED_CSS = LEGACY_CSS.replace(/(^|\})\s*([^{}@]+)\{/g, (m, a, sel) => `${a}${sel.split(',').map((s) => { s = s.trim(); return s.startsWith('.rcl') ? s : `.rcl ${s}`; }).join(',')}{`);

const routeName = (model, ci, round, pi) => { const c = cfg(model, ci, round); return (c.probNames && c.probNames[pi]) || `B${pi + 1}`; };
const modeBadge = (mode) => (mode === 'rumble' ? '<span class="mode-badge mode-rumble">⚡ 大亂鬥(均分)</span>' : mode === 'spider' ? '<span class="mode-badge" style="background:rgba(198,120,221,.15);color:#c678dd;">🕷 大亂鬥(固定分)</span>' : mode === 'teamfinal' ? '<span class="mode-badge mode-ifsc">🎯 雙人隊決賽</span>' : '<span class="mode-badge mode-ifsc">🎯 IFSC</span>');
export const modeBadgeHtml = modeBadge;
const colorOf = (model, ci) => (model.categories[ci] && model.categories[ci].color) || '#4e8ef7';

// ── 單一選手的路線格子（舊版 buildAthleteLiveCards 的 detail 區塊）──
function ifscCellHtml(name, p, col) {
  const hasTop = !!p.top, hasZone = !!p.zone && !p.top, hasTried = !hasTop && !hasZone && !!p.tried, hasFail = false; // IFSC 的「只有失敗」不對觀眾顯示（大亂鬥的失敗次數走另一個畫面，不經過這裡）
  const bg = hasTop ? col : hasZone ? col + '44' : hasTried ? '#B8B8C2' : hasFail ? '#FFE8CC' : 'var(--bg3)';
  const border = hasTop || hasZone ? col : hasTried ? '#7a7a8a' : hasFail ? '#F5B971' : 'var(--border)';
  const att = hasTop ? String(p.topAttempts) : hasZone ? String(p.zoneAttempts) : '';
  return '<div style="display:flex;align-items:center;gap:2px;">' +
    '<span style="font-size:9px;color:var(--muted);font-weight:700;min-width:14px;text-align:center;">' + escHtml(name) + '</span>' +
    '<div style="width:34px;height:34px;border-radius:6px;border:1.5px solid ' + border + ';background:' + bg + ';position:relative;overflow:hidden;">' +
    (hasTop
      ? '<span style="position:absolute;top:2px;left:4px;font-size:14px;font-weight:800;color:#fff;line-height:1;">' + String(p.topAttempts) + '</span>' +
        (p.zone ? '<span style="position:absolute;bottom:2px;right:4px;font-size:9px;font-weight:700;color:rgba(255,255,255,.85);line-height:1;">' + String(p.zoneAttempts) + '</span>' : '')
      : hasZone
        ? '<div style="position:absolute;bottom:0;right:0;width:0;height:0;border-style:solid;border-width:0 0 20px 36px;border-color:transparent transparent ' + col + ' transparent;"></div>' +
          '<span style="position:absolute;bottom:1px;right:3px;font-size:10px;font-weight:800;color:#fff;line-height:1;">' + att + '</span>'
        : (hasFail ? '<span style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:14px;font-weight:800;color:#B45309;line-height:1;">' + p.fails + '</span>' : '')) +
    '</div></div>';
}
const rumbleAtt = (model, id, round, pi) => { const e = (model.results.rumble && model.results.rumble[round] && model.results.rumble[round][pi] && model.results.rumble[round][pi][id]) || {}; return (e.fails || 0) + (e.completed ? 1 : 0); };

export function detailHtml(model, ci, round, d, col) {
  const cf = cfg(model, ci, round); const n = cf.problems || 0;
  if (cf.mode === 'rumble') {
    return '<div class="rumble-lb-probs">' + Array.from({ length: n }, (_, pi) => {
      const done = rumbleCompleters(model, round, pi).indexOf(d.id) > -1;
      const perSc = done ? rumbleRouteScore(model, ci, round, pi) : 0;
      const tc = rumbleCompleters(model, round, pi, ci).length; const attC = rumbleAtt(model, d.id, round, pi);
      const attTitle = done ? ' · 完攀 +' + perSc + '分(嘗試' + attC + '次)' : (attC > 0 ? ' · 嘗試' + attC + '次,未完攀' : '');
      return '<div class="rumble-lb-prob' + (done ? ' done' : (attC > 0 ? ' tried' : '')) + '"' + (!done && attC > 0 ? ' style="background:#FFF6CC;border-color:#F2D675;"' : '') + ' title="' + escHtml(routeName(model, ci, round, pi)) + ' · 完攀' + tc + '人' + attTitle + '">' +
        '<span style="position:absolute;top:3px;left:4px;font-size:8px;font-weight:700;line-height:1;">' + escHtml(routeName(model, ci, round, pi)) + '</span>' +
        (done ? '<span style="font-size:11px;font-weight:800;line-height:1;">' + perSc + '</span><span style="position:absolute;bottom:3px;right:3px;font-size:7px;line-height:1;opacity:0.85;">' + attC + '</span>'
          : (attC > 0 ? '<span style="position:absolute;bottom:3px;right:3px;font-size:8px;font-weight:700;line-height:1;color:var(--muted);">' + attC + '</span>' : '')) + '</div>';
    }).join('') + '</div>';
  }
  if (cf.mode === 'spider') {
    return '<div class="rumble-lb-probs">' + Array.from({ length: n }, (_, pi) => {
      const sc = spiderRouteScore(model, d.id, round, pi); const has = sc > 0; const arrLen = spiderAttempts(model, d.id, round, pi).length; const attC = spiderRouteAttemptCount(model, d.id, round, pi);
      const dot = has ? tierColor(cf.probTiers && cf.probTiers[pi], sc) : 'transparent';
      return '<div class="rumble-lb-prob" style="background:' + (has ? dot : arrLen ? '#FFF6CC' : 'var(--bg3)') + ';border-color:' + (has ? dot : arrLen ? '#F2D675' : 'var(--border)') + ';" title="' + escHtml(routeName(model, ci, round, pi)) + (has ? ' · ' + sc + '分(第' + attC + '次) · 共' + arrLen + '次嘗試' : (arrLen ? ' · 共' + arrLen + '次嘗試,皆未得分' : '')) + '">' +
        '<span style="position:absolute;top:3px;left:4px;font-size:8px;font-weight:700;line-height:1;color:' + (has ? 'rgba(255,255,255,.85)' : 'var(--muted)') + '">' + escHtml(routeName(model, ci, round, pi)) + '</span>' +
        (has ? '<span style="font-size:12px;font-weight:800;line-height:1;color:#fff">' + sc + '</span><span style="position:absolute;bottom:3px;right:3px;font-size:8px;font-weight:700;line-height:1;color:#fff;opacity:0.95;">' + attC + '</span>'
          : (arrLen ? '<span style="position:absolute;bottom:3px;right:3px;font-size:8px;font-weight:700;line-height:1;color:var(--muted);">' + arrLen + '</span>' : '')) + '</div>';
    }).join('') + '</div>';
  }
  const ps = normalizeIfscProblems(model.results.ifsc && model.results.ifsc[round] && model.results.ifsc[round][d.id]);
  return '<div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:6px;">' + Array.from({ length: n }, (_, pi) => ifscCellHtml(routeName(model, ci, round, pi), ps[pi] || {}, col)).join('') + '</div>';
}

export function rumbleHeaderHtml(model, ci, round) {
  const cf = cfg(model, ci, round); const nH = cf.problems || 15;
  return '<div style="margin-bottom:8px;padding:8px 10px;background:var(--bg2);border:1px solid var(--border);border-radius:10px;"><div style="font-size:11px;color:var(--muted);font-weight:700;margin-bottom:6px;">各路線總分／完攀人數</div><div class="rumble-lb-probs" style="margin-top:0;">' +
    Array.from({ length: nH }, (_, pi) => {
      const tc = rumbleCompleters(model, round, pi, ci).length; const pp = (cf.probPoints && cf.probPoints[pi] != null) ? cf.probPoints[pi] : (cf.pointsPerProblem || 1000);
      return '<div class="rumble-lb-prob" title="' + escHtml(routeName(model, ci, round, pi)) + ' · 總分' + pp + ' · 完攀' + tc + '人"><span style="position:absolute;top:3px;left:4px;font-size:8px;font-weight:700;line-height:1;">' + escHtml(routeName(model, ci, round, pi)) + '</span><span style="font-size:11px;font-weight:800;line-height:1;color:var(--text);">' + pp + '</span><span style="position:absolute;bottom:3px;right:3px;font-size:7px;line-height:1;opacity:0.85;">' + tc + '人</span></div>';
    }).join('') + '</div></div>';
}

export function buildAthleteLiveCards(model, ci, round, q, col, sortMode, teamFirst) {
  const cf = cfg(model, ci, round);
  let data = rankRound(model, ci, round); if (!data.length) return '';
  let cli = q ? (data._meta ? data._meta.cli : -1) : -1;
  if (sortMode === 'bib') { data = data.slice().sort((a, b) => String(a.bib || '').localeCompare(String(b.bib || ''), undefined, { numeric: true })); cli = -1; }
  let html = '';
  if (cf.mode === 'rumble') html += rumbleHeaderHtml(model, ci, round);
  data.forEach((d, i) => {
    const rankNum = d.honorary ? null : (d.rank || i + 1); const hasScore = d.score > 0;
    if (cli >= 0 && i === cli) {
      const prot = (data._meta && data._meta.genderQuotaProtected) || 0;
      const lbl = prot > 0 ? '── 晉級線 前' + q + '名（依排名' + (q - prot) + '名＋性別保障' + prot + '名）──' : '── 晉級線 前' + q + '名 ──';
      html += '<div class="cutline"><div class="cutline-line"></div><div class="cutline-lbl">' + lbl + '</div><div class="cutline-line"></div></div>';
    }
    const rc = hasScore ? (rankNum === 1 ? 'gold' : rankNum === 2 ? 'silver' : rankNum === 3 ? 'bronze' : '') : '';
    const medal = d.honorary ? '榮' : hasScore ? (rankNum === 1 ? '🥇' : rankNum === 2 ? '🥈' : rankNum === 3 ? '🥉' : String(rankNum)) : '—';
    html += '<div class="lb-card' + (d.adv ? ' adv' : '') + '"><div class="lb-hdr"><div class="lb-rank ' + rc + '">' + medal + '</div>' +
      '<div class="lb-nm" style="flex-direction:column;align-items:flex-start;gap:2px;">' + (teamFirst && d.team ? '<div style="font-size:12px;font-weight:800;color:' + col + ';">' + escHtml(d.team) + '</div>' : '') + '<div style="display:flex;align-items:center;gap:4px;">' +
      (d.order > 0 && cf.mode === 'ifsc' ? '<span style="font-family:monospace;font-size:10px;color:var(--muted);background:var(--bg3);border:1px solid var(--border);padding:1px 4px;border-radius:4px;">出' + d.order + '</span>' : '') +
      (d.bib ? '<span style="font-family:monospace;font-size:11px;color:var(--muted);">#' + escHtml(d.bib) + '</span>' : '') + '<span>' + escHtml(d.name) + '</span></div>' +
      (d.team || d.gender ? '<div style="font-size:10px;color:var(--muted);">' + [d.team && !teamFirst ? escHtml(d.team) : '', d.gender ? escHtml(d.gender) : ''].filter(Boolean).join(' · ') + '</div>' : '') + '</div>' +
      (d.adv && q ? '<span class="adv-tag">↑' + (nextRoundName(model, ci, round) || '') + '</span>' : '') +
      (d.advExtra && q ? '<span class="adv-tag" style="background:rgba(245,166,35,.15);color:var(--amber);border-color:rgba(245,166,35,.3);margin-left:4px;">🛡️ 性別保障</span>' : '') +
      '<div style="text-align:right;"><div class="lb-sc" style="color:' + col + ';">' + (cf.mode === 'ifsc' ? Number(d.score).toFixed(1) : d.score) + '</div>' +
      ((cf.mode === 'rumble' || cf.mode === 'spider') && d.attempts ? '<div style="font-size:9px;color:var(--muted);">嘗試' + d.attempts + '次</div>' : '') + '</div></div>' + detailHtml(model, ci, round, d, col) + '</div>';
  });
  return html;
}
function nextRoundName(model, ci, round) { const rs = enabledRounds(model, ci); const i = rs.indexOf(round); return i >= 0 && rs[i + 1] ? RN[rs[i + 1]] : ''; }
const enabledR = (model, ci) => enabledRounds(model, ci).filter((r) => cfg(model, ci, r).mode !== 'teamfinal');
export { enabledR };

const catHeader = (c, label, fin) => '<div style="font-size:13px;font-weight:800;color:' + c.color + ';padding:6px 12px;background:' + c.color + '22;border-radius:10px;margin-bottom:6px;display:flex;align-items:center;gap:6px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + c.color + ';"></span>' + label + (fin ? '<span style="font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(62,207,142,.15);color:var(--green);font-weight:700;margin-left:6px;">已結束</span>' : '') + '</div>';

/** 成績表（依 liveCat／liveRound／sort 分五種情況，與舊版 renderLive 相同）。回傳 { note, board } */
export function renderLive(model, cats, { cat, round, sort, teamFirst }) {
  const fin = (ci, r) => !!(cats[ci].rounds[r] && cats[ci].rounds[r].finished);
  let board = '', note = '';
  if (cat === -1 && round === '') {
    cats.forEach((c, ci) => { const rounds = enabledR(model, ci); if (!rounds.length) return; let r = null, cards = ''; for (let ri = rounds.length - 1; ri >= 0; ri--) { const h = buildAthleteLiveCards(model, ci, rounds[ri], null, colorOf(model, ci), sort, teamFirst); if (h) { r = rounds[ri]; cards = h; break; } } if (!r) return; board += '<div style="margin-bottom:20px;">' + catHeader(c, escHtml(c.name) + ' · ' + RN[r], fin(ci, r)) + cards + '</div>'; });
    board = board || '<div style="text-align:center;padding:24px;color:var(--muted);">此比賽尚無選手</div>';
  } else if (cat === -1) {
    cats.forEach((c, ci) => { if (!enabledR(model, ci).includes(round)) return; const cards = buildAthleteLiveCards(model, ci, round, null, colorOf(model, ci), sort, teamFirst); if (!cards) return; board += '<div style="margin-bottom:20px;">' + catHeader(c, escHtml(c.name), fin(ci, round)) + cards + '</div>'; });
    board = board || '<div style="text-align:center;padding:24px;color:var(--muted);">' + RN[round] + '暫無成績</div>';
  } else if (round === '') {
    const col = colorOf(model, cat);
    enabledR(model, cat).forEach((r) => { const cards = buildAthleteLiveCards(model, cat, r, null, col, sort, teamFirst); if (!cards) return; board += '<div style="margin-bottom:20px;">' + catHeader({ color: col }, escHtml(RN[r]), fin(cat, r)) + cards + '</div>'; });
    board = board || '<div class="empty"><div class="ei">📊</div>此組別暫無選手</div>';
  } else {
    const cf = cfg(model, cat, round); const col = colorOf(model, cat); const q = round !== 'F' ? (cf.quota || null) : null;
    if (!cf.enabled) return { note: '', board: '<div style="text-align:center;padding:24px;color:var(--muted);font-style:italic;font-size:13px;">此組別未啟用 ' + RN[round] + '</div>' };
    const data = rankRound(model, cat, round); const prot = q ? ((data._meta && data._meta.genderQuotaProtected) || 0) : 0;
    const quotaTxt = prot > 0 ? '前 <strong style="color:var(--text);">' + (q - prot) + '</strong> 名依排名＋<strong style="color:var(--amber);">' + prot + '</strong> 名性別保障（共' + q + '名）晉 ' : '前 <strong style="color:var(--text);">' + q + '</strong> 名晉 ';
    const f = fin(cat, round);
    note = q ? '<div style="font-size:12px;color:var(--muted);padding:8px 12px;background:var(--bg2);border:1px solid var(--border);border-radius:10px;display:inline-flex;align-items:center;gap:6px;">' + quotaTxt + (nextRoundName(model, cat, round) || '下一輪') + '<span style="margin-left:6px;">' + modeBadge(cf.mode) + '</span>' + (f ? ' <span style="font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(62,207,142,.15);color:var(--green);font-weight:700;">已結束</span>' : '') + '</div>'
      : (f ? '<span style="font-size:11px;padding:4px 10px;border-radius:999px;background:rgba(62,207,142,.15);color:var(--green);font-weight:700;">已結束</span>' : '<span style="margin-left:6px;">' + modeBadge(cf.mode) + '</span>');
    board = data.length ? buildAthleteLiveCards(model, cat, round, q, col, sort, teamFirst) : '<div class="empty"><div class="ei">📊</div>此組別暫無選手</div>';
  }
  return { note, board };
}

/** 排名頁（舊版 renderRanking）：每輪一欄 */
export function renderRanking(model, cats, ci) {
  const enabled = enabledR(model, ci);
  if (!enabled.length) return '<div style="text-align:center;padding:24px;color:var(--muted);">此組別未啟用任何輪次</div>';
  const col = colorOf(model, ci); const displayRounds = enabled.slice().reverse();
  const std = categoryStandings(model, ci); const activeRound = std.activeRound;
  if (!std.athletes.length) return '<div class="empty"><div class="ei">🏆</div>此組別暫無選手</div>';
  const fmtScore = (id, r) => {
    const mode = cfg(model, ci, r).mode; const res = athleteResult(model, ci, id, r); let s;
    if (mode === 'rumble' || mode === 'spider') s = res.score ? (res.score + (res.attempts ? ' (' + res.attempts + '次)' : '')) : null;
    else { const st = res.ifscSt; if (!st || !st.score) s = null; else { const p = []; if (st.tops) p.push(st.tops + 'T' + st.topAtt); if (st.zones) p.push(st.zones + 'Z' + st.zoneAtt); s = (p.length ? p.join('/') : '0') + ' (' + st.score.toFixed(1) + ')'; } }
    if (!s) return '—'; if (r === 'F') return s;
    const sorted = rankRound(model, ci, r); const e = sorted.find((d) => d.id === id);
    return s + (e && e.score > 0 ? (e.honorary ? '/榮' : '/' + e.rank) : '');
  };
  const colW = Math.max(76, Math.floor(200 / displayRounds.length)) + 'px';
  const isLive = !(cats[ci].rounds[activeRound] && cats[ci].rounds[activeRound].finished);
  const activeQ = cfg(model, ci, activeRound).quota || null; const prot = activeQ ? ((rankRound(model, ci, activeRound)._meta || {}).genderQuotaProtected || 0) : 0;
  let html = '<div style="background:var(--bg2);border:1px solid var(--border);border-radius:16px;overflow:hidden;">';
  html += '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--bg3);border-bottom:1px solid var(--border);"><span style="font-size:12px;font-weight:700;color:var(--text);">' + RN[activeRound] + '成績排名</span>' + modeBadge(cfg(model, ci, activeRound).mode) +
    (prot > 0 ? '<span style="font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(245,166,35,.15);color:var(--amber);font-weight:700;">🛡️ 含' + prot + '名性別保障</span>' : '') +
    (isLive ? '<span style="font-size:10px;color:var(--red);font-weight:700;display:flex;align-items:center;gap:3px;margin-left:auto;"><span style="width:6px;height:6px;border-radius:50%;background:var(--red);animation:rclblink 1.2s infinite;display:inline-block;"></span>LIVE</span>' : '<span style="font-size:10px;color:var(--muted);margin-left:auto;">已結束</span>') + '</div>';
  html += '<div style="display:flex;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--bg3);"><div style="width:32px;flex-shrink:0;font-size:11px;font-weight:700;color:var(--muted);">名次</div><div style="flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--muted);padding-right:8px;">選手</div>' +
    displayRounds.map((r) => '<div style="width:' + colW + ';flex-shrink:0;text-align:center;font-size:11px;font-weight:700;color:' + (r === activeRound ? col : 'var(--muted)') + ';"><div>' + RN[r] + '</div><div style="margin-top:3px;">' + modeBadge(cfg(model, ci, r).mode) + '</div></div>').join('') + '</div>';
  std.athletes.forEach((ath) => {
    const rankNum = ath._rank; const isAdv = ath.round !== std.lowestRound; const nameStyle = isAdv ? 'font-size:14px;font-weight:800;' : 'font-size:13px;font-weight:700;';
    const ae = rankRound(model, ci, activeRound).find((d) => d.id === ath.id); const prot2 = !!(ae && ae.advExtra);
    html += '<div style="display:flex;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border);' + (isAdv ? 'background:rgba(78,142,247,.04);' : '') + '"><div style="width:32px;flex-shrink:0;font-size:13px;font-weight:700;color:' + (rankNum ? 'var(--text)' : 'var(--muted)') + ';">' + (ath.honorary ? '榮' : (rankNum || '—')) + '</div>' +
      '<div style="flex:1;min-width:0;overflow:hidden;padding-right:8px;"><div style="' + nameStyle + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + (ath.bib ? '<span style="font-family:monospace;font-size:10px;color:var(--muted);margin-right:3px;">#' + escHtml(ath.bib) + '</span>' : '') + escHtml(ath.name) + (isAdv ? '<span style="font-size:9px;color:#4e8ef7;font-weight:700;margin-left:4px;">↑' + RN[ath.round] + '</span>' : '') + (prot2 ? '<span style="font-size:9px;color:var(--amber);font-weight:700;margin-left:4px;">🛡️保障</span>' : '') + '</div>' +
      (ath.team || ath.gender ? '<div style="font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + [ath.team ? escHtml(ath.team) : '', ath.gender ? escHtml(ath.gender) : ''].filter(Boolean).join(' · ') + '</div>' : '') + '</div>' +
      displayRounds.map((r) => { const hasR = model.athletes.get(ath.id) && model.athletes.get(ath.id).rounds[r]; const sc = hasR ? fmtScore(ath.id, r) : '—'; const isActive = r === activeRound; return '<div style="width:' + colW + ';flex-shrink:0;text-align:center;font-size:11px;color:' + (sc === '—' ? 'var(--muted)' : (isActive ? col : 'var(--text)')) + ';' + (isActive && sc !== '—' ? 'font-weight:700;' : '') + '">' + sc + '</div>'; }).join('') + '</div>';
  });
  return html + '</div>';
}

/** 選手頁（舊版 renderAthletes 的清單部分；篩選按鈕由 React 畫） */
export function renderAthletes(model, cats, { sort, cat, round }) {
  const ids = [...model.athletes.values()];
  if (!ids.length) return '<div class="empty"><div class="ei">🧗</div>尚未新增選手</div>';
  let html = '';
  cats.forEach((c, ci) => {
    if (cat !== -1 && cat !== ci) return;
    const catIds = ids.filter((a) => a.catIdx === ci); if (!catIds.length) return;
    if (cat === -1) html += '<div style="font-size:13px;font-weight:800;color:' + c.color + ';margin:18px 0 8px;display:flex;align-items:center;gap:6px;"><span class="cat-dot" style="background:' + c.color + ';width:10px;height:10px;"></span>' + escHtml(c.name) + '<span style="font-size:11px;color:var(--muted);font-weight:500;">（' + catIds.length + ' 人）</span></div>';
    RK.forEach((r) => {
      if (round && round !== r) return;
      const ra = catIds.filter((a) => a.rounds[r]).slice();
      if (!ra.length) return;
      ra.sort((a, b) => { if (sort === 'bib') return String(a.bib || 'zzz').localeCompare(String(b.bib || 'zzz'), undefined, { numeric: true }); const ao = a.rounds[r].order || 9999, bo = b.rounds[r].order || 9999; if (ao !== bo) return ao - bo; return String(a.bib || 'zzz').localeCompare(String(b.bib || 'zzz'), undefined, { numeric: true }); });
      html += '<div style="font-size:11px;font-weight:700;color:var(--muted);margin:10px 0 6px;letter-spacing:.05em;">' + RN[r] + '（' + ra.length + ' 人）</div>';
      ra.forEach((a) => {
        const order = a.rounds[r].order;
        html += '<div class="ath-card"><div style="font-family:monospace;font-size:11px;color:var(--muted);min-width:28px;text-align:center;">' + (sort === 'order' ? (cfg(model, ci, r).mode === 'ifsc' ? (order ? '出' + order : '—') : '') : (a.bib ? '#' + a.bib : '—')) + '</div>' +
          '<div class="ath-avatar" style="background:' + c.color + '22;color:' + c.color + ';font-size:' + (a.bib ? '12px' : '16px') + ';">' + (a.bib ? '<span style="font-family:monospace;font-weight:800;">' + escHtml(a.bib) + '</span>' : escHtml((a.name || '?')[0])) + '</div>' +
          '<div class="ath-info"><div class="ath-nm">' + escHtml(a.name) + '</div><div class="ath-meta">' + (a.team ? escHtml(a.team) : '') + (a.gender ? ' · ' + escHtml(a.gender) : '') + '</div></div></div>';
      });
    });
  });
  return html || '<div class="empty"><div class="ei">🧗</div>沒有符合條件的選手</div>';
}

// ── 賽程（舊版 renderSchedule；新資料的 schedule 結構轉成舊的列）──
const SCHED_ROWS = [['報到', 'checkIn'], ['隔離', 'isolation'], ['換線', 'routeChange'], ['比賽', 'competition']];
const schedFmt = (a, b) => (a && b ? a + '–' + b : a || b || '');
const schedDow = (d) => { const p = (d || '').split('-'); if (p.length !== 3) return ''; const x = new Date(+p[0], +p[1] - 1, +p[2]); return isNaN(x.getTime()) ? '' : '（' + '日一二三四五六'[x.getDay()] + '）'; };
export const schedDateLabel = (d) => { if (!d) return '未指定日期'; const p = d.split('-'); if (p.length !== 3) return d; return (+p[1]) + '月' + (+p[2]) + '日' + schedDow(d); };
export function schedItems(model, cats) {
  const items = [];
  cats.forEach((c, ci) => { enabledR(model, ci).forEach((r) => { const rd = (c.rounds[r] && c.rounds[r].schedule) || {}; const dt = rd.date || '';
    SCHED_ROWS.forEach(([lbl, k]) => { const s = rd[k] && rd[k].start, e = rd[k] && rd[k].end; if (s || e) items.push({ date: dt, start: s || '', end: e || '', label: RN[r] + '·' + lbl, catIdx: ci, catColor: c.color, catName: c.name }); });
    (rd.custom || []).forEach((cu) => { if (cu.label || cu.start || cu.end) items.push({ date: dt, start: cu.start || '', end: cu.end || '', label: RN[r] + '·' + (cu.label || '自訂'), catIdx: ci, catColor: c.color, catName: c.name }); }); }); });
  return items;
}
export function schedHasData(model, cats, ci) { return schedItems(model, cats).some((it) => it.catIdx === ci); }
export function renderSchedule(model, cats, scheduleEvents, { selCats, viewAll, showEvents }) {
  const items = schedItems(model, cats); const events = [];
  (scheduleEvents || []).forEach((e) => { if (e.title || e.start || e.end) events.push({ date: e.date || '', start: e.start || '', end: e.end || '', title: e.title || '活動' }); });
  if (!items.length && !events.length) return '<div style="text-align:center;padding:36px 16px;color:var(--muted);">📋<div style="margin-top:8px;font-size:13px;">尚未設定賽程</div></div>';
  const selItems = items.filter((it) => viewAll || selCats.includes(it.catIdx)); const selEvents = showEvents ? events : [];
  if (!selItems.length && !selEvents.length) return '<div style="text-align:center;padding:36px 16px;color:var(--muted);">🔍<div style="margin-top:8px;font-size:13px;">所選組別尚無賽程，請從上方切換組別</div></div>';
  const dk = {}; selItems.forEach((it) => { dk[it.date] = true; }); selEvents.forEach((e) => { dk[e.date] = true; });
  const dates = Object.keys(dk).sort((a, b) => { if (!a) return 1; if (!b) return -1; return a < b ? -1 : a > b ? 1 : 0; });
  let html = ''; const PXMIN = 1.3, GUTTER = 44, MINBOX = 24, SHORT_MIN = 20, SHORT_BOX = 58;
  const hm = (t) => { const p = (t || '').split(':'); if (p.length !== 2) return null; const h = +p[0], m = +p[1]; return isNaN(h) || isNaN(m) ? null : h * 60 + m; };
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  dates.forEach((d) => {
    const dItems = selItems.filter((it) => it.date === d); const dEvents = selEvents.filter((e) => e.date === d);
    const catsPresent = []; cats.forEach((c, ci) => { if (dItems.some((it) => it.catIdx === ci)) catsPresent.push(ci); });
    const colCount = catsPresent.length || 1;
    const boxFloor = (b) => { if ((b.e - b.s) < SHORT_MIN) return SHORT_BOX; if (!b.event && colCount > 1) return SHORT_BOX; return MINBOX; };
    const boxes = []; let minS = null, maxE = null; const noTime = [];
    dItems.forEach((it) => { let s = hm(it.start), e = hm(it.end); if (s === null && e === null) { noTime.push(it); return; } if (s === null) s = e - 30; if (e === null) e = s + 30; if (e <= s) e += 1440; boxes.push({ lane: catsPresent.indexOf(it.catIdx), s, e, label: it.label, color: it.catColor, range: schedFmt(it.start, it.end) }); if (minS === null || s < minS) minS = s; if (maxE === null || e > maxE) maxE = e; });
    dEvents.forEach((ev) => { let s = hm(ev.start), e = hm(ev.end); if (s === null && e === null) { noTime.push({ label: ev.title, range: schedFmt(ev.start, ev.end), isEvent: true }); return; } if (s === null) s = e - 30; if (e === null) e = s + 30; if (e <= s) e += 1440; boxes.push({ event: true, s, e, label: ev.title, range: schedFmt(ev.start, ev.end) }); if (minS === null || s < minS) minS = s; if (maxE === null || e > maxE) maxE = e; });
    html += '<div style="background:var(--bg2);border:1px solid var(--border);border-radius:14px;padding:14px 16px;margin-bottom:12px;">';
    html += '<div style="font-weight:800;font-size:15px;margin-bottom:10px;">' + escHtml(schedDateLabel(d)) + '</div>';
    html += '<div style="display:flex;margin-bottom:6px;font-size:12px;font-weight:800;"><div style="flex:0 0 ' + GUTTER + 'px;"></div>' + catsPresent.map((ci) => '<div style="flex:1;min-width:0;color:' + cats[ci].color + ';padding-left:4px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + cats[ci].color + ';margin-right:5px;"></span>' + escHtml(cats[ci].name) + '</div>').join('') + '</div>';
    if (minS === null) {
      html += '<div style="font-size:12.5px;">' + noTime.map((it) => '<div style="display:flex;justify-content:space-between;padding:5px 0;border-top:1px solid var(--border);"><span>' + (it.isEvent ? '📣 ' : '') + escHtml(it.label) + '</span><span style="color:var(--muted);font-variant-numeric:tabular-nums;">' + escHtml(it.range || '未填時間') + '</span></div>').join('') + '</div></div>'; return;
    }
    const bs = {}; bs[minS] = 1; bs[maxE] = 1; boxes.forEach((b) => { bs[b.s] = 1; bs[b.e] = 1; });
    const bounds = Object.keys(bs).map(Number).sort((a, b) => a - b); const segRate = [], segH = [];
    for (let bi = 0; bi < bounds.length - 1; bi++) { const t0 = bounds[bi], t1 = bounds[bi + 1]; let rate = PXMIN; boxes.forEach((b) => { if (b.s <= t0 && b.e >= t1) { const r = boxFloor(b) / (b.e - b.s); if (r > rate) rate = r; } }); segRate.push(rate); segH.push((t1 - t0) * rate); }
    const Ymap = {}; Ymap[bounds[0]] = 0; let accY = 0; for (let bi = 0; bi < bounds.length - 1; bi++) { accY += segH[bi]; Ymap[bounds[bi + 1]] = accY; }
    const Ypos = (t) => { if (Ymap[t] !== undefined) return Ymap[t]; for (let bi = 0; bi < bounds.length - 1; bi++) { if (t > bounds[bi] && t < bounds[bi + 1]) return Ymap[bounds[bi]] + (t - bounds[bi]) * segRate[bi]; } return t < bounds[0] ? 0 : accY; };
    const H = accY + 6;
    html += '<div style="position:relative;height:' + H + 'px;margin-left:' + GUTTER + 'px;">';
    for (let t = Math.ceil(minS / 60) * 60; t <= maxE; t += 60) { const y = Ypos(t); html += '<div style="position:absolute;left:0;right:0;top:' + y + 'px;border-top:1px dashed var(--border);"></div><div style="position:absolute;left:-' + GUTTER + 'px;width:' + (GUTTER - 4) + 'px;top:' + y + 'px;transform:translateY(-50%);text-align:right;font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums;">' + pad2(Math.floor(t / 60) % 24) + ':00</div>'; }
    const laneW = 100 / colCount;
    const pack = (arr) => { arr.sort((a, b) => a.s - b.s || a.e - b.e); let i = 0; while (i < arr.length) { let ce = arr[i].e; let j = i + 1; const cl = [arr[i]]; while (j < arr.length && arr[j].s < ce) { cl.push(arr[j]); ce = Math.max(ce, arr[j].e); j++; } const cols = []; cl.forEach((b) => { let placed = false; for (let k = 0; k < cols.length; k++) { if (cols[k] <= b.s) { b.col = k; cols[k] = b.e; placed = true; break; } } if (!placed) { b.col = cols.length; cols.push(b.e); } }); cl.forEach((b) => { b.cols = cols.length; }); i = j; } };
    for (let L = 0; L < colCount; L++) pack(boxes.filter((b) => !b.event && b.lane === L)); pack(boxes.filter((b) => b.event));
    boxes.sort((a, b) => a.s - b.s);
    boxes.forEach((b) => {
      const top = Ypos(b.s), h = Ypos(b.e) - top; const sub = b.cols || 1, col = b.col || 0;
      if (b.event) { const ew = 100 / sub, el2 = col * ew; html += '<div title="' + escHtml(b.label + ' ' + b.range) + '" style="position:absolute;top:' + top + 'px;height:' + h + 'px;left:calc(' + el2 + '% + 2px);width:calc(' + ew + '% - 4px);box-sizing:border-box;background:var(--bg3);border:1px dashed var(--muted);border-radius:8px;padding:3px 8px;overflow:visible;"><div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:1px 6px;"><span style="font-weight:700;font-size:12px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">📣 ' + escHtml(b.label) + '</span><span style="font-size:10.5px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;line-height:1.3;">' + escHtml(b.range) + '</span></div></div>'; }
      else { const base = b.lane * laneW; const subW = laneW / sub; const left = base + col * subW; html += '<div title="' + escHtml(b.label + ' ' + b.range) + '" style="position:absolute;top:' + top + 'px;height:' + h + 'px;left:calc(' + left + '% + 2px);width:calc(' + subW + '% - 4px);box-sizing:border-box;background:' + b.color + '22;border:1px solid ' + b.color + '55;border-left:3px solid ' + b.color + ';border-radius:8px;padding:3px 6px;overflow:visible;"><div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:1px 6px;"><span style="font-weight:700;font-size:11px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">' + escHtml(b.label) + '</span><span style="font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;line-height:1.3;">' + escHtml(b.range) + '</span></div></div>'; }
    });
    html += '</div>';
    if (noTime.length) html += '<div style="margin-top:8px;font-size:12px;">' + noTime.map((it) => '<div style="display:flex;justify-content:space-between;padding:4px 0;border-top:1px solid var(--border);color:var(--muted);"><span>' + (it.isEvent ? '📣 ' : '') + escHtml(it.label) + '（未填時間）</span></div>').join('') + '</div>';
    html += '</div>';
  });
  return html;
}

// ── 雙人隊（舊版卡片樣式：隊別為首、隊員放在隊別下、分數在右）──
const teamCard = (rank, name, members, scoreText, sub, extra, adv) => {
  const rc = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : '';
  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : (rank ? String(rank) : '—');
  return '<div class="lb-card' + (adv ? ' adv' : '') + '"><div class="lb-hdr"><div class="lb-rank ' + rc + '">' + medal + '</div><div class="lb-nm" style="flex-direction:column;align-items:flex-start;gap:2px;min-width:0;"><div>' + escHtml(name) + '</div>' +
    '<div style="font-size:10px;color:var(--muted);font-weight:500;">' + members.map((m) => (m.bib ? '#' + escHtml(m.bib) + ' ' : '') + escHtml(m.name) + (m.gender ? '（' + escHtml(m.gender) + '）' : '')).join('　') + '</div>' + (sub ? '<div style="font-size:10px;color:var(--muted);font-weight:500;">' + sub + '</div>' : '') + '</div>' +
    '<div style="text-align:right;flex-shrink:0;"><div class="lb-sc" style="color:#4e8ef7;">' + scoreText + '</div></div></div>' + (extra || '') + '</div>';
};
const f1 = (x) => String(Math.round(x * 10) / 10);
export function renderTeams(board, events, routeNames, col, which = '', prelimCells = null, prelimHeader = '') {
  let html = '';
  const prelimRank = new Map(board.prelim.map((r) => [r.teamId, r.rank]));
  if (board.final.length && which !== 'Q') {
    html += '<div style="margin-bottom:20px;">' + catHeader({ color: col }, '決賽 · 隊伍', false) +
      board.final.map((r) => {
        const cells = r.members.map((m) => '<div style="margin-top:8px;"><div style="font-size:10px;color:var(--muted);margin-bottom:3px;">' + (m.bib ? '#' + escHtml(m.bib) + ' ' : '') + escHtml(m.name) + '</div><div style="display:flex;gap:10px;flex-wrap:wrap;">' + (board.finalRounds || []).map((rd) => {
          const mine = (events || []).filter((e) => e.athleteId === m.id && e.roundId === rd.id).map((e) => ({ route: String(e.routeIndex), type: e.type, t: e.t, round: e.roundId }));
          const res = finalPlayerRound(mine, rd.routes, undefined);
          return '<div style="display:flex;gap:3px;">' + rd.routes.map((rt) => { const R = res.routes[rt]; const onR = mine.filter((e) => e.route === rt).sort((a, b) => a.t - b.t); const z = onR.find((e) => e.type === 'zone' || e.type === 'top'); const fails = z ? onR.filter((e) => e.type === 'fail' && e.t > z.t).length : onR.filter((e) => e.type === 'fail').length;
            return ifscCellHtml(routeNames[+rt] || 'B' + (+rt + 1), { top: R.top, zone: R.zone, topAttempts: R.topAttempt, zoneAttempts: R.zoneAttempt, fails }, col); }).join('') + '</div>'; }).join('') + '</div></div>').join('');
        return teamCard(r.rank, r.name, r.members, f1(r.score), '初賽第 ' + prelimRank.get(r.teamId) + ' 名・' + r.rounds.map((x, i) => '回合' + (i + 1) + '：' + f1(x.score)).join('　') + '・嘗試' + r.attempts + '次', cells, true);
      }).join('') + '</div>';
  }
  if (which !== 'F') html += '<div style="margin-bottom:20px;">' + catHeader({ color: col }, '初賽 · 隊伍', false) + '<div style="font-size:11px;color:var(--muted);margin:-2px 0 6px;">分數隨完攀人數即時變動</div>' + prelimHeader +
    (board.prelim.map((r) => teamCard(r.rank, r.name, r.members, f1(r.score), '嘗試' + r.attempts + '次', prelimCells ? r.members.map((m) => '<div style="margin-top:8px;"><div style="font-size:10px;color:var(--muted);margin-bottom:3px;">' + (m.bib ? '#' + escHtml(m.bib) + ' ' : '') + escHtml(m.name) + '</div>' + prelimCells(m.id) + '</div>').join('') : '', false)).join('') || '<div class="empty"><div class="ei">📊</div>尚無隊伍</div>') + '</div>';
  return html;
}

/** 選手頁（雙人隊賽事）：以隊伍為單位，隊伍名稱在前、隊員在下；標示資格賽／決賽（決賽顯示出場序） */
export function renderAthleteTeams(board, athletes, { sort, round }) {
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const lineup = new Map((board.lineup || []).map((l) => [l.teamId, l]));
  const col = '#4e8ef7';
  let teams = board.prelim.map((r) => ({ id: r.teamId, name: r.name, members: r.members, final: lineup.get(r.teamId) || null, prelimRank: r.rank }));
  if (round === 'F') teams = teams.filter((t) => t.final);
  const minBib = (t) => t.members.map((m) => String(m.bib || 'zzz')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  const minQ = (t) => Math.min(...t.members.map((m) => ((byId.get(m.id) || {}).participation || {}).Q?.order || 9999));
  teams.sort((a, b) => {
    if (sort === 'bib') return minBib(a).localeCompare(minBib(b), undefined, { numeric: true });
    if (round !== 'Q' && (a.final || b.final)) { if (a.final && b.final) return a.final.order - b.final.order; return a.final ? -1 : 1; }
    return minQ(a) - minQ(b);
  });
  let html = '<div style="font-size:11px;font-weight:700;color:var(--muted);margin:10px 0 6px;letter-spacing:.05em;">' + (round === 'F' ? '決賽' : round === 'Q' ? '資格賽' : '全部') + '（' + teams.length + ' 隊）</div>';
  teams.forEach((t) => {
    html += '<div class="ath-card" style="flex-direction:column;align-items:stretch;gap:8px;"><div style="display:flex;align-items:center;gap:8px;">' +
      '<div style="font-size:15px;font-weight:800;flex:1;min-width:0;color:' + col + ';">' + escHtml(t.name) + '</div>' +
      (t.final ? '<span class="adv-tag">決賽 出' + t.final.order + '</span>' : '') + '<span class="mode-badge mode-rumble">初賽第' + t.prelimRank + '名</span></div>' +
      t.members.map((m) => '<div style="display:flex;align-items:center;gap:10px;"><div class="ath-avatar" style="background:' + col + '22;color:' + col + ';font-size:12px;"><span style="font-family:monospace;font-weight:800;">' + escHtml(m.bib || (m.name || '?')[0]) + '</span></div><div class="ath-info"><div class="ath-nm" style="font-size:14px;">' + escHtml(m.name) + '</div><div class="ath-meta">' + (m.gender ? escHtml(m.gender) : '') + '</div></div></div>').join('') + '</div>';
  });
  const un = board.unassigned || [];
  if (un.length && round !== 'F') html += '<div style="font-size:11px;font-weight:700;color:var(--muted);margin:14px 0 6px;">尚未編隊（' + un.length + ' 人）</div>' + un.map((a) => '<div class="ath-card"><div class="ath-info"><div class="ath-nm" style="font-size:14px;">' + (a.bib ? '#' + escHtml(a.bib) + ' ' : '') + escHtml(a.name) + '</div></div></div>').join('');
  return html || '<div class="empty"><div class="ei">🧗</div>尚無隊伍</div>';
}
