import axios from 'axios';

const BASE = import.meta.env.VITE_API_BASE || 'https://api.redrocktaiwan.com'; // VITE_API_BASE 只供本機測試（指向本機後端）；正式 build 不設＝正式網址

// 工作人員 client — 優先用 operatorToken，其次 stationToken，最後 token
const client = axios.create({ baseURL: BASE, timeout: 10000 });
client.interceptors.request.use(config => {
  // 優先 operatorToken（已打卡值班）→ token（個人帳號登入）→ stationToken（館別電腦，未打卡）
  const token = localStorage.getItem('operatorToken')
    || localStorage.getItem('token')
    || localStorage.getItem('stationToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  config.headers['X-Client-App'] = 'staff'; // 供後端統計會員端/員工端流量拆分（2026-08-20）
  return config;
});
// 讀取資料失敗（逾時／斷線／伺服器 5xx）→ 通知版面顯示紅色提示（見 components/LoadErrorBanner.jsx）。
// 各頁的 `catch (e) {}` 會把錯誤吞掉、畫面變成空清單，看起來像「沒有資料」（2026-10-14 場次出不來事件）；
// 在共用 client 集中偵測，不必逐頁改。只管 GET；4xx（權限/找不到/參數錯）屬預期回應不提示；背景輪詢類端點排除。
const SILENT_LOAD_URLS = ['/pending-tasks', '/version.json', '/client-errors', '/_diag'];
const notifyLoadError = (err) => {
  try {
    const cfg = err?.config;
    if (!cfg || String(cfg.method || '').toLowerCase() !== 'get') return;
    if (axios.isCancel?.(err)) return;
    if (cfg.responseType === 'blob') return; // 檔案下載失敗由呼叫端自己顯示訊息
    const status = err.response?.status;
    if (status && status < 500) return;
    const url = String(cfg.url || '');
    if (SILENT_LOAD_URLS.some(u => url.includes(u))) return;
    const detail = err.code === 'ECONNABORTED' ? '連線逾時' : (status ? `伺服器回應 ${status}` : '網路連線失敗');
    window.dispatchEvent(new CustomEvent('staff-load-error', { detail: { url, detail } }));
  } catch (_) { /* 提示本身絕不能再拋錯 */ }
};
client.interceptors.response.use(res => res, err => {
  notifyLoadError(err);
  // 登入端點本身的401是正常的「帳密錯誤/裝置驗證」回應，不是「已登入後token失效」，
  // 不該觸發清空登入狀態+整頁重導，否則登入表單永遠來不及顯示真正的錯誤訊息給使用者看
  const isLoginEndpoint = err.config?.url?.includes('/auth/staff/login')
    || err.config?.url?.includes('/auth/member/login')
    || err.config?.url?.includes('/stations/login');
  if (err.response?.status === 401 && !isLoginEndpoint) {
    // operator token 過期 → 清除 operator，保留 station，重新載入
    if (localStorage.getItem('operatorToken')) {
      localStorage.removeItem('operatorToken');
      localStorage.removeItem('operator');
      window.location.reload();
      return Promise.reject(err);
    }
    // 個人帳號登入(staff token) 過期 → 登出重導
    if (localStorage.getItem('token')) {
      localStorage.removeItem('token');
      localStorage.removeItem('staff');
      window.location.href = '/login';
      return Promise.reject(err);
    }
    // 館別電腦模式（僅 stationToken、尚未打卡值班）：個別 staff 端點 401 屬正常
    // （該 API 需打卡轉為 operator 身份），不應因此登出站台、重導登入頁。
  }
  return Promise.reject(err);
});

// 英／日文介面：把後端回傳的中文 message 依對照表翻成英日文（見 utils/apiErrorI18n.js）。
// 對照表很大，用動態載入，只有英日文介面第一次遇到帶 message 的回應時才載入（員工端、中文介面不會載入）。
// 回傳 Promise（需要翻譯時）或 null（不需要）。失敗就維持中文原文。
const translateMessageIfNeeded = (data) => {
  let lang = 'zh';
  try { lang = localStorage.getItem('memberLang') || 'zh'; } catch (e) { /* 無痕等情況 */ }
  if ((lang !== 'en' && lang !== 'ja') || !data || typeof data !== 'object' || typeof data.message !== 'string') return null;
  return import('../utils/apiErrorI18n').then(m => m.translateResponseData(data, lang)).catch(() => {});
};

// 會員 client
export const memberClient = axios.create({ baseURL: BASE, timeout: 10000 });
memberClient.interceptors.request.use(config => {
  const token = localStorage.getItem('member_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  config.headers['X-Client-App'] = 'member'; // 供後端統計會員端/員工端流量拆分（2026-08-20）
  return config;
});
memberClient.interceptors.response.use(res => {
  // 滑動續期：後端在 token 發出超過 1 天後，於 X-Refreshed-Token 帶新的 30 天 token（只在仍登入時換，避免登出後被延遲回應重新寫入）
  try {
    const fresh = res.headers && res.headers['x-refreshed-token'];
    if (fresh && localStorage.getItem('member_token')) localStorage.setItem('member_token', fresh);
  } catch (e) { /* localStorage 不可用就略過 */ }
  const p = translateMessageIfNeeded(res.data);
  return p ? p.then(() => res) : res;
}, err => {
  if (err.response?.status === 401 && !window.location.pathname.includes('/member/login')) {
    localStorage.removeItem('member_token');
    localStorage.removeItem('member');
    window.location.href = '/member/login';
  }
  const p = translateMessageIfNeeded(err.response?.data);
  return p ? p.then(() => Promise.reject(err)) : Promise.reject(err);
});

// 訪客公開報名頁 client（免登入：課程/工作坊/試上/比賽/體驗的公開連結報名頁）——
// 無 token、無 401 導轉，純粹補上 X-Client-App 標頭供流量拆分統計辨識
// （原本這 6 個頁面各自直接 import axios、從未帶標頭，永遠落在 unknown 桶，
// 不是快取問題、是結構性缺口，2026-08-21 補上）
export const publicClient = axios.create({ baseURL: BASE, timeout: 10000 });
publicClient.interceptors.request.use(config => {
  config.headers['X-Client-App'] = 'member';
  return config;
});
publicClient.interceptors.response.use(res => {
  const p = translateMessageIfNeeded(res.data);
  return p ? p.then(() => res) : res;
}, err => {
  const p = translateMessageIfNeeded(err.response?.data);
  return p ? p.then(() => Promise.reject(err)) : Promise.reject(err);
});

export default client;
