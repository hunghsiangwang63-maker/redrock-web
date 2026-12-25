import { useState, useEffect, useRef } from 'react';
import ErrorAlertModal from '../../components/ErrorAlertModal';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { getRentalSettings, applyRental, getMyRentals, cancelRentalMember, updateRentalMember, getCrashPadAvailability } from '../../api/rentals';
import TransferReuploadModal from '../../components/TransferReuploadModal';
import { memberClient } from '../../api/client';
import dayjs from 'dayjs';
import PaymentSection, { isTransferInfoComplete } from '../../components/PaymentSection';
import useGymBankAccounts from '../../hooks/useGymBankAccounts';
import PaymentFlow from '../../components/PaymentFlow';
import { useOnlineFlowEnabled } from '../../utils/paymentMethods';

const ITEM_ICONS = { crashPad:'🪨', helmet:'⛑️', harness:'🔗' };
// 吊帶用實際產品外觀圖（Unicode 無對應字元，🔗 僅為權宜），其餘品項維持 emoji。
const ItemIcon = ({ type, size = 16 }) => type === 'harness'
  ? <img src="/harness.webp" alt={t('吊帶')} style={{ width:size, height:size, objectFit:'contain', verticalAlign:'middle' }} />
  : <span>{ITEM_ICONS[type] || '📦'}</span>;
const STATUS_LABEL = {
  pending:   { bg:'#FAEEDA', color:'#854F0B', text:'待確認' },
  confirmed: { bg:'#E6F4EB', color:'#2D7D46', text:'已確認' },
  active:    { bg:'#E6F1FB', color:'#185FA5', text:'使用中' },
  returned:  { bg:'#F0EDED', color:'#666',    text:'已歸還' },
  cancelled: { bg:'#FCEBEB', color:'#A32D2D', text:'已取消' },
}; // text 顯示時走 t() 查字典

