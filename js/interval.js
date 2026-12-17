// 区間演算：x が区間 X を動くときの f(x) の値の範囲を、必ず含む区間で求める（Phase 2、2026-12-17）
//   使い道：定積分の「保証された範囲」（区間に入ることが証明できる上界・下界）と、区間で f が定義され有界であることの証明。
//   約束：
//     - 結果の区間は外側に丸める（端を相対 2⁻⁵⁰ と最小の正の数だけ広げる）。
//     - JavaScript の Math の初等関数（sin・exp・log など）の誤差が数 ulp 以内であることを前提にする（仕様は精度を保証しない）。
//     - 定義されること・有限であることを証明できないとき（0 を含む区間で割る、0 以下を含む区間の対数、極を含む tan など）は null を返す。
//       null は「定義されない」ではなく「証明できない」。

export const FILE_VERSION = '0.34.0';

const EPS = 2 ** -50;
const dn = (x) => x - Math.abs(x) * EPS - Number.MIN_VALUE;
const up = (x) => x + Math.abs(x) * EPS + Number.MIN_VALUE;
const iv = (a, b) => {
  if (!(Number.isFinite(a) && Number.isFinite(b))) return null;
  return [dn(Math.min(a, b)), up(Math.max(a, b))];
};
const TWO_PI = 2 * Math.PI;

// x を含む区間の中に、t + 2kπ（k は整数）の形の点があるか（境界の近くは「ある」と答える＝範囲を広く取る側）
function hits(lo, hi, t) {
  const k = Math.ceil((lo - t) / TWO_PI - 1e-9);
  return t + k * TWO_PI <= hi + 1e-9 * (1 + Math.abs(hi));
}
function sinI([lo, hi]) {
  if (hi - lo >= TWO_PI) return [-1, 1];
  const a = Math.sin(lo), b = Math.sin(hi);
  let l = Math.min(a, b), h = Math.max(a, b);
  if (hits(lo, hi, Math.PI / 2)) h = 1;
  if (hits(lo, hi, -Math.PI / 2)) l = -1;
  const r = iv(l, h); return r && [Math.max(-1, r[0]), Math.min(1, r[1])];
}
function cosI([lo, hi]) {
  if (hi - lo >= TWO_PI) return [-1, 1];
  const a = Math.cos(lo), b = Math.cos(hi);
  let l = Math.min(a, b), h = Math.max(a, b);
  if (hits(lo, hi, 0)) h = 1;
  if (hits(lo, hi, Math.PI)) l = -1;
  const r = iv(l, h); return r && [Math.max(-1, r[0]), Math.min(1, r[1])];
}
function tanI([lo, hi]) {
  if (hi - lo >= Math.PI || hits(lo, hi, Math.PI / 2) || hits(lo, hi, -Math.PI / 2)) return null;
  return iv(Math.tan(lo), Math.tan(hi));
}
const mono = (g) => ([lo, hi]) => iv(g(lo), g(hi));
const monoDec = (g) => ([lo, hi]) => iv(g(hi), g(lo));
function mul([a, b], [c, d]) {
  const p = [a * c, a * d, b * c, b * d];
  if (p.some(Number.isNaN)) return null;
  return iv(Math.min(...p), Math.max(...p));
}
function powInt([lo, hi], k) {
  if (k === 0) return [1, 1];
  if (k < 0) { if (lo <= 0 && hi >= 0) return null; const r = powInt([lo, hi], -k); return r && iv(1 / r[1], 1 / r[0]); }
  const a = lo ** k, b = hi ** k;
  if (k % 2 === 1) return iv(a, b);
  if (lo <= 0 && hi >= 0) return iv(0, Math.max(a, b));
  return iv(Math.min(a, b), Math.max(a, b));
}

