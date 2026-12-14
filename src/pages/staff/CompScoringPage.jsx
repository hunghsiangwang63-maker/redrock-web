import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as A from '../../api/compAdmin';
import { fromNew } from '../../comp/migrate/fromNew';
import { rankRound, enabledRounds } from '../../comp/engine';

// 新版計分系統管理頁（員工端）。網址：/staff/comp-scoring?comp=<賽事id>。需要後端 COMP_DB_MODE=merged。
const input = { height: 34, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, background: '#FBF5F5', color: '#1a1a1a', outline: 'none' };
const btn = (bg = '#C0392B', fg = '#fff') => ({ height: 34, borderRadius: 8, border: 'none', padding: '0 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: bg, color: fg });
const card = { background: '#fff', border: '0.5px solid #E8D5D5', borderRadius: 12, padding: 14, marginBottom: 12 };
const err = (e) => { const d = e?.response?.data; return d?.problems?.length ? d.problems.map((p) => p.message).join('；') : d?.message || e?.message || '操作失敗'; };
const RN = { Q: '資格賽', S: '準決賽', F: '決賽' };
const MODES = { ifsc: 'IFSC', spider: 'Spider', rumble: 'Rumble' };

function Tabs({ tab, setTab, list }) {
  return <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>{list.map(([k, l]) => (
    <button key={k} onClick={() => setTab(k)} style={{ ...btn(tab === k ? '#C0392B' : '#F0E4E4', tab === k ? '#fff' : '#555') }}>{l}</button>))}</div>;
}

// ── 設定與組別 ──
function SettingsTab({ id, comp, reload, say }) {
  const [name, setName] = useState(comp.meta?.name || ''); const [date, setDate] = useState(comp.meta?.date || '');
  const [cats, setCats] = useState(() => JSON.parse(JSON.stringify(comp.categories)));
  useEffect(() => { setCats(JSON.parse(JSON.stringify(comp.categories))); }, [comp.categories]);
  const run = async (fn, ok) => { try { await fn(); say(ok); await reload(); } catch (e) { say(err(e), true); } };
  const setRound = (ci, r, patch) => setCats((cs) => cs.map((c, i) => (i !== ci ? c : { ...c, rounds: { ...c.rounds, [r]: { ...(c.rounds[r] || {}), ...patch } } })));
  const setRoutes = (ci, r, n) => setRound(ci, r, { routes: Array.from({ length: n }, (_, i) => (cats[ci].rounds[r]?.routes || [])[i] || {}) });
  return <>
    <div style={card}>
      <b>基本設定</b>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
        <input style={{ ...input, width: 240 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="賽事名稱" />
        <input style={input} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button style={btn()} onClick={() => run(() => A.updateCompSettings(id, { name, date }), '已儲存')}>儲存</button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
        狀態：<select style={input} value={comp.status} onChange={(e) => run(() => A.updateCompSettings(id, { status: e.target.value }), '狀態已更新')}>
          <option value="upcoming">尚未開始</option><option value="live">進行中</option><option value="ended">已結束</option></select>
        <button style={btn(comp.scoringOpen ? '#2D7D46' : '#999')} onClick={() => run(() => A.updateCompSettings(id, { scoringOpen: !comp.scoringOpen }), comp.scoringOpen ? '已關閉計分' : '已開放計分')}>{comp.scoringOpen ? '🟢 計分中' : '⚪ 計分關閉'}</button>
        <button style={btn(comp.listed ? '#2D7D46' : '#999')} onClick={() => run(() => A.updateCompSettings(id, { listed: !comp.listed }), '已更新')}>{comp.listed ? '列在首頁' : '不列在首頁'}</button>
      </div>
    </div>
    {cats.map((c, ci) => (
      <div key={c.id} style={card}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <input style={{ ...input, width: 180 }} value={c.name} onChange={(e) => setCats((cs) => cs.map((x, i) => (i === ci ? { ...x, name: e.target.value } : x)))} />
          <span style={{ fontSize: 11, color: '#999' }}>代號 {c.id}</span>
        </div>
        {['Q', 'S', 'F'].map((r) => { const rc = c.rounds[r] || {}; return (
          <div key={r} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, padding: '4px 0', opacity: rc.enabled ? 1 : 0.55 }}>
            <label style={{ width: 90 }}><input type="checkbox" checked={!!rc.enabled} disabled={rc.finished} onChange={(e) => setRound(ci, r, { enabled: e.target.checked, mode: rc.mode || 'ifsc', routes: rc.routes || Array.from({ length: 4 }, () => ({})) })} /> {RN[r]}</label>
            {rc.enabled && <>
              <select style={input} value={rc.mode} disabled={rc.finished} onChange={(e) => setRound(ci, r, { mode: e.target.value })}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              路線 <input style={{ ...input, width: 60 }} type="number" min="2" max="20" value={rc.routes?.length || 0} disabled={rc.finished} onChange={(e) => setRoutes(ci, r, Math.max(0, +e.target.value))} />
              晉級人數 <input style={{ ...input, width: 60 }} type="number" min="0" value={rc.quota || 0} onChange={(e) => setRound(ci, r, { quota: +e.target.value })} />
              {rc.finished && <span style={{ color: '#2D7D46' }}>✔ 已結束</span>}
            </>}
          </div>); })}
      </div>))}
    <div style={{ display: 'flex', gap: 8 }}>
      <button style={btn('#F0E4E4', '#555')} onClick={() => setCats((cs) => [...cs, { name: `新組別${cs.length + 1}`, rounds: { Q: { enabled: true, mode: 'ifsc', routes: Array.from({ length: 4 }, () => ({})) } } }])}>＋ 新增組別</button>
      <button style={btn()} onClick={() => run(() => A.saveCompCategories(id, cats), '組別設定已儲存')}>儲存組別與輪次設定</button>
    </div>
  </>;
}

// ── 選手 ──
function AthletesTab({ id, comp, athletes, reload, say }) {
  const [f, setF] = useState({ name: '', bib: '', categoryId: comp.categories[0]?.id, round: 'Q', team: '', gender: '' });
  const run = async (fn, ok) => { try { const r = await fn(); say(typeof ok === 'function' ? ok(r) : ok); await reload(); } catch (e) { say(err(e), true); } };
  const catName = (cid) => comp.categories.find((c) => c.id === cid)?.name || cid;
  return <>
    <div style={card}>
      <b>新增選手</b>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <input style={{ ...input, width: 120 }} placeholder="姓名" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input style={{ ...input, width: 70 }} placeholder="背號" value={f.bib} onChange={(e) => setF({ ...f, bib: e.target.value })} />
        <select style={input} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{comp.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select style={input} value={f.round} onChange={(e) => setF({ ...f, round: e.target.value })}>{['Q', 'S', 'F'].map((r) => <option key={r} value={r}>{RN[r]}</option>)}</select>
        <input style={{ ...input, width: 110 }} placeholder="隊伍／岩館" value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} />
        <input style={{ ...input, width: 60 }} placeholder="性別" value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })} />
        <button style={btn()} onClick={() => run(() => A.addCompAthlete(id, f), '已新增')}>新增</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ ...btn('#F0E4E4', '#555'), display: 'inline-flex', alignItems: 'center' }}>📥 Excel 匯入（背號｜姓名｜組別｜輪次｜隊伍｜性別）
          <input type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) run(() => A.importCompAthletes(id, file).then((r) => r.data), (d) => `匯入完成：更新 ${d.updated}、新增 ${d.added}、跳過 ${d.skipped}${d.errors?.length ? '（' + d.errors.slice(0, 3).join('；') + '）' : ''}`); }} />
        </label>
        <button style={btn('#F0E4E4', '#555')} onClick={() => run(() => A.reorderCompAthletes(id, 'bib'), '已依背號排出場序')}>依背號排出場序</button>
        <button style={btn('#F0E4E4', '#555')} onClick={() => run(() => A.reorderCompAthletes(id, 'shuffle'), '已亂數排出場序')}>亂數排出場序</button>
      </div>
    </div>
    <div style={card}>
      <b>選手（{athletes.length}）</b>
      <table style={{ width: '100%', fontSize: 13, marginTop: 8, borderCollapse: 'collapse' }}>
        <thead><tr style={{ textAlign: 'left', color: '#888' }}><th>背號</th><th>姓名</th><th>組別</th><th>隊伍</th><th>參加輪次（出場序）</th><th /></tr></thead>
        <tbody>{athletes.map((a) => (
          <tr key={a.id} style={{ borderTop: '0.5px solid #F0E4E4' }}>
            <td>{a.bib}</td><td>{a.name}{a.honorary && <span style={{ color: '#854F0B' }}>（榮譽）</span>}</td><td>{catName(a.categoryId)}</td><td>{a.team}</td>
            <td>{Object.entries(a.participation || {}).map(([r, v]) => `${RN[r]} #${v.order}`).join('、')}</td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button style={btn('#F0E4E4', '#555')} onClick={() => { const bib = window.prompt('背號', a.bib || ''); if (bib !== null) run(() => A.updateCompAthlete(id, a.id, { bib }), '已更新'); }}>改背號</button>{' '}
              <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => { if (window.confirm(`確定移除「${a.name}」？成績也會一併刪除，無法復原。`)) run(() => A.removeCompAthlete(id, a.id), '已移除'); }}>移除</button>
            </td></tr>))}</tbody>
      </table>
    </div>
  </>;
}

