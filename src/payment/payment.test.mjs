import test from 'node:test';
import assert from 'node:assert/strict';
import { getPostPayAction, POST_PAY_ACTIONS, DEFAULT_POST_PAY } from './postPayActions.js';
import { buildOnlinePayment } from './entryOrderRef.js';
import { findOnlinePaidTickets, buildTicketEntry, buildResumeInfo } from './onlineTicket.js';

test('入場付款成功 → 自動前往入場頁並帶 resume', () => {
  const a = getPostPayAction({ id: 'p1', orderType: 'entry' });
  assert.equal(a.mode, 'auto');
  assert.equal(a.to, '/member/qr?resume=p1');
});
test('其他收費：顯示完成＋前往按鈕；未登記的 orderType 走預設', () => {
  for (const k of ['course','experience','competition','rental','pass','pass_renewal','installment']) {
    const a = getPostPayAction({ id: 'x', orderType: k });
    assert.equal(a.mode, 'button'); assert.ok(a.to.startsWith('/member/')); assert.equal(a.done.length, 3); assert.equal(a.button.length, 3);
  }
  const d = getPostPayAction({ id: 'x', orderType: 'unknown_new_type' });
  assert.equal(d.to, '/member/home'); assert.deepEqual(d.done, DEFAULT_POST_PAY.done);
  assert.equal(getPostPayAction(null).to, '/member/home');
});
test('登記表每一項三語齊全', () => {
  for (const [k, a] of Object.entries(POST_PAY_ACTIONS)) { assert.equal(a.done.length, 3, k); assert.equal(a.button.length, 3, k); }
});

