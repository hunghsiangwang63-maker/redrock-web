import { useState, useEffect, useRef } from 'react';
import { generateQrDataUrl } from '../../utils/generateQrDataUrl';
import { reportClientError } from '../../utils/reportClientError';
import client from '../../api/client';
import { downloadFile } from '../../utils/downloadFile';
import ParticipantsImport, { mergeImported, MAX_PARTICIPANTS } from '../../components/ParticipantsImport';
import SaveButton from '../../components/SaveButton';
import SimulateRegistrationButton from '../../components/SimulateRegistrationButton';
import SegmentedTabs from '../../components/SegmentedTabs';
import CoachSelect from '../../components/CoachSelect';
import InvoiceIssuer from '../../components/InvoiceIssuer';
import { InvoiceButtonView } from '../../components/InvoiceButton';
import { useAuth } from '../../store/authStore';
import dayjs from 'dayjs';
import PaymentCorrectionModal from '../../components/PaymentCorrectionModal';
import InsuranceDocsModal from '../../components/InsuranceDocsModal';

// 日期補星期幾（格式對齊全站既有慣例，如 SchedulePage/RevenuePage 的 週X）
const WD = ['日','一','二','三','四','五','六'];
const dateWD = (dateStr) => dateStr ? `${dateStr}（週${WD[dayjs(dateStr).day()]}）` : dateStr;
const STATUS = {
  pending:   { bg:'#FAEEDA', color:'#854F0B', label:'待確認' },
  confirmed: { bg:'#E6F4EB', color:'#2D7D46', label:'已確認' },
  cancelled: { bg:'#FCEBEB', color:'#A32D2D', label:'已取消' },
};
// 教練費預填表（教練1人；9~12人同1300）；發票金額預填＝總金額−人數×175（保險不開發票）
const COACH_FEE_TABLE = { 1:400, 2:420, 3:660, 4:720, 5:780, 6:840, 7:900, 8:960 };
const defaultCoachFee = (n) => n >= 9 ? 1300 : (COACH_FEE_TABLE[n] ?? '');
const defaultInvoice = (b) => Math.max(0, (b.totalFee || 0) - (b.numParticipants || 0) * 175);
// 開立發票時要預填多少金額——試上一律用總費用（試上費不代收保費，見下方 kind==='trial' 分支）；
// 一般體驗優先用管理員已存的 invoiceAmount，否則退回上面的預設公式。原本在「列表按鈕顯示金額」與
// 「發票 modal 預填金額」兩處各自重複這段三元判斷，2026-09-14 清查時收斂成一個共用函式。
const resolveExperienceInvoiceAmount = (b) =>
  b.kind === 'trial' ? (b.totalFee || 0) : (b.invoiceAmount != null ? b.invoiceAmount : defaultInvoice(b));

