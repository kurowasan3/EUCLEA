// 数学的内容の数値による確かめ（Phase 8）
//   証明ではない。証明の文の誤り（符号の取り違え・条件の見落としなど）を、具体例で見つけるための独立な検査。
//   行列式・置換は整数で厳密に計算する（BigInt）。解析の項目は浮動小数点の数値計算で、許容誤差つき。
//   docs/audit/phase8-mathematical-verification.md
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
// 再現できる乱数（線形合同法）
let seed = 20261220;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// ---------------------------------------------------------------- 置換と符号（定義：sgn σ = Π_{i<j} (σ(j)−σ(i))/(j−i)）
const perms = (k) => { const out = []; const go = (a, rest) => { if (!rest.length) return out.push(a); rest.forEach((x, i) => go([...a, x], [...rest.slice(0, i), ...rest.slice(i + 1)])); }; go([], [...Array(k).keys()]); return out; };
// 有理数の積を分子・分母の BigInt で計算し、±1 になることも確かめる
const sgnDef = (s) => { let num = 1n, den = 1n; for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { num *= BigInt(s[j] - s[i]); den *= BigInt(j - i); } return { num, den }; };
const sgn = (s) => { const { num, den } = sgnDef(s); return num === den ? 1 : num === -den ? -1 : NaN; };
const compose = (s, t) => t.map(x => s[x]);            // (σ∘τ)(i) = σ(τ(i))
const inverse = (s) => { const r = []; s.forEach((x, i) => { r[x] = i; }); return r; };
const transp = (k, a, b) => { const r = [...Array(k).keys()]; r[a] = b; r[b] = a; return r; };
for (let k = 1; k <= 5; k++) {
  const P = perms(k);
  ok(P.every(s => Math.abs(sgn(s)) === 1), `S_${k}：符号は ±1（定義の積が ±1 の整数になる）`);
  ok(P.every(s => sgn(inverse(s)) === sgn(s)), `S_${k}：sgn σ⁻¹ = sgn σ`);
  if (k <= 4) ok(P.every(s => P.every(t => sgn(compose(s, t)) === sgn(s) * sgn(t))), `S_${k}：sgn(στ) = sgn σ sgn τ（すべての組）`);
  let allT = true; for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) allT &&= sgn(transp(k, a, b)) === -1;
  ok(allT, `S_${k}：互換の符号は −1`);
  // 互換の積への分解（t.la.sign-multiplicative S4 の構成）：σ(n)≠n なら (σ(n) n)σ が n を固定
  const decompose = (s) => { let cur = [...s], ts = []; for (let m = k - 1; m >= 0; m--) if (cur[m] !== m) { const t = transp(k, cur[m], m); ts.push(t); cur = compose(t, cur); } return ts; };
  ok(P.every(s => { const ts = decompose(s); let prod = [...Array(k).keys()]; for (const t of [...ts].reverse()) prod = compose(t, prod); return prod.join() === s.join() && sgn(s) === (ts.length % 2 ? -1 : 1); }), `S_${k}：S4 の構成で互換の積に分解でき、sgn = (−1)^{個数}${k === 1 ? '（n=1：恒等置換は 0 個の積）' : ''}`);
}
// 誤った「符号」の定義（逆転の数でなく、動かす点の数の偶奇）は乗法的でない：この検査が誤りを見つけられることの確かめ
{ const bogus = (s) => (s.filter((x, i) => x !== i).length % 2 ? -1 : 1);
  const P = perms(3); ok(P.some(s => P.some(t => bogus(compose(s, t)) !== bogus(s) * bogus(t))), '誤った符号の定義（動かす点の数の偶奇）は乗法性の検査で見つかる'); }

