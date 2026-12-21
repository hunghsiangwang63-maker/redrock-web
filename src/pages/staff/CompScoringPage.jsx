import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as A from '../../api/compAdmin';
import { getStaffList } from '../../api/staff';
import { downloadFile } from '../../utils/downloadFile';
import { initLocal, toggleZone, toggleTop, toggleTried, adjustFails, adjustAttempts, toStored, previewScore } from '../../comp/engine/ifscEdit';
import { fromNew } from '../../comp/migrate/fromNew';
import { rankRound, enabledRounds } from '../../comp/engine';

// 新版計分系統管理頁（員工端）。網址：/staff/comp-scoring?comp=<賽事id>。需要後端 COMP_DB_MODE=merged。
const input = { height: 34, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, background: '#FBF5F5', color: '#1a1a1a', outline: 'none' };
const btn = (bg = '#C0392B', fg = '#fff') => ({ height: 34, borderRadius: 8, border: 'none', padding: '0 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: bg, color: fg });
const card = { background: '#fff', border: '0.5px solid #E8D5D5', borderRadius: 12, padding: 14, marginBottom: 12, color: '#1a1a1a' };
const err = (e) => { const d = e?.response?.data; return d?.problems?.length ? d.problems.map((p) => p.message).join('；') : d?.message || e?.message || '操作失敗'; };
const RN = { Q: '資格賽', S: '準決賽', F: '決賽' };
const MODES = { ifsc: 'IFSC', spider: 'Spider', rumble: 'Rumble', teamfinal: '雙人隊決賽' };

function Tabs({ tab, setTab, list }) {
  return <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>{list.map(([k, l]) => (
    <button key={k} onClick={() => setTab(k)} style={{ ...btn(tab === k ? '#C0392B' : '#F0E4E4', tab === k ? '#fff' : '#555') }}>{l}</button>))}</div>;
}

// ── 設定與組別 ──
function LinkStatus({ id }) {
  const [ls, setLs] = useState(null);
  useEffect(() => { A.getLinkStatus(id).then((r) => setLs(r.data)).catch(() => setLs({ error: true })); }, [id]);
  if (!ls) return null;
  if (ls.error) return <div style={{ fontSize: 12, color: '#A32D2D', marginTop: 8 }}>無法讀取對接狀態</div>;
  const ok = ls.linked && !(ls.problems || []).some((p) => p.includes('只有'));
  return <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: ok ? '#E6F4EB' : '#FFF8E1', color: ok ? '#1F6B3A' : '#6B4A00', fontSize: 12, lineHeight: 1.7 }}>
    <b>{ls.linked ? '🔗 已對接紅石報名賽事' : '⚠️ 未對接紅石報名賽事'}</b>{ls.linked && `：${ls.name}`}
    {!ls.linked && <div>{ls.reason}</div>}
    {ls.linked && <div>{ls.autoDoneAt ? '✅ 已自動切換過一次（之後手動調整不會再被自動改）' : ls.autoSwitchAt ? `自動切換時間：${ls.autoSwitchAt}（開賽前 10 分鐘，切為正式計分並結束演練）${ls.startTimeDefault ? '【開賽時間未填，以 09:00 計算】' : ''}` : '沒有賽事日期，不會自動切換'}</div>}
    {(ls.problems || []).map((p, i) => <div key={i}>• {p}</div>)}
  </div>;
}

