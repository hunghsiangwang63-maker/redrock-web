import { forwardRef, useState, useRef, useEffect, useImperativeHandle } from 'react';
import SignaturePad from './SignaturePad';
import { memberClient } from '../api/client';
import { GymContractInfoBox, ContractTermsSections } from './ContractTermsSections.jsx';
import { getMemberLang, tt } from '../utils/memberI18n';
import { tp } from '../utils/passNameI18n';

// 定期票服務同意書（合約）完整條款檢閱＋簽名——比照週課報名的「合約條款」＋「簽名」兩步驟，套用於：
//   ①入場當下購買定期票（MemberQRPage.jsx buy_pass）②我的票券頁線上續約（MemberPassesPage.jsx pass_renewal）
// 場館合約基本資料／合約條款內容皆即時讀取設定頁資料（GET /settings/gym-contracts/member、
// /settings/contract-terms/member），與後端產生 PDF 時讀的是同一份資料來源，兩者自動同步
// （2026-09-07 起條款文字改為設定頁可編輯，二館共用，不再於此硬編）。
// 供 forwardRef 使用：ref.current.isValid() / ref.current.getData()。

const SCOPE_LABEL = {
  shared: () => tt('全館', 'All gyms', '全店舗'),
  'gym-hsinchu': () => tt('新竹館', 'Hsinchu', '新竹店'),
  'gym-shilin': () => tt('士林館', 'Shilin', '士林店'),
};

function PassContentSummary({ passTypeName, scope, targetGymId, startDate, endDate, totalFee }) {
  const scopeLabel = scope === 'shared' ? SCOPE_LABEL.shared() : (SCOPE_LABEL[targetGymId] || SCOPE_LABEL.shared)();
  const zh = getMemberLang() === 'zh';
  const rows = [
    [tt('1. 票種與會籍費用', '1. Pass Type and Membership Fee', '1. チケット種別と会員費用'), `${tp(passTypeName) || ''}${zh ? '：' : ': '}NT$${(totalFee || 0).toLocaleString()}`],
    [tt('2. 使用館別', '2. Gym Access', '2. 利用店舗'), scopeLabel],
    [tt('3. 起迄日期', '3. Valid Period', '3. 有効期間'), tt(`${startDate || ''} 至 ${endDate || ''} 止`, `${startDate || ''} to ${endDate || ''}`, `${startDate || ''} ～ ${endDate || ''}`)],
    [tt('4. 使用方式', '4. How to Use', '4. ご利用方法'), tt('本人得於上述效期營業時間內不限次數入場', 'The holder may enter an unlimited number of times during business hours within the valid period.', '本人は上記の有効期間中、営業時間内であれば何度でも入場できます。')],
    [tt('5. 使用限制', '5. Restrictions', '5. 利用制限'), tt('限本人使用', 'For the holder only.', '本人のみ利用可能。')],
  ];
  return (
    <div style={{ background: '#fff', border: '0.5px solid #E8D5D5', borderRadius: 8, padding: '10px 14px', marginBottom: 10, fontSize: 12, color: '#444', textAlign: 'left' }}>
      {rows.map(([l, v], i) => (<div key={i} style={{ marginTop: i ? 4 : 0 }}><span style={{ color: '#999' }}>{l}{zh ? '：' : ': '}</span>{v}</div>))}
    </div>
  );
}

