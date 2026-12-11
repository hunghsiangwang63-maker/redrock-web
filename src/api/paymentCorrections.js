import client from './client';

// 非入場收款事後更正（比賽／課程／體驗／器材租借）；管理員限定
export const getPaymentCorrectionContext = (kind, id) => client.get('/payment-corrections/context', { params: { kind, id } });
export const previewPaymentCorrection = (data) => client.post('/payment-corrections/preview', data);
export const applyPaymentCorrection = (data) => client.post('/payment-corrections/apply', data);
