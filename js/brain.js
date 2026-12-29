// Brain: 連想を生む窓口。4つの頭脳を同じインターフェースで扱う
//   remote  : 自分のAI（Claude Code など）。MCPサーバー (mcp/server.mjs) 経由で、つないだAIが考える
//   builtin : ブラウザ内蔵AI (Chrome などの Prompt API)。ダウンロード不要でいちばん早い
//   webllm  : WebLLM (WebGPU) でモデルをダウンロードして端末上で実行
//   seed    : AIなし（辞書の言葉のネットワークをたどる。seeds.js / lexicon.js）
import { seedSpawn, seedDeepen, seedFuse, seedRelate, seedCrystal, seedGuide, seedAround, seedRemake, emojiFor } from './seeds.js?v=16';

const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
const PARALLEL = 10; // モデルのダウンロード並列数（WebLLM標準の4より回線を使い切れる）
const LANGS = { expectedInputs: [{ type: 'text', languages: ['ja'] }], expectedOutputs: [{ type: 'text', languages: ['ja'] }] };

// WebLLMの標準リストにない、日本語特化の小型モデル（Sakana AI / Apache-2.0）
const TINY_SWALLOW = 'TinySwallow-1.5B-Instruct-q4f32_1-MLC';
const CUSTOM_MODELS = [
  { model: 'https://huggingface.co/SakanaAI/TinySwallow-1.5B-Instruct-q4f32_1-MLC', model_id: TINY_SWALLOW, libOf: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC', low_resource_required: true, vram_required_MB: 1888.97, overrides: { context_window_size: 4096 } },
];

// 実機で比べて選んだもの。f16: shader-f16 対応GPU向け / f32: 非対応GPU向けの代替
export const MODELS = [
  { key: 'builtin', kind: 'builtin', label: 'ブラウザ内蔵', size: 'ダウンロード不要', note: 'いちばん早い。ブラウザに入っているAIを使います' },
  { key: 'light', kind: 'webllm', label: 'かるい', size: '約600MB', note: 'スマホ向け。たまに言葉が崩れます', f16: 'gemma3-1b-it-q4f16_1-MLC', f32: TINY_SWALLOW },
  { key: 'standard', kind: 'webllm', label: 'ふつう', size: '約870MB', note: '日本語が自然', f16: TINY_SWALLOW, f32: TINY_SWALLOW },
  { key: 'rich', kind: 'webllm', label: 'しっかり', size: '約1.5GB', note: '形式がいちばん安定。そのぶん時間がかかります', f16: 'gemma-2-2b-jpn-it-q4f16_1-MLC', f32: 'gemma-2-2b-jpn-it-q4f32_1-MLC' },
];
// MCPサーバーからこのページを開いたときだけ選べる
export const REMOTE = { key: 'remote', kind: 'remote', label: '自分のAI', size: 'MCPで接続', note: 'つないだAI（Claude Code など）が考えます。ダウンロード不要' };
MODELS.unshift(REMOTE);
export const modelByKey = (key) => MODELS.find((m) => m.key === key);

const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/u;
const norm = (s) => s.replace(/[\s　・、。]/g, '');

function cleanText(s) {
  return s
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/\*\*/g, '');
}

function cleanName(s, max) {
  let t = s
    .replace(/^[\s\-*・•]+/, '')
    .replace(/^[0-9０-９]+(?:\s*[.)）:：、．]|\s+)\s*/, '') // 「1. 」「2) 」のような番号だけ。「1日だけの店」の数字は残す
    .replace(/^[\s\-*・•.)）:：]+/, '')
    .replace(/[「」『』"'`【】\[\]()（）]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  t = t.replace(/[。、.,:：\-–—]+$/, '').trim();
  if (t.length > max) t = t.slice(0, max);
  return t;
}

const JA = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u;
const ODD = /[^\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}A-Za-z0-9０-９ー・×＆&!！?？〜～、。 　]/u;

/** 小さなモデルの崩れた出力（英単語まじり・記号・他言語）をはじく */
function looksJapanese(t) {
  if (!t || ODD.test(t)) return false;
  if (/[a-z]{2,}|[A-Za-z]{6,}/.test(t)) return false;
  return JA.test(t) || /^[A-Z0-9]{2,5}$/.test(t);
}

/** 「演奏演奏」のように、同じ言葉を2回つなげただけの名前（「ふわふわ」のような短いかなのくり返しは別） */
function doubled(name) {
  const m = name.match(/^(.{2,})\1$/u);
  return !!m && ([...m[1]].length >= 3 || /\p{sc=Han}/u.test(m[1]));
}