// 構文木 ast を、変数 v が区間 X を動くときに評価。params は文字の値（数）
export function evalInterval(ast, X, v = 'x', params = {}) {
  const E = (a) => evalInterval(a, X, v, params);
  switch (ast.t) {
    case 'num': return iv(ast.v, ast.v);
    case 'const': return ast.n === 'pi' ? iv(Math.PI, Math.PI) : iv(Math.E, Math.E);
    case 'var': {
      if (ast.n === v) return [X[0], X[1]];
      const p = params[ast.n];
      return Number.isFinite(p) ? iv(p, p) : null;
    }
    case 'neg': { const a = E(ast.a); return a && [-a[1], -a[0]]; }
    case 'bin': {
      const a = E(ast.a); if (!a) return null;
      if (ast.op === '^') {
        // 指数が x を含まない整数の定数なら整数乗。それ以外は底が正のときだけ exp(b ln a)。負の底の分数乗（実数の根）は証明しない
        const b = E(ast.b); if (!b) return null;
        const mid = (b[0] + b[1]) / 2, k = Math.round(mid);
        const constExp = !hasVar(ast.b, v);
        if (constExp && Math.abs(k - mid) < 1e-9 && Math.abs(k) <= 1000) return powInt(a, k);
        if (a[0] > 0) {
          const la = iv(Math.log(a[0]), Math.log(a[1])); if (!la) return null;
          const e = mul(la, b); if (!e) return null;
          return iv(Math.exp(e[0]), Math.exp(e[1]));
        }
        if (constExp && a[0] >= 0 && b[0] > 0) return iv(0, Math.max(a[1] ** b[0], a[1] ** b[1]));   // 0 ≤ 底、指数 > 0
        return null;
      }
      const b = E(ast.b); if (!b) return null;
      if (ast.op === '+') return iv(a[0] + b[0], a[1] + b[1]);
      if (ast.op === '-') return iv(a[0] - b[1], a[1] - b[0]);
      if (ast.op === '*') return mul(a, b);
      if (ast.op === '/') { if (b[0] <= 0 && b[1] >= 0) return null; return mul(a, iv(1 / b[1], 1 / b[0])); }
      return null;
    }
    case 'call': {
      const a = E(ast.a); if (!a) return null;
      switch (ast.f) {
        case 'sin': return sinI(a);
        case 'cos': return cosI(a);
        case 'tan': return tanI(a);
        case 'exp': return mono(Math.exp)(a);
        case 'ln': case 'log': return a[0] > 0 ? mono(Math.log)(a) : null;
        case 'sqrt': return a[0] >= 0 ? mono(Math.sqrt)(a) : null;
        case 'abs': return a[0] >= 0 ? a : a[1] <= 0 ? [-a[1], -a[0]] : [0, Math.max(-a[0], a[1])];
        case 'asin': case 'arcsin': return a[0] >= -1 && a[1] <= 1 ? mono(Math.asin)(a) : null;
        case 'acos': case 'arccos': return a[0] >= -1 && a[1] <= 1 ? monoDec(Math.acos)(a) : null;
        case 'atan': case 'arctan': return mono(Math.atan)(a);
        case 'sinh': return mono(Math.sinh)(a);
        case 'tanh': return mono(Math.tanh)(a);
        case 'cosh': { const l = a[0] <= 0 && a[1] >= 0 ? 1 : Math.min(Math.cosh(a[0]), Math.cosh(a[1])); return iv(l, Math.max(Math.cosh(a[0]), Math.cosh(a[1]))); }
        case 'floor': return [Math.floor(a[0]), Math.floor(a[1])];
        case 'ceil': return [Math.ceil(a[0]), Math.ceil(a[1])];
        case 'sign': return [Math.sign(a[0]), Math.sign(a[1])];
      }
      return null;
    }
  }
  return null;
}

const hasVar = (ast, v) => ast.t === 'var' ? ast.n === v : ast.t === 'bin' ? hasVar(ast.a, v) || hasVar(ast.b, v) : ast.t === 'neg' || ast.t === 'call' ? hasVar(ast.a, v) : false;
const hasStep = (ast) => ast.t === 'call' ? ['floor', 'ceil', 'sign'].includes(ast.f) || hasStep(ast.a)
  : ast.t === 'bin' ? hasStep(ast.a) || hasStep(ast.b) : ast.t === 'neg' ? hasStep(ast.a) : false;

