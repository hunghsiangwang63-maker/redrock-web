import { useState, useEffect, useRef } from 'react';
import { getRentals, getRentalStats, updateRentalSettings, getRentalSettingsStaff, getRentalStockSettings, saveRentalStockSettings, resetRentalStockSettings, cancelRentalStaff, updateRentalStaff, saveRentalStaffNote, returnRentalDeposit, getRentalInvoices, createRentalInvoice, voidRentalInvoice } from '../../api/rentals';
import { useAuth } from '../../store/authStore';
import { GYM_LABEL } from '../../utils/gymLabel';
import dayjs from 'dayjs';
import RentalActionModal from '../../components/review/RentalActionModal';
import OpenDrawerButton from '../../components/OpenDrawerButton';
import SegmentedTabs from '../../components/SegmentedTabs';
import InvoiceIssuer from '../../components/InvoiceIssuer';
import { InvoiceButtonAuto } from '../../components/InvoiceButton';
import CrashPadCalendar from '../../components/CrashPadCalendar';
import PaymentCorrectionModal from '../../components/PaymentCorrectionModal';

const Tag = ({ type='ok', children }) => {
  const s = { ok:{bg:'#E6F4EB',color:'#2D7D46'}, red:{bg:'#FCEBEB',color:'#A32D2D'}, warn:{bg:'#FAEEDA',color:'#854F0B'}, blue:{bg:'#E6F1FB',color:'#185FA5'}, gray:{bg:'#F0EDED',color:'#666'} };
  const st = s[type]||s.ok;
  return <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:st.bg, color:st.color }}>{children}</span>;
};

