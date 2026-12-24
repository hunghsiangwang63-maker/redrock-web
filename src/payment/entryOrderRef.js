// 入場線上付款：把會員在入場頁的選擇轉成後端 orderType:'entry' 的 orderRef（純函式，可單獨測試）。
// 金額一律由後端依 orderRef 權威重算，這裡不送金額；只送「選了什麼」。
//
// 哪些選擇可以線上付：
//   - pay（單次入場：成人／學生／兒童，可含友館／特約優惠、租借）
//   - discountCard（使用已持有的優惠折扣券入場，付差額）
//   - buy_discount_card（購買優惠折扣券）
//   - buy_pass（購買定期票，僅一次付清；須已簽合約）
// 不可線上付（維持櫃檯）：免費入場（黑卡、紅利、定期票、課程學員、單次券）、續約附加、定期票分期。

export function canPayOnline({ selectedEntry, selectedCard = null, renewOptIn = false, buyPassPlan = 'full', passContractData = null } = {}) {
  if (!selectedEntry || selectedEntry.freeEntry) return false;
  if (renewOptIn) return false;
  const kind = selectedEntry.kind;
  const type = selectedEntry.type;
  if (type === 'buy_pass') {
    if (buyPassPlan !== 'full') return false;
    if (!passContractData?.portraitSignature) return false;
    return !!selectedEntry.buyPassTypeId;
  }
  if (type === 'buy_discount_card') return true;
  if (kind === 'discountCard' || type === 'discount_card') return !!(selectedEntry.cardId || selectedCard);
  return kind === 'pay' && ['single_ticket', 'student_free', 'child_free'].includes(type);
}

export function buildEntryOrderRef({ gymId, selectedEntry, selectedCard = null, rentShoes = false, rentChalk = false,
  partnerVendor = false, partnerGymMember = false, passContractData = null }) {
  const type = selectedEntry.type;
  const ref = { gymId, entryType: type, rentShoes: !!rentShoes, rentChalk: !!rentChalk };
  if (type === 'buy_pass') {
    ref.buyPassTypeId = selectedEntry.buyPassTypeId;
    ref.passContractPortraitSignature = passContractData?.portraitSignature || null;
    ref.passContractGuardianSignature = passContractData?.guardianSignature || null;
  } else if (type === 'discount_card' || selectedEntry.kind === 'discountCard') {
    ref.entryType = 'discount_card';
    ref.discountCardId = selectedEntry.cardId || selectedCard;
    ref.baseEntryType = selectedEntry.baseEntryType || null;
  } else if (type !== 'buy_discount_card') {
    // 單次入場：優惠申報（後端權威覆核資格）
    if (partnerGymMember) ref.partnerGymMember = true;
    else if (partnerVendor) ref.partnerVendor = true;
  }
  return ref;
}
