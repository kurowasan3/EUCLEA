// 数学知識体系（euclea.kb/2）の検査
//   ID・存在しない参照・関係モデル（数学的依存／証明の依存／学ぶ順）の整合・グラフごとの循環・
//   証明の段の参照・仮定と結論の表示・問題との関係・旧データ（v1・Phase 5）との互換・検算（厳密と数値の区別）・知識マップ
//   Phase 6：証明に現れる事実の4種類・局所補題・未登録の根拠・証明の構造検査（6つ）・微分方程式の型（スカラー／ベクトル値）
//   Phase 7：未登録の根拠の解消・行列式の基礎理論の依存・重複の検査・監査（auditKB）・学習経路・問題との関係の拡張・確認状態の表示
//   docs/design/MATHEMATICAL_LEARNING_DESIGN.md、docs/design/PROOF_COMPLETENESS_DESIGN.md
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateKB, validateProof, indexKB, migrateKB, isV1, findCycles, relationsOf, prerequisitesOf, nextToLearn, edgesOf, dependencyEdges, layers, learningOrder,
  proofRequires, linksFor, linksForProblem, richUsage, RELATIONS, KB_SCHEMA, KB_SCHEMA_V1, LINK_KINDS, CHECK_MODES,
  proofReport, proofSummary, proofFacts, factKind, inheritedUnregistered, PROOF_CHECKS, ODE_FIELDS,
  auditKB, duplicatesOf, learningPath, PATH_STAGES, EXAMPLE_KINDS, EXERCISE_KINDS } from '../js/kb.js';
import { recordPageHTML, learningPathHTML, linkStatusHTML, kbIndexHTML, kbSummaryHTML, knowledgeMapSVG, areaMapSVG, areaStructure, mapIds, kbText, proofHTML, problemKBHTML, mapLegendHTML } from '../js/kbview.js';
import { validateRich, renderRich } from '../js/rich.js';
import { runCheck, loadRichDocs } from '../tools/rich_checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
ok(K.all.every(r => r.provenance.author === 'ai' && r.review.status === 'draft' && r.review.reviewer == null), 'すべて AI が作成した下書き（確認者なし）');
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
  ok(h.includes(kbText(c.definition, K)) && /人による確認はまだ/.test(h) && h.includes('data-sec="intuition"') && h.includes('data-sec="def"'), `${c.id}：直観・定義と未確認の表示`);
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
  ok(r5.warnings.length === 6 && r5.warnings.every(w => /補足に「未登録」/.test(w)), `Phase 5 の「未登録」の補足（6 件）は、未登録の根拠として書いていない警告になる（${r5.warnings.length}）`);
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
  ok(r6.ok && r6.warnings.length === 11 && r6.warnings.every(w => /未登録の/.test(w)), `Phase 6 のデータもそのまま検査を通る（未登録の根拠 11 件は警告）${r6.errors.slice(0, 2).join(' / ')}`);
  ok(K6.all.every(r => K.byId.has(r.id)), 'Phase 6 の項目の ID はすべて残る');
  ok(K6.links.every(l => K.links.some(x => x.problem === l.problem && x.target === l.target && x.kind === l.kind)), 'Phase 6 の問題との関係はすべて残る');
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
  const added = K.links.filter(l => !K6.links.some(x => x.problem === l.problem && x.target === l.target && x.kind === l.kind));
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
    ok(st.definition.every(x => (x.basis === 'math') === math.has(x.id) && K.byId.get(x.id).type === 'concept'), `${r.id}：定義の習得で、数学的依存（math）と学ぶ順の推奨（recommended）を区別`);
    ok(st.theorem.every(x => K.byId.get(x.id).type === 'theorem') && (r.type !== 'theorem' || st.theorem[0].id === r.id), `${r.id}：定理の理解`);
    ok(st.proof.every(x => x.proofOf || st.theorem.some(t => proofRequires(K.byId.get(t.id)).includes(x.id))), `${r.id}：証明の理解は、定理の証明が直接使う定理と、その定理の証明`);
    ok(st.example.every(x => EXAMPLE_KINDS.includes(x.kind)) && st.exercise.every(x => EXERCISE_KINDS.includes(x.kind)), `${r.id}：例題と演習問題を関係の種類で分ける`);
    ok([...st.example, ...st.exercise].every(x => ctx.problemIds.has(x.problem) && linksFor(K, x.target).some(l => l.problem === x.problem && l.basis === 'solution-read')), `${r.id}：問題は解答を読んで確かめた関係だけ`);
    const lvs = st.exercise.map(x => idx.problems.find(e => e.id === x.problem).lv);
    ok(lvs.every((v, i) => !i || lvs[i - 1] <= v), `${r.id}：演習問題は難易度の低い順`);
    ok(st.advanced.every(x => x.basis === 'recommended' && [r.id, ...st.theorem.map(t => t.id)].some(y => nextToLearn(K, y).includes(x.id))), `${r.id}：発展内容は学ぶ順でこれを直接の前提にする項目`);
  }
  { const h = learningPathHTML(K, 'c.la.eigenvalue', {});
    ok((h.match(/role="tab"/g) || []).length === 7 && (h.match(/role="tabpanel"/g) || []).length === 7 && (h.match(/ hidden/g) || []).length === 6, '学習経路の画面：7 段階のタブで、最初の段階だけを表示');
    ok(/数学的に必要/.test(h) && /推奨（学ぶ順）/.test(h) && /未確認（AI）/.test(h), '学習経路の画面：根拠の印と確認状態'); }
  ok(learningPath(K, 'c.an.lhopital').target === 't.an.lhopital' && learningPath(K, 'c.la.nothing') === null, '学習経路：旧 ID は今の項目、無い ID は null');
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
