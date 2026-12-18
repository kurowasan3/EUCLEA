// 区間演算：x が区間 X を動くときの f(x) の値の範囲を、必ず含む区間で求める
//   Phase 2（2026-12-17）で作り、最終レビュー（2026-12-18）で作り直した。
//
// 保証の根拠（これ以外の前提を置かない）
//   1. ECMAScript の Number の + − × ÷ は IEEE 754 の最近接丸め（仕様で定められている）。結果の誤差は 0.5 ulp 以下。
//   2. Math.floor・Math.ceil・Math.abs・Math.round・Math.trunc・Math.sign・Math.min・Math.max は仕様で値が厳密に決まっている。
//   3. 2 のべき乗は、浮動小数点のビットを組み立てて厳密に作る（Math.pow・** は使わない）。
//   Math.sin・exp・log・pow などの値は使わない。ECMAScript はこれらの精度を保証しない（implementation-approximated）。
//   Math.sqrt の値は使うが、二乗して上界・下界であることを確かめてからにする（確かめられなければ null）。
//   初等関数は、丸めの誤差も含めて区間で計算する級数（テイラー・atanh・arctan）と、剰余項の上界で求める。
//   定数 π・π/2・ln 2・e は、真の値を挟む隣り合った2つの浮動小数点数で持つ（mpmath 60 桁で確かめた：tests/differential_interval.py）。
//
// 丸め：最近接丸めの結果 y を、y − |y|·2⁻⁵⁰ − 4·(最小の正の数) まで下げて下界、同様に上げて上界にする。
//   2⁻⁵⁰|y| は正規数 y の ulp の 4 倍以上、4·(最小の正の数) は非正規数の ulp の 4 倍。最近接丸めの誤差 0.5 ulp と、
//   この引き算・足し算自体の丸め 0.5 ulp を合わせても覆う。
//
// 定義されること・有限であることを証明できないとき（0 を含む区間で割る、0 以下を含む区間の対数、極を含みうる tan、桁あふれ など）は null。
// null は「定義されない」ではなく「証明できない」。

export const FILE_VERSION = '0.34.0';

// 2 のべき乗をビットから作る（厳密）
const DV = new DataView(new ArrayBuffer(8));
export function pow2(k) {
  if (k > 1023) return Infinity;
  if (k >= -1022) { DV.setUint32(0, (k + 1023) << 20); DV.setUint32(4, 0); return DV.getFloat64(0); }
  if (k >= -1074) return pow2(k + 100) * pow2(-100);   // 結果は非正規数で表せるので、この掛け算は厳密
  return 0;
}
const EPS = pow2(-50);
const TINY = 4 * Number.MIN_VALUE;
const dn = (x) => x - Math.abs(x) * EPS - TINY;
const up = (x) => x + Math.abs(x) * EPS + TINY;
const mk = (lo, hi) => (Number.isFinite(lo) && Number.isFinite(hi) && lo <= hi ? [lo, hi] : null);

// x = m·2^e（1 ≤ m < 2）に分ける（厳密。x > 0 の有限数）
function frexp(x) {
  let e0 = 0;
  if (x < pow2(-1022)) { x = x * pow2(64); e0 = -64; }   // 非正規数：2⁶⁴ 倍は厳密
  DV.setFloat64(0, x);
  const hiw = DV.getUint32(0), e = ((hiw >>> 20) & 0x7ff) - 1023;
  DV.setUint32(0, (hiw & 0x800fffff) | (1023 << 20));
  return { m: DV.getFloat64(0), e: e + e0 };
}

// ---------------------------------------------------------------- 定数（真の値を挟む）
export const PI_I = [3.141592653589793, 3.1415926535897936];
export const HALFPI_I = [1.5707963267948966, 1.5707963267948968];
export const LN2_I = [0.6931471805599453, 0.6931471805599454];
export const E_I = [2.718281828459045, 2.7182818284590455];
const ONE = [1, 1];