// ── 裁判席位 ──
function SeatsTab({ id, comp, reload, say }) {
  const [seats, setSeats] = useState([]); const [shown, setShown] = useState({});
  const load = useCallback(async () => { try { setSeats((await A.getCompSeats(id)).data.seats); } catch (e) { say(err(e), true); } }, [id, say]);
  useEffect(() => { load(); }, [load, comp.seats]);
  const run = async (fn, ok) => { try { const r = await fn(); say(ok); await reload(); await load(); return r; } catch (e) { say(err(e), true); } };
  const setA = (si, ai, patch) => setSeats((ss) => ss.map((s, i) => (i !== si ? s : { ...s, assignments: s.assignments.map((a, j) => (j === ai ? { ...a, ...patch } : a)) })));
  return <>
    {seats.map((s, si) => (
      <div key={s.id || si} style={card}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <input style={{ ...input, width: 140 }} value={s.label} onChange={(e) => setSeats((ss) => ss.map((x, i) => (i === si ? { ...x, label: e.target.value } : x)))} />
          <span style={{ fontSize: 12, color: s.holder ? '#2D7D46' : '#999' }}>{s.holder ? (s.holder.type === 'member' ? `會員：${s.holder.name || s.holder.memberId}` : '臨時代碼（已發）') : '尚未指派'}</span>
        </div>
        {(s.assignments || []).map((a, ai) => (
          <div key={ai} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 4, flexWrap: 'wrap' }}>
            <select style={input} value={a.categoryId} onChange={(e) => setA(si, ai, { categoryId: e.target.value })}>{comp.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select style={input} value={a.round} onChange={(e) => setA(si, ai, { round: e.target.value })}>{['Q', 'S', 'F'].map((r) => <option key={r} value={r}>{RN[r]}</option>)}</select>
            路線 <input style={{ ...input, width: 54 }} type="number" min="1" value={a.fromRoute} onChange={(e) => setA(si, ai, { fromRoute: +e.target.value })} />～<input style={{ ...input, width: 54 }} type="number" min="1" value={a.toRoute} onChange={(e) => setA(si, ai, { toRoute: +e.target.value })} />
            <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => setSeats((ss) => ss.map((x, i) => (i === si ? { ...x, assignments: x.assignments.filter((_, j) => j !== ai) } : x)))}>✕</button>
          </div>))}
        <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          <button style={btn('#F0E4E4', '#555')} onClick={() => setSeats((ss) => ss.map((x, i) => (i === si ? { ...x, assignments: [...x.assignments, { categoryId: comp.categories[0].id, round: 'Q', fromRoute: 1, toRoute: 1 }] } : x)))}>＋ 路線範圍</button>
          {s.id && <>
            <button style={btn('#2D7D46')} onClick={async () => { const r = await run(() => A.issueSeatCode(id, s.id), '已發代碼（只顯示這一次）'); if (r) setShown((m) => ({ ...m, [s.id]: r.data.code })); }}>發臨時代碼</button>
            <button style={btn('#F0E4E4', '#555')} onClick={() => { const m = window.prompt('輸入會員代號（member id）'); if (m) run(() => A.assignSeatMember(id, s.id, m.trim()), '已指派會員'); }}>指派會員</button>
            <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => run(() => A.revokeSeat(id, s.id), '已作廢')}>作廢</button></>}
        </div>
        {shown[s.id] && <div style={{ marginTop: 8, padding: 10, background: '#FAEEDA', borderRadius: 8, fontSize: 18, letterSpacing: 3, fontWeight: 800, color: '#1a1a1a' }}>{shown[s.id]}<span style={{ fontSize: 11, letterSpacing: 0, fontWeight: 400, marginLeft: 10 }}>請當場告知裁判；離開此頁就看不到了</span></div>}
      </div>))}
    <div style={{ display: 'flex', gap: 8 }}>
      <button style={btn('#F0E4E4', '#555')} onClick={() => setSeats((ss) => [...ss, { label: `裁判${ss.length + 1}`, assignments: [] }])}>＋ 新增席位</button>
      <button style={btn()} onClick={() => run(() => A.saveCompSeats(id, seats.map(({ id: sid, label, assignments }) => ({ id: sid, label, assignments }))), '席位已儲存')}>儲存席位</button>
    </div>
    <p style={{ fontSize: 12, color: '#888' }}>路線範圍超出該輪路線數時，儲存會被拒絕並提示。改範圍、改派、換碼或作廢，舊的裁判登入會立即失效。</p>
  </>;
}

