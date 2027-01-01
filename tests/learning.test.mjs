// 学習の基盤（Phase 2a）：知識体系の拡張項目・道具の指定・講義の検査・相互参照
//   node tests/learning.test.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §5・§6・§7-1・§10・§11。構造の検査が通ることは、数学的に正しいことの証明ではない。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, validateKB, validateExtensions, stepLabelRefs, orderReadiness, KB_SCHEMA } from '../js/kb.js';
import { validateTool, toolHref, fromWbArg, ENGINES } from '../js/tools.js';
import { validateLecture, validateLectureIndex, LECTURE_BLOCK_TYPES, LECTURE_SCHEMA, LECTURE_INDEX_SCHEMA } from '../js/lecture.js';
import { buildLinks, inboundOf } from '../js/links.js';
import { validateRich } from '../js/rich.js';
import { loadContent, audit } from '../tools/link_audit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));

const C = loadContent();
const K = indexKB(C.kb);
const ctx = { problemIds: C.problemIds, techniqueIds: C.techniqueIds, fieldKeys: C.fieldKeys, unitField: C.unitField };

// ---------------------------------------------------------------- 1. 知識体系の分類（fields）
ok(K.all.length === 99 && K.all.every(r => Array.isArray(r.fields) && r.fields.length === 1), `概念・定理 99 件すべてに主分類（fields）が 1 つ（${K.all.length}）`);
ok(K.all.every(r => r.fields.every(f => C.fieldKeys.has(f))), 'fields はすべて分類（taxonomy）の分野');
const AREA_FIELDS = { an: ['AN-01', 'AN-02'], sr: ['AN-01'], la: ['AL-08'], de: ['AN-05'] };
ok(K.all.every(r => AREA_FIELDS[r.area].includes(r.fields[0])), '領域（本籍）と主分類が対応（解析→微分積分学・多変数解析、級数→微分積分学、線形代数→線形代数、微分方程式→常微分方程式）');
ok(K.all.filter(r => r.fields[0] === 'AN-02').map(r => r.id).sort().join() === ['c.an.closed-bounded-set', 'c.an.critical-point', 'c.an.hessian', 'c.an.partial-derivative', 't.an.chain-rule-multi', 't.an.closed-set-equivalence', 't.an.evt-multi', 't.an.second-derivative-test'].join(), '多変数解析に置くのは多変数の微分・ℝⁿ の有界閉集合の 8 件');
ok(K.all.filter(r => r.relatedFields).every(r => r.relatedFields.every(f => C.fieldKeys.has(f) && !r.fields.includes(f))), '関連分野（relatedFields）は分類にあり、主分類と重ならない');
ok(validateKB(C.kb, ctx).ok, '拡張項目を足した知識体系が検査を通る');
{ const v0 = validateKB(C.kb, {}), v1 = validateKB(C.kb, ctx);
  ok(v0.warnings.length === v1.warnings.length && validateExtensions(K, ctx).warnings.length === 0, '拡張項目の検査は、今のデータに警告を増やさない'); }
// 過去の版（fields の無い fixture）は、拡張の検査で誤りにも警告にもならない（書いてある項目だけを検査する）
for (const ph of ['kb-v2-phase8', 'kb-v2-phase9', 'kb-v2-phase10']) {
  const d = { schema: KB_SCHEMA, concepts: J(`tests/fixtures/${ph}/concepts.json`).records, theorems: J(`tests/fixtures/${ph}/theorems.json`).records, links: [] };
  const e = validateExtensions(indexKB(d), ctx);
  ok(e.errors.length === 0 && e.warnings.length === 0, `${ph}：fields の無い過去のデータは、拡張の検査で何も増えない`);
}
const extErr = (mut, re, msg) => {
  const d = clone(C.kb); mut(d);
  const e = validateExtensions(indexKB(d), ctx);
  ok(e.errors.some(m => re.test(m)), `${msg}（${e.errors.slice(0, 2).join(' / ') || '誤りなし'}）`);
};
const Cn = (d, id) => d.concepts.find(r => r.id === id), Th = (d, id) => d.theorems.find(r => r.id === id);
extErr(d => { Cn(d, 'c.la.eigenvalue').fields = ['AL-99']; }, /AL-99.*分類/, '分類に無い分野は誤り');
extErr(d => { Cn(d, 'c.la.eigenvalue').fields = []; }, /fields は分野キーの配列/, '空の fields は誤り');
extErr(d => { Cn(d, 'c.la.eigenvalue').relatedFields = ['AL-08']; }, /両方/, '主分類と関連分野の重複は誤り');
extErr(d => { Cn(d, 'c.la.eigenvalue').units = ['AL-08.u99']; }, /単元表/, '単元表に無い単元は誤り');
extErr(d => { Cn(d, 'c.la.eigenvalue').units = ['AN-01.u01']; }, /単元「AN-01\.u01」の分野/, '分野の違う単元は誤り');
{ const d = clone(C.kb); Cn(d, 'c.la.eigenvalue').units = ['AL-08.u10']; ok(validateExtensions(indexKB(d), ctx).errors.length === 0, '分野の合う単元は書ける'); }

