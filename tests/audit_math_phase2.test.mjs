// 数学エンジンの独立検証 Phase 2（2026-12-17）：再現テストと性質のテスト
//   期待値は実装と別に、数学から導いた（各項目のコメント）。SymPy・mpmath との突き合わせは tests/differential_sympy.py。
//   記録：docs/audit/workbench-math-audit-phase2-2026-12-17.md（不具合の番号 P2-xx）
import { Q, P, Surd } from '../js/rational.js';
import { parse } from '../js/parser.js';
import { analyzeFunction, scanDomain, fnOf, diff, simplify, integrate, resolveNumber } from '../js/cas.js';
import { parseMatrix as pm, M, det, inverse, rref, eigen, charPoly } from '../js/linalg.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const close = (a, b, tol) => Math.abs(a - b) <= tol * (1 + Math.abs(b));
const safe = (f) => { try { return f(); } catch (e) { return { thrown: e.message }; } };

// ================================================================ P2-01 数の書き方の誤りを黙って別の数にする
//   「1.2.3」は数として正しくない。1.2 と読んではいけない（入力と計算の値が違う）
//   最終レビュー（2026-12-18）：この確かめを parser からワークベンチの入力（checkInput・resolveNumber）に移した。
//   parser は採点にも使われ、parser で止めると学習者の答えの採点結果が変わる（採点は変えない方針）。ワークベンチでの意図は同じ
for (const s of ['1.2.3', '2..3', '1.2.3x', '0..5']) {
  const A = analyzeFunction(s);
  ok(!!A.error && /数の書き方/.test(A.error), `P2-01 ワークベンチで「${s}」は書き方の誤り（${A.error || '読めてしまう'}）`);
  const r = resolveNumber(s);
  ok(r && r.error && /数の書き方/.test(r.error), `P2-01 区間の端・接線の点の「${s}」も書き方の誤り`);
}
{ const A = safe(() => analyzeFunction('1.2.3x')); ok(!A.thrown && !!A.error, `P2-01 ワークベンチで「1.2.3x」は例外でなくエラー表示（${A.thrown || A.error}）`); }

// ================================================================ P2-02 対応していない関数名が、文字の積として黙って読まれる
//   sec x は 1/cos x のつもりで入れられるが、s·e·c·x と読まれる。log10(x) は ln(10)·x と読まれる
for (const s of ['sec x', 'cot(x)', 'csc(x)', 'log10(x)', 'arsinh(x)', 'cosec x', 'lg(x)']) {
  const A = analyzeFunction(s);
  ok(!!A.error && /使えません|対応していません/.test(A.error), `P2-02 「${s}」は対応していない関数として知らせる（${A.error || '文字の積として計算してしまう'}）`);
}
{ const A = analyzeFunction('a sec'); ok(!!A.error, 'P2-02 文字の並び sec も同じ'); }
{ const A = analyzeFunction('exp(x)+e x+pi x'); ok(!A.error, 'exp・e・pi は使える（誤検出しない）'); }

// ================================================================ P2-03 sin・cos・tan・|u| の零点を記号で求めない（格子に当たった点しか見つからない）
//   sin x / sin x は x = kπ で定義されない。表示範囲 [−5, 7] の中は −π, 0, π, 2π（2π ≈ 6.28 < 7）
{ const A = analyzeFunction('sin(x)/sin(x)', { range: [-5, 7] });
  const s = A.domain.breaks.filter(b => b.exact).map(b => b.xTeX).join(',');
  ok(s === '-\\pi,0,\\pi,2\\pi', `P2-03 sin x / sin x の定義されない点 −π, 0, π, 2π を厳密に（${s}）`); }
{ const r = analyzeFunction('sin(x)/sin(x)', { interval: ['1', '4'] }).integral;
  ok(r.status === 'none' && r.kind === 'interior-singularity', `P2-03 ∫₁⁴ sin x/sin x は x=π で定義されないので計算しない（${r.status} ${r.value ?? ''}）`); }