// 分期購買提示——各期精確金額由後端於實際確認當下才計算（見 checkin/flow.js buildPeriodsFromConfig），
// 前端不重算避免顯示與實際入帳金額有落差；僅告知「有分期」與期數，詳細各期金額於完成後寄送的合約
// PDF 上會有完整「按月逐月繳」期別表（見 contractPdfShared.js paymentBlock）。
function InstallmentNote({ periods }) {
  if (!Array.isArray(periods) || periods.length < 2) return null;
  return (
    <div style={{ background: '#FFF8E6', border: '0.5px solid #F5D87A', borderRadius: 8, padding: '10px 12px', marginBottom: 10, fontSize: 12, color: '#8B6914', textAlign: 'left' }}>
      {tt(`本次選擇分期付款（共 ${periods.length} 期），各期精確金額與繳款期限將列於完成後寄送之合約 PDF。`, `You have chosen installments (${periods.length} in total). The exact amount and due date of each installment will be listed in the contract PDF sent after completion.`, `分割払いを選択されました（全${periods.length}回）。各回の正確な金額と支払期限は、完了後に送付される契約書PDFに記載されます。`)}
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.gymId 場館合約基本資料所屬館別
 * @param {string} props.passTypeName
 * @param {string} props.scope 'shared' 或單館 scope
 * @param {string} [props.targetGymId]
 * @param {string} props.startDate
 * @param {string} props.endDate
 * @param {number} props.totalFee
 * @param {boolean} props.isMinor 持有人是否未成年（決定是否需要法定代理人簽名）
 * @param {Array} [props.installmentPeriods] 選了分期時的期數陣列（僅用於顯示「共 N 期」提示，不重算金額）
 * @param {(s:string)=>string} [props.t] 選填翻譯函式（MemberQRPage.jsx 有 i18n 字典，未傳則原樣顯示中文）
 */
const PassContractReview = forwardRef(function PassContractReview(
  { gymId, passTypeName, scope, targetGymId, startDate, endDate, totalFee, isMinor, installmentPeriods, t = (s) => s },
  ref,
) {
  const [gymContracts, setGymContracts] = useState({});
  const [passTerms, setPassTerms] = useState('');
  const [passTermsAlt, setPassTermsAlt] = useState({ en: '', ja: '' }); // 英日文閱讀版（沒有就顯示中文）
  const [confirmed, setConfirmed] = useState(false);
  const portraitRef = useRef(null);
  const guardianRef = useRef(null);

  useEffect(() => {
    memberClient.get('/settings/gym-contracts/member')
      .then(r => setGymContracts(r.data?.contracts || {}))
      .catch(() => {});
    memberClient.get('/settings/contract-terms/member')
      .then(r => { setPassTerms(r.data?.pass || ''); setPassTermsAlt({ en: r.data?.passEn || '', ja: r.data?.passJa || '' }); })
      .catch(() => {});
  }, []);

  useImperativeHandle(ref, () => ({
    isValid: () => confirmed
      && !portraitRef.current?.isEmpty() && !portraitRef.current?.isTooSimple()
      && (!isMinor || (!guardianRef.current?.isEmpty() && !guardianRef.current?.isTooSimple())),
    getData: () => ({
      confirmedContractTerms: confirmed,
      portraitSignature: portraitRef.current?.toDataURL() || null,
      guardianSignature: isMinor ? (guardianRef.current?.toDataURL() || null) : null,
    }),
  }), [confirmed, isMinor]);

  return (
    <div>
      <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, textAlign: 'left' }}>{tt('📜 定期票服務同意書 完整條款內容', '📜 Full Terms of the Pass Service Agreement', '📜 チケットサービス同意書 全条項')}</div>
      <div style={{ fontSize: 12, color: '#999', marginBottom: 12, textAlign: 'left' }}>{tt('以下為「紅石攀岩館 定期票服務同意書」完整內容，請詳閱後同意並簽名：', 'Below are the full terms of the RedRock Climbing Gym Pass Service Agreement. Please read them carefully, then agree and sign:', '以下は「RedRockクライミングジム チケットサービス同意書」の全条項です。よくお読みの上、同意して署名してください：')}</div>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, textAlign: 'left' }}>{t('場館合約基本資料')}</div>
      <GymContractInfoBox contract={gymContracts[gymId]} />
      <PassContentSummary passTypeName={passTypeName} scope={scope} targetGymId={targetGymId} startDate={startDate} endDate={endDate} totalFee={totalFee} />
      <InstallmentNote periods={installmentPeriods} />
      <ContractTermsSections text={(getMemberLang() === 'en' ? passTermsAlt.en : getMemberLang() === 'ja' ? passTermsAlt.ja : '') || passTerms} vars={{ refundFee: 600, transferFee: 600 }} />
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderRadius: 10, border: `1.5px solid ${confirmed ? '#2D7D46' : '#E8D5D5'}`, background: confirmed ? '#F3FAF4' : '#fff', cursor: 'pointer', marginTop: 6, marginBottom: 16 }}>
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} style={{ marginTop: 2 }} />
        <span style={{ fontSize: 13, fontWeight: 600, textAlign: 'left' }}>{tt('我已詳閱並同意本定期票服務同意書之完整條款內容', 'I have read and agree to the full terms of this Pass Service Agreement', '本チケットサービス同意書の全条項を読み、同意します')}</span>
      </label>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, textAlign: 'left' }}>{t('本人簽名（請以正楷書寫）')}</div>
      <SignaturePad ref={portraitRef} height={200} />
      {isMinor && (<>
        <div style={{ fontWeight: 600, fontSize: 13, margin: '16px 0 6px', textAlign: 'left' }}>{tt('法定代理人簽名（持有人未滿 18 歲必填）', 'Legal Guardian\'s Signature (required if the holder is under 18)', '法定代理人署名（保有者が18歳未満の場合必須）')}</div>
        <SignaturePad ref={guardianRef} height={200} />
      </>)}
    </div>
  );
});

export default PassContractReview;
