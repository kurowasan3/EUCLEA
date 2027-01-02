// 問題カタログ：問題管理表から書き出した data/*.json と、アプリ内蔵の自動判定問題をまとめて扱う
import { PROBLEMS as BUILTIN, cardById, problemById as builtinById, unitOf as builtinUnit } from './content.js';
import { retrievability, dueAt, TARGET_R } from './scheduler.js';

export const FILE_VERSION = '0.34.0';

// 難易度（大学数学は5段階。検定コースの問題は 1〜3 を 易・標準・難 と呼ぶ）
export const LEVELS = { 0: '基礎', 1: '標準', 2: '演習', 3: '院試', 4: '院試難関' };
export const EXAM_LEVELS = { 1: '易', 2: '標準', 3: '難' };
// 頻出度（難易度とは別。1=低 2=中 3=高。付いていない問題は 2）
export const VALUES = { 1: '低', 2: '中', 3: '高' };
export const valueOf = (e) => (e && e.v) || 2;
export const SUBJECT_ORDER = ['解析', '代数', '幾何', 'その他', '代数幾何学', '数学検定1級', '統計検定2級', '統計検定準1級', '統計検定1級', 'アクチュアリー数学', '生保数理', '損保数理', '年金数理', '会計・経済・投資理論'];
// コース（ホームのタブ）→ 科目。演習・今日の学習・復習・定着度は選んだコースの中で行う。記録はコースをまたいで共通
export const COURSES = [
  { id: 'univ', name: '大学数学', short: '大学数学', subjects: ['解析', '代数', '幾何', 'その他'] },
  // 大学院の分野（学部の科目とは別のタブ。難易度は大学数学と同じ5段階）
  { id: 'grad', name: '大学院', short: '大学院', subjects: ['代数幾何学'] },
  { id: 'suken1', name: '数学検定1級', short: '数検1級', subjects: ['数学検定1級'], exam: true },
  // 統計検定は2級・準1級・1級を1つのコースに（級は科目として並ぶ）。v0.4 までの stat2・statp1・stat1 はこのコースに読み替える
  { id: 'stat', name: '統計検定', short: '統計検定', subjects: ['統計検定2級', '統計検定準1級', '統計検定1級'], exam: true, former: ['stat2', 'statp1', 'stat1'] },
  { id: 'actuary', name: 'アクチュアリー（1次）', short: 'アクチュアリー', subjects: ['アクチュアリー数学', '生保数理', '損保数理', '年金数理', '会計・経済・投資理論'], exam: true },
];
export const courseById = (id) => COURSES.find(c => c.id === id || (c.former || []).includes(id)) || COURSES[0];
export const isExamSubject = (subject) => COURSES.some(c => c.exam && c.subjects.includes(subject));
export const courseFieldKeys = (id) => { const c = courseById(id); return FIELDS.filter(f => c.subjects.includes(f.subject)).map(f => f.key); };
export const courseOfField = (key) => { const f = fieldByKey[key]; return f ? (COURSES.find(c => c.subjects.includes(f.subject)) || COURSES[0]).id : null; };
// 難易度の呼び名（検定の問題は 易・標準・難）
export function levelNameOf(lv, fieldKey) {
  const f = fieldByKey[fieldKey];
  return f && isExamSubject(f.subject) ? (EXAM_LEVELS[lv] || LEVELS[lv]) : LEVELS[lv];
}
export const levelNamesFor = (courseId) => courseById(courseId).exam ? EXAM_LEVELS : LEVELS;

// 内蔵問題の単元 → 問題管理表の分野
const BUILTIN_FIELD = {};   // EUCLEA には内蔵問題がない
const BUILTIN_LEVEL = { 2: 1, 3: 3, 4: 4 };

export let FIELDS = [];        // { key, subject, name }
export let ENTRIES = [];       // { id, f, lv, t?, th?, tg?, kind: 'bank' | 'builtin' }
export const fieldByKey = {};
export const entryById = new Map();
export let META = { count: 0, generated: null, source: null, ok: false, error: null, format: null, dataVersion: null, warnings: [] };
// このアプリが読めるデータ形式（index.json の format）。無い＝v0.6 までの形式（同じ中身）
export const DATA_FORMATS = ['lemma.data/1'];

