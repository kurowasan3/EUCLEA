// 数学ワークベンチの敵対的監査（2026-12-17）で見つけた不具合の再現テストと、境界・退化・異常入力のテスト
//   各項目の期待値は、数学的に導いた正しい結果（コメントに根拠）。高精度の参照値は mpmath（30 桁）で別に求めた。
import { Q, P, Surd, allRoots, sturmCount } from '../js/rational.js';
import { parse } from '../js/parser.js';
import { analyzeFunction, integrate, fnOf, verifyDerivative, simplify, diff, constQ, toPoly, cmpQSurd, checkInput } from '../js/cas.js';
import { parseMatrix as pm, eigen, M, det, inverse, rref, solve, nullspace, charPoly } from '../js/linalg.js';
import { Graph } from '../js/graph.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const close = (a, b, tol) => Math.abs(a - b) <= tol * (1 + Math.abs(b));

// ================================================================ A1 定積分：端が無理数なのに「厳密」
//   ∫₀^π x dx = π²/2 は有理数ではない。π を倍精度の小数にした有理数で計算した値を厳密と表示してはいけない。
{ const r = analyzeFunction('x', { interval: ['0', 'pi'] }).integral;
  ok(r.status === 'approx' && close(r.value, Math.PI ** 2 / 2, 1e-14), `A1 ∫₀^π x dx は近似（π²/2）：${r.status} ${r.value}`); }
{ const r = analyzeFunction('x^2', { interval: ['0', 'sqrt 2'] }).integral;
  ok(r.status === 'approx' && close(r.value, 2 * Math.SQRT2 / 3, 1e-14), 'A1 ∫₀^√2 x² dx = 2√2/3 は近似'); }
{ const r = analyzeFunction('x^2', { interval: ['1/3', '2/3'] }).integral;
  ok(r.status === 'exact' && r.valueTeX === '\\frac{7}{81}', `A1 端が分数なら厳密：∫_{1/3}^{2/3} x² = (8−1)/81 = 7/81（${r.valueTeX}）`); }
{ const r = analyzeFunction('x^3-3x', { interval: ['0', '0.1'] }).integral;
  ok(r.status === 'exact' && r.valueTeX === '-\\frac{599}{40000}', 'A1 端が有限小数（文字列）なら厳密'); }
{ const r = analyzeFunction('x', { interval: [0, 0.1] }).integral;
  ok(r.status === 'approx', 'A1 端が数（倍精度）で整数でないときは、入力の表記が分からないので厳密としない'); }

// ================================================================ A2 接線：入力した点と違う点で「厳密」
//   x₀ = 1/3 と入れたら、0.3333333333333333 ではなく 1/3 で厳密に：f(x)=x² → f(1/3)=1/9、f′(1/3)=2/3
{ const T = analyzeFunction('x^2', { at: '1/3' }).tangent;
  ok(T.status === 'exact' && T.exact.x0.eq(new Q(1n, 3n)) && T.exact.y0.eq(new Q(1n, 9n)) && T.exact.m.eq(new Q(2n, 3n)), 'A2 x₀=1/3 の接線を 1/3 で厳密に'); }
{ const T = analyzeFunction('x^2', { at: 'pi' }).tangent;
  ok(T.status === 'approx' && close(T.m, 2 * Math.PI, 1e-14), 'A2 x₀=π は有理数でないので近似'); }

