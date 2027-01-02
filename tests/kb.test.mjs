// 数学知識体系（euclea.kb/2）の検査
//   ID・存在しない参照・関係モデル（数学的依存／証明の依存／学ぶ順）の整合・グラフごとの循環・
//   証明の段の参照・仮定と結論の表示・問題との関係・旧データ（v1・Phase 5）との互換・検算（厳密と数値の区別）・知識マップ
//   Phase 6：証明に現れる事実の4種類・局所補題・未登録の根拠・証明の構造検査（6つ）・微分方程式の型（スカラー／ベクトル値）
//   Phase 7：未登録の根拠の解消・行列式の基礎理論の依存・重複の検査・監査（auditKB）・学習経路・問題との関係の拡張・確認状態の表示
//   Phase 8：監査で見つけた問題の修正の回帰（修正前の Phase 7 のデータと比べる）・本文の参照・大きさの条件・学習経路の前提知識・問題との関係の使われ方と根拠の場所・監査の記録
//   docs/design/MATHEMATICAL_LEARNING_DESIGN.md、docs/design/PROOF_COMPLETENESS_DESIGN.md
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateKB, validateProof, indexKB, migrateKB, isV1, findCycles, relationsOf, prerequisitesOf, nextToLearn, edgesOf, dependencyEdges, layers, learningOrder,
  proofRequires, linksFor, linksForProblem, richUsage, RELATIONS, KB_SCHEMA, KB_SCHEMA_V1, LINK_KINDS, CHECK_MODES,
  proofReport, proofSummary, proofFacts, factKind, inheritedUnregistered, PROOF_CHECKS, ODE_FIELDS,
  auditKB, duplicatesOf, learningPath, PATH_STAGES, EXAMPLE_KINDS, EXERCISE_KINDS, sizeConditionCandidates, multiPartCandidates, LINK_USAGE, EVIDENCE_IN } from '../js/kb.js';
import { recordPageHTML, learningPathHTML, linkStatusHTML, kbIndexHTML, kbSummaryHTML, knowledgeMapSVG, areaMapSVG, areaStructure, mapIds, kbText, proofHTML, problemKBHTML, mapLegendHTML } from '../js/kbview.js';
import { validateRich, renderRich } from '../js/rich.js';
import { runCheck, loadRichDocs } from '../tools/rich_checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 人の確認：content/quality/learn-review.json に OK として記録された項目だけが確認済み（2027-01-02 に講義「固有値と対角化」の範囲を記録。
//   docs/design/LEARNING_SYSTEM_DESIGN.md §21）。それ以外はすべて AI が作成した下書きのまま。確認済みは照合値が今の内容と合うこと
import { reviewOf as REVIEW_OF } from '../js/kb.js';
const LRLOG = fs.existsSync(path.join(root, 'content/quality/learn-review.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'content/quality/learn-review.json'), 'utf8')) : { entries: [] };
const HUMAN_OK = new Set(LRLOG.entries.filter(e => e.result === 'ok').map(e => e.id));
const humanState = (r) => (HUMAN_OK.has(r.id)
  ? REVIEW_OF(r) === 'reviewed' && !/ai|claude|gpt/i.test(r.review.reviewer) && LRLOG.entries.some(e => e.id === r.id && e.result === 'ok' && e.reviewer === r.review.reviewer && e.basis === r.review.basis)
  : r.review.status === 'draft' && r.review.reviewer == null);
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));

const cfile = J('content/knowledge/concepts.json'), tfile = J('content/knowledge/theorems.json'), lfile = J('content/knowledge/problem-links.json');
const kb = { schema: KB_SCHEMA, concepts: cfile.records, theorems: tfile.records, links: lfile.links };
const idx = J('data/index.json'), tech = J('content/techniques.json');
const ctx = { problemIds: new Set(idx.problems.map(e => e.id)), techniqueIds: new Set(tech.techniques.map(t => t.id)) };
const K = indexKB(kb);
const rich = loadRichDocs();
const v1 = { schema: KB_SCHEMA_V1, concepts: J('tests/fixtures/kb-v1/concepts.json').records, theorems: J('tests/fixtures/kb-v1/theorems.json').records };

// ---------------------------------------------------------------- 1. データ全体の検査
ok([cfile, tfile, lfile].every(f => f.schema === KB_SCHEMA), `schema は ${KB_SCHEMA}`);
const v = validateKB(kb, ctx);
ok(v.ok && !v.legacy, `知識体系のデータが検査を通る ${v.errors.slice(0, 5).join(' / ')}`);
ok(v.warnings.every(w => /：未登録の(定義|定理・補題|基本公式・恒等式)「/.test(w)), `警告は、書いてある未登録の根拠だけ（Phase 6 §2：未登録の根拠は警告） ${v.warnings.filter(w => !/未登録の/.test(w)).slice(0, 5).join(' / ')}`);
for (const a of ['an', 'sr', 'la', 'de']) {
  const cs = K.concepts.filter(r => r.area === a).length, ts = K.theorems.filter(r => r.area === a).length;
  ok(cs >= 3 && ts >= 3, `分野 ${a}：概念 ${cs}・定理 ${ts}（3 以上）`);
}
const allIds = [...K.all.map(r => r.id), ...K.all.flatMap(r => r.former || [])];
ok(new Set(allIds).size === allIds.length, 'ID（旧 ID を含む）がすべて異なる');
ok(K.all.every(r => r.provenance.author === 'ai' && humanState(r)) && K.all.filter(r => r.review.status === 'reviewed').length === [...HUMAN_OK].filter(id => K.byId.has(id)).length, `すべて AI が作成。人の確認の記録がある ${[...HUMAN_OK].filter(id => K.byId.has(id)).length} 件だけが確認済み（照合値が今の内容と合う）、ほかは下書き（確認者なし）`);
ok(K.links.every(l => l.author === 'ai' && l.status === 'draft' && !l.reviewer), '問題との関係もすべて AI による下書き');
ok(K.all.every(r => r.sources.length && r.sources.every(s => s.checked === false && s.locator == null)), '出典は書名だけで「照合はまだ」（章・頁を推測で書かない）');
ok(K.concepts.every(r => r.verification.statement === 'definition'), '概念は definition（取り決め）');
ok(K.theorems.every(r => r.verification.statement === 'needs-proof'), '定理は needs-proof（命題そのものは自動で確かめていない）');
for (const r of K.theorems) {
  ok(r.hypotheses.length >= 1 && r.conclusion && r.statement && r.intuition, `${r.id}：仮定・結論・命題・直観的な説明がある`);
  ok(r.failures.some(f => f.violates && f.violates.length), `${r.id}：仮定が破れると成り立たない（使えない）例があり、どの仮定かを書いている`);
  ok(r.proof.structure === 'steps' && r.proof.steps.length >= 2 && r.proofIdea, `${r.id}：構造化した証明（段ごと）と要点がある`);
  ok(Array.isArray(r.statement_uses) && !('uses' in r) && !('problems' in r), `${r.id}：v2 の形（statement_uses、uses・problems は書かない）`);
}
// Phase 5 で足した項目（設計 §6）
for (const id of ['t.an.bolzano-weierstrass', 'c.an.uniform-convergence', 't.an.weierstrass-m-test', 't.de.gronwall', 't.an.lhopital-infinity', 't.an.uniform-limit-continuous', 'c.an.cauchy-sequence'])
  ok(K.byId.has(id), `${id} がある`);
// ロピタルの定理は有限の点と無限遠を分けた
{
  const fin = K.byId.get('t.an.lhopital'), inf = K.byId.get('t.an.lhopital-infinity');
  ok(/a\s*\\in\s*\\mathbb\s*\{?R\}?|a∈ℝ/.test(fin.hypotheses[0].text) && fin.failures.some(f => (f.violates || []).includes('H1') && /\\infty|∞/.test(f.text)), 'ロピタル（有限の点）：H1 が a∈ℝ で、x→∞ は H1 を破る例として書いてある');
  ok(/\\infty|∞/.test(inf.statement) && proofRequires(inf).includes('t.an.lhopital'), 'ロピタル（無限遠）：別の定理で、有限の点の場合を使って証明する');
}

// ---------------------------------------------------------------- 2. 検査が誤りを見つける
const mustFail = (name, mut, pat, base = kb) => {
  const d = clone(base); mut(d);
  const r = validateKB(d, ctx);
  ok(!r.ok && (!pat || r.errors.some(e => pat.test(e))), `検査：${name}（${r.errors.slice(0, 2).join(' / ') || '通ってしまった'}）`);
};
const C = (d, id) => d.concepts.find(r => r.id === id), T = (d, id) => d.theorems.find(r => r.id === id);
const step = (d, id, sid) => T(d, id).proof.steps.find(s => s.id === sid);
// ID・旧 ID
mustFail('ID の重複', d => { d.concepts.push(clone(C(d, 'c.la.matrix'))); }, /重複/);
mustFail('ID の形', d => { C(d, 'c.la.matrix').id = 'c.la.Matrix'; }, /ID の形/);
mustFail('ID の分野と area の食い違い', d => { C(d, 'c.la.matrix').area = 'an'; }, /area/);
mustFail('概念に t. の ID', d => { C(d, 'c.la.matrix').id = 't.la.matrix'; }, /c\.、定理は t\./);
mustFail('旧 ID が今の ID と重複', d => { T(d, 't.an.lhopital').former = ['c.an.continuity']; }, /former/);
// 関係
mustFail('存在しない関係の相手', d => { C(d, 'c.la.matrix').relations.push({ type: 'defines', to: 'c.la.nothing' }); }, /がありません/);
mustFail('存在しない関係の相手（旧 ID を書いた）', d => { C(d, 'c.an.indeterminate-form').relations.push({ type: 'related', to: 'c.an.taylor' }); }, /旧 ID/);
mustFail('存在しない種類の関係', d => { C(d, 'c.la.matrix').relations.push({ type: 'implies', to: 'c.la.determinant' }); }, /種類/);
mustFail('v1 の関係の名前を v2 に書いた', d => { C(d, 'c.la.eigenvalue').relations.push({ type: 'requires', to: 'c.la.determinant' }); }, /v1 の名前/);
mustFail('自分自身への関係', d => { C(d, 'c.la.matrix').relations.push({ type: 'related', to: 'c.la.matrix' }); }, /自分自身/);
mustFail('uses_theorem の相手が概念', d => { C(d, 'c.la.matrix').relations.push({ type: 'uses_theorem', to: 'c.la.determinant' }); }, /定理（t\.）/);
mustFail('defines の相手が定理', d => { C(d, 'c.la.matrix').relations.push({ type: 'defines', to: 't.la.det-invertible' }); }, /概念（c\.）/);
mustFail('関係の重複', d => { C(d, 'c.la.determinant').relations.push({ type: 'defines', to: 'c.la.matrix' }); }, /重複/);
mustFail('同じ向きの関係が両方向', d => { C(d, 'c.la.matrix').relations.push({ type: 'defines', to: 'c.la.determinant' }); }, /両方向|循環/);
mustFail('同値なのに依存でもある', d => { C(d, 'c.la.determinant').relations.push({ type: 'equivalent', to: 'c.la.matrix' }); }, /同値なのに|同値な概念どうし/);
mustFail('related と別の関係を両方', d => { C(d, 'c.la.determinant').relations.push({ type: 'related', to: 'c.la.matrix' }); }, /related のほかに/);
mustFail('defines と learning_prerequisite を重ねる', d => { C(d, 'c.la.determinant').relations.push({ type: 'learning_prerequisite', to: 'c.la.matrix' }); }, /重ねて書きません/);
mustFail('定理の relations に learning_prerequisite 以外', d => { T(d, 't.an.rolle').relations = [{ type: 'defines', to: 'c.an.derivative' }]; }, /learning_prerequisite だけ/);
mustFail('statement_uses に定理', d => { T(d, 't.an.rolle').statement_uses.push('t.an.evt'); }, /概念（定義）だけ/);
mustFail('statement_uses に存在しない ID', d => { T(d, 't.an.rolle').statement_uses.push('c.an.nothing'); }, /がありません/);
mustFail('statement_uses が無い', d => { delete T(d, 't.an.rolle').statement_uses; }, /statement_uses/);
mustFail('v2 に uses を書いた', d => { T(d, 't.an.rolle').uses = ['c.an.derivative']; }, /v2 では uses/);
mustFail('v2 に problems を書いた', d => { C(d, 'c.la.matrix').problems = ['AL-01-002']; }, /v2 では problems/);
// グラフごとの循環
// 学ぶ順：関数の極限 →（先に学ぶ）偏微分 →（発展）微分 →（定義）関数の極限
mustFail('循環（学ぶ順、3つの概念）', d => { C(d, 'c.an.function-limit').relations.push({ type: 'learning_prerequisite', to: 'c.an.partial-derivative' }); }, /循環参照（学ぶ順）：.*c\.an\.derivative.*c\.an\.function-limit.*c\.an\.partial-derivative/);
mustFail('循環（数学的依存）', d => { C(d, 'c.la.matrix').relations.push({ type: 'defines', to: 'c.la.eigenvalue' }); }, /循環参照（数学的依存）/);
mustFail('循環（証明の依存、定理どうし）', d => { const s = T(d, 't.an.bolzano-weierstrass').proof.steps.find(x => x.role !== 'conclusion' && x.role !== 'setup'); s.uses.push('t.an.evt'); }, /循環参照（証明の依存）/);
mustFail('循環（命題に使う定義と証明を通る）', d => { C(d, 'c.an.continuity').relations.push({ type: 'learning_prerequisite', to: 't.an.ivt' }); }, /循環参照（学ぶ順）/);
mustFail('同値な概念を通る循環', d => {
  C(d, 'c.sr.series').relations.push({ type: 'equivalent', to: 'c.an.supremum' });   // series ≡ supremum とし、series → sequence-limit → supremum をつなぐ
  C(d, 'c.an.sequence-limit').relations.push({ type: 'learning_prerequisite', to: 'c.an.supremum' });
}, /循環参照|同値な概念どうし/);
mustFail('特殊な場合が両方向', d => { C(d, 'c.an.partial-derivative').relations.push({ type: 'special_case_of', to: 'c.an.derivative' }); C(d, 'c.an.derivative').relations.push({ type: 'special_case_of', to: 'c.an.partial-derivative' }); }, /両方向|循環参照（分類/);
// 「概念を扱うのに使う定理」と「その定理が概念を使う」は循環ではない（uses_theorem はどのグラフにも入れない）
ok(C(kb, 'c.la.eigenvalue').relations.some(x => x.type === 'uses_theorem' && x.to === 't.la.eigen-char-eq') && T(kb, 't.la.eigen-char-eq').statement_uses.includes('c.la.eigenvalue') && v.ok,
  '固有値 →（扱うのに使う定理）固有方程式の定理 →（命題に使う定義）固有値 は循環として扱わない');
// 特殊な場合は学ぶ順に入らない：逆向きに書いても学ぶ順の循環にならない
{ const d = clone(kb); C(d, 'c.an.derivative').relations.push({ type: 'special_case_of', to: 'c.an.partial-derivative' });
  const r = validateKB(d, ctx); ok(r.ok, `special_case_of は分類だけで学ぶ順・数学的依存の循環にしない ${r.errors.slice(0, 2).join(' / ')}`); }
