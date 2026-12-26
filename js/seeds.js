// たね辞書: AIなしでも動くための連想データと、ジェスチャー → ムードの対応表

export const DOMAINS = {
  '食べもの': [['🍙', 'おにぎり'], ['🍜', 'ラーメン'], ['☕', 'コーヒー'], ['🍰', 'ケーキ'], ['🍛', 'カレー'], ['🍞', '焼きたてパン'], ['🍵', 'お茶'], ['🍣', 'おすし'], ['🥟', 'ぎょうざ'], ['🍫', 'チョコレート'], ['🍺', 'ビール'], ['🍳', '朝ごはん']],
  '旅': [['🗻', '富士山'], ['🚃', 'ローカル線'], ['🏝️', '南の島'], ['♨️', '温泉'], ['🏕️', 'キャンプ'], ['🗺️', '古い地図'], ['🧳', 'スーツケース'], ['🌉', '夜景'], ['⛩️', '神社'], ['🚲', '自転車旅'], ['✈️', '空港'], ['🏯', 'お城']],
  '自然': [['🌊', '海'], ['🌲', '森'], ['🌸', '桜'], ['🌙', '月'], ['⭐', '星空'], ['🌈', '虹'], ['🍂', '落ち葉'], ['⛰️', '山'], ['🌻', 'ひまわり'], ['☔', '雨の日'], ['❄️', '雪'], ['🌅', '朝焼け']],
  'いきもの': [['🐈', 'ねこ'], ['🐕', 'いぬ'], ['🐦', '小鳥'], ['🐟', 'さかな'], ['🐝', 'ミツバチ'], ['🦉', 'フクロウ'], ['🐢', 'カメ'], ['🦋', 'ちょうちょ'], ['🐘', 'ゾウ'], ['🐧', 'ペンギン'], ['🦖', '恐竜'], ['🐋', 'クジラ']],
  '音と遊び': [['🎸', 'ギター'], ['🎹', 'ピアノ'], ['🎧', 'ヘッドホン'], ['🎤', 'カラオケ'], ['🎮', 'ゲーム'], ['🎲', 'ボードゲーム'], ['🧩', 'パズル'], ['🎬', '映画'], ['📚', 'マンガ'], ['🎪', 'お祭り'], ['🎯', 'ダーツ'], ['🪁', 'たこあげ']],
  'つくる': [['🎨', '絵の具'], ['✂️', '工作'], ['🧶', '編みもの'], ['📷', 'カメラ'], ['🪵', '木工'], ['🧵', 'ミシン'], ['🖋️', '万年筆'], ['🏺', '陶芸'], ['🧱', 'ブロック'], ['🪴', '盆栽'], ['🥘', '料理'], ['📓', 'ノート']],
  '仕事と学び': [['💻', 'パソコン'], ['📊', 'グラフ'], ['📝', 'メモ'], ['📅', '予定表'], ['💡', 'ひらめき'], ['📮', '手紙'], ['🔍', '虫めがね'], ['🧪', '実験'], ['📖', '辞書'], ['🗂️', '整理整頓'], ['🎓', '卒業式'], ['⏰', '目覚まし']],
  '暮らし': [['🏠', 'わが家'], ['🛋️', 'ソファ'], ['🛁', 'おふろ'], ['🧺', '洗たく'], ['🪟', '窓辺'], ['🛒', '買いもの'], ['🕯️', 'キャンドル'], ['🧸', 'ぬいぐるみ'], ['🚪', '玄関'], ['🌿', '観葉植物'], ['🛏️', 'おふとん'], ['👟', 'スニーカー']],
  'からだ': [['🏃', 'ランニング'], ['🧘', 'ヨガ'], ['⚽', 'サッカー'], ['🏊', '水泳'], ['🥾', '山登り'], ['🚶', '散歩'], ['💤', '昼寝'], ['🏓', '卓球'], ['🛹', 'スケボー'], ['💃', 'ダンス']],
  '未来と宇宙': [['🚀', 'ロケット'], ['🤖', 'ロボット'], ['🪐', '土星'], ['🛸', 'UFO'], ['🌍', '地球'], ['🔭', '望遠鏡'], ['🧬', 'DNA'], ['🏙️', '未来都市'], ['⚡', '電気'], ['🛰️', '人工衛星'], ['👽', '宇宙人'], ['🧠', '脳']],
  '人と気持ち': [['🎁', 'プレゼント'], ['💌', 'ラブレター'], ['🎂', '誕生日'], ['👋', 'はじめまして'], ['🤝', '握手'], ['😂', '大笑い'], ['🥹', 'うれし泣き'], ['👪', '家族'], ['🧓', 'おばあちゃん'], ['🎉', 'お祝い'], ['🫶', 'ありがとう'], ['🏫', '同窓会']],
};