function SettingsTab({ id, comp, reload, say }) {
  const isSuper = (() => { try { return JSON.parse(localStorage.getItem('staff') || '{}').role === 'super_admin'; } catch { return false; } })();
  const [name, setName] = useState(comp.meta?.name || ''); const [date, setDate] = useState(comp.meta?.date || '');
  const [cats, setCats] = useState(() => JSON.parse(JSON.stringify(comp.categories)));
  useEffect(() => { setCats(JSON.parse(JSON.stringify(comp.categories))); }, [comp.categories]);
  const run = async (fn, ok) => { try { await fn(); say(ok); await reload(); } catch (e) { say(err(e), true); } };
  const setRound = (ci, r, patch) => setCats((cs) => cs.map((c, i) => (i !== ci ? c : { ...c, rounds: { ...c.rounds, [r]: { ...(c.rounds[r] || {}), ...patch } } })));
  const setSched = (ci, r, patch) => setRound(ci, r, { schedule: { ...(cats[ci].rounds[r]?.schedule || {}), ...patch } });
  const setRoute = (ci, r, i, patch) => setRound(ci, r, { routes: (cats[ci].rounds[r]?.routes || []).map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const setFinalRounds = (ci, r, fn) => setRound(ci, r, { finalRounds: fn(cats[ci].rounds[r]?.finalRounds || []) });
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
        計分：
        <button style={btn(!comp.scoringOpen && !comp.practiceOpen ? '#555' : '#CCC', !comp.scoringOpen && !comp.practiceOpen ? '#fff' : '#555')} onClick={() => run(() => A.updateCompSettings(id, { scoringOpen: false, practiceOpen: false }), '已關閉計分與演練')}>⚪ 關閉</button>
        <button style={btn(comp.practiceOpen ? '#D99A00' : '#CCC', comp.practiceOpen ? '#fff' : '#555')} onClick={() => run(() => A.updateCompSettings(id, { scoringOpen: false, practiceOpen: true }), '已開放演練（分數不會計入正式成績）')}>🧪 演練</button>
        <button style={btn(comp.scoringOpen ? '#2D7D46' : '#CCC', comp.scoringOpen ? '#fff' : '#555')} onClick={() => { if (window.confirm('開放「正式計分」後，裁判輸入的分數會計入正式成績，演練會自動結束。確定？')) run(() => A.updateCompSettings(id, { scoringOpen: true, practiceOpen: false }), '已開放正式計分'); }}>🟢 正式計分</button>
        <button style={btn(comp.listed ? '#2D7D46' : '#999')} onClick={() => run(() => A.updateCompSettings(id, { listed: !comp.listed }), '已更新')}>{comp.listed ? '列在首頁' : '不列在首頁'}</button>
      </div>
      <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: '#FFF8E1', fontSize: 12, color: '#6B4A00', lineHeight: 1.7 }}>
        <b>🧪 演練</b>：裁判照正式流程輸入，分數存在<b>獨立的演練區</b>，不會進正式成績與排名。演練觀眾網址（只有演練開放時看得到）：
        <div style={{ margin: '4px 0' }}><code style={{ wordBreak: 'break-all' }}>{`https://comp.redrocktaiwan.com/${id}?practice=1`}</code>
          <button style={{ ...btn('#D99A00'), marginLeft: 8 }} onClick={async () => { try { await navigator.clipboard.writeText(`https://comp.redrocktaiwan.com/${id}?practice=1`); say('已複製演練觀眾網址'); } catch { window.prompt('請手動複製', `https://comp.redrocktaiwan.com/${id}?practice=1`); } }}>複製</button>
          <button style={{ ...btn('#FCEBEB', '#A32D2D'), marginLeft: 8 }} onClick={() => { if (window.confirm('清空所有演練成績？（不影響正式成績，無法復原）')) run(() => A.clearPractice(id), '已清空演練成績'); }}>清空演練成績</button></div>
        演練時段由你手動開關；若這場賽事已對接紅石報名，<b>開賽前 10 分鐘會自動切換為「正式計分」並結束演練</b>。演練結束後建議按「清空演練成績」，下次演練才不會看到舊分數。雙人隊決賽也可演練（事件同樣存在獨立的演練區）。
      </div>
      <LinkStatus id={id} />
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
              {r !== 'F' && <span title="晉級名額中保障的男／女最低人數（總和不得超過晉級人數；0＝不保障）">　性別保障 男 <input style={{ ...input, width: 46 }} type="number" min="0" value={rc.genderQuota?.male || 0} onChange={(e) => setRound(ci, r, { genderQuota: { male: Math.max(0, +e.target.value || 0), female: rc.genderQuota?.female || 0 } })} /> 女 <input style={{ ...input, width: 46 }} type="number" min="0" value={rc.genderQuota?.female || 0} onChange={(e) => setRound(ci, r, { genderQuota: { male: rc.genderQuota?.male || 0, female: Math.max(0, +e.target.value || 0) } })} /></span>}
              {rc.mode === 'spider' && <>　預設三種分數 {[0, 1, 2].map((k) => <input key={k} style={{ ...input, width: 56, marginRight: 4 }} type="number" min="1" max="1000" value={rc.defaultTiers?.[k] ?? ''} disabled={comp.status === 'live'} placeholder={`分數${k + 1}`} onChange={(e) => { const t = [rc.defaultTiers?.[0], rc.defaultTiers?.[1], rc.defaultTiers?.[2]]; t[k] = e.target.value === '' ? undefined : +e.target.value; const clean = t.filter((v) => v != null); setRound(ci, r, { defaultTiers: clean.length ? clean : undefined }); }} />)}</>}
              {rc.finished && <span style={{ color: '#2D7D46' }}>✔ 已結束</span>}
              <details style={{ flexBasis: '100%', marginLeft: 90 }}><summary style={{ cursor: 'pointer', color: '#888', fontSize: 12 }}>路線名稱{rc.mode === 'rumble' ? '與各自總分' : rc.mode === 'spider' ? '與各自的三種分數' : ''}（空白＝預設 B1、B2…）{comp.status === 'live' ? '　🔒 賽事進行中，路線名稱與分數已鎖定' : ''}</summary>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '6px 0' }}>
                  {(rc.routes || []).map((rt, i) => <span key={i} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <span style={{ color: '#999', width: 18, textAlign: 'right' }}>{i + 1}</span>
                    <input style={{ ...input, width: 84 }} value={rt?.name || ''} placeholder={`B${i + 1}`} maxLength={12} disabled={comp.status === 'live'} title={comp.status === 'live' ? '賽事進行中不可更改路線名稱（要改請先把狀態調回「尚未開始」）' : ''} onChange={(e) => setRoute(ci, r, i, { name: e.target.value })} />
                    {rc.mode === 'rumble' && <input style={{ ...input, width: 66 }} type="number" min="0" value={rt?.points ?? ''} disabled={comp.status === 'live'} placeholder={String(rc.defaultPoints ?? 1000)} title="這條路線的總分（空白＝輪次預設）" onChange={(e) => setRoute(ci, r, i, { points: e.target.value === '' ? undefined : +e.target.value })} />}
                    {rc.mode === 'spider' && [0, 1, 2].map((k) => <input key={k} style={{ ...input, width: 46 }} type="number" min="1" max="1000" value={rt?.tiers?.[k] ?? ''} disabled={comp.status === 'live'} placeholder={String(rc.defaultTiers?.[k] ?? '')} title={`第 ${k + 1} 種分數（空白＝輪次預設；全部空白＝用預設）`} onChange={(e) => { const t = [rt?.tiers?.[0], rt?.tiers?.[1], rt?.tiers?.[2]]; t[k] = e.target.value === '' ? undefined : +e.target.value; const clean = t.filter((v) => v != null); setRoute(ci, r, i, { tiers: clean.length ? clean : undefined }); }} />)}
                  </span>)}
                </div></details>
              {rc.mode === 'teamfinal' && <div style={{ flexBasis: '100%', marginLeft: 90, background: '#FBF5F5', borderRadius: 8, padding: 8 }}>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>決賽回合：每個回合勾選該回合開放的路線（路線不可重複出現在兩個回合）</div>
                {(rc.finalRounds || []).map((fr, fi) => <div key={fi} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '3px 0' }}>
                  <input style={{ ...input, width: 110 }} value={fr.name || ''} placeholder={`回合${fi + 1}`} onChange={(e) => setFinalRounds(ci, r, (l) => l.map((x, j) => (j === fi ? { ...x, name: e.target.value } : x)))} />
                  {(rc.routes || []).map((rt, i) => <label key={i} style={{ fontSize: 12 }}><input type="checkbox" checked={(fr.routes || []).includes(i)} onChange={(e) => setFinalRounds(ci, r, (l) => l.map((x, j) => (j === fi ? { ...x, routes: e.target.checked ? [...(x.routes || []), i].sort((p, q) => p - q) : (x.routes || []).filter((v) => v !== i) } : x)))} /> {rt?.name || `B${i + 1}`}</label>)}
                  <button style={btn('#F0E4E4', '#A32D2D')} onClick={() => setFinalRounds(ci, r, (l) => l.filter((_, j) => j !== fi))}>刪除</button></div>)}
                <button style={btn('#F0E4E4', '#555')} onClick={() => setFinalRounds(ci, r, (l) => [...l, { id: `R${l.reduce((m, x) => Math.max(m, parseInt(String(x.id).replace(/\D/g, ''), 10) || 0), 0) + 1}`, name: `第${l.length + 1}回合`, routes: [] }])}>＋ 新增回合</button></div>}
              <details style={{ flexBasis: '100%', marginLeft: 90 }}><summary style={{ cursor: 'pointer', color: '#888', fontSize: 12 }}>賽程時間（觀眾「賽程」頁顯示）</summary>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: '6px 0' }}>
                  <input style={input} type="date" value={rc.schedule?.date || ''} onChange={(e) => setSched(ci, r, { date: e.target.value })} />
                  {[['checkIn', '報到'], ['isolation', '隔離'], ['routeChange', '換線'], ['competition', '比賽']].map(([k, l]) => <span key={k}>{l} <input style={{ ...input, width: 96 }} type="time" value={rc.schedule?.[k]?.start || ''} onChange={(e) => setSched(ci, r, { [k]: { ...(rc.schedule?.[k] || {}), start: e.target.value } })} />～<input style={{ ...input, width: 96 }} type="time" value={rc.schedule?.[k]?.end || ''} onChange={(e) => setSched(ci, r, { [k]: { ...(rc.schedule?.[k] || {}), end: e.target.value } })} /></span>)}
                </div></details>
            </>}
          </div>); })}
      </div>))}
    <div style={{ display: 'flex', gap: 8 }}>
      <button style={btn('#F0E4E4', '#555')} onClick={() => setCats((cs) => [...cs, { name: `新組別${cs.length + 1}`, rounds: { Q: { enabled: true, mode: 'ifsc', routes: Array.from({ length: 4 }, () => ({})) } } }])}>＋ 新增組別</button>
      <button style={btn()} onClick={() => run(() => A.saveCompCategories(id, cats), '組別設定已儲存')}>儲存組別與輪次設定</button>
    </div>
    <div style={{ ...card, marginTop: 14 }}>
      <b>賽事管理</b>
      <div style={{ fontSize: 12, color: '#888', margin: '4px 0 8px' }}>複製：只帶組別、輪次設定、賽程時間、現場流程表與雙人隊賽制參數；不帶選手、裁判席位、成績與相簿，新賽事為「尚未開始」且不列在首頁。</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btn('#555')} onClick={async () => { const nm = window.prompt('新賽事名稱（空白＝原名稱加「（複本）」）', `${name}（複本）`); if (nm === null) return; const dt = window.prompt('新賽事日期（YYYY-MM-DD，可留空）', ''); if (dt === null) return; try { const r = await A.duplicateComp(id, nm, dt); say('已複製，前往新賽事'); window.location.href = `/staff/comp-scoring?comp=${r.data.id}`; } catch (e) { say(err(e), true); } }}>複製此賽事</button>
        {isSuper && <button style={btn('#A32D2D')} onClick={async () => { const nm = window.prompt(`⚠️ 刪除後無法復原（選手、成績、裁判席位、稽核紀錄全部刪除）。\n請輸入完整賽事名稱「${comp.meta?.name || ''}」確認刪除：`); if (nm === null) return; try { await A.deleteComp(id, nm); say('賽事已刪除'); window.location.href = '/staff/comp-scoring'; } catch (e) { say(err(e), true); } }}>刪除此賽事</button>}
      </div>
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
        <label style={{ ...btn('#F0E4E4', '#555'), display: 'inline-flex', alignItems: 'center', height: 'auto', minHeight: 34, padding: '6px 14px', textAlign: 'left', lineHeight: 1.4, whiteSpace: 'normal', flex: '1 1 100%' }}>📥 Excel 匯入<span style={{ fontWeight: 400, fontSize: 12, marginLeft: 6 }}>（欄位：背號｜姓名｜組別｜輪次｜隊伍｜性別）</span>
          <input type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) run(() => A.importCompAthletes(id, file).then((r) => r.data), (d) => `匯入完成：更新 ${d.updated}、新增 ${d.added}、跳過 ${d.skipped}${d.errors?.length ? '（' + d.errors.slice(0, 3).join('；') + '）' : ''}`); }} />
        </label>
        <button style={btn('#F0E4E4', '#555')} onClick={() => run(() => A.reorderCompAthletes(id, 'bib'), '已依背號排出場序')}>依背號排出場序</button>
        <button style={btn('#F0E4E4', '#555')} onClick={() => run(() => A.reorderCompAthletes(id, 'shuffle'), '已亂數排出場序')}>亂數排出場序</button>
      </div>
    </div>
    <div style={card}>
      <b>選手（{athletes.length}）</b>
      <div style={{ marginTop: 8 }}>{athletes.map((a) => (
        <div key={a.id} style={{ borderTop: '0.5px solid #F0E4E4', padding: '10px 0', display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#888', minWidth: 34 }}>{a.bib ? `#${a.bib}` : '無背號'}</span>
              <b style={{ fontSize: 15, wordBreak: 'break-all', color: '#1a1a1a' }}>{a.name}</b>
              {a.honorary && <span style={{ color: '#854F0B', fontSize: 12 }}>（榮譽）</span>}
            </div>
            <div style={{ fontSize: 12, color: '#666', marginTop: 3, wordBreak: 'break-all' }}>{a.teamName ? <b style={{ color: '#185FA5' }}>{a.teamName}　</b> : null}{catName(a.categoryId)}{a.team ? ` · ${a.team}` : ''}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{Object.entries(a.participation || {}).map(([r, v]) => `${RN[r]} 第 ${v.order} 位`).join('、') || '尚未排入任何輪次'}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button style={btn('#F0E4E4', '#555')} onClick={() => { const bib = window.prompt('背號', a.bib || ''); if (bib !== null) run(() => A.updateCompAthlete(id, a.id, { bib }), '已更新'); }}>改背號</button>
            <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => { if (window.confirm(`確定移除「${a.name}」？成績也會一併刪除，無法復原。`)) run(() => A.removeCompAthlete(id, a.id), '已移除'); }}>移除</button>
          </div>
        </div>))}</div>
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
  const judgeUrl = `https://comp.redrocktaiwan.com/judge/${id}`;
  const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); say(ok); } catch (e) { window.prompt('請手動複製', text); } };
  const inviteText = (label, code) => `【紅石攀岩】${comp.name || ''} 裁判登入\n席位：${label}\n登入網址：${judgeUrl}\n臨時代碼：${code}\n（用手機開啟網址，輸入代碼即可；代碼請勿轉傳他人）`;
  return <>
    <div style={{ ...card, background: '#F4F9F4' }}>
      <div style={{ fontSize: 12, color: '#555', marginBottom: 6 }}>裁判登入網址（所有席位共用；用臨時代碼或會員帳號登入）</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <code style={{ fontSize: 13, wordBreak: 'break-all' }}>{judgeUrl}</code>
        <button style={btn('#2D7D46')} onClick={() => copy(judgeUrl, '已複製裁判網址')}>複製網址</button>
      </div>
    </div>
    <details style={{ ...card, fontSize: 13, lineHeight: 1.7, color: '#444' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>席位怎麼用？臨時代碼與指派會員的差別（點開看）</summary>
      <div style={{ marginTop: 8 }}>
        <div><b>席位</b>＝一個工作位置（例如「裁判1」），設定負責的組別、輪次、路線範圍；席位本身不是人。</div>
        <div><b>持有人</b>＝目前誰坐這個席位，同時只會有一位。換人時，前一位會立即被登出。</div>
        <div style={{ marginTop: 6 }}><b>① 發臨時代碼</b>：適合沒有紅石會員帳號的外來裁判、志工。按「發臨時代碼」→ 用「複製邀請訊息」把登入網址與 8 碼代碼傳給他；他開網址輸入代碼即可。代碼只顯示一次，丟了或外流就重發（舊代碼立即失效）。</div>
        <div><b>② 指派會員</b>：適合有會員帳號的人（教練、員工、常駐裁判）。按「指派會員」填他的會員代號（member id），不用傳代碼；他開裁判網址，選「會員登入」用自己的帳號進入，就會看到被指派的席位。稽核紀錄可追到是哪位會員。</div>
        <div style={{ marginTop: 6 }}>兩種可混用（每個席位選一種）。對同一席位再發代碼或指派會員，會取代原本的持有人；「作廢」＝移除持有人，之後可再發碼或指派。</div>
        <div>修改範圍後要按「儲存席位」；路線範圍超過該輪路線數會被拒絕。</div>
      </div>
    </details>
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
        {shown[s.id] && <div style={{ marginTop: 8, padding: 10, background: '#FAEEDA', borderRadius: 8, fontSize: 18, letterSpacing: 3, fontWeight: 800, color: '#1a1a1a' }}>{shown[s.id]}<span style={{ fontSize: 11, letterSpacing: 0, fontWeight: 400, marginLeft: 10 }}>請當場告知裁判；離開此頁就看不到了</span>
          <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', letterSpacing: 0, fontWeight: 400, fontSize: 12 }}><span style={{ wordBreak: 'break-all' }}>登入網址：{judgeUrl}</span><button style={btn('#2D7D46')} onClick={() => copy(inviteText(s.label, shown[s.id]), '已複製邀請訊息（網址＋代碼）')}>複製邀請訊息</button></div></div>}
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
  const cat = comp.categories[sel.ci]; const rounds = cat ? enabledRounds(model, sel.ci).filter((x) => cat.rounds[x]?.mode !== 'teamfinal') : [];
  const rc = cat?.rounds?.[sel.round];
  const rows = cat && rc?.enabled ? rankRound(model, sel.ci, sel.round) : [];
  const preview = async () => { const r = await run(() => A.previewFinishRound(id, cat.id, sel.round), '已預覽'); if (r) { setPv(r.data); setOff({}); } };
  const advIds = pv ? pv.advancers.filter((a) => !off[a.id]).map((a) => a.id) : null;
  const [recalcPv, setRc] = useState(null);
  const dl = async (kind, params, label) => { try { await downloadFile(`/comp-public/${id}/export/${kind}`, { params, filename: `${comp.meta?.name || '比賽'}_${label}.xlsx` }); say('已下載'); } catch (e) { say(`下載失敗：${e.message || ''}`, true); } };
  return <>
    <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
      <select style={input} value={sel.ci} onChange={(e) => { setSel({ ci: +e.target.value, round: 'Q' }); setPv(null); }}>{comp.categories.map((c, i) => <option key={c.id} value={i}>{c.name}</option>)}</select>
      {rounds.map((r) => <button key={r} style={btn(sel.round === r ? '#C0392B' : '#F0E4E4', sel.round === r ? '#fff' : '#555')} onClick={() => { setSel({ ...sel, round: r }); setPv(null); }}>{RN[r]}{cat.rounds[r].finished ? ' ✔' : ''}</button>)}
    </div>
    <div style={card}>
      <b>排名</b>{rc?.finished && <span style={{ marginLeft: 8, color: '#2D7D46' }}>已結束</span>}{rc?.finished && comp.status !== 'ended' && <button style={{ ...btn('#854F0B'), height: 28, marginLeft: 10, fontSize: 12 }} onClick={() => { if (window.confirm('重新開啟這一輪？\n已晉級到下一輪的名單不會自動改動；重新開啟後可修改成績，再重新結束，或用「重新計算排名」更新下一輪名單。')) run(() => A.reopenRound(id, cat.id, sel.round), '已重新開啟此輪次'); }}>重新開啟此輪次</button>}
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 300, fontSize: 13, marginTop: 8, borderCollapse: 'collapse' }}>
        <thead><tr style={{ textAlign: 'left', color: '#888', whiteSpace: 'nowrap' }}><th style={{ paddingRight: 8 }}>名次</th><th style={{ paddingRight: 8 }}>背號</th><th style={{ paddingRight: 8 }}>姓名</th><th style={{ paddingRight: 8 }}>分數</th><th style={{ paddingRight: 8 }}>嘗試</th><th>晉級</th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id} style={{ borderTop: '0.5px solid #F0E4E4', height: 30 }}><td>{d.honorary ? '榮' : d.score > 0 ? d.rank : '—'}</td><td>{d.bib}</td><td>{d.name}</td><td>{d.score}</td><td>{d.attempts}</td><td>{d.adv ? '✔' : ''}</td></tr>)}</tbody>
      </table></div>
      {!rows.length && <div style={{ color: '#999', padding: 10 }}>此組別未啟用或沒有選手</div>}
    </div>
    {rc?.enabled && !rc.finished && !comp.teamMode?.enabled && <div style={card}>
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
      <b>重新計算排名</b><span style={{ fontSize: 12, color: '#888', marginLeft: 8 }}>已結束的輪次，成績更正或名單有變後使用；決賽不處理</span>
      <div style={{ margin: '8px 0' }}><button style={btn('#2D7D46')} onClick={() => run(async () => { const r = await A.previewRecalc(id); setRc(r.data); }, '已預覽（尚未寫入）')}>預覽變動</button></div>
      {recalcPv && (recalcPv.steps.length === 0 || recalcPv.changeCount === 0
        ? <div style={{ fontSize: 13, color: '#2D7D46' }}>目前沒有需要調整的名單（晉級名單與下一輪一致）{recalcPv.orderChanged ? '；出場序會依最新排名重排' : ''}</div>
        : <div style={{ fontSize: 13 }}>
          {recalcPv.steps.filter((x) => x.adds.length || x.removes.length).map((x, i) => <div key={i} style={{ padding: '4px 0', borderTop: i ? '0.5px solid #F0E4E4' : 'none' }}>
            <b>{x.categoryName} {RN[x.round]} → {RN[x.nextRound]}</b>（晉級 {x.advancerCount} 人）
            {x.adds.length > 0 && <div style={{ color: '#2D7D46' }}>＋補進：{x.adds.map((n) => `${n.bib || ''} ${n.name}`.trim()).join('、')}</div>}
            {x.removes.length > 0 && <div style={{ color: '#A32D2D' }}>－移出（不再晉級且沒有成績）：{x.removes.map((n) => `${n.bib || ''} ${n.name}`.trim()).join('、')}</div>}</div>)}
          <div style={{ color: '#888', margin: '6px 0' }}>已有分數或嘗試紀錄的選手一律保留；下一輪出場序會依最新排名重排。</div></div>)}
      {recalcPv && <button style={{ ...btn(), marginTop: 6 }} onClick={() => { if (window.confirm('確認依目前成績重新計算並更新下一輪名單與出場序？')) run(async () => { const r = await A.recalcRanks(id); setRc(null); return r; }, '已重新計算'); }}>✓ 確認重新計算</button>}
    </div>
    <div style={card}>
      <b>匯出 Excel</b>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
        <button style={btn('#555')} onClick={() => dl('results', {}, '成績')}>⬇ 全部成績</button>
        <button style={btn('#555')} onClick={() => dl('order', {}, '出場序')}>⬇ 全部出場序</button>
        <button style={btn('#555')} disabled={!cat || sel.round === 'F' && !cat.rounds.F?.enabled} onClick={() => dl('order-one', { cat: cat.id, round: sel.round }, `${cat.name}${RN[sel.round]}_出場序`)}>⬇ 目前組別與輪次的出場序</button></div>
    </div>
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


// ── 成績更正／代輸入（賽事日裁判手機沒電等備案；必填原因、寫稽核）──
function CorrectTab({ id, comp, athletes, results, reload, say }) {
  const [ci, setCi] = useState(0); const [round, setRound] = useState('Q'); const [aid, setAid] = useState(''); const [route, setRoute] = useState(0);
  const [loc, setLoc] = useState(null); const [reason, setReason] = useState(''); const [raw, setRaw] = useState('');
  const cat = comp.categories[ci]; const rc = cat?.rounds?.[round]; const mode = rc?.mode;
  const rounds = ['Q', 'S', 'F'].filter((r) => cat?.rounds?.[r]?.enabled && cat.rounds[r].mode !== 'teamfinal');
  const list = athletes.filter((a) => a.categoryId === cat?.id && a.participation?.[round]).sort((a, b) => (a.participation[round].order || 0) - (b.participation[round].order || 0));
  const cur = results[round]?.routes?.[route]?.[aid];
  useEffect(() => {
    if (!mode) return;
    if (mode === 'ifsc') setLoc(initLocal(cur)); else if (mode === 'rumble') setLoc({ fails: cur?.fails || 0, completed: !!cur?.completed }); else setRaw(Array.isArray(cur) ? cur.join(',') : '');
  }, [mode, aid, route, round, ci, cur]);
  const run = async (payload) => {
    if (!reason.trim()) { say('請填寫更正原因', true); return; }
    try { await A.correctCompResult(id, round, { categoryId: cat.id, routeIndex: route, athleteId: aid, payload, reason }); say(payload === null ? '已清除這一格' : '已更正'); setReason(''); await reload(); } catch (e) { say(err(e), true); }
  };
  const b = (on, c = '#C0392B') => ({ ...btn(on ? c : '#F0E4E4', on ? '#fff' : '#555') });
  return <div style={card}>
    <b>成績更正／代輸入</b>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
      <select style={input} value={ci} onChange={(e) => { setCi(+e.target.value); setRound('Q'); setAid(''); }}>{comp.categories.map((c, i) => <option key={c.id} value={i}>{c.name}</option>)}</select>
      <select style={input} value={round} onChange={(e) => { setRound(e.target.value); setAid(''); }}>{rounds.map((r) => <option key={r} value={r}>{RN[r]}</option>)}</select>
      <select style={input} value={aid} onChange={(e) => setAid(e.target.value)}><option value="">選擇選手</option>{list.map((a) => <option key={a.id} value={a.id}>{a.bib} {a.name}</option>)}</select>
      <select style={input} value={route} onChange={(e) => setRoute(+e.target.value)}>{(rc?.routes || []).map((r, i) => <option key={i} value={i}>{r.name || `B${i + 1}`}</option>)}</select>
    </div>
    {aid && mode === 'ifsc' && loc && <>
      <div style={{ display: 'flex', gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>
        <button style={b(loc.zone, '#2D7D46')} onClick={() => setLoc(toggleZone(loc))}>Zone</button><button style={b(loc.top)} onClick={() => setLoc(toggleTop(loc))}>Top</button>
        <button style={b(loc.tried, '#854F0B')} disabled={loc.top || loc.zone} onClick={() => setLoc(toggleTried(loc))}>已嘗試</button></div>
      <div style={{ fontSize: 13, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        {!loc.top && <span>失敗 <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustFails(loc, -1))}>−</button> <b>{loc.fails}</b> <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustFails(loc, 1))}>＋</button></span>}
        {loc.zone && <span>Zone 嘗試 <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustAttempts(loc, 'zone', -1))}>−</button> <b>{loc.zoneAttempts}</b> <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustAttempts(loc, 'zone', 1))}>＋</button></span>}
        {loc.top && <span>Top 嘗試 <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustAttempts(loc, 'top', -1))}>−</button> <b>{loc.topAttempts}</b> <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc(adjustAttempts(loc, 'top', 1))}>＋</button></span>}
        <span style={{ color: '#666' }}>得分 {previewScore(loc).toFixed(1)}</span></div></>}
    {aid && mode === 'rumble' && loc && <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13 }}><button style={b(loc.completed, '#2D7D46')} onClick={() => setLoc({ ...loc, completed: !loc.completed })}>完攀</button>失敗 <button style={btn('#F0E4E4', '#555')} onClick={() => setLoc({ ...loc, fails: Math.max(0, loc.fails - 1) })}>−</button><b>{loc.fails}</b><button style={btn('#F0E4E4', '#555')} onClick={() => setLoc({ ...loc, fails: loc.fails + 1 })}>＋</button></div>}
    {aid && mode === 'spider' && <div style={{ fontSize: 13 }}>每次嘗試得分（逗號分隔，例：0,20,10）<input style={{ ...input, width: 220, marginLeft: 8 }} value={raw} onChange={(e) => setRaw(e.target.value)} /></div>}
    {aid && <>
      <div style={{ fontSize: 12, color: '#888', margin: '8px 0' }}>目前登記：{cur === undefined ? '（無）' : JSON.stringify(cur)}</div>
      <input style={{ ...input, width: '100%', boxSizing: 'border-box' }} placeholder="更正原因（必填，會寫入稽核紀錄）" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button style={btn()} onClick={() => run(mode === 'ifsc' ? toStored(loc) : mode === 'rumble' ? { fails: loc.fails, completed: loc.completed } : raw.split(',').map((x) => x.trim()).filter((x) => x !== '').map(Number))}>儲存更正</button>
        <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => { if (window.confirm('確定清除這一格成績？')) run(null); }}>清除此格</button></div></>}
  </div>;
}

