// AIなし: AIを使わずに、辞書の言葉で連想を広げる仕組みと、ジェスチャー → ムードの対応表
//
// 話題がばらけないよう、いつも「近い言葉」を軸にして、次の4つを組み合わせる。
//   つながり   … 辞書 (lexicon.js) の言葉のネットワークをたどる（温泉 → 浴衣 → 花火）
//   ずらし     … 時間・大きさ・五感・問いなどの切り口で見方を変える（100年後の温泉）
//   かけあわせ … 近い言葉と組み合わせる（雪景色の温泉）。遠い言葉とぶつけるのは「意外な」と頼まれたときだけ
//   具体化     … だれと・いつ・どこで・何にする、を足していく（家族と / 物語にする）
// 長押しのメニュー（ひとこと指示・まわりと混ぜる・作り直す）は、文章や近くの言葉を手がかりに選ぶ。
// 最近出した言葉と切り口は覚えておき、まだ出していないものを優先する。
import { CONCEPTS, DOMAINS, WORDS } from './lexicon.js?v=19';

export { DOMAINS };

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const norm = (s) => s.replace(/[\s　・、。]/g, '');
const len = (s) => [...s].length;

// ---------- 最近出したものの記憶（ブラウザを閉じても残る） ----------
const RECENT_KEY = 'kikkake.recent.v1';
const RECENT_MAX = 500;
const store = typeof localStorage !== 'undefined' ? localStorage : null;
let recent = [];
try { recent = JSON.parse(store?.getItem(RECENT_KEY) || '[]'); } catch { recent = []; }
let saveTimer = null;

function touch(key) {
  const i = recent.indexOf(key);
  if (i >= 0) recent.splice(i, 1);
  recent.push(key);
  if (recent.length > RECENT_MAX) recent.splice(0, recent.length - RECENT_MAX);
  if (store && !saveTimer) {
    saveTimer = setTimeout(() => { saveTimer = null; try { store.setItem(RECENT_KEY, JSON.stringify(recent)); } catch {} }, 400);
  }
}

/** まだ出していないものを先に、出したことがあるものは古い順に並べる */
function freshFirst(arr, keyOf = (x) => x) {
  const at = new Map(recent.map((k, i) => [k, i]));
  return shuffled(arr).sort((a, b) => (at.get(keyOf(a)) ?? -1) - (at.get(keyOf(b)) ?? -1));
}

// ---------- ジェスチャー → ムード ----------
const DIRS = [
  // 角度(度, 右=0, 下=90) の中心順
  { key: 'right', chip: '冒険', words: '前へ進む・冒険・外の世界', domains: ['旅', 'からだ', 'まちと乗りもの'] },
  { key: 'down-right', chip: 'ものづくり', words: '手を動かす・ものづくり・工夫', domains: ['つくる', '仕事と学び'] },
  { key: 'down', chip: '暮らし', words: '足もと・毎日の暮らし・土と根っこ', domains: ['暮らし', '食べもの', 'まちと乗りもの'] },
  { key: 'down-left', chip: 'ひとやすみ', words: '休む・おうち時間・ほっとする', domains: ['暮らし', '食べもの', '季節と行事'] },
  { key: 'left', chip: 'なつかしさ', words: 'ふりかえる・なつかしさ・思い出', domains: ['人と気持ち', '音と遊び', '季節と行事'] },
  { key: 'up-left', chip: 'あこがれ', words: 'あこがれ・やさしい気持ち・大切な人', domains: ['人と気持ち', '自然', 'ふしぎと物語'] },
  { key: 'up', chip: '夢', words: '空を見上げる・未来・夢', domains: ['未来と宇宙', '自然', 'ふしぎと物語'] },
  { key: 'up-right', chip: '挑戦', words: '挑戦・旅立ち・新しい世界', domains: ['旅', '未来と宇宙', 'からだ'] },
];

/**
 * ストロークの特徴 → ムード
 * @param {{kind:'swipe'|'circle'|'tap', dx?:number, dy?:number, len?:number, dur?:number}} s
 */
export function moodFromStroke(s) {
  if (s.kind === 'tap') {
    const domain = pick(Object.keys(DOMAINS));
    return { chips: ['ひとつぶ'], words: '小さなひらめき・ふと気になったもの', domains: [domain], hue: Math.floor(Math.random() * 360) };
  }
  if (s.kind === 'circle') {
    return { chips: ['集まる'], words: 'まるい・包みこむ・人が集まる場所', domains: ['人と気持ち', '暮らし', '音と遊び', '季節と行事'], hue: 335 };
  }
  const deg = (Math.atan2(s.dy, s.dx) * 180 / Math.PI + 360) % 360;
  const dir = DIRS[Math.round(deg / 45) % 8];
  const chips = [dir.chip];
  const domains = dir.domains.slice();
  let words = dir.words;
  const speed = s.len / Math.max(s.dur, 1); // px/ms
  const wiggle = s.len / Math.max(Math.hypot(s.dx, s.dy), 1);
  if (wiggle > 1.45) { chips.push('あそび心'); words += '・あそび心・ゆらゆら'; domains.push('ふしぎと物語', '音と遊び'); }
  else if (speed > 1.3) { chips.push('いきおい'); words += '・いきおい・刺激'; domains.push('からだ'); }
  else if (speed < 0.35) { chips.push('じっくり'); words += '・おだやか・じっくり'; domains.push('暮らし'); }
  // flavor: テーマがあるとき、小さなAIに添える気分（1語だけ。言葉を並べると、テーマより気分が勝ってしまう）
  return { chips, words, flavor: dir.chip, domains: [...new Set(domains)], hue: Math.round(deg + 20) % 360 };
}

/** ムードに合うジャンルを1つ選ぶ（4回に1回は、ほかのジャンルから） */
export function pickDomain(mood) {
  return Math.random() < 0.75 ? pick(mood.domains) : pick(Object.keys(DOMAINS));
}

// ---------- ずらし: 見方を変える切り口 ----------
// [グループ, 絵文字, つくり方, 使える種類（省略＝どんな言葉にも使える）]
// 4つめ: 合う言葉の種類（なければどれでも）。5つめ: 合うジャンル（「ラーメンを育てる」「お酒を数える」のようにならないよう、動きや感覚の切り口はジャンルをしぼる）
const NOT_FOOD = ['旅', '自然', 'いきもの', '音と遊び', 'つくる', '暮らし', '未来と宇宙', 'まちと乗りもの', 'ふしぎと物語', '季節と行事'];
const TWISTS = [
  ['time', '🌙', (x) => `真夜中の${x}`], ['time', '🌅', (x) => `夜明けの${x}`], ['time', '🧒', (x) => `子どものころの${x}`, 'tpahe'],
  ['time', '☔', (x) => `雨の日の${x}`, 'tpah'], ['time', '🎌', (x) => `年に一度の${x}`, 'tpaf'], ['time', '⏱️', (x) => `5分だけの${x}`, 'ape'],
  ['time', '🗓️', (x) => `週末の${x}`, 'tpa'],

  ['scale', '🏔️', (x) => `巨大な${x}`, 'tphe'], ['scale', '🏙️', (x) => `街じゅうが${x}`, 'ae'], ['scale', '🌍', (x) => `世界の${x}`],
  ['scale', '🏠', (x) => `わが家の${x}`, 'tpae'], ['scale', '🪴', (x) => `${x}のある暮らし`, 't'],

  // flip: ふだんとちがう見方。「意外な」「逆に」と頼まれたときだけ使う
  ['flip', '🚫', (x) => `${x}のない世界`], ['flip', '🙃', (x) => `さかさまの${x}`, 'tpe'], ['flip', '🙅', (x) => `${x}が苦手な人`, 'tpahe'],
  ['flip', '🫥', (x) => `見えない${x}`, 'tph'], ['flip', '💬', (x) => `しゃべる${x}`, 'th'], ['flip', '🪽', (x) => `空飛ぶ${x}`, 'tph'],
  ['flip', '❌', (x) => `${x}禁止の日`, 'tahe'], ['flip', '🤫', (x) => `ひみつの${x}`], ['flip', '🕰️', (x) => `100年後の${x}`], ['flip', '🦕', (x) => `大昔の${x}`],
  ['flip', '🔬', (x) => `世界一小さな${x}`, 'tphe'], ['flip', '👝', (x) => `ポケットに入る${x}`, 'th'], ['flip', '💨', (x) => `${x}が消えたら？`],

  ['sense', '👂', (x) => `${x}の音`, 'tpae', NOT_FOOD], ['sense', '👃', (x) => `${x}の匂い`, 'tpahe'], ['sense', '✋', (x) => `${x}の手ざわり`, 'th', ['自然', 'いきもの', 'つくる', '暮らし']],
  ['sense', '🎨', (x) => `${x}の色`, 'tpe'], ['sense', '👅', (x) => `${x}の味`, 't', ['食べもの']], ['sense', '💭', (x) => `${x}の思い出`],

  ['who', '🏅', (x) => `${x}名人`, 'ta'], ['who', '🎓', (x) => `${x}はかせ`, 'tahe'], ['who', '🌱', (x) => `はじめての${x}`],
  ['who', '🎒', (x) => `ひとりきりの${x}`, 'tpae'], ['who', '👯', (x) => `${x}好きの集まり`, 'tah'], ['who', '🧓', (x) => `おじいちゃんの${x}`, 'tpa'],
  ['who', '👶', (x) => `赤ちゃんと${x}`, 'pa'],

  ['do', '🎁', (x) => `${x}を贈る`, 't', ['食べもの', 'つくる', '暮らし', '季節と行事']], ['do', '🧺', (x) => `${x}を集める`, 't', NOT_FOOD], ['do', '🧑‍🏫', (x) => `${x}を教える`, 'a'],
  ['do', '📓', (x) => `${x}を記録する`], ['do', '🔧', (x) => `${x}を直す`, 't', ['つくる', '暮らし', 'まちと乗りもの']], ['do', '🪴', (x) => `${x}を育てる`, 'th', ['自然', 'いきもの']],
  ['do', '🧭', (x) => `${x}をめぐる旅`, 'tp'], ['do', '🔢', (x) => `${x}を数える`, 'th', ['自然', 'いきもの', '未来と宇宙']], ['do', '🛡️', (x) => `${x}を守る`, 'phf'],
  ['do', '🔍', (x) => `${x}をさがす`, 'tphf'], ['do', '🎭', (x) => `${x}になりきる`, 'h'], ['do', '📣', (x) => `${x}を広める`, 'a'],
  ['do', '😊', (x) => `${x}の楽しみ方`], ['do', '🔰', (x) => `${x}のはじめ方`, 'a'], ['do', '☝️', (x) => `${x}の選び方`, 'tp'],
  ['do', '💡', (x) => `${x}のコツ`, 'a'], ['do', '👣', (x) => `${x}めぐり`, 'tp'],

  // 形にする切り口は、種類が分かっている言葉にだけ（「応募の地図」「優勝図鑑」のようになるため）
  ['form', '📚', (x) => `${x}図鑑`, 'tph'], ['form', '🗺️', (x) => `${x}の地図`, 'tp'], ['form', '🎵', (x) => `${x}の歌`, 'tpahe'], ['form', '🎮', (x) => `${x}ゲーム`, 'ta'],
  ['form', '📰', (x) => `${x}新聞`, 'tpahe'], ['form', '🏛️', (x) => `${x}の博物館`, 'tp'], ['form', '📅', (x) => `${x}カレンダー`, 'tae'], ['form', '🏫', (x) => `${x}の学校`, 'tah'],
  ['form', '🎌', (x) => `${x}の日`, 'tpahf'], ['form', '🔮', (x) => `${x}占い`, 'tphf'], ['form', '❓', (x) => `${x}クイズ`, 'tpahe'], ['form', '📖', (x) => `${x}の絵本`, 'tphe'],
  ['form', '📔', (x) => `${x}日記`, 'tpahe'], ['form', '🏆', (x) => `${x}選手権`, 'ta'], ['form', '🏪', (x) => `${x}専門店`, 't'], ['form', '📷', (x) => `${x}の写真`, 'tph'],

  ['ask', '💗', (x) => `なぜ${x}が好き？`], ['ask', '🥚', (x) => `${x}のはじまり`], ['ask', '🔐', (x) => `${x}のひみつ`],
  ['ask', '🌟', (x) => `理想の${x}`], ['ask', '🎭', (x) => `${x}の裏がわ`], ['ask', '👍', (x) => `おすすめの${x}`], ['ask', '🥇', (x) => `最高の${x}とは？`],
  ['ask', '🤔', (x) => `${x}って何だろう`],
].map(([group, emoji, make, kinds, domains], i) => ({ id: `t${i}`, group, emoji, make, kinds, domains }));