// ---------------------------------------------------------------- 2. 例・反例の ID と独立した記録、比較
{ const d = clone(C.kb);
  Cn(d, 'c.la.diagonalization').nonExamples[0].id = 'x.la.diagonalization.nx1';
  const K2 = indexKB(d);
  const it = K2.resolveAny('x.la.diagonalization.nx1');
  ok(it && it.type === 'item' && it.inline && it.parent === 'c.la.diagonalization' && it.role === 'non-example' && it.text === Cn(d, 'c.la.diagonalization').nonExamples[0].text, '概念の中の例に id を書くと、その id で引ける（親・役割つき）');
  ok(K2.resolve('x.la.diagonalization.nx1') === null && K2.all.length === 99, '今までの resolve・K.all は概念・定理だけのまま（既存の画面・検査の前提を変えない）');
  ok(validateExtensions(K2, ctx).errors.length === 0 && validateKB(d, ctx).ok, '正しい形の id は誤りにならない'); }
extErr(d => { Cn(d, 'c.la.diagonalization').nonExamples[0].id = 'x.an.foo'; }, /分野が la と違います/, '例の id の分野が親と違うと誤り');
extErr(d => { Cn(d, 'c.la.diagonalization').nonExamples[0].id = 'X.la.foo'; }, /形が正しくありません/, '例の id の形の誤り');
extErr(d => { Cn(d, 'c.la.diagonalization').nonExamples[0].id = 'x.la.dup'; Cn(d, 'c.la.eigenvalue').examples[0].id = 'x.la.dup'; }, /重複/, '例の id の重複は誤り');
const X = () => ({ id: 'x.la.rotation-no-real-eigen', kind: 'counterexample', name: '実数の固有値をもたない回転行列', statement: '$R=\\begin{pmatrix}0&-1\\\\1&0\\end{pmatrix}$ は実数の範囲に固有値をもたない。',
  of: [{ id: 'c.la.diagonalization', role: 'non-example' }], fields: ['AL-08'], provenance: { author: 'ai', created: '2027-01-01' }, review: { status: 'draft', reviewer: null, reviewed: null } });
{ const d = clone(C.kb); d.examples = [X()]; const K2 = indexKB(d);
  ok(validateExtensions(K2, ctx).errors.length === 0 && validateKB(d, ctx).ok, '独立した反例（x.…）が検査を通る');
  ok(K2.resolveAny('x.la.rotation-no-real-eigen').type === 'item' && !K2.resolveAny('x.la.rotation-no-real-eigen').inline, '独立した反例を引ける'); }
