import { useState, useEffect } from 'react';
import { getStampRewards, createStampReward, updateStampReward } from '../api/stampCard';

// 集點卡獎品設定（管理員／館長）：名稱、所需點數、庫存（留空＝不控管）、上架／下架。不刪除，只下架。
const errMsg = (e) => e?.response?.data?.message || e?.message || '操作失敗';
const input = { height: 34, borderRadius: 8, border: '0.5px solid #E8D5D5', padding: '0 10px', fontSize: 13, background: '#FBF5F5', outline: 'none', color: '#1a1a1a', boxSizing: 'border-box' };
const btn = (bg = '#C0392B') => ({ height: 34, borderRadius: 8, border: 'none', padding: '0 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: bg, color: '#fff' });

export default function StampRewardsAdmin() {
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState({ name: '', cost: '', stock: '', description: '' });
  const [edit, setEdit] = useState({});
  const [msg, setMsg] = useState(null);
  const load = () => getStampRewards().then((r) => setRows(r.data.rewards || [])).catch((e) => setMsg({ err: errMsg(e) }));
  useEffect(() => { load(); }, []);

  const add = async () => {
    setMsg(null);
    try { await createStampReward({ name: form.name, cost: Number(form.cost), stock: form.stock === '' ? null : Number(form.stock), description: form.description });
      setForm({ name: '', cost: '', stock: '', description: '' }); setMsg({ ok: '已新增獎品' }); load(); }
    catch (e) { setMsg({ err: errMsg(e) }); }
  };
  const save = async (r) => {
    const e = edit[r.id]; if (!e) return; setMsg(null);
    try { await updateStampReward(r.id, { name: e.name ?? r.name, cost: Number(e.cost ?? r.cost), stock: (e.stock ?? (r.stock ?? '')) === '' ? null : Number(e.stock ?? r.stock), description: e.description ?? r.description });
      setEdit((x) => { const n = { ...x }; delete n[r.id]; return n; }); setMsg({ ok: '已儲存' }); load(); }
    catch (er) { setMsg({ err: errMsg(er) }); }
  };
  const toggle = async (r) => { try { await updateStampReward(r.id, { active: !r.active }); load(); } catch (e) { setMsg({ err: errMsg(e) }); } };
  const set = (r, k, v) => setEdit((x) => ({ ...x, [r.id]: { ...(x[r.id] || {}), [k]: v } }));

  return (
    <div>
      <div style={{ fontSize: 12, color: '#999', lineHeight: 1.6, marginBottom: 12 }}>
        每個學期（梯次）學員有一張集點卡，每次給 1 點、最多累積 100 點，梯次結束後 2 個月內可在櫃檯兌換。所需點數最多 100。庫存留空＝不控管；有填庫存的，兌換時自動扣、作廢兌換時補回。改所需點數只影響之後的兌換。獎品不刪除，不用就「下架」。
      </div>
      {msg?.err && <div style={{ color: '#C0392B', fontSize: 13, marginBottom: 8 }}>⚠ {msg.err}</div>}
      {msg?.ok && <div style={{ color: '#2e7d32', fontSize: 13, marginBottom: 8 }}>✓ {msg.ok}</div>}

      <div style={{ border: '0.5px solid #E8D5D5', borderRadius: 10, padding: 10, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="獎品名稱" maxLength={40} style={{ ...input, width: 160 }} />
        <input value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} placeholder="所需點數" inputMode="numeric" style={{ ...input, width: 90 }} />
        <input value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="庫存（可空）" inputMode="numeric" style={{ ...input, width: 100 }} />
        <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="說明（選填）" maxLength={120} style={{ ...input, flex: 1, minWidth: 120 }} />
        <button onClick={add} disabled={!form.name.trim() || !form.cost} style={{ ...btn('#2D7D46'), opacity: (!form.name.trim() || !form.cost) ? .5 : 1 }}>＋ 新增獎品</button>
      </div>

      {rows === null && <div style={{ fontSize: 13, color: '#999' }}>載入中…</div>}
      {rows && rows.length === 0 && <div style={{ fontSize: 13, color: '#999' }}>還沒有獎品</div>}
      {(rows || []).map((r) => {
        const e = edit[r.id] || {};
        return (
          <div key={r.id} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: '8px 0', borderTop: '0.5px solid #F0E6E6', opacity: r.active ? 1 : .55 }}>
            <input value={e.name ?? r.name} onChange={(ev) => set(r, 'name', ev.target.value)} style={{ ...input, width: 160 }} />
            <input value={e.cost ?? r.cost} onChange={(ev) => set(r, 'cost', ev.target.value)} inputMode="numeric" style={{ ...input, width: 70 }} />
            <span style={{ fontSize: 12, color: '#999' }}>點</span>
            <input value={e.stock ?? (r.stock ?? '')} onChange={(ev) => set(r, 'stock', ev.target.value)} placeholder="不控管" inputMode="numeric" style={{ ...input, width: 80 }} />
            <span style={{ fontSize: 12, color: '#999' }}>庫存</span>
            <input value={e.description ?? r.description} onChange={(ev) => set(r, 'description', ev.target.value)} placeholder="說明" style={{ ...input, flex: 1, minWidth: 100 }} />
            {Object.keys(e).length > 0 && <button onClick={() => save(r)} style={btn()}>儲存</button>}
            <button onClick={() => toggle(r)} style={{ ...btn(r.active ? '#fff' : '#2D7D46'), color: r.active ? '#854F0B' : '#fff', border: r.active ? '0.5px solid #854F0B' : 'none' }}>{r.active ? '下架' : '上架'}</button>
          </div>
        );
      })}
    </div>
  );
}