// ---------- かけあわせ: 2つの言葉をひとつの名前にする形。[もとの言葉の種類][足す言葉の種類] ----------
const LEAP_DEFAULT = {
  p: [(x, y) => `${y}の${x}`],
  h: [(x, y) => `${y}と${x}`, (x, y) => `${y}のための${x}`, (x, y) => `${y}がつくる${x}`],
  e: [(x, y) => `${y}の${x}`, (x, y) => `${y}だけの${x}`],
  t: [(x, y) => `${x}と${y}`],
  a: [(x, y) => `${x}と${y}`, (x, y) => `${y}のあとの${x}`],
  f: [(x, y) => `${y}の${x}`],
};
// 遠い言葉とぶつけるとき（「意外な」と頼まれたとき）のモノの足し方
const LEAP_FAR_T = [(x, y) => `${y}みたいな${x}`, (x, y) => `${y}つきの${x}`, (x, y) => `${x}と${y}`];
const LEAPS = {
  t: { // もとが「モノ」
    p: [(x, y) => `${y}の${x}`, (x, y) => `${y}で見つけた${x}`],
  },
  p: { // もとが「場所」。「港とフェリー」ではなく「フェリーのある港」のように、その場所の姿にする
    p: [(x, y) => `${y}のそばの${x}`], h: [(x, y) => `${y}のいる${x}`, (x, y) => `${y}と行く${x}`], e: [(x, y) => `${y}の${x}`],
    t: [(x, y) => `${y}のある${x}`], a: [(x, y) => `${y}のできる${x}`, (x, y) => `${x}で${y}`], f: [(x, y) => `${y}を感じる${x}`],
  },
  a: { // もとが「すること」
    p: [(x, y) => `${y}で${x}`], h: [(x, y) => `${y}と${x}`, (x, y) => `${y}に教わる${x}`], e: [(x, y) => `${y}に${x}`],
    t: [(x, y) => `${x}と${y}`, (x, y) => `${y}を持って${x}`], a: [(x, y) => `${y}しながら${x}`, (x, y) => `${y}のあとに${x}`], f: [(x, y) => `${y}の${x}`],
  },
  h: { // もとが「人・いきもの」
    p: [(x, y) => `${y}の${x}`, (x, y) => `${y}にすむ${x}`], h: [(x, y) => `${y}と${x}`], e: [(x, y) => `${y}の${x}`],
    t: [(x, y) => `${y}が好きな${x}`, (x, y) => `${y}を持った${x}`], a: [(x, y) => `${y}する${x}`], f: [(x, y) => `${y}をくれる${x}`],
  },
};

// ---------- 具体化: だれと・いつ・どこで・どうやって・何にする・どんな気分・問い ----------
const CHIPS = {
  who: ['👪家族と', '🎒ひとりで', '👫友だちと', '🧒子どもと', '🧓祖父母と', '🐕ペットと', '🌍遠くの人と', '🙋初対面の人と', '💑大切な人と', '🏘️ご近所さんと'],
  when: ['🌅朝いちばんに', '🌙真夜中に', '🗓️今度の週末に', '☔雨の日に', '🎂誕生日に', '🕰️10年後に', '⏱️5分だけ', '🔁毎日すこしずつ', '🌸春になったら', '🎄年に一度だけ', '🌇仕事のあとに'],
  where: ['🏠家の中で', '🛝近所の公園で', '🚃電車の中で', '🏝️遠い島で', '🛁おふろで', '🏫学校で', '💻オンラインで', '🌌宇宙で', '🪟窓辺で', '🏪いつもの店で', '🛏️ふとんの中で'],
  how: ['📱スマホひとつで', '✋手づくりで', '💰お金をかけずに', '🎲サイコロまかせで', '🤫こっそり', '📣みんなを巻きこんで', '🐢ゆっくり', '⚡いきおいで', '🎭なりきって', '🧪実験みたいに', '🔰ゼロから'],
  // [表示, 「〜たいです」につなげる形, 対象につける助詞（省略＝を）]
  make: [['📖物語にする', '物語にし'], ['🎨絵にする', '絵にし'], ['🗺️計画を立てる', '計画を立て', 'の'], ['❓クイズにする', 'クイズにし'], ['🎵歌にする', '歌にし'],
    ['📱アプリにする', 'アプリにし'], ['📊くらべてみる', 'くらべてみ'], ['🔎調べてみる', '調べてみ'], ['💌手紙に書く', '手紙に書き'], ['🎮ゲームにする', 'ゲームにし'],
    ['📷写真にのこす', '写真にのこし'], ['🎬動画にする', '動画にし'], ['📰新聞にする', '新聞にし'], ['🎁だれかに贈る', 'だれかに贈り'], ['🧑‍🏫だれかに教える', 'だれかに教え'],
    ['📓日記につける', '日記につけ'], ['🏷️名前をつける', '名前をつけ', 'に'], ['🧾リストにする', 'リストにし'], ['🎉イベントにする', 'イベントにし'], ['🏪お店にする', 'お店にし']],
  mood: ['😆わらえる感じで', '😌ほっとする感じで', '🥹じーんとくる感じで', '😲びっくりさせたい', '🤓まじめに', '🕶️かっこよく', '🧸なつかしく', '🌈にぎやかに', '🤍シンプルに'],
  ask: ['🚩まず何から始める？', '🌟いちばんの楽しみは？', '👀だれに見せたい？', '🧩足りないものは？', '💗なぜ気になる？', '☀️理想の一日は？', '💬ひとことで言うと？',
    '👣最初の一歩は？', '🚧じゃまするものは？', '🕰️10年後どうなってる？', '🏷️名前をつけるなら？', '🪞似ているものは？'],
};
const EMOJI_HEAD = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)(.+)$/u;
const CHIP_BY_NAME = new Map();
const CHIPS_BY_CAT = {};
for (const [cat, list] of Object.entries(CHIPS)) {
  CHIPS_BY_CAT[cat] = list.map((entry) => {
    const [text, tai, particle = 'を'] = Array.isArray(entry) ? entry : [entry];
    const [, emoji, name] = text.match(EMOJI_HEAD);
    const chip = { emoji, name, cat, tai, particle };
    CHIP_BY_NAME.set(name, chip);
    return chip;
  });
}

// ---------- 言葉の見分け ----------
const WORD_NAMES = [...WORDS.keys()].filter((n) => len(n) >= 2).sort((a, b) => len(b) - len(a) || (CONCEPTS.has(b) ? 1 : 0) - (CONCEPTS.has(a) ? 1 : 0));

/** 名前にふくまれている辞書の言葉（いちばん長いもの） */
/** 「はじめての観察」「観察図鑑」のように切り口をかぶせた名前から、もとの言葉（観察）を取り出す */
function twistSubject(name) {
  for (const t of TWISTS) {
    const [pre, suf] = t.make('\u0001').split('\u0001');
    if (!name.startsWith(pre) || !name.endsWith(suf) || name.length <= pre.length + suf.length) continue;
    const w = WORDS.get(name.slice(pre.length, name.length - suf.length));
    if (w) return w;
  }
  return null;
}

function baseOf(name) {
  const sub = twistSubject(name); // 「はじめての観察」のもとは「はじめて」ではなく「観察」
  if (sub) return sub;
  const hit = WORD_NAMES.find((n) => n !== name && name.includes(n));
  return hit ? WORDS.get(hit) : null;
}

function analyze(name) {
  const chip = CHIP_BY_NAME.get(name);
  if (chip) return { type: 'chip', chip };
  const word = WORDS.get(name);
  if (word) return { type: 'word', word };
  const base = baseOf(name);
  if (base) return { type: 'composed', base };
  return { type: 'free' };
}

