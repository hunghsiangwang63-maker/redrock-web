// 聖誕節（2026-12-21～12-27；收件匣顯示到 2027-01-03）。素材放 public/christmas/（3D 紅寶石吉祥物；圖檔缺失時沒有程式繪製的備用圖形，該處不顯示）。
// 句子與貼紙 id 必須與後端 config/thanksCards.js 的 SEASONS.christmas 一致。
import { tt } from '../utils/memberI18n';

const C = { red:'#B3202A', redD:'#7E1620', green:'#1F6B45', gold:'#E8B33A', cream:'#FFF6EA', ink:'#4A2226', snow:'#EAF2FF' };

// ── 感謝卡片句子（使用者 2026-11-30 確認；id 與後端一致；TOP 三語不翻）──
const PHRASES = {
  x1: () => tt('謝謝你，有你真好！', 'Thank you — so glad you are here!', 'ありがとう、あなたがいてよかった！'),
  x2: () => tt('感謝你這一年的陪伴與鼓勵！', 'Thanks for your company and encouragement this year!', '今年も寄り添って励ましてくれてありがとう！'),
  x3: () => tt('謝謝你教我攀岩！', 'Thanks for teaching me to climb!', 'クライミングを教えてくれてありがとう！'),
  x4: () => tt('感謝你的照顧與幫助！', 'Thanks for your care and help!', '気にかけて助けてくれてありがとう！'),
  x5: () => tt('一起爬的日子好開心！', 'So happy climbing together!', '一緒に登る日々が楽しい！'),
  x6: () => tt('你是我最棒的岩友！', 'You are my best climbing buddy!', '最高のクライミング仲間！'),
  x7: () => tt('聖誕快樂，新的一年繼續一起爬！', 'Merry Christmas — let\'s keep climbing next year!', 'メリークリスマス、来年も一緒に登ろう！'),
  x8: () => tt('祝你聖誕快樂，天天平安！', 'Merry Christmas, stay safe!', 'メリークリスマス、毎日無事で！'),
  x9: () => tt('聖誕快樂！願你的新年一路向上！', 'Merry Christmas! May your new year go higher and higher!', 'メリークリスマス！新しい年もどんどん上へ！'),
  x10: () => tt('聖誕老公公說：你今年很努力！', 'Santa says you worked hard this year!', 'サンタさんが言ってるよ、今年もよくがんばったね！'),
  x11: () => tt('願你的聖誕襪裝滿好手點與好運！', 'May your stocking be full of good holds and good luck!', '靴下がいいホールドと幸運でいっぱいになりますように！'),
  x12: () => tt('今年最好的聖誕禮物，就是認識你！', 'The best gift this year is knowing you!', '今年一番のプレゼントは、あなたに出会えたこと！'),
  x13: () => tt('聖誕快樂，願你平安落地、天天開心！', 'Merry Christmas — safe landings and happy days!', 'メリークリスマス、安全に着地して毎日楽しく！'),
  x14: () => tt('暖暖的冬天，一起去爬牆吧！', 'A cozy winter — let\'s go climbing together!', 'あったかい冬、一緒に登りに行こう！'),
  x15: () => tt('今年的 TOP，聖誕老公公幫你收！', 'Santa is saving your TOP this year!', '今年のTOPはサンタさんが見ています！'),
  x16: () => tt('願你今年的路線，都是 Flash！', 'May all your routes be flashes this year!', '今年のルートがすべてフラッシュになりますように！'),
  x17: () => tt('放手爬，保護交給我！', 'Let go and climb — I\'ve got your belay!', '思い切って登って、ビレイは任せて！'),
  x18: () => tt('今天的你比昨天更強！', 'You\'re stronger than yesterday!', '昨日より強くなってるよ！'),
  x19: () => tt('卡關沒關係，休息一下再來！', 'Stuck? Rest a bit and try again!', '行き詰まったら、少し休んでもう一度！'),
  x20: () => tt('手抓緊，心放鬆，加油！', 'Grip tight, stay relaxed — go!', '手はしっかり、心はリラックス、がんばれ！'),
  x21: () => tt('下一條 TOP 就是你的！', 'Your next TOP is coming!', '次のTOPはあなたのもの！'),
  x22: () => tt('你笑著爬的樣子最棒！', 'You look best climbing with a smile!', '笑顔で登る姿が一番素敵！'),
  x23: () => tt('願你抓到的每個點，都像禮物一樣驚喜！', 'May every hold you grab feel like a surprise gift!', 'つかむホールドが全部プレゼントみたいにうれしいものでありますように！'),
  x24: () => tt('像雪花一樣輕盈，輕鬆登頂！', 'Light as a snowflake — float to the top!', '雪の結晶みたいに軽やかに、トップまで！'),
  x25: () => tt('跳向下一個點，我在下面接你！', 'Dyno to the next hold — I\'ll be here to catch you!', '次のホールドに跳んで、下で待ってるよ！'),
  x26: () => tt('掉下來只是重來一次，再來！', 'A fall is just a reset — go again!', '落ちてもリセット、もう一回！'),
};

