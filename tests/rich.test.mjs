// リッチ解説（Phase 3）の単体テスト：データ形式の検査・後方互換・表示・図とグラフ・図と式の整合・検算・操作できる教材
//   node tests/rich.test.mjs
//   docs/design/RICH_EXPLANATIONS_DESIGN.md。期待値は数学から決まるもの（手で計算できる値・定義）で、表示の結果を写したものではない。
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { validateRich, renderRich, widgetCompute, widgetState, expectTeX, SECTIONS, SCHEMA } from '../js/rich.js';
import { renderPlot, sampleCurve, curveOf, exactEval, niceTeX, STYLES } from '../js/plot.js';
import { runChecks, runCheck, loadRichDocs } from '../tools/rich_checks.mjs';
import { parse } from '../js/parser.js';
import { fnOf, texOf } from '../js/cas.js';
import { Q } from '../js/rational.js';
import { parseMatrix } from '../js/linalg.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const katex = require(path.join(root, 'vendor', 'katex.min.js'));
console.warn = () => {};   // KaTeX の字形の警告（日本語）

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const docs = loadRichDocs();
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/rich-widgets.json'), 'utf8'));
const SAMPLES = ['AL-01-002', 'AN-01-003', 'AN-01-011', 'AN-02-001'];

// ---------------------------------------------------------------- 1. サンプルの存在と確認の状態
ok(SAMPLES.every(id => docs.some(d => d.doc.problem === id)), `サンプル4問（${SAMPLES.join('・')}）がある`);
for (const { file, doc } of docs) {
  ok(file === `${doc.problem}.json`, `${file}：ファイル名と problem が一致`);
  ok(doc.schema === SCHEMA, `${file}：schema ${SCHEMA}`);
  ok(doc.review.status === 'draft' && doc.review.author === 'ai' && doc.review.reviewer == null && doc.review.reviewed == null,
    `${file}：AI が作った下書きのまま（reviewed・reviewer なし）`);
  const v = validateRich(doc);
  ok(v.ok, `${file}：検査を通る ${v.errors.join(' / ')}`);
  ok(!v.warnings.length, `${file}：警告なし ${v.warnings.join(' / ')}`);
  // 標準構造の段が4つ以上・図かグラフがある・「なぜ」の段がある
  const secs = new Set(doc.blocks.map(b => b.section));
  ok(secs.size >= 8, `${file}：標準構造の段が8つ以上（${secs.size}）`);
  ok(doc.blocks.some(b => b.type === 'graph' || b.type === 'figure'), `${file}：図かグラフがある`);
  ok(secs.has('why') && secs.has('verify') && secs.has('strategy'), `${file}：方針・なぜ・検算の段がある`);
}
const fv = validateRich(fixture);
ok(fv.ok, `テスト用の教材の文書が検査を通る ${fv.errors.join(' / ')}`);