// ── 成績與結賽 ──
function ResultsTab({ id, comp, athletes, results, reload, say }) {
  const model = useMemo(() => fromNew({ competition: comp, athletes, results }), [comp, athletes, results]);
  const [sel, setSel] = useState({ ci: 0, round: 'Q' }); const [pv, setPv] = useState(null); const [off, setOff] = useState({});
  const run = async (fn, ok) => { try { const r = await fn(); say(ok); await reload(); return r; } catch (e) { say(err(e), true); } };
  const cat = comp.categories[sel.ci]; const rounds = cat ? enabledRounds(model, sel.ci) : [];
  const rc = cat?.rounds?.[sel.round];
  const rows = cat && rc?.enabled ? rankRound(model, sel.ci, sel.round) : [];
  const preview = async () => { const r = await run(() => A.previewFinishRound(id, cat.id, sel.round), '已預覽'); if (r) { setPv(r.data); setOff({}); } };
  const advIds = pv ? pv.advancers.filter((a) => !off[a.id]).map((a) => a.id) : null;
  return <>
    <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
      <select style={input} value={sel.ci} onChange={(e) => { setSel({ ci: +e.target.value, round: 'Q' }); setPv(null); }}>{comp.categories.map((c, i) => <option key={c.id} value={i}>{c.name}</option>)}</select>
      {rounds.map((r) => <button key={r} style={btn(sel.round === r ? '#C0392B' : '#F0E4E4', sel.round === r ? '#fff' : '#555')} onClick={() => { setSel({ ...sel, round: r }); setPv(null); }}>{RN[r]}{cat.rounds[r].finished ? ' ✔' : ''}</button>)}
    </div>
    <div style={card}>
      <b>排名</b>{rc?.finished && <span style={{ marginLeft: 8, color: '#2D7D46' }}>已結束</span>}
      <table style={{ width: '100%', fontSize: 13, marginTop: 8, borderCollapse: 'collapse' }}>
        <thead><tr style={{ textAlign: 'left', color: '#888' }}><th>名次</th><th>背號</th><th>姓名</th><th>分數</th><th>嘗試</th><th>晉級</th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id} style={{ borderTop: '0.5px solid #F0E4E4' }}><td>{d.honorary ? '榮' : d.score > 0 ? d.rank : '—'}</td><td>{d.bib}</td><td>{d.name}</td><td>{d.score}</td><td>{d.attempts}</td><td>{d.adv ? '✔' : ''}</td></tr>)}</tbody>
      </table>
      {!rows.length && <div style={{ color: '#999', padding: 10 }}>此組別未啟用或沒有選手</div>}
    </div>
    {rc?.enabled && !rc.finished && <div style={card}>
      <b>結束此輪次{sel.round !== 'F' ? '並晉級' : ''}</b>
      <div style={{ margin: '8px 0' }}><button style={btn('#2D7D46')} onClick={preview}>預覽晉級名單</button></div>
      {pv && <>
        {pv.error && <div style={{ color: '#A32D2D' }}>沒有晉級選手，請確認是否已設定晉級人數並有成績</div>}
        {pv.tieWarning && <div style={{ color: '#854F0B', fontSize: 13 }}>⚠️ 同分超出晉級人數（設定 {pv.tieWarning.quota}，實際 {pv.tieWarning.actual}），同分者一併晉級</div>}
        {pv.advancers.map((a) => <label key={a.id} style={{ display: 'block', fontSize: 13, padding: '2px 0' }}><input type="checkbox" checked={!off[a.id]} onChange={(e) => setOff({ ...off, [a.id]: !e.target.checked })} /> 第 {a.rank} 名　{a.name}　{a.score} 分{a.isNew ? '（新加入）' : ''}　出場序 {a.order}</label>)}
        <button style={{ ...btn(), marginTop: 10 }} onClick={() => { if (window.confirm('確認結束此輪次？')) run(async () => { const r = await A.finishRound(id, cat.id, sel.round, advIds); setPv(null); return r; }, '已結束'); }}>✓ 確認結束{sel.round !== 'F' ? '並晉級' : ''}</button>
      </>}
    </div>}
    <div style={card}>
      <b>最終名次</b>
      <div style={{ margin: '8px 0' }}><button style={btn(comp.status === 'ended' ? '#C0392B' : '#999')} disabled={comp.status !== 'ended'} onClick={() => run(() => A.computeCompFinal(id).then((r) => r.data), '最終名次已計算，可到報名紀錄「拉取成績」')}>計算最終名次</button>
        {comp.status !== 'ended' && <span style={{ fontSize: 12, color: '#888', marginLeft: 8 }}>需先到「設定」把賽事標記為已結束</span>}
        {comp.finalStandingsStale && <span style={{ fontSize: 12, color: '#A32D2D', marginLeft: 8 }}>⚠️ 成績在計算後被更正，請重新計算</span>}</div>
    </div>
  </>;
}

