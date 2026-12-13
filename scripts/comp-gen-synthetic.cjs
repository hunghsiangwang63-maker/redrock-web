/**
 * 產生「合成測資」：現有真實賽事涵蓋不到的情境（性別保障名額、三輪同分多層回溯、榮譽者名列前茅、
 * 大亂鬥跨組別均分、空賽事、舊格式成績…）。測資先用「舊版 index.html 計分函式」跑出預期結果，
 * 新引擎必須逐選手一致。完全不含任何真實資料。
 *   node scripts/comp-gen-synthetic.cjs   （不需要資料庫連線）
 */
const fs = require('fs'), path = require('path');
const { loadLegacyCode, runLegacy } = require('./comp-legacy-runner.cjs');
const OUT = process.env.OUT || path.join(__dirname, '../src/comp/__fixtures__');

function Builder(eventName) {
  const comp = { eventName, ended: true, categories: [], athletes: {}, finishedRounds: {} };
  const scores = { ifsc: {}, spider: {}, rumble: {} };
  let n = 0, d = 0; const docs = {}; // origId -> { round: docId }
  const b = {
    comp, scores,
    cat(name, rounds) { comp.categories.push({ name, rounds }); return comp.categories.length - 1; },
    athlete({ ci, bib, gender = '男', rounds = ['Q'], orders = {}, honorary = false }) {
      n++; const origId = 'S' + String(n).padStart(3, '0'); docs[origId] = {};
      rounds.forEach((r) => {
        d++; const id = 'x' + String(d).padStart(3, '0'); docs[origId][r] = id;
        comp.athletes[id] = { origId, name: '選手' + String(n).padStart(3, '0'), bib: String(bib), gender, catIdx: ci, round: r, order: orders[r] || 0, ...(honorary ? { honorary: true } : {}) };
      });
      return origId;
    },
    ifsc(origId, round, probs) { const id = docs[origId][round]; (scores.ifsc[id] ||= {})[round] = probs.map((p) => ({ top: !!p.top, zone: !!(p.zone || p.top), topAttempts: p.top || 1, zoneAttempts: p.zone || p.top || 1, fails: 0, tried: true })); },
    spider(origId, round, pi, attempts) { const id = docs[origId][round]; (((scores.spider[round] ||= {})[pi] ||= {})[id]) = attempts; },
    rumble(origId, round, pi, e) { const id = docs[origId][round]; (((scores.rumble[round] ||= {})[pi] ||= {})[id]) = e; },
    docId: (origId, round) => docs[origId][round],
  };
  return b;
}
const T = (a) => ({ top: a });            // 登頂（a＝嘗試次數）
const Z = (a) => ({ zone: a });           // 只拿到區
const N = {};                              // 沒爬
const IR = (q) => ({ enabled: true, mode: 'ifsc', problems: 3, quota: q });

const scenarios = {};

// 1. 性別保障名額（含切線同分群組、保障不足）
scenarios.syn1 = () => {
  const b = Builder('合成1 性別保障');
  const ci = b.cat('保障組', { Q: { enabled: true, mode: 'spider', problems: 4, quota: 6, genderQuota: { male: 2, female: 2 }, probTiers: {}, defaultTiers: [5, 10, 25] }, S: { enabled: false }, F: { enabled: true, mode: 'ifsc', problems: 3, quota: 0 } });
  const males = []; for (let i = 0; i < 9; i++) males.push(b.athlete({ ci, bib: 100 + i, gender: '男', rounds: ['Q', 'F'] }));
  const females = []; for (let i = 0; i < 4; i++) females.push(b.athlete({ ci, bib: 200 + i, gender: '女', rounds: ['Q'] }));
  // 男生分數高：第 6、7 名同分同嘗試（切線同名次群組）
  const mScore = [25, 25, 25, 25, 25, 20, 20, 15, 10];
  males.forEach((m, i) => { b.spider(m, 'Q', 0, [mScore[i]]); b.spider(m, 'Q', 1, i < 5 ? [10, mScore[i]] : [mScore[i]]); b.spider(m, 'Q', 2, [10]); });
  // 女生較低，只有前兩位有分數、第 3 位 0 分（保障名額不足以補滿的情況）
  females.forEach((f, i) => { if (i < 3) b.spider(f, 'Q', 0, [5 + (2 - i) * 5]); });
  return b;
};

