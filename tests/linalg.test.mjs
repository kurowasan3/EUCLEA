// 行列の厳密な計算（js/linalg.js）の数学的な正しさ
//   既知の結果に加え、乱数の整数行列で恒等式（A·A⁻¹=I、ケイリー＝ハミルトン、Av=λv、det=固有値の積）を厳密に確かめる。
import { Q, P, Surd } from '../js/rational.js';
import { parseMatrix, parseVector, M, rref, det, inverse, nullspace, solve, charPoly, eigen, texM } from '../js/linalg.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const A = (s) => parseMatrix(s);
const q = (s) => Q.parse(String(s));
const isZeroM = (X) => X.every(r => r.every(x => x.isZero()));

// ---------------------------------------------------------------- 入力
ok(M.eq(A('1 2; 3 4'), A('[[1,2],[3,4]]')) && M.eq(A('1, 2\n3, 4'), A('1 2;3 4')), '3通りの書き方');
ok(A('1/2 0.25').every(r => r[0].eq(q('1/2')) && r[1].eq(q('1/4'))), '分数と小数（0.25 → 1/4）');
let e = null; try { A('1 2; 3'); } catch (x) { e = x.message; } ok(/成分の数/.test(e || ''), '行の長さがそろわないと誤り');
e = null; try { A('1 x; 3 4'); } catch (x) { e = x.message; } ok(/1行2列/.test(e || ''), '読めない成分の場所を知らせる');
ok(parseVector('(5, 6)').map(String).join() === '5,6', 'ベクトルの入力');

// ---------------------------------------------------------------- 行列式・逆行列・階数
ok(det(A('1 2; 3 4')).eq(q(-2)), 'det [[1,2],[3,4]] = −2');
ok(det(A('2 0 0; 0 3 0; 0 0 4')).eq(q(24)), '対角行列の行列式');
ok(det(A('0 1; 1 0')).eq(q(-1)), '行の入れ替えで符号');
ok(det(A('1 2 3; 4 5 6; 7 8 9')).isZero(), '[[1..9]] は特異');
ok(det(A('1/2 1/3; 1/4 1/5')).eq(q('1/10').sub(q('1/12'))), '分数の行列式 1/10 − 1/12');
{ const H = A('1 1/2 1/3; 1/2 1/3 1/4; 1/3 1/4 1/5'); ok(det(H).eq(q('1/2160')), 'ヒルベルト行列 H₃ の行列式 1/2160');
  ok(M.eq(M.mul(H, inverse(H)), M.id(3)), 'H₃·H₃⁻¹ = I（厳密）');
  ok(inverse(H)[0][0].eq(q(9)) && inverse(H)[1][1].eq(q(192)) && inverse(H)[2][2].eq(q(180)), 'H₃⁻¹ の対角 9・192・180'); }
ok(inverse(A('1 2; 2 4')) === null, '特異行列の逆行列は無い');
ok(inverse(A('1 2 3; 4 5 6')) === null, '正方でない行列の逆行列は無い');
ok(rref(A('1 2 3; 4 5 6; 7 8 9')).rank === 2, '階数 2');
ok(rref(A('1 2; 2 4; 3 6')).rank === 1, '階数 1');
{ const r = rref(A('1 2 3; 4 5 6; 7 8 9')); ok(texM(r.R) === texM(A('1 0 -1; 0 1 2; 0 0 0')), '簡約階段形'); }
{ const N = nullspace(A('1 2 3; 4 5 6; 7 8 9')); ok(N.length === 1 && isZeroM([M.mulVec(A('1 2 3; 4 5 6; 7 8 9'), N[0])]), '零空間：A v = 0'); }

