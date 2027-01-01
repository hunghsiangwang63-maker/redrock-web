import { useState, useEffect, useRef } from 'react';
import { entryLabelOf } from '../../utils/entryLabel';
import PasswordInput from '../../components/PasswordInput';
import { getMemberChangeLogs, searchMembers, getMember, promoteChild, getMemberWaiver, resetMemberWaiver, getActivePasses, getActiveCourseStudents, downloadActiveCourseStudents, getCourseInvoices, createCourseInvoice, voidCourseInvoice, updateReceivedAmount, getCourseStudentsHistoryList, getCourseStudentsHistoryDetail, getFutureCourseStudents, downloadFutureCourseStudents } from '../../api/members';
import { refundTicketOnline } from '../../api/passes';
import { getStaffFallTestSignature, recordFallTestResult, resetFallTestSignature } from '../../api/fallTests';
import client from '../../api/client';
import { useAuth } from '../../store/authStore';
import MemberSpiderSection from '../../components/MemberSpiderSection';
import { downloadFile } from '../../utils/downloadFile';
import dayjs from 'dayjs';
import VipPage from './VipPage';
import SegmentedTabs from '../../components/SegmentedTabs';
import InvoiceIssuer from '../../components/InvoiceIssuer';
import { InvoiceButtonView } from '../../components/InvoiceButton';
import CourseRegDetailModal from '../../components/CourseRegDetailModal';
import ContactFixModal from '../../components/ContactFixModal';
import useRefetchOnFocus from '../../hooks/useRefetchOnFocus';
import { getMemberReminders, createMemberReminder, updateMemberReminder, deleteMemberReminder, uploadReminderImage } from '../../api/memberReminders';
import ReminderFormFields from '../../components/ReminderFormFields';

const Modal = ({ title, onClose, children }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', backdropFilter:'blur(3px)' }}>
    <div style={{ background:'#fff', borderRadius:16, padding:24, width:420, maxWidth:'95vw', maxHeight:'85vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:16, fontWeight:600 }}>{title}</div>
        <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

const TAG = {
  ok:     { bg:'#E6F4EB', color:'#2D7D46' },
  warn:   { bg:'#FAEEDA', color:'#854F0B' },
  red:    { bg:'#FCEBEB', color:'#A32D2D' },
  blue:   { bg:'#E6F1FB', color:'#185FA5' },
  gray:   { bg:'#F0EDED', color:'#666' },
  purple: { bg:'#F0E8FB', color:'#6B21A8' },
};

const Tag = ({ type='ok', children }) => (
  <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:TAG[type].bg, color:TAG[type].color }}>
    {children}
  </span>
);


function MemberRecords({ records }) {
  const [tab, setTab] = useState('checkins');
  const r = records || {};
  const tabs = [
    { key:'checkins', icon:'🚪', label:'入場', count:(r.checkins||[]).length },
    { key:'passes',   icon:'🎫', label:'定期票', count:(r.passes||[]).length },
    { key:'discountCards', icon:'🎟️', label:'優惠卡', count:(r.discountCards||[]).length },
    { key:'blackCards', icon:'🖤', label:'黑卡', count:(r.blackCards||[]).length },
    { key:'bonuses', icon:'🎁', label:'紅利', count:(r.bonuses||[]).length },
    { key:'courses',  icon:'📚', label:'課程', count:(r.courses||[]).length },
    { key:'competitions', icon:'🏆', label:'比賽', count:(r.competitions||[]).length },
    { key:'adjustments', icon:'📋', label:'退費', count:(r.adjustments||[]).length },
    { key:'passAdjustments', icon:'📜', label:'票券異動', count:(r.passAdjustments||[]).length },
  ];
  const fmtExp = (v) => v?._seconds ? dayjs(v._seconds*1000).format('YYYY/MM/DD') : (v ? dayjs(v).format('YYYY/MM/DD') : '無期限');
  const cardValid = (c) => (c.remainingCredits ?? 0) > 0 && c.isActive !== false && !c.isExpired;
  const cardInvalidReason = (c) => (c.remainingCredits ?? 0) <= 0 ? '已用完' : c.isExpired ? '已過期' : '已停用/移轉';
  const sortCards = (arr) => arr.slice().sort((a,b) => (cardValid(a)?0:1) - (cardValid(b)?0:1)); // 有效優先
  return (
    <div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:4, marginBottom:12 }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            style={{ height:36, borderRadius:8, border:tab===t.key?'1.5px solid #8B1A1A':'1.5px solid #EDE5E5', background:tab===t.key?'#8B1A1A':'#fff', color:tab===t.key?'#fff':'#666', fontSize:10, cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:1 }}>
            <span style={{ fontSize:12 }}>{t.icon}</span>
            <span>{t.label}{t.count>0?' ('+t.count+')':''}</span>
          </button>
        ))}
      </div>
      {tab==='checkins' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.checkins||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無入場紀錄</div>}
        {(r.checkins||[]).slice(0,30).map((c,i) => (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', display:'flex', justifyContent:'space-between' }}>
            <div>
              <div style={{ fontSize:12, fontWeight:500 }}>{c.gymId==='gym-hsinchu'?'新竹館':'士林館'}</div>
              <div style={{ fontSize:11, color:'#999' }}>{entryLabelOf(c)}</div>
            </div>
            <div style={{ fontSize:11, color:'#999' }}>{c.checkedInAt?._seconds ? dayjs(c.checkedInAt._seconds*1000).format('MM/DD HH:mm') : (c.createdAt?._seconds ? dayjs(c.createdAt._seconds*1000).format('MM/DD HH:mm') : (c.date || '—'))}</div>
          </div>
        ))}
      </div>}
      {tab==='passes' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.passes||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無定期票紀錄</div>}
        {(r.passes||[]).map((p,i) => (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px' }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <div style={{ fontSize:12, fontWeight:500 }}>{p.passTypeName||p.passType}</div>
              <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:p.status==='active'?'#E6F4EB':'#F0EDED', color:p.status==='active'?'#2D7D46':'#999' }}>{p.status==='active'?'使用中':'已到期'}</span>
            </div>
            <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{p.startDate} ~ {p.endDate}</div>
          </div>
        ))}
      </div>}
      {tab==='discountCards' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.discountCards||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無優惠卡紀錄</div>}
        {sortCards(r.discountCards||[]).map((c,i) => { const v=cardValid(c); return (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', opacity:v?1:0.55 }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <div style={{ fontSize:12, fontWeight:500 }}>優惠卡{c.source==='transferred'?'（轉入）':''}{c.barcode?' · '+c.barcode:''}</div>
              <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:v?'#E6F4EB':'#F0EDED', color:v?'#2D7D46':'#999' }}>{v?`剩 ${c.remainingCredits ?? 0}/${c.originalCredits ?? '—'} 次`:cardInvalidReason(c)}</span>
            </div>
            <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{v?'剩 '+(c.remainingCredits??0)+'/'+(c.originalCredits??'—')+' 次 · ':''}到期 {fmtExp(c.expiresAt)}</div>
          </div>
        ); })}
      </div>}
      {tab==='blackCards' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.blackCards||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無黑卡紀錄</div>}
        {sortCards(r.blackCards||[]).map((c,i) => { const v=cardValid(c); return (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', opacity:v?1:0.55 }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <div style={{ fontSize:12, fontWeight:500 }}>黑卡{c.source==='transferred'?'（轉入）':''}{c.barcode?' · '+c.barcode:''}</div>
              <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:v?'#E6F4EB':'#F0EDED', color:v?'#2D7D46':'#999' }}>{v?`剩 ${c.remainingCredits ?? 0}/${c.originalCredits ?? '—'} 次`:cardInvalidReason(c)}</span>
            </div>
            <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{v?'剩 '+(c.remainingCredits??0)+'/'+(c.originalCredits??'—')+' 次 · ':''}到期 {fmtExp(c.expiresAt)}</div>
          </div>
        ); })}
      </div>}
      {tab==='bonuses' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.bonuses||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無紅利紀錄</div>}
        {(r.bonuses||[]).slice().sort((a,b)=>{const av=(!a.isUsed&&a.isActive!==false&&!a.isExpired)?0:1;const bv=(!b.isUsed&&b.isActive!==false&&!b.isExpired)?0:1;return av-bv;}).map((b,i) => { const v=!b.isUsed && b.isActive!==false && !b.isExpired; return (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', display:'flex', justifyContent:'space-between', alignItems:'center', opacity:v?1:0.55 }}>
            <div>
              <div style={{ fontSize:12, fontWeight:500 }}>紅利入場（免費一次）</div>
              <div style={{ fontSize:11, color:'#999' }}>到期 {b.expiresAtFormatted || fmtExp(b.expiresAt)}</div>
            </div>
            <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:v?'#E6F4EB':'#F0EDED', color:v?'#2D7D46':'#999' }}>{b.isUsed?'已使用':b.isExpired?'已過期':b.isActive===false?'已移轉/停用':'可使用'}</span>
          </div>
        ); })}
      </div>}
      {tab==='courses' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.courses||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無課程紀錄</div>}
        {(r.courses||[]).slice(0,30).map((e,i) => (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div>
              <div style={{ fontSize:12, fontWeight:500 }}>{e.courseName}{e.isMakeup?' 🔄':''}</div>
              <div style={{ fontSize:11, color:'#999' }}>{e.date} {e.startTime}</div>
            </div>
            <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:e.status==='confirmed'?'#E6F4EB':e.status==='course_cancelled'?'#FCEBEB':'#F0EDED', color:e.status==='confirmed'?'#2D7D46':e.status==='course_cancelled'?'#A32D2D':'#999' }}>
              {e.status==='confirmed'?'已報名':e.status==='leave'?'已請假':e.status==='course_cancelled'?'課程取消':e.status}
            </span>
          </div>
        ))}
      </div>}
      {tab==='competitions' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.competitions||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無比賽紀錄</div>}
        {(r.competitions||[]).map((c,i) => (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div style={{ fontSize:12, fontWeight:500 }}>{c.competitionName}</div>
            <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:c.paymentStatus==='confirmed'?'#E6F4EB':'#FAEEDA', color:c.paymentStatus==='confirmed'?'#2D7D46':'#854F0B' }}>{c.paymentStatus==='confirmed'?'已繳費':'待繳費'}</span>
          </div>
        ))}
      </div>}
      {tab==='adjustments' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.adjustments||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無退費/調整紀錄</div>}
        {(r.adjustments||[]).map((a,i) => (
          <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px' }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <div style={{ fontSize:12, fontWeight:500 }}>{a.courseName||'申請'}</div>
              <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:a.status==='approved'?'#E6F4EB':a.status==='rejected'?'#FCEBEB':'#FAEEDA', color:a.status==='approved'?'#2D7D46':a.status==='rejected'?'#A32D2D':'#854F0B' }}>
                {a.status==='pending'?'待審核':a.status==='approved'?(a.type==='refund'?'完成退款':'已核准'):a.status==='rejected'?'已拒絕':a.status}
              </span>
            </div>
            <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
              {a.createdAt?._seconds ? dayjs(a.createdAt._seconds*1000).format('YYYY/MM/DD') : ''}
              {a.refundAmount ? ' · 退款 NT$' + a.refundAmount : ''}
            </div>
          </div>
        ))}
      </div>}
      {tab==='passAdjustments' && <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
        {!(r.passAdjustments||[]).length && <div style={{ color:'#999', fontSize:12, textAlign:'center', padding:12 }}>無定期票展延／退費／轉讓申請紀錄</div>}
        {(r.passAdjustments||[]).map((a,i) => {
          const typeLabel = { extension:'展延', refund:'退費', transfer:'轉讓' }[a.type] || a.type;
          const approved = a.status === 'approved';
          const badge = a.status==='pending' ? { bg:'#FAEEDA', color:'#854F0B', label:'待審核' } : approved ? { bg:'#E6F4EB', color:'#2D7D46', label:'已核准' } : { bg:'#FCEBEB', color:'#A32D2D', label:'已拒絕' };
          const dateStr = (a.reviewedAt?._seconds || a.createdAt?._seconds) ? dayjs(((a.reviewedAt||a.createdAt)._seconds)*1000).format('YYYY/MM/DD') : '';
          return (
            <div key={i} style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px' }}>
              <div style={{ display:'flex', justifyContent:'space-between' }}>
                <div style={{ fontSize:12, fontWeight:500 }}>{a.passTypeName||'定期票'} · {typeLabel}</div>
                <span style={{ fontSize:10, padding:'1px 6px', borderRadius:6, background:badge.bg, color:badge.color }}>{badge.label}</span>
              </div>
              <div style={{ fontSize:11, color:'#999', marginTop:2 }}>原因：{a.reasonLabel || '—'}</div>
              {approved && a.type === 'extension' && a.result?.newEndDate && (
                <div style={{ fontSize:11, color:'#2D7D46', marginTop:2 }}>新到期日：{a.result.newEndDate}{a.result.suspendStart ? `（停用期間 ${a.result.suspendStart}~${a.result.suspendEnd}）` : ''}</div>
              )}
              {approved && a.type === 'refund' && a.result?.netRefund != null && (
                <div style={{ fontSize:11, color:'#2D7D46', marginTop:2 }}>已退款 NT${a.result.netRefund}（毛額 NT${a.result.grossRefund}－手續費 NT${a.result.fee}）</div>
              )}
              {approved && a.type === 'transfer' && a.result?.newOwnerName && (
                <div style={{ fontSize:11, color:'#2D7D46', marginTop:2 }}>已轉讓給 {a.result.newOwnerName}</div>
              )}
              {a.status==='rejected' && a.rejectReason && (
                <div style={{ fontSize:11, color:'#A32D2D', marginTop:2 }}>拒絕原因：{a.rejectReason}</div>
              )}
              {dateStr && <div style={{ fontSize:11, color:'#bbb', marginTop:2 }}>{dateStr}</div>}
            </div>
          );
        })}
      </div>}
    </div>
  );
}

