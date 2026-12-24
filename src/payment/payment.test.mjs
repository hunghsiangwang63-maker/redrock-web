import test from 'node:test';
import assert from 'node:assert/strict';
import { getPostPayAction, POST_PAY_ACTIONS, DEFAULT_POST_PAY } from './postPayActions.js';
import { canPayOnline, buildEntryOrderRef } from './entryOrderRef.js';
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
test('canPayOnline：單次入場可、免費入場不可、續約附加不可', () => {
  assert.equal(canPayOnline({ selectedEntry: payEntry }), true);
  for (const t of ['student_free', 'child_free']) assert.equal(canPayOnline({ selectedEntry: { ...payEntry, type: t } }), true);
  assert.equal(canPayOnline({ selectedEntry: { kind: 'blackCard', type: 'black_card', freeEntry: true } }), false);
  assert.equal(canPayOnline({ selectedEntry: { kind: 'free', type: 'pass', freeEntry: true } }), false);
  assert.equal(canPayOnline({ selectedEntry: payEntry, renewOptIn: true }), false);
  assert.equal(canPayOnline({ selectedEntry: null }), false);
});
test('canPayOnline：優惠券（需有卡）、購買優惠券、購買定期票（需一次付清＋已簽合約）', () => {
  assert.equal(canPayOnline({ selectedEntry: { kind: 'discountCard', type: 'discount_card', cardId: 'c1' } }), true);
  assert.equal(canPayOnline({ selectedEntry: { kind: 'discountCard', type: 'discount_card' } }), false);
  assert.equal(canPayOnline({ selectedEntry: { kind: 'discountCard', type: 'discount_card' }, selectedCard: 'c2' }), true);
  assert.equal(canPayOnline({ selectedEntry: { kind: 'buy', type: 'buy_discount_card' } }), true);
  const bp = { kind: 'buyPass', type: 'buy_pass', buyPassTypeId: 'pt1' };
  assert.equal(canPayOnline({ selectedEntry: bp, buyPassPlan: 'full', passContractData: { portraitSignature: 'data:x' } }), true);
  assert.equal(canPayOnline({ selectedEntry: bp, buyPassPlan: 'installment', passContractData: { portraitSignature: 'data:x' } }), false);
  assert.equal(canPayOnline({ selectedEntry: bp, buyPassPlan: 'full', passContractData: null }), false);
});
test('buildEntryOrderRef：各種選擇轉成後端 orderRef', () => {
  assert.deepEqual(buildEntryOrderRef({ gymId: 'g', selectedEntry: payEntry, rentShoes: true }),
    { gymId: 'g', entryType: 'single_ticket', rentShoes: true, rentChalk: false });
  assert.equal(buildEntryOrderRef({ gymId: 'g', selectedEntry: payEntry, partnerGymMember: true, partnerVendor: true }).partnerVendor, undefined, '友館與特約互斥，友館優先');
  assert.equal(buildEntryOrderRef({ gymId: 'g', selectedEntry: payEntry, partnerVendor: true }).partnerVendor, true);
  const dc = buildEntryOrderRef({ gymId: 'g', selectedEntry: { kind: 'discountCard', type: 'discount_card', baseEntryType: 'student_free', cardId: 'c1' } });
  assert.equal(dc.entryType, 'discount_card'); assert.equal(dc.discountCardId, 'c1'); assert.equal(dc.baseEntryType, 'student_free');
  const bp = buildEntryOrderRef({ gymId: 'g', selectedEntry: { type: 'buy_pass', buyPassTypeId: 'pt1' }, passContractData: { portraitSignature: 'S1', guardianSignature: 'S2' } });
  assert.equal(bp.buyPassTypeId, 'pt1'); assert.equal(bp.passContractPortraitSignature, 'S1'); assert.equal(bp.passContractGuardianSignature, 'S2');
  assert.deepEqual(buildEntryOrderRef({ gymId: 'g', selectedEntry: { type: 'buy_discount_card' } }), { gymId: 'g', entryType: 'buy_discount_card', rentShoes: false, rentChalk: false });
  // 金額不由前端送
  assert.equal('amount' in buildEntryOrderRef({ gymId: 'g', selectedEntry: payEntry }), false);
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