// 気持ちや声をそのまま書いた言葉。「おすすめのごめんね」のようになるので、切り口をかぶせたり、ほかの言葉に足したりしない
const SPOKEN = new Set(['ねむい', 'てれくさい', 'まよう', 'ありがとう', 'ごめんね', 'はらぺこ', 'どきどき', 'わくわく']);

/** 文や動詞っぽい言葉には切り口をかぶせない（「とろけるの地図」のようになるため） */
function twistable(name, kind) {
  if (len(name) > 7) return false;
  if (/[をにがで].*[るうくすつむぐぶ]$/.test(name)) return false; // 「耳をすます」のような、すること（文の形）
  if (SPOKEN.has(name)) return false; // 「ねむい」「ありがとう」のような、名前になっていない言い方
  if (kind !== '?') return true;
  return !/[のをがにでへ]/.test(name.slice(1, -1)) && !/[るうくすつむぐぶい？]$/.test(name);
}

const NAME_MAX = 16; // 組み合わせてできる名前の長さ（AIの答えの上限と同じ）
const CORE_MAX = 9; // 核の長さ。辞書でいちばん長い言葉（ジェットコースター など）がそのまま入る
const splitter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/** 長い名前を max 文字までに縮める。言葉の途中では切らず、切れ目で止める（切れ目がなければ「…」をつける） */
function shorten(name, max) {
  if (len(name) <= max) return name;
  let out = '';
  for (const { segment } of splitter ? splitter.segment(name) : []) {
    if (len(out + segment) > max) break;
    out += segment;
  }
  const kept = out.replace(/[\sのをがにへでとはも×・、。]+$/, '');
  // 「すすめたく｜なる」のように、かなが続いている所で切れるなら、続きがあると分かるように「…」をつける
  const broken = kept === out && /[ぁ-ん]$/.test(out) && /^[ぁ-ん]/.test(name.slice(out.length));
  return len(kept) >= 2 && !broken ? kept : `${[...name].slice(0, max - 1).join('')}…`;
}

/** 合体・つながり用に、長い名前を短い核にする。辞書の言葉は長くてもそのまま使う（「ジェットコー」のように切らない） */
function core(name) {
  const w = WORDS.get(name);
  if (w) return { text: name, kind: w.kind };
  const b = baseOf(name);
  if (b) return { text: b.name, kind: b.kind };
  return { text: shorten(name, CORE_MAX), kind: '?' };
}

// ---------- 近さ ----------
const CLOSE = new Map();
/**
 * ある言葉に近い見出し語 → 近さ（3以上: じかにつながる / 2: 同じ連想を2つ持つ、または同じジャンルで1つ持つ / 1: うすくつながる）
 * じかにつながる +3、同じ連想を持つごとに +1、同じジャンルなら +1
 */
function closeTo(name) {
  if (CLOSE.has(name)) return CLOSE.get(name);
  const score = new Map();
  const w = WORDS.get(name);
  const home = CONCEPTS.get(name)?.domain;
  if (w) {
    for (const o of CONCEPTS.values()) {
      if (o.name === name) continue;
      const x = WORDS.get(o.name);
      let s = w.links.has(o.name) || x.links.has(name) ? 3 : 0;
      for (const l of w.links) if (x.links.has(l)) s += 1;
      if (s && home && o.domain === home) s += 1; // ジャンルが同じだけでは「近い」としない
      if (s) score.set(o.name, s);
    }
  }
  CLOSE.set(name, score);
  return score;
}

/**
 * 近い見出し語を、近い順に。同じくらいの近さなら、まだ出していないものを先に
 * @param {number} [min] これより近さが小さいものは入れない（2 = はっきり近いものだけ）
 */
function neighbors(name, taken, min = 1) {
  const score = closeTo(name);
  const tier = (x) => Math.min(score.get(x), 3);
  return freshFirst([...score.keys()].filter((x) => score.get(x) >= min && !taken.has(norm(x))), (x) => `w:${x}`).sort((a, b) => tier(b) - tier(a));
}

// ---------- 広げる ----------
/**
 * スワイプ: ひとつの話題にまとまった言葉を返す。
 * まず中心になる言葉を1つ選び（home のジャンル → ムードのジャンルの順）、残りはその言葉に近いものでそろえる。
 * theme（長押しで書いたテーマ）があるときは、その話題の言葉を先に出し、足りない分はテーマの言葉に近いもので補う。
 * @param {string[]} domains ムードに合うジャンル
 * @param {string} [home] 今回の中心にしたいジャンル
 */
export function seedSpawn(domains, n, avoid = [], theme = '', home = '') {
  const taken = new Set(avoid.map(norm));
  const out = [];
  const push = (name) => { taken.add(norm(name)); touch(`w:${name}`); out.push({ emoji: WORDS.get(name).emoji, name }); };

  let center = null; // 話題の中心
  if (theme) {
    const read = readText(theme);
    for (const name of ranked(poolFor(read, true))) {
      if (out.length >= n) break;
      if (!taken.has(norm(name))) push(name);
    }
    center = read.hits[0]?.name || out[0]?.name || null;
  }
  // テーマの言葉が足りないぶんは、テーマの言葉にはっきり近いもので補う
  if (center) for (const name of neighbors(center, taken, 2)) { if (out.length >= n) break; push(name); }

  // ひとまとまり: 中心になる言葉を1つ選び、残りはそれに近い言葉でそろえる
  const all = Object.keys(DOMAINS);
  const order = [...new Set([home, ...shuffled(domains), ...shuffled(all)])].filter((d) => DOMAINS[d]);
  for (let round = 0; out.length < n && round < n; round++) {
    const need = n - out.length - 1;
    let next = null;
    for (const d of order) {
      // 近い言葉がまだ残っているものを中心にする
      const fresh = freshFirst(DOMAINS[d], (x) => `w:${x}`).filter((x) => !taken.has(norm(x)));
      next = fresh.find((x) => neighbors(x, taken, 2).length >= need) || fresh.find((x) => neighbors(x, taken).length >= need) || fresh[0];
      if (next) break;
    }
    if (!next) break;
    push(next);
    for (const name of neighbors(next, taken)) { if (out.length >= n) break; push(name); }
  }
  return out;
}

/**
 * タップ: 言葉の種類に合わせて、つながり・ずらし・かけあわせ・具体化を混ぜて返す
 * @param {string} name 深掘りする言葉
 * @param {number} n
 * @param {string[]} avoid すでに画面にある言葉
 * @param {string[]} lineage 親をさかのぼった言葉
 * @param {{far?: boolean}} [opts] far: 遠いジャンルの言葉とぶつける（「意外な」と頼まれたとき）
 */