// 名單（分組、條列式、可搜尋、顯示有效起訖）：定期票 / 課程學員 共用
const fmtDate = (d) => d ? dayjs(d).format('YYYY/MM/DD') : '';
const fmtTs = (t) => { const sec = t?._seconds ?? t?.seconds; return sec ? dayjs(sec * 1000).format('YYYY/MM/DD HH:mm') : ''; };
const RowMemberList = ({ loading, groups, searchPlaceholder = '搜尋姓名', groupFilterLabel = null, headerExtra = null, renderRowExtra = null }) => {
  const [q, setQ] = useState('');
  const [gSel, setGSel] = useState('');
  if (loading) return <div style={{ textAlign:'center', color:'#999', padding:40, fontSize:13 }}>載入中...</div>;
  const kw = q.trim();
  const shown = (groups || [])
    .filter(g => !gSel || String(g.key) === gSel)
    .map(g => ({ ...g, members: kw ? g.members.filter(m => (m.memberName || m.memberId || '').includes(kw)) : g.members }))
    .filter(g => g.members.length > 0);
  const total = shown.reduce((s, g) => s + g.members.length, 0);
  return (
    <div>
      <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:12, flexWrap:'wrap' }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={searchPlaceholder}
          style={{ flex:1, maxWidth:320, height:38, borderRadius:8, border:'1px solid #E8D5D5', padding:'0 14px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }} />
        {groupFilterLabel && (
          <select value={gSel} onChange={e => setGSel(e.target.value)}
            style={{ height:38, borderRadius:8, border:'1px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a', maxWidth:260 }}>
            <option value="">{groupFilterLabel}</option>
            {(groups || []).map(g => <option key={g.key} value={g.key}>{g.title}</option>)}
          </select>
        )}
        <span style={{ fontSize:12, color:'#999' }}>共 {total} 人</span>
        {headerExtra && <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>{typeof headerExtra === 'function' ? headerExtra(gSel, shown) : headerExtra}</div>}
      </div>
      {(!groups || shown.length === 0) ? (
        <div style={{ background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
          {kw ? '無符合的名單' : '目前無符合的名單'}
        </div>
      ) : (
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          {shown.map(g => (
            <div key={g.key} style={{ background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', overflow:'hidden' }}>
              <div style={{ padding:'10px 16px', background:'#FBF5F5', borderBottom:'0.5px solid #E8D5D5', display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:14, fontWeight:600, color:'#8B1A1A' }}>{g.title}</span>
                <span style={{ fontSize:12, color:'#999', flexShrink:0 }}>
                  {g.members.filter(m => !m.isWaitlist && !m.refunded).length} 人
                  {g.members.some(m => m.isWaitlist) && `・候補 ${g.members.filter(m => m.isWaitlist).length} 人`}
                  {g.members.some(m => m.refunded) && `・已退費 ${g.members.filter(m => m.refunded).length} 人`}
                  {g.range ? ` · 效期 ${g.range}` : ''}
                </span>
              </div>
              {g.sessionStats && (
                <div style={{ padding:'6px 16px', background:'#F7FAF8', borderBottom:'0.5px solid #E8D5D5', fontSize:12, color:'#555' }}>
                  <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
                    <span>本期堂數 <b>{g.sessionStats.held + g.sessionStats.upcoming + (g.sessionStats.closure || 0)}</b> 堂</span>
                    <span style={{ color:'#999' }}>＝</span>
                    <span>📘 已開 <b style={{ color:'#2D7D46' }}>{g.sessionStats.held}</b></span>
                    <span style={{ color:'#999' }}>＋</span>
                    <span>🕐 待開 <b style={{ color:'#185FA5' }}>{g.sessionStats.upcoming}</b></span>
                    <span style={{ color:'#999' }}>＋</span>
                    <span title="休館／颱風停課，已發補課券，這堂沒有欠學員（仍屬本期原規劃堂數）">🌀 休館停課 <b style={{ color:'#8A5A00' }}>{g.sessionStats.closure || 0}</b> 堂（已發補課券）</span>
                  </div>
                  {g.sessionStats.cancelled > 0 && (
                    <div style={{ marginTop:3, fontSize:11.5, color:'#8A8A8A' }} title="原本未排課，或排定後取消／改期的場次，不影響本期原規劃堂數">
                      📅 未排課／改期取消 {g.sessionStats.cancelled} 堂（不計入本期堂數）
                    </div>
                  )}
                </div>
              )}
              {g.members.map((m, i) => (
                <div key={i} style={{ padding:'10px 16px', borderTop: i>0 ? '0.5px solid #F5EFEF' : 'none', opacity: m.refunded ? 0.65 : 1 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                    <span style={{ fontSize:13, fontWeight:500, display:'flex', alignItems:'center', gap:6 }}>
                      {m.memberName || m.memberId}
                      {m.isWaitlist && (
                        <span style={{ fontSize:10, fontWeight:600, padding:'2px 7px', borderRadius:10, background:'#FFF8E6', color:'#8A5A00' }}>
                          🕐 候補・第{m.waitlistPosition ?? '?'}位
                        </span>
                      )}
                      {!m.refunded && m.adjustPending && (
                        <span title="申請審核中：入場資格與請假已凍結（核准／退回後恢復或變更）"
                          style={{ fontSize:10, fontWeight:600, padding:'2px 7px', borderRadius:10, background:'#FCEBEB', color:'#A32D2D' }}>
                          {m.adjustPending === 'refund' ? '⏳ 退費審核中' : '⏳ 暫停審核中'}
                        </span>
                      )}
                      {m.refunded && (
                        <span title={m.refundedAt ? `退費時間：${fmtTs(m.refundedAt) || ''}` : ''}
                          style={{ fontSize:10, fontWeight:600, padding:'2px 7px', borderRadius:10, background:'#F0EDED', color:'#999' }}>
                          💸 已退費
                        </span>
                      )}
                    </span>
                    <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
                      {m.sessionCount != null && (
                        <span style={{ fontSize:12, color:'#8B1A1A', background:'#FBF5F5', padding:'2px 8px', borderRadius:10 }}>報名 {m.sessionCount} 堂</span>
                      )}
                      {(m.startDate || m.endDate) && (
                        <span style={{ fontSize:12, color:'#666', fontFamily:'monospace' }}>
                          {fmtDate(m.startDate)} ~ {fmtDate(m.endDate)}
                        </span>
                      )}
                      {renderRowExtra && renderRowExtra(m, g)}
                    </div>
                  </div>
                  {m.suspendStart && (
                    <div style={{ fontSize:11, color:'#8A5A00', marginTop:4, textAlign:'left' }}>
                      ⏸ 申請時間 {fmtTs(m.suspendRequestedAt) || '—'}｜暫停期間 {fmtDate(m.suspendStart)} ~ {fmtDate(m.suspendEnd)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// 課程學員頁「實收金額」欄位：一律顯示（member.receivedAmount，後端已算好優先序：
// 管理員直接編修 > 店員核對收款 > 會員自報匯款 > 報名應繳費用）；僅管理員可就地編修。
// editable＝管理員（不限裝置，永遠可見可編修）；非管理員只有場館電腦（站台／值班）才看得到唯讀顯示，個人裝置登入看不到
// 2026-08-27 改制：名單列不再就地編輯實收金額（原 inline input 移除）——一律唯讀顯示，
// 編輯統一走「詳細」彈窗（CourseRegDetailModal，預設檢視、管理員按「✏️ 編輯」才可改）。
const ReceivedAmountEditor = ({ member, editable, stationVisible }) => {
  if (!editable && !stationVisible) return null;
  return <span style={{ fontSize:12, color:'#666', whiteSpace:'nowrap' }}>實收 NT${member.receivedAmount ?? 0}</span>;
};

export default function MembersPage() {
  const { staff, activeGymId, station, operator, viewGym } = useAuth();
  // super_admin 不綁館、也無 activeGymId（未打卡值班）；沿用其在畫面上選的檢視館別（viewGym）
  // 作為報表類的預設操作館別。
  const targetGymId = activeGymId || staff?.gymId || (staff?.role === 'super_admin' ? viewGym : undefined);
  // 報表類：super_admin 依頂部場館選擇（'全館'→undefined=全部）
  const reportGymId = staff?.role === 'super_admin' ? (viewGym || undefined) : targetGymId;
  const isAdmin = ['super_admin', 'gym_manager'].includes(staff?.role) || !!station || !!operator;
  const isManagerRole = ['super_admin', 'gym_manager'].includes(staff?.role); // 課程學員：下載/開發票僅限管理員（比照後端 requireManager）
  const isStationContext = !!station || !!operator; // 課程學員「實收金額」唯讀顯示限場館電腦（站台／值班），個人裝置登入看不到
  const [memberRecords, setMemberRecords] = useState(null);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showContactFix, setShowContactFix] = useState(false);
  const [changeLogs, setChangeLogs] = useState(null); // null＝未展開；陣列＝已載入
  const [changeLogsErr, setChangeLogsErr] = useState('');
  useEffect(() => { setChangeLogs(null); setChangeLogsErr(''); }, [detail?.member?.id]);
  const toggleChangeLogs = async () => {
    if (changeLogs) { setChangeLogs(null); return; }
    setChangeLogsErr('');
    try { const r = await getMemberChangeLogs(detail.member.id); setChangeLogs(r.data.logs || []); }
    catch (e) { setChangeLogsErr(e.response?.data?.message || '載入失敗'); }
  };
  const [promotingChild, setPromotingChild] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [deleteModal, setDeleteModal] = useState(false);   // 刪除會員確認
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState('');
  const [promoteForm, setPromoteForm] = useState({ phone:'', email:'', password:'' });
  const [promoteMsg, setPromoteMsg] = useState('');
  const [refundTicketModal, setRefundTicketModal] = useState(null); // 待確認退款的票券物件
  const [refundLoading, setRefundLoading] = useState(false);
  const [refundMsg, setRefundMsg] = useState('');
  const [promoteLoading, setPromoteLoading] = useState(false);
  // 分頁：search=會員查詢 | vipteam=VIP/攀岩隊員 | passes=定期票有效 | courses=課程效期
  const [view, setView] = useState('search');
  const [passList, setPassList] = useState(null);
  const [courseList, setCourseList] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const [invoiceTarget, setInvoiceTarget] = useState(null); // 課程學員「開立發票」modal 目標
  const [regDetailTarget, setRegDetailTarget] = useState(null); // 課程學員「詳細資料」modal 目標
  const [csDownloading, setCsDownloading] = useState(false);
  // 歷史開課資料（已過期梯次）：預設收合，展開才拉輕量清單；下拉選一梯才拉完整名單
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyList, setHistoryList] = useState(null);
  const [historyListLoading, setHistoryListLoading] = useState(false);
  const [historyCourseId, setHistoryCourseId] = useState('');
  const [historyDetail, setHistoryDetail] = useState(null);
  const [historyDetailLoading, setHistoryDetailLoading] = useState(false);

  // 尚未開課資料（practiceStart > today，總表——與「效期內」同樣一次顯示全部梯次，非逐一下拉挑選）
  const [futureOpen, setFutureOpen] = useState(false);
  const [futureList, setFutureList] = useState(null);
  const [futureListLoading, setFutureListLoading] = useState(false);

  // 定期票持有人 Excel（限管理員；走 client blob 自動帶對的 token——勿自己 fetch+手讀 localStorage）
  const [apDownloading, setApDownloading] = useState(false);
  const handleDownloadActivePasses = async () => {
    setApDownloading(true);
    try {
      const params = reportGymId ? { gymId: reportGymId } : {};
      const res = await client.get('/members/reports/active-passes/download', { params, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = `定期票持有人_${dayjs().format('YYYY-MM-DD')}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { alert(e.response?.status === 403 ? '下載限管理員' : '下載失敗，請重試'); }
    finally { setApDownloading(false); }
  };

  const handleDownloadCourseStudents = async (courseId) => {
    setCsDownloading(true);
    try {
      const res = await downloadActiveCourseStudents(reportGymId, courseId);
      const url = URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = courseId ? `課程學員名單_${courseId}.xlsx` : `課程學員總表_${dayjs().format('YYYYMMDD')}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.response?.data?.message || '下載失敗');
    } finally { setCsDownloading(false); }
  };

  const handleDownloadFutureCourseStudents = async (courseId) => {
    setCsDownloading(true);
    try {
      const res = await downloadFutureCourseStudents(reportGymId, courseId);
      const url = URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = courseId ? `未開課學員名單_${courseId}.xlsx` : `未開課學員總表_${dayjs().format('YYYYMMDD')}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.response?.data?.message || '下載失敗');
    } finally { setCsDownloading(false); }
  };

  // 課程學員頁「實收金額」就地編修存檔後，同步更新畫面上的 courseList（供開發票 modal 沿用最新值）
  const applyReceivedAmountEdit = (enrollmentId, amount) => {
    setCourseList(list => (list || []).map(c => ({
      ...c,
      members: c.members.map(m => m.enrollmentId === enrollmentId ? { ...m, receivedAmount: amount, receivedAmountOverride: amount } : m),
    })));
    setHistoryDetail(d => d ? { ...d, members: d.members.map(m => m.enrollmentId === enrollmentId ? { ...m, receivedAmount: amount, receivedAmountOverride: amount } : m) } : d);
    setFutureList(list => (list || []).map(c => ({
      ...c,
      members: c.members.map(m => m.enrollmentId === enrollmentId ? { ...m, receivedAmount: amount, receivedAmountOverride: amount } : m),
    })));
  };

  // 「開立發票」modal 關閉後同步更新畫面上的按鍵狀態（不用重新整理整個列表）——比照上面
  // applyReceivedAmountEdit 同一套「三個列表各自 patch 對應 enrollmentId」寫法。
  const applyInvoiceIssued = (enrollmentId, invoiceNo, amount) => {
    setCourseList(list => (list || []).map(c => ({
      ...c,
      members: c.members.map(m => m.enrollmentId === enrollmentId ? { ...m, invoiceNo, invoicedAmount: amount } : m),
    })));
    setHistoryDetail(d => d ? { ...d, members: d.members.map(m => m.enrollmentId === enrollmentId ? { ...m, invoiceNo, invoicedAmount: amount } : m) } : d);
    setFutureList(list => (list || []).map(c => ({
      ...c,
      members: c.members.map(m => m.enrollmentId === enrollmentId ? { ...m, invoiceNo, invoicedAmount: amount } : m),
    })));
  };

  // 開立發票 modal 關閉時重查一次狀態並同步畫面（不論剛才有沒有真的印，都查一次最保險）
  const closeInvoiceTarget = () => {
    const target = invoiceTarget;
    setInvoiceTarget(null);
    if (target?.enrollmentId) {
      client.get('/invoices/status', { params: { sourceType: 'course', refId: target.enrollmentId } })
        .then(r => applyInvoiceIssued(target.enrollmentId, r.data.invoiceNo || null, r.data.amount ?? null))
        .catch(() => {});
    }
  };

  const toggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next && historyList === null) {
      setHistoryListLoading(true);
      getCourseStudentsHistoryList(reportGymId)
        .then(r => setHistoryList(r.data.courses || [])).catch(() => setHistoryList([])).finally(() => setHistoryListLoading(false));
    }
  };

  const selectHistoryCourse = (courseId) => {
    setHistoryCourseId(courseId);
    setHistoryDetail(null);
    if (!courseId) return;
    setHistoryDetailLoading(true);
    getCourseStudentsHistoryDetail(reportGymId, courseId)
      .then(r => setHistoryDetail(r.data.course)).catch(() => setHistoryDetail(null)).finally(() => setHistoryDetailLoading(false));
  };

  const toggleFuture = () => {
    const next = !futureOpen;
    setFutureOpen(next);
    if (next && futureList === null) {
      setFutureListLoading(true);
      getFutureCourseStudents(reportGymId)
        .then(r => setFutureList(r.data.courses || [])).catch(() => setFutureList([])).finally(() => setFutureListLoading(false));
    }
  };

  const switchView = (v) => {
    setView(v);
    if (v === 'passes' && passList === null) {
      setListLoading(true);
      getActivePasses(reportGymId)
        .then(r => setPassList(r.data.passTypes || [])).catch(() => setPassList([])).finally(() => setListLoading(false));
    }
    if (v === 'courses' && courseList === null) {
      setListLoading(true);
      getActiveCourseStudents(reportGymId)
        .then(r => setCourseList(r.data.courses || [])).catch(() => setCourseList([])).finally(() => setListLoading(false));
    }
  };

  // 課程學員頁的發票狀態是進頁當下一次性查好帶進來（非即時），別的頁面（如入場頁「今日課程學員」／
  // 「今日入場」）開立的發票不會自動反映在這裡——切回這個分頁/視窗取得焦點時重抓一次已載入過的清單
  // （效期內／未開課總表／展開中的歷史梯次），不論目前停在哪個 view（可能已切去查別的會員），
  // 三份清單各自「曾經載入過（非 null）才重抓」，避免無謂查詢。
  useRefetchOnFocus(() => {
    if (courseList !== null) {
      getActiveCourseStudents(reportGymId).then(r => setCourseList(r.data.courses || [])).catch(() => {});
    }
    if (futureList !== null) {
      getFutureCourseStudents(reportGymId).then(r => setFutureList(r.data.courses || [])).catch(() => {});
    }
    if (historyCourseId && historyDetail !== null) {
      getCourseStudentsHistoryDetail(reportGymId, historyCourseId).then(r => setHistoryDetail(r.data.course)).catch(() => {});
    }
  });

  const handlePromote = async () => {
    setPromoteMsg(''); setPromoteLoading(true);
    try {
      const payload = { phone: promoteForm.phone, email: promoteForm.email };
      if (promoteForm.password) payload.password = promoteForm.password;
      await promoteChild(promotingChild.id, payload);
      setPromotingChild(null);
      setPromoteForm({ phone:'', email:'', password:'' });
      if (selected) {
        const res = await getMember(selected.id);
        setDetail(res.data);
      }
    } catch (err) {
      setPromoteMsg(err.response?.data?.message || '升級失敗，請確認資料是否正確');
    } finally { setPromoteLoading(false); }
  };

  const handleRefundTicket = async () => {
    setRefundMsg(''); setRefundLoading(true);
    try {
      await refundTicketOnline(refundTicketModal.id);
      setRefundTicketModal(null);
      await reloadDetail();
    } catch (err) {
      setRefundMsg(err.response?.data?.message || '退款失敗，請稍後再試');
    } finally { setRefundLoading(false); }
  };

  const loadMemberRecords = async (memberId) => {
    setRecordsLoading(true);
    try {
      const [checkins, passes, courses, comps, adjs, passAdjs, disc, black, bonus] = await Promise.allSettled([
        client.get('/checkin/history', { params: { memberId, limit:30 } }),
        client.get('/passes/member/' + memberId),
        client.get('/courses/member/' + memberId + '/enrollments'),
        client.get('/competitions/registrations/member/' + memberId),
        client.get('/course-adjustments/member/' + memberId),
        client.get('/pass-adjustments/requests/member/' + memberId),
        client.get('/cards/discount/member/' + memberId, { params:{ all:1 } }),
        client.get('/cards/black/member/' + memberId, { params:{ all:1 } }),
        client.get('/cards/bonus/member/' + memberId, { params:{ all:1 } }),
      ]);
      const ok = (x, key) => x.status==='fulfilled' ? (x.value.data[key] || []) : [];
      const discountCards = ok(disc, 'cards').map(c => ({ ...c, _kind:'discount' }));
      setMemberRecords({
        checkins: checkins.status==='fulfilled' ? (checkins.value.data.checkIns || checkins.value.data || []) : [],
        passes: passes.status==='fulfilled' ? (passes.value.data.passes || []) : [],
        courses: courses.status==='fulfilled' ? (courses.value.data.enrollments || []) : [],
        competitions: comps.status==='fulfilled' ? (comps.value.data.registrations || []) : [],
        adjustments: adjs.status==='fulfilled' ? (adjs.value.data.requests || []) : [],
        passAdjustments: passAdjs.status==='fulfilled' ? (passAdjs.value.data.requests || []) : [],
        discountCards,
        blackCards: ok(black, 'cards'),
        bonuses: ok(bonus, 'bonuses'),
      });
    } catch(e) { setMemberRecords(null); }
    finally { setRecordsLoading(false); }
  };

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await searchMembers(query.trim());
      setMembers(res.data.members || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSelect = async (member) => {
    setSelected(member);
    setDetailLoading(true);
    // 清掉上一位會員的紀錄殘留、立即顯示真的載入中；與詳情併發載入（互不 block）
    setMemberRecords(null);
    setRecordsLoading(true);
    loadMemberRecords(member.id); // 內含 try/finally 會收 recordsLoading
    setReminders([]);
    loadReminders(member.id); // 內含 try/finally 會收 remindersLoading
    try {
      const res = await getMember(member.id);
      setDetail(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setDetailLoading(false);
    }
  };

  const openEdit = () => {
    setEditForm({ notes: detail.member?.notes || '' });
    setEditMsg('');
    setShowEdit(true);
  };

  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    let timer;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setIsMobile(window.innerWidth < 768), 150);
    };
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); clearTimeout(timer); };
  }, []);

  // 編輯資料
  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState({ name:'', email:'', emergencyContact:'', notes:'', gender:'' });
  const [editSaving, setEditSaving] = useState(false);
  const [editMsg, setEditMsg] = useState('');

  // Waiver / 墜落測驗
  const [waiverModal, setWaiverModal] = useState(null);
  const [waiverData, setWaiverData] = useState(null);
  const [fallTestModal, setFallTestModal] = useState(null);
  const [fallTestSigData, setFallTestSigData] = useState(null);
  const [resetReason, setResetReason] = useState('');
  const [fallTestResult, setFallTestResult] = useState('passed');
  const [fallTestNotes, setFallTestNotes] = useState('');
  const [modalLoading, setModalLoading] = useState(false);
  const [modalMsg, setModalMsg] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const showBanner = (msg) => { setSuccessBanner(msg); setTimeout(() => setSuccessBanner(''), 3000); };

  // 首頁自訂提醒（會員會在 App 首頁「課程活動提醒」看到，店員手動增減，非系統自動產生）
  const [reminders, setReminders] = useState([]);
  const [remindersLoading, setRemindersLoading] = useState(false);
  const [reminderModal, setReminderModal] = useState(null); // null | 'new' | 提醒物件（編輯中）
  const [reminderForm, setReminderForm] = useState({ title:'', subtitle:'', icon:'📣', link:'', imageUrl:'', showFrom:'', showUntil:'' });
  const [reminderImageFile, setReminderImageFile] = useState(null); // 本機選取待上傳的圖片
  const [reminderSaving, setReminderSaving] = useState(false);
  const [reminderMsg, setReminderMsg] = useState('');

  const loadReminders = async (memberId) => {
    setRemindersLoading(true);
    try {
      const res = await getMemberReminders(memberId);
      setReminders(res.data.reminders || []);
    } catch (err) {
      setReminders([]);
    } finally {
      setRemindersLoading(false);
    }
  };

  const openNewReminder = () => {
    setReminderForm({ title:'', subtitle:'', icon:'📣', link:'', imageUrl:'', showFrom:'', showUntil:'' });
    setReminderImageFile(null);
    setReminderMsg('');
    setReminderModal('new');
  };
  const openEditReminder = (r) => {
    setReminderForm({ title:r.title||'', subtitle:r.subtitle||'', icon:r.icon||'📣', link:r.link||'', imageUrl:r.imageUrl||'', showFrom:r.showFrom||'', showUntil:r.showUntil||'' });
    setReminderImageFile(null);
    setReminderMsg('');
    setReminderModal(r);
  };
  const saveReminder = async () => {
    if (!reminderForm.title.trim()) { setReminderMsg('請填寫標題'); return; }
    setReminderSaving(true);
    setReminderMsg('');
    try {
      let payload = reminderForm;
      if (reminderImageFile) {
        const up = await uploadReminderImage(reminderImageFile);
        payload = { ...reminderForm, imageUrl: up.data.imageUrl };
      }
      if (reminderModal === 'new') {
        await createMemberReminder({ memberId: detail.member.id, ...payload });
      } else {
        await updateMemberReminder(reminderModal.id, payload);
      }
      setReminderModal(null);
      loadReminders(detail.member.id);
      showBanner(reminderModal === 'new' ? '已新增提醒' : '已更新提醒');
    } catch (err) {
      setReminderMsg(err.response?.data?.message || '儲存失敗');
    } finally {
      setReminderSaving(false);
    }
  };
  const handleDeleteReminder = async (r) => {
    if (!window.confirm(`確定要刪除這則提醒「${r.title}」嗎？會員首頁將立即看不到。`)) return;
    try {
      await deleteMemberReminder(r.id);
      setReminders(list => list.filter(x => x.id !== r.id));
      showBanner('已刪除提醒');
    } catch (err) {
      alert(err.response?.data?.message || '刪除失敗');
    }
  };

  // ⚠️ 由編輯儲存、退回聲明書/墜測、登記墜測結果等多個動作觸發，同一會員連續快速處理多個動作時
  // 序號防過期回應覆蓋剛完成動作後的最新會員詳情。
  const reloadDetailSeqRef = useRef(0);
  const reloadDetail = async () => {
    if (!detail?.member?.id) return;
    const seq = ++reloadDetailSeqRef.current;
    try {
      const res = await getMember(detail.member.id);
      if (seq !== reloadDetailSeqRef.current) return;
      setDetail(res.data);
      const updatedMember = res.data.member;
      if (updatedMember) {
        setMembers(prev => prev.map(m =>
          m.id === updatedMember.id
            ? { ...m, ...updatedMember, waiverSigned: res.data.waiver?.isComplete || false }
            : m
        ));
      }
    } catch {}
  };

  const handleEditSave = async () => {
    setEditSaving(true); setEditMsg('');
    try {
      await client.put('/members/' + selected.id, { notes: editForm.notes || '' });
      await reloadDetail();
      setShowEdit(false);
    } catch(err) { setEditMsg(err.response?.data?.message || '更新失敗'); }
    finally { setEditSaving(false); }
  };

  // 下載會員名單（XLSX，含最後兩次入場時間）；super_admin 依頂部場館，否則鎖自己館
  const handleDownload = async () => {
    setDownloading(true);
    try {
      const params = staff?.role === 'super_admin' && viewGym ? { gymId: viewGym } : {};
      const res = await client.get('/members/download', { responseType: 'blob', params });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `members_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (err) {
      alert('下載失敗：' + (err.response?.data?.message || err.message));
    } finally { setDownloading(false); }
  };

  // 刪除會員（僅 super_admin）：一併刪其子帳號
  const handleDeleteMember = async () => {
    if (!detail?.member?.id) return;
    setDeleteLoading(true); setDeleteMsg('');
    try {
      const res = await client.delete('/members/' + detail.member.id);
      const removedIds = [detail.member.id, ...(res.data?.deletedChildren || []).map(c => c.id)];
      setMembers(prev => prev.filter(m => !removedIds.includes(m.id)));
      setDeleteModal(false); setSelected(null); setDetail(null);
    } catch (err) {
      setDeleteMsg(err.response?.data?.message || '刪除失敗');
    } finally { setDeleteLoading(false); }
  };

    const openWaiverView = async () => {
    setModalMsg(''); setWaiverData(null);
    try {
      const res = await getMemberWaiver(detail.member.id);
      setWaiverData(res.data.waiver);
      setWaiverModal('view');
    } catch { setModalMsg('無法載入 Waiver 資料'); }
  };

  const openWaiverReset = () => { setResetReason(''); setModalMsg(''); setWaiverModal('reset'); };

  const handleWaiverReset = async () => {
    if (!resetReason.trim()) { setModalMsg('請填寫退回原因'); return; }
    setModalLoading(true);
    try {
      await resetMemberWaiver(detail.member.id, resetReason);
      setWaiverModal(null);
      await reloadDetail();
      showBanner('Waiver 已退回，會員需重新簽署');
    } catch (err) { setModalMsg(err.response?.data?.message || '操作失敗'); }
    finally { setModalLoading(false); }
  };

  const openFallTestView = async () => {
    setModalMsg(''); setFallTestSigData(null);
    try {
      const res = await getStaffFallTestSignature(detail.member.id);
      setFallTestSigData(res.data.signature);
      setFallTestModal('view');
    } catch { setModalMsg('無法載入同意書資料'); }
  };

  const openFallTestReset = () => { setResetReason(''); setModalMsg(''); setFallTestModal('reset'); };

  const handleFallTestReset = async () => {
    if (!resetReason.trim()) { setModalMsg('請填寫退回原因'); return; }
    setModalLoading(true);
    try {
      await resetFallTestSignature(detail.member.id, resetReason);
      setFallTestModal(null);
      await reloadDetail();
      showBanner('墜落測驗同意書已退回，會員需重新簽署');
    } catch (err) { setModalMsg(err.response?.data?.message || '操作失敗'); }
    finally { setModalLoading(false); }
  };

  const openFallTestRecord = () => { setFallTestResult(detail.hasFallTestSignature ? 'passed' : 'failed'); setFallTestNotes(''); setModalMsg(''); setFallTestModal('record'); };

  const handleFallTestRecord = async () => {
    setModalLoading(true);
    try {
      await recordFallTestResult({ memberId: detail.member.id, result: fallTestResult, notes: fallTestNotes });
      setFallTestModal(null);
      await reloadDetail();
      // 同步更新列表的 fallTestPassed 欄位
      if (fallTestResult === 'passed') {
        setMembers(prev => prev.map(m =>
          m.id === detail.member.id ? { ...m, fallTestPassed: true } : m
        ));
      }
      showBanner(`墜落測驗結果已登記：${fallTestResult === 'passed' ? '通過' : '未通過'}`);
    } catch (err) { setModalMsg(err.response?.data?.message || '操作失敗'); }
    finally { setModalLoading(false); }
  };
  const isMinor = (birthday) => {
    return dayjs().diff(dayjs(birthday), 'year') < 18;
  };

  return (
    <div style={{ padding: isMobile ? 12 : 20, minHeight:'100vh', background:'#F7F3F3', boxSizing:'border-box' }}>

      {/* 分頁 */}
      <SegmentedTabs wrap value={view} onChange={switchView} style={{ marginBottom:14 }} tabs={[
        { key:'search',  label:'會員查詢' },
        { key:'vip',     label:'VIP' },
        { key:'team',    label:'紅石隊員' },
        { key:'passes',  label:'定期票' },
        { key:'courses', label:'課程學員' },
      ]} />

      {view === 'vip' && <VipPage embedded section="vip" />}
      {view === 'team' && <VipPage embedded section="team" />}
      {view === 'passes' && (
        <RowMemberList loading={listLoading} searchPlaceholder="搜尋會員姓名"
          groups={(passList || []).map(g => ({ key: g.passTypeId || g.passTypeName, title: g.passTypeName, members: g.members }))}
          headerExtra={isManagerRole ? () => (
            <button onClick={handleDownloadActivePasses} disabled={apDownloading}
              style={{ height:34, padding:'0 12px', borderRadius:8, border:'1px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
              {apDownloading ? '下載中...' : '⬇ 下載 Excel'}
            </button>
          ) : null} />
      )}
      {view === 'courses' && (
        <>
          <RowMemberList loading={listLoading} searchPlaceholder="搜尋會員姓名" groupFilterLabel="全部班別"
            groups={(courseList || []).map(g => ({
              key: g.courseId, title: g.courseName, members: g.members, gymId: g.gymId, courseId: g.courseId, courseName: g.courseName, sessionStats: g.sessionStats,
              range: g.practiceStart && g.practiceEnd ? `${dayjs(g.practiceStart).format('MM/DD')}–${dayjs(g.practiceEnd).format('MM/DD')}` : (g.practiceEnd ? `至 ${dayjs(g.practiceEnd).format('MM/DD')}` : ''),
            }))}
            headerExtra={isManagerRole ? (gSel) => (
              <>
                <button onClick={() => handleDownloadCourseStudents(gSel || null)} disabled={csDownloading}
                  style={{ height:34, padding:'0 12px', borderRadius:8, border:'1px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                  {csDownloading ? '下載中...' : gSel ? '⬇ 下載此班別名單' : '⬇ 下載總表'}
                </button>
              </>
            ) : null}
            renderRowExtra={(m, g) => m.isWaitlist ? null : m.refunded ? (
              // 已退費：僅保留「詳細」供查詢原始報名資料，金額編輯／開立發票已無意義（款項已退、發票已自動作廢）
              isManagerRole ? (
                <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                  style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                  詳細
                </button>
              ) : null
            ) : (
              <>
                <ReceivedAmountEditor member={m} editable={isManagerRole} stationVisible={isStationContext} onSaved={applyReceivedAmountEdit} />
                {isManagerRole && (
                  <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                    style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                    詳細
                  </button>
                )}
                {/* 開立發票：站台/值班比照後端 requireManagerOrStation 一併開放（原本只有管理員看得到） */}
                {(isManagerRole || isStationContext) && (m.invoiceNo || (m.receivedAmount ?? 0) > 0) && (
                  <InvoiceButtonView invoiceNo={m.invoiceNo}
                    onClick={() => setInvoiceTarget({ ...m, courseId: g.courseId, courseName: g.courseName, gymId: g.gymId })} />
                )}
              </>
            )}
          />
          {invoiceTarget && (
            <InvoiceIssuer
              gymId={invoiceTarget.gymId}
              sourceType="course"
              refId={invoiceTarget.enrollmentId}
              memberId={invoiceTarget.memberId}
              memberName={invoiceTarget.memberName}
              paymentMethod={invoiceTarget.paymentMethod}
              title={invoiceTarget.memberName || ''}
              subtitle={`${invoiceTarget.courseName || ''}${invoiceTarget.memberPhone ? ` · ${invoiceTarget.memberPhone}` : ''}`}
              feeInfo={invoiceTarget.fee != null
                ? `報名費用 NT$${invoiceTarget.fee}`
                  + (invoiceTarget.memberPaidAmount != null ? `　會員自報 NT$${invoiceTarget.memberPaidAmount}` : '')
                  + (invoiceTarget.confirmedAmount != null ? `　店員核對 NT$${invoiceTarget.confirmedAmount}` : '')
                : null}
              defaultItemName={invoiceTarget.courseName || '課程費用'}
              defaultAmount={invoiceTarget.receivedAmount ?? invoiceTarget.confirmedAmount ?? invoiceTarget.memberPaidAmount ?? invoiceTarget.fee ?? 0}
              onClose={closeInvoiceTarget}
              listInvoices={() => getCourseInvoices(invoiceTarget.enrollmentId ? { enrollmentId: invoiceTarget.enrollmentId } : { memberId: invoiceTarget.memberId, courseId: invoiceTarget.courseId }).then(r => r.data.invoices || [])}
              createInvoice={(payload) => createCourseInvoice({
                enrollmentId: invoiceTarget.enrollmentId, memberId: invoiceTarget.memberId, memberName: invoiceTarget.memberName,
                courseId: invoiceTarget.courseId, courseName: invoiceTarget.courseName, gymId: invoiceTarget.gymId,
                ...payload,
              }).then(r => r.data.invoice)}
              voidInvoiceFn={(id) => voidCourseInvoice(id)}
            />
          )}
          {regDetailTarget && (
            <CourseRegDetailModal r={regDetailTarget} onClose={() => setRegDetailTarget(null)}
              editable={isManagerRole}
              onSaveAmount={async (num) => {
                await updateReceivedAmount(regDetailTarget.enrollmentId, num);
                applyReceivedAmountEdit(regDetailTarget.enrollmentId, num);
                setRegDetailTarget(t => t ? { ...t, receivedAmount: num, receivedAmountOverride: num } : t);
              }}
              onCorrected={() => { setRegDetailTarget(null); getActiveCourseStudents(reportGymId).then(r => setCourseList(r.data.courses || [])).catch(() => {}); }} />
          )}

          {/* 歷史開課資料（已過期梯次）：排在最後、預設收合，展開後下拉選擇單一梯次查看 */}
          <div style={{ marginTop:20, borderTop:'1px solid #E8D5D5', paddingTop:14 }}>
            <button onClick={toggleHistory}
              style={{ display:'flex', alignItems:'center', gap:6, background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600, color:'#8B1A1A', padding:0 }}>
              <span style={{ display:'inline-block', transition:'transform .15s', transform: historyOpen ? 'rotate(90deg)' : 'none' }}>▶</span>
              📜 歷史開課資料（已過期梯次）
            </button>
            {historyOpen && (
              <div style={{ marginTop:12 }}>
                {historyListLoading ? (
                  <div style={{ fontSize:13, color:'#999' }}>載入中...</div>
                ) : (
                  <>
                    <select value={historyCourseId} onChange={e => selectHistoryCourse(e.target.value)}
                      style={{ height:38, borderRadius:8, border:'1px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a', maxWidth:420, width:'100%' }}>
                      <option value="">請選擇已過期梯次（共 {(historyList || []).length} 筆）</option>
                      {(historyList || []).map(c => (
                        <option key={c.courseId} value={c.courseId}>
                          {c.courseName}（{c.practiceStart ? dayjs(c.practiceStart).format('YYYY/MM/DD') : ''}–{c.practiceEnd ? dayjs(c.practiceEnd).format('YYYY/MM/DD') : ''}，{c.count} 人）
                        </option>
                      ))}
                    </select>
                    {(historyList || []).length === 0 && <div style={{ fontSize:12, color:'#999', marginTop:8 }}>目前沒有已過期的歷史開課資料</div>}
                    {historyDetailLoading && <div style={{ fontSize:13, color:'#999', marginTop:12 }}>載入中...</div>}
                    {!historyDetailLoading && historyDetail && (
                      <div style={{ marginTop:12 }}>
                        <RowMemberList loading={false} searchPlaceholder="搜尋會員姓名"
                          groups={[{
                            key: historyDetail.courseId, title: historyDetail.courseName, members: historyDetail.members,
                            gymId: historyDetail.gymId, courseId: historyDetail.courseId, courseName: historyDetail.courseName, sessionStats: historyDetail.sessionStats,
                            range: historyDetail.practiceStart && historyDetail.practiceEnd ? `${dayjs(historyDetail.practiceStart).format('MM/DD')}–${dayjs(historyDetail.practiceEnd).format('MM/DD')}` : '',
                          }]}
                          headerExtra={isManagerRole ? () => (
                            <button onClick={() => handleDownloadCourseStudents(historyDetail.courseId)} disabled={csDownloading}
                              style={{ height:34, padding:'0 12px', borderRadius:8, border:'1px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                              {csDownloading ? '下載中...' : '⬇ 下載此班別名單'}
                            </button>
                          ) : null}
                          renderRowExtra={(m, g) => m.isWaitlist ? null : m.refunded ? (
                            isManagerRole ? (
                              <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                                style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                                詳細
                              </button>
                            ) : null
                          ) : (
                            <>
                              <ReceivedAmountEditor member={m} editable={isManagerRole} stationVisible={isStationContext} onSaved={applyReceivedAmountEdit} />
                              {isManagerRole && (
                                <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                                  style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                                  詳細
                                </button>
                              )}
                              {(isManagerRole || isStationContext) && (m.invoiceNo || (m.receivedAmount ?? 0) > 0) && (
                                <InvoiceButtonView invoiceNo={m.invoiceNo}
                                  onClick={() => setInvoiceTarget({ ...m, courseId: g.courseId, courseName: g.courseName, gymId: g.gymId })} />
                              )}
                            </>
                          )}
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* 尚未開課資料總表（practiceStart > today）：已報名/已收款但入館效期還沒開始的梯次，
              預設收合、展開後一次顯示全部梯次（與「效期內」總表同樣呈現方式，非逐一下拉挑選） */}
          <div style={{ marginTop:20, borderTop:'1px solid #E8D5D5', paddingTop:14 }}>
            <button onClick={toggleFuture}
              style={{ display:'flex', alignItems:'center', gap:6, background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600, color:'#8B1A1A', padding:0 }}>
              <span style={{ display:'inline-block', transition:'transform .15s', transform: futureOpen ? 'rotate(90deg)' : 'none' }}>▶</span>
              📅 尚未開課資料總表（未來梯次，已報名學員）
            </button>
            {futureOpen && (
              <div style={{ marginTop:12 }}>
                {futureListLoading ? (
                  <div style={{ fontSize:13, color:'#999' }}>載入中...</div>
                ) : (futureList || []).length === 0 ? (
                  <div style={{ fontSize:12, color:'#999' }}>目前沒有尚未開課、且已有學員報名的梯次</div>
                ) : (
                  <RowMemberList loading={false} searchPlaceholder="搜尋會員姓名" groupFilterLabel="全部班別"
                    groups={(futureList || []).map(g => ({
                      key: g.courseId, title: g.courseName, members: g.members, gymId: g.gymId, courseId: g.courseId, courseName: g.courseName, sessionStats: g.sessionStats,
                      range: g.practiceStart && g.practiceEnd ? `${dayjs(g.practiceStart).format('MM/DD')}–${dayjs(g.practiceEnd).format('MM/DD')}` : (g.practiceStart ? `${dayjs(g.practiceStart).format('MM/DD')} 起` : ''),
                    }))}
                    headerExtra={isManagerRole ? (gSel) => (
                      <button onClick={() => handleDownloadFutureCourseStudents(gSel || null)} disabled={csDownloading}
                        style={{ height:34, padding:'0 12px', borderRadius:8, border:'1px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                        {csDownloading ? '下載中...' : gSel ? '⬇ 下載此班別名單' : '⬇ 下載總表'}
                      </button>
                    ) : null}
                    renderRowExtra={(m, g) => m.isWaitlist ? null : m.refunded ? (
                      isManagerRole ? (
                        <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                          style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                          詳細
                        </button>
                      ) : null
                    ) : (
                      <>
                        <ReceivedAmountEditor member={m} editable={isManagerRole} stationVisible={isStationContext} onSaved={applyReceivedAmountEdit} />
                        {isManagerRole && (
                          <button onClick={() => setRegDetailTarget({ ...m, courseName: g.courseName, range: g.range })}
                            style={{ height:26, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
                            詳細
                          </button>
                        )}
                        {(isManagerRole || isStationContext) && (m.invoiceNo || (m.receivedAmount ?? 0) > 0) && (
                          <InvoiceButtonView invoiceNo={m.invoiceNo}
                            onClick={() => setInvoiceTarget({ ...m, courseId: g.courseId, courseName: g.courseName, gymId: g.gymId })} />
                        )}
                      </>
                    )}
                  />
                )}
              </div>
            )}
          </div>
        </>
      )}

      {view === 'search' && (
      <div style={{ display: isMobile ? 'block' : 'grid', gridTemplateColumns:'1fr 420px', gap:16, boxSizing:'border-box' }}>

      {/* 左側：搜尋 + 列表 */}
      <div>
        <div style={{ background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', padding:16, marginBottom:14 }}>
          <form onSubmit={handleSearch} style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <input
              value={query} onChange={e => setQuery(e.target.value)}
              placeholder="搜尋姓名或電話號碼..."
              style={{ flex:'1 1 160px', minWidth:0, height:40, borderRadius:8, border:'1px solid #E8D5D5', padding:'0 14px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}
            />
            <button type="submit"
              style={{ height:40, padding:'0 18px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '搜尋中...' : '搜尋'}
            </button>
            {(staff?.role === 'super_admin' || staff?.role === 'gym_manager') && (
              <button type="button" onClick={handleDownload} disabled={downloading}
                title="下載會員名單（含最後兩次入場時間）"
                style={{ height:40, padding:'0 14px', borderRadius:8, background:'#fff', color:'#6b6b6b', border:'1px solid #E8D5D5', fontSize:13, fontWeight:500, cursor: downloading?'wait':'pointer', whiteSpace:'nowrap' }}>
                {downloading ? '下載中…' : '⬇ 下載名單'}
              </button>
            )}
          </form>
        </div>

        <div style={{ background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', overflow:'hidden' }}>
          {members.length === 0 ? (
            <div style={{ padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
              輸入姓名或電話搜尋會員
            </div>
          ) : (
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
              <thead>
                <tr style={{ background:'#FBF5F5' }}>
                  <th style={{ padding:'9px 16px', textAlign:'left', fontWeight:500, color:'#999', fontSize:11 }}>會員</th>
                  {!isMobile && <th style={{ padding:'9px 16px', textAlign:'left', fontWeight:500, color:'#999', fontSize:11 }}>會員身份</th>}
                  <th style={{ padding:'9px 16px', textAlign:'left', fontWeight:500, color:'#999', fontSize:11 }}>Waiver</th>
                  <th style={{ padding:'9px 16px', textAlign:'left', fontWeight:500, color:'#999', fontSize:11 }}>墜落測驗</th>
                  {!isMobile && <th style={{ padding:'9px 16px', textAlign:'left', fontWeight:500, color:'#999', fontSize:11 }}>加入日期</th>}
                </tr>
              </thead>
              <tbody>
                {members.map(m => (
                  <tr key={m.id}
                    onClick={() => handleSelect(m)}
                    style={{ borderTop:'1px solid #F5EFEF', cursor:'pointer', background: selected?.id === m.id ? '#FBF5F5' : 'transparent' }}>
                    <td style={{ padding:'12px 16px' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                        <div style={{ width:32, height:32, borderRadius:'50%', background:'#F5E8E8', color:'#8B1A1A', display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, fontWeight:600, flexShrink:0 }}>
                          {m.name?.[0]}
                        </div>
                        <div>
                          <div style={{ fontWeight:500, display:'flex', alignItems:'center', gap:6 }}>
                            {m.name}
                            {m.isMinor && <Tag type="blue">未成年</Tag>}
                            {m.isChildAccount && <Tag type="gray">子會員</Tag>}
                          </div>
                          <div style={{ fontSize:11, color:'#999', marginTop:1, fontFamily:'monospace' }}>{m.phone}</div>
                        </div>
                      </div>
                    </td>
                    {!isMobile && (
                      <td style={{ padding:'12px 16px' }}>
                        <Tag type={m.memberType==='vip'?'blue':m.memberType==='climbing_team'?'purple':m.memberType==='child'?'warn':m.memberType==='student'?'ok':'gray'}>
                          {{general:'一般', child:'兒童', student:'學生', vip:'VIP', climbing_team:'攀岩隊員'}[m.memberType] || '一般'}
                        </Tag>
                      </td>
                    )}
                    <td style={{ padding:'12px 16px' }}>
                      {m.waiverSigned
                        ? <Tag type="ok">已簽署</Tag>
                        : <Tag type="red">未完成</Tag>}
                    </td>
                    <td style={{ padding:'12px 16px' }}>
                      {(() => {
                        // fallTestPassed 是「曾經通過」的一次性寫死旗標，過期後不會被清掉——
                        // 要用 fallTestExpiresAt 跟今天比較才能正確分辨「已過期」（2026-09-03 踩雷：
                        // 0918529058 過期後仍被列表顯示成已通過，誤導核對）。
                        const expSec = m.fallTestExpiresAt?._seconds ?? m.fallTestExpiresAt?.seconds;
                        const isExpired = m.fallTestPassed && expSec && dayjs(expSec * 1000).isBefore(dayjs(), 'day');
                        if (m.fallTestPassed && !isExpired) return <Tag type="ok">已通過</Tag>;
                        if (isExpired) return <Tag type="warn">已過期</Tag>;
                        return <Tag type="red">未通過</Tag>;
                      })()}
                    </td>
                    {!isMobile && (
                      <td style={{ padding:'12px 16px', fontSize:12, color:'#999' }}>
                        {m.createdAt ? dayjs(m.createdAt?._seconds ? m.createdAt._seconds*1000 : m.createdAt).format('YYYY/MM/DD') : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* 桌機：紀錄查詢在左欄下方 */}
        {!isMobile && selected && detail && (
          <div style={{ background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', padding:16, marginTop:16 }}>
            <div style={{ fontSize:14, fontWeight:600, marginBottom:14 }}>📋 {selected.name} 的紀錄查詢</div>
            {recordsLoading && <div style={{ textAlign:'center', color:'#999', padding:24 }}>載入中...</div>}
            {!recordsLoading && memberRecords && <MemberRecords records={memberRecords} />}
            {!recordsLoading && !memberRecords && <div style={{ textAlign:'center', color:'#ccc', padding:24, fontSize:13 }}>紀錄載入失敗，請重新點選會員</div>}
          </div>
        )}
      </div>

      {/* 右側：詳情 */}
      <div style={isMobile && selected ? {
        position:'fixed', inset:0, background:'#fff', zIndex:100, overflowY:'auto', WebkitOverflowScrolling:'touch',
        padding:'16px 16px calc(96px + env(safe-area-inset-bottom))'   // 底部留白避開固定導覽列、確保最後一顆鈕可捲到
      } : {
        background:'#fff', borderRadius:12, border:'1px solid #E8D5D5', padding:16, alignSelf:'start', position:'sticky', top:20
      }}>
        {isMobile && selected && (
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:16, paddingBottom:12, borderBottom:'0.5px solid #E8D5D5' }}>
            <button onClick={() => setSelected(null)}
              style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#8B1A1A' }}>←</button>
            <span style={{ fontWeight:600, fontSize:15 }}>會員詳情</span>
          </div>
        )}
        {!selected ? (
          <div style={{ padding:'40px 0', textAlign:'center', color:'#999', fontSize:13 }}>
            <div style={{ fontSize:32, marginBottom:8, opacity:.3 }}>👤</div>
            點選左方會員查看詳情
          </div>
        ) : detailLoading ? (
          <div style={{ padding:'40px 0', textAlign:'center', color:'#999' }}>載入中...</div>
        ) : detail ? (
          <>
            {/* 頭像 + 姓名 */}
            <div style={{ textAlign:'center', marginBottom:16 }}>
              <div style={{ width:52, height:52, borderRadius:'50%', background:'#F5E8E8', color:'#8B1A1A', display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, fontWeight:600, margin:'0 auto 8px' }}>
                {detail.member?.name?.[0]}
              </div>
              <div style={{ fontWeight:600, fontSize:16 }}>{detail.member?.name}</div>
              <div style={{ fontSize:12, color:'#999', marginTop:3, fontFamily:'monospace' }}>{detail.member?.phone}</div>
              <div style={{ display:'flex', gap:6, justifyContent:'center', marginTop:8, flexWrap:'wrap' }}>
                {detail.member?.isMinor && <Tag type="blue">未成年</Tag>}
                {detail.member?.isTeamMember && <Tag type="warn">🏔️ 隊員</Tag>}
                {(detail.member?.blockReasons || []).map(r => {
                  const label = { waiver_unsigned:'待簽風險安全聲明', parent_waiver_pending:'待法定代理人簽署', fall_test_required:'待通過墜落測驗', fall_test_expired:'墜測已過期・待重新測驗', email_unverified:'待驗證 Email' }[r] || r;
                  return <Tag key={r} type="red">⚠️ {label}</Tag>;
                })}
              </div>
            </div>

            {/* 基本資訊 */}
            {[
              { label:'暱稱', value: detail.member?.nickname },
              { label:'生日', value: detail.member?.birthday },
              { label:'Email', value: detail.member?.email },
              { label:'性別', value: detail.member?.gender === 'male' ? '男' : detail.member?.gender === 'female' ? '女' : '不公開' },
              { label:'緊急聯絡人', value: detail.member?.emergencyContact || '—' },
            ].map(r => (
              <div key={r.label} style={{ display:'flex', justifyContent:'space-between', padding:'8px 0', borderBottom:'1px solid #F5EFEF', fontSize:13 }}>
                <span style={{ color:'#6b6b6b' }}>{r.label}</span>
                <span style={{ fontWeight:500 }}>{r.value || '—'}</span>
              </div>
            ))}

            {/* 尚未完成註冊（Email 未驗證或待家長簽署）→ 櫃檯可修正聯絡資料；可改哪些欄位由後端判斷 */}
            {(detail.member?.emailVerified === false || (detail.waiver?.parentRequired && !detail.waiver?.parentSignedAt && !detail.waiver?.isComplete)) && (
              <div style={{ padding:'8px 0', textAlign:'right' }}>
                <button onClick={() => setShowContactFix(true)} style={{ fontSize:12, padding:'4px 10px', borderRadius:6, border:'0.5px solid #B5762B', background:'#FFF8EE', color:'#B5762B', cursor:'pointer' }}>✏️ 修正聯絡資料（Email／家長 Email／電話）</button>
              </div>
            )}

            <div style={{ padding:'6px 0', borderBottom:'1px solid #F5EFEF', fontSize:13 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span style={{ color:'#6b6b6b' }}>異動紀錄（姓名／生日／Email／電話）</span>
                <button onClick={toggleChangeLogs} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', cursor:'pointer' }}>{changeLogs ? '收起' : '查看'}</button>
              </div>
              {changeLogsErr && <div style={{ color:'#A32D2D', fontSize:12, marginTop:6 }}>{changeLogsErr}</div>}
              {changeLogs && (changeLogs.length === 0
                ? <div style={{ color:'#999', fontSize:12, marginTop:6 }}>尚無異動紀錄（2027/1/1 起開始記錄）</div>
                : changeLogs.map((l, i) => (
                  <div key={i} style={{ fontSize:12, marginTop:6, lineHeight:1.6, color:'#444' }}>
                    <span style={{ color:'#999' }}>{dayjs(l.at).format('YYYY/MM/DD HH:mm')}　{l.by}</span><br/>
                    {({ name:'姓名', birthday:'生日', email:'Email', phone:'電話', parentEmail:'家長 Email' }[l.field] || l.field)}：{l.before || '—'} → {l.after || '—'}
                  </div>
                )))}
            </div>

            {detail.member?.notes ? (
              <div style={{ marginTop:10, padding:'10px 12px', background:'#FBF5F5', borderRadius:8, marginBottom:8 }}>
                <div style={{ fontSize:11, color:'#6b6b6b', fontWeight:600, marginBottom:4 }}>備註</div>
                <div style={{ fontSize:13, color:'#333', whiteSpace:'pre-wrap' }}>{detail.member.notes}</div>
              </div>
            ) : null}

            {/* Waiver */}
            <div style={{ padding:'10px 0', borderBottom:'1px solid #F5EFEF', fontSize:13 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom: detail.waiver?.isComplete ? 6 : 0 }}>
                <span style={{ color:'#6b6b6b' }}>Waiver</span>
                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                  {detail.waiver?.isComplete
                    ? <Tag type="ok">已完成</Tag>
                    : detail.waiver?.parentRequired && !detail.waiver?.parentSignedAt
                      ? <Tag type="warn">法定代理人待簽</Tag>
                      : <Tag type="red">未簽署</Tag>}
                  {detail.waiver?.isComplete && (
                    <button onClick={openWaiverView} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', cursor:'pointer' }}>檢視副本</button>
                  )}
                  {detail.waiver?.isComplete && isAdmin && (
                    detail.latestFallTest?.result === 'passed'
                      ? <span title="墜落測驗已通過，文件已鎖定，避免誤觸" style={{ fontSize:11, color:'#999' }}>🔒 已鎖定</span>
                      : <button onClick={openWaiverReset} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #A32D2D', background:'#fff', color:'#A32D2D', cursor:'pointer' }}>退回重簽</button>
                  )}
                </div>
              </div>
            </div>

            {/* 墜落測驗 */}
            <div style={{ padding:'10px 0', borderBottom:'1px solid #F5EFEF', fontSize:13 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', flexWrap:'wrap', gap:6 }}>
                <span style={{ color:'#6b6b6b' }}>墜落測驗</span>
                <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap', justifyContent:'flex-end' }}>
                  {detail.latestFallTest
                    ? <Tag type={detail.latestFallTest.result === 'passed' ? 'ok' : 'red'}>
                        {detail.latestFallTest.result === 'passed' ? '已通過' : '未通過'}
                      </Tag>
                    : <Tag type="red">未測驗</Tag>}
                  {detail.member?.fallTestScheduleSkipped && detail.latestFallTest?.result !== 'passed' && (
                    <span title="會員已宣告不入場攀爬、暫不安排墜落測驗（僅影響 App 顯示；入場仍擋到通過為止）"
                      style={{ fontSize:11, fontWeight:600, padding:'2px 8px', borderRadius:6, background:'#F0F0F0', color:'#666' }}>
                      🚫 暫不安排（不入場攀爬）
                    </span>
                  )}
                  {detail.hasFallTestSignature && (
                    <button onClick={openFallTestView} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', cursor:'pointer' }}>檢視同意書</button>
                  )}
                  {detail.hasFallTestSignature && isAdmin && (
                    detail.latestFallTest?.result === 'passed'
                      ? <span title="墜落測驗已通過，文件已鎖定，避免誤觸" style={{ fontSize:11, color:'#999' }}>🔒 已鎖定</span>
                      : <button onClick={openFallTestReset} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #A32D2D', background:'#fff', color:'#A32D2D', cursor:'pointer' }}>退回重簽</button>
                  )}
                  {isAdmin && (
                    <button onClick={openFallTestRecord} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #185FA5', background:'#fff', color:'#185FA5', cursor:'pointer' }}>登記結果</button>
                  )}
                </div>
              </div>
              {detail.latestFallTest?.result === 'passed' && (
                <div style={{ marginTop:6, fontSize:11, color:'#6b6b6b', display:'flex', gap:12, flexWrap:'wrap' }}>
                  <span>測驗日期：{dayjs((detail.latestFallTest.testedAt?._seconds || 0) * 1000).format('YYYY-MM-DD')}</span>
                  {(detail.latestFallTest.currentExpiresAt || detail.latestFallTest.expiresAt) && (() => {
                    const raw = detail.latestFallTest.currentExpiresAt || detail.latestFallTest.expiresAt;
                    const expiryDate = raw?._seconds ? dayjs(raw._seconds * 1000) : dayjs(raw);
                    const isExpired = dayjs().isAfter(expiryDate);
                    return (
                      <span style={{ color: isExpired ? '#A32D2D' : '#2D7D46' }}>
                        有效期限：{expiryDate.format('YYYY-MM-DD')}
                      </span>
                    );
                  })()}
                  {detail.latestFallTest.extensionCount > 0 && (
                    <span style={{ color:'#185FA5' }}>已展延 {detail.latestFallTest.extensionCount} 次</span>
                  )}
                </div>
              )}
            </div>

            {/* 小蜘蛛人（等級＋制服領取） */}
            {detail.member?.id && <MemberSpiderSection memberId={detail.member.id} isAdmin={isAdmin} />}

            {/* 有效定期票 */}
            <div style={{ padding:'10px 0', borderBottom:'1px solid #F5EFEF' }}>
              <div style={{ fontSize:11, color:'#999', marginBottom:6, fontWeight:600, letterSpacing:.5 }}>有效票券</div>
              {(() => {
                const passes = detail.activePasses || [];
                const cards = detail.activeCards || [];
                const tickets = detail.activeSingleTickets || [];
                const bonuses = detail.activeBonuses || [];
                const kindLabel = { discount:'優惠卡', legacy:'舊折扣卡', black:'黑卡' };
                const ticketLabel = { single:'單次入場券', single_ticket:'單次入場券', experience:'體驗券', trial:'試上券' };
                const box = (bg, bd, fg) => ({ fontSize:12, background:bg, border:'1px solid '+bd, borderRadius:6, padding:'6px 10px', marginBottom:6 });
                if (!passes.length && !cards.length && !tickets.length && !bonuses.length)
                  return <div style={{ fontSize:12, color:'#999' }}>無有效票券</div>;
                return (<>
                  {passes.map(p => (
                    <div key={p.id} style={box('#F5F9F5','#B3DEC0')}>
                      <div style={{ fontWeight:500, color:'#2D7D46' }}>🎫 {p.passTypeName}</div>
                      <div style={{ color:'#6b6b6b', marginTop:2 }}>到期 {p.endDate}</div>
                    </div>
                  ))}
                  {cards.map(c => (
                    <div key={c.id} style={box('#FBF5F5','#E8D5D5')}>
                      <div style={{ fontWeight:500, color:'#8B1A1A' }}>{c.kind==='black'?'🖤 黑卡':'🎟️ 優惠卡'}{c.source==='transferred'?'（轉入）':''}</div>
                      <div style={{ color:'#6b6b6b', marginTop:2 }}>剩 {c.remainingCredits} 格 · 到期 {c.expiresAt || '無期限'}</div>
                    </div>
                  ))}
                  {tickets.map(t => {
                    const providerLabel = { linepay:'LinePay', jkopay:'街口', taiwanpay:'台灣Pay' }[t.paymentMethod] || t.paymentMethod;
                    return (
                    <div key={t.id} style={box('#E6F1FB','#B5D4F4')}>
                      <div style={{ fontWeight:500, color:'#185FA5' }}>🎟️ {ticketLabel[t.ticketType] || '單次入場券'}</div>
                      <div style={{ color:'#6b6b6b', marginTop:2 }}>{t.validDate ? '限當日 '+t.validDate : (t.expiresAt ? '有效至 '+t.expiresAt : '有效')}</div>
                      {t.paymentId && (
                        <div style={{ marginTop:6, display:'flex', alignItems:'center', gap:8 }}>
                          <span style={{ fontSize:11, color:'#888' }}>{providerLabel} 線上付款 NT${t.amount}</span>
                          <button onClick={() => { setRefundTicketModal(t); setRefundMsg(''); }}
                            style={{ height:22, padding:'0 8px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:10, cursor:'pointer' }}>
                            線上退款
                          </button>
                        </div>
                      )}
                    </div>
                    );
                  })}
                  {bonuses.map(b => (
                    <div key={b.id} style={box('#FFF8E6','#F0D890')}>
                      <div style={{ fontWeight:500, color:'#8A5A00' }}>🎁 紅利（免費入場一次）</div>
                      <div style={{ color:'#6b6b6b', marginTop:2 }}>到期 {b.expiresAt || '無期限'}</div>
                    </div>
                  ))}
                </>);
              })()}
            </div>

            {/* 子會員 */}
            {detail.children?.length > 0 && (
              <div style={{ padding:'10px 0' }}>
                <div style={{ fontSize:11, color:'#999', marginBottom:6, fontWeight:600, letterSpacing:.5 }}>子會員</div>
                {detail.children.map(c => (
                  <div key={c.id} style={{ fontSize:12, display:'flex', alignItems:'center', gap:8, padding:'5px 0' }}>
                    <div style={{ width:22, height:22, borderRadius:'50%', background:'#E6F1FB', color:'#185FA5', display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, fontWeight:600 }}>
                      {c.name[0]}
                    </div>
                    <span>{c.name}</span>
                    <span style={{ color:'#999' }}>{c.birthday}</span>
                    {c.isChildAccount !== false && (
                    <button onClick={() => { setPromotingChild(c); setPromoteForm({ phone:'', email:'', password:'' }); setPromoteMsg(''); }}
                      style={{ marginLeft:'auto', height:24, padding:'0 9px', borderRadius:6, background:'#fff', border:'0.5px solid #8B1A1A', color:'#8B1A1A', fontSize:10, cursor:'pointer' }}>
                      升級為正式會員
                    </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 首頁自訂提醒（會員 App 首頁「課程活動提醒」會混在同一份清單顯示；店員手動增減，不會自動產生） */}
            <div style={{ padding:'10px 0', borderTop:'1px solid #F5EFEF' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5 }}>🔔 首頁提醒</div>
                <button onClick={openNewReminder} style={{ fontSize:11, padding:'2px 8px', borderRadius:6, border:'0.5px solid #8B1A1A', background:'#fff', color:'#8B1A1A', cursor:'pointer' }}>＋ 新增</button>
              </div>
              {remindersLoading ? (
                <div style={{ fontSize:12, color:'#999' }}>載入中...</div>
              ) : reminders.length === 0 ? (
                <div style={{ fontSize:12, color:'#999' }}>尚無自訂提醒</div>
              ) : reminders.map(r => {
                const today = new Date().toISOString().slice(0,10);
                const expired = r.showUntil && r.showUntil < today;
                const pending = r.showFrom && r.showFrom > today;
                return (
                  <div key={r.id} style={{ fontSize:12, background: expired?'#F5F5F5':'#FBF5F5', borderRadius:8, padding:'8px 10px', marginBottom:6, opacity: expired?0.6:1 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:6 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:6, minWidth:0 }}>
                        {r.imageUrl && <img src={r.imageUrl} alt="" style={{ width:28, height:28, borderRadius:6, objectFit:'cover', flexShrink:0 }}/>}
                        <div style={{ fontWeight:600 }}>{!r.imageUrl && r.icon} {r.title}</div>
                      </div>
                      <div style={{ display:'flex', gap:4, flexShrink:0 }}>
                        <button onClick={() => openEditReminder(r)} style={{ fontSize:10, padding:'1px 6px', borderRadius:5, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', cursor:'pointer' }}>編輯</button>
                        <button onClick={() => handleDeleteReminder(r)} style={{ fontSize:10, padding:'1px 6px', borderRadius:5, border:'0.5px solid #A32D2D', background:'#fff', color:'#A32D2D', cursor:'pointer' }}>刪除</button>
                      </div>
                    </div>
                    {r.subtitle && <div style={{ color:'#666', marginTop:2 }}>{r.subtitle}</div>}
                    <div style={{ color:'#999', marginTop:3, fontSize:11 }}>
                      {r.showFrom || r.showUntil ? `顯示期間：${r.showFrom || '不限'} ～ ${r.showUntil || '不限'}` : '顯示期間：不限'}
                      {expired && <span style={{ color:'#A32D2D', marginLeft:6 }}>已過期</span>}
                      {pending && <span style={{ color:'#185FA5', marginLeft:6 }}>尚未開始</span>}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 手機：紀錄查詢（桌機版在左欄另有獨立卡片，此處僅手機顯示，避免桌機重複渲染） */}
            {isMobile && (
              <div style={{ background:'#FBF5F5', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginTop:14 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:12 }}>📋 {selected.name} 的紀錄查詢</div>
                {recordsLoading && <div style={{ textAlign:'center', color:'#999', padding:20 }}>載入中...</div>}
                {!recordsLoading && memberRecords && <MemberRecords records={memberRecords} />}
                {!recordsLoading && !memberRecords && <div style={{ textAlign:'center', color:'#ccc', padding:20, fontSize:13 }}>紀錄載入失敗，請重新點選會員</div>}
              </div>
            )}

            {/* 操作按鈕 */}
            <div style={{ display:'flex', gap:8, marginTop:14 }}>
              <button onClick={openEdit} style={{ flex:1, height:36, borderRadius:8, border:'1px solid #E8D5D5', background:'none', fontSize:12, color:'#6b6b6b', cursor:'pointer' }}>
                編輯資料
              </button>
            </div>
            {/* 刪除會員：僅系統管理員 */}
            {staff?.role === 'super_admin' && (
              <button onClick={() => { setDeleteMsg(''); setDeleteModal(true); }}
                style={{ width:'100%', height:34, marginTop:8, borderRadius:8, border:'1px solid #E3B7B7', background:'none', fontSize:12, color:'#A32D2D', cursor:'pointer' }}>
                刪除會員
              </button>
            )}
          </>
        ) : null}
      </div>

      {showContactFix && detail?.member && (
        <ContactFixModal memberId={detail.member.id} onClose={() => setShowContactFix(false)} onDone={reloadDetail} />
      )}

      {deleteModal && detail?.member && (
        <Modal title="刪除會員" onClose={() => !deleteLoading && setDeleteModal(false)}>
          <div style={{ background:'#FCEBEB', borderRadius:8, padding:'10px 14px', marginBottom:16, fontSize:13, color:'#A32D2D', lineHeight:1.7 }}>
            確定要刪除會員 <strong>{detail.member.name}</strong>（{detail.member.phone}）嗎？<br/>
            {(detail.children?.length > 0) && <>將<strong>一併刪除其 {detail.children.length} 位子帳號</strong>。<br/></>}
            此動作無法復原；入場／交易／票券等歷史紀錄仍會保留。
          </div>
          {deleteMsg && <div style={{ background:'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:12 }}>{deleteMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setDeleteModal(false)} disabled={deleteLoading}
              style={{ flex:1, height:42, borderRadius:8, border:'1px solid #E8D5D5', background:'none', fontSize:13, color:'#444', cursor:'pointer' }}>取消</button>
            <button onClick={handleDeleteMember} disabled={deleteLoading}
              style={{ flex:1, height:42, borderRadius:8, background:'#A32D2D', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor: deleteLoading?'wait':'pointer' }}>
              {deleteLoading ? '刪除中…' : '確認刪除'}
            </button>
          </div>
        </Modal>
      )}

      {promotingChild && (
        <Modal title={`升級為正式會員 — ${promotingChild.name}`} onClose={() => setPromotingChild(null)}>
          <div style={{ background:'#FAEEDA', borderRadius:8, padding:'10px 14px', marginBottom:16, fontSize:12, color:'#854F0B', lineHeight:1.6 }}>
            升級後，{promotingChild.name} 將擁有獨立的手機號碼與Email，可自行登入會員系統，不再共用家長帳號。與家長的關聯仍會保留作為歷史紀錄。
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>新手機號碼</label>
            <input type="tel" value={promoteForm.phone} onChange={e => setPromoteForm({...promoteForm, phone:e.target.value})}
              placeholder="0912345678"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>新Email</label>
            <input type="email" value={promoteForm.email} onChange={e => setPromoteForm({...promoteForm, email:e.target.value})}
              placeholder="you@example.com"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ marginBottom:20 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>密碼（選填，預設為手機末4碼）</label>
            <PasswordInput value={promoteForm.password} onChange={e => setPromoteForm({...promoteForm, password:e.target.value})}
              placeholder="至少8碼，留空則用手機末4碼"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          {promoteMsg && (
            <div style={{ background:'#FCEBEB', border:'0.5px solid #F5C4C4', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:14 }}>
              {promoteMsg}
            </div>
          )}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setPromotingChild(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handlePromote} disabled={promoteLoading || !promoteForm.phone || !promoteForm.email}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {promoteLoading ? '處理中...' : '確認升級'}
            </button>
          </div>
        </Modal>
      )}

      {/* 單次入場券線上退款確認 Modal */}
      {refundTicketModal && (() => {
        const providerLabel = { linepay:'LinePay', jkopay:'街口', taiwanpay:'台灣Pay' }[refundTicketModal.paymentMethod] || refundTicketModal.paymentMethod;
        return (
        <Modal title="線上退款確認" onClose={() => setRefundTicketModal(null)}>
          <div style={{ fontSize:13, color:'#444', lineHeight:1.7, marginBottom:16, textAlign:'left' }}>
            將透過 {providerLabel} 退款 API 把 <b>NT${refundTicketModal.amount}</b> 直接退回會員的 {providerLabel} 帳戶，此票券會同步作廢，此動作無法復原。
          </div>
          {refundMsg && (
            <div style={{ background:'#FCEBEB', border:'0.5px solid #F5C4C4', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:14 }}>
              {refundMsg}
            </div>
          )}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setRefundTicketModal(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleRefundTicket} disabled={refundLoading}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {refundLoading ? '處理中...' : '確認退款'}
            </button>
          </div>
        </Modal>
        );
      })()}

      {/* 編輯資料 Modal */}
      {showEdit && (
        <Modal title={`編輯資料 — ${selected?.name}`} onClose={() => setShowEdit(false)}>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#6b6b6b', display:'block', marginBottom:5 }}>備註（內部使用，會員不可見）</label>
            <textarea value={editForm.notes || ''} onChange={e => setEditForm(p => ({...p, notes: e.target.value}))} rows={4}
              placeholder="例：VIP客戶、特殊需求..." style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'vertical', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }} />
          </div>
          {editMsg && <div style={{ color:'#A32D2D', fontSize:12, marginBottom:10 }}>{editMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setShowEdit(false)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleEditSave} disabled={editSaving} style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              {editSaving ? '儲存中...' : '儲存備註'}
            </button>
          </div>
        </Modal>
      )}

      {/* Success Banner */}
      {successBanner && (
        <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#2D7D46', color:'#fff', borderRadius:10, padding:'10px 20px', fontSize:13, fontWeight:500, zIndex:300, boxShadow:'0 4px 16px rgba(0,0,0,0.15)' }}>
          ✓ {successBanner}
        </div>
      )}

      {/* Waiver 副本 Modal */}
      {waiverModal === 'view' && waiverData && (
        <Modal title="Waiver 副本" onClose={() => setWaiverModal(null)}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:12 }}>
            <div style={{ fontSize:12, color:'#999' }}>
              簽署時間：{waiverData.memberSignedAt ? dayjs(waiverData.memberSignedAt._seconds * 1000).format('YYYY/MM/DD HH:mm') : '-'}
            </div>
            <div style={{ display:'flex', flexShrink:0 }}>
            <button onClick={() => { const w=window.open('','_blank'); const fmt=(x)=>x?._seconds?new Date(x._seconds*1000).toLocaleString('zh-TW'):'-'; const body=waiverData.contentSnapshot?.zh||''; const memberSig=waiverData.memberSignatureUrl?'<img src="'+waiverData.memberSignatureUrl+'" style="max-width:300px">':''; const parentBlock=waiverData.parentSignatureUrl?('<h3>法定代理人簽名</h3><p style="color:#666;font-size:12px">'+(waiverData.parentName?'簽署人：'+waiverData.parentName+'（'+(waiverData.parentRelation||'法定代理人')+'）　':'')+'簽署時間：'+fmt(waiverData.parentSignedAt)+'</p><img src="'+waiverData.parentSignatureUrl+'" style="max-width:300px">'):''; w.document.write('<html><head><title>Waiver</title></head><body style="font-family:sans-serif;padding:24px;max-width:600px"><h2 style="color:#8B1A1A">紅石攀岩 Waiver</h2><p style="color:#666;font-size:12px">簽署時間：'+fmt(waiverData.memberSignedAt)+'</p><hr><pre style="white-space:pre-wrap;font-size:13px">'+body+'</pre><h3>'+(detail?.member?.isChildAccount?'法定代理人簽名':'本人簽名')+'</h3>'+memberSig+parentBlock+'</body></html>'); w.document.close(); w.print(); }}
              style={{ height:28, padding:'0 12px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:11, cursor:'pointer', flexShrink:0, marginLeft:8 }}>
              🖨️ 列印
            </button>
            <button onClick={async () => { try { await downloadFile('/members/__ID__/waiver/pdf'.replace('__ID__', detail.member.id), { filename: `風險安全聲明書_${detail?.member?.name || ''}_${dayjs().format('YYYYMMDD')}.pdf` }); } catch (e) { alert('下載 PDF 失敗：' + e.message); } }}
              style={{ height:28, padding:'0 12px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:11, cursor:'pointer', flexShrink:0, marginLeft:8 }}>
              ⬇️ 下載 PDF
            </button>
            </div>
          </div>
          {waiverData.contentSnapshot?.zh && (
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>聲明書內容</div>
              <div style={{ fontSize:12, color:'#333', lineHeight:1.8, whiteSpace:'pre-wrap', background:'#FBF5F5', borderRadius:8, padding:12, textAlign:'left', maxHeight:200, overflowY:'auto' }}>
                {waiverData.contentSnapshot.zh}
              </div>
            </div>
          )}
          {waiverData.memberSignatureUrl && (
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>{detail?.member?.isChildAccount ? '法定代理人簽名' : '本人簽名'}</div>
              <img src={waiverData.memberSignatureUrl} alt="簽名" style={{ width:'100%', maxWidth:340, border:'0.5px solid #E8D5D5', borderRadius:8 }} />
            </div>
          )}
          {waiverData.parentSignatureUrl && (
            <div>
              <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>法定代理人簽名</div>
              <img src={waiverData.parentSignatureUrl} alt="法定代理人簽名" style={{ width:'100%', maxWidth:340, border:'0.5px solid #E8D5D5', borderRadius:8 }} />
            </div>
          )}
        </Modal>
      )}

      {/* Waiver 退回重簽 Modal */}
      {waiverModal === 'reset' && (
        <Modal title="退回 Waiver 重簽" onClose={() => setWaiverModal(null)} width={420}>
          <div style={{ fontSize:13, color:'#A32D2D', marginBottom:12, lineHeight:1.6 }}>
            退回後會員下次入場時將需要重新簽署 Waiver。
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#6b6b6b', display:'block', marginBottom:5 }}>退回原因（必填，將記錄於後台）</label>
            <textarea value={resetReason} onChange={e => setResetReason(e.target.value)} rows={3}
              placeholder="例：簽名潦草無法辨識" style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'vertical', boxSizing:'border-box' }} />
          </div>
          {modalMsg && <div style={{ color:'#A32D2D', fontSize:12, marginBottom:10 }}>{modalMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setWaiverModal(null)} style={{ flex:1, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleWaiverReset} disabled={modalLoading} style={{ flex:2, height:38, borderRadius:8, background:'#A32D2D', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              {modalLoading ? '處理中...' : '確認退回'}
            </button>
          </div>
        </Modal>
      )}

      {/* 墜落測驗同意書副本 Modal */}
      {fallTestModal === 'view' && (
        <Modal title="墜落測驗同意書副本" onClose={() => setFallTestModal(null)}>
          {fallTestSigData ? (
            <>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:12 }}>
                <div style={{ fontSize:12, color:'#999' }}>
                  簽署時間：{fallTestSigData.signedAt ? dayjs(fallTestSigData.signedAt._seconds * 1000).format('YYYY/MM/DD HH:mm') : '-'}
                </div>
                <div style={{ display:'flex', flexShrink:0 }}>
                <button onClick={() => {
                  const w = window.open('', '_blank');
                  const t = fallTestSigData.signedAt ? new Date(fallTestSigData.signedAt._seconds*1000).toLocaleString('zh-TW') : '-';
                  const body = fallTestSigData.contentSnapshot?.zh || '';
                  const sig = fallTestSigData.signatureData ? '<img src="' + fallTestSigData.signatureData + '" style="max-width:300px;border:1px solid #ddd;border-radius:4px">' : '';
                  const gsig = fallTestSigData.guardianSignatureData ? '<h3>法定代理人簽名</h3><img src="' + fallTestSigData.guardianSignatureData + '" style="max-width:300px;border:1px solid #ddd;border-radius:4px">' : '';
                  w.document.write('<html><head><title>墜落測驗同意書</title></head><body style="font-family:sans-serif;padding:24px;max-width:600px"><h2 style="color:#8B1A1A">紅石攀岩 — 墜落測驗同意書</h2><p style="color:#666;font-size:12px">簽署時間：' + t + '</p><hr><pre style="white-space:pre-wrap;font-size:13px;line-height:1.8">' + body + '</pre><h3>' + (detail?.member?.isChildAccount ? '法定代理人簽名' : '本人簽名') + '</h3>' + sig + gsig + '</body></html>');
                  w.document.close(); w.print();
                }} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:11, cursor:'pointer', flexShrink:0, marginLeft:8 }}>
                  🖨️ 列印
                </button>
                <button onClick={async () => { try { await downloadFile('/fall-tests/signature/__ID__/pdf'.replace('__ID__', detail.member.id), { filename: `墜落測驗同意書_${detail?.member?.name || ''}_${dayjs().format('YYYYMMDD')}.pdf` }); } catch (e) { alert('下載 PDF 失敗：' + e.message); } }}
                  style={{ height:28, padding:'0 12px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:11, cursor:'pointer', flexShrink:0, marginLeft:8 }}>
                  ⬇️ 下載 PDF
                </button>
                </div>
              </div>
              {fallTestSigData.contentSnapshot?.zh && (
                <div style={{ marginBottom:16 }}>
                  <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>同意書內容</div>
                  <div style={{ fontSize:12, color:'#333', lineHeight:1.8, whiteSpace:'pre-wrap', background:'#FBF5F5', borderRadius:8, padding:12, textAlign:'left', maxHeight:200, overflowY:'auto' }}>
                    {fallTestSigData.contentSnapshot.zh}
                  </div>
                </div>
              )}
              {fallTestSigData.signatureData && (
                <div style={{ marginBottom:16 }}>
                  <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>{detail?.member?.isChildAccount ? '法定代理人簽名' : '本人簽名'}</div>
                  <img src={fallTestSigData.signatureData} alt="簽名" style={{ width:'100%', maxWidth:340, border:'0.5px solid #E8D5D5', borderRadius:8 }} />
                </div>
              )}
              {fallTestSigData.guardianSignatureData && (
                <div>
                  <div style={{ fontSize:12, color:'#6b6b6b', marginBottom:6 }}>法定代理人簽名（{fallTestSigData.guardianName}）</div>
                  <img src={fallTestSigData.guardianSignatureData} alt="法定代理人簽名" style={{ width:'100%', maxWidth:340, border:'0.5px solid #E8D5D5', borderRadius:8 }} />
                </div>
              )}
            </>
          ) : (
            <div style={{ color:'#999', fontSize:13 }}>尚未簽署同意書</div>
          )}
        </Modal>
      )}

      {/* 墜落測驗同意書退回 Modal */}
      {fallTestModal === 'reset' && (
        <Modal title="退回墜落測驗同意書重簽" onClose={() => setFallTestModal(null)} width={420}>
          <div style={{ fontSize:13, color:'#A32D2D', marginBottom:12, lineHeight:1.6 }}>
            退回後會員需重新完成影片觀看與同意書簽署。
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#6b6b6b', display:'block', marginBottom:5 }}>退回原因（必填，將記錄於後台）</label>
            <textarea value={resetReason} onChange={e => setResetReason(e.target.value)} rows={3}
              placeholder="例：簽名潦草無法辨識" style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'vertical', boxSizing:'border-box' }} />
          </div>
          {modalMsg && <div style={{ color:'#A32D2D', fontSize:12, marginBottom:10 }}>{modalMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setFallTestModal(null)} style={{ flex:1, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleFallTestReset} disabled={modalLoading} style={{ flex:2, height:38, borderRadius:8, background:'#A32D2D', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              {modalLoading ? '處理中...' : '確認退回'}
            </button>
          </div>
        </Modal>
      )}

      {/* 登記墜落測驗結果 Modal */}
      {fallTestModal === 'record' && (
        <Modal title="登記墜落測驗結果" onClose={() => setFallTestModal(null)} width={420}>
          {!detail.hasFallTestSignature && (
            <div style={{ background:'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color:'#A32D2D', marginBottom:16, lineHeight:1.6 }}>
              ⚠ 此會員尚未簽署墜落測驗同意書，只能登記「未通過」。
            </div>
          )}
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#6b6b6b', display:'block', marginBottom:8 }}>測驗結果</label>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => detail.hasFallTestSignature && setFallTestResult('passed')}
                style={{ flex:1, height:40, borderRadius:9, border:`1.5px solid ${fallTestResult==='passed'?'#2D7D46':'#E8D5D5'}`, background: fallTestResult==='passed'?'#E6F4EB': detail.hasFallTestSignature?'#fff':'#f5f5f5', color: fallTestResult==='passed'?'#2D7D46': detail.hasFallTestSignature?'#666':'#bbb', fontWeight: fallTestResult==='passed'?700:400, fontSize:14, cursor: detail.hasFallTestSignature?'pointer':'not-allowed' }}>
                ✓ 通過
              </button>
              <button onClick={() => setFallTestResult('failed')}
                style={{ flex:1, height:40, borderRadius:9, border:`1.5px solid ${fallTestResult==='failed'?'#A32D2D':'#E8D5D5'}`, background: fallTestResult==='failed'?'#FCEBEB':'#fff', color: fallTestResult==='failed'?'#A32D2D':'#666', fontWeight: fallTestResult==='failed'?700:400, fontSize:14, cursor:'pointer' }}>
                ✗ 未通過
              </button>
            </div>
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#6b6b6b', display:'block', marginBottom:5 }}>備註（選填）</label>
            <textarea value={fallTestNotes} onChange={e => setFallTestNotes(e.target.value)} rows={2}
              placeholder="例：需再加強安全繩確認動作" style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'vertical', boxSizing:'border-box' }} />
          </div>
          {modalMsg && <div style={{ color:'#A32D2D', fontSize:12, marginBottom:10 }}>{modalMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setFallTestModal(null)} style={{ flex:1, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleFallTestRecord}
              disabled={modalLoading || (fallTestResult === 'passed' && !detail.hasFallTestSignature)}
              style={{ flex:2, height:38, borderRadius:8, background: fallTestResult==='passed'?'#2D7D46':'#A32D2D', color:'#fff', border:'none', fontSize:13, cursor: (modalLoading || (fallTestResult === 'passed' && !detail.hasFallTestSignature)) ? 'not-allowed':'pointer', opacity: (modalLoading || (fallTestResult === 'passed' && !detail.hasFallTestSignature)) ? 0.5 : 1 }}>
              {modalLoading ? '處理中...' : `確認登記${fallTestResult==='passed'?'（通過）':'（未通過）'}`}
            </button>
          </div>
        </Modal>
      )}

      {reminderModal && (
        <Modal title={reminderModal === 'new' ? '新增首頁提醒' : '編輯首頁提醒'} onClose={() => setReminderModal(null)}>
          <div style={{ background:'#F5F9FB', borderRadius:8, padding:'10px 14px', fontSize:12, color:'#666', marginBottom:16, lineHeight:1.6 }}>
            會員登入 App 後，會在首頁「課程活動提醒」清單看到這則卡片，與課程/體驗提醒混在同一份清單依日期排序顯示。
          </div>
          <ReminderFormFields form={reminderForm} setForm={setReminderForm}
            imageFile={reminderImageFile} setImageFile={setReminderImageFile}
            titlePlaceholder="例：8/30 抱石賽即將開賽" subtitlePlaceholder="例：請提前 30 分鐘完成報到" />
          {reminderMsg && <div style={{ color:'#A32D2D', fontSize:12, marginBottom:10 }}>{reminderMsg}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setReminderModal(null)} style={{ flex:1, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={saveReminder} disabled={reminderSaving}
              style={{ flex:2, height:38, borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor: reminderSaving?'not-allowed':'pointer', opacity: reminderSaving?0.6:1 }}>
              {reminderSaving ? '儲存中...' : '儲存'}
            </button>
          </div>
        </Modal>
      )}
      </div>
      )}
    </div>
  );
}
