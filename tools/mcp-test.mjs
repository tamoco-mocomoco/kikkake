// MCPサーバー (mcp/server.mjs) の点検。AI役（MCPクライアント）と画面役（HTTP）を両方演じて、ひととおり通す。
//   node tools/mcp-test.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../mcp/server.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const t00 = Date.now();
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ok ' : '  NG '} ${name}${ok ? '' : `  ← ${detail}`}${process.env.TIMING ? `  [${Date.now() - t00}ms]` : ''}`); };

/** サーバーを起動して、AI役として話す */
function startClient(port, { sampling = null } = {}) {
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, KIKKAKE_PORT: String(port), KIKKAKE_ASK_TIMEOUT_MS: '1500', KIKKAKE_AWAY_MS: '1200' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  let stderr = '';
  let nextId = 0;
  const pending = new Map();
  child.stderr.on('data', (d) => { stderr += d; });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (msg.method === 'sampling/createMessage') { // サーバーからAIへの依頼
        const text = sampling(msg.params);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { role: 'assistant', model: 'test', content: { type: 'text', text } } })}\n`);
      } else if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const send = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
  const request = (method, params) => new Promise((resolve) => { const id = ++nextId; pending.set(id, resolve); send({ jsonrpc: '2.0', id, method, params }); });
  const tool = async (name, args = {}) => {
    const r = await request('tools/call', { name, arguments: args });
    return { text: r.result?.content?.[0]?.text || '', isError: !!r.result?.isError, raw: r };
  };
  return {
    child, send, request, tool,
    lastId: () => nextId,
    stderr: () => stderr,
    async init() {
      const r = await request('initialize', { protocolVersion: '2025-06-18', capabilities: sampling ? { sampling: {} } : {}, clientInfo: { name: 'test-client', version: '0' } });
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      return r.result;
    },
    stop: () => new Promise((resolve) => { child.on('exit', resolve); child.stdin.end(); }),
  };
}

const base = (port) => `http://127.0.0.1:${port}`;
const post = (port, p, body, headers = {}) => fetch(base(port) + p, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base(port), ...headers }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json() }));

