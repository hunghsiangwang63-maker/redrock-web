// 「已線上付款、尚未使用」的入場券相關純函式（驗票結果 verifyResult 的資料形狀，見後端 checkin/verify.js）。

// 從驗票結果挑出線上付款開出的未使用入場券（source==='online-entry'）；最新的排前面
export function findOnlinePaidTickets(verifyResult) {
  const list = verifyResult?.instruments?.singleEntryTicket?.tickets || [];
  return list
    .filter(t => t && t.source === 'online-entry')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

// 用某張券產生「使用單次入場券」的入場選擇（與入場頁 buildMethods 的 ticket 方案形狀一致）
export function buildTicketEntry(ticket) {
  return {
    kind: 'ticket', type: 'single_entry_ticket', freeEntry: true,
    instrumentKind: 'singleEntryTicket', cardId: ticket.id,
  };
}

// 付款結果頁帶回入場頁的續接資訊：由付款單取出票券 id（relatedId）與入場人員／場館
export function buildResumeInfo(payment) {
  if (!payment || payment.status !== 'paid' || payment.orderType !== 'entry' || !payment.relatedId) return null;
  return { ticketId: payment.relatedId, memberId: payment.memberId || null, gymId: payment.gymId || null };
}