// ================================================================ A3 数値積分：細い山を見落として 0（誤差 0）
//   ∫_{−5}^{5} e^{−10⁶(x−0.123)²} dx = √π/1000 ≈ 0.0017724538509055（mpmath）
{ const r = analyzeFunction('e^(-1000000(x-0.123)^2)', { interval: ['-5', '5'] }).integral;
  ok(r.status === 'approx' && close(r.value, 0.0017724538509055160, 1e-9), `A3 細い山の積分 √π/1000（得た値 ${r.value}）`); }
{ const r = analyzeFunction('e^(-1000(x-0.5)^2)', { interval: ['0', '1'] }).integral;
  ok(close(r.value, Math.sqrt(Math.PI / 1000), 1e-10), 'A3 ∫₀¹ e^{−1000(x−0.5)²} ≈ √(π/1000)（区間の外の裾は 1e−27 未満）'); }
{ const r = analyzeFunction('sin x', { interval: ['0', '1000'] }).integral;
  ok(close(r.value, 1 - Math.cos(1000), 1e-10), '∫₀^1000 sin x = 1 − cos 1000（振動）'); }
{ const r = analyzeFunction('sin(1/x)', { interval: ['0.001', '1'] }).integral;
  ok(close(r.value, 0.504066497877487051694, 1e-10), '∫_{0.001}^1 sin(1/x) dx = 0.50406649787748705（mpmath）'); }
{ const r = analyzeFunction('x^(-0.999)', { interval: ['0.0001', '1'] }).integral;
  ok(close(r.value, 9.16805510723242550679, 1e-10), '∫_{10⁻⁴}^1 x^{−0.999} dx = 1000(1−10^{−0.004}) = 9.168055107232425（mpmath）'); }
{ const r = analyzeFunction('e^x', { interval: ['0', '700'] }).integral;
  ok(close(r.value, 1.01423205473500450945e304, 1e-12), '∫₀^700 e^x = e^700 − 1（値が非常に大きい）'); }
{ const r = analyzeFunction('sin x', { interval: ['0', '2pi'] }).integral;
  ok(Math.abs(r.value) < 1e-12, '∫₀^{2π} sin x ≈ 0（値が 0 に近い）'); }
{ const r = analyzeFunction('e^x', { interval: ['1', '1.000000000001'] }).integral;
  ok(close(r.value, Math.E * 1e-12, 1e-6), '非常に狭い区間'); }
{ const r = analyzeFunction('e^x', { interval: ['1', '0'] }).integral;
  ok(close(r.value, -(Math.E - 1), 1e-13), '向きが逆の区間は符号が反転'); }
{ const r = analyzeFunction('tan x', { interval: ['-1.5', '1.5'] }).integral;
  ok(Math.abs(r.value) < 1e-12 && r.status === 'approx', '∫_{−1.5}^{1.5} tan x = 0（奇関数、π/2 をまたがない）'); }
// 誤差の見積もりは保証された上界ではないことを結果に持たせる
{ const r = analyzeFunction('sin x', { interval: ['0', '1'] }).integral;
  // Phase 2（2026-12-17）：区間演算による「保証された範囲」bound を別に持つようになった。推定値 err を保証と混同しないことは同じ
  ok(r.errKind === 'estimate' && (!r.bound || (r.bound.lo <= 1 - Math.cos(1) && 1 - Math.cos(1) <= r.bound.hi)), '数値積分の誤差は「推定値」（保証された上界ではない）として返す。保証された範囲 bound は区間演算で別に'); }

// 広義積分・特異積分・主値積分は計算しない（理由を区別して）
const why = (f, a, b) => analyzeFunction(f, { interval: [a, b] }).integral;
{ const r = why('1/sqrt(x)', '0', '1'); ok(r.status === 'none' && r.kind === 'improper-endpoint', `∫₀¹ 1/√x（端の特異点：広義積分）は計算しない（${r.kind}）`); }
{ const r = why('1/x', '-1', '1'); ok(r.status === 'none' && r.kind === 'interior-singularity', `∫_{−1}^1 1/x（内部の特異点。主値でも扱わない）は計算しない（${r.kind}）`); }
{ const r = why('1/sqrt(abs(x-0.3))', '0', '1'); ok(r.status === 'none', '∫₀¹ 1/√|x−0.3|（内部の可積分特異点）も計算しない'); }
{ const r = why('1/x^2', '-1', '2'); ok(r.status === 'none' && r.kind === 'interior-singularity', '∫_{−1}^2 1/x²（格子点に 0 が無い）は計算しない'); }
{ const r = why('ln x', '0', '1'); ok(r.status === 'none', '∫₀¹ ln x は端で定まらないので計算しない'); }
{ const r = why('e^(-x)', '0', 'infinity'); ok(r.status === 'none' && r.kind === 'input', `∫₀^∞ e^{−x} は扱わない（区間の端が数でない）`); }
{ const r = why('x/x', '-1', '2'); ok(r.status === 'none' && r.kind === 'interior-singularity', '∫_{−1}^2 x/x：x=0 で定義されない（格子が 0 を通らなくても見つける）'); }