// 深掘り用の「切り口」テンプレート（AIなしのとき）
export const FACETS = [
  ['📖', (x) => `${x}の物語`], ['🏆', (x) => `${x}ランキング`], ['🗺️', (x) => `${x}の地図`],
  ['📔', (x) => `${x}日記`], ['🧪', (x) => `${x}の作り方`], ['🕰️', (x) => `${x}の歴史`],
  ['🔮', (x) => `未来の${x}`], ['🌱', (x) => `はじめての${x}`], ['🎨', (x) => `${x}を絵にする`],
  ['📝', (x) => `${x}の計画`], ['🎓', (x) => `${x}を教える`], ['🎵', (x) => `${x}の歌`],
  ['🎮', (x) => `${x}ゲーム`], ['❓', (x) => `${x}クイズ`], ['🎁', (x) => `${x}を贈る`],
  ['🔬', (x) => `${x}のひみつ`],
];

export const RELATIONS = ['いっしょに楽しむ', 'から生まれる', 'のために', 'に似ている', 'へ続く道', 'を変える', 'で出会う', 'のとなりに', 'を思い出す'];

const DIRS = [
  // 角度(度, 右=0, 下=90) の中心順
  { key: 'right', chip: '冒険', words: '前へ進む・冒険・外の世界', domains: ['旅', 'からだ'] },
  { key: 'down-right', chip: 'ものづくり', words: '手を動かす・ものづくり・工夫', domains: ['つくる', '仕事と学び'] },
  { key: 'down', chip: '暮らし', words: '足もと・毎日の暮らし・土と根っこ', domains: ['暮らし', '食べもの'] },
  { key: 'down-left', chip: 'ひとやすみ', words: '休む・おうち時間・ほっとする', domains: ['暮らし', '食べもの'] },
  { key: 'left', chip: 'なつかしさ', words: 'ふりかえる・なつかしさ・思い出', domains: ['人と気持ち', '音と遊び'] },
  { key: 'up-left', chip: 'あこがれ', words: 'あこがれ・やさしい気持ち・大切な人', domains: ['人と気持ち', '自然'] },
  { key: 'up', chip: '夢', words: '空を見上げる・未来・夢', domains: ['未来と宇宙', '自然'] },
  { key: 'up-right', chip: '挑戦', words: '挑戦・旅立ち・新しい世界', domains: ['旅', '未来と宇宙'] },
];

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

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
    return { chips: ['集まる'], words: 'まるい・包みこむ・人が集まる場所', domains: ['人と気持ち', '暮らし', '音と遊び'], hue: 335 };
  }
  const deg = (Math.atan2(s.dy, s.dx) * 180 / Math.PI + 360) % 360;
  const dir = DIRS[Math.round(deg / 45) % 8];
  const chips = [dir.chip];
  let words = dir.words;
  const speed = s.len / Math.max(s.dur, 1); // px/ms
  const wiggle = s.len / Math.max(Math.hypot(s.dx, s.dy), 1);
  if (wiggle > 1.45) { chips.push('あそび心'); words += '・あそび心・ゆらゆら'; }
  else if (speed > 1.3) { chips.push('いきおい'); words += '・いきおい・刺激'; }
  else if (speed < 0.35) { chips.push('じっくり'); words += '・おだやか・じっくり'; }
  return { chips, words, domains: dir.domains, hue: Math.round(deg + 20) % 360 };
}

/** ムードに合うジャンルを1つ選ぶ（ときどき寄り道する） */
export function pickDomain(mood) {
  return Math.random() < 0.75 ? pick(mood.domains) : pick(Object.keys(DOMAINS));
}

const norm = (s) => s.replace(/[\s　・、。]/g, '');

/** たね辞書からn個（既出を避ける） */
export function seedSpawn(domains, n, avoid = []) {
  const taken = new Set(avoid.map(norm));
  const out = [];
  const pools = [...domains, ...shuffled(Object.keys(DOMAINS))];
  for (const d of pools) {
    for (const [emoji, name] of shuffled(DOMAINS[d] || [])) {
      if (out.length >= n) return out;
      if (taken.has(norm(name))) continue;
      taken.add(norm(name));
      out.push({ emoji, name });
    }
  }
  return out;
}

/** 切り口テンプレートでn個に深掘り */
export function seedDeepen(name, n, avoid = []) {
  const taken = new Set(avoid.map(norm));
  const out = [];
  if (name.length <= 9) {
    for (const [emoji, f] of shuffled(FACETS)) {
      if (out.length >= n) break;
      const nm = f(name);
      if (taken.has(norm(nm))) continue;
      taken.add(norm(nm));
      out.push({ emoji, name: nm });
    }
  }
  if (out.length < n) out.push(...seedSpawn(shuffled(Object.keys(DOMAINS)).slice(0, 2), n - out.length, [...avoid, ...out.map((o) => o.name)]));
  return out;
}

export function seedFuse(members) {
  const names = members.map((m) => m.name);
  const head = names.slice(0, 2).join('×') + (names.length > 2 ? '×…' : '');
  return { emoji: pick(['✨', '💡', '🌀', '🪄']), name: head.slice(0, 16), desc: `${names.map((x) => `「${x}」`).join('と')}をかけ合わせたら？` };
}

export function emojiFor(name) {
  for (const items of Object.values(DOMAINS)) {
    for (const [emoji, nm] of items) if (name.includes(nm) || nm.includes(name)) return emoji;
  }
  return pick(['✨', '💭', '🌀', '🔮', '🎈', '🫧', '🌟']);
}