// ---------------------------------------------------------------- 2. 検査が誤りを見つける（壊した文書は通らない）
const base = docs.find(d => d.doc.problem === 'AN-02-001').doc;
const mustFail = (name, mut, pat) => {
  const d = clone(base); mut(d);
  const v = validateRich(d);
  ok(!v.ok && (!pat || v.errors.some(e => pat.test(e))), `検査：${name}（${v.errors.slice(0, 2).join(' / ') || '通ってしまった'}）`);
};
mustFail('schema の主版が違う', d => { d.schema = 'euclea.rich/2'; }, /読めない形式/);
mustFail('問題IDの形が違う', d => { d.problem = 'AN-2-1'; }, /problem/);
mustFail('version がない', d => { delete d.version; }, /version/);
mustFail('ブロックの種類が無い', d => { d.blocks[0].type = 'video'; }, /type「video」/);
mustFail('ブロックの ID の重複', d => { d.blocks[1].id = d.blocks[0].id; }, /重複/);
mustFail('段の順が戻る', d => { d.blocks.push({ id: 'zz', type: 'paragraph', section: 'overview', text: 'x' }); }, /順が戻って/);
mustFail('段の名前が無い', d => { d.blocks[0].section = 'misc'; }, /section/);
mustFail('図の代替テキストが無い', d => { delete d.blocks.find(b => b.type === 'graph').alt; }, /alt/);
mustFail('式の参照先が無い', d => { d.blocks[0].text += ' {{eq:nope}}'; }, /eq:nope/);
mustFail('検算の参照先が無い', d => { d.blocks[0].text += ' {{ck:nope}}'; }, /ck:nope/);
mustFail('定理の参照先が無い', d => { d.blocks[0].text += ' {{thm:nope}}'; }, /thm:nope/);
mustFail('閉じていない $', d => { d.blocks[0].text += ' $x'; }, /\$/);
mustFail('tex の中に $', d => { d.blocks.find(b => b.type === 'equation').tex = '$x$'; }, /\$/);
mustFail('表の列の数がそろっていない', d => { d.blocks.find(b => b.type === 'table').rows[0].push('x'); }, /列/);
mustFail('決まっていない文字のある式', d => { d.objects.f.expr = 'x^3+k*y'; }, /決まっていない文字/);
mustFail('曲線の上にない点（図とデータの食い違い）', d => { const g = d.blocks.find(b => b.id === 'v2'); g.plot.points[1].y = '-2'; }, /曲線 d1 の上にありません/);
mustFail('教材の範囲が逆', d => { const w = d.blocks.find(b => b.type === 'interactive'); w.config.x0.min = 3; }, /教材の設定/);
mustFail('人の確認済みに reviewer が無い', d => { d.review.status = 'reviewed'; }, /reviewer/);
mustFail('AI を確認者にする', d => { d.review.status = 'reviewed'; d.review.reviewer = 'Claude'; d.review.reviewed = '2026-12-18'; }, /AI を書けません/);
mustFail('AI を確認者にする（日本語）', d => { d.review.status = 'reviewed'; d.review.reviewer = 'AIアシスタント'; d.review.reviewed = '2026-12-18'; }, /AI を書けません/);
mustFail('下書きなのに確認者が書いてある', d => { d.review.reviewer = '山田'; }, /draft なのに/);
{ const d = clone(base); d.review = { ...d.review, status: 'reviewed', author: 'ai', reviewer: '山田 太郎', reviewed: '2026-12-20' };
  ok(validateRich(d).ok, '人の名前と日付があれば reviewed にできる（形の上では）');
  ok(/山田 太郎 が 2026-12-20 に確認/.test(renderRich(d)), 'reviewed の表示は確認者と日付'); }

// ---------------------------------------------------------------- 3. 後方互換（既存のデータに手を付けない）
{
  const rich = JSON.parse(fs.readFileSync(path.join(root, 'data/rich.json'), 'utf8'));
  const idx = JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8'));
  ok(rich.dataVersion === idx.dataVersion, 'data/rich.json の dataVersion が data/index.json と同じ');
  ok(JSON.stringify(Object.keys(rich.docs).sort()) === JSON.stringify(docs.map(d => d.doc.problem).sort()), 'data/rich.json は content/rich と同じ問題');
  ok(docs.every(({ doc }) => JSON.stringify(rich.docs[doc.problem]) === JSON.stringify(doc)), 'data/rich.json の中身が content/rich と同じ');
  const pub = new Set(idx.problems.map(e => e.id));
  ok(docs.every(({ doc }) => pub.has(doc.problem)), 'リッチ解説の問題はすべて公開中の問題');
  // 既存の問題データ（content/problems）の解説・ID・確認の状態はそのまま（リッチ解説は別のファイル）
  const probs = fs.readdirSync(path.join(root, 'content/problems')).flatMap(f => { const j = JSON.parse(fs.readFileSync(path.join(root, 'content/problems', f), 'utf8')); return Array.isArray(j) ? j : j.problems; });
  for (const id of SAMPLES) {
    const p = probs.find(x => x.id === id);
    ok(p && p.solutions && p.solutions[0].tex.length > 100 && p.quality.verified === false && p.quality.checks.human === false, `${id}：既存の解説が残り、確認の状態は未確認のまま`);
    ok(!('rich' in p), `${id}：問題データにリッチ解説の項目を足していない`);
  }
  // 古い版の文書（主版が違う）は表示しない＝既存の解説だけになる
  ok(!validateRich({ ...clone(base), schema: 'euclea.rich/0' }).ok, '別の版の文書は表示の対象外');
}