// ================================================================ A4 長い小数・大きな整数の桁が落ちる
ok(constQ(parse('0.12345678901234567890')).eq(Q.parse('0.12345678901234567890')), 'A4 20 桁の小数を入力どおりの有理数に');
ok(constQ(parse('12345678901234567890')).eq(Q.parse('12345678901234567890')), 'A4 20 桁の整数を入力どおりに');
{ const r = analyzeFunction('x', { interval: ['0', '12345678901234567890'] }).integral;
  ok(r.status === 'exact' && r.valueTeX === '76207893766194183750952599937509526050', `A4 ∫₀^N x dx = N²/2 を厳密に（${r.valueTeX}）`); }
ok(toPoly(parse('0.1x + 0.2x'), 'x')[1].eq(new Q(3n, 10n)), 'A4 0.1x+0.2x の係数は 3/10（0.30000000000000004 ではない）');

// ================================================================ A5 増減表：細かい振動を数値で調べきれないのに極値を出す
{ const A = analyzeFunction('sin(1000x)', { range: [-6, 6] });
  ok(A.table.status === 'none', `A5 sin(1000x) を表示範囲 [−6,6] で：調べきれないので増減表を出さない（${A.table.status}）`); }
{ const A = analyzeFunction('sin(1000x)', { range: [0, 0.01] });
  const mx = A.table.points.filter(p => p.ext === 'max'), mn = A.table.points.filter(p => p.ext === 'min');
  ok(mx.length && mx.every(p => close(p.value, 1, 1e-9)) && mn.every(p => close(p.value, -1, 1e-9)), 'A5 範囲を狭めれば、極大は値 1、極小は値 −1'); }
{ const A = analyzeFunction('sin x', { range: [-7, 7] });
  ok(A.table.points.every(p => p.ext === 'max' ? close(p.value, 1, 1e-9) : p.ext === 'min' ? close(p.value, -1, 1e-9) : true), 'sin x の極大はすべて 1、極小はすべて −1'); }

// ================================================================ A6 定義域の外の臨界点
//   f = ln x + x²/2 + 2x：f′ = 1/x + x + 2 = (x+1)²/x は x=−1 で 0 だが、x=−1 は定義域 (0,∞) の外
{ const A = analyzeFunction('ln(x) + x^2/2 + 2x', { range: [-6, 6] });
  ok(!A.table.points.some(p => p.kind === 'crit' && p.x < 0), 'A6 定義域の外（x=−1）を臨界点にしない'); }

// ================================================================ A7 途中で ∞ になる式を「定義される」とする
//   1/(1/x) と (x⁻¹)⁻¹ は x=0 で定義されない（1/x が定義されない）。浮動小数点では 1/∞ = 0 になってしまう。
{ const f = fnOf(parse('1/(1/x)')); ok(Number.isNaN(f(0)), 'A7 1/(1/x) の x=0 は定まらない'); }
{ const A = analyzeFunction('(x^(-1))^(-1)', { range: [-6, 6] });
  ok(!A.table.points.some(p => p.kind === 'corner') && A.domain.breaks.some(b => Math.abs(b.x) < 1e-9), 'A7 (x⁻¹)⁻¹ の x=0 は「微分できない点」ではなく「定義されない点」'); }
ok(simplify(parse('(x^(-1))^(-1)')).t !== 'var', 'A7 簡約で (x⁻¹)⁻¹ を x にしない（定義域が広がる）');
ok(simplify(parse('(x^2)^3')).b.v === 6, '正の整数乗どうしの (x²)³ = x⁶ はまとめてよい');

// ================================================================ A8 格子に乗らない孤立した特異点
{ const A = analyzeFunction('x/x', { range: [-5, 7] });
  ok(A.domain.breaks.some(b => Math.abs(b.x) < 1e-12 && b.exact), `A8 x/x の x=0（分母の根、厳密）を見つける`); }
{ const A = analyzeFunction('1/(x^2-2)', { range: [-5, 7] });
  const s = A.domain.breaks.filter(b => b.exact).map(b => b.xTeX).join(',');
  ok(s === '-\\sqrt{2},\\sqrt{2}', `A8 1/(x²−2) の特異点 ±√2 を厳密に（${s}）`); }
{ const A = analyzeFunction('x+1/x', { range: [-6.3, 5.1] });
  ok(A.table.points.some(p => p.kind === 'break' && Math.abs(p.x) < 1e-12), 'A8 x+1/x の x=0 を増減表の区切りに');
  const ext = A.table.points.filter(p => p.ext).map(p => `${p.ext}@${Math.round(p.x)}=${Math.round(p.value)}`).join(',');
  ok(ext === 'max@-1=-2,min@1=2', `x+1/x：x=−1 で極大 −2、x=1 で極小 2（極大値 < 極小値でもよい）（${ext}）`); }

