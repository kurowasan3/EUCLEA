// 数学知識体系（euclea.kb/2、euclea.kb/1 も読める）：概念・定理・問題との関係の検査、関係の計算、循環の検出、証明の構造の検査
//   docs/design/MATHEMATICAL_LEARNING_DESIGN.md（v2）・docs/design/KNOWLEDGE_BASE_DESIGN.md（v1）。DOM を使わない。
//   ・関係は「数学的依存（defines・statement_uses）」「証明の依存（証明の段の uses）」「学ぶ順（＋learning_prerequisite・extends）」を分ける。
//   ・逆向きの関係・証明の依存（proof_requires）は保存せず、ここで計算する。
//   ・v1 のデータは migrateKB で v2 にして読む（元のデータは変えない）。

import { renderPlot } from './plot.js';
import { widgetState, WIDGETS } from './rich.js';

export const FILE_VERSION = '0.34.0';
export const KB_SCHEMA = 'euclea.kb/2';
export const KB_SCHEMA_V1 = 'euclea.kb/1';

export const AREAS = [
  { key: 'an', name: '解析学' },
  { key: 'sr', name: '数列・級数' },
  { key: 'la', name: '線形代数' },
  { key: 'de', name: '微分方程式' },
];
export const AREA_NAME = Object.fromEntries(AREAS.map(a => [a.key, a.name]));
// 概念の関係。graphs：どのグラフの辺になるか（math・learn・class）
export const RELATIONS = {
  defines: { label: '定義に使う概念', inverse: 'この概念を定義に使う概念', dir: true, target: 'concept', graphs: ['math', 'learn'] },
  learning_prerequisite: { label: '先に学ぶとよい', inverse: 'これを先に学ぶとよい項目', dir: true, target: 'any', graphs: ['learn'] },
  extends: { label: '発展させた元の概念', inverse: 'この概念を発展させた概念', dir: true, target: 'concept', graphs: ['learn'] },
  special_case_of: { label: '特殊な場合として含む概念（一般化）', inverse: 'この概念の特殊な場合', dir: true, target: 'concept', graphs: ['class'] },
  uses_theorem: { label: '扱うのに使う定理', inverse: 'この定理を使って扱う概念', dir: true, target: 'theorem', graphs: [] },
  equivalent: { label: '同値な概念', dir: false, target: 'concept', graphs: [] },
  related: { label: '関連する概念', dir: false, target: 'concept', graphs: [] },
};
// v1 → v2 の関係の名前
const V1_RELATION = { requires: 'learning_prerequisite', extends: 'extends', 'special-case-of': 'special_case_of', 'uses-theorem': 'uses_theorem', equivalent: 'equivalent', related: 'related' };
export const GRAPHS = {
  math: { name: '数学的依存', note: '定義に使う概念（defines）と、命題を述べるのに使う定義（statement_uses）' },
  proof: { name: '証明の依存', note: '定理の証明の各段で使う定義・定理・補題' },
  learn: { name: '学ぶ順', note: '数学的依存・証明の依存に、先に学ぶとよい（learning_prerequisite）・発展（extends）を加えたもの' },
  class: { name: '分類（特殊な場合）', note: '特殊な場合 → 一般' },
};
export const THEOREM_KINDS = { theorem: '定理', proposition: '命題', lemma: '補題', corollary: '系' };
export const STATEMENT_CLASSES = {
  definition: '定義（取り決め。標準的な定義と合っているかは人が確かめる）',
  'needs-proof': '一般の命題（自動では確かめていない。証明は人が確かめる）',
  computational: '有限の計算で決まる主張（検算で確かめた）',
};
// 検算の種類（runCheck の結果。テストで実際に走らせて食い違いがないことを確かめる）
export const CHECK_MODES = { exact: '厳密な計算', points: '有理数の点での厳密な一致（恒等式の証明ではない）', numeric: '浮動小数点の数値計算（証明ではない）', 'exact+numeric': '厳密な計算と数値計算' };
export const STEP_ROLES = { setup: '設定', claim: '主張', case: '場合', contradiction: '矛盾', conclusion: '結論' };
export const LINK_KINDS = {
  definition_understanding: '定義の理解',
  theorem_application: '定理の適用',
  proof: '証明',
  calculation: '計算',
  counterexample: '反例',
  conceptual_understanding: '概念の理解',
};
export const LINK_BASIS = { 'solution-read': '解答の本文を読んで確かめた', 'v1-title-match': '題名から選んだ候補（未確定）' };
const ID_RE = /^([ct])\.(an|sr|la|de)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORMER_RE = /^[ct]\.[a-z]{2}\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROBLEM_ID = /^[A-Z]{2}-[A-Z0-9]{2,3}-\d{3,4}$/;
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;
const isConceptId = (id) => typeof id === 'string' && id.startsWith('c.');
const isTheoremId = (id) => typeof id === 'string' && id.startsWith('t.');
const uniq = (xs) => [...new Set(xs)];