// ---------------------------------------------------------------- 4. 表示（HTML）
for (const { file, doc } of [...docs, { file: 'fixture', doc: fixture }]) {
  const h = renderRich(doc), hs = renderRich(doc, { mode: 'short' });
  ok(!/\{\{(eq|thm|ck|fig|c|t):/.test(h), `${file}：参照 {{…}} がすべて置き換わる`);
  ok(doc.blocks.every(b => h.includes(`-${b.id}"`) || b.type === 'equation' || (b.type === 'theorem' && b.ref)), `${file}：すべてのブロックが出る（ID）`);
  const nEq = doc.blocks.filter(b => b.type === 'equation').length;
  ok(nEq === 0 || h.includes(`(${nEq})</span>`), `${file}：式番号が 1…${nEq} と振られる`);
  const secKeys = [...new Set(doc.blocks.map(b => b.section))];
  ok(secKeys.every(k => h.includes(`data-jump="rx-${doc.problem.replace(/-/g, '')}-s-${k}"`)), `${file}：目次に全部の段`);
  ok(/AI が作成した下書き・人による確認はまだ/.test(h), `${file}：下書き・未確認の表示`);
  ok(hs.includes('class="rx short"') && h.includes('class="rx"'), `${file}：短い／詳しい の切り替えの状態`);
  ok(!/<a [^>]*href="#(?!ids=)/.test(h), `${file}：ページ内の # リンクを使わない（アプリの画面の切り替えと衝突しない）`);
  // 段の順は SECTIONS の順（データの並びのまま）
  const order = secKeys.map(k => SECTIONS.findIndex(s => s.key === k));
  ok(order.every((x, i) => i === 0 || x > order[i - 1]), `${file}：段の順が標準構造の順`);
}
// ブロックの並び順：HTML の中で、データの順に出る
{ const h = renderRich(base); const pos = base.blocks.filter(b => !['equation', 'theorem'].includes(b.type)).map(b => h.indexOf(`-${b.id}"`));
  ok(pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1])), 'ブロックはデータの順に出る'); }
// 短い解説で出す段・出さない段（§3）
ok(SECTIONS.filter(s => s.short).map(s => s.key).join() === 'overview,prereq,strategy,solution,visual,pitfall', '短い解説で出す段');

// ---------------------------------------------------------------- 5. 数式が KaTeX で描画できる
{
  let total = 0; const errs = [];
  const tryTeX = (t, where, display = true) => { total++; try { katex.renderToString(t, { throwOnError: true, displayMode: display, strict: false }); } catch (e) { errs.push(`${where}: ${e.message.slice(0, 100)}`); } };
  const inlineMath = (s, where) => { for (const m of String(s).replace(/\{\{[^}]+\}\}/g, '').matchAll(/\$([^$]+)\$/g)) tryTeX(m[1], where, false); };
  for (const { file, doc } of [...docs, { file: 'fixture', doc: fixture }]) {
    for (const b of doc.blocks) {
      if (b.tex) tryTeX(b.tex, `${file}:${b.id}`);
      for (const s of b.steps || []) { tryTeX(s.tex, `${file}:${b.id}`); inlineMath(s.why, `${file}:${b.id}`); }
      for (const t of [b.text, b.caption, b.title, ...(b.items || []), ...(b.head || []), ...(b.rows || []).flat()]) inlineMath(t, `${file}:${b.id}`);
      if (b.plot || b.figure) for (const l of renderPlot({ ...(b.plot || b.figure), alt: b.alt }, doc.objects).legend) if (l.tex) tryTeX(l.tex, `${file}:${b.id} 凡例`, false);
      if (b.type === 'interactive') { const o = widgetCompute(b, doc.objects, {}); for (const r of o.readouts) if (r.tex) tryTeX(r.tex, `${file}:${b.id} 値`, false); if (o.tex) tryTeX(o.tex, `${file}:${b.id}`, false); for (const l of o.plot.legend) if (l.tex) tryTeX(l.tex, `${file}:${b.id} 凡例`, false); }
    }
    for (const c of doc.checks || []) tryTeX(expectTeX(c), `${file}:ck ${c.id}`, false);
  }
  ok(errs.length === 0 && total > 300, `すべての数式（${total} 個）を KaTeX で描画できる ${errs.slice(0, 5).join(' / ')}`);
}