// ================================================================ A9 どこでも定義されない式
for (const f of ['1/0', 'sqrt(-1-x^2)', 'ln(-1-x^2)']) {
  const A = analyzeFunction(f, { range: [-6, 6] });
  ok(!!A.error && !A.deriv, `A9 ${f}：表示範囲で定義されないので、導関数・増減表を出さない（${A.error}）`);
}

// ================================================================ A10 数値微分の桁落ちで、正しい導関数を「合わない」とする
for (const f of ['x + 10^20', '10^15 + sin x', '10^20 x', 'x^2 - 10^12']) {
  const A = analyzeFunction(f, { range: [-6, 6] });
  ok(A.deriv.status === 'exact', `A10 ${f} の導関数を表示する（${A.deriv.reason || A.deriv.tex}）`);
}
// 照合は誤った導関数を通さない（感度）
{ const f = fnOf(parse('x + 10^20')), g = fnOf(parse('2')); ok(!verifyDerivative(f, g).ok, 'A10 大きな定数があっても、誤った導関数 2 は不合格'); }
{ const f = fnOf(parse('sin x')), g = fnOf(parse('cos(x) + 1e-5')); ok(!verifyDerivative(f, g).ok, '1e−5 ずれた導関数は不合格'); }

// ================================================================ A12 f が定義されない所に f′ を描かない
{ const A = analyzeFunction('0*ln(x)', { range: [-6, 6] });
  ok(A.plot && Number.isNaN(A.plot.d1(-1)) && A.plot.d1(2) === 0, 'A12 0·ln x の f′ は x<0 で描かない（x=2 では 0）'); }
{ const A = analyzeFunction('sqrt(x)', { range: [-6, 6] });
  ok(Number.isNaN(A.plot.d1(-1)) && Number.isNaN(A.plot.d2(-1)) && close(A.plot.d1(4), 0.25, 1e-14), 'A12 √x の f′・f″ は x<0 で描かない'); }

// ================================================================ A15 対角化：重根が有理数でないとき・実数か複素数かの判定
{ const E = eigen(pm('0 -1 1 0;1 0 0 1;0 0 0 -1;0 0 1 0'));   // (λ²+1)²、A−iI の階数 3 → ジョルダン細胞
  ok(E.diag.ok === false, `A15 固有値 ±i（重複度2）で対角化できない 4×4 を判定（${E.diag.why}）`); }
{ const E = eigen(pm('0 -1 0 0;1 0 0 0;0 0 0 -1;0 0 1 0'));   // 回転2つの直和：(λ²+1)² だが対角化できる
  ok(E.diag.ok === true && E.diag.field === 'C', 'A15 回転の直和は複素数の範囲で対角化できる'); }
{ const E = eigen(pm('0 -1e-15;1e-15 0'));   // λ² + 10⁻³⁰：固有値 ±10⁻¹⁵ i（実数でない）
  ok(E.diag.field === 'C' && E.values.every(v => !v.real), 'A15 虚部が非常に小さい複素固有値を実数としない'); }
{ const E = eigen(pm('0 0 -1;1 0 3;0 1 0'));   // λ³ − 3λ + 1：実根 3 つ（判別式 81 > 0）、どれも有理数でない
  ok(E.values.length === 3 && E.values.every(v => v.real && !v.exact) && E.diag.field === 'R', 'A15 有理数でない実固有値 3 つ（実数の範囲で対角化できる）'); }

// ================================================================ A16 大きな整数の固有値を近似と出す
{ const E = eigen(pm('1000000000000000 0;0 3000000000000001'));
  ok(E.values.every(v => v.exact) && E.values.map(v => v.exact.toTeX()).join() === '1000000000000000,3000000000000001', 'A16 対角成分が大きな整数でも固有値を厳密に'); }

