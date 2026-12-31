// 「AIなし」の言葉の選び方（js/seeds.js）の点検: `node tools/check-seeds.mjs`
// 何百回か出してみて、話題がばらけていないかを数える。`--show` をつけると、出た言葉の例も表示する。
import { seedSpawn, seedDeepen, seedGuide, seedAround, seedCrystal, seedFuse, seedRelate, relationText, themeReadable, moodFromStroke, pickDomain } from '../js/seeds.js';
import { cleanName, parseItem, wishForm, unquote, PROMPTS, Brain } from '../js/brain.js';
import { CONCEPTS, WORDS } from '../js/lexicon.js';

const show = process.argv.includes('--show');
const len = (s) => [...s].length;
const problems = [];
const check = (ok, label, detail = '') => { console.log(`  ${ok ? 'ok' : 'NG'}  ${label}${detail ? `（${detail}）` : ''}`); if (!ok) problems.push(label); };
const pct = (a, b) => `${Math.round((a / Math.max(b, 1)) * 100)}%`;

/** 辞書の上で近いか: じかにつながる、または同じ連想を持つ */
const linked = (a, b) => {
  const x = WORDS.get(a), y = WORDS.get(b);
  return !!(x && y && (x.links.has(b) || y.links.has(a) || [...x.links].some((l) => y.links.has(l))));
};

// ---------- なぞる ----------
console.log('■ なぞる（スワイプ）');
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
{
  let swipes = 0, together = 0, bad = 0;
  const examples = [];
  for (let i = 0; i < 400; i++) {
    const [dx, dy] = DIRS[i % 8];
    const mood = moodFromStroke({ kind: 'swipe', dx: dx * 200, dy: dy * 200, len: 290, dur: 400 });
    const n = 2 + (i % 3);
    const out = seedSpawn(mood.domains, n, [], '', pickDomain(mood));
    const names = out.map((o) => o.name);
    if (names.length !== n || new Set(names).size !== n || names.some((x) => !WORDS.has(x))) bad++;
    swipes++;
    if (names.slice(1).every((x) => linked(names[0], x))) together++;
    if (i < 10) examples.push(`${mood.chips.join('+')}: ${names.join(' / ')}`);
  }
  check(bad === 0, '頼んだ数だけ、重ならずに出る');
  check(together / swipes >= 0.9, '1回のなぞりで出る言葉が、最初の言葉につながっている', pct(together, swipes));
  if (show) console.log(examples.map((e) => `      ${e}`).join('\n'));
}
{
  // 同じ画面でなぞり続けても、言葉が尽きない・重ならない
  const seen = [];
  let together = 0;
  for (let i = 0; i < 60; i++) {
    const out = seedSpawn(['食べもの', '暮らし'], 3, seen, '', '食べもの').map((o) => o.name);
    if (out.slice(1).every((x) => linked(out[0], x))) together++;
    seen.push(...out);
  }
  check(new Set(seen).size === 180, '60回なぞり続けても、同じ言葉は出ない', `${new Set(seen).size}語`);
  check(together >= 48, 'なぞり続けても、まとまりが保たれる', pct(together, 60));
}
{
  const first = seedSpawn(['旅'], 3, [], '温泉', '旅').map((o) => o.name);
  check(first.includes('温泉') && first.slice(1).every((x) => linked('温泉', x)), 'テーマを書くと、その言葉とまわりの言葉が出る', first.join(' / '));
}

// ---------- 深める ----------
console.log('■ 深める（タップ）');
{
  let total = 0, near = 0, onTopic = 0, bad = 0;
  const examples = [];
  const names = [...CONCEPTS.keys()];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const w = WORDS.get(name);
    const out = seedDeepen(name, 3, [name], []).map((o) => o.name);
    if (out.length !== 3 || new Set(out).size !== 3 || out.includes(name) || out.some((x) => len(x) > 14)) bad++;
    for (const x of out) {
      total++;
      if (w.links.has(x)) near++;
      // もとの言葉をふくむ（見方を変えた・かけあわせた）か、辞書の上で近い
      if (w.links.has(x) || x.includes(name) || linked(name, x)) onTopic++;
    }
    if (i % 60 === 0) examples.push(`${name} → ${out.join(' / ')}`);
  }
  check(bad === 0, '3つずつ、重ならずに出る');
  check(near / total >= 0.45, '半分ほどは、辞書のつながりをたどった言葉', pct(near, total));
  check(onTopic / total >= 0.97, 'もとの言葉から離れた言葉が出ない', pct(onTopic, total));
  if (show) console.log(examples.map((e) => `      ${e}`).join('\n'));
}
{
  // ふつうのタップでは、型にはめて作る言葉（〜図鑑、〜と〜 など）は1回に1つまで。場所や気持ちの言葉に合わない形は出さない
  let many = 0;
  const odd = new Set();
  for (let r = 0; r < 3; r++) {
    for (const [name, c] of CONCEPTS) {
      const made = seedDeepen(name, 3, [name], []).map((o) => o.name).filter((x) => !WORDS.has(x));
      if (made.length > 1) many++;
      for (const x of made) {
        // 見出し語そのもの（「空飛ぶ車」など）は取りのぞいてから、足した部分の形を見る
        const affix = [...CONCEPTS.keys()].filter((k) => x.includes(k)).sort((p, q) => len(q) - len(p)).reduce((t, k) => t.replace(k, ''), x);
        if (/で出会う|みたいな|のない世界|さかさまの|しゃべる|空飛ぶ|100年後の|大昔の/.test(affix)) odd.add(x);
        if (c.kind === 'p' && (/(はかせ|名人)$/.test(x) || x === `${name}と${x.slice(len(name) + 1)}`)) odd.add(x);
        if (['ねむい', 'てれくさい', 'まよう', 'ありがとう', 'ごめんね', 'はらぺこ', 'どきどき', 'わくわく'].some((w) => x.includes(w))) odd.add(x);
      }
    }
  }
  check(many === 0, 'ふつうのタップで、型にはめて作った言葉は1回に1つまで');
  check(odd.size === 0, 'ふつうのタップで、「港はかせ」「港とフェリー」のような合わない形は出ない', [...odd].slice(0, 4).join(' / '));
}
{
  // 遠い言葉とぶつけるのは、頼まれたときだけ
  const farOf = (name, out) => out.filter((x) => x.includes(name) && [...CONCEPTS.values()].some((c) => c.name !== name && len(c.name) >= 2
    && x.replace(name, '').includes(c.name) && c.domain !== CONCEPTS.get(name).domain && !linked(name, c.name))).length;
  let asked = 0;
  for (let i = 0; i < 40; i++) asked += farOf('温泉', seedGuide({ text: '意外なものと', focus: '温泉', n: 3 }).map((o) => o.name)) ? 1 : 0;
  check(asked >= 30, '「意外な」と書くと、遠い言葉とぶつけたものが出る', `${asked}/40回`);
}
{
  // 「温泉を数える」を深めるとき、「数える」ではなく親の「温泉」をたどる
  const onsen = WORDS.get('温泉');
  let stray = 0;
  for (let i = 0; i < 40; i++) {
    for (const o of seedDeepen('温泉を数える', 3, ['温泉'], ['温泉'])) if (WORDS.has(o.name) && CONCEPTS.has(o.name) && !onsen.links.has(o.name) && !linked('温泉', o.name)) stray++;
  }
  check(stray === 0, '見方を変えた言葉を深めても、親の話題からそれない');
}