const tileStyle = (f, fi) => {
  const base = { position:'relative', borderRadius:18, minHeight:62, padding:'12px 8px', textAlign:'center', cursor:'pointer', transition:'all .15s' };
  if (f.highlight && fi === 0) return { ...base, background:'linear-gradient(160deg,#C62832 0%,#8F1822 100%)', border:'none', boxShadow:'0 4px 10px rgba(143,24,34,.4), inset 0 1px 0 rgba(255,255,255,.25)' };
  if (f.highlight) return { ...base, background:'linear-gradient(160deg,#2E8B5A 0%,#1F6B45 100%)', border:'none', boxShadow:'0 4px 10px rgba(31,107,69,.4), inset 0 1px 0 rgba(255,255,255,.3)' };
  return { ...base, background:'linear-gradient(180deg,#FFFFFF 0%,#EEF3FB 100%)', border:'1px solid #D5E0F2', boxShadow:'0 2px 8px rgba(40,60,110,.15)' };
};

const christmas = {
  key: 'christmas',
  start: '2026-12-21', end: '2026-12-27', inboxEnd: '2027-01-03',   // 與後端 config/thanksCards.js 的 SEASONS 一致
  base: '/christmas',
  stickerShadow: 'drop-shadow(0 2px 3px rgba(20,30,70,.3))',
  colors: { brown: C.redD, ink: C.ink, red: C.red, inboxTitle: C.redD },
  assets: { heroBg: 'hero-bg', loginBg: 'hero-bg2', welcomeBg: 'welcome-bg', cardBg: 'card-bg', ground: 'ground', mascotLeft: 'mascot', mailer: 'envelope', sent: 'mascot4', peek: 'mascot6', peekFallback: 'mascot2' },
  text: {
    title: () => tt('聖誕節快樂！', 'Merry Christmas!', 'メリークリスマス！'),
    sub: () => tt('感謝有你，一起放手爬！', 'Thankful for you — keep climbing!', 'ありがとう、これからも一緒に！'),
    script: 'Merry Christmas',
    greeting: () => tt('🎄 感謝有你，一起放手爬！紅石攀岩祝你聖誕快樂', '🎄 Thankful for you — happy climbing! Merry Christmas from RedRock', '🎄 ありがとう、一緒に登ろう！紅石クライミングよりメリークリスマス'),
    cardTitle: () => tt('感謝您一路相伴', 'Thank you for climbing with us', 'いつもありがとうございます'),
    cardLines: () => [tt('這一年有你的支持，紅石才能一起長大。', 'Your support helped RedRock grow this year.', '今年もご利用いただき、ありがとうございました。'),
                      tt('聖誕佳節，祝你天天爬得開心！', 'Wishing you happy climbing this Christmas!', 'クリスマスも、楽しいクライミングを！')],
    peekLines: () => [tt('感謝有你！', 'Thank you!', 'ありがとう！'), tt('一起放手爬！', "Let's climb!", '一緒に登ろう！'), tt('聖誕快樂', 'Merry Christmas', 'メリークリスマス')],
  },
  banner: {
    home: { bg: 'heroBg', ratio: '2 / 1', mascotW: 23, sub: true, script: true, titleSize: 7.6, margin: '12px 16px 0' },
    login: { bg: 'loginBg', ratio: '2172 / 724', mascotW: 25, sub: false, script: false, titleSize: 6.4, titleTop: '36%', margin: '0 -6px 10px', shadow: '0 8px 22px rgba(20,30,70,.4)' },
    fallbackBg: 'linear-gradient(135deg,#1B2A5C 0%,#2D4A8A 55%,#7E1620 100%)', baseBg: '#1B2A5C', border: '1.5px solid #3A4F8C', shadow: '0 8px 20px rgba(20,30,70,.4)',
    titleColor: '#FFFFFF', titleShadow: '0 2px 0 #8F1822, 0 0 8px rgba(143,24,34,.6)', subColor: '#FFF3DA', subShadow: '0 1px 0 #8F1822',
    scriptColor: '#F6D777', scriptShadow: '0 1px 3px rgba(0,0,0,.5)', mascotShadow: 'drop-shadow(0 4px 6px rgba(20,30,70,.4))',
    langScale: { en: { title: 0.66, sub: 2.7 }, ja: { title: 0.84, sub: 3, script: 5 } },
  },
  card: {
    ratio: '1000 / 333', shadow: '0 4px 14px rgba(126,22,32,.25)',
    mailerSize: 70, mailerPos: { right: 8, top: 12, transform: 'rotate(-6deg)' },
    fallbackBg: 'linear-gradient(135deg,#FFF9EC 0%,#FBE3D8 100%)', fallbackBorder: '1.5px dashed #B3202A',
  },
  cta: { style: { marginTop:12, width:'100%', height:48, borderRadius:24, border:'none', background:'linear-gradient(180deg,#D93A44 0%,#B3202A 55%,#8F1822 100%)', color:'#fff', fontSize:16, fontWeight:800, letterSpacing:.5, cursor:'pointer', textShadow:'0 1px 2px rgba(80,0,0,.45)', boxShadow:'0 6px 14px rgba(179,32,42,.4), inset 0 1px 0 rgba(255,255,255,.4)' },
         replyBg: 'linear-gradient(90deg,#D93A44,#8F1822)' },
  falling: { items: ['snow1', 'snow2', 'snow3', 'snow1', 'star1', 'snow2', 'snowball', 'snow3'], rotate: true, sway: 10, speed: 2, shadow: 'drop-shadow(0 1px 2px rgba(20,30,70,.25))' },
  flyer: { frames: ['sleigh1', 'sleigh2'], frameRatio: '2 / 1', faces: 'left', widthA: 150, widthB: 112, trail: { length: 150 }, shadow: 'drop-shadow(0 3px 5px rgba(20,30,70,.35))' },   // 雪橇（圖朝左；兩格同圖，沒有拍翅）
  ground: { homeOnly: true, fallbackStickers: { left: [['gift', 34], ['holly', 26]], right: [['star', 28], ['gift', 30]] } },
  tiles: { style: tileStyle, labelColor: '#7E1620', labelShadow: '0 1px 2px rgba(255,255,255,.6)',
    deco: [{ index: 0, sticker: 'holly', pos: { left: -8, top: -10 } }, { index: 3, sticker: 'star', pos: { right: -9, bottom: -8 } }], decoSize: 26 },
  cards: {
    phrases: PHRASES,
    groups: [{ label: () => tt('祝福與感謝', 'Wishes & thanks', '祝福と感謝'), ids: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9', 'x10', 'x11', 'x12', 'x13', 'x14'] },
             { label: () => tt('打氣（攀岩哏）', 'Cheer-ups (climbing talk)', '応援（クライミング用語）'), ids: ['x15', 'x16', 'x17', 'x18', 'x19', 'x20', 'x21', 'x22', 'x23', 'x24', 'x25', 'x26'] }],
    stickers: ['gift', 'bells', 'candycane', 'gingerbread', 'cocoa', 'mittens', 'tree', 'stocking', 'snowman', 'reindeer', 'penguin', 'snowglobe', 'ornament', 'star', 'wreath', 'candle', 'holly', 'cabin'],
    stickerFallback: () => null,
    face: { bg: 'linear-gradient(135deg,#FFF9EC 0%,#FBE3D8 100%)', border: '1.5px dashed #B3202A', shadow: '0 3px 10px rgba(126,22,32,.2)', toColor: '#8F1822' },
  },
};
export default christmas;