// ================================================================ A18 異常な入力で止まらない・分かるエラー
{ const deep = '('.repeat(3000) + 'x' + ')'.repeat(3000); const A = analyzeFunction(deep); ok(!!A.error, `A18 深い入れ子は断る（${A.error && A.error.slice(0, 30)}）`); }
{ const long = Array(400).fill('sin(x)').join('+'); const t = Date.now(); const A = analyzeFunction(long); ok(!!A.error && Date.now() - t < 500, `A18 長すぎる式は断る（${A.error && A.error.slice(0, 30)}）`); }
{ const t = Date.now(); const A = analyzeFunction('(x+1)^1000'); ok(Date.now() - t < 3000 && !A.error, `巨大な指数でも止まらない（${Date.now() - t}ms）`); }
{ const t = Date.now(); const q = constQ(parse('((2^64)^64)^64')); ok(Date.now() - t < 500, `A18 巨大な定数の累乗で止まらない（${Date.now() - t}ms、${q === null ? '扱わない' : 'Q'}）`); }
for (const [s, re] of [['', /空/], ['x+*2', /./], ['(x+1', /括弧/], ['foo(x)', /./], ['x^', /./]]) {
  const A = analyzeFunction(s); ok(!!A.error && re.test(A.error), `入力の誤り「${s}」：${A.error}`);
}

// ================================================================ 記号微分：深い入れ子・高階・パラメータ（既知の導関数と、ランダムな式の差分検証）
{ const f = 'sin(e^(cos(x^2+1))) / (1 + ln(2 + x^2))';
  const d = fnOf(simplify(diff(parse(f), 'x')));
  // 手で導いた導関数
  const want = (x) => { const u = Math.cos(x * x + 1), E = Math.exp(u), L = Math.log(2 + x * x);
    const num = Math.cos(E) * E * (-Math.sin(x * x + 1)) * 2 * x * (1 + L) - Math.sin(E) * (2 * x / (2 + x * x));
    return num / (1 + L) ** 2; };
  ok([-1.7, -0.3, 0.4, 1.9].every(x => close(d(x), want(x), 1e-12)), '深い入れ子の合成関数の導関数（手で導いた式と一致）'); }
{ // 高階：d⁴/dx⁴ e^{2x} sin x = −7·e^{2x}(…)。ここでは (D⁴) を4回の記号微分で、閉じた式 Im((2+i)⁴ e^{(2+i)x}) と照合
  let a = parse('e^(2x) sin x'); for (let k = 0; k < 4; k++) a = simplify(diff(a, 'x'));
  const f = fnOf(a); const want = (x) => Math.exp(2 * x) * (-7 * Math.sin(x) + 24 * Math.cos(x));   // (2+i)⁴ = −7+24i
  ok([-1, 0.2, 1.3].every(x => close(f(x), want(x), 1e-11)), '4階導関数 D⁴(e^{2x} sin x) = e^{2x}(−7 sin x + 24 cos x)'); }
{ const A = analyzeFunction('a x^b', { params: { a: 3, b: 2.5 }, range: [0.1, 5] });
  const d = A.deriv.df; ok(close(d(4), 3 * 2.5 * 4 ** 1.5, 1e-13), 'パラメータを含む x^b の導関数 a·b·x^{b−1}'); }
