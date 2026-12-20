import { t } from '../utils/memberI18n';

/** 簽名欄下方備註：這份簽名也會用在「簽到表暨保險名冊」（賽事沒有保險時由呼叫端不顯示）。 */
export default function InsuranceSigNote({ style }) {
  return <div style={{ fontSize: 12, color: '#854F0B', background: '#FAEEDA', borderRadius: 6, padding: '4px 8px', marginTop: 6, ...style }}>{t('此簽名同時用於保險簽名（簽到表暨保險名冊）')}</div>;
}