export function seedDeepen(name, n, avoid = [], lineage = [], { far = false, theme = '' } = {}) {
  const taken = new Set([...avoid, name, ...lineage].map(norm));
  const out = [];
  const usedGroups = new Set();
  const usedCats = new Set();
  const add = (emoji, nm) => {
    if (!nm || len(nm) > 14 || taken.has(norm(nm))) return false;
    taken.add(norm(nm));
    out.push({ emoji, name: nm });
    return true;
  };

  const info = analyze(name);
  // テーマの言葉そのものと、（タップした言葉を除く）テーマの言葉からつながる言葉
  let themePool = null;
  if (theme) {
    themePool = new Set();
    for (const w of readText(theme).hits) { themePool.add(w.name); if (w.name !== name) for (const l of w.links) themePool.add(l); }
  }
  // つながりをたどる元: その言葉自身 → ふくまれる言葉 → 親をさかのぼって見つかる言葉
  const ancestor = () => {
    for (const a of lineage.slice().reverse()) { const w = WORDS.get(a) || baseOf(a); if (w) return w; }
    return null;
  };
  // 「温泉を数える」のように親の言葉をふくむ名前は、その親をたどる（「数える」のほうをたどらない）
  const parentIn = lineage.slice().reverse().map((a) => WORDS.get(a)).find((w) => w && w.name !== name && name.includes(w.name));
  const word = info.word || parentIn || info.base || ancestor();
  const subject = info.type === 'word' ? name : info.type === 'free' ? name : null; // ずらし・かけあわせの対象
  const kind = info.type === 'word' ? info.word.kind : '?';

  const gens = {
    near() {
      if (!word) return false;
      // テーマがあるときは、つながりの中でもテーマに近い言葉を先に（「還暦祝い」で「プレゼント」→ 花束・手紙。ツリーは後）
      const fresh = freshFirst([...word.links], (x) => `w:${x}`);
      for (const nm of themePool ? [...fresh.filter((x) => themePool.has(x)), ...fresh.filter((x) => !themePool.has(x))] : fresh) {
        if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
      }
      return false;
    },
    close() { // じかのつながりを使い切ったら、はっきり近い見出し語
      if (!word) return false;
      for (const nm of neighbors(word.name, taken, 2)) {
        if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
      }
      return false;
    },
    kin() { // 枝の言葉（焼き目）で、じかのつながりを使い切ったとき: 親の言葉（ぎょうざ）のまわりにある、まだ出ていない言葉
      if (!word || CONCEPTS.has(word.name)) return false;
      for (const p of word.links) {
        if (!CONCEPTS.has(p)) continue;
        const fresh = freshFirst([...WORDS.get(p).links], (x) => `w:${x}`);
        for (const nm of themePool ? [...fresh.filter((x) => themePool.has(x)), ...fresh.filter((x) => !themePool.has(x))] : fresh) {
          if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
        }
      }
      return false;
    },
    twist() {
      if (!subject || !twistable(subject, kind)) return false;
      // 「さかさまの〜」「〜のない世界」のような逆さの見方は、「意外な」「逆に」と頼まれたときだけ
      const dom = CONCEPTS.get(subject)?.domain;
      const ok = TWISTS.filter((t) => !usedGroups.has(t.group) && (far ? t.group === 'flip' : t.group !== 'flip') && (!t.kinds || t.kinds.includes(kind)) && (!t.domains || t.domains.includes(dom)));
      for (const t of freshFirst(ok, (x) => x.id)) {
        // 「歌の歌」「日記日記」のように同じ言葉が重なる切り口は使わない
        const affix = t.make('').replace(/[のをがにで]/g, '');
        if (affix && (subject.includes(affix) || affix.includes(subject))) continue;
        if (add(t.emoji, t.make(subject))) { usedGroups.add(t.group); touch(t.id); return true; }
      }
      return false;
    },
    leap() {
      if (!subject || len(subject) > 7 || !twistable(subject, kind)) return false;
      // ふだんは、はっきり近い言葉と組み合わせる。遠いジャンルの言葉とぶつけるのは far のときだけ
      const home = CONCEPTS.get(subject)?.domain;
      const cands = far
        ? freshFirst([...CONCEPTS.values()].filter((c) => c.domain !== home && len(c.name) <= 6 && !taken.has(norm(c.name))), (c) => `w:${c.name}`)
        : neighbors(word?.name || subject, taken, 2).map((x) => CONCEPTS.get(x)).filter((c) => len(c.name) <= 6 && !subject.includes(c.name) && !c.name.includes(subject) && !SPOKEN.has(c.name));
      for (const y of cands.slice(0, 12)) {
        const table = far && y.kind === 't' && kind !== 'p' ? LEAP_FAR_T : (LEAPS[kind] || LEAP_DEFAULT)[y.kind] || LEAP_DEFAULT[y.kind];
        if (add(y.emoji, pick(table)(subject, y.name))) { touch(`w:${y.name}`); return true; }
      }
      return false;
    },
    chip(cats) {
      const pool = shuffled(cats).filter((c) => !usedCats.has(c));
      for (const cat of [...pool, ...cats]) {
        for (const c of freshFirst(CHIPS_BY_CAT[cat], (x) => `c:${x.name}`)) {
          if (add(c.emoji, c.name)) { usedCats.add(cat); touch(`c:${c.name}`); return true; }
        }
      }
      return false;
    },
  };

  const SCENE = ['who', 'when', 'where'];
  const STYLE = ['how', 'mood', 'ask'];
  const ALL = [...SCENE, ...STYLE, 'make'];
  let plan;
  if (info.type === 'word') {
    const open = [...info.word.links].filter((x) => !taken.has(norm(x))).length;
    const wild = Math.random() < 0.6 ? 'twist' : 'leap';
    if (far) plan = ['leap', 'near', wild]; // 「意外な」と頼まれたとき: 遠い言葉とぶつけたものを先に
    // ふつうのタップ: 辞書のつながりを多めに。型にはめて作る言葉（ずらし・かけあわせ）は1回に1つまで
    // つながりを使い切った枝の言葉は、親の言葉のまわりから（「夜明けの焼き目」「焼き目を記録する」のような型の言葉を3つ並べない）
    else plan = open >= 1 ? ['near', 'near', wild] : CONCEPTS.has(name) ? ['close', 'close', wild] : ['kin', 'kin', wild];
  } else if (info.type === 'composed') {
    plan = [['make'], [...SCENE, ...STYLE], 'near'];
  } else if (info.type === 'chip') {
    const others = ALL.filter((c) => c !== info.chip.cat && c !== 'ask');
    plan = [others, info.chip.cat === 'ask' ? others : ['ask'], 'near'];
  } else {
    plan = twistable(name, '?') ? ['twist', 'leap', ['make']] : [['make'], SCENE, STYLE];
  }

  const run = (step) => (Array.isArray(step) ? gens.chip(step) : gens[step]());
  const backups = ['near', 'close', 'kin', 'twist', 'leap', ALL];
  for (let i = 0; out.length < n && i < n * 2; i++) {
    const step = plan[i % plan.length];
    if (run(step)) continue;
    backups.some((b) => b !== step && run(b));
  }
  // それでも足りないとき: もとの言葉に近い見出し語 → 同じジャンルの言葉
  if (out.length < n && word) {
    for (const nm of neighbors(word.name, taken)) {
      if (out.length >= n) break;
      if (add(WORDS.get(nm).emoji, nm)) touch(`w:${nm}`);
    }
  }
  if (out.length < n) {
    const d0 = CONCEPTS.get(word?.name)?.domain;
    out.push(...seedSpawn(d0 ? [d0] : shuffled(Object.keys(DOMAINS)).slice(0, 2), n - out.length, [...taken], '', d0));
  }
  return shuffled(out.slice(0, n));
}

// ---------- 囲む: 2つの言葉から1つのアイデアをつくる ----------
const QUESTIONS = ['まず何を用意する？', 'いちばん喜ぶのはだれ？', 'はじまりの合図は？', '合言葉は？', '続けるコツは？', '写真にとるならどの瞬間？', 'ひとつだけルールを決めるなら？', '名前をつけ直すなら？', 'どんな一日になる？', '最初に声をかけるのはだれ？'];

// 種類の組み合わせに合う形。[Aの種類, Bの種類, 絵文字, 名前, 説明の書き出し]
const FUSE_TYPED = [
  ['p', 't', '🏡', (p, x) => `${x}のある${p}`, (p, x) => `「${p}」に「${x}」を置いてみる。`],
  ['p', 't', '🔎', (p, x) => `${p}で見つけた${x}`, (p, x) => `「${p}」でしか出会えない「${x}」。`],
  ['p', 'h', '🏡', (p, x) => `${x}のいる${p}`, (p, x) => `「${x}」が待っている「${p}」。`],
  ['p', 'h', '🧳', (p, x) => `${x}と行く${p}`, (p, x) => `「${x}」を連れて「${p}」へ。`],
  ['p', 'a', '📍', (p, x) => `${p}で${x}`, (p, x) => `「${p}」という場所で「${x}」をやってみる。`],
  ['p', 'a', '📍', (p, x) => `${x}のできる${p}`, (p, x) => `「${x}」のために作られた「${p}」。`],
  ['p', 'e', '🎏', (p, x) => `${x}の${p}`, (p, x) => `「${x}」のときだけ姿を変える「${p}」。`],
  ['p', 'f', '💗', (p, x) => `${x}に出会える${p}`, (p, x) => `行くと「${x}」が手に入る「${p}」。`],
  ['p', 'p', '🛤️', (a, b) => `${a}と${b}をつなぐ道`, (a, b) => `「${a}」から「${b}」まで歩いてみる。`],
  ['h', 't', '🤝', (h, x) => `${h}と${x}`, (h, x) => `「${h}」が「${x}」に出会ったら。`],
  ['h', 't', '🎁', (h, x) => `${h}のための${x}`, (h, x) => `「${h}」のためだけに作る「${x}」。`],
  ['h', 'a', '🤝', (h, x) => `${h}と${x}`, (h, x) => `「${h}」といっしょに「${x}」をする。`],
  ['h', 'a', '😆', (h, x) => `${x}する${h}`, (h, x) => `「${x}」に夢中な「${h}」がいたら。`],
  ['h', 'e', '🫶', (h, x) => `${h}と過ごす${x}`, (h, x) => `「${x}」を「${h}」と過ごす。`],
  ['h', 'f', '💗', (h, x) => `${h}がくれる${x}`, (h, x) => `「${h}」からもらう「${x}」。`],
  ['h', 'h', '👯', (a, b) => `${a}と${b}の友情`, (a, b) => `「${a}」と「${b}」が友だちになったら。`],
  ['a', 't', '🧺', (a, x) => `${x}づくしの${a}`, (a, x) => `「${x}」だけで「${a}」をやりきる。`],
  ['a', 't', '🧰', (a, x) => `${a}のための${x}`, (a, x) => `「${a}」がもっと楽しくなる「${x}」。`],
  ['a', 'a', '🔀', (a, b) => `${a}しながら${b}`, (a, b) => `「${a}」と「${b}」を同時にやってみる。`],
  ['a', 'a', '⏭️', (a, b) => `${a}のあとは${b}`, (a, b) => `「${a}」から「${b}」へ続く流れをつくる。`],
  ['a', 'e', '📅', (a, x) => `${x}に${a}`, (a, x) => `「${x}」の恒例行事として「${a}」をする。`],
  ['a', 'f', '💗', (a, x) => `${x}になれる${a}`, (a, x) => `やると「${x}」がわいてくる「${a}」。`],
  ['e', 't', '🎟️', (e, x) => `${e}限定の${x}`, (e, x) => `「${e}」にだけ現れる「${x}」。`],
  ['e', 'e', '🎊', (a, b) => `${a}と${b}の合同開催`, (a, b) => `「${a}」と「${b}」が同じ日に来たら。`],
  ['e', 'f', '💗', (e, x) => `${x}でいっぱいの${e}`, (e, x) => `「${x}」を主役にした「${e}」。`],
  ['f', 't', '📦', (f, x) => `${f}を届ける${x}`, (f, x) => `「${x}」に「${f}」をこめて渡す。`],
  ['f', 'f', '🌗', (a, b) => `${a}と${b}のあいだ`, (a, b) => `「${a}」と「${b}」が同時にある瞬間。`],
].map(([ka, kb, emoji, name, lead], i) => ({ id: `f${i}`, ka, kb, emoji, name, lead }));