// ---------- 長押し ----------
console.log('■ 長押し（テーマ・まわりと混ぜる）');
{
  // 目的を書くときによく使う言い回しから、話題を選べる
  const plan = seedGuide({ text: '新しい企画のネタがほしい', n: 4 }).map((o) => o.name);
  check(plan.includes('ひらめき') && themeReadable('新しい企画のネタがほしい'), '「企画のネタ」のような言い回しから、近い辞書の言葉が出る', plan.join(' / '));
  const fun = seedGuide({ text: 'ひとりで楽しめること', n: 4 }).map((o) => o.name);
  check(fun.every((x) => CONCEPTS.get(x)?.domain === '音と遊び'), '「楽しめること」と書くと、遊びの言葉が出る', fun.join(' / '));
  const weekend = seedGuide({ text: '週末の過ごし方', n: 4 }).map((o) => o.name);
  check(weekend.some((x) => ['散歩', 'ピクニック', '映画', '読書', '昼寝', '喫茶店', 'ドライブ', '公園'].includes(x)), '「週末の過ごし方」から、休みの日の言葉が出る', weekend.join(' / '));
  check(themeReadable('文化祭の出し物') && !themeReadable('なんとなく'), '話題を読み取れない文を見分けられる');
  // 入力欄の例に出している文と、よくある目的は、AIなしでも話題を選べる
  const common = ['文化祭の出し物', '週末の過ごし方', '送別会の出し物', '忘年会の余興', 'SNSに書くネタがほしい', '夏休みの自由研究', '転職を考えている', 'ダイエット', '節約したい', 'ひとりの時間の使い方',
    '母の還暦祝いに何を贈るか', '卒論のテーマが決まらない', 'レポートの題材', '漫画のストーリー', '引っ越し先を決めたい', '資格を取りたい', 'ボランティアを始めたい', '人を喜ばせたい', '気分転換したい', '人前で話すのが苦手', 'カフェの新メニュー'];
  const unread = common.filter((t) => !themeReadable(t));
  check(unread.length === 0, '入力欄の例の文や、よくある目的から、話題を選べる', unread.join(' / '));
  const gift = seedGuide({ text: '母の還暦祝いに何を贈るか', n: 4 }).map((o) => o.name);
  check(gift.some((x) => ['プレゼント', '花束', '手紙', 'ケーキ', 'アルバム', 'サプライズ', '温泉', '記念日'].includes(x)), '「還暦祝いに何を贈るか」から、お祝いの言葉が出る', gift.join(' / '));
  // 文の一部に、たまたま辞書の言葉が入っているだけのときは拾わない
  const stray = [['定年後にやりたいこと', 'たいこ'], ['知りたいことを調べる', 'たいこ'], ['父の日のプレゼント', 'プレゼン'], ['父の日のプレゼント', '会議'], ['まちがいをなくしたい', '商店街']]
    .filter(([text, word]) => { for (let i = 0; i < 12; i++) if (seedGuide({ text, n: 4 }).some((o) => o.name === word)) return true; return false; });
  check(stray.length === 0, '「やりたいこと」の中の「たいこ」、「プレゼント」の中の「プレゼン」を拾わない', stray.map((x) => x.join('→')).join(' / '));
  check(!themeReadable('まちがいをなくしたい'), '「まちがい」を、まちの話題として読まない');
  const who = seedGuide({ text: 'だれと渡すか', focus: 'お祝い', n: 3 }).map((o) => o.name);
  check(who.length === 3 && who.every((x) => /と$|で$/.test(x)), '「だれと」と頼んだら、「家族と」のような言葉だけが出る（いぬ・てんぐ を出さない）', who.join(' / '));
  // テーマがあるとき、タップで出る近い言葉はテーマに寄せる
  let themed = 0;
  for (let i = 0; i < 20; i++) { const got = seedDeepen('プレゼント', 3, [], [], { theme: '母の還暦祝いに何を贈るか' }).map((o) => o.name); if (got.some((x) => ['サプライズ', '誕生日', 'リボン', 'お祝い'].includes(x)) && !got.includes('ツリー')) themed++; }
  check(themed >= 18, 'テーマがあるとき、タップで出る言葉がテーマに寄る（「還暦祝い」で「プレゼント」→ 誕生日・お祝い。ツリーは出さない）', `${themed}/20`);
  // 2段目（見出し語をタップして出た枝の言葉）をタップしても、型で作った言葉ばかりにならない
  let formulaic = 0, tried = 0;
  for (const w of CONCEPTS.values()) {
    const kids = seedDeepen(w.name, 3, [], []).map((o) => o.name);
    const k0 = kids.find((x) => WORDS.has(x) && !CONCEPTS.has(x));
    if (!k0) continue;
    tried++;
    if (seedDeepen(k0, 3, [w.name, ...kids], [w.name]).filter((o) => o.name.includes(k0)).length >= 2) formulaic++;
  }
  check(tried > 300 && formulaic <= tried * 0.02, '2段目の言葉をタップしても、「夜明けの焼き目」「焼き目を記録する」のような型の言葉は1つまで', `${formulaic}/${tried}`);
  const party = seedGuide({ text: '送別会の出し物', n: 4 }).map((o) => o.name);
  check(party.some((x) => ['乾杯', 'クイズ', 'カラオケ', '手品', '合唱', 'スピーチ', 'サプライズ', '花束'].includes(x)), '「送別会の出し物」から、会の言葉が出る', party.join(' / '));
}
{
  // 動きや感覚の切り口は、合うジャンルの言葉にだけかぶせる（「ラーメンを育てる」「お酒を数える」にしない）
  const odd = new Set();
  const FOOD = [...CONCEPTS.values()].filter((c) => c.domain === '食べもの').map((c) => c.name);
  for (const name of FOOD) {
    let avoid = [];
    for (let r = 0; r < 6; r++) {
      const got = seedDeepen(name, 3, avoid, []).map((o) => o.name);
      for (const x of got) if (/を(育てる|数える|直す|教える|広める)$|になりきる$|の(音|手ざわり)$/.test(x)) odd.add(x);
      avoid = [...avoid, ...got];
    }
  }
  check(odd.size === 0, '食べものに「〜を育てる」「〜を数える」「〜の音」をかぶせない', [...odd].slice(0, 4).join(' / '));
  // 種類の分からない言葉（辞書の枝の言葉）には、形にする切り口をかぶせない
  const forms = new Set();
  for (const name of ['応募', '優勝', '試作', '仮説', '観察']) {
    let avoid = [];
    for (let r = 0; r < 8; r++) {
      const got = seedDeepen(name, 3, avoid, []).map((o) => o.name);
      for (const x of got) if (/(図鑑|の地図|の博物館|の学校|カレンダー|選手権|専門店|をめぐる旅)$/.test(x)) forms.add(x);
      avoid = [...avoid, ...got];
    }
  }
  check(forms.size === 0, '「応募の地図」「優勝図鑑」のような形にしない', [...forms].slice(0, 4).join(' / '));
}
{
  // 「はじめての観察」を囲んだとき、もとの言葉は「はじめて」ではなく「観察」
  const cut = new Set();
  for (let i = 0; i < 60; i++) { const f = seedFuse([{ name: '虫めがね' }, { name: 'はじめての観察' }]); if (!`${f.name}${f.desc}`.includes('観察')) cut.add(f.name); }
  check(cut.size === 0, '切り口をかぶせた言葉を囲んでも、もとの言葉が途中で切れない', [...cut].slice(0, 3).join(' / '));
}
{
  // 「港」から生まれた「港はかせ」を、もう一度「港」と混ぜない
  const twice = new Set();
  for (let i = 0; i < 200; i++) {
    for (const o of seedAround({ name: '港', around: ['港はかせ', '港とフェリー', '朝もや', '灯台'], n: 3, avoid: ['港はかせ', '港とフェリー', '朝もや', '灯台'] })) if (o.name.split('港').length > 2) twice.add(o.name);
  }
  check(twice.size === 0, 'まわりと混ぜても、同じ言葉が重ならない', [...twice].slice(0, 3).join(' / '));
}