extErr(d => { d.examples = [{ ...X(), of: [] }]; }, /of（どの概念・定理の例か）/, '何の例かが無いと誤り');
extErr(d => { d.examples = [{ ...X(), of: [{ id: 'c.la.nope', role: 'non-example' }] }]; }, /c\.la\.nope.*ありません/, '存在しない概念の例は誤り');
extErr(d => { d.examples = [{ ...X(), of: [{ id: 't.la.distinct-diagonalizable', role: 'violates' }] }]; }, /破れる仮定（hypotheses）が要ります/, '仮定が破れる例には破れる仮定が要る');
extErr(d => { d.examples = [{ ...X(), of: [{ id: 't.la.distinct-diagonalizable', role: 'violates', hypotheses: ['H9'] }] }]; }, /H9/, '存在しない仮定は誤り');
extErr(d => { d.examples = [{ ...X(), of: [{ id: 'c.la.diagonalization', role: 'violates', hypotheses: ['H1'] }] }]; }, /相手は定理/, '仮定が破れる例の相手は定理');
extErr(d => { d.examples = [{ ...X(), of: [{ id: 'c.la.diagonalization', role: 'example' }] }]; }, /反例なのに/, '反例なのに「例」としか結ばれていないと誤り');
extErr(d => { d.examples = [{ ...X(), fields: undefined }]; }, /fields（分野）がありません/, '独立した記録には fields が必須');
extErr(d => { d.examples = [{ ...X(), review: { status: 'reviewed', reviewer: 'Claude', reviewed: '2027-01-01' } }]; }, /AI は確認者にできません/, 'AI は確認者にできない');
extErr(d => { d.examples = [{ ...X(), id: 'c.la.diagonalization' }]; }, /id の形/, '例の id に概念の接頭辞は使えない');
const M = () => ({ id: 'm.la.diagonalizable-cases', name: '対角化できる場合とできない場合', items: ['t.la.distinct-diagonalizable', 'x.la.rotation-no-real-eigen'],
  aspects: [{ name: '実数の範囲で対角化', values: { 't.la.distinct-diagonalizable': 'できる', 'x.la.rotation-no-real-eigen': 'できない' } }],
  fields: ['AL-08'], provenance: { author: 'ai', created: '2027-01-01' }, review: { status: 'draft', reviewer: null, reviewed: null } });
{ const d = clone(C.kb); d.examples = [X()]; d.comparisons = [M()];
  ok(validateExtensions(indexKB(d), ctx).errors.length === 0, '比較（m.…）が検査を通る'); }
extErr(d => { d.examples = [X()]; d.comparisons = [{ ...M(), items: ['t.la.distinct-diagonalizable'] }]; }, /2 つ以上/, '比べるものは 2 つ以上');
extErr(d => { d.examples = [X()]; const m = M(); delete m.aspects[0].values['x.la.rotation-no-real-eigen']; d.comparisons = [m]; }, /値がありません/, '観点ごとに全部の値が要る');
extErr(d => { d.examples = [X()]; const m = M(); m.aspects[0].values['c.la.matrix'] = '—'; d.comparisons = [m]; }, /items にありません/, '観点の値は比べるものだけ');

// ---------------------------------------------------------------- 3. 証明の段の番号と表示用の文（display）
{ const refs = K.theorems.flatMap(t => t.proof.steps.filter(s => stepLabelRefs(s).length).map(s => `${t.id}:${s.id}`));
  ok(refs.length === 68, `本文が段の番号（S#）を含む段は 68（調査の数と同じ。${refs.length}）`);
  ok(stepLabelRefs({ text: 'S1 と $S_2$ と {{t:t.an.rolle}} の S3 から。L1 も使う' }).join() === 'S1', '数式の中・他の定理の後ろの番号・局所補題は数えない');
  const r = (id) => orderReadiness(K.byId.get(id));
  ok(r('t.la.distinct-eigen-independent').eligible && r('t.la.distinct-diagonalizable').eligible, '番号を含まない 4 段の定理は、並べ替えの練習に使える');
  ok(!r('t.la.eigen-char-eq').eligible && r('t.la.eigen-char-eq').missing.join() === 'S4', '番号を含む段（S4）に display が無い定理は使えない');
  const d = clone(C.kb); Th(d, 't.la.eigen-char-eq').proof.steps.find(s => s.id === 'S4').display = '以上より、固有値であることと固有方程式の解であることは同値である。';
  ok(orderReadiness(indexKB(d).byId.get('t.la.eigen-char-eq')).eligible && validateExtensions(indexKB(d), ctx).errors.length === 0, 'display を書けば使える'); }
extErr(d => { Th(d, 't.la.eigen-char-eq').proof.steps.find(s => s.id === 'S4').display = 'S2 と S3 より同値。'; }, /display に段の番号/, 'display に段の番号を書くと誤り');
{ const d = clone(C.kb); Th(d, 't.la.distinct-diagonalizable').proof.steps[0].display = '表示用の文';
  ok(validateExtensions(indexKB(d), ctx).warnings.some(w => /display は要りません/.test(w)), '番号を含まない段の display は警告（要らない）'); }

