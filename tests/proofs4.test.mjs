// 証明・導出の練習を全定理に（Phase 4）：練習の数と形式、採点の正しさ、段の表示用の文、選択肢の規則、空欄補充・自力で記述
//   node tests/proofs4.test.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §8・§14「証明の練習」・§21。構造の検査・採点の検査が通ることは、数学的に正しいことの証明ではない（練習はすべて人の確認前）。
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { indexKB, orderReadiness, stepLabelRefs } from '../js/kb.js';
import { validateProof, gradeOrder, gradeJustify, gradeHypothesis, gradeBlank, gradeWrite, writePoints, orderStart, proofExerciseHTML, proofResultHTML, PROOF_FORMATS, RESERVED_FORMATS } from '../js/proofs.js';
import { loadContent } from '../tools/link_audit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };

const C = loadContent(), K = indexKB(C.kb);
const T = K.all.filter(r => r.type === 'theorem');
const P = [...C.proofs.values()];
const ctx = { kb: K, fieldKeys: C.fieldKeys, unitField: C.unitField, lectureIds: new Set(C.lectures.keys()) };
const by = (fmt) => P.filter(p => p.format === fmt);
const theoremUses = (s) => (s.uses || []).map(u => K.resolve(u)).filter(r => r && r.type === 'theorem').map(r => r.id);

// ---------------------------------------------------------------- 1. 数と形式
ok(T.length === 57 && T.every(t => P.some(p => p.theorem === t.id)), `57 定理すべてに練習がある（${new Set(P.map(p => p.theorem)).size} 定理）`);
ok(T.filter(t => t.proof.steps.length >= 2).every(t => P.some(p => p.theorem === t.id && p.format === 'write')), '段が 2 つ以上の定理すべてに「自力で記述」');
ok(T.filter(t => orderReadiness(t).eligible).every(t => P.some(p => p.theorem === t.id && p.format === 'order')) && T.filter(t => orderReadiness(t).eligible).length === 56, '並べ替えに使える 56 定理すべてに「段の並べ替え」');
ok(T.filter(t => t.proof.steps.some(s => theoremUses(s).length)).length === by('justify').length + T.filter(t => t.proof.steps.some(s => theoremUses(s).length) && !P.some(p => p.theorem === t.id && p.format === 'justify')).length && by('justify').length >= 46, `根拠に定理を挙げた段のある定理に「根拠の選択」（${by('justify').length}）`);
ok(by('hypothesis').length >= 54 && by('blank').length >= 6, `仮定の必要性 ${by('hypothesis').length}・空欄補充 ${by('blank').length}`);
ok(P.every(p => validateProof(p, ctx).ok), `すべての練習（${P.length}）が検査を通る`);
ok(new Set(P.map(p => p.id)).size === P.length && P.every(p => p.field === K.resolve(p.theorem).fields[0]), 'ID は重複せず、置き場所は定理の主分類');
ok(Object.keys(PROOF_FORMATS).join() === 'order,justify,hypothesis,blank,write' && Object.keys(RESERVED_FORMATS).join() === 'flaw', '形式は 5 つ、誤りの発見（flaw）はまだ作らない');
{ const x = { ...P[0], id: P[0].id.replace(/\.[a-z]+$/, '.flaw'), format: 'flaw' }; ok(validateProof(x, ctx).errors.some(e => /まだ作っていません/.test(e)), '誤りの発見は指定できない'); }
// 規則で作った練習は AI 作成・人の確認前。人が確認したのは Phase 2b の 3 問だけで、1 バイトも変えていない
{ const P2B = ['pf.la.eigen-char-eq.justify', 'pf.la.distinct-eigen-independent.order', 'pf.la.distinct-diagonalizable.hypothesis'];
  ok(P.filter(p => p.review.status === 'reviewed').map(p => p.id).sort().join() === [...P2B].sort().join() && P.filter(p => !P2B.includes(p.id)).every(p => p.review.status === 'draft' && !p.review.reviewer && p.provenance.author === 'ai' && /gen_proofs/.test(p.provenance.method || '')), '規則で作った練習はすべて下書き（方法つき）、確認済みは Phase 2b の 3 問だけ');
  const log = J('content/quality/learn-review.json');
  ok(P2B.every(id => log.entries.some(e => e.id === id && e.basis === C.proofs.get(id).review.basis)), 'Phase 2b の 3 問の照合値は、確認の記録と一致（変えていない）'); }
