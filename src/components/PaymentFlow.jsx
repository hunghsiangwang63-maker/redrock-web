/**
 * 統一線上付款流程元件
 *
 * 用法：
 *   <PaymentFlow client={memberClient} orderType="course" orderRef={{...}}
 *                amount={1500} gymId="gym-hsinchu"
 *                onPaid={(p)=>...} onCancel={()=>...} />
 *
 * 「該館有哪些付款方式」由後端 GET /payments/methods?gymId 決定（per-gym + per-gateway）：
 *   - 全域啟用某 gateway：後端 env PAYMENT_PROVIDERS
 *   - 啟用某館：填該館 paymentSettings 金鑰
 *   兩者皆無需改前端程式 → 分段開放 = 改設定。
 *
 * 流程：選付款方式 → POST /payments 建立 →
 *   - mock：顯示「模擬付款完成」→ POST /payments/mock/pay → 輪詢
 *   - 真實 gateway：導轉 paymentUrl，回來後輪詢 GET /payments/:id
 */
import { useState, useRef, useEffect, useCallback } from 'react';

// 「是否要開這個付款 Modal」改由各流程各自的開關決定：
// utils/paymentMethods.js 的 useOnlineFlowEnabled(flowKey)（見 docs/payment-integration-plan.md §11）。
// 實際可用方式仍以後端 /payments/methods 為準（per-gym + per-gateway 金鑰）。

const POLL_INTERVAL_MS = 2000;
const TERMINAL_FAIL = ['failed', 'expired', 'cancelled'];

const red = '#8B1A1A';
const border = '#E8D5D5';

const styles = {
  base: { height: 44, borderRadius: 10, border: 'none', fontSize: 14, fontWeight: 500, cursor: 'pointer' },
  primary: { background: red, color: '#fff' },
  method: { background: '#fff', border: `1.5px solid ${border}`, color: '#1a1a1a' },
  ghost: { background: 'none', border: `0.5px solid ${border}`, color: '#666' },
  hint: { textAlign: 'center', color: '#999', padding: 24 },
};
const btn = (...parts) => Object.assign({}, styles.base, ...parts);

/**
 * 付款狀態機（select → creating → awaiting → paid/error）。
 * 把資料載入、建立付款、輪詢與取消集中於此，元件只負責呈現。
 *
 * autoProvider（選填）：呼叫端在打開這個元件「之前」就已經讓使用者選過付款方式時帶入
 * （目前僅入場 QR 流程用到——「選擇入場方案」那一步的付款方式清單本身就含 jkopay，選了才
 * 開這個 Modal，若這裡又要求使用者從一個只有一個選項的清單裡再點一次，等於選兩次才會真的
 * 導轉付款頁，體感是「選了街口卻沒反應」。帶入 autoProvider 時，methods 載入完成且清單裡
 * 確實有這個 provider，就跳過 SelectStage 直接呼叫 startPayment，不需要使用者手動再點一次；
 * 若清單裡沒有這個 provider（如尚未設定金鑰），維持原本的手動選擇畫面，不會卡住。其餘 4 個
 * 呼叫端（課程/體驗/租借/比賽）本來就是先開這個 Modal 才選付款方式，不受影響、不用改。
 */
function usePaymentFlow({ client, orderType, orderRef, amount, gymId, onPaid, onCancel, returnUrls, autoProvider }) {
  const [stage, setStage] = useState('select'); // select | creating | awaiting | paid | error
  const [methods, setMethods] = useState(null);  // null=載入中, []=無, [...]=可用
  const [payment, setPayment] = useState(null);
  const [msg, setMsg] = useState('');
  const pollRef = useRef(null);
  const autoTriedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    client.get('/payments/methods', { params: { gymId } })
      .then(r => { if (alive) setMethods(r.data.methods || []); })
      .catch(() => { if (alive) setMethods([]); });
    return () => { alive = false; clearInterval(pollRef.current); };
  }, [client, gymId]);

  const poll = useCallback((paymentId) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const { data } = await client.get(`/payments/${paymentId}`);
        if (data.status === 'paid') {
          clearInterval(pollRef.current);
          setStage('paid');
          onPaid && onPaid(data);
        } else if (TERMINAL_FAIL.includes(data.status)) {
          clearInterval(pollRef.current);
          setMsg('付款未完成，請重試'); setStage('error');
        }
      } catch (e) { /* 暫時性錯誤，繼續輪詢 */ }
    }, POLL_INTERVAL_MS);
  }, [client, onPaid]);

  const startPayment = useCallback(async (provider) => {
    setStage('creating'); setMsg('');
    try {
      // ⚠️ 真實 gateway（jkopay/linepay/taiwanpay）用整頁導轉付款，回來時是全新的頁面載入——
      // 這個元件實例（含下方 poll 輪詢）早已被銷毀，onPaid 永遠不會被呼叫。真正的付款結果一律
      // 由後端 result_url/confirmUrl webhook（server-to-server，與此處無關）權威判定；這裡的
      // returnUrls 純粹是「使用者付完款後瀏覽器要導去哪個真實存在的頁面」，預設回到目前這一頁
      // （呼叫端若需要導到別的網址/帶查詢參數，可自行傳入 returnUrls 覆寫）。之前未帶此欄位時，
      // 後端 adapter 會 fallback 到一個前端根本沒有對應路由的網址（如 /payment/cancel），導致
      // 使用者付完款後被導到空白頁、卡住看不到任何後續步驟（2026-08-22 街口正式上線首次真人
      // 測試發現）。
      const rUrls = returnUrls || { cancelUrl: window.location.href };
      const { data } = await client.post('/payments', { provider, orderType, orderRef, gymId, amount, returnUrls: rUrls });
      setPayment(data);
      setStage('awaiting');
      if (provider !== 'mock' && data.paymentUrl) {
        window.location.href = data.paymentUrl; // 真實 gateway：導轉
      }
      poll(data.paymentId);
    } catch (err) {
      setMsg(err.response?.data?.message || '建立付款失敗'); setStage('error');
    }
  }, [client, orderType, orderRef, gymId, amount, poll, returnUrls]);

  // methods 載入完成、清單裡確實有 autoProvider 這個選項、且還沒自動觸發過 → 直接呼叫
  // startPayment，跳過 SelectStage 手動再點一次（見上方 autoProvider 說明）。只在 stage 仍是
  // 'select' 時觸發，避免使用者已經取消/已在進行中時被重複觸發。
  useEffect(() => {
    if (!autoProvider || autoTriedRef.current) return;
    if (!methods || stage !== 'select') return;
    if (!methods.some(m => m.key === autoProvider)) return;
    autoTriedRef.current = true;
    startPayment(autoProvider);
  }, [autoProvider, methods, stage, startPayment]);

  const simulatePay = useCallback(async () => {
    try {
      await client.post('/payments/mock/pay', { paymentId: payment.paymentId });
    } catch (err) {
      setMsg('模擬付款失敗'); setStage('error');
    }
  }, [client, payment]);

  const cancel = useCallback(() => {
    clearInterval(pollRef.current);
    onCancel && onCancel();
  }, [onCancel]);

  const retry = useCallback(() => setStage('select'), []);

  return { stage, methods, payment, msg, startPayment, simulatePay, cancel, retry };
}