//   tan x の極は x = π/2 + kπ。[−5, 7] の中は −3π/2, −π/2, π/2, 3π/2（5π/2 ≈ 7.85 は外）
{ const A = analyzeFunction('tan(x)', { range: [-5, 7] });
  const s = A.domain.breaks.filter(b => b.exact).map(b => b.xTeX).join(',');
  ok(s === '-\\frac{3\\pi}{2},-\\frac{\\pi}{2},\\frac{\\pi}{2},\\frac{3\\pi}{2}', `P2-03 tan x の極を厳密に（${s}）`); }
//   tan(2x+1) の極：2x+1 = π/2 + kπ ⇔ x = (π/2 + kπ − 1)/2
{ const A = analyzeFunction('tan(2x+1)', { range: [-2, 2] });
  const xs = A.domain.breaks.filter(b => b.exact).map(b => b.x), want = [-1, 0, 1, 2].map(k => (Math.PI / 2 + k * Math.PI - 1) / 2).filter(x => x > -2 && x < 2);
  ok(xs.length === want.length && xs.every((x, i) => close(x, want[i], 1e-14)), `P2-03 tan(2x+1) の極 x = (π/2 + kπ − 1)/2（${xs.map(x => x.toFixed(4))}）`); }
{ const A = analyzeFunction('ln(abs(x))', { range: [-5, 7] });
  ok(A.domain.breaks.some(b => b.exact && b.xTeX === '0'), 'P2-03 ln|x| の x=0 を記号で（|u| の零点 = u の零点）'); }
{ const A = analyzeFunction('1/(sin(x) cos(x))', { range: [-2, 2] });
  const s = A.domain.breaks.filter(b => b.exact).map(b => b.xTeX).join(',');
  ok(s === '-\\frac{\\pi}{2},0,\\frac{\\pi}{2}', `P2-03 積の零点：sin x cos x = 0 ⇔ x = kπ/2（${s}）`); }

// ================================================================ P2-04 定義されない点（極）を「微分できない点・極大」とする
//   1/sin²x は x = kπ で定義されない（+∞ に発散）。そこに極値は無い。極小は x = π/2 + kπ（値 1）
{ const A = analyzeFunction('1/sin(x)^2', { range: [-5, 7] });
  const atPole = A.table.points.filter(p => Math.abs(Math.sin(p.x)) < 1e-6);
  ok(atPole.length === 4 && atPole.every(p => p.kind === 'break' && !p.ext), `P2-04 1/sin²x の x=kπ は定義されない点（極値・角としない）：${atPole.map(p => p.kind + ':' + p.ext).join(',')}`);
  ok(A.table.points.filter(p => p.ext === 'min').every(p => close(p.value, 1, 1e-9)), 'P2-04 極小値はすべて 1'); }
//   数値の調べ（記号に頼らない）：左右とも +∞ に発散する極を見落とさない
{ const s = scanDomain((x) => 1 / (x - 0.1234567) ** 2, -5, 7);
  ok(s.breaks.some(b => b.kind === 'pole' && Math.abs(b.x - 0.1234567) < 1e-6), 'P2-04 両側とも +∞ の極を数値でも見つける'); }
{ const s = scanDomain((x) => 1 / Math.sin(x) ** 2, -5, 7);
  ok([-Math.PI, Math.PI, 2 * Math.PI].every(c => s.breaks.some(b => Math.abs(b.x - c) < 1e-6)), 'P2-04 1/sin²x の極 ±π, 2π を数値でも見つける'); }

