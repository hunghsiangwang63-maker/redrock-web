import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { memberLogin, resendMemberVerification } from '../../api/memberAuth';
import { useMember } from '../../store/memberStore.jsx';
import PasswordInput from '../../components/PasswordInput';
import { t, tt, toggleMemberLang, nextLangLabel } from '../../utils/memberI18n';
import { isHalloween } from '../../utils/halloween';
import { getActiveSeason } from '../../seasons';
import { SeasonScene, SeasonGreeting } from '../../seasons/SeasonDeco';
import { HalloweenScene, HalloweenGreeting, PumpkinPatch, HW, Web } from '../../components/HalloweenDeco';

const inputStyle = { width:'100%', height:44, borderRadius:10, border:'0.5px solid #E8D5D5', padding:'0 14px', fontSize:15, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' };

export default function MemberLoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, isLoggedIn } = useMember();
  const navigate = useNavigate();
  const _redirect = new URLSearchParams(useLocation().search).get('redirect');

  // Email 未驗證面板狀態
  const [needsVerify, setNeedsVerify] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMsg, setResendMsg] = useState('');

  // 等 isLoggedIn 真的變成 true 才跳頁，避免手機上 setState 還沒完成就 navigate 的 race condition
  useEffect(() => {
    // /payment/result：線上付款完成後導回的結果頁（街口常在另一個瀏覽器／App 內建瀏覽器開啟，沒有登入狀態，登入後要回到結果頁才會續接入場 QR）
    if (isLoggedIn) navigate((_redirect && (_redirect.startsWith('/member/') || _redirect.startsWith('/comp/') || _redirect.startsWith('/payment/result'))) ? _redirect : '/member/home', { replace: true });
  }, [isLoggedIn]);

  const normId = () => identifier.includes('@') ? identifier.trim() : identifier.replace(/[\s-]/g, '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setResendMsg('');
    setLoading(true);
    try {
      const res = await memberLogin(normId(), password);
      login(res.data.token, res.data.member);
      // navigate 移到 useEffect，等 isLoggedIn 更新後再跳
    } catch (err) {
      // Email 尚未驗證：切到驗證面板（可重寄 / 改 email）
      if (err.response?.status === 403 && err.response?.data?.error === 'EMAIL_NOT_VERIFIED') {
        setVerifyEmail(err.response.data.email || '');
        setNewEmail(err.response.data.email || '');
        setNeedsVerify(true);
      } else {
        setError(err.response?.data?.message || t('登入失敗，請確認手機號碼與密碼'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResendMsg('');
    setError('');
    setResendLoading(true);
    try {
      const changed = editingEmail && newEmail && newEmail !== verifyEmail ? newEmail : undefined;
      const res = await resendMemberVerification(normId(), password, changed);
      if (res.data.alreadyVerified) {
        // 已驗證（可能剛在別的分頁點了連結）→ 回登入讓他直接登入
        setNeedsVerify(false);
        setError(t('此帳號已完成驗證，請重新登入'));
        return;
      }
      if (res.data.email) setVerifyEmail(res.data.email);
      setEditingEmail(false);
      setResendMsg(`${t('驗證信已寄至 ')}${res.data.email || verifyEmail}${t('，請至信箱點擊連結完成驗證')}`);
    } catch (err) {
      setError(err.response?.data?.message || t('重寄失敗，請確認密碼是否正確'));
    } finally {
      setResendLoading(false);
    }
  };

  const halloween = isHalloween();
  const season = getActiveSeason();
  return (
    <div style={{ minHeight:'100vh', background: halloween ? `linear-gradient(180deg,#1E0F38 0%,${HW.night2} 60%,#7B3FA0 100%)` : '#F7F3F3', display:'flex', alignItems:'center', justifyContent:'center', padding:16, position:'relative', overflow:'hidden' }}>
      {halloween && <><Web size={120} /><Web size={120} flip /></>}
      <div style={{ width:'100%', maxWidth:360 }}>
        {halloween && <HalloweenScene />}
        {season && <SeasonScene season={season} />}
        {/* Logo */}
        <div style={{ textAlign:'center', marginBottom:32, position:'relative' }}>
          <div onClick={toggleMemberLang}
            style={{ position:'absolute', right:0, top:0, height:26, padding:'0 10px', borderRadius:13, border:'0.5px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:11, fontWeight:600, display:'flex', alignItems:'center', gap:4, cursor:'pointer' }}>
            🌐 {nextLangLabel()}
          </div>
          <div style={{ fontFamily:'Georgia,serif', fontStyle:'italic', fontWeight:700, fontSize:36, color: halloween ? HW.orangeL : '#8B1A1A' }}>RedRock</div>
          <div style={{ fontSize:12, color: halloween ? '#E9DDF7' : '#999', marginTop:4, letterSpacing:1 }}>{t('紅石攀岩館 會員')}</div>
        </div>

        <div style={{ borderRadius:16, padding:24, background: halloween ? '#FFF6E8' : '#fff', border: halloween ? `2px solid ${HW.orange}` : '0.5px solid #E8D5D5', boxShadow: halloween ? '0 0 0 4px rgba(242,140,40,.25), 0 10px 30px rgba(0,0,0,.3)' : '0 4px 24px rgba(0,0,0,.06)' }}>
          {needsVerify ? (
            /* ── Email 未驗證面板 ── */
            <div>
              <div style={{ textAlign:'center', marginBottom:16 }}>
                <div style={{ fontSize:36, marginBottom:8 }}>✉️</div>
                <div style={{ fontWeight:600, fontSize:16, marginBottom:6 }}>{t('請先完成 Email 驗證')}</div>
                <div style={{ fontSize:13, color:'#888', lineHeight:1.7, textAlign:'left' }}>
                  {t('您的帳號尚未驗證，無法登入。')}<br />
                  {t('驗證信已寄至：')}
                </div>
                <div style={{ fontSize:14, color:'#8B1A1A', fontWeight:600, margin:'6px 0 2px', wordBreak:'break-all' }}>{verifyEmail || t('（未設定）')}</div>
              </div>

              {editingEmail ? (
                <div style={{ marginBottom:14 }}>
                  <label style={{ fontSize:12, color:'#6b6b6b', display:'block', marginBottom:5 }}>{t('更正 Email')}</label>
                  <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)}
                    placeholder="you@example.com" style={inputStyle}/>
                </div>
              ) : (
                <div style={{ textAlign:'center', marginBottom:12 }}>
                  <span style={{ color:'#8B1A1A', fontSize:13, cursor:'pointer', textDecoration:'underline' }}
                    onClick={() => { setEditingEmail(true); setNewEmail(verifyEmail); }}>
                    {t('Email 打錯了？點此更正')}
                  </span>
                </div>
              )}

              {resendMsg && (
                <div style={{ background:'#EAF6EC', border:'0.5px solid #BFE3C6', borderRadius:8, padding:'9px 12px', fontSize:12, color:'#2E7D3A', marginBottom:14 }}>
                  {resendMsg}
                </div>
              )}
              {error && (
                <div style={{ background:'#FCEBEB', border:'0.5px solid #F5C4C4', borderRadius:8, padding:'9px 12px', fontSize:12, color:'#A32D2D', marginBottom:14 }}>
                  {error}
                </div>
              )}

              <button type="button" onClick={handleResend} disabled={resendLoading}
                style={{ width:'100%', height:48, borderRadius:12, background: resendLoading ? '#C0B8B8' : '#8B1A1A', color:'#fff', border:'none', fontSize:15, fontWeight:500, cursor: resendLoading ? 'not-allowed' : 'pointer' }}>
                {resendLoading ? t('寄送中...') : (editingEmail ? t('更正並重寄驗證信') : t('重寄驗證信'))}
              </button>
              <button type="button" onClick={() => { setNeedsVerify(false); setEditingEmail(false); setResendMsg(''); setError(''); }}
                style={{ marginTop:12, width:'100%', background:'none', border:'none', color:'#8B1A1A', fontSize:13, cursor:'pointer', textDecoration:'underline' }}>
                {t('返回登入')}
              </button>
            </div>
          ) : (
            /* ── 登入表單 ── */
            <>
            {_redirect && _redirect.startsWith('/payment/result') && (
              <div style={{ background:'#EAF6EE', border:'1px solid #9BD3AE', borderRadius:10, padding:'10px 12px', marginBottom:12, fontSize:13, color:'#2D7D46', lineHeight:1.6, textAlign:'left' }}>
                {tt('付款已送出。因為付款後換了瀏覽器視窗，需要重新登入一次；登入後會自動確認付款結果，並顯示入場 QR。', 'Your payment was sent. Because the payment opened in a different browser window, please log in again — your payment result and entry QR will then appear automatically.', 'お支払いを送信しました。決済後にブラウザが切り替わったため、もう一度ログインしてください。ログイン後に結果確認と入場QRが自動で表示されます。')}
              </div>
            )}
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:12, color:'#6b6b6b', display:'block', marginBottom:5 }}>{t('手機號碼 / Email')}</label>
                <input type="text" value={identifier} onChange={e => setIdentifier(e.target.value)}
                  placeholder={tt('09XXXXXXXX 或 email@example.com', '09XXXXXXXX or email@example.com', '09XXXXXXXX または email@example.com')} required
                  style={inputStyle}/>
              </div>
              <div style={{ marginBottom:20 }}>
                <label style={{ fontSize:12, color:'#6b6b6b', display:'block', marginBottom:5 }}>{t('密碼')}</label>
                <PasswordInput value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••" required
                  style={inputStyle}/>
              </div>

              {error && (
                <div style={{ background:'#FCEBEB', border:'0.5px solid #F5C4C4', borderRadius:8, padding:'9px 12px', fontSize:12, color:'#A32D2D', marginBottom:14 }}>
                  {error}
                </div>
              )}

              <button type="submit" disabled={loading}
                style={{ width:'100%', height:48, borderRadius:12, background: loading ? '#C0B8B8' : (halloween ? `linear-gradient(90deg,${HW.orange},#E8503E)` : '#8B1A1A'), color:'#fff', border:'none', fontSize:15, fontWeight:500, cursor: loading ? 'not-allowed' : 'pointer' }}>
                {loading ? t('登入中...') : t('登入')}
              </button>
              <button type="button" onClick={() => navigate('/member/forgot-password')}
                style={{ marginTop:12, width:'100%', background:'none', border:'none', color:'#8B1A1A', fontSize:13, cursor:'pointer', textDecoration:'underline' }}>
                {t('忘記密碼？')}
              </button>
            </form>
            </>
          )}

          {!needsVerify && (
            <div style={{ textAlign:'center', marginTop:16, fontSize:12, color:'#999' }}>
              {t('還沒有帳號？')}<span style={{ color:'#8B1A1A', cursor:'pointer' }} onClick={() => navigate('/member/register')}>{t('立即註冊（Register）')}</span>
            </div>
          )}
        </div>
        {halloween && <HalloweenGreeting />}
        {season && <SeasonGreeting season={season} />}
        {halloween && <PumpkinPatch style={{ marginTop:14 }} />}
      </div>
    </div>
  );
}