// ── 賽事管理員、流程表、相簿 ──
function MoreTab({ id, comp, reload, say }) {
  const [staff, setStaff] = useState(null); const [sel, setSel] = useState(() => new Set((comp.managers || []).map((m) => m.staffId)));
  const [events, setEvents] = useState(() => JSON.parse(JSON.stringify(comp.scheduleEvents || []))); const [albums, setAlbums] = useState(() => JSON.parse(JSON.stringify(comp.photoAlbums || [])));
  useEffect(() => { getStaffList().then((r) => setStaff((r.data.staffList || []).filter((s) => s.isActive !== false))).catch(() => setStaff([])); }, []);
  const run = async (fn, ok) => { try { await fn(); say(ok); await reload(); } catch (e) { say(err(e), true); } };
  const setE = (i, p) => setEvents((es) => es.map((e, j) => (j === i ? { ...e, ...p } : e))); const setAl = (i, p) => setAlbums((as) => as.map((a, j) => (j === i ? { ...a, ...p } : a)));
  return <>
    <div style={card}><b>賽事管理員（可管理這場賽事的員工）</b>
      <div style={{ fontSize: 12, color: '#888', margin: '4px 0 8px' }}>總管理者與館長不需指派就能管理所有賽事；只有總管理者／館長可以修改這份名單。</div>
      {!staff ? '載入員工中…' : <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 4 }}>{staff.map((s) => <label key={s.id} style={{ fontSize: 13 }}><input type="checkbox" checked={sel.has(s.id)} onChange={(e) => setSel((x) => { const n = new Set(x); e.target.checked ? n.add(s.id) : n.delete(s.id); return n; })} /> {s.name}</label>)}</div>}
      <button style={{ ...btn(), marginTop: 10 }} onClick={() => run(() => A.setCompManagers(id, [...sel]), '管理員名單已儲存')}>儲存管理員</button></div>
    <div style={card}><b>現場流程表（全場活動：技術會議、頒獎…）</b>
      {events.map((e, i) => <div key={i} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0', alignItems: 'center' }}>
        <input style={{ ...input, width: 160 }} placeholder="標題" value={e.title} onChange={(x) => setE(i, { title: x.target.value })} />
        <input style={input} type="date" value={e.date || ''} onChange={(x) => setE(i, { date: x.target.value })} />
        <input style={{ ...input, width: 100 }} type="time" value={e.start || ''} onChange={(x) => setE(i, { start: x.target.value })} />～<input style={{ ...input, width: 100 }} type="time" value={e.end || ''} onChange={(x) => setE(i, { end: x.target.value })} />
        <input style={{ ...input, width: 180 }} placeholder="備註" value={e.note || ''} onChange={(x) => setE(i, { note: x.target.value })} />
        <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => setEvents((es) => es.filter((_, j) => j !== i))}>✕</button></div>)}
      <div style={{ display: 'flex', gap: 8 }}><button style={btn('#F0E4E4', '#555')} onClick={() => setEvents((es) => [...es, { title: '', date: comp.meta?.date || '', start: '', end: '', note: '' }])}>＋ 新增活動</button><button style={btn()} onClick={() => run(() => A.saveCompScheduleEvents(id, events), '流程表已儲存')}>儲存流程表</button></div></div>
    <div style={card}><b>賽事照片相簿（賽事結束後仍可編輯）</b>
      {albums.map((a, i) => <div key={i} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
        <input style={{ ...input, width: 160 }} placeholder="名稱（例：決賽照片）" value={a.name} onChange={(x) => setAl(i, { name: x.target.value })} />
        <input style={{ ...input, flex: 1, minWidth: 220 }} placeholder="https:// 相簿連結" value={a.url} onChange={(x) => setAl(i, { url: x.target.value })} />
        <button style={btn('#FCEBEB', '#A32D2D')} onClick={() => setAlbums((as) => as.filter((_, j) => j !== i))}>✕</button></div>)}
      <div style={{ display: 'flex', gap: 8 }}><button style={btn('#F0E4E4', '#555')} onClick={() => setAlbums((as) => [...as, { name: '', url: '' }])}>＋ 新增相簿</button><button style={btn()} onClick={() => run(() => A.saveCompPhotos(id, albums), '相簿已儲存')}>儲存相簿</button></div></div>
  </>;
}


