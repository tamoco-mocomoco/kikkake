// キッカケ: なぞる・タップ・囲む・つなぐ・長押し で連想を育てるキャンバス
import { Brain, MODELS, modelByKey } from './brain.js?v=18';
import { qrSvg } from './qr.js?v=18';
import { moodFromStroke, pick, pickDomain, relationText, themeReadable } from './seeds.js?v=18';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const world = $('#world');
const ink = $('#ink');
const nodesEl = $('#nodes');
const labelsEl = $('#labels');
const trail = $('#trail');

const brain = new Brain();
const state = { nodes: [], links: [], groups: [], theme: '' }; // theme: 長押しで書いたテーマ（なぞるときの話題）
const view = { tx: 0, ty: 0, s: 1 };
const history = [];
const nodeEls = new Map();
const labelEls = new Map();
const busy = new Set();
// スマホをつなぐ（同じWi‑Fi）: 親＝パソコンの画面（操作を実行する側）、子＝スマホ（操作を送る側）
const HID = Math.random().toString(36).slice(2, 10); // この画面（タブ）の名前
let padHost = null; // 親のとき: { open, info, es }
let padClient = null; // 子のとき: { key, id, hue, mode, es, synced }
const flags = { deepened: false, related: false, crystallized: false, nudged: false, pressed: false, peeked: false };

const SIZE = { seed: 84, child: 70, fusion: 100, note: 62 }; // note: 長押しで書いた指示
const STORE = { scene: 'kikkake.scene.v1', model: 'kikkake.model.v2', seen: 'kikkake.seen' };

let seq = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const byId = (id) => state.nodes.find((n) => n.id === id);
const names = () => state.nodes.filter((n) => !n.pending && n.kind !== 'note').map((n) => n.name);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- view ----------
const toWorld = (p) => ({ x: (p.x - view.tx) / view.s, y: (p.y - view.ty) / view.s });
const toScreen = (p) => ({ x: p.x * view.s + view.tx, y: p.y * view.s + view.ty });

