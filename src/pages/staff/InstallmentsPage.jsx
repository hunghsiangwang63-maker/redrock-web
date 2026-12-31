import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getInstallmentPaymentInfo, createInstallmentPlan, markInstallmentPaid, markInstallmentPaidInFull, getAllInstallments, runOverdueCheck, sendInstallmentReminders } from '../../api/installments';
import { searchMembers } from '../../api/members';
import { useAuth } from '../../store/authStore';
import dayjs from 'dayjs';
import { useEnabledPayments, filterPayments } from '../../utils/paymentMethods';

const Tag = ({ type='ok', children }) => {
  const s = { ok:{bg:'#E6F4EB',color:'#2D7D46'}, red:{bg:'#FCEBEB',color:'#A32D2D'}, warn:{bg:'#FAEEDA',color:'#854F0B'}, blue:{bg:'#E6F1FB',color:'#185FA5'}, gray:{bg:'#F0EDED',color:'#666'} };
  const st = s[type]||s.ok;
  return <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:st.bg, color:st.color }}>{children}</span>;
};

const Modal = ({ title, onClose, children, width=520 }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
    <div style={{ background:'#fff', borderRadius:16, padding:24, width, maxWidth:'95vw', maxHeight:'90vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:16, fontWeight:600 }}>{title}</div>
        <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

const PAY_METHODS = [
  { key:'cash', label:'現金' },
  { key:'transfer', label:'轉帳' },
  { key:'linepay', label:'Line Pay' },
  { key:'jkopay', label:'街口支付' },
  { key:'taiwanpay', label:'台灣Pay' },
];

const STATUS_LABEL = {
  active:    { type:'blue', label:'進行中' },
  overdue:   { type:'red',  label:'有逾期' },
  completed: { type:'ok',   label:'已結清' },
};

export default function InstallmentsPage({ embedded = false }) {
  const enabledPay = useEnabledPayments();
  const { staff } = useAuth();
  const [plans, setPlans] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [msgType, setMsgType] = useState('ok');

  const [showCreate, setShowCreate] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [selectedMember, setSelectedMember] = useState(null);
  const [planForm, setPlanForm] = useState({ relatedType:'course', itemName:'', relatedId:'', gymId: staff?.gymId || '', recognitionDate:'', firstPaymentMethod:'cash' });
  const [gyms, setGyms] = useState([]);
  useEffect(() => { import('../../api/gyms').then(m => m.getGyms()).then(r => setGyms(r.data.gyms || [])).catch(() => {}); }, []);
  const [installmentRows, setInstallmentRows] = useState([
    { amount:'', dueDate: dayjs().add(7,'day').format('YYYY-MM-DD') },
    { amount:'', dueDate: dayjs().add(37,'day').format('YYYY-MM-DD') },
  ]);
  const [creating, setCreating] = useState(false);

  // 點已繳期別 → 顯示該期付款資訊（含轉帳單／線上付款佐證，點開才查）
  const [detail, setDetail] = useState(null);       // { plan, inst }
  const [detailInfo, setDetailInfo] = useState(null); // null=載入中 | {transfers,payments} | {error}
  const openDetail = (plan, inst) => {
    setDetail({ plan, inst }); setDetailInfo(null);
    getInstallmentPaymentInfo(plan.id).then(r => setDetailInfo(r.data)).catch(() => setDetailInfo({ error: true }));
  };

  const [payingPlan, setPayingPlan] = useState(null);
  const [payingSeq, setPayingSeq] = useState(null);
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);

  // 整筆標記已一次繳清（實際上非依原分期時間分次繳，管理員直接登記結清）
  const [fullPayPlan, setFullPayPlan] = useState(null);
  const [fullPayMethod, setFullPayMethod] = useState('cash');
  const [fullPayNote, setFullPayNote] = useState('');
  const [fullPaying, setFullPaying] = useState(false);

  const showMsg = (text, type='ok') => { setMsg(text); setMsgType(type); setTimeout(() => setMsg(''), 4000); };

  // ⚠️ 由篩選條件切換與多個繳款/動作處理觸發，序號防過期回應覆蓋。
  const plansSeqRef = useRef(0);
  const loadPlans = async () => {
    const seq = ++plansSeqRef.current;
    setLoading(true);
    try {
      const res = await getAllInstallments(statusFilter || undefined);
      if (seq !== plansSeqRef.current) return;
      setPlans(res.data.plans || []);
    } catch (e) { if (seq === plansSeqRef.current) setPlans([]); }
    finally { if (seq === plansSeqRef.current) setLoading(false); }
  };

  useEffect(() => { loadPlans(); }, [statusFilter]);

  // 深連結：待辦頁「前往」帶 ?plan=<id>&seq=<n> 過來時，資料載完自動開啟該筆的標記繳款 Modal
  const [searchParams] = useSearchParams();
  const deepLinkDone = useRef(false);
  useEffect(() => {
    if (deepLinkDone.current || loading || !plans.length) return;
    const planId = searchParams.get('plan');
    const seq = searchParams.get('seq');
    if (!planId || !seq) return;
    const plan = plans.find(p => p.id === planId);
    if (plan) { openPayModal(plan, Number(seq)); deepLinkDone.current = true; }
  }, [loading, plans, searchParams]);

  const handleSearchMember = async (q) => {
    setMemberQuery(q);
    if (q.length < 2) { setMemberResults([]); return; }
    try {
      const res = await searchMembers(q);
      setMemberResults(res.data.members || []);
    } catch (e) {}
  };

  const addInstallmentRow = () => {
    const last = installmentRows[installmentRows.length - 1];
    setInstallmentRows([...installmentRows, { amount:'', dueDate: dayjs(last?.dueDate).add(30,'day').format('YYYY-MM-DD') }]);
  };
  const removeInstallmentRow = (idx) => {
    if (installmentRows.length <= 2) { showMsg('分期至少需要2期', 'red'); return; }
    setInstallmentRows(installmentRows.filter((_, i) => i !== idx));
  };
  const updateInstallmentRow = (idx, field, value) => {
    setInstallmentRows(installmentRows.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  };

  const totalPlanned = installmentRows.reduce((sum, r) => sum + (parseInt(r.amount) || 0), 0);

  const resetCreateForm = () => {
    setSelectedMember(null); setMemberQuery(''); setMemberResults([]);
    setPlanForm({ relatedType:'course', itemName:'', relatedId:'', gymId: staff?.gymId || '', recognitionDate:'', firstPaymentMethod:'cash' });
    setInstallmentRows([
      { amount:'', dueDate: dayjs().add(7,'day').format('YYYY-MM-DD') },
      { amount:'', dueDate: dayjs().add(37,'day').format('YYYY-MM-DD') },
    ]);
  };

  const handleCreatePlan = async () => {
    if (!selectedMember) { showMsg('請選擇會員', 'red'); return; }
    if (!planForm.itemName.trim()) { showMsg('請輸入項目名稱', 'red'); return; }
    if (installmentRows.some(r => !r.amount || parseInt(r.amount) <= 0 || !r.dueDate)) {
      showMsg('請完整填寫每期金額與到期日', 'red'); return;
    }
    setCreating(true);
    try {
      if (!planForm.gymId) { showMsg('請選擇館別', 'red'); setCreating(false); return; }
      if (planForm.relatedType === 'course' && !planForm.recognitionDate) { showMsg('課程分期請填「課程最後一堂（認列日）」', 'red'); setCreating(false); return; }
      await createInstallmentPlan({
        memberId: selectedMember.id,
        memberName: selectedMember.name,
        gymId: planForm.gymId,
        relatedType: planForm.relatedType,
        relatedId: planForm.relatedId || `manual-${Date.now()}`,
        itemName: planForm.itemName,
        recognitionDate: planForm.relatedType === 'course' ? planForm.recognitionDate : null,
        firstPaymentMethod: planForm.firstPaymentMethod || 'cash',
        installments: installmentRows.map(r => ({ amount: parseInt(r.amount), dueDate: r.dueDate })),
      });
      showMsg('分期付款計畫已建立');
      setShowCreate(false);
      resetCreateForm();
      await loadPlans();
    } catch (err) {
      showMsg(err.response?.data?.message || '建立失敗', 'red');
    } finally { setCreating(false); }
  };

  const openPayModal = (plan, seq) => {
    // 學員已自行回報過付款方式（我的紀錄→分期付款）時預先帶入，管理員核對金額/期數對得上即可直接確認
    const reported = plan.installments.find(i => i.seq === seq)?.memberReported;
    setPayingPlan(plan); setPayingSeq(seq); setPayMethod(reported?.paymentMethod || 'cash'); setPayNote(reported?.note || '');
  };

  const handleMarkPaid = async () => {
    setPaying(true);
    try {
      const res = await markInstallmentPaid(payingPlan.id, payingSeq, payMethod, payNote.trim() || undefined);
      showMsg(res.data.message);
      setPayingPlan(null); setPayingSeq(null);
      await loadPlans();
    } catch (err) {
      showMsg(err.response?.data?.message || '標記失敗', 'red');
    } finally { setPaying(false); }
  };

  const openFullPayModal = (plan) => { setFullPayPlan(plan); setFullPayMethod('cash'); setFullPayNote(''); };

  const handleMarkPaidInFull = async () => {
    setFullPaying(true);
    try {
      const res = await markInstallmentPaidInFull(fullPayPlan.id, fullPayMethod, fullPayNote.trim() || undefined);
      showMsg(res.data.message);
      setFullPayPlan(null);
      await loadPlans();
    } catch (err) {
      showMsg(err.response?.data?.message || '標記失敗', 'red');
    } finally { setFullPaying(false); }
  };

  const handleRunOverdueCheck = async () => {
    try {
      const res = await runOverdueCheck();
      showMsg(res.data.message);
      await loadPlans();
    } catch (err) { showMsg('檢查失敗', 'red'); }
  };

  const handleSendReminders = async () => {
    try {
      const res = await sendInstallmentReminders();
      showMsg(res.data.message);
    } catch (err) { showMsg('發送失敗', 'red'); }
  };

  return (
    <div style={{ padding: embedded?0:20, background:'#F7F3F3' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16, flexWrap:'wrap', gap:10 }}>
        <div>
          <div style={{ fontSize:20, fontWeight:600 }}>分期付款管理</div>
          <div style={{ fontSize:12, color:'#999', marginTop:3 }}>分期由「課程／定期票設定的分期規則」自動產生（會員報名/購買時選分期）；此頁為繳款追蹤與逾期管理</div>
        </div>
      </div>

      {msg && (
        <div style={{ background: msgType==='ok'?'#E6F4EB':'#FCEBEB', border:`0.5px solid ${msgType==='ok'?'#B3DEC0':'#F09595'}`, borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:13, color: msgType==='ok'?'#2D7D46':'#A32D2D' }}>
          {msg}
        </div>
      )}

      <div style={{ display:'flex', gap:8, marginBottom:14, flexWrap:'wrap', alignItems:'center' }}>
        {[{key:'',label:'全部'},{key:'active',label:'進行中'},{key:'overdue',label:'有逾期'},{key:'completed',label:'已結清'}].map(f => (
          <button key={f.key} onClick={() => setStatusFilter(f.key)}
            style={{ height:32, padding:'0 14px', borderRadius:8, border: statusFilter===f.key?'none':'0.5px solid #E8D5D5', background: statusFilter===f.key?'#8B1A1A':'#fff', color: statusFilter===f.key?'#fff':'#666', fontSize:12, fontWeight:500, cursor:'pointer' }}>
            {f.label}
          </button>
        ))}
        <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>
          <button onClick={handleRunOverdueCheck}
            style={{ height:32, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:11, cursor:'pointer' }}>
            手動檢查逾期
          </button>
          <button onClick={handleSendReminders}
            style={{ height:32, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #185FA5', color:'#185FA5', fontSize:11, cursor:'pointer' }}>
            手動發送提醒信
          </button>
        </div>
      </div>
      <div style={{ fontSize:11, color:'#999', marginBottom:14, lineHeight:1.6 }}>
        ⓘ 到期前14天會發送站內通知給管理員（鈴鐺通知）、到期前3天發Email提醒會員、逾期後發Email通知會員並暫停入場。系統每日台灣時間 09:00 自動執行逾期檢查與提醒；上方按鈕可隨時手動補跑。
      </div>

      {loading ? (
        <div style={{ padding:40, textAlign:'center', color:'#999', fontSize:13 }}>載入中...</div>
      ) : plans.length === 0 ? (
        <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>
          目前沒有分期付款計畫
        </div>
      ) : (
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          {plans.map(p => {
            const st = STATUS_LABEL[p.status] || STATUS_LABEL.active;
            const paidCount = p.installments.filter(i => i.status === 'paid').length;
            return (
              <div key={p.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:10 }}>
                  <div>
                    <div style={{ fontWeight:600, fontSize:15 }}>{p.memberName} — {p.itemName}</div>
                    <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                      {p.relatedType === 'course' ? '課程報名' : '定期票'} · 總額 NT${p.totalAmount.toLocaleString()} · 已繳 {paidCount}/{p.installments.length} 期
                    </div>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                    <Tag type={st.type}>{st.label}</Tag>
                    {(p.status === 'active' || p.status === 'overdue') && (
                      <button onClick={() => openFullPayModal(p)}
                        style={{ height:26, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #2D7D46', color:'#2D7D46', fontSize:11, cursor:'pointer', whiteSpace:'nowrap' }}>
                        整筆標記已繳清
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {p.installments.map(i => (
                    <div key={i.seq} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 10px', background: i.status==='overdue' ? '#FCEBEB' : '#FBFBFB', borderRadius:6 , cursor:'pointer' }} onClick={() => openDetail(p, i)} title={i.status==='paid' ? '點擊查看付款資訊' : '點擊查看轉帳單／學員回報（尚未繳款）'}>
                      <div style={{ fontSize:12 }}>
                        第 {i.seq} 期 · NT${i.amount.toLocaleString()} · 到期 {i.dueDate}
                        {i.status === 'paid' && i.paidAt && (
                          <span style={{ color:'#999', marginLeft:6 }}>
                            （{dayjs(i.paidAt?._seconds ? i.paidAt._seconds*1000 : i.paidAt).format('MM/DD')} 已收 · {PAY_METHODS.find(m=>m.key===i.paymentMethod)?.label || i.paymentMethod}{i.note ? `・${i.note}` : ''}）
                          </span>
                        )}
                        {i.status !== 'paid' && i.memberReported && (
                          <div style={{ fontSize:11, color:'#854F0B', fontWeight:600, marginTop:2 }}>
                            📢 學員已回報 · {PAY_METHODS.find(m=>m.key===i.memberReported.paymentMethod)?.label || i.memberReported.paymentMethod}{i.memberReported.note ? `・${i.memberReported.note}` : ''}
                          </div>
                        )}
                      </div>
                      {i.status === 'paid' ? (
                        <Tag type="ok">已繳款</Tag>
                      ) : i.status === 'overdue' ? (
                        <button onClick={(e) => { e.stopPropagation(); openPayModal(p, i.seq); }}
                          style={{ height:26, padding:'0 10px', borderRadius:6, background:'#A32D2D', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>
                          逾期 · 標記繳款
                        </button>
                      ) : (
                        <button onClick={(e) => { e.stopPropagation(); openPayModal(p, i.seq); }}
                          style={{ height:26, padding:'0 10px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:11, cursor:'pointer' }}>
                          標記繳款
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 已繳期別付款資訊 Modal */}
      {detail && (() => {
        const { plan, inst } = detail;
        const toDate = (t) => t ? dayjs(t?._seconds ? t._seconds * 1000 : t).format('YYYY/MM/DD HH:mm') : '—';
        const methodLabel = PAY_METHODS.find(m => m.key === inst.paymentMethod)?.label || inst.paymentMethod || '—';
        const online = ['linepay', 'jkopay', 'taiwanpay'].includes(inst.paymentMethod) && !inst.paidBy;
        const Row = ({ k, v }) => (<div style={{ display:'flex', justifyContent:'space-between', gap:12, padding:'7px 0', borderBottom:'0.5px solid #F0E6E6', fontSize:13 }}><span style={{ color:'#888', flexShrink:0 }}>{k}</span><span style={{ textAlign:'right', wordBreak:'break-all' }}>{v}</span></div>);
        const transfers = (detailInfo?.transfers || []).filter(t => t.status === 'confirmed' || t.status === 'pending');
        const payments = (detailInfo?.payments || []).filter(p => !p.seq || p.seq === inst.seq);
        return (
          <Modal title={`第 ${inst.seq} 期${inst.status === 'paid' ? '付款資訊' : '繳款資訊（尚未繳款）'}`} onClose={() => setDetail(null)} width={460}>
            <div style={{ fontSize:12, color:'#999', marginBottom:8 }}>{plan.memberName} — {plan.itemName}</div>
            <Row k="期別金額" v={`NT$${inst.amount.toLocaleString()}（第 ${inst.seq}/${plan.installments.length} 期）`} />
            <Row k="到期日" v={inst.dueDate} />
            {inst.status === 'paid' ? (<>
              <Row k="繳款時間" v={toDate(inst.paidAt)} />
              <Row k="付款方式" v={methodLabel} />
              <Row k="登記方式" v={online ? '會員線上付款（系統自動登記）' : (inst.paidByName ? `櫃檯登記・${inst.paidByName}` : (inst.paidBy ? '櫃檯登記' : '系統自動'))} />
            </>) : (
              <Row k="狀態" v={inst.status === 'overdue' ? '逾期未繳' : '尚未繳款'} />
            )}
            {inst.note ? <Row k="備註" v={inst.note} /> : null}
            {inst.memberReported && <Row k="學員回報" v={`${PAY_METHODS.find(m=>m.key===inst.memberReported.paymentMethod)?.label || inst.memberReported.paymentMethod}${inst.memberReported.note ? `・${inst.memberReported.note}` : ''}`} />}
            <div style={{ fontSize:12, fontWeight:600, margin:'14px 0 4px' }}>{inst.status === 'paid' ? '付款佐證' : '相關轉帳單（會員報名時上傳；請依匯款日期與金額對照是哪一期）'}</div>
            {detailInfo === null && <div style={{ fontSize:12, color:'#999' }}>查詢中…</div>}
            {detailInfo?.error && <div style={{ fontSize:12, color:'#A32D2D' }}>佐證資料載入失敗（上方期別資訊不受影響）</div>}
            {detailInfo && !detailInfo.error && transfers.length === 0 && payments.length === 0 && (
              <div style={{ fontSize:12, color:'#999' }}>沒有關聯的轉帳單或線上付款單{plan.relatedType === 'pass' ? '（定期票分期不附轉帳單）' : ''}。</div>
            )}
            {transfers.map(t => (
              <div key={t.id} style={{ background:'#FBF8F8', borderRadius:8, padding:'8px 10px', marginTop:6 }}>
                <div style={{ fontSize:12, fontWeight:600, marginBottom:2 }}>轉帳單・{t.status === 'confirmed' ? '已確認收款' : '待確認'}</div>
                <Row k="匯款銀行／末五碼" v={`${t.bankName || '—'}／${t.bankLastFive || '—'}`} />
                <Row k="匯款日期" v={t.paymentDate || '—'} />
                <Row k="會員填寫金額" v={t.paidAmount != null ? `NT$${t.paidAmount.toLocaleString()}` : '—'} />
                <Row k="櫃檯確認金額" v={t.confirmedAmount != null ? `NT$${t.confirmedAmount.toLocaleString()}` : '—'} />
                <Row k="確認時間" v={toDate(t.confirmedAt)} />
                {t.notes ? <Row k="確認備註" v={t.notes} /> : null}
              </div>
            ))}
            {payments.map(p => (
              <div key={p.id} style={{ background:'#FBF8F8', borderRadius:8, padding:'8px 10px', marginTop:6 }}>
                <div style={{ fontSize:12, fontWeight:600, marginBottom:2 }}>線上付款單</div>
                <Row k="金流" v={PAY_METHODS.find(m => m.key === p.provider)?.label || p.provider} />
                <Row k="金額" v={`NT$${(p.amount || 0).toLocaleString()}`} />
                <Row k="付款時間" v={toDate(p.paidAt)} />
                {p.providerTxnId ? <Row k="交易序號" v={p.providerTxnId} /> : null}
              </div>
            ))}
            {transfers.length > 1 && <div style={{ fontSize:11, color:'#999', marginTop:8 }}>此會員此課程有多張轉帳單，上列為全部，請依匯款日期與金額對照是哪一期。</div>}
          </Modal>
        );
      })()}

      {/* 新增分期計畫 Modal */}
      {showCreate && (
        <Modal title="新增分期付款計畫" onClose={() => { setShowCreate(false); resetCreateForm(); }}>
          <div style={{ marginBottom:14 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>會員</label>
            {selectedMember ? (
              <div style={{ background:'#E6F4EB', borderRadius:8, padding:'8px 12px', fontSize:13, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span><strong>{selectedMember.name}</strong>（{selectedMember.phone}）</span>
                <span onClick={() => { setSelectedMember(null); setMemberQuery(''); }} style={{ cursor:'pointer', color:'#999' }}>×</span>
              </div>
            ) : (
              <>
                <input value={memberQuery} onChange={e => handleSearchMember(e.target.value)}
                  placeholder="搜尋姓名或手機號碼..."
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
                {memberResults.length > 0 && (
                  <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, marginTop:4, overflow:'hidden' }}>
                    {memberResults.slice(0,5).map(m => (
                      <div key={m.id} onClick={() => { setSelectedMember(m); setMemberResults([]); }}
                        style={{ padding:'10px 12px', cursor:'pointer', fontSize:13, borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between' }}>
                        <span style={{ fontWeight:500 }}>{m.name}</span><span style={{ color:'#999' }}>{m.phone}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ display:'flex', gap:8, marginBottom:14 }}>
            <div style={{ flex:1 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>項目類型</label>
              <select value={planForm.relatedType} onChange={e => setPlanForm({...planForm, relatedType:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                <option value="course">課程報名</option>
                <option value="pass">定期票</option>
              </select>
            </div>
            <div style={{ flex:2 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>項目名稱</label>
              <input value={planForm.itemName} onChange={e => setPlanForm({...planForm, itemName:e.target.value})}
                placeholder="例如：成人攀岩season課程"
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          </div>

          <div style={{ display:'flex', gap:8, marginBottom:14, flexWrap:'wrap' }}>
            <div style={{ flex:1, minWidth:120 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>館別</label>
              <select value={planForm.gymId} onChange={e => setPlanForm({...planForm, gymId:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                <option value="">請選擇</option>
                {gyms.map(g => <option key={g.id} value={g.id}>{g.name || g.id}</option>)}
              </select>
            </div>
            <div style={{ flex:1, minWidth:150 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>頭款收款方式（第一期自動收）</label>
              <select value={planForm.firstPaymentMethod} onChange={e => setPlanForm({...planForm, firstPaymentMethod:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
                {filterPayments(PAY_METHODS, enabledPay).map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                <option value="">不自動收（各期手動）</option>
              </select>
            </div>
            {planForm.relatedType === 'course' && (
              <div style={{ flex:1, minWidth:140 }}>
                <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>課程最後一堂（認列日）</label>
                <input type="date" value={planForm.recognitionDate} onChange={e => setPlanForm({...planForm, recognitionDate:e.target.value})}
                  style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              </div>
            )}
          </div>

          <div style={{ marginBottom:10, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <label style={{ fontSize:12, color:'#666' }}>分期明細（自由設定期數與金額）</label>
            <span style={{ fontSize:12, color:'#8B1A1A', fontWeight:600 }}>合計 NT${totalPlanned.toLocaleString()}</span>
          </div>
          {installmentRows.map((row, idx) => (
            <div key={idx} style={{ display:'flex', gap:6, marginBottom:8, alignItems:'center' }}>
              <span style={{ fontSize:11, color:'#999', width:36 }}>第{idx+1}期</span>
              <input type="number" value={row.amount} onChange={e => updateInstallmentRow(idx, 'amount', e.target.value)}
                placeholder="金額"
                style={{ flex:1, height:36, borderRadius:7, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              <input type="date" value={row.dueDate} onChange={e => updateInstallmentRow(idx, 'dueDate', e.target.value)}
                style={{ flex:1, height:36, borderRadius:7, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
              <button onClick={() => removeInstallmentRow(idx)}
                style={{ width:30, height:36, borderRadius:7, background:'#fff', border:'0.5px solid #E8D5D5', color:'#999', cursor:'pointer' }}>×</button>
            </div>
          ))}
          <button onClick={addInstallmentRow}
            style={{ width:'100%', height:34, borderRadius:7, background:'#fff', border:'0.5px dashed #E8D5D5', color:'#666', fontSize:12, cursor:'pointer', marginBottom:20 }}>
            ＋ 新增一期
          </button>

          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => { setShowCreate(false); resetCreateForm(); }}
              style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleCreatePlan} disabled={creating}
              style={{ flex:2, height:42, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {creating ? '建立中...' : '建立分期計畫'}
            </button>
          </div>
        </Modal>
      )}

      {/* 標記繳款 Modal */}
      {payingPlan && payingSeq && (
        <Modal title={`標記繳款 — 第 ${payingSeq} 期`} onClose={() => { setPayingPlan(null); setPayingSeq(null); }} width={400}>
          <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:16, fontSize:13 }}>
            {payingPlan.memberName} — {payingPlan.itemName}<br/>
            金額：NT${payingPlan.installments.find(i=>i.seq===payingSeq)?.amount.toLocaleString()}
          </div>
          <div style={{ marginBottom:20 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:8 }}>收款方式</label>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
              {filterPayments(PAY_METHODS, enabledPay).map(pm => (
                <button key={pm.key} onClick={() => setPayMethod(pm.key)}
                  style={{ height:38, borderRadius:8, border: payMethod===pm.key?'none':'0.5px solid #E8D5D5', background: payMethod===pm.key?'#8B1A1A':'#fff', color: payMethod===pm.key?'#fff':'#666', fontSize:13, cursor:'pointer' }}>
                  {pm.label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom:20 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>備註（選填，如匯款銀行名稱）</label>
            <input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="例如：國泰世華匯款"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => { setPayingPlan(null); setPayingSeq(null); }}
              style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
            <button onClick={handleMarkPaid} disabled={paying}
              style={{ flex:2, height:42, borderRadius:9, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {paying ? '處理中...' : '確認已收款'}
            </button>
          </div>
        </Modal>
      )}
      {/* 整筆標記已繳清 Modal：實際上非依原分期時間分次繳、已一次性收款時使用 */}
      {fullPayPlan && (() => {
        const unpaid = fullPayPlan.installments.filter(i => i.status !== 'paid');
        const unpaidTotal = unpaid.reduce((s, i) => s + (i.amount || 0), 0);
        return (
          <Modal title="整筆標記已繳清" onClose={() => setFullPayPlan(null)} width={420}>
            <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:16, fontSize:13, lineHeight:1.7 }}>
              {fullPayPlan.memberName} — {fullPayPlan.itemName}<br/>
              未繳 {unpaid.length} 期，合計 <strong>NT${unpaidTotal.toLocaleString()}</strong>
            </div>
            <div style={{ background:'#FAEEDA', border:'0.5px solid #EAD3A0', borderRadius:8, padding:'8px 12px', marginBottom:16, fontSize:12, color:'#854F0B', lineHeight:1.7 }}>
              用於「實際上會員已一次性繳清、不依原訂各期日期分次繳」的情況——確認後未繳清的各期會一次全部標記已收款並補記帳，計畫狀態轉為已結清，之後<strong>不會再發送任何分期到期／逾期提醒</strong>。
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:8 }}>實際收款方式</label>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                {filterPayments(PAY_METHODS, enabledPay).map(pm => (
                  <button key={pm.key} onClick={() => setFullPayMethod(pm.key)}
                    style={{ height:38, borderRadius:8, border: fullPayMethod===pm.key?'none':'0.5px solid #E8D5D5', background: fullPayMethod===pm.key?'#8B1A1A':'#fff', color: fullPayMethod===pm.key?'#fff':'#666', fontSize:13, cursor:'pointer' }}>
                    {pm.label}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ marginBottom:20 }}>
              <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>備註（選填）</label>
              <input value={fullPayNote} onChange={e => setFullPayNote(e.target.value)} placeholder="例如：現場一次現金繳清"
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setFullPayPlan(null)}
                style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
              <button onClick={handleMarkPaidInFull} disabled={fullPaying}
                style={{ flex:2, height:42, borderRadius:9, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
                {fullPaying ? '處理中...' : '確認整筆已繳清'}
              </button>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
