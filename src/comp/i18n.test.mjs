// 觀眾端字串完整性：英／日字典鍵一致，且畫面程式碼裡用到的每個中文鍵都有英日翻譯。
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { _dict, t, setLang } = await import('./i18n.js');
const src = fs.readFileSync(new URL('../pages/public/CompViewerPage.jsx', import.meta.url), 'utf8');
const used = new Set([...src.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]));
['成績表', '排名', '賽程', '資格賽', '準決賽', '決賽', '尚未開始', '進行中', '已結束', '找不到這場賽事', '連線不穩，稍後自動重試'].forEach((k) => used.add(k));
test('英日字典鍵一致', () => { assert.deepEqual(Object.keys(_dict.en).sort(), Object.keys(_dict.ja).sort()); });
test('畫面用到的每個鍵都有英文與日文', () => { for (const k of used) for (const l of ['en', 'ja']) assert.ok(_dict[l][k], `${l} 缺：${k}`); assert.ok(used.size > 30); });
test('翻譯與佔位符', () => {
  setLang('en'); assert.equal(t('晉級前 {n} 名', { n: 8 }), 'Top 8 advance'); assert.equal(t('（{n}次）', { n: 3 }), ' (3 att.)'); assert.equal(t('沒有這個鍵'), '沒有這個鍵');
  setLang('ja'); assert.equal(t('晉級前 {n} 名', { n: 8 }), '上位8名が進出'); assert.equal(t('資格賽'), '予選');
  setLang('zh'); assert.equal(t('資格賽'), '資格賽');
});
