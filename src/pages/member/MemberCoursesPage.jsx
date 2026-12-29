import { useState, useEffect, useRef } from 'react';
import ErrorAlertModal from '../../components/ErrorAlertModal';
import MemberLogoutButton from '../../components/MemberLogoutButton';
import MemberBottomNav from '../../components/MemberBottomNav';
import { t, tt, isEn, getMemberLang } from '../../utils/memberI18n';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMember } from '../../store/memberStore.jsx';
import { memberClient } from '../../api/client';
import { requestCourseRefund, requestCoursePause, requestCourseTransfer, getCourseAdjustmentReasons } from '../../api/courseAdjustments';
import TransferReuploadModal from '../../components/TransferReuploadModal';
import { prepareProofFile, PROOF_MAX_FILES } from '../../utils/proofFiles';
import MemberLevelsCard from '../../components/MemberLevelsCard';

// ── 課程規則共用元件（報名步驟3「規則確認」與 我的課程「📋 課程規則」modal 共用；改這裡兩邊連動）──
const RULE_BOX_STYLE = { background:'#FBF5F5', borderRadius:8, padding:'12px 14px', fontSize:12, color:'#444', lineHeight:1.8, marginBottom:10, textAlign:'left' };
function LeaveMakeupRulesBox({ course }) {
  const _n = course?.ruleMaxLeaves ?? 2;
  const _h = course?.ruleLeaveDeadlineHours ?? 2;
  const _d = course?.ruleMakeupDeadlineDays ?? 60;
  const _x = tt(`${_d} 天`, `${_d} days`, `${_d}日`); // 一律顯示天數（30 天≠1 個月，曆月換算有歧義）
  return (
    <div style={RULE_BOX_STYLE}>
      <strong>{t('1. 請假次數限制')}</strong><br/>
      {tt('・每期課程最多可請假 ', '・You may take up to ', '・各期最大')}<strong>{_n}</strong>{tt(' 次，超過次數則不予補課。', ' leave(s) per term; makeup classes will not be granted beyond this limit.', '回まで欠席できます。上限を超えた分は補講の対象外となります。')}<br/>
      {t('・若遇特殊狀況（如受傷等不可抗因素），得另行申請展延。')}<br/>
      {t('・若為中途插班，可請假補課次數則另行計算。')}<br/>
      <strong>{t('2. 請假時限')}</strong><br/>
      {tt('・請假最晚須於課前 ', '・Leave requests must be submitted at least ', '・欠席の連絡は授業開始の')}<strong>{_h}</strong>{tt(' 小時送出請假申請，否則視為自行放棄，不予補課。', ' hours before class, otherwise it will be treated as a forfeited session with no makeup class.', '時間前までにお願いします。それ以降は自己都合による欠席とみなされ、補講の対象外となります。')}<br/>
      <strong>{t('3. 取消請假規則')}</strong><br/>
      {t('・取消已送出的請假，可補課次數將重新計算。')}<br/>
      {t('・若取消請假的該堂課名額已額滿（如已安排他人補課或試上），則無法取消請假。')}<br/>
      {t('・注意：取消請假時，請先取消已預約的補課。')}<br/>
      <strong>{t('4. 補課安排與時限')}</strong><br/>
      {t('・補課可安排至其他梯次，需自行提出申請。')}<br/>
      {tt('・補課請於課程結束後 ', '・Makeup classes must be completed within ', '・補講は授業終了後')}<strong>{_x}</strong>{tt(' 內完成，逾期視同放棄。', ' of the course ending, otherwise the right will be forfeited.', '以内に完了してください。期限を過ぎた場合は権利を放棄したものとみなされます。')}
    </div>
  );
}
function ExtensionRefundApplicationBox() {
  return (
    <div style={RULE_BOX_STYLE}>
      {t('若遇以下事項可辦理展延或退費，須事先提出相關文件證明/釋明下列事由之一者：')}<br/>
      {t('1. 出國逾一個月。')}<br/>
      {t('2. 受傷、疾病或身體不適致不宜運動。')}<br/>
      {t('3. 懷孕、育嬰、侍親之需要。')}<br/>
      {t('4. 服兵役致難以履約。')}<br/>
      {t('5. 職務異動或遷居致難以履約。')}<br/>
      {t('6. 其他事由致難以履約。')}
    </div>
  );
}
// 工作坊退費比例級距預設值（僅供未自訂梯次顯示用；與後端 courseService.DEFAULT_WORKSHOP_REFUND_TIERS 同步維護）
const DEFAULT_WORKSHOP_REFUND_TIERS = [
  { daysBefore: 7, rate: 1.0 },
  { daysBefore: 3, rate: 0.5 },
  { daysBefore: 1, rate: 0.2 },
];
function RefundRulesBox({ course }) {
  // 工作坊：整筆退課，依「距開課天數」分級比例退費（與週課的剩餘堂數公式完全不同）
  if (course?.type === 'workshop') {
    const tiers = (Array.isArray(course?.refundTiers) && course.refundTiers.length ? course.refundTiers : DEFAULT_WORKSHOP_REFUND_TIERS)
      .slice().sort((a, b) => b.daysBefore - a.daysBefore);
    return (
      <div style={RULE_BOX_STYLE}>
        <strong>{t('1. 退費方式')}</strong><br/>
        {tt('・工作坊為', '・Workshops use ', '・ワークショップは')}<strong>{tt('整筆退課', 'full-registration refunds', '全額返金')}</strong>{tt('（無法只取消其中一堂，一經申請即取消整個報名）。', ' (individual sessions cannot be cancelled separately; requesting a refund cancels the entire registration).', '方式です（一部のみのキャンセルはできません。申請すると登録全体が取り消されます）。')}<br/>
        {t('・依申請當下「距開課天數」決定退費比例，比例 × 已繳費用即為建議退費金額。')}<br/>
        {t('・未透過系統收費之工作坊（費用另計，如直接支付予講師）無退費金額。')}<br/>
        <strong>{t('2. 退費比例級距')}</strong><br/>
        {tiers.map((tier, i) => (<span key={i}>{tt('・距開課 ', '・', '・開講')}<strong>{tier.daysBefore}</strong>{tt(' 天以上：退 ', ' or more days before: refund ', '日以上前：返金')}<strong>{Math.round(tier.rate * 100)}%</strong><br/></span>))}
        {t('・未達最低級距天數（含開課當天或之後）：不予退費')}
      </div>
    );
  }
  const _r = Math.round(((course?.refundFeeRate ?? 0.2)) * 100);
  const _p = Math.round(((course?.refundPreStartFeeRate ?? 0)) * 100);
  const _exFee = Math.round(6000 * _r / 100);
  return (
    <div style={RULE_BOX_STYLE}>
      <strong>{t('1. 退費金額計算公式')}</strong><br/>
      {tt('・退費金額＝', '・Refund amount = ', '・返金額＝')}<strong>{tt('剩餘堂數價金 − 手續費', 'remaining session value − handling fee', '残り回数分の金額 − 手数料')}</strong><br/>
      {t('・每堂單價：課程費用 ÷ 總堂數')}<br/>
      {t('・剩餘堂數：總堂數 − 已開課堂數（不論學員實際有無出席或請假，皆以已開課天數計算）。')}<br/>
      <strong>{t('2. 手續費比例')}</strong><br/>
      {tt('・開課前申請退費：收取總課程費用之 ', '・Refund requested before the course starts: ', '・開講前の返金申請：総費用の')}<strong>{_p}%</strong>{tt('。', ' of the total course fee is charged.', 'を手数料として差し引きます。')}<br/>
      {tt('・開課後申請退費：收取剩餘堂數價金之 ', '・Refund requested after the course starts: ', '・開講後の返金申請：残り回数分の金額の')}<strong>{_r}%</strong>{tt('。', ' of the remaining session value is charged.', 'を手数料として差し引きます。')}<br/>
      <strong>{t('3. 試算範例（以 8 堂 8,000 元計算）')}</strong><br/>
      {t('・報名 8 堂課共 8,000 元（每堂單價 1,000 元），已開課 2 堂後申請退費。')}<br/>
      {t('・剩餘堂數價金：6 堂 × 1,000 元 = 6,000 元')}<br/>
      {tt(`・手續費（開課後 ${_r}%）：6,000 元 × ${_r}% = ${_exFee.toLocaleString()} 元`, `・Handling fee (${_r}% after start): NT$6,000 × ${_r}% = NT$${_exFee.toLocaleString()}`, `・手数料（開講後${_r}%）：6,000元 × ${_r}% = ${_exFee.toLocaleString()}元`)}<br/>
      {tt(`・實際退還金額：6,000 元 − ${_exFee.toLocaleString()} 元 = ${(6000 - _exFee).toLocaleString()} 元`, `・Actual refund: NT$6,000 − NT$${_exFee.toLocaleString()} = NT$${(6000 - _exFee).toLocaleString()}`, `・実際の返金額：6,000元 − ${_exFee.toLocaleString()}元 = ${(6000 - _exFee).toLocaleString()}元`)}
    </div>
  );
}
import SignaturePad from '../../components/SignaturePad.jsx';
import dayjs from 'dayjs';
import { isUnder4, ageOf } from '../../utils/age';
import { gymPrefix } from '../../utils/gymLabel';
import { courseColor } from '../../utils/courseColor';
import PaymentSection, { isTransferInfoComplete } from '../../components/PaymentSection';
import PaymentFlow from '../../components/PaymentFlow';
import { useOnlineFlowEnabled } from '../../utils/paymentMethods';
import PaymentPlanChoice from '../../components/PaymentPlanChoice';
import { GymContractInfoBox, ContractTermsSections } from '../../components/ContractTermsSections.jsx';
import { WEEKDAYS } from '../../utils/weekdays';
import { wdShort, wdList } from '../../utils/weekdaysI18n';
import { tc } from '../../utils/courseNameI18n';

// 課程服務同意書完整條款（報名步驟「合約條款」專用，僅週課出現）——條款文字改由設定頁提供
// （GET /settings/contract-terms/member，見 loadContractTerms），與後端產生 PDF 時讀的是同一份
// 資料來源，兩者自動同步；此處只負責把課程本身的動態值（退費費率）代入樣板變數。
function FullContractTermsBox({ course, text }) {
  const postRate = Math.round(((course?.refundFeeRate ?? 0.2)) * 100);
  const preRate = Math.round(((course?.refundPreStartFeeRate ?? 0)) * 100);
  return <ContractTermsSections text={text} vars={{ postStartFeeRate: postRate, preStartFeeRate: preRate, transferFee: 600 }} />;
}

// 從日期算單一星期幾，供「（週四）」這類括號附註使用
const wdOf = (dateLike) => wdShort(dayjs(dateLike).day());

// 運動按摩：費用直接交給按摩師，館方不代收（2026-11-09）——報名時不選付款方式、不上傳匯款資料
const isMassageName = (n) => /運動按摩/.test(String(n || ''));

