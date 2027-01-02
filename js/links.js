// 学習コンテンツの相互参照：外向きの参照を集め、逆向き（「この定理を使う講義」など）を計算し、解決できない参照を見つける
//   docs/design/LEARNING_SYSTEM_DESIGN.md §4・§10。DOM を使わない。
//   各データは外向きの参照（ID）だけを持つ。逆向きは保存せず、ここで計算する（知識体系の関係と同じ方針）。
//   buildLinks(src) → { edges: [{ from, to, kind }], inbound: Map(to → [{ from, kind }]), unresolved: [{ from, to, kind }] }
//   src：kb（indexKB の結果）・rich（問題 ID → リッチ解説）・lectures（講義 ID → 講義）・proofs（練習 ID → 練習。まだ無ければ省く）・
//        problemIds・unitField（単元 ID → 分野）・techniqueIds

export const FILE_VERSION = '0.34.0';

const RICH_REF = /\{\{(c|t):([A-Za-z0-9_.\-]+)\}\}/g;
const textRefs = (s) => [...String(s || '').matchAll(RICH_REF)].map(m => m[2]);

// 参照の種類（kind）：画面で「この記録を使う講義」などと分けて出すための名前
export const LINK_EDGE_KINDS = {
  relation: '概念の関係', statement_uses: '命題に使う定義', proof_uses: '証明で使う', example_of: '例・反例',
  compares: '比較', problem_link: '問題との関係', rich_ref: '詳しい解説で参照', lecture_ref: '講義で参照',
  lecture_prereq: '講義の前提', lecture_practice: '講義から演習', lecture_unit: '講義の単元', proof_theorem: '証明の練習の定理',
};

function* kbEdges(K) {
  for (const r of K.all) {
    for (const x of r.relations || []) yield { from: r.id, to: x.to, kind: 'relation' };
    for (const u of r.statement_uses || []) yield { from: r.id, to: u, kind: 'statement_uses' };
    const p = r.proof || {};
    for (const s of p.steps || []) for (const u of s.uses || []) yield { from: r.id, to: u, kind: 'proof_uses' };
    for (const l of p.lemmas || []) for (const u of l.uses || []) yield { from: r.id, to: u, kind: 'proof_uses' };
  }
  for (const x of (K.kb && K.kb.examples) || []) for (const o of x.of || []) yield { from: x.id, to: o.id, kind: 'example_of' };
  for (const m of (K.kb && K.kb.comparisons) || []) for (const i of m.items || []) yield { from: m.id, to: i, kind: 'compares' };
  for (const l of K.links || []) yield { from: l.problem, to: l.target, kind: 'problem_link' };
}
function* richEdges(rich) {
  for (const [pid, doc] of Object.entries(rich || {})) {
    const ids = new Set(doc.concepts || []);
    for (const b of doc.blocks || []) {
      for (const c of b.concepts || []) ids.add(c);
      if (b.kb) ids.add(b.kb);
      for (const k of ['text', 'caption', 'title']) for (const id of textRefs(b[k])) ids.add(id);
      for (const it of b.items || []) for (const id of textRefs(typeof it === 'string' ? it : it && it.text)) ids.add(id);
    }
    for (const id of ids) yield { from: pid, to: id, kind: 'rich_ref' };
  }
}
function* lectureEdges(lectures) {
  for (const [lid, d] of lectures || new Map()) {
    for (const p of d.prerequisites || []) yield { from: lid, to: p, kind: 'lecture_prereq' };
    for (const u of d.units || []) yield { from: lid, to: u, kind: 'lecture_unit' };
    for (const b of d.blocks || []) {
      if (b.type === 'ref') yield { from: lid, to: b.ref, kind: 'lecture_ref' };
      if (b.type === 'practice') {
        for (const p of b.problems || []) yield { from: lid, to: p, kind: 'lecture_practice' };
        for (const p of b.proofs || []) yield { from: lid, to: p, kind: 'lecture_practice' };
      }
      for (const k of ['text', 'caption', 'title', 'prompt', 'explain']) for (const id of textRefs(b[k])) yield { from: lid, to: id, kind: 'lecture_ref' };
    }
  }
}
function* proofEdges(proofs) {
  for (const [pid, d] of proofs || new Map()) if (d.theorem) yield { from: pid, to: d.theorem, kind: 'proof_theorem' };
}

export function buildLinks(src = {}) {
  const K = src.kb;
  const lectures = src.lectures || new Map(), proofs = src.proofs || new Map();
  const resolve = (id) => {
    if (typeof id !== 'string') return null;
    if (/^[cxtm]\./.test(id)) { const r = K && K.resolveAny(id); return r ? r.id : null; }
    if (/^l\./.test(id)) return lectures.has(id) ? id : null;
    if (/^pf\./.test(id)) return proofs.has(id) ? id : null;
    if (/^[A-Z][A-Z0-9]-\d{2}\.u\d{2}$/.test(id)) return !src.unitField || src.unitField.has(id) ? id : null;
    if (/^[A-Z]{2}-[A-Z0-9]{2,3}-\d{3,4}$/.test(id)) return !src.problemIds || src.problemIds.has(id) ? id : null;
    return null;
  };
  const edges = [], unresolved = [], inbound = new Map();
  const all = [...(K ? kbEdges(K) : []), ...richEdges(src.rich), ...lectureEdges(lectures), ...proofEdges(proofs)];
  for (const e of all) {
    const to = resolve(e.to);
    if (!to) { unresolved.push(e); continue; }
    const x = { ...e, to };
    edges.push(x);
    if (!inbound.has(to)) inbound.set(to, []);
    const list = inbound.get(to);
    if (!list.some(y => y.from === e.from && y.kind === e.kind)) list.push({ from: e.from, kind: e.kind });
  }
  return { edges, inbound, unresolved };
}

// ある ID を参照しているものを、種類ごとに（画面の「この定理を使う講義」など）
export function inboundOf(L, id, kinds = null) {
  return (L.inbound.get(id) || []).filter(x => !kinds || kinds.includes(x.kind));
}