// ---------------------------------------------------------------- 四則（区間）
export const add = (a, b) => (a && b ? mk(dn(a[0] + b[0]), up(a[1] + b[1])) : null);
export const sub = (a, b) => (a && b ? mk(dn(a[0] - b[1]), up(a[1] - b[0])) : null);
export const neg = (a) => (a ? [-a[1], -a[0]] : null);
export function mul(a, b) {
  if (!a || !b) return null;
  const p = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  if (p.some(Number.isNaN)) return null;
  return mk(dn(Math.min(...p)), up(Math.max(...p)));
}
export function div(a, b) {
  if (!a || !b || (b[0] <= 0 && b[1] >= 0)) return null;
  return mul(a, mk(dn(1 / b[1]), up(1 / b[0])));
}
export function sqr(a) {
  if (!a) return null;
  if (a[0] >= 0) return mk(Math.max(0, dn(a[0] * a[0])), up(a[1] * a[1]));
  if (a[1] <= 0) return mk(Math.max(0, dn(a[1] * a[1])), up(a[0] * a[0]));
  return mk(0, up(Math.max(a[0] * a[0], a[1] * a[1])));
}
const pt = (x) => (Number.isFinite(x) ? [x, x] : null);
const recipN = (n) => [dn(1 / n), up(1 / n)];
const pm = (a, r) => (a && Number.isFinite(r) ? mk(dn(a[0] - r), up(a[1] + r)) : null);   // ±r（r ≥ 0 は上界）
const maxAbs = (a) => Math.max(Math.abs(a[0]), Math.abs(a[1]));
// m^n / d の上界（m ≥ 0。d は下界）
function remBound(m, n, dLo) { let p = 1; for (let i = 0; i < n; i++) p = up(p * m); return up(p / dLo); }
function factLower(n) { let f = 1; for (let i = 2; i <= n; i++) f = dn(f * i); return f; }

// ---------------------------------------------------------------- exp
const EXP_N = 18, EXP_FACT = factLower(EXP_N + 1);
// e^R（|R| ≤ 0.4 程度）：テイラー多項式（区間のホーナー法）＋剰余 |r|^{N+1}/(N+1)!·e^{|r|}（|r| < ln 2 なので e^{|r|} < 2）
function expSmall(R) {
  if (!R || maxAbs(R) > 0.6) return null;
  let T = ONE;
  for (let n = EXP_N; n >= 1; n--) T = add(ONE, mul(mul(R, recipN(n)), T));
  return T && pm(T, up(2 * remBound(maxAbs(R), EXP_N + 1, EXP_FACT)));
}
export function expP(x) {
  if (!(x <= 709)) return null;                       // 桁あふれ（余裕を取って 709 まで）・NaN
  if (x < -745.2) return [0, TINY];                   // e^x < 2⁻¹⁰⁷⁴（最小の正の数）
  const k = Math.round(x * 1.4426950408889634);       // k の選び方は正しさに関係しない（r が小さくなるだけ）
  const S = expSmall(sub(pt(x), mul(pt(k), LN2_I)));
  if (!S) return null;
  const k1 = Math.trunc(k / 2), k2 = k - k1;           // 2^k 倍を2回に分ける（途中で桁あふれ・0 にならないように）
  return mul(mul(S, pt(pow2(k1))), pt(pow2(k2)));
}
const monoI = (P) => (X) => { if (!X) return null; const a = P(X[0]), b = P(X[1]); return a && b ? mk(a[0], b[1]) : null; };
const expI = monoI(expP);

// ---------------------------------------------------------------- log
const LOG_N = 14;
export function logP(x) {
  if (!(x > 0) || !Number.isFinite(x)) return null;
  let { m, e } = frexp(x);
  if (m > 1.4142135623730951) { m = m / 2; e += 1; }   // m ∈ [0.707…, 1.414…]、m/2 は厳密
  const M = pt(m);
  const S = div(sub(M, ONE), add(M, ONE));             // |s| ≤ 0.1716…：log m = 2 atanh s
  if (!S) return null;
  const Z = sqr(S);
  let T = recipN(2 * LOG_N + 1);
  for (let n = LOG_N - 1; n >= 0; n--) T = add(recipN(2 * n + 1), mul(Z, T));
  const s = maxAbs(S);
  // 剰余：2 Σ_{n>N} s^{2n+1}/(2n+1) ≤ 2 s^{2N+3} / ((2N+3)(1 − s²))
  const rem = up(2 * remBound(s, 2 * LOG_N + 3, 2 * LOG_N + 3) / dn(1 - up(s * s)));
  return add(pm(mul(mul(pt(2), S), T), rem), mul(pt(e), LN2_I));
}
const logI = (X) => (X && X[0] > 0 ? monoI(logP)(X) : null);