// 作る道具は、足りないものだけを足す（もう一度動かしても何も足さない）
{ const out = execFileSync('node', [path.join(root, 'tools/gen_proofs.mjs'), '--check'], { encoding: 'utf8' });
  ok(/付けた id：0\s+足した練習：0/.test(out), `練習を作る道具はべき等（${out.trim()}）`); }

// ---------------------------------------------------------------- 2. 段の表示用の文（display）
{ const withD = T.flatMap(t => t.proof.steps.filter(s => s.display).map(s => [t, s]));
  ok(withD.length === 67 && withD.every(([, s]) => stepLabelRefs({ text: s.display }).length === 0), `表示用の文 ${withD.length} 段に段の番号がない`);
  // 表示用の文の式は、同じ定理の記録（命題・仮定・結論・証明の段）のどこかにある式だけ（言葉を言い換えただけで、新しい式を作っていない）
  const segs = (s) => [...String(s).matchAll(/\$[^$]*\$/g)].map(m => m[0]);
  // 式の一部として現れていればよい（例：S1 の等式の左辺）。記録の式をそのまま書けない言い換えは、理由を添えてここに挙げる
  const RESTATED = {
    't.sr.termwise-diff S5': ['$r<R$'],                               // S1 の |x−c| < r < ρ < R から
    't.an.chain-rule S4': ["$\\varphi(g(x))\\to f'(b)$"],              // S3 の φ(g(x)) → φ(b) = f′(b) から
  };
  const bad2 = withD.filter(([t, s]) => { const pool = [t.statement, t.conclusion, ...(t.hypotheses || []).map(h => h.text), ...t.proof.steps.flatMap(x => [x.text, x.tex || ''])].join(' '); return segs(s.display).some(m => !pool.includes(m.slice(1, -1)) && !(RESTATED[`${t.id} ${s.id}`] || []).includes(m)); });
  ok(bad2.length === 0, `表示用の文の式は、定理の記録の式（の一部）か、理由を挙げた言い換えだけ ${bad2.map(([t, s]) => t.id + ' ' + s.id).join(' / ')}`);
  ok(withD.every(([, s]) => segs(s.text).every(m => s.display.includes(m) || /S\d/.test(m) === false)), '元の文の式は、表示用の文でも消えていない（番号の言い換えで式を落としていない）');
  { const L = C.proofs.get('pf.an.leibniz-integral-rule.order'), h = proofExerciseHTML(L, K);
    ok(K.resolve(L.theorem).proof.steps.filter(s => s.tex).every(s => h.includes(s.tex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))), '段の別行の式（tex）も練習の画面に出す（ライプニッツの公式の等式）'); }
  const eg = K.resolve('t.la.eigen-char-eq'); ok(!eg.proof.steps.some(s => s.display) && !orderReadiness(eg).eligible, '人が確認した定理（固有値と固有方程式）には表示用の文を足していない（確認を無効にしないため）'); }

