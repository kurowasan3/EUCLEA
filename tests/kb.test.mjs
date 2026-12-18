// 数学知識体系（Phase 4）の単体テスト：ID・参照・循環・関係の整合・定理の仮定と結論・検算・リッチ解説との相互リンク・旧データとの互換・知識マップ
//   node tests/kb.test.mjs
//   docs/design/KNOWLEDGE_BASE_DESIGN.md。期待値は数学とデータの規則から決まるもの（表示の結果を写したものではない）。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateKB, indexKB, findCycles, relationsOf, prerequisitesOf, dependencyEdges, layers, richUsage, RELATIONS, KB_SCHEMA } from '../js/kb.js';
import { conceptPageHTML, theoremPageHTML, kbIndexHTML, kbSummaryHTML, knowledgeMapSVG, mapIds, kbText } from '../js/kbview.js';
import { validateRich, renderRich } from '../js/rich.js';
import { runCheck, loadRichDocs } from '../tools/rich_checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));

const cfile = J('content/knowledge/concepts.json'), tfile = J('content/knowledge/theorems.json');
const kb = { concepts: cfile.records, theorems: tfile.records };
const idx = J('data/index.json'), tech = J('content/techniques.json');
const ctx = { problemIds: new Set(idx.problems.map(e => e.id)), techniqueIds: new Set(tech.techniques.map(t => t.id)) };
const K = indexKB(kb);
const rich = loadRichDocs();

// ---------------------------------------------------------------- 1. データ全体の検査
ok(cfile.schema === KB_SCHEMA && tfile.schema === KB_SCHEMA, `schema は ${KB_SCHEMA}`);
const v = validateKB(kb, ctx);
ok(v.ok, `知識体系のデータが検査を通る ${v.errors.slice(0, 5).join(' / ')}`);
ok(v.warnings.length === 0, `警告なし ${v.warnings.slice(0, 5).join(' / ')}`);
for (const a of ['an', 'sr', 'la', 'de']) {
  const cs = K.concepts.filter(r => r.area === a).length, ts = K.theorems.filter(r => r.area === a).length;
  ok(cs >= 3 && ts >= 3 || (a === 'de' && cs >= 3 && ts >= 3), `分野 ${a}：概念 ${cs}・定理 ${ts}（少数ずつ、3 以上）`);
}
// ID の一意性（旧 ID も含めて）
const allIds = [...K.all.map(r => r.id), ...K.all.flatMap(r => r.former || [])];
ok(new Set(allIds).size === allIds.length, 'ID（旧 ID を含む）がすべて異なる');
// AI が作ったものは下書きのまま・出典は未照合と書いてある
ok(K.all.every(r => r.provenance.author === 'ai' && r.review.status === 'draft' && r.review.reviewer == null), 'すべて AI が作成した下書き（確認者なし）');
ok(K.all.every(r => r.sources.length && r.sources.every(s => s.checked === false && s.locator == null)), '出典は書名だけで「照合はまだ」（章・頁を推測で書かない）');
// 自動での確かめの分類
ok(K.concepts.every(r => r.verification.statement === 'definition'), '概念は definition（取り決め）');
ok(K.theorems.every(r => r.verification.statement === 'needs-proof'), '定理は needs-proof（命題そのものは自動で確かめていない）');
// 定理：仮定・結論・適用できない例
for (const r of K.theorems) {
  ok(r.hypotheses.length >= 1 && r.conclusion && r.statement, `${r.id}：仮定・結論・命題がある`);
  ok(r.failures.some(f => f.violates && f.violates.length), `${r.id}：仮定が破れると成り立たない（使えない）例がある`);
  ok(r.proof.steps.length >= 1 && r.proofIdea, `${r.id}：証明の段と要点がある`);
}

