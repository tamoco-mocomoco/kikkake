// 「AIなし」の言葉の選び方（js/seeds.js）の点検: `node tools/check-seeds.mjs`
// 何百回か出してみて、話題がばらけていないかを数える。`--show` をつけると、出た言葉の例も表示する。
import { seedSpawn, seedDeepen, seedGuide, moodFromStroke, pickDomain } from '../js/seeds.js';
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

if (problems.length) { console.log(`\n直すところ ${problems.length}件`); process.exit(1); }
console.log('\n問題なし');