// 定理の仮定・結論・適用できない例
mustFail('定理に仮定がない', d => { T(d, 't.an.rolle').hypotheses = []; }, /hypotheses/);
mustFail('仮定の id の形', d => { T(d, 't.an.rolle').hypotheses[0].id = 'A'; }, /H1, H2/);
mustFail('適用できない例に破れている仮定が無い', d => { delete T(d, 't.an.rolle').failures.find(f => f.violates).violates; }, /violates/);
mustFail('破れている仮定が存在しない番号', d => { T(d, 't.an.rolle').failures.find(f => f.violates).violates = ['H9']; }, /H9/);
mustFail('誤解しやすい例に violates', d => { T(d, 't.an.mvt').failures.find(f => f.kind === 'misconception').violates = ['H1']; }, /misconception/);
mustFail('結論が無い', d => { delete T(d, 't.an.rolle').conclusion; }, /conclusion/);
mustFail('直観的な説明が無い', d => { delete T(d, 't.an.rolle').intuition; }, /intuition/);
// 証明の段
mustFail('証明の段：id が重複', d => { step(d, 't.an.rolle', 'S2').id = 'S1'; }, /重複/);
mustFail('証明の段：id の形', d => { step(d, 't.an.rolle', 'S2').id = 'step2'; }, /S1, S2/);
mustFail('証明の段：from が後ろの段', d => { step(d, 't.an.rolle', 'S2').from = ['S4']; }, /後ろの段/);
mustFail('証明の段：from に無い段', d => { step(d, 't.an.rolle', 'S5').from.push('S9'); }, /S9/);
mustFail('証明の段：uses に存在しない ID', d => { step(d, 't.an.rolle', 'S1').uses.push('t.an.nothing'); }, /uses「t\.an\.nothing」/);
mustFail('証明の段：uses に旧 ID', d => { step(d, 't.an.rolle', 'S1').uses.push('c.an.taylor'); }, /旧 ID/);
mustFail('証明の段：存在しない仮定', d => { step(d, 't.an.rolle', 'S1').hypotheses.push('H7'); }, /H7/);
mustFail('証明の段：定理自身を使う', d => { step(d, 't.an.rolle', 'S4').uses.push('t.an.rolle'); }, /循環論法/);
mustFail('証明の段：最後が結論でない', d => { step(d, 't.an.rolle', 'S5').role = 'claim'; }, /conclusion/);
mustFail('証明の段：根拠が無い', d => { Object.assign(step(d, 't.an.rolle', 'S4'), { uses: [], hypotheses: [], from: [] }); }, /根拠/);
mustFail('証明の段：結論につながらない段', d => { step(d, 't.an.rolle', 'S5').from = ['S4']; T(d, 't.an.rolle').proof.steps.splice(1, 0); step(d, 't.an.rolle', 'S2').role = 'claim'; }, /結論に使われていません/);
// 使われない仮定は警告で、誤りではない（Phase 6 §3。余分な仮定か書き漏らしで、証明の誤りとは限らない）
{ const d = clone(kb); T(d, 't.an.rolle').hypotheses.push({ id: 'H4', text: '使わない仮定を足す' });
  const r = validateKB(d, ctx), rep = proofReport(T(d, 't.an.rolle'), indexKB(d));
  ok(r.ok && r.warnings.some(w => /H4 が証明のどの段でも/.test(w)), '使われない仮定は警告（誤りではない）');
  ok(rep.hypotheses.status === 'warn' && Object.entries(rep).every(([k, x]) => k === 'hypotheses' || x.status !== 'fail'), '構造検査：「仮定の使用」だけが警告で、ほかは不合格にしない'); }
mustFail('証明の段：検算の参照先が無い', d => { step(d, 't.an.rolle', 'S2').check = 'nope'; }, /check/);
mustFail('証明の structure', d => { T(d, 't.an.rolle').proof.structure = 'free'; }, /structure/);
// 問題との関係
const L0 = (d) => d.links[0];
mustFail('関係：公開中でない問題', d => { L0(d).problem = 'AL-01-999'; }, /公開中/);
mustFail('関係：問題IDでないもの', d => { L0(d).problem = 'matrix'; }, /問題IDでない/);
mustFail('関係：存在しない概念', d => { L0(d).target = 'c.an.nothing'; }, /知識体系にありません/);
mustFail('関係：kind が無い', d => { L0(d).kind = 'title'; }, /kind は/);
mustFail('関係：根拠（evidence）が無い', d => { L0(d).evidence = '使う'; }, /evidence/);
mustFail('関係：題名の一致だけ（v1-title-match）を v2 に書く', d => { Object.assign(L0(d), { basis: 'v1-title-match', kind: null, evidence: '' }); }, /v1-title-match/);
mustFail('関係：AI を確認者に', d => { Object.assign(L0(d), { status: 'reviewed', reviewer: 'Claude' }); }, /人の確認者/);
mustFail('関係：重複', d => { d.links.push(clone(L0(d))); }, /重複/);
// その他
mustFail('存在しない解法カード', d => { C(d, 'c.la.matrix').techniques.push('no-such-technique'); }, /解法カード/);
mustFail('例の検算の参照先が無い', d => { C(d, 'c.la.matrix').examples[0].check = 'nope'; }, /check/);
mustFail('検算の mode の値', d => { const r = K.all.find(x => (x.checks || []).length); (r.type === 'concept' ? C : T)(d, r.id).checks[0].mode = 'proof'; }, /mode/);
mustFail('computational なのに検算が無い', d => { const r = C(d, 'c.de.ivp'); r.verification.statement = 'computational'; r.checks = []; }, /computational/);
mustFail('定理に definition', d => { T(d, 't.an.rolle').verification.statement = 'definition'; }, /definition/);
mustFail('図の代替テキストが短い', d => { T(d, 't.an.mvt').figures[0].alt = '図'; }, /alt/);
mustFail('図が作れない', d => { T(d, 't.an.mvt').figures[0].plot.curves = [{ of: 'sin(' }]; }, /図/);
mustFail('出典の照合の有無が無い', d => { delete C(d, 'c.la.matrix').sources[0].checked; }, /checked/);
mustFail('作成者が無い', d => { delete C(d, 'c.la.matrix').provenance.author; }, /provenance/);
mustFail('AI を確認者にする', d => { Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: 'Claude', reviewed: '2026-12-19' }); }, /AI は確認者/);
mustFail('確認済みに日付が無い', d => { Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: '山田 太郎' }); }, /確認した日/);
mustFail('下書きに確認者', d => { C(d, 'c.la.matrix').review.reviewer = '山田 太郎'; }, /draft なのに/);
{ const d = clone(kb); Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: '山田 太郎', reviewed: '2026-12-20' });
  ok(validateKB(d, ctx).ok, '人の名前と日付があれば reviewed にできる（形の上では）'); }

// ---------------------------------------------------------------- 3. 循環の検出（部品）
ok(findCycles(['a', 'b', 'c'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]).length === 0, '閉路のない有向グラフ');
ok(JSON.stringify(findCycles(['a', 'b', 'c'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }])) === '[["a","b","c"]]', '3頂点の閉路を1つの成分として');
ok(findCycles(['a'], [{ from: 'a', to: 'a' }]).length === 1, '自己ループ');
ok(findCycles(['a', 'b', 'c', 'd'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'c', to: 'd' }, { from: 'd', to: 'c' }]).length === 2, '2つの別々の閉路');
{ const N = 3000, nodes = Array.from({ length: N }, (_, i) => 'n' + i), edges = nodes.slice(1).map((x, i) => ({ from: x, to: nodes[i] }));
  ok(findCycles(nodes, edges).length === 0, '3000 頂点の長い鎖でも止まる（再帰を使わない）'); }

// ---------------------------------------------------------------- 4. 関係モデルの整合
const key = (e) => `${e.from}>${e.to}`;
const E = Object.fromEntries(['math', 'proof', 'learn', 'class'].map(g => [g, edgesOf(K, g)]));
const learnKeys = new Set(E.learn.map(key));
ok(E.math.every(e => learnKeys.has(key(e))), '数学的依存の辺はすべて学ぶ順にも入る');
ok(E.proof.every(e => learnKeys.has(key(e))), '証明の依存の辺はすべて学ぶ順にも入る');
ok(E.class.every(e => !learnKeys.has(key(e)) || E.math.some(m => key(m) === key(e)) || E.learn.some(m => key(m) === key(e) && m.type !== 'special_case_of')), '特殊な場合の辺は学ぶ順に足していない');
ok(E.learn.every(e => e.type !== 'special_case_of' && e.type !== 'uses_theorem' && e.type !== 'related' && e.type !== 'equivalent'), '学ぶ順に related・equivalent・uses_theorem・special_case_of は入らない');
ok(E.math.every(e => ['defines', 'statement_uses'].includes(e.type)) && E.proof.every(e => e.type === 'proof_requires'), 'グラフごとの辺の種類');
ok(JSON.stringify(dependencyEdges(K)) === JSON.stringify(E.learn), 'dependencyEdges は学ぶ順');
for (const t of K.theorems) {
  const pr = proofRequires(t);
  ok(JSON.stringify(pr) === JSON.stringify([...new Set([...t.proof.steps.flatMap(s => s.uses), ...(t.proof.lemmas || []).flatMap(l => l.uses)])]), `${t.id}：証明の依存（proof_requires）は段と局所補題の uses から計算`);
  ok(E.proof.filter(e => e.from === t.id).map(e => e.to).sort().join() === pr.filter(x => K.byId.has(x)).sort().join(), `${t.id}：証明の依存の図の辺 = 段の uses`);
}
// 逆向きの関係は計算で、両方のページに出る
for (const r of K.concepts) for (const x of r.relations) {
  const spec = RELATIONS[x.type], there = relationsOf(K, x.to), here = relationsOf(K, r.id);
  if (x.type === 'uses_theorem') ok(there.some(g => g.label === 'この定理を使って扱う概念' && g.ids.includes(r.id)), `${r.id} →（${x.type}）${x.to}：定理のページに逆向きの関係`);
  else if (spec.dir) ok(there.some(g => g.label === spec.inverse && g.ids.includes(r.id)) && here.some(g => g.label === spec.label && g.ids.includes(x.to)), `${r.id} →（${x.type}）${x.to}：両方のページに出る`);
  else ok(there.some(g => g.label === spec.label && g.ids.includes(r.id)) && here.some(g => g.label === spec.label && g.ids.includes(x.to)), `${r.id} —（${x.type}）${x.to}：向きのない関係は両方に同じ名前で`);
}
for (const t of K.theorems) {
  for (const u of t.statement_uses) ok(relationsOf(K, u).some(g => g.key === 'statement_uses:inv' && g.ids.includes(t.id)), `${t.id} が命題に使う ${u}：使われる側のページに出る`);
  for (const u of proofRequires(t)) ok(relationsOf(K, u).some(g => g.key === 'proof_requires:inv' && g.ids.includes(t.id)), `${t.id} が証明で使う ${u}：使われる側のページに出る`);
}
// 前提の全体：どの図でも、どの項目もその直接の前提より後
for (const view of ['math', 'proof', 'learn']) for (const r of K.all) {
  const pre = prerequisitesOf(K, r.id, view), at = new Map(pre.map((x, i) => [x, i]));
  const direct = E[view].filter(e => e.from === r.id).map(e => e.to);
  ok(direct.every(x => at.has(x)) && pre.every(x => E[view].filter(e => e.from === x).every(e => at.get(e.to) < at.get(x))), `${r.id}（${view}）：直接の前提を含み、前提が先`);
}
ok(['t.an.cauchy-mvt', 't.an.rolle', 't.an.evt', 'c.an.supremum'].every(x => prerequisitesOf(K, 't.an.taylor', 'proof').includes(x)), 'テイラーの定理の証明の前提：コーシーの平均値の定理 → ロル → 最大値の定理 → 上限');
ok(prerequisitesOf(K, 't.an.evt', 'proof').includes('t.an.bolzano-weierstrass') && prerequisitesOf(K, 't.an.bolzano-weierstrass', 'proof').includes('t.an.monotone-subsequence'), '最大値の定理 → ボルツァノ＝ワイエルシュトラス → 単調部分列の補題');
ok(!prerequisitesOf(K, 't.an.evt', 'math').includes('t.an.bolzano-weierstrass') && prerequisitesOf(K, 't.an.evt', 'math').includes('c.an.continuity'), '数学的依存（命題を述べるのに要るもの）と証明の依存を分けている：最大値の定理を述べるのに BW は要らない');
ok(nextToLearn(K, 'c.an.uniform-convergence').length > 0 && nextToLearn(K, 'c.an.uniform-convergence').every(x => E.learn.some(e => e.from === x && e.to === 'c.an.uniform-convergence')), '次に学ぶ内容 = 学ぶ順でこれを直接の前提にする項目');
{ const o = learningOrder(K), at = new Map(o.map((x, i) => [x, i])); ok(o.length === K.all.length && E.learn.every(e => at.get(e.to) < at.get(e.from)), '一覧の並び（学ぶ順）は前提が先'); }

// ---------------------------------------------------------------- 5. 旧データ（v1）との互換
{
  ok(isV1(v1) && !isV1(kb), 'v1 を見分ける');
  ok(isV1({ concepts: v1.concepts, theorems: v1.theorems }), 'schema が無くても v1 の欄の名前で見分ける');
  const m = migrateKB(v1);
  ok(m.schema === KB_SCHEMA && m.migratedFrom === KB_SCHEMA_V1, 'v1 → v2 に読み替える');
  const rv = validateKB(v1, ctx);
  ok(rv.ok && rv.legacy, `v1 のデータも検査を通る（読み替えてから） ${rv.errors.slice(0, 3).join(' / ')}`);
  const KV = indexKB(v1);
  ok(KV.all.length === v1.concepts.length + v1.theorems.length && KV.all.every(r => r.migratedFrom === KB_SCHEMA_V1), 'v1 の項目はすべて残る');
  ok(v1.concepts.every(c => (c.relations || []).every(x => x.type !== 'requires' || KV.byId.get(c.id).relations.some(y => y.type === 'learning_prerequisite' && y.to === x.to))), 'requires は弱い learning_prerequisite に（数学的依存とは決めつけない）');
  ok(v1.theorems.every(t => { const r = KV.byId.get(t.id), all = new Set([...r.statement_uses, ...proofRequires(r)]); return t.uses.every(u => all.has(u)); }), '定理の uses は statement_uses と証明の段の uses に分かれ、なくならない');
  ok(KV.theorems.every(t => t.proof.structure === 'legacy' && t.proof.steps.every((s, i) => s.id === `S${i + 1}`)), '証明の段に S1, S2, … を付け、legacy の印');
  const nV1 = v1.concepts.concat(v1.theorems).reduce((s, r) => s + (r.problems || []).length, 0);
  ok(KV.links.length === nV1 && KV.links.every(l => l.basis === 'v1-title-match' && l.kind == null), `v1 の problems（${nV1}）は「題名から選んだ候補」の関係に。種類は決めない`);
  ok(linksForProblem(KV, KV.links[0].problem).length === 0, '候補の関係は問題の画面に「関係する概念」として出さない');
  const tv = KV.theorems[0], h = recordPageHTML(KV, tv.id, {});
  ok(/旧形式/.test(h) && /候補/.test(h) || /旧形式/.test(h), `v1 の定理のページを表示できる（旧形式の印）`);
  ok(KV.all.every(r => { try { recordPageHTML(KV, r.id, {}); return true; } catch { return false; } }), 'v1 のすべての項目のページを表示できる');
  // v1 の ID はすべて v2 でも解決できる（URL・リッチ解説の参照が壊れない）
  ok(KV.all.every(r => K.resolve(r.id)) && [...KV.former.keys()].every(f => K.resolve(f)), 'v1 の ID・旧 ID はすべて v2 で解決できる');
  ok(validateProof({ id: 't.an.x', hypotheses: [], proof: { structure: 'legacy', steps: [{ id: 'S1', text: 'a', uses: [], from: [] }] } }, K).length === 0, 'legacy の証明は形だけ確かめる（根拠の有無は問わない）');
}