// ---------------------------------------------------------------- 2. 検査が誤りを見つける
const mustFail = (name, mut, pat) => {
  const d = clone(kb); mut(d);
  const r = validateKB(d, ctx);
  ok(!r.ok && (!pat || r.errors.some(e => pat.test(e))), `検査：${name}（${r.errors.slice(0, 2).join(' / ') || '通ってしまった'}）`);
};
const C = (d, id) => d.concepts.find(r => r.id === id), T = (d, id) => d.theorems.find(r => r.id === id);
mustFail('ID の重複', d => { d.concepts.push(clone(C(d, 'c.la.matrix'))); }, /重複/);
mustFail('ID の形', d => { C(d, 'c.la.matrix').id = 'c.la.Matrix'; }, /ID の形/);
mustFail('ID の分野と area の食い違い', d => { C(d, 'c.la.matrix').area = 'an'; }, /area/);
mustFail('概念に t. の ID', d => { const r = C(d, 'c.la.matrix'); r.id = 't.la.matrix'; }, /c\.、定理は t\./);
mustFail('旧 ID が今の ID と重複', d => { T(d, 't.an.lhopital').former = ['c.an.continuity']; }, /former/);
mustFail('存在しない関係の相手', d => { C(d, 'c.la.matrix').relations.push({ type: 'requires', to: 'c.la.nothing' }); }, /がありません/);
mustFail('存在しない関係の相手（旧 ID を書いた）', d => { C(d, 'c.an.indeterminate-form').relations.push({ type: 'related', to: 'c.an.taylor' }); }, /旧 ID/);
mustFail('存在しない種類の関係', d => { C(d, 'c.la.matrix').relations.push({ type: 'implies', to: 'c.la.determinant' }); }, /種類/);
mustFail('自分自身への関係', d => { C(d, 'c.la.matrix').relations.push({ type: 'related', to: 'c.la.matrix' }); }, /自分自身/);
mustFail('uses-theorem の相手が概念', d => { C(d, 'c.la.matrix').relations.push({ type: 'uses-theorem', to: 'c.la.determinant' }); }, /定理（t\.）/);
mustFail('requires の相手が定理', d => { C(d, 'c.la.matrix').relations.push({ type: 'requires', to: 't.la.det-invertible' }); }, /概念（c\.）/);
mustFail('関係の重複', d => { C(d, 'c.la.determinant').relations.push({ type: 'requires', to: 'c.la.matrix' }); }, /重複/);
mustFail('同じ向きの関係が両方向', d => { C(d, 'c.la.matrix').relations.push({ type: 'requires', to: 'c.la.determinant' }); }, /両方向|循環/);
mustFail('同値なのに前提でもある', d => { C(d, 'c.la.determinant').relations.push({ type: 'equivalent', to: 'c.la.matrix' }); }, /同値なのに|同値な概念どうし/);
mustFail('related と別の関係を両方', d => { C(d, 'c.la.determinant').relations.push({ type: 'related', to: 'c.la.matrix' }); }, /related のほかに/);
// 関数の極限 → 偏微分 →（発展）微分 →（前提）関数の極限 で一周する
mustFail('循環参照（3つの概念）', d => { C(d, 'c.an.function-limit').relations = [{ type: 'requires', to: 'c.an.partial-derivative' }]; }, /循環参照：.*c\.an\.derivative.*c\.an\.function-limit.*c\.an\.partial-derivative/);
mustFail('循環参照（定理の uses を通る）', d => { C(d, 'c.an.supremum').relations.push({ type: 'requires', to: 'c.an.derivative' }); T(d, 't.an.evt').uses.push('c.an.derivative'); C(d, 'c.an.derivative').relations.push({ type: 'requires', to: 'c.an.continuity' }); C(d, 'c.an.continuity').relations.push({ type: 'extends', to: 'c.an.supremum' }); }, /循環参照/);
mustFail('循環参照（定理どうし）', d => { T(d, 't.an.evt').uses.push('t.an.rolle'); }, /循環参照/);
mustFail('同値な概念を通る循環', d => {
  C(d, 'c.sr.series').relations.push({ type: 'equivalent', to: 'c.an.supremum' });   // series ≡ supremum とすると、series → sequence-limit … と supremum の関係がつながる
  C(d, 'c.an.sequence-limit').relations.push({ type: 'requires', to: 'c.an.supremum' });
}, /循環参照|同値な概念どうし/);
mustFail('定理に仮定がない', d => { T(d, 't.an.rolle').hypotheses = []; }, /hypotheses/);
mustFail('仮定の id の形', d => { T(d, 't.an.rolle').hypotheses[0].id = 'A'; }, /H1, H2/);
mustFail('適用できない例に破れている仮定が無い', d => { delete T(d, 't.an.rolle').failures[0].violates; }, /violates/);
mustFail('破れている仮定が存在しない番号', d => { T(d, 't.an.rolle').failures[0].violates = ['H9']; }, /H9/);
mustFail('誤解しやすい例に violates', d => { T(d, 't.an.mvt').failures.find(f => f.kind === 'misconception').violates = ['H1']; }, /misconception/);
mustFail('結論が無い', d => { delete T(d, 't.an.rolle').conclusion; }, /conclusion/);
mustFail('証明の段の uses が定理の uses に無い', d => { T(d, 't.an.rolle').proof.steps[0].uses.push('c.an.continuity'); }, /uses にありません/);
mustFail('uses に存在しない ID', d => { T(d, 't.an.rolle').uses.push('t.an.nothing'); }, /がありません/);
mustFail('公開中でない問題', d => { C(d, 'c.la.matrix').problems.push('AL-01-999'); }, /公開中/);
mustFail('問題IDでないもの', d => { C(d, 'c.la.matrix').problems.push('matrix'); }, /問題IDでない/);
mustFail('存在しない解法カード', d => { C(d, 'c.la.matrix').techniques.push('no-such-technique'); }, /解法カード/);
mustFail('例の検算の参照先が無い', d => { C(d, 'c.la.matrix').examples[0].check = 'nope'; }, /check/);
mustFail('computational なのに検算が無い', d => { const r = C(d, 'c.de.ivp'); r.verification.statement = 'computational'; r.checks = []; }, /computational/);
mustFail('定理に definition', d => { T(d, 't.an.rolle').verification.statement = 'definition'; }, /definition/);
mustFail('出典の照合の有無が無い', d => { delete C(d, 'c.la.matrix').sources[0].checked; }, /checked/);
mustFail('作成者が無い', d => { delete C(d, 'c.la.matrix').provenance.author; }, /provenance/);
mustFail('AI を確認者にする', d => { Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: 'Claude', reviewed: '2026-12-19' }); }, /AI は確認者/);
mustFail('確認済みに日付が無い', d => { Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: '山田 太郎' }); }, /確認した日/);
mustFail('下書きに確認者', d => { C(d, 'c.la.matrix').review.reviewer = '山田 太郎'; }, /draft なのに/);
{ const d = clone(kb); Object.assign(C(d, 'c.la.matrix').review, { status: 'reviewed', reviewer: '山田 太郎', reviewed: '2026-12-20' });
  ok(validateKB(d, ctx).ok, '人の名前と日付があれば reviewed にできる（形の上では）'); }
