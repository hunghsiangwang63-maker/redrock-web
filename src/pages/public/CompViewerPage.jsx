import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { publicClient } from '../../api/client';
import { fromNew } from '../../comp/migrate/fromNew';
import { rankRound, categoryStandings, enabledRounds, cfg, computeBoard } from '../../comp/engine';
import { t, useCompLang, setLang, LANGS } from '../../comp/i18n';

const BASE = import.meta.env.VITE_BUILD_TARGET === 'comp' ? '' : '/comp'; // comp.redrocktaiwan.com（獨立站台）網址沒有 /comp 前綴
// 新版計分：觀眾端（免登入、唯讀）。/comp 賽事清單；/comp/<賽事代號> 成績表／排名／賽程，每 5 秒更新。
const gen = (g) => (g === '男' || g === '女' ? t(g) : g);
const rn = (r) => t({ Q: '資格賽', S: '準決賽', F: '決賽' }[r]);
// 語言切換（右上角）
function LangSwitch() { const l = useCompLang(); return <div style={{ display: 'flex', gap: 6 }}>{LANGS.map(([k, n]) => <button key={k} onClick={() => setLang(k)} style={{ ...pill(l === k), padding: '4px 10px', fontSize: 12 }}>{n}</button>)}</div>; }
const MODE = { ifsc: 'IFSC', spider: 'Spider', rumble: 'Rumble' };
const C = { bg: '#0f1115', card: '#181b22', line: '#262a33', text: '#eef0f4', mute: '#8b93a3', red: '#e2493a', green: '#3ecf8e', amber: '#f5a623' };
const pill = (on) => ({ padding: '8px 14px', borderRadius: 20, border: `1px solid ${on ? C.red : C.line}`, background: on ? C.red : 'transparent', color: on ? '#fff' : C.mute, fontSize: 14, fontWeight: 700, cursor: 'pointer' });
const shell = { minHeight: '100vh', background: C.bg, color: C.text, fontFamily: '-apple-system, "Noto Sans TC", sans-serif', padding: '14px 12px 40px', boxSizing: 'border-box' };
// 贊助商 Logo（員工端管理、有顯示期間；期間外後端回空陣列）：白底小卡、逐排均分
function Sponsors() {
  useCompLang();
  const [list, setList] = useState([]);
  useEffect(() => { publicClient.get('/comp-public/sponsors').then((r) => setList(r.data || [])).catch(() => {}); }, []);
  if (!list.length) return null;
  const per = Math.min(list.length, 4); const rows = Math.ceil(list.length / per); const base = Math.floor(list.length / rows), extra = list.length % rows; let idx = 0;
  return <div style={{ textAlign: 'center', margin: '22px 0 6px' }}><div style={{ fontSize: 11, color: C.mute, letterSpacing: 3, marginBottom: 10 }}>— {t('賽事贊助')} —</div>
    {Array.from({ length: rows }, (_, r) => { const n = base + (r < extra ? 1 : 0); const part = list.slice(idx, idx + n); idx += n;
      return <div key={r} style={{ display: 'flex', gap: 10, justifyContent: 'center', marginBottom: 10 }}>{part.map((s) => <div key={s.id} title={s.name} style={{ background: '#fff', borderRadius: 10, padding: '6px 12px', display: 'inline-flex', alignItems: 'center' }}><img src={s.logo} alt={s.name} style={{ maxHeight: 40, maxWidth: 110, objectFit: 'contain', display: 'block' }} /></div>)}</div>; })}</div>;
}
const exportUrl = (id, kind, extra = '') => `${publicClient.defaults.baseURL}/comp-public/${id}/export/${kind}${extra}`;
// 新相簿提示（同舊版）：一天最多查一次（localStorage 時間戳）；以相簿網址當識別記「看過」；第一次只建立基準、不彈提示；按「查看」或 ✕ 都算看過
function AlbumNotice() {
  useCompLang();
  const [found, setFound] = useState(null);
  useEffect(() => {
    let last = 0; try { last = parseInt(localStorage.getItem('compAlbumLastRun') || '0', 10) || 0; } catch {}
    if (Date.now() - last < 24 * 3600e3) return;
    try { localStorage.setItem('compAlbumLastRun', String(Date.now())); } catch {}
    publicClient.get('/comp-public').then((r) => {
      let seen = {}; let baseline = false; try { seen = JSON.parse(localStorage.getItem('compSeenAlbums') || 'null') || (baseline = true, {}); } catch { baseline = true; }
      const next = { ...seen }; const fresh = [];
      for (const c of r.data || []) { const urls = (c.photoAlbums || []).map((a) => a.url).filter(Boolean); if (!urls.length) continue; if (urls.some((u) => !(seen[c.id] || []).includes(u))) fresh.push({ id: c.id, name: c.name, urls }); next[c.id] = urls; }
      if (baseline || !fresh.length) { try { localStorage.setItem('compSeenAlbums', JSON.stringify(next)); } catch {} return; }
      setFound({ fresh, next });
    }).catch(() => {});
  }, []);
  if (!found) return null;
  const close = () => { try { localStorage.setItem('compSeenAlbums', JSON.stringify(found.next)); } catch {} setFound(null); };
  const msg = found.fresh.length === 1 ? t('📷 「{name}」新增了比賽相簿', { name: found.fresh[0].name }) : t('📷 {n} 場比賽新增了比賽相簿', { n: found.fresh.length });
  return <div style={{ position: 'fixed', left: 12, right: 12, bottom: 16, zIndex: 50, maxWidth: 420, margin: '0 auto', background: '#fff', color: '#1a1a1a', borderRadius: 12, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 4px 16px rgba(0,0,0,.35)' }}>
    <span style={{ flex: 1, fontSize: 14 }}>{msg}</span>
    <a href={BASE || '/'} onClick={close} style={{ background: '#2D6CB0', color: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 700, textDecoration: 'none' }}>{t('查看')}</a>
    <button onClick={close} aria-label="close" style={{ background: 'none', border: 'none', color: '#999', fontSize: 16, cursor: 'pointer' }}>✕</button></div>;
}
const statusText = (x) => ({ upcoming: t('尚未開始'), live: t('進行中'), ended: t('已結束') }[x] || x);

export function CompList() {
  useCompLang();
  const nav = useNavigate(); const [list, setList] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { publicClient.get('/comp-public').then((r) => setList(r.data)).catch(() => setErr('載入失敗，請稍後再試')); }, []);
  return <div style={shell}><div style={{ maxWidth: 620, margin: '0 auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: '4px 0 14px' }}>🧗 {t('紅石賽事')}</h2><LangSwitch /></div>
    {err && <div style={{ color: C.red }}>{t(err)}</div>}{!list && !err && <div style={{ color: C.mute }}>{t('載入中…')}</div>}
    {list && !list.length && <div style={{ color: C.mute }}>{t('目前沒有賽事')}</div>}
    <Sponsors /><AlbumNotice />
    {(list || []).map((c) => <div key={c.id} onClick={() => nav(`${BASE}/${c.id}`)} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, marginBottom: 10, cursor: 'pointer' }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>{c.name}</div>
      <div style={{ color: C.mute, fontSize: 13, marginTop: 4 }}>{c.date} ・ <span style={{ color: c.status === 'live' ? C.green : C.mute }}>{statusText(c.status)}</span> ・ {c.categories} {t('個組別')}</div>
      {(c.photoAlbums || []).map((a, i) => <a key={i} href={a.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: '#4e8ef7', fontSize: 13, marginRight: 12 }}>📷 {a.name}</a>)}
    </div>)}
  </div></div>;
}

function scoreText(model, ci, round, d) {
  const mode = cfg(model, ci, round).mode;
  if (mode === 'ifsc') { const s = d.ifscSt; if (!s || !d.score) return '—'; const p = []; if (s.tops) p.push(`${s.tops}T${s.topAtt}`); if (s.zones) p.push(`${s.zones}Z${s.zoneAtt}`); return `${p.join('/') || '0'}（${d.score.toFixed(1)}）`; }
  return d.score ? `${d.score}${d.attempts ? t('（{n}次）', { n: d.attempts }) : ''}` : '—';
}


// ── 雙人隊看板：隊別為首、隊員放隊別下，分數即時顯示（初賽分數隨完攀人數變動；決賽顯示各回合與累計）──
const f1 = (x) => (Math.round(x * 10) / 10).toString();
function TeamBoard({ board }) {
  useCompLang();
  const hasFinal = board.final.length > 0;
  const prelimRank = new Map(board.prelim.map((r) => [r.teamId, r.rank]));
  const Row = ({ rank, name, members, score, sub, hi }) => <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px', borderTop: `1px solid ${C.line}` }}>
    <div style={{ width: 34, textAlign: 'center', fontWeight: 800, fontSize: 18, color: rank === 1 ? C.amber : C.text }}>{rank || '—'}</div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>{name}</div>
      <div style={{ color: C.mute, fontSize: 12, marginTop: 2 }}>{members.map((m) => `${m.bib ? '#' + m.bib + ' ' : ''}${m.name}${gen(m.gender) ? '（' + gen(m.gender) + '）' : ''}`).join('　')}</div>
      {sub && <div style={{ color: C.mute, fontSize: 11, marginTop: 2 }}>{sub}</div>}
    </div>
    <div style={{ textAlign: 'right', fontWeight: 800, fontSize: 18, color: hi ? C.green : C.text }}>{score}</div></div>;
  return <>
    {hasFinal && <><div style={{ color: C.mute, fontSize: 12, margin: '4px 0 8px' }}>{t('決賽（總分高者在前；同分比嘗試次數，再比初賽名次）')}</div>
      <div style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}`, marginBottom: 16 }}>
        {board.final.map((r) => <Row key={r.teamId} rank={r.rank} name={r.name} members={r.members} score={f1(r.score)} hi
          sub={`${t('初賽第 {n} 名', { n: prelimRank.get(r.teamId) })}　${r.rounds.map((x, i) => `${t('回合')}${i + 1}：${f1(x.score)}`).join('　')}　${t('嘗試')} ${r.attempts}`} />)}</div></>}
    <div style={{ color: C.mute, fontSize: 12, margin: '4px 0 8px' }}>{t('初賽')}・{t('分數隨完攀人數即時變動')}</div>
    <div style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}` }}>
      {board.prelim.map((r) => <Row key={r.teamId} rank={r.rank} name={r.name} members={r.members} score={f1(r.score)} sub={`${t('嘗試')} ${r.attempts}`} />)}
      {!board.prelim.length && <div style={{ padding: 16, color: C.mute }}>{t('尚無隊伍')}</div>}</div>
  </>;
}