const payEntry = { kind: 'pay', type: 'single_ticket', freeEntry: false, requiresPayment: true };
test('buildOnlinePayment：單次入場（含優惠申報、租借）', () => {
  assert.deepEqual(buildOnlinePayment({ gymId: 'g', selectedEntry: payEntry, rentShoes: true }),
    { orderType: 'entry', orderRef: { gymId: 'g', entryType: 'single_ticket', rentShoes: true, rentChalk: false } });
  for (const t of ['student_free', 'child_free']) assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: { ...payEntry, type: t } }).orderRef.entryType, t);
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: payEntry, partnerGymMember: true, partnerVendor: true }).orderRef.partnerVendor, undefined, '友館與特約互斥');
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: payEntry, partnerVendor: true }).orderRef.partnerVendor, true);
  assert.equal('amount' in buildOnlinePayment({ gymId: 'g', selectedEntry: payEntry }).orderRef, false, '金額不由前端送');
});
test('buildOnlinePayment：免費入場（黑卡、紅利、定期票等）本身不可線上付', () => {
  assert.equal(buildOnlinePayment({ selectedEntry: { kind: 'blackCard', type: 'black_card', freeEntry: true } }), null);
  assert.equal(buildOnlinePayment({ selectedEntry: { kind: 'free', type: 'pass', freeEntry: true } }), null);
  assert.equal(buildOnlinePayment({ selectedEntry: null }), null);
  assert.equal(buildOnlinePayment({ selectedEntry: payEntry, renewOptIn: true }), null, '付費入場又續約維持櫃檯');
});
test('buildOnlinePayment：使用優惠券、買優惠券', () => {
  const dc = buildOnlinePayment({ gymId: 'g', selectedEntry: { kind: 'discountCard', type: 'discount_card', baseEntryType: 'student_free', cardId: 'c1' } });
  assert.equal(dc.orderRef.entryType, 'discount_card'); assert.equal(dc.orderRef.discountCardId, 'c1'); assert.equal(dc.orderRef.baseEntryType, 'student_free');
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: { kind: 'discountCard', type: 'discount_card' } }), null);
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: { kind: 'discountCard', type: 'discount_card' }, selectedCard: 'c2' }).orderRef.discountCardId, 'c2');
  assert.deepEqual(buildOnlinePayment({ gymId: 'g', selectedEntry: { kind: 'buy', type: 'buy_discount_card' } }), { orderType: 'entry', orderRef: { gymId: 'g', entryType: 'buy_discount_card', rentShoes: false, rentChalk: false } });
});
test('buildOnlinePayment：買定期票（一次付清／分期，需已簽合約）', () => {
  const bp = { kind: 'buyPass', type: 'buy_pass', buyPassTypeId: 'pt1', installment: { enabled: true } };
  const sig = { portraitSignature: 'S1', guardianSignature: 'S2' };
  const full = buildOnlinePayment({ gymId: 'g', selectedEntry: bp, buyPassPlan: 'full', passContractData: sig });
  assert.equal(full.orderRef.paymentPlan, 'full'); assert.equal(full.orderRef.passContractPortraitSignature, 'S1'); assert.equal(full.orderRef.passContractGuardianSignature, 'S2');
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: bp, buyPassPlan: 'installment', passContractData: sig }).orderRef.paymentPlan, 'installment');
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: { ...bp, installment: { enabled: false } }, buyPassPlan: 'installment', passContractData: sig }), null);
  assert.equal(buildOnlinePayment({ gymId: 'g', selectedEntry: bp, passContractData: null }), null);
});
test('buildOnlinePayment：續約附加（免費入場＋續約）→ pass_renewal，有租借則不可', () => {
  const free = { kind: 'free', type: 'pass', freeEntry: true };
  assert.deepEqual(buildOnlinePayment({ selectedEntry: free, renewOptIn: true, renewalPassId: 'p1', renewPlan: 'full' }),
    { orderType: 'pass_renewal', orderRef: { passId: 'p1', plan: 'full', skipContract: true, returnTo: '/member/qr' } });
  assert.equal(buildOnlinePayment({ selectedEntry: free, renewOptIn: true, renewalPassId: 'p1', renewPlan: 'installment' }).orderRef.plan, 'installment');
  assert.equal(buildOnlinePayment({ selectedEntry: free, renewOptIn: false, renewalPassId: 'p1' }), null);
  assert.equal(buildOnlinePayment({ selectedEntry: free, renewOptIn: true, renewalPassId: null }), null);
  assert.equal(buildOnlinePayment({ selectedEntry: free, renewOptIn: true, renewalPassId: 'p1', rentShoes: true }), null);
});
test('付款單帶 returnTo → 自動回到該頁；非站內路徑忽略', () => {
  const a = getPostPayAction({ id: 'x', orderType: 'pass_renewal', returnTo: '/member/qr' });
  assert.equal(a.mode, 'auto'); assert.equal(a.to, '/member/qr');
  assert.equal(getPostPayAction({ id: 'x', orderType: 'pass_renewal', returnTo: 'https://evil.com' }).to, '/member/passes');
  assert.equal(getPostPayAction({ id: 'x', orderType: 'pass_renewal' }).mode, 'button');
});
test('線上已付款券：只挑 source=online-entry，最新在前；續接資訊只認已付款入場', () => {
  const vr = { instruments: { singleEntryTicket: { tickets: [
    { id: 'a', source: 'online-entry', createdAt: '2026-12-01' }, { id: 'b', source: null }, { id: 'c', source: 'online-entry', createdAt: '2026-12-05' } ] } } };
  assert.deepEqual(findOnlinePaidTickets(vr).map(t => t.id), ['c', 'a']);
  assert.deepEqual(findOnlinePaidTickets(null), []);
  assert.equal(buildTicketEntry({ id: 'a' }).cardId, 'a');
  assert.equal(buildTicketEntry({ id: 'a' }).freeEntry, true);
  assert.deepEqual(buildResumeInfo({ status: 'paid', orderType: 'entry', relatedId: 't1', memberId: 'm1', gymId: 'g1' }), { ticketId: 't1', memberId: 'm1', gymId: 'g1' });
  assert.equal(buildResumeInfo({ status: 'pending', orderType: 'entry', relatedId: 't1' }), null);
  assert.equal(buildResumeInfo({ status: 'paid', orderType: 'course', relatedId: 't1' }), null);
  assert.equal(buildResumeInfo({ status: 'paid', orderType: 'entry' }), null);
});