// ---------- つなぐ・キッカケにする ----------
console.log('■ つなぐ・キッカケにする');
{
  check(relationText('灯台', '霧', 'のおとも') === '「霧」は「灯台」のおとも' && relationText('ねこ', 'こたつ', '冬の特等席') === '「ねこ」と「こたつ」：冬の特等席', '助詞から始まるひとことは、文として読める形で書く');
  let odd = 0;
  for (let i = 0; i < 200; i++) { const t = relationText('灯台', '霧', seedRelate('灯台', '霧')); if (/^(から|しながら|[のをがにへでと])/.test(t.split('：')[1] || '')) odd++; }
  check(odd === 0, 'どのひとことも、助詞から始まる形のまま書かれない');
}
{
  // テーマ（何もない所に書いたひとこと）の下の「リストにする」は、テーマにつけた言葉として扱わない
  const p = { names: ['灯台', '港', '霧', 'リストにする', 'ご近所さんと'], asks: ['新しい企画のネタがほしい'], theme: '新しい企画のネタがほしい' };
  const a = seedCrystal({ ...p, touched: ['リストにする'] });
  check(!a.title.includes('ほしいを') && a.wish.startsWith('テーマは「新しい企画のネタがほしい」です。') && a.wish.split('新しい企画のネタがほしい').length === 2 && a.wish.includes('リストにしたい'),
    'テーマは文の先頭に1度だけ書き、「〜にする」の相手にしない', `${a.title}｜${a.wish}`);
  // 話題を選べなかったときに代わりに出た切り口は、触っていなければ条件として書かない
  const bare = seedCrystal(p);
  check(!bare.wish.includes('条件は') && !bare.wish.includes('リストにしたい'), '頼んでも触ってもいない「ご近所さんと」「リストにする」を、条件として書かない', bare.wish);
  // 言葉をタップして横に出ただけの「家の中で」「名前をつける」も同じ。タップしたものだけを書く
  const q = { names: ['おすすめの研究', '研究', '学会', '家の中で', '名前をつける'], parents: { 学会: 'おすすめの研究', 家の中で: 'おすすめの研究', 名前をつける: 'おすすめの研究', おすすめの研究: '研究' }, theme: '卒論のテーマが決まらない' };
  const loose = seedCrystal(q);
  check(!loose.wish.includes('条件は') && !loose.wish.includes('名前をつけたい') && !loose.title.includes('名前をつける'), '出てきただけの具体化を、希望や条件として書かない', `${loose.title}｜${loose.wish}`);
  const picked = seedCrystal({ ...q, touched: ['おすすめの研究', '名前をつける'] });
  check(picked.wish.includes('名前をつけたい') && !picked.wish.includes('家の中で'), 'タップした具体化は、希望として書く', `${picked.title}｜${picked.wish}`);
  const b = seedCrystal({ ...p, variant: 1 });
  check(a.title !== b.title && a.wish !== b.wish, '「別の案にする」で、主役の言葉が変わる', `${a.title} → ${b.title}`);
  const made = seedCrystal({ names: ['温泉', '物語にする', '卓球'], parents: { 物語にする: '温泉' }, touched: ['温泉', '物語にする'] });
  check(made.title === '温泉を物語にする', '言葉につけてタップした「〜にする」は、これまでどおり主役になる', made.title);
}
{
  // テーマがあるとき: 囲んでできたアイデアを依頼文の主役にしない（贈り物の相談が「フェスを始めたい」にならない）
  const theme = '父の定年退職祝いに何を贈るか';
  const g = { names: ['サプライズとケーキのフェス', 'サプライズ', 'ケーキ', 'プレゼント', '晩酌'], fusions: ['サプライズとケーキのフェス'], asks: [theme, 'お酒が好きな父に'], theme, touched: ['サプライズ', 'ケーキ'] };
  const first = seedCrystal(g);
  check(first.title === theme && !first.wish.includes('「サプライズとケーキのフェス」から') && !first.wish.includes('「サプライズとケーキのフェス」という') && first.wish.includes('お酒が好きな父に'),
    'テーマがあるとき、最初の案の題名はテーマで、囲んだアイデアを主役にしない', `${first.title}｜${first.wish}`);
  check(first.wish.includes('「サプライズとケーキのフェス」') && first.wish.includes('もヒントに'), '囲んだアイデアは、ヒントとして残す', first.wish);
  const free = seedCrystal({ ...g, theme: '', asks: [] });
  check(free.title.includes('サプライズとケーキのフェス'), 'テーマがないときは、これまでどおり囲んだアイデアが主役', free.title);
  // テーマがあるときの囲みは、お祭り・物語・図鑑のような見立てにしない
  const shapes = new Set();
  for (let i = 0; i < 80; i++) { const f = seedFuse([{ name: 'サプライズ' }, { name: 'ケーキ' }], theme); if (/フェス|物語|図鑑|喫茶|新聞|学校|ゲーム|アプリ|の旅|の日$|のうた|展$|の市$|部$|実験/.test(f.name)) shapes.add(f.name); }
  check(shapes.size === 0, 'テーマがあるときに囲むと、「〜のフェス」「〜の物語」にならない', [...shapes].slice(0, 3).join(' / '));
}
{
  // 「ひとり5000円」は1人ぶんの金額の話。「ひとりで」にしない
  const lonely = new Set();
  for (const text of ['予算はひとり5000円まで', '一人あたり3千円くらい', 'ひとり３０００円で', '一人につき2品', 'ひとり分の量で']) {
    for (let i = 0; i < 20; i++) for (const o of seedGuide({ text, focus: '居酒屋', n: 3 })) if (o.name.includes('ひとりで')) lonely.add(`${text} → ${o.name}`);
  }
  check(lonely.size === 0, '「ひとり5000円」「一人あたり」から「ひとりで居酒屋」を出さない', [...lonely].slice(0, 2).join(' / '));
  const budget = seedGuide({ text: '予算はひとり5000円まで', focus: '居酒屋', n: 3 }).map((o) => o.name);
  check(budget.includes('お金をかけずに居酒屋'), '「予算」「〜円まで」は、お金の条件として読む', budget.join(' / '));
  const solo = seedGuide({ text: 'ひとりで行ける', focus: '居酒屋', n: 3 }).map((o) => o.name);
  check(solo.includes('ひとりで居酒屋'), '「ひとりで行ける」は、これまでどおり「ひとりで」と読む', solo.join(' / '));
}