// ================================================================ P2-05 数値積分：200 等分・137 等分の両方が同じ細い山を見落とす
//   両方の分け方の標本点と、定義域の調べの格子（2000 等分）から最も遠い点 c に、幅 σ の山を置く。∫ = σ√π（全体が区間の中）
{ const nodes = [];
  const XK = [0.991455371120812639, 0.949107912342758525, 0.864864423359769073, 0.741531185599394440, 0.586087235467691130, 0.405845151377397167, 0.207784955007898468, 0];
  for (const N of [200, 137]) for (let k = 0; k < N; k++) { const a = k / N, b = (k + 1) / N, c = (a + b) / 2, h = (b - a) / 2; for (const t of XK) nodes.push(c - h * t, c + h * t); }
  for (let i = 0; i <= 2000; i++) nodes.push(i / 2000);
  nodes.sort((a, b) => a - b);
  let best = 0, c = 0.5;
  for (let i = 0; i + 1 < nodes.length; i++) { if (nodes[i] < 0.3 || nodes[i + 1] > 0.7) continue; const g = nodes[i + 1] - nodes[i]; if (g > best) { best = g; c = (nodes[i] + nodes[i + 1]) / 2; } }
  const sigma = best / 40, want = sigma * Math.sqrt(Math.PI);
  const f = `e^(-((x-${c})/${sigma})^2)`;
  const r = analyzeFunction(f, { interval: ['0', '1'] }).integral;
  const wrongButConfident = r.status === 'approx' && Math.abs(r.value - want) > Math.max(r.err || 0, 1e-15) && !r.disagree && !r.unreliable;
  ok(!wrongButConfident, `P2-05 両方の分け方が見落とす山（c=${c.toFixed(6)}、σ=${sigma.toExponential(1)}、∫=${want.toExponential(4)}）：誤った値を小さな誤差推定つきで出さない（得た値 ${r.value}、推定 ${r.err}）`);
  if (r.status === 'approx' && r.bound) ok(r.bound.lo <= want && want <= r.bound.hi, `P2-05 保証された範囲 [${r.bound.lo}, ${r.bound.hi}] に本当の値がある`); }

// ================================================================ P2-06 数値積分の誤差推定が、丸め誤差を含まず小さすぎる
//   参照は解析解（ln 10・2・e−1・π/2）
for (const [f, a, b, want] of [['1/x', '1', '10', Math.log(10)], ['sin x', '0', 'pi', 2], ['e^x', '0', '1', Math.E - 1], ['1/(1+x^2)', '-1', '1', Math.PI / 2], ['sqrt(1-x^2)', '-1', '1', Math.PI / 2]]) {
  const r = analyzeFunction(f, { interval: [a, b] }).integral;
  ok(Math.abs(r.value - want) <= r.err, `P2-06 ∫ ${f}：本当の誤差 ${Math.abs(r.value - want).toExponential(1)} ≤ 推定 ${r.err.toExponential(1)}`);
}

// ================================================================ P2-07 保証された誤差の上界（区間演算）
//   滑らかで有界な関数は、区間演算で ∫ を厳密に挟める（浮動小数点の丸めを外側に広げる。初等関数の誤差は数 ulp 以内を前提）
for (const [f, a, b, want] of [['sin x', '0', 'pi', 2], ['e^(-x^2)', '-3', '3', 1.7724146965190428], ['floor(1/x)', '0.1', '1', 4861 / 2520], ['abs(x-0.3)', '-1', '1', (1.3 ** 2 + 0.7 ** 2) / 2]]) {
  const r = analyzeFunction(f, { interval: [a, b] }).integral;
  ok(r.bound && r.bound.lo <= want && want <= r.bound.hi && r.bound.hi - r.bound.lo < 1e-3 * (1 + Math.abs(want)), `P2-07 ∫ ${f} の保証された範囲（${r.bound ? `[${r.bound.lo}, ${r.bound.hi}]` : 'なし'}）に本当の値 ${want}`);
}
//   floor(1/x) の [0.1, 1]：(1/(k+1), 1/k] で floor(1/x) = k なので ∫ = Σ_{k=1}^{9} 1/(k+1) = H₁₀ − 1 = 4861/2520
{ const r = analyzeFunction('floor(1/x)', { interval: ['0.1', '1'] }).integral; ok(close(r.value, 4861 / 2520, 1e-14), `floor(1/x) の積分 = 4861/2520（${r.value}）`); }

// ================================================================ P2-08 区間の長さが 0 でも、f が定義されない点では計算しない
{ const r = analyzeFunction('ln x', { interval: ['-1', '-1'] }).integral; ok(r.status === 'none', `P2-08 ∫_{−1}^{−1} ln x：x=−1 で f が定義されない（${r.status}）`); }
{ const r = analyzeFunction('ln x', { interval: ['2', '2'] }).integral; ok(r.status === 'exact' && r.value === 0, '∫_2^2 ln x = 0'); }

