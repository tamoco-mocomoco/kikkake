// キッカケ: なぞる・タップ・囲む・つなぐ・長押し で連想を育てるキャンバス
import { Brain, MODELS, modelByKey } from './brain.js?v=6';
import { moodFromStroke, pickDomain } from './seeds.js?v=6';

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
const flags = { deepened: false, related: false, crystallized: false, nudged: false, pressed: false };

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

/** 新しく生まれたノードが画面外なら、そっと視界に入れる */
function ensureVisible(ids) {
  const pts = ids.map(byId).filter(Boolean).map(toScreen);
  if (!pts.length) return;
  const pad = 70 * view.s;
  const x0 = Math.min(...pts.map((p) => p.x)) - pad, x1 = Math.max(...pts.map((p) => p.x)) + pad;
  const y0 = Math.min(...pts.map((p) => p.y)) - pad, y1 = Math.max(...pts.map((p) => p.y)) + pad + 20;
  const W = innerWidth, H = innerHeight, top = 60, bottom = 170;
  let dx = 0, dy = 0;
  if (x0 < 0) dx = -x0; else if (x1 > W) dx = W - x1;
  if (y0 < top) dy = top - y0; else if (y1 > H - bottom) dy = H - bottom - y1;
  if (!dx && !dy) return;
  view.tx += dx; view.ty += dy;
  applyView(true);
}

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
  $('#undo-btn').disabled = history.length === 0;
  $('#reset-btn').disabled = state.nodes.length === 0;
  const go = $('#go-btn');
  go.disabled = filled < 2;
  const rich = filled >= 5 || state.groups.length > 0 || state.links.length > 0;
  if (rich && !flags.nudged && !flags.crystallized) { flags.nudged = true; go.classList.add('nudge'); }
  let hint = '';
  if (!state.nodes.length) hint = '';
  else if (!flags.deepened) hint = '気になるものをタップすると、もっと具体的に';
  else if (!flags.related) hint = 'ぐるっと囲む・線でつなぐ で組み合わせてみよう';
  else if (!flags.pressed) hint = '長押しで、まわりと混ぜる・ひとこと指示もできます';
  else if (!flags.crystallized) hint = '「キッカケにする」で、AIへの最初のひとことに';
  $('#hint').textContent = hint;
  $('#theme').hidden = !state.theme;
  $('#theme-text').textContent = state.theme;
}

