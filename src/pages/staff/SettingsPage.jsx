import { useState, useEffect, useRef } from 'react';
import dayjs from 'dayjs';
import PasswordInput from '../../components/PasswordInput';
import client from '../../api/client';
import { useAuth } from '../../store/authStore';
import { getGyms, getAllGyms } from '../../api/gyms';
import { getStaffList, createStaff, updateStaff, resetStaffPassword, toggleStaffActive, deleteStaff } from '../../api/staff';
import { getStations, createStation, updateStation } from '../../api/stations';
import { getCategories } from '../../api/courseCategories';
import SaveButton from '../../components/SaveButton';
import GymsPage from './GymsPage';
import { RealPrintPanel } from '../../components/InvoiceIssuer';
import { PM_METHODS, PM_LABEL } from '../../components/InvoiceModal';

const TAB_GROUPS = [
  {
    group: '場館與帳號',
    items: [
      { key: 'gyms',         icon: '🏠', label: '場館設置',   superAdminOnly: true },
      { key: 'announcements', icon: '📢', label: '場館公告',  ownGymAnnounce: true },
      { key: 'staffAccounts',icon: '👤', label: '員工帳號',   superAdminOnly: true },
      { key: 'devices',      icon: '📱', label: '裝置審核',   adminOnly: true },
      { key: 'transition',   icon: '🔄', label: '系統轉換',   adminOnly: true },
      { key: 'invoicePrinting', icon: '🖨️', label: '發票列印', superAdminOnly: true },
      { key: 'invoiceNumbers', icon: '🔢', label: '發票號碼管理', managerOrStation: true },
    ],
  },
  {
    group: '入場規則',
    items: [
      { key: 'entryTypes',   icon: '🚪', label: '入場類型', managerOnly: true },
      { key: 'waiver',       icon: '📄', label: 'Waiver 內容', managerOnly: true },
      { key: 'fallTest',     icon: '🧗', label: '墜落測驗', managerOnly: true },
      { key: 'teamIntro',    icon: '⚡', label: '攀岩隊介紹', managerOnly: true },
      { key: 'shoeRental',   icon: '👟', label: '岩鞋／粉袋租借', managerOnly: true },
      { key: 'bonus',        icon: '🎁', label: '紅利期限', superAdminOnly: true },
      { key: 'discountCardValidity', icon: '🎟️', label: '優惠卡期限', superAdminOnly: true },
      { key: 'cardTransferLimit', icon: '🔢', label: '卡券移轉上限', superAdminOnly: true },
      { key: 'discountCardPrice', icon: '🎟️', label: '優惠折扣券售價', superAdminOnly: true },
      { key: 'partnerVendor',icon: '🤝', label: '特約廠商優惠', superAdminOnly: true },
      { key: 'partnerGymMember',icon: '🧗', label: '友館隊員優惠', superAdminOnly: true },
      { key: 'partnerGyms',  icon: '🧗', label: '友館折扣清單', superAdminOnly: true },
      { key: 'paymentMethods',icon: '💳', label: '付款方式', superAdminOnly: true },
      { key: 'contractTerms',icon: '📜', label: '合約條款', superAdminOnly: true },
    ],
  },
  {
    group: '攀岩隊',
    items: [
      { key: 'teamFees', icon: '🏔️', label: '年費設定', managerOnly: true },
    ],
  },
];
const TAB_ITEMS = TAB_GROUPS.flatMap(g => g.items);

// 正職個人辦公權限（可逐人覆寫、供管理員指定給部分正職員工）——與後端
// middleware/auth.js 的 PER_STAFF_OVERRIDABLE_KEYS 一一對應，勿只改一邊。
const FULL_TIME_PERM_GROUPS = [
  { label: '課程管理', hint: '新增/編輯/刪除梯次、通知學員', keys: ['courses.manage','courses.create','courses.update','courses.delete','courses.notify'] },
  { label: '比賽賽事管理', hint: '新增/編輯賽事、開放報名、查看與下載名單', keys: ['competitions.manage'] },
  { label: '比賽計分系統同步', hint: '手動重新推送名單到計分系統', keys: ['competitions.sync'] },
  { label: '商品／庫存管理', hint: '商品建立/編輯、進貨、庫存盤點', keys: ['products.manage','inventory.manage'] },
  { label: '排班重要事項', hint: '休館/比賽/維修等標籤新增編修', keys: ['schedule.events'] },
];