// 2. 三輪同分多層回溯：決賽同分 → 看準決賽名次 → 準決賽也同分 → 看資格賽名次
scenarios.syn2 = () => {
  const b = Builder('合成2 三輪回溯');
  const ci = b.cat('三輪組', { Q: IR(8), S: IR(4), F: { enabled: true, mode: 'ifsc', problems: 3, quota: 0 } });
  const A = b.athlete({ ci, bib: 1, rounds: ['Q', 'S', 'F'], orders: { F: 1 } });
  const Bb = b.athlete({ ci, bib: 2, rounds: ['Q', 'S', 'F'], orders: { F: 2 } });
  const C = b.athlete({ ci, bib: 3, rounds: ['Q', 'S', 'F'], orders: { F: 3 } });
  const D = b.athlete({ ci, bib: 4, rounds: ['Q', 'S', 'F'], orders: { F: 4 } });
  const rest = []; for (let i = 0; i < 6; i++) rest.push(b.athlete({ ci, bib: 10 + i, rounds: i < 4 ? ['Q'] : ['Q'] }));
  // 資格賽：B 比 A 高（Q 名次 B<A），C、D 更低
  b.ifsc(Bb, 'Q', [T(1), T(1), T(1)]); b.ifsc(A, 'Q', [T(1), T(1), T(2)]); b.ifsc(C, 'Q', [T(1), T(2), T(2)]); b.ifsc(D, 'Q', [T(2), T(2), T(2)]);
  rest.forEach((r, i) => b.ifsc(r, 'Q', [Z(1 + i), N, N]));
  // 準決賽：A、B 完全同分同條件（並列），C 第三、D 第四
  b.ifsc(A, 'S', [T(1), T(1), Z(1)]); b.ifsc(Bb, 'S', [T(1), T(1), Z(1)]); b.ifsc(C, 'S', [T(1), Z(1), N]); b.ifsc(D, 'S', [Z(1), N, N]);
  // 決賽：四人完全同條件
  [A, Bb, C, D].forEach((x) => b.ifsc(x, 'F', [T(1), T(2), Z(1)]));
  return b;
};

// 3. 榮譽參賽者：資格賽第 1 名與同分者、不晉級、不給名次、最終名次不含
scenarios.syn3 = () => {
  const b = Builder('合成3 榮譽參賽');
  const ci = b.cat('榮譽組', { Q: { enabled: true, mode: 'spider', problems: 3, quota: 3, defaultTiers: [5, 10, 25] }, S: { enabled: false }, F: { enabled: true, mode: 'ifsc', problems: 3, quota: 0 } });
  const H1 = b.athlete({ ci, bib: 1, rounds: ['Q'], honorary: true });
  const H2 = b.athlete({ ci, bib: 2, rounds: ['Q'], honorary: true });
  const P = []; for (let i = 0; i < 7; i++) P.push(b.athlete({ ci, bib: 10 + i, rounds: i < 4 ? ['Q', 'F'] : ['Q'] }));
  b.spider(H1, 'Q', 0, [25]); b.spider(H1, 'Q', 1, [25]); b.spider(H1, 'Q', 2, [25]);   // 榮譽者最高分 75
  b.spider(H2, 'Q', 0, [25]); b.spider(H2, 'Q', 1, [10]);                                // 榮譽者與一般者同分 35
  const sc = [[25, 10, 0], [25, 10, 0], [25, 10, 0], [10, 10, 10], [10, 10, 0], [10, 0, 0], [0, 0, 0]];
  P.forEach((p, i) => sc[i].forEach((v, pi) => { if (v) b.spider(p, 'Q', pi, i === 1 ? [10, v] : [v]); }));
  P.slice(0, 4).forEach((p, i) => b.ifsc(p, 'F', [T(1), i < 2 ? T(2) : Z(1), N]));
  return b;
};

// 4. 大亂鬥：兩組別共用輪次、均分、舊格式（陣列）節點、無出場序、同分切線
scenarios.syn4 = () => {
  const b = Builder('合成4 大亂鬥');
  const rr = { Q: { enabled: true, mode: 'rumble', problems: 4, quota: 2, pointsPerProblem: 1000, probPoints: { 2: 600 } }, S: { enabled: false }, F: { enabled: false } };
  const X = b.cat('X組', rr), Y = b.cat('Y組', JSON.parse(JSON.stringify(rr)));
  const xs = [], ys = [];
  for (let i = 0; i < 5; i++) xs.push(b.athlete({ ci: X, bib: 10 + i }));
  for (let i = 0; i < 4; i++) ys.push(b.athlete({ ci: Y, bib: 30 + i }));
  // 路線 0：X 三人完攀、Y 兩人完攀（各組別分開均分）
  [xs[0], xs[1], xs[2]].forEach((x, i) => b.rumble(x, 'Q', 0, { fails: i, completed: true }));
  [ys[0], ys[1]].forEach((y) => b.rumble(y, 'Q', 0, { fails: 0, completed: true }));
  // 路線 1：X 兩人、Y 沒有人（Y 該路線 0 分）
  [xs[0], xs[3]].forEach((x) => b.rumble(x, 'Q', 1, { fails: 1, completed: true }));
  // 路線 2（自訂 600 分）：同分同嘗試的兩人
  [xs[1], xs[3]].forEach((x) => b.rumble(x, 'Q', 2, { fails: 0, completed: true }));
  b.rumble(ys[2], 'Q', 2, { fails: 2, completed: true });
  // 未完攀但有失敗次數（不計分）
  b.rumble(xs[4], 'Q', 3, { fails: 3, completed: false });
  return b;
};

