import { useState, useEffect, useRef, useCallback } from 'react';
import { DEFAULT_COMP_WAIVER } from '../../utils/competitionWaiverDefaults';
import ErrorAlertModal from '../../components/ErrorAlertModal';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt, getMemberLang } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { memberClient } from '../../api/client';
import { getMemberCompetitions, getMemberRegistrations, registerForCompetition, getCompetition, getCompetitionQuote, cancelRegistration, updateCompetitionForm, reregisterCompetition } from '../../api/competitions';
import PaymentFlow from '../../components/PaymentFlow';
import { useOnlineFlowEnabled } from '../../utils/paymentMethods';
import InsuranceSigNote from '../../components/InsuranceSigNote';
import SignaturePad from '../../components/SignaturePad.jsx';
import dayjs from 'dayjs';
import { generateQrDataUrl } from '../../utils/generateQrDataUrl';
import { reportClientError } from '../../utils/reportClientError';
import useScreenWakeLock from '../../hooks/useScreenWakeLock';
import useGymBankAccounts from '../../hooks/useGymBankAccounts';
import PaymentSection, { isTransferInfoComplete } from '../../components/PaymentSection';
import TransferReuploadModal from '../../components/TransferReuploadModal';

const STEPS = ['基本資料', '付款資訊', '同意書', '簽名'];

