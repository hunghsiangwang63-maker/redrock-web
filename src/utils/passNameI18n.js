// 定期票名稱英/日翻譯（會員端顯示用）。票種名稱是員工自由輸入，所以用「常見樣式改寫」；
// 對不上的字原樣保留。中文模式原樣回傳。新增票種命名樣式時改下面規則即可。
import { getMemberLang } from './memberI18n';

const GYM = { 新竹: ['Hsinchu', '新竹'], 士林: ['Shilin', '士林'] };
const ROLE = { 成人: ['Adult ', '大人'], 學生: ['Student ', '学生'] };

export function translatePassName(name, lang) {
  if (!name || lang === 'zh' || (lang !== 'en' && lang !== 'ja')) return name;
  const i = lang === 'en' ? 0 : 1;
  const n = String(name).trim();
  let m;
  if ((m = n.match(/^(新竹|士林)單館月票$/))) return lang === 'en' ? `${GYM[m[1]][0]} Single-Gym Monthly Pass` : `${GYM[m[1]][1]}店 一店舗月間パス`;
  if ((m = n.match(/^(成人|學生)?(\d+)日定期票$/))) {
    const role = m[1] ? ROLE[m[1]][i] : '';
    return lang === 'en' ? `${role}${m[2]}-Day Pass` : `${role}${m[2]}日定期券`;
  }
  if ((m = n.match(/^(成人|學生)?半年定期票$/))) {
    const role = m[1] ? ROLE[m[1]][i] : '';
    return lang === 'en' ? `${role}6-Month Pass` : `${role}半年定期券`;
  }
  if ((m = n.match(/^(成人|學生)?(\d+)個?月定期票$/))) {
    const role = m[1] ? ROLE[m[1]][i] : '';
    return lang === 'en' ? `${role}${m[2]}-Month Pass` : `${role}${m[2]}ヶ月定期券`;
  }
  return name;
}

export const tp = (name) => translatePassName(name, getMemberLang());
