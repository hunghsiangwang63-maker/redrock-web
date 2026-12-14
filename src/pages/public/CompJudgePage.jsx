import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { publicClient, memberClient } from '../../api/client';
import { initLocal, toggleZone, toggleTop, toggleTried, adjustFails, adjustAttempts, toStored, previewScore } from '../../comp/engine/ifscEdit';

// 新版計分：裁判頁（免登入，用臨時代碼；會員席位登入之後再接）。網址：/comp/judge/<賽事代號>
const RN = { Q: '資格賽', S: '準決賽', F: '決賽' };
const input = { height: 44, borderRadius: 10, border: '1px solid #ddd', padding: '0 12px', fontSize: 18, letterSpacing: 2, textTransform: 'uppercase', width: '100%', boxSizing: 'border-box' };
const big = (on, c = '#C0392B') => ({ minHeight: 48, borderRadius: 12, border: `2px solid ${c}`, background: on ? c : '#fff', color: on ? '#fff' : c, fontSize: 16, fontWeight: 700, padding: '0 14px', cursor: 'pointer' });
const msgOf = (e) => e?.response?.data?.message || e?.message || '失敗';
const KEY = (id) => `compJudge_${id}`;
const IS_COMP_SITE = import.meta.env.VITE_BUILD_TARGET === 'comp';
const APP_ORIGIN = 'https://app.redrocktaiwan.com';

function Counter({ label, value, onMinus, onPlus, disabled }) {
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0' }}><span style={{ width: 90, color: '#444' }}>{label}</span>
    <button disabled={disabled} style={big(false, '#555')} onClick={onMinus}>−</button><b style={{ minWidth: 28, textAlign: 'center', fontSize: 20 }}>{value}</b><button disabled={disabled} style={big(false, '#555')} onClick={onPlus}>＋</button></div>;
}