// ---------------------------------------------------------------- 連立方程式
{ const s = solve(A('2 1; 1 3'), parseVector('3 5')); ok(s.kind === 'unique' && s.x[0].eq(q('4/5')) && s.x[1].eq(q('7/5')), '一意の解 (4/5, 7/5)'); }
{ const s = solve(A('1 2; 2 4'), parseVector('3 6')); ok(s.kind === 'many' && s.basis.length === 1, '解が無数（1次元の自由度）');
  const Am = A('1 2; 2 4'); const t = q(7); const x = s.x.map((xi, i) => xi.add(t.mul(s.basis[0][i])));
  ok(M.mulVec(Am, x).map(String).join() === '3,6', '特殊解＋零空間の元も解'); }
{ const s = solve(A('1 2; 2 4'), parseVector('3 7')); ok(s.kind === 'none' && s.rankA === 1 && s.rankAug === 2, '解なし（rank A=1 < rank [A|b]=2）'); }
e = null; try { solve(A('1 2; 3 4'), parseVector('1 2 3')); } catch (x) { e = x.message; } ok(/合いません/.test(e || ''), 'b の大きさの誤り');

// ---------------------------------------------------------------- 固有多項式・固有値
const cpTeX = (s) => P.toTeX(charPoly(A(s)), 'λ');
ok(cpTeX('1 2; 3 4') === 'λ^{2} - 5λ - 2', 'det(λI−A) = λ²−5λ−2');
ok(cpTeX('2 0 0; 0 3 0; 0 0 4') === 'λ^{3} - 9λ^{2} + 26λ - 24', '対角行列の固有多項式');
{ const E = eigen(A('2 1; 1 2')); ok(E.values.map(v => v.exact.toTeX()).join() === '1,3', '[[2,1],[1,2]] の固有値 1, 3');
  const v3 = E.values[1].vectors[0]; ok(v3.map(String).join() === '1,1', 'λ=3 の固有ベクトル (1,1)');
  ok(E.diag.ok === true && E.diag.field === 'R', '実対称行列は対角化できる'); }
{ const E = eigen(A('1 2; 3 4')); ok(E.values.map(v => v.exact.toTeX()).join(' | ') === '\\frac{5}{2} - \\frac{\\sqrt{33}}{2} | \\frac{5}{2} + \\frac{\\sqrt{33}}{2}', '[[1,2],[3,4]] の固有値 (5±√33)/2（厳密）');
  // 固有ベクトル (b, λ−a) が A v = λ v を満たすかを Q(√33) で厳密に
  for (const v of E.values) {
    const [[a, b], [c, d]] = A('1 2; 3 4'), lam = v.exact, [x, y] = v.vector2;
    const Ax = x.mul(new Surd(a, Q.of(0), lam.r)).add(y.mul(new Surd(b, Q.of(0), lam.r)));
    const lx = lam.mul(x);
    ok(Ax.a.eq(lx.a) && Ax.b.eq(lx.b), `A v = λ v（λ = ${lam.toTeX()}、第1成分を厳密に）`);
    const Ay = x.mul(new Surd(c, Q.of(0), lam.r)).add(y.mul(new Surd(d, Q.of(0), lam.r))), ly = lam.mul(y);
    ok(Ay.a.eq(ly.a) && Ay.b.eq(ly.b), `A v = λ v（λ = ${lam.toTeX()}、第2成分を厳密に）`);
  } }
{ const E = eigen(A('0 -1; 1 0')); ok(E.values.map(v => v.exact.toTeX()).join() === '-i,i' && !E.values[0].real, '回転行列の固有値 ±i（複素数）');
  ok(E.diag.ok === true && E.diag.field === 'C', '複素数の範囲で対角化できる（実数の範囲ではできない）'); }
{ const E = eigen(A('1 1; 0 1')); ok(E.values.length === 1 && E.values[0].mult === 2 && E.values[0].geom === 1, 'ジョルダン細胞：固有値 1（重複度 2、固有空間の次元 1）');
  ok(E.diag.ok === false, '[[1,1],[0,1]] は対角化できない'); }
{ const E = eigen(A('2 0; 0 2')); ok(E.diag.ok === true && E.values[0].geom === 2, '2I は対角化できる（重根でも固有空間が2次元）'); }
{ const E = eigen(A('2 0 0; 1 2 0; 0 0 3')); ok(E.diag.ok === false, '3×3 の対角化できない例'); }
{ const E = eigen(A('0 0 2; 1 0 0; 0 1 0'));   // λ³ − 2：実根 2^(1/3) は近似、複素根も近似
  ok(E.values.every(v => !v.exact) && E.values.some(v => v.real && Math.abs(v.approx.re - Math.cbrt(2)) < 1e-12), 'λ³=2 の固有値は近似（厳密とは出さない）');
  ok(E.diag.ok === true, '相異なる固有値 → 対角化できる（判定は厳密）'); }
{ const E = eigen(A('4 1 2; 0 3 1; 0 0 1')); ok(E.values.map(v => v.exact.toTeX()).join() === '1,3,4', '上三角の固有値は対角成分'); }

