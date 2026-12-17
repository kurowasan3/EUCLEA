// ワークベンチの記号計算・数値解析（js/cas.js・js/rational.js）の数学的な正しさ
//   既知の結果（教科書の公式・厳密な値）と照合する。数値の結果は「見積もった誤差の範囲に本当の値がある」ことも確かめる。
import { Q, P, Surd, allRoots, quadraticRoots, rationalRoots, numericRoots } from '../js/rational.js';
import { parse } from '../js/parser.js';
import { diff, simplify, fnOf, verifyDerivative, toPoly, integrate, analyzeFunction, scanDomain, realZeros, antiderivative, constQ } from '../js/cas.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * (1 + Math.abs(b));

// ---------------------------------------------------------------- 有理数
ok(Q.parse('0.1').add(Q.parse('0.2')).eq(Q.parse('3/10')), '0.1+0.2 = 3/10（厳密）');
ok(Q.parse('-6/8').toString() === '-3/4', '約分と符号');
ok(Q.parse('1.5e-3').eq(new Q(3n, 2000n)), '指数表記');
ok(Q.parse('2/3').pow(-2).eq(new Q(9n, 4n)), '負の整数乗');
let threw = false; try { Q.parse('1/0'); } catch { threw = true; } ok(threw, '0 で割ると例外');
threw = false; try { Q.parse('abc'); } catch { threw = true; } ok(threw, '数でない文字列は例外');
ok(new Q(10n ** 30n, 3n).toNumber() > 3.33e29, '大きな有理数の数値化');

// ---------------------------------------------------------------- 多項式
const p = (...c) => c.map(x => Q.of(x));
const pe = (a, b) => JSON.stringify(P.norm(a).map(String)) === JSON.stringify(P.norm(b).map(String));
ok(pe(P.mul(p(1, 1), p(-1, 1)), p(-1, 0, 1)), '(x+1)(x−1) = x²−1');
ok(pe(P.deriv(p(0, -3, 0, 1)), p(-3, 0, 3)), '(x³−3x)′ = 3x²−3');
ok(pe(P.integ(p(-3, 0, 3)), p(0, -3, 0, 1)), '∫(3x²−3) = x³−3x');
{ const { q, r } = P.divmod(p(-1, 0, 0, 1), p(-1, 1)); ok(pe(q, p(1, 1, 1)) && r.length === 0, 'x³−1 = (x−1)(x²+x+1)'); }
ok(pe(P.gcd(p(-1, 0, 1), p(1, 2, 1)), p(1, 1)), 'gcd(x²−1, (x+1)²) = x+1');
ok(P.toTeX(p(-3, 0, 3)) === '3x^{2} - 3', 'TeX');

// ---------------------------------------------------------------- 根
{ const r = rationalRoots(p(6, -5, -2, 1)); ok(r.roots.map(x => x.q.toString()).join() === '-2,1,3', 'x³−2x²−5x+6 の有理根 −2,1,3'); }
{ const r = rationalRoots(p(-1, 0, 4)); ok(r.roots.map(x => x.q.toString()).join() === '-1/2,1/2', '4x²−1 の有理根 ±1/2'); }
{ const r = allRoots(p(-2, 0, 1)); ok(r.length === 2 && r[1].exact.toTeX() === '\\sqrt{2}' && close(r[1].approx.re, Math.SQRT2), 'x²−2 の根 ±√2（厳密）'); }
{ const r = quadraticRoots(p(-2, -5, 1)); ok(r[1].toTeX() === '\\frac{5}{2} + \\frac{\\sqrt{33}}{2}', 'x²−5x−2 の根 (5±√33)/2'); }
{ const r = quadraticRoots(p(5, -2, 1)); ok(r[0].toTeX() === '1 - 2i' && r[1].toTeX() === '1 + 2i', 'x²−2x+5 の根 1±2i'); }
{ const r = quadraticRoots(p(-12, 0, 1)); ok(r[1].toTeX() === '2\\sqrt{3}', '√12 = 2√3 に整理'); }
{ const r = allRoots(p(1, -2, 1)); ok(r.length === 1 && r[0].mult === 2 && r[0].exact.toTeX() === '1', '(x−1)² は重根 1（重複度 2）'); }
{ const r = allRoots(p(4, 0, -4, 0, 1)); ok(r.length === 2 && r.every(x => x.mult === 2 && x.exact), '(x²−2)² は ±√2 が重複度 2'); }
{ const r = allRoots(p(-2, 0, 0, 1)); const real = r.filter(x => x.approx.im === 0);
  ok(real.length === 1 && !real[0].exact && close(real[0].approx.re, Math.cbrt(2), 1e-12), 'x³−2 の実根は近似（2^(1/3)）で、厳密とは出さない'); }
{ const z = numericRoots(p(1, 0, 0, 0, 0, 1)); ok(z.length === 5 && z.every(w => close(Math.hypot(w.re, w.im), 1, 1e-10)), 'x⁵+1 の根はすべて単位円上'); }
{ const s = new Surd(Q.of(1), Q.of(1), 2n); const t = s.mul(s); ok(t.a.eq(Q.of(3)) && t.b.eq(Q.of(2)), '(1+√2)² = 3+2√2'); }

