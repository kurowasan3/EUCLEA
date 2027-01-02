// 学習の基盤（Phase 2a）：知識体系の拡張項目・道具の指定・講義の検査・相互参照
//   node tests/learning.test.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §5・§6・§7-1・§10・§11。構造の検査が通ることは、数学的に正しいことの証明ではない。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, validateKB, validateExtensions, stepLabelRefs, orderReadiness, KB_SCHEMA, contentBasis, reviewOf, reviewedNow } from '../js/kb.js';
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
// 知識体系を書きかえて規則を確かめる検査は、確認の欄を下書きに戻した写し（KBD）で行う。
//   2027-01-02 に一部の記録へ人の確認を記録したので、確認済みの記録を書きかえると「確認のあとで内容が変わった」誤りになる（それは正しい動き）
const KBD = clone(C.kb);
for (const k of ['concepts', 'theorems', 'comparisons']) for (const r of KBD[k] || []) r.review = { status: 'draft', reviewer: null, reviewed: null };
const KD = indexKB(KBD);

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
{ const d = clone(KBD);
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
// Phase 3 で常微分方程式（wb-ode）を作ったので、設計だけの道具の例は複素関数の写像（conformal。§7-2 の 4）に替えた
ok(!T({ engine: 'conformal', f: 'z^2' }).ok && ENGINES.conformal.reserved && !ENGINES.ode, '複素関数の写像は設計だけ（まだ作らない）ので指定できない。旧 ode は wb-ode になった');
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
lecErr(d => { B(d, 'w1').tool = { engine: 'conformal' }; }, /まだ作っていません/, '作っていない道具は指定できない');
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
// Phase 2c で確認済みの条件を強めた：名前・日付・確認項目に加えて、照合値（review.basis）と、差し込む記録がすべて確認済みであること（§8 で詳しく）
{ const d = L0(); d.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-01', checklist: [{ item: '定義が正確か', done: true }] };
  const r = validateLecture(d, lctx);
  ok(!r.ok && r.errors.some(e => /照合値/.test(e)), '名前・日付・確認項目だけでは確認済みにできない（照合値が要る：Phase 2c）');
  d.review.basis = contentBasis(d);
  ok(validateLecture(d, { ...lctx, kb: KD }).errors.some(e => /差し込んでいる「c\.la\.eigenvalue」が人の確認前/.test(e)), '照合値があっても、差し込む定義が人の確認前なら確認済みにできない'); }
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

// ---------------------------------------------------------------- 7. Phase 2b：線形代数「固有値と対角化」の講義・カード・証明の練習
{
  const { validateProof, gradeOrder, gradeJustify, gradeHypothesis, orderStart, proofBasis, proofExerciseHTML, proofResultHTML, PROOF_FORMATS } = await import('../js/proofs.js');
  const { lectureHTML, learnFieldHTML, checkFeedbackHTML } = await import('../js/lecture.js');
  const { cardPageHTML, cardListHTML, panelHTML, cardKind, cardName } = await import('../js/cards.js');
  const { runChecks } = await import('../tools/rich_checks.mjs');
  const { eigen, parseMatrix } = await import('../js/linalg.js');
  const lec = C.lectures.get('l.la.eigen-diagonalization');
  // Phase 4 で、知識体系の定理の証明から練習を規則で作った（tools/gen_proofs.mjs）。Phase 2b の 3 問は変えていない
  const P2B = ['pf.la.eigen-char-eq.justify', 'pf.la.distinct-eigen-independent.order', 'pf.la.distinct-diagonalizable.hypothesis'];
  ok(C.lectures.size === 1 && lec && C.lindex && P2B.every(id => C.proofs.has(id)) && C.proofs.size > 200, `講義 1・索引・証明の練習（Phase 2b の 3 問を含む ${C.proofs.size} 問）`);
  const lv = validateLecture(lec, { kb: K, problemIds: C.problemIds, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds: new Set(C.lectures.keys()), proofIds: new Set(C.proofs.keys()) });
  ok(lv.ok && lv.warnings.length === 0, `講義が検査を通る（誤り・警告 0）${lv.errors.concat(lv.warnings).slice(0, 2).join(' / ')}`);
  ok(validateLectureIndex(C.lindex, { lectures: C.lectures, fieldKeys: C.fieldKeys }).ok, '講義の索引が検査を通る');
  const rc = runChecks(lec);
  ok(rc.length === lec.checks.length && rc.every(r => r.ok), `講義の検算 ${rc.filter(r => r.ok).length}/${lec.checks.length} が通る（${rc.filter(r => !r.ok).map(r => r.id).join('・')}）`);
  ok(rc.filter(r => r.mode === 'exact').length === 7 && rc.find(r => r.id === 'char').mode === 'points', '検算の種類：厳密 7・有理点で一致 1（数値だけの検算はない）');
  ok(lec.review.status === 'reviewed' && lec.review.reviewer === 'Mitoka' && lec.review.reviewed === '2027-01-02' && lec.provenance.author === 'ai' && lec.review.checklist.length >= 4 && lec.review.checklist.every(c => c.done === true), '講義は AI が作成し、2027-01-02 に人が確認した（確認項目はすべて済み）');
  // 定義・定理を書き写していない：知識体系の定義文・命題文・仮定の文が講義の JSON に現れない
  { const txt = JSON.stringify(lec);
    const copied = K.all.flatMap(r => [r.definition, r.statement, ...(r.hypotheses || []).map(h => h.text)].filter(x => x && x.length >= 20)).filter(x => txt.includes(JSON.stringify(x).slice(1, -1)));
    ok(copied.length === 0, `講義に知識体系の定義・命題を書き写していない（${copied.length}）`);
    ok(lec.blocks.filter(b => b.type === 'ref').length === 9 && lec.blocks.every(b => !['theorem', 'proof'].includes(b.type)), '定義・定理は ref で 9 か所差し込む'); }
  // 証明の練習
  for (const [id, p] of C.proofs) { const v = validateProof(p, { kb: K, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds: new Set(C.lectures.keys()) }); ok(v.ok && v.warnings.length === 0, `${id}：検査を通る ${v.errors.join(' / ')}`); }
  ok([...C.proofs.values()].every(p => p.provenance.author === 'ai') && [...C.proofs.values()].filter(p => p.review.status === 'reviewed').map(p => p.id).sort().join() === [...P2B].sort().join() && P2B.every(id => C.proofs.get(id).review.reviewer === 'Mitoka'), '証明の練習はすべて AI が作成。人が確認したのは Phase 2b の 3 問だけ（ほかは下書き）');
  const po = C.proofs.get('pf.la.distinct-eigen-independent.order'), pj = C.proofs.get('pf.la.eigen-char-eq.justify'), ph = C.proofs.get('pf.la.distinct-diagonalizable.hypothesis');
  // 並べ替え：依存（from）と矛盾しない並びをすべて列挙し、それがちょうど「正解」になることを確かめる
  { const t = K.resolve(po.theorem), ids = t.proof.steps.map(s => s.id);
    const perms = (a) => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));
    const topo = (ord) => t.proof.steps.every(s => (s.from || []).every(f => ord.indexOf(f) < ord.indexOf(s.id)));
    const all = perms(ids);
    ok(all.every(o => gradeOrder(po, K, o).correct === topo(o)) && all.filter(topo).length === 1, `並べ替えの採点は依存の順序と一致（全 ${all.length} 通り、正解 ${all.filter(topo).length}）`);
    ok(!gradeOrder(po, K, ['S1', 'S2', 'S3']).complete && !gradeOrder(po, K, ['S1', 'S1', 'S3', 'S4']).complete, '段が足りない・重複は「並べ終わっていない」');
    const r = gradeOrder(po, K, ['S2', 'S1', 'S3', 'S4']); ok(!r.correct && r.violations.length === 1 && r.violations[0].before === 'S1' && r.violations[0].after === 'S2', '依存に反した組（S2 が S1 の前）を示す');
    const st = orderStart(po, K); ok(st.length === 4 && !gradeOrder(po, K, st).correct && JSON.stringify(orderStart(po, K)) === JSON.stringify(st), '初めの並びは正解でなく、毎回同じ');
    // 依存が木の形（正解が複数ある）定理でも、正解をすべて受け入れる：合成の定理で確かめる
    const d = clone(C.kb); const T2 = Th(d, 't.la.distinct-diagonalizable'); T2.proof.steps[2].from = ['S1']; T2.proof.steps[3].from = ['S2', 'S3'];
    const K2 = indexKB(d), p2 = { ...po, theorem: 't.la.distinct-diagonalizable' };
    ok(gradeOrder(p2, K2, ['S1', 'S2', 'S3', 'S4']).correct && gradeOrder(p2, K2, ['S1', 'S3', 'S2', 'S4']).correct && !gradeOrder(p2, K2, ['S1', 'S2', 'S4', 'S3']).correct, '依存が分かれる証明では、正しい並びが 2 通りとも正解'); }
  // 根拠の選択
  { const right = gradeJustify(pj, K, { S2: 't.la.injective-iff-invertible', S3: 't.la.det-invertible' });
    const wrong = gradeJustify(pj, K, { S2: 't.la.det-invertible', S3: 't.la.det-invertible' });
    ok(right.correct && !wrong.correct && wrong.rows.find(r => r.step === 'S2').answers.join() === 't.la.injective-iff-invertible', '根拠の選択：正解は段の uses の定理'); }
  // 仮定の必要性：H2 を破り結論も崩れる（ジョルダン細胞・実数の回転）だけが正解。単位行列は H2 を破るが結論は成り立つ
  { const all3 = gradeHypothesis(ph, K, ['x.la.distinct-diagonalizable.jordan', 'x.la.distinct-diagonalizable.rotation']);
    ok(all3.correct, '仮定の必要性：ジョルダン細胞と回転が正解');
    const withId = gradeHypothesis(ph, K, ['x.la.distinct-diagonalizable.jordan', 'x.la.distinct-diagonalizable.rotation', 'x.la.distinct-diagonalizable.identity']);
    ok(!withId.correct && /結論は成り立つ/.test(withId.rows.find(r => r.id === 'x.la.distinct-diagonalizable.identity').why), '単位行列を選ぶと誤り（仮定は十分条件で必要条件ではない、と説明）');
    ok(!gradeHypothesis(ph, K, ['x.la.distinct-diagonalizable.jordan']).correct, '正解の一部だけでは誤り'); }
  // 採点の根拠（証明の構造）が変わったら止める
  { const d = clone(C.kb); Th(d, 't.la.distinct-eigen-independent').proof.steps[2].from = ['S2'];
    const v = validateProof(po, { kb: indexKB(d) }); ok(!v.ok && v.errors.some(e => /証明の構造が、練習を作ったときと変わりました/.test(e)), '定理の証明の構造が変わると、練習は検査で止まる（見直しが要る）');
    const d2 = clone(C.kb); Th(d2, 't.la.distinct-diagonalizable').failures[2].violates = ['H2'];
    ok(!validateProof(ph, { kb: indexKB(d2) }).ok, '仮定が破れる例の記録が変わっても止まる'); }
  ok(!validateProof({ ...po, format: 'flaw', id: 'pf.la.distinct-eigen-independent.flaw' }, { kb: K }).ok, '誤りの発見（flaw）はまだ作らない');
  ok(validateProof({ ...po, review: { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02' } }, { kb: KD }).errors.some(e => /定理 .* が人の確認前/.test(e)), '定理が人の確認前なら、練習だけを確認済みにできない');
  ok(validateProof({ ...pj, options: ['t.la.det-multiplicative', 't.la.rank-nullity', 't.la.det-invertible'] }, { kb: K }).errors.some(e => /段 S2 の正解/.test(e)), '根拠の選択：正解が選択肢に無いと誤り');
  ok(validateProof({ ...ph, options: ['x.la.distinct-diagonalizable.jordan', 'x.la.distinct-diagonalizable.rotation'] }, { kb: K }).errors.some(e => /すべて正解/.test(e)), '仮定の必要性：選択肢がすべて正解だと区別を問えない');
  // 知識体系に付けた ID・単元・比較
  { const it = K.resolveAny('x.la.distinct-diagonalizable.identity');
    ok(it && it.inline && it.kind === 'misconception' && cardKind(it) === '誤解しやすい点' && cardKind(K.resolveAny('x.la.distinct-diagonalizable.jordan')) === '仮定が破れる例', '例の種類：単位行列は「誤解しやすい点」、ジョルダン細胞は「仮定が破れる例」（元の記録の kind を保つ）');
    ok(cardName(K, it) === '固有値がすべて異なる行列は対角化可能の誤解しやすい点', '名前の無い例は親の名前から');
    const m = K.resolveAny('m.la.diagonalizable-cases');
    const facts = { 'x.la.diagonalization.a': '4 1; 2 3', 'x.la.distinct-diagonalizable.identity': '1 0; 0 1', 'x.la.distinct-diagonalizable.jordan': '2 1; 0 2' };
    const rows = Object.fromEntries(m.aspects.map(a => [a.name, a.values]));
    const okFacts = Object.entries(facts).every(([id, src]) => {
      const e = eigen(parseMatrix(src)), geo = e.values.reduce((s, v) => s + v.geom, 0), dg = e.diag.ok;
      return rows['固有空間の次元の和'][id].endsWith(`${geo}$`) && rows['実数の範囲で対角化できるか'][id].startsWith(dg ? 'できる' : 'できない');
    });
    ok(okFacts, '比較の表の「固有空間の次元の和」「対角化できるか」は厳密な計算（linalg.js）と一致');
    ok(['c.la.eigenvalue', 'c.la.char-poly', 't.la.eigen-char-eq', 't.la.distinct-eigen-independent'].every(id => K.resolve(id).units.join() === 'AL-08.u10') && ['c.la.diagonalization', 't.la.distinct-diagonalizable'].every(id => K.resolve(id).units.join() === 'AL-08.u11'), '単元を付けたのは固有値・対角化の 6 件'); }
  // 表示
  { const L = { K, proofs: C.proofs, problemTitle: () => '' };
    const h = lectureHTML(lec, L);
    ok((h.match(/data-ref="/g) || []).length === 9 && (h.match(/data-check="/g) || []).length === 4 && h.includes('href="#wb=lin:') && h.includes('data-block="w1"'), `講義の HTML：差し込み 9・理解度チェック 4・ワークベンチへのリンク・教材`);
    // 2027-01-02 に人の確認を記録した（Mitoka）。確認済みの表示と「図・数値は証明ではない」
    ok(lec.review.status === 'reviewed' && h.includes(`${lec.review.reviewer} が ${lec.review.reviewed} に確認しました`) && !h.includes('人による確認はまだです') && /証明ではありません/.test(h), '講義：確認者と日付を出し、「図・数値は証明ではない」を出す');
    ok(!/<script/i.test(h) && !h.includes('undefined'), '講義の HTML に script・undefined がない');
    const fb = checkFeedbackHTML(lec, lec.blocks.find(b => b.id === 'q1'), false); ok(/正しくない/.test(fb) && /実数の固有値はない/.test(fb), '選択の答え合わせ：正解の選択肢と説明を出す');
    ok(/模範の答え/.test(checkFeedbackHTML(lec, lec.blocks.find(b => b.id === 'q4'), null)), '自己採点：模範の答えを出す');
    const cp = cardPageHTML(K, 't.la.distinct-diagonalizable', { inbound: (id, kinds) => inboundOf(buildLinks({ kb: K, lectures: C.lectures, proofs: C.proofs }), id, kinds), proofsFor: (id) => [...C.proofs.values()].filter(p => p.theorem === id).map(p => ({ id: p.id, title: p.title, formatName: PROOF_FORMATS[p.format] })), lectureTitle: (x) => C.lectures.get(x).title });
    ok(cp.includes('#lecture=l.la.eigen-diagonalization') && cp.includes('#proof=pf.la.distinct-diagonalizable.hypothesis') && cp.includes('#theorem=t.la.distinct-diagonalizable') && (cp.match(/#card=x\.la\.distinct-diagonalizable\./g) || []).length === 3, 'カード：講義・練習・詳しいページ・例のカードへのリンク');
    const cl = cardListHTML(K, 'AL-08', { units: [{ id: 'AL-08.u10', name: '固有値・固有空間' }, { id: 'AL-08.u11', name: '対角化可能性の判定' }] });
    ok(/固有値・固有空間<span class="muted small">（4）/.test(cl) && /対角化可能性の判定<span class="muted small">（3）/.test(cl) && /単元をまだ決めていないカード/.test(cl), 'カードの一覧：単元ごと（u10 に 4・u11 に 3、ほかは単元未定）');
    for (const p of C.proofs.values()) { const x = proofExerciseHTML(p, K); ok(x.includes('data-grade') && (p.review.status === 'reviewed' ? /人が確認しました/.test(x) && !/人による確認はまだ/.test(x) : /人による確認はまだ/.test(x)), `${p.id}：答え合わせのボタンと確認状態（${p.review.status}）`); }
    { const pd = clone(po); pd.review = { status: 'draft', reviewer: null, reviewed: null }; ok(/人による確認はまだ/.test(proofExerciseHTML(pd, K)), '下書きの練習には「人による確認はまだ」'); }
    const xo = proofExerciseHTML(po, K); ok((xo.match(/data-move="-1"/g) || []).length === 4 && !/S\d/.test(xo.replace(/data-step="S\d"/g, '').replace(/kb-hid">H\d/g, '')), '並べ替え：4 段に上へ・下へのボタン、段の番号は表示しない');
    ok(/正しい/.test(proofResultHTML(po, K, gradeOrder(po, K, ['S1', 'S2', 'S3', 'S4']))), '採点の結果の表示');
    const lf = learnFieldHTML('AL-08', { index: C.lindex, lectures: C.lectures, proofs: C.proofs, cardCount: 32 });
    const nAL = [...C.proofs.values()].filter(p => p.field === 'AL-08').length;
    ok(lf.includes('#lecture=l.la.eigen-diagonalization') && (lf.match(/#proof=/g) || []).length === nAL && lf.includes('#cards=AL-08') && lf.includes('#units=AL-08'), `分野の学ぶページ：講義・練習 ${nAL}（定理ごと）・カード・問題演習への入口`); }
  // アプリ用データ（data/learn.json）が content と一致
  { const d = J('data/learn.json');
    ok(d.schema === 'euclea.learn/1' && d.dataVersion === J('data/index.json').dataVersion, 'data/learn.json の形と版');
    ok(JSON.stringify(d.lectures['l.la.eigen-diagonalization']) === JSON.stringify(lec) && Object.keys(d.proofs).length === C.proofs.size && JSON.stringify(d.index) === JSON.stringify(C.lindex), 'data/learn.json は content の講義・索引・練習と同じ');
    const kb = J('data/kb.json'); ok(kb.comparisons && kb.comparisons.length === 1 && kb.comparisons[0].id === 'm.la.diagonalizable-cases', 'data/kb.json に比較が入る'); }
}

// ---------------------------------------------------------------- 8. Phase 2c：人による確認の記録（照合値・依存・確認のシートと記録の道具）
{
  const LR = await import('../tools/learn_review.mjs');
  const { validateProof } = await import('../js/proofs.js');
  const { lectureHTML } = await import('../js/lecture.js');
  const os = await import('os');
  // 規則の検査は、範囲を下書きに戻した写しで行う（2027-01-02 に本物のデータへ人の確認を記録したので、データの今の状態に依らないようにする）
  const DRAFT = (r) => { const x = clone(r); x.review = { status: 'draft', reviewer: null, reviewed: null, ...(r.review && r.review.checklist ? { checklist: r.review.checklist.map(c => ({ item: c.item, done: false })) } : {}) }; return x; };
  const kb0 = clone(C.kb); for (const k of ['concepts', 'theorems', 'comparisons']) kb0[k] = (kb0[k] || []).map(DRAFT);
  const K0 = indexKB(kb0);
  // 照合値：キーの順に依らない。内容が変われば変わる。確認の欄・分類・置き場所では変わらない
  const r0 = clone(K0.resolve('t.la.eigen-char-eq')); delete r0.type;
  const shuffled = Object.fromEntries(Object.entries(r0).reverse());
  ok(contentBasis(r0) === contentBasis(shuffled) && /^[0-9a-f]{16}$/.test(contentBasis(r0)), '照合値はキーの順に依らない 16 桁');
  ok(contentBasis({ ...r0, review: { status: 'reviewed' }, fields: ['AN-01'], units: [], techniques: [] }) === contentBasis(r0), '確認の欄・分類（fields・units・techniques）では照合値は変わらない');
  ok(contentBasis({ ...r0, statement: r0.statement + ' ' }) !== contentBasis(r0) && contentBasis({ ...r0, proof: { ...r0.proof, steps: r0.proof.steps.slice(1) } }) !== contentBasis(r0), '命題・証明が変われば照合値が変わる');
  // content/ と data/ で照合値が同じ（記録の道具は content を、アプリの検査は data を読む）
  { const LC = LR.loadContent(); let same = true;
    for (const k of ['concept', 'theorem', 'comparison']) for (const r of LC.kbRaw[k].records) if (contentBasis(r) !== contentBasis(K.resolveAny(r.id))) same = false;
    const D = J('data/learn.json');
    for (const [id, l] of LC.lectures) if (contentBasis(l) !== contentBasis(D.lectures[id])) same = false;
    for (const [id, p] of LC.proofs) if (contentBasis(p) !== contentBasis(D.proofs[id])) same = false;
    ok(same, 'content/ と data/ の照合値が、概念・定理・比較・講義・練習のすべてで一致'); }
  // 状態：draft・stale・reviewed
  const rv = (r, extra = {}) => ({ ...r, review: { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', ...extra } });
  ok(reviewOf(r0) === 'draft' && reviewOf(rv(r0)) === 'stale' && reviewOf(rv(r0, { basis: 'x' })) === 'stale' && reviewOf(rv(r0, { basis: contentBasis(r0) })) === 'reviewed', '確認の状態：下書き・照合値なし／違う（stale）・確認済み');
  // 知識体系：照合値が無い確認済みは警告（今までの形は壊さない）。違えば誤り。下書きに照合値は誤り
  const T = (d, id) => d.theorems.find(r => r.id === id), Cc = (d, id) => d.concepts.find(r => r.id === id);
  { const d = clone(kb0); Object.assign(T(d, 't.la.eigen-char-eq').review, { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02' });
    const v = validateKB(d, ctx); ok(v.ok && v.warnings.some(w => /t\.la\.eigen-char-eq：確認の照合値/.test(w)), '照合値の無い確認済みは、誤りでなく警告（今までの形と互換）');
    T(d, 't.la.eigen-char-eq').review.basis = '0000000000000000';
    ok(validateKB(d, ctx).errors.some(e => /t\.la\.eigen-char-eq：確認のあとで内容が変わりました/.test(e)), '照合値が今の内容と違えば誤り'); }
  { const d = clone(kb0); T(d, 't.la.eigen-char-eq').review.basis = 'abc'; ok(validateKB(d, ctx).errors.some(e => /draft なのに.*照合値/.test(e)), '下書きに照合値があれば誤り'); }
  // 確認済みの知識体系を作る（講義の範囲をすべて確認済みにした写し）
  const LC = LR.loadContent(), scope = LR.scopeOf(LC, 'l.la.eigen-diagonalization');
  ok(scope.length === 11 && scope[scope.length - 1].id === 'l.la.eigen-diagonalization' && scope.filter(e => e.kind === 'proof').length === 3 && scope.filter(e => e.kind === 'comparison').length === 1 && scope.filter(e => e.kind === 'concept').length === 3 && scope.filter(e => e.kind === 'theorem').length === 3, '確認の範囲：概念 3・定理 3・比較 1・練習 3・講義（最後）');
  { const log = J('content/quality/learn-review.json');
    ok(scope.every(e => e.state === 'reviewed' && log.entries.some(x => x.id === e.id && x.result === 'ok' && x.basis === e.basis && x.reviewer === e.record.review.reviewer)), '2027-01-02 に記録した範囲の 11 項目はすべて確認済みで、照合値が今の内容と確認の履歴に合う'); }
  const kbRev = clone(kb0);
  for (const e of scope.filter(e => ['concept', 'theorem'].includes(e.kind))) { const r = (e.kind === 'concept' ? Cc : T)(kbRev, e.id); r.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', basis: contentBasis(r) }; }
  const Krev = indexKB(kbRev);
  ok(validateKB(kbRev, ctx).ok && reviewedNow(Krev, 't.la.eigen-char-eq') && reviewedNow(Krev, 'x.la.eigen-char-eq.rotation') && !reviewedNow(Krev, 'm.la.diagonalizable-cases'), '確認済みの写し：中の例は属する定理の確認で決まる。比較は別に確認が要る');
  // 比較：比べる項目が確認前なら確認済みにできない
  { const d = clone(kb0); const m = d.comparisons[0]; m.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', basis: contentBasis(m) };
    ok(validateKB(d, ctx).errors.some(e => /比べている「x\.la\.diagonalization\.a」が人の確認前/.test(e)), '比較：比べる例の定理・概念が確認前なら確認済みにできない');
    const d2 = clone(kbRev); const m2 = d2.comparisons[0]; m2.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', basis: contentBasis(m2) };
    ok(validateKB(d2, ctx).ok, '比較：比べる項目が確認済みなら確認済みにできる'); }
  // 講義：照合値と依存
  { const lec = clone(C.lectures.get('l.la.eigen-diagonalization'));
    const d2 = clone(kbRev); const m2 = d2.comparisons[0]; m2.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', basis: contentBasis(m2) };
    const K2 = indexKB(d2), c2 = { ...lctx, kb: K2, lectureIds: new Set([lec.id]), proofIds: new Set(C.proofs.keys()) };
    lec.review = { ...lec.review, status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', checklist: lec.review.checklist.map(c => ({ ...c, done: true })), basis: contentBasis(lec) };
    const v = validateLecture(lec, c2); ok(v.ok, `講義：照合値があり、差し込む記録がすべて確認済みなら確認済みにできる ${v.errors.slice(0, 2).join(' / ')}`);
    ok(validateLecture(lec, { ...c2, kb: Krev }).errors.some(e => /r9：差し込んでいる「m\.la\.diagonalizable-cases」/.test(e)), '講義：比較が確認前なら確認済みにできない');
    const lec2 = clone(lec); lec2.blocks.find(b => b.id === 'p2').text += '（追記）';
    ok(validateLecture(lec2, c2).errors.some(e => /確認のあとで講義の内容が変わりました/.test(e)), '講義：確認のあとで本文を変えると誤り（確認し直す）');
    const lec3 = clone(lec); lec3.units = ['AL-08.u10']; ok(validateLecture(lec3, c2).ok, '講義：単元（分類）を変えても確認はそのまま');
    const lec4 = clone(lec); delete lec4.review.basis; ok(validateLecture(lec4, c2).errors.some(e => /照合値/.test(e)), '講義：照合値の無い確認済みは誤り（新しい形式なので警告にしない）');
    ok(lectureHTML(lec, { K: K2, proofs: C.proofs, problemTitle: () => '' }).includes('島田 が 2027-01-02 に確認しました') && !lectureHTML(lec, { K: K2, proofs: C.proofs, problemTitle: () => '' }).includes('人による確認はまだ'), '講義：確認済みなら、確認者と日付を出し「確認はまだ」を出さない'); }
  // 証明の練習：定理が確認済み（照合値も）で、練習の照合値があること
  { const p = clone(C.proofs.get('pf.la.distinct-diagonalizable.hypothesis'));
    p.review = { status: 'reviewed', reviewer: '島田', reviewed: '2027-01-02', basis: contentBasis(p) };
    ok(validateProof(p, { kb: K0 }).errors.some(e => /定理 t\.la\.distinct-diagonalizable が人の確認前/.test(e)), '練習：定理が確認前なら確認済みにできない');
    ok(validateProof(p, { kb: Krev }).ok, '練習：定理が確認済みで、照合値があれば確認済みにできる');
    const p2 = clone(p); p2.hints = ['別のヒント']; ok(validateProof(p2, { kb: Krev }).errors.some(e => /確認のあとで練習の内容が変わりました/.test(e)), '練習：確認のあとでヒントを変えると誤り'); }
  // 確認のシート：範囲のすべての項目・照合値・AI の事前分析を載せない・文中の参照を読める形に
  { const sm = LR.sheetMarkdown(LC, 'l.la.eigen-diagonalization', scope), sc = LR.sheetCSV(scope);
    ok(scope.every(e => sm.includes('`' + e.id + '`') && sm.includes(e.basis) && sc.includes(`${e.id},`)), 'シート：範囲の 11 項目すべてに ID と照合値');
    ok(!/\{\{/.test(sm) && !/undefined|\bnull\b/.test(sm), 'シート：文中の参照が置き換わり、undefined・null がない');
    ok(/正解（この段の根拠にある定理）：正方行列の単射・全射・正則/.test(sm) && /正解でない：`x\.la\.distinct-diagonalizable\.identity`/.test(sm) && /S1 → S2、S1・S2 → S3、S3 → S4/.test(sm), 'シート：練習の採点（根拠・仮定・並べ替えの依存）を、採点と同じ規則で載せる');
    ok(LR.parseCSV(sc)[0].join() === 'ID,種類,名前,照合値,確認者,確認日,判定,メモ' && LR.parseCSV(sc).length === 12, '記入用の CSV：見出しと 11 行'); }
  // 記入済みの CSV の検査
  { const today = new Date().toISOString().slice(0, 10);
    const mk = (f) => { const rows = LR.parseCSV(LR.sheetCSV(scope)); for (const r of rows.slice(1)) { r[4] = '島田'; r[5] = today; r[6] = 'OK'; f && f(r); } return rows.map(r => r.map(c => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n'); };
    const chk = (f) => LR.checkRows(LC, mk(f));
    const all = chk(); ok(all.errors.length === 0 && all.rows.length === 11 && all.rows.every(r => r.result === 'ok'), `すべて OK の CSV は通る ${all.errors.slice(0, 2).join(' / ')}`);
    const has = (f, re, msg) => { const r = chk(f); ok(r.errors.some(e => re.test(e)), `${msg}（${r.errors[0] || '誤りなし'}）`); };
    has(r => { if (r[0] === 'c.la.char-poly') r[4] = 'Claude'; }, /AI は確認者/, 'AI は確認者にできない');
    has(r => { if (r[0] === 'c.la.char-poly') r[4] = 'a@example.com'; }, /メールアドレス/, '確認者にメールアドレスは書かない');
    has(r => { if (r[0] === 'c.la.char-poly') r[5] = '2027-02-30'; }, /実在する日付/, '実在しない確認日');
    has(r => { if (r[0] === 'c.la.char-poly') r[5] = '2099-01-01'; }, /未来/, '未来の確認日');
    has(r => { if (r[0] === 'c.la.char-poly') r[6] = '要修正'; }, /メモ/, '要修正にはメモが要る');
    has(r => { if (r[0] === 'c.la.char-poly') r[6] = 'たぶん'; }, /判定は OK・要修正・未確認/, '判定の値');
    has(r => { if (r[0] === 'c.la.char-poly') r[3] = '0000000000000000'; }, /シートを作ったあとで内容が変わりました/, 'シートのあとで内容が変わった行は記録しない');
    has(r => { if (r[0] === 't.la.distinct-diagonalizable') r[6] = '未確認'; }, /t\.la\.distinct-diagonalizable が OK でない.*講義を OK として記録できません/, '差し込む定理が未確認なら講義を OK にできない');
    has(r => { if (r[0] === 't.la.distinct-diagonalizable') { r[6] = '要修正'; r[7] = 'H2 の書き方'; } }, /証明の練習を OK として記録できません/, '定理が要修正なら、その練習を OK にできない');
    const part = chk(r => { if (r[0] === 'l.la.eigen-diagonalization' || r[0].startsWith('pf.') || r[0].startsWith('m.')) r[6] = ''; });
    ok(part.errors.length === 0 && part.rows.filter(r => r.result === 'ok').length === 6, '定義・定理だけを OK にし、残りを空欄（未確認）にする記入は通る');
    // 記録（写しのリポジトリで）：OK の項目が確認済みになり、履歴が残り、検査が通る。要修正は下書きのまま
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-lr-'));
    for (const d of ['content/knowledge', 'content/lectures', 'content/proofs']) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true });
    // 写しの範囲を下書きに戻してから記録する（本物のデータは記録済み）
    { const W = (f, fn) => { const p = path.join(tmp, f), d = JSON.parse(fs.readFileSync(p, 'utf8')); fn(d); fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n'); };
      for (const f of ['content/knowledge/concepts.json', 'content/knowledge/theorems.json', 'content/knowledge/comparisons.json', 'content/proofs/AL-08.json']) W(f, d => { d.records = d.records.map(r => scope.some(e => e.id === r.id) ? DRAFT(r) : r); });
      W('content/lectures/AL-08/l.la.eigen-diagonalization.json', d => { d.review = DRAFT(d).review; }); }
    const TC = LR.loadContent(tmp);
    ok(LR.scopeOf(TC, 'l.la.eigen-diagonalization').every(e => e.state === 'draft'), '写し：範囲を下書きに戻した');
    const txt = mk(r => { if (r[0] === 'pf.la.eigen-char-eq.justify') { r[6] = '要修正'; r[7] = 'ヒント 2 の言い方'; } });
    const res = LR.checkRows(TC, txt); ok(res.errors.length === 0, `記録する CSV の検査 ${res.errors.slice(0, 2).join(' / ')}`);
    const files = LR.applyRows(TC, res.rows);
    ok(files.includes('content/quality/learn-review.json') && files.some(f => f.startsWith('content/lectures/')), '記録で書きかえるのは各記録の review と、確認の履歴');
    const A = LR.loadContent(tmp), sA = LR.scopeOf(A, 'l.la.eigen-diagonalization');
    ok(sA.filter(e => e.state === 'reviewed').length === 10 && sA.find(e => e.id === 'pf.la.eigen-char-eq.justify').state === 'draft', '記録のあと：OK の 10 項目が確認済み、要修正の 1 項目は下書きのまま');
    const log = JSON.parse(fs.readFileSync(path.join(tmp, 'content/quality/learn-review.json'), 'utf8'));
    ok(log.schema === 'euclea.quality.learn-review/1' && log.entries.length === 11 && log.entries.find(e => e.result === 'fix').memo === 'ヒント 2 の言い方', '確認の履歴：OK・要修正の 11 件（要修正はメモつき）');
    const kbA = { schema: KB_SCHEMA, concepts: A.kbRaw.concept.records, theorems: A.kbRaw.theorem.records, links: C.kb.links, comparisons: A.kbRaw.comparison.records };
    const KA = indexKB(kbA);
    ok(validateKB(kbA, ctx).ok && validateLecture(A.lectures.get('l.la.eigen-diagonalization'), { ...lctx, kb: KA, lectureIds: new Set(A.lectures.keys()), proofIds: new Set(A.proofs.keys()) }).ok && [...A.proofs.values()].every(p => validateProof(p, { kb: KA }).ok), '記録のあとの知識体系・講義・練習が検査を通る');
    const other = ['content/knowledge/concepts.json', 'content/knowledge/theorems.json'].every(f => { const a = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).records, b = JSON.parse(fs.readFileSync(path.join(tmp, f), 'utf8')).records; return a.every((r, i) => scope.some(e => e.id === r.id) ? contentBasis(r) === contentBasis(b[i]) : JSON.stringify(r) === JSON.stringify(b[i])); });
    ok(other, '範囲の外の概念・定理は 1 バイトも変わらない');
    ok(LR.checkRows(LR.loadContent(tmp), txt).errors.some(e => /シートを作ったあと/.test(e)) === false, '同じ CSV をもう一度検査しても、内容は変わっていないので照合値は合う（review は照合値に入らない）');
    fs.rmSync(tmp, { recursive: true, force: true }); }
}

console.log(`learning: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