// ---------------------------------------------------------------- sin・cos
const TRIG_N = 11, SIN_FACT = factLower(2 * TRIG_N + 3), COS_FACT = factLower(2 * TRIG_N + 2);
function sinSmall(R) {   // sin r = r(1 − r²/(2·3)(1 − r²/(4·5)(…)))、剰余 |r|^{2N+3}/(2N+3)!
  const Z = sqr(R);
  let T = ONE;
  for (let n = TRIG_N; n >= 1; n--) T = sub(ONE, mul(mul(Z, recipN((2 * n) * (2 * n + 1))), T));
  return pm(mul(R, T), remBound(maxAbs(R), 2 * TRIG_N + 3, SIN_FACT));
}
function cosSmall(R) {   // cos r = 1 − r²/(1·2)(1 − r²/(3·4)(…))、剰余 |r|^{2N+2}/(2N+2)!
  const Z = sqr(R);
  let T = ONE;
  for (let n = TRIG_N; n >= 1; n--) T = sub(ONE, mul(mul(Z, recipN((2 * n - 1) * (2 * n))), T));
  return pm(T, remBound(maxAbs(R), 2 * TRIG_N + 2, COS_FACT));
}
const clamp1 = (a) => (a ? [Math.max(-1, a[0]), Math.min(1, a[1])] : null);
// x = kπ/2 + r（|r| ≲ π/4）。|x| > 2²⁶ は扱わない（r の区間が広がるため）。r は区間で求めるので、k の選び方は正しさに関係しない
function reduce(x) {
  if (!(Math.abs(x) <= 2 ** 26)) return null;
  const k = Math.round(x * 0.6366197723675814);
  const R = sub(pt(x), mul(pt(k), HALFPI_I));
  if (!R || maxAbs(R) > 1) return null;
  return { q: ((k % 4) + 4) % 4, R };
}
export function sinP(x) {
  const r = reduce(x); if (!r) return null;
  const S = sinSmall(r.R), C = cosSmall(r.R);
  return clamp1([S, C, neg(S), neg(C)][r.q]);
}
export function cosP(x) {
  const r = reduce(x); if (!r) return null;
  const S = sinSmall(r.R), C = cosSmall(r.R);
  return clamp1([C, neg(S), neg(C), S][r.q]);
}
// 区間 X が、点 (c + per·j)π（j は整数）を含みうるか。含みうるなら true（境界の近くでは true＝範囲を広く取る側）
function mayContain(X, c, per) {
  const j0 = Math.floor((X[0] / 3.141592653589793 - c) / per);
  for (let j = j0 - 1; j <= j0 + 2; j++) {
    const P = mul(PI_I, pt(c + per * j));   // c + per·j は小さな整数・半整数で厳密
    if (!P) return true;
    if (P[1] >= X[0] && P[0] <= X[1]) return true;
  }
  return false;
}
const BIG = 2 ** 26;
function sinI(X) {
  if (X[1] - X[0] >= 7 || Math.abs(X[0]) > BIG || Math.abs(X[1]) > BIG) return [-1, 1];
  const a = sinP(X[0]), b = sinP(X[1]); if (!a || !b) return [-1, 1];
  let lo = Math.min(a[0], b[0]), hi = Math.max(a[1], b[1]);
  if (mayContain(X, 0.5, 2)) hi = 1;     // 極大 π/2 + 2πj
  if (mayContain(X, -0.5, 2)) lo = -1;   // 極小 −π/2 + 2πj
  return [lo, hi];
}
function cosI(X) {
  if (X[1] - X[0] >= 7 || Math.abs(X[0]) > BIG || Math.abs(X[1]) > BIG) return [-1, 1];
  const a = cosP(X[0]), b = cosP(X[1]); if (!a || !b) return [-1, 1];
  let lo = Math.min(a[0], b[0]), hi = Math.max(a[1], b[1]);
  if (mayContain(X, 0, 2)) hi = 1;
  if (mayContain(X, 1, 2)) lo = -1;
  return [lo, hi];
}
function tanI(X) {
  if (X[1] - X[0] >= 3 || mayContain(X, 0.5, 1)) return null;   // 極 π/2 + jπ を含みうる
  const t = (x) => div(sinP(x), cosP(x));
  const a = t(X[0]), b = t(X[1]);
  return a && b ? mk(a[0], b[1]) : null;   // 極を含まない区間で単調増加
}

