import { useState, useEffect } from 'react';
import ErrorAlertModal from '../../components/ErrorAlertModal';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt, getMemberLang } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { getTeamFees, applyTeam, getMyTeamRecords, getTeamIntro } from '../../api/team';
import dayjs from 'dayjs';
import PaymentSection, { isTransferInfoComplete } from '../../components/PaymentSection';
import useGymBankAccounts from '../../hooks/useGymBankAccounts';
import { memberClient } from '../../api/client';

// 預設文字（員工端未設定時使用；英日文版走字典翻譯）
const DEFAULT_TEAM_INTRO = '一起約爬、週期性訓練、讀書會、比賽、約吃宵夜或唱歌……RedFlash 開放接受各種攀岩及其他交流，讓夥伴感受大家庭的溫暖，帶領大家一起精進！';
const DEFAULT_TEAM_BENEFITS = [
  '加入山協團體會員，可報名全國賽事（每年2月、9月更新）',
  '每週一次團練',
  '定期肢體評估（預計3月、8月各一次）',
  '館內九折優惠（門票、季票、課程及百元以上商品）',
  '優先報名紅石主辦比賽與講座',
  '優惠參加戶外攀岩及隊內模擬賽',
  '特約復健科診所優惠',
  '優惠運動按摩',
  '免費使用 InBody 體組成測量',
];

const STATUS = {
  pending:   { bg:'#FAEEDA', color:'#854F0B', text:'待審核' },
  active:    { bg:'#E6F4EB', color:'#2D7D46', text:'正式隊員' },
  cancelled: { bg:'#FCEBEB', color:'#A32D2D', text:'已退隊' },
  rejected:  { bg:'#FCEBEB', color:'#A32D2D', text:'已退回' },
}; // text 顯示時走 t() 查字典

