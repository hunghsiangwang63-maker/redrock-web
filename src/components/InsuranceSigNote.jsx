import { t } from '../utils/memberI18n';

/** 簽名欄下方備註：這份簽名也會用在保險文件。
 *  kind 預設＝比賽（簽到表暨保險名冊）；kind='member'＝會員入場文件簽署（日後體驗課程等活動的保險要保書會取用這份簽名）。 */
export default function InsuranceSigNote({ style, kind }) {
  const txt = kind === 'member' ? '此簽名也會用於您日後參加體驗課程等活動之保險要保書（保險文件）' : '此簽名同時用於保險簽名（簽到表暨保險名冊）';
  return <div style={{ fontSize: 12, color: '#854F0B', background: '#FAEEDA', borderRadius: 6, padding: '4px 8px', marginTop: 6, textAlign: 'left', ...style }}>{t(txt)}</div>;
}
