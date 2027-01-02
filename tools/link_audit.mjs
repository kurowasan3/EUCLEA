// 学習コンテンツの相互参照と講義の検査（CI で実行。解決できない参照・検査の誤りがあれば終了コード 1）
//   node tools/link_audit.mjs            … 検査して件数を出す
//   docs/design/LEARNING_SYSTEM_DESIGN.md §10・§14。
//   対象：知識体系（content/knowledge）・リッチ解説（content/rich）・講義（content/lectures。あれば）。
//   問題データ（content/problems）・学習記録は読むだけで、変えない。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, validateKB, KB_SCHEMA } from '../js/kb.js';
import { buildLinks } from '../js/links.js';
import { validateLecture, validateLectureIndex } from '../js/lecture.js';
import { validateProof, PROOF_SCHEMA } from '../js/proofs.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const has = (p) => fs.existsSync(path.join(root, p));

export function loadContent() {
  const kn = (f, key) => has(`content/knowledge/${f}.json`) ? J(`content/knowledge/${f}.json`)[key] : undefined;
  const kb = { schema: KB_SCHEMA, concepts: kn('concepts', 'records'), theorems: kn('theorems', 'records'), links: kn('problem-links', 'links') };
  const ex = kn('examples', 'records'), cmp = kn('comparisons', 'records');
  if (ex) kb.examples = ex;
  if (cmp) kb.comparisons = cmp;
  const rich = {};
  for (const f of fs.readdirSync(path.join(root, 'content/rich')).filter(f => f.endsWith('.json')).sort()) { const d = J(`content/rich/${f}`); rich[d.problem] = d; }
  const lectures = new Map();
  const ldir = path.join(root, 'content/lectures');
  if (fs.existsSync(ldir)) {
    for (const sub of fs.readdirSync(ldir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()) {
      for (const f of fs.readdirSync(path.join(ldir, sub)).filter(f => f.endsWith('.json')).sort()) {
        const d = J(`content/lectures/${sub}/${f}`);
        if (lectures.has(d.id)) throw new Error(`講義の id が重複：${d.id}`);
        if (d.field !== sub) throw new Error(`講義 ${d.id} の field（${d.field}）と置き場所のフォルダ（${sub}）が違います`);
        lectures.set(d.id, d);
      }
    }
  }
  const lindex = has('content/lectures/index.json') ? J('content/lectures/index.json') : null;
  // 証明・導出の練習（content/proofs/<分野>.json）
  const proofs = new Map();
  const pdir = path.join(root, 'content/proofs');
  if (fs.existsSync(pdir)) {
    for (const f of fs.readdirSync(pdir).filter(f => f.endsWith('.json')).sort()) {
      const d = J(`content/proofs/${f}`);
      if (d.schema !== PROOF_SCHEMA) throw new Error(`content/proofs/${f} の schema が ${PROOF_SCHEMA} ではありません`);
      for (const p of d.records || []) {
        if (proofs.has(p.id)) throw new Error(`証明の練習の id が重複：${p.id}`);
        if (p.field !== f.replace(/\.json$/, '')) throw new Error(`証明の練習 ${p.id} の field（${p.field}）と置き場所のファイル（${f}）が違います`);
        proofs.set(p.id, p);
      }
    }
  }
  const tax = J('content/taxonomy.json'), syl = J('content/syllabus.json'), idx = J('data/index.json'), tech = J('content/techniques.json');
  const fieldKeys = new Set(tax.fields.map(f => f.key));
  const unitField = new Map(syl.fields.flatMap(f => f.units.map(u => [u.id, f.field])));
  const problemIds = new Set(idx.problems.map(e => e.id));
  const techniqueIds = new Set(tech.techniques.map(t => t.id));
  return { kb, rich, lectures, lindex, proofs, fieldKeys, unitField, problemIds, techniqueIds };
}

export function audit(C = loadContent()) {
  const K = indexKB(C.kb);
  const out = { errors: [], warnings: [] };
  const v = validateKB(C.kb, { problemIds: C.problemIds, techniqueIds: C.techniqueIds, fieldKeys: C.fieldKeys, unitField: C.unitField });
  out.errors.push(...v.errors.map(m => `知識体系：${m}`));
  const lectureIds = new Set(C.lectures.keys()), proofIds = new Set(C.proofs.keys());
  for (const [id, p] of C.proofs) {
    const r = validateProof(p, { kb: K, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds });
    out.errors.push(...r.errors.map(m => `証明の練習：${m}`));
    out.warnings.push(...r.warnings.map(m => `証明の練習：${m}`));
  }
  for (const [id, d] of C.lectures) {
    const r = validateLecture(d, { kb: K, problemIds: C.problemIds, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds, proofIds });
    out.errors.push(...r.errors.map(m => `講義 ${id}：${m}`));
    out.warnings.push(...r.warnings.map(m => `講義 ${id}：${m}`));
  }
  if (C.lindex) {
    const r = validateLectureIndex(C.lindex, { lectures: C.lectures, fieldKeys: C.fieldKeys });
    out.errors.push(...r.errors.map(m => `講義の索引：${m}`));
    out.warnings.push(...r.warnings.map(m => `講義の索引：${m}`));
  } else if (C.lectures.size) out.errors.push('講義があるのに講義の索引（content/lectures/index.json）がありません');
  const L = buildLinks({ kb: K, rich: C.rich, lectures: C.lectures, proofs: C.proofs, problemIds: C.problemIds, unitField: C.unitField });
  out.errors.push(...L.unresolved.map(e => `参照を解決できません：${e.from} → ${e.to}（${e.kind}）`));
  out.links = L;
  out.K = K;
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = audit();
  const byKind = {};
  for (const e of r.links.edges) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
  console.log(`参照 ${r.links.edges.length} 本（${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join('・')}）、参照される項目 ${r.links.inbound.size}`);
  for (const w of r.warnings) console.log('警告', w);
  for (const e of r.errors) console.log('NG', e);
  console.log(r.errors.length ? `誤り ${r.errors.length} 件` : '解決できない参照・検査の誤り：0 件');
  process.exit(r.errors.length ? 1 : 0);
}
