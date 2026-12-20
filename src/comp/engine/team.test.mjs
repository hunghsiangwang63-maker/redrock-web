// 雙人隊賽制測試。執行：node --test src/comp/engine/team.test.mjs
// 驗證基準：2026-12-19 攀岩隊模擬賽（紙本初賽成績與決賽手動計分紀錄；測資去識別化，只用背號與性別）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prelimIndividuals, teamPrelim, finalPlayerRound, teamFinal, finalLineup, overallRanking, TEAM_DEFAULTS } from './team.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../__fixtures__');
const fx = JSON.parse(fs.readFileSync(path.join(dir, 'team-prelim-1219.json'), 'utf8'));

test('初賽：20 人完攀每人 50、5 人完攀每人 200、完攀才算嘗試、女子 ×1.5', () => {
  const ath = Array.from({ length: 20 }, (_, i) => ({ id: 'a' + i, gender: i === 0 ? '女' : '男' }));
  const r1 = {}; ath.forEach((a) => { r1[a.id] = { fails: 1, completed: true }; });
  const r2 = {}; ath.slice(0, 5).forEach((a) => { r2[a.id] = { fails: 0, completed: true }; });
  const r3 = { a19: { fails: 7, completed: false } }; // 沒完攀：不得分、嘗試不計
  const m = prelimIndividuals({ athletes: ath, routes: [r1, r2, r3] });
  assert.equal(m.get('a5').score, 50);
  assert.equal(m.get('a1').score, 250);       // 50 + 200
  assert.equal(m.get('a0').score, 375);       // (50+200) × 1.5
  assert.equal(m.get('a19').attempts, 2);     // 完攀那條：失敗 1 + 1；沒完攀的 7 次不計
});

test('初賽：路線總分可各自設定（陣列）', () => {
  const ath = ['x', 'y'].map((id) => ({ id, gender: '男' }));
  const done = { x: { fails: 0, completed: true }, y: { fails: 0, completed: true } };
  const m = prelimIndividuals({ athletes: ath, routes: [done, done], routePoints: [1000, 500] });
  assert.equal(m.get('x').score, 750);
});

test('初賽：路線先四捨五入再加總（1000/3 → 333）', () => {
  const ath = ['x', 'y', 'z'].map((id) => ({ id, gender: '男' }));
  const r = { x: { fails: 0, completed: true }, y: { fails: 0, completed: true }, z: { fails: 0, completed: true } };
  assert.equal(prelimIndividuals({ athletes: ath, routes: [r] }).get('x').score, 333);
});

test('初賽：同分比隊伍總嘗試次數，少者在前；全同才並列', () => {
  const ath = ['a', 'b', 'c', 'd'].map((id) => ({ id, gender: '男' }));
  const routes = [{ a: { fails: 3, completed: true }, b: { fails: 0, completed: true }, c: { fails: 0, completed: true }, d: { fails: 0, completed: true } }];
  const rows = teamPrelim({ teams: [{ id: 'T1', members: ['a', 'b'] }, { id: 'T2', members: ['c', 'd'] }], athletes: ath, routes });
  assert.deepEqual(rows.map((r) => [r.teamId, r.rank]), [['T2', 1], ['T1', 2]]);
});

const tp = () => teamPrelim({ teams: fx.teams, athletes: fx.athletes, routes: fx.routes });
const bibsOf = (t) => t.members.slice().sort().join('+');

test('2026-12-19 初賽：6 隊隊伍分數與紙本一致，且前 6 名就是晉級決賽的 6 隊', () => {
  const rows = tp();
  const sheet = { 'b843+b844': 930, 'b869+b870': 1039.5, 'b863+b864': 1122.5, 'b845+b846': 1330, 'b859+b860': 1387, 'b853+b854': 1423 };
  const byBibs = Object.fromEntries(rows.map((r) => [bibsOf({ members: r.members.map((m) => m.id) }), r]));
  Object.entries(sheet).forEach(([k, v]) => assert.equal(byBibs[k].score, v, k));
  const top6 = rows.slice(0, 6).map((r) => bibsOf({ members: r.members.map((m) => m.id) })).sort();
  assert.deepEqual(top6, Object.keys(sheet).sort());
  assert.deepEqual(rows.slice(0, 6).map((r) => r.score), [1423, 1387, 1330, 1122.5, 1039.5, 930]);
});