// ── 雙人隊賽制：參數、決賽輪範本、隊伍、決賽事件更正、隊伍排名 ──
const TYPE_ZH = { fail: '失敗', zone: 'ZONE', top: 'TOP' };
function TeamsTab({ id, comp, athletes, teams, teamEvents, reload, say }) {
  const tm = { enabled: false, femaleBonus: 1.5, qualifiers: 6, top: 25, zone: 10, penalty: 0.1, ...(comp.teamMode || {}) };
  const [mode, setMode] = useState(tm); const [rows, setRows] = useState(() => (teams || []).map((t) => ({ ...t })));
  useEffect(() => { setRows((teams || []).map((t) => ({ ...t }))); }, [teams]);
  useEffect(() => { setMode({ ...tm }); }, [comp.teamMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn, ok) => { try { await fn(); say(ok); await reload(); } catch (e) { say(err(e), true); } };
  const byId = useMemo(() => new Map(athletes.map((a) => [a.id, a])), [athletes]);
  const nm = (aid) => { const a = byId.get(aid); return a ? `${a.bib ? '#' + a.bib + ' ' : ''}${a.name}${a.regTeamName ? `（報名隊名：${a.regTeamName}）` : ''}` : aid; };
  const used = new Set(rows.flatMap((t) => t.members));
  const free = athletes.filter((a) => !used.has(a.id) && a.participation?.Q);
  const [pa, setPa] = useState(''); const [pb, setPb] = useState('');
  const addTeam = () => { if (!pa || !pb || pa === pb) return say('請選兩位不同的選手', true); const ra = byId.get(pa)?.regTeamName, rb = byId.get(pb)?.regTeamName; setRows((rs) => [...rs, { id: undefined, name: (ra && ra === rb) ? ra : `${byId.get(pa)?.name}＋${byId.get(pb)?.name}`, members: [pa, pb] }]); setPa(''); setPb(''); };
  const finalRc = (() => { for (const c of comp.categories) for (const r of ['Q', 'S', 'F']) if (c.rounds?.[r]?.enabled && c.rounds[r].mode === 'teamfinal') return { c, r, rc: c.rounds[r] }; return null; })();
  const makeFinal = () => run(async () => {
    const cats = JSON.parse(JSON.stringify(comp.categories)); const c = cats[0];
    c.rounds.F = { ...(c.rounds.F || {}), enabled: true, mode: 'teamfinal', routes: ['A', 'B', 'I', 'J', 'H', 'K'].map((name) => ({ name })), quota: 0,
      finalRounds: [{ id: 'R1', name: '第一回合', routes: [0, 1] }, { id: 'R2', name: '第二回合', routes: [2, 3] }, { id: 'R3', name: '第三回合', routes: [4, 5] }] };
    await A.saveCompCategories(id, cats);
  }, '已建立決賽輪（3 回合：A/B、I/J、H/K）');
  // 決賽事件：補登與作廢
  const [ev, setEv] = useState({ athleteId: '', routeIndex: 0, type: 'fail', reason: '' });
  const finalMembers = finalRc ? athletes.filter((a) => a.participation?.[finalRc.r]) : [];
  const evs = (teamEvents || []).slice().sort((a, b) => b.t - a.t).slice(0, 60);
  return <>
    <div style={card}>
      <b>賽制參數</b>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13, margin: '10px 0' }}>
        <label><input type="checkbox" checked={!!mode.enabled} onChange={(e) => setMode({ ...mode, enabled: e.target.checked })} /> 啟用雙人隊賽制</label>
        女子加成 <input style={{ ...input, width: 60 }} type="number" step="0.1" value={mode.femaleBonus} onChange={(e) => setMode({ ...mode, femaleBonus: +e.target.value })} />
        晉級隊數 <input style={{ ...input, width: 60 }} type="number" value={mode.qualifiers} onChange={(e) => setMode({ ...mode, qualifiers: +e.target.value })} />
        TOP <input style={{ ...input, width: 60 }} type="number" value={mode.top} onChange={(e) => setMode({ ...mode, top: +e.target.value })} />
        ZONE <input style={{ ...input, width: 60 }} type="number" value={mode.zone} onChange={(e) => setMode({ ...mode, zone: +e.target.value })} />
        每次失敗扣 <input style={{ ...input, width: 60 }} type="number" step="0.1" value={mode.penalty} onChange={(e) => setMode({ ...mode, penalty: +e.target.value })} />
        <button style={btn()} onClick={() => run(() => A.saveTeamMode(id, mode), '賽制參數已儲存')}>儲存</button></div>
      <div style={{ fontSize: 12, color: '#888', lineHeight: 1.7 }}>初賽沿用「Rumble」輪次（每條路線總分由完攀者平分）；決賽用「雙人隊決賽」輪次。決賽輪：{finalRc ? <>已設定（{finalRc.rc.routes.length} 條路線、{(finalRc.rc.finalRounds || []).length} 個回合）</> : <>尚未設定　<button style={btn('#F0E4E4', '#555')} onClick={makeFinal}>一鍵建立預設決賽輪（A/B、I/J、H/K）</button></>}。路線與回合可在「設定與組別」調整。</div>
    </div>
    <div style={card}>
      <b>隊伍（{rows.length} 隊）</b>
      <div style={{ fontSize: 12, color: '#888', margin: '4px 0 8px' }}>每隊 2 人。尚未編隊的資格賽選手：{free.length ? free.map((a) => nm(a.id)).join('、') : '無'}</div>
      {rows.map((t, i) => <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '4px 0', fontSize: 13 }}>
        <input style={{ ...input, width: 200 }} value={t.name} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
        <span>{t.members.map(nm).join('　')}</span>
        <button style={btn('#F0E4E4', '#A32D2D')} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>解散</button></div>)}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
        <select style={input} value={pa} onChange={(e) => setPa(e.target.value)}><option value="">選手 1</option>{free.map((a) => <option key={a.id} value={a.id}>{nm(a.id)}</option>)}</select>
        <select style={input} value={pb} onChange={(e) => setPb(e.target.value)}><option value="">選手 2</option>{free.filter((a) => a.id !== pa).map((a) => <option key={a.id} value={a.id}>{nm(a.id)}</option>)}</select>
        <button style={btn('#2D7D46')} onClick={addTeam}>＋ 組成一隊</button>
        <button style={btn()} onClick={() => run(() => A.saveCompTeams(id, rows.map((t) => ({ id: t.id, name: t.name, members: t.members }))), '隊伍已儲存')}>儲存隊伍</button></div>
    </div>
    <TeamStandings id={id} comp={comp} say={say} />
    {finalRc && <div style={card}>
      <b>決賽事件更正</b>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0', fontSize: 13 }}>
        <select style={input} value={ev.athleteId} onChange={(e) => setEv({ ...ev, athleteId: e.target.value })}><option value="">選手</option>{finalMembers.map((a) => <option key={a.id} value={a.id}>{nm(a.id)}</option>)}</select>
        <select style={input} value={ev.routeIndex} onChange={(e) => setEv({ ...ev, routeIndex: +e.target.value })}>{finalRc.rc.routes.map((r, i) => <option key={i} value={i}>{r.name || `路線${i + 1}`}</option>)}</select>
        <select style={input} value={ev.type} onChange={(e) => setEv({ ...ev, type: e.target.value })}>{Object.entries(TYPE_ZH).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input style={{ ...input, width: 180 }} placeholder="原因（必填）" value={ev.reason} onChange={(e) => setEv({ ...ev, reason: e.target.value })} />
        <button style={btn()} onClick={() => run(() => A.addTeamEvent(id, ev), '已補登')}>補登一筆</button></div>
      <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>最近 60 筆（新→舊）。補登的事件排在時間軸「現在」，若要改順序請先作廢再依序補登。</div>
      {evs.map((e) => <div key={e.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, padding: '3px 0', opacity: e.voided ? 0.4 : 1, textDecoration: e.voided ? 'line-through' : 'none' }}>
        <span style={{ width: 70 }}>{new Date(e.t).toLocaleTimeString('zh-TW', { hour12: false })}</span><span style={{ width: 150 }}>{nm(e.athleteId)}</span>
        <span style={{ width: 70 }}>{finalRc.rc.routes[e.routeIndex]?.name || e.routeIndex}</span><b style={{ width: 54 }}>{TYPE_ZH[e.type]}</b><span style={{ color: '#888' }}>{e.seatLabel || ''}</span>
        {!e.voided && <button style={btn('#F0E4E4', '#A32D2D')} onClick={() => { const reason = window.prompt('作廢原因（必填）'); if (reason) run(() => A.voidTeamEvent(id, e.id, reason), '已作廢'); }}>作廢</button>}</div>)}
      {!evs.length && <div style={{ color: '#999', fontSize: 12 }}>尚無決賽事件</div>}
    </div>}
  </>;
}