export default function MemberTeamPage() {
  const { member } = useMember();
  const navigate = useNavigate();
  const location = useLocation();

  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') === 'apply' ? 'apply' : 'info'); // ?tab=apply 直接開「申請加入」
  const [fees, setFees] = useState(null);
  const [introCfg, setIntroCfg] = useState(null); // 員工端「設定 → 攀岩隊介紹」編輯的文字；空白＝使用下方預設
  const [myRecords, setMyRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');
  const [submitting, setSubmitting] = useState(false);

  // 表單欄位
  // 個人資料確認（山協會員用）：進頁時向後端讀最新的性別、生日、手機、Email（不用登入時的快取，避免舊資料或缺欄位）
  const [profile, setProfile] = useState(null);          // null＝讀取中
  const [profileFailed, setProfileFailed] = useState(false);
  const [profileConfirmed, setProfileConfirmed] = useState(false);
  const [tried, setTried] = useState(false);             // 按過「繼續」後，才把沒填的必填欄位標紅
  const [idNumber, setIdNumber] = useState('');
  const [address, setAddress] = useState('');
  const [primaryGym, setPrimaryGym] = useState('新竹紅石');
  const { bankInfoForGym } = useGymBankAccounts(); // 年費收款帳號依「主要岩館」顯示（2026-11-10 修，原寫死新竹）
  const gymIdOf = (pg) => pg === '士林紅石' ? 'gym-shilin' : 'gym-hsinchu';
  // 入隊轉帳被退回 → 重新上傳
  const [reupDate, setReupDate] = useState('');
  const [reupLast5, setReupLast5] = useState('');
  const [reupBankName, setReupBankName] = useState('');
  const [reupPaidAmount, setReupPaidAmount] = useState('');
  const [reupBusy, setReupBusy] = useState(false);
  const handleReupload = async () => {
    if (!reupBankName.trim()) { alert(t('請填寫匯款銀行名稱')); return; }
    if (!reupDate.trim()) { alert(t('請填寫轉帳日期')); return; }
    if (!reupLast5.trim()) { alert(t('請填寫匯款帳號末五碼')); return; }
    if (!(Number(reupPaidAmount) > 0)) { alert(t('請填寫實際匯款金額')); return; }
    setReupBusy(true);
    try {
      const { submitTransferRecord } = await import('../../api/transfers');
      await submitTransferRecord({
        orderType: 'team_member', refId: currentYearRecord.id,
        orderName: `攀岩隊年費（${currentYearRecord.year}）`,
        amount: currentYearRecord.expectedFee || 0,
        gymId: currentYearRecord.primaryGym === '士林紅石' ? 'gym-shilin' : 'gym-hsinchu',
        memberName: member?.name || '', bankLastFive: reupLast5.trim(), bankName: reupBankName.trim(),
        paymentDate: reupDate.trim(), paidAmount: reupPaidAmount,
      });
      alert(t('已重新送出，等待工作人員確認收款'));
      window.location.reload();
    } catch (e) { alert(e.response?.data?.message || t('送出失敗')); }
    finally { setReupBusy(false); }
  };
  const [lineId, setLineId] = useState(member?.lineId || '');
  const [joinReasons, setJoinReasons] = useState([]);
  const [trainingContent, setTrainingContent] = useState('');
  const [wishActivities, setWishActivities] = useState('');
  const [currentGrade, setCurrentGrade] = useState('');
  const [weeklyFrequency, setWeeklyFrequency] = useState('');
  const [noJersey, setNoJersey] = useState(false);
  const [jerseySize, setJerseySize] = useState('');
  const [paymentAmount, setPaymentAmount] = useState(''); // 應繳隊費（非「實際匯款金額」，隊費一律轉帳）
  const [paymentData, setPaymentData] = useState({ method: 'transfer' }); // { paymentDate, bankLastFive, bankName, paidAmount }
  const [otherSuggestions, setOtherSuggestions] = useState('');
  const [agreedPrivacy, setAgreedPrivacy] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);

  const year = fees?.applyYear || dayjs().year(); // 目前開放申請的年度（員工端「攀岩隊年費設定」的申請年度，例如年底先開放下一年度）
  // 員工端自訂文字：目前語言有填就用；英日文沒填但中文有填就顯示中文（避免英日版仍是舊翻譯）
  const _lang = getMemberLang();
  const customIntro = introCfg ? (introCfg.intro?.[_lang] || introCfg.intro?.zh || '') : '';
  const customBenefits = (() => { if (!introCfg) return null; const l = introCfg.benefits?.[_lang]; if (l && l.length) return l; const z = introCfg.benefits?.zh; return z && z.length ? z : null; })();
  const [alertModal, setAlertModal] = useState(null);
  const showMsg = (msg, type='ok') => setAlertModal({ message: msg, type }); // 成功/錯誤一律彈窗（原頂部橫幅易被忽略）

  useEffect(() => {
    Promise.allSettled([
      getTeamFees(),
      member?.id ? getMyTeamRecords() : Promise.resolve({ data: { records: [] } }),
      getTeamIntro(),
    ]).then(([fr, rr, ir]) => {
      if (ir.status==='fulfilled') setIntroCfg(ir.value.data);
      if (fr.status==='fulfilled') {
        const f = fr.value.data;
        setFees(f);
        setPaymentAmount(String(f.currentFee || f.fullYearFee || 3000));
      }
      if (rr.status==='fulfilled') setMyRecords(rr.value.data.records || []);
    }).finally(() => setLoading(false));
  }, [member?.id]);

  useEffect(() => {
    if (!member?.id) return;
    memberClient.get('/auth/member/me')
      .then(r => { const m = r.data?.member || {}; setProfile({ name: m.name || member.name, gender: m.gender || '', birthday: m.birthday || '', phone: m.phone || member.phone || '', email: m.email || '' }); })
      .catch(() => setProfileFailed(true));
  }, [member?.id]);
  const profileOk = !!profile && !!profile.gender && !!profile.birthday;

  const currentYearRecord = myRecords.find(r => r.year === year);
  const expectedFee = fees ? (noJersey ? Math.max(0, Number(paymentAmount) - fees.jerseyDiscount) : Number(paymentAmount)) : 0;

  const toggleReason = (r) => setJoinReasons(prev =>
    prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]
  );

  // 第一頁必填檢查（按「繼續填寫繳費資料」前）：回傳第一個缺漏的提示，齊全回傳 ''
  const step1Error = () => {
    if (!profile) return profileFailed ? t('無法讀取個人資料，請重新整理頁面') : t('個人資料讀取中，請稍候');
    if (!profileOk) return t('請先到「個人資料」補填性別與生日（辦理山協會員用）');
    if (!profileConfirmed) return t('請勾選「我已確認以上個人資料正確」');
    if (!idNumber.trim()) return t('請填寫身分證字號（山協保險用）');
    if (!address.trim()) return t('請填寫地址');
    if (!lineId.trim()) return t('請填寫 Line ID（加入隊群組用）');
    if (!joinReasons.length) return t('請選擇至少一項加入原因');
    if (!currentGrade) return t('請選擇目前抱石最高級數');
    if (!weeklyFrequency) return t('請選擇每週頻率');
    if (!agreedPrivacy) return t('請同意個資使用聲明');
    return '';
  };
  const goPay = () => {
    setTried(true);
    const e = step1Error();
    if (e) { showMsg(e, 'red'); return; }
    setShowPayModal(true);
  };

  const handleSubmit = async () => {
    const { paymentDate, bankLastFive, bankName, paidAmount } = paymentData;
    { const e1 = step1Error(); if (e1) { showMsg(e1, 'red'); setShowPayModal(false); return; } }
    if (!isTransferInfoComplete(paymentData)) { showMsg(t('請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return; }
    if (!joinReasons.length) { showMsg(t('請選擇至少一項加入原因'), 'red'); return; }
    if (!currentGrade) { showMsg(t('請選擇目前抱石最高級數'), 'red'); return; }
    if (!weeklyFrequency) { showMsg(t('請選擇每週頻率'), 'red'); return; }
    if (!agreedPrivacy) { showMsg(t('請同意個資使用聲明'), 'red'); return; }
    setSubmitting(true);
    try {
      const amount = noJersey ? expectedFee : Number(paymentAmount);
      const res = await applyTeam({
        memberId: member.id,
        memberName: member.name,
        memberPhone: profile?.phone || member.phone,
        memberEmail: profile?.email || member.email,
        memberGender: profile?.gender || member.gender,
        memberBirthday: profile?.birthday || member.birthday,
        profileConfirmed,
        idNumber, address, primaryGym, lineId,
        joinReasons, trainingContent, wishActivities,
        currentGrade, weeklyFrequency,
        paymentAmount: amount,
        paymentDate, bankLastFive,
        noJersey, jerseySize: noJersey ? '' : jerseySize,
        otherSuggestions, agreedPrivacy,
      });
      // 隊費一律轉帳：建立 transferRecords → 待辦頁確認收款（確認時自動開通隊員資格）
      if (res?.data?.id) {
        try {
          const { submitTransferRecord } = await import('../../api/transfers');
          await submitTransferRecord({
            memberId: member.id, memberName: member.name, gymId: gymIdOf(primaryGym),
            orderType: 'team_member', refId: res.data.id, orderName: `攀岩隊年費（${year}）`,
            amount, bankLastFive, bankName, paymentDate, paidAmount,
          });
        } catch (e) { /* 不阻斷申請 */ }
      }
      showMsg(tt(`申請已送出！年費 NT$${noJersey ? expectedFee : paymentAmount}，請完成匯款後等待確認`,
        `Application submitted! Annual fee NT$${noJersey ? expectedFee : paymentAmount} — please complete the transfer and wait for confirmation`,
        `申請を送信しました！年会費 NT$${noJersey ? expectedFee : paymentAmount}、振込を完了し確認をお待ちください`));
      setShowPayModal(false);
      setTab('my');
      const rr = await getMyTeamRecords();
      setMyRecords(rr.data.records || []);
    } catch (err) {
      showMsg(err.response?.data?.message || t('申請失敗'), 'red');
    } finally { setSubmitting(false); }
  };

  const NavBar = () => <MemberBottomNav navigate={navigate} />;

  return (
    <div style={{ minHeight:'100vh', background:'#FBF5F5', paddingBottom:80 }}>
      <div style={{ background:'#8B1A1A', padding:'16px 20px 14px', color:'#fff', display:'flex', alignItems:'center', gap:12 }}>
        <button onClick={() => navigate('/member/home')} style={{ background:'none', border:'none', color:'#fff', fontSize:20, cursor:'pointer', padding:0 }}>‹</button>
        <div style={{ fontSize:18, fontWeight:700 }}>{t('⚡ RedFlash 紅石攀岩隊')}</div>
      </div>

      <ErrorAlertModal modal={alertModal} onClose={() => setAlertModal(null)} />
      {msg && <div style={{ margin:'12px 16px 0', background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>}

      <div style={{ display:'flex', margin:'14px 16px 0', background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
        {[{key:'info',label:t('隊伍介紹')},{key:'apply',label:t('申請加入')},{key:'my',label:t('我的紀錄')}].map(tb => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            style={{ flex:1, height:38, border:'none', background:tab===tb.key?'#8B1A1A':'#fff', color:tab===tb.key?'#fff':'#666', fontSize:13, fontWeight:tab===tb.key?600:400, cursor:'pointer' }}>
            {tb.label}
          </button>
        ))}
      </div>

      <div style={{ padding:'14px 16px' }}>
        {loading ? <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('載入中...')}</div> : (<>

        {/* ── 隊伍介紹 ── */}
        {tab === 'info' && (
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
              <div style={{ fontWeight:700, fontSize:15, marginBottom:10 }}>{t('⚡ 歡迎加入 RedFlash 紅石攀岩隊')}</div>
              <div style={{ fontSize:13, color:'#444', lineHeight:1.9, whiteSpace:'pre-wrap' }}>
                {customIntro || t(DEFAULT_TEAM_INTRO)}
              </div>
            </div>
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
              <div style={{ fontWeight:600, fontSize:14, marginBottom:10 }}>{t('✅ 隊員福利')}</div>
              {(customBenefits || DEFAULT_TEAM_BENEFITS.map(b => t(b))).map((b, i) => (
                <div key={i} style={{ fontSize:13, color:'#444', marginBottom:6, display:'flex', gap:8 }}>
                  <span style={{ color:'#8B1A1A', flexShrink:0 }}>{i+1}.</span><span>{b}</span>
                </div>
              ))}
            </div>
            {fees && (
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ fontWeight:600, fontSize:14, marginBottom:10 }}>{tt(`💰 ${year} 年度費用`, `💰 ${year} Annual Fees`, `💰 ${year}年度会費`)}</div>
                <div style={{ fontSize:13, color:'#444', lineHeight:2 }}>
                  {tt(`• ${fees.midYearCutoff?.replace('-','/')} 前加入：NT$ ${fees.fullYearFee}`, `• Join before ${fees.midYearCutoff?.replace('-','/')}: NT$ ${fees.fullYearFee}`, `• ${fees.midYearCutoff?.replace('-','/')}以前に加入：NT$ ${fees.fullYearFee}`)}<br/>
                  {tt(`• ${fees.midYearCutoff?.replace('-','/')} 後加入：NT$ ${fees.midYearFee}`, `• Join after ${fees.midYearCutoff?.replace('-','/')}: NT$ ${fees.midYearFee}`, `• ${fees.midYearCutoff?.replace('-','/')}以降に加入：NT$ ${fees.midYearFee}`)}<br/>
                  {tt(`• ${fees.lateYearCutoff?.replace('-','/')} 後加入：NT$ ${fees.lateYearFee}`, `• Join after ${fees.lateYearCutoff?.replace('-','/')}: NT$ ${fees.lateYearFee}`, `• ${fees.lateYearCutoff?.replace('-','/')}以降に加入：NT$ ${fees.lateYearFee}`)}<br/>
                  {tt(`• 舊隊員不拿隊服減免：NT$ ${fees.jerseyDiscount}`, `• Returning members skipping the jersey get NT$ ${fees.jerseyDiscount} off`, `• 既存メンバーでジャージ不要の場合はNT$ ${fees.jerseyDiscount}割引`)}
                </div>
                <div style={{ marginTop:10, background:'#FBF5F5', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#8B1A1A', fontWeight:500 }}>
                  {tt(`⚡ 目前費率：${fees.feeLabel}`, `⚡ Current rate: ${fees.feeLabel}`, `⚡ 現在の料金：${fees.feeLabel}`)}
                </div>
                <div style={{ marginTop:8, fontSize:12, color:'#666' }}>
                  {t('請依您的主要岩館匯款：')}<br/>
                  {[['新竹紅石','gym-hsinchu'],['士林紅石','gym-shilin']].map(([label, gid]) => {
                    const b = bankInfoForGym(gid);
                    return b ? <div key={gid}>・{t(label)}：{b.bankName}　{t('帳號：')}{b.account}　{t('戶名：')}{b.accountName}</div> : null;
                  })}
                  {t('※ 恕不接受電子支付')}
                </div>
              </div>
            )}
            <button onClick={() => setTab('apply')}
              style={{ width:'100%', height:48, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:600, cursor:'pointer' }}>
              {t('立即申請加入')}
            </button>
          </div>
        )}

        {/* ── 申請表單 ── */}
        {tab === 'apply' && (<>
          {currentYearRecord ? (
            <div style={{ background:'#E6F4EB', border:'0.5px solid #B3DEC0', borderRadius:12, padding:16, textAlign:'center' }}>
              <div style={{ fontSize:15, fontWeight:600, color:'#2D7D46', marginBottom:4 }}>{tt(`✓ 已申請 ${year} 年度`, `✓ Applied for ${year}`, `✓ ${year}年度に申請済み`)}</div>
              <div style={{ fontSize:13, color:'#666' }}>{t('狀態：')}{t(STATUS[currentYearRecord.status]?.text)}</div>
              {currentYearRecord.status === 'rejected' && (
                <div style={{ background:'#FCEBEB', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 12px', marginTop:10, fontSize:12, color:'#A32D2D', textAlign:'left', lineHeight:1.7 }}>
                  {tt(
                    `轉帳資料確認未通過${currentYearRecord.paymentRejectReason ? `：${currentYearRecord.paymentRejectReason}` : ''}。請於下方重新上傳轉帳資料，或聯絡櫃檯協助。`,
                    `Transfer info was not confirmed${currentYearRecord.paymentRejectReason ? `: ${currentYearRecord.paymentRejectReason}` : ''}. Please resubmit your transfer info below, or contact the front desk for help.`,
                    `振込情報が確認できませんでした${currentYearRecord.paymentRejectReason ? `：${currentYearRecord.paymentRejectReason}` : ''}。下記より振込情報を再送信するか、フロントにお問い合わせください。`
                  )}
                  <div style={{ display:'flex', gap:6, marginTop:8 }}>
                    <input placeholder={t('匯款銀行名稱 *')} value={reupBankName} onChange={e=>setReupBankName(e.target.value)}
                      style={{ flex:1, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12, color:'#1a1a1a' }}/>
                    <input placeholder={t('實際匯款金額 *')} inputMode="numeric" value={reupPaidAmount}
                      onChange={e=>setReupPaidAmount(e.target.value.replace(/\D/g,''))}
                      style={{ width:110, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12, color:'#1a1a1a' }}/>
                  </div>
                  <div style={{ display:'flex', gap:6, marginTop:6 }}>
                    <input placeholder={t('匯款日期 YYYY-MM-DD *')} value={reupDate} onChange={e=>setReupDate(e.target.value)}
                      style={{ flex:1, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12, color:'#1a1a1a' }}/>
                    <input placeholder={t('末五碼 *')} value={reupLast5} onChange={e=>setReupLast5(e.target.value)}
                      style={{ width:90, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12, color:'#1a1a1a' }}/>
                  </div>
                  <button onClick={handleReupload} disabled={reupBusy}
                    style={{ width:'100%', height:36, marginTop:8, borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
                    {reupBusy ? t('送出中...') : t('重新上傳轉帳')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              {fees && (
                <div style={{ background:'#FBF5F5', borderRadius:10, border:'0.5px solid #E8D5D5', padding:12 }}>
                  <div style={{ fontSize:12, color:'#8B1A1A', fontWeight:600 }}>⚡ {fees.feeLabel}</div>
                </div>
              )}
              {/* 個人資料確認（自動帶入，會員需再次確認；有誤會影響山協會員優惠） */}
              <div style={{ background:'#fff', borderRadius:12, border:`${tried && !profileConfirmed ? '1.5px solid #C0392B' : '0.5px solid #E8D5D5'}`, padding:14 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:4 }}>{t('請確認個人資料')}</div>
                <div style={{ background:'#FFF3F0', border:'0.5px solid #F2C4BA', borderRadius:8, padding:'8px 10px', fontSize:12, color:'#A32D2D', lineHeight:1.6, marginBottom:10 }}>
                  ⚠ {t('以下資料將用來辦理山協會員。若資訊錯誤，將無法取得山協會員優惠，請務必確認。')}
                </div>
                {!profile && <div style={{ fontSize:12, color:'#999' }}>{profileFailed ? t('無法讀取個人資料，請重新整理頁面') : t('讀取中…')}</div>}
                {profile && (<>
                  {[
                    { label: t('姓名'), value: profile.name || '—' },
                    { label: t('性別'), value: profile.gender ? ({ male:t('男'), female:t('女') }[profile.gender] || profile.gender) : '', miss: !profile.gender },
                    { label: t('生日'), value: profile.birthday || '', miss: !profile.birthday },
                    { label: t('手機'), value: profile.phone || '—' },
                    { label: 'Email', value: profile.email || '—' },
                  ].map(r => (
                    <div key={r.label} style={{ display:'flex', justifyContent:'space-between', fontSize:13, padding:'6px 0', borderTop:'0.5px solid #F4EAEA' }}>
                      <span style={{ color:'#888' }}>{r.label}</span>
                      <span style={{ fontWeight:600, color: r.miss ? '#C0392B' : '#222' }}>{r.miss ? t('尚未填寫') : r.value}</span>
                    </div>
                  ))}
                  <div style={{ display:'flex', gap:8, marginTop:10, flexWrap:'wrap' }}>
                    <button onClick={() => navigate('/member/profile')} style={{ height:34, padding:'0 12px', borderRadius:8, border:'0.5px solid #8B1A1A', background:'#fff', color:'#8B1A1A', fontSize:12, cursor:'pointer' }}>
                      ✏️ {t('資料有誤？前往修改個人資料')}
                    </button>
                  </div>
                  <div style={{ fontSize:11, color:'#999', marginTop:6 }}>{t('手機號碼無法自行修改，如有誤請洽櫃檯。')}</div>
                  {!profileOk && <div style={{ fontSize:12, color:'#C0392B', marginTop:8 }}>{t('請先到「個人資料」補填性別與生日（辦理山協會員用）')}</div>}
                  <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', marginTop:10, borderRadius:8, border:`1.5px solid ${profileConfirmed?'#2D7D46':(tried?'#C0392B':'#E8D5D5')}`, background:profileConfirmed?'#F2FAF5':'#fff', cursor: profileOk ? 'pointer' : 'not-allowed', opacity: profileOk ? 1 : .55 }}>
                    <input type="checkbox" disabled={!profileOk} checked={profileConfirmed} onChange={e => setProfileConfirmed(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                    <span style={{ fontSize:13, fontWeight:500, color:profileConfirmed?'#2D7D46':'#444' }}>{t('我已確認以上個人資料正確')}</span>
                  </label>
                </>)}
              </div>

              {/* 基本資料補充 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>{t('基本資料（山協保險用）')}</div>
                {[
                  { label: t('身分證字號 *'), val:idNumber, set:setIdNumber, ph: t('請填寫身分證字號') },
                  { label: t('地址 *'), val:address, set:setAddress, ph: t('請填寫通訊地址') },
                  { label:'Line ID *', val:lineId, set:setLineId, ph: t('請填寫 Line ID（加入隊群組用）') },
                ].map(({ label, val, set, ph }) => (
                  <div key={label} style={{ marginBottom:10 }}>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{label}</label>
                    <input value={val} onChange={e => set(e.target.value)} placeholder={ph}
                      style={{ width:'100%', height:40, borderRadius:8, border: (tried && !String(val).trim()) ? '1.5px solid #C0392B' : '0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                ))}
                <div style={{ marginBottom:10 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('主要活動岩館 *')}</label>
                  <div style={{ display:'flex', gap:8 }}>
                    {['新竹紅石','士林紅石'].map(g => (
                      <button key={g} onClick={() => setPrimaryGym(g)}
                        style={{ flex:1, height:38, borderRadius:8, border:`1.5px solid ${primaryGym===g?'#8B1A1A':'#E8D5D5'}`, background:primaryGym===g?'#FBF5F5':'#fff', color:primaryGym===g?'#8B1A1A':'#666', fontSize:13, fontWeight:primaryGym===g?600:400, cursor:'pointer' }}>
                        {t(g)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 攀岩資訊 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>{t('攀岩資訊')}</div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>{t('加入原因 * （可複選）')}</label>
                  {['想要有夥伴「一起週期性訓練」','來交朋友爬開心的','希望能夠加強訓練','其他'].map(r => (
                    <label key={r} style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, cursor:'pointer' }}>
                      <input type="checkbox" checked={joinReasons.includes(r)} onChange={() => toggleReason(r)} style={{ width:16, height:16, accentColor:'#8B1A1A' }}/>
                      <span style={{ fontSize:13 }}>{t(r)}</span>
                    </label>
                  ))}
                </div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('目前抱石最高級數 *')}</label>
                  <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                    {['V0','V1','V2','V3','V4','V5','V6','V7','V8','V9','V10+'].map(g => (
                      <button key={g} onClick={() => setCurrentGrade(g)}
                        style={{ height:34, padding:'0 12px', borderRadius:8, border:`1.5px solid ${currentGrade===g?'#8B1A1A':'#E8D5D5'}`, background:currentGrade===g?'#8B1A1A':'#fff', color:currentGrade===g?'#fff':'#666', fontSize:12, fontWeight:currentGrade===g?600:400, cursor:'pointer' }}>
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>{t('每週抱石頻率 *')}</label>
                  <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                    {['1-2次','2-3次','3-4次','4-5次','5次以上'].map(f => (
                      <button key={f} onClick={() => setWeeklyFrequency(f)}
                        style={{ height:34, padding:'0 12px', borderRadius:8, border:`1.5px solid ${weeklyFrequency===f?'#8B1A1A':'#E8D5D5'}`, background:weeklyFrequency===f?'#8B1A1A':'#fff', color:weeklyFrequency===f?'#fff':'#666', fontSize:12, fontWeight:weeklyFrequency===f?600:400, cursor:'pointer' }}>
                        {t(f)}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('建議團練內容')}</label>
                  <textarea value={trainingContent} onChange={e => setTrainingContent(e.target.value)} rows={2}
                    placeholder={t('什麼樣的團練好玩又有趣？')}
                    style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('許願活動／月份')}</label>
                  <input value={wishActivities} onChange={e => setWishActivities(e.target.value)} placeholder={t('希望安排的活動或月份')}
                    style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
              </div>

              {/* 隊服 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>{t('隊服')}</div>
                <label style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10, cursor:'pointer' }}>
                  <input type="checkbox" checked={noJersey} onChange={e => setNoJersey(e.target.checked)} style={{ width:16, height:16, accentColor:'#8B1A1A' }}/>
                  <span style={{ fontSize:13 }}>{tt(`舊隊員不拿隊服（減免 NT$${fees?.jerseyDiscount || 300}）`, `Returning member skipping the jersey (NT$${fees?.jerseyDiscount || 300} off)`, `既存メンバーでジャージ不要（NT$${fees?.jerseyDiscount || 300}割引）`)}</span>
                </label>
                {!noJersey && (
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>{t('隊服尺寸')}</label>
                    <div style={{ display:'flex', gap:8 }}>
                      {['XS','S','M','L','XL','2XL'].map(s => (
                        <button key={s} onClick={() => setJerseySize(s)}
                          style={{ flex:1, height:36, borderRadius:8, border:`1.5px solid ${jerseySize===s?'#8B1A1A':'#E8D5D5'}`, background:jerseySize===s?'#FBF5F5':'#fff', color:jerseySize===s?'#8B1A1A':'#666', fontSize:12, fontWeight:jerseySize===s?600:400, cursor:'pointer' }}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 個資同意 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                <div style={{ fontSize:12, color:'#666', lineHeight:1.8, marginBottom:10 }}>
                  {t('本人同意「紅石攀岩有限公司」、「紅石攀岩隊」依「個人資料保護法」蒐集、處理或利用個人資料，並知曉得行使查詢、閱覽、更正、刪除等相關權利。')}
                </div>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:8, border:`1.5px solid ${agreedPrivacy?'#2D7D46':'#E8D5D5'}`, background:agreedPrivacy?'#E6F4EB':'#fff', cursor:'pointer' }}>
                  <input type="checkbox" checked={agreedPrivacy} onChange={e => setAgreedPrivacy(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color:agreedPrivacy?'#2D7D46':'#444' }}>{t('本人已閱讀並同意個資使用聲明')}</span>
                </label>
              </div>

              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('其他建議')}</label>
                <textarea value={otherSuggestions} onChange={e => setOtherSuggestions(e.target.value)} rows={2}
                  style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
              </div>

              <button onClick={goPay}
                style={{ width:'100%', height:48, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:600, cursor:'pointer' }}>
                {t('繼續填寫繳費資料')}
              </button>
            </div>
          )}
        </>)}

        {/* ── 我的紀錄 ── */}
        {tab === 'my' && (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {myRecords.length === 0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('尚無申請記錄')}</div>}
            {myRecords.map(r => {
              const sl = STATUS[r.status] || STATUS.pending;
              return (
                <div key={r.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                    <div style={{ fontWeight:600, fontSize:15 }}>{tt(`${r.year} 年度`, `${r.year}`, `${r.year}年度`)}</div>
                    <span style={{ fontSize:11, fontWeight:600, padding:'2px 10px', borderRadius:8, background:sl.bg, color:sl.color }}>{t(sl.text)}</span>
                  </div>
                  <div style={{ fontSize:12, color:'#666' }}>
                    {t('主要岩館：')}{t(r.primaryGym)}　·　{t(r.primaryGym === '新竹紅石' ? '新竹隊群組' : '士林隊群組')}
                  </div>
                  <div style={{ fontSize:12, color:'#666', marginTop:2 }}>
                    {tt(`年費：NT$${r.paymentAmount}　${r.noJersey ? '（不拿隊服）' : r.jerseySize ? `隊服：${r.jerseySize}` : ''}`,
                        `Annual Fee: NT$${r.paymentAmount}  ${r.noJersey ? '(No jersey)' : r.jerseySize ? `Jersey: ${r.jerseySize}` : ''}`,
                        `年会費：NT$${r.paymentAmount}　${r.noJersey ? '（ジャージなし）' : r.jerseySize ? `ジャージ：${r.jerseySize}` : ''}`)}
                  </div>
                  {r.paymentStatus === 'pending' && (
                    <div style={{ marginTop:10, background:'#FFF8E6', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#8B6914' }}>
                      {(() => { const b = bankInfoForGym(gymIdOf(r.primaryGym)); const dest = b ? `${b.bankName} ${b.account}` : ''; return tt(`⚠ 請匯款 NT$${r.paymentAmount} 至${dest ? ' ' + dest : '主要岩館帳號'}，並等待館方確認`,
                          `⚠ Please transfer NT$${r.paymentAmount} to ${dest || 'your main gym account'} and wait for gym confirmation`,
                          `⚠ NT$${r.paymentAmount}を${dest || '主要施設の口座'}へ振込のうえ、施設の確認をお待ちください`); })()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        </>)}
      </div>

      {/* 繳費 Modal */}
      {showPayModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', padding:24, maxHeight:'85vh', overflowY:'auto' }}>
            <div style={{ fontWeight:600, fontSize:16, marginBottom:4 }}>{t('繳費資料')}</div>
            <div style={{ background:'#FBF5F5', borderRadius:10, padding:'10px 14px', marginBottom:16 }}>
              <div style={{ fontSize:12, color:'#666', marginBottom:4 }}>
                {tt(`${year} 年度隊費${noJersey ? `（不拿隊服，已減 NT$${fees?.jerseyDiscount}）` : ''}`,
                    `${year} Team Fee${noJersey ? ` (jersey skipped, NT$${fees?.jerseyDiscount} off)` : ''}`,
                    `${year}年度チーム会費${noJersey ? `（ジャージなし、NT$${fees?.jerseyDiscount}割引済み）` : ''}`)}
              </div>
              <div style={{ fontSize:18, fontWeight:700, color:'#8B1A1A' }}>NT${noJersey ? expectedFee : paymentAmount}</div>
              <div style={{ fontSize:12, color:'#A32D2D', marginTop:6 }}>{t('※ 恕不接受電子支付')}</div>
            </div>
            <PaymentSection
              value={paymentData}
              methods={['transfer']}
              onChange={setPaymentData}
              bankInfo={bankInfoForGym(gymIdOf(currentYearRecord?.primaryGym || primaryGym))}
            />
            <div style={{ display:'flex', gap:8, marginTop:14 }}>
              <button onClick={() => setShowPayModal(false)}
                style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'none', fontSize:14, cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={handleSubmit} disabled={submitting}
                style={{ flex:2, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                {submitting ? t('送出中...') : t('✓ 送出申請')}
              </button>
            </div>
          </div>
        </div>
      )}

      <MemberLogoutButton />
      <NavBar />
    </div>
  );
}
