// 本物のAIをつないだ状態の点検用: 画面の代わりに、決まった操作を順に送って、返ってきた答えと待ち時間を表示する。
// 先にAI側で /kikkake:play（または MCP の play プロンプト）を始めておき、別のターミナルで実行する。
//   node tools/mcp-screen.mjs            ひととおりの操作を送る
//   node tools/mcp-screen.mjs --handoff  最後に「つないだAIに渡す」も送る
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const handoff = process.argv.includes('--handoff');

async function findServer() {
  for (let t = 0; t < 90; t++) {
    for (let port = 4174; port < 4184; port++) {
      try {
        const j = await fetch(`http://127.0.0.1:${port}/api/hello`, { signal: AbortSignal.timeout(500) }).then((r) => r.json());
        if (j.app === 'kikkake' && j.ai.listening) return port;
      } catch {}
    }
    await sleep(1000);
  }
  throw new Error('待ち受け中のAIが見つかりません（先にAI側で /kikkake:play を始めてください）');
}

const port = await findServer();
const base = `http://127.0.0.1:${port}`;
console.log(`つながりました: ${base}`);
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body) }).then((r) => r.json());
const show = (res) => (res.fallback ? `（AIは答えず、辞書の言葉に任せた: ${res.fallback}）`
  : res.items ? res.items.map((it) => `${it.emoji}${it.name}${it.desc ? `｜${it.desc}` : ''}`).join(' / ')
  : res.label ? `「${res.label}」` : `${res.title}｜${res.wish}`);
async function ask(label, body) {
  const t = Date.now();
  const res = await post('/api/ask', body);
  console.log(`${label}\n   → ${show(res)}  [${((Date.now() - t) / 1000).toFixed(1)}秒]`);
  return res;
}

const on = ['冬', '旅', '温泉'];
await ask('なぞった（気分: なつかしい・ゆったり）', { kind: 'spawn', mood: ['なつかしい', 'ゆったり'], domain: '暮らし', avoid: on, n: 3 });
await ask('「温泉」をタップ（流れ: 冬 → 旅）', { kind: 'deepen', name: '温泉', lineage: ['冬', '旅'], avoid: on, n: 3 });
await ask('「温泉」に長押しで「もっと安く」（近く: ねこ、冬）', { kind: 'guide', text: 'もっと安く', focus: '温泉', around: ['ねこ', '冬'], lineage: ['冬', '旅'], avoid: on, n: 3 });
// 2つの操作をつづけて送る（まとめて答えられるか）
await Promise.all([
  ask('「ねこ」と「こたつ」を線でつないだ', { kind: 'relate', a: 'ねこ', b: 'こたつ' }),
  ask('「温泉」と「卓球」を囲んだ', { kind: 'fuse', names: ['温泉', '卓球'] }),
]);
const summary = '【テーマ】\n・冬にひとりで楽しめること\n\n【いま頭に浮かんでいるイメージ】\n・冬（→ 旅（→ 温泉（→ 雪見の露天風呂、湯上がりの牛乳）））\n・ねこ\n・こたつ\n\n【組み合わせて生まれたアイデア】\n・温泉 × 卓球 → 温泉卓球大会\n\n【つながり】\n・「ねこ」と「こたつ」：どちらも冬の主役';
const c = await ask('「キッカケにする」を押した', { kind: 'crystallize', summary });
await post('/api/state', { text: summary, theme: '冬にひとりで楽しめること', count: 8 });
if (handoff) {
  const r = await post('/api/handoff', { title: c.title || '冬の温泉', prompt: `${c.wish || '冬の温泉をひとりで楽しみたいです。'}\n\n${summary}\n\nこのイメージをヒントに、最初の一歩を一緒に考えてください。\nまず、私の好みや状況を知るための質問を2〜3個してください。` });
  console.log(`「つないだAIに渡す」を押した → ${r.listening ? 'AIが待ち受け中で、すぐ届いた' : 'AIに預けた'}`);
}