// ---------------------------------------------------------------- 4. 道具の指定（euclea.tool/1）
const T = (s, o) => validateTool(s, o);
ok(T({ engine: 'wb-calc', f: 'x^3-3x' }).ok && toolHref({ engine: 'wb-calc', f: 'x^3-3x' }) === '#wb=calc:' + encodeURIComponent('x^3-3x'), 'ワークベンチ（微分積分）はワークベンチの URL で開く');
ok(!T({ engine: 'wb-calc', f: 'x^3-ax' }).ok && T({ engine: 'wb-calc', f: 'x^3-a x', params: ['a'] }).ok, 'x 以外の文字は params に書いたときだけ');
ok(!T({ engine: 'wb-calc', f: 'x', a: 2, b: 1 }).ok && !T({ engine: 'wb-calc', f: 'x', a: 0 }).ok && T({ engine: 'wb-calc', f: 'x', a: 0, b: 1 }).ok, '積分の区間は a<b の両方');
ok(!T({ engine: 'wb-calc', f: 'x'.repeat(301) }).ok, '式の長さの上限（ワークベンチと同じ 300 文字）');
const objs = { A: { type: 'matrix', value: '4 1; 2 3' } };
ok(T({ engine: 'wb-lin', A: 'A' }, { objects: objs }).ok && toolHref({ engine: 'wb-lin', A: 'A' }, { objects: objs }) === '#wb=lin:' + encodeURIComponent('4 1; 2 3'), '行列は objects の名前でも書ける（同じ URL になる）');
ok(!T({ engine: 'wb-lin', A: '1 2; 3' }).ok && !T({ engine: 'wb-lin', A: Array(9).fill('1 '.repeat(9)).join(';') }).ok, '行列の形・大きさ（8×8 まで）');
ok(JSON.stringify(fromWbArg('lin:1 2;3 4')) === JSON.stringify({ engine: 'wb-lin', A: '1 2\n3 4' }) && T(fromWbArg('lin:1 2;3 4')).ok && fromWbArg('calc') === null, 'ワークベンチの URL の引数から道具の指定に戻せる');
{ const s = { engine: 'wb-calc', f: 'sin(x)/x' }; const back = fromWbArg(decodeURIComponent(toolHref(s).slice('#wb='.length))); ok(back.f === s.f, 'URL にして戻すと同じ式'); }
ok(T({ engine: 'graph2d', exprs: ['y=x^2', 'x^2+y^2=4'] }).ok && !T({ engine: 'graph2d', exprs: ['y=('] }).ok && toolHref({ engine: 'graph2d', exprs: ['y=x'] }) === null, 'グラフはグラフと同じ読み方で検査し、その場に埋め込む（URL なし）');
ok(T({ engine: 'graph3d', exprs: ['z=x^2-y^2'] }).ok && T({ engine: 'complex', exprs: ['|z-1|=2'] }).ok && !T({ engine: 'complex', exprs: ['|z-1=2'] }).ok, '空間・複素数平面');
ok(T({ engine: 'widget', widget: 'matrix-map', config: { matrix: 'A' } }, { objects: objs }).ok && !T({ engine: 'widget', widget: 'nope' }).ok, '教材はリッチ解説と同じ設定');
ok(!T({ engine: 'ode', f: 'y' }).ok && ENGINES.ode.reserved, '常微分方程式は設計だけ（まだ作らない）ので指定できない');
ok(!T({ engine: 'graph2d', exprs: ['y=x'], view: [1, 0, 0, 1] }).ok && T({ engine: 'graph2d', exprs: ['y=x'], view: [-1, 1, -1, 1] }).ok, '表示範囲の検査');