export async function loadCatalog() {
  let meta = null;
  try {
    const res = await fetch('data/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`data/index.json を読めません（${res.status}）`);
    meta = await res.json();
    META = { count: meta.count, generated: meta.generated, source: meta.source, ok: true, error: null,
      format: meta.format || null, dataVersion: meta.dataVersion || null, warnings: [] };
    if (meta.format && !DATA_FORMATS.includes(meta.format)) {
      META.warnings.push(`問題データの形式 ${meta.format} はこの版のアプリでは想定していません（アプリの更新が必要かもしれません）`);
    }
  } catch (e) {
    META = { count: 0, generated: null, source: null, ok: false, error: e.message, format: null, dataVersion: null, warnings: [] };
  }
  FIELDS = meta ? meta.fields.slice() : [];
  // 本文の置き方：塊（v0.32〜）か，分野ごとのファイル（それ以前・--legacy の取り込み）
  const bl = meta && meta.bodies;
  BODIES = bl && bl.layout === 'chunks' && bl.chunks ? { dir: bl.dir || 'b', size: bl.size || 20, chunks: bl.chunks } : null;
  const keyOf = (subject, name) => {
    let f = FIELDS.find(x => x.subject === subject && x.name === name);
    if (!f) { f = { key: `b-${FIELDS.length}`, subject, name }; FIELDS.push(f); }
    return f.key;
  };
  ENTRIES = meta ? meta.problems.map(e => ({ ...e, kind: 'bank' })) : [];
  // 内蔵問題の単元 → 分野ID：データ側（taxonomy.json 由来の builtinUnits）を優先し、無ければ従来の対応表
  const units = (meta && meta.builtinUnits) || {};
  for (const p of BUILTIN) {
    const u = builtinUnit(p);
    const k = units[u] && FIELDS.some(f => f.key === units[u]) ? units[u] : keyOf(...BUILTIN_FIELD[u]);
    ENTRIES.push({ id: p.id, f: k, lv: BUILTIN_LEVEL[p.level] || 3, kind: 'builtin', th: cardById[p.cards[0]].name });
  }
  FIELDS.sort((a, b) => SUBJECT_ORDER.indexOf(a.subject) - SUBJECT_ORDER.indexOf(b.subject));
  for (const f of FIELDS) fieldByKey[f.key] = f;
  entryById.clear();
  for (const e of ENTRIES) entryById.set(e.id, e);
  return META;
}

// 本文を必要な分だけ読み込む。
//   塊の形（index.json に bodies がある）：問題番号20番ごとの data/b/<塊>.json?h=<中身のハッシュ>。
//     ハッシュつきの URL なので，中身が同じあいだは同じ URL（Service Worker がそのままキャッシュから返せる）
//   前の形：分野ごとの data/f-<分野>.json
// 同じファイルは一度だけ読む（読み込み中のものは同じ Promise を待つ）。失敗したファイルは忘れて，次に呼ばれたら読み直す
let BODIES = null;   // { dir, size, chunks: { 塊: ハッシュ } } または null
const bodies = new Map();
const loaded = new Map();
// 問題の本文が入るファイル（tools/build_app_data.py の chunk_of と同じ規則）
export function bodyFile(e) {
  if (!BODIES) return { path: `data/f-${e.f}.json`, url: `data/f-${e.f}.json`, h: null };
  const m = /^(.+)-(\d+)$/.exec(e.id);
  const key = m ? `${m[1]}-${Math.floor(+m[2] / BODIES.size)}` : `_${e.f}`;
  const h = BODIES.chunks[key];
  return { path: `data/${BODIES.dir}/${key}.json`, url: `data/${BODIES.dir}/${key}.json${h ? `?h=${h}` : ''}`, h };
}
export async function ensureBodies(ids) {
  const need = new Map();
  for (const id of ids) {
    const e = entryById.get(id);
    if (e && e.kind === 'bank' && !bodies.has(id)) { const f = bodyFile(e); need.set(f.path, f); }
  }
  await Promise.all([...need.values()].map(f => {
    if (!loaded.has(f.path)) loaded.set(f.path, loadBodyFile(f).catch(e => { loaded.delete(f.path); throw e; }));
    return loaded.get(f.path);
  }));
}
// 1つの本文ファイルを読む。塊の中身のハッシュが一覧と違うとき：キャッシュ（Service Worker の euclea-chunks）が壊れているかもしれないので，
// その項目を消して一度だけ読み直す。それでも違えば「一部だけ古い」として警告に出す（本文は使う）
async function loadBodyFile(f, retried = false) {
  let r;
  try { r = await fetch(f.url); }
  catch { throw new Error(`${f.path} を読めません（${typeof navigator !== 'undefined' && navigator.onLine === false ? 'オフライン' : '通信できません'}）`); }
  if (!r.ok) throw new Error(`${f.path} を読めません（${r.status}）`);
  const d = await r.json();
  const m = d._meta || {};
  const stale = f.h ? m.h !== f.h : (META.dataVersion && m.dataVersion !== META.dataVersion);
  if (stale && f.h && !retried && typeof caches !== 'undefined') {
    try { if (await (await caches.open('euclea-chunks')).delete(f.url)) return loadBodyFile(f, true); } catch { /* キャッシュを使えない環境 */ }
  }
  if (stale) staleData.add(f.path);
  for (const [id, b] of Object.entries(d)) if (id !== '_meta') bodies.set(id, b);
}
// 読み込んだ本文ファイル（テスト・計測用）
export const loadedBodyFiles = () => [...loaded.keys()];
export const getBody = (id) => bodies.get(id);

// 一覧と版が合わなかった本文ファイル（ensureBodies のあとに見る）
const staleData = new Set();
export const staleDataFiles = () => [...staleData];

// 人による確認の状態（tools/review_state.py が content/quality/human.json の記録だけから決める。index.json の rv）
//   pending 人による確認前／partial 一部だけ人が確認／fix 修正待ち／verified 人による数学的確認済み／fixed 修正確認済み
export const REVIEW_LABEL = { pending: '人による確認前', partial: '一部だけ人が確認', fix: '修正待ち', verified: '人による数学的確認済み', fixed: '修正確認済み' };
const RV = { p: 'partial', x: 'fix', v: 'verified', f: 'fixed' };
export const reviewOf = (e) => (e && RV[e.rv]) || 'pending';
export const isHumanVerified = (e) => { const r = reviewOf(e); return r === 'verified' || r === 'fixed'; };
export function reviewCounts(entries) {
  const c = { pending: 0, partial: 0, fix: 0, verified: 0, fixed: 0, ai: 0, adapted: 0, total: 0 };
  for (const e of entries) { c[reviewOf(e)]++; c.total++; if (e.ai) c.ai++; if (e.ad) c.adapted++; }
  return c;
}

// 共通の問題ビュー：管理表の問題と内蔵問題を同じ形で返す（本文が未読み込みなら html は null）
//   { id, kind: 'written'|'interactive', field, subject, fieldName, level, levelName, minutes, theme, tags,
//     review, ai, verified（人による数学的確認済み・修正確認済みのときだけ true）, html: {q, a, s, k} | null, grading: {format, spec | type}, hints, methods }
export function getProblem(id) {
  const e = entryById.get(id);
  if (!e) return undefined;
  const f = fieldByKey[e.f] || {};
  const base = { id, field: e.f, subject: f.subject, fieldName: f.name, level: e.lv, levelName: levelNameOf(e.lv, e.f),
    minutes: e.t || null, theme: e.th || null, tags: e.tg || [], review: reviewOf(e), ai: !!e.ai, adapted: !!e.ad,
    verified: reviewOf(e) === 'verified' || reviewOf(e) === 'fixed' };
  if (e.kind === 'builtin') {
    const p = builtinById[id];
    return { ...base, kind: 'interactive', html: { q: p.q, a: null, s: p.sol || '', k: null },
      grading: { format: 'builtin/1', type: p.type }, hints: p.hints || [], methods: p.cards.slice() };
  }
  const b = bodies.get(id);
  return { ...base, kind: 'written', html: b ? { q: b.q, a: b.a, s: b.s, k: b.k } : null, reviewInfo: b && b.rv ? b.rv : null,
    grading: e.in ? { format: 'lemma-input/1', spec: b ? b.in : null } : null,
    hints: b && b.k ? [b.k] : [], methods: [] };
}

export const subjectsWithFields = (courseId = null) =>
  SUBJECT_ORDER.filter(s => !courseId || courseById(courseId).subjects.includes(s)).map(s => ({ name: s, fields: FIELDS.filter(f => f.subject === s) })).filter(x => x.fields.length);
// 科目の中の大区分（taxonomy.json の group。例：幾何 → 集合と位相・古典幾何学・微分幾何学・位相幾何学。v0.20 で「古典・現代幾何学」から改名）。
// 続いて並ぶ同じ group の分野を1つにまとめる。group の無い分野は name: null の区分になる（見出しを出さない）
export const fieldGroups = (fields) => {
  const out = [];
  for (const f of fields) {
    const g = f.group || null, last = out[out.length - 1];
    if (last && last.name === g) last.fields.push(f); else out.push({ name: g, fields: [f] });
  }
  return out;
};
export const hasGroups = (fields) => fields.some(f => f.group);

// 難易度の絞り込み：levels は配列（そのまま）か、{ univ: [...], exam: [...] }（大学数学の問題と検定の問題で別の選択）
export function lvPass(levels) {
  if (!levels) return null;
  if (Array.isArray(levels)) { const ls = new Set(levels); return (e) => ls.has(e.lv); }
  const u = new Set(levels.univ || []), x = new Set(levels.exam || []);
  return (e) => { const f = fieldByKey[e.f]; return (f && isExamSubject(f.subject) ? x : u).has(e.lv); };
}
export function pool({ fields = null, levels = null } = {}) {
  const fs = fields && new Set(fields), lp = lvPass(levels);
  return ENTRIES.filter(e => (!fs || fs.has(e.f)) && (!lp || lp(e)));
}

// 単元が連続しないように並べる（交互練習）
function interleave(list) {
  const out = [], rest = list.slice();
  while (rest.length) {
    const prev = out.length ? out[out.length - 1].f : null;
    let i = rest.findIndex(e => e.f !== prev);
    if (i < 0) i = 0;
    out.push(rest.splice(i, 1)[0]);
  }
  return out;
}

// 演習：まだ解いていない問題を無作為に、次に久しぶりの問題を優先
// まだ解いていない問題は、頻出度の高いものほど先に選ばれやすい（重み 1・2・4 の重みつき無作為抽出）
const VALUE_WEIGHT = { 1: 1, 2: 2, 3: 4 };
export function pickPractice(state, { fields = null, levels = null, size = 8 } = {}) {
  const cand = pool({ fields, levels }).map(e => {
    const rec = state.problems[e.id];
    return { e, key: rec ? rec.last : -1e15 - 1e14 * Math.pow(Math.random(), 1 / VALUE_WEIGHT[valueOf(e)]) };
  }).sort((a, b) => a.key - b.key).slice(0, size).map(x => x.e);
  // 分野の偏りを避けるため、選んだ問題をシャッフルしてから交互に並べる
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  return interleave(cand).map(e => ({ kind: 'problem', pid: e.id }));
}

// 復習：問題ごとの記憶の見込みが下がったもの
export function dueEntries(state, { fields = null } = {}, now = Date.now()) {
  const fs = fields && new Set(fields);
  return ENTRIES.filter(e => state.pstat[e.id] && (!fs || fs.has(e.f)))
    .map(e => ({ e, R: retrievability(state.pstat[e.id], now) }))
    .filter(x => x.R < TARGET_R).sort((a, b) => a.R - b.R).map(x => x.e);
}
export function pickReview(state, { fields = null, size = 8 } = {}) {
  return interleave(dueEntries(state, { fields }).slice(0, size)).map(e => ({ kind: 'problem', pid: e.id }));
}
export function nextReviewTime(state) {
  const ts = Object.values(state.pstat || {}).map(dueAt);
  return ts.length ? Math.min(...ts) : null;
}

// 今日の演習：復習待ちを先に（忘れかけ順）、残りを新しい問題で埋める。
// weak（苦手分野のキー）があれば、新しい問題のうち最大2問をその分野から選ぶ。分野が続かないよう交互に並べる。
// 推薦の順：復習の時期が来た問題（scheduler。新しい学習の枠を残す）→ 要復習の解法 → 未学習の解法 → 解法を違う文脈で
// → 苦手分野 → 新しい問題。復習以外は、1つの分野から1回の3分の1まで（偏らせない）。
// 各問題に、選んだ理由（why）を付ける。理由は選んだ規則そのもので、ランダムに選んだものは「新しい問題」とだけ書く。
// tech（省略可）：mastery.js の techCandidates の結果に { name(id), transferWhy(techId, pid) } を足したもの
export function pickToday(state, { levels = null, fields = null, size = 8, weak = null, weakName = '', tech = null } = {}) {
  const lv = lvPass(levels);
  const fs = fields && new Set(fields);   // コース（EUCLEA）：選んだコースの分野だけから選ぶ
  const last = new Map(); for (const l of state.log) last.set(l.p, l);
  const out = [];
  const used = new Set();
  const add = (e, why, tag) => { out.push({ e, why, tag }); used.add(e.id); };
  // 復習が積み上がっても新しい学習が止まらないようにする（残りの復習は「復習だけ」から解ける）
  const dueAll = dueEntries(state, { fields });
  // 新しい学習の枠は最低 3問（復習が1回分の4倍より多くたまっているときは 2問）。残りを復習に使う。
  // 復習も1つの分野から1回の半分まで（1分野に偏った過去の記録で、復習が1分野で埋まらないように）
  const newMin = Math.min(size, dueAll.length > 4 * size ? 2 : 3);
  const dueFieldCap = Math.max(2, Math.ceil(size / 2));
  const dueN = {};
  for (const e of dueAll) {
    if (out.length >= Math.max(0, size - newMin)) break;
    if ((dueN[e.f] || 0) >= dueFieldCap) continue;
    dueN[e.f] = (dueN[e.f] || 0) + 1;
    add(e, (last.get(e.id) || {}).g < 3 ? '前回完答できなかった問題の復習' : '復習の時期', 'due');
  }
  const room = () => size - out.length;
  const fieldCap = Math.max(2, Math.ceil(size / 3));
  // 復習以外：1つの分野から1回の3分の1まで、かつ復習と合わせて半分まで
  const fieldN = (f) => {
    const nd = out.filter(x => x.tag !== 'due' && x.e.f === f).length, all = out.filter(x => x.e.f === f).length;
    return all >= dueFieldCap ? Infinity : nd;
  };
  // 解法の問題から1問：選んだ難易度の中で、未着手をやさしい順（頻出度の高い順）
  const fromTech = (t, pred = () => true) => {
    const c = t.main.map(id => entryById.get(id)).filter(e => e && !used.has(e.id) && (!lv || lv(e)) && !state.problems[e.id] && (!fs || fs.has(e.f)) && fieldN(e.f) < fieldCap && pred(e));
    c.sort((a, b) => a.lv - b.lv || ((b.v || 2) - (a.v || 2)));
    return c[0] || null;
  };
  if (tech) {
    // 復習以外の枠：要復習の解法・新しい解法・転用を1問ずつ（枠が5問以上あるときだけ要復習の解法を2問）
    const free = room(), revMax = free >= 5 ? 2 : 1;
    let nRev = 0;
    // 直近24時間にその解法の問題を解いていれば次の解法へ（同じ解法を毎回続けて出さない）
    const recentT = (t) => t.ids.some(id => state.problems[id] && Date.now() - state.problems[id].last < 86400000);
    for (const t of tech.review) { if (room() <= 0 || nRev >= revMax) break; if (recentT(t)) continue; const e = fromTech(t); if (e) { add(e, `要復習の解法「${tech.name(t.id)}」を立て直す`, 'tech'); nRev++; } }
    for (const t of tech.fresh.slice(0, 3)) { if (room() <= 0 || out.some(x => x.tag === 'new')) break; const e = fromTech(t); if (e) add(e, `まだ学んでいない解法「${tech.name(t.id)}」を学ぶ`, 'new'); }
    // 転用：mastery.js の transferTargets（知らされずに完答した文脈と違う文脈の、主な解法の未着手問題）から
    for (const t of tech.transfer.slice(0, 3)) {
      if (room() <= 0 || out.some(x => x.tag === 'transfer')) break;
      const set = new Set(tech.targets.get(t.id) || []);
      const e = fromTech(t, (x) => set.has(x.id));
      if (e) add(e, tech.transferWhy(t.id, e.id), 'transfer');
    }
  }
  const take = (cfg, n) => {
    const got = [];
    // 分野の上限で飛ばす分があるので、候補は選んだ難易度の問題すべてから順に見る（制限は越えない）
    for (const st of pickPractice(state, { fields, ...cfg, size: Number.MAX_SAFE_INTEGER })) {
      const e = entryById.get(st.pid);
      if (!e || used.has(e.id) || got.includes(e)) continue;
      // 未着手が尽きたときは解いたことのある問題も候補になるが、3日以内に解いた問題は出さない
      if (state.problems[e.id] && Date.now() - state.problems[e.id].last < 3 * 86400000) continue;
      if (fieldN(e.f) + got.filter(x => x.f === e.f).length >= fieldCap) continue;
      got.push(e);
      if (got.length >= n) break;
    }
    return got;
  };
  if (weak && room() > 0) for (const e of take({ fields: [weak], levels }, Math.min(2, room()))) add(e, `苦手な分野「${weakName}」を補う`, 'weak');
  if (room() > 0) for (const e of take({ levels, fields }, room())) add(e, state.problems[e.id] ? '解いてから日がたった問題（選んだ難易度の未着手が残っていない）' : '新しい問題', 'fresh');
  const byE = new Map(out.map(x => [x.e.id, x]));
  const count = {}; for (const x of out) count[x.tag] = (count[x.tag] || 0) + 1;
  // 出題数が足りないときの理由（制限は越えずに、足りないまま出す）
  let short = null;
  if (out.length < size) {
    const rest = pool({ levels, fields }).filter(e => !used.has(e.id) && !(state.problems[e.id] && Date.now() - state.problems[e.id].last < 3 * 86400000)).length;
    short = { want: size, got: out.length, cause: rest === 0 ? 'pool' : 'field',
      text: rest === 0 ? `選んだ難易度で今出せる問題（未着手か、解いてから3日以上たった問題）がこれ以上ないため ${out.length}問です`
        : `1回の中で同じ分野に偏らないよう（新しい問題は1つの分野から3分の1、復習と合わせて半分まで）、${out.length}問になりました。難易度の選択を広げると増えます` };
  }
  return {
    short,
    steps: interleave(out.map(x => x.e)).map(e => ({ kind: 'problem', pid: e.id, why: byE.get(e.id).why })),
    due: count.due || 0, fresh: (count.fresh || 0) + (count.weak || 0), count, items: out.map(x => ({ pid: x.e.id, why: x.why, tag: x.tag })),
  };
}

// 類題：同じ分野で、共通のタグが多く、難易度が近い問題。未着手を優先し、次に最後に解いてから久しい順。
export function similarTo(state, id, exclude = [], techOf = null) {
  const e0 = entryById.get(id);
  if (!e0) return null;
  const ex = new Set([id, ...exclude]);
  const tg0 = new Set(e0.tg || []);
  // 解法が分かっていれば、同じ主な解法を共有する問題を強く優先（共通の解法1つ＝タグ3つ分）
  const mainOf = (pid) => ((techOf && techOf.get(pid)) || []).filter(x => x.main).map(x => x.id);
  const tc0 = new Set(((techOf && techOf.get(id)) || []).map(x => x.id));
  const main0 = new Set(mainOf(id));
  let best = null, bestKey = null;
  for (const e of ENTRIES) {
    if (e.f !== e0.f || ex.has(e.id) || e.kind === 'builtin') continue;
    const d = Math.abs(e.lv - e0.lv);
    if (d > 1) continue;
    const common = (e.tg || []).filter(t => tg0.has(t)).length
      + 3 * mainOf(e.id).filter(x => main0.has(x)).length
      + ((techOf && techOf.get(e.id)) || []).filter(x => tc0.has(x.id)).length;
    const rec = state.problems[e.id];
    // 比べる順：共通タグ（多いほど先）→ 未着手 → 難易度の差 → 久しぶり
    const key = [-common, rec ? 1 : 0, d, rec ? rec.last : 0, e.id];
    if (!best || cmpKey(key, bestKey) < 0) { best = e; bestKey = key; }
  }
  return best && bestKey[0] < 0 ? best : null;
}
const cmpKey = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };

