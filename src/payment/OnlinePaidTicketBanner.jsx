// 保底入口：會員有「已線上付款、尚未使用」的入場券時，在入場頁最上方提示並提供一鍵出示 QR。
// 用途：iPhone 付完款停在街口 App、沒回到網頁時，下次打開 App 仍能直接拿到 QR。
import { tt } from '../utils/memberI18n';

export default function OnlinePaidTicketBanner({ tickets, onShow, disabled }) {
  if (!tickets || tickets.length === 0) return null;
  const t0 = tickets[0];
  return (
    <div style={{ margin: '14px 20px 0', background: '#EAF6EE', border: '1.5px solid #9BD3AE', borderRadius: 12, padding: '12px 14px', textAlign: 'left' }}>
      <div style={{ fontWeight: 700, fontSize: 14, color: '#2D7D46' }}>{tt('您有一張已付款的入場券', 'You have a paid entry ticket', 'お支払い済みの入場券があります')}</div>
      <div style={{ fontSize: 12, color: '#4d6b57', marginTop: 4 }}>
        {tt('不需要再付款，直接出示 QR 給工作人員即可。', 'No need to pay again — just show the QR to staff.', '再度のお支払いは不要です。QRをスタッフにご提示ください。')}
        {tickets.length > 1 ? tt(`（共 ${tickets.length} 張）`, ` (${tickets.length} tickets)`, `（計${tickets.length}枚）`) : ''}
      </div>
      <button type="button" disabled={disabled} onClick={() => onShow(t0)}
        style={{ width: '100%', height: 44, marginTop: 10, borderRadius: 10, border: 'none', background: '#2D7D46', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
        {tt('已付款完成，點此出示入場 QR', 'Paid — tap to show entry QR', 'お支払い完了 — タップして入場QRを表示')}
      </button>
    </div>
  );
}