// 5. 空賽事與全部停用的組別
scenarios.syn5 = () => {
  const b = Builder('合成5 空賽事');
  b.cat('無選手組', { Q: { enabled: true, mode: 'spider', problems: 3, quota: 4 }, S: { enabled: false }, F: { enabled: true, mode: 'ifsc', problems: 3, quota: 0 } });
  b.cat('全停用組', { Q: { enabled: false, mode: 'ifsc', problems: 3, quota: 4 }, S: { enabled: false }, F: { enabled: false } });
  const c = b.cat('尚未計分組', { Q: { enabled: true, mode: 'rumble', problems: 3, quota: 2, pointsPerProblem: 1000 }, S: { enabled: false }, F: { enabled: false } });
  for (let i = 0; i < 3; i++) b.athlete({ ci: c, bib: 50 + i, orders: { Q: 3 - i } });
  return b;
};

// 6. IFSC 完全同分：並列、名次跳號、出場序決勝；以及決賽名次由出場序決定
scenarios.syn6 = () => {
  const b = Builder('合成6 IFSC 完全同分');
  const ci = b.cat('IFSC組', { Q: IR(3), S: { enabled: false }, F: { enabled: true, mode: 'ifsc', problems: 3, quota: 0 } });
  const a = [];
  for (let i = 0; i < 6; i++) a.push(b.athlete({ ci, bib: 20 + i, rounds: i < 3 ? ['Q', 'F'] : ['Q'], orders: { Q: i + 1, F: 3 - i } }));
  // 前兩人完全同條件（並列第 1）、第 3、4 人完全同條件（並列第 3）、第 5 名、第 6 名零分
  b.ifsc(a[0], 'Q', [T(1), T(1), Z(1)]); b.ifsc(a[1], 'Q', [T(1), T(1), Z(1)]);
  b.ifsc(a[2], 'Q', [T(1), T(2), N]); b.ifsc(a[3], 'Q', [T(1), T(2), N]);
  b.ifsc(a[4], 'Q', [T(3), N, N]);
  // 決賽三人完全同條件：名次相同，但看出場序（大者較晚爬、較佳）與前場次名次
  [a[0], a[1], a[2]].forEach((x) => b.ifsc(x, 'F', [T(1), Z(1), N]));
  return b;
};

// 7. Spider 計分細節：舊格式單一數字、最高分不在最後一次、0 分、超出路線數的殘留資料
scenarios.syn7 = () => {
  const b = Builder('合成7 Spider 細節');
  const ci = b.cat('Spider組', { Q: { enabled: true, mode: 'spider', problems: 3, quota: 3, defaultTiers: [5, 10, 25] }, S: { enabled: false }, F: { enabled: false } });
  const p = []; for (let i = 0; i < 5; i++) p.push(b.athlete({ ci, bib: 70 + i }));
  b.spider(p[0], 'Q', 0, [10, 25, 5]);   // 最高分 25 在第 2 次（嘗試數 2）
  b.spider(p[0], 'Q', 1, [25, 25]);      // 同為最高分：取第一次（嘗試數 1）
  b.spider(p[1], 'Q', 0, 20);            // 舊格式單一數字
  b.spider(p[1], 'Q', 1, [0]);           // 0 分不計
  b.spider(p[1], 'Q', 2, [10, 10, 10]);
  b.spider(p[2], 'Q', 0, [25]); b.spider(p[2], 'Q', 1, [25, 25]);
  b.spider(p[3], 'Q', 0, [5, 5, 5, 25]);
  b.spider(p[3], 'Q', 7, [25]);          // 超出路線數的殘留資料（problems=3，路線 7 不計）
  return b;
};

fs.mkdirSync(OUT, { recursive: true });
const code = loadLegacyCode(); const index = [];
for (const [name, make] of Object.entries(scenarios)) {
  const b = make();
  const fx = { comp: b.comp, scores: b.scores };
  fs.writeFileSync(path.join(OUT, `legacy-${name}.json`), JSON.stringify(fx));
  const expected = runLegacy(code, fx);
  fs.writeFileSync(path.join(OUT, `expected-${name}.json`), JSON.stringify(expected));
  index.push(name); console.log(name, Object.keys(expected.rounds).join(',') || '(無輪次)');
}
fs.writeFileSync(path.join(OUT, 'index-syn.json'), JSON.stringify(index));