// 乱数の式：記号の導関数と、高精度の差分（複素ステップ法は使えないので、2つの刻みの中心差分＋リチャードソン）を、定義域の中で照合
{ let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const leaf = () => ['x', String(1 + Math.floor(rnd() * 5)), 'x'][Math.floor(rnd() * 3)];
  const gen = (d) => { if (d === 0) return leaf(); const r = rnd();
    if (r < 0.25) return `(${gen(d - 1)}+${gen(d - 1)})`; if (r < 0.45) return `(${gen(d - 1)}*${gen(d - 1)})`;
    if (r < 0.55) return `(${gen(d - 1)})/(2+(${gen(d - 1)})^2)`; if (r < 0.65) return `(${gen(d - 1)})^3`;
    return `${['sin', 'cos', 'exp', 'atan', 'sqrt', 'ln'][Math.floor(rnd() * 6)]}(${r < 0.9 ? '' : '1+'}(${gen(d - 1)})${['sqrt', 'ln'].includes('') ? '' : ''})`; };
  let tried = 0, agree = 0;
  for (let k = 0; k < 150; k++) {
    const src = gen(3); let ast; try { ast = parse(src); } catch { continue; }
    const f = fnOf(ast), df = fnOf(diff(ast, 'x'));
    for (const x of [-1.3, -0.4, 0.35, 0.9, 1.7]) {
      const y = f(x), dy = df(x); if (!Number.isFinite(y) || !Number.isFinite(dy) || Math.abs(y) > 1e6) continue;
      const h = 1e-4, D = (h) => (f(x + h) - f(x - h)) / (2 * h); const nd = (4 * D(h / 2) - D(h)) / 3;
      if (!Number.isFinite(nd) || Math.abs(D(h) - D(h / 2)) > 1e-3 * (1 + Math.abs(nd))) continue;   // 近くに特異点
      tried++; if (Math.abs(nd - dy) <= 1e-6 * (1 + Math.abs(dy))) agree++; else console.log('   不一致', src, x, nd, dy);
    }
  }
  ok(tried > 300 && agree === tried, `乱数の式 150 個：記号の導関数と差分が一致（${agree}/${tried} 点）`); }

// 簡約の安全性：値を変えない・定義域を広げない（0·X、X⁰、0/X は表示用。数値計算は簡約前の式で行う）
{ const A = analyzeFunction('x*ln(x)', { range: [-3, 3] });
  ok(Number.isNaN(A.deriv.df(-1)), '導関数の数値は簡約前の式で：x ln x の f′ は x<0 で定まらない'); }

// ================================================================ 増減表：厳密と表示する条件（符号は有理数の点で厳密に評価）
{ const A = analyzeFunction('x^3-3x');
  ok(A.table.status === 'exact' && A.table.signProof === 'exact', '多項式の増減表は、区間の符号を有理数の点で厳密に決める'); }
{ const A = analyzeFunction('x^4-2x^2');
  ok(A.table.points.map(p => p.ext).join() === 'min,max,min', 'x⁴−2x²：極小・極大・極小'); }
{ const A = analyzeFunction('x^3');
  const p = A.table.points[0]; ok(p.ext === null && p.kind === 'crit' && A.table.signs.join() === '1,1', 'x³：臨界点 0 は極値でない（臨界点≠極値）'); }
{ const A = analyzeFunction('(x-1)^2 (x+2)^3');   // f′ = (x−1)(x+2)²(5x+1)：x=−2（重根、符号変化なし）、x=−1/5（極大）、x=1（極小）
  const s = A.table.points.map(p => `${p.xTeX}:${p.ext}`).join(',');
  ok(s === '-2:null,-\\frac{1}{5}:max,1:min', `重根を持つ導関数の符号（${s}）`); }
{ const A = analyzeFunction('|x|');
  ok(A.table.points.some(p => p.kind === 'corner' && p.ext === 'min'), '|x|：x=0 は微分できない点で極小'); }
{ const A = analyzeFunction('1/x');
  ok(!A.table.points.some(p => p.ext), '1/x：極値なし（x=0 は定義されない）'); }
{ const A = analyzeFunction('ln x');
  ok(!A.table.points.some(p => p.ext) && A.table.signs.filter(s => s !== null).every(s => s === 1), 'ln x：定義域で単調増加、極値なし'); }
{ const A = analyzeFunction('sqrt(x)');
  ok(A.table.points.length === 1 && A.table.points[0].kind === 'edge', '√x：x=0 は定義域の端（微分できない点として二重に数えない）'); }
{ const A = analyzeFunction('x^(2/3)');
  ok(A.table.points.some(p => p.kind === 'corner' && Math.abs(p.x) < 1e-9 && p.ext === 'min'), 'x^{2/3}：x=0 は尖点（微分できない）で極小'); }
{ const A = analyzeFunction('abs(x^2-1)');
  const s = A.table.points.map(p => `${p.kind}:${Math.round(p.x)}:${p.ext}`).join(',');
  ok(s === 'corner:-1:min,crit:0:max,corner:1:min', `|x²−1|：±1 は角で極小、0 は極大（${s}）`); }

