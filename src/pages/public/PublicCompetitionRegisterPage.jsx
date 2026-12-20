import { useState, useEffect, useRef } from 'react';
import { publicClient } from '../../api/client';
import InsuranceSigNote from '../../components/InsuranceSigNote';
import SignaturePad from '../../components/SignaturePad';
import { t, tt, getMemberLang, toggleMemberLang, nextLangLabel } from '../../utils/memberI18n';
import { DEFAULT_COMP_WAIVER } from '../../utils/competitionWaiverDefaults';

const RED = '#8B1A1A';

// 與 competitionService.computeCompetitionAgeInfo 邏輯一致：以「比賽當天」為基準算年齡
const ageAt = (birthday, refDate) => {
  if (!birthday) return null;
  const d = new Date(birthday);
  const ref = refDate ? new Date(refDate) : new Date();
  let age = ref.getFullYear() - d.getFullYear();
  const m = ref.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) age--;
  return age;
};
const under5 = (b) => { if (!b) return false; const d = new Date(b); const age = (Date.now() - d.getTime()) / (365.25 * 864e5); return age >= 0 && age < 5; };

// 公開比賽報名（免登入、訪客，先轉帳，本人+法定代理人皆線上簽名）。連結格式：/book/competition?id=<competitionId>
export default function PublicCompetitionRegisterPage() {
  const params = new URLSearchParams(window.location.search);
  const compId = params.get('id') || '';

  const [comp, setComp] = useState(null);
  const [bankAccounts, setBankAccounts] = useState({});
  const [loadErr, setLoadErr] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [gender, setGender] = useState('');
  const [birthday, setBirthday] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [height, setHeight] = useState('');
  const [armSpan, setArmSpan] = useState('');
  const [memberNote, setMemberNote] = useState('');
  const [practiceGym, setPracticeGym] = useState(''); // 平常練習岩館（必填）
  const [partnerGyms, setPartnerGyms] = useState([]);   // 身份收費賽：友館清單（友館攀岩隊員一級）
  const [partnerGymId, setPartnerGymId] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState({});
  const [bankLastFive, setBankLastFive] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [parentName, setParentName] = useState('');   // 未成年：法定代理人姓名／電話／關係（皆必填）
  const [parentPhone, setParentPhone] = useState('');
  const [parentRelation, setParentRelation] = useState('');
  const [agreedWaiver, setAgreedWaiver] = useState(false);
  const [agreedPhoto, setAgreedPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const sigRef = useRef(null);
  const guardianSigRef = useRef(null);

  useEffect(() => {
    if (!compId) { setLoadErr(t('連結缺少賽事資訊，請聯繫櫃檯')); return; }
    publicClient.get(`/competitions/public/${compId}`)
      .then(r => {
        setComp(r.data.competition);
        setPartnerGyms(r.data.partnerGyms || []);
        if (r.data.competition.divisions?.length) setDivisionId(r.data.competition.divisions[0].id);
      })
      .catch(() => setLoadErr(t('找不到此賽事，或此賽事目前未開放報名')));
    publicClient.get('/settings/bank-accounts/member').then(r => setBankAccounts(r.data.bankAccounts || {})).catch(() => {});
  }, [compId]);

  const age = comp ? ageAt(birthday, comp.eventDate) : null;
  const isMinor = age !== null && age < 18;
  const isChild = age !== null && comp && age < ((comp.fees?.childAgeLimit) || 15);
  const isEarlyBird = !!(comp?.earlyBirdDeadline && new Date() <= new Date(comp.earlyBirdDeadline + 'T23:59:59'));
  const isKidsComp = comp?.competitionType === 'kids';
  // 兒童賽：訪客報名一律以「非當期學員價」計（當期學員需用會員帳號報名才享學員價）；有早鳥價且在早鳥期間用早鳥價
  const kidsFee = isKidsComp ? ((isEarlyBird && comp.fees?.kidsNonStudentEarlyBird != null && comp.fees?.kidsNonStudentEarlyBird !== '') ? comp.fees.kidsNonStudentEarlyBird : comp.fees?.kidsNonStudent) : null;
  const isTieredComp = comp?.competitionType === 'tiered';
  const baseFee = comp ? (isTieredComp ? Number((partnerGymId && comp.fees?.tierPartnerTeam != null && comp.fees?.tierPartnerTeam !== '') ? comp.fees.tierPartnerTeam : comp.fees?.tierOther) : isKidsComp ? Number(kidsFee) : (isChild ? (isEarlyBird ? comp.fees?.childEarlyBird : comp.fees?.childRegular) : (isEarlyBird ? comp.fees?.adultEarlyBird : comp.fees?.adultRegular))) || 0 : 0;
  const bank = comp ? bankAccounts[comp.gymId] : null;

  const waiverText = comp ? (comp.waiverContent?.zh || tt(DEFAULT_COMP_WAIVER.zh, DEFAULT_COMP_WAIVER.en, DEFAULT_COMP_WAIVER.ja)) : '';

  const setCF = (key, v) => setCustomFieldValues(p => ({ ...p, [key]: v }));

  const submit = async () => {
    setErr('');
    if (!divisionId) return setErr(t('請選擇報名組別'));
    if (!guestName.trim()) return setErr(t('請填寫姓名'));
    if (gender !== 'male' && gender !== 'female') return setErr(t('請選擇性別'));
    if (!birthday) return setErr(t('請填寫生日'));
    if (under5(birthday)) return setErr(t('未滿 5 歲無法報名'));
    if (!phone.trim()) return setErr(t('請填寫手機號碼'));
    if (!email.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErr(t('請填寫有效的 Email'));
    if (!practiceGym.trim()) return setErr(t('請填寫平常練習岩館'));
    if (!emergencyContact.trim() || !emergencyPhone.trim()) return setErr(t('請填寫緊急聯絡人資訊'));
    for (const f of (comp.customFields || [])) {
      if (f.required && !customFieldValues[f.key]) return setErr(tt(`請填寫「${f.label}」`, `Please fill in "${f.label}"`, `「${f.label}」を入力してください`));
    }
    if (!agreedWaiver || !agreedPhoto) return setErr(t('請確認同意所有事項'));
    if (isMinor && !parentName.trim()) return setErr(t('請填寫法定代理人姓名'));
    if (isMinor && !parentPhone.trim()) return setErr(t('請填寫法定代理人電話'));
    if (isMinor && !parentRelation.trim()) return setErr(t('請填寫與法定代理人的關係'));
    if (!sigRef.current || sigRef.current.isEmpty()) return setErr(t('請完成簽名'));
    if (sigRef.current.isTooSimple()) return setErr(t('簽名過於簡單，請以正楷書寫完整姓名'));
    if (isMinor && (!guardianSigRef.current || guardianSigRef.current.isEmpty())) return setErr(t('未滿 18 歲需法定代理人簽名'));
    if (isMinor && guardianSigRef.current?.isTooSimple()) return setErr(t('法定代理人簽名過於簡單，請以正楷書寫完整姓名'));
    if (!bankLastFive.trim()) return setErr(t('請填寫匯款帳號末五碼'));
    if (!paymentDate) return setErr(t('請填寫轉帳日期'));
    setSubmitting(true);
    try {
      const res = await publicClient.post(`/competitions/public/${compId}/register`, {
        divisionId, guestName, gender, birthday, phone, email,
        customFieldValues,
        signatureData: sigRef.current.toDataURL(),
        guardianSignature: isMinor ? guardianSigRef.current.toDataURL() : null,
        parentName: isMinor ? parentName.trim() : null,
        parentPhone: isMinor ? parentPhone.trim() : null,
        parentRelation: isMinor ? parentRelation.trim() : null,
        // 簽名當下的同意書快照（賽事有自訂內容時後端以自己的為準）
        waiverShownText: waiverText, waiverLang: getMemberLang(), photoConsent: agreedPhoto,
        idNumber, emergencyContact: emergencyContact.trim(), emergencyRelation, emergencyPhone: emergencyPhone.trim(),
        height: height || null, armSpan: armSpan || null, memberNote,
        practiceGym: practiceGym.trim(),
        partnerGymId: (comp?.competitionType === 'tiered' && partnerGymId) ? partnerGymId : null,
        bankLastFive, paymentDate,
      });
      setDone(res.data);
    } catch (e) {
      setErr(e.response?.data?.message || t('送出失敗，請稍後再試'));
    } finally { setSubmitting(false); }
  };

  const wrap = { maxWidth: 600, margin: '0 auto', padding: '0 16px 60px', fontFamily: 'system-ui, sans-serif', color: '#1a1a1a' };
  const label = { fontSize: 13, fontWeight: 600, color: '#555', display: 'block', marginBottom: 6, marginTop: 16 };
  const input = { width: '100%', minWidth: 0, height: 44, borderRadius: 10, border: '1px solid #E0D4D4', padding: '0 12px', fontSize: 15, boxSizing: 'border-box', outline: 'none', background: '#fff' };
  const dinput = { ...input, width: '100%', maxWidth: 220 };
  const card = { background: '#fff', borderRadius: 16, border: '1px solid #EEE2E2', padding: 18, marginTop: 16, boxShadow: '0 1px 3px rgba(80,20,20,.05)' };
  const langBtn = { position: 'absolute', right: 16, top: 16, height: 26, padding: '0 10px', borderRadius: 13, border: '0.5px solid rgba(255,255,255,.5)', background: 'rgba(255,255,255,.15)', color: '#fff', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' };

  if (loadErr) return <div style={{ ...wrap, paddingTop: 60, textAlign: 'center', color: '#A32D2D' }}>{loadErr}</div>;
  if (!comp) return <div style={{ ...wrap, paddingTop: 60, textAlign: 'center', color: '#999' }}>{t('載入中…')}</div>;

  if (done) {
    return (
      <div style={{ background: '#FBF7F7', minHeight: '100vh' }}>
        <div style={{ ...wrap, paddingTop: 60, textAlign: 'center' }}>
          <div style={{ fontSize: 52 }}>✅</div>
          <h2 style={{ color: RED, marginTop: 12 }}>{t('報名成功！')}</h2>
          <div style={{ ...card, textAlign: 'left', lineHeight: 1.8 }}>
            <div>{tt(`感謝您報名「${comp.name}」。`, `Thank you for registering for "${comp.name}".`, `「${comp.name}」へのお申し込みありがとうございます。`)}</div>
            <div style={{ marginTop: 8 }}>{t('應繳金額：')}<b style={{ color: RED }}>NT${done.registration?.registrationFee}</b>{tt(`（含保費 NT$${done.registration?.insuranceFee}）`, ` (incl. insurance NT$${done.registration?.insuranceFee})`, `（保険料 NT$${done.registration?.insuranceFee} 込み）`)}</div>
            {done.registration?.status === 'waitlist' && <div style={{ marginTop: 8, color: '#854F0B' }}>{t('此組別目前已滿，已為您加入候補名單。')}</div>}
            <div style={{ marginTop: 8, color: '#666', fontSize: 14 }}>{t('請於期限內完成匯款，館方確認收款後即完成報名。')}</div>
            <div style={{ marginTop: 12, color: '#999', fontSize: 13 }}>{t('之後若在 app.redrocktaiwan.com 註冊會員（用同一支電話），此報名會自動歸入您的帳號。')}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: '#FBF7F7', minHeight: '100vh' }}>
      <div style={{ background: RED, color: '#fff', padding: '22px 16px', textAlign: 'center', position: 'relative' }}>
        <div onClick={toggleMemberLang} style={langBtn}>🌐 {nextLangLabel()}</div>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1 }}>{t('紅石攀岩 · 比賽報名')}</div>
        <div style={{ fontSize: 13, opacity: .9, marginTop: 4 }}>{t('免註冊，填表報名即可')}</div>
      </div>
      <div style={wrap}>
        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{comp.name}</div>
          {comp.description && <div style={{ marginTop: 6, fontSize: 13, color: '#666', whiteSpace: 'pre-wrap' }}>{comp.description}</div>}
          <div style={{ marginTop: 8, fontSize: 14, color: '#555' }}>🗓 {t('比賽日：')}{comp.eventDate}</div>
          {comp.earlyBirdDeadline && <div style={{ fontSize: 13, color: '#854F0B' }}>🐦 {t('早鳥截止：')}{comp.earlyBirdDeadline}</div>}
          <div style={{ marginTop: 10, background: '#FBF5F5', borderRadius: 10, padding: 12, fontSize: 14 }}>
            {t('報名費：')}<b style={{ color: RED, fontSize: 17 }}>NT${baseFee || '—'}</b>
            {isTieredComp && <span style={{ color: '#999', fontSize: 12, marginLeft: 6 }}>{tt(
              partnerGymId ? '（友館攀岩隊員價，待館方核對）' : '（一般價；課程學員、90日票以上會員、攀岩隊員、VIP 請用會員帳號登入報名以享優惠）',
              partnerGymId ? ' (partner-gym team rate, pending verification)' : ' (regular rate; course students, 90-day+ pass holders, climbing team and VIP members please register with your member account)',
              partnerGymId ? '（提携ジムチーム料金・確認待ち）' : '（通常料金。受講生・90日券以上・チーム・VIP は会員アカウントで登録してください）'
            )}</span>}
            {isKidsComp && <span style={{ color: '#999', fontSize: 12, marginLeft: 6 }}>{tt(
              `（非當期學員價${isEarlyBird ? '·早鳥' : ''}；進行中課程學員請用會員帳號登入報名以享學員價）`,
              ` (Non-student rate${isEarlyBird ? ' · Early Bird' : ''}; current course students please register with your member account for the student rate)`,
              `（一般料金${isEarlyBird ? '・早割' : ''}；開講中コースの受講生は会員アカウントでの登録で受講生料金になります）`
            )}</span>}
            {!isKidsComp && age !== null && <span style={{ color: '#999', fontSize: 12, marginLeft: 6 }}>{tt(
              `（${isChild ? '兒童' : '成人'}${isEarlyBird ? '·早鳥' : ''}價，實際金額以送出後為準）`,
              ` (${isChild ? 'Child' : 'Adult'}${isEarlyBird ? ' · Early Bird' : ''} rate — final amount confirmed after submission)`,
              `（${isChild ? '子供' : '大人'}${isEarlyBird ? '・早割' : ''}料金、正確な金額は送信後に確定します）`
            )}</span>}
          </div>
        </div>

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{t('報名組別')}</div>
          <select value={divisionId} onChange={e => setDivisionId(e.target.value)} style={{ ...input, marginTop: 10 }}>
            {(comp.divisions || []).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{t('選手資料')}</div>
          <label style={{ ...label, marginTop: 10 }}>{t('姓名 *')}</label>
          <input value={guestName} onChange={e => setGuestName(e.target.value)} style={input} />
          <label style={label}>{t('性別 *')}</label>
          <select value={gender} onChange={e => setGender(e.target.value)} style={dinput}>
            <option value="">{t('請選擇')}</option>
            <option value="male">{t('男')}</option>
            <option value="female">{t('女')}</option>
          </select>
          <label style={label}>{t('生日 *')}</label>
          <input type="date" value={birthday} onChange={e => setBirthday(e.target.value)} style={dinput} />
          {under5(birthday) && <div style={{ color: '#A32D2D', fontSize: 12, marginTop: 6 }}>{t('未滿 5 歲無法報名')}</div>}
          <label style={label}>{t('手機號碼 *')}</label>
          <input value={phone} onChange={e => setPhone(e.target.value)} style={input} placeholder="0912345678" inputMode="tel" />
          <label style={label}>{t('Email *')}</label>
          <input value={email} onChange={e => setEmail(e.target.value)} style={input} inputMode="email" />
          {comp?.hasInsurance !== false && (<>
            <label style={label}>{t('身分證字號／護照號碼（選填）')}</label>
            <input value={idNumber} onChange={e => setIdNumber(e.target.value.toUpperCase())} style={input} />
          </>)}
          <label style={label}>{tt('平常練習岩館 *', 'Usual practice gym *', 'いつも練習しているジム *')}</label>
          <input value={practiceGym} onChange={e => setPracticeGym(e.target.value)} style={input} placeholder={tt('例：新竹紅石／士林紅石', 'e.g. Redrock Hsinchu / Redrock Shilin', '例：紅石新竹／紅石士林')} />
          <label style={label}>{t('身高 cm（選填）')}</label>
          <input value={height} onChange={e => setHeight(e.target.value.replace(/\D/g, ''))} style={dinput} inputMode="numeric" />
          <label style={label}>{t('臂展 cm（選填）')}</label>
          <input value={armSpan} onChange={e => setArmSpan(e.target.value.replace(/\D/g, ''))} style={dinput} inputMode="numeric" />
        </div>

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{t('緊急聯絡人 *')}</div>
          <label style={{ ...label, marginTop: 10 }}>{t('姓名')}</label>
          <input value={emergencyContact} onChange={e => setEmergencyContact(e.target.value)} style={input} />
          <label style={label}>{t('關係')}</label>
          <input value={emergencyRelation} onChange={e => setEmergencyRelation(e.target.value)} style={dinput} />
          <label style={label}>{t('電話')}</label>
          <input value={emergencyPhone} onChange={e => setEmergencyPhone(e.target.value)} style={input} inputMode="tel" />
        </div>

        {(comp.customFields || []).length > 0 && (
          <div style={card}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{t('其他報名資訊')}</div>
            {comp.customFields.map(f => (
              <div key={f.key}>
                <label style={label}>{f.label}{f.required ? ' *' : ''}</label>
                <input value={customFieldValues[f.key] || ''} onChange={e => setCF(f.key, e.target.value)} placeholder={f.placeholder || ''} style={input} />
              </div>
            ))}
          </div>
        )}

        {isTieredComp && partnerGyms.length > 0 && (
          <div style={card}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{tt('友館攀岩隊員（選填）', 'Partner-gym climbing team member (optional)', '提携ジムのクライミングチーム所属（任意）')}</div>
            <select value={partnerGymId} onChange={e => setPartnerGymId(e.target.value)} style={{ ...input, marginTop: 10 }}>
              <option value="">{t('無')}</option>
              {partnerGyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <div style={{ fontSize: 12, color: '#999', marginTop: 6 }}>{t('將由館方依友館名單核對，不在名單則以原價計算。')}</div>
          </div>
        )}

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>{t('參賽同意書')}</div>
          <div style={{ background:'#FBF5F5', borderRadius:8, padding:'12px 14px', fontSize:12, color:'#444', lineHeight:1.9, whiteSpace:'pre-wrap', textAlign:'left', maxHeight:320, overflowY:'auto' }}>
            {waiverText}
          </div>
          <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${agreedWaiver?'#2D7D46':'#E8D5D5'}`, background:agreedWaiver?'#E6F4EB':'#fff', cursor:'pointer', marginTop:12 }}>
            <input type="checkbox" checked={agreedWaiver} onChange={e=>setAgreedWaiver(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
            <span style={{ fontSize:13, fontWeight:500, color:agreedWaiver?'#2D7D46':'#444' }}>{t('本人已詳細閱讀並同意上述參賽規定與風險安全聲明')}</span>
          </label>
          <label style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, border:`1.5px solid ${agreedPhoto?'#2D7D46':'#E8D5D5'}`, background:agreedPhoto?'#E6F4EB':'#fff', cursor:'pointer', marginTop:12 }}>
            <input type="checkbox" checked={agreedPhoto} onChange={e=>setAgreedPhoto(e.target.checked)} style={{ width:18, height:18, accentColor:'#2D7D46' }}/>
            <span style={{ fontSize:13, fontWeight:500, color:agreedPhoto?'#2D7D46':'#444' }}>{t('本人同意比賽中的照片或影像可作為紅石攀岩館紀錄或宣傳使用')}</span>
          </label>
        </div>

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>{t('本人簽名（風險聲明書）*')}</div>
          <SignaturePad ref={sigRef} height={180} />
          {comp?.hasInsurance !== false && <InsuranceSigNote />}
        </div>

        {isMinor && (
          <div style={card}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{t('法定代理人簽名 *')}</div>
            <div style={{ fontSize: 12, color: '#854F0B', marginBottom: 10 }}>{t('選手未滿 18 歲，需法定代理人一併簽名')}</div>
            <label style={{ ...label, marginTop: 0 }}>{t('法定代理人姓名')} *</label>
            <input value={parentName} onChange={e => setParentName(e.target.value)} style={input} />
            <label style={label}>{t('法定代理人電話')} *</label>
            <input value={parentPhone} onChange={e => setParentPhone(e.target.value)} style={input} inputMode="tel" />
            <label style={label}>{t('與選手的關係')} *</label>
            <input value={parentRelation} onChange={e => setParentRelation(e.target.value)} style={{ ...dinput, marginBottom: 12 }} placeholder={t('例：父、母')} />
            <SignaturePad ref={guardianSigRef} height={180} />
            {comp?.hasInsurance !== false && <InsuranceSigNote />}
          </div>
        )}

        <div style={card}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{t('付款（匯款）')}</div>
          {bank ? (
            <div style={{ fontSize: 13, color: '#555', marginTop: 10, background: '#F7F1F1', borderRadius: 8, padding: '10px 12px', lineHeight: 1.8 }}>
              <div>{bank.bankName}</div>
              <div>{t('帳號：')}<b style={{ letterSpacing: .5 }}>{bank.accountNumber}</b></div>
              <div>{t('戶名：')}{bank.accountName}</div>
              {bank.notes && <div style={{ color: '#999' }}>{bank.notes}</div>}
            </div>
          ) : null}
          <label style={label}>{t('匯款帳號末五碼 *')}</label>
          <input value={bankLastFive} onChange={e => setBankLastFive(e.target.value.replace(/\D/g, '').slice(0, 5))} style={dinput} inputMode="numeric" placeholder="12345" />
          <label style={label}>{t('轉帳日期 *')}</label>
          <input type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} style={dinput} />
        </div>

        {err && <div style={{ color: '#A32D2D', fontSize: 14, marginTop: 14, textAlign: 'center' }}>{err}</div>}

        <button onClick={submit} disabled={submitting}
          style={{ width: '100%', height: 50, borderRadius: 12, background: submitting ? '#C99' : RED, color: '#fff', border: 'none', fontSize: 16, fontWeight: 700, cursor: submitting ? 'wait' : 'pointer', marginTop: 18 }}>
          {submitting ? t('送出中…') : t('送出報名')}
        </button>
        <div style={{ textAlign: 'center', color: '#999', fontSize: 12, marginTop: 14, lineHeight: 1.8 }}>{t('紅石攀岩 RedRock')}<br/>{t('新竹館')} 03-6686635 · {t('士林館')} 02-28837591</div>
      </div>
    </div>
  );
}