// ---------------------------------------------------------------- √（Math.sqrt の値を、二乗して確かめてから使う）
function sqrtP(x) {
  if (!(x >= 0) || !Number.isFinite(x)) return null;
  if (x === 0) return [0, 0];
  const s = Math.sqrt(x);
  if (!Number.isFinite(s) || !(s > 0)) return null;
  let l = dn(s), h = up(s);
  for (let i = 0; i < 64 && l > 0 && !(up(l * l) <= x); i++) l = dn(l);   // l² ≤ up(l·l) ≤ x
  if (!(l > 0 && up(l * l) <= x)) l = 0;                                 // 確かめられなければ 0（√x ≥ 0 は正しい下界）
  const hiOk = (h) => { const p = h * h; return p === Infinity ? h > 0 : dn(p) >= x; };   // h² が桁あふれ ⇒ h² > 最大の数 ≥ x
  for (let i = 0; i < 64 && !hiOk(h); i++) h = up(h);                    // h² ≥ dn(h·h) ≥ x
  for (let i = 0; i < 1100 && !hiOk(h); i++) h = h * 2;                  // 非正規数の近く：2 倍ずつ（厳密）。緩いが正しい上界
  if (!hiOk(h)) return null;
  return [l, h];
}
const sqrtI = (X) => (X && X[0] >= 0 ? monoI(sqrtP)(X) : null);

// ---------------------------------------------------------------- atan・asin・acos
const ATAN_N = 26;
function atanSeries(Y) {   // |y| ≤ 0.43：Σ (−1)^n y^{2n+1}/(2n+1)、剰余 ≤ |y|^{2N+3}/(2N+3)（交代級数で項が減る）
  const Z = sqr(Y);
  let T = recipN(2 * ATAN_N + 1);
  for (let n = ATAN_N - 1; n >= 0; n--) T = sub(recipN(2 * n + 1), mul(Z, T));
  return pm(mul(Y, T), remBound(maxAbs(Y), 2 * ATAN_N + 3, 2 * ATAN_N + 3));
}
function atanP01(Y) {   // Y ⊂ [0, 1+]：atan y = 2 atan(y / (1 + √(1 + y²)))
  if (!Y || Y[0] < 0) return null;
  const H = div(Y, add(ONE, sqrtI(add(ONE, sqr(Y)))));
  if (!H || maxAbs(H) > 0.43) return null;
  return mul(pt(2), atanSeries(H));
}
function atanP(x) {
  if (!Number.isFinite(x)) return null;
  if (x < 0) return neg(atanP(-x));
  if (x > 1) return sub(HALFPI_I, atanP01(div(ONE, pt(x))));   // atan x = π/2 − atan(1/x)
  return atanP01(pt(x));
}
const atanI = monoI(atanP);
function asinP(x) {
  if (!(Math.abs(x) <= 1)) return null;
  if (x < 0) return neg(asinP(-x));
  if (x === 1) return HALFPI_I;
  if (x <= 0.75) return atanI(div(pt(x), sqrtI(sub(ONE, sqr(pt(x))))));   // asin x = atan(x/√(1−x²))
  // x > 0.75：asin x = π/2 − 2 asin(√((1−x)/2))。1 − x は厳密（ステルベンツの補題）、/2 も厳密。
  //   √((1−x)/2) ≤ √0.125 < 0.36 なので、内側は上の式で終わる（0.5 で分けると、広げた区間が 0.5 を越えて終わらないことがあった）
  const A = asinI(sqrtI(pt((1 - x) / 2)));
  return A && sub(HALFPI_I, mul(pt(2), A));
}
function asinI(X) { if (!X || X[0] < -1 || X[1] > 1) return null; return monoI(asinP)(X); }
const acosI = (X) => { const A = asinI(X); return A && sub(HALFPI_I, A); };

// ---------------------------------------------------------------- 双曲線関数
const sinhP = (x) => { const E = expP(x), F = expP(-x); return E && F ? mul(sub(E, F), pt(0.5)) : null; };
const coshP = (x) => { const E = expP(x), F = expP(-x); return E && F ? mul(add(E, F), pt(0.5)) : null; };
function tanhP(x) {
  if (x > 19) { const F = expP(-2 * x); return F && mk(dn(1 - up(2 * F[1])), 1); }   // 1 − 2e^{−2x} ≤ tanh x ≤ 1
  if (x < -19) { const t = tanhP(-x); return t && neg(t); }
  const E = expP(2 * x);
  return E && sub(ONE, div(pt(2), add(E, ONE)));
}
const sinhI = monoI(sinhP), tanhI = monoI(tanhP);
function coshI(X) {
  const a = coshP(X[0]), b = coshP(X[1]); if (!a || !b) return null;
  const hi = Math.max(a[1], b[1]);
  if (X[0] <= 0 && X[1] >= 0) return [1, hi];
  return mk(Math.min(a[0], b[0]), hi);
}

