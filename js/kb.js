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
export const THEOREM_KINDS = { theorem: '定理', proposition: '命題', lemma: '補題', corollary: '系', identity: '基本公式' };
// 証明に現れる事実の 4 種類（docs/design/PROOF_COMPLETENESS_DESIGN.md §1）
export const FACT_KINDS = { definition: '定義', theorem: '定理・補題', identity: '基本公式・恒等式', local_lemma: '証明内の補助命題' };
export const UNREGISTERED_KINDS = { definition: '定義', theorem: '定理・補題', identity: '基本公式・恒等式' };
// 証明の構造検査（6 つを別々に）。どれも推論そのものの正しさは確かめない
export const PROOF_CHECKS = {
  refs: { name: '参照先', desc: '段・局所補題が参照する定義・定理・仮定・段・検算がある' },
  cycles: { name: '循環', desc: '証明の依存を辿って自分に戻らない（定理自身を使わない）' },
  connection: { name: '段のつながりの形', desc: 'from は前の段だけを指し、setup・conclusion 以外の段に根拠があり、すべての段が結論につながる（推論の正しさは見ない）' },
  registered: { name: '根拠の登録', desc: 'この証明が直接使う事実が、すべて知識体系に登録されている（使う定理の証明の中の未登録は、その定理の検査で数え、「証明で使う知識」に表示する）' },
  hypotheses: { name: '仮定の使用', desc: 'すべての仮定がどこかの段で使われている（使われない仮定は警告。証明の誤りとは限らない）' },
  conclusion: { name: '結論', desc: '最後の段が結論で、前の段から導いている' },
};
export const ODE_VALUED = { scalar: 'スカラー値', vector: 'ベクトル値（連立）' };
export const ODE_FIELDS = { domain: '定義域', codomain: '値域', initial: '初期条件', continuity: '連続性', lipschitz: 'リプシッツ条件', existence: '解の存在', uniqueness: '解の一意性' };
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
// 問題との関係の使われ方と根拠の場所（Phase 8）
export const LINK_USAGE = { uses: '解答で使う', states: '問題文に出てくる（解答の本文で使うことは確かめていない）', generalizes: '一般化した内容を扱う（この項目そのものは使わない）', illustrates: '例・反例として扱う' };
export const EVIDENCE_IN = { statement: '問題文', solution: '解答', both: '問題文と解答' };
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
  const K = { kb, all, byId, former, resolve, links, concepts: all.filter(r => r.type === 'concept'), theorems: all.filter(r => r.type === 'theorem') };
  indexItems(K, kb);
  return K;
}
// 証明の依存（証明の段の uses の和）
export function proofRequires(r) {
  const p = r.proof || {};
  return uniq([...(p.steps || []).flatMap(s => s.uses || []), ...(p.lemmas || []).flatMap(l => l.uses || [])]);
}
// 事実の種類（ID から）
export function factKind(K, id) {
  const x = K.byId.get(id);
  if (!x) return null;
  return x.type === 'concept' ? 'definition' : x.kind === 'identity' ? 'identity' : 'theorem';
}
// 証明で使う知識：種類ごとに、ID（または局所補題・未登録の文）と使う段の一覧
export function proofFacts(K, r) {
  const p = r.proof || {}, out = { definition: [], theorem: [], identity: [], local_lemma: [], unregistered: [] };
  const add = (kind, key, item, sid) => { let e = out[kind].find(x => x.key === key); if (!e) out[kind].push(e = { key, ...item, steps: [] }); if (sid && !e.steps.includes(sid)) e.steps.push(sid); };
  const lemmaOf = new Map((p.lemmas || []).map(l => [l.id, l]));
  for (const s of p.steps || []) {
    for (const u of s.uses || []) { const k = factKind(K, u); if (k) add(k, u, { id: u }, s.id); }
    for (const l of s.lemmas || []) if (lemmaOf.has(l)) add('local_lemma', l, { id: l, lemma: lemmaOf.get(l) }, s.id);
    for (const x of s.unregistered || []) add('unregistered', `${x.kind}:${x.text}`, { kind: x.kind, text: x.text }, s.id);
  }
  for (const l of p.lemmas || []) {
    for (const u of l.uses || []) { const k = factKind(K, u); if (k) add(k, u, { id: u }, l.id); }
    for (const x of l.unregistered || []) add('unregistered', `${x.kind}:${x.text}`, { kind: x.kind, text: x.text }, l.id);
  }
  return out;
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

// ---------------------------------------------------------------- 証明の構造検査（6 つを別々に）
function proofCycleMembers(K) {
  if (!K._proofCyc) { const cs = findCycles(K.all.map(r => r.id), edgesOf(K, 'proof')); K._proofCyc = new Map(cs.flatMap(c => c.map(x => [x, c]))); }
  return K._proofCyc;
}
export function proofReport(r, K) {
  const at = r.id;
  const R = Object.fromEntries(Object.keys(PROOF_CHECKS).map(k => [k, { status: 'pass', msgs: [] }]));
  const fail = (k, m) => { R[k].status = 'fail'; R[k].msgs.push(m); };
  const warn = (k, m) => { if (R[k].status === 'pass') R[k].status = 'warn'; R[k].msgs.push(m); };
  const p = r.proof || {}, steps = p.steps || [], lemmas = p.lemmas || [];
  if (!steps.length) { fail('conclusion', `${at}：証明の段がありません`); return R; }
  if (!['steps', 'legacy'].includes(p.structure)) fail('connection', `${at}：proof.structure は steps か legacy`);
  const hids = new Set((r.hypotheses || []).map(h => h.id));
  const checkIds = new Set((r.checks || []).map(c => c.id));
  const lids = new Map();
  const refUse = (where, u) => {
    if (!K.byId.has(u)) fail('refs', `${at}：${where} の uses「${u}」が知識体系にありません${K.former.has(u) ? `（旧 ID。今は ${K.former.get(u)}）` : ''}`);
    if (u === r.id) fail('cycles', `${at}：${where} で定理自身を使っています（循環論法）`);
  };
  const refUnreg = (where, list) => {
    if (list != null && !Array.isArray(list)) { fail('refs', `${at}：${where} の unregistered は配列`); return; }
    for (const x of list || []) {
      if (!UNREGISTERED_KINDS[x.kind]) fail('refs', `${at}：${where} の未登録の根拠の kind は ${Object.keys(UNREGISTERED_KINDS).join('・')}`);
      if (!x.text || String(x.text).length < 8) fail('refs', `${at}：${where} の未登録の根拠に text（何を使うか）がありません`);
      warn('registered', `${where}：未登録の${UNREGISTERED_KINDS[x.kind] || '根拠'}「${String(x.text || '').slice(0, 40)}」`);
    }
  };
  lemmas.forEach((l) => {
    if (!/^L\d+$/.test(l.id || '')) fail('refs', `${at}：局所補題の id は L1, L2, …（${l.id}）`);
    if (lids.has(l.id)) fail('refs', `${at}：局所補題の id が重複：${l.id}`);
    lids.set(l.id, l);
    if (!l.statement) fail('refs', `${at}：局所補題 ${l.id} に statement がありません`);
    if (!l.justification) fail('connection', `${at}：局所補題 ${l.id} に justification（なぜ成り立つか）がありません`);
    for (const u of l.uses || []) refUse(`局所補題 ${l.id}`, u);
    for (const h of l.hypotheses || []) if (!hids.has(h)) fail('refs', `${at}：局所補題 ${l.id} の仮定「${h}」がありません`);
    refUnreg(`局所補題 ${l.id}`, l.unregistered);
  });
  const pos = new Map();
  steps.forEach((s, i) => {
    if (!/^S\d+$/.test(s.id || '')) fail('refs', `${at}：証明の段の id は S1, S2, …（${s.id}）`);
    if (pos.has(s.id)) fail('refs', `${at}：証明の段の id が重複：${s.id}`);
    pos.set(s.id, i);
    if (!s.text) fail('refs', `${at}：${s.id} に text がありません`);
    if (s.role != null && !STEP_ROLES[s.role]) fail('refs', `${at}：${s.id} の role「${s.role}」は使えません`);
    for (const u of s.uses || []) refUse(s.id, u);
    for (const l of s.lemmas || []) if (!lids.has(l)) fail('refs', `${at}：${s.id} の局所補題「${l}」がありません`);
    for (const h of s.hypotheses || []) if (!hids.has(h)) fail('refs', `${at}：${s.id} の仮定「${h}」がありません`);
    if (s.check && !checkIds.has(s.check)) fail('refs', `${at}：${s.id} の check「${s.check}」に当たる検算がありません`);
    refUnreg(s.id, s.unregistered);
    if (/未登録/.test(s.note || '') && !(s.unregistered || []).length) warn('registered', `${s.id}：補足に「未登録」とあるが、未登録の根拠（unregistered）に書いていない`);
  });
  for (const [id] of lids) if (!steps.some(s => (s.lemmas || []).includes(id))) warn('connection', `局所補題 ${id} がどの段からも使われていません`);
  steps.forEach((s, i) => {
    for (const f of s.from || []) {
      if (!pos.has(f)) fail('refs', `${at}：${s.id} の from「${f}」に当たる段がありません`);
      else if (pos.get(f) >= i) fail('connection', `${at}：${s.id} の from「${f}」は後ろの段（または自分）を指しています`);
    }
  });
  // 本文の中の参照（H#・S#・L#・C#）：存在し、段は前（または自分）を指す。{{t:ID}} の後ろ 40 文字以内の参照は、その定理の中を指す（警告）
  const cids = new Set((r.conclusionParts || []).map(c => c.id));
  const textRefs = (where, text, idx) => {
    const plain = String(text || '').replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, (m) => ' '.repeat(m.length));
    const xr = [...plain.matchAll(/\{\{t:([a-z0-9.\-]+)\}\}/g)].map(m => ({ id: m[1], end: m.index + m[0].length }));
    for (const m of plain.matchAll(/(?<![A-Za-z_\\])([HSLC])(\d+)(?![0-9])/g)) {
      const tok = m[1] + m[2];
      const x = xr.filter(y => y.end <= m.index && m.index - y.end <= 40).pop();
      if (x) {
        const o = K.resolve(x.id), op = (o && o.proof) || {};
        const ids = new Set(o && o.type === 'theorem' ? [...(o.hypotheses || []), ...(o.conclusionParts || []), ...(op.steps || []), ...(op.lemmas || [])].map(y => y.id) : []);
        if (!ids.has(tok)) warn('refs', `${where}：本文の「${tok}」が ${x.id} にありません`);
        continue;
      }
      const ok = m[1] === 'H' ? hids.has(tok) : m[1] === 'C' ? cids.has(tok) : m[1] === 'L' ? lids.has(tok) : pos.has(tok) && (idx < 0 || pos.get(tok) <= idx);
      if (!ok) warn('refs', `${where}：本文の参照「${tok}」が、この定理の仮定・結論・段・局所補題にありません（後ろの段を指す場合を含む）${m[1] === 'C' ? '。他の定理の結論なら {{t:ID}} の後ろに書く' : ''}`);
    }
  };
  steps.forEach((s, i) => textRefs(s.id, `${s.text} ${s.note || ''}`, i));
  lemmas.forEach((l) => textRefs(`局所補題 ${l.id}`, `${l.statement} ${l.justification}`, -1));
  const cyc = proofCycleMembers(K).get(r.id);
  if (cyc) fail('cycles', `${at}：証明の依存が循環しています：${cyc.join(' → ')}`);
  if (p.structure === 'legacy') return R;
  const last = steps[steps.length - 1];
  if (last.role !== 'conclusion') fail('conclusion', `${at}：最後の段（${last.id}）の role は conclusion`);
  if (last.role === 'conclusion' && !(last.from || []).length && steps.length > 1) fail('conclusion', `${at}：結論の段（${last.id}）の from がありません`);
  for (const s of steps) {
    if (s.role === 'conclusion' || s.role === 'setup') continue;
    if (!(s.uses || []).length && !(s.hypotheses || []).length && !(s.from || []).length && !(s.lemmas || []).length && !(s.unregistered || []).length)
      fail('connection', `${at}：${s.id} に根拠（uses・lemmas・hypotheses・from・unregistered）がありません`);
  }
  const reach = new Set([last.id]);
  for (let i = steps.length - 1; i >= 0; i--) if (reach.has(steps[i].id)) for (const f of steps[i].from || []) reach.add(f);
  for (const s of steps) if (!reach.has(s.id)) fail('connection', `${at}：${s.id} は結論に使われていません（from でつながっていない）`);
  // 結論の部分（C#）と、それを示す段（shows）の対応。結論の部分があるのに示す段がない＝命題の一部が証明されていない可能性
  for (const s of steps) for (const c of s.shows || []) if (!cids.has(c)) warn('conclusion', `${s.id} の shows「${c}」は結論の部分（C#）にありません`);
  for (const c of r.conclusionParts || []) if (!steps.some(s => (s.shows || []).includes(c.id))) warn('conclusion', `結論の部分 ${c.id} を示す段（shows）がありません（命題のこの部分が証明されていない可能性）`);
  const usedH = new Set([...steps.flatMap(s => s.hypotheses || []), ...lemmas.flatMap(l => l.hypotheses || [])]);
  for (const h of hids) if (!usedH.has(h)) warn('hypotheses', `仮定 ${h} が証明のどの段でも使われていません（余分な仮定か、段に書き漏らした可能性）`);
  return R;
}
// 証明の依存を辿った先（その定理の証明が使う定理・補題の証明）にある未登録の根拠
export function inheritedUnregistered(K, id) {
  const seen = new Set([id]), stack = [id], out = [];
  while (stack.length) {
    const x = K.byId.get(stack.pop());
    for (const u of x.type === 'theorem' ? proofRequires(x) : []) {
      if (seen.has(u) || !K.byId.has(u)) continue;
      seen.add(u); stack.push(u);
      const y = K.byId.get(u);
      if (y.type === 'theorem') for (const f of proofFacts(K, y).unregistered) out.push({ via: u, kind: f.kind, text: f.text });
    }
  }
  return out;
}
// 構造の誤り（fail）だけの一覧（Phase 5 からの互換）
export function validateProof(r, K) {
  const R = proofReport(r, K);
  return Object.values(R).filter(x => x.status === 'fail').flatMap(x => x.msgs);
}
export function proofSummary(R) {
  const v = Object.values(R);
  return { fail: v.filter(x => x.status === 'fail').length, warn: v.filter(x => x.status === 'warn').length, pass: v.filter(x => x.status === 'pass').length };
}