// 「概念を扱うのに使う定理」と「その定理が概念を使う」は循環ではない（設計 §2-4）
ok(C(kb, 'c.la.eigenvalue').relations.some(x => x.type === 'uses-theorem' && x.to === 't.la.eigen-char-eq') && T(kb, 't.la.eigen-char-eq').uses.includes('c.la.eigenvalue') && v.ok,
  '固有値 →（利用する定理）固有方程式の定理 →（使う定義）固有値 は循環として扱わない');

// ---------------------------------------------------------------- 3. 循環の検出（部品）
ok(findCycles(['a', 'b', 'c'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]).length === 0, '閉路のない有向グラフ');
ok(JSON.stringify(findCycles(['a', 'b', 'c'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }])) === '[["a","b","c"]]', '3頂点の閉路を1つの成分として');
ok(findCycles(['a'], [{ from: 'a', to: 'a' }]).length === 1, '自己ループ');
ok(findCycles(['a', 'b', 'c', 'd'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'c', to: 'd' }, { from: 'd', to: 'c' }]).length === 2, '2つの別々の閉路');
{ const N = 3000, nodes = Array.from({ length: N }, (_, i) => 'n' + i), edges = nodes.slice(1).map((x, i) => ({ from: x, to: nodes[i] }));
  ok(findCycles(nodes, edges).length === 0, '3000 頂点の長い鎖でも止まる（再帰を使わない）'); }