function applyView(glide = false) {
  if (!glide) $('#fit-btn').classList.remove('peek'); // 自分で画面を動かしたら、「全体を表示」の知らせは消す
  stage.classList.toggle('glide', glide);
  world.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`;
  stage.style.backgroundPosition = `${view.tx}px ${view.ty}px`;
  stage.style.backgroundSize = `${28 * view.s}px ${28 * view.s}px`;
}

function zoomAt(p, factor) {
  const s = clamp(view.s * factor, 0.3, 2.5);
  const w = toWorld(p);
  view.s = s;
  view.tx = p.x - w.x * s;
  view.ty = p.y - w.y * s;
  applyView();
  saveSoon();
}

function fitView() {
  $('#fit-btn').classList.remove('peek');
  const ns = state.nodes;
  if (!ns.length) { view.tx = 0; view.ty = 0; view.s = 1; applyView(true); return; }
  const xs = ns.map((n) => n.x), ys = ns.map((n) => n.y);
  const x0 = Math.min(...xs) - 90, x1 = Math.max(...xs) + 90;
  const y0 = Math.min(...ys) - 80, y1 = Math.max(...ys) + 110;
  const W = innerWidth, H = innerHeight, top = 64, bottom = 120;
  const s = clamp(Math.min(W / (x1 - x0), (H - top - bottom) / (y1 - y0)), 0.3, 1.15);
  view.s = s;
  view.tx = W / 2 - ((x0 + x1) / 2) * s;
  view.ty = top + (H - top - bottom) / 2 - ((y0 + y1) / 2) * s;
  applyView(true);
  saveSoon();
}

/** 上下の帯やボタンをよけた、言葉が読める範囲（画面の座標） */
function safeArea() {
  // 上はロゴとテーマの帯、下はボタンと手引きの文をよける
  const strip = state.theme ? $('#theme') : $('#theme-start').classList.contains('mini') && !$('#theme-start').hidden ? $('#theme-start') : null;
  const top = Math.max($('#top').getBoundingClientRect().bottom, strip ? strip.getBoundingClientRect().bottom : 0) + 6;
  return { x0: 0, x1: innerWidth, y0: top, y1: $('#dock').getBoundingClientRect().top - 44 };
}

/** 丸と、その下に出る名前（と説明）が占める範囲（キャンバスの座標） */
function worldBox(n) {
  const r = (SIZE[n.kind] || 76) / 2, fusion = n.kind === 'fusion';
  // 名前は1文字13pxほど（囲んでできたアイデアは14px）。説明は幅170pxで折り返す（1行に14文字ほど）
  const nameW = n.pending ? (fusion ? 200 : 140) : Math.min([...n.name].length * (fusion ? 14 : 13) + 24, 250);
  const descLen = n.desc ? [...n.desc].length : fusion && n.pending ? 40 : 0; // 囲んだアイデアには、あとから説明がつく
  const half = Math.max(r + 14, nameW / 2, descLen ? 91 : 0);
  const textH = descLen ? 30 + Math.ceil(descLen / 14) * 16 : 34;
  return { x0: n.x - half, x1: n.x + half, y0: n.y - (r + 12), y1: n.y + r + textH };
}

/** 同じ範囲を、画面の座標で */
function screenBox(n) {
  const b = worldBox(n), a = toScreen({ x: b.x0, y: b.y0 }), c = toScreen({ x: b.x1, y: b.y1 });
  return { x0: a.x, x1: c.x, y0: a.y, y1: c.y };
}

const unionBox = (bs) => ({
  x0: Math.min(...bs.map((b) => b.x0)), x1: Math.max(...bs.map((b) => b.x1)),
  y0: Math.min(...bs.map((b) => b.y0)), y1: Math.max(...bs.map((b) => b.y1)),
});

const AUTO_MIN = 0.7; // 自動で引くのはここまで（これより小さいと、名前が読みにくい）

/**
 * 新しく生まれたノードが、画面の外や上下のボタンの下に隠れるなら、そっと視界に入れる。
 * 丸だけでなく、その下に出る名前の幅も入れて考える。
 * 動かすと、いま見えている言葉が帯の下や画面の外へ出てしまうときは、動かすかわりに少し引いて両方を入れる。
 * 引いても入りきらないときは動かして、「全体を表示」のボタンで知らせる。動かしたら true を返す。
 */
function ensureVisible(ids) {
  const fresh = ids.map(byId).filter(Boolean);
  if (!fresh.length) return false;
  const safe = safeArea();
  const W = safe.x1 - safe.x0, H = safe.y1 - safe.y0;
  const f = unionBox(fresh.map(screenBox));
  let dx = 0, dy = 0;
  // 画面より広いときは、片側に寄せずにまんなかへ
  if (f.x1 - f.x0 > W) dx = (safe.x0 + safe.x1 - f.x0 - f.x1) / 2; else if (f.x0 < safe.x0) dx = safe.x0 - f.x0; else if (f.x1 > safe.x1) dx = safe.x1 - f.x1;
  if (f.y1 - f.y0 > H) dy = (safe.y0 + safe.y1 - f.y0 - f.y1) / 2; else if (f.y0 < safe.y0) dy = safe.y0 - f.y0; else if (f.y1 > safe.y1) dy = safe.y1 - f.y1;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return false;

  const inside = (b, ox = 0, oy = 0) => b.x0 + ox >= safe.x0 - 1 && b.x1 + ox <= safe.x1 + 1 && b.y0 + oy >= safe.y0 - 1 && b.y1 + oy <= safe.y1 + 1;
  const own = new Set(ids);
  const seen = state.nodes.filter((n) => !own.has(n.id)).map(screenBox).filter((b) => inside(b)); // いま読めている言葉
  let pushedOut = false;
  if (seen.some((b) => !inside(b, dx, dy))) {
    const all = unionBox([f, ...seen]);
    const k = Math.min(W / (all.x1 - all.x0), H / (all.y1 - all.y0), 1);
    if (view.s * k >= AUTO_MIN) {
      // まとまりのまんなかを軸に引いてから、読める範囲におさまるところまでだけ動かす
      const c = { x: (all.x0 + all.x1) / 2, y: (all.y0 + all.y1) / 2 };
      const w = toWorld(c);
      const hw = (all.x1 - all.x0) * k / 2, hh = (all.y1 - all.y0) * k / 2;
      view.s *= k;
      view.tx = clamp(c.x, safe.x0 + hw, safe.x1 - hw) - w.x * view.s;
      view.ty = clamp(c.y, safe.y0 + hh, safe.y1 - hh) - w.y * view.s;
      applyView(true);
      saveSoon();
      return true;
    }
    pushedOut = true;
  }
  view.tx += dx; view.ty += dy;
  applyView(true);
  if (pushedOut) pointToFit();
  saveSoon();
  return true;
}

/** 前からある言葉が画面の外へ出たことを、「全体を表示」のボタンで知らせる（自分で画面を動かすまで） */
function pointToFit() {
  $('#fit-btn').classList.add('peek');
  // 一度だけの案内。ほかの知らせ（読み取れなかった・消した など）が出ている間は、上書きせずに次の機会に回す
  if (!flags.peeked && !toastShowing()) { flags.peeked = true; toast('前の言葉は、右上の「全体を表示」で見られます', 4200); }
}

/** 名前が入ったあとで、もう一度おさまりを見る（なぞっている最中・指を置いている最中は動かさない） */
function revealNamed(ids) {
  if (!gesture && pointers.size === 0 && !menu) ensureVisible(ids);
}

/** スマホからの操作で出た言葉が、この画面の外にあるとき: 画面は動かさずに、「全体を表示」のボタンと知らせで伝える */
let offTold = -1e9;
function noticeOffscreen(ids) {
  const safe = safeArea();
  const out = ids.map(byId).filter(Boolean).map(toScreen).filter((p) => p.x < safe.x0 || p.x > safe.x1 || p.y < safe.y0 || p.y > safe.y1);
  if (!out.length) return;
  $('#fit-btn').classList.add('peek');
  if (performance.now() - offTold < 8000) return; // 続けて出たときは、ボタンだけ
  offTold = performance.now();
  const p = out[0];
  const side = p.y > safe.y1 ? '下' : p.y < safe.y0 ? '上' : p.x < safe.x0 ? '左' : '右';
  toast(`スマホから出た言葉が、画面の${side}の外にあります。右上の「全体を表示」で見られます`, 4200);
}

/** その言葉の丸が、ボタンや帯に隠れずに画面に入っているか */
const onScreen = (n) => { const p = toScreen(n); return p.x > 30 && p.x < innerWidth - 30 && p.y > 60 && p.y < innerHeight - 110; };

// ---------- geometry ----------
function pathLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

function pointAlong(pts, f) {
  const total = pathLength(pts);
  let want = total * f;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (want <= d && d > 0) {
      const t = want / d;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    want -= d;
  }
  return pts[pts.length - 1];
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function nodeAt(wp, excludeId) {
  let best = null, bestD = Infinity;
  for (const n of state.nodes) {
    if (n.id === excludeId) continue;
    const d = dist(wp, n);
    if (d < SIZE[n.kind] / 2 + 10 / view.s && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

/** ストロークが通過したノードを、通過順に */
function nodesAlong(wpts) {
  const hits = [];
  for (const n of state.nodes) {
    if (n.pending) continue;
    const r = SIZE[n.kind] / 2 * 0.85;
    for (let i = 1; i < wpts.length; i++) {
      if (distToSeg(n, wpts[i - 1], wpts[i]) < r) { hits.push({ n, i }); break; }
    }
  }
  return hits.sort((a, b) => a.i - b.i).map((h) => h.n);
}

/** 既存ノードと重ならない、いちばん近い位置を探す */
function freeSpot(p, selfId, minD = 114) {
  const ok = (q) => state.nodes.every((n) => n.id === selfId || dist(q, n) >= minD);
  if (ok(p)) return p;
  for (let r = 20; r < 1200; r += 20) {
    const steps = Math.max(10, Math.round(r / 10));
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < steps; i++) {
      const a = a0 + (i / steps) * Math.PI * 2;
      const q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if (ok(q)) return q;
    }
  }
  return p;
}

/** 丸だけでなく、その下の名前・説明までが、ほかの言葉（とその名前）に重ならない、いちばん近い位置を探す */
function freeBoxSpot(p, probe) {
  const boxes = state.nodes.map(worldBox);
  const ok = (q) => {
    const b = worldBox({ ...probe, x: q.x, y: q.y });
    return boxes.every((o) => b.x0 >= o.x1 || b.x1 <= o.x0 || b.y0 >= o.y1 || b.y1 <= o.y0);
  };
  if (ok(p)) return p;
  for (let r = 20; r < 520; r += 20) {
    const steps = Math.max(10, Math.round(r / 10));
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < steps; i++) {
      const a = a0 + (i / steps) * Math.PI * 2;
      const q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if (ok(q)) return q;
    }
  }
  return freeSpot(p, null, 124); // こみ合っていて見つからないときは、丸どうしが重ならない所
}

/** ノードの周りで、いちばん空いている方角 */
function openAngle(node, prefer) {
  let best = 0, bestScore = -Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const c = { x: node.x + Math.cos(a) * 140, y: node.y + Math.sin(a) * 140 };
    let score = Infinity;
    for (const n of state.nodes) if (n.id !== node.id) score = Math.min(score, dist(c, n));
    score = Math.min(score, 400);
    if (prefer != null) score += Math.cos(a - prefer) * 60;
    const sp = toScreen(c);
    if (sp.x < 40 || sp.x > innerWidth - 40 || sp.y < 70 || sp.y > innerHeight - 140) score -= 80;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

const blobRadius = () => {
  const r = () => 42 + Math.round(Math.random() * 16);
  const a = r(), b = r(), c = r(), d = r();
  return `${a}% ${100 - a}% ${b}% ${100 - b}% / ${c}% ${d}% ${100 - d}% ${100 - c}%`;
};

// ---------- render ----------
function render() {
  const live = new Set();
  for (const n of state.nodes) {
    live.add(n.id);
    let el = nodeEls.get(n.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'node';
      el.dataset.id = n.id;
      el.innerHTML = '<div class="pop"><div class="blob"><span class="emoji"></span></div><div class="text"><span class="name"></span><span class="desc"></span></div></div>';
      el.style.setProperty('--br', blobRadius());
      el.style.setProperty('--delay', `${-Math.random() * 5}s`);
      el._pending = n.pending;
      nodesEl.appendChild(el);
      nodeEls.set(n.id, el);
    }
    el.classList.toggle('kind-seed', n.kind === 'seed');
    el.classList.toggle('kind-child', n.kind === 'child');
    el.classList.toggle('kind-fusion', n.kind === 'fusion');
    el.classList.toggle('kind-note', n.kind === 'note');
    el.classList.toggle('pending', !!n.pending);
    el.classList.toggle('busy', busy.has(n.id));
    el.style.setProperty('--x', `${n.x}px`);
    el.style.setProperty('--y', `${n.y}px`);
    el.style.setProperty('--h', n.hue);
    el.querySelector('.emoji').textContent = n.emoji || '';
    el.querySelector('.name').textContent = n.name || '';
    const desc = el.querySelector('.desc');
    desc.textContent = n.desc || '';
    desc.hidden = !n.desc;
    if (el._pending && !n.pending) {
      const pop = el.querySelector('.pop');
      pop.style.animation = 'none';
      void pop.offsetWidth;
      pop.style.animation = '';
    }
    el._pending = n.pending;
  }
  for (const [id, el] of nodeEls) {
    if (live.has(id)) continue;
    nodeEls.delete(id);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 260);
  }
  drawInk();
  updateChrome();
  padSyncSoon();
}

/** つなぐ線: ほかのノードを避ける側にふくらませ、ラベルは空いている所に置く */
function linkGeom(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const others = state.nodes.filter((n) => n !== a && n !== b);
  // ノード本体と、その下の名前ラベルの両方を避ける
  const clear = (p, list) => list.reduce((m, n) => {
    const r = SIZE[n.kind] / 2;
    return Math.min(m, dist(p, n) - r, Math.hypot((p.x - n.x) * 0.6, p.y - (n.y + r + 14)) - 14);
  }, 999);
  const at = (c, t) => ({
    x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
    y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
  });
  let best = null;
  for (const bend of [0.12, -0.12, 0.3, -0.3, 0.5, -0.5]) {
    const off = clamp(len * bend, -150, 150);
    const c = { x: (a.x + b.x) / 2 - (dy / len) * off, y: (a.y + b.y) / 2 + (dx / len) * off };
    const score = Math.min(...[0.3, 0.5, 0.7].map((t) => clear(at(c, t), others))) - Math.abs(off) * 0.15;
    if (!best || score > best.score) best = { c, score };
    if (score > 24) break;
  }
  const { c } = best;
  let m = at(c, 0.5), mScore = -Infinity;
  for (const t of [0.5, 0.4, 0.6, 0.32, 0.68]) {
    const p = at(c, t);
    const sc = clear(p, state.nodes);
    if (sc > mScore) { m = p; mScore = sc; }
    if (sc > 30) break;
  }
  return { d: `M${a.x} ${a.y}Q${c.x} ${c.y} ${b.x} ${b.y}`, mx: m.x, my: m.y };
}

function drawInk() {
  let svg = '';
  for (const g of state.groups) {
    const c = byId(g.child);
    const ms = g.members.map(byId).filter(Boolean);
    if (!c || !ms.length) continue;
    const hull = convexHull(ms.concat(c));
    const col = `hsl(${c.hue} 88% 80%)`;
    svg += `<path class="hull" d="M${hull.map((p) => `${p.x} ${p.y}`).join('L')}Z" fill="${col}" stroke="${col}" stroke-width="124"/>`;
    for (const m of ms) svg += `<path class="fuse-line" d="M${m.x} ${m.y}L${c.x} ${c.y}" stroke="hsl(${c.hue} 60% 52%)"/>`;
  }
  for (const n of state.nodes) {
    const p = n.parent && byId(n.parent);
    if (p) svg += `<path class="branch" d="M${p.x} ${p.y}L${n.x} ${n.y}" stroke="hsl(${n.hue} 55% 48%)"/>`;
  }
  const liveLabels = new Set();
  for (const l of state.links) {
    const a = byId(l.a), b = byId(l.b);
    if (!a || !b) continue;
    const geo = linkGeom(a, b);
    svg += `<path class="link${l.pending ? ' pending' : ''}" d="${geo.d}"/>`;
    liveLabels.add(l.id);
    let el = labelEls.get(l.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'link-label';
      labelsEl.appendChild(el);
      labelEls.set(l.id, el);
    }
    el.classList.toggle('pending', !!l.pending);
    el.textContent = l.pending ? '・・・' : l.label;
    el.style.left = `${geo.mx}px`;
    el.style.top = `${geo.my}px`;
  }
  for (const [id, el] of labelEls) if (!liveLabels.has(id)) { el.remove(); labelEls.delete(id); }
  ink.innerHTML = svg;
}

function updateChrome() {
  const filled = state.nodes.filter((n) => !n.pending).length;
  $('#empty').classList.toggle('gone', state.nodes.length > 0);
  $('#undo-btn').disabled = padClient ? !padClient.canUndo : history.length === 0;
  $('#reset-btn').disabled = state.nodes.length === 0;
  const go = $('#go-btn');
  go.disabled = filled < 2;
  const rich = filled >= 5 || state.groups.length > 0 || state.links.length > 0;
  if (rich && !flags.nudged && !flags.crystallized) { flags.nudged = true; go.classList.add('nudge'); }
  let hint = '';
  if (!state.nodes.length) hint = '';
  else if (!flags.deepened) hint = '気になるものをタップすると、もっと具体的に';
  else if (!flags.related) hint = 'ぐるっと囲む・線でつなぐ で組み合わせてみよう';
  else if (!flags.pressed) hint = '長押しで、混ぜる・ひとこと指示・消す もできます';
  else if (!flags.crystallized) hint = '「キッカケにする」で、AIへの最初のひとことに';
  $('#hint').textContent = hint;
  $('#theme').hidden = !state.theme;
  $('#theme-text').textContent = state.theme;
  // テーマを書く入口: 何もない画面ではまんなかに大きく、言葉が出たあとは上の帯（テーマが出る場所）に小さく残す
  const ts = $('#theme-start');
  const mini = state.nodes.length > 0;
  ts.hidden = !!state.theme || !!menu;
  ts.classList.toggle('mini', mini);
  $('#theme-start-text').textContent = mini ? '考えたいことを書く' : '考えたいことを、ひとこと書いて始める';
}

// ---------- persistence / history ----------
let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
function save() {
  if (padClient) return; // スマホ側は、親の画面の内容を映しているだけ
  try {
    const nodes = state.nodes.filter((n) => !n.pending);
    const ids = new Set(nodes.map((n) => n.id));
    localStorage.setItem(STORE.scene, JSON.stringify({
      nodes,
      links: state.links.filter((l) => !l.pending && ids.has(l.a) && ids.has(l.b)),
      groups: state.groups.filter((g) => ids.has(g.child)),
      theme: state.theme,
      view, flags,
    }));
  } catch {}
  syncCanvasSoon();
}
// 自分のAIをつないでいるとき: いまのキャンバスをAIが読めるように預ける
let syncTimer = 0;
function syncCanvasSoon() {
  if (brain.mode !== 'remote') return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => brain.syncCanvas({ text: summarize().text, theme: state.theme, count: names().length }), 400);
}
function load() {
  if (padClient) return;
  try {
    const s = JSON.parse(localStorage.getItem(STORE.scene) || 'null');
    if (!s) return;
    state.nodes = s.nodes || [];
    state.links = s.links || [];
    state.groups = s.groups || [];
    state.theme = s.theme || '';
    Object.assign(view, s.view || {});
    Object.assign(flags, s.flags || {});
  } catch {}
}

/** withView: 画面の位置と大きさも覚えておく（「まっさら」のように、画面ごと動かす操作の前） */
function pushHistory(withView = false) {
  history.push(JSON.stringify(withView ? { ...state, view: { ...view } } : state));
  if (history.length > 60) history.shift();
}

function undo() {
  const snap = history.pop();
  if (!snap) return;
  const s = JSON.parse(snap);
  // スナップショット時点で生成中だったものは、いまの内容を引き継ぐ
  s.nodes = s.nodes.map((n) => {
    if (!n.pending) return n;
    const cur = byId(n.id);
    return cur ? { ...cur, x: n.x, y: n.y } : null;
  }).filter(Boolean);
  const ids = new Set(s.nodes.map((n) => n.id));
  s.links = s.links.map((l) => (l.pending ? state.links.find((c) => c.id === l.id) : l)).filter((l) => l && ids.has(l.a) && ids.has(l.b));
  s.groups = s.groups.filter((g) => ids.has(g.child));
  s.theme = s.theme || '';
  const was = s.view; // 「まっさら」の前の、画面の位置と大きさ
  delete s.view;
  Object.assign(state, s);
  if (was && finite(was.tx, was.ty, was.s)) { Object.assign(view, was); applyView(true); }
  render();
  if (state.nodes.length && !state.nodes.some(onScreen)) fitView(); // 戻った言葉が1つも画面にないなら全体を映す
  save();
}

// ---------- actions ----------
function showMood(mood, at) {
  const el = $('#mood');
  el.textContent = mood.chips.join(' × ');
  el.style.left = `${clamp(at.x, 70, innerWidth - 70)}px`;
  el.style.top = `${Math.max(at.y, 110)}px`;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

/** 生成中のノードに、届いた順で中身を入れていく */
function filler(ids) {
  let i = 0;
  return (item) => {
    while (i < ids.length) {
      const n = byId(ids[i++]);
      if (n && n.pending) {
        Object.assign(n, { emoji: item.emoji, name: item.name, pending: false });
        if (item.desc) n.desc = item.desc;
        render();
        saveSoon();
        return;
      }
    }
  };
}

function settle(ids) {
  const stuck = new Set(ids.filter((id) => byId(id)?.pending));
  if (stuck.size) state.nodes = state.nodes.filter((n) => !stuck.has(n.id));
  render();
  save();
}

/** reveal: 出た言葉がボタンの下や画面のはしに隠れるとき、画面をそっと動かす（スマホからの操作では、大きな画面は動かさない） */
function spawn(worldPts, mood, chipAt, reveal = true) {
  pushHistory();
  const ids = worldPts.map((p) => {
    const q = freeSpot(p);
    const n = { id: newId('n'), x: q.x, y: q.y, kind: 'seed', hue: (mood.hue + Math.round(Math.random() * 24 - 12) + 360) % 360, pending: true, emoji: '', name: '' };
    state.nodes.push(n);
    return n.id;
  });
  render();
  const chipW = toWorld(chipAt); // 画面が動いても、なぞった場所に気分の札を出す
  if (reveal) ensureVisible(ids); else noticeOffscreen(ids);
  showMood(mood, toScreen(chipW));
  brain.spawn({ mood: mood.words, flavor: mood.flavor || '', domain: pickDomain(mood), domains: mood.domains, avoid: names(), n: ids.length, theme: state.theme }, filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => { settle(ids); if (reveal) revealNamed(ids); });
}

/** ノードのまわりの空いている側に、生成中の子を n 個置く */
function sprout(node, n, kind = 'child') {
  const par = node.parent && byId(node.parent);
  const base = openAngle(node, par ? Math.atan2(node.y - par.y, node.x - par.x) : null);
  const offs = n === 1 ? [0] : n === 2 ? [-0.5, 0.5] : n === 3 ? [-0.86, 0, 0.86] : [-1.2, -0.4, 0.4, 1.2];
  return offs.map((off, i) => {
    const a = base + off;
    const r = n === 3 ? (i === 1 ? 154 : 140) : n === 4 ? 152 : 132;
    const q = freeSpot({ x: node.x + Math.cos(a) * r, y: node.y + Math.sin(a) * r });
    const c = { id: newId('n'), x: q.x, y: q.y, kind, parent: node.id, hue: (node.hue + Math.round((i - (n - 1) / 2) * 14) + 360) % 360, pending: true, emoji: '', name: '' };
    state.nodes.push(c);
    return c.id;
  });
}

/** 子を n 個生やして、run が返す中身を届いた順に入れる */
function grow(node, n, run) {
  const ids = sprout(node, n);
  busy.add(node.id);
  render();
  const reveal = !remoteAct; // スマホからの操作では、大きな画面を動かさない（なぞったときと同じ）
  if (reveal) ensureVisible(ids); else noticeOffscreen(ids);
  run(filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => { busy.delete(node.id); settle(ids); if (reveal) revealNamed(ids); });
}

/** 親をさかのぼった言葉（指示のノードは飛ばす） */
function lineageOf(node) {
  const out = [];
  for (let p = node.parent && byId(node.parent), k = 0; p && k < 4; p = p.parent && byId(p.parent), k++) if (p.kind !== 'note') out.unshift(p.name);
  return out.slice(-3);
}

/** その言葉にたどり着くまでに書いた、ひとこと指示（近い順に2つまで。テーマは別に渡す） */
function asksOf(node) {
  const out = [];
  for (let p = node.parent && byId(node.parent), k = 0; p && k < 8; p = p.parent && byId(p.parent), k++) if (p.kind === 'note' && p.name !== state.theme) out.push(p.name);
  return out.slice(0, 2);
}

/** まわりの言葉: 線・囲みでつながるもの → 近くにあるもの → 親 → 子 の順に最大5つ */
function around(target, selfId = null) {
  const out = [];
  const push = (n) => { if (n && !n.pending && n.id !== selfId && n.kind !== 'note' && !out.includes(n)) out.push(n); };
  const self = selfId && byId(selfId);
  const kids = self ? state.nodes.filter((n) => n.parent === selfId) : [];
  if (self) {
    for (const l of state.links) { if (l.a === selfId) push(byId(l.b)); if (l.b === selfId) push(byId(l.a)); }
    for (const g of state.groups) {
      if (g.child === selfId) g.members.map(byId).forEach(push);
      else if (g.members.includes(selfId)) { push(byId(g.child)); g.members.map(byId).forEach(push); }
    }
  }
  state.nodes.filter((n) => dist(n, target) < 330 && !kids.includes(n)).sort((a, b) => dist(a, target) - dist(b, target)).forEach(push);
  if (self) { push(self.parent && byId(self.parent)); kids.forEach(push); }
  return out.slice(0, 5);
}

/** 指示のノードから、生成に渡す内容をつくる（指示が重なっていればまとめる） */
function noteContext(note) {
  const texts = [note.name];
  let owner = note.parent && byId(note.parent);
  while (owner && owner.kind === 'note') { texts.unshift(owner.name); owner = owner.parent && byId(owner.parent); }
  return {
    text: texts.join('、'),
    focus: owner ? owner.name : null,
    lineage: owner ? lineageOf(owner) : [],
    around: around(owner || note, owner?.id).map((n) => n.name),
    avoid: names(),
    theme: state.theme,
  };
}

function deepen(node) {
  if (busy.has(node.id)) return;
  pushHistory();
  flags.deepened = true;
  // 指示のノードをタップ → 同じ指示でもっと出す
  if (node.kind === 'note') return grow(node, 3, (fill) => brain.guide({ ...noteContext(node), n: 3 }, fill));
  grow(node, 3, (fill) => brain.deepen({ name: node.name, lineage: lineageOf(node), avoid: names(), n: 3, theme: state.theme, asks: asksOf(node) }, fill));
}

/** 長押し →「まわりと混ぜて深める」 */
function deepenAround(node) {
  if (busy.has(node.id)) return;
  const near = around(node, node.id);
  if (!near.length) return;
  pushHistory();
  flags.deepened = true;
  grow(node, 3, (fill) => brain.around({ name: node.name, around: near.map((n) => n.name), lineage: lineageOf(node), avoid: names(), n: 3, theme: state.theme, asks: asksOf(node) }, fill));
}

/** 長押し →「作り直す」: 中身だけ入れかえる。囲んで生まれたアイデアは、同じ材料で別の案にする
 *  sameStep: 前の操作（材料の言葉を消した）の続きとして作り直す。「もどす」1回で、消す前に戻るようにする */
function remake(node, sameStep = false) {
  if (busy.has(node.id)) return;
  if (!sameStep) pushHistory();
  const id = node.id;
  const before = { emoji: node.emoji, name: node.name, desc: node.desc };
  const group = state.groups.find((g) => g.child === id);
  const members = group ? group.members.map(byId).filter(Boolean) : [];
  const near = around(node, id).map((n) => n.name);
  const avoid = names();
  const reveal = !remoteAct;
  node.pending = true;
  busy.add(id);
  render();
  const job = members.length >= 2
    ? brain.fuse({ members: members.map((m) => ({ name: m.name, emoji: m.emoji })), theme: state.theme })
    : brain.remake({ name: before.name, around: near, avoid, theme: state.theme });
  job.then((item) => item || before, (e) => { console.warn(e); return before; }).then((item) => {
    busy.delete(id);
    const cur = byId(id);
    if (cur?.pending) Object.assign(cur, { emoji: item.emoji, name: item.name, desc: item.desc, pending: false });
    render();
    save();
    if (reveal) revealNamed([id]); // 名前や説明が長くなって、画面のはしで切れることがある
  });
}

/** 長押し → 何もない所にひとこと: 指示のノードを置き、そのまわりに出す。書いたことはテーマになる */
function guideAt(wp, text) {
  pushHistory();
  const near = around(wp).map((n) => n.name);
  const q = freeSpot(wp);
  const note = { id: newId('n'), x: q.x, y: q.y, kind: 'note', hue: Math.floor(Math.random() * 360), emoji: '💬', name: text };
  state.nodes.push(note);
  state.theme = text;
  grow(note, 4, (fill) => brain.guide({ text, around: near, avoid: names(), n: 4 }, fill));
  // AIなしは文の意味までは読めない。手がかりの言葉がなかったときは、だまって関係のない言葉を出さずに知らせる
  if (brain.mode === 'seed' && !themeReadable(text)) tell('AIなしでは、この文から話題を選べませんでした。「旅」「料理」のような言葉を入れるか、AIありにすると、文のとおりに出ます', 6000);
}

/** 長押し → 言葉にひとこと: 指示のノードを子として置き、その先に出す */
function guideNode(node, text) {
  pushHistory();
  flags.deepened = true;
  const note = byId(sprout(node, 1, 'note')[0]);
  Object.assign(note, { pending: false, emoji: '💬', name: text, hue: node.hue });
  grow(note, 3, (fill) => brain.guide({ ...noteContext(note), n: 3 }, fill));
}

/** 長押し → 何もない所で「まわりの言葉からここに出す」 */
function spawnFromAround(wp) {
  const near = around(wp);
  if (!near.length) return;
  pushHistory();
  const a0 = Math.random() * Math.PI * 2;
  const ids = [0, 1, 2].map((i) => {
    const q = freeSpot({ x: wp.x + Math.cos(a0 + i * 2.094) * 72, y: wp.y + Math.sin(a0 + i * 2.094) * 72 });
    const n = { id: newId('n'), x: q.x, y: q.y, kind: 'seed', hue: (near[0].hue + i * 16) % 360, pending: true, emoji: '', name: '' };
    state.nodes.push(n);
    return n.id;
  });
  render();
  const reveal = !remoteAct;
  if (reveal) ensureVisible(ids); else noticeOffscreen(ids);
  brain.guide({ text: '', around: near.map((n) => n.name), avoid: names(), n: ids.length, theme: state.theme }, filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => { settle(ids); if (reveal) revealNamed(ids); });
}

function fuse(members) {
  members = members.slice(0, 6);
  pushHistory();
  flags.related = true;
  const cx = members.reduce((s, m) => s + m.x, 0) / members.length;
  const cy = members.reduce((s, m) => s + m.y, 0) / members.length;
  const hx = members.reduce((s, m) => s + Math.cos(m.hue * Math.PI / 180), 0);
  const hy = members.reduce((s, m) => s + Math.sin(m.hue * Math.PI / 180), 0);
  const hue = Math.round((Math.atan2(hy, hx) * 180 / Math.PI + 360) % 360);
  // アイデアの名前と説明は丸の下に広く出る。もとの言葉にかぶさらない所に置く
  const q = freeBoxSpot({ x: cx, y: cy }, { kind: 'fusion', pending: true, name: '' });
  const n = { id: newId('n'), x: q.x, y: q.y, kind: 'fusion', hue, pending: true, emoji: '', name: '' };
  state.nodes.push(n);
  const made = members.map((m) => m.id).join();
  state.groups.push({ id: newId('g'), members: members.map((m) => m.id), child: n.id });
  render();
  const reveal = !remoteAct;
  if (reveal) ensureVisible([n.id]); else noticeOffscreen([n.id]);
  brain.fuse({ members: members.map((m) => ({ name: m.name, emoji: m.emoji })), theme: state.theme })
    .then((item) => filler([n.id])(item))
    .catch((e) => console.warn(e))
    .finally(() => {
      settle([n.id]);
      if (reveal) revealNamed([n.id]); // 名前と説明が入ったあとで、全部が見える所まで寄せる
      // 名前を考えている間に材料の言葉が消されていたら、残った材料で作り直す
      const g = state.groups.find((x) => x.child === n.id), cur = byId(n.id);
      if (g && cur && g.members.length >= 2 && g.members.join() !== made) remake(cur, true);
    });
}

/** 「3つ」「12個」: 10から先は「つ」で数えない */
const countOf = (n) => (n < 10 ? `${n}つ` : `${n}個`);

/** 消すときに一緒に消えるもの: その言葉の先（子・孫）と、材料が1つになってしまう囲みのアイデア */
function removalSet(node) {
  const gone = new Set([node.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of state.nodes) if (!gone.has(n.id) && n.parent && gone.has(n.parent)) { gone.add(n.id); grew = true; }
    for (const g of state.groups) {
      if (gone.has(g.child) || !g.members.some((m) => gone.has(m))) continue;
      if (g.members.filter((m) => !gone.has(m)).length < 2) { gone.add(g.child); grew = true; }
    }
  }
  return gone;
}

/** 長押し →「消す」: その言葉と、その先を消す（「もどす」で戻せる） */
function removeNode(node) {
  const gone = removalSet(node);
  pushHistory();
  // 材料が減っても2つ以上残る囲み: アイデアは残し、残った材料で作り直す（消した言葉が名前や説明に残らないように）
  const shrunk = state.groups.filter((g) => !gone.has(g.child) && g.members.some((m) => gone.has(m))).map((g) => g.child);
  const themeGone = !!state.theme && state.nodes.some((n) => gone.has(n.id) && n.kind === 'note' && !n.parent && n.name === state.theme);
  state.nodes = state.nodes.filter((n) => !gone.has(n.id));
  state.links = state.links.filter((l) => !gone.has(l.a) && !gone.has(l.b));
  state.groups = state.groups.filter((g) => !gone.has(g.child)).map((g) => ({ ...g, members: g.members.filter((m) => !gone.has(m)) }));
  if (themeGone) state.theme = ''; // テーマを書いたひとことを消したら、テーマも外す
  for (const id of gone) busy.delete(id);
  render();
  save();
  const remade = shrunk.map(byId).filter((n) => n && !busy.has(n.id) && !n.pending); // 名前を考えている途中のアイデアは、fuse() が終わったときに作り直す
  for (const n of remade) remake(n, true);
  const label = [...node.name].length > 12 ? `${[...node.name].slice(0, 12).join('')}…` : node.name;
  const more = gone.size - 1;
  tell(`「${label}」${more ? `と、その先の${countOf(more)}` : ''}を消しました${themeGone ? '。テーマも外しました' : ''}${remade.length ? '。囲んだアイデアは、残った言葉で作り直します' : ''}（「もどす」で元に戻せます）`, remade.length ? 5200 : 4200);
}

function connect(list) {
  pushHistory();
  flags.related = true;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    if (a.id === b.id) continue;
    let link = state.links.find((l) => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id));
    if (link) link.pending = true;
    else { link = { id: newId('l'), a: a.id, b: b.id, label: '', pending: true }; state.links.push(link); }
    const id = link.id;
    brain.relate({ a: a.name, b: b.name })
      .then((label) => { const l = state.links.find((x) => x.id === id); if (l) { l.label = label; l.pending = false; } })
      .catch(() => { state.links = state.links.filter((x) => x.id !== id); })
      .finally(() => { render(); save(); });
  }
  render();
}

function moveNode(node, wp) {
  pushHistory();
  node.x = wp.x; node.y = wp.y;
  render();
  save();
}

function reset() {
  if (!state.nodes.length) return;
  pushHistory(true);
  state.nodes = []; state.links = []; state.groups = []; state.theme = '';
  view.tx = 0; view.ty = 0; view.s = 1;
  $('#fit-btn').classList.remove('peek');
  applyView(true);
  render();
  save();
  tell('まっさらにしました（「もどす」で元に戻せます）');
}

// ---------- gestures ----------
const pointers = new Map();
let gesture = null;
let pinch = null;
let blocked = false;

const NS = 'http://www.w3.org/2000/svg';
function clearTrail() { trail.replaceChildren(); }
function fadeTrail() {
  const p = trail.querySelector('.stroke:not(.remote)');
  if (!p) return clearTrail();
  p.classList.add('fade');
  setTimeout(() => { if (p.isConnected) p.remove(); }, 650);
}
function drawStroke(pts, hue) {
  let p = trail.querySelector('.stroke:not(.fade):not(.remote)');
  if (!p) { p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'stroke'); trail.appendChild(p); }
  p.setAttribute('d', 'M' + pts.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L'));
  p.setAttribute('stroke', `hsl(${hue} 85% 62%)`);
}
function drawBand(from, to) {
  trail.innerHTML = `<path class="band" d="M${from.x} ${from.y}L${to.x} ${to.y}"/><circle class="band-dot" cx="${to.x}" cy="${to.y}" r="7"/>`;
}
function setTarget(node) {
  for (const el of nodesEl.querySelectorAll('.target')) el.classList.remove('target');
  if (node) nodeEls.get(node.id)?.classList.add('target');
}

// 長押し: 動かさずに押し続けると、その場所のメニューを開く
const HOLD_MS = 480;
const pressEl = $('#press');
function startHold(g) {
  pressEl.style.left = `${g.pts[0].x}px`;
  pressEl.style.top = `${g.pts[0].y}px`;
  pressEl.classList.add('on');
  g.hold = setTimeout(() => {
    g.hold = 0;
    pressEl.classList.remove('on');
    if (gesture !== g || g.moved || pointers.size !== 1) return;
    g.dead = true;
    clearTrail();
    if (g.node) nodeEls.get(g.node.id)?.classList.remove('lifted');
    try { navigator.vibrate?.(12); } catch {}
    openMenu(g.node, g.pts[0]);
  }, HOLD_MS);
}
function cancelHold(g) {
  pressEl.classList.remove('on');
  if (g?.hold) { clearTimeout(g.hold); g.hold = 0; }
}

function isClosed(pts) {
  const len = pathLength(pts);
  return len > 140 && dist(pts[0], pts.at(-1)) < Math.max(48, len * 0.22);
}

// 2本指: そろえて動かすと移動、指の間隔を変えると拡大・縮小。
// 指ごとのイベントは1つずつ届くので、両方の位置がそろう次の描画でまとめて反映する
let pinchTick = 0, pinchTimer = 0;
function schedulePinch() {
  if (pinchTick) return;
  pinchTick = requestAnimationFrame(applyPinch);
  pinchTimer = setTimeout(applyPinch, 60); // 画面が隠れていて描画が止まっているとき用
}
function applyPinch() {
  cancelAnimationFrame(pinchTick); clearTimeout(pinchTimer);
  pinchTick = 0;
  const [p1, p2] = [...pointers.values()];
  if (!pinch || !p2) return;
  const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  // 移動だけのつもりで大きさがぶれないよう、間隔の少しの差は無視する
  const ratio = dist(p1, p2) / pinch.d0;
  if (!pinch.zoom && Math.abs(ratio - 1) > 0.12) { pinch.zoom = true; pinch.d0 *= ratio; }
  if (pinch.zoom) view.s = clamp(pinch.s0 * (dist(p1, p2) / pinch.d0), 0.3, 2.5);
  view.tx = m.x - pinch.w.x * view.s;
  view.ty = m.y - pinch.w.y * view.s;
  applyView();
}

stage.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  try { stage.setPointerCapture(e.pointerId); } catch {}
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  stage.classList.remove('glide');
  if (pointers.size === 2) {
    if (gesture?.node) nodeEls.get(gesture.node.id)?.classList.remove('lifted');
    cancelHold(gesture);
    gesture = null; setTarget(null); clearTrail();
    const [p1, p2] = [...pointers.values()];
    const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    pinch = { d0: dist(p1, p2) || 1, s0: view.s, w: toWorld(m), zoom: false };
    return;
  }
  if (pointers.size > 2 || blocked) return;
  const p = { x: e.clientX, y: e.clientY, t: performance.now() };
  const node = nodeAt(toWorld(p));
  gesture = { id: e.pointerId, pts: [p], node: node && !node.pending ? node : null, dead: !!(node && node.pending), moved: false };
  if (gesture.node) nodeEls.get(node.id)?.classList.add('lifted');
  if (!gesture.dead) startHold(gesture);
});

stage.addEventListener('pointermove', (e) => {
  const pt = pointers.get(e.pointerId);
  if (!pt) return;
  pt.x = e.clientX; pt.y = e.clientY;
  if (pinch) { schedulePinch(); return; }
  const g = gesture;
  if (!g || g.id !== e.pointerId || g.dead) return;
  const p = { x: e.clientX, y: e.clientY, t: performance.now() };
  if (dist(p, g.pts.at(-1)) < 2) return;
  g.pts.push(p);
  if (!g.moved && dist(p, g.pts[0]) > 9) { g.moved = true; cancelHold(g); }
  if (!g.moved) return;
  if (g.node) {
    drawBand(toScreen(g.node), p);
    const t = nodeAt(toWorld(p), g.node.id);
    setTarget(t && !t.pending ? t : null);
  } else {
    const a = g.pts[0];
    const hue = isClosed(g.pts) ? 335 : moodFromStroke({ kind: 'swipe', dx: p.x - a.x, dy: p.y - a.y, len: 1, dur: 1 }).hue;
    drawStroke(g.pts, hue);
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pinch) {
    if (pointers.size < 2) { cancelAnimationFrame(pinchTick); clearTimeout(pinchTimer); pinchTick = 0; pinch = null; blocked = pointers.size > 0; saveSoon(); }
    return;
  }
  if (blocked) { if (pointers.size === 0) blocked = false; return; }
  const g = gesture;
  if (!g || g.id !== e.pointerId) return;
  gesture = null;
  cancelHold(g);
  if (g.node) nodeEls.get(g.node.id)?.classList.remove('lifted');
  setTarget(null);
  if (e.type === 'pointercancel' || g.dead) { clearTrail(); return; }
  finishGesture(g);
}
stage.addEventListener('pointerup', endPointer);
stage.addEventListener('pointercancel', endPointer);

function finishGesture(g) {
  if (padClient) return sendGesture(g); // スマホ: なぞった跡をそのまま親の画面へ送る
  // g.view: その操作をした画面の見え方（スマホからの操作は、スマホ側の位置・拡大率で読み解く）
  const v = g.view || view;
  const toW = (p) => ({ x: (p.x - v.tx) / v.s, y: (p.y - v.ty) / v.s });
  const local = !g.remote;
  const here = (p) => (local ? p : toScreen(toW(p))); // この画面での位置（ムードの表示用）
  const a = g.pts[0], b = g.pts.at(-1);
  const dur = b.t - a.t;

  if (!g.moved) {
    if (local) clearTrail();
    if (local && performance.now() - a.t > 700) return; // 長押しはメニューが受け持つ
    if (g.node) deepen(g.node);
    else spawn([toW(a)], moodFromStroke({ kind: 'tap' }), here(a), local);
    return;
  }

  if (g.node) { // ノードから引っぱった
    if (local) clearTrail();
    const wp = toW(b);
    const target = nodeAt(wp, g.node.id);
    if (target && !target.pending) connect([g.node, target]);
    else if (!target) moveNode(g.node, wp);
    return;
  }

  const wpts = g.pts.map(toW);
  const len = pathLength(g.pts);
  if (local) fadeTrail();

  if (isClosed(g.pts)) { // 囲んだ
    const all = state.nodes.filter((n) => !n.pending && pointInPoly(n, wpts));
    // ひとこと（💬 テーマや指示）は、言葉ではなく頼みごと。ほかに言葉が2つ以上あれば、組み合わせには入れない
    const words = all.filter((n) => n.kind !== 'note');
    const inside = words.length >= 2 ? words : all;
    if (inside.length >= 2) return fuse(inside);
    if (inside.length === 1) return deepen(inside[0]);
    const cx = wpts.reduce((s, p) => s + p.x, 0) / wpts.length;
    const cy = wpts.reduce((s, p) => s + p.y, 0) / wpts.length;
    const r = Math.max(60, (len / v.s) / (2 * Math.PI) * 0.55);
    const a0 = Math.random() * Math.PI * 2;
    const pts = [0, 1, 2].map((i) => ({ x: cx + Math.cos(a0 + i * 2.094) * r, y: cy + Math.sin(a0 + i * 2.094) * r }));
    return spawn(pts, moodFromStroke({ kind: 'circle' }), toScreen({ x: cx, y: cy }), local);
  }

  const hits = nodesAlong(wpts);
  if (hits.length >= 2) return connect(hits); // 線でつないだ

  // なぞった → 連想が生まれる
  const n = len < 150 ? 2 : len > 560 ? 4 : 3;
  const fr = n === 2 ? [0.2, 0.85] : n === 3 ? [0.14, 0.52, 0.9] : [0.1, 0.37, 0.64, 0.92];
  const mood = moodFromStroke({ kind: 'swipe', dx: b.x - a.x, dy: b.y - a.y, len, dur });
  spawn(fr.map((f) => pointAlong(wpts, f)), mood, here(b), local);
}

stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  // マウスのホイールは1目盛りが大きい（100ほど）ので、1回で変わる量をおさえる。トラックパッドのつまむ操作は小さな値が続けて届く
  if (e.ctrlKey || e.metaKey) zoomAt({ x: e.clientX, y: e.clientY }, Math.exp(-clamp(e.deltaY, -25, 25) * 0.01));
  else { view.tx -= e.deltaX; view.ty -= e.deltaY; applyView(); saveSoon(); }
}, { passive: false });
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault());
// 右クリック（マウス）でも同じメニューを開く
stage.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (menu) return;
  if (gesture) { cancelHold(gesture); gesture.dead = true; clearTrail(); if (gesture.node) nodeEls.get(gesture.node.id)?.classList.remove('lifted'); }
  const sp = { x: e.clientX, y: e.clientY };
  const node = nodeAt(toWorld(sp));
  openMenu(node && !node.pending ? node : null, sp);
});

// ---------- 長押しメニュー ----------
const menuEl = $('#menu');
const menuBox = menuEl.querySelector('.menu');
let menu = null; // { id: 対象ノード（何もない所なら null）, wp: 押した場所, openedAt }

/** viaButton: 「ひとこと書いて始める」のボタンから開いた（長押しを覚えたことにはしない。すぐ書けるよう入力欄に移る） */
function openMenu(node, sp, viaButton = false) {
  if (menu || (node && busy.has(node.id))) return;
  if (!viaButton) flags.pressed = true;
  const near = node ? around(node, node.id) : around(toWorld(sp));
  const isNote = node?.kind === 'note';
  const fusion = !!node && state.groups.some((g) => g.child === node.id);
  menu = { id: node?.id || null, wp: toWorld(sp), openedAt: performance.now() };
  $('#menu-title').textContent = node ? `${node.emoji} ${node.name}` : viaButton ? '考えたいこと' : 'ここに出す';
  const nearEl = $('#menu-near');
  nearEl.hidden = isNote || (!node && !near.length);
  nearEl.textContent = near.length ? `まわり：${near.map((n) => `${n.emoji}${n.name}`).join('・')}` : 'まわりに言葉がありません';
  $('#menu-around').hidden = !node || isNote;
  $('#menu-around').disabled = !near.length;
  $('#menu-remake').hidden = !node || isNote;
  $('#menu-remake').querySelector('b').textContent = fusion ? '別のアイデアに作り直す' : near.length ? 'まわりに合わせて作り直す' : '別の言葉に作り直す';
  $('#menu-here').hidden = !!node || !near.length;
  $('#menu-remove').hidden = !node;
  if (node) {
    const gone = removalSet(node);
    const more = gone.size - 1; // 一緒に消える、その先の言葉の数
    // 3つ以上を囲んだアイデアの材料を消すと、アイデアは残った材料で作り直される。押す前に分かるようにする
    const reshape = state.groups.some((g) => !gone.has(g.child) && g.members.some((m) => gone.has(m)));
    $('#menu-remove').querySelector('b').textContent = `${isNote ? 'このひとこと' : fusion ? 'このアイデア' : 'この言葉'}${more ? `と、その先の${countOf(more)}` : ''}を消す${reshape ? '（囲んだアイデアは作り直す）' : ''}`;
  }
  $('#menu-form-label').textContent = node ? 'ひとこと指示して深める' : viaButton ? 'ひとこと書くと、その話題の言葉が出ます' : 'ひとこと書いて、ここに出す';
  const input = $('#menu-text');
  input.value = '';
  // 例は1つずつ（2つ並べると、どの幅でも途中で切れる）。開くたびに入れかえる
  input.placeholder = `例: ${pick(viaButton ? ['文化祭の出し物', '週末の過ごし方'] : !node ? ['冬に楽しめること', '行ってみたい場所'] : isNote ? ['室内でできるもの', '雨の日でもできる'] : ['もっと安く', '子どもと行くなら'])}`;
  $('#menu-note').textContent = (node ? '' : '書いたことはテーマになり、なぞったときもその話題から出ます。')
    + ((padClient ? padClient.mode : brain.mode) !== 'seed' ? '' : 'AIなしのときは、文の中の言葉やジャンルを手がかりにします。');
  for (const n of near) nodeEls.get(n.id)?.classList.add('near');
  if (node) nodeEls.get(node.id)?.classList.add('picked');
  menuEl.hidden = false;
  menuBox.classList.remove('typing');
  // 押した場所の下（入らなければ上）に出す
  const p = node ? toScreen(node) : sp;
  const gap = node ? (SIZE[node.kind] / 2) * view.s + 36 : 22;
  const w = menuBox.offsetWidth, h = menuBox.offsetHeight;
  menuBox.style.left = `${clamp(p.x - w / 2, 8, innerWidth - w - 8)}px`;
  menuBox.style.top = `${p.y + gap + h < innerHeight - 12 ? p.y + gap : Math.max(60, p.y - gap - h)}px`;
  if (viaButton && coarse) menuBox.classList.add('typing'); // スマホではキーボードに隠れない位置で開く
  if (!coarse || viaButton) input.focus({ preventScroll: true });
  updateChrome();
  saveSoon();
}

function closeMenu() {
  if (!menu) return;
  for (const el of nodesEl.querySelectorAll('.near, .picked')) el.classList.remove('near', 'picked');
  menu = null;
  $('#menu-text').blur();
  menuEl.hidden = true;
  updateChrome();
}

menuEl.addEventListener('pointerdown', (e) => { if (e.target === menuEl && performance.now() - menu.openedAt > 300) closeMenu(); });
// スマホではキーボードに隠れないよう、入力中は上に寄せる
$('#menu-text').addEventListener('focus', () => { if (coarse) menuBox.classList.add('typing'); });
$('#menu-around').addEventListener('click', () => { const n = menu?.id && byId(menu.id); closeMenu(); if (!n) return; if (padClient) sendAct({ type: 'around', node: n.id }); else deepenAround(n); });
$('#menu-remake').addEventListener('click', () => { const n = menu?.id && byId(menu.id); closeMenu(); if (!n) return; if (padClient) sendAct({ type: 'remake', node: n.id }); else remake(n); });
$('#menu-here').addEventListener('click', () => { const m = menu; closeMenu(); if (!m) return; if (padClient) sendAct({ type: 'here', wp: m.wp }); else spawnFromAround(m.wp); });
$('#menu-remove').addEventListener('click', () => { const n = menu?.id && byId(menu.id); closeMenu(); if (!n) return; if (padClient) sendAct({ type: 'remove', node: n.id }); else removeNode(n); });
$('#menu-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = [...$('#menu-text').value.replace(/\s+/g, ' ').trim()].slice(0, 40).join('');
  if (!text || !menu) return;
  const m = menu, n = m.id && byId(m.id);
  closeMenu();
  if (padClient) sendAct({ type: 'guide', node: n ? n.id : null, wp: m.wp, text });
  else if (n) guideNode(n, text); else guideAt(m.wp, text);
});
// 「考えたいことを書く」のボタン: まんなかに、テーマを書く欄を開く（何もない所を長押ししたときと同じ欄）。言葉が出たあとも、テーマを書くまでは上の帯に残る
$('#theme-start').addEventListener('click', () => openMenu(null, { x: innerWidth / 2, y: innerHeight * 0.46 }, true));
$('#theme').addEventListener('click', () => {
  if (padClient) return sendAct({ type: 'themeOff' });
  clearTheme();
});
function clearTheme() {
  pushHistory();
  state.theme = '';
  render();
  save();
  tell('テーマを外しました（「もどす」で元に戻せます）');
}

// ---------- キッカケにする ----------
const SUMMARY_MAX = 40; // 依頼文に入れる言葉の数
function summarize() {
  const done = state.nodes.filter((n) => !n.pending);
  let ns = done;
  // 手をかけた言葉（囲んだ・つないだ・深めた・ひとこと）
  const touched = new Set();
  for (const g of state.groups) { touched.add(g.child); for (const m of g.members) touched.add(m); }
  for (const l of state.links) { touched.add(l.a); touched.add(l.b); }
  for (const n of done) { if (n.parent) touched.add(n.parent); if (n.kind === 'note') touched.add(n.id); }
  if (done.length > SUMMARY_MAX) {
    // 多いときは、手をかけた言葉と新しい言葉を残し、触っていない古い言葉から省く
    const rank = new Map(done.map((n, i) => [n.id, i + (touched.has(n.id) ? done.length : 0)]));
    const keep = new Set(done.slice().sort((a, b) => rank.get(b.id) - rank.get(a.id)).slice(0, SUMMARY_MAX).map((n) => n.id));
    ns = done.filter((n) => keep.has(n.id));
  }
  const has = new Set(ns.map((n) => n.id));
  const kids = (id) => ns.filter((n) => n.parent === id);
  // 深く掘った先の言葉ほど、その人が気になっているもの。段数では切らない（ひとことは段数に数えない）
  const tree = (n, depth = 0) => {
    const ks = depth < 6 ? kids(n.id) : [];
    return (n.kind === 'note' ? `💬${n.name}` : n.name) + (ks.length ? `（→ ${ks.map((k) => tree(k, n.kind === 'note' ? depth : depth + 1)).join('、')}）` : '');
  };
  const seeds = ns.filter((n) => n.kind !== 'fusion' && !(n.parent && has.has(n.parent))).map((n) => `・${tree(n)}`);
  const fusions = state.groups.map((g) => {
    const c = ns.find((n) => n.id === g.child);
    const ms = g.members.map((id) => ns.find((n) => n.id === id)).filter(Boolean);
    if (!c || !ms.length) return null;
    return `・${ms.map((m) => m.name).join(' × ')} → ${tree(c)}${c.desc ? `：${c.desc}` : ''}`;
  }).filter(Boolean);
  const links = state.links.filter((l) => !l.pending).map((l) => {
    const a = ns.find((n) => n.id === l.a), b = ns.find((n) => n.id === l.b);
    return a && b ? `・${relationText(a.name, b.name, l.label)}` : null;
  }).filter(Boolean);
  let text = state.theme ? `【テーマ】\n・${state.theme}\n\n` : '';
  if (seeds.length) text += `【いま頭に浮かんでいるイメージ】\n${seeds.join('\n')}\n`;
  if (fusions.length) text += `\n【組み合わせて生まれたアイデア】\n${fusions.join('\n')}\n`;
  if (links.length) text += `\n【つながり】\n${links.join('\n')}\n`;
  // 手をかけたもの（アイデア・つないだもの）を先頭に
  const linked = state.links.flatMap((l) => [l.a, l.b]);
  // テーマを書いたあとに出した言葉を、その前の言葉より先に（テーマが、いま考えたいこと）
  const themeAt = state.theme ? ns.findIndex((n) => n.kind === 'note' && !n.parent && n.name === state.theme) : -1;
  const old = (n) => themeAt >= 0 && ns.indexOf(n) < themeAt;
  // 自分でタップして深めた言葉を、出てきただけの言葉より先に
  const rank = (n) => (n.kind === 'fusion' ? 0 : linked.includes(n.id) ? 1 : touched.has(n.id) ? 2 : n.kind === 'child' ? 3 : 4) + (old(n) ? 5 : 0);
  const words = ns.filter((n) => n.kind !== 'note');
  const top = words.slice().sort((x, y) => rank(x) - rank(y)).map((n) => n.name);
  // 言葉につけた、ひとこと指示。何もない所に書いたひとこと（いまのテーマと、外した・書き直す前のテーマ）は入れない
  // （入れると、前のテーマが「〜という方向で考えています」として頼む文に残る）
  // テーマを書く前の言葉につけた指示も、前の話題のものなので入れない
  const asks = ns.filter((n) => n.kind === 'note' && n.parent && !old(n)).map((n) => n.name);
  const made = words.filter((n) => n.kind === 'fusion' && !(old(n) && words.some((w) => !old(w)))).map((n) => n.name);
  // 言葉 → 親の言葉。ひとこと（テーマ・指示）は飛ばして、それをつけた言葉までさかのぼる
  const parents = {};
  for (const n of ns) {
    if (n.kind === 'note') continue;
    let p = n.parent && ns.find((x) => x.id === n.parent);
    for (let i = 0; p && p.kind === 'note' && i < 8; i++) p = p.parent && ns.find((x) => x.id === p.parent);
    if (p) parents[n.name] = p.name;
  }
  return { text: text.trim(), names: top, fusions: made, parents, asks, touched: words.filter((n) => touched.has(n.id)).map((n) => n.name) };
}

const promptTail = (text) => `\n\n${text}\n\nこのイメージをヒントに、最初の一歩を一緒に考えてください。\nまず、私の好みや状況を知るための質問を2〜3個してください。`;
let crystalRun = 0;
let crystalVariant = 0; // 「別の案にする」を押した回数
// 最後にできた依頼文（書きかえたあとの中身）。キャンバスが変わるまでは、カードを開き直しても同じ文を出す
let lastCrystal = null; // { sig, title, prompt }
let crystalSig = ''; // いま作っている文が、どのキャンバスのものか
const crystalSigOf = (text) => `${padClient ? padClient.mode : brain.mode}|${text}`;
function keepCrystal() {
  lastCrystal = { sig: crystalSig, title: $('#result-title').textContent, prompt: $('#result-prompt').value, edited: false };
}
async function crystallize(again = false) {
  const { text, names: top, fusions: made, parents, asks, touched } = summarize();
  if (top.length < 2) return;
  resetAgain();
  const title = $('#result-title');
  const box = $('#result-prompt');
  if (!again && lastCrystal?.sig === crystalSigOf(text)) {
    // キャンバスはそのまま → さっきの文（書きかえた分もふくめて）をそのまま出す。作り直すのは「別の案にする」
    crystalRun++;
    title.classList.remove('thinking');
    title.textContent = lastCrystal.title;
    box.value = lastCrystal.prompt;
    syncLinks();
    openOverlay('#result');
    return;
  }
  const run = ++crystalRun;
  crystalVariant = again ? crystalVariant + 1 : 0;
  crystalSig = crystalSigOf(text);
  lastCrystal = null;
  flags.crystallized = true;
  $('#go-btn').classList.remove('nudge');
  title.textContent = 'まとめています…';
  title.classList.add('thinking');
  const tail = promptTail(text);
  box.value = `…${tail}`;
  syncLinks();
  openOverlay('#result');
  updateChrome();
  if (padClient) return sendAct({ type: 'crystallize', variant: crystalVariant }); // スマホ: まとめるのは親の画面。できたら返事が届く
  const res = await brain.crystallize({ summary: text, names: top, fusions: made, parents, asks, theme: state.theme, variant: crystalVariant, touched });
  if (run !== crystalRun) return;
  title.classList.remove('thinking');
  title.textContent = res.title;
  box.value = `${res.wish}${tail}`;
  keepCrystal();
  syncLinks();
  save();
}

/** 言葉の一覧: AIへの頼みごとを抜いた、キャンバスの中身だけ。チャットやメモにそのまま貼れる箇条書き */
function outline() {
  const ns = state.nodes.filter((n) => !n.pending);
  const has = new Set(ns.map((n) => n.id));
  const made = new Set(state.groups.map((g) => g.child));
  const label = (n) => (n.kind === 'note' ? `💬 ${n.name}` : n.name);
  const walk = (n, depth, out) => {
    out.push(`${'  '.repeat(depth)}- ${label(n)}`);
    if (depth < 12) for (const k of ns) if (k.parent === n.id) walk(k, depth + 1, out);
    return out;
  };
  const words = ns.filter((n) => !made.has(n.id) && !(n.parent && has.has(n.parent))).flatMap((n) => walk(n, 0, []));
  const ideas = state.groups.flatMap((g) => {
    const c = ns.find((n) => n.id === g.child);
    const ms = g.members.map((id) => ns.find((n) => n.id === id)).filter(Boolean);
    if (!c || !ms.length) return [];
    const kids = ns.filter((k) => k.parent === c.id).flatMap((k) => walk(k, 1, []));
    return [`- ${c.name}（${ms.map((m) => m.name).join(' × ')}）${c.desc ? `：${c.desc}` : ''}`, ...kids];
  });
  const ties = state.links.filter((l) => !l.pending).map((l) => {
    const a = ns.find((n) => n.id === l.a), b = ns.find((n) => n.id === l.b);
    return a && b ? `- ${relationText(a.name, b.name, l.label)}` : null;
  }).filter(Boolean);
  const parts = [];
  if (state.theme) parts.push(`テーマ：${state.theme}`);
  if (words.length) parts.push(`■ 出た言葉\n${words.join('\n')}`);
  if (ideas.length) parts.push(`■ 組み合わせたアイデア\n${ideas.join('\n')}`);
  if (ties.length) parts.push(`■ つながり\n${ties.join('\n')}`);
  return parts.join('\n\n');
}

function syncLinks() {
  const q = encodeURIComponent($('#result-prompt').value);
  $('#open-claude').href = `https://claude.ai/new?q=${q}`;
  $('#open-chatgpt').href = `https://chatgpt.com/?q=${q}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // 古いブラウザや、http で開いたスマホ: 見えない欄に入れてコピーする
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}
async function copyPrompt() {
  await copyText($('#result-prompt').value);
  toast('コピーしました。お好きなAIに貼りつけてどうぞ');
}
async function copyOutline() {
  await copyText(outline());
  toast('言葉の一覧をコピーしました。チャットやメモに貼れます');
}

// ---------- overlays / AI UI ----------
function openOverlay(sel) { $(sel).hidden = false; }
function closeOverlay(el) { el.hidden = true; }
for (const ov of document.querySelectorAll('.overlay')) {
  ov.addEventListener('click', (e) => {
    if (e.target === ov || e.target.closest('[data-close]')) closeOverlay(ov);
  });
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeMenu(); document.querySelectorAll('.overlay:not([hidden])').forEach(closeOverlay); }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.target.closest('textarea, input')) { e.preventDefault(); undo(); }
});

let toastTimer = 0;
/** 操作の結果の知らせ。スマホからの操作なら、そのスマホにも同じ文を出す（手元の画面を見ているので） */
function tell(msg, ms = 2600) {
  toast(msg, ms);
  if (remoteFrom?.id) replyTo(remoteFrom.id, { type: 'toast', text: msg, ms, note: true });
}

let toastUntil = 0; // いまの知らせが消える時刻
const toastShowing = () => performance.now() < toastUntil;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastUntil = performance.now() + ms;
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const coarse = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
let gpu = { ok: false };
let builtin = 'unavailable'; // ブラウザ内蔵AIの状態
let selectedModel = null;

let loadAsked = null; // モバイル回線で「読み込む」を一度押した種類（もう一度押したら読み込む）
/** モバイル回線だと分かるとき（分かるブラウザは一部だけ）。通信量の節約を選んでいるときも同じに扱う */
const onMobileData = () => navigator.connection?.type === 'cellular' || navigator.connection?.saveData === true;
const smallScreen = () => coarse || innerWidth < 700;
let bridge = null; // MCPサーバーから開いたとき: つないだAIの様子
const usable = (m) => !!m && (m.kind === 'remote' ? !!bridge?.mcp : m.kind === 'builtin' ? builtin !== 'unavailable' : gpu.ok);
/** いちばん早く使える頭脳を選ぶ: 内蔵AI（ダウンロード不要）→ ダウンロード型 */
function defaultModel() {
  if (bridge?.mcp) return 'remote';
  if (builtin === 'available') return 'builtin';
  if (gpu.ok) return coarse ? 'light' : 'standard';
  return builtin !== 'unavailable' ? 'builtin' : null;
}
const fmtEta = (sec) => (sec == null ? '' : sec < 50 ? `あと約${Math.max(5, Math.round(sec / 5) * 5)}秒` : `あと約${Math.round(sec / 60)}分`);

function loadingText(st) {
  const pct = Math.round((st.progress || 0) * 100);
  if (st.phase === 'download') {
    if (st.kind === 'builtin') return `ブラウザがAIをダウンロード中… ${pct}%（初回だけ。このまま遊べます）`;
    const mb = st.totalMB ? `${st.loadedMB} / ${st.totalMB}MB` : `${pct}%`;
    return `ダウンロード中… ${mb}${st.eta != null ? `・${fmtEta(st.eta)}` : ''}（初回だけ。このまま遊べます）`;
  }
  if (st.phase === 'warmup') return 'AIを起こしています…（10〜20秒ほど）';
  if (st.phase === 'init') return 'もうすぐ使えます…';
  return '準備しています…';
}

function renderModels() {
  const list = $('#model-list');
  const options = MODELS.filter(usable);
  list.innerHTML = options.map((m) => {
    const size = m.kind === 'builtin' && builtin !== 'available' ? '初回のみ準備' : m.size;
    const tag = brain.modelKey === m.key ? '<span class="tag">使用中</span>' : m.key === defaultModel() ? '<span class="tag soft">おすすめ</span>' : '';
    return `
    <button class="model" type="button" role="radio" aria-checked="${m.key === selectedModel}" data-key="${m.key}">
      <i class="radio"></i>
      <span><b>${esc(m.label)}</b>${tag}<span class="meta">${esc(m.note)}</span></span>
      <span class="size">${esc(size)}</span>
    </button>`;
  }).join('');
  const st = brain.status;
  const warn = $('#ai-warning');
  warn.hidden = options.length > 0 && st.state !== 'error';
  if (!options.length) warn.textContent = 'このブラウザでは端末内のAIを使えません（WebGPU・ブラウザ内蔵AIのどちらにも非対応）。「AIなし」（あらかじめ用意した辞書の言葉）で遊べます。最新のChrome・Edge・Safariでお試しください。';
  else if (st.state === 'error') warn.textContent = `読み込みに失敗しました。通信環境や空き容量を確認するか、別の種類でお試しください。（${st.message}）`;
  const sel = modelByKey(selectedModel);
  const inUse = st.state === 'ready' && brain.modelKey === selectedModel;
  const loadBtn = $('#ai-load');
  loadBtn.disabled = !usable(sel) || st.state === 'loading';
  // ダウンロード型は、押す前に大きさを伝える。スマホではWi‑Fiをすすめ、モバイル回線と分かるときは一度たしかめる
  const heavy = usable(sel) && sel.kind === 'webllm' && !inUse;
  const mobile = onMobileData();
  const sizeNote = $('#ai-size-note');
  sizeNote.hidden = !heavy;
  sizeNote.className = heavy && (mobile || smallScreen()) ? 'warning' : 'fine';
  if (heavy) {
    sizeNote.textContent = (mobile ? `いまはモバイル回線のようです。「${sel.label}」は${sel.size}をダウンロードします（初回だけ）。Wi‑Fi につないでからがおすすめです。`
      : smallScreen() ? `「${sel.label}」は${sel.size}をダウンロードします（初回だけ）。Wi‑Fi につないでからがおすすめです。`
      : `「${sel.label}」は${sel.size}をダウンロードします（初回だけ）。`) + '途中でやめたいときは、ここに出る「AIなしに戻す」を押してください。';
  }
  const askFirst = heavy && mobile && loadAsked !== selectedModel;
  loadBtn.textContent = st.state === 'loading' ? '準備中…' : inUse ? 'とじて、なぞってみる' : sel?.kind === 'remote' || (sel?.kind === 'builtin' && builtin === 'available') ? 'このAIを使う'
    : heavy && mobile && !askFirst ? `モバイル回線のまま読み込む（${sel.size}）` : 'このAIを読み込む';
  $('#ai-remote-note').hidden = !bridge?.mcp;
  $('#ai-own-link').hidden = !!bridge?.mcp;
  $('#ai-remote-note').textContent = !bridge?.mcp ? '' : brain.ai?.listening ? 'つないだAIが待ち受けています。なぞると、AIが考えた言葉が出ます。'
    : brain.ai?.present ? 'つないだAIは、いま考え中です。'
    : 'つないだAIがお休み中です（そのあいだは、AIなしと同じ辞書の言葉が出ます）。AIの画面で「キッカケの続き」と声をかけると、また待ち受けます。';
  if (bridge?.mcp) $('#ai-remote-note').textContent += ' 「自分のAI」を使っているあいだは、画面の言葉とひとこと指示がそのAI（とその提供元）に送られます。';
  $('#ai-off').hidden = st.state !== 'ready' && st.state !== 'loading';
  const prog = $('#ai-progress');
  prog.hidden = st.state !== 'loading';
  if (st.state === 'loading') {
    const bar = prog.querySelector('.bar');
    bar.classList.toggle('busy', st.phase !== 'download');
    bar.querySelector('i').style.width = st.phase === 'download' ? `${Math.round((st.progress || 0) * 100)}%` : '100%';
    prog.querySelector('span').textContent = loadingText(st);
  }
}

$('#model-list').addEventListener('click', (e) => {
  const b = e.target.closest('.model');
  if (!b) return;
  selectedModel = b.dataset.key;
  renderModels();
});

function startLoad(key) {
  selectedModel = key;
  localStorage.setItem(STORE.model, key);
  brain.load(key);
}

brain.onStatus = (st) => {
  const chip = $('#ai-chip');
  const was = chip.dataset.state;
  chip.dataset.state = st.state;
  $('#ai-chip-text').textContent =
    st.state === 'loading' ? (st.phase === 'download' ? `AI準備中 ${Math.round((st.progress || 0) * 100)}%${st.eta != null ? `・${fmtEta(st.eta)}` : ''}` : 'AI起動中…')
    : st.state === 'ready' && st.kind === 'remote' ? (st.ai?.listening ? '自分のAI：待ち受け中' : st.ai?.present ? '自分のAI：考え中' : '自分のAI：お休み中')
    : st.state === 'ready' ? `AIあり：${st.label}`
    : st.state === 'error' ? 'AI読み込み失敗'
    : 'AIなし';
  if (st.state === 'ready' && was !== 'ready') toast(st.kind === 'remote' ? '自分のAIにつながりました' : st.kind === 'builtin' ? 'ブラウザ内蔵AIの準備ができました' : 'ブラウザ内AIの準備ができました');
  if (st.state === 'ready' && was !== 'ready') syncCanvasSoon();
  $('#handoff-btn').hidden = !(st.state === 'ready' && st.kind === 'remote');
  $('#intro-seed small').textContent = st.state !== 'ready' ? '待ち時間なし。AIを使わずに遊べます'
    : st.kind === 'remote' ? 'つないだAIが言葉を考えます' : `いまは「AIあり：${st.label}」です`;
  $('#privacy-note').textContent = st.state === 'ready' && st.kind === 'remote'
    ? '「自分のAI」を使っているあいだは、画面の言葉とひとこと指示が、つないだAI（とその提供元）に送られます。'
    : 'すべてあなたのブラウザの中だけで動きます。描いた内容はどこにも送信されません。';
  if (st.state === 'error') toast('AIを読み込めませんでした。AIなしで続けられます');
  if (!$('#ai-sheet').hidden) renderModels();
};

$('#ai-chip').addEventListener('click', () => {
  if (padClient) return toast('スマホから操作しています。AIの設定はパソコンの画面でどうぞ');
  renderModels();
  openOverlay('#ai-sheet');
});
$('#ai-load').addEventListener('click', () => {
  if (brain.status.state === 'ready' && brain.modelKey === selectedModel) return closeOverlay($('#ai-sheet')); // もう使っている → 閉じてキャンバスへ
  // モバイル回線でダウンロード型を選んだとき: 1回目は注意を見せるだけ。もう一度押したら読み込む
  if (modelByKey(selectedModel)?.kind === 'webllm' && onMobileData() && loadAsked !== selectedModel) {
    loadAsked = selectedModel;
    renderModels();
    return toast('モバイル回線のようです。それでも読み込むときは、もう一度押してください', 4200);
  }
  startLoad(selectedModel);
  renderModels();
});
$('#ai-off').addEventListener('click', async () => { localStorage.setItem(STORE.model, 'off'); await brain.unload(); renderModels(); });
$('#help-btn').addEventListener('click', () => openOverlay('#intro'));
$('#fit-btn').addEventListener('click', fitView);
$('#undo-btn').addEventListener('click', () => (padClient ? sendAct({ type: 'undo' }) : undo()));
$('#reset-btn').addEventListener('click', () => (padClient ? sendAct({ type: 'reset' }) : reset()));
$('#go-btn').addEventListener('click', () => crystallize(false));
// 「別の案にする」: 書きかえた文があるときは、だまって消さずに一度たしかめる（もう一度押すと作り直す）
let againAsked = false;
const resetAgain = () => { againAsked = false; $('#again-btn').textContent = '別の案にする'; };
$('#again-btn').addEventListener('click', () => {
  if (lastCrystal?.edited && !againAsked) {
    againAsked = true;
    $('#again-btn').textContent = '書きかえた文を消して、別の案にする';
    return toast('書きかえた文は消えます。それでも作り直すときは、もう一度押してください', 4200);
  }
  resetAgain();
  crystallize(true);
});
$('#copy-btn').addEventListener('click', copyPrompt);
$('#list-btn').addEventListener('click', copyOutline);
$('#handoff-btn').addEventListener('click', async () => {
  try {
    const heard = await brain.handoff($('#result-title').textContent, $('#result-prompt').value);
    closeOverlay($('#result'));
    toast(heard ? 'つないだAIに渡しました。AIの画面で続きをどうぞ' : 'AIに預けました。AIの画面で「キッカケの続き」と声をかけてください');
  } catch {
    toast('AIに渡せませんでした。コピーして貼りつけてください');
  }
});

// ---------- 自分のAI（MCP）からの知らせ ----------
/** AIが自分から言葉を足した: near の言葉があればその子として、なければ画面のまんなか近くに出す */
brain.onRemoteAdd = ({ items = [], near = '' }) => {
  const list = items.filter((it) => it?.name).slice(0, 4);
  if (!list.length) return;
  pushHistory();
  const parent = near && state.nodes.find((n) => !n.pending && n.name === near);
  let ids;
  if (parent) ids = sprout(parent, list.length);
  else {
    const c = toWorld({ x: innerWidth / 2, y: innerHeight / 2 });
    const hue = Math.floor(Math.random() * 360);
    ids = list.map((_, i) => {
      const q = freeSpot({ x: c.x + (i - (list.length - 1) / 2) * 120, y: c.y + (i % 2 ? 46 : -46) });
      const n = { id: newId('n'), x: q.x, y: q.y, kind: 'seed', hue: (hue + i * 16) % 360, pending: true, emoji: '', name: '' };
      state.nodes.push(n);
      return n.id;
    });
  }
  render();
  ensureVisible(ids);
  const fill = filler(ids);
  list.forEach((it) => fill({ emoji: String(it.emoji || '') || '✨', name: String(it.name).slice(0, 16), desc: it.desc || undefined }));
  settle(ids);
  toast('つないだAIが言葉を足しました');
};
let fallbackAt = 0;
brain.onFallback = (why) => {
  if (performance.now() - fallbackAt < 20000) return; // 何度も出さない
  fallbackAt = performance.now();
  toast(why === 'away' ? 'つないだAIがお休み中なので、辞書の言葉を出しました'
    : why === 'timeout' ? 'AIの返事が間に合わなかったので、辞書の言葉を出しました'
    : 'AIにつながらなかったので、辞書の言葉を出しました');
};
$('#result-prompt').addEventListener('input', () => {
  syncLinks();
  if (lastCrystal && !$('#result-title').classList.contains('thinking')) { lastCrystal.prompt = $('#result-prompt').value; lastCrystal.edited = true; } // 書きかえた分を覚えておく
});
$('#intro-seed').addEventListener('click', () => closeOverlay($('#intro')));
$('#intro-ai').addEventListener('click', () => { closeOverlay($('#intro')); renderModels(); openOverlay('#ai-sheet'); });

// ---------- スマホをつなぐ（同じWi‑Fi） ----------
const postJson = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const finite = (...xs) => xs.every((x) => typeof x === 'number' && Number.isFinite(x));

// ―― 親（パソコンの画面）: スマホから届いた操作を実行し、画面の内容をスマホへ配る ――
function startPadHost() {
  padHost = { open: false, info: null, pick: 0, lost: false, es: new EventSource(`/api/events?hid=${HID}`) }; // lost: 親だったが、ほかのタブに移った
  $('#pad-btn').hidden = false;
  $('#pad-link').hidden = true;
  padHost.es.addEventListener('act', (e) => { try { runAct(JSON.parse(e.data)); } catch (err) { console.warn('[kikkake] act', err); } });
  padHost.es.addEventListener('pad', (e) => {
    const info = JSON.parse(e.data);
    const before = padHost.info?.phones || 0;
    const wasHost = padHost.open;
    padHost.info = info;
    padHost.open = info.open && info.host === HID; // ほかのタブが親を引きついだら、こちらは降りる
    if (!info.open) padHost.lost = false;
    if (padHost.open && info.phones > before) { toast('スマホがつながりました'); padSyncSoon(true); }
    if (wasHost && info.open && !padHost.open) {
      // だまって降りると、スマホの操作がこの画面に届かなくなった理由が分からない
      padHost.lost = true;
      toast('スマホの操作は、別のタブで開いたキッカケに届くようになりました。この画面に戻すときは「スマホをつなぐ」を押してください', 7000);
    }
    // 親を引きついだタブが閉じた → 前に親だったこの画面が、引きつぎ直す（少し待って、そのタブの読みこみ直しでないことを確かめる）
    if (padHost.lost && info.open && !info.hostLive) {
      clearTimeout(padHost.backTimer);
      padHost.backTimer = setTimeout(async () => {
        const now = await padInfoNow();
        if (!padHost.lost || !now?.open || now.hostLive) return;
        await openPad();
        if (padHost.open) { padHost.lost = false; toast('スマホの操作が、この画面に戻りました', 4200); }
      }, 2500);
    }
    renderPad();
  });
  // 読みこみ直したとき: 窓口が開いていて、親の画面がいなければ、この画面が親を引きつぐ。
  // ほかのタブが親をしているときは、だまって取り上げない（「スマホをつなぐ」を押したときだけ移る）
  padInfoNow().then(async (info) => {
    if (!info?.open) return;
    if (info.hostLive) { await new Promise((r) => setTimeout(r, 1500)); info = await padInfoNow(); } // 読みこみ直しの直後は、前の画面がまだ残って見えることがある
    if (info?.open && !info.hostLive) openPad(); else if (info) { padHost.info = info; renderPad(); }
  });
}
const padInfoNow = () => fetch('/api/pad/info', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);

async function openPad() {
  try {
    const r = await postJson('/api/pad/open', { hid: HID });
    const info = await r.json();
    if (!r.ok) throw new Error(info.error);
    padHost.info = info;
    padHost.open = true;
    padHost.lost = false;
    padSyncSoon(true);
  } catch (e) {
    toast('スマホ用の窓口を開けませんでした');
  }
  renderPad();
}

async function closePad() {
  try { await postJson('/api/pad/close', {}); } catch {}
  padHost.open = false;
  padHost.info = null;
  renderPad();
}

function renderPad() {
  if (!padHost) return;
  const info = padHost.info;
  const n = padHost.open ? info?.phones || 0 : 0;
  const badge = $('#pad-count');
  badge.hidden = !n;
  badge.textContent = n;
  $('#pad-btn').classList.toggle('on', padHost.open);
  const urls = (padHost.open && info?.urls) || [];
  const url = urls[padHost.pick % (urls.length || 1)];
  $('#pad-on').hidden = !url;
  $('#pad-off').hidden = !!url;
  $('#pad-stop').hidden = !padHost.open;
  if (!url) {
    $('#pad-off').textContent = padHost.open ? 'このパソコンがWi‑Fi（ネットワーク）につながっていないようです。つないでから、もう一度開いてください。' : '準備しています…';
    return;
  }
  if ($('#pad-qr').dataset.url !== url) { $('#pad-qr').innerHTML = qrSvg(url); $('#pad-qr').dataset.url = url; }
  $('#pad-url').textContent = url;
  $('#pad-alt').hidden = urls.length < 2;
  $('#pad-phones').textContent = n ? `スマホ ${n}台がつながっています` : 'まだ、どのスマホもつながっていません';
  $('#pad-ai-note').hidden = brain.mode !== 'remote';
}

let padTimer = 0, padSent = '';
function padSyncSoon(force = false) {
  if (!padHost?.open) return;
  if (force) padSent = '';
  clearTimeout(padTimer);
  padTimer = setTimeout(() => {
    const body = JSON.stringify({ hid: HID, snapshot: { nodes: state.nodes, links: state.links, groups: state.groups, theme: state.theme, busy: [...busy], mode: brain.mode, canUndo: history.length > 0, deepened: flags.deepened, related: flags.related } });
    if (body === padSent) return;
    padSent = body;
    fetch('/api/pad/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
  }, 60);
}
const replyTo = (id, data) => postJson('/api/pad/reply', { to: id, data }).catch(() => {});

/** スマホから届いた操作を、この画面で実行する */
let remoteAct = false; // 実行している間だけ true
let remoteFrom = null; // いま実行している操作を送ってきたスマホ
function runAct(msg) {
  remoteAct = true;
  remoteFrom = msg?.from || null;
  try { return runRemote(msg); } finally { remoteAct = false; remoteFrom = null; }
}

function runRemote({ from, action: a }) {
  if (!from || !a || typeof a !== 'object') return;
  const node = typeof a.node === 'string' ? byId(a.node) : null;
  const ready = node && !node.pending;
  const at = a.wp && finite(a.wp.x, a.wp.y) ? { x: a.wp.x, y: a.wp.y } : null;
  switch (a.type) {
    case 'gesture': return remoteGesture(a, from);
    case 'around': return ready && node.kind !== 'note' && deepenAround(node);
    case 'remake': return ready && node.kind !== 'note' && remake(node);
    case 'here': return at && spawnFromAround(at);
    case 'remove': return ready && !busy.has(node.id) && removeNode(node);
    case 'guide': {
      const text = [...String(a.text || '').replace(/\s+/g, ' ').trim()].slice(0, 40).join('');
      if (!text) return undefined;
      if (a.node) return ready && !busy.has(node.id) && guideNode(node, text);
      return at && guideAt(at, text);
    }
    case 'undo': return undo();
    case 'reset': return reset();
    case 'themeOff': return state.theme && clearTheme();
    case 'crystallize': return crystallizeFor(from.id, Number.isInteger(a.variant) && a.variant > 0 ? a.variant % 100 : 0);
    default: return undefined;
  }
}

function remoteGesture(a, from) {
  const v = a.view;
  if (!Array.isArray(a.pts) || !a.pts.length || a.pts.length > 400 || !v || !finite(v.tx, v.ty, v.s) || v.s < 0.1 || v.s > 5) return;
  const pts = a.pts.map((p) => ({ x: p?.x, y: p?.y, t: p?.t }));
  if (!pts.every((p) => finite(p.x, p.y, p.t))) return;
  const toW = (p) => ({ x: (p.x - v.tx) / v.s, y: (p.y - v.ty) / v.s });
  const start = nodeAt(toW(pts[0]));
  if (start?.pending) return;
  const g = { pts, node: start || null, moved: pts.some((p) => dist(p, pts[0]) > 9), view: { tx: v.tx, ty: v.ty, s: v.s }, remote: from };
  if (g.moved) flashStroke(pts.map((p) => toScreen(toW(p))), from.hue); // この画面にも、なぞった跡を見せる
  finishGesture(g);
}

/** ほかの人がなぞった跡を、色つきで一瞬見せる */
function flashStroke(pts, hue) {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('class', 'stroke remote');
  p.setAttribute('d', 'M' + pts.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L'));
  p.setAttribute('stroke', `hsl(${Number(hue) || 200} 85% 55%)`);
  trail.appendChild(p);
  requestAnimationFrame(() => p.classList.add('fade'));
  setTimeout(() => p.remove(), 900);
}

/** スマホからの「キッカケにする」: まとめて、そのスマホに返す（この画面には出さない） */
async function crystallizeFor(id, variant = 0) {
  const { text, names: top, fusions: made, parents, asks, touched } = summarize();
  if (top.length < 2) return replyTo(id, { type: 'toast', text: 'もう少し広げてから押してみてください' });
  flags.crystallized = true;
  const res = await brain.crystallize({ summary: text, names: top, fusions: made, parents, asks, theme: state.theme, variant, touched });
  return replyTo(id, { type: 'crystal', title: res.title, prompt: `${res.wish}${promptTail(text)}` });
}

$('#pad-btn').addEventListener('click', () => { openOverlay('#pad-sheet'); renderPad(); if (!padHost.open) openPad(); });
$('#pad-alt').addEventListener('click', () => { padHost.pick++; renderPad(); });
$('#pad-stop').addEventListener('click', async () => { await closePad(); closeOverlay($('#pad-sheet')); toast('スマホとの接続を終えました'); });

// ―― 子（スマホ）: 親の画面を映して、操作を送る ――
/** スマホ用のURLで開いていれば、子として動きはじめる */
async function joinAsPhone() {
  if (location.protocol !== 'http:') return false;
  let hello = null;
  try { const r = await fetch('/api/hello', { cache: 'no-store' }); hello = r.ok ? await r.json() : null; } catch {}
  if (hello?.app !== 'kikkake' || !hello.pad) return false;
  const key = new URLSearchParams(location.search).get('k') || '';
  padClient = { key, id: null, hue: 200, mode: 'seed', canUndo: false, synced: false, es: null, acted: -1e9, known: new Set(), mine: new Set() };
  document.body.classList.add('pad-client');
  $('#intro-ai').hidden = true;
  $('#pad-link').hidden = true;
  $('#privacy-note').textContent = 'スマホから操作しています。なぞった跡やひとことは、同じWi‑Fiにあるパソコンのキッカケに送られます。';
  $('#ai-chip-text').textContent = 'つないでいます…';
  applyView();
  render();
  const es = new EventSource(`/api/pad/events?k=${encodeURIComponent(key)}`);
  padClient.es = es;
  es.addEventListener('hello', (e) => {
    Object.assign(padClient, JSON.parse(e.data));
    const chip = $('#ai-chip');
    chip.dataset.state = 'ready';
    chip.style.setProperty('--dot', `hsl(${padClient.hue} 85% 55%)`);
    $('#ai-chip-text').textContent = 'スマホで操作中';
  });
  es.addEventListener('state', (e) => applySnapshot(JSON.parse(e.data)));
  es.addEventListener('reply', (e) => {
    const r = JSON.parse(e.data);
    if (r.type === 'toast') {
      toast(String(r.text || ''), finite(r.ms) ? clamp(r.ms, 1500, 8000) : undefined);
      // note: 操作の結果の知らせ。それ以外（まとめられなかった など）は、開きかけた頼む文のカードを閉じる
      if (!r.note && !$('#result').hidden && $('#result-title').classList.contains('thinking')) closeOverlay($('#result'));
    }
    if (r.type === 'crystal' && !$('#result').hidden) {
      $('#result-title').classList.remove('thinking');
      $('#result-title').textContent = String(r.title || '');
      $('#result-prompt').value = String(r.prompt || '');
      keepCrystal();
      syncLinks();
    }
  });
  let lostAt = 0, lostTold = false; // つながらなくなった時刻 / 切れたと知らせたか
  es.addEventListener('hello', () => { lostAt = 0; lostTold = false; });
  es.onerror = () => {
    // パソコン側で「つなぐのをやめる」を押すと窓口ごと閉じるので、つなぎ直しは成功しない。しばらく続いたら、切れたと知らせる
    lostAt = lostAt || performance.now();
    const gone = es.readyState === EventSource.CLOSED || performance.now() - lostAt > 8000;
    $('#ai-chip').dataset.state = 'error';
    $('#ai-chip-text').textContent = gone ? '接続が切れました' : 'つなぎ直しています…';
    if (gone && !lostTold) { lostTold = true; toast('接続が切れました。パソコンの画面のQRコードを読み直してください', 6000); }
  };
  if (!localStorage.getItem(STORE.seen)) { localStorage.setItem(STORE.seen, '1'); openOverlay('#intro'); }
  return true;
}

function applySnapshot(s) {
  if (!s || !Array.isArray(s.nodes)) return;
  state.nodes = s.nodes;
  state.links = s.links || [];
  state.groups = s.groups || [];
  state.theme = s.theme || '';
  padClient.mode = s.mode || 'seed';
  padClient.canUndo = !!s.canUndo;
  flags.deepened = !!s.deepened; // 手引きの文は、みんなで進めたところに合わせる
  flags.related = !!s.related;
  busy.clear();
  for (const id of s.busy || []) busy.add(id);
  if (menu?.id && !byId(menu.id)) closeMenu();
  const fresh = padClient.synced && performance.now() - padClient.acted < 4000 ? state.nodes.filter((n) => !padClient.known.has(n.id)).map((n) => n.id) : [];
  padClient.known = new Set(state.nodes.map((n) => n.id));
  // 自分の操作で生まれたもののうち、いま名前が入ったもの（名前や説明が長いと、はしで切れることがある）
  for (const id of fresh) padClient.mine.add(id);
  const named = [];
  for (const id of padClient.mine) { const n = byId(id); if (!n || !n.pending) { padClient.mine.delete(id); if (n) named.push(id); } }
  render();
  if (fresh.length) ensureVisible(fresh); // 自分の操作で生まれたものが画面の外なら、そっと寄せる
  else if (named.length) revealNamed(named);
  if (!padClient.synced) { padClient.synced = true; if (state.nodes.length) firstLook(); }
}

/** つないだ直後のスマホ: 全体を入れると小さくて読めないときは、読める大きさで、いちばん新しい言葉のあたりを映す */
function firstLook() {
  fitView();
  if (view.s >= AUTO_MIN) return;
  const last = state.nodes.at(-1);
  const near = state.nodes.filter((n) => dist(n, last) < 260).slice(-6);
  const cx = near.reduce((s, n) => s + n.x, 0) / near.length, cy = near.reduce((s, n) => s + n.y, 0) / near.length;
  const safe = safeArea();
  view.s = AUTO_MIN;
  view.tx = (safe.x0 + safe.x1) / 2 - cx * view.s;
  view.ty = (safe.y0 + safe.y1) / 2 - cy * view.s;
  applyView(true);
  $('#fit-btn').classList.add('peek');
  toast('いちばん新しい言葉のあたりを映しています。全体は右上の「全体を表示」で。2本指で動かす・広げるもできます', 6000);
}

async function sendAct(action) {
  if (!padClient.id) return toast('まだつながっていません。少し待ってからもう一度どうぞ');
  if (action.type !== 'undo' && action.type !== 'reset') padClient.acted = performance.now();
  try {
    const r = await postJson(`/api/pad/act?k=${encodeURIComponent(padClient.key)}`, { id: padClient.id, action });
    if (!r.ok) toast((await r.json().catch(() => ({}))).error || '送れませんでした');
  } catch {
    toast('パソコンにつながりません。同じWi‑Fiにいるか確かめてください');
  }
  return undefined;
}

/** なぞった跡（タップ・囲む・つなぐ・動かすも同じ）を親へ送る。読み解くのは親の画面 */
function sendGesture(g) {
  const a = g.pts[0];
  if (!g.moved && performance.now() - a.t > 700) { clearTrail(); return; }
  if (g.moved && !g.node) fadeTrail(); else clearTrail();
  const step = Math.max(1, Math.ceil(g.pts.length / 240));
  const pts = g.pts.filter((_, i) => i % step === 0 || i === g.pts.length - 1).map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, t: Math.round(p.t) }));
  sendAct({ type: 'gesture', pts, view: { tx: view.tx, ty: view.ty, s: view.s } });
}

// ---------- boot ----------
async function boot() {
  if (await joinAsPhone()) return; // スマホ用のURLで開いた
  load();
  applyView();
  render();
  // 前回と画面サイズが違って見切れているときは、全体が入るように合わせる
  const seenNodes = state.nodes.filter((n) => { const p = toScreen(n); return p.x > 30 && p.x < innerWidth - 30 && p.y > 60 && p.y < innerHeight - 110; });
  if (state.nodes.length && seenNodes.length < state.nodes.length * 0.6) fitView();
  [gpu, builtin, bridge] = await Promise.all([Brain.gpu(), Brain.builtin(), Brain.bridge()]);
  const saved = localStorage.getItem(STORE.model); // 'off' = AIなしを選んだ
  selectedModel = usable(modelByKey(saved)) ? saved : defaultModel();
  $('#intro-ai').hidden = !MODELS.some(usable);
  // 既定はAIなし（辞書の言葉）。AIは、前に自分で選んだときだけ自動で起動する
  // MCPサーバーから開いたときは、つないだAIを使う（自分で別のものを選んだときを除く）
  if (bridge?.mcp && (!saved || saved === 'remote')) brain.load('remote');
  else if (usable(modelByKey(saved))) brain.load(saved);
  if (bridge) startPadHost();
  if (!localStorage.getItem(STORE.seen)) { localStorage.setItem(STORE.seen, '1'); openOverlay('#intro'); }
}
boot();

window.kikkake = { state, view, brain, render };
