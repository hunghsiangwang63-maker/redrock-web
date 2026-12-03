// 輕量三語挑選（不引入 memberI18n 的大字典）：給員工端也會載入的全站元件用（UpdateChecker、ErrorBoundary）。
// 語言來源同會員端：localStorage.memberLang（zh／en／ja）；員工端沒設定＝中文。讀取失敗一律退回中文。
export const pickLang = (zh, en, ja) => {
  let lang = 'zh';
  try { lang = localStorage.getItem('memberLang') || 'zh'; } catch { /* 無痕等情況 */ }
  if (lang === 'ja') return ja ?? en ?? zh;
  if (lang === 'en') return en ?? zh;
  return zh;
};
