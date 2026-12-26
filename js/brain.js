// Brain: ブラウザ内LLM (WebLLM / WebGPU) と、AIなしの「たねモード」を同じ窓口で扱う
import { seedSpawn, seedDeepen, seedFuse, emojiFor, pick, RELATIONS } from './seeds.js';

const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';

// 実機で比べて選んだ2つ。f16: shader-f16 対応GPU向け / f32: 非対応GPU向けの代替
export const MODELS = [
  { key: 'light', label: 'かるい', size: '約600MB', note: 'スマホ向け。たまに言葉が崩れます', f16: 'gemma3-1b-it-q4f16_1-MLC', f32: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC' },
  { key: 'rich', label: 'しっかり', size: '約1.5GB', note: 'おすすめ。日本語が得意（PC向け）', f16: 'gemma-2-2b-jpn-it-q4f16_1-MLC', f32: 'gemma-2-2b-jpn-it-q4f32_1-MLC' },
];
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
    .replace(/^[\s\-*・•\d.)）:：]+/, '')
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

/** 「絵文字 名前」または「絵文字 名前｜説明」の1行をパース */
function parseItem(line) {
  let raw = line.trim();
  if (!raw) return null;
  const m = raw.match(EMOJI_RE);
  let emoji = null;
  if (m) { emoji = m[0]; raw = raw.replace(new RegExp(EMOJI_RE.source, 'gu'), ' ').replace(/[\uFE0F\u200D]/g, ''); }
  const [namePart, descPart] = raw.split(/[｜|]/);
  const name = cleanName(namePart || '', 14);
  if (!looksJapanese(name) || /^(絵文字|名前|出力|例|ルール|お題|ジャンル|はい|以下)/.test(name)) return null;
  if (!emoji && name.length > 12) return null; // 前置きの文章っぽい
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
const SHOT_WORDS = ['風鈴', 'スイカ割り', '花火大会', 'ランドセル', '放課後の教室', '弾き語りライブ', '夜のプレイリスト', 'ピアノの練習', 'スパイスカレー作り', 'キャンプのカレー', 'カレー屋めぐり'];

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

  deepen: ({ name, lineage, avoid, n }) => chat(
    `言葉をもっと具体的にするゲームです。言われたものの、具体的な種類・場面・楽しみ方を答えてください。

${RULES}

「音楽」を具体的に3つ`,
    '🎸 弾き語りライブ\n🎧 夜のプレイリスト\n🎹 ピアノの練習',
    '「カレー」を具体的に3つ',
    '🍛 スパイスカレー作り\n🏕️ キャンプのカレー\n🥄 カレー屋めぐり',
    `「${name}」を具体的に${n}つ${lineage.length ? `\n（${lineage.join(' → ')} → ${name} という流れ）` : ''}${avoid.length ? `\n使わない言葉: ${avoid.join('、')}` : ''}`,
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
    this.mode = 'seed'; // 'seed' | 'llm'
    this.engine = null;
    this.modelId = null;
    this.modelKey = null;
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

  _set(status) { this.status = status; this.onStatus(status); }

  async load(modelKey) {
    const model = modelByKey(modelKey) || MODELS[1];
    this._set({ state: 'loading', progress: 0, label: model.label });
    try {
      const gpu = await Brain.gpu();
      if (!gpu.ok) throw new Error('このブラウザではWebGPUが使えません');
      const id = gpu.f16 ? model.f16 : model.f32;
      const webllm = await import(/* @vite-ignore */ WEBLLM_URL);
      if (this.engine) { try { await this.engine.unload(); } catch {} }
      this.mode = 'seed';
      this.engine = await webllm.CreateMLCEngine(id, {
        initProgressCallback: (r) => this._set({ state: 'loading', progress: r.progress || 0, label: model.label, text: r.text }),
      });
      this.modelId = id;
      this.modelKey = model.key;
      this.mode = 'llm';
      this._set({ state: 'ready', label: model.label, modelId: id });
      return true;
    } catch (e) {
      console.error('[kikkake] model load failed', e);
      this.mode = 'seed';
      this.engine = null;
      this._set({ state: 'error', message: String(e?.message || e) });
      return false;
    }
  }

  async unload() {
    this.mode = 'seed';
    const e = this.engine;
    this.engine = null;
    this.modelKey = null;
    this._set({ state: 'seed' });
    if (e) { try { await e.unload(); } catch {} }
  }

  /** LLM呼び出しを直列化する */
  _enqueue(job) {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * @param {{role:string, content:string}[]} messages
   * @param {{maxTokens?:number, temperature?:number, onText?:(text:string)=>boolean|void}} opts
   *   onText が true を返したら生成を打ち切る
   */
  async _chat(messages, { maxTokens = 80, temperature = 0.8, topP = 0.92, onText } = {}) {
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
  spawn({ mood, domain, domains, avoid, n }, onItem) {
    const fill = (got) => {
      const rest = seedSpawn(domains, n - got.length, [...avoid, ...got.map((g) => g.name)]);
      rest.forEach(onItem);
    };
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      let got = [];
      try {
        got = await this._items(PROMPTS.spawn({ mood, domain, avoid: avoid.slice(-12), n }), n, avoid, onItem, 30 * n);
      } catch (e) { console.warn('[kikkake] spawn fallback', e); }
      fill(got);
    });
  }

  /** タップ → n個の深掘り */
  deepen({ name, lineage, avoid, n }, onItem) {
    const fill = (got) => {
      const rest = seedDeepen(name, n - got.length, [...avoid, ...got.map((g) => g.name)]);
      rest.forEach(onItem);
    };
    if (this.mode !== 'llm') return delay(350).then(() => fill([]));
    return this._enqueue(async () => {
      let got = [];
      try {
        got = await this._items(PROMPTS.deepen({ name, lineage, avoid: avoid.slice(-12), n }), n, avoid, onItem, 30 * n);
      } catch (e) { console.warn('[kikkake] deepen fallback', e); }
      fill(got);
    });
  }

  /** 囲む → 1つの新しいアイデア */
  fuse({ members }) {
    if (this.mode !== 'llm') return delay(450).then(() => seedFuse(members));
    return this._enqueue(async () => {
      try {
        const text = await this._chat(PROMPTS.fuse({ names: members.map((m) => m.name) }), { maxTokens: 70, onText: (t) => t.trimStart().includes('\n') });
        const line = text.split('\n').map((l) => l.trim()).find((l) => l);
        const item = line && parseItem(line);
        if (item) return item;
      } catch (e) { console.warn('[kikkake] fuse fallback', e); }
      return seedFuse(members);
    });
  }

  /** つなぐ → 関係のひとこと */
  relate({ a, b }) {
    if (this.mode !== 'llm') return delay(300).then(() => pick(RELATIONS));
    return this._enqueue(async () => {
      try {
        const text = await this._chat(PROMPTS.relate({ a, b }), { maxTokens: 28, temperature: 0.8, onText: (t) => t.trimStart().includes('\n') });
        const line = text.split('\n').map((l) => l.trim()).find((l) => l) || '';
        const label = cleanName(line.replace(/^.*(→|->)\s*/, ''), 18);
        if (looksJapanese(label)) return label;
      } catch (e) { console.warn('[kikkake] relate fallback', e); }
      return pick(RELATIONS);
    });
  }

  /** キッカケにする → タイトルと「やりたいこと」 */
  crystallize({ summary, names }) {
    const fallback = () => ({
      title: `${names[0]}から始めるキッカケ`.slice(0, 26),
      wish: `${names.slice(0, 4).map((x) => `「${x}」`).join('')}から連想を広げて、自分らしい楽しみ方やアイデアを見つけたいです。`,
    });
    if (this.mode !== 'llm' || !names.length) return delay(400).then(fallback);
    return this._enqueue(async () => {
      try {
        const text = await this._chat(PROMPTS.crystallize({ summary }), { maxTokens: 140, temperature: 0.8 });
        const lines = text.split('\n').map((l) => l.replace(/^\s*(タイトル|1行目|2行目|説明|提案)\s*[:：]\s*/, '').trim()).filter(Boolean);
        const title = cleanName(lines[0] || '', 26);
        let wish = (lines[1] || '').replace(/^[「『"]|[」』"]$/g, '').trim();
        if (title && wish.length >= 8) {
          if (wish.length > 140) wish = wish.slice(0, 140);
          return { title, wish };
        }
      } catch (e) { console.warn('[kikkake] crystallize fallback', e); }
      return fallback();
    });
  }
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