// ---------------------------------------------------------------- 記号微分：既知の導関数と、数値微分の両方で照合
const D = [
  ['x^5', '5x^4'], ['3x^2-2x+7', '6x-2'], ['sin x', 'cos x'], ['cos(3x)', '-3sin(3x)'], ['tan x', '1/cos(x)^2'],
  ['e^x', 'e^x'], ['exp(2x)', '2exp(2x)'], ['e^(-x^2)', '-2x e^(-x^2)'], ['ln x', '1/x'], ['log(x^2+1)', '2x/(x^2+1)'],
  ['sqrt x', '1/(2sqrt x)'], ['sqrt(1-x^2)', '-x/sqrt(1-x^2)'], ['1/x', '-1/x^2'], ['x/(1+x^2)', '(1-x^2)/(1+x^2)^2'],
  ['x sin x', 'sin x + x cos x'], ['x^2 e^x', '(2x+x^2)e^x'], ['sin(x)^2', '2sin(x)cos(x)'], ['arctan x', '1/(1+x^2)'],
  ['arcsin x', '1/sqrt(1-x^2)'], ['arccos x', '-1/sqrt(1-x^2)'], ['sinh x', 'cosh x'], ['cosh x', 'sinh x'],
  ['tanh x', '1/cosh(x)^2'], ['2^x', '2^x ln 2'], ['x^x', 'x^x(ln x + 1)'], ['|x|', 'x/|x|'], ['x^(1/3)', '(1/3)x^(-2/3)'],
  ['sin(cos x)', '-cos(cos x) sin x'], ['ln(ln x)', '1/(x ln x)'], ['(x^2+1)^10', '20x(x^2+1)^9'], ['e^(sin x)', 'cos(x) e^(sin x)'],
  ['1/(1+e^(-x))', 'e^(-x)/(1+e^(-x))^2'],
];
for (const [src, want] of D) {
  const ast = parse(src), d = simplify(diff(ast, 'x'));
  const f = fnOf(ast), df = fnOf(d), dw = fnOf(parse(want));
  let agree = 0, cmp = 0;
  for (const x of [-2.3, -1.1, -0.4, 0.3, 0.77, 1.5, 2.9]) {
    const a = df(x), b = dw(x);
    if (!Number.isFinite(b) || !Number.isFinite(f(x))) continue;
    cmp++; if (close(a, b, 1e-12)) agree++;
  }
  ok(cmp >= 2 && agree === cmp, `d/dx ${src} = ${want}（${agree}/${cmp} 点で一致）`);
  const v = verifyDerivative((x) => f(x), (x) => df(x), -3, 3);
  ok(v.ok, `d/dx ${src} を数値微分と照合（${v.checked} 点、最大の差 ${v.maxErr.toExponential(1)}）`);
}
// 間違った導関数は照合で落ちる
{ const f = fnOf(parse('sin x')), wrong = fnOf(parse('-cos x')); ok(!verifyDerivative(f, wrong).ok, '誤った導関数（sin の導関数を −cos）は照合で不合格'); }
{ const f = fnOf(parse('x^3')), wrong = fnOf(parse('3x^2+1e-4')); ok(!verifyDerivative(f, wrong).ok, 'わずかにずれた導関数も不合格'); }
// 文字（パラメータ）は定数として微分
{ const d = simplify(diff(parse('a x^2 + b x'), 'x')); const g = fnOf(d); ok(close(g(2, { a: 3, b: -1 }), 11), 'd/dx(ax²+bx) = 2ax+b（a=3,b=−1,x=2 で 11）'); }
let te = false; try { diff(parse('(x, 1)'), 'x'); } catch { te = true; } ok(te, '組は微分しない（例外）');

