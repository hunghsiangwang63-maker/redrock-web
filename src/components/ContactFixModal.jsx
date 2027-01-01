import { useEffect, useState } from 'react';
import Modal from './Modal';
import { getContactFixEligibility, applyContactFix } from '../api/members';

// 櫃檯修正「尚未完成註冊」會員的聯絡資料。哪些欄位可改由後端 getEligibility 決定，這裡只負責顯示與送出。
export default function ContactFixModal({ memberId, onClose, onDone }) {
  const [el, setEl] = useState(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ email: '', parentEmail: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    getContactFixEligibility(memberId).then(r => setEl(r.data)).catch(e => setErr(e.response?.data?.message || '載入失敗'));
  }, [memberId]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const anyFilled = ['email', 'parentEmail', 'phone'].some(k => form[k].trim());

  const submit = async () => {
    const body = {};
    ['email', 'parentEmail', 'phone'].forEach(k => { if (form[k].trim()) body[k] = form[k].trim(); });
    const lines = [];
    if (body.phone) lines.push(`電話：${el.phone} → ${body.phone}`);
    if (body.email) lines.push(`Email：${el.email || '（空）'} → ${body.email}`);
    if (body.parentEmail) lines.push(`家長 Email：${el.parentEmail || '（空）'} → ${body.parentEmail}`);
    if (!window.confirm(`確認修改 ${el.name} 的聯絡資料？\n\n${lines.join('\n')}\n\n修改會留下稽核紀錄。`)) return;
    setSaving(true); setErr('');
    try {
      const r = await applyContactFix(memberId, body);
      setResult(r.data.results); onDone && onDone();
    } catch (e) { setErr(e.response?.data?.message || '修改失敗，請稍後再試'); }
    finally { setSaving(false); }
  };

  const field = (key, label, current, can, why, placeholder) => (
    <div style={{ marginBottom:14 }}>
      <div style={{ fontSize:12, color:'#666', marginBottom:4 }}>{label}　<span style={{ color:'#999' }}>目前：{current || '—'}</span></div>
      {can ? (
        <input value={form[key]} onChange={e => set(key, e.target.value)} placeholder={placeholder}
          style={{ width:'100%', height:36, padding:'0 10px', border:'1px solid #E8D5D5', borderRadius:8, fontSize:14, boxSizing:'border-box' }} />
      ) : (
        <div style={{ fontSize:12, color:'#999', background:'#F7F3F3', borderRadius:8, padding:'8px 10px' }}>🔒 {why}</div>
      )}
    </div>
  );

  return (
    <Modal title="修正聯絡資料（尚未完成註冊）" onClose={onClose} width={460}>
      {err && <div style={{ background:'#FCEBEB', color:'#A32D2D', borderRadius:8, padding:'8px 12px', fontSize:13, marginBottom:12 }}>{err}</div>}
      {!el && !err && <div style={{ color:'#999', fontSize:13 }}>載入中…</div>}
      {el && !result && (
        <>
          <div style={{ fontSize:12, color:'#999', marginBottom:12 }}>{el.name}　只填要修改的欄位，沒填的不會動。</div>
          {field('email', 'Email', el.email, el.canEditEmail, el.emailReason, '新的 Email（改完會自動重寄驗證信）')}
          {field('parentEmail', '家長 Email（聲明書）', el.parentEmail, el.canEditParentEmail, el.parentEmailReason, '新的家長 Email（改完會自動重寄簽署連結）')}
          {field('phone', '電話', el.phone, el.canEditPhone, el.phoneReason, '新的電話（僅限剛註冊、尚無任何使用紀錄者）')}
          <div style={{ display:'flex', gap:8, justifyContent:'flex-end', marginTop:8 }}>
            <button onClick={onClose} style={{ height:34, padding:'0 14px', borderRadius:8, border:'1px solid #E8D5D5', background:'#fff', color:'#666', cursor:'pointer' }}>取消</button>
            <button onClick={submit} disabled={!anyFilled || saving}
              style={{ height:34, padding:'0 16px', borderRadius:8, border:'none', background: anyFilled ? '#8B1A1A' : '#ccc', color:'#fff', cursor: anyFilled ? 'pointer' : 'not-allowed' }}>
              {saving ? '處理中…' : '確認修改'}
            </button>
          </div>
        </>
      )}
      {result && (
        <div style={{ fontSize:13, lineHeight:1.8 }}>
          <div style={{ color:'#2D7D46', fontWeight:600, marginBottom:6 }}>✅ 已修改</div>
          {result.phone && <div>電話：{result.phone.before} → {result.phone.after}</div>}
          {result.email && <div>Email：{result.email.before || '—'} → {result.email.after}　{result.email.verificationSent ? '（驗證信已寄出）' : '⚠️ 驗證信未寄出，請請會員到登入頁按「重新寄送」'}</div>}
          {result.parentEmail && <div>家長 Email：{result.parentEmail.before || '—'} → {result.parentEmail.after}　{result.parentEmail.linkSent ? '（簽署連結已寄出）' : (result.parentEmail.note || (result.parentEmail.sendError ? '⚠️ 簽署連結未寄出：' + result.parentEmail.sendError : ''))}</div>}
          <div style={{ textAlign:'right', marginTop:14 }}>
            <button onClick={onClose} style={{ height:34, padding:'0 16px', borderRadius:8, border:'none', background:'#8B1A1A', color:'#fff', cursor:'pointer' }}>完成</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
