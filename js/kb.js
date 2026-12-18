// 数学知識体系（euclea.kb/1）：概念・定理のデータの検査、関係の計算（逆向き・前提の全体・学ぶ順）、循環の検出
//   docs/design/KNOWLEDGE_BASE_DESIGN.md。DOM を使わない（node のテストでも同じ計算）。
//   ・逆向きの関係（この概念を前提にする・一般化・この概念を使う定理）は保存せず、ここで計算する。
//   ・循環：同値な概念をまとめたうえで、依存の辺（requires・extends・special-case-of・定理の uses）に有向の閉路がないこと。
//     uses-theorem（概念を扱うのに使う定理）は入れない：固有値 → 固有方程式の定理 → 固有値の定義、は循環ではない。

export const FILE_VERSION = '0.34.0';
export const KB_SCHEMA = 'euclea.kb/1';

export const AREAS = [
  { key: 'an', name: '解析学' },
  { key: 'sr', name: '数列・級数' },
  { key: 'la', name: '線形代数' },
  { key: 'de', name: '微分方程式' },
];
export const AREA_NAME = Object.fromEntries(AREAS.map(a => [a.key, a.name]));
// 関係の種類。dir：向きがあるか。dep：依存（循環の検査の対象）か。target：相手の種類
export const RELATIONS = {
  requires: { label: '前提とする', inverse: 'この概念を前提にする', dir: true, dep: true, target: 'concept' },
  extends: { label: '発展させた元の概念', inverse: 'この概念を発展させた概念', dir: true, dep: true, target: 'concept' },
  'special-case-of': { label: '特殊な場合として含む概念（一般化）', inverse: 'この概念の特殊な場合', dir: true, dep: true, target: 'concept' },
  'uses-theorem': { label: '利用する定理', inverse: 'この定理を利用する概念', dir: true, dep: false, target: 'theorem' },   // 概念を扱うのに使う定理。定理の側がその概念を使うのは普通なので、循環の検査には入れない
  equivalent: { label: '同値な概念', dir: false, dep: false, target: 'concept' },
  related: { label: '関連する概念', dir: false, dep: false, target: 'concept' },
};
export const THEOREM_KINDS = { theorem: '定理', proposition: '命題', lemma: '補題', corollary: '系' };
export const STATEMENT_CLASSES = {
  definition: '定義（取り決め。標準的な定義と合っているかは人が確かめる）',
  'needs-proof': '一般の命題（自動では確かめていない。証明は人が確かめる）',
  computational: '有限の計算で決まる主張（検算で確かめた）',
};
const ID_RE = /^([ct])\.(an|sr|la|de)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORMER_RE = /^[ct]\.[a-z]{2}\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROBLEM_ID = /^[A-Z]{2}-[A-Z0-9]{2,3}-\d{3,4}$/;
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;
const isConceptId = (id) => typeof id === 'string' && id.startsWith('c.');
const isTheoremId = (id) => typeof id === 'string' && id.startsWith('t.');

// ---------------------------------------------------------------- 索引
// kb：{ concepts: [...], theorems: [...] }（data/kb.json、または content/knowledge の2つのファイル）
export function indexKB(kb) {
  const all = [...(kb.concepts || []).map(r => ({ ...r, type: 'concept' })), ...(kb.theorems || []).map(r => ({ ...r, type: 'theorem' }))];
  const byId = new Map(), former = new Map();
  for (const r of all) byId.set(r.id, r);
  for (const r of all) for (const f of r.former || []) if (!byId.has(f)) former.set(f, r.id);
  const resolve = (id) => byId.get(id) || (former.has(id) ? byId.get(former.get(id)) : null);
  return { all, byId, former, resolve, concepts: all.filter(r => r.type === 'concept'), theorems: all.filter(r => r.type === 'theorem') };
}

