import { useState, useEffect, useRef } from 'react';
import { getProducts, getInactiveProducts, createProduct, updateProduct, deleteProduct, deleteProductPermanent, restockProduct, stockoutProduct, sellProducts, setWarehouseStock, getProductSales, returnSale, getSaleInvoices, createSaleInvoice, voidSaleInvoice, getStocktakeHistory, getRestockLogs, getStocktakeDraft, saveStocktakeDraft, clearStocktakeDraft } from '../../api/products';
import InvoiceIssuer, { RealPrintPanel } from '../../components/InvoiceIssuer';
import CheckTick from '../../components/CheckTick';
import { InvoiceButtonAuto, InvoiceButtonView } from '../../components/InvoiceButton';
import { searchMembers } from '../../api/members';
import { getGyms } from '../../api/gyms';
import { useAuth } from '../../store/authStore.jsx';
import { useEnabledPayments, filterPayments } from '../../utils/paymentMethods';
import client from '../../api/client';
import { downloadFile } from '../../utils/downloadFile';
import SegmentedTabs from '../../components/SegmentedTabs';
import dayjs from 'dayjs';

const PAY_METHODS = [
  { key:'cash', label:'現金' },
  { key:'linepay', label:'Line Pay' },
  { key:'jkopay', label:'街口支付' },
  { key:'taiwanpay', label:'台灣Pay' },
];

// 促銷價正規化：只有「留空」（''／null／undefined）才視為「沒有促銷」，其餘（含明確填 0，代表免費
// 出清/贈送）一律 parseInt 保留——原本各處 `v.promoPrice ? ... : ...` 真值判斷會把數字 0 誤判為
// falsy 一併當成沒填，除了結帳算錯價，編輯商品時（哪怕只是調庫存）還會把既有的 promoPrice:0 存回 null。
const normalizePromoPrice = (raw) => (raw === '' || raw === null || raw === undefined) ? null : parseInt(raw);
// 促銷是否生效：讀已存的 promoPrice 判斷是否顯示促銷樣式/用促銷價結帳時一律用這個（同上，0 是合法值）。
const isPromoActive = (promoPrice) => promoPrice !== null && promoPrice !== undefined;