// ---------------------------------------------------------------- 5. 講義（euclea.lecture/1）
const L0 = () => ({
  schema: LECTURE_SCHEMA, id: 'l.la.test-eigen', title: '固有値と対角化（検査用）', field: 'AL-08', units: ['AL-08.u10', 'AL-08.u11'],
  summary: '検査のための講義。', goals: ['固有値を固有方程式から求められる'], prerequisites: ['c.la.determinant'],
  objects: { A: { type: 'matrix', value: '4 1; 2 3' } },
  checks: [{ id: 'eigA', type: 'eigenvalues', matrix: 'A', expect: ['2', '5'], claim: 'A の固有値は 2 と 5' }],
  blocks: [
    { id: 'h1', type: 'heading', level: 2, text: '固有値' },
    { id: 'a1', type: 'aside', kind: 'intuition', text: '行列が伸び縮みさせるだけの方向。' },
    { id: 'r1', type: 'ref', ref: 'c.la.eigenvalue', show: 'definition' },
    { id: 'r2', type: 'ref', ref: 't.la.eigen-char-eq', show: 'statement' },
    { id: 'r3', type: 'ref', ref: 't.la.eigen-char-eq', show: 'proof' },
    { id: 'p1', type: 'paragraph', text: '{{t:t.la.eigen-char-eq}} から $A$ の固有値は {{ck:eigA}}。' },
    { id: 'w1', type: 'tool', tool: { engine: 'wb-lin', A: 'A' }, alt: '行列 A の固有値・固有ベクトルをワークベンチで計算する', inline: false },
    { id: 'w2', type: 'tool', tool: { engine: 'widget', widget: 'matrix-map', config: { matrix: 'A' } }, alt: '行列 A による平面の写り方と固有ベクトルの方向の図', inline: true },
    { id: 'q1', type: 'check', kind: 'input', prompt: '$A$ の固有値をすべて求めよ。', answer: '{2, 5}', explain: '固有方程式 $(\\lambda-2)(\\lambda-5)=0$。' },
    { id: 'q2', type: 'check', kind: 'choice', prompt: '固有値がすべて異なる $n$ 次正方行列は？', options: ['必ず対角化できる', '対角化できるとは限らない'], answer: 0, explain: '{{t:t.la.distinct-diagonalizable}}' },
    { id: 'x1', type: 'practice', problems: ['AL-01-002'], role: 'apply' },
  ],
  provenance: { author: 'ai', created: '2027-01-01' }, review: { status: 'draft', reviewer: null, reviewed: null, checklist: [{ item: '定義が正確か', done: false }] },
});
const lctx = { kb: K, problemIds: C.problemIds, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds: new Set(['l.la.test-eigen', 'l.la.linear-maps']) };
{ const r = validateLecture(L0(), lctx); ok(r.ok && r.warnings.length === 0, `検査用の講義が検査を通る ${r.errors.concat(r.warnings).slice(0, 3).join(' / ')}`); }
const lecErr = (mut, re, msg) => { const d = L0(); mut(d); const r = validateLecture(d, lctx); ok(!r.ok && r.errors.some(m => re.test(m)), `${msg}（${r.errors.slice(0, 2).join(' / ') || '誤りなし'}）`); };
const B = (d, id) => d.blocks.find(b => b.id === id);
lecErr(d => { d.blocks.push({ id: 't1', type: 'theorem', kind: 'theorem', text: '書き写した定理' }); }, /type「theorem」は使えません/, '講義に定理を書き写せない（知識体系を ref で差し込む）');
lecErr(d => { d.blocks.push({ id: 't2', type: 'proof', text: '証明' }); }, /type「proof」は使えません/, '講義に証明を書き写せない');
lecErr(d => { B(d, 'r1').ref = 'c.la.nope'; }, /ref「c\.la\.nope」が知識体系にありません/, '存在しない記録の ref は誤り');
lecErr(d => { B(d, 'r1').show = 'proof'; }, /見せ方（show）/, '概念に証明の見せ方は使えない');
lecErr(d => { B(d, 'r1').ref = 'c.la.matrix'; B(d, 'r1').show = 'definition'; d.blocks.push({ id: 'r9', type: 'ref', ref: 'c.la.matrix', show: 'proof' }); }, /見せ方/, '見せ方の検査（追加分）');
lecErr(d => { B(d, 'q2').answer = 2; }, /正しい選択肢の番号/, '選択の答えの番号の範囲');
lecErr(d => { B(d, 'q2').options = ['同じ', '同じ']; }, /重複/, '選択肢の重複');
lecErr(d => { B(d, 'q1').answer = ''; }, /answer/, '入力の答えが空');
lecErr(d => { B(d, 'w1').tool = { engine: 'wb-lin', A: '1 2; 3' }; }, /道具の指定：A を読めません/, '道具の指定は tools.js と同じ検査');
lecErr(d => { B(d, 'w1').tool = { engine: 'ode' }; }, /まだ作っていません/, '作っていない道具は指定できない');
lecErr(d => { B(d, 'x1').problems = []; }, /problems か proofs/, '演習への入口には行き先が要る');
lecErr(d => { B(d, 'x1').problems = ['AL-01-999']; }, /問題IDでないもの/, '公開中でない問題は指定できない');
{ const d = L0(); B(d, 'x1').proofs = ['pf.la.nope.order'];
  ok(validateLecture(d, lctx).ok, '証明の練習の一覧が無いうちは、ID の形だけを確かめる');
  ok(validateLecture(d, { ...lctx, proofIds: new Set() }).errors.some(e => /証明の練習「pf\.la\.nope\.order」がありません/.test(e)), '証明の練習の一覧があれば照合する');
  B(d, 'x1').proofs = ['PF.x']; ok(validateLecture(d, lctx).errors.some(e => /形が正しくありません/.test(e)), '証明の練習の ID の形'); }
