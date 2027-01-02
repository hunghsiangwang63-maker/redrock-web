import { useState, useEffect, useRef } from 'react';
import { getCategories, createCategory, updateCategory, deleteCategory } from '../../api/courseCategories';
import { getCourses, createCourse, getSessions, createSession,
         getSessionRoster, enrollCourse, markAttendance,
         generateWeeklySessions, updateSession, setSessionSubstitute, clearSessionSubstitute, deleteCourse, reopenCourse, permanentDeleteCourse,
         refundDeposit, forfeitDeposit, verifyCoursePartnerGym } from '../../api/courses';
import { searchMembers } from '../../api/members';
import client from '../../api/client';
import SimulateRegistrationButton from '../../components/SimulateRegistrationButton';
import { useAuth } from '../../store/authStore';
import { useEnabledPayments, filterPayments } from '../../utils/paymentMethods';
import CoachSelect from '../../components/CoachSelect';
import { gymPrefix } from '../../utils/gymLabel';
import { courseColor } from '../../utils/courseColor';
// 月曆場次排序：先依開始時間，同時段再依課程名稱首字筆劃（瀏覽器 ICU 支援 zh-Hant-u-co-stroke 真筆劃排序，
// 非拼音/字碼排序；Collator 只建立一次共用，避免每次排序都重新產生）
const strokeCollator = new Intl.Collator('zh-Hant-u-co-stroke');
const sortSessionsByStartThenStroke = (a, b) =>
  (a.startTime || '').localeCompare(b.startTime || '') || strokeCollator.compare(a.courseName || '', b.courseName || '');
import SegmentedTabs from '../../components/SegmentedTabs';
import InstallmentRuleEditor from '../../components/InstallmentRuleEditor';
import WorkshopRefundTiersEditor from '../../components/WorkshopRefundTiersEditor';
import PaymentPlanChoice from '../../components/PaymentPlanChoice';
import CourseRegDetailModal from '../../components/CourseRegDetailModal';
import { broadcastCourseReminder, uploadReminderImage } from '../../api/memberReminders';
import { getScheduleEvents } from '../../api/schedule';
import ReminderFormFields from '../../components/ReminderFormFields';
import dayjs from 'dayjs';
import PauseCreditsModal from '../../components/PauseCreditsModal';
import { WEEKDAYS } from '../../utils/weekdays';

// 估算週課場次數（純預覽用，如分期試算/建立前參考；權威堂數仍以 generateWeeklySessions 實際產生為準）
const estimateWeeklySessionCount = (startDate, endDate, weekdays) => {
  if (!startDate || !endDate || !weekdays?.length) return 0;
  const wd = new Set(weekdays.map(Number));
  let cur = dayjs(startDate); const end = dayjs(endDate); let n = 0;
  while (cur.isBefore(end) || cur.isSame(end, 'day')) {
    if (wd.has(cur.day())) n++;
    cur = cur.add(1, 'day');
  }
  return n;
};

// 場次剩餘名額＝maxStudents −（原報名−請假＋補課＋試上）（expectedCount＝實際佔位；候補不佔位）
// 場次日期/時間早期檢查（新增/編輯場次 Modal 共用；後端 validateSessionSchedule 仍為權威）：
// 回傳警告文字，null＝無問題。課程未設起訖日的欄位不檢查（虛擬掛靠課程等）。
const sessionScheduleIssue = (course, form) => {
  if (!form?.date) return null;
  if (course?.startDate && form.date < course.startDate) return `場次日期早於課程開始日 ${course.startDate}——場次需在梯次期間內，如需調整請先至「編輯梯次」修改課程起訖日`;
  if (course?.endDate && form.date > course.endDate) return `場次日期晚於課程結束日 ${course.endDate}——場次需在梯次期間內，如需期間外加開（如展延補課）請先至「編輯梯次」延長課程結束日`;
  if (form.startTime && form.endTime && form.endTime <= form.startTime) return '結束時間必須晚於開始時間';
  return null;
};

const sessionRemain = (s) => {
  const max = s?.maxStudents || 0;
  if (!max) return null;
  return Math.max(0, max - (s.expectedCount ?? s.enrolledCount ?? 0));
};

const Tag = ({ type='ok', children }) => {
  const s = {
    ok:      { bg:'#E6F4EB', color:'#2D7D46' },
    red:     { bg:'#FCEBEB', color:'#A32D2D' },
    warn:    { bg:'#FAEEDA', color:'#854F0B' },
    gray:    { bg:'#F0EDED', color:'#666' },
    blue:    { bg:'#E6F1FB', color:'#185FA5' },
    purple:  { bg:'#EEEDFE', color:'#534AB7' },
  };
  const st = s[type] || s.ok;
  return <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:st.bg, color:st.color }}>{children}</span>;
};

