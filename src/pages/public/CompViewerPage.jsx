import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { publicClient } from '../../api/client';
import { fromNew } from '../../comp/migrate/fromNew';
import { computeBoard, cfg } from '../../comp/engine';
import { SCOPED_CSS, RN, renderLive, renderRanking, renderAthletes, renderAthleteTeams, renderSchedule, renderTeams, detailHtml, rumbleHeaderHtml, schedHasData, modeBadgeHtml, enabledR, escHtml } from './legacyViewer';

const BASE = import.meta.env.VITE_BUILD_TARGET === 'comp' ? '' : '/comp'; // comp.redrocktaiwan.com（獨立站台）網址沒有 /comp 前綴
// 新版計分：觀眾端（免登入、唯讀），外觀與操作完全照舊計分系統：比賽清單／選手／成績表／排名／賽程五個分頁，即時更新。

const NAV = [
  ['home', '比賽', 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10'],
  ['athletes', '選手', 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8'],
  ['live', '成績表', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M3 9h18 M9 21V9'],
  ['ranking', '排名', 'M22 12h-4l-3 9L9 3l-3 9H2'],
  ['schedule', '賽程', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M16 2v4 M8 2v4 M3 10h18'],
];
const Svg = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">{d.split(' M').map((p, i) => <path key={i} d={(i ? 'M' : '') + p} />)}</svg>;
const Banner = ({ name, judgeHref, ended, ok = true }) => <div className="event-banner"><span style={{ fontSize: 18 }}>🧗</span><div className="banner-name" style={name ? undefined : { color: 'var(--muted)', fontWeight: 600 }}>{name || '紅石賽事管理系統'}</div><div className={'sync-dot ' + (ok ? 'ok' : 'err')} />
  {judgeHref && !ended && <a href={judgeHref} style={{ height: 26, padding: '0 10px', borderRadius: 999, border: '1px solid var(--amber)', background: 'rgba(245,166,35,.12)', color: 'var(--amber)', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginLeft: 4, flexShrink: 0, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>裁判登入</a>}</div>;

// 贊助商 Logo（員工端管理、有顯示期間；期間外後端回空陣列）：舊版樣式——白底小卡、逐排均分
function Sponsors() {
  const [list, setList] = useState([]);
  useEffect(() => { publicClient.get('/comp-public/sponsors').then((r) => setList(r.data || [])).catch(() => {}); }, []);
  if (!list.length) return null;
  const per = Math.min(list.length, 4); const rows = Math.ceil(list.length / per); const base = Math.floor(list.length / rows), extra = list.length % rows; let idx = 0;
  return <div style={{ marginBottom: 8, textAlign: 'center' }}><div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: 3, marginBottom: 8 }}>— 賽事贊助 —</div>
    {Array.from({ length: rows }, (_, r) => { const n = base + (r < extra ? 1 : 0); const part = list.slice(idx, idx + n); idx += n;
      return <div key={r} style={{ display: 'flex', gap: 3, justifyContent: 'center', alignItems: 'center', marginBottom: 5 }}>{part.map((s) => <div key={s.id} title={s.name} style={{ background: '#fff', borderRadius: 10, padding: 4, border: '1px solid var(--border)' }}><img src={s.logo} alt={s.name} style={{ height: 40, width: 79, objectFit: 'contain', display: 'block' }} /></div>)}</div>; })}</div>;
}
// 新相簿提示（同舊版）：一天最多查一次；以相簿網址當識別記「看過」；第一次只建立基準、不彈提示
function AlbumNotice() {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let last = 0; try { last = parseInt(localStorage.getItem('compAlbumLastRun') || '0', 10) || 0; } catch {}
    if (Date.now() - last < 24 * 3600e3) return;
    try { localStorage.setItem('compAlbumLastRun', String(Date.now())); } catch {}
    publicClient.get('/comp-public').then((r) => {
      let seen = {}; let baseline = false; try { seen = JSON.parse(localStorage.getItem('compSeenAlbums') || 'null') || (baseline = true, {}); } catch { baseline = true; }
      const next = { ...seen }; const fresh = [];
      for (const c of r.data || []) { const urls = (c.photoAlbums || []).map((a) => a.url).filter(Boolean); if (!urls.length) continue; if (urls.some((u) => !(seen[c.id] || []).includes(u))) fresh.push({ id: c.id, name: c.name }); next[c.id] = urls; }
      if (baseline || !fresh.length) { try { localStorage.setItem('compSeenAlbums', JSON.stringify(next)); } catch {} return; }
      setFound({ fresh, next });
    }).catch(() => {});
  }, []);
  if (!found) return null;
  const close = () => { try { localStorage.setItem('compSeenAlbums', JSON.stringify(found.next)); } catch {} setFound(null); };
  const msg = found.fresh.length === 1 ? `📷 「${found.fresh[0].name}」新增了比賽相簿` : `📷 ${found.fresh.length} 場比賽新增了比賽相簿`;
  return <div style={{ position: 'fixed', left: 12, right: 12, bottom: 16, zIndex: 200, maxWidth: 420, margin: '0 auto', background: '#fff', color: '#1a1a1a', borderRadius: 12, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 4px 20px rgba(0,0,0,.25)' }}>
    <span style={{ flex: 1, fontSize: 14 }}>{msg}</span><a href={BASE || '/'} onClick={close} style={{ background: '#2D6CB0', color: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 700, textDecoration: 'none' }}>查看</a>
    <button onClick={close} aria-label="close" style={{ background: 'none', border: 'none', color: '#999', fontSize: 16, cursor: 'pointer' }}>✕</button></div>;
}

export function CompList() {
  const nav = useNavigate(); const [list, setList] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { publicClient.get('/comp-public').then((r) => setList(r.data)).catch(() => setErr('載入失敗')); }, []);
  return <div className="rcl"><style>{SCOPED_CSS}</style><Banner name="" />
    <div className="page"><div className="page-header"><div className="page-title">比賽清單</div></div>
      <Sponsors /><AlbumNotice />
      {!list && !err && <div className="empty"><div className="ei">⏳</div>載入中...</div>}
      {err && <div className="empty"><div className="ei">❌</div>{err}</div>}
      {list && !list.length && <div className="empty"><div className="ei">🏆</div>目前沒有比賽</div>}
      {(list || []).map((c) => { const act = c.status !== 'ended'; return <div key={c.id} className="comp-card" onClick={() => nav(`${BASE}/${c.id}`)}>
        <div className="comp-card-header"><div className="comp-icon">🧗</div><div className="comp-info"><div className="comp-name">{c.name || '未命名比賽'}</div><div className="comp-meta">{c.date || ''}{c.athletes != null ? ` · ${c.athletes} 位選手` : ''}</div></div><span className={'comp-status ' + (act ? 'active' : 'ended')}>{act ? '進行中' : '已結束'}</span></div>
        {(c.photoAlbums || []).length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }} onClick={(e) => e.stopPropagation()}>
          {c.photoAlbums.map((a, i) => <a key={i} href={a.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, padding: '6px 12px', borderRadius: 20, background: 'var(--bg3)', border: '1px solid var(--border)', color: '#4e8ef7', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>📷 {a.name || '相簿'}</a>)}</div>}</div>; })}
    </div></div>;
}

const segBtn = (on, onClick, label, color) => <button key={label} className={'seg-btn' + (on ? ' active' : '')} onClick={onClick} style={on && color ? { color } : undefined}>{label}</button>;
const dot = (c) => <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: c, marginRight: 5, verticalAlign: 'middle' }} />;
const onBtn = (on, color = '#4e8ef7') => (on ? { background: 'rgba(78,142,247,.15)', borderColor: color, color } : {});