// ---------------------------------------------------------------- 3. 並べ替え：依存に反しない並びをすべて正解にする
{ let checked = 0, perms = 0, allOk = true;
  const permute = (a) => a.length <= 1 ? [a] : a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));
  for (const p of by('order')) {
    const t = K.resolve(p.theorem), steps = t.proof.steps.filter(s => !(p.given || []).includes(s.id));
    if (steps.length > 7) continue;
    const from = new Map(t.proof.steps.map(s => [s.id, s.from || []]));
    for (const seq of permute(steps.map(s => s.id))) {
      const full = [...(p.given || []), ...seq], pos = new Map(full.map((id, i) => [id, i]));
      const topo = full.every(id => from.get(id).every(f => pos.get(f) < pos.get(id)));
      if (gradeOrder(p, K, seq).correct !== topo) allOk = false;
      perms++;
    }
    checked++;
  }
  ok(allOk && checked === by('order').length, `並べ替えの採点は、依存（from）の位相的順序とちょうど一致（${checked} 問・${perms} 通りの並びを列挙）`);
  ok(by('order').every(p => !gradeOrder(p, K, orderStart(p, K)).correct && gradeOrder(p, K, K.resolve(p.theorem).proof.steps.map(s => s.id)).correct), '初めの並びは正解でなく、証明の順は正解');
  ok(by('order').filter(p => K.resolve(p.theorem).proof.steps.length >= 6).every(p => (p.given || []).length === 1), '段が 6 つ以上の証明は、最初の段を固定して見せる'); }

// ---------------------------------------------------------------- 4. 根拠の選択：正解と紛らわしい候補の規則
{ const usesOf = new Map(T.map(t => [t.id, new Set(t.proof.steps.flatMap(theoremUses))]));
  const clo = (id, dir) => { const out = new Set(), st = [id]; while (st.length) { const x = st.pop(); const nx = dir === 'down' ? [...(usesOf.get(x) || [])] : T.filter(t => usesOf.get(t.id).has(x)).map(t => t.id); for (const y of nx) if (!out.has(y)) { out.add(y); st.push(y); } } return out; };
  let okAll = true, okGrade = true;
  for (const p of by('justify')) {
    const t = K.resolve(p.theorem), right = new Set(p.targets.flatMap(x => theoremUses(t.proof.steps.find(s => s.id === x))));
    const distract = p.options.filter(o => !right.has(o));
    const usedHere = new Set(t.proof.steps.flatMap(theoremUses));
    const related = new Set([...right].flatMap(r => [...clo(r, 'down'), ...clo(r, 'up')]));
    if (p.id !== 'pf.la.eigen-char-eq.justify' && !distract.every(d => !usedHere.has(d) && !related.has(d) && d !== t.id)) okAll = false;
    for (const x of p.targets) {
      const s = t.proof.steps.find(y => y.id === x), rs = theoremUses(s);
      if (!gradeJustify(p, K, { [x]: rs[0] }).rows.find(r => r.step === x).correct) okGrade = false;
      for (const d of distract) if (gradeJustify(p, K, { [x]: d }).rows.find(r => r.step === x).correct) okGrade = false;
    }
  }
  ok(okAll, '紛らわしい候補は、この証明で使わず、正解の定理と「使う・使われる」の関係（推移的に）にない定理だけ（Phase 2b の 1 問を除く）');
  ok(okGrade, '根拠の選択：正解の定理は正解、紛らわしい候補はどの段でも正解にならない');
  ok(by('justify').every(p => { const t = K.resolve(p.theorem), right = new Set(p.targets.flatMap(x => theoremUses(t.proof.steps.find(s => s.id === x)))); return p.options.length >= 3 && p.targets.length <= 3 && p.options.filter(o => !right.has(o)).length <= Math.max(0, 4 - right.size) + (p.id === 'pf.la.eigen-char-eq.justify' ? 1 : 0); }), '選択肢は 3 つ以上、問う段は 3 つまで。紛らわしい候補は選択肢が 4 つになるまで（正解が多いときは足さない）'); }