// ---------- AIの答えを整える ----------
console.log('■ AIの答えを整える');
{
  check(cleanName('1日だけの実験店', 16) === '1日だけの実験店' && cleanName('100年後の町', 16) === '100年後の町', '言葉の先頭の数字は消さない');
  check(cleanName('1. 風鈴', 14) === '風鈴' && cleanName('2) スイカ割り', 14) === 'スイカ割り' && cleanName('・ 花火大会。', 14) === '花火大会' && cleanName('３：かき氷', 14) === 'かき氷', '番号つきリストの番号や記号は取りのぞく');
  check(parseItem('🥁 演奏演奏') === null && parseItem('🎮 ゲームゲーム') === null && parseItem('☁️ ふわふわ')?.name === 'ふわふわ' && parseItem('1. 🎐 風鈴')?.name === '風鈴',
    '同じ言葉を2回つなげただけの名前は、はじく');
  check(wishForm('写真を撮って、SNSで共有します。') === '写真を撮って、SNSで共有したいです。' && wishForm('レシピを考えます') === 'レシピを考えたいです。' && wishForm('企画を立てたいです。') === '企画を立てたいです。' && wishForm('みんなで共有したいです！') === 'みんなで共有したいです！',
    '「〜します。」で終わった答えは、「〜したいです。」に直す');
}

