// 辞書（js/lexicon.js）の点検: 言葉を足したあとに `node tools/check-lexicon.mjs` で実行する。
// 書式の誤りと見出しの重複は、読みこんだ時点で lexicon.js 自身がエラーにする。
import { CONCEPTS, DOMAINS, WORDS } from '../js/lexicon.js';

const len = (s) => [...s].length;
const LEFT = /[\p{Extended_Pictographic}\u200D\uFE0F]/u;
const problems = [];
const emojiOf = new Map();

for (const c of CONCEPTS.values()) {
  if (!'tpahef'.includes(c.kind) || c.kind.length !== 1) problems.push(`種類が不明: ${c.name} (${c.kind})`);
  if (c.near.length !== 6) problems.push(`連想が${c.near.length}個（6個にそろえる）: ${c.name}`);
  const names = c.near.map((n) => n.name);
  if (new Set(names).size !== names.length) problems.push(`同じ行に同じ言葉: ${c.name}`);
  if (names.includes(c.name)) problems.push(`自分自身を連想にしている: ${c.name}`);
  for (const it of [c, ...c.near]) {
    if (len(it.name) > 10) problems.push(`10文字をこえる: ${it.name}（${c.name}の行）`);
    if (LEFT.test(it.name)) problems.push(`絵文字が2つ続いている: ${it.emoji}${it.name}（${c.name}の行）`);
    // 同じつづりなのに絵文字がちがう → 別の意味の言葉が混ざっていないか確かめる
    const first = emojiOf.get(it.name);
    if (!first) emojiOf.set(it.name, it.emoji);
    else if (first !== it.emoji) problems.push(`絵文字がふぞろい: ${first}${it.name} / ${it.emoji}${it.name}（${c.name}の行）`);
  }
}

const leaves = [...WORDS.values()].filter((w) => !CONCEPTS.has(w.name));
console.log(`見出し語 ${CONCEPTS.size} / 言葉の総数 ${WORDS.size}（連想だけの言葉 ${leaves.length}、うち2か所以上につながる ${leaves.filter((w) => w.links.size >= 2).length}）`);
console.log(Object.entries(DOMAINS).map(([d, v]) => `${d} ${v.length}`).join(' / '));
if (problems.length) { console.log(`\n直すところ ${problems.length}件:\n` + problems.join('\n')); process.exit(1); }
console.log('問題なし');