// ---------------------------------------------------------------- 乱数の整数行列で恒等式を厳密に
let seed = 20261217;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
let inv = 0, ch = 0, ev = 0, dp = 0, rk = 0, trials = 0;
for (let t = 0; t < 120; t++) {
  const k = ri(2, 4);
  const X = Array.from({ length: k }, () => Array.from({ length: k }, () => Q.of(ri(-4, 4))));
  trials++;
  const d = det(X), Xi = inverse(X);
  if (!d.isZero()) { if (Xi && M.eq(M.mul(X, Xi), M.id(k)) && M.eq(M.mul(Xi, X), M.id(k)) && det(Xi).mul(d).eq(Q.of(1))) inv++; }
  else if (Xi === null && rref(X).rank < k) inv++;
  // ケイリー＝ハミルトン：p(A) = 0
  const c = charPoly(X);
  let S = M.scale(M.id(k), Q.of(0)), Pw = M.id(k);
  c.forEach((ci) => { S = M.add(S, M.scale(Pw, ci)); Pw = M.mul(Pw, X); });
  if (isZeroM(S)) ch++;
  // det = (−1)^k · 定数項、トレース = −(λ^{k−1} の係数)
  if (c[0].mul(Q.of(k % 2 ? -1 : 1)).eq(d) && c[k - 1].neg().eq(M.trace(X))) dp++;
  // 有理固有値の固有ベクトル：A v = λ v
  const E = eigen(X);
  if (E.values.filter(v => v.vectors).every(v => v.vectors.every(w => M.mulVec(X, w).every((x, i) => x.eq(v.exact.a.mul(w[i])))))) ev++;
  // 階数 + 零空間の次元 = 列の数
  if (rref(X).rank + nullspace(X).length === k) rk++;
}
ok(inv === trials, `逆行列：A·A⁻¹ = A⁻¹·A = I、det(A⁻¹)·det(A) = 1、特異なら無し（${inv}/${trials}）`);
ok(ch === trials, `ケイリー＝ハミルトン p(A) = 0（${ch}/${trials}）`);
ok(dp === trials, `det と trace が固有多項式の係数に一致（${dp}/${trials}）`);
ok(ev === trials, `有理固有値の固有ベクトルが A v = λ v を厳密に満たす（${ev}/${trials}）`);
ok(rk === trials, `階数＋零空間の次元＝列の数（${rk}/${trials}）`);
// 数値の固有値も、固有多項式の根として正しい（残差が小さい）
{ let good = 0, cnt = 0;
  for (let t = 0; t < 40; t++) {
    const X = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => Q.of(ri(-5, 5))));
    const E = eigen(X), c = E.charPoly.map(x => x.toNumber());
    for (const v of E.values) {
      cnt++;
      let re = 0, im = 0;
      for (let i = c.length - 1; i >= 0; i--) { const r2 = re * v.approx.re - im * v.approx.im + c[i]; im = re * v.approx.im + im * v.approx.re; re = r2; }
      if (Math.hypot(re, im) < 1e-6 * (1 + c.reduce((s, x) => s + Math.abs(x), 0))) good++;
    }
    const sum = E.values.reduce((s, v) => s + v.approx.re * v.mult, 0);
    ok(Math.abs(sum - M.trace(X).toNumber()) < 1e-8, `固有値の和 = トレース（4×4、${t + 1}個目）`);
  }
  ok(good === cnt, `数値の固有値は固有多項式の根（残差が小さい：${good}/${cnt}）`); }

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