// ---------------------------------------------------------------- 行列式（定義：ライプニッツの式。整数で厳密）
const detL = (A) => { const k = A.length; if (!k) return 1n; let s = 0n; for (const p of perms(k)) { let t = BigInt(sgn(p)); for (let i = 0; i < k; i++) t *= BigInt(A[i][p[i]]); s += t; } return s; };
const T_ = (A) => A[0].map((_, j) => A.map(r => r[j]));
const mul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0)));
const randM = (k, r = 4) => Array.from({ length: k }, () => Array.from({ length: k }, () => rint(-r, r)));
const E = (k) => Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => +(i === j)));
const minor = (A, i, j) => A.filter((_, r) => r !== i).map(row => row.filter((_, c) => c !== j));
for (let k = 1; k <= 4; k++) {
  let tr = true, rl = true, sw = true, eq = true, add = true, mult = true, charz = true;
  for (let it = 0; it < 30; it++) {
    const A = randM(k), B = randM(k), C = randM(k);
    tr &&= detL(T_(A)) === detL(A);
    // 第 i 行について線形：A の第 i 行を αB_i + βC_i にした行列
    const i = rint(0, k - 1), a = rint(-3, 3), b = rint(-3, 3);
    const mk = (row) => A.map((r, q) => (q === i ? row : r));
    rl &&= detL(mk(B[i].map((x, j) => a * x + b * C[i][j]))) === BigInt(a) * detL(mk(B[i])) + BigInt(b) * detL(mk(C[i]));
    if (k >= 2) {
      const p = rint(0, k - 2), q = rint(p + 1, k - 1);
      const S = A.map((r, x) => (x === p ? A[q] : x === q ? A[p] : r));
      sw &&= detL(S) === -detL(A);
      const Q = A.map((r, x) => (x === q ? A[p] : r));                       // 第 q 行 = 第 p 行
      eq &&= detL(Q) === 0n;
      const c = rint(-3, 3), V = A.map((r, x) => (x === q ? r.map((y, j) => y + c * A[p][j]) : r));
      add &&= detL(V) === detL(A);
    }
    mult &&= detL(mul(A, B)) === detL(A) * detL(B);
    // 特徴づけ：D(B) = det(AB) は列について多重線形・交代的なので D(B) = D(E) det B
    charz &&= detL(mul(A, B)) === detL(mul(A, E(k))) * detL(B);
  }
  ok(tr, `${k} 次：det ᵗA = det A`); ok(rl, `${k} 次：行について線形`); ok(detL(E(k)) === 1n, `${k} 次：det E = 1`);
  if (k >= 2) { ok(sw, `${k} 次：行の入れ替えで符号が変わる`); ok(eq, `${k} 次：等しい 2 行で 0`); ok(add, `${k} 次：行の定数倍を加えても不変`); }
  ok(mult, `${k} 次：det(AB) = det A det B`); ok(charz, `${k} 次：特徴づけ D(B) = D(E) det B（D(B) = det(AB)）`);
}
// 交代的でない多重線形関数では特徴づけが成り立たない（定理の適用できない例）
{ const D = (B) => BigInt(B[0][0] * B[1][1]); let fails = false; for (let it = 0; it < 20; it++) { const B = randM(2); fails ||= D(B) !== D(E(2)) * detL(B); } ok(fails, '交代的でない D(B)=b₁₁b₂₂ は特徴づけの結論をみたさない'); }
// 余因子展開：すべての行・列で det A = Σ a_ij (−1)^{i+j} det A_ij、A adj A = (det A) E
const cof = (A, i, j) => ((i + j) % 2 ? -1n : 1n) * detL(minor(A, i, j));
const adj = (A) => A.length === 1 ? [[1n]] : A.map((_, i) => A.map((__, j) => cof(A, j, i)));
for (let k = 1; k <= 4; k++) {
  let row = true, col = true, ad = true, wrong = false;
  for (let it = 0; it < 15; it++) {
    const A = randM(k), d = detL(A);
    if (k >= 2) for (let i = 0; i < k; i++) {
      row &&= A[i].reduce((s, x, j) => s + BigInt(x) * cof(A, i, j), 0n) === d;
      col &&= A.reduce((s, r, q) => s + BigInt(r[i]) * cof(A, q, i), 0n) === d;
      wrong ||= A[i].reduce((s, x, j) => s + BigInt(x) * ((j % 2 ? -1n : 1n) * detL(minor(A, i, j))), 0n) !== d;   // 符号を (−1)^j と取り違えた式
    }
    const Ad = adj(A), P = A.map((r, i) => Ad[0].map((_, j) => r.reduce((s, x, q) => s + BigInt(x) * Ad[q][j], 0n)));
    ad &&= P.every((r, i) => r.every((x, j) => x === (i === j ? d : 0n)));
  }
  if (k >= 2) { ok(row && col, `${k} 次：すべての行・列での余因子展開（符号 (−1)^{i+j}）`); ok(k < 3 || wrong, `${k} 次：符号を (−1)^j と取り違えると検査で見つかる`); }
  ok(ad, `${k} 次：A adj A = (det A) E${k === 1 ? '（n=1：adj A = (1) の約束）' : ''}`);
}