// グラフごとの循環（同値な概念をまとめてから）
export function graphCycles(K) {
  const rep = equivalenceClasses(K);
  const nodes = uniq(K.all.map(r => rep(r.id)));
  const out = {};
  for (const view of ['math', 'proof', 'learn', 'class']) {
    const edges = edgesOf(K, view).map(e => ({ from: rep(e.from), to: rep(e.to) }));
    out[view] = { selfEquivalent: uniq(edges.filter(e => e.from === e.to).map(e => e.from)), cycles: findCycles(nodes, edges.filter(e => e.from !== e.to)) };
  }
  return out;
}
const normText = (x) => String(x || '').replace(/[\s　、。，．,.()（）]/g, '').toLowerCase();
export function duplicatesOf(K) {
  const out = [];
  const seen = (what, key, val, id, map) => { if (!key) return; const e = map.get(key); if (e) { if (!e.ids.includes(id)) e.ids.push(id); } else map.set(key, { what, value: val, ids: [id] }); };
  const names = new Map(), stm = new Map();
  for (const r of K.all) {
    for (const n of uniq([r.name, ...(r.aliases || [])])) seen('名前・別名', normText(n), n, r.id, names);
    if (r.type === 'theorem') seen('命題の文', normText(r.statement), String(r.statement).slice(0, 30), r.id, stm);
  }
  for (const m of [names, stm]) for (const e of m.values()) if (e.ids.length > 1) out.push(e);
  return out;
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
    for (const s of r.sources || []) {
      if (!s.title) E(`${at}：出典に title がありません`);
      if (typeof s.checked !== 'boolean') E(`${at}：出典の checked（記述と照合したか）がありません`);
      const lc = s.locator;
      if (lc != null && typeof lc !== 'string') {
        if (typeof lc !== 'object' || Object.keys(lc).some(k => !['chapter', 'section', 'page'].includes(k))) E(`${at}：出典の locator は { chapter, section, page }`);
        if (lc.page != null && s.checked !== true) E(`${at}：出典の頁（locator.page）は、記述と照合した出典（checked: true）にだけ書けます（照合していない頁番号を作らない）`);
      } else if (typeof lc === 'string' && s.checked !== true) E(`${at}：出典の位置（locator）は、記述と照合した出典にだけ文字で書けます`);
    }
    const pv = r.provenance || {};
    if (!['ai', 'human'].includes(pv.author)) E(`${at}：provenance.author は ai か human`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pv.created || '')) E(`${at}：provenance.created（YYYY-MM-DD）がありません`);
    const rv = r.review || {};
    if (!['draft', 'reviewed'].includes(rv.status)) E(`${at}：review.status は draft か reviewed`);
    if (rv.status === 'reviewed') {
      if (!rv.reviewer || AI_NAMES.test(rv.reviewer)) E(`${at}：reviewed には人の確認者（review.reviewer）が要ります。AI は確認者にできません`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rv.reviewed || '')) E(`${at}：reviewed には確認した日（review.reviewed）が要ります`);
      basisErrors(at, r, E, W);
    } else if (rv.reviewer || rv.reviewed || rv.basis) E(`${at}：draft なのに確認者・確認日・照合値が書いてあります`);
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
    if (r.ode && !ODE_VALUED[r.ode.valued]) E(`${at}：ode.valued は scalar か vector`);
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
    const rep = proofReport(r, K);
    for (const [k, x] of Object.entries(rep)) {
      if (k === 'cycles') { for (const m of x.msgs) if (/循環論法/.test(m)) E(m); continue; }   // 定理どうしの循環は下のグラフの検査で
      if (x.status === 'fail') for (const m of x.msgs) E(m);
      else if (x.status === 'warn') for (const m of x.msgs) W(`${at}：${m}`);
    }
    const cps = r.conclusionParts || [];
    const cids = new Set();
    for (const c of cps) { if (!/^C\d+$/.test(c.id || '') || cids.has(c.id) || !c.text) E(`${at}：conclusionParts は { id: C1…, text }（重複なし）`); cids.add(c.id); }
    if (r.ode) {
      if (!ODE_VALUED[r.ode.valued]) E(`${at}：ode.valued は scalar か vector`);
      for (const [k, v] of Object.entries(r.ode)) {
        if (k === 'valued') continue;
        if (!ODE_FIELDS[k]) E(`${at}：ode の「${k}」は使えません`);
        else if (!(hids.has(v) || cids.has(v))) E(`${at}：ode.${k} の「${v}」が仮定（H#）にも結論の部分（C#）にもありません`);
      }
    }
    const vecByStatement = (r.statement_uses || []).some(u => K.byId.get(u)?.ode?.valued === 'vector');
    if (vecByStatement && r.ode?.valued !== 'vector') E(`${at}：ベクトル値（連立）の方程式を命題に使うので、ode.valued は vector`);
    if (r.ode?.valued === 'vector' || vecByStatement) {
      for (const u of proofRequires(r)) if (K.byId.get(u)?.ode?.valued === 'scalar') E(`${at}：連立（ベクトル値）の方程式の証明で、スカラー版の「${K.byId.get(u).name}」（${u}）を使っています`);
    }
    for (const f of r.failures || []) {
      if (f.kind === 'misconception') { if (f.violates) E(`${at}：誤解しやすい例（misconception）に violates は書きません`); continue; }
      if (!Array.isArray(f.violates) || !f.violates.length) E(`${at}：適用できない例「${String(f.text).slice(0, 20)}…」に、破れている仮定（violates）がありません`);
      for (const v of f.violates || []) if (!hids.has(v)) E(`${at}：適用できない例の violates「${v}」が仮定にありません`);
    }
    if (!(r.failures || []).some(f => f.violates)) W(`${at}：仮定が破れると成り立たない例（failures の violates）がありません`);
  }
  const lk = new Set(), lp = new Set();
  for (const l of K.links) {
    const at = `問題との関係 ${l.problem}→${l.target}`;
    if (!PROBLEM_ID.test(l.problem || '')) E(`${at}：問題IDでないもの`);
    else if (ctx.problemIds && !ctx.problemIds.has(l.problem)) E(`${at}：問題「${l.problem}」は公開中の問題にありません`);
    if (!K.resolve(l.target)) E(`${at}：「${l.target}」が知識体系にありません`);
    if (!LINK_BASIS[l.basis]) E(`${at}：basis は ${Object.keys(LINK_BASIS).join('・')}`);
    if (l.basis === 'solution-read') {
      if (!LINK_KINDS[l.kind]) E(`${at}：kind は ${Object.keys(LINK_KINDS).join('・')}`);
      if (!l.evidence || String(l.evidence).length < 10) E(`${at}：evidence（解答のどこで使うか）がありません`);
      if (l.usage === 'uses' && l.evidenceIn === 'statement') W(`${at}：usage が「解答で使う」なのに、根拠の場所が問題文だけ（解答で使うなら evidenceIn は solution か both、確かめられないなら usage は states）`);
      if (l.usage === 'states' && l.evidenceIn && l.evidenceIn !== 'statement') W(`${at}：usage が「問題文に出てくる（解答では確かめていない）」なのに、根拠の場所に解答を含む`);
    }
    if (!legacy && l.basis === 'v1-title-match') E(`${at}：v2 のデータに題名だけで選んだ関係（v1-title-match）は書けません`);
    if (!['ai', 'human'].includes(l.author)) E(`${at}：author は ai か human`);
    if (l.status !== 'draft' && l.status !== 'reviewed') E(`${at}：status は draft か reviewed`);
    if (l.status === 'reviewed' && (!l.reviewer || AI_NAMES.test(l.reviewer))) E(`${at}：reviewed には人の確認者が要ります`);
    const key = `${l.problem}>${l.target}>${l.kind}`;
    if (lk.has(key)) E(`${at}：重複（${l.kind}）`);
    lk.add(key);
    if (l.secondaryKinds != null && (!Array.isArray(l.secondaryKinds) || l.secondaryKinds.some(k => !LINK_KINDS[k] || k === l.kind) || new Set(l.secondaryKinds).size !== l.secondaryKinds.length)) E(`${at}：secondaryKinds は kind 以外の関係の種類の配列（重複なし）`);
    if (l.usage != null && !LINK_USAGE[l.usage]) E(`${at}：usage は ${Object.keys(LINK_USAGE).join('・')}`);
    if (l.evidenceIn != null && !EVIDENCE_IN[l.evidenceIn]) E(`${at}：evidenceIn は ${Object.keys(EVIDENCE_IN).join('・')}`);
    const r = K.resolve(l.target), pk = `${l.problem}>${r ? r.id : l.target}`;
    if (lp.has(pk)) W(`${at}：同じ問題と項目の関係が複数あります（種類は 1 つの関係の secondaryKinds にまとめる）`);
    lp.add(pk);
  }
  const G = graphCycles(K);
  for (const view of Object.keys(G)) {
    for (const x of G[view].selfEquivalent) E(`${x}：同値な概念どうしの間に依存の関係があります（${GRAPHS[view].name}）`);
    for (const c of G[view].cycles) E(`循環参照（${GRAPHS[view].name}）：${c.join(' → ')}`);
  }
  // 重複の検査（同じ定理・概念を二重に登録しない）：名前・別名・命題の文
  for (const d of duplicatesOf(K)) E(`重複：${d.what}「${d.value}」が ${d.ids.join('・')} にあります`);
  // 学習カード・講義のための拡張項目（Phase 2a）。書いてある項目だけを検査する（無ければ何も増えない）
  const ext = validateExtensions(K, ctx);
  errors.push(...ext.errors); warnings.push(...ext.warnings);
  return { ok: errors.length === 0, errors, warnings, legacy };
}