export default function MemberCompetitionsPage() {
  const { member } = useMember();
  const onlinePayEnabled = useOnlineFlowEnabled('competition');
  const [competitions, setCompetitions] = useState([]);
  const [myRegistrations, setMyRegistrations] = useState([]);
  const [reupTarget, setReupTarget] = useState(null); // 轉帳被退回 → 重新上傳補正
  const [checkinQr, setCheckinQr] = useState(null); // 比賽報到 QR：{ regId, name, comp, dataUrl, checkedInAt }
  const [guardianSignTarget, setGuardianSignTarget] = useState(null); // 未成年補簽法定代理人同意書
  const openCheckinQr = async (r) => {
    try {
      const res = await memberClient.post(`/competitions/registrations/${r.id}/checkin-token`);
      const dataUrl = await generateQrDataUrl(res.data.token, { width: 260, margin: 1 });
      setCheckinQr({ regId: r.id, name: r.memberName, comp: r.competitionName, division: r.divisionName, dataUrl, checkedInAt: res.data.checkedInAt });
    } catch (e) {
      reportClientError(e, 'MemberCompetitionsPage.openCheckinQr');
      showMsg(e.response?.data?.message || t('無法產生報到 QR'), 'red');
    }
  };
  // QR 開著時每 3 秒輪詢報到狀態（比照入場 QR 既有輪詢模式）——工作人員掃完碼，
  // 選手手機畫面即時切換成「✅ 已完成報到」，不用關掉重開才看得到（2026-08-30 比賽日現場需求）。
  useEffect(() => {
    if (!checkinQr || checkinQr.checkedInAt || !checkinQr.regId) return;
    const timer = setInterval(async () => {
      try {
        const res = await memberClient.post(`/competitions/registrations/${checkinQr.regId}/checkin-token`);
        if (res.data.checkedInAt) setCheckinQr(q => q ? { ...q, checkedInAt: res.data.checkedInAt } : q);
      } catch (e) { /* 網路異常靜默，下次再試 */ }
    }, 3000);
    return () => clearInterval(timer);
  }, [checkinQr?.regId, checkinQr?.checkedInAt]);
  // 報到 QR 開著時保持螢幕常亮，見 hooks/useScreenWakeLock.js 檔頭說明
  useScreenWakeLock(!!checkinQr);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') === 'my' ? 'my' : 'open'); // open | my（退回通知帶 ?tab=my 直接開我的報名）
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');

  // 報名 modal
  const [showModal, setShowModal] = useState(false);
  const [payFor, setPayFor] = useState(null); // { registrationId, fee, gymId }
  const [familyMembers, setFamilyMembers] = useState([]);
  const [registerForId, setRegisterForId] = useState(null); // null = 本人
  const [selectedComp, setSelectedComp] = useState(null);
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [cancelModal, setCancelModal] = useState(null); // registration object
  const [cancelReason, setCancelReason] = useState('');
  const [refundBankName, setRefundBankName] = useState('');
  const [refundBankCode, setRefundBankCode] = useState('');
  const [refundAccount, setRefundAccount] = useState('');
  const [refundAccountName, setRefundAccountName] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const handleCancel = async () => {
    // 已繳費才是「申請退費」→ 需填退費帳號；未繳費是純「取消報名」→ 不需退費資料
    const isPaid = cancelModal?.paymentStatus === 'confirmed';
    const paidOnline = cancelModal?.paidOnline === true;
    if (isPaid && !paidOnline && (!refundBankCode.trim() || !refundAccount.trim())) {
      showMsg(t('請填寫退費銀行代碼與帳號'), 'red'); return;
    }
    setCancelling(true);
    try {
      const res = await cancelRegistration(cancelModal.id, {
        reason: cancelReason,
        // 未繳費取消不帶退費帳號（後端亦不標記 refundRequested）
        ...(isPaid && !paidOnline ? { refundBankName, refundBankCode, refundAccount, refundAccountName } : {}),
      });
      showMsg(res.data.message || t('已取消報名，名額已釋出'));
      setCancelModal(null);
      setCancelReason(''); setRefundBankName(''); setRefundBankCode(''); setRefundAccount(''); setRefundAccountName('');
      await load();
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消失敗'), 'red');
    } finally { setCancelling(false); }
  };

  // Step 1 fields
  const [divisionId, setDivisionId] = useState('');
  const [isHonorary, setIsHonorary] = useState(false);
  const [idNumber, setIdNumber] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [height, setHeight] = useState('');
  const [armSpan, setArmSpan] = useState('');
  const [memberNote, setMemberNote] = useState('');
  const [customValues, setCustomValues] = useState({});   // 該賽事自訂報名欄位（如隊友全名）
  const [partnerGymId, setPartnerGymId] = useState('');       // 身份收費賽：自選友館（友館攀岩隊員一級）
  const [partnerGymList, setPartnerGymList] = useState([]);
  const [practiceGym, setPracticeGym] = useState('');       // 平常練習岩館（必填，了解選手資訊）
  const [useMakeup, setUseMakeup] = useState(false);        // 兒童賽：用補課券抵費（免繳費）
  const [makeupRightId, setMakeupRightId] = useState('');
  const [makeupRights, setMakeupRights] = useState([]);
  const [regGender, setRegGender] = useState('');
  const [regBirthday, setRegBirthday] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  // Step 2 fields（付款方式，統一走 PaymentSection：{ method, paymentDate, bankLastFive, bankName, paidAmount }）
  const [paymentData, setPaymentData] = useState({ method: 'transfer' });
  // Step 3 — agreement
  const [agreedWaiver, setAgreedWaiver] = useState(false);
  const [agreedPhoto, setAgreedPhoto] = useState(false);
  // Step 4 — signatures
  const [memberSig, setMemberSig] = useState(null);
  const [guardianSig, setGuardianSig] = useState(null);


  // 逾期取消 → 用原資料重新報名
  const [reregLoading, setReregLoading] = useState(null);
  const handleReregister = async (r) => {
    setReregLoading(r.id);
    try {
      const res = await reregisterCompetition(r.id);
      showMsg(res.data.message || t('已重新報名'));
      await load();
    } catch (err) { showMsg(err.response?.data?.message || t('重新報名失敗'), 'red'); }
    finally { setReregLoading(null); }
  };

  // 報名表被退回 → 修改報名資料後重送
  const [editTarget, setEditTarget] = useState(null); // registration object
  const [editForm, setEditForm] = useState({});
  const [editSaving, setEditSaving] = useState(false);
  const [editErr, setEditErr] = useState('');
  const openEdit = (r) => {
    setEditTarget(r);
    setEditForm({
      divisionId: r.divisionId || '', gender: r.gender || '', birthday: r.birthday || '',
      phone: r.phone || '', email: r.email || '', idNumber: r.idNumber || '', practiceGym: r.practiceGym || '',
      emergencyContact: r.emergencyContact || '', emergencyRelation: r.emergencyRelation || '', emergencyPhone: r.emergencyPhone || '',
      height: r.height || '', armSpan: r.armSpan || '', isHonorary: !!r.isHonorary, memberNote: r.memberNote || '',
      customFieldValues: { ...(r.customFieldValues || {}) },
      paymentMethod: r.paymentMethod || 'transfer', paymentDate: r.paymentDate || '', bankLastFive: r.bankLastFive || '', bankName: r.bankName || '',
      _paid: r.paymentStatus === 'confirmed',
    });
    setEditErr('');
  };
  const submitEdit = async () => {
    const f = editForm;
    if (f.gender !== 'male' && f.gender !== 'female') { setEditErr(t('請選擇性別')); return; }
    if (!f.birthday) { setEditErr(t('請填寫生日')); return; }
    if (!f.phone?.trim()) { setEditErr(t('請填寫手機')); return; }
    if (!f.email?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) { setEditErr(t('請填寫有效 Email')); return; }
    if (!f.emergencyContact?.trim() || !f.emergencyPhone?.trim()) { setEditErr(t('請填寫緊急聯絡人')); return; }
    if (!f.practiceGym?.trim()) { setEditErr(t('請填寫平常練習岩館')); return; }
    for (const cf of (competitions.find(x => x.id === editTarget?.competitionId)?.customFields || [])) { if (cf.required && !String(f.customFieldValues?.[cf.key] || '').trim()) { setEditErr(tt(`請填寫「${cf.label}」`, `Please fill in "${cf.label}"`, `「${cf.label}」を入力してください`)); return; } }
    if (!f._paid) {
      if (!f.paymentDate) { setEditErr(f.paymentMethod === 'cash' ? t('請填寫繳款日期') : t('請填寫轉帳日期')); return; }
      if (f.paymentMethod === 'transfer' && !f.bankLastFive?.trim()) { setEditErr(t('轉帳請填寫匯款帳號末五碼')); return; }
    }
    setEditSaving(true); setEditErr('');
    try {
      await updateCompetitionForm(editTarget.id, {
        ...f, height: f.height ? Number(f.height) : null, armSpan: f.armSpan ? Number(f.armSpan) : null,
      });
      setEditTarget(null);
      showMsg(t('報名資料已更新，請等待館方確認'));
      await load();
    } catch (err) { setEditErr(err.response?.data?.message || t('更新失敗')); }
    finally { setEditSaving(false); }
  };

  // 繳費資訊被退回 → 重新填寫（現金/轉帳＋日期，日期限 3 日內）
  // 轉帳收款帳號：依「賽事所屬館」顯示（原本寫死新竹台新帳號，2026-11-10 修）
  const { bankInfoForGym } = useGymBankAccounts();
  const [repayTarget, setRepayTarget] = useState(null);
  const [repayData, setRepayData] = useState({ method: 'transfer' });
  const [repaySaving, setRepaySaving] = useState(false);
  const [repayErr, setRepayErr] = useState('');
  const submitRepay = async () => {
    const { method: repayMethod, paymentDate: repayDate, bankLastFive: repayLast5, bankName: repayBank, paidAmount: repayPaidAmount } = repayData;
    if (!repayDate) { setRepayErr(t('請填寫繳費日期')); return; }
    if (!isTransferInfoComplete(repayData)) { setRepayErr(t('轉帳請完整填寫匯款銀行、日期、末五碼與實際匯款金額')); return; }
    setRepaySaving(true); setRepayErr('');
    try {
      const { memberClient } = await import('../../api/client');
      await memberClient.post(`/competitions/registrations/${repayTarget.id}/payment-info`, {
        paymentMethod: repayMethod, paymentDate: repayDate,
        bankName: repayMethod === 'transfer' ? repayBank : null,
        bankLastFive: repayMethod === 'transfer' ? repayLast5 : null,
        paidAmount: repayMethod === 'transfer' && repayPaidAmount ? Number(repayPaidAmount) : null,
      });
      setRepayTarget(null);
      showMsg(t('繳費資訊已更新，請等待館方確認'));
      await load();
    } catch (err) { setRepayErr(err.response?.data?.message || t('更新失敗')); }
    finally { setRepaySaving(false); }
  };

  const navigate = useNavigate();
  const location = useLocation();

  const NavBar = () => <MemberBottomNav navigate={navigate} />;
  const memberSigRef = useRef(null);
  const guardianSigRef = useRef(null);

  const [errorModal, setErrorModal] = useState(null); // 錯誤/擋下類通知改彈窗
  const showMsg = (msg, type='ok') => setErrorModal({ message: msg, type }); // 成功/錯誤一律彈窗（原頂部橫幅易被忽略）

  // 報名對象（本人或選定的家庭成員）——年齡/監護人/費用一律以此人計算
  const registrant = registerForId ? (familyMembers.find(c => c.id === registerForId) || member) : member;

  // 年齡判定顯示（後端權威重算，這裡僅供 UI 即時顯示對齊）：一律以「比賽當天」為基準，不是今天
  const isMinor = (() => {
    if (!registrant?.birthday) return false;
    const refDate = selectedComp?.eventDate ? dayjs(selectedComp.eventDate) : dayjs();
    return refDate.diff(dayjs(registrant.birthday), 'year') < 18;
  })();

  // 瀏覽清單用的粗略預覽（未選定確切報名對象前）：以登入者本人的隊員身份為準（後端 /quote 才是權威、
  // 送出報名/實際付款一律以後端為準）；折扣不疊加，隊員9折/友館折擇優取較低價，呼應後端邏輯。
  const calcFee = (comp) => {
    if (!comp) return null;
    const fees = comp.fees || {};
    const today = dayjs().format('YYYY-MM-DD');
    const isEarlyBird = comp.earlyBirdDeadline && today <= comp.earlyBirdDeadline;
    if (comp.competitionType === 'tiered') {
      return { tiered: true, isEarlyBird: false, fee: Number(fees.tierOther) || 0, team: fees.tierTeam, vip: fees.tierVip, studentPass: fees.tierStudentPass, partner: fees.tierPartnerTeam, other: fees.tierOther };
    }
    if (comp.competitionType === 'kids') {
      // 兒童賽：分「當期學員／非當期學員」價（身份由後端依進行中課程判定，這裡兩個價格都列出）
      const pick = (early, reg) => (isEarlyBird && early != null && early !== '') ? early : reg;
      return { kids: true, isEarlyBird, student: pick(fees.kidsStudentEarlyBird, fees.kidsStudent), nonStudent: pick(fees.kidsNonStudentEarlyBird, fees.kidsNonStudent) };
    }
    const childLimit = fees.childAgeLimit || 15;
    const refDate = comp?.eventDate ? dayjs(comp.eventDate) : dayjs();
    const age = registrant?.birthday ? refDate.diff(dayjs(registrant.birthday), 'year') : 99;
    const isChild = age < childLimit;
    const baseFee = isChild
      ? (isEarlyBird ? fees.childEarlyBird : fees.childRegular) ?? 950
      : (isEarlyBird ? fees.adultEarlyBird : fees.adultRegular) ?? 1100;
    const cands = [{ fee: baseFee, kind: 'none' }];
    if (member?.isTeamMember) {
      // 與後端一致：賽事自訂隊員折扣費率（fees.teamMemberDiscount）優先、無效退回 9 折；費率 >= 1 不給折扣
      const tr = Number(fees.teamMemberDiscount);
      const rate = (fees.teamMemberDiscount != null && fees.teamMemberDiscount !== '' && Number.isFinite(tr) && tr > 0) ? tr : 0.9;
      if (rate < 1 && baseFee >= 100) cands.push({ fee: Math.round(baseFee * rate), kind: 'team' });
    }
    const win = cands.reduce((a, b) => (b.fee < a.fee ? b : a));
    return { fee: win.fee, isEarlyBird, isChild, partnerApplied: win.kind === 'partner', teamApplied: win.kind === 'team' };
  };

  // 報名 modal 內的實際應繳（後端權威 /quote，含隊員9折/友館折擇優）——避免前端土法計算漏算折扣、
  // 顯示原價讓會員誤以為沒打折（曾發生：隊員填完報名表看到 990、實際送出後端算出來是 891）
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  useEffect(() => {
    const targetId = registerForId || member?.id;
    if (!showModal || !selectedComp || !targetId) { setQuote(null); return; }
    let cancelled = false;
    setQuoteLoading(true);
    getCompetitionQuote(selectedComp.id, { memberId: targetId, partnerGymId: (selectedComp.competitionType === 'tiered' && partnerGymId) ? partnerGymId : undefined })
      .then(res => { if (!cancelled) { setQuote(res.data.quote); const rs = res.data.makeupRights || []; setMakeupRights(rs); setMakeupRightId(rs[0]?.id || ''); if (!rs.length) setUseMakeup(false); } })
      .catch(() => { if (!cancelled) { setQuote(null); setMakeupRights([]); setUseMakeup(false); } })
      .finally(() => { if (!cancelled) setQuoteLoading(false); });
    return () => { cancelled = true; };
  }, [showModal, selectedComp?.id, registerForId, member?.id, partnerGymId]);
  // 免繳費：用補課券抵費，或身份收費賽的免費一級（費用 0 且非友館待核對）→ 跳過付款資訊步驟
  const skipPayment = !!useMakeup || (selectedComp?.competitionType === 'tiered' && quote?.registrationFee === 0 && !quote?.partnerGymApplied);
  const feeInfo = quote ? { fee: quote.registrationFee, isEarlyBird: quote.isEarlyBird, isChild: quote.isChild, partnerApplied: quote.partnerGymApplied, teamApplied: quote.teamDiscountApplied } : null;

  // ⚠️ 由 mount effect 與多個報名/取消/繳費完成後的動作觸發（共 7+ 處），連續快速操作可能讓兩次
  // 載入重疊；用序號只採用最新一次回應，避免過期資料蓋掉剛完成動作後的最新報名清單。
  const loadSeqRef = useRef(0);
  const load = async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const compRes = await getMemberCompetitions().catch(() => ({ data: { competitions: [] } }));
      if (seq !== loadSeqRef.current) return;
      setCompetitions(compRes.data.competitions || []);
      memberClient.get('/settings/partner-gyms')
        .then(r => { if (seq === loadSeqRef.current) setPartnerGymList(r.data.gyms || []); }).catch(() => {});
      if (member?.id) {
        // 本人＋子女的報名一併載入（子女標 👦 名字）
        let kids = [];
        try { kids = (await memberClient.get('/members/my/children')).data.children || []; } catch (e) {}
        const owners = [{ id: member.id, name: member.name, self: true }, ...kids.map(k => ({ id: k.id, name: k.name }))];
        const lists = await Promise.all(owners.map(o =>
          getMemberRegistrations(o.id)
            .then(r => (r.data.registrations || []).map(x => ({ ...x, _ownerName: o.self ? null : o.name })))
            .catch(() => [])
        ));
        if (seq !== loadSeqRef.current) return;
        setMyRegistrations(lists.flat());
      } else if (seq === loadSeqRef.current) setMyRegistrations([]);
    } finally { if (seq === loadSeqRef.current) setLoading(false); }
  };

  useEffect(() => {
    if (member?.id) {
      memberClient.get('/members/my/children')
        .then(r => setFamilyMembers(r.data.children || []))
        .catch(() => {});
    }
  }, [member?.id]);

  useEffect(() => { load(); }, [member?.id]);

  const openRegister = async (comp) => {
    setSelectedComp(comp);
    const ids = registeredIdsFor(comp.id);
    const firstUnregisteredChild = familyMembers.find(c => !ids.has(c.id));
    setRegisterForId(ids.has(member?.id) && firstUnregisteredChild ? firstUnregisteredChild.id : null);
    setStep(1);
    setDivisionId(comp.divisions?.[0]?.id || '');
    setIsHonorary(false);
    setPartnerGymId(''); setPracticeGym(''); setUseMakeup(false); setMakeupRightId(''); setMakeupRights([]);
    setIdNumber(''); setEmergencyContact(''); setEmergencyRelation(''); setEmergencyPhone('');
    setHeight(''); setArmSpan('');
    setPaymentData({ method: 'transfer' });
    setAgreedWaiver(false); setAgreedPhoto(false);
    setMemberSig(null); setGuardianSig(null);
    setShowModal(true);
  };

  // 深連結報名：?comp=<id> → 賽事載入後自動開該賽事報名（供分享報名連結；只開一次；限開放中）
  const _compDeepLinkDone = useRef(false);
  useEffect(() => {
    if (_compDeepLinkDone.current || !competitions.length) return;
    const cid = new URLSearchParams(window.location.search).get('comp');
    if (!cid) return;
    const c = competitions.find(x => x.id === cid && x.status === 'open');
    if (c) { _compDeepLinkDone.current = true; setTab('open'); openRegister(c); }
  }, [competitions, familyMembers]);

  // 性別/生日/手機/Email 自動帶入（依報名對象；缺漏由表單補填，後端會回寫會員資料）
  useEffect(() => {
    const r = registerForId ? (familyMembers.find(c => c.id === registerForId) || member) : member;
    setRegGender(r?.gender || '');
    setRegBirthday(r?.birthday || '');
    setRegPhone(r?.phone || member?.phone || '');
    setRegEmail(r?.email || member?.email || '');
    // 緊急聯絡人帶入（允許修改）：會員資料存的是「姓名 / 關係 / 電話」合併字串（見 MemberProfilePage），
    // 需拆回三欄填到正確位置；若會員已有獨立 relation/phone 欄則直接用。
    const hasSep = !!(r?.emergencyRelation || r?.emergencyPhone);
    if (hasSep) {
      setEmergencyContact(r?.emergencyContact || '');
      setMemberNote(''); setCustomValues({});
      setEmergencyRelation(r?.emergencyRelation || '');
      setEmergencyPhone(r?.emergencyPhone || '');
    } else {
      const ec = String(r?.emergencyContact || '').split('/').map(s => s.trim());
      setEmergencyContact(ec[0] || '');
      setEmergencyRelation(ec[1] || '');
      setEmergencyPhone(ec[2] || '');
    }
    // eslint-disable-next-line
  }, [registerForId, member?.id, showModal]);

  const nextStep = () => {
    if (step === 1) {
      if (quoteLoading || !feeInfo) { showMsg(t('費用計算中，請稍候再試'), 'red'); return; }
      if (!divisionId) { showMsg(t('請選擇報名組別'), 'red'); return; }
      if (personRegistered(selectedComp.id, registerForId || member?.id)) { showMsg(t('此報名對象已報名此賽事'), 'red'); return; }
      if (regGender !== 'male' && regGender !== 'female') { showMsg(t('請選擇性別'), 'red'); return; }
      if (!regBirthday) { showMsg(t('請填寫生日'), 'red'); return; }
      if (!regPhone.trim()) { showMsg(t('請填寫手機號碼'), 'red'); return; }
      if (!regEmail.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(regEmail.trim())) { showMsg(t('請填寫有效的 Email'), 'red'); return; }
      if (selectedComp?.hasInsurance !== false && !idNumber.trim()) { showMsg(t('請填寫身分證/護照號碼（保險用）'), 'red'); return; }
      if (!practiceGym.trim()) { showMsg(t('請填寫平常練習岩館'), 'red'); return; }
      for (const cf of (selectedComp?.customFields || [])) { if (cf.required && !String(customValues[cf.key] || '').trim()) { showMsg(tt(`請填寫「${cf.label}」`, `Please fill in "${cf.label}"`, `「${cf.label}」を入力してください`), 'red'); return; } }
      if (!emergencyContact.trim() || !emergencyPhone.trim()) { showMsg(t('請填寫緊急聯絡人資訊'), 'red'); return; }
    }
    if (step === 2) {
      const { method: paymentMethod, paymentDate, bankLastFive } = paymentData;
      if (paymentMethod === 'cash' && !paymentDate) { showMsg(t('請填寫臨櫃繳款日期'), 'red'); return; }
      if (paymentMethod === 'transfer' && (!(bankLastFive || '').trim() || !paymentDate)) { showMsg(t('轉帳請填寫匯款帳號末五碼與轉帳日期'), 'red'); return; }
    }
    if (step === 3) {
      if (!agreedWaiver || !agreedPhoto) { showMsg(t('請確認同意所有事項'), 'red'); return; }
    }
    // 用補課券抵費＝免繳費，跳過「付款資訊」步驟
    setStep(s => (step === 1 && skipPayment) ? 3 : s + 1);
  };

  const handleSubmit = async () => {
    if (!memberSig) { showMsg(t('請完成本人簽名'), 'red'); return; }
    if (isMinor && !guardianSig) { showMsg(t('未滿18歲需法定代理人簽名'), 'red'); return; }
    if (!skipPayment && !isTransferInfoComplete(paymentData)) { showMsg(t('轉帳請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return; }
    const { method: paymentMethod, paymentDate, bankLastFive, bankName, paidAmount: regPaidAmount } = paymentData;
    setSubmitting(true);
    try {
      const targetId = registerForId || member.id;
      const targetName = familyMembers.find(c=>c.id===targetId)?.name || member.name;
      const res = await registerForCompetition(selectedComp.id, {
        memberId: targetId,
        memberName: targetName,
        isMinor,
        divisionId,
        isHonorary,
        gender: regGender,
        birthday: regBirthday,
        phone: regPhone.trim(),
        email: regEmail.trim(),
        idNumber,
        emergencyContact,
        emergencyRelation,
        emergencyPhone,
        height: height ? Number(height) : null,
        armSpan: armSpan ? Number(armSpan) : null,
        memberNote: memberNote.trim() || null,
        practiceGym: practiceGym.trim(),
        customFieldValues: Object.fromEntries((selectedComp?.customFields || []).map(cf => [cf.key, String(customValues[cf.key] || '').trim()])),
        partnerGymId: (selectedComp?.competitionType === 'tiered' && partnerGymId) ? partnerGymId : null,
        useMakeup: !!useMakeup,
        makeupRightId: useMakeup ? (makeupRightId || null) : null,
        paymentMethod: skipPayment ? undefined : paymentMethod,
        paymentDate: (paymentMethod === 'transfer' || paymentMethod === 'cash') ? paymentDate : null,
        bankLastFive: paymentMethod === 'transfer' ? bankLastFive : null,
        bankName: paymentMethod === 'transfer' ? bankName : null,
        paidAmount: paymentMethod === 'transfer' && regPaidAmount ? Number(regPaidAmount) : null,
        signatureData: memberSig,
        guardianSignature: guardianSig || null,
        // 簽名當下的同意書快照（賽事有自訂內容時後端以自己的為準）
        waiverShownText: selectedComp?.waiverContent?.zh || tt(DEFAULT_COMP_WAIVER.zh, DEFAULT_COMP_WAIVER.en, DEFAULT_COMP_WAIVER.ja),
        waiverLang: getMemberLang(), photoConsent: agreedPhoto,
      });
      if (res?.data?.isSimulation) { showMsg(res.data.message || t('🧪 模擬報名完成！已寄確認信，此為模擬、未實際報名'), 'ok'); setShowModal(false); return; }
      const reg = res?.data?.registration;
      // 轉帳：若報名當下已填末五碼 → 建 transferRecords（走轉帳確認）；未填 → 略過，
      // 之後在「待確認付款」用「填寫轉帳資訊」補上（方案 B：可先報名、之後補上傳轉帳）。
      // （/transfers/upload 要求末五碼或截圖擇一，空白會 NO_PROOF 失敗，故此處先擋。）
      if (!skipPayment && paymentMethod === 'transfer' && reg?.id && bankLastFive && bankLastFive.trim()) {
        try {
          const { submitTransferRecord } = await import('../../api/transfers');
          await submitTransferRecord({
            memberId: targetId, memberName: targetName, gymId: selectedComp.gymId,
            orderType: 'competition', refId: reg.id, orderName: selectedComp.name || '比賽報名',
            amount: reg.registrationFee, bankLastFive, bankName, paymentDate, paidAmount: regPaidAmount || null,
          });
        } catch (e) { /* 不阻斷報名 */ }
      }
      setShowModal(false);
      await load();
      if (onlinePayEnabled && reg && reg.registrationFee > 0 && reg.paymentStatus !== 'confirmed') {
        setPayFor({ registrationId: reg.id, fee: reg.registrationFee, gymId: selectedComp.gymId });
      } else {
        showMsg(t('報名成功！請完成繳費以確保名額。'));
      }
    } catch (err) {
      showMsg(err.response?.data?.message || t('報名失敗'), 'red');
    } finally { setSubmitting(false); }
  };

  // 按「人」判斷已報名（本人與各家庭成員各自獨立；一人報名不影響其他人）
  const registeredIdsFor = (compId) => new Set(
    myRegistrations.filter(r => r.competitionId === compId && r.status !== 'cancelled').map(r => r.memberId)
  );
  const personRegistered = (compId, personId) => registeredIdsFor(compId).has(personId);
  // 全家（本人＋家庭成員）都報名了才算「已報名」
  const alreadyRegistered = (compId) => {
    const ids = registeredIdsFor(compId);
    return ids.has(member?.id) && familyMembers.every(c => ids.has(c.id));
  };

  const payStatusBadge = (r) => {
    // 退費完成優先於一般「已取消」（原本 status==='cancelled' 先攔截，'已退費' 分支永遠到不了）
    if (r.paymentStatus === 'refunded') return { bg:'#F0EDED', color:'#666', text:t('已退費') };
    if (r.status === 'cancelled') return { bg:'#F0EDED', color:'#999', text: r.formRejected ? t('已駁回') : r.cancelReason==='payment_expired' ? t('逾期取消') : t('已取消') };
    if (r.paymentStatus === 'confirmed') return { bg:'#E6F4EB', color:'#2D7D46', text:t('已確認付款') };
    if (r.paymentStatus === 'transfer_rejected') return { bg:'#FCEBEB', color:'#A32D2D', text: r.paymentMethod==='cash'?t('繳費被退回'):t('轉帳被退回') };
    if (r.paymentStatus === 'pending_confirm') return { bg:'#FAEEDA', color:'#854F0B', text: r.paymentMethod==='cash'?t('繳費確認中'):t('轉帳確認中') };
    return { bg:'#FAEEDA', color:'#854F0B', text:t('待確認付款') };
  };

  return (
    <div style={{ minHeight:'100vh', background:'#FBF5F5', paddingBottom:80 }}>
      <div style={{ background:'#8B1A1A', padding:'16px 20px 14px', color:'#fff' }}>
        <div style={{ fontSize:18, fontWeight:700 }}>{t('🏆 比賽報名')}</div>
      </div>

      <ErrorAlertModal modal={errorModal} onClose={() => setErrorModal(null)} />
      {msg && (
        <div style={{ margin:'12px 16px 0', background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>
      )}

      <div style={{ display:'flex', gap:0, margin:'14px 16px 0', background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
        {[{key:'open',label:t('開放中報名')},{key:'my',label:t('我的比賽報名')}].map(tabItem=>(
          <button key={tabItem.key} onClick={()=>setTab(tabItem.key)}
            style={{ flex:1, height:38, border:'none', background:tab===tabItem.key?'#8B1A1A':'#fff', color:tab===tabItem.key?'#fff':'#666', fontSize:13, fontWeight:tab===tabItem.key?600:400, cursor:'pointer' }}>
            {tabItem.label}
          </button>
        ))}
      </div>

      <div style={{ padding:'14px 16px' }}>
        {loading ? <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('載入中...')}</div> : (
          <>
            {tab === 'open' && (
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                {competitions.filter(c=>c.status==='open').length === 0 && (
                  <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('目前沒有開放的比賽')}</div>
                )}
                {competitions.filter(c=>c.status==='open').map(c => {
                  const fee = calcFee(c);
                  const registered = alreadyRegistered(c.id);
                  const regEnded = c.registrationEnd && dayjs().format('YYYY-MM-DD') > c.registrationEnd;
                  return (
                    <div key={c.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                      <div style={{ fontWeight:600, fontSize:15, marginBottom:4 }}>{c.name}</div>
                      <div style={{ fontSize:12, color:'#999', marginBottom:8, lineHeight:1.8, textAlign:'left' }}>
                        <div>🗓 {t('比賽日：')}{c.eventDate}</div>
                        <div style={regEnded ? { color:'#A32D2D', fontWeight:600 } : undefined}>⏰ {t('報名截止：')}{c.registrationEnd}{regEnded ? t('（已截止）') : ''}</div>
                        {c.earlyBirdDeadline && <div>🐦 {t('早鳥至：')}{c.earlyBirdDeadline}</div>}
                      </div>
                      {fee && (
                        <div style={{ fontSize:12, color:'#8B1A1A', marginBottom:8 }}>
                          {fee.isEarlyBird ? t('🐦 早鳥優惠！') : ''}
                          {fee.tiered
                            ? tt(`報名費：攀岩隊員${Number(fee.team)===0?'免費':' NT$'+fee.team}／VIP${Number(fee.vip)===0?'免費':' NT$'+fee.vip}／課程學員或90日票以上會員 NT$${fee.studentPass}／友館攀岩隊員 NT$${fee.partner}／其他 NT$${fee.other}`, `Fee: climbing team ${Number(fee.team)===0?'free':'NT$'+fee.team} / VIP ${Number(fee.vip)===0?'free':'NT$'+fee.vip} / course students or 90-day+ pass NT$${fee.studentPass} / partner-gym team NT$${fee.partner} / others NT$${fee.other}`, `参加費：クライミングチーム${Number(fee.team)===0?'無料':' NT$'+fee.team}／VIP${Number(fee.vip)===0?'無料':' NT$'+fee.vip}／コース受講生・90日券以上 NT$${fee.studentPass}／提携ジムチーム NT$${fee.partner}／その他 NT$${fee.other}`)
                            : fee.kids
                            ? tt(`報名費：進行中課程學員 NT$${fee.student}／非學員 NT$${fee.nonStudent}`, `Fee: current course students NT$${fee.student} / others NT$${fee.nonStudent}`, `参加費：開講中コース受講生 NT$${fee.student}／その他 NT$${fee.nonStudent}`)
                            : <>{t('報名費：NT$')}{fee.fee}</>}
                        </div>
                      )}
                      <div style={{ fontSize:12, color:'#666', marginBottom:10, lineHeight:1.8, textAlign:'left' }}>
                        <div>🧗 {t('組別：')}</div>
                        {(c.divisions||[]).map(d=>{
                          const remain = Math.max(0, (d.maxParticipants||0) - (d.enrolledCount||0));
                          return (
                            <div key={d.id} style={{ paddingLeft:18 }}>
                              {d.name}（{d.maxParticipants}{t(' 人')}）
                              {remain > 0
                                ? <span style={{ marginLeft:6, fontSize:11, fontWeight:600, color:'#1B7A3D', background:'#E4F3E8', borderRadius:8, padding:'1px 7px' }}>{tt(`剩 ${remain} 位`, `${remain} spot${remain===1?'':'s'} left`, `残り${remain}枠`)}</span>
                                : <span style={{ marginLeft:6, fontSize:11, fontWeight:600, color:'#8B1A1A', background:'#F3E0E0', borderRadius:8, padding:'1px 7px' }}>{t('額滿')}{(d.waitlistCount||0) < (d.waitlistMax||0) ? t('・可候補') : ''}</span>}
                            </div>
                          );
                        })}
                      </div>
                      {c.description && (
                        <div style={{ fontSize:12, color:'#666', marginBottom:12, lineHeight:1.8, whiteSpace:'pre-wrap', textAlign:'left', background:'#FBF5F5', borderRadius:8, padding:'10px 12px' }}>
                          {c.description}
                        </div>
                      )}
                      {(() => {
                        const ids = registeredIdsFor(c.id);
                        const names = [member, ...familyMembers].filter(p => p && ids.has(p.id)).map(p => p.name);
                        return (<>
                          {names.length > 0 && (
                            <div style={{ background:'#E6F4EB', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#2D7D46', fontWeight:500, marginBottom:8 }}>
                              {t('✓ 已報名：')}{names.join('、')}
                            </div>
                          )}
                          {!registered && regEnded && (
                            <div style={{ width:'100%', height:42, borderRadius:10, background:'#F5F5F5', color:'#999', display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:500 }}>
                              {t('⏰ 報名已截止')}
                            </div>
                          )}
                          {!registered && !regEnded && (
                            <button onClick={()=>openRegister(c)}
                              style={{ width:'100%', height:42, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                              {names.length > 0 ? t('為其他家庭成員報名') : t('立即報名')}
                            </button>
                          )}
                        </>);
                      })()}
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'my' && (
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                {myRegistrations.length === 0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('尚無報名記錄')}</div>}
                {myRegistrations.map(r => {
                  const ps = payStatusBadge(r);
                  return (
                    <div key={r.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                      <div style={{ fontWeight:600, fontSize:14, marginBottom:4 }}>
                        {r.competitionName}
                        {r._ownerName && <span style={{ fontSize:11, fontWeight:600, color:'#185FA5', background:'#E6F1FB', borderRadius:8, padding:'2px 8px', marginLeft:8 }}>👦 {r._ownerName}</span>}
                      </div>
                      <div style={{ fontSize:12, color:'#666', marginBottom:6 }}>
                        {t('組別：')}{r.divisionName} {r.isHonorary && t('（榮譽參賽）')}
                        {r.memberNote && <div style={{ fontSize:12, color:'#888', marginTop:2 }}>{t('備註：')}{r.memberNote}</div>}
                        {r.status==='waitlist' && <span style={{ color:'#854F0B', marginLeft:6 }}>{tt(`候補第 ${r.waitlistPosition} 位`, `Waitlist #${r.waitlistPosition}`, `キャンセル待ち ${r.waitlistPosition}番`)}</span>}
                      </div>
                      <div style={{ fontSize:12, marginBottom:6 }}>
                        {t('報名費：NT$')}{r.registrationFee} {r.isEarlyBird?t('（早鳥）'):''}
                      </div>
                      <div style={{ display:'inline-block', background:ps.bg, color:ps.color, fontSize:11, fontWeight:600, padding:'3px 10px', borderRadius:8 }}>{ps.text}</div>
                      {/* 政策（2026-09-09）：轉帳逾期自動取消已停止排程，逾期不再自動取消——僅存在的
                          舊資料（此欄位停用前已設定）仍顯示建議繳費時間，但不再宣稱會自動取消。*/}
                      {r.paymentDeadline && r.paymentMethod==='transfer' && r.paymentStatus!=='confirmed' && r.status!=='cancelled' && (() => {
                        const s = r.paymentDeadline?._seconds ?? r.paymentDeadline?.seconds;
                        const dl = s ? dayjs(s*1000).format('YYYY-MM-DD HH:mm') : null;
                        return dl ? <div style={{ fontSize:11, color:'#A32D2D', marginTop:6, textAlign:'left' }}>{tt(`⏰ 建議於 ${dl} 前完成匯款，以利館方儘快為您確認`, `⏰ Please complete the transfer by ${dl} so the gym can confirm as soon as possible`, `⏰ ${dl}までにお振込みいただくと、施設側で速やかに確認できます`)}</div> : null;
                      })()}
                      {r.paymentMethod==='cash' && r.status !== 'cancelled' && (
                        <div style={{ fontSize:12, color:'#666', marginTop:8, textAlign:'left' }}>
                          {t('繳費方式：臨櫃繳款')}
                          {r.paymentDate ? `　${t('繳款日期：')}${r.paymentDate}` : ''}
                          {r.paymentStatus !== 'confirmed' ? t('（請至櫃檯完成繳費）') : ''}
                        </div>
                      )}
                      {r.paymentStatus==='pending' && r.paymentMethod==='transfer' && r.status !== 'cancelled' && (
                        <div style={{ marginTop:10, background:'#FFF8E6', borderRadius:8, padding:'10px 12px' }}>
                          {r.bankLastFive ? (
                            <div style={{ fontSize:12, color:'#8B6914', textAlign:'left' }}>
                              {tt(`轉帳資訊已填寫（末五碼 ${r.bankLastFive}${r.paymentDate?`・${r.paymentDate}`:''}），請等待館方確認`, `Transfer info submitted (last 5 digits ${r.bankLastFive}${r.paymentDate?` · ${r.paymentDate}`:''}) — waiting for gym confirmation`, `振込情報を入力済み（下5桁 ${r.bankLastFive}${r.paymentDate?`・${r.paymentDate}`:''}）。施設の確認をお待ちください`)}
                              <button onClick={()=>{ setRepayTarget(r); setRepayData({ method:'transfer', paymentDate:r.paymentDate||'', bankName:r.bankName||'', bankLastFive:r.bankLastFive||'' }); setRepayErr(''); }}
                                style={{ marginLeft:8, height:26, padding:'0 10px', borderRadius:6, background:'#fff', color:'#8B6914', border:'0.5px solid #E4D3A0', fontSize:11, cursor:'pointer' }}>{t('修改')}</button>
                            </div>
                          ) : (
                            <div style={{ textAlign:'left' }}>
                              <div style={{ fontSize:12, color:'#8B6914', marginBottom:6 }}>{t('匯款後請填寫轉帳資訊（末五碼＋日期）供館方核對')}</div>
                              <button onClick={()=>{ setRepayTarget(r); setRepayData({ method:'transfer' }); setRepayErr(''); }}
                                style={{ height:32, padding:'0 16px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('填寫轉帳資訊')}</button>
                              {onlinePayEnabled && (
                                <button onClick={()=>setPayFor({ registrationId: r.id, fee: r.registrationFee, gymId: (competitions.find(c=>c.id===r.competitionId)||{}).gymId })}
                                  style={{ marginLeft:8, height:32, padding:'0 14px', borderRadius:6, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, cursor:'pointer' }}>{tt('改用線上付款（LINE Pay／街口）', 'Pay online instead (LINE Pay / JKOPay)', 'オンライン決済に切り替える（LINE Pay／街口）')}</button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {r.paymentStatus==='transfer_rejected' && r.status !== 'cancelled' && (
                        <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                          <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{t('繳費資訊被退回')}{r.paymentRejectReason?`：${r.paymentRejectReason}`:''}</div>
                          <button onClick={()=>{ setRepayTarget(r); setRepayData({ method: r.paymentMethod === 'cash' ? 'cash' : 'transfer' }); setRepayErr(''); }}
                            style={{ marginTop:6, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                            {t('重新填寫繳費資訊')}
                          </button>
                        </div>
                      )}
                      {r.formReturned && r.status !== 'cancelled' && (
                        <div style={{ marginTop:10, background:'#FFF8E6', border:'0.5px solid #E4D3A0', borderRadius:8, padding:'8px 12px' }}>
                          <div style={{ fontSize:12, color:'#854F0B', fontWeight:600, textAlign:'left' }}>{t('報名表被退回')}{r.formReturnReason?`：${r.formReturnReason}`:''}</div>
                          <div style={{ fontSize:11, color:'#8B6914', textAlign:'left', margin:'3px 0 6px' }}>{t('名額仍為您保留，請修改資料後重新送出。')}</div>
                          <button onClick={()=>openEdit(r)}
                            style={{ height:30, padding:'0 14px', borderRadius:6, background:'#854F0B', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('修改報名資料')}</button>
                        </div>
                      )}
                      {r.parentRequired && !r.isComplete && r.status !== 'cancelled' && (
                        <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                          <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{t('⚠ 未成年報名：尚待法定代理人簽署參賽同意書（簽署完成報名才生效）')}</div>
                          <button onClick={() => setGuardianSignTarget(r)}
                            style={{ marginTop:6, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                            {t('✍️ 補簽法定代理人同意書')}
                          </button>
                        </div>
                      )}
                      {r.status === 'confirmed' && (
                        <button onClick={() => openCheckinQr(r)}
                          style={{ marginTop:10, marginRight:8, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                          {t('🎫 比賽報到 QR')}
                        </button>
                      )}
                      {r.status !== 'cancelled' && (
                        <button onClick={() => { setCancelModal(r); setCancelReason(''); setRefundBankName(''); setRefundBankCode(''); setRefundAccount(''); setRefundAccountName(''); }}
                          style={{ marginTop:10, height:30, padding:'0 14px', borderRadius:6, background:'#fff', color:'#A32D2D', border:'0.5px solid #A32D2D', fontSize:12, cursor:'pointer' }}>
                          {t('取消報名')}
                        </button>
                      )}
                      {r.status === 'cancelled' && r.cancelReason === 'payment_expired' && (
                        <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                          <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{t('⏰ 繳費逾期，報名已自動取消')}</div>
                          <div style={{ fontSize:11, color:'#8B6914', textAlign:'left', margin:'3px 0 6px' }}>{t('可用原報名資料重新報名（免重填、免重簽），繳款期限比照原賽事規定。')}</div>
                          <button onClick={()=>handleReregister(r)} disabled={reregLoading===r.id}
                            style={{ height:32, padding:'0 16px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                            {reregLoading===r.id ? t('處理中…') : t('重新報名比賽（免重填）')}
                          </button>
                        </div>
                      )}
                      {r.status === 'cancelled' && r.cancelReason !== 'payment_expired' && r.formRejected && (
                        <div style={{ marginTop:10, background:'#FCEBEB', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px' }}>
                          <div style={{ fontSize:12, color:'#A32D2D', fontWeight:600, textAlign:'left' }}>{t('⛔ 報名已被駁回')}</div>
                          <div style={{ fontSize:11, color:'#8B5A5A', textAlign:'left', marginTop:3 }}>{t('原因：')}{String(r.cancelReason||'').replace('管理員駁回：','') || t('請洽館方')}</div>
                        </div>
                      )}
                      {r.status === 'cancelled' && r.cancelReason !== 'payment_expired' && !r.formRejected && (
                        <div style={{ marginTop:8, fontSize:11, color:'#999', textAlign:'left' }}>
                          {t('已取消')}
                          {r.refundRequested && t('・退費申請中')}
                          {r.paymentStatus === 'refunded' && tt(`・已退費 NT$${r.refundAmount || 0}`, ` · Refunded NT$${r.refundAmount || 0}`, ` · 返金済み NT$${r.refundAmount || 0}`)}
                          {r.refundRequested && <div style={{ marginTop:3, color:'#A32D2D' }}>{t('退費將於比賽結束後一週內統一匯款至留存帳號')}</div>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* 線上付款 Modal（Phase 1：競賽報名）*/}
      {payFor && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:380, padding:20 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
              <div style={{ fontWeight:600, fontSize:15 }}>{t('完成繳費')}</div>
              <button onClick={()=>{ setPayFor(null); showMsg(t('報名已保留，可於「我的報名」完成繳費或改用匯款')); }} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
            </div>
            <PaymentFlow
              client={memberClient}
              orderType="competition"
              orderRef={{ registrationId: payFor.registrationId }}
              amount={payFor.fee}
              gymId={payFor.gymId}
              onPaid={()=>{ setPayFor(null); showMsg(t('繳費完成，報名已確認！')); load(); }}
              onCancel={()=>{ setPayFor(null); showMsg(t('報名已保留，可於「我的報名」完成繳費或改用匯款')); }}
            />
          </div>
        </div>
      )}

      {/* 報名 Modal */}
      {showModal && selectedComp && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', maxHeight:'92vh', display:'flex', flexDirection:'column' }}>
            {/* Header */}
            <div style={{ padding:'16px 20px 10px', borderBottom:'0.5px solid #F0E8E8', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4 }}>
                <div style={{ fontWeight:600, fontSize:15 }}>{selectedComp.name}</div>
                <button onClick={()=>setShowModal(false)} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
              </div>
              <div style={{ display:'flex', gap:4, marginBottom:6 }}>
                {STEPS.map((s,i)=>(
                  <div key={i} style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:3 }}>
                    <div style={{ width:'100%', height:5, borderRadius:3,
                      background: i+1 < step ? '#2D7D46' : i+1 === step ? '#8B1A1A' : '#E0D0D0' }}/>
                    <div style={{ fontSize:10, fontWeight: i+1===step?700:400,
                      color: i+1 < step ? '#2D7D46' : i+1 === step ? '#8B1A1A' : '#bbb' }}>
                      {i+1 < step ? '✓' : t(s)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ overflowY:'auto', flex:1, padding:'16px 20px' }}>

              {/* Step 1: 基本資料 */}
              {step===1 && (<>
                <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:14 }}>
                  <div style={{ fontSize:12, color:'#666' }}>{t('姓名：')}{member?.name}　{t('生日：')}{member?.birthday}</div>
                  {quoteLoading ? <div style={{ fontSize:12, color:'#999', marginTop:4 }}>{t('費用計算中…')}</div> : feeInfo && (
                  <div style={{ fontSize:13, color:'#8B1A1A', fontWeight:600, marginTop:4 }}>
                    {feeInfo.isEarlyBird ? t('🐦 早鳥優惠　') : ''}{feeInfo.teamApplied ? t('🧗 隊員優惠　') : ''}{feeInfo.partnerApplied ? t('🧗 友館折扣　') : ''}{useMakeup ? tt('報名費：NT$0（補課券抵費）', 'Fee: NT$0 (make-up credit)', '参加費：NT$0（補講チケット充当）') : <>{t('報名費：NT$')}{feeInfo.fee}</>}
                    {quote?.competitionType === 'tiered' ? ` （${quote.tierLabel || ''}${quote.partnerGymApplied ? '・待館方核對' : ''}）` : ''}
                    {quote?.competitionType === 'kids' ? tt(quote.isStudent ? '（進行中課程學員價）' : '（非學員價）', quote.isStudent ? ' (current course student rate)' : ' (non-student rate)', quote.isStudent ? '（開講中コース受講生料金）' : '（一般料金）') : ''}
                  </div>)}
                </div>
                {/* 為誰報名 */}
                {familyMembers.length > 0 && (
                  <div style={{ marginBottom:14 }}>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:8, fontWeight:500 }}>{t('為誰報名')}</label>
                    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                      {(() => { const selfReg = personRegistered(selectedComp.id, member?.id); return (
                      <button onClick={()=>{ if (!selfReg) setRegisterForId(null); }} disabled={selfReg}
                        style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${!registerForId?'#8B1A1A':'#E8D5D5'}`, background: selfReg?'#F5F5F5':(!registerForId?'#FBF5F5':'#fff'), color: selfReg?'#aaa':(!registerForId?'#8B1A1A':'#666'), fontSize:12, cursor:selfReg?'not-allowed':'pointer', fontWeight:!registerForId?600:400 }}>
                        👤 {member?.name}{t('（本人）')}{selfReg?t('・已報名'):''}
                      </button>
                      ); })()}
                      {familyMembers.map(c=>{ const reg = personRegistered(selectedComp.id, c.id); return (
                        <button key={c.id} onClick={()=>{ if (!reg) setRegisterForId(c.id); }} disabled={reg}
                          style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${registerForId===c.id?'#8B1A1A':'#E8D5D5'}`, background: reg?'#F5F5F5':(registerForId===c.id?'#FBF5F5':'#fff'), color: reg?'#aaa':(registerForId===c.id?'#8B1A1A':'#666'), fontSize:12, cursor:reg?'not-allowed':'pointer', fontWeight:registerForId===c.id?600:400 }}>
                          {c.gender==='male'?'👦':c.gender==='female'?'👧':'🧒'} {c.name}{reg?t('・已報名'):''}
                        </button>
                      ); })}
                    </div>
                    {registerForId && (
                      <div style={{ fontSize:11, color:'#8B1A1A', marginTop:6 }}>
                        {tt(`✦ 以下資料請填寫 ${familyMembers.find(c=>c.id===registerForId)?.name} 的個人資訊`, `✦ Please fill in the personal information for ${familyMembers.find(c=>c.id===registerForId)?.name}`, `✦ 以下は${familyMembers.find(c=>c.id===registerForId)?.name}様の個人情報をご記入ください`)}
                      </div>
                    )}
                  </div>
                )}
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6, fontWeight:500 }}>{t('報名組別 *')}</label>
                  <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                    {selectedComp.divisions.map(d=>(
                      <label key={d.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${divisionId===d.id?'#8B1A1A':'#E8D5D5'}`, background:divisionId===d.id?'#FBF5F5':'#fff', cursor:'pointer' }}>
                        <input type="radio" name="division" value={d.id} checked={divisionId===d.id} onChange={()=>setDivisionId(d.id)} style={{ accentColor:'#8B1A1A' }}/>
                        <span style={{ fontSize:13, fontWeight:divisionId===d.id?600:400 }}>{d.name}</span>
                        <span style={{ fontSize:11, marginLeft:'auto', color: (d.maxParticipants-(d.enrolledCount||0))>0 ? '#1B7A3D' : '#8B1A1A', fontWeight:600 }}>
                          {(d.maxParticipants-(d.enrolledCount||0))>0 ? tt(`剩 ${d.maxParticipants-(d.enrolledCount||0)} 位`, `${d.maxParticipants-(d.enrolledCount||0)} spot${(d.maxParticipants-(d.enrolledCount||0))===1?'':'s'} left`, `残り${d.maxParticipants-(d.enrolledCount||0)}枠`) : tt(`額滿${(d.waitlistCount||0)<(d.waitlistMax||0)?'・候補中':''}`, `Full${(d.waitlistCount||0)<(d.waitlistMax||0)?' · Waitlist open':''}`, `満員${(d.waitlistCount||0)<(d.waitlistMax||0)?'・キャンセル待ち受付中':''}`)}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <label style={{ display:'flex', alignItems:'center', gap:8, marginBottom:16, cursor:'pointer' }}>
                  <input type="checkbox" checked={isHonorary} onChange={e=>setIsHonorary(e.target.checked)} style={{ width:16, height:16, accentColor:'#8B1A1A' }}/>
                  <span style={{ fontSize:13, color:'#666' }}>{t('榮譽參賽（已於相近組別獲前三名，僅參賽不計名次）')}</span>
                </label>
                {/* 性別/生日/手機/Email（自動帶入會員資料，皆必填；會員資料缺漏在此補填） */}
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('性別 *')}</label>
                    <div style={{ display:'flex', gap:8 }}>
                      {[{k:'male',label:t('男')},{k:'female',label:t('女')}].map(g=>(
                        <button key={g.k} type="button" onClick={()=>setRegGender(g.k)}
                          style={{ flex:1, height:40, borderRadius:8, border:`1.5px solid ${regGender===g.k?'#8B1A1A':'#E8D5D5'}`, background:regGender===g.k?'#FBF5F5':'#fff', color:regGender===g.k?'#8B1A1A':'#666', fontSize:13, fontWeight:regGender===g.k?600:400, cursor:'pointer' }}>
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('生日 *')}</label>
                    <input type="date" value={regBirthday} onChange={e=>setRegBirthday(e.target.value)}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('手機 *')}</label>
                    <input value={regPhone} onChange={e=>setRegPhone(e.target.value)} inputMode="tel" placeholder="0912345678"
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('Email *')}</label>
                    <input value={regEmail} onChange={e=>setRegEmail(e.target.value)} inputMode="email" placeholder="name@example.com"
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                </div>
                {(selectedComp?.hasInsurance === false ? [] : [
                  { label:t('身分證 / 護照號碼 *（保險用）'), val:idNumber, set:setIdNumber, ph:tt('R123456789 / 外籍：國籍+護照號', 'R123456789 / Foreign nationals: nationality + passport no.', 'R123456789／外国籍：国籍＋パスポート番号') },
                ]).map(({label,val,set,ph})=>(
                  <div key={label} style={{ marginBottom:12 }}>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{label}</label>
                    <input value={val} onChange={e=>set(e.target.value)} placeholder={ph}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                ))}
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{tt('平常練習岩館 *', 'Usual practice gym *', 'いつも練習しているジム *')}</label>
                  <input value={practiceGym} onChange={e=>setPracticeGym(e.target.value)} placeholder={tt('例：新竹紅石／士林紅石', 'e.g. Redrock Hsinchu / Redrock Shilin', '例：紅石新竹／紅石士林')}
                    style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
                {(selectedComp?.customFields || []).map(cf => (
                  <div key={cf.key} style={{ marginBottom:12 }}>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{cf.label}{cf.required ? ' *' : ''}</label>
                    <input value={customValues[cf.key] || ''} onChange={e=>setCustomValues(v=>({ ...v, [cf.key]: e.target.value }))} placeholder={cf.placeholder || ''}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                ))}
                {selectedComp?.competitionType === 'kids' && makeupRights.length > 0 && (
                  <div style={{ marginBottom:12, background:'#FFF8E6', border:'1px solid #F0D9A8', borderRadius:10, padding:'10px 12px' }}>
                    <label style={{ display:'flex', alignItems:'flex-start', gap:8, fontSize:13, color:'#854F0B', cursor:'pointer', lineHeight:1.5 }}>
                      <input type="checkbox" checked={useMakeup} onChange={e=>setUseMakeup(e.target.checked)} style={{ marginTop:3 }}/>
                      <span>{tt(`使用 1 張補課券抵本次報名（免繳費）——目前有 ${makeupRights.length} 張可用`, `Use 1 make-up credit for this entry (no payment needed) — ${makeupRights.length} available`, `補講チケット1枚を参加費に充当（お支払い不要）— 利用可能 ${makeupRights.length} 枚`)}</span>
                    </label>
                    {useMakeup && makeupRights.length > 1 && (
                      <select value={makeupRightId} onChange={e=>setMakeupRightId(e.target.value)}
                        style={{ width:'100%', height:38, marginTop:8, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:12, background:'#fff', color:'#1a1a1a' }}>
                        {makeupRights.map(r => <option key={r.id} value={r.id}>{r.courseName || tt('補課券','Make-up credit','補講チケット')}{r.expiresAt ? ` ｜ ${tt('效期','Expires','期限')} ${String(r.expiresAt).slice(0,10)}` : ''}</option>)}
                      </select>
                    )}
                    {useMakeup && <div style={{ fontSize:11, color:'#A32D2D', marginTop:6, lineHeight:1.6 }}>{tt('提醒：若之後取消比賽報名，補課券會歸還；補課券用於比賽後，原課程的請假就無法再取消。', 'Note: cancelling this entry returns the credit; once a credit is used for the contest, the original leave cannot be cancelled.', '※ 参加を取り消すとチケットは戻ります。大会に使用したチケットの元の欠席は取り消せません。')}</div>}
                  </div>
                )}
                {/* 緊急聯絡人：姓名 / 關係 / 電話 三格（關係選填） */}
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('緊急聯絡人 *')}</label>
                  <div style={{ display:'flex', gap:8 }}>
                    <input value={emergencyContact} onChange={e=>setEmergencyContact(e.target.value)} placeholder={t('姓名')}
                      style={{ flex:'1.2 1 0', minWidth:0, height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                    <input value={emergencyRelation} onChange={e=>setEmergencyRelation(e.target.value)} placeholder={t('關係')}
                      style={{ flex:'1 1 0', minWidth:0, height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                    <input value={emergencyPhone} onChange={e=>setEmergencyPhone(e.target.value)} placeholder={t('電話')} inputMode="tel"
                      style={{ flex:'1.6 1 0', minWidth:0, height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('身高（公分，定線參考）')}</label>
                    <input type="number" value={height} onChange={e=>setHeight(e.target.value)} placeholder={tt('例：170', 'e.g. 170', '例：170')}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                  <div>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('臂展（公分，定線參考）')}</label>
                    <input type="number" value={armSpan} onChange={e=>setArmSpan(e.target.value)} placeholder={tt('例：175', 'e.g. 175', '例：175')}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  </div>
                </div>
                {selectedComp?.competitionType === 'tiered' && partnerGymList.length > 0 && (
                  <div style={{ marginTop:12 }}>
                    <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{tt('友館攀岩隊員（選填）', 'Partner-gym climbing team member (optional)', '提携ジムのクライミングチーム所属（任意）')}</label>
                    <select value={partnerGymId} onChange={e=>setPartnerGymId(e.target.value)}
                      style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}>
                      <option value=''>{t('不是友館攀岩隊員')}</option>
                      {partnerGymList.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                    <div style={{ fontSize:11, color:'#999', marginTop:5, lineHeight:1.6 }}>{tt('選擇後套用友館攀岩隊員價，報名後由館方依名單核對；未在名單內，館方會改回原價。', 'Selecting this applies the partner-gym team rate; the gym will verify against the roster and revert to the regular rate if you are not listed.', '選択すると提携ジムチーム料金が適用され、名簿で確認します。該当しない場合は通常料金に戻します。')}</div>
                  </div>
                )}
                <div style={{ marginTop:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('備註（選填）')}</label>
                  <textarea value={memberNote} onChange={e=>setMemberNote(e.target.value)} rows={2} placeholder={t('有需要告知館方的事項可填寫於此')}
                    style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a', resize:'vertical' }}/>
                </div>
              </>)}

              {/* Step 2: 付款資訊 */}
              {step===2 && (<>
                <div style={{ background:'#FBF5F5', borderRadius:8, padding:'12px 14px', marginBottom:14 }}>
                  {quoteLoading ? <div style={{ fontSize:12, color:'#999', marginBottom:4 }}>{t('費用計算中…')}</div> : (
                  <div style={{ fontSize:12, color:'#666', marginBottom:4 }}>{t('報名費：')}<strong style={{ color:'#8B1A1A', fontSize:15 }}>NT${feeInfo?.fee}</strong> {feeInfo?.isEarlyBird?t('（早鳥）'):''}{feeInfo?.teamApplied?t('（隊員優惠）'):''}{feeInfo?.partnerApplied?t('（友館折扣）'):''}</div>
                  )}
                  {/* 政策（2026-09-09）：轉帳逾期自動取消已停止（sweepExpiredCompetitionPayments
                      不再排程），改與臨櫃現金一致、一律由館方人工處理，不再宣稱「逾期自動取消」。*/}
                  {(() => { const N = selectedComp?.paymentDeadlineDays ?? 3; const dl = dayjs().add(N,'day').format('YYYY-MM-DD'); return (
                    <div style={{ fontSize:11, color:'#A32D2D', lineHeight:1.6 }}>
                      {tt(`⏰ 建議繳費時間：請於報名後 ${N} 日內（`, `⏰ Recommended payment time: please complete payment within ${N} days of registration (by `, `⏰ 推奨お支払い期限：登録から${N}日以内（`)}<strong>{dl}</strong>{tt('）前）完成繳費，以利館方儘快為您確認名額。', ') so the gym can confirm your spot as soon as possible.', 'まで）にお支払いいただくと、施設側で速やかに枠を確定できます。')}<br/>
                      · <strong>{t('銀行轉帳／臨櫃現金')}</strong>{t('：皆由館方人工核對確認，逾期不會自動取消報名。')}
                    </div>
                  ); })()}
                </div>
                <PaymentSection
                  value={paymentData}
                  methods={['cash','transfer']}
                  onChange={setPaymentData}
                  dateMin={dayjs().format('YYYY-MM-DD')}
                  dateMax={dayjs().add(3,'day').format('YYYY-MM-DD')}
                  bankInfo={bankInfoForGym(selectedComp?.gymId || 'gym-hsinchu')}
                />
              </>)}

              {/* Step 3: 同意書 */}
              {step===3 && (<>
                <div style={{ background:'#FBF5F5', borderRadius:8, padding:'12px 14px', marginBottom:14, fontSize:12, color:'#444', lineHeight:1.9, whiteSpace:'pre-wrap', textAlign:'left' }}>
                  <div style={{ fontWeight:600, fontSize:13, marginBottom:8 }}>{t('參賽同意書')}</div>
                  {selectedComp.waiverContent?.zh || tt(DEFAULT_COMP_WAIVER.zh, DEFAULT_COMP_WAIVER.en, DEFAULT_COMP_WAIVER.ja)}
                </div>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${agreedWaiver?'#2D7D46':'#E8D5D5'}`, background:agreedWaiver?'#E6F4EB':'#fff', cursor:'pointer', marginBottom:12 }}>
                  <input type="checkbox" checked={agreedWaiver} onChange={e=>setAgreedWaiver(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color:agreedWaiver?'#2D7D46':'#444' }}>{t('本人已詳細閱讀並同意上述參賽規定與風險安全聲明')}</span>
                </label>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${agreedPhoto?'#2D7D46':'#E8D5D5'}`, background:agreedPhoto?'#E6F4EB':'#fff', cursor:'pointer' }}>
                  <input type="checkbox" checked={agreedPhoto} onChange={e=>setAgreedPhoto(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color:agreedPhoto?'#2D7D46':'#444' }}>{t('本人同意比賽中的照片或影像可作為紅石攀岩館紀錄或宣傳使用')}</span>
                </label>
                {selectedComp.refundPolicies?.length > 0 && (
                  <div style={{ marginTop:14, background:'#FFF8E6', borderRadius:8, padding:'10px 12px', fontSize:12, color:'#8B6914' }}>
                    <div style={{ fontWeight:600, marginBottom:6 }}>{t('退費政策')}</div>
                    {selectedComp.refundPolicies.map((p,i)=>(
                      <div key={i}>• {tt(`${p.deadline}（含）以前取消：`, `Cancel on or before ${p.deadline}: `, `${p.deadline}（当日を含む）までのキャンセル：`)}{p.rule==='full_minus_admin'?tt(`全額退（扣行政費NT$${p.adminFee}）`,`Full refund (minus NT$${p.adminFee} admin fee)`,`全額返金（事務手数料NT$${p.adminFee}を差し引き）`):p.rule==='half_minus_admin'?tt(`50%退（扣行政費NT$${p.adminFee}）`,`50% refund (minus NT$${p.adminFee} admin fee)`,`50%返金（事務手数料NT$${p.adminFee}を差し引き）`):t('不退費')}</div>
                    ))}
                    <div style={{ marginTop:4, color:'#A07A1A' }}>• {tt('超過上述最後日期取消：不予退費','Cancel after the last date above: no refund','上記の最終日を過ぎてからのキャンセル：返金なし')}</div>
                  </div>
                )}
              </>)}

              {/* Step 4: 簽名 */}
              {step===4 && (<>
                <div style={{ marginBottom:16 }}>
                  <label style={{ fontSize:13, fontWeight:500, color:'#333', display:'block', marginBottom:8 }}>{t('本人簽名')}</label>
                  <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', overflow:'hidden' }}>
                    <SignaturePad ref={memberSigRef} height={200}/>
                  </div>
                  {selectedComp?.hasInsurance !== false && <InsuranceSigNote />}
                  <div style={{ display:'flex', gap:8, marginTop:6 }}>
                    <button type="button" onClick={()=>{ memberSigRef.current?.clear(); setMemberSig(null); }}
                      style={{ height:28, padding:'0 12px', borderRadius:6, background:'#FBF5F5', color:'#666', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer' }}>{t('清除重簽')}</button>
                    <button type="button" onClick={()=>{
                      if (memberSigRef.current?.isTooSimple()) { showMsg(t('簽名過於簡單，請以正楷書寫完整姓名'), 'red'); return; }
                      const d=memberSigRef.current?.toDataURL(); setMemberSig(d||null);
                    }} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#2D7D46', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('儲存簽名')}</button>
                  </div>
                  {memberSig && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>{t('✓ 已儲存簽名')}</div>}
                </div>
                {isMinor && (
                  <div style={{ marginTop:16 }}>
                    <div style={{ background:'#FFF8E6', borderRadius:8, padding:'8px 12px', marginBottom:10, fontSize:12, color:'#8B6914' }}>
                      {t('⚠ 未滿18歲選手需法定代理人同時簽名')}
                    </div>
                    <label style={{ fontSize:13, fontWeight:500, color:'#333', display:'block', marginBottom:8 }}>{t('法定代理人簽名')}</label>
                    <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', overflow:'hidden' }}>
                      <SignaturePad ref={guardianSigRef} height={200}/>
                    </div>
                    {selectedComp?.hasInsurance !== false && <InsuranceSigNote />}
                    <div style={{ display:'flex', gap:8, marginTop:6 }}>
                      <button type="button" onClick={()=>{ guardianSigRef.current?.clear(); setGuardianSig(null); }}
                        style={{ height:28, padding:'0 12px', borderRadius:6, background:'#FBF5F5', color:'#666', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer' }}>{t('清除重簽')}</button>
                      <button type="button" onClick={()=>{
                        if (guardianSigRef.current?.isTooSimple()) { showMsg(t('簽名過於簡單，請以正楷書寫完整姓名'), 'red'); return; }
                        const d=guardianSigRef.current?.toDataURL(); setGuardianSig(d||null);
                      }} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#2D7D46', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('儲存簽名')}</button>
                    </div>
                    {guardianSig && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>{t('✓ 法定代理人已儲存簽名')}</div>}
                  </div>
                )}
              </>)}

            </div>

            {/* Footer */}
            <div style={{ padding:'12px 20px', borderTop:'0.5px solid #F0E8E8', flexShrink:0, display:'flex', gap:8 }}>
              {step > 1 && (
                <button onClick={()=>setStep(s => (s === 3 && skipPayment) ? 1 : s - 1)}
                  style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('← 上一步')}</button>
              )}
              {step < STEPS.length ? (
                <button onClick={nextStep}
                  style={{ flex:2, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                  {t('下一步 →')}
                </button>
              ) : (
                <button onClick={handleSubmit} disabled={submitting || !memberSig || (isMinor && !guardianSig)}
                  style={{ flex:2, height:44, borderRadius:10, background:(!memberSig||(isMinor&&!guardianSig))?'#ccc':'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                  {submitting ? t('送出中...') : t('✓ 確認報名')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 取消報名 Modal */}
      {cancelModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', padding:24, maxHeight:'85vh', overflowY:'auto' }}>
            {(() => { const isPaid = cancelModal.paymentStatus === 'confirmed'; return (<>
            <div style={{ fontWeight:600, fontSize:16, marginBottom:4 }}>{isPaid ? t('取消報名・申請退費') : t('取消報名')}</div>
            <div style={{ fontSize:13, color:'#999', marginBottom:14 }}>{cancelModal.competitionName}</div>

            {/* 未繳費：純取消，無退費 */}
            {!isPaid && (
              <div style={{ background:'#F0EDED', borderRadius:10, padding:'12px 14px', marginBottom:14, fontSize:13, color:'#555' }}>
                {t('尚未繳費，取消報名後無需退費，名額將立即釋出。')}
              </div>
            )}

            {/* 已繳費：退費計算說明 */}
            {isPaid && (
            <div style={{ background:'#FFF8E6', borderRadius:10, padding:'12px 14px', marginBottom:14 }}>
              <div style={{ fontWeight:600, fontSize:13, marginBottom:8 }}>{t('💰 退費計算說明')}</div>
              {cancelModal.competitionName && (() => {
                const comp = competitions.find(c => c.id === cancelModal.competitionId);
                const policies = comp?.refundPolicies || [];
                const today = new Date().toISOString().slice(0,10);
                // 依今日日期試算可退金額（僅供參考；實際以館方核算為準）
                const fee = cancelModal.registrationFee || 0;
                const sorted = [...policies].sort((a,b)=>String(a.deadline).localeCompare(String(b.deadline)));
                const hit = sorted.find(p => today <= p.deadline);
                const estimate = !hit ? 0
                  : hit.rule === 'full_minus_admin' ? Math.max(0, fee - (hit.adminFee || 0))
                  : hit.rule === 'half_minus_admin' ? Math.max(0, Math.round(fee * 0.5) - (hit.adminFee || 0))
                  : 0;
                return policies.length > 0 ? (
                  <div>
                    {sorted.map((p,i) => (
                      <div key={i} style={{ fontSize:12, color:'#8B6914', marginBottom:4 }}>
                        • {tt(`${p.deadline}（含）以前取消：`, `Cancel on or before ${p.deadline}: `, `${p.deadline}（当日を含む）までのキャンセル：`)}{p.rule==='full_minus_admin'?tt(`全額退費（扣行政費 NT$${p.adminFee}）`,`Full refund (minus NT$${p.adminFee} admin fee)`,`全額返金（事務手数料NT$${p.adminFee}を差し引き）`):p.rule==='half_minus_admin'?tt(`50% 退費（扣行政費 NT$${p.adminFee}）`,`50% refund (minus NT$${p.adminFee} admin fee)`,`50%返金（事務手数料NT$${p.adminFee}を差し引き）`):t('不予退費')}
                      </div>
                    ))}
                    <div style={{ fontSize:12, color:'#8B6914', marginBottom:4 }}>• {tt(`${sorted[sorted.length-1]?.deadline} 之後取消：不予退費`, `Cancel after ${sorted[sorted.length-1]?.deadline}: no refund`, `${sorted[sorted.length-1]?.deadline}以降のキャンセル：返金なし`)}</div>
                    <div style={{ marginTop:8, padding:'8px 10px', background:'#fff', borderRadius:8, fontSize:13, fontWeight:700, color: estimate>0 ? '#2D7D46' : '#A32D2D' }}>
                      {tt(`依政策試算，今日取消可退 NT$${estimate.toLocaleString()}（報名費 NT$${fee.toLocaleString()}；實際以館方核算為準）`, `Based on the policy, cancelling today refunds NT$${estimate.toLocaleString()} (registration fee NT$${fee.toLocaleString()}; final amount subject to gym's calculation)`, `規定に基づく試算では、本日キャンセルすると NT$${estimate.toLocaleString()} が返金されます（参加費 NT$${fee.toLocaleString()}、実際の金額は施設の計算による）`)}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize:12, color:'#8B6914' }}>{t('請聯絡館方確認退費方式')}</div>
                );
              })()}
            </div>
            )}

            {/* 已繳費：退費帳號填寫（線上付款者免填，款項原路退回） */}
            {isPaid && cancelModal.paidOnline === true && (
              <div style={{ background:'#E8F5EC', borderRadius:10, padding:'12px 14px', marginBottom:14, fontSize:12.5, color:'#2D7D46', lineHeight:1.7 }}>
                {tt('此報名為線上付款，退費將由館方依退費政策核算後，原路退回您付款的帳戶，不需填寫銀行帳號。', 'You paid online, so any refund will be returned to your original payment method after the staff calculates it under the refund policy. No bank account is needed.', 'オンライン決済のため、返金は返金ポリシーに基づき算出のうえ、元のお支払い方法へ返金されます。銀行口座の入力は不要です。')}
              </div>
            )}
            {isPaid && cancelModal.paidOnline !== true && (
            <div style={{ background:'#FBF5F5', borderRadius:10, padding:'12px 14px', marginBottom:14 }}>
              <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>{t('🏦 退費匯款帳號（必填）')}</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:8 }}>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('銀行代碼 *')}</label>
                  <input value={refundBankCode} onChange={e=>setRefundBankCode(e.target.value)} placeholder={tt('如：812', 'e.g. 812', '例：812')}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('銀行名稱')}</label>
                  <input value={refundBankName} onChange={e=>setRefundBankName(e.target.value)} placeholder={tt('如：台新銀行', 'e.g. Taishin Bank', '例：台新銀行')}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
              </div>
              <div style={{ marginBottom:8 }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('帳號 *')}</label>
                <input value={refundAccount} onChange={e=>setRefundAccount(e.target.value)} placeholder={t('請填寫完整帳號')}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
              </div>
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('戶名')}</label>
                <input value={refundAccountName} onChange={e=>setRefundAccountName(e.target.value)} placeholder={t('請填寫帳戶戶名')}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
              </div>
              <div style={{ fontSize:11, color:'#A32D2D', marginTop:8 }}>{t('退費將於比賽結束後一週內統一匯款至此帳號')}</div>
            </div>
            )}
            </>); })()}

            <div style={{ marginBottom:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{t('取消原因（選填）')}</label>
              <textarea value={cancelReason} onChange={e=>setCancelReason(e.target.value)} rows={2}
                placeholder={t('請說明取消原因')}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
            </div>

            <div style={{ background:'#FCEBEB', borderRadius:8, padding:'8px 12px', marginBottom:16, fontSize:12, color:'#A32D2D' }}>
              {t('⚠ 取消後名額立即釋出，其他報名者可補位')}
            </div>

            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setCancelModal(null)}
                style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={handleCancel} disabled={cancelling}
                style={{ flex:2, height:44, borderRadius:10, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                {cancelling ? t('處理中...') : t('確認取消報名')}
              </button>
            </div>
          </div>
        </div>
      )}

      {guardianSignTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:230, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:20, width:'100%', maxWidth:400, maxHeight:'88vh', overflowY:'auto' }}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:4 }}>{t('✍️ 法定代理人簽署')}</div>
            <div style={{ fontSize:13, color:'#666', marginBottom:10 }}>{guardianSignTarget.competitionName}・{guardianSignTarget.memberName}</div>
            <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', fontSize:12, color:'#444', lineHeight:1.8, whiteSpace:'pre-wrap', textAlign:'left', marginBottom:12, maxHeight:180, overflowY:'auto' }}>
              {competitions.find(c=>c.id===guardianSignTarget.competitionId)?.waiverContent?.zh || t('參賽同意書內容請洽館方。')}
            </div>
            <div style={{ fontSize:12, color:'#666', marginBottom:6, textAlign:'left' }}>{t('本人作為法定代理人，已閱讀並同意上述內容，同意子女參加此項賽事。法定代理人簽名：')}</div>
            <SignaturePad ref={guardianSigRef} height={180}/>
            {competitions.find(c=>c.id===guardianSignTarget.competitionId)?.hasInsurance !== false && <InsuranceSigNote />}
            <div style={{ display:'flex', gap:8, marginTop:12 }}>
              <button onClick={()=>setGuardianSignTarget(null)}
                style={{ flex:1, height:40, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={async ()=>{
                const sig = guardianSigRef.current?.toDataURL();
                if (!sig || guardianSigRef.current?.isEmpty?.()) { showMsg(t('請先完成法定代理人簽名'),'red'); return; }
                if (guardianSigRef.current?.isTooSimple?.()) { showMsg(t('簽名過於簡單，請以正楷書寫完整姓名'),'red'); return; }
                try {
                  await memberClient.post(`/competitions/registrations/${guardianSignTarget.id}/guardian-sign`, { signatureData: sig, parentName: member?.name });
                  setGuardianSignTarget(null);
                  showMsg(t('簽署完成，報名已生效'));
                  load();
                } catch (e) { showMsg(e.response?.data?.message || t('簽署失敗'),'red'); }
              }}
                style={{ flex:2, height:40, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{t('確認簽署')}</button>
            </div>
          </div>
        </div>
      )}
      {checkinQr && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:230, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}
          onClick={() => setCheckinQr(null)}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:320, textAlign:'center' }} onClick={e=>e.stopPropagation()}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:4 }}>{t('🎫 比賽報到')}</div>
            <div style={{ fontSize:13, color:'#666', marginBottom:12 }}>{checkinQr.comp}・{checkinQr.division}</div>
            {checkinQr.checkedInAt
              ? <div style={{ background:'#E6F4EB', borderRadius:10, padding:'20px 12px', color:'#2D7D46', fontWeight:700, fontSize:15 }}>{t('✅ 已完成報到')}<div style={{ fontSize:11, fontWeight:400, marginTop:4 }}>{t('祝比賽順利！')}</div></div>
              : <>
                  <img src={checkinQr.dataUrl} alt={t('報到QR')} style={{ width:220, height:220 }}/>
                  <div style={{ fontSize:12, color:'#999', marginTop:8, lineHeight:1.7, textAlign:'left' }}>
                    {t('比賽日當天請出示此 QR 給工作人員掃描報到入場（報到不需墜落測驗）。')}
                  </div>
                </>}
            <button onClick={() => setCheckinQr(null)}
              style={{ marginTop:14, width:'100%', height:40, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>{t('關閉')}</button>
          </div>
        </div>
      )}
      {reupTarget && (
        <TransferReuploadModal target={reupTarget} memberName={member?.name}
          onClose={()=>setReupTarget(null)}
          onDone={()=>{ setReupTarget(null); showMsg(t('已重新送出，等待館方確認收款')); member?.id && getMemberRegistrations(member.id).then(r=>setMyRegistrations(r.data.registrations||[])).catch(()=>{}); }} />
      )}
      {/* 報名表被退回 → 修改報名資料後重送 */}
      {editTarget && (() => {
        const comp = competitions.find(c => c.id === editTarget.competitionId);
        const divisions = comp?.divisions || [];
        const set = (k, v) => setEditForm(f => ({ ...f, [k]: v }));
        const inp = { width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' };
        const lbl = { fontSize:11, color:'#666', display:'block', marginBottom:4 };
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:100, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', maxWidth:480, padding:20, maxHeight:'88vh', overflowY:'auto' }}>
            <div style={{ fontWeight:600, fontSize:15, marginBottom:2 }}>{t('修改報名資料')}</div>
            <div style={{ fontSize:12, color:'#666', marginBottom:4 }}>{editTarget.competitionName}</div>
            {editTarget.formReturnReason && (
              <div style={{ background:'#FFF8E6', borderRadius:8, padding:'8px 10px', fontSize:12, color:'#854F0B', marginBottom:12, textAlign:'left' }}>{t('退回原因：')}{editTarget.formReturnReason}</div>
            )}
            <div style={{ display:'grid', gap:10 }}>
              {divisions.length > 0 && (
                <div>
                  <label style={lbl}>{t('報名組別 *')}</label>
                  <select value={editForm.divisionId} onChange={e=>set('divisionId', e.target.value)} style={{ ...inp, appearance:'auto' }}>
                    {divisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                <div>
                  <label style={lbl}>{t('性別 *')}</label>
                  <select value={editForm.gender} onChange={e=>set('gender', e.target.value)} style={{ ...inp, appearance:'auto' }}>
                    <option value="">{t('請選擇')}</option><option value="male">{t('男')}</option><option value="female">{t('女')}</option>
                  </select>
                </div>
                <div>
                  <label style={lbl}>{t('生日 *')}</label>
                  <input type="date" value={editForm.birthday} onChange={e=>set('birthday', e.target.value)} style={inp}/>
                </div>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                <div><label style={lbl}>{t('手機 *')}</label><input value={editForm.phone} onChange={e=>set('phone', e.target.value)} style={inp}/></div>
                <div><label style={lbl}>{t('Email *')}</label><input value={editForm.email} onChange={e=>set('email', e.target.value)} style={inp}/></div>
              </div>
              {competitions.find(c => c.id === editTarget?.competitionId)?.hasInsurance !== false && <div><label style={lbl}>{t('身分證/護照號碼')}</label><input value={editForm.idNumber} onChange={e=>set('idNumber', e.target.value)} style={inp}/></div>}
              <div><label style={lbl}>{tt('平常練習岩館 *', 'Usual practice gym *', 'いつも練習しているジム *')}</label><input value={editForm.practiceGym || ''} onChange={e=>set('practiceGym', e.target.value)} style={inp}/></div>
              {(competitions.find(x => x.id === editTarget?.competitionId)?.customFields || []).map(cf => (
                <div key={cf.key}><label style={lbl}>{cf.label}{cf.required ? ' *' : ''}</label><input value={editForm.customFieldValues?.[cf.key] || ''} onChange={e=>set('customFieldValues', { ...(editForm.customFieldValues || {}), [cf.key]: e.target.value })} placeholder={cf.placeholder || ''} style={inp}/></div>
              ))}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
                <div><label style={lbl}>{t('緊急聯絡人 *')}</label><input value={editForm.emergencyContact} onChange={e=>set('emergencyContact', e.target.value)} style={inp}/></div>
                <div><label style={lbl}>{t('關係')}</label><input value={editForm.emergencyRelation} onChange={e=>set('emergencyRelation', e.target.value)} style={inp}/></div>
                <div><label style={lbl}>{t('電話 *')}</label><input value={editForm.emergencyPhone} onChange={e=>set('emergencyPhone', e.target.value)} style={inp}/></div>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                <div><label style={lbl}>{t('身高(cm)')}</label><input value={editForm.height} onChange={e=>set('height', e.target.value)} style={inp}/></div>
                <div><label style={lbl}>{t('臂展(cm)')}</label><input value={editForm.armSpan} onChange={e=>set('armSpan', e.target.value)} style={inp}/></div>
                <div style={{ gridColumn:'1/-1' }}><label style={lbl}>{t('備註')}</label><textarea value={editForm.memberNote||''} onChange={e=>set('memberNote', e.target.value)} rows={2} style={{ ...inp, height:'auto', padding:'8px 10px', resize:'vertical' }}/></div>
              </div>
              <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, color:'#444' }}>
                <input type="checkbox" checked={editForm.isHonorary} onChange={e=>set('isHonorary', e.target.checked)}/> {t('榮譽參賽（不列入排名）')}
              </label>
              {editForm._paid ? (
                <div style={{ marginTop:12, paddingTop:12, borderTop:'0.5px solid #F0E8E8', fontSize:12, color:'#999' }}>{t('此報名已確認收款，繳費資訊不可修改。')}</div>
              ) : (
                <div style={{ marginTop:12, paddingTop:12, borderTop:'0.5px solid #F0E8E8' }}>
                  <div style={{ fontSize:13, fontWeight:600, color:'#8B1A1A', marginBottom:10 }}>{t('繳費資訊')}</div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                    <div><label style={lbl}>{t('付款方式 *')}</label>
                      <select value={editForm.paymentMethod||'transfer'} onChange={e=>set('paymentMethod', e.target.value)} style={{ ...inp, appearance:'auto' }}>
                        <option value="transfer">{t('轉帳')}</option><option value="cash">{t('現金（臨櫃）')}</option>
                      </select></div>
                    <div><label style={lbl}>{editForm.paymentMethod==='cash'?t('繳款日期 *'):t('轉帳日期 *')}</label>
                      <input type="date" value={editForm.paymentDate||''} onChange={e=>set('paymentDate', e.target.value)} style={inp}/></div>
                    {editForm.paymentMethod==='transfer' && (<>
                      <div><label style={lbl}>{t('匯款帳號末五碼 *')}</label><input value={editForm.bankLastFive||''} maxLength={5} onChange={e=>set('bankLastFive', e.target.value.slice(0,5))} style={inp}/></div>
                      <div><label style={lbl}>{t('匯款銀行名稱')}</label><input value={editForm.bankName||''} onChange={e=>set('bankName', e.target.value)} style={inp}/></div>
                    </>)}
                  </div>
                </div>
              )}
            </div>
            {editErr && <div style={{ fontSize:12, color:'#A32D2D', marginTop:10 }}>{editErr}</div>}
            <div style={{ display:'flex', gap:8, marginTop:16 }}>
              <button onClick={()=>setEditTarget(null)} style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={submitEdit} disabled={editSaving} style={{ flex:2, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>{editSaving ? t('送出中…') : t('送出修改')}</button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* 重新填寫繳費資訊（繳費資訊被退回後補正）*/}
      {repayTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:20, width:'100%', maxWidth:380 }}>
            <div style={{ fontWeight:600, fontSize:15, marginBottom:4 }}>{repayTarget.paymentRejectReason ? t('重新填寫繳費資訊') : t('填寫轉帳資訊')}</div>
            <div style={{ fontSize:12, color:'#666', marginBottom:10 }}>{repayTarget.competitionName}・NT${repayTarget.registrationFee}</div>
            {repayTarget.paymentRejectReason && (
              <div style={{ background:'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:12, textAlign:'left' }}>
                {t('退回原因:')}{repayTarget.paymentRejectReason}
              </div>
            )}
            <PaymentSection
              value={repayData}
              methods={['cash','transfer']}
              onChange={setRepayData}
              dateMin={dayjs().format('YYYY-MM-DD')}
              dateMax={dayjs().add(3,'day').format('YYYY-MM-DD')}
              bankInfo={bankInfoForGym(competitions.find(c => c.id === repayTarget.competitionId)?.gymId || 'gym-hsinchu')}
            />
            {repayErr && <div style={{ fontSize:12, color:'#A32D2D', marginBottom:10 }}>{repayErr}</div>}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setRepayTarget(null)} style={{ flex:1, height:42, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={submitRepay} disabled={repaySaving}
                style={{ flex:2, height:42, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                {repaySaving ? t('送出中…') : t('送出')}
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