// ---------- persistence / history ----------
let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
function save() {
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

function pushHistory() {
  history.push(JSON.stringify(state));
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
  Object.assign(state, s);
  render();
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

function spawn(worldPts, mood, chipAt) {
  pushHistory();
  const ids = worldPts.map((p) => {
    const q = freeSpot(p);
    const n = { id: newId('n'), x: q.x, y: q.y, kind: 'seed', hue: (mood.hue + Math.round(Math.random() * 24 - 12) + 360) % 360, pending: true, emoji: '', name: '' };
    state.nodes.push(n);
    return n.id;
  });
  render();
  showMood(mood, chipAt);
  brain.spawn({ mood: mood.words, domain: pickDomain(mood), domains: mood.domains, avoid: names(), n: ids.length, theme: state.theme }, filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => settle(ids));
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
  ensureVisible(ids);
  run(filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => { busy.delete(node.id); settle(ids); });
}

/** 親をさかのぼった言葉（指示のノードは飛ばす） */
function lineageOf(node) {
  const out = [];
  for (let p = node.parent && byId(node.parent), k = 0; p && k < 4; p = p.parent && byId(p.parent), k++) if (p.kind !== 'note') out.unshift(p.name);
  return out.slice(-3);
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
  };
}

function deepen(node) {
  if (busy.has(node.id)) return;
  pushHistory();
  flags.deepened = true;
  // 指示のノードをタップ → 同じ指示でもっと出す
  if (node.kind === 'note') return grow(node, 3, (fill) => brain.guide({ ...noteContext(node), n: 3 }, fill));
  grow(node, 3, (fill) => brain.deepen({ name: node.name, lineage: lineageOf(node), avoid: names(), n: 3 }, fill));
}

/** 長押し →「まわりと混ぜて深める」 */
function deepenAround(node) {
  if (busy.has(node.id)) return;
  const near = around(node, node.id);
  if (!near.length) return;
  pushHistory();
  flags.deepened = true;
  grow(node, 3, (fill) => brain.around({ name: node.name, around: near.map((n) => n.name), lineage: lineageOf(node), avoid: names(), n: 3 }, fill));
}

/** 長押し →「作り直す」: 中身だけ入れかえる。囲んで生まれたアイデアは、同じ材料で別の案にする */
function remake(node) {
  if (busy.has(node.id)) return;
  pushHistory();
  const id = node.id;
  const before = { emoji: node.emoji, name: node.name, desc: node.desc };
  const group = state.groups.find((g) => g.child === id);
  const members = group ? group.members.map(byId).filter(Boolean) : [];
  const near = around(node, id).map((n) => n.name);
  const avoid = names();
  node.pending = true;
  busy.add(id);
  render();
  const job = members.length >= 2
    ? brain.fuse({ members: members.map((m) => ({ name: m.name, emoji: m.emoji })) })
    : brain.remake({ name: before.name, around: near, avoid });
  job.then((item) => item || before, (e) => { console.warn(e); return before; }).then((item) => {
    busy.delete(id);
    const cur = byId(id);
    if (cur?.pending) Object.assign(cur, { emoji: item.emoji, name: item.name, desc: item.desc, pending: false });
    render();
    save();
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
  ensureVisible(ids);
  brain.guide({ text: '', around: near.map((n) => n.name), avoid: names(), n: ids.length }, filler(ids))
    .catch((e) => console.warn(e))
    .finally(() => settle(ids));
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
  const q = freeSpot({ x: cx, y: cy }, null, 124);
  const n = { id: newId('n'), x: q.x, y: q.y, kind: 'fusion', hue, pending: true, emoji: '', name: '' };
  state.nodes.push(n);
  state.groups.push({ id: newId('g'), members: members.map((m) => m.id), child: n.id });
  render();
  ensureVisible([n.id]);
  brain.fuse({ members: members.map((m) => ({ name: m.name, emoji: m.emoji })) })
    .then((item) => filler([n.id])(item))
    .catch((e) => console.warn(e))
    .finally(() => settle([n.id]));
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
  pushHistory();
  state.nodes = []; state.links = []; state.groups = []; state.theme = '';
  view.tx = 0; view.ty = 0; view.s = 1;
  applyView(true);
  render();
  save();
  toast('まっさらにしました（「もどす」で元に戻せます）');
}

// ---------- gestures ----------
const pointers = new Map();
let gesture = null;
let pinch = null;
let blocked = false;

const NS = 'http://www.w3.org/2000/svg';
function clearTrail() { trail.replaceChildren(); }
function fadeTrail() {
  const p = trail.querySelector('.stroke');
  if (!p) return clearTrail();
  p.classList.add('fade');
  setTimeout(() => { if (p.isConnected) p.remove(); }, 650);
}
function drawStroke(pts, hue) {
  let p = trail.querySelector('.stroke:not(.fade)');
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
  const a = g.pts[0], b = g.pts.at(-1);
  const dur = b.t - a.t;

  if (!g.moved) {
    clearTrail();
    if (performance.now() - a.t > 700) return; // 長押しはメニューが受け持つ
    if (g.node) deepen(g.node);
    else spawn([toWorld(a)], moodFromStroke({ kind: 'tap' }), a);
    return;
  }

  if (g.node) { // ノードから引っぱった
    clearTrail();
    const wp = toWorld(b);
    const target = nodeAt(wp, g.node.id);
    if (target && !target.pending) connect([g.node, target]);
    else if (!target) moveNode(g.node, wp);
    return;
  }

  const wpts = g.pts.map(toWorld);
  const len = pathLength(g.pts);
  fadeTrail();

  if (isClosed(g.pts)) { // 囲んだ
    const inside = state.nodes.filter((n) => !n.pending && pointInPoly(n, wpts));
    if (inside.length >= 2) return fuse(inside);
    if (inside.length === 1) return deepen(inside[0]);
    const cx = wpts.reduce((s, p) => s + p.x, 0) / wpts.length;
    const cy = wpts.reduce((s, p) => s + p.y, 0) / wpts.length;
    const r = Math.max(60, (len / view.s) / (2 * Math.PI) * 0.55);
    const a0 = Math.random() * Math.PI * 2;
    const pts = [0, 1, 2].map((i) => ({ x: cx + Math.cos(a0 + i * 2.094) * r, y: cy + Math.sin(a0 + i * 2.094) * r }));
    return spawn(pts, moodFromStroke({ kind: 'circle' }), toScreen({ x: cx, y: cy }));
  }

  const hits = nodesAlong(wpts);
  if (hits.length >= 2) return connect(hits); // 線でつないだ

  // なぞった → 連想が生まれる
  const n = len < 150 ? 2 : len > 560 ? 4 : 3;
  const fr = n === 2 ? [0.2, 0.85] : n === 3 ? [0.14, 0.52, 0.9] : [0.1, 0.37, 0.64, 0.92];
  const mood = moodFromStroke({ kind: 'swipe', dx: b.x - a.x, dy: b.y - a.y, len, dur });
  spawn(fr.map((f) => pointAlong(wpts, f)), mood, b);
}

stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomAt({ x: e.clientX, y: e.clientY }, Math.exp(-e.deltaY * 0.01));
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

function openMenu(node, sp) {
  if (menu || (node && busy.has(node.id))) return;
  flags.pressed = true;
  const near = node ? around(node, node.id) : around(toWorld(sp));
  const isNote = node?.kind === 'note';
  const fusion = !!node && state.groups.some((g) => g.child === node.id);
  menu = { id: node?.id || null, wp: toWorld(sp), openedAt: performance.now() };
  $('#menu-title').textContent = node ? `${node.emoji} ${node.name}` : 'ここに出す';
  const nearEl = $('#menu-near');
  nearEl.hidden = isNote || (!node && !near.length);
  nearEl.textContent = near.length ? `まわり：${near.map((n) => `${n.emoji}${n.name}`).join('・')}` : 'まわりに言葉がありません';
  $('#menu-around').hidden = !node || isNote;
  $('#menu-around').disabled = !near.length;
  $('#menu-remake').hidden = !node || isNote;
  $('#menu-remake').querySelector('b').textContent = fusion ? '別のアイデアに作り直す' : near.length ? 'まわりに合わせて作り直す' : '別の言葉に作り直す';
  $('#menu-here').hidden = !!node || !near.length;
  $('#menu-form-label').textContent = node ? 'ひとこと指示して深める' : 'ひとこと書いて、ここに出す';
  const input = $('#menu-text');
  input.value = '';
  input.placeholder = !node ? '例: 冬にひとりで楽しめること' : isNote ? '例: 室内でできるもの' : '例: もっと安く / 子どもと行くなら';
  $('#menu-note').textContent = (node ? '' : '書いたことはテーマになり、なぞったときもその話題から出ます。')
    + (brain.mode !== 'seed' ? '' : 'たねモードでは、文の中の言葉やジャンルを手がかりにします。');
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
  if (!coarse) input.focus({ preventScroll: true });
  updateChrome();
  saveSoon();
}

function closeMenu() {
  if (!menu) return;
  for (const el of nodesEl.querySelectorAll('.near, .picked')) el.classList.remove('near', 'picked');
  menu = null;
  $('#menu-text').blur();
  menuEl.hidden = true;
}

menuEl.addEventListener('pointerdown', (e) => { if (e.target === menuEl && performance.now() - menu.openedAt > 300) closeMenu(); });
// スマホではキーボードに隠れないよう、入力中は上に寄せる
$('#menu-text').addEventListener('focus', () => { if (coarse) menuBox.classList.add('typing'); });
$('#menu-around').addEventListener('click', () => { const n = menu?.id && byId(menu.id); closeMenu(); if (n) deepenAround(n); });
$('#menu-remake').addEventListener('click', () => { const n = menu?.id && byId(menu.id); closeMenu(); if (n) remake(n); });
$('#menu-here').addEventListener('click', () => { const m = menu; closeMenu(); if (m) spawnFromAround(m.wp); });
$('#menu-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = [...$('#menu-text').value.replace(/\s+/g, ' ').trim()].slice(0, 40).join('');
  if (!text || !menu) return;
  const m = menu, n = m.id && byId(m.id);
  closeMenu();
  if (n) guideNode(n, text); else guideAt(m.wp, text);
});
$('#theme').addEventListener('click', () => {
  pushHistory();
  state.theme = '';
  render();
  save();
  toast('テーマを外しました（「もどす」で元に戻せます）');
});

// ---------- キッカケにする ----------
function summarize() {
  const ns = state.nodes.filter((n) => !n.pending).slice(0, 36);
  const has = new Set(ns.map((n) => n.id));
  const kids = (id) => ns.filter((n) => n.parent === id);
  const tree = (n, depth = 0) => {
    const ks = depth < 2 ? kids(n.id) : [];
    return (n.kind === 'note' ? `💬${n.name}` : n.name) + (ks.length ? `（→ ${ks.map((k) => tree(k, depth + 1)).join('、')}）` : '');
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
    return a && b ? `・「${a.name}」と「${b.name}」：${l.label}` : null;
  }).filter(Boolean);
  let text = state.theme ? `【テーマ】\n・${state.theme}\n\n` : '';
  if (seeds.length) text += `【いま頭に浮かんでいるイメージ】\n${seeds.join('\n')}\n`;
  if (fusions.length) text += `\n【組み合わせて生まれたアイデア】\n${fusions.join('\n')}\n`;
  if (links.length) text += `\n【つながり】\n${links.join('\n')}\n`;
  // 手をかけたもの（アイデア・つないだもの）を先頭に
  const linked = state.links.flatMap((l) => [l.a, l.b]);
  const rank = (n) => (n.kind === 'fusion' ? 0 : linked.includes(n.id) ? 1 : n.kind === 'child' ? 2 : 3);
  const top = ns.filter((n) => n.kind !== 'note').sort((x, y) => rank(x) - rank(y)).map((n) => n.name);
  const asks = ns.filter((n) => n.kind === 'note').map((n) => n.name); // 長押しで書いた指示
  const made = ns.filter((n) => n.kind === 'fusion').map((n) => n.name);
  const parents = {};
  for (const n of ns) { const p = n.parent && ns.find((x) => x.id === n.parent); if (p) parents[n.name] = p.name; }
  return { text: text.trim(), names: top, fusions: made, parents, asks };
}

let crystalRun = 0;
async function crystallize() {
  const { text, names: top, fusions: made, parents, asks } = summarize();
  if (top.length < 2) return;
  const run = ++crystalRun;
  flags.crystallized = true;
  $('#go-btn').classList.remove('nudge');
  const title = $('#result-title');
  const box = $('#result-prompt');
  title.textContent = 'まとめています…';
  title.classList.add('thinking');
  const tail = `\n\n${text}\n\nこのイメージをヒントに、最初の一歩を一緒に考えてください。\nまず、私の好みや状況を知るための質問を2〜3個してください。`;
  box.value = `…${tail}`;
  syncLinks();
  openOverlay('#result');
  updateChrome();
  const res = await brain.crystallize({ summary: text, names: top, fusions: made, parents, asks });
  if (run !== crystalRun) return;
  title.classList.remove('thinking');
  title.textContent = res.title;
  box.value = `${res.wish}${tail}`;
  syncLinks();
  save();
}

function syncLinks() {
  const q = encodeURIComponent($('#result-prompt').value);
  $('#open-claude').href = `https://claude.ai/new?q=${q}`;
  $('#open-chatgpt').href = `https://chatgpt.com/?q=${q}`;
}

async function copyPrompt() {
  const box = $('#result-prompt');
  try {
    await navigator.clipboard.writeText(box.value);
  } catch {
    box.select();
    document.execCommand('copy');
  }
  toast('コピーしました。お好きなAIに貼りつけてどうぞ');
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
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const coarse = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
let gpu = { ok: false };
let builtin = 'unavailable'; // ブラウザ内蔵AIの状態
let selectedModel = null;

let bridge = null; // MCPサーバーから開いたとき: つないだAIの様子
const usable = (m) => !!m && (m.kind === 'remote' ? !!bridge : m.kind === 'builtin' ? builtin !== 'unavailable' : gpu.ok);
/** いちばん早く使える頭脳を選ぶ: 内蔵AI（ダウンロード不要）→ ダウンロード型 */
function defaultModel() {
  if (bridge) return 'remote';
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
  if (!options.length) warn.textContent = 'このブラウザでは端末内のAIを使えません（WebGPU・ブラウザ内蔵AIのどちらにも非対応）。「たねモード」（あらかじめ用意した連想のたね）で遊べます。最新のChrome・Edge・Safariでお試しください。';
  else if (st.state === 'error') warn.textContent = `読み込みに失敗しました。通信環境や空き容量を確認するか、別の種類でお試しください。（${st.message}）`;
  const sel = modelByKey(selectedModel);
  const inUse = st.state === 'ready' && brain.modelKey === selectedModel;
  const loadBtn = $('#ai-load');
  loadBtn.disabled = !usable(sel) || st.state === 'loading' || inUse;
  loadBtn.textContent = st.state === 'loading' ? '準備中…' : inUse ? '使用中です' : sel?.kind === 'remote' || (sel?.kind === 'builtin' && builtin === 'available') ? 'このAIを使う' : 'このAIを読み込む';
  $('#ai-remote-note').hidden = !bridge;
  $('#ai-own-link').hidden = !!bridge;
  $('#ai-remote-note').textContent = !bridge ? '' : brain.ai?.listening ? 'つないだAIが待ち受けています。なぞると、AIが考えた言葉が出ます。'
    : brain.ai?.present ? 'つないだAIは、いま考え中です。'
    : 'つないだAIがお休み中です（そのあいだは、たねモードの言葉が出ます）。AIの画面で「キッカケの続き」と声をかけると、また待ち受けます。';
  if (bridge) $('#ai-remote-note').textContent += ' 「自分のAI」を使っているあいだは、画面の言葉とひとこと指示がそのAI（とその提供元）に送られます。';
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
    : st.state === 'ready' ? `AI：${st.label}`
    : st.state === 'error' ? 'AI読み込み失敗'
    : 'たねモード';
  if (st.state === 'ready' && was !== 'ready') toast(st.kind === 'remote' ? '自分のAIにつながりました' : st.kind === 'builtin' ? 'ブラウザ内蔵AIの準備ができました' : 'ブラウザ内AIの準備ができました');
  if (st.state === 'ready' && was !== 'ready') syncCanvasSoon();
  $('#handoff-btn').hidden = !(st.state === 'ready' && st.kind === 'remote');
  $('#privacy-note').textContent = st.state === 'ready' && st.kind === 'remote'
    ? '「自分のAI」を使っているあいだは、画面の言葉とひとこと指示が、つないだAI（とその提供元）に送られます。'
    : 'すべてあなたのブラウザの中だけで動きます。描いた内容はどこにも送信されません。';
  if (st.state === 'error') toast('AIを読み込めませんでした。たねモードで続けられます');
  if (!$('#ai-sheet').hidden) renderModels();
};

$('#ai-chip').addEventListener('click', () => { renderModels(); openOverlay('#ai-sheet'); });
$('#ai-load').addEventListener('click', () => { startLoad(selectedModel); renderModels(); });
$('#ai-off').addEventListener('click', async () => { localStorage.setItem(STORE.model, 'off'); await brain.unload(); renderModels(); });
$('#help-btn').addEventListener('click', () => openOverlay('#intro'));
$('#fit-btn').addEventListener('click', fitView);
$('#undo-btn').addEventListener('click', undo);
$('#reset-btn').addEventListener('click', reset);
$('#go-btn').addEventListener('click', crystallize);
$('#again-btn').addEventListener('click', crystallize);
$('#copy-btn').addEventListener('click', copyPrompt);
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
  toast(why === 'away' ? 'つないだAIがお休み中なので、たねモードの言葉を出しました'
    : why === 'timeout' ? 'AIの返事が間に合わなかったので、たねモードの言葉を出しました'
    : 'AIにつながらなかったので、たねモードの言葉を出しました');
};
$('#result-prompt').addEventListener('input', syncLinks);
$('#intro-seed').addEventListener('click', () => closeOverlay($('#intro')));
$('#intro-ai').addEventListener('click', () => { closeOverlay($('#intro')); renderModels(); openOverlay('#ai-sheet'); });

// ---------- boot ----------
async function boot() {
  load();
  applyView();
  render();
  // 前回と画面サイズが違って見切れているときは、全体が入るように合わせる
  const seenNodes = state.nodes.filter((n) => { const p = toScreen(n); return p.x > 30 && p.x < innerWidth - 30 && p.y > 60 && p.y < innerHeight - 110; });
  if (state.nodes.length && seenNodes.length < state.nodes.length * 0.6) fitView();
  [gpu, builtin, bridge] = await Promise.all([Brain.gpu(), Brain.builtin(), Brain.bridge()]);
  const saved = localStorage.getItem(STORE.model); // 'off' = たねモードを選んだ
  selectedModel = usable(modelByKey(saved)) ? saved : defaultModel();
  $('#intro-ai').hidden = !MODELS.some(usable);
  // 既定はAIなしの「たねモード」。AIは、前に自分で選んだときだけ自動で起動する
  // MCPサーバーから開いたときは、つないだAIを使う（自分で別のものを選んだときを除く）
  if (bridge && (!saved || saved === 'remote')) brain.load('remote');
  else if (usable(modelByKey(saved))) brain.load(saved);
  if (!localStorage.getItem(STORE.seen)) { localStorage.setItem(STORE.seen, '1'); openOverlay('#intro'); }
}
boot();

window.kikkake = { state, view, brain, render };
