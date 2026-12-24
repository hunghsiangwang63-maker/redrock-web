// 付款完成後的「下一步」登記表（純資料，無畫面、無副作用，可單獨測試）。
// 所有線上付款（街口／LINE Pay）統一導到 /payment/result，結果頁依 orderType 查這張表決定：
//   - auto：付款成功後自動前往（入場 → 直接出示 QR）
//   - button：顯示完成訊息與一顆「前往…」按鈕（其餘收費項目）
// 新增收費項目（後端 orderHandlers 註冊新 orderType）時，只要在這裡加一行；沒登記的 orderType 一律走 DEFAULT。
// 文字都是 [中, 英, 日] 三元組，由畫面用 tt() 轉換。

export const POST_PAY_ACTIONS = {
  entry: {
    mode: 'auto',
    to: (p) => `/member/qr?resume=${encodeURIComponent(p.id)}`,
    done: ['付款完成，正在為您產生入場 QR…', 'Payment complete. Preparing your entry QR…', 'お支払い完了。入場QRを作成しています…'],
    button: ['已付款完成，點此出示入場 QR', 'Paid — tap to show entry QR', 'お支払い完了 — タップして入場QRを表示'],
  },
  course:       { mode: 'button', to: () => '/member/courses',      done: ['繳費完成，報名已確認！', 'Payment complete. Enrollment confirmed!', 'お支払い完了。お申し込みが確定しました！'], button: ['前往我的課程', 'Go to my courses', 'マイコースへ'] },
  experience:   { mode: 'button', to: () => '/member/experience',   done: ['繳費完成，預約已確認！', 'Payment complete. Booking confirmed!', 'お支払い完了。ご予約が確定しました！'], button: ['前往體驗預約', 'Go to my bookings', '予約一覧へ'] },
  competition:  { mode: 'button', to: () => '/member/competitions', done: ['繳費完成，報名已確認！', 'Payment complete. Registration confirmed!', 'お支払い完了。エントリーが確定しました！'], button: ['前往比賽報名', 'Go to competitions', '大会エントリーへ'] },
  rental:       { mode: 'button', to: () => '/member/rental',       done: ['付款完成，租借已確認！', 'Payment complete. Rental confirmed!', 'お支払い完了。レンタルが確定しました！'], button: ['前往器材租借', 'Go to equipment rental', '器材レンタルへ'] },
  rental_addon: { mode: 'button', to: () => '/member/home', done: ['付款完成，已加租器材！請向櫃檯領取', 'Payment complete — gear added! Please pick it up at the counter', 'お支払い完了。器材を追加しました！フロントで受け取ってください'], button: ['回到首頁', 'Back to home', 'ホームへ'] },
  pass:         { mode: 'button', to: () => '/member/passes',       done: ['付款完成，定期票已開通！', 'Payment complete. Your pass is active!', 'お支払い完了。定期券が有効になりました！'], button: ['前往我的票券', 'Go to my passes', 'マイチケットへ'] },
  pass_renewal: { mode: 'button', to: () => '/member/passes',       done: ['續約成功！', 'Renewal successful!', '更新が完了しました！'], button: ['前往我的票券', 'Go to my passes', 'マイチケットへ'] },
  installment:  { mode: 'button', to: () => '/member/passes',       done: ['繳款完成！', 'Payment received!', 'お支払いを受け付けました！'], button: ['前往我的票券', 'Go to my passes', 'マイチケットへ'] },
};

export const DEFAULT_POST_PAY = {
  mode: 'button', to: () => '/member/home',
  done: ['付款完成！', 'Payment complete!', 'お支払い完了！'], button: ['回到首頁', 'Back to home', 'ホームへ'],
};

// 取得某筆已付款的下一步；回傳 { mode, to(字串), done[3], button[3] }
export function getPostPayAction(payment) {
  const a = POST_PAY_ACTIONS[payment?.orderType] || DEFAULT_POST_PAY;
  // 付款單指定了回程頁（後端只允許站內 /member/ 路徑，例如入場頁續約附加付完款接著入場）→ 自動前往
  if (typeof payment?.returnTo === 'string' && payment.returnTo.startsWith('/member/'))
    return { mode: 'auto', to: payment.returnTo, done: a.done, button: a.button };
  return { mode: a.mode, to: a.to(payment || {}), done: a.done, button: a.button };
}