async function main() {
  const port = 4300 + Math.floor(Math.random() * 40); // 4190 などブラウザが禁じている番号は避ける
  const ai = startClient(port);
  console.log('■ MCPの基本');
  const init = await ai.init();
  check('initialize がバージョンと説明を返す', init.protocolVersion === '2025-06-18' && init.serverInfo.name === 'kikkake' && init.instructions.length > 20, JSON.stringify(init));
  const tools = (await ai.request('tools/list')).result.tools;
  check('ツールが5つ', tools.length === 5 && tools.every((t) => t.inputSchema?.type === 'object' && t.description), tools.map((t) => t.name).join());
  check('ping', JSON.stringify((await ai.request('ping')).result) === '{}');
  check('知らないメソッドはエラー', (await ai.request('nope')).error?.code === -32601);
  const prompt = (await ai.request('prompts/get', { name: 'play' })).result;
  check('プロンプト play', prompt.messages[0].content.text.includes('kikkake_answer'));
  const opened = await ai.tool('kikkake_open', { open: false });
  check('kikkake_open がURLを返す', opened.text.includes(`${base(port)}/`), opened.text);

  console.log('■ 画面の配信と守り');
  const html = await fetch(`${base(port)}/`).then((r) => r.text());
  check('index.html を配信', html.includes('キッカケ'));
  check('JS を配信', (await fetch(`${base(port)}/js/lexicon.js?v=1`)).headers.get('content-type').startsWith('text/javascript'));
  check('リポジトリの外や別の種類のファイルは出さない', (await fetch(`${base(port)}/mcp/server.mjs`)).status === 404 && (await fetch(`${base(port)}/..%2f..%2fetc/passwd`)).status === 404 && (await fetch(`${base(port)}/.git/config`)).status === 404);
  check('ほかのサイトからの POST は断る', (await post(port, '/api/ask', { kind: 'spawn', n: 3 }, { Origin: 'https://evil.example' })).status === 403);
  check('Origin のない POST は断る', (await fetch(`${base(port)}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status === 403);
  check('Host が違えば断る', await new Promise((resolve) => {
    import('node:http').then(({ default: http }) => http.get({ host: '127.0.0.1', port, path: '/api/hello', headers: { Host: 'evil.example' } }, (r) => { r.resume(); resolve(r.statusCode === 403); }));
  }));
  const hello = await fetch(`${base(port)}/api/hello`).then((r) => r.json());
  check('/api/hello', hello.app === 'kikkake' && hello.ai.present === true, JSON.stringify(hello));

  console.log('■ 画面 → AI → 画面');
  const waiting = ai.tool('kikkake_next', { wait_seconds: 5 });
  await sleep(100);
  const ask1 = post(port, '/api/ask', { kind: 'deepen', name: '温泉', lineage: ['旅'], avoid: ['旅', '温泉'], n: 3 });
  const ev = await waiting;
  const id1 = Number(ev.text.match(/#(\d+) deepen/)?.[1]);
  check('待ち受け中にリクエストが届く', id1 > 0 && ev.text.includes('もとの言葉: 温泉') && ev.text.includes('旅') && ev.text.includes('items 3つ'), ev.text);
  // 答えるのと同時に、次のリクエスト2件（線でつなぐ・囲む）を待つ
  const answering = ai.tool('kikkake_answer', { answers: [{ id: id1, items: [{ emoji: '🥛', name: '湯上がりの牛乳' }, { emoji: '🏓', name: '卓球' }, { emoji: '🐒', name: '雪見ザル' }] }], wait_seconds: 5 });
  const r1 = await ask1;
  check('答えが画面に届く', r1.status === 200 && r1.body.items?.length === 3 && r1.body.items[0].name === '湯上がりの牛乳', JSON.stringify(r1.body));
  const ask2 = post(port, '/api/ask', { kind: 'relate', a: 'ねこ', b: 'こたつ' });
  const ev2 = await answering;
  const id2 = Number(ev2.text.match(/#(\d+) relate/)?.[1]);
  check('答えたあと、そのまま次のリクエストが返る', ev2.text.includes('画面に出しました → 🥛湯上がりの牛乳 / 🏓卓球') && id2 > 0 && ev2.text.includes('ねこ と こたつ'), ev2.text);
  const ask3 = post(port, '/api/ask', { kind: 'fuse', names: ['温泉', '卓球'] });
  const ask4 = post(port, '/api/ask', { kind: 'crystallize', summary: '【いま頭に浮かんでいるイメージ】\n・温泉（→ 卓球）' });
  await sleep(100);
  const ev3 = await ai.tool('kikkake_answer', { answers: [{ id: id2, label: 'どちらも冬の主役' }], wait_seconds: 5 });
  check('たまったリクエストはまとめて返る', /#\d+ fuse/.test(ev3.text) && /#\d+ crystallize/.test(ev3.text) && ev3.text.includes('2件'), ev3.text);
  check('関係のひとことが届く', (await ask2).body.label === 'どちらも冬の主役');
  const id3 = Number(ev3.text.match(/#(\d+) fuse/)[1]);
  const id4 = Number(ev3.text.match(/#(\d+) crystallize/)[1]);
  const done = await ai.tool('kikkake_answer', { answers: [{ id: id3, items: [{ emoji: '🏓', name: '温泉卓球大会', desc: '湯上がりに浴衣で勝負する' }] }, { id: id4, title: '温泉卓球の旅', wish: '友だちと温泉卓球の旅を計画したいです。' }, { id: 9999, label: 'x' }], wait_seconds: 0 });
  check('まとめて答えられる・知らない id は断る', (await ask3).body.items[0].desc === '湯上がりに浴衣で勝負する' && (await ask4).body.wish.endsWith('したいです。') && done.text.includes('#9999: 期限切れ'), done.text);
  check('形の合わない答えは断る', (await ai.tool('kikkake_answer', { answers: [], wait_seconds: 0 })).isError);
  // 画面は、なぞったときの気分を「前へ進む・冒険」のような文で送ってくる
  const ask5 = post(port, '/api/ask', { kind: 'spawn', mood: '前へ進む・冒険・外の世界', domain: '旅', avoid: [], n: 3 });
  await sleep(100);
  const ev5 = await ai.tool('kikkake_next', { wait_seconds: 5 });
  check('なぞったときの気分が、文のままでもAIに伝わる', ev5.text.includes('気分: 前へ進む・冒険・外の世界') && ev5.text.includes('ジャンルの目安: 旅'), ev5.text);
  await ai.tool('kikkake_answer', { answers: [{ id: Number(ev5.text.match(/#(\d+) spawn/)?.[1]), items: [{ emoji: '🧭', name: '1日だけの冒険' }] }], wait_seconds: 0 });
  await ask5;
  // タップしたときも、テーマと、そこまでに書いたひとこと指示が伝わる
  const ask6 = post(port, '/api/ask', { kind: 'deepen', name: '暗号カード', lineage: ['なぞ解き'], theme: '文化祭の出し物', asks: ['お金をかけずに'], avoid: [], n: 3 });
  const ask7 = post(port, '/api/ask', { kind: 'guide', text: '文化祭の出し物', theme: '文化祭の出し物', around: [], avoid: [], n: 4 });
  const ask8 = post(port, '/api/ask', { kind: 'fuse', names: ['演劇', '看板づくり'], theme: '文化祭の出し物', n: 1 });
  await sleep(100);
  const ev6 = await ai.tool('kikkake_next', { wait_seconds: 5 });
  const [b6, b7] = [ev6.text.split(/\n(?=#\d+ )/).find((b) => / deepen/.test(b)) || '', ev6.text.split(/\n(?=#\d+ )/).find((b) => / guide/.test(b)) || ''];
  check('タップしたときも、テーマとひとこと指示がAIに伝わる', b6.includes('テーマ: 文化祭の出し物') && b6.includes('途中で書いた指示: お金をかけずに') && !b7.includes('テーマ:'), ev6.text);
  const b8 = ev6.text.split(/\n(?=#\d+ )/).find((b) => / fuse/.test(b)) || '';
  check('囲んだときも、テーマがAIに伝わる', b8.includes('テーマ: 文化祭の出し物') && b8.includes('演劇 × 看板づくり'), ev6.text);
  await ai.tool('kikkake_answer', { answers: [...ev6.text.matchAll(/#(\d+) (?:deepen|guide|fuse)/g)].map((m) => ({ id: Number(m[1]), items: [{ emoji: '🔦', name: 'あぶり出し' }] })), wait_seconds: 0 });
  await Promise.all([ask6, ask7, ask8]);

  console.log('■ 待たせすぎない');
  const t0 = Date.now();
  const slow = await post(port, '/api/ask', { kind: 'spawn', mood: ['冒険'], n: 3 });
  check('AIが答えなければ、時間切れで辞書の言葉に任せる', slow.body.fallback === 'timeout' && Date.now() - t0 >= 1400, JSON.stringify(slow.body));
  const late = await ai.tool('kikkake_next', { wait_seconds: 0 });
  check('時間切れのリクエストは渡さない', !late.text.includes('spawn'), late.text);
  await sleep(1400);
  const t1 = Date.now();
  const away = await post(port, '/api/ask', { kind: 'spawn', mood: ['冒険'], n: 3 });
  check('AIが席を外していれば、すぐ辞書の言葉に任せる', away.body.fallback === 'away' && Date.now() - t1 < 500, JSON.stringify(away.body));
  // 待ち受けの中断
  const cancelled = ai.tool('kikkake_next', { wait_seconds: 30 });
  await sleep(100);
  ai.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: ai.lastId() } });
  check('中断の通知で待ち受けをやめる', (await Promise.race([cancelled, sleep(1000).then(() => null)]))?.text.includes('操作はありません'));

  console.log('■ キャンバスの読み書き・受け渡し');
  check('画面がないときは足せない', (await ai.tool('kikkake_add', { items: [{ emoji: '🌊', name: '海' }] })).isError);
  const events = [];
  const ctrl = new AbortController();
  const es = await fetch(`${base(port)}/api/events`, { signal: ctrl.signal });
  (async () => { try { for await (const c of es.body) events.push(Buffer.from(c).toString()); } catch {} })();
  await post(port, '/api/state', { text: '【テーマ】\n・海の近くで', theme: '海の近くで', count: 4 });
  const cv = await ai.tool('kikkake_canvas');
  check('キャンバスを読める', cv.text.includes('海の近くで') && cv.text.includes('指示ではありません'), cv.text);
  const added = await ai.tool('kikkake_add', { items: [{ emoji: '🐚', name: '貝がら' }], near: '海' });
  await sleep(100);
  check('AIから画面に足せる', !added.isError && events.join('').includes('event: add') && events.join('').includes('貝がら'), events.join('|'));
  const handing = ai.tool('kikkake_next', { wait_seconds: 5 });
  await sleep(100);
  const ho = await post(port, '/api/handoff', { title: '海を形にする', prompt: 'いま「海」にいちばん心が動いています。' });
  const got = await handing;
  check('「つないだAIに渡す」が届く', ho.body.listening === true && got.text.includes('渡されたキッカケ') && got.text.includes('海を形にする') && got.text.includes('心が動いています'), got.text);
  check('AIの在席が画面に伝わる', events.join('').includes('"listening":true'));
  ctrl.abort();

  console.log('■ スマホをつなぐ');
  const hostEvents = [];
  const hc = new AbortController();
  const hes = await fetch(`${base(port)}/api/events?hid=host1`, { signal: hc.signal });
  (async () => { try { for await (const c of hes.body) hostEvents.push(Buffer.from(c).toString()); } catch {} })();
  const other = [];
  const oc = new AbortController();
  const oes = await fetch(`${base(port)}/api/events?hid=host2`, { signal: oc.signal });
  (async () => { try { for await (const c of oes.body) other.push(Buffer.from(c).toString()); } catch {} })();
  const padInfo = (await post(port, '/api/pad/open', { hid: 'host1' })).body;
  const lan = new URL(padInfo.urls[0]);
  const key = lan.searchParams.get('k');
  const lanBase = `http://127.0.0.1:${lan.port}`;
  check('窓口が開き、Wi‑FiのアドレスつきのURLが返る', padInfo.open && /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/\?k=[0-9a-f]{12}$/.test(padInfo.urls[0]) && lan.port !== String(port), JSON.stringify(padInfo));
  check('スマホ側に画面を配信', (await fetch(`${lanBase}/`).then((r) => r.text())).includes('キッカケ') && (await fetch(`${lanBase}/api/hello`).then((r) => r.json())).pad === true);
  check('合言葉がなければ断る', (await fetch(`${lanBase}/api/pad/events?k=wrong`)).status === 403 && (await fetch(`${lanBase}/api/pad/events`)).status === 403);
  const lanPost = (p, body, origin = lanBase) => fetch(`${lanBase}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  check('スマホからAI向けの窓口は使えない', (await lanPost(`/api/ask?k=${key}`, { kind: 'spawn', n: 3 })).status === 404 && (await lanPost(`/api/handoff?k=${key}`, { prompt: 'x' })).status === 404 && (await lanPost(`/api/pad/open?k=${key}`, {})).status === 404);
  await post(port, '/api/pad/state', { hid: 'host1', snapshot: { nodes: [{ id: 'n1', name: '海' }], links: [], groups: [], theme: '' } });
  const phone = [];
  const pc = new AbortController();
  const pes = await fetch(`${lanBase}/api/pad/events?k=${key}`, { signal: pc.signal });
  (async () => { try { for await (const c of pes.body) phone.push(Buffer.from(c).toString()); } catch {} })();
  await sleep(100);
  const pid = phone.join('').match(/"id":"(p\d+)"/)?.[1];
  check('スマホがつながると、番号と、いまの画面が届く', !!pid && phone.join('').includes('event: state') && phone.join('').includes('"name":"海"'), phone.join('|'));
  check('親の画面に台数が伝わる', hostEvents.join('').includes('"phones":1'), hostEvents.join('|'));
  const act = await lanPost(`/api/pad/act?k=${key}`, { id: pid, action: { type: 'undo' } });
  await sleep(100);
  check('スマホの操作は、親の画面にだけ届く', act.status === 200 && hostEvents.join('').includes('event: act') && hostEvents.join('').includes('"type":"undo"') && !other.join('').includes('event: act'), `${act.status} ${hostEvents.join('|')}`);
  check('ほかのサイトからの操作は断る', (await lanPost(`/api/pad/act?k=${key}`, { id: pid, action: { type: 'undo' } }, 'https://evil.example')).status === 403);
  await post(port, '/api/pad/state', { hid: 'host1', snapshot: { nodes: [{ id: 'n1', name: '海' }, { id: 'n2', name: '貝がら' }], links: [], groups: [], theme: '' } });
  check('親でない画面からの内容は配らない', (await post(port, '/api/pad/state', { hid: 'host2', snapshot: { nodes: [{ id: 'x', name: 'にせもの' }] } })).status === 409);
  await post(port, '/api/pad/reply', { to: pid, data: { type: 'toast', text: 'やあ' } });
  await sleep(100);
  check('画面の変化と、親からの返事がスマホに届く', phone.join('').includes('貝がら') && phone.join('').includes('event: reply') && !phone.join('').includes('にせもの') && phone.join('').includes('やあ'));
  check('親の画面が開いている間は、そう分かる', (await fetch(`${base(port)}/api/pad/info`).then((r) => r.json())).hostLive === true);
  const seenBefore = other.join('').split('event: pad').length;
  hc.abort();
  await sleep(100);
  check('親の画面が閉じたら、ほかの画面に知らせる（引きつぎ直せるように）', (await fetch(`${base(port)}/api/pad/info`).then((r) => r.json())).hostLive === false && other.join('').split('event: pad').length > seenBefore && other.join('').includes('"hostLive":false'), other.join('|').slice(-200));
  check('親の画面が閉じていれば、そう伝える', (await lanPost(`/api/pad/act?k=${key}`, { id: pid, action: { type: 'undo' } })).status === 503);
  const closed = (await post(port, '/api/pad/close', {})).body;
  await sleep(100);
  check('窓口を閉じられる', closed.open === false && await fetch(`${lanBase}/api/hello`).then(() => false, () => true));
  pc.abort(); oc.abort();
  await ai.stop();
  check('入力が閉じたら終了する', ai.child.exitCode === 0, String(ai.child.exitCode));

  console.log('■ sampling（対応しているクライアントのとき）');
  const port2 = port + 50;
  const s = startClient(port2, {
    sampling: (params) => (params.messages[0].content.text.includes('relate')
      ? '{"label":"どちらも丸くなる"}'
      : 'はい。```json\n{"items":[{"emoji":"🌋","name":"火山の湯"},{"emoji":"🦶","name":"足湯"},{"emoji":"🧖","name":"岩盤浴"}]}\n```'),
  });
  await s.init();
  const sa = await post(port2, '/api/ask', { kind: 'deepen', name: '温泉', n: 3 });
  check('待ち受けなしで答えが届く', sa.body.items?.length === 3 && sa.body.items[1].name === '足湯', JSON.stringify(sa.body) + s.stderr());
  check('関係のひとこと', (await post(port2, '/api/ask', { kind: 'relate', a: 'ねこ', b: 'こたつ' })).body.label === 'どちらも丸くなる');
  // 同じ番号がふさがっていたら、となりの番号で起動する
  const twin = startClient(port2);
  await twin.init();
  const twinUrl = (await twin.tool('kikkake_open', { open: false })).text;
  check('ポートがふさがっていたら、となりを使う', twinUrl.includes(`:${port2 + 1}/`), twinUrl);
  await twin.stop();
  await s.stop();

  console.log('■ AIなしで起動（--standalone）');
  const port3 = port + 100;
  const solo = spawn(process.execPath, [SERVER, '--standalone', '--no-open'], { env: { ...process.env, KIKKAKE_PORT: String(port3) }, stdio: ['pipe', 'ignore', 'ignore'] });
  let soloHello = null;
  for (let i = 0; i < 30 && !soloHello; i++) { await sleep(100); soloHello = await fetch(`${base(port3)}/api/hello`).then((r) => r.json(), () => null); }
  solo.stdin.end(); // 入力が閉じても動きつづける
  await sleep(200);
  check('AIなしで画面を配信しつづける', soloHello?.mcp === false && soloHello.ai.present === false && (await fetch(`${base(port3)}/`)).status === 200, JSON.stringify(soloHello));
  check('AI向けのリクエストは、すぐ辞書の言葉に任せる', (await post(port3, '/api/ask', { kind: 'spawn', n: 3 })).body.fallback === 'away');
  solo.kill();

  console.log(failed ? `\n${failed}件の問題があります` : '\nすべて通りました');
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