// どんな組み合わせにも使える形
const FUSE_ANY = [
  ['🎪', (a, b) => `${a}と${b}のフェス`, (a, b) => `「${a}」と「${b}」をいっぺんに楽しむ一日。`, '出し物は？'],
  ['☕', (a, b) => `${a}${b}喫茶`, (a, b) => `「${a}」と「${b}」がテーマの小さなお店。`, '看板メニューは？'],
  ['📚', (a, b) => `${a}と${b}の図鑑`, (a, b) => `「${a}」と「${b}」の意外な共通点を集めた一冊。`, '1ページ目にのせるのは？'],
  ['🎲', (a, b) => `${a}×${b}ゲーム`, (a, b) => `「${a}」と「${b}」をルールにした遊び。`, '勝ち負けはどう決まる？'],
  ['🗺️', (a, b) => `${a}から${b}への旅`, (a, b) => `「${a}」を出発して「${b}」にたどり着く道のり。`, '途中で何に出会う？'],
  ['📱', (a, b) => `${a}と${b}のアプリ`, (a, b) => `「${a}」好きと「${b}」好きをつなぐ道具。`, '最初の画面は？'],
  ['🏫', (a, b) => `${a}と${b}の学校`, (a, b) => `「${a}」と「${b}」をいっしょに学べる場所。`, '1時間目は？'],
  ['📅', (a, b) => `${a}と${b}の日`, (a, b) => `「${a}」と「${b}」を祝う新しい記念日。`, 'その日は何をする？'],
  ['🎬', (a, b) => `${a}と${b}の物語`, (a, b) => `「${a}」と「${b}」が出てくるお話。`, '主人公はだれ？'],
  ['🎁', (a, b) => `${a}と${b}のセット`, (a, b) => `「${a}」と「${b}」をひとつの箱につめる。`, 'だれに贈る？'],
  ['🏠', (a, b) => `${a}と${b}のある暮らし`, (a, b) => `「${a}」と「${b}」を毎日に取り入れる。`, '朝いちばんに何をする？'],
  ['🎵', (a, b) => `${a}と${b}のうた`, (a, b) => `「${a}」と「${b}」を歌詞にする。`, 'サビのひとことは？'],
  ['🖼️', (a, b) => `${a}と${b}展`, (a, b) => `「${a}」と「${b}」を並べて見せる展覧会。`, '最初の部屋に何を置く？'],
  ['📰', (a, b) => `${a}${b}新聞`, (a, b) => `「${a}」と「${b}」の話題だけをのせる新聞。`, '今日の一面は？'],
  ['🧭', (a, b) => `${a}と${b}のさんぽ道`, (a, b) => `「${a}」と「${b}」を順にめぐるコース。`, 'ゴールはどこ？'],
  ['🛍️', (a, b) => `${a}と${b}の市`, (a, b) => `「${a}」と「${b}」が並ぶ小さなマーケット。`, '最初に並べるのは？'],
  ['👥', (a, b) => `${a}${b}部`, (a, b) => `「${a}」と「${b}」が好きな人の部活。`, '最初の活動は？'],
  ['🧪', (a, b) => `${a}と${b}の実験`, (a, b) => `「${a}」に「${b}」をまぜたら何が起きるか試す。`, '何が起きたら成功？'],
].map(([emoji, name, lead, ask], i) => ({ id: `g${i}`, emoji, name, lead, ask }));

// テーマがあるときの形: お祭り・物語・図鑑のような見立てにせず、「2つを合わせた案」のままにする（テーマからそれない）
const FUSE_THEMED = [
  ['🤝', (a, b) => `${a}と${b}の合わせ技`, (a, b) => `「${a}」と「${b}」をひとつにまとめる案。`, 'どちらを先にする？'],
  ['💡', (a, b) => `${a}×${b}の案`, (a, b) => `「${a}」に「${b}」を組みこんでみる。`, 'どこから手をつける？'],
  ['🎀', (a, b) => `${a}つきの${b}`, (a, b) => `「${b}」に「${a}」をそえる。`, 'だれが喜びそう？'],
  ['⏭️', (a, b) => `${a}のあとに${b}`, (a, b) => `「${a}」から「${b}」へつなげる流れ。`, 'つなぎ目に何を入れる？'],
  ['🧩', (a, b) => `${a}と${b}のいいとこ取り`, (a, b) => `「${a}」と「${b}」の、いい所だけを合わせる。`, 'それぞれのいちばんいい所は？'],
  ['⚖️', (a, b) => `${a}か${b}か`, (a, b) => `「${a}」と「${b}」、どちらが合うかをくらべる。`, '決め手は何？'],
].map(([emoji, name, lead, ask], i) => ({ id: `h${i}`, emoji, name, lead, ask }));

// 長い言葉どうしのとき（「ジェットコースター×メリーゴーラウンド」で19文字）
const FUSE_LONG = { id: 'long', emoji: '🤝', name: (a, b) => `${a}×${b}`, lead: (a, b) => `「${a}」と「${b}」をひとつにまとめる案。`, ask: 'どちらを先にする？' };

/** @param {string} [theme] テーマがあるときは、テーマからそれにくい形だけを使う */
export function seedFuse(members, theme = '') {
  const chips = members.map((m) => CHIP_BY_NAME.get(m.name)).filter(Boolean);
  // 「商店街」と「理想の商店街」のように、核にすると同じ言葉になるものは1つにまとめる（「商店街のあとに商店街」にしない）
  const sets = new Map(); // 核の言葉 → { core, names: もとの名前 }
  for (const m of members) {
    if (CHIP_BY_NAME.has(m.name)) continue;
    const c = core(m.name);
    const g = sets.get(c.text) || { core: c, names: [] };
    if (!g.names.includes(m.name)) g.names.push(m.name);
    sets.set(c.text, g);
  }
  const things = [...sets.values()].map((g) => g.core);
  // まとめたときに名前から落ちた、もとの長い名前（説明のほうに書く）
  const folded = [...sets.values()].filter((g) => g.names.length > 1).flatMap((g) => g.names.filter((nm) => nm !== g.core.text));
  const extra = (rest) => rest.map((x) => `「${x}」`).join('');
  const tail = () => {
    const q = freshFirst(QUESTIONS, (x) => `q:${x}`)[0];
    touch(`q:${q}`);
    return q;
  };

  if (things.length < 2 && folded.length) {
    // 囲んだ言葉が、どれも同じ言葉から出たもの
    const g = [...sets.values()][0];
    const x = g.core.text;
    const cond = chips.map((c) => c.name);
    const also = cond.length ? `${extra(cond.slice(0, 3))}も足して。` : '';
    if (g.names.includes(x)) {
      // もとの言葉と、その先の言葉（商店街 ＋ 理想の商店街）→ その先の言葉にしぼる
      const [first, ...more] = folded;
      const name = len(first) <= 13 ? `${first}の案` : first;
      return { emoji: '🔎', name: shorten(name, NAME_MAX), desc: `「${x}」を「${first}」にしぼって考える。${more.length ? `${extra(more.slice(0, 2))}も足して。` : ''}${also}${tail()}` };
    }
    return { emoji: '🤝', name: `${x}の合わせ技`, desc: `${folded.slice(0, 3).map((nm) => `「${nm}」`).join('と')}を合わせて、「${x}」を考える。${also}${tail()}` };
  }

  if (things.length < 2) {
    const x = things[0]?.text || members[0].name;
    const cond = chips.map((c) => c.name);
    const make = chips.find((c) => c.cat === 'make');
    const name = make ? `${x}${make.particle}${make.name}` : `${cond[0] || ''}${x}`;
    return { emoji: make?.emoji || pick(['✨', '💡', '🪄']), name: shorten(name, NAME_MAX), desc: `「${x}」に${extra(cond)}を重ねてみる。${tail()}` };
  }

  const [A, B] = things;
  const cands = [];
  if (!theme) for (const p of FUSE_TYPED) {
    if (p.ka === A.kind && p.kb === B.kind) cands.push({ p, a: A.text, b: B.text });
    else if (p.ka === B.kind && p.kb === A.kind) cands.push({ p, a: B.text, b: A.text });
  }
  const any = (theme ? FUSE_THEMED : FUSE_ANY).map((p) => (Math.random() < 0.5 ? { p, a: A.text, b: B.text } : { p, a: B.text, b: A.text }));
  // まだ使っていない形を優先しつつ、種類に合う形が上位にあればそれを前に出す
  const order = freshFirst([...cands, ...any], (c) => c.p.id);
  const typedAt = order.slice(0, 8).findIndex((c) => cands.includes(c));
  if (typedAt > 0 && Math.random() < 0.6) order.unshift(...order.splice(typedAt, 1));
  // 長い言葉どうしで、どの形にも入らないときは、いちばん短い形にする（言葉の途中では切らない）
  const hit = order.find((c) => len(c.p.name(c.a, c.b)) <= NAME_MAX) || { p: FUSE_LONG, a: A.text, b: B.text };
  touch(hit.p.id);
  let desc = hit.p.lead(hit.a, hit.b);
  const rest = [...things.slice(2).map((t) => t.text), ...folded, ...chips.map((c) => c.name)];
  if (rest.length) desc += `${extra(rest.slice(0, 3))}も足して。`;
  return { emoji: hit.p.emoji, name: hit.p.name(hit.a, hit.b), desc: desc + (hit.p.ask || tail()) };
}

// ---------- つなぐ: 関係のひとこと ----------
const RELATIONS = {
  any: ['いっしょに楽しむ', 'から生まれる', 'のために', 'に似ている', 'へ続く道', 'を変える', 'で出会う', 'のとなりに', 'を思い出す', 'が似合う', 'の合図', 'があるから',
    'のあとで', 'を支える', 'にあこがれる', 'と同じ匂い', 'の裏がわ', 'のきっかけ', 'を呼ぶ', 'をまぜたら？', 'の代わりに', 'が好きな人へ', 'どっちが先？', '意外と近い',
    '正反対かも', 'セットで贈る', '同じ日にやる', '順番を逆に'],
  p: ['で見つかる', 'へ持っていく', 'の名物に', 'への近道'],
  h: ['のお気に入り', 'が教えてくれる', 'といっしょに'],
  e: ['の日だけ', 'のあとの定番', 'を待ちながら'],
  f: ['をくれる', 'のもと', 'がふくらむ'],
  a: ['しながら', 'のごほうび', 'の前に', 'の練習になる'],
  t: ['を道具にする', 'にしまっておく', 'のおとも'],
};

// 助詞から始まるひとこと（のおとも・へ続く道 など）は、「B は A のおとも」と読む
const JOINING = new Set(Object.values(RELATIONS).flat().filter((x) => /^(から|しながら|[のをがにへでと])/.test(x)));

/** 依頼文に書くときの形: 「霧」は「灯台」のおとも ／ 「ねこ」と「こたつ」：冬の特等席 */
export function relationText(a, b, label) {
  return JOINING.has(label) ? `「${b}」は「${a}」${label}` : `「${a}」と「${b}」：${label}`;
}

export function seedRelate(a, b) {
  const kinds = new Set([core(a).kind, core(b).kind]);
  const typed = [...kinds].flatMap((k) => RELATIONS[k] || []);
  // 種類に合うひとことを出やすくする
  const pool = Math.random() < 0.45 && typed.length ? typed : [...RELATIONS.any, ...typed];
  const label = freshFirst(pool, (x) => `r:${x}`)[0];
  touch(`r:${label}`);
  return label;
}