function TeamStandings({ id, comp, say }) {
  const [st, setSt] = useState(null);
  const load = async () => { try { setSt((await A.getTeamStandings(id)).data); } catch (e) { say(err(e), true); } };
  useEffect(() => { load(); }, [id]); // eslint-disable-line
  const f1 = (x) => Math.round(x * 10) / 10;
  const Table = ({ title, rows, showRounds }) => <div style={{ marginBottom: 10 }}><div style={{ fontWeight: 600, fontSize: 13, margin: '6px 0' }}>{title}</div>
    {rows.map((r) => <div key={r.teamId} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0', borderTop: '1px solid #f3e9e9' }}><b style={{ width: 28 }}>{r.rank}</b>
      <span style={{ flex: 1 }}>{r.name}</span><span style={{ color: '#888', fontSize: 12 }}>{showRounds ? r.rounds.map((x) => f1(x.score)).join(' / ') + '　' : ''}嘗試 {r.attempts}</span><b style={{ width: 70, textAlign: 'right' }}>{f1(r.score)}</b></div>)}</div>;
  return <div style={card}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><b>隊伍排名（即時）</b><button style={btn('#F0E4E4', '#555')} onClick={load}>重新整理</button></div>
    {!st ? <div style={{ color: '#999', fontSize: 13 }}>載入中…</div> : <>
      {st.unassigned?.length > 0 && <div style={{ fontSize: 12, color: '#A32D2D', margin: '6px 0' }}>⚠ 尚未編隊：{st.unassigned.map((a) => a.name).join('、')}</div>}
      {st.final.length > 0 && <Table title="決賽" rows={st.final} showRounds />}
      <Table title="初賽" rows={st.prelim} />
      {!st.prelim.length && <div style={{ color: '#999', fontSize: 13 }}>尚無隊伍或成績</div>}</>}</div>;
}