// ---------------------------------------------------------------- 4. 関係の整合（逆向きの関係は計算で、両方のページに出る）
for (const r of K.concepts) for (const x of r.relations) {
  const spec = RELATIONS[x.type], there = relationsOf(K, x.to), here = relationsOf(K, r.id);
  if (x.type === 'uses-theorem') ok(there.some(g => g.label === spec.inverse && g.ids.includes(r.id)), `${r.id} →（${x.type}）${x.to}：定理のページに「${spec.inverse}」`);
  else if (spec.dir) ok(there.some(g => g.label === spec.inverse && g.ids.includes(r.id)) && here.some(g => g.label === spec.label && g.ids.includes(x.to)), `${r.id} →（${x.type}）${x.to}：両方のページに出る`);
  else ok(there.some(g => g.label === spec.label && g.ids.includes(r.id)) && here.some(g => g.label === spec.label && g.ids.includes(x.to)), `${r.id} —（${x.type}）${x.to}：向きのない関係は両方に同じ名前で`);
}
for (const t of K.theorems) for (const u of t.uses) {
  const there = relationsOf(K, u);
  ok(there.some(g => g.ids.includes(t.id) && /この(概念|定理)を使う定理/.test(g.label)), `${t.id} が使う ${u}：使われる側のページに出る`);
}
// 前提の全体：学ぶ順（どの項目も、その直接の前提より後）
for (const r of K.all) {
  const pre = prerequisitesOf(K, r.id), at = new Map(pre.map((x, i) => [x, i]));
  const direct = dependencyEdges(K).filter(e => e.from === r.id).map(e => e.to);
  ok(direct.every(x => at.has(x)), `${r.id}：直接の前提がすべて含まれる`);
  ok(pre.every(x => dependencyEdges(K).filter(e => e.from === x).every(e => at.get(e.to) < at.get(x))), `${r.id}：前提の一覧は前提が先（学ぶ順）`);
}
// 例：テイラーの定理は、コーシーの平均値の定理・ロルの定理・最大値の定理を経て、上限（実数の連続性）まで前提をさかのぼる
ok(['t.an.cauchy-mvt', 't.an.rolle', 't.an.evt', 'c.an.supremum'].every(x => prerequisitesOf(K, 't.an.taylor').includes(x)), 'テイラーの定理の前提：コーシーの平均値の定理 → ロル → 最大値の定理 → 上限');
ok(prerequisitesOf(K, 't.an.rolle').indexOf('t.an.evt') > prerequisitesOf(K, 't.an.rolle').indexOf('c.an.supremum'), '最大値の定理は上限より後');

