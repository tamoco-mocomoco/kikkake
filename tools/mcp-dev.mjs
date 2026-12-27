// 画面の開発用: MCPサーバーを起動し、AIの代わりに決まった言葉で答える「AI役」。
// 本物のAIをつながずに、「自分のAI」モードの画面の動きを確かめられる。
//   node tools/mcp-dev.mjs   → http://127.0.0.1:4174/ を開く
// ひとこと指示に「おやすみ」と書くと、AI役は20秒のあいだ待ち受けをやめる（お休み中の表示の確認用）。
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../mcp/server.mjs');
const DELAY = Number(process.env.FAKE_DELAY_MS) || 800;
const child = spawn(process.execPath, [SERVER], { env: { ...process.env, KIKKAKE_AWAY_MS: process.env.KIKKAKE_AWAY_MS || '8000' }, stdio: ['pipe', 'pipe', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let buf = '';
let nextId = 0;
const pending = new Map();
child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  }
});
const request = (method, params) => new Promise((resolve) => { const id = ++nextId; pending.set(id, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
const tool = async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result.content[0].text;

let turn = 0;
function answerFor(block) {
  const [, id, kind] = block.match(/^#(\d+) (\w+)/);
  const base = block.match(/(?:もとの言葉|入れかえる言葉|指示): (.+)/)?.[1]?.slice(0, 6) || 'AI';
  const n = Number(block.match(/items (\d+)つ/)?.[1] || 1);
  turn++;
  if (kind === 'relate') return { id: Number(id), label: `AI役のひとこと${turn}` };
  if (kind === 'crystallize') return { id: Number(id), title: `AI役のまとめ${turn}`, wish: 'AI役が考えた計画を、いっしょに形にしたいです。' };
  const emoji = ['🤖', '🛰️', '🧪', '🔭', '🧭', '🪄'];
  return { id: Number(id), items: Array.from({ length: n }, (_, i) => ({ emoji: emoji[(turn + i) % emoji.length], name: `${base}のAI案${turn}-${i + 1}`.slice(0, 14), desc: kind === 'fuse' ? 'AI役が組み合わせた案' : undefined })) };
}

await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-ai', version: '0' } });
console.log(await tool('kikkake_open', { open: false }));
let ev = await tool('kikkake_next', { wait_seconds: 600 });
for (;;) {
  if (ev.includes('渡されたキッカケ')) {
    console.log(`\n--- 渡されたキッカケ ---\n${ev}\n`);
    console.log(await tool('kikkake_canvas'));
    console.log(await tool('kikkake_add', { items: [{ emoji: '🎁', name: 'AI役からの提案' }] }));
    ev = await tool('kikkake_next', { wait_seconds: 600 });
    continue;
  }
  const blocks = ev.split(/\n(?=#\d+ )/).filter((b) => /^#\d+ /.test(b));
  if (!blocks.length) { ev = await tool('kikkake_next', { wait_seconds: 600 }); continue; }
  console.log(blocks.map((b) => b.split('\n')[0]).join(' / '));
  await sleep(DELAY);
  const nap = /指示: .*おやすみ/.test(ev);
  ev = await tool('kikkake_answer', { answers: blocks.map(answerFor), wait_seconds: nap ? 0 : 600 });
  if (nap) { console.log('（AI役: 20秒お休みします）'); await sleep(20000); ev = await tool('kikkake_next', { wait_seconds: 600 }); }
}