// ── 決賽：紙本決賽手動計分紀錄（每格：回合 → 路線 → { z: ZONE 嘗試序 } 或 { t: TOP 嘗試序 }）──
const SHEET = {
  b843: [['A', 'B', { z: 1 }], ['R2', 'I', { t: 1 }], ['R3', 'K', { z: 1 }]],
  b844: [['R1', 'A', { z: 1 }], ['R2', 'J', { z: 1 }], ['R3', 'H', { t: 5 }]],
  b869: [['R1', 'B', { z: 3 }], ['R2', 'J', { z: 1 }], ['R3', 'K', { z: 1 }]],
  b870: [],
  b863: [['R2', 'J', { z: 2 }], ['R3', 'H', { z: 4 }]],
  b864: [['R1', 'A', { t: 3 }], ['R2', 'I', { z: 9 }], ['R3', 'K', { z: 1 }]],
  b845: [['R1', 'B', { t: 1 }], ['R2', 'I', { z: 1 }], ['R3', 'H', { z: 1 }]],
  b846: [['R1', 'A', { z: 1 }], ['R2', 'J', { z: 1 }], ['R3', 'K', { z: 2 }]],
  b859: [['R1', 'A', { t: 2 }], ['R2', 'I', { t: 1 }], ['R3', 'K', { t: 3 }]],
  b860: [['R1', 'B', { t: 1 }], ['R2', 'J', { t: 5 }], ['R3', 'H', { t: 4 }]],
  b853: [['R1', 'A', { z: 1 }], ['R2', 'I', { z: 3 }], ['R3', 'H', { z: 3 }]],
  b854: [['R1', 'B', { t: 1 }], ['R2', 'J', { t: 5 }], ['R3', 'K', { t: 1 }]],
};
SHEET.b843[0][0] = 'R1';
function sheetEvents() {
  const ev = []; let t = 0;
  Object.entries(SHEET).forEach(([id, cells]) => cells.forEach(([round, route, spec]) => {
    const n = spec.t || spec.z; const type = spec.t ? 'top' : 'zone';
    for (let i = 1; i < n; i++) ev.push({ athleteId: id, round, route, type: 'fail', t: ++t });
    ev.push({ athleteId: id, round, route, type, t: ++t });
  }));
  return ev;
}
const FTEAMS = [
  { id: 'F1', members: ['b843', 'b844'], prelimRank: 6 }, { id: 'F2', members: ['b869', 'b870'], prelimRank: 5 },
  { id: 'F3', members: ['b863', 'b864'], prelimRank: 4 }, { id: 'F4', members: ['b845', 'b846'], prelimRank: 3 },
  { id: 'F5', members: ['b859', 'b860'], prelimRank: 2 }, { id: 'F6', members: ['b853', 'b854'], prelimRank: 1 },
];

test('2026-12-19 決賽：6 隊總分與名次與紙本決賽手動計分紀錄完全一致', () => {
  const rows = teamFinal({ teams: FTEAMS, events: sheetEvents() });
  const got = Object.fromEntries(rows.map((r) => [r.teamId, [r.score, r.rank]]));
  assert.deepEqual(got, { F1: [89.6, 3], F2: [29.8, 6], F3: [63.6, 5], F4: [74.9, 4], F5: [149, 1], F6: [104.2, 2] });
  const m = Object.fromEntries(rows.flatMap((r) => r.members).map((x) => [x.id, x.personalScore]));
  assert.equal(m.b859, 74.7); assert.equal(m.b860, 74.3); assert.equal(m.b864, 44); assert.equal(m.b863, 19.6);
});

