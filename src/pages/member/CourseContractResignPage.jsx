import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { memberClient } from '../../api/client';
import SignaturePad from '../../components/SignaturePad';
import { tt, getMemberLang } from '../../utils/memberI18n';

const PORTRAIT_ZH = '本課程進行期間，紅石攀岩館將不定期進行拍攝或攝影。學員報名本課程，即視為同意授權紅石攀岩館得將含有學員肖像之照片、影像及聲音，基於課程招生或活動宣傳目的，進行編輯、重製，並公開發表於官方網站、社群平台等宣傳管道。若有不便入鏡之需求，請於課程開始時主動告知。';
const PORTRAIT_EN = 'During the course, RedRock Climbing Gym may take photos or videos from time to time. By registering for this course, the student is deemed to authorize RedRock Climbing Gym to edit and reproduce photos, images and audio that include the student\'s likeness for the purposes of course enrollment or event promotion, and to publish them on official channels such as the official website and social media platforms. If you prefer not to be photographed, please tell us at the start of the course.';
const PORTRAIT_JA = '本コース期間中、レッドロック・クライミングジムは随時、写真や動画の撮影を行います。本コースにお申し込みいただいた時点で、受講生の肖像を含む写真・映像・音声を、コースの募集やイベントの宣伝を目的として編集・複製し、公式ウェブサイトやSNSなどの宣伝媒体で公開することに同意したものとみなします。撮影を希望されない場合は、コース開始時にお申し出ください。';
const PM = {
  transfer: () => tt('轉帳', 'Bank transfer', '銀行振込'),
  cash: () => tt('現金', 'Cash', '現金'),
  linepay: () => 'LINE Pay',
  jkopay: () => tt('街口支付', 'JKoPay', '街口支払い（JKoPay）'),
  taiwanpay: () => tt('台灣Pay', 'Taiwan Pay', '台灣Pay'),
};
const WD_EN = { 一: 'Mon', 二: 'Tue', 三: 'Wed', 四: 'Thu', 五: 'Fri', 六: 'Sat', 日: 'Sun' };
// 後端回傳的 weekdays 是中文星期字（如「三」「三、五」）；英日文介面轉成對應星期縮寫
const weekdaysText = (w) => {
  if (!w) return '';
  const lang = getMemberLang();
  if (lang === 'zh') return `每週${w} `;
  const parts = String(w).split(/[、,，\s]+/).filter(Boolean);
  return lang === 'en' ? `Every ${parts.map(x => WD_EN[x] || x).join('/')} ` : `毎週${w} `;
};

