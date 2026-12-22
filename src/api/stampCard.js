import client, { memberClient } from './client';

// 員工端：小蜘蛛人集點卡
export const getStampMember = (memberId) => client.get(`/stamp-card/member/${memberId}`);
export const grantStamp = (data) => client.post('/stamp-card/grant', data);
export const redeemStamp = (data) => client.post('/stamp-card/redeem', data);
export const voidStampEntry = (id, reason) => client.post(`/stamp-card/ledger/${id}/void`, { reason });
export const getStampRewards = () => client.get('/stamp-card/rewards');
export const createStampReward = (data) => client.post('/stamp-card/rewards', data);
export const updateStampReward = (id, data) => client.put(`/stamp-card/rewards/${id}`, data);

// 會員端
export const getMyStamp = (memberId) => memberClient.get(`/stamp-card/member/${memberId}`);
