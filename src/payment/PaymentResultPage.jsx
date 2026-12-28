// 付款結果頁（所有線上付款共用）：街口／LINE Pay 付完款，瀏覽器一律導回 /payment/result?paymentId=…
//
// 為什麼需要這一頁：真實金流是整頁導轉，回來時原本的付款元件早已被銷毀、不會再收到「付款成功」；
// 付款結果由後端（街口 server callback／LINE Pay return）權威判定。這頁只做三件事：
//   1) 查付款單狀態（輪詢；回到畫面或切回 App 時立刻重查，處理 iPhone 停在街口 App 的情況）
//   2) 成功 → 依 postPayActions 登記表決定下一步（入場自動出示 QR；其他顯示完成＋前往按鈕）
//   3) 失敗／取消／逾時／網路問題 → 明確說明，可重新確認，不會留下空白頁
import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { memberClient } from '../api/client';
import { tt } from '../utils/memberI18n';
import { getPostPayAction } from './postPayActions';

const POLL_MS = 2000;
const GIVE_UP_MS = 120000;           // 2 分鐘仍未確認 → 改顯示「仍在確認中」＋手動重查
const FAIL = ['failed', 'expired', 'cancelled'];

export default function PaymentResultPage() {
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const paymentId = sp.get('paymentId') || '';
  const [state, setState] = useState('checking'); // checking | paid | pending | failed | error | notfound
  const [payment, setPayment] = useState(null);
  const timerRef = useRef(null);
  const startRef = useRef(Date.now());
  const aliveRef = useRef(true);

  const check = useCallback(async () => {
    if (!paymentId) { setState('notfound'); return 'stop'; }
    try {
      const { data } = await memberClient.get(`/payments/${paymentId}`);
      if (!aliveRef.current) return 'stop';
      setPayment(data);
      if (data.status === 'paid') { setState('paid'); return 'stop'; }
      if (FAIL.includes(data.status)) { setState('failed'); return 'stop'; }
      setState(Date.now() - startRef.current > GIVE_UP_MS ? 'pending' : 'checking');
      return Date.now() - startRef.current > GIVE_UP_MS ? 'stop' : 'again';
    } catch (e) {
      if (!aliveRef.current) return 'stop';
      if (e.response?.status === 404) { setState('notfound'); return 'stop'; }
      setState('error');            // 網路／伺服器暫時錯誤：不代表沒付款，讓使用者重試
      return 'stop';
    }
  }, [paymentId]);

  const loop = useCallback(async () => {
    clearTimeout(timerRef.current);
    const r = await check();
    if (r === 'again' && aliveRef.current) timerRef.current = setTimeout(loop, POLL_MS);
  }, [check]);

  const recheck = useCallback(() => { startRef.current = Date.now(); setState('checking'); loop(); }, [loop]);

  useEffect(() => {
    aliveRef.current = true;
    loop();
    // 從街口 App／其他分頁切回來：立刻重查，不等下一次輪詢
    const onVisible = () => { if (document.visibilityState === 'visible') { clearTimeout(timerRef.current); loop(); } };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { aliveRef.current = false; clearTimeout(timerRef.current); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [loop]);

  const action = state === 'paid' ? getPostPayAction(payment) : null;
  // 自動模式（入場）：付款成功立即前往；按鈕仍會顯示作為保底（導轉失敗時可手動點）
  useEffect(() => {
    if (action?.mode === 'auto') navigate(action.to, { replace: true });
  }, [state]); // eslint-disable-line

  const box = { maxWidth: 420, margin: '0 auto', padding: '56px 24px', textAlign: 'center', minHeight: '100vh', background: '#F7F3F3' };
  const btn = { width: '100%', height: 46, borderRadius: 10, border: 'none', background: '#8B1A1A', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 12 };
  const ghost = { ...btn, background: '#fff', color: '#8B1A1A', border: '0.5px solid #8B1A1A', fontWeight: 500 };

  return (
    <div style={box}>
      {state === 'checking' && (<>
        <div style={{ fontSize: 40, marginBottom: 12 }}>⏳</div>
        <div style={{ fontSize: 16, fontWeight: 600, color: '#1a1a1a' }}>{tt('正在確認付款結果…', 'Checking your payment…', 'お支払い結果を確認しています…')}</div>
        <div style={{ fontSize: 13, color: '#888', marginTop: 8 }}>{tt('請稍候，不要關閉此頁。', 'Please wait and keep this page open.', 'このページを閉じずにお待ちください。')}</div>
        {payment?.provider === 'jkopay' && (
          <div style={{ fontSize: 12, color: '#8B5A00', background: '#FFF6E0', borderRadius: 8, padding: '8px 10px', marginTop: 14, lineHeight: 1.7 }}>
            {tt('若您還停留在街口 App，請在付款成功畫面按「完成」，就會回到這裡。', 'If you are still in the JKOPay app, tap “Done” on the success screen to return here.', 'まだ街口アプリにいる場合は、支払い完了画面で「完了」をタップするとここに戻ります。')}
          </div>
        )}
      </>)}

      {state === 'paid' && action && (<>
        <div style={{ fontSize: 44, marginBottom: 12 }}>✅</div>
        <div style={{ fontSize: 17, fontWeight: 700, color: '#2D7D46' }}>{tt(...action.done)}</div>
        <button style={btn} onClick={() => navigate(action.to, { replace: true })}>{tt(...action.button)}</button>
      </>)}

      {state === 'pending' && (<>
        <div style={{ fontSize: 40, marginBottom: 12 }}>🕐</div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{tt('付款結果仍在確認中', 'Still confirming your payment', 'お支払い結果を確認中です')}</div>
        <div style={{ fontSize: 13, color: '#888', marginTop: 8, lineHeight: 1.7 }}>
          {tt('如果您已經完成付款，通常 1～2 分鐘內會確認。請按下方按鈕重新確認；若始終沒有成功，請洽櫃檯，不要重複付款。',
              'If you have already paid, it usually confirms within 1–2 minutes. Tap below to check again. If it never succeeds, please contact the front desk — do not pay twice.',
              'すでにお支払い済みの場合、通常1〜2分で確認されます。下のボタンで再確認してください。確認できない場合は二重払いせずフロントへご連絡ください。')}
        </div>
        <button style={btn} onClick={recheck}>{tt('重新確認付款結果', 'Check again', '再確認する')}</button>
      </>)}

      {state === 'failed' && (<>
        <div style={{ fontSize: 40, marginBottom: 12 }}>⚠️</div>
        <div style={{ fontSize: 16, fontWeight: 600, color: '#A32D2D' }}>{tt('付款未完成', 'Payment not completed', 'お支払いが完了していません')}</div>
        <div style={{ fontSize: 13, color: '#888', marginTop: 8 }}>{tt('此筆付款已取消或失敗，沒有扣款。您可以回到上一頁重新選擇付款方式。', 'This payment was cancelled or failed and you were not charged. You can go back and choose a payment method again.', 'このお支払いはキャンセルまたは失敗しました。課金されていません。前の画面で支払い方法を選び直してください。')}</div>
        <button style={btn} onClick={() => navigate('/member/qr', { replace: true })}>{tt('回到入場頁', 'Back to entry', '入場画面へ')}</button>
        <button style={ghost} onClick={() => navigate('/member/home', { replace: true })}>{tt('回到首頁', 'Back to home', 'ホームへ')}</button>
      </>)}

      {state === 'error' && (<>
        <div style={{ fontSize: 40, marginBottom: 12 }}>📡</div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{tt('暫時無法確認付款結果', 'Unable to check the payment right now', '現在お支払い結果を確認できません')}</div>
        <div style={{ fontSize: 13, color: '#888', marginTop: 8, lineHeight: 1.7 }}>{tt('這是網路問題，並不表示付款失敗。請確認網路後重新確認；若已付款，請勿重複付款。', 'This is a network issue and does not mean the payment failed. Check your connection and try again; if you already paid, do not pay twice.', 'ネットワークの問題で、お支払い失敗を意味するものではありません。接続を確認して再度お試しください。支払い済みの場合は二重払いしないでください。')}</div>
        <button style={btn} onClick={recheck}>{tt('重新確認', 'Try again', '再確認')}</button>
        <button style={ghost} onClick={() => navigate('/member/home', { replace: true })}>{tt('回到首頁', 'Back to home', 'ホームへ')}</button>
      </>)}

      {state === 'notfound' && (<>
        <div style={{ fontSize: 40, marginBottom: 12 }}>❓</div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{tt('找不到這筆付款', 'Payment not found', 'このお支払いが見つかりません')}</div>
        <button style={btn} onClick={() => navigate('/member/home', { replace: true })}>{tt('回到首頁', 'Back to home', 'ホームへ')}</button>
      </>)}
    </div>
  );
}