// ================================================================ 有理数
ok(new Q(-6n, -8n).toString() === '3/4' && new Q(0n, -5n).toString() === '0' && Q.parse('3/-6').toString() === '-1/2', '符号と約分の正規化');
{ let ok2 = true; let seed = 3; const r = () => BigInt(Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * 2e9));
  for (let k = 0; k < 300; k++) { const a = new Q(r() * 10n ** 12n + 1n, r() || 1n), b = new Q(r(), r() || 1n);
    for (const c of [a.add(b), a.sub(b), a.mul(b), b.isZero() ? a : a.div(b)]) {
      const g = (x, y) => { x = x < 0n ? -x : x; while (y) [x, y] = [y, x % y]; return x; };
      if (c.d <= 0n || g(c.n, c.d) !== 1n && c.n !== 0n || (c.n === 0n && c.d !== 1n)) ok2 = false; }
    if (!a.add(b).sub(b).eq(a) || (!b.isZero() && !a.div(b).mul(b).eq(a))) ok2 = false; }
  ok(ok2, '乱数の大きな分数 300 組：結果は常に既約・分母が正、(a+b)−b=a、(a/b)·b=a'); }
ok(Q.parse('9007199254740993').toString() === '9007199254740993', '2⁵³+1（安全整数の範囲外）を正確に');

// ================================================================ 線形代数：構成した例・退化ケース
ok(det(pm('0 0;0 0')).isZero() && rref(pm('0 0;0 0')).rank === 0 && nullspace(pm('0 0;0 0')).length === 2, '零行列：det 0、階数 0、零空間 2 次元');
ok(det(pm('5')).eq(Q.of(5)) && inverse(pm('5'))[0][0].eq(new Q(1n, 5n)), '1×1');
ok(det(pm('1 2 3;1 2 3;4 5 6')).isZero() && rref(pm('1 2 3;1 2 3;4 5 6')).rank === 2, '同じ行を持つ行列');
ok(det(pm('1 1 3;2 2 5;4 4 6')).isZero(), '同じ列を持つ行列');
{ const A = pm('2 3 0 0 0 0 0 0;0 2 3 0 0 0 0 0;0 0 2 3 0 0 0 0;0 0 0 2 3 0 0 0;0 0 0 0 2 3 0 0;0 0 0 0 0 2 3 0;0 0 0 0 0 0 2 3;0 0 0 0 0 0 0 2');
  ok(det(A).eq(Q.of(256)) && M.eq(M.mul(A, inverse(A)), M.id(8)), '8×8（最大）の上三角：det = 2⁸、A·A⁻¹=I');
  const E = eigen(A); ok(E.values.length === 1 && E.values[0].mult === 8 && E.values[0].geom === 1 && E.diag.ok === false, '8×8 のジョルダン細胞：固有値 2（代数的重複度 8、幾何的重複度 1）'); }
{ const A = pm('12345678901234567 0;0 98765432109876543'); ok(det(A).eq(Q.parse('12345678901234567').mul(Q.parse('98765432109876543'))), '大きな整数の行列式'); }
{ const s = solve(pm('1 1;1 1'), [Q.of(2), Q.of(2)]); ok(s.kind === 'many' && M.mulVec(pm('1 1;1 1'), s.x).map(String).join() === '2,2', '無数の解の特殊解は本当に解'); }
// 2×2 の判別式の3つの場合
{ const cases = [['1 2;2 1', 'real2'], ['1 1;0 1', 'double'], ['1 -2;1 1', 'complex']];
  for (const [s, kind] of cases) { const E = eigen(pm(s)); const D = (() => { const [[a, b], [c, d]] = pm(s); return a.add(d).pow(2).sub(a.mul(d).sub(b.mul(c)).mul(4)); })();
    const got = D.sign() > 0 ? 'real2' : D.isZero() ? 'double' : 'complex';
    ok(got === kind && (kind === 'real2' ? E.values.length === 2 && E.values.every(v => v.real) : kind === 'double' ? E.values.length === 1 && E.values[0].mult === 2 : E.values.every(v => !v.real)), `2×2 の判別式 ${kind}`); } }