// 依存の辺（A が B に依存する：A → B）。同値な概念は代表に寄せる
export function dependencyEdges(K) {
  const edges = [];
  for (const r of K.all) {
    if (r.type === 'concept') for (const rel of r.relations || []) if (RELATIONS[rel.type]?.dep) edges.push({ from: r.id, to: rel.to, type: rel.type });
    if (r.type === 'theorem') for (const u of r.uses || []) edges.push({ from: r.id, to: u, type: 'uses' });
  }
  return edges;
}
// 同値な概念の組（union-find）→ 代表
function equivalenceClasses(K) {
  const parent = new Map();
  const find = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
  for (const r of K.concepts) for (const rel of r.relations || []) if (rel.type === 'equivalent' && K.byId.has(rel.to)) {
    const a = find(r.id), b = find(rel.to); if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }
  return find;
}
// 強連結成分（Tarjan）。2つ以上の頂点をもつ成分・自己ループが閉路
export function findCycles(nodes, edges) {
  const adj = new Map(nodes.map(n => [n, []]));
  for (const e of edges) if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  let index = 0; const idx = new Map(), low = new Map(), on = new Set(), st = [], out = [];
  const strong = (v) => {
    // 再帰を使わない Tarjan
    const work = [[v, 0]];
    idx.set(v, index); low.set(v, index); index++; st.push(v); on.add(v);
    while (work.length) {
      const top = work[work.length - 1], [u, i] = top, ns = adj.get(u);
      if (i < ns.length) {
        top[1]++;
        const w = ns[i];
        if (!idx.has(w)) { idx.set(w, index); low.set(w, index); index++; st.push(w); on.add(w); work.push([w, 0]); }
        else if (on.has(w)) low.set(u, Math.min(low.get(u), idx.get(w)));
      } else {
        work.pop();
        if (work.length) { const p = work[work.length - 1][0]; low.set(p, Math.min(low.get(p), low.get(u))); }
        if (low.get(u) === idx.get(u)) {
          const comp = []; let w;
          do { w = st.pop(); on.delete(w); comp.push(w); } while (w !== u);
          if (comp.length > 1 || adj.get(u).includes(u)) out.push(comp.sort());
        }
      }
    }
  };
  for (const n of nodes) if (!idx.has(n)) strong(n);
  return out;
}

