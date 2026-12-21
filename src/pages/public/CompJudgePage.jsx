import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { publicClient, memberClient } from '../../api/client';
import { tierColor } from '../../comp/engine/tierColor';
import { initLocal, toggleZone, toggleTop, topAfterZoneRetry, toggleTried, adjustFails, adjustAttempts, toStored, previewScore } from '../../comp/engine/ifscEdit';

// 新版計分：裁判頁（免登入，用臨時代碼；會員席位登入之後再接）。網址：/comp/judge/<賽事代號>
const RN = { Q: '資格賽', S: '準決賽', F: '決賽' };
const input = { height: 44, borderRadius: 10, border: '1px solid #ddd', padding: '0 12px', fontSize: 18, letterSpacing: 2, textTransform: 'uppercase', width: '100%', boxSizing: 'border-box' };
const big = (on, c = '#C0392B') => ({ minHeight: 48, borderRadius: 12, border: `2px solid ${c}`, background: on ? c : '#fff', color: on ? '#fff' : c, fontSize: 16, fontWeight: 700, padding: '0 14px', cursor: 'pointer' });
/** IFSC 路線格子：Top＝整格實心＋左上 Top 嘗試次數、右下 Zone 嘗試次數；只有 Zone＝右下斜切半格＋只顯示 Zone 次數（不顯示總嘗試）；有失敗無成績＝橘色＋失敗數；已嘗試＝灰。 */
/** 路線格子右上角的淡色路線編號（深色格子用淡白、淺色格子用淡灰），不與中央／左上／右下的成績數字重疊。 */
const RouteTag = ({ label, light }) => (label ? <span style={{ position: 'absolute', top: 3, right: 5, fontSize: 10, fontWeight: 700, lineHeight: 1, maxWidth: 34, overflow: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none', color: light ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,.28)' }}>{label}</span> : null);
function IfscCell({ label, v, disabled, onClick }) {
  const col = '#C0392B'; const p = v || {};
  const hasTop = !!p.top, hasZone = !!p.zone && !p.top, hasTried = !hasTop && !hasZone && !!p.tried, hasFail = !hasTop && !hasZone && !hasTried && p.fails > 0;
  const bg = hasTop ? col : hasZone ? '#F6E3E0' : hasTried ? '#B8B8C2' : hasFail ? '#FFE8CC' : '#fff';
  const border = hasTop || hasZone ? col : hasTried ? '#7a7a8a' : hasFail ? '#F5B971' : '#bbb';
  const abs = (pos, size, color, txt) => <span style={{ position: 'absolute', ...pos, fontSize: size, fontWeight: 800, color, lineHeight: 1 }}>{txt}</span>;
  return <button disabled={disabled} onClick={onClick} style={{ position: 'relative', overflow: 'hidden', width: 56, height: 48, borderRadius: 10, border: `2px solid ${border}`, background: bg, padding: 0, cursor: 'pointer' }}>
    <RouteTag label={label} light={hasTop || hasTried} />
    {hasTop && <>{abs({ top: 4, left: 6 }, 18, '#fff', p.topAttempts)}{p.zone && abs({ bottom: 3, right: 6 }, 12, 'rgba(255,255,255,.9)', p.zoneAttempts)}</>}
    {hasZone && <>
      <div style={{ position: 'absolute', inset: 0, background: col, clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }} />
      {abs({ bottom: 3, right: 6 }, 16, '#fff', p.zoneAttempts)}
</>}
    {hasFail && abs({ top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }, 18, '#B45309', p.fails)}
    {!hasTop && !hasZone && !hasFail && abs({ top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }, 18, hasTried ? '#fff' : '#bbb', hasTried ? '×' : '·')}
  </button>;
}
/** 大亂鬥路線格子：完攀＝綠色＋第幾次拿到（置中）；只有失敗＝橘色＋失敗次數（右下角，不與分數混淆）；未登記＝白色。 */
function RumbleCell({ label, v, disabled, onClick }) {
  const p = v || {}; const done = !!p.completed; const fail = !done && p.fails > 0;
  const bg = done ? '#2D7D46' : fail ? '#FFE8CC' : '#fff'; const border = done ? '#2D7D46' : fail ? '#F5B971' : '#bbb';
  return <button disabled={disabled} onClick={onClick} style={{ position: 'relative', width: 56, height: 48, borderRadius: 10, border: `2px solid ${border}`, background: bg, color: done ? '#fff' : fail ? '#B45309' : '#bbb', fontSize: 20, fontWeight: 800, padding: 0, cursor: 'pointer' }}>
    <RouteTag label={label} light={done} />
    {done ? (p.fails || 0) + 1 : fail ? <span style={{ position: 'absolute', bottom: 3, right: 6, fontSize: 13, fontWeight: 800 }}>{p.fails}</span> : '·'}</button>;
}
/** 小蜘蛛人路線格子：有得分＝綠色，中間最高分、右下角拿到該分數的總嘗試次數；只有嘗試沒得分＝橘色顯示已嘗試次數；未登記＝白色。 */
function SpiderCell({ label, v, tiers, disabled, onClick }) {
  const arr = Array.isArray(v) ? v : []; const best = arr.length ? Math.max(...arr) : 0; const has = best > 0;
  const att = has ? arr.indexOf(best) + 1 : 0;
  const tc = has ? tierColor(tiers, best) : ''; const bg = has ? tc : arr.length ? '#FFE8CC' : '#fff'; const border = has ? tc : arr.length ? '#F5B971' : '#bbb';
  return <button disabled={disabled} onClick={onClick} style={{ position: 'relative', width: 56, height: 48, borderRadius: 10, border: `2px solid ${border}`, background: bg, color: has ? '#fff' : arr.length ? '#B45309' : '#bbb', fontSize: 20, fontWeight: 800, padding: 0, cursor: 'pointer' }}>
    <RouteTag label={label} light={has} />
    {has ? <>{best}<span style={{ position: 'absolute', bottom: 3, right: 6, fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.9)' }}>{att}</span></> : arr.length ? <span style={{ position: 'absolute', bottom: 3, right: 6, fontSize: 13, fontWeight: 800 }}>{arr.length}</span> : '·'}</button>;
}
const msgOf = (e) => e?.response?.data?.message || e?.message || '失敗';
const KEY = (id) => `compJudge_${id}`;
const IS_COMP_SITE = import.meta.env.VITE_BUILD_TARGET === 'comp';
const APP_ORIGIN = 'https://app.redrocktaiwan.com';

function Counter({ label, value, onMinus, onPlus, disabled }) {
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0' }}><span style={{ width: 90, color: '#444' }}>{label}</span>
    <button disabled={disabled} style={big(false, '#555')} onClick={onMinus}>−</button><b style={{ minWidth: 28, textAlign: 'center', fontSize: 20 }}>{value}</b><button disabled={disabled} style={big(false, '#555')} onClick={onPlus}>＋</button></div>;
}


// ── 雙人隊決賽：每位選手一個視窗，三顆大按鈕「失敗／ZONE／TOP」＋撤銷（3 分鐘內自己的最後一筆）──
const newCid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const UNDO_MS = 3 * 60 * 1000;
function TeamFinalBlock({ block, compId, token, load, locked, offset, setErr, mode }) {
  const [sel, setSel] = useState(null); // { athlete, team }
  const [busy, setBusy] = useState(false);
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const routes = block.routes.filter((r) => r.index + 1 >= block.fromRoute && r.index + 1 <= block.toRoute);
  const roundOf = (ri) => (block.finalRounds || []).find((r) => (r.routes || []).includes(ri));
  const aById = new Map(block.athletes.map((a) => [a.id, a]));
  const teams = (block.teams || []).filter((t) => t.members.some((m) => aById.has(m)))
    .sort((x, y) => Math.min(...x.members.map((m) => aById.get(m)?.order ?? 999)) - Math.min(...y.members.map((m) => aById.get(m)?.order ?? 999)));
  const evOf = (aid, roundId) => (block.events || []).filter((e) => e.athleteId === aid && e.roundId === roundId).sort((a, b) => a.t - b.t);
  const mark = (aid, r) => { const rd = roundOf(r.index); if (!rd) return ''; const es = evOf(aid, rd.id).filter((e) => e.routeIndex === r.index); if (es.some((e) => e.type === 'top')) return 'T'; if (es.some((e) => e.type === 'zone')) return 'Z'; return es.length ? `×${es.length}` : ''; };
  const isNet = (e) => !e.response || e.code === 'ECONNABORTED' || e.response.status >= 500;
  const send = async (route, type) => {
    const clientId = newCid(); setBusy(true); setErr('');
    for (let i = 0; i < 6; i++) {
      try {
        await publicClient.post(`/comp-judge/${compId}/team-event`, { categoryId: block.categoryId, round: block.round, routeIndex: route.index, athleteId: sel.athlete.id, type, deviceTime: Date.now() + offset, clientId, expectMode: mode }, { ...auth, timeout: 10000 });
        await load(); setBusy(false); return;
      } catch (e) {
        if (e?.response?.data?.error === 'MODE_CHANGED') { setErr(msgOf(e)); await load(); setBusy(false); return; }
        if (!isNet(e)) { setErr(msgOf(e)); setBusy(false); return; }
        await new Promise((r) => setTimeout(r, [800, 1500, 3000, 5000, 8000, 10000][i]));
      }
    }
    setErr('網路持續不穩，這一筆「尚未送出」，請確認網路後再按一次。'); setBusy(false);
  };
  const undo = async (ev) => {
    setBusy(true); setErr('');
    try { await publicClient.post(`/comp-judge/${compId}/team-event/${ev.id}/undo`, {}, { ...auth, timeout: 10000 }); await load(); } catch (e) { setErr(msgOf(e)); }
    setBusy(false);
  };
  return <div>
    <div style={{ fontSize: 13, color: '#666', margin: '4px 0 8px' }}>負責路線：{routes.map((r) => r.name).join('、')}。點選手 → 按「失敗／ZONE／TOP」。</div>
    {teams.map((t) => <div key={t.id} style={{ border: '1px solid #eee', borderRadius: 12, padding: 10, margin: '8px 0' }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>{t.name}</div>
      {t.members.filter((m) => aById.has(m)).map((m) => { const a = aById.get(m); return <button key={m} disabled={locked} onClick={() => setSel({ athlete: a, team: t })} style={{ ...big(false, '#333'), width: '100%', textAlign: 'left', margin: '3px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span><b>{a.bib}</b> {a.name}</span><span>{routes.map((r) => { const k = mark(a.id, r); return k ? `${r.name}:${k} ` : ''; })}</span></button>; })}
    </div>)}
    {sel && <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 50 }} onClick={() => !busy && setSel(null)}>
      <div style={{ background: '#fff', width: '100%', maxWidth: 560, borderRadius: '18px 18px 0 0', padding: 18, boxSizing: 'border-box' }} onClick={(e) => e.stopPropagation()}>
        <b style={{ fontSize: 18 }}>{sel.athlete.bib} {sel.athlete.name}</b><span style={{ marginLeft: 8, color: '#666' }}>{sel.team.name}</span>
        {routes.map((r) => { const rd = roundOf(r.index); const es = rd ? evOf(sel.athlete.id, rd.id) : []; return <div key={r.index} style={{ margin: '12px 0', padding: 10, background: '#FBF5F5', borderRadius: 12 }}>
          <div style={{ marginBottom: 8, color: '#444' }}>路線 <b>{r.name}</b>　{rd ? `回合 ${rd.name || rd.id}` : ''}　本回合已嘗試 <b>{es.length}</b> 次</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button disabled={busy} style={{ ...big(true, '#854F0B'), flex: 1, minHeight: 64 }} onClick={() => send(r, 'fail')}>失敗 +1</button>
            <button disabled={busy} style={{ ...big(true, '#2D7D46'), flex: 1, minHeight: 64 }} onClick={() => send(r, 'zone')}>ZONE</button>
            <button disabled={busy} style={{ ...big(true, '#C0392B'), flex: 1, minHeight: 64 }} onClick={() => send(r, 'top')}>TOP</button></div>
          <div style={{ fontSize: 12, color: '#666', marginTop: 6 }}>紀錄：{es.length ? es.map((e) => `${e.routeIndex === r.index ? '' : '(他路線)'}${{ fail: '失敗', zone: 'ZONE', top: 'TOP' }[e.type]}`).join(' → ') : '尚無'}</div>
          {(() => { const mine = es.filter((e) => e.mine && e.routeIndex === r.index && Date.now() - e.serverAt < UNDO_MS).pop(); return mine ? <button disabled={busy} style={{ ...big(false, '#A32D2D'), marginTop: 8, minHeight: 40 }} onClick={() => undo(mine)}>撤銷上一筆（{{ fail: '失敗', zone: 'ZONE', top: 'TOP' }[mine.type]}）</button> : null; })()}
        </div>; })}
        <button style={{ ...big(false, '#999'), width: '100%' }} onClick={() => setSel(null)}>關閉</button>
      </div></div>}
  </div>;
}

export default function CompJudgePage() {
  const { compId } = useParams();
  const [token, setToken] = useState(() => { try { return localStorage.getItem(KEY(compId)) || ''; } catch { return ''; } });
  const [code, setCode] = useState(''); const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [sendState, setSendState] = useState(null); // null | { tries, error }
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  const [offset, setOffset] = useState(0); // 裝置時鐘與伺服器的差（毫秒），決賽事件排序用
  useEffect(() => { if (!token) return; const t0 = Date.now(); publicClient.get(`/comp-judge/${compId}/time`).then((r) => { const t1 = Date.now(); setOffset(r.data.now - Math.round((t0 + t1) / 2)); }).catch(() => {}); }, [compId, token]);
  const [q, setQ] = useState('');
  const [bi, setBi] = useState(0); const [route, setRoute] = useState(null); const [ath, setAth] = useState(null); const [loc, setLoc] = useState(null); const [busy, setBusy] = useState(false);
  // 會員席位：已登入會員帳號時列出自己持有的席位（comp 獨立網域沒有會員登入狀態，導去會員端登入後會回到這一頁）
  const [mine, setMine] = useState(null);
  useEffect(() => {
    if (token || IS_COMP_SITE) return;
    let has = false; try { has = !!localStorage.getItem('member_token'); } catch {}
    if (!has) return;
    memberClient.get(`/comp-judge/${compId}/my-seats`).then((r) => setMine(r.data.seats || [])).catch(() => setMine([]));
  }, [compId, token]);
  const loginSeat = async (seatId) => {
    try { const r = await memberClient.post(`/comp-judge/${compId}/login-member`, { seatId }); try { localStorage.setItem(KEY(compId), r.data.token); } catch {} setToken(r.data.token); setErr(''); }
    catch (e) { setErr(msgOf(e)); }
  };
  const memberLoginUrl = `${IS_COMP_SITE ? APP_ORIGIN : ''}/member/login?redirect=${encodeURIComponent(`/comp/judge/${compId}`)}`;
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const load = useCallback(async () => {
    if (!token) return;
    try { setData((await publicClient.get(`/comp-judge/${compId}/data`, { headers: { Authorization: `Bearer ${token}` } })).data); setErr(''); }
    catch (e) { setErr(msgOf(e)); if (e?.response?.status === 401) { setToken(''); try { localStorage.removeItem(KEY(compId)); } catch {} } }
  }, [compId, token]);
  useEffect(() => { load(); }, [load]);
  // 每 10 秒重新讀取（沒有在輸入時）：演練→正式自動切換時，畫面立刻跟著換
  useEffect(() => { if (!token || ath) return; const t = setInterval(() => { if (!document.hidden) load(); }, 10000); return () => clearInterval(t); }, [token, ath, load]);
  // 從會員首頁「裁判計分」按鈕進來（?auto=1）：只有一個席位就直接登入
  const autoGo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('auto') === '1';
  useEffect(() => { if (autoGo && !token && mine && mine.length === 1) loginSeat(mine[0].id); }, [autoGo, token, mine]); // eslint-disable-line

  const login = async () => {
    try { const r = await publicClient.post(`/comp-judge/${compId}/login-code`, { code }); try { localStorage.setItem(KEY(compId), r.data.token); } catch {} setToken(r.data.token); setErr(''); }
    catch (e) { setErr(msgOf(e)); }
  };
  const logout = () => { try { localStorage.removeItem(KEY(compId)); } catch {} setToken(''); setData(null); };

  if (!token) return <div style={{ maxWidth: 380, margin: '60px auto', padding: 20, fontFamily: 'sans-serif' }}>
    <h2>裁判登入</h2><p style={{ color: '#666', fontSize: 14 }}>請輸入工作人員給您的 8 碼代碼</p>
    <input style={input} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && login()} placeholder="XXXXXXXX" autoComplete="off" />
    {err && <div style={{ color: '#A32D2D', marginTop: 8 }}>{err}</div>}
    <button style={{ ...big(true), width: '100%', marginTop: 14 }} onClick={login}>登入</button>
    <div style={{ margin: '22px 0 8px', color: '#999', textAlign: 'center', fontSize: 13 }}>— 或 —</div>
    {mine && mine.length > 0 && <div><div style={{ fontSize: 14, color: '#666', marginBottom: 8 }}>您在這場賽事的席位：</div>{mine.map((m) => <button key={m.id} style={{ ...big(true, '#2D7D46'), width: '100%', marginBottom: 8 }} onClick={() => loginSeat(m.id)}>以會員身分進入：{m.label}</button>)}</div>}
    {mine && mine.length === 0 && <div style={{ fontSize: 13, color: '#888', textAlign: 'center' }}>此會員帳號在這場賽事沒有被指派席位，請洽工作人員。</div>}
    {!mine && <a href={memberLoginUrl} style={{ ...big(false, '#2D7D46'), display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>用紅石會員帳號登入</a>}
  </div>;
  if (!data) return <div style={{ padding: 20 }}>載入中…{err && <div style={{ color: '#A32D2D' }}>{err}</div>}</div>;

  const block = data.blocks[bi];
  const openModal = (a, r) => {
    const cur = block.results[r.index]?.[a.id];
    setAth(a); setRoute(r);
    setLoc(block.mode === 'ifsc' ? initLocal(cur) : block.mode === 'rumble' ? { fails: cur?.fails || 0, completed: !!cur?.completed, tapped: 0 } : { attempts: Array.isArray(cur) ? cur : [], staged: [], pop: 0 });
  };
  // 送出：網路不穩（沒有回應、逾時或伺服器 5xx）時自動重試；視窗不關閉、明確標示「尚未送出」，直到成功或裁判取消。
  // IFSC／Rumble 是整格覆寫（重送不會重複計），可自動重試；Spider 的「附加一次嘗試」不是冪等（回應遺失但伺服器已收到時重送會多記一次），
  // 所以網路失敗時不自動重試，而是重新讀取伺服器目前登記的內容，請裁判確認後再決定是否重按。
  const isNetErr = (e) => !e.response || e.code === 'ECONNABORTED' || e.response.status >= 500;
  const send = async (payload) => {
    setBusy(true); setErr('');
    const idempotent = block.mode !== 'spider'; const delays = [800, 1500, 3000, 5000, 8000, 10000];
    for (let i = 0; ; i++) {
      try {
        await publicClient.put(`/comp-judge/${compId}/result`, { categoryId: block.categoryId, round: block.round, routeIndex: route.index, athleteId: ath.id, payload, expectMode: data.comp.mode }, { ...auth, timeout: 10000 });
        setSendState(null); setAth(null); await load(); setBusy(false); return;
      } catch (e) {
        if (e?.response?.data?.error === 'MODE_CHANGED') { setSendState(null); setAth(null); setErr(msgOf(e)); await load(); setBusy(false); return; }
        if (!isNetErr(e)) { setSendState(null); setErr(msgOf(e)); setBusy(false); if (e?.response?.status === 401) { setToken(''); try { localStorage.removeItem(KEY(compId)); } catch {} } return; }
        if (!idempotent) { setSendState(null); setErr('網路不穩，這一筆可能已送出也可能沒有。已重新讀取目前登記的內容，請確認後再決定是否重按。'); await load(); setBusy(false); return; }
        if (i >= delays.length) { setSendState({ tries: i + 1, error: '網路持續不穩，這一筆「尚未送出」。請確認網路後按「送出」再試，或取消。' }); setBusy(false); return; }
        setSendState({ tries: i + 1, error: null }); await new Promise((r) => setTimeout(r, delays[i]));
      }
    }
  };
  const qq = q.trim().toLowerCase();
  const searchable = !!block && (block.mode === 'rumble' || block.mode === 'spider');
  const shownAthletes = block && block.mode === 'ifsc' ? block.athletes
    : block && block.mode !== 'teamfinal'
    ? [...block.athletes].sort((x, y) => String(x.bib || 'zzz').localeCompare(String(y.bib || 'zzz'), undefined, { numeric: true }))
        .filter((x) => !qq || String(x.bib || '').toLowerCase().includes(qq) || String(x.name || '').toLowerCase().includes(qq))
    : [];
  const mode = data.comp.mode || (data.comp.scoringOpen ? 'live' : 'off');
  const locked = mode === 'off' || (mode === 'live' && block?.finished) || data.comp.status === 'ended';
  const mark = (a, r) => { const v = block.results[r.index]?.[a.id]; if (!v) return ''; if (block.mode === 'ifsc') return v.top ? 'T' : v.zone ? 'Z' : v.tried || v.fails ? '×' : ''; if (block.mode === 'rumble') return v.completed ? '✔' : v.fails ? '×' : ''; return Array.isArray(v) ? Math.max(0, ...v) : ''; };

  return <div style={{ maxWidth: 560, margin: '0 auto', padding: 12, fontFamily: 'sans-serif', color: '#1a1a1a' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><div><b>{data.comp.name}</b><div style={{ fontSize: 12, color: '#666' }}>{data.seat.label}</div></div><button style={big(false, '#999')} onClick={logout}>登出</button></div>
    {locked && <div style={{ background: '#FAEEDA', padding: 10, borderRadius: 10, margin: '10px 0', color: '#854F0B' }}>目前無法計分（{mode === 'live' ? '此輪次已結束' : '計分尚未開放'}）</div>}
    {!locked && mode === 'practice' && <div style={{ background: '#FFE08A', border: '2px solid #D99A00', padding: 12, borderRadius: 10, margin: '10px 0', color: '#6B4A00', fontWeight: 700, textAlign: 'center' }}>🧪 演練中：這裡輸入的分數只用於練習，<u>不會計入正式成績</u></div>}
    {!locked && mode === 'live' && <div style={{ background: '#E5F3EA', padding: 6, borderRadius: 10, margin: '10px 0', color: '#1F6B3A', fontSize: 12, textAlign: 'center' }}>🟢 正式計分中</div>}
    {!online && <div style={{ background: '#FAEEDA', padding: 10, borderRadius: 10, margin: '10px 0', color: '#854F0B' }}>📵 目前沒有網路連線，恢復後才能送出成績</div>}
    {err && <div style={{ background: '#FCEBEB', padding: 10, borderRadius: 10, margin: '10px 0', color: '#A32D2D' }}>{err}</div>}
    {!data.blocks.length && <p>此席位尚未被指派路線，請洽工作人員。</p>}
    <div style={{ display: 'flex', gap: 6, margin: '10px 0', flexWrap: 'wrap' }}>{data.blocks.map((b, i) => <button key={i} style={big(i === bi)} onClick={() => setBi(i)}>{b.categoryName} {RN[b.round]}</button>)}</div>
    {block && block.mode === 'teamfinal' && <TeamFinalBlock block={block} compId={compId} token={token} load={load} locked={locked} offset={offset} setErr={setErr} mode={mode} />}
    {searchable && <div style={{ display: 'flex', gap: 6, margin: '6px 0 8px' }}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="輸入背號或姓名找選手" inputMode="search" enterKeyHint="search" style={{ flex: 1, minHeight: 44, borderRadius: 10, border: '2px solid #bbb', padding: '0 12px', fontSize: 17, boxSizing: 'border-box' }} />
      {q && <button style={big(false, '#999')} onClick={() => setQ('')}>清除</button>}</div>}
    {block && block.mode !== 'teamfinal' && <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead><tr><th style={{ textAlign: 'left', padding: 6 }}>選手</th>{block.routes.filter((r) => r.index + 1 >= block.fromRoute && r.index + 1 <= block.toRoute).map((r) => <th key={r.index} style={{ padding: 6 }}>{r.name}</th>)}</tr></thead>
      <tbody>{shownAthletes.map((a) => <tr key={a.id} style={{ borderTop: '1px solid #eee' }}>
        <td style={{ padding: 6 }}><b>{a.bib}</b> {a.name}</td>
        {block.routes.filter((r) => r.index + 1 >= block.fromRoute && r.index + 1 <= block.toRoute).map((r) => <td key={r.index} style={{ textAlign: 'center', padding: 4 }}>
          {block.mode === 'ifsc'
            ? <IfscCell label={r.name} v={block.results[r.index]?.[a.id]} disabled={locked} onClick={() => openModal(a, r)} />
            : block.mode === 'rumble'
            ? <RumbleCell label={r.name} v={block.results[r.index]?.[a.id]} disabled={locked} onClick={() => openModal(a, r)} />
            : block.mode === 'spider'
            ? <SpiderCell label={r.name} v={block.results[r.index]?.[a.id]} tiers={r.tiers} disabled={locked} onClick={() => openModal(a, r)} />
            : <button disabled={locked} onClick={() => openModal(a, r)} style={{ ...big(!!mark(a, r)), minWidth: 52 }}>{mark(a, r) || '·'}</button>}</td>)}</tr>)}</tbody></table>{!shownAthletes.length && <p style={{ color: '#A32D2D' }}>找不到符合「{q}」的選手</p>}</div>}

    {ath && loc && <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 50 }} onClick={() => { if (!busy) { setAth(null); setSendState(null); } }}>
      <div style={{ background: '#fff', color: '#1a1a1a', width: '100%', maxWidth: 560, borderRadius: '18px 18px 0 0', padding: 18, boxSizing: 'border-box' }} onClick={(e) => e.stopPropagation()}>
        {sendState && <div style={{ background: sendState.error ? '#FCEBEB' : '#FAEEDA', color: sendState.error ? '#A32D2D' : '#854F0B', padding: 10, borderRadius: 10, margin: '0 0 10px', fontSize: 14 }}>{sendState.error || `⏳ 網路不穩，重試中（第 ${sendState.tries} 次）…這一筆尚未送出，請勿關閉此視窗`}</div>}
        <b style={{ fontSize: 18 }}>{ath.bib} {ath.name}</b><span style={{ marginLeft: 8, color: '#666' }}>{route.name}</span>
        {block.mode === 'ifsc' && <>
          <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
            <button style={big(loc.zone, '#2D7D46')} onClick={() => setLoc(toggleZone(loc))}>Zone</button>
            <button style={big(loc.top, '#C0392B')} onClick={() => setLoc(toggleTop(loc))}>Top</button>
            <button style={big(loc.tried, '#854F0B')} disabled={loc.top || loc.zone} onClick={() => setLoc(toggleTried(loc))}>已嘗試</button></div>
          {loc.zone && !loc.top && <button style={{ ...big(false, '#C0392B'), width: '100%', marginBottom: 8 }} onClick={() => setLoc(topAfterZoneRetry(loc))}>Zone 後再試一次攻頂（Top 記第 {loc.zoneAttempts + (loc.fails || 0) + 1} 次）</button>}
          {!loc.top && <Counter label="失敗次數" value={loc.fails} onMinus={() => setLoc(adjustFails(loc, -1))} onPlus={() => setLoc(adjustFails(loc, 1))} />}
          {loc.zone && <Counter label="Zone 嘗試" value={loc.zoneAttempts} onMinus={() => setLoc(adjustAttempts(loc, 'zone', -1))} onPlus={() => setLoc(adjustAttempts(loc, 'zone', 1))} />}
          {loc.top && <Counter label="Top 嘗試" value={loc.topAttempts} onMinus={() => setLoc(adjustAttempts(loc, 'top', -1))} onPlus={() => setLoc(adjustAttempts(loc, 'top', 1))} />}
          <div style={{ margin: '8px 0', color: '#666' }}>本次得分：<b>{previewScore(loc).toFixed(1)}</b></div>
          {!loc.top && !loc.zone && !loc.tried && <div style={{ background: '#FAEEDA', color: '#854F0B', padding: 8, borderRadius: 10, marginBottom: 8, fontSize: 14 }}>請先選擇 Zone、Top 或「已嘗試」才能送出</div>}
          <button disabled={busy || (!loc.top && !loc.zone && !loc.tried)} style={{ ...big(true), width: '100%', opacity: (!loc.top && !loc.zone && !loc.tried) ? .4 : 1 }} onClick={() => send(toStored(loc))}>送出</button></>}
        {block.mode === 'rumble' && data.comp.teamMode && <>
          <div style={{ margin: '8px 0', color: '#666' }}>目前：失敗 {loc.fails} 次{loc.completed ? '，已完攀' : ''}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button disabled={busy || loc.completed} style={{ ...big(true, '#854F0B'), flex: 1, minHeight: 72, fontSize: 20 }} onClick={() => send({ fails: loc.fails + 1, completed: false })}>嘗試 +1</button>
            <button disabled={busy || loc.completed} style={{ ...big(true, '#2D7D46'), flex: 1, minHeight: 72, fontSize: 20 }} onClick={() => send({ fails: loc.fails, completed: true })}>完攀</button></div>
          {(loc.fails > 0 || loc.completed) && <button disabled={busy} style={{ ...big(false, '#A32D2D'), width: '100%', marginTop: 10 }} onClick={() => send({ fails: loc.completed ? loc.fails : Math.max(0, loc.fails - 1), completed: false })}>{loc.completed ? '撤銷完攀' : '撤銷一次嘗試'}</button>}</>}
        {block.mode === 'rumble' && !data.comp.teamMode && (() => {
          const saved = block.results[route.index]?.[ath.id]; const sFails = saved?.fails || 0, sDone = !!saved?.completed;
          // 這次登記：「本次嘗試」按 n 次後按 TOP，視為同一次嘗試拿到 TOP（不再 +1）；直接按 TOP 則是下一次嘗試
          const eff = sDone ? sFails : sFails + loc.tapped - (loc.completed && loc.tapped > 0 ? 1 : 0);
          const changed = loc.tapped > 0 || (loc.completed && !sDone); const label = data.comp.attemptLabel || '本次嘗試';
          return <>
            <div style={{ margin: '8px 0', color: '#666' }}>已登記：失敗 {sFails} 次{sDone ? `，TOP（第 ${sFails + 1} 次）` : ''}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button disabled={busy || loc.completed || loc.tapped >= 1} style={{ ...big(loc.tapped > 0, '#854F0B'), flex: 1, minHeight: 72, fontSize: 20, opacity: (loc.completed && !loc.tapped) || loc.tapped >= 1 ? .5 : 1 }} onClick={() => setLoc({ ...loc, tapped: 1 })}>{label}{loc.tapped ? ' ✓' : ''}</button>
              <button disabled={busy || loc.completed} style={{ ...big(loc.completed && !sDone, '#2D7D46'), flex: 1, minHeight: 72, fontSize: 20, opacity: loc.completed && sDone ? .5 : 1 }} onClick={() => setLoc({ ...loc, completed: true })}>TOP</button></div>
            <div style={{ margin: '6px 0 0', fontSize: 12, color: '#999' }}>每次送出只能登記一次嘗試；送出後可再按下一次。</div>
            <div style={{ margin: '10px 0', fontSize: 16 }}>這次登記：{loc.completed ? <b>TOP，第 {eff + 1} 次拿到</b> : <b>失敗 {eff} 次（沒拿到 TOP）</b>}</div>
            <button disabled={busy || !changed} style={{ ...big(true), width: '100%', opacity: changed ? 1 : .4 }} onClick={() => send({ fails: eff, completed: loc.completed })}>送出</button></>;
        })()}
        {block.mode === 'spider' && (() => {
          const tiers = route.tiers || (route.points != null ? [route.points] : []); const label = data.comp.attemptLabel || '本次嘗試';
          // 暫存動作：{ t: true }＝本次嘗試；{ s: 分數 }＝拿到該分數。
          // 「本次嘗試」按下後，到下一次「本次嘗試」之前依序按的各種分數都屬於同一次嘗試（次數不累加，該次嘗試記最高分）；沒有先按「本次嘗試」直接按的分數，各算新的一次。
          const entriesOf = (acts) => { const out = []; let open = false; for (const a of acts) { if (a.t) { out.push(0); open = true; } else if (open) { out[out.length - 1] = Math.max(out[out.length - 1], a.s); } else { out.push(a.s); } } return out; };
          const kept = loc.attempts.length - loc.pop; const staged = entriesOf(loc.staged); const all = [...loc.attempts.slice(0, kept), ...staged]; const changed = loc.pop > 0 || loc.staged.length > 0;
          const taps = loc.staged.filter((a) => a.t).length; const cnt = (v) => loc.staged.filter((a) => a.s === v).length;
          // 最近一次「本次嘗試」之後（沒按過「本次嘗試」則從頭算），同一個分數只能按一次，再按無效
          // 每次送出最多登記「一次嘗試」：已經有一次嘗試後，不能再開新的一次（再按「本次嘗試」、或沒按「本次嘗試」就直接再按分數都無效）；送出後才能再登記下一次
          const wouldBeNew = (a) => entriesOf([...loc.staged, a]).length > 1;
          const add = (a) => {
            if (wouldBeNew(a)) return;
            if (a.s != null) { const lt = loc.staged.map((x) => !!x.t).lastIndexOf(true); if (loc.staged.slice(lt + 1).some((x) => x.s === a.s)) return; }
            setLoc({ ...loc, staged: [...loc.staged, a] });
          };
          const undo = () => (loc.staged.length ? setLoc({ ...loc, staged: loc.staged.slice(0, -1) }) : setLoc({ ...loc, pop: Math.min(loc.attempts.length, loc.pop + 1) }));
          return <>
            <div style={{ margin: '8px 0', color: '#666' }}>已登記：{loc.attempts.length ? `已嘗試 ${loc.attempts.length} 次（${loc.attempts.join('、')}）` : '尚無'}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
              <button disabled={busy || wouldBeNew({ t: true })} style={{ ...big(taps > 0, '#854F0B'), flex: '1 1 100%', minHeight: 64, fontSize: 18, opacity: wouldBeNew({ t: true }) ? .5 : 1 }} onClick={() => add({ t: true })}>{label}{taps ? ' ✓' : ''}</button>
              {tiers.map((v, i) => <button key={i} disabled={busy || wouldBeNew({ s: v })} style={{ ...big(cnt(v) > 0, tierColor(tiers, v)), flex: '1 1 40%', minHeight: 64, fontSize: 20, opacity: wouldBeNew({ s: v }) ? .45 : 1 }} onClick={() => add({ s: v })}>{v} 分</button>)}</div>
            <div style={{ fontSize: 12, color: '#999' }}>每次送出只能登記一次嘗試；同一次嘗試內可依序按不同分數（記最高分），送出後可再按下一次。</div>
            <div style={{ margin: '8px 0', fontSize: 16 }}>送出後：{all.length ? all.join('、') : '尚無'}{all.length ? `（共 ${all.length} 次）` : ''}</div>
            {changed && <button disabled={busy} style={{ ...big(false, '#A32D2D'), width: '100%', marginBottom: 8 }} onClick={undo}>復原上一步</button>}
            <button disabled={busy || !changed} style={{ ...big(true), width: '100%', opacity: changed ? 1 : .4 }} onClick={() => send({ pop: loc.pop, appendMany: staged })}>送出</button></>;
        })()}
        <button style={{ ...big(false, '#999'), width: '100%', marginTop: 10 }} onClick={() => { setAth(null); setSendState(null); setBusy(false); }}>取消</button>
      </div></div>}
  </div>;
}
