// ── 合約條款共用顯示元件（課程/定期票共用）──────────────────────────────
// 2026-09-07 新增：原本 MemberCoursesPage.jsx（FullContractTermsBox）與 PassContractReview.jsx
// （PassContractTermsBox/GymContractInfoBox）各自維護一份硬編條款文字＋場館資料格線，這裡統一
// 抽成單一共用元件，兩處改為 import——條款文字改由設定頁（GET /settings/contract-terms/member）
// 動態提供，兩處自動同步不再各自維護；場館合約基本資料的手機版兩欄斷行問題也在此一次修正。
//
import { getMemberLang, tt } from '../utils/memberI18n';

// fillTemplate 邏輯需與後端 src/utils/contractTermsDefaults.js 完全一致（{{tokenName}} 樣板變數）。
export function fillTemplate(text, vars) {
  return String(text || '').replace(/\{\{(\w+)\}\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : `{{${k}}}`));
}

// 場館合約基本資料——手機版原為固定 2 欄 grid + 11.5px 字，長標籤（如「公共意外責任險額度與效期」）
// 在窄螢幕會斷行斷得很難看；改用 <=480px 單欄 + 縮小字級（scoped <style>，比照專案既有
// PaymentMethodFixBox 的 scoped class 慣例）。
export function GymContractInfoBox({ contract }) {
  const g = contract || {};
  // 英日文介面：欄位名稱翻譯；數值中可機械轉換的部分（館名、坪、人、保險效期民國年）一併轉換，
  // 姓名、地址、電話、信箱、統編等原樣顯示（設定頁只存中文）。
  const lang = getMemberLang();
  const gymV = (v) => {
    if (!v || lang === 'zh') return v;
    let x = String(v);
    const gymNames = { en: ['RedRock Climbing Gym', 'Hsinchu', 'Shilin'], ja: ['レッドロック・クライミングジム', '新竹店', '士林店'] }[lang];
    x = x.replace(/紅石攀岩館[\s-]*新竹館/, `${gymNames[0]} ${gymNames[1]}`).replace(/紅石攀岩館[\s-]*士林館/, `${gymNames[0]} ${gymNames[2]}`);
    x = x.replace(/(\d+)\s*坪/, lang === 'en' ? '$1 ping' : '$1坪').replace(/(\d+)\s*人/, lang === 'en' ? '$1 people' : '$1人');
    x = x.replace(/富邦產險期限/, lang === 'en' ? 'Fubon Insurance, valid' : '富邦産業保険 有効期間');
    x = x.replace(/(\d{3})\/(\d{2})\/(\d{2})/g, (_, y, m, d) => `${Number(y) + 1911}/${m}/${d}`);
    return x;
  };
  const rows = [
    [tt('場所名稱', 'Venue Name', '施設名'), gymV(g.venueName)], [tt('負責人', 'Person in Charge', '責任者'), g.personInCharge], [tt('履約地點', 'Place of Performance', '履行場所'), g.contractLocation],
    [tt('坪數', 'Floor Area', '面積'), gymV(g.areaPing)], [tt('場館可容納人數', 'Venue Capacity', '施設の収容人数'), gymV(g.maxCapacity)], [tt('預計招收會員人數', 'Expected Number of Members', '募集予定会員数'), gymV(g.expectedMembers)],
    [tt('聯絡電話', 'Phone', '電話番号'), g.contactPhone], [tt('電子信箱', 'Email', 'メールアドレス'), g.contactEmail], [tt('公司登記或行號證明', 'Business Registration No.', '会社登記・商号証明'), g.businessRegistrationNo],
    [tt('公共意外責任險額度與效期', 'Public Liability Insurance (Coverage and Period)', '賠償責任保険（保険金額と期間）'), gymV(g.liabilityInsurancePeriod)], [tt('每一人體傷責任', 'Bodily Injury Liability per Person', '1名あたりの傷害賠償責任'), g.perPersonInjuryLiability],
  ];
  return (
    <>
      <style>{`
        .gym-contract-info-box { display:grid; grid-template-columns:1fr 1fr; gap:4px 12px; }
        @media (max-width: 480px) {
          .gym-contract-info-box { grid-template-columns:1fr; font-size:10px; gap:3px 0; }
        }
      `}</style>
      <div style={{ background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:8, padding:'10px 14px', marginBottom:10, fontSize:11.5, color:'#444', textAlign:'left' }}>
        <div className="gym-contract-info-box">
          {rows.map(([label, val], i) => (<div key={i}><span style={{ color:'#999' }}>{label}{lang === 'zh' ? '：' : ': '}</span>{val || '－'}</div>))}
        </div>
      </div>
    </>
  );
}

// 動態合約條款區塊——text 為整段純文字（設定頁單一大文字框編輯），換行斷行＋「・」開頭轉
// 條列＋空白行斷段（與後端 contractPdfShared.js termsSections() 完全對應的排版慣例；行首「數字. 」
// 視為段落標題，僅字級/上邊距略大，不加粗——純樣式判斷，非結構化欄位），vars 供 {{token}} 樣板變數代入。
export function ContractTermsSections({ text, vars }) {
  const S = { background:'#FBF5F5', borderRadius:8, padding:'12px 14px', fontSize:12, color:'#444', lineHeight:1.8, marginBottom:10, textAlign:'left' };
  const sub = { paddingLeft: 14 };
  const lines = fillTemplate(text, vars).split('\n');
  const blocks = [];
  let bulletBuf = [];
  const flush = () => { if (bulletBuf.length) { blocks.push(<div key={`b${blocks.length}`} style={sub}>{bulletBuf.map((b, j) => (<span key={j}>・{b}<br/></span>))}</div>); bulletBuf = []; } };
  lines.forEach(line => {
    const trimmed = line.trim();
    if (!trimmed) return; // 空白行僅斷段，靠下一個標題行自帶的上邊距呈現段落間距
    if (trimmed.startsWith('・')) { bulletBuf.push(trimmed.slice(1).trim()); return; }
    flush();
    const isHeading = /^\d+[.、]/.test(trimmed);
    blocks.push(<div key={`p${blocks.length}`} style={{ marginTop: isHeading && blocks.length ? 10 : 2 }}>{trimmed}</div>);
  });
  flush();
  return <div style={{ ...S, fontSize: 11.5 }}>{blocks}</div>;
}