export default function MemberRentalPage() {
  const { member } = useMember();
  const navigate = useNavigate();
  const location = useLocation();
  const onlinePayEnabled = useOnlineFlowEnabled('rental');

  const [tab, setTab] = useState('apply'); // apply | history
  const [settings, setSettings] = useState(null);
  const [myRentals, setMyRentals] = useState([]);
  const [reupTarget, setReupTarget] = useState(null); // 轉帳被退回 → 重新上傳補正
  const [cancelTarget, setCancelTarget] = useState(null); // 取消申請確認
  const [editTarget, setEditTarget] = useState(null);     // 修改申請 {r, form}
  const [rowSaving, setRowSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');
  const [payFor, setPayFor] = useState(null); // { rentalId, total, gymId }

  // 申請表單狀態
  const [gymId, setGymId] = useState('gym-hsinchu');
  const [rentalMode, setRentalMode] = useState('equipment'); // equipment | locker（置物櫃月租）
  const [lockerMonths, setLockerMonths] = useState(1);       // 置物櫃租期（月）
  const [rentalType, setRentalType] = useState('weekend');
  const [pickupDate, setPickupDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [quantities, setQuantities] = useState({ crashPad: 0, helmet: 0, harness: 0 });
  const [showPayModal, setShowPayModal] = useState(false);
  const { bankInfoForGym } = useGymBankAccounts(); // 收款帳號依所選館別（2026-11-10 修，原寫死新竹）
  const [paymentData, setPaymentData] = useState({ method: 'cash' }); // { method, paymentDate, bankLastFive, bankName, paidAmount }
  const [submitting, setSubmitting] = useState(false);
  const [padAvail, setPadAvail] = useState(null); // 抱石墊數量管制：{stock, peak, remaining, over, blocked, advanceDays, earliestOverDate}

  const [alertModal, setAlertModal] = useState(null);
  const showMsg = (msg, type='ok') => setAlertModal({ message: msg, type }); // 成功/錯誤一律彈窗（原頂部橫幅易被忽略）

  // ⚠️ 原本 mount effect／handleApply／付款完成／重新送出 四處各自獨立 inline 重抓，皆已改呼叫此
  // 共用函式；序號只採用最新一次回應，避免過期資料蓋掉剛完成動作後的最新租借清單。
  const rentalsSeqRef = useRef(0);
  const refreshMyRentals = () => {
    const seq = ++rentalsSeqRef.current;
    return getMyRentals()
      .then(rr => { if (seq === rentalsSeqRef.current) setMyRentals(rr.data.rentals||[]); })
      .catch(() => { if (seq === rentalsSeqRef.current) setMyRentals([]); });
  };
  const doCancel = async () => {
    if (!cancelTarget) return;
    setRowSaving(true);
    try { await cancelRentalMember(cancelTarget.id); showMsg(cancelTarget.feePaidOnline ? tt('租借申請已取消；已線上付款的租金將由櫃檯退回原付款方式。', 'Rental request cancelled. The rental fee you paid online will be refunded to your original payment method by our staff.', 'レンタル申請をキャンセルしました。オンラインでお支払い済みのレンタル料は、スタッフが元のお支払い方法へ返金します。') : t('租借申請已取消')); setCancelTarget(null); refreshMyRentals(); }
    catch (err) { showMsg(err.response?.data?.message || t('取消失敗'), 'red'); }
    finally { setRowSaving(false); }
  };
  const openEdit = (r) => {
    const qs = { crashPad:0, helmet:0, harness:0 };
    (r.items||[]).forEach(i => { qs[i.type] = i.quantity; });
    setEditTarget({ r, form: { pickupDate:r.pickupDate, returnDate:r.returnDate, rentalType:r.rentalType, quantities:qs } });
  };
  const doEdit = async () => {
    if (!editTarget) return;
    const { r, form } = editTarget;
    const items = Object.entries(form.quantities).filter(([,q])=>q>0).map(([type,quantity])=>({ type, quantity }));
    if (!items.length) { showMsg(t('請至少保留一項器材'),'red'); return; }
    setRowSaving(true);
    try {
      const res = await updateRentalMember(r.id, { pickupDate:form.pickupDate, returnDate:form.returnDate, rentalType:form.rentalType, items });
      showMsg(res.data?.message || t('已更新申請')); setEditTarget(null); refreshMyRentals();
    } catch (err) { showMsg(err.response?.data?.message || t('修改失敗'), 'red'); }
    finally { setRowSaving(false); }
  };

  useEffect(() => {
    const seq = ++rentalsSeqRef.current; // 與 refreshMyRentals() 共用同一組序號，防止重疊時互相覆蓋
    Promise.allSettled([
      getRentalSettings(),
      member?.id ? getMyRentals() : Promise.resolve({ data: { rentals: [] } }),
    ]).then(([sr, rr]) => {
      if (sr.status === 'fulfilled') setSettings(sr.value.data);
      if (rr.status === 'fulfilled' && seq === rentalsSeqRef.current) setMyRentals(rr.value.data.rentals || []);
    }).finally(() => setLoading(false));
  }, [member?.id]);

  const lockerCfg = settings?.locker && settings.locker.active !== false ? settings.locker : null;
  const lockerGyms = lockerCfg?.gyms || [];
  const lockerAllowedHere = !lockerGyms.length || lockerGyms.includes(gymId);

  // 置物櫃只在其允許的館別提供：切到置物櫃模式時，若當前館別不支援 → 自動切到第一個支援館別
  useEffect(() => {
    if (rentalMode === 'locker' && lockerCfg && lockerGyms.length && !lockerGyms.includes(gymId)) {
      setGymId(lockerGyms[0]);
    }
  }, [rentalMode, lockerCfg]);

  // 自動算歸還/到期日期
  useEffect(() => {
    if (!pickupDate) return;
    if (rentalMode === 'locker') {
      setReturnDate(dayjs(pickupDate).add(Number(lockerMonths) || 1, 'month').format('YYYY-MM-DD'));
    } else if (rentalType === 'weekend') {
      // 週末方案 3 天、借出當天要計入：預設歸還日＝借出日 +2（例：12/4 借→12/6 歸還）；士林週一不營業→順延週二
      let ret = dayjs(pickupDate).add(2, 'day');
      if (gymId === 'gym-shilin' && ret.day() === 1) ret = ret.add(1, 'day');
      setReturnDate(ret.format('YYYY-MM-DD'));
    } else {
      // 七天方案 7 天、借出當天要計入：預設歸還日＝借出日 +6（例：12/4 借→12/10 歸還）；士林週一不營業→順延週二
      let ret = dayjs(pickupDate).add(6, 'day');
      if (gymId === 'gym-shilin' && ret.day() === 1) ret = ret.add(1, 'day');
      setReturnDate(ret.format('YYYY-MM-DD'));
    }
  }, [pickupDate, rentalType, rentalMode, lockerMonths, gymId]);

  // 日期規則即時檢查（後端權威：營業日、週末方案區間、七天方案最多 9 天）
  const [dateErr, setDateErr] = useState(null);
  useEffect(() => {
    if (rentalMode === 'locker' || !pickupDate || !returnDate) { setDateErr(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      getCrashPadAvailability({ gymId, pickupDate, returnDate, rentalType })
        .then(r => { if (alive) setDateErr(r.data.dateOk === false ? r.data.dateError : null); })
        .catch(() => { if (alive) setDateErr(null); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [gymId, pickupDate, returnDate, rentalType, rentalMode]);

  // 攀岩隊員租金九折（單項租金 ≥ 100 才打折，押金不打折）：這裡只是預覽，實際金額以後端申請結果為準
  const isTeamNow = !!member?.isTeamMember && (!member?.teamMemberUntil || String(member.teamMemberUntil).slice(0, 10) >= dayjs().format('YYYY-MM-DD'));
  const teamDisc = (amt) => (isTeamNow && amt >= 100) ? Math.round(amt * 0.9) : amt;
  const calcTotal = () => {
    if (!settings) return { rentalFee: 0, deposit: 0, listFee: 0 };
    if (rentalMode === 'locker') {
      const tier = lockerCfg?.monthlyTiers?.[lockerMonths] || 0;
      return { rentalFee: teamDisc(tier), deposit: 0, listFee: tier };
    }
    let rentalFee = 0, deposit = 0, listFee = 0;
    Object.entries(quantities).forEach(([type, qty]) => {
      if (qty > 0 && settings[type]) {
        const cfg = settings[type];
        const item = (rentalType === 'weekend' ? cfg.weekendFee : cfg.sevenDayFee) * qty;
        listFee += item;
        rentalFee += teamDisc(item);
        deposit += cfg.deposit * qty;
      }
    });
    return { rentalFee, deposit, listFee };
  };

  const hasItems = rentalMode === 'locker' ? !!lockerCfg : Object.values(quantities).some(q => q > 0);
  const { rentalFee, deposit, listFee } = calcTotal();

  // 抱石墊剩餘數量（依館別、借出日、歸還日、數量；後端權威，這裡只是提示）
  useEffect(() => {
    const qty = quantities.crashPad || 0;
    if (rentalMode === 'locker' || !pickupDate || !returnDate || qty <= 0) { setPadAvail(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      getCrashPadAvailability({ gymId, pickupDate, returnDate, quantity: qty })
        .then(r => { if (alive) setPadAvail(r.data.crashPad?.controlled ? r.data.crashPad : null); })
        .catch(() => { if (alive) setPadAvail(null); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [gymId, pickupDate, returnDate, quantities.crashPad, rentalMode]);

  const padBlocked = !!(padAvail && (padAvail.blocked || padAvail.hardBlocked)) || !!dateErr;

  const handleApply = async () => {
    if (!pickupDate) { showMsg(t('請選擇借出日期'), 'red'); return; }
    const { method: payMethod, paymentDate: payDate, bankLastFive, bankName, paidAmount: rentPaidAmount } = paymentData;
    if (!isTransferInfoComplete(paymentData)) { showMsg(t('轉帳請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return; }
    setSubmitting(true);
    try {
      const items = rentalMode === 'locker'
        ? [{ type: 'locker', quantity: 1, months: Number(lockerMonths) || 1 }]
        : Object.entries(quantities).filter(([, qty]) => qty > 0).map(([type, quantity]) => ({ type, quantity }));
      const res = await applyRental({
        memberId: member.id,
        memberName: member.name,
        memberPhone: member.phone,
        gymId, pickupDate, returnDate, rentalType: rentalMode === 'locker' ? 'monthly' : rentalType, items,
        paymentMethod: payMethod,
        paymentDate: payMethod === 'transfer' ? payDate : null,
        bankLastFive: payMethod === 'transfer' ? bankLastFive : null,
        paidAmount: payMethod === 'transfer' && rentPaidAmount ? Number(rentPaidAmount) : null,
      });
      const rentalId = res.data.id;
      const total = (res.data.totalRentalFee || 0) + (res.data.totalDeposit || 0);
      // 線上付款時只付租金（押金取件時現金／轉帳另收；管理員可在器材費率設定調整）——實際金額以後端試算為準
      const depositOnlineAllowed = (settings?.depositPaymentMethods || ['cash','transfer']).some(m => ['linepay','jkopay','taiwanpay'].includes(m));
      const onlineTotal = depositOnlineAllowed ? total : (res.data.totalRentalFee || 0);
      const feeOnlyOnline = onlinePayEnabled && !depositOnlineAllowed && onlineTotal > 0 && (res.data.totalDeposit || 0) > 0;
      showMsg(feeOnlyOnline
        ? tt(`申請成功！請完成線上付款（租金 NT$${onlineTotal}）；押金 NT$${res.data.totalDeposit} 於取件時以現金或轉帳另收。`, `Request submitted! Please pay the rental fee (NT$${onlineTotal}) online. The NT$${res.data.totalDeposit} deposit is collected at pickup by cash or transfer.`, `お申し込みを受け付けました。レンタル料（NT$${onlineTotal}）をオンラインでお支払いください。保証金 NT$${res.data.totalDeposit} は受け取り時に現金または振込でお支払いいただきます。`)
        : (res.data.message || t('申請成功！')));
      // 轉帳：建立 transferRecords → 待辦頁確認收款（確認時自動確認付款+取件啟用）
      if (payMethod === 'transfer' && rentalId) {
        try {
          const { submitTransferRecord } = await import('../../api/transfers');
          await submitTransferRecord({
            memberId: member.id, memberName: member.name, gymId,
            orderType: 'rental', refId: rentalId, orderName: rentalMode === 'locker' ? '置物櫃月租' : '器材租借',
            amount: (onlinePayEnabled && !depositOnlineAllowed) ? (res.data.totalDeposit || 0) : total, bankLastFive, bankName, paymentDate: payDate, paidAmount: rentPaidAmount || null,
          });
        } catch (e) { /* 不阻斷申請 */ }
      }
      setShowPayModal(false);
      setQuantities({ crashPad: 0, helmet: 0, harness: 0 });
      setPickupDate(''); setReturnDate('');
      await refreshMyRentals();
      setTab('history');
      if (onlinePayEnabled && rentalId && onlineTotal > 0) setPayFor({ rentalId, total: onlineTotal, gymId, feeOnly: feeOnlyOnline });
    } catch (err) {
      showMsg(err.response?.data?.message || t('申請失敗'), 'red');
    } finally { setSubmitting(false); }
  };

  const NavBar = () => <MemberBottomNav navigate={navigate} />;

  return (
    <div style={{ minHeight:'100vh', background:'#FBF5F5', paddingBottom:80 }}>
      {/* 線上付款 Modal（Phase 1：器材租借）*/}
      {payFor && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:380, padding:20 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
              <div style={{ fontWeight:600, fontSize:15 }}>{payFor.feeOnly ? tt('線上支付租金', 'Pay Rental Fee Online', 'レンタル料をオンライン決済') : t('完成付款（含押金）')}</div>
              <button onClick={()=>{ setPayFor(null); showMsg(t('申請已保留，可於「租借紀錄」完成付款或改用匯款')); }} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
            </div>
            <PaymentFlow
              client={memberClient}
              orderType="rental"
              orderRef={{ rentalId: payFor.rentalId }}
              amount={payFor.total}
              gymId={payFor.gymId}
              onPaid={()=>{ const fo = payFor?.feeOnly; setPayFor(null); showMsg(fo ? tt('租金已付款！押金請於取件時以現金或轉帳繳交。', 'Rental fee paid! Please pay the deposit by cash or transfer at pickup.', 'レンタル料のお支払いが完了しました。保証金は受け取り時に現金または振込でお支払いください。') : t('付款完成，租借已確認！')); refreshMyRentals(); }}
              onCancel={()=>{ setPayFor(null); showMsg(t('申請已保留，可於「租借紀錄」完成付款或改用匯款')); }}
            />
          </div>
        </div>
      )}
      {/* Header */}
      <div style={{ background:'#8B1A1A', padding:'16px 20px 14px', color:'#fff', display:'flex', alignItems:'center', gap:12 }}>
        <button onClick={() => navigate('/member/home')} style={{ background:'none', border:'none', color:'#fff', fontSize:20, cursor:'pointer', padding:0 }}>‹</button>
        <div style={{ fontSize:18, fontWeight:700, display:'flex', alignItems:'center', gap:6 }}><img src="/harness.webp" alt="" style={{ width:22, height:22, objectFit:'contain' }} /> {t('器材租借')}</div>
      </div>

      <ErrorAlertModal modal={alertModal} onClose={() => setAlertModal(null)} />
      {msg && <div style={{ margin:'12px 16px 0', background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>}

      {/* Tabs */}
      <div style={{ display:'flex', margin:'14px 16px 0', background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
        {[{key:'apply',label:t('申請租借')},{key:'history',label:t('租借紀錄')}].map(tb => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            style={{ flex:1, height:38, border:'none', background:tab===tb.key?'#8B1A1A':'#fff', color:tab===tb.key?'#fff':'#666', fontSize:13, fontWeight:tab===tb.key?600:400, cursor:'pointer' }}>
            {tb.label}
          </button>
        ))}
      </div>

      <div style={{ padding:'14px 16px' }}>
        {loading ? <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('載入中...')}</div> : (<>

          {/* ── 申請頁 ── */}
          {tab === 'apply' && (<>
            {/* 說明 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:12 }}>
              <div style={{ fontSize:12, color:'#666', lineHeight:1.8 }}>
                {t('⚠ 填表前請致電確認器材數量是否足夠')}<br/>
                {t('◆ 週末方案：週五借出，週一歸還')}<br/>
                {t('◆ 七天方案：使用前一天借出，使用後一天歸還')}<br/>
                {t('歸還時保持清潔乾燥，確認狀態後退還押金')}
              </div>
            </div>

            {/* 租借項目：器材 / 置物櫃月租 */}
            {lockerCfg && (
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:12 }}>
                <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t('租借項目')}</div>
                <div style={{ display:'flex', gap:8 }}>
                  {[{k:'equipment',l:'🧗 器材租借'},{k:'locker',l:'🔐 置物櫃（月租）'}].map(m => (
                    <button key={m.k} onClick={()=>setRentalMode(m.k)}
                      style={{ flex:1, height:40, borderRadius:8, border:`1.5px solid ${rentalMode===m.k?'#8B1A1A':'#E8D5D5'}`, background:rentalMode===m.k?'#FBF5F5':'#fff', color:rentalMode===m.k?'#8B1A1A':'#666', fontSize:13, fontWeight:rentalMode===m.k?600:400, cursor:'pointer' }}>
                      {t(m.l)}
                    </button>
                  ))}
                </div>
                {rentalMode==='locker' && lockerGyms.length>0 && (
                  <div style={{ fontSize:11, color:'#8A5A00', marginTop:8 }}>{tt(`置物櫃僅 ${lockerGyms.map(g=>g==='gym-shilin'?'士林館':g==='gym-hsinchu'?'新竹館':g).join('、')} 提供`, `Locker available only at ${lockerGyms.map(g=>g==='gym-shilin'?'Shilin':g==='gym-hsinchu'?'Hsinchu':g).join(', ')}`, `ロッカーは${lockerGyms.map(g=>g==='gym-shilin'?'士林':g==='gym-hsinchu'?'新竹':g).join('・')}のみご利用いただけます`)}</div>
                )}
              </div>
            )}

            {/* 取貨場館 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:12 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t(rentalMode==='locker'?'置物櫃館別':'取貨場館')}</div>
              <div style={{ display:'flex', gap:8 }}>
                {[{id:'gym-hsinchu',label:'新竹館'},{id:'gym-shilin',label:'士林館'}].map(g => {
                  const disabled = rentalMode==='locker' && lockerGyms.length>0 && !lockerGyms.includes(g.id);
                  return (
                  <button key={g.id} onClick={() => !disabled && setGymId(g.id)} disabled={disabled}
                    style={{ flex:1, height:40, borderRadius:8, border:`1.5px solid ${gymId===g.id?'#8B1A1A':'#E8D5D5'}`, background:disabled?'#F5F5F5':(gymId===g.id?'#FBF5F5':'#fff'), color:disabled?'#ccc':(gymId===g.id?'#8B1A1A':'#666'), fontSize:13, fontWeight:gymId===g.id?600:400, cursor:disabled?'not-allowed':'pointer' }}>
                    {t(g.label)}
                  </button>
                  );
                })}
              </div>
            </div>

            {/* 租借方案 / 置物櫃租期 + 日期 */}
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:12 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>{t(rentalMode==='locker'?'租期':'租借方案')}</div>
              {rentalMode==='locker' ? (
                <div style={{ display:'flex', gap:8, marginBottom:14 }}>
                  {[1,3,6].filter(m => lockerCfg?.monthlyTiers?.[m] != null).map(m => (
                    <button key={m} onClick={() => setLockerMonths(m)}
                      style={{ flex:1, padding:'8px 4px', borderRadius:8, border:`1.5px solid ${lockerMonths===m?'#8B1A1A':'#E8D5D5'}`, background:lockerMonths===m?'#FBF5F5':'#fff', color:lockerMonths===m?'#8B1A1A':'#666', fontWeight:lockerMonths===m?600:400, cursor:'pointer' }}>
                      <div style={{ fontSize:13 }}>{tt(`${m} 個月`, `${m} mo`, `${m}ヶ月`)}</div>
                      <div style={{ fontSize:11, color:'#999', marginTop:2 }}>NT${lockerCfg.monthlyTiers[m]}</div>
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display:'flex', gap:8, marginBottom:14 }}>
                  {[{k:'weekend',l:'週末方案'},{k:'sevenDay',l:'七天方案'}].map(rt => (
                    <button key={rt.k} onClick={() => setRentalType(rt.k)}
                      style={{ flex:1, height:38, borderRadius:8, border:`1.5px solid ${rentalType===rt.k?'#8B1A1A':'#E8D5D5'}`, background:rentalType===rt.k?'#FBF5F5':'#fff', color:rentalType===rt.k?'#8B1A1A':'#666', fontSize:12, fontWeight:rentalType===rt.k?600:400, cursor:'pointer' }}>
                      {t(rt.l)}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>
                    {rentalMode==='locker' ? t('起租日期') : tt(`借出日期${rentalType==='weekend'?' （週五～週日）':''}`, `Pickup Date${rentalType==='weekend'?' (Fri–Sun)':''}`, `借出日${rentalType==='weekend'?'（金～日曜日）':''}`)}
                  </label>
                  <input type="date" value={pickupDate} onChange={e => setPickupDate(e.target.value)}
                    min={dayjs().add(1,'day').format('YYYY-MM-DD')}
                    style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{t(rentalMode==='locker'?'到期日（自動）':'歸還日期')}</label>
                  {rentalMode==='locker' ? (
                    <div style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box', background:'#F5F5F5', color:'#8B1A1A', fontWeight:600, display:'flex', alignItems:'center' }}>
                      {returnDate || '—'}
                    </div>
                  ) : (
                    <input type="date" value={returnDate} onChange={e => setReturnDate(e.target.value)}
                      min={pickupDate || dayjs().format('YYYY-MM-DD')}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  )}
                </div>
              </div>
              {rentalMode !== 'locker' && (
                <div style={{ fontSize:11, color:'#999', marginTop:8, lineHeight:1.6 }}>
                  {rentalType === 'weekend'
                    ? tt(`週末方案：週五～週日借出，最晚${gymId === 'gym-shilin' ? '下週二（士林館週一不營業）' : '下週一'}歸還，期間內可中途取件、歸還。`,
                         `Weekend plan: pick up Fri–Sun, return by ${gymId === 'gym-shilin' ? 'the following Tuesday (closed Mondays)' : 'the following Monday'}; mid-weekend pickup/return is fine.`,
                         `週末プラン：金～日曜日に貸出、遅くとも${gymId === 'gym-shilin' ? '翌火曜日（月曜定休）' : '翌月曜日'}までに返却。期間内の途中貸出・返却も可能です。`)
                    : tt('七天方案：借出到歸還最多 9 天。', 'Seven-day plan: up to 9 days from pickup to return.', '7日プラン：貸出から返却まで最大9日間。')}
                  {tt('　天數含借出當天（例：週五 12/4 借 3 天 → 12/6 歸還）。', '  Days are counted including the pickup day (e.g. 3 days from Fri 12/4 → return 12/6).', '　日数は貸出当日を含みます（例：12/4（金）から3日間 → 12/6返却）。')}
                  {tt('　取件與歸還須在營業日。', '  Pickup and return must be on business days.', '　貸出・返却は営業日のみ。')}
                </div>
              )}
              {dateErr && <div style={{ fontSize:12, color:'#B3261E', marginTop:6, lineHeight:1.5 }}>{dateErr}</div>}
            </div>

            {/* 器材選擇（置物櫃模式不顯示）*/}
            {rentalMode!=='locker' && (
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:12 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:12 }}>{t('器材選擇')}</div>
              {settings && Object.entries(settings)
                .filter(([, cfg]) => cfg.active !== false && cfg.name && cfg.mode !== 'monthly')
                .map(([type, cfg]) => {
                const unitFee = rentalType === 'weekend' ? cfg.weekendFee : cfg.sevenDayFee;
                const qty = quantities[type] || 0;
                return (
                  <div key={type} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 0', borderBottom:'0.5px solid #F0E8E8' }}>
                    <div>
                      <div style={{ fontSize:13, fontWeight:500 }}><ItemIcon type={type} /> {cfg.name}</div>
                      <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                        {tt(`租金 NT$${unitFee}/件　押金 NT$${cfg.deposit}/件`, `Fee NT$${unitFee}/item  Deposit NT$${cfg.deposit}/item`, `レンタル料 NT$${unitFee}/個　保証金 NT$${cfg.deposit}/個`)}
                      </div>
                      {cfg.description && <div style={{ fontSize:11, color:'#aaa' }}>{cfg.description}</div>}
                      {type === 'crashPad' && padAvail && qty > 0 && (
                        <div style={{ fontSize:11, marginTop:4, color: padAvail.blocked ? '#B3261E' : (padAvail.over ? '#B26A00' : '#2D7D46'), lineHeight:1.5 }}>
                          {padAvail.hardBlocked
                            ? tt(`兩館抱石墊合計僅 ${padAvail.maxTotal} 張，此期間已被預約 ${padAvail.peakAll} 張，最多還能再借 ${padAvail.remainingTotal} 張，請減少數量或改選其他日期。`,
                                 `We have ${padAvail.maxTotal} crash pads in total across both gyms; ${padAvail.peakAll} are already booked for these dates, so at most ${padAvail.remainingTotal} more can be rented. Please reduce the quantity or pick other dates.`,
                                 `両店舗合計で${padAvail.maxTotal}枚のみです。この期間はすでに${padAvail.peakAll}枚が予約済みのため、あと${padAvail.remainingTotal}枚までお借りいただけます。数量の変更か別の日程をお選びください。`)
                            : padAvail.blocked
                            ? tt(`此期間抱石墊僅剩 ${padAvail.remaining} 張可立即借用，您需要 ${qty} 張；需更多請於 ${padAvail.advanceDays} 天前預約（借出日最早 ${padAvail.earliestOverDate}），或減少數量／改選其他日期。`,
                                 `Only ${padAvail.remaining} crash pad(s) available for these dates; you need ${qty}. For more, book at least ${padAvail.advanceDays} days ahead (earliest pickup ${padAvail.earliestOverDate}), or reduce the quantity / pick other dates.`,
                                 `この期間は即日貸出可能なクラッシュパッドが残り${padAvail.remaining}枚ですが、${qty}枚が必要です。より多く必要な場合は${padAvail.advanceDays}日前までにご予約ください（貸出日は${padAvail.earliestOverDate}以降）。数量の変更か別の日程をお選びください。`)
                            : padAvail.over
                              ? tt(`超過常態數量，以提前 ${padAvail.advanceDays} 天預約受理；櫃檯會另行調度，確認收款後生效。`, `This exceeds our standard stock and is accepted as an advance booking; staff will arrange the extra pads.`, `通常の在庫数を超えるため事前予約として受け付けます。追加分はスタッフが手配します。`)
                              : tt(`此期間剩 ${padAvail.remaining} 張可借`, `${padAvail.remaining} available for these dates`, `この期間は残り${padAvail.remaining}枚`)}
                        </div>
                      )}
                    </div>
                    <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                      <button onClick={() => setQuantities(q => ({ ...q, [type]: Math.max(0, (q[type]||0)-1) }))}
                        style={{ width:32, height:32, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#FBF5F5', fontSize:18, cursor:'pointer', color:'#8B1A1A' }}>−</button>
                      <span style={{ fontSize:16, fontWeight:600, minWidth:20, textAlign:'center' }}>{qty}</span>
                      <button onClick={() => setQuantities(q => ({ ...q, [type]: (q[type]||0)+1 }))}
                        style={{ width:32, height:32, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#FBF5F5', fontSize:18, cursor:'pointer', color:'#8B1A1A' }}>＋</button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* 費用小計 */}
            {hasItems && (
              <div style={{ background:'#FBF5F5', borderRadius:10, border:'0.5px solid #E8D5D5', padding:14, marginBottom:16 }}>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:6 }}>
                  <span style={{ color:'#666' }}>{rentalMode==='locker'?tt(`月租費（${lockerMonths} 個月）`, `Monthly Fee (${lockerMonths} mo)`, `月額料金（${lockerMonths}ヶ月）`):t('租金')}</span>
                  <span style={{ fontWeight:600 }}>{rentalFee < listFee && <span style={{ textDecoration:'line-through', color:'#aaa', fontWeight:400, marginRight:6 }}>NT${listFee}</span>}NT${rentalFee}</span>
                </div>
                {rentalMode==='locker' && returnDate && (
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:8 }}>
                    <span style={{ color:'#666' }}>{t('到期日')}</span>
                    <span style={{ fontWeight:600, color:'#8B1A1A' }}>{returnDate}</span>
                  </div>
                )}
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:8, display: rentalMode==='locker' ? 'none' : 'flex' }}>
                  <span style={{ color:'#666' }}>{t('押金（歸還後退回）')}</span>
                  <span style={{ fontWeight:600 }}>NT${deposit}</span>
                </div>
                <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:8, display:'flex', justifyContent:'space-between', fontSize:14, fontWeight:700 }}>
                  <span>{t('合計')}</span>
                  <span style={{ color:'#8B1A1A' }}>NT${rentalFee + deposit}</span>
                </div>
              </div>
            )}

            <button onClick={() => setShowPayModal(true)} disabled={!hasItems || !pickupDate || padBlocked}
              style={{ width:'100%', height:48, borderRadius:12, background: (!hasItems||!pickupDate||padBlocked)?'#ccc':'#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:600, cursor: (!hasItems||!pickupDate||padBlocked)?'not-allowed':'pointer' }}>
              {!pickupDate ? t('請選擇借出日期') : !hasItems ? t('請選擇租借器材') : padBlocked ? tt('抱石墊數量不足，請調整', 'Crash pads unavailable — please adjust', 'クラッシュパッドが不足しています') : t('確認申請')}
            </button>
          </>)}

          {/* ── 歷史紀錄 ── */}
          {tab === 'history' && (
            <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
              {myRentals.length === 0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('尚無租借紀錄')}</div>}
              {myRentals.map(r => {
                const sl = STATUS_LABEL[r.status] || STATUS_LABEL.pending;
                return (
                  <div key={r.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8 }}>
                      {(() => {
                        const isLocker = r.rentalType==='monthly' || (r.items||[]).some(i=>i.type==='locker');
                        const lk = (r.items||[]).find(i=>i.type==='locker');
                        return (
                      <div>
                        <div style={{ fontWeight:600, fontSize:14 }}>
                          {t(r.gymId==='gym-hsinchu'?'新竹館':'士林館')} ·{' '}
                          {isLocker ? tt(`🔐 置物櫃月租${lk?.months?`（${lk.months} 個月）`:''}`, `🔐 Monthly Locker${lk?.months?` (${lk.months} mo)`:''}`, `🔐 月額ロッカー${lk?.months?`（${lk.months}ヶ月）`:''}`) : t(r.rentalType==='weekend'?'週末方案':'七天方案')}
                        </div>
                        {isLocker ? (
                          <div style={{ fontSize:12, marginTop:2 }}>
                            <span style={{ color:'#999' }}>{tt(`起租 ${r.pickupDate}　`, `Start ${r.pickupDate}  `, `利用開始 ${r.pickupDate}　`)}</span>
                            <span style={{ color:'#8B1A1A', fontWeight:600 }}>{tt(`到期日 ${r.returnDate}`, `Expires ${r.returnDate}`, `有効期限 ${r.returnDate}`)}</span>
                          </div>
                        ) : (
                          <div style={{ fontSize:12, color:'#999', marginTop:2 }}>
                            {r.pickupDate} ～ {r.returnDate}
                          </div>
                        )}
                      </div>
                        );
                      })()}
                      <span style={{ display:'flex', gap:6, alignItems:'center' }}>
                        {r.feePaidOnline && <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:8, background:'#E8F5EC', color:'#2D7D46' }}>✅ {tt('租金已線上付款', 'Fee paid online', '料金オンライン決済済')}</span>}
                        {r.paymentMethod==='cash' && <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:8, background:'#FFF8E6', color:'#8A5A00' }}>💵 {t('現金')}</span>}
                        {r.paymentMethod==='transfer' && <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:8, background:'#E6F1FB', color:'#185FA5' }}>🏦 {t('轉帳')}</span>}
                        <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:8, background:sl.bg, color:sl.color }}>{t(sl.text)}</span>
                      </span>
                    </div>
                    <div style={{ fontSize:12, color:'#666', marginBottom:8, display:'flex', gap:6, flexWrap:'wrap' }}>
                      {r.items?.map((i, idx) => (
                        <span key={idx} style={{ display:'inline-flex', alignItems:'center', gap:2 }}>
                          <ItemIcon type={i.type} size={13} />{i.name} ×{i.quantity}
                        </span>
                      ))}
                    </div>
                    <div style={{ fontSize:12, color:'#8B1A1A', fontWeight:500 }}>
                      {tt(`租金 NT$${r.totalRentalFee}　押金 NT$${r.totalDeposit}${r.depositReturned ? '　✓ 押金已退回' : ''}`,
                          `Fee NT$${r.totalRentalFee}  Deposit NT$${r.totalDeposit}${r.depositReturned ? '  ✓ Deposit returned' : ''}`,
                          `レンタル料 NT$${r.totalRentalFee}　保証金 NT$${r.totalDeposit}${r.depositReturned ? '　✓ 保証金返却済み' : ''}`)}
                    </div>
                    {/* 轉帳被退回 → 補正 */}
                    {r.paymentStatus==='transfer_rejected' && r.status!=='cancelled' && (
                      <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                        <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{tt(`轉帳被退回${r.paymentRejectReason?`：${r.paymentRejectReason}`:''}`, `Transfer info was rejected${r.paymentRejectReason?`: ${r.paymentRejectReason}`:''}`, `振込情報が拒否されました${r.paymentRejectReason?`：${r.paymentRejectReason}`:''}`)}</div>
                        <button onClick={()=>setReupTarget({ orderType:'rental', refId:r.id, orderName:'裝備租借', amount:(r.totalRentalFee||0)+(r.totalDeposit||0), gymId:r.gymId, reason:r.paymentRejectReason })}
                          style={{ marginTop:6, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                          {t('重新上傳轉帳')}
                        </button>
                      </div>
                    )}
                    {r.paymentStatus==='pending_confirm' && r.status!=='cancelled' && (
                      <div style={{ marginTop:8, fontSize:11, color:'#854F0B' }}>{t('轉帳已重新送出，等待館方確認')}</div>
                    )}
                    {['pending','confirmed'].includes(r.status) && (
                      <div style={{ display:'flex', gap:8, marginTop:10 }}>
                        {r.status==='pending' && (
                          <button onClick={()=>openEdit(r)}
                            style={{ height:30, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #E8D5D5', color:'#444', fontSize:12, cursor:'pointer' }}>{t('修改申請')}</button>
                        )}
                        <button onClick={()=>setCancelTarget(r)}
                          style={{ height:30, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #C0392B', color:'#C0392B', fontSize:12, cursor:'pointer' }}>{t('取消申請')}</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

        </>)}
      </div>

      {/* 付款 Modal */}
      {showPayModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', padding:24, maxHeight:'85vh', overflowY:'auto' }}>
            <div style={{ fontWeight:600, fontSize:16, marginBottom:4 }}>{t('確認申請')}</div>
            <div style={{ fontSize:12, color:'#999', marginBottom:16 }}>
              {t(gymId==='gym-hsinchu'?'新竹館':'士林館')} ·{' '}
              {t(rentalType==='weekend'?'週末方案':'七天方案')} ·
              {pickupDate} ～ {returnDate}
            </div>

            {/* 費用摘要 */}
            <div style={{ background:'#FBF5F5', borderRadius:10, padding:'10px 14px', marginBottom:16 }}>
              {Object.entries(quantities).filter(([,q])=>q>0).map(([type,qty])=>{
                const cfg = settings?.[type];
                if (!cfg) return null;
                const fee = (rentalType==='weekend'?cfg.weekendFee:cfg.sevenDayFee)*qty;
                return <div key={type} style={{ fontSize:12, color:'#666', marginBottom:3 }}>
                  {tt(`${cfg.name} ×${qty}　租金 NT$${fee}　押金 NT$${cfg.deposit*qty}`, `${cfg.name} ×${qty}  Fee NT$${fee}  Deposit NT$${cfg.deposit*qty}`, `${cfg.name} ×${qty}　レンタル料 NT$${fee}　保証金 NT$${cfg.deposit*qty}`)}
                </div>;
              })}
              <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:8, marginTop:6, fontSize:14, fontWeight:700, color:'#8B1A1A' }}>
                {tt(`合計 NT$${rentalFee + deposit}（含押金 NT$${deposit}）`, `Total NT$${rentalFee + deposit} (incl. deposit NT$${deposit})`, `合計 NT$${rentalFee + deposit}（保証金 NT$${deposit}を含む）`)}
              </div>
            </div>

            <PaymentSection
              value={paymentData}
              methods={['cash','transfer']}
              onChange={setPaymentData}
              bankInfo={bankInfoForGym(gymId)}
            />

            <div style={{ display:'flex', gap:8, marginTop:14 }}>
              <button onClick={() => setShowPayModal(false)}
                style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={handleApply} disabled={submitting}
                style={{ flex:2, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                {submitting ? t('送出中...') : t('✓ 送出申請')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 取消申請確認 */}
      {cancelTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={()=>{ if(!rowSaving) setCancelTarget(null); }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消租借申請')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`確定取消 ${cancelTarget.pickupDate} ～ ${cancelTarget.returnDate} 的租借申請嗎？`, `Cancel the rental request for ${cancelTarget.pickupDate} – ${cancelTarget.returnDate}?`, `${cancelTarget.pickupDate} ～ ${cancelTarget.returnDate}のレンタル申請をキャンセルしますか？`)}<br/>
              {cancelTarget.paymentMethod==='transfer' && cancelTarget.paymentStatus!=='pending' ? t('若已匯款，退款請洽櫃檯辦理。') : ''}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={()=>setCancelTarget(null)} disabled={rowSaving}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={doCancel} disabled={rowSaving}
                style={{ flex:1, height:44, borderRadius:12, background:'#C0392B', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{rowSaving?t('處理中…'):t('確定取消')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 修改申請（限館方確認前） */}
      {editTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={()=>{ if(!rowSaving) setEditTarget(null); }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'22px 20px', width:340, maxWidth:'92vw', maxHeight:'85vh', overflowY:'auto', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:12, textAlign:'left' }}>{t('修改租借申請')}</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4, textAlign:'left' }}>{t('借出日期')}</label>
                <input type="date" value={editTarget.form.pickupDate} min={dayjs().format('YYYY-MM-DD')}
                  onChange={e=>setEditTarget(prev=>({ ...prev, form:{ ...prev.form, pickupDate:e.target.value } }))}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box' }}/>
              </div>
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4, textAlign:'left' }}>{t('歸還日期')}</label>
                <input type="date" value={editTarget.form.returnDate} min={editTarget.form.pickupDate}
                  onChange={e=>setEditTarget(prev=>({ ...prev, form:{ ...prev.form, returnDate:e.target.value } }))}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box' }}/>
              </div>
            </div>
            <div style={{ marginBottom:12, textAlign:'left' }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('方案')}</label>
              <select value={editTarget.form.rentalType}
                onChange={e=>setEditTarget(prev=>({ ...prev, form:{ ...prev.form, rentalType:e.target.value } }))}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, boxSizing:'border-box', background:'#fff' }}>
                <option value="weekend">{t('週末方案')}</option>
                <option value="sevenDay">{t('七天方案')}</option>
              </select>
            </div>
            <div style={{ marginBottom:8, textAlign:'left' }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>{t('器材數量')}</label>
              {Object.entries(editTarget.form.quantities).map(([type,q])=>{
                const cfg = settings?.[type] || {};
                if (cfg.active === false && q === 0) return null;
                return (
                  <div key={type} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                    <span style={{ fontSize:13 }}><ItemIcon type={type} /> {cfg.name || type}</span>
                    <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                      <button onClick={()=>setEditTarget(prev=>({ ...prev, form:{ ...prev.form, quantities:{ ...prev.form.quantities, [type]: Math.max(0,q-1) } } }))}
                        style={{ width:30, height:30, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', cursor:'pointer' }}>−</button>
                      <span style={{ width:22, textAlign:'center', fontWeight:600 }}>{q}</span>
                      <button onClick={()=>setEditTarget(prev=>({ ...prev, form:{ ...prev.form, quantities:{ ...prev.form.quantities, [type]: q+1 } } }))}
                        style={{ width:30, height:30, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', cursor:'pointer' }}>＋</button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize:11, color:'#999', marginBottom:14, textAlign:'left' }}>{t('儲存後租金/押金依費率重新計算，若金額有變請依新金額補足/洽櫃檯。')}</div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={()=>setEditTarget(null)} disabled={rowSaving}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={doEdit} disabled={rowSaving}
                style={{ flex:2, height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{rowSaving?t('儲存中...'):t('儲存修改')}</button>
            </div>
          </div>
        </div>
      )}

      {reupTarget && (
        <TransferReuploadModal target={reupTarget} memberName={member?.name}
          onClose={()=>setReupTarget(null)}
          onDone={()=>{ setReupTarget(null); showMsg(t('已重新送出，等待館方確認收款')); refreshMyRentals(); }} />
      )}
      <MemberLogoutButton />
      <NavBar />
    </div>
  );
}