// ---------------------------------------------------------------- 階数と階段形（行基本変形で階段形にし、零でない行の数と、小行列式による階数を比べる）
const frac = (a, b = 1n) => { if (b < 0n) { a = -a; b = -b; } const g = (x, y) => (y === 0n ? (x < 0n ? -x : x) : g(y, x % y)); const d = g(a, b) || 1n; return [a / d, b / d]; };
const fsub = (x, y) => frac(x[0] * y[1] - y[0] * x[1], x[1] * y[1]), fmul = (x, y) => frac(x[0] * y[0], x[1] * y[1]), fdiv = (x, y) => frac(x[0] * y[1], x[1] * y[0]);
const echelonRows = (A) => { const M = A.map(r => r.map(x => frac(BigInt(x)))); const m = M.length, k = M[0].length; let r = 0;
  for (let c = 0; c < k && r < m; c++) { const p = M.findIndex((row, i) => i >= r && row[c][0] !== 0n); if (p < 0) continue; [M[r], M[p]] = [M[p], M[r]];
    for (let i = r + 1; i < m; i++) { const f = fdiv(M[i][c], M[r][c]); M[i] = M[i].map((x, j) => fsub(x, fmul(f, M[r][j]))); } r++; }
  // 階段形の条件：零でない行が上、主成分の列は下ほど真に右
  const piv = M.map(row => row.findIndex(x => x[0] !== 0n)); const nz = piv.filter(p => p >= 0).length;
  const shape = piv.slice(0, nz).every((p, i) => p >= 0 && (i === 0 || p > piv[i - 1])) && piv.slice(nz).every(p => p < 0);
  return { nz, shape }; };
const rankMinors = (A) => { const m = A.length, k = A[0].length; for (let r = Math.min(m, k); r > 0; r--) { const rows = [], cols = [];
  const comb = (n0, rr) => { const out = []; const go = (s, a) => { if (a.length === rr) return out.push(a); for (let i = s; i < n0; i++) go(i + 1, [...a, i]); }; go(0, []); return out; };
  for (const R of comb(m, r)) for (const Cc of comb(k, r)) if (detL(R.map(i => Cc.map(j => A[i][j]))) !== 0n) return r; } return 0; };
{ let same = true, shapeOk = true;
  for (let it = 0; it < 40; it++) { const m = rint(1, 4), k = rint(1, 4); let A = Array.from({ length: m }, () => Array.from({ length: k }, () => rint(-2, 2)));
    if (it % 3 === 0 && m >= 2) A[m - 1] = A[0].map((x, j) => 2 * x - A[1 % m][j]);      // 一次従属な行を混ぜる
    const e = echelonRows(A); shapeOk &&= e.shape; same &&= e.nz === rankMinors(A); }
  ok(shapeOk, '行基本変形で階段形になる（主成分が下ほど真に右）'); ok(same, '階段形の零でない行の数 = 階数（0 でない小行列式の最大の大きさ）');
  ok(rankMinors([[1, 2], [2, 4]]) === 1, '階段形でない [[1,2],[2,4]] は零でない行が 2 本だが階数 1（定理の適用できない例）'); }

