import client from './client';

// 新版計分系統（賽事管理）。後端 routes/compAdmin.js；COMP_DB_MODE=merged 才有效
const B = (id) => `/comp/${id}`;
export const listMyComps = () => client.get('/comp');
export const getCompOverview = (id) => client.get(`${B(id)}/overview`);
export const updateCompSettings = (id, patch) => client.put(`${B(id)}/settings`, patch);
export const saveCompCategories = (id, categories) => client.put(`${B(id)}/categories`, { categories });
export const addCompAthlete = (id, data) => client.post(`${B(id)}/athletes`, data);
export const updateCompAthlete = (id, aid, patch) => client.put(`${B(id)}/athletes/${aid}`, patch);
export const removeCompAthlete = (id, aid, round) => client.delete(`${B(id)}/athletes/${aid}`, { params: round ? { round } : {} });
export const reorderCompAthletes = (id, mode) => client.post(`${B(id)}/athletes-order`, { mode });
export const importCompAthletes = (id, file) => { const f = new FormData(); f.append('file', file); return client.post(`${B(id)}/athletes-import`, f, { timeout: 60000 }); };
export const getCompSeats = (id) => client.get(`${B(id)}/seats`);
export const saveCompSeats = (id, seats) => client.put(`${B(id)}/seats`, { seats });
export const assignSeatMember = (id, seatId, memberId) => client.post(`${B(id)}/seats/${seatId}/member`, { memberId });
export const issueSeatCode = (id, seatId) => client.post(`${B(id)}/seats/${seatId}/code`);
export const revokeSeat = (id, seatId) => client.delete(`${B(id)}/seats/${seatId}/holder`);
export const setCompManagers = (id, staffIds) => client.put(`${B(id)}/managers`, { staffIds });
export const previewFinishRound = (id, cat, round, advIds) => client.post(`${B(id)}/categories/${cat}/rounds/${round}/finish-preview`, advIds ? { advIds } : {});
export const finishRound = (id, cat, round, advIds) => client.post(`${B(id)}/categories/${cat}/rounds/${round}/finish`, advIds ? { advIds } : {});
export const correctCompResult = (id, round, body) => client.put(`${B(id)}/results/${round}`, body);
export const computeCompFinal = (id) => client.post(`${B(id)}/final-standings`);
export const saveCompScheduleEvents = (id, events) => client.put(`${B(id)}/schedule-events`, { events });
export const saveCompPhotos = (id, albums) => client.put(`${B(id)}/photos`, { albums });