// ================================================================ P2-09 定義されない点・不連続点・微分できない点の区別
{ const A = analyzeFunction('floor(x)', { range: [-2.5, 2.5] });
  ok(A.domain.breaks.filter(b => b.kind === 'jump').every(b => b.defined === true), 'P2-09 floor の跳びの点は「定義されるが連続でない」'); }
{ const A = analyzeFunction('x/x', { range: [-5, 7] }); ok(A.domain.breaks.every(b => b.defined === false), 'P2-09 x/x の x=0 は「定義されない」'); }
{ const A = analyzeFunction('x/x', { range: [-5, 7] });
  ok(A.holes && A.holes.length === 1 && A.holes[0].x === 0 && close(A.holes[0].y, 1, 1e-9), 'P2-09 x/x：グラフに穴（x=0、極限 1）を描くための点'); }
{ const A = analyzeFunction('(x^2-1)/(x-1)', { range: [-5, 7] });
  ok(A.holes && A.holes.length === 1 && close(A.holes[0].y, 2, 1e-9), '(x²−1)/(x−1)：x=1 に穴（極限 2）。x+1 と同じ関数ではない'); }
{ const A = analyzeFunction('1/x', { range: [-5, 7] }); ok(!A.holes || A.holes.length === 0, '1/x の x=0 は極なので穴として描かない'); }

// ================================================================ P2-10 幾何的重複度を、無理数・複素数の固有値で出さない
//   C = [[0,2],[1,0]]（固有値 ±√2）。diag(C, C) は対角化でき、±√2 の幾何的重複度は 2。
//   [[C, I],[O, C]] はジョルダン型で、幾何的重複度は 1（代数的重複度 2）
{ const E = eigen(pm('0 2 0 0;1 0 0 0;0 0 0 2;0 0 1 0'));
  ok(E.values.length === 2 && E.values.every(v => v.mult === 2 && v.geom === 2), `P2-10 diag(C,C)：±√2 の幾何的重複度 2（${E.values.map(v => v.geom)}）`); }
{ const E = eigen(pm('0 2 1 0;1 0 0 1;0 0 0 2;0 0 1 0'));
  ok(E.values.length === 2 && E.values.every(v => v.mult === 2 && v.geom === 1) && E.diag.ok === false, `P2-10 [[C,I],[O,C]]：±√2 の幾何的重複度 1（${E.values.map(v => v.geom)}）`); }
{ const E = eigen(pm('0 -1 1 0;1 0 0 1;0 0 0 -1;0 0 1 0'));
  ok(E.values.every(v => v.mult === 2 && v.geom === 1), `P2-10 ±i（代数的重複度 2）の幾何的重複度 1（${E.values.map(v => v.geom)}）`); }
//   λ³ − 2 の同伴行列 D を2つ並べた diag(D, D)：3 つの根それぞれ幾何的重複度 2
{ const E = eigen(pm('0 0 2 0 0 0;1 0 0 0 0 0;0 1 0 0 0 0;0 0 0 0 0 2;0 0 0 1 0 0;0 0 0 0 1 0'));
  ok(E.values.length === 3 && E.values.every(v => v.mult === 2 && v.geom === 2), `P2-10 diag(D,D)（λ³=2 の根）：幾何的重複度 2（${E.values.map(v => v.geom)}）`); }
{ const E = eigen(pm('1 2;3 4')); ok(E.values.every(v => v.geom === 1), '相異なる固有値の幾何的重複度は 1'); }

