import { useState, useEffect, useRef } from 'react';
import client from '../api/client';
import { downloadFile } from '../utils/downloadFile';
import Modal from './Modal';

// 保險要保文件（富邦旅平險）：上傳富邦寄來的待簽 PDF → 全員建檔且體驗結束後，由系統疊上會員簽名與公司章，下載可回傳富邦的 PDF。
// 簽名與章只在後端處理；這裡只顯示各人狀態。產生下載與設定公司章僅管理員／館長。
const STATUS_ICON = { ok: '✅', no_participant: '❓', no_member: '⏳', no_signature: '⏳', no_guardian: '⏳' };
const STAMP_LABEL = { bigTop: '大章（上）', smallTop: '小章（上）', bigBottom: '大章（下）', smallBottom: '小章（下）' };
const btn = (bg, color = '#fff', extra = {}) => ({ height: 30, padding: '0 12px', borderRadius: 6, background: bg, color, border: 'none', fontSize: 12, cursor: 'pointer', ...extra });

export default function InsuranceDocsModal({ booking, isAdmin, onClose }) {
  const [docs, setDocs] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [label, setLabel] = useState('成人');
  const fileRef = useRef(null);
  const [stamps, setStamps] = useState(null);
  const stampRefs = useRef({});

  const load = async () => {
    try {
      const r = await client.get(`/experience-bookings/${booking.id}/insurance-docs`);
      setDocs(r.data.docs || []); setErr('');
    } catch (e) { setErr(e.response?.data?.message || '載入失敗（連線逾時或伺服器忙碌）'); }
    if (isAdmin) { try { const r = await client.get('/experience-bookings/insurance-stamps'); setStamps(r.data); } catch (_) { /* 略過 */ } }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [booking.id]);

  const upload = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) { setErr('請先選擇富邦寄來的 PDF 檔'); return; }
    setBusy('upload'); setErr('');
    try {
      const fd = new FormData(); fd.append('file', f); fd.append('label', label || '');
      await client.post(`/experience-bookings/${booking.id}/insurance-docs`, fd, { timeout: 60000 });
      if (fileRef.current) fileRef.current.value = '';
      await load();
    } catch (e) { setErr(e.response?.data?.message || '上傳失敗'); }
    setBusy('');
  };
  const download = async (d, force) => {
    setBusy(d.id); setErr('');
    try {
      await downloadFile(`/experience-bookings/${booking.id}/insurance-docs/${d.id}/download`, {
        params: force ? { force: 1 } : undefined, filename: `要保書_${d.eventDate || ''}_${d.label || ''}.pdf` });
    } catch (e) { setErr('產生失敗：' + e.message); }
    setBusy('');
  };
  const remove = async (d) => {
    if (!window.confirm(`刪除「${d.label || d.fileName}」這份要保文件？（會員簽名不受影響，可重新上傳）`)) return;
    setBusy(d.id);
    try { await client.delete(`/experience-bookings/${booking.id}/insurance-docs/${d.id}`); await load(); }
    catch (e) { setErr(e.response?.data?.message || '刪除失敗'); }
    setBusy('');
  };
  const saveStamps = async () => {
    const fd = new FormData(); let n = 0;
    Object.keys(STAMP_LABEL).forEach((k) => { const f = stampRefs.current[k]?.files?.[0]; if (f) { fd.append(k, f); n++; } });
    if (!n) { setErr('請至少選擇一個章的圖檔（PNG，建議去背、至少 600px）'); return; }
    setBusy('stamps'); setErr('');
    try { await client.put('/experience-bookings/insurance-stamps', fd, { timeout: 60000 }); await load(); }
    catch (e) { setErr(e.response?.data?.message || '儲存失敗'); }
    setBusy('');
  };

  return (
    <Modal title={`🛡️ 保險要保文件・${booking.contactName || ''}`} onClose={onClose} width={640}>
      <div style={{ fontSize: 12, color: '#666', lineHeight: 1.6, marginBottom: 12 }}>
        富邦寄來待簽的要保書（PDF）後在此上傳。等<b>每位被保險人都已建立會員、完成入場文件簽署，且體驗日已過</b>，就能產生已簽名、蓋章的 PDF 回傳。
        成人與兒童若是不同份文件，請各上傳一份；要保日期系統不會填。
      </div>
      {err && <div style={{ background: '#FCEBEB', color: '#A32D2D', padding: '8px 10px', borderRadius: 8, fontSize: 12, marginBottom: 10 }}>⚠️ {err}</div>}

      <div style={{ border: '0.5px solid #E8D5D5', borderRadius: 10, padding: 10, marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="名稱（成人／兒童）" maxLength={20}
          style={{ height: 30, width: 130, border: '0.5px solid #CCC', borderRadius: 6, padding: '0 8px', fontSize: 12 }} />
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" style={{ fontSize: 12, maxWidth: 230 }} />
        <button disabled={busy === 'upload'} onClick={upload} style={btn('#185FA5')}>{busy === 'upload' ? '上傳中…' : '⬆ 上傳富邦要保書'}</button>
      </div>

      {docs === null && !err && <div style={{ fontSize: 12, color: '#999' }}>載入中…</div>}
      {docs && docs.length === 0 && <div style={{ fontSize: 12, color: '#999' }}>還沒有上傳任何要保文件</div>}
      {(docs || []).map((d) => (
        <div key={d.id} style={{ border: '0.5px solid #E8D5D5', borderRadius: 10, padding: 10, marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{d.label || '未命名'} <span style={{ fontWeight: 400, color: '#999', fontSize: 11 }}>{d.fileName}</span></div>
            <span style={{ fontSize: 12, color: d.ready ? '#2D7D46' : '#854F0B' }}>{d.ready ? '✅ 可以產生' : '⏳ 尚未齊全'}</span>
          </div>
          <div style={{ marginTop: 6, fontSize: 12 }}>
            {d.people.map((p) => (
              <div key={p.name} style={{ display: 'flex', gap: 6, padding: '2px 0' }}>
                <span>{STATUS_ICON[p.status] || '•'}</span>
                <span style={{ minWidth: 70 }}>{p.name}{p.minor ? '（未成年）' : ''}</span>
                <span style={{ color: p.status === 'ok' ? '#2D7D46' : '#854F0B' }}>{p.status === 'ok' ? '已建檔・已簽署' : p.reason}</span>
              </div>
            ))}
            {d.people.length === 0 && <div style={{ color: '#A32D2D' }}>讀不到被保險人姓名，請確認上傳的是富邦要保書</div>}
            {d.blockers.length > 0 && <div style={{ color: '#854F0B', marginTop: 4 }}>・{d.blockers.join('、')}</div>}
            {!d.hasRoster && <div style={{ color: '#999', marginTop: 4 }}>此文件沒有名冊頁（只有一位被保險人）</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {isAdmin && <button disabled={!d.ready || busy === d.id} onClick={() => download(d, false)} style={btn(d.ready ? '#2D7D46' : '#B5B5B5')}>
              {busy === d.id ? '產生中…' : '⬇ 產生簽名要保書 PDF'}</button>}
            {isAdmin && !d.ready && d.people.length > 0 && (
              <button disabled={busy === d.id} onClick={() => { if (window.confirm('有項目尚未齊全，缺的簽名會留白。仍要產生嗎？')) download(d, true); }}
                style={btn('#fff', '#854F0B', { border: '0.5px solid #854F0B' })}>仍要產生（缺的留白）</button>)}
            <button disabled={busy === d.id} onClick={() => remove(d)} style={btn('#fff', '#A32D2D', { border: '0.5px solid #A32D2D' })}>刪除</button>
          </div>
        </div>
      ))}

      {isAdmin && (
        <details style={{ marginTop: 6 }}>
          <summary style={{ fontSize: 12, color: '#666', cursor: 'pointer' }}>
            公司大小章設定（目前已設定 {stamps ? stamps.have.length : '—'}／4）
          </summary>
          <div style={{ fontSize: 11, color: '#999', margin: '6px 0' }}>
            要保書上要蓋兩組（要保人欄上、下），每組一個大章與一個小章。請上傳去背的 PNG，解析度越高越清楚（建議 600px 以上）。只需上傳要更換的。
          </div>
          {Object.keys(STAMP_LABEL).map((k) => (
            <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, marginBottom: 4 }}>
              <span style={{ width: 80 }}>{STAMP_LABEL[k]}{stamps?.have?.includes(k) ? ' ✅' : ''}</span>
              <input ref={(el) => { stampRefs.current[k] = el; }} type="file" accept="image/png,image/jpeg" style={{ fontSize: 12 }} />
            </div>
          ))}
          <button disabled={busy === 'stamps'} onClick={saveStamps} style={btn('#8B1A1A', '#fff', { marginTop: 6 })}>{busy === 'stamps' ? '儲存中…' : '儲存章'}</button>
        </details>
      )}
    </Modal>
  );
}