// ---------------------------------------------------------------- 6. 検算（解説に書いた値・式）がすべて正しい
for (const { file, doc } of docs) {
  const rs = runChecks(doc);
  for (const r of rs) ok(r.ok, `${file}：検算 ${r.id}（${r.claim}）[${r.mode}] ${r.detail}`);
  // 文中の {{ck:…}} で出す値は、検算が確かめた値そのもの（expectTeX）
  const used = new Set(doc.blocks.flatMap(b => JSON.stringify(b).match(/\{\{ck:([^}]+)\}\}/g) || []).map(s => s.slice(5, -2)));
  ok([...used].every(id => doc.checks.some(c => c.id === id)), `${file}：文中の値はすべて検算つき（${used.size} 個）`);
}
// 誤った主張は検算で見つかる（検算そのものの検査）
{
  const objs = { A: { type: 'matrix', value: '4 1; 2 3' }, f: { type: 'function2', expr: 'x^3-3*x*y+y^3' }, b: { type: 'sequence', term: 'n^2/2^n' } };
  const wrong = [
    { type: 'eigenvalues', matrix: 'A', expect: ['2', '6'] },
    { type: 'eigenvector', matrix: 'A', lambda: '5', vector: '1, -2' },
    { type: 'matrix-power-entry', matrix: 'A', entry: [0, 0], n: [1, 6], expect: '(2^n+5^n)/2' },
    { type: 'diagonalization', matrix: 'A', P: '1 1; 1 -2', D: '2 0; 0 5' },
    { type: 'derivative', of: 'f', var: 'x', expect: '3*x^2-3' },
    { type: 'critical-points', of: 'f', expect: [['0', '0']] },
    { type: 'critical-points', of: 'f', expect: [['0', '0'], ['1', '1'], ['2', '2']] },
    { type: 'hessian', of: 'f', at: ['0', '0'], expect: 'min' },
    { type: 'value', of: 'f', at: { x: '1', y: '1' }, expect: '1' },
    { type: 'limit', expr: '1/sin(x)^2-1/x^2', to: '0', expect: '1/2' },
    { type: 'limit', expr: 'x*ln(x)', to: '0', side: '+', expect: '1', hs: [1e-2, 1e-6, 1e-10] },
    { type: 'series-sum', term: 'b', from: 1, expect: '5.99' },
    { type: 'power-series', term: 'n^2*x^n', from: 1, closed: 'x/(1-x)^3', at: ['1/2'] },
    { type: 'partial-sums', term: 'b', from: 1, N: 3, expect: '5/2' },
    { type: 'factorial-ratio', fact: { num: [{ arg: 'n', pow: 2 }], den: [{ arg: '2*n' }] }, expect: '(n+1)/(4*n+1)' },
    { type: 'identity', lhs: 'x^4-x', rhs: 'x*(x-1)*(x^2-x+1)' },
    { type: 'no-such-check' },
  ];
  for (const c of wrong) ok(!runCheck(c, objs).ok, `誤った主張を見つける：${c.type} ${JSON.stringify(c.expect ?? c.vector ?? c.rhs ?? '')}`);
  ok(runCheck({ type: 'series-sum', term: 'n^2/2^n', from: 1, expect: '6' }).mode === 'numeric', '級数の和の検算は numeric（証明ではない）と区別する');
  ok(runCheck({ type: 'eigenvalues', matrix: '4 1; 2 3', expect: ['5', '2'] }).mode === 'exact', '固有値の検算は exact');
}