// ================================================================ 性質のテスト（乱数の有理数・行列で、恒等式を厳密に）
let seed = 271828; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const rq = () => new Q(BigInt(Math.floor((rnd() - 0.5) * 2e6)), BigInt(1 + Math.floor(rnd() * 999)));
{ let good = true;
  for (let k = 0; k < 500; k++) { const a = rq(), b = rq(), c = rq();
    if (!a.add(b).sub(b).eq(a)) good = false;
    if (!b.isZero() && !a.mul(b).div(b).eq(a)) good = false;
    if (!a.mul(b.add(c)).eq(a.mul(b).add(a.mul(c)))) good = false;   // 分配法則
    if (!a.add(b).eq(new Q(a.n * b.d + b.n * a.d, a.d * b.d))) good = false;   // a/b + c/d = (ad + bc)/bd
  }
  ok(good, '有理数：(a+b)−b=a、(ab)/b=a、分配法則、a/b+c/d=(ad+bc)/bd（500組、厳密）'); }
const rmat = (n, m = n, lim = 5) => Array.from({ length: n }, () => Array.from({ length: m }, () => Q.of(Math.floor((rnd() - 0.5) * 2 * lim))));
// 余因子展開による行列式（ガウスの消去法とは別の方法）と余因子行列
const detLap = (A) => A.length === 1 ? A[0][0] : A[0].reduce((s, a, j) => s.add(a.mul(detLap(A.slice(1).map(r => r.filter((_, k) => k !== j)))).mul(j % 2 ? -1 : 1)), Q.of(0));
const adj = (A) => A.map((_, i) => A.map((__, j) => detLap(A.filter((_, r) => r !== j).map(r => r.filter((_, c) => c !== i))).mul((i + j) % 2 ? -1 : 1)));
{ let t1 = true, t2 = true, t3 = true, t4 = true;
  for (let k = 0; k < 60; k++) { const n = 1 + Math.floor(rnd() * 4), A = rmat(n), B = rmat(n);
    if (!M.eq(M.T(M.mul(A, B)), M.mul(M.T(B), M.T(A)))) t1 = false;
    if (!det(M.mul(A, B)).eq(det(A).mul(det(B)))) t2 = false;
    if (n > 1 && !M.eq(M.mul(A, adj(A)), M.scale(M.id(n), det(A)))) t3 = false;
    if (!det(A).eq(detLap(A))) t4 = false; }
  ok(t1, '(AB)ᵀ = BᵀAᵀ（60組）'); ok(t2, 'det(AB) = det(A)det(B)（60組）'); ok(t3, 'A·adj(A) = det(A)·I（余因子は別に計算、60個）'); ok(t4, '消去法の行列式 = 余因子展開の行列式（60個）'); }
// det(λI − A) = 0 を固有値で：有理固有値は厳密に、2次の無理数・複素数は Q(√r) で厳密に
{ let good = true, cnt = 0;
  for (let k = 0; k < 80; k++) { const A = rmat(1 + Math.floor(rnd() * 4)), cp = charPoly(A), E = eigen(A);
    for (const v of E.values) { if (!v.exact) continue; cnt++;
      let r = new Surd(Q.of(0), Q.of(0), v.exact.r); for (let i = cp.length - 1; i >= 0; i--) r = r.mul(v.exact).add(new Surd(cp[i], Q.of(0), v.exact.r));
      if (!(r.a.isZero() && r.b.isZero())) good = false; } }
  ok(good && cnt > 50, `det(λI−A) = 0：厳密な固有値 ${cnt} 個を固有多項式に代入して 0（Q(√r) で厳密）`); }
// D(F) = f：原始関数の微分が f に戻る（定義域の点で、記号の微分の値と f の値を比べる）
{ let good = true, cnt = 0;
  for (const f of ['x^7-2x^3+5', '3sin(2x-1)', 'cos(x/3)+e^(2x)', '4/(3x+2)', 'sinh(x)-2cosh(3x)', '1/(1-x)+x^2']) {
    const A = analyzeFunction(f); const dF = fnOf(diff(A.antideriv.ast, 'x')), g = fnOf(parse(f));
    for (const x of [-2.3, -0.4, 0.15, 0.8, 1.9]) { const a = dF(x), b = g(x); if (!Number.isFinite(b)) continue; cnt++; if (!close(a, b, 1e-12)) good = false; } }
  ok(good && cnt > 25, `D(F) = f（${cnt} 点）`); }

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