// ---------- キッカケにする: タイトルと「やりたいこと」 ----------
const quote = (list) => list.map((x) => `「${x}」`).join('');

/**
 * @param {{names:string[], fusions?:string[], parents?:Record<string,string>, asks?:string[], theme?:string, variant?:number}} p
 *   names: 手をかけた順の言葉 / fusions: 囲んで生まれたアイデア / parents: 言葉 → 親の言葉（ひとことは飛ばしたもの） / asks: 長押しで書いた指示
 *   theme: 長押しで書いたテーマ / variant: 「別の案にする」を押した回数（主役にする言葉を切りかえる）
 */
export function seedCrystal({ names = [], fusions = [], parents = {}, asks: wants = [], theme = '', variant = 0, touched = [] }) {
  const plain = names.filter((n) => !CHIP_BY_NAME.has(n));
  // 具体化（家族と・物語にする など）は、それがぶら下がっている言葉の条件として扱う
  const ownerOf = (n) => {
    let p = parents[n];
    for (let i = 0; p && CHIP_BY_NAME.has(p) && i < 8; i++) p = parents[p];
    return p || null;
  };
  // 具体化は、言葉をタップすると候補として横に出る。自分で触ったもの（タップして深めた・囲んだ・つないだ）だけを、その人の希望として書く。
  // 出てきただけの「家の中で」「名前をつける」まで「条件は〜です」「〜に名前をつけたいです」と書くと、頼んでいないことがAIに伝わってしまう
  const handled = new Set(touched);
  const attached = names.filter((n) => CHIP_BY_NAME.has(n) && handled.has(n)).map((n) => ({ chip: CHIP_BY_NAME.get(n), owner: ownerOf(n) }));
  const made = attached.find((x) => x.chip.cat === 'make' && x.owner);
  // 主役の候補: 囲んで生まれたアイデア → 「〜にする」をつけた言葉 → 手をかけた順。「別の案にする」のたびに次の候補へ
  // テーマがあるときは、テーマが相談の中心。AIなしで囲んでできる名前は決まった型なので、主役にはせず、ヒントの側に回す
  const fused = new Set(fusions);
  const words = theme ? [...plain.filter((n) => !fused.has(n)), ...plain.filter((n) => fused.has(n))] : plain;
  const cands = [...new Set((theme ? [made?.owner, ...words] : [...fusions, made?.owner, ...plain]).filter(Boolean))].slice(0, 5);
  const pickAt = variant % Math.max(cands.length, 1);
  const subject = cands[pickAt] || names[0] || 'これ';
  const chips = attached.filter((x) => x.owner === subject).map((x) => x.chip);
  // テーマ（何もない所に書いたひとこと）の下にある具体化は、全体の条件として扱う
  const global = attached.filter((x) => !x.owner).map((x) => x.chip);
  // ヒント: テーマがあるときは、言葉を2つと、囲んでできたアイデアを1つ
  const hints = theme
    ? [...words.filter((n) => n !== subject && !fused.has(n)).slice(0, 2), ...words.filter((n) => n !== subject && fused.has(n)).slice(0, 1)]
    : plain.filter((n) => n !== subject).slice(0, 3);
  const make = chips.find((c) => c.cat === 'make');
  const scene = [...chips, ...global].filter((c) => ['who', 'when', 'where', 'how', 'mood'].includes(c.cat)).slice(0, 3).map((c) => c.name);
  const shape = make ? null : global.find((c) => c.cat === 'make'); // テーマの下の「リストにする」など
  const asks = [...chips, ...global].filter((c) => c.cat === 'ask').slice(0, 2).map((c) => c.name);

  const titles = make
    ? [`${subject}${make.particle}${make.name}`]
    : [`${subject}の最初の一歩`, `わたしの${subject}計画`, `${subject}から広がること`, `${subject}、はじめます`, `${subject}を形にする`];
  let title = freshFirst(titles.filter((t) => len(t) <= 26), (x) => `k:${x.replace(subject, '')}`)[0] || [...subject].slice(0, 26).join('');
  touch(`k:${title.replace(subject, '')}`);
  // テーマがあるときの最初の案は、テーマそのものを題名にする（「別の案にする」では言葉からの題名に切りかわる）
  if (theme && !make && pickAt === 0 && len(theme) <= 26) title = theme;

  const opening = make
    ? `「${subject}」${make.particle}${make.tai}たいです。`
    : theme ? pick([`なかでも「${subject}」が気になっています。`, `「${subject}」を手がかりに考えたいです。`, `いまは「${subject}」にいちばん心が動いています。`])
    : pick([`「${subject}」というイメージが気になっています。`, `「${subject}」から何か始めてみたいです。`, `いま「${subject}」にいちばん心が動いています。`]);
  const dirs = wants.filter((w) => w !== theme).slice(-2); // テーマは先頭に書くので、くり返さない
  let wish = (theme ? `テーマは「${theme}」です。` : '') + opening;
  if (dirs.length) wish += `${quote(dirs)}という方向で考えています。`;
  if (scene.length) wish += `条件は${quote(scene)}です。`;
  if (shape) wish += `できれば、最後は${shape.tai}たいです。`;
  if (hints.length) wish += `${quote(hints)}もヒントになりそうです。`;
  wish += asks.length ? `特に${quote(asks)}を知りたいです。` : pick(['自分に合った楽しみ方と、最初の一歩を見つけたいです。', 'どう形にできるか、いっしょに考えてほしいです。', 'まず何から手をつけるとよいか知りたいです。']);
  return { title, wish };
}

// ---------- 長押し: ひとこと指示・まわりの言葉を手がかりにする ----------
// AIなしでは文章の意味まではわからないので、ふくまれている辞書の言葉・ジャンル・
// 「どこ／だれと／なぜ」などの手がかりを拾って反映する。
const DOMAIN_CUES = [
  ['食べもの', /食|料理|ごはん|グルメ|おいし|飲み|スイーツ|カフェ|メニュー|レシピ|献立|おかず/],
  ['旅', /旅|観光|おでかけ|お出かけ|出かけ|遠出/],
  ['自然', /自然|アウトドア|外で|景色/],
  ['いきもの', /動物|いきもの|生きもの|生き物|ペット/],
  ['音と遊び', /音楽|遊|あそ|ゲーム|趣味|楽器|楽し|たのし|ひま|暇|娯楽/],
  ['つくる', /作|つく|創|手づくり|工作|DIY/i],
  ['仕事と学び', /仕事|勉強|学|キャリア|ビジネス|転職|就職|働|資格|試験|受験|習いごと|習い事|スキル|論文|卒論|レポート|研究/],
  ['暮らし', /暮らし|生活|おうち|家で|家の|家事|部屋|引っ越|引越|住む|住まい|片づけ|片付け|収納/],
  ['からだ', /運動|スポーツ|体を|からだ|健康|ダイエット|筋トレ|体力|やせ/],
  ['未来と宇宙', /未来|宇宙|SF|テクノロジー|技術|科学/i],
  ['人と気持ち', /友|家族|恋|気持ち|感情|人間関係|仲間|喜ばせ|喜んで|感謝|恩返し|役に立|ボランティア|助け|親孝行/],
  ['まちと乗りもの', /街|まち(?!が)|町|乗りもの|乗り物|都会|近所/],
  ['ふしぎと物語', /ふしぎ|不思議|物語|ファンタジー|魔法|おとぎ|こわい|怖|漫画|マンガ|まんが|ストーリー|脚本|シナリオ|小説|童話/],
  ['季節と行事', /季節|行事|イベント|お祝い|記念/],
];
const KIND_CUES = [['p', /場所|どこ|スポット|行き先|行ける/], ['h', /だれ(?!と)|誰(?!と)|キャラ|人物/], ['a', /こと|体験|やりたい|できる|遊び方/],
  ['t', /もの|モノ|グッズ|道具|アイテム|プレゼント/], ['e', /いつ|とき|イベント|行事/], ['f', /気持ち|気分|感情/]];
