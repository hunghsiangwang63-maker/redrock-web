import { useRef, useState } from 'react';
import { tt } from '../utils/memberI18n';

// 左滑出現「刪除」（類似手機訊息）：向左拖超過一半寬度的按鈕就停在展開位置，點「刪除」才呼叫 onDelete；
// 往右滑或點卡片本身會收回。拖曳後的那一下點擊會被吞掉，避免誤觸卡片原本的導頁。
const BTN_W = 76;

export default function SwipeToDelete({ children, onDelete, bottomGap = 8, disabled = false }) {
  const [dx, setDx] = useState(0);          // 目前位移（0～-BTN_W）
  const [dragging, setDragging] = useState(false);
  const st = useRef({ x: 0, y: 0, base: 0, moved: false, lock: null });

  const onStart = (e) => {
    const t = e.touches[0];
    st.current = { x: t.clientX, y: t.clientY, base: dx, moved: false, lock: null };
    setDragging(true);
  };
  const onMove = (e) => {
    const s = st.current, t = e.touches[0];
    const mx = t.clientX - s.x, my = t.clientY - s.y;
    if (!s.lock) {
      if (Math.abs(mx) < 6 && Math.abs(my) < 6) return;
      s.lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';   // 垂直捲動時不處理
    }
    if (s.lock !== 'x') return;
    s.moved = true;
    setDx(Math.max(-BTN_W, Math.min(0, s.base + mx)));
  };
  const onEnd = () => {
    setDragging(false);
    if (st.current.lock === 'x') setDx(d => (d < -BTN_W / 2 ? -BTN_W : 0));
  };
  // 拖曳過或已展開時，吞掉卡片的點擊（已展開時點卡片＝收回）
  const onClickCapture = (e) => {
    if (st.current.moved) { e.stopPropagation(); e.preventDefault(); st.current.moved = false; return; }
    if (dx !== 0) { e.stopPropagation(); e.preventDefault(); setDx(0); }
  };

  if (disabled) return children;   // 不可刪除的項目（例如需要會員處理的通知）原樣顯示
  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 12 }}>
      <button type="button" onClick={onDelete} aria-label={tt('刪除', 'Delete', '削除')}
        style={{ position: 'absolute', right: 0, top: 0, bottom: bottomGap, width: BTN_W, border: 'none', borderRadius: 12,
          background: '#D93025', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
        {tt('刪除', 'Delete', '削除')}
      </button>
      <div onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd} onClickCapture={onClickCapture}
        style={{ transform: `translateX(${dx}px)`, transition: dragging ? 'none' : 'transform .2s ease', touchAction: 'pan-y', position: 'relative' }}>
        {children}
      </div>
    </div>
  );
}
