// 入場頁的線上付款：把會員在入場頁的選擇轉成要建立的付款單（orderType＋orderRef）。純函式，可單獨測試。
// 金額一律由後端依 orderRef 權威重算，這裡不送金額；只送「選了什麼」。
//
// 兩種付款（共用同一個 PaymentFlow 與結果頁）：
//   A. orderType:'entry'（入場 pay-first，付款後開一張線上入場券，再兌換成 QR）
//      單次入場（成人／學生／兒童，可含友館／特約優惠、租借）、使用持有的優惠券、買優惠券、
//      買定期票（一次付清或分期，分期線上只付首期）
//   B. orderType:'pass_renewal'（續約附加）：已有定期票免費入場時順便續約；付款當下直接延長票期，
//      之後照一般免費入場出示 QR。分期續約線上只付首期。有加租借器材時改走櫃檯（租借款要同時收）。
// 不可線上付：黑卡／紅利／定期票／課程學員等免費入場本身（本來就不收費）。

export function buildOnlinePayment(sel = {}) {
  const { gymId, selectedEntry, selectedCard = null, rentShoes = false, rentChalk = false,
    partnerVendor = false, partnerVendorId = null, partnerGymMember = false, partnerGymId = null, passContractData = null,
    buyPassPlan = 'full', renewOptIn = false, renewPlan = 'full', renewalPassId = null } = sel;
  if (!selectedEntry) return null;

  // B. 續約附加（免費入場 + 勾選續約）
  if (selectedEntry.freeEntry) {
    if (!renewOptIn || !renewalPassId || rentShoes || rentChalk) return null;
    return {
      orderType: 'pass_renewal',
      orderRef: { passId: renewalPassId, plan: renewPlan === 'installment' ? 'installment' : 'full', skipContract: true, returnTo: '/member/qr' },
    };
  }
  if (renewOptIn) return null; // 付費入場又續約：維持櫃檯（兩筆款項合併收）

  // A. 入場 pay-first
  const type = selectedEntry.type;
  const kind = selectedEntry.kind;
  const base = { gymId, entryType: type, rentShoes: !!rentShoes, rentChalk: !!rentChalk };

  if (type === 'buy_pass') {
    if (!selectedEntry.buyPassTypeId || !passContractData?.portraitSignature) return null;
    const installment = buyPassPlan === 'installment';
    if (installment && !selectedEntry.installment?.enabled) return null;
    return { orderType: 'entry', orderRef: { ...base, buyPassTypeId: selectedEntry.buyPassTypeId,
      paymentPlan: installment ? 'installment' : 'full',
      passContractPortraitSignature: passContractData.portraitSignature,
      passContractGuardianSignature: passContractData.guardianSignature || null } };
  }
  if (type === 'buy_discount_card') return { orderType: 'entry', orderRef: base };
  if (kind === 'discountCard' || type === 'discount_card') {
    const cardId = selectedEntry.cardId || selectedCard;
    if (!cardId) return null;
    return { orderType: 'entry', orderRef: { ...base, entryType: 'discount_card', discountCardId: cardId, baseEntryType: selectedEntry.baseEntryType || null } };
  }
  if (kind === 'pay' && ['single_ticket', 'student_free', 'child_free'].includes(type)) {
    const ref = { ...base };
    if (partnerGymMember) { ref.partnerGymMember = true; if (partnerGymId) ref.partnerGymId = partnerGymId; }      // 友館與特約互斥，友館優先；資格由後端覆核
    else if (partnerVendor) { ref.partnerVendor = true; if (partnerVendorId) ref.partnerVendorId = partnerVendorId; }
    return { orderType: 'entry', orderRef: ref };
  }
  return null;
}

export const canPayOnline = (sel) => !!buildOnlinePayment(sel);
