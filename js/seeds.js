// たねモード: AIを使わずに連想を広げる仕組みと、ジェスチャー → ムードの対応表
//
// 似た結果ばかりにならないよう、次の4つを組み合わせる。
//   つながり … 辞書 (lexicon.js) の言葉のネットワークをたどる（温泉 → 浴衣 → 花火）
//   ずらし   … 時間・大きさ・五感・問いなどの切り口で見方を変える（100年後の温泉）
//   飛躍     … 遠いジャンルの言葉とぶつける（ロボットのための温泉）
//   具体化   … だれと・いつ・どこで・何にする、を足していく（家族と / 物語にする）
// 最近出した言葉と切り口は覚えておき、まだ出していないものを優先する。
import { CONCEPTS, DOMAINS, WORDS } from './lexicon.js?v=3';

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
  return { chips, words, domains: [...new Set(domains)], hue: Math.round(deg + 20) % 360 };
}

/** ムードに合うジャンルを1つ選ぶ（ときどき寄り道する） */
export function pickDomain(mood) {
  return Math.random() < 0.75 ? pick(mood.domains) : pick(Object.keys(DOMAINS));
}

// ---------- ずらし: 見方を変える切り口 ----------
// [グループ, 絵文字, つくり方, 使える種類（省略＝どんな言葉にも使える）]
const TWISTS = [
  ['time', '🕰️', (x) => `100年後の${x}`], ['time', '🦕', (x) => `大昔の${x}`], ['time', '🌙', (x) => `真夜中の${x}`],
  ['time', '🌅', (x) => `夜明けの${x}`], ['time', '🧒', (x) => `子どものころの${x}`, 'tpahe'], ['time', '☔', (x) => `雨の日の${x}`, 'tpah'],
  ['time', '🎌', (x) => `年に一度の${x}`, 'tpaf'], ['time', '⏱️', (x) => `5分だけの${x}`, 'ape'],

  ['scale', '🔬', (x) => `世界一小さな${x}`, 'tphe'], ['scale', '🏔️', (x) => `巨大な${x}`, 'tphe'], ['scale', '👝', (x) => `ポケットに入る${x}`, 'tphe'],
  ['scale', '🏙️', (x) => `街じゅうが${x}`, 'tahef'], ['scale', '🌍', (x) => `世界の${x}`], ['scale', '🏠', (x) => `わが家の${x}`, 'tpae'],

  ['flip', '🚫', (x) => `${x}のない世界`], ['flip', '🙃', (x) => `さかさまの${x}`, 'tpe'], ['flip', '🙅', (x) => `${x}が苦手な人`, 'tpahe'],
  ['flip', '🫥', (x) => `見えない${x}`, 'tph'], ['flip', '💬', (x) => `しゃべる${x}`, 'tph'], ['flip', '🪽', (x) => `空飛ぶ${x}`, 'tph'],
  ['flip', '❌', (x) => `${x}禁止の日`, 'tahe'], ['flip', '🤫', (x) => `ひみつの${x}`],

  ['sense', '👂', (x) => `${x}の音`], ['sense', '👃', (x) => `${x}の匂い`, 'tpahe'], ['sense', '✋', (x) => `${x}の手ざわり`, 'tph'],
  ['sense', '🎨', (x) => `${x}の色`], ['sense', '👅', (x) => `${x}の味`, 'te'], ['sense', '🌡️', (x) => `${x}の温度`],

  ['who', '🏅', (x) => `${x}名人`, 'tpa'], ['who', '🎓', (x) => `${x}はかせ`, 'tpahe'], ['who', '🌱', (x) => `はじめての${x}`],
  ['who', '🎒', (x) => `ひとりきりの${x}`, 'tpae'], ['who', '👯', (x) => `${x}好きの集まり`, 'tpahe'], ['who', '🧓', (x) => `おじいちゃんの${x}`, 'tpae'],
  ['who', '👶', (x) => `赤ちゃんと${x}`, 'tpahe'],

  ['do', '🎁', (x) => `${x}を贈る`, 'taef'], ['do', '🧺', (x) => `${x}を集める`], ['do', '🧑‍🏫', (x) => `${x}を教える`, 'taf'],
  ['do', '📓', (x) => `${x}を記録する`], ['do', '🔧', (x) => `${x}を直す`, 'tp'], ['do', '🪴', (x) => `${x}を育てる`, 'thf'],
  ['do', '🧭', (x) => `${x}をめぐる旅`], ['do', '🔢', (x) => `${x}を数える`, 'tphe'], ['do', '🛡️', (x) => `${x}を守る`, 'tphef'],
  ['do', '🔍', (x) => `${x}をさがす`], ['do', '🎭', (x) => `${x}になりきる`, 'th'], ['do', '📣', (x) => `${x}を広める`, 'taf'],

  ['form', '📚', (x) => `${x}図鑑`], ['form', '🗺️', (x) => `${x}の地図`], ['form', '🎵', (x) => `${x}の歌`], ['form', '🎮', (x) => `${x}ゲーム`],
  ['form', '📰', (x) => `${x}新聞`], ['form', '🏛️', (x) => `${x}の博物館`], ['form', '📅', (x) => `${x}カレンダー`], ['form', '🏫', (x) => `${x}の学校`],
  ['form', '🎌', (x) => `${x}の日`, 'tpahf'], ['form', '🔮', (x) => `${x}占い`, 'tphf'], ['form', '❓', (x) => `${x}クイズ`], ['form', '📖', (x) => `${x}の絵本`],
  ['form', '📔', (x) => `${x}日記`], ['form', '🏆', (x) => `${x}選手権`], ['form', '🏪', (x) => `${x}専門店`, 'thf'],

  ['ask', '💗', (x) => `なぜ${x}が好き？`], ['ask', '🥚', (x) => `${x}のはじまり`], ['ask', '🔐', (x) => `${x}のひみつ`], ['ask', '💨', (x) => `${x}が消えたら？`],
  ['ask', '🌟', (x) => `理想の${x}`], ['ask', '🎭', (x) => `${x}の裏がわ`], ['ask', '➡️', (x) => `${x}のつぎ`], ['ask', '🥇', (x) => `最高の${x}とは？`],
  ['ask', '🤔', (x) => `${x}って何だろう`],
].map(([group, emoji, make, kinds], i) => ({ id: `t${i}`, group, emoji, make, kinds }));