/** 「絵文字 名前」または「絵文字 名前｜説明」の1行をパース */
function parseItem(line) {
  let raw = line.trim();
  if (!raw) return null;
  const m = raw.match(EMOJI_RE);
  let emoji = null;
  if (m) { emoji = m[0]; raw = raw.replace(new RegExp(EMOJI_RE.source, 'gu'), ' ').replace(/[\uFE0F\u200D]/g, ''); }
  const [namePart, descPart] = raw.split(/[｜|]/);
  // 長すぎる名前は、途中で切らずに見送る（切ると「カボチャとシナモンのチーズケ」のように、言葉がこわれる）
  const name = cleanName(namePart || '', 99);
  if (name.length > 16) return null;
  if (!looksJapanese(name) || /^(絵文字|名前|出力|例|ルール|お題|ジャンル|はい|以下)/.test(name)) return null;
  if (!emoji && name.length > 12) return null; // 前置きの文章っぽい
  if (doubled(name)) return null;
  let desc = descPart ? cleanName(descPart.replace(/[`*#<>]/g, ''), 40) : undefined;
  if (desc && !looksJapanese(desc)) desc = undefined;
  return { emoji: emoji || emojiFor(name), name, desc };
}

const RULES = `ルール:
- 1行に1つ、「絵文字 名前」の形式で書く
- 名前は必ず日本語の名詞で、10文字以内（英語は使わない）
- 説明・番号・前置きは書かない`;

// 小さなモデルでも形式が安定するよう、会話形式でお手本を見せる（few-shot）
const chat = (...turns) => turns.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));

// お手本に出した言葉は、そのまま返ってきても採用しない
const SHOT_WORDS = ['風鈴', 'スイカ割り', '花火大会', 'ランドセル', '放課後の教室', '弾き語りライブ', '夜のプレイリスト', 'ピアノの練習', 'スパイスカレー作り', 'キャンプのカレー', 'カレー屋めぐり', 'カレーの屋台', '激辛カレー選手権', 'カレー食べくらべ',
  'ジグソーパズル', 'クッキー作り', '映画マラソン', '天体観測', 'ピアノ教室', '写真さんぽ', '近所の銭湯めぐり', '無料の足湯', 'おうちで入浴剤', '思い出スライド上映', '昔ながらの駄菓子屋', '縁日ごっこ'];

// テーマつきで頼むときに、多めに頼む数（2にしても、足りない回は減らなかった）
const SPARE = 1;
// テーマつきで頼むときに、「使わない言葉」として渡す数（画面の新しいほうから）
const AVOID_THEMED = 30;

export const PROMPTS = {
  spawn: ({ mood, domain, avoid, n }) => chat(
    `連想ゲームです。お題とジャンルから思い浮かぶ、絵に描ける具体的なモノ・場所・できごとを答えてください。

${RULES}

お題: にぎやか・あそび心
ジャンル: 夏
3つ`,
    '🎐 風鈴\n🍉 スイカ割り\n🎆 花火大会',
    'お題: ふりかえる・なつかしさ\nジャンル: 学校\n2つ',
    '🎒 ランドセル\n🏫 放課後の教室',
    `お題: ${mood}\nジャンル: ${domain}${avoid.length ? `\n使わない言葉: ${avoid.join('、')}` : ''}\n${n}つ`,
  ),

  // テーマを置いたあとのスワイプ。テーマを主役（リクエスト）にして、なぞった気分は味つけにとどめる。
  // 小さなAIは「気分: 空を見上げる・未来・夢」のように言葉が並ぶと、そちらに引っぱられる（「企画のネタ」に「ロケット開発」）。
  // そこで気分は1語だけにして、数のあとに小さく添える。ぼんやりしたリクエストのお手本も1つ見せる。
  // お手本の数は、どれも3つにそろえる（「2つ（気分は「なつかしさ」）」のお手本があると、なつかしさのときに2つしか返さないことがある）
  themed: ({ theme, flavor = '', avoid, n }) => {
    const tail = (k, f) => `${k}つ${f ? `（気分は「${f}」）` : ''}`;
    return chat(
      `連想ゲームです。リクエストに合う、絵に描ける具体的なモノ・場所・できごとを答えてください。「気分」は選ぶときの味つけです。リクエストから離れないでください。

${RULES}

リクエスト: 雨の日に家でできること
${tail(3, 'あそび心')}`,
      '🧩 ジグソーパズル\n🍪 クッキー作り\n🎬 映画マラソン',
      `リクエスト: 何か新しい趣味を始めたい\n${tail(3, '夢')}`,
      '🔭 天体観測\n🎹 ピアノ教室\n📷 写真さんぽ',
      `リクエスト: 文化祭の出し物を考えたい\n${tail(3, 'なつかしさ')}`,
      '🎞️ 思い出スライド上映\n🍡 昔ながらの駄菓子屋\n🎪 縁日ごっこ',
      `リクエスト: ${theme}${avoid.length ? `\n使わない言葉: ${avoid.join('、')}` : ''}\n${tail(n, flavor)}`,
    );
  },

  // タップ。テーマがあるときは「考えていること」として添える。
  // 添えないと、小さなAIは言葉だけを見て答える（「還暦祝い」で「花束」→ お悔やみの供花、「カフェの新メニュー」で「マロンラテ」→ 冬のカフェ巡り）
  deepen: ({ name, lineage, avoid, n, theme = '' }) => {
    const ask = `「${name}」を具体的に${n}つ${lineage.length ? `\n（${lineage.join(' → ')} → ${name} という流れ）` : ''}${avoid.length ? `\n使わない言葉: ${avoid.join('、')}` : ''}`;
    const head = `言葉をもっと具体的にするゲームです。言われたものの、具体的な種類・場面・楽しみ方を答えてください。${theme ? '「考えていること」があるときは、それに役立つものにしてください。' : ''}

${RULES}

「音楽」を具体的に3つ`;
    const shots = ['🎸 弾き語りライブ\n🎧 夜のプレイリスト\n🎹 ピアノの練習', '「カレー」を具体的に3つ', '🍛 スパイスカレー作り\n🏕️ キャンプのカレー\n🥄 カレー屋めぐり'];
    if (!theme) return chat(head, ...shots, ask);
    return chat(head, ...shots, '考えていること: 文化祭の出し物\n「カレー」を具体的に3つ', '🍛 カレーの屋台\n🌶️ 激辛カレー選手権\n🥄 カレー食べくらべ', `考えていること: ${theme}\n${ask}`);
  },

  // 長押しのひとこと指示。focus: 指示をつけた言葉 / around: 近くにある言葉
  guide: ({ text, focus, around, avoid, n }) => chat(
    `連想ゲームです。リクエストに合う、絵に描ける具体的なモノ・場所・できごとを答えてください。

${RULES}

リクエスト: 雨の日に家でできること
3つ`,
    '🧩 ジグソーパズル\n🍪 クッキー作り\n🎬 映画マラソン',
    'もとの言葉: 温泉\n近くにある言葉: ねこ、冬\nリクエスト: もっと安く楽しみたい\n3つ',
    '🛁 近所の銭湯めぐり\n🦶 無料の足湯\n🧖 おうちで入浴剤',
    `${focus ? `もとの言葉: ${focus}\n` : ''}${around.length ? `近くにある言葉: ${around.join('、')}\n` : ''}リクエスト: ${text}${avoid.length ? `\n使わない言葉: ${avoid.join('、')}` : ''}\n${n}つ`,
  ),

  fuse: ({ names }) => chat(
    `いくつかのものを全部組み合わせて、新しくてワクワクするアイデアを1つ考えるゲームです。

出力は1行だけ、「絵文字 アイデア名｜ひとこと説明」の形式。アイデア名は12文字以内、説明は30文字以内。

「コーヒー」と「星空」`,
    '☕ 星見カフェ｜星を眺めながら一杯を楽しむ夜だけのカフェ',
    '「ねこ」と「図書館」と「雨の日」',
    '🐈 ねこ司書の雨宿り｜雨の日だけ開く、ねこが本を選んでくれる図書館',
    names.map((x) => `「${x}」`).join('と'),
  ),

  relate: ({ a, b }) => chat(
    `2つのものをつなぐ関係を、15文字以内の短い一言で答えるゲームです。出力はその一言だけ。

「コーヒー」と「本」`,
    '読書のおとも',
    '「海」と「ギター」',
    '波音とセッション',
    '「ねこ」と「こたつ」',
    '冬の特等席',
    `「${a}」と「${b}」`,
  ),

  // テーマがあるとき: テーマについての相談として書く（囲んでできたアイデアの話にそれない）
  crystallizeThemed: ({ summary, theme }) => chat(
    `ある人が、あるテーマについて考えながら、頭に浮かべたイメージの断片があります。そのテーマについて、その人がAIアシスタントに相談したいことを1つ書いてください。
テーマからそれないこと。イメージの断片は、テーマを考えるための材料として使います。

出力は2行だけ。
1行目: タイトル（20文字以内）
2行目: 「〜したいです。」で終わる、テーマについてやりたいことの説明（80文字以内）

テーマ: 友だちの誕生日プレゼント

イメージの断片:
【テーマ】
・友だちの誕生日プレゼント

【いま頭に浮かんでいるイメージ】
・手紙
・写真（→ アルバム）

【組み合わせて生まれたアイデア】
・手紙 × アルバム → 思い出ブック：写真にひとことを添えた一冊`,
    '友だちへの誕生日プレゼント選び\n友だちの誕生日プレゼントとして、写真と手紙をまとめた思い出ブックを贈る準備を進めたいです。',
    `テーマ: ${theme}\n\nイメージの断片:\n${summary}`,
  ),

  crystallize: ({ summary }) => chat(
    `ある人が頭に浮かべたイメージの断片から、その人がAIアシスタントと一緒にやってみると楽しそうなことを1つ提案してください。

出力は2行だけ。
1行目: タイトル（20文字以内）
2行目: 「〜したいです。」で終わる、やりたいことの説明（80文字以内）

イメージの断片:
【いま頭に浮かんでいるイメージ】
・コーヒー（→ ハンドドリップ）
・星空

【組み合わせて生まれたアイデア】
・コーヒー × 星空 → 星見カフェ：星を眺めながら一杯を楽しむ夜だけのカフェ`,
    '週末の星見カフェ計画\n星空の下でコーヒーを楽しむ小さなイベントを、友だちと開く計画を立てたいです。',
    `イメージの断片:\n${summary}`,
  ),
};

export class Brain {
  constructor() {
    this.mode = 'seed'; // 'seed' | 'llm' | 'remote'
    this.kind = null; // 'builtin' | 'webllm' | 'remote'
    this.events = null; // 自分のAI: MCPサーバーからの通知
    this.ai = null; // 自分のAI: { present, listening, client }
    this.onRemoteAdd = () => {}; // AIが自分から言葉を足したとき
    this.onFallback = () => {}; // AIが答えられず、辞書の言葉で埋めたとき
    this.engine = null; // WebLLM
    this.root = null; // 内蔵AIを起こしたままにしておくセッション
    this.sessions = new Map(); // 内蔵AI: お手本つきセッション（タスクごと）
    this.modelId = null;
    this.modelKey = null;
    this.loadSeq = 0;
    this.queue = Promise.resolve();
    this.onStatus = () => {};
    this.status = { state: 'seed' }; // seed | loading | ready | error
  }

  static async gpu() {
    if (!('gpu' in navigator)) return { ok: false };
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return { ok: false };
      return { ok: true, f16: adapter.features.has('shader-f16') };
    } catch {
      return { ok: false };
    }
  }

  /** ブラウザ内蔵AIの状態: 'available' | 'downloadable' | 'downloading' | 'unavailable' */
  static async builtin() {
    try {
      if (!('LanguageModel' in self)) return 'unavailable';
      return await self.LanguageModel.availability(LANGS);
    } catch {
      return 'unavailable';
    }
  }

  /** MCPサーバー (mcp/server.mjs) がこのページを配信しているか。していれば、つないだAIの様子を返す */
  static async bridge() {
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
    try {
      const r = await fetch('/api/hello', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      return j?.app === 'kikkake' ? j : null;
    } catch {
      return null;
    }
  }

  _set(status) { this.status = status; this.onStatus(status); }

  async load(modelKey) {
    const model = modelByKey(modelKey) || modelByKey('standard');
    const seq = ++this.loadSeq;
    const set = (extra) => { if (seq === this.loadSeq) this._set({ state: 'loading', label: model.label, kind: model.kind, ...extra }); };
    set({ phase: 'start', progress: 0 });
    try {
      await this._release();
      if (model.kind === 'remote') await this._loadRemote();
      else if (model.kind === 'builtin') await this._loadBuiltin(set);
      else await this._loadWebLLM(model, set);
      if (seq !== this.loadSeq) return false;
      this.modelKey = model.key;
      this.kind = model.kind;
      this.mode = model.kind === 'remote' ? 'remote' : 'llm';
      this._set({ state: 'ready', label: model.label, kind: model.kind, modelId: this.modelId, ai: this.ai });
      return true;
    } catch (e) {
      if (seq !== this.loadSeq) return false;
      console.error('[kikkake] model load failed', e);
      await this._release();
      this._set({ state: 'error', message: String(e?.message || e) });
      return false;
    }
  }

  async unload() {
    this.loadSeq++;
    await this._release();
    this._set({ state: 'seed' });
  }

  async _release() {
    this.mode = 'seed';
    this.kind = null;
    this.modelKey = null;
    this.modelId = null;
    this.events?.close();
    this.events = null;
    this.ai = null;
    const e = this.engine;
    this.engine = null;
    if (e) { try { await e.unload(); } catch {} }
    for (const s of [this.root, ...this.sessions.values()]) { try { s?.destroy(); } catch {} }
    this.root = null;
    this.sessions.clear();
  }

  // ---------- 自分のAI（MCP） ----------
  async _loadRemote() {
    const hello = await Brain.bridge();
    if (!hello) throw new Error('MCPサーバーにつながりません');
    this.ai = hello.ai;
    this.modelId = 'remote';
    const es = new EventSource('/api/events');
    this.events = es;
    es.addEventListener('ai', (e) => { // AIが待ち受けているかどうか
      if (this.events !== es) return;
      this.ai = JSON.parse(e.data);
      if (this.mode === 'remote') this._set({ ...this.status, ai: this.ai });
    });
    es.addEventListener('add', (e) => { if (this.events === es) this.onRemoteAdd(JSON.parse(e.data)); });
    es.onerror = () => { // サーバーが止まった（AIとの会話を閉じた）
      if (this.events !== es || !this.ai?.present) return;
      this.ai = { present: false, listening: false };
      if (this.mode === 'remote') this._set({ ...this.status, ai: this.ai });
    };
  }

  /** つないだAIに1件たのむ。答えられないとき（席を外している・時間切れ）は null */
  async _ask(kind, payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000); // ふつうはサーバーが先に時間切れを返す
    try {
      const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, ...payload }), signal: ctrl.signal });
      const j = await r.json();
      if (!r.ok || j.fallback) { this.onFallback(j.fallback || 'error'); return null; }
      return j;
    } catch (e) {
      this.onFallback('error');
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** つないだAIに言葉を n 個たのむ。届いたぶんだけ onItem に渡して返す */
  async _askItems(kind, payload, n, avoid, onItem) {
    const res = await this._ask(kind, { ...payload, n });
    const taken = new Set(avoid.filter(Boolean).map(norm));
    const got = [];
    for (const it of res?.items || []) {
      const name = cleanName(String(it.name || ''), 16);
      if (!name || taken.has(norm(name)) || got.length >= n) continue;
      taken.add(norm(name));
      const item = { emoji: String(it.emoji || '').match(EMOJI_RE)?.[0] || emojiFor(name), name, desc: it.desc ? cleanName(String(it.desc), 40) : undefined };
      got.push(item);
      onItem(item);
    }
    return got;
  }

  /** いまのキャンバスの中身を、つないだAIが読めるように預ける */
  syncCanvas(snapshot) {
    if (this.mode !== 'remote') return;
    fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot) }).catch(() => {});
  }

  /** 「キッカケにする」でできた依頼文を、つないだAIにそのまま渡す。AIが待ち受け中なら true */
  async handoff(title, prompt) {
    const r = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, prompt }) });
    if (!r.ok) throw new Error('handoff failed');
    return (await r.json()).listening;
  }

  // ---------- ブラウザ内蔵AI ----------
  async _loadBuiltin(set) {
    if (!('LanguageModel' in self)) throw new Error('このブラウザには内蔵AIがありません');
    set({ phase: 'warmup' });
    this.root = await self.LanguageModel.create({
      ...LANGS,
      monitor: (m) => m.addEventListener('downloadprogress', (e) => {
        if (e.loaded > 0 && e.loaded < 1) set({ phase: 'download', progress: e.loaded });
        else set({ phase: 'warmup' });
      }),
    });
    this.modelId = 'builtin';
  }

  async _chatBuiltin(messages, { maxTokens, onText }) {
    const shots = messages.slice(0, -1);
    const key = shots.map((m) => m.content).join('\u0001');
    let base = this.sessions.get(key);
    if (!base) {
      base = await self.LanguageModel.create({ ...LANGS, initialPrompts: shots });
      this.sessions.set(key, base);
    }
    const session = await base.clone(); // 毎回まっさらな続きから
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 60000);
    let text = '';
    try {
      for await (const chunk of session.promptStreaming(messages.at(-1).content, { signal: ac.signal })) {
        text += chunk;
        if ((onText && onText(cleanText(text)) === true) || text.length > maxTokens * 4) { ac.abort(); break; }
      }
    } catch (e) {
      if (e?.name !== 'AbortError') throw e;
    } finally {
      clearTimeout(timer);
      try { session.destroy(); } catch {}
    }
    return cleanText(text);
  }

  // ---------- WebLLM ----------
  async _loadWebLLM(model, set) {
    const gpu = await Brain.gpu();
    if (!gpu.ok) throw new Error('このブラウザではWebGPUが使えません');
    const id = gpu.f16 ? model.f16 : model.f32;
    const webllm = await import(/* @vite-ignore */ WEBLLM_URL);
    const prebuilt = webllm.prebuiltAppConfig;
    const appConfig = {
      ...prebuilt,
      model_list: [
        ...prebuilt.model_list,
        ...CUSTOM_MODELS.map(({ libOf, ...m }) => ({ ...m, model_lib: prebuilt.model_list.find((x) => x.model_id === libOf).model_lib })),
      ],
    };
    let prefetched = false;
    try {
      await this._prefetch(appConfig.model_list.find((m) => m.model_id === id), set);
      prefetched = true;
    } catch (e) {
      console.warn('[kikkake] 並列ダウンロードに失敗。WebLLM標準の取得に切り替えます', e);
    }
    set({ phase: 'init', progress: 1 });
    this.engine = await webllm.CreateMLCEngine(id, {
      appConfig,
      initProgressCallback: (r) => { if (!prefetched && r.progress < 1) set({ phase: 'download', progress: r.progress || 0 }); },
    });
    this.modelId = id;
  }

  /**
   * モデルの重みを先にブラウザのキャッシュへ並列ダウンロードする。
   * WebLLMと同じ保存先 (Cache API "webllm/model"、キーはURL) に入れるので、あとの読み込みはキャッシュから一瞬で終わる。
   */
  async _prefetch(rec, set) {
    let base = rec.model.replace(/\/+$/, '');
    base = /\/resolve\//.test(base) ? `${base}/` : `${base}/resolve/main/`;
    const cache = await caches.open('webllm/model');
    const manifestUrl = `${base}tensor-cache.json`;
    let text;
    const hit = await cache.match(manifestUrl);
    if (hit) {
      text = await hit.text();
    } else {
      let res = await fetch(manifestUrl);
      if (!res.ok) res = await fetch(`${base}ndarray-cache.json`); // 古い配布形式の名前
      if (!res.ok) throw new Error(`モデル情報を取得できません (${res.status})`);
      text = await res.text();
      await cache.put(manifestUrl, new Response(text, { headers: { 'content-type': 'application/json' } }));
    }
    const records = JSON.parse(text).records;
    const total = records.reduce((sum, r) => sum + r.nbytes, 0);
    const have = new Set((await cache.keys()).map((r) => r.url));
    const todo = records.filter((r) => !have.has(base + r.dataPath)).sort((x, y) => y.nbytes - x.nbytes);
    if (!todo.length) return;
    let loaded = total - todo.reduce((sum, r) => sum + r.nbytes, 0);

    // 直近10秒の速度から残り時間を見積もる
    const samples = [{ t: performance.now(), b: loaded }];
    let lastReport = 0;
    const report = (force) => {
      const now = performance.now();
      if (!force && now - lastReport < 250) return;
      lastReport = now;
      samples.push({ t: now, b: loaded });
      while (samples.length > 2 && now - samples[0].t > 10000) samples.shift();
      const dt = (now - samples[0].t) / 1000;
      const speed = dt > 2 ? (loaded - samples[0].b) / dt : 0;
      set({ phase: 'download', progress: loaded / total, loadedMB: Math.round(loaded / 1e6), totalMB: Math.round(total / 1e6), eta: speed > 0 ? Math.round((total - loaded) / speed) : null });
    };
    report(true);

    const fetchOne = async (r) => {
      const url = base + r.dataPath;
      for (let attempt = 0; ; attempt++) {
        let got = 0;
        try {
          const res = await fetch(url);
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
          const reader = res.body.getReader();
          const chunks = [];
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            got += value.byteLength;
            loaded += value.byteLength;
            report(false);
          }
          await cache.put(url, new Response(new Blob(chunks), { headers: { 'content-type': 'application/octet-stream', 'content-length': String(got) } }));
          return;
        } catch (e) {
          loaded -= got;
          if (attempt >= 2) throw e;
          await delay(800 * (attempt + 1));
        }
      }
    };
    let next = 0;
    const worker = async () => { while (next < todo.length) await fetchOne(todo[next++]); };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker));
    report(true);
  }

  /** LLM呼び出しを直列化する */
  _enqueue(job) {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * @param {{role:string, content:string}[]} messages 最後の1件が今回の入力、それより前はお手本
   * @param {{maxTokens?:number, temperature?:number, onText?:(text:string)=>boolean|void}} opts
   *   onText が true を返したら生成を打ち切る
   */
  async _chat(messages, { maxTokens = 80, temperature = 0.8, topP = 0.92, onText } = {}) {
    if (this.kind === 'builtin') return this._chatBuiltin(messages, { maxTokens, onText });
    const engine = this.engine;
    if (!engine) throw new Error('no engine');
    const req = {
      messages,
      stream: true,
      temperature,
      top_p: topP,
      max_tokens: maxTokens,
    };
    if (/^Qwen3/.test(this.modelId)) req.extra_body = { enable_thinking: false };
    let text = '';
    let stopped = false;
    const timer = setTimeout(() => { stopped = true; try { engine.interruptGenerate(); } catch {} }, 60000);
    try {
      const stream = await engine.chat.completions.create(req);
      for await (const chunk of stream) {
        const d = chunk.choices?.[0]?.delta?.content || '';
        if (!d || stopped) continue;
        text += d;
        if (onText && onText(cleanText(text)) === true) {
          stopped = true;
          try { engine.interruptGenerate(); } catch {}
        }
      }
    } finally {
      clearTimeout(timer);
    }
    return cleanText(text);
  }

  /** 行ごとにアイテムを取り出しながら最大n個まで受け取る */
  async _items(prompt, n, avoid, onItem, maxTokens) {
    const taken = new Set([...avoid, ...SHOT_WORDS].map(norm));
    const got = [];
    let consumed = 0;
    const feed = (text, final) => {
      const lines = text.split('\n');
      const upto = final ? lines.length : lines.length - 1;
      for (; consumed < upto && got.length < n; consumed++) {
        const item = parseItem(lines[consumed]);
        if (!item || taken.has(norm(item.name))) continue;
        taken.add(norm(item.name));
        got.push(item);
        onItem(item);
      }
      return got.length >= n;
    };
    const text = await this._chat(prompt, { maxTokens, onText: (t) => feed(t, false) });
    feed(text, true);
    return got;
  }

  /** スワイプ → n個の連想 */
  spawn({ mood, flavor = '', domain, domains, avoid, n, theme = '' }, onItem) {
    const fill = (got) => {
      // AIがテーマに答えたあとは、足りない分を辞書の言葉で埋めない。出た分だけ見せる
      // （辞書ではテーマを読み切れず、「何か新しいことを始めたい」に「ハグ」のような関係のない言葉がまじる）
      if (theme && got.length) return;
      const rest = seedSpawn(domains, n - got.length, [...avoid, ...got.map((g) => g.name)], theme, domain);
      rest.forEach(onItem);
    };
    if (this.mode === 'remote') return this._askItems('spawn', { mood, domain, theme, avoid: avoid.slice(-40) }, n, avoid, onItem).then(fill);
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      const got = [];
      try {
        if (theme) {
          // テーマがあるときは、ジャンルの欄に入れるのではなく、長押しのひとこと指示と同じ「リクエスト」として頼む。
          // 小さなAIは画面にもうある言葉をくり返すことがあり、その分は使えない。そこで1つ多めに頼んで先に出た分を使い
          // （そろったら、そこで打ち切る）、それでも足りないときは、もう1回だけ頼み直す
          for (let round = 0; round < 2 && got.length < n; round++) {
            const need = n - got.length;
            const skip = [...avoid, ...got.map((g) => g.name)];
            got.push(...await this._items(PROMPTS.themed({ theme, flavor, avoid: skip.slice(-AVOID_THEMED), n: need + SPARE }), need, [...skip, theme], onItem, 30 * (need + SPARE)));
          }
        } else {
          got.push(...await this._items(PROMPTS.spawn({ mood, domain, avoid: avoid.slice(-12), n }), n, avoid, onItem, 30 * n));
        }
      } catch (e) { console.warn('[kikkake] spawn fallback', e); }
      fill(got);
    });
  }

  /** タップ → n個の深掘り */
  deepen({ name, lineage, avoid, n, theme = '', asks = [] }, onItem) {
    const fill = (got) => {
      const rest = seedDeepen(name, n - got.length, [...avoid, ...got.map((g) => g.name)], lineage, { theme });
      rest.forEach(onItem);
    };
    if (this.mode === 'remote') return this._askItems('deepen', { name, lineage, theme, asks, avoid: avoid.slice(-40) }, n, [...avoid, name], onItem).then(fill);
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      let got = [];
      try {
        got = await this._items(PROMPTS.deepen({ name, lineage: lineage.filter((l) => l !== theme), avoid: avoid.slice(-12), n, theme }), n, theme ? [...avoid, theme] : avoid, onItem, 30 * n);
      } catch (e) { console.warn('[kikkake] deepen fallback', e); }
      fill(got);
    });
  }

  /** 長押しのひとこと指示 → n個。text が空なら、近くの言葉だけを手がかりにする */
  guide({ text = '', focus = null, around = [], lineage = [], avoid, n, theme = '' }, onItem) {
    const fill = (got) => {
      // AIがひとことに答えたあとは、足りない分を辞書の言葉で埋めない（spawn と同じ。辞書では文を読み切れず、
      // 「新商品のキャッチコピー」に「キャッチ」（ボールを受ける）のような関係のない言葉がまじる）
      if (text && got.length) return;
      const rest = seedGuide({ text, focus, around, lineage, n: n - got.length, avoid: [...avoid, ...got.map((g) => g.name)] });
      rest.forEach(onItem);
    };
    if (this.mode === 'remote') return this._askItems('guide', { text, focus, around, lineage, theme, avoid: avoid.slice(-40) }, n, [...avoid, text, focus], onItem).then(fill);
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      let got = [];
      try {
        const prompt = PROMPTS.guide({ text: text || '近くにある言葉どうしをつなぐもの', focus, around, avoid: avoid.slice(-12), n });
        got = await this._items(prompt, n, [...avoid, text, focus, ...around].filter(Boolean), onItem, 30 * n);
      } catch (e) { console.warn('[kikkake] guide fallback', e); }
      fill(got);
    });
  }

  /** まわりと混ぜて深める → n個 */
  around({ name, around = [], lineage = [], avoid, n, theme = '', asks = [] }, onItem) {
    const fill = (got) => {
      const rest = seedAround({ name, around, lineage, n: n - got.length, avoid: [...avoid, ...got.map((g) => g.name)] });
      rest.forEach(onItem);
    };
    if (this.mode === 'remote') return this._askItems('around', { name, around, lineage, theme, asks, avoid: avoid.slice(-40) }, n, [...avoid, name], onItem).then(fill);
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      let got = [];
      try {
        const prompt = PROMPTS.guide({ text: `「${name}」と近くにある言葉を結びつけて、具体的に`, focus: name, around, avoid: avoid.slice(-12), n });
        got = await this._items(prompt, n, [...avoid, name, ...around], onItem, 30 * n);
      } catch (e) { console.warn('[kikkake] around fallback', e); }
      fill(got);
    });
  }

  /** まわりに合わせて作り直す → 置きかえる1個 */
  remake({ name, around = [], avoid, theme = '' }) {
    const fallback = () => seedRemake({ name, around, avoid });
    if (this.mode === 'remote') return this._askItems('remake', { name, around, theme, avoid: avoid.slice(-40) }, 1, [...avoid, name], () => {}).then((got) => got[0] || fallback());
    if (this.mode !== 'llm') return delay(350).then(fallback);
    return this._enqueue(async () => {
      try {
        const text = around.length ? `近くにある言葉と相性がよい、「${name}」とは別のもの` : `「${name}」に近いけれど別のもの`;
        const got = await this._items(PROMPTS.guide({ text, focus: null, around, avoid: [...avoid.slice(-12), name], n: 1 }), 1, [...avoid, name, ...around], () => {}, 30);
        if (got[0]) return got[0];
      } catch (e) { console.warn('[kikkake] remake fallback', e); }
      return fallback();
    });
  }

  /** 囲む → 1つの新しいアイデア */
  fuse({ members, theme = '' }) {
    if (this.mode === 'remote') return this._askItems('fuse', { names: members.map((m) => m.name), theme }, 1, [], () => {}).then((got) => got[0] || seedFuse(members, theme));
    if (this.mode !== 'llm') return delay(450).then(() => seedFuse(members, theme));
    return this._enqueue(async () => {
      try {
        const text = await this._chat(PROMPTS.fuse({ names: members.map((m) => m.name) }), { maxTokens: 70, onText: (t) => t.trimStart().includes('\n') });
        const line = text.split('\n').map((l) => l.trim()).find((l) => l);
        const item = line && parseItem(line);
        if (item) return item;
      } catch (e) { console.warn('[kikkake] fuse fallback', e); }
      return seedFuse(members, theme);
    });
  }

  /** つなぐ → 関係のひとこと */
  relate({ a, b }) {
    if (this.mode === 'remote') return this._ask('relate', { a, b }).then((res) => cleanName(String(res?.label || ''), 18) || seedRelate(a, b));
    if (this.mode !== 'llm') return delay(300).then(() => seedRelate(a, b));
    return this._enqueue(async () => {
      try {
        const text = await this._chat(PROMPTS.relate({ a, b }), { maxTokens: 28, temperature: 0.8, onText: (t) => t.trimStart().includes('\n') });
        const line = text.split('\n').map((l) => l.trim()).find((l) => l) || '';
        const label = cleanName(line.replace(/^.*(→|->)\s*/, ''), 18);
        if (looksJapanese(label)) return label;
      } catch (e) { console.warn('[kikkake] relate fallback', e); }
      return seedRelate(a, b);
    });
  }

  /** キッカケにする → タイトルと「やりたいこと」 */
  crystallize({ summary, names, fusions = [], parents = {}, asks = [], theme = '', variant = 0, touched = [] }) {
    const fallback = () => seedCrystal({ names, fusions, parents, asks, theme, variant, touched });
    // テーマがあるとき: 文の頭でテーマを伝え、最初の案の題名はテーマにする（AIなしと同じ形。「別の案にする」からは、AIのつけた題名）
    const themed = ({ title, wish }) => (!theme ? { title, wish } : {
      title: variant === 0 && [...theme].length <= 26 ? theme : title,
      wish: wish.includes(theme) ? wish : `テーマは「${theme}」です。${wish}`,
    });
    if (this.mode === 'remote' && names.length) {
      return this._ask('crystallize', { summary }).then((res) => {
        const title = cleanName(String(res?.title || ''), 26);
        const wish = String(res?.wish || '').trim().slice(0, 160);
        return title && wish.length >= 8 ? themed({ title, wish }) : fallback();
      });
    }
    if (this.mode !== 'llm' || !names.length) return delay(400).then(fallback);
    return this._enqueue(async () => {
      try {
        const text = await this._chat(theme ? PROMPTS.crystallizeThemed({ summary, theme }) : PROMPTS.crystallize({ summary }), { maxTokens: 140, temperature: 0.8 });
        const lines = text.split('\n').map((l) => l.replace(/^\s*(タイトル|1行目|2行目|説明|提案)\s*[:：]\s*/, '').trim()).filter(Boolean);
        const title = cleanName(lines[0] || '', 26);
        let wish = unquote((lines[1] || '').trim());
        wish = wishForm(wish);
        if (title && wish.length >= 8) {
          if (wish.length > 140) wish = wish.slice(0, 140);
          return themed({ title, wish });
        }
      } catch (e) { console.warn('[kikkake] crystallize fallback', e); }
      return fallback();
    });
  }
}

/** 「〜します。」で終わった答えを、頼んだ形の「〜したいです。」に直す（小さなAIは、ときどき言い切りで返す） */
/** 文の全体を包むかっこだけを外す（「「和洋の誘惑」シリーズで…」の先頭のかっこは、文の一部なので残す） */
function unquote(text) {
  const m = text.match(/^[「『"]([^「」『』"]*)[」』"]$/);
  return m ? m[1].trim() : text;
}

function wishForm(wish) {
  // 「〜を探しています。」は、そのままで頼みごとの文になる（「探していたいです。」にしない）
  return /たいです[。！!]?$/.test(wish) ? wish : wish.replace(/(?<!てい)ます[。！!]?$/, 'たいです。');
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export { cleanName, parseItem, wishForm, unquote }; // 点検用 (tools/check-seeds.mjs)