// 簡約は値を変えない
for (const src of ['0*x+1*x^1', '2(3x)', '-(-x)', 'x^0+x-0', '(x^2)^3', '6x/(4y)', 'x*x*x', 'ln(e)*x']) {
  const a = parse(src), s = simplify(a), fa = fnOf(a), fs = fnOf(s);
  ok([0.7, -1.3, 2.1].every(x => close(fa(x, { y: 1.7 }), fs(x, { y: 1.7 }), 1e-12)), `簡約 ${src} で値が変わらない`);
}
ok(constQ(parse('2/3+1/6')).eq(new Q(5n, 6n)), '定数の部分木を厳密に 5/6');
ok(constQ(parse('pi')) === null, 'π は有理数として扱わない');

// ---------------------------------------------------------------- 多項式としての読み取り
ok(pe(toPoly(parse('(x+1)^3'), 'x'), p(1, 3, 3, 1)), '(x+1)³ を展開');
ok(toPoly(parse('x^(1/2)'), 'x') === null, 'x^(1/2) は多項式でない');
ok(toPoly(parse('pi x'), 'x') === null, 'πx は有理数係数の多項式として扱わない');
ok(toPoly(parse('1/x'), 'x') === null, '1/x は多項式でない');
ok(pe(toPoly(parse('a x^2'), 'x', { a: 0.5 }), p(0, 0, '1/2')), '文字の値 0.5 を 1/2 として代入');

// ---------------------------------------------------------------- 数値積分：既知の値と、誤差の見積もりの正しさ
const I = [
  ['sin x', 0, Math.PI, 2], ['e^x', 0, 1, Math.E - 1], ['1/(1+x^2)', 0, 1, Math.PI / 4], ['sqrt x', 0, 1, 2 / 3],
  ['e^(-x^2)', -3, 3, 1.7724146965190428], ['ln x', 1, Math.E, 1], ['x^28', 0, 1, 1 / 29], ['cos(50x)', 0, 1, Math.sin(50) / 50],
  ['sqrt(1-x^2)', -1, 1, Math.PI / 2], ['1/x', 1, 10, Math.log(10)], ['|x-0.3|', -1, 1, (1.3 ** 2 + 0.7 ** 2) / 2],
];
for (const [src, a, b, want] of I) {
  const f = fnOf(parse(src));
  const r = integrate((x) => f(x), a, b);
  ok(r.ok && Math.abs(r.value - want) <= Math.max(r.err, 1e-13), `∫_${+a.toFixed(3)}^${+b.toFixed(3)} ${src} = ${want}（誤差 ${Math.abs(r.value - want).toExponential(1)} ≤ 見積もり ${r.err.toExponential(1)}）`);
  ok(Math.abs(r.value - want) < 1e-7, `∫ ${src} の精度（1e-7 以内）`);
}
{ const r = integrate((x) => Math.sin(x), 1, 0); ok(close(r.value, -(1 - Math.cos(1))), '上端 < 下端は符号が反転'); }
{ const r = integrate((x) => 1 / x, -1, 1); ok(!r.ok, '1/x の [−1,1]：定まらない点に当たれば失敗を返す（値を出さない）'); }