// 複素固有値の固有ベクトル（2×2）：A v = λ v を Q(i) で厳密に
{ const A = pm('1 -2;1 1'); const E = eigen(A);
  for (const v of E.values) { const [x, y] = v.vector2, lam = v.exact, r = lam.r;
    const row = (p, q) => x.mul(new Surd(p, Q.of(0), r)).add(y.mul(new Surd(q, Q.of(0), r)));
    const e1 = row(A[0][0], A[0][1]), l1 = lam.mul(x), e2 = row(A[1][0], A[1][1]), l2 = lam.mul(y);
    ok(e1.a.eq(l1.a) && e1.b.eq(l1.b) && e2.a.eq(l2.a) && e2.b.eq(l2.b), `複素固有値 ${lam.toTeX()} の固有ベクトルが A v = λ v`); } }
// 固有ベクトルの一次独立（重根で固有空間が2次元）
{ const E = eigen(pm('2 0 0;0 2 0;0 0 5')); const V = E.values.find(v => v.mult === 2).vectors; ok(rref(V).rank === 2, '重根 2 の固有空間の基底 2 本は一次独立'); }
// シュトゥルム列：異なる実根の数
ok(sturmCount(P.norm([Q.of(1), Q.of(-3), Q.of(0), Q.of(1)])) === 3 && sturmCount(P.norm([Q.of(1), Q.of(0), Q.of(1)])) === 0 && sturmCount(P.norm([Q.of(-2), Q.of(0), Q.of(0), Q.of(1)])) === 1, 'シュトゥルム列：x³−3x+1 は3、x²+1 は0、x³−2 は1');
// 有理数と a+b√r の比較（厳密）
ok(cmpQSurd(Q.parse('1.41421356'), new Surd(0, 1, 2n)) < 0 && cmpQSurd(Q.parse('1.41421357'), new Surd(0, 1, 2n)) > 0 && cmpQSurd(Q.of(-1), new Surd(0, -1, 2n)) > 0, '有理数と √2 の大小を厳密に');

// ================================================================ A14 グラフ：跳びのある関数を縦線で結ばない
{ const calls = []; const ctx = { beginPath() {}, moveTo(x, y) { calls.push(['M', x, y]); }, lineTo(x, y) { calls.push(['L', x, y]); } };
  const fake = { ctx, W: 400, H: 300, wx: (px) => -5 + px / 40, sy: (y) => 150 - y * 40, wy: (py) => (150 - py) / 40, jumpBetween: Graph.prototype.jumpBetween };
  Graph.prototype.pathFx.call(fake, (s) => Math.floor(s.x), { x: 0 });
  const vertical = calls.some((c, i) => c[0] === 'L' && i && Math.abs(c[2] - calls[i - 1][2]) >= 39 && Math.abs(c[1] - calls[i - 1][1]) <= 1);
  ok(!vertical, 'A14 floor(x) の跳びを縦線で結ばない');
  const moves = calls.filter(c => c[0] === 'M').length; ok(moves >= 10, `floor(x) は区間ごとに線を切る（${moves} 本）`);
  calls.length = 0; Graph.prototype.pathFx.call(fake, (s) => Math.exp(2 * s.x) / 3000 - 1, { x: 0 });
  ok(calls.filter(c => c[0] === 'M').length === 1, '急でも連続な e^{2x}/3000 − 1 は1本の線（画面の中）'); }

// ================================================================ 近似の固有値の誤差の目安は、本当の誤差以上
{ const E = eigen(pm('0 0 2;1 0 0;0 1 0')); const real = E.values.find(v => v.real);
  ok(Math.abs(real.approx.re - Math.cbrt(2)) <= real.err && real.err < 1e-12, `λ³=2 の実固有値の誤差の目安（${real.err.toExponential(1)}）は本当の誤差以上`); }
{ // ウィルキンソン型：根 1..12 を持つ多項式を少し乱すと根が大きく動く（悪条件）。目安が大きくなることを確かめる
  let p = [Q.of(1)]; for (let k = 1; k <= 12; k++) p = P.mul(p, [Q.of(-k), Q.of(1)]);
  p[11] = p[11].add(new Q(1n, 10n ** 7n));
  const rs = allRoots(p).filter(r => !r.exact);
  ok(rs.length > 0 && rs.every(r => Number.isFinite(r.err)) && Math.max(...rs.map(r => r.err)) > 1e-9, `悪条件の多項式では誤差の目安が大きい（最大 ${Math.max(...rs.map(r => r.err)).toExponential(1)}）`); }

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