// ---------------------------------------------------------------- 累乗
function powInt(A, k) {
  if (!A) return null;
  if (k === 0) return ONE;
  if (k < 0) return div(ONE, powInt(A, -k));
  if (k % 2 === 0) return sqr(powInt(A, k / 2));
  return mul(A, powInt(A, k - 1));
}
const hasVar = (ast, v) => ast.t === 'var' ? ast.n === v : ast.t === 'bin' ? hasVar(ast.a, v) || hasVar(ast.b, v) : ast.t === 'neg' || ast.t === 'call' ? hasVar(ast.a, v) : false;
// 指数の式が整数であることが、構文から分かるか（整数の数・その和・差・積・符号）。区間からは決めない
function intConst(a) {
  if (a.t === 'num') return Number.isInteger(a.v) && Math.abs(a.v) <= 1000 && !(a.raw && /[.eE]/.test(a.raw)) ? a.v : null;
  if (a.t === 'neg') { const k = intConst(a.a); return k === null ? null : -k; }
  if (a.t === 'bin' && (a.op === '+' || a.op === '-' || a.op === '*')) {
    const p = intConst(a.a), q = intConst(a.b); if (p === null || q === null) return null;
    const r = a.op === '+' ? p + q : a.op === '-' ? p - q : p * q;
    return Math.abs(r) <= 1000 ? r : null;
  }
  return null;
}