const Modal = ({ title, onClose, children, width=480 }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center' }}>
    <div style={{ background:'#fff', borderRadius:16, padding:24, width, maxWidth:'95vw', maxHeight:'90vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
        <div style={{ fontSize:16, fontWeight:600 }}>{title}</div>
        <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

const VariantForm = ({ variants, onChange }) => {
  const addVariant = () => onChange([...variants, { size:'', color:'', price:'', promoPrice:'', stock:'' }]);
  const removeVariant = (i) => onChange(variants.filter((_,idx) => idx !== i));
  const updateVariant = (i, field, value) => onChange(variants.map((v,idx) => idx===i ? {...v,[field]:value} : v));

  return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
        <label style={{ fontSize:11, color:'#666', fontWeight:600 }}>變體（尺寸/顏色）</label>
        <button type="button" onClick={addVariant}
          style={{ height:26, padding:'0 10px', borderRadius:6, background:'#8B1A1A', color:'#fff', border:'none', fontSize:11, cursor:'pointer' }}>
          ＋ 新增變體
        </button>
      </div>
      {variants.map((v, i) => (
        <div key={i} style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:8, position:'relative' }}>
          <button type="button" onClick={() => removeVariant(i)}
            style={{ position:'absolute', top:8, right:8, background:'none', border:'none', color:'#999', cursor:'pointer', fontSize:14 }}>✕</button>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
            {[
              { label:'尺寸', key:'size', placeholder:'如：S / M / L / 無' },
              { label:'顏色', key:'color', placeholder:'如：黑 / 白 / 無' },
              { label:'原價（NT$）', key:'price', type:'number', placeholder:'0' },
              { label:'促銷價（選填）', key:'promoPrice', type:'number', placeholder:'留空則無促銷' },
              { label:'初始庫存', key:'stock', type:'number', placeholder:'0' },
            ].map(f => (
              <div key={f.key} style={{ gridColumn: f.key==='size'||f.key==='color' ? 'auto' : f.key==='stock'?'1/-1':'auto' }}>
                <label style={{ fontSize:10, color:'#666', display:'block', marginBottom:3 }}>{f.label}</label>
                <input type={f.type||'text'} value={v[f.key] ?? ''} placeholder={f.placeholder}
                  min={f.type==='number' ? 0 : undefined}
                  onChange={e => { let val = e.target.value; if (f.type==='number' && val !== '' && Number(val) < 0) val = '0'; updateVariant(i, f.key, val); }}
                  style={{ width:'100%', height:32, borderRadius:6, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
              </div>
            ))}
          </div>
        </div>
      ))}
      {variants.length === 0 && (
        <div style={{ textAlign:'center', padding:'12px 0', color:'#999', fontSize:12 }}>點上方按鈕新增變體</div>
      )}

    </div>
  );
};

export default function SalesPage({ embedded = false }) {
  const enabledPay = useEnabledPayments();
  const { staff, activeGymId, viewGym, operator } = useAuth();
  // 正職個人帳號（未打卡值班）權限收斂（2026-08-08 拍板）：只開放「庫存管理」，銷售／銷售紀錄拿掉
  // （值班 operator 走 COUNTER_PERMS 完整權限、不受此限）
  const isInventoryOnly = staff?.role === 'full_time' && !operator;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const fileRef = useRef();
  const [tab, setTab] = useState(isInventoryOnly ? 'inventory' : 'sell');
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState([]);
  const [confirmClear, setConfirmClear] = useState(false); // 清空購物車二次確認
  const [lastSale, setLastSale] = useState(null); // 剛完成的銷售（供「🧾 開立發票」按鈕使用）
  const [saleInvoiceTarget, setSaleInvoiceTarget] = useState(null); // 銷售「開立發票」modal 目標（sale 物件）
  const [saleInvRefresh, setSaleInvRefresh] = useState(0); // 關閉發票 modal 時 +1，讓按鍵重查一次最新狀態
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [selectedMember, setSelectedMember] = useState(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgType, setMsgType] = useState('ok');
  const [selectedProduct, setSelectedProduct] = useState(null);

  // 銷售紀錄 / 退貨（區間查詢）
  const [salesList, setSalesList] = useState([]);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesFrom, setSalesFrom] = useState(dayjs().subtract(29, 'day').format('YYYY-MM-DD'));
  const [salesTo, setSalesTo] = useState(dayjs().format('YYYY-MM-DD'));
  const [confirmReturn, setConfirmReturn] = useState(null); // 待退貨的銷售
  // 合併列印發票（多筆商品銷售合開一張，如同一位客人分次結帳）——僅真列印館別提供，比照入場頁
  const [printingEnabled, setPrintingEnabled] = useState(false);
  const [mergeMode, setMergeMode] = useState(false);
  const [mergeSelected, setMergeSelected] = useState(() => new Set());
  const [mergedSaleList, setMergedSaleList] = useState(null); // 開啟合併發票 modal 時鎖定當下選取的銷售快照
  const [returnReason, setReturnReason] = useState('');
  // ⚠️ 由完成銷售、分頁/館別/日期區間變動兩處觸發，序號防過期回應覆蓋。
  const salesSeqRef = useRef(0);
  const loadSales = async () => {
    if (salesFrom > salesTo) { setSalesList([]); return; }
    const seq = ++salesSeqRef.current;
    setSalesLoading(true);
    try {
      const base = { dateFrom: salesFrom, dateTo: salesTo };
      const res = await getProductSales(targetGymId && targetGymId !== 'warehouse' ? { gymId: targetGymId, ...base } : base);
      if (seq !== salesSeqRef.current) return;
      setSalesList(res.data.sales || []);
    } catch (e) { if (seq === salesSeqRef.current) setSalesList([]); }
    finally { if (seq === salesSeqRef.current) setSalesLoading(false); }
  };
  const exportSalesCsv = () => {
    const method = { cash:'現金', linepay:'Line Pay', jkopay:'街口', taiwanpay:'台灣Pay' };
    const rows = [['日期時間', '經手人', '付款方式', '會員', '館別', '品項', '金額']];
    salesList.forEach(s => {
      const t = s.soldAt?.seconds ? s.soldAt.seconds*1000 : s.soldAt?._seconds ? s.soldAt._seconds*1000 : s.soldAt;
      const items = (s.items||[]).map(i => { const sc = [i.size, i.color].filter(Boolean).join(' / '); return `${i.brand?i.brand+' ':''}${i.productName}${sc?` ${sc}`:''}×${Math.abs(i.quantity)}`; }).join('、');
      rows.push([
        dayjs(t).format('YYYY-MM-DD HH:mm'),
        s.staffName || '',
        method[s.paymentMethod] || s.paymentMethod || '',
        s.memberName && s.memberName !== '匿名' ? s.memberName : '',
        gyms.find(g=>g.id===s.gymId)?.shortName || s.gymId || '',
        (s.isReturn ? '[退貨] ' : s.returned ? '[已退貨] ' : '') + items,
        (s.isReturn ? -1 : 1) * Math.abs(s.totalAmount||0),
      ]);
    });
    const csv = '﻿' + rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = salesFrom === salesTo ? `銷售紀錄_${salesFrom}.csv` : `銷售紀錄_${salesFrom}_至_${salesTo}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  const handleReturn = async () => {
    const sale = confirmReturn; setConfirmReturn(null);
    try {
      const res = await returnSale(sale.id, returnReason);
      showMsg(res.data.message || '已退貨');
      setReturnReason('');
      await loadSales(); await loadProducts();
    } catch (e) { showMsg(e?.response?.data?.message || '退貨失敗', 'red'); }
  };

  // 商品搜尋/分類下鑽（類別→品項→變體）
  const [productSearch, setProductSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedBrand, setSelectedBrand] = useState(null);

  // 商品管理
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(null);   // 停用確認
  const [confirmDelete, setConfirmDelete] = useState(null);           // 永久刪除確認（限管理員）
  const [inactiveList, setInactiveList] = useState(null);             // 已停用商品清單（null=未開啟）
  const openInactive = async () => {
    try { const res = await getInactiveProducts(targetGymId); setInactiveList(res.data.products || []); }
    catch (e) { showMsg('載入失敗', 'red'); }
  };
  const reactivate = async (p) => {
    try { await updateProduct(p.id, { isActive: true }); showMsg(`已重新啟用「${p.name}」`); await openInactive(); await loadProducts(); }
    catch (e) { showMsg('啟用失敗', 'red'); }
  };
  const [productForm, setProductForm] = useState({ brand:'', name:'', description:'', category:'裝備', lowStockAlert:5, variants:[] });
  const [showRestock, setShowRestock] = useState(null);
  // 入出庫紀錄查詢（2026-11-26 入庫；12/05 擴充含出庫）：依日期、館別、類型、商品名稱查 stockLogs，可下載 Excel
  const [restockLog, setRestockLog] = useState(null); // null＝關閉；開啟時 { from, to, gymId, q, rows, total, loading, err }
  const loadRestockLog = async (f) => {
    setRestockLog(p => ({ ...(p || f), ...f, loading: true, err: '' }));
    try {
      const res = await getRestockLogs({ from: f.from, to: f.to, gymId: f.gymId || undefined, q: f.q || undefined, type: f.type || undefined });
      setRestockLog(p => ({ ...(p || f), ...f, rows: res.data.rows || [], total: res.data.total || 0, loading: false, err: '' }));
    } catch (e) {
      setRestockLog(p => ({ ...(p || f), ...f, rows: [], total: 0, loading: false, err: e.response?.data?.message || '查詢失敗（連線逾時或伺服器錯誤），畫面上的空白不代表沒有資料' }));
    }
  };
  const openRestockLog = () => { const f = { from: dayjs().subtract(30, 'day').format('YYYY-MM-DD'), to: dayjs().format('YYYY-MM-DD'), gymId: (isSuperAdmin && !isWarehouse) ? targetGymId : '', q: '', type: '' }; setRestockLog({ ...f, rows: [], total: 0, loading: true, err: '' }); loadRestockLog(f); };
  const [showStocktake, setShowStocktake] = useState(false);
  const [stocktakeItems, setStocktakeItems] = useState([]);
  const [stocktakeResult, setStocktakeResult] = useState(null);
  const [stocktakeHistory, setStocktakeHistory] = useState([]);
  const [historyDetailModal, setHistoryDetailModal] = useState(null); // 點某次歷史盤點日期→跳出該次差異明細
  // 盤點清單改「類別→品牌」分層瀏覽（比照銷售頁 renderDrill），搜尋時比照銷售頁改顯示扁平搜尋結果
  const [stocktakeCategory, setStocktakeCategory] = useState(null);
  const [stocktakeBrand, setStocktakeBrand] = useState(null);
  const [stocktakeSearch, setStocktakeSearch] = useState('');
  const [stocktakeFlatMode, setStocktakeFlatMode] = useState(false); // 不分類全展開：跳過類別/品牌分層，直接列出全部品項
  const [stocktakeDraftInfo, setStocktakeDraftInfo] = useState(null); // 已載入的暫存資訊 {count, updatedAt}，供畫面提示「已載入上次暫存」
  const [savingDraft, setSavingDraft] = useState(false);
  const [restockVariantId, setRestockVariantId] = useState('');
  const [restockQty, setRestockQty] = useState('');
  const [restockNote, setRestockNote] = useState('');
  // 出庫（2026-12-05）：與入庫同一組欄位，權限相同；數量不可超過目前庫存（後端也會擋）
  const [showStockout, setShowStockout] = useState(null);
  const [stockoutVariantId, setStockoutVariantId] = useState('');
  const [stockoutQty, setStockoutQty] = useState('');
  const [stockoutNote, setStockoutNote] = useState('');
  const [stockoutErr, setStockoutErr] = useState('');
  const stockOf = (v) => (isWarehouse ? (v.warehouseStock ?? 0) : (v.gymStock?.[targetGymId] ?? v.stock ?? 0));
  const [editingWarehouse, setEditingWarehouse] = useState(null); // variantId 正在編輯中
  const [warehouseInput, setWarehouseInput] = useState('');
  const isSuperAdmin = staff?.role === 'super_admin';
  const isAdmin = ['super_admin', 'gym_manager'].includes(staff?.role); // 管理員（永久刪除限管理員）
  const [gyms, setGyms] = useState([]);
  // 頂部選具體館 → 操作該館；頂部「全館」→ 操作「倉庫」（中央庫存）。本頁不再自帶場館選擇器。
  const targetGymId = isSuperAdmin ? (viewGym || 'warehouse') : (activeGymId || staff?.gymId);
  const isWarehouse = targetGymId === 'warehouse';

  useEffect(() => {
    if (isSuperAdmin) {
      getGyms().then(res => setGyms(res.data.gyms || [])).catch(() => {});
    }
  }, [isSuperAdmin]);

  const handleSaveWarehouse = async (productId, variantId) => {
    const qty = parseInt(warehouseInput);
    if (isNaN(qty) || qty < 0) { showMsg('請輸入有效數量', 'red'); return; }
    try {
      await setWarehouseStock(productId, variantId, qty);
      showMsg('倉庫庫存已更新');
      setEditingWarehouse(null);
      loadProducts();
    } catch (err) { showMsg(err.response?.data?.message || '更新失敗', 'red'); }
  };

  const showMsg = (text, type='ok') => { setMsg(text); setMsgType(type); setTimeout(() => setMsg(''), 3000); };

  useEffect(() => { loadProducts(); }, [targetGymId]);
  // 該館是否已開真列印（決定要不要提供合併列印）；切館別重置選取，避免跨館混選
  useEffect(() => {
    setMergeMode(false); setMergeSelected(new Set());
    if (!targetGymId || targetGymId === 'warehouse') { setPrintingEnabled(false); return; }
    let alive = true;
    client.get('/invoices/printing-status', { params: { gymId: targetGymId } })
      .then(r => { if (alive) setPrintingEnabled(!!r.data.enabled); })
      .catch(() => { if (alive) setPrintingEnabled(false); });
    return () => { alive = false; };
  }, [targetGymId]);
  useEffect(() => { if (tab === 'history') loadSales(); /* eslint-disable-next-line */ }, [tab, targetGymId, salesFrom, salesTo]);

  // ⚠️ 由館別切換與 8+ 個商品 CRUD/銷售動作觸發，序號防過期回應覆蓋（連續處理多筆商品異動時常見）。
  const productsSeqRef = useRef(0);
  const loadProducts = async () => {
    const seq = ++productsSeqRef.current;
    try {
      const res = await getProducts(targetGymId);
      if (seq !== productsSeqRef.current) return;
      setProducts(res.data.products || []);
    } catch (e) {}
  };

  const addToCart = (product, variant) => {
    setConfirmClear(false); // 加新品 → 取消殘留的清空確認
    setLastSale(null); // 開始新交易 → 隱藏上一筆銷售的開立發票按鈕
    const key = `${product.id}_${variant.id}`;
    const existing = cart.find(c => c.key === key);
    if (existing) {
      if (existing.quantity >= variant.stock) { showMsg('庫存不足', 'red'); return; }
      setCart(cart.map(c => c.key === key ? {...c, quantity: c.quantity+1} : c));
    } else {
      if (variant.stock <= 0) { showMsg('庫存不足', 'red'); return; }
      const unitPrice = isPromoActive(variant.promoPrice) ? variant.promoPrice : variant.price;  // 有填促銷價即生效（含填0）
      setCart([...cart, { key, productId: product.id, variantId: variant.id,
        productName: product.name, brand: product.brand,
        size: variant.size, color: variant.color,
        price: variant.price, promoPrice: variant.promoPrice,
        unitPrice, quantity: 1, maxStock: variant.stock }]);
    }
    setSelectedProduct(null);
  };

  const removeFromCart = (key) => setCart(cart.filter(c => c.key !== key));
  const updateQty = (key, qty) => {
    if (qty <= 0) { removeFromCart(key); return; }
    const item = cart.find(c => c.key === key);
    if (qty > item?.maxStock) { showMsg('超過庫存', 'red'); return; }
    setCart(cart.map(c => c.key === key ? {...c, quantity: qty} : c));
  };
  // 攀岩隊員 9 折預覽（與後端一致：有效隊員 + 每項 ≥ NT$100 才折；後端結帳時為權威計算）
  const _today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const teamActive = !!(selectedMember?.isTeamMember && selectedMember?.teamMemberUntil
    && (selectedMember?.teamMemberSince || '') <= _today && _today <= selectedMember.teamMemberUntil);
  const itemGross = (c) => c.unitPrice * c.quantity;
  const itemNet = (c) => { const g = itemGross(c); return (teamActive && g >= 100) ? Math.round(g * 0.9) : g; };
  const cartGross = cart.reduce((sum, c) => sum + itemGross(c), 0);
  const totalAmount = cart.reduce((sum, c) => sum + itemNet(c), 0);   // 折後總額
  const cartDiscount = cartGross - totalAmount;

  const handleSell = async () => {
    if (!cart.length) { showMsg('請先加入商品', 'red'); return; }
    if (isWarehouse) { showMsg('目前為「倉庫」模式，銷售請於上方切換到具體館別', 'red'); return; }
    setLoading(true);
    try {
      const res = await sellProducts({
        items: cart.map(c => ({ productId: c.productId, variantId: c.variantId, quantity: c.quantity })),
        memberId: selectedMember?.id || null,
        memberName: selectedMember?.name || '匿名',
        paymentMethod, gymId: targetGymId,
      });
      showMsg(res.data.message);
      setLastSale(res.data.sale || null);
      setCart([]); setSelectedMember(null); setMemberQuery('');
      await loadProducts();
    } catch (err) { showMsg(err.response?.data?.message || '銷售失敗', 'red'); }
    finally { setLoading(false); }
  };

  const handleCreateProduct = async () => {
    setLoading(true);
    try {
      await createProduct({ ...productForm, gymId: isWarehouse ? null : targetGymId,
        variants: productForm.variants.map(v => {
          const stockNum = Math.max(0, parseInt(v.stock)||0);
          // 倉庫模式：初始庫存放倉庫；具體館模式：放該館
          return isWarehouse
            ? { ...v, price: parseInt(v.price)||0, promoPrice: normalizePromoPrice(v.promoPrice), stock: 0, gymStock: {}, warehouseStock: stockNum }
            : { ...v, price: parseInt(v.price)||0, promoPrice: normalizePromoPrice(v.promoPrice), stock: stockNum, gymStock: { [targetGymId]: stockNum } };
        })
      });
      showMsg('商品已建立'); setShowAddProduct(false);
      setProductForm({ brand:'', name:'', description:'', category:'裝備', lowStockAlert:5, variants:[] });
      await loadProducts();
    } catch (err) { showMsg('建立失敗', 'red'); }
    finally { setLoading(false); }
  };

  const handleUpdateProduct = async () => {
    setLoading(true);
    try {
      // 編輯的 stock 對應「目前操作對象」：倉庫模式→warehouseStock；具體館→該館 gymStock（重算跨館總量避免不同步）
      const variants = (productForm.variants || []).map(v => {
        const stockNum = Math.max(0, parseInt(v.stock) || 0);
        if (isWarehouse) return { ...v, price: parseInt(v.price) || 0, promoPrice: normalizePromoPrice(v.promoPrice), warehouseStock: stockNum };
        const gymStock = { ...(v.gymStock || {}), [targetGymId]: stockNum };
        const total = Object.values(gymStock).reduce((s, n) => s + (Number(n) || 0), 0);
        return { ...v, price: parseInt(v.price) || 0, promoPrice: normalizePromoPrice(v.promoPrice), stock: total, gymStock };
      });
      await updateProduct(editingProduct.id, { ...productForm, variants });
      showMsg('商品已更新'); setEditingProduct(null); await loadProducts();
    } catch (err) { showMsg('更新失敗', 'red'); }
    finally { setLoading(false); }
  };

  const handleRestock = async () => {
    if (!restockVariantId || !restockQty) { showMsg('請選擇變體並輸入數量', 'red'); return; }
    setLoading(true);
    try {
      const res = await restockProduct(showRestock.id, { variantId: restockVariantId, quantity: parseInt(restockQty), note: restockNote, gymId: targetGymId });
      showMsg(res.data.message); setShowRestock(null); setRestockQty(''); setRestockNote(''); setRestockVariantId('');
      await loadProducts();
    } catch (err) { showMsg('入庫失敗', 'red'); }
    finally { setLoading(false); }
  };

  const handleStockout = async () => {
    const qty = Number(stockoutQty);
    if (!stockoutVariantId || !Number.isInteger(qty) || qty <= 0) { setStockoutErr('請選擇變體並輸入大於 0 的整數數量'); return; }
    const v = (showStockout.variants || []).find(x => x.id === stockoutVariantId);
    if (v && qty > stockOf(v)) { setStockoutErr(`庫存不足：目前只有 ${stockOf(v)} 件`); return; }
    setLoading(true); setStockoutErr('');
    try {
      const res = await stockoutProduct(showStockout.id, { variantId: stockoutVariantId, quantity: qty, note: stockoutNote, gymId: targetGymId });
      showMsg(res.data.message); setShowStockout(null); setStockoutQty(''); setStockoutNote(''); setStockoutVariantId('');
      await loadProducts();
    } catch (err) { setStockoutErr(err.response?.data?.message || '出庫失敗，請再試一次'); }
    finally { setLoading(false); }
  };

  const handleExport = async () => {
    try {
      // 原本寫死 http://localhost:3001（正式站一定失敗）且手讀 token；改走共用下載工具（2026-10-14）
      await downloadFile('/products/export', { params: staff?.gymId ? { gymId: staff.gymId } : undefined, filename: '庫存清單.xlsx' });
    } catch (e) { showMsg('匯出失敗：' + e.message, 'red'); }
  };

  const openStocktake = async () => {
    const items = [];
    products.forEach(p => {
      (p.variants || []).forEach(v => {
        items.push({
          productId: p.id, productName: p.name, brand: p.brand || '', category: p.category || '其他',
          variantId: v.id, size: v.size || '', color: v.color || '',
          systemStock: v.stock || 0, actualStock: v.stock || 0, checked: false,
        });
      });
    });
    setStocktakeResult(null);
    setStocktakeHistory([]);
    setHistoryDetailModal(null);
    setStocktakeCategory(null);
    setStocktakeBrand(null);
    setStocktakeSearch('');
    setStocktakeFlatMode(false);
    setStocktakeDraftInfo(null);
    setShowStocktake(true);
    // 讀取上次暫存，把已核對的品項覆蓋回清單（暫存只存已核對的品項；新增的商品/未在暫存中的維持預設未核對）
    try {
      const draftRes = await getStocktakeDraft(targetGymId);
      const draft = draftRes.data.draft;
      const draftItems = draft?.items || [];
      if (draftItems.length) {
        const draftMap = {};
        draftItems.forEach(d => { draftMap[d.variantId] = d; });
        setStocktakeItems(items.map(it => draftMap[it.variantId] ? { ...it, actualStock: draftMap[it.variantId].actualStock, checked: true } : it));
        setStocktakeDraftInfo({ count: draftItems.length, updatedAt: draft.updatedAt, staffName: draft.staffName });
      } else {
        setStocktakeItems(items);
      }
    } catch (e) { setStocktakeItems(items); /* 暫存載入失敗不影響開啟盤點，改用全新清單 */ }
    try {
      const res = await getStocktakeHistory(targetGymId);
      setStocktakeHistory(res.data.sessions || []);
    } catch (e) { /* 歷史紀錄載入失敗不影響本次盤點 */ }
  };

  // 暫存目前進度：只送「已核對」的品項（例：已盤點10項，只存這10項），未核對的不佔暫存空間
  const handleSaveStocktakeDraft = async () => {
    const checkedItems = stocktakeItems.filter(it => it.checked);
    setSavingDraft(true);
    try {
      const res = await saveStocktakeDraft(targetGymId, checkedItems.map(i => ({ productId: i.productId, variantId: i.variantId, actualStock: i.actualStock })));
      showMsg(res.data.message);
      setStocktakeDraftInfo({ count: checkedItems.length, updatedAt: new Date().toISOString(), staffName: staff?.name || '' });
    } catch (err) { showMsg(err.response?.data?.message || '暫存失敗', 'red'); }
    finally { setSavingDraft(false); }
  };

  const handleClearStocktakeDraft = async () => {
    try {
      await clearStocktakeDraft(targetGymId);
      setStocktakeDraftInfo(null);
      showMsg('已清除暫存');
    } catch (err) { showMsg('清除暫存失敗', 'red'); }
  };

  const handleStocktake = async () => {
    setLoading(true);
    try {
      const res = await client.post('/products/stocktake', {
        gymId: targetGymId,
        items: stocktakeItems.map(i => ({
          // systemStock：核對當下記得的帳面庫存，供後端比對是否在核對後又被異動（如售出）——
          // 若不同，後端會擋下該品項不覆蓋寫入，改要求重新核對（見下方 staleItems 處理）。
          productId: i.productId, variantId: i.variantId, actualStock: parseInt(i.actualStock) || 0,
          systemStock: i.systemStock,
        }))
      });
      const staleItems = res.data.staleItems || [];
      if (staleItems.length > 0) {
        // 部分品項在核對後被異動（如售出）——後端已擋下不覆蓋寫入，這裡把這幾項重設回「未核對」
        // 並更新為最新帳面庫存，留在編輯畫面讓使用者重新核對，不進入「盤點完成」結果畫面。
        const staleMap = {};
        staleItems.forEach(s => { staleMap[s.variantId] = s; });
        setStocktakeItems(stocktakeItems.map(it => staleMap[it.variantId]
          ? { ...it, systemStock: staleMap[it.variantId].currentStock, actualStock: staleMap[it.variantId].currentStock, checked: false }
          : it));
        setStocktakeFlatMode(true); // 展開全部品項，方便直接看到被標記需重新核對的那幾項（會以「未核對」+差異底色顯示）
        showMsg(res.data.message, 'red');
        await loadProducts();
        return;
      }
      setStocktakeResult(res.data);
      setStocktakeDraftInfo(null); // 後端已於確認盤點成功後清掉暫存，畫面同步不再顯示「已載入暫存」提示
      showMsg(res.data.message, res.data.discrepancies?.length > 0 ? 'red' : 'ok');
      await loadProducts();
    } catch (err) { showMsg(err.response?.data?.message || '盤點失敗', 'red'); }
    finally { setLoading(false); }
  };

  const handleImport = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    setLoading(true);
    try {
      const res = await client.post('/products/import', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      showMsg(res.data.message); await loadProducts();
    } catch (err) { showMsg(err.response?.data?.message || '匯入失敗', 'red'); }
    finally { setLoading(false); e.target.value = ''; }
  };

  const searchMember = async (q) => {
    setMemberQuery(q);
    if (q.length < 2) { setMemberResults([]); return; }
    const res = await searchMembers(q);
    setMemberResults(res.data.members || []);
  };

  const TABS = isInventoryOnly
    ? [{ key:'inventory', label:'庫存管理' }]
    : [{ key:'sell', label:'銷售' }, { key:'inventory', label:'庫存管理' }, { key:'history', label:'銷售紀錄' }];

  // 計算商品最低價
  const getProductPriceRange = (product) => {
    if (!product.variants?.length) return '—';
    const prices = product.variants.map(v => isPromoActive(v.promoPrice) ? v.promoPrice : v.price);
    const min = Math.min(...prices), max = Math.max(...prices);
    return min === max ? `NT$${min}` : `NT$${min}～${max}`;
  };

  const getTotalStock = (product) => product.variants?.reduce((s, v) => s + (Number(v.stock) || 0), 0) || 0;

  // 變體依尺寸排序（取尺寸字串中的數字大小；無數字者〔S/M/L〕排後面依字母）
  const sizeNum = (s) => { const m = String(s || '').match(/\d+(\.\d+)?/); return m ? parseFloat(m[0]) : Infinity; };
  const bySize = (a, b) => (sizeNum(a.size) - sizeNum(b.size)) || String(a.size || '').localeCompare(String(b.size || ''), 'zh-Hant');
  const sortedVariants = (product) => [...(product.variants || [])].sort(bySize);

  // 分類清單（含各類數量）+ 搜尋/分類過濾
  const productCategories = (() => {
    const m = {};
    products.forEach(p => { m[p.category || '其他'] = (m[p.category || '其他'] || 0) + 1; });
    return Object.entries(m).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  })();
  // 各類別的庫存合計（供類別層顯示）
  const catStock = {};
  products.forEach(p => { const c = p.category || '其他'; catStock[c] = (catStock[c] || 0) + getTotalStock(p); });

  // 某類別下的品牌（含品項數、庫存合計）
  const brandsInCat = (cat) => {
    const m = {};
    products.filter(p => (p.category || '其他') === cat).forEach(p => {
      const b = p.brand || '無品牌';
      if (!m[b]) m[b] = { name: b, count: 0, stock: 0 };
      m[b].count++; m[b].stock += getTotalStock(p);
    });
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  };
  const productsInCatBrand = (cat, brand) => products
    .filter(p => (p.category || '其他') === cat && (p.brand || '無品牌') === brand)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));

  // 庫存盤點清單分層（類別→品牌→品項），排序方式比照銷售頁同一套（類別依品項數多到少、品牌/品項依名稱）——
  // stocktakeItems 是「每筆一個變體」的扁平清單（非商品巢狀 variants），分組/排序邏輯獨立於上面銷售頁用的版本。
  const stocktakeCategories = () => {
    const m = {};
    stocktakeItems.forEach(it => {
      const c = it.category || '其他';
      if (!m[c]) m[c] = { name: c, count: 0, checkedCount: 0 };
      m[c].count++;
      if (it.checked) m[c].checkedCount++;
    });
    return Object.values(m).sort((a, b) => b.count - a.count);
  };
  const stocktakeBrandsInCat = (cat) => {
    const m = {};
    stocktakeItems.filter(it => (it.category || '其他') === cat).forEach(it => {
      const b = it.brand || '無品牌';
      if (!m[b]) m[b] = { name: b, count: 0, checkedCount: 0 };
      m[b].count++;
      if (it.checked) m[b].checkedCount++;
    });
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  };
  const stocktakeItemsInCatBrand = (cat, brand) => stocktakeItems
    .filter(it => (it.category || '其他') === cat && (it.brand || '無品牌') === brand)
    .sort((a, b) => (a.productName || '').localeCompare(b.productName || '', 'zh-Hant') || (sizeNum(a.size) - sizeNum(b.size)));
  // 不分類全展開：全部品項一次列出，排序比照分層模式（品名→尺寸），不分類別/品牌
  const stocktakeAllItemsSorted = [...stocktakeItems]
    .sort((a, b) => (a.productName || '').localeCompare(b.productName || '', 'zh-Hant') || (sizeNum(a.size) - sizeNum(b.size)));
  const stocktakeSearchResults = stocktakeItems.filter(it => {
    const q = stocktakeSearch.trim().toLowerCase();
    if (!q) return false;
    const hay = `${it.productName} ${it.brand} ${it.category} ${it.size} ${it.color}`.toLowerCase();
    return hay.includes(q);
  });

  const listCard = { background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden' };
  const emptyCard = (t) => <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:40, textAlign:'center', color:'#999', fontSize:13 }}>{t}</div>;

  // 麵包屑/返回（類別 › 品牌）
  const drillBack = () => (!productSearch && selectedCategory) ? (
    <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10, flexWrap:'wrap' }}>
      <button onClick={() => selectedBrand ? setSelectedBrand(null) : setSelectedCategory(null)}
        style={{ height:34, padding:'0 12px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:13, fontWeight:600, cursor:'pointer', flexShrink:0 }}>← {selectedBrand ? '品牌' : '類別'}</button>
      <span style={{ fontSize:15, fontWeight:700, color:'#8B1A1A' }}>{selectedCategory}{selectedBrand ? ` › ${selectedBrand}` : ''}</span>
    </div>
  ) : null;

  // 共用下鑽：搜尋→直接品項；否則 類別→品牌→(leaf 型號)
  const renderDrill = (leaf) => {
    if (products.length === 0) return emptyCard('尚無商品，請先至「庫存管理」新增');
    if (productSearch) return filteredProducts.length === 0 ? emptyCard('找不到符合的商品') : leaf(filteredProducts);
    if (!selectedCategory) return (
      <div style={listCard}>{productCategories.map(c => (
        <div key={c.name} onClick={() => { setSelectedCategory(c.name); setSelectedBrand(null); }}
          style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'15px 14px', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer' }}>
          <div style={{ fontWeight:700, fontSize:16 }}>{c.name}</div>
          <div style={{ fontSize:12, color:'#888' }}>{c.count} 品項 · 庫存 {catStock[c.name] || 0}　<span style={{ color:'#8B1A1A', fontSize:16 }}>›</span></div>
        </div>
      ))}</div>
    );
    if (!selectedBrand) return (
      <div style={listCard}>{brandsInCat(selectedCategory).map(b => (
        <div key={b.name} onClick={() => setSelectedBrand(b.name)}
          style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'15px 14px', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer' }}>
          <div style={{ fontWeight:700, fontSize:16, color:'#1a1a1a' }}>{b.name}</div>
          <div style={{ fontSize:12, color:'#888' }}>{b.count} 型號 · 庫存 {b.stock}　<span style={{ color:'#8B1A1A', fontSize:16 }}>›</span></div>
        </div>
      ))}</div>
    );
    return leaf(productsInCatBrand(selectedCategory, selectedBrand));
  };

  // 單一商品列（型號層 / 搜尋結果共用，銷售頁用）：點擊→選變體(顏色尺寸)
  const productRow = (p) => {
    const totalStock = getTotalStock(p);
    const stockColor = totalStock === 0 ? '#A32D2D' : (totalStock <= p.lowStockAlert ? '#D97706' : '#2D7D46');
    return (
      <div key={p.id} onClick={() => totalStock > 0 && setSelectedProduct(p)}
        style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 14px', borderBottom:'0.5px solid #F5EFEF', cursor: totalStock > 0 ? 'pointer' : 'not-allowed', opacity: totalStock > 0 ? 1 : 0.55 }}>
        {/* 品牌獨立固定寬欄：每列品牌/名稱起始位置一致，不受右側庫存寬度影響 */}
        <div style={{ width:92, flexShrink:0, fontSize:13, fontWeight:600, color:'#8B1A1A', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{p.brand || ''}</div>
        <div style={{ flex:1, minWidth:0, fontWeight:600, fontSize:14, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', textAlign:'left' }}>{p.name}</div>
        <div style={{ textAlign:'right', flexShrink:0 }}>
          <div style={{ fontSize:14, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>{getProductPriceRange(p)}</div>
          <div style={{ fontSize:13, color:'#888' }}>
            庫存 <span style={{ fontSize:15, fontWeight:700, color: stockColor }}>{totalStock}</span>{totalStock === 0 ? '（已售完）' : ''} · {p.variants?.length || 0} 變體
          </div>
        </div>
      </div>
    );
  };

  const filteredProducts = products.filter(p => {
    if (catFilter && (p.category || '其他') !== catFilter) return false;
    if (productSearch) {
      const q = productSearch.trim().toLowerCase();
      const hay = `${p.name} ${p.brand} ${p.category} ${(p.variants || []).map(v => v.size).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    const bc = (a.brand || '').localeCompare(b.brand || '', 'zh-Hant');   // 先品牌
    return bc !== 0 ? bc : (a.name || '').localeCompare(b.name || '', 'zh-Hant');  // 再名稱
  });

  return (
    <div style={{ padding: isMobile ? 12 : 20, background:'#F7F3F3',  }}>
      {msg && (
        <div style={{ background: msgType==='ok'?'#E6F4EB':'#FCEBEB', border:`0.5px solid ${msgType==='ok'?'#B3DEC0':'#F09595'}`, borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:13, color: msgType==='ok'?'#2D7D46':'#A32D2D' }}>
          {msg}
        </div>
      )}

      {isSuperAdmin && (
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:14, background:'#fff', border:'0.5px solid #E8D5D5', borderRadius:8, padding:'8px 12px' }}>
          <span style={{ fontSize:12, color:'#999' }}>操作對象：</span>
          <span style={{ fontSize:13, color:'#8B1A1A', fontWeight:600 }}>{isWarehouse ? '📦 倉庫（中央庫存）' : (gyms.find(g => g.id === targetGymId)?.shortName || gyms.find(g => g.id === targetGymId)?.name || targetGymId)}</span>
          <span style={{ fontSize:11, color:'#999' }}>{isWarehouse ? '（上方為「全館」＝倉庫；入庫／庫存修改作用於倉庫。銷售請於上方切換到具體館別）' : '（依上方場館選擇）'}</span>
        </div>
      )}

      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16, flexWrap: isMobile ? 'wrap' : 'nowrap', gap: isMobile ? 10 : 0 }}>
        <SegmentedTabs tabs={TABS} value={tab} onChange={setTab} />
        {tab === 'inventory' && (
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display:'none' }} onChange={handleImport}/>
            {isAdmin && <button onClick={handleExport}
              style={{ height:isMobile?40:36, padding:`0 ${isMobile?16:14}px`, borderRadius:8, background:'#2D7D46', color:'#fff', border:'none', fontSize: isMobile?14:13, cursor:'pointer' }}>
              📤 匯出庫存
            </button>}
            <button onClick={openRestockLog}
              style={{ height:36, padding:'0 14px', borderRadius:8, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              📜 入出庫紀錄
            </button>
            <button onClick={openStocktake} disabled={products.length === 0}
              style={{ height:36, padding:'0 14px', borderRadius:8, background:'#854F0B', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              📋 庫存盤點
            </button>
            <button onClick={() => fileRef.current?.click()} disabled={loading}
              style={{ height:36, padding:'0 14px', borderRadius:8, background:'#185FA5', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              📥 Excel 匯入
            </button>
            <button onClick={openInactive}
              style={{ height:36, padding:'0 14px', borderRadius:8, background:'#fff', color:'#666', border:'0.5px solid #E8D5D5', fontSize:13, cursor:'pointer' }}>
              🗄 已停用商品
            </button>
            <button onClick={() => setShowAddProduct(true)}
              style={{ height:36, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
              ＋ 新增商品
            </button>
          </div>
        )}
      </div>

      {/* ── 銷售 tab ── */}
      {tab === 'sell' && (
        <div style={{ display:'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 340px', gap:16 }}>
          <div>
            {/* 搜尋 + 返回（類別 › 品牌）*/}
            <div style={{ marginBottom:12 }}>
              <input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="🔍 搜尋商品名稱 / 品牌 / 尺寸..."
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', boxSizing:'border-box', color:'#1a1a1a' }}/>
            </div>
            {drillBack()}
            {renderDrill(list => <div style={listCard}>{list.map(productRow)}</div>)}
          </div>

          {/* 購物車 */}
          <div style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16, height:'fit-content' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
              <div style={{ fontWeight:600, fontSize:14 }}>購物車{cart.length > 0 && <span style={{ color:'#999', fontWeight:400, marginLeft:6 }}>（{cart.reduce((s,c)=>s+c.quantity,0)} 件）</span>}</div>
              {cart.length > 0 && (confirmClear ? (
                <span style={{ display:'flex', gap:6, alignItems:'center' }}>
                  <button onClick={() => { setCart([]); setConfirmClear(false); }}
                    style={{ height:26, padding:'0 10px', borderRadius:6, border:'none', background:'#A32D2D', color:'#fff', fontSize:11, cursor:'pointer' }}>確定清空</button>
                  <button onClick={() => setConfirmClear(false)}
                    style={{ height:26, padding:'0 8px', borderRadius:6, border:'0.5px solid #E8D5D5', background:'#fff', color:'#666', fontSize:11, cursor:'pointer' }}>取消</button>
                </span>
              ) : (
                <button onClick={() => setConfirmClear(true)}
                  style={{ background:'none', border:'none', color:'#A32D2D', fontSize:12, cursor:'pointer', padding:0 }}>🗑 清空購物車</button>
              ))}
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>會員（選填）</label>
              <input value={memberQuery} onChange={e => searchMember(e.target.value)} placeholder="搜尋姓名或手機..."
                style={{ width:'100%', height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:12, outline:'none', boxSizing:'border-box', background:'#FBF5F5' }}/>
              {memberResults.length > 0 && !selectedMember && (
                <div style={{ border:'0.5px solid #E8D5D5', borderRadius:8, marginTop:4 }}>
                  {memberResults.slice(0,4).map(m => (
                    <div key={m.id} onClick={() => { setSelectedMember(m); setMemberQuery(m.name); setMemberResults([]); }}
                      style={{ padding:'8px 12px', cursor:'pointer', fontSize:12, borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between' }}>
                      <span>{m.name}</span><span style={{ color:'#999' }}>{m.phone}</span>
                    </div>
                  ))}
                </div>
              )}
              {selectedMember && (
                <div style={{ background:'#E6F4EB', borderRadius:6, padding:'6px 10px', marginTop:4, fontSize:12, display:'flex', justifyContent:'space-between' }}>
                  <span>{selectedMember.name}{teamActive && <span style={{ marginLeft:6, color:'#2D7D46', fontWeight:700 }}>🏅攀岩隊員 9 折</span>}</span>
                  <span onClick={() => { setSelectedMember(null); setMemberQuery(''); }} style={{ cursor:'pointer', color:'#999' }}>×</span>
                </div>
              )}
            </div>
            {cart.length === 0 ? (
              <div style={{ textAlign:'center', padding:'20px 0', color:'#999', fontSize:12 }}>點擊商品選擇變體加入購物車</div>
            ) : cart.map(item => (
              <div key={item.key} style={{ marginBottom:10, padding:'8px 0', borderBottom:'0.5px solid #F5EFEF' }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:13, fontWeight:500 }}>{item.productName}</div>
                    <div style={{ fontSize:11, color:'#999' }}>
                      {[item.size, item.color].filter(Boolean).join(' / ')}
                      {isPromoActive(item.promoPrice) && (
                        <span style={{ color:'#A32D2D', marginLeft:4 }}>促銷 NT${item.promoPrice}</span>
                      )}
                    </div>
                    <div style={{ fontSize:11, color:'#666' }}>
                      NT${item.unitPrice} × {item.quantity} = {teamActive && itemGross(item) >= 100 ? (
                        <>
                          <span style={{ textDecoration:'line-through', color:'#bbb' }}>NT${itemGross(item).toLocaleString()}</span>
                          <span style={{ color:'#2D7D46', fontWeight:600, marginLeft:4 }}>NT${itemNet(item).toLocaleString()}</span>
                          <span style={{ color:'#2D7D46', marginLeft:2 }}>(9折)</span>
                        </>
                      ) : <>NT${itemGross(item).toLocaleString()}</>}
                    </div>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                    <button onClick={() => updateQty(item.key, item.quantity-1)}
                      style={{ width:22, height:22, borderRadius:11, border:'0.5px solid #E8D5D5', background:'#fff', color:'#333', cursor:'pointer', fontSize:15, lineHeight:1, fontWeight:600 }}>−</button>
                    <span style={{ fontSize:12, minWidth:18, textAlign:'center', color:'#1a1a1a' }}>{item.quantity}</span>
                    <button onClick={() => updateQty(item.key, item.quantity+1)}
                      style={{ width:22, height:22, borderRadius:11, border:'0.5px solid #E8D5D5', background:'#fff', color:'#333', cursor:'pointer', fontSize:15, lineHeight:1, fontWeight:600 }}>＋</button>
                    <button onClick={() => removeFromCart(item.key)}
                      style={{ width:22, height:22, borderRadius:11, border:'none', background:'#FCEBEB', color:'#A32D2D', cursor:'pointer', fontSize:11 }}>✕</button>
                  </div>
                </div>
              </div>
            ))}
            {cart.length > 0 && (
              <>
                <div style={{ marginTop:8, marginBottom:8 }}>
                  <div style={{ fontSize:11, color:'#666', marginBottom:6 }}>付款方式</div>
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
                    {filterPayments(PAY_METHODS, enabledPay).map(pm => (
                      <button key={pm.key} onClick={() => setPaymentMethod(pm.key)}
                        style={{ height:28, padding:'0 10px', borderRadius:8, border:`0.5px solid ${paymentMethod===pm.key?'#8B1A1A':'#E8D5D5'}`, background: paymentMethod===pm.key?'#8B1A1A':'#fff', color: paymentMethod===pm.key?'#fff':'#666', fontSize:11, cursor:'pointer' }}>
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>
                {teamActive && cartDiscount > 0 && (
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'#2D7D46', marginBottom:6, padding:'0 4px' }}>
                    <span>攀岩隊員 9 折折扣</span><span style={{ fontWeight:600 }}>−NT${cartDiscount.toLocaleString()}</span>
                  </div>
                )}
                <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 12px', marginBottom:12, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <span style={{ fontSize:13, color:'#666' }}>總計{teamActive && cartDiscount > 0 && <span style={{ fontSize:11, color:'#999', textDecoration:'line-through', marginLeft:6 }}>NT${cartGross.toLocaleString()}</span>}</span>
                  <span style={{ fontSize:18, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>NT${totalAmount.toLocaleString()}</span>
                </div>
                <button onClick={handleSell} disabled={loading || isWarehouse}
                  style={{ width:'100%', height:44, borderRadius:10, background: isWarehouse ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor: isWarehouse ? 'not-allowed' : 'pointer' }}>
                  {isWarehouse ? '倉庫模式無法銷售，請於上方切換館別' : loading ? '處理中...' : `✓ 完成銷售 NT$${totalAmount.toLocaleString()}`}
                </button>
              </>
            )}
            {lastSale && (
              <div style={{ marginTop:12, background:'#E6F4EB', borderRadius:10, border:'0.5px solid #2D7D4633', padding:12, display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8 }}>
                <div style={{ fontSize:12, color:'#2D7D46' }}>✓ 銷售完成 NT${lastSale.totalAmount?.toLocaleString()}</div>
                {/* 0 元銷售（促銷/贈送）不顯示開發票按鈕——後端一律擋 INVALID_AMOUNT，點了會撲空，
                    比照課程/比賽/入場既有的 0 元隱藏慣例 */}
                {(lastSale.totalAmount || 0) > 0 && (
                  <InvoiceButtonAuto sourceType="product" refId={lastSale.id} refreshToken={saleInvRefresh}
                    onClick={() => setSaleInvoiceTarget(lastSale)}
                    style={{ height:'auto', padding:'4px 10px' }} />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 開立發票（共用元件，與課程/比賽/入場同一套；依開關自動切換真列印／手動記帳版） */}
      {saleInvoiceTarget && (
        <InvoiceIssuer
          gymId={saleInvoiceTarget.gymId}
          sourceType="product"
          refId={saleInvoiceTarget.id}
          memberId={saleInvoiceTarget.memberId}
          memberName={saleInvoiceTarget.memberName}
          paymentMethod={saleInvoiceTarget.paymentMethod}
          title={saleInvoiceTarget.memberName || '匿名'}
          subtitle={(saleInvoiceTarget.items || []).map(i => i.productName).join('、')}
          feeInfo={`銷售總額 NT$${saleInvoiceTarget.totalAmount ?? 0}`}
          defaultItemName={(saleInvoiceTarget.items || []).map(i => i.productName).join('、') || '商品銷售'}
          defaultAmount={saleInvoiceTarget.totalAmount ?? 0}
          onClose={() => { setSaleInvoiceTarget(null); setSaleInvRefresh(v => v + 1); if (tab === 'history') loadSales(); }}
          listInvoices={() => getSaleInvoices(saleInvoiceTarget.id).then(r => r.data.invoices || [])}
          createInvoice={(payload) => createSaleInvoice(saleInvoiceTarget.id, payload).then(r => r.data.invoice)}
          voidInvoiceFn={(id) => voidSaleInvoice(id)}
        />
      )}

      {/* ── 銷售紀錄 tab ── */}
      {tab === 'history' && (
        <div>
          <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap', marginBottom:10 }}>
            <input type="date" value={salesFrom} max={salesTo || dayjs().format('YYYY-MM-DD')}
              onChange={e => setSalesFrom(e.target.value)}
              style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, color:'#1a1a1a' }} />
            <span style={{ fontSize:12, color:'#999' }}>～</span>
            <input type="date" value={salesTo} min={salesFrom} max={dayjs().format('YYYY-MM-DD')}
              onChange={e => setSalesTo(e.target.value)}
              style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, color:'#1a1a1a' }} />
            <span style={{ fontSize:12, color:'#999' }}>共 {salesList.length} 筆</span>
            <div style={{ flex:1 }} />
            {printingEnabled && (
              <button onClick={() => { setMergeMode(m => !m); setMergeSelected(new Set()); }}
                style={{ height:34, padding:'0 12px', borderRadius:8, background: mergeMode ? '#FCEBEB' : '#F7F3F3', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer', color: mergeMode ? '#A32D2D' : '#8B1A1A' }}>
                {mergeMode ? '✕ 取消合併列印' : '🧾 合併列印發票'}
              </button>
            )}
            {isAdmin && (
              <button onClick={exportSalesCsv} disabled={!salesList.length}
                style={{ height:34, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #E8D5D5', fontSize:12, cursor: salesList.length?'pointer':'default', color:'#6b6b6b', opacity: salesList.length?1:.5 }}>↓ 匯出 CSV</button>
            )}
          </div>
          <div style={{ fontSize:12, color:'#999', marginBottom:10 }}>{isWarehouse ? '全部館別' : '本館'}銷售。退貨會還原庫存並沖銷當日營收。</div>
          {mergeMode && <div style={{ fontSize:12, color:'#854F0B', background:'#FCEBD6', borderRadius:8, padding:'8px 10px', marginBottom:10 }}>勾選要合併成同一張發票的多筆銷售（須同一天、尚未開票、未退貨），下方會出現「合併列印發票」按鈕。已開票的銷售不能再勾選。</div>}
          {salesLoading ? (
            <div style={{ padding:30, textAlign:'center', color:'#999', fontSize:13 }}>載入中...</div>
          ) : salesList.length === 0 ? (
            <div style={{ padding:30, textAlign:'center', color:'#999', fontSize:13 }}>此區間無銷售紀錄</div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {salesList.map(sale => {
                const saleDay = dayjs(sale.soldAt?.seconds ? sale.soldAt.seconds*1000 : sale.soldAt?._seconds ? sale.soldAt._seconds*1000 : sale.soldAt).format('YYYY-MM-DD');
                const invoiceable = !sale.isReturn && !sale.returned && (sale.totalAmount || 0) > 0;
                const firstSel = salesList.find(x => mergeSelected.has(x.id));
                const firstSelDay = firstSel ? dayjs(firstSel.soldAt?.seconds ? firstSel.soldAt.seconds*1000 : firstSel.soldAt?._seconds ? firstSel.soldAt._seconds*1000 : firstSel.soldAt).format('YYYY-MM-DD') : null;
                const sameGroup = !firstSel || (firstSel.gymId === sale.gymId && firstSelDay === saleDay);
                const selectable = mergeMode && invoiceable && !sale.invoice && sameGroup;
                const checked = mergeSelected.has(sale.id);
                return (
                <div key={sale.id} style={{ background:'#fff', border:`0.5px solid ${checked ? '#8B1A1A' : sale.isReturn ? '#E8C5C5' : '#E8D5D5'}`, borderRadius:10, padding:'12px 14px', display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:10, opacity: mergeMode && !selectable && !checked ? .55 : 1 }}>
                  {mergeMode && (
                    <input type="checkbox" checked={checked} disabled={!selectable && !checked}
                      onChange={e => setMergeSelected(prev => { const n = new Set(prev); e.target.checked ? n.add(sale.id) : n.delete(sale.id); return n; })}
                      style={{ width:20, height:20, marginTop:2, flexShrink:0, accentColor:'#8B1A1A' }} />
                  )}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, color:'#999', marginBottom:3 }}>
                      {dayjs(sale.soldAt?.seconds ? sale.soldAt.seconds*1000 : sale.soldAt?._seconds ? sale.soldAt._seconds*1000 : sale.soldAt).format('MM/DD HH:mm')}
                      {' · '}{sale.staffName}
                      {' · '}{ { cash:'現金', linepay:'Line Pay', jkopay:'街口', taiwanpay:'台灣Pay' }[sale.paymentMethod] || sale.paymentMethod }
                      {sale.memberName && sale.memberName !== '匿名' ? ` · ${sale.memberName}` : ''}
                      {isWarehouse && sale.gymId ? ` · ${gyms.find(g=>g.id===sale.gymId)?.shortName || sale.gymId}` : ''}
                    </div>
                    <div style={{ fontSize:13, color:'#333' }}>
                      {(sale.items||[]).map((i, idx) => {
                        const variant = products.find(p => p.id === i.productId)?.variants?.find(v => v.id === i.variantId);
                        const stockAt = (gid) => variant ? (gid === 'warehouse' ? (variant.warehouseStock ?? 0) : (variant.gymStock?.[gid] ?? 0)) : null;
                        const Num = ({ label, gid }) => {
                          const n = stockAt(gid);
                          if (n == null) return null;
                          return <span style={{ color: n === 0 ? '#A32D2D' : '#666', fontWeight: n === 0 ? 700 : 400 }}>{label} {n}</span>;
                        };
                        const sizeColor = [i.size, i.color].filter(Boolean).join(' / ');
                        return (
                          <div key={idx} style={{ marginBottom: idx < (sale.items.length-1) ? 5 : 0 }}>
                            <span>{i.brand ? `${i.brand} ` : ''}{i.productName}{sizeColor ? ` ${sizeColor}` : ''}×{Math.abs(i.quantity)}</span>
                            {variant && (
                              <span style={{ fontSize:11, marginLeft:8, display:'inline-flex', gap:8, flexWrap:'wrap' }}>
                                <span style={{ color:'#bbb' }}>存貨</span>
                                {gyms.map(g => <Num key={g.id} label={g.shortName || g.name} gid={g.id} />)}
                                <Num label="倉庫" gid="warehouse" />
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {sale.isReturn && <span style={{ fontSize:10, fontWeight:600, color:'#A32D2D', background:'#FBEEEE', border:'0.5px solid #E8C5C5', borderRadius:10, padding:'1px 8px', marginTop:4, display:'inline-block' }}>退貨紀錄</span>}
                    {sale.returned && <span style={{ fontSize:10, fontWeight:600, color:'#854F0B', background:'#FFF6E9', border:'0.5px solid #E0C08A', borderRadius:10, padding:'1px 8px', marginTop:4, display:'inline-block' }}>已退貨</span>}
                  </div>
                  <div style={{ textAlign:'right', whiteSpace:'nowrap' }}>
                    <div style={{ fontSize:15, fontWeight:700, fontFamily:'monospace', color: sale.isReturn ? '#A32D2D' : '#8B1A1A' }}>{sale.isReturn ? '−' : ''}NT${Math.abs(sale.totalAmount||0).toLocaleString()}</div>
                    {invoiceable && !mergeMode && (
                      <div style={{ marginTop:6 }}>
                        <InvoiceButtonView invoiceNo={sale.invoice?.invoiceNo} merged={sale.invoice?.merged}
                          onClick={() => setSaleInvoiceTarget(sale)} style={{ height:'auto', padding:'4px 10px' }} />
                      </div>
                    )}
                    {!sale.isReturn && !sale.returned && !mergeMode && (() => {
                      // 退貨限銷售後 7 天內（與後端 RETURN_WINDOW_EXPIRED 一致）；超過期限隱藏按鈕
                      const soldAtMs = sale.soldAt?.seconds ? sale.soldAt.seconds*1000 : sale.soldAt?._seconds ? sale.soldAt._seconds*1000 : sale.soldAt;
                      const expired = soldAtMs && dayjs().diff(dayjs(soldAtMs), 'day') > 7;
                      if (expired) return <div style={{ fontSize:10, color:'#999', marginTop:6 }}>已超過退貨期限</div>;
                      return (
                        <button onClick={() => { setConfirmReturn(sale); setReturnReason(''); }}
                          style={{ marginTop:6, height:28, padding:'0 12px', borderRadius:7, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:12, cursor:'pointer' }}>退貨</button>
                      );
                    })()}
                  </div>
                </div>
                );
              })}
            </div>
          )}
          {mergeMode && mergeSelected.size > 0 && (
            <div style={{ position:'sticky', bottom:0, marginTop:12, background:'#fff', borderTop:'0.5px solid #E8D5D5', padding:'10px 0', display:'flex', alignItems:'center', justifyContent:'space-between', gap:10 }}>
              <div style={{ fontSize:13, color:'#444' }}>
                已選 {mergeSelected.size} 筆　合計 NT${salesList.filter(x => mergeSelected.has(x.id)).reduce((t, x) => t + (Number(x.totalAmount) || 0), 0).toLocaleString()}
              </div>
              <button onClick={() => setMergedSaleList(salesList.filter(x => mergeSelected.has(x.id)))}
                disabled={mergeSelected.size < 2}
                style={{ height:40, padding:'0 18px', borderRadius:9, background: mergeSelected.size < 2 ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:600, cursor: mergeSelected.size < 2 ? 'not-allowed' : 'pointer' }}>
                🧾 合併列印發票{mergeSelected.size < 2 ? '（至少選 2 筆）' : ''}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 合併列印發票（多筆商品銷售合開一張）——僅真列印館別提供；每筆品項一行明細，紙本不印會員姓名。
          付款方式沒有單一來源，改用 alwaysShowPaymentSelector 讓值班人員選一個（只影響開不開錢櫃）；
          結帳統計會依各筆銷售實際付款方式拆開（見後端 computeTodayInvoiceAuthority）。 */}
      {mergedSaleList && (() => {
        const list = mergedSaleList;
        const total = list.reduce((t, x) => t + (Number(x.totalAmount) || 0), 0);
        const itemName = (i) => `${i.brand ? i.brand + ' ' : ''}${i.productName}${[i.size, i.color].filter(Boolean).length ? ' ' + [i.size, i.color].filter(Boolean).join('/') : ''}${Number(i.quantity) > 1 ? '×' + i.quantity : ''}`;
        return (
          <RealPrintPanel
            gymId={list[0]?.gymId}
            sourceType="product_merged"
            refId={null}
            memberId={null}
            memberName={list.map(x => x.memberName).filter(n => n && n !== '匿名').join('、')}
            paymentMethod={list[0]?.paymentMethod || 'cash'}
            title={`合併列印發票（${list.length} 筆銷售）`}
            subtitle={list.map(x => (x.items || []).map(i => i.productName).join('、')).join('；')}
            feeInfo={`銷售合計 NT$${total.toLocaleString()}`}
            defaultItemName={Array.from(new Set(list.flatMap(x => (x.items || []).map(i => i.productName)))).join('、') || '商品銷售'}
            defaultAmount={total}
            itemBreakdown={list.flatMap(x => (x.items || []).map(i => ({ name: itemName(i), amount: Number(i.subtotal) || 0 })))}
            mergedSaleIds={list.map(x => x.id)}
            alwaysShowPaymentSelector
            onClose={() => { setMergedSaleList(null); setMergeMode(false); setMergeSelected(new Set()); loadSales(); }}
          />
        );
      })()}

      {/* ── 退貨確認 Modal ── */}
      {confirmReturn && (
        <Modal title="商品退貨" onClose={() => setConfirmReturn(null)} width={420}>
          <div style={{ fontSize:14, color:'#1a1a1a', lineHeight:1.7, marginBottom:6 }}>
            確定要退貨這筆銷售（<strong>NT${(confirmReturn.totalAmount||0).toLocaleString()}</strong>）？
          </div>
          <div style={{ fontSize:12, color:'#666', marginBottom:10, lineHeight:1.6 }}>
            {(confirmReturn.items||[]).map(i => `${i.productName}${i.size?` ${i.size}`:''}×${i.quantity}`).join('、')}
          </div>
          {confirmReturn.invoice?.merged && (
            <div style={{ fontSize:12, color:'#A32D2D', background:'#FCEBEB', border:'1px solid #A32D2D33', borderRadius:6, padding:'8px 10px', marginBottom:10, lineHeight:1.6 }}>
              ⚠️ 這筆已與其他 {Math.max((confirmReturn.invoice.mergedCount || 2) - 1, 1)} 筆銷售合併開立發票 <strong>{confirmReturn.invoice.invoiceNo}</strong>。退貨會把<strong>整張合併發票作廢</strong>，請取回紙本；其餘銷售需要重新開立發票。
            </div>
          )}
          {confirmReturn.invoice && !confirmReturn.invoice.merged && (
            <div style={{ fontSize:12, color:'#A32D2D', background:'#FCEBEB', border:'1px solid #A32D2D33', borderRadius:6, padding:'8px 10px', marginBottom:10, lineHeight:1.6 }}>
              ⚠️ 這筆已開立發票 <strong>{confirmReturn.invoice.invoiceNo}</strong>，退貨後系統會自動作廢，請務必取回紙本。
            </div>
          )}
          <div style={{ fontSize:12, color:'#854F0B', background:'#FFF6E9', border:'0.5px solid #E0C08A', borderRadius:6, padding:'8px 10px', marginBottom:12 }}>
            退貨後：庫存自動還原、當日商品營收沖銷（記一筆負額退貨），原銷售標記為已退貨。
          </div>
          <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>退貨原因（選填）</label>
          <input value={returnReason} onChange={e => setReturnReason(e.target.value)} placeholder="如：尺寸不合、瑕疵…"
            style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', boxSizing:'border-box', marginBottom:16 }} />
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setConfirmReturn(null)} style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
            <button onClick={handleReturn} style={{ flex:1, height:42, borderRadius:9, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>確認退貨</button>
          </div>
        </Modal>
      )}

      {/* ── 庫存管理 tab ── */}
      {tab === 'inventory' && (
        <div>
          {products.length > 0 && (
            <div style={{ marginBottom:12 }}>
              <input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="🔍 搜尋商品名稱 / 品牌 / 尺寸..."
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#fff', outline:'none', boxSizing:'border-box', color:'#1a1a1a' }}/>
            </div>
          )}
          {drillBack()}
          {renderDrill(list => list.map(p => (
            <div key={p.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16, marginBottom:12 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:10 }}>
                <div>
                  {p.brand && <div style={{ fontSize:11, color:'#999' }}>{p.brand}</div>}
                  <div style={{ fontWeight:600, fontSize:15 }}>{p.name}</div>
                  <div style={{ fontSize:12, color:'#666', marginTop:2 }}>{p.category} · 低庫存警示：{p.lowStockAlert} 件</div>
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button onClick={() => { setShowRestock(p); setRestockVariantId(p.variants?.[0]?.id||''); }}
                    style={{ height:30, padding:'0 12px', borderRadius:8, background:'#E6F4EB', color:'#2D7D46', border:'none', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                    入庫
                  </button>
                  <button onClick={() => { setShowStockout(p); setStockoutVariantId(p.variants?.[0]?.id||''); setStockoutQty(''); setStockoutNote(''); setStockoutErr(''); }}
                    style={{ height:30, padding:'0 12px', borderRadius:8, background:'#FCEBEB', color:'#A32D2D', border:'none', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                    出庫
                  </button>
                  <button onClick={() => { setEditingProduct(p); setProductForm({ brand:p.brand||'', name:p.name, description:p.description||'', category:p.category, lowStockAlert:p.lowStockAlert||5, variants: p.variants||[] }); }}
                    style={{ height:30, padding:'0 12px', borderRadius:8, background:'#fff', color:'#444', border:'0.5px solid #E8D5D5', fontSize:12, cursor:'pointer' }}>
                    編輯
                  </button>
                  <button onClick={() => setConfirmDeactivate(p)}
                    style={{ height:30, padding:'0 12px', borderRadius:8, background:'#fff', border:'0.5px solid #A32D2D', color:'#A32D2D', fontSize:12, cursor:'pointer' }}>
                    停用
                  </button>
                  {isAdmin && (
                    <button onClick={() => setConfirmDelete(p)}
                      style={{ height:30, padding:'0 12px', borderRadius:8, background:'#A32D2D', border:'none', color:'#fff', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                      刪除
                    </button>
                  )}
                </div>
              </div>
              {/* 變體列表 */}
              <div style={{ borderTop:'0.5px solid #F5EFEF', paddingTop:10 }}>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 55px 55px 42px 42px 48px', gap:6, fontSize:10, color:'#999', fontWeight:600, marginBottom:6, padding:'0 4px' }}>
                  <span>尺寸</span><span>顏色</span><span>原價</span><span>促銷價</span><span>新竹館</span><span>士林館</span><span>倉庫</span>
                </div>
                {sortedVariants(p).map(v => {
                  const hsinchuStock = v.gymStock?.['gym-hsinchu'] ?? 0;
                  const shilinStock = v.gymStock?.['gym-shilin'] ?? 0;
                  const warehouseStock = v.warehouseStock ?? 0;
                  return (
                  <div key={v.id} style={{ display:'grid', gridTemplateColumns:'1fr 1fr 55px 55px 42px 42px 48px', gap:6, fontSize:12, padding:'5px 4px', borderRadius:6, background: v.stock <= p.lowStockAlert ? '#FFF5F5' : 'none', marginBottom:2, alignItems:'center' }}>
                    <span style={{ color: v.stock === 0 ? '#999' : '#1a1a1a' }}>{v.size || '—'}</span>
                    <span style={{ color: v.stock === 0 ? '#999' : '#1a1a1a' }}>{v.color || '—'}</span>
                    <span style={{ fontFamily:'monospace' }}>NT${v.price}</span>
                    <span style={{ fontFamily:'monospace', color: isPromoActive(v.promoPrice) ? '#8B1A1A' : '#ccc' }}>
                      {isPromoActive(v.promoPrice) ? `NT$${v.promoPrice}` : '—'}
                    </span>
                    <span style={{ color: hsinchuStock === 0 ? '#A32D2D' : hsinchuStock <= p.lowStockAlert ? '#854F0B' : '#2D7D46', fontWeight:500 }}>
                      {hsinchuStock}
                    </span>
                    <span style={{ color: shilinStock === 0 ? '#A32D2D' : shilinStock <= p.lowStockAlert ? '#854F0B' : '#2D7D46', fontWeight:500 }}>
                      {shilinStock}
                    </span>
                    {editingWarehouse === v.id ? (
                      <div style={{ display:'flex', gap:2 }}>
                        <input autoFocus type="number" value={warehouseInput} onChange={e => setWarehouseInput(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleSaveWarehouse(p.id, v.id)}
                          style={{ width:38, height:22, fontSize:11, border:'0.5px solid #8B1A1A', borderRadius:4, padding:'0 3px' }} />
                        <button onClick={() => handleSaveWarehouse(p.id, v.id)} title="儲存" style={{ border:'none', background:'none', cursor:'pointer', display:'flex', alignItems:'center', padding:2 }}><CheckTick color="#2D7D46" size={11} thickness={2.5} /></button>
                      </div>
                    ) : (
                      <span
                        onClick={() => { if (isSuperAdmin) { setEditingWarehouse(v.id); setWarehouseInput(String(warehouseStock)); } }}
                        title={isSuperAdmin ? '點擊修改倉庫庫存' : '僅總管理人員可修改'}
                        style={{ color:'#6b6b6b', fontWeight:500, cursor: isSuperAdmin ? 'pointer' : 'default', textDecoration: isSuperAdmin ? 'underline dotted' : 'none' }}>
                        {warehouseStock}
                      </span>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )))}
        </div>
      )}

      {/* ── 已停用商品 Modal（重新啟用）── */}
      {inactiveList !== null && (
        <Modal title="已停用商品" onClose={() => setInactiveList(null)} width={460}>
          {inactiveList.length === 0 ? (
            <div style={{ padding:'20px 0', textAlign:'center', color:'#999', fontSize:13 }}>目前沒有已停用的商品</div>
          ) : (
            <div>
              <div style={{ fontSize:12, color:'#888', marginBottom:10 }}>共 {inactiveList.length} 項，按「重新啟用」即恢復到銷售／庫存清單。</div>
              {inactiveList.map(p => (
                <div key={p.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, padding:'10px 0', borderBottom:'0.5px solid #F5EFEF' }}>
                  <div style={{ minWidth:0 }}>
                    {p.brand && <div style={{ fontSize:11, color:'#999' }}>{p.brand}</div>}
                    <div style={{ fontSize:14, fontWeight:600 }}>{p.name}</div>
                    <div style={{ fontSize:11, color:'#999' }}>{p.category} · {p.variants?.length || 0} 變體</div>
                  </div>
                  <button onClick={() => reactivate(p)}
                    style={{ height:32, padding:'0 14px', borderRadius:8, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, cursor:'pointer', flexShrink:0 }}>重新啟用</button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* ── 停用確認 Modal ── */}
      {confirmDeactivate && (
        <Modal title="停用商品" onClose={() => setConfirmDeactivate(null)} width={400}>
          <div style={{ fontSize:14, color:'#1a1a1a', lineHeight:1.7, marginBottom:6 }}>
            確定要停用「<strong>{confirmDeactivate.name}</strong>」？
          </div>
          <div style={{ fontSize:12, color:'#888', marginBottom:20, lineHeight:1.6 }}>
            停用後此商品不再出現在銷售／庫存清單；既有交易紀錄不受影響（可日後重新啟用）。
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setConfirmDeactivate(null)}
              style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
            <button onClick={async () => { const p = confirmDeactivate; setConfirmDeactivate(null); try { await deleteProduct(p.id); showMsg('已停用'); await loadProducts(); } catch (e) { showMsg('停用失敗', 'red'); } }}
              style={{ flex:1, height:42, borderRadius:9, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:500, cursor:'pointer' }}>確認停用</button>
          </div>
        </Modal>
      )}

      {/* ── 永久刪除確認 Modal（限管理員）── */}
      {confirmDelete && (
        <Modal title="永久刪除商品" onClose={() => setConfirmDelete(null)} width={400}>
          <div style={{ fontSize:14, color:'#1a1a1a', lineHeight:1.7, marginBottom:6 }}>
            確定要<strong style={{ color:'#A32D2D' }}>永久刪除</strong>「<strong>{confirmDelete.name}</strong>」？
          </div>
          <div style={{ fontSize:12, color:'#A32D2D', marginBottom:8, lineHeight:1.6, background:'#FBEEEE', border:'0.5px solid #E8C5C5', borderRadius:6, padding:'8px 10px' }}>
            ⚠ 此動作<strong>無法復原</strong>，商品將從資料庫完全移除、無法重新啟用。若只是暫時下架，請改用「停用」。
          </div>
          <div style={{ fontSize:12, color:'#888', marginBottom:20, lineHeight:1.6 }}>
            既有交易／銷售紀錄不受影響。僅管理員可執行此操作。
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setConfirmDelete(null)}
              style={{ flex:1, height:42, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
            <button onClick={async () => { const p = confirmDelete; setConfirmDelete(null); try { await deleteProductPermanent(p.id); showMsg('已永久刪除'); await loadProducts(); } catch (e) { showMsg(e?.response?.data?.message || '刪除失敗', 'red'); } }}
              style={{ flex:1, height:42, borderRadius:9, background:'#A32D2D', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>確認永久刪除</button>
          </div>
        </Modal>
      )}

      {/* ── 選擇變體 Modal ── */}
      {selectedProduct && (
        <Modal title={`選擇規格 — ${selectedProduct.name}`} onClose={() => setSelectedProduct(null)} width={400}>
          {selectedProduct.brand && <div style={{ fontSize:12, color:'#999', marginBottom:8 }}>{selectedProduct.brand}</div>}
          {sortedVariants(selectedProduct).map(v => {
            const unitPrice = isPromoActive(v.promoPrice) ? v.promoPrice : v.price;
            const inCart = cart.find(c => c.variantId === v.id);
            return (
              <div key={v.id} onClick={() => v.stock > 0 && addToCart(selectedProduct, v)}
                style={{ padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:8, cursor: v.stock > 0 ? 'pointer' : 'not-allowed', opacity: v.stock > 0 ? 1 : 0.5, background: inCart ? '#F5E8E8' : '#fff', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize:13, fontWeight:500 }}>{[v.size, v.color].filter(Boolean).join(' / ') || '標準'}</div>
                  <div style={{ fontSize:11, color:'#999', marginTop:2 }}>庫存：{v.stock} 件</div>
                </div>
                <div style={{ textAlign:'right' }}>
                  {isPromoActive(v.promoPrice) ? (
                    <>
                      <div style={{ fontSize:14, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>NT${v.promoPrice}</div>
                      <div style={{ fontSize:11, color:'#999', textDecoration:'line-through' }}>NT${v.price}</div>
                    </>
                  ) : (
                    <div style={{ fontSize:14, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>NT${v.price}</div>
                  )}
                  {inCart && <div style={{ fontSize:10, color:'#8B1A1A', marginTop:2 }}>已加入 {inCart.quantity} 件</div>}
                </div>
              </div>
            );
          })}
        </Modal>
      )}

      {/* ── 新增商品 Modal ── */}
      {showAddProduct && (
        <Modal title="新增商品" onClose={() => setShowAddProduct(false)} width={560}>
          {[
            { label:'品牌（選填）', key:'brand', type:'text' },
            { label:'商品名稱', key:'name', type:'text' },
            { label:'類別', key:'category', type:'text' },
            { label:'說明（選填）', key:'description', type:'text' },
            { label:'低庫存警示（件）', key:'lowStockAlert', type:'number' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom:12 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
              <input type={f.type} value={productForm[f.key]||''}
                onChange={e => setProductForm({...productForm, [f.key]:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          ))}
          <div style={{ marginBottom:16 }}>
            <VariantForm variants={productForm.variants} onChange={v => setProductForm({...productForm, variants:v})}/>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setShowAddProduct(false)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleCreateProduct} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '建立中...' : '建立商品'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── 編輯商品 Modal ── */}
      {editingProduct && (
        <Modal title={`編輯 — ${editingProduct.name}`} onClose={() => setEditingProduct(null)} width={560}>
          {[
            { label:'品牌', key:'brand', type:'text' },
            { label:'商品名稱', key:'name', type:'text' },
            { label:'類別', key:'category', type:'text' },
            { label:'說明', key:'description', type:'text' },
            { label:'低庫存警示（件）', key:'lowStockAlert', type:'number' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom:12 }}>
              <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>{f.label}</label>
              <input type={f.type} value={productForm[f.key]||''}
                onChange={e => setProductForm({...productForm, [f.key]:e.target.value})}
                style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
            </div>
          ))}
          <div style={{ marginBottom:16 }}>
            <VariantForm variants={productForm.variants||[]} onChange={v => setProductForm({...productForm, variants:v})}/>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setEditingProduct(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleUpdateProduct} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '更新中...' : '儲存'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── 入出庫紀錄 Modal ── */}
      {restockLog && (
        <Modal title="📜 入出庫紀錄" width={800} onClose={() => setRestockLog(null)}>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'flex-end', marginBottom:12 }}>
            <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>開始日期</label>
              <input type="date" value={restockLog.from} onChange={e => setRestockLog(p => ({ ...p, from: e.target.value }))} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13 }} /></div>
            <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>結束日期</label>
              <input type="date" value={restockLog.to} onChange={e => setRestockLog(p => ({ ...p, to: e.target.value }))} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13 }} /></div>
            {isSuperAdmin && (
              <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>館別</label>
                <select value={restockLog.gymId} onChange={e => setRestockLog(p => ({ ...p, gymId: e.target.value }))} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13 }}>
                  <option value="">全部</option>
                  {gyms.map(g => <option key={g.id} value={g.id}>{g.shortName || g.name}</option>)}
                </select></div>
            )}
            <div><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>類型</label>
              <select value={restockLog.type || ''} onChange={e => setRestockLog(p => ({ ...p, type: e.target.value }))} style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13 }}>
                <option value="">全部</option><option value="restock">只看入庫</option><option value="stockout">只看出庫</option>
              </select></div>
            <div style={{ flex:1, minWidth:120 }}><label style={{ fontSize:11, color:'#666', display:'block', marginBottom:4 }}>商品名稱</label>
              <input value={restockLog.q} placeholder="輸入關鍵字" onChange={e => setRestockLog(p => ({ ...p, q: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') loadRestockLog(restockLog); }} style={{ width:'100%', height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:13, boxSizing:'border-box' }} /></div>
            <button onClick={() => loadRestockLog(restockLog)} disabled={restockLog.loading} style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>{restockLog.loading ? '查詢中…' : '查詢'}</button>
            <button onClick={async () => { try { await downloadFile('/products/restock-logs/download', { params: { from: restockLog.from, to: restockLog.to, gymId: restockLog.gymId || undefined, q: restockLog.q || undefined, type: restockLog.type || undefined }, filename: `入出庫紀錄_${restockLog.from}_${restockLog.to}.xlsx` }); } catch (e) { alert(e.message || '下載失敗'); } }}
              style={{ height:34, padding:'0 14px', borderRadius:8, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>下載 Excel</button>
          </div>
          {restockLog.err && <div style={{ background:'#FCEBEB', color:'#A32D2D', borderRadius:8, padding:'8px 12px', fontSize:13, marginBottom:10 }}>⚠️ {restockLog.err}</div>}
          <div style={{ fontSize:12, color:'#666', marginBottom:8 }}>共 {restockLog.rows.length} 筆、入庫合計 <strong style={{ color:'#2D7D46' }}>{restockLog.restockTotal ?? restockLog.total ?? 0}</strong> 件、出庫合計 <strong style={{ color:'#A32D2D' }}>{restockLog.stockoutTotal ?? 0}</strong> 件</div>
          <div style={{ overflowX:'auto', border:'0.5px solid #E8D5D5', borderRadius:8 }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13, minWidth:620 }}>
              <thead><tr style={{ background:'#FBF5F5', color:'#8a6d6d', textAlign:'left' }}>
                {['日期時間','館別','類型','商品','規格','數量','備註','經手人'].map(h => <th key={h} style={{ padding:'8px 10px', fontWeight:600, whiteSpace:'nowrap' }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {restockLog.rows.length === 0 && !restockLog.loading && !restockLog.err && <tr><td colSpan={8} style={{ padding:20, textAlign:'center', color:'#999' }}>這段期間沒有入出庫紀錄</td></tr>}
                {restockLog.rows.map(r => (
                  <tr key={r.id} style={{ borderTop:'0.5px solid #F0E4E4' }}>
                    <td style={{ padding:'7px 10px', whiteSpace:'nowrap', color:'#666' }}>{r.date}</td>
                    <td style={{ padding:'7px 10px', whiteSpace:'nowrap' }}>{({ 'gym-hsinchu':'新竹館', 'gym-shilin':'士林館' })[r.gymId] || r.gymId || '倉庫'}</td>
                    <td style={{ padding:'7px 10px', whiteSpace:'nowrap' }}>
                      <span style={{ fontSize:11, fontWeight:700, padding:'2px 8px', borderRadius:8, background: r.type === 'stockout' ? '#FCEBEB' : '#E6F4EB', color: r.type === 'stockout' ? '#A32D2D' : '#2D7D46' }}>{r.type === 'stockout' ? '出庫' : '入庫'}</span>
                    </td>
                    <td style={{ padding:'7px 10px' }}>{r.productName}</td>
                    <td style={{ padding:'7px 10px', color:'#666' }}>{r.variantName}</td>
                    <td style={{ padding:'7px 10px', fontWeight:700, color: r.type === 'stockout' ? '#A32D2D' : '#2D7D46', whiteSpace:'nowrap' }}>{r.type === 'stockout' ? '−' : '+'}{r.quantity}{r.type === 'stockout' && r.remainingStock != null && <span style={{ fontWeight:400, color:'#999', marginLeft:6, fontSize:11 }}>剩 {r.remainingStock}</span>}</td>
                    <td style={{ padding:'7px 10px', color:'#666' }}>{r.note}</td>
                    <td style={{ padding:'7px 10px', whiteSpace:'nowrap', color:'#666' }}>{r.staffName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize:11, color:'#999', marginTop:8, lineHeight:1.6 }}>只包含用「入庫」「出庫」功能記錄的進出貨；盤點調整、直接修改庫存、銷售扣庫存不在這裡。</div>
        </Modal>
      )}

      {/* ── 出庫 Modal ── */}
      {showStockout && (
        <Modal title={`出庫 — ${showStockout.name}`} onClose={() => setShowStockout(null)}>
          <div style={{ marginBottom:12, background:'#FCEEEE', border:'0.5px solid #EEC1C1', borderRadius:8, padding:'8px 12px', fontSize:13, color:'#A32D2D', fontWeight:600 }}>
            📤 從這裡出庫：{isWarehouse ? '倉庫（中央庫存）' : ((gyms.find(g => g.id === targetGymId)?.shortName) || (gyms.find(g => g.id === targetGymId)?.name) || ({ 'gym-hsinchu':'新竹館', 'gym-shilin':'士林館' }[targetGymId]) || targetGymId)}
            <span style={{ fontWeight:400, color:'#888', marginLeft:6 }}>（依上方場館選擇）</span>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>選擇變體</label>
            <select value={stockoutVariantId} onChange={e => { setStockoutVariantId(e.target.value); setStockoutErr(''); }}
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
              {(showStockout.variants||[]).map(v => (
                <option key={v.id} value={v.id}>
                  {[v.size, v.color].filter(Boolean).join(' / ') || '標準'} ({isWarehouse ? '倉庫庫存' : '本館庫存'}: {stockOf(v)})
                </option>
              ))}
            </select>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>出庫數量</label>
            <input type="number" min="1" value={stockoutQty} onChange={e => { setStockoutQty(e.target.value); setStockoutErr(''); }} placeholder="請輸入數量"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>備註（選填，建議寫原因）</label>
            <input type="text" value={stockoutNote} onChange={e => setStockoutNote(e.target.value)} placeholder="如：報廢、贈品、調撥到另一館"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          {stockoutErr && <div style={{ background:'#FCEBEB', color:'#A32D2D', borderRadius:8, padding:'8px 12px', fontSize:12, marginBottom:12 }}>{stockoutErr}</div>}
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setShowStockout(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleStockout} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#A32D2D', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '出庫中...' : '確認出庫'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── 入庫 Modal ── */}
      {showRestock && (
        <Modal title={`入庫 — ${showRestock.name}`} onClose={() => setShowRestock(null)}>
          <div style={{ marginBottom:12, background:'#EEF6EE', border:'0.5px solid #BFE0BF', borderRadius:8, padding:'8px 12px', fontSize:13, color:'#2D7D46', fontWeight:600 }}>
            📦 入庫至：{isWarehouse ? '倉庫（中央庫存）' : ((gyms.find(g => g.id === targetGymId)?.shortName) || (gyms.find(g => g.id === targetGymId)?.name) || ({ 'gym-hsinchu':'新竹館', 'gym-shilin':'士林館' }[targetGymId]) || targetGymId)}
            <span style={{ fontWeight:400, color:'#888', marginLeft:6 }}>（依上方場館選擇）</span>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>選擇變體</label>
            <select value={restockVariantId} onChange={e => setRestockVariantId(e.target.value)}
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a' }}>
              {(showRestock.variants||[]).map(v => (
                <option key={v.id} value={v.id}>
                  {[v.size, v.color].filter(Boolean).join(' / ') || '標準'} ({isWarehouse ? '倉庫庫存' : '本館庫存'}: {isWarehouse ? (v.warehouseStock ?? 0) : (v.gymStock?.[targetGymId] ?? v.stock ?? 0)})
                </option>
              ))}
            </select>
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>入庫數量</label>
            <input type="number" value={restockQty} onChange={e => setRestockQty(e.target.value)} placeholder="請輸入數量"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ fontSize:11, color:'#666', display:'block', marginBottom:5 }}>備註（選填）</label>
            <input type="text" value={restockNote} onChange={e => setRestockNote(e.target.value)} placeholder="如：廠商補貨"
              style={{ width:'100%', height:38, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 12px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' }}/>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button onClick={() => setShowRestock(null)}
              style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
            <button onClick={handleRestock} disabled={loading}
              style={{ flex:2, height:40, borderRadius:9, background:'#2D7D46', color:'#fff', border:'none', fontSize:13, fontWeight:500, cursor:'pointer' }}>
              {loading ? '入庫中...' : '確認入庫'}
            </button>
          </div>
        </Modal>
      )}
      {/* ── 庫存盤點 Modal ── */}
      {showStocktake && (
        <Modal title="庫存盤點" onClose={() => setShowStocktake(false)} width={640}>
          {stocktakeResult ? (
            <>
              <div style={{ marginBottom:16 }}>
                {stocktakeResult.discrepancies?.length > 0 ? (
                  <>
                    <div style={{ background:'#FAEEDA', borderRadius:8, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#854F0B', fontWeight:500 }}>
                      ⚠️ 發現 {stocktakeResult.discrepancies.length} 項差異，已通知管理員
                    </div>
                    <div style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 80px 80px 80px', gap:8, padding:'8px 14px', fontSize:11, color:'#999', fontWeight:600, background:'#FBF5F5' }}>
                        <span>商品</span><span>規格</span><span>帳面</span><span>實際</span><span>差異</span>
                      </div>
                      {stocktakeResult.discrepancies.map((d, i) => (
                        <div key={i} style={{ display:'grid', gridTemplateColumns:'1fr 1fr 80px 80px 80px', gap:8, padding:'10px 14px', fontSize:13, borderTop:'0.5px solid #F5EFEF' }}>
                          <span>{d.productName}</span>
                          <span style={{ color:'#666' }}>{[d.size, d.color].filter(Boolean).join('/')}</span>
                          <span>{d.systemStock}</span>
                          <span>{d.actualStock}</span>
                          <span style={{ color: d.diff > 0 ? '#2D7D46' : '#A32D2D', fontWeight:600 }}>
                            {d.diff > 0 ? '+' : ''}{d.diff}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ background:'#E6F4EB', borderRadius:8, padding:'12px 14px', fontSize:13, color:'#2D7D46', fontWeight:500 }}>
                    ✓ 盤點完成，庫存無差異
                  </div>
                )}
              </div>
              <button onClick={() => setShowStocktake(false)}
                style={{ width:'100%', height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
                關閉
              </button>
            </>
          ) : (
            <>
              {(() => {
                const uncheckedCount = stocktakeItems.filter(it => !it.checked).length;
                // 兩週內盤點過的品項（依 stocktakeHistory，已由後端依時間新→舊排序，取每個 variantId 最新一次）
                const recentCountMap = {};
                stocktakeHistory.forEach(s => {
                  (s.items || []).forEach(it => { if (it.variantId && !recentCountMap[it.variantId]) recentCountMap[it.variantId] = s.at; });
                });
                const twoWeeksAgo = dayjs().subtract(14, 'day');
                const oneDayAgo = dayjs().subtract(1, 'day');
                // 回傳 'today'(一天內，紅字) | 'recent'(兩週內，藍字) | null(無)
                const countedTier = (variantId) => {
                  const at = recentCountMap[variantId];
                  if (!at) return null;
                  const t = dayjs(at);
                  if (t.isAfter(oneDayAgo)) return 'today';
                  if (t.isAfter(twoWeeksAgo)) return 'recent';
                  return null;
                };
                const TIER_COLOR = { today: '#A32D2D', recent: '#185FA5' };
                // 依「類別→品牌」下鑽到底才顯示的品項清單（搜尋中改走 stocktakeSearchResults，見下方 render 分支）
                const drilledItems = (stocktakeCategory && stocktakeBrand) ? stocktakeItemsInCatBrand(stocktakeCategory, stocktakeBrand) : [];
                const stocktakeRow = (item) => {
                  const hasDiff = parseInt(item.actualStock) !== item.systemStock;
                  const tier = countedTier(item.variantId);
                  const tierColor = tier ? TIER_COLOR[tier] : null;
                  return (
                    <div key={item.variantId} style={{ display:'grid', gridTemplateColumns:'36px 1fr 1fr 80px 80px', gap:8, padding:'8px 10px', fontSize:13, borderBottom:'0.5px solid #F5EFEF', alignItems:'center',
                      background: hasDiff ? '#FFF5E8' : (item.checked ? '#F0F8F2' : 'none') }}>
                      <input type="checkbox" checked={!!item.checked}
                        onChange={e => setStocktakeItems(stocktakeItems.map(it => it.variantId === item.variantId ? {...it, checked: e.target.checked} : it))}
                        style={{ width:18, height:18, cursor:'pointer' }}/>
                      <div style={{ color: tierColor || 'inherit' }}>
                        {item.brand && <div style={{ fontSize:10, color: tierColor || '#999' }}>{item.brand}</div>}
                        <div>{item.productName}</div>
                      </div>
                      <span style={{ color: tierColor || '#666', fontSize:12 }}>{[item.size, item.color].filter(Boolean).join('/') || '標準'}</span>
                      <span style={{ color:'#999' }}>{item.systemStock}</span>
                      <input type="number" value={item.actualStock}
                        onChange={e => setStocktakeItems(stocktakeItems.map(it => it.variantId === item.variantId ? {...it, actualStock: e.target.value} : it))}
                        style={{ width:'100%', height:32, borderRadius:6, color:'#1a1a1a', border: hasDiff ? '1px solid #F5A623' : '0.5px solid #E8D5D5',
                          padding:'0 8px', fontSize:13, outline:'none', textAlign:'center', background: hasDiff ? '#FFF9F0' : '#fff' }}/>
                    </div>
                  );
                };
                const itemListHeader = (
                  <div style={{ display:'grid', gridTemplateColumns:'36px 1fr 1fr 80px 80px', gap:8, padding:'6px 10px', fontSize:11, color:'#999', fontWeight:600, background:'#FBF5F5', borderRadius:6, marginBottom:6 }}>
                    <span></span><span>商品</span><span>規格</span><span>帳面</span><span>盤點數量</span>
                  </div>
                );
                const drillRow = (label, count, checkedCount, onClick) => (
                  <div key={label} onClick={onClick}
                    style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'13px 12px', borderBottom:'0.5px solid #F5EFEF', cursor:'pointer' }}>
                    <div style={{ fontWeight:700, fontSize:15 }}>{label}</div>
                    <div style={{ fontSize:12, color: checkedCount === count ? '#2D7D46' : '#888' }}>
                      已核對 {checkedCount}/{count}　<span style={{ color:'#8B1A1A', fontSize:15 }}>›</span>
                    </div>
                  </div>
                );
                const olderSessions = stocktakeHistory.slice(1);
                const historyRow = (s, i) => (
                  <div key={i} onClick={() => setHistoryDetailModal(s)}
                    style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'6px 8px', borderRadius:6, cursor:'pointer', fontSize:12 }}
                    onMouseEnter={e => e.currentTarget.style.background='#F5EFEF'} onMouseLeave={e => e.currentTarget.style.background='none'}>
                    <span style={{ textDecoration:'underline', color:'#8B1A1A' }}>{dayjs(s.at).format('YYYY-MM-DD HH:mm')}</span>
                    <span style={{ color:'#666' }}>{s.staffName}・共 {s.itemCount} 項{s.discrepancyCount > 0 ? `・${s.discrepancyCount} 項有差異` : '・無差異'}</span>
                  </div>
                );
                return (
                  <>
                    <div style={{ display:'flex', gap:8, marginBottom:16 }}>
                      <button onClick={() => setShowStocktake(false)}
                        style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', color:'#666', fontSize:13, cursor:'pointer' }}>取消</button>
                      <button onClick={handleSaveStocktakeDraft} disabled={savingDraft}
                        style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #185FA5', background:'#fff', color:'#185FA5', fontSize:13, fontWeight:500, cursor: savingDraft ? 'not-allowed' : 'pointer' }}>
                        {savingDraft ? '暫存中...' : '💾 暫存'}
                      </button>
                      <button onClick={handleStocktake} disabled={loading || stocktakeItems.length === 0}
                        style={{ flex:2, height:40, borderRadius:9, background: '#854F0B', color:'#fff', border:'none', fontSize:13, fontWeight:500,
                          cursor: !loading ? 'pointer' : 'not-allowed' }}>
                        {loading ? '盤點中...' : uncheckedCount > 0 ? `確認盤點（尚有 ${uncheckedCount} 項未核對）` : '確認盤點'}
                      </button>
                    </div>
                    {stocktakeDraftInfo && (
                      <div style={{ background:'#E6F1FB', borderRadius:8, padding:'8px 14px', marginBottom:12, fontSize:12, color:'#185FA5', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:6 }}>
                        <span>📥 已載入上次暫存（{stocktakeDraftInfo.count} 項{stocktakeDraftInfo.staffName ? `・${stocktakeDraftInfo.staffName}` : ''}{stocktakeDraftInfo.updatedAt ? `・${dayjs(stocktakeDraftInfo.updatedAt).format('MM/DD HH:mm')}` : ''}）</span>
                        <span onClick={handleClearStocktakeDraft} style={{ textDecoration:'underline', cursor:'pointer', flexShrink:0 }}>清除暫存重新開始</span>
                      </div>
                    )}
                    <div style={{ background:'#FBF5F5', borderRadius:8, padding:'10px 14px', marginBottom:12 }}>
                      <div style={{ fontSize:12, color:'#666', marginBottom: stocktakeHistory.length > 0 ? 4 : 0 }}>上次盤點時間：</div>
                      {stocktakeHistory.length > 0 ? historyRow(stocktakeHistory[0], 'latest') : <span style={{ fontSize:12, color:'#999' }}>尚無盤點紀錄</span>}
                      {olderSessions.length > 0 && (
                        <details style={{ marginTop:6 }}>
                          <summary style={{ fontSize:12, color:'#854F0B', cursor:'pointer' }}>查看更早的盤點紀錄（{olderSessions.length}）</summary>
                          <div style={{ marginTop:6, maxHeight:180, overflowY:'auto' }}>
                            {olderSessions.map((s, i) => historyRow(s, i))}
                          </div>
                        </details>
                      )}
                    </div>
                    <div style={{ fontSize:12, color:'#666', marginBottom:8 }}>
                      請逐項核對實際盤點數量並勾選「已核對」（無須全部核對即可送出；中途離開請按「暫存」，下次打開會自動接續）
                      {uncheckedCount > 0 && <span style={{ color:'#854F0B' }}>（全部尚有 {uncheckedCount} 項未核對）</span>}
                      {' '}<span style={{ color:'#A32D2D' }}>紅字＝一天內已盤點過</span>
                      {' '}<span style={{ color:'#185FA5' }}>藍字＝兩週內已盤點過</span>
                    </div>
                    <div style={{ display:'flex', gap:8, marginBottom:10 }}>
                      <input value={stocktakeSearch} onChange={e => setStocktakeSearch(e.target.value)} placeholder="🔍 搜尋商品名稱／品牌／規格..."
                        style={{ flex:1, height:36, borderRadius:6, border:'0.5px solid #E8D5D5', fontSize:13, padding:'0 10px', background:'#fff', boxSizing:'border-box', outline:'none' }}/>
                      <button onClick={() => { setStocktakeFlatMode(f => !f); setStocktakeCategory(null); setStocktakeBrand(null); }}
                        style={{ flexShrink:0, height:36, padding:'0 12px', borderRadius:6, fontSize:12, fontWeight:600, cursor:'pointer',
                          border: stocktakeFlatMode ? '1px solid #8B1A1A' : '0.5px solid #E8D5D5',
                          background: stocktakeFlatMode ? '#8B1A1A' : '#fff', color: stocktakeFlatMode ? '#fff' : '#666' }}>
                        📋 不分類全展開
                      </button>
                    </div>
                    {/* 分層瀏覽麵包屑（搜尋中／不分類全展開時不顯示，比照銷售頁 drillBack） */}
                    {!stocktakeSearch.trim() && !stocktakeFlatMode && stocktakeCategory && (
                      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10, flexWrap:'wrap' }}>
                        <button onClick={() => stocktakeBrand ? setStocktakeBrand(null) : setStocktakeCategory(null)}
                          style={{ height:30, padding:'0 10px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#8B1A1A', fontSize:12, fontWeight:600, cursor:'pointer', flexShrink:0 }}>
                          ← {stocktakeBrand ? '品牌' : '類別'}
                        </button>
                        <span style={{ fontSize:14, fontWeight:700, color:'#8B1A1A' }}>{stocktakeCategory}{stocktakeBrand ? ` › ${stocktakeBrand}` : ''}</span>
                      </div>
                    )}
                    <div style={{ maxHeight:400, overflowY:'auto' }}>
                      {stocktakeSearch.trim() ? (
                        stocktakeSearchResults.length === 0 ? (
                          <div style={{ padding:24, textAlign:'center', color:'#999', fontSize:13 }}>找不到符合的品項</div>
                        ) : (<>{itemListHeader}{stocktakeSearchResults.map(stocktakeRow)}</>)
                      ) : stocktakeFlatMode ? (
                        <>{itemListHeader}{stocktakeAllItemsSorted.map(stocktakeRow)}</>
                      ) : !stocktakeCategory ? (
                        stocktakeCategories().map(c => drillRow(c.name, c.count, c.checkedCount, () => { setStocktakeCategory(c.name); setStocktakeBrand(null); }))
                      ) : !stocktakeBrand ? (
                        stocktakeBrandsInCat(stocktakeCategory).map(b => drillRow(b.name, b.count, b.checkedCount, () => setStocktakeBrand(b.name)))
                      ) : (
                        <>{itemListHeader}{drilledItems.map(stocktakeRow)}</>
                      )}
                    </div>
                  </>
                );
              })()}
            </>
          )}
        </Modal>
      )}
      {historyDetailModal && (
        <Modal title={`盤點差異明細 · ${dayjs(historyDetailModal.at).format('YYYY-MM-DD HH:mm')}`} onClose={() => setHistoryDetailModal(null)} width={480}>
          <div style={{ fontSize:12, color:'#666', marginBottom:12 }}>
            經手人：{historyDetailModal.staffName}　共盤點 {historyDetailModal.itemCount} 項
          </div>
          {historyDetailModal.items.filter(it => (it.diff ?? 0) !== 0).length > 0 ? (
            <div style={{ background:'#fff', borderRadius:8, border:'0.5px solid #E8D5D5', overflow:'hidden' }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 80px 80px 80px', gap:8, padding:'8px 14px', fontSize:11, color:'#999', fontWeight:600, background:'#FBF5F5' }}>
                <span>商品</span><span>規格</span><span>盤點前</span><span>盤點後</span><span>差異</span>
              </div>
              {historyDetailModal.items.filter(it => (it.diff ?? 0) !== 0).map((it, i) => (
                <div key={i} style={{ display:'grid', gridTemplateColumns:'1fr 1fr 80px 80px 80px', gap:8, padding:'10px 14px', fontSize:13, borderTop:'0.5px solid #F5EFEF' }}>
                  <span>{it.productName}</span>
                  <span style={{ color:'#666' }}>{[it.size, it.color].filter(Boolean).join('/') || '標準'}</span>
                  <span>{it.previousStock}</span>
                  <span>{it.quantity}</span>
                  <span style={{ color: it.diff > 0 ? '#2D7D46' : '#A32D2D', fontWeight:600 }}>{it.diff > 0 ? '+' : ''}{it.diff}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ background:'#E6F4EB', borderRadius:8, padding:'12px 14px', fontSize:13, color:'#2D7D46', fontWeight:500 }}>
              ✓ 本次盤點無差異
            </div>
          )}
          <button onClick={() => setHistoryDetailModal(null)}
            style={{ width:'100%', height:40, borderRadius:9, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer', marginTop:16 }}>
            關閉
          </button>
        </Modal>
      )}
    </div>
  );
}