test('決賽出場序：初賽排名反序（初賽最後一名先出場）', () => {
  const lineup = finalLineup(tp());
  assert.equal(lineup.length, 6);
  assert.deepEqual(lineup.map((l) => l.prelimRank), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(lineup.map((l) => l.order), [1, 2, 3, 4, 5, 6]);
});

test('決賽：換路線時嘗試次數跨路線累計；ZONE／TOP 分開累積', () => {
  // A 失敗 2 次 → 換 B 失敗 1 次 → B 拿 ZONE（第 4 次）→ B 再失敗 2 次 → B 拿 TOP（第 7 次）
  const e = (route, type, t) => ({ route, type, t });
  const res = finalPlayerRound([e('A', 'fail', 1), e('A', 'fail', 2), e('B', 'fail', 3), e('B', 'zone', 4), e('B', 'fail', 5), e('B', 'fail', 6), e('B', 'top', 7)], ['A', 'B']);
  assert.equal(res.attempts, 7);
  assert.equal(res.routes.B.zoneAttempt, 4); assert.equal(res.routes.B.topAttempt, 7);
  assert.equal(res.routes.B.score, 24.4);     // TOP：25 − 0.1×6
  assert.equal(res.routes.A.score, 0);        // 沒得分不扣
  // 若最後沒拿 TOP，只算 ZONE：10 − 0.1×3
  const z = finalPlayerRound([e('A', 'fail', 1), e('A', 'fail', 2), e('B', 'fail', 3), e('B', 'zone', 4), e('B', 'fail', 5)], ['A', 'B']);
  assert.equal(z.routes.B.score, 9.7);
});

test('決賽：事件依時間排序（輸入順序顛倒結果相同）；不在該回合的路線忽略', () => {
  const ev = [{ route: 'B', type: 'zone', t: 3 }, { route: 'A', type: 'fail', t: 1 }, { route: 'B', type: 'fail', t: 2 }, { route: 'Z', type: 'fail', t: 0 }];
  const res = finalPlayerRound(ev, ['A', 'B']);
  assert.equal(res.attempts, 3); assert.equal(res.routes.B.score, 9.8);
});

test('決賽：同一路線兩位隊員只取較高者；同分比總嘗試次數再比初賽名次', () => {
  const teams = [{ id: 'X', members: ['p1', 'p2'], prelimRank: 2 }, { id: 'Y', members: ['p3', 'p4'], prelimRank: 1 }];
  const ev = [
    { athleteId: 'p1', round: 'R1', route: 'A', type: 'zone', t: 1 }, { athleteId: 'p2', round: 'R1', route: 'A', type: 'top', t: 2 },
    { athleteId: 'p3', round: 'R1', route: 'A', type: 'top', t: 1 }, { athleteId: 'p4', round: 'R1', route: 'A', type: 'fail', t: 2 }, { athleteId: 'p4', round: 'R1', route: 'A', type: 'fail', t: 3 },
  ];
  const rows = teamFinal({ teams, events: ev });
  assert.equal(rows.find((r) => r.teamId === 'X').score, 25);   // 只算較高的 TOP，不和 ZONE 相加
  assert.equal(rows.find((r) => r.teamId === 'Y').score, 25);
  assert.deepEqual(rows.map((r) => r.teamId), ['X', 'Y']);       // 分數同，X 嘗試 2 次 < Y 3 次
  assert.deepEqual(rows.map((r) => r.rank), [1, 2]);
});

test('最終名次：決賽隊伍在前，未晉級者依初賽名次接在後面', () => {
  const prelim = tp(); const fin = teamFinal({ teams: FTEAMS, events: sheetEvents() });
  const map = { F1: 'b843+b844', F2: 'b869+b870', F3: 'b863+b864', F4: 'b845+b846', F5: 'b859+b860', F6: 'b853+b854' };
  const idOf = {}; prelim.forEach((r) => { idOf[bibsOf({ members: r.members.map((m) => m.id) })] = r.teamId; });
  const finalRows = fin.map((r) => ({ ...r, teamId: idOf[map[r.teamId]] }));
  const all = overallRanking(prelim, finalRows);
  assert.equal(all.length, 19);
  assert.deepEqual(all.slice(0, 6).map((r) => r.stage), Array(6).fill('final'));
  assert.deepEqual(all.slice(6).map((r) => r.rank), prelim.slice(6).map((r) => r.rank));
});

test('預設參數', () => { assert.equal(TEAM_DEFAULTS.final.rounds.length, 3); assert.equal(TEAM_DEFAULTS.final.qualifiers, 6); });