// ---------------------------------------------------------------- 2×2 の局所補題（t.an.second-derivative-test L1）
{ let good = true, attained = true;
  for (let it = 0; it < 300; it++) { const a = rnd() * 5 + 0.01, b = (rnd() - 0.5) * 6; const c = (b * b) / a + rnd() * 4 + 1e-3;   // a>0、ac−b²>0
    const m = (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 2; if (!(m > 0)) good = false;
    for (let j = 0; j < 20; j++) { const t = rnd() * 2 * Math.PI, h = [Math.cos(t), Math.sin(t)], Q = a * h[0] ** 2 + 2 * b * h[0] * h[1] + c * h[1] ** 2; if (Q < m - 1e-9) good = false; }
    const v = Math.abs(b) > 1e-12 ? [b, m - a] : (a <= c ? [1, 0] : [0, 1]), nv = Math.hypot(...v), Qv = (a * v[0] ** 2 + 2 * b * v[0] * v[1] + c * v[1] ** 2) / nv ** 2; attained &&= Math.abs(Qv - m) < 1e-8; }
  ok(good, '2×2 正定値：m > 0 で、単位ベクトルで Q(h) ≥ m（数値、300 個の行列）'); ok(attained, '2×2：m は最小固有値の固有ベクトルで等号（数値）'); }

// ---------------------------------------------------------------- 指数関数（べき級数の部分和）・ロピタル（∞ 型）
const expS = (x) => { let s = 0, t = 1; for (let k = 0; k < 80; k++) { s += t; t *= x / (k + 1); } return s; };
ok(expS(0) === 1, 'e^0 = 1（級数は n=0 の項だけ）');
ok([[0.3, 1.2], [-2, 0.7], [3, -1.5]].every(([x, y]) => Math.abs(expS(x + y) - expS(x) * expS(y)) < 1e-12 * Math.max(1, expS(x + y))), '指数法則 e^{x+y} = e^x e^y（部分和、数値）');
ok(Math.abs((expS(1e-6) - 1) / 1e-6 - 1) < 1e-5, '(e^h − 1)/h → 1（数値）');
ok([1e-2, 1e-4, 1e-6].every(x => Math.abs(x * Math.log(x)) < 0.05) && Math.abs(1e-6 * Math.log(1e-6)) < Math.abs(1e-2 * Math.log(1e-2)), 'ロピタル（∞ 型）の例：log x / (1/x) → 0（x→+0、数値）');

// ---------------------------------------------------------------- 置換積分・向きのある積分（シンプソン則、数値）
const simpson = (f, a, b, N = 2000) => { const h = (b - a) / N; let s = f(a) + f(b); for (let i = 1; i < N; i++) s += (i % 2 ? 4 : 2) * f(a + i * h); return (s * h) / 3; };   // a>b でも向きつきで正しい
const subCases = [
  ['φ(s)=s²（[−1,1]、単調でない。φ(0)=0 は φ の値域の端）', (s) => s * s, (s) => 2 * s, -1, 1, Math.cos],
  ['φ(s)=2t₀−s（向きの反転）', (s) => 2 * 0.5 - s, () => -1, 0.2, 0.9, (x) => Math.exp(-x * x)],
  ['φ(s)=sin s（[0,π/2]）', Math.sin, Math.cos, 0, Math.PI / 2, (x) => 1 / (1 + x * x)],
];
for (const [name, phi, dphi, al, be, f] of subCases) ok(Math.abs(simpson(f, phi(al), phi(be)) - simpson(s => f(phi(s)) * dphi(s), al, be)) < 1e-9, `置換積分：${name}（数値）`);
{ const f = (x) => Math.sin(3 * x) + x, pts = [0.1, 0.7, 1.3]; let all = true;
  for (const [p, q, r] of perms(3).map(o => o.map(i => pts[i]))) all &&= Math.abs(simpson(f, p, q) - (simpson(f, p, r) + simpson(f, r, q))) < 1e-10;
  ok(all, '向きのある積分の加法性：p,q,r の 6 通りの並び（数値）'); }

// ================================================================ Phase 9：再検証（docs/audit/phase9-proof-presentation.md）
// ---------------------------------------------------------------- 置換積分：f が φ の値域 [m,M] でしか連続でない場合を、端の値で定数として延ばす（H2 の補足）
{ const f0 = (x) => Math.sqrt(Math.max(0, 1 - x * x));   // [−1,1] でだけ意味のある式。φ=sin の [0,π] での値域は [0,1]
  const fx = (x) => f0(Math.min(1, Math.max(0, x)));     // [0,1] の外へ端の値で延ばした関数（開区間 I=(−1,2) で連続）
  const lhs = simpson(fx, Math.sin(0), Math.sin(Math.PI)), rhs = simpson(s => fx(Math.sin(s)) * Math.cos(s), 0, Math.PI);
  ok(Math.abs(lhs) < 1e-12 && Math.abs(rhs) < 1e-9, '置換積分：φ=sin（[0,π]、行って戻る）・f は値域でだけ連続（延ばして）両辺 0（数値）');
  const r2 = simpson(s => fx(Math.sin(s)) * Math.cos(s), 0, Math.PI / 2), l2 = simpson(fx, 0, 1);
  ok(Math.abs(r2 - Math.PI / 4) < 1e-6 && Math.abs(l2 - Math.PI / 4) < 1e-4, '置換積分：同じ f で [0,π/2]（値域の端 1 で f の微分がない）両辺 π/4（数値）');
  ok(Math.abs(simpson(s => fx(Math.sin(s)) * Math.cos(s), Math.PI / 2, 0) + r2) < 1e-12, '置換積分：s の向きを逆にすると両辺の符号が変わる（数値）'); }

// ---------------------------------------------------------------- ロピタルの定理：場合ごと（数値で、f/g と f'/g' が同じ値に近づく）
{ const near = (F, xs) => xs.map(F);
  const close = (a, b, tol) => Math.abs(a - b) < tol;
  // 0/0 型・右側・L 有限：sin x / x
  const r1 = near(x => Math.sin(x) / x, [1e-3, 1e-4]), d1 = near(x => Math.cos(x) / 1, [1e-3, 1e-4]);
  ok(r1.every(v => close(v, 1, 1e-6)) && d1.every(v => close(v, 1, 1e-6)), "ロピタル C1：0/0 型・右側・L=1（sin x / x）（数値）");
  // 0/0 型・L=+∞：x / x²（f'/g' = 1/(2x)）
  ok(near(x => x / (x * x), [1e-3, 1e-5]).every((v, i) => v > [500, 50000][i]) && near(x => 1 / (2 * x), [1e-3, 1e-5]).every((v, i) => v > [400, 40000][i]), 'ロピタル C1：0/0 型・L=+∞（x/x²）どちらも大きくなる（数値）');
  // ∞ 型・f は発散しない：f=5+x、g=1/x（|g|→∞）。f/g = 5x+x² → 0、f'/g' = −x² → 0
  ok(near(x => (5 + x) / (1 / x), [1e-4, 1e-6]).every(v => close(v, 0, 1e-3)) && near(x => 1 / (-1 / (x * x)), [1e-4, 1e-6]).every(v => close(v, 0, 1e-3)), 'ロピタル C2：∞ 型（分子は発散しない。H3 は |g|→∞ だけ）（数値）');
  // ∞ 型・L=−∞：f = −1/x²、g = 1/x：f/g = −1/x → −∞、f'/g' = (2/x³)/(−1/x²) = −2/x → −∞
  ok(near(x => (-1 / (x * x)) / (1 / x), [1e-3, 1e-5]).every((v, i) => v < -[500, 50000][i]) && near(x => (2 / x ** 3) / (-1 / (x * x)), [1e-3, 1e-5]).every((v, i) => v < -[500, 50000][i]), 'ロピタル C2：∞ 型・L=−∞（数値）');
  // 左側極限：x→0−0 で sin x / x（S5 の x↦−x）
  ok(near(x => Math.sin(x) / x, [-1e-3, -1e-4]).every(v => close(v, 1, 1e-6)), 'ロピタル C3：左側極限（数値）');
  // S4 の分解：f(x)/g(x) − L = (Q−L)(1−r) − L r + f(y)/g(x)（r = g(y)/g(x)、f(x) = f(y) − Q(g(y)−g(x))）
  let idOK = true, wrongOK = true, bound = true, inf = true;
  for (let i = 0; i < 2000; i++) {
    const L = (rnd() - 0.5) * 20, Q = L + (rnd() - 0.5) * 2, gy = (rnd() - 0.5) * 10, gx = (rnd() < 0.5 ? -1 : 1) * (1 + rnd() * 1e3), fy = (rnd() - 0.5) * 10;
    const fx = fy - Q * (gy - gx), r = gy / gx;
    const lhs = fx / gx - L, rhs = (Q - L) * (1 - r) - L * r + fy / gx;
    idOK &&= Math.abs(lhs - rhs) < 1e-9 * (1 + Math.abs(lhs));
    wrongOK &&= !(Math.abs(lhs - ((Q - L) * (1 + r) - L * r + fy / gx)) < 1e-9) || Math.abs(r) < 1e-12;   // 符号を誤った分解は一般に合わない
    const eps = Math.abs(Q - L) * 1.0001 + 1e-12;   // |Q−L| < ε
    if (Math.abs(r) <= 1 && Math.abs(L * r) <= eps && Math.abs(fy / gx) <= eps) bound &&= Math.abs(lhs) < 4 * eps;
    const M = rnd() * 50, Q2 = 2 * M + 2 + rnd() * 10;   // L=+∞ の補足：Q > 2M+2、1−r > 1/2、|f(y)/g(x)| < 1 なら f(x)/g(x) > M
    const fx2 = fy - Q2 * (gy - gx);
    if (1 - r > 0.5 && Math.abs(fy / gx) < 1) inf &&= fx2 / gx > M;
  }
  ok(idOK, 'ロピタル S4：f/g − L の分解は恒等式（無作為な 2000 組、数値）');
  ok(wrongOK, 'ロピタル S4：符号を誤った分解は合わない（この検査が誤りを見つけられることの確かめ）');
  ok(bound, 'ロピタル S4：|Q−L|<ε・|r|≤1・|Lr|≤ε・|f(y)/g(x)|≤ε なら |f/g−L|<4ε（無作為、数値）');
  ok(inf, 'ロピタル S4 の補足（L=+∞）：Q>2M+2・1−r>1/2・|f(y)/g(x)|<1 なら f/g>M（無作為、数値）'); }

// ---------------------------------------------------------------- 積分記号下の微分（t.an.leibniz-integral-rule、問題 AN-MVA-041 (2)）
{ const Fint = (x) => simpson(t => Math.exp(x * t) / t, x, x * x, 4000);
  const formula = (x) => Math.exp(x ** 3) / (x * x) * 2 * x - Math.exp(x * x) / x + simpson(t => Math.exp(x * t), x, x * x, 4000);
  const noEnds = (x) => simpson(t => Math.exp(x * t), x, x * x, 4000);
  const diff = (F, x, h = 1e-4) => (F(x + h) - F(x - h)) / (2 * h);
  ok(Math.abs(diff(Fint, 1) - Math.E) < 1e-6 && Math.abs(formula(1) - Math.E) < 1e-12, "ライプニッツ C2：AN-MVA-041 の F'(1)=e（差分と公式、数値）");
  ok([0.7, 1.3, 1.6].every(x => Math.abs(diff(Fint, x) - formula(x)) < 1e-5 * (1 + Math.abs(formula(x)))), 'ライプニッツ C2：x=0.7・1.3・1.6 で差分と公式が一致（数値）');
  ok(Math.abs(noEnds(1) - Math.E) > 1, 'ライプニッツ：端の項を忘れた式は合わない（F\'(1) が 0 になる。誤りを見つけられることの確かめ）');
  const G = (x) => simpson(t => Math.exp(x * t), 0, 1, 2000), dG = (x) => simpson(t => t * Math.exp(x * t), 0, 1, 2000);
  ok(Math.abs(diff(G, 0) - 0.5) < 1e-7 && Math.abs(dG(0) - 0.5) < 1e-12, "ライプニッツ C1：固定区間 ∫₀¹ e^{xt}dt の x=0 での微分 1/2（数値）");
  // 適用できない例：f = x³/t² e^{−x²/t}（f・∂f/∂x が (0,0) で連続でない）。F(x)=x e^{−x²} なので F'(0)=1、∫ ∂f/∂x(0,t) dt = 0
  const fbad = (x, t) => (t === 0 ? 0 : (x ** 3 / (t * t)) * Math.exp(-(x * x) / t));
  const Fb = (x) => simpson(t => fbad(x, t), 0, 1, 200000);
  ok([0.2, 0.3].every(x => Math.abs(Fb(x) - x * Math.exp(-x * x)) < 1e-6), '適用できない例：F(x)=x e^{−x²}（x=0.2・0.3、数値）');
  ok(Math.abs((Fb(0.05) - 0) / 0.05 - 1) < 0.01 && simpson(t => 0, 0, 1) === 0, "適用できない例：F'(0)=1 だが ∫∂f/∂x(0,t)dt=0（公式が外れる、数値）"); }

// ================================================================ Phase 10：独立検証に基づく修正（docs/audit/phase10-proof-fixes.md）
// ---------------------------------------------------------------- 商の極限（t.an.limit-laws S5）：|g−β|<|β|/2 なら |g|>|β|/2 で |1/g−1/β| ≤ 2|g−β|/β²
{ let good = true, wrong = true;
  for (let i = 0; i < 5000; i++) { const be = (rnd() < 0.5 ? -1 : 1) * (0.01 + rnd() * 10), g = be + (rnd() - 0.5) * Math.abs(be) * 0.999;
    good &&= Math.abs(g) > Math.abs(be) / 2 && Math.abs(1 / g - 1 / be) <= 2 * Math.abs(g - be) / (be * be) * (1 + 1e-12);
    const g2 = be + (rnd() < 0.5 ? -1 : 1) * Math.abs(be) * (0.6 + rnd() * 0.39);   // 範囲の外（|g−β|>|β|/2）では評価は成り立つとは限らない
    if (Math.abs(1 / g2 - 1 / be) > 2 * Math.abs(g2 - be) / (be * be)) wrong = false; }
  ok(good, '商の極限：|g−β|<|β|/2 の範囲で |g|>|β|/2 と |1/g−1/β| ≤ 2|g−β|/β²（無作為な 5000 組、数値）');
  ok(!wrong, '商の極限：範囲の外では評価が成り立たない値がある（近傍の条件が要ることの確かめ）'); }
// ---------------------------------------------------------------- 積分記号下の微分：H2（∂f/∂x の連続性）だけを破る例（t.an.leibniz-integral-rule の failures）
{ const beta = (s) => (s >= 0 && s <= 1 ? s * s * (1 - s) ** 2 : 0), dbeta = (s) => (s >= 0 && s <= 1 ? 2 * s * (1 - s) * (1 - 2 * s) : 0);
  const f = (x, t) => (x === 0 ? 0 : Math.sign(x) * Math.sqrt(Math.abs(x)) * beta(t / Math.sqrt(Math.abs(x)) - 1));
  ok(Math.abs(simpson(beta, 0, 1, 2000) - 1 / 30) < 1e-12, '例：∫₀¹ β = B(3,3) = 1/30（数値）');
  ok([0.25, 0.01, 1e-4, -1e-3, -0.2].every(x => Math.abs(simpson(t => f(x, t), 0, 1, 400000) - x / 30) < 1e-9), '例：F(x)=∫₀¹ f(x,t)dt = x/30（|x|≤1/4 の 5 点、数値）');
  ok([0, 1e-3, 0.05, 0.5, 1].every(t => [1e-2, 1e-4, 1e-6, 1e-8].filter(h => Math.sqrt(h) < t / 2 || t === 0).every(h => f(h, t) / h === 0 && f(-h, t) / -h === 0)), '例：各 t で、|h| が小さければ差分商 f(h,t)/h は 0（∂f/∂x(0,t)=0）');
  const dfx = (x, t) => { const s = t / Math.sqrt(x) - 1; return (beta(s) - (s + 1) * dbeta(s)) / (2 * Math.sqrt(x)); };
  ok([1e-2, 1e-4, 1e-6].every(x => Math.abs(dfx(x, 1.5 * Math.sqrt(x)) - 1 / (32 * Math.sqrt(x))) < 1e-9 && Math.abs((f(x * (1 + 1e-7), 1.5 * Math.sqrt(x)) - f(x * (1 - 1e-7), 1.5 * Math.sqrt(x))) / (2e-7 * x) - dfx(x, 1.5 * Math.sqrt(x))) < 1e-3 * dfx(x, 1.5 * Math.sqrt(x))),
    '例：∂f/∂x は t=(3/2)√x で 1/(32√x)（式と差分が一致し、x→0 で有界でない）');
  ok(Math.max(...[1e-2, 1e-4, 1e-6].map(x => Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(f(x, i / 49)))) / Math.sqrt(x))) <= 1 / 16 + 1e-15, '例：|f| ≤ √|x|/16（f は (0,0) で連続）'); }