// ---------------------------------------------------------------- 定義域・特異点
{ const s = scanDomain((x) => Math.log(x), -2, 2); ok(s.undefinedRanges.length === 1 && Math.abs(s.undefinedRanges[0][1]) < 1e-6, 'ln x の定義域の外 (−∞,0] を見つける'); }
{ const s = scanDomain((x) => Math.tan(x), -2, 2); ok(s.breaks.filter(b => b.kind === 'pole').length === 2, 'tan x の極 ±π/2'); }
{ const s = scanDomain((x) => Math.floor(x), -0.5, 2.5); ok(s.breaks.filter(b => b.kind === 'jump').map(b => Math.round(b.x)).join() === '0,1,2', 'floor の跳び 0,1,2'); }
{ const s = scanDomain((x) => x * x - 3, -3, 3); ok(!s.breaks.length && !s.undefinedRanges.length, '連続な関数には何も出さない'); }
{ const s = scanDomain((x) => Math.exp(30 * x), -1, 1); ok(!s.breaks.length, '急に増えるだけの連続関数を不連続としない'); }
{ const z = realZeros((x) => (x - 1) ** 2 * (x + 2), -4, 4); ok(z.length === 2 && close(z[0].x, -2, 1e-9) && close(z[1].x, 1, 1e-6) && !z[1].cross, '零点 −2（符号が変わる）と 1（接する）'); }

// ---------------------------------------------------------------- まとめ：f(x)=x³−3x（依頼の例）
{
  const A = analyzeFunction('x^3-3x', { interval: [0, 2], at: 2, range: [-4, 4] });
  ok(A.deriv.status === 'exact' && A.deriv.tex === '3x^{2} - 3', "f′(x) = 3x²−3（厳密）");
  ok(A.deriv2.tex === '6x', "f″(x) = 6x");
  const pts = A.table.points;
  ok(A.table.status === 'exact' && A.table.scope === 'all', '増減表は実数全体で厳密');
  ok(pts.length === 2 && pts[0].xTeX === '-1' && pts[0].valueTeX === '2' && pts[0].ext === 'max', 'x=−1 で極大値 2');
  ok(pts[1].xTeX === '1' && pts[1].valueTeX === '-2' && pts[1].ext === 'min', 'x=1 で極小値 −2');
  ok(A.table.signs.join() === '1,-1,1', "f′ の符号 +,−,+");
  ok(A.antideriv.tex === '\\frac{1}{4}x^{4} - \\frac{3}{2}x^{2}', '不定積分 x⁴/4 − 3x²/2');
  ok(A.integral.status === 'exact' && A.integral.valueTeX === '-2', '∫₀² (x³−3x)dx = −2（厳密）');
  ok(A.tangent.status === 'exact' && A.tangent.exact.m.eq(Q.of(9)) && A.tangent.exact.y0.eq(Q.of(2)), 'x=2 の接線：傾き 9、点 (2,2)');
}
{ const A = analyzeFunction('x^3-3x', { interval: ['0', '0.1'] }); ok(A.integral.valueTeX === '-\\frac{599}{40000}', '端が小数でも厳密：∫₀^0.1 (x³−3x)dx = 1/40000 − 3/200 = −599/40000'); }
// 2次の無理数の極値（厳密）
{ const A = analyzeFunction('x^3-6x'); const p0 = A.table.points;
  ok(p0[0].xTeX === '-\\sqrt{2}' && p0[0].valueTeX === '4\\sqrt{2}' && p0[1].valueTeX === '-4\\sqrt{2}', 'x³−6x：x=±√2 で極値 ±4√2（厳密）'); }
