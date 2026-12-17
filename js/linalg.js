// 有理数の行列の厳密な計算（ワークベンチの「線形代数」）
//   成分はすべて Q（js/rational.js）。浮動小数点は、厳密に書けない固有値の近似と図にだけ使う。

import { Q, Q0, Q1, P, Surd, allRoots, sturmCount, squarefreeDecomposition, rationalRoots } from './rational.js';

export const FILE_VERSION = '0.34.0';

// ---------------------------------------------------------------- 入力
// "1 2; 3 4"・"1, 2\n3, 4"・"[[1,2],[3,4]]"。成分は整数・分数・小数
export function parseMatrix(src) {
  let s = String(src).trim();
  if (!s) throw new Error('行列が空です');
  s = s.replace(/[−–]/g, '-');
  let rows;
  if (/^\[\s*\[/.test(s)) rows = s.replace(/^\[\s*\[|\]\s*\]$/g, '').split(/\]\s*,?\s*\[/);
  else rows = s.split(/[;\n]+/);
  rows = rows.map(r => r.trim()).filter(Boolean).map(r => r.split(/[\s,]+/).filter(Boolean));
  if (!rows.length) throw new Error('行列が空です');
  const m = rows[0].length;
  if (rows.some(r => r.length !== m)) throw new Error('行によって成分の数が違います');
  if (rows.length > 8 || m > 8) throw new Error('8×8 までにしてください');
  return rows.map((r, i) => r.map((x, j) => {
    if (x.length > 40) throw new Error(`${i + 1}行${j + 1}列の成分が長すぎます（40文字まで）`);
    try { return Q.parse(x); } catch { throw new Error(`${i + 1}行${j + 1}列の「${x.slice(0, 20)}」を数として読めません（整数・分数・小数で入れてください）`); }
  }));
}
export function parseVector(src) {
  const parts = String(src).trim().replace(/^\(|\)$|^\[|\]$/g, '').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length > 8) throw new Error('b の成分が多すぎます（8個まで）');
  return parts.map((x, i) => { if (x.length > 40) throw new Error(`b の${i + 1}番目が長すぎます（40文字まで）`); try { return Q.parse(x); } catch { throw new Error(`b の${i + 1}番目「${x}」を数として読めません`); } });
}

// ---------------------------------------------------------------- 基本
export const M = {
  shape: (A) => [A.length, A[0].length],
  id: (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? Q1 : Q0))),
  copy: (A) => A.map(r => r.slice()),
  eq: (A, B) => A.length === B.length && A.every((r, i) => r.length === B[i].length && r.every((x, j) => x.eq(B[i][j]))),
  mul(A, B) {
    if (A[0].length !== B.length) throw new Error('積の大きさが合いません');
    return A.map(r => B[0].map((_, j) => r.reduce((s, x, k) => s.add(x.mul(B[k][j])), Q0)));
  },
  mulVec: (A, v) => A.map(r => r.reduce((s, x, k) => s.add(x.mul(v[k])), Q0)),
  add: (A, B) => A.map((r, i) => r.map((x, j) => x.add(B[i][j]))),
  scale: (A, c) => A.map(r => r.map(x => x.mul(c))),
  T: (A) => A[0].map((_, j) => A.map(r => r[j])),
  trace: (A) => A.reduce((s, r, i) => s.add(r[i]), Q0),
};

// 行基本変形で簡約階段形に。手順（何をしたか）も返す
export function rref(A) {
  const R = M.copy(A), [n, m] = M.shape(A);
  const pivots = [], steps = [];
  let row = 0;
  for (let col = 0; col < m && row < n; col++) {
    let p = -1;
    for (let i = row; i < n; i++) if (!R[i][col].isZero()) { p = i; break; }
    if (p < 0) continue;
    if (p !== row) { [R[p], R[row]] = [R[row], R[p]]; steps.push({ op: 'swap', i: row, j: p }); }
    const piv = R[row][col];
    if (!piv.eq(Q1)) { R[row] = R[row].map(x => x.div(piv)); steps.push({ op: 'scale', i: row, c: piv.inv() }); }
    for (let i = 0; i < n; i++) {
      if (i === row || R[i][col].isZero()) continue;
      const c = R[i][col];
      R[i] = R[i].map((x, j) => x.sub(c.mul(R[row][j])));
      steps.push({ op: 'add', i, j: row, c: c.neg() });
    }
    pivots.push(col); row++;
  }
  return { R, pivots, rank: pivots.length, steps };
}