lecErr(d => { B(d, 'a1').kind = 'theorem'; }, /aside の kind/, '補足の種類（直観・補足・発展・歴史）');
lecErr(d => { delete B(d, 'h1').level; }, /level/, '講義の見出しには level（2 か 3）');
lecErr(d => { B(d, 'h1').level = 4; }, /level は 2 か 3/, '見出しの level の範囲');
lecErr(d => { d.units = ['AN-01.u01']; }, /AN-01\.u01.*分野/, '講義の分野にない単元は書けない');
lecErr(d => { d.units = ['AL-08.u99']; }, /単元表/, '単元表に無い単元');
lecErr(d => { d.field = 'AL-99'; }, /分類/, '分類に無い分野');
lecErr(d => { d.prerequisites = ['l.la.test-eigen']; }, /自分自身/, '前提に自分自身');
lecErr(d => { d.prerequisites = ['l.la.nope']; }, /講義「l\.la\.nope」/, '前提の講義が無い');
lecErr(d => { d.review = { status: 'reviewed', reviewer: 'Claude', reviewed: '2027-01-01' }; }, /AI は確認者にできません/, 'AI は確認者にできない');
lecErr(d => { d.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-01', checklist: [{ item: '定義', done: false }] }; }, /済んでいないもの/, '確認項目が済んでいないのに確認済みにできない');
lecErr(d => { B(d, 'p1').text = '{{ck:nope}}'; }, /\{\{ck:nope\}\}/, '文中の検算の参照（リッチ解説と同じ検査）');
lecErr(d => { B(d, 'p1').text = '{{t:t.la.nope}}'; }, /t\.la\.nope/, '文中の定理の参照（リッチ解説と同じ検査）');
lecErr(d => { d.schema = 'euclea.lecture/2'; }, /読めない形式/, '主版の違う講義は読まない');
{ const d = L0(); d.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-01', checklist: [{ item: '定義が正確か', done: true }] };
  ok(validateLecture(d, lctx).ok, '人の名前・日付・確認項目がそろえば確認済みにできる（形の上では）'); }
{ const d = L0(); d.prerequisites.push('c.la.eigenvalue'); ok(validateLecture(d, lctx).warnings.some(w => /前提の「c\.la\.eigenvalue」を本文でも ref/.test(w)), '前提にした記録を本文でも差し込むと警告'); }
ok(!('theorem' in LECTURE_BLOCK_TYPES) && !('proof' in LECTURE_BLOCK_TYPES) && ['ref', 'check', 'tool', 'practice', 'aside', 'paragraph', 'derivation', 'interactive'].every(k => k in LECTURE_BLOCK_TYPES), '講義のブロックの種類：リッチ解説から theorem・proof を除き、5 種類を足したもの');
// 講義の索引
{ const l1 = L0(), l2 = { ...L0(), id: 'l.la.test-jordan', prerequisites: ['l.la.test-eigen'] };
  const lectures = new Map([[l1.id, l1], [l2.id, l2]]);
  const IX = (order) => ({ schema: LECTURE_INDEX_SCHEMA, fields: { 'AL-08': { chapters: [{ id: 'ch.la.eigen', title: '固有値', lectures: order }] } } });
  ok(validateLectureIndex(IX([l1.id, l2.id]), { lectures, fieldKeys: C.fieldKeys }).ok, '索引：前提の講義が先にあれば通る');
  ok(validateLectureIndex(IX([l2.id, l1.id]), { lectures, fieldKeys: C.fieldKeys }).errors.some(e => /後ろ/.test(e)), '索引：前提の講義が後ろにあると誤り');
  ok(validateLectureIndex(IX([l1.id, l1.id, l2.id]), { lectures, fieldKeys: C.fieldKeys }).errors.some(e => /2 回/.test(e)), '索引：同じ講義が 2 回');
  ok(validateLectureIndex(IX([l1.id, l2.id, 'l.la.none']), { lectures, fieldKeys: C.fieldKeys }).errors.some(e => /文書がありません/.test(e)), '索引：文書の無い講義');
  ok(validateLectureIndex(IX([l1.id]), { lectures, fieldKeys: C.fieldKeys }).warnings.some(w => /索引にありません/.test(w)), '索引に無い講義は警告');
  const bad = IX([l1.id, l2.id]); bad.fields['AN-01'] = bad.fields['AL-08']; delete bad.fields['AL-08'];
  ok(validateLectureIndex(bad, { lectures, fieldKeys: C.fieldKeys }).errors.some(e => /field（AL-08）が索引の分野（AN-01）/.test(e)), '索引：講義の分野と置き場所の分野の食い違い'); }
// リッチ解説の検査は、ブロックの検査を共通にしたあとも同じ結果
for (const [pid, d] of Object.entries(C.rich)) { const r = validateRich(d, { kb: K }); ok(r.ok && r.warnings.length === 0, `リッチ解説 ${pid}：検査の結果が変わらない（誤り・警告 0）`); }
{ const d = clone(Object.values(C.rich)[0]); d.blocks[0].section = 'nope'; ok(validateRich(d).errors.some(e => /section「nope」/.test(e)), 'リッチ解説では段（section）の検査が残る'); }
{ const d = clone(Object.values(C.rich)[0]); d.blocks.push({ id: 'hx', type: 'heading', section: 'generalize', level: 2, text: '見出し' }); ok(validateRich(d).errors.some(e => /level は 3 か 4/.test(e)), 'リッチ解説の見出しは今までどおり 3・4'); }

// ---------------------------------------------------------------- 6. 相互参照
{ const r = audit(C);
  ok(r.errors.length === 0, `今のデータの相互参照・検査に誤りなし ${r.errors.slice(0, 3).join(' / ')}`);
  ok(r.links.edges.length >= 700 && r.links.unresolved.length === 0, `参照 ${r.links.edges.length} 本、解決できない参照 0`);
  const inb = inboundOf(r.links, 't.la.eigen-char-eq');
  ok(inb.some(x => x.kind === 'problem_link') && inb.every(x => x.from !== 't.la.eigen-char-eq'), '逆向きの参照（この定理を使う問題など）を計算できる'); }
{ const d = clone(C.kb); Cn(d, 'c.la.eigenvalue').relations.push({ type: 'related', to: 'c.la.gone' });
  const L = buildLinks({ kb: indexKB(d), problemIds: C.problemIds, unitField: C.unitField });
  ok(L.unresolved.some(e => e.to === 'c.la.gone' && e.kind === 'relation'), '解決できない参照を見つける（知識体系）'); }
{ const lec = L0(); lec.blocks.push({ id: 'r8', type: 'ref', ref: 'x.la.gone', show: 'card' }); lec.units.push('AL-08.u99');
  const L = buildLinks({ kb: K, lectures: new Map([[lec.id, lec]]), problemIds: C.problemIds, unitField: C.unitField });
  ok(L.unresolved.some(e => e.to === 'x.la.gone' && e.kind === 'lecture_ref') && L.unresolved.some(e => e.to === 'AL-08.u99'), '解決できない参照を見つける（講義の ref・単元）');
  ok(inboundOf(L, 'c.la.eigenvalue', ['lecture_ref']).some(x => x.from === lec.id) && inboundOf(L, 'AL-01-002', ['lecture_practice']).length === 1, '講義から記録・問題への逆向きの参照'); }
{ const d = clone(C.kb); d.examples = [X()];
  const L = buildLinks({ kb: indexKB(d), problemIds: C.problemIds });
  ok(inboundOf(L, 'c.la.diagonalization', ['example_of']).some(x => x.from === 'x.la.rotation-no-real-eigen'), '独立した反例から概念への参照'); }

console.log(`learning: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
