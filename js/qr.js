// QRコードを作る小さな部品（外部ライブラリなし）。スマホをつなぐURLを載せるのに使う。
// バイトモード・誤り訂正レベルM・バージョン1〜6（106バイトまで）だけに対応している。

// [誤り訂正の語数/ブロック, ブロック数, データの語数/ブロック]（レベルM）
const VERSIONS = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]];

// GF(256) のかけ算（QRコードの生成多項式 0x11D）
function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** リード・ソロモン符号の誤り訂正語 */
function errorCorrection(data, degree) {
  const divisor = Array(degree).fill(0);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = mul(divisor[j], root);
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1];
    }
    root = mul(root, 2);
  }
  const rem = Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift();
    rem.push(0);
    divisor.forEach((coef, i) => { rem[i] ^= mul(coef, factor); });
  }
  return rem;
}

/** 文字列 → データと誤り訂正を並べた語の列 */
function codewords(bytes, version) {
  const [ecLen, blocks, dataLen] = VERSIONS[version];
  const capacity = blocks * dataLen;
  const bits = [];
  const push = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(0b0100, 4); // バイトモード
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacity * 8 - bits.length)); // 終端
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((v, b) => (v << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * dataLen, (i + 1) * dataLen));
  const ecs = parts.map((p) => errorCorrection(p, ecLen));
  const out = [];
  for (let i = 0; i < dataLen; i++) for (const p of parts) out.push(p[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** 読み取りやすさの減点（少ないほどよい） */
function penalty(m) {
  const size = m.length;
  let score = 0;
  const lines = [...m, ...m.map((_, x) => m.map((row) => row[x]))];
  const FINDER = [true, false, true, true, true, false, true, false, false, false, false];
  for (const line of lines) {
    for (let i = 0, run = 1; i < size; i++, run++) { // 同じ色が5つ以上つづく
      if (i + 1 < size && line[i + 1] === line[i]) continue;
      if (run >= 5) score += run - 2;
      run = 0;
    }
    for (let i = 0; i + 11 <= size; i++) { // 位置合わせの模様に似た並び
      if (FINDER.every((v, k) => line[i + k] === v) || FINDER.every((v, k) => line[i + 10 - k] === v)) score += 40;
    }
  }
  for (let y = 0; y + 1 < size; y++) { // 2×2の同じ色
    for (let x = 0; x + 1 < size; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  const dark = m.flat().filter(Boolean).length;
  score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10; // 黒と白のかたより
  return score;
}

/**
 * 文字列をQRコードにする
 * @param {string} text
 * @returns {boolean[][]} 黒なら true。行 → 列
 */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = VERSIONS.findIndex((v) => v && v[1] * v[2] - 2 >= bytes.length);
  if (version < 0) throw new Error('QRコードに入れるには長すぎます');
  const size = 17 + version * 4;
  const m = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false)); // 模様や形式情報で決まっているマス
  const set = (x, y, dark) => { m[y][x] = dark; fixed[y][x] = true; };

  // 3すみの位置検出パターン（まわりの白いふちも含む）
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // 位置合わせパターン（バージョン2以上。右下に1つ）
  if (version >= 2) {
    const c = size - 7;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // タイミングパターン
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  // 形式情報の場所を確保（中身はマスクを選んでから書く）
  const formatCells = (bits) => {
    const bit = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  formatCells(0);

  // データを右下からジグザグに置く
  const data = codewords(bytes, version);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (fixed[y][x] || i >= data.length * 8) continue;
        m[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }

  // いちばん読み取りやすいマスクを選ぶ
  const withMask = (k) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[k](x, y)) m[y][x] = !m[y][x];
    let rem = k; // 誤り訂正レベルM（00）＋マスク番号 → BCH符号つき15ビット
    for (let n = 0; n < 10; n++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    formatCells(((k << 10) | rem) ^ 0x5412);
  };
  let best = 0, bestScore = Infinity;
  for (let k = 0; k < 8; k++) {
    withMask(k);
    const score = penalty(m);
    if (score < bestScore) { best = k; bestScore = score; }
    withMask(k); // もどす（同じマスクをもう一度かけると元に戻る）
  }
  withMask(best);
  return m;
}

/** QRコードをSVGにする。margin: まわりの余白（マスの数） */
export function qrSvg(text, { margin = 4 } = {}) {
  const m = qrMatrix(text);
  const size = m.length + margin * 2;
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + margin} ${y + margin}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="接続用のQRコード"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
