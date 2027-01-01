import { useState, useEffect, useRef } from 'react';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt } from '../../utils/memberI18n';
import PasswordInput from '../../components/PasswordInput';
import { useNavigate } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { getMyWaiver } from '../../api/memberAuth';
import { getMyFallTestStatus, getFallTestSignature } from '../../api/fallTests';
import { getMyFallTestBookings, createFallTestBooking, cancelFallTestBooking } from '../../api/fallTestBookings';
import { memberClient } from '../../api/client';
import dayjs from 'dayjs';
import { isUnder4 } from '../../utils/age';
import { entryTypeLabel, entryLabelOf } from '../../utils/entryLabel';

const FT_GYMS = [{ id:'gym-hsinchu', name:'新竹館' }, { id:'gym-shilin', name:'士林館' }];
const ftGymName = (id) => t(FT_GYMS.find(g => g.id === id)?.name || id);

// 安全格式化 Firestore Timestamp（序列化為 {_seconds}）／ISO 字串／毫秒；無效回 fallback（不顯示 Invalid date）
const fmtTs = (ts, format = 'YYYY/MM/DD HH:mm', fallback = '—') => {
  if (!ts) return fallback;
  const secs = ts._seconds ?? ts.seconds; // JSON 化 Timestamp 為 {_seconds}
  const d = secs != null ? dayjs(secs * 1000) : dayjs(ts);
  return d.isValid() ? d.format(format) : fallback;
};