// ---------------------------------------------------------------- 検査
// ctx：{ problemIds?: Set, techniqueIds?: Set }（あれば、問題・解法カードの ID も確かめる）
export function validateKB(kb, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (kb.schema && kb.schema !== KB_SCHEMA) E(`schema が ${KB_SCHEMA} ではありません：${kb.schema}`);
  const K = indexKB(kb);
  // ID
  const seen = new Map();
  for (const r of K.all) {
    const at = r.id || '(id なし)';
    if (!ID_RE.test(r.id || '')) E(`${at}：ID の形が正しくありません（c.|t. ＋ an|sr|la|de ＋ 英小文字・数字・ハイフン）`);
    else if ((r.type === 'concept') !== isConceptId(r.id)) E(`${at}：概念は c.、定理は t. で始めます`);
    else if (r.id.split('.')[1] !== r.area) E(`${at}：ID の分野と area（${r.area}）が違います`);
    if (seen.has(r.id)) E(`${at}：ID が重複しています`);
    seen.set(r.id, r);
  }
  for (const r of K.all) for (const f of r.former || []) {
    if (!FORMER_RE.test(f)) E(`${r.id}：former「${f}」の形が正しくありません`);
    if (seen.has(f)) E(`${r.id}：former「${f}」が今の ID と重複しています`);
    if ([...K.all].filter(x => (x.former || []).includes(f)).length > 1) E(`${r.id}：former「${f}」が2つ以上の項目にあります`);
  }
  const exists = (id) => K.byId.has(id);
  // 共通の項目
  for (const r of K.all) {
    const at = r.id;
    if (!r.name) E(`${at}：name がありません`);
    if (!AREA_NAME[r.area]) E(`${at}：area「${r.area}」は使えません`);
    if (!r.category) W(`${at}：category がありません`);
    for (const p of r.problems || []) {
      if (!PROBLEM_ID.test(p)) E(`${at}：problems に問題IDでないもの「${p}」`);
      else if (ctx.problemIds && !ctx.problemIds.has(p)) E(`${at}：問題「${p}」は公開中の問題にありません`);
    }
    for (const t of r.techniques || []) if (ctx.techniqueIds && !ctx.techniqueIds.has(t)) E(`${at}：解法カード「${t}」がありません`);
    // 出典・作成者・確認状態
    if (!Array.isArray(r.sources)) E(`${at}：sources（出典）の欄がありません（無いなら空の配列）`);
    for (const s of r.sources || []) { if (!s.title) E(`${at}：出典に title がありません`); if (typeof s.checked !== 'boolean') E(`${at}：出典の checked（記述と照合したか）がありません`); }
    const pv = r.provenance || {};
    if (!['ai', 'human'].includes(pv.author)) E(`${at}：provenance.author は ai か human`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pv.created || '')) E(`${at}：provenance.created（YYYY-MM-DD）がありません`);
    const rv = r.review || {};
    if (!['draft', 'reviewed'].includes(rv.status)) E(`${at}：review.status は draft か reviewed`);
    if (rv.status === 'reviewed') {
      if (!rv.reviewer || AI_NAMES.test(rv.reviewer)) E(`${at}：reviewed には人の確認者（review.reviewer）が要ります。AI は確認者にできません`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rv.reviewed || '')) E(`${at}：reviewed には確認した日（review.reviewed）が要ります`);
    } else if (rv.reviewer || rv.reviewed) E(`${at}：draft なのに確認者・確認日が書いてあります`);
    const vf = r.verification || {};
    if (!STATEMENT_CLASSES[vf.statement]) E(`${at}：verification.statement は ${Object.keys(STATEMENT_CLASSES).join('・')}`);
    if (r.type === 'concept' && vf.statement === 'needs-proof') W(`${at}：概念の verification.statement が needs-proof`);
    if (r.type === 'theorem' && vf.statement === 'definition') E(`${at}：定理の verification.statement に definition は使えません`);
    // 例・反例の検算の参照
    const checkIds = new Set((r.checks || []).map(c => c.id));
    for (const ex of [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])]) {
      if (!ex || !ex.text) E(`${at}：例に text がありません`);
      if (ex && ex.check && !checkIds.has(ex.check)) E(`${at}：例の check「${ex.check}」に当たる検算がありません`);
    }
    if (vf.statement === 'computational' && !(r.checks || []).length) E(`${at}：computational なのに検算（checks）がありません`);
  }
  // 概念
  for (const r of K.concepts) {
    const at = r.id;
    if (!r.definition) E(`${at}：definition（定義）がありません`);
    if (!r.intuition) W(`${at}：intuition（直観的な説明）がありません`);
    const pairs = new Set();
    for (const rel of r.relations || []) {
      const spec = RELATIONS[rel.type];
      if (!spec) { E(`${at}：関係の種類「${rel.type}」は使えません`); continue; }
      if (rel.to === r.id) { E(`${at}：自分自身への関係（${rel.type}）`); continue; }
      if (!exists(rel.to)) { E(`${at}：関係（${rel.type}）の相手「${rel.to}」がありません${K.former.has(rel.to) ? `（旧 ID。今は ${K.former.get(rel.to)}）` : ''}`); continue; }
      if (spec.target === 'theorem' && !isTheoremId(rel.to)) E(`${at}：${rel.type} の相手は定理（t.）です：${rel.to}`);
      if (spec.target === 'concept' && !isConceptId(rel.to)) E(`${at}：${rel.type} の相手は概念（c.）です：${rel.to}`);
      const key = `${rel.type}>${rel.to}`;
      if (pairs.has(key)) E(`${at}：関係の重複（${rel.type} → ${rel.to}）`);
      pairs.add(key);
    }
  }
  // 同じ2つの概念の間の関係の矛盾
  const relOf = (a, b) => (K.byId.get(a)?.relations || []).filter(x => x.to === b).map(x => x.type);
  for (const r of K.concepts) for (const rel of r.relations || []) {
    if (!exists(rel.to)) continue;
    const back = relOf(rel.to, r.id);
    if (rel.type === 'equivalent' && (relOf(r.id, rel.to).some(t => RELATIONS[t].dep) || back.some(t => RELATIONS[t]?.dep))) E(`${r.id}：${rel.to} と同値なのに、前提・発展・特殊な場合の関係もあります`);
    if (RELATIONS[rel.type]?.dir && back.includes(rel.type)) E(`${r.id}：${rel.to} との間で ${rel.type} が両方向にあります`);
    if (rel.type === 'related' && [...relOf(r.id, rel.to), ...back].some(t => t !== 'related')) E(`${r.id}：${rel.to} と related のほかに別の関係もあります（どちらか一方に）`);
  }
  // 定理
  for (const r of K.theorems) {
    const at = r.id;
    if (!THEOREM_KINDS[r.kind]) E(`${at}：kind は ${Object.keys(THEOREM_KINDS).join('・')}`);
    if (!r.statement) E(`${at}：statement（正確な命題）がありません`);
    if (!r.conclusion) E(`${at}：conclusion（結論）がありません`);
    const hs = r.hypotheses || [];
    if (!hs.length) E(`${at}：hypotheses（仮定）がありません。仮定のない主張でも「なし」とは書かず、前提の対象（例：「A は n 次正方行列」）を仮定にします`);
    const hids = new Set();
    for (const h of hs) { if (!/^H\d+$/.test(h.id || '')) E(`${at}：仮定の id は H1, H2, …`); if (hids.has(h.id)) E(`${at}：仮定の id が重複：${h.id}`); hids.add(h.id); if (!h.text) E(`${at}：仮定 ${h.id} に text がありません`); }
    for (const u of r.uses || []) { if (!exists(u)) E(`${at}：uses の「${u}」がありません`); if (u === at) E(`${at}：uses に自分自身`); }
    for (const s of (r.proof && r.proof.steps) || []) { if (!s.text) E(`${at}：証明の段に text がありません`); for (const u of s.uses || []) { if (!exists(u)) E(`${at}：証明の段の uses「${u}」がありません`); else if (!(r.uses || []).includes(u)) E(`${at}：証明の段で使う「${u}」が定理の uses にありません`); } }
    if (!r.proof && !r.proofIdea) E(`${at}：proof か proofIdea が要ります`);
    for (const f of r.failures || []) {
      if (f.kind === 'misconception') { if (f.violates) E(`${at}：誤解しやすい例（misconception）に violates は書きません`); continue; }
      if (!Array.isArray(f.violates) || !f.violates.length) E(`${at}：適用できない例「${String(f.text).slice(0, 20)}…」に、破れている仮定（violates）がありません`);
      for (const v of f.violates || []) if (!hids.has(v)) E(`${at}：適用できない例の violates「${v}」が仮定にありません`);
    }
    if (!(r.failures || []).some(f => f.violates)) W(`${at}：仮定が破れると成り立たない例（failures の violates）がありません`);
  }
  // 循環（同値な概念をまとめてから）
  const rep = equivalenceClasses(K);
  const nodes = [...new Set(K.all.map(r => rep(r.id)))];
  const edges = dependencyEdges(K).filter(e => exists(e.to)).map(e => ({ from: rep(e.from), to: rep(e.to) }));
  for (const e of edges) if (e.from === e.to) E(`${e.from}：同値な概念どうしの間に依存の関係があります`);
  for (const c of findCycles(nodes, edges.filter(e => e.from !== e.to))) E(`循環参照：${c.join(' → ')}（依存の関係が一周しています）`);
  return { ok: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------- 関係の計算（表示用）
// 直接の関係（両方向）：[{ label, ids }]
export function relationsOf(K, id) {
  const r = K.byId.get(id);
  if (!r) return [];
  const out = [];
  const push = (label, ids) => { const u = [...new Set(ids)].filter(x => K.byId.has(x) && x !== id); if (u.length) out.push({ label, ids: u }); };
  if (r.type === 'concept') {
    for (const [type, spec] of Object.entries(RELATIONS)) {
      const fwd = (r.relations || []).filter(x => x.type === type).map(x => x.to);
      const back = K.concepts.filter(c => (c.relations || []).some(x => x.type === type && x.to === id)).map(c => c.id);
      if (spec.dir) { push(spec.label, fwd); push(spec.inverse, back); }
      else push(spec.label, [...fwd, ...back]);
    }
    push('この概念を使う定理', K.theorems.filter(t => (t.uses || []).includes(id)).map(t => t.id));
  } else {
    push('使う定義・補題', r.uses || []);
    push('この定理を使う定理', K.theorems.filter(t => (t.uses || []).includes(id)).map(t => t.id));
    push('この定理を利用する概念', K.concepts.filter(c => (c.relations || []).some(x => x.type === 'uses-theorem' && x.to === id)).map(c => c.id));
  }
  return out;
}
// 前提をさかのぼった全体（依存の辺の推移閉包）を、学ぶ順（前提が先）に
export function prerequisitesOf(K, id) {
  const dep = new Map();
  for (const e of dependencyEdges(K)) if (K.byId.has(e.to)) (dep.get(e.from) || dep.set(e.from, []).get(e.from)).push(e.to);
  const seen = new Set(), order = [];
  const visit = (x) => { if (seen.has(x)) return; seen.add(x); for (const y of dep.get(x) || []) visit(y); order.push(x); };
  visit(id);
  return order.filter(x => x !== id);
}
// 学ぶ順（全体）：前提が先のトポロジカル順。同じ深さは分野・名前の順
export function learningOrder(K, ids = K.all.map(r => r.id)) {
  const set = new Set(ids);
  const L = layers(K, ids);
  return [...set].sort((a, b) => L.get(a) - L.get(b) || a.localeCompare(b));
}
// 層：前提からの最長の道の長さ（閉路がない前提）
export function layers(K, ids) {
  const set = new Set(ids);
  const dep = new Map();
  for (const e of dependencyEdges(K)) if (set.has(e.from) && set.has(e.to)) (dep.get(e.from) || dep.set(e.from, []).get(e.from)).push(e.to);
  const L = new Map();
  const depth = (x, stack = new Set()) => {
    if (L.has(x)) return L.get(x);
    if (stack.has(x)) return 0;   // 閉路（検査で止める）でも止まるように
    stack.add(x);
    const d = Math.max(-1, ...(dep.get(x) || []).map(y => depth(y, stack))) + 1;
    stack.delete(x); L.set(x, d); return d;
  };
  for (const x of set) depth(x);
  return L;
}
// リッチ解説から：概念・定理 ID（旧 ID は今の ID に）→ それを使う問題（解説のある問題）
export function richUsage(K, richDocs) {
  const use = new Map();
  for (const doc of Object.values(richDocs || {})) {
    const ids = new Set();
    for (const b of doc.blocks || []) {
      for (const c of b.concepts || []) ids.add(c);
      if (b.kb) ids.add(b.kb);
      for (const m of JSON.stringify(b).matchAll(/\{\{([ct]):([a-z0-9.\-]+)\}\}/g)) ids.add(m[2]);
    }
    for (const c of doc.concepts || []) ids.add(c);
    for (const id of ids) { const r = K.resolve(id); if (r) (use.get(r.id) || use.set(r.id, new Set()).get(r.id)).add(doc.problem); }
  }
  return new Map([...use].map(([k, v]) => [k, [...v].sort()]));
}
// 自動で確かめた例の数
export function checkedExamples(r) {
  const items = [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])];
  return { checked: items.filter(x => x.check).length, total: items.length };
}