// ---------- 検索（data/search.json を初めて使うときに読む） ----------
// 比較用の正規化：tools/tags.py の norm() と同じ規則（全角半角・大文字小文字・中黒や空白の違いを無視）
export const normText = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[・･\s、,／/()（）「」\-−ー~〜]/g, '');
let searchIndex = null;
export async function loadSearch() {
  if (!searchIndex) {
    searchIndex = fetch('data/search.json').then(r => { if (!r.ok) throw new Error(`data/search.json を読めません（${r.status}）`); return r.json(); })
      .then(d => { if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/search.json'); return d.items; })
      .catch(e => { searchIndex = null; throw e; });
  }
  return searchIndex;
}
// 空白で区切った語をすべて含む問題を返す。問題番号が一致 > 問題番号に含む > タグが語と一致 > テーマに含む > 本文に含む の順、同点は易しい順
// 問題番号（例 III-DIF-374）は normText で「iiidif374」になるので，「III-DIF-374」「dif374」「DIF-374」のどれでも引ける
// 科目名・分野名（「数III」「数3」「微分法」など）も語として使える（例「数III 374」「数B 漸化式」）
// 難易度の絞り込み（levels）：問題番号がそのまま一致した問題は，選んだ難易度の外でも返す（番号で開きたい問題が出ないのを防ぐ）。
// 絞り込みで外れた問題の数は，返す配列の hiddenByLevel に入れる。問題番号で探したとき（どの語も番号の一部）は番号順に並べる
const ROMAN = { i: '1', ii: '2', iii: '3' };
const fieldText = (f) => {
  if (!f) return '';
  const sub = normText(f.subject), m = sub.match(/^数(i{1,3})$/);
  return sub + (m ? '数' + ROMAN[m[1]] : '') + normText(f.name);
};
const ID_TERM = (t) => /\d/.test(t) && /[a-z]/.test(t);
const natId = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export async function searchProblems(query, { levels = null } = {}) {
  const terms = String(query || '').split(/[\s　]+/).map(normText).filter(Boolean);
  if (!terms.length) return [];
  const items = await loadSearch();
  const lp = lvPass(levels);
  const out = [];
  let hidden = 0;
  for (const [id, text] of items) {
    const idn = normText(id);
    const e = entryById.get(id);
    if (!e) continue;
    const ft = fieldText(fieldByKey[e.f]);
    if (!terms.every(t => text.includes(t) || idn.includes(t) || ft.includes(t))) continue;
    const exact = terms.some(t => t === idn);
    if (lp && !lp(e) && !exact) { hidden++; continue; }
    const tags = (e.tg || []).map(normText), theme = normText((e.th || '').replace(/<[^>]+>|\$[^$]*\$/g, ''));
    let score = 0, byId = true;
    for (const t of terms) {
      const idHit = idn.includes(t) && (ID_TERM(t) || /^\d+$/.test(t) || !text.includes(t) && !ft.includes(t));
      if (!idHit) byId = false;
      score += idn === t ? 100 : idn.includes(t) && ID_TERM(t) ? 10 : tags.includes(t) ? 3 : theme.includes(t) ? 2 : tags.some(x => x.includes(t)) ? 1.5 : 1;
    }
    out.push({ e, score, byId });
  }
  out.sort((a, b) => b.score - a.score || (a.byId && b.byId ? natId(a.e.id, b.e.id) : a.e.lv - b.e.lv || (a.e.id < b.e.id ? -1 : 1)));
  const res = out.map(x => x.e);
  res.hiddenByLevel = hidden;
  return res;
}
// 問題番号がそのまま一致する問題（無ければ null）。検索結果の並べ替え・絞り込みのあとも先頭に置くのに使う
export function exactIdHit(query) {
  const terms = String(query || '').split(/[\s　]+/).map(normText).filter(Boolean);
  for (const e of ENTRIES) { const idn = normText(e.id); if (terms.includes(idn)) return e; }
  return null;
}

// ---------- 解法カード（data/techniques.json を初めて使うときに読む） ----------
let techniques = null;
export function loadTechniques() {
  if (!techniques) {
    techniques = fetch('data/techniques.json').then(r => { if (!r.ok) throw new Error(`data/techniques.json を読めません（${r.status}）`); return r.json(); })
      .then(d => {
        if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/techniques.json');
        // byId は旧 ID（former）でも引ける。byProblem: 問題 ID → [{ id, main }]（主な解法が先）
        const byId = new Map(), byProblem = new Map(), manual = new Set(d.manual || []);
        for (const t of d.techniques) {
          t.ids = t.ids.filter(id => entryById.has(id));
          t.main = (t.main || []).filter(id => entryById.has(id));
          t.pre = t.pre || []; t.rec = t.rec || []; t.rel = t.rel || []; t.alt = t.alt || []; t.with = t.with || [];
          byId.set(t.id, t);
          for (const f of t.former || []) byId.set(f, t);
          const ms = new Set(t.main);
          for (const id of t.ids) { if (!byProblem.has(id)) byProblem.set(id, []); byProblem.get(id).push({ id: t.id, main: ms.has(id) }); }
        }
        for (const v of byProblem.values()) v.sort((a, b) => b.main - a.main);
        return { groups: d.groups, kinds: d.kinds || [], list: d.techniques, byId, byProblem, manual };
      })
      .catch(e => { techniques = null; throw e; });
  }
  return techniques;
}

// ---------- 単元（data/units.json。単元の画面を開いたときに読む。AI判定の候補は人の割り当てと別に持つ） ----------
let unitsData = null;
export function loadUnits() {
  if (!unitsData) {
    unitsData = fetch('data/units.json').then(r => { if (!r.ok) throw new Error(`data/units.json を読めません（${r.status}）`); return r.json(); })
      .then(d => { if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/units.json'); return d; })
      .catch(e => { unitsData = null; throw e; });
  }
  return unitsData;
}

// ---------- リッチ解説（data/rich.json。解説を開いたときに読む。docs/design/RICH_EXPLANATIONS_DESIGN.md） ----------
let richData = null;
export function loadRich() {
  if (!richData) {
    richData = fetch('data/rich.json').then(r => { if (!r.ok) throw new Error(`data/rich.json を読めません（${r.status}）`); return r.json(); })
      .then(d => { if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/rich.json'); return d.docs || {}; })
      .catch(e => { richData = null; throw e; });
  }
  return richData;
}

// ---------- 数学知識体系（data/kb.json。概念・定理の画面・知識マップ・解説の中の概念のチップ。docs/design/KNOWLEDGE_BASE_DESIGN.md） ----------
let kbData = null;
export function loadKB() {
  if (!kbData) {
    kbData = fetch('data/kb.json').then(r => { if (!r.ok) throw new Error(`data/kb.json を読めません（${r.status}）`); return r.json(); })
      .then(d => { if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/kb.json'); return d; })
      .catch(e => { kbData = null; throw e; });
  }
  return kbData;
}

// ---------- 講義・証明の練習（data/learn.json。学ぶの画面を開いたときに読む。docs/design/LEARNING_SYSTEM_DESIGN.md §18） ----------
let learnData = null;
export function loadLearn() {
  if (!learnData) {
    learnData = fetch('data/learn.json').then(r => { if (!r.ok) throw new Error(`data/learn.json を読めません（${r.status}）`); return r.json(); })
      .then(d => { if (META.dataVersion && d.dataVersion !== META.dataVersion) staleData.add('data/learn.json'); return d; })
      .catch(e => { learnData = null; throw e; });
  }
  return learnData;
}

// ---------- 問題セット（data/collections.json） ----------
let collections = null;
export async function loadCollections() {
  if (!collections) {
    collections = fetch('data/collections.json').then(r => r.ok ? r.json() : { collections: [] })
      .then(d => (d.collections || []).map(c => ({ ...c, items: c.items.filter(it => entryById.has(it.id)) })).filter(c => c.items.length))
      .catch(() => { collections = null; return []; });
  }
  return collections;
}
// セットの順番どおりに、まだ解いていない問題から。全部解いたら、最後に解いてから久しい順
export function pickCollection(state, col, size = 8) {
  const ids = col.items.map(it => it.id);
  const fresh = ids.filter(id => !state.problems[id]);
  const done = ids.filter(id => state.problems[id]).sort((a, b) => state.problems[a].last - state.problems[b].last);
  return [...fresh, ...done].slice(0, size).map(pid => ({ kind: 'problem', pid }));
}
export const collectionProgress = (state, col) => col.items.filter(it => state.problems[it.id]).length;
