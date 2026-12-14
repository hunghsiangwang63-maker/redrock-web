// 計分系統觀眾端的中／英／日文字串（獨立小字典，不引入會員端大字典，供 comp 獨立站台共用）。
// 鍵＝中文原文；選手、組別、賽事名稱等「資料」不翻譯。
import { useEffect, useState } from 'react';

const D = {
  en: {
    '紅石賽事': 'RedRock Competitions', '載入中…': 'Loading…', '目前沒有賽事': 'No competitions right now', '載入失敗，請稍後再試': 'Failed to load. Please try again later.',
    '尚未開始': 'Upcoming', '進行中': 'In progress', '已結束': 'Finished', '個組別': 'categories', '← 賽事清單': '← Competitions',
    '找不到這場賽事': 'Competition not found', '連線不穩，稍後自動重試': 'Connection unstable — retrying automatically',
    '成績表': 'Results', '排名': 'Standings', '賽程': 'Schedule', '依排名': 'By rank', '依背號': 'By bib',
    '資格賽': 'Qualification', '準決賽': 'Semi-final', '決賽': 'Final',
    '晉級前 {n} 名': 'Top {n} advance', '晉級': 'Advance', '榮': 'Hon.', '尚無選手': 'No athletes yet', '（{n}次）': ' ({n} att.)',
    '📥 匯出成績': '📥 Export results', '📋 匯出出場序': '📋 Export start order', '📋 本輪出場序（含上輪名次）': '📋 This round start order (with previous rank)',
    '▶ 自動捲動': '▶ Auto-scroll', '⏸ 停止自動捲動': '⏸ Stop auto-scroll',
    '男': 'M', '女': 'F', '📷 「{name}」新增了比賽相簿': '📷 New photo album for “{name}”', '📷 {n} 場比賽新增了比賽相簿': '📷 New photo albums for {n} competitions', '查看': 'View', '全場活動': 'Event schedule', '報到': 'Check-in', '隔離': 'Isolation', '換線': 'Route change', '比賽': 'Competition', '賽事贊助': 'Sponsors',
  },
  ja: {
    '紅石賽事': 'レッドロック大会', '載入中…': '読み込み中…', '目前沒有賽事': '現在、大会はありません', '載入失敗，請稍後再試': '読み込みに失敗しました。しばらくしてからお試しください。',
    '尚未開始': '開催前', '進行中': '開催中', '已結束': '終了', '個組別': 'カテゴリー', '← 賽事清單': '← 大会一覧',
    '找不到這場賽事': '大会が見つかりません', '連線不穩，稍後自動重試': '接続が不安定です。自動で再試行します',
    '成績表': '成績表', '排名': 'ランキング', '賽程': 'スケジュール', '依排名': '順位順', '依背號': 'ゼッケン順',
    '資格賽': '予選', '準決賽': '準決勝', '決賽': '決勝',
    '晉級前 {n} 名': '上位{n}名が進出', '晉級': '進出', '榮': '名誉', '尚無選手': '選手がいません', '（{n}次）': '（{n}回）',
    '📥 匯出成績': '📥 成績を書き出す', '📋 匯出出場序': '📋 出場順を書き出す', '📋 本輪出場序（含上輪名次）': '📋 今ラウンドの出場順（前ラウンド順位付き）',
    '▶ 自動捲動': '▶ 自動スクロール', '⏸ 停止自動捲動': '⏸ 自動スクロール停止',
    '男': '男', '女': '女', '📷 「{name}」新增了比賽相簿': '📷 「{name}」の写真アルバムが追加されました', '📷 {n} 場比賽新增了比賽相簿': '📷 {n}大会に写真アルバムが追加されました', '查看': '見る', '全場活動': '全体スケジュール', '報到': '受付', '隔離': 'アイソレーション', '換線': 'ルート替え', '比賽': '競技', '賽事贊助': '協賛',
  },
};

const KEY = 'compLang';
const detect = () => {
  try { const s = localStorage.getItem(KEY); if (s === 'zh' || s === 'en' || s === 'ja') return s; } catch {}
  const n = (typeof navigator !== 'undefined' && (navigator.language || '')).toLowerCase();
  return n.startsWith('ja') ? 'ja' : n.startsWith('zh') ? 'zh' : n ? 'en' : 'zh';
};
let lang = detect(); const subs = new Set();
export const getLang = () => lang;
export const setLang = (l) => { lang = l; try { localStorage.setItem(KEY, l); } catch {} subs.forEach((f) => f(l)); };
/** 翻譯：zh 原樣；其他語言查字典，查不到退回中文；{n} 等佔位符以 vars 取代。 */
export const t = (s, vars) => { let out = (lang !== 'zh' && D[lang] && D[lang][s]) || s; if (vars) for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, v); return out; };
/** 元件訂閱語言變更（切換語言時重新繪製）。 */
export const useCompLang = () => { const [l, set] = useState(lang); useEffect(() => { subs.add(set); return () => subs.delete(set); }, []); return l; };
export const LANGS = [['zh', '中文'], ['en', 'English'], ['ja', '日本語']];
export const _dict = D;