export default function CourseContractResignPage() {
  const { token } = useParams();
  const portraitRef = useRef(null);
  const guardianRef = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | form | success | error
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    memberClient.get(`/course-contract-sign/${token}`)
      .then(r => { setInfo(r.data); setStatus('form'); })
      .catch(e => {
        const c = e.response?.data?.error;
        setErr(c === 'TOKEN_EXPIRED' ? tt('此連結已過期，請聯絡館方重新發送。', 'This link has expired. Please contact the gym to have it sent again.', 'このリンクは有効期限が切れています。ジムに再送をご依頼ください。')
          : c === 'ALREADY_SIGNED' ? tt('此合約已經完成簽署，感謝您！', 'This agreement has already been signed. Thank you!', 'この契約書はすでに署名済みです。ありがとうございます！')
          : c === 'CANCELLED' ? tt('此連結已失效，請聯絡館方。', 'This link is no longer valid. Please contact the gym.', 'このリンクは無効になりました。ジムにお問い合わせください。')
          : tt('此連結無效，請確認您點選的是館方提供的正確連結。', 'This link is invalid. Please make sure you clicked the correct link provided by the gym.', 'このリンクは無効です。ジムから案内された正しいリンクをクリックしたかご確認ください。'));
        setStatus('error');
      });
  }, [token]);

  const submit = async () => {
    setErr('');
    if (!agreed) return setErr(tt('請先閱讀並勾選同意', 'Please read and tick the agreement first', '先にお読みの上、同意にチェックしてください'));
    const p = portraitRef.current, g = guardianRef.current;
    if (!p || p.isEmpty()) return setErr(tt('請先簽名', 'Please sign first', '先に署名してください'));
    if (p.isTooSimple()) return setErr(tt('簽名過於簡單，請以正楷書寫完整姓名', 'The signature is too simple. Please print your full name clearly.', '署名が簡単すぎます。氏名を楷書でご記入ください。'));
    if (info.isMinor) {
      if (!g || g.isEmpty()) return setErr(tt('請法定代理人簽名', 'The legal guardian must sign', '法定代理人の署名が必要です'));
      if (g.isTooSimple()) return setErr(tt('法定代理人簽名過於簡單，請以正楷書寫完整姓名', 'The legal guardian\'s signature is too simple. Please print the full name clearly.', '法定代理人の署名が簡単すぎます。氏名を楷書でご記入ください。'));
    }
    setBusy(true);
    try {
      await memberClient.post(`/course-contract-sign/${token}`, {
        agreed: true,
        portraitSignature: p.toDataURL(),
        guardianSignature: info.isMinor ? g.toDataURL() : null,
      });
      setStatus('success');
    } catch (e) {
      setErr(e.response?.data?.message || tt('簽署失敗，請再試一次', 'Signing failed. Please try again.', '署名に失敗しました。もう一度お試しください。'));
    } finally { setBusy(false); }
  };

  const s = {
    page: { width: '100%', minHeight: '100vh', background: '#F7F3F3', display: 'flex', justifyContent: 'center', padding: '24px 16px', boxSizing: 'border-box' },
    box: { width: '100%', maxWidth: 480 },
    logo: { textAlign: 'center', fontWeight: 700, fontSize: 18, color: '#8B1A1A', marginBottom: 18 },
    card: { background: '#fff', borderRadius: 14, border: '0.5px solid #E8D5D5', padding: 18, marginBottom: 16 },
    scroll: { maxHeight: 220, overflowY: 'auto', fontSize: 13, lineHeight: 1.7, color: '#333', whiteSpace: 'pre-wrap', background: '#FBF5F5', borderRadius: 10, padding: 14, border: '0.5px solid #F0E4E4' },
    h: { fontSize: 12, fontWeight: 600, color: '#8B1A1A', margin: '14px 0 6px' },
    btn: { width: '100%', height: 46, borderRadius: 10, background: '#8B1A1A', color: '#fff', border: 'none', fontSize: 14, fontWeight: 500, cursor: 'pointer' },
    row: { display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '5px 0', borderBottom: '0.5px solid #f3e9e9', gap: 12 },
  };
  const Shell = ({ children }) => <div style={s.page}><div style={s.box}><div style={s.logo}>{tt('紅石攀岩館 RedRock Climbing', 'RedRock Climbing Gym', 'RedRock クライミングジム')}</div>{children}</div></div>;

  if (status === 'loading') return <Shell><div style={{ textAlign: 'center', padding: 60, color: '#999' }}>{tt('載入中...', 'Loading...', '読み込み中...')}</div></Shell>;
  if (status === 'error') return <Shell><div style={{ ...s.card, textAlign: 'center' }}><div style={{ fontSize: 36 }}>⚠️</div><div style={{ fontSize: 14, color: '#A32D2D', lineHeight: 1.6, textAlign: 'left' }}>{err}</div></div></Shell>;
  if (status === 'success') return <Shell><div style={{ ...s.card, textAlign: 'center' }}><div style={{ fontSize: 40 }}>✅</div><div style={{ fontWeight: 600, fontSize: 16, margin: '8px 0' }}>{tt('簽署完成，謝謝您！', 'Signed. Thank you!', '署名が完了しました。ありがとうございます！')}</div><div style={{ fontSize: 13, color: '#888', lineHeight: 1.6, textAlign: 'left' }}>{tt('新的課程服務同意書已寄到您的 Email（請留意垃圾信件匣）。', 'The new Course Service Agreement has been sent to your email (please check your spam folder).', '新しいコースサービス同意書をメールでお送りしました（迷惑メールフォルダもご確認ください）。')}</div></div></Shell>;

  return (
    <Shell>
      <div style={{ fontSize: 13, color: '#666', marginBottom: 14, lineHeight: 1.6 }}>{tt(<>請確認以下課程資料，閱讀合約條款後於下方簽名，即完成<strong>課程服務同意書</strong>簽署。</>, <>Please check the course details below, read the contract terms, and sign below to complete the <strong>Course Service Agreement</strong>.</>, <>以下のコース情報をご確認の上、契約条項をお読みいただき、下欄に署名すると<strong>コースサービス同意書</strong>の署名が完了します。</>)}</div>
      <div style={s.card}>
        <div style={s.row}><span style={{ color: '#888' }}>{tt('學員', 'Student', '受講生')}</span><b>{info.studentName}</b></div>
        {info.isMinor && info.guardianName && <div style={s.row}><span style={{ color: '#888' }}>{tt('法定代理人', 'Legal Guardian', '法定代理人')}</span><b>{info.guardianName}</b></div>}
        <div style={s.row}><span style={{ color: '#888' }}>{tt('課程', 'Course', 'コース')}</span><b style={{ textAlign: 'right' }}>{info.courseName}</b></div>
        <div style={s.row}><span style={{ color: '#888' }}>{tt('期間', 'Period', '期間')}</span><span>{info.startDate} ～ {info.endDate}</span></div>
        <div style={s.row}><span style={{ color: '#888' }}>{tt('上課時間', 'Class Time', '授業時間')}</span><span>{weekdaysText(info.weekdays)}{info.startTime}～{info.endTime}{tt(`（共 ${info.totalSessions} 堂）`, ` (${info.totalSessions} sessions)`, `（全${info.totalSessions}回）`)}</span></div>
        <div style={{ ...s.row, borderBottom: 'none' }}><span style={{ color: '#888' }}>{tt('課程費用', 'Course Fee', 'コース料金')}</span><span>NT$ {Number(info.fee || 0).toLocaleString()}{tt('（', ' (', '（')}{PM[info.paymentMethod] ? PM[info.paymentMethod]() : (info.paymentMethod || '—')}{tt('）', ')', '）')}</span></div>
      </div>

      <div style={s.card}>
        <div style={{ ...s.h, marginTop: 0 }}>{tt('一、課程服務同意書條款', '1. Course Service Agreement Terms', '一、コースサービス同意書の条項')}</div>
        <div style={s.scroll}>{(getMemberLang() === 'en' ? info.termsTextEn : getMemberLang() === 'ja' ? info.termsTextJa : '') || info.termsText}</div>
        {!info.skipSignature && <>
          <div style={s.h}>{tt('二、肖像權授權同意聲明', '2. Portrait Rights Authorization', '二、肖像権使用同意声明')}</div>
          <div style={{ ...s.scroll, maxHeight: 150 }}>{tt(PORTRAIT_ZH, PORTRAIT_EN, PORTRAIT_JA)}</div>
        </>}
      </div>

      <div style={s.card}>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: '#555', marginBottom: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} style={{ marginTop: 2, width: 16, height: 16, flexShrink: 0 }} />
          {tt(`本人已閱讀並同意上述課程服務同意書條款${info.skipSignature ? '' : '與肖像權授權聲明'}。`, `I have read and agree to the Course Service Agreement terms above${info.skipSignature ? '' : ' and the portrait rights authorization'}.`, `上記のコースサービス同意書の条項${info.skipSignature ? '' : 'および肖像権使用同意声明'}を読み、同意します。`)}
        </label>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{tt(`學員${info.isMinor ? '（未成年，可由法定代理人代為簽署）' : ''}簽名：`, `Student${info.isMinor ? ' (minor; may be signed by the legal guardian)' : ''} signature:`, `受講生${info.isMinor ? '（未成年の場合は法定代理人による代理署名可）' : ''}の署名：`)}</div>
        <SignaturePad ref={portraitRef} height={150} />
        <button onClick={() => portraitRef.current?.clear()} style={{ marginTop: 6, fontSize: 12, color: '#8B1A1A', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>{tt('清除重簽', 'Clear and re-sign', '消して署名し直す')}</button>
        {info.isMinor && <>
          <div style={{ fontSize: 12, color: '#888', margin: '14px 0 6px' }}>{tt('法定代理人簽名：', 'Legal guardian signature:', '法定代理人の署名：')}</div>
          <SignaturePad ref={guardianRef} height={150} />
          <button onClick={() => guardianRef.current?.clear()} style={{ marginTop: 6, fontSize: 12, color: '#8B1A1A', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>{tt('清除重簽', 'Clear and re-sign', '消して署名し直す')}</button>
        </>}
      </div>
      {err && <div style={{ color: '#A32D2D', fontSize: 12, marginBottom: 10 }}>{err}</div>}
      <button onClick={submit} disabled={busy} style={s.btn}>{busy ? tt('送出中...', 'Submitting...', '送信中...') : tt('確認簽署', 'Confirm and Sign', '署名を確定')}</button>
      <div style={{ fontSize: 11, color: '#bbb', marginTop: 10 }}>{tt('⚠ 簽署後，館方將重新產生合約並寄至您的 Email；先前的合約將作廢。', '⚠ After signing, the gym will regenerate the contract and email it to you; the previous contract will be voided.', '⚠ 署名後、ジムが契約書を再作成してメールでお送りします。以前の契約書は無効となります。')}</div>
    </Shell>
  );
}
