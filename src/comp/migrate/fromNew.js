/** 新統一格式 → 計分引擎的 model（與 engine/model.js 的 fromLegacy 產出相同結構）。 */
import { RK } from '../engine/constants.js';

export function fromNew({ competition, athletes, results }) {
  const catIdxOf = {}; competition.categories.forEach((c, i) => { catIdxOf[c.id] = i; });
  const categories = competition.categories.map((c) => {
    const rounds = {};
    for (const r of RK) {
      const x = c.rounds[r] || { enabled: false };
      if (!x.enabled && x.mode === undefined) { rounds[r] = { enabled: false }; continue; }
      const probPoints = {}; (x.routes || []).forEach((rt, i) => { if (rt && rt.points != null) probPoints[i] = rt.points; });
      rounds[r] = { enabled: !!x.enabled, mode: x.mode, quota: x.quota, genderQuota: x.genderQuota, problems: (x.routes || []).length, pointsPerProblem: x.defaultPoints, probPoints };
    }
    return { name: c.name, color: c.color, rounds };
  });
  const map = new Map();
  for (const a of athletes) {
    map.set(a.id, { id: a.id, origId: a.registrationId || a.id.replace(/_c\d+$/, ''), bib: a.bib, name: a.name, gender: a.gender, team: a.team, catIdx: catIdxOf[a.categoryId], honorary: !!a.honorary, rounds: { ...a.participation } });
  }
  const finishedRounds = {}; competition.categories.forEach((c, ci) => RK.forEach((r) => { if (c.rounds[r]?.finished) finishedRounds[`${ci}_${r}`] = true; }));
  const res = { ifsc: {}, spider: {}, rumble: {} };
  for (const r of RK) { res.ifsc[r] = results[r]?.ifsc || {}; res.spider[r] = results[r]?.spider || {}; res.rumble[r] = results[r]?.rumble || {}; }
  return { categories, finishedRounds, athletes: map, results: res };
}