// ∫_a^b f を必ず挟む区間 [lo, hi]（a < b）。dAst は f′ の構文木（あれば平均値形式で狭くする。跳びのある式では使わない）
//   区間 [a, b] のどこかで f が定義され有界であることを証明できなければ null
//   budget：区間の評価の回数の上限（計算時間を抑える）。返す parts は最後の分割（数値積分の分割に使う）
export function integralEnclosure(ast, a, b, { v = 'x', params = {}, dAst = null, budget = 12000, target = 1e-11 } = {}) {
  const useMV = dAst && !hasStep(ast);
  const piece = (l, r) => {
    const w = r - l;
    const F = evalInterval(ast, [l, r], v, params);
    if (!F) return null;
    let lo = dn(w * F[0]), hi = up(w * F[1]);
    if (useMV) {
      // 平均値形式：f(x) ∈ f(m) + f′(X)(x − m)。∫(x − m)dx = 0 なので、幅は (f′ の範囲の幅)·w²/4 で抑えられる
      const m = (l + r) / 2, fm = evalInterval(ast, [m, m], v, params), G = evalInterval(dAst, [l, r], v, params);
      if (fm && G) {
        const half = up((G[1] - G[0]) / 2 * w * w / 4);
        const lo2 = dn(w * fm[0] - half), hi2 = up(w * fm[1] + half);
        if (Number.isFinite(lo2) && Number.isFinite(hi2) && hi2 - lo2 < hi - lo) { lo = Math.max(lo, lo2); hi = Math.min(hi, hi2); }
      }
    }
    return Number.isFinite(lo) && Number.isFinite(hi) ? { l, r, lo, hi } : null;
  };
  let parts = [];
  const N0 = 64;
  let evals = 0;
  const pending = [];
  for (let k = 0; k < N0; k++) pending.push([a + (b - a) * k / N0, k === N0 - 1 ? b : a + (b - a) * (k + 1) / N0]);
  // 最初の分割：証明できない小区間は細かくする（細かくしても証明できなければ諦める）
  while (pending.length) {
    const [l, r] = pending.pop();
    evals++;
    const p = piece(l, r);
    if (p) { parts.push(p); continue; }
    if (r - l < (b - a) * 1e-9 || evals > budget) return null;
    const m = (l + r) / 2; pending.push([l, m], [m, r]);
  }
  // 幅の大きい小区間から2分する（二分ヒープ。幅の合計は差分で持つ）
  const W = (p) => p.hi - p.lo;
  const heap = [];
  const push = (p) => { heap.push(p); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (W(heap[j]) >= W(heap[i])) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && W(heap[l]) > W(heap[m])) m = l; if (r < heap.length && W(heap[r]) > W(heap[m])) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  let sumLo = 0, sumHi = 0;
  for (const p of parts) { push(p); sumLo += p.lo; sumHi += p.hi; }
  while (evals < budget && heap.length) {
    if (sumHi - sumLo <= Math.max(target * Math.abs((sumLo + sumHi) / 2), 1e-300)) break;
    const w = pop(), m = (w.l + w.r) / 2;
    if (!(m > w.l && m < w.r)) { push(w); break; }
    const p1 = piece(w.l, m), p2 = piece(m, w.r); evals += 2;
    if (!p1 || !p2) { push(w); break; }   // 細かくして証明できなくなることは無いはずだが、念のため（今の分割の範囲は正しい）
    sumLo += p1.lo + p2.lo - w.lo; sumHi += p1.hi + p2.hi - w.hi;
    push(p1); push(p2);
  }
  parts = heap;
  // 端の丸め：和も外側に
  let L = 0, H = 0;
  for (const p of parts) { L = dn(L + p.lo); H = up(H + p.hi); }
  return { lo: L, hi: H, parts: parts.map(p => [p.l, p.r]).sort((x, y) => x[0] - y[0]), evals };
}