// ---------------------------------------------------------------- 5. 仮定の必要性：「その仮定だけを破る例」だけが正解
{ let okAll = true;
  for (const p of by('hypothesis')) {
    const t = K.resolve(p.theorem);
    const all = [...(t.failures || []), ...(t.examples || []).map(e => ({ ...e, violates: [], kind: 'example' }))];
    const right = p.options.filter(o => { const x = all.find(y => y.id === o); return x && (x.violates || []).length === 1 && x.violates[0] === p.drop && x.kind !== 'misconception' && x.kind !== 'example'; });
    if (!right.length || right.length === p.options.length) okAll = false;
    if (!gradeHypothesis(p, K, right).correct || gradeHypothesis(p, K, p.options).correct || gradeHypothesis(p, K, []).correct) okAll = false;
  }
  ok(okAll, `仮定の必要性（${by('hypothesis').length} 問）：正解だけを選ぶと正解、全部・何も選ばないと正解でない。正解でない選択肢が必ずある`);
  // 2 つ以上の仮定を破る例は、drop だけの必要性を示さないので正解にしない（Phase 4 で強めた規則）
  const L = K.resolve('t.an.leibniz-integral-rule'), multi = L.failures.find(f => (f.violates || []).length > 1);
  const single = L.failures.find(f => (f.violates || []).length === 1 && multi.violates.includes(f.violates[0])), drop = single.violates[0];
  const px = { id: 'pf.an.leibniz-integral-rule.hypothesis', kind: 'proof', theorem: L.id, format: 'hypothesis', field: 'AN-01', pdiff: 1, drop, options: [single.id, multi.id], basis: C.proofs.get('pf.an.leibniz-integral-rule.hypothesis').basis, provenance: { author: 'ai', created: '2027-01-02' }, review: { status: 'draft', reviewer: null, reviewed: null } };
  const g = gradeHypothesis(px, K, [single.id]);
  ok(multi && single && validateProof(px, ctx).ok && g.correct && /のほかに .* も破れている/.test(g.rows.find(r => r.id === multi.id).why), `ライプニッツの公式：${multi.violates.join('・')} を破る例は、${drop} だけの必要性を示さないので正解にしない（理由つき）`);
  // Phase 2b の確認済みの練習は、規則を強めても採点が変わらない
  const h2b = C.proofs.get('pf.la.distinct-diagonalizable.hypothesis');
  ok(gradeHypothesis(h2b, K, ['x.la.distinct-diagonalizable.jordan', 'x.la.distinct-diagonalizable.rotation']).correct && !gradeHypothesis(h2b, K, h2b.options).correct, 'Phase 2b の仮定の練習：正解はジョルダン型と回転のまま（確認した内容と同じ採点）');
  // 仮定をすべてみたす例（examples）を選ぶと、理由を出して正解にしない
  const withEx = by('hypothesis').find(p => p.options.some(o => /\.e\d+$/.test(o)));
  ok(withEx && /仮定はすべて成り立ち/.test(gradeHypothesis(withEx, K, withEx.options).rows.find(r => /\.e\d+$/.test(r.id)).why), '仮定をすべてみたす例には「仮定はすべて成り立ち、結論も成り立つ」と出す'); }