export default function MemberProfilePage() {
  const { member, logout, updateMember } = useMember();
  const navigate = useNavigate();
  const [showLogout, setShowLogout] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  // 登出其他所有裝置（2026-12-05）：需輸入目前密碼；成功後後端回傳新 token，目前這台維持登入
  const [showLogoutAll, setShowLogoutAll] = useState(false);
  const [logoutAllPw, setLogoutAllPw] = useState('');
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);
  const [showNotification, setShowNotification] = useState(false);
  const [showCheckinHistory, setShowCheckinHistory] = useState(false);
  const [showFamily, setShowFamily] = useState(false);
  // 每次開啟家庭成員面板都重新載入（確保簽署後狀態更新）
  useEffect(() => { if (showFamily) loadChildren(); }, [showFamily]);
  // deepLink ?family=1（本人不入場後跳來）→ 自動開家庭成員面板
  useEffect(() => { if (new URLSearchParams(window.location.search).get('family') === '1') setShowFamily(true); }, []);
  // 重啟本人入場文件簽署（撤銷「本人不入場」）——先確認，避免誤觸
  const [showResumeConfirm, setShowResumeConfirm] = useState(false);
  const handleResumeSelfEntry = async () => {
    try {
      await memberClient.post('/members/my/resume-self-entry');
      updateMember({ selfEntrySkipped: false });
      setShowResumeConfirm(false);
      navigate('/member/home'); // 回首頁 → gate 重新要求簽署入場文件
    } catch (e) {}
  };
  const [children, setChildren] = useState([]);
  const [showAddChild, setShowAddChild] = useState(false);
  const [childName, setChildName] = useState('');
  const [childBirthday, setChildBirthday] = useState('');
  const [childGender, setChildGender] = useState('');
  const [addingChild, setAddingChild] = useState(false);
  const [familyMsg, setFamilyMsg] = useState('');
  const [ageLimitModal, setAgeLimitModal] = useState(null); // 超過 18 歲提示：{ age }
  const [childBookings, setChildBookings] = useState({}); // memberId -> pending booking
  const [ftBusyChild, setFtBusyChild] = useState(null);
  const [promoteTarget, setPromoteTarget] = useState(null); // 目前展開升級表單的子女 id
  const [promoteForm, setPromoteForm] = useState({ phone:'', email:'', password:'' });
  const [promoting, setPromoting] = useState(false);

  // ⚠️ 由 loadChildren 內部、安排/取消子女排測動作觸發，序號防過期回應覆蓋。
  const childBookingsSeqRef = useRef(0);
  const loadChildBookings = async () => {
    const seq = ++childBookingsSeqRef.current;
    try {
      const r = await getMyFallTestBookings();
      if (seq !== childBookingsSeqRef.current) return;
      const map = {};
      (r.data.bookings || []).forEach(b => { map[b.memberId] = b; });
      setChildBookings(map);
    } catch (e) {}
  };

  const scheduleChildFallTest = async (childId, gymId) => {
    setFtBusyChild(childId); setFamilyMsg('');
    try {
      await createFallTestBooking({ gymId, targetMemberId: childId });
      setFamilyMsg(t('已為家庭成員安排墜落測驗'));
      await loadChildBookings();
    } catch (e) {
      setFamilyMsg(e.response?.data?.message || t('安排失敗'));
    } finally { setFtBusyChild(null); }
  };

  const cancelChildFallTest = async (childId, bookingId) => {
    setFtBusyChild(childId); setFamilyMsg('');
    try {
      await cancelFallTestBooking(bookingId);
      await loadChildBookings();
    } catch (e) {
      setFamilyMsg(e.response?.data?.message || t('取消失敗'));
    } finally { setFtBusyChild(null); }
  };

  // 子女升級為正式會員（獨立電話+Email+密碼）。升級是原地更新同一份會員資料（memberId 不變），
  // 課程/票券/入場等所有既有紀錄皆以 memberId 關聯，因此完整保留、不需搬移——升級後只是改用
  // 新的手機號碼獨立登入即可看到全部歷史資料；升級後也會從此清單消失（不再是您的家庭成員）。
  const handlePromoteChild = async (childId) => {
    if (!promoteForm.phone.trim() || !promoteForm.email.trim() || !promoteForm.password.trim()) {
      setFamilyMsg(t('請完整填寫手機、Email 與密碼')); return;
    }
    if (promoteForm.password.length < 8) { setFamilyMsg(t('密碼至少需 8 碼')); return; }
    setPromoting(true); setFamilyMsg('');
    try {
      const r = await memberClient.post(`/members/my/children/${childId}/promote`, promoteForm);
      setFamilyMsg(r.data.message || t('已升級為正式會員'));
      setPromoteTarget(null);
      setPromoteForm({ phone:'', email:'', password:'' });
      await loadChildren();
    } catch (e) {
      setFamilyMsg(e.response?.data?.message || t('升級失敗，請確認手機/Email 是否已被使用'));
    } finally { setPromoting(false); }
  };

  // ⚠️ 由 showFamily 開啟、新增子女成功、選單點擊三處觸發，序號防過期回應覆蓋。
  const childrenSeqRef = useRef(0);
  const loadChildren = async () => {
    const seq = ++childrenSeqRef.current;
    try {
      loadChildBookings();
      const r = await memberClient.get('/members/my/children');
      const list = r.data.children || [];
      // 每位子會員抓 waiver + fallTest 狀態
      const enriched = await Promise.all(list.map(async c => {
        const [waiverRes, ftRes, ftSigRes] = await Promise.allSettled([
          memberClient.get(`/members/${c.id}/waiver`),
          memberClient.get(`/fall-tests/member/${c.id}`),
          memberClient.get(`/fall-tests/signature/${c.id}`),
        ]);
        return {
          ...c,
          waiverSigned: waiverRes.status==='fulfilled' ? waiverRes.value.data?.waiverSigned : c.waiverSigned,
          fallTestPassed: ftRes.status==='fulfilled' ? ftRes.value.data?.status === 'passed' : false,
          fallTestSigned: ftSigRes.status==='fulfilled' ? !!ftSigRes.value.data?.signature : false,
        };
      }));
      if (seq !== childrenSeqRef.current) return;
      setChildren(enriched);
    } catch(e) {}
  };

  const handleAddChild = async () => {
    if (!childName.trim()) { setFamilyMsg(t('請填寫姓名')); return; }
    if (!childBirthday) { setFamilyMsg(t('請填寫生日（用於判斷入場資格）')); return; }
    if (isUnder4(childBirthday)) { setFamilyMsg(t('未滿 4 歲無法成為會員')); return; }
    const childAge = dayjs().diff(dayjs(childBirthday), 'year');
    if (childAge >= 18) { setAgeLimitModal({ age: childAge }); return; } // 超齡 → 跳 modal
    setAddingChild(true);
    try {
      const r = await memberClient.post('/members/my/children', {
        name: childName.trim(), birthday: childBirthday||null, gender: childGender||null,
      });
      setFamilyMsg(r.data.message || t('新增成功'));
      setChildName(''); setChildBirthday(''); setChildGender('');
      setShowAddChild(false);
      await loadChildren();
    } catch(err) {
      setFamilyMsg(err.response?.data?.message || t('新增失敗'));
    } finally { setAddingChild(false); }
  };
  const [showWaiver, setShowWaiver] = useState(false);
  const [myWaiver, setMyWaiver] = useState(null);
  const [fallTestStatus, setFallTestStatus] = useState(null);
  const [fallTestSignature, setFallTestSignature] = useState(null);
  const [fallTestLoading, setFallTestLoading] = useState(true);
  // 「入場文件簽署」卡片（風險安全聲明書＋墜落測驗同意書合併狀態，2026-09-26）：直接讀本人
  // waivers 文件（而非 blockReasons）判斷 memberSignedAt/parentRequired/parentSignedAt，
  // 與合併簽署頁（/member/waiver）同一套精準判斷，避免用較粗略的 blockReasons 推論。
  const [entryWaiverDoc, setEntryWaiverDoc] = useState(null);
  const [entryDocsLoading, setEntryDocsLoading] = useState(true);

  useEffect(() => {
    if (!member?.id) return;
    memberClient.get('/auth/member/me').then(res => {
      if (res.data?.member) updateMember(res.data.member);
    }).catch(() => {});
    getMyFallTestStatus(member.id).then(res => setFallTestStatus(res.data)).catch(() => {});
    setEntryDocsLoading(true);
    Promise.all([
      getFallTestSignature(member.id).then(res => res.data.signature).catch(() => null),
      getMyWaiver(member.id).then(res => res.data.waiver).catch(() => null),
    ]).then(([sig, waiver]) => {
      setFallTestSignature(sig);
      setFallTestLoading(false);
      setEntryWaiverDoc(waiver);
      setEntryDocsLoading(false);
    });
  }, [member?.id]);

  // 入場文件簽署合併狀態（沿用 /member/waiver 同一套判斷：memberSignedAt 而非 isComplete，
  // 才能正確分辨「等家長」與「員工退回重簽、本人尚未重簽」）
  const entryMemberSigned = !!entryWaiverDoc?.memberSignedAt;
  const entryWaiverComplete = !!entryWaiverDoc?.isComplete;
  const entryParentPendingOnly = !!(entryWaiverDoc && entryMemberSigned && entryWaiverDoc.parentRequired && !entryWaiverDoc.parentSignedAt);
  const entryFallTestSigned = !!fallTestSignature;
  const entryBothDone = entryWaiverComplete && entryFallTestSigned;
  const entryAwaitingParent = entryParentPendingOnly && entryFallTestSigned;
  const [waiverLoading, setWaiverLoading] = useState(false);

  const handleViewWaiver = async () => {
    setShowWaiver(true);
    setWaiverLoading(true);
    try {
      const res = await getMyWaiver(member.id);
      setMyWaiver(res.data.waiver);
    } catch (err) {
      setMyWaiver(null);
    } finally {
      setWaiverLoading(false);
    }
  };
  const [editForm, setEditForm] = useState({ name:'', email:'', birthday:'', gender:'', nickname:'', ecName:'', ecRelation:'', ecPhone:'' });
  const [editOpen, setEditOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ current:'', newPw:'', confirm:'' });
  const [checkinHistory, setCheckinHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(true); // 編輯資料/修改密碼共用的成功·失敗旗標（避免依中文字串判斷樣式，改版可安全翻譯）
  const age = member?.birthday ? dayjs().diff(dayjs(member.birthday), 'year') : null;

  return (
    <div style={{ width:'100%', minHeight:'100vh', background:'#F7F3F3', paddingBottom:80 }}>
      <MemberLogoutButton />
      <div style={{ background:'#fff', padding:'16px 20px', borderBottom:'0.5px solid #E8D5D5', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div onClick={() => navigate('/member/home')} style={{ fontSize:20, cursor:'pointer', color:'#8B1A1A' }}>←</div>
        <div style={{ fontWeight:600, fontSize:15 }}>{t('個人資料')}</div>
        <div style={{ fontSize:13, color:'#8B1A1A', cursor:'pointer' }} onClick={() => setShowLogout(true)}>{t('登出')}</div>
      </div>
      <div style={{ padding:16 }}>
        {/* 頭像 */}
        <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', padding:20, textAlign:'center', marginBottom:12 }}>
          <div style={{ width:64, height:64, borderRadius:'50%', background:'#F5E8E8', color:'#8B1A1A', display:'flex', alignItems:'center', justifyContent:'center', fontSize:26, fontWeight:600, margin:'0 auto 12px' }}>{member?.name?.[0]}</div>
          <div style={{ fontWeight:600, fontSize:18 }}>{member?.name}</div>
          <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{member?.phone}</div>
          <div style={{ display:'flex', gap:6, justifyContent:'center', marginTop:8, flexWrap:'wrap' }}>
            {member?.isTeamMember && <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#FAEEDA', color:'#854F0B' }}>{t('🏔️ 隊員')}</span>}
            {member?.emailVerified && <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#E6F4EB', color:'#2D7D46' }}>{t('✓ Email 已驗證')}</span>}
          </div>
        </div>
        {member?.selfEntrySkipped && (
          <div style={{ background:'#FFF7EC', border:'0.5px solid #F0D9A8', borderRadius:14, padding:'14px 16px', marginBottom:12 }}>
            <div style={{ fontSize:13, fontWeight:600, color:'#8B6914', marginBottom:4 }}>{t('🙋 本人目前設定為「不入場」')}</div>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.7, marginBottom:10 }}>{t('您已略過本人入場文件簽署，僅用於管理家庭成員。若日後想自己入場攀爬，請重新啟用並完成入場文件簽署。')}</div>
            <button onClick={() => setShowResumeConfirm(true)}
              style={{ height:40, padding:'0 18px', borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{t('重啟入場文件簽署 →')}</button>
          </div>
        )}
        {/* 基本資訊 */}
        <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
          <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5, textTransform:'uppercase', marginBottom:12 }}>{t('基本資訊')}</div>
          {[
            { label:t('姓名'), value: member?.name },
            { label:t('暱稱'), value: member?.nickname },
            { label:t('手機'), value: member?.phone },
            { label:'Email', value: member?.email },
            { label:t('生日'), value: member?.birthday ? `${member.birthday}（${age}${tt('歲','yo','歳')}）` : '—' },
            { label:t('性別'), value: { male:t('男'), female:t('女') }[member?.gender] || t('不公開') },
          ].map(r => (
            <div key={r.label} style={{ display:'flex', justifyContent:'space-between', padding:'9px 0', borderBottom:'0.5px solid #F5EFEF', fontSize:13 }}>
              <span style={{ color:'#6b6b6b' }}>{r.label}</span>
              <span style={{ fontWeight:500 }}>{r.value || '—'}</span>
            </div>
          ))}
        </div>
        {/* 緊急聯絡人 */}
        {member?.emergencyContact && (
          <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
            <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5, textTransform:'uppercase', marginBottom:12 }}>{t('緊急聯絡人')}</div>
            <div style={{ fontSize:13, fontWeight:500 }}>{member.emergencyContact}</div>
          </div>
        )}
        {/* 入場文件簽署（風險安全聲明書＋墜落測驗同意書，2026-09-26 起一次簽名完成兩份） */}
        <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
          <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5, textTransform:'uppercase', marginBottom:12 }}>{t('入場文件簽署')}</div>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div><div style={{ fontSize:13, fontWeight:500 }}>{t('風險安全聲明書＋墜落測驗同意書')}</div><div style={{ fontSize:12, color:'#999', marginTop:2 }}>{t('入場必要條件')}</div></div>
            {entryDocsLoading ? (
              <span style={{ fontSize:11, color:'#999' }}>{t('載入中...')}</span>
            ) : entryBothDone ? (
              <div style={{ textAlign:'right' }}>
                <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#E6F4EB', color:'#2D7D46' }}>{t('已完成')}</span>
                <div style={{ display:'flex', gap:6, marginTop:8 }}>
                  <button onClick={handleViewWaiver} style={{ height:30, padding:'0 12px', borderRadius:8, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, cursor:'pointer' }}>{t('聲明書')}</button>
                  <button onClick={() => navigate('/member/fall-test')} style={{ height:30, padding:'0 12px', borderRadius:8, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, cursor:'pointer' }}>{t('同意書')}</button>
                </div>
              </div>
            ) : entryAwaitingParent ? (
              <div style={{ textAlign:'right' }}>
                <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#FFF3E0', color:'#B5762B' }}>{t('等待法定代理人簽署')}</span>
                <div style={{ marginTop:8 }}><button onClick={() => navigate('/member/waiver')} style={{ height:32, padding:'0 14px', borderRadius:8, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, cursor:'pointer' }}>{t('查看狀態')}</button></div>
              </div>
            ) : (
              <div style={{ textAlign:'right' }}>
                <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#FCEBEB', color:'#A32D2D' }}>{t('未完成')}</span>
                <div style={{ marginTop:8 }}><button onClick={() => navigate('/member/waiver')} style={{ height:32, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('立即簽署')}</button></div>
              </div>
            )}
          </div>
        </div>
        {/* 墜落測驗（實際測驗通過與否，與上方簽署狀態完全獨立；同意書尚未簽署時無此項可看，不顯示） */}
        {fallTestSignature && (
          <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
            <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5, textTransform:'uppercase', marginBottom:12 }}>{t('墜落測驗')}</div>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div><div style={{ fontSize:13, fontWeight:500 }}>{t('墜落測驗')}</div><div style={{ fontSize:12, color:'#999', marginTop:2 }}>{t('需工作人員測驗')}</div></div>
              {fallTestStatus?.status === 'passed' ? (
                <div style={{ textAlign:'right' }}>
                  <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#E6F4EB', color:'#2D7D46' }}>{t('已通過')}</span>
                  <div style={{ fontSize:11, color:'#999', marginTop:4 }}>{t('有效至 ')}{fallTestStatus.expiresAt}</div>
                </div>
              ) : fallTestStatus?.status === 'expired' ? (
                <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#FAEEDA', color:'#854F0B' }}>{t('已到期')}</span>
              ) : (
                <span style={{ fontSize:11, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#F5F0FF', color:'#6B21A8' }}>{t('等待測驗')}</span>
              )}
            </div>
          </div>
        )}
        {/* 隊員 */}
        {member?.isTeamMember && (
          <div style={{ background:'linear-gradient(135deg,#8B1A1A,#C0392B)', borderRadius:14, padding:16, color:'#fff', marginBottom:12 }}>
            <div style={{ fontSize:10, opacity:.75, letterSpacing:1, textTransform:'uppercase', marginBottom:6 }}>{t('🏔️ 紅石攀岩隊員')}</div>
            <div style={{ fontSize:15, fontWeight:600 }}>{t('隊員折扣資格')}</div>
            <div style={{ fontSize:12, opacity:.8, marginTop:4 }}>{t('NT$100以上消費享九折優惠')}</div>
            {member.teamMemberUntil && <div style={{ fontSize:12, opacity:.7, marginTop:6 }}>{t('有效期至 ')}{member.teamMemberUntil}</div>}
          </div>
        )}
        {/* 功能清單 */}
        <div style={{ background:'#fff', borderRadius:14, border:'0.5px solid #E8D5D5', overflow:'hidden', marginBottom:12 }}>
          {[
            { icon:'✏️', label:t('修改個人資料'), action: () => { const ec = (member?.emergencyContact||'').split('/').map(s => s.trim()); setEditForm({ name: member?.name||'', email: member?.email||'', birthday: member?.birthday||'', gender: member?.gender||'', nickname: member?.nickname||'', ecName: ec[0]||'', ecRelation: ec[1]||'', ecPhone: ec[2]||'' }); setShowEditProfile(true); } },
            { icon:'🔑', label:t('修改密碼'), action: () => setShowChangePassword(true) },
            { icon:'🔒', label:t('登出其他所有裝置'), action: () => { setMsg(''); setLogoutAllPw(''); setShowLogoutAll(true); } },
            { icon:'🔔', label:t('Line 官方通知設定'), action: () => setShowNotification(true) },
            { icon:'👨‍👩‍👧‍👦', label:t('家庭成員（限兒童及青少年）'), action: () => { loadChildren(); setShowFamily(true); } },
          ].map((item, i) => (
            <div key={i} style={{ padding:'14px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', alignItems:'center', gap:12, cursor:'pointer', fontSize:14 }}
              onClick={item.action}
              onMouseEnter={e => e.currentTarget.style.background='#FBF5F5'}
              onMouseLeave={e => e.currentTarget.style.background='transparent'}>
              <span style={{ fontSize:18 }}>{item.icon}</span>
              <span>{item.label}</span>
              <span style={{ marginLeft:'auto', color:'#CCC' }}>›</span>
            </div>
          ))}
        </div>
        <button onClick={() => setShowLogout(true)} style={{ width:'100%', height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#A32D2D', cursor:'pointer' }}>{t('登出')}</button>
      </div>
      {/* 家庭成員 Modal */}
      {showFamily && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', padding:24, maxHeight:'85vh', overflowY:'auto' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <div style={{ fontSize:16, fontWeight:600 }}>{t('👨‍👩‍👧‍👦 家庭成員')}</div>
              <button onClick={()=>{ setShowFamily(false); setShowAddChild(false); setFamilyMsg(''); }}
                style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
            </div>
            {familyMsg && <div style={{ background:'#E6F4EB', borderRadius:8, padding:'8px 12px', marginBottom:12, fontSize:13, color:'#2D7D46' }}>{familyMsg}</div>}
            {children.length === 0 && !showAddChild && (
              <div style={{ textAlign:'center', color:'#999', padding:'24px 0', fontSize:13 }}>{t('尚未新增家庭成員')}</div>
            )}
            {children.map(c => (
              <div key={c.id} style={{ background:'#FBF5F5', borderRadius:12, padding:'12px 14px', marginBottom:10 }}>
                <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:8 }}>
                  <div style={{ width:38, height:38, borderRadius:19, background:'#E8D5D5', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18 }}>
                    {c.gender==='male'?'👦':c.gender==='female'?'👧':'🧒'}
                  </div>
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:600, fontSize:14 }}>{c.name}</div>
                    {c.birthday && <div style={{ fontSize:12, color:'#999', marginTop:2 }}>{t('生日：')}{c.birthday}</div>}
                  </div>
                </div>
                <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                  {/* 入場文件簽署狀態（風險安全聲明書＋墜落測驗同意書，一次簽名代簽完成兩份，
                      2026-09-26）：以「兩份是否皆已簽」判斷，非測驗是否通過；只要缺一份都導去
                      合併簽署頁，該頁會自動只顯示缺的那部分（含員工個別退回重簽的修復情境） */}
                  {c.waiverSigned && c.fallTestSigned ? (
                    <span style={{ fontSize:11, padding:'3px 10px', borderRadius:8, background:'#E6F4EB', color:'#2D7D46' }}>{t('✓ 已簽入場文件')}</span>
                  ) : (
                    <button onClick={() => navigate(`/member/waiver?forChild=${c.id}&childName=${encodeURIComponent(c.name)}`)}
                      style={{ fontSize:11, padding:'3px 10px', borderRadius:8, background:'#FCEBEB', color:'#A32D2D', border:'none', cursor:'pointer' }}>
                      {t('⚠ 代簽入場文件')}
                    </button>
                  )}
                </div>

                {/* 墜落測驗：安排 / 待測 / 已通過（waiver + 同意書皆完成後才出現） */}
                {c.waiverSigned && c.fallTestSigned && (
                  c.fallTestPassed ? (
                    <div style={{ marginTop:8, fontSize:11, color:'#2D7D46', fontWeight:600 }}>{t('✓ 已通過墜落測驗')}</div>
                  ) : childBookings[c.id] ? (
                    <div style={{ marginTop:8, display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                      <span style={{ fontSize:11, padding:'3px 10px', borderRadius:8, background:'#FFF3E0', color:'#B5762B', fontWeight:600 }}>
                        {t('⏳ 已排 ')}{ftGymName(childBookings[c.id].gymId)}{t('，待現場測驗')}
                      </span>
                      <button disabled={ftBusyChild===c.id} onClick={() => cancelChildFallTest(c.id, childBookings[c.id].id)}
                        style={{ fontSize:11, padding:'3px 10px', borderRadius:8, background:'#fff', color:'#888', border:'0.5px solid #E8D5D5', cursor:'pointer' }}>
                        {ftBusyChild===c.id ? t('處理中…') : t('更改場館')}
                      </button>
                    </div>
                  ) : (
                    <div style={{ marginTop:8 }}>
                      <div style={{ fontSize:11, color:'#666', marginBottom:6 }}>{t('安排墜落測驗（選擇場館）：')}</div>
                      <div style={{ display:'flex', gap:8 }}>
                        {FT_GYMS.map(g => (
                          <button key={g.id} disabled={ftBusyChild===c.id} onClick={() => scheduleChildFallTest(c.id, g.id)}
                            style={{ flex:1, height:34, borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, fontWeight:500, cursor:'pointer' }}>
                            {ftBusyChild===c.id ? '…' : t(g.name)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                )}

                {/* 升級為正式會員（獨立電話+Email） */}
                {promoteTarget === c.id ? (
                  <div style={{ marginTop:10, borderTop:'0.5px solid #E8D5D5', paddingTop:10 }}>
                    <div style={{ fontSize:11, color:'#666', marginBottom:8 }}>
                      {t('設定 ')}<strong>{c.name}</strong>{t(' 專屬的手機號碼、Email 與密碼，升級後即可獨立登入，過去的課程/票券/紀錄都會完整保留；升級後將不再出現在您的家庭成員清單中。')}
                    </div>
                    <input placeholder={t('新手機號碼')} value={promoteForm.phone}
                      onChange={e => setPromoteForm(f => ({ ...f, phone: e.target.value }))}
                      style={{ width:'100%', height:36, padding:'0 10px', borderRadius:8, border:'1px solid #E8D5D5', fontSize:13, marginBottom:6, boxSizing:'border-box' }} />
                    <input placeholder={t('新 Email')} value={promoteForm.email}
                      onChange={e => setPromoteForm(f => ({ ...f, email: e.target.value }))}
                      style={{ width:'100%', height:36, padding:'0 10px', borderRadius:8, border:'1px solid #E8D5D5', fontSize:13, marginBottom:6, boxSizing:'border-box' }} />
                    <PasswordInput placeholder={t('設定密碼（至少 8 碼）')} value={promoteForm.password}
                      onChange={e => setPromoteForm(f => ({ ...f, password: e.target.value }))}
                      style={{ width:'100%', height:36, padding:'0 10px', borderRadius:8, border:'1px solid #E8D5D5', fontSize:13, marginBottom:8, boxSizing:'border-box' }} />
                    <div style={{ display:'flex', gap:8 }}>
                      <button onClick={() => { setPromoteTarget(null); setPromoteForm({ phone:'', email:'', password:'' }); }}
                        style={{ flex:1, height:34, borderRadius:8, background:'#fff', color:'#888', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer' }}>
                        {t('取消')}
                      </button>
                      <button disabled={promoting} onClick={() => handlePromoteChild(c.id)}
                        style={{ flex:1, height:34, borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, fontWeight:500, cursor:'pointer' }}>
                        {promoting ? t('處理中…') : t('確認升級')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => { setPromoteTarget(c.id); setPromoteForm({ phone:'', email:'', password:'' }); setFamilyMsg(''); }}
                    style={{ marginTop:10, fontSize:11, padding:'3px 10px', borderRadius:8, background:'#fff', color:'#8B1A1A', border:'0.5px solid #E8D5D5', cursor:'pointer' }}>
                    {t('🎓 升級為正式會員')}
                  </button>
                )}
              </div>
            ))}

            {!showAddChild ? (
              <button onClick={()=>{ setShowAddChild(true); setFamilyMsg(''); }}
                style={{ width:'100%', height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer', marginTop:8 }}>
                {t('+ 新增家庭成員')}
              </button>
            ) : (
              <div style={{ background:'#FBF5F5', borderRadius:12, padding:16, marginTop:8 }}>
                <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}>{t('新增家庭成員')}</div>
                <div style={{ fontSize:12, color:'#8B1A1A', background:'#FAEEDA', borderRadius:8, padding:'8px 12px', marginBottom:12, lineHeight:1.6, textAlign:'left', fontWeight:600 }}>
                  {t('⚠️ 家庭成員僅限「未滿 18 歲」，滿 18 歲請改註冊正式會員。')}
                </div>
                <div style={{ marginBottom:10 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>{t('姓名 *')}</label>
                  <input value={childName} onChange={e=>setChildName(e.target.value)} placeholder={t('請填寫真實姓名')}
                    style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:14 }}>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>{t('生日 *（未滿 18 歲）')}</label>
                    <input type="date" value={childBirthday} onChange={e=>setChildBirthday(e.target.value)}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                  </div>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>{t('性別')}</label>
                    <select value={childGender} onChange={e=>setChildGender(e.target.value)}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a', cursor:'pointer' }}>
                      <option value="">{t('不填')}</option>
                      <option value="male">{t('男')}</option>
                      <option value="female">{t('女')}</option>
                    </select>
                  </div>
                </div>
                <div style={{ fontSize:11, color:'#999', marginBottom:12 }}>
                  {t('※ 家庭成員共用您的手機號碼登入，入場時一併顯示')}
                </div>
                <div style={{ display:'flex', gap:8 }}>
                  <button onClick={()=>{ setShowAddChild(false); setChildName(''); setChildBirthday(''); setChildGender(''); }}
                    style={{ flex:1, height:40, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>{t('取消')}</button>
                  <button onClick={handleAddChild} disabled={addingChild}
                    style={{ flex:2, height:40, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                    {addingChild?t('新增中...'):t('確認新增')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 超過年齡限制提示（家庭成員需未滿 18 歲）*/}
      {ageLimitModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:340, textAlign:'center', boxShadow:'0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ fontSize:40, marginBottom:8 }}>🔞</div>
            <div style={{ fontSize:17, fontWeight:700, marginBottom:10 }}>{t('超過年齡限制')}</div>
            <div style={{ fontSize:13.5, color:'#555', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {t('家庭成員（子會員）僅限')}<strong>{t('未滿 18 歲')}</strong>{t('。您填寫的生日為 ')}<strong>{ageLimitModal.age} {tt('歲','yo','歳')}</strong>{t('，已達成年，無法新增為家庭成員。')}<br/>
              {t('滿 18 歲請改')}<strong>{t('註冊正式會員')}</strong >{t('帳號。')}
            </div>
            <button onClick={() => setAgeLimitModal(null)}
              style={{ width:'100%', height:46, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:600, cursor:'pointer' }}>
              {t('我知道了')}
            </button>
          </div>
        </div>
      )}

      {showLogout && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 36px', width:'100%' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, textAlign:'center', marginBottom:6 }}>{t('確認登出？')}</div>
            <div style={{ fontSize:13, color:'#999', textAlign:'center', marginBottom:20 }}>{t('登出後需重新輸入手機號碼與密碼')}</div>
            <button onClick={() => { logout(); navigate('/member/login'); }} style={{ width:'100%', height:48, borderRadius:12, background:'#A32D2D', color:'#fff', border:'none', fontSize:15, fontWeight:500, cursor:'pointer', marginBottom:10 }}>{t('確認登出')}</button>
            <button onClick={() => setShowLogout(false)} style={{ width:'100%', height:48, borderRadius:12, background:'none', border:'0.5px solid #E8D5D5', fontSize:15, color:'#6b6b6b', cursor:'pointer' }}>{t('取消')}</button>
          </div>
        </div>
      )}

      {/* 重啟入場文件簽署 確認 */}
      {showResumeConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:400, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }} onClick={() => setShowResumeConfirm(false)}>
          <div style={{ background:'#fff', borderRadius:14, padding:22, width:'100%', maxWidth:360 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight:700, fontSize:16, marginBottom:8 }}>{t('重啟本人入場？')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:18 }}>
              {t('重啟後將要求你完成')}<strong>{t('入場文件簽署')}</strong>{t('（風險安全聲明＋墜落測驗同意書）才能自己入場。')}<br/>
              {t('若只是要管理家庭成員、本人不入場，請按「取消」。')}
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setShowResumeConfirm(false)} style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={handleResumeSelfEntry} style={{ flex:1, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{t('確定重啟')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 修改個人資料 */}
      {showEditProfile && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 36px', width:'100%', maxHeight:'80vh', overflowY:'auto' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:20 }}>{t('修改個人資料')}</div>
            {[
              { label:t('姓名'), key:'name', placeholder: member?.name, type:'text' },
              { label:'Email', key:'email', placeholder: member?.email, type:'email' },
              { label:t('生日'), key:'birthday', placeholder: member?.birthday || 'YYYY-MM-DD', type:'date' },
            ].map(f => (
              <div key={f.key} style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
                <input type={f.type} value={editForm[f.key]} onChange={e => setEditForm(p => ({...p, [f.key]: e.target.value}))}
                  placeholder={f.placeholder}
                  style={{ width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
              </div>
            ))}
            {/* 緊急聯絡人：姓名 / 關係 / 電話 三格 */}
            <div style={{ marginBottom:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('緊急聯絡人')}</label>
              <div style={{ display:'flex', gap:8 }}>
                <input value={editForm.ecName} onChange={e => setEditForm(p => ({...p, ecName: e.target.value}))}
                  placeholder={t('姓名')}
                  style={{ flex:'1.2 1 0', minWidth:0, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
                <input value={editForm.ecRelation} onChange={e => setEditForm(p => ({...p, ecRelation: e.target.value}))}
                  placeholder={t('關係')}
                  style={{ flex:'1 1 0', minWidth:0, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
                <input value={editForm.ecPhone} onChange={e => setEditForm(p => ({...p, ecPhone: e.target.value}))}
                  placeholder={t('電話')} inputMode="tel"
                  style={{ flex:'1.6 1 0', minWidth:0, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
              </div>
            </div>
            <div style={{ marginBottom:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('暱稱（選填，最多10字）')}</label>
              <input value={editForm.nickname} maxLength={10} onChange={e => setEditForm(p => ({...p, nickname: e.target.value}))}
                placeholder={t('留空則以本名顯示')}
                style={{ width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:5, lineHeight:1.5, textAlign:'left' }}>{t('用於路線積分排行榜與路線標記朋友功能的公開顯示')}</div>
            </div>
            <div style={{ marginBottom:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('性別')}</label>
              <select value={editForm.gender} onChange={e => setEditForm(p => ({...p, gender: e.target.value}))}
                style={{ width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}>
                <option value="">{t('不公開')}</option>
                <option value="male">{t('男')}</option>
                <option value="female">{t('女')}</option>
              </select>
            </div>
            {msg && <div style={{ background: msgOk?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:13, color: msgOk?'#2D7D46':'#A32D2D', marginBottom:12 }}>{msg}</div>}
            <div style={{ display:'flex', gap:10, marginTop:8 }}>
              <button onClick={() => setShowEditProfile(false)}
                style={{ flex:1, height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={async () => {
                try {
                  const ecParts = [editForm.ecName, editForm.ecRelation, editForm.ecPhone].map(s => (s || '').trim());
                  const emergencyContact = ecParts.some(Boolean) ? ecParts.join(' / ') : '';
                  const payload = { name: editForm.name, email: editForm.email, birthday: editForm.birthday, gender: editForm.gender, nickname: editForm.nickname, emergencyContact };
                  const { memberClient } = await import('../../api/client');
                  const res = await memberClient.put('/auth/member/profile', payload);
                  const sm = res.data?.member;
                  // 以後端回傳為準（Email 改了會變成未驗證、生日會重算未成年、封鎖狀態也會更新）
                  updateMember(sm ? { ...payload, emailVerified: sm.emailVerified, isMinor: sm.isMinor, blockReasons: sm.blockReasons, email: sm.email, birthday: sm.birthday } : payload);
                  setMsg(res.data?.emailChanged
                    ? tt('資料已更新。Email 已變更，請到新信箱收驗證信並完成驗證（驗證前無法入場）。', 'Profile updated. Your email changed — please check your new inbox and verify it (you cannot check in until verified).', '更新しました。メールアドレスが変更されたため、新しいメールの認証が必要です（認証完了まで入場できません）。')
                    : t('資料已更新'));
                  setMsgOk(true);
                  setTimeout(() => { setMsg(''); setShowEditProfile(false); }, res.data?.emailChanged ? 5000 : 1500);
                } catch (e) { setMsg(e.response?.data?.message || t('更新失敗，請稍後再試')); setMsgOk(false); }
              }}     style={{ flex:2, height:48, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>{t('儲存')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 修改密碼 */}
      {showChangePassword && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 36px', width:'100%' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:20 }}>{t('修改密碼')}</div>
            {[
              { label:t('目前密碼'), key:'current' },
              { label:t('新密碼'), key:'newPw' },
              { label:t('確認新密碼'), key:'confirm' },
            ].map(f => (
              <div key={f.key} style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
                <PasswordInput value={pwForm[f.key]} onChange={e => setPwForm(p => ({...p, [f.key]: e.target.value}))}
                  placeholder="••••••••"
                  style={{ width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
              </div>
            ))}
            {msg && <div style={{ background: msgOk?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:13, color: msgOk?'#2D7D46':'#A32D2D', marginBottom:12 }}>{msg}</div>}
            <div style={{ display:'flex', gap:10, marginTop:8 }}>
              <button onClick={() => { setShowChangePassword(false); setPwForm({ current:'', newPw:'', confirm:'' }); }}
                style={{ flex:1, height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={async () => {
                if (pwForm.newPw !== pwForm.confirm) { setMsg(t('新密碼不一致')); setMsgOk(false); return; }
                if (pwForm.newPw.length < 8) { setMsg(t('密碼至少 8 碼')); setMsgOk(false); return; }
                try {
                  const { memberClient } = await import('../../api/client');
                  const pwRes = await memberClient.put('/auth/member/password', { currentPassword: pwForm.current, newPassword: pwForm.newPw });
                  if (pwRes.data && pwRes.data.token) localStorage.setItem('member_token', pwRes.data.token);   // 舊 token 已失效，換上新的
                  setMsg(t('密碼已更新')); setMsgOk(true);
                  setTimeout(() => { setMsg(''); setShowChangePassword(false); setPwForm({ current:'', newPw:'', confirm:'' }); }, 1500);
                } catch (e) { setMsg(e.response?.data?.message || t('修改失敗，請確認目前密碼')); setMsgOk(false); }
              }}
                style={{ flex:2, height:48, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>{t('確認修改')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 登出其他所有裝置 */}
      {showLogoutAll && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 36px', width:'100%' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:10 }}>{t('登出其他所有裝置')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.6, marginBottom:16 }}>{t('如果懷疑帳號被他人使用、或手機遺失，可以讓這個帳號在其他所有手機與瀏覽器登出（目前這台維持登入）。請輸入目前密碼確認。')}</div>
            <div style={{ marginBottom:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('目前密碼')}</label>
              <PasswordInput value={logoutAllPw} onChange={e => setLogoutAllPw(e.target.value)} placeholder="••••••••"
                style={{ width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:14, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
            </div>
            {msg && <div style={{ background: msgOk?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:13, color: msgOk?'#2D7D46':'#A32D2D', marginBottom:12 }}>{msg}</div>}
            <div style={{ display:'flex', gap:10, marginTop:8 }}>
              <button onClick={() => { setShowLogoutAll(false); setLogoutAllPw(''); setMsg(''); }}
                style={{ flex:1, height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button disabled={logoutAllBusy || !logoutAllPw} onClick={async () => {
                setLogoutAllBusy(true);
                try {
                  const { memberClient } = await import('../../api/client');
                  const res = await memberClient.post('/auth/member/logout-all', { currentPassword: logoutAllPw });
                  if (res.data && res.data.token) localStorage.setItem('member_token', res.data.token);   // 舊 token 已全部失效，換上新的
                  setMsg(t('已登出所有其他裝置')); setMsgOk(true);
                  setTimeout(() => { setMsg(''); setShowLogoutAll(false); setLogoutAllPw(''); }, 1500);
                } catch (e) { setMsg(e.response?.data?.message || t('操作失敗，請稍後再試')); setMsgOk(false); }
                finally { setLogoutAllBusy(false); }
              }}
                style={{ flex:2, height:48, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer', opacity: (logoutAllBusy || !logoutAllPw) ? .5 : 1 }}>{t('確認登出其他所有裝置')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 通知設定 */}
      {showNotification && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 36px', width:'100%' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:8 }}>{t('紅石官方 Line 通知設定')}</div>
            <div style={{ fontSize:13, color:'#666', marginBottom:20 }}>{t('綁定 Line 接收課程、票券、比賽通知')}</div>
            <div style={{ background:'#F5EFEF', borderRadius:12, padding:16, marginBottom:20, textAlign:'center' }}>
              <div style={{ fontSize:13, color:'#666', marginBottom:12 }}>{t('尚未綁定 Line')}</div>
              <button style={{ height:44, padding:'0 24px', borderRadius:10, background:'#06C755', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                {t('綁定 Line 通知')}
              </button>
            </div>
            <button onClick={() => setShowNotification(false)}
              style={{ width:'100%', height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('關閉')}</button>
          </div>
        </div>
      )}

      {/* 入場紀錄 */}
      {showCheckinHistory && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 0', width:'100%', maxHeight:'80vh', display:'flex', flexDirection:'column' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:16 }}>{t('入場紀錄')}</div>
            <div style={{ flex:1, overflowY:'auto', paddingBottom:36 }}>
              {checkinHistory.length === 0 ? (
                <div style={{ textAlign:'center', padding:'40px 0', color:'#999', fontSize:14 }}>{t('尚無入場紀錄')}</div>
              ) : checkinHistory.map((r, i) => (
                <div key={i} style={{ padding:'12px 0', borderBottom:'0.5px solid #F5EFEF' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
                    <span style={{ fontSize:13, fontWeight:500 }}>{r.gymName || r.gymId}</span>
                    <span style={{ fontSize:12, color:'#999' }}>{fmtTs(r.checkedInAt, 'MM/DD HH:mm', '')}</span>
                  </div>
                  <div style={{ fontSize:12, color:'#666', display:'flex', gap:8 }}>
                    <span>{entryLabelOf(r)}</span>
                    {r.paymentMethod && <span>・{r.paymentMethod === 'cash' ? t('現金') : r.paymentMethod}</span>}
                    {r.amountPaid > 0 && <span>・NT${r.amountPaid}</span>}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ padding:'12px 0 36px' }}>
              <button onClick={() => setShowCheckinHistory(false)}
                style={{ width:'100%', height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('關閉')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 已簽署的 Waiver 內容 */}
      {showWaiver && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', padding:'20px 20px 0', width:'100%', maxHeight:'80vh', display:'flex', flexDirection:'column' }}>
            <div style={{ width:36, height:4, background:'#DDD', borderRadius:2, margin:'0 auto 16px' }}/>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:16, textAlign:'left' }}>{t('已簽署的風險安全聲明書')}</div>
            <div style={{ flex:1, overflowY:'auto', paddingBottom:36 }}>
              {waiverLoading ? (
                <div style={{ textAlign:'center', padding:'40px 0', color:'#999', fontSize:14 }}>{t('載入中...')}</div>
              ) : !myWaiver ? (
                <div style={{ textAlign:'center', padding:'40px 0', color:'#999', fontSize:14 }}>{t('找不到簽署紀錄')}</div>
              ) : (
                <>
                  {myWaiver.contentSnapshot && (
                    <div style={{ marginBottom:20 }}>
                      <div style={{ fontSize:11, color:'#999', marginBottom:6, textAlign:'left' }}>{t('聲明書內容')}</div>
                      {myWaiver.contentIsFallback && (
                        <div style={{ fontSize:11, color:'#B5762B', background:'#FFF3E0', borderRadius:6, padding:'6px 10px', marginBottom:8 }}>
                          {t('此筆紀錄簽署時間較早，系統未保留當時的逐字版本，以下顯示為目前版本內容')}
                        </div>
                      )}
                      <div style={{ fontSize:13, color:'#333', lineHeight:1.7, whiteSpace:'pre-wrap', background:'#FBF5F5', borderRadius:8, padding:12, border:'0.5px solid #E8D5D5', textAlign:'left' }}>
                        {myWaiver.contentSnapshot.zh || t('（無內容）')}
                      </div>
                    </div>
                  )}
                  <div style={{ marginBottom:16 }}>
                    <div style={{ fontSize:11, color:'#999', marginBottom:6, textAlign:'left' }}>{t('本人簽名')}</div>
                    {myWaiver.memberSignatureUrl ? (
                      <img src={myWaiver.memberSignatureUrl} alt={t('簽名')}
                        style={{ width:'100%', maxWidth:280, border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5' }}/>
                    ) : <div style={{ fontSize:13, color:'#999' }}>{t('無簽名圖檔')}</div>}
                  </div>
                  <div style={{ fontSize:13, color:'#666', marginBottom:8 }}>
                    {t('簽署時間：')}{fmtTs(myWaiver.memberSignedAt)}
                  </div>
                  {myWaiver.parentRequired && (
                    <div style={{ marginTop:16, paddingTop:16, borderTop:'0.5px solid #F5EFEF' }}>
                      <div style={{ fontSize:11, color:'#999', marginBottom:6 }}>{t('法定代理人簽名')}</div>
                      {myWaiver.parentSignatureUrl ? (
                        <img src={myWaiver.parentSignatureUrl} alt={t('法定代理人簽名')}
                          style={{ width:'100%', maxWidth:280, border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', marginBottom:8 }}/>
                      ) : <div style={{ fontSize:13, color:'#999', marginBottom:8 }}>{t('尚未簽署')}</div>}
                      {myWaiver.parentName && <div style={{ fontSize:13, color:'#666' }}>{t('簽署人：')}{myWaiver.parentName}（{myWaiver.parentRelation || t('法定代理人')}）</div>}
                      {myWaiver.parentSignedAt && <div style={{ fontSize:13, color:'#666', marginTop:4 }}>{t('簽署時間：')}{fmtTs(myWaiver.parentSignedAt)}</div>}
                    </div>
                  )}
                </>
              )}
            </div>
            <div style={{ padding:'12px 0 36px' }}>
              <button onClick={() => setShowWaiver(false)}
                style={{ width:'100%', height:48, borderRadius:12, border:'0.5px solid #E8D5D5', background:'none', color:'#333', fontSize:14, cursor:'pointer' }}>{t('關閉')}</button>
            </div>
          </div>
        </div>
      )}

      <MemberBottomNav navigate={navigate} />
    </div>
  );
}