export default function SettingsPage() {
  const { staff, operator } = useAuth();
  const _role = operator?.role || staff?.role;
  const isSuperAdmin = _role === 'super_admin';
  const isManagerPlus = ['super_admin', 'gym_manager'].includes(_role); // 管理員等級以上
  // 場館公告分頁：非 super 的館別管理員 / 值班 operator / 正職員工可見（super 走「場館設置」）
  const canOwnGymAnnounce = !isSuperAdmin && (_role === 'gym_manager' || _role === 'full_time' || !!operator);
  // 發票號碼管理：管理員以上 或 值班 operator（比照後端 requireManagerOrStation 精確對應）
  const canManageInvoiceNumbers = isManagerPlus || !!operator;
  const [gyms, setGyms] = useState([]);
  const [showAddGym, setShowAddGym] = useState(false);
  const [newGymName, setNewGymName] = useState('');
  const [newGymId, setNewGymId] = useState('');
  const [newGymAddress, setNewGymAddress] = useState('');
  const [gymSaving, setGymSaving] = useState(false);
  const [gymMsg, setGymMsg] = useState('');
  const [confirmGym, setConfirmGym] = useState(null); // { gym, newStatus }
  useEffect(() => {
    getAllGyms().then(res => setGyms(res.data.gyms || [])).catch(() => {});
  }, []);
  // 「政策上不自動發補課券」的班別清單（虹瑩進階班等）——供「補課核發範圍」逐人授權多選用
  const [noMakeupCategories, setNoMakeupCategories] = useState([]);
  useEffect(() => {
    getCategories().then(res => setNoMakeupCategories((res.data.categories || []).filter(c => c.allowMakeup === false))).catch(() => {});
  }, []);
  const isAdmin = ['super_admin', 'admin'].includes(staff?.role);
  // 支援深連結 /staff/settings?tab=xxx（如結帳頁「換發票本」提醒導向發票號碼管理）；
  // 若此角色看不到該分頁，下方 effect 會自動切到第一個可見分頁
  const [activeTab, setActiveTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || 'entryTypes');
  // 若預設分頁對此角色不可見（如正職/值班只看得到場館公告），自動切到第一個可見分頁
  useEffect(() => {
    const vis = t => (!t.superAdminOnly || isSuperAdmin) && (!t.adminOnly || isAdmin) && (!t.ownGymAnnounce || canOwnGymAnnounce) && (!t.managerOnly || isManagerPlus) && (!t.managerOrStation || canManageInvoiceNumbers);
    const cur = TAB_ITEMS.find(t => t.key === activeTab);
    if (cur && !vis(cur)) { const first = TAB_ITEMS.find(vis); if (first) setActiveTab(first.key); }
    // eslint-disable-next-line
  }, [isSuperAdmin, isAdmin, canOwnGymAnnounce, isManagerPlus, canManageInvoiceNumbers]);
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // ─── 員工帳號 ───────────────────────────────────────────────────
  const [staffList, setStaffList] = useState([]);
  // isDirty 追蹤各區塊是否有未儲存的修改
  const [entryDirty, setEntryDirty] = useState(false);
  const [shoeDirty, setShoeDirty] = useState(false);
  const [waiverDirty, setWaiverDirty] = useState(false);
  const [fallTestDirty, setFallTestDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false); // 課程設定
  const [gymDirty, setGymDirty] = useState(false);
  const [staffLoading, setStaffLoading] = useState(false);
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [staffForm, setStaffForm] = useState({ name:'', email:'', phone:'', role:'full_time', gymId:'', notificationEmail:'', password:'', permissionOverrides:{}, makeupOverrideCategoryIds:[] });
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffFormMsg, setStaffFormMsg] = useState('');
  const [resettingPasswordFor, setResettingPasswordFor] = useState(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  // ─── 館別電腦帳號 ───────────────────────────────────────────────
  const [stationList, setStationList] = useState([]);
  const [stationLoading, setStationLoading] = useState(false);
  const [showStationForm, setShowStationForm] = useState(false);
  const [editingStation, setEditingStation] = useState(null);
  const [stationForm, setStationForm] = useState({ name:'', email:'', gymId:'', notificationEmail:'', password:'' });
  const [stationSaving, setStationSaving] = useState(false);
  const [stationFormMsg, setStationFormMsg] = useState('');

  // ─── 裝置綁定總開關（super_admin）───────────────────────────────
  const [deviceBindingEnabled, setDeviceBindingEnabled] = useState(true);
  const [deviceBindingSaving, setDeviceBindingSaving] = useState(false);
  const loadDeviceBinding = async () => {
    try { const res = await client.get('/settings/device-binding'); setDeviceBindingEnabled(res.data.enabled !== false); }
    catch (e) {}
  };
  const toggleDeviceBinding = async () => {
    const next = !deviceBindingEnabled;
    if (!next && !window.confirm('確定關閉裝置綁定？關閉後，員工個人帳號與館別電腦登入將不再需要裝置驗證（僅測試/轉換期使用，完成後請重新開啟）。')) return;
    setDeviceBindingSaving(true);
    try {
      await client.put('/settings/device-binding', { enabled: next });
      setDeviceBindingEnabled(next);
      showMsg(next ? '已開啟裝置綁定' : '已關閉裝置綁定');
    } catch (e) { showMsg(e.response?.data?.message || '設定失敗'); }
    finally { setDeviceBindingSaving(false); }
  };

  // ─── Email 認證總開關（super_admin）─────────────────────────────
  const [emailVerifyEnabled, setEmailVerifyEnabled] = useState(true);
  const [emailVerifySaving, setEmailVerifySaving] = useState(false);
  const loadEmailVerify = async () => {
    try { const res = await client.get('/settings/email-verification'); setEmailVerifyEnabled(res.data.enabled !== false); }
    catch (e) {}
  };
  const toggleEmailVerify = async () => {
    const next = !emailVerifyEnabled;
    if (!next && !window.confirm('確定關閉 Email 認證？關閉後，會員自助註冊將不需驗證 Email 即可登入（僅測試/轉換期使用，完成後請重新開啟）。')) return;
    setEmailVerifySaving(true);
    try {
      await client.put('/settings/email-verification', { enabled: next });
      setEmailVerifyEnabled(next);
      showMsg(next ? '已開啟 Email 認證' : '已關閉 Email 認證');
    } catch (e) { showMsg(e.response?.data?.message || '設定失敗'); }
    finally { setEmailVerifySaving(false); }
  };

  // ⚠️ 由分頁切換與多個員工帳號動作觸發，序號防過期回應覆蓋。
  const staffListSeqRef = useRef(0);
  const loadStaffList = async () => {
    const seq = ++staffListSeqRef.current;
    setStaffLoading(true);
    try {
      const res = await getStaffList();
      if (seq !== staffListSeqRef.current) return;
      setStaffList(res.data.staffList || []);
    } catch (e) { if (seq === staffListSeqRef.current) setStaffList([]); }
    finally { if (seq === staffListSeqRef.current) setStaffLoading(false); }
  };

  // ⚠️ 由分頁切換與多個館別電腦動作觸發，序號防過期回應覆蓋。
  const stationListSeqRef = useRef(0);
  const loadStationList = async () => {
    const seq = ++stationListSeqRef.current;
    setStationLoading(true);
    try {
      const res = await getStations();
      if (seq !== stationListSeqRef.current) return;
      setStationList(res.data.stations || []);
    } catch (e) { if (seq === stationListSeqRef.current) setStationList([]); }
    finally { if (seq === stationListSeqRef.current) setStationLoading(false); }
  };

  useEffect(() => {
    if (activeTab === 'staffAccounts' && isSuperAdmin) { loadStaffList(); loadStationList(); loadDeviceBinding(); loadEmailVerify(); }
    if (activeTab === 'gyms') getAllGyms().then(r => setGyms(r.data.gyms || [])).catch(()=>{});
    if (activeTab === 'bonus' && isSuperAdmin) loadBonus();
    if (activeTab === 'discountCardValidity' && isSuperAdmin) loadDcv();
    if (activeTab === 'cardTransferLimit' && isSuperAdmin) loadCardTransferLimit();
    if (activeTab === 'discountCardPrice' && isSuperAdmin) loadDcPrice();
    if (activeTab === 'partnerVendor' && isSuperAdmin) loadPartnerVendor();
    if (activeTab === 'partnerGymMember' && isSuperAdmin) loadPartnerGymMember();
    if (activeTab === 'partnerGyms' && isSuperAdmin) loadPartnerGyms();
    if (activeTab === 'paymentMethods' && isSuperAdmin) loadPayMethods();
    if (activeTab === 'contractTerms' && isSuperAdmin) loadContractTerms();
    if (activeTab === 'invoicePrinting' && isSuperAdmin) loadInvoicePrinting(invoicePrintingGym);
    if (activeTab === 'invoiceNumbers' && canManageInvoiceNumbers) { loadInvState(invNumGym); loadTodayInvoices(invNumGym); }
    if (activeTab === 'teamFees' && isManagerPlus) loadTeamFees();
  }, [activeTab]);

  const openAddStation = () => {
    setEditingStation(null);
    setStationForm({ name:'', email:'', gymId: gyms[0]?.id || '', notificationEmail:'', password:'' });
    setStationFormMsg('');
    setShowStationForm(true);
  };
  const openEditStation = (st) => {
    setEditingStation(st);
    setStationForm({ name:st.name||'', email:st.email||'', gymId:st.gymId||'', notificationEmail:st.notificationEmail||'', password:'' });
    setStationFormMsg('');
    setShowStationForm(true);
  };
  const handleSaveStation = async () => {
    if (!stationForm.name.trim() || !stationForm.email.trim() || !stationForm.gymId) { setStationFormMsg('請填寫名稱、Email 與館別'); return; }
    if (!editingStation && stationForm.password.length < 6) { setStationFormMsg('密碼至少 6 碼'); return; }
    if (editingStation && stationForm.password && stationForm.password.length < 6) { setStationFormMsg('密碼至少 6 碼'); return; }
    setStationSaving(true); setStationFormMsg('');
    try {
      if (editingStation) {
        const payload = { name: stationForm.name, gymId: stationForm.gymId, notificationEmail: stationForm.notificationEmail };
        if (stationForm.password) payload.password = stationForm.password;
        await updateStation(editingStation.id, payload);
      } else {
        await createStation(stationForm);
      }
      setShowStationForm(false);
      await loadStationList();
    } catch (e) {
      setStationFormMsg(e?.response?.data?.message || '儲存失敗');
    } finally { setStationSaving(false); }
  };
  const handleToggleStation = async (st) => {
    try { await updateStation(st.id, { isActive: !st.isActive }); await loadStationList(); }
    catch (e) { showMsg(e?.response?.data?.message || (e?.code === 'ECONNABORTED' ? '連線逾時，館別電腦狀態未變更' : '館別電腦狀態變更失敗'), 'err'); }
  };

  // 正職辦公權限預設全開（對齊角色預設值），既有帳號則以已存的 permissionOverrides 覆蓋（缺的 key 視為預設 true）
  const defaultFullTimeOverrides = (existing) => {
    const out = {};
    FULL_TIME_PERM_GROUPS.forEach(g => g.keys.forEach(k => { out[k] = existing && k in existing ? !!existing[k] : true; }));
    return out;
  };

  const openAddStaff = () => {
    setEditingStaff(null);
    setStaffForm({ name:'', email:'', phone:'', role:'full_time', gymId: gyms[0]?.id || '', notificationEmail:'', password:'', permissionOverrides: defaultFullTimeOverrides(), makeupOverrideCategoryIds:[] });
    setStaffFormMsg('');
    setShowStaffForm(true);
  };

  const openEditStaff = (s) => {
    setEditingStaff(s);
    setStaffForm({ name:s.name, email:s.email, phone:s.phone||'', role:s.role, gymId:s.gymId||'', notificationEmail:s.notificationEmail||'', password:'', permissionOverrides: defaultFullTimeOverrides(s.permissionOverrides), makeupOverrideCategoryIds: s.makeupOverrideCategoryIds || [] });
    setStaffFormMsg('');
    setShowStaffForm(true);
  };

  const handleSaveStaff = async () => {
    if (!staffForm.name.trim() || !staffForm.email.trim()) { setStaffFormMsg('請填寫姓名與Email'); return; }
    if (staffForm.role !== 'super_admin' && !staffForm.gymId) { setStaffFormMsg('此角色需指定所屬場館'); return; }
    if (!editingStaff && staffForm.password.length < 6) { setStaffFormMsg('密碼至少需要6個字元'); return; }
    setStaffSaving(true);
    setStaffFormMsg('');
    try {
      // 逐人覆寫僅正職適用（其餘角色的這 5 類權限全站統一由角色矩陣決定，無個別差異需求）
      const permOverridePayload = staffForm.role === 'full_time'
        ? { permissionOverrides: staffForm.permissionOverrides, makeupOverrideCategoryIds: staffForm.makeupOverrideCategoryIds }
        : {};
      if (editingStaff) {
        await updateStaff(editingStaff.id, {
          name: staffForm.name, email: staffForm.email, phone: staffForm.phone,
          role: staffForm.role, gymId: staffForm.role === 'super_admin' ? null : staffForm.gymId,
          notificationEmail: staffForm.notificationEmail,
          ...permOverridePayload,
        });
      } else {
        await createStaff({
          name: staffForm.name, email: staffForm.email, phone: staffForm.phone,
          role: staffForm.role, gymId: staffForm.role === 'super_admin' ? null : staffForm.gymId,
          notificationEmail: staffForm.notificationEmail, password: staffForm.password,
          ...permOverridePayload,
        });
      }
      setShowStaffForm(false);
      await loadStaffList();
    } catch (err) {
      setStaffFormMsg(err.response?.data?.message || '儲存失敗');
    } finally { setStaffSaving(false); }
  };

  const handleToggleActive = async (s) => {
    const actionLabel = s.isActive ? '停用' : '啟用';
    if (!window.confirm(`確定要${actionLabel}「${s.name}」的帳號？`)) return;
    try {
      await toggleStaffActive(s.id);
      await loadStaffList();
    } catch (err) {
      alert(err.response?.data?.message || '操作失敗');
    }
  };

  const handleDeleteStaff = async (s) => {
    if (!window.confirm(`確定要永久刪除「${s.name}」的帳號？此操作無法復原。`)) return;
    try {
      await deleteStaff(s.id);
      await loadStaffList();
    } catch (err) {
      alert(err.response?.data?.message || '刪除失敗');
    }
  };

  const handleResetPassword = async () => {
    if (resetPasswordValue.length < 6) { alert('密碼至少需要6個字元'); return; }
    try {
      await resetStaffPassword(resettingPasswordFor.id, resetPasswordValue);
      setResettingPasswordFor(null);
      setResetPasswordValue('');
      alert('密碼已重設');
    } catch (err) {
      alert(err.response?.data?.message || '重設失敗');
    }
  };

  const ROLE_LABELS = { super_admin:'系統管理員', gym_manager:'館長', full_time:'正職', part_time:'兼職' };


  // ─── 入場類型 ───────────────────────────────────────────────────
  const [entryTypes, setEntryTypes] = useState([]);

  const loadEntryTypes = async () => {
    try {
      const res = await client.get('/settings/entry-types');
      setEntryTypes(res.data);
    } catch (e) {}
  };

  const handleSaveEntryTypes = async () => {
    setLoading(true);
    try {
      await client.post('/settings/entry-types', { types: entryTypes });
      showMsg('入場類型已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  const updateEntryType = (i, field, value) => {
    const next = [...entryTypes];
    next[i] = { ...next[i], [field]: value };
    setEntryTypes(next);
  };

  const addEntryType = () => {
    setEntryTypes(prev => [...prev, { id: `type_${Date.now()}`, name: '', price: 0, active: true, memberTypes: [] }]);
  };

  const removeEntryType = (i) => {
    setEntryTypes(prev => prev.filter((_, j) => j !== i));
  };

  // ─── Waiver 內容 ────────────────────────────────────────────────
  const [waiver, setWaiver] = useState({ zh: '', en: '', ja: '' });

  const loadWaiver = async () => {
    try {
      const res = await client.get('/settings/waiver');
      setWaiver(res.data);
    } catch (e) {}
  };

  const handleSaveWaiver = async () => {
    setLoading(true);
    try {
      await client.put('/settings/waiver', waiver);
      showMsg('Waiver 內容已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 系統轉換期設定 ─────────────────────────────────────────────
  const [transition, setTransition] = useState({ settlementManualInput: false, settlementPaymentManualInput: false, checkinAlreadyPaid: false, checkinLegacyDiscountCard: false });
  const loadTransition = async () => {
    try { const res = await client.get('/settings/transition'); setTransition(res.data); } catch (e) {}
  };
  const handleSaveTransition = async () => {
    setLoading(true);
    try { await client.put('/settings/transition', transition); showMsg('系統轉換設定已儲存'); }
    catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 岩鞋及粉袋租借 ─────────────────────────────────────────────
  const [shoeRental, setShoeRental] = useState({ price: 100, active: true });
  const [chalkRental, setChalkRental] = useState({ price: 50, active: true });

  const loadShoeRental = async () => {
    try {
      const res = await client.get('/settings/shoe-rental');
      setShoeRental(res.data);
    } catch (e) {}
    try {
      const res = await client.get('/settings/chalk-rental');
      setChalkRental(res.data);
    } catch (e) {}
  };

  const handleSaveShoeRental = async () => {
    setLoading(true);
    try {
      await client.put('/settings/shoe-rental', shoeRental);
      await client.put('/settings/chalk-rental', chalkRental);
      showMsg('租借設定已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 紅利（免費入場）使用期限 ────────────────────────────────────
  const [bonus, setBonus] = useState({ validityMonths: 6 });
  // 新購優惠折扣卡使用期限（''＝無限期）
  const [dcv, setDcv] = useState({ validityMonths: '' });
  const [dcvDirty, setDcvDirty] = useState(false);
  const loadDcv = async () => {
    try { const res = await client.get('/settings/discount-card-validity'); setDcv({ validityMonths: res.data.validityMonths ?? '' }); setDcvDirty(false); } catch (e) {}
  };
  const handleSaveDcv = async () => {
    try {
      const raw = dcv.validityMonths;
      const res = await client.put('/settings/discount-card-validity', { validityMonths: raw === '' ? null : Number(raw) });
      setDcv({ validityMonths: res.data.validityMonths ?? '' }); setDcvDirty(false);
      showMsg(res.data.validityMonths ? `已設定 ${res.data.validityMonths} 個月` : '已設定為無限期');
    } catch (e) { showMsg(e.response?.data?.message || '儲存失敗', 'err'); }
  };
  // 黑卡/優惠卡點數移轉、單次入場券批次移轉——單次移轉上限（共用同一設定）
  const [ctl, setCtl] = useState({ maxCredits: 10 });
  const [ctlDirty, setCtlDirty] = useState(false);
  const loadCardTransferLimit = async () => {
    try { const res = await client.get('/settings/card-transfer-limit'); setCtl({ maxCredits: res.data.maxCredits ?? 10 }); setCtlDirty(false); } catch (e) {}
  };
  const handleSaveCtl = async () => {
    try {
      const res = await client.put('/settings/card-transfer-limit', { maxCredits: Number(ctl.maxCredits) });
      setCtl({ maxCredits: res.data.maxCredits }); setCtlDirty(false);
      showMsg(`已設定單次移轉上限 ${res.data.maxCredits}`);
    } catch (e) { showMsg(e.response?.data?.message || '儲存失敗', 'err'); }
  };
  const [bonusDirty, setBonusDirty] = useState(false);
  const loadBonus = async () => {
    try { const res = await client.get('/settings/bonus'); setBonus({ validityMonths: res.data.validityMonths ?? 6 }); setBonusDirty(false); } catch (e) {}
  };
  const handleSaveBonus = async () => {
    setLoading(true);
    try {
      const res = await client.put('/settings/bonus', { validityMonths: Number(bonus.validityMonths) });
      setBonus({ validityMonths: res.data.validityMonths }); setBonusDirty(false);
      showMsg('紅利使用期限已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 合約條款內容（課程/定期票服務同意書，二館共用，2026-09-07 新增；同日改版：
  // 課程/定期票各自只用「一個大文字框」整段編輯，不再拆逐條 title/body 管理）─────
  const [contractTerms, setContractTerms] = useState({ course: '', pass: '' });
  const [contractTermsType, setContractTermsType] = useState('course'); // 子分頁：course | pass
  const [contractTermsDirty, setContractTermsDirty] = useState(false);
  const loadContractTerms = async () => {
    try {
      const res = await client.get('/settings/contract-terms');
      setContractTerms({ course: res.data.course || '', pass: res.data.pass || '' });
      setContractTermsDirty(false);
    } catch (e) {}
  };
  const updateContractText = (type, value) => {
    setContractTerms(prev => ({ ...prev, [type]: value }));
    setContractTermsDirty(true);
  };
  const handleSaveContractTerms = async () => {
    setLoading(true);
    try {
      await client.put('/settings/contract-terms', { course: contractTerms.course, pass: contractTerms.pass });
      setContractTermsDirty(false);
      showMsg('合約條款已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 付款方式開關（現金/轉帳/LinePay/街口/台灣Pay）────────────────
  const PAY_KEYS = [
    { key:'cash', label:'現金', note:'櫃檯現金收款' },
    { key:'transfer', label:'轉帳', note:'銀行轉帳（會員上傳末五碼、待確認收款）' },
    { key:'linepay', label:'Line Pay', note:'待金流 API 對接後開放' },
    { key:'jkopay', label:'街口支付', note:'待金流 API 對接後開放' },
    { key:'taiwanpay', label:'台灣 Pay', note:'待金流 API 對接後開放' },
  ];
  const [payMethods, setPayMethods] = useState({ cash:true, transfer:true, linepay:false, jkopay:false, taiwanpay:false });
  const [payMethodsDirty, setPayMethodsDirty] = useState(false);
  // 各流程「是否開放線上支付入口」（見 docs/payment-integration-plan.md §11）；status:'live' 前端已接、'pending' 前端尚未接（開啟暫無效果）
  const ONLINE_FLOW_KEYS = [
    { key:'course', label:'課程報名', note:'課程報名／插班', status:'live' },
    { key:'experience', label:'體驗預約', note:'體驗預約／試上報名', status:'live' },
    { key:'competition', label:'比賽報名', note:'賽事報名費', status:'live' },
    { key:'rental', label:'器材租借', note:'器材租借費用', status:'live' },
    { key:'pass', label:'定期票', note:'僅「在家線上續約」（我的票券頁，期限內隨時可續約，新期限接在現到期日後，一次付清）；新購定期票走「入場」開關（入場當下購買），續約分期仍限現場辦理', status:'live' },
    { key:'installment', label:'分期', note:'分期各期繳款', status:'pending' },
    { key:'entry', label:'入場', note:'會員自助入場，限單純付費身份（成人/學生/兒童單次購票，見 §10/§12 設計）', status:'live' },
  ];
  const [onlineFlows, setOnlineFlows] = useState({ entry:false, course:false, experience:false, competition:false, rental:false, pass:false, installment:false });
  const [onlineFlowsDirty, setOnlineFlowsDirty] = useState(false);
  const loadPayMethods = async () => {
    try {
      const res = await client.get('/settings/payment-methods');
      setPayMethods(res.data.enabled || {}); setPayMethodsDirty(false);
      setOnlineFlows(res.data.onlineFlows || {}); setOnlineFlowsDirty(false);
    } catch (e) {}
  };
  const handleSavePayMethods = async () => {
    try {
      const res = await client.put('/settings/payment-methods', { enabled: payMethods });
      setPayMethods(res.data.enabled); setPayMethodsDirty(false);
      showMsg('付款方式設定已儲存');
    } catch (e) { showMsg(e.response?.data?.message || '儲存失敗', 'red'); }
  };
  const handleSaveOnlineFlows = async () => {
    try {
      const res = await client.put('/settings/payment-methods', { onlineFlows });
      setOnlineFlows(res.data.onlineFlows); setOnlineFlowsDirty(false);
      showMsg('線上支付流程設定已儲存');
    } catch (e) { showMsg(e.response?.data?.message || '儲存失敗', 'red'); }
  };

  // ─── 發票列印（P3，每館單一開關，五流程 POS/入場/課程/比賽/租借同時生效，見 invoice-integration-plan.md §6.1）──
  const [invoicePrintingGym, setInvoicePrintingGym] = useState('gym-hsinchu');
  const [invoicePrinting, setInvoicePrinting] = useState({ enabled: false, changedAt: null, changedBy: null });
  const [invoicePrintingDirty, setInvoicePrintingDirty] = useState(false);
  // ⚠️ 由分頁開啟與切換館別兩處觸發，序號防過期回應覆蓋（快速切換館別按鈕時避免顯示錯的館別狀態）。
  const invoicePrintingSeqRef = useRef(0);
  const loadInvoicePrinting = async (gymId) => {
    const seq = ++invoicePrintingSeqRef.current;
    try {
      const res = await client.get('/invoices/printing-status', { params: { gymId } });
      if (seq !== invoicePrintingSeqRef.current) return;
      setInvoicePrinting({ enabled: !!res.data.enabled, changedAt: res.data.changedAt, changedBy: res.data.changedBy });
      setInvoicePrintingDirty(false);
    } catch (e) {}
  };
  const handleSaveInvoicePrinting = async () => {
    setLoading(true);
    try {
      const res = await client.put('/invoices/printing-status', { gymId: invoicePrintingGym, enabled: !!invoicePrinting.enabled });
      setInvoicePrinting({ enabled: res.data.enabled, changedAt: res.data.changedAt, changedBy: res.data.changedBy });
      setInvoicePrintingDirty(false);
      showMsg(res.data.enabled ? '已開啟真實發票列印' : '已關閉真實發票列印');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 發票號碼管理（P2 號碼狀態／換捲校正 ＋ 手動開立無來源發票 ＋ 依號碼查詢作廢）──────
  const [invNumGym, setInvNumGym] = useState('gym-hsinchu');
  const [invState, setInvState] = useState(null);
  const [invStateLoading, setInvStateLoading] = useState(false);
  const [invTrackInput, setInvTrackInput] = useState('');
  const [invStartNumInput, setInvStartNumInput] = useState('');
  const [invReasonInput, setInvReasonInput] = useState('');
  const [invDupWarning, setInvDupWarning] = useState(null); // {message, existing} 待強制覆寫確認
  const ownGymId = operator?.gymId || staff?.gymId || '';
  // 非 super_admin（值班/館別電腦）限當館：畫面直接鎖自己的館，不顯示可切換的館別按鈕
  // （後端亦已權威擋跨館，這裡純粹避免誤導性 UI——點了別館按鈕其實仍會操作自己的館）。
  useEffect(() => {
    if (activeTab === 'invoiceNumbers' && canManageInvoiceNumbers && !isSuperAdmin && ownGymId && invNumGym !== ownGymId) {
      setInvNumGym(ownGymId);
    }
  }, [activeTab, canManageInvoiceNumbers, isSuperAdmin, ownGymId]);
  // ⚠️ 由分頁開啟與切換館別兩處觸發，序號防過期回應覆蓋。
  const invStateSeqRef = useRef(0);
  const loadInvState = async (gymId) => {
    const seq = ++invStateSeqRef.current;
    setInvStateLoading(true);
    try {
      const res = await client.get('/invoices/state', { params: { gymId } });
      if (seq !== invStateSeqRef.current) return;
      setInvState(res.data.invoiceState || null);
    } catch (e) { if (seq === invStateSeqRef.current) setInvState(null); }
    finally { if (seq === invStateSeqRef.current) setInvStateLoading(false); }
  };
  const handleSetInvState = async (force = false) => {
    setInvDupWarning(null);
    try {
      const res = await client.put('/invoices/state', {
        gymId: invNumGym, track: invTrackInput.trim().toUpperCase(),
        startNumber: invStartNumInput.trim(), reason: invReasonInput.trim(), force,
      });
      setInvState(res.data.invoiceState);
      setInvTrackInput(''); setInvStartNumInput(''); setInvReasonInput('');
      showMsg('已設定發票號碼');
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.warning) { setInvDupWarning(err.response.data); return; }
      showMsg(err.response?.data?.message || '設定失敗', 'red');
    }
  };
  // 財政部二聯式收銀機發票固定編號規律：每 1000 號分四等分各 250 張，末三碼固定落在這四組——
  // 不需要店員輸入「這捲共幾張」，直接依起始號反推這捲會印到哪個號碼結束（與後端
  // invoiceNumberService.computeRollEndNumber 同一套算法，純前端預覽用）。
  const ROLL_END_SUFFIXES = [249, 499, 749, 999];
  const invRollEndPreview = invStartNumInput.trim()
    ? (() => {
        const n = Number(invStartNumInput);
        const base = Math.floor(n / 1000) * 1000;
        const rem = n - base;
        const boundary = ROLL_END_SUFFIXES.find(b => rem <= b) ?? 999;
        return String(base + boundary).padStart(8, '0');
      })()
    : null;

  const [showAdhocInvoice, setShowAdhocInvoice] = useState(false);
  // 「其他」不再是最終寫入發票的值——2026-08-15 使用者要求選「其他」時再多跳一階選 LinePay/街口/
  // 台灣Pay/轉帳，讓結帳的線上支付合計正確涵蓋這類無來源手動發票（否則會被結帳誤算成現金，見
  // dailySettlements.js computeTodayInvoiceAuthority 的 noSourceByMethod 這頭的對應修正）。
  // adhocPayGroup 只是 UI 上「現金／其他」的一級分類；adhocPayMethod 才是真正送出的具體付款方式，
  // 選「其他」時故意重置成 null，逼使用者一定要再選一次才能開票（不會悄悄用某個預設方式蓋過去）。
  const [adhocPayGroup, setAdhocPayGroup] = useState('cash'); // 'cash' | 'other'
  const [adhocPayMethod, setAdhocPayMethod] = useState('cash');
  const ADHOC_ELECTRONIC_METHODS = PM_METHODS.filter(m => m.key !== 'cash');

  const [voidLookupInput, setVoidLookupInput] = useState('');
  const [voidLookupResult, setVoidLookupResult] = useState(null); // invoice物件 | 'not_found' | null
  const [voidLookupBusy, setVoidLookupBusy] = useState(false);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);

  // 今日發票列表（直接顯示在「依發票號碼查詢／作廢」下方，不用一張一張查）
  const [invTodayList, setInvTodayList] = useState([]);
  const [invTodayLoading, setInvTodayLoading] = useState(false);
  const loadTodayInvoices = async (gymId) => {
    setInvTodayLoading(true);
    try {
      const res = await client.get('/invoices/today', { params: { gymId } });
      setInvTodayList(res.data.invoices || []);
    } catch (e) { setInvTodayList([]); }
    finally { setInvTodayLoading(false); }
  };

  // 歷史發票號碼詳細資料下載（僅管理員；今日發票列表只看得到當天，這裡供任意區間稽核用）
  const [invDlFrom, setInvDlFrom] = useState(() => dayjs().startOf('month').format('YYYY-MM-DD'));
  const [invDlTo, setInvDlTo] = useState(() => dayjs().format('YYYY-MM-DD'));
  const [invDlBusy, setInvDlBusy] = useState(false);
  const downloadInvoiceHistory = async () => {
    setInvDlBusy(true);
    try {
      const res = await client.get('/invoices/download', { params: { gymId: invNumGym, from: invDlFrom, to: invDlTo }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a'); a.href = url;
      a.download = `發票明細_${invNumGym}_${invDlFrom}_${invDlTo}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e) { alert('下載失敗：' + (e.response?.data?.message || e.message)); }
    finally { setInvDlBusy(false); }
  };
  const handleLookupInvoice = async () => {
    if (!voidLookupInput.trim()) return;
    setVoidLookupBusy(true); setVoidLookupResult(null);
    try {
      const res = await client.get('/invoices/lookup', { params: { invoiceNo: voidLookupInput.trim() } });
      setVoidLookupResult(res.data.invoice);
    } catch (e) { setVoidLookupResult('not_found'); }
    finally { setVoidLookupBusy(false); }
  };
  const handleVoidInvoice = async () => {
    if (!voidLookupResult || voidLookupResult === 'not_found') return;
    setVoidBusy(true);
    try {
      const res = await client.post(`/invoices/${voidLookupResult.id}/void`, { voidReason: voidReasonInput.trim() });
      setVoidLookupResult(res.data.invoice);
      setVoidReasonInput('');
      showMsg('已作廢此發票');
      loadTodayInvoices(invNumGym);
    } catch (err) { showMsg(err.response?.data?.message || '作廢失敗', 'red'); }
    finally { setVoidBusy(false); }
  };

  // ─── 特約廠商入場優惠（啟用 + 折扣金額）──────────────────────────
  const [partnerVendor, setPartnerVendor] = useState({ enabled: true, discount: 20, vendors: [] });
  const [partnerVendorDirty, setPartnerVendorDirty] = useState(false);
  const [partnerGyms, setPartnerGyms] = useState([]);   // [{id?,name}]
  const [partnerGymsDirty, setPartnerGymsDirty] = useState(false);
  const loadPartnerGyms = async () => {
    try { const res = await client.get('/settings/partner-gyms'); setPartnerGyms(res.data.gyms || []); setPartnerGymsDirty(false); } catch (e) {}
  };
  const handleSavePartnerGyms = async () => {
    setLoading(true);
    try {
      const clean = partnerGyms.map(g => ({ id: g.id, name: (g.name || '').trim() })).filter(g => g.name);
      const res = await client.put('/settings/partner-gyms', { gyms: clean });
      setPartnerGyms(res.data.gyms || []); setPartnerGymsDirty(false);
      showMsg('友館清單已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };
  // ─── 優惠折扣券購買價（預設 600；會員入場購買、收費資訊頁都讀這個值）──────────────
  const [dcPrice, setDcPrice] = useState('600');
  const [dcPriceDirty, setDcPriceDirty] = useState(false);
  const loadDcPrice = async () => {
    try { const res = await client.get('/settings/discount-card-price'); setDcPrice(String(res.data.price ?? 600)); setDcPriceDirty(false); } catch (e) {}
  };
  const handleSaveDcPrice = async () => {
    setLoading(true);
    try {
      const res = await client.put('/settings/discount-card-price', { price: Number(dcPrice) });
      setDcPrice(String(res.data.price)); setDcPriceDirty(false);
      showMsg('優惠折扣券售價已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };
  const loadPartnerVendor = async () => {
    try { const res = await client.get('/settings/partner-vendor'); setPartnerVendor({ enabled: res.data.enabled !== false, discount: res.data.discount ?? 20, vendors: res.data.vendors || [] }); setPartnerVendorDirty(false); } catch (e) {}
  };
  const handleSavePartnerVendor = async () => {
    setLoading(true);
    try {
      const res = await client.put('/settings/partner-vendor', { enabled: !!partnerVendor.enabled, discount: Number(partnerVendor.discount), vendors: (partnerVendor.vendors || []).map(v => ({ id: v.id, name: v.name, description: v.description })) });
      setPartnerVendor({ enabled: res.data.enabled, discount: res.data.discount, vendors: res.data.vendors || partnerVendor.vendors || [] }); setPartnerVendorDirty(false);
      showMsg('特約廠商優惠設定已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };
  // ─── 友館隊員入場優惠（啟用 + 折扣率，預設9折）──────────────────────────
  const [partnerGymMember, setPartnerGymMember] = useState({ enabled: true, rate: 0.9 });
  const [partnerGymMemberDirty, setPartnerGymMemberDirty] = useState(false);
  const loadPartnerGymMember = async () => {
    try { const res = await client.get('/settings/partner-gym-member'); setPartnerGymMember({ enabled: res.data.enabled !== false, rate: res.data.rate ?? 0.9 }); setPartnerGymMemberDirty(false); } catch (e) {}
  };
  const handleSavePartnerGymMember = async () => {
    setLoading(true);
    try {
      const res = await client.put('/settings/partner-gym-member', { enabled: !!partnerGymMember.enabled, rate: Number(partnerGymMember.rate) });
      setPartnerGymMember({ enabled: res.data.enabled, rate: res.data.rate }); setPartnerGymMemberDirty(false);
      showMsg('友館隊員優惠設定已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 攀岩隊年費設定（三級距+隊服減免；申請當下依日期落在哪一段自動套用）──
  const [teamFees, setTeamFees] = useState({ fullYearFee: 3000, midYearFee: 2000, lateYearFee: 1000, midYearCutoff: '03-15', lateYearCutoff: '09-15', jerseyDiscount: 300 });
  const [teamFeesDirty, setTeamFeesDirty] = useState(false);
  const loadTeamFees = async () => {
    try {
      const res = await client.get('/settings/team-fees');
      setTeamFees({
        fullYearFee: res.data.fullYearFee ?? 3000,
        midYearFee: res.data.midYearFee ?? 2000,
        lateYearFee: res.data.lateYearFee ?? 1000,
        midYearCutoff: res.data.midYearCutoff || '03-15',
        lateYearCutoff: res.data.lateYearCutoff || '09-15',
        jerseyDiscount: res.data.jerseyDiscount ?? 300,
      });
      setTeamFeesDirty(false);
    } catch (e) {}
  };
  const handleSaveTeamFees = async () => {
    setLoading(true);
    try {
      await client.put('/settings/team-fees', teamFees);
      setTeamFeesDirty(false);
      showMsg('年費設定已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 裝置審核 ───────────────────────────────────────────────────
  const [pendingDevices, setPendingDevices] = useState([]);
  const [deviceActionLoading, setDeviceActionLoading] = useState(null);

  // ⚠️ 由核准/拒絕裝置動作觸發，連續處理多筆待審裝置（核准A→立刻核准B）容易讓兩次載入重疊，
  // 序號防過期回應覆蓋、避免已核准/拒絕的裝置看起來又跑回待審清單。
  const pendingDevicesSeqRef = useRef(0);
  const loadPendingDevices = async () => {
    const seq = ++pendingDevicesSeqRef.current;
    try {
      const res = await client.get('/auth/device/pending');
      if (seq !== pendingDevicesSeqRef.current) return;
      setPendingDevices(res.data.devices || []);
    } catch (e) {}
  };

  const handleApproveDevice = async (id) => {
    setDeviceActionLoading(id);
    try {
      await client.post(`/auth/device/pending/${id}/approve`);
      showMsg('已核准此裝置');
      await loadPendingDevices();
    } catch (err) { showMsg(err.response?.data?.message || '核准失敗', 'err'); }
    finally { setDeviceActionLoading(null); }
  };

  const handleRejectDevice = async (id) => {
    setDeviceActionLoading(id);
    try {
      await client.post(`/auth/device/pending/${id}/reject`);
      showMsg('已拒絕此裝置');
      await loadPendingDevices();
    } catch (err) { showMsg(err.response?.data?.message || '拒絕失敗', 'err'); }
    finally { setDeviceActionLoading(null); }
  };

  // 已核准（信任）裝置
  const [trustedDevices, setTrustedDevices] = useState([]);
  // ⚠️ 由分頁切換與移除裝置動作觸發，序號防過期回應覆蓋。
  const trustedDevicesSeqRef = useRef(0);
  const loadTrustedDevices = async () => {
    const seq = ++trustedDevicesSeqRef.current;
    try {
      const res = await client.get('/auth/device/trusted');
      if (seq !== trustedDevicesSeqRef.current) return;
      setTrustedDevices(res.data.devices || []);
    } catch (e) {}
  };
  const handleRemoveTrusted = async (d) => {
    if (!window.confirm(`確定移除「${d.accountName}」的這台信任裝置？該裝置下次登入需重新驗證（Email 驗證碼或管理員核准）。`)) return;
    setDeviceActionLoading(d.id);
    try {
      await client.delete(`/auth/device/trusted/${d.id}`);
      showMsg('已移除信任裝置');
      await loadTrustedDevices();
    } catch (err) { showMsg(err.response?.data?.message || '移除失敗', 'err'); }
    finally { setDeviceActionLoading(null); }
  };
  const deviceUA = (label) => {
    if (!label) return '（未記錄裝置資訊）';
    if (/iPad/.test(label)) return 'iPad';
    if (/iPhone/.test(label)) return 'iPhone';
    if (/Android/.test(label)) return 'Android';
    if (/Macintosh/.test(label)) return 'Mac' + (/Chrome/.test(label) ? ' · Chrome' : /Safari/.test(label) ? ' · Safari' : '');
    if (/Windows/.test(label)) return 'Windows' + (/Edg/.test(label) ? ' · Edge' : /Chrome/.test(label) ? ' · Chrome' : '');
    return label.slice(0, 40);
  };
  const tsDay = (v) => v?._seconds ? new Date(v._seconds * 1000).toLocaleDateString('zh-TW') : '—';

  // ─── 共用 ────────────────────────────────────────────────────────
  const handleAddGym = async () => {
    if (!newGymId.trim() || !newGymName.trim()) { setGymMsg('請填寫場館 ID 和名稱'); return; }
    setGymSaving(true);
    try {
      await client.post('/gyms', { id: newGymId.trim(), name: newGymName.trim(), address: newGymAddress.trim() });
      setGymMsg('場館已新增'); setShowAddGym(false); setNewGymId(''); setNewGymName(''); setNewGymAddress('');
      const r = await getAllGyms(); setGyms(r.data.gyms || []);
    } catch(e) { setGymMsg(e.response?.data?.message || '新增失敗'); }
    finally { setGymSaving(false); }
  };

  const handleToggleGym = (gym) => {
    const newStatus = gym.status === 'active' ? 'suspended' : 'active';
    setConfirmGym({ gym, newStatus });
  };

  const doToggleGym = async () => {
    if (!confirmGym) return;
    const { gym, newStatus } = confirmGym;
    setConfirmGym(null);
    try {
      await client.put(`/gyms/${gym.id}`, { status: newStatus });
      const r = await getAllGyms(); setGyms(r.data.gyms || []);
      setGymMsg(`已${newStatus==='suspended'?'暫停':'恢復'}「${gym.name}」`);
    } catch(e) { setGymMsg('操作失敗'); }
  };

  const showMsg = (text, type='ok') => {
    setMsg({ text, type });
    setTimeout(() => setMsg(''), 3000);
  };

  useEffect(() => {
    loadEntryTypes();
    loadWaiver();
    loadShoeRental();
    loadFallTest();
    loadTeamIntro();
    if (isAdmin) { loadPendingDevices(); loadTrustedDevices(); loadTransition(); }
  }, []);

  // ─── 墜落測驗設定 ───────────────────────────────────────────────
  const [fallTest, setFallTest] = useState({
    requiredCheckins: 2,
    validYears: 1,
    youtubeUrl: '',
    watchPercentRequired: 90,
    contentZh: '',
    contentEn: '',
    contentJa: '',
  });

  const loadFallTest = async () => {
    try {
      const res = await client.get('/fall-tests/settings');
      setFallTest(res.data);
    } catch (e) {}
  };

  const handleSaveFallTest = async () => {
    setLoading(true);
    try {
      await client.put('/fall-tests/settings', fallTest);
      showMsg('墜落測驗設定已儲存');
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  // ─── 攀岩隊介紹（會員端「隊伍介紹」頁，2026-11-25）───────────────────────
  const TEAM_INTRO_DEFAULT = '一起約爬、週期性訓練、讀書會、比賽、約吃宵夜或唱歌……RedFlash 開放接受各種攀岩及其他交流，讓夥伴感受大家庭的溫暖，帶領大家一起精進！';
  const TEAM_BENEFITS_DEFAULT = ['加入山協團體會員，可報名全國賽事（每年2月、9月更新）','每週一次團練','定期肢體評估（預計3月、8月各一次）','館內九折優惠（門票、季票、課程及百元以上商品）','優先報名紅石主辦比賽與講座','優惠參加戶外攀岩及隊內模擬賽','特約復健科診所優惠','優惠運動按摩','免費使用 InBody 體組成測量'];
  const [teamIntro, setTeamIntro] = useState({ intro: { zh:'', en:'', ja:'' }, benefits: { zh:'', en:'', ja:'' } }); // benefits 在畫面上用「一行一條」的文字
  const [teamIntroDirty, setTeamIntroDirty] = useState(false);
  const loadTeamIntro = async () => {
    try {
      const res = await client.get('/team/intro');
      const d = res.data || {};
      const j = (arr) => (Array.isArray(arr) ? arr : []).join('\n');
      setTeamIntro({ intro: { zh: d.intro?.zh || '', en: d.intro?.en || '', ja: d.intro?.ja || '' }, benefits: { zh: j(d.benefits?.zh), en: j(d.benefits?.en), ja: j(d.benefits?.ja) } });
      setTeamIntroDirty(false);
    } catch (e) {}
  };
  const handleSaveTeamIntro = async () => {
    setLoading(true);
    try {
      const lines = (txt) => String(txt || '').split('\n').map(x => x.trim()).filter(Boolean);
      await client.put('/team/intro', {
        intro: teamIntro.intro,
        benefits: { zh: lines(teamIntro.benefits.zh), en: lines(teamIntro.benefits.en), ja: lines(teamIntro.benefits.ja) },
      });
      showMsg('攀岩隊介紹已儲存');
      setTeamIntroDirty(false);
    } catch (err) { showMsg(err.response?.data?.message || '儲存失敗', 'err'); }
    finally { setLoading(false); }
  };

  const s = {
    page: { padding:20, background:'#F7F3F3', minHeight:'100vh' },
    card: { background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', overflow:'hidden', marginBottom:16 },
    cardHead: { padding:'12px 16px', borderBottom:'0.5px solid #E8D5D5', fontWeight:600, fontSize:13, display:'flex', justifyContent:'space-between', alignItems:'center' },
    row: { padding:'14px 16px', borderBottom:'0.5px solid #F5EFEF', display:'flex', justifyContent:'space-between', alignItems:'center' },
    tab: (active) => ({ padding:'7px 18px', borderRadius:20, border:'0.5px solid #E8D5D5', background: active?'#8B1A1A':'#fff', color: active?'#fff':'#444', fontSize:13, cursor:'pointer', fontWeight: active?500:400 }),
    btn: { height:32, padding:'0 14px', borderRadius:8, background:'#fff', border:'0.5px solid #8B1A1A', color:'#8B1A1A', fontSize:12, cursor:'pointer' },
    btnPrimary: { height:36, padding:'0 18px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer', fontWeight:500 },
    input: { width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, background:'#FBF5F5', outline:'none', color:'#1a1a1a', boxSizing:'border-box' },
    label: { fontSize:11, color:'#666', display:'block', marginBottom:4 },
  };

  return (
    <div style={s.page}>
      {msg && (
        <div style={{ background: msg.type==='ok'?'#E6F4EB':'#FCEBEB', borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:13, color: msg.type==='ok'?'#2D7D46':'#A32D2D' }}>
          {msg.text}
        </div>
      )}

      <div style={{ fontSize:15, fontWeight:600, marginBottom:16 }}>系統設定</div>

      {/* Tab 選單 - 分組格狀 */}
      <div style={{ display:'flex', flexDirection:'column', gap:12, marginBottom:20 }}>
        {TAB_GROUPS.map(group => {
          const visible = group.items.filter(t =>
            (!t.superAdminOnly || isSuperAdmin) && (!t.adminOnly || isAdmin) && (!t.ownGymAnnounce || canOwnGymAnnounce) && (!t.managerOnly || isManagerPlus) && (!t.managerOrStation || canManageInvoiceNumbers)
          );
          if (!visible.length) return null;
          return (
            <div key={group.group}>
              <div style={{ fontSize:10, fontWeight:700, color:'#999', letterSpacing:1, textTransform:'uppercase', marginBottom:6, textAlign:'left' }}>{group.group}</div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(120px, 1fr))', gap:6 }}>
                {visible.map(t => {
                  const active = activeTab === t.key;
                  return (
                    <button key={t.key} onClick={() => setActiveTab(t.key)}
                      style={{ display:'flex', alignItems:'center', gap:8, padding:'10px 12px', borderRadius:10, border:`1.5px solid ${active?'#8B1A1A':'#EDE5E5'}`, background:active?'#8B1A1A':'#fff', color:active?'#fff':'#444', fontSize:12, fontWeight:active?600:400, cursor:'pointer', textAlign:'left', transition:'all .15s' }}>
                      <span style={{ fontSize:16, lineHeight:1 }}>{t.icon}</span>
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── 入場類型 ── */}
      {activeTab === 'entryTypes' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>入場類型設定</span>
            <div style={{ display:'flex', gap:8, flex:1, marginLeft:16 }}>
              <button style={{ ...s.btn, flex:1, height:44, fontSize:14, fontWeight:500, borderRadius:10 }} onClick={addEntryType}>+ 新增</button>
              {isAdmin && <SaveButton onSave={handleSaveEntryTypes} isDirty={entryDirty} label='儲存入場類型' style={{ flex:1 }} />}
            </div>
          </div>
          <div style={{ padding:16 }}>
            {/* 標題列 */}
            <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr 60px 32px', gap:8, marginBottom:8 }}>
              <span style={{ fontSize:11, color:'#999' }}>名稱</span>
              <span style={{ fontSize:11, color:'#999' }}>價格（NT$）</span>
              <span style={{ fontSize:11, color:'#999' }}>啟用</span>
              <span></span>
            </div>
            {entryTypes.map((t, i) => (
              <div key={t.id} style={{ border:'0.5px solid #F0EDED', borderRadius:8, padding:10, marginBottom:8 }}>
                <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr 60px 32px', gap:8, alignItems:'center', marginBottom: isAdmin ? 8 : 0 }}>
                  <input style={s.input} value={t.name} placeholder="類型名稱"
                    onChange={e => updateEntryType(i, 'name', e.target.value)} disabled={!isAdmin} />
                  <input style={s.input} type="number" value={t.price} min="0"
                    onChange={e => updateEntryType(i, 'price', Number(e.target.value))} disabled={!isAdmin} />
                  <label style={{ display:'flex', alignItems:'center', gap:4, fontSize:13 }}>
                    <input type="checkbox" checked={t.active}
                      onChange={e => updateEntryType(i, 'active', e.target.checked)} disabled={!isAdmin} />
                    啟用
                  </label>
                  {isAdmin && (
                    <button onClick={() => removeEntryType(i)}
                      style={{ width:28, height:28, borderRadius:6, border:'0.5px solid #E8D5D5', background:'#fff', color:'#A32D2D', cursor:'pointer', fontSize:14 }}>
                      ✕
                    </button>
                  )}
                </div>
                <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                  <span style={{ fontSize:11, color:'#999' }}>適用身份：</span>
                  {[{key:'general',label:'一般成人'},{key:'child',label:'兒童'},{key:'student',label:'學生'},{key:'course_member',label:'課程學員（不限身份）'}].map(mt => {
                    const checked = (t.memberTypes || []).includes(mt.key);
                    return (
                      <label key={mt.key} style={{ display:'flex', alignItems:'center', gap:4, fontSize:12, color:'#666', cursor: isAdmin ? 'pointer' : 'default' }}>
                        <input type="checkbox" checked={checked} disabled={!isAdmin}
                          onChange={e => {
                            const cur = t.memberTypes || [];
                            const next = e.target.checked ? [...cur, mt.key] : cur.filter(k => k !== mt.key);
                            updateEntryType(i, 'memberTypes', next);
                          }} />
                        {mt.label}
                      </label>
                    );
                  })}
                  {(!t.memberTypes || t.memberTypes.length === 0) && (
                    <span style={{ fontSize:11, color:'#B5762B' }}>（未勾選＝不限身份皆顯示）</span>
                  )}
                </div>
              </div>
            ))}
            {!entryTypes.length && (
              <div style={{ textAlign:'center', padding:'20px 0', color:'#999', fontSize:13 }}>尚無入場類型，點「新增」加入</div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'invoicePrinting' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🖨️ 發票列印（P3）</span>
            <SaveButton onSave={handleSaveInvoicePrinting} isDirty={invoicePrintingDirty} label='儲存' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              開啟後，此館 <strong>POS(銷售) / 入場 / 課程 / 比賽報名 / 器材租借</strong> 五個流程會<strong>同時</strong>切換成真實發票機列印，原本各流程的手動記帳「開立發票」按鈕會自動不再顯示（不會有兩個地方可以開發票）。<strong style={{ color:'#8B1A1A' }}>開啟前請先確認本機列印代理（local-print-agent）已在此館櫃檯電腦正式運作、發票號碼已於「發票號碼管理」設定妥當</strong>——這是會實際消耗真實發票號碼、要求印表機正常運作的正式開關，不是單純顯示設定。
            </div>
            <div style={{ display:'flex', gap:8, marginBottom:16 }}>
              {gyms.filter(g => g.name).map(g => (
                <button key={g.id} onClick={() => { setInvoicePrintingGym(g.id); loadInvoicePrinting(g.id); }}
                  style={{ flex:1, height:36, borderRadius:8,
                    border: invoicePrintingGym === g.id ? '1.5px solid #8B1A1A' : '0.5px solid #E8D5D5',
                    background: invoicePrintingGym === g.id ? '#FBF5F5' : '#fff',
                    color: invoicePrintingGym === g.id ? '#8B1A1A' : '#666',
                    fontSize:13, fontWeight: invoicePrintingGym === g.id ? 600 : 400, cursor:'pointer' }}>
                  {g.name}
                </button>
              ))}
            </div>
            <label onClick={() => { setInvoicePrinting(p => ({ ...p, enabled: !p.enabled })); setInvoicePrintingDirty(true); }}
              style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:12, cursor:'pointer' }}>
              <span style={{ fontSize:14, fontWeight:600 }}>此館啟用真實發票列印</span>
              <span style={{ width:44, height:26, borderRadius:13, background: invoicePrinting.enabled ? '#2D7D46' : '#ccc', position:'relative', transition:'.2s', flexShrink:0 }}>
                <span style={{ position:'absolute', top:3, left: invoicePrinting.enabled ? 21 : 3, width:20, height:20, borderRadius:10, background:'#fff', transition:'.2s' }} />
              </span>
            </label>
            {invoicePrintingDirty && invoicePrinting.enabled && (
              <div style={{ fontSize:12, color:'#A66A00', background:'#FFF8E6', border:'0.5px solid #EAD3A0', borderRadius:8, padding:10, marginBottom:12 }}>
                ⚠️ 儲存後此館五個流程將立即改用真實列印，手動記帳按鈕會消失。請先確認本機列印代理已就緒再儲存。
              </div>
            )}
            {invoicePrinting.changedAt && (
              <div style={{ fontSize:11, color:'#999' }}>
                上次變更：{invoicePrinting.changedAt._seconds ? new Date(invoicePrinting.changedAt._seconds * 1000).toLocaleString('zh-TW') : ''}
                {invoicePrinting.changedBy ? `（${invoicePrinting.changedBy}）` : ''}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'invoiceNumbers' && canManageInvoiceNumbers && (
        <div style={s.card}>
          <div style={s.cardHead}><span>🔢 發票號碼管理</span></div>
          <div style={{ padding:16 }}>
            {isSuperAdmin ? (
              <div style={{ display:'flex', gap:8, marginBottom:16 }}>
                {gyms.filter(g => g.name).map(g => (
                  <button key={g.id} onClick={() => { setInvNumGym(g.id); loadInvState(g.id); loadTodayInvoices(g.id); setInvDupWarning(null); setVoidLookupResult(null); }}
                    style={{ flex:1, height:36, borderRadius:8,
                      border: invNumGym === g.id ? '1.5px solid #8B1A1A' : '0.5px solid #E8D5D5',
                      background: invNumGym === g.id ? '#FBF5F5' : '#fff',
                      color: invNumGym === g.id ? '#8B1A1A' : '#666',
                      fontSize:13, fontWeight: invNumGym === g.id ? 600 : 400, cursor:'pointer' }}>
                    {g.name}
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ fontSize:12, color:'#999', marginBottom:16 }}>
                本館：{gyms.find(g => g.id === ownGymId)?.name || ownGymId || '（未知）'}（限操作本館，不可切換）
              </div>
            )}

            {/* 紙捲即將用完／已用完醒目警語 */}
            {invState && invState.rollDepleted && (
              <div style={{ background:'#A32D2D', color:'#fff', borderRadius:10, padding:14, marginBottom:16, fontSize:14, fontWeight:700 }}>
                🚨 這捲發票紙已用完！請立即更換新捲，並在下方「換捲重設」輸入新捲起始號後才能繼續開票。
              </div>
            )}
            {invState && !invState.rollDepleted && invState.rollLow && (
              <div style={{ background:'#FCEBD6', color:'#A66A00', border:'1.5px solid #E8A73C', borderRadius:10, padding:14, marginBottom:16, fontSize:14, fontWeight:700 }}>
                ⚠️ 發票紙捲即將用完！剩餘 {invState.remaining} 張，請盡快準備下一捲。
              </div>
            )}

            {/* 目前狀態 */}
            <div style={{ background:'#FBF5F5', borderRadius:8, padding:14, marginBottom:20 }}>
              <div style={{ fontSize:12, color:'#666', marginBottom:6 }}>目前狀態</div>
              {invStateLoading ? (
                <div style={{ fontSize:13, color:'#999' }}>載入中...</div>
              ) : invState ? (
                <>
                  <div style={{ fontSize:20, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>
                    {invState.track}{invState.currentNumber}
                  </div>
                  <div style={{ fontSize:11, color:'#999', marginTop:4 }}>下一張將配發此號碼（本捲起始 {invState.track}{invState.rollStart}）</div>
                  {invState.remaining != null && (
                    <div style={{ fontSize:12, color: invState.rollDepleted ? '#A32D2D' : (invState.rollLow ? '#A66A00' : '#666'), marginTop:6, fontWeight: (invState.rollDepleted || invState.rollLow) ? 700 : 400 }}>
                      本捲剩餘 {Math.max(invState.remaining, 0)} 張（共 {Number(invState.rollEndNumber) - Number(invState.rollStart) + 1} 張，至 {invState.track}{invState.rollEndNumber}）
                    </div>
                  )}
                  {invState.lastChange && (
                    <div style={{ fontSize:11, color:'#999', marginTop:8, borderTop:'0.5px solid #E8D5D5', paddingTop:8, lineHeight:1.7 }}>
                      上次變更：{invState.lastChange.at?._seconds ? new Date(invState.lastChange.at._seconds * 1000).toLocaleString('zh-TW') : ''}
                      {invState.lastChange.byName ? `（${invState.lastChange.byName}）` : ''}
                      {invState.lastChange.reason ? `・原因：${invState.lastChange.reason}` : ''}
                      {invState.lastChange.from && (
                        <div>由 {invState.lastChange.from.track}{invState.lastChange.from.number} 改為 {invState.lastChange.to.track}{invState.lastChange.to.number}</div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize:13, color:'#A66A00' }}>此館尚未設定發票號碼</div>
              )}
            </div>

            {/* 換捲重設／校正 */}
            <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}>換捲重設／號碼校正</div>
            <div style={{ display:'flex', gap:8, marginBottom:10 }}>
              <div style={{ flex:1 }}>
                <label style={s.label}>字軌（2碼英文）</label>
                <input value={invTrackInput} maxLength={2}
                  onChange={e => setInvTrackInput(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
                  style={s.input} placeholder="如 AB" />
              </div>
              <div style={{ flex:2 }}>
                <label style={s.label}>起始號碼（8碼數字）</label>
                <input value={invStartNumInput} maxLength={8}
                  onChange={e => setInvStartNumInput(e.target.value.replace(/\D/g, ''))}
                  style={s.input} placeholder="如 00000001" />
              </div>
            </div>
            {invRollEndPreview && (
              <div style={{ marginBottom:10, fontSize:12, color:'#666', background:'#FBF5F5', borderRadius:6, padding:'8px 10px' }}>
                這捲會印到 {invTrackInput.trim().toUpperCase() || '__'}{invRollEndPreview} 結束（依財政部固定編號規律直接算出，不需另外輸入張數）——剩最後 5 張時會自動提醒，印完自動鎖住須換捲重設。
              </div>
            )}
            <div style={{ marginBottom:10 }}>
              <label style={s.label}>原因（選填）</label>
              <input value={invReasonInput} onChange={e => setInvReasonInput(e.target.value)} style={s.input} placeholder="如：換新捲、中途號碼校正" />
            </div>
            {invDupWarning && (
              <div style={{ fontSize:12, color:'#A32D2D', background:'#FCEBEB', border:'0.5px solid #F5C6C6', borderRadius:8, padding:10, marginBottom:10 }}>
                ⚠️ {invDupWarning.message}
                <button onClick={() => handleSetInvState(true)}
                  style={{ display:'block', marginTop:8, height:32, padding:'0 12px', borderRadius:6, background:'#A32D2D', color:'#fff', border:'none', fontSize:12, cursor:'pointer' }}>
                  確定要強制覆寫
                </button>
              </div>
            )}
            <button onClick={() => handleSetInvState(false)} disabled={!invTrackInput.trim() || !invStartNumInput.trim()}
              style={{ width:'100%', height:40, borderRadius:9, marginBottom:24,
                background: (!invTrackInput.trim() || !invStartNumInput.trim()) ? '#ccc' : '#8B1A1A', color:'#fff', border:'none', fontSize:13, fontWeight:500,
                cursor: (!invTrackInput.trim() || !invStartNumInput.trim()) ? 'not-allowed' : 'pointer' }}>
              設定
            </button>

            {/* 手動開立無來源發票 */}
            <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:16, marginBottom:20 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}>手動開立發票（無來源）</div>
              <div style={{ fontSize:11, color:'#999', marginBottom:10, lineHeight:1.6 }}>
                供不屬於 POS／入場／課程／比賽／租借任何一種既有流程的臨時交易開立發票。
              </div>
              <div style={{ display:'flex', gap:8, marginBottom: adhocPayGroup === 'other' ? 8 : 10 }}>
                {[{ k:'cash', l:'現金' }, { k:'other', l:'其他（不開錢櫃）' }].map(p => (
                  <button key={p.k} onClick={() => { setAdhocPayGroup(p.k); setAdhocPayMethod(p.k === 'cash' ? 'cash' : null); }}
                    style={{ flex:1, height:34, borderRadius:8,
                      border: adhocPayGroup === p.k ? '1.5px solid #8B1A1A' : '0.5px solid #E8D5D5',
                      background: adhocPayGroup === p.k ? '#FBF5F5' : '#fff',
                      color: adhocPayGroup === p.k ? '#8B1A1A' : '#666', fontSize:12, cursor:'pointer' }}>
                    {p.l}
                  </button>
                ))}
              </div>
              {/* 選「其他」要再指定具體是哪一種電子支付，結帳的線上支付合計（LinePay/街口/台灣Pay/轉帳）
                  才能正確涵蓋這筆——否則會被結帳當成現金誤算（見上方 state 註解）。 */}
              {adhocPayGroup === 'other' && (
                <div style={{ display:'flex', gap:6, marginBottom:10, flexWrap:'wrap' }}>
                  {ADHOC_ELECTRONIC_METHODS.map(p => (
                    <button key={p.key} onClick={() => setAdhocPayMethod(p.key)}
                      style={{ flex:'1 0 auto', minWidth:76, height:32, borderRadius:8,
                        border: adhocPayMethod === p.key ? '1.5px solid #185FA5' : '0.5px solid #E8D5D5',
                        background: adhocPayMethod === p.key ? '#EAF2FA' : '#fff',
                        color: adhocPayMethod === p.key ? '#185FA5' : '#666', fontSize:11, cursor:'pointer' }}>
                      {p.icon} {p.label}
                    </button>
                  ))}
                </div>
              )}
              <button onClick={() => setShowAdhocInvoice(true)} disabled={!adhocPayMethod}
                style={{ width:'100%', height:40, borderRadius:9,
                  background: adhocPayMethod ? '#854F0B' : '#ccc', color:'#fff', border:'none', fontSize:13, fontWeight:500,
                  cursor: adhocPayMethod ? 'pointer' : 'not-allowed' }}>
                🧾 開立發票{!adhocPayMethod ? '（請先選擇付款方式）' : ''}
              </button>
            </div>

            {/* 依發票號碼查詢／作廢 */}
            <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:16 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}>依發票號碼查詢／作廢</div>
              <div style={{ fontSize:11, color:'#999', marginBottom:10, lineHeight:1.6 }}>
                主要供例外/補救情境——日常的退貨/取消已會自動連動作廢，這裡是找不到對應訂單、
                或需要手動處理時的查詢入口。
              </div>
              <div style={{ display:'flex', gap:8, marginBottom:10 }}>
                <input value={voidLookupInput} onChange={e => setVoidLookupInput(e.target.value.toUpperCase())}
                  style={{ ...s.input, flex:1 }} placeholder="輸入發票號碼，如 AB00000123" />
                <button onClick={handleLookupInvoice} disabled={voidLookupBusy || !voidLookupInput.trim()}
                  style={{ height:36, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer', flexShrink:0 }}>
                  {voidLookupBusy ? '查詢中...' : '查詢'}
                </button>
              </div>
              {voidLookupResult === 'not_found' && (
                <div style={{ fontSize:12, color:'#999' }}>查無此發票號碼</div>
              )}
              {voidLookupResult && voidLookupResult !== 'not_found' && (
                <div style={{ background:'#FBF5F5', borderRadius:8, padding:12 }}>
                  <div style={{ fontSize:16, fontWeight:700, color:'#8B1A1A', fontFamily:'monospace' }}>{voidLookupResult.invoiceNo}</div>
                  <div style={{ fontSize:13, marginTop:4 }}>{voidLookupResult.itemName}　NT${voidLookupResult.amount}</div>
                  <div style={{ fontSize:11, color:'#999', marginTop:2 }}>
                    {voidLookupResult.memberName || '（無會員）'}
                    {voidLookupResult.issuedAt?._seconds ? new Date(voidLookupResult.issuedAt._seconds * 1000).toLocaleString('zh-TW') : ''}
                  </div>
                  <div style={{ marginTop:8 }}>
                    {voidLookupResult.status === 'void' ? (
                      <div style={{ fontSize:12, color:'#A32D2D', lineHeight:1.6 }}>
                        ⚠️ 已作廢{voidLookupResult.voidReason ? `（${voidLookupResult.voidReason}）` : ''}
                        {voidLookupResult.voidedByName ? `・經手：${voidLookupResult.voidedByName}` : ''}
                      </div>
                    ) : (
                      <>
                        <input value={voidReasonInput} onChange={e => setVoidReasonInput(e.target.value)}
                          style={{ ...s.input, marginBottom:8 }} placeholder="作廢原因" />
                        <button onClick={handleVoidInvoice} disabled={voidBusy}
                          style={{ width:'100%', height:36, borderRadius:8, background:'#A32D2D', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
                          {voidBusy ? '作廢中...' : '作廢此發票'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 今日發票列表（不用一張一張查，直接看今天印過什麼） */}
            <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:16, marginTop:16 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
                <div style={{ fontSize:13, fontWeight:600 }}>今日發票列表{invTodayList.length > 0 ? `（${invTodayList.length}）` : ''}</div>
                <button onClick={() => loadTodayInvoices(invNumGym)} disabled={invTodayLoading}
                  style={{ fontSize:11, color:'#185FA5', background:'none', border:'none', cursor:'pointer', textDecoration:'underline' }}>
                  {invTodayLoading ? '載入中...' : '重新整理'}
                </button>
              </div>
              {invTodayLoading ? (
                <div style={{ fontSize:13, color:'#999', textAlign:'center', padding:'16px 0' }}>載入中...</div>
              ) : invTodayList.length === 0 ? (
                <div style={{ fontSize:13, color:'#999', textAlign:'center', padding:'16px 0' }}>今日尚無發票紀錄</div>
              ) : (
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {invTodayList.map(inv => {
                    const t = inv.issuedAt?._seconds ? new Date(inv.issuedAt._seconds * 1000) : null;
                    const isVoid = inv.status === 'void';
                    return (
                      <div key={inv.id} style={{ background: isVoid ? '#FCEBEB' : '#FBF5F5', borderRadius:8, padding:'8px 12px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, opacity: isVoid ? 0.85 : 1 }}>
                        <div style={{ minWidth:0 }}>
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <span style={{ fontFamily:'monospace', fontWeight:700, color:'#8B1A1A', fontSize:13 }}>{inv.invoiceNo}</span>
                            {isVoid && <span style={{ fontSize:10, fontWeight:700, color:'#A32D2D', border:'0.5px solid #A32D2D', borderRadius:4, padding:'1px 5px' }}>已作廢</span>}
                            {t && <span style={{ fontSize:11, color:'#999' }}>{t.toLocaleTimeString('zh-TW', { hour:'2-digit', minute:'2-digit' })}</span>}
                          </div>
                          <div style={{ fontSize:12, color:'#666', marginTop:2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                            {inv.itemName}{inv.memberName ? `・${inv.memberName}` : ''}
                          </div>
                        </div>
                        <div style={{ textAlign:'right', flexShrink:0 }}>
                          <div style={{ fontSize:14, fontWeight:600, color: isVoid ? '#A32D2D' : '#1a1a1a', textDecoration: isVoid ? 'line-through' : 'none' }}>
                            NT${(inv.amount || 0).toLocaleString()}
                          </div>
                          {inv.paymentMethod && (
                            <div style={{ fontSize:11, color:'#8B1A1A', marginTop:2 }}>
                              {PM_LABEL[inv.paymentMethod] || inv.paymentMethod}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 歷史發票號碼詳細資料下載（僅管理員；任意區間逐筆明細，供稽核/對帳） */}
            {isManagerPlus && (
              <div style={{ borderTop:'0.5px solid #E8D5D5', paddingTop:16, marginTop:16 }}>
                <div style={{ fontSize:13, fontWeight:600, marginBottom:10 }}>歷史發票號碼詳細資料下載</div>
                <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                  <input type="date" value={invDlFrom} onChange={e => setInvDlFrom(e.target.value)}
                    style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12 }} />
                  <span style={{ fontSize:12, color:'#999' }}>～</span>
                  <input type="date" value={invDlTo} onChange={e => setInvDlTo(e.target.value)}
                    style={{ height:34, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 8px', fontSize:12 }} />
                  <button onClick={downloadInvoiceHistory} disabled={invDlBusy}
                    style={{ height:34, padding:'0 14px', borderRadius:8, border:'none', background:'#8B1A1A', color:'#fff', fontSize:12, fontWeight:600, cursor:'pointer' }}>
                    {invDlBusy ? '產生中...' : '⬇ 下載明細（XLSX）'}
                  </button>
                </div>
                <div style={{ fontSize:11, color:'#999', marginTop:6 }}>逐筆列出區間內全部發票（含已作廢），權限僅系統管理員／館別管理員可下載。</div>
              </div>
            )}
          </div>

          {showAdhocInvoice && (
            <RealPrintPanel gymId={invNumGym} paymentMethod={adhocPayMethod}
              title="手動開立發票（無來源）" defaultItemName="費用" defaultAmount={0}
              onClose={() => { setShowAdhocInvoice(false); loadTodayInvoices(invNumGym); }} />
          )}
        </div>
      )}

      {/* ── Waiver 內容 ── */}
      {/* ── 岩鞋及粉袋租借 ── */}
      {activeTab === 'transition' && isAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🔄 系統轉換期設定</span>
            <button onClick={handleSaveTransition} disabled={loading}
              style={{ height:32, padding:'0 16px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>儲存</button>
          </div>
          <div style={{ padding:16, display:'flex', flexDirection:'column', gap:18, textAlign:'left' }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6 }}>新舊系統轉換期間的暫時選項，轉換完成後可關閉／移除。</div>
            <label style={{ display:'flex', gap:10, alignItems:'flex-start', fontSize:14, cursor:'pointer' }}>
              <input type="checkbox" checked={!!transition.settlementManualInput}
                onChange={e => setTransition(p => ({...p, settlementManualInput: e.target.checked}))}
                style={{ width:16, height:16, marginTop:2 }} />
              <span>
                <div style={{ fontWeight:600 }}>結帳：收入手動輸入與系統值並列</div>
                <div style={{ fontSize:12, color:'#888', marginTop:2 }}>結帳頁每個收入項（入場/租借/商品/課程/定期票）多一欄手動輸入；系統值與手動值都會存檔。</div>
              </span>
            </label>
            <label style={{ display:'flex', gap:10, alignItems:'flex-start', fontSize:14, cursor:'pointer' }}>
              <input type="checkbox" checked={!!transition.settlementPaymentManualInput}
                onChange={e => setTransition(p => ({...p, settlementPaymentManualInput: e.target.checked}))}
                style={{ width:16, height:16, marginTop:2 }} />
              <span>
                <div style={{ fontWeight:600 }}>結帳：付款方式手動輸入與系統值並列</div>
                <div style={{ fontSize:12, color:'#888', marginTop:2 }}>結帳頁 LinePay／街口／台灣Pay／轉帳多一欄手動輸入。2026-08-15 拆分自上方選項並預設關閉——付款方式相關的計算已修過幾個 bug，確認可信後改為一律以系統值為準。</div>
              </span>
            </label>
            <label style={{ display:'flex', gap:10, alignItems:'flex-start', fontSize:14, cursor:'pointer' }}>
              <input type="checkbox" checked={!!transition.checkinAlreadyPaid}
                onChange={e => setTransition(p => ({...p, checkinAlreadyPaid: e.target.checked}))}
                style={{ width:16, height:16, marginTop:2 }} />
              <span>
                <div style={{ fontWeight:600 }}>入場：電話搜尋顯示「已付費」放行</div>
                <div style={{ fontSize:12, color:'#888', marginTop:2 }}>會員於舊系統已付「入場費」者，員工電話搜尋後可直接放行入場（入場費記 NT$0）。若加購岩鞋／粉袋仍另收費。仍須完成 Waiver／墜測。</div>
              </span>
            </label>
            <label style={{ display:'flex', gap:10, alignItems:'flex-start', fontSize:14, cursor:'pointer' }}>
              <input type="checkbox" checked={!!transition.checkinLegacyDiscountCard}
                onChange={e => setTransition(p => ({...p, checkinLegacyDiscountCard: e.target.checked}))}
                style={{ width:16, height:16, marginTop:2 }} />
              <span>
                <div style={{ fontWeight:600 }}>入場：電話搜尋可用「舊折扣卡 8 折」</div>
                <div style={{ fontSize:12, color:'#888', marginTop:2 }}>持實體舊折扣卡、未轉入新優惠卡者，員工電話搜尋入場可手動套 8 折（有效隊員再疊 9 折）。轉換完成後關閉。</div>
              </span>
            </label>
          </div>
        </div>
      )}

      {activeTab === 'shoeRental' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>租借設定</span>
            {isAdmin && <SaveButton onSave={handleSaveShoeRental} isDirty={shoeDirty} label='儲存租借費率' fullWidth />}
          </div>
          <div style={{ padding:16 }}>
            {/* 岩鞋 */}
            <div style={{ marginBottom:24 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, fontWeight:600, color:'#444', marginBottom:12 }}><img src="/climbing-shoe.webp" alt="岩鞋" style={{ width:28, height:28, objectFit:"contain" }} /> 岩鞋租借</div>
              <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:12 }}>
                <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:14 }}>
                  <input type="checkbox" checked={shoeRental.active}
                    onChange={e => setShoeRental(p => ({...p, active: e.target.checked}))}
                    disabled={!isAdmin} style={{ width:16, height:16 }} />
                  啟用岩鞋租借
                </label>
              </div>
              <div style={{ maxWidth:240 }}>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>租借費用（NT$）</label>
                <input type="number" value={shoeRental.price} min="0"
                  onChange={e => setShoeRental(p => ({...p, price: Number(e.target.value)}))}
                  disabled={!isAdmin}
                  style={{ ...s.input, width:'100%' }} />
              </div>
            </div>
            {/* 粉袋 */}
            <div style={{ borderTop:'0.5px solid #F0E8E8', paddingTop:20 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, fontWeight:600, color:'#444', marginBottom:12 }}><img src="/chalk-bag.webp" alt="粉袋" style={{ width:28, height:28, objectFit:"contain", borderRadius:4 }} /> 粉袋租借</div>
              <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:12 }}>
                <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:14 }}>
                  <input type="checkbox" checked={chalkRental.active}
                    onChange={e => setChalkRental(p => ({...p, active: e.target.checked}))}
                    disabled={!isAdmin} style={{ width:16, height:16 }} />
                  啟用粉袋租借
                </label>
              </div>
              <div style={{ maxWidth:240 }}>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>租借費用（NT$）</label>
                <input type="number" value={chalkRental.price} min="0"
                  onChange={e => setChalkRental(p => ({...p, price: Number(e.target.value)}))}
                  disabled={!isAdmin}
                  style={{ ...s.input, width:'100%' }} />
              </div>
            </div>
            <div style={{ marginTop:16, fontSize:12, color:'#999' }}>
              啟用後，入場時會顯示對應的租借勾選選項。
            </div>
          </div>
        </div>
      )}

      {activeTab === 'bonus' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🎁 紅利使用期限</span>
            <SaveButton onSave={handleSaveBonus} isDirty={bonusDirty} label='儲存紅利期限' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              優惠卡（新／舊）所有次數用完時，原購買者獲得一次免費入場紅利。此設定為紅利自「發出當日」起的有效月數；
              調整後<strong>只影響之後新發出的紅利</strong>，既有紅利不變。
            </div>
            <div style={{ maxWidth:260 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>紅利使用期限（個月）</label>
              <input type="number" value={bonus.validityMonths} min="1" max="60"
                onChange={e => { setBonus({ validityMonths: e.target.value }); setBonusDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>可填 1～60 個月，預設 6 個月。</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'contractTerms' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>📜 合約條款內容（二館共用）</span>
            <SaveButton onSave={handleSaveContractTerms} isDirty={contractTermsDirty} label='儲存合約條款' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:14 }}>
              課程／定期票服務同意書的完整條款內容，二館共用；報名/購票流程請詳閱步驟與完成後寄送的合約 PDF 皆讀取此處內容，改一次兩邊自動同步。
              直接編輯整段條款文字：「空一行」分段、「・」開頭的行會顯示為條列項目、行首「數字. 」（如「1. 服務審閱期」）會自動呈現為段落標題樣式。
            </div>
            <div style={{ fontSize:12, color:'#8B6914', background:'#FFF8E6', border:'0.5px solid #F5D87A', borderRadius:8, padding:'10px 12px', lineHeight:1.7, marginBottom:16 }}>
              條款裡遇到下列「樣板變數」請保留、不要改成固定數字——系統送出合約 PDF 時會自動代入當下正確的金額／費率：<br/>
              ・課程條款：<code>{'{{transferFee}}'}</code> 轉讓費（目前 600 元）／<code>{'{{preStartFeeRate}}'}</code>、<code>{'{{postStartFeeRate}}'}</code> 開課前／開課後退費手續費率——<strong>每門課設定的費率可能不同</strong>，若寫死一個數字，對費率不同的課程會顯示錯誤的百分比。<br/>
              ・定期票條款：<code>{'{{transferFee}}'}</code> 轉讓費／<code>{'{{refundFee}}'}</code> 提前解約手續費（皆目前 600 元，全站統一、非依票種各異）。
            </div>
            <div style={{ display:'flex', gap:8, marginBottom:16 }}>
              {[{ k:'course', l:'課程服務同意書' }, { k:'pass', l:'定期票服務同意書' }].map(o => (
                <button key={o.k} onClick={() => setContractTermsType(o.k)}
                  style={{ height:34, padding:'0 16px', borderRadius:8, border: contractTermsType===o.k ? '1.5px solid #8B1A1A' : '0.5px solid #E8D5D5', background: contractTermsType===o.k ? '#FBF5F5' : '#fff', color: contractTermsType===o.k ? '#8B1A1A' : '#666', fontWeight:600, fontSize:13, cursor:'pointer' }}>
                  {o.l}
                </button>
              ))}
            </div>
            <textarea value={contractTerms[contractTermsType] || ''} onChange={e => updateContractText(contractTermsType, e.target.value)}
              placeholder="整段條款文字（空一行分段，「・」開頭轉條列，行首「數字. 」視為段落標題）"
              style={{ ...s.input, width:'100%', height:'10cm', resize:'vertical', fontFamily:'inherit', color:'#1a1a1a', boxSizing:'border-box', lineHeight:1.7 }} />
          </div>
        </div>
      )}

      {activeTab === 'discountCardValidity' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🎟️ 新購優惠折扣卡使用期限</span>
            <SaveButton onSave={handleSaveDcv} isDirty={dcvDirty} label='儲存優惠卡期限' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              會員<strong>新購買</strong>優惠折扣卡（櫃檯新增或入場購買）的使用期限。<strong>留空或 0＝無限期</strong>。
              調整後<strong>只影響之後售出</strong>的卡，既有已售出的卡不受影響（不追溯）。
              轉入／綁定的優惠卡本就無期限、不受此設定影響。
            </div>
            <div style={{ maxWidth:260 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>使用期限（個月，留空＝無限期）</label>
              <input type="number" value={dcv.validityMonths} min="0" max="60" placeholder="無限期"
                onChange={e => { setDcv({ validityMonths: e.target.value }); setDcvDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>目前：{dcv.validityMonths ? `${dcv.validityMonths} 個月` : '無限期'}。可填 1～60，或留空／0 為無限期。</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'cardTransferLimit' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🔢 卡券移轉單次上限</span>
            <SaveButton onSave={handleSaveCtl} isDirty={ctlDirty} label='儲存移轉上限' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              會員在 App 自行發起<strong>黑卡／優惠卡點數移轉</strong>或<strong>單次入場券批次移轉</strong>給其他會員時，單次最多可移轉的點數／張數。
              超過上限會被拒絕，需分次移轉。
            </div>
            <div style={{ maxWidth:260 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>單次移轉上限（點／張）</label>
              <input type="number" value={ctl.maxCredits} min="1" max="100"
                onChange={e => { setCtl({ maxCredits: e.target.value }); setCtlDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>可填 1～100，預設 10。</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'discountCardPrice' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🎟️ 優惠折扣券售價</span>
            <SaveButton onSave={handleSaveDcPrice} isDirty={dcPriceDirty} label='儲存售價' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              會員「購買優惠折扣券入場」的售價（含本次入場，之後 10 次入場享八折）。有效隊員再 9 折。修改後入場 QR、線上付款與會員 App「收費資訊」頁都會使用新價格（收費資訊頁最多 10 分鐘後更新）。已購買的券不受影響。
            </div>
            <div style={{ maxWidth:260 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>售價（NT$）</label>
              <input type="number" value={dcPrice} min="1" max="100000"
                onChange={e => { setDcPrice(e.target.value); setDcPriceDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>預設 600 元。</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'partnerVendor' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🤝 特約廠商入場優惠</span>
            <SaveButton onSave={handleSavePartnerVendor} isDirty={partnerVendorDirty} label='儲存特約優惠' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              成人單次票（不含學生票）在<strong>無其他折扣</strong>時，入場費定額折抵。與隊員 9 折、舊折扣卡 8 折<strong>互斥</strong>（隊員或折扣卡任一成立即不套用）；兒童票不適用。會員入場 QR 自選是否使用，櫃檯掃碼時提示請會員出示特約廠商證件。
            </div>
            <label onClick={() => { setPartnerVendor(p => ({ ...p, enabled: !p.enabled })); setPartnerVendorDirty(true); }}
              style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:16, cursor:'pointer' }}>
              <span style={{ fontSize:14, fontWeight:600 }}>啟用特約廠商優惠</span>
              <span style={{ width:44, height:26, borderRadius:13, background: partnerVendor.enabled ? '#2D7D46' : '#ccc', position:'relative', transition:'.2s', flexShrink:0 }}>
                <span style={{ position:'absolute', top:3, left: partnerVendor.enabled ? 21 : 3, width:20, height:20, borderRadius:10, background:'#fff', transition:'.2s' }} />
              </span>
            </label>
            <div style={{ maxWidth:260, opacity: partnerVendor.enabled ? 1 : 0.5 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>折扣金額（NT$）</label>
              <input type="number" value={partnerVendor.discount} min="0" max="1000" disabled={!partnerVendor.enabled}
                onChange={e => { setPartnerVendor(p => ({ ...p, discount: e.target.value })); setPartnerVendorDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>可填 0～1000 元，預設 20 元。停用或金額 0 時，會員端不顯示特約選項。</div>
            </div>
            <div style={{ marginTop:22, opacity: partnerVendor.enabled ? 1 : 0.5 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:6, display:'block' }}>特約廠商清單</label>
              <div style={{ fontSize:11, color:'#999', lineHeight:1.6, marginBottom:10 }}>會員勾選特約優惠時，會看到這份清單與說明，選擇自己所屬的廠商並按「我確認」才套用優惠；櫃檯掃碼時會顯示會員選的廠商名稱。清單留空則只顯示一般提醒（不用選廠商）。最多 50 家。</div>
              {(partnerVendor.vendors || []).map((v, i) => (
                <div key={v.id || i} style={{ border:'0.5px solid #E8D5D5', borderRadius:10, padding:10, marginBottom:8 }}>
                  <div style={{ display:'flex', gap:8, marginBottom:6 }}>
                    <input value={v.name || ''} placeholder="廠商名稱（必填）" maxLength={40}
                      onChange={e => { const list = [...partnerVendor.vendors]; list[i] = { ...list[i], name: e.target.value }; setPartnerVendor(p => ({ ...p, vendors: list })); setPartnerVendorDirty(true); }}
                      style={{ ...s.input, flex:1 }} />
                    <button onClick={() => { setPartnerVendor(p => ({ ...p, vendors: p.vendors.filter((_, j) => j !== i) })); setPartnerVendorDirty(true); }}
                      style={{ height:36, padding:'0 12px', borderRadius:8, border:'0.5px solid #C0392B', background:'#fff', color:'#C0392B', fontSize:12, cursor:'pointer' }}>刪除</button>
                  </div>
                  <textarea value={v.description || ''} placeholder="說明（選填：適用對象、需出示的證件等）" maxLength={300} rows={2}
                    onChange={e => { const list = [...partnerVendor.vendors]; list[i] = { ...list[i], description: e.target.value }; setPartnerVendor(p => ({ ...p, vendors: list })); setPartnerVendorDirty(true); }}
                    style={{ ...s.input, width:'100%', height:'auto', padding:'8px 10px', resize:'vertical', fontFamily:'inherit', boxSizing:'border-box' }} />
                </div>
              ))}
              <button onClick={() => { setPartnerVendor(p => ({ ...p, vendors: [...(p.vendors || []), { id: '', name: '', description: '' }] })); setPartnerVendorDirty(true); }}
                disabled={(partnerVendor.vendors || []).length >= 50}
                style={{ height:36, padding:'0 16px', borderRadius:8, border:'0.5px solid #8B1A1A', background:'#fff', color:'#8B1A1A', fontSize:13, cursor:'pointer' }}>＋ 新增特約廠商</button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'partnerGymMember' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🧗 友館隊員入場優惠</span>
            <SaveButton onSave={handleSavePartnerGymMember} isDirty={partnerGymMemberDirty} label='儲存友館隊員優惠' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16 }}>
              友館隊員憑證明入場，僅限<strong>成人單次票，不含學生票</strong>；在<strong>無其他折扣</strong>時打折（預設 9 折，成人 300→270）。<strong>不與其他折扣併用</strong>（隊員 9 折、舊折扣卡 8 折皆互斥）；與特約廠商優惠擇一（友館隊員較優先）；兒童票不適用。會員入場 QR 自選，櫃檯掃碼時提示請會員出示友館隊員證明。
            </div>
            <label onClick={() => { setPartnerGymMember(p => ({ ...p, enabled: !p.enabled })); setPartnerGymMemberDirty(true); }}
              style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:16, cursor:'pointer' }}>
              <span style={{ fontSize:14, fontWeight:600 }}>啟用友館隊員優惠</span>
              <span style={{ width:44, height:26, borderRadius:13, background: partnerGymMember.enabled ? '#2D7D46' : '#ccc', position:'relative', transition:'.2s', flexShrink:0 }}>
                <span style={{ position:'absolute', top:3, left: partnerGymMember.enabled ? 21 : 3, width:20, height:20, borderRadius:10, background:'#fff', transition:'.2s' }} />
              </span>
            </label>
            <div style={{ maxWidth:260, opacity: partnerGymMember.enabled ? 1 : 0.5 }}>
              <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>折扣率（0～1，如 0.9＝九折）</label>
              <input type="number" value={partnerGymMember.rate} min="0.1" max="0.99" step="0.05" disabled={!partnerGymMember.enabled}
                onChange={e => { setPartnerGymMember(p => ({ ...p, rate: e.target.value })); setPartnerGymMemberDirty(true); }}
                style={{ ...s.input, width:'100%' }} />
              <div style={{ fontSize:11, color:'#999', marginTop:6 }}>填 0～1 之間，預設 0.9（九折）。停用時會員端不顯示友館隊員選項。</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'partnerGyms' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🧗 友館折扣清單</span>
            <SaveButton onSave={handleSavePartnerGyms} isDirty={partnerGymsDirty} label='儲存友館清單' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16, textAlign:'left' }}>
              管理與紅石有互惠優惠的友館（如心流、爬森）。名單維護於此，各<strong>比賽／講座</strong>可在其設定中開啟折扣並填折扣率。
              會員報名時可選擇所屬友館先享折扣，<strong>櫃檯依友館提供名單人工核對</strong>後確認；折扣與隊員 9 折<strong>擇優不疊加</strong>。
            </div>
            {partnerGyms.map((g, i) => (
              <div key={i} style={{ display:'flex', gap:8, alignItems:'center', marginBottom:10 }}>
                <input value={g.name} placeholder="友館名稱（如 心流攀岩館）"
                  onChange={e => { const v=[...partnerGyms]; v[i]={ ...v[i], name:e.target.value }; setPartnerGyms(v); setPartnerGymsDirty(true); }}
                  style={{ ...s.input, flex:1 }} />
                <button onClick={() => { setPartnerGyms(partnerGyms.filter((_,j)=>j!==i)); setPartnerGymsDirty(true); }}
                  style={{ height:38, padding:'0 12px', borderRadius:8, border:'0.5px solid #A32D2D', background:'#fff', color:'#A32D2D', fontSize:13, cursor:'pointer', whiteSpace:'nowrap' }}>移除</button>
              </div>
            ))}
            {partnerGyms.length === 0 && <div style={{ fontSize:13, color:'#999', padding:'8px 0' }}>尚無友館，點下方新增。</div>}
            <button onClick={() => { setPartnerGyms([...partnerGyms, { name:'' }]); setPartnerGymsDirty(true); }}
              style={{ marginTop:6, height:38, padding:'0 16px', borderRadius:8, border:'0.5px dashed #8B1A1A', background:'#fff', color:'#8B1A1A', fontSize:13, cursor:'pointer' }}>＋ 新增友館</button>
          </div>
        </div>
      )}

      {activeTab === 'teamFees' && isManagerPlus && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🏔️ 攀岩隊年費設定</span>
            <SaveButton onSave={handleSaveTeamFees} isDirty={teamFeesDirty} label='儲存年費設定' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16, textAlign:'left' }}>
              會員申請加入紅石攀岩隊時，依申請當下日期落在哪個級距<strong>自動套用</strong>對應年費；不拿隊服可再折抵「隊服減免」金額。截止日期請填 <strong>MM-DD</strong> 格式（例：03-15）。
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16, maxWidth:520 }}>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>全年隊費（年初～{teamFees.midYearCutoff} 前加入）</label>
                <input type="number" value={teamFees.fullYearFee} min="0"
                  onChange={e => { setTeamFees(p => ({ ...p, fullYearFee: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>中期截止日（MM-DD）</label>
                <input type="text" value={teamFees.midYearCutoff} placeholder="03-15"
                  onChange={e => { setTeamFees(p => ({ ...p, midYearCutoff: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>中期隊費（{teamFees.midYearCutoff}～{teamFees.lateYearCutoff} 前加入）</label>
                <input type="number" value={teamFees.midYearFee} min="0"
                  onChange={e => { setTeamFees(p => ({ ...p, midYearFee: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>後期截止日（MM-DD）</label>
                <input type="text" value={teamFees.lateYearCutoff} placeholder="09-15"
                  onChange={e => { setTeamFees(p => ({ ...p, lateYearCutoff: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>後期隊費（{teamFees.lateYearCutoff} 後加入）</label>
                <input type="number" value={teamFees.lateYearFee} min="0"
                  onChange={e => { setTeamFees(p => ({ ...p, lateYearFee: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
              <div>
                <label style={{ ...s.label, fontSize:13, marginBottom:8, display:'block' }}>隊服減免（不拿隊服折抵）</label>
                <input type="number" value={teamFees.jerseyDiscount} min="0"
                  onChange={e => { setTeamFees(p => ({ ...p, jerseyDiscount: e.target.value })); setTeamFeesDirty(true); }}
                  style={{ ...s.input, width:'100%' }} />
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'paymentMethods' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>💳 付款方式開關</span>
            <SaveButton onSave={handleSavePayMethods} isDirty={payMethodsDirty} label='儲存付款方式' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16, textAlign:'left' }}>
              控制<strong>全站所有付款頁</strong>（入場、課程、體驗、比賽、租借、定期票、分期、商品銷售…）可選的付款方式。
              關閉的方式各付款頁一律不顯示。LinePay／街口／台灣 Pay 請於金流 API 對接完成後再開放。
            </div>
            {PAY_KEYS.map(pk => (
              <label key={pk.key} onClick={() => { setPayMethods(p => ({ ...p, [pk.key]: !p[pk.key] })); setPayMethodsDirty(true); }}
                style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:10, cursor:'pointer' }}>
                <span style={{ textAlign:'left' }}>
                  <span style={{ fontSize:14, fontWeight:600, display:'block' }}>{pk.label}</span>
                  <span style={{ fontSize:11, color:'#999' }}>{pk.note}</span>
                </span>
                <span style={{ width:44, height:26, borderRadius:13, background: payMethods[pk.key] ? '#2D7D46' : '#ccc', position:'relative', transition:'.2s', flexShrink:0 }}>
                  <span style={{ position:'absolute', top:3, left: payMethods[pk.key] ? 21 : 3, width:20, height:20, borderRadius:10, background:'#fff', transition:'.2s' }} />
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'paymentMethods' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🌐 各流程線上支付</span>
            <SaveButton onSave={handleSaveOnlineFlows} isDirty={onlineFlowsDirty} label='儲存線上支付設定' fullWidth />
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#999', lineHeight:1.6, marginBottom:16, textAlign:'left' }}>
              控制各流程**是否顯示**「線上支付」入口（LinePay/街口/台灣Pay），跟上面「付款方式開關」是不同層——那個決定某個支付商全站存不存在，這裡決定**哪個流程要秀出來讓會員選**。兩者都要開才會真的出現；沒有金鑰的館別即使開了也不會出現。
              商品銷售（POS）不在此列——POS 的行動支付走現場實體收款 QR＋店員目視確認，不經此機制。
            </div>
            {ONLINE_FLOW_KEYS.map(fk => (
              <label key={fk.key} onClick={() => { setOnlineFlows(p => ({ ...p, [fk.key]: !p[fk.key] })); setOnlineFlowsDirty(true); }}
                style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 14px', borderRadius:10, border:'0.5px solid #E8D5D5', marginBottom:10, cursor:'pointer' }}>
                <span style={{ textAlign:'left' }}>
                  <span style={{ fontSize:14, fontWeight:600, display:'block' }}>
                    {fk.label}
                    {fk.status === 'pending' && <span style={{ fontSize:10, fontWeight:500, color:'#854F0B', background:'#FAEEDA', borderRadius:6, padding:'1px 6px', marginLeft:8 }}>前端尚未接，開啟暫無效果</span>}
                  </span>
                  <span style={{ fontSize:11, color:'#999' }}>{fk.note}</span>
                </span>
                <span style={{ width:44, height:26, borderRadius:13, background: onlineFlows[fk.key] ? '#2D7D46' : '#ccc', position:'relative', transition:'.2s', flexShrink:0 }}>
                  <span style={{ position:'absolute', top:3, left: onlineFlows[fk.key] ? 21 : 3, width:20, height:20, borderRadius:10, background:'#fff', transition:'.2s' }} />
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'waiver' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>Waiver 風險說明書內容</span>
            {isAdmin && <SaveButton onSave={handleSaveWaiver} isDirty={waiverDirty} label='儲存 Waiver 內容' fullWidth />}
          </div>
          <div style={{ padding:16 }}>
            <div style={{ marginBottom:16 }}>
              <label style={{ ...s.label, fontSize:13, fontWeight:500, marginBottom:8 }}>中文版</label>
              <textarea value={waiver.zh} rows={14}
                onChange={e => setWaiver(p => ({...p, zh: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:12, fontSize:13, fontFamily:'inherit', background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box' }} />
            </div>
            <div>
              <label style={{ ...s.label, fontSize:13, fontWeight:500, marginBottom:8 }}>英文版</label>
              <textarea value={waiver.en} rows={14}
                onChange={e => setWaiver(p => ({...p, en: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:12, fontSize:13, fontFamily:'inherit', background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box' }} />
            </div>
            <div style={{ marginTop:16 }}>
              <label style={{ ...s.label, fontSize:13, fontWeight:500, marginBottom:8 }}>日文版</label>
              <textarea value={waiver.ja || ''} rows={14}
                onChange={e => setWaiver(p => ({...p, ja: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:12, fontSize:13, fontFamily:'inherit', background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box' }} />
            </div>
          </div>
        </div>
      )}

      {/* 銀行帳號編輯 Modal */}
      {/* ── 墜落測驗 ── */}
      {activeTab === 'fallTest' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>墜落測驗設定</span>
            {isAdmin && <SaveButton onSave={handleSaveFallTest} isDirty={fallTestDirty} label='儲存墜落測驗設定' fullWidth />}
          </div>
          <div style={{ padding:16 }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14 }}>
              <div>
                <label style={{ ...s.label, display:'block', marginBottom:5 }}>有效年數</label>
                <input type="number" min="1" max="5" value={fallTest.validYears}
                  onChange={e => setFallTest(p => ({...p, validYears: Number(e.target.value)}))}
                  disabled={!isAdmin} style={s.input} />
              </div>
              <div>
                <label style={{ ...s.label, display:'block', marginBottom:5 }}>展延所需入場次數</label>
                <input type="number" min="1" max="10" value={fallTest.requiredCheckins}
                  onChange={e => setFallTest(p => ({...p, requiredCheckins: Number(e.target.value)}))}
                  disabled={!isAdmin} style={s.input} />
              </div>
            </div>
            <div style={{ marginBottom:14 }}>
              <label style={{ ...s.label, display:'block', marginBottom:5 }}>YouTube 安全影片連結</label>
              <input value={fallTest.youtubeUrl} placeholder="https://youtube.com/watch?v=..."
                onChange={e => setFallTest(p => ({...p, youtubeUrl: e.target.value}))}
                disabled={!isAdmin} style={{ ...s.input, width:'100%' }} />
            </div>
            <div style={{ marginBottom:14 }}>
              <label style={{ ...s.label, display:'block', marginBottom:5 }}>觀看比例解鎖簽名（%）</label>
              <input type="number" min="50" max="100" value={fallTest.watchPercentRequired}
                onChange={e => setFallTest(p => ({...p, watchPercentRequired: Number(e.target.value)}))}
                disabled={!isAdmin} style={s.input} />
            </div>
            <div style={{ marginBottom:14 }}>
              <label style={{ ...s.label, display:'block', marginBottom:5 }}>同意書內容（中文）</label>
              <textarea value={fallTest.contentZh} rows={6} placeholder="墜落測驗風險說明書（中文）..."
                onChange={e => setFallTest(p => ({...p, contentZh: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box', color:'#1a1a1a' }} />
            </div>
            <div>
              <label style={{ ...s.label, display:'block', marginBottom:5 }}>同意書內容（英文）</label>
              <textarea value={fallTest.contentEn} rows={6} placeholder="Fall Test Risk Disclaimer (English)..."
                onChange={e => setFallTest(p => ({...p, contentEn: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box', color:'#1a1a1a' }} />
            </div>
            <div style={{ marginTop:14 }}>
              <label style={{ ...s.label, display:'block', marginBottom:5 }}>同意書內容（日文）</label>
              <textarea value={fallTest.contentJa || ''} rows={6} placeholder="墜落テスト同意書（日本語）..."
                onChange={e => setFallTest(p => ({...p, contentJa: e.target.value}))}
                disabled={!isAdmin}
                style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box', color:'#1a1a1a' }} />
            </div>
          </div>
        </div>
      )}

      {/* ── 攀岩隊介紹 ── */}
      {activeTab === 'teamIntro' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>攀岩隊介紹（會員端「隊伍介紹」頁）</span>
            {isManagerPlus && <SaveButton onSave={handleSaveTeamIntro} isDirty={teamIntroDirty} label='儲存攀岩隊介紹' fullWidth />}
          </div>
          <div style={{ padding:16 }}>
            <div style={{ fontSize:12, color:'#8a6d3b', background:'#FFF8E6', border:'0.5px solid #F0DDA8', borderRadius:8, padding:'8px 12px', marginBottom:14, lineHeight:1.7 }}>
              欄位<strong>留空＝使用系統預設文字</strong>；只填中文時，英文、日文版會顯示中文（沒填對應語言就不會翻譯）。福利<strong>一行一條</strong>，最多 30 條。年度費用另外在隊員費用設定，不在這裡。
              {isManagerPlus && (
                <div style={{ marginTop:6 }}>
                  <button style={s.btn} onClick={() => { setTeamIntro(p => ({ intro: { ...p.intro, zh: TEAM_INTRO_DEFAULT }, benefits: { ...p.benefits, zh: TEAM_BENEFITS_DEFAULT.join('\n') } })); setTeamIntroDirty(true); }}>帶入目前預設中文（方便修改）</button>
                </div>
              )}
            </div>
            {[['zh','中文'],['en','English'],['ja','日本語']].map(([l, name]) => (
              <div key={l} style={{ marginBottom:18, paddingBottom:14, borderBottom: l==='ja' ? 'none' : '0.5px dashed #E8D5D5' }}>
                <div style={{ fontWeight:700, fontSize:13, marginBottom:8, color:'#8B1A1A' }}>{name}</div>
                <label style={{ ...s.label, display:'block', marginBottom:5 }}>介紹文字（歡迎加入 RedFlash 下方那一段）</label>
                <textarea value={teamIntro.intro[l]} rows={4} maxLength={2000} disabled={!isManagerPlus}
                  onChange={e => { setTeamIntro(p => ({ ...p, intro: { ...p.intro, [l]: e.target.value } })); setTeamIntroDirty(true); }}
                  style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box', fontFamily:'inherit', lineHeight:1.7, marginBottom:10 }} />
                <label style={{ ...s.label, display:'block', marginBottom:5 }}>隊員福利（一行一條）</label>
                <textarea value={teamIntro.benefits[l]} rows={8} disabled={!isManagerPlus}
                  onChange={e => { setTeamIntro(p => ({ ...p, benefits: { ...p.benefits, [l]: e.target.value } })); setTeamIntroDirty(true); }}
                  style={{ width:'100%', borderRadius:8, border:'0.5px solid #E8D5D5', padding:'8px 12px', fontSize:13, background:'#FBF5F5', outline:'none', resize:'vertical', boxSizing:'border-box', fontFamily:'inherit', lineHeight:1.7 }} />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'devices' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>待審核裝置（員工個人帳號 / 館別電腦首次登入）</span>
            <button style={s.btn} onClick={loadPendingDevices}>重新整理</button>
          </div>
          {pendingDevices.length === 0 ? (
            <div style={{ padding:24, textAlign:'center', color:'#999', fontSize:13 }}>目前沒有待審核的裝置</div>
          ) : pendingDevices.map(d => (
            <div key={d.id} style={s.row}>
              <div>
                <div style={{ fontWeight:600, fontSize:13 }}>
                  {d.accountName || d.accountId} <span style={{ fontSize:11, color:'#999', fontWeight:400 }}>（{d.accountType === 'station' ? '館別電腦' : '員工個人帳號'}）</span>
                </div>
                <div style={{ fontSize:11, color:'#999', marginTop:3 }}>{d.accountEmail}</div>
                <div style={{ fontSize:11, color:'#bbb', marginTop:2, maxWidth:320, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{d.deviceLabel}</div>
              </div>
              <div style={{ display:'flex', gap:6 }}>
                <button onClick={() => handleRejectDevice(d.id)} disabled={deviceActionLoading===d.id}
                  style={{ ...s.btn, color:'#A32D2D', borderColor:'#F09595' }}>拒絕</button>
                <button onClick={() => handleApproveDevice(d.id)} disabled={deviceActionLoading===d.id}
                  style={s.btnPrimary}>{deviceActionLoading===d.id ? '處理中...' : '核准'}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'devices' && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>已核准裝置（{trustedDevices.length}）</span>
            <button style={s.btn} onClick={loadTrustedDevices}>重新整理</button>
          </div>
          {trustedDevices.length === 0 ? (
            <div style={{ padding:24, textAlign:'center', color:'#999', fontSize:13 }}>目前沒有已核准的裝置</div>
          ) : trustedDevices.map(d => (
            <div key={d.id} style={s.row}>
              <div>
                <div style={{ fontWeight:600, fontSize:13 }}>
                  {d.accountName} <span style={{ fontSize:11, color:'#999', fontWeight:400 }}>（{d.accountType === 'station' ? '館別電腦' : '員工個人帳號'}）</span>
                </div>
                <div style={{ fontSize:11, color:'#999', marginTop:3 }}>
                  📱 {deviceUA(d.deviceLabel)}　·　核准 {tsDay(d.approvedAt)}　·　最後使用 {tsDay(d.lastUsedAt)}
                </div>
              </div>
              <button onClick={() => handleRemoveTrusted(d)} disabled={deviceActionLoading===d.id}
                style={{ ...s.btn, color:'#A32D2D', borderColor:'#F09595' }}>
                {deviceActionLoading===d.id ? '處理中...' : '移除'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ── 裝置綁定總開關 ── */}
      {activeTab === 'staffAccounts' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>🔒 裝置綁定</span>
          </div>
          <div style={{ padding:'14px 4px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:16 }}>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:14, fontWeight:500 }}>強制裝置驗證</div>
              <div style={{ fontSize:12, color:'#888', marginTop:3, lineHeight:1.6 }}>
                開啟後，員工個人帳號與館別電腦於新裝置首次登入須經 Email 驗證碼／管理員核准（系統管理員不受限）。
                測試或系統轉換期可暫時關閉；完成後請務必重新開啟。
              </div>
            </div>
            <button onClick={toggleDeviceBinding} disabled={deviceBindingSaving}
              title={deviceBindingEnabled ? '點擊關閉' : '點擊開啟'}
              style={{ position:'relative', width:52, height:30, borderRadius:15, border:'none', flexShrink:0,
                background: deviceBindingEnabled ? '#2D7D46' : '#C0B8B8', cursor: deviceBindingSaving ? 'wait' : 'pointer', transition:'background .2s' }}>
              <span style={{ position:'absolute', top:3, left: deviceBindingEnabled ? 25 : 3, width:24, height:24, borderRadius:'50%', background:'#fff', transition:'left .2s', boxShadow:'0 1px 3px rgba(0,0,0,.3)' }}/>
            </button>
          </div>
          <div style={{ padding:'8px 12px', borderRadius:8, background: deviceBindingEnabled ? '#E6F4EB' : '#FCEBEB', fontSize:12, color: deviceBindingEnabled ? '#2D7D46' : '#A32D2D' }}>
            目前狀態：{deviceBindingEnabled ? '✅ 已開啟（登入須裝置驗證）' : '⚠ 已關閉（登入不驗證裝置，僅測試/轉換期）'}
          </div>
        </div>
      )}

      {/* ── Email 認證總開關 ── */}
      {activeTab === 'staffAccounts' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>✉️ Email 認證</span>
          </div>
          <div style={{ padding:'14px 4px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:16 }}>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:14, fontWeight:500 }}>強制 Email 驗證</div>
              <div style={{ fontSize:12, color:'#888', marginTop:3, lineHeight:1.6 }}>
                開啟後，會員自助註冊須點擊驗證信連結完成 Email 驗證才能登入（員工建立／舊系統移轉的帳號不受限）。
                資料移轉或測試期可暫時關閉；完成後請務必重新開啟。
              </div>
            </div>
            <button onClick={toggleEmailVerify} disabled={emailVerifySaving}
              title={emailVerifyEnabled ? '點擊關閉' : '點擊開啟'}
              style={{ position:'relative', width:52, height:30, borderRadius:15, border:'none', flexShrink:0,
                background: emailVerifyEnabled ? '#2D7D46' : '#C0B8B8', cursor: emailVerifySaving ? 'wait' : 'pointer', transition:'background .2s' }}>
              <span style={{ position:'absolute', top:3, left: emailVerifyEnabled ? 25 : 3, width:24, height:24, borderRadius:'50%', background:'#fff', transition:'left .2s', boxShadow:'0 1px 3px rgba(0,0,0,.3)' }}/>
            </button>
          </div>
          <div style={{ padding:'8px 12px', borderRadius:8, background: emailVerifyEnabled ? '#E6F4EB' : '#FCEBEB', fontSize:12, color: emailVerifyEnabled ? '#2D7D46' : '#A32D2D' }}>
            目前狀態：{emailVerifyEnabled ? '✅ 已開啟（自助註冊須驗證 Email 才能登入）' : '⚠ 已關閉（自助註冊免驗證即可登入，僅測試/轉換期）'}
          </div>
        </div>
      )}

      {/* ── 員工帳號 ── */}
      {activeTab === 'staffAccounts' && isSuperAdmin && (
        <div style={s.card}>
          <div style={s.cardHead}>
            <span>員工帳號管理</span>
            <button onClick={openAddStaff} style={s.btnPrimary}>＋ 新增員工</button>
          </div>
          {staffLoading ? (
            <div style={{ padding:30, textAlign:'center', color:'#999', fontSize:13 }}>載入中...</div>
          ) : staffList.length === 0 ? (
            <div style={{ padding:30, textAlign:'center', color:'#999', fontSize:13 }}>尚無員工帳號</div>
          ) : (
            staffList.map(st => (
              <div key={st.id} style={s.row}>
                <div>
                  <div style={{ fontWeight:600, fontSize:14, display:'flex', alignItems:'center', gap:8 }}>
                    {st.name}
                    <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#E6F1FB', color:'#185FA5' }}>{ROLE_LABELS[st.role]}</span>
                    {!st.isActive && (
                      <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#FCEBEB', color:'#A32D2D' }}>已停用</span>
                    )}
                  </div>
                  <div style={{ fontSize:12, color:'#999', marginTop:3 }}>
                    {st.email}{st.phone ? ` · ${st.phone}` : ''}{st.gymId ? ` · ${gyms.find(g=>g.id===st.gymId)?.name || st.gymId}` : ''}
                  </div>
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button onClick={() => openEditStaff(st)} style={{ height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:12, cursor:'pointer' }}>編輯</button>
                  <button onClick={() => { setResettingPasswordFor(st); setResetPasswordValue(''); }} style={{ height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:12, cursor:'pointer' }}>重設密碼</button>
                  <button onClick={() => handleToggleActive(st)}
                    style={{ height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:`0.5px solid ${st.isActive?'#A32D2D':'#2D7D46'}`, color: st.isActive?'#A32D2D':'#2D7D46', fontSize:12, cursor:'pointer' }}>
                    {st.isActive ? '停用' : '啟用'}
                  </button>
                  {st.role !== 'super_admin' && (
                    <button onClick={() => handleDeleteStaff(st)}
                      style={{ height:30, padding:'0 12px', borderRadius:7, background:'#A32D2D', border:'none', color:'#fff', fontSize:12, cursor:'pointer' }}>
                      刪除
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ── 館別電腦帳號 ── */}
      {activeTab === 'staffAccounts' && isSuperAdmin && (
        <div style={{ ...s.card, marginTop:16 }}>
          <div style={s.cardHead}>
            <span>🖥️ 館別電腦帳號</span>
            <button onClick={openAddStation} style={s.btnPrimary}>＋ 新增電腦帳號</button>
          </div>
          <div style={{ fontSize:12, color:'#888', margin:'0 0 10px', lineHeight:1.6 }}>
            館別電腦以此帳號長期登入（前台固定電腦），員工再於其上打卡值班。結帳、退費審核等須由此電腦打卡後操作。
          </div>
          {stationLoading ? (
            <div style={{ padding:24, textAlign:'center', color:'#999', fontSize:13 }}>載入中...</div>
          ) : stationList.length === 0 ? (
            <div style={{ padding:24, textAlign:'center', color:'#999', fontSize:13 }}>尚無館別電腦帳號</div>
          ) : (
            stationList.map(st => (
              <div key={st.id} style={s.row}>
                <div>
                  <div style={{ fontWeight:600, fontSize:14, display:'flex', alignItems:'center', gap:8 }}>
                    {st.name}
                    <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#E6F1FB', color:'#185FA5' }}>{gyms.find(g=>g.id===st.gymId)?.name || st.gymName || st.gymId}</span>
                    {!st.isActive && <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:10, background:'#FCEBEB', color:'#A32D2D' }}>已停用</span>}
                  </div>
                  <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{st.email}</div>
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button onClick={() => openEditStation(st)} style={{ height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:'0.5px solid #E8D5D5', color:'#666', fontSize:12, cursor:'pointer' }}>編輯</button>
                  <button onClick={() => handleToggleStation(st)}
                    style={{ height:30, padding:'0 12px', borderRadius:7, background:'#fff', border:`0.5px solid ${st.isActive?'#A32D2D':'#2D7D46'}`, color: st.isActive?'#A32D2D':'#2D7D46', fontSize:12, cursor:'pointer' }}>
                    {st.isActive ? '停用' : '啟用'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 新增/編輯館別電腦帳號 Modal */}
      {showStationForm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:440, maxWidth:'95vw', maxHeight:'88vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
            <div style={{ fontSize:16, fontWeight:600, marginBottom:16 }}>{editingStation ? `編輯電腦帳號 — ${editingStation.name}` : '新增館別電腦帳號'}</div>
            {stationFormMsg && <div style={{ background:'#FCEBEB', border:'0.5px solid #F09595', borderRadius:8, padding:'8px 12px', marginBottom:12, fontSize:13, color:'#A32D2D' }}>{stationFormMsg}</div>}
            <label style={s.label}>帳號名稱</label>
            <input value={stationForm.name} onChange={e => setStationForm({ ...stationForm, name:e.target.value })} placeholder="如：新竹館電腦" style={s.input} />
            <label style={s.label}>登入 Email{editingStation && <span style={{ color:'#999', fontWeight:400 }}>（不可修改）</span>}</label>
            <input value={stationForm.email} disabled={!!editingStation} onChange={e => setStationForm({ ...stationForm, email:e.target.value })} placeholder="station@redrock.app" style={{ ...s.input, background: editingStation?'#F3F3F3':'#FBF5F5' }} />
            <label style={s.label}>館別</label>
            <select value={stationForm.gymId} onChange={e => setStationForm({ ...stationForm, gymId:e.target.value })} style={s.input}>
              <option value="">請選擇館別</option>
              {gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <label style={s.label}>通知 Email<span style={{ color:'#999', fontWeight:400 }}>（選填，新裝置驗證碼寄送用）</span></label>
            <input value={stationForm.notificationEmail} onChange={e => setStationForm({ ...stationForm, notificationEmail:e.target.value })} placeholder="收驗證碼的真實信箱" style={s.input} />
            <label style={s.label}>{editingStation ? '重設密碼（留空則不變）' : '密碼'}</label>
            <PasswordInput value={stationForm.password} onChange={e => setStationForm({ ...stationForm, password:e.target.value })} placeholder={editingStation ? '留空不修改' : '至少 6 碼'} style={s.input} />
            <div style={{ display:'flex', gap:8, marginTop:18 }}>
              <button onClick={() => setShowStationForm(false)} style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>取消</button>
              <button onClick={handleSaveStation} disabled={stationSaving} style={{ ...s.btnPrimary, flex:2, height:40 }}>{stationSaving ? '儲存中...' : '儲存'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 新增/編輯員工 Modal */}
      {showStaffForm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:440, maxWidth:'95vw', maxHeight:'88vh', overflowY:'auto', border:'0.5px solid #E8D5D5' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:18 }}>
              <div style={{ fontSize:16, fontWeight:600 }}>{editingStaff ? `編輯員工 — ${editingStaff.name}` : '新增員工'}</div>
              <button onClick={() => setShowStaffForm(false)} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={s.label}>姓名</label>
              <input value={staffForm.name} onChange={e => setStaffForm({...staffForm, name:e.target.value})} style={s.input} />
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={s.label}>Email（登入帳號）</label>
              <input type="email" value={staffForm.email} onChange={e => setStaffForm({...staffForm, email:e.target.value})} style={s.input} />
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={s.label}>電話（選填）</label>
              <input value={staffForm.phone} onChange={e => setStaffForm({...staffForm, phone:e.target.value})} style={s.input} />
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={s.label}>角色</label>
              <select value={staffForm.role} onChange={e => setStaffForm({...staffForm, role:e.target.value})} style={s.input}>
                <option value="part_time">兼職</option>
                <option value="full_time">正職</option>
                <option value="gym_manager">館長</option>
                <option value="super_admin">系統管理員</option>
              </select>
            </div>
            {staffForm.role === 'full_time' && (
              <div style={{ marginBottom:12 }}>
                <label style={s.label}>辦公權限（每人負責工作不同，可個別勾選）</label>
                <div style={{ display:'flex', flexDirection:'column', gap:6, background:'#FAF7F7', borderRadius:8, padding:'8px 10px', border:'0.5px solid #EDE5E5' }}>
                  {FULL_TIME_PERM_GROUPS.map(g => {
                    const checked = g.keys.every(k => staffForm.permissionOverrides?.[k] !== false);
                    return (
                      <label key={g.label} style={{ display:'flex', alignItems:'flex-start', gap:8, cursor:'pointer' }}>
                        <input type="checkbox" checked={checked} style={{ marginTop:2 }}
                          onChange={e => {
                            const next = { ...staffForm.permissionOverrides };
                            g.keys.forEach(k => { next[k] = e.target.checked; });
                            setStaffForm({ ...staffForm, permissionOverrides: next });
                          }} />
                        <span>
                          <div style={{ fontSize:13, color:'#333' }}>{g.label}</div>
                          <div style={{ fontSize:11, color:'#999' }}>{g.hint}</div>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            {staffForm.role === 'full_time' && noMakeupCategories.length > 0 && (
              <div style={{ marginBottom:12 }}>
                <label style={s.label}>補課核發範圍（僅限「政策上不自動發補課券」的班別，如虹瑩進階班）</label>
                <div style={{ display:'flex', flexDirection:'column', gap:6, background:'#FAF7F7', borderRadius:8, padding:'8px 10px', border:'0.5px solid #EDE5E5' }}>
                  {noMakeupCategories.map(c => {
                    const checked = (staffForm.makeupOverrideCategoryIds || []).includes(c.id);
                    return (
                      <label key={c.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer' }}>
                        <input type="checkbox" checked={checked}
                          onChange={e => {
                            const next = e.target.checked
                              ? [...(staffForm.makeupOverrideCategoryIds || []), c.id]
                              : (staffForm.makeupOverrideCategoryIds || []).filter(id => id !== c.id);
                            setStaffForm({ ...staffForm, makeupOverrideCategoryIds: next });
                          }} />
                        <span style={{ fontSize:13, color:'#333' }}>{c.name}</span>
                      </label>
                    );
                  })}
                </div>
                <div style={{ fontSize:11, color:'#999', marginTop:4 }}>勾選後，此員工可在這些班別的「假補總表」手動為請假學員核發補課券；不勾選的班別不受影響（管理員不受此限制）。</div>
              </div>
            )}
            {staffForm.role !== 'super_admin' && (
              <div style={{ marginBottom:12 }}>
                <label style={s.label}>所屬場館</label>
                <select value={staffForm.gymId} onChange={e => setStaffForm({...staffForm, gymId:e.target.value})} style={s.input}>
                  <option value="">請選擇...</option>
                  {gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            )}
            <div style={{ marginBottom:12 }}>
              <label style={s.label}>通知信箱（選填，用於新裝置登入OTP，留空則使用上方Email）</label>
              <input type="email" value={staffForm.notificationEmail} onChange={e => setStaffForm({...staffForm, notificationEmail:e.target.value})} style={s.input} />
              <div style={{ fontSize:11, color:'#854F0B', background:'#FFFBF0', border:'0.5px solid #F0D9A8', borderRadius:6, padding:'6px 10px', marginTop:6, lineHeight:1.6 }}>
                ⚠ 若留空，新裝置登入時的驗證碼會寄到上方「登入帳號」Email。若該Email不是真實能收信的信箱（例如僅作為帳號用途），員工將無法完成首次登入驗證，請務必填寫一個真實可收信的地址。
              </div>
            </div>
            {!editingStaff && (
              <div style={{ marginBottom:12 }}>
                <label style={s.label}>初始密碼（至少6個字元）</label>
                <PasswordInput value={staffForm.password} onChange={e => setStaffForm({...staffForm, password:e.target.value})} style={s.input} />
              </div>
            )}
            {staffFormMsg && (
              <div style={{ background:'#FCEBEB', borderRadius:8, padding:'8px 12px', fontSize:12, color:'#A32D2D', marginBottom:14 }}>{staffFormMsg}</div>
            )}
            <div style={{ display:'flex', gap:8, marginTop:8 }}>
              <button onClick={() => setShowStaffForm(false)}
                style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
              <button onClick={handleSaveStaff} disabled={staffSaving} style={{ ...s.btnPrimary, flex:2, height:40 }}>
                {staffSaving ? '儲存中...' : editingStaff ? '儲存變更' : '確認新增'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 重設密碼 Modal */}
      {resettingPasswordFor && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, width:360, maxWidth:'95vw', border:'0.5px solid #E8D5D5' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:18 }}>
              <div style={{ fontSize:16, fontWeight:600 }}>重設密碼 — {resettingPasswordFor.name}</div>
              <button onClick={() => setResettingPasswordFor(null)} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'#999' }}>✕</button>
            </div>
            <div style={{ marginBottom:20 }}>
              <label style={s.label}>新密碼（至少6個字元）</label>
              <PasswordInput value={resetPasswordValue} onChange={e => setResetPasswordValue(e.target.value)} style={s.input} />
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setResettingPasswordFor(null)}
                style={{ flex:1, height:40, borderRadius:9, border:'0.5px solid #E8D5D5', background:'none', fontSize:13, color:'#6b6b6b', cursor:'pointer' }}>取消</button>
              <button onClick={handleResetPassword} style={{ ...s.btnPrimary, flex:2, height:40 }}>確認重設</button>
            </div>
          </div>
        </div>
      )}

      {/* ── 場館設置 ── */}
      {activeTab === 'gyms' && isSuperAdmin && (
        <div>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
            <div style={{ fontSize:14, fontWeight:600 }}>場館列表</div>
            <button onClick={()=>{ setShowAddGym(true); setGymMsg(''); }}
              style={{ height:34, padding:'0 14px', borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>+ 新增場館</button>
          </div>
          {gymMsg && <div style={{ background:'#E6F4EB', borderRadius:8, padding:'8px 12px', marginBottom:12, fontSize:13, color:'#2D7D46' }}>{gymMsg}</div>}
          {gyms.map(gym => (
            <div key={gym.id} style={{ background:'#fff', borderRadius:12, border:'0.5px solid #E8D5D5', padding:'12px 16px', marginBottom:10, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div>
                <div style={{ fontWeight:600, fontSize:14, display:'flex', alignItems:'center', gap:8 }}>
                  {gym.name}
                  <span style={{ fontSize:11, padding:'2px 8px', borderRadius:6, background: gym.status==='suspended'?'#FCEBEB':'#E6F4EB', color: gym.status==='suspended'?'#A32D2D':'#2D7D46' }}>
                    {gym.status==='suspended'?'已暫停':'營運中'}
                  </span>
                </div>
                <div style={{ fontSize:12, color:'#999', marginTop:3 }}>{gym.id}{gym.address ? ` · ${gym.address}` : ''}</div>
              </div>
              <button onClick={()=>handleToggleGym(gym)}
                style={{ height:32, padding:'0 14px', borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color: gym.status==='suspended'?'#2D7D46':'#A32D2D', fontSize:12, cursor:'pointer' }}>
                {gym.status==='suspended'?'恢復營運':'暫停場館'}
              </button>
            </div>
          ))}
          {showAddGym && (
            <div style={{ background:'#FBF5F5', borderRadius:12, border:'0.5px solid #E8D5D5', padding:16, marginTop:12 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:12 }}>新增場館</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:10 }}>
                <div>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>場館 ID *（英文，不可重複）</label>
                  <input value={newGymId} onChange={e=>setNewGymId(e.target.value)} placeholder="gym-example"
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
                <div>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>場館名稱 *</label>
                  <input value={newGymName} onChange={e=>setNewGymName(e.target.value)} placeholder="XX館"
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:12, color:'#666', display:'block', marginBottom:4 }}>地址</label>
                  <input value={newGymAddress} onChange={e=>setNewGymAddress(e.target.value)} placeholder="地址（選填）"
                    style={{ width:'100%', height:36, borderRadius:8, border:'0.5px solid #E8D5D5', padding:'0 10px', fontSize:13, outline:'none', boxSizing:'border-box', background:'#fff', color:'#1a1a1a' }}/>
                </div>
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={()=>setShowAddGym(false)} style={{ flex:1, height:38, borderRadius:8, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:13, cursor:'pointer' }}>取消</button>
                <button onClick={handleAddGym} disabled={gymSaving}
                  style={{ flex:2, height:38, borderRadius:8, background:'#8B1A1A', color:'#fff', border:'none', fontSize:13, cursor:'pointer' }}>
                  {gymSaving?'新增中...':'確認新增'}
                </button>
              </div>
            </div>
          )}
          {/* 場館資訊編輯 */}
          <div style={{ marginTop:24 }}>
            <div style={{ fontSize:14, fontWeight:600, marginBottom:14, paddingBottom:8, borderBottom:'0.5px solid #E8D5D5' }}>場館資訊管理</div>
            <GymsPage embedded />
          </div>
        </div>
      )}

      {activeTab === 'announcements' && canOwnGymAnnounce && (
        <div style={s.card}>
          <div style={s.cardHead}><span>📢 場館公告（本館輪播／一般公告）</span></div>
          <div style={{ padding:'4px 0' }}><GymsPage embedded /></div>
        </div>
      )}

      {/* 暫停/恢復確認 Modal */}
      {confirmGym && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
          <div style={{ background:'#fff', borderRadius:16, padding:24, maxWidth:360, width:'100%', boxShadow:'0 8px 32px rgba(0,0,0,.15)' }}>
            <div style={{ fontSize:20, textAlign:'center', marginBottom:12 }}>
              {confirmGym.newStatus === 'suspended' ? '⏸️' : '▶️'}
            </div>
            <div style={{ fontSize:15, fontWeight:600, textAlign:'center', marginBottom:8 }}>
              確定要{confirmGym.newStatus === 'suspended' ? '暫停' : '恢復'}場館？
            </div>
            <div style={{ fontSize:13, color:'#666', textAlign:'center', marginBottom:20, background:'#FBF5F5', borderRadius:8, padding:'10px 14px' }}>
              <strong>{confirmGym.gym.name}</strong>
              {confirmGym.newStatus === 'suspended'
                ? '　將暫停對外開放，會員無法選擇此場館入場'
                : '　將恢復正常營運'}
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => setConfirmGym(null)}
                style={{ flex:1, height:44, borderRadius:10, border:'0.5px solid #E8D5D5', background:'#fff', color:'#444', fontSize:14, cursor:'pointer' }}>
                取消
              </button>
              <button onClick={doToggleGym}
                style={{ flex:1, height:44, borderRadius:10, background: confirmGym.newStatus==='suspended'?'#A32D2D':'#2D7D46', color:'#fff', border:'none', fontSize:14, fontWeight:600, cursor:'pointer' }}>
                確認{confirmGym.newStatus === 'suspended' ? '暫停' : '恢復'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