export default function CompScoringPage() {
  const [sp] = useSearchParams(); const id = sp.get('comp');
  const [data, setData] = useState(null); const [msg, setMsg] = useState(null); const [tab, setTab] = useState('results');
  const say = useCallback((text, bad) => { setMsg({ text, bad }); setTimeout(() => setMsg(null), 6000); }, []);
  const reload = useCallback(async () => { try { setData((await A.getCompOverview(id)).data); } catch (e) { say(err(e), true); } }, [id, say]);
  useEffect(() => { if (id) reload(); }, [id, reload]);
  if (!id) return <CompPicker />;
  if (!data) return <div style={{ padding: 20 }}>載入中…{msg && <div style={{ color: '#A32D2D' }}>{msg.text}</div>}</div>;
  const { competition: comp, athletes, results } = data; const teamsData = data.teams || []; const teamEventsData = data.teamEvents || [];
  return <div style={{ maxWidth: 980, margin: '0 auto', padding: 16 }}>
    <h2 style={{ margin: '0 0 4px', color: '#1a1a1a' }}>{comp.meta?.name || '賽事'}（新版計分管理）</h2>
    <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>狀態：{comp.status}　計分：{comp.scoringOpen ? '正式計分中' : comp.practiceOpen ? '演練中' : '關閉'}　選手 {athletes.length} 位</div>
    {msg && <div style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 10, background: msg.bad ? '#FCEBEB' : '#E6F4EB', color: msg.bad ? '#A32D2D' : '#2D7D46', fontSize: 13 }}>{msg.text}</div>}
    <Tabs tab={tab} setTab={setTab} list={[['results', '成績與結賽'], ['correct', '成績更正'], ['athletes', '選手'], ['teams', '雙人隊'], ['seats', '裁判席位'], ['settings', '設定與組別'], ['more', '管理員・流程表・相簿']]} />
    {tab === 'settings' && <SettingsTab id={id} comp={comp} reload={reload} say={say} />}
    {tab === 'athletes' && <AthletesTab id={id} comp={comp} athletes={athletes} reload={reload} say={say} />}
    {tab === 'teams' && <TeamsTab id={id} comp={comp} athletes={athletes} teams={teamsData} teamEvents={teamEventsData} reload={reload} say={say} />}
    {tab === 'seats' && <SeatsTab id={id} comp={comp} reload={reload} say={say} />}
    {tab === 'correct' && <CorrectTab id={id} comp={comp} athletes={athletes} results={results} reload={reload} say={say} />}
    {tab === 'more' && <MoreTab id={id} comp={comp} reload={reload} say={say} />}
    {tab === 'results' && <ResultsTab id={id} comp={comp} athletes={athletes} results={results} reload={reload} say={say} />}
  </div>;
}
