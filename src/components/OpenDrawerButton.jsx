import { useState } from 'react';

// 開錢櫃按鈕：呼叫本機發票列印代理（須在有接發票機／錢櫃的櫃檯電腦上操作），與結帳頁「獨立開錢箱」同一支 /open-drawer。
const PRINT_AGENT_URL = 'http://localhost:3399';

export default function OpenDrawerButton({ style }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const open = async () => {
    setBusy(true); setMsg('');
    try {
      const res = await fetch(`${PRINT_AGENT_URL}/open-drawer`, { method: 'POST' });
      const data = await res.json();
      setMsg(data.ok ? '✅ 已送出開櫃指令' : `❌ 開櫃失敗：${data.error || '未知錯誤'}`);
    } catch (e) {
      setMsg('❌ 無法連線到發票機（請確認本機已啟動列印代理程式）');
    } finally { setBusy(false); }
  };
  return (
    <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginTop:8, ...style }}>
      <button type="button" onClick={open} disabled={busy}
        style={{ height:34, padding:'0 14px', borderRadius:8, border:'none', background: busy ? '#ccc' : '#8B1A1A', color:'#fff', fontSize:12, fontWeight:600, cursor: busy ? 'not-allowed' : 'pointer' }}>
        {busy ? '開櫃中...' : '💰 開啟錢櫃'}
      </button>
      {msg && <span style={{ fontSize:12, color: msg.startsWith('✅') ? '#2D7D46' : '#A32D2D' }}>{msg}</span>}
    </div>
  );
}
