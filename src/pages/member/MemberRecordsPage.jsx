import { useState, useEffect } from 'react';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { memberClient } from '../../api/client';
import dayjs from 'dayjs';
import { entryTypeLabel, entryLabelOf } from '../../utils/entryLabel';
import { gymPrefix } from '../../utils/gymLabel';
import { tc } from '../../utils/courseNameI18n';
import { tp } from '../../utils/passNameI18n';

const TABS = [
  { key:'checkins',    icon:'🚪', label:'入場紀錄' },
  { key:'passes',      icon:'🎫', label:'定期票' },
  { key:'courses',     icon:'📚', label:'課程' },
  { key:'adjustments', icon:'📋', label:'退費/請假' },
  { key:'competitions',icon:'🏆', label:'比賽' },
  { key:'installments',icon:'💳', label:'分期付款' },
]; // label 顯示時走 t() 查字典（見下方 TABS.map），此處保留中文原字串當 key

const PAY_METHODS = [
  { key:'cash',      label:'現金' },
  { key:'transfer',  label:'轉帳' },
  { key:'linepay',   label:'LinePay' },
  { key:'jkopay',    label:'街口支付' },
  { key:'taiwanpay', label:'台灣Pay' },
];

export default function MemberRecordsPage() {
  const { member } = useMember();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState('checkins');
  const [records, setRecords] = useState(null);
  const [loading, setLoading] = useState(true);
  const [people, setPeople] = useState([]);       // 家庭成員（本人＋子女）
  const [viewId, setViewId] = useState(null);      // 目前檢視對象
  const [expandedYears, setExpandedYears] = useState({});   // 入場：超過三個月的年度展開狀態
  const [expandedCourses, setExpandedCourses] = useState({}); // 課程：梯次展開狀態
  const [reportModal, setReportModal] = useState(null); // 分期回報 modal：{ planId, seq, amount, itemName }
  const [reportMethod, setReportMethod] = useState('transfer');
  const [reportNote, setReportNote] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportMsg, setReportMsg] = useState('');
  const [toast, setToast] = useState('');

  // 載入家庭成員（本人＋子女）供下拉選單
  useEffect(() => {
    if (!member?.id) return;
    setViewId(member.id);
    memberClient.get('/members/my/children')
      .then(r => {
        const children = (r.data.children || r.data || []).map(c => ({ id: c.id, name: c.name, isSelf: false }));
        setPeople([{ id: member.id, name: member.name || t('本人'), isSelf: true }, ...children]);
      })
      .catch(() => setPeople([{ id: member.id, name: member.name || t('本人'), isSelf: true }]));
  }, [member?.id]);

  useEffect(() => {
    if (!viewId) return;
    setLoading(true);
    setExpandedYears({}); setExpandedCourses({});
    Promise.allSettled([
      memberClient.get('/checkin/history', { params: { memberId: viewId, limit: 2000 } }),
      memberClient.get(`/passes/member/${viewId}`),
      memberClient.get(`/courses/member/${viewId}/enrollments`),
      memberClient.get(`/course-adjustments/member/${viewId}`),
      memberClient.get(`/competitions/registrations/member/${viewId}`),
      memberClient.get(`/installments/member/${viewId}`),
    ]).then(([checkins, passes, courses, adjustments, comps, installments]) => {
      setRecords({
        checkins: checkins.status==='fulfilled' ? checkins.value.data.checkIns || checkins.value.data || [] : [],
        passes: passes.status==='fulfilled' ? passes.value.data.passes || [] : [],
        courses: courses.status==='fulfilled' ? courses.value.data.enrollments || [] : [],
        adjustments: adjustments.status==='fulfilled' ? adjustments.value.data.requests || [] : [],
        competitions: comps.status==='fulfilled' ? comps.value.data.registrations || [] : [],
        installments: installments.status==='fulfilled' ? installments.value.data.plans || [] : [],
      });
    }).finally(() => setLoading(false));
  }, [viewId]);

  const reloadInstallments = () => {
    if (!viewId) return;
    memberClient.get(`/installments/member/${viewId}`)
      .then(r => setRecords(v => ({ ...v, installments: r.data.plans || [] })))
      .catch(() => {});
  };

  const openReportModal = (planId, seq, amount, itemName) => {
    setReportModal({ planId, seq, amount, itemName });
    setReportMethod('transfer'); setReportNote(''); setReportMsg('');
  };

  const submitReport = async () => {
    if (!reportModal) return;
    setReportBusy(true); setReportMsg('');
    try {
      await memberClient.post(`/installments/${reportModal.planId}/${reportModal.seq}/report-payment`, {
        paymentMethod: reportMethod, note: reportNote.trim(),
      });
      setReportModal(null);
      reloadInstallments();
      setToast(t('已通知館方核對，請等候確認收款'));
      setTimeout(()=>setToast(''), 4000);
    } catch (e) {
      setReportMsg(e.response?.data?.message || t('回報失敗，請重試'));
    } finally { setReportBusy(false); }
  };

  const NavBar = () => <MemberBottomNav navigate={navigate} />;

  return (
    <div style={{ minHeight:'100vh', background:'#FBF5F5', paddingBottom:80 }}>
      <div style={{ background:'#8B1A1A', padding:'16px 20px 14px', color:'#fff', display:'flex', alignItems:'center', gap:12 }}>
        <button onClick={()=>navigate('/member/profile')} style={{ background:'none', border:'none', color:'#fff', fontSize:20, cursor:'pointer', padding:0 }}>‹</button>
        <div style={{ fontSize:18, fontWeight:700 }}>📋 {t('我的紀錄')}</div>
      </div>

      {/* 家庭成員下拉（有子女才顯示） */}
      {people.length > 1 && (
        <div style={{ background:'#fff', borderBottom:'0.5px solid #E8D5D5', padding:'10px 16px', display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:12, color:'#666', flexShrink:0 }}>{t('檢視對象')}</span>
          <select value={viewId || ''} onChange={e => setViewId(e.target.value)}
            style={{ flex:1, padding:'8px 10px', borderRadius:8, border:'0.5px solid #D9C4C4', background:'#FBF5F5', fontSize:13, color:'#333' }}>
            {people.map(p => (
              <option key={p.id} value={p.id}>{p.isSelf ? p.name : `👦 ${p.name}`}</option>
            ))}
          </select>
        </div>
      )}

      {/* Tab */}
      <div style={{ background:'#fff', borderBottom:'0.5px solid #E8D5D5', display:'flex', overflowX:'auto', gap:0, padding:'0 12px' }}>
        {TABS.map(tabDef => {
          const active = tab===tabDef.key;
          const count = tabDef.key === 'courses'
            ? courseGroups(records?.courses || []).length
            : (records?.[tabDef.key]?.length || 0);
          return (
            <button key={tabDef.key} onClick={()=>setTab(tabDef.key)}
              style={{ flexShrink:0, display:'flex', flexDirection:'column', alignItems:'center', gap:2, padding:'10px 16px', border:'none', borderBottom:active?'2.5px solid #8B1A1A':'2.5px solid transparent', background:'none', color:active?'#8B1A1A':'#666', fontSize:11, fontWeight:active?700:400, cursor:'pointer' }}>
              <span style={{ fontSize:16 }}>{tabDef.icon}</span>
              <span>{t(tabDef.label)}{count>0?` (${count})`:''}</span>
            </button>
          );
        })}
      </div>

      <div style={{ padding:'12px 16px' }}>
        {loading && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('載入中…')}</div>}

        {!loading && tab==='checkins' && (() => {
          const all = records?.checkins || [];
          if (!all.length) return <Empty text={t('無入場紀錄')}/>;
          const cutoff = dayjs().subtract(3, 'month');
          const recent = [], older = [];
          all.forEach(c => { (checkinDay(c) && checkinDay(c).isBefore(cutoff) ? older : recent).push(c); });
          // 更早的依年分組（年新→舊），點入後依季列出
          const byYear = {};
          older.forEach(c => { const d = checkinDay(c); const y = d ? d.year() : '其他'; (byYear[y] = byYear[y] || []).push(c); });
          const years = Object.keys(byYear).sort((a, b) => String(b).localeCompare(String(a)));
          return (
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {recent.map((c,i) => <CheckinRow key={'r'+i} c={c} card/>)}
              {!recent.length && <div style={{ textAlign:'center', color:'#999', fontSize:12, padding:'8px 0' }}>{t('近三個月無入場紀錄')}</div>}
              {years.length > 0 && <div style={{ fontSize:11, color:'#999', margin:'8px 2px 0', letterSpacing:1 }}>{t('—— 三個月以前 ——')}</div>}
              {years.map(y => {
                const list = byYear[y];
                const open = !!expandedYears[y];
                // 依季分組（第4季→第1季，季內維持時間新→舊）
                const byQ = {};
                list.forEach(c => { const d = checkinDay(c); const q = d ? Math.floor(d.month() / 3) + 1 : 1; (byQ[q] = byQ[q] || []).push(c); });
                const qs = Object.keys(byQ).map(Number).sort((a, b) => b - a);
                return (
                  <div key={y} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                    <div onClick={() => setExpandedYears(v => ({ ...v, [y]: !v[y] }))}
                      style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'12px 14px', cursor:'pointer' }}>
                      <div style={{ fontSize:14, fontWeight:600, color:'#333' }}>{tt(`${y} 年`, `${y}`, `${y}年`)}</div>
                      <div style={{ fontSize:12, color:'#999' }}>{tt(`${list.filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length} 次入場`, `${list.filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length} check-ins`, `${list.filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length}回入場`)} {open ? '▲' : '▼'}</div>
                    </div>
                    {open && qs.map(q => (
                      <div key={q} style={{ borderTop:'0.5px solid #F0E4E4' }}>
                        <div style={{ fontSize:11, fontWeight:600, color:'#8B1A1A', padding:'8px 14px 4px', background:'#FBF5F5' }}>
                          {tt(`第 ${q} 季（${q*3-2}–${q*3} 月）· ${byQ[q].filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length} 次`,
                              `Q${q} (${q*3-2}–${q*3}) · ${byQ[q].filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length}`,
                              `第${q}四半期（${q*3-2}〜${q*3}月）· ${byQ[q].filter(c => !(c.isCancelled === true || c.status === 'cancelled')).length}回`)}
                        </div>
                        {byQ[q].map((c,i) => <CheckinRow key={i} c={c}/>)}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {!loading && tab==='passes' && (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {!records?.passes?.length && <Empty text={t('無定期票紀錄')}/>}
            {(records?.passes||[]).map((p,i) => (
              <Card key={i}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <div style={{ fontSize:13, fontWeight:500 }}>{tp(p.passTypeName||p.passType)}</div>
                  <StatusBadge status={p.status} labels={{ active:t('使用中'), expired:t('已到期') }}/>
                </div>
                <div style={{ fontSize:11, color:'#999', marginTop:4 }}>{p.startDate} ～ {p.endDate}</div>
              </Card>
            ))}
          </div>
        )}

        {!loading && tab==='courses' && (() => {
          const groups = courseGroups(records?.courses || []);
          if (!groups.length) return <Empty text={t('無課程報名紀錄')}/>;
          return (
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {groups.map(g => {
                const open = !!expandedCourses[g.key];
                return (
                  <div key={g.key} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                    <div onClick={() => setExpandedCourses(v => ({ ...v, [g.key]: !v[g.key] }))}
                      style={{ padding:'12px 14px', cursor:'pointer' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                        <div style={{ fontSize:13, fontWeight:600, color:'#333' }}>
                          {gymPrefix(g.gymId)}{tc(g.courseName)}{g.allMakeup ? ` 🔄 ${t('補課')}` : ''}{g.allTrial ? ` ✨ ${t('試上')}` : ''}
                        </div>
                        <div style={{ fontSize:12, color:'#999', flexShrink:0 }}>{open ? '▲' : '▼'}</div>
                      </div>
                      <div style={{ fontSize:11, color:'#999', marginTop:3 }}>
                        {g.dateFrom}{g.dateTo && g.dateTo !== g.dateFrom ? ` ～ ${g.dateTo}` : ''}
                      </div>
                      <div style={{ display:'flex', gap:6, marginTop:6, flexWrap:'wrap' }}>
                        {g.stats.confirmed > 0 && <MiniTag bg="#E6F4EB" color="#2D7D46">{tt(`${t('已報名')} ${g.stats.confirmed} 堂`, `${t('已報名')} ${g.stats.confirmed}`, `${t('已報名')} ${g.stats.confirmed}回`)}</MiniTag>}
                        {g.stats.leave > 0 && <MiniTag bg="#FAEEDA" color="#854F0B">{t('請假')} {g.stats.leave}</MiniTag>}
                        {g.stats.waitlist > 0 && <MiniTag bg="#FAEEDA" color="#854F0B">{t('候補')} {g.stats.waitlist}</MiniTag>}
                        {g.stats.cancelled > 0 && <MiniTag bg="#F0EDED" color="#999">{tt(`取消 ${g.stats.cancelled}`, `Cancelled ${g.stats.cancelled}`, `キャンセル ${g.stats.cancelled}`)}</MiniTag>}
                      </div>
                    </div>
                    {open && (
                      <div style={{ borderTop:'0.5px solid #F0E4E4' }}>
                        {g.items.map((e,i) => (
                          <div key={i} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 14px', borderTop: i>0 ? '0.5px solid #F7EFEF' : 'none' }}>
                            <div style={{ fontSize:12, color:'#333' }}>
                              {e.date} {e.startTime || ''}{e.isMakeup ? ` 🔄 ${t('補課')}` : ''}{e.isTrial ? ` ✨ ${t('試上')}` : ''}
                            </div>
                            <StatusBadge status={e.status} labels={{ confirmed:t('已報名'), leave:t('已請假'), waitlist:t('候補'), cancelled:t('已取消'), course_cancelled:t('課程已取消') }}/>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {!loading && tab==='adjustments' && (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {!records?.adjustments?.length && <Empty text={t('無退費/請假申請紀錄')}/>}
            {(records?.adjustments||[]).map((r,i) => {
              const typeLabel = r.type==='refund'?t('退費申請'):r.type==='pause'?t('暫停申請'):t('申請');
              return (
                <Card key={i}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div>
                      <div style={{ fontSize:13, fontWeight:500 }}>{tc(r.courseName||typeLabel)}</div>
                      <div style={{ fontSize:11, color:'#666', marginTop:2 }}>{typeLabel}{r.reason?` · ${r.reason}`:''}</div>
                      <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                        {r.createdAt?._seconds ? dayjs(r.createdAt._seconds*1000).format('YYYY/MM/DD') : ''}
                        {r.refundAmount ? tt(` · 退款 NT$${r.refundAmount}`, ` · Refund NT$${r.refundAmount}`, ` · 返金 NT$${r.refundAmount}`) : ''}
                      </div>
                    </div>
                    <StatusBadge status={r.status} labels={{ pending:t('待審核'), approved:t('已核准'), rejected:t('已拒絕') }}/>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {!loading && tab==='competitions' && (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {!records?.competitions?.length && <Empty text={t('無比賽報名紀錄')}/>}
            {(records?.competitions||[]).map((r,i) => (
              <Card key={i}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <div>
                    <div style={{ fontSize:13, fontWeight:500 }}>{r.competitionName}</div>
                    <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{r.divisionName} · {r.eventDate||''}</div>
                  </div>
                  <StatusBadge status={r.paymentStatus} labels={{ confirmed:t('已繳費'), pending:t('待繳費') }}/>
                </div>
                {r.result?.rank != null && (
                  <div style={{ fontSize:12, color:'#8B1A1A', fontWeight:600, marginTop:6 }}>
                    🏆 {tt(
                      `${r.result.categoryName || r.divisionName}第 ${r.result.rank} 名${r.result.participantCount ? `（共 ${r.result.participantCount} 人）` : ''}`,
                      `${r.result.categoryName || r.divisionName} Rank ${r.result.rank}${r.result.participantCount ? ` (of ${r.result.participantCount})` : ''}`,
                      `${r.result.categoryName || r.divisionName} 第${r.result.rank}位${r.result.participantCount ? `（全${r.result.participantCount}名中）` : ''}`
                    )}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}

        {!loading && tab==='installments' && (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {!records?.installments?.length && <Empty text={t('無分期付款紀錄')}/>}
            {(records?.installments||[]).map((p,i) => {
              const paidCount = (p.installments||[]).filter(x=>x.status==='paid').length;
              return (
                <Card key={i}>
                  <div style={{ fontSize:13, fontWeight:600 }}>{p.itemName}</div>
                  <div style={{ fontSize:11, color:'#999', marginTop:2, marginBottom:8 }}>
                    {tt(`總額 NT$${(p.totalAmount||0).toLocaleString()} · 已繳 ${paidCount}/${(p.installments||[]).length} 期`,
                        `Total NT$${(p.totalAmount||0).toLocaleString()} · Paid ${paidCount}/${(p.installments||[]).length}`,
                        `合計 NT$${(p.totalAmount||0).toLocaleString()} · 支払済 ${paidCount}/${(p.installments||[]).length}`)}
                  </div>
                  <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                    {(p.installments||[]).map(x => (
                      <div key={x.seq} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 10px', background: x.status==='overdue' ? '#FCEBEB' : '#FBFBFB', borderRadius:6, gap:8 }}>
                        <div style={{ fontSize:12, flex:1 }}>
                          {tt(`第 ${x.seq} 期 · NT$${(x.amount||0).toLocaleString()} · 到期 ${x.dueDate}`,
                              `#${x.seq} · NT$${(x.amount||0).toLocaleString()} · Due ${x.dueDate}`,
                              `第${x.seq}回 · NT$${(x.amount||0).toLocaleString()} · 期限 ${x.dueDate}`)}
                          {x.status==='paid' && x.paidAt && (
                            <span style={{ color:'#999', marginLeft:6 }}>
                              （{dayjs(x.paidAt?._seconds ? x.paidAt._seconds*1000 : x.paidAt).format('MM/DD')} {t('已繳款')} · {PAY_METHODS.find(m=>m.key===x.paymentMethod)?.label || x.paymentMethod}）
                            </span>
                          )}
                          {x.status!=='paid' && x.memberReported && (
                            <div style={{ fontSize:10, color:'#854F0B', marginTop:3 }}>
                              {tt(`已回報：${PAY_METHODS.find(m=>m.key===x.memberReported.paymentMethod)?.label || x.memberReported.paymentMethod}${x.memberReported.note?`・${x.memberReported.note}`:''}`,
                                  `Reported: ${PAY_METHODS.find(m=>m.key===x.memberReported.paymentMethod)?.label || x.memberReported.paymentMethod}${x.memberReported.note?` · ${x.memberReported.note}`:''}`,
                                  `報告済み：${PAY_METHODS.find(m=>m.key===x.memberReported.paymentMethod)?.label || x.memberReported.paymentMethod}${x.memberReported.note?`・${x.memberReported.note}`:''}`)}
                            </div>
                          )}
                        </div>
                        {x.status==='paid' ? (
                          <StatusBadge status="active" labels={{ active:t('已繳款') }}/>
                        ) : x.memberReported ? (
                          <button onClick={()=>openReportModal(p.id, x.seq, x.amount, p.itemName)}
                            style={{ flexShrink:0, height:26, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #854F0B', color:'#854F0B', fontSize:11, cursor:'pointer' }}>
                            {t('重新回報')}
                          </button>
                        ) : (
                          <button onClick={()=>openReportModal(p.id, x.seq, x.amount, p.itemName)}
                            style={{ flexShrink:0, height:26, padding:'0 10px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>
                            {t('回報已繳款')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* 回報分期繳款 Modal */}
      {reportModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:20, width:'100%', maxWidth:400, maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:4 }}>{t('回報分期繳款')}</div>
            <div style={{ fontSize:12, color:'#999', marginBottom:14 }}>
              {reportModal.itemName} · {tt(`第 ${reportModal.seq} 期 · NT$${(reportModal.amount||0).toLocaleString()}`, `#${reportModal.seq} · NT$${(reportModal.amount||0).toLocaleString()}`, `第${reportModal.seq}回 · NT$${(reportModal.amount||0).toLocaleString()}`)}
            </div>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('付款方式')}</label>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:14 }}>
              {PAY_METHODS.map(pm => (
                <button key={pm.key} onClick={()=>setReportMethod(pm.key)}
                  style={{ height:38, borderRadius:8, border: reportMethod===pm.key?'none':'0.5px solid #E8D5D5', background: reportMethod===pm.key?'#8B1A1A':'#fff', color: reportMethod===pm.key?'#fff':'#666', fontSize:13, cursor:'pointer' }}>
                  {t(pm.label)}
                </button>
              ))}
            </div>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('備註（選填）')}</label>
            <input value={reportNote} onChange={e=>setReportNote(e.target.value)} maxLength={200}
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box', marginBottom:14 }}/>
            {reportMsg && <div style={{ background:'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:12 }}>{reportMsg}</div>}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setReportModal(null)} disabled={reportBusy}
                style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={submitReport} disabled={reportBusy}
                style={{ flex:2, height:42, borderRadius:9, background: reportBusy?'#B98B8B':'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor: reportBusy?'not-allowed':'pointer' }}>
                {reportBusy ? '…' : t('送出')}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#1a1a1a', color:'#fff', padding:'10px 20px', borderRadius:10, fontSize:13, zIndex:300, maxWidth:'85vw', textAlign:'center', boxShadow:'0 4px 16px rgba(0,0,0,.2)' }}>
          {toast}
        </div>
      )}

      <MemberLogoutButton />
      <NavBar/>
    </div>
  );
}

// 入場紀錄時間（Firestore Timestamp 序列化為 {_seconds}，見既有慣例）
const checkinDay = (c) => {
  const sec = c.checkedInAt?._seconds ?? c.checkedInAt?.seconds ?? c.createdAt?._seconds ?? c.createdAt?.seconds;
  if (sec) return dayjs(sec * 1000);
  if (c.date) { const d = dayjs(c.date); return d.isValid() ? d : null; }
  return null;
};

// 單筆入場列（card=獨立卡片樣式，否則為分組內的細列）
const CheckinRow = ({ c, card }) => {
  const cancelled = c.isCancelled === true || c.status === 'cancelled';
  const d = checkinDay(c);
  const inner = (
    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', opacity: cancelled ? 0.6 : 1 }}>
      <div>
        <div style={{ fontSize: card ? 13 : 12, fontWeight:500, display:'flex', alignItems:'center', gap:6 }}>
          <span style={{ textDecoration: cancelled ? 'line-through' : 'none', color: cancelled ? '#999' : '#333' }}>
            {t(c.gymId==='gym-hsinchu'?'新竹館':'士林館')}
          </span>
          {cancelled && <span style={{ fontSize:10, padding:'2px 8px', borderRadius:6, background:'#F0EDED', color:'#999', fontWeight:600 }}>{t('已取消')}</span>}
        </div>
        <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{entryLabelOf(c)}</div>
      </div>
      <div style={{ fontSize:12, color:'#999', flexShrink:0 }}>{d ? d.format(card ? 'MM/DD HH:mm' : 'MM/DD HH:mm') : '—'}</div>
    </div>
  );
  if (card) return <Card>{inner}</Card>;
  return <div style={{ padding:'8px 14px', borderTop:'0.5px solid #F7EFEF' }}>{inner}</div>;
};

// 課程報名依「梯次（courseId）」分組：一梯一卡，點入才看逐堂細項
const courseGroups = (enrollments) => {
  const map = new Map();
  enrollments.forEach(e => {
    const key = e.courseId || e.courseName || 'unknown';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  });
  const groups = [];
  map.forEach((items, key) => {
    items.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const dates = items.map(i => i.date).filter(Boolean);
    const stats = { confirmed:0, leave:0, waitlist:0, cancelled:0 };
    items.forEach(i => {
      if (i.status === 'confirmed') stats.confirmed++;
      else if (i.status === 'leave') stats.leave++;
      else if (i.status === 'waitlist') stats.waitlist++;
      else stats.cancelled++;
    });
    groups.push({
      key,
      courseName: items[0].courseName,
      gymId: items[0].gymId,
      dateFrom: dates[0] || '', dateTo: dates[dates.length-1] || '',
      stats,
      allMakeup: items.every(i => i.isMakeup),
      allTrial: items.every(i => i.isTrial),
      items: [...items].reverse(), // 細項時間新→舊
    });
  });
  // 梯次依最後上課日新→舊
  groups.sort((a, b) => String(b.dateTo).localeCompare(String(a.dateTo)));
  return groups;
};

const MiniTag = ({ bg, color, children }) => (
  <span style={{ fontSize:10, padding:'2px 8px', borderRadius:6, background:bg, color, fontWeight:600 }}>{children}</span>
);

const Card = ({ children }) => (
  <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'12px 14px' }}>{children}</div>
);
const Empty = ({ text }) => (
  <div style={{ textAlign:'center', color:'#999', padding:32, fontSize:13 }}>{text}</div>
);
const STATUS_STYLE = {
  active:    { bg:'#E6F4EB', color:'#2D7D46' },
  confirmed: { bg:'#E6F4EB', color:'#2D7D46' },
  approved:  { bg:'#E6F4EB', color:'#2D7D46' },
  expired:   { bg:'#F0EDED', color:'#999' },
  cancelled: { bg:'#F0EDED', color:'#999' },
  rejected:  { bg:'#FCEBEB', color:'#A32D2D' },
  pending:   { bg:'#FAEEDA', color:'#854F0B' },
  leave:     { bg:'#F0EDED', color:'#999' },
};
// Add course_cancelled to STATUS_STYLE
STATUS_STYLE['course_cancelled'] = { bg:'#FCEBEB', color:'#A32D2D' };

const StatusBadge = ({ status, labels }) => {
  const s = STATUS_STYLE[status] || { bg:'#F0EDED', color:'#666' };
  return <span style={{ fontSize:10, padding:'2px 8px', borderRadius:6, background:s.bg, color:s.color, flexShrink:0 }}>{labels?.[status]||status}</span>;
};
