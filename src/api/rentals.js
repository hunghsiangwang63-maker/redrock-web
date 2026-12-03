import client, { memberClient } from './client';

export const getRentalSettings = () => memberClient.get('/rentals/settings');           // 會員端（member token）
export const getRentalSettingsStaff = () => client.get('/rentals/settings');            // 員工端（staff token；誤用 memberClient 會 401 被攔截器踢去會員登入頁）
export const updateRentalSettings = (data) => client.put('/rentals/settings', data);
export const applyRental = (data) => memberClient.post('/rentals/apply', data);
export const getCrashPadAvailability = (params) => memberClient.get('/rentals/availability', { params });   // 抱石墊剩餘數量（會員申請畫面）
export const getMyRentals = () => memberClient.get('/rentals/my');
export const getRentals = (params) => client.get('/rentals', { params });
export const getRentalStats = (params) => client.get('/rentals/stats', { params });
export const getCrashPadCalendar = (month) => client.get('/rentals/crashpad-calendar', { params: { month } });
export const confirmRental = (id, data) => client.post(`/rentals/${id}/confirm`, data);
export const cancelRentalMember = (id) => memberClient.post(`/rentals/${id}/cancel`);
export const updateRentalMember = (id, data) => memberClient.put(`/rentals/${id}`, data);
export const cancelRentalStaff = (id) => client.post(`/rentals/${id}/cancel`);
export const updateRentalStaff = (id, data) => client.put(`/rentals/${id}`, data);
export const saveRentalStaffNote = (id, staffNote) => client.put(`/rentals/${id}/staff-note`, { staffNote });
export const returnRentalDeposit = (id, data) => client.post(`/rentals/${id}/return-deposit`, data || {});
export const returnRental = (id, data) => client.post(`/rentals/${id}/return`, data);

// 器材租借開立發票（手動記帳版，比照課程/比賽/入場同一套 InvoiceModal）
export const getRentalInvoices = (rentalId) => client.get(`/rentals/${rentalId}/invoices`);
export const createRentalInvoice = (rentalId, data) => client.post(`/rentals/${rentalId}/invoices`, data);
export const voidRentalInvoice = (id, voidReason) => client.post(`/rentals/invoices/${id}/void`, { voidReason });
// 抱石墊數量管制設定（各館常態數量、提前預約天數、兩館合計上限）：管理員／館長
export const getRentalStockSettings = () => client.get('/rentals/stock-settings');
export const saveRentalStockSettings = (data) => client.put('/rentals/stock-settings', data);
export const resetRentalStockSettings = () => client.delete('/rentals/stock-settings');
