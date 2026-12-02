// 端午節（2027 端午＝06-09；外觀 2027-06-02～06-13）。素材放 public/duanwu/（西湖雷峰塔＋龍舟＋白蛇傳元素，3D 紅寶石吉祥物）。
// 不做感謝卡片（沒有送卡、沒有收件匣）；沒有程式繪製的備用圖形，缺圖的位置不顯示。
// 試做版（2026-12-02）：吉祥物只有 E（撐傘石橋）與 F（抱白蛇雄黃酒壺）、貼紙＝白蛇傳 9 款＋傳統端午 6 款（肉粽、鹼粽、香包、龍舟、艾草、小鼓）；不做飄落物與祝福卡；飛行白蛇兩格拍尾。
import { tt } from '../utils/memberI18n';

const C = { green:'#1F6B45', greenD:'#14452D', red:'#B3202A', gold:'#E8B33A', ink:'#23402F', cream:'#F4FBF3' };

const tileStyle = (f, fi) => {
  const base = { position:'relative', borderRadius:18, minHeight:62, padding:'12px 8px', textAlign:'center', cursor:'pointer', transition:'all .15s' };
  if (f.highlight && fi === 0) return { ...base, background:'linear-gradient(160deg,#2E8B5A 0%,#1F6B45 100%)', border:'none', boxShadow:'0 4px 10px rgba(31,107,69,.4), inset 0 1px 0 rgba(255,255,255,.3)' };
  if (f.highlight) return { ...base, background:'linear-gradient(160deg,#D93A44 0%,#B3202A 100%)', border:'none', boxShadow:'0 4px 10px rgba(179,32,42,.4), inset 0 1px 0 rgba(255,255,255,.3)' };
  return { ...base, background:'linear-gradient(180deg,#FFFFFF 0%,#EDF7EE 100%)', border:'1px solid #CFE4D2', boxShadow:'0 2px 8px rgba(30,90,60,.15)' };
};

const duanwu = {
  key: 'duanwu',
  start: '2027-06-02', end: '2027-06-13', inboxEnd: '2027-06-13',
  base: '/duanwu',
  stickerShadow: 'drop-shadow(0 2px 3px rgba(20,60,40,.3))',
  colors: { brown: C.greenD, ink: C.ink, red: C.red, inboxTitle: C.greenD, welcomeText: '#14452D', welcomeShadow: '0 1px 0 rgba(255,255,255,.8)' },   // 歡迎橫幅左側底圖偏亮，文字用深綠
  assets: { heroBg: 'hero-bg', loginBg: 'hero-bg2', welcomeBg: 'welcome-bg', cardBg: null, ground: 'ground', mascotLeft: 'mascot', mailer: 'mascot5', sent: 'mascot5', peekFallback: 'mascot2' },
  text: {
    title: () => tt('端午安康！', 'Happy Dragon Boat Festival!', '端午の節句おめでとう！'),
    sub: () => tt('粽香飄飄，一起放手爬！', 'Zongzi season — keep climbing!', 'ちまきの香り、一緒に登ろう！'),
    script: 'Dragon Boat Festival',
    greeting: () => tt('🎋 端午安康！紅石攀岩祝你平安順利', '🎋 Happy Dragon Boat Festival from RedRock', '🎋 端午の節句おめでとう！紅石クライミングより'),
    cardTitle: () => tt('端午安康', 'Happy Dragon Boat Festival', '端午の節句'),
    cardLines: () => [tt('艾草香、粽葉飄，祝你平安健康。', 'Wishing you health and good fortune this festival.', '健康と無事を願っています。'),
                      tt('連假期間，歡迎來紅石放手爬！', 'Come climb with us over the holiday!', '連休は紅石でクライミングを！')],
    peekLines: () => [tt('端午安康！', 'Happy Festival!', '端午おめでとう！'), tt('一起放手爬！', "Let's climb!", '一緒に登ろう！'), tt('來顆粽子？', 'Zongzi?', 'ちまきどう？')],
  },
  banner: {
    home: { bg: 'heroBg', ratio: '2 / 1', mascotW: 23, sub: true, script: true, titleSize: 7.6, margin: '12px 16px 0' },
    login: { bg: 'loginBg', ratio: '2172 / 724', mascotW: 25, sub: false, script: false, titleSize: 6.4, titleTop: '36%', margin: '0 -6px 10px', shadow: '0 8px 22px rgba(20,60,40,.35)' },
    fallbackBg: 'linear-gradient(135deg,#9BD3A8 0%,#3E9A66 55%,#1F6B45 100%)', baseBg: '#BFE3C8', border: '1.5px solid #9CCBA6', shadow: '0 8px 20px rgba(20,60,40,.35)',
    titleColor: '#FFFFFF', titleShadow: '0 2px 0 #14452D, 0 0 8px rgba(20,70,45,.75)', subColor: '#FFF8E0', subShadow: '0 1px 0 #14452D, 0 0 5px rgba(20,70,45,.7)',
    scriptColor: '#F6D777', scriptShadow: '0 1px 3px rgba(20,60,40,.7)', mascotShadow: 'drop-shadow(0 4px 6px rgba(20,60,40,.4))',
    langScale: { en: { title: 0.55, sub: 2.7 }, ja: { title: 0.78, sub: 3, script: 5 } },
  },
  card: {
    enabled: false,   // 這一季不做祝福／感謝卡片（使用者 2026-12-02 決定）
    ratio: '1000 / 305', shadow: '0 4px 14px rgba(20,80,50,.2)',
    mailerSize: 64, mailerPos: { right: 8, bottom: 4 },
    fallbackBg: 'linear-gradient(135deg,#F4FBF3 0%,#DDF0DF 100%)', fallbackBorder: '1.5px dashed #5FAE7C',
  },
  cta: { style: { marginTop:12, width:'100%', height:48, borderRadius:24, border:'none', background:'linear-gradient(180deg,#3FA66B 0%,#1F6B45 100%)', color:'#fff', fontSize:16, fontWeight:800, cursor:'pointer' }, replyBg: 'linear-gradient(90deg,#3FA66B,#1F6B45)' },
  falling: { enabled: false },   // 這一季不做飄落物（使用者 2026-12-02 決定）
  flyer: { frames: ['snake1', 'snake2'], frameRatio: '900 / 199', faces: 'left', widthA: 170, widthB: 124, shadow: 'drop-shadow(0 3px 5px rgba(20,60,40,.3))' },   // 飛行白蛇（圖朝左，兩格＝尾巴上翹／下擺，輪流顯示＝拍尾；真透明 PNG，水花雲霧半透明）
  ground: { homeOnly: true, fallbackStickers: { left: [['lotus', 30]], right: [['boat', 34]] } },
  tiles: { style: tileStyle, labelColor: '#14452D', labelShadow: '0 1px 2px rgba(255,255,255,.7)',
    deco: [{ index: 0, sticker: 'zongzi', pos: { left: -8, top: -10 } }, { index: 3, sticker: 'umbrella', pos: { right: -9, bottom: -8 } },
           { index: 4, sticker: 'sachet', pos: { left: -8, bottom: -8 } }, { index: 7, sticker: 'aicao', pos: { right: -8, top: -10 } }], decoSize: 26 },
  cards: { phrases: {}, groups: [], stickers: [], stickerFallback: () => null,
    face: { bg: 'linear-gradient(135deg,#F4FBF3 0%,#DDF0DF 100%)', border: '1.5px dashed #5FAE7C', shadow: '0 3px 10px rgba(20,80,50,.18)', toColor: '#1F6B45' } },
};
export default duanwu;