const inp = { height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a', outline:'none', boxSizing:'border-box' };
const tinp = { width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#fff', color:'#1a1a1a', outline:'none', boxSizing:'border-box' };

export default function ExperienceBookingsPage() {
  const { staff, operator, station } = useAuth();
  const isAdmin = ['super_admin','gym_manager'].includes(staff?.role);
  const canInvoice = isAdmin || !!operator; // 開立發票比照後端 requireManagerOrStation（管理員或值班）
  const canGenerateInsDoc = isAdmin || !!operator || !!station; // 產生簽名要保書 PDF：管理員／館長、值班、場館電腦（後端 requireManagerOrStation，且限本館預約）
  const [tab, setTab] = useState('bookings');
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkQr, setLinkQr] = useState('');
  const PUBLIC_BOOK_URL = 'https://app.redrocktaiwan.com/book/experience';
  const [bookings, setBookings] = useState([]);
  const [invoiceTarget, setInvoiceTarget] = useState(null); // 開立發票 modal 目標（booking 物件）
  const [payCorrId, setPayCorrId] = useState(null); // 管理員「更正收款」彈窗（預約 id）
  const [showPast, setShowPast] = useState(false); // 已完成（過期）預約收合
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');
  const [gymFilter, setGymFilter] = useState('');
  const [fromDate, setFromDate] = useState(dayjs().subtract(7,'day').format('YYYY-MM-DD'));
  const [toDate, setToDate] = useState(dayjs().add(60,'day').format('YYYY-MM-DD'));
  const [expanded, setExpanded] = useState(null);
  // Settings
  const [settings, setSettings] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [history, setHistory] = useState(null);
  const [sendingId, setSendingId] = useState(null);
  const [financeEdit, setFinanceEdit] = useState({});   // { bookingId: { coachFee, invoiceAmount } } 管理員手動輸入
  const [savingFinanceId, setSavingFinanceId] = useState(null);
  const [issuingId, setIssuingId] = useState(null);
  const [editBooking, setEditBooking] = useState(null);   // 編輯預約（參加者 + 日期/時段）
  const [editParts, setEditParts] = useState([]);
  const [insDocsFor, setInsDocsFor] = useState(null);   // 保險要保文件視窗（預約）
  const [editDate, setEditDate] = useState('');
  const [editStart, setEditStart] = useState(''); // 開始時間（time picker）
  const [editEnd, setEditEnd] = useState('');     // 結束時間（time picker）
  const [savingParts, setSavingParts] = useState(false);
  const [coachBooking, setCoachBooking] = useState(null); // 指定/改教練的預約
  const [coachVal, setCoachVal] = useState({ coachId: null, coachName: '' });
  const [savingCoach, setSavingCoach] = useState(false);
  const [cancelBooking, setCancelBooking] = useState(null); // 取消的預約
  const [noteBooking, setNoteBooking] = useState(null);     // 員工備註 {b, text}
  const [noteSaving, setNoteSaving] = useState(false);
  const doSaveNote = async () => {
    if (!noteBooking) return;
    setNoteSaving(true);
    try {
      await client.put(`/experience-bookings/${noteBooking.b.id}/staff-note`, { staffNote: noteBooking.text });
      showMsg('✅ 備註已儲存'); setNoteBooking(null); load();
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'red'); }
    finally { setNoteSaving(false); }
  };
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelExistingInvoice, setCancelExistingInvoice] = useState(null); // {invoiceNo, amount} | null——取消預約若已開過發票，要警示取回
  const [refundBooking, setRefundBooking] = useState(null); // 處理退費的預約
  const [refundAmount, setRefundAmount] = useState('0');
  const [refundSentDate, setRefundSentDate] = useState('');
  const [onlineRefundManual, setOnlineRefundManual] = useState(false);
  const [refundSentLastFive, setRefundSentLastFive] = useState('');
  const [refunding, setRefunding] = useState(false);
  const openRefund = (b) => {
    setRefundBooking(b); setRefundAmount(String(b.refundAmount || 0));
    setRefundSentDate(dayjs().format('YYYY-MM-DD')); setRefundSentLastFive(''); setOnlineRefundManual(false);
  };
  const doRefund = async () => {
    if (!refundBooking) return;
    setRefunding(true);
    try {
      await client.post(`/experience-bookings/${refundBooking.id}/refund`, {
        finalRefund: Number(refundAmount), refundSentDate, refundSentLastFive: refundSentLastFive.trim(),
        ...(refundBooking.refundViaOnline ? { onlineRefundManual } : {}),
      });
      showMsg('✅ 已標記退款完成'); setRefundBooking(null); load();
    } catch (err) { showMsg(err.response?.data?.message || '處理失敗', 'red'); }
    finally { setRefunding(false); }
  };

  // 開啟取消預約彈窗時查一次這筆有沒有已開票（比照課程/比賽退費彈窗同一套）
  useEffect(() => {
    if (!cancelBooking?.id) { setCancelExistingInvoice(null); return; }
    let alive = true;
    client.get('/invoices/status', { params: { sourceType: 'experience', refId: cancelBooking.id } })
      .then(r => { if (alive) setCancelExistingInvoice(r.data.invoiceNo ? r.data : null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [cancelBooking?.id]);

  const doCancel = async () => {
    setCancelling(true);
    try {
      const r = await client.post(`/experience-bookings/${cancelBooking.id}/cancel`, { reason: cancelReason.trim() || '館方取消' });
      const v = r.data.voidedTickets ? `（作廢票券 ${r.data.voidedTickets} 張）` : '';
      showMsg('✅ 已取消預約' + v);
      setCancelBooking(null); setCancelReason(''); load();
    } catch (e) { showMsg(e.response?.data?.message || '取消失敗', 'red'); }
    finally { setCancelling(false); }
  };

  const [coachStaffNote, setCoachStaffNote] = useState('');
  const openCoach = (b) => {
    setCoachBooking(b);
    setCoachVal({ coachId: b.coachId || null, coachName: b.coachName || '' });
    setCoachStaffNote(b.staffNote || '');
  };
  const saveCoach = async () => {
    if (!coachVal.coachName?.trim()) { showMsg('請選擇或輸入教練', 'red'); return; }
    setSavingCoach(true);
    try {
      const r = await client.post(`/experience-bookings/${coachBooking.id}/confirm`,
        { coachId: coachVal.coachId || undefined, coachName: coachVal.coachName.trim(), staffNote: coachStaffNote });
      showMsg('✅ ' + (r.data.message || '已更新教練與排班'));
      setCoachBooking(null); load();
    } catch (e) { showMsg(e.response?.data?.message || '更新失敗', 'red'); }
    finally { setSavingCoach(false); }
  };

  const issueTickets = async (b) => {
    if (!window.confirm(`發放體驗入場券給 ${b.contactName}？\n數量＝報名人數 ${b.numParticipants} 張，限 ${b.bookingDate} 當天使用，無另外收費。\n系統會依「姓名＋生日」自動比對發給各參加者本人；比對不到者為「待指派」，可於體驗當天指定發送。`)) return;
    setIssuingId(b.id);
    try {
      const r = await client.post(`/experience-bookings/${b.id}/issue-tickets`);
      showMsg('🎟️ ' + (r.data.message || '已發放'));
      load(); loadTickets(b.id);
    } catch (e) { showMsg(e.response?.data?.message || '發放失敗', 'red'); }
    finally { setIssuingId(null); }
  };

  // ── 單日券逐參加者指派（姓名+生日自動比對；待指派可體驗當天指定發送）──
  const [ticketsByBooking, setTicketsByBooking] = useState({}); // { bid: tickets[] }
  const [assignQ, setAssignQ] = useState({});     // { ticketId: query }
  const [assignRes, setAssignRes] = useState({}); // { ticketId: members[] }
  const [assigningTid, setAssigningTid] = useState(null);
  // ⚠️ 依 bid（預約 id）各自獨立記序號——展開某預約與其後指派動作都會重呼叫同一筆 bid，用序號防
  // 過期回應覆蓋（不同 bid 各自獨立，不互相影響）。
  const ticketsSeqRef = useRef({});
  const loadTickets = async (bid) => {
    const seq = (ticketsSeqRef.current[bid] = (ticketsSeqRef.current[bid] || 0) + 1);
    try {
      const r = await client.get(`/experience-bookings/${bid}/tickets`);
      if (seq !== ticketsSeqRef.current[bid]) return;
      setTicketsByBooking(m => ({ ...m, [bid]: r.data.tickets || [] }));
    }
    catch { /* 忽略 */ }
  };
  const searchAssign = async (tid, q) => {
    setAssignQ(m => ({ ...m, [tid]: q }));
    if (!q || q.trim().length < 2) { setAssignRes(m => ({ ...m, [tid]: [] })); return; }
    try { const r = await client.get('/members', { params: { q: q.trim() } }); setAssignRes(m => ({ ...m, [tid]: (r.data.members || []).slice(0, 8) })); }
    catch { setAssignRes(m => ({ ...m, [tid]: [] })); }
  };
  const doAssign = async (bid, tid, member) => {
    setAssigningTid(tid);
    try {
      const r = await client.post(`/experience-bookings/${bid}/assign-ticket`, { ticketId: tid, memberId: member.id });
      showMsg('✅ ' + (r.data.message || '已指定發送'));
      setAssignQ(m => ({ ...m, [tid]: '' })); setAssignRes(m => ({ ...m, [tid]: [] }));
      loadTickets(bid);
    } catch (e) { showMsg(e.response?.data?.message || '指定失敗', 'red'); }
    finally { setAssigningTid(null); }
  };
  useEffect(() => { if (expanded) loadTickets(expanded); }, [expanded]);

  const openEditParticipants = (b) => {
    setEditBooking(b);
    setEditParts((b.participants || []).map(p => ({ ...p })));
    setEditDate(b.bookingDate || '');
    const _t = String(b.bookingTime || '').match(/(\d{1,2}:\d{2})/g) || [];
    setEditStart(_t[0] || ''); setEditEnd(_t[1] || '');
  };
  const updPart = (i, f, v) => setEditParts(ps => ps.map((p, idx) => idx === i ? { ...p, [f]: v } : p));
  const addPart = () => setEditParts(ps => ps.length >= MAX_PARTICIPANTS ? ps : [...ps, { name: '', idNumber: '', birthday: '', nationality: '台灣' }]);
  const rmPart = (i) => setEditParts(ps => ps.filter((_, idx) => idx !== i));
  const saveParticipants = async () => {
    if (editParts.some(p => !p.name?.trim())) { showMsg('每位參加者都需填姓名', 'red'); return; }
    if (!editDate) { showMsg('請填寫體驗日期', 'red'); return; }
    setSavingParts(true);
    try {
      let schedMsg = '';
      // 日期/時段有變更 → 先連動課程/場次/教練排班/入場券
      const editTime = editStart ? (editEnd ? `${editStart}-${editEnd}` : editStart) : '';
      if (editDate !== editBooking.bookingDate || editTime !== (editBooking.bookingTime || '')) {
        if (editStart && editEnd && editEnd <= editStart) { showMsg('結束時間需晚於開始時間', 'red'); return; }
        const sr = await client.put(`/experience-bookings/${editBooking.id}/schedule`, { bookingDate: editDate, bookingTime: editTime });
        schedMsg = `（日期/時段已更新${sr.data.ticketsUpdated ? `，票券效期同步 ${sr.data.ticketsUpdated} 張` : ''}）`;
      }
      const r = await client.put(`/experience-bookings/${editBooking.id}/participants`, { participants: editParts });
      const sync = (r.data.issued || r.data.voided) ? `（票券：補發 ${r.data.issued||0}、作廢 ${r.data.voided||0}）` : '';
      showMsg('✅ 已更新' + schedMsg + sync);
      setEditBooking(null); load();
    } catch (e) { showMsg(e.response?.data?.message || '更新失敗', 'red'); }
    finally { setSavingParts(false); }
  };

  const financeVal = (b, key) => {
    const edited = financeEdit[b.id]?.[key];
    if (edited !== undefined) return edited;
    if (b[key] != null) return b[key];
    return key === 'coachFee' ? defaultCoachFee(b.numParticipants || 0) : defaultInvoice(b);
  };
  const saveFinance = async (b) => {
    const cf = financeVal(b, 'coachFee');
    const inv = financeVal(b, 'invoiceAmount');
    // 空值擋下：清空欄位存檔會被後端存成 null → 顯示回預設值（王之荷 0→420 事故）。0＝免收，須明確輸入。
    if (cf === '' || cf == null || inv === '' || inv == null) { showMsg('金額不可留空（免收請輸入 0）', 'red'); return; }
    setSavingFinanceId(b.id);
    try {
      await client.put(`/experience-bookings/${b.id}/finance`, {
        coachFee: Number(cf), invoiceAmount: Number(inv),
      });
      showMsg('✅ 教練費／發票金額已儲存');
      load();
    } catch (e) { showMsg(e.response?.data?.message || '儲存失敗', 'red'); }
    finally { setSavingFinanceId(null); }
  };

  const ctNeedsInsurance = (courseType) => {
    const ct = settings?.courseTypes?.find(c => c.id === courseType);
    return ct ? ct.needsInsurance !== false : true; // 找不到設定時預設需要（保守）
  };

  const showMsg = (t, type='ok') => { setMsg(t); setMsgType(type); setTimeout(()=>setMsg(''),4000); };

  // 開立發票 modal 關閉時重查一次狀態並同步畫面上的按鍵（不論剛才有沒有真的印，都查一次最保險）
  const closeInvoiceTarget = () => {
    const target = invoiceTarget;
    setInvoiceTarget(null);
    if (target?.id) {
      client.get('/invoices/status', { params: { sourceType: 'experience', refId: target.id } })
        .then(r => {
          const invoiceNo = r.data.invoiceNo || null, invoicedAmount = r.data.amount ?? null;
          setBookings(list => list.map(x => x.id === target.id ? { ...x, invoiceNo, invoicedAmount } : x));
        })
        .catch(() => {});
    }
  };

  // ⚠️ 由館別篩選與多個備註/教練/指派/編輯/狀態動作觸發，序號防過期回應覆蓋。
  const loadSeqRef = useRef(0);
  const load = async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const res = await client.get('/experience-bookings', { params:{ gymId:gymFilter||undefined, from:fromDate, to:toDate } });
      if (seq !== loadSeqRef.current) return;
      setBookings(res.data.bookings||[]);
    } catch(e){} finally { if (seq === loadSeqRef.current) setLoading(false); }
  };

  const loadSettings = async () => {
    try { const r = await client.get('/experience-bookings/settings'); setSettings(r.data); }
    catch(e) {}
  };

  useEffect(()=>{ load(); }, [gymFilter]);
  // 深連結：?booking=<id> → 預約載入後自動展開該筆（供通知「查看」按鈕使用；只開一次；若該筆不在目前日期區間內會找不到，維持原本瀏覽範圍限制不特別處理）
  const _bookingDeepLinkDone = useRef(false);
  useEffect(() => {
    if (_bookingDeepLinkDone.current || !bookings.length) return;
    const bid = new URLSearchParams(window.location.search).get('booking');
    if (!bid) { _bookingDeepLinkDone.current = true; return; }
    if (bookings.some(b => b.id === bid)) {
      _bookingDeepLinkDone.current = true;
      setExpanded(bid);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [bookings]);
  useEffect(()=>{ loadSettings(); }, []); // 需 needsInsurance 設定判斷是否顯示寄送鈕

  const sendInsurance = async (b) => {
    const to = (settings?.insuranceRecipientEmail||'').trim();
    if (!to) { showMsg('尚未設定保險名冊收件人 email（請至「⚙ 課程設定」填寫）','red'); return; }
    if (!window.confirm(`確定寄送此預約的保險名冊至 ${to}？\n（${b.contactName} · ${b.bookingDate} · ${b.numParticipants}人）`)) return;
    setSendingId(b.id);
    try {
      const r = await client.post(`/experience-bookings/${b.id}/send-insurance-email`);
      showMsg('📧 ' + (r.data.message || '已寄送'));
      // 樂觀更新：按鈕立即顯示「MM/DD 已寄保險」，不用等下次整批重新載入才反映
      setBookings(list => list.map(x => x.id === b.id ? { ...x, lastInsuranceSentAt: { _seconds: Math.floor(Date.now()/1000) } } : x));
      if (tab==='history') loadHistory();
    } catch(e) { showMsg(e.response?.data?.message || '寄送失敗','red'); }
    finally { setSendingId(null); }
  };

  // 要保書收件狀態：0=待收要保書（預設）／1=已有要保書／2=無需保險（人工覆寫）
  const updateInsuranceFormStatus = async (b, status) => {
    const prev = b.insuranceFormStatus ?? 0;
    if (status === prev) return;
    setBookings(list => list.map(x => x.id === b.id ? { ...x, insuranceFormStatus: status } : x)); // 樂觀更新
    try {
      await client.post(`/experience-bookings/${b.id}/insurance-form-status`, { status });
    } catch (e) {
      setBookings(list => list.map(x => x.id === b.id ? { ...x, insuranceFormStatus: prev } : x)); // 失敗回復
      showMsg(e.response?.data?.message || '更新失敗','red');
    }
  };

  // ⚠️ 由寄送保險名冊、分頁切換、館別篩選、手動按鈕四處觸發，序號防過期回應覆蓋。
  const historySeqRef = useRef(0);
  const loadHistory = async (g) => {
    const seq = ++historySeqRef.current;
    setHistory(null);
    const gid = g !== undefined ? g : gymFilter;
    try {
      const r = await client.get('/experience-bookings/insurance-history', { params:{ gymId: gid||undefined } });
      if (seq !== historySeqRef.current) return;
      setHistory(r.data.records||[]);
    }
    catch(e) { if (seq === historySeqRef.current) setHistory([]); }
  };


  // 下載改走共用下載工具（共用 client 帶 token、失敗會顯示訊息；原手刻 fetch 失敗時會把錯誤內容存成檔案）
  const downloadXLS = async () => {
    const params = {};
    if (gymFilter) params.gymId = gymFilter;
    if (fromDate) params.from = fromDate;
    if (toDate) params.to = toDate;
    try { await downloadFile('/experience-bookings/download', { params, filename: `experience_${dayjs().format('YYYYMMDD')}.xlsx` }); }
    catch (e) { showMsg('下載失敗：' + e.message, 'red'); }
  };

  const downloadInsurance = async (bookingId) => {
    const params = {};
    if (bookingId) { params.bookingId = bookingId; }
    else { if (gymFilter) params.gymId = gymFilter; if (fromDate) params.from = fromDate; if (toDate) params.to = toDate; }
    try { await downloadFile('/experience-bookings/insurance-download', { params, filename: `旅平險名冊_${dayjs().format('YYYYMMDD')}.xls` }); }
    catch (e) { showMsg('下載失敗：' + e.message, 'red'); }
  };

  const saveSettings = async () => {
    await client.put('/experience-bookings/settings', settings);
    setSettingsDirty(false);
    showMsg('✅ 設定已儲存');
  };

  const updateCT = (idx, field, val) => { setSettingsDirty(true); setSettings(s=>({...s, courseTypes:s.courseTypes.map((ct,i)=>i===idx?{...ct,[field]:val}:ct)})); };
  const updateTier = (ctIdx, tIdx, field, val) => { setSettingsDirty(true); setSettings(s=>({...s, courseTypes:s.courseTypes.map((ct,i)=>i!==ctIdx?ct:{...ct,tiers:ct.tiers.map((t,j)=>j===tIdx?{...t,[field]:Number(val)||0}:t)})})); };

  return (
    <div style={{ padding:24, maxWidth:900, margin:'0 auto' }}>
      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
        <div style={{ fontSize:20, fontWeight:700 }}>🧗 體驗課程預約管理</div>
        <div style={{ display:'flex', gap:8 }}>
          <button onClick={() => { setShowLinkModal(true); generateQrDataUrl(PUBLIC_BOOK_URL, { width: 240, margin: 2 }).then(setLinkQr).catch((e)=>{ reportClientError(e, 'ExperienceBookingsPage.publicLinkQr'); setLinkQr(''); }); }}
            style={{ height:36, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>🔗 產生免登入預約連結</button>
          {isAdmin && <button onClick={downloadXLS} style={{ height:36, padding:'0 14px', borderRadius:8, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>⬇ XLS 名單</button>}
          {isAdmin && <button onClick={()=>downloadInsurance()} style={{ height:36, padding:'0 14px', borderRadius:8, background:'#185FA5', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>📋 保險名冊</button>}
        </div>
      </div>

      {msg && <div style={{ background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'8px 14px', marginBottom:14, fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>}

      {/* Tabs */}
      <SegmentedTabs
        tabs={[{key:'bookings',label:'預約管理'},...(isAdmin?[{key:'history',label:'📁 歷史名冊'},{key:'settings',label:'⚙ 課程設定'}]:[])]}
        value={tab}
        onChange={k=>{ setTab(k); if(k==='settings') loadSettings(); if(k==='history') loadHistory(); }}
        style={{ marginBottom:16 }} />

      {/* ── 預約管理 ── */}
      {tab==='bookings' && (
        <div>
          {/* 篩選 */}
          <div style={{ display:'flex', gap:10, marginBottom:16, flexWrap:'wrap', alignItems:'flex-end' }}>
            {isAdmin && <select value={gymFilter} onChange={e=>setGymFilter(e.target.value)} style={inp}>
              <option value="">全部館別</option>
              <option value="gym-hsinchu">新竹館</option>
              <option value="gym-shilin">士林館</option>
            </select>}
            <div><div style={{ fontSize:11, color:'#666', marginBottom:3 }}>起</div><input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} style={inp}/></div>
            <div><div style={{ fontSize:11, color:'#666', marginBottom:3 }}>迄</div><input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} style={inp}/></div>
            <button onClick={load} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>查詢</button>
          </div>
          {/* 統計 */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10, marginBottom:16 }}>
            {[{label:'總預約數',value:bookings.length,color:'#1a1a1a'},{label:'待確認',value:bookings.filter(b=>b.status==='pending').length,color:'#854F0B'},{label:'已確認',value:bookings.filter(b=>b.status==='confirmed').length,color:'#2D7D46'}].map(s=>(
              <div key={s.label} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'12px 14px', textAlign:'center' }}>
                <div style={{ fontSize:11, color:'#999', marginBottom:4 }}>{s.label}</div>
                <div style={{ fontSize:24, fontWeight:700, color:s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
          {loading && <div style={{ textAlign:'center', color:'#999', padding:40 }}>載入中...</div>}
          {!loading && bookings.length===0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>查無預約記錄</div>}
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {(() => {
              const _today = dayjs().format('YYYY-MM-DD');
              const isPast = (b) => (b.bookingDate || '') < _today;
              const renderBookingCard = (b) => {
              const sl = STATUS[b.status]||STATUS.pending;
              const isExpanded = expanded===b.id;
              return (
                <div key={b.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                  <div style={{ padding:14 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                      <div style={{ flex:1 }}>
                        <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:4 }}>
                          <span style={{ fontWeight:600, fontSize:14 }}>{b.contactName}</span>
                          <span style={{ fontSize:12, color:'#666' }}>{b.gymId==='gym-hsinchu'?'新竹館':'士林館'}</span>
                          <span style={{ fontSize:11, fontWeight:600, padding:'1px 8px', borderRadius:6, background:sl.bg, color:sl.color }}>{sl.label}</span>
                          {b.kind==='trial' && <span style={{ fontSize:11, fontWeight:600, padding:'1px 8px', borderRadius:6, background:'#F3EEF9', color:'#5B2D8B' }}>試上</span>}
                        </div>
                        {b.kind==='trial' && <div style={{ fontSize:12, color:'#5B2D8B', marginBottom:2 }}>🧗 {b.courseName}</div>}
                        <div style={{ fontSize:13, color:'#444' }}>{dateWD(b.bookingDate)} {b.bookingTime} · {b.numParticipants} 人 · NT${b.totalFee}</div>
                        <div style={{ fontSize:12, color:'#999', marginTop:3 }}>
                          {b.contactPhone}{b.bankLastFive&&` · 末五碼：${b.bankLastFive}`}{b.paymentDate&&` · 匯款日：${b.paymentDate}`}
                        </div>
                        {b.coachName && <div style={{ fontSize:12, color:'#2D7D46', marginTop:3 }}>👟 教練：{b.coachName}</div>}
                        {b.facebookName && <div style={{ fontSize:12, color:'#185FA5', marginTop:3 }}>📘 FB：{b.facebookName}</div>}
                        {b.notes && <div style={{ fontSize:12, color:'#854F0B', marginTop:3, textAlign:'left' }}>💬 會員備註：{b.notes}</div>}
                      </div>
                      <button onClick={()=>setExpanded(isExpanded?null:b.id)}
                        style={{ height:28, padding:'0 12px', borderRadius:6, background:'#FBF5F5', color:'#8B1A1A', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer', flexShrink:0 }}>
                        {isExpanded?'收起':'查看名單'}
                      </button>
                    </div>
                    <div style={{ display:'flex', gap:8, marginTop:10, flexWrap:'wrap', alignItems:'center' }}>
                      {b.status==='pending' && <span style={{ fontSize:11, color:'#854F0B' }}>待確認（於待辦總覽確認/取消）</span>}
                      {isAdmin && b.status!=='cancelled' && b.needsInsurance!==false && ctNeedsInsurance(b.courseType) && (
                        <button onClick={()=>downloadInsurance(b.id)} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>📋 保險名冊</button>
                      )}
                      {b.status!=='cancelled' && b.needsInsurance!==false && ctNeedsInsurance(b.courseType) && (
                        <button disabled={sendingId===b.id} onClick={()=>sendInsurance(b)} title={b.lastInsuranceSentAt ? '可再發送一次' : undefined}
                          style={{ height:28, padding:'0 12px', borderRadius:6, background:sendingId===b.id?'#9CB9A6':'#2D7D46', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                          {sendingId===b.id ? '寄送中…' : b.lastInsuranceSentAt?._seconds ? `📧 ${dayjs(b.lastInsuranceSentAt._seconds*1000).format('MM/DD')} 已寄保險` : '📧 寄送保險'}
                        </button>
                      )}
                      {b.status!=='cancelled' && b.needsInsurance!==false && ctNeedsInsurance(b.courseType) && (
                        <button onClick={()=>setInsDocsFor(b)} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:12, cursor:'pointer' }}>🛡️ 要保文件</button>
                      )}
                      {b.status!=='cancelled' && b.needsInsurance!==false && ctNeedsInsurance(b.courseType) && (
                        <select value={b.insuranceFormStatus ?? 0} onChange={e=>updateInsuranceFormStatus(b, Number(e.target.value))}
                          style={{ height:28, padding:'0 6px', borderRadius:6, border:'0.5px solid #CCC', fontSize:12, color:'#333', background:'#fff', cursor:'pointer' }}>
                          <option value={0}>待收要保書</option>
                          <option value={1}>已有要保書</option>
                          <option value={2}>無需保險</option>
                        </select>
                      )}
                      {b.status!=='cancelled' && (b.needsInsurance===false || !ctNeedsInsurance(b.courseType)) && <span style={{ fontSize:11, color:'#999' }}>{b.kind==='trial'?'試上免保險':'此課程免保險'}</span>}
                      {b.status==='confirmed' && (
                        <button disabled={issuingId===b.id} onClick={()=>issueTickets(b)}
                          title={b.ticketsIssued>0 ? '已發放；如有增加參加者可再按補發' : ''}
                          style={{ height:28, padding:'0 12px', borderRadius:6,
                            background: b.ticketsIssued>0 ? '#fff' : (issuingId===b.id?'#C9A24A':'#854F0B'),
                            color: b.ticketsIssued>0 ? '#2D7D46' : '#fff',
                            border: b.ticketsIssued>0 ? '0.5px solid #2D7D46' : 'none', fontSize:12, cursor:'pointer' }}>
                          {issuingId===b.id ? '發放中…' : (b.ticketsIssued>0 ? `✅ 已發放入場券（${b.ticketsIssued} 張）` : '🎟️ 發放入場券')}
                        </button>
                      )}
                      {b.status!=='cancelled' && (
                        <button onClick={()=>openEditParticipants(b)} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #8B1A1A', color:'#8B1A1A', fontSize:12, cursor:'pointer' }}>✏️ 編輯資訊</button>
                      )}
                      {/* 週課試上（kind:'trial'）本就綁在既有週課場次上，教練已由該課程排定——後端
                          /confirm 對 kind==='trial' 走專屬分支、完全不讀取也不儲存 coachName/coachId
                          （見 experienceBookings.js 532 行起），此按鈕對試上是無效死路（填了也不會存、
                          畫面上還被前端擋著一定要填），故排除試上，只給一般體驗預約用 */}
                      {b.status==='confirmed' && b.kind!=='trial' && (
                        <button onClick={()=>openCoach(b)} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:12, cursor:'pointer' }}>{b.coachName?'👟 改教練':'👟 指定教練'}</button>
                      )}
                      {isAdmin && b.status!=='cancelled' && Number(b.totalFee) > 0 && (
                        <button onClick={()=>setPayCorrId(b.id)} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#8B1A1A', fontSize:12, cursor:'pointer' }}>💳 更正收款</button>
                      )}
                      {b.status==='confirmed' && canInvoice && (() => {
                        const defaultAmount = resolveExperienceInvoiceAmount(b);
                        if (defaultAmount <= 0) return null;
                        // 後端 checkInvoiceIssuanceTiming 對 experience 擋「須等活動當天」（2026-08-12 定案）——
                        // 原本按鈕不看日期、按下去才被後端擋，容易讓人以為壞掉；改成提前到期日之前直接顯示
                        // 提示文字，不顯示可點按鈕（已開立過的仍要能看到號碼/作廢，不受此限制）。
                        const notYet = b.bookingDate && dayjs().format('YYYY-MM-DD') < b.bookingDate && !b.invoiceNo;
                        return notYet ? (
                          <span style={{ fontSize:11, color:'#bbb' }}>須活動當天（{b.bookingDate}）起可開立發票</span>
                        ) : (
                          <InvoiceButtonView invoiceNo={b.invoiceNo} style={{ height:28 }} onClick={()=>setInvoiceTarget(b)} />
                        );
                      })()}
                      {b.status==='confirmed' && (
                        <button onClick={()=>{ setCancelBooking(b); setCancelReason(''); }} style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:12, cursor:'pointer' }}>🗑 取消預約</button>
                      )}
                      <button onClick={()=>setNoteBooking({ b, text: b.staffNote||'' })}
                        style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#854F0B', fontSize:12, cursor:'pointer' }}>📝 備註</button>
                    </div>
                    {b.staffNote && (
                      <div style={{ fontSize:12, color:'#854F0B', background:'#FAEEDA', borderRadius:8, padding:'6px 10px', marginTop:8, textAlign:'left' }}>
                        📝 {b.staffNote}<span style={{ color:'#B08A4F', marginLeft:6 }}>（員工備註，會員看不到）</span>
                      </div>
                    )}
                    {b.status==='cancelled' && b.refundRequested && (
                      <div style={{ fontSize:12, color: b.refundStatus==='done' ? '#2D7D46' : '#A32D2D', background: b.refundStatus==='done' ? '#EAF7EE' : '#FCEBEB', border: `0.5px solid ${b.refundStatus==='done' ? '#B9E0C4' : '#EEC1C1'}`, borderRadius:8, padding:'8px 10px', marginTop:8, textAlign:'left', lineHeight:1.7 }}>
                        {b.refundStatus==='done' ? (
                          <>✓ <strong>已退款 NT${(b.finalRefund??b.refundAmount??0).toLocaleString()}</strong>
                            {b.refundSentDate && <> · {b.refundSentDate}</>}
                            {b.refundSentLastFive && <> · 帳號後五碼 {b.refundSentLastFive}</>}
                          </>
                        ) : (
                          <>
                            💰 <strong>會員取消・待退款 NT${(b.refundAmount||0).toLocaleString()}</strong>（已繳 NT${(b.totalFee||0).toLocaleString()} − 手續費 NT${(b.refundHandlingFee||0).toLocaleString()}）
                            {b.cancelledAt?._seconds && <> · 申請日期 {dayjs(b.cancelledAt._seconds*1000).format('YYYY-MM-DD')}</>}
                            <br/>
                            {b.refundViaOnline ? '線上付款：處理退費時系統會原路退回（街口需手動）' : <>退款帳號：{b.refundBankCode}-{b.refundAccount}{b.refundAccountName?`（${b.refundAccountName}）`:''}</>}
                            {canInvoice && <button onClick={()=>openRefund(b)} style={{ marginLeft:10, height:24, padding:'0 10px', borderRadius:6, background:'#A32D2D', border:'none', color:'#fff', fontSize:11, cursor:'pointer' }}>處理退費</button>}
                          </>
                        )}
                      </div>
                    )}
                    {/* 教練費／發票金額：管理員可改可存；櫃檯（值班/站台）唯讀可見 */}
                    {!isAdmin && b.status==='confirmed' && b.kind!=='trial' && (
                      <div style={{ display:'flex', gap:14, marginTop:10, flexWrap:'wrap', background:'#FBF8F2', border:'0.5px solid #EBDDC2', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#8a6d3b' }}>
                        <span>教練費 <strong>NT${financeVal(b,'coachFee') || 0}</strong>{b.coachFee==null && <span style={{ fontSize:10, color:'#b09a6a' }}>（預設）</span>}</span>
                        <span>發票金額 <strong>NT${financeVal(b,'invoiceAmount') || 0}</strong>{b.invoiceAmount==null && <span style={{ fontSize:10, color:'#b09a6a' }}>（預設）</span>}</span>
                      </div>
                    )}
                    {isAdmin && b.status==='confirmed' && b.kind!=='trial' && (
                      <div style={{ display:'flex', gap:10, alignItems:'flex-end', marginTop:10, flexWrap:'wrap', background:'#FBF8F2', border:'0.5px solid #EBDDC2', borderRadius:8, padding:'8px 12px' }}>
                        <div>
                          <div style={{ fontSize:10, color:'#8a6d3b', marginBottom:3 }}>教練費（依人數預填）</div>
                          <input type="number" min="0" value={financeVal(b,'coachFee')}
                            onChange={e=>setFinanceEdit(fe=>({ ...fe, [b.id]: { ...fe[b.id], coachFee: e.target.value } }))}
                            style={{ width:100, height:30, borderRadius:6, border:'0.5px solid #E0D2B4', padding:'0 8px', fontSize:12, background:'#fff', color:'#1a1a1a', outline:'none', boxSizing:'border-box' }}/>
                        </div>
                        <div>
                          <div style={{ fontSize:10, color:'#8a6d3b', marginBottom:3 }}>發票金額（總額−{b.numParticipants||0}×175）</div>
                          <input type="number" min="0" value={financeVal(b,'invoiceAmount')}
                            onChange={e=>setFinanceEdit(fe=>({ ...fe, [b.id]: { ...fe[b.id], invoiceAmount: e.target.value } }))}
                            style={{ width:100, height:30, borderRadius:6, border:'0.5px solid #E0D2B4', padding:'0 8px', fontSize:12, background:'#fff', color:'#1a1a1a', outline:'none', boxSizing:'border-box' }}/>
                        </div>
                        <button disabled={savingFinanceId===b.id} onClick={()=>saveFinance(b)}
                          style={{ height:30, padding:'0 14px', borderRadius:6, background: b.coachFee!=null||b.invoiceAmount!=null ? '#fff' : '#8a6d3b', color: b.coachFee!=null||b.invoiceAmount!=null ? '#8a6d3b' : '#fff', border:'0.5px solid #8a6d3b', fontSize:12, cursor:'pointer' }}>
                          {savingFinanceId===b.id ? '儲存中…' : (b.coachFee!=null||b.invoiceAmount!=null ? '✓ 已存・更新' : '儲存')}
                        </button>
                      </div>
                    )}
                  </div>
                  {isExpanded && (
                    <div style={{ borderTop:'0.5px solid #F5EFEF', background:'#FBF5F5', padding:'12px 14px' }}>
                      <div style={{ fontSize:12, fontWeight:600, marginBottom:10, color:'#666' }}>參加者名單（保險資料）</div>
                      <div style={{ background:'#fff', borderRadius:10, overflow:'hidden', border:'0.5px solid #E8D5D5' }}>
                        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                          <thead><tr style={{ background:'#FBF5F5' }}>
                            {['序','姓名','身分證字號','生日（民國）','國籍','領券'].map(h=>(
                              <th key={h} style={{ padding:'8px 10px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #E8D5D5' }}>{h}</th>
                            ))}
                          </tr></thead>
                          <tbody>
                            {(() => {
                              const tks = ticketsByBooking[b.id] || [];
                              const tkByName = {}; tks.forEach(t => { const n = String(t.participantName||'').trim(); if (n) tkByName[n] = t; });
                              const tkStatus = (t) => !t ? { label:'—', color:'#bbb' }
                                : t.status === 'used' ? { label:'✅ 已入場', color:'#2D7D46' }
                                : t.pendingAssign ? { label:'待指派', color:'#A32D2D' }
                                : t.memberId ? { label:`✅ 已領券${t.memberName?`（${t.memberName}）`:''}`, color:'#2D7D46' }
                                : { label:'—', color:'#bbb' };
                              return (b.participants||[]).map((p,i)=>{
                                const st = tkStatus(tkByName[String(p.name||'').trim()]);
                                return (
                              <tr key={i} style={{ borderBottom:'0.5px solid #F5EFEF' }}>
                                <td style={{ padding:'8px 10px', color:'#999' }}>{i+1}</td>
                                <td style={{ padding:'8px 10px', fontWeight:500 }}>{p.name}</td>
                                <td style={{ padding:'8px 10px', fontFamily:'monospace' }}>{p.idNumber}</td>
                                <td style={{ padding:'8px 10px' }}>{p.birthday}</td>
                                <td style={{ padding:'8px 10px' }}>{p.nationality||'台灣'}</td>
                                <td style={{ padding:'8px 10px', color:st.color, fontWeight:600 }}>{st.label}</td>
                              </tr>
                              );});
                            })()}
                          </tbody>
                        </table>
                      </div>
                      {b.notes && <div style={{ fontSize:12, color:'#666', marginTop:8 }}>備註：{b.notes}</div>}
                      {/* 單日券指派狀況（姓名+生日自動比對；待指派可體驗當天指定發送） */}
                      {(ticketsByBooking[b.id] || []).length > 0 && (
                        <div style={{ marginTop:14 }}>
                          <div style={{ fontSize:12, fontWeight:600, marginBottom:8, color:'#666' }}>單日券指派（依姓名＋生日自動比對；比對不到者「待指派」，體驗當天可指定發送、或該參加者日後註冊自動認領）</div>
                          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                            {(ticketsByBooking[b.id] || []).map(t => (
                              <div key={t.id} style={{ background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:8, padding:'8px 10px', fontSize:12 }}>
                                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                  <span style={{ fontWeight:500 }}>{t.participantName || '(未命名)'}{t.participantBirthday ? <span style={{ color:'#999', fontWeight:400 }}> · {t.participantBirthday}</span> : ''}</span>
                                  {t.pendingAssign
                                    ? <span style={{ color:'#A32D2D', fontWeight:600 }}>待指派</span>
                                    : <span style={{ color:'#2D7D46' }}>✅ {t.memberName}</span>}
                                </div>
                                {t.pendingAssign && (b.bookingDate === dayjs().format('YYYY-MM-DD') ? (
                                  <div style={{ marginTop:6, position:'relative' }}>
                                    <input value={assignQ[t.id] || ''} onChange={e => searchAssign(t.id, e.target.value)}
                                      placeholder="搜尋會員（姓名／電話）指定發送…" disabled={assigningTid === t.id}
                                      style={{ width:'100%', height:32, borderRadius:6, border:'0.5px solid #E0D2B4', padding:'0 8px', fontSize:12, boxSizing:'border-box', background:'#fff', color:'#1a1a1a', outline:'none' }} />
                                    {(assignRes[t.id] || []).length > 0 && (
                                      <div style={{ position:'absolute', top:34, left:0, right:0, zIndex:5, background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:8, overflow:'hidden', boxShadow:'0 4px 12px rgba(0,0,0,0.12)' }}>
                                        {(assignRes[t.id] || []).map(m => (
                                          <div key={m.id} onClick={() => doAssign(b.id, t.id, m)}
                                            style={{ padding:'8px 10px', cursor:'pointer', borderBottom:'0.5px solid #F5EFEF' }}>
                                            {m.name} <span style={{ color:'#999' }}>{m.phone}{m.birthday ? ` · ${m.birthday}` : ''}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ marginTop:4, fontSize:11, color:'#999' }}>體驗當天（{b.bookingDate}）可於此指定發送</div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
              };
              const current = bookings.filter(b => !isPast(b));
              const past = bookings.filter(isPast);
              return (<>
                {current.map(renderBookingCard)}
                {past.length > 0 && (
                  <div>
                    <button onClick={() => setShowPast(v => !v)}
                      style={{ width:'100%', height:38, borderRadius:10, background:'#F5F1F1', border:'0.5px solid #E8D5D5', color:'#666', fontSize:13, cursor:'pointer' }}>
                      已完成（過期）（{past.length}）{showPast ? ' ▲ 收合' : ' ▼ 展開'}
                    </button>
                    {showPast && (
                      <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:10, opacity:.85 }}>
                        {past.sort((a,b) => (b.bookingDate||'').localeCompare(a.bookingDate||'')).map(renderBookingCard)}
                      </div>
                    )}
                  </div>
                )}
              </>);
            })()}
          </div>
        </div>
      )}

      {/* ── 歷史名冊（分館） ── */}
      {tab==='history' && (
        <div>
          <div style={{ display:'flex', gap:10, marginBottom:16, alignItems:'center', flexWrap:'wrap' }}>
            {isAdmin && <select value={gymFilter} onChange={e=>{ setGymFilter(e.target.value); loadHistory(e.target.value); }} style={inp}>
              <option value="">全部館別</option><option value="gym-hsinchu">新竹館</option><option value="gym-shilin">士林館</option>
            </select>}
            <button onClick={()=>loadHistory()} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>重新整理</button>
            <span style={{ fontSize:12, color:'#999' }}>已寄送的保險名冊紀錄，可重新下載</span>
          </div>
          {history===null && <div style={{ textAlign:'center', color:'#999', padding:40 }}>載入中...</div>}
          {history!==null && history.length===0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>尚無已寄送的保險名冊</div>}
          {history!==null && history.length>0 && (
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {history.map(h=>{
                const ts = h.createdAt?._seconds ? dayjs(h.createdAt._seconds*1000).format('YYYY-MM-DD HH:mm') : '';
                return (
                  <div key={h.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'12px 14px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:10 }}>
                    <div style={{ minWidth:0 }}>
                      <div style={{ fontSize:13, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis' }}>{h.title}</div>
                      <div style={{ fontSize:11, color:'#999', marginTop:3 }}>
                        {h.gymId==='gym-hsinchu'?'新竹館':h.gymId==='gym-shilin'?'士林館':''} · 收件人 {h.recipient||'—'} · 寄送 {ts}{h.skipped?' · ⚠ 未實際寄出':''}
                      </div>
                    </div>
                    {h.fileUrl
                      ? <a href={h.fileUrl} target="_blank" rel="noreferrer" style={{ height:30, padding:'0 12px', borderRadius:7, background:'#185FA5', color:'#fff', fontSize:12, textDecoration:'none', display:'inline-flex', alignItems:'center', flexShrink:0 }}>⬇ 下載</a>
                      : <span style={{ fontSize:11, color:'#bbb', flexShrink:0 }}>無檔案</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── 課程設定 ── */}
      {tab==='settings' && isAdmin && (
        <div>
          {!settings && <div style={{ textAlign:'center', color:'#999', padding:40 }}>載入中...</div>}
          {settings && (
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              {/* 課程說明 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:12 }}>📋 課程說明文字</div>
                <div style={{ marginBottom:10 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>課程說明（會員端顯示）</label>
                  <textarea rows={3} value={settings.description||''} onChange={e=>{ setSettingsDirty(true); setSettings(s=>({...s,description:e.target.value})); }}
                    style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'vertical', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
                <div style={{ marginBottom:10 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>注意事項</label>
                  <textarea rows={2} value={settings.notice||''} onChange={e=>{ setSettingsDirty(true); setSettings(s=>({...s,notice:e.target.value})); }}
                    style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'vertical', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <label style={{ fontSize:12, color:'#666' }}>付款期限</label>
                  <input type="number" min={1} max={14} value={settings.paymentDeadlineDays||3} onChange={e=>setSettings(s=>({...s,paymentDeadlineDays:Number(e.target.value)}))}
                    style={{ ...inp, width:60 }}/>
                  <span style={{ fontSize:12, color:'#666' }}>日內完成匯款</span>
                </div>
              </div>
              {/* 匯款帳號 - 兩館分開 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:14 }}>🏦 匯款帳號</div>
                {[{key:'hsinchu',label:'新竹館'},{key:'shilin',label:'士林館'}].map(gym=>(
                  <div key={gym.key} style={{ marginBottom:16 }}>
                    <div style={{ fontSize:13, fontWeight:600, color:'#8B1A1A', marginBottom:8 }}>{gym.label}</div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                      {[{label:'銀行名稱',field:'bankName'},{label:'分行',field:'branch'},{label:'帳號',field:'account'},{label:'戶名',field:'accountName'}].map(({label,field})=>(
                        <div key={field}>
                          <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>{label}</label>
                          <input value={settings.bankInfo?.[gym.key]?.[field]||''} onChange={e=>setSettings(s=>({...s,bankInfo:{...s.bankInfo,[gym.key]:{...(s.bankInfo?.[gym.key]||{}),[field]:e.target.value}}}))} style={tinp}/>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {/* 課程類型 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:12 }}>🧗 課程類型與費率</div>
                {(settings.courseTypes||[]).map((ct,ctIdx)=>(
                  <div key={ct.id} style={{ background:'#FBF5F5', borderRadius:10, padding:14, marginBottom:12, border:'0.5px solid #E8D5D5' }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                        <span style={{ fontWeight:600, fontSize:13, color:'#8B1A1A' }}>{ct.id}</span>
                        <SimulateRegistrationButton type="experience" targetId={ct.id} />
                      </div>
                      <div style={{ display:'flex', gap:14, alignItems:'center' }}>
                        <label style={{ display:'flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:12 }}>
                          <input type="checkbox" checked={ct.active!==false} onChange={e=>updateCT(ctIdx,'active',e.target.checked)} style={{ accentColor:'#8B1A1A' }}/>開放報名
                        </label>
                        <label style={{ display:'flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:12, color:ct.needsInsurance!==false?'#185FA5':'#999' }}>
                          <input type="checkbox" checked={ct.needsInsurance!==false} onChange={e=>updateCT(ctIdx,'needsInsurance',e.target.checked)} style={{ accentColor:'#185FA5' }}/>需保險
                        </label>
                      </div>
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:10 }}>
                      <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>課程名稱</label><input value={ct.label||''} onChange={e=>updateCT(ctIdx,'label',e.target.value)} style={tinp}/></div>
                      <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:3 }}>時數說明</label><input value={ct.durationNote||''} onChange={e=>updateCT(ctIdx,'durationNote',e.target.value)} style={tinp}/></div>
                    </div>
                    {ct.pricingType==='fixed' ? (
                      <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                        <label style={{ fontSize:12, color:'#666' }}>費用</label>
                        <input type="number" value={ct.price||0} onChange={e=>updateCT(ctIdx,'price',Number(e.target.value))} style={{ ...tinp, width:100 }}/>
                        <span style={{ fontSize:12, color:'#666' }}>元/人</span>
                      </div>
                    ) : (
                      <div>
                        <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>階梯費率（人數→單價）</label>
                        {(ct.tiers||[]).map((tier,tIdx)=>(
                          <div key={tIdx} style={{ display:'flex', gap:8, alignItems:'center', marginBottom:6, fontSize:12 }}>
                            <span style={{ color:'#999', minWidth:20 }}>{tier.min}~</span>
                            <input type="number" value={tier.max} onChange={e=>updateTier(ctIdx,tIdx,'max',e.target.value)} style={{ ...tinp, width:50, height:30 }}/>
                            <span style={{ color:'#666' }}>人：</span>
                            <input type="number" value={tier.price} onChange={e=>updateTier(ctIdx,tIdx,'price',e.target.value)} style={{ ...tinp, width:70, height:30 }}/>
                            <span style={{ color:'#666' }}>元/人</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {/* 取消退款手續費 */}
              <div style={{ marginBottom:20 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:8 }}>💰 會員取消退款手續費（NT$）</div>
                <input type="number" value={settings.refundHandlingFee ?? 100}
                  onChange={e=>{ setSettingsDirty(true); setSettings(s=>({ ...s, refundHandlingFee: Math.max(0, Number(e.target.value)||0) })); }}
                  style={{ width:160, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, boxSizing:'border-box' }}/>
                <div style={{ fontSize:11, color:'#999', marginTop:4 }}>會員自行取消已繳費的體驗/試上時，退款＝已繳金額−此手續費（預設 100）。</div>
              </div>
              {/* 保險名冊寄送設定 */}
              <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ fontSize:14, fontWeight:600, marginBottom:12 }}>📧 保險名冊寄送設定</div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>收件人 Email（全館共用）</label>
                  <input value={settings.insuranceRecipientEmail||''} onChange={e=>{ setSettingsDirty(true); setSettings(s=>({...s,insuranceRecipientEmail:e.target.value})); }}
                    placeholder="insurance@example.com" style={tinp}/>
                </div>
                <div style={{ marginBottom:12 }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>副本收件人（CC，選填；多個以逗號分隔）</label>
                  <input value={settings.insuranceCcEmails||''} onChange={e=>{ setSettingsDirty(true); setSettings(s=>({...s,insuranceCcEmails:e.target.value})); }}
                    placeholder="a@example.com, b@example.com" style={tinp}/>
                </div>
                <div>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>信件內容公版</label>
                  <textarea rows={3} value={settings.insuranceEmailTemplate||''} onChange={e=>{ setSettingsDirty(true); setSettings(s=>({...s,insuranceEmailTemplate:e.target.value})); }}
                    placeholder="{title}"
                    style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, resize:'vertical', outline:'none', boxSizing:'border-box', background:'#FBF5F5', color:'#1a1a1a' }}/>
                  <div style={{ fontSize:11, color:'#999', marginTop:5, lineHeight:1.6 }}>
                    可用佔位符：{'{title}'}（完整標題）、{'{gym}'}（館別）、{'{date}'}（日期）、{'{name}'}（首位姓名）、{'{count}'}（人數）。留空＝同標題。<br/>
                    標題固定格式：紅石攀岩XX館XXXX年XX月XX日XXX等X人保險名冊
                  </div>
                </div>
              </div>
              <SaveButton onSave={saveSettings} isDirty={settingsDirty} label='✓ 儲存設定' fullWidth />
            </div>
          )}
        </div>
      )}

      {/* 編輯參加者 Modal */}
      {editBooking && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:560, maxHeight:'88vh', overflowY:'auto' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <div style={{ fontSize:16, fontWeight:600 }}>✏️ 編輯預約</div>
              <span onClick={()=>setEditBooking(null)} style={{ cursor:'pointer', color:'#999', fontSize:18 }}>×</span>
            </div>
            <div style={{ fontSize:12, color:'#999', marginBottom:14 }}>{editBooking.contactName} · 目前 {editParts.length} 人。已發券者：加人補發、減人作廢一張未用票。</div>
            {/* 課程日期/時段 */}
            <div style={{ background:'#F5F8FB', borderRadius:10, padding:12, marginBottom:12, border:'0.5px solid #D6E2EE' }}>
              <div style={{ fontSize:12, fontWeight:600, color:'#185FA5', marginBottom:8 }}>課程日期／時段</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                <div><label style={{ fontSize:11, color:'#666' }}>日期 *</label><input type="date" value={editDate} onChange={e=>setEditDate(e.target.value)} style={tinp}/></div>
                <div><label style={{ fontSize:11, color:'#666' }}>開始時間</label><input type="time" value={editStart} onChange={e=>setEditStart(e.target.value)} style={tinp}/></div>
                <div><label style={{ fontSize:11, color:'#666' }}>結束時間</label><input type="time" value={editEnd} onChange={e=>setEditEnd(e.target.value)} style={tinp}/></div>
              </div>
              <div style={{ fontSize:10, color:'#999', marginTop:6 }}>改日期/時段會連動更新課程場次、教練排班與已發入場券效期。</div>
            </div>
            <div style={{ fontSize:12, fontWeight:600, color:'#666', marginBottom:8 }}>參加者</div>
            <ParticipantsImport http={client} plain onImport={(list) => { const r = mergeImported(editParts, list); setEditParts(r.list); return r.cut; }} />
            {editParts.map((p,i)=>(
              <div key={i} style={{ background:'#FBF5F5', borderRadius:10, padding:12, marginBottom:10, border:'0.5px solid #E8D5D5' }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                  <div style={{ fontSize:12, fontWeight:600, color:'#8B1A1A' }}>第 {i+1} 位</div>
                  {editParts.length>1 && <button onClick={()=>rmPart(i)} style={{ width:24, height:24, borderRadius:6, background:'#FCEBEB', color:'#A32D2D', border:'none', fontSize:14, cursor:'pointer', lineHeight:1 }}>✕</button>}
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                  <div style={{ gridColumn:'1/-1' }}>
                    <label style={{ fontSize:11, color:'#666' }}>
                      姓名 * {editBooking.needsInsurance!==false && ctNeedsInsurance(editBooking.courseType) && <span style={{ color:'#A32D2D', fontWeight:600 }}>（投保用，須填寫真實姓名，不可用暱稱代替）</span>}
                    </label>
                    <input value={p.name||''} onChange={e=>updPart(i,'name',e.target.value)} style={tinp}/>
                  </div>
                  <div style={{ gridColumn:'1/-1' }}><label style={{ fontSize:11, color:'#666' }}>身分證/居留證號</label><input value={p.idNumber||''} onChange={e=>updPart(i,'idNumber',e.target.value)} style={{ ...tinp, fontFamily:'monospace' }}/></div>
                  <div><label style={{ fontSize:11, color:'#666' }}>生日（西元或民國皆可）</label><input value={p.birthday||''} onChange={e=>updPart(i,'birthday',e.target.value)} placeholder="2003-01-10 或 920110" maxLength={10} style={{ ...tinp, fontFamily:'monospace' }}/></div>
                  <div><label style={{ fontSize:11, color:'#666' }}>國籍</label><input value={p.nationality||''} onChange={e=>updPart(i,'nationality',e.target.value)} style={tinp}/></div>
                </div>
              </div>
            ))}
            <button onClick={addPart} style={{ width:'100%', height:36, borderRadius:8, background:'#fff', border:'1px dashed #8B1A1A', color:'#8B1A1A', fontSize:13, cursor:'pointer', marginBottom:14 }}>+ 新增參加者</button>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setEditBooking(null)} disabled={savingParts} style={{ flex:1, height:44, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
              <button onClick={saveParticipants} disabled={savingParts} style={{ flex:2, height:44, borderRadius:10, background:savingParts?'#C0B8B8':'#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{savingParts?'儲存中…':'儲存（連動票券）'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 開立發票（共用元件，與課程/比賽/入場/POS/租借同一套；依開關自動切換真列印／手動記帳版） */}
      {insDocsFor && <InsuranceDocsModal booking={insDocsFor} isAdmin={isAdmin} canGenerate={canGenerateInsDoc} onClose={()=>setInsDocsFor(null)} />}
      {payCorrId && <PaymentCorrectionModal kind="experience" id={payCorrId} onClose={()=>setPayCorrId(null)} onDone={()=>{ load(); }} />}
      {invoiceTarget && (() => {
        const b = invoiceTarget;
        const n = Number(b.numParticipants) || 0;
        const defaultAmount = resolveExperienceInvoiceAmount(b);
        return (
          <InvoiceIssuer
            gymId={b.gymId}
            sourceType="experience"
            refId={b.id}
            memberId={b.memberId}
            memberName={b.memberName || b.contactName}
            paymentMethod={b.paymentMethod}
            title={b.memberName || b.contactName || ''}
            subtitle={b.kind==='trial' ? `課程試上・${b.courseName||''}` : `${b.bookingDate} ${b.bookingTime}・${n} 人`}
            feeInfo={`總費用 NT$${b.totalFee||0}` + (b.kind!=='trial' ? `　發票金額 NT$${defaultAmount}（已扣保費代收）` : '')}
            defaultItemName={b.kind==='trial' ? '課程試上費' : '體驗課程費用'}
            defaultAmount={defaultAmount}
            onClose={closeInvoiceTarget}
            listInvoices={() => client.get(`/experience-bookings/${b.id}/invoices`).then(r => r.data.invoices || [])}
            createInvoice={(payload) => client.post(`/experience-bookings/${b.id}/invoices`, payload).then(r => r.data.invoice)}
            voidInvoiceFn={(id) => client.post(`/experience-bookings/invoices/${id}/void`)}
          />
        );
      })()}

      {/* 指定 / 改教練 Modal */}
      {coachBooking && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:420 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <div style={{ fontSize:16, fontWeight:600 }}>👟 {coachBooking.coachName?'改教練':'指定教練'}</div>
              <span onClick={()=>setCoachBooking(null)} style={{ cursor:'pointer', color:'#999', fontSize:18 }}>×</span>
            </div>
            <div style={{ fontSize:12, color:'#999', marginBottom:14 }}>{coachBooking.contactName} · {dateWD(coachBooking.bookingDate)} {coachBooking.bookingTime} · {coachBooking.numParticipants} 人</div>
            <CoachSelect gymId={coachBooking.gymId} value={coachVal} onChange={setCoachVal} style={tinp} />
            <div style={{ fontSize:11, color:'#999', margin:'8px 0 12px' }}>
              指定後會建立體驗課程與該教練當日排班；改教練會同步更新課程並將排班換成新教練。
            </div>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>員工備註（選填，會員看不到）</label>
            <textarea value={coachStaffNote} onChange={e=>setCoachStaffNote(e.target.value)} rows={2} placeholder="核對備註、特殊狀況…"
              style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 10px', fontSize:13, boxSizing:'border-box', resize:'vertical', fontFamily:'inherit', marginBottom:14 }}/>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setCoachBooking(null)} disabled={savingCoach} style={{ flex:1, height:44, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
              <button onClick={saveCoach} disabled={savingCoach} style={{ flex:2, height:44, borderRadius:10, background:savingCoach?'#9CB9A6':'#2D7D46', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{savingCoach?'儲存中…':'儲存（排課／排班）'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 員工備註 Modal（會員看不到） */}
      {noteBooking && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:420, maxWidth:'92vw' }}>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:8 }}>📝 員工備註 — {noteBooking.b.contactName || noteBooking.b.memberName}</div>
            <div style={{ fontSize:12, color:'#854F0B', marginBottom:8 }}>此備註僅員工端可見，會員看不到。</div>
            <textarea value={noteBooking.text} onChange={e=>setNoteBooking(t=>({ ...t, text:e.target.value }))}
              rows={4} placeholder="如：現金已收、包場特殊需求、退款已匯…"
              style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'10px 12px', fontSize:13, boxSizing:'border-box', resize:'vertical', fontFamily:'inherit' }}/>
            <div style={{ display:'flex', gap:8, marginTop:14 }}>
              <button onClick={()=>setNoteBooking(null)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
              <button onClick={doSaveNote} disabled={noteSaving}
                style={{ flex:2, height:40, borderRadius:9, background:'#854F0B', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{noteSaving?'儲存中...':'儲存備註'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 取消預約 Modal */}
      {cancelBooking && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:420 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <div style={{ fontSize:16, fontWeight:600, color:'#A32D2D' }}>🗑 取消體驗預約</div>
              <span onClick={()=>setCancelBooking(null)} style={{ cursor:'pointer', color:'#999', fontSize:18 }}>×</span>
            </div>
            <div style={{ fontSize:12, color:'#999', marginBottom:14 }}>{cancelBooking.contactName} · {dateWD(cancelBooking.bookingDate)} {cancelBooking.bookingTime} · {cancelBooking.numParticipants} 人</div>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>取消原因</label>
            <input value={cancelReason} onChange={e=>setCancelReason(e.target.value)} placeholder="預設「館方取消」" style={tinp} />
            <div style={{ fontSize:11, color:'#999', margin:'8px 0 16px' }}>
              取消後將作廢未使用的體驗入場券；若已指定教練，會一併取消體驗課程並移除教練當日排班。
            </div>
            {cancelExistingInvoice && (
              <div style={{ background:'#FCEBEB', border:'1px solid #A32D2D33', borderRadius:8, padding:14, marginBottom:16 }}>
                <div style={{ fontSize:13, fontWeight:700, color:'#A32D2D', marginBottom:6 }}>⚠️ 務必取回原列印發票</div>
                <div style={{ fontSize:12, color:'#444', lineHeight:1.7 }}>
                  這筆預約已列印過發票，取消後系統會自動把它作廢（號碼不會重複使用），
                  但<strong>紙本仍在會員手上</strong>——請務必聯繫會員取回，避免流出已失效的發票。
                </div>
                <div style={{ marginTop:8, fontSize:16, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>{cancelExistingInvoice.invoiceNo}</div>
              </div>
            )}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setCancelBooking(null)} disabled={cancelling} style={{ flex:1, height:44, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>返回</button>
              <button onClick={doCancel} disabled={cancelling} style={{ flex:2, height:44, borderRadius:10, background:cancelling?'#C99':'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{cancelling?'取消中…':'確認取消預約'}</button>
            </div>
          </div>
        </div>
      )}

      {refundBooking && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:'100%', maxWidth:420 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <div style={{ fontSize:16, fontWeight:600, color:'#A32D2D' }}>💰 處理退費</div>
              <span onClick={()=>setRefundBooking(null)} style={{ cursor:'pointer', color:'#999', fontSize:18 }}>×</span>
            </div>
            <div style={{ fontSize:12, color:'#999', marginBottom:14 }}>{refundBooking.contactName} · {dateWD(refundBooking.bookingDate)} {refundBooking.bookingTime}</div>
            <div style={{ background:'#F0F6FB', border:'0.5px solid #C7DDF0', borderRadius:8, padding:12, marginBottom:16, fontSize:12.5 }}>
              <div style={{ fontWeight:600, color:'#185FA5', marginBottom:6 }}>📐 計算過程</div>
              <div style={{ color:'#444', lineHeight:1.8 }}>
                {refundBooking.cancelledAt?._seconds && <>申請日期：{dayjs(refundBooking.cancelledAt._seconds*1000).format('YYYY-MM-DD HH:mm')}<br/></>}
                已繳金額 NT${(refundBooking.totalFee||0).toLocaleString()} − 手續費 NT${(refundBooking.refundHandlingFee||0).toLocaleString()} ＝ 應退 NT${(refundBooking.refundAmount||0).toLocaleString()}<br/>
                {refundBooking.refundViaOnline ? '線上付款：確認後系統會原路退回（街口需手動）' : <>退款帳號：{refundBooking.refundBankCode}-{refundBooking.refundAccount}{refundBooking.refundAccountName?`（${refundBooking.refundAccountName}）`:''}</>}
              </div>
            </div>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>實際退款金額</label>
            <input type="number" value={refundAmount} onChange={e=>setRefundAmount(e.target.value)} style={{ ...tinp, marginBottom:12 }} />
            <div style={{ display:'flex', gap:10, marginBottom:16 }}>
              <div style={{ flex:1 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>退款日期</label>
                <input type="date" value={refundSentDate} onChange={e=>setRefundSentDate(e.target.value)} style={tinp} />
              </div>
              <div style={{ flex:1 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>退款帳號後五碼</label>
                <input value={refundSentLastFive} onChange={e=>setRefundSentLastFive(e.target.value)} maxLength={5} placeholder="選填" style={tinp} />
              </div>
            </div>
            {refundBooking.refundViaOnline && (
              <label style={{ display:'flex', alignItems:'flex-start', gap:8, fontSize:12, color:'#444', lineHeight:1.6, marginBottom:14, cursor:'pointer' }}>
                <input type="checkbox" checked={onlineRefundManual} onChange={e => setOnlineRefundManual(e.target.checked)} style={{ marginTop:3 }}/>
                <span>手動退款：已（或將）自行到金流商後台退款，系統只標記為已退款，不呼叫自動退款。（LINE Pay 自動退款失敗、或街口時勾選）</span>
              </label>
            )}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setRefundBooking(null)} disabled={refunding} style={{ flex:1, height:44, borderRadius:10, background:'#f5f5f5', border:'none', color:'#444', fontSize:14, cursor:'pointer' }}>返回</button>
              <button onClick={doRefund} disabled={refunding} style={{ flex:2, height:44, borderRadius:10, background:refunding?'#C99':'#2D7D46', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>{refunding?'處理中…':'確認退款完成'}</button>
            </div>
          </div>
        </div>
      )}
      {showLinkModal && (
        <div onClick={() => setShowLinkModal(false)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:400, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:16, padding:'24px 22px', width:380, maxWidth:'92vw', textAlign:'center', boxShadow:'0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ fontSize:16, fontWeight:700, color:'#8B1A1A' }}>🔗 免登入體驗預約連結</div>
            <div style={{ fontSize:12, color:'#999', marginTop:6, lineHeight:1.6 }}>非會員也能用此連結預約體驗課；<br/>可貼到 LINE、或讓客人掃下方 QR 直接進預約頁。</div>
            {linkQr && <img src={linkQr} alt="QR" style={{ width:200, height:200, margin:'16px auto 8px', display:'block', border:'1px solid #EEE', borderRadius:8 }} />}
            <div style={{ display:'flex', gap:8, alignItems:'stretch', marginTop:12 }}>
              <input readOnly value={PUBLIC_BOOK_URL} onFocus={e => e.target.select()}
                style={{ flex:1, height:40, borderRadius:8, border:'1px solid #E0D4D4', padding:'0 10px', fontSize:12, color:'#333', background:'#FBF7F7' }} />
              <button onClick={() => { if(navigator.clipboard?.writeText){ navigator.clipboard.writeText(PUBLIC_BOOK_URL).then(()=>showMsg('連結已複製'),()=>window.prompt('複製連結：',PUBLIC_BOOK_URL)); } else window.prompt('複製連結：',PUBLIC_BOOK_URL); }}
                style={{ height:40, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>複製</button>
            </div>
            <button onClick={() => setShowLinkModal(false)} style={{ marginTop:14, height:38, width:'100%', borderRadius:9, background:'#fff', color:'#666', border:'0.5px solid #E0D4D4', fontSize:13, cursor:'pointer' }}>關閉</button>
          </div>
        </div>
      )}
    </div>
  );
}