const Modal = ({ title, onClose, children }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
    <div style={{ background:'#fff', borderRadius:16, padding:24, width:600, maxWidth:'95vw', maxHeight:'90vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:16, fontWeight:600 }}>{title}</div>
        <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

const ITEM_ICONS = { crashPad:'🪨', helmet:'⛑️', harness:'🔗', locker:'🔐' };
// 吊帶用實際產品外觀圖（Unicode 無對應字元，🔗 僅為權宜），其餘品項維持 emoji。
const ItemIcon = ({ type, size = 16 }) => type === 'harness'
  ? <img src="/harness.webp" alt="吊帶" style={{ width:size, height:size, objectFit:'contain', verticalAlign:'middle' }} />
  : <span>{ITEM_ICONS[type] || '📦'}</span>;
const PayTag = ({ method }) => method === 'cash'
  ? <Tag type="warn">💵 現金</Tag>
  : method === 'transfer' ? <Tag type="blue">🏦 轉帳</Tag>
  : method ? <Tag type="gray">{method}</Tag> : null;
const STATUS = {
  pending:   { type:'warn', label:'待確認' },
  confirmed: { type:'ok',   label:'已確認' },
  active:    { type:'blue', label:'使用中' },
  returned:  { type:'gray', label:'已歸還' },
  cancelled: { type:'red',  label:'已取消' },
};
const inp = { width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' };

export default function RentalsPage({ embedded = false }) {
  const { staff } = useAuth();
  const isAdmin = ['super_admin','gym_manager'].includes(staff?.role);
  const [tab, setTab] = useState('notify');
  const [rentals, setRentals] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(''); const [msgType, setMsgType] = useState('ok');
  const [filterGym, setFilterGym] = useState('');
  const [filterFrom, setFilterFrom] = useState(dayjs().format('YYYY-MM-DD'));
  const [filterTo, setFilterTo] = useState(dayjs().add(14,'day').format('YYYY-MM-DD'));
  const [actionModal, setActionModal] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);   // 取消申請確認
  const [editTarget, setEditTarget] = useState(null);       // 修改申請 {r, form:{pickupDate,returnDate,rentalType,quantities}, settings}
  const [noteTarget, setNoteTarget] = useState(null);       // 員工備註 {r, text}
  const [payCorrId, setPayCorrId] = useState(null);         // 管理員「更正收款」彈窗（租借單 id）
  const [orderFilter, setOrderFilter] = useState('all'); // 申請單篩選：all 全部｜active 進行中｜closed 已結案（含已取消）
  const [depositTarget, setDepositTarget] = useState(null); // 退回押金確認
  const [depositRefundMethod, setDepositRefundMethod] = useState(''); // 押金退款方式（必選）：cash＝自動寫結帳加減項｜transfer
  const [rowSaving, setRowSaving] = useState(false); // { type:'confirm'|'return', rental }
  const [returnedRental, setReturnedRental] = useState(null); // 剛歸還成功的租借，供帶出「開立發票」入口
  const [rentalInvRefresh, setRentalInvRefresh] = useState(0); // 關閉發票 modal 時 +1，讓按鍵重查一次最新狀態
  const [rentalInvoiceTarget, setRentalInvoiceTarget] = useState(null);
  const [settingsModal, setSettingsModal] = useState(false);
  const [stockForm, setStockForm] = useState(null);     // 抱石墊數量管制設定表單（字串，方便輸入）
  const [stockInfo, setStockInfo] = useState(null);     // { defaults, isCustom, updatedAt, updatedByName }
  const [stockSaving, setStockSaving] = useState(false);
  const [rentalSettings, setRentalSettings] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const showMsg = (t, type='ok') => { setMsg(t); setMsgType(type); setTimeout(()=>setMsg(''),4000); };

  // ⚠️ 由館別篩選與多個取消/修改/退押金/備註/動作 Modal 觸發，序號防過期回應覆蓋。
  const loadAllSeqRef = useRef(0);
  const loadAll = async () => {
    const seq = ++loadAllSeqRef.current;
    setLoading(true);
    try {
      const [rr, sr] = await Promise.allSettled([
        getRentals({ gymId: filterGym || undefined }),
        getRentalStats({ gymId: filterGym || undefined, from: filterFrom, to: filterTo }),
      ]);
      if (seq !== loadAllSeqRef.current) return;
      if (rr.status==='fulfilled') setRentals(rr.value.data.rentals||[]);
      if (sr.status==='fulfilled') setStats(sr.value.data);
    } finally { if (seq === loadAllSeqRef.current) setLoading(false); }
  };

  useEffect(() => { loadAll(); }, [filterGym]);

  const loadStats = async () => {
    try {
      const r = await getRentalStats({ gymId: filterGym||undefined, from: filterFrom, to: filterTo });
      setStats(r.data);
    } catch(e) {}
  };


  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    try {
      await updateRentalSettings(rentalSettings);
      showMsg('設定已儲存'); setSettingsModal(false);
    } catch(err) { showMsg('儲存失敗','red'); }
    finally { setSettingsSaving(false); }
  };

  const doCancel = async () => {
    if (!cancelTarget) return;
    setRowSaving(true);
    try { await cancelRentalStaff(cancelTarget.id); showMsg('租借申請已取消'); setCancelTarget(null); loadAll(); }
    catch (err) { showMsg(err.response?.data?.message || '取消失敗', 'red'); }
    finally { setRowSaving(false); }
  };
  const openEdit = async (r) => {
    let settings = null;
    try { settings = (await getRentalSettingsStaff()).data; } catch (e) {}
    const quantities = {};
    Object.keys(settings || {}).forEach(k => { if (settings[k]?.name) quantities[k] = 0; });
    (r.items || []).forEach(i => { quantities[i.type] = i.quantity; });
    setEditTarget({ r, settings, form: { pickupDate: r.pickupDate, returnDate: r.returnDate, rentalType: r.rentalType, quantities } });
  };
  const doEdit = async () => {
    if (!editTarget) return;
    const { form, r } = editTarget;
    const items = Object.entries(form.quantities).filter(([, q]) => q > 0).map(([type, quantity]) => ({ type, quantity }));
    if (!items.length) { showMsg('請至少保留一項器材', 'red'); return; }
    setRowSaving(true);
    try {
      const res = await updateRentalStaff(r.id, { pickupDate: form.pickupDate, returnDate: form.returnDate, rentalType: form.rentalType, items });
      showMsg(res.data?.message || '已更新'); setEditTarget(null); loadAll();
    } catch (err) { showMsg(err.response?.data?.message || '修改失敗', 'red'); }
    finally { setRowSaving(false); }
  };
  const doReturnDeposit = async () => {
    if (!depositTarget) return;
    if (!depositRefundMethod) { showMsg('請選擇押金是「現金退回」還是「轉帳退回」', 'red'); return; }
    setRowSaving(true);
    try { const res = await returnRentalDeposit(depositTarget.id, { refundMethod: depositRefundMethod }); showMsg(res.data?.message || '押金已退回'); setDepositTarget(null); setDepositRefundMethod(''); loadAll(); }
    catch (err) { showMsg(err.response?.data?.message || '操作失敗', 'red'); }
    finally { setRowSaving(false); }
  };
  const doSaveNote = async () => {
    if (!noteTarget) return;
    setRowSaving(true);
    try { await saveRentalStaffNote(noteTarget.r.id, noteTarget.text); showMsg('備註已儲存'); setNoteTarget(null); loadAll(); }
    catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'red'); }
    finally { setRowSaving(false); }
  };

  const loadStockSettings = async () => {
    try {
      const r = (await getRentalStockSettings()).data;
      setStockInfo({ defaults: r.defaults, isCustom: r.isCustom, updatedAt: r.updatedAt, updatedByName: r.updatedByName });
      setStockForm({ hc: String(r.crashPad.stockByGym['gym-hsinchu']), sl: String(r.crashPad.stockByGym['gym-shilin']), max: String(r.crashPad.maxTotal), adv: String(r.crashPad.advanceDays) });
    } catch (e) { setStockForm(null); showMsg('抱石墊數量設定讀取失敗', 'red'); }
  };
  const handleSaveStock = async () => {
    const n = (v) => (v !== '' && Number.isInteger(Number(v))) ? Number(v) : NaN;
    const f = stockForm; const hc = n(f.hc), sl = n(f.sl), max = n(f.max), adv = n(f.adv);
    if ([hc, sl, max, adv].some(Number.isNaN) || hc < 0 || sl < 0 || max < 0 || adv < 0) { showMsg('請輸入 0 以上的整數', 'red'); return; }
    setStockSaving(true);
    try {
      await saveRentalStockSettings({ stockByGym: { 'gym-hsinchu': hc, 'gym-shilin': sl }, advanceDays: adv, maxTotal: max });
      showMsg('抱石墊數量設定已儲存'); await loadStockSettings();
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'red'); }
    finally { setStockSaving(false); }
  };
  const handleResetStock = async () => {
    if (!window.confirm('恢復成預設值（新竹 3、士林 4、兩館合計 7、提前 14 天）？')) return;
    setStockSaving(true);
    try { await resetRentalStockSettings(); showMsg('已恢復預設'); await loadStockSettings(); }
    catch (err) { showMsg(err.response?.data?.message || '恢復失敗', 'red'); }
    finally { setStockSaving(false); }
  };

  const openSettings = async () => {
    const r = await getRentalSettingsStaff();
    setRentalSettings(r.data);
    setSettingsModal(true);
    loadStockSettings();
  };

  // 通知分組：確認收款後仍保留在通知，直到 歸還＋押金退回（或歸還時已註記扣除）才移入歷史
  const pendingRentals = rentals.filter(r => r.status === 'pending');
  const confirmedRentals = rentals.filter(r => r.status === 'confirmed');
  const activeRentals = rentals.filter(r => r.status === 'active');
  const awaitDeposit = rentals.filter(r => r.status === 'returned' && !r.depositReturned && !r.depositDeductNote);
  const notifyCount = pendingRentals.length + confirmedRentals.length + activeRentals.length + awaitDeposit.length;
  const historyRentals = rentals.filter(r => r.status === 'cancelled' || (r.status === 'returned' && (r.depositReturned || r.depositDeductNote)))
    .sort((a, b) => (b.returnedAt?._seconds || b.cancelledAt?._seconds || 0) - (a.returnedAt?._seconds || a.cancelledAt?._seconds || 0));

  return (
    <div style={{ padding:24, maxWidth:900, margin:'0 auto' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:20, fontWeight:700, display:'flex', alignItems:'center', gap:6 }}><img src="/harness.webp" alt="" style={{ width:26, height:26, objectFit:'contain' }} /> 器材租借管理</div>
        <div style={{ display:'flex', gap:8 }}>
          {isAdmin && <button onClick={openSettings} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#FBF5F5', color:'#8B1A1A', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer' }}>⚙ 費率設定</button>}
        </div>
      </div>

      {msg && <div style={{ background:msgType==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'8px 14px', marginBottom:14, fontSize:13, color:msgType==='ok'?'#2D7D46':'#A32D2D' }}>{msg}</div>}

      {/* 篩選 */}
      <div style={{ display:'flex', gap:10, marginBottom:16, flexWrap:'wrap', alignItems:'center' }}>
        <select value={filterGym} onChange={e => setFilterGym(e.target.value)} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a', cursor:'pointer' }}>
          <option value="">全部場館</option>
          <option value="gym-hsinchu">新竹館</option>
          <option value="gym-shilin">士林館</option>
        </select>
        <button onClick={loadAll} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>重新載入</button>
      </div>

      {/* Tabs */}
      <SegmentedTabs
        tabs={[
          { key:'notify', label:`通知${notifyCount>0?` (${notifyCount})`:''}` },
          { key:'orders', label:'申請單' },
          { key:'stockcal', label:'備貨與月曆' },
        ]}
        value={tab}
        onChange={k => { setTab(k); if(k==='stockcal') loadStats(); }}
        style={{ marginBottom:16 }} />

      {loading ? <div style={{ textAlign:'center', color:'#999', padding:40 }}>載入中...</div> : (<>

        {/* ── 通知 ── */}
        {tab === 'notify' && (
          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
            {pendingRentals.length > 0 && (
              <div>
                <div style={{ fontSize:13, fontWeight:600, color:'#854F0B', marginBottom:8 }}>⏳ 待確認申請（{pendingRentals.length}）</div>
                {pendingRentals.map(r => <RentalCard key={r.id} r={r} onPayCorrect={isAdmin ? setPayCorrId : null} onAction={setActionModal} onCancel={setCancelTarget} onEdit={openEdit} onNote={(x)=>setNoteTarget({ r:x, text:x.staffNote||'' })} onDeposit={setDepositTarget}/>)}
              </div>
            )}
            {confirmedRentals.length > 0 && (
              <div>
                <div style={{ fontSize:13, fontWeight:600, color:'#185FA5', marginBottom:8 }}>📦 待取件（{confirmedRentals.length}）</div>
                {confirmedRentals.map(r => <RentalCard key={r.id} r={r} onPayCorrect={isAdmin ? setPayCorrId : null} onAction={setActionModal} onCancel={setCancelTarget} onEdit={openEdit} onNote={(x)=>setNoteTarget({ r:x, text:x.staffNote||'' })} onDeposit={setDepositTarget}/>)}
              </div>
            )}
            {activeRentals.length > 0 && (
              <div>
                <div style={{ fontSize:13, fontWeight:600, color:'#2D7D46', marginBottom:8 }}>🧗 使用中・待歸還（{activeRentals.length}）</div>
                {activeRentals.map(r => <RentalCard key={r.id} r={r} onPayCorrect={isAdmin ? setPayCorrId : null} onAction={setActionModal} onCancel={setCancelTarget} onEdit={openEdit} onNote={(x)=>setNoteTarget({ r:x, text:x.staffNote||'' })} onDeposit={setDepositTarget}/>)}
              </div>
            )}
            {awaitDeposit.length > 0 && (
              <div>
                <div style={{ fontSize:13, fontWeight:600, color:'#8B1A1A', marginBottom:8 }}>💰 已歸還・待退押金（{awaitDeposit.length}）</div>
                {awaitDeposit.map(r => <RentalCard key={r.id} r={r} onPayCorrect={isAdmin ? setPayCorrId : null} onAction={setActionModal} onCancel={setCancelTarget} onEdit={openEdit} onNote={(x)=>setNoteTarget({ r:x, text:x.staffNote||'' })} onDeposit={setDepositTarget}/>)}
              </div>
            )}
            {notifyCount === 0 && (
              <div style={{ textAlign:'center', color:'#999', padding:40 }}>目前沒有待處理事項</div>
            )}
          </div>
        )}

        {/* ── 備貨與月曆：備貨統計（上）＋抱石墊月曆（下） ── */}
        {tab === 'stockcal' && (
          <div>
            <div style={{ display:'flex', gap:10, marginBottom:16, alignItems:'flex-end' }}>
              <div>
                <div style={{ fontSize:11, color:'#666', marginBottom:4 }}>起始日</div>
                <input type="date" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a' }}/>
              </div>
              <div>
                <div style={{ fontSize:11, color:'#666', marginBottom:4 }}>結束日</div>
                <input type="date" value={filterTo} onChange={e => setFilterTo(e.target.value)} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a' }}/>
              </div>
              <button onClick={loadStats} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>查詢</button>
            </div>
            {stats && (<>
              <div style={{ fontSize:12, color:'#999', marginBottom:12 }}>
                {filterFrom} ～ {filterTo} 期間內共 {stats.total} 筆租借
              </div>
              {/* 器材需求總覽 */}
              <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10, marginBottom:16 }}>
                {(stats.stats||[]).map(s => (
                  <div key={s.type} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14, textAlign:'center' }}>
                    <div style={{ fontSize:28, marginBottom:4 }}><ItemIcon type={s.type} size={28} /></div>
                    <div style={{ fontSize:13, fontWeight:600 }}>{s.name}</div>
                    <div style={{ fontSize:28, fontWeight:700, color:'#8B1A1A', margin:'6px 0' }}>{s.total}</div>
                    <div style={{ fontSize:11, color:'#999' }}>件（期間內逐日最高同時出借）</div>
                    {/* 分館最高占用；抱石墊另列常態數量與兩館上限，超過以橘字標示 */}
                    {Object.keys(s.peakByGym || {}).length > 0 && (
                      <div style={{ marginTop:8, paddingTop:8, borderTop:'0.5px solid #F0E8E8', fontSize:11, color:'#666', textAlign:'left', lineHeight:1.7 }}>
                        {Object.entries(s.peakByGym).map(([g, n]) => {
                          const cap = s.stock?.byGym?.[g];
                          const over = cap != null && n > cap;
                          return <div key={g}>{GYM_LABEL[g] || g}：最高 <b style={{ color: over ? '#B26A00' : '#333' }}>{n}</b>{cap != null && ` ／ 常態 ${cap}`}{over && ' ⚠'}</div>;
                        })}
                        {s.stock?.maxTotal != null && Object.keys(s.peakByGym).length > 1 && (
                          <div>兩館合計：最高 <b style={{ color: s.total > s.stock.maxTotal ? '#B3261E' : '#333' }}>{s.total}</b> ／ 上限 {s.stock.maxTotal}</div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {/* 每項明細 */}
              {(stats.stats||[]).map(s => s.records?.length > 0 && (
                <div key={s.type} style={{ marginBottom:16 }}>
                  <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}><ItemIcon type={s.type} /> {s.name} 明細</div>
                  <div style={{ background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                      <thead>
                        <tr style={{ background:'#FBF5F5' }}>
                          {['會員','館別','數量','借出','歸還','狀態'].map(h => (
                            <th key={h} style={{ padding:'8px 12px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #E8D5D5' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {s.records.map((rec, i) => (
                          <tr key={i} style={{ borderBottom:'0.5px solid #F0E8E8' }}>
                            <td style={{ padding:'8px 12px' }}>{rec.memberName}{rec.crashPadOverStock && <span style={{ marginLeft:6, fontSize:10, padding:'1px 6px', borderRadius:6, background:'#FFF1D6', color:'#B26A00' }}>需調度</span>}</td>
                            <td style={{ padding:'8px 12px', color:'#666' }}>{GYM_LABEL[rec.gymId] || ''}</td>
                            <td style={{ padding:'8px 12px', fontWeight:600 }}>{rec.quantity}</td>
                            <td style={{ padding:'8px 12px', color:'#666' }}>{rec.pickupDate}</td>
                            <td style={{ padding:'8px 12px', color:'#666' }}>{rec.returnDate}</td>
                            <td style={{ padding:'8px 12px' }}><Tag type={STATUS[rec.status]?.type||'gray'}>{STATUS[rec.status]?.label||rec.status}</Tag></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </>)}
          </div>
        )}

        {tab === 'stockcal' && (
          <div style={{ marginTop:28, paddingTop:20, borderTop:'1px solid #E8D5D5' }}>
            <div style={{ fontSize:15, fontWeight:700, marginBottom:12 }}>🪨 抱石墊月曆</div>
            <CrashPadCalendar />
          </div>
        )}

        {/* ── 申請單（原「全部申請」＋「歷史紀錄」）：用篩選切換 ── */}
        {tab === 'orders' && (
          <div style={{ display:'flex', gap:8, marginBottom:12, flexWrap:'wrap' }}>
            {[['all', `全部（${rentals.length}）`], ['active', `進行中（${notifyCount}）`], ['closed', `已結案／已取消（${historyRentals.length}）`]].map(([k, l]) => (
              <button key={k} onClick={() => setOrderFilter(k)}
                style={{ height:32, padding:'0 14px', borderRadius:16, border:'0.5px solid ' + (orderFilter === k ? '#8B1A1A' : '#E8D5D5'), background: orderFilter === k ? '#8B1A1A' : '#fff', color: orderFilter === k ? '#fff' : '#666', fontSize:12, fontWeight: orderFilter === k ? 600 : 400, cursor:'pointer' }}>{l}</button>
            ))}
          </div>
        )}

        {/* ── 申請單：全部／進行中（卡片） ── */}
        {tab === 'orders' && orderFilter !== 'closed' && (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {rentals.length === 0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>尚無申請記錄</div>}
            {(orderFilter === 'active' ? rentals.filter(r => ['pending','confirmed','active'].includes(r.status) || awaitDeposit.includes(r)) : rentals).map(r => <RentalCard key={r.id} r={r} onPayCorrect={isAdmin ? setPayCorrId : null} onAction={setActionModal} onCancel={setCancelTarget} onEdit={openEdit} onNote={(x)=>setNoteTarget({ r:x, text:x.staffNote||'' })} onDeposit={setDepositTarget}/>)}
          </div>
        )}

        {/* ── 申請單：已結案／已取消（表格；原「歷史紀錄」：歸還＋押金處理完畢／已取消） ── */}
        {tab === 'orders' && orderFilter === 'closed' && (
          <div>
            {historyRentals.length === 0 && <div style={{ textAlign:'center', color:'#999', padding:40 }}>尚無歷史紀錄</div>}
            {historyRentals.length > 0 && (
              <div style={{ background:'#fff', borderRadius:10, border:'0.5px solid #E8D5D5', overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:720 }}>
                  <thead>
                    <tr style={{ background:'#FBF5F5' }}>
                      {['會員','館別','租借期間','器材','租金','押金','付款','狀態','押金處理','經手','發票'].map(h => (
                        <th key={h} style={{ padding:'8px 10px', textAlign:'left', fontWeight:600, color:'#666', borderBottom:'0.5px solid #E8D5D5', whiteSpace:'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {historyRentals.map(r => (
                      <tr key={r.id} style={{ borderBottom:'0.5px solid #F0E8E8' }}>
                        <td style={{ padding:'8px 10px', fontWeight:600, whiteSpace:'nowrap' }}>{r.memberName}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>{r.gymId==='gym-hsinchu'?'新竹':'士林'}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap', color:'#666' }}>{r.pickupDate} ～ {r.returnDate}</td>
                        <td style={{ padding:'8px 10px' }}>{r.items?.map(i=>`${i.name}×${i.quantity}`).join('、')}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>NT${r.totalRentalFee}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>NT${r.totalDeposit}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>{r.paymentMethod==='cash'?'現金':r.paymentMethod==='transfer'?'轉帳':r.paymentMethod||'—'}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}><Tag type={STATUS[r.status]?.type||'gray'}>{STATUS[r.status]?.label||r.status}</Tag></td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>
                          {r.status==='cancelled' ? '—'
                            : r.depositReturned ? <span style={{ color:'#2D7D46' }}>✓ 已退回</span>
                            : <span style={{ color:'#A32D2D' }} title={r.depositDeductNote}>扣除{r.depositDeductNote?`：${r.depositDeductNote}`:''}</span>}
                        </td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap', color:'#666' }}>{r.depositReturnedBy || r.returnedByName || r.cancelledBy || '—'}</td>
                        <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>
                          {/* 已取消或租金0元不需要開發票；已歸還且有租金才顯示——回報「找不到開發票按鍵」
                              才發現原本只有歸還當下那張浮動卡有這顆按鈕，離開頁面/重整後就再也找不到
                              入口（2026-09-19），補一顆持久的按鈕在歷史紀錄列上。 */}
                          {r.status==='returned' && Number(r.totalRentalFee)>0 ? (
                            <InvoiceButtonAuto sourceType="rental" refId={r.id} refreshToken={rentalInvRefresh}
                              onClick={() => setRentalInvoiceTarget(r)} />
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      </>)}

      {/* 確認取件/歸還 Modal（共用元件） */}
      {actionModal && (
        <RentalActionModal
          action={actionModal.type}
          rental={actionModal.rental}
          onClose={() => setActionModal(null)}
          onDone={(m)=>{
            const wasReturn = actionModal.type === 'return';
            const rental = actionModal.rental;
            setActionModal(null); showMsg(m); loadAll();
            // 歸還確認成功 → 顯示「開立發票」入口（只有歸還，不是取件/收款當下；見 invoice-integration-plan.md §9）
            if (wasReturn) setReturnedRental(rental);
          }}
        />
      )}

      {/* 歸還成功 + 開立發票入口 */}
      {returnedRental && (
        <div style={{ position:'fixed', bottom:20, right:20, zIndex:190, background:'#E6F4EB', border:'0.5px solid #2D7D4633', borderRadius:10, padding:16, maxWidth:320, boxShadow:'0 4px 16px rgba(0,0,0,.12)' }}>
          <div style={{ fontWeight:600, color:'#2D7D46', fontSize:14, marginBottom:6 }}>✓ 歸還已確認</div>
          <div style={{ fontSize:12, color:'#2D7D46', marginBottom:12 }}>{returnedRental.memberName} — 租金 NT${returnedRental.totalRentalFee}</div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setReturnedRental(null)}
              style={{ flex:1, height:32, borderRadius:6, background:'none', border:'0.5px solid #ccc', color:'#666', fontSize:12, cursor:'pointer' }}>關閉</button>
            <InvoiceButtonAuto sourceType="rental" refId={returnedRental.id} refreshToken={rentalInvRefresh}
              onClick={() => setRentalInvoiceTarget(returnedRental)}
              style={{ flex:1, height:32, fontSize:12 }} />
          </div>
        </div>
      )}

      {/* 開立發票（共用元件，與課程/比賽/入場/POS 同一套；依該館開關自動切換真列印／手動記帳版） */}
      {rentalInvoiceTarget && (
        <InvoiceIssuer
          gymId={rentalInvoiceTarget.gymId}
          sourceType="rental"
          refId={rentalInvoiceTarget.id}
          memberId={rentalInvoiceTarget.memberId}
          memberName={rentalInvoiceTarget.memberName}
          paymentMethod={rentalInvoiceTarget.paymentMethod}
          title={rentalInvoiceTarget.memberName || ''}
          subtitle={`${rentalInvoiceTarget.gymId==='gym-hsinchu'?'新竹館':'士林館'} · 器材租借（${rentalInvoiceTarget.pickupDate}～${rentalInvoiceTarget.returnDate}）`}
          feeInfo={`租金 NT$${rentalInvoiceTarget.totalRentalFee}（不含押金）`}
          defaultItemName="器材租借費"
          defaultAmount={rentalInvoiceTarget.totalRentalFee ?? 0}
          onClose={() => { setRentalInvoiceTarget(null); setRentalInvRefresh(v => v + 1); }}
          listInvoices={() => getRentalInvoices(rentalInvoiceTarget.id).then(r => r.data.invoices || [])}
          createInvoice={(payload) => createRentalInvoice(rentalInvoiceTarget.id, payload).then(r => r.data.invoice)}
          voidInvoiceFn={(id) => voidRentalInvoice(id)}
        />
      )}

      {/* 取消申請確認 */}
      {cancelTarget && (
        <Modal title="取消租借申請" onClose={() => setCancelTarget(null)}>
          <div style={{ fontSize:13, color:'#444', lineHeight:1.7, marginBottom:16 }}>
            確定取消 <strong>{cancelTarget.memberName}</strong> 的租借申請（{cancelTarget.pickupDate} ～ {cancelTarget.returnDate}）？<br/>
            取消後連動的待收款轉帳單將一併作廢。
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setCancelTarget(null)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
            <button onClick={doCancel} disabled={rowSaving}
              style={{ flex:1, height:40, borderRadius:9, background:'#C0392B', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{rowSaving?'處理中...':'確定取消'}</button>
          </div>
        </Modal>
      )}

      {/* 修改申請 */}
      {editTarget && (
        <Modal title={`修改租借申請 — ${editTarget.r.memberName}`} onClose={() => setEditTarget(null)}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
            <div>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>借出日期</label>
              <input type="date" value={editTarget.form.pickupDate}
                onChange={e => setEditTarget(t => ({ ...t, form:{ ...t.form, pickupDate:e.target.value } }))} style={inp}/>
            </div>
            <div>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>歸還日期</label>
              <input type="date" value={editTarget.form.returnDate}
                onChange={e => setEditTarget(t => ({ ...t, form:{ ...t.form, returnDate:e.target.value } }))} style={inp}/>
            </div>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>方案</label>
            <select value={editTarget.form.rentalType}
              onChange={e => setEditTarget(t => ({ ...t, form:{ ...t.form, rentalType:e.target.value } }))} style={inp}>
              <option value="weekend">週末方案</option>
              <option value="sevenDay">七天方案</option>
            </select>
          </div>
          <div style={{ marginBottom:14 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:6 }}>器材數量</label>
            {Object.entries(editTarget.form.quantities).map(([type, q]) => {
              const cfg = editTarget.settings?.[type] || {};
              return (
                <div key={type} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                  <span style={{ fontSize:13 }}><ItemIcon type={type} /> {cfg.name || type}</span>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <button onClick={() => setEditTarget(t => ({ ...t, form:{ ...t.form, quantities:{ ...t.form.quantities, [type]: Math.max(0, q-1) } } }))}
                      style={{ width:28, height:28, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', cursor:'pointer' }}>−</button>
                    <span style={{ width:20, textAlign:'center', fontWeight:600 }}>{q}</span>
                    <button onClick={() => setEditTarget(t => ({ ...t, form:{ ...t.form, quantities:{ ...t.form.quantities, [type]: q+1 } } }))}
                      style={{ width:28, height:28, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', cursor:'pointer' }}>＋</button>
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontSize:11, color:'#999', marginBottom:12 }}>儲存後租金/押金由系統依費率重新計算。</div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setEditTarget(null)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
            <button onClick={doEdit} disabled={rowSaving}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{rowSaving?'儲存中...':'儲存修改'}</button>
          </div>
        </Modal>
      )}

      {/* 員工備註（會員看不到） */}
      {payCorrId && <PaymentCorrectionModal kind="rental" id={payCorrId} onClose={() => setPayCorrId(null)} onDone={() => { loadAll(); }} />}
      {noteTarget && (
        <Modal title={`員工備註 — ${noteTarget.r.memberName}`} onClose={() => setNoteTarget(null)}>
          <div style={{ fontSize:12, color:'#854F0B', marginBottom:8 }}>此備註僅員工端可見，會員看不到。</div>
          <textarea value={noteTarget.text} onChange={e => setNoteTarget(t => ({ ...t, text:e.target.value }))}
            rows={4} placeholder="如：押金已收現金、器材狀況、特殊約定…"
            style={{ ...inp, height:'auto', padding:'10px 12px', resize:'vertical', fontFamily:'inherit' }}/>
          <div style={{ display:'flex', gap:8, marginTop:14 }}>
            <button onClick={() => setNoteTarget(null)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
            <button onClick={doSaveNote} disabled={rowSaving}
              style={{ flex:2, height:40, borderRadius:9, background:'#854F0B', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{rowSaving?'儲存中...':'儲存備註'}</button>
          </div>
        </Modal>
      )}

      {/* 退回押金確認 */}
      {depositTarget && (
        <Modal title="退回押金" onClose={() => setDepositTarget(null)}>
          <div style={{ fontSize:13, color:'#444', lineHeight:1.7, marginBottom:16 }}>
            確認退回 <strong>{depositTarget.memberName}</strong> 的押金 <strong style={{ color:'#8B1A1A' }}>NT${depositTarget.totalDeposit}</strong>？<br/>
            退回後此筆租借結案、移入歷史紀錄。
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:5 }}>押金退款方式（必選）</label>
            <select value={depositRefundMethod} onChange={e => setDepositRefundMethod(e.target.value)} style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', color:'#1a1a1a' }}>
                <option value="">請選擇…</option>
                <option value="cash">現金退回（自動寫入今日結帳「－押金退還」加減項）</option>
                <option value="transfer">轉帳退回（不影響結帳現金）</option>
              </select>
              {depositRefundMethod === 'cash' && <OpenDrawerButton />}
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setDepositTarget(null)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>返回</button>
            <button onClick={doReturnDeposit} disabled={rowSaving}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor:'pointer' }}>{rowSaving?'處理中...':'確認退回押金'}</button>
          </div>
        </Modal>
      )}

      {/* 費率設定 Modal */}
      {settingsModal && rentalSettings && (
        <Modal title="器材費率設定" onClose={() => setSettingsModal(false)}>
          {/* 押金可用付款方式（與器材費率一起儲存）：預設只能現金／轉帳；勾選線上付款＝押金也可線上付 */}
          <div style={{ background:'#FFF8E6', borderRadius:10, padding:14, marginBottom:12, border:'0.5px solid #F2DFA6' }}>
            <div style={{ fontWeight:600, fontSize:13, marginBottom:4 }}>💰 押金可用付款方式</div>
            <div style={{ fontSize:11, color:'#555', marginBottom:8, lineHeight:1.6 }}>
              預設只能現金或轉帳：會員線上付款（LINE Pay／街口）時只付租金，押金取件時以現金或轉帳另收，退押金也只退現金或轉帳。至少要保留現金或轉帳其中一種。若勾選線上付款方式，線上付款就會連押金一起收。
            </div>
            <div style={{ display:'flex', gap:14, flexWrap:'wrap' }}>
              {[['cash','現金'],['transfer','轉帳'],['linepay','LINE Pay'],['jkopay','街口支付']].map(([k,label]) => {
                const cur = rentalSettings.depositPaymentMethods || ['cash','transfer'];
                return (
                  <label key={k} style={{ fontSize:13, display:'flex', alignItems:'center', gap:5, cursor:'pointer' }}>
                    <input type="checkbox" checked={cur.includes(k)} onChange={e => setRentalSettings(rs => {
                      const base = rs.depositPaymentMethods || ['cash','transfer'];
                      const next = e.target.checked ? [...new Set([...base, k])] : base.filter(x => x !== k);
                      return { ...rs, depositPaymentMethods: next };
                    })} />{label}
                  </label>
                );
              })}
            </div>
          </div>
          {/* 抱石墊數量管制（與下方費率分開儲存，不會互相覆蓋） */}
          {stockForm && (
            <div style={{ background:'#EEF5FF', borderRadius:10, padding:14, marginBottom:12, border:'0.5px solid #C9D9F2' }}>
              <div style={{ fontWeight:600, fontSize:13, marginBottom:4 }}>🪨 抱石墊數量管制</div>
              <div style={{ fontSize:11, color:'#555', marginBottom:10, lineHeight:1.6 }}>
                各館「常態數量」＝不用提前預約就能借的張數（扣掉已借出、已預約的才是剩餘）；超過常態數量的預約須提前預約並標「需調度」；兩館合計不可超過「合計上限」（實體總張數，員工也不能略過）。儲存後立即生效，不影響已建立的預約。
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                {[['hc','新竹館常態數量（張）'],['sl','士林館常態數量（張）'],['max','兩館合計上限（張）'],['adv','超過常態須提前預約（天）']].map(([k,label]) => (
                  <div key={k}>
                    <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{label}</label>
                    <input type="number" min="0" style={inp} value={stockForm[k]} onChange={e => setStockForm(f => ({ ...f, [k]: e.target.value }))}/>
                  </div>
                ))}
              </div>
              <div style={{ fontSize:11, color:'#777', marginTop:8 }}>
                {stockInfo?.isCustom ? `目前為自訂設定${stockInfo.updatedByName ? `（${stockInfo.updatedByName} 於 ${dayjs(stockInfo.updatedAt).format('YYYY/MM/DD HH:mm')}）` : ''}` : '目前使用系統預設'}
                {stockInfo?.defaults ? `　預設：新竹 ${stockInfo.defaults.stockByGym['gym-hsinchu']}、士林 ${stockInfo.defaults.stockByGym['gym-shilin']}、合計 ${stockInfo.defaults.maxTotal}、提前 ${stockInfo.defaults.advanceDays} 天` : ''}
              </div>
              <div style={{ display:'flex', gap:8, marginTop:10 }}>
                <button onClick={handleSaveStock} disabled={stockSaving} style={{ flex:2, height:36, borderRadius:8, background:'#185FA5', color:'#fff', border:'none', fontSize:12, fontWeight:600, cursor:'pointer' }}>{stockSaving ? '處理中...' : '儲存數量設定'}</button>
                {stockInfo?.isCustom && <button onClick={handleResetStock} disabled={stockSaving} style={{ flex:1, height:36, borderRadius:8, background:'none', color:'#666', border:'0.5px solid #ccc', fontSize:12, cursor:'pointer' }}>恢復預設</button>}
              </div>
            </div>
          )}
          {Object.entries(rentalSettings).filter(([k]) => k !== 'updatedAt').map(([type, cfg]) => (
            cfg && typeof cfg === 'object' && cfg.name ? (
              <div key={type} style={{ background:'#FBF5F5', borderRadius:10, padding:14, marginBottom:12 }}>
                <div style={{ fontWeight:600, fontSize:13, marginBottom:10 }}><ItemIcon type={type} /> {cfg.name}{cfg.mode==='monthly' && <span style={{ fontSize:11, color:'#8A5A00', marginLeft:6 }}>月租{Array.isArray(cfg.gyms)&&cfg.gyms.length?`・限${cfg.gyms.map(g=>g==='gym-shilin'?'士林':g==='gym-hsinchu'?'新竹':g).join('、')}`:''}</span>}</div>
                {cfg.mode === 'monthly' ? (
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
                    {[1,3,6].map(m => (
                      <div key={m}>
                        <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{m} 個月 (NT$)</label>
                        <input type="number" style={inp} value={cfg.monthlyTiers?.[m]||0}
                          onChange={e => setRentalSettings(s => ({ ...s, [type]: { ...s[type], monthlyTiers: { ...(s[type].monthlyTiers||{}), [m]: Number(e.target.value) } } }))}/>
                      </div>
                    ))}
                  </div>
                ) : (
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
                  {[
                    { label:'週末租金/件', key:'weekendFee' },
                    { label:'七天租金/件', key:'sevenDayFee' },
                    { label:'押金/件', key:'deposit' },
                  ].map(({label, key}) => (
                    <div key={key}>
                      <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>{label} (NT$)</label>
                      <input type="number" style={inp} value={cfg[key]||0}
                        onChange={e => setRentalSettings(s => ({ ...s, [type]: { ...s[type], [key]: Number(e.target.value) } }))}/>
                    </div>
                  ))}
                </div>
                )}
                <div style={{ marginTop:8 }}>
                  <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>說明</label>
                  <input style={inp} value={cfg.description||''} onChange={e => setRentalSettings(s => ({ ...s, [type]: { ...s[type], description: e.target.value } }))}/>
                </div>
                <div style={{ marginTop:8 }}>
                  <label style={{ display:'flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:12 }}>
                    <input type="checkbox" checked={cfg.active !== false} onChange={e => setRentalSettings(s => ({ ...s, [type]: { ...s[type], active: e.target.checked } }))}/>
                    開放租借
                  </label>
                </div>
              </div>
            ) : null
          ))}
          <button onClick={handleSaveSettings} disabled={settingsSaving} style={{ width:'100%', height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer', marginTop:8 }}>
            {settingsSaving ? '儲存中...' : '儲存費率設定'}
          </button>
        </Modal>
      )}
    </div>
  );
}

function RentalCard({ r, onAction, onCancel, onEdit, onNote, onDeposit, onPayCorrect }) {
  const sl = STATUS[r.status] || STATUS.pending;
  const editable = ['pending', 'confirmed'].includes(r.status);
  return (
    <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:14 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:6 }}>
        <div>
          <div style={{ fontWeight:600, fontSize:14 }}>{r.memberName}</div>
          <div style={{ fontSize:12, color:'#666', marginTop:2 }}>
            {r.gymId==='gym-hsinchu'?'新竹館':'士林館'} ·
            {r.rentalType==='weekend'?' 週末方案':' 七天方案'}
          </div>
          <div style={{ fontSize:12, color:'#999', marginTop:2 }}>
            {r.pickupDate} ～ {r.returnDate}
          </div>
        </div>
        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
          <PayTag method={r.paymentMethod}/>
          <Tag type={sl.type}>{sl.label}</Tag>
        </div>
      </div>
      <div style={{ fontSize:12, color:'#666', marginBottom:8 }}>
        {r.items?.map(i => `${i.name}×${i.quantity}`).join('　')}
        {r.crashPadOverStock && <span style={{ marginLeft:8, fontSize:11, fontWeight:600, padding:'1px 7px', borderRadius:6, background:'#FFF1D6', color:'#B26A00' }}>⚠ 抱石墊超過常態數量，需調度</span>}
      </div>
      <div style={{ fontSize:12, color:'#8B1A1A', marginBottom:10 }}>
        租金 NT${r.totalRentalFee}　押金 NT${r.totalDeposit}
        {r.paymentMethod==='transfer' && r.bankLastFive && ` ｜ 末五碼 ${r.bankLastFive}`}
      </div>
      {r.feePaidOnline && r.status !== 'active' && r.status !== 'returned' && (
        <div style={{ fontSize:12, fontWeight:600, color:'#2D7D46', background:'#E6F4EB', borderRadius:8, padding:'6px 10px', marginBottom:10, textAlign:'left' }}>
          ✅ 租借費用已線上付款，尚需收取押金 NT${r.totalDeposit}
        </div>
      )}
      {r.staffNote && (
        <div style={{ fontSize:12, color:'#854F0B', background:'#FAEEDA', borderRadius:8, padding:'6px 10px', marginBottom:10, textAlign:'left' }}>
          📝 {r.staffNote}<span style={{ color:'#B08A4F', marginLeft:6 }}>（員工備註，會員看不到）</span>
        </div>
      )}
      <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
        {r.status === 'pending' && (
          <button onClick={() => onAction({ type:'confirm', rental:r })}
            style={{ height:28, padding:'0 14px', borderRadius:6, background:'#2D7D46', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>確認取件收款</button>
        )}
        {r.status === 'active' && (
          <button onClick={() => onAction({ type:'return', rental:r })}
            style={{ height:28, padding:'0 14px', borderRadius:6, background:'#185FA5', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>確認歸還</button>
        )}
        {r.status === 'returned' && !r.depositReturned && !r.depositDeductNote && onDeposit && (
          <button onClick={() => onDeposit(r)}
            style={{ height:28, padding:'0 14px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>💰 退回押金 NT${r.totalDeposit}</button>
        )}
        {editable && (
          <button onClick={() => onEdit(r)}
            style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#444', fontSize:12, cursor:'pointer' }}>修改</button>
        )}
        {editable && (
          <button onClick={() => onCancel(r)}
            style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #C0392B', color:'#C0392B', fontSize:12, cursor:'pointer' }}>取消申請</button>
        )}
        {r.status !== 'cancelled' && (
          <button onClick={() => onNote(r)}
            style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#854F0B', fontSize:12, cursor:'pointer' }}>📝 備註</button>
        )}
        {onPayCorrect && r.status !== 'cancelled' && (Number(r.totalRentalFee) > 0 || Number(r.totalDeposit) > 0) && (
          <button onClick={() => onPayCorrect(r.id)}
            style={{ height:28, padding:'0 12px', borderRadius:6, background:'#fff', border:'0.5px solid #E8D5D5', color:'#8B1A1A', fontSize:12, cursor:'pointer' }}>💳 更正收款</button>
        )}
        {r.depositReturned && <span style={{ fontSize:11, color:'#2D7D46' }}>✓ 押金已退回</span>}
      </div>
    </div>
  );
}