// ---------------------------------------------------------------- 移行（v1 → v2）
export function isV1(kb) {
  if (kb.schema) return kb.schema === KB_SCHEMA_V1;
  return [...(kb.concepts || []), ...(kb.theorems || [])].some(r => Array.isArray(r.uses) || (r.relations || []).some(x => V1_RELATION[x.type] && !RELATIONS[x.type]));
}
export function migrateKB(kb) {
  if (!isV1(kb)) return kb;
  const links = [];
  const linkOf = (r, p) => ({ problem: p, target: r.id, kind: null, evidence: '', basis: 'v1-title-match', author: (r.provenance || {}).author || 'ai', status: 'draft' });
  const concepts = (kb.concepts || []).map(r => {
    const o = { ...r, relations: (r.relations || []).map(x => ({ type: V1_RELATION[x.type] || x.type, to: x.to })), migratedFrom: KB_SCHEMA_V1 };
    for (const p of r.problems || []) links.push(linkOf(r, p));
    delete o.problems;
    return o;
  });
  const theorems = (kb.theorems || []).map(r => {
    const src = (r.proof && r.proof.steps) || [];
    const steps = src.map((s, i) => ({ id: `S${i + 1}`, role: i === src.length - 1 ? 'conclusion' : 'claim', text: s.text, uses: s.uses || [], hypotheses: [], from: i ? [`S${i}`] : [] }));
    const inSteps = new Set(steps.flatMap(s => s.uses));
    const o = { ...r, statement_uses: (r.uses || []).filter(u => !inSteps.has(u)), proof: { structure: 'legacy', steps }, migratedFrom: KB_SCHEMA_V1 };
    for (const p of r.problems || []) links.push(linkOf(r, p));
    delete o.uses; delete o.problems;
    return o;
  });
  return { schema: KB_SCHEMA, migratedFrom: KB_SCHEMA_V1, concepts, theorems, links: [...(kb.links || []), ...links] };
}