// ---------------------------------------------------------------- 6. 空欄補充
{ // 答えと同じ値の別の書き方（正解になる）と、違う式（正解にならない）。人が式の意味から書いたもの
  const ALT = {
    'pf.an.mvt.blank': [['(p-q)/(a-b)'], ['(q-p)/(a-b)']],
    'pf.an.triangle-inequality.blank': [['|b-a|+|b|'], ['|a|+|b|']],
    'pf.an.exp-properties.blank': [['c e^(c t)'], ['e^(c t)']],
    'pf.sr.ratio-test.blank': [['A s^n / s^N'], ['A s^(N-n)']],
    'pf.la.cauchy-schwarz.blank': [['-(p/q)', 'p^2+2p q+q^2'], ['p/q', 'p^2+q^2']],
    'pf.de.gronwall.blank': [['C/exp(L*(t-s))', 'C exp(L t)/exp(L s)'], ['C exp(L*(t-s))', 'C exp(-L*(t-s))']],
  };
  ok(by('blank').length === Object.keys(ALT).length && by('blank').every(p => ALT[p.id]), `空欄補充は ${Object.keys(ALT).length} 問（定理 6）`);
  for (const p of by('blank')) {
    const [good, wrong] = ALT[p.id];
    const ans = Object.fromEntries(p.blanks.map((b, i) => [i, b.answer]));
    ok(gradeBlank(p, K, ans).correct, `${p.id}：答えの式は正解`);
    ok(gradeBlank(p, K, Object.fromEntries(good.map((g, i) => [i, g]))).correct, `${p.id}：同じ値の別の書き方も正解（${good.join('・')}）`);
    ok(p.blanks.every((b, i) => !gradeBlank(p, K, { ...ans, [i]: wrong[i] }).rows[i].correct), `${p.id}：違う式は正解にしない（${wrong.join('・')}）`);
    ok(!gradeBlank(p, K, {}).correct, `${p.id}：空欄のままは正解にしない`);
  }
  const p = by('blank')[0];
  ok(validateProof({ ...p, blanks: [{ step: p.blanks[0].step, tex: 'zzz', answer: 'x' }] }, ctx).errors.some(e => /ちょうど 1 回ありません/.test(e)), '段の式に無い空欄は誤り');
  ok(validateProof({ ...p, blanks: [{ ...p.blanks[0], answer: 'x=' }] }, ctx).errors.some(e => /読めません|式で書きます/.test(e)), '読めない答えは誤り');
  const h = proofExerciseHTML(C.proofs.get('pf.la.cauchy-schwarz.blank'), K);
  ok((h.match(/data-blank="/g) || []).length === 2 && (h.match(/\\boxed\{\\text\{[①②]\}\}/g) || []).length === 2 && !h.includes('-\\frac{x\\cdot y}{\\|y\\|^2}'), '空欄補充の画面：入力欄 2 つ、式の中に ①②、答えの式は見せない');
  ok(/答えは/.test(proofResultHTML(p, K, gradeBlank(p, K, {}))), '答え合わせで正しい式を出す'); }

// ---------------------------------------------------------------- 7. 自力で記述（自己採点）
{ const p = C.proofs.get('pf.an.mvt.write'), t = K.resolve(p.theorem), pts = writePoints(p, K);
  ok(pts.length === t.proof.steps.length + Math.max(1, (t.conclusionParts || []).length) && pts.filter(x => x.kind === 'step').every(x => t.proof.steps.some(s => s.id === x.key)), '要点は証明の段と結論（結論の部分があれば部分ごと）');
  const g = gradeWrite(p, K, pts.map(x => x.key)), g2 = gradeWrite(p, K, [pts[0].key]);
  ok(g.correct && g.score === g.total && !g2.correct && g2.score === 1, '自己採点：すべて書けたら満点、1 つなら 1 点');
  ok(/自己採点：1 \/ /.test(proofResultHTML(p, K, g2)) && /判定していません/.test(proofResultHTML(p, K, g2)), '結果は自己採点と書き、アプリが正しさを判定していないことを出す');
  const lh = C.proofs.get('pf.an.limit-laws.write'); ok(writePoints(lh, K).filter(x => x.kind === 'conclusion').length === K.resolve('t.an.limit-laws').conclusionParts.length, '結論の部分がある定理は、部分ごとに要点にする');
  const h = proofExerciseHTML(p, K); ok(h.includes('data-reveal') && /pf-points" hidden/.test(h) && /<button[^>]*data-grade hidden/.test(h), '自力で記述の画面：要点は初め隠し、「要点を見る」のあとで自己採点'); }

// ---------------------------------------------------------------- 8. アプリ用データ
{ const d = J('data/learn.json');
  ok(Object.keys(d.proofs).length === P.length && P.every(p => JSON.stringify(d.proofs[p.id]) === JSON.stringify(p)), 'data/learn.json に練習がすべて入り、content と同じ'); }

console.log(`proofs4: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