{
  // テーマがあるときのスワイプは、テーマを「リクエスト」として頼む（「ジャンル」の欄に入れない）
  const msgs = PROMPTS.themed({ theme: '文化祭の出し物', flavor: '冒険', avoid: ['演劇'], n: 3 });
  const ask = msgs.at(-1).content;
  check(ask.startsWith('リクエスト: 文化祭の出し物\n') && !ask.includes('ジャンル') && ask.endsWith('3つ（気分は「冒険」）'), 'テーマを置いたあとのスワイプは、テーマを主役にして頼む');
  // 気分は1語だけを、数のあとに添える（言葉を並べると、ぼんやりしたテーマのとき気分のほうが勝つ）
  check(msgs.every((m) => !/気分: /.test(m.content)) && !/・/.test(ask.split('\n').at(-1)), 'テーマがあるとき、気分は1語だけを添える');
  check(moodFromStroke({ kind: 'swipe', dx: 0, dy: -200, len: 200, dur: 300 }).flavor === '夢' && !moodFromStroke({ kind: 'tap' }).flavor, 'なぞった向きから、添える気分を1語で決める（タップでは添えない）');
  // タップ: テーマがあるときだけ「考えていること」として添える
  const tapThemed = PROMPTS.deepen({ name: '花束', lineage: [], avoid: [], n: 3, theme: '母の還暦祝いに何を贈るか' });
  const tapPlain = PROMPTS.deepen({ name: '花束', lineage: [], avoid: [], n: 3 });
  check(tapThemed.at(-1).content.startsWith('考えていること: 母の還暦祝いに何を贈るか\n「花束」を具体的に3つ') && tapThemed.at(-1).role === 'user' && tapThemed.length === tapPlain.length + 2
    && !tapPlain.some((m) => m.content.includes('考えていること')), '内蔵AIへのタップの頼み方: テーマがあるときだけ「考えていること」を添える', tapThemed.at(-1).content);
  check(parseItem('🍁 カボチャとシナモンのチーズケーキ')?.name === 'カボチャとシナモンのチーズケーキ' && parseItem('🍁 カボチャとシナモンとナッツのチーズケーキ') === null,
    '内蔵AIの長い名前は、途中で切らない（16文字までそのまま、それより長いものは使わない）');
  check(unquote('「秋の新メニューを作りたいです。」') === '秋の新メニューを作りたいです。' && unquote('「和洋の誘惑」シリーズで新しい味を作りたいです。') === '「和洋の誘惑」シリーズで新しい味を作りたいです。',
    '文の全体を包むかっこだけを外す（文の先頭にある「〜」は残す）');
  const plain = PROMPTS.themed({ theme: '文化祭の出し物', avoid: [], n: 1 }).at(-1).content;
  check(plain === 'リクエスト: 文化祭の出し物\n1つ', 'タップでは、気分を添えずにテーマだけで頼む');
}
{
  // お手本の答えの数は、頼んだ数と同じ3つにそろえる（数のちがうお手本があると、小さなAIがその数をまねる）
  const shots = PROMPTS.themed({ theme: '文化祭の出し物', flavor: 'なつかしさ', avoid: [], n: 3 }).slice(0, -1);
  const pairs = shots.filter((m) => m.role === 'assistant').map((m, i) => [shots[i * 2].content.split('\n').at(-1), m.content.split('\n').length]);
  check(pairs.length === 3 && pairs.every(([ask, k]) => ask.startsWith('3つ') && k === 3), 'テーマつきのお手本は、どれも3つ頼んで3つ答える', pairs.map(([a, k]) => `${a}→${k}行`).join(' / '));

  // AIがテーマに答えたあとは、足りない分を辞書の言葉で埋めない。rounds: AIが1回目・2回目…に返す答え
  const run = async (theme, rounds) => {
    const b = new Brain();
    b.mode = 'llm';
    const asks = [];
    b._items = async (prompt, n, avoid, onItem) => {
      asks.push({ n, tail: prompt.at(-1).content.split('\n').at(-1), avoid });
      const answers = (rounds.shift() || []).slice(0, n);
      answers.forEach(onItem);
      return answers;
    };
    const out = [];
    await b.spawn({ mood: 'ふりかえる・なつかしさ', flavor: 'なつかしさ', domain: '季節と行事', domains: ['季節と行事'], avoid: [], n: 3, theme }, (it) => out.push(it.name));
    return { out, asks };
  };
  const two = [{ emoji: '🎤', name: 'カラオケ大会' }, { emoji: '🌱', name: '家庭菜園' }];
  const short = await run('何か新しいことを始めたい', [two, []]);
  check(short.out.join() === 'カラオケ大会,家庭菜園' && short.asks.length === 2, 'AIありでテーマがあるとき、AIの答えが足りなくても辞書の言葉をまぜない（頼み直しは1回まで）', short.out.join(' / '));
  const again = await run('何か新しいことを始めたい', [two, [{ emoji: '🎨', name: '水彩画教室' }, { emoji: '🧶', name: '編み物教室' }]]);
  check(again.out.join() === 'カラオケ大会,家庭菜園,水彩画教室' && again.asks[0].tail === '4つ（気分は「なつかしさ」）' && again.asks[1].n === 1 && again.asks[1].tail === '2つ（気分は「なつかしさ」）' && again.asks[1].avoid.includes('家庭菜園'),
    'AIの答えが足りないときは、足りない数だけもう1回頼み直す（1つ多めに頼み、出た言葉は避ける）', again.asks.map((a) => a.tail).join(' → '));
  const full = await run('何か新しいことを始めたい', [[...two, { emoji: '🎨', name: '水彩画教室' }]]);
  check(full.out.length === 3 && full.asks.length === 1, 'AIの答えがそろったら、頼み直さない');
  const none = await run('何か新しいことを始めたい', [[], []]);
  check(none.out.length === 3 && none.asks.length === 2, 'AIが1つも答えられなかったときは、辞書の言葉で3つ出す（何も出ないままにしない）', none.out.join(' / '));
  const plain = await run('', [two]);
  check(plain.out.length === 3 && plain.out.slice(0, 2).join() === 'カラオケ大会,家庭菜園' && plain.asks.length === 1 && plain.asks[0].tail === '3つ', 'テーマがないときは、足りない分をなぞった気分の言葉で埋める', plain.out.join(' / '));
}