function SelectStage({ methods, onPick, onCancel, canCancel }) {
  if (methods === null) return <div style={styles.hint}>載入付款方式…</div>;

  if (methods.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: 12 }}>
        <div style={{ color: '#666', marginBottom: 14, fontSize: 13 }}>此館目前無可用線上付款，請改用匯款。</div>
        <button onClick={onCancel} style={btn({ width: '100%' }, styles.primary)}>關閉</button>
      </div>
    );
  }

  return (
    <>
      <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>選擇付款方式</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8 }}>
        {methods.map(m => (
          <button key={m.key} onClick={() => onPick(m.key)} style={btn(styles.method)}>
            {m.icon} {m.label}
          </button>
        ))}
      </div>
      {canCancel && (
        <button onClick={onCancel} style={btn({ width: '100%', marginTop: 14 }, styles.ghost)}>取消</button>
      )}
    </>
  );
}

function AwaitingStage({ payment, onSimulate, onCancel }) {
  return (
    <div style={{ textAlign: 'center', padding: 12 }}>
      {payment?.provider === 'mock' ? (
        <>
          <div style={{ fontSize: 13, color: '#666', marginBottom: 14 }}>🧪 測試模式：點擊下方按鈕模擬使用者完成付款</div>
          <button onClick={onSimulate} style={btn({ width: '100%' }, styles.primary)}>模擬付款完成</button>
        </>
      ) : (
        <div style={{ color: '#999', padding: 12 }}>等待付款完成…（請於開啟的付款頁完成付款）</div>
      )}
      <button onClick={onCancel} style={btn({ width: '100%', marginTop: 12 }, styles.ghost)}>取消</button>
    </div>
  );
}

export default function PaymentFlow(props) {
  const { amount, onCancel, client, orderType, orderRef } = props;
  const { stage, methods, payment, msg, startPayment, simulatePay, cancel, retry } = usePaymentFlow(props);
  // 應付金額以後端為準：先向後端試算（與建立付款同一個算法）；試算失敗才用呼叫端傳入的金額。
  // 付款單建立後再以付款單金額為準，確保「畫面顯示＝實際扣款」。
  const [quoted, setQuoted] = useState(null);
  const refKey = JSON.stringify(orderRef || {});
  useEffect(() => {
    let alive = true;
    client.post('/payments/quote', { orderType, orderRef })
      .then(r => { if (alive && Number(r.data?.amount) > 0) setQuoted(Number(r.data.amount)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [client, orderType, refKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownAmount = payment?.amount ?? quoted ?? amount;

  return (
    <div style={{ padding: 4 }}>
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 12, color: '#666' }}>應付金額</div>
        <div style={{ fontSize: 26, fontWeight: 700, color: red }}>NT${Number(shownAmount || 0).toLocaleString()}</div>
      </div>

      {stage === 'select' && (
        <SelectStage methods={methods} onPick={startPayment} onCancel={cancel} canCancel={!!onCancel} />
      )}

      {stage === 'creating' && <div style={styles.hint}>建立付款中…</div>}

      {stage === 'awaiting' && (
        <AwaitingStage payment={payment} onSimulate={simulatePay} onCancel={cancel} />
      )}

      {stage === 'paid' && (
        <div style={{ textAlign: 'center', padding: 24, color: '#2D7D46', fontWeight: 600 }}>✅ 付款成功</div>
      )}

      {stage === 'error' && (
        <div style={{ textAlign: 'center', padding: 16 }}>
          <div style={{ color: '#A32D2D', marginBottom: 14 }}>{msg || '發生錯誤'}</div>
          <button onClick={retry} style={btn({ width: '100%' }, styles.primary)}>重試</button>
        </div>
      )}
    </div>
  );
}