// 沒指定賽事時：列出我可以管理的賽事
function CompPicker() {
  const [list, setList] = useState(null); const [err2, setErr2] = useState('');
  useEffect(() => { A.listMyComps().then((r) => setList(r.data)).catch((e) => setErr2(err(e))); }, []);
  return <div style={{ maxWidth: 720, margin: '0 auto', padding: 16 }}>
    <h2 style={{ color: '#1a1a1a' }}>賽事計分管理</h2>
    {err2 && <div style={{ color: '#A32D2D' }}>{err2}</div>}{!list && !err2 && <div>載入中…</div>}
    {list && !list.length && <div style={{ color: '#888' }}>目前沒有您可以管理的賽事</div>}
    {(list || []).map((c) => <a key={c.id} href={`/staff/comp-scoring?comp=${c.id}`} style={{ ...card, display: 'block', textDecoration: 'none', color: '#1a1a1a' }}>
      <b>{c.name}</b><div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>{c.date}　{({ upcoming: '尚未開始', live: '進行中', ended: '已結束' })[c.status]}　計分{c.scoringOpen ? '開放' : '關閉'}{c.listed ? '' : '　（不列在首頁）'}</div></a>)}
  </div>;
}

export default function CompScoringPage() {
  const [sp] = useSearchParams(); const id = sp.get('comp');
  const [data, setData] = useState(null); const [msg, setMsg] = useState(null); const [tab, setTab] = useState('results');
  const say = useCallback((text, bad) => { setMsg({ text, bad }); setTimeout(() => setMsg(null), 6000); }, []);
  const reload = useCallback(async () => { try { setData((await A.getCompOverview(id)).data); } catch (e) { say(err(e), true); } }, [id, say]);
  useEffect(() => { if (id) reload(); }, [id, reload]);
  if (!id) return <CompPicker />;
  if (!data) return <div style={{ padding: 20 }}>載入中…{msg && <div style={{ color: '#A32D2D' }}>{msg.text}</div>}</div>;
  const { competition: comp, athletes, results } = data;
  return <div style={{ maxWidth: 980, margin: '0 auto', padding: 16 }}>
    <h2 style={{ margin: '0 0 4px', color: '#1a1a1a' }}>{comp.meta?.name || '賽事'}（新版計分管理）</h2>
    <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>狀態：{comp.status}　計分：{comp.scoringOpen ? '開放' : '關閉'}　選手 {athletes.length} 位</div>
    {msg && <div style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 10, background: msg.bad ? '#FCEBEB' : '#E6F4EB', color: msg.bad ? '#A32D2D' : '#2D7D46', fontSize: 13 }}>{msg.text}</div>}
    <Tabs tab={tab} setTab={setTab} list={[['results', '成績與結賽'], ['athletes', '選手'], ['seats', '裁判席位'], ['settings', '設定與組別']]} />
    {tab === 'settings' && <SettingsTab id={id} comp={comp} reload={reload} say={say} />}
    {tab === 'athletes' && <AthletesTab id={id} comp={comp} athletes={athletes} reload={reload} say={say} />}
    {tab === 'seats' && <SeatsTab id={id} comp={comp} reload={reload} say={say} />}
    {tab === 'results' && <ResultsTab id={id} comp={comp} athletes={athletes} results={results} reload={reload} say={say} />}
  </div>;
}