const STYLE_CUES = [
  [['who'], /だれと|誰と|いっしょ|一緒/], [['when'], /いつ/], [['where'], /どこで/],
  [['ask'], /質問|問い|なぜ|どうして|[?？]/], [['make'], /形に|作品|まとめ|何にする|発表/],
  [['who', 'when', 'where', 'how'], /具体|くわしく|詳しく|細かく|現実|実際/], [['mood'], /雰囲気|トーン/],
];
// 辞書にない言い回し → 近い辞書の言葉（「企画のネタ」→ ひらめき・発明 …）
const WORD_CUES = [
  [/企画|アイデア|ネタ|プロジェクト|新規|発想/, ['ひらめき', '発明', 'プレゼン', 'コンテスト']],
  [/副業|ビジネス|事業|起業|商売|開業|出店|お店を(?:開|始|出|やり|持)|店を(?:開|始|出|やり|持)/, ['お店やさん', '会社', '職人']],
  // 「お店えらび」は、食事や集まりの店を探す話（商売の話ではない）
  [/お店(?:えらび|選び|さがし|探し)|店(?:えらび|選び|さがし|探し)|お店を(?:えら|選|さが|探|決|予約)|店を(?:えら|選|さが|探|決|予約)|飲み会|食事会|ランチ会|会食|二次会/, ['居酒屋', 'メニュー', 'ごちそう', '鍋', 'お酒', '喫茶店', '乾杯']],
  [/ブログ|記事|文章|エッセイ|書きたい|書くこと/, ['作文', '日記', '新聞']],
  [/発表|スピーチ|プレゼン(?!ト)/, ['プレゼン', '会議']],
  [/送別|歓迎会|歓送迎|忘年会|新年会|宴会|パーティ|余興|出し物|打ち上げ|懇親|幹事/, ['乾杯', 'クイズ', 'カラオケ', '手品', '合唱', 'スピーチ', 'サプライズ', '花束']],
  [/週末|休日|休みの日|連休|過ごし方|時間の使い方|ひまつぶし|暇つぶし/, ['散歩', 'ピクニック', '映画', '読書', '昼寝', '喫茶店', 'ドライブ', '公園']],
  [/SNS|インスタ|投稿|ツイート|つぶやき|配信|映え/i, ['写真', 'スマホ', '動画', 'カメラ', '日記']],
  [/自由研究/, ['実験', '観察', '工作', '虫とり', '図鑑', '顕微鏡']],
  [/節約|貯金|お金をかけ|お金の使い/, ['お弁当', '家庭菜園', '図書館', '散歩']],
  [/贈|おくりもの|プレゼント|ギフト|祝|還暦|古希|喜寿|母の日|父の日|敬老|親孝行/, ['プレゼント', '花束', '手紙', 'ケーキ', 'アルバム', 'サプライズ', '温泉', '記念日']],
  [/気分転換|ストレス|リフレッシュ|息抜き|疲れ|癒や|癒さ|リラックス/, ['散歩', '深呼吸', '温泉', '昼寝', 'おふろ', 'サウナ', 'ハンモック', 'ストレッチ']],
  [/論文|卒論|レポート|題材|研究テーマ|課題/, ['研究', '図書館', '観察', '実験', '仮説', '質問', 'ノート', '発表']],
  [/カフェ|喫茶/, ['喫茶店', 'コーヒー', 'ケーキ', 'メニュー']],
  [/人前|話すのが|話し方|会話|雑談|自己紹介/, ['スピーチ', 'おしゃべり', '自己紹介', '緊張']],
  [/1on1|１on１|ワンオンワン|面談|面接|ヒアリング|聞くこと|聞きたいこと|話すこと|伝えること|引き継ぎ|引継ぎ|アイスブレイク|打ち合わせ|打合せ|ミーティング/i, ['質問', 'メモ', '相談', '目標', 'おしゃべり', '会議']],
  [/キャッチコピー|キャッチフレーズ|コピーを|コピーの|ネーミング|名前を(?:つけ|考え)|宣伝|広告|販促|チラシ|ポスター/, ['ひらめき', '合言葉', 'ことば', 'あだ名', '作文', '新聞']],
  [/買うもの|買いたい|買い出し|買い物|ショッピング/, ['買いもの', 'おみやげ', 'メモ']],
  [/挨拶の品|あいさつの品|手土産|手みやげ|お礼の品|お返し|差し入れ|お中元|お歳暮|お土産/, ['手みやげ', 'おかし', 'クッキー', 'せっけん', 'おみやげ', 'あいさつ']],
];
const WILD_CUE = /逆|反対|ちがう|違う|別の|変な|へんな|意外|おもしろ|面白|ありえない/;
// 条件の言い回し → 具体化の言葉（「もっと安く」→ お金をかけずに）
const COND_CUES = [
  [/安[くいめさ]|安上が|安あが|格安|割安|安価|お金|無料|節約|予算|[0-9０-９千万]円|円(まで|以内|以下)/, 'お金をかけずに'], [/手軽|かんたん|簡単|気軽|スマホ/, 'スマホひとつで'], [/ゆっくり|のんびり/, 'ゆっくり'], [/こっそり|内緒/, 'こっそり'],
  [/みんな|大勢|巻きこ/, 'みんなを巻きこんで'], [/手づくり|手作り|自分で作|自作/, '手づくりで'], [/初心者|はじめて|初めて|ゼロ/, 'ゼロから'],
  // 「ひとり5000円」「一人あたり」「ひとり分」は、1人ぶんの量の話。ひとりでやる、という意味ではない
  [/(?:ひとり|一人|ソロ)(?![\s　]*(?:[0-9０-９一二三四五六七八九十百千万数何]|あたり|当たり|当り|につき|ずつ|分|頭))/, 'ひとりで'], [/子ども|子供|こども/, '子どもと'], [/家族/, '家族と'], [/(?:友だち|友達|友人|仲間)(?:と|で|どうし|同士)/, '友だちと'], [/ペット|[犬猫]と|愛犬|愛猫/, 'ペットと'],
  [/祖父|祖母|おじいちゃん|おばあちゃん/, '祖父母と'], [/恋人|(?<![工丈])夫|妻|パートナー|大切な人/, '大切な人と'], [/近所/, 'ご近所さんと'],
  [/週末|休日|土日/, '今度の週末に'], [/朝/, '朝いちばんに'], [/夜(?!景)/, '真夜中に'], [/雨/, '雨の日に'], [/短[くいめ]|短時間|手短|すぐ(?!れ)|5分|すきま|スキマ/, '5分だけ'],
  [/毎日|習慣|続け/, '毎日すこしずつ'], [/仕事のあと|(?<!日)帰り(?:に|道|がけ)|仕事帰り|会社帰り|学校帰り/, '仕事のあとに'], [/家で|おうち|室内|インドア/, '家の中で'], [/オンライン|リモート|ネット/, 'オンラインで'],
  [/笑|わら|おもしろ|面白/, 'わらえる感じで'], [/ほっと|癒|リラックス|落ち着/, 'ほっとする感じで'], [/感動|泣/, 'じーんとくる感じで'], [/驚|びっくり|サプライズ/, 'びっくりさせたい'],
  [/まじめ|真剣|本気/, 'まじめに'], [/かっこ/, 'かっこよく'], [/なつかし|懐かし|レトロ/, 'なつかしく'], [/にぎやか|派手|盛り上/, 'にぎやかに'], [/シンプル|ミニマル/, 'シンプルに'],
];
const KANJI = /\p{sc=Han}/u;
const HIRA_ONLY = /^[\p{sc=Hiragana}ー]+$/u;
const KANA_ONLY = /^[\p{sc=Hiragana}\p{sc=Katakana}ー]+$/u;
const AFTER_NOUN = /^[とのをがはにでもへや、。！？!?\s　]/;
const KATA_ONLY = /^[\p{sc=Katakana}ー]+$/u;
const KATA_RUN_END = /[\p{sc=Katakana}ー]+$/u;
const KATA_RUN_START = /^[\p{sc=Katakana}ー]+/u;

/**
 * カタカナの言葉が、もっと長いカタカナ語の一部になっていない場所を探す（なければ -1）。
 * 「キャッチコピー」の「キャッチ」、「アイスブレイク」の「アイス」は別の言葉。
 * 「チョコケーキ」の「ケーキ」のように語のおしりにあるときと、「クリスマスケーキ」のように残りも辞書の言葉のときは拾う
 */
function kataAt(rest, n) {
  for (let i = rest.indexOf(n); i >= 0; i = rest.indexOf(n, i + 1)) {
    const left = (rest.slice(0, i).match(KATA_RUN_END) || [''])[0];
    const right = (rest.slice(i + n.length).match(KATA_RUN_START) || [''])[0];
    if (!right && (!left || len(n) >= 3)) return i;
    if ((!left || WORDS.has(left)) && (!right || WORDS.has(right))) return i;
  }
  return -1;
}

/** 文章にふくまれている辞書の言葉を、長いものから拾う */
function wordsIn(text) {
  const found = [];
  let rest = text;
  for (const n of WORD_NAMES) {
    const i = KATA_ONLY.test(n) ? kataAt(rest, n) : rest.indexOf(n);
    if (i < 0) continue;
    // 「から」「あわ」のような短いひらがなは、文の一部に誤って当たりやすい
    if (len(n) <= 3 && HIRA_ONLY.test(n) && !CONCEPTS.has(n)) continue;
    if (len(n) <= 2 && KANA_ONLY.test(n)) { const next = rest.slice(i + n.length); if (next && !AFTER_NOUN.test(next)) continue; }
    if (n === 'そば' && rest[i + 2] === 'に') continue; // 「そばにいる」
    if (n === 'たいこ' && i > 0 && rest[i + 3] === 'と') continue; // 「やりたいこと」「知りたいこと」
    found.push(WORDS.get(n));
    rest = rest.split(n).join('　');
  }
  // 1文字の見出し語（海・山・夏など）は、熟語の一部でないときだけ
  for (const c of CONCEPTS.values()) {
    if (len(c.name) !== 1) continue;
    const i = rest.indexOf(c.name);
    if (i < 0 || KANJI.test(rest[i - 1] || '') || KANJI.test(rest[i + 1] || '')) continue;
    found.push(WORDS.get(c.name));
  }
  return found;
}

function readText(text = '') {
  const hits = wordsIn(text);
  const cued = []; // 言い回しから読みかえた言葉（「送別会の出し物」→ 乾杯・クイズ …）
  for (const [re, names] of WORD_CUES) {
    if (!re.test(text)) continue;
    for (const n of names) { const w = WORDS.get(n); if (w && !hits.includes(w)) { hits.push(w); cued.push(w); } }
  }
  return {
    hits,
    cued,
    domains: DOMAIN_CUES.filter(([, re]) => re.test(text)).map(([d]) => d),
    kinds: new Set(KIND_CUES.filter(([, re]) => re.test(text)).map(([k]) => k)),
    cats: [...new Set(STYLE_CUES.filter(([, re]) => re.test(text)).flatMap(([c]) => c))],
    conds: COND_CUES.filter(([re]) => re.test(text)).map(([, name]) => CHIP_BY_NAME.get(name)).filter(Boolean),
    wild: WILD_CUE.test(text),
  };
}

/** AIなしで、この文から話題（言葉・ジャンル・場所や人の指定）を読み取れるか。読み取れないテーマは、なぞっても反映できない。「こと」「もの」「いつ」だけでは、話題は分からない */
export function themeReadable(text = '') {
  const read = readText(text);
  return read.hits.length > 0 || read.domains.length > 0 || narrowKinds(read).length > 0;
}

// 種類の指定のうち、それだけで話題になるもの（場所・人・気持ち）。「こと」「もの」「とき」は、どんな話題にも付く
const BROAD_KINDS = new Set(['a', 't', 'e']);
const narrowKinds = (read) => [...read.kinds].filter((k) => !BROAD_KINDS.has(k));