export function det(A) {
  const [n, m] = M.shape(A);
  if (n !== m) throw new Error('正方行列ではありません');
  const R = M.copy(A);
  let d = Q1;
  for (let c = 0; c < n; c++) {
    let p = -1;
    for (let i = c; i < n; i++) if (!R[i][c].isZero()) { p = i; break; }
    if (p < 0) return Q0;
    if (p !== c) { [R[p], R[c]] = [R[c], R[p]]; d = d.neg(); }
    d = d.mul(R[c][c]);
    for (let i = c + 1; i < n; i++) {
      if (R[i][c].isZero()) continue;
      const f = R[i][c].div(R[c][c]);
      R[i] = R[i].map((x, j) => x.sub(f.mul(R[c][j])));
    }
  }
  return d;
}

export function inverse(A) {
  const [n, m] = M.shape(A);
  if (n !== m) return null;
  const aug = A.map((r, i) => [...r, ...M.id(n)[i]]);
  const { R, pivots } = rref(aug);
  if (pivots.length < n || pivots[n - 1] !== n - 1) return null;
  return R.map(r => r.slice(n));
}

// 零空間の基底（自由変数ごとに1本）
export function nullspace(A) {
  const [, m] = M.shape(A);
  const { R, pivots } = rref(A);
  const free = [...Array(m).keys()].filter(j => !pivots.includes(j));
  return free.map(f => {
    const v = Array.from({ length: m }, () => Q0);
    v[f] = Q1;
    pivots.forEach((pc, i) => { v[pc] = R[i][f].neg(); });
    return v;
  });
}

// Ax = b：一意・無数（特殊解＋零空間）・解なし
export function solve(A, b) {
  const [n, m] = M.shape(A);
  if (b.length !== n) throw new Error(`b の成分の数（${b.length}）が行の数（${n}）と合いません`);
  const aug = A.map((r, i) => [...r, b[i]]);
  const { R, pivots } = rref(aug);
  if (pivots.includes(m)) return { kind: 'none', rankA: rref(A).rank, rankAug: pivots.length };
  const x = Array.from({ length: m }, () => Q0);
  pivots.forEach((pc, i) => { x[pc] = R[i][m]; });
  const N = nullspace(A);
  return { kind: N.length ? 'many' : 'unique', x, basis: N, rank: pivots.length };
}

// 固有多項式 det(λI − A)（ファデーエフ＝ルヴェリエ法。係数は低次から）
export function charPoly(A) {
  const n = A.length;
  if (A.some(r => r.length !== n)) throw new Error('正方行列ではありません');
  let Mk = M.id(n).map(r => r.map(() => Q0));   // M0 = 0
  const c = Array(n + 1).fill(Q0); c[n] = Q1;
  for (let k = 1; k <= n; k++) {
    Mk = M.add(M.mul(A, Mk), M.scale(M.id(n), c[n - k + 1]));
    c[n - k] = M.trace(M.mul(A, Mk)).div(-k);
  }
  return c;
}