// ---------------------------------------------------------------- 7. 図・グラフと式・文章の整合
for (const { file, doc } of docs) {
  const checks = new Map(doc.checks.map(c => [c.id, c]));
  for (const b of doc.blocks.filter(x => x.type === 'graph' || x.type === 'figure' || x.type === 'interactive')) {
    const where = `${file}:${b.id}`;
    const spec = b.plot || b.figure;
    if (b.type === 'interactive') continue;
    const r = renderPlot({ ...spec, alt: b.alt }, doc.objects);
    ok(/role="img"/.test(r.svg) && r.svg.includes(`<title id=`) && r.svg.includes('<desc id='), `${where}：SVG に role="img"・title・desc`);
    ok(r.desc.length > 30, `${where}：図の説明（desc）がデータから作られる`);
    if (spec.kind === 'function') {
      // 描いた折れ線の頂点は曲線の上（データの式で計算し直す）
      for (const c of r.data.curves) {
        const f = fnOf(curveOf(c.of, doc.objects));
        let worst = 0, cnt = 0;
        for (const seg of c.segments) for (const [x, y] of seg) { const fy = f(x); if (fy > spec.y[0] && fy < spec.y[1]) { worst = Math.max(worst, Math.abs(fy - y)); cnt++; } }
        ok(cnt > 50 && worst < 1e-9, `${where}：曲線 ${c.of} の点がすべて式の値（${cnt} 点、最大のずれ ${worst}）`);
        // 凡例の式は、データの式から作ったもの
        const cs = spec.curves.find(x => x.of === c.of);
        ok(c.tex === `${cs.name || 'y'} = ${niceTeX(texOf(curveOf(c.of, doc.objects)))}` && r.legend.some(l => l.tex === c.tex), `${where}：凡例の式はデータの式から（${c.tex}）`);
      }
      // 白丸：その点では描いた曲線が定義されない／近づく値は検算の極限の値
      for (const [i, p] of (spec.points || []).entries()) {
        const P = r.data.points[i];
        if (p.hole) {
          for (const c of spec.curves) {
            const lo = c.from != null ? Number(c.from) : spec.x[0];
            if (P.x >= lo) ok(!Number.isFinite(fnOf(curveOf(c.of, doc.objects))(P.x)), `${where}：白丸 x=${P.x} で曲線 ${c.of} は定義されない`);
          }
        }
        if (p.check) {
          const c = checks.get(p.check);
          const want = parse(String(c.expect));
          ok(c && Math.abs(fnOf(want)(0) - P.y) < 1e-12, `${where}：点の y（${P.y}）が検算 ${p.check} の値`);
          ok(c && runCheck(c, doc.objects).ok, `${where}：点の値の検算 ${p.check} が通る`);
        }
      }
    }
    if (spec.kind === 'sequence') {
      // 項はデータの式の値。極限の線は、同じ数列の検算（級数の和・極限）の値
      const f = fnOf(curveOf(spec.of, doc.objects), 'n');
      ok(r.data.terms.every(([k, a]) => a === f(k)), `${where}：項はすべて式の値`);
      if (spec.partial) { let S = 0; ok(r.data.partial.every(([k, s]) => Math.abs((S += f(k)) - s) < 1e-12), `${where}：部分和は項の和`); }
      if (spec.limit != null) {
        const c = doc.checks.find(c => (c.term === spec.of || c.expr === spec.of) && ['series-sum', 'limit'].includes(c.type) && (spec.partial ? c.type === 'series-sum' : c.type === 'limit'));
        ok(c && Math.abs(fnOf(parse(String(c.expect)))(0) - r.data.limit.v) < 1e-15 && runCheck(c, doc.objects).ok, `${where}：極限の線 ${spec.limit} は検算 ${c && c.id} の値`);
      }
    }
    if (spec.kind === 'contour') {
      // 点の分類（鞍点・極小）は、2階の偏導関数で厳密に判定した結果と同じ
      for (const p of spec.points) if (p.kind) ok(runCheck({ type: 'hessian', of: spec.of, at: [p.x, p.y], expect: p.kind }, doc.objects).ok, `${where}：点 (${p.x}, ${p.y}) は ${p.kind}`);
      ok(r.data.gradient.length > 20, `${where}：勾配の矢印`);
      ok(Object.values(r.data.segments).every(k => k > 0), `${where}：すべての等高線が描かれる`);
    }
    if (spec.kind === 'linear-map') {
      const A = parseMatrix(doc.objects[spec.matrix].value).map(rw => rw.map(x => x.toNumber()));
      for (const e of r.data.eigen) ok(Math.abs(A[0][0] * e.v[0] + A[0][1] * e.v[1] - e.lambda * e.v[0]) < 1e-12 && Math.abs(A[1][0] * e.v[0] + A[1][1] * e.v[1] - e.lambda * e.v[1]) < 1e-12, `${where}：固有ベクトルの線 λ=${e.lambda} で Av = λv`);
      const ev = doc.checks.find(c => c.type === 'eigenvalues' && c.matrix === spec.matrix);
      ok(ev && JSON.stringify(r.data.eigen.map(e => e.lambda).sort()) === JSON.stringify(ev.expect.map(Number).sort()), `${where}：図の固有値が検算 ${ev && ev.id} と同じ`);
      ok(JSON.stringify(r.data.images.e1) === JSON.stringify([A[0][0], A[1][0]]) && JSON.stringify(r.data.images.e2) === JSON.stringify([A[0][1], A[1][1]]), `${where}：基本ベクトルの像は A の列`);
    }
  }
}