console.log('■ 5周目のレビューで見つけた点');
{
  const m = (...ns) => ns.map((name) => ({ name, emoji: '' }));
  // 言葉と、その先の言葉を囲む（商店街 ＋ 理想の商店街）: 同じ言葉を2回ならべない
  const twice = new Set();
  const pairs = [['商店街', '理想の商店街'], ['作文', '作文のひみつ'], ['お店やさん', 'お店やさんの思い出'], ['ひらめき', 'ひらめき占い'], ['居酒屋', 'お金をかけずに居酒屋'], ['温泉', '雪の日の温泉'], ['理想の商店街', '商店街のひみつ'], ['雪の日の温泉', '温泉']];
  for (let i = 0; i < 40; i++) for (const [a, b] of pairs) for (const theme of ['', '商店街の夏祭りの企画']) {
    const r = seedFuse(m(a, b), theme);
    const base = a.length < b.length ? a : b;
    const all = `${r.name}${r.desc}`;
    // 名前に、もとの言葉が（長い名前の一部としてではなく）2回出ていないこと。説明に「「商店街」から「商店街」へ」のような形がないこと
    if (r.name.split(base).length > 2 || new RegExp(`「${base}」[^「」]*「${base}」`).test(all) || /にを重ね/.test(all)) twice.add(`${a}＋${b} → ${r.name}：${r.desc}`);
  }
  check(twice.size === 0, '言葉とその先の言葉を囲んでも、同じ言葉を2回ならべない', [...twice].slice(0, 2).join(' / '));
  const narrow = seedFuse(m('商店街', '理想の商店街'), '商店街の夏祭りの企画');
  check(narrow.name.includes('理想の商店街') && narrow.desc.includes('「商店街」') && narrow.desc.includes('「理想の商店街」'), '言葉とその先の言葉を囲むと、その先の言葉にしぼった案になる', `${narrow.name}：${narrow.desc}`);
  const three = new Set();
  for (let i = 0; i < 40; i++) {
    const r = seedFuse(m('サプライズ', 'うれし泣き', 'サプライズカレンダー'), 'x');
    if (/「サプライズ」.*「サプライズ」/.test(r.desc) || !r.desc.includes('「サプライズカレンダー」')) three.add(r.desc);
  }
  check(three.size === 0, '3つ囲んだとき、同じ言葉を「も足して」にもう一度書かない（長い名前のほうを書く）', [...three][0]);

  // 「こと」「もの」「いつ」だけでは、辞書全体から言葉を選ばない
  const odd = [];
  for (const text of ['やってみたいこと', 'いつ始めるか', '業務で使うもの']) {
    if (themeReadable(text)) odd.push(`${text}: 読めたことになっている`);
    const got = seedGuide({ text, n: 4 }).map((o) => o.name);
    const words = got.filter((nm) => CONCEPTS.has(nm));
    if (words.length) odd.push(`${text} → ${words.join('・')}`);
    const swiped = [];
    for (let i = 0; i < 20; i++) swiped.push(...seedSpawn(['旅'], 3, [], text).map((o) => o.name));
    if (swiped.some((nm) => !WORDS.has(nm))) odd.push(`${text}: なぞった言葉が出ない`);
  }
  check(odd.length === 0, '「こと」「もの」「いつ」だけの文は、読み取れなかったことにして、関係のない言葉を出さない', odd.slice(0, 2).join(' / '));
  check(themeReadable('行ける場所') && themeReadable('冬にひとりで楽しめること'), '場所の指定や、ジャンルの言葉がある文は、今までどおり読める');
  const place = seedGuide({ text: '行ける場所', focus: '温泉', n: 3 }).map((o) => o.name);
  check(place.some((nm) => WORDS.get(nm)?.kind === 'p'), '言葉に「行ける場所」と指示すると、場所の言葉が出る', place.join(' / '));
  const talk = seedGuide({ text: '部下との1on1で話すこと', n: 4 }).map((o) => o.name);
  check(themeReadable('部下との1on1で話すこと') && talk.includes('質問') && !talk.some((nm) => ['バレーボール', '洗たく', 'スキー', 'お弁当づくり'].includes(nm)), '「部下との1on1で話すこと」から、話すことに近い言葉が出る', talk.join(' / '));

  const shop = seedGuide({ text: '歓送迎会のお店えらび', n: 4 }).map((o) => o.name);
  check(!shop.includes('お店やさん') && !shop.includes('職人') && shop.includes('居酒屋'), '「お店えらび」を、商売の話（お店やさん・職人）と読まない', shop.join(' / '));
  check(seedGuide({ text: 'お店を開きたい', n: 4 }).map((o) => o.name).includes('お店やさん'), '「お店を開きたい」は、今までどおり商売の話として読む');
  check(seedGuide({ text: '引っ越しの挨拶の品', n: 4 }).map((o) => o.name).includes('手みやげ'), '「挨拶の品」から、手みやげに近い言葉が出る');

  // 長いカタカナ語の一部を、別の言葉として読まない
  const copy = seedGuide({ text: '新商品のキャッチコピー', n: 4 }).map((o) => o.name);
  check(!copy.includes('キャッチ') && !copy.includes('ドッジボール'), '「キャッチコピー」から「キャッチ」「ドッジボール」を出さない', copy.join(' / '));
  const ice = seedGuide({ text: '会議のアイスブレイク', n: 4 }).map((o) => o.name);
  check(!ice.includes('アイス') && ice.includes('会議'), '「アイスブレイク」から「アイス」を出さない', ice.join(' / '));
  const cake = seedGuide({ text: 'クリスマスケーキを作りたい', n: 4 }).map((o) => o.name);
  check(cake.includes('クリスマス') || cake.includes('ケーキ'), '「クリスマスケーキ」のように、辞書の言葉が並んだカタカナ語は今までどおり読める', cake.join(' / '));
  check(seedGuide({ text: 'チョコケーキ', n: 3 }).map((o) => o.name).includes('ケーキ'), '「チョコケーキ」の「ケーキ」（語のおしり）は読める');

  // 1文字の手がかりを、別の意味の言葉に当てない
  const wrong = [];
  for (const [text, focus, bad] of [['安心して出せるもの', 'アイス', 'お金をかけずに'], ['不安を減らしたい', '転職', 'お金をかけずに'], ['短歌にしたい', '桜', '5分だけ'], ['自分で選びたい', 'プレゼント', '手づくりで'],
    ['友人の結婚式で', 'スピーチ', '友だちと'], ['猫が好きな人に', 'プレゼント', 'ペットと'], ['工夫したい', 'お弁当', '大切な人と'], ['日帰りで', '温泉', '仕事のあとに'], ['夜景が見たい', 'ドライブ', '真夜中に']]) {
    for (let i = 0; i < 10; i++) for (const o of seedGuide({ text, focus, n: 3 })) if (o.name.startsWith(bad)) wrong.push(`${text} → ${o.name}`);
  }
  check(wrong.length === 0, '「安心」「短歌」「友人の」「猫が」「工夫」を、条件（お金をかけずに・5分だけ…）と読まない', [...new Set(wrong)].slice(0, 2).join(' / '));
  const right = [['もっと安く', '温泉', 'お金をかけずに温泉'], ['友だちと行くなら', '温泉', '友だちと温泉'], ['短時間で', '料理', '5分だけ料理'], ['仕事帰りに', '居酒屋', '仕事のあとに居酒屋'], ['猫と遊ぶ', 'おうち', 'ペットとおうち']]
    .filter(([text, focus, want]) => !seedGuide({ text, focus, n: 3 }).some((o) => o.name === want)).map(([text]) => text);
  check(right.length === 0, '「もっと安く」「友だちと」「短時間で」などの条件は、今までどおり読める', right.join(' / '));

  // 内蔵AIの頼む文: テーマがあるときは、文の頭でテーマを伝え、最初の案の題名をテーマにする
  const crystal = async (theme, variant, answer) => {
    const b = new Brain();
    b.mode = 'llm';
    let asked = '';
    b._chat = async (prompt) => { asked = prompt.at(-1).content; return answer; };
    const res = await b.crystallize({ summary: `【テーマ】\n・${theme}`, names: ['ピザ', '夜景'], theme, variant });
    return { ...res, asked };
  };
  const ai = '夜景ピザバーを企画しよう！\n夜景を見ながら、色々な味のピザをシェアして楽しむ集まりを提案したいです。';
  const c0 = await crystal('歓送迎会のお店えらび', 0, ai);
  check(c0.title === '歓送迎会のお店えらび' && c0.wish.startsWith('テーマは「歓送迎会のお店えらび」です。') && c0.wish.endsWith('提案したいです。') && c0.asked.startsWith('テーマ: 歓送迎会のお店えらび'),
    '内蔵AIでテーマがあるとき、頼む文の頭でテーマを伝え、最初の案の題名をテーマにする', `${c0.title}／${c0.wish}`);
  const c1 = await crystal('歓送迎会のお店えらび', 1, ai);
  check(c1.title === '夜景ピザバーを企画しよう！' && c1.wish.startsWith('テーマは「'), '「別の案にする」からは、AIのつけた題名にする（文の頭のテーマは残す）', c1.title);
  const c2 = await crystal('歓送迎会のお店えらび', 0, 'お店えらびの相談\n歓送迎会のお店えらびについて、夜景の見えるピザの店を候補に考えたいです。');
  check(!c2.wish.startsWith('テーマは') && c2.wish.includes('歓送迎会のお店えらび'), 'AIの文にテーマが入っていれば、頭に重ねて書かない', c2.wish);
  const c3 = await crystal('', 0, ai);
  check(c3.title === '夜景ピザバーを企画しよう！' && !c3.wish.includes('テーマ') && c3.asked.startsWith('イメージの断片'), 'テーマがないときは、今までどおり');

  check(wishForm('夜景が見えるお店も候補に考えています。') === '夜景が見えるお店も候補に考えています。', '「〜しています。」で終わる答えを「〜していたいです。」にしない');

  // 内蔵AIのひとこと指示: AIが答えたあとは、足りない分を辞書の言葉で埋めない
  const guided = async (answers) => {
    const b = new Brain();
    b.mode = 'llm';
    b._items = async (prompt, n, avoid, onItem) => { answers.forEach(onItem); return answers; };
    const out = [];
    await b.guide({ text: '新商品のキャッチコピー', around: [], avoid: [], n: 4 }, (it) => out.push(it.name));
    return out;
  };
  const g3 = await guided([{ emoji: '✨', name: 'ひとことで伝わる' }, { emoji: '🎯', name: 'だれに届ける' }, { emoji: '🗣️', name: '声に出したくなる' }]);
  check(g3.length === 3, '内蔵AIのひとこと指示で、AIの答えが足りなくても辞書の言葉をまぜない', g3.join(' / '));
  const g0 = await guided([]);
  check(g0.length === 4, 'AIが1つも答えられなかったときは、辞書の言葉で出す', g0.join(' / '));
}
// ---------- 長い言葉 ----------
console.log('■ 長い言葉（途中で切らない）');
{
  const LONG = [...WORDS.keys()].filter((n) => len(n) > 7);
  const mates = [...LONG, '温泉', 'ギター', 'ご来光', 'お弁当づくり'];
  const cut = new Set(), over = new Set();
  // 長い言葉の頭5文字があるのに、その言葉も、同じ頭を持つ別の言葉も入っていなければ、途中で切れている
  const look = (nm) => {
    for (const w of LONG) {
      const head = [...w].slice(0, 5).join('');
      if (nm.includes(head) && ![...WORDS.keys()].some((k) => k.startsWith(head) && nm.includes(k))) cut.add(nm);
    }
  };
  for (const w of LONG) for (const o of mates) {
    if (w === o) continue;
    for (const theme of ['', '休日の遊び']) {
      const f = seedFuse([{ name: w }, { name: o }], theme);
      look(f.name); look(f.desc);
      if (len(f.name) > 19) over.add(f.name);
      if (!f.desc.includes(`「${w}」`)) cut.add(`${w} → ${f.desc}`);
    }
    for (const nm of [...seedAround({ name: w, around: [o, '家族と'], n: 3 }), ...seedGuide({ text: `${o}も足したい、もっと安く`, focus: w, n: 3 })].map((x) => x.name)) {
      look(nm);
      if (len(nm) > 16) over.add(nm);
    }
  }
  check(LONG.includes('ジェットコースター') && cut.size === 0, '「ジェットコースター」のような長い言葉を、囲んでも混ぜても途中で切らない', [...cut].slice(0, 3).join(' / '));
  check(over.size === 0, '長い言葉を組み合わせても、名前が長くなりすぎない', [...over].slice(0, 3).join(' / '));
  const chip = ['お金をかけずに', '物語にする'].map((c) => seedFuse([{ name: 'ジェットコースター' }, { name: c }]).name);
  check(chip.every((nm) => nm.includes('ジェットコースター')), '長い言葉に条件を重ねても、言葉がそのまま残る', chip.join(' / '));
  check(seedGuide({ text: 'もっと安く', focus: 'ジェットコースター', n: 3 }).some((o) => o.name === 'お金をかけずにジェットコースター'), '長い言葉に「もっと安く」と指示しても、条件がつく');
  // 辞書にない長い名前（AIがつけた名前など）は、言葉の切れ目で縮める
  const free = seedFuse([{ name: 'オンラインセミナー運営スタッフ' }, { name: '温泉' }]);
  check(!/オンラインセ(?!ミナー)/.test(free.name + free.desc), '辞書にない長い名前も、言葉の途中では切らない', `${free.name}／${free.desc}`);
}
if (problems.length) { console.log(`\n直すところ ${problems.length}件`); process.exit(1); }
console.log('\n問題なし');