// 固有値と固有ベクトル
//   有理固有値：固有ベクトルの基底を厳密に（A − λI の零空間）
//   2次の無理数・複素数の固有値：値は厳密、固有ベクトルは 2×2 のときだけ厳密（(b, λ−a) の形）、ほかは出さない
//   厳密に書けない固有値：近似（固有ベクトルは出さない）
export function eigen(A) {
  const n = A.length;
  const cp = charPoly(A);
  const roots = allRoots(cp);
  const vals = roots.map(r => {
    const out = { mult: r.mult, exact: r.exact, approx: r.approx, real: r.approx.im === 0, err: r.err };
    if (r.exact && r.exact.isRational()) {
      const lam = r.exact.a;
      const B = A.map((row, i) => row.map((x, j) => (i === j ? x.sub(lam) : x)));
      out.vectors = nullspace(B).map(normalizeVec);
      out.geom = out.vectors.length;
    } else if (r.exact && n === 2) {
      // (A − λI)v = 0 の解 v = (b, λ − a)（b ≠ 0 のとき）または (λ − d, c)
      const [[a, b], [c, d]] = A;
      out.vector2 = !b.isZero() ? [new Surd(b, Q0, r.exact.r), r.exact.add(new Surd(a.neg(), Q0, r.exact.r))]
        : [r.exact.add(new Surd(d.neg(), Q0, r.exact.r)), new Surd(c, Q0, r.exact.r)];
      out.geom = 1;   // 2×2 で固有値が相異なるので、どれも1
    }
    return out;
  });
  // 幾何的重複度（有理数でない固有値）：重複度 m の平方因子 g から有理根を除いた h について、dim ker h(A) は h の根の幾何的重複度の和
  //   h が2次なら Q 上既約で、共役な2根の幾何的重複度は等しい → 和の半分。和が deg h なら各 1、m·deg h なら各 m（どれも 1 以上 m 以下なので）。
  //   それ以外は根ごとには決めず、和だけを返す（geomSum）。h(A) は有理数の行列なので、ここまで厳密
  const evalAt = (q) => { let S = A.map(r => r.map(() => Q0)); for (let k = q.length - 1; k >= 0; k--) S = M.add(M.mul(S, A), M.scale(M.id(n), q[k])); return S; };
  const decomp = squarefreeDecomposition(cp);
  for (const { poly, mult } of decomp) {
    if (mult === 1) {   // 1 ≤ 幾何的重複度 ≤ 代数的重複度 = 1
      for (const v of vals) if (v.mult === 1 && v.geom == null) v.geom = 1;
      continue;
    }
    let h = poly;
    for (const r of rationalRoots(h).roots) for (let k = 0; k < r.mult; k++) h = P.divmod(h, [r.q.neg(), Q1]).q;
    const d = P.deg(h);
    if (d < 1) continue;
    const K = n - rref(evalAt(h)).rank;
    const members = vals.filter(v => !v.vectors && v.mult === mult && (() => {
      // h(λ) ≈ 0 で h の根かどうかを見分ける（同じ重複度の別の因子と混ざらないように）
      let re = 0, im = 0; const c = h.map(x => x.toNumber());
      for (let i = c.length - 1; i >= 0; i--) { const r2 = re * v.approx.re - im * v.approx.im + c[i]; im = re * v.approx.im + im * v.approx.re; re = r2; }
      return Math.hypot(re, im) <= 1e-6 * (1 + c.reduce((s2, x) => s2 + Math.abs(x), 0)) * (1 + Math.hypot(v.approx.re, v.approx.im)) ** d;
    })());
    if (members.length !== d) { for (const v of members) v.geomSum = { sum: K, of: d }; continue; }
    const per = d === 2 ? K / 2 : K === d ? 1 : K === mult * d ? mult : null;
    for (const v of members) { if (per !== null && Number.isInteger(per)) v.geom = per; else v.geomSum = { sum: K, of: d }; }
  }

  // 対角化（複素数の範囲）：最小多項式が重根を持たない ⇔ s(A) = 0（s は固有多項式の平方因子の無い部分）。有理数で厳密に確かめる
  //   実数の範囲：さらに s の実根の数（シュトゥルム列、厳密）が s の次数に等しい
  const sq = decomp.reduce((acc, d) => P.mul(acc, d.poly), [Q1]);
  let S = A.map(r => r.map(() => Q0));
  for (let k = sq.length - 1; k >= 0; k--) S = M.add(M.mul(S, A), M.scale(M.id(n), sq[k]));
  const ok = S.every(r => r.every(x => x.isZero()));
  // 実根の数：allRoots は有理数・2次の無理数を厳密に、それ以外の因子はシュトゥルム列で実数か決めている（ここで数え直さない）
  const distinct = P.deg(sq), nReal = vals.filter(v => v.real).length;
  if (vals.length !== distinct) throw new Error('固有値の数が固有多項式の相異なる根の数と合いません');
  const field = nReal === distinct ? 'R' : 'C';
  const sf = P.deg(sq) === n;
  let why;
  if (ok) why = sf ? '固有多項式が重根を持たない（固有値がすべて異なる）' : '重根があるが、最小多項式が重根を持たない（固有多項式の平方因子の無い部分 s について s(A) = O を有理数で確かめた）';
  else {
    const bad = vals.find(v => v.vectors && v.geom < v.mult);
    why = bad ? `固有値 ${bad.exact.toTeX()} の重複度 ${bad.mult} に対し、固有空間の次元が ${bad.geom}` : '最小多項式が重根を持つ（固有多項式の平方因子の無い部分 s について s(A) ≠ O）';
  }
  const diag = { ok, why, field: ok ? field : null, realRoots: nReal, distinct };
  return { charPoly: cp, values: vals, diag };
}

// 整数の比に（分母を払い、最大公約数で割る）。向きは最初の 0 でない成分を正に
export function normalizeVec(v) {
  let L = 1n; for (const x of v) L = L / gcdB(L, x.d) * x.d;
  let w = v.map(x => x.n * (L / x.d));
  const g = w.reduce((a, b) => gcdB(a, b), 0n) || 1n;
  w = w.map(x => x / g);
  const first = w.find(x => x !== 0n);
  if (first < 0n) w = w.map(x => -x);
  return w.map(x => new Q(x));
}
function gcdB(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; }

// ---------------------------------------------------------------- 表示
export const texM = (A) => `\\begin{pmatrix}${A.map(r => r.map(x => x.toTeX()).join(' & ')).join(' \\\\ ')}\\end{pmatrix}`;
export const texV = (v) => `\\begin{pmatrix}${v.map(x => (x.toTeX ? x.toTeX() : String(x))).join(' \\\\ ')}\\end{pmatrix}`;
export const texCharPoly = (c) => P.toTeX(c, '\\lambda');
export function fmtComplex(z, digits = 6) {
  const f = (x) => String(+x.toPrecision(digits));
  if (z.im === 0) return f(z.re);
  return `${f(z.re)} ${z.im < 0 ? '-' : '+'} ${f(Math.abs(z.im))}i`;
}