// 極値でない停留点
{ const A = analyzeFunction('x^3'); ok(A.table.points.length === 1 && A.table.points[0].ext === null && A.table.signs.join() === '1,1', 'x³：x=0 は停留点だが極値でない'); }
// 厳密に書けない臨界点は近似と表示
{ const A = analyzeFunction('x^4/4 - 2x'); ok(A.table.status === 'approx' && !A.table.points[0].exact && close(A.table.points[0].x, Math.cbrt(2), 1e-12), 'x⁴/4−2x：臨界点 2^(1/3) は近似として扱う'); }
// 多項式でない関数
{ const A = analyzeFunction('sin x', { interval: [0, Math.PI], range: [-1, 7] });
  ok(A.table.status === 'approx' && A.table.scope === 'range', 'sin x：増減表は表示範囲での近似');
  ok(A.table.points.filter(q => q.ext === 'max').some(q => close(q.x, Math.PI / 2, 1e-9)), 'sin x の極大 π/2');
  ok(A.integral.status === 'approx' && Math.abs(A.integral.value - 2) <= A.integral.err + 1e-14, '∫₀^π sin x = 2（近似・誤差の範囲内）');
  ok(close(A.integral.byAntideriv, 2), '原始関数 −cos x による値とも一致'); }
{ const A = analyzeFunction('1/x', { interval: [-1, 1] }); ok(A.integral.status === 'none', '∫_{−1}^{1} 1/x は計算しない（広義積分）'); }
{ const A = analyzeFunction('1/sqrt(x)', { interval: [0, 1] }); ok(A.integral.status === 'none', '∫₀¹ 1/√x は端で定まらないので計算しない'); }
{ const A = analyzeFunction('ln x', { interval: [-1, 1] }); ok(A.integral.status === 'none', '定義域の外を含む区間は計算しない'); }
{ const A = analyzeFunction('tan x', { interval: [1, 2] }); ok(A.integral.status === 'none', 'tan の極 π/2 をまたぐ区間は計算しない'); }
{ const A = analyzeFunction('floor(x)', { interval: [0, 2.5] }); ok(A.integral.status === 'approx' && close(A.integral.value, 2, 1e-12), '∫₀^2.5 floor x = 2（跳びで分けて計算）'); }
{ const A = analyzeFunction('|x|', { at: 0 }); ok(A.tangent.status === 'none', '|x| は x=0 で微分できない（接線を出さない）');
  ok(A.table.points.some(q => q.kind === 'corner' && Math.abs(q.x) < 1e-6 && q.ext === 'min'), '|x| の x=0 は微分できない点で、極小'); }
{ const A = analyzeFunction('x^(1/3)', { at: 0 }); ok(A.tangent.status === 'none', 'x^(1/3) は x=0 で微分できない（縦の接線）'); }
{ const A = analyzeFunction('ln x', { at: -1 }); ok(A.tangent.status === 'none' && /定義域/.test(A.tangent.reason), '定義域の外の点の接線は出さない'); }
{ const A = analyzeFunction('sqrt(1-x^2)'); ok(A.domain.undefinedRanges.length === 2, '√(1−x²) の定義域 [−1,1] の外を見つける'); }
// 不定積分（表）と確かめ
{ const A = analyzeFunction('3cos(2x+1) - 2/(3x-1)'); ok(A.antideriv.status === 'exact', '3cos(2x+1)−2/(3x−1) の原始関数');
  const Fp = fnOf(simplify(diff(A.antideriv.ast, 'x'))), f = fnOf(parse('3cos(2x+1) - 2/(3x-1)'));
  ok([-1, 0.1, 2].every(x => close(Fp(x), f(x), 1e-12)), '求めた原始関数を微分すると元に戻る'); }
{ const A = analyzeFunction('e^(-x^2)'); ok(A.antideriv.status === 'none', 'e^(−x²) の原始関数は求めない（初等関数で書けない）'); }
{ ok(antiderivative(parse('x sin x'), 'x') === null, 'x sin x は表に無い（部分積分は扱わない）→ 求めない'); }
// 入力の誤り
{ const A = analyzeFunction('x^2 + k'); ok(A.error && A.unknown.includes('k'), '値の決まっていない文字を知らせる'); }
{ const A = analyzeFunction('x^2+'); ok(!!A.error, '書き方の誤り'); }
// パラメータを変えると結果が変わる
{ const a1 = analyzeFunction('a x^3 - 3x', { params: { a: 1 } }), a2 = analyzeFunction('a x^3 - 3x', { params: { a: 4 } });
  ok(a1.table.points[1].xTeX === '1' && a2.table.points[1].xTeX === '\\frac{1}{2}', 'a=1 → 極小 x=1、a=4 → x=1/2'); }

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