// ---------- 飛躍: 遠い言葉とぶつける。[もとの言葉の種類][ぶつける言葉の種類] ----------
const LEAP_DEFAULT = {
  p: [(x, y) => `${y}の${x}`, (x, y) => `${y}で出会う${x}`],
  h: [(x, y) => `${y}と${x}`, (x, y) => `${y}のための${x}`, (x, y) => `${y}がつくる${x}`],
  e: [(x, y) => `${y}の${x}`, (x, y) => `${y}だけの${x}`],
  t: [(x, y) => `${y}みたいな${x}`, (x, y) => `${x}と${y}`, (x, y) => `${y}つきの${x}`],
  a: [(x, y) => `${x}と${y}`, (x, y) => `${y}のあとの${x}`],
  f: [(x, y) => `${y}の${x}`, (x, y) => `${y}をくれる${x}`],
};
const LEAPS = {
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
function baseOf(name) {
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

/** 文や動詞っぽい言葉には切り口をかぶせない（「とろけるの地図」のようになるため） */
function twistable(name, kind) {
  if (len(name) > 7) return false;
  if (kind !== '?') return true;
  return !/[のをがにでへ]/.test(name.slice(1, -1)) && !/[るうくすつむぐぶい？]$/.test(name);
}

/** 合体・つながり用に、長い名前を短い核にする */
function core(name) {
  const w = WORDS.get(name);
  if (w && len(name) <= 7) return { text: name, kind: w.kind };
  const b = baseOf(name);
  if (b && len(b.name) <= 7) return { text: b.name, kind: b.kind };
  return { text: len(name) <= 7 ? name : [...name].slice(0, 6).join(''), kind: w?.kind || '?' };
}

// ---------- 広げる ----------
/** スワイプ: ムードのジャンルを中心に、3つに1つは別ジャンルへ寄り道する */
export function seedSpawn(domains, n, avoid = []) {
  const taken = new Set(avoid.map(norm));
  const all = Object.keys(DOMAINS);
  const main = shuffled(domains.filter((d) => DOMAINS[d]));
  const out = [];
  for (let i = 0; i < n; i++) {
    const detour = !main.length || i % 3 === 2;
    const order = detour
      ? [...shuffled(all.filter((d) => !main.includes(d))), ...main]
      : [main[(i - Math.floor(i / 3)) % main.length], ...shuffled(all)];
    for (const d of order) {
      const name = freshFirst(DOMAINS[d], (x) => `w:${x}`).find((x) => !taken.has(norm(x)));
      if (!name) continue;
      taken.add(norm(name));
      touch(`w:${name}`);
      out.push({ emoji: CONCEPTS.get(name).emoji, name });
      break;
    }
  }
  return out;
}

/**
 * タップ: 言葉の種類に合わせて、つながり・ずらし・飛躍・具体化を混ぜて返す
 * @param {string} name 深掘りする言葉
 * @param {number} n
 * @param {string[]} avoid すでに画面にある言葉
 * @param {string[]} lineage 親をさかのぼった言葉
 */
export function seedDeepen(name, n, avoid = [], lineage = []) {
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
  // つながりをたどる元: その言葉自身 → ふくまれる言葉 → 親をさかのぼって見つかる言葉
  const ancestor = () => {
    for (const a of lineage.slice().reverse()) { const w = WORDS.get(a) || baseOf(a); if (w) return w; }
    return null;
  };
  const word = info.word || info.base || ancestor();
  const subject = info.type === 'word' ? name : info.type === 'free' ? name : null; // ずらし・飛躍の対象
  const kind = info.type === 'word' ? info.word.kind : '?';

  const gens = {
    near() {
      if (!word) return false;
      for (const nm of freshFirst([...word.links], (x) => `w:${x}`)) {
        if (add(WORDS.get(nm).emoji, nm)) { touch(`w:${nm}`); return true; }
      }
      return false;
    },
    twist() {
      if (!subject || !twistable(subject, kind)) return false;
      const ok = TWISTS.filter((t) => !usedGroups.has(t.group) && (!t.kinds || t.kinds.includes(kind)));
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
      const home = CONCEPTS.get(subject)?.domain;
      const far = [...CONCEPTS.values()].filter((c) => c.domain !== home && len(c.name) <= 6 && !taken.has(norm(c.name)));
      for (const y of freshFirst(far, (c) => `w:${c.name}`).slice(0, 12)) {
        const table = (LEAPS[kind] || LEAP_DEFAULT)[y.kind] || LEAP_DEFAULT[y.kind];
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
    const wild = Math.random() < 0.5 ? 'twist' : 'leap';
    if (open >= 2) plan = Math.random() < 0.7 ? ['near', 'near', wild] : ['near', 'twist', 'leap'];
    else if (open === 1) plan = ['near', 'twist', 'leap'];
    else plan = ['twist', 'leap', ['make']];
  } else if (info.type === 'composed') {
    plan = [['make'], [...SCENE, ...STYLE], 'near'];
  } else if (info.type === 'chip') {
    const others = ALL.filter((c) => c !== info.chip.cat && c !== 'ask');
    plan = [others, info.chip.cat === 'ask' ? others : ['ask'], 'near'];
  } else {
    plan = twistable(name, '?') ? ['twist', 'leap', ['make']] : [['make'], SCENE, STYLE];
  }

  const run = (step) => (Array.isArray(step) ? gens.chip(step) : gens[step]());
  const backups = ['near', 'twist', 'leap', ALL];
  for (let i = 0; out.length < n && i < n * 2; i++) {
    const step = plan[i % plan.length];
    if (run(step)) continue;
    backups.some((b) => b !== step && run(b));
  }
  if (out.length < n) out.push(...seedSpawn(shuffled(Object.keys(DOMAINS)).slice(0, 2), n - out.length, [...taken]));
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

export function seedFuse(members) {
  const chips = members.map((m) => CHIP_BY_NAME.get(m.name)).filter(Boolean);
  const things = members.filter((m) => !CHIP_BY_NAME.has(m.name)).map((m) => core(m.name));
  const extra = (rest) => rest.map((x) => `「${x}」`).join('');
  const tail = () => {
    const q = freshFirst(QUESTIONS, (x) => `q:${x}`)[0];
    touch(`q:${q}`);
    return q;
  };

  if (things.length < 2) {
    const x = things[0]?.text || members[0].name;
    const cond = chips.map((c) => c.name);
    const make = chips.find((c) => c.cat === 'make');
    const name = make ? `${x}${make.particle}${make.name}` : `${cond[0] || ''}${x}`;
    return { emoji: make?.emoji || pick(['✨', '💡', '🪄']), name: [...name].slice(0, 16).join(''), desc: `「${x}」に${extra(cond)}を重ねてみる。${tail()}` };
  }

  const [A, B] = things;
  const cands = [];
  for (const p of FUSE_TYPED) {
    if (p.ka === A.kind && p.kb === B.kind) cands.push({ p, a: A.text, b: B.text });
    else if (p.ka === B.kind && p.kb === A.kind) cands.push({ p, a: B.text, b: A.text });
  }
  const any = FUSE_ANY.map((p) => (Math.random() < 0.5 ? { p, a: A.text, b: B.text } : { p, a: B.text, b: A.text }));
  // まだ使っていない形を優先しつつ、種類に合う形が上位にあればそれを前に出す
  const order = freshFirst([...cands, ...any], (c) => c.p.id);
  const typedAt = order.slice(0, 8).findIndex((c) => cands.includes(c));
  if (typedAt > 0 && Math.random() < 0.6) order.unshift(...order.splice(typedAt, 1));
  const hit = order.find((c) => len(c.p.name(c.a, c.b)) <= 15) || order[0];
  touch(hit.p.id);
  let desc = hit.p.lead(hit.a, hit.b);
  const rest = [...things.slice(2).map((t) => t.text), ...chips.map((c) => c.name)];
  if (rest.length) desc += `${extra(rest.slice(0, 3))}も足して。`;
  return { emoji: hit.p.emoji, name: [...hit.p.name(hit.a, hit.b)].slice(0, 16).join(''), desc: desc + (hit.p.ask || tail()) };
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
 * @param {{names:string[], fusions?:string[], parents?:Record<string,string>}} p
 *   names: 手をかけた順の言葉 / fusions: 囲んで生まれたアイデア / parents: 言葉 → 親の言葉
 */
export function seedCrystal({ names = [], fusions = [], parents = {} }) {
  const plain = names.filter((n) => !CHIP_BY_NAME.has(n));
  // 具体化（家族と・物語にする など）は、それがぶら下がっている言葉の条件として扱う
  const ownerOf = (n) => {
    let p = parents[n];
    for (let i = 0; p && CHIP_BY_NAME.has(p) && i < 8; i++) p = parents[p];
    return p || null;
  };
  const attached = names.filter((n) => CHIP_BY_NAME.has(n)).map((n) => ({ chip: CHIP_BY_NAME.get(n), owner: ownerOf(n) }));
  const made = attached.find((x) => x.chip.cat === 'make' && x.owner);
  const subject = fusions[0] || made?.owner || plain[0] || names[0] || 'これ';
  const chips = attached.filter((x) => x.owner === subject).map((x) => x.chip);
  const hints = plain.filter((n) => n !== subject).slice(0, 3);
  const make = chips.find((c) => c.cat === 'make');
  const scene = chips.filter((c) => ['who', 'when', 'where', 'how', 'mood'].includes(c.cat)).slice(0, 3).map((c) => c.name);
  const asks = chips.filter((c) => c.cat === 'ask').slice(0, 2).map((c) => c.name);

  const titles = make
    ? [`${subject}${make.particle}${make.name}`]
    : [`${subject}の最初の一歩`, `わたしの${subject}計画`, `${subject}から広がること`, `${subject}、はじめます`, `${subject}を形にする`];
  const title = freshFirst(titles.filter((t) => len(t) <= 26), (x) => `k:${x.replace(subject, '')}`)[0] || [...subject].slice(0, 26).join('');
  touch(`k:${title.replace(subject, '')}`);

  const opening = make
    ? `「${subject}」${make.particle}${make.tai}たいです。`
    : pick([`「${subject}」というイメージが気になっています。`, `「${subject}」から何か始めてみたいです。`, `いま「${subject}」にいちばん心が動いています。`]);
  let wish = opening;
  if (scene.length) wish += `条件は${quote(scene)}です。`;
  if (hints.length) wish += `${quote(hints)}もヒントになりそうです。`;
  wish += asks.length ? `特に${quote(asks)}を知りたいです。` : pick(['自分に合った楽しみ方と、最初の一歩を見つけたいです。', 'どう形にできるか、いっしょに考えてほしいです。', 'まず何から手をつけるとよいか知りたいです。']);
  return { title, wish };
}

export function emojiFor(name) {
  const w = WORDS.get(name) || CHIP_BY_NAME.get(name) || baseOf(name);
  return w ? w.emoji : pick(['✨', '💭', '🌀', '🔮', '🎈', '🫧', '🌟']);
}
