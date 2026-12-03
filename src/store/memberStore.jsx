import { useState, useEffect, createContext, useContext } from 'react';
import { memberClient } from '../api/client';
import { getMemberLang } from '../utils/memberI18n';

// 把目前介面語言存到會員資料（Email 等通知依此選語言）。
// 這台裝置「已同步過的語言」記在 localStorage.memberLangSynced，語言變了或從沒同步過才送（失敗下次再試）。
// 中文是預設，從沒同步過又是中文就不必送。
const syncMemberLang = () => {
  try {
    if (!localStorage.getItem('member_token')) return;
    const lang = getMemberLang();
    const synced = localStorage.getItem('memberLangSynced');
    if (synced === lang || (!synced && lang === 'zh')) return;
    memberClient.put('/auth/member/lang', { lang })
      .then(() => { try { localStorage.setItem('memberLangSynced', lang); } catch {} })
      .catch(() => {});
  } catch {}
};

const MemberContext = createContext(null);

export const MemberProvider = ({ children }) => {
  const [member, setMember] = useState(() => {
    const m = localStorage.getItem('member');
    return m ? JSON.parse(m) : null;
  });
  // ?sim=<token> 自動登入：同步（首次 render 前）判定，避免路由守衛在會員載入前先導去登入
  const [simResolving, setSimResolving] = useState(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('sim');
      if (t) { localStorage.setItem('member_token', t); return true; } // 同步先寫 token
    } catch (e) {}
    return false;
  });

  const login = (token, memberData) => {
    localStorage.setItem('member_token', token);
    localStorage.setItem('member', JSON.stringify(memberData));
    // 會員用不同的 key 避免跟工作人員衝突
    setMember(memberData);
    setTimeout(syncMemberLang, 0);
  };

  const logout = () => {
    localStorage.removeItem('member_token');
    localStorage.removeItem('member');
    setMember(null);
  };

  // 局部更新會員資料（例如簽署waiver後刷新blockReasons，不需重新登入）
  const updateMember = (patch) => {
    setMember(prev => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      localStorage.setItem('member', JSON.stringify(next));
      return next;
    });
  };

  // App 載入時若已登入 → 向後端刷新最新會員資料（含即時 isTeamMember/blockReasons），
  // 避免「登入後才被加入隊員」的人身分卡在登入當下的快取（需手動 refresh 才更新）。
  useEffect(() => {
    // ?sim= 已於同步階段寫入 token；此處移除網址參數（避免外流）
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('sim')) {
        params.delete('sim');
        const q = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (q ? '?' + q : ''));
      }
    } catch (e) {}
    if (!localStorage.getItem('member_token')) { setSimResolving(false); return; }
    memberClient.get('/auth/member/me')
      .then(res => {
        const fresh = res.data?.member;
        if (fresh && fresh.id) {
          setMember(prev => {
            const next = { ...(prev || {}), ...fresh };
            localStorage.setItem('member', JSON.stringify(next));
            return next;
          });
        }
      })
      .then(() => syncMemberLang())
      .catch(() => {}) // 失敗（離線等）維持既有快取；401 由 client 攔截器處理
      .finally(() => setSimResolving(false)); // 解析完 → 路由守衛可放行
  }, []);

  return (
    <MemberContext.Provider value={{ member, login, logout, updateMember, isLoggedIn: !!member, simResolving }}>
      {member?.isSimulation && (
        <div style={{ position:'fixed', top:0, left:0, right:0, zIndex:9999, background:'#8B6914', color:'#fff', textAlign:'center', fontSize:12, fontWeight:600, padding:'5px 8px', letterSpacing:0.3 }}>
          🧪 模擬報名模式 — 此為員工測試流程，送出不會真正報名、不佔名額
        </div>
      )}
      {children}
    </MemberContext.Provider>
  );
};

export const useMember = () => useContext(MemberContext);