/** 文章の手がかりに合う言葉 → 点数 */
function poolFor(read, withHits = false) {
  const score = new Map();
  const bump = (name, s) => score.set(name, (score.get(name) || 0) + s);
  for (const w of read.hits) { if (withHits) bump(w.name, 3.5); for (const l of w.links) bump(l, 3); }
  // 読みかえた言葉は、それ自体が話題の言葉なので、つながりの先の言葉より先に出す
  if (!withHits) for (const w of read.cued) bump(w.name, 10);
  for (const d of read.domains) for (const n of DOMAINS[d]) bump(n, 2);
  // 「場所」「こと」などの指定。「こと」「もの」「いつ」は広すぎるので、話題の手がかり（言葉・ジャンル）がないときは、これだけで辞書全体から選ばない
  // （「部下との1on1で話すこと」の「こと」だけで「バレーボール」「洗たく」が出てしまう）
  const kinds = read.hits.length || read.domains.length ? [...read.kinds] : narrowKinds(read);
  if (kinds.length) for (const c of CONCEPTS.values()) if (kinds.includes(c.kind)) bump(c.name, 1);
  for (const [name, s] of score) if (read.kinds.has(WORDS.get(name).kind)) score.set(name, s + 1.5);
  return score;
}

/** 点数の高い順。同じ点数なら、まだ出していないものを先に */
const ranked = (score) => freshFirst([...score.keys()], (x) => `w:${x}`).sort((a, b) => score.get(b) - score.get(a));

/** 2つの言葉を、種類に合う形でひとつの名前にする（もと x に y を足す） */
function blend(x, y) {
  const table = (LEAPS[x.kind] || LEAP_DEFAULT)[y.kind] || LEAP_DEFAULT[y.kind] || [(a, b) => `${b}と${a}`];
  return shuffled(table).map((f) => f(x.text, y.text)).find((nm) => len(nm) <= NAME_MAX) || null;
}

const wordOf = (name) => WORDS.get(name) || baseOf(name);

/**
 * ひとこと指示: 文章の手がかり（言葉・ジャンル・種類・切り口）に合うものを返す
 * @param {{text:string, focus?:string|null, around?:string[], n:number, avoid?:string[], lineage?:string[]}} p
 *   focus: 指示をつけた言葉（何もない所なら null） / around: 近くにある言葉
 */
export function seedGuide({ text = '', focus = null, around = [], n, avoid = [], lineage = [] }) {
  if (n <= 0) return [];
  const read = readText(text);
  const taken = new Set([...avoid, text, focus, ...lineage].filter(Boolean).map(norm));
  const out = [];
  const add = (emoji, nm) => {
    if (!nm || len(nm) > NAME_MAX || taken.has(norm(nm))) return false;
    taken.add(norm(nm));
    out.push({ emoji, name: nm });
    return true;
  };
  const f = focus ? core(focus) : null;
  const fw = focus ? wordOf(focus) : null;
  const pool = poolFor(read);
  // 手がかりが「こと」「もの」などの種類だけのとき: もとの言葉・近くの言葉につながるものの中から、その種類のものを選ぶ
  if (read.kinds.size && !read.hits.length && !read.domains.length) {
    for (const w of [fw, ...around.map(wordOf)]) {
      if (w) for (const l of w.links) if (read.kinds.has(WORDS.get(l)?.kind)) pool.set(l, (pool.get(l) || 0) + 2);
    }
  }
  // もとの言葉・近くの言葉にもつながるものを上に
  if (fw) for (const l of fw.links) if (pool.has(l)) pool.set(l, pool.get(l) + 4);
  for (const a of around) { const w = wordOf(a); if (w) for (const l of w.links) if (pool.has(l) || !text) pool.set(l, (pool.get(l) || 0) + 1); }
  const list = ranked(pool);
  const usedCats = new Set();

  const gens = {
    word() {
      for (const nm of list) if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
      return false;
    },
    hit() { // 指示に出てきた言葉そのもの。もとの言葉があるときは、それと組み合わせる
      for (const w of read.hits) {
        if (f) { if (f.text !== w.name && add(w.emoji, blend(f, { text: w.name, kind: w.kind }))) return true; }
        else if (add(w.emoji, w.name)) return true;
      }
      return false;
    },
    cond() { // 「もっと安く」→ お金をかけずに温泉
      for (const c of read.conds) if (add(c.emoji, f ? `${c.name}${f.text}` : c.name)) return true;
      return false;
    },
    wild() { // 「意外な」: もとの言葉がないときは、遠い言葉どうしをぶつける
      const far = freshFirst([...CONCEPTS.values()].filter((c) => len(c.name) <= 5 && !taken.has(norm(c.name))), (c) => `w:${c.name}`);
      const a = far[0], b = far.find((c) => c.domain !== a.domain);
      if (!a || !b || !add(b.emoji, blend({ text: a.name, kind: a.kind }, { text: b.name, kind: b.kind }))) return false;
      touch(`w:${a.name}`); touch(`w:${b.name}`);
      return true;
    },
    chip() {
      for (const cat of [...read.cats.filter((c) => !usedCats.has(c)), ...read.cats]) {
        for (const c of freshFirst(CHIPS_BY_CAT[cat], (x) => `c:${x.name}`)) {
          if (add(c.emoji, c.name)) { usedCats.add(cat); touch(`c:${c.name}`); return true; }
        }
      }
      return false;
    },
  };

  const found = list.length > 0 || read.hits.length > 0;
  let plan;
  if (found) {
    plan = ['hit', ...Array(Math.max(n - 1, 0)).fill('word')];
    if (read.cats.length && n >= 2) plan[n - 1] = 'chip';
  } else if (read.cats.length) plan = Array(n).fill('chip');
  else plan = [];
  if (f && read.conds.length) plan.unshift('cond');
  if (read.wild) { if (f) plan = plan.slice(0, Math.max(n - 1, 0)); else plan = [...plan.slice(0, Math.max(n - 2, 0)), 'wild', 'wild']; } // もとの言葉があれば、下で遠い言葉とぶつける
  for (const step of plan) {
    if (out.length >= n) break;
    if (!gens[step]() && found) gens.word();
  }
  // 手がかりが足りないぶんは、もとの言葉（なければ指示そのもの）を深掘りして補う
  if (out.length < n) {
    const subject = focus || (len(text) <= 7 ? text : null);
    const rest = subject
      ? seedDeepen(subject, n - out.length, [...taken], lineage, { far: read.wild })
      : ['ask', 'make', 'who', 'where'].slice(0, n - out.length).map((cat) => {
        const c = freshFirst(CHIPS_BY_CAT[cat], (x) => `c:${x.name}`).find((x) => !taken.has(norm(x.name)));
        touch(`c:${c.name}`);
        return { emoji: c.emoji, name: c.name };
      });
    out.push(...rest);
  }
  return out.slice(0, n);
}

/** まわりと混ぜて深める: 近くの言葉と組み合わせた形と、両方につながる言葉を返す */
export function seedAround({ name, around = [], n, avoid = [], lineage = [] }) {
  if (n <= 0) return [];
  const taken = new Set([...avoid, name, ...lineage].map(norm));
  const out = [];
  const add = (emoji, nm) => {
    if (!nm || len(nm) > NAME_MAX || taken.has(norm(nm))) return false;
    taken.add(norm(nm));
    out.push({ emoji, name: nm });
    return true;
  };
  const f = core(name);
  const fw = wordOf(name);
  const conds = around.map((a) => CHIP_BY_NAME.get(a)).filter(Boolean);
  const near = shuffled(around.filter((a) => !CHIP_BY_NAME.has(a)).map((a) => ({ c: core(a), w: wordOf(a) })).filter((x) => !x.c.text.includes(f.text) && !f.text.includes(x.c.text)));
  const score = new Map();
  for (const x of near) if (x.w) for (const l of x.w.links) score.set(l, (score.get(l) || 0) + 1 + (fw?.links.has(l) ? 3 : 0));
  const list = ranked(score);
  let turn = 0;

  const gens = {
    blend() { // 「ねこのいる温泉」のように、近くの言葉を足した形
      for (let k = 0; k < near.length; k++) {
        const x = near[turn++ % near.length];
        if (add(emojiFor(x.c.text), blend(f, x.c))) return true;
      }
      return false;
    },
    bridge() { // もとの言葉と近くの言葉を橋わたしする言葉
      for (const nm of list) if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
      return false;
    },
    cond() { // 近くにある条件（家族と・物語にする など）を重ねる
      for (const c of shuffled(conds)) {
        if (add(c.emoji, c.cat === 'make' ? `${f.text}${c.particle}${c.name}` : `${c.name}${f.text}`)) return true;
      }
      return false;
    },
  };
  const plan = ['blend', 'bridge', conds.length ? 'cond' : 'blend'];
  for (let i = 0; out.length < n && i < n * 2; i++) {
    const step = plan[i % plan.length];
    if (!gens[step]()) ['blend', 'bridge', 'cond'].some((b) => b !== step && gens[b]());
    if (i >= n && out.length === 0) break;
  }
  if (out.length < n) out.push(...seedDeepen(name, n - out.length, [...taken], lineage));
  return shuffled(out.slice(0, n));
}

/** まわりに合わせて作り直す: 近くの言葉からいちばん多くつながる言葉に置きかえる */
export function seedRemake({ name, around = [], avoid = [] }) {
  const taken = new Set([...avoid, name].map(norm));
  const score = new Map();
  for (const a of around) {
    const w = wordOf(a);
    if (w) for (const l of w.links) if (!taken.has(norm(l))) score.set(l, (score.get(l) || 0) + 1 + (CONCEPTS.has(l) ? 0.5 : 0));
  }
  const hit = ranked(score)[0];
  if (hit) { touch(`w:${hit}`); return { emoji: WORDS.get(hit).emoji, name: hit }; }
  // 近くに手がかりがないとき: 同じジャンルの別の言葉
  const home = CONCEPTS.get(name)?.domain || CONCEPTS.get(wordOf(name)?.name)?.domain;
  return seedSpawn(home ? [home] : [pick(Object.keys(DOMAINS))], 1, [...taken])[0];
}

export function emojiFor(name) {
  const w = WORDS.get(name) || CHIP_BY_NAME.get(name) || baseOf(name);
  return w ? w.emoji : pick(['✨', '💭', '🌀', '🔮', '🎈', '🫧', '🌟']);
}