// ---------------------------------------------------------------- 学習カード・講義のための拡張（Phase 2a）
//   docs/design/LEARNING_SYSTEM_DESIGN.md §5・§11-3。形式は euclea.kb/2 のまま、項目を足すだけ（古い版のアプリは知らない項目を読み飛ばす）。
//   ・fields・relatedFields・units：分類（content/taxonomy.json の分野・content/syllabus.json の単元）との対応
//   ・例・反例の ID（x.…）：概念・定理の examples・nonExamples・failures の要素に id を書くか、独立した記録（kb.examples）にする。
//     講義・カード・証明の練習から参照されるものにだけ付ける（全件に機械的に振らない）
//   ・比較（m.…、kb.comparisons）：似た概念・定理の違いを観点ごとの表で
//   ・証明の段の display：段の番号（S#）を含まない表示用の文（並べ替えの練習で、番号から順が分かってしまうのを防ぐ）
export const ITEM_KINDS = { example: '例', counterexample: '反例' };
export const ITEM_ROLES = { example: '例', 'non-example': '例でないもの', violates: '仮定が破れる例', boundary: '境界の例' };
const INLINE_ROLES = { examples: 'example', nonExamples: 'non-example', failures: 'failure' };
const X_ID = /^x\.(an|sr|la|de)\.[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)*$/;
const M_ID = /^m\.(an|sr|la|de)\.[a-z0-9][a-z0-9-]*$/;
const FIELD_KEY = /^[A-Z][A-Z0-9]-\d{2}$/;
function indexItems(K, kb) {
  const items = new Map(), comparisons = new Map();
  for (const r of K.all) for (const [key, role] of Object.entries(INLINE_ROLES)) {
    for (const x of r[key] || []) if (x && x.id) items.set(x.id, { ...x, type: 'item', inline: true, parent: r.id, role, kind: x.kind === 'misconception' ? 'misconception' : role === 'example' ? 'example' : 'counterexample', area: r.area, fields: r.fields });   // failures の kind（misconception：誤解しやすい点）は残す
  }
  for (const x of kb.examples || []) if (x && x.id && !items.has(x.id)) items.set(x.id, { ...x, type: 'item', inline: false });
  for (const m of kb.comparisons || []) if (m && m.id) comparisons.set(m.id, { ...m, type: 'comparison' });
  K.items = items;
  K.comparisons = comparisons;
  // 概念・定理・例・反例・比較のどれでも引く（今までの resolve は概念・定理だけのまま。既存の画面・検査の前提を変えない）
  K.resolveAny = (id) => K.resolve(id) || items.get(id) || comparisons.get(id) || null;
}
// 段の本文（text・note）が指す、同じ証明の段の番号（S#）。数式の中・{{t:ID}} の直後（他の定理の中）は除く
export function stepLabelRefs(step) {
  const plain = `${step.text || ''} ${step.note || ''}`.replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, (m) => ' '.repeat(m.length));
  const xr = [...plain.matchAll(/\{\{t:([a-z0-9.\-]+)\}\}/g)].map(m => m.index + m[0].length);
  const out = [];
  for (const m of plain.matchAll(/(?<![A-Za-z_\\])S(\d+)(?![0-9])/g)) {
    if (xr.some(end => end <= m.index && m.index - end <= 40)) continue;
    out.push('S' + m[1]);
  }
  return [...new Set(out)];
}
// 並べ替えの練習に使えるか：番号を含む段に、番号を含まない表示用の文（display）があること
export function orderReadiness(r) {
  const steps = (r.proof && r.proof.steps) || [];
  const missing = steps.filter(s => stepLabelRefs(s).length && !s.display).map(s => s.id);
  return { eligible: steps.length >= 3 && !missing.length, missing, steps: steps.length };
}
function reviewErrors(at, r, E, W = () => {}) {
  const pv = r.provenance || {};
  if (!['ai', 'human'].includes(pv.author)) E(`${at}：provenance.author は ai か human`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pv.created || '')) E(`${at}：provenance.created（YYYY-MM-DD）がありません`);
  const rv = r.review || {};
  if (!['draft', 'reviewed'].includes(rv.status)) E(`${at}：review.status は draft か reviewed`);
  if (rv.status === 'reviewed') {
    if (!rv.reviewer || AI_NAMES.test(rv.reviewer)) E(`${at}：reviewed には人の確認者（review.reviewer）が要ります。AI は確認者にできません`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rv.reviewed || '')) E(`${at}：reviewed には確認した日（review.reviewed）が要ります`);
    basisErrors(at, r, E, W);
  } else if (rv.reviewer || rv.reviewed || rv.basis) E(`${at}：draft なのに確認者・確認日・照合値が書いてあります`);
}
// ---------------------------------------------------------------- 人の確認の照合値（Phase 2c。docs/design/LEARNING_SYSTEM_DESIGN.md §19）
//   確認したときの内容の指紋を review.basis に残し、今の内容と違えば「確認のあとで内容が変わった」として止める（問題の確認の照合値と同じ考え方）。
//   分類（fields・units など）・置き場所（lectures・field）・確認の欄そのものは数学の内容ではないので指紋に入れない。
//   キーの順序に依らない（キーを並べ替えて文字にする）。FNV-1a を 2 つの初期値で計算した 16 桁
const BASIS_OMIT = new Set(['review', 'type', 'fields', 'relatedFields', 'units', 'techniques', 'lectures', 'field']);
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
function fnv(s, h) {
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
export function contentBasis(r) {
  const o = {};
  for (const k of Object.keys(r || {})) if (!BASIS_OMIT.has(k)) o[k] = r[k];
  const s = canon(o);
  return fnv(s, 0x811c9dc5) + fnv(s, 0x01000193);
}
// 確認の状態：reviewed（人が確認し、そのあと内容が変わっていない）・stale（確認済みと書いてあるが、照合値が無いか今の内容と違う）・draft
export function reviewOf(r) {
  const rv = (r && r.review) || {};
  if (rv.status !== 'reviewed') return 'draft';
  return rv.basis && rv.basis === contentBasis(r) ? 'reviewed' : 'stale';
}
// 知識体系の項目が今も人の確認済みか（中の例・反例は、属する概念・定理の確認で決まる）
export function reviewedNow(K, id) {
  const r = K.resolveAny ? K.resolveAny(id) : K.resolve(id);
  if (!r) return false;
  const base = r.type === 'item' && r.inline ? K.resolve(r.parent) : r;
  return !!base && reviewOf(base) === 'reviewed';
}
function basisErrors(at, r, E, W) {
  const rv = r.review || {};
  if (!rv.basis) W(`${at}：確認の照合値（review.basis）がありません（確認のあとで内容が変わったかを確かめられません。tools/learn_review.mjs で記録すると付きます）`);
  else if (rv.basis !== contentBasis(r)) E(`${at}：確認のあとで内容が変わりました（review.basis が今の内容と合いません）。確認し直すか、draft に戻します`);
}
// ctx.fieldKeys（分野キーの集合）・ctx.unitField（単元 ID → 分野キー）があれば、それと照合する
export function validateExtensions(K, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  const classify = (at, r, required) => {
    if (r.fields == null) { if (required) E(`${at}：fields（分野）がありません`); }
    else if (!Array.isArray(r.fields) || !r.fields.length) E(`${at}：fields は分野キーの配列（1 つ以上）`);
    for (const f of [...(r.fields || []), ...(r.relatedFields || [])]) {
      if (!FIELD_KEY.test(f)) E(`${at}：分野キー「${f}」の形が正しくありません`);
      else if (ctx.fieldKeys && !ctx.fieldKeys.has(f)) E(`${at}：分野「${f}」が分類（taxonomy）にありません`);
    }
    if (r.relatedFields != null && !Array.isArray(r.relatedFields)) E(`${at}：relatedFields は配列`);
    for (const f of r.relatedFields || []) if ((r.fields || []).includes(f)) E(`${at}：分野「${f}」が fields と relatedFields の両方にあります`);
    if (r.units != null && !Array.isArray(r.units)) E(`${at}：units は単元 ID の配列`);
    for (const u of r.units || []) {
      if (!/^[A-Z][A-Z0-9]-\d{2}\.u\d{2}$/.test(u)) { E(`${at}：単元 ID「${u}」の形が正しくありません`); continue; }
      if (ctx.unitField && !ctx.unitField.has(u)) E(`${at}：単元「${u}」が単元表（syllabus）にありません`);
      else if (ctx.unitField && ![...(r.fields || []), ...(r.relatedFields || [])].includes(ctx.unitField.get(u))) E(`${at}：単元「${u}」の分野が fields・relatedFields にありません`);
    }
  };
  for (const r of K.all) classify(r.id, r, false);
  // 例・反例の ID（概念・定理の中）と独立した例・反例
  const seen = new Set(K.all.map(r => r.id));
  for (const r of K.all) for (const key of Object.keys(INLINE_ROLES)) for (const x of r[key] || []) {
    if (!x || x.id == null) continue;
    if (!X_ID.test(x.id)) E(`${r.id}：${key} の id「${x.id}」の形が正しくありません（x.＋分野＋英小文字・数字・ハイフン）`);
    else if (x.id.split('.')[1] !== r.area) E(`${r.id}：${key} の id「${x.id}」の分野が ${r.area} と違います`);
    if (seen.has(x.id)) E(`${r.id}：id「${x.id}」が重複しています`);
    seen.add(x.id);
  }
  const kb = K.kb || {};
  for (const x of kb.examples || []) {
    const at = (x && x.id) || '(id なし)';
    if (!x || !X_ID.test(x.id || '')) { E(`${at}：例・反例の id の形が正しくありません`); continue; }
    if (seen.has(x.id)) E(`${at}：id が重複しています`);
    seen.add(x.id);
    if (!ITEM_KINDS[x.kind]) E(`${at}：kind は ${Object.keys(ITEM_KINDS).join('・')}`);
    if (!x.name) E(`${at}：name がありません`);
    if (!x.statement) E(`${at}：statement（何の例か・何が成り立つか）がありません`);
    if (!Array.isArray(x.of) || !x.of.length) E(`${at}：of（どの概念・定理の例か）がありません`);
    for (const o of x.of || []) {
      const t = K.resolve(o.id);
      if (!t) { E(`${at}：of の「${o.id}」が知識体系にありません`); continue; }
      if (!ITEM_ROLES[o.role]) E(`${at}：of の role は ${Object.keys(ITEM_ROLES).join('・')}`);
      if (o.role === 'violates') {
        if (t.type !== 'theorem') E(`${at}：仮定が破れる例（violates）の相手は定理です：${o.id}`);
        const hs = new Set((t.hypotheses || []).map(h => h.id));
        if (!Array.isArray(o.hypotheses) || !o.hypotheses.length) E(`${at}：violates には破れる仮定（hypotheses）が要ります`);
        for (const h of o.hypotheses || []) if (!hs.has(h)) E(`${at}：破れる仮定「${h}」が ${o.id} にありません`);
      } else if (o.hypotheses != null) E(`${at}：hypotheses は role が violates のときだけ書きます`);
    }
    if (x.kind === 'counterexample' && !(x.of || []).some(o => o.role !== 'example')) E(`${at}：反例なのに、例でないもの・仮定が破れる例・境界の例のどれでもありません`);
    const checkIds = new Set((x.checks || []).map(c => c.id));
    if (x.check != null && !checkIds.has(x.check)) E(`${at}：check「${x.check}」に当たる検算がありません`);
    for (const c of x.checks || []) if (c.mode != null && !CHECK_MODES[c.mode]) E(`${at}：検算 ${c.id} の mode「${c.mode}」は使えません`);
    classify(at, x, true);
    reviewErrors(at, x, E, W);
  }
  for (const m of kb.comparisons || []) {
    const at = (m && m.id) || '(id なし)';
    if (!m || !M_ID.test(m.id || '')) { E(`${at}：比較の id の形が正しくありません（m.＋分野＋英小文字・数字・ハイフン）`); continue; }
    if (seen.has(m.id)) E(`${at}：id が重複しています`);
    seen.add(m.id);
    if (!m.name) E(`${at}：name がありません`);
    const items = m.items || [];
    if (!Array.isArray(items) || items.length < 2) E(`${at}：items（比べるもの）は 2 つ以上`);
    for (const i of items) if (!K.resolveAny(i) || K.comparisons.has(i)) E(`${at}：items の「${i}」が概念・定理・例・反例にありません`);
    if (new Set(items).size !== items.length) E(`${at}：items が重複しています`);
    if (!Array.isArray(m.aspects) || !m.aspects.length) E(`${at}：aspects（観点）がありません`);
    for (const a of m.aspects || []) {
      if (!a.name) E(`${at}：観点に name がありません`);
      const keys = Object.keys(a.values || {});
      for (const k of keys) if (!items.includes(k)) E(`${at}：観点「${a.name}」の値の「${k}」が items にありません`);
      for (const i of items) if (!keys.includes(i)) E(`${at}：観点「${a.name}」に「${i}」の値がありません`);
    }
    classify(at, m, true);
    reviewErrors(at, m, E, W);
    if ((m.review || {}).status === 'reviewed') for (const i of items) if (K.resolveAny(i) && !reviewedNow(K, i)) E(`${at}：比べている「${i}」が人の確認前（または確認のあとで変わった）なのに、比較を確認済みにできません`);
  }
  // 証明の段の display（番号を含まない表示用の文）
  for (const r of K.theorems) for (const s of (r.proof && r.proof.steps) || []) {
    if (s.display == null) continue;
    if (typeof s.display !== 'string' || !s.display.trim()) { E(`${r.id}：${s.id} の display が空です`); continue; }
    const refs = stepLabelRefs({ text: s.display });
    if (refs.length) E(`${r.id}：${s.id} の display に段の番号（${refs.join('・')}）があります`);
    if (!stepLabelRefs(s).length) W(`${r.id}：${s.id} の本文は段の番号を含まないので、display は要りません`);
  }
  return { errors, warnings };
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

// 大きさの条件の食い違いの候補（Phase 8）：使う定理の仮定が n≥2 なのに、使う側が n≥2 を仮定せず、その段で n=1 にも触れていない
const GE2 = /n\s*(\\ge|\\geq|≥)\s*2/, N1 = /n\s*=\s*1/;
export function sizeConditionCandidates(K) {
  const out = [];
  for (const t of K.theorems) {
    const own = (t.hypotheses || []).some(h => GE2.test(h.text));
    if (own) continue;
    for (const s of [...((t.proof || {}).steps || []), ...((t.proof || {}).lemmas || [])]) for (const u of s.uses || []) {
      const x = K.byId.get(u);
      if (!x || x.type !== 'theorem' || !(x.hypotheses || []).some(h => GE2.test(h.text))) continue;
      if (N1.test(`${s.text || ''} ${s.justification || ''} ${s.note || ''}`)) continue;
      out.push({ id: t.id, at: s.id, uses: u });
    }
  }
  return out;
}
// 命題が複数の部分からなりそうなのに、結論の部分（C#）を分けていない定理の候補（Phase 9、V9-05）。文の形からの機械的な候補
const MULTI = [[/\((?:i|ii|iii)\)|（(?:i|ii|iii)）/, '(i)(ii)… と並ぶ'], [/特に/, '「特に」'], [/同様/, '「同様」'], [/さらに/, '「さらに」']];
export function multiPartCandidates(K) {
  const out = [];
  for (const t of K.theorems) {
    if ((t.conclusionParts || []).length) continue;
    const plain = String(t.statement || '').replace(/\$[^$]*\$/g, (m) => m.replace(/特に|同様|さらに/g, ''));
    const why = MULTI.filter(([re]) => re.test(plain)).map(([, w]) => w);
    if (why.length) out.push({ id: t.id, why });
  }
  return out;
}
// ---------------------------------------------------------------- 知識体系の監査（docs/design/KNOWLEDGE_CLOSURE_DESIGN.md §4）
export function auditKB(K) {
  const direct = [], indirect = [], facts = new Map();
  for (const t of K.theorems) {
    const F = proofFacts(K, t).unregistered;
    if (F.length) direct.push({ id: t.id, items: F });
    for (const f of F) { const k = `${f.kind}:${f.text}`; (facts.get(k) || facts.set(k, { kind: f.kind, text: f.text, at: [] }).get(k)).at.push(...f.steps.map(sid => `${t.id}@${sid}`)); }
    const inh = inheritedUnregistered(K, t.id);
    if (inh.length) indirect.push({ id: t.id, via: uniq(inh.map(x => x.via)) });
  }
  const G = graphCycles(K);
  const used = new Set(K.theorems.flatMap(t => proofRequires(t)));
  const touched = new Set();
  for (const view of ['math', 'proof', 'learn', 'class']) for (const e of edgesOf(K, view)) { touched.add(e.from); touched.add(e.to); }
  for (const r of K.concepts) for (const x of r.relations || []) { touched.add(r.id); touched.add(x.to); }
  for (const l of K.links) { const r = K.resolve(l.target); if (r) touched.add(r.id); }
  const notes = K.all.filter(r => /未登録/.test(`${r.explanation || ''}${r.definition || ''}${r.statement || ''}`)).map(r => ({ id: r.id, text: (r.explanation || '').match(/[^。]*未登録[^。]*。?/g) || [] }));
  const byKind = {};
  for (const l of K.links) byKind[l.kind || '(なし)'] = (byKind[l.kind || '(なし)'] || 0) + 1;
  return {
    counts: { concepts: K.concepts.length, theorems: K.theorems.length, links: K.links.length },
    directUnregistered: direct, indirectUnregistered: indirect, unregisteredFacts: [...facts.values()],
    cycles: Object.fromEntries(Object.entries(G).map(([v, x]) => [v, x.cycles])),
    isolated: K.all.filter(r => !touched.has(r.id)).map(r => r.id),
    unreferencedInProofs: { concepts: K.concepts.filter(r => !used.has(r.id)).map(r => r.id), theorems: K.theorems.filter(r => !used.has(r.id)).map(r => r.id) },
    explanationNotes: notes,
    duplicates: duplicatesOf(K),
    links: { total: K.links.length, byKind, unreviewed: K.links.filter(l => l.status !== 'reviewed').length, withoutLinks: K.all.filter(r => !linksFor(K, r.id).length).map(r => r.id) },
  };
}

// ---------------------------------------------------------------- 学習経路（docs/design/KNOWLEDGE_CLOSURE_DESIGN.md §6）
export const PATH_STAGES = [
  { key: 'concept', name: '概念の理解' }, { key: 'definition', name: '定義の習得' }, { key: 'theorem', name: '定理の理解' },
  { key: 'proof', name: '証明の理解' }, { key: 'example', name: '例題' }, { key: 'exercise', name: '演習問題' }, { key: 'advanced', name: '発展内容' },
];
export const PATH_BASIS = {
  target: '目標', statement: '命題に使う定義', math: '数学的に必要（定義・命題の依存）', proof: '証明を読むのに必要', indirect: '間接に必要（証明の依存をさかのぼると）', recommended: '推奨（学ぶ順）',
  about: 'この概念を扱う定理', link: '問題との関係', application: '応用（他の分野の定理）', generalization: '一般化を扱う問題',
};
export const EXAMPLE_KINDS = ['definition_understanding', 'conceptual_understanding', 'calculation'];
export const EXERCISE_KINDS = ['theorem_application', 'proof', 'counterexample'];
// ctx.level(pid)：問題の難易度（作成時に付けた値。分からなければ undefined → 「難易度なし」として最後に置く。数を作らない）
//   docs/design/KNOWLEDGE_CLOSURE_DESIGN.md §6、Phase 8 の修正（docs/audit/phase8-mathematical-verification.md）
export function learningPath(K, id, ctx = {}) {
  const r = K.resolve(id);
  if (!r) return null;
  const S = Object.fromEntries(PATH_STAGES.map(s => [s.key, []]));
  const seen = new Set();
  // 重複は段ごとに除く（目標の概念は「概念の理解」と「定義の習得」の両方に出る）。問題は経路全体で 1 回
  const put = (stage, item) => { const k = item.problem ? `p:${item.problem}` : `k:${stage}:${item.proofOf ? 'proof:' : ''}${item.id}`; if (seen.has(k)) return; seen.add(k); S[stage].push(item); };
  const order = (ids) => learningOrder(K, ids);
  const isC = (x) => K.byId.get(x)?.type === 'concept', isT = (x) => K.byId.get(x)?.type === 'theorem';
  // 3 の定理：目標が定理ならそれ自身。概念なら、同じ分野でその概念を命題に使う・扱う定理（他の分野の定理は応用として発展へ）
  let thms = [r.id], apps = [];
  let later = [];
  if (r.type === 'concept') {
    // 中心の定理：概念から「扱うのに使う定理」（uses_theorem）として結んだもの。結んでいない概念では、命題に使う概念の中でこの概念がいちばん進んだもの
    //   （命題の他の概念がこの概念を前提にしていれば、その定理は他の概念についての定理なので、発展（次に学ぶ）へ）
    const curated = new Set((r.relations || []).filter(x => x.type === 'uses_theorem').map(x => x.to));
    const central = (t) => curated.has(t) || !(K.byId.get(t).statement_uses || []).some(c => c !== r.id && prerequisitesOf(K, c, 'learn').includes(r.id));
    const all = order(theoremsAbout(K, r.id));
    thms = all.filter(t => K.byId.get(t).area === r.area && (curated.size ? curated.has(t) : central(t)));
    apps = all.filter(t => K.byId.get(t).area !== r.area);
    later = all.filter(t => !thms.includes(t) && !apps.includes(t));
  }
  // 4 の定理：3 の定理の証明が直接使う定理・補題
  const direct = order(uniq(thms.flatMap(t => proofRequires(K.byId.get(t)))).filter(x => isT(x) && !thms.includes(x)));
  // 2 の定義：3 の定理の命題・目標の定義に要るもの（math）、3 の定理の証明と 4 の定理の命題を読むのに要るもの（proof）、学ぶ順だけの前提（recommended）
  const need = new Map();
  const rank = { recommended: 0, indirect: 1, proof: 2, math: 3, target: 4, statement: 3 };
  const addNeed = (c, basis, forId) => {
    if (!isC(c)) return;
    const e = need.get(c) || { basis, for: [] };
    if (rank[basis] > rank[e.basis]) e.basis = basis;
    if (forId && !e.for.includes(forId)) e.for.push(forId);
    need.set(c, e);
  };
  const mathPre = (x) => prerequisitesOf(K, x, 'math');
  if (r.type === 'concept') { addNeed(r.id, 'target'); for (const c of mathPre(r.id)) addNeed(c, 'math', r.id); }
  for (const t of thms) for (const c of mathPre(t)) addNeed(c, 'math', t);
  for (const t of thms) for (const u of proofRequires(K.byId.get(t))) for (const c of (isC(u) ? [u, ...mathPre(u)] : mathPre(u))) addNeed(c, 'proof', t);
  // 学ぶ順の前提のうち、数学的依存・証明の依存をさかのぼって届くもの（間接に必要）と、学ぶ順の関係だけで届くもの（推奨）を分ける
  //   幅優先でさかのぼり、間接に必要な定義には「どの項目からどう辿って必要になるか」（最短の経路）を添える
  const depEdges = [...edgesOf(K, 'math'), ...edgesOf(K, 'proof')], start = [r.id, ...thms], dep = new Set(), par = new Map(), queue = [...start];
  for (let qi = 0; qi < queue.length; qi++) { const x = queue[qi]; for (const e of depEdges) if (e.from === x && !dep.has(e.to)) { dep.add(e.to); if (!start.includes(e.to)) par.set(e.to, x); queue.push(e.to); } }
  const chainTo = (c) => { const out = []; let y = par.get(c); while (y !== undefined && !out.includes(y)) { out.unshift(y); y = par.get(y); } return out; };
  for (const c of prerequisitesOf(K, r.id, 'learn')) if (isC(c) && !need.has(c)) addNeed(c, dep.has(c) ? 'indirect' : 'recommended');
  for (const c of dep) if (isC(c) && !need.has(c)) addNeed(c, 'indirect');
  // 1. 概念の理解（直観）
  if (r.type === 'concept') put('concept', { id: r.id, basis: 'target' });
  else for (const c of order((r.statement_uses || []).filter(x => K.byId.has(x)))) put('concept', { id: c, basis: 'statement' });
  // 2. 定義の習得（前提が先の順。目標の概念の定義は、その前提の後）
  for (const c of order([...need.keys()])) { const e = need.get(c); put('definition', { id: c, basis: e.basis, for: e.for, ...(e.basis === 'indirect' ? { via: chainTo(c) } : {}) }); }
  // 3. 定理の理解
  for (const t of thms) put('theorem', { id: t, basis: r.type === 'theorem' ? 'target' : 'about' });
  // 4. 証明の理解：直接使う定理（さかのぼった数を添える）と、3 の定理の証明
  for (const x of direct) put('proof', { id: x, basis: 'proof', direct: true, for: thms.filter(y => proofRequires(K.byId.get(y)).includes(x)), deeper: prerequisitesOf(K, x, 'proof').filter(isT).length });
  for (const t of thms) put('proof', { id: t, basis: 'target', proofOf: true, deeper: prerequisitesOf(K, t, 'proof').filter(isT).length });
  // 5・6. 例題・演習問題（解答を読んで確かめた関係。一般化を扱う問題は発展へ）。難易度は作成時の値の低い順、値が無い問題は最後
  const lv = (p) => { const v = ctx.level ? ctx.level(p) : undefined; return typeof v === 'number' && Number.isFinite(v) ? v : null; };
  const links = uniq([r.id, ...thms]).flatMap(x => linksFor(K, x)).filter(l => l.basis === 'solution-read')
    .sort((a, b) => { const la = lv(a.problem), lb = lv(b.problem); return (la === null) - (lb === null) || (la ?? 0) - (lb ?? 0) || a.problem.localeCompare(b.problem); });
  const gen = [];
  for (const l of links) {
    const item = { problem: l.problem, target: K.resolve(l.target).id, kind: l.kind, secondaryKinds: l.secondaryKinds || [], usage: l.usage || null, evidence: l.evidence, status: l.status, reviewer: l.reviewer || null, basis: 'link', level: lv(l.problem), unrated: lv(l.problem) === null };
    if (l.usage === 'generalizes') { gen.push({ ...item, basis: 'generalization' }); continue; }
    put(EXERCISE_KINDS.includes(l.kind) ? 'exercise' : 'example', item);
  }
  // 7. 発展内容：学ぶ順でこれを直接の前提にする項目、他の分野の応用の定理（追加で要る定義を添える）、一般化を扱う問題
  const shownDefs = new Set(need.keys());
  for (const x of order(uniq([...[r.id, ...thms].flatMap(y => nextToLearn(K, y)), ...later]).filter(x => x !== r.id && !thms.includes(x) && !apps.includes(x)))) put('advanced', { id: x, basis: 'recommended' });
  for (const t of apps) put('advanced', { id: t, basis: 'application', extra: order(mathPre(t).filter(c => isC(c) && !shownDefs.has(c))) });
  for (const g of gen) put('advanced', g);
  return { target: r.id, stages: PATH_STAGES.map(s => ({ ...s, items: S[s.key] })) };
}