// ---------------------------------------------------------------- ロピタル S4（10-D の N4）：K=max(1,|g(y)|,|L||g(y)|/ε,|f(y)|/ε) で |g(x)|>K なら 3 つの不等式が同時に成り立つ
{ let good = true, inf = true;
  for (let i = 0; i < 5000; i++) {
    const gy = (rnd() - 0.5) * 20, fy = (rnd() - 0.5) * 20, L = (rnd() - 0.5) * 20, eps = 1e-3 + rnd();
    const K = Math.max(1, Math.abs(gy), Math.abs(L) * Math.abs(gy) / eps, Math.abs(fy) / eps), gx = (rnd() < 0.5 ? -1 : 1) * K * (1 + 1e-9 + rnd() * 10);
    good &&= Math.abs(1 / gx) < 1 / K && Math.abs(1 - gy / gx) <= 2 && Math.abs(L * gy / gx) <= eps && Math.abs(fy / gx) <= eps;
    const K2 = Math.max(1, 2 * Math.abs(gy), Math.abs(fy)), gx2 = (rnd() < 0.5 ? -1 : 1) * K2 * (1 + 1e-9 + rnd() * 10);
    inf &&= 1 - gy / gx2 > 0.5 && Math.abs(fy / gx2) <= 1;
  }
  ok(good, 'ロピタル S4：この K で |g(x)|>K なら |1−g(y)/g(x)|≤2・|L g(y)/g(x)|≤ε・|f(y)/g(x)|≤ε（無作為な 5000 組、数値）');
  ok(inf, 'ロピタル S4 の補足：K=max(1,2|g(y)|,|f(y)|) で |g(x)|>K なら 1−g(y)/g(x)>1/2・|f(y)/g(x)|≤1（数値）'); }

console.log(`${n - bad}/${n} 件通過（数値による確かめ。証明ではない）`);
process.exitCode = bad ? 1 : 0;