export default function CompViewerPage() {
  useCompLang();
  const { compId } = useParams(); const nav = useNavigate();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tabSel, setTab] = useState(null); const [ci, setCi] = useState(0); const [round, setRound] = useState(null); const [sort, setSort] = useState('rank');
  // 即時更新：SSE 推播（資料一變就通知，通常不到 1 秒）→ 收到再用版本號讀資料（沒變動只回幾十 bytes）；SSE 失敗時退回每 3 秒輪詢
  const vRef = useRef(null);
  const load = useCallback(async () => {
    try { const r = (await publicClient.get(`/comp-public/${compId}`, { params: vRef.current != null ? { v: vRef.current } : {} })).data; if (!r.unchanged) { vRef.current = r.v; setData(r); } setErr(''); }
    catch (e) { setErr(e?.response?.status === 404 ? '找不到這場賽事' : '連線不穩，稍後自動重試'); }
  }, [compId]);
  useEffect(() => {
    vRef.current = null; load();
    let es = null, poll = null, alive = true;
    const startPoll = () => { if (!poll) poll = setInterval(() => { if (!document.hidden) load(); }, 3000); };
    try {
      es = new EventSource(`${publicClient.defaults.baseURL}/comp-public/${compId}/stream`);
      es.onmessage = () => { if (alive) load(); };
      es.onerror = () => { startPoll(); }; // 斷線時 EventSource 會自動重連；期間用輪詢補
      es.onopen = () => { if (poll) { clearInterval(poll); poll = null; } load(); };
    } catch { startPoll(); }
    const vis = () => { if (!document.hidden) load(); }; document.addEventListener('visibilitychange', vis);
    const safety = setInterval(() => { if (!document.hidden) load(); }, 30000); // 保險：即使推播悄悄失效，最多 30 秒內也會自行更新
    return () => { alive = false; if (es) es.close(); if (poll) clearInterval(poll); clearInterval(safety); document.removeEventListener('visibilitychange', vis); };
  }, [compId, load]);
  // 直播螢幕用：自動捲動（每 50ms 捲 1.5px，到頂／底停 3 秒），同舊版成績表
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto) return undefined; let pause = 0, dir = 1;
    const t = setInterval(() => {
      if (pause > 0) { pause -= 50; return; }
      const max = document.documentElement.scrollHeight - window.innerHeight; if (max <= 0) return;
      const y = window.scrollY + dir * 1.5; window.scrollTo(0, y);
      if ((dir > 0 && y >= max - 1) || (dir < 0 && y <= 0)) { dir = -dir; pause = 3000; }
    }, 50);
    return () => clearInterval(t);
  }, [auto]);
  const isTeam = !!(data && data.teamMode && data.teamMode.enabled);
  const tab = tabSel || (isTeam ? 'team' : 'board');
  const board = useMemo(() => (isTeam ? computeBoard({ competition: { ...data.competition, teamMode: data.teamMode }, athletes: data.athletes, results: data.results, teams: data.teams || [], teamEvents: data.teamEvents || [] }) : null), [data, isTeam]);
  const model = useMemo(() => (data ? fromNew({ competition: data.competition, athletes: data.athletes, results: data.results }) : null), [data]);
  if (!data) return <div style={shell}><div style={{ maxWidth: 620, margin: '0 auto' }}><button style={pill(false)} onClick={() => nav(BASE || '/')}>{t('← 賽事清單')}</button><div style={{ marginTop: 20, color: err ? C.red : C.mute }}>{t(err || '載入中…')}</div></div></div>;
  const comp = data.competition; const cats = comp.categories;
  const rounds = cats[ci] ? enabledRounds(model, ci).filter((x) => cfg(model, ci, x).mode !== 'teamfinal') : []; const r = round && rounds.includes(round) ? round : (rounds.find((x) => !cats[ci].rounds[x].finished) || rounds[rounds.length - 1]);
  const rows = cats[ci] && r ? rankRound(model, ci, r) : [];
  const shown = sort === 'bib' ? rows.slice().sort((a, b) => String(a.bib).localeCompare(String(b.bib), undefined, { numeric: true })) : rows;
  const std = tab === 'rank' && cats[ci] ? categoryStandings(model, ci) : null;

  return <div style={shell}><div style={{ maxWidth: 720, margin: '0 auto' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><button style={pill(false)} onClick={() => nav(BASE || '/')}>{t('← 賽事清單')}</button><LangSwitch /></div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '12px 0 4px' }}><h2 style={{ margin: 0, flex: 1 }}>{comp.meta.name}</h2>{comp.status === 'live' && <span style={{ background: C.red, color: '#fff', borderRadius: 6, padding: '2px 8px', fontSize: 12, fontWeight: 800 }}>LIVE</span>}</div>
    {err && <div style={{ color: C.amber, fontSize: 13 }}>{t(err)}</div>}
    <div style={{ display: 'flex', gap: 8, margin: '10px 0', flexWrap: 'wrap' }}>{(isTeam ? [['team', '隊伍排名'], ['board', '個人初賽'], ['schedule', '賽程']] : [['board', '成績表'], ['rank', '排名'], ['schedule', '賽程']]).map(([k, l]) => <button key={k} style={pill(tab === k)} onClick={() => setTab(k)}>{t(l)}</button>)}</div>
    <div style={{ display: 'flex', gap: 8, margin: '0 0 10px', flexWrap: 'wrap' }}>
      <a style={{ ...pill(false), textDecoration: 'none' }} href={exportUrl(compId, 'results')}>{t('📥 匯出成績')}</a>
      <a style={{ ...pill(false), textDecoration: 'none' }} href={exportUrl(compId, 'order')}>{t('📋 匯出出場序')}</a>
      <button style={pill(auto)} onClick={() => setAuto(!auto)}>{auto ? t('⏸ 停止自動捲動') : t('▶ 自動捲動')}</button>
      {tab === 'board' && cats[ci] && r && <a style={{ ...pill(false), textDecoration: 'none' }} href={exportUrl(compId, 'order-one', `?cat=${cats[ci].id}&round=${r}`)}>{t('📋 本輪出場序（含上輪名次）')}</a>}
    </div>
    {tab === 'team' && board && <TeamBoard board={board} />}
    {tab !== 'schedule' && tab !== 'team' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>{cats.map((c, i) => <button key={c.id} style={pill(i === ci)} onClick={() => { setCi(i); setRound(null); }}>{c.name}</button>)}</div>}

    {tab === 'board' && cats[ci] && <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>{rounds.map((x) => <button key={x} style={pill(x === r)} onClick={() => setRound(x)}>{rn(x)}{cats[ci].rounds[x].finished ? ' ✔' : ''}</button>)}
        <span style={{ flex: 1 }} /><button style={pill(sort === 'rank')} onClick={() => setSort('rank')}>{t('依排名')}</button><button style={pill(sort === 'bib')} onClick={() => setSort('bib')}>{t('依背號')}</button></div>
      {r && <div style={{ color: C.mute, fontSize: 12, marginBottom: 8 }}>{MODE[cfg(model, ci, r).mode]}{cats[ci].rounds[r].quota ? ` ・ ${t('晉級前 {n} 名', { n: cats[ci].rounds[r].quota })}` : ''}</div>}
      <div style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}` }}>{shown.map((d) => <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderTop: `1px solid ${C.line}`, background: d.adv ? 'rgba(62,207,142,.07)' : 'transparent' }}>
        <div style={{ width: 34, textAlign: 'center', fontWeight: 800, color: d.rank === 1 ? C.amber : C.text }}>{d.honorary ? t('榮') : d.score > 0 ? d.rank : '—'}</div>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700 }}>{d.bib && <span style={{ color: C.mute, marginRight: 6 }}>#{d.bib}</span>}{d.name}</div><div style={{ color: C.mute, fontSize: 12 }}>{[d.team, gen(d.gender)].filter(Boolean).join(' ・ ')}</div></div>
        <div style={{ textAlign: 'right', fontSize: 14 }}>{scoreText(model, ci, r, d)}{d.adv ? <div style={{ color: C.green, fontSize: 11 }}>{t('晉級')}</div> : null}</div></div>)}
        {!shown.length && <div style={{ padding: 16, color: C.mute }}>{t('尚無選手')}</div>}</div></>}

    {tab === 'rank' && std && <div style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}` }}>
      {std.athletes.map((a, i) => <div key={a.id} style={{ display: 'flex', gap: 10, padding: '10px 12px', borderTop: i ? `1px solid ${C.line}` : 'none' }}>
        <div style={{ width: 34, textAlign: 'center', fontWeight: 800, color: a._rank === 1 ? C.amber : C.text }}>{a.honorary ? t('榮') : a._rank || '—'}</div>
        <div style={{ flex: 1 }}><b>{a.bib && <span style={{ color: C.mute }}>#{a.bib} </span>}{a.name}</b><div style={{ color: C.mute, fontSize: 12 }}>{a.team}</div></div><div style={{ color: C.mute, fontSize: 13 }}>{rn(a.round)}</div></div>)}
      {!std.athletes.length && <div style={{ padding: 16, color: C.mute }}>{t('尚無選手')}</div>}</div>}

    {tab === 'schedule' && <>
      {(comp.scheduleEvents || []).length > 0 && <div style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}`, padding: 12, marginBottom: 12 }}><b>{t('全場活動')}</b>{comp.scheduleEvents.map((e, i) => <div key={i} style={{ padding: '6px 0', borderTop: i ? `1px solid ${C.line}` : 'none', fontSize: 14 }}>{e.date} {e.start}{e.end ? `–${e.end}` : ''}　{e.title}{e.note ? <span style={{ color: C.mute }}>（{e.note}）</span> : null}</div>)}</div>}
      {cats.map((c) => ['Q', 'S', 'F'].filter((x) => c.rounds[x]?.enabled && c.rounds[x].schedule).map((x) => { const s = c.rounds[x].schedule; const rows2 = [[t('報到'), s.checkIn], [t('隔離'), s.isolation], [t('換線'), s.routeChange], [t('比賽'), s.competition]].filter(([, v]) => v && (v.start || v.end)); return <div key={c.id + x} style={{ background: C.card, borderRadius: 14, border: `1px solid ${C.line}`, padding: 12, marginBottom: 10 }}><b>{c.name} {rn(x)}</b><span style={{ color: C.mute, marginLeft: 8, fontSize: 13 }}>{s.date}</span>{rows2.map(([l, v]) => <div key={l} style={{ fontSize: 14, padding: '3px 0' }}><span style={{ color: C.mute, display: 'inline-block', width: 50 }}>{l}</span>{v.start}–{v.end}</div>)}</div>; }))}
    </>}
    <Sponsors /><AlbumNotice />
  </div></div>;
}