// ---------------------------------------------------------------- 5. 定理の仮定・結論の表示
for (const t of K.theorems) {
  const h = theoremPageHTML(K, t.id, {});
  ok(t.hypotheses.every(x => h.includes(`id="kb-${x.id}"`) && h.includes(kbText(x.text, K))), `${t.id}：仮定をすべて番号つきで表示`);
  ok(h.includes(kbText(t.conclusion, K)) && h.includes(kbText(t.statement, K)), `${t.id}：命題と結論を表示`);
  ok(t.failures.filter(f => f.violates).every(f => f.violates.every(x => h.includes(`data-jump="kb-${x}"`))), `${t.id}：適用できない例に破れている仮定を表示`);
  ok(/人による確認はまだ/.test(h) && /自動では確かめていない/.test(h), `${t.id}：未確認・自動では確かめていないことを表示`);
  ok(!/href="#kb-/.test(h), `${t.id}：ページ内の # リンクを使わない`);
}
for (const c of K.concepts) {
  const h = conceptPageHTML(K, c.id, {});
  ok(h.includes(kbText(c.definition, K)) && /人による確認はまだ/.test(h), `${c.id}：定義と未確認の表示`);
}
ok(/&lt;script&gt;/.test(kbText('<script>alert(1)</script>', K)) && !/<script>/.test(kbText('<script>', K)), '文の HTML はエスケープする');
ok(kbText('{{t:c.an.lhopital}}', K).includes('href="#theorem=t.an.lhopital"'), '文の中の旧 ID も今のページへのリンク');
ok(kbIndexHTML(K, { query: '固有' }).includes('固有値・固有ベクトル') && !kbIndexHTML(K, { query: '固有' }).includes('中間値の定理'), '一覧の絞り込み');
ok(/仮定/.test(kbSummaryHTML(K, 't.an.lhopital')) && /定義/.test(kbSummaryHTML(K, 'c.la.matrix')) && kbSummaryHTML(K, 'c.an.lhopital').includes('ロピタル'), '重ねて出す説明（定理は仮定と結論、概念は定義。旧 ID も）');

// ---------------------------------------------------------------- 6. 検算（例・反例の具体的な主張）
let nChecks = 0;
for (const r of K.all) for (const c of r.checks || []) { nChecks++; const x = runCheck(c, r.objects || {}); ok(x.ok, `${r.id}：検算 ${c.id}（${c.claim}）[${x.mode}] ${x.detail}`); }
ok(nChecks >= 50, `検算の数（${nChecks}）`);
ok(!runCheck({ type: 'determinant', matrix: '4 1; 2 3', expect: '11' }).ok && !runCheck({ type: 'diagonalizable', matrix: '2 1; 0 2', expect: true }).ok && !runCheck({ type: 'diagonalizable', matrix: '0 -1; 1 0', field: 'R', expect: true }).ok, '誤った主張は検算で見つかる（行列式・対角化）');
ok(runCheck({ type: 'diagonalizable', matrix: '0 -1; 1 0', expect: true }).ok, '回転は複素数の範囲では対角化できる');

// ---------------------------------------------------------------- 7. リッチ解説との相互リンク・旧データとの互換
const richIds = new Set(rich.flatMap(({ doc }) => [...(doc.concepts || []), ...doc.blocks.flatMap(b => [...(b.concepts || []), ...(b.kb ? [b.kb] : [])])]));
ok([...richIds].every(id => K.resolve(id)), `リッチ解説の概念・定理 ID（${richIds.size} 個）はすべて知識体系で解決できる（旧 ID を含む）`);
ok(['c.an.lhopital', 'c.an.ratio-test', 'c.an.taylor', 'c.an.power-series', 'c.an.termwise-differentiation', 'c.an.second-derivative-test'].every(id => K.resolve(id) && K.former.has(id)), 'Phase 3 の旧 ID は former で今の ID に');
for (const { file, doc } of rich) {
  ok(validateRich(doc).ok, `${file}：知識体系なしでも検査を通る（知識体系が読めなくても表示できる）`);
  const vr = validateRich(doc, { kb: K });
  ok(vr.ok, `${file}：知識体系つきの検査も通る ${vr.errors.join(' / ')}`);
  const h = renderRich(doc, { kb: K });
  ok(/class="rx-kbrow"/.test(h) && !/\{\{(eq|thm|ck|fig|c|t):/.test(h), `${file}：使う概念・定理のチップがあり、参照がすべて置き換わる`);
  ok(doc.blocks.filter(b => b.kb).every(b => h.includes(`data-kb="${K.resolve(b.kb).id}"`)), `${file}：定理ブロックから知識体系へ`);
  ok(doc.version === 2, `${file}：知識体系へのリンクを足したので版 2`);
}
{
  const d = clone(rich[0].doc); d.blocks[0].text += ' {{c:c.la.nothing}}';
  ok(!validateRich(d, { kb: K }).ok, 'リッチ解説の中の存在しない概念 ID は検査で見つかる');
  const d2 = clone(rich[0].doc); d2.blocks[0].text += ' {{c:t.an.lhopital}}';
  ok(!validateRich(d2, { kb: K }).ok, '{{c:}} に定理の ID は書けない');
  const d3 = clone(rich[0].doc); d3.blocks[0].kb = 'c.la.matrix';
  ok(!validateRich(d3, { kb: K }).ok, 'kb は定理ブロックだけ');
}
// 逆向き：概念・定理のページに、それを使う詳しい解説
const use = richUsage(K, Object.fromEntries(rich.map(({ doc }) => [doc.problem, doc])));
ok((use.get('t.an.lhopital') || []).includes('AN-01-011') && (use.get('c.la.eigenvalue') || []).includes('AL-01-002') && (use.get('t.sr.ratio-test') || []).includes('AN-01-003'), '概念・定理 → それを使う詳しい解説（旧 ID からも）');
ok(conceptPageHTML(K, 'c.la.eigenvalue', { richUsage: use }).includes('この概念を使う詳しい解説'), '概念のページに「使う詳しい解説」');
// 配信用のデータ
{
  const d = J('data/kb.json');
  ok(d.dataVersion === idx.dataVersion, 'data/kb.json の dataVersion が data/index.json と同じ');
  ok(JSON.stringify(d.concepts) === JSON.stringify(kb.concepts) && JSON.stringify(d.theorems) === JSON.stringify(kb.theorems), 'data/kb.json の中身が content/knowledge と同じ');
  // 解法カードのデータには手を付けない（概念・定理から一方向に参照するだけ）
  ok(!JSON.stringify(tech).includes('"c.') && !JSON.stringify(tech).includes('t.an.'), '解法カードのデータに知識体系の ID を書き足していない');
}

// ---------------------------------------------------------------- 8. 知識マップ（データから作る）
{
  const all = mapIds(K, '');
  const m = knowledgeMapSVG(K, all.ids);
  ok(m.positions.size === K.all.length, `すべての概念・定理を配置（${m.positions.size}）`);
  const L = layers(K, all.ids);
  ok(m.edges.length === dependencyEdges(K).length && m.edges.every(e => L.get(e.to) < L.get(e.from)), '依存の辺はすべて上（前提）から下（発展）へ');
  const ps = [...m.positions.values()];
  ok(ps.every((p, i) => ps.every((q, j) => i === j || Math.abs(p.x - q.x) >= 156 || Math.abs(p.y - q.y) >= 44)), '枠どうしが重ならない');
  ok((m.svg.match(/<a href="#(concept|theorem)=/g) || []).length === K.all.length, '枠はすべてページへのリンク');
  ok(m.svg.includes('role="group"') && m.svg.includes('<title>'), 'SVG に役割と、各枠・各線の説明');
  const f = mapIds(K, 't.an.taylor');
  ok(f.focus === 't.an.taylor' && prerequisitesOf(K, 't.an.taylor').every(x => f.ids.includes(x)), '焦点の図：前提をさかのぼった全体を含む');
  ok(mapIds(K, 'c.an.taylor').focus === 't.an.taylor', '焦点の図：旧 ID も解決');
  const la = mapIds(K, 'area:la');
  ok(la.ids.length === K.all.filter(r => r.area === 'la').length && la.ids.every(id => K.byId.get(id).area === 'la'), '分野ごとの図');
  ok(mapIds(K, 'c.la.nothing').ids.length === 0, '無い ID は空');
}

console.log(`${n - bad}/${n} 件通過`);
process.exitCode = bad ? 1 : 0;