export default function CompJudgePage() {
  const { compId } = useParams();
  const [token, setToken] = useState(() => { try { return localStorage.getItem(KEY(compId)) || ''; } catch { return ''; } });
  const [code, setCode] = useState(''); const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [sendState, setSendState] = useState(null); // null | { tries, error }
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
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
    setLoc(block.mode === 'ifsc' ? initLocal(cur) : block.mode === 'rumble' ? { fails: cur?.fails || 0, completed: !!cur?.completed } : { attempts: Array.isArray(cur) ? cur : [] });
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
        await publicClient.put(`/comp-judge/${compId}/result`, { categoryId: block.categoryId, round: block.round, routeIndex: route.index, athleteId: ath.id, payload }, { ...auth, timeout: 10000 });
        setSendState(null); setAth(null); await load(); setBusy(false); return;
      } catch (e) {
        if (!isNetErr(e)) { setSendState(null); setErr(msgOf(e)); setBusy(false); if (e?.response?.status === 401) { setToken(''); try { localStorage.removeItem(KEY(compId)); } catch {} } return; }
        if (!idempotent) { setSendState(null); setErr('網路不穩，這一筆可能已送出也可能沒有。已重新讀取目前登記的內容，請確認後再決定是否重按。'); await load(); setBusy(false); return; }
        if (i >= delays.length) { setSendState({ tries: i + 1, error: '網路持續不穩，這一筆「尚未送出」。請確認網路後按「送出」再試，或取消。' }); setBusy(false); return; }
        setSendState({ tries: i + 1, error: null }); await new Promise((r) => setTimeout(r, delays[i]));
      }
    }
  };
  const locked = !data.comp.scoringOpen || block?.finished || data.comp.status === 'ended';
  const mark = (a, r) => { const v = block.results[r.index]?.[a.id]; if (!v) return ''; if (block.mode === 'ifsc') return v.top ? 'T' : v.zone ? 'Z' : v.tried || v.fails ? '×' : ''; if (block.mode === 'rumble') return v.completed ? '✔' : v.fails ? '×' : ''; return Array.isArray(v) ? Math.max(0, ...v) : ''; };

  return <div style={{ maxWidth: 560, margin: '0 auto', padding: 12, fontFamily: 'sans-serif', color: '#1a1a1a' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><div><b>{data.comp.name}</b><div style={{ fontSize: 12, color: '#666' }}>{data.seat.label}</div></div><button style={big(false, '#999')} onClick={logout}>登出</button></div>
    {locked && <div style={{ background: '#FAEEDA', padding: 10, borderRadius: 10, margin: '10px 0', color: '#854F0B' }}>目前無法計分（{data.comp.scoringOpen ? '此輪次已結束' : '計分尚未開放'}）</div>}
    {!online && <div style={{ background: '#FAEEDA', padding: 10, borderRadius: 10, margin: '10px 0', color: '#854F0B' }}>📵 目前沒有網路連線，恢復後才能送出成績</div>}
    {err && <div style={{ background: '#FCEBEB', padding: 10, borderRadius: 10, margin: '10px 0', color: '#A32D2D' }}>{err}</div>}
    {!data.blocks.length && <p>此席位尚未被指派路線，請洽工作人員。</p>}
    <div style={{ display: 'flex', gap: 6, margin: '10px 0', flexWrap: 'wrap' }}>{data.blocks.map((b, i) => <button key={i} style={big(i === bi)} onClick={() => setBi(i)}>{b.categoryName} {RN[b.round]}</button>)}</div>
    {block && <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead><tr><th style={{ textAlign: 'left', padding: 6 }}>選手</th>{block.routes.filter((r) => r.index + 1 >= block.fromRoute && r.index + 1 <= block.toRoute).map((r) => <th key={r.index} style={{ padding: 6 }}>{r.name}</th>)}</tr></thead>
      <tbody>{block.athletes.map((a) => <tr key={a.id} style={{ borderTop: '1px solid #eee' }}>
        <td style={{ padding: 6 }}><b>{a.bib}</b> {a.name}</td>
        {block.routes.filter((r) => r.index + 1 >= block.fromRoute && r.index + 1 <= block.toRoute).map((r) => <td key={r.index} style={{ textAlign: 'center', padding: 4 }}>
          <button disabled={locked} onClick={() => openModal(a, r)} style={{ ...big(!!mark(a, r)), minWidth: 52 }}>{mark(a, r) || '·'}</button></td>)}</tr>)}</tbody></table></div>}

    {ath && loc && <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 50 }} onClick={() => { if (!busy) { setAth(null); setSendState(null); } }}>
      <div style={{ background: '#fff', color: '#1a1a1a', width: '100%', maxWidth: 560, borderRadius: '18px 18px 0 0', padding: 18, boxSizing: 'border-box' }} onClick={(e) => e.stopPropagation()}>
        {sendState && <div style={{ background: sendState.error ? '#FCEBEB' : '#FAEEDA', color: sendState.error ? '#A32D2D' : '#854F0B', padding: 10, borderRadius: 10, margin: '0 0 10px', fontSize: 14 }}>{sendState.error || `⏳ 網路不穩，重試中（第 ${sendState.tries} 次）…這一筆尚未送出，請勿關閉此視窗`}</div>}
        <b style={{ fontSize: 18 }}>{ath.bib} {ath.name}</b><span style={{ marginLeft: 8, color: '#666' }}>{route.name}</span>
        {block.mode === 'ifsc' && <>
          <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
            <button style={big(loc.zone, '#2D7D46')} onClick={() => setLoc(toggleZone(loc))}>Zone</button>
            <button style={big(loc.top, '#C0392B')} onClick={() => setLoc(toggleTop(loc))}>Top</button>
            <button style={big(loc.tried, '#854F0B')} disabled={loc.top || loc.zone} onClick={() => setLoc(toggleTried(loc))}>已嘗試</button></div>
          {!loc.top && <Counter label="失敗次數" value={loc.fails} onMinus={() => setLoc(adjustFails(loc, -1))} onPlus={() => setLoc(adjustFails(loc, 1))} />}
          {loc.zone && <Counter label="Zone 嘗試" value={loc.zoneAttempts} onMinus={() => setLoc(adjustAttempts(loc, 'zone', -1))} onPlus={() => setLoc(adjustAttempts(loc, 'zone', 1))} />}
          {loc.top && <Counter label="Top 嘗試" value={loc.topAttempts} onMinus={() => setLoc(adjustAttempts(loc, 'top', -1))} onPlus={() => setLoc(adjustAttempts(loc, 'top', 1))} />}
          <div style={{ margin: '8px 0', color: '#666' }}>本次得分：<b>{previewScore(loc).toFixed(1)}</b></div>
          <button disabled={busy} style={{ ...big(true), width: '100%' }} onClick={() => send(toStored(loc))}>送出</button></>}
        {block.mode === 'rumble' && <>
          <div style={{ margin: '12px 0' }}><button style={big(loc.completed, '#2D7D46')} onClick={() => setLoc({ ...loc, completed: !loc.completed })}>完攀 Top</button></div>
          <Counter label="失敗次數" value={loc.fails} onMinus={() => setLoc({ ...loc, fails: Math.max(0, loc.fails - 1) })} onPlus={() => setLoc({ ...loc, fails: loc.fails + 1 })} />
          <button disabled={busy} style={{ ...big(true), width: '100%', marginTop: 10 }} onClick={() => send({ fails: loc.fails, completed: loc.completed })}>送出</button></>}
        {block.mode === 'spider' && <>
          <div style={{ margin: '8px 0', color: '#666' }}>已登記：{loc.attempts.length ? loc.attempts.join('、') : '尚無'}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>{[0, ...(route.tiers || (route.points != null ? [route.points] : []))].map((v, i) => <button key={i} disabled={busy} style={big(false, '#2D7D46')} onClick={() => send({ append: v })}>{v}</button>)}</div>
          <button disabled={busy || !loc.attempts.length} style={big(false, '#A32D2D')} onClick={() => send({ undoLast: true })}>復原上一次</button></>}
        <button style={{ ...big(false, '#999'), width: '100%', marginTop: 10 }} onClick={() => { setAth(null); setSendState(null); setBusy(false); }}>取消</button>
      </div></div>}
  </div>;
}
