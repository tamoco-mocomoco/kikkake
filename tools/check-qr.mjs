#!/usr/bin/env node
// QRコード（js/qr.js）の点検。
//   node tools/check-qr.mjs          形の決まりごとを確かめる（どの環境でも動く）
//   node tools/check-qr.mjs --scan   さらに、macOS の読み取り機能（Vision）で実際に読み戻す（swiftc が必要）
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qrMatrix, qrSvg } from '../js/qr.js';

const SAMPLES = [
  'A',
  'http://192.168.1.5:4274/?k=0123456789ab',
  'http://192.168.100.123:4274/?k=0123456789ab',
  'http://10.0.0.2:4275/?k=ffffffffffff',
  'https://tamoco-mocomoco.github.io/kikkake/',
  'キッカケ：なぞって見つける、AIへの最初のひとこと',
  '0123456789'.repeat(10) + 'ABCDEF', // いちばん大きいサイズ（106バイト）
];

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ok ' : '  NG '} ${name}${ok ? '' : `  ${detail}`}`); };

console.log('■ 形');
for (const text of SAMPLES) {
  const m = qrMatrix(text);
  const n = m.length;
  const finder = (x0, y0) => [0, 1, 2, 3, 4, 5, 6].every((i) => m[y0][x0 + i] && m[y0 + 6][x0 + i] && m[y0 + i][x0] && m[y0 + i][x0 + 6]) && m[y0 + 3][x0 + 3] && !m[y0 + 1][x0 + 1];
  const timing = Array.from({ length: n - 16 }, (_, i) => i + 8).every((i) => m[6][i] === (i % 2 === 0) && m[i][6] === (i % 2 === 0));
  const dark = m.flat().filter(Boolean).length / (n * n);
  check(`${n}×${n}  ${text.slice(0, 44)}`, (n - 17) % 4 === 0 && m.every((r) => r.length === n) && finder(0, 0) && finder(n - 7, 0) && finder(0, n - 7) && timing && m[n - 8][8] && dark > 0.35 && dark < 0.65, `黒の割合 ${dark.toFixed(2)}`);
}
check('長すぎる文字列は断る', (() => { try { qrMatrix('x'.repeat(107)); return false; } catch { return true; } })());
check('SVGになる', /^<svg [^>]*viewBox="0 0 37 37"/.test(qrSvg(SAMPLES[1])) && qrSvg(SAMPLES[1]).includes('<path d="M'));

if (process.argv.includes('--scan')) {
  console.log('■ 読み戻し（macOS の Vision）');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kikkake-qr-'));
  const bin = path.join(dir, 'qr-scan');
  const built = spawnSync('swiftc', ['-O', fileURLToPath(new URL('./qr-scan.swift', import.meta.url)), '-o', bin], { encoding: 'utf8' });
  if (built.status !== 0) {
    check('読み取り役を用意できる（macOS と swiftc が必要）', false, (built.stderr || built.error?.message || '').split('\n')[0]);
  } else {
    for (const text of SAMPLES) {
      const rows = qrMatrix(text).map((r) => r.map((v) => (v ? 1 : 0)).join('')).join('\n');
      const read = execFileSync(bin, { input: rows + '\n', encoding: 'utf8' }).trim();
      check(text.slice(0, 50), read === text, `読めた内容: ${read}`);
    }
  }
}
console.log(failed ? `\n${failed}件の問題があります` : '\n問題なし');
process.exit(failed ? 1 : 0);