export default function MemberCoursesPage() {
  const { member } = useMember();
  const navigate = useNavigate();
  const location = useLocation();
  const onlinePayEnabled = useOnlineFlowEnabled('course');

  // ?tab=trial 深連結（供首頁「近一週提醒」試上卡片導向；其餘情況維持預設『我的課程』不受影響）
  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') === 'trial' ? 'trial' : 'my'); // browse | trial | my | calendar
  const [courses, setCourses] = useState([]);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null); // 兩層式：先選類別（同課多梯次）再選梯次
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false); // 場次載入中→插班費用尚未算好，先鎖住報名鈕避免溢繳
  const [quote, setQuote] = useState(null);          // 後端權威報價（插班×續報/舊生×隊員折）＝實收
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState(null); // 報價失敗原因——與 quoteLoading 分開，避免「失敗」跟「還在算」都顯示同一句「費用計算中…」讓人以為卡住
  const [quoteRetryKey, setQuoteRetryKey] = useState(0); // 點「重新整理」時 +1，觸發下方 effect 重新請求
  const [myEnrollments, setMyEnrollments] = useState([]);
  const [myMakeups, setMyMakeups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgType, setMsgType] = useState('ok');
  const [enrollSuccess, setEnrollSuccess] = useState(false); // 報名成功確認彈窗
  const [enrollWaitlisted, setEnrollWaitlisted] = useState(false); // 該次報名是否為候補
  const [cancelWaitlistTarget, setCancelWaitlistTarget] = useState(null); // 取消候補確認對象
  const [cancelWorkshopTarget, setCancelWorkshopTarget] = useState(null); // 取消工作坊報名確認對象（尚未付款）
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollSession, setEnrollSession] = useState(null);
  const [payFor, setPayFor] = useState(null); // { enrollmentId, fee, gymId }
  const [enrollStep, setEnrollStep] = useState(1); // 1=基本資料 2=付款 3=規則確認 4=肖像授權
  // 課程報名付款預設轉帳（櫃檯人力成本較低）；若該課程覆寫允許方式（如運動按摩只現金）且不含轉帳，
  // 才退回該課程允許清單的第一個選項——避免預設值落在畫面上根本沒顯示的按鈕，導致送出卡在「請填寫
  // 匯款帳號末五碼」卻看不到任何轉帳欄位的死路（PaymentSection 對 methods 之外的 value.method 沒有
  // 自動修正）。與 PaymentSection 的 methods prop 用同一套 fallback（['cash','transfer']），勿分開改。
  const defaultCoursePaymentMethod = (course) => {
    const allowed = course?.paymentMethods?.length ? course.paymentMethods : ['cash', 'transfer'];
    return allowed.includes('transfer') ? 'transfer' : (allowed[0] || 'cash');
  };
  const [paymentMethod, setPaymentMethod] = useState('transfer');
  const [enrollPlan, setEnrollPlan] = useState('full');   // full | installment（課程有開分期時可選）
  const [paymentData, setPaymentData] = useState({ method:'transfer', paymentDate:'', bankLastFive:'' });
  const [paymentDate, setPaymentDate] = useState('');
  const [bankLastFive, setBankLastFive] = useState('');
  const [healthNote, setHealthNote] = useState('');
  const [referralSources, setReferralSources] = useState([]); // 如何得知本課程（可複選）
  const [confirmedLeavePolicy, setConfirmedLeavePolicy] = useState(false);
  const [confirmedExtensionPolicy, setConfirmedExtensionPolicy] = useState(false);
  const [confirmedRefundPolicy, setConfirmedRefundPolicy] = useState(false);
  const [confirmedContractTerms, setConfirmedContractTerms] = useState(false); // 合約完整條款（僅週課步驟出現）
  const [portraitSig, setPortraitSig] = useState(null);
  const [guardianSig, setGuardianSig] = useState(null);
  const [massageGender, setMassageGender] = useState('');   // 客製報名：性別
  const [massageAge, setMassageAge] = useState('');         // 客製報名：年齡
  const [massageNote, setMassageNote] = useState('');       // 客製報名：自訂必填備註（如想特別處理的部位）
  const [leaveReason, setLeaveReason] = useState('');
  const [bankAccounts, setBankAccounts] = useState({});
  const [gymContracts, setGymContracts] = useState({}); // 場館合約基本資料（依 gymId），供報名步驟「合約條款」顯示
  const [contractTerms, setContractTerms] = useState({ course: '' }); // 合約條款文字（二館共用，設定頁可編輯）
  const [screenshot, setScreenshot] = useState(null);
  const [uploadDone, setUploadDone] = useState(false);
  const [makeupRights, setMakeupRights] = useState([]);
  const [showMakeupModal, setShowMakeupModal] = useState(false);
  const [selectedMakeup, setSelectedMakeup] = useState(null);
  const [makeupSessions, setMakeupSessions] = useState([]);
  const [kidsComps, setKidsComps] = useState([]); // 補課選單可選的兒童賽（開放報名中，補課券抵費）
  const [makeupLoading, setMakeupLoading] = useState(false);
  const [makeupError, setMakeupError] = useState(null);
  const [leavingId, setLeavingId] = useState(null);
  const [overLimitConfirm, setOverLimitConfirm] = useState(null); // 超過補課上限請假提醒：{ enrollmentId, memberId }
  const [cancelLeaveTarget, setCancelLeaveTarget] = useState(null); // 取消請假確認：{ enrollmentId, memberId, dateLabel }
  const [cancelLeavePre, setCancelLeavePre] = useState(null); // 銷假預檢結果（null=載入中）
  const [cancelLeavePreN, setCancelLeavePreN] = useState(0); // 預檢重跑觸發（modal 內取消補課後 +1）
  const [inlineMkCancel, setInlineMkCancel] = useState(''); // 就地取消補課中的 enrollmentId
  const [rulesModal, setRulesModal] = useState(null); // 我的課程「課程規則」modal：{ course, courseName }
  const [cancelMakeupTarget, setCancelMakeupTarget] = useState(null); // 取消補課確認：{ enrollmentId, memberId, dateLabel }
  const [expandedCourseId, setExpandedCourseId] = useState(null);
  const [adjustModal, setAdjustModal] = useState(null); // { type:'refund'|'pause', enrollmentId, courseName }
  // 審核中的退費/暫停申請：key=`${courseId}__${memberId}` → 'refund'|'pause'（載入時從後端回填，跨重整持續）
  const [pendingAdjust, setPendingAdjust] = useState(new Map());
  const adjKey = (courseId, memberId) => `${courseId}__${memberId}`;
  const [adjustReason, setAdjustReason] = useState('');
  const [proofFiles, setProofFiles] = useState([]);   // 暫停／退費申請的證明文件（必填）
  const [proofBusy, setProofBusy] = useState(false);
  const [adjustPreview, setAdjustPreview] = useState(null); // 系統試算：{loading}|{error}|{data}（暫停堂數／退費金額）
  useEffect(() => {
    if (!adjustModal || (adjustModal.type !== 'refund' && adjustModal.type !== 'pause')) { setAdjustPreview(null); return; }
    let alive = true;
    setAdjustPreview({ loading: true });
    const fn = adjustModal.type === 'refund' ? requestCourseRefund : requestCoursePause;
    fn(adjustModal.enrollmentId, { preview: true, reasonKey: 'other', memberId: adjustModal.memberId })
      .then(r => { if (alive) setAdjustPreview({ data: r.data }); })
      .catch(e => { if (alive) setAdjustPreview({ error: e.response?.data?.message || t('試算失敗，仍可送出申請，由館方計算') }); });
    return () => { alive = false; };
  }, [adjustModal?.enrollmentId, adjustModal?.memberId, adjustModal?.type]);
  const addProofFiles = async (fileList) => {
    const files = Array.from(fileList || []); if (!files.length) return;
    setProofBusy(true);
    let next = [...proofFiles];
    for (const f of files) {
      if (next.length >= PROOF_MAX_FILES) { showMsg(tt(`證明文件最多 ${PROOF_MAX_FILES} 份`, `Up to ${PROOF_MAX_FILES} files`, `証明書類は最大${PROOF_MAX_FILES}件です`), 'red'); break; }
      const r = await prepareProofFile(f);
      if (r.error === 'type') { showMsg(t('證明文件僅限圖片或 PDF'), 'red'); continue; }
      if (r.error === 'size') { showMsg(t('PDF 請小於 1.5MB，或改拍照上傳'), 'red'); continue; }
      if (r.error) { showMsg(t('讀取檔案失敗，請重試'), 'red'); continue; }
      next.push(r.file);
    }
    setProofFiles(next); setProofBusy(false);
  };
  const [adjustLoading, setAdjustLoading] = useState(false);
  // 退費/暫停/轉讓理由（2026-09-07 改結構化，同定期票 REQUEST_REASONS 六項共用清單）
  const [adjustReasons, setAdjustReasons] = useState([]);
  const [adjustReasonKey, setAdjustReasonKey] = useState('');
  useEffect(() => { getCourseAdjustmentReasons().then(r => setAdjustReasons(r.data.reasons || [])).catch(() => {}); }, []);
  // 轉讓：接收對象電話查詢（同一套 /ticket-transfers/recipients，比照定期票轉讓）
  const [transferPhone, setTransferPhone] = useState('');
  const [transferRecipients, setTransferRecipients] = useState([]);
  const [transferPickId, setTransferPickId] = useState('');
  useEffect(() => {
    if (adjustModal?.type !== 'transfer') return;
    const phone = transferPhone.trim();
    if (phone.length < 7) { setTransferRecipients([]); setTransferPickId(''); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await memberClient.get('/ticket-transfers/recipients', { params: { phone } });
        if (cancelled) return;
        const list = (res.data.recipients || []).filter(r => r.id !== adjustModal?.memberId);
        setTransferRecipients(list);
        setTransferPickId(list.length ? list[0].id : '');
      } catch { if (!cancelled) { setTransferRecipients([]); setTransferPickId(''); } }
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [transferPhone, adjustModal?.type, adjustModal?.memberId]);
  // 退費指定帳戶（2026-08-24 新增，比照比賽退費）：可能與當初付款帳戶不同，獨立收集
  const [refundBankCode, setRefundBankCode] = useState('');
  const [refundBankName, setRefundBankName] = useState('');
  const [refundAccount, setRefundAccount] = useState('');
  const [refundAccountName, setRefundAccountName] = useState('');
  const [enrollForMemberId, setEnrollForMemberId] = useState(null); // null = 本人
  // 工作坊友館隊員價（選填，僅工作坊、非隊員身分時顯示；比照比賽報名同一套友館清單，擇一不疊加隊員價）
  const [enrollPartnerGymId, setEnrollPartnerGymId] = useState('');
  const [partnerGymList, setPartnerGymList] = useState([]);
  useEffect(() => { memberClient.get('/settings/partner-gyms').then(r => setPartnerGymList(r.data.gyms || [])).catch(() => {}); }, []);
  // 運動按摩：已送出某年度（如 2027）攀岩隊申請（含待確認收款）的會員，該年度場次視同隊員（可在隊員專屬期報名、用隊員價；
  // 與後端 enrollCourse 判斷一致，實際以後端為準）。只記年度清單，載入失敗就維持原本 member.isTeamMember 判斷。
  const [myTeamYears, setMyTeamYears] = useState([]);
  useEffect(() => { memberClient.get('/team/my').then(r => setMyTeamYears((r.data.records || []).filter(x => ['active', 'pending'].includes(x.status)).map(x => String(x.year)))).catch(() => {}); }, []);
  const teamFor = (course, dateStr) => !!member?.isTeamMember
    || (/運動按摩/.test(String(course?.name || '')) && myTeamYears.includes(String(dateStr || course?.startDate || '').slice(0, 4)));
  // 工作坊三級收費（隊員／一般／友館）擇一——隊員身分優先於友館選擇（與後端 enrollCourse 判斷一致，僅供前端預覽，
  // 實際收費以後端權威計算為準）；只有選了友館清單中的一間、且該工作坊有開放友館價時才生效。
  const workshopEffectiveFee = () => {
    const base = enrollSession?.fee ?? selectedCourse?.price;
    if (!teamFor(selectedCourse, enrollSession?.date) && enrollPartnerGymId && selectedCourse?.partnerGymPrice != null) return selectedCourse.partnerGymPrice;
    return base;
  };
  const [familyMembers, setFamilyMembers] = useState([]);
  const [reuploadTarget, setReuploadTarget] = useState(null); // 重新上傳轉帳：{ enrollmentId, courseName, amount, memberId, gymId }
  const [reuploadData, setReuploadData] = useState({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' });
  const [reuploadFile, setReuploadFile] = useState(null);
  const [reuploadLoading, setReuploadLoading] = useState(false);

  const courseSigRef = useRef(null);
  const courseGuardianSigRef = useRef(null);

  const resetRefundAccountFields = () => {
    setRefundBankCode(''); setRefundBankName(''); setRefundAccount(''); setRefundAccountName('');
  };

  const resetAdjustFields = () => {
    setAdjustReasonKey(''); setAdjustReason(''); setProofFiles([]);
    setTransferPhone(''); setTransferRecipients([]); setTransferPickId('');
    resetRefundAccountFields();
  };

  const handleAdjustSubmit = async () => {
    if (!adjustReasonKey) { showMsg(t('請選擇事由'), 'red'); return; }
    if (adjustModal.type === 'transfer' && !transferPickId) { showMsg(t('請輸入接收對象電話並選定'), 'red'); return; }
    if ((adjustModal.type === 'refund' || adjustModal.type === 'pause') && proofFiles.length === 0) { showMsg(t('請上傳證明文件（必填）'), 'red'); return; }
    // 已付費的退費申請，前端先擋（後端仍為權威——若判定與此處猜測不同，見下方 catch 對 MISSING_REFUND_ACCOUNT 的處理）
    if (adjustModal.type === 'refund' && adjustModal.paid && !adjustModal.paidOnline && (!refundBankCode.trim() || !refundAccount.trim())) {
      showMsg(t('請填寫退款銀行代碼與帳號'), 'red'); return;
    }
    setAdjustLoading(true);
    try {
      const reasonPayload = { reasonKey: adjustReasonKey, reasonDetail: adjustReason.trim(), memberId: adjustModal.memberId };
      if (adjustModal.type === 'refund' || adjustModal.type === 'pause') reasonPayload.proofFiles = proofFiles;
      if (adjustModal.type === 'refund') {
        const res = await requestCourseRefund(adjustModal.enrollmentId, {
          ...reasonPayload,
          ...(refundBankCode.trim() || refundAccount.trim() ? { refundBankCode, refundBankName, refundAccount, refundAccountName } : {}),
        });
        showMsg(tt(`退費申請已送出（建議退款 NT$${res.data.suggestedRefund}），等待管理員審核`, `Refund request submitted (suggested refund NT$${res.data.suggestedRefund}) — pending admin review`, `返金申請を送信しました（推奨返金額 NT$${res.data.suggestedRefund}）。管理者の審査をお待ちください`));
      } else if (adjustModal.type === 'transfer') {
        await requestCourseTransfer(adjustModal.enrollmentId, { ...reasonPayload, transferToMemberId: transferPickId });
        showMsg(t('轉讓申請已送出，等待管理員審核'));
      } else {
        await requestCoursePause(adjustModal.enrollmentId, reasonPayload);
        showMsg(t('暫停申請已送出，等待管理員審核'));
      }
      // 記錄已申請，禁止重複申請（key 含報名對象，家長/子女分開）
      setPendingAdjust(prev => new Map(prev).set(adjKey(adjustModal.enrollmentId, adjustModal.memberId), adjustModal.type));
      setAdjustModal(null);
      resetAdjustFields();
      loadMyEnrollments(); // 退費凍結旗標已寫入 → 重載讓請假/補課等 UI 即時隱藏
    } catch (err) {
      showMsg(err.response?.data?.message || t('申請失敗'), 'red');
      // 前端猜測「未付費」但後端判定實際已付費（MISSING_REFUND_ACCOUNT）：保留 modal 讓會員補填帳戶再送出，
      // 不清空原因，避免打回重打；其餘錯誤維持原行為（關閉 modal，避免卡住）
      if (err.response?.data?.error !== 'MISSING_REFUND_ACCOUNT') {
        setAdjustModal(null);
        resetAdjustFields();
      } else if (adjustModal) {
        setAdjustModal({ ...adjustModal, paid: true }); // 更正猜測，讓帳戶欄位改為必填顯示
      }
    } finally { setAdjustLoading(false); }
  };
  const [calendarMonth, setCalendarMonth] = useState(dayjs().format('YYYY-MM'));
  const [calendarSessions, setCalendarSessions] = useState([]);
  const [calendarExperiences, setCalendarExperiences] = useState([]);
  const [calendarCompetitions, setCalendarCompetitions] = useState([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(null);
  const [calendarExpandedCourseId, setCalendarExpandedCourseId] = useState(null);

  const gymId = member?.defaultGymId || 'gym-hsinchu';
  const [browseGymId, setBrowseGymId] = useState(''); // '' = 全部館別
  // ── 試上（課程總覽 → 試上分頁；階層 館別→班別→梯次→場次；只列報名日 2 週內開放試上場次）──
  const [trialSessions, setTrialSessions] = useState([]);
  const [trialGymId, setTrialGymId] = useState('');
  const [trialCategory, setTrialCategory] = useState(null);   // 選定班別 categoryName
  const [trialCourseId, setTrialCourseId] = useState(null);   // 選定梯次 courseId
  const [trialModal, setTrialModal] = useState(null);         // 選中的可試上場次
  const [trialConsent, setTrialConsent] = useState(false);
  const [trialFor, setTrialFor] = useState('self');
  const [trialPay, setTrialPay] = useState({ method:'transfer', paymentDate:'', bankLastFive:'' });
  const [trialSubmitting, setTrialSubmitting] = useState(false);
  const [trialBankInfo, setTrialBankInfo] = useState(null);   // /experience-bookings/settings bankInfo
  const [trialRefundFee, setTrialRefundFee] = useState(100);  // 試上取消手續費（/experience-bookings/settings refundHandlingFee）
  // 已預約試上（2026-09-07 起：原本顯示在 MemberExperiencePage.jsx「體驗預約→我的預約」，改移到這裡、
  // 放在館別選單上方——試上本就是這裡報名的，查看/改期/取消也理應在同一頁）
  const [myTrialBookings, setMyTrialBookings] = useState([]);
  const [trialBkCancel, setTrialBkCancel] = useState(null);   // 取消試上：{ b, form:{bankCode,account,accountName} }
  const [trialBkEdit, setTrialBkEdit] = useState(null);       // 試上改期（換場次）：{ b, form:{sessionId} }
  const [trialBkSaving, setTrialBkSaving] = useState(false);
  const [trialReupTarget, setTrialReupTarget] = useState(null); // 試上轉帳被退回→重新上傳

  const [errorModal, setErrorModal] = useState(null); // 通知彈窗（成功/錯誤一律彈窗）
  const showMsg = (text, type='ok') => setErrorModal({ message: text, type });

  // 只列有名額（含候補未滿）的場次——供試上分頁清單與「改期」候選場次共用
  const openTrialSessions = trialSessions.filter(sx => !sx.isFull && (sx.remaining == null || sx.remaining > 0));

  // 試上報名對象（本人/子女）＋送出
  const trialTarget = trialFor === 'self' ? member : familyMembers.find(c => c.id === trialFor);
  const trialTargetUnder4 = (() => { const b = trialTarget?.birthday; if (!b) return false; return dayjs().diff(dayjs(b), 'year') < 4; })();
  // 小蜘蛛人/青少年試上限未滿18歲——同步一開始選試上場次就提醒（後端 handleTrialBooking 仍為權威）
  const trialTargetIsMinor = trialTarget?.isMinor ?? (trialTarget?.birthday ? dayjs().diff(dayjs(trialTarget.birthday), 'year') < 18 : false);
  const trialYouthAgeBlocked = trialModal?.categoryGroup === 'youth' && !(trialModal?.categoryAgeMax ? (ageOf(trialTarget) !== null && ageOf(trialTarget) <= trialModal.categoryAgeMax) : trialTargetIsMinor);
  const submitTrial = async () => {
    if (trialTargetUnder4) { showMsg(t('未滿 4 歲無法報名課程／試上'), 'red'); return; }
    if (trialYouthAgeBlocked) { showMsg(t('此課程限未滿 18 歲學員報名，請確認報名對象是否正確選擇子女'), 'red'); return; }
    if (!trialConsent) { showMsg(t('請先勾選同意免責同意書'), 'red'); return; }
    if (!isTransferInfoComplete(trialPay)) { showMsg(t('請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return; }
    setTrialSubmitting(true);
    try {
      const res = await memberClient.post('/experience-bookings', {
        memberId: member.id, trialSessionId: trialModal.id, consentSigned: true,
        ...(trialFor !== 'self' ? { childMemberId: trialFor } : {}),
        // 2026-09-07 修復：漏帶 bankName——後端 handleTrialBooking 本就支援直接存這欄位，
        // 之前只靠下面那段（網址打錯，見下）另外送，一旦那段失敗預約本身就永遠沒有銀行名稱可看
        // （真實案例：朱智萩試上已填匯款銀行，但員工端確認收款彈窗顯示空白）。
        paymentMethod: trialPay.method, paymentDate: trialPay.paymentDate, bankLastFive: trialPay.bankLastFive, bankName: trialPay.bankName, paidAmount: trialPay.paidAmount || null,
      });
      const bookingId = res.data.id; const fee = res.data.totalFee || trialModal.trialPrice || 0;
      if (trialPay.method === 'transfer' && bookingId) {
        try {
          // 2026-09-07 修復：原本欄位名打成 type/referenceId（後端讀的是 orderType/refId，未帶入
          // 恆為 undefined）、且網址漏了 /upload（404 被靜默 catch 吞掉）、還漏帶 memberId/memberName/
          // gymId/orderName——導致 transferRecords 從未真正建立過（轉帳待收款佇列查不到、也無法之後
          // 補正重傳），改對齊本檔案週課報名同一段正確寫法（handleEnroll 附近）。
          const fd = new FormData();
          fd.append('memberId', member.id); fd.append('memberName', member.name || '');
          fd.append('gymId', trialModal.gymId || ''); fd.append('orderType', 'experience'); fd.append('refId', bookingId);
          fd.append('orderName', `試上 ${trialModal.courseName || ''}`);
          fd.append('amount', fee); fd.append('bankLastFive', trialPay.bankLastFive || '');
          fd.append('paymentDate', trialPay.paymentDate || ''); fd.append('bankName', trialPay.bankName || '');
          if (trialPay.paidAmount) fd.append('paidAmount', trialPay.paidAmount);
          await memberClient.post('/transfers/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        } catch (e) { /* 不阻斷 */ }
      }
      setTrialModal(null); setTrialConsent(false); setTrialFor('self'); setTrialPay({ method:'transfer', paymentDate:'', bankLastFive:'' });
      memberClient.get('/courses/trial-sessions').then(r => setTrialSessions(r.data.sessions || [])).catch(() => {});
      loadMyTrialBookings();
      if (res.data.isWaitlist) showMsg(t('此場次已額滿，已為您排入候補；名額釋出將依序轉正'), 'orange');
      // 政策（2026-09-09）：試上逾期自動釋出已停止（sweepExpiredTrialPayments 不再排程），
      // 名額由館方人工確認收款後才完成報名，不再宣稱「逾期名額將釋出」（已非事實）。
      else showMsg(t('試上名額已保留！請盡快完成付款（可至上方「已預約試上」查看），館方確認收款後即完成報名'));
    } catch (e) { showMsg(e.response?.data?.message || t('送出失敗'), 'red'); }
    finally { setTrialSubmitting(false); }
  };

  // ── 已預約試上（承接自 MemberExperiencePage.jsx「我的預約」，2026-09-07 移至此頁館別選單上方）──
  const loadMyTrialBookings = () => {
    memberClient.get('/experience-bookings/my')
      .then(r => setMyTrialBookings((r.data.bookings || []).filter(b => b.kind === 'trial' && b.status !== 'cancelled')))
      .catch(() => setMyTrialBookings([]));
  };
  // ⚠️ 2026-09-07 修復：不能讀 b.paymentStatus——experienceBookings 文件本身只有走轉帳待收款佇列
  // 確認收款才會寫入這欄位，員工按「確認收款」按鈕（試上唯一路徑）只會寫進關聯的 courseEnrollments
  // 文件，booking 本身沒有這欄位，導致此判斷恆為 false（真實案例：朱智萩已繳費試上取消時沒被要求
  // 填退款帳號）。改用 status==='confirmed'（後端 member-cancel 已同步改用這個唯一可靠訊號）。
  const trialBkPaid = (b) => b.status === 'confirmed' && (b.totalFee || 0) > 0;
  const trialBkEditable = (b) => ['pending', 'confirmed'].includes(b.status) && b.bookingDate && dayjs().format('YYYY-MM-DD') < b.bookingDate;
  const doTrialBkCancel = async () => {
    if (!trialBkCancel) return;
    const { b, form } = trialBkCancel;
    if (trialBkPaid(b) && b.paidOnline !== true && (!form.bankCode || !form.account)) { showMsg(t('請填寫退款銀行代碼與帳號'), 'red'); return; }
    setTrialBkSaving(true);
    try {
      const res = await memberClient.post(`/experience-bookings/${b.id}/member-cancel`,
        trialBkPaid(b) && b.paidOnline !== true ? { refundBankCode: form.bankCode, refundAccount: form.account, refundAccountName: form.accountName || '' } : {});
      showMsg(res.data?.message || t('試上預約已取消')); setTrialBkCancel(null); loadMyTrialBookings();
    } catch (err) { showMsg(err.response?.data?.message || t('取消失敗'), 'red'); }
    finally { setTrialBkSaving(false); }
  };
  const doTrialBkEdit = async () => {
    if (!trialBkEdit) return;
    const { b, form } = trialBkEdit;
    setTrialBkSaving(true);
    try {
      const res = await memberClient.put(`/experience-bookings/${b.id}/member-edit`, { sessionId: form.sessionId });
      showMsg(res.data?.message || t('已改期')); setTrialBkEdit(null); loadMyTrialBookings();
    } catch (err) { showMsg(err.response?.data?.message || t('改期失敗'), 'red'); }
    finally { setTrialBkSaving(false); }
  };

  // 報名對象（本人或子會員）；未成年判定以「報名對象」為準，非登入者
  // → 家長代未成年子女報名時，也會自動出現法定代理人簽名欄位
  const enrollTarget = enrollForMemberId ? familyMembers.find(c => c.id === enrollForMemberId) : member;
  const targetIsMinor = enrollTarget?.isMinor
    ?? (enrollTarget?.birthday ? dayjs().diff(dayjs(enrollTarget.birthday), 'year') < 18 : false);
  // 未滿 4 歲無法報名課程（友善提示，後端仍為權威）
  const targetUnder4 = isUnder4(enrollTarget);
  // 小蜘蛛人/青少年（班別大類 group==='youth'）限未滿18歲——一選好課程/報名對象就提醒，
  // 避免家長忘記切換成子女、填完整份報名表最後才被後端擋下（友善提示，後端 handleEnrollAll/handleTrialBooking 仍為權威）
  const youthAgeBlocked = selectedCourse?.categoryGroup === 'youth' && !(selectedCourse?.categoryAgeMax ? (ageOf(enrollTarget) !== null && ageOf(enrollTarget) <= selectedCourse.categoryAgeMax) : targetIsMinor);
  // 報名步驟序列：合約條款（完整條款內容）僅週課出現（工作坊不產生合約 PDF，見 courseContractService）；
  // 肖像授權(簽名)依 selectedCourse.skipSignature 決定要不要出現——步驟數與內容一律依此陣列驅動，
  // 避免用寫死的數字判斷（哪個 key 對應第幾步會依課程類型而不同，數字硬寫容易錯位）。
  const enrollStepKeys = ['pay', 'health', 'rules',
    ...(selectedCourse?.type !== 'workshop' ? ['contract'] : []),
    ...(selectedCourse?.skipSignature ? [] : ['sign'])];
  const enrollStepKey = enrollStepKeys[enrollStep - 1];

  // loadMyTrialBookings 也放這裡（非只在切到試上分頁才載）——讓「課程試上 (N)」分頁角標一進頁就看得到，
  // 不用先點進試上分頁才會出現數字（比照「我的課程 (N)」角標本就是進頁即載入）。
  useEffect(() => { loadCourses(); loadMyEnrollments(); loadMakeupRights(); loadBankAccounts(); loadGymContracts(); loadContractTerms(); loadMyTrialBookings(); }, [member?.id]);

  // 深連結報名：?course=<id> → 課程載入後自動切到課程總覽並開啟該課報名頁（供分享報名連結；只開一次）
  const _deepLinkDone = useRef(false);
  useEffect(() => {
    if (_deepLinkDone.current || !courses.length) return;
    const cid = new URLSearchParams(location.search).get('course');
    if (!cid) return;
    const c = courses.find(x => x.id === cid);
    if (c) { _deepLinkDone.current = true; setSelectedCategory(null); setTab('browse'); setSelectedCourse(c); }
  }, [courses, location.search]);
  useEffect(() => {
    if (selectedCourse) loadSessions(selectedCourse);
  }, [selectedCourse]);
  // 切換課程時「為誰報名」重置回本人，避免沿用上一堂課選的家庭成員、價格與資格判斷對錯人
  useEffect(() => { setEnrollForMemberId(null); }, [selectedCourse?.id]);
  // 後端權威報價（插班×續報/舊生×隊員折）＝實收：週課依「報名對象」取，切課/切對象重取
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!selectedCourse || selectedCourse.type !== 'weekly') return;
    const targetId = enrollForMemberId || member?.id;
    if (!targetId) return;
    setQuoteLoading(true);
    memberClient.get(`/courses/${selectedCourse.id}/quote`, { params: { memberId: targetId } })
      .then(r => setQuote(r.data))
      .catch(err => { setQuote(null); setQuoteError(err.response?.data?.message || err.message || t('無法取得費用，請重試')); })
      .finally(() => setQuoteLoading(false));
  }, [selectedCourse, enrollForMemberId, member?.id, quoteRetryKey]);
  // 報價更新時，同步報名 modal 已捕捉的費用（切換報名對象後付款金額跟著對）
  useEffect(() => {
    if (quote && showEnrollModal) setEnrollSession(prev => (prev && prev.isCourse && !prev.isWaitlist) ? { ...prev, fee: quote.fee } : prev);
  }, [quote, showEnrollModal]);
  useEffect(() => {
    if (tab === 'calendar') loadCalendarSessions();
    if (tab === 'trial') {
      memberClient.get('/courses/trial-sessions').then(r => setTrialSessions(r.data.sessions || [])).catch(() => setTrialSessions([]));
      // ⚠️ 後端 GET /experience-bookings/settings 直接回傳整份設定文件（res.json(doc.data())，
      // 無外層 settings 包裝，比照 MemberExperiencePage.jsx/ExperienceBookingsPage.jsx 的讀法）——
      // 原本誤讀 r.data.settings?.bankInfo（該路徑恆為 undefined）導致 trialBankInfo 永遠是空物件，
      // 試上報名不論選哪一館，付款畫面都顯示下方寫死的「士林館富邦銀行」帳號（2026-09-06 查獲）。
      if (!trialBankInfo) memberClient.get('/experience-bookings/settings').then(r => { setTrialBankInfo(r.data?.bankInfo || {}); setTrialRefundFee(Number(r.data?.refundHandlingFee ?? 100)); }).catch(() => setTrialBankInfo({}));
      loadMyTrialBookings();
    }
  }, [tab, calendarMonth]);

  const loadCalendarSessions = async () => {
    setCalendarLoading(true);
    try {
      const fromDate = dayjs(`${calendarMonth}-01`).format('YYYY-MM-DD');
      const toDate = dayjs(`${calendarMonth}-01`).endOf('month').format('YYYY-MM-DD');
      // 家長帳號一併帶子女報名，讓月曆能顯示自己＋子女報名的課
      let childIds = familyMembers.map(c => c.id);
      if (childIds.length === 0) {
        try { const r = await memberClient.get('/members/my/children'); childIds = (r.data.children || []).map(c => c.id); } catch (e) {}
      }
      const memberIds = member?.id ? [member.id, ...childIds] : [];
      const [sessRes, expRes, compRes, ...enrollResList] = await Promise.allSettled([
        memberClient.get('/courses/sessions', { params: { fromDate, toDate } }),
        memberClient.get('/experience-bookings/my'),
        member?.id ? memberClient.get(`/competitions/registrations/member/${member.id}`) : Promise.resolve({ data: { registrations: [] } }),
        ...memberIds.map(id => memberClient.get(`/courses/member/${id}/enrollments`)),
      ]);

      // 建立 sessionId → enrollment 狀態的對照表（僅有效報名；含子女）
      const enrollMap = {};
      enrollResList.forEach(r => {
        if (r.status !== 'fulfilled') return;
        (r.value.data.enrollments || []).forEach(e => {
          // 月曆不放候補課程（只放正取/請假）
          if (!['confirmed', 'leave'].includes(e.status)) return;
          enrollMap[e.sessionId] = { status: e.status, isMakeup: e.isMakeup || false, memberName: e.memberName };
        });
      });

      // 月曆只顯示「自己（含子女）報名的課程」→ 過濾出有報名的場次
      const allSessions = sessRes.status === 'fulfilled' ? (sessRes.value.data.sessions || []) : [];
      setCalendarSessions(allSessions
        .filter(s => enrollMap[s.id])
        .map(s => ({
          ...s,
          enrollmentStatus: enrollMap[s.id]?.status || null,
          isMakeup: enrollMap[s.id]?.isMakeup || false,
        })));

      if (expRes.status==='fulfilled') {
        const all = expRes.value.data.bookings || [];
        setCalendarExperiences(all.filter(b => b.status !== 'cancelled' && b.bookingDate >= fromDate && b.bookingDate <= toDate));
      }
      if (compRes.status==='fulfilled') {
        const all = compRes.value.data.registrations || [];
        setCalendarCompetitions(all.filter(r => r.status !== 'cancelled' && r.eventDate >= fromDate && r.eventDate <= toDate));
      }
    } catch (e) { setCalendarSessions([]); }
    finally { setCalendarLoading(false); }
  };

  useEffect(() => {
    if (member?.id) {
      memberClient.get('/members/my/children')
        .then(r => setFamilyMembers(r.data.children || []))
        .catch(() => {});
    }
  }, [member?.id]);

  // 我的課程 → 📋 課程規則：以 courseId 查課程（規則值動態）；state 沒有就現抓一次
  const openRulesModal = async (group) => {
    let c = courses.find(x => x.id === group.courseId);
    if (!c) {
      try {
        const res = await memberClient.get('/courses');
        c = (res.data.courses || []).find(x => x.id === group.courseId);
      } catch (e) {}
    }
    setRulesModal({ course: c || null, courseName: group.courseName });
  };

  const loadCourses = async () => {
    try {
      const res = await memberClient.get('/courses');
      setCourses(res.data.courses || []);
    } catch (e) {}
  };

  // ⚠️ 由選課效果與報名成功後兩處觸發；快速切換課程時可能讓兩次載入重疊，序號只採用最新一次回應
  // （避免舊課程場次資料蓋掉新課程的，可能導致插班費用算錯）。
  const loadSessionsSeqRef = useRef(0);
  const loadSessions = async (course) => {
    const seq = ++loadSessionsSeqRef.current;
    setSessionsLoading(true);
    setSessions([]); // 清掉前一門課的場次，避免以舊資料算出錯誤（原價）插班費
    try {
      // 只查該課程場次（後端快速路徑、極小 payload）→ 插班費用即時算好，避免溢繳
      const res = await memberClient.get('/courses/sessions', { params: { courseId: course.id } });
      if (seq !== loadSessionsSeqRef.current) return;
      const filtered = (res.data.sessions || []).filter(s => s.courseId === course.id);
      setSessions(filtered);
    } catch (e) {}
    finally { if (seq === loadSessionsSeqRef.current) setSessionsLoading(false); }
  };

  // ⚠️ 由 mount effect 與 10+ 個報名/請假/補課/退費等動作完成後觸發，是本頁觸發點最多的載入函式；
  // 連續快速操作（如連續請假兩堂課）極容易讓多次載入重疊，序號只採用最新一次回應。
  const loadMyEnrollmentsSeqRef = useRef(0);
  const loadMyEnrollments = async () => {
    if (!member?.id) return;
    const seq = ++loadMyEnrollmentsSeqRef.current;
    try {
      // 家長帳號：一併載入子女的報名（否則「幫家庭成員報名」的課程不會出現在我的課程）
      let childIds = familyMembers.map(c => c.id);
      if (childIds.length === 0) {
        try { const r = await memberClient.get('/members/my/children'); childIds = (r.data.children || []).map(c => c.id); } catch (e) {}
      }
      const ids = [member.id, ...childIds];
      const lists = await Promise.all(ids.map(id =>
        memberClient.get(`/courses/member/${id}/enrollments`).then(r => r.data.enrollments || []).catch(() => [])));
      if (seq !== loadMyEnrollmentsSeqRef.current) return;
      setMyEnrollments(lists.flat());

      // 回填審核中的退費/暫停申請（跨重整持續禁止重複申請＋退費凍結顯示）
      const reqLists = await Promise.all(ids.map(id =>
        memberClient.get(`/course-adjustments/member/${id}`).then(r => r.data.requests || []).catch(() => [])));
      if (seq !== loadMyEnrollmentsSeqRef.current) return;
      const m = new Map();
      reqLists.flat().filter(r => r.status === 'pending')
        .forEach(r => m.set(adjKey(r.courseId, r.memberId), r.type));
      setPendingAdjust(m);
    } catch (e) {}
  };

  // 客製報名（如運動按摩）：性別/年齡自動抓報名對象的會員資料
  useEffect(() => {
    if (!showEnrollModal || !selectedCourse?.collectGenderAge) return;
    const t = enrollForMemberId ? familyMembers.find(c => c.id === enrollForMemberId) : member;
    setMassageGender(t?.gender || '');
    setMassageAge(t?.birthday ? String(dayjs().diff(dayjs(t.birthday), 'year')) : '');
  }, [showEnrollModal, enrollForMemberId, selectedCourse]);

  const resetEnrollModal = () => {
    setShowEnrollModal(false); // 關閉報名 Modal（原本漏了此行 → 送出成功後只重置到步驟1、Modal 不關 → 使用者以為失敗重複送出、造成重複報名/重複收費）
    setEnrollSession(null);
    setEnrollPartnerGymId('');
    setEnrollStep(1);
    setPaymentMethod(defaultCoursePaymentMethod(selectedCourse));
    setPaymentData({ method: defaultCoursePaymentMethod(selectedCourse), paymentDate:'', bankLastFive:'' });
    setEnrollPlan('full');
    setPaymentDate('');
    setBankLastFive('');
    setHealthNote('');
    setReferralSources([]);
    setConfirmedLeavePolicy(false);
    setConfirmedExtensionPolicy(false);
    setConfirmedRefundPolicy(false);
    setConfirmedContractTerms(false);
    setPortraitSig(null);
    setMassageGender(''); setMassageAge(''); setMassageNote('');
    setGuardianSig(null);
    setScreenshot(null);
    setUploadDone(false);
  };

  const handleEnroll = async () => {
    if (!enrollSession) return;
    const massageEnroll = isMassageName(selectedCourse?.name);
    if (!massageEnroll && !isTransferInfoComplete(paymentData)) { showMsg(t('轉帳請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return; }
    const enrollGymId = selectedCourse?.gymId || enrollSession?.gymId || gymId; // 用課程所屬館（銀行帳號/待收款歸該館）
    setLoading(true);
    try {
      const extraFields = {
        deferPayment: onlinePayEnabled, // 線上付款啟用時延後記帳，改由付款 callback 記
        paymentPlan: enrollPlan,              // full | installment（課程有開分期時）
        paymentDate: paymentDate || null,
        bankLastFive: (paymentMethod === 'cash' && bankLastFive) ? bankLastFive : null,
        healthNote: healthNote || null,
        referralSource: referralSources.length ? referralSources.join('、') : null,
        confirmedLeavePolicy,
        confirmedExtensionPolicy,
        confirmedRefundPolicy,
        confirmedContractTerms,
        portraitSignature: selectedCourse?.skipSignature ? null : (portraitSig || null),
        guardianSignature: selectedCourse?.skipSignature ? null : (guardianSig || null),
        enrollGender: massageGender || null,
        enrollAge: massageAge || null,
        enrollNote: massageNote || null,
      };
      let res;
      if (enrollSession.isCourse) {
        const targetId = enrollForMemberId || member.id;
        const targetName = familyMembers.find(c=>c.id===targetId)?.name || member.name;
        res = await memberClient.post(`/courses/${enrollSession.courseId}/enroll-all`, {
          memberId: targetId,
          gymId: enrollGymId,
          paymentMethod,
          memberName: targetName,
          ...extraFields,
        });
      } else {
        const targetId = enrollForMemberId || member.id;
        res = await memberClient.post(`/courses/sessions/${enrollSession.id}/enroll`, {
          memberId: targetId,
          gymId: enrollGymId,
          paymentMethod: massageEnroll ? 'pay_therapist' : paymentMethod,
          partnerGymId: enrollPartnerGymId || undefined,
          ...extraFields,
        });
      }
      if (res.data?.isSimulation) { showMsg(res.data.message || t('🧪 模擬報名完成！已寄確認信，此為模擬、未實際報名'), 'ok'); resetEnrollModal(); return; }
      const isWaitlisted = !!(res.data.isWaitlist);
      setEnrollWaitlisted(isWaitlisted);
      const enrInfo = enrollSession.isCourse
        ? { id: res.data.enrollmentId, fee: res.data.fee }
        : { id: res.data.enrollment?.id, fee: res.data.enrollment?.enrollmentFee };
      // 工作坊保證金（免費工作坊也可收）：只併入這次實際要收的轉帳金額，不改 enrInfo.fee 本身
      // （enrInfo.fee 下面 setPayFor 線上付款流程另有用途，避免牽動）。
      const depositAmt = enrollSession.isCourse ? 0 : (Number(res.data.enrollment?.depositAmount) || 0);
      // 轉帳付款：一律建立 transferRecords（截圖或填末五碼皆可）→ 待辦頁確認收款（候補不收款、跳過）
      if (!isWaitlisted && !massageEnroll && paymentMethod === 'transfer' && enrInfo.id) {
        try {
          const formData = new FormData();
          if (screenshot) formData.append('screenshot', screenshot);
          formData.append('memberId', member.id);
          formData.append('memberName', member.name || '');
          formData.append('gymId', enrollGymId);
          formData.append('orderType', 'course');
          formData.append('refId', enrInfo.id);
          formData.append('orderName', selectedCourse?.name || '');
          formData.append('courseName', selectedCourse?.name || '');
          // 分期報名：應匯金額是第一期（後端也會以分期計畫為準覆寫，這裡讓畫面與送出值一致）
          const _firstPeriod = enrollSession.isCourse ? Number(res.data?.installmentPlan?.installments?.[0]?.amount) : 0;
          formData.append('amount', (_firstPeriod > 0 ? _firstPeriod : Number(enrInfo.fee ?? selectedCourse?.price ?? 0)) + depositAmt);
          // 轉帳模式下匯款資訊來自 PaymentSection 的 paymentData（含銀行名稱/末五碼/日期）
          if (paymentData.bankLastFive) formData.append('bankLastFive', paymentData.bankLastFive);
          if (paymentData.bankName) formData.append('bankName', paymentData.bankName);
          if (paymentData.paymentDate) formData.append('paymentDate', paymentData.paymentDate);
          if (paymentData.paidAmount) formData.append('paidAmount', paymentData.paidAmount);
          await memberClient.post('/transfers/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
          showMsg(t('轉帳資料已提交，等待工作人員確認收款'));
        } catch (uploadErr) {
          showMsg(t('報名成功，但轉帳資料提交失敗，請至付款紀錄補交'));
        }
      }
      resetEnrollModal();
      setScreenshot(null);
      await loadMyEnrollments();
      if (selectedCourse) await loadSessions(selectedCourse);
      if (onlinePayEnabled && enrInfo.id && enrInfo.fee > 0) {
        // 分期報名：線上只付第一期（後端付款解析同樣以分期計畫首期為準，這裡只是顯示金額）
        const firstPeriod = res.data?.installmentPlan?.installments?.[0]?.amount;
        setPayFor({ enrollmentId: enrInfo.id, fee: (enrollSession.isCourse && firstPeriod > 0) ? firstPeriod : enrInfo.fee, gymId });
      } else {
        setEnrollSuccess(true); // 跳出「已報名成功」確認（非線上付款流程）
      }
    } catch (err) {
      showMsg(err.response?.data?.message || t('報名失敗'), 'red');
    } finally { setLoading(false); }
  };

  const loadBankAccounts = async () => {
    try {
      const res = await memberClient.get('/settings/bank-accounts/member');
      setBankAccounts(res.data.bankAccounts || {});
    } catch (e) {}
  };

  const loadGymContracts = async () => {
    try {
      const res = await memberClient.get('/settings/gym-contracts/member');
      setGymContracts(res.data.contracts || {});
    } catch (e) {}
  };

  const loadContractTerms = async () => {
    try {
      const res = await memberClient.get('/settings/contract-terms/member');
      setContractTerms(res.data || { course: '' });
    } catch (e) {}
  };

  // ⚠️ 由 mount effect 與多個請假/銷假/補課動作完成後觸發，同上採序號防過期回應覆蓋。
  const loadMakeupRightsSeqRef = useRef(0);
  const loadMakeupRights = async () => {
    if (!member?.id) return;
    const seq = ++loadMakeupRightsSeqRef.current;
    try {
      // 家長帳號：一併載入子女的補課資格（券擁有者為子女，家長代操作）
      let childList = familyMembers;
      if (childList.length === 0) {
        try { const r = await memberClient.get('/members/my/children'); childList = r.data.children || []; } catch (e) {}
      }
      const owners = [{ id: member.id, name: member.name, self: true }, ...childList.map(c => ({ id: c.id, name: c.name, self: false }))];
      const lists = await Promise.all(owners.map(o =>
        memberClient.get(`/courses/makeup/member/${o.id}`)
          .then(r => (r.data.rights || []).map(x => ({ ...x, _ownerId: o.id, _ownerName: o.name, _isSelf: o.self })))
          .catch(() => [])));
      if (seq !== loadMakeupRightsSeqRef.current) return;
      setMakeupRights(lists.flat());
    } catch (e) {}
  };

  const openMakeupModal = async (makeup) => {
    setSelectedMakeup(makeup);
    setMakeupSessions([]);
    setKidsComps([]);
    setMakeupError(null);
    setMakeupLoading(true);
    setShowMakeupModal(true);
    // 兒童賽（可用補課券抵費）：失敗不影響補課場次載入
    memberClient.get('/competitions').then(r => {
      setKidsComps((r.data.competitions || []).filter(c => c.competitionType === 'kids' && c.status === 'open'));
    }).catch(() => {});
    try {
      // 補課候選場次：改走輕量後端端點（伺服器端就依補課類型相容性縮小查詢範圍，
      // 不再抓全部課程/180天全館場次回來前端過濾——舊寫法在資料量成長後常逾時，
      // 逾時被靜默吞掉會誤顯示成「目前沒有可補課的場次」，見 2026-08-17 案例）
      const res = await memberClient.get('/courses/makeup-candidates', {
        params: {
          categoryId: makeup.categoryId || '',
          gymId: makeup.gymId || '',
          excludeCourseId: makeup.courseId || '',
          fromDate: dayjs().format('YYYY-MM-DD'),
          toDate: dayjs().add(180, 'day').format('YYYY-MM-DD'),
        },
      });
      setMakeupSessions(res.data.sessions || []);
    } catch (e) {
      setMakeupError(t('載入補課場次失敗，請檢查網路連線後重試'));
    } finally {
      setMakeupLoading(false);
    }
  };

  const handleMakeup = async (targetSessionId) => {
    if (!selectedMakeup) return;
    setLoading(true);
    try {
      const res = await memberClient.post(`/courses/makeup/${selectedMakeup.id}/use`, {
        memberId: selectedMakeup._ownerId || selectedMakeup.memberId || member.id, // 券擁有者（家長代子女時為子女）
        targetSessionId,
      });
      showMsg(res.data.message || t('補課報名成功'));
      setShowMakeupModal(false);
      await loadMakeupRights();
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('補課失敗'), 'red');
    } finally { setLoading(false); }
  };

  const handleLeave = async (enrollmentId, forMemberId) => {
    if (!leaveReason.trim()) { showMsg(t('請填寫請假原因'), 'red'); return; }
    setLoading(true);
    try {
      const r = await memberClient.post(`/courses/enrollments/${enrollmentId}/leave`, { reason: leaveReason, memberId: forMemberId });
      showMsg(r.data?.message || t('請假成功'));
      setLeavingId(null);
      setLeaveReason('');
      setOverLimitConfirm(null);
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('請假失敗'), 'red');
    } finally { setLoading(false); }
  };

  // 銷假預檢：modal 開啟時查原堂剩餘名額/取消後補課額度（唯讀）
  useEffect(() => {
    if (!cancelLeaveTarget) { setCancelLeavePre(null); return; }
    let alive = true;
    setCancelLeavePre(null);
    memberClient.get(`/courses/enrollments/${cancelLeaveTarget.enrollmentId}/cancel-leave-precheck`, { params: { memberId: cancelLeaveTarget.memberId } })
      .then(r => { if (alive) setCancelLeavePre(r.data); })
      .catch(() => { if (alive) setCancelLeavePre({ ok: true, precheckFailed: true }); }); // 預檢失敗不擋操作（後端銷假仍權威把關）
    return () => { alive = false; };
  }, [cancelLeaveTarget, cancelLeavePreN]);

  // 引導版：銷假 modal 內就地取消補課 → 預檢自動重跑（額度夠了確認鈕即解鎖）
  const handleInlineCancelMakeup = async (bm) => {
    if (inlineMkCancel) return;
    setInlineMkCancel(bm.enrollmentId);
    try {
      await memberClient.post(`/courses/enrollments/${bm.enrollmentId}/cancel-makeup`, { memberId: cancelLeaveTarget?.memberId });
      setCancelLeavePreN(n => n + 1); // 重跑預檢
      loadMyEnrollments(); loadMakeupRights(); // 背景刷新主頁補課/課程卡
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消補課失敗'), 'red');
    } finally { setInlineMkCancel(''); }
  };

  // 取消請假（銷假）：後端連動作廢補課資格/取消已報名未上的補課
  const handleCancelMakeup = async () => {
    if (!cancelMakeupTarget) return;
    setLoading(true);
    try {
      const r = await memberClient.post(`/courses/enrollments/${cancelMakeupTarget.enrollmentId}/cancel-makeup`, { memberId: cancelMakeupTarget.memberId });
      showMsg(r.data?.message || t('已取消補課'));
      setCancelMakeupTarget(null);
      await loadMyEnrollments();
      await loadMakeupRights(); // 重載本人＋子女全部補課券（勿用單一 member 覆蓋）
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消補課失敗'), 'red');
      setCancelMakeupTarget(null);
    } finally { setLoading(false); }
  };

  const handleCancelLeave = async () => {
    if (!cancelLeaveTarget) return;
    setLoading(true);
    try {
      const r = await memberClient.post(`/courses/enrollments/${cancelLeaveTarget.enrollmentId}/cancel-leave`, { memberId: cancelLeaveTarget.memberId });
      showMsg(r.data?.message || t('已取消請假'));
      setCancelLeaveTarget(null);
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消請假失敗'), 'red');
      setCancelLeaveTarget(null);
    } finally { setLoading(false); }
  };

  const handleCancelWaitlist = async (group) => {
    setLoading(true);
    try {
      const targetId = group.memberId || member?.id;
      await memberClient.post(`/courses/${group.courseId}/cancel-waitlist`, { memberId: targetId });
      showMsg(t('已取消候補'));
      setCancelWaitlistTarget(null);
      // 樂觀移除該課候補列（避免 Firestore 讀寫延遲導致卡片短暫殘留）
      setMyEnrollments(prev => prev.filter(e => e.courseId !== group.courseId));
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消候補失敗'), 'red');
    } finally { setLoading(false); }
  };

  // 工作坊取消報名（尚未付款；已付款請走「申請退費」）
  const handleCancelWorkshopEnrollment = async (target) => {
    setLoading(true);
    try {
      await memberClient.post(`/courses/enrollments/${target.enrollmentId}/cancel`, { memberId: target.memberId });
      showMsg(t('已取消報名，名額已釋出'));
      setCancelWorkshopTarget(null);
      setMyEnrollments(prev => prev.filter(e => e.courseId !== target.courseId || e.memberId !== target.memberId));
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('取消報名失敗'), 'red');
    } finally { setLoading(false); }
  };

  const isEnrolled = (sessionId) => myEnrollments.some(e => e.sessionId === sessionId && e.status !== 'cancelled');

  // Firestore Timestamp（{_seconds}）或 ISO 字串 → dayjs；無則 null
  const tsToDay = (ts) => {
    if (!ts) return null;
    const d = ts._seconds != null ? dayjs(ts._seconds * 1000) : dayjs(ts);
    return d.isValid() ? d : null;
  };
  // 群組的主報名（掛付款期限/狀態的那筆，idx0）：優先有 paymentDeadline，其次有收費，否則第一筆
  const primaryOf = (group) =>
    group.sessions.find(s => s.paymentDeadline) ||
    group.sessions.find(s => (s.enrollmentFee || 0) > 0) ||
    group.sessions[0];

  // 重新上傳轉帳（被退回後補正）／候補轉正選付款方式：走既有 /transfers/upload，refId=主報名 id；
  // 不重設付款期限（後端沿用原值）。候補轉正選「現金」時改走 choose-cash（不需匯款資訊）。
  // 轉帳驗證改用全站統一的 isTransferInfoComplete（銀行/日期/末五碼/實際匯款金額皆為必填）——
  // 原本此處是唯一沒接上這套驗證的地方（舊版只要求「截圖或末五碼擇一」、且無銀行名稱欄位），
  // 導致轉帳資訊留空也能送出，與其餘轉帳流程（報名付款、租借、比賽、隊費）標準不一致。
  const handleReupload = async () => {
    if (!reuploadTarget) return;
    if (reuploadData.method === 'cash') {
      setReuploadLoading(true);
      try {
        await memberClient.post(`/courses/enrollments/${reuploadTarget.enrollmentId}/choose-cash`, { memberId: reuploadTarget.memberId || member.id });
        showMsg(t('已選擇現金付款，請至櫃檯繳費'));
        setReuploadTarget(null);
        setReuploadData({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' });
        await loadMyEnrollments();
      } catch (err) {
        showMsg(err.response?.data?.message || t('提交失敗'), 'red');
      } finally { setReuploadLoading(false); }
      return;
    }
    if (!isTransferInfoComplete(reuploadData)) {
      showMsg(t('轉帳請完整填寫匯款銀行、日期、末五碼與實際匯款金額'), 'red'); return;
    }
    setReuploadLoading(true);
    try {
      const fd = new FormData();
      if (reuploadFile) fd.append('screenshot', reuploadFile);
      fd.append('memberId', member.id);
      fd.append('memberName', member.name || '');
      fd.append('gymId', reuploadTarget.gymId || '');
      fd.append('orderType', 'course');
      fd.append('refId', reuploadTarget.enrollmentId);
      fd.append('orderName', reuploadTarget.courseName || '');
      fd.append('courseName', reuploadTarget.courseName || '');
      fd.append('amount', reuploadTarget.amount || 0);
      fd.append('bankLastFive', reuploadData.bankLastFive);
      fd.append('bankName', reuploadData.bankName);
      fd.append('paymentDate', reuploadData.paymentDate);
      fd.append('paidAmount', reuploadData.paidAmount);
      await memberClient.post('/transfers/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      showMsg(reuploadTarget.mode === 'promoted' || reuploadTarget.mode === 'initial' ? t('已提交轉帳資訊，等待工作人員確認收款') : t('已重新提交轉帳，等待工作人員確認收款'));
      setReuploadTarget(null); setReuploadFile(null);
      setReuploadData({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' });
      await loadMyEnrollments();
    } catch (err) {
      showMsg(err.response?.data?.message || t('重新提交失敗'), 'red');
    } finally { setReuploadLoading(false); }
  };

  const NavBar = () => <MemberBottomNav navigate={navigate} />;

  // 進行中門數：以「課程＋報名對象」分組，計有效報名(confirmed/leave/waitlist)且未結束（有候補或未來/今日場次）的門數
  const activeCourseCount = (() => {
    const today = dayjs().format('YYYY-MM-DD');
    const groups = {};
    myEnrollments.forEach(e => {
      if (!['confirmed', 'leave', 'waitlist'].includes(e.status)) return;
      const key = `${e.courseId}__${e.memberId}`;
      (groups[key] = groups[key] || []).push(e);
    });
    return Object.values(groups).filter(sess => sess.some(s => s.status === 'waitlist' || s.date >= today)).length;
  })();

  return (
    <div style={{ width:'100%', minHeight:'100vh', background:'#F7F3F3', paddingBottom:80 }}>
      {/* 線上付款 Modal（Phase 1：課程報名）*/}
      {payFor && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:380, padding:20 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
              <div style={{ fontWeight:600, fontSize:15 }}>{t('完成繳費')}</div>
              <button onClick={()=>{ setPayFor(null); showMsg(t('報名已保留，可於「我的課程」完成繳費或改用匯款')); }} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
            </div>
            <PaymentFlow
              client={memberClient}
              orderType="course"
              orderRef={{ enrollmentId: payFor.enrollmentId }}
              amount={payFor.fee}
              gymId={payFor.gymId}
              onPaid={()=>{ setPayFor(null); showMsg(t('繳費完成，報名已確認！')); loadMyEnrollments(); }}
              onCancel={()=>{ setPayFor(null); showMsg(t('報名已保留，可於「我的課程」完成繳費或改用匯款')); }}
            />
          </div>
        </div>
      )}
      {/* Header */}
      <div style={{ background:'#fff', padding:'16px 20px', borderBottom:'0.5px solid #E8D5D5', display:'flex', alignItems:'center', gap:10 }}>
        <div onClick={() => navigate('/member/home')} style={{ fontSize:20, cursor:'pointer', color:'#8B1A1A' }}>←</div>
        <div style={{ fontWeight:600, fontSize:15 }}>{t('課程報名')}</div>
      </div>

      {msg && (
        <div style={{ margin:'12px 16px 0', background: msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', fontSize:13, color: msgType==='ok'?'#2D7D46':'#A32D2D' }}>
          {msg}
        </div>
      )}
      {tab === 'my' && <MemberLevelsCard memberId={member?.id} />}

      {/* 取消候補確認彈窗 */}
      {cancelWaitlistTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!loading) setCancelWaitlistTarget(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消候補')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`確定要取消「${tc(cancelWaitlistTarget.courseName)}」的候補嗎？取消後將移出候補名單，若要再候補需重新報名。`, `Are you sure you want to cancel your waitlist spot for "${tc(cancelWaitlistTarget.courseName)}"? You will be removed from the waitlist and need to register again to rejoin.`, `「${tc(cancelWaitlistTarget.courseName)}」のキャンセル待ちを取り消しますか？取り消すとキャンセル待ちリストから外れます。再度並ぶには改めて登録が必要です。`)}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setCancelWaitlistTarget(null)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={() => handleCancelWaitlist(cancelWaitlistTarget)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: loading?'not-allowed':'pointer' }}>
                {loading ? t('處理中...') : t('確定取消')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 取消工作坊報名確認彈窗（尚未付款） */}
      {cancelWorkshopTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!loading) setCancelWorkshopTarget(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消報名')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`確定要取消「${tc(cancelWorkshopTarget.courseName)}」的報名嗎？取消後名額將立即釋出，若要再參加需重新報名。`, `Are you sure you want to cancel your registration for "${tc(cancelWorkshopTarget.courseName)}"? The spot will be released immediately and you will need to register again to rejoin.`, `「${tc(cancelWorkshopTarget.courseName)}」の登録を取り消しますか？取り消すと定員がすぐに解放されます。再度参加するには改めて登録が必要です。`)}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setCancelWorkshopTarget(null)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={() => handleCancelWorkshopEnrollment(cancelWorkshopTarget)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: loading?'not-allowed':'pointer' }}>
                {loading ? t('處理中...') : t('確定取消')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ErrorAlertModal modal={errorModal} onClose={() => setErrorModal(null)} />

      {/* 超過補課上限請假提醒 */}
      {overLimitConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!loading) setOverLimitConfirm(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#854F0B', marginBottom:8, textAlign:'left' }}>⚠️ {t('已超過補課上限')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`本課程可補課上限為 ${overLimitConfirm.leaveLimit} 次、已用完。仍可請假，但`, `You have used all ${overLimitConfirm.leaveLimit} makeup credits for this course. You can still take leave, but `, `このコースの補講上限${overLimitConfirm.leaveLimit}回を使い切りました。欠席自体は可能ですが、`)}<strong>{tt('此次請假不會產生補課資格', 'this leave will not grant a makeup credit', '今回の欠席では補講資格は付与されません')}</strong>{tt('（無法補課）。確定要請假嗎？', ' (no makeup class allowed). Are you sure you want to proceed?', '（補講不可）。よろしいですか？')}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setOverLimitConfirm(null)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={() => handleLeave(overLimitConfirm.enrollmentId, overLimitConfirm.memberId)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, background:'#B26A00', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: loading?'not-allowed':'pointer' }}>
                {loading ? t('處理中...') : t('仍要請假')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 我的課程：課程規則唯讀 modal（內容與報名步驟3同一共用元件，永遠連動） */}
      {rulesModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => setRulesModal(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'22px 20px', width:360, maxWidth:'92vw', maxHeight:'82vh', overflowY:'auto', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:15, fontWeight:700, color:'#1a1a1a', marginBottom:12, textAlign:'left' }}>{tc(rulesModal.courseName)}{tt('｜課程規則', ' | Course Rules', '｜コース規則')}</div>
            {rulesModal.course?.type !== 'workshop' && (<>
              <div style={{ fontWeight:600, fontSize:13, marginBottom:8, textAlign:'left' }}>📋 {t('課程請假、補課方式')}</div>
              <LeaveMakeupRulesBox course={rulesModal.course}/>
              <div style={{ fontWeight:600, fontSize:13, margin:'12px 0 8px', textAlign:'left' }}>📝 {t('展延、退費申請')}</div>
              <ExtensionRefundApplicationBox/>
            </>)}
            <div style={{ fontWeight:600, fontSize:13, margin:'12px 0 8px', textAlign:'left' }}>💰 {t('退費方式')}{rulesModal.course?.type !== 'workshop' ? t('（依法令規定）') : ''}</div>
            <RefundRulesBox course={rulesModal.course}/>
            {!rulesModal.course && (
              <div style={{ fontSize:11, color:'#B5651D', textAlign:'left', marginBottom:8 }}>{t('（此課程已下架，以上顯示為預設規則，實際以申請時系統計算為準）')}</div>
            )}
            <button onClick={() => setRulesModal(null)}
              style={{ width:'100%', height:42, borderRadius:12, border:'none', background:'#8B1A1A', color:'#fff', fontSize:14, fontWeight:600, cursor:'pointer', marginTop:4 }}>{t('知道了')}</button>
          </div>
        </div>
      )}

      {/* 取消請假（銷假）確認 */}
      {cancelLeaveTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!loading) setCancelLeaveTarget(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消請假')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`確定取消 ${cancelLeaveTarget.dateLabel} 的請假、恢復上課嗎？`, `Are you sure you want to cancel the leave for ${cancelLeaveTarget.dateLabel} and resume attending this session?`, `${cancelLeaveTarget.dateLabel}の欠席を取り消して受講を再開しますか？`)}<br/>
              {tt('補課額度將依剩餘請假數重算；', 'Your makeup credit will be recalculated based on your remaining leave count; ', '補講可能回数は残りの欠席回数に応じて再計算されます。')}<strong>{tt('已預約的補課不會被自動取消', 'any makeup class you have already booked will not be automatically cancelled', '予約済みの補講は自動的には取り消されません')}</strong>{t('。若已預約的補課超過取消後的額度，需先自行取消一堂補課才能取消請假。若名額已被候補遞補，將無法取消。')}
            </div>
            {cancelLeavePre === null ? (
              <div style={{ fontSize:12, color:'#999', marginBottom:16, textAlign:'left' }}>{t('正在確認名額與補課額度…')}</div>
            ) : !cancelLeavePre.precheckFailed && (
              <div style={{ background: cancelLeavePre.ok ? '#E6F4EB' : '#FDEBEB', borderRadius:10, padding:'10px 12px', marginBottom:16, textAlign:'left' }}>
                {cancelLeavePre.session && (
                  <div style={{ fontSize:12, color:'#444', lineHeight:1.7 }}>
                    {t('該堂名額：')}{cancelLeavePre.session.remaining > 0
                      ? <strong style={{ color:'#2D7D46' }}>{tt(`剩 ${cancelLeavePre.session.remaining} 位`, `${cancelLeavePre.session.remaining} spots left`, `残り${cancelLeavePre.session.remaining}名`)}</strong>
                      : <strong style={{ color:'#C0392B' }}>{t('已滿')}</strong>}
                    （{cancelLeavePre.session.enrolledCount}/{cancelLeavePre.session.maxStudents}）
                  </div>
                )}
                {cancelLeavePre.quota && (
                  <div style={{ fontSize:12, color:'#444', lineHeight:1.7 }}>
                    {tt(`取消後補課額度：${cancelLeavePre.quota.newEntitlement} 堂`, `Makeup credit after cancelling: ${cancelLeavePre.quota.newEntitlement}`, `取消後の補講可能回数：${cancelLeavePre.quota.newEntitlement}回`)}
                    {cancelLeavePre.quota.usedMakeups > 0 && <>{tt(`（已預約/已上 ${cancelLeavePre.quota.usedMakeups} 堂）`, ` (${cancelLeavePre.quota.usedMakeups} already booked/attended)`, `（予約済み/受講済み${cancelLeavePre.quota.usedMakeups}回）`)}</>}
                  </div>
                )}
                {!cancelLeavePre.ok && (
                  <div style={{ fontSize:12, color:'#C0392B', fontWeight:600, lineHeight:1.7, marginTop:4 }}>⚠ {cancelLeavePre.blockMessage}</div>
                )}
                {cancelLeavePre.blockCode === 'MAKEUP_OVER_QUOTA' && (cancelLeavePre.bookedMakeups || []).length > 0 && (
                  <div style={{ marginTop:8, borderTop:'0.5px solid #E8D5D5', paddingTop:8 }}>
                    <div style={{ fontSize:12, color:'#444', fontWeight:600, marginBottom:6 }}>{t('已預約的補課（可就地取消一堂後繼續）：')}</div>
                    {cancelLeavePre.bookedMakeups.map(bm => (
                      <div key={bm.enrollmentId} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:8, marginBottom:6 }}>
                        <div style={{ fontSize:12, color:'#444', textAlign:'left' }}>
                          {bm.date}{bm.startTime ? ` ${bm.startTime}` : ''}　{tc(bm.courseName)}
                        </div>
                        {bm.canCancel ? (
                          <button onClick={() => handleInlineCancelMakeup(bm)} disabled={!!inlineMkCancel}
                            style={{ flexShrink:0, height:28, padding:'0 10px', borderRadius:8, border:'0.5px solid #C0392B', background:'#fff', color:'#C0392B', fontSize:11, fontWeight:600, cursor: inlineMkCancel?'not-allowed':'pointer' }}>
                            {inlineMkCancel === bm.enrollmentId ? t('取消中…') : t('取消此補課')}
                          </button>
                        ) : (
                          <span style={{ flexShrink:0, fontSize:11, color:'#999' }}>{t('已過取消期限')}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setCancelLeaveTarget(null)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={handleCancelLeave} disabled={loading || (cancelLeavePre != null && !cancelLeavePre.ok)}
                style={{ flex:1, height:44, borderRadius:12, background: (cancelLeavePre != null && !cancelLeavePre.ok) ? '#C9A0A0' : '#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: (loading || (cancelLeavePre != null && !cancelLeavePre.ok))?'not-allowed':'pointer' }}>
                {loading ? t('處理中...') : (cancelLeavePre != null && !cancelLeavePre.ok) ? t('無法取消') : t('確定取消請假')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 取消補課確認 */}
      {cancelMakeupTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!loading) setCancelMakeupTarget(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:320, maxWidth:'90vw', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#1a1a1a', marginBottom:8, textAlign:'left' }}>{t('取消補課')}</div>
            <div style={{ fontSize:13, color:'#666', lineHeight:1.7, marginBottom:20, textAlign:'left' }}>
              {tt(`確定取消 ${cancelMakeupTarget.dateLabel} 的補課嗎？`, `Are you sure you want to cancel the makeup class on ${cancelMakeupTarget.dateLabel}?`, `${cancelMakeupTarget.dateLabel}の補講を取り消しますか？`)}<br/>
              {t('取消後補課資格會退回，可重新選擇其他場次補課（需於上課一天前取消）。')}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setCancelMakeupTarget(null)} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('返回')}</button>
              <button onClick={handleCancelMakeup} disabled={loading}
                style={{ flex:1, height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: loading?'not-allowed':'pointer' }}>
                {loading ? t('處理中...') : t('確定取消補課')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 重新上傳轉帳（被退回後補正）／候補轉正選付款方式 */}
      {reuploadTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => { if (!reuploadLoading) setReuploadTarget(null); }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'22px 20px', width:360, maxWidth:'92vw', maxHeight:'88vh', overflowY:'auto', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:6, textAlign:'left' }}>{reuploadTarget.mode === 'promoted' ? t('選擇付款方式') : reuploadTarget.mode === 'initial' ? t('填寫轉帳資訊') : t('重新上傳轉帳')}</div>
            <div style={{ fontSize:12.5, color:'#666', marginBottom:14, textAlign:'left', lineHeight:1.7 }}>
              {tc(reuploadTarget.courseName)}<br/>
              {reuploadTarget.mode === 'promoted'
                ? <span style={{ color:'#B5651D' }}>{t('候補已遞補為正取，請選擇付款方式完成報名。')}</span>
                : reuploadTarget.mode === 'initial'
                ? <span style={{ color:'#B5651D' }}>{t('請填寫您的匯款資料，我們將盡快為您確認收款。')}</span>
                : <span style={{ color:'#B5651D' }}>{t('重新上傳不會延長付款期限（沿用原報名期限）。')}</span>}
            </div>
            <PaymentSection
              value={reuploadData}
              onChange={setReuploadData}
              methods={reuploadTarget.mode === 'promoted' ? ['cash', 'transfer'] : ['transfer']}
              amount={reuploadTarget.amount}
              bankInfo={(() => { const bk = bankAccounts[reuploadTarget.gymId]; return bk ? { bankName: bk.bankName, branch: bk.branch||'', account: bk.accountNumber, accountName: bk.accountName } : null; })()}
            />
            {reuploadData.method === 'cash' ? (
              <div style={{ fontSize:12.5, color:'#666', lineHeight:1.8, textAlign:'left', margin:'4px 0 14px' }}>
                {t('選擇現金付款後，請至櫃檯繳費，工作人員將為您確認收款。')}
              </div>
            ) : (
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4, textAlign:'left' }}>{t('轉帳截圖（選填，供輔助核對）')}</label>
                <input type="file" accept="image/*" onChange={e => setReuploadFile(e.target.files?.[0] || null)} style={{ fontSize:12 }} />
              </div>
            )}
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setReuploadTarget(null)} disabled={reuploadLoading}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={handleReupload} disabled={reuploadLoading}
                style={{ flex:1, height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: reuploadLoading?'not-allowed':'pointer' }}>
                {reuploadLoading ? t('提交中...') : reuploadData.method === 'cash' ? t('確認選擇') : t('確認上傳')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 報名成功確認彈窗 */}
      {enrollSuccess && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
          onClick={() => setEnrollSuccess(false)}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'28px 22px', width:320, maxWidth:'90vw', textAlign:'center', boxShadow:'0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize:46, marginBottom:10 }}>{enrollWaitlisted ? '📝' : '✅'}</div>
            <div style={{ fontSize:18, fontWeight:700, color:'#1a1a1a', marginBottom:8 }}>{enrollWaitlisted ? t('已加入候補名單') : t('已報名成功')}</div>
            <div style={{ fontSize:14, color:'#666', lineHeight:1.6, marginBottom:22 }}>
              {enrollWaitlisted
                ? t('此班正取已額滿，您已排入候補。候補期間不需付款；遞補為正取後將另行通知繳費。可至「我的課程」查詢。')
                : t('可至「我的課程」中查詢。')}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setEnrollSuccess(false)}
                style={{ flex:1, height:44, borderRadius:12, border:'0.5px solid #E8D5D5', background:'#fff', fontSize:14, color:'#6b6b6b', cursor:'pointer' }}>{t('知道了')}</button>
              <button onClick={() => { setEnrollSuccess(false); setTab('my'); }}
                style={{ flex:1, height:44, borderRadius:12, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{t('前往我的課程')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div style={{ display:'flex', margin:'12px 16px 0', background:'#FBF5F5', border:'0.5px solid #E8D5D5', borderRadius:8, padding:3 }}>
        {[{key:'browse',icon:'📚',label:'課程總覽'},{key:'trial',icon:'🧗',label:`課程試上${myTrialBookings.length > 0 ? ` (${myTrialBookings.length})` : ''}`},{key:'my',icon:'📖',label:`我的課程${activeCourseCount > 0 ? ` (${activeCourseCount})` : ''}`},{key:'calendar',icon:'📅',label:'課程月曆'}].map(tb => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            style={{ flex:1, minHeight:44, padding:'5px 2px', borderRadius:6, border: tab===tb.key?'0.5px solid #E8D5D5':'none', background: tab===tb.key?'#fff':'none', fontSize:11, fontWeight:500, color: tab===tb.key?'#1a1a1a':'#999', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:2, lineHeight:1.2 }}>
            <span style={{ fontSize:15 }}>{tb.icon}</span>
            <span>{tb.key==='browse' ? t('課程總覽') : tb.key==='trial' ? tt(`課程試上${myTrialBookings.length > 0 ? ` (${myTrialBookings.length})` : ''}`, `Trial Classes${myTrialBookings.length > 0 ? ` (${myTrialBookings.length})` : ''}`, `体験クラス${myTrialBookings.length > 0 ? ` (${myTrialBookings.length})` : ''}`) : tb.key==='my' ? tt(`我的課程${activeCourseCount > 0 ? ` (${activeCourseCount})` : ''}`, `My Courses${activeCourseCount > 0 ? ` (${activeCourseCount})` : ''}`, `マイコース${activeCourseCount > 0 ? ` (${activeCourseCount})` : ''}`) : t('課程月曆')}</span>
          </button>
        ))}
      </div>

      {/* ── 課程總覽 ── */}
      {tab === 'browse' && (
        <div style={{ padding:'12px 16px' }}>
          {/* 館別選取（僅第一層類別列表顯示）*/}
          {!selectedCourse && !selectedCategory && (
            <div style={{ display:'flex', gap:8, marginBottom:12 }}>
              {[{id:'',label:'全部館別'},{id:'gym-hsinchu',label:'新竹館'},{id:'gym-shilin',label:'士林館'}].map(g => (
                <button key={g.id} onClick={() => { setBrowseGymId(g.id); setSelectedCategory(null); }}
                  style={{ height:34, padding:'0 14px', borderRadius:20, border:`1.5px solid ${browseGymId===g.id?'#8B1A1A':'#E8D5D5'}`, background:browseGymId===g.id?'#8B1A1A':'#fff', color:browseGymId===g.id?'#fff':'#666', fontSize:12, fontWeight:browseGymId===g.id?600:400, cursor:'pointer' }}>
                  {t(g.label)}
                </button>
              ))}
            </div>
          )}
          {!selectedCourse ? (
            // 兩層式：第一層【類別】一課一卡 → 點進去 → 第二層列該類別各梯次 → 選一個 → 進報名
            (() => {
              // hasFutureSession：依真實場次資料判斷（不倚賴 course.endDate，可能因加開場次/補課展延
              // 等原因與實際場次不同步）——已無未來場次（含已取消整門課，其場次也一併標取消）不出現在
              // 可報名列表；後端未附此欄位（舊快取/例外情況）時預設視為仍有效，不誤刪。
              const list = (browseGymId ? courses.filter(c => c.gymId === browseGymId) : courses)
                .filter(c => c.hasFutureSession !== false);
              if (list.length === 0) return (
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
                  {browseGymId ? t('此館目前沒有開放報名的課程') : t('目前沒有開放報名的課程')}
                </div>
              );
              const groups = {};
              list.forEach(c => { const k = c.categoryName || '其他'; if (!groups[k]) groups[k] = []; groups[k].push(c); });
              const names = Object.keys(groups).sort((a, b) => a === '其他' ? 1 : b === '其他' ? -1 : a.localeCompare(b, 'zh-Hant'));

              // ── 第二層：某類別的梯次清單 ──
              if (selectedCategory) {
                const cohorts = groups[selectedCategory] || [];
                if (cohorts.length === 0) return (
                  <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
                    {t('此類別目前沒有開放報名的梯次')}
                    <div><button onClick={() => setSelectedCategory(null)} style={{ marginTop:12, background:'none', border:'none', color:'#8B1A1A', fontSize:13, cursor:'pointer' }}>{t('← 返回類別')}</button></div>
                  </div>
                );
                // 梯次排序：週一→週日（週日排最後），同日再依開始時間
                const wkKey = (c) => { const d = (c.weekdays && c.weekdays.length) ? c.weekdays[0] : 99; return d === 0 ? 7 : d; };
                const sorted = [...cohorts].sort((a, b) => wkKey(a) - wkKey(b) || (a.startTime || '').localeCompare(b.startTime || ''));
                const catPoster = cohorts.map(c => c.categoryImageUrl || c.imageUrl).find(Boolean);
                const catDesc = cohorts.map(c => c.categoryDescription || c.description).find(Boolean);
                return (
                  <>
                    <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:14 }}>
                      <button onClick={() => setSelectedCategory(null)}
                        style={{ background:'none', border:'none', fontSize:20, color:'#8B1A1A', cursor:'pointer' }}>←</button>
                      <div style={{ fontWeight:700, fontSize:16 }}>{(() => { const ids = [...new Set(cohorts.map(c => c.gymId))]; return ids.length === 1 ? gymPrefix(ids[0]) : ''; })()}{selectedCategory === '其他' ? t('其他') : selectedCategory}</div>
                      <span style={{ fontSize:12, color:'#999' }}>{tt(`${cohorts.length} 梯`, `${cohorts.length} sessions`, `${cohorts.length} 期`)}</span>
                    </div>
                    {/* 先看到圖片＋課程說明，再看各梯資訊 */}
                    {(catPoster || catDesc) && (
                      <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', marginBottom:14, overflow:'hidden' }}>
                        {catPoster && (
                          <img src={catPoster} alt={selectedCategory} style={{ width:'100%', display:'block', objectFit:'cover' }} />
                        )}
                        {catDesc && (
                          <div style={{ padding:14, fontSize:13, color:'#555', whiteSpace:'pre-wrap', lineHeight:1.7, textAlign:'left' }}>
                            {catDesc}
                          </div>
                        )}
                      </div>
                    )}
                    {sorted.map(c => {
                      const isWorkshop = c.type === 'workshop';
                      const remaining = Math.max(0, (c.maxStudents || 0) - (c.enrolledCount || 0));
                      // 工作坊：名額看場次層（anySessionOpen）——部分場次額滿、只要還有場次有名額就顯「尚有名額」
                      const isFull = isWorkshop ? (c.anySessionOpen === false) : (c.statusLabel === 'full' || remaining <= 0);
                      return (
                        <div key={c.id} onClick={() => setSelectedCourse(c)}
                          style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:10, cursor:'pointer' }}>
                          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                            <div style={{ fontWeight:600, fontSize:15 }}>{gymPrefix(c.gymId)}{tc(c.name)}</div>
                            {isFull
                              ? <span style={{ fontSize:11, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#F3E0E0', color:'#8B1A1A' }}>{t('額滿')}</span>
                              : <span style={{ fontSize:11, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#E4F3E8', color:'#1B7A3D' }}>{t('尚有名額')}</span>}
                          </div>
                          <div style={{ fontSize:12, color:'#777', lineHeight:1.7 }}>
                            {c.type !== 'workshop' && <div>🗓 {tt('每週','Every ','毎週')}{wdList(c.weekdays)} {c.startTime}～{c.endTime}</div>}
                            <div>📅 {c.startDate} ～ {c.endDate}</div>
                            <div>👟 {t('教練')}：{c.instructor || '—'}</div>
                          </div>
                          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:8 }}>
                            <div style={{ fontSize:18, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>
                              NT${(c.price||0).toLocaleString()}
                            </div>
                            <div style={{ display:'flex', gap:6 }}>
                              <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#E6F1FB', color:'#185FA5' }}>
                                {c.type === 'weekly' ? t('週課') : t('工作坊')}
                              </span>
                              {c.installment?.enabled && (
                                <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#FAEEDA', color:'#854F0B' }}>{t('可分期')}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </>
                );
              }

              // ── 第一層：大類分區 → 每個班別一張卡（僅一梯者點卡直接進報名，跳過中間層）──
              const GROUP_LABEL = { adult: '成人班', youth: '青少年兒童班', special: '專班課程', workshop: '工作坊' };
              const GROUP_ORDER = ['adult', 'youth', 'special', 'workshop'];
              const byGroup = {};
              names.forEach(gname => {
                const gk = GROUP_ORDER.includes(groups[gname][0]?.categoryGroup) ? groups[gname][0].categoryGroup : 'special';
                (byGroup[gk] = byGroup[gk] || []).push(gname);
              });
              const renderCatCard = (gname) => {
                const g = groups[gname];
                const prices = g.map(c => c.price || 0);
                const minP = Math.min(...prices), maxP = Math.max(...prices);
                const anyInstallment = g.some(c => c.installment?.enabled);
                const single = g.length === 1;
                // 類別若全屬同一館 → 前綴該館別；跨館（全部館別檢視）則不前綴
                const catGymIds = [...new Set(g.map(c => c.gymId))];
                const catPrefix = catGymIds.length === 1 ? gymPrefix(catGymIds[0]) : '';
                return (
                  <div key={gname} onClick={() => single ? setSelectedCourse(g[0]) : setSelectedCategory(gname)}
                    style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', marginBottom:10, cursor:'pointer', overflow:'hidden' }}>
                    <div style={{ padding:16 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                      <div style={{ fontWeight:700, fontSize:16 }}>{catPrefix}{gname}</div>
                      <span style={{ fontSize:12, color:'#8B1A1A', fontWeight:600 }}>{single ? t('報名 ›') : tt(`${g.length} 梯 ›`, `${g.length} sessions ›`, `${g.length} 期 ›`)}</span>
                    </div>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <div style={{ fontSize:18, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>
                        NT${minP.toLocaleString()}{maxP !== minP && `～${maxP.toLocaleString()}`}
                      </div>
                      <div style={{ display:'flex', gap:6 }}>
                        <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#E6F1FB', color:'#185FA5' }}>
                          {g[0].type === 'weekly' ? t('週課') : t('工作坊')}
                        </span>
                        {anyInstallment && (
                          <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#FAEEDA', color:'#854F0B' }}>{t('可分期')}</span>
                        )}
                      </div>
                    </div>
                    {single && g[0].type !== 'workshop' && (
                      <div style={{ fontSize:12, color:'#999', marginTop:6 }}>
                        {tt('每週','Every ','毎週')}{wdList(g[0].weekdays)} {g[0].startTime}～{g[0].endTime} · {tt(`${g[0].startDate} 起`, `From ${g[0].startDate}`, `${g[0].startDate}〜`)}
                      </div>
                    )}
                    </div>
                  </div>
                );
              };
              return GROUP_ORDER.filter(gk => byGroup[gk]?.length).map(gk => (
                <div key={gk} style={{ marginBottom:18 }}>
                  <div style={{ fontSize:14, fontWeight:700, color:'#8B1A1A', margin:'0 0 8px 2px', textAlign:'left' }}>{t(GROUP_LABEL[gk])}</div>
                  {byGroup[gk].map(gname => renderCatCard(gname))}
                </div>
              ));
            })()
          ) : (
            // 場次列表
            <>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
                <button onClick={() => setSelectedCourse(null)}
                  style={{ background:'none', border:'none', fontSize:20, color:'#8B1A1A', cursor:'pointer' }}>←</button>
                <div style={{ fontWeight:600, fontSize:15 }}>{gymPrefix(selectedCourse.gymId)}{tc(selectedCourse.name)}</div>
              </div>
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', marginBottom:12, overflow:'hidden' }}>
                {(selectedCourse.categoryImageUrl || selectedCourse.imageUrl) && (
                  <img src={selectedCourse.categoryImageUrl || selectedCourse.imageUrl} alt={selectedCourse.name} style={{ width:'100%', display:'block', objectFit:'cover' }} />
                )}
                {/* 課程簡介：從類別層進來已看過（不重複）；單一梯次「直接跳報名頁」時在此顯示（否則簡介永遠沒機會出現） */}
                {(() => {
                const _t = dayjs().format('YYYY-MM-DD');
                const eo = selectedCourse.enrollOpenDate, ao = selectedCourse.alumniOpenDate;
                const cdOn = selectedCourse.fullTermRenewalDiscountEnabled, pdOn = selectedCourse.alumniDiscountEnabled;
                const cdRate = selectedCourse.fullTermRenewalDiscountRate ?? 0.9, pdRate = selectedCourse.alumniDiscountRate ?? 0.95;
                const rdl = selectedCourse.renewalDeadline;
                const renewalActive = (cdOn || pdOn) && (!rdl || _t <= rdl);
                const openNotice = eo && _t < eo;
                if (!openNotice && !renewalActive) return null;
                return (
                  <div style={{ margin:'12px 14px 0', background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:10, padding:'10px 12px', fontSize:12.5, color:'#8A5A00', lineHeight:1.7, textAlign:'left' }}>
                    {openNotice && (
                      <div>⏰ {ao && _t < ao ? tt(`本課程 ${ao} 起開放「舊生續報」、${eo} 全面開放報名。`, `Renewal for returning students opens ${ao}; open to everyone from ${eo}.`, `本コースは${ao}より「既存生継続」を受付開始、${eo}より一般募集を開始します。`)
                         : ao ? tt(`目前為舊生續報期間（同班別在籍或上一期學員可先報名）；${eo} 起全面開放。`, `Currently in the returning-student renewal period (students enrolled in this class or the previous term may register first); open to everyone from ${eo}.`, `現在は既存生継続期間です（同クラス在籍または前期の受講者が優先登録できます）。${eo}より一般募集を開始します。`)
                         : tt(`本課程 ${eo} 開放報名。`, `Registration for this course opens ${eo}.`, `本コースは${eo}より登録受付開始します。`)}</div>
                    )}
                    {renewalActive && (
                      <div>🎁 {t('續報優惠：')}
                        {cdOn ? tt(`前一期整期學員（續報）${Math.round(cdRate*10)}折`, `Returning full-term students (renewal): ${Math.round(cdRate*100)}% of original price`, `前期通期受講者（継続）：元料金の${Math.round(cdRate*100)}%`) : ''}
                        {cdOn && pdOn ? (isEn() ? ', ' : '、') : ''}
                        {pdOn ? tt(`舊生（曾報名/插班）${Math.round(pdRate*100)}折`, `Alumni (previously enrolled or joined mid-term): ${Math.round(pdRate*100)}% of original price`, `既存生（受講歴あり・途中参加含む）：元料金の${Math.round(pdRate*100)}%`) : ''}
                        {rdl ? tt(`（${rdl} 止，系統自動折抵）`, ` (through ${rdl}, applied automatically)`, `（${rdl}まで、自動適用）`) : t('（系統自動折抵）')}
                      </div>
                    )}
                  </div>
                );
              })()}
              {!selectedCategory && (selectedCourse.categoryDescription || selectedCourse.description) && (
                  <div style={{ padding:'14px 14px 0', fontSize:13, color:'#555', whiteSpace:'pre-wrap', lineHeight:1.7, textAlign:'left' }}>
                    {selectedCourse.categoryDescription || selectedCourse.description}
                  </div>
                )}
                <div style={{ padding:14 }}>
                  <div style={{ fontSize:12, color:'#666' }}>
                    {selectedCourse.startDate} ～ {selectedCourse.endDate}
                    {selectedCourse.instructor && tt(` · 教練：${selectedCourse.instructor}`, ` · Coach: ${selectedCourse.instructor}`, ` · コーチ：${selectedCourse.instructor}`)}
                  </div>
                  {selectedCourse.type !== 'workshop' && (
                  <div style={{ fontSize:13, color:'#999', marginTop:4 }}>
                    {tt('每週','Every ','毎週')}{wdList(selectedCourse.weekdays)} {selectedCourse.startTime}～{selectedCourse.endTime}
                  </div>
                  )}
                </div>
              </div>

              {/* 週課：整個課程報名 */}
              {selectedCourse.type === 'weekly' && (() => {
                // 只看「目前選定的報名對象」是否已報名——避免選到還沒報名的子女，卻因為本人或另一位子女已報名而誤判成已報名
                const _curTargetId = enrollForMemberId || member?.id;
                // 補課/試上的單堂佔位紀錄不算「已報名整期」——比照後端 enroll-all 去重檢查同一套排除慣例
                // （src/routes/courses.js `!x.isMakeup && !x.isTrial`，2026-09-10 修過試上案例）。這裡原本
                // 沒有排除，導致補課到「下一期課程」的學員（該堂 courseId=下一期課程）被前端誤判成已報名
                // 整期，畫面直接卡在「已報名」狀態、連報名按鈕都看不到，永遠無法正常報名下一期整期課程
                // （2026-09-20 回報）。後端本就正確放行，純粹是前端這份獨立判斷忘了跟著排除。
                const alreadyEnrolled = myEnrollments.some(e => e.courseId === selectedCourse.id && e.memberId === _curTargetId && e.status !== 'cancelled' && !e.isMakeup && !e.isTrial);
                const today = dayjs().format('YYYY-MM-DD');
                // 金額一律以後端權威報價（插班×續報/舊生×隊員折）為準＝實收；未回前鎖住顯示與報名鈕避免溢繳
                const feeReady = !!quote && !quoteLoading && !sessionsLoading;
                const completedCount = quote?.completedCount ?? sessions.filter(s => s.courseId === selectedCourse.id && s.date < today && s.status !== 'cancelled').length;
                const totalCount = quote?.totalCount ?? sessions.filter(s => s.courseId === selectedCourse.id && s.status !== 'cancelled').length;
                const isLateJoin = quote?.isLateJoin ?? (completedCount > 0);
                const remainingCount = quote?.remainingCount ?? (totalCount - completedCount);
                const baseFee = quote?.baseFee ?? 0;
                const fee = quote?.fee ?? 0;
                const teamDiscount = quote?.teamDiscount ?? 0;
                const renewalDiscount = quote?.renewalDiscount ?? 0;
                // 此課程有開分期＝一律強制分期（無「一次付清」選項，見 PaymentPlanChoice）；
                // 這裡的「應繳」維持顯示總額不變，只附註提醒有分期，詳細各期金額在報名 modal 內顯示
                const instPeriods = (selectedCourse?.installment?.enabled && selectedCourse.installment.periods?.length >= 2) ? selectedCourse.installment.periods : null;
                // 名額是否已滿（正取）→ 報名將進候補
                const capRemaining = (selectedCourse.maxStudents || 0) - (selectedCourse.enrolledCount || 0);
                const isCourseFull = selectedCourse.statusLabel === 'full' || capRemaining <= 0;
                // 舊生限制報名：依「目前選定的報名對象」判斷此刻能不能報（與後端 enroll-all 同一套邏輯）
                const eo = selectedCourse.enrollOpenDate, ao = selectedCourse.alumniOpenDate;
                const alumniWindowOk = !!(ao && today >= ao && quote?.alumni?.isAlumni);
                const enrollOpenNow = !eo || today >= eo || alumniWindowOk;
                const _tgtName = enrollTarget?.name || t('此對象');
                const openBlockMsg = !enrollOpenNow
                  ? (ao && today < ao ? tt(`此課程 ${ao} 起開放「舊生續報」、${eo} 全面開放報名——${_tgtName}非本班別舊生`, `This course opens renewal for returning students on ${ao}, and to everyone on ${eo} — ${_tgtName} is not an alumnus of this class.`, `本コースは${ao}より「既存生継続」を受付開始、${eo}より一般募集を開始します——${_tgtName}は本クラスの既存生ではありません`)
                     : ao ? tt(`目前為舊生續報期間（${eo} 全面開放）；${_tgtName}非本班別舊生，請於開放日後報名`, `Currently in the returning-student renewal period (open to everyone from ${eo}); ${_tgtName} is not an alumnus of this class — please register after the general opening date.`, `現在は既存生継続期間です（${eo}より一般募集開始）。${_tgtName}は本クラスの既存生ではないため、一般募集開始後にご登録ください`)
                     : tt(`此課程 ${eo} 開放報名`, `Registration for this course opens ${eo}`, `本コースは${eo}より登録受付開始します`))
                  : '';

                return (
                  <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                    {familyMembers.length > 0 && (
                      <div style={{ marginBottom:14 }}>
                        <div style={{ fontSize:12, color:'#666', marginBottom:8 }}>{t('為誰報名')}</div>
                        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                          <button onClick={()=>setEnrollForMemberId(null)}
                            style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${!enrollForMemberId?'#8B1A1A':'#E8D5D5'}`, background:!enrollForMemberId?'#FBF5F5':'#fff', color:!enrollForMemberId?'#8B1A1A':'#666', fontSize:12, cursor:'pointer', fontWeight:!enrollForMemberId?600:400 }}>
                            👤 {member?.name}{t('（本人）')}
                          </button>
                          {familyMembers.map(c=>(
                            <button key={c.id} onClick={()=>setEnrollForMemberId(c.id)}
                              style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${enrollForMemberId===c.id?'#8B1A1A':'#E8D5D5'}`, background:enrollForMemberId===c.id?'#FBF5F5':'#fff', color:enrollForMemberId===c.id?'#8B1A1A':'#666', fontSize:12, cursor:'pointer', fontWeight:enrollForMemberId===c.id?600:400 }}>
                              {c.gender==='male'?'👦':c.gender==='female'?'👧':'🧒'} {c.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {youthAgeBlocked && !alreadyEnrolled && (
                      <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#B3261E', lineHeight:1.7, textAlign:'left' }}>
                        ⚠️ {tt(`此課程限未滿 18 歲學員報名。${enrollTarget?.name || t('目前選定的報名對象')} 不符資格，請確認上方「為誰報名」是否已切換成正確的子女帳號。`, `This course is limited to students under 18. ${enrollTarget?.name || 'The currently selected registrant'} does not qualify — please check the "Register For" section above and make sure you've switched to the correct child's account.`, `このコースは18歳未満限定です。${enrollTarget?.name || '現在選択中の登録対象'}は対象外です。上記「登録対象」で正しいお子様のアカウントに切り替えているかご確認ください。`)}
                      </div>
                    )}
                    {feeReady && !enrollOpenNow && !alreadyEnrolled && (
                      <div style={{ background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#8A5A00', lineHeight:1.7, textAlign:'left' }}>
                        ⏰ {openBlockMsg}
                      </div>
                    )}
                    <div style={{ fontSize:13, color:'#666', marginBottom:12 }}>
                      {tt(`共 ${totalCount} 堂 · 已開始 ${completedCount} 堂 · 剩餘 ${remainingCount} 堂`, `${totalCount} classes total · ${completedCount} already started · ${remainingCount} remaining`, `全${totalCount}回・開始済み${completedCount}回・残り${remainingCount}回`)}
                    </div>
                    {isCourseFull && !alreadyEnrolled && (
                      <div style={{ background:'#F3E0E0', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#8B1A1A', lineHeight:1.7, textAlign:'left' }}>
                        ⚠️ {tt('此班正取已額滿。報名將加入', 'This class is full. Registering will add you to the ', 'このクラスは満員です。登録すると')}<b>{t('候補名單')}</b>{tt('，', ' — ', 'に登録され、')}<b>{t('候補期間不需付款')}</b>{tt('；待有名額遞補為正取後，我們會另行通知您繳費。', '. No payment is needed while waitlisted; we will notify you once a spot opens up.', '。キャンセル待ち中はお支払い不要です。空きが出ましたら別途お支払いのご連絡をいたします。')}
                      </div>
                    )}
                    {/* 完整計費明細：原價 → 插班比例 → 續報/舊生折抵 → 隊員九折 → 應繳（金額全依後端權威 quote，與實收一致） */}
                    {feeReady && (isLateJoin || renewalDiscount > 0 || teamDiscount > 0) && (
                      <div style={{ background:'#FAFAFA', border:'0.5px solid #EEE', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#444', textAlign:'left' }}>
                        <div style={{ fontWeight:600, color:'#666', marginBottom:6 }}>{t('計費明細')}</div>
                        <div style={{ display:'flex', justifyContent:'space-between', padding:'2px 0' }}>
                          <span>{t('原價（單期全額）')}</span>
                          <span style={{ fontFamily:'monospace' }}>NT${(quote?.price || 0).toLocaleString()}</span>
                        </div>
                        {isLateJoin && (
                          <div style={{ display:'flex', justifyContent:'space-between', padding:'2px 0' }}>
                            <span>{tt(`插班計費（剩 ${remainingCount}/${totalCount} 堂）`, `Mid-term joining (${remainingCount}/${totalCount} classes remaining)`, `途中参加料金（残り${remainingCount}/${totalCount}回）`)}</span>
                            <span style={{ fontFamily:'monospace' }}>NT${baseFee.toLocaleString()}</span>
                          </div>
                        )}
                        {renewalDiscount > 0 && (
                          <div style={{ display:'flex', justifyContent:'space-between', padding:'2px 0', color:'#2D7D46' }}>
                            <span>🎁 {quote?.renewalDiscountType === 'early_bird' ? t('早鳥優惠') : quote?.renewalDiscountType === 'full_term_renewal' ? t('續報優惠') : t('舊生優惠')}</span>
                            <span style={{ fontFamily:'monospace' }}>− NT${renewalDiscount.toLocaleString()}</span>
                          </div>
                        )}
                        {teamDiscount > 0 && (
                          <div style={{ display:'flex', justifyContent:'space-between', padding:'2px 0', color:'#2D7D46' }}>
                            <span>🏔️ {t('隊員九折')}</span>
                            <span style={{ fontFamily:'monospace' }}>− NT${teamDiscount.toLocaleString()}</span>
                          </div>
                        )}
                        <div style={{ borderTop:'0.5px solid #E0E0E0', marginTop:6, paddingTop:6, display:'flex', justifyContent:'space-between', fontWeight:700, color:'#8B1A1A' }}>
                          <span>{t('應繳')}</span>
                          <span style={{ fontFamily:'monospace' }}>NT${fee.toLocaleString()}</span>
                        </div>
                        {instPeriods && (
                          <div style={{ fontSize:11, color:'#999', textAlign:'right', marginTop:2 }}>{tt(`此課程提供分期付款・共 ${instPeriods.length} 期`, `This course offers installment payment · ${instPeriods.length} payments`, `本コースは分割払い対応・全${instPeriods.length}回`)}</div>
                        )}
                      </div>
                    )}
                    {feeReady && isLateJoin && !alreadyEnrolled && (
                      <div style={{ background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#8A5A00', lineHeight:1.7, textAlign:'left' }}>
                        ⚠️ {t('插班報名可請假次數會依據報名堂數調整，以館方計算結果為準。')}
                      </div>
                    )}
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4 }}>
                      <div style={{ fontSize:20, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>
                        {quoteError ? (
                          <span style={{ fontSize:13, color:'#A32D2D', fontFamily:'inherit' }}>{t('費用計算失敗')}</span>
                        ) : !feeReady ? (
                          <span style={{ fontSize:14, color:'#999', fontFamily:'inherit' }}>{t('費用計算中…')}</span>
                        ) : (<>
                          <span style={{ fontSize:13, color:'#666', fontFamily:'inherit', fontWeight:600, marginRight:8 }}>{t('應繳')}</span>
                          NT${fee.toLocaleString()}
                          {isCourseFull && <span style={{ fontSize:12, color:'#999', fontFamily:'inherit', marginLeft:8 }}>{t('（遞補後收費）')}</span>}
                        </>)}
                      </div>
                      {feeReady && teamDiscount > 0 && (
                        <span style={{ fontSize:10, fontWeight:600, padding:'3px 9px', borderRadius:10, background:'#FAEEDA', color:'#854F0B' }}>
                          🏔️ {t('隊員九折')}
                        </span>
                      )}
                    </div>
                    {quoteError && (
                      <div style={{ background:'#FCEBEB', border:'0.5px solid #E8B5B5', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12.5, color:'#A32D2D', textAlign:'left' }}>
                        {quoteError}
                        <button onClick={() => setQuoteRetryKey(k => k + 1)}
                          style={{ display:'block', marginTop:6, background:'#fff', border:'0.5px solid #E8B5B5', borderRadius:6, padding:'4px 10px', fontSize:12, color:'#A32D2D', cursor:'pointer' }}>
                          {t('重新整理費用')}
                        </button>
                      </div>
                    )}
                    {feeReady && instPeriods && !isCourseFull && (
                      <div style={{ fontSize:11, color:'#999', marginBottom:12, marginTop:-8 }}>{tt(`此課程提供分期付款・共 ${instPeriods.length} 期`, `This course offers installment payment · ${instPeriods.length} payments`, `本コースは分割払い対応・全${instPeriods.length}回`)}</div>
                    )}
                    {alreadyEnrolled ? (
                      <div style={{ textAlign:'center', padding:'10px 0', color:'#2D7D46', fontWeight:600, fontSize:14 }}>
                        ✓ {t('已報名此課程')}
                      </div>
                    ) : (
                      <button disabled={!feeReady || !enrollOpenNow || youthAgeBlocked} onClick={() => {
                        if (!feeReady || !enrollOpenNow || youthAgeBlocked) return;
                        setEnrollSession({ id: sessions.find(s => s.courseId === selectedCourse.id && s.date >= today)?.id, courseId: selectedCourse.id, isCourse: true, fee, isWaitlist: isCourseFull });
                        setPaymentMethod(defaultCoursePaymentMethod(selectedCourse));
                        setPaymentData({ method: defaultCoursePaymentMethod(selectedCourse), paymentDate:'', bankLastFive:'' });
                        setShowEnrollModal(true);
                      }}
                        style={{ width:'100%', height:44, borderRadius:10, background: (!feeReady || !enrollOpenNow || youthAgeBlocked)?'#ccc':(isCourseFull?'#B5651D':'#8B1A1A'), color:'#fff', border:'none', fontSize:15, fontWeight:500, cursor: (!feeReady || !enrollOpenNow || youthAgeBlocked)?'not-allowed':'pointer' }}>
                        {quoteError ? t('費用計算失敗') : !feeReady ? t('費用計算中…') : youthAgeBlocked ? t('報名對象不符資格') : !enrollOpenNow ? t('尚未開放報名') : (isCourseFull ? t('加入候補名單') : t('報名課程'))}
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* 週課：列出此梯次全部上課場次供報名前參考確認（唯讀，非個別報名）；
                  已取消場次（一般取消或休館停課）一併列出並標「停課」，讓報名前就能看到哪幾天不上課 */}
              {selectedCourse.type === 'weekly' && (() => {
                const cohortSessions = sessions
                  .filter(s => s.courseId === selectedCourse.id)
                  .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
                if (cohortSessions.length === 0) return null;
                const activeCount = cohortSessions.filter(s => s.status !== 'cancelled').length;
                const todayStr = dayjs().format('YYYY-MM-DD');
                return (
                  <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16, marginTop:12 }}>
                    <div style={{ fontSize:13, fontWeight:600, color:'#666', marginBottom:10, textAlign:'left' }}>
                      📅 {tt(`此梯次上課場次（共 ${activeCount} 堂）`, `Sessions for this term (${activeCount} classes total)`, `本期の受講回（全${activeCount}回）`)}
                    </div>
                    <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                      {cohortSessions.map(s => {
                        const isCancelled = s.status === 'cancelled';
                        const isPast = s.date < todayStr;
                        return (
                          <div key={s.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 10px', borderRadius:8, background: isCancelled ? '#FBFBFB' : (isPast ? '#F5F5F5' : '#FBF5F5'), opacity: (isPast && !isCancelled) ? 0.6 : 1 }}>
                            <div style={{ fontSize:13, color: isCancelled ? '#999' : '#1a1a1a', textAlign:'left' }}>
                              {dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}） {s.startTime}～{s.endTime}
                              {!isCancelled && s.instructor && <span style={{ color:'#999', marginLeft:6 }}>· {s.instructor}</span>}
                            </div>
                            {isCancelled
                              ? <span style={{ fontSize:10, fontWeight:600, color:'#A32D2D', background:'#FCEBEB', padding:'2px 7px', borderRadius:8, flexShrink:0 }}>{t('停課')}</span>
                              : (isPast && <span style={{ fontSize:11, color:'#999', flexShrink:0 }}>{t('已上課')}</span>)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* 工作坊：選場次報名（分階段報名＋隊員分級定價；依登入者隊員身份顯示價格與開放狀態，後端權威） */}
              {selectedCourse.type === 'workshop' && sessions.filter(s => s.status !== 'cancelled').map(s => {
                const enrolled = isEnrolled(s.id);
                const full = s.enrolledCount >= s.maxStudents;
                const _wsTeam = teamFor(selectedCourse, s.date);
                const _wsStaff = !!member?.isStaff; // 員工會員：比照隊員於 teamOpenDate 起可報
                const _wsPriority = _wsTeam || _wsStaff;
                const _hasTeamPrice = selectedCourse.teamPrice != null;
                const _myPrice = (_wsTeam && _hasTeamPrice) ? selectedCourse.teamPrice : selectedCourse.price;
                const _td = dayjs().format('YYYY-MM-DD');
                const _staged = selectedCourse.teamOpenDate || selectedCourse.generalOpenDate;
                const _myOpen = _wsPriority
                  ? (!selectedCourse.teamOpenDate || _td >= selectedCourse.teamOpenDate)
                  : (!selectedCourse.generalOpenDate || _td >= selectedCourse.generalOpenDate);
                const _notOpenMsg = _wsPriority
                  ? tt(`${_wsStaff ? '員工' : '隊員'} ${selectedCourse.teamOpenDate} 起開放`, `Open to ${_wsStaff ? 'staff' : 'team members'} from ${selectedCourse.teamOpenDate}`, `${_wsStaff ? 'スタッフ' : 'チーム会員'}は${selectedCourse.teamOpenDate}より受付開始`)
                  : (selectedCourse.teamOpenDate && _td >= selectedCourse.teamOpenDate
                      ? tt(`隊員專屬報名中，一般會員 ${selectedCourse.generalOpenDate} 起開放`, `Currently open to team members only — general members can register from ${selectedCourse.generalOpenDate}`, `現在はチーム会員限定受付中、一般会員は${selectedCourse.generalOpenDate}より受付開始`)
                      : tt(`一般會員 ${selectedCourse.generalOpenDate} 起開放`, `Open to general members from ${selectedCourse.generalOpenDate}`, `一般会員は${selectedCourse.generalOpenDate}より受付開始`));
                return (
                  <div key={s.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:10 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <div>
                        <div style={{ fontWeight:600, fontSize:14 }}>
                          {dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）
                        </div>
                        <div style={{ fontSize:12, color:'#999', marginTop:2 }}>
                          {s.startTime}～{s.endTime}{s.instructor && ` · ${s.instructor}`}
                        </div>
                        <div style={{ fontSize:13, color:'#8B1A1A', fontWeight:700, marginTop:4 }}>
                          NT${_myPrice}{_wsTeam && _hasTeamPrice && <span style={{ fontSize:11, color:'#854F0B', fontWeight:600, marginLeft:6 }}>🏅{t('隊員價')}</span>}
                        </div>
                        {_staged && _hasTeamPrice && !_wsTeam && (
                          <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{tt(`隊員價 NT${selectedCourse.teamPrice}`, `Team price: NT$${selectedCourse.teamPrice}`, `チーム会員料金：NT$${selectedCourse.teamPrice}`)}</div>
                        )}
                        {!_wsTeam && selectedCourse.partnerGymPrice != null && (
                          <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{tt(`友館隊員價 NT${selectedCourse.partnerGymPrice}（報名時選填）`, `Partner gym team price: NT$${selectedCourse.partnerGymPrice} (select at registration)`, `提携ジムチーム会員料金：NT$${selectedCourse.partnerGymPrice}（登録時に選択）`)}</div>
                        )}
                        {_staged && !_myOpen && (
                          <div style={{ fontSize:11, color:'#B5651D', marginTop:3 }}>⏳ {_notOpenMsg}</div>
                        )}
                      </div>
                      <div style={{ textAlign:'right' }}>
                        {full && !enrolled && (
                          <div style={{ fontSize:12, color:'#A32D2D' }}>{t('額滿')}</div>
                        )}
                        {enrolled ? (
                          <span style={{ fontSize:11, background:'#E6F4EB', color:'#2D7D46', padding:'2px 8px', borderRadius:10, fontWeight:600 }}>{t('已報名')}</span>
                        ) : (
                          <button onClick={() => { if (full || !_myOpen) return; setEnrollSession({ ...s, fee: _myPrice }); setPaymentMethod(defaultCoursePaymentMethod(selectedCourse)); setPaymentData({ method: defaultCoursePaymentMethod(selectedCourse), paymentDate:'', bankLastFive:'' }); setShowEnrollModal(true); }}
                            style={{ marginTop:4, height:30, padding:'0 12px', borderRadius:8, background: (full||!_myOpen)?'#f5f5f5':'#8B1A1A', color: (full||!_myOpen)?'#999':'#fff', border:'none', fontSize:12, cursor: (full||!_myOpen)?'not-allowed':'pointer' }}
                            disabled={full || !_myOpen}>
                            {full ? t('候補') : t('報名')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* ── 月曆 ── */}
      {tab === 'trial' && (() => {
        const inp = { width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' };
        // 只列有名額（含候補未滿）的場次
        const list = trialGymId ? openTrialSessions.filter(sx => sx.gymId === trialGymId) : openTrialSessions;
        return (
          <div style={{ padding:'12px 16px' }}>
            <div style={{ fontSize:12, color:'#8A5A00', background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:10, padding:'10px 12px', margin:'0 0 12px', lineHeight:1.7, textAlign:'left' }}>
              🧗 {tt('試上為常態課程單堂體驗、另收試上費、', 'Trial classes are single-session try-outs for regular courses, with an additional trial fee. ', '体験は通常コースの単発体験で、別途体験料がかかります。')}<strong>{t('保險自理')}</strong>{tt('；僅開放', '; only ', '。表示されるのは')}<strong>{t('報名日 2 週內')}</strong>{tt('的場次，額滿不顯示。', ' sessions are shown; full sessions are hidden.', 'の枠のみで、満員の回は表示されません。')}
            </div>
            {/* 已預約試上（在館別選單上方） */}
            {myTrialBookings.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>{t('已預約試上')}</div>
                {myTrialBookings.map(b => {
                  const sl = { pending: { bg: '#FAEEDA', color: '#854F0B', text: t('待確認') }, confirmed: { bg: '#E6F4EB', color: '#2D7D46', text: t('已確認') } }[b.status] || { bg: '#F0EDED', color: '#666', text: b.status };
                  return (
                    <div key={b.id} style={{ background: '#fff', borderRadius: 12, border: '0.5px solid #E8D5D5', padding: 14, marginBottom: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{gymPrefix(b.gymId)}{tc(b.courseName)}</div>
                          <div style={{ fontSize: 12, color: '#666', marginTop: 2 }}>{dayjs(b.bookingDate).format('YYYY/MM/DD')}（{wdOf(b.bookingDate)}）{b.bookingTime}</div>
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 9px', borderRadius: 8, background: sl.bg, color: sl.color, flexShrink: 0 }}>{sl.text}</span>
                      </div>
                      {b.paymentStatus === 'transfer_rejected' && (
                        <div style={{ marginTop: 10, background: '#FCEBEB', border: '0.5px solid #EEC1C1', borderRadius: 8, padding: '8px 12px' }}>
                          <div style={{ fontSize: 12, color: '#A32D2D', fontWeight: 600, textAlign: 'left' }}>{t('轉帳被退回')}{b.paymentRejectReason ? `：${b.paymentRejectReason}` : ''}</div>
                          <button onClick={() => setTrialReupTarget({ orderType: 'experience', refId: b.id, orderName: `試上 ${b.courseName}`, amount: b.totalFee, gymId: b.gymId, reason: b.paymentRejectReason })}
                            style={{ marginTop: 6, height: 30, padding: '0 14px', borderRadius: 6, background: '#8B1A1A', color: '#fff', border: 'none', fontSize: 12, cursor: 'pointer' }}>
                            {t('重新上傳轉帳')}
                          </button>
                        </div>
                      )}
                      {b.paymentStatus === 'pending_confirm' && (
                        <div style={{ marginTop: 8, fontSize: 11, color: '#854F0B' }}>{t('轉帳已重新送出，等待館方確認')}</div>
                      )}
                      {trialBkEditable(b) && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                          <button onClick={() => setTrialBkEdit({ b, form: { sessionId: '' } })}
                            style={{ height: 30, padding: '0 14px', borderRadius: 8, background: '#fff', border: '0.5px solid #E8D5D5', color: '#444', fontSize: 12, cursor: 'pointer' }}>{t('改期')}</button>
                          <button onClick={() => setTrialBkCancel({ b, form: { bankCode: '', account: '', accountName: '' } })}
                            style={{ height: 30, padding: '0 14px', borderRadius: 8, background: '#fff', border: '0.5px solid #C0392B', color: '#C0392B', fontSize: 12, cursor: 'pointer' }}>{t('取消預約')}</button>
                        </div>
                      )}
                      {['pending', 'confirmed'].includes(b.status) && !trialBkEditable(b) && (
                        <div style={{ marginTop: 8, fontSize: 11, color: '#999' }}>{t('活動一天前已鎖定，如需異動請洽櫃檯')}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {/* 第一層：館別 + 班別 */}
            {!trialCategory && !trialCourseId && (<>
              <div style={{ display:'flex', gap:8, marginBottom:12 }}>
                {[{id:'',label:'全部館別'},{id:'gym-hsinchu',label:'新竹館'},{id:'gym-shilin',label:'士林館'}].map(g => (
                  <button key={g.id} onClick={() => setTrialGymId(g.id)}
                    style={{ flex:1, height:32, borderRadius:8, border:'0.5px solid #E8D5D5', background: trialGymId===g.id?'#8B1A1A':'#fff', color: trialGymId===g.id?'#fff':'#666', fontSize:12, cursor:'pointer' }}>{t(g.label)}</button>
                ))}
              </div>
              {(() => {
                const cats = {};
                list.forEach(sx => { const k = sx.categoryName || '其他'; (cats[k] = cats[k] || []).push(sx); });
                const names = Object.keys(cats).sort((a,b)=> a==='其他'?1:b==='其他'?-1:a.localeCompare(b,'zh-Hant'));
                if (names.length === 0) return <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('目前沒有開放試上的課程')}</div>;
                return names.map(cn => {
                  const gyms = [...new Set(cats[cn].map(x=>x.gymId))];
                  const nCohorts = new Set(cats[cn].map(x=>x.courseId)).size;
                  return (
                    <div key={cn} onClick={() => setTrialCategory(cn)}
                      style={{ background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:12, padding:'14px 16px', marginBottom:10, cursor:'pointer', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <div>
                        <div style={{ fontSize:15, fontWeight:600 }}>{gyms.length===1?gymPrefix(gyms[0]):''}{cn === '其他' ? t('其他') : cn}</div>
                        <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{tt(`${nCohorts} 個梯次開放試上`, `${nCohorts} sessions open for trial`, `${nCohorts} 期で体験受付中`)}</div>
                      </div>
                      <span style={{ color:'#8B1A1A', fontSize:13 }}>›</span>
                    </div>
                  );
                });
              })()}
            </>)}
            {/* 第二層：梯次 */}
            {trialCategory && !trialCourseId && (() => {
              const cohorts = {};
              list.filter(sx => (sx.categoryName||'其他')===trialCategory).forEach(sx => { (cohorts[sx.courseId] = cohorts[sx.courseId] || { name: sx.courseName, gymId: sx.gymId, sessions: [] }).sessions.push(sx); });
              const ids = Object.keys(cohorts);
              return (<>
                <button onClick={() => setTrialCategory(null)} style={{ background:'none', border:'none', color:'#8B1A1A', fontSize:13, cursor:'pointer', marginBottom:10 }}>{t('← 返回班別')}</button>
                <div style={{ fontSize:16, fontWeight:700, marginBottom:12 }}>{trialCategory === '其他' ? t('其他') : trialCategory}</div>
                {ids.map(cid => {
                  const c = cohorts[cid];
                  return (
                    <div key={cid} onClick={() => setTrialCourseId(cid)}
                      style={{ background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:12, padding:'14px 16px', marginBottom:10, cursor:'pointer', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <div>
                        <div style={{ fontSize:15, fontWeight:600 }}>{gymPrefix(c.gymId)}{tc(c.name)}</div>
                        <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{tt(`${c.sessions.length} 個可試上場次 · 試上費 NT$${(c.sessions[0]?.trialPrice||0).toLocaleString()}`, `${c.sessions.length} sessions available for trial · Trial fee NT$${(c.sessions[0]?.trialPrice||0).toLocaleString()}`, `体験可能な回：${c.sessions.length} · 体験料 NT$${(c.sessions[0]?.trialPrice||0).toLocaleString()}`)}</div>
                      </div>
                      <span style={{ color:'#8B1A1A', fontSize:13 }}>›</span>
                    </div>
                  );
                })}
              </>);
            })()}
            {/* 第三層：場次 */}
            {trialCourseId && (() => {
              const sess = list.filter(sx => sx.courseId === trialCourseId).sort((a,b)=> (a.date+a.startTime).localeCompare(b.date+b.startTime));
              const cname = sess[0]?.courseName || '';
              return (<>
                <button onClick={() => setTrialCourseId(null)} style={{ background:'none', border:'none', color:'#8B1A1A', fontSize:13, cursor:'pointer', marginBottom:10 }}>{t('← 返回梯次')}</button>
                <div style={{ fontSize:16, fontWeight:700, marginBottom:12 }}>{sess[0]?gymPrefix(sess[0].gymId):''}{cname}</div>
                {sess.length===0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>{t('此梯次目前無可試上場次')}</div>}
                {sess.map(sx => (
                  <div key={sx.id} style={{ background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:12, padding:'14px 16px', marginBottom:10, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div>
                      <div style={{ fontSize:14, fontWeight:600 }}>{dayjs(sx.date).format('MM/DD')}（{wdOf(sx.date)}）{sx.startTime}～{sx.endTime}</div>
                      <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{sx.instructor?tt(`教練 ${sx.instructor} · `, `Coach ${sx.instructor} · `, `コーチ ${sx.instructor} · `):''}{tt(`試上費 NT$${(sx.trialPrice||0).toLocaleString()}`, `Trial fee NT$${(sx.trialPrice||0).toLocaleString()}`, `体験料 NT$${(sx.trialPrice||0).toLocaleString()}`)}{sx.isFull?(' · '+t('額滿可候補')):(' · '+tt(`剩 ${sx.remaining}`, `${sx.remaining} left`, `残り${sx.remaining}`))}</div>
                    </div>
                    <button onClick={() => { setTrialModal(sx); setTrialConsent(false); setTrialFor('self'); setTrialPay({ method:'transfer', paymentDate:'', bankLastFive:'' }); }}
                      style={{ height:38, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer', flexShrink:0 }}>{t('試上')}</button>
                  </div>
                ))}
              </>);
            })()}
          </div>
        );
      })()}

      {/* 取消已預約試上（已繳費需退款帳號、扣手續費退回） */}
      {trialBkCancel && (() => {
        const b = trialBkCancel.b;
        const fee = trialRefundFee;
        const refund = Math.max(0, (b.totalFee || 0) - fee);
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
            onClick={() => { if (!trialBkSaving) setTrialBkCancel(null); }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: '24px 22px', width: 330, maxWidth: '92vw', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.18)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#1a1a1a', marginBottom: 8, textAlign: 'left' }}>{t('取消試上預約')}</div>
              <div style={{ fontSize: 13, color: '#666', lineHeight: 1.7, marginBottom: 12, textAlign: 'left' }}>
                {tt(`確定取消 ${dayjs(b.bookingDate).format('YYYY/MM/DD')} ${b.bookingTime} 的試上預約嗎？`, `Cancel the trial booking on ${dayjs(b.bookingDate).format('YYYY/MM/DD')} ${b.bookingTime}?`, `${dayjs(b.bookingDate).format('YYYY/MM/DD')} ${b.bookingTime}の体験予約をキャンセルしますか？`)}
              </div>
              {trialBkPaid(b) ? (
                <>
                  <div style={{ background: '#FBF5F5', borderRadius: 10, padding: '10px 12px', marginBottom: 12, fontSize: 12, color: '#444', lineHeight: 1.8, textAlign: 'left' }}>
                    {tt(`已繳金額 NT$${(b.totalFee || 0).toLocaleString()} − 手續費 NT$${fee.toLocaleString()} ＝ `, `Paid NT$${(b.totalFee || 0).toLocaleString()} − Fee NT$${fee.toLocaleString()} = `, `支払済 NT$${(b.totalFee || 0).toLocaleString()} − 手数料 NT$${fee.toLocaleString()} = `)}<strong style={{ color: '#8B1A1A' }}>{tt(`預計退款 NT$${refund.toLocaleString()}`, `Estimated refund NT$${refund.toLocaleString()}`, `返金予定額 NT$${refund.toLocaleString()}`)}</strong><br />
                    {b.paidOnline === true ? tt('此預約為線上付款，退款將由館方原路退回您付款的帳戶，不需填寫銀行帳號。', 'You paid online, so the refund will be returned to your original payment method — no bank account needed.', 'オンライン決済のため、返金は元のお支払い方法へ返金されます。銀行口座の入力は不要です。') : t('退款將由館方匯至您提供的帳號。')}
                  </div>
                  {b.paidOnline !== true && (<>
                  <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 8, marginBottom: 8 }}>
                    <input value={trialBkCancel.form.bankCode} onChange={e => setTrialBkCancel(t => ({ ...t, form: { ...t.form, bankCode: e.target.value.replace(/\D/g, '').slice(0, 3) } }))}
                      placeholder={t('銀行代碼 *')} style={{ height: 40, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, boxSizing: 'border-box' }} />
                    <input value={trialBkCancel.form.account} onChange={e => setTrialBkCancel(t => ({ ...t, form: { ...t.form, account: e.target.value.replace(/\D/g, '').slice(0, 16) } }))}
                      placeholder={t('退款帳號 *')} style={{ height: 40, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, boxSizing: 'border-box' }} />
                  </div>
                  <input value={trialBkCancel.form.accountName} onChange={e => setTrialBkCancel(t => ({ ...t, form: { ...t.form, accountName: e.target.value } }))}
                    placeholder={t('戶名（選填）')} style={{ width: '100%', height: 40, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, boxSizing: 'border-box', marginBottom: 14 }} />
                  </>)}
                </>
              ) : (
                <div style={{ fontSize: 12, color: '#999', marginBottom: 14, textAlign: 'left' }}>{t('尚未繳費，取消後無需退款。')}</div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setTrialBkCancel(null)} disabled={trialBkSaving}
                  style={{ flex: 1, height: 44, borderRadius: 12, border: '0.5px solid #E8D5D5', background: '#fff', fontSize: 14, color: '#6b6b6b', cursor: 'pointer' }}>{t('返回')}</button>
                <button onClick={doTrialBkCancel} disabled={trialBkSaving}
                  style={{ flex: 1, height: 44, borderRadius: 12, background: '#C0392B', color: '#fff', border: 'none', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{trialBkSaving ? t('處理中...') : t('確定取消')}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 試上改期（換場次，須同館同試上費） */}
      {trialBkEdit && (() => {
        const b = trialBkEdit.b;
        const candidates = openTrialSessions.filter(sx => sx.gymId === b.gymId && sx.id !== b.sessionId && sx.date > dayjs().format('YYYY-MM-DD') && (sx.trialPrice || 0) === (b.totalFee || 0));
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
            onClick={() => { if (!trialBkSaving) setTrialBkEdit(null); }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: '22px 20px', width: 330, maxWidth: '92vw', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.18)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#1a1a1a', marginBottom: 12, textAlign: 'left' }}>{t('試上改期（換場次）')}</div>
              {candidates.length === 0 ? (
                <div style={{ fontSize: 13, color: '#999', marginBottom: 14, textAlign: 'left' }}>{t('目前沒有其他可改期的同價場次；如需變更請取消後重新報名。')}</div>
              ) : (
                <div style={{ marginBottom: 14 }}>
                  {candidates.map(sx => (
                    <label key={sx.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, border: `1.5px solid ${trialBkEdit.form.sessionId === sx.id ? '#8B1A1A' : '#EDE5E5'}`, marginBottom: 6, cursor: 'pointer', fontSize: 13 }}>
                      <input type="radio" name="trialBkEditSession" checked={trialBkEdit.form.sessionId === sx.id}
                        onChange={() => setTrialBkEdit(t => ({ ...t, form: { sessionId: sx.id } }))} style={{ accentColor: '#8B1A1A' }} />
                      <span style={{ textAlign: 'left' }}>{sx.date} {sx.startTime}~{sx.endTime}　{tc(sx.courseName)}</span>
                    </label>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setTrialBkEdit(null)} disabled={trialBkSaving}
                  style={{ flex: 1, height: 44, borderRadius: 12, border: '0.5px solid #E8D5D5', background: '#fff', fontSize: 14, color: '#6b6b6b', cursor: 'pointer' }}>{t('返回')}</button>
                <button onClick={doTrialBkEdit} disabled={trialBkSaving || !trialBkEdit.form.sessionId}
                  style={{ flex: 2, height: 44, borderRadius: 12, background: '#8B1A1A', color: '#fff', border: 'none', fontSize: 14, fontWeight: 600, cursor: (trialBkSaving || !trialBkEdit.form.sessionId) ? 'not-allowed' : 'pointer', opacity: (trialBkSaving || !trialBkEdit.form.sessionId) ? .6 : 1 }}>
                  {trialBkSaving ? t('儲存中...') : t('確認修改')}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {trialReupTarget && (
        <TransferReuploadModal target={trialReupTarget} memberName={member?.name}
          onClose={() => setTrialReupTarget(null)}
          onDone={() => { setTrialReupTarget(null); showMsg(t('已重新送出，等待館方確認收款')); loadMyTrialBookings(); }} />
      )}

      {/* 試上報名 Modal */}
      {trialModal && (() => {
        const inp = { width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' };
        const bankKey = trialModal.gymId === 'gym-hsinchu' ? 'hsinchu' : 'shilin';
        const bank = trialBankInfo?.[bankKey] || {};
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:20, width:'100%', maxWidth:420, maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
              <div style={{ fontWeight:700, fontSize:16 }}>🧗 {t('報名試上')}</div>
              <button onClick={()=>{ setTrialModal(null); setTrialFor('self'); }} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
            </div>
            <div style={{ background:'#FBF5F5', borderRadius:10, padding:12, marginBottom:14, fontSize:13 }}>
              <div style={{ fontWeight:600 }}>{gymPrefix(trialModal.gymId)}{tc(trialModal.courseName)}</div>
              <div style={{ color:'#666', marginTop:4 }}>{dayjs(trialModal.date).format('YYYY/MM/DD')}（{wdOf(trialModal.date)}）{trialModal.startTime}～{trialModal.endTime}{trialModal.instructor?tt(` · 教練 ${trialModal.instructor}`, ` · Coach ${trialModal.instructor}`, ` · コーチ ${trialModal.instructor}`):''}</div>
              <div style={{ color:'#8B1A1A', fontWeight:700, marginTop:6 }}>{tt(`試上費 NT$${(trialModal.trialPrice||0).toLocaleString()}`, `Trial fee NT$${(trialModal.trialPrice||0).toLocaleString()}`, `体験料 NT$${(trialModal.trialPrice||0).toLocaleString()}`)}</div>
            </div>
            {familyMembers.length > 0 && (
              <div style={{ marginBottom:12 }}>
                <div style={{ fontSize:12, color:'#666', marginBottom:6 }}>{t('報名對象')}</div>
                <select value={trialFor} onChange={e=>setTrialFor(e.target.value)} style={{ ...inp, width:'100%' }}>
                  <option value="self">{member?.name || t('本人')}{t('（本人）')}</option>
                  {familyMembers.map(c => <option key={c.id} value={c.id}>{c.name}{t('（子女）')}</option>)}
                </select>
              </div>
            )}
            <div style={{ marginBottom:12 }}>
              {/* bank.bankName 缺（設定尚未載入或該館未設定）就不顯示帳號區塊——絕不能 fallback 成
                  另一館的真實帳號（2026-09-06 修復前的舊行為即是硬編另一館帳號，曾誤導會員匯錯館） */}
              <PaymentSection value={trialPay} onChange={setTrialPay} methods={['transfer']}
                bankInfo={bank.bankName ? { bankName: bank.bankName, branch: bank.branch || '', account: bank.account, accountName: bank.accountName } : null}/>
            </div>
            <label style={{ display:'flex', alignItems:'flex-start', gap:8, fontSize:12, color:'#444', cursor:'pointer', marginBottom:14, lineHeight:1.6 }}>
              <input type="checkbox" checked={trialConsent} onChange={e=>setTrialConsent(e.target.checked)} style={{ marginTop:2 }}/>
              <span>{tt('我已閱讀並同意', 'I have read and agree to the ', '')}<strong>{t('免責同意書／攀岩活動風險告知')}</strong>{tt('，並瞭解試上為常態課程單堂體驗、保險自理。', ', and understand that the trial is a single-session try-out of a regular course, with insurance to be self-arranged.', 'に同意し、内容を確認しました。体験は通常コースの単発体験であり、保険は各自ご加入いただくことをご了承いただきます。')}</span>
            </label>
            {trialTargetUnder4 && (
              <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 12px', marginBottom:12, fontSize:13, color:'#B3261E', textAlign:'left' }}>
                {tt(`${trialTarget?.name || t('報名對象')} 未滿 4 歲，無法報名課程／試上。`, `${trialTarget?.name || 'The registrant'} is under 4 years old and cannot register for courses or trials.`, `${trialTarget?.name || '登録対象'}は4歳未満のため、コース／体験に登録できません。`)}
              </div>
            )}
            {trialYouthAgeBlocked && (
              <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 12px', marginBottom:12, fontSize:13, color:'#B3261E', textAlign:'left' }}>
                {tt(`此課程限未滿 18 歲學員試上。${trialTarget?.name || t('報名對象')} 不符資格，請切換成正確的子女帳號。`, `This trial is limited to students under 18. ${trialTarget?.name || 'The registrant'} does not qualify — please switch to the correct child's account.`, `この体験は18歳未満限定です。${trialTarget?.name || '登録対象'}は対象外です。正しいお子様のアカウントに切り替えてください。`)}
              </div>
            )}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>{ setTrialModal(null); setTrialFor('self'); }} disabled={trialSubmitting} style={{ flex:1, height:44, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={submitTrial} disabled={trialSubmitting || trialTargetUnder4 || trialYouthAgeBlocked} style={{ flex:2, height:44, borderRadius:10, background:(trialSubmitting||trialTargetUnder4||trialYouthAgeBlocked)?'#C0B8B8':'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:((trialTargetUnder4||trialYouthAgeBlocked)?'not-allowed':'pointer') }}>{trialSubmitting?t('送出中…'):t('送出試上報名')}</button>
            </div>
          </div>
        </div>
        );
      })()}

      {tab === 'calendar' && (
        <div style={{ padding:'12px 16px' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:14, marginBottom:14 }}>
            <button onClick={() => { setCalendarMonth(dayjs(`${calendarMonth}-01`).subtract(1,'month').format('YYYY-MM')); setCalendarSelectedDate(null); }}
              style={{ width:32, height:32, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', cursor:'pointer', fontSize:15, color:'#333', fontWeight:600 }}>‹</button>
            <div style={{ fontSize:15, fontWeight:600, minWidth:90, textAlign:'center' }}>{tt(dayjs(`${calendarMonth}-01`).format('YYYY年MM月'), dayjs(`${calendarMonth}-01`).format('MMMM YYYY'), dayjs(`${calendarMonth}-01`).format('YYYY年MM月'))}</div>
            <button onClick={() => { setCalendarMonth(dayjs(`${calendarMonth}-01`).add(1,'month').format('YYYY-MM')); setCalendarSelectedDate(null); }}
              style={{ width:32, height:32, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', cursor:'pointer', fontSize:15, color:'#333', fontWeight:600 }}>›</button>
          </div>

          {calendarLoading ? (
            <div style={{ textAlign:'center', padding:40, color:'#999', fontSize:13 }}>{t('載入中...')}</div>
          ) : (() => {
            const startOfMonth = dayjs(`${calendarMonth}-01`);
            const daysInMonth = startOfMonth.daysInMonth();
            const firstDow = startOfMonth.day();
            const cells = [];
            for (let i = 0; i < firstDow; i++) cells.push(null);
            for (let d = 1; d <= daysInMonth; d++) cells.push(startOfMonth.date(d).format('YYYY-MM-DD'));

            const sessionsForDate = (date) => calendarSessions.filter(s => s.date === date);
            const experiencesForDate = (date) => calendarExperiences.filter(b => b.bookingDate === date);
            const competitionsForDate = (date) => calendarCompetitions.filter(r => r.eventDate === date);
            const today = dayjs().format('YYYY-MM-DD');

            return (
              <>
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden', marginBottom:14 }}>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))', background:'#FBF5F5' }}>
                    {WEEKDAYS.map((d, i) => <div key={d} style={{ padding:'7px 0', textAlign:'center', fontSize:11, color:'#999', fontWeight:600 }}>{wdShort(i)}</div>)}
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))' }}>
                    {cells.map((date, idx) => {
                      const daySessions = date ? sessionsForDate(date) : [];
                      const uniqueCourses = [...new Set(daySessions.map(s => s.courseId))];
                      const isToday = date === today;
                      const isSelected = date === calendarSelectedDate;
                      return (
                        <div key={idx} onClick={() => { if (date && (daySessions.length > 0 || experiencesForDate(date).length > 0 || competitionsForDate(date).length > 0)) setCalendarSelectedDate(date); }}
                          style={{
                            minHeight:52, borderRight:'0.5px solid #F5EFEF', borderBottom:'0.5px solid #F5EFEF',
                            padding:5, cursor: date && (daySessions.length > 0 || experiencesForDate(date).length > 0 || competitionsForDate(date).length > 0) ? 'pointer' : 'default',
                            background: isSelected ? '#FBF0F0' : isToday ? '#FFFBF0' : '#fff',
                          }}>
                          {date && (
                            <>
                              <div style={{ fontSize:11, color: isToday ? '#8B1A1A' : '#999', fontWeight: isToday ? 700 : 400 }}>{dayjs(date).date()}</div>
                              <div style={{ marginTop:2 }}>
                                {uniqueCourses.slice(0,3).map(cid => {
                                  const sess = daySessions.find(s=>s.courseId===cid);
                                  const name = sess?.courseName || '';
                                  const isLeave = sess?.enrollmentStatus === 'leave';
                                  const isMakeup = sess?.isMakeup === true;
                                  const isCancelled = sess?.enrollmentStatus === 'course_cancelled';
                                  const col = courseColor(cid);
                                  const bg = isCancelled ? '#F0F0F0' : isLeave ? '#F2F2F2' : isMakeup ? '#E9F6EE' : col.bg;
                                  const fg = isCancelled ? '#aaa' : isLeave ? '#999' : isMakeup ? '#2D7D46' : col.fg;
                                  const suffix = isCancelled ? t('已取消') : isLeave ? t('請假') : isMakeup ? t('補課') : '';
                                  return (
                                    <div key={cid} style={{ background:bg, borderRadius:4, padding:'1px 3px', marginBottom:1, overflow:'hidden' }}>
                                      <span style={{ fontSize:9, color:fg, fontWeight:600, lineHeight:1.35, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', display:'block' }}>
                                        {suffix ? `${name}(${suffix})` : name}
                                      </span>
                                    </div>
                                  );
                                })}
                                {experiencesForDate(date).slice(0,2).map((b,i) => (
                                  <div key={`exp_${i}`} style={{ background:'#EAF3FB', borderRadius:4, padding:'1px 3px', marginBottom:1 }}>
                                    <span style={{ fontSize:9, color:'#185FA5', fontWeight:600, lineHeight:1.35 }}>{t('體驗')}</span>
                                  </div>
                                ))}
                                {competitionsForDate(date).slice(0,2).map((r,i) => (
                                  <div key={`comp_${i}`} style={{ background:'#FBF3E3', borderRadius:4, padding:'1px 3px', marginBottom:1, overflow:'hidden' }}>
                                    <span style={{ fontSize:9, color:'#854F0B', fontWeight:600, lineHeight:1.35, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', display:'block' }}>{t('比賽')}</span>
                                  </div>
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {calendarSelectedDate && (() => {
                  const daySessions = sessionsForDate(calendarSelectedDate);
                  const byCourse = {};
                  daySessions.forEach(s => {
                    if (!byCourse[s.courseId]) byCourse[s.courseId] = { courseId: s.courseId, courseName: s.courseName, sessions: [] };
                    byCourse[s.courseId].sessions.push(s);
                  });
                  return (
                    <div>
                      <div style={{ fontSize:12, color:'#999', marginBottom:8 }}>{tt(dayjs(calendarSelectedDate).format('MM月DD日'), dayjs(calendarSelectedDate).format('MMMM D'), dayjs(calendarSelectedDate).format('MM月DD日'))}（{wdOf(calendarSelectedDate)}）</div>
                      {experiencesForDate(calendarSelectedDate).map(b => (
                        <div key={b.id} style={{ background:'#E6F1FB', borderRadius:12, border:'0.5px solid #B5D4F4', padding:12, marginBottom:10, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                          <div>
                            <div style={{ fontWeight:600, fontSize:14 }}>{t('體驗課程預約')}</div>
                            <div style={{ fontSize:12, color:'#666', marginTop:3 }}>
                              {b.bookingTime} · {b.gymId==='gym-hsinchu'?t('新竹館'):t('士林館')} · {tt(`${b.numParticipants}人`, `${b.numParticipants} people`, `${b.numParticipants}名`)}
                            </div>
                            <div style={{ fontSize:11, marginTop:2, color: b.status==='confirmed'?'#2D7D46':'#854F0B' }}>
                              {b.status==='confirmed'?('✓ '+t('已確認')):t('待確認付款')}
                            </div>
                          </div>
                          <img src="/experience-course.jpg" alt="" style={{ width:28, height:28, objectFit:'cover', borderRadius:6, flexShrink:0 }}/>
                        </div>
                      ))}
                      {competitionsForDate(calendarSelectedDate).map(r => (
                        <div key={r.id} style={{ background:'#FFF3E0', borderRadius:12, border:'0.5px solid #FFCC80', padding:12, marginBottom:10, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                          <div>
                            <div style={{ fontWeight:600, fontSize:14 }}>🏆 {r.competitionName || t('比賽')}</div>
                            <div style={{ fontSize:12, color:'#666', marginTop:3 }}>{r.divisionName || ''}</div>
                            <div style={{ fontSize:11, marginTop:2, color: r.paymentStatus==='confirmed'?'#2D7D46':'#854F0B' }}>
                              {r.paymentStatus==='confirmed'?('✓ '+t('已確認付款')):t('待確認付款')}
                            </div>
                          </div>
                          <div style={{ fontSize:22 }}>🏆</div>
                        </div>
                      ))}
                      {Object.values(byCourse).map(group => {
                        const isExpanded = calendarExpandedCourseId === group.courseId;
                        const courseInfo = courses.find(c => c.id === group.courseId);
                        const groupSession = group.sessions[0];
                        const isLeaveGroup = groupSession?.enrollmentStatus === 'leave';
                        const isMakeupGroup = groupSession?.isMakeup === true;
                        const isCancelledGroup = groupSession?.enrollmentStatus === 'course_cancelled';
                        return (
                          <div key={group.courseId} style={{ background: isLeaveGroup?'#F5F5F5':isMakeupGroup?'#F0F8F0':'#fff', borderRadius:12, border:`0.5px solid ${isLeaveGroup?'#DDD':isMakeupGroup?'#B3DEC0':'#E8D5D5'}`, padding:14, marginBottom:10 }}>
                            <div onClick={() => setCalendarExpandedCourseId(isExpanded ? null : group.courseId)} style={{ cursor:'pointer' }}>
                              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                <div style={{ fontWeight:600, fontSize:14, color: isLeaveGroup?'#999':isMakeupGroup?'#2D7D46':'#1a1a1a' }}>
                                  {tc(group.courseName)}
                                  {isCancelledGroup && <span style={{ fontSize:10, fontWeight:600, marginLeft:6, padding:'1px 6px', borderRadius:6, background:'#FCEBEB', color:'#A32D2D' }}>{t('課程已取消')}</span>}
                                  {isLeaveGroup && <span style={{ fontSize:10, fontWeight:600, marginLeft:6, padding:'1px 6px', borderRadius:6, background:'#EEE', color:'#999' }}>{t('已請假')}</span>}
                                  {isMakeupGroup && <span style={{ fontSize:10, fontWeight:600, marginLeft:6, padding:'1px 6px', borderRadius:6, background:'#E6F4EB', color:'#2D7D46' }}>{t('安排補課')}</span>}
                                </div>
                                <span style={{ fontSize:11, color:'#8B1A1A' }}>{isExpanded ? t('收合 ▲') : t('查看場次表 ▼')}</span>
                              </div>
                            </div>
                            {isExpanded && (
                              <div style={{ marginTop:10, paddingTop:10, borderTop:'0.5px solid #F5EFEF' }}>
                                {group.sessions.sort((a,b) => a.date.localeCompare(b.date) || (a.startTime||'').localeCompare(b.startTime||'')).map(s => (
                                  <div key={s.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, padding:'7px 0', fontSize:12, borderBottom:'0.5px solid #FBF5F5' }}>
                                    <span>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）{s.startTime}～{s.endTime}
                                      {s.isMakeup && <span style={{ fontSize:10, fontWeight:600, color:'#2D7D46', background:'#E6F4EB', padding:'1px 6px', borderRadius:6, marginLeft:6 }}>{t('補課')}</span>}
                                    </span>
                                    {s.instructor && (
                                      <span style={{ color: s.isSubstitute ? '#B26A00' : '#999', flexShrink:0 }}>
                                        👟 {s.instructor}{s.isSubstitute ? t('（代班）') : ''}
                                      </span>
                                    )}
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

                {!calendarSelectedDate && (
                  <div style={{ textAlign:'center', padding:30, color:'#999', fontSize:12 }}>{t('點選上方日期查看當天課程')}</div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* ── 我的課程 ── */}
      {tab === 'my' && (
        <div style={{ padding:'12px 16px' }}>
          {/* 補課資格 */}
          {makeupRights.filter(m => m.status === 'available').length > 0 && (
            <div style={{ background:'#FAEEDA', borderRadius:12, border:'0.5px solid #F5C97A', padding:14, marginBottom:14 }}>
              <div style={{ fontWeight:600, fontSize:13, color:'#854F0B', marginBottom:8 }}>
                📋 {tt(`補課資格（${makeupRights.filter(m => m.status === 'available').length} 筆）`, `Makeup Credits (${makeupRights.filter(m => m.status === 'available').length})`, `補講資格（${makeupRights.filter(m => m.status === 'available').length}件）`)}
              </div>
              {makeupRights.filter(m => m.status === 'available').map(m => {
                // 該課退費審核中 → 凍結補課資格（後端亦權威擋 REFUND_PENDING）
                const frozen = pendingAdjust.get(adjKey(m.courseId, m.memberId || member?.id)) === 'refund';
                return (
                <div key={m.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8, background:'#fff', borderRadius:8, padding:'8px 12px', opacity: frozen ? 0.55 : 1 }}>
                  <div>
                    <div style={{ fontSize:13, fontWeight:500 }}>
                      {tc(m.courseName)}
                      {m._isSelf === false && <span style={{ fontSize:11, color:'#185FA5', marginLeft:6, fontWeight:600 }}>👦 {m._ownerName}</span>}
                    </div>
                    <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                      {tt(`有效期至 ${dayjs(m.expiresAt?._seconds ? new Date(m.expiresAt._seconds * 1000) : m.expiresAt).format('MM/DD')}`, `Valid until ${dayjs(m.expiresAt?._seconds ? new Date(m.expiresAt._seconds * 1000) : m.expiresAt).format('MM/DD')}`, `有効期限 ${dayjs(m.expiresAt?._seconds ? new Date(m.expiresAt._seconds * 1000) : m.expiresAt).format('MM/DD')}`)}
                    </div>
                  </div>
                  {frozen ? (
                    <span style={{ fontSize:11, color:'#A32D2D', fontWeight:600, flexShrink:0 }}>{t('退費審核中')}</span>
                  ) : (
                  <button onClick={() => openMakeupModal(m)}
                    style={{ height:32, padding:'0 14px', borderRadius:8, background:'#854F0B', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                    {t('選擇補課')}
                  </button>
                  )}
                </div>
                );
              })}
            </div>
          )}

          {!myEnrollments.some(e => ['confirmed','leave','waitlist'].includes(e.status) || (e.status === 'cancelled' && e.cancelReason === 'payment_expired')) ? (
            // 無「可顯示」報名（全部已取消/失效）→ 顯示空狀態，避免整頁空白
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
              {t('尚未報名任何課程')}
            </div>
          ) : (() => {
            // 按「課程＋報名對象」分組（家長帳號含子女報名，需分開不可合併）
            const byCourse = {};
            myEnrollments.forEach(e => {
              const key = `${e.courseId}__${e.memberId}`;
              if (!byCourse[key]) byCourse[key] = { courseName: e.courseName, courseId: e.courseId, gymId: e.gymId, memberId: e.memberId, memberName: e.memberName, sessions: [] };
              byCourse[key].sessions.push(e);
            });
            // 排序＋分段標題（比照 staff CoursesPage.jsx 課程列表：進行中→即將開始(報名中/即將開始/已滿)→
            // 已結束→已取消，同段內依課程開課日→課名排序）
            const MY_COURSE_SECTION = { ongoing:'進行中', starting_soon:'即將開始', full:'即將開始', enrolling:'即將開始', ended:'已結束', cancelled:'已取消' };
            const MY_COURSE_RANK = { ongoing:0, starting_soon:1, full:1, enrolling:1, ended:2, cancelled:3 };
            const statusOf = (group) => {
              const hasActive = group.sessions.some(s => ['confirmed','leave','waitlist'].includes(s.status));
              if (!hasActive) return 'cancelled'; // 逾期未付款自動取消的幽靈卡固定歸「已取消」段
              return courses.find(c => c.id === group.courseId)?.statusLabel || 'ongoing';
            };
            const sortedGroups = Object.values(byCourse).sort((a, b) => {
              const ra = MY_COURSE_RANK[statusOf(a)] ?? 1, rb = MY_COURSE_RANK[statusOf(b)] ?? 1;
              if (ra !== rb) return ra - rb;
              const da = courses.find(c => c.id === a.courseId)?.startDate || '';
              const db = courses.find(c => c.id === b.courseId)?.startDate || '';
              return da.localeCompare(db) || (a.courseName || '').localeCompare(b.courseName || '', 'zh-Hant');
            });
            let lastSection = null;
            return sortedGroups.flatMap(group => {
              const confirmed = group.sessions.filter(s => s.status === 'confirmed');
              const onLeave = group.sessions.filter(s => s.status === 'leave');
              const waitlist = group.sessions.filter(s => s.status === 'waitlist');
              // 休館停課（closureCancelSession，cancelReason:'closure'）——原本會直接從清單消失，
              // 現改為列出並標「停課」，讓學員知道那天不是漏掉、是館方停課
              const closureCancelled = group.sessions.filter(s => s.status === 'cancelled' && s.cancelReason === 'closure');
              // 候補群組：無正取、僅候補（非正式學員，隱藏請假/退費/暫停等正取功能）
              const isWaitlistGroup = confirmed.length === 0 && onLeave.length === 0 && waitlist.length > 0;
              const waitlistPos = waitlist.find(s => s.waitlistPosition != null)?.waitlistPosition;
              const groupKey = `${group.courseId}__${group.memberId}`;
              const isForChild = group.memberId && member?.id && group.memberId !== member.id; // 幫子女報名的課
              // 報名對象姓名：以家庭成員清單為準（enroll-all 曾把 memberName 存成家長名，不可信）
              const childName = familyMembers.find(c => c.id === group.memberId)?.name || group.memberName;
              // 有家庭成員時，每張課卡都標報名學員（本人或子女）
              const hasFamily = familyMembers.length > 0;
              const enrolleeName = isForChild ? childName : (member?.name || '');
              const enrolleeIcon = isForChild ? '👦' : '👤';
              // 全數已取消/失效 → 一般不顯示幽靈卡；但「因逾期未付款自動取消」需回饋給會員（顯示已取消卡）
              if (confirmed.length === 0 && onLeave.length === 0 && waitlist.length === 0) {
                const expiredCancel = group.sessions.some(s => s.status === 'cancelled' && s.cancelReason === 'payment_expired');
                if (!expiredCancel) return null; // 真正隱藏，不佔用/觸發分段標題
                const grpKey = `${group.courseId}__${group.memberId}`;
                const eName = (familyMembers.find(c => c.id === group.memberId)?.name) || group.memberName;
                const showChild = group.memberId && member?.id && group.memberId !== member.id;
                const showSectionHeader = '已取消' !== lastSection;
                lastSection = '已取消';
                const sectionHeader = showSectionHeader ? (
                  <div key={`sec-cancelled-${grpKey}`} style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', margin:'16px 0 8px', textAlign:'left' }}>{t('已取消')}</div>
                ) : null;
                return [sectionHeader, (
                  <div key={grpKey} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:10, opacity:0.75 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', marginBottom:6 }}>
                      <div style={{ fontWeight:600, fontSize:15, color:'#666' }}>
                        {gymPrefix(group.gymId)}{tc(group.courseName)}
                        {familyMembers.length > 0 && eName && <span style={{ fontSize:11, fontWeight:600, color:'#185FA5', background:'#E6F1FB', padding:'2px 8px', borderRadius:10, marginLeft:8 }}>{showChild ? '👦' : '👤'} {eName}</span>}
                      </div>
                      <span style={{ fontSize:11, background:'#F0EDED', color:'#999', padding:'2px 8px', borderRadius:10, fontWeight:600 }}>{t('已取消')}</span>
                    </div>
                    <div style={{ fontSize:12, color:'#A32D2D', textAlign:'left', lineHeight:1.6 }}>{t('因逾期未付款，此報名已自動取消、名額已釋出。如仍要上課請重新報名。')}</div>
                  </div>
                )].filter(Boolean);
              }
              const today = dayjs().format('YYYY-MM-DD');
              const future = confirmed.filter(s => s.date >= today).sort((a,b) => a.date.localeCompare(b.date) || (a.startTime||'').localeCompare(b.startTime||''));
              const past = confirmed.filter(s => s.date < today).sort((a,b) => b.date.localeCompare(a.date));
              const next = future[0];
              const leaveLimit = group.sessions.find(s => s.leaveLimit != null)?.leaveLimit ?? 2;
              const leaveRemaining = group.sessions.find(s => s.leaveRemaining != null)?.leaveRemaining ?? Math.max(0, leaveLimit - onLeave.length);
              // 課程起迄日：優先課程設定，否則用本人場次最早/最晚日
              const gCourse = courses.find(c => c.id === group.courseId);
              const mySection = MY_COURSE_SECTION[gCourse?.statusLabel] || '即將開始';
              const showSectionHeader = mySection !== lastSection;
              lastSection = mySection;
              const sectionHeader = showSectionHeader ? (
                <div key={`sec-${mySection}-${groupKey}`} style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', margin:'16px 0 8px', textAlign:'left' }}>{t(mySection)}</div>
              ) : null;
              const isWorkshop = gCourse?.type === 'workshop'; // 工作坊不提供請假功能
              const _dates = group.sessions.map(s => s.date).filter(Boolean).sort();
              const rangeStart = gCourse?.startDate || _dates[0];
              const rangeEnd = gCourse?.endDate || _dates[_dates.length - 1];
              const isExpanded = expandedCourseId === groupKey;
              const attendedLabel = (s) => {
                if (s.attendanceStatus === 'present') return { text:t('已出席'), color:'#2D7D46', bg:'#E6F4EB' };
                if (s.attendanceStatus === 'absent') return { text:t('缺席'), color:'#A32D2D', bg:'#FCEBEB' };
                return { text:t('已上課（未點名）'), color:'#999', bg:'#F5F5F5' };
              };
              // 付款狀態（主報名 idx0）：待付款倒數 / 被退回待補正
              const primary = primaryOf(group);
              // 審核中的申請：退費審核中＝凍結（隱藏請假等操作、入場資格後端已即時取消）
              const adjType = pendingAdjust.get(adjKey(group.courseId, group.memberId));
              const refundFrozen = adjType === 'refund' || group.sessions.some(s => s.refundPending === true);
              const makeupOnly = group.sessions.length > 0 && group.sessions.every(s => s.isMakeup === true); // 補課群組：只可取消補課、不可退費/暫停/請假
              const pDeadline = tsToDay(primary?.paymentDeadline);
              const pConfirmed = primary?.paymentConfirmed === true;
              const isRejected = primary?.paymentStatus === 'transfer_rejected';
              const awaitingPay = !pConfirmed && !!pDeadline && ['pending','pending_confirm'].includes(primary?.paymentStatus);
              // 候補自動遞補為正取：待選付款方式 / 已選待確認（無付款期限概念，獨立於上方 awaitingPay）
              const isPromoted = !!primary?.promotedAt && !pConfirmed && (primary?.enrollmentFee || 0) > 0;
              const promotedNeedsMethod = isPromoted && !primary?.paymentMethod;
              const promotedAwaitingConfirm = isPromoted && !!primary?.paymentMethod;
              // 選轉帳報名後系統應自動送出匯款資訊，若當下失敗（如網路異常）會卡在 paymentStatus:'pending'
              // 永遠不變、且完全沒有 transferRecords（管理員待收款清單看不到、也無從補正）。
              // 提供自行補填入口，避免無限期卡住（見 2026-08-14 周詠弈案例）。
              const needsInitialTransferInfo = !isWaitlistGroup && !isRejected && !isPromoted &&
                primary?.paymentMethod === 'transfer' && primary?.paymentStatus === 'pending' && (primary?.enrollmentFee || 0) > 0;
              return [sectionHeader, (
                <div key={groupKey} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:10 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8, cursor:'pointer' }}
                    onClick={() => setExpandedCourseId(isExpanded ? null : groupKey)}>
                    <div style={{ fontWeight:600, fontSize:15 }}>
                      {gymPrefix(group.gymId)}{tc(group.courseName)}
                      {hasFamily && enrolleeName && <span style={{ fontSize:11, fontWeight:600, color:'#185FA5', background:'#E6F1FB', padding:'2px 8px', borderRadius:10, marginLeft:8 }}>{enrolleeIcon} {enrolleeName}</span>}
                      {refundFrozen && <span style={{ fontSize:11, fontWeight:600, color:'#A32D2D', background:'#FCEBEB', padding:'2px 8px', borderRadius:10, marginLeft:8 }}>{t('退費審核中')}</span>}
                      {makeupOnly && <span style={{ fontSize:11, fontWeight:600, color:'#2D7D46', background:'#E6F4EB', padding:'2px 8px', borderRadius:10, marginLeft:8 }}>{t('補課')}</span>}
                    </div>
                    {isWaitlistGroup ? (
                      <span style={{ fontSize:11, background:'#FAEEDA', color:'#B5651D', padding:'2px 8px', borderRadius:10, fontWeight:600 }}>
                        {t('候補中')}{waitlistPos ? tt(`・第 ${waitlistPos} 位`, ` · #${waitlistPos}`, `・${waitlistPos}番目`) : ''}
                      </span>
                    ) : (
                      <span style={{ fontSize:11, background:'#E6F4EB', color:'#2D7D46', padding:'2px 8px', borderRadius:10, fontWeight:600 }}>
                        {t('已報名')}
                      </span>
                    )}
                  </div>

                  {/* 轉帳被退回：待補正 + 重新上傳（期限沿用原值、不延長） */}
                  {!isWaitlistGroup && isRejected && (
                    <div style={{ background:'#FCEBEB', border:'0.5px solid #F0C4C4', borderRadius:8, padding:'10px 12px', marginBottom:8, textAlign:'left' }}>
                      <div style={{ fontSize:12.5, color:'#A32D2D', fontWeight:600 }}>{t('轉帳被退回')}{primary?.paymentRejectReason ? `：${primary.paymentRejectReason}` : ''}</div>
                      <div style={{ fontSize:11.5, color:'#B5651D', marginTop:3, lineHeight:1.6 }}>
                        {pDeadline ? tt(`請於 ${pDeadline.format('YYYY-MM-DD HH:mm')} 前重新上傳轉帳，逾期未確認將自動取消報名。`, `Please re-upload your transfer proof before ${pDeadline.format('YYYY-MM-DD HH:mm')} — if not confirmed by then, the registration will be automatically cancelled.`, `${pDeadline.format('YYYY-MM-DD HH:mm')}までに振込証明を再アップロードしてください。期限内に確認できない場合、登録は自動的にキャンセルされます。`) : t('請重新上傳轉帳。')}
                      </div>
                      <button onClick={() => { setReuploadTarget({ enrollmentId: primary.id, courseName: group.courseName, amount: primary.enrollmentFee || 0, memberId: group.memberId, gymId: primary.gymId }); setReuploadData({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' }); setReuploadFile(null); }}
                        style={{ marginTop:8, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                        {t('重新上傳轉帳')}
                      </button>
                    </div>
                  )}
                  {/* 待付款倒數 */}
                  {!isWaitlistGroup && !isRejected && awaitingPay && (
                    <div style={{ background:'#FFF6E6', border:'0.5px solid #F0D9A0', borderRadius:8, padding:'9px 12px', marginBottom:8, textAlign:'left' }}>
                      <div style={{ fontSize:12, color:'#8B6914', lineHeight:1.6 }}>
                        ⏳ {primary?.paymentStatus === 'pending_confirm' ? t('轉帳待工作人員確認') : t('待付款')}：{tt(`請於 ${pDeadline.format('YYYY-MM-DD HH:mm')} 前完成付款，逾期未確認將自動取消報名、釋出名額。`, `Please complete payment before ${pDeadline.format('YYYY-MM-DD HH:mm')} — if not confirmed by then, the registration will be automatically cancelled and the spot released.`, `${pDeadline.format('YYYY-MM-DD HH:mm')}までにお支払いを完了してください。期限内に確認できない場合、登録は自動的にキャンセルされ、定員が解放されます。`)}
                      </div>
                    </div>
                  )}
                  {/* 候補自動遞補為正取：待選付款方式 */}
                  {promotedNeedsMethod && (
                    <div style={{ background:'#E6F1FB', border:'0.5px solid #C0DCF5', borderRadius:8, padding:'10px 12px', marginBottom:8, textAlign:'left' }}>
                      <div style={{ fontSize:12.5, color:'#185FA5', fontWeight:600 }}>🎉 {t('候補已遞補為正取！')}</div>
                      <div style={{ fontSize:11.5, color:'#185FA5', marginTop:3, lineHeight:1.6 }}>
                        {tt(`應繳 NT$${(primary.enrollmentFee || 0).toLocaleString()}，請選擇付款方式完成報名。`, `Amount due NT$${(primary.enrollmentFee || 0).toLocaleString()} — please select a payment method to complete your registration.`, `お支払い金額 NT$${(primary.enrollmentFee || 0).toLocaleString()}——お支払い方法を選択して登録を完了してください。`)}
                      </div>
                      <button onClick={() => { setReuploadTarget({ mode:'promoted', enrollmentId: primary.id, courseName: group.courseName, amount: primary.enrollmentFee || 0, memberId: group.memberId, gymId: primary.gymId }); setReuploadData({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' }); setReuploadFile(null); }}
                        style={{ marginTop:8, height:30, padding:'0 14px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                        {t('選擇付款方式')}
                      </button>
                    </div>
                  )}
                  {/* 候補自動遞補為正取：已選付款方式，待工作人員確認 */}
                  {promotedAwaitingConfirm && (
                    <div style={{ background:'#FFF6E6', border:'0.5px solid #F0D9A0', borderRadius:8, padding:'9px 12px', marginBottom:8, textAlign:'left' }}>
                      <div style={{ fontSize:12, color:'#8B6914', lineHeight:1.6 }}>
                        ⏳ {primary.paymentMethod === 'pay_therapist' ? tt(`候補已遞補為正取，費用 NT$${(primary.enrollmentFee || 0).toLocaleString()} 請於按摩當天直接交給按摩師。`, `Promoted from waitlist — please pay the therapist NT$${(primary.enrollmentFee || 0).toLocaleString()} directly on the day.`, `キャンセル待ちから繰り上がりました。料金 NT$${(primary.enrollmentFee || 0).toLocaleString()} は当日施術者へ直接お支払いください。`) : tt(`候補已遞補為正取，應繳 NT$${(primary.enrollmentFee || 0).toLocaleString()}，${primary.paymentMethod === 'cash' ? '請至櫃檯繳費' : '轉帳資訊已提交'}，待工作人員確認。`, `Promoted from waitlist — amount due NT$${(primary.enrollmentFee || 0).toLocaleString()}, ${primary.paymentMethod === 'cash' ? 'please pay at the front desk' : 'transfer info submitted'}, awaiting staff confirmation.`, `キャンセル待ちから繰り上がりました。お支払い金額 NT$${(primary.enrollmentFee || 0).toLocaleString()}、${primary.paymentMethod === 'cash' ? 'フロントでお支払いください' : '振込情報を送信済みです'}。スタッフの確認をお待ちください。`)}
                      </div>
                    </div>
                  )}
                  {/* 選轉帳報名後尚未收到匯款資訊（如報名當下自動提交失敗）：可自行補填，避免卡住無法被館方確認 */}
                  {needsInitialTransferInfo && (
                    <div style={{ background:'#FFF6E6', border:'0.5px solid #F0D9A0', borderRadius:8, padding:'10px 12px', marginBottom:8, textAlign:'left' }}>
                      <div style={{ fontSize:12.5, color:'#8B6914', fontWeight:600 }}>⚠️ {t('尚未收到您的匯款資訊')}</div>
                      <div style={{ fontSize:11.5, color:'#8B6914', marginTop:3, lineHeight:1.6 }}>
                        {tt(`應繳 NT$${(primary.enrollmentFee || 0).toLocaleString()}，您選擇的付款方式為轉帳，但系統尚未收到匯款資料，請填寫後我們將盡快為您確認收款。`, `Amount due NT$${(primary.enrollmentFee || 0).toLocaleString()} — you selected bank transfer, but we have not received your transfer details yet. Please fill them in and we will confirm payment as soon as possible.`, `お支払い金額 NT$${(primary.enrollmentFee || 0).toLocaleString()}。振込を選択されましたが、まだ振込情報を受信していません。ご入力いただければ速やかに入金確認いたします。`)}
                      </div>
                      <button onClick={() => { setReuploadTarget({ mode:'initial', enrollmentId: primary.id, courseName: group.courseName, amount: primary.enrollmentFee || 0, memberId: group.memberId, gymId: primary.gymId }); setReuploadData({ method:'transfer', paymentDate:'', bankLastFive:'', bankName:'' }); setReuploadFile(null); }}
                        style={{ marginTop:8, height:30, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                        {t('填寫轉帳資訊')}
                      </button>
                      {onlinePayEnabled && (
                        <button onClick={() => setPayFor({ enrollmentId: primary.id, fee: primary.enrollmentFee || 0, gymId: primary.gymId })}
                          style={{ marginTop:8, marginLeft:8, height:30, padding:'0 14px', borderRadius:6, background:'#fff', color:'#8B1A1A', border:'0.5px solid #8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                          {tt('改用線上付款（LINE Pay／街口）', 'Pay online instead (LINE Pay / JKOPay)', 'オンライン決済に切り替える（LINE Pay／街口）')}
                        </button>
                      )}
                    </div>
                  )}

                  {isWaitlistGroup ? (
                    <div style={{ fontSize:12, color:'#B5651D', marginBottom:8, lineHeight:1.6, textAlign:'left' }}>
                      {t('您已排入候補名單，等待正取名額釋出。遞補為正取後將另行通知您繳費；在此之前不需付款。')}
                    </div>
                  ) : (
                    <>
                      {(rangeStart || rangeEnd) && (
                        <div style={{ fontSize:12, color:'#666', marginBottom:4, textAlign:'left' }}>📅 {rangeStart} ～ {rangeEnd}</div>
                      )}
                      <div style={{ fontSize:12, color:'#999', marginBottom:8, cursor:'pointer' }}
                        onClick={() => setExpandedCourseId(isExpanded ? null : groupKey)}>
                        {tt(`共 ${confirmed.length + onLeave.length} 堂 · 剩餘 ${future.length} 堂`, `${confirmed.length + onLeave.length} classes total · ${future.length} remaining`, `全${confirmed.length + onLeave.length}回・残り${future.length}回`)}{!makeupOnly && !isWorkshop && <> · {tt(`已請假 ${onLeave.length} 堂 · `, `${onLeave.length} on leave · `, `欠席${onLeave.length}回・`)}<span style={{ color: leaveRemaining<=0?'#A32D2D':'#2D7D46', fontWeight:600 }}>{tt(`可請假剩餘 ${leaveRemaining} 次`, `${leaveRemaining} leave requests remaining`, `残り欠席可能回数 ${leaveRemaining}回`)}</span></>}
                        <span style={{ marginLeft:6, color:'#8B1A1A' }}>{isExpanded ? t('收合 ▲') : t('查看完整紀錄 ▼')}</span>
                      </div>
                      {!makeupOnly && (
                        <div style={{ fontSize:12, color:'#185FA5', marginBottom:8, cursor:'pointer', textAlign:'left' }}
                          onClick={(e) => { e.stopPropagation(); openRulesModal(group); }}>
                          📋 {tt(`課程規則（${isWorkshop ? '退費' : '請假/補課/退費'}）`, `Course Rules (${isWorkshop ? 'Refund' : 'Leave/Makeup/Refund'})`, `コース規則（${isWorkshop ? '返金' : '欠席・補講・返金'}）`)}
                        </div>
                      )}
                    </>
                  )}

                  {isWaitlistGroup ? (
                    <div style={{ display:'flex', gap:6, marginTop:8 }}>
                      <button onClick={() => setCancelWaitlistTarget(group)} disabled={loading}
                        style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', color:'#A32D2D', border:'0.5px solid #A32D2D', fontSize:11, cursor: loading?'not-allowed':'pointer' }}>
                        {t('取消候補')}
                      </button>
                    </div>
                  ) : makeupOnly ? (
                    <div style={{ fontSize:11, color:'#999', marginTop:8, textAlign:'left' }}>{t('補課場次：如無法出席請於上課一天前「取消補課」；不可申請退費／暫停／請假。')}</div>
                  ) : isWorkshop ? (
                    // 工作坊（單日場次）：暫停／轉讓對單場活動無意義，僅提供 取消報名(未付款、立即生效) 或 申請退費(已付款、依退費分級審核)
                    <div style={{ display:'flex', gap:6, marginTop:8 }}>
                      {pConfirmed ? (
                        <button onClick={() => setAdjustModal({ type:'refund', enrollmentId: group.courseId, courseName: group.courseName, memberId: group.memberId, paid: pConfirmed, paidOnline: primary?.paidOnline === true })}
                          disabled={!!adjType || refundFrozen}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', color: (adjType||refundFrozen) ? '#ccc' : '#A32D2D', border:`0.5px solid ${(adjType||refundFrozen) ? '#ccc' : '#A32D2D'}`, fontSize:11, cursor: (adjType||refundFrozen) ? 'not-allowed' : 'pointer' }}>
                          {refundFrozen ? t('退費審核中') : t('申請退費')}
                        </button>
                      ) : (
                        <button onClick={() => setCancelWorkshopTarget({ enrollmentId: confirmed[0]?.id, courseId: group.courseId, memberId: group.memberId, courseName: group.courseName })}
                          disabled={loading || !confirmed[0]?.id || !!adjType || refundFrozen}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', color: (!!adjType||refundFrozen) ? '#ccc' : '#A32D2D', border:`0.5px solid ${(!!adjType||refundFrozen) ? '#ccc' : '#A32D2D'}`, fontSize:11, cursor: loading?'not-allowed':'pointer' }}>
                          {t('取消報名')}
                        </button>
                      )}
                    </div>
                  ) : (
                  <div style={{ display:'flex', gap:6, marginTop:8 }}>
                    {(() => { const dis = !!adjType || refundFrozen; return (<>
                    <button onClick={() => setAdjustModal({ type:'refund', enrollmentId: group.courseId, courseName: group.courseName, memberId: group.memberId, paid: pConfirmed, paidOnline: primary?.paidOnline === true })}
                      disabled={dis}
                      style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', color: dis ? '#ccc' : '#A32D2D', border:`0.5px solid ${dis ? '#ccc' : '#A32D2D'}`, fontSize:11, cursor: dis ? 'not-allowed' : 'pointer' }}>
                      {refundFrozen ? t('退費審核中') : t('申請退費')}
                    </button>
                    <button onClick={() => setAdjustModal({ type:'pause', enrollmentId: group.courseId, courseName: group.courseName, memberId: group.memberId })}
                      disabled={dis}
                      style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', color: dis ? '#ccc' : '#8B6914', border:`0.5px solid ${dis ? '#ccc' : '#8B6914'}`, fontSize:11, cursor: dis ? 'not-allowed' : 'pointer' }}>
                      {adjType === 'pause' ? t('暫停審核中') : t('申請暫停')}
                    </button>
                    <button onClick={() => setAdjustModal({ type:'transfer', enrollmentId: group.courseId, courseName: group.courseName, memberId: group.memberId })}
                      disabled={dis}
                      style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', color: dis ? '#ccc' : '#185FA5', border:`0.5px solid ${dis ? '#ccc' : '#185FA5'}`, fontSize:11, cursor: dis ? 'not-allowed' : 'pointer' }}>
                      {adjType === 'transfer' ? t('轉讓審核中') : t('申請轉讓')}
                    </button>
                    </>); })()}
                  </div>
                  )}
                  {refundFrozen && (
                    <div style={{ background:'#FCEBEB', border:'0.5px solid #F0C4C4', borderRadius:8, padding:'9px 12px', marginTop:8, fontSize:12, color:'#A32D2D', textAlign:'left', lineHeight:1.6 }}>
                      {t('退費申請審核中：此課程的入場學員資格與上課、請假、補課、暫停等操作已暫停；若申請被退回將自動恢復。')}
                    </div>
                  )}

                  {!isExpanded && next && (
                    <div style={{ background:'#FBF5F5', borderRadius:8, padding:'8px 12px', marginBottom:10 }}>
                      <div style={{ fontSize:11, color:'#999', marginBottom:3 }}>{t('下一堂')}</div>
                      <div style={{ fontSize:13, fontWeight:500 }}>
                        {dayjs(next.date).format('MM/DD')}（{wdOf(next.date)}）{next.startTime}～{next.endTime}
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <div style={{ marginTop:4, marginBottom:10 }}>
                      {past.length > 0 && (
                        <div style={{ marginBottom:10 }}>
                          <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>{t('已上課')}</div>
                          {past.map(s => {
                            const a = attendedLabel(s);
                            return (
                              <div key={s.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4 }}>
                                <span style={{ fontSize:12 }}>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）{s.startTime}～{s.endTime}</span>
                                <span style={{ fontSize:10, fontWeight:600, color:a.color, background:a.bg, padding:'2px 7px', borderRadius:8 }}>{a.text}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {closureCancelled.length > 0 && (
                        <div style={{ marginBottom:10 }}>
                          <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>{t('停課')}</div>
                          {closureCancelled.sort((a,b) => b.date.localeCompare(a.date)).map(s => (
                            <div key={s.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4 }}>
                              <span style={{ fontSize:12 }}>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）{s.startTime}～{s.endTime}</span>
                              <span style={{ fontSize:10, fontWeight:600, color:'#A32D2D', background:'#FCEBEB', padding:'2px 7px', borderRadius:8 }}>{t('停課')}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {onLeave.length > 0 && (
                        <div style={{ marginBottom:10 }}>
                          <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>{t('已請假')}</div>
                          {onLeave.sort((a,b) => b.date.localeCompare(a.date)).map(s => {
                            const notStarted = s.date >= dayjs().format('YYYY-MM-DD'); // 課未開始才可取消請假（後端權威再驗上課時間/名額）
                            return (
                            <div key={s.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4, gap:6, flexWrap:'wrap' }}>
                              <span style={{ fontSize:12 }}>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）{s.startTime}～{s.endTime}</span>
                              <span style={{ display:'flex', alignItems:'center', gap:6 }}>
                                <span style={{ fontSize:10, fontWeight:600, color:'#854F0B', background:'#FAEEDA', padding:'2px 7px', borderRadius:8 }}>{t('請假')}{s.leaveReason ? `：${s.leaveReason}` : ''}</span>
                                {notStarted && !refundFrozen && (
                                  <button onClick={() => setCancelLeaveTarget({ enrollmentId: s.id, memberId: group.memberId, dateLabel: `${dayjs(s.date).format('MM/DD')} ${s.startTime}～${s.endTime}` })}
                                    style={{ height:22, padding:'0 8px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:10, cursor:'pointer' }}>{t('取消請假')}</button>
                                )}
                              </span>
                            </div>
                            );
                          })}
                        </div>
                      )}

                      {future.length > 0 && (
                        <div>
                          <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>{t('未來場次')}</div>
                          {future.map(s => (
                            <div key={s.id} style={{ padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4 }}>
                              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                <span style={{ fontSize:12 }}>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）{s.startTime}～{s.endTime}</span>
                                {s.isMakeup ? (
                                  <span style={{ display:'flex', alignItems:'center', gap:6, flexShrink:0 }}>
                                    <span style={{ fontSize:10, fontWeight:600, color:'#2D7D46', background:'#E6F4EB', padding:'2px 7px', borderRadius:8 }}>{t('補課')}</span>
                                    {dayjs().format('YYYY-MM-DD') < s.date && (
                                      <button onClick={() => setCancelMakeupTarget({ enrollmentId: s.id, memberId: group.memberId, dateLabel: `${dayjs(s.date).format('MM/DD')} ${s.startTime}～${s.endTime}` })}
                                        style={{ height:24, padding:'0 9px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:11, cursor:'pointer' }}>{t('取消補課')}</button>
                                    )}
                                  </span>
                                ) : leavingId !== s.id && !refundFrozen && !isWorkshop && (
                                  <button onClick={() => setLeavingId(s.id)}
                                    style={{ height:24, padding:'0 9px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:11, cursor:'pointer' }}>
                                    {t('申請請假')}
                                  </button>
                                )}
                              </div>
                              {leavingId === s.id && !refundFrozen && !isWorkshop && (
                                <div style={{ marginTop:6 }}>
                                  <input value={leaveReason} onChange={ev => setLeaveReason(ev.target.value)}
                                    placeholder={t('請假原因')}
                                    style={{ width:'100%', height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:12, outline:'none', boxSizing:'border-box', marginBottom:6, color:'#1a1a1a' }}/>
                                  <div style={{ display:'flex', gap:6 }}>
                                    <button onClick={() => { setLeavingId(null); setLeaveReason(''); }}
                                      style={{ flex:1, height:28, borderRadius:6, background:'#f5f5f5', border:'none', fontSize:11, cursor:'pointer' }}>{t('取消')}</button>
                                    <button onClick={() => {
                                        if (!leaveReason.trim()) { showMsg(t('請填寫請假原因'), 'red'); return; }
                                        // 超過補課上限：仍可請假但不產生補課資格 → 先跳提醒框
                                        if (leaveRemaining <= 0) setOverLimitConfirm({ enrollmentId: s.id, memberId: group.memberId, leaveLimit });
                                        else handleLeave(s.id, group.memberId);
                                      }} disabled={loading}
                                      style={{ flex:1, height:28, borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>{t('確認請假')}</button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {!isExpanded && next && !refundFrozen && !isWorkshop && leavingId === next.id ? (
                    <div>
                      <input value={leaveReason} onChange={ev => setLeaveReason(ev.target.value)}
                        placeholder={t('請假原因（下一堂）')}
                        style={{ width:'100%', height:34, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', marginBottom:6, color:'#1a1a1a' }}/>
                      <div style={{ display:'flex', gap:6 }}>
                        <button onClick={() => { setLeavingId(null); setLeaveReason(''); }}
                          style={{ flex:1, height:32, borderRadius:6, background:'#f5f5f5', border:'none', fontSize:12, cursor:'pointer' }}>{t('取消')}</button>
                        <button onClick={() => handleLeave(next.id, group.memberId)} disabled={loading}
                          style={{ flex:1, height:32, borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>{t('確認請假')}</button>
                      </div>
                    </div>
                  ) : !isExpanded && next && !refundFrozen && (
                    next.isMakeup ? (
                      dayjs().format('YYYY-MM-DD') < next.date ? (
                        <button onClick={() => setCancelMakeupTarget({ enrollmentId: next.id, memberId: group.memberId, dateLabel: `${dayjs(next.date).format('MM/DD')} ${next.startTime}～${next.endTime}` })}
                          style={{ width:'100%', height:32, borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:12, cursor:'pointer' }}>
                          {t('取消補課（下一堂）')}
                        </button>
                      ) : null
                    ) : !isWorkshop ? (
                    <button onClick={() => setLeavingId(next.id)}
                      style={{ width:'100%', height:32, borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:12, cursor:'pointer' }}>
                      {t('申請請假（下一堂）')}
                    </button>
                    ) : null
                  )}
                </div>
              )].filter(Boolean);
            });
          })()}
        </div>
      )}

      {/* 報名 Modal */}
      {showEnrollModal && enrollSession && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', width:'100%', maxHeight:'90vh', display:'flex', flexDirection:'column' }}>
            {/* Header */}
            <div style={{ padding:'16px 20px 12px', borderBottom:'0.5px solid #F0E8E8', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4 }}>
                <div style={{ fontWeight:600, fontSize:15 }}>{enrollSession.isWaitlist ? t('候補報名') : t('確認報名')} — {tc(selectedCourse?.name)}</div>
                <button onClick={resetEnrollModal} style={{ background:'none', border:'none', fontSize:20, color:'#999', cursor:'pointer' }}>✕</button>
              </div>
              <div style={{ display:'flex', gap:6 }}>
                {enrollStepKeys.map((_,i) => (
                  <div key={i} style={{ flex:1, height:3, borderRadius:2, background: enrollStep > i+1 ? '#2D7D46' : enrollStep === i+1 ? '#8B1A1A' : '#E8D5D5' }} />
                ))}
              </div>
              <div style={{ fontSize:11, color:'#999', marginTop:4, textAlign:'center' }}>{tt(`步驟 ${enrollStep} / ${enrollStepKeys.length}`, `Step ${enrollStep} / ${enrollStepKeys.length}`, `ステップ ${enrollStep} / ${enrollStepKeys.length}`)}</div>
            </div>

            {/* Scrollable content */}
            <div style={{ overflowY:'auto', flex:1, padding:'16px 20px' }}>

            {targetUnder4 && (
              <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#B3261E', textAlign:'left' }}>
                {tt(`${enrollTarget?.name || t('報名對象')} 未滿 4 歲，無法報名課程。`, `${enrollTarget?.name || 'The registrant'} is under 4 years old and cannot register for courses.`, `${enrollTarget?.name || '登録対象'}は4歳未満のため、コースに登録できません。`)}
              </div>
            )}
            {youthAgeBlocked && (
              <div style={{ background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:10, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#B3261E', textAlign:'left' }}>
                {tt(`此課程限未滿 18 歲學員報名。${enrollTarget?.name || t('報名對象')} 不符資格，請切換成正確的子女帳號。`, `This course is limited to students under 18. ${enrollTarget?.name || 'The registrant'} does not qualify — please switch to the correct child's account.`, `このコースは18歳未満限定です。${enrollTarget?.name || '登録対象'}は対象外です。正しいお子様のアカウントに切り替えてください。`)}
              </div>
            )}

            {/* Step 1: 付款資訊 */}
            {enrollStepKey === 'pay' && (<>
              {/* 為誰報名 */}
              {familyMembers.length > 0 && (
                <div style={{ marginBottom:14 }}>
                  <div style={{ fontSize:12, color:'#666', marginBottom:8 }}>{t('為誰報名')}</div>
                  <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                    <button onClick={()=>setEnrollForMemberId(null)}
                      style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${!enrollForMemberId?'#8B1A1A':'#E8D5D5'}`, background:!enrollForMemberId?'#FBF5F5':'#fff', color:!enrollForMemberId?'#8B1A1A':'#666', fontSize:12, cursor:'pointer', fontWeight:!enrollForMemberId?600:400 }}>
                      👤 {member?.name}{t('（本人）')}
                    </button>
                    {familyMembers.map(c=>(
                      <button key={c.id} onClick={()=>setEnrollForMemberId(c.id)}
                        style={{ padding:'6px 14px', borderRadius:20, border:`1.5px solid ${enrollForMemberId===c.id?'#8B1A1A':'#E8D5D5'}`, background:enrollForMemberId===c.id?'#FBF5F5':'#fff', color:enrollForMemberId===c.id?'#8B1A1A':'#666', fontSize:12, cursor:'pointer', fontWeight:enrollForMemberId===c.id?600:400 }}>
                        {c.gender==='male'?'👦':c.gender==='female'?'👧':'🧒'} {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:14 }}>
                <div style={{ fontSize:12, color:'#666' }}>
                  {enrollForMemberId ? tt(`報名人：${familyMembers.find(c=>c.id===enrollForMemberId)?.name} ｜ `, `Registrant: ${familyMembers.find(c=>c.id===enrollForMemberId)?.name} | `, `登録者：${familyMembers.find(c=>c.id===enrollForMemberId)?.name} ｜ `) : ''}
                  {dayjs(enrollSession.date).format('MM/DD')}（{wdOf(enrollSession.date)}）{enrollSession.startTime && enrollSession.endTime ? ` ${enrollSession.startTime}～${enrollSession.endTime}` : ''}
                </div>
              </div>
              {enrollSession.isWaitlist ? (
                <div style={{ background:'#F3E0E0', borderRadius:8, padding:'12px 14px', fontSize:13, color:'#8B1A1A', lineHeight:1.8, textAlign:'left' }}>
                  {tt('此班正取已額滿，您將加入', 'This class is full — you will be added to the ', 'このクラスは満員のため、')}<b>{t('候補名單')}</b>{tt('。', '.', 'に登録されます。')}<br/>
                  {tt('候補期間', 'While waitlisted, ', 'キャンセル待ち中は')}<b>{t('不需付款')}</b>{tt('；待有名額遞補為正取後，我們會另行通知您繳費，屆時再選擇付款方式。', ' is required; once a spot opens up, we will notify you to pay and you can choose a payment method then.', 'は不要です。空きが出た際にお支払いについてご連絡し、その時点でお支払い方法を選択いただけます。')}
                  {(enrollSession?.fee ?? selectedCourse?.price) != null ? <><br/><span style={{ fontSize:12, color:'#999' }}>{tt(`遞補後費用約 NT$${((enrollSession?.fee ?? selectedCourse?.price) || 0).toLocaleString()}（依實際堂數計算）`, `Estimated fee after promotion: NT$${((enrollSession?.fee ?? selectedCourse?.price) || 0).toLocaleString()} (based on actual sessions remaining)`, `繰り上がり後の料金目安：NT$${((enrollSession?.fee ?? selectedCourse?.price) || 0).toLocaleString()}（実際の受講回数により算出）`)}</span></> : null}
                </div>
              ) : (<>
              {!enrollSession.isCourse && !teamFor(selectedCourse, enrollSession?.date) && selectedCourse?.partnerGymPrice != null && partnerGymList.length > 0 && (
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>{tt(`友館隊員優惠（NT$${selectedCourse.partnerGymPrice}，選填）`, `Partner Gym Team Discount (NT$${selectedCourse.partnerGymPrice}, optional)`, `提携ジムチーム会員割引（NT$${selectedCourse.partnerGymPrice}、任意）`)}</label>
                  <select value={enrollPartnerGymId} onChange={e=>setEnrollPartnerGymId(e.target.value)}
                    style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}>
                    <option value=''>{t('不使用（非友館隊員）')}</option>
                    {partnerGymList.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  <div style={{ fontSize:11, color:'#999', marginTop:5, lineHeight:1.6 }}>{t('選擇後套用友館價，報名時將由館方依友館提供名單核對；如未在名單內，館方會將費用改回一般價。')}</div>
                </div>
              )}
              <PaymentPlanChoice mode="session"
                sessionDates={sessions.filter(s => s.courseId === selectedCourse?.id && s.status !== 'cancelled' && s.date >= dayjs().format('YYYY-MM-DD')).map(s => s.date).sort()}
                installment={selectedCourse?.installment} price={workshopEffectiveFee()}
                plan={enrollPlan} hideMethod onChange={({ plan }) => setEnrollPlan(plan)} />
              {teamFor(selectedCourse, enrollSession?.date) && Number(selectedCourse?.teamDepositAmount) > 0 && (
                <div style={{ background:'#FFF8E6', border:'0.5px solid #F5D87A', borderRadius:8, padding:'10px 12px', marginBottom:12, fontSize:12, color:'#8B6914', lineHeight:1.7, textAlign:'left' }}>
                  {tt('本次報名須另收', 'This registration also requires a ', '今回の登録には別途')}<b>{tt(`保證金 NT$${Number(selectedCourse.teamDepositAmount).toLocaleString()}`, `deposit of NT$${Number(selectedCourse.teamDepositAmount).toLocaleString()}`, `保証金 NT$${Number(selectedCourse.teamDepositAmount).toLocaleString()}`)}</b>{tt('，', ', which will be ', 'が必要です。')}<b>{tt('當天報到後全額退還', 'fully refunded upon check-in on the day', '当日の受付後に全額返金')}</b>{tt('；未出席則保證金沒收。', '; the deposit will be forfeited if you do not attend.', '。欠席の場合、保証金は返金されません。')}
                </div>
              )}
              {isMassageName(selectedCourse?.name) ? (
                <div style={{ background:'#FFF6E9', border:'0.5px solid #E0C08A', borderRadius:10, padding:'12px 14px', marginBottom:12, fontSize:13, color:'#6B4E16', lineHeight:1.8, textAlign:'left' }}>
                  <div style={{ fontWeight:700, color:'#8B1A1A', marginBottom:4 }}>{tt(`費用 NT$${(workshopEffectiveFee() ?? 0).toLocaleString()}`, `Fee: NT$${(workshopEffectiveFee() ?? 0).toLocaleString()}`, `料金 NT$${(workshopEffectiveFee() ?? 0).toLocaleString()}`)}</div>
                  {tt('費用請於按摩當天直接以現金交給按摩師，紅石僅協助預約登記，不代收費用，報名時不需轉帳或上傳資料。', 'Please pay the therapist directly in cash on the day of your massage. RedRock only handles the booking and does not collect payment — no transfer or upload is needed.', '料金はマッサージ当日に施術者へ現金で直接お支払いください。紅石は予約の受付のみを行い、料金はお預かりしません（振込・アップロードは不要です）。')}
                </div>
              ) : <PaymentSection
                value={paymentData}
                methods={selectedCourse?.paymentMethods?.length ? selectedCourse.paymentMethods : ['cash','transfer']} /* 課程端隱藏電子支付；課程可覆寫(如運動按摩只現金) */
                onChange={d => { setPaymentData(d); setPaymentMethod(d.method); }}
                amount={(() => {
                  const full = workshopEffectiveFee() ?? 0;
                  const fp = (selectedCourse?.installment?.periods||[])[0]?.percent;
                  const feeToPay = (enrollPlan==='installment' && fp) ? Math.round(full*(Number(fp)||0)/100) : full;
                  const deposit = (teamFor(selectedCourse, enrollSession?.date) && Number(selectedCourse?.teamDepositAmount)) || 0;
                  return feeToPay + deposit; // 保證金一律全額隨本次繳清，不併入分期
                })()}
                bankInfo={(() => { const bk = bankAccounts[selectedCourse?.gymId || enrollSession?.gymId || gymId]; return bk ? { bankName: bk.bankName, branch: bk.branch||'', account: bk.accountNumber, accountName: bk.accountName } : null; })()}
              />}
              {!isMassageName(selectedCourse?.name) && (paymentData.method==='cash'||paymentData.method==='transfer') && (
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{t('上傳匯款截圖（選填）')}</label>
                  <input type="file" accept="image/*" onChange={e => setScreenshot(e.target.files[0])} style={{ fontSize:12, width:'100%' }}/>
                  {screenshot && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>✓ {screenshot.name}</div>}
                </div>
              )}
              </>)}
            </>)}

            {/* Step 2: 健康備註 + 得知管道 */}
            {enrollStepKey === 'health' && (<>
              {selectedCourse?.collectGenderAge && (
                <div style={{ display:'flex', gap:10, marginBottom:14 }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <label style={{ fontSize:12, color:'#333', fontWeight:500, display:'block', marginBottom:6 }}>{t('性別 *')}</label>
                    <select value={massageGender} onChange={e=>setMassageGender(e.target.value)} style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}>
                      <option value="">{t('請選擇')}</option><option value="male">{t('男')}</option><option value="female">{t('女')}</option>
                    </select>
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <label style={{ fontSize:12, color:'#333', fontWeight:500, display:'block', marginBottom:6 }}>{t('年齡 *')}</label>
                    <input type="number" min="0" value={massageAge} onChange={e=>setMassageAge(e.target.value)} placeholder={t('歲')} style={{ width:'100%', height:40, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                  </div>
                </div>
              )}
              {selectedCourse?.enrollNoteLabel && (
                <div style={{ marginBottom:14 }}>
                  <label style={{ fontSize:12, color:'#333', fontWeight:500, display:'block', marginBottom:6 }}>{selectedCourse.enrollNoteLabel}{selectedCourse.enrollNoteRequired && ' *'}</label>
                  <textarea value={massageNote} onChange={e=>setMassageNote(e.target.value)} rows={3}
                    placeholder={t('請具體描述，供講師事先準備')} style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#FFF9F0', color:'#1a1a1a' }}/>
                </div>
              )}
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#333', fontWeight:500, display:'block', marginBottom:6 }}>{t('健康狀況備註')}</label>
                <div style={{ fontSize:11, color:'#999', marginBottom:8 }}>{t('請告知教練您的體能、健康狀況或需注意事項（選填）')}</div>
                <textarea value={healthNote} onChange={e => setHealthNote(e.target.value)} rows={4}
                  placeholder={t('例：膝蓋舊傷、腰椎問題、無特殊狀況...')}
                  style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
              </div>
              <div>
                <label style={{ fontSize:12, color:'#333', fontWeight:500, display:'block', marginBottom:8 }}>{t('如何得知本課程？')}<span style={{ color:'#999', fontWeight:400 }}>{t('（可複選）')}</span></label>
                <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
                  {['親友介紹','Facebook粉絲頁','臉書社團','網路搜尋','櫃檯人員介紹','傳單','參加過紅石課程','參加紅石體驗'].map(src => {
                    const checked = referralSources.includes(src);
                    return (
                    <label key={src} style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:8, border:`0.5px solid ${checked?'#8B1A1A':'#E8D5D5'}`, background: checked?'#FBF5F5':'#fff', cursor:'pointer', fontSize:13 }}>
                      <input type="checkbox" value={src} checked={checked}
                        onChange={() => setReferralSources(prev => prev.includes(src) ? prev.filter(s => s !== src) : [...prev, src])}
                        style={{ accentColor:'#8B1A1A' }}/>
                      {t(src)}
                    </label>
                    );
                  })}
                </div>
              </div>
            </>)}

            {/* Step 3: 規則確認 */}
            {enrollStepKey === 'rules' && (<>
              {selectedCourse.type !== 'workshop' && (<>
              <div style={{ marginBottom:16 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>📋 {t('課程請假、補課方式')}</div>
                <LeaveMakeupRulesBox course={selectedCourse}/>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${confirmedLeavePolicy?'#2D7D46':'#E8D5D5'}`, background: confirmedLeavePolicy?'#E6F4EB':'#fff', cursor:'pointer' }}>
                  <input type="checkbox" checked={confirmedLeavePolicy} onChange={e => setConfirmedLeavePolicy(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color: confirmedLeavePolicy?'#2D7D46':'#444' }}>{t('我已了解課程請假/補課方式')}</span>
                </label>
              </div>
              {/* 工作坊沒有依法令事由申請展延/退費的正式流程（可無條件依距開課天數比例退費），
                  此段僅適用有請假/補課制度的週課，見下方 RefundRulesBox 的工作坊專屬退費說明。 */}
              <div style={{ marginBottom:16 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>📝 {t('展延、退費申請')}</div>
                <ExtensionRefundApplicationBox/>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${confirmedExtensionPolicy?'#2D7D46':'#E8D5D5'}`, background: confirmedExtensionPolicy?'#E6F4EB':'#fff', cursor:'pointer' }}>
                  <input type="checkbox" checked={confirmedExtensionPolicy} onChange={e => setConfirmedExtensionPolicy(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color: confirmedExtensionPolicy?'#2D7D46':'#444' }}>{t('我已了解展延、退費申請規定')}</span>
                </label>
              </div>
              </>)}
              <div>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>💰 {t('退費方式')}{selectedCourse.type !== 'workshop' ? t('（依法令規定）') : ''}</div>
                <RefundRulesBox course={selectedCourse}/>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${confirmedRefundPolicy?'#2D7D46':'#E8D5D5'}`, background: confirmedRefundPolicy?'#E6F4EB':'#fff', cursor:'pointer' }}>
                  <input type="checkbox" checked={confirmedRefundPolicy} onChange={e => setConfirmedRefundPolicy(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color: confirmedRefundPolicy?'#2D7D46':'#444' }}>{t('我已了解退費方式')}</span>
                </label>
              </div>
            </>)}

            {/* Step: 合約條款（完整內容，僅週課出現；工作坊不產生合約書、無此步驟） */}
            {enrollStepKey === 'contract' && (<>
              <div style={{ marginBottom:16 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:6 }}>📜 {t('課程服務同意書 完整條款內容')}</div>
                <div style={{ fontSize:11, color:'#999', marginBottom:10, textAlign:'left' }}>
                  {tt('以下為「紅石攀岩館 抱石課程服務同意書」完整內容（符合111年體育局所制定定型化契約內容相關規範），請詳閱後勾選同意；完整合約書將於報名完成後以 PDF 寄送至您的信箱留存。', 'The following is the full text of the "RedRock Climbing Gym Bouldering Course Service Agreement" (in compliance with the standard contract regulations set by the Sports Administration in 2022). Please read it in full and check the box to agree; a complete copy of the contract will be emailed to you as a PDF after registration.', '以下は「レッドロッククライミングジム ボルダリングコースサービス同意書」の全文です（2022年にスポーツ庁が定めた定型約款規則に準拠）。内容をよくお読みの上、同意にチェックしてください。登録完了後、完全な契約書のPDFがメールで送付されます。')}
                </div>
                <div style={{ fontWeight:600, fontSize:12, marginBottom:6, color:'#666' }}>{t('場館合約基本資料')}</div>
                <GymContractInfoBox contract={gymContracts[selectedCourse?.gymId]}/>
                <FullContractTermsBox course={selectedCourse} text={(getMemberLang() === 'en' ? contractTerms.courseEn : getMemberLang() === 'ja' ? contractTerms.courseJa : '') || contractTerms.course}/>
                <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${confirmedContractTerms?'#2D7D46':'#E8D5D5'}`, background: confirmedContractTerms?'#E6F4EB':'#fff', cursor:'pointer', marginTop:10 }}>
                  <input type="checkbox" checked={confirmedContractTerms} onChange={e => setConfirmedContractTerms(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
                  <span style={{ fontSize:13, fontWeight:500, color: confirmedContractTerms?'#2D7D46':'#444' }}>{t('我已詳閱並同意本課程服務同意書之完整條款內容')}</span>
                </label>
              </div>
            </>)}

            {/* Step 4: 肖像授權 */}
            {enrollStepKey === 'sign' && (<>
              <div style={{ background:'#FBF5F5', borderRadius:8, padding:'12px 14px', marginBottom:16, fontSize:12, color:'#444', lineHeight:1.8 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:6 }}>{t('【肖像權授權同意聲明】')}</div>
                {tt('本課程進行期間，紅石攀岩館將不定期進行拍攝或攝影。學員報名本課程，即視為同意授權紅石攀岩館得將含有學員肖像之照片、影像及聲音，基於課程招生或活動宣傳目的，進行編輯、重製，並公開發表於官方網站、社群平台等宣傳管道。若有不便入鏡之需求，請於課程開始時主動告知。', 'RedRock Climbing Gym will periodically take photos or videos during this course. By registering, students are deemed to authorize RedRock Climbing Gym to edit and reproduce photos, videos, and audio containing their likeness, for the purposes of course promotion and event publicity, and to publish them on the official website, social media, and other promotional channels. If you would prefer not to be photographed, please inform us at the start of the course.', '本コース期間中、レッドロッククライミングジムは随時、写真撮影・録画を行います。本コースに登録することで、学生の肖像を含む写真・映像・音声を、コース募集や広報目的で編集・複製し、公式サイトやSNSなどの宣伝媒体で公開することに同意したものとみなします。撮影を希望されない場合は、コース開始時にお申し出ください。')}
              </div>
              <div style={{ marginBottom:16 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('本人簽名（請以正楷書寫）')}</label>
                <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', overflow:'hidden' }}>
                  <SignaturePad ref={courseSigRef} height={200}/>
                </div>
                <div style={{ display:'flex', gap:8, marginTop:6 }}>
                  <button type="button" onClick={()=>{ courseSigRef.current?.clear(); setPortraitSig(null); }} style={{ height:26, padding:'0 10px', borderRadius:6, background:'#FBF5F5', color:'#666', border:'0.5px solid #E8D5D5', fontSize:11, cursor:'pointer' }}>{t('清除')}</button>
                  <button type="button" onClick={()=>{
                    if (courseSigRef.current?.isTooSimple()) { showMsg(t('簽名過於簡單，請以正楷書寫完整姓名'), 'red'); return; }
                    setPortraitSig(courseSigRef.current?.toDataURL()||null);
                  }} style={{ height:26, padding:'0 10px', borderRadius:6, background:'#2D7D46', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>{t('儲存簽名')}</button>
                </div>
                {portraitSig && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>✓ {t('已儲存')}</div>}
              </div>
              {targetIsMinor && (
                <div>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('法定代理人簽名（報名對象未滿 18 歲必填）')}</label>
                  <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', overflow:'hidden' }}>
                    <SignaturePad ref={courseGuardianSigRef} height={200}/>
                  </div>
                  <div style={{ display:'flex', gap:8, marginTop:6 }}>
                    <button type="button" onClick={()=>{ courseGuardianSigRef.current?.clear(); setGuardianSig(null); }} style={{ height:26, padding:'0 10px', borderRadius:6, background:'#FBF5F5', color:'#666', border:'0.5px solid #E8D5D5', fontSize:11, cursor:'pointer' }}>{t('清除')}</button>
                    <button type="button" onClick={()=>{
                      if (courseGuardianSigRef.current?.isTooSimple()) { showMsg(t('簽名過於簡單，請以正楷書寫完整姓名'), 'red'); return; }
                      setGuardianSig(courseGuardianSigRef.current?.toDataURL()||null);
                    }} style={{ height:26, padding:'0 10px', borderRadius:6, background:'#2D7D46', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>{t('儲存簽名')}</button>
                  </div>
                  {guardianSig && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>✓ {t('法定代理人已儲存')}</div>}
                </div>
              )}
            </>)}

            </div>

            {/* Footer buttons */}
            <div style={{ padding:'12px 20px', borderTop:'0.5px solid #F0E8E8', flexShrink:0, display:'flex', gap:8 }}>
              {enrollStep > 1 && (
                <button onClick={() => setEnrollStep(s => s-1)}
                  style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>{t('← 上一步')}</button>
              )}
              {(() => {
                const _lastStep = enrollStepKeys.length;
                // 逐步驗證：抽成單一函式供「下一步」與「確認報名」兩個按鈕共用（原本兩處各自複製一份同樣的
                // 檢查，改一處容易漏改另一處——見本專案歷次「同段邏輯平行複製」教訓，此次順手收斂）。
                const _validateStep = () => {
                  if (enrollStepKey === 'health') {
                    if (selectedCourse?.collectGenderAge && (!massageGender || !massageAge)) { showMsg(t('請填寫性別與年齡'), 'red'); return false; }
                    if (selectedCourse?.enrollNoteRequired && !massageNote.trim()) { showMsg(tt(`請填寫「${selectedCourse.enrollNoteLabel || t('備註')}」`, `Please fill in "${selectedCourse.enrollNoteLabel || 'Notes'}"`, `「${selectedCourse.enrollNoteLabel || '備考'}」を入力してください`), 'red'); return false; }
                  }
                  // 工作坊沒有「展延、退費申請」與「請假/補課」段落（上方 UI 已隱藏），驗證同步跳過這兩項。
                  if (enrollStepKey === 'rules' && (!confirmedRefundPolicy || (selectedCourse.type !== 'workshop' && (!confirmedExtensionPolicy || !confirmedLeavePolicy)))) {
                    showMsg(selectedCourse.type === 'workshop' ? t('請確認退費方式') : t('請確認請假、展延與退費方式'), 'red'); return false;
                  }
                  if (enrollStepKey === 'contract' && !confirmedContractTerms) {
                    showMsg(t('請詳閱並勾選同意課程服務同意書之完整條款內容'), 'red'); return false;
                  }
                  return true;
                };
                const _sigOk = selectedCourse?.skipSignature || (portraitSig && (!targetIsMinor || guardianSig));
                const _submitDisabled = loading || targetUnder4 || youthAgeBlocked || !_sigOk;
                return enrollStep < _lastStep ? (
                  <button onClick={() => {
                    if (!_validateStep()) return;
                    setEnrollStep(s => s+1);
                  }}
                    style={{ flex:2, height:44, borderRadius:10, background:'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                    {t('下一步 →')}
                  </button>
                ) : (
                  <button onClick={() => {
                    if (!_validateStep()) return;
                    handleEnroll();
                  }} disabled={_submitDisabled}
                    style={{ flex:2, height:44, borderRadius:10, background: _submitDisabled ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor: _submitDisabled ? 'not-allowed' : 'pointer' }}>
                    {loading ? t('送出中...') : (enrollSession.isWaitlist ? t('✓ 確認加入候補') : t('✓ 確認報名'))}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

            {/* 補課 Modal */}
      {showMakeupModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center', overflow:'hidden' }}>
          <div style={{ background:'#fff', borderRadius:'16px 16px 0 0', padding:24, width:'100%', maxWidth:'100vw', maxHeight:'80vh', overflowY:'auto', boxSizing:'border-box' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <div style={{ fontWeight:600, fontSize:16 }}>{t('選擇補課場次')}</div>
              <button onClick={() => setShowMakeupModal(false)} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
            </div>
            <div style={{ fontSize:12, color:'#666', marginBottom:14, textAlign:'left' }}>
              {selectedMakeup?.courseName ? <>{tt(`此補課券來自「${tc(selectedMakeup.courseName)}」，`, `This makeup credit is from "${tc(selectedMakeup.courseName)}", `, `この補講券は「${tc(selectedMakeup.courseName)}」からのものです。`)}</> : null}
              {tt('可補課至', 'You can make up at sessions of ', '')}<b>{t('同補課類型')}</b>{tt('的班別場次。', ' classes.', 'の同じ補講タイプのクラスで補講できます。')}
              {(() => {
                const names = [...new Set(makeupSessions.map(s => s.categoryName).filter(Boolean))];
                return names.length ? <div style={{ marginTop:4, color:'#8B1A1A' }}>{tt(`可補課班別：${names.join('、')}`, `Available classes: ${names.join(', ')}`, `補講可能なクラス：${names.join('、')}`)}</div> : null;
              })()}
              <div style={{ marginTop:6, color:'#999' }}>⚠️ {tt('目標梯次須等', 'The target session becomes available for makeup requests only after ', '対象の期は')}<b>{tt('第一堂課正式開始後', 'its first class has officially started', '第1回の授業が正式に開始した後')}</b>{tt('才開放補課申請，避免佔用該梯次尚在報名中的正式名額；尚未開課的場次會標示「尚未開課」。', ', to avoid taking a confirmed spot that is still open for regular registration. Sessions that have not yet started will be marked "Not Yet Started".', 'にのみ補講申請が可能です（募集中の正規枠を圧迫しないため）。まだ開始していない回は「未開講」と表示されます。')}</div>
            </div>
            {makeupLoading && (
              <div style={{ textAlign:'center', padding:32, color:'#999', fontSize:13 }}>{t('載入中…')}</div>
            )}
            {!makeupLoading && makeupError && (
              <div style={{ textAlign:'center', padding:32 }}>
                <div style={{ color:'#A32D2D', fontSize:13, marginBottom:12 }}>{makeupError}</div>
                <button onClick={() => openMakeupModal(selectedMakeup)}
                  style={{ height:34, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
                  {t('重新載入')}
                </button>
              </div>
            )}
            {kidsComps.length > 0 && (
              <div style={{ background:'#FFF8E6', border:'0.5px solid #F5D87A', borderRadius:10, padding:'12px 14px', marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:600, color:'#854F0B', marginBottom:6 }}>🏆 {tt('也可以用補課券抵兒童賽報名費', 'Or use this credit for a kids competition', 'このチケットは子ども大会の参加費にも充当できます')}</div>
                {kidsComps.map(c => (
                  <div key={c.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, marginTop:6 }}>
                    <div style={{ fontSize:13, fontWeight:500, textAlign:'left' }}>{tc(c.name)}</div>
                    <button onClick={() => { setShowMakeupModal(false); navigate(`/member/competitions?comp=${c.id}`); }}
                      style={{ height:32, padding:'0 12px', borderRadius:8, background:'#854F0B', color:'#fff', border:'none', fontSize:12, cursor:'pointer', flexShrink:0 }}>
                      {tt('報名比賽', 'Register', '参加申込')}
                    </button>
                  </div>
                ))}
                <div style={{ fontSize:11, color:'#999', marginTop:8, textAlign:'left' }}>{tt('報名表第一步勾選「使用補課券抵本次報名」即可（免繳費）。', 'Tick "Use 1 make-up credit" in step 1 of the form (no payment).', '申込フォームの最初のステップで「補講チケットを充当」を選択してください。')}</div>
              </div>
            )}
            {!makeupLoading && !makeupError && (() => {
              const targetMid = selectedMakeup?.memberId || member?.id;
              const appliedIds = new Set(myEnrollments.filter(e => e.isMakeup && e.status === 'confirmed' && e.memberId === targetMid).map(e => e.sessionId));
              const availList = makeupSessions.filter(s => !appliedIds.has(s.id));
              const appliedList = makeupSessions.filter(s => appliedIds.has(s.id));
              return (<>
            {appliedList.length > 0 && (
              <div style={{ marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:600, color:'#2D7D46', marginBottom:6 }}>{t('已申請補課的場次')}</div>
                {appliedList.map(s => (
                  <div key={`ap_${s.id}`} style={{ background:'#F0F8F0', border:'0.5px solid #B3DEC0', borderRadius:10, padding:'12px 14px', marginBottom:8, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div>
                      <div style={{ fontWeight:500, fontSize:14 }}>{dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）</div>
                      <div style={{ fontSize:12, color:'#999', marginTop:2 }}>{s.startTime}～{s.endTime} · {tc(s.courseName)}</div>
                    </div>
                    <span style={{ fontSize:11, fontWeight:600, color:'#2D7D46', background:'#E6F4EB', padding:'3px 10px', borderRadius:8, flexShrink:0 }}>{t('已申請補課')}</span>
                  </div>
                ))}
                <div style={{ fontSize:10, color:'#999', textAlign:'left' }}>{t('如需更改，請至「我的課程」該補課場次按「取消補課」（上課一天前）。')}</div>
              </div>
            )}
            {appliedList.length > 0 && availList.length > 0 && (
              <div style={{ fontSize:12, fontWeight:600, color:'#666', marginBottom:6 }}>{t('可補課的場次')}</div>
            )}
            {availList.length === 0 ? (
              appliedList.length === 0 ? <div style={{ textAlign:'center', padding:32, color:'#999', fontSize:13 }}>{t('目前沒有可補課的場次')}</div> : null
            ) : availList.map(s => {
              // 目標梯次尚未開課（首堂日晚於今天）——後端權威擋，這裡提前顯示原因、鈕直接鎖住
              // 新竹館（後端 openBeforeStart）有開課就開放補課，不鎖；其他館維持首堂開始後才開放
              const notStarted = !s.openBeforeStart && s.courseFirstDate && s.courseFirstDate > dayjs().format('YYYY-MM-DD');
              const full = s.enrolledCount >= s.maxStudents;
              return (
              <div key={s.id} style={{ background:'#FBF5F5', borderRadius:10, padding:'12px 14px', marginBottom:8, display:'flex', justifyContent:'space-between', alignItems:'center', opacity: notStarted ? 0.6 : 1 }}>
                <div>
                  <div style={{ fontWeight:500, fontSize:14 }}>
                    {dayjs(s.date).format('MM/DD')}（{wdOf(s.date)}）
                  </div>
                  <div style={{ fontSize:12, color:'#999', marginTop:2 }}>
                    {s.startTime}～{s.endTime} · {tc(s.courseName)}
                  </div>
                  {notStarted && <div style={{ fontSize:11, color:'#A32D2D', marginTop:2 }}>{tt(`尚未開課（首堂 ${dayjs(s.courseFirstDate).format('MM/DD')}），開課後才能申請`, `Not yet started (first class ${dayjs(s.courseFirstDate).format('MM/DD')}) — you can apply after it starts`, `未開講（初回 ${dayjs(s.courseFirstDate).format('MM/DD')}）・開始後に申請可能`)}</div>}
                </div>
                <button onClick={() => handleMakeup(s.id)} disabled={loading || full || notStarted}
                  style={{ height:34, padding:'0 14px', borderRadius:8, background: (full || notStarted) ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor: (full || notStarted) ? 'not-allowed' : 'pointer' }}>
                  {notStarted ? t('尚未開課') : (full ? t('額滿') : t('補課'))}
                </button>
              </div>
              );
            })}
              </>);
            })()}
          </div>
        </div>
      )}

      {/* 退費/暫停申請 Modal */}
      {adjustModal && (() => {
        const _adjCourse = courses.find(c => c.id === adjustModal.enrollmentId);
        const _youthCourse = _adjCourse?.categoryGroup === 'youth';
        const _pickedRecipient = transferRecipients.find(r => r.id === transferPickId);
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:20, width:'100%', maxWidth:400, maxHeight:'85vh', overflowY:'auto', boxSizing:'border-box' }}>
            <div style={{ fontWeight:600, fontSize:16, marginBottom:4 }}>
              {adjustModal.type === 'refund' ? t('申請退費') : adjustModal.type === 'transfer' ? t('申請轉讓') : t('申請暫停課程')}
            </div>
            <div style={{ fontSize:13, color:'#999', marginBottom:16 }}>{tc(adjustModal.courseName)}</div>
            {adjustModal.type === 'pause' && (
              <div style={{ background:'#FFF8E6', border:'0.5px solid #F5D87A', borderRadius:8, padding:'8px 12px', marginBottom:14, fontSize:12, color:'#8B6914' }}>
                ⚠ {t('暫停期間將移除課程學員入場資格，恢復後由管理員重新加回')}
              </div>
            )}
            {adjustModal.type === 'transfer' && (
              <div style={{ background:'#EAF2FB', border:'0.5px solid #B7D3EF', borderRadius:8, padding:'8px 12px', marginBottom:14, fontSize:12, color:'#185FA5', textAlign:'left' }}>
                ⚠ {t('轉讓費 NT$600（現場另行收取，不透過本申請扣款）；僅「尚未上課」的堂數會過戶給接收對象，已上過的堂維持原紀錄。')}
              </div>
            )}
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('事由 *')}</label>
            <select value={adjustReasonKey} onChange={e => setAdjustReasonKey(e.target.value)}
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', marginBottom:10, background:'#fff', color:'#1a1a1a' }}>
              <option value="">{t('請選擇事由')}</option>
              {adjustReasons.map(r => (<option key={r.key} value={r.key}>{r.label}</option>))}
            </select>
            {adjustModal.type === 'transfer' && (
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('接收對象電話 *')}</label>
                <input value={transferPhone} onChange={e => setTransferPhone(e.target.value)} placeholder={t('請輸入對方手機號碼')}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', marginBottom:8 }} />
                {transferRecipients.length > 1 && (
                  <select value={transferPickId} onChange={e => setTransferPickId(e.target.value)}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', marginBottom:8 }}>
                    {transferRecipients.map(r => (<option key={r.id} value={r.id}>{r.name}{r.isChildAccount ? t('（家庭成員）') : ''}</option>))}
                  </select>
                )}
                {transferPhone.trim().length >= 7 && transferRecipients.length === 0 && (
                  <div style={{ fontSize:12, color:'#A32D2D' }}>{t('查無此電話對應的會員，請確認')}</div>
                )}
                {_pickedRecipient && (
                  <div style={{ fontSize:12, color:'#2D7D46' }}>✓ {tt(`接收對象：${_pickedRecipient.name}`, `Recipient: ${_pickedRecipient.name}`, `受取人：${_pickedRecipient.name}`)}</div>
                )}
                {_youthCourse && _pickedRecipient && !_pickedRecipient.isChildAccount && (
                  <div style={{ fontSize:12, color:'#A32D2D', marginTop:4 }}>⚠ {t('此課程限未滿 18 歲學員，請確認接收對象是否符合資格（後端仍會權威覆核）')}</div>
                )}
              </div>
            )}
            {(adjustModal.type === 'refund' || adjustModal.type === 'pause') && adjustPreview && (
              <div style={{ background:'#F0F6FB', border:'0.5px solid #C7DDF0', borderRadius:10, padding:'12px 14px', marginBottom:14, fontSize:12.5, lineHeight:1.7 }}>
                <div style={{ fontWeight:700, color:'#185FA5', marginBottom:4 }}>📐 {adjustModal.type === 'refund' ? t('退費試算（系統）') : t('暫停堂數（系統計算）')}</div>
                {adjustPreview.loading && <div style={{ color:'#999' }}>{t('計算中…')}</div>}
                {adjustPreview.error && <div style={{ color:'#A32D2D' }}>{adjustPreview.error}</div>}
                {adjustPreview.data && adjustModal.type === 'pause' && (adjustPreview.data.pauseSessionCount > 0 ? (
                  <>
                    <div>{tt(`將暫停尚未上課的 ${adjustPreview.data.pauseSessionCount} 堂`, `${adjustPreview.data.pauseSessionCount} upcoming session(s) will be paused`, `未受講の${adjustPreview.data.pauseSessionCount}回が休止されます`)}</div>
                    <div style={{ color:'#666' }}>{adjustPreview.data.pauseFirstDate}{adjustPreview.data.pauseLastDate !== adjustPreview.data.pauseFirstDate ? ` ～ ${adjustPreview.data.pauseLastDate}` : ''}</div>
                    <div style={{ color:'#999', fontSize:11.5 }}>{t('已上過的堂次不受影響；實際堂數以館方核准當日為準。')}</div>
                  </>
                ) : <div style={{ color:'#A32D2D' }}>{t('目前沒有尚未上課的堂次可暫停')}</div>)}
                {adjustPreview.data && adjustModal.type === 'refund' && (() => {
                  const d = adjustPreview.data;
                  return (
                    <>
                      <div>{t('已繳金額')}：NT${d.paidAmount}{d.hasInstallment ? `（${t('分期實收')} NT$${d.actuallyPaid}）` : ''}</div>
                      {d.courseType !== 'workshop' && d.totalSessions != null && (
                        <>
                          <div>{tt(`剩餘 ${d.remainingSessions}／${d.totalSessions} 堂，剩餘價金 NT$${d.remainingValue}`, `${d.remainingSessions}/${d.totalSessions} sessions left, remaining value NT$${d.remainingValue}`, `残り${d.remainingSessions}／${d.totalSessions}回、残額 NT$${d.remainingValue}`)}</div>
                          <div>{tt(`手續費 ${Math.round((d.feeRate || 0) * 100)}%：NT$${d.fee}`, `Handling fee ${Math.round((d.feeRate || 0) * 100)}%: NT$${d.fee}`, `手数料 ${Math.round((d.feeRate || 0) * 100)}%：NT$${d.fee}`)}</div>
                        </>
                      )}
                      {d.courseType === 'workshop' && <div style={{ color:'#666' }}>{d.refundNote}</div>}
                      <div style={{ fontWeight:700, color:'#A32D2D', marginTop:2 }}>{t('建議退款')}：NT${d.suggestedRefund}（{d.suggestedPercentage}%）</div>
                      <div style={{ color:'#999', fontSize:11.5 }}>{t('以上為系統試算，實際退款金額以館方審核為準。')}</div>
                    </>
                  );
                })()}
              </div>
            )}
            {(adjustModal.type === 'refund' || adjustModal.type === 'pause') && (
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('證明文件')} <span style={{ color:'#A32D2D' }}>*</span>{tt('（必填，例：診斷證明、公文、機票等；圖片或 PDF，最多 3 份）', ' (required, e.g. medical certificate, official letter; images or PDF, up to 3 files)', '（必須。例：診断書・公文書など。画像またはPDF、最大3件）')}</label>
                {proofFiles.map((pf, i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', gap:8, background:'#FBF5F5', borderRadius:8, padding:'6px 10px', marginBottom:6, fontSize:12 }}>
                    {pf.mime.startsWith('image/') ? <img src={pf.dataUrl} alt="" style={{ width:36, height:36, objectFit:'cover', borderRadius:4 }} /> : <span style={{ fontSize:22 }}>📄</span>}
                    <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{pf.name}</span>
                    <button type="button" onClick={() => setProofFiles(proofFiles.filter((_, j) => j !== i))} style={{ border:'none', background:'transparent', color:'#A32D2D', fontSize:12, cursor:'pointer' }}>{t('移除')}</button>
                  </div>
                ))}
                {proofFiles.length < PROOF_MAX_FILES && (
                  <label style={{ display:'block', textAlign:'center', border:'1px dashed #C9A0A0', borderRadius:8, padding:'10px 0', fontSize:13, color:'#8B1A1A', cursor: proofBusy ? 'wait' : 'pointer', background:'#fff' }}>
                    {proofBusy ? t('處理中…') : `＋ ${t('選擇檔案或拍照')}`}
                    <input type="file" accept="image/*,application/pdf" multiple style={{ display:'none' }} disabled={proofBusy}
                      onChange={e => { addProofFiles(e.target.files); e.target.value = ''; }} />
                  </label>
                )}
              </div>
            )}
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>{t('補充說明（選填）')}</label>
            <textarea value={adjustReason} onChange={e => setAdjustReason(e.target.value)} rows={3}
              placeholder={t('如有其他需說明事項請填寫')}
              style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, resize:'none', outline:'none', boxSizing:'border-box' }} />
            {adjustModal.type === 'refund' && adjustModal.paidOnline && (
              <div style={{ background:'#E8F5EC', borderRadius:10, padding:'12px 14px', marginTop:14, fontSize:12.5, color:'#2D7D46', lineHeight:1.7 }}>
                {tt('此報名為線上付款，退費核准後將由館方原路退回您付款的帳戶，不需填寫銀行帳號。', 'You paid online, so an approved refund will be returned to your original payment method — no bank account needed.', 'オンライン決済のため、承認後の返金は元のお支払い方法へ返金されます。銀行口座の入力は不要です。')}
              </div>
            )}
            {adjustModal.type === 'refund' && !adjustModal.paidOnline && (
              <div style={{ background:'#FBF5F5', borderRadius:10, padding:'12px 14px', marginTop:14 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}>🏦 {t('退款指定帳戶')}{adjustModal.paid ? t('（必填）') : t('（選填，若已付款請填寫）')}</div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:8 }}>
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('銀行代碼')}{adjustModal.paid ? ' *' : ''}</label>
                    <input value={refundBankCode} onChange={e => setRefundBankCode(e.target.value)} placeholder={t('如：812')}
                      style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                  </div>
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('銀行名稱')}</label>
                    <input value={refundBankName} onChange={e => setRefundBankName(e.target.value)} placeholder={t('如：台新銀行')}
                      style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                  </div>
                </div>
                <div style={{ marginBottom:8 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('帳號')}{adjustModal.paid ? ' *' : ''}</label>
                  <input value={refundAccount} onChange={e => setRefundAccount(e.target.value)} placeholder={t('請填寫完整帳號')}
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{t('戶名')}</label>
                  <input value={refundAccountName} onChange={e => setRefundAccountName(e.target.value)} placeholder={t('請填寫帳戶戶名')}
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
              </div>
            )}
            <div style={{ display:'flex', gap:10, marginTop:14 }}>
              <button onClick={() => { setAdjustModal(null); resetAdjustFields(); }}
                style={{ flex:1, height:42, borderRadius:10, background:'#fff', color:'#666', border:'0.5px solid #E8D5D5', fontSize:14, cursor:'pointer' }}>{t('取消')}</button>
              <button onClick={handleAdjustSubmit} disabled={adjustLoading}
                style={{ flex:2, height:42, borderRadius:10, background: adjustModal.type === 'refund' ? '#A32D2D' : adjustModal.type === 'transfer' ? '#185FA5' : '#8B6914', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>
                {adjustLoading ? t('送出中...') : t('送出申請')}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      <MemberLogoutButton />
      <NavBar />
    </div>
  );
}