const Modal = ({ title, onClose, children, width=480 }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center' }}>
    <div style={{ background:'#fff', borderRadius:16, padding:24, width, maxWidth:'95vw', maxHeight:'88vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:16, fontWeight:600 }}>{title}</div>
        <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

const PAYMENT_METHODS = [
  { key:'cash', label:'現金' },
  { key:'linepay', label:'Line Pay' },
  { key:'jkopay', label:'街口支付' },
  { key:'taiwanpay', label:'台灣Pay' },
];

export default function CoursesPage({ embedded = false }) {
  const [showPauseCredits, setShowPauseCredits] = useState(false);
  const enabledPay = useEnabledPayments();
  const { staff, activeGymId, viewGym } = useAuth();
  const isSuperAdmin = staff?.role === 'super_admin';
  // 「政策上不自動發補課券」的課程（如虹瑩進階班），館方可手動核發補課券——管理員不限課程，
  // 一般員工限 staff.makeupOverrideCategoryIds 授權的班別（此欄位為登入當下快照，改權限後需重新登入）
  const isManagerRole = ['super_admin', 'gym_manager'].includes(staff?.role);
  const canManualMakeup = (categoryId) => isManagerRole || (categoryId && (staff?.makeupOverrideCategoryIds || []).includes(categoryId));
  // super_admin 走頂部「檢視場館」選單 viewGym（全館＝''）；一般員工用自己館別
  const effectiveGymId = activeGymId || staff?.gymId || (isSuperAdmin ? (viewGym || '') : '');
  const GYMS = [
    { id: 'gym-hsinchu', name: '新竹館' },
    { id: 'gym-shilin',  name: '士林館' },
  ];
  const [tab, setTab] = useState('courses');
  const [rosterModal, setRosterModal] = useState(null);
  const [regDetailTarget, setRegDetailTarget] = useState(null); // 報名名單「詳細資料」modal 目標
  const [calCourseFilter, setCalCourseFilter] = useState('');   // 課程月曆篩選（''＝全部課程）
  const [lmTab, setLmTab] = useState('ongoing'); // 假補總表分頁：ongoing 進行中／ended 歷史資料（已結束）／upcoming 尚未開課
  const [lmSummary, setLmSummary] = useState(null); // 請假補課總表 {loading, course, rows, pendingClaims} // { course, enrollments }
  const [editLeave, setEditLeave] = useState(null); // { memberId, value }
  const [savingLeave, setSavingLeave] = useState(false);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [showAddCategory, setShowAddCategory] = useState(false);
  const EMPTY_CAT_FORM = {
    name: '', group: 'adult', description: '', color: '#8B1A1A', makeupTypeIds: [], makeupSelfType: '',
    allowTrial: false, trialPrice: '', leaveDeadlineHours: 2, maxLeaves: 2,
    allowMakeup: true, makeupDeadlineDays: 60, perSessionDeduction: 850, handlingFeeRate: 20, preStartFeeRate: 0,
  };
  const [categoryForm, setCategoryForm] = useState(EMPTY_CAT_FORM);
  const [catImageFile, setCatImageFile] = useState(null);      // 班別廣告照片（建立/編輯後上傳）
  const [descEditorOpen, setDescEditorOpen] = useState(false); // 課程介紹放大編輯彈窗
  const [makeupTypes, setMakeupTypes] = useState([]);           // 補課類型（named 實體；班別多選掛類型、同類型可互補）
  const [newTypeName, setNewTypeName] = useState('');
  const GROUP_LABEL = { adult: '成人班', youth: '青少年兒童班', special: '專班課程', workshop: '工作坊' };
  const GROUP_ORDER = ['adult', 'youth', 'special', 'workshop'];
  const [sessions, setSessions] = useState([]);
  const [calendarMonth, setCalendarMonth] = useState(dayjs().format('YYYY-MM'));
  const [calendarSessions, setCalendarSessions] = useState([]);
  const [calendarHolidays, setCalendarHolidays] = useState({}); // { 'YYYY-MM-DD': title }（純視覺提醒，來自排班行事曆「重要事項」休館類別，不觸發任何實際停課/補償）
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(null);
  const [rosterSession, setRosterSession] = useState(null);
  // 代班教練
  const [subSession, setSubSession] = useState(null);
  const [subCoach, setSubCoach] = useState({ coachId: null, coachName: '' });
  const [subReason, setSubReason] = useState('');
  const [subSaving, setSubSaving] = useState(false);
  const [rosterData, setRosterData] = useState([]);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null); // 課程列表兩層：先類別總頁、再各梯次
  const [selectedSession, setSelectedSession] = useState(null);
  const [roster, setRoster] = useState(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgType, setMsgType] = useState('ok');
  // 載入失敗（逾時/伺服器錯誤）要看得到：原本 catch (e) {} 靜默吞掉，畫面只會顯示空清單「尚無場次」（2026-10-14）
  const [loadError, setLoadError] = useState(null); // { label, detail, retry }
  const reportLoadError = (label, e, retry) => {
    const detail = e?.code === 'ECONNABORTED' ? '連線逾時' : (e?.response?.status ? `伺服器回應 ${e.response.status}` : (e?.message || '網路錯誤'));
    setLoadError({ label, detail, retry });
  };
  const clearLoadError = (label) => setLoadError(cur => (cur && cur.label === label ? null : cur));
  // 改課表重產：孤兒場次確認 Modal { courseId, orphans, willCreate, willDelete }
  const [orphanConfirm, setOrphanConfirm] = useState(null);
  const [orphanBusy, setOrphanBusy] = useState(false);

  // 加開梯次（兩步：1 選班別/類型/館別＋梯次名稱 → 2 梯次資料＋覆寫規則）
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [createStep, setCreateStep] = useState(1);
  const [createImageFile, setCreateImageFile] = useState(null); // 新增課程時選的海報，建立後上傳
  const [editingCourse, setEditingCourse] = useState(null);
  const [imgUploading, setImgUploading] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [copyFrom, setCopyFrom] = useState('');
  const EMPTY_COURSE_FORM = {
    cohortName: '', name: '', price: '', pricePerSession: '', maxStudents: 6, maxWaitlist: 2, categoryId: '',
    type: 'weekly', totalSessions: '', startDate: '', endDate: '',
    startTime: '', endTime: '', instructor: '',
    gymAccessDays: 60, midpointSurcharge: 1.05, refundTiers: null,
    // 覆寫班別規則（空字串＝用班別預設；overrideRules 展開才送）
    leaveDeadlineHours: '', maxLeaves: '', allowMakeup: '', makeupDeadlineDays: '',
    allowTrial: '', trialPrice: '', trialTarget: 'auto', makeupTarget: 'auto', perSessionDeduction: '', handlingFeeRate: '', preStartFeeRate: '',
    // 續報/舊生優惠（比率＋開關，週課專用；未開啟時 rate 僅為 UI 預設顯示，不會送出）
    fullTermRenewalDiscountEnabled: false, fullTermRenewalDiscountRate: 90,
    alumniDiscountEnabled: false, alumniDiscountRate: 95,
    earlyBirdEnabled: false, earlyBirdRate: 95, earlyBirdDeadline: '', lateJoinSurcharge: '',
    unlimitedPracticeStart: '', unlimitedPracticeEnd: '',
    installment: { enabled: false, periods: [] },
  };
  const [courseForm, setCourseForm] = useState(EMPTY_COURSE_FORM);
  const [showOverrideRules, setShowOverrideRules] = useState(false);

  // 新增場次
  const [showAddSession, setShowAddSession] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    date: dayjs().format('YYYY-MM-DD'),
    startTime: '', endTime: '', instructor: '', notes: '',
  });

  const [addSessionStudents, setAddSessionStudents] = useState([]); // 帶入學員：[{memberId,name,checked}]
  const openAddSession = (course) => {
    setSessionForm({
      date: dayjs().format('YYYY-MM-DD'),
      startTime: course?.startTime || '',
      endTime: course?.endTime || '',
      instructor: course?.instructor || '',
      notes: '',
    });
    setShowAddSession(true);
    // 載入該課現有學員（confirmed/leave 都算課程學員；已依會員去重、非候補）供勾選帶入（預設全勾）
    setAddSessionStudents([]);
    client.get(`/courses/${course.id}/enrollments`).then(res => {
      const list = (res.data.enrollments || [])
        .filter(e => !e.isWaitlist)
        .map(e => ({ memberId: e.memberId, name: e.memberName || '', checked: true }));
      setAddSessionStudents(list);
    }).catch(() => setAddSessionStudents([]));
  };

  const [editingSession, setEditingSession] = useState(null);
  const openEditSession = (session) => {
    setSessionForm({
      date: session.date || '',
      startTime: session.startTime || '',
      endTime: session.endTime || '',
      instructor: session.instructor || '',
      notes: session.notes || '',
      makeupClosed: session.makeupClosed === true,
    });
    setEditingSession(session);
  };
  const handleSaveEditSession = async () => {
    try {
      await handleUpdateSession(editingSession.id, sessionForm);
      setEditingSession(null);
    } catch (err) {}
  };

  // 報名會員
  const [showEnroll, setShowEnroll] = useState(false);
  const [enrollQuery, setEnrollQuery] = useState('');
  const [enrollResults, setEnrollResults] = useState([]);
  const [enrollMember, setEnrollMember] = useState(null);
  const [enrollPayment, setEnrollPayment] = useState('cash');
  const [enrollPaymentPlan, setEnrollPaymentPlan] = useState('full');

  const openSubstitute = (s) => {
    setSubSession(s);
    setSubCoach({ coachId: s.coachId || null, coachName: s.instructor || '' });
    setSubReason('');
  };
  const saveSubstitute = async () => {
    if (!subCoach.coachName?.trim()) { showMsg('請選擇或輸入代班教練', 'red'); return; }
    setSubSaving(true);
    try {
      await setSessionSubstitute(subSession.id, { coachId: subCoach.coachId || undefined, coachName: subCoach.coachName.trim(), reason: subReason.trim() });
      showMsg('✅ 已設定代班教練並發送待辦提醒');
      setSubSession(null);
      loadCalendarSessions();
    } catch (e) { showMsg(e.response?.data?.message || '設定失敗', 'red'); }
    finally { setSubSaving(false); }
  };
  const clearSubstitute = async (s) => {
    try {
      await clearSessionSubstitute(s.id);
      showMsg('✅ 已取消代班，恢復原教練');
      loadCalendarSessions();
    } catch (e) { showMsg(e.response?.data?.message || '取消失敗', 'red'); }
  };

  const showMsg = (text, type='ok') => {
    setMsg(text); setMsgType(type);
    setTimeout(() => setMsg(''), 3000);
  };

  // 首頁提醒推播：對該梯次目前正取的常態學員（confirmed/leave，不含補課/試上/候補/已取消），各自建一則會員 App 首頁自訂提醒卡片
  const [reminderModal, setReminderModal] = useState(null); // 目前開啟推播 Modal 的梯次物件
  const [reminderForm, setReminderForm] = useState({ title:'', subtitle:'', icon:'📚', link:'', imageUrl:'', showFrom:'', showUntil:'' });
  const [reminderImageFile, setReminderImageFile] = useState(null); // 本機選取待上傳的圖片
  const [reminderSending, setReminderSending] = useState(false);
  const openCourseReminder = (c) => {
    setReminderModal(c);
    setReminderForm({
      title: `${c.name} 提醒`,
      subtitle: '',
      icon: '📚', link: '/member/courses', imageUrl:'', showFrom: '', showUntil: c.endDate || '',
    });
    setReminderImageFile(null);
  };
  const sendCourseReminder = async () => {
    if (!reminderForm.title.trim()) { showMsg('請填寫標題', 'red'); return; }
    setReminderSending(true);
    try {
      let payload = reminderForm;
      if (reminderImageFile) {
        const up = await uploadReminderImage(reminderImageFile);
        payload = { ...reminderForm, imageUrl: up.data.imageUrl };
      }
      const r = await broadcastCourseReminder(reminderModal.id, payload);
      showMsg(`已推播給 ${r.data.count} 位常態學員`);
      setReminderModal(null);
    } catch (e) { showMsg(e.response?.data?.message || '推播失敗', 'red'); }
    finally { setReminderSending(false); }
  };

  // 開課前通知：櫃檯編輯草稿後直接發送給梯次目前有效（非取消）報名者（完整比照 CompetitionsPage.jsx 的賽前通知）
  // noticeModal.courses 一律為陣列——單一梯次時長度 1，勾選多梯次（如小蜘蛛人一次要發 10 梯）時長度 N，
  // 名單/發送皆走同一套邏輯（後端 courseIds.length===1 用單梯 API、否則用合併去重的 batch API）
  const [noticeModal, setNoticeModal] = useState(null); // null | { courses: [課程物件, ...] }
  const [noticeSubject, setNoticeSubject] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeRecipients, setNoticeRecipients] = useState(null); // null=載入中 | {recipients,count} | {error:true}
  const [noticeSending, setNoticeSending] = useState(false);
  const [onlyNewNotice, setOnlyNewNotice] = useState(false); // 只寄給「上次通知後才報名」的人，避免舊生重複收到
  const [selectedNoticeCourseIds, setSelectedNoticeCourseIds] = useState(new Set()); // 第二層梯次列表勾選中的梯次
  useEffect(() => { setSelectedNoticeCourseIds(new Set()); }, [selectedCategory]); // 切換班別清空勾選，避免帶錯梯次

  const openCourseNotice = (courses) => {
    setNoticeModal({ courses });
    setOnlyNewNotice(false);
    if (courses.length === 1) {
      setNoticeSubject(`【紅石攀岩】${courses[0].name} 開課前提醒`);
      setNoticeBody(`您好，\n\n「${courses[0].name}」即將於 ${courses[0].startDate} 開課，提醒您：\n\n・請提前 10 分鐘完成報到\n・請攜帶合適裝備、輕便服裝\n・如有請假需求請透過會員 App 提前申請\n・如有任何問題請聯繫櫃檯\n\n紅石攀岩館 敬上`);
    } else {
      setNoticeSubject(`【紅石攀岩】開課前提醒`);
      setNoticeBody(`您好，\n\n您報名的課程即將開課，提醒您：\n\n・請提前 10 分鐘完成報到\n・請攜帶合適裝備、輕便服裝\n・如有請假需求請透過會員 App 提前申請\n・如有任何問題請聯繫櫃檯\n\n紅石攀岩館 敬上`);
    }
  };
  useEffect(() => {
    if (!noticeModal) return;
    setNoticeRecipients(null);
    const ids = noticeModal.courses.map(c => c.id);
    const req = ids.length === 1
      ? client.get(`/courses/${ids[0]}/participant-emails`, { params: onlyNewNotice ? { onlyNew: '1' } : {} })
      : client.get('/courses/participant-emails-batch', { params: { courseIds: ids.join(','), ...(onlyNewNotice ? { onlyNew: '1' } : {}) } });
    req.then(r => setNoticeRecipients(r.data)).catch(() => setNoticeRecipients({ recipients: [], count: 0, error: true }));
  }, [noticeModal, onlyNewNotice]);
  const sendCourseNoticeEmail = async () => {
    if (!noticeSubject.trim() || !noticeBody.trim()) { showMsg('請填寫主旨與內容', 'red'); return; }
    setNoticeSending(true);
    try {
      const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      const html = noticeBody.split('\n').map(line => line.trim() ? `<p style="margin:0 0 8px">${esc(line)}</p>` : '<br/>').join('');
      const ids = noticeModal.courses.map(c => c.id);
      const r = ids.length === 1
        ? await client.post(`/courses/${ids[0]}/send-notice`, { subject: noticeSubject, body: html, onlyNew: onlyNewNotice })
        : await client.post('/courses/send-notice-batch', { courseIds: ids, subject: noticeSubject, body: html, onlyNew: onlyNewNotice });
      showMsg(r.data.message || '已發送');
      setNoticeModal(null);
      setSelectedNoticeCourseIds(new Set());
    } catch (e) { showMsg(e.response?.data?.message || '發送失敗', 'red'); }
    finally { setNoticeSending(false); }
  };

  // 切換館別（super_admin 頂部選單）時重新載入該館課程並回到類別總頁，避免顯示他館課程（如士林館看到新竹館小蜘蛛人）
  useEffect(() => { loadCourses(); loadCategories(); loadMakeupTypes(); setSelectedCategory(null); }, [effectiveGymId]);
  // 深連結：?course=<id> → 課程載入後自動切到該班別＋直接開啟該梯次名單（供通知「查看」按鈕使用；只開一次）
  const _courseDeepLinkDone = useRef(false);
  useEffect(() => {
    if (_courseDeepLinkDone.current || !courses.length) return;
    const cid = new URLSearchParams(window.location.search).get('course');
    if (!cid) { _courseDeepLinkDone.current = true; return; }
    const c = courses.find(x => x.id === cid);
    if (c) {
      _courseDeepLinkDone.current = true;
      setSelectedCategory(c.categoryName || '其他');
      loadCourseRoster(c);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [courses]);
  useEffect(() => { if (tab === 'sessions' && selectedCourse) loadSessions(selectedCourse); }, [tab]);
  useEffect(() => { if (tab === 'calendar') loadCalendarSessions(); }, [tab, calendarMonth, effectiveGymId]);

  const loadCategories = async () => {
    try {
      const res = await getCategories();
      setCategories(res.data.categories || []);
      clearLoadError('班別');
    } catch (e) { reportLoadError('班別', e, loadCategories); }
  };

  // 班別表單 → API payload（規則空值＝null 用系統預設；手續費率 % → 小數）
  const catPayload = () => ({
    name: categoryForm.name, group: categoryForm.group,
    description: categoryForm.description || '', color: categoryForm.color || '#8B1A1A',
    makeupTypeIds: categoryForm.group === 'workshop' ? [] : (categoryForm.makeupTypeIds || []),
    makeupSelfType: categoryForm.group === 'workshop' ? null : (categoryForm.makeupSelfType || null),
    allowTrial: categoryForm.group === 'workshop' ? false : !!categoryForm.allowTrial,
    trialPrice: categoryForm.trialPrice === '' ? null : Number(categoryForm.trialPrice),
    leaveDeadlineHours: categoryForm.leaveDeadlineHours === '' ? null : Number(categoryForm.leaveDeadlineHours),
    maxLeaves: categoryForm.maxLeaves === '' ? null : Number(categoryForm.maxLeaves),
    allowMakeup: categoryForm.group === 'workshop' ? false : !!categoryForm.allowMakeup,
    makeupDeadlineDays: categoryForm.makeupDeadlineDays === '' ? null : Number(categoryForm.makeupDeadlineDays),
    perSessionDeduction: categoryForm.perSessionDeduction === '' ? null : Number(categoryForm.perSessionDeduction),
    handlingFeeRate: categoryForm.handlingFeeRate === '' ? null : Number(categoryForm.handlingFeeRate) / 100,
    preStartFeeRate: categoryForm.preStartFeeRate === '' ? null : Number(categoryForm.preStartFeeRate) / 100,
  });
  // 補課類型管理（named 實體）
  const loadMakeupTypes = async () => {
    try { const r = await client.get('/course-categories/makeup-types'); setMakeupTypes(r.data.types || []); } catch (e) {}
  };
  const handleAddMakeupType = async () => {
    if (!newTypeName.trim()) return;
    try {
      await client.post('/course-categories/makeup-types', { name: newTypeName.trim() });
      setNewTypeName(''); await loadMakeupTypes();
    } catch (e) { showMsg(e.response?.data?.message || '新增失敗', 'red'); }
  };
  const handleDeleteMakeupType = async (t) => {
    if (!window.confirm(`確定刪除補課類型「${t.name}」？`)) return;
    try { await client.delete(`/course-categories/makeup-types/${t.id}`); await loadMakeupTypes(); }
    catch (e) { showMsg(e.response?.data?.message || '刪除失敗', 'red'); }
  };
  const uploadCatImage = async (catId) => {
    if (!catImageFile) return;
    const fd = new FormData(); fd.append('file', catImageFile);
    await client.post(`/course-categories/${catId}/image`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  };
  const handleCreateCategory = async () => {
    if (!categoryForm.name?.trim()) { showMsg('請填班別名稱', 'red'); return; }
    try {
      const res = await createCategory(catPayload());
      try { await uploadCatImage(res.data.category.id); } catch (e) { showMsg('班別已建立，但照片上傳失敗', 'red'); }
      showMsg('班別建立成功');
      setShowAddCategory(false);
      setCategoryForm(EMPTY_CAT_FORM); setCatImageFile(null);
      await loadCategories();
    } catch (err) {
      showMsg(err.response?.data?.message || '建立失敗', 'red');
    }
  };

  const [editingCategory, setEditingCategory] = useState(null);
  const openEditCategory = (c) => {
    setEditingCategory(c); setCatImageFile(null);
    setCategoryForm({
      name: c.name || '', group: c.group || 'adult', description: c.description || '', color: c.color || '#8B1A1A',
      makeupTypeIds: c.makeupTypeIds || [],
      makeupSelfType: c.makeupSelfType || '',
      allowTrial: c.allowTrial === true, trialPrice: c.trialPrice ?? '',
      leaveDeadlineHours: c.leaveDeadlineHours ?? 2, maxLeaves: c.maxLeaves ?? 2,
      allowMakeup: c.allowMakeup !== false, makeupDeadlineDays: c.makeupDeadlineDays ?? 60,
      perSessionDeduction: c.perSessionDeduction ?? 850,
      handlingFeeRate: c.handlingFeeRate != null ? Math.round(c.handlingFeeRate * 100) : 20,
      preStartFeeRate: c.preStartFeeRate != null ? Math.round(c.preStartFeeRate * 100) : 0,
    });
  };
  const handleUpdateCategory = async () => {
    try {
      await updateCategory(editingCategory.id, catPayload());
      try { await uploadCatImage(editingCategory.id); } catch (e) { showMsg('已更新，但照片上傳失敗', 'red'); }
      showMsg('班別已更新');
      setEditingCategory(null);
      setCategoryForm(EMPTY_CAT_FORM); setCatImageFile(null);
      await loadCategories();
    } catch (err) {
      showMsg(err.response?.data?.message || '更新失敗', 'red');
    }
  };

  const handleDeleteCategory = async (id, name) => {
    if (!window.confirm(`確定停用「${name}」？`)) return;
    try {
      await deleteCategory(id);
      showMsg('類別已停用');
      await loadCategories();
    } catch (err) {
      showMsg('操作失敗', 'red');
    }
  };

  // ⚠️ 由館別切換與多個課程 CRUD 動作完成後觸發，連續操作可能讓多次載入重疊，序號防過期覆蓋。
  const coursesSeqRef = useRef(0);
  const loadCourses = async () => {
    const seq = ++coursesSeqRef.current;
    try {
      const res = await getCourses(effectiveGymId);
      if (seq !== coursesSeqRef.current) return;
      setCourses(res.data.courses || []);
      clearLoadError('課程列表');
    } catch (e) { if (seq === coursesSeqRef.current) reportLoadError('課程列表', e, loadCourses); }
  };

  // ⚠️ 由分頁切換與多個場次/名單相關動作觸發，序號防過期回應覆蓋（尤其快速切換課程時避免用
  // 舊課程的場次資料算錯插班費用等）。
  const sessionsSeqRef = useRef(0);
  const loadSessions = async (course) => {
    const seq = ++sessionsSeqRef.current;
    try {
      const c = course || selectedCourse;
      // 有選定梯次：只查該梯次場次（後端 withStats 仍回完整人數統計）。原本查整館 180 天，單次 20+ 秒、
      // 超過 client 10 秒逾時，錯誤被吞掉顯示「尚無場次」（2026-10-14）。
      if (c?.id) {
        const r = await getSessions({ courseId: c.id, withStats: 1 });
        if (seq !== sessionsSeqRef.current) return;
        setSessions(r.data.sessions || []);
        clearLoadError('場次');
        return;
      }
      const fromDate = c?.startDate || dayjs().subtract(7, 'day').format('YYYY-MM-DD');
      // toDate 不截在課程結束日：加開/改期到結束日之後的場次才看得到（取 課程結束日 vs 今日+180 較晚者）
      const horizon = dayjs().add(180, 'day').format('YYYY-MM-DD');
      const toDate = (c?.endDate && c.endDate > horizon) ? c.endDate : horizon;
      const res = await getSessions({ gymId: effectiveGymId, fromDate, toDate });
      if (seq !== sessionsSeqRef.current) return;
      setSessions(res.data.sessions || []);
      clearLoadError('場次');
    } catch (e) { if (seq === sessionsSeqRef.current) reportLoadError('場次', e, () => loadSessions(course)); }
  };

  const loadCalendarSessions = async () => {
    setCalendarLoading(true);
    try {
      const fromDate = dayjs(`${calendarMonth}-01`).format('YYYY-MM-DD');
      const toDate = dayjs(`${calendarMonth}-01`).endOf('month').format('YYYY-MM-DD');
      const res = await getSessions({ gymId: effectiveGymId, fromDate, toDate });
      setCalendarSessions(res.data.sessions || []);
      clearLoadError('月曆');
    } catch (e) { setCalendarSessions([]); reportLoadError('月曆', e, loadCalendarSessions); }
    finally { setCalendarLoading(false); }
    // 國定假日純視覺提醒（來自排班行事曆「重要事項」休館類別，全館共用、不影響上方場次資料）——
    // 後端要求帶 gymId 才能查（無關資料本身，假日事項一律 gymId:null 全館皆回），super_admin
    // 未選檢視館別時退回隨便一個有效值即可湊滿條件。
    try {
      const evRes = await getScheduleEvents(effectiveGymId || 'gym-hsinchu', calendarMonth);
      const map = {};
      (evRes.data.events || []).filter(e => e.category === 'closure' || e.category === 'holiday').forEach(e => { map[e.date] = e.title; });
      setCalendarHolidays(map);
    } catch (e) { setCalendarHolidays({}); }
  };

  // ⚠️ 由多個場次名單點擊入口觸發，快速切換不同場次時序號防過期回應覆蓋（避免顯示錯的名單）。
  const rosterSeqRef = useRef(0);
  const loadRoster = async (sessionId) => {
    const seq = ++rosterSeqRef.current;
    try {
      const res = await getSessionRoster(sessionId);
      if (seq !== rosterSeqRef.current) return;
      setRoster(res.data);
    } catch (e) {
      if (seq !== rosterSeqRef.current) return;
      // 不吞錯誤：403/失敗顯示真實原因（曾因權限 403 被吞、誤顯示「尚無學員報名」）
      setRoster({ roster: [], error: e.response?.status === 403 ? '無權限檢視名單' : (e.response?.data?.message || '名單載入失敗') });
    }
  };

  const handleCreateCourse = async () => {
    // 梯次專屬資料必填檢查（第二步，畫面上沒有 HTML required 屬性擋，這裡統一把關；
    // 後端 POST /courses 有對稱的權威驗證，這裡只是提早給出清楚的錯誤訊息）
    if (courseForm.maxWaitlist === '' || courseForm.maxWaitlist === null || isNaN(Number(courseForm.maxWaitlist)) || Number(courseForm.maxWaitlist) < 0) {
      showMsg('請填寫候補上限（不開放候補請填 0）', 'red'); return;
    }
    if (courseForm.gymAccessDays === '' || courseForm.gymAccessDays === null || isNaN(Number(courseForm.gymAccessDays))) {
      showMsg('請填寫入館有效天數', 'red'); return;
    }
    if (!courseForm.startDate || !courseForm.endDate) { showMsg('請填寫課程起訖日期', 'red'); return; }
    if (!courseForm.startTime || !courseForm.endTime) { showMsg('請填寫上課時段', 'red'); return; }
    if (!courseForm.instructor?.trim()) { showMsg('請填寫教練', 'red'); return; }
    if (courseForm.type === 'weekly' && (!courseForm.weekdays || courseForm.weekdays.length === 0)) {
      showMsg('請至少選擇一個上課星期', 'red'); return;
    }
    setLoading(true);
    try {
      const catName = categories.find(c => c.id === courseForm.categoryId)?.name || '';
      // 覆寫規則：只送有填的欄位（空＝繼承班別）
      const ov = {};
      const num = (v) => (v === '' || v === null || v === undefined) ? undefined : Number(v);
      if (num(courseForm.leaveDeadlineHours) !== undefined) ov.leaveDeadlineHours = num(courseForm.leaveDeadlineHours);
      if (num(courseForm.maxLeaves) !== undefined) ov.maxLeaves = num(courseForm.maxLeaves);
      if (courseForm.allowMakeup !== '') ov.allowMakeup = courseForm.allowMakeup === true || courseForm.allowMakeup === 'true';
      if (num(courseForm.makeupDeadlineDays) !== undefined) ov.makeupDeadlineDays = num(courseForm.makeupDeadlineDays);
      if (courseForm.allowTrial !== '') ov.allowTrial = courseForm.allowTrial === true || courseForm.allowTrial === 'true';
      ov.trialTarget = courseForm.trialTarget || 'auto'; ov.makeupTarget = courseForm.makeupTarget || 'auto';
      if (num(courseForm.trialPrice) !== undefined) ov.trialPrice = num(courseForm.trialPrice);
      if (num(courseForm.perSessionDeduction) !== undefined) ov.perSessionDeduction = num(courseForm.perSessionDeduction);
      if (num(courseForm.handlingFeeRate) !== undefined) ov.handlingFeeRate = num(courseForm.handlingFeeRate) / 100;
      if (num(courseForm.preStartFeeRate) !== undefined) ov.preStartFeeRate = num(courseForm.preStartFeeRate) / 100;
      if (courseForm.alumniOpenDate) ov.alumniOpenDate = courseForm.alumniOpenDate;
      if (courseForm.enrollOpenDate) ov.enrollOpenDate = courseForm.enrollOpenDate;
      if (courseForm.renewalDeadline) ov.renewalDeadline = courseForm.renewalDeadline;
      if (courseForm.teamOpenDate) ov.teamOpenDate = courseForm.teamOpenDate;
      if (courseForm.generalOpenDate) ov.generalOpenDate = courseForm.generalOpenDate;
      if (courseForm.teamPrice !== '' && courseForm.teamPrice != null) ov.teamPrice = Number(courseForm.teamPrice);
      const isWorkshop = courseForm.type === 'workshop';
      const res = await createCourse({
        ...courseForm,
        gymId: courseForm.gymId || effectiveGymId,   // super_admin 未動館別下拉時 courseForm.gymId 為空 → 補當前檢視館別，避免建出 gymId=null 幽靈課
        leaveDeadlineHours: undefined, maxLeaves: undefined, allowMakeup: undefined, makeupDeadlineDays: undefined,
        allowTrial: undefined, trialPrice: undefined, perSessionDeduction: undefined, handlingFeeRate: undefined, preStartFeeRate: undefined,
        ...ov,
        cohortName: courseForm.cohortName,
        name: catName ? `${catName} ${courseForm.cohortName}` : courseForm.cohortName,
        // 工作坊：店員手填總價＋插班加成；週課：單堂價（整期總價由後端產生場次時連動算出，不手填）
        price: isWorkshop ? parseInt(courseForm.price) : undefined,
        pricePerSession: isWorkshop ? undefined : (parseInt(courseForm.pricePerSession) || 0),
        midpointSurcharge: isWorkshop ? (parseFloat(courseForm.midpointSurcharge) || 1.05) : undefined,
        refundTiers: isWorkshop ? courseForm.refundTiers : undefined,
        paymentMethods: (isWorkshop && courseForm.cashOnly) ? ['cash'] : null,
        // 續報/舊生優惠（比率＋開關，週課專用）
        fullTermRenewalDiscountEnabled: isWorkshop ? undefined : !!courseForm.fullTermRenewalDiscountEnabled,
        fullTermRenewalDiscountRate: isWorkshop ? undefined : (Number(courseForm.fullTermRenewalDiscountRate) || 90) / 100,
        alumniDiscountEnabled: isWorkshop ? undefined : !!courseForm.alumniDiscountEnabled,
        alumniDiscountRate: isWorkshop ? undefined : (Number(courseForm.alumniDiscountRate) || 95) / 100,
        earlyBirdDeadline: isWorkshop ? undefined : (courseForm.earlyBirdEnabled && courseForm.earlyBirdDeadline ? courseForm.earlyBirdDeadline : null),
        earlyBirdRate: isWorkshop ? undefined : (courseForm.earlyBirdEnabled && courseForm.earlyBirdDeadline ? (Number(courseForm.earlyBirdRate) || 95) / 100 : null),
        lateJoinSurcharge: isWorkshop ? undefined : (courseForm.lateJoinSurcharge === '' || courseForm.lateJoinSurcharge == null ? null : Number(courseForm.lateJoinSurcharge)),
        maxStudents: parseInt(courseForm.maxStudents),
        gymAccessDays: parseInt(courseForm.gymAccessDays), // 自開課日起算的入館有效天數（決定 unlimitedPracticeEnd）
        weekdays: courseForm.weekdays.map(Number),
      });
      const newId = res.data.course?.id;
      // 上傳課程海報（若有選；課程已建立，海報失敗不阻斷）
      if (newId && createImageFile) {
        try {
          const fd = new FormData(); fd.append('file', createImageFile);
          await client.post(`/courses/${newId}/image`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        } catch (e) { showMsg('課程已建立，但海報上傳失敗，可到課程編輯重傳', 'red'); }
      }
      // 週課自動產生場次（同一步驟連動算出真正的總堂數與整期總價，見下方訊息）
      if (!isWorkshop && courseForm.weekdays.length > 0 &&
          courseForm.startDate && courseForm.endDate) {
        await generateWeeklySessions(newId, { confirm: true });
        const freshRes = await getCourses(effectiveGymId);
        setCourses(freshRes.data.courses || []);
        const fresh = (freshRes.data.courses || []).find(c => c.id === newId);
        showMsg(fresh
          ? `課程建立成功，已產生 ${fresh.totalSessions} 堂場次，整期費用 NT$${(fresh.price||0).toLocaleString()}`
          : '課程建立成功，場次已自動產生');
      } else {
        showMsg('課程建立成功');
        await loadCourses();
      }
      setShowAddCourse(false);
      setCreateImageFile(null);
    } catch (err) {
      showMsg(err.response?.data?.message || '建立失敗', 'red');
    } finally { setLoading(false); }
  };

  const handleEditCourse = (course) => {
    setEditForm({
      cohortName: course.cohortName || course.name || '',
      weekdays: course.weekdays || [],
      price: course.price || '',
      pricePerSession: course.pricePerSession || '',
      maxStudents: course.maxStudents || 10,
      maxWaitlist: course.maxWaitlist ?? '',
      startDate: course.startDate || '',
      endDate: course.endDate || '',
      startTime: course.startTime || '',
      endTime: course.endTime || '',
      instructor: course.instructor || '',
      totalSessions: course.totalSessions || '',
      // 規則覆寫（''＝用班別預設）：只有梯次真的有覆寫值才顯示
      leaveDeadlineHours: course.leaveDeadlineHours ?? '',
      maxLeaves: course.maxLeaves ?? '',
      makeupDeadlineDays: course.makeupDeadlineDays ?? '',
      perSessionDeduction: course.perSessionDeduction ?? '',
      handlingFeeRate: course.handlingFeeRate != null ? Math.round(course.handlingFeeRate * 100) : '',
      alumniOpenDate: course.alumniOpenDate || '', enrollOpenDate: course.enrollOpenDate || '',
      teamOpenDate: course.teamOpenDate || '', generalOpenDate: course.generalOpenDate || '', teamPrice: course.teamPrice != null ? course.teamPrice : '',
      fullTermRenewalDiscountEnabled: !!course.fullTermRenewalDiscountEnabled,
      fullTermRenewalDiscountRate: course.fullTermRenewalDiscountRate != null ? Math.round(course.fullTermRenewalDiscountRate * 100) : 90,
      alumniDiscountEnabled: !!course.alumniDiscountEnabled,
      alumniDiscountRate: course.alumniDiscountRate != null ? Math.round(course.alumniDiscountRate * 100) : 95,
      earlyBirdEnabled: !!(course.earlyBirdDeadline && course.earlyBirdRate),
      earlyBirdRate: course.earlyBirdRate != null ? Math.round(course.earlyBirdRate * 100) : 95,
      lateJoinSurcharge: course.lateJoinSurcharge ?? '',
      earlyBirdDeadline: course.earlyBirdDeadline || '',
      renewalDeadline: course.renewalDeadline || '',
      preStartFeeRate: course.preStartFeeRate != null ? Math.round(course.preStartFeeRate * 100) : '',
      allowMakeup: course.allowMakeup ?? '',
      allowTrial: course.allowTrial ?? '', trialTarget: course.trialTarget || 'auto', makeupTarget: course.makeupTarget || 'auto',
      trialPrice: course.trialPrice ?? '',
      midpointSurcharge: course.midpointSurcharge || 1.05,
      refundTiers: course.refundTiers || null,
      teamDepositAmount: course.teamDepositAmount || 0,
      partnerGymPrice: course.partnerGymPrice != null ? course.partnerGymPrice : '',
      teamIncludesEntry: !!course.teamIncludesEntry,
      generalIncludesEntry: !!course.generalIncludesEntry,
      partnerGymIncludesEntry: !!course.partnerGymIncludesEntry,
      cashOnly: Array.isArray(course.paymentMethods) && course.paymentMethods.length > 0 && !course.paymentMethods.includes('transfer'),
      type: course.type || 'weekly',
      unlimitedPracticeStart: course.unlimitedPracticeStart || course.startDate || '',
      unlimitedPracticeEnd: course.unlimitedPracticeEnd || course.endDate || '',
      installment: course.installment || { enabled: false, periods: [] },
    });
    setEditingCourse(course);
  };

  const handleUpdateCourse = async () => {
    setLoading(true);
    // 課表（上課星期 / 起訖日）是否有變動 → 需重新產生場次
    const norm = (arr) => [...(arr || [])].map(Number).sort((a, b) => a - b).join(',');
    const courseId = editingCourse.id;
    const scheduleChanged =
      norm(editForm.weekdays) !== norm(editingCourse.weekdays) ||
      editForm.startDate !== editingCourse.startDate ||
      editForm.endDate !== editingCourse.endDate;
    const needRegen = editingCourse.type === 'weekly' && scheduleChanged &&
      editForm.weekdays?.length > 0 && editForm.startDate && editForm.endDate;
    try {
      const { updateCourse } = await import('../../api/courses');
      const ovNum = (v) => (v === '' || v === null || v === undefined) ? null : Number(v);
      const ovBool = (v) => (v === '' || v === null || v === undefined) ? null : (v === true || v === 'true');
      const isWorkshop = (editForm.type || editingCourse?.type) === 'workshop';
      await updateCourse(editingCourse.id, {
        ...editForm,
        name: undefined,                       // 顯示名由後端依 班別名+梯次名 重組
        cohortName: editForm.cohortName,
        // 工作坊：直接改總價＋插班加成；週課：改單堂價（後端讀現有 totalSessions 同步重算整期總價）
        price: isWorkshop ? parseInt(editForm.price) : undefined,
        pricePerSession: isWorkshop ? undefined : (parseInt(editForm.pricePerSession) || 0),
        midpointSurcharge: isWorkshop ? (parseFloat(editForm.midpointSurcharge) || 1.05) : undefined,
        refundTiers: isWorkshop ? editForm.refundTiers : undefined,
        teamDepositAmount: isWorkshop ? (parseInt(editForm.teamDepositAmount) || 0) : undefined,
        partnerGymPrice: isWorkshop ? (editForm.partnerGymPrice === '' ? null : parseInt(editForm.partnerGymPrice)) : undefined,
        teamIncludesEntry: isWorkshop ? !!editForm.teamIncludesEntry : undefined,
        generalIncludesEntry: isWorkshop ? !!editForm.generalIncludesEntry : undefined,
        partnerGymIncludesEntry: isWorkshop ? !!editForm.partnerGymIncludesEntry : undefined,
        paymentMethods: (isWorkshop && editForm.cashOnly) ? ['cash'] : null,
        fullTermRenewalDiscountEnabled: isWorkshop ? undefined : !!editForm.fullTermRenewalDiscountEnabled,
        fullTermRenewalDiscountRate: isWorkshop ? undefined : (Number(editForm.fullTermRenewalDiscountRate) || 90) / 100,
        alumniDiscountEnabled: isWorkshop ? undefined : !!editForm.alumniDiscountEnabled,
        alumniDiscountRate: isWorkshop ? undefined : (Number(editForm.alumniDiscountRate) || 95) / 100,
        earlyBirdDeadline: isWorkshop ? undefined : (editForm.earlyBirdEnabled && editForm.earlyBirdDeadline ? editForm.earlyBirdDeadline : null),
        earlyBirdRate: isWorkshop ? undefined : (editForm.earlyBirdEnabled && editForm.earlyBirdDeadline ? (Number(editForm.earlyBirdRate) || 95) / 100 : null),
        lateJoinSurcharge: isWorkshop ? undefined : (editForm.lateJoinSurcharge === '' || editForm.lateJoinSurcharge == null ? null : Number(editForm.lateJoinSurcharge)),
        maxStudents: parseInt(editForm.maxStudents),
        // 規則：空＝null（清除覆寫、回到班別預設）
        leaveDeadlineHours: ovNum(editForm.leaveDeadlineHours),
        maxLeaves: ovNum(editForm.maxLeaves),
        makeupDeadlineDays: ovNum(editForm.makeupDeadlineDays),
        perSessionDeduction: ovNum(editForm.perSessionDeduction),
        handlingFeeRate: editForm.handlingFeeRate === '' ? null : (parseFloat(editForm.handlingFeeRate) || 0) / 100,
        alumniOpenDate: editForm.alumniOpenDate || null, enrollOpenDate: editForm.enrollOpenDate || null,
        teamOpenDate: editForm.teamOpenDate || null, generalOpenDate: editForm.generalOpenDate || null,
        teamPrice: editForm.teamPrice === '' ? null : Number(editForm.teamPrice),
        renewalDeadline: editForm.renewalDeadline || null,
        preStartFeeRate: editForm.preStartFeeRate === '' ? null : (parseFloat(editForm.preStartFeeRate) || 0) / 100,
        allowMakeup: ovBool(editForm.allowMakeup),
        allowTrial: ovBool(editForm.allowTrial),
        trialTarget: editForm.trialTarget || 'auto', makeupTarget: editForm.makeupTarget || 'auto',
        trialPrice: ovNum(editForm.trialPrice),
      });
      showMsg(needRegen ? '課程已更新，正在依新課表重排場次…' : '課程已更新');
      setEditingCourse(null);
      await loadCourses();
      // 改課表 → 重新產生場次（孤兒場次走確認/轉移流程）
      if (needRegen) await handleGenerateSessions(courseId);
    } catch (err) {
      showMsg(err.response?.data?.message || '更新失敗', 'red');
    } finally { setLoading(false); }
  };

  const handleDeleteCourse = async (course) => {
    if (!window.confirm(`確定要取消「${course.name}」？尚未開始的場次將一併取消，已完成的歷史紀錄會保留。`)) return;
    try {
      await deleteCourse(course.id);
      showMsg('課程已取消');
      await loadCourses();
    } catch (err) {
      showMsg(err.response?.data?.message || '取消失敗', 'red');
    }
  };

  const handleReopenCourse = async (course) => {
    if (!window.confirm(`重新開啟「${course.name}」？將還原這次取消時一併取消的場次與報名（休館停課等其他原因取消的場次不受影響）。`)) return;
    try {
      const res = await reopenCourse(course.id);
      showMsg(`課程已重新開啟（還原場次 ${res.data.sessionsReopened}、報名 ${res.data.enrollmentsRestored}）`);
      await loadCourses();
    } catch (err) {
      showMsg(err.response?.data?.message || '重新開啟失敗', 'red');
    }
  };

  // 停用/啟用課程（會員課程總覽隱藏/顯示，可逆；不通知學員、不動報名，與「取消課程」不同）
  const handleToggleCourseActive = async (course, isActive) => {
    if (!isActive && !window.confirm(`停用「${course.name}」？停用後會員在課程總覽將看不到（不會通知學員、不影響已報名者），日後可再啟用。`)) return;
    try {
      const { updateCourse } = await import('../../api/courses');
      await updateCourse(course.id, { isActive });
      showMsg(isActive ? '課程已啟用' : '課程已停用');
      await loadCourses();
    } catch (err) {
      showMsg(err.response?.data?.message || '操作失敗', 'red');
    }
  };

  const handlePermanentDelete = async (course) => {
    if (!window.confirm(`⚠️ 永久刪除「${course.name}」？\n將一併刪除所有場次、報名與補課紀錄，無法復原。\n（若仍有學員報名會被擋下，請先「取消課程」並處理退費）`)) return;
    try {
      await permanentDeleteCourse(course.id);
      showMsg('課程已永久刪除');
      if (selectedCourse?.id === course.id) setSelectedCourse(null);
      await loadCourses();
    } catch (err) {
      showMsg(err.response?.data?.message || '刪除失敗', 'red');
    }
  };

  const handleGenerateSessions = async (courseId) => {
    try {
      // 先預覽：偵測孤兒場次（有學員、但不在新課表的舊場次）
      const res = await generateWeeklySessions(courseId, { confirm: false });
      if ((res.data.orphans || []).length > 0) {
        setOrphanConfirm({ courseId, ...res.data }); // 跳確認 Modal
        return;
      }
      await runGenerateSessions(courseId); // 無孤兒 → 直接產生
    } catch (err) {
      showMsg(err.response?.data?.message || '產生場次失敗', 'red');
    }
  };

  const runGenerateSessions = async (courseId) => {
    setOrphanBusy(true);
    try {
      const res = await generateWeeklySessions(courseId, { confirm: true });
      showMsg(res.data.message);
      setOrphanConfirm(null);
      await Promise.all([loadSessions(), loadCourses()]); // 同步刷新場次與課程卡（堂數）
    } catch (err) {
      showMsg(err.response?.data?.message || '產生場次失敗', 'red');
    } finally { setOrphanBusy(false); }
  };

  const handleUpdateSession = async (sessionId, data) => {
    try {
      const res = await updateSession(sessionId, data);
      const restored = res?.data?.session?.makeupRestored || res?.data?.makeupRestored || 0;
      showMsg(data.status === 'cancelled'
        ? `場次已取消${restored ? `，已退回 ${restored} 張補課券` : ''}`
        : '場次已更新');
      await loadSessions();
      if (selectedSession?.id === sessionId) setSelectedSession(null);
    } catch (err) {
      showMsg(err.response?.data?.message || '更新失敗', 'red');
    }
  };

  const handleCancelSession = async (sessionId) => {
    if (!window.confirm('確定要取消此場次？\n（補課進來的學員會自動退回補課券、可重新選場次）')) return;
    await handleUpdateSession(sessionId, { status: 'cancelled' });
  };

  const handleCreateSession = async () => {
    if (!selectedCourse || loading) return; // loading 防連點（按鈕已 disabled，此為雙保險）
    if (sessionScheduleIssue(selectedCourse, sessionForm)) return;
    setLoading(true);
    try {
      const enrollMemberIds = addSessionStudents.filter(s => s.checked).map(s => s.memberId);
      await createSession(selectedCourse.id, { ...sessionForm, enrollMemberIds });
      showMsg(`場次建立成功${enrollMemberIds.length ? `，已帶入 ${enrollMemberIds.length} 位學員` : ''}`);
      setShowAddSession(false);
      await loadSessions();
    } catch (err) {
      showMsg(err.response?.data?.message || '建立失敗', 'red');
    } finally { setLoading(false); }
  };

  const handleEnroll = async () => {
    if (!enrollMember || !selectedSession) return;
    setLoading(true);
    try {
      await enrollCourse(selectedSession.id, {
        memberId: enrollMember.id,
        paymentMethod: enrollPayment,
        paymentPlan: enrollPaymentPlan,
      });
      showMsg(`${enrollMember.name} 報名成功`);
      setShowEnroll(false);
      setEnrollMember(null);
      setEnrollQuery('');
      await loadRoster(selectedSession.id);
    } catch (err) {
      showMsg(err.response?.data?.message || '報名失敗', 'red');
    } finally { setLoading(false); }
  };

  const handleMarkAttendance = async (sessionId, memberId, status) => {
    try {
      await markAttendance(sessionId, { memberId, status });
      showMsg('出席狀態已更新');
      await loadRoster(sessionId);
    } catch (err) {
      showMsg(err.response?.data?.message || '更新失敗', 'red');
    }
  };

  // 下載整門課的出缺席點名表 CSV（走 axios client，interceptor 自動帶正確 token）
  const downloadAttendanceCSV = async (courseId, courseName) => {
    try {
      const r = await client.get(`/courses/${courseId}/attendance/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a'); a.href = url;
      a.download = `${courseName || '課程'}_出缺席_${dayjs().format('YYYY-MM-DD')}.csv`;
      a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e) {
      showMsg(e.response?.status === 403 ? '權限不足：僅管理員可下載' : '下載失敗，請重新登入後再試', 'red');
    }
  };

  // 下載整門課的完整報名名單 CSV（主要供工作坊用；每筆報名一列，含場次/狀態/出席/付款/金額/各類備註）
  const downloadRosterCSV = async (courseId, courseName) => {
    try {
      const r = await client.get(`/courses/${courseId}/roster/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a'); a.href = url;
      a.download = `${courseName || '課程'}_名單_${dayjs().format('YYYY-MM-DD')}.csv`;
      a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e) {
      showMsg(e.response?.status === 403 ? '權限不足：僅管理員可下載' : '下載失敗，請重新登入後再試', 'red');
    }
  };

  const searchEnrollMember = async (q) => {
    setEnrollQuery(q);
    if (q.length < 2) { setEnrollResults([]); return; }
    const res = await searchMembers(q);
    setEnrollResults(res.data.members || []);
  };

  // ⚠️ loadLmAll 與 loadLeaveMakeup 共用同一個 lmSummary 狀態（切換「全部課程」與「單一課程」檢視），
  // 快速切換不同課程/檢視模式時共用序號防過期回應覆蓋（例：先點課程A又立刻點課程B，A 的回應較晚
  // 到達時不該蓋掉已顯示的 B）。
  const lmSeqRef = useRef(0);
  const loadLmAll = async (sel) => {
    const seq = ++lmSeqRef.current;
    setLmSummary({ loading: true, mode: 'all', sel });
    try {
      if (sel === 'all') {
        const params = effectiveGymId ? { gymId: effectiveGymId } : {};
        const r = await client.get('/courses/leave-makeup-summary/all', { params });
        if (seq !== lmSeqRef.current) return;
        setLmSummary({ loading: false, mode: 'all', sel: 'all', groups: r.data.groups || [], crossMakeups: r.data.crossMakeups || [], overdueMakeups: r.data.overdueMakeups || [], historicalLeaves: r.data.historicalLeaves || [] });
      } else {
        const r = await client.get(`/courses/${sel}/leave-makeup-summary`);
        if (seq !== lmSeqRef.current) return;
        setLmSummary({ loading: false, mode: 'all', sel, groups: [r.data] });
      }
    } catch (e) { if (seq === lmSeqRef.current) { setLmSummary(null); alert(e.response?.data?.message || '載入失敗'); } }
  };
  const loadLeaveMakeup = async (c) => {
    const seq = ++lmSeqRef.current;
    setLmSummary({ loading: true, courseName: c.name });
    try {
      const r = await client.get(`/courses/${c.id}/leave-makeup-summary`);
      if (seq !== lmSeqRef.current) return;
      setLmSummary({ loading: false, ...r.data });
    } catch (e) { if (seq === lmSeqRef.current) { setLmSummary(null); alert(e.response?.data?.message || '載入失敗'); } }
  };
  // 政策上不自動發補課券的課程（如虹瑩進階班）——館方協助手動核發；核發後重新載入目前檢視（全部/單一課程皆共用 lmSummary）
  const handleManualMakeup = async (memberId, courseId) => {
    if (!window.confirm('確定要手動核發 1 張補課券給此學員？')) return;
    try {
      await client.post('/courses/manual-makeup-credit', { memberId, courseId });
      if (lmSummary?.mode === 'all') await loadLmAll(lmSummary.sel);
      else await loadLeaveMakeup({ id: courseId, name: lmSummary?.course?.name || lmSummary?.courseName || '' });
    } catch (e) { alert(e.response?.data?.message || '核發失敗'); }
  };
const [closureTarget, setClosureTarget] = useState(null); // 休館停課確認 {session}
  const doClosureCancel = async () => {
    if (!closureTarget) return;
    try {
      const r = await client.post(`/courses/sessions/${closureTarget.id}/closure-cancel`, { reason: '休館停課' });
      alert(r.data?.message || '已停課並發放補課券');
      setClosureTarget(null); setSelectedSession(null); setRoster(null);
      if (selectedCourse) loadSessions(selectedCourse);
    } catch (e) { alert(e.response?.data?.message || '停課失敗'); }
  };
  const downloadLmAllCSV = () => {
    const gs = lmSummary?.groups || [];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['課程','姓名','電話','請假日期','請假次數','請假上限','補課額度(剩/共)','補課到期','已排補課'].join(',')];
    gs.forEach(g => {
      (g.rows||[]).forEach(r => lines.push([
        esc(g.course?.name), esc(r.memberName), esc(r.memberPhone), esc((r.leaves||[]).join('、')),
        r.leaveCount, r.leaveCap, esc(`${r.makeupAvailable}/${r.makeupTotal}`), esc(r.makeupExpiresAt||''),
        esc((r.bookedMakeups||[]).map(b=>`${b.date} ${b.startTime} ${b.courseName}${b.note?'('+b.note+')':''}${b.taken?(b.attended?'(已上)':'(未出席)'):''}`).join('、')),
      ].join(',')));
      (g.pendingClaims||[]).forEach(pc => lines.push([esc(g.course?.name), esc(pc.name+'（未認領）'),'',esc((pc.leaveDates||[]).join('、')),(pc.leaveDates||[]).length,'','','',''].join(',')));
    });
    (lmSummary?.crossMakeups||[]).forEach(cm => lines.push([esc('跨期補課（'+(cm.sourceCourse||'')+'）'), esc(cm.name),'',esc((cm.leaveDates||[]).join('、')),(cm.leaveDates||[]).length,'','',esc(cm.deadline||''),esc(cm.status==='done'?`已完成${cm.doneAt?'（'+cm.doneAt+'）':''}`:(cm.targetDate?`${cm.targetCourse||''} ${cm.targetDate}`:'待安排'))].join(',')));
    (lmSummary?.overdueMakeups||[]).forEach(o => lines.push([esc('近三個月逾期未補課'), esc(o.memberName),'','','','','',esc(o.expiredDate||''),esc(o.courseName||'')].join(',')));
    (lmSummary?.historicalLeaves||[]).forEach(p => lines.push([esc('歷史請假紀錄（匯入）'), esc(p.name+(p.registered?'':'（尚未註冊）')), esc(p.phone||''), esc(p.records.map(r=>`${r.date} ${r.courseType}${r.reason?'('+r.reason+')':''}`).join('、')), p.records.length,'','','',''].join(',')));
    const blob = new Blob(['\ufeff'+lines.join('\n')], { type:'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `假補總表_${new Date().toISOString().slice(0,10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  const downloadLeaveMakeupCSV = () => {
    if (lmSummary?.mode === 'all') { downloadLmAllCSV(); return; }
    if (!lmSummary?.rows) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['姓名','電話','請假日期','請假次數','請假上限','補課額度(剩/共)','補課到期','已排補課'];
    const lines = [head.join(',')];
    lmSummary.rows.forEach(r => lines.push([
      esc(r.memberName), esc(r.memberPhone), esc((r.leaves||[]).join('、')),
      r.leaveCount, r.leaveCap, esc(`${r.makeupAvailable}/${r.makeupTotal}`), esc(r.makeupExpiresAt||''),
      esc((r.bookedMakeups||[]).map(b=>`${b.date} ${b.startTime} ${b.courseName}${b.note?'('+b.note+')':''}${b.taken?(b.attended?'(已上)':'(未出席)'):''}`).join('、')),
    ].join(',')));
    (lmSummary.pendingClaims||[]).forEach(pc => lines.push([esc(pc.name+'（未認領）'),'',esc((pc.leaveDates||[]).join('、')),(pc.leaveDates||[]).length,'','','',''].join(',')));
    const blob = new Blob(['\ufeff'+lines.join('\n')], { type:'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `${lmSummary.course?.name||'課程'}_請假補課_${new Date().toISOString().slice(0,10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  const copyEnrollLink = (c) => {
    const url = `https://app.redrocktaiwan.com/member/courses?course=${c.id}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => showMsg('報名連結已複製，可貼到 LINE 分享：\n' + url),
        () => window.prompt('複製此報名連結：', url)
      );
    } else { window.prompt('複製此報名連結：', url); }
  };
  // 公開報名連結（免登入、訪客可用，不需要先註冊帳號）
  const copyPublicLink = (url) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => showMsg('公開報名連結已複製，可分享給非會員：\n' + url),
        () => window.prompt('複製此公開報名連結：', url)
      );
    } else { window.prompt('複製此公開報名連結：', url); }
  };
  const copyPublicEnrollLink = (c) => copyPublicLink(`https://app.redrocktaiwan.com/book/course?course=${c.id}`);
  const copyPublicCategoryLink = (cat) => copyPublicLink(`https://app.redrocktaiwan.com/book/category?id=${cat.id}`);
  const copyPublicWorkshopLink = (courseId, sessionId) => copyPublicLink(`https://app.redrocktaiwan.com/book/workshop?course=${courseId}&session=${sessionId}`);
  const copyPublicTrialLink = (sessionId) => copyPublicLink(`https://app.redrocktaiwan.com/book/trial?session=${sessionId}`);
  // ⚠️ 由多個課程名單點擊入口＋深連結觸發，快速切換不同課程時序號防過期回應覆蓋。
  const courseRosterSeqRef = useRef(0);
  const loadCourseRoster = async (course) => {
    const seq = ++courseRosterSeqRef.current;
    setRosterModal({ course, enrollments: null });
    setRosterLoading(true);
    try {
      const res = await client.get(`/courses/${course.id}/enrollments`);
      if (seq !== courseRosterSeqRef.current) return;
      const enrollments = res.data.enrollments || [];
      setRosterModal({ course, enrollments });
    } catch(e) { if (seq === courseRosterSeqRef.current) setRosterModal({ course, enrollments: [] }); }
    finally { if (seq === courseRosterSeqRef.current) setRosterLoading(false); }
  };

  // 管理員為（插班）學員個別填寫可請假次數（空＝回課程整期預設）
  const saveLeaveAllowance = async (courseId, memberId, raw) => {
    setSavingLeave(true);
    try {
      const res = await client.put(`/courses/${courseId}/members/${memberId}/max-leaves`, { maxLeavesAllowed: raw === '' ? null : parseInt(raw, 10) });
      setRosterModal(rm => rm ? { ...rm, enrollments: rm.enrollments.map(e => e.memberId === memberId ? { ...e, maxLeavesAllowed: res.data.maxLeavesAllowed } : e) } : rm);
      setEditLeave(null);
      showMsg(res.data.message || '已更新');
    } catch (e) { showMsg(e.response?.data?.message || '更新失敗', 'red'); }
    finally { setSavingLeave(false); }
  };

  // 工作坊保證金：退還／沒收（獨立於出席標記之外的店員動作）
  const [depositActionLoading, setDepositActionLoading] = useState(null); // enrollmentId 進行中
  const handleRefundDeposit = async (m) => {
    if (!window.confirm(`確定退還 ${m.memberName} 的保證金 NT$${m.depositAmount}？`)) return;
    setDepositActionLoading(m.enrollmentId);
    try {
      const res = await refundDeposit(m.enrollmentId);
      setRosterModal(rm => rm ? { ...rm, enrollments: rm.enrollments.map(e => e.enrollmentId === m.enrollmentId ? { ...e, depositResolved: true, depositResolution: 'refunded' } : e) } : rm);
      showMsg(res.data.message || '已退還');
    } catch (e) { showMsg(e.response?.data?.message || '退還失敗', 'red'); }
    finally { setDepositActionLoading(null); }
  };
  const handleForfeitDeposit = async (m) => {
    if (!window.confirm(`確定沒收 ${m.memberName} 的保證金 NT$${m.depositAmount}？（會員未出席）`)) return;
    setDepositActionLoading(m.enrollmentId);
    try {
      const res = await forfeitDeposit(m.enrollmentId);
      setRosterModal(rm => rm ? { ...rm, enrollments: rm.enrollments.map(e => e.enrollmentId === m.enrollmentId ? { ...e, depositResolved: true, depositResolution: 'forfeited' } : e) } : rm);
      showMsg(res.data.message || '已沒收');
    } catch (e) { showMsg(e.response?.data?.message || '沒收失敗', 'red'); }
    finally { setDepositActionLoading(null); }
  };

  const courseTypeLabel = (t) => t === 'weekly' ? '週課' : '工作坊';
  const STATUS_LABEL_MAP = {
    enrolling:      { type:'blue',  label:'報名中' },
    starting_soon:  { type:'warn',  label:'即將開始' },
    ongoing:        { type:'ok',    label:'進行中' },
    full:           { type:'red',   label:'已滿' },
    ended:          { type:'gray',  label:'已結束' },
    cancelled:      { type:'gray',  label:'已取消' },
  };
  const courseStatus = (c) => STATUS_LABEL_MAP[c.statusLabel] || { type:'blue', label:'計畫中' };

  const COURSE_TABS = [
    { key:'categories', icon:'🏷️', label:'班別管理' },
    { key:'courses',    icon:'📚', label:'課程列表' },
    { key:'sessions',   icon:'🕐', label:'場次管理' },
    { key:'calendar',   icon:'📅', label:'月曆' },
  ];

  return (
    <div style={{ padding: embedded?0:20, background:'#F7F3F3' }}>
      {showPauseCredits && <PauseCreditsModal onClose={() => setShowPauseCredits(false)} />}
      {loadError && (
        <div style={{ background:'#FCEBEB', border:'0.5px solid #F09595', borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:13, color:'#A32D2D', display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, flexWrap:'wrap' }}>
          <span>⚠️ {loadError.label}載入失敗（{loadError.detail}），畫面上的資料可能不完整，不是真的沒有資料。</span>
          <span style={{ display:'flex', gap:12 }}>
            <button onClick={() => { const r = loadError.retry; setLoadError(null); r && r(); }}
              style={{ border:'0.5px solid #A32D2D', background:'#fff', color:'#A32D2D', borderRadius:6, padding:'4px 12px', fontSize:12, cursor:'pointer' }}>重新載入</button>
            <span style={{ cursor:'pointer' }} onClick={() => setLoadError(null)}>✕</span>
          </span>
        </div>
      )}
      {msg && (
        <div style={{ background: msgType==='ok'?'#E6F4EB':'#FCEBEB', border:`0.5px solid ${msgType==='ok'?'#B3DEC0':'#F09595'}`, borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:13, color: msgType==='ok'?'#2D7D46':'#A32D2D', display:'flex', justifyContent:'space-between' }}>
          {msg} <span style={{ cursor:'pointer' }} onClick={() => setMsg('')}>✕</span>
        </div>
      )}

      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:16 }}>
        <SegmentedTabs wrap minTabWidth={130} tabs={COURSE_TABS} value={tab} onChange={setTab} style={{ flex:'1 1 280px', minWidth:0 }} />
        {tab === 'courses' && (
          <button onClick={() => loadLmAll('all')}
            style={{ height:36, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:13, cursor:'pointer' }}>
            📋 假補總表
          </button>
        )}
        {tab === 'courses' && (
          <button onClick={() => setShowPauseCredits(true)}
            style={{ height:36, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #854F0B', color:'#854F0B', fontSize:13, cursor:'pointer' }}>
            ⏸ 暫停回課
          </button>
        )}
        {tab === 'courses' && selectedCategory && (
          <button onClick={() => {
            setCreateStep(1);
            setCreateImageFile(null);
            // 只在班別第二層顯示 → 預帶當前班別
            const preCat = categories.find(c => c.name === selectedCategory)?.id || '';
            setCourseForm({ ...EMPTY_COURSE_FORM, weekdays: [], categoryId: preCat, gymId: effectiveGymId || '' });
            setCopyFrom(''); setCreateStep(1); setShowOverrideRules(false); setCreateImageFile(null);
            setShowAddCourse(true);
          }}
            style={{ height:36, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
            ＋ 加開梯次
          </button>
        )}
        {tab === 'sessions' && selectedCourse && (
          <button onClick={() => openAddSession(selectedCourse)}
            style={{ height:36, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
            ＋ 新增場次
          </button>
        )}
      </div>

      {/* ── 課程列表（兩層：類別總頁 → 各梯次）── */}
      {tab === 'courses' && ((() => {
        // 依班別分組（無班別歸「其他」），班別再依大類分區
        const groups = {};
        courses.forEach(c => { const k = c.categoryName || '其他'; (groups[k] = groups[k] || []).push(c); });
        const names = Object.keys(groups).sort((a, b) => a === '其他' ? 1 : b === '其他' ? -1 : a.localeCompare(b, 'zh-Hant'));

        // ── 第一層：大類 → 班別卡 ──
        if (!selectedCategory) {
          const byGroup = {};
          names.forEach(gname => {
            const gk = groups[gname][0]?.categoryGroup || 'special';
            (byGroup[gk] = byGroup[gk] || []).push(gname);
          });
          // 空班別（啟用但尚無梯次）也列出，標「尚未開課」——點入即可加開第一梯
          categories.filter(cat => cat.isActive && !groups[cat.name]).forEach(cat => {
            const gk = GROUP_ORDER.includes(cat.group) ? cat.group : 'special';
            groups[cat.name] = [];
            (byGroup[gk] = byGroup[gk] || []).push(cat.name);
          });
          return (
            <>
              {GROUP_ORDER.map(gk => (
                <div key={gk} style={{ marginBottom:20 }}>
                  <div style={{ fontSize:14, fontWeight:700, color:'#8B1A1A', margin:'0 0 10px 2px' }}>{GROUP_LABEL[gk]}</div>
                  <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                    {!(byGroup[gk]?.length) && (
                      <div style={{ padding:'14px 16px', color:'#bbb', fontSize:12 }}>（尚無班別——到「班別管理」新增）</div>
                    )}
                    {(byGroup[gk] || []).map(gname => {
                      const g = groups[gname];
                      const empty = g.length === 0;
                      const prices = g.map(c => c.price || 0);
                      const minP = empty ? 0 : Math.min(...prices), maxP = empty ? 0 : Math.max(...prices);
                      const enrolled = g.reduce((s, c) => s + (c.enrolledCount || 0), 0);
                      const cap = g.reduce((s, c) => s + (c.maxStudents || 0), 0);
                      const anyInactive = g.some(c => c.isActive === false && c.status !== 'cancelled');
                      const catGymIds = [...new Set(g.map(c => c.gymId))];
                      const catPrefix = catGymIds.length === 1 ? gymPrefix(catGymIds[0]) : '';
                      return (
                        <div key={gname} onClick={() => setSelectedCategory(gname)}
                          style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer', opacity: empty ? 0.75 : 1 }}>
                          <div style={{ fontWeight:600, fontSize:14, flex:'1 1 200px', minWidth:0 }}>
                            {catPrefix}{gname}
                            {empty && <span style={{ fontSize:10, fontWeight:600, color:'#854F0B', background:'#FAEEDA', borderRadius:6, padding:'1px 6px', marginLeft:8 }}>尚未開課</span>}
                          </div>
                          <div style={{ fontSize:12, color:'#666', width:60, textAlign:'right' }}>{g.length} 梯</div>
                          <div style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace', width:150, textAlign:'right' }}>
                            {empty ? '—' : <>NT${minP.toLocaleString()}{maxP !== minP && `～${maxP.toLocaleString()}`}</>}
                          </div>
                          <div style={{ fontSize:12, color:'#999', width:130, textAlign:'right' }}>{empty ? '' : `正取 ${enrolled}/${cap}${anyInactive ? ' · 含停用' : ''}`}</div>
                          <span style={{ color:'#8B1A1A', fontWeight:600 }}>›</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {Object.keys(byGroup).filter(gk => !GROUP_ORDER.includes(gk)).length > 0 && null}
            </>
          );
        }

        // ── 第二層：某類別的各梯次 ──
        // 排序：進行中最前 → 報名中/即將開始/已滿 → 已結束 → 取消最後；同組內依開課日期→名稱
        const _statusRank = (c) => ({ ongoing:0, starting_soon:1, full:1, enrolling:1, ended:2, cancelled:3 })[c.statusLabel] ?? 1;
        const list = [...(groups[selectedCategory] || [])].sort((a, b) =>
          _statusRank(a) - _statusRank(b) || (a.startDate || '').localeCompare(b.startDate || '') || (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
        const selectableIds = list.filter(c => c.status !== 'cancelled').map(c => c.id);
        const allNoticeSelected = selectableIds.length > 0 && selectableIds.every(id => selectedNoticeCourseIds.has(id));
        return (
          <>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14, flexWrap:'wrap' }}>
              <button onClick={() => setSelectedCategory(null)}
                style={{ height:32, padding:'0 12px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:13, cursor:'pointer' }}>← 返回課程總頁</button>
              <div style={{ fontWeight:700, fontSize:16 }}>{(() => { const ids = [...new Set(list.map(c => c.gymId))]; return ids.length === 1 ? gymPrefix(ids[0]) : ''; })()}{selectedCategory}</div>
              <span style={{ fontSize:12, color:'#999' }}>{list.length} 梯</span>
              {selectableIds.length > 1 && (
                <button onClick={() => setSelectedNoticeCourseIds(allNoticeSelected ? new Set() : new Set(selectableIds))}
                  style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:11, cursor:'pointer' }}>
                  {allNoticeSelected ? '取消全選' : '全選勾選開課通知'}
                </button>
              )}
              <div style={{ flex:1 }} />
              {selectedNoticeCourseIds.size > 0 && (
                <>
                  <span style={{ fontSize:12, color:'#8B4513' }}>已勾選 {selectedNoticeCourseIds.size} 梯</span>
                  <button onClick={() => openCourseNotice(list.filter(c => selectedNoticeCourseIds.has(c.id)))}
                    style={{ height:32, padding:'0 14px', borderRadius:8, background:'#FBF5F5', border:'0.5px solid #D4B896', color:'#8B4513', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                    📧 一起發送開課通知（{selectedNoticeCourseIds.size} 梯）
                  </button>
                </>
              )}
            </div>
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
              {list.length === 0 && (
                <div style={{ padding:36, textAlign:'center', color:'#999', fontSize:13 }}>
                  此班別尚未開課——點右上「＋ 加開梯次」開設第一梯
                </div>
              )}
              {list.map(c => {
                const st = courseStatus(c);
                const inactive = c.isActive === false && c.status !== 'cancelled';
                const wk = (c.weekdays || []).map(d => '日一二三四五六'[d]).join('、');
                return (
                  <div key={c.id} onClick={() => c.status !== 'cancelled' && handleEditCourse(c)}
                    style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', cursor: c.status !== 'cancelled' ? 'pointer' : 'default', opacity: inactive ? 0.55 : 1, flexWrap:'wrap' }}>
                    {c.status !== 'cancelled' && (
                      <input type="checkbox" checked={selectedNoticeCourseIds.has(c.id)} title="勾選以一起發送開課通知"
                        onClick={e => e.stopPropagation()}
                        onChange={e => setSelectedNoticeCourseIds(prev => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(c.id); else next.delete(c.id);
                          return next;
                        })}
                        style={{ width:16, height:16, cursor:'pointer', flexShrink:0 }} />
                    )}
                    <div style={{ flex:'1 1 220px', minWidth:0 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                        <span style={{ fontWeight:600, fontSize:14 }}>{gymPrefix(c.gymId)}{c.name}</span>
                        <Tag type={c.type==='weekly'?'blue':'purple'}>{courseTypeLabel(c.type)}</Tag>
                        {inactive && <Tag type="gray">已停用</Tag>}
                        <Tag type={st.type}>{st.label}</Tag>
                      </div>
                      <div style={{ fontSize:12, color:'#999', marginTop:3 }}>
                        {wk && c.type !== 'workshop' ? `每週${wk} ` : ''}{c.startTime}~{c.endTime} · {c.type === 'workshop' ? c.startDate : `${c.startDate}~${c.endDate}`} · 👟{c.instructor || '—'}
                      </div>
                    </div>
                    <div style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace', width:90, textAlign:'right' }}>NT${(c.price||0).toLocaleString()}</div>
                    <div style={{ fontSize:12, color:'#666', width:150, textAlign:'right' }}>
                      <div><span style={{ fontWeight:600 }}>{c.enrolledCount || 0}/{c.maxStudents} 人</span></div>
                      {c.waitlistCount > 0 && <div style={{ fontSize:11, color:'#A66A00', marginTop:2 }}>候補 {c.waitlistCount} 人</div>}
                    </div>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6, minWidth:0 }} onClick={e => e.stopPropagation()}>
                      <button onClick={() => { setSelectedCourse(c); setSelectedSession(null); setRoster(null); setTab('sessions'); }}
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:11, cursor:'pointer' }}>場次</button>
                      <button onClick={() => loadCourseRoster(c)}
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#8B1A1A', border:'none', color:'#fff', fontSize:11, cursor:'pointer' }}>名單</button>
                      <button onClick={() => copyEnrollLink(c)}
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:11, cursor:'pointer' }}>🔗 連結</button>
                      {/* 工作坊也開放此連結——2026-09-30 補：公開頁已能列出該梯次全部場次讓訪客挑選，
                          一個連結涵蓋整個梯次，不用再各自複製每一場的「公開報名連結」給客人。 */}
                      <button onClick={() => copyPublicEnrollLink(c)} title="免登入，非會員也能用此連結報名"
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer' }}>🔗 公開報名連結</button>
                      <SimulateRegistrationButton type="course" targetId={c.id} />
                      {c.type !== 'workshop' && c.categoryGroup !== 'workshop' && (
                      <button onClick={() => loadLeaveMakeup(c)}
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer' }}>假補</button>
                      )}
                      {c.status !== 'cancelled' && (
                      <button onClick={() => openCourseReminder(c)} title="在會員 App 首頁「課程活動提醒」加一則自訂卡片給此梯次目前正取的常態學員"
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #E8B4B4', color:'#8B1A1A', fontSize:11, cursor:'pointer' }}>🔔 首頁提醒</button>
                      )}
                      {c.status !== 'cancelled' && (
                      <button onClick={() => openCourseNotice([c])} title={c.lastNoticeSentAt ? '可再發送一次' : undefined}
                        style={{ height:28, padding:'0 10px', borderRadius:6, background:'#FBF5F5', border:'0.5px solid #D4B896', color:'#8B4513', fontSize:11, cursor:'pointer' }}>
                        {c.lastNoticeSentAt ? `📧 ${dayjs(c.lastNoticeSentAt._seconds ? c.lastNoticeSentAt._seconds*1000 : c.lastNoticeSentAt).format('MM/DD')} 已發送開課通知` : '📧 開課前通知'}
                      </button>
                      )}
                      {c.status !== 'cancelled' && (inactive ? (
                        <button onClick={() => handleToggleCourseActive(c, true)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:11, cursor:'pointer' }}>啟用</button>
                      ) : (
                        <button onClick={() => handleToggleCourseActive(c, false)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #B5762B', color:'#B5762B', fontSize:11, cursor:'pointer' }}>停用</button>
                      ))}
                      {c.status !== 'cancelled' ? (
                        <button onClick={() => handleDeleteCourse(c)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:11, cursor:'pointer' }}>取消</button>
                      ) : (
                        <button onClick={() => handleReopenCourse(c)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:11, cursor:'pointer' }}>重新開啟</button>
                      )}
                      {isSuperAdmin && (
                        <button onClick={() => handlePermanentDelete(c)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#A32D2D', border:'none', color:'#fff', fontSize:11, cursor:'pointer' }}>刪除</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize:11, color:'#999', marginTop:8 }}>點擊梯次列即可編輯；「場次」進場次管理、「名單」看報名學員。人數＝系統報名＋外部佔用（佔用＝舊系統/BeClass 帶入的既有報名，滑鼠停在人數上可看佔用說明；到編輯視窗可調整佔用數與說明）。</div>
          </>
        );
      })())}

      {/* ── 月曆 ── */}
      {tab === 'calendar' && (
        <div>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:14, marginBottom:16 }}>
            <button onClick={() => { setCalendarMonth(dayjs(`${calendarMonth}-01`).subtract(1,'month').format('YYYY-MM')); setCalendarSelectedDate(null); }}
              style={{ width:34, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', cursor:'pointer', fontSize:16, color:'#333', fontWeight:600 }}>‹</button>
            <div style={{ fontSize:16, fontWeight:600, minWidth:100, textAlign:'center' }}>{dayjs(`${calendarMonth}-01`).format('YYYY年MM月')}</div>
            <button onClick={() => { setCalendarMonth(dayjs(`${calendarMonth}-01`).add(1,'month').format('YYYY-MM')); setCalendarSelectedDate(null); }}
              style={{ width:34, height:34, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', cursor:'pointer', fontSize:16, color:'#333', fontWeight:600 }}>›</button>
            <button onClick={() => { setCalendarMonth(dayjs().format('YYYY-MM')); setCalendarSelectedDate(null); }}
              style={{ height:34, padding:'0 12px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', cursor:'pointer', fontSize:12, color:'#666' }}>回到本月</button>
          </div>

          {/* 課程篩選：依「課程（班別）」而非梯次——選定後顯示該班別所有梯次的場次 */}
          <div style={{ display:'flex', justifyContent:'center', marginBottom:14 }}>
            <select value={calCourseFilter} onChange={e => setCalCourseFilter(e.target.value)}
              style={{ height:34, minWidth:220, maxWidth:'90%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', outline:'none' }}>
              <option value=''>全部課程</option>
              {(() => {
                const catByCourse = {};
                courses.forEach(c => { catByCourse[c.id] = c.categoryName || '其他'; });
                const cats = [...new Set(calendarSessions.filter(s => s.status !== 'cancelled' && s.courseId)
                  .map(s => catByCourse[s.courseId] || '其他'))];
                return cats.sort((a, b) => a === '其他' ? 1 : b === '其他' ? -1 : a.localeCompare(b, 'zh-Hant'))
                  .map(cat => <option key={cat} value={cat}>{cat}</option>);
              })()}
            </select>
          </div>

          {calendarLoading ? (
            <div style={{ textAlign:'center', padding:60, color:'#999', fontSize:13 }}>載入中...</div>
          ) : (() => {
            const startOfMonth = dayjs(`${calendarMonth}-01`);
            const daysInMonth = startOfMonth.daysInMonth();
            const firstDow = startOfMonth.day();
            const cells = [];
            for (let i = 0; i < firstDow; i++) cells.push(null);
            for (let d = 1; d <= daysInMonth; d++) cells.push(startOfMonth.date(d).format('YYYY-MM-DD'));

            const _catByCourse = {};
            courses.forEach(c => { _catByCourse[c.id] = c.categoryName || '其他'; });
            const sessionsForDate = (date) => calendarSessions.filter(s => s.date === date && s.status !== 'cancelled'
              && (!calCourseFilter || (_catByCourse[s.courseId] || '其他') === calCourseFilter));
            const today = dayjs().format('YYYY-MM-DD');

            return (
              <>
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflowX:'auto', WebkitOverflowScrolling:'touch', marginBottom:16 }}>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))', background:'#FBF5F5', minWidth:640 }}>
                    {['日','一','二','三','四','五','六'].map(d => <div key={d} style={{ padding:'8px 0', textAlign:'center', fontSize:11, color:'#999', fontWeight:600 }}>{d}</div>)}
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))', minWidth:640 }}>
                    {cells.map((date, idx) => {
                      const daySessions = date ? sessionsForDate(date) : [];
                      const totalEnrolled = daySessions.reduce((sum,s) => sum + (s.enrolledCount||0), 0);
                      const isToday = date === today;
                      const isSelected = date === calendarSelectedDate;
                      return (
                        <div key={idx} onClick={() => date && daySessions.length > 0 && setCalendarSelectedDate(date)}
                          style={{
                            minHeight:90, borderRight:'0.5px solid #F5EFEF', borderBottom:'0.5px solid #F5EFEF',
                            padding:6, cursor: date && daySessions.length > 0 ? 'pointer' : 'default',
                            background: isSelected ? '#FBF0F0' : isToday ? '#FFFBF0' : '#fff',
                          }}>
                          {date && (
                            <>
                              <div style={{ fontSize:11, color: isToday ? '#8B1A1A' : '#999', fontWeight: isToday ? 700 : 400, marginBottom:4 }}>{dayjs(date).date()}</div>
                              {calendarHolidays[date] && (
                                <div title={calendarHolidays[date]} style={{ fontSize:9, color:'#A32D2D', fontWeight:600, marginBottom:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>⛔ {calendarHolidays[date]}</div>
                              )}
                              {daySessions.length > 0 && (
                                <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
                                  {[...daySessions].sort(sortSessionsByStartThenStroke).map(s => {
                                    const col = courseColor(s.courseId || s.courseName);
                                    return (
                                    <div key={s.id} style={{ fontSize:9, background:col.bg, borderRadius:4, padding:'2px 3px', lineHeight:1.25, overflow:'hidden' }}>
                                      <div style={{ fontWeight:600, color:col.fg, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{s.courseName}</div>
                                      <div style={{ color:col.fg, opacity:.8, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>👟{s.instructor || '—'}·{(s.registeredCount ?? s.enrolledCount ?? 0)}人{sessionRemain(s) !== null && (sessionRemain(s) === 0 ? '·滿' : `·剩${sessionRemain(s)}`)}</div>
                                    </div>
                                    );
                                  })}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {calendarSelectedDate ? (
                  <div>
                    <div style={{ fontSize:12, color:'#999', marginBottom:8 }}>{dayjs(calendarSelectedDate).format('MM月DD日')} 課程場次</div>
                    {sessionsForDate(calendarSelectedDate).sort(sortSessionsByStartThenStroke).map(s => (
                      <div key={s.id} onClick={() => { setRosterSession(s); loadRoster(s.id); }}
                        style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, marginBottom:8, cursor:'pointer' }}>
                        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                          <div>
                            <div style={{ fontWeight:600, fontSize:14 }}>{s.courseName}</div>
                            <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                              {s.startTime}～{s.endTime}{s.instructor ? ` · 👟 ${s.instructor}` : ''}
                              {s.isSubstitute && <span style={{ marginLeft:6, fontSize:10, fontWeight:600, padding:'1px 6px', borderRadius:5, background:'#FFF3E0', color:'#B26A00' }}>代班{s.originalInstructor?`（原 ${s.originalInstructor}）`:''}</span>}
                            </div>
                          </div>
                          <div style={{ display:'flex', gap:6, flexWrap:'wrap', justifyContent:'flex-end' }}>
                            <Tag type="ok">報名 {s.registeredCount ?? s.enrolledCount ?? 0}</Tag>
                            <Tag type="blue">預計上課 {s.expectedCount ?? s.enrolledCount ?? 0}</Tag>
                            {(s.leaveCount||0) > 0 && <Tag type="gray">請假 {s.leaveCount}</Tag>}
                            {(s.makeupCount||0) > 0 && <Tag type="blue">補課 {s.makeupCount}</Tag>}
                            {(s.trialCount||0) > 0 && <Tag type="blue">試上 {s.trialCount}</Tag>}
                            {sessionRemain(s) !== null && (
                              sessionRemain(s) === 0
                                ? <Tag type="red">額滿</Tag>
                                : <Tag type="warn">剩 {sessionRemain(s)}</Tag>
                            )}
                          </div>
                        </div>
                        <div style={{ marginTop:8, textAlign:'right', display:'flex', gap:6, justifyContent:'flex-end' }}>
                          {s.isSubstitute && (
                            <button onClick={e => { e.stopPropagation(); clearSubstitute(s); }}
                              style={{ height:26, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #999', color:'#666', fontSize:11, cursor:'pointer' }}>
                              取消代班
                            </button>
                          )}
                          <button onClick={e => { e.stopPropagation(); openSubstitute(s); }}
                            style={{ height:26, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #B26A00', color:'#B26A00', fontSize:11, cursor:'pointer' }}>
                            👟 {s.isSubstitute ? '更改代班' : '設定代班'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ textAlign:'center', padding:30, color:'#999', fontSize:12 }}>點選上方日期查看當天場次</div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 月曆名單 Modal */}
      {/* 改課表重產：孤兒場次轉移確認 */}
      {orphanConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:210, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}
          onClick={() => !orphanBusy && setOrphanConfirm(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:20, width:460, maxWidth:'95vw', maxHeight:'82vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
            <div style={{ fontWeight:600, fontSize:15, marginBottom:6 }}>重新產生場次</div>
            <div style={{ fontSize:12, color:'#666', lineHeight:1.6, marginBottom:14 }}>
              以下 {orphanConfirm.orphans.length} 個場次已有學員、但不在新課表內。
              確認後將把報名轉移到「最接近的新場次」（同週優先），目標額滿者會保留在原日期。
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:8, marginBottom:16 }}>
              {orphanConfirm.orphans.map(o => (
                <div key={o.sessionId} style={{ background:'#FBF5F5', borderRadius:10, border:'0.5px solid #F0E0E0', padding:'10px 12px' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div style={{ fontSize:13, fontWeight:600 }}>
                      {dayjs(o.date).format('MM/DD')}（{WEEKDAYS[dayjs(o.date).day()]}）{o.startTime}
                    </div>
                    <div style={{ fontSize:12, color: o.willTransfer ? '#2D7D46' : '#A32D2D', fontWeight:600 }}>
                      {o.willTransfer
                        ? `→ ${dayjs(o.targetDate).format('MM/DD')}（${WEEKDAYS[dayjs(o.targetDate).day()]}）`
                        : `保留原場次`}
                    </div>
                  </div>
                  <div style={{ fontSize:11, color:'#999', marginTop:4 }}>
                    報名 {o.confirmedCount} 人
                    {o.waitlistCount > 0 && ` · 候補 ${o.waitlistCount}`}
                    {o.leaveCount > 0 && ` · 請假 ${o.leaveCount}`}
                    {o.members.length > 0 && `：${o.members.join('、')}`}
                  </div>
                  {!o.willTransfer && o.reason && (
                    <div style={{ fontSize:11, color:'#A32D2D', marginTop:2 }}>⚠️ {o.reason}</div>
                  )}
                </div>
              ))}
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => !orphanBusy && setOrphanConfirm(null)} disabled={orphanBusy}
                style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', fontSize:14, cursor: orphanBusy ? 'default' : 'pointer' }}>
                取消
              </button>
              <button onClick={() => runGenerateSessions(orphanConfirm.courseId)} disabled={orphanBusy}
                style={{ flex:2, height:44, borderRadius:10, border:'none', background:'#8B1A1A', color:'#fff', fontSize:14, fontWeight:600, cursor: orphanBusy ? 'default' : 'pointer', opacity: orphanBusy ? .6 : 1 }}>
                {orphanBusy ? '處理中…' : '確認轉移並產生場次'}
              </button>
            </div>
          </div>
        </div>
      )}

      {rosterSession && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}
          onClick={() => setRosterSession(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:20, width:440, maxWidth:'95vw', maxHeight:'80vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <div>
                <div style={{ fontWeight:600, fontSize:15 }}>{gymPrefix(rosterSession.gymId)}{rosterSession.courseName}</div>
                <div style={{ fontSize:11, color:'#999', marginTop:2 }}>{rosterSession.date} {rosterSession.startTime}～{rosterSession.endTime}</div>
              </div>
              <button onClick={() => setRosterSession(null)} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
            </div>
            {rosterLoading ? (
              <div style={{ textAlign:'center', padding:30, color:'#999', fontSize:13 }}>載入中...</div>
            ) : (() => {
              const list = Array.isArray(roster) ? roster : (roster?.roster || []);
              const enrolled = list.filter(e => e.status === 'confirmed');
              const waitlist = list.filter(e => e.status === 'waitlist');
              const onLeave = list.filter(e => e.status === 'leave');
              if (list.length === 0) return <div style={{ textAlign:'center', padding:30, color: roster?.error ? '#A32D2D' : '#999', fontSize:13 }}>{roster?.error || '尚無學員報名'}</div>;
              return (
                <>
                  {enrolled.length > 0 && (
                    <div style={{ marginBottom:14 }}>
                      <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>正取（{enrolled.length}）</div>
                      {enrolled.map((e,i) => {
                        const gsex = e.enrollGender==='male'?'男':e.enrollGender==='female'?'女':e.enrollGender;
                        const info = [gsex, e.enrollAge && (e.enrollAge+'歲')].filter(Boolean).join(' · ');
                        return (
                        <div key={e.id||i} style={{ padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4, fontSize:13 }}>
                          <div style={{ display:'flex', justifyContent:'space-between' }}>
                            <span>{e.memberName}{e.isMakeup && !e.isCrossMakeup && <span style={{fontSize:10,color:'#185FA5',marginLeft:6}}>補課</span>}{e.isCrossMakeup && <span style={{fontSize:10,color:'#5B2D8B',marginLeft:6}}>跨期補課</span>}</span>
                            <span style={{ color:'#999', fontSize:12 }}>{e.memberPhone}</span>
                          </div>
                          {info && <div style={{ fontSize:11, color:'#666', marginTop:3 }}>{info}</div>}
                          {e.enrollNote && <div style={{ fontSize:11.5, color:'#8B1A1A', marginTop:3, fontWeight:600 }}>🩹 備註：{e.enrollNote}</div>}
                          {e.healthNote && <div style={{ fontSize:11, color:'#B5651D', marginTop:2 }}>💊 健康備註：{e.healthNote}</div>}
                          {e.referralSource && <div style={{ fontSize:11, color:'#666', marginTop:2 }}>📣 如何得知：{e.referralSource}</div>}
                        </div>
                        );
                      })}
                    </div>
                  )}
                  {waitlist.length > 0 && (
                    <div style={{ marginBottom:14 }}>
                      <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>候補（{waitlist.length}）</div>
                      {waitlist.map((e,i) => (
                        <div key={e.id||i} style={{ display:'flex', justifyContent:'space-between', padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4, fontSize:13 }}>
                          <span>{e.memberName}</span><span style={{ color:'#999', fontSize:12 }}>{e.memberPhone}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {onLeave.length > 0 && (
                    <div>
                      <div style={{ fontSize:11, color:'#999', fontWeight:600, marginBottom:6 }}>請假（{onLeave.length}）</div>
                      {onLeave.map((e,i) => (
                        <div key={e.id||i} style={{ display:'flex', justifyContent:'space-between', padding:'7px 10px', background:'#FBFBFB', borderRadius:6, marginBottom:4, fontSize:13 }}>
                          <span>{e.memberName}</span><span style={{ color:'#999', fontSize:12 }}>{e.memberPhone}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── 場次管理 ── */}
      {tab === 'sessions' && (
        <div style={{ display:'grid', gridTemplateColumns:'280px 1fr', gap:16 }}>
          {/* 左：課程選擇 + 場次列表 */}
          <div>
            <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:12, marginBottom:12 }}>
              <div style={{ fontSize:11, color:'#999', fontWeight:600, letterSpacing:.5, textTransform:'uppercase', marginBottom:8 }}>梯次</div>
              <select value={selectedCourse?.id || ''}
                onChange={e => {
                  const c = courses.find(x => x.id === e.target.value);
                  if (c) { setSelectedCourse(c); setSelectedSession(null); setRoster(null); loadSessions(c); }
                }}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                <option value="">選擇梯次…</option>
                {courses.map(c => <option key={c.id} value={c.id}>{gymPrefix(c.gymId)}{c.name}</option>)}
              </select>
            </div>

            {selectedCourse && (
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                <div style={{ padding:'10px 14px', borderBottom:'0.5px solid #E8D5D5', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <span style={{ fontSize:12, fontWeight:600, color:'#999', textTransform:'uppercase', letterSpacing:.5 }}>場次</span>
                  <span style={{ fontSize:11, color:'#999' }}>
                    共 {sessions.filter(s => s.courseId === selectedCourse.id && s.status !== 'cancelled').length} 堂
                  </span>
                </div>
                {sessions.filter(s => s.courseId === selectedCourse.id).length === 0 ? (
                  <div style={{ padding:20, textAlign:'center', color:'#999', fontSize:12 }}>尚無場次</div>
                ) : (() => {
                  const filtered = sessions.filter(s => s.courseId === selectedCourse.id).sort((a,b) => a.date.localeCompare(b.date) || (a.startTime||'').localeCompare(b.startTime||''));
                  // 按月分組
                  const byMonth = {};
                  filtered.forEach(s => {
                    const m = dayjs(s.date).format('YYYY-MM');
                    if (!byMonth[m]) byMonth[m] = [];
                    byMonth[m].push(s);
                  });
                  return Object.entries(byMonth).map(([month, monthSessions]) => (
                    <div key={month}>
                      <div style={{ padding:'6px 14px', background:'#FBF5F5', fontSize:11, color:'#999', fontWeight:600 }}>
                        {dayjs(month).format('YYYY年M月')}（{monthSessions.filter(s=>s.status!=='cancelled').length} 堂）
                      </div>
                      {monthSessions.map(s => (
                        <div key={s.id} onClick={() => { setSelectedSession(s); loadRoster(s.id); }}
                          style={{ padding:'8px 14px', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer', background: selectedSession?.id===s.id ? '#F5E8E8' : 'none', display:'flex', justifyContent:'space-between', alignItems:'center', opacity: s.status==='cancelled' ? 0.5 : 1 }}>
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <div style={{ width:6, height:6, borderRadius:3, background: s.status==='cancelled'?'#ccc': selectedSession?.id===s.id?'#8B1A1A':'#2D7D46', flexShrink:0 }}/>
                            <div>
                              <span style={{ fontSize:13, fontWeight:500, color: selectedSession?.id===s.id?'#8B1A1A':'#1a1a1a' }}>
                                {dayjs(s.date).format('MM/DD')}（{WEEKDAYS[dayjs(s.date).day()]}）
                              </span>
                              {s.status==='cancelled' && <span style={{ fontSize:10, color:'#A32D2D', marginLeft:6 }}>已取消</span>}
                            </div>
                          </div>
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <span style={{ fontSize:11, color: (s.enrolledCount||0) >= selectedCourse.maxStudents ? '#A32D2D' : '#999' }}>
                              {s.enrolledCount||0}/{selectedCourse.maxStudents}
                            </span>
                            {s.status !== 'cancelled' && sessionRemain(s) !== null && (
                              <span style={{ fontSize:10, fontWeight:600, padding:'1px 7px', borderRadius:6,
                                background: sessionRemain(s) === 0 ? '#FCEBEB' : '#E6F4EB',
                                color: sessionRemain(s) === 0 ? '#A32D2D' : '#2D7D46' }}>
                                {sessionRemain(s) === 0 ? '額滿' : `剩 ${sessionRemain(s)}`}
                              </span>
                            )}
                            {s.status !== 'cancelled' && s.makeupClosed === true && (
                              <span style={{ fontSize:10, fontWeight:600, padding:'1px 7px', borderRadius:6, background:'#F0EDED', color:'#777' }}>
                                補課/試上已關閉
                              </span>
                            )}
                            {s.status !== 'cancelled' && (
                              <button onClick={e => { e.stopPropagation(); openEditSession(s); }}
                                style={{ fontSize:10, color:'#666', background:'none', border:'0.5px solid #E8D5D5', borderRadius:4, padding:'1px 5px', cursor:'pointer' }}>
                                編輯
                              </button>
                            )}
                            {s.status !== 'cancelled' && (
                              <button onClick={e => { e.stopPropagation(); handleCancelSession(s.id); }}
                                style={{ fontSize:10, color:'#A32D2D', background:'none', border:'0.5px solid #A32D2D', borderRadius:4, padding:'1px 5px', cursor:'pointer' }}>
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ));
                })()}
              </div>
            )}
          </div>

          {/* 右：場次詳情 + 名單 */}
          <div>
            {!selectedSession ? (
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
                選擇左側場次查看名單
              </div>
            ) : (
              <>
                {/* 場次資訊 */}
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div>
                      <div style={{ fontWeight:600, fontSize:16 }}>
                        {gymPrefix(selectedCourse?.gymId)}{selectedCourse?.name} — {dayjs(selectedSession.date).format('MM/DD')}（{WEEKDAYS[dayjs(selectedSession.date).day()]}）
                      </div>
                      <div style={{ fontSize:13, color:'#999', marginTop:4 }}>
                        {selectedSession.startTime}～{selectedSession.endTime}
                        {selectedSession.instructor && ` · 教練：${selectedSession.instructor}`}
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:8 }}>
                      {selectedSession.status !== 'cancelled' && (
                        <button onClick={() => setClosureTarget(selectedSession)}
                          style={{ height:34, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #C0392B', color:'#C0392B', fontSize:12, cursor:'pointer' }}>
                          ⛔ 休館停課
                        </button>
                      )}
                      {selectedSession.status !== 'cancelled' && (
                        selectedCourse?.type === 'workshop' ? (
                          <button onClick={() => copyPublicWorkshopLink(selectedCourse.id, selectedSession.id)} title="免登入，非會員也能用此連結報名此堂工作坊"
                            style={{ height:34, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:12, cursor:'pointer' }}>
                            🔗 公開報名連結
                          </button>
                        ) : (
                          <button onClick={() => copyPublicTrialLink(selectedSession.id)} title="免登入，非會員也能用此連結報名此堂試上"
                            style={{ height:34, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:12, cursor:'pointer' }}>
                            🔗 公開試上連結
                          </button>
                        )
                      )}
                      <button onClick={() => setShowEnroll(true)}
                        style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                        ＋ 報名
                      </button>
                    </div>
                  </div>
                </div>

                {/* 學員名單 */}
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                  {(() => {
                    const rosterList = Array.isArray(roster) ? roster : (roster?.roster || []);
                    const enrolled = rosterList.filter(e => e.status === 'confirmed');
                    const waitlist = rosterList.filter(e => e.status === 'waitlist');
                    const onLeave = rosterList.filter(e => e.status === 'leave');
                    const makeupCount = enrolled.filter(e => e.isMakeup).length;
                    return (
                      <>
                        <div style={{ padding:'12px 16px', borderBottom:'0.5px solid #E8D5D5', display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                          <span style={{ fontWeight:600, fontSize:13 }}>學員名單</span>
                          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                            <span style={{ fontSize:12, color:'#999' }}>
                              正取 {enrolled.length} / {selectedCourse?.maxStudents} · 候補 {waitlist.length} · 請假 {onLeave.length}{makeupCount > 0 ? ` · 補課 ${makeupCount}` : ''}
                            </span>
                            {selectedCourse?.type === 'workshop' ? (
                              <button onClick={() => downloadRosterCSV(selectedCourse?.id, selectedCourse?.name)}
                                title="每筆報名一列，含場次日期時段/狀態/出席/付款方式/金額/各類備註"
                                style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer', whiteSpace:'nowrap' }}>
                                ⬇ 下載名單
                              </button>
                            ) : (
                              <button onClick={() => downloadAttendanceCSV(selectedCourse?.id, selectedCourse?.name)}
                                style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer', whiteSpace:'nowrap' }}>
                                ⬇ 下載出缺席
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 正取 */}
                        {enrolled.map((e, i) => (
                          <div key={e.id || i} style={{ padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                            <div>
                              <div style={{ fontWeight:500, fontSize:13 }}>
                                {e.memberName}
                                {e.isMakeup && !e.isCrossMakeup && <span style={{ fontSize:10, color:'#185FA5', marginLeft:6, fontWeight:600 }}>補課</span>}
                                {e.isCrossMakeup && <span style={{ fontSize:10, color:'#5B2D8B', marginLeft:6, fontWeight:600 }} title={e.crossNote||''}>跨期補課（非會員名單・櫃檯放行）</span>}
                              </div>
                              <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                                {e.memberPhone}
                                {e.paymentStatus === 'pending' && <span style={{ color:'#854F0B', marginLeft:6 }}>待付款</span>}
                              </div>
                            </div>
                            <div style={{ display:'flex', gap:4, alignItems:'center' }}>
                              {e.isCrossMakeup ? (
                                e.attendanceStatus === 'present' ? (
                                  <span style={{ fontSize:11, color:'#2D7D46', fontWeight:600 }}>✓ 已結案</span>
                                ) : (
                                  <button onClick={async () => {
                                      try {
                                        const r = await client.post(`/courses/cross-makeups/${String(e.id).replace(/^xm_/,'')}/done`);
                                        alert(r.data?.message || '已結案');
                                        loadRoster(selectedSession.id);
                                      } catch (err) { alert(err.response?.data?.message || '結案失敗'); }
                                    }}
                                    style={{ height:26, padding:'0 12px', borderRadius:6, fontSize:11, cursor:'pointer', border:'1px solid #5B2D8B', background:'#fff', color:'#5B2D8B', fontWeight:600 }}>
                                    ✓ 補課完成結案
                                  </button>
                                )
                              ) : (
                              [['present','出席','#2D7D46'],['late','遲到','#B5762B'],['absent','缺席','#A32D2D']].map(([st,label,color]) => {
                                const active = e.attendanceStatus === st;
                                return (
                                  <button key={st} onClick={() => handleMarkAttendance(selectedSession.id, e.memberId, st)}
                                    disabled={selectedSession?.status === 'cancelled'}
                                    style={{ height:26, padding:'0 10px', borderRadius:6, fontSize:11, cursor: selectedSession?.status==='cancelled'?'default':'pointer',
                                      border:`1px solid ${active?color:'#E8D5D5'}`, background: active?color:'#fff', color: active?'#fff':'#999', fontWeight: active?600:400 }}>
                                    {label}
                                  </button>
                                );
                              })
                              )}
                            </div>
                          </div>
                        ))}

                        {/* 候補 */}
                        {waitlist.length > 0 && (
                          <>
                            <div style={{ padding:'8px 16px', background:'#FBF5F5', fontSize:11, color:'#999', fontWeight:600, textTransform:'uppercase', letterSpacing:.5 }}>
                              候補名單
                            </div>
                            {waitlist.map((e, i) => (
                              <div key={e.id || i} style={{ padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                <div>
                                  <div style={{ fontWeight:500, fontSize:13 }}>{e.memberName}</div>
                                  <div style={{ fontSize:11, color:'#999' }}>{e.memberPhone} · 候補第 {i+1} 位</div>
                                </div>
                                <Tag type="warn">候補</Tag>
                              </div>
                            ))}
                          </>
                        )}

                        {/* 請假 */}
                        {onLeave.length > 0 && (
                          <>
                            <div style={{ padding:'8px 16px', background:'#FBF5F5', fontSize:11, color:'#999', fontWeight:600, textTransform:'uppercase', letterSpacing:.5 }}>
                              請假名單
                            </div>
                            {onLeave.map((e, i) => (
                              <div key={e.id || i} style={{ padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                <div>
                                  <div style={{ fontWeight:500, fontSize:13 }}>{e.memberName}</div>
                                  <div style={{ fontSize:11, color:'#999' }}>{e.memberPhone}{e.leaveReason ? ` · ${e.leaveReason}` : ''}</div>
                                </div>
                                <Tag type="gray">請假</Tag>
                              </div>
                            ))}
                          </>
                        )}

                        {enrolled.length === 0 && waitlist.length === 0 && onLeave.length === 0 && (
                          <div style={{ padding:32, textAlign:'center', color: roster?.error ? '#A32D2D' : '#999', fontSize:13 }}>{roster?.error || '尚無學員報名'}</div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── 班別管理 tab（樹：大類 → 班別；介紹/照片/規則為同班別所有梯次共用預設）── */}
      {tab === 'categories' && (
        <div>
          {/* 補課類型管理：先建類型 → 班別各自多選掛類型 → 同類型班別可互相補課 */}
          <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'12px 16px', marginBottom:14 }}>
            <div style={{ fontSize:12, fontWeight:700, color:'#8B1A1A', marginBottom:8 }}>補課類型（掛同一類型的班別可互相補課）</div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:8, alignItems:'center' }}>
              {makeupTypes.map(t => (
                <span key={t.id} style={{ display:'inline-flex', alignItems:'center', gap:6, background:'#E6F1FB', color:'#185FA5', borderRadius:8, padding:'4px 10px', fontSize:12, fontWeight:600 }}>
                  {t.name}
                  <span onClick={() => handleDeleteMakeupType(t)} style={{ cursor:'pointer', color:'#7AA5CC', fontSize:13 }}>×</span>
                </span>
              ))}
              {makeupTypes.length === 0 && <span style={{ fontSize:12, color:'#bbb' }}>尚無類型</span>}
              <input value={newTypeName} onChange={e => setNewTypeName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddMakeupType()}
                placeholder="新類型名稱（如：小蜘蛛人）"
                style={{ height:30, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:12, background:'#FBF5F5', outline:'none', color:'#1a1a1a', width:180 }}/>
              <button onClick={handleAddMakeupType}
                style={{ height:30, padding:'0 12px', borderRadius:8, background:'#185FA5', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>＋ 新增類型</button>
            </div>
          </div>
          <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:12 }}>
            <button onClick={() => { setCategoryForm(EMPTY_CAT_FORM); setCatImageFile(null); setShowAddCategory(true); }}
              style={{ height:36, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              ＋ 新增班別
            </button>
          </div>
          {GROUP_ORDER.map(g => {
            const list = categories.filter(c => c.isActive && (c.group || 'special') === g);
            return (
              <div key={g} style={{ marginBottom:16 }}>
                <div style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', margin:'0 0 8px 2px' }}>{GROUP_LABEL[g]}</div>
                <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                  {list.length === 0 ? (
                    <div style={{ padding:'14px 16px', color:'#bbb', fontSize:12 }}>（尚無班別）</div>
                  ) : list.map(c => (
                    <div key={c.id} style={{ padding:'12px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', flexWrap:'wrap', justifyContent:'space-between', alignItems:'center', gap:10 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
                        {c.imageUrl
                          ? <img src={c.imageUrl} alt="" style={{ width:36, height:36, borderRadius:8, objectFit:'cover', flexShrink:0 }}/>
                          : <div style={{ width:12, height:12, borderRadius:6, background: c.color || '#8B1A1A', flexShrink:0 }}/>}
                        <div style={{ minWidth:0 }}>
                          <div style={{ fontWeight:600, fontSize:14 }}>{c.name}
                            {(g === 'workshop' ? c.allowTrial === true : true) && <span style={{ fontSize:10, color:'#854F0B', background:'#FAEEDA', borderRadius:6, padding:'1px 6px', marginLeft:6 }}>試上 ${c.trialPrice ?? 0}</span>}
                            {((c.makeupTypeIds || []).length > 0 || c.makeupSelfType) && (
                              <span style={{ fontSize:10, color:'#185FA5', background:'#E6F1FB', borderRadius:6, padding:'1px 6px', marginLeft:6 }}>
                                本班類型：{makeupTypes.find(t => t.id === c.makeupSelfType)?.name || '未設'}｜可補課去：{(c.makeupTypeIds || []).map(id => makeupTypes.find(t => t.id === id)?.name).filter(Boolean).join('、') || '（僅本班別）'}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                            請假 前{c.leaveDeadlineHours ?? 2}h/上限{c.maxLeaves ?? 2}次 · 補課 {g === 'workshop' ? (c.allowMakeup === false ? '關閉' : `結束後${c.makeupDeadlineDays ?? 60}天`) : `一律開放・結束後${c.makeupDeadlineDays ?? 60}天`} · 退費手續費 開課前{Math.round((c.preStartFeeRate ?? 0) * 100)}%/開課後{Math.round((c.handlingFeeRate ?? 0.2) * 100)}%
                          </div>
                        </div>
                      </div>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:6, minWidth:0 }}>
                        <button onClick={() => copyPublicCategoryLink(c)} title="免登入，非會員可看此班別底下所有梯次並直接報名"
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer' }}>
                          🔗 公開連結
                        </button>
                        <button onClick={() => openEditCategory(c)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#444', fontSize:11, cursor:'pointer' }}>
                          編輯
                        </button>
                        <button onClick={() => handleDeleteCategory(c.id, c.name)}
                          style={{ height:28, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:11, cursor:'pointer' }}>
                          停用
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {(showAddCategory || editingCategory) && (
            <Modal title={editingCategory ? `編輯班別 — ${editingCategory.name}` : '新增班別'} width={560}
              onClose={() => { setShowAddCategory(false); setEditingCategory(null); }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>所屬大類</label>
                  <select value={categoryForm.group} onChange={e => setCategoryForm({...categoryForm, group:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                    {GROUP_ORDER.map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>班別名稱</label>
                  <input value={categoryForm.name} onChange={e => setCategoryForm({...categoryForm, name:e.target.value})}
                    placeholder="如：入門班、小蜘蛛人入門班"
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>課程介紹（同班別所有梯次共用）</label>
                  <div onClick={() => setDescEditorOpen(true)}
                    style={{ width:'100%', minHeight:64, maxHeight:120, overflow:'auto', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', color: categoryForm.description ? '#1a1a1a' : '#aaa', boxSizing:'border-box', whiteSpace:'pre-wrap', cursor:'pointer' }}>
                    {categoryForm.description || '點此編輯課程介紹…'}
                  </div>
                  <button type="button" onClick={() => setDescEditorOpen(true)}
                    style={{ marginTop:6, height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:'0.5px solid #C99', color:'#8B1A1A', fontSize:12, cursor:'pointer' }}>✎ 放大編輯</button>
                </div>
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>廣告照片（同班別所有梯次共用）</label>
                  {editingCategory?.imageUrl && !catImageFile && (
                    <img src={editingCategory.imageUrl} alt="" style={{ width:'100%', maxHeight:120, objectFit:'cover', borderRadius:8, marginBottom:6 }}/>
                  )}
                  <input type="file" accept="image/*" onChange={e => setCatImageFile(e.target.files?.[0] || null)} style={{ fontSize:12, width:'100%' }}/>
                  {catImageFile && <div style={{ fontSize:11, color:'#2D7D46', marginTop:4 }}>✓ {catImageFile.name}（儲存後上傳）</div>}
                </div>
                {categoryForm.group !== 'workshop' && (<>
                <div style={{ gridColumn:'1/-1', borderTop:'0.5px solid #F0E5E5', paddingTop:10, fontSize:12, fontWeight:700, color:'#8B1A1A' }}>規則（此班別所有梯次的預設，梯次可個別覆寫）</div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>請假截止（上課前 N 小時）</label>
                  <input type="number" value={categoryForm.leaveDeadlineHours} onChange={e => setCategoryForm({...categoryForm, leaveDeadlineHours:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>整期可請假次數</label>
                  <input type="number" value={categoryForm.maxLeaves} onChange={e => setCategoryForm({...categoryForm, maxLeaves:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>補課期限（課程結束後 N 天）</label>
                  <input type="number" value={categoryForm.makeupDeadlineDays} onChange={e => setCategoryForm({...categoryForm, makeupDeadlineDays:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>退費：開課前手續費率（%）</label>
                  <input type="number" value={categoryForm.preStartFeeRate} onChange={e => setCategoryForm({...categoryForm, preStartFeeRate:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>退費：開課後手續費率（%）</label>
                  <input type="number" value={categoryForm.handlingFeeRate} onChange={e => setCategoryForm({...categoryForm, handlingFeeRate:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                {/* 週課一律開放補課/試上（2026-08 起簡化），開放補課/開放試上兩個開關已移除；試上費仍可設定 */}
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>試上費（NT$）</label>
                  <input type="number" value={categoryForm.trialPrice} onChange={e => setCategoryForm({...categoryForm, trialPrice:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>本班別類型（別人補課過來時，這班算哪一類；單向判定用）</label>
                  <select value={categoryForm.makeupSelfType || ''} onChange={e => setCategoryForm(f => ({ ...f, makeupSelfType: e.target.value }))}
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff' }}>
                    <option value="">（未設；別人無法補課到本班別）</option>
                    {makeupTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>可補課去的類型（本班學員能補去哪些類型的課；<b>單向</b>——勾了才能補去，不勾＝只能補本班別的其他梯次）</label>
                  <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, background:'#FBF5F5', padding:'8px 12px', display:'flex', flexWrap:'wrap', gap:'6px 14px' }}>
                    {makeupTypes.length === 0 && <span style={{ fontSize:12, color:'#bbb' }}>尚無補課類型——到列表上方「補課類型」先新增</span>}
                    {makeupTypes.map(t => (
                      <label key={t.id} style={{ display:'flex', alignItems:'center', gap:5, fontSize:12.5, cursor:'pointer', color:'#1a1a1a' }}>
                        <input type="checkbox" checked={(categoryForm.makeupTypeIds || []).includes(t.id)}
                          onChange={e => setCategoryForm(f => ({ ...f, makeupTypeIds: e.target.checked
                            ? [...(f.makeupTypeIds || []), t.id]
                            : (f.makeupTypeIds || []).filter(x => x !== t.id) }))}/>
                        {t.name}
                      </label>
                    ))}
                  </div>
                </div>
                </>)}
              </div>
              <div style={{ display:'flex', gap:8, marginTop:18 }}>
                <button onClick={() => { setShowAddCategory(false); setEditingCategory(null); }}
                  style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
                <button onClick={editingCategory ? handleUpdateCategory : handleCreateCategory}
                  style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                  {editingCategory ? '儲存變更' : '建立班別'}
                </button>
              </div>
            </Modal>
          )}
          {descEditorOpen && (
            <Modal title="編輯課程介紹" width={620} onClose={() => setDescEditorOpen(false)}>
              <textarea autoFocus value={categoryForm.description} onChange={e => setCategoryForm({ ...categoryForm, description: e.target.value })}
                placeholder="輸入此班別的課程介紹（同班別所有梯次共用）…"
                style={{ width:'100%', minHeight:'min(60vh,460px)', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'12px 14px', fontSize:14, lineHeight:1.7, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box', resize:'vertical' }}/>
              <div style={{ display:'flex', justifyContent:'flex-end', marginTop:14 }}>
                <button onClick={() => setDescEditorOpen(false)} style={{ height:40, padding:'0 28px', borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>完成</button>
              </div>
            </Modal>
          )}
        </div>
      )}

      {/* ── 加開梯次 Modal（兩步：1 選班別/類型/館別＋梯次名稱 → 2 梯次資料＋覆寫規則）── */}
      {showAddCourse && (
        <Modal title={createStep === 1 ? '加開梯次（1/2）· 選班別' : '加開梯次（2/2）· 梯次資料'} onClose={() => setShowAddCourse(false)} width={560}>
          {createStep === 1 ? (
          <>
            {courses.length > 0 && (
              <div style={{ marginBottom:16 }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>複製現有梯次（選填，帶入該梯設定）</label>
                <select value={copyFrom} onChange={e => {
                  setCopyFrom(e.target.value);
                  if (e.target.value) {
                    const src = courses.find(c => c.id === e.target.value);
                    if (src) setCourseForm(prev => ({
                      ...prev,
                      cohortName: (src.cohortName || src.name) + '（複製）',
                      price: src.price || '',
                      pricePerSession: src.pricePerSession || '',
                      maxStudents: src.maxStudents || 6,
                      maxWaitlist: src.maxWaitlist ?? '',
                      type: src.type || 'weekly',
                      categoryId: src.categoryId || prev.categoryId || '',
                      gymId: src.gymId || prev.gymId || '',
                      instructor: src.instructor || '',
                      totalSessions: src.totalSessions || '',
                      gymAccessDays: src.gymAccessDays || 60,
                      midpointSurcharge: src.midpointSurcharge || 1.05,
                      refundTiers: src.refundTiers || null,
                      fullTermRenewalDiscountEnabled: !!src.fullTermRenewalDiscountEnabled,
                      fullTermRenewalDiscountRate: src.fullTermRenewalDiscountRate != null ? Math.round(src.fullTermRenewalDiscountRate * 100) : 90,
                      alumniDiscountEnabled: !!src.alumniDiscountEnabled,
                      alumniDiscountRate: src.alumniDiscountRate != null ? Math.round(src.alumniDiscountRate * 100) : 95,
                      earlyBirdEnabled: !!(src.earlyBirdDeadline && src.earlyBirdRate),
                      earlyBirdRate: src.earlyBirdRate != null ? Math.round(src.earlyBirdRate * 100) : 95,
                      lateJoinSurcharge: src.lateJoinSurcharge ?? '',
                      earlyBirdDeadline: src.earlyBirdDeadline || '',
                      weekdays: src.weekdays || [],
                      installment: src.installment || prev.installment,
                    }));
                  }
                }}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                  <option value="">不複製，從頭建立</option>
                  {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <div style={{ marginBottom:16 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>班別（此梯次屬於哪個班別）</label>
              <select value={courseForm.categoryId || ''} onChange={e => setCourseForm({...courseForm, categoryId:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                <option value="">請選擇班別</option>
                {GROUP_ORDER.map(g => {
                  const list = categories.filter(c => c.isActive && (c.group || 'special') === g);
                  return list.length ? (
                    <optgroup key={g} label={GROUP_LABEL[g]}>
                      {list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </optgroup>
                  ) : null;
                })}
              </select>
              <div style={{ fontSize:10, color:'#999', marginTop:4 }}>介紹/照片/試上/請假/補課/退費規則由班別提供（到「班別管理」設定）；梯次可於下一步覆寫規則。</div>
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>梯次名稱</label>
              <input value={courseForm.cohortName} onChange={e => setCourseForm({...courseForm, cohortName:e.target.value})}
                placeholder="如：週日A班、9-10月平日班"
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              {courseForm.categoryId && courseForm.cohortName && (
                <div style={{ fontSize:10, color:'#2D7D46', marginTop:4 }}>顯示名稱：{categories.find(c => c.id === courseForm.categoryId)?.name} {courseForm.cohortName}</div>
              )}
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>課程類型</label>
              <select value={courseForm.type} onChange={e => setCourseForm({...courseForm, type:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                <option value="weekly">固定週課</option>
                <option value="workshop">單次工作坊</option>
              </select>
            </div>
            {isSuperAdmin && (
              <div style={{ marginBottom:16 }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>館別</label>
                <select value={courseForm.gymId || effectiveGymId || ''} onChange={e => setCourseForm({...courseForm, gymId: e.target.value})}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                  <option value="">請選擇館別</option>
                  {GYMS.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            )}
            <div style={{ display:'flex', gap:8, marginTop:20 }}>
              <button onClick={() => setShowAddCourse(false)}
                style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
              <button onClick={() => {
                if (isSuperAdmin && !(courseForm.gymId || effectiveGymId)) { showMsg('請先選擇館別', 'red'); return; }
                if (!courseForm.categoryId) { showMsg('請選擇班別', 'red'); return; }
                if (!courseForm.cohortName?.trim()) { showMsg('請填梯次名稱', 'red'); return; }
                setCreateStep(2);
              }}
                style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>下一步 →</button>
            </div>
          </>
          ) : (
          <>
          <div style={{ fontSize:12, color:'#666', background:'#FBF5F5', borderRadius:8, padding:'8px 12px', marginBottom:14 }}>
            班別：<strong>{categories.find(c => c.id === courseForm.categoryId)?.name || '—'}</strong> · {courseForm.type === 'weekly' ? '固定週課' : '單次工作坊'} · 梯次「{courseForm.cohortName || '（未命名）'}」
          </div>
          <div style={{ fontSize:11, color:'#999', marginBottom:10 }}>以下為此梯次專屬資料（費用/名額/上課時段）：</div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
            {[
              ...(courseForm.type === 'workshop'
                ? [{ label:'費用（NT$）', key:'price', type:'number' }]
                : [{ label:'單堂費用（NT$／每堂）', key:'pricePerSession', type:'number' }]),
              { label:'最多人數（正取）', key:'maxStudents', type:'number' },
              { label:'候補上限 *（0＝不開放）', key:'maxWaitlist', type:'number' },
              { label:'入館有效天數 *（自開課日起算）', key:'gymAccessDays', type:'number' },
              { label:'課程開始日期 *', key:'startDate', type:'date' },
              { label:'課程結束日期 *', key:'endDate', type:'date' },
              { label:'上課開始時間 *', key:'startTime', type:'time' },
              { label:'上課結束時間 *', key:'endTime', type:'time' },
              { label:'教練 *', key:'instructor', type:'text', colSpan:2 },
            ].map(f => (
              <div key={f.key} style={{ gridColumn: f.colSpan===2 ? '1/-1' : 'auto' }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
                <input type={f.type} value={courseForm[f.key]}
                  onChange={e => setCourseForm({...courseForm, [f.key]: e.target.value})}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              </div>
            ))}
            {courseForm.type === 'weekly' && (
              <div style={{ gridColumn:'1/-1' }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:8 }}>上課星期 *（可複選）</label>
                <div style={{ display:'flex', gap:8 }}>
                  {['日','一','二','三','四','五','六'].map((d, i) => (
                    <button key={i} type="button"
                      onClick={() => {
                        const w = courseForm.weekdays?.includes(i)
                          ? courseForm.weekdays?.filter(x => x !== i)
                          : [...(courseForm.weekdays || []), i];
                        setCourseForm({...courseForm, weekdays: w});
                      }}
                      style={{ width:40, height:40, borderRadius:20, border:`0.5px solid ${courseForm.weekdays?.includes(i)?'#8B1A1A':'#E8D5D5'}`, background: courseForm.weekdays?.includes(i)?'#8B1A1A':'#fff', color: courseForm.weekdays?.includes(i)?'#fff':'#666', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                      {d}
                    </button>
                  ))}
                </div>
                {(() => {
                  const est = estimateWeeklySessionCount(courseForm.startDate, courseForm.endDate, courseForm.weekdays);
                  const pps = Number(courseForm.pricePerSession) || 0;
                  if (!est) return null;
                  return (
                    <div style={{ marginTop:8, fontSize:12, color:'#8B1A1A', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                      預估共 <b>{est}</b> 堂 × NT${pps} = 整期 <b>NT${(est*pps).toLocaleString()}</b>
                      （實際堂數以建立後產生的場次為準，可能因假日調整微幅不同）
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
          {courseForm.type === 'workshop' && (
            <div style={{ marginTop:14 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>插班加成（剩餘堂數低於一半時的加成係數）</label>
              <input type="number" step="0.01" value={courseForm.midpointSurcharge}
                onChange={e => setCourseForm({...courseForm, midpointSurcharge: e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          )}
          {courseForm.type === 'workshop' && (
            <div style={{ marginTop:14 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>退費分級（整筆退課，依距開課天數比例退費）</label>
              <WorkshopRefundTiersEditor value={courseForm.refundTiers} onChange={v => setCourseForm({...courseForm, refundTiers: v})} />
            </div>
          )}
          {courseForm.type === 'workshop' && (
            <div style={{ marginTop:14, fontSize:11, color:'#999', lineHeight:1.5 }}>
              分級收費（隊員/一般/友館價、保證金、含入場設定）建立後於「編輯」開啟。
            </div>
          )}
          {courseForm.type === 'workshop' && (
            <div style={{ marginTop:14 }}>
              <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, cursor:'pointer' }}>
                <input type="checkbox" checked={!!courseForm.cashOnly}
                  onChange={e => setCourseForm({...courseForm, cashOnly: e.target.checked})} />
                僅接受現場現金付款（不開放轉帳，如運動按摩；不論隊員或非隊員一律現金）
              </label>
            </div>
          )}
          <div style={{ marginTop:14 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>是否分期（分期付款規則）</label>
            <InstallmentRuleEditor mode="session" value={courseForm.installment} price={courseForm.type === 'workshop' ? courseForm.price : (Number(courseForm.pricePerSession)||0) * estimateWeeklySessionCount(courseForm.startDate, courseForm.endDate, courseForm.weekdays)}
              onChange={v => setCourseForm({...courseForm, installment: v})} />
          </div>
          {/* 覆寫班別規則（收合；空＝用班別預設）*/}
          <div style={{ marginTop:14, border:'0.5px solid #E8D5D5', borderRadius:10, overflow:'hidden' }}>
            <div onClick={() => setShowOverrideRules(v => !v)}
              style={{ padding:'10px 14px', background:'#FBF5F5', fontSize:13, fontWeight:600, cursor:'pointer', display:'flex', justifyContent:'space-between' }}>
              <span>⚙ 覆寫班別規則（選填）</span><span>{showOverrideRules ? '▲' : '▼ 目前使用班別預設'}</span>
            </div>
            {showOverrideRules && (() => {
              const cat = categories.find(c => c.id === courseForm.categoryId) || {};
              const ph = (v, d) => `班別預設 ${v ?? d}`;
              return (
                <div style={{ padding:14, display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                  <div style={{ gridColumn:'1/-1', fontSize:11, color:'#999' }}>留空＝使用班別預設；填了＝此梯次個別覆寫。</div>
                  {[
                    { label:'請假截止（小時前）', key:'leaveDeadlineHours', p: ph(cat.leaveDeadlineHours, 2) },
                    { label:'整期可請假次數', key:'maxLeaves', p: ph(cat.maxLeaves, 2) },
                    { label:'補課期限（課程結束後 N 天）', key:'makeupDeadlineDays', p: ph(cat.makeupDeadlineDays, 60) },
                    { label:'舊生續報開始日（選填）', key:'alumniOpenDate', p: '', dtype:'date' },
                    { label:'公開報名開始日（選填）', key:'enrollOpenDate', p: '', dtype:'date' },
                    { label:'續報截止日（選填）', key:'renewalDeadline', p: '', dtype:'date' },
                    { label:'退費：開課前手續費率（%）', key:'preStartFeeRate', p: `班別預設 ${Math.round((cat.preStartFeeRate ?? 0) * 100)}` },
                    { label:'退費：開課後手續費率（%）', key:'handlingFeeRate', p: `班別預設 ${Math.round((cat.handlingFeeRate ?? 0.2) * 100)}` },
                  ].map(f => (
                    <div key={f.key}>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
                      <input type={f.dtype || 'number'} value={courseForm[f.key] || ''} placeholder={f.p}
                        onChange={e => setCourseForm({...courseForm, [f.key]: e.target.value})}
                        style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                    </div>
                  ))}
                  {/* 週課一律開放補課/試上（2026-08 起簡化，只要課程開放、班別可互相補課即可選），
                      以下四項只在工作坊顯示；週課不再需要個別設定 */}
                  {courseForm.type !== 'weekly' && (<>
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>開放補課</label>
                    <select value={courseForm.allowMakeup} onChange={e => setCourseForm({...courseForm, allowMakeup: e.target.value})}
                      style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}>
                      <option value="">班別預設（{cat.allowMakeup === false ? '關閉' : '開放'}）</option>
                      <option value="true">開放</option>
                      <option value="false">關閉</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>開放試上</label>
                    <select value={courseForm.allowTrial} onChange={e => setCourseForm({...courseForm, allowTrial: e.target.value})}
                      style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}>
                      <option value="">班別預設（{cat.allowTrial === true ? '開放' : '關閉'}）</option>
                      <option value="true">開放</option>
                      <option value="false">關閉</option>
                    </select>
                  </div>
                  {['trialTarget','makeupTarget'].map(k => (
                    <div key={k}>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{k==='trialTarget'?'可作為試上場次':'可作為補課場次'}</label>
                      <select value={courseForm[k] || 'auto'} onChange={e => setCourseForm({...courseForm, [k]: e.target.value})}
                        style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}>
                        <option value="auto">自動（達 2 人開放）</option>
                        <option value="on">強制開放</option>
                        <option value="off">不開放</option>
                      </select>
                    </div>
                  ))}
                  </>)}
                  {/* 週課預設一律開放試上/補課；僅特殊情況（如密集班）才需勾選排除 */}
                  {courseForm.type === 'weekly' && (
                    <div style={{ gridColumn:'1/-1', display:'flex', gap:16 }}>
                      <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#666', cursor:'pointer' }}>
                        <input type="checkbox" checked={courseForm.trialTarget === 'off'}
                          onChange={e => setCourseForm({...courseForm, trialTarget: e.target.checked ? 'off' : 'auto'})}/>
                        特殊情況：不開放此梯次作為試上場次
                      </label>
                      <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#666', cursor:'pointer' }}>
                        <input type="checkbox" checked={courseForm.makeupTarget === 'off'}
                          onChange={e => setCourseForm({...courseForm, makeupTarget: e.target.checked ? 'off' : 'auto'})}/>
                        特殊情況：不開放此梯次作為補課場次（如密集班）
                      </label>
                    </div>
                  )}
                  <div>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>試上費（NT$）</label>
                    <input type="number" value={courseForm.trialPrice || ''}
                      placeholder={courseForm.type === 'weekly'
                        ? `公式 NT$${Math.round((Number(courseForm.pricePerSession)||0) * 1.1)}（單堂價×1.1）`
                        : ph(cat.trialPrice, 0)}
                      onChange={e => setCourseForm({...courseForm, trialPrice: e.target.value})}
                      style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                  </div>
                  {courseForm.type === 'weekly' && cat.group === 'special' && (
                    <div style={{ gridColumn:'1/-1', background:'#FDECEC', border:'0.5px solid #F0C4C4', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#B3261E' }}>
                      ⚠️ 此為專班課程，隊員9折與續報/舊生優惠一律不適用（後端強制關閉，以下設定無效果）。
                    </div>
                  )}
                  {courseForm.type === 'weekly' && [
                    { key:'fullTermRenewalDiscount', label:'續報優惠（前一期整期）', def:90 },
                    { key:'alumniDiscount', label:'舊生優惠（曾報名/插班）', def:95 },
                  ].map(({ key, label, def }) => (
                    <div key={key} style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                      <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#444', cursor:'pointer', flexShrink:0 }}>
                        <input type="checkbox" checked={!!courseForm[`${key}Enabled`]}
                          onChange={e => setCourseForm({...courseForm, [`${key}Enabled`]: e.target.checked})}/>
                        {label}
                      </label>
                      {courseForm[`${key}Enabled`] && (
                        <>
                          <input type="number" min={1} max={100}
                            value={courseForm[`${key}Rate`] ?? def}
                            onChange={e => setCourseForm({...courseForm, [`${key}Rate`]: e.target.value})}
                            style={{ width:70, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                          <span style={{ fontSize:12, color:'#999' }}>% （原價的百分比，如 90＝九折）</span>
                        </>
                      )}
                    </div>
                  ))}
                  {courseForm.type === 'weekly' && (
              <>
              <div style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#444', cursor:'pointer', flexShrink:0 }}>
                  <input type="checkbox" checked={!!courseForm.earlyBirdEnabled}
                    onChange={e => setCourseForm({...courseForm, earlyBirdEnabled: e.target.checked})}/>
                  早鳥優惠（限期內報名）
                </label>
                {courseForm.earlyBirdEnabled && (
                  <>
                    <input type="number" min={1} max={99} value={courseForm.earlyBirdRate ?? 95}
                      onChange={e => setCourseForm({...courseForm, earlyBirdRate: e.target.value})}
                      style={{ width:70, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                    <span style={{ fontSize:12, color:'#999' }}>%　報名截止日（含當天）</span>
                    <input type="date" value={courseForm.earlyBirdDeadline || ''}
                      onChange={e => setCourseForm({...courseForm, earlyBirdDeadline: e.target.value})}
                      style={{ height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                    <span style={{ fontSize:11, color:'#999', flexBasis:'100%' }}>與續報／舊生／隊員優惠擇優（取最低價），不疊加；未選截止日則不啟用</span>
                  </>
                )}
              </div>
              <div style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                <span style={{ fontSize:12, color:'#444', flexShrink:0 }}>插班加成（已上超過一半堂數才插班）</span>
                <input type="number" step="0.01" min={1} max={3} placeholder="1.05" value={courseForm.lateJoinSurcharge ?? ''}
                  onChange={e => setCourseForm({...courseForm, lateJoinSurcharge: e.target.value})}
                  style={{ width:80, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                <span style={{ fontSize:11, color:'#999', flexBasis:'100%' }}>單堂費用 × 此係數；留空＝預設 1.05、填 1＝不加成。已上堂數超過總堂數一半才適用（剛好一半不加成），折扣從加成後金額計算；無限練習結束日與一般學員相同</span>
              </div>
              </>
                  )}
                </div>
              );
            })()}
          </div>
          <div style={{ display:'flex', gap:8, marginTop:20 }}>
            <button onClick={() => setCreateStep(1)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>← 上一步</button>
            <button onClick={handleCreateCourse} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '建立中...' : '建立課程'}
            </button>
          </div>
          </>
          )}
        </Modal>
      )}

      {/* ── 新增場次 Modal ── */}
      {showAddSession && selectedCourse && (
        <Modal title={`新增場次 — ${selectedCourse.name}`} onClose={() => setShowAddSession(false)}>
          {[
            { label:'日期', key:'date', type:'date' },
            { label:'開始時間', key:'startTime', type:'time' },
            { label:'結束時間', key:'endTime', type:'time' },
            { label:'教練', key:'instructor', type:'text' },
            { label:'備註', key:'notes', type:'text' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom:12 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
              <input type={f.type} value={sessionForm[f.key]}
                onChange={e => setSessionForm({...sessionForm, [f.key]:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          ))}
          {/* 帶入學員（可個別勾選；預設全勾） */}
          {addSessionStudents.length > 0 && (
            <div style={{ background:'#FBF5F5', borderRadius:10, padding:'10px 12px', marginBottom:12, border:'0.5px solid #E8D5D5' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                <span style={{ fontSize:12, fontWeight:600, color:'#8B1A1A' }}>帶入本課學員（{addSessionStudents.filter(s=>s.checked).length}/{addSessionStudents.length}）</span>
                <button type="button" onClick={() => { const all = addSessionStudents.every(s=>s.checked); setAddSessionStudents(ss => ss.map(s => ({ ...s, checked: !all }))); }}
                  style={{ fontSize:11, padding:'2px 8px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', cursor:'pointer' }}>
                  {addSessionStudents.every(s=>s.checked) ? '全不選' : '全選'}
                </button>
              </div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                {addSessionStudents.map(s => (
                  <label key={s.memberId} style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, color:'#444', background:'#fff', border:`0.5px solid ${s.checked?'#8B1A1A':'#E8D5D5'}`, borderRadius:8, padding:'4px 9px', cursor:'pointer' }}>
                    <input type="checkbox" checked={s.checked}
                      onChange={() => setAddSessionStudents(ss => ss.map(x => x.memberId === s.memberId ? { ...x, checked: !x.checked } : x))} />
                    {s.name || s.memberId}
                  </label>
                ))}
              </div>
              <div style={{ fontSize:10, color:'#999', marginTop:6, textAlign:'left' }}>勾選者將直接加入此場次名單（不另計費）；未勾選者不會看到這堂課。</div>
            </div>
          )}
          {(() => {
            const issue = sessionScheduleIssue(selectedCourse, sessionForm);
            const dup = sessions.some(s => s.courseId === selectedCourse.id && s.status !== 'cancelled' && s.date === sessionForm.date && s.startTime === sessionForm.startTime);
            return (<>
              {issue && (
                <div style={{ fontSize:12, color:'#A32D2D', background:'#FDEEEE', border:'0.5px solid #E8B4B4', borderRadius:8, padding:'8px 10px', marginBottom:10, textAlign:'left' }}>⚠️ {issue}</div>
              )}
              {!issue && dup && (
                <div style={{ fontSize:12, color:'#8A5A00', background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:8, padding:'8px 10px', marginBottom:10, textAlign:'left' }}>⚠️ 此課程 {sessionForm.date} {sessionForm.startTime} 已有場次，送出會被擋下（避免重複建立）</div>
              )}
              <div style={{ display:'flex', gap:8, marginTop:8 }}>
                <button onClick={() => setShowAddSession(false)}
                  style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
                <button onClick={handleCreateSession} disabled={loading || !!issue}
                  style={{ flex:2, height:40, borderRadius:9, background:(loading||issue)?'#f5f5f5':'#8B1A1A', color:(loading||issue)?'#999':'#fff', border:'none', fontSize:13, fontWeight:500, cursor:(loading||issue)?'not-allowed':'pointer' }}>
                  {loading ? '建立中...' : issue ? '日期不在梯次期間內' : '建立場次'}
                </button>
              </div>
            </>);
          })()}
        </Modal>
      )}

      {/* ── 編輯場次 Modal ── */}
      {editingSession && (
        <Modal title={`編輯場次 — ${dayjs(editingSession.date).format('MM/DD')}`} onClose={() => setEditingSession(null)}>
          {[
            { label:'日期', key:'date', type:'date' },
            { label:'開始時間', key:'startTime', type:'time' },
            { label:'結束時間', key:'endTime', type:'time' },
            { label:'教練', key:'instructor', type:'text' },
            { label:'備註', key:'notes', type:'text' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom:12 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
              <input type={f.type} value={sessionForm[f.key]}
                onChange={e => setSessionForm({...sessionForm, [f.key]:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          ))}
          <div style={{ marginBottom:12 }}>
            <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:12.5, color:'#444', cursor:'pointer' }}>
              <input type="checkbox" checked={!!sessionForm.makeupClosed}
                onChange={e => setSessionForm({ ...sessionForm, makeupClosed: e.target.checked })} />
              關閉此堂補課與試上名額
            </label>
            <div style={{ fontSize:11, color:'#999', marginTop:3 }}>只影響這一堂：補課與單堂試上都不再開放；其他日期梯次不受影響（整梯次補課開關在「加開梯次/編輯梯次」）。</div>
          </div>
          {(() => {
            const _course = courses.find(c => c.id === editingSession.courseId) || (selectedCourse?.id === editingSession.courseId ? selectedCourse : null);
            const issue = sessionScheduleIssue(_course, sessionForm);
            return (<>
              {issue && (
                <div style={{ fontSize:12, color:'#A32D2D', background:'#FDEEEE', border:'0.5px solid #E8B4B4', borderRadius:8, padding:'8px 10px', marginBottom:10, textAlign:'left' }}>⚠️ {issue}</div>
              )}
              <div style={{ display:'flex', gap:8, marginTop:8 }}>
                <button onClick={() => setEditingSession(null)}
                  style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
                <button onClick={handleSaveEditSession} disabled={!!issue}
                  style={{ flex:2, height:40, borderRadius:9, background:issue?'#f5f5f5':'#8B1A1A', color:issue?'#999':'#fff', border:'none', fontSize:13, fontWeight:500, cursor:issue?'not-allowed':'pointer' }}>
                  {issue ? '日期不在梯次期間內' : '儲存變更'}
                </button>
              </div>
            </>);
          })()}
        </Modal>
      )}

      {/* ── 代班教練 Modal ── */}
      {subSession && (
        <Modal title={`設定代班教練 — ${dayjs(subSession.date).format('MM/DD')}`} onClose={() => setSubSession(null)}>
          <div style={{ fontSize:12, color:'#666', marginBottom:12 }}>
            {subSession.courseName} · {subSession.startTime}～{subSession.endTime}
            {subSession.originalInstructor || subSession.instructor ? <div style={{ marginTop:4 }}>原教練：{subSession.originalInstructor || subSession.instructor}</div> : null}
          </div>
          <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>代班教練</label>
          <CoachSelect gymId={subSession.gymId || effectiveGymId} value={subCoach} onChange={setSubCoach}
            style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
          <label style={{ fontSize:11, color:'#666', display:'block', margin:'12px 0 5px' }}>代班原因（選填）</label>
          <input value={subReason} onChange={e => setSubReason(e.target.value)} placeholder="例：原教練請假"
            style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }} />
          <div style={{ fontSize:11, color:'#999', margin:'8px 0 4px' }}>儲存後：員工／會員課程月曆自動顯示代班教練，並發送待辦提醒給代班教練與館管理員。</div>
          <div style={{ display:'flex', gap:8, marginTop:8 }}>
            <button onClick={() => setSubSession(null)} disabled={subSaving}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={saveSubstitute} disabled={subSaving}
              style={{ flex:2, height:40, borderRadius:9, background:subSaving?'#C9A24A':'#B26A00', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {subSaving ? '儲存中…' : '儲存代班'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── 報名 Modal ── */}
      {showEnroll && selectedSession && (
        <Modal title={`報名 — ${selectedCourse?.name} ${dayjs(selectedSession.date).format('MM/DD')}`} onClose={() => setShowEnroll(false)}>
          <div style={{ marginBottom:14 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>搜尋會員</label>
            <input value={enrollQuery} onChange={e => searchEnrollMember(e.target.value)}
              placeholder="輸入姓名或手機..."
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            {enrollResults.length > 0 && !enrollMember && (
              <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, marginTop:4, overflow:'hidden' }}>
                {enrollResults.slice(0,5).map(m => (
                  <div key={m.id} onClick={() => { setEnrollMember(m); setEnrollQuery(m.name); setEnrollResults([]); }}
                    style={{ padding:'10px 14px', cursor:'pointer', fontSize:13, borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between' }}>
                    <span style={{ fontWeight:500 }}>{m.name}</span>
                    <span style={{ color:'#999' }}>{m.phone}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {enrollMember && (
            <div style={{ background:'#E6F4EB', borderRadius:8, padding:'8px 12px', marginBottom:14, fontSize:13, display:'flex', justifyContent:'space-between' }}>
              <span>已選：<strong>{enrollMember.name}</strong>（{enrollMember.phone}）</span>
              <span onClick={() => { setEnrollMember(null); setEnrollQuery(''); }} style={{ cursor:'pointer', color:'#999' }}>×</span>
            </div>
          )}

          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>付款方式</label>
            <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
              {filterPayments(PAYMENT_METHODS, enabledPay).map(pm => (
                <button key={pm.key} onClick={() => setEnrollPayment(pm.key)}
                  style={{ height:34, padding:'0 14px', borderRadius:8, border:`0.5px solid ${enrollPayment===pm.key?'#8B1A1A':'#E8D5D5'}`, background: enrollPayment===pm.key?'#8B1A1A':'#fff', color: enrollPayment===pm.key?'#fff':'#666', fontSize:12, cursor:'pointer' }}>
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 14px', marginBottom:12, fontSize:13 }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <span style={{ color:'#666' }}>課程費用</span>
              <span style={{ fontWeight:700, color:'#8B1A1A' }}>NT${(selectedCourse?.price||0).toLocaleString()}</span>
            </div>
          </div>

          <PaymentPlanChoice mode="session"
            sessionDates={(sessions || []).filter(s => s.courseId === selectedCourse?.id && s.status !== 'cancelled' && s.date >= dayjs().format('YYYY-MM-DD')).map(s => s.date).sort()}
            installment={selectedCourse?.installment} price={selectedCourse?.price}
            plan={enrollPaymentPlan} paymentMethod={enrollPayment}
            onChange={({ plan, paymentMethod }) => { setEnrollPaymentPlan(plan); if (paymentMethod) setEnrollPayment(paymentMethod); }} />

          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setShowEnroll(false)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleEnroll} disabled={!enrollMember || loading}
              style={{ flex:2, height:40, borderRadius:9, background: enrollMember?'#8B1A1A':'#ccc', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor: enrollMember?'pointer':'not-allowed' }}>
              {loading ? '報名中...' : '確認報名'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── 編輯課程 Modal ── */}
      {editingCourse && (
        <Modal title={`編輯課程 — ${editingCourse.name}`} onClose={() => setEditingCourse(null)} width={560}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
            {[
              { label:'梯次名稱（顯示名＝班別名＋梯次名）', key:'cohortName', type:'text', colSpan:2 },
              ...((editForm.type || editingCourse?.type) === 'workshop'
                ? [{ label:'費用（NT$）', key:'price', type:'number' }]
                : [{ label:'單堂費用（NT$／每堂）', key:'pricePerSession', type:'number' }]),
              { label:'最多人數（正取）', key:'maxStudents', type:'number' },
              { label:'候補上限（留空＝不限、0＝不開放）', key:'maxWaitlist', type:'number' },
              { label:'課程開始日期', key:'startDate', type:'date' },
              { label:'課程結束日期', key:'endDate', type:'date' },
              { label:'上課開始時間', key:'startTime', type:'time' },
              { label:'上課結束時間', key:'endTime', type:'time' },
              { label:'教練', key:'instructor', type:'text', colSpan:2 },
              ...((editForm.type || editingCourse?.type) === 'workshop'
                ? [{ label:'插班加成', key:'midpointSurcharge', type:'number' }]
                : []),
              { label:'請假截止（小時前）', key:'leaveDeadlineHours', type:'number', ph:'留空＝班別預設' },
              { label:'整期可請假次數', key:'maxLeaves', type:'number', ph:'留空＝班別預設', hint:'留空＝用班別預設；插班學員可於「查看名單」個別設定' },
              { label:'補課期限（課程結束後 N 天）', key:'makeupDeadlineDays', type:'number', ph:'留空＝班別預設' },
              { label:'舊生續報開始日（選填）', key:'alumniOpenDate', type:'date', hint:'此日起同班別舊生（當期在籍/上一期）可先報名' },
              { label:'公開報名開始日（選填）', key:'enrollOpenDate', type:'date', hint:'此日起所有人可報；兩欄皆空＝隨時開放' },
              { label:'續報截止日', key:'renewalDeadline', type:'date', hint:'兩種續報優惠皆只折到此日（含當日）；留空＝不限' },
              { label:'退費-開課前手續費率（%）', key:'preStartFeeRate', type:'number', ph:'留空＝班別預設' },
              { label:'退費-開課後手續費率（%）', key:'handlingFeeRate', type:'number', ph:'留空＝班別預設' },
            ].map(f => (
              <div key={f.key} style={{ gridColumn: f.colSpan===2 ? '1/-1' : 'auto' }}>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
                <input type={f.type} value={editForm[f.key] ?? ''} placeholder={f.ph || ''}
                  onChange={e => setEditForm({...editForm, [f.key]: e.target.value})}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                {f.hint && <div style={{ fontSize:10, color:'#999', marginTop:4, lineHeight:1.4 }}>{f.hint}</div>}
              </div>
            ))}
            <div style={{ gridColumn:'1/-1', fontSize:11, color:'#999', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
              課程介紹與廣告照片改由「班別管理」設定（同班別所有梯次共用）。
            </div>
            {/* 週課一律開放補課/試上（2026-08 起簡化，只要課程開放、班別可互相補課即可選），
                開放補課/開放試上/可作為試上場次/可作為補課場次 只在工作坊顯示；試上費仍可調（與是否開放試上無關） */}
            {(editForm.type || editingCourse?.type) !== 'weekly' && (
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>開放補課</label>
                <select value={editForm.allowMakeup == null || editForm.allowMakeup === '' ? '' : String(editForm.allowMakeup)}
                  onChange={e => setEditForm({...editForm, allowMakeup: e.target.value})}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                  <option value="">班別預設</option>
                  <option value="true">開放</option>
                  <option value="false">關閉</option>
                </select>
              </div>
            )}
            {(editForm.type || editingCourse?.type) === 'weekly' && (
              <div>
                <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>試上費（NT$，留空＝依公式）</label>
                <input type="number" min={0} value={editForm.trialPrice ?? ''}
                  onChange={e => setEditForm({...editForm, trialPrice:e.target.value})}
                  placeholder={`公式 NT$${Math.round((Number(editForm.pricePerSession)||0) * 1.1)}（單堂價×1.1）`}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              </div>
            )}
            {/* 週課預設一律開放試上/補課；僅特殊情況（如密集班）才需勾選排除 */}
            {(editForm.type || editingCourse?.type) === 'weekly' && (
              <div style={{ gridColumn:'1/-1', display:'flex', gap:16 }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#666', cursor:'pointer' }}>
                  <input type="checkbox" checked={editForm.trialTarget === 'off'}
                    onChange={e => setEditForm({...editForm, trialTarget: e.target.checked ? 'off' : 'auto'})}/>
                  特殊情況：不開放此梯次作為試上場次
                </label>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#666', cursor:'pointer' }}>
                  <input type="checkbox" checked={editForm.makeupTarget === 'off'}
                    onChange={e => setEditForm({...editForm, makeupTarget: e.target.checked ? 'off' : 'auto'})}/>
                  特殊情況：不開放此梯次作為補課場次（如密集班）
                </label>
              </div>
            )}
            {(editForm.type || editingCourse?.type) === 'weekly' && [
              { key:'fullTermRenewalDiscount', label:'續報優惠（前一期整期）', def:90 },
              { key:'alumniDiscount', label:'舊生優惠（曾報名/插班）', def:95 },
            ].map(({ key, label, def }) => (
              <div key={key} style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#444', cursor:'pointer', flexShrink:0 }}>
                  <input type="checkbox" checked={!!editForm[`${key}Enabled`]}
                    onChange={e => setEditForm({...editForm, [`${key}Enabled`]: e.target.checked})}/>
                  {label}
                </label>
                {editForm[`${key}Enabled`] && (
                  <>
                    <input type="number" min={1} max={100}
                      value={editForm[`${key}Rate`] ?? def}
                      onChange={e => setEditForm({...editForm, [`${key}Rate`]: e.target.value})}
                      style={{ width:70, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                    <span style={{ fontSize:12, color:'#999' }}>% （原價的百分比，如 90＝九折）</span>
                  </>
                )}
              </div>
            ))}
            {(editForm.type || editingCourse?.type) === 'weekly' && (
              <>
              <div style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#444', cursor:'pointer', flexShrink:0 }}>
                  <input type="checkbox" checked={!!editForm.earlyBirdEnabled}
                    onChange={e => setEditForm({...editForm, earlyBirdEnabled: e.target.checked})}/>
                  早鳥優惠（限期內報名）
                </label>
                {editForm.earlyBirdEnabled && (
                  <>
                    <input type="number" min={1} max={99} value={editForm.earlyBirdRate ?? 95}
                      onChange={e => setEditForm({...editForm, earlyBirdRate: e.target.value})}
                      style={{ width:70, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                    <span style={{ fontSize:12, color:'#999' }}>%　報名截止日（含當天）</span>
                    <input type="date" value={editForm.earlyBirdDeadline || ''}
                      onChange={e => setEditForm({...editForm, earlyBirdDeadline: e.target.value})}
                      style={{ height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                    <span style={{ fontSize:11, color:'#999', flexBasis:'100%' }}>與續報／舊生／隊員優惠擇優（取最低價），不疊加；未選截止日則不啟用</span>
                  </>
                )}
              </div>
              <div style={{ gridColumn:'1/-1', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
                <span style={{ fontSize:12, color:'#444', flexShrink:0 }}>插班加成（已上超過一半堂數才插班）</span>
                <input type="number" step="0.01" min={1} max={3} placeholder="1.05" value={editForm.lateJoinSurcharge ?? ''}
                  onChange={e => setEditForm({...editForm, lateJoinSurcharge: e.target.value})}
                  style={{ width:80, height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a' }}/>
                <span style={{ fontSize:11, color:'#999', flexBasis:'100%' }}>單堂費用 × 此係數；留空＝預設 1.05、填 1＝不加成。已上堂數超過總堂數一半才適用（剛好一半不加成），折扣從加成後金額計算；無限練習結束日與一般學員相同</span>
              </div>
              </>
            )}
            <div style={{ gridColumn:'1/-1' }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:8 }}>上課星期（可複選）</label>
              <div style={{ display:'flex', gap:8 }}>
                {['日','一','二','三','四','五','六'].map((d, i) => (
                  <button key={i} type="button"
                    onClick={() => {
                      const w = (editForm.weekdays || []).includes(i)
                        ? (editForm.weekdays || []).filter(x => x !== i)
                        : [...(editForm.weekdays || []), i];
                      setEditForm({...editForm, weekdays: w});
                    }}
                    style={{ width:40, height:40, borderRadius:20, border:`0.5px solid ${(editForm.weekdays || []).includes(i)?'#8B1A1A':'#E8D5D5'}`, background: (editForm.weekdays || []).includes(i)?'#8B1A1A':'#fff', color: (editForm.weekdays || []).includes(i)?'#fff':'#666', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
            {editingCourse?.type !== 'workshop' && (
            <div style={{ gridColumn:'1/-1', background:'#FFFBF0', border:'0.5px solid #F0D9A8', borderRadius:8, padding:12, marginTop:4 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                <label style={{ fontSize:12, color:'#854F0B', fontWeight:600 }}>無限練習期間</label>
                <button type="button" onClick={() => setEditForm({...editForm, unlimitedPracticeStart: editForm.startDate, unlimitedPracticeEnd: editForm.endDate})}
                  style={{ fontSize:11, color:'#185FA5', background:'none', border:'none', cursor:'pointer', padding:0 }}>
                  套用課程日期
                </button>
              </div>
              <div style={{ fontSize:11, color:'#999', marginBottom:10, lineHeight:1.6 }}>
                此區間內，已報名此課程的會員入場時會自動視為「課程學員」身份，不限上課當天。可獨立於課程日期手動調整。
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>開始日期</label>
                  <input type="date" value={editForm.unlimitedPracticeStart || ''}
                    onChange={e => setEditForm({...editForm, unlimitedPracticeStart: e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>結束日期</label>
                  <input type="date" value={editForm.unlimitedPracticeEnd || ''}
                    onChange={e => setEditForm({...editForm, unlimitedPracticeEnd: e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
              </div>
            </div>
            )}
          </div>
          {editingCourse?.type === 'workshop' && (
            <div style={{ marginTop:16, padding:14, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#FBF7F2' }}>
              <label style={{ fontSize:13, color:'#854F0B', fontWeight:700, display:'block', marginBottom:4 }}>🏅 分階段報名 / 隊員優惠價（工作坊）</label>
              <div style={{ fontSize:11, color:'#999', marginBottom:10, lineHeight:1.5 }}>留空＝不限制。隊員專屬期(隊員開放日～一般開放日)只有隊員可報名；一般會員在一般開放日起才可報名；隊員任何時候報名都用隊員優惠價。</div>
              <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                <div style={{ flex:'1 1 140px' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>隊員報名開放日</label>
                  <input type="date" value={editForm.teamOpenDate || ''} onChange={e => setEditForm({...editForm, teamOpenDate:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ flex:'1 1 140px' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>一般會員報名開放日</label>
                  <input type="date" value={editForm.generalOpenDate || ''} onChange={e => setEditForm({...editForm, generalOpenDate:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ flex:'1 1 140px' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>隊員優惠價（NT$）</label>
                  <input type="number" min="0" value={editForm.teamPrice ?? ''} placeholder={`一般價 ${editForm.price||0}`} onChange={e => setEditForm({...editForm, teamPrice:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ flex:'1 1 140px' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>隊員保證金（NT$，選填）</label>
                  <input type="number" min="0" value={editForm.teamDepositAmount ?? ''} placeholder="0＝不收保證金" onChange={e => setEditForm({...editForm, teamDepositAmount:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
                <div style={{ flex:'1 1 140px' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>友館隊員價（NT$，選填）</label>
                  <input type="number" min="0" value={editForm.partnerGymPrice ?? ''} placeholder="留空＝不開放友館價" onChange={e => setEditForm({...editForm, partnerGymPrice:e.target.value})}
                    style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', boxSizing:'border-box' }}/>
                </div>
              </div>
              <div style={{ display:'flex', gap:16, flexWrap:'wrap', marginTop:12, paddingTop:10, borderTop:'0.5px solid #E8D5D5' }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, cursor:'pointer' }}>
                  <input type="checkbox" checked={!!editForm.teamIncludesEntry} onChange={e => setEditForm({...editForm, teamIncludesEntry:e.target.checked})} />
                  隊員價含入場
                </label>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, cursor:'pointer' }}>
                  <input type="checkbox" checked={!!editForm.generalIncludesEntry} onChange={e => setEditForm({...editForm, generalIncludesEntry:e.target.checked})} />
                  一般價含入場
                </label>
                <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, cursor:'pointer' }}>
                  <input type="checkbox" checked={!!editForm.partnerGymIncludesEntry} onChange={e => setEditForm({...editForm, partnerGymIncludesEntry:e.target.checked})} />
                  友館價含入場
                </label>
              </div>
              <div style={{ fontSize:11, color:'#999', marginTop:8, lineHeight:1.5 }}>「含入場」＝收款確認當下自動發一張當天有效入場券；未勾＝該價格層級不含入場（會員需自行另外入場）。友館隊員價需選定友館清單中的一間、由值班/管理員人工核對。</div>
            </div>
          )}
          <div style={{ marginTop:16 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>分期付款規則</label>
            <InstallmentRuleEditor mode="session" value={editForm.installment} price={editForm.price}
              onChange={v => setEditForm({...editForm, installment: v})} />
          </div>
          {editForm.type === 'workshop' && (
            <div style={{ marginTop:16 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:6 }}>退費分級（整筆退課，依距開課天數比例退費）</label>
              <WorkshopRefundTiersEditor value={editForm.refundTiers} onChange={v => setEditForm({...editForm, refundTiers: v})} />
            </div>
          )}
          {editForm.type === 'workshop' && (
            <div style={{ marginTop:16 }}>
              <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, cursor:'pointer' }}>
                <input type="checkbox" checked={!!editForm.cashOnly}
                  onChange={e => setEditForm({...editForm, cashOnly: e.target.checked})} />
                僅接受現場現金付款（不開放轉帳，如運動按摩；不論隊員或非隊員一律現金）
              </label>
            </div>
          )}
          <div style={{ display:'flex', gap:8, marginTop:20 }}>
            <button onClick={() => setEditingCourse(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleUpdateCourse} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '更新中...' : '儲存變更'}
            </button>
          </div>
        </Modal>
      )}

      {/* 課程名單 Modal */}
      {/* 休館停課確認 */}
      {closureTarget && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:230, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }} onClick={()=>setClosureTarget(null)}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:22, width:400, maxWidth:'92vw', border:'0.5px solid #E8D5D5' }}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:10 }}>⛔ 休館停課</div>
            <div style={{ fontSize:13, color:'#444', lineHeight:1.8, marginBottom:14, textAlign:'left' }}>
              確定將 <strong>{dayjs(closureTarget.date).format('MM/DD')} {closureTarget.startTime}</strong> 這堂標記為休館停課？<br/>
              ・場次取消，<strong>不計入</strong>退費的已開課堂數<br/>
              ・該堂正取學員自動發放「<strong>休館補課券</strong>」（不佔請假額度、不受上限，效期同一般補課）<br/>
              ・補課學員的補課券自動還原；試上學員請另行處理退費/改期<br/>
              ・會員首頁會出現停課＋補課提醒
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setClosureTarget(null)} style={{ flex:1, height:42, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
              <button onClick={doClosureCancel} style={{ flex:2, height:42, borderRadius:10, background:'#C0392B', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>確定停課並發券</button>
            </div>
          </div>
        </div>
      )}

      {/* 請假補課總表 */}
      {lmSummary && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:220, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }} onClick={()=>setLmSummary(null)}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:20, width:860, maxWidth:'96vw', maxHeight:'88vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6, gap:10, flexWrap:'wrap' }}>
              <div style={{ fontSize:15, fontWeight:700 }}>📋 請假補課總表{lmSummary.mode !== 'all' && ` — ${lmSummary.course?.name || lmSummary.courseName || ''}`}</div>
              {lmSummary.mode === 'all' && (
                <select value={lmSummary.sel || 'all'} onChange={e => loadLmAll(e.target.value)}
                  style={{ height:32, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', maxWidth:280 }}>
                  <option value="all">全部課程</option>
                  {courses.filter(c => c.status !== 'cancelled' && c.type !== 'workshop' && c.source !== 'experience').map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                {!lmSummary.loading && <button onClick={downloadLeaveMakeupCSV} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>⬇ CSV</button>}
                <span onClick={()=>setLmSummary(null)} style={{ cursor:'pointer', color:'#999', fontSize:18 }}>×</span>
              </div>
            </div>
            {lmSummary.loading ? <div style={{ textAlign:'center', color:'#999', padding:40 }}>載入中...</div> : lmSummary.mode === 'all' ? (<>
      {(() => {
        const cnt = (ph) => (lmSummary.groups||[]).filter(g => (g.course.phase || 'ongoing') === ph).length;
        const tabs = [['ongoing','進行中'],['ended','歷史資料（已結束）'],['upcoming','尚未開課']];
        return (
          <div style={{ display:'flex', gap:6, margin:'8px 0 12px', flexWrap:'wrap' }}>
            {tabs.map(([k, label]) => (
              <button key={k} onClick={() => setLmTab(k)}
                style={{ height:32, padding:'0 14px', borderRadius:16, border: lmTab === k ? '1.5px solid #8B1A1A' : '1px solid #E8D5D5', background: lmTab === k ? '#FCEBEB' : '#fff', color: lmTab === k ? '#8B1A1A' : '#666', fontSize:12, fontWeight: lmTab === k ? 700 : 500, cursor:'pointer' }}>
                {label}（{cnt(k)}）
              </button>
            ))}
          </div>
        );
      })()}
      {(lmSummary.groups||[]).filter(g => (g.course.phase || 'ongoing') === lmTab).length === 0 && (lmTab !== 'ongoing' || (!(lmSummary.crossMakeups||[]).length)) && (lmTab !== 'ended' || (!(lmSummary.overdueMakeups||[]).length && !(lmSummary.historicalLeaves||[]).length)) && <div style={{ textAlign:'center', color:'#999', padding:30 }}>這個分頁目前沒有請假／補課／待認領資料</div>}
      {false && (lmSummary.groups||[]).length === 0 && !(lmSummary.crossMakeups||[]).length && !(lmSummary.overdueMakeups||[]).length && !(lmSummary.historicalLeaves||[]).length && <div style={{ textAlign:'center', color:'#999', padding:30 }}>目前沒有任何請假/補課/待認領資料</div>}
      {(lmSummary.groups||[]).filter(g => (g.course.phase || 'ongoing') === lmTab).map(g => (
        <div key={g.course.id} style={{ marginBottom:18 }}>
          <div style={{ fontSize:13, fontWeight:700, color:'#8B1A1A', margin:'6px 0' }}>{g.course.name}
            {g.course.isActive === false && <span title="此梯次已停用（會員端不開放）" style={{ fontSize:10, fontWeight:600, color:'#8A5A00', background:'#FFF8E6', borderRadius:10, padding:'2px 7px', marginLeft:8 }}>已停用</span>}
            <span style={{ fontSize:11, color:'#999', fontWeight:400, marginLeft:8 }}>上限 {g.course.maxLeaves} 次｜補課期限 {g.course.makeupDeadline || '—'}</span></div>
          <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:720 }}>
            <thead><tr style={{ background:'#FBF5F5' }}>
              {['姓名','請假日期','補課券說明','請假','補課額度(剩/共)','已排補課'].map(h=><th key={h} style={{ padding:'6px 10px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #E8D5D5', whiteSpace:'nowrap' }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {(g.rows||[]).map(r=>(
                <tr key={r.memberId} style={{ borderBottom:'0.5px solid #F0E8E8' }}>
                  <td style={{ padding:'6px 10px', fontWeight:600, whiteSpace:'nowrap' }}>{r.memberName}</td>
                  <td style={{ padding:'6px 10px' }}>{(r.leaveItems||r.leaves||[]).length ? (r.leaveItems ? r.leaveItems.map(it=>it.text) : r.leaves).map((d,j)=><div key={j}>{d}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                  <td style={{ padding:'6px 10px', fontSize:11, whiteSpace:'nowrap' }}>{(r.leaveItems||[]).length ? (r.leaveItems||[]).map((it,j)=><div key={j} style={{ color: /已補課/.test(it.voucher) ? '#2D7D46' : /作廢|無補課券/.test(it.voucher) ? '#A32D2D' : '#185FA5' }}>{it.voucher ? it.voucher.replace(/^（|）$/g,'').replace(/）（/g,'、') : '—'}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                  <td style={{ padding:'6px 10px', whiteSpace:'nowrap', color: r.leaveCount>=r.leaveCap?'#A32D2D':undefined }}>{r.leaveCount}/{r.leaveCap}</td>
                  <td style={{ padding:'6px 10px', whiteSpace:'nowrap' }}>
                    {r.makeupTotal>0 ? `剩 ${r.makeupAvailable}／共 ${r.makeupTotal}` : <span style={{ color:'#ccc' }}>—</span>}
                    {g.course.allowMakeup === false && r.leaveCount > 0 && canManualMakeup(g.course.categoryId) && (
                      <div style={{ marginTop:4 }}>
                        <button onClick={() => handleManualMakeup(r.memberId, g.course.id)}
                          style={{ fontSize:10, padding:'2px 6px', borderRadius:5, background:'#8B1A1A', color:'#fff', border:'none', cursor:'pointer', whiteSpace:'nowrap' }}>
                          手動核發（{r.manualIssued||0}/{r.leaveCount}）
                        </button>
                      </div>
                    )}
                  </td>
                  <td style={{ padding:'6px 10px', fontSize:11 }}>{(r.bookedMakeups||[]).length ? r.bookedMakeups.map((b,i)=>(<div key={i}>{b.date} {b.startTime} {b.courseName}{b.note && <span style={{ color:'#9333EA' }}>（{b.note}）</span>}{b.taken && (b.attended ? <span style={{ color:'#2D7D46' }}>（已上）</span> : <span style={{ color:'#A32D2D' }}>（未出席）</span>)}</div>)) : <span style={{ color:'#ccc' }}>—</span>}</td>
                </tr>
              ))}
              {(g.pendingClaims||[]).map((pc,i)=>(
                <tr key={'pc'+i} style={{ borderBottom:'0.5px solid #F0E8E8', background:'#FFFBF2' }}>
                  <td style={{ padding:'6px 10px', fontWeight:600, whiteSpace:'nowrap', color:'#B5762B' }}>{pc.name}<span style={{ fontSize:10, fontWeight:400, marginLeft:4 }}>未認領</span></td>
                  <td style={{ padding:'6px 10px', color:'#B5762B' }}>{(pc.leaveDates||[]).length ? (pc.leaveDates||[]).map((d,j)=><div key={j}>{d}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                  <td style={{ padding:'6px 10px' }} />
                  <td style={{ padding:'6px 10px', color:'#B5762B' }}>{(pc.leaveDates||[]).length}</td>
                  <td colSpan={2} style={{ padding:'6px 10px', fontSize:11, color:'#B5762B' }}>認領時自動入名單＋請假/停課券</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ))}
      {lmTab === 'ongoing' && (lmSummary.crossMakeups||[]).length > 0 && (
        <div style={{ marginBottom:18 }}>
          <div style={{ fontSize:13, fontWeight:700, color:'#5B2D8B', margin:'6px 0' }}>跨期補課（前期）<span style={{ fontSize:11, color:'#999', fontWeight:400, marginLeft:8 }}>以原班級(前一梯)為主，後接補課班級與日期；已完成者列在最後供查核</span></div>
          <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:780 }}>
            <thead><tr style={{ background:'#F7F2FB' }}>{['原班級(前一梯)','姓名','前期請假日','狀態','補課班級','補課日期','補課期限'].map(h=><th key={h} style={{ padding:'6px 10px', textAlign:'left', fontWeight:600, color:'#5B2D8B', borderBottom:'0.5px solid #E0D3EE', whiteSpace:'nowrap' }}>{h}</th>)}</tr></thead>
            <tbody>{lmSummary.crossMakeups.map((cm,i)=>{
              const done = cm.status === 'done';
              return (
              <tr key={'cm'+i} style={{ borderBottom:'0.5px solid #EFE8F5', opacity: done ? 0.6 : 1 }}>
                <td style={{ padding:'6px 10px', fontWeight:600, whiteSpace:'nowrap', color:'#5B2D8B' }}>{cm.sourceCourse||'—'}</td>
                <td style={{ padding:'6px 10px', color:'#5B2D8B', whiteSpace:'nowrap' }}>{cm.name}</td>
                <td style={{ padding:'6px 10px', color:'#5B2D8B' }}>{(cm.leaveDates||[]).length ? (cm.leaveDates||[]).map((d,j)=><div key={j}>{d}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                <td style={{ padding:'6px 10px', whiteSpace:'nowrap' }}>{done
                  ? <span style={{ color:'#2D7D46', fontWeight:600 }}>✓ 已完成{cm.doneAt?`（${cm.doneAt}）`:''}</span>
                  : cm.targetDate ? <span style={{ color:'#185FA5' }}>已排定</span> : <span style={{ color:'#B5762B' }}>待安排</span>}</td>
                <td style={{ padding:'6px 10px', color:'#5B2D8B' }}>{cm.targetDate ? (cm.targetCourse||'—') : <span style={{ color:'#ccc' }}>—</span>}</td>
                <td style={{ padding:'6px 10px', color:'#5B2D8B', whiteSpace:'nowrap' }}>{cm.targetDate || <span style={{ color:'#ccc' }}>—</span>}</td>
                <td style={{ padding:'6px 10px', color:'#5B2D8B', whiteSpace:'nowrap' }}>{cm.deadline || <span style={{ color:'#ccc' }}>—</span>}</td>
              </tr>);})}</tbody>
          </table></div>
        </div>
      )}
      {lmTab === 'ended' && (lmSummary.overdueMakeups||[]).length > 0 && (
        <div style={{ marginBottom:18 }}>
          <div style={{ fontSize:13, fontWeight:700, color:'#A32D2D', margin:'6px 0' }}>近三個月逾期未補課<span style={{ fontSize:11, color:'#999', fontWeight:400, marginLeft:8 }}>補課券已過期、未使用</span></div>
          <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:520 }}>
            <thead><tr style={{ background:'#FBF0F0' }}>{['姓名','課程','到期日'].map(h=><th key={h} style={{ padding:'6px 10px', textAlign:'left', fontWeight:600, color:'#A32D2D', borderBottom:'0.5px solid #E8C5C5', whiteSpace:'nowrap' }}>{h}</th>)}</tr></thead>
            <tbody>{lmSummary.overdueMakeups.map((o,i)=>(
              <tr key={'od'+i} style={{ borderBottom:'0.5px solid #F3E5E5' }}>
                <td style={{ padding:'6px 10px', fontWeight:600, whiteSpace:'nowrap', color:'#A32D2D' }}>{o.memberName}</td>
                <td style={{ padding:'6px 10px', color:'#A32D2D' }}>{o.courseName||'—'}</td>
                <td style={{ padding:'6px 10px', color:'#A32D2D', whiteSpace:'nowrap' }}>{o.expiredDate}</td>
              </tr>))}</tbody>
          </table></div>
        </div>
      )}
      {lmTab === 'ended' && (lmSummary.historicalLeaves||[]).length > 0 && (
        <div style={{ marginBottom:18 }}>
          <div style={{ fontSize:13, fontWeight:700, color:'#666', margin:'6px 0' }}>歷史請假紀錄（匯入）<span style={{ fontSize:11, color:'#999', fontWeight:400, marginLeft:8 }}>對不到系統現有場次、不發補課券，純記錄；以姓名排序</span></div>
          <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:640 }}>
            <thead><tr style={{ background:'#F5F5F5' }}>{['姓名','會員狀態','請假紀錄（日期・課程・原因）'].map(h=><th key={h} style={{ padding:'6px 10px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #ddd', whiteSpace:'nowrap' }}>{h}</th>)}</tr></thead>
            <tbody>{lmSummary.historicalLeaves.map((p,i)=>(
              <tr key={'hl'+i} style={{ borderBottom:'0.5px solid #eee' }}>
                <td style={{ padding:'6px 10px', fontWeight:600, whiteSpace:'nowrap', color:'#333' }}>{p.name}{p.phone ? <div style={{ fontSize:10, color:'#999', fontWeight:400 }}>{p.phone}</div> : null}</td>
                <td style={{ padding:'6px 10px', whiteSpace:'nowrap' }}>{p.registered ? <span style={{ color:'#2D7D46' }}>已註冊</span> : <span style={{ color:'#B5762B' }}>尚未註冊</span>}</td>
                <td style={{ padding:'6px 10px', color:'#444' }}>{p.records.map((r,j)=>(
                  <div key={j}>{r.date}・{r.courseType}{r.weekday ? `(${r.weekday})` : ''}{r.reason ? `・${r.reason}` : ''}</div>
                ))}</td>
              </tr>))}</tbody>
          </table></div>
        </div>
      )}
      </>) : (<>
            <div style={{ fontSize:11, color:'#999', marginBottom:10 }}>請假上限 {lmSummary.course?.maxLeaves} 次／補課期限 {lmSummary.course?.makeupDeadline || '—'}（課程結束後）。補課額度＝min(上限, 有效請假數)。</div>
            <div style={{ overflowX:'auto' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:760 }}>
              <thead><tr style={{ background:'#FBF5F5' }}>
                {['姓名','請假日期','補課券說明','請假','補課額度(剩/共)','補課到期','已排補課'].map(h=><th key={h} style={{ padding:'8px 10px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #E8D5D5', whiteSpace:'nowrap' }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {(lmSummary.rows||[]).map(r=>(
                  <tr key={r.memberId} style={{ borderBottom:'0.5px solid #F0E8E8' }}>
                    <td style={{ padding:'8px 10px', fontWeight:600, whiteSpace:'nowrap' }}>{r.memberName}<div style={{ fontSize:10, color:'#999', fontWeight:400 }}>{r.memberPhone}</div></td>
                    <td style={{ padding:'8px 10px' }}>{(r.leaveItems||r.leaves||[]).length ? (r.leaveItems ? r.leaveItems.map(it=>it.text) : r.leaves).map((d,j)=><div key={j}>{d}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                    <td style={{ padding:'8px 10px', fontSize:11, whiteSpace:'nowrap' }}>{(r.leaveItems||[]).length ? (r.leaveItems||[]).map((it,j)=><div key={j} style={{ color: /已補課/.test(it.voucher) ? '#2D7D46' : /作廢|無補課券/.test(it.voucher) ? '#A32D2D' : '#185FA5' }}>{it.voucher ? it.voucher.replace(/^（|）$/g,'').replace(/）（/g,'、') : '—'}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                    <td style={{ padding:'8px 10px', whiteSpace:'nowrap', color: r.leaveCount>=r.leaveCap?'#A32D2D':undefined }}>{r.leaveCount}/{r.leaveCap}</td>
                    <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>
                      {r.makeupTotal>0 ? `剩 ${r.makeupAvailable}／共 ${r.makeupTotal}` : <span style={{ color:'#ccc' }}>—</span>}
                      {lmSummary.course?.allowMakeup === false && r.leaveCount > 0 && canManualMakeup(lmSummary.course?.categoryId) && (
                        <div style={{ marginTop:4 }}>
                          <button onClick={() => handleManualMakeup(r.memberId, lmSummary.course.id)}
                            style={{ fontSize:10, padding:'2px 6px', borderRadius:5, background:'#8B1A1A', color:'#fff', border:'none', cursor:'pointer', whiteSpace:'nowrap' }}>
                            手動核發（{r.manualIssued||0}/{r.leaveCount}）
                          </button>
                        </div>
                      )}
                    </td>
                    <td style={{ padding:'8px 10px', whiteSpace:'nowrap', fontSize:11, color:'#666' }}>{r.makeupExpiresAt || '—'}</td>
                    <td style={{ padding:'8px 10px', fontSize:11 }}>{(r.bookedMakeups||[]).length ? r.bookedMakeups.map((b,i)=>(<div key={i}>{b.date} {b.startTime} {b.courseName}{b.note && <span style={{ color:'#9333EA' }}>（{b.note}）</span>}{b.taken && (b.attended ? <span style={{ color:'#2D7D46' }}>（已上）</span> : <span style={{ color:'#A32D2D' }}>（未出席）</span>)}</div>)) : <span style={{ color:'#ccc' }}>—</span>}</td>
                  </tr>
                ))}
                {(lmSummary.pendingClaims||[]).map((pc,i)=>(
                  <tr key={'pc'+i} style={{ borderBottom:'0.5px solid #F0E8E8', background:'#FFFBF2' }}>
                    <td style={{ padding:'8px 10px', fontWeight:600, whiteSpace:'nowrap', color:'#B5762B' }}>{pc.name}<div style={{ fontSize:10, fontWeight:400 }}>未認領（註冊後自動入名單）</div></td>
                    <td style={{ padding:'8px 10px', color:'#B5762B' }}>{(pc.leaveDates||[]).length ? (pc.leaveDates||[]).map((d,j)=><div key={j}>{d}</div>) : <span style={{ color:'#ccc' }}>—</span>}</td>
                    <td style={{ padding:'8px 10px' }} />
                    <td style={{ padding:'8px 10px', color:'#B5762B' }}>{(pc.leaveDates||[]).length}</td>
                    <td colSpan={3} style={{ padding:'8px 10px', fontSize:11, color:'#B5762B' }}>認領時自動登記請假＋發補課券</td>
                  </tr>
                ))}
                {!(lmSummary.rows||[]).length && !(lmSummary.pendingClaims||[]).length && (
                  <tr><td colSpan={7} style={{ padding:20, textAlign:'center', color:'#999' }}>尚無資料</td></tr>
                )}
              </tbody>
            </table>
            </div>
            </>)}
          </div>
        </div>
      )}
      {rosterModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}
          onClick={() => setRosterModal(null)}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:560, maxHeight:'80vh', overflow:'hidden', display:'flex', flexDirection:'column' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600 }}>{rosterModal.course?.name} — 報名名單</div>
                <div style={{ fontSize:12, color:'#999', marginTop:2 }}>
                  {rosterModal.enrollments ? (() => {
                    // 後端已依會員去重（一人一列），直接算數量即可，不用再 Set 去重
                    const confirmedN = rosterModal.enrollments.filter(e => !e.isWaitlist).length;
                    const waitlistN = rosterModal.enrollments.filter(e => e.isWaitlist).length;
                    return `共 ${confirmedN} 人${waitlistN > 0 ? `・候補 ${waitlistN} 人` : ''}`;
                  })() : '載入中...'}
                </div>
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                {rosterModal.course?.type === 'workshop' && (
                  <button onClick={() => downloadRosterCSV(rosterModal.course?.id, rosterModal.course?.name)}
                    title="每筆報名一列，含場次日期時段/狀態/出席/付款方式/金額/各類備註"
                    style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer', whiteSpace:'nowrap' }}>
                    ⬇ 下載名單
                  </button>
                )}
                <button onClick={() => setRosterModal(null)} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
              </div>
            </div>
            <div style={{ overflowY:'auto', flex:1 }}>
              {rosterLoading && <div style={{ textAlign:'center', padding:40, color:'#999' }}>載入中...</div>}
              {!rosterLoading && rosterModal.enrollments?.length === 0 && (
                <div style={{ textAlign:'center', padding:40, color:'#999', fontSize:13 }}>目前沒有報名學員</div>
              )}
              {!rosterLoading && rosterModal.enrollments?.length > 0 && (() => {
                const isWorkshop = rosterModal.course?.type === 'workshop'; // 工作坊不提供請假功能，名單不顯示可請假欄位
                const courseMax = rosterModal.course?.maxLeaves ?? 2;
                const hasDeposit = isWorkshop && Number(rosterModal.course?.teamDepositAmount) > 0; // 課程本身有設隊員保證金才顯示此欄
                // 後端已依會員去重（一人一列，含 count/leaveUsed 聚合），不用再前端 reduce
                const members = rosterModal.enrollments.filter(m => !m.isWaitlist);
                const waitlistMembers = rosterModal.enrollments.filter(m => m.isWaitlist)
                  .sort((a, b) => (a.waitlistPosition ?? 999) - (b.waitlistPosition ?? 999));
                return (
                <>
                {members.length > 0 && (
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                  <thead>
                    <tr style={{ background:'#FBF5F5' }}>
                      <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666' }}>學員</th>
                      <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666' }}>電話</th>
                      <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666' }}>報名堂數</th>
                      {!isWorkshop && <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666' }}>可請假（已用/上限）</th>}
                      {hasDeposit && <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666' }}>保證金</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m, i) => {
                      const limit = m.maxLeavesAllowed ?? courseMax;
                      const isEditing = editLeave?.memberId === m.memberId;
                      return (
                      <tr key={i} style={{ borderTop:'0.5px solid #F5EFEF' }}>
                        <td style={{ padding:'10px 12px', fontWeight:500 }}>
                          {m.memberName}
                          <div>
                            <button onClick={() => setRegDetailTarget({
                              enrollmentId: m.enrollmentId,
                              sessionCount: m.sessionCount ?? m.count, // 報名堂數（報名當下堂數；無則退回目前場次數）
                              memberName: m.memberName, memberPhone: m.memberPhone,
                              courseName: rosterModal.course?.name,
                              range: (rosterModal.course?.startDate && rosterModal.course?.endDate)
                                ? `${dayjs(rosterModal.course.startDate).format('MM/DD')}–${dayjs(rosterModal.course.endDate).format('MM/DD')}` : '',
                              enrolledAt: m.enrolledAt, fee: m.fee, paymentMethod: m.paymentMethod, paymentStatus: m.paymentStatus,
                              memberPaidAmount: m.memberPaidAmount, confirmedAmount: m.confirmedAmount,
                              receivedAmount: m.receivedAmount, receivedAmountOverride: m.receivedAmountOverride,
                              bankLastFive: m.bankLastFive, paymentDate: m.paymentDate,
                              staffNote: m.staffNote, healthNote: m.healthNote, referralSource: m.referralSource, enrollNote: m.enrollNote,
                              partnerGymApplied: m.partnerGymApplied, partnerGym: m.partnerGym, partnerGymPending: m.partnerGymPending,
                              needsEntryTicket: m.needsEntryTicket, entryTicketIssued: m.entryTicketIssued,
                            })}
                              style={{ marginTop:4, height:22, padding:'0 8px', borderRadius:6, border:'1px solid #E8D5D5', background:'#fff', color:'#444', fontSize:10, fontWeight:600, cursor:'pointer' }}>
                              詳細
                            </button>
                          </div>
                        </td>
                        <td style={{ padding:'10px 12px', color:'#666', fontFamily:'monospace', fontSize:12 }}>{m.memberPhone}</td>
                        <td style={{ padding:'10px 12px', color:'#666' }}>{m.sessionCount ?? m.count} 堂</td>
                        {!isWorkshop && (
                        <td style={{ padding:'10px 12px' }}>
                          {isEditing ? (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
                              <input type="number" min="0" autoFocus value={editLeave.value}
                                onChange={ev => setEditLeave({ memberId:m.memberId, value:ev.target.value })}
                                placeholder={`預設 ${courseMax}`}
                                style={{ width:64, height:30, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13 }} />
                              <button disabled={savingLeave} onClick={()=>saveLeaveAllowance(rosterModal.course.id, m.memberId, editLeave.value)}
                                style={{ height:30, padding:'0 10px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>儲存</button>
                              <button disabled={savingLeave} onClick={()=>saveLeaveAllowance(rosterModal.course.id, m.memberId, '')}
                                style={{ height:30, padding:'0 8px', borderRadius:6, background:'#fff', color:'#999', border:'0.5px solid #E8D5D5', fontSize:11, cursor:'pointer' }}>清除</button>
                              <button onClick={()=>setEditLeave(null)} style={{ background:'none', border:'none', color:'#999', cursor:'pointer' }}>✕</button>
                            </span>
                          ) : (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:8 }}>
                              <span style={{ color: m.leaveUsed>=limit?'#A32D2D':'#1a1a1a' }}>請假 {m.leaveUsed}/{limit}</span>
                              {m.maxLeavesAllowed != null && <span style={{ fontSize:10, padding:'1px 6px', borderRadius:5, background:'#FAEEDA', color:'#854F0B' }}>插班</span>}
                              <button onClick={()=>setEditLeave({ memberId:m.memberId, value: m.maxLeavesAllowed ?? '' })}
                                style={{ height:26, padding:'0 8px', borderRadius:6, background:'#fff', border:'0.5px solid #8B1A1A', color:'#8B1A1A', fontSize:11, cursor:'pointer' }}>✏️ 填寫</button>
                            </span>
                          )}
                        </td>
                        )}
                        {hasDeposit && (
                        <td style={{ padding:'10px 12px' }}>
                          {!(m.depositAmount > 0) ? (
                            <span style={{ color:'#ccc' }}>—</span>
                          ) : !m.depositCollectedAdjDone ? (
                            <span style={{ fontSize:11, color:'#999' }}>NT${m.depositAmount}（待收款）</span>
                          ) : m.depositResolved ? (
                            <span style={{ fontSize:11, fontWeight:600,
                              color: m.depositResolution==='refunded' ? '#2D7D46' : m.depositResolution==='forfeited' ? '#A32D2D' : '#8B6914' }}>
                              {m.depositResolution==='refunded' ? '✓ 已退還' : m.depositResolution==='forfeited' ? '✕ 已沒收' : '部分退還'}
                            </span>
                          ) : (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
                              <span style={{ fontSize:12 }}>NT${m.depositAmount}</span>
                              <button disabled={depositActionLoading===m.enrollmentId} onClick={()=>handleRefundDeposit(m)}
                                style={{ height:24, padding:'0 8px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:11, cursor:'pointer' }}>退還</button>
                              <button disabled={depositActionLoading===m.enrollmentId} onClick={()=>handleForfeitDeposit(m)}
                                style={{ height:24, padding:'0 8px', borderRadius:6, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:11, cursor:'pointer' }}>沒收</button>
                            </span>
                          )}
                        </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                )}
                {waitlistMembers.length > 0 && (
                  <div style={{ marginTop: members.length > 0 ? 20 : 0 }}>
                    <div style={{ fontSize:13, fontWeight:600, color:'#8A5A00', marginBottom:8 }}>
                      🕐 候補名單（{waitlistMembers.length} 人）
                    </div>
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                      <thead>
                        <tr style={{ background:'#FFF8E6' }}>
                          <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#8A5A00' }}>候補順位</th>
                          <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#8A5A00' }}>學員</th>
                          <th style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#8A5A00' }}>電話</th>
                        </tr>
                      </thead>
                      <tbody>
                        {waitlistMembers.map((m, i) => (
                          <tr key={i} style={{ borderTop:'0.5px solid #F5EFEF' }}>
                            <td style={{ padding:'10px 12px', color:'#8A5A00', fontWeight:600 }}>第 {m.waitlistPosition ?? '?'} 位</td>
                            <td style={{ padding:'10px 12px', fontWeight:500 }}>{m.memberName}</td>
                            <td style={{ padding:'10px 12px', color:'#666', fontFamily:'monospace', fontSize:12 }}>{m.memberPhone}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
      {regDetailTarget && <CourseRegDetailModal r={regDetailTarget} onClose={() => setRegDetailTarget(null)}
        onVerifyPartnerGym={async (approved) => {
          await verifyCoursePartnerGym(regDetailTarget.enrollmentId, approved);
          setRegDetailTarget(null);
          if (rosterModal?.course) await loadCourseRoster(rosterModal.course);
        }} />}

      {/* 首頁提醒推播 Modal：對該梯次目前正取的常態學員（confirmed/leave，不含補課/試上/候補/已取消），各自建一則自訂提醒卡片 */}
      {reminderModal && (
        <Modal title={`首頁提醒 — ${reminderModal.name}`} onClose={() => setReminderModal(null)} width={480}>
          <div style={{ background:'#F5F9FB', borderRadius:8, padding:'10px 14px', fontSize:12, color:'#666', marginBottom:16, lineHeight:1.6 }}>
            會為此梯次「目前正取（confirmed/leave，不含補課/試上/候補/已取消）」的每位常態學員，各自在其會員 App 首頁「課程活動提醒」清單新增一則相同內容的卡片。之後如需個別修改或刪除，請至「會員 → 該會員紀錄查詢 → 🔔 首頁提醒」處理。
          </div>
          <ReminderFormFields form={reminderForm} setForm={setReminderForm}
            imageFile={reminderImageFile} setImageFile={setReminderImageFile}
            titlePlaceholder="例：小蜘蛛人初級班提醒" subtitlePlaceholder="例：本梯次最後一堂記得帶學員證"
            showUntilHint="，預設帶梯次結束日" />
          <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
            <button onClick={() => setReminderModal(null)} disabled={reminderSending}
              style={{ height:40, padding:'0 18px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
            <button onClick={sendCourseReminder} disabled={reminderSending}
              style={{ height:40, padding:'0 18px', borderRadius:8, background: reminderSending ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: reminderSending ? 'not-allowed' : 'pointer' }}>
              {reminderSending ? '推播中…' : '🔔 推播提醒'}
            </button>
          </div>
        </Modal>
      )}

      {/* 開課前通知 Modal：編輯草稿 → 發送給梯次目前有效（非取消）報名者（BCC，彼此不見信箱）；courses.length>1 為多梯次合併發送 */}
      {noticeModal && (
        <Modal title={`開課前通知 — ${noticeModal.courses.length === 1 ? noticeModal.courses[0].name : `已選 ${noticeModal.courses.length} 個梯次`}`} onClose={() => setNoticeModal(null)} width={640}>
          {noticeModal.courses.length > 1 && (
            <div style={{ fontSize:12, color:'#666', marginBottom:10, display:'flex', flexWrap:'wrap', gap:6 }}>
              {noticeModal.courses.map(c => (
                <span key={c.id} style={{ background:'#F5EFEF', borderRadius:6, padding:'2px 8px' }}>{c.name}</span>
              ))}
            </div>
          )}
          <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, color:'#666', marginBottom:10, cursor:'pointer' }}>
            <input type="checkbox" checked={onlyNewNotice} onChange={e => setOnlyNewNotice(e.target.checked)} style={{ width:15, height:15, cursor:'pointer' }} />
            只寄給「上次通知後才新加入」的學員（避免舊生重複收到；從未發送過此梯次通知則視同全部）
          </label>
          <div style={{ fontSize:12, color:'#666', marginBottom:12, background:'#FBF5F5', borderRadius:8, padding:'8px 12px' }}>
            {noticeRecipients === null ? '載入收件人中…' :
              noticeRecipients.error ? <span style={{ color:'#A32D2D' }}>載入收件人清單失敗，請關閉重試</span> :
              noticeRecipients.count === 0 ? <span style={{ color:'#A32D2D' }}>{onlyNewNotice ? '目前沒有「上次通知後新加入」的學員可寄送' : '目前沒有可寄送的學員信箱（報名可能都還未填 email 或皆已取消）'}</span> :
              `將以密件副本(BCC)寄給 ${noticeRecipients.count} 位有效報名者，彼此不會看到對方信箱`}
          </div>
          {noticeRecipients?.count > 0 && (
            <details style={{ marginBottom:14, fontSize:12, color:'#999' }}>
              <summary style={{ cursor:'pointer' }}>查看收件人清單（{noticeRecipients.count}）</summary>
              <div style={{ maxHeight:120, overflowY:'auto', marginTop:6, lineHeight:1.9, borderTop:'0.5px solid #eee', paddingTop:6 }}>
                {noticeRecipients.recipients.map((r,i) => <div key={i}>{r.name || '（無姓名）'} — {r.email}</div>)}
              </div>
            </details>
          )}
          <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>主旨</label>
          <input style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box', marginBottom:12 }}
            value={noticeSubject} onChange={e=>setNoticeSubject(e.target.value)} />
          <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>內容</label>
          <textarea rows={10} style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:10, fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box', fontFamily:'inherit', lineHeight:1.7, resize:'vertical' }}
            value={noticeBody} onChange={e=>setNoticeBody(e.target.value)} />
          <div style={{ display:'flex', gap:8, marginTop:16, justifyContent:'flex-end' }}>
            <button onClick={()=>setNoticeModal(null)} disabled={noticeSending}
              style={{ height:40, padding:'0 18px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
            <button onClick={sendCourseNoticeEmail} disabled={noticeSending || !noticeRecipients?.count}
              style={{ height:40, padding:'0 18px', borderRadius:8, background: (noticeSending || !noticeRecipients?.count) ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor: (noticeSending || !noticeRecipients?.count) ? 'not-allowed' : 'pointer' }}>
              {noticeSending ? '發送中…' : `📧 發送給 ${noticeRecipients?.count || 0} 人`}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
