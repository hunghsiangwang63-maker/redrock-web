import { useState, useEffect } from 'react';
import { getStampMember, grantStamp, redeemStamp, voidStampEntry } from '../api/stampCard';

// 小蜘蛛人集點卡（員工端）：餘額、給點、兌換獎品、點數紀錄（管理員可作廢）。
// 給點＝任何員工；兌換＝櫃檯當場兌換並交付獎品；作廢＝管理員／館長。
const errMsg = (e) => e?.response?.data?.message || e?.message || '操作失敗';
const REASONS = [['good', '表現良好'], ['homework', '完成功課'], ['other', '其他']];
const input = { height: 34, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, background: '#FBF5F5', outline: 'none', color: '#1a1a1a', boxSizing: 'border-box' };
const btn = (bg = '#C0392B', extra = {}) => ({ height: 34, borderRadius: 8, border: 'none', padding: '0 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: bg, color: '#fff', ...extra });

export default function StampPanel({ memberId, isAdmin, onChanged }) {
  const [data, setData] = useState(null);
  const [pts, setPts] = useState(1);
  const [reason, setReason] = useState('good');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const load = async () => {
    try { const r = await getStampMember(memberId); setData(r.data); }
    catch (e) { setMsg({ err: errMsg(e) }); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [memberId]);
  const changed = async () => { await load(); onChanged && onChanged(); };

  const give = async () => {
    setBusy('grant'); setMsg(null);
    try { await grantStamp({ memberId, points: pts, reason, note }); setNote(''); setMsg({ ok: `已給 ${pts} 點` }); await changed(); }
    catch (e) { setMsg({ err: errMsg(e) }); }
    setBusy('');
  };
  const redeem = async (r) => {
    if (!window.confirm(`兌換「${r.name}」（${r.cost} 點）？\n兌換後請當場交付獎品。`)) return;
    setBusy(r.id); setMsg(null);
    try { await redeemStamp({ memberId, rewardId: r.id, quantity: 1 }); setMsg({ ok: `已兌換「${r.name}」，請交付獎品` }); await changed(); }
    catch (e) { setMsg({ err: errMsg(e) }); }
    setBusy('');
  };
  const voidIt = async (e) => {
    const reasonTxt = window.prompt('作廢原因（誤登請填寫）：');
    if (!reasonTxt) return;
    try { await voidStampEntry(e.id, reasonTxt); setMsg({ ok: '已作廢' }); await changed(); }
    catch (er) { setMsg({ err: errMsg(er) }); }
  };

  if (!data) return <div style={{ fontSize: 13, color: '#999' }}>{msg?.err ? <span style={{ color: '#C0392B' }}>{msg.err}</span> : '載入中…'}</div>;
  const bal = data.balance;
  return (
    <div>
      <div style={{ textAlign: 'center', padding: '8px 0 14px' }}>
        <div style={{ fontSize: 12, color: '#999' }}>目前點數</div>
        <div style={{ fontSize: 40, fontWeight: 800, color: '#C0392B', lineHeight: 1.1 }}>⭐ {bal}</div>
      </div>
      {msg?.err && <div style={{ color: '#C0392B', fontSize: 13, marginBottom: 8 }}>⚠ {msg.err}</div>}
      {msg?.ok && <div style={{ color: '#2e7d32', fontSize: 13, marginBottom: 8 }}>✓ {msg.ok}</div>}

      {data.enrolled ? (
        <div style={{ border: '0.5px solid #E8D5D5', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>＋ 給點</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select value={pts} onChange={(e) => setPts(Number(e.target.value))} style={{ ...input, width: 80 }}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} 點</option>)}
            </select>
            <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...input, width: 120 }}>
              {REASONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} placeholder={reason === 'other' ? '備註（必填）' : '備註（選填）'} style={{ ...input, flex: 1, minWidth: 120 }} />
            <button disabled={busy === 'grant' || (reason === 'other' && !note.trim())} onClick={give} style={btn('#C0392B', { opacity: (busy === 'grant' || (reason === 'other' && !note.trim())) ? .5 : 1 })}>
              {busy === 'grant' ? '送出中…' : '給點'}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: '#999', marginBottom: 12 }}>這位目前不是小蜘蛛人班的正式學員，無法給點（仍可兌換已累積的點數）。</div>
      )}

      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>🎁 兌換獎品</div>
      {data.rewards.filter((r) => r.active).length === 0 && <div style={{ fontSize: 12, color: '#999', marginBottom: 12 }}>還沒有上架的獎品（管理員到「獎品設定」新增）。</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: 8, marginBottom: 14 }}>
        {data.rewards.filter((r) => r.active).map((r) => {
          const can = bal >= r.cost && !r.soldOut;
          return (
            <div key={r.id} style={{ border: '0.5px solid #E8D5D5', borderRadius: 10, padding: 10, background: can ? '#FFFDF5' : '#fff' }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{r.name}</div>
              {r.description && <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{r.description}</div>}
              <div style={{ fontSize: 12, color: '#854F0B', marginTop: 4 }}>⭐ {r.cost} 點{r.stock !== undefined && r.stock !== null ? `・庫存 ${r.stock}` : ''}</div>
              <button disabled={!can || busy === r.id} onClick={() => redeem(r)} style={btn(can ? '#2D7D46' : '#B5B5B5', { marginTop: 6, width: '100%', height: 30, fontSize: 12 })}>
                {r.soldOut ? '已無庫存' : bal < r.cost ? `還差 ${r.cost - bal} 點` : busy === r.id ? '兌換中…' : '兌換'}
              </button>
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>📒 點數紀錄</div>
      {data.ledger.length === 0 && <div style={{ fontSize: 12, color: '#999' }}>還沒有紀錄</div>}
      {data.ledger.map((e) => (
        <div key={e.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, padding: '5px 0', borderTop: '0.5px solid #F0E6E6', opacity: e.voided ? .5 : 1 }}>
          <span style={{ color: '#999', minWidth: 78, fontVariantNumeric: 'tabular-nums' }}>{e.date}</span>
          <span style={{ minWidth: 40, fontWeight: 700, color: e.points > 0 ? '#2D7D46' : '#C0392B', textDecoration: e.voided ? 'line-through' : 'none' }}>{e.points > 0 ? '+' : ''}{e.points}</span>
          <span style={{ flex: 1 }}>{e.type === 'redeem' ? `兌換「${e.rewardName}」${e.quantity > 1 ? ` ×${e.quantity}` : ''}` : e.reasonLabel}{e.note ? `：${e.note}` : ''}
            {e.voided && <span style={{ color: '#A32D2D' }}>（已作廢：{e.voidReason}）</span>}</span>
          <span style={{ color: '#aaa' }}>{e.createdByName}</span>
          {isAdmin && !e.voided && <button onClick={() => voidIt(e)} style={{ border: '0.5px solid #A32D2D', background: '#fff', color: '#A32D2D', borderRadius: 6, fontSize: 11, padding: '1px 8px', cursor: 'pointer' }}>作廢</button>}
        </div>
      ))}
    </div>
  );
}