// ---------------------------------------------------------------- 式の評価（値の区間と、微分の区間：前進型の自動微分）
//   戻り値 { v, d }：v は値の範囲。d は導関数の範囲で、X の全体で微分できることが言えないときは null
//   d の規則は、和・差・積・商・合成関数の微分と各関数の導関数（どれも教科書の定理）。各規則は、その演算が
//   X の全体で微分可能なときだけ値を返す（|u| は u が 0 を含まない、√u は u > 0、floor は値が変わらない、など）
function ev(ast, X, v, params, wantD) {
  const E = (a) => ev(a, X, v, params, wantD);
  const Z = [0, 0], NONE = { v: null, d: null };
  switch (ast.t) {
    case 'num': {
      const x = ast.v;
      const exact = Number.isInteger(x) && Math.abs(x) <= 2 ** 53 && !(ast.raw && /[.eE]/.test(ast.raw));
      return { v: exact ? [x, x] : mk(dn(x), up(x)), d: Z };   // 小数は 10 進の値を含むように広げる
    }
    case 'const': return { v: ast.n === 'pi' ? PI_I : E_I, d: Z };
    case 'var': {
      if (ast.n === v) return { v: [X[0], X[1]], d: ONE };
      const p = params[ast.n];
      return Number.isFinite(p) ? { v: mk(dn(p), up(p)), d: Z } : NONE;
    }
    case 'neg': { const a = E(ast.a); return { v: neg(a.v), d: a.d && neg(a.d) }; }
    case 'bin': {
      const a = E(ast.a); if (!a.v) return NONE;
      const b = E(ast.b); if (!b.v) return NONE;
      const D = (f) => (wantD && a.d && b.d ? f() : null);
      switch (ast.op) {
        case '+': return { v: add(a.v, b.v), d: D(() => add(a.d, b.d)) };
        case '-': return { v: sub(a.v, b.v), d: D(() => sub(a.d, b.d)) };
        case '*': return { v: mul(a.v, b.v), d: D(() => add(mul(a.d, b.v), mul(a.v, b.d))) };
        case '/': { const q = div(a.v, b.v); return { v: q, d: q ? D(() => div(sub(mul(a.d, b.v), mul(a.v, b.d)), sqr(b.v))) : null }; }
        case '^': {
          const k = hasVar(ast.b, v) ? null : intConst(ast.b);
          if (k !== null) {
            const val = powInt(a.v, k);
            return { v: val, d: val ? D(() => (k === 0 ? Z : mul(mul(pt(k), powInt(a.v, k - 1)), a.d))) : null };
          }
          if (a.v[0] > 0) {   // a^b = e^{b ln a}
            const La = logI(a.v), val = expI(mul(b.v, La));
            return { v: val, d: val ? D(() => mul(val, add(mul(b.d, La), div(mul(b.v, a.d), a.v)))) : null };
          }
          // 0 ≤ 底、指数が x を含まない正の定数：値は [0, a_max^e] の中。0 では微分を言わない
          if (a.v[0] >= 0 && !hasVar(ast.b, v) && b.v[0] > 0) {
            if (!(a.v[1] > 0)) return { v: [0, 0], d: null };
            const L = logP(a.v[1]); if (!L) return NONE;
            const e = mul(b.v, L), hi = e && expP(e[1]);
            return { v: hi ? mk(0, Math.max(hi[1], 0)) : null, d: null };
          }
          return NONE;   // 負の底の分数乗（実数の根）は証明しない
        }
      }
      return NONE;
    }
    case 'call': {
      const a = E(ast.a); if (!a.v) return NONE;
      const A = a.v, chain = (g) => (wantD && a.d ? (() => { const G = g(); return G ? mul(G, a.d) : null; })() : null);
      switch (ast.f) {
        case 'sin': return { v: sinI(A), d: chain(() => cosI(A)) };
        case 'cos': return { v: cosI(A), d: chain(() => neg(sinI(A))) };
        case 'tan': { const T = tanI(A); return { v: T, d: T ? chain(() => add(ONE, sqr(T))) : null }; }
        case 'exp': { const V = expI(A); return { v: V, d: V ? chain(() => V) : null }; }
        case 'ln': case 'log': { const V = logI(A); return { v: V, d: V ? chain(() => div(ONE, A)) : null }; }
        case 'sqrt': { const V = sqrtI(A); return { v: V, d: V && A[0] > 0 ? chain(() => div(ONE, mul(pt(2), V))) : null }; }
        case 'abs': {
          const V = A[0] >= 0 ? A : A[1] <= 0 ? [-A[1], -A[0]] : [0, Math.max(-A[0], A[1])];
          return { v: V, d: A[0] > 0 ? chain(() => ONE) : A[1] < 0 ? chain(() => [-1, -1]) : null };
        }
        case 'asin': case 'arcsin': { const V = asinI(A); return { v: V, d: V && A[0] > -1 && A[1] < 1 ? chain(() => div(ONE, sqrtI(sub(ONE, sqr(A))))) : null }; }
        case 'acos': case 'arccos': { const V = acosI(A); return { v: V, d: V && A[0] > -1 && A[1] < 1 ? chain(() => neg(div(ONE, sqrtI(sub(ONE, sqr(A)))))) : null }; }
        case 'atan': case 'arctan': return { v: atanI(A), d: chain(() => div(ONE, add(ONE, sqr(A)))) };
        case 'sinh': return { v: sinhI(A), d: chain(() => coshI(A)) };
        case 'cosh': return { v: coshI(A), d: chain(() => sinhI(A)) };
        case 'tanh': { const V = tanhI(A); return { v: V, d: V ? chain(() => sub(ONE, sqr(V))) : null }; }
        // 段の関数：値は厳密（仕様で厳密）。区間の中で値が変わらないときだけ微分 0
        case 'floor': { const V = [Math.floor(A[0]), Math.floor(A[1])]; return { v: V, d: wantD && V[0] === V[1] ? Z : null }; }
        case 'ceil': { const V = [Math.ceil(A[0]), Math.ceil(A[1])]; return { v: V, d: wantD && V[0] === V[1] ? Z : null }; }
        case 'sign': { const V = [Math.sign(A[0]), Math.sign(A[1])]; return { v: V, d: wantD && (A[0] > 0 || A[1] < 0) ? Z : null }; }
      }
      return NONE;
    }
  }
  return NONE;
}

// 構文木 ast を、変数 v が区間 X を動くときに評価（値の範囲）
export function evalInterval(ast, X, v = 'x', params = {}) {
  if (!X || !(X[0] <= X[1])) return null;
  try { return ev(ast, X, v, params, false).v; } catch { return null; }
}
// 値と導関数の範囲
export function evalIntervalD(ast, X, v = 'x', params = {}) {
  if (!X || !(X[0] <= X[1])) return { v: null, d: null };
  try { return ev(ast, X, v, params, true); } catch { return { v: null, d: null }; }
}