// ---------------------------------------------------------------- 6. 講義ページ：仮定と結論・証明の段・節
for (const t of K.theorems) {
  const h = recordPageHTML(K, t.id, {});
  ok(t.hypotheses.every(x => h.includes(`id="kb-${x.id}"`) && h.includes(kbText(x.text, K))), `${t.id}：仮定をすべて番号つきで表示`);
  ok(h.includes(kbText(t.conclusion, K)) && h.includes(kbText(t.statement, K)) && h.indexOf('仮定（適用条件）') < h.indexOf('>結論<'), `${t.id}：命題・仮定・結論を分けて表示`);
  ok(t.failures.filter(f => f.violates).every(f => f.violates.every(x => h.includes(`data-jump="kb-${x}"`))) && /破れている仮定/.test(h), `${t.id}：反例に破れている仮定を表示`);
  ok(t.proof.steps.every(s => h.includes(`id="kb-${s.id}"`)), `${t.id}：証明の段をすべて表示`);
  ok(t.proof.steps.every(s => (s.from || []).every(f => h.includes(`data-jump="kb-${f}"`)) && (s.hypotheses || []).every(x => h.includes(`data-jump="kb-${x}"`))), `${t.id}：段の根拠（前の段・仮定）へ移れる`);
  const nAuto = (h.match(/自動検証：なし（人が確かめる論理）/g) || []).length;
  ok(nAuto === t.proof.steps.filter(s => !s.check).length + (t.proof.lemmas || []).length, `${t.id}：検算のない段と局所補題はすべて「自動検証：なし」（${nAuto}）`);
  ok(!/検証済み|証明済み|正しいことを確認/.test(h), `${t.id}：自動で確かめていない論理を「検証済み」と書かない`);
  ok(/人による確認はまだ/.test(h) && /自動では確かめていない/.test(h), `${t.id}：未確認・自動では確かめていないことを表示`);
  ok(!/href="#kb-/.test(h), `${t.id}：ページ内の # リンクを使わない（ハッシュの画面切り替えと衝突しない）`);
  ok(['intuition', 'def', 'proof', 'next'].every(k => h.includes(`data-sec="${k}"`)), `${t.id}：講義の節（直観・命題・証明・次に学ぶ）`);
}
for (const c of K.concepts) {
  const h = recordPageHTML(K, c.id, {});
  const rvOK = c.review.status === 'reviewed' ? h.includes(`${c.review.reviewer} が ${c.review.reviewed} に確認`) && !/人による確認はまだ/.test(h) : /人による確認はまだ/.test(h);
  ok(h.includes(kbText(c.definition, K)) && rvOK && h.includes('data-sec="intuition"') && h.includes('data-sec="def"'), `${c.id}：直観・定義と確認状態の表示（${c.review.status === 'reviewed' ? '確認者と日付' : '未確認'}）`);
}
{
  const h = recordPageHTML(K, 't.an.mvt', {});
  const order = ['intuition', 'def', 'examples', 'counter', 'theorems', 'proof', 'figures', 'problems', 'next'].map(k => h.indexOf(`data-sec="${k}"`)).filter(i => i >= 0);
  ok(order.length >= 7 && order.every((x, i) => !i || order[i - 1] < x), '講義の節が 1 直観 … 9 次に学ぶ の順');
  ok(/class="rxp|<svg/.test(h) && h.includes('kbf-'), '図・グラフの節に図（グラフの部品を再利用）');
}
ok(/&lt;script&gt;/.test(kbText('<script>alert(1)</script>', K)) && !/<script>/.test(kbText('<script>', K)), '文の HTML はエスケープする');
ok(kbText('{{t:c.an.lhopital}}', K).includes('href="#theorem=t.an.lhopital"'), '文の中の旧 ID も今のページへのリンク');
ok(kbIndexHTML(K, { query: '固有' }).includes('固有値・固有ベクトル') && !kbIndexHTML(K, { query: '固有' }).includes('中間値の定理'), '一覧の絞り込み');
ok(/仮定/.test(kbSummaryHTML(K, 't.an.lhopital')) && /結論/.test(kbSummaryHTML(K, 't.an.lhopital')) && /定義/.test(kbSummaryHTML(K, 'c.la.matrix')) && kbSummaryHTML(K, 'c.an.lhopital').includes('ロピタル'), '重ねて出す説明（定理は仮定と結論、概念は定義。旧 ID も）');
ok(proofHTML(K, { id: 't.x', proof: { steps: [] } }) === '', '証明の段が無ければ何も出さない');

// ---------------------------------------------------------------- 6b. Phase 6：証明の根拠の完全化と構造検査
{
  // Phase 5 のデータ（そのまま）も読めて、構造の誤りなし
  const p5 = { schema: KB_SCHEMA, concepts: J('tests/fixtures/kb-v2-phase5/concepts.json').records, theorems: J('tests/fixtures/kb-v2-phase5/theorems.json').records, links: J('tests/fixtures/kb-v2-phase5/problem-links.json').links };
  const r5 = validateKB(p5, ctx), K5 = indexKB(p5);
  ok(r5.ok, `Phase 5 のデータもそのまま検査を通る ${r5.errors.slice(0, 3).join(' / ')}`);
  { const w5 = r5.warnings.filter(w => !/本文の参照|同じ問題と項目の関係が複数|を示す段（shows）/.test(w));   // Phase 8 で足した検査（本文の参照・同じ組の関係）は 6d、Phase 9 の検査（結論の部分を示す段）は 6e で数える
    ok(w5.length === 6 && w5.every(w => /補足に「未登録」/.test(w)), `Phase 5 の「未登録」の補足（6 件）は、未登録の根拠として書いていない警告になる（${w5.length}）`); }
  ok(K5.theorems.every(t => proofSummary(proofReport(t, K5)).fail === 0), 'Phase 5 の 30 定理：構造検査の不合格なし');
  ok(K5.all.every(r => { try { recordPageHTML(K5, r.id, {}); return true; } catch { return false; } }), 'Phase 5 のデータのページを表示できる');
  const old30 = K5.theorems.map(t => t.id);
  ok(old30.length === 30 && old30.every(id => K.byId.has(id)), '既存 30 定理の ID はすべて残る');
  ok(K5.all.every(r => K.byId.has(r.id)), 'Phase 5 の概念・定理の ID はすべて残る（ID を変えない）');

  // 調べるよう求められた4つの事実は、登録した項目として証明から使われる
  const usesIn = (tid, sid, id) => T(kb, tid).proof.steps.find(s => s.id === sid).uses.includes(id);
  ok(usesIn('t.an.lhopital-infinity', 'S1', 't.an.chain-rule'), '連鎖律：ロピタル（無限遠点）S1 から');
  ok(usesIn('t.an.second-derivative-test', 'S1', 't.an.chain-rule-multi'), '多変数の連鎖律：2変数の極値判定 S1 から');
  ok(usesIn('t.la.det-invertible', 'S1', 't.la.det-multiplicative'), '行列式の乗法性：正則行列と行列式 S1 から');
  ok(usesIn('t.la.eigen-char-eq', 'S2', 't.la.injective-iff-invertible') && proofRequires(K.byId.get('t.la.injective-iff-invertible')).includes('t.la.rank-nullity'), '次元定理：固有方程式 S2 → 正方行列の単射・全射・正則 → 次元定理');
  ok(usesIn('t.la.distinct-diagonalizable', 'S3', 't.la.injective-iff-invertible'), '次元定理：対角化可能 S3 から');
  ok(usesIn('t.an.ftc', 'S1', 't.an.continuous-integrable') && usesIn('t.an.ftc', 'S1', 't.an.integral-properties') && proofRequires(K.byId.get('t.an.continuous-integrable')).includes('t.an.heine-cantor'), '連続関数のリーマン可積分性（一様連続性による）：基本定理 S1 から');
  ok(K.theorems.every(t => t.proof.steps.every(s => !/未登録/.test(s.note || '') || (s.unregistered || []).length)), '「未登録」の補足は、すべて未登録の根拠（unregistered）として書いた');
  for (const id of ['c.an.uniform-continuity', 't.an.heine-cantor', 't.an.chain-rule', 't.an.continuous-integrable', 't.an.integral-properties', 'c.la.basis-dimension', 'c.la.linear-map', 'c.la.kernel-image', 'c.la.rank', 'c.la.representation-matrix', 't.la.rank-nullity', 't.la.det-multiplicative', 't.de.picard-lindelof-vector'])
    ok(K.byId.has(id), `${id} がある`);
  // 既存と重ならない：同じ名前の項目がない
  const names = K.all.map(r => r.name);
  ok(new Set(names).size === names.length, '名前の重複なし（既存と同じ定理を足していない）');

  // 事実の 4 種類
  ok(factKind(K, 'c.an.continuity') === 'definition' && factKind(K, 't.an.chain-rule') === 'theorem' && factKind(K, 't.an.triangle-inequality') === 'identity' && factKind(K, 't.la.basis-extension') === 'theorem', '事実の種類：定義・定理（補題を含む）・基本公式');
  ok(K.theorems.filter(t => t.kind === 'identity').length >= 2, '基本公式（identity）の項目');
  const F = proofFacts(K, K.byId.get('t.de.picard-lindelof-vector'));
  ok(F.local_lemma.map(x => x.id).join() === 'L1,L2,L3' && F.local_lemma.every(x => x.steps.length) && F.definition.some(x => x.id === 'c.la.norm' && x.steps.includes('S2')), '証明で使う知識：局所補題と、使う段の対応');
  for (const t of K.theorems) {
    const Fx = proofFacts(K, t), stepIds = new Set([...t.proof.steps.map(s => s.id), ...(t.proof.lemmas || []).map(l => l.id)]);
    const n = Fx.definition.length + Fx.theorem.length + Fx.identity.length;
    ok(n === proofRequires(t).length && [...Fx.definition, ...Fx.theorem, ...Fx.identity, ...Fx.local_lemma, ...Fx.unregistered].every(x => x.steps.length && x.steps.every(sid => stepIds.has(sid))), `${t.id}：証明で使う知識の一覧が証明の依存と一致し、各項目に使う段がある`);
  }
  // 構造検査（6 つを別々に）
  for (const t of K.theorems) {
    const R = proofReport(t, K);
    ok(Object.keys(R).join() === Object.keys(PROOF_CHECKS).join() && proofSummary(R).fail === 0, `${t.id}：構造検査 6 つ、不合格なし`);
    ok(['refs', 'cycles', 'connection', 'conclusion', 'hypotheses'].every(k => R[k].status === 'pass'), `${t.id}：参照・循環・つながり・結論・仮定の使用は合格`);
    ok((R.registered.status === 'warn') === (proofFacts(K, t).unregistered.length > 0), `${t.id}：根拠の登録は、未登録の根拠があるときだけ警告`);
  }
  const unreg = K.theorems.flatMap(t => proofFacts(K, t).unregistered);
  const unregOld = K.theorems.filter(t => old30.includes(t.id)).flatMap(t => proofFacts(K, t).unregistered);
  ok(unreg.length === v.warnings.length && unreg.length <= 11, `未登録の根拠の数（全体 ${unreg.length}、既存 30 定理 ${unregOld.length}）は警告の数と同じ`);
  { const p6 = { schema: KB_SCHEMA, concepts: J('tests/fixtures/kb-v2-phase6/concepts.json').records, theorems: J('tests/fixtures/kb-v2-phase6/theorems.json').records, links: [] };
    ok(inheritedUnregistered(indexKB(p6), 't.la.eigen-char-eq').some(x => /シュタイニッツ/.test(x.text)), '依存をさかのぼった未登録の根拠（Phase 6 のデータ）：固有方程式 → … → 基底の延長（シュタイニッツの交換定理）'); }
  // 構造検査の誤りを見つける（局所補題・未登録の根拠）
  mustFail('局所補題：存在しない L', d => { T(d, 't.an.taylor').proof.steps[1].lemmas = ['L9']; }, /局所補題「L9」/);
  mustFail('局所補題：理由が無い', d => { delete T(d, 't.an.taylor').proof.lemmas[0].justification; }, /justification/);
  mustFail('局所補題：uses に存在しない ID', d => { T(d, 't.an.taylor').proof.lemmas[0].uses.push('t.an.nothing'); }, /局所補題 L1 の uses/);
  mustFail('局所補題：定理自身を使う', d => { T(d, 't.an.taylor').proof.lemmas[0].uses.push('t.an.taylor'); }, /循環論法/);
  mustFail('局所補題：id の形', d => { T(d, 't.an.taylor').proof.lemmas[0].id = 'X1'; }, /L1, L2/);
  mustFail('未登録の根拠：kind', d => { step(d, 't.an.rolle', 'S2').unregistered = [{ kind: 'axiom', text: '選択公理を使う（例）' }]; }, /kind/);
  mustFail('未登録の根拠：text', d => { step(d, 't.an.rolle', 'S2').unregistered = [{ kind: 'theorem' }]; }, /text/);
  mustFail('証明の依存の循環（基本公式を通る）', d => { step(d, 't.an.triangle-inequality', 'S2').uses.push('t.an.limit-laws'); }, /循環参照（証明の依存）/);
  { const d = clone(kb); step(d, 't.an.rolle', 'S2').unregistered = [{ kind: 'identity', text: '定数関数の微分は 0（例として未登録扱い）' }];
    const r = validateKB(d, ctx), rep = proofReport(T(d, 't.an.rolle'), indexKB(d));
    ok(r.ok && r.warnings.length === v.warnings.length + 1 && rep.registered.status === 'warn', '未登録の根拠を書くと、誤りではなく警告が1件増える'); }
  { const d = clone(kb); step(d, 't.an.rolle', 'S2').note = 'この段は知識体系に未登録の事実を使う';
    ok(validateKB(d, ctx).warnings.some(w => /補足に「未登録」/.test(w)), '補足に「未登録」と書いて unregistered に書かないと警告'); }
  { const d = clone(kb); T(d, 't.an.taylor').proof.steps[1].lemmas = [];
    const r = validateKB(d, ctx); ok(r.warnings.some(w => /局所補題 L1 がどの段からも使われていません/.test(w)), '使われない局所補題は警告'); }
  { const d = clone(kb); step(d, 't.an.triangle-inequality', 'S2').uses.push('t.an.limit-laws');
    const Kd = indexKB(d); ok(proofReport(T(d, 't.an.limit-laws'), Kd).cycles.status === 'fail' && proofReport(T(d, 't.an.triangle-inequality'), Kd).cycles.status === 'fail', '構造検査：循環にかかわる定理の「循環」が不合格'); }

  // 微分方程式の型（スカラー版・ベクトル値版）
  const ps = K.byId.get('t.de.picard-lindelof'), pv = K.byId.get('t.de.picard-lindelof-vector');
  ok(ps.ode.valued === 'scalar' && pv.ode.valued === 'vector', 'ピカール＝リンデレフ：スカラー版とベクトル値版を分けた');
  for (const t of [ps, pv]) {
    ok(Object.keys(ODE_FIELDS).every(k => t.ode[k]), `${t.id}：定義域・値域・初期条件・連続性・リプシッツ条件・存在・一意性をすべて書いた`);
    const H = Object.fromEntries(t.hypotheses.map(h => [h.id, h.text])), Cp = Object.fromEntries(t.conclusionParts.map(c => [c.id, c.text]));
    ok(/定義域/.test(H[t.ode.domain]) && /値域/.test(H[t.ode.codomain]) && /初期条件/.test(H[t.ode.initial]) && /連続/.test(H[t.ode.continuity]) && /リプシッツ/.test(H[t.ode.lipschitz]) && /存在/.test(Cp[t.ode.existence]) && /一意/.test(Cp[t.ode.uniqueness]), `${t.id}：型の各項目が、その内容の仮定・結論を指す`);
    ok(t.proof.steps.find(s => s.uses.includes('t.de.gronwall')) && (t.proof.lemmas || []).some(l => /時間の反転/.test(l.statement)), `${t.id}：一意性でグロンウォールの不等式を $t<t_0$ の側に使うときは、時間を反転する局所補題を通す`);
  }
  ok(/\\mathbb R\^n/.test(pv.hypotheses.map(h => h.text).join()) && /\\\|/.test(pv.hypotheses.find(h => h.id === pv.ode.lipschitz).text) && !/\\mathbb R\^n/.test(ps.hypotheses.map(h => h.text).join()), '値域：ベクトル値版は ℝ^n とノルム、スカラー版は ℝ と絶対値');
  ok(K.theorems.filter(t => t.ode?.valued === 'vector').every(t => proofRequires(t).every(u => K.byId.get(u)?.ode?.valued !== 'scalar')), '連立（ベクトル値）の定理の証明は、スカラー版を使わない');
  ok(proofRequires(K.byId.get('t.de.linear-system-eigen')).includes('t.de.picard-lindelof-vector') && !proofRequires(K.byId.get('t.de.linear-system-eigen')).includes('t.de.picard-lindelof'), '線形連立方程式の一意性はベクトル値版で');
  mustFail('連立の方程式の証明でスカラー版を使う', d => { step(d, 't.de.linear-system-eigen', 'S3').uses.push('t.de.picard-lindelof'); }, /スカラー版/);
  mustFail('連立の方程式を命題に使うのに型が無い', d => { delete T(d, 't.de.linear-system-eigen').ode; }, /ode\.valued は vector/);
  mustFail('型の項目が無い仮定を指す', d => { T(d, 't.de.picard-lindelof').ode.lipschitz = 'H9'; }, /ode\.lipschitz/);
  mustFail('型の値', d => { T(d, 't.de.picard-lindelof').ode.valued = 'matrix'; }, /scalar か vector/);
  mustFail('結論の部分の id', d => { T(d, 't.de.picard-lindelof').conclusionParts[0].id = 'X'; }, /conclusionParts/);
  { const h = recordPageHTML(K, pv.id, {}); ok(/方程式の型：ベクトル値/.test(h) && Object.values(ODE_FIELDS).every(l => h.includes(`>${l}<`)), 'ページに方程式の型の表（定義域〜一意性）'); }

  // 出典の章・節・頁（照合していない頁番号は書けない）
  mustFail('照合していない出典に頁', d => { C(d, 'c.la.matrix').sources[0].locator = { chapter: '1', page: '12' }; }, /照合していない頁番号/);
  mustFail('locator の形', d => { C(d, 'c.la.matrix').sources[0].locator = { line: 3 }; }, /locator/);
  { const d = clone(kb); C(d, 'c.la.matrix').sources[0].locator = { chapter: '第1章' };
    ok(validateKB(d, ctx).ok, '章・節は照合前でも書ける（頁は照合後だけ）'); }
  { const d = clone(kb); Object.assign(C(d, 'c.la.matrix').sources[0], { locator: { chapter: '第1章', page: '12' }, checked: true });
    ok(validateKB(d, ctx).ok, '照合した出典には頁を書ける'); }

  // 画面：証明で使う知識・未登録の根拠の警告・構造検査（正しいとは表示しない）
  for (const t of K.theorems) {
    const h = recordPageHTML(K, t.id, {});
    const Fx = proofFacts(K, t);
    ok(h.includes('id="kb-facts"') && [...Fx.definition, ...Fx.theorem, ...Fx.identity].every(x => h.includes(`href="${K.byId.get(x.id).type === 'theorem' ? '#theorem=' : '#concept='}${x.id}"`)), `${t.id}：証明で使う知識と、そのページへのリンク`);
    ok((h.match(/data-check="/g) || []).length === 6 && /各段の推論が正しいかは確かめていません/.test(h) && /証明が数学的に正しいことは保証されません/.test(h), `${t.id}：構造検査 6 つと、推論の正しさは確かめていない旨`);
    ok(!/検証済み|証明済み|正しいことを確認/.test(h), `${t.id}：「検証済み」と表示しない`);
    ok(Fx.unregistered.length ? /未登録の根拠が \d+ 件あります/.test(h) : !/未登録の根拠が \d+ 件あります/.test(h), `${t.id}：未登録の根拠があるときだけ警告`);
    ok((t.proof.lemmas || []).every(l => h.includes(`id="kb-${l.id}"`)), `${t.id}：局所補題を表示（段から移れる）`);
  }
}

// ---------------------------------------------------------------- 6c. Phase 7：知識体系の閉包・学習経路
{
  const p6 = { schema: KB_SCHEMA, concepts: J('tests/fixtures/kb-v2-phase6/concepts.json').records, theorems: J('tests/fixtures/kb-v2-phase6/theorems.json').records, links: J('tests/fixtures/kb-v2-phase6/problem-links.json').links };
  const r6 = validateKB(p6, ctx), K6 = indexKB(p6);
  { const w6 = r6.warnings.filter(w => !/本文の参照|同じ問題と項目の関係が複数|を示す段（shows）/.test(w));
    ok(r6.ok && w6.length === 11 && w6.every(w => /未登録の/.test(w)), `Phase 6 のデータもそのまま検査を通る（未登録の根拠 11 件は警告）${r6.errors.slice(0, 2).join(' / ')}`); }
  ok(K6.all.every(r => K.byId.has(r.id)), 'Phase 6 の項目の ID はすべて残る');
  { const FND = J('content/knowledge/verification-findings.json').findings;
    const removed = new Set([['AN-02-010', 't.an.evt'], ['AL-01-012', 'c.la.matrix']].map(x => x.join('>')));   // V8-23・24
    const rekinded = new Set([['AN-01-014', 'c.an.continuity']].map(x => x.join('>')));                         // V8-25
    ok(['V8-23', 'V8-24', 'V8-25', 'V8-22'].every(id => FND.some(f => f.id === id && f.status === 'fixed')), 'Phase 8 で取り除いた・まとめた・種類を直した関係は、監査の記録にある');
    ok(K6.links.every(l => { const k = `${l.problem}>${l.target}`; if (removed.has(k) || rekinded.has(k)) return true; return K.links.some(x => x.problem === l.problem && x.target === l.target && (x.kind === l.kind || (x.secondaryKinds || []).includes(l.kind))); }), 'Phase 6 の問題との関係は、記録した修正（取り除く・まとめる・種類を直す）を除いてすべて残る'); }
  ok(K6.theorems.length === 44 && K6.theorems.filter(t => proofFacts(K6, t).unregistered.length).length === 8, 'Phase 6：44 定理のうち 8 定理に直接の未登録の根拠');

  // 9 種類の未登録の根拠：どれも登録した項目（または局所補題）で解消
  const usesIn = (tid, sid, id) => (T(kb, tid).proof.steps.find(s => s.id === sid) || {}).uses?.includes(id);
  const lemUses = (tid, lid, id) => (T(kb, tid).proof.lemmas || []).find(l => l.id === lid)?.uses.includes(id);
  ok(usesIn('t.la.det-invertible', 'S2', 't.la.cofactor-expansion'), '余因子展開 → 正則行列と行列式 S2');
  ok(usesIn('t.de.picard-lindelof', 'S2', 't.an.evt-multi') && usesIn('t.de.picard-lindelof-vector', 'S2', 't.an.evt-multi'), '多変数の最大値の定理 → ピカール＝リンデレフ S2（両版）');
  ok(lemUses('t.de.picard-lindelof', 'L1', 't.an.substitution') && lemUses('t.de.picard-lindelof-vector', 'L3', 't.an.substitution'), '置換積分 → 時間の反転の局所補題（両版）');
  ok(!proofRequires(K.byId.get('t.an.derivative-rules')).includes('t.an.exp-properties') && ['t.de.gronwall', 't.de.linear-first-order-solution', 't.de.linear-system-eigen'].every(t => proofRequires(K.byId.get(t)).includes('t.an.exp-properties')), '指数関数の性質：微分の基本公式から外し（循環を避ける）、使う定理は指数関数の定理を参照');
  ok(usesIn('t.la.basis-extension', 'S2', 't.la.steinitz'), 'シュタイニッツの交換定理 → 基底の延長 S2');
  ok(usesIn('t.la.rank-nullity', 'S1', 't.la.subspace-dimension') && usesIn('t.la.injective-iff-invertible', 'S1', 't.la.subspace-dimension'), '部分空間の次元 → 次元定理 S1・単射全射正則 S1');
  ok(usesIn('t.la.det-multiplicative', 'S2', 't.la.det-basic-properties') && usesIn('t.la.det-multiplicative', 'S3', 't.la.det-characterization'), '多重線形性・特徴づけ → 乗法性 S2・S3');
  const sd = T(kb, 't.an.second-derivative-test'), sdS3 = sd.proof.steps.find(s => s.id === 'S3');
  ok(!(sdS3.unregistered || []).length && sdS3.lemmas.includes('L1') && /2\\times2/.test(sd.proof.lemmas.find(l => l.id === 'L1').statement) && !K.all.some(r => /スペクトル定理/.test(r.name)), 'スペクトル定理は登録せず、2×2 の局所補題に置き換え（一般の定理は使わない）');
  ok(K.theorems.every(t => !proofFacts(K, t).unregistered.length), '証明の段・局所補題の未登録の根拠：0');
  ok(lemUses('t.de.picard-lindelof-vector', 'L1', 't.la.cauchy-schwarz') && !/三角不等式.{0,10}をみたす/.test(C(kb, 'c.la.norm').definition), 'ノルムの三角不等式は定義から外し、コーシー＝シュワルツの定理で');
  // 行列式の基礎理論：乗法性の証明が乗法性そのもの・正則性の定理に依存しない
  const preMul = prerequisitesOf(K, 't.la.det-multiplicative', 'proof');
  ok(!preMul.includes('t.la.det-multiplicative') && !preMul.includes('t.la.det-invertible') && preMul.includes('t.la.det-characterization') && preMul.includes('t.la.det-basic-properties') && preMul.includes('t.la.sign-multiplicative'), '行列式の乗法性の証明の前提：特徴づけ・基本性質・置換の符号（乗法性・正則性の定理を使わない）');
  for (const t of ['t.la.det-characterization', 't.la.det-basic-properties', 't.la.cofactor-expansion', 't.la.sign-multiplicative'])
    ok(!prerequisitesOf(K, t, 'proof').some(x => ['t.la.det-multiplicative', 't.la.det-invertible'].includes(x)), `${t}：証明の前提に乗法性・正則性の定理がない`);
  ok(prerequisitesOf(K, 't.la.det-invertible', 'proof').includes('t.la.cofactor-expansion') && prerequisitesOf(K, 't.la.det-invertible', 'proof').includes('t.la.det-multiplicative'), '正則行列と行列式：余因子展開と乗法性から');
  ok(prerequisitesOf(K, 't.an.exp-properties', 'proof').includes('t.an.uniform-derivative') && prerequisitesOf(K, 't.an.exp-properties', 'proof').includes('t.an.weierstrass-m-test'), '指数関数の性質は、項別微分を通して一様収束の定理（導関数の列・M 判定法）につながる');
  ok(['t.an.uniform-limit-continuous', 't.an.uniform-derivative', 't.an.weierstrass-m-test'].every(t => C(kb, 'c.an.uniform-convergence').relations.some(x => x.type === 'uses_theorem' && x.to === t)), '一様収束の概念 → 一様収束の 3 つの定理');
  // 重複の検査
  ok(duplicatesOf(K).length === 0, '重複なし（名前・別名・命題の文）');
  mustFail('重複：同じ名前の定理', d => { const x = clone(T(d, 't.an.rolle')); x.id = 't.an.rolle-copy'; d.theorems.push(x); }, /重複/);
  mustFail('重複：別名が他の項目の名前', d => { C(d, 'c.la.rank').aliases = ['次元定理']; }, /重複：名前・別名「次元定理」/);
  mustFail('重複：同じ命題の文', d => { T(d, 't.la.steinitz').statement = T(d, 't.la.rank-nullity').statement; }, /重複：命題の文/);
  // 監査
  const A = auditKB(K);
  ok(A.directUnregistered.length === 0 && A.indirectUnregistered.length === 0, '監査：未登録の根拠をもつ定理（直接・さかのぼり）0');
  ok(Object.values(A.cycles).every(c => !c.length) && A.isolated.length === 0 && A.duplicates.length === 0, '監査：循環・孤立・重複なし');
  ok(A.unreferencedInProofs.theorems.every(id => !K.theorems.some(t => proofRequires(t).includes(id))) && A.unreferencedInProofs.concepts.length + A.unreferencedInProofs.theorems.length > 0, '監査：証明で参照されていない項目の一覧');
  ok(A.explanationNotes.every(n => n.text.length && /未登録/.test(n.text.join(''))), '監査：説明の中の「未登録」の事実を一覧に');
  { const d = clone(kb); step(d, 't.an.triangle-inequality', 'S2').unregistered = [{ kind: 'identity', text: '試験用：未登録の基本公式を足す' }];
    const Ad = auditKB(indexKB(d)); const dependents = K.theorems.filter(t => prerequisitesOf(K, t.id, 'proof').includes('t.an.triangle-inequality')).length;
    ok(Ad.directUnregistered.length === 1 && Ad.indirectUnregistered.length === dependents && dependents > 10, `監査：未登録の根拠を 1 つ足すと、直接 1・さかのぼり ${dependents} 定理（依存関係を再計算）`); }
  // 問題との関係の拡張
  const added = K.links.filter(l => !K6.links.some(x => x.problem === l.problem && x.target === l.target));
  ok(added.length >= 30 && added.every(l => l.basis === 'solution-read' && l.author === 'ai' && l.status === 'draft' && !l.reviewer && l.evidence.length >= 10 && ctx.problemIds.has(l.problem) && K.resolve(l.target)), `追加した問題との関係（${added.length}）：解答を読んだ根拠つき・AI 作成・未確認・公開中の問題`);
  const p45 = J('tests/fixtures/kb-v2-phase5/concepts.json').records.concat(J('tests/fixtures/kb-v2-phase5/theorems.json').records).map(r => r.id);
  const zero6 = p45.filter(id => !linksFor(K6, id).length), zero7 = p45.filter(id => !linksFor(K, id).length);
  ok(zero7.length < zero6.length, `Phase 4・5 の項目で関係のないもの：${zero6.length} → ${zero7.length}`);
  // 確認状態の区別
  { const l = K.links[0]; ok(/未確認（AI）/.test(linkStatusHTML(l)) && /確認済み（山田 太郎）/.test(linkStatusHTML({ ...l, status: 'reviewed', reviewer: '山田 太郎' })), '関係の確認状態：未確認（AI）と確認済み（人）を区別');
    const d = clone(kb); Object.assign(d.links[0], { status: 'reviewed', reviewer: '山田 太郎' });
    const Kd = indexKB(d), h = problemKBHTML(Kd, d.links[0].problem);
    ok(validateKB(d, ctx).ok && /data-status="reviewed"/.test(h) && /確認済み/.test(h), '問題の画面：確認済みの関係は印を変える');
    ok(/未確認（AI）/.test(recordPageHTML(K, K.resolve(l.target).id, {})), '講義ページの関連問題に確認状態'); }
  // 学習経路
  for (const r of K.all) {
    const P = learningPath(K, r.id, { level: (p) => idx.problems.find(e => e.id === p)?.lv ?? 9 });
    ok(P.stages.map(s => s.key).join() === PATH_STAGES.map(s => s.key).join(), `${r.id}：学習経路は 7 段階（概念 → 定義 → 定理 → 証明 → 例題 → 演習 → 発展）`);
    const math = new Set(prerequisitesOf(K, r.id, 'math'));
    const st = Object.fromEntries(P.stages.map(s => [s.key, s.items]));
    ok(st.definition.every(x => K.byId.get(x.id).type === 'concept' && (x.basis !== 'recommended' || !math.has(x.id))), `${r.id}：定義の習得で、学ぶ順の推奨（recommended）に数学的依存を入れない`);
    ok(st.theorem.every(x => K.byId.get(x.id).type === 'theorem') && (r.type !== 'theorem' || st.theorem[0].id === r.id), `${r.id}：定理の理解`);
    ok(st.proof.every(x => x.proofOf || st.theorem.some(t => proofRequires(K.byId.get(t.id)).includes(x.id))), `${r.id}：証明の理解は、定理の証明が直接使う定理と、その定理の証明`);
    ok(st.example.every(x => EXAMPLE_KINDS.includes(x.kind)) && st.exercise.every(x => EXERCISE_KINDS.includes(x.kind)), `${r.id}：例題と演習問題を関係の種類で分ける`);
    ok([...st.example, ...st.exercise].every(x => ctx.problemIds.has(x.problem) && linksFor(K, x.target).some(l => l.problem === x.problem && l.basis === 'solution-read')), `${r.id}：問題は解答を読んで確かめた関係だけ`);
    const lvs = st.exercise.map(x => idx.problems.find(e => e.id === x.problem).lv);
    ok(lvs.every((v, i) => !i || lvs[i - 1] <= v), `${r.id}：演習問題は難易度の低い順`);
    ok(st.advanced.every(x => x.basis === 'generalization' ? x.problem && x.usage === 'generalizes' : x.basis === 'application' ? K.byId.get(x.id).area !== r.area : x.basis === 'recommended'), `${r.id}：発展内容は、次に学ぶ項目（推奨）・他の分野の応用の定理・一般化を扱う問題`);
  }
  { const h = learningPathHTML(K, 'c.la.eigenvalue', {});
    ok((h.match(/role="tab"/g) || []).length === 7 && (h.match(/role="tabpanel"/g) || []).length === 7 && (h.match(/ hidden/g) || []).length === 6, '学習経路の画面：7 段階のタブで、最初の段階だけを表示');
    ok(/数学的に必要/.test(h) && /推奨（学ぶ順/.test(h) && /未確認（AI）/.test(h), '学習経路の画面：根拠の印と確認状態'); }
  ok(learningPath(K, 'c.an.lhopital').target === 't.an.lhopital' && learningPath(K, 'c.la.nothing') === null, '学習経路：旧 ID は今の項目、無い ID は null');
}

// ---------------------------------------------------------------- 6d. Phase 8：数学的内容と学習経路の監査（修正前の Phase 7 のデータと比べる）
{
  const p7 = { schema: KB_SCHEMA, concepts: J('tests/fixtures/kb-v2-phase7/concepts.json').records, theorems: J('tests/fixtures/kb-v2-phase7/theorems.json').records, links: J('tests/fixtures/kb-v2-phase7/problem-links.json').links };
  const r7 = validateKB(p7, ctx), K7 = indexKB(p7);
  const FND = J('content/knowledge/verification-findings.json'), F8 = Object.fromEntries(FND.findings.map(f => [f.id, f]));
  // 互換：Phase 7 のデータもそのまま読める。修正前の問題は検査で見つかる
  ok(r7.ok, `Phase 7 のデータもそのまま検査を通る ${r7.errors.slice(0, 2).join(' / ')}`);
  ok(K7.all.every(x => K.byId.has(x.id)), 'Phase 7 の項目の ID はすべて残る');
  const textRef7 = r7.warnings.filter(w => /本文の参照/.test(w)), dup7 = r7.warnings.filter(w => /同じ問題と項目の関係が複数/.test(w));
  ok(textRef7.length === 1 && /linear-system-eigen.*C2/.test(textRef7[0]) && v.warnings.filter(w => /本文の参照/.test(w)).length === 0, `本文の参照の誤り：Phase 7 で 1 件（V8-11）→ 今 0 件`);
  ok(dup7.length === F8['V8-22'].before.duplicatePairs && v.warnings.filter(w => /同じ問題と項目の関係が複数/.test(w)).length === F8['V8-22'].after.duplicatePairs, `同じ問題と項目の関係の重複：Phase 7 で ${dup7.length} 組 → 今 0 組（V8-22）`);
  ok(r7.warnings.length === textRef7.length + dup7.length + r7.warnings.filter(w => /を示す段（shows）/.test(w)).length, 'Phase 7 のデータの警告は、この 2 種類と、Phase 9 で足した検査（結論の部分を示す段。6e）だけ');
  const sc7 = sizeConditionCandidates(K7), sc8 = sizeConditionCandidates(K);
  ok(sc7.length === F8['V8-32'].before.sizeConditionCandidates && sc7.some(x => x.id === 't.la.det-invertible' && x.uses === 't.la.cofactor-expansion') && sc8.length === 0, `大きさの条件の食い違いの候補：Phase 7 で ${sc7.length} 件（V8-14・V8-32）→ 今 0 件`);
  { const d = clone(kb); step(d, 't.la.det-invertible', 'S2').text = '余因子展開により A adj A = (det A)E。'; ok(sizeConditionCandidates(indexKB(d)).length === 1, '大きさの条件の検査：n=1 への言及を消すと候補になる'); }
  { const d = clone(kb); step(d, 't.an.rolle', 'S4').text += ' S9 から。'; ok(validateKB(d, ctx).warnings.some(w => /本文の参照「S9」/.test(w)), '本文の参照の検査：存在しない段（S9）を見つける');
    const d2 = clone(kb); step(d2, 't.an.rolle', 'S2').text += ' S4 を使う。'; ok(validateKB(d2, ctx).warnings.some(w => /本文の参照「S4」/.test(w)), '本文の参照の検査：後ろの段を指す参照を見つける');
    const d3 = clone(kb); step(d3, 't.de.linear-system-eigen', 'S3').text = step(d3, 't.de.linear-system-eigen', 'S3').text.replace('（その結論の C2', '（その結論の C9'); ok(validateKB(d3, ctx).warnings.some(w => /C9」が t.de.picard-lindelof-vector にありません/.test(w)), '本文の参照の検査：他の定理（{{t:ID}} の後ろ）の参照は、その定理の中を探す'); }
  // 証明の修正（V8-01〜14・32）：修正後の形
  const tx = (id) => JSON.stringify(T(kb, id));
  ok(/\*\*開\*\*区間/.test(T(kb, 't.an.substitution').hypotheses[1].text) && /\(\\alpha,\\beta\)/.test(step(kb, 't.an.substitution', 'S2').text), 'V8-01：置換積分は開区間 I を仮定し、S2 は (α,β) で連鎖律');
  ok(/\(a,b\)\$ で \$G'=f/.test(T(kb, 't.an.ftc').statement), 'V8-02：基本定理の後半は [a,b] で連続・(a,b) で G\'=f');
  ok(/\(iv\)/.test(T(kb, 't.an.integral-properties').statement) && T(kb, 't.an.integral-properties').hypotheses.some(h => h.id === 'H3'), 'V8-03：定積分の基本性質に向きのある積分の加法性 (iv)');
  ok(!/少し広げ/.test(tx('t.an.lhopital')) && /4\\varepsilon/.test(step(kb, 't.an.lhopital', 'S4').text) && ['S1', 'S3', 'S4'].every(x => (step(kb, 't.an.lhopital', x).lemmas || []).includes('L1')), 'V8-04・05：ロピタル S4 の評価と、分母が 0 でないことの局所補題');
  ok(/\(iv\)/.test(T(kb, 't.an.limit-laws').statement) && step(kb, 't.an.evt-multi', 'S3').uses.includes('t.an.limit-laws'), 'V8-06：収束する数列は有界 (iv) と、その参照');
  ok(/e\^0=1/.test(step(kb, 't.an.exp-properties', 'S4').text), 'V8-07：e^0=1');
  ok(/対合/.test(step(kb, 't.la.det-basic-properties', 'S4').text) && /すべて正/.test(step(kb, 't.la.cofactor-expansion', 'S2').text) && /K\$ に値/.test(T(kb, 't.la.det-characterization').hypotheses[0].text), 'V8-08〜10：行列式の議論の明示');
  ok(/\{\{t:t\.de\.picard-lindelof-vector\}\}/.test(step(kb, 't.de.linear-system-eigen', 'S3').text), 'V8-11：他の定理の結論への参照');
  ok(/W\(t\)/.test(step(kb, 't.de.gronwall', 'S3').text) && /帰納的/.test(step(kb, 't.an.monotone-subsequence', 'S3').text), 'V8-12・13');
  ok(/n=1/.test(step(kb, 't.la.det-invertible', 'S2').text) && /n=1/.test(T(kb, 't.la.sign-multiplicative').statement), 'V8-14・32：n=1 の場合');
  // 概念の説明の未登録（V8-15〜18）：登録・説明に含める・範囲外の判断
  ok(K.byId.has('t.la.rank-row-echelon') && K.byId.has('t.an.closed-set-equivalence'), 'V8-15・17：階数と階段形、閉集合の 2 つの定義の同値を登録');
  ok(K.all.every(x => !/未登録/.test(`${x.definition || ''}${x.explanation || ''}`)) && /範囲外/.test(C(kb, 'c.an.exponential').explanation) && /AB/.test(C(kb, 'c.la.representation-matrix').explanation), 'V8-16・18：説明に「未登録」は残らない（表現行列は計算を書き、対数は範囲外と明記）');
  ok(auditKB(K).explanationNotes.length === 0, '監査：説明の中の未登録の事実 0');
  ok(!prerequisitesOf(K, 't.la.rank-row-echelon', 'proof').includes('t.la.rank-row-echelon') && prerequisitesOf(K, 't.la.rank-row-echelon', 'proof').includes('t.la.rank-nullity'), '階数と階段形：次元定理から（循環なし）');
  // 問題との関係（V8-22〜28）
  ok(K.links.every(l => LINK_USAGE[l.usage] && EVIDENCE_IN[l.evidenceIn]), 'すべての関係に使われ方（usage）と根拠の場所（evidenceIn）');
  { const pairs = K.links.map(l => `${l.problem}>${K.resolve(l.target).id}`); ok(new Set(pairs).size === pairs.length, '同じ問題と項目の関係は 1 つ（種類は secondaryKinds）'); }
  ok(!K.links.some(l => (l.problem === 'AN-02-010' && l.target === 't.an.evt') || (l.problem === 'AL-01-012' && l.target === 'c.la.matrix')), 'V8-23・24：置き換わった関係を取り除いた');
  ok(K.links.find(l => l.problem === 'AN-01-014' && l.target === 'c.an.continuity').kind === 'conceptual_understanding', 'V8-25：連続性の関係の種類');
  ok(K.links.some(l => l.problem === 'AL-01-003' && l.target === 't.la.rank-row-echelon') && K.links.some(l => l.problem === 'AN-MVA-041' && l.target === 't.an.chain-rule'), 'V8-28：解答で使う関係を追加');
  { // 根拠の場所：キーワードが見つかる関係では、検出と一致する（見つからないものは本文を読んで決めた。その数を記録）
    const KWD = J('tools/link_keywords.json'), prob = {};
    for (const f of fs.readdirSync(path.join(root, 'content/problems'))) { const d = J(`content/problems/${f}`); for (const q of (d.problems || d)) prob[q.id] = q; }
    let agree = 0, manual = [];
    // Phase 9（V9-12）で本文を読んで決め直した関係：キーワードは問題文にしか見つからないが、解答でも使っている（AN-CAL-2183 → 上限は逆に states）
    const READ9 = new Set(['AN-01-012>t.an.mvt', 'AN-05-007>c.de.ivp', 'AN-ODE-2801>c.de.linear-system', 'AN-CAL-1282>c.an.derivative', 'AN-CAL-109>t.an.uniform-derivative']);
    for (const l of K.links) { const re = KWD[K.resolve(l.target).id]; const q = prob[l.problem]; if (!re || READ9.has(`${l.problem}>${l.target}`)) { manual.push(l.problem); continue; }
      const a = new RegExp(re).test(q.statement.tex), b = new RegExp(re).test(q.solutions.map(x => x.tex).join(' '));
      const det = a && b ? 'both' : a ? 'statement' : b ? 'solution' : null; if (det === null) { manual.push(l.problem); continue; } if (det === l.evidenceIn) agree++; else console.log('  根拠の場所が検出と違う', l.problem, l.target, l.evidenceIn, det); }
    ok(agree + manual.length === K.links.length && manual.length <= 16 + 6, `根拠の場所：キーワードで検出した ${agree} 件はすべて一致、本文を読んで決めたもの ${manual.length} 件（Phase 8 の 16 件以内と、Phase 9 で読み直した 5 件・足した 1 件）`); }
  ok(K.links.filter(l => l.usage === 'generalizes').length === 4 && K.links.filter(l => l.kind === 'counterexample').every(l => ['illustrates', 'generalizes'].includes(l.usage)), '一般化を扱う関係 4 件、反例の関係は「例・反例として扱う」（一般化した空間の反例は「一般化」）');
  ok(K.links.every(l => l.author === 'ai' && l.status === 'draft' && !l.reviewer), '関係はすべて AI 作成・未確認のまま');
  // 学習経路の前提知識（V8-19〜21）
  let missing = 0, order = true, cur = true, unratedOk = true, maxProof = 0, genOk = true, deeperOk = true;
  for (const r of K.all) {
    const P = learningPath(K, r.id, { level: (p) => (p === 'AN-01-014' ? undefined : idx.problems.find(e => e.id === p)?.lv) });
    const st = Object.fromEntries(P.stages.map(s => [s.key, s.items]));
    const defs = st.definition.map(x => x.id), at = new Map(defs.map((x, i) => [x, i]));
    const need = new Set(r.type === 'concept' ? [r.id, ...prerequisitesOf(K, r.id, 'math')] : []);
    for (const t of st.theorem.map(x => x.id)) { for (const c of prerequisitesOf(K, t, 'math')) need.add(c); for (const u of proofRequires(K.byId.get(t))) for (const c of [u, ...prerequisitesOf(K, u, 'math')]) need.add(c); }
    missing += [...need].filter(c => K.byId.get(c).type === 'concept' && !at.has(c)).length;
    order &&= defs.every(c => edgesOf(K, 'learn').filter(e => e.from === c && at.has(e.to)).every(e => at.get(e.to) < at.get(c)));
    const curated = (r.relations || []).filter(x => x.type === 'uses_theorem').map(x => x.to);
    if (r.type === 'concept' && curated.length) cur &&= st.theorem.every(x => curated.includes(x.id));
    const probs = [...st.example, ...st.exercise];
    unratedOk &&= probs.every(x => (x.level === null) === (x.problem === 'AN-01-014') && x.unrated === (x.level === null)) && ['example', 'exercise'].every(k => { const L = st[k]; const i = L.findIndex(x => x.unrated); return i < 0 || L.slice(i).every(x => x.unrated); });
    genOk &&= probs.every(x => x.usage !== 'generalizes');
    deeperOk &&= st.proof.every(x => x.deeper === prerequisitesOf(K, x.id, 'proof').filter(y => K.byId.get(y).type === 'theorem').length && (x.proofOf || (x.direct && x.for.every(t => proofRequires(K.byId.get(t)).includes(x.id)))));
    maxProof = Math.max(maxProof, st.proof.length);
  }
  ok(missing === F8['V8-19'].after.missingTotal, `V8-19：学習経路で、定理の命題・証明を読むのに要る定義が欠けていない（欠け ${missing}。修正前は ${F8['V8-19'].before.missingTotal}）`);
  ok(order, '定義の習得は前提が先の順（学ぶ順の辺がすべて前向き）');
  ok(cur, '概念から中心の定理（uses_theorem）を結んでいれば、定理の理解はその中だけ');
  ok(unratedOk, 'V8-20：難易度の無い問題は数を作らず（level: null）、最後に置く');
  ok(genOk, '一般化を扱う問題は、例題・演習問題に入れない（発展へ）');
  ok(deeperOk && maxProof <= 20, `V8-21：証明の理解は直接の依存だけで、さかのぼった数を添える（最大 ${maxProof} 件）`);
  { let okInd = true;
    const depE = [...edgesOf(K, 'math'), ...edgesOf(K, 'proof')];
    for (const r of K.all) { const P = learningPath(K, r.id), seeds = [r.id, ...P.stages[2].items.map(x => x.id)], dep = new Set(), st = [...seeds];
      while (st.length) { const x = st.pop(); for (const e of depE) if (e.from === x && !dep.has(e.to)) { dep.add(e.to); st.push(e.to); } }
      okInd &&= P.stages[1].items.every(x => x.basis === 'recommended' ? !dep.has(x.id) : x.basis === 'indirect' ? dep.has(x.id) : true); }
    ok(okInd, 'V8-33：「推奨」は依存の辺では届かない項目だけ、「間接に必要」は証明・数学的依存をさかのぼって届く項目'); }
  ok(learningPath(K, 'c.la.eigenvalue').stages[6].items.some(x => x.basis === 'application' && x.id === 't.de.linear-system-eigen' && x.extra.includes('c.an.exponential')), '他の分野の応用の定理は、追加で要る定義を添えて発展へ（固有値 → 線形連立方程式：指数関数）');
  // 監査の記録
  ok(FND.schema === 'euclea.verify/1' && new Set(FND.findings.map(f => f.id)).size === FND.findings.length, '監査の記録：形式と ID');
  ok(FND.findings.every(f => ['proof-gap', 'hypothesis', 'omission', 'unregistered', 'reference', 'link', 'path', 'check', 'record'].includes(f.category) && ['fixed', 'open', 'wontfix', 'noissue'].includes(f.status) && ['major', 'minor'].includes(f.severity) && f.summary && f.fix !== undefined), '監査の記録：分類・状態・重さ');
  ok(FND.findings.filter(f => /^[ct]\.[a-z]{2}\./.test(f.target)).every(f => K.byId.has(f.target)), '監査の記録：対象の項目がある');
  ok(FND.findings.filter(f => f.status === 'fixed').every(f => f.test), '監査の記録：修正したものには、確かめるテストを書いた');
  ok(FND.findings.every(f => !('reviewed' in f) || f.reviewed === false) && /人による確認はまだ/.test(FND.note), '監査の記録：AI による監査で、人の確認はまだ');
  ok(K.all.every(x => x.provenance.author === 'ai' && humanState(x)), '項目はすべて AI 作成。確認済みは人の確認の記録があるものだけ');
}

// ---------------------------------------------------------------- 6e. Phase 9：再検証・結論の部分と段の対応・問題との関係の使われ方・証明の表示
{
  const fx = (d) => ({ schema: KB_SCHEMA, concepts: J(`${d}/concepts.json`).records, theorems: J(`${d}/theorems.json`).records, links: J(`${d}/problem-links.json`).links });
  const p8 = fx('tests/fixtures/kb-v2-phase8'), r8 = validateKB(p8, ctx), K8 = indexKB(p8);
  const FND = J('content/knowledge/verification-findings.json'), F = Object.fromEntries(FND.findings.map(f => [f.id, f]));
  const F8 = J('tests/fixtures/kb-v2-phase8/verification-findings.json');
  // 互換：Phase 8 のデータもそのまま読める。新しい検査の警告はピカールの 2 定理（結論の部分はあるが shows がない）の 4 件だけ
  ok(r8.ok && K8.all.every(x => K.byId.has(x.id)), `Phase 8 のデータもそのまま検査を通り、項目の ID はすべて残る ${r8.errors.slice(0, 2).join(' / ')}`);
  const sh8 = r8.warnings.filter(w => /を示す段（shows）/.test(w));
  const us8 = r8.warnings.filter(w => /根拠の場所が問題文だけ|根拠の場所に解答を含む/.test(w));
  ok(sh8.length === 4 && sh8.every(w => /picard-lindelof/.test(w)), `Phase 8 のデータ：結論の部分を示す段の警告はピカールの 4 件（${sh8.length}）`);
  ok(us8.length === 4 && r8.warnings.length === sh8.length + us8.length, `Phase 8 のデータ：「解答で使う」なのに根拠が問題文だけの関係 4 件を警告（V9-12）。警告はこの 2 種類だけ（${r8.warnings.length}）`);
  // V9-04：結論の部分と shows の検査は、命題の一部が証明されていないことを見つけられる
  const lh = K.byId.get('t.an.lhopital');
  ok(lh.conclusionParts.map(c => c.id).join() === 'C1,C2,C3' && ['S3:C1', 'S4:C2', 'S5:C3'].every(x => { const [sid, c] = x.split(':'); return lh.proof.steps.find(y => y.id === sid).shows.includes(c); }), 'V9-01：ロピタル（有限の点）の結論は C1（0/0 型）・C2（∞ 型）・C3（左側・両側）で、S3・S4・S5 が示す');
  { const mut = JSON.parse(JSON.stringify(lh)); delete mut.proof.steps.find(y => y.id === 'S5').shows;
    const R = proofReport(mut, K); ok(R.conclusion.status === 'warn' && R.conclusion.msgs.some(m => /C3 を示す段/.test(m)), 'V9-04：C3 を示す段の記録を外すと「結論の部分 C3 を示す段がありません」と警告'); }
  { const mut = JSON.parse(JSON.stringify(lh)); mut.proof.steps.find(y => y.id === 'S4').shows = ['C9'];
    const R = proofReport(mut, K); ok(R.conclusion.status === 'warn' && R.conclusion.msgs.some(m => /shows「C9」/.test(m)), 'V9-04：ない結論の部分を指す shows は警告'); }
  const shownAll = (t) => (t.conclusionParts || []).every(c => t.proof.steps.some(y => (y.shows || []).includes(c.id)));
  ok(K.theorems.filter(t => (t.conclusionParts || []).length).every(shownAll) && v.warnings.filter(w => /を示す段（shows）/.test(w)).length === 0, '結論の部分を分けた定理は、すべての部分を示す段がある');
  ok(['t.an.lhopital', 't.an.lhopital-infinity', 't.an.ftc', 't.an.integral-properties', 't.an.leibniz-integral-rule', 't.de.picard-lindelof', 't.de.picard-lindelof-vector'].every(id => (K.byId.get(id).conclusionParts || []).length >= 2), '再検証した定理とピカールの 2 定理は、結論の部分を分けた');
  // V9-05：文の形からの候補。Phase 8 のデータでは再検証した定理も候補に入り、今は入らない
  const mp8 = multiPartCandidates(K8).map(x => x.id), mp = multiPartCandidates(K).map(x => x.id);
  // Phase 9 の終わり（tests/fixtures/kb-v2-phase9）の状態で確かめる。Phase 10 で残りを分け、V9-05 を閉じた（6f）
  { const K9e = indexKB({ schema: KB_SCHEMA, concepts: J('tests/fixtures/kb-v2-phase9/concepts.json').records, theorems: J('tests/fixtures/kb-v2-phase9/theorems.json').records, links: J('tests/fixtures/kb-v2-phase9/problem-links.json').links });
    const mp9 = multiPartCandidates(K9e).map(x => x.id), F9e = Object.fromEntries(J('tests/fixtures/kb-v2-phase9/verification-findings.json').findings.map(f => [f.id, f]));
    ok(['t.an.lhopital', 't.an.lhopital-infinity', 't.an.ftc', 't.an.integral-properties'].every(id => mp8.includes(id) && !mp9.includes(id)) && mp9.length > 0 && F9e['V9-05'].status === 'open', `命題が複数の部分からなる定理の候補：Phase 8 で ${mp8.length} → Phase 9 の終わりで ${mp9.length}（残りは未対応、V9-05）`); }
  ok(multiPartCandidates({ theorems: [{ id: 't.x', statement: '$\\特に x$ のとき' }] }).length === 0, '候補の検出は数式の中の「特に」を数えない');
  // V9-07：積分記号下の微分
  const lb = K.byId.get('t.an.leibniz-integral-rule');
  ok(lb && proofSummary(proofReport(lb, K)).fail === 0 && proofSummary(proofReport(lb, K)).warn === 0, 'V9-07：積分記号下の微分を登録し、構造検査はすべて合格（推論の正しさとは別）');
  ok(lb.hypotheses.length === 3 && lb.conclusionParts.length === 2 && lb.proof.lemmas[0].uses.includes('t.an.bolzano-weierstrass') && proofRequires(lb).includes('t.an.mvt') && !proofRequires(lb).includes('t.an.heine-cantor'), 'V9-07：固定区間 C1・可変区間 C2、一様連続性は局所補題 L1（ボルツァーノ＝ワイエルシュトラス。閉区間のハイネ＝カントールは使わない）');
  ok(lb.failures.some(f => (f.violates || []).includes('H2')) && lb.failures.some(f => f.kind === 'misconception' && /端の項/.test(f.text)), 'V9-07：偏導関数が連続でない例と、端の項を忘れる誤り');
  const l41 = K.links.find(l => l.problem === 'AN-MVA-041' && l.target === lb.id);
  ok(l41 && l41.kind === 'theorem_application' && l41.usage === 'uses' && l41.evidenceIn === 'solution' && l41.status === 'draft', 'V9-07：AN-MVA-041 と結んだ（解答で使う・未確認）');
  ok(K.theorems.filter(t => proofRequires(t).includes(lb.id)).length === 0, 'V9-07：使う範囲は問題 AN-MVA-041 だけ（知識体系の証明では使わない）');
  // V9-12：使われ方と根拠の場所の食い違いがない。作ると誤り
  ok(K.links.every(l => !(l.usage === 'uses' && l.evidenceIn === 'statement') && !(l.usage === 'states' && l.evidenceIn !== 'statement')), 'V9-12：「解答で使う」なのに根拠が問題文だけ・「問題文に出てくる」なのに解答を含む関係はない');
  { const bad = JSON.parse(JSON.stringify(kb)); bad.links.find(l => l.usage === 'uses').evidenceIn = 'statement';
    ok(validateKB(bad, ctx).warnings.some(e => /根拠の場所が問題文だけ/.test(e)), 'V9-12：食い違いを作ると検査の警告（今のデータは警告 0 をテストで求める）'); }
  ok(K.links.filter(l => l.usage === 'states').length === 6 && /確かめていない/.test(LINK_USAGE.states), 'V9-12：「問題文に出てくる」は 6 件で、解答で使うことは確かめていないと表示する');
  ok(K.links.length === K8.links.length + 1, `問題との関係：Phase 8 の ${K8.links.length} 件 + AN-MVA-041 → 積分記号下の微分`);
  // 学習経路：間接に必要な定義には、依存の辺に沿った経路を添える
  { const E = new Set([...edgesOf(K, 'math'), ...edgesOf(K, 'proof')].map(e => `${e.from}>${e.to}`)); let n = 0, good = true;
    for (const r of K.all) { const P = learningPath(K, r.id), seeds = [r.id, ...P.stages[2].items.map(x => x.id)];
      for (const x of P.stages[1].items.filter(x => x.basis === 'indirect')) { n++; const ch = [...(x.via || []), x.id]; good &&= x.via.length >= 1 && seeds.includes(x.via[0]) && ch.every((c, i) => !i || E.has(`${ch[i - 1]}>${c}`)); } }
    ok(n > 0 && good, `学習経路：間接に必要な定義（延べ ${n}）には、目標・中心の定理から依存の辺に沿った経路がある`); }
  // 監査の記録：Phase 8 の終わりの状態は history から戻せて、保存した Phase 8 の記録と一致する
  const statusAt8 = (f) => { const h = (f.history || []).filter(x => x.phase > 8).sort((a, b) => a.phase - b.phase)[0]; return h ? h.from : f.status; };
  ok(F8.findings.every(f => F[f.id] && statusAt8(F[f.id]) === f.status), 'Phase 8 の記録の状態は、history から戻すと保存した Phase 8 の記録と一致する');
  ok(FND.findings.filter(f => f.history).every(f => f.history.every(h => h.phase >= 9 && h.from && h.to && h.reason) && f.history.at(-1).to === f.status), 'history の形（Phase・変更前・変更後・理由。最後の変更後が今の状態）');
  ok(F['V8-29'].status === 'fixed' && F['V8-31'].status === 'noissue' && F8.findings.find(f => f.id === 'V8-29').status === 'open', 'V8-29 は Phase 9 で修正、V8-31 は「問題なし」に分けた');
  const cnt8 = (st) => F8.findings.filter(f => f.status === st).length;
  ok(cnt8('fixed') === 29 && cnt8('wontfix') === 3 && cnt8('open') === 1 && F8.findings.filter(f => f.severity === 'major').length === 8, 'Phase 8 の終わりの記録は 修正 29・修正しない 3・未解決 1、重いもの 8（Phase 8 の完了報告の「28・4・1」と文書の「9 件」は誤り：V9-10）');
  { const doc8 = fs.readFileSync(path.join(root, 'docs/audit/phase8-mathematical-verification.md'), 'utf8');
    ok(/重いもの（重）は次の <!--n:v8@8\.major-->8<!--\/n--> 件/.test(doc8) && /<!--ids:v8@8\.major-->/.test(doc8) && /<!--ids:v8@8\.notfixed-->/.test(doc8), 'Phase 8 の文書の件数・ID の一覧は目印で囲み、tools/kb_audit.mjs が監査の記録と照合する'); }
  ok(FND.findings.filter(f => f.id.startsWith('V9-')).every(f => f.status !== 'fixed' || f.test), 'Phase 9 の記録：修正したものには確かめるテスト');
  // 証明の表示：仮定を使う段・結論の部分を示す段・段の「示す」「この段を使う」・補助命題を使う段・直接と間接の定理
  { const h = recordPageHTML(K, 't.an.lhopital', {});
    ok(['C1', 'C2', 'C3'].every(c => new RegExp(`id="kb-${c}"[\\s\\S]*?示す段：<button[^>]*data-jump="kb-S`).test(h)) && /class="kb-shows">示す：/.test(h) && /この段を使う/.test(h), '講義：結論の部分ごとに示す段、段ごとに示す部分と、この段を使う後の段');
    ok(/id="kb-H2"[\s\S]*?使う段：/.test(h) && /id="kb-L1"[\s\S]*?使う段：/.test(h), '講義：仮定・補助命題を使う段');
    ok(/記号・用語（命題を読むのに使う定義）/.test(h) && /<span class="kb-bgk">前の段<\/span>/.test(h) && /<span class="kb-bgk">定義・定理<\/span>/.test(h), '講義：命題を読むのに使う定義、段の根拠の種類分け');
    const hl = recordPageHTML(K, 't.an.leibniz-integral-rule', {});
    ok(/証明で直接使う定理・補題（\d+）/.test(hl) && /さかのぼって使う定理・補題（間接、\d+）/.test(hl), '講義：証明で直接使う定理と、さかのぼって使う定理（間接、折りたたみ）を分ける'); }
  { const h = recordPageHTML(K, 't.an.mvt', { problemTitle: () => '' });
    ok(/data-usage="uses"/.test(h) && /data-usage="illustrates"/.test(h) && !/data-usage="uses"[\s\S]*?kb-lu uses/.test(h.replace(/kb-uh"><span class="kb-lu uses/g, '')), '講義の関連問題：使われ方ごとに分ける（解答で使う・例/反例）');
    const hp = problemKBHTML(K, 'AN-CAL-2183');
    ok(/data-usage="states"/.test(hp) && /<span class="kb-cu">問題文<\/span>/.test(hp) && /「問題文」は問題文に出てくる（解答の本文で使うことは確かめていない）/.test(hp), '問題の画面：問題文に出てくるだけの関係には印と説明'); }
  ok(K.all.every(x => x.provenance.author === 'ai' && humanState(x)) && K.links.every(l => l.status === 'draft' && !l.reviewer) && FND.findings.every(f => !f.reviewed), 'Phase 9 の後も、項目・関係・監査の記録は AI 作成。項目の確認済みは人の確認の記録があるものだけ、関係・監査は未確認');
}

// ---------------------------------------------------------------- 6f. Phase 10：独立検証（docs/audit/phase10a-independent-verification.md）に基づく修正
{
  const fx = (d) => ({ schema: KB_SCHEMA, concepts: J(`${d}/concepts.json`).records, theorems: J(`${d}/theorems.json`).records, links: J(`${d}/problem-links.json`).links });
  const p9 = fx('tests/fixtures/kb-v2-phase9'), r9 = validateKB(p9, ctx), K9 = indexKB(p9);
  const FND = J('content/knowledge/verification-findings.json'), F = Object.fromEntries(FND.findings.map(f => [f.id, f]));
  const T = (id) => K.byId.get(id), S = (id, sid) => T(id).proof.steps.find(x => x.id === sid);
  ok(r9.ok && r9.warnings.length === 0 && K9.all.every(x => K.byId.has(x.id)), `Phase 9 のデータもそのまま検査を通り、項目の ID はすべて残る ${r9.errors.slice(0, 2).join(' / ')}`);
  // ---- D-3（V10-01）：商の極限
  const ll = T('t.an.limit-laws');
  ok(/\(v\)/.test(ll.statement) && ll.hypotheses.some(h => h.id === 'H3' && /\\beta\\ne0/.test(h.text)), 'V10-01：極限の基本性質に (v) 商と仮定 H3（β≠0）');
  { const q = S('t.an.limit-laws', 'S5');
    ok(q && /\\frac\{\|\\beta\|\}2/.test(q.text) && /b_n\\ne0/.test(q.text) && /\\frac\{2\|b_n-\\beta\|\}\{\|\\beta\|\^2\}/.test(q.text) && q.hypotheses.includes('H3') && q.from.includes('S3') && q.uses.includes('t.an.triangle-inequality'),
      'V10-01：商の段は |b_n−β|<|β|/2 の範囲で分母が 0 でないこと、逆数の差の評価 2|b_n−β|/|β|²、積（S3）への帰着を書く'); }
  ok(ll.failures.some(f => (f.violates || []).includes('H3')), 'V10-01：分母の極限が 0 の例（violates H3）');
  ok(S('t.an.lhopital', 'S3').uses.includes('t.an.limit-laws') && T('t.an.derivative-rules').proof.steps.find(x => x.id === 'S3').uses.includes('t.an.limit-laws'), 'V10-01：ロピタル S3・微分の基本公式 S3 は、商の性質を含む極限の基本性質を根拠にする');
  ok(proofSummary(proofReport(ll, K)).fail === 0 && proofSummary(proofReport(ll, K)).warn === 0, 'V10-01：極限の基本性質の構造検査（推論の正しさとは別）');
  // ---- D-4（V10-02）：極限の定義
  const fl = K.byId.get('c.an.function-limit'), il = K.byId.get('c.an.infinite-limit');
  ok(/\(1\)（両側の極限）/.test(fl.definition) && /\(2\)（片側極限）/.test(fl.definition) && /a<x<a\+\\delta/.test(fl.definition), 'V10-02：関数の極限の定義に、両側と片側（範囲 a<x<a+δ）を分けて書く');
  ok(il && ['(1)（有限の点で', '(2)（$x\\to+\\infty$', '(3)（$x\\to-\\infty$', '(4)（$|g(x)|\\to\\infty$'].every(x => il.definition.includes(x)), 'V10-02：無限大への発散と無限遠での極限を 4 つの場合に分けて定義');
  ok(/f\(x\)>M/.test(il.definition) && /f\(x\)<M/.test(il.definition) && /x>K/.test(il.definition) && /x<K/.test(il.definition) && /逆は成り立たない/.test(il.definition), 'V10-02：+∞・−∞・x→+∞・x→−∞ の量化と、|g|→∞ は ±∞ を導かないこと');
  ok(il.nonExamples.some(e => /\\frac1x/.test(e.text) && /\|g\(x\)\|\\to\\infty/.test(e.text)), 'V10-02：1/x は x→0 で |g|→∞ だが ±∞ でない例');
  ok(['t.an.lhopital', 't.an.lhopital-infinity', 't.an.limit-laws'].every(id => T(id).statement_uses.includes('c.an.infinite-limit')), 'V10-02：ロピタルの 2 定理と極限の基本性質の命題は、広い意味の極限の定義を使う');
  ok(il.relations.some(r => r.type === 'extends' && r.to === 'c.an.function-limit') && !prerequisitesOf(K, 'c.an.function-limit', 'learn').includes('c.an.infinite-limit'), 'V10-02：新しい概念は関数の極限を発展させたもので、循環しない');
  ok(il.provenance.author === 'ai' && il.review.status === 'draft', 'V10-02：新しい概念は AI 作成・未確認');
  // ---- D-1（V10-03）：ライプニッツ S3
  { const s3 = S('t.an.leibniz-integral-rule', 'S3');
    ok(/\\eta>0/.test(s3.text) && /h_0>0/.test(s3.text) && /\\min\(\\eta,h_0\)/.test(s3.text) && /\(x\+h,t\)\\in R/.test(s3.text) && /一様連続性 L1 は使わない/.test(s3.text),
      'V10-03：S3 は点 (x,u) での連続性の η、b の連続性による |k|<η（h_0）、|h|<min(η,h_0)、(x+h,t)∈R を書き、L1（一様連続性）を使わないと明記');
    ok(!(s3.lemmas || []).includes('L1') && s3.uses.includes('t.an.differentiable-continuous') && s3.hypotheses.includes('H1') && s3.hypotheses.includes('H3'), 'V10-03：S3 は L1 を使わず、微分可能なら連続（b の連続性）・H1・H3 を根拠にする');
    const p9s3 = K9.byId.get('t.an.leibniz-integral-rule').proof.steps.find(x => x.id === 'S3');
    ok(JSON.stringify([s3.uses, s3.from, s3.hypotheses, s3.tex]) === JSON.stringify([p9s3.uses, p9s3.from, p9s3.hypotheses, p9s3.tex]), 'V10-03：S3 の根拠・つながり・式は Phase 9 と同じ（説明だけを補った）'); }
  // ---- D-2（V10-04）：H2 だけを破る例
  { const lb = T('t.an.leibniz-integral-rule'), lb9 = K9.byId.get('t.an.leibniz-integral-rule');
    const h2 = lb.failures.filter(f => JSON.stringify(f.violates) === '["H2"]');
    ok(h2.length === 1 && /\\operatorname\{sgn\}x/.test(h2[0].text) && /\\frac x\{30\}/.test(h2[0].text) && /\\frac1\{32\\sqrt x\}/.test(h2[0].text), 'V10-04：偏導関数の連続性だけを破る例（F(x)=x/30、∂f/∂x は t=(3/2)√x で 1/(32√x)）');
    ok(lb9.failures.every(f => lb.failures.some(g => g.text === f.text)), 'V10-04：既存の例は残す'); }
  // ---- D-5（V10-05）：極限の変数変換を局所補題にし、連鎖律と分ける
  { const lh = T('t.an.lhopital'), li = T('t.an.lhopital-infinity');
    const L2 = lh.proof.lemmas.find(l => l.id === 'L2'), I1 = li.proof.lemmas.find(l => l.id === 'L1'), I2 = li.proof.lemmas.find(l => l.id === 'L2');
    ok(L2 && /\\lim_\{u\\to a-0\}H\(u\)=L\\iff\\lim_\{x\\to-a\+0\}H\(-x\)=L/.test(L2.statement) && /\(-a,-c\)/.test(L2.statement) && /全単射/.test(L2.justification), 'V10-05：有限の点の版 L2（x↦−x、片側極限の同値。定義域と区間の対応）');
    ok(I1 && /\\lim_\{x\\to\+\\infty\}H\(x\)=L\\iff\\lim_\{t\\to0\+0\}H\\!\\left\(\\frac1t\\right\)=L/.test(I1.statement) && /\(0,\\frac1c\)/.test(I1.statement) && /\(⇒\)/.test(I1.justification) && /\(⇐\)/.test(I1.justification), 'V10-05：無限遠の版 L1（x=1/t、両向きを定義から）');
    ok(I2 && /\\lim_\{x\\to-\\infty\}H\(x\)=L\\iff\\lim_\{x\\to\+\\infty\}H\(-x\)=L/.test(I2.statement), 'V10-05：無限遠の版 L2（x↦−x で −∞ を +∞ に）');
    ok([L2, I1, I2].every(l => !l.uses.includes('t.an.chain-rule') && /微分.*使わない/.test(l.justification)), 'V10-05：極限の変数変換の局所補題は連鎖律を使わない（連鎖律から導いたように書かない）');
    const s5 = S('t.an.lhopital', 'S5'), i5 = S('t.an.lhopital-infinity', 'S5'), i2 = S('t.an.lhopital-infinity', 'S2'), i4 = S('t.an.lhopital-infinity', 'S4');
    ok(s5.uses.includes('t.an.chain-rule') && s5.lemmas.includes('L2') && /【微分】/.test(s5.text) && /【極限】/.test(s5.text), 'V10-05：有限の点 S5 は【微分】連鎖律と【極限】L2 を分けて使う');
    ok(i5.uses.includes('t.an.chain-rule') && i5.lemmas.includes('L2') && i2.lemmas.includes('L1') && i4.lemmas.includes('L1') && /【微分】/.test(S('t.an.lhopital-infinity', 'S1').text), 'V10-05：無限遠の版は S1（微分）・S2/S4（L1）・S5（微分と L2）');
    ok([lh, li].every(t => proofSummary(proofReport(t, K)).fail === 0 && proofSummary(proofReport(t, K)).warn === 0), 'V10-05：ロピタルの 2 定理の構造検査（推論の正しさとは別）');
    ok(JSON.stringify(lh.conclusionParts) === JSON.stringify(K9.byId.get('t.an.lhopital').conclusionParts) && JSON.stringify(li.conclusionParts) === JSON.stringify(K9.byId.get('t.an.lhopital-infinity').conclusionParts) && lh.statement === K9.byId.get('t.an.lhopital').statement, 'V10-05：命題・結論の部分は Phase 9 と同じ'); }
  // ---- D-6（V10-06）
  ok(S('t.an.lhopital', 'S1').uses.includes('t.an.differentiable-continuous') && /\$\[x,y\]\$ で連続（微分可能なら連続）/.test(S('t.an.lhopital', 'S1').text), 'V10-06：S1 は [x,y] での連続性を「微分可能なら連続」から得て、根拠に挙げる');
  // ---- D-7（V10-07）：固有ベクトル解の定義域
  { const e = T('t.de.linear-system-eigen'), s3 = S('t.de.linear-system-eigen', 'S3');
    ok(e.hypotheses.some(h => h.id === 'H4' && /1 点でない区間 \$J\$/.test(h.text)) && /t_0\\in J/.test(s3.text) && /e\^\{-\\lambda_it_0\}/.test(s3.text) && /I\\subset\[t_0-a,t_0\+a\]/.test(s3.text) && s3.hypotheses.includes('H4'),
      'V10-07：後半は 1 点でない区間 J 上の解（H4）で、S3 は任意の t₀∈J で係数を e^{−λᵢt₀} 倍し、t₀ を含む有界閉区間ごとにピカールの一意性を使う');
    ok(s3.uses.includes('t.la.basis-extension') && s3.uses.includes('t.de.picard-lindelof-vector') && e.failures.some(f => (f.violates || []).includes('H4')), 'V10-07：n 個の一次独立なベクトルが基底になる根拠（基底の延長）と、H4 が破れる例'); }
  // ---- D-8（V10-08）：シュタイニッツ
  { const s5 = S('t.la.steinitz', 'S5');
    ok(s5 && /有限個のベクトルの組/.test(s5.text) && /m\+1/.test(s5.text) && /無限個/.test(s5.text) && s5.from.includes('S4') && S('t.la.steinitz', 'S4').shows.includes('C1') && s5.shows.includes('C2'), 'V10-08：基底の個数（S5）は、基底の定義が有限であることと、無限個の集まりの m+1 個に前半（S4）を使うことを書く'); }
  // ---- D-9（V10-09）：関数の極限の段
  { const s6 = S('t.an.limit-laws', 'S6');
    ok(/\\delta=\\min\(\\delta_1,\\delta_2\)/.test(s6.text) && /K=\\max\(K_1,K_2\)/.test(s6.text) && /近づく先の近く（.*）で有界/.test(s6.text) && /\(d\)（商/.test(s6.text), 'V10-09：関数の極限の段は、δ の最小・K の最大、有界性が「近づく先の近く」になる理由（10-D の N5 で「a の近く」から書き替え）、大小、商を書く');
    ok(['S1', 'S2', 'S3', 'S4', 'S5'].every(x => s6.from.includes(x)) && !s6.uses.includes('t.an.limit-laws'), 'V10-09：from に S2（有界性）・S5（商）。同じ定理を uses には入れない（自分への辺になる）'); }
  // ---- D-10（V10-11）：9 定理の結論の部分と shows（Phase 10-A の A 表）
  { const MAP = {
      't.de.linear-system-eigen': 'C1<S1 C2<S3', 't.an.limit-laws': 'C1<S1 C2<S3 C3<S4 C4<S2 C5<S5 C6<S6', 't.la.basis-extension': 'C1<S2 C2<S2', 't.la.rank-nullity': 'C1<S4 C2<S5',
      't.la.sign-multiplicative': 'C1<S1/S2 C2<S3 C3<S4', 't.la.det-basic-properties': 'C1<S2 C2<S3 C3<S4 C4<S1 C5<S5', 't.la.cofactor-expansion': 'C1<S2 C2<S3 C3<S4',
      't.la.steinitz': 'C1<S4 C2<S5', 't.an.exp-properties': 'C1<S1/S2 C2<S3 C3<S4/S5 C4<S6' };
    const got = (t) => t.conclusionParts.map(c => `${c.id}<${t.proof.steps.filter(x => (x.shows || []).includes(c.id)).map(x => x.id).join('/')}`).join(' ');
    for (const [id, want] of Object.entries(MAP)) ok(got(T(id)) === want && T(id).conclusionParts.every(c => c.text && c.text.length > 8), `V10-11：${id} の結論の部分と示す段（${want}）`);
    ok(multiPartCandidates(K).length === 0 && multiPartCandidates(K9).length === 9 && F['V9-05'].status === 'fixed' && F['V9-05'].history.some(h => h.phase === 10 && h.from === 'open'), 'V10-11：命題が複数の部分からなりそうなのに分けていない定理の候補 9 → 0、V9-05 を修正に（history つき）'); }
  // ---- D-11（V10-10）
  { const f = T('t.an.lhopital-infinity').failures.find(x => JSON.stringify(x.violates) === '["H3"]');
    ok(f && !/誤りはない/.test(f.text) && /0\$ にも、絶対値が \$\\infty\$ にもならない/.test(f.text) && /\\frac01=0/.test(f.text), 'V10-10：無限遠のロピタルの H3 が破れる例の文'); }
  // ---- 監査の記録
  { const statusAt = (f, ph) => { const h = (f.history || []).filter(x => x.phase > ph).sort((a, b) => a.phase - b.phase)[0]; return h ? h.from : f.status; };
    const F9 = J('tests/fixtures/kb-v2-phase9/verification-findings.json');
    ok(F9.findings.every(f => F[f.id] && statusAt(F[f.id], 9) === f.status), 'Phase 9 の記録の状態は、history から戻すと保存した Phase 9 の記録と一致する');
    const v10 = FND.findings.filter(f => f.id.startsWith('V10-') && +f.id.split('-')[1] <= 12);   // Phase 10-B の記録（10-D の V10-13〜 は 6g）
    ok(v10.length === 12 && v10.every(f => f.status !== 'fixed' || f.test) && v10.every(f => !f.reviewed), `Phase 10 の記録（${v10.length} 件）：修正したものには確かめるテスト、人の確認はまだ`);
    ok(FND.findings.every(f => (f.history || []).every(h => [9, 10].includes(h.phase) && h.from && h.to && h.reason)), 'history の形（Phase・変更前・変更後・理由）'); }
}

// ---------------------------------------------------------------- 6g. Phase 10-D：Phase 10-C の監査（docs/audit/phase10c-audit.md）の指摘 N1〜N7
{
  const fx = (d) => ({ schema: KB_SCHEMA, concepts: J(`${d}/concepts.json`).records, theorems: J(`${d}/theorems.json`).records, links: J(`${d}/problem-links.json`).links });
  const p10 = fx('tests/fixtures/kb-v2-phase10'), r10 = validateKB(p10, ctx), K10 = indexKB(p10);
  const FND = J('content/knowledge/verification-findings.json'), F = Object.fromEntries(FND.findings.map(f => [f.id, f]));
  const T = (id) => K.byId.get(id), S = (id, sid) => T(id).proof.steps.find(x => x.id === sid), S10 = (id, sid) => K10.byId.get(id).proof.steps.find(x => x.id === sid);
  ok(r10.ok && r10.warnings.length === 0 && K10.all.every(x => K.byId.has(x.id)) && K10.all.length === K.all.length, 'Phase 10-B（3ef9154）のデータもそのまま検査を通り、項目は増減しない');
  // 変えないもの：D-2 の例・D-4 の定義の本文・D-5 の局所補題
  // Phase 4（2027-01-02）で、証明の練習の選択肢にするため例・反例に id を付けた（tools/gen_proofs.mjs）。本文・破る仮定・種類は変えていないことを、id を除いて比べる
  const noId = (xs) => JSON.stringify((xs || []).map(({ id, ...x }) => x));
  ok(noId(T('t.an.leibniz-integral-rule').failures) === noId(K10.byId.get('t.an.leibniz-integral-rule').failures) && T('t.an.leibniz-integral-rule').failures.every(f => /^x\.an\.leibniz-integral-rule\.f\d+$/.test(f.id)), 'D-2 の例（ライプニッツの failures）は変えない（足したのは選択肢のための id だけ）');
  ok(['c.an.function-limit', 'c.an.infinite-limit'].every(id => T(id).definition === K10.byId.get(id).definition && T(id).explanation === K10.byId.get(id).explanation), 'D-4 の極限の定義の本文は変えない');
  ok(['t.an.lhopital', 't.an.lhopital-infinity'].every(id => JSON.stringify(T(id).proof.lemmas) === JSON.stringify(K10.byId.get(id).proof.lemmas)), 'D-5 の局所補題（ロピタルの 2 定理）は変えない');
  // ---- N1（V10-13）
  { const c = T('c.an.continuity'), c10 = K10.byId.get('c.an.continuity'), first = (d) => d.split('。')[0];
    ok(first(c.definition) === first(c10.definition) && /\(a\)/.test(c.definition) && /\(b\)/.test(c.definition) && /\(c\) 一般に、\$a\$ が \$D\$ の集積点/.test(c.definition) && /孤立点/.test(c.definition) && !/\$a\$ が定義域の集積点なら、これは/.test(c.definition),
      'N1：連続性の定義の文は変えず、極限との関係を (a) 両側・(b) 端点のような点（片側）・(c) 一般の集積点（定義域の点だけで近づく）に分け、孤立点を書く'); }
  // 10-D の追加修正（V10-22）：孤立点では連続だが極限は考えない
  { const c = T('c.an.continuity');
    ok(/孤立点では極限を考えない/.test(c.definition) && /集積点であることを前提とする/.test(c.definition) && /「極限が \$f\(a\)\$ に等しい」という言い換えは使えない/.test(c.definition) && /\(a\)/.test(c.definition) && /\(c\) 一般に/.test(c.definition),
      'V10-22：孤立点では連続だが、極限は集積点を前提とするので考えない（(a)〜(c) は残す）'); }
  // ---- N2（V10-14）
  { const d = T('c.an.indeterminate-form');
    ok(d.relations.some(r => r.type === 'defines' && r.to === 'c.an.infinite-limit') && d.definition === K10.byId.get('c.an.indeterminate-form').definition, 'N2：不定形 → 無限大の極限（defines）。定義の本文は変えない');
    ok(['math', 'learn'].every(v => edgesOf(K, v).some(e => e.from === 'c.an.indeterminate-form' && e.to === 'c.an.infinite-limit')) && Object.values(auditKB(K).cycles).flat().length === 0, 'N2：数学的依存・学ぶ順の両方のグラフに辺があり、循環しない'); }
  // ---- N3（V10-15）
  { const s5 = S('t.an.limit-laws', 'S5');
    ok(s5.from.join() === 'S1,S3' && /定数倍の性質（S1）/.test(s5.text) && !s5.uses.includes('t.an.limit-laws'), 'N3：S5 は S1（定数倍）を使うことを本文に書き、from に S1。同じ定理は uses に入れない'); }
  // ---- N5（V10-16）
  { const ll = T('t.an.limit-laws'), all = [ll.statement, ll.conclusion, ...ll.hypotheses.map(h => h.text), ...ll.conclusionParts.map(c => c.text), S('t.an.limit-laws', 'S6').text].join('\n');
    ok(!/\$a\$ の近くで有界/.test(all) && !/\$a\$ の近くで \$g\\ne0\$/.test(all) && /x\\to\+\\infty\$ なら \$x\$ が十分大きい範囲/.test(ll.statement) && /x\\to-\\infty\$ なら \$x\$ が十分小さい範囲/.test(ll.statement) && /近づく先の近く/.test(S('t.an.limit-laws', 'S6').text),
      'N5：「a の近くで有界」を「近づく先の近く」（x→a・片側・x→+∞・x→−∞ の範囲）に替えた（命題・仮定・結論・証明で同じ範囲）');
    ok(S('t.an.limit-laws', 'S6').from.join() === S10('t.an.limit-laws', 'S6').from.join() && ll.conclusionParts.length === 6, 'N5：段のつながりと結論の部分は変えない'); }
  // ---- N4（V10-17）
  { const s4 = S('t.an.lhopital', 'S4'), s4o = S10('t.an.lhopital', 'S4');
    ok(/\$y\$ は固定したまま/.test(s4.text) && /任意の \$K>0\$ に \$\\eta>0\$/.test(s4.text) && /\\left\|\\frac1\{g\(x\)\}\\right\|<\\frac1K/.test(s4.text) && /\\left\|\\frac\{g\(y\)\}\{g\(x\)\}\\right\|<\\frac\{\|g\(y\)\|\}K/.test(s4.text) && /\\left\|\\frac\{f\(y\)\}\{g\(x\)\}\\right\|<\\frac\{\|f\(y\)\|\}K/.test(s4.text),
      'N4：y を固定、|g(x)|→∞ の定義（任意の K に η）、1/g(x)・g(y)/g(x)・f(y)/g(x) の評価を分けて書く');
    ok(/K=\\max\\left\(1,\\ \|g\(y\)\|,\\ \\frac\{\|L\|\|g\(y\)\|\}\\varepsilon,\\ \\frac\{\|f\(y\)\|\}\\varepsilon\\right\)/.test(s4.text) && /a<x<\\min\(y,a\+\\eta\)/.test(s4.text) && /K=\\max\(1,\\ 2\|g\(y\)\|,\\ \|f\(y\)\|\)/.test(s4.note), 'N4：3 つの不等式を同時にみたす K と x の範囲、L=+∞ の補足の K');
    ok(s4.text.includes('(Q(x)-L)\\left(1-\\frac{g(y)}{g(x)}\\right)-L\\frac{g(y)}{g(x)}+\\frac{f(y)}{g(x)}') && /4\\varepsilon/.test(s4.text) && JSON.stringify([s4.uses, s4.from, s4.hypotheses, s4.lemmas, s4.shows]) === JSON.stringify([s4o.uses, s4o.from, s4o.hypotheses, s4o.lemmas, s4o.shows]),
      'N4：分解の式・4ε の評価・根拠・段のつながりは変えない'); }
  // ---- N6（V10-18）
  { const s5 = S('t.la.det-basic-properties', 'S5');
    ok(/列について/.test(s5.text) && /\{\}\^tB\$ は \$\{\}\^tA\$ の第 \$k\$ 行に第 \$l\$ 行の \$c\$ 倍を加えたもの/.test(s5.text) && /\\det B=\\det\{\}\^tB=\\det\{\}\^tA=\\det A/.test(s5.text) && s5.from.join() === 'S2,S3,S4' && s5.shows.join() === 'C5',
      'N6：(v) の列の場合を、転置で行の場合に直し (i)（S2）で戻す順で書く'); }
  // ---- N7（V10-19）
  { const s2 = S('t.de.linear-system-eigen', 'S2'), s3 = S('t.de.linear-system-eigen', 'S3'), s3o = S10('t.de.linear-system-eigen', 'S3');
    ok(/微分の線形性（和と定数倍）/.test(s2.text) && /行列の積の線形性/.test(s2.text) && ['t.an.derivative-rules', 'c.la.matrix'].every(x => s2.uses.includes(x)), 'N7：S2 は微分の線形性（derivative-rules）と行列の積の線形性（c.la.matrix）を分けて使う');
    ok(s3.uses.includes('t.an.differentiable-continuous') && /\$J\$ に属する端点 \$s\$ では、H4 の仮定は片側の微分可能性/.test(s3.text), 'N7：S3 は「微分可能なら連続」を根拠にし、J の端点（片側の微分、H4）の扱いを書く（10-D の追加修正で文言を書き替え）');
    // 10-D の追加修正（V10-20・V10-21）：端点の記号と、指数関数の微分の根拠
    ok(!s3.text.includes('x(t_0+h)') && s3.text.includes('x(s+h)-x(s)=h\\cdot\\frac{x(s+h)-x(s)}h\\to0\\cdot x\'(s)=0') && /\$s\+h\\in J\$ となる向きだけ/.test(s3.text) && /0\$ の近くで有界/.test(s3.text) && s3.uses.includes('t.an.limit-laws'),
      'V10-20：端点は初期時刻 t₀ と別の文字 s で書き、h を s+h∈J の向きに限り、差分商が x\'(s)（H4）に近づくので有界、積の極限で 0');
    ok(s2.text.includes("(e^{\\lambda_it})'=\\lambda_ie^{\\lambda_it}") && s2.text.includes('{{t:t.an.exp-properties}}の (iv)') && /微分の線形性（和と定数倍）/.test(s2.text) && /行列の積の線形性/.test(s2.text) && s2.uses.includes('t.an.exp-properties'),
      'V10-21：S2 は指数関数の微分（exp-properties の (iv)）を本文で根拠にし、2 つの線形性の説明は残す');
    ok(s3.text.includes('{{t:t.de.picard-lindelof-vector}}の一意性（その結論の C2。初期時刻 $t_0$、$a=\\max(t_0-\\alpha,\\beta-t_0)>0$、$b=B+1$、区間 $I\\subset[t_0-a,t_0+a]$）') && s3o.text.includes('{{t:t.de.picard-lindelof-vector}}の一意性（その結論の C2。初期時刻 $t_0$、$a=\\max(t_0-\\alpha,\\beta-t_0)>0$、$b=B+1$、区間 $I\\subset[t_0-a,t_0+a]$）'),
      'N7：ピカールの一意性の当てはめ（10-C で確かめた条件）は変えない'); }
  // ---- 全体：命題・結論の部分は変えていない（N5 の文言を除く）
  ok(K.theorems.filter(t => t.id !== 't.an.limit-laws').every(t => { const o = K10.byId.get(t.id); return t.statement === o.statement && JSON.stringify(t.conclusionParts || []) === JSON.stringify(o.conclusionParts || []) && JSON.stringify(t.hypotheses) === JSON.stringify(o.hypotheses); }),
    '極限の基本性質（N5 の文言）を除き、すべての定理の命題・仮定・結論の部分は 3ef9154 と同じ');
  ok(FND.findings.filter(f => /^V10-1[3-9]$/.test(f.id)).every(f => f.status === 'fixed' && f.test && /Phase 10-C の N\d/.test(f.detail) && !f.reviewed), 'Phase 10-D の記録：10-C の指摘に対応し、修正したものにはテスト、人の確認はまだ');
}

// ---------------------------------------------------------------- 7. 検算（厳密な計算と数値計算を分ける）
let nChecks = 0; const modes = {};
for (const r of K.all) for (const c of r.checks || []) {
  nChecks++;
  const x = runCheck(c, r.objects || {});
  ok(x.ok, `${r.id}：検算 ${c.id}（${c.claim}）[${x.mode}] ${x.detail}`);
  ok(c.mode === x.mode && CHECK_MODES[c.mode], `${r.id}：検算 ${c.id} に書いた種類（${c.mode}）が実際の検算（${x.mode}）と同じ`);
  modes[x.mode] = (modes[x.mode] || 0) + 1;
}
ok(nChecks >= 60 && modes.exact > 0 && modes.numeric > 0, `検算の数（${nChecks}：${JSON.stringify(modes)}）`);
{
  const rNum = K.all.find(r => (r.checks || []).some(c => c.mode === 'numeric') && [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])].some(x => x.check && r.checks.find(c => c.id === x.check).mode === 'numeric'));
  const rEx = K.all.find(r => [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])].some(x => x.check && r.checks.find(c => c.id === x.check).mode === 'exact'));
  ok(rNum && /✓検算（数値・証明ではない）/.test(recordPageHTML(K, rNum.id, {})), `数値の検算は「数値・証明ではない」と表示（${rNum && rNum.id}）`);
  ok(rEx && /✓検算（厳密）/.test(recordPageHTML(K, rEx.id, {})), `厳密な検算は「厳密」と表示（${rEx && rEx.id}）`);
}
ok(!runCheck({ type: 'determinant', matrix: '4 1; 2 3', expect: '11' }).ok && !runCheck({ type: 'diagonalizable', matrix: '2 1; 0 2', expect: true }).ok && !runCheck({ type: 'diagonalizable', matrix: '0 -1; 1 0', field: 'R', expect: true }).ok, '誤った主張は検算で見つかる（行列式・対角化）');
ok(runCheck({ type: 'diagonalizable', matrix: '0 -1; 1 0', expect: true }).ok, '回転は複素数の範囲では対角化できる');

// ---------------------------------------------------------------- 8. 問題との関係
{
  const pub = ctx.problemIds;
  ok(K.links.length >= 40 && K.links.every(l => l.basis === 'solution-read' && LINK_KINDS[l.kind] && l.evidence.length >= 10 && pub.has(l.problem)), `関係（${K.links.length}）はすべて解答を読んだ根拠つき・種類つき・公開中の問題`);
  const kinds = new Set(K.links.map(l => l.kind));
  ok(kinds.size >= 4, `関係の種類が複数（${[...kinds].join('・')}）`);
  // 題名の一致だけで付けていた Phase 4 の関係のうち、解答を読んで外したもの（設計 §5）
  for (const [p, t] of [['AN-01-012', 't.an.rolle'], ['AN-01-019', 't.sr.termwise-diff'], ['AL-01-003', 'c.la.linear-independence']])
    ok(!K.links.some(l => l.problem === p && K.resolve(l.target)?.id === K.resolve(t)?.id), `${p} → ${t}：題名だけの一致は確定させない`);
  ok(K.links.some(l => l.problem === 'AN-05-007' && l.target === 't.de.gronwall') && K.links.some(l => l.target === 't.an.weierstrass-m-test'), '新しい定理（グロンウォール・M 判定法）に解答を読んで見つけた問題');
  // 両方向の行き来
  const l = K.links[0];
  ok(linksFor(K, K.resolve(l.target).id).some(x => x.problem === l.problem) && linksForProblem(K, l.problem).some(x => x.target === l.target), '概念・定理 → 問題 と 問題 → 概念・定理 の両方向');
  const h = problemKBHTML(K, l.problem);
  ok(h.includes(`data-kb="${K.resolve(l.target).id}"`) && /人の確認はまだ/.test(h), '問題の画面の「関係する概念・定理」（AI による・未確認）');
  ok(problemKBHTML(K, 'AN-99-999') === '', '関係のない問題には何も出さない');
  const page = recordPageHTML(K, K.resolve(l.target).id, {});
  ok(page.includes(`href="#ids=${l.problem}"`) && page.includes(LINK_KINDS[l.kind]), '講義ページの「関連する問題」に問題へのリンクと種類');
  // 既存の問題データには手を付けない
  ok(!JSON.stringify(idx).includes('"c.an.') && !JSON.stringify(idx).includes('"t.an.'), 'data/index.json（問題のデータ）に知識体系の ID を書き足していない');
}

// ---------------------------------------------------------------- 9. リッチ解説との相互リンク
const richIds = new Set(rich.flatMap(({ doc }) => [...(doc.concepts || []), ...doc.blocks.flatMap(b => [...(b.concepts || []), ...(b.kb ? [b.kb] : [])])]));
ok([...richIds].every(id => K.resolve(id)), `リッチ解説の概念・定理 ID（${richIds.size} 個）はすべて知識体系で解決できる（旧 ID を含む）`);
ok(['c.an.lhopital', 'c.an.ratio-test', 'c.an.taylor', 'c.an.power-series', 'c.an.termwise-differentiation', 'c.an.second-derivative-test'].every(id => K.resolve(id) && K.former.has(id)), 'Phase 3 の旧 ID は former で今の ID に');
for (const { file, doc } of rich) {
  ok(validateRich(doc).ok, `${file}：知識体系なしでも検査を通る`);
  const vr = validateRich(doc, { kb: K });
  ok(vr.ok, `${file}：知識体系つきの検査も通る ${vr.errors.join(' / ')}`);
  const h = renderRich(doc, { kb: K });
  ok(/class="rx-kbrow"/.test(h) && !/\{\{(eq|thm|ck|fig|c|t):/.test(h), `${file}：使う概念・定理のチップがあり、参照がすべて置き換わる`);
  ok(doc.blocks.filter(b => b.kb).every(b => h.includes(`data-kb="${K.resolve(b.kb).id}"`)), `${file}：定理ブロックから知識体系へ`);
}
{
  const d = clone(rich[0].doc); d.blocks[0].text += ' {{c:c.la.nothing}}';
  ok(!validateRich(d, { kb: K }).ok, 'リッチ解説の中の存在しない概念 ID は検査で見つかる');
  const d2 = clone(rich[0].doc); d2.blocks[0].text += ' {{c:t.an.lhopital}}';
  ok(!validateRich(d2, { kb: K }).ok, '{{c:}} に定理の ID は書けない');
}
const use = richUsage(K, Object.fromEntries(rich.map(({ doc }) => [doc.problem, doc])));
ok((use.get('t.an.lhopital') || []).includes('AN-01-011') && (use.get('c.la.eigenvalue') || []).includes('AL-01-002') && (use.get('t.sr.ratio-test') || []).includes('AN-01-003'), '概念・定理 → それを使う詳しい解説（旧 ID からも）');
ok(recordPageHTML(K, 'c.la.eigenvalue', { richUsage: use }).includes('この概念を使う詳しい解説'), '概念のページに「使う詳しい解説」');
{
  const d = J('data/kb.json');
  ok(d.schema === KB_SCHEMA && d.dataVersion === idx.dataVersion, 'data/kb.json：schema と dataVersion');
  ok(JSON.stringify(d.concepts) === JSON.stringify(kb.concepts) && JSON.stringify(d.theorems) === JSON.stringify(kb.theorems) && JSON.stringify(d.links) === JSON.stringify(kb.links), 'data/kb.json の中身が content/knowledge と同じ');
  ok(!JSON.stringify(tech).includes('"c.') && !JSON.stringify(tech).includes('t.an.'), '解法カードのデータに知識体系の ID を書き足していない');
}

// ---------------------------------------------------------------- 10. 知識マップ（データから作る。4 種類）
for (const view of ['learn', 'math', 'proof']) {
  const sel = mapIds(K, `view:${view}`);
  ok(sel.view === view, `${view}：図の種類を読む`);
  const m = knowledgeMapSVG(K, sel.ids, { view });
  ok(m.positions.size === sel.ids.length, `${view}：選んだ項目をすべて配置（${m.positions.size}）`);
  const L = layers(K, sel.ids, view), set = new Set(sel.ids);
  const want = E[view].filter(e => set.has(e.from) && set.has(e.to));
  ok(m.edges.length === want.length && m.edges.every(e => L.get(e.to) < L.get(e.from)), `${view}：辺はその図の関係だけ（${m.edges.length}）で、すべて上（前提）から下へ`);
  ok(m.edges.every(e => m.positions.get(e.to).y < m.positions.get(e.from).y), `${view}：折り返しても前提が上`);
  const ps = [...m.positions.values()];
  ok(ps.every((p, i) => ps.every((q, j) => i === j || Math.abs(p.x - q.x) >= 156 || Math.abs(p.y - q.y) >= 44)), `${view}：枠どうしが重ならない`);
  ok(m.width <= 1500, `${view}：横幅が大きくなりすぎない（${m.width}）`);
  ok((m.svg.match(/<a href="#(concept|theorem)=/g) || []).length === sel.ids.length && m.svg.includes('role="group"') && m.svg.includes('<title>'), `${view}：枠はページへのリンク、SVG に役割と説明`);
  ok(mapLegendHTML(view).includes('概念'), `${view}：凡例`);
}
ok(mapIds(K, 'view:proof').ids.every(id => K.byId.get(id).type === 'theorem' || E.proof.some(e => e.to === id)), '証明の依存の図：定理と、証明で使われる項目だけ');
ok(knowledgeMapSVG(K, mapIds(K, 'view:math').ids, { view: 'math' }).extra.length === E.class.length, '数学的依存の図に、分類（特殊な場合）を別の線で');
{
  const f = mapIds(K, 'view:proof,t.an.taylor');
  ok(f.focus === 't.an.taylor' && prerequisitesOf(K, 't.an.taylor', 'proof').every(x => f.ids.includes(x)), '焦点の図：その図の前提をさかのぼった全体を含む');
  ok(mapIds(K, 'c.an.taylor').focus === 't.an.taylor' && mapIds(K, 'c.an.taylor').view === 'learn', '焦点の図：旧 ID も解決、種類を書かなければ学ぶ順');
  const la = mapIds(K, 'view:math,area:la');
  ok(la.ids.length === K.all.filter(r => r.area === 'la').length && la.ids.every(id => K.byId.get(id).area === 'la'), '分野ごとの図');
  ok(mapIds(K, 'c.la.nothing').ids.length === 0 && mapIds(K, 'view:nothing').view === 'learn', '無い ID は空・知らない種類は学ぶ順');
  const st = areaStructure(K), am = areaMapSVG(K);
  ok(['an', 'sr', 'la', 'de'].every(a => st.count[a].concepts + st.count[a].theorems === K.all.filter(r => r.area === a).length), '分野別の全体構造：項目数がデータと同じ');
  const crossN = E.learn.filter(e => K.byId.get(e.from).area !== K.byId.get(e.to).area).length;
  ok(st.cross.reduce((s, e) => s + e.n, 0) === crossN && st.cross.every(e => e.from !== e.to), `分野別の全体構造：分野をまたぐ依存の本数（${crossN}）がデータと同じ`);
  ok(am.svg.includes('role="group"') && (am.svg.match(/href="#kmap=view:learn,area:/g) || []).length === 4, '分野別の全体構造の SVG：4 分野、押すとその分野の図へ');
}

console.log(`${n - bad}/${n} 件通過`);
process.exitCode = bad ? 1 : 0;
