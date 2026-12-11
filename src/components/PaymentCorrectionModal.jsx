import { useEffect, useState } from 'react';
import Modal from './Modal';
import { getPaymentCorrectionContext, previewPaymentCorrection, applyPaymentCorrection } from '../api/paymentCorrections';

// 非入場收款「更正收款」（比賽／課程／體驗／器材租借，管理員限定）：
// 更正已確認收款的「付款方式」與「實收金額」，並同步更正訂單、轉帳單、營收交易、發票付款方式、
// 結帳的現金補入加減項與該日結帳快照（已結帳者一併更正預期現金與差異，舊值留在修改紀錄）。
// 流程：改欄位 → 「預覽影響」看會動到什麼 → 填原因 → 「確認更正」。
const METHODS = [['cash', '現金'], ['transfer', '轉帳'], ['linepay', 'LinePay'], ['jkopay', '街口'], ['taiwanpay', '台灣Pay']];
const errMsg = (e, fb) => e?.response?.data?.message || fb;

export default function PaymentCorrectionModal({ kind, id, onClose, onDone }) {
  const [ctx, setCtx] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [method, setMethod] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    let alive = true;
    getPaymentCorrectionContext(kind, id)
      .then(r => { if (!alive) return; setCtx(r.data); setMethod(r.data.method || ''); setAmount(String(r.data.amount ?? '')); })
      .catch(e => alive && setLoadErr(errMsg(e, '讀取失敗')));
    return () => { alive = false; };
  }, [kind, id]);

  const methodChanged = ctx && method && method !== ctx.method;
  const amountChanged = ctx && ctx.amountEditable && amount !== '' && Number(amount) !== Number(ctx.amount);
  const body = () => ({
    kind, id,
    ...(methodChanged ? { paymentMethod: method } : {}),
    ...(amountChanged ? { amount: Number(amount) } : {}),
  });
  const changed = methodChanged || amountChanged;
  // 改了任何欄位，舊的預覽就失效
  useEffect(() => { setPreview(null); setError(''); }, [method, amount]);

  const doPreview = async () => {
    setBusy(true); setError('');
    try { const r = await previewPaymentCorrection(body()); setPreview(r.data); }
    catch (e) { setError(errMsg(e, '預覽失敗')); }
    finally { setBusy(false); }
  };
  const doApply = async () => {
    if (!reason.trim()) { setError('請填寫更正原因'); return; }
    if (!window.confirm('確定要更正這筆收款？帳務與已結帳的結帳紀錄會一併更正。')) return;
    setBusy(true); setError('');
    try { const r = await applyPaymentCorrection({ ...body(), reason: reason.trim() }); setDone(r.data); onDone?.(r.data); }
    catch (e) { setError(errMsg(e, '更正失敗')); }
    finally { setBusy(false); }
  };

  const box = { background: '#F8F5F5', borderRadius: 8, padding: '8px 12px', fontSize: 12, color: '#444', lineHeight: 1.7, marginBottom: 10 };
  const inp = { width: '100%', height: 36, borderRadius: 8, border: '1px solid #E8D5D5', padding: '0 10px', fontSize: 13, boxSizing: 'border-box' };
  const lab = { fontSize: 12, color: '#666', margin: '10px 0 4px' };
  const SettleLines = ({ list }) => (list || []).map((s, i) => (
    <div key={i} style={{ fontSize: 12, color: '#444' }}>
      {s.date}（{s.status === 'settled' ? '已結帳' : s.created ? '新建暫存' : '未結帳'}）
      {s.deferredFrom ? `　原收款日 ${s.deferredFrom}` : ''}
      {s.settled ? `：預期現金 ${s.expectedBefore}→${s.expectedAfter}，差異 ${s.differenceBefore}→${s.differenceAfter}` : `：結帳加減項 ${s.delta >= 0 ? '+' : ''}${s.delta}`}
    </div>
  ));

  return (
    <Modal title={`更正收款${ctx ? ` · ${ctx.kindLabel}` : ''}`} onClose={onClose} width={520}>
      {loadErr && <div style={{ ...box, background: '#FCEBEB', color: '#A32D2D' }}>{loadErr}</div>}
      {!ctx && !loadErr && <div style={{ fontSize: 13, color: '#888' }}>載入中…</div>}
      {ctx && !done && (<>
        <div style={box}>
          <div><b>{ctx.memberName || '—'}</b>　{ctx.itemName}</div>
          <div>目前：{ctx.methodLabel || '—'}　實收 NT${ctx.amount}　收款日 {ctx.payDate}</div>
          <div>營收交易 {ctx.transactions.length} 筆{ctx.invoices ? `　已開發票 ${ctx.invoices} 張` : ''}</div>
          {ctx.adjustments.length > 0 && (
            <div>對應結帳加減項：{ctx.adjustments.map(a => `${a.type} ${a.amount}（${a.date}，${a.status === 'settled' ? '已結帳' : '未結帳'}）`).join('、')}</div>
          )}
        </div>
        {ctx.warnings.map((w, i) => <div key={i} style={{ ...box, background: '#FFF8E6', color: '#854F0B' }}>⚠️ {w}</div>)}

        <div style={lab}>付款方式</div>
        <select value={method} onChange={e => setMethod(e.target.value)} style={inp}>
          {!METHODS.some(m => m[0] === ctx.method) && ctx.method && <option value={ctx.method}>{ctx.methodLabel || ctx.method}（目前）</option>}
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}{v === ctx.method ? '（目前）' : ''}</option>)}
        </select>

        <div style={lab}>實收金額</div>
        <input type="number" min="0" value={amount} disabled={!ctx.amountEditable} onChange={e => setAmount(e.target.value)} style={{ ...inp, background: ctx.amountEditable ? '#fff' : '#F2F2F2' }} />
        <div style={{ fontSize: 11, color: '#999', marginTop: 3 }}>{ctx.amountNote}</div>

        <div style={lab}>更正原因（必填，會留在稽核紀錄）</div>
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="例：櫃檯誤選現金，實際為轉帳"
          style={{ ...inp, height: 'auto', padding: '8px 10px', fontFamily: 'inherit' }} />

        {error && <div style={{ ...box, background: '#FCEBEB', color: '#A32D2D', marginTop: 10 }}>{error}</div>}

        {preview && (
          <div style={{ ...box, marginTop: 10, background: '#EEF6F0' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>確認後會做這些事：</div>
            {preview.steps.map((s, i) => <div key={i}>・{s}</div>)}
            <SettleLines list={preview.settlements} />
            {preview.warnings.map((w, i) => <div key={i} style={{ color: '#854F0B' }}>⚠️ {w}</div>)}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button onClick={doPreview} disabled={busy || !changed}
            style={{ flex: 1, height: 40, borderRadius: 9, background: '#fff', color: '#8B1A1A', border: '1px solid #8B1A1A', fontSize: 13, cursor: changed && !busy ? 'pointer' : 'default', opacity: changed ? 1 : .5 }}>
            {busy && !preview ? '處理中…' : '預覽影響'}
          </button>
          <button onClick={doApply} disabled={busy || !changed || !preview}
            style={{ flex: 1, height: 40, borderRadius: 9, background: '#8B1A1A', color: '#fff', border: 'none', fontSize: 13, cursor: changed && preview && !busy ? 'pointer' : 'default', opacity: changed && preview ? 1 : .5 }}>
            確認更正
          </button>
        </div>
        {!changed && <div style={{ fontSize: 11, color: '#999', marginTop: 6 }}>請先修改付款方式或實收金額</div>}
        {changed && !preview && <div style={{ fontSize: 11, color: '#999', marginTop: 6 }}>請先按「預覽影響」確認會動到哪些帳務</div>}
      </>)}
      {done && (
        <div>
          <div style={{ ...box, background: '#EEF6F0' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>✅ 已更正</div>
            {done.steps.map((s, i) => <div key={i}>・{s}</div>)}
            <SettleLines list={done.settlements} />
            {done.warnings.map((w, i) => <div key={i} style={{ color: '#854F0B' }}>⚠️ {w}</div>)}
          </div>
          <button onClick={onClose} style={{ width: '100%', height: 40, borderRadius: 9, background: '#8B1A1A', color: '#fff', border: 'none', fontSize: 13, cursor: 'pointer' }}>關閉</button>
        </div>
      )}
    </Modal>
  );
}