// ∫_a^b f を必ず挟む区間 [lo, hi]（a < b は浮動小数点数。真の端が浮動小数点数でないときは、呼び出し側で端の分を足す）
//   各小区間 [l, r] で、次の2つの範囲の共通部分を取る（どちらも正しい範囲なので、共通部分も正しい）：
//     (1) (r − l)·f([l, r])
//     (2) 平均値形式：f が [l, r] で微分できるとき（自動微分の d が null でない）、m ∈ [l, r] で
//         ∫ f = (r−l) f(m) + ∫ (x − m) f′(ξ_x) dx（平均値の定理）。f′ ∈ D、c を D の中の点、ρ を D の半径の上界として
//         ∫ (x−m) c dx = c((r−m)² − (m−l)²)/2、|∫ (x−m)(f′(ξ_x) − c) dx| ≤ ρ((r−m)² + (m−l)²)/2。
//         m は丸めた中点でよい（中点でなくても上の式は正しい）。すべて区間で計算する
//   小区間の和も区間で取る。f が [a, b] のどこかで定義され有界であることを証明できなければ null
export function integralEnclosure(ast, a, b, { v = 'x', params = {}, budget = 4000, target = 1e-10 } = {}) {
  const piece = (l, r) => {
    const F = evalInterval(ast, [l, r], v, params);
    if (!F) return null;
    const W = sub(pt(r), pt(l));
    let I = mul(W, F);
    const m = l + (r - l) / 2;
    if (I && l <= m && m <= r) {
      const D = evalIntervalD(ast, [l, r], v, params).d, FM = evalInterval(ast, [m, m], v, params);
      if (D && FM) {
        const c = D[0] + (D[1] - D[0]) / 2;
        const rho = up(Math.max(up(D[1] - c), up(c - D[0])));
        const A1 = sub(pt(r), pt(m)), A2 = sub(pt(m), pt(l));
        const J = mul(sub(sqr(A1), sqr(A2)), pt(0.5)), K = mul(add(sqr(A1), sqr(A2)), pt(0.5));
        const I2 = J && K && Number.isFinite(c) ? pm(add(mul(W, FM), mul(pt(c), J)), up(rho * K[1])) : null;
        if (I2) { const lo = Math.max(I[0], I2[0]), hi = Math.min(I[1], I2[1]); if (lo <= hi) I = [lo, hi]; }
      }
    }
    return I ? { l, r, lo: I[0], hi: I[1] } : null;
  };
  const N0 = 64;
  let evals = 0, parts = [];
  const pending = [];
  for (let k = 0; k < N0; k++) pending.push([a + (b - a) * k / N0, k === N0 - 1 ? b : a + (b - a) * (k + 1) / N0]);
  while (pending.length) {
    const [l, r] = pending.pop();
    evals++;
    const p = piece(l, r);
    if (p) { parts.push(p); continue; }
    if (r - l < (b - a) * 1e-9 || evals > budget) return null;
    const m = l + (r - l) / 2; pending.push([l, m], [m, r]);
  }
  // 幅の大きい小区間から2分する（二分ヒープ）。小区間は端を共有し、[a, b] をすき間なく覆う
  const W = (p) => p.hi - p.lo;
  const heap = [];
  const push = (p) => { heap.push(p); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (W(heap[j]) >= W(heap[i])) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && W(heap[l]) > W(heap[m])) m = l; if (r < heap.length && W(heap[r]) > W(heap[m])) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  let sumLo = 0, sumHi = 0;
  for (const p of parts) { push(p); sumLo += p.lo; sumHi += p.hi; }
  while (evals < budget && heap.length) {
    if (sumHi - sumLo <= Math.max(target * Math.abs((sumLo + sumHi) / 2), 1e-300)) break;
    const w = pop(), m = w.l + (w.r - w.l) / 2;
    if (!(m > w.l && m < w.r)) { push(w); break; }
    const p1 = piece(w.l, m), p2 = piece(m, w.r); evals += 2;
    if (!p1 || !p2) { push(w); break; }
    sumLo += p1.lo + p2.lo - w.lo; sumHi += p1.hi + p2.hi - w.hi;   // 打ち切りの判定だけに使う（最終の和は下で区間で取り直す）
    push(p1); push(p2);
  }
  parts = heap;
  let S = [0, 0];
  for (const p of parts) { S = add(S, [p.lo, p.hi]); if (!S) return null; }
  return { lo: S[0], hi: S[1], parts: parts.map(p => [p.l, p.r]).sort((x, y) => x[0] - y[0]), evals };
}
