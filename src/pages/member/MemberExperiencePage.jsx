import { useState, useEffect, useRef } from 'react';
import ErrorAlertModal from '../../components/ErrorAlertModal';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { memberClient } from '../../api/client';
import ParticipantsImport, { mergeImported, MAX_PARTICIPANTS } from '../../components/ParticipantsImport';
import dayjs from 'dayjs';
import PaymentSection, { isTransferInfoComplete } from '../../components/PaymentSection';
import PaymentFlow from '../../components/PaymentFlow';
import { useOnlineFlowEnabled } from '../../utils/paymentMethods';
import TransferReuploadModal from '../../components/TransferReuploadModal';
import { tc } from '../../utils/courseNameI18n';

// 參加者生日為民國格式（如 "920110"＝民國92年）；相容 ISO。未滿 4 歲回 true。
const participantUnder4 = (s) => {
  if (!s) return false;
  const str = String(s).trim();
  let d;
  if (str.includes('-')) d = dayjs(str);
  else {
    const digits = str.replace(/\D/g, '');
    if (digits.length < 5) return false;
    const year = parseInt(digits.slice(0, -4), 10) + 1911;
    const mmdd = digits.slice(-4);
    d = dayjs(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`);
  }
  return d.isValid() && dayjs().diff(d, 'year') < 4;
};

// 只留抱石體驗課程；小蜘蛛人（兒童）/抱石技巧班已併入「課程試上」報名
// tiers 為 API（/experience-bookings/settings）讀取失敗時的備援值，比照後端 defaultSettings() 的
// 預設級距（見 experienceService.js）——2026-09-14 修復：原本這裡的 unitPrice 對 'general' 型別是
// 一段寫死的三元運算式（getGeneralPrice），完全不讀 courseSettings 實際抓回來的級距表，即使該資料
// 早已成功載入也不採用；管理員之後若在後台調整價格，會員這頁的預覽金額仍會停在舊價格（後端送出時
// 仍會用即時設定正確覆寫收費，故實際金額不受影響，但畫面預覽會跟實際收費對不上）。改成與公開預約頁
// （PublicExperienceBookingPage.jsx）同一套「讀 tiers 動態查」邏輯，兩處單一真相、不再各自硬編碼。
const FALLBACK_COURSE_TYPES = [
  { id:'general', label:t('抱石體驗課程（依人數計費）'), pricingType:'tiered',
    tiers:[{min:1,max:1,price:975},{min:2,max:3,price:875},{min:4,max:5,price:825},{min:6,max:12,price:775}] },
];
const NATIONALITIES = ['台灣','中國','香港','澳門','美國','日本','韓國','其他'];

const inp = { width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' };

export default function MemberExperiencePage() {
  const { member } = useMember();
  const navigate = useNavigate();
  const location = useLocation();
  const onlinePayEnabled = useOnlineFlowEnabled('experience');
  const [myBookings, setMyBookings] = useState([]);
  // 課程試上（kind==='trial'）已改顯示於「課程總覽 → 課程試上」，此頁「我的預約」分頁與計數只算一般體驗（2026-09-07）
  const generalBookingsCount = myBookings.filter(b => b.kind !== 'trial').length;
  const [reupTarget, setReupTarget] = useState(null);
  const [bkCancel, setBkCancel] = useState(null);   // 取消預約：{ b, form:{bankCode,account,accountName} }
  const [bkEdit, setBkEdit] = useState(null);       // 修改預約：{ b, form }
  const [bkSaving, setBkSaving] = useState(false); // 轉帳被退回 → 重新上傳補正
  const [courseSettings, setCourseSettings] = useState(null);
  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') === 'my' ? 'my' : 'apply');
  // 進頁選單：有帶 ?tab= 深連結（如首頁提醒卡片 ?tab=my）代表是既有流程直接指名進來，跳過選單；
  // 無參數（如首頁「體驗課程」快速功能鍵）才先給「專班體驗 / 課程試上」選單（2026-09-13）。
  const hasTabParam = new URLSearchParams(window.location.search).has('tab');
  const [view, setView] = useState(hasTabParam ? 'general' : 'choose');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');
  const [payFor, setPayFor] = useState(null); // { bookingId, fee, gymId }

  const [gymId, setGymId] = useState('gym-hsinchu');
  const [courseType, setCourseType] = useState('general');
  const [bookingDate, setBookingDate] = useState('');
  const [bookingTime, setBookingTime] = useState('');
  const [facebookName, setFacebookName] = useState('');
  const [notes, setNotes] = useState('');
  const [payment, setPayment] = useState({ method:'transfer', paymentDate:'', bankLastFive:'' });
  const [participants, setParticipants] = useState([{ name:'', idNumber:'', birthday:'', nationality:'台灣' }]);
  const [submitting, setSubmitting] = useState(false);

  const [alertModal, setAlertModal] = useState(null);
  const showMsg = (msg, type='ok') => setAlertModal({ message: msg, type }); // 成功/錯誤一律彈窗（原頂部橫幅易被忽略）

  // ⚠️ 由 mount effect（原為獨立重複的 inline fetch，已改呼叫此函式共用同一份序號保護）與取消/修改
  // 預約動作觸發；序號只採用最新一次回應，避免過期資料蓋掉剛取消/修改後的最新預約狀態。
  const bookingsSeqRef = useRef(0);
  const refreshBookings = () => {
    const seq = ++bookingsSeqRef.current;
    return memberClient.get('/experience-bookings/my')
      .then(r => { if (seq === bookingsSeqRef.current) setMyBookings(r.data.bookings||[]); })
      .catch(() => { if (seq === bookingsSeqRef.current) setMyBookings([]); });
  };
  // ⚠️ 2026-09-07 修復（既有問題，非本次新增）：不能讀 b.paymentStatus——experienceBookings 文件
  // 本身只有走轉帳待收款佇列確認收款才會寫入這欄位，員工按「確認收款」按鈕（一般體驗最常用的路徑）
  // 完全不會寫這欄位，導致這條路徑確認過款的預約取消時恆判為未付款、不會要求填退款帳號。改用
  // status==='confirmed'（兩條確認路徑皆會設定，是唯一可靠的「已確認收款」訊號；後端 member-cancel
  // 已同步改用同一判斷）。
  const bkPaid = (b) => b.status === 'confirmed' && (b.totalFee||0) > 0;
  const bkEditable = (b) => ['pending','confirmed'].includes(b.status) && b.bookingDate && dayjs().format('YYYY-MM-DD') < b.bookingDate;
  const doBkCancel = async () => {
    if (!bkCancel) return;
    const { b, form } = bkCancel;
    if (bkPaid(b) && b.paidOnline !== true && (!form.bankCode || !form.account)) { showMsg(t('請填寫退款銀行代碼與帳號'),'red'); return; }
    setBkSaving(true);
    try {
      const res = await memberClient.post(`/experience-bookings/${b.id}/member-cancel`,
        bkPaid(b) && b.paidOnline !== true ? { refundBankCode:form.bankCode, refundAccount:form.account, refundAccountName:form.accountName||'' } : {});
      showMsg(res.data?.message || t('預約已取消')); setBkCancel(null); refreshBookings();
    } catch (err) { showMsg(err.response?.data?.message || t('取消失敗'),'red'); }
    finally { setBkSaving(false); }
  };
  const doBkEdit = async () => {
    if (!bkEdit) return;
    const { b, form } = bkEdit;
    setBkSaving(true);
    try {
      const payload = b.kind==='trial' ? { sessionId: form.sessionId } : { bookingDate: form.bookingDate, bookingTime: form.bookingTime };
      const res = await memberClient.put(`/experience-bookings/${b.id}/member-edit`, payload);
      showMsg(res.data?.message || t('已更新')); setBkEdit(null); refreshBookings();
    } catch (err) { showMsg(err.response?.data?.message || t('修改失敗'),'red'); }
    finally { setBkSaving(false); }
  };

  useEffect(() => {
    memberClient.get('/experience-bookings/settings').then(r => setCourseSettings(r.data)).catch(()=>{});
    if (member?.id) refreshBookings();
  }, [member?.id]);

  const addParticipant = () => setParticipants(p=>p.length >= MAX_PARTICIPANTS ? p : [...p,{ name:'', idNumber:'', birthday:'', nationality:'台灣' }]);
  const removeParticipant = (i) => { if (participants.length>1) setParticipants(p=>p.filter((_,idx)=>idx!==i)); };
  const updateParticipant = (i, field, val) => setParticipants(p=>p.map((item,idx)=>idx===i?{...item,[field]:val}:item));

  const n = participants.length;
  const currentCT = (courseSettings?.courseTypes || FALLBACK_COURSE_TYPES).find(c=>c.id===courseType);
  const needsIns = currentCT ? currentCT.needsInsurance !== false : true; // 該課程是否需保險（決定是否填身分證/國籍）
  // 與後端 routes/experienceBookings.js（POST / 及 POST /public 皆同一套）、公開預約頁完全一致的
  // 「依人數查級距」公式——單一真相，不再對 'general' 型別另外寫死一份。
  const unitPrice = currentCT
    ? (currentCT.pricingType === 'tiered' && Array.isArray(currentCT.tiers)
        ? (currentCT.tiers.find(t => n >= t.min && n <= t.max)?.price ?? currentCT.tiers[currentCT.tiers.length - 1]?.price ?? 0)
        : (currentCT.price || 0))
    : 0;
  const totalFee = unitPrice * n;

  const anyParticipantUnder4 = participants.some(p => participantUnder4(p.birthday));

  const handleSubmit = async () => {
    if (!bookingDate) { showMsg(t('請填寫預約體驗日期'),'red'); return; }
    if (!bookingTime) { showMsg(t('請填寫預約時間'),'red'); return; }
    const invalid = participants.find(p => !p.name.trim() || (needsIns && (!p.idNumber.trim() || !p.birthday.trim())));
    if (invalid) { showMsg(needsIns ? t('請填寫所有參加者的姓名、身分證字號、生日') : t('請填寫所有參加者的姓名'),'red'); return; }
    if (anyParticipantUnder4) { showMsg(t('未滿 4 歲無法報名課程/體驗'),'red'); return; }
    if (!isTransferInfoComplete(payment)) { showMsg(t('請完整填寫匯款銀行、日期、末五碼與實際匯款金額'),'red'); return; }
    setSubmitting(true);
    try {
      const res = await memberClient.post('/experience-bookings', {
        memberId: member.id, gymId, courseType, bookingDate, bookingTime,
        contactName: member.name, contactEmail: member.email, contactPhone: member.phone, facebookName,
        participants, totalFee, paymentDate: payment.paymentDate, bankLastFive: payment.bankLastFive, paymentMethod: payment.method, paidAmount: payment.paidAmount || null, notes,
      });
      if (res.data?.isSimulation) { showMsg(res.data.message || t('🧪 模擬報名完成！已寄確認信，此為模擬、未實際報名'), 'ok'); return; }
      const bookingId = res.data.id; const fee = totalFee;
      // 轉帳：建立 transferRecords（填末五碼）→ 待辦頁確認收款（確認時自動確認此預約）
      if (payment.method === 'transfer' && bookingId) {
        try {
          const fd = new FormData();
          fd.append('memberId', member.id);
          fd.append('memberName', member.name || '');
          fd.append('gymId', gymId);
          fd.append('orderType', 'experience');
          fd.append('refId', bookingId);
          fd.append('orderName', '體驗課程');
          fd.append('amount', totalFee || 0);
          fd.append('bankLastFive', payment.bankLastFive || '');
          fd.append('bankName', payment.bankName || '');
          fd.append('paymentDate', payment.paymentDate || '');
          if (payment.paidAmount) fd.append('paidAmount', payment.paidAmount);
          await memberClient.post('/transfers/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        } catch (e) { /* 不阻斷預約 */ }
      }
      setParticipants([{ name:'', idNumber:'', birthday:'', nationality:'台灣' }]);
      setBookingDate(''); setBookingTime(''); setPayment({ method:'transfer', paymentDate:'', bankLastFive:'' }); setNotes('');
      const r = await memberClient.get('/experience-bookings/my');
      setMyBookings(r.data.bookings||[]);
      setTab('my');
      if (onlinePayEnabled && fee > 0) setPayFor({ bookingId, fee, gymId });
      else showMsg(res.data.message || t('預約已送出！'));
    } catch(err) { showMsg(err.response?.data?.message||t('送出失敗'),'red'); }
    finally { setSubmitting(false); }
  };

  const NavBar = () => <MemberBottomNav navigate={navigate} />;

  return (
    <div style={{ minHeight:'100vh', background:'#FBF5F5', paddingBottom:80 }}>
      {/* 線上付款 Modal（Phase 1：體驗預約）*/}
      {payFor && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:380, padding:20 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
              <div style={{ fontWeight:600, fontSize:15 }}>{t('完成繳費')}</div>
              <button onClick={()=>{ setPayFor(null); showMsg(t('預約已保留，可於「我的預約」完成繳費或改用匯款')); }} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
            </div>
            <PaymentFlow
              client={memberClient}
              orderType="experience"
              orderRef={{ bookingId: payFor.bookingId }}
              amount={payFor.fee}
              gymId={payFor.gymId}
              onPaid={()=>{ setPayFor(null); showMsg(t('繳費完成，預約已確認！')); memberClient.get('/experience-bookings/my').then(r=>setMyBookings(r.data.bookings||[])); }}
              onCancel={()=>{ setPayFor(null); showMsg(t('預約已保留，可於「我的預約」完成繳費或改用匯款')); }}
            />
          </div>
        </div>
      )}

      <div style={{ background:'#8B1A1A', padding:'16px 20px 14px', color:'#fff', display:'flex', alignItems:'center', gap:12 }}>
        <button onClick={()=>{ if (view==='general' && !hasTabParam) setView('choose'); else navigate('/member/home'); }}
          style={{ background:'none', border:'none', color:'#fff', fontSize:20, cursor:'pointer', padding:0 }}>‹</button>
        <div style={{ fontSize:18, fontWeight:700, display:'flex', alignItems:'center', gap:7 }}>
          <img src="/experience-course.jpg" alt="" style={{ width:22, height:22, objectFit:'cover', borderRadius:5, display:'block' }}/>
          {t('體驗課程預約')}
        </div>
      </div>

      <ErrorAlertModal modal={alertModal} onClose={() => setAlertModal(null)} />

      {view==='choose' && (
        <div style={{ padding:'20px 16px', display:'flex', flexDirection:'column', gap:12 }}>
          <div style={{ fontSize:13, color:'#666', marginBottom:2 }}>{t('請選擇要進行的項目：')}</div>
          <div onClick={()=>setView('general')}
            style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'18px 16px', cursor:'pointer', display:'flex', alignItems:'center', gap:14 }}>
            <img src="/experience-course.jpg" alt="" style={{ width:36, height:36, objectFit:'cover', borderRadius:8, flexShrink:0 }}/>
            <div style={{ flex:1, textAlign:'left' }}>
              <div style={{ fontSize:15, fontWeight:600 }}>{t('抱石體驗課程')}</div>
              <div style={{ fontSize:12, color:'#999', marginTop:2 }}>{t('依人數計費的專班體驗，適合初次接觸攀岩')}</div>
            </div>
            <div style={{ fontSize:16, color:'#C9B4B4' }}>›</div>
          </div>
          <div onClick={()=>navigate('/member/courses?tab=trial')}
            style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'18px 16px', cursor:'pointer', display:'flex', alignItems:'center', gap:14 }}>
            <div style={{ fontSize:28 }}>📚</div>
            <div style={{ flex:1, textAlign:'left' }}>
              <div style={{ fontSize:15, fontWeight:600 }}>{t('課程試上')}</div>
              <div style={{ fontSize:12, color:'#999', marginTop:2 }}>{t('報名某個正在開的週課，單堂體驗')}</div>
            </div>
            <div style={{ fontSize:16, color:'#C9B4B4' }}>›</div>
          </div>
        </div>
      )}

      {view==='general' && (<>
      {msg && <div style={{ margin:'12px 16px 0', background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>}

      <div style={{ display:'flex', margin:'14px 16px 0', background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
        {[{key:'apply',label:t('填寫預約')},{key:'my',label:`${t('我的預約')}${generalBookingsCount?` (${generalBookingsCount})`:''}`}].map(tabItem=>(
          <button key={tabItem.key} onClick={()=>setTab(tabItem.key)}
            style={{ flex:1, height:38, border:'none', background:tab===tabItem.key?'#8B1A1A':'#fff', color:tab===tabItem.key?'#fff':'#666', fontSize:13, fontWeight:tab===tabItem.key?600:400, cursor:'pointer' }}>
            {tabItem.label}
          </button>
        ))}
      </div>

      <div style={{ padding:'14px 16px' }}>
        {tab==='apply' && (
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            {/* 課程介紹（僅設定有填寫時顯示） */}
            {courseSettings?.description && (
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, fontSize:13, color:'#444', lineHeight:1.8, textAlign:'left', whiteSpace:'pre-wrap' }}>
                {courseSettings.description}
              </div>
            )}
            {/* 說明 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, fontSize:12, color:'#666', lineHeight:1.9 }}>
              📋 {courseSettings?.notice || t('請先透過粉絲頁確認體驗日期、時間及費用後再填寫本預約單')}<br/>
              💳 {t('請於 ')}<strong>{courseSettings?.paymentDeadlineDays||3}{t(' 日內')}</strong>{t(' 匯款以確保預約')}
            </div>

            {/* 場館 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t('體驗場館')}</div>
              <div style={{ display:'flex', gap:8 }}>
                {[{id:'gym-hsinchu',label:t('新竹館')},{id:'gym-shilin',label:t('士林館')}].map(g=>(
                  <button key={g.id} onClick={()=>setGymId(g.id)}
                    style={{ flex:1, height:40, borderRadius:8, border:`1.5px solid ${gymId===g.id?'#8B1A1A':'#E8D5D5'}`, background:gymId===g.id?'#FBF5F5':'#fff', color:gymId===g.id?'#8B1A1A':'#666', fontSize:13, fontWeight:gymId===g.id?600:400, cursor:'pointer' }}>
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 課程類型 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t('課程類型')}</div>
              {(courseSettings?.courseTypes?.filter(ct=>ct.active!==false) || FALLBACK_COURSE_TYPES).map(ct=>(
                <label key={ct.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer' }}>
                  <input type="radio" checked={courseType===ct.id} onChange={()=>setCourseType(ct.id)} style={{ accentColor:'#8B1A1A' }}/>
                  <span style={{ fontSize:13 }}>{ct.label}</span>
                </label>
              ))}
              {courseType==='general' && (
                <div style={{ marginTop:10, background:'#FBF5F5', borderRadius:8, padding:'8px 12px', fontSize:11, color:'#666' }}>
                  {t('1人:975｜2-3人:875｜4-5人:825｜6-12人:775 元/人')}
                </div>
              )}
            </div>

            {/* 日期時間 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t('預約日期與時間')}</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:10 }}>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('體驗日期 *')}</label>
                  <input type="date" value={bookingDate} onChange={e=>setBookingDate(e.target.value)}
                    min={dayjs().add(1,'day').format('YYYY-MM-DD')} style={inp}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('時間（如16:00）*')}</label>
                  <input value={bookingTime} onChange={e=>setBookingTime(e.target.value)} placeholder="ex: 16:00-17:30" style={inp}/>
                </div>
              </div>
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('Facebook 用戶名（便於聯繫）')}</label>
                <input value={facebookName} onChange={e=>setFacebookName(e.target.value)} placeholder={t('請填寫 Facebook 用戶名')} style={inp}/>
              </div>
            </div>

            {/* 參加者名單 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
                <div style={{ fontSize:13, fontWeight:600 }}>{t('參加者資料')}{needsIns ? t('（保險用）') : ''}</div>
                <button onClick={addParticipant}
                  style={{ height:30, padding:'0 12px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('+ 新增人員')}</button>
              </div>
              <ParticipantsImport http={memberClient} onImport={(list) => { const r = mergeImported(participants, list); setParticipants(r.list); return r.cut; }} />
              {participants.map((p,i)=>(
                <div key={i} style={{ background:'#FBF5F5', borderRadius:10, padding:12, marginBottom:10, border:'0.5px solid #E8D5D5' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
                    <div style={{ fontSize:12, fontWeight:600, color:'#8B1A1A' }}>{t('第 ')}{i+1}{t(' 位')}</div>
                    {participants.length>1 && (
                      <button onClick={()=>removeParticipant(i)}
                        style={{ width:24, height:24, borderRadius:6, background:'#FCEBEB', color:'#A32D2D', border:'none', fontSize:14, cursor:'pointer', lineHeight:1 }}>✕</button>
                    )}
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                    <div style={{ gridColumn:'1/-1' }}>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>
                        {t('姓名 *')} {needsIns && <span style={{ color:'#A32D2D', fontWeight:600 }}>{t('（投保用，須填寫真實姓名，不可用暱稱代替）')}</span>}
                      </label>
                      <input value={p.name} onChange={e=>updateParticipant(i,'name',e.target.value)} placeholder={t('請填寫真實姓名')} style={{ ...inp, background:'#fff' }}/>
                    </div>
                    {needsIns && (<>
                    <div style={{ gridColumn:'1/-1' }}>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>{t('身分證字號 / 居留證號 *')}</label>
                      <input value={p.idNumber} onChange={e=>updateParticipant(i,'idNumber',e.target.value)} placeholder="A123456789" style={{ ...inp, background:'#fff', fontFamily:'monospace', letterSpacing:1 }}/>
                    </div>
                    <div>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>{t('生日（西元）*')}</label>
                      <input type="date" value={p.birthday} onChange={e=>updateParticipant(i,'birthday',e.target.value)} max={new Date().toISOString().slice(0,10)}
                        style={{ ...inp, background:'#fff' }}/>
                    </div>
                    <div>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>{t('國籍')}</label>
                      <select value={NATIONALITIES.includes(p.nationality)?p.nationality:'其他'} onChange={e=>{
                        if (e.target.value==='其他') updateParticipant(i,'nationality','');
                        else updateParticipant(i,'nationality',e.target.value);
                      }} style={{ ...inp, background:'#fff', cursor:'pointer' }}>
                        {NATIONALITIES.map(nat=><option key={nat} value={nat}>{t(nat)}</option>)}
                      </select>
                      {!NATIONALITIES.slice(0,-1).includes(p.nationality) && (
                        <input value={p.nationality} onChange={e=>updateParticipant(i,'nationality',e.target.value)}
                          placeholder={t('請填寫國籍')} style={{ ...inp, background:'#fff', marginTop:6 }}/>
                      )}
                    </div>
                    </>)}
                  </div>
                </div>
              ))}
              {/* 費用小計 */}
              <div style={{ marginTop:8, background:'#FBF5F5', borderRadius:8, padding:'8px 12px', display:'flex', justifyContent:'space-between', fontSize:13 }}>
                <span style={{ color:'#666' }}>{n}{t(' 人 × NT$')}{unitPrice}{t('/人')}</span>
                <span style={{ fontWeight:700, color:'#8B1A1A' }}>{t('合計 NT$')}{totalFee}</span>
              </div>
            </div>

            {/* 付款 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t('付款資訊')}</div>
              {(() => {
                const bankKey = gymId === 'gym-hsinchu' ? 'hsinchu' : 'shilin';
                const bank = courseSettings?.bankInfo?.[bankKey] || {};
                return <PaymentSection value={payment} onChange={setPayment}
                  methods={['transfer']}
                  amount={totalFee}
                  bankInfo={{ bankName: bank.bankName||'富邦銀行(012)', branch: bank.branch||'竹北分行', account: bank.account||'746102003014', accountName: bank.accountName||'紅石攀岩有限公司' }}/>;
              })()}
            </div>

            <div>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>{t('其他備註')}</label>
              <textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
            </div>

            {anyParticipantUnder4 && (
              <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 12px', marginBottom:10, fontSize:13, color:'#B3261E', textAlign:'left' }}>
                {t('參加者中有未滿 4 歲者，無法報名體驗。')}
              </div>
            )}
            <button onClick={handleSubmit} disabled={submitting || anyParticipantUnder4}
              style={{ width:'100%', height:48, borderRadius:12, background:(submitting||anyParticipantUnder4)?'#ccc':'#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:600, cursor:(submitting||anyParticipantUnder4)?'not-allowed':'pointer' }}>
              {submitting ? t('送出中...') : t('✓ 送出預約申請')}
            </button>
          </div>
        )}

        {tab==='my' && (() => {
          // 課程試上（kind==='trial'）改顯示於「課程總覽 → 課程試上」分頁上方，這裡只留一般體驗預約
          // （2026-09-07）；myBookings 底層仍抓兩者一起，僅在此渲染層過濾，取消/修改等既有邏輯不受影響。
          const generalBookings = myBookings.filter(b => b.kind !== 'trial');
          return (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {generalBookings.length>0 && (
              <div style={{ background:'#FBF5E9', border:'0.5px solid #EBD9B0', borderRadius:12, padding:'12px 14px', fontSize:12.5, color:'#7A5A12', lineHeight:1.6, textAlign:'left' }}>
                📢 <strong>{t('提醒')}</strong>{t('：請所有參加體驗課程的朋友先註冊紅石會員，以加速入場流程（需完成')}<strong>{t('風險安全聲明書')}</strong>{t('及')}<strong>{t('墜落測驗同意書')}</strong>{t('簽署）。')}
              </div>
            )}
            {generalBookings.length===0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('尚無預約記錄')}</div>}
            {generalBookings.map(b=>{
              const sl = { pending:{bg:'#FAEEDA',color:'#854F0B',text:t('待確認')}, confirmed:{bg:'#E6F4EB',color:'#2D7D46',text:t('已確認')}, cancelled:{bg:'#FCEBEB',color:'#A32D2D',text:t('已取消')} }[b.status]||{bg:'#F0EDED',color:'#666',text:b.status};
              return (
                <div key={b.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:6 }}>
                    <div>
                      <div style={{ fontWeight:600, fontSize:14 }}>{b.gymId==='gym-hsinchu'?t('新竹館'):t('士林館')} · {b.bookingDate} {b.bookingTime}</div>
                      <div style={{ fontSize:12, color:'#666', marginTop:2 }}>{b.numParticipants}{t(' 人 · NT$')}{b.totalFee}</div>
                    </div>
                    <span style={{ fontSize:11, fontWeight:600, padding:'2px 9px', borderRadius:8, background:sl.bg, color:sl.color }}>{sl.text}</span>
                  </div>
                  <div style={{ fontSize:11, color:'#999' }}>
                    {(b.participants||[]).map((p,i)=>`${p.name}`).join('、')}
                  </div>
                  {/* 轉帳被退回 → 補正 */}
                  {b.paymentStatus==='transfer_rejected' && b.status!=='cancelled' && (
                    <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                      <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{t('轉帳被退回')}{b.paymentRejectReason?`：${b.paymentRejectReason}`:''}</div>
                      <button onClick={()=>setReupTarget({ orderType:'experience', refId:b.id, orderName:`${t('體驗預約 ')}${b.bookingDate}`, amount:b.totalFee, gymId:b.gymId, reason:b.paymentRejectReason })}
                        style={{ marginTop:6, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                        {t('重新上傳轉帳')}
                      </button>
                    </div>
                  )}
                  {onlinePayEnabled && b.status==='pending' && b.paymentStatus!=='pending_confirm' && !b.bankLastFive && (b.totalFee||0) > 0 && (
                    <button onClick={()=>setPayFor({ bookingId:b.id, fee:b.totalFee, gymId:b.gymId })}
                      style={{ marginTop:8, height:30, padding:'0 14px', borderRadius:6, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, cursor:'pointer' }}>
                      {tt('改用線上付款（LINE Pay／街口）', 'Pay online instead (LINE Pay / JKOPay)', 'オンライン決済に切り替える（LINE Pay／街口）')}
                    </button>
                  )}
                  {onlinePayEnabled && b.status==='pending' && b.paymentStatus!=='pending_confirm' && !b.bankLastFive && (b.totalFee||0) > 0 && (
                    <div style={{ marginTop:4, fontSize:10.5, color:'#999' }}>{tt('若已匯款，請勿重複付款', 'If you have already transferred, please do not pay again.', 'すでに振込済みの場合は重複してお支払いにならないでください。')}</div>
                  )}
                  {b.paymentStatus==='pending_confirm' && b.status!=='cancelled' && (
                    <div style={{ marginTop:8, fontSize:11, color:'#854F0B' }}>{t('轉帳已重新送出，等待館方確認')}</div>
                  )}
                  {bkEditable(b) && (
                    <div style={{ display:'flex', gap:8, marginTop:10 }}>
                      <button onClick={()=>setBkEdit({ b, form: b.kind==='trial' ? { sessionId:'' } : { bookingDate:b.bookingDate, bookingTime:b.bookingTime||'' } })}
                        style={{ height:30, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #E8D5D5', color:'#444', fontSize:12, cursor:'pointer' }}>{t('修改')}</button>
                      <button onClick={()=>setBkCancel({ b, form:{ bankCode:'', account:'', accountName:'' } })}
                        style={{ height:30, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #C0392B', color:'#C0392B', fontSize:12, cursor:'pointer' }}>{t('取消預約')}</button>
                    </div>
                  )}
                  {['pending','confirmed'].includes(b.status) && !bkEditable(b) && (
                    <div style={{ marginTop:8, fontSize:11, color:'#999' }}>{t('活動一天前已鎖定，如需異動請洽櫃檯')}</div>
                  )}
                </div>
              );
            })}
          </div>
          );
        })()}
      </div>
      {/* 取消預約（已繳費需退款帳號、扣手續費退回） */}
      {bkCancel && (() => {
        const b = bkCancel.b;
        const fee = Number(courseSettings?.refundHandlingFee ?? 100);
        const refund = Math.max(0, (b.totalFee||0) - fee);
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={()=>{ if(!bkSaving) setBkCancel(null); }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:330, maxWidth:'92vw', maxHeight:'85vh', overflowY:'auto', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消預約')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:12, textAlign:'left' }}>
              {t('確定取消 ')}{b.bookingDate} {b.bookingTime}{t(' 的')}{b.kind==='trial'?t('試上'):t('體驗')}{t('預約嗎？')}
            </div>
            {bkPaid(b) ? (
              <>
                <div style={{ background:'#FBF5F5', borderRadius:10, padding:'10px 12px', marginBottom:12, fontSize:12, color:'#444', lineHeight:1.8, textAlign:'left' }}>
                  {t('已繳金額 NT$')}{(b.totalFee||0).toLocaleString()}{t(' − 手續費 NT$')}{fee.toLocaleString()}{t(' ＝ ')}<strong style={{ color:'#8B1A1A' }}>{t('預計退款 NT$')}{refund.toLocaleString()}</strong><br/>
                  {b.paidOnline === true ? tt('此預約為線上付款，退款將由館方原路退回您付款的帳戶，不需填寫銀行帳號。', 'You paid online, so the refund will be returned to your original payment method — no bank account needed.', 'オンライン決済のため、返金は元のお支払い方法へ返金されます。銀行口座の入力は不要です。') : t('退款將由館方匯至您提供的帳號。')}
                </div>
                {b.paidOnline !== true && (<>
                <div style={{ display:'grid', gridTemplateColumns:'100px 1fr', gap:8, marginBottom:8 }}>
                  <input value={bkCancel.form.bankCode} onChange={e=>setBkCancel(prev=>({ ...prev, form:{ ...prev.form, bankCode:e.target.value.replace(/\D/g,'').slice(0,3) } }))}
                    placeholder={t('銀行代碼 *')} style={{ height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box' }}/>
                  <input value={bkCancel.form.account} onChange={e=>setBkCancel(prev=>({ ...prev, form:{ ...prev.form, account:e.target.value.replace(/\D/g,'').slice(0,16) } }))}
                    placeholder={t('退款帳號 *')} style={{ height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box' }}/>
                </div>
                <input value={bkCancel.form.accountName} onChange={e=>setBkCancel(prev=>({ ...prev, form:{ ...prev.form, accountName:e.target.value } }))}
                  placeholder={t('戶名（選填）')} style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box', marginBottom:14 }}/>
                </>)}
              </>
            ) : (
              <div style={{ fontSize:12, color:'#999', marginBottom:14, textAlign:'left' }}>{t('尚未繳費，取消後無需退款。')}</div>
            )}
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={()=>setBkCancel(null)} disabled={bkSaving}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={doBkCancel} disabled={bkSaving}
                style={{ flex:1, height:44, borderRadius:12, background:'#C0392B', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{bkSaving?t('處理中...'):t('確定取消')}</button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* 修改預約（活動一天前）：體驗改日期/時段、試上換場次 */}
      {bkEdit && (() => {
        const b = bkEdit.b;
        // b.kind==='trial' 分支已不可能觸發（generalBookings 已濾除試上預約，這裡的 b 恆為一般體驗），
        // 保留條件式結構但移除已刪除的 openTrialSessions 參照，避免殘留未定義變數。
        const candidates = b.kind==='trial' ? [] : [];
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={()=>{ if(!bkSaving) setBkEdit(null); }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'22px 20px', width:330, maxWidth:'92vw', maxHeight:'85vh', overflowY:'auto', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:12, textAlign:'left' }}>{b.kind==='trial'?t('試上改期（換場次）'):t('修改體驗日期/時段')}</div>
            {b.kind==='trial' ? (
              candidates.length === 0 ? (
                <div style={{ fontSize:13, color:'#999', marginBottom:14, textAlign:'left' }}>{t('目前沒有其他可改期的同價場次；如需變更請取消後重新報名。')}</div>
              ) : (
                <div style={{ marginBottom:14 }}>
                  {candidates.map(sx => (
                    <label key={sx.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', borderRadius:8, border:`1.5px solid ${bkEdit.form.sessionId===sx.id?'#8B1A1A':'#EDE5E5'}`, marginBottom:6, cursor:'pointer', fontSize:13 }}>
                      <input type="radio" name="bkEditSession" checked={bkEdit.form.sessionId===sx.id}
                        onChange={()=>setBkEdit(prev=>({ ...prev, form:{ sessionId: sx.id } }))} style={{ accentColor:'#8B1A1A' }}/>
                      <span style={{ textAlign:'left' }}>{sx.date} {sx.startTime}~{sx.endTime}　{tc(sx.courseName)}</span>
                    </label>
                  ))}
                </div>
              )
            ) : (
              <>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4, textAlign:'left' }}>{t('體驗日期')}</label>
                <input type="date" value={bkEdit.form.bookingDate} min={dayjs().add(1,'day').format('YYYY-MM-DD')}
                  onChange={e=>setBkEdit(prev=>({ ...prev, form:{ ...prev.form, bookingDate:e.target.value } }))}
                  style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box', marginBottom:10 }}/>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4, textAlign:'left' }}>{t('時段（如 16:00-17:30）')}</label>
                <input value={bkEdit.form.bookingTime}
                  onChange={e=>setBkEdit(prev=>({ ...prev, form:{ ...prev.form, bookingTime:e.target.value } }))}
                  style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box', marginBottom:14 }}/>
              </>
            )}
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={()=>setBkEdit(null)} disabled={bkSaving}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={doBkEdit} disabled={bkSaving || (b.kind==='trial' && !bkEdit.form.sessionId)}
                style={{ flex:2, height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: (bkSaving||(b.kind==='trial'&&!bkEdit.form.sessionId))?'not-allowed':'pointer', opacity:(b.kind==='trial'&&!bkEdit.form.sessionId)?.6:1 }}>
                {bkSaving?t('儲存中...'):t('確認修改')}</button>
            </div>
          </div>
        </div>
        );
      })()}

      {reupTarget && (
        <TransferReuploadModal target={reupTarget} memberName={member?.name}
          onClose={()=>setReupTarget(null)}
          onDone={()=>{ setReupTarget(null); showMsg(t('已重新送出，等待館方確認收款')); memberClient.get('/experience-bookings/my').then(r=>setMyBookings(r.data.bookings||[])).catch(()=>{}); }} />
      )}
      </>)}
      <MemberLogoutButton />
      <NavBar/>
    </div>
  );
}