// ---------------------------------------------------------------- 8. 図の部品（plot.js）
{
  // 極の前後で線を切る：1/x は 0 をまたいで線を引かない
  const segs = sampleCurve(x => 1 / x, -1, 1, -10, 10, 400);
  ok(segs.length === 2 && segs.every(s => s.every(([x]) => x !== 0) && (s.every(([x]) => x < 0) || s.every(([x]) => x > 0))), '1/x：x=0 の前後で線が分かれる');
  const tan = sampleCurve(Math.tan, -4, 4, -5, 5, 480);
  ok(tan.length === 3, `tan x：[-4, 4] の極 ±π/2 で 3 本に分かれる（${tan.length}）`);
  const sq = sampleCurve(x => (x >= 0 ? Math.sqrt(x) : NaN), -1, 1, -1, 2);
  ok(sq.length === 1 && sq[0][0][0] >= 0, '√x：定義域の外（x<0）は描かない');
  const fl = sampleCurve(x => (Number.isFinite(1 / x) ? x * x : NaN), -1, 1, -1, 2, 400);
  ok(fl.length === 2, 'x=0 だけ定義されない関数：その点で線が切れる');
  // 色だけに頼らない：線の種類が全部違う
  ok(new Set(STYLES.map(s => s.dash)).size === STYLES.length, '線の種類（実線・破線・点線・一点鎖線）が全部違う');
  const r = renderPlot({ kind: 'function', x: [-2, 2], y: [-2, 4], curves: [{ of: 'x^2' }, { of: 'x^3' }, { of: '2x' }], area: { of: 'x^2', from: '0', to: '1' }, tangent: { of: 'x^2', at: '1' }, alt: 'テスト用の図。3本の曲線と面積と接線。' }, {});
  ok(new Set(r.legend.filter(l => l.style.cls).map(l => l.style.dash + (l.style.marker || ''))).size === r.legend.filter(l => l.style.cls).length, '凡例の線は種類と点の形で見分けられる');
  ok(/<pattern id=/.test(r.svg) && /fill="url\(#/.test(r.svg), '面積は網かけ（色だけで示さない）');
  ok(r.data.tangent.mq.eq(Q.of(2n)) && r.data.tangent.y0q.eq(Q.of(1n)), '接線の傾き・接点は厳密（y=x² の x=1 で傾き 2）');
  ok(r.legend.some(l => l.tex === 'y = 2x - 1'), `接線の式は y = 2x − 1（${r.legend.map(l => l.tex).join(' | ')}）`);
  ok(/viewBox="0 0 400 /.test(r.svg) && !/width="\d/.test(r.svg.slice(0, 120)), 'viewBox で大きさを決める（拡大しても潰れない）');
  let threw = false; try { renderPlot({ kind: 'function', x: [2, 1], y: [0, 1], curves: [], alt: 'x' }, {}); } catch { threw = true; }
  ok(threw, '範囲の順が逆なら作らない');
  threw = false; try { renderPlot({ kind: 'function', x: [-1, 1], y: [0, 1], points: [{ x: '0', y: '1', on: 'x^2' }], alt: 'x' }, {}); } catch { threw = true; }
  ok(threw, '曲線の上にない点は作らない');
  ok(niceTeX('2\\cdot {x}^{3}') === '2{x}^{3}' && niceTeX('2\\cdot {5}^{n}') === '2\\cdot {5}^{n}', '「·」を省くのは数と文字の積だけ（2·5ⁿ は残す）');
  ok(exactEval(parse('(2^n+2*5^n)/3'), { n: Q.of(3n) }).eq(Q.of(86n)), '有理数の厳密な評価');
}

// ---------------------------------------------------------------- 9. 操作できる教材（5種類）
{
  const W = (id) => fixture.blocks.find(b => b.id === id);
  const o = fixture.objects;
  // 2次関数：a=1, b=0, c=-1 → D = 4、軸 0。a=1/2, b=1, c=2 → D = 1 - 4 = -3、軸 -1
  let r = widgetCompute(W('w1'), o, {});
  ok(r.tex === 'f(x) = {x}^{2} - 1' && r.readouts[0].tex === '4' && r.readouts[0].exact, `2次関数：初めの式と判別式（${r.tex}・${r.readouts[0].tex}）`);
  r = widgetCompute(W('w1'), o, { a: 0.5, b: 1, c: 2 });
  ok(r.readouts[0].tex === '-3' && r.readouts[1].tex === '-1', `2次関数：a=1/2, b=1, c=2 で D=−3・軸 −1（${r.readouts.map(x => x.tex).join(', ')}）`);
  r = widgetCompute(W('w1'), o, { a: 0, b: 1, c: 0 });
  ok(r.readouts[1].tex === '—', 'a = 0 では軸が定まらない（0 で割らない）');
  // 接線：f = x² − 2x、x₀ = 2 で傾き 2、x₀ = 1 で 0
  r = widgetCompute(W('w2'), o, { x0: 2 }); ok(/= 2$/.test(r.readouts[1].tex) && r.readouts[1].exact, `接線：x₀=2 で傾き 2（${r.readouts[1].tex}）`);
  r = widgetCompute(W('w2'), o, { x0: 1 }); ok(/= 0$/.test(r.readouts[1].tex), '接線：x₀=1 で傾き 0');
  r = widgetCompute(W('w2'), o, { x0: -0.5 }); ok(/= -3$/.test(r.readouts[1].tex), '接線：x₀=−1/2 で傾き −3');
  // 定積分：∫₀³ (x² − 2x) dx = 9 − 9 = 0、∫₀² = 8/3 − 4 = −4/3（厳密）
  r = widgetCompute(W('w3'), o, { a: 0, b: 3 }); ok(/= 0$/.test(r.readouts[0].tex) && r.readouts[0].exact, `定積分：∫₀³ = 0（${r.readouts[0].tex}）`);
  r = widgetCompute(W('w3'), o, { a: 0, b: 2 }); ok(/= -\\frac\{4\}\{3\}$/.test(r.readouts[0].tex), `定積分：∫₀² = −4/3（${r.readouts[0].tex}）`);
  // sin x：∫₀³ sin x dx = 1 − cos 3 ≈ 1.98999（近似と表示）
  r = widgetCompute(W('w3s'), o, { a: 0, b: 3 }); const v = Number(r.readouts[0].tex.match(/approx ([\d.]+)/)?.[1]);
  ok(!r.readouts[0].exact && Math.abs(v - (1 - Math.cos(3))) < 1e-4, `定積分（sin x）：近似と表示し、値は 1 − cos 3（${r.readouts[0].tex}）`);
  // 数列：S_5 = 1 − 1/32 = 0.96875
  r = widgetCompute(W('w4'), o, { N: 5 }); ok(/0\.9688/.test(r.readouts[0].tex) && !r.readouts[0].exact, `部分和 S₅ ≈ 0.96875（${r.readouts[0].tex}）`);
  ok(r.plot.data.terms.length === 5, '項数 N=5 で 5 点');
  // 行列：[[2,1],[1,2]] → det 3、固有値 1, 3。[[0,-1],[1,0]] → 実固有値なし。読めない成分はエラー
  r = widgetCompute(W('w5'), o, {}); ok(r.readouts[0].tex === '\\det A = 3' && /\\lambda = 1/.test(r.readouts[1].tex) && /\\lambda = 3/.test(r.readouts[1].tex), `行列：det 3・固有値 1, 3（${r.readouts.map(x => x.tex).join(' ; ')}）`);
  ok(r.plot.data.eigen.length === 2, '行列：固有ベクトルの線が 2 本');
  r = widgetCompute(W('w5'), o, { entries: [['0', '-1'], ['1', '0']] }); ok(r.plot.data.eigen.length === 0 && /i/.test(r.readouts[1].tex), `回転：実固有値なし（${r.readouts[1].tex}）`);
  r = widgetCompute(W('w5'), o, { entries: [['2', 'x'], ['1', '2']] }); ok(!!r.error, `読めない成分はエラー（${r.error}）`);
  let threw = false; try { widgetState({ ...W('w4'), config: { ...W('w4').config, N: { min: 1, max: 5000, step: 1 } } }, o); } catch { threw = true; }
  ok(threw, '数列：項数の上限（400）を超える設定は作らない');
}

// 解説を小問の枠に分ける処理：別行立ての数式の枠の直後の「(2)」も見出しにする。参照の「(1) により」では区切らない
{
  const src = (await import('fs')).readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const fn = src.match(/function solutionSections\(html\) \{[\s\S]*?\n\}/)[0];
  const split = new Function('const ANSWER_BOLD = /\\\\boldsymbol/, splitAnswerLine = h => ({ pre: "", ans: h });' + fn + 'return solutionSections')();
  const heads = h => [...split(h).matchAll(/class="sh">([^<]*)/g)].map(m => m[1]).join();
  ok(heads('(1) 甲<div class="dm">\\[x\\]</div>(2) 乙') === '(1),(2)', '別行立ての数式の直後の小問も枠に分ける');
  ok(heads('(1) 甲<div class="dm">\\[x\\]</div>(2) により乙') === '(1)', '「(2) により」のような参照では区切らない');
  ok(!/例：\$0<x/.test(src), '用語の説明の不等号がタグとして消えない');
}

console.log(`${n - bad}/${n} 件通過`);
process.exitCode = bad ? 1 : 0;
