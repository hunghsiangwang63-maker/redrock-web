// 入場頁的「線上付款」區塊：只負責（1）判斷此次選擇能不能線上付（2）顯示入口與付款視窗
// （3）付款建立後交給共用的 PaymentFlow；付款完成後一律導到共用結果頁，不在這裡自己處理後續。
// 與其他收費頁（課程／體驗／租借／比賽／票券）用的是同一個 PaymentFlow、同一個結果頁。
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { memberClient } from '../api/client';
import PaymentFlow from '../components/PaymentFlow';
import { useOnlineFlowEnabled, useEnabledPayments } from '../utils/paymentMethods';
import { tt } from '../utils/memberI18n';
import { buildOnlinePayment } from './entryOrderRef';

export default function EntryOnlinePay({ gymId, selection, displayAmount, disabled, built: builtOverride = null }) {
  const navigate = useNavigate();
  const flowOn = useOnlineFlowEnabled('entry');
  const enabledPay = useEnabledPayments();
  const [open, setOpen] = useState(false);

  // 系統開了線上流程，且 LINE Pay 或街口至少一個啟用才顯示；其餘情況整塊不出現（維持原本櫃檯付款畫面）
  const anyOnline = !!(enabledPay.linepay || enabledPay.jkopay);
  if (!flowOn || !anyOnline) return null;
  const built = builtOverride || buildOnlinePayment({ gymId, ...selection });
  if (!built) return null;

  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>{built.orderType === 'rental_addon' ? tt('線上付款（付款後即完成補租，請到櫃檯領取器材）', 'Pay online (rental is added right after payment; pick up gear at the counter)', 'オンライン決済（支払い後すぐ追加レンタル完了。器材はフロントで受け取り）') : built.orderType === 'pass_renewal' ? tt('線上付款續約（付款後直接延長票期）', 'Pay online to renew (extends your pass right away)', 'オンライン決済で更新（支払い後すぐ有効期限が延長されます）') : tt('線上付款（付款後直接出示入場 QR）', 'Pay online (then show your entry QR)', 'オンライン決済（支払い後すぐ入場QRを表示）')}</div>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}
        style={{ width: '100%', height: 48, borderRadius: 12, border: 'none', background: '#8B1A1A', color: '#fff', fontSize: 15, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1 }}>
        {tt('LINE Pay／街口支付 線上付款', 'Pay with LINE Pay / JKOPay', 'LINE Pay／街口支付でオンライン決済')}
      </button>
      <div style={{ fontSize: 11.5, color: '#999', marginTop: 6, lineHeight: 1.6 }}>
        {built.orderType === 'rental_addon'
          ? tt('付款成功後系統立即把器材加到今天的入場紀錄，不需要再給櫃檯掃 QR 或另外收費。', 'After payment the gear is added to today\'s entry automatically — no QR scan or extra charge at the counter.', 'お支払い後、器材は本日の入場に自動で追加されます。フロントでのQR読み取りや追加料金は不要です。')
          : built.orderType === 'pass_renewal'
          ? tt('付款成功後票期立即延長，並回到入場頁繼續出示 QR（定期票免費入場）。', 'Your pass is extended right after payment, then you return to the entry page for your QR.', 'お支払い後すぐ定期券が延長され、入場ページに戻ってQRを表示します。')
            + (built.orderRef?.plan === 'installment' ? tt('分期續約線上只付首期，其餘各期日後繳款。', ' For installment renewals only the first payment is made online.', '分割更新はオンラインで初回分のみお支払いです。') : '')
          : tt('付款成功後系統會開出一張入場券並自動帶出 QR；若超過 30 天未使用，請洽櫃檯處理退款。', 'After payment an entry ticket is issued and your QR appears automatically. If unused for 30 days, contact the front desk for a refund.', 'お支払い後、入場券が発行されQRが自動表示されます。30日間未使用の場合はフロントへ返金をご依頼ください。')
            + (built.orderRef?.paymentPlan === 'installment' ? tt('分期購買線上只付首期，其餘各期日後繳款。', ' For installments only the first payment is made online.', '分割購入はオンラインで初回分のみお支払いです。') : '')}
      </div>
      {enabledPay.jkopay && (
        <div style={{ fontSize: 11.5, color: '#8B5A00', background: '#FFF6E0', borderRadius: 8, padding: '6px 10px', marginTop: 6, lineHeight: 1.6 }}>
          {tt('用街口付款：付款完成後，請在街口 App 按「完成」回到本頁，QR 才會自動出現。（若跳到登入畫面，請重新登入一次；已付款也可回到這裡，用綠色「已付款完成」按鈕出示 QR）','Paying with JKOPay: after paying, tap “Done” in the JKOPay app to return here and your QR will appear. (If you are sent to a login screen, just log in again. If you already paid, come back and use the green “Paid” button.)','街口支払いの場合：お支払い後、街口アプリで「完了」をタップするとこのページに戻りQRが表示されます。（ログイン画面が出たら、もう一度ログインしてください。お支払い済みの場合は戻って緑の「お支払い完了」ボタンをご利用ください）')}
        </div>
      )}
      {open && (
        <div onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 3000 }}>
          <div style={{ width: '100%', maxWidth: 480, background: '#fff', borderRadius: '16px 16px 0 0', padding: 20, maxHeight: '88vh', overflowY: 'auto' }}>
            <PaymentFlow
              client={memberClient}
              orderType={built.orderType}
              orderRef={built.orderRef}
              amount={displayAmount}
              gymId={gymId}
              onPaid={(p) => navigate(`/payment/result?paymentId=${encodeURIComponent(p.id)}`, { replace: true })}
              onCancel={() => setOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