// ---------------------------------------------------------------- 索引
export function indexKB(kb0) {
  const kb = migrateKB(kb0);
  const all = [...(kb.concepts || []).map(r => ({ ...r, type: 'concept' })), ...(kb.theorems || []).map(r => ({ ...r, type: 'theorem' }))];
  const byId = new Map(), former = new Map();
  for (const r of all) byId.set(r.id, r);
  for (const r of all) for (const f of r.former || []) if (!byId.has(f)) former.set(f, r.id);
  const resolve = (id) => byId.get(id) || (former.has(id) ? byId.get(former.get(id)) : null);
  const links = kb.links || [];
  return { kb, all, byId, former, resolve, links, concepts: all.filter(r => r.type === 'concept'), theorems: all.filter(r => r.type === 'theorem') };
}
// 証明の依存（証明の段の uses の和）
export function proofRequires(r) {
  return uniq(((r.proof && r.proof.steps) || []).flatMap(s => s.uses || []));
}
// グラフの辺（A → B：A が B に依存する）。view：math・proof・learn・class
export function edgesOf(K, view = 'learn') {
  const out = [];
  const add = (from, to, type) => { if (K.byId.has(to)) out.push({ from, to, type }); };
  for (const r of K.all) {
    if (r.type === 'concept') {
      for (const x of r.relations || []) if (((RELATIONS[x.type] || {}).graphs || []).includes(view)) add(r.id, x.to, x.type);
    } else {
      if (view === 'math' || view === 'learn') for (const u of r.statement_uses || []) add(r.id, u, 'statement_uses');
      if (view === 'proof' || view === 'learn') for (const u of proofRequires(r)) add(r.id, u, 'proof_requires');
      if (view === 'learn') for (const x of r.relations || []) if (x.type === 'learning_prerequisite') add(r.id, x.to, x.type);
    }
  }
  const seen = new Set();
  return out.filter(e => { const k = `${e.from}>${e.to}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
export const dependencyEdges = (K) => edgesOf(K, 'learn');

function equivalenceClasses(K) {
  const parent = new Map();
  const find = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
  for (const r of K.concepts) for (const rel of r.relations || []) if (rel.type === 'equivalent' && K.byId.has(rel.to)) {
    const a = find(r.id), b = find(rel.to); if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }
  return find;
}
// 強連結成分（Tarjan、再帰なし）
export function findCycles(nodes, edges) {
  const adj = new Map(nodes.map(n => [n, []]));
  for (const e of edges) if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  let index = 0; const idx = new Map(), low = new Map(), on = new Set(), st = [], out = [];
  const strong = (v) => {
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

// ---------------------------------------------------------------- 証明の構造の検査
export function validateProof(r, K) {
  const E = [];
  const at = r.id;
  const p = r.proof || {};
  const steps = p.steps || [];
  if (!steps.length) { E.push(`${at}：証明の段がありません`); return E; }
  if (!['steps', 'legacy'].includes(p.structure)) E.push(`${at}：proof.structure は steps か legacy`);
  const hids = new Set((r.hypotheses || []).map(h => h.id));
  const checkIds = new Set((r.checks || []).map(c => c.id));
  const pos = new Map();
  steps.forEach((s, i) => {
    if (!/^S\d+$/.test(s.id || '')) E.push(`${at}：証明の段の id は S1, S2, …（${s.id}）`);
    if (pos.has(s.id)) E.push(`${at}：証明の段の id が重複：${s.id}`);
    pos.set(s.id, i);
    if (!s.text) E.push(`${at}：${s.id} に text がありません`);
    if (s.role != null && !STEP_ROLES[s.role]) E.push(`${at}：${s.id} の role「${s.role}」は使えません`);
    for (const u of s.uses || []) {
      if (!K.byId.has(u)) E.push(`${at}：${s.id} の uses「${u}」が知識体系にありません${K.former.has(u) ? `（旧 ID。今は ${K.former.get(u)}）` : ''}`);
      if (u === r.id) E.push(`${at}：${s.id} で定理自身を使っています（循環論法）`);
    }
    for (const h of s.hypotheses || []) if (!hids.has(h)) E.push(`${at}：${s.id} の仮定「${h}」がありません`);
    if (s.check && !checkIds.has(s.check)) E.push(`${at}：${s.id} の check「${s.check}」に当たる検算がありません`);
  });
  steps.forEach((s, i) => {
    for (const f of s.from || []) {
      if (!pos.has(f)) E.push(`${at}：${s.id} の from「${f}」に当たる段がありません`);
      else if (pos.get(f) >= i) E.push(`${at}：${s.id} の from「${f}」は後ろの段（または自分）を指しています`);
    }
  });
  if (p.structure === 'legacy') return E;
  const last = steps[steps.length - 1];
  if (last.role !== 'conclusion') E.push(`${at}：最後の段（${last.id}）の role は conclusion`);
  for (const s of steps) {
    if (s.role === 'conclusion' || s.role === 'setup') continue;
    if (!(s.uses || []).length && !(s.hypotheses || []).length && !(s.from || []).length) E.push(`${at}：${s.id} に根拠（uses・hypotheses・from）がありません`);
  }
  if (last.role === 'conclusion' && !(last.from || []).length && steps.length > 1) E.push(`${at}：結論の段（${last.id}）の from がありません`);
  const reach = new Set([last.id]);
  for (let i = steps.length - 1; i >= 0; i--) if (reach.has(steps[i].id)) for (const f of steps[i].from || []) reach.add(f);
  for (const s of steps) if (!reach.has(s.id)) E.push(`${at}：${s.id} は結論に使われていません（from でつながっていない）`);
  const usedH = new Set(steps.flatMap(s => s.hypotheses || []));
  for (const h of hids) if (!usedH.has(h)) E.push(`${at}：仮定 ${h} が証明のどの段でも使われていません`);
  return E;
}

// ---------------------------------------------------------------- 検査
export function validateKB(kb0, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (kb0.schema && ![KB_SCHEMA, KB_SCHEMA_V1].includes(kb0.schema)) E(`schema が ${KB_SCHEMA}（または ${KB_SCHEMA_V1}）ではありません：${kb0.schema}`);
  const legacy = isV1(kb0);
  const K = indexKB(kb0);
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
    if (K.all.filter(x => (x.former || []).includes(f)).length > 1) E(`${r.id}：former「${f}」が2つ以上の項目にあります`);
  }
  const exists = (id) => K.byId.has(id);
  for (const r of K.all) {
    const at = r.id;
    if (!r.name) E(`${at}：name がありません`);
    if (!AREA_NAME[r.area]) E(`${at}：area「${r.area}」は使えません`);
    if (!r.category) W(`${at}：category がありません`);
    if (!legacy && 'problems' in r) E(`${at}：v2 では problems を書かず、問題との関係（links）に書きます`);
    for (const t of r.techniques || []) if (ctx.techniqueIds && !ctx.techniqueIds.has(t)) E(`${at}：解法カード「${t}」がありません`);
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
    if (r.type === 'theorem' && vf.statement === 'definition') E(`${at}：定理の verification.statement に definition は使えません`);
    const checkIds = new Set((r.checks || []).map(c => c.id));
    for (const ex of [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])]) {
      if (!ex || !ex.text) E(`${at}：例に text がありません`);
      if (ex && ex.check && !checkIds.has(ex.check)) E(`${at}：例の check「${ex.check}」に当たる検算がありません`);
    }
    for (const c of r.checks || []) if (c.mode != null && !CHECK_MODES[c.mode]) E(`${at}：検算 ${c.id} の mode「${c.mode}」は使えません`);
    if (vf.statement === 'computational' && !(r.checks || []).length) E(`${at}：computational なのに検算（checks）がありません`);
    const fids = new Set();
    for (const f of r.figures || []) {
      if (!f.id || fids.has(f.id)) E(`${at}：図の id がないか重複：${f.id}`);
      fids.add(f.id);
      if (!f.alt || String(f.alt).length < 15) E(`${at}：図 ${f.id} の代替テキスト（alt）が無いか短すぎます`);
      try {
        if (f.type === 'interactive') { if (!WIDGETS.includes(f.widget)) throw new Error(`widget「${f.widget}」`); widgetState(f, r.objects || {}); }
        else if (f.type === 'graph' || f.type === 'figure') renderPlot({ ...(f.plot || f.figure), alt: f.alt }, r.objects || {}, { uid: 'v' });
        else throw new Error(`type「${f.type}」`);
      } catch (e) { E(`${at}：図 ${f.id} を作れません：${e.message}`); }
    }
  }
  for (const r of K.concepts) {
    const at = r.id;
    if (!r.definition) E(`${at}：definition（定義）がありません`);
    if (!r.intuition) W(`${at}：intuition（直観的な説明）がありません`);
    const pairs = new Set();
    for (const rel of r.relations || []) {
      const spec = RELATIONS[rel.type];
      if (!spec) { E(`${at}：関係の種類「${rel.type}」は使えません${V1_RELATION[rel.type] ? '（v1 の名前）' : ''}`); continue; }
      if (rel.to === r.id) { E(`${at}：自分自身への関係（${rel.type}）`); continue; }
      if (!exists(rel.to)) { E(`${at}：関係（${rel.type}）の相手「${rel.to}」がありません${K.former.has(rel.to) ? `（旧 ID。今は ${K.former.get(rel.to)}）` : ''}`); continue; }
      if (spec.target === 'theorem' && !isTheoremId(rel.to)) E(`${at}：${rel.type} の相手は定理（t.）です：${rel.to}`);
      if (spec.target === 'concept' && !isConceptId(rel.to)) E(`${at}：${rel.type} の相手は概念（c.）です：${rel.to}`);
      const key = `${rel.type}>${rel.to}`;
      if (pairs.has(key)) E(`${at}：関係の重複（${rel.type} → ${rel.to}）`);
      pairs.add(key);
    }
  }
  const relOf = (a, b) => (K.byId.get(a)?.relations || []).filter(x => x.to === b).map(x => x.type);
  for (const r of K.concepts) for (const rel of r.relations || []) {
    if (!exists(rel.to) || !RELATIONS[rel.type]) continue;
    const here = relOf(r.id, rel.to), back = relOf(rel.to, r.id);
    if (rel.type === 'equivalent' && [...here, ...back].some(t => RELATIONS[t]?.dir)) E(`${r.id}：${rel.to} と同値なのに、向きのある関係もあります`);
    if (RELATIONS[rel.type].dir && back.includes(rel.type)) E(`${r.id}：${rel.to} との間で ${rel.type} が両方向にあります`);
    if (rel.type === 'related' && [...here, ...back].some(t => t !== 'related')) E(`${r.id}：${rel.to} と related のほかに別の関係もあります（どちらか一方に）`);
    if (rel.type === 'learning_prerequisite' && here.includes('defines')) E(`${r.id}：${rel.to} は定義に使う（defines）ので、learning_prerequisite は重ねて書きません`);
  }
  for (const r of K.theorems) {
    const at = r.id;
    if (!THEOREM_KINDS[r.kind]) E(`${at}：kind は ${Object.keys(THEOREM_KINDS).join('・')}`);
    if (!r.statement) E(`${at}：statement（正確な命題）がありません`);
    if (!r.conclusion) E(`${at}：conclusion（結論）がありません`);
    if (!legacy && 'uses' in r) E(`${at}：v2 では uses を書かず、statement_uses（命題に使う定義）と証明の段の uses に分けます`);
    const hs = r.hypotheses || [];
    if (!hs.length) E(`${at}：hypotheses（仮定）がありません`);
    const hids = new Set();
    for (const h of hs) { if (!/^H\d+$/.test(h.id || '')) E(`${at}：仮定の id は H1, H2, …`); if (hids.has(h.id)) E(`${at}：仮定の id が重複：${h.id}`); hids.add(h.id); if (!h.text) E(`${at}：仮定 ${h.id} に text がありません`); }
    for (const u of r.statement_uses || []) { if (!exists(u)) E(`${at}：statement_uses の「${u}」がありません`); else if (!isConceptId(u)) E(`${at}：statement_uses は概念（定義）だけ：${u}`); }
    if (!legacy && !Array.isArray(r.statement_uses)) E(`${at}：statement_uses（命題を述べるのに使う定義。無ければ空の配列）がありません`);
    for (const x of r.relations || []) {
      if (x.type !== 'learning_prerequisite') E(`${at}：定理の relations は learning_prerequisite だけ`);
      else if (!exists(x.to)) E(`${at}：learning_prerequisite の「${x.to}」がありません`);
    }
    if (!r.proofIdea) W(`${at}：proofIdea（証明の要点）がありません`);
    if (!legacy && !r.intuition) E(`${at}：intuition（直観的な説明）がありません`);
    for (const m of validateProof(r, K)) E(m);
    for (const f of r.failures || []) {
      if (f.kind === 'misconception') { if (f.violates) E(`${at}：誤解しやすい例（misconception）に violates は書きません`); continue; }
      if (!Array.isArray(f.violates) || !f.violates.length) E(`${at}：適用できない例「${String(f.text).slice(0, 20)}…」に、破れている仮定（violates）がありません`);
      for (const v of f.violates || []) if (!hids.has(v)) E(`${at}：適用できない例の violates「${v}」が仮定にありません`);
    }
    if (!(r.failures || []).some(f => f.violates)) W(`${at}：仮定が破れると成り立たない例（failures の violates）がありません`);
  }
  const lk = new Set();
  for (const l of K.links) {
    const at = `問題との関係 ${l.problem}→${l.target}`;
    if (!PROBLEM_ID.test(l.problem || '')) E(`${at}：問題IDでないもの`);
    else if (ctx.problemIds && !ctx.problemIds.has(l.problem)) E(`${at}：問題「${l.problem}」は公開中の問題にありません`);
    if (!K.resolve(l.target)) E(`${at}：「${l.target}」が知識体系にありません`);
    if (!LINK_BASIS[l.basis]) E(`${at}：basis は ${Object.keys(LINK_BASIS).join('・')}`);
    if (l.basis === 'solution-read') {
      if (!LINK_KINDS[l.kind]) E(`${at}：kind は ${Object.keys(LINK_KINDS).join('・')}`);
      if (!l.evidence || String(l.evidence).length < 10) E(`${at}：evidence（解答のどこで使うか）がありません`);
    }
    if (!legacy && l.basis === 'v1-title-match') E(`${at}：v2 のデータに題名だけで選んだ関係（v1-title-match）は書けません`);
    if (!['ai', 'human'].includes(l.author)) E(`${at}：author は ai か human`);
    if (l.status !== 'draft' && l.status !== 'reviewed') E(`${at}：status は draft か reviewed`);
    if (l.status === 'reviewed' && (!l.reviewer || AI_NAMES.test(l.reviewer))) E(`${at}：reviewed には人の確認者が要ります`);
    const key = `${l.problem}>${l.target}>${l.kind}`;
    if (lk.has(key)) E(`${at}：重複（${l.kind}）`);
    lk.add(key);
  }
  const rep = equivalenceClasses(K);
  const nodes = uniq(K.all.map(r => rep(r.id)));
  for (const view of ['math', 'proof', 'learn', 'class']) {
    const edges = edgesOf(K, view).map(e => ({ from: rep(e.from), to: rep(e.to) }));
    for (const e of edges) if (e.from === e.to) E(`${e.from}：同値な概念どうしの間に依存の関係があります（${GRAPHS[view].name}）`);
    for (const c of findCycles(nodes, edges.filter(e => e.from !== e.to))) E(`循環参照（${GRAPHS[view].name}）：${c.join(' → ')}`);
  }
  return { ok: errors.length === 0, errors, warnings, legacy };
}

// ---------------------------------------------------------------- 関係の計算（表示用）
export function relationsOf(K, id) {
  const r = K.byId.get(id);
  if (!r) return [];
  const out = [];
  const push = (label, ids, key) => { const u = uniq(ids).filter(x => K.byId.has(x) && x !== id); if (u.length) out.push({ label, ids: u, key }); };
  if (r.type === 'concept') {
    for (const [type, spec] of Object.entries(RELATIONS)) {
      const fwd = (r.relations || []).filter(x => x.type === type).map(x => x.to);
      const back = K.all.filter(c => (c.relations || []).some(x => x.type === type && x.to === id)).map(c => c.id);
      if (spec.dir) { push(spec.label, fwd, type); push(spec.inverse, back, type + ':inv'); }
      else push(spec.label, [...fwd, ...back], type);
    }
    push('この定義を命題に使う定理', K.theorems.filter(t => (t.statement_uses || []).includes(id)).map(t => t.id), 'statement_uses:inv');
    push('この定義を証明で使う定理', K.theorems.filter(t => proofRequires(t).includes(id)).map(t => t.id), 'proof_requires:inv');
  } else {
    push('命題に使う定義', r.statement_uses || [], 'statement_uses');
    push('証明で使う定義・定理・補題', proofRequires(r), 'proof_requires');
    push('先に学ぶとよい', (r.relations || []).filter(x => x.type === 'learning_prerequisite').map(x => x.to), 'learning_prerequisite');
    push('この定理を証明で使う定理', K.theorems.filter(t => proofRequires(t).includes(id)).map(t => t.id), 'proof_requires:inv');
    push('この定理を使って扱う概念', K.concepts.filter(c => (c.relations || []).some(x => x.type === 'uses_theorem' && x.to === id)).map(c => c.id), 'uses_theorem:inv');
    push('これを先に学ぶとよい項目', K.all.filter(c => (c.relations || []).some(x => x.type === 'learning_prerequisite' && x.to === id)).map(c => c.id), 'learning_prerequisite:inv');
  }
  return out;
}
export function prerequisitesOf(K, id, view = 'learn') {
  const dep = new Map();
  for (const e of edgesOf(K, view)) (dep.get(e.from) || dep.set(e.from, []).get(e.from)).push(e.to);
  const seen = new Set([id]), order = [];
  const stack = [[id, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1], [x, i] = top, ns = dep.get(x) || [];
    if (i < ns.length) { top[1]++; const y = ns[i]; if (!seen.has(y)) { seen.add(y); stack.push([y, 0]); } }
    else { stack.pop(); order.push(x); }
  }
  return order.filter(x => x !== id);
}
export function nextToLearn(K, id) {
  return uniq(edgesOf(K, 'learn').filter(e => e.to === id).map(e => e.from));
}
export function layers(K, ids, view = 'learn') {
  const set = new Set(ids);
  const dep = new Map();
  for (const e of edgesOf(K, view)) if (set.has(e.from) && set.has(e.to)) (dep.get(e.from) || dep.set(e.from, []).get(e.from)).push(e.to);
  const L = new Map();
  const depth = (x, stack = new Set()) => {
    if (L.has(x)) return L.get(x);
    if (stack.has(x)) return 0;
    stack.add(x);
    const d = Math.max(-1, ...(dep.get(x) || []).map(y => depth(y, stack))) + 1;
    stack.delete(x); L.set(x, d); return d;
  };
  for (const x of set) depth(x);
  return L;
}
export function learningOrder(K, ids = K.all.map(r => r.id)) {
  const L = layers(K, ids, 'learn');
  return [...new Set(ids)].sort((a, b) => L.get(a) - L.get(b) || a.localeCompare(b));
}
export function theoremsAbout(K, id) {
  const r = K.byId.get(id);
  if (!r || r.type !== 'concept') return [];
  return uniq([
    ...(r.relations || []).filter(x => x.type === 'uses_theorem').map(x => x.to),
    ...K.theorems.filter(t => (t.statement_uses || []).includes(id)).map(t => t.id),
  ]).filter(x => K.byId.has(x));
}
export function linksFor(K, id) {
  return K.links.filter(l => { const r = K.resolve(l.target); return r && r.id === id; });
}
export function linksForProblem(K, pid) {
  return K.links.filter(l => l.problem === pid && l.basis === 'solution-read' && K.resolve(l.target));
}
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
export function checkedExamples(r) {
  const items = [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])];
  return { checked: items.filter(x => x.check).length, total: items.length };
}