export default function CompViewerPage() {
  const { compId } = useParams(); const nav = useNavigate();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [page, setPage] = useState('live');
  const [live, setLive] = useState({ cat: null, round: null, sort: 'rank' }); // cat: -2 隊伍／-1 全部組別／0.. 組別；round: ''＝全部輪次
  const [rankCat, setRankCat] = useState(null);
  const [ath, setAth] = useState({ sort: 'order', cat: -1, round: '' });
  const [sched, setSched] = useState({ cats: null, all: false, events: true });
  // 即時更新：SSE 推播（資料一變就通知）→ 收到再用版本號讀資料；SSE 失敗時退回每 3 秒輪詢
  const vRef = useRef(null);
  // 演練觀眾頁：網址加 ?practice=1；資料來自獨立的演練區，不走即時推播，每 3 秒輪詢
  const practice = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('practice') === '1';
  const load = useCallback(async () => {
    try { const r = (await publicClient.get(`/comp-public/${compId}`, { params: practice ? { practice: 1 } : (vRef.current != null ? { v: vRef.current } : {}) })).data; if (!r.unchanged) { vRef.current = r.v; setData(r); } setErr(''); }
    catch (e) { setErr(e?.response?.status === 404 ? '找不到這場賽事' : e?.response?.data?.error === 'PRACTICE_CLOSED' ? `${e.response.data.message}。` : '連線不穩，稍後自動重試'); if (e?.response?.data?.error === 'PRACTICE_CLOSED') setData(null); }
  }, [compId, practice]);
  useEffect(() => {
    vRef.current = null; load();
    let es = null, poll = null, alive = true;
    const startPoll = () => { if (!poll) poll = setInterval(() => { if (!document.hidden) load(); }, 3000); };
    try { if (practice) { startPoll(); throw new Error('practice'); } es = new EventSource(`${publicClient.defaults.baseURL}/comp-public/${compId}/stream`); es.onmessage = () => { if (alive) load(); }; es.onerror = () => { startPoll(); }; es.onopen = () => { if (poll) { clearInterval(poll); poll = null; } load(); }; } catch { startPoll(); }
    const vis = () => { if (!document.hidden) load(); }; document.addEventListener('visibilitychange', vis);
    const safety = setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => { alive = false; if (es) es.close(); if (poll) clearInterval(poll); clearInterval(safety); document.removeEventListener('visibilitychange', vis); };
  }, [compId, load, practice]);
  // 自動滾動（舊版「▶ 開始滾動」：每 50ms 捲 1.5px，到頂／底停 3 秒；預設關閉）
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto) return undefined; let pause = 0, dir = 1;
    const t = setInterval(() => { if (pause > 0) { pause -= 50; return; } const max = document.documentElement.scrollHeight - window.innerHeight; if (max <= 0) return; const y = window.scrollY + dir * 1.5; window.scrollTo(0, y); if ((dir > 0 && y >= max - 1) || (dir < 0 && y <= 0)) { dir = -dir; pause = 3000; } }, 50);
    return () => clearInterval(t);
  }, [auto]);
  const model = useMemo(() => {
    if (!data) return null;
    // 雙人隊賽事：選手的「隊伍」欄改顯示隊伍名稱（隊名在前），沒編隊的維持原本（練習岩館）
    const tn = new Map(); (data.teams || []).forEach((t) => (t.members || []).forEach((m) => tn.set(m, t.name)));
    const athletes = data.teamMode && data.teamMode.enabled ? data.athletes.map((a) => (tn.has(a.id) ? { ...a, team: tn.get(a.id) } : a)) : data.athletes;
    return fromNew({ competition: data.competition, athletes, results: data.results });
  }, [data]);
  const isTeam = !!(data && data.teamMode && data.teamMode.enabled);
  const board = useMemo(() => (isTeam ? computeBoard({ competition: { ...data.competition, teamMode: data.teamMode }, athletes: data.athletes, results: data.results, teams: data.teams || [], teamEvents: data.teamEvents || [] }) : null), [data, isTeam]);
  if (!data) return <div className="rcl"><style>{SCOPED_CSS}</style><Banner name="" ok={!err} /><div className="page"><button className="btn btn-sm" onClick={() => nav(BASE || '/')}>← 比賽清單</button><div className="empty">{err || '載入中...'}{practice && err && err.includes('。') && <div style={{ marginTop: 10 }}><a href={`${BASE}/${compId}`} style={{ color: '#4e8ef7' }}>前往正式成績頁 →</a></div>}</div></div></div>;
  const comp = data.competition; const cats = comp.categories;
  const ended = comp.status === 'ended';
  const liveCat = live.cat === null ? (isTeam ? -2 : -1) : live.cat;
  // 預設輪次（舊版：選單一組別時預設為最新一個有成績／未結束的輪次；全部組別＝全部輪次）
  const defRound = (ci) => { const rs = enabledR(model, ci); return rs.find((x) => !(cats[ci].rounds[x] || {}).finished) || rs[rs.length - 1] || ''; };
  const liveRound = live.round !== null ? live.round : (liveCat >= 0 ? defRound(liveCat) : '');
  const prelimCi = cats.findIndex((c) => c.rounds && c.rounds.Q && c.rounds.Q.enabled && c.rounds.Q.mode === 'rumble');
  const routeNames = (() => { for (const c of cats) for (const v of Object.values(c.rounds || {})) if (v && v.mode === 'teamfinal') return (v.routes || []).map((x) => x.name); return []; })();
  const col0 = (cats[0] && cats[0].color) || '#4e8ef7';
  const rCat = rankCat === null ? (isTeam ? -2 : 0) : rankCat;
  const goPage = (p) => { if (p === 'home') { nav(BASE || '/'); return; } setPage(p); window.scrollTo(0, 0); };

  let liveBody = null;
  if (liveCat === -2 && board) liveBody = { note: '', board: renderTeams(board, data.teamEvents || [], routeNames, col0, live.round === 'Q' || live.round === 'F' ? live.round : '', prelimCi >= 0 ? (id) => detailHtml(model, prelimCi, 'Q', { id }, cats[prelimCi].color || col0) : null, prelimCi >= 0 ? rumbleHeaderHtml(model, prelimCi, 'Q') : '') };
  else liveBody = renderLive(model, cats, { cat: liveCat, round: liveRound, sort: live.sort, teamFirst: isTeam });
  const allRounds = ['Q', 'S', 'F'].filter((r) => cats.some((_, i) => enabledR(model, i).includes(r)));
  const roundsOfLive = liveCat === -1 ? allRounds : liveCat >= 0 ? enabledR(model, liveCat) : [];

  const schedCats = sched.cats === null ? [Math.max(0, cats.findIndex((_, ci) => schedHasData(model, cats, ci)))] : sched.cats;
  const aRounds = []; cats.forEach((c, ci) => ['Q', 'S', 'F'].forEach((r) => { if (enabledR(model, ci).includes(r) && !aRounds.includes(r)) aRounds.push(r); }));

  return <div className="rcl"><style>{SCOPED_CSS}</style>
    {practice && <div style={{ background: '#FFE08A', color: '#6B4A00', padding: '10px 12px', textAlign: 'center', fontWeight: 700, fontSize: 14, borderBottom: '2px solid #D99A00', position: 'sticky', top: 0, zIndex: 50 }}>🧪 演練中：這是演練成績，非正式比賽成績</div>}
    <Banner name={comp.meta.name} judgeHref={`${BASE}/judge/${compId}`} ended={ended} ok={!err} />
    {err && <div style={{ textAlign: 'center', color: 'var(--amber)', fontSize: 12, padding: '6px 0' }}>{err}</div>}

    {page === 'athletes' && isTeam && board && <div className="page"><div className="page-header"><div className="page-title">選手管理</div></div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(ath.sort === 'order') }} onClick={() => setAth({ ...ath, sort: 'order' })}>依出場序</button>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(ath.sort === 'bib') }} onClick={() => setAth({ ...ath, sort: 'bib' })}>依背號</button></div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn btn-sm" style={onBtn(ath.round === '')} onClick={() => setAth({ ...ath, round: '' })}>全部輪次</button>
        <button className="btn btn-sm" style={onBtn(ath.round === 'Q')} onClick={() => setAth({ ...ath, round: 'Q' })}>資格賽</button>
        {board.lineup.length > 0 && <button className="btn btn-sm" style={onBtn(ath.round === 'F')} onClick={() => setAth({ ...ath, round: 'F' })}>決賽</button>}</div>
      <div dangerouslySetInnerHTML={{ __html: renderAthleteTeams(board, data.athletes, ath) }} /></div>}
    {page === 'athletes' && !(isTeam && board) && <div className="page"><div className="page-header"><div className="page-title">選手管理</div></div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(ath.sort === 'order') }} onClick={() => setAth({ ...ath, sort: 'order' })}>依出場序</button>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(ath.sort === 'bib') }} onClick={() => setAth({ ...ath, sort: 'bib' })}>依背號</button></div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        <button className="btn btn-sm" style={onBtn(ath.cat === -1)} onClick={() => setAth({ ...ath, cat: -1 })}>全部組別</button>
        {cats.map((c, ci) => <button key={c.id} className="btn btn-sm" style={onBtn(ath.cat === ci, c.color)} onClick={() => setAth({ ...ath, cat: ci })}>{c.name}</button>)}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn btn-sm" style={onBtn(ath.round === '')} onClick={() => setAth({ ...ath, round: '' })}>全部輪次</button>
        {aRounds.map((r) => <button key={r} className="btn btn-sm" style={onBtn(ath.round === r)} onClick={() => setAth({ ...ath, round: r })}>{RN[r]}</button>)}</div>
      <div dangerouslySetInnerHTML={{ __html: renderAthletes(model, cats, ath) }} /></div>}

    {page === 'live' && <div className="page"><div className="page-header"><div className="page-title">成績表</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button className="btn btn-sm" onClick={() => setAuto(!auto)} style={{ width: 'auto', borderColor: auto ? 'var(--muted)' : 'var(--green)', color: auto ? 'var(--muted)' : 'var(--green)' }}>{auto ? '⏸ 停止滾動' : '▶ 開始滾動'}</button>
        <div className={'live-pill' + (ended ? ' ended' : '')}>{ended ? '已結束' : 'LIVE'}</div></div></div>
      {!isTeam && <div className="seg">{segBtn(liveCat === -1, () => setLive({ ...live, cat: -1, round: '' }), '全部組別')}{cats.map((c, i) => <button key={c.id} className={'seg-btn' + (liveCat === i ? ' active' : '')} style={liveCat === i ? { color: c.color } : undefined} onClick={() => setLive({ ...live, cat: i, round: null })}>{dot(c.color)}{c.name}</button>)}</div>}
      {liveCat === -2 && board && <div className="seg">{segBtn(!(live.round === 'Q' || live.round === 'F'), () => setLive({ ...live, cat: -2, round: '' }), '全部輪次')}{segBtn(live.round === 'Q', () => setLive({ ...live, cat: -2, round: 'Q' }), '初賽')}{board.final.length > 0 && segBtn(live.round === 'F', () => setLive({ ...live, cat: -2, round: 'F' }), '決賽')}</div>}
      {liveCat !== -2 && <div className="seg">{segBtn(liveRound === '', () => setLive({ ...live, cat: liveCat, round: '' }), '全部輪次')}
        {roundsOfLive.map((r) => <button key={r} className={'seg-btn' + (liveRound === r ? ' active' : '')} onClick={() => setLive({ ...live, cat: liveCat, round: r })}>{RN[r]}{liveCat >= 0 && <span dangerouslySetInnerHTML={{ __html: modeBadgeHtml(cfg(model, liveCat, r).mode) }} />}</button>)}</div>}
      {liveCat !== -2 && <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(live.sort === 'rank') }} onClick={() => setLive({ ...live, sort: 'rank' })}>依排名</button>
        <button className="btn btn-sm" style={{ flex: 1, ...onBtn(live.sort === 'bib') }} onClick={() => setLive({ ...live, sort: 'bib' })}>依背號</button></div>}
      <div style={{ marginBottom: 10 }} dangerouslySetInnerHTML={{ __html: liveBody.note }} />
      <div dangerouslySetInnerHTML={{ __html: liveBody.board }} /></div>}

    {page === 'ranking' && <div className="page"><div className="page-header"><div className="page-title">排名</div></div>
      {!isTeam && <div className="seg">{cats.map((c, i) => <button key={c.id} className={'seg-btn' + (rCat === i ? ' active' : '')} style={rCat === i ? { color: c.color } : undefined} onClick={() => setRankCat(i)}>{dot(c.color)}{c.name}</button>)}</div>}
      {rCat === -2 && board ? <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border)', background: 'var(--bg3)', fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}><div style={{ width: 32 }}>名次</div><div style={{ flex: 1 }}>隊伍</div><div style={{ width: 76, textAlign: 'center' }}>初賽</div>{board.final.length > 0 && <div style={{ width: 76, textAlign: 'center' }}>決賽</div>}</div>
        {board.overall.map((o) => { const p = board.prelim.find((x) => x.teamId === o.teamId); const f = board.final.find((x) => x.teamId === o.teamId); return <div key={o.teamId} style={{ display: 'flex', alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ width: 32, fontSize: 13, fontWeight: 700 }}>{o.rank}</div>
          <div style={{ flex: 1, minWidth: 0, paddingRight: 8 }}><div style={{ fontSize: 13, fontWeight: 700 }}>{o.name}</div><div style={{ fontSize: 10, color: 'var(--muted)' }}>{(p ? p.members : []).map((m) => (m.bib ? '#' + m.bib + ' ' : '') + m.name).join('　')}</div></div>
          <div style={{ width: 76, textAlign: 'center', fontSize: 11 }}>{p ? `${Math.round(p.score * 10) / 10}/${p.rank}` : '—'}</div>{board.final.length > 0 && <div style={{ width: 76, textAlign: 'center', fontSize: 11, fontWeight: 700, color: col0 }}>{f ? Math.round(f.score * 10) / 10 : '—'}</div>}</div>; })}</div>
        : <div dangerouslySetInnerHTML={{ __html: renderRanking(model, cats, rCat === -2 ? 0 : rCat) }} />}</div>}

    {page === 'schedule' && <div className="page"><div className="page-header"><div className="page-title">賽程表</div></div>
      <div className="seg" style={{ marginBottom: 10 }}>{segBtn(sched.all, () => setSched({ ...sched, all: !sched.all, cats: sched.cats === null ? schedCats : sched.cats }), '🗂 看全部')}
        {cats.map((c, i) => { const on = !sched.all && schedCats.includes(i); return <button key={c.id} className={'seg-btn' + (on ? ' active' : '')} style={on ? { color: c.color } : undefined} onClick={() => setSched({ ...sched, all: false, cats: [i] })}>{dot(c.color)}{c.name}</button>; })}
        <button className={'seg-btn' + (sched.events ? ' active' : '')} style={{ marginLeft: 6 }} onClick={() => setSched({ ...sched, events: !sched.events })}>📣 全場活動</button></div>
      <div dangerouslySetInnerHTML={{ __html: renderSchedule(model, cats, comp.scheduleEvents, { selCats: schedCats, viewAll: sched.all, showEvents: sched.events }) }} /></div>}

    <nav className="bottom-nav">{NAV.map(([k, label, d]) => <button key={k} className={'nav-btn' + (page === k ? ' active' : '')} onClick={() => goPage(k)}><Svg d={d} /><span>{label}</span></button>)}</nav>
  </div>;
}
