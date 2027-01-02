// テイラー多項式と級数の部分和（ワークベンチの「級数」。Phase 3。docs/design/LEARNING_SYSTEM_DESIGN.md §7-2 の 1・§20）
//   DOM を使わない。札（厳密・近似・計算しない）の付け方は js/cas.js の冒頭の規則に従う。
//
//   テイラー多項式：f の k 次導関数を記号微分（cas.diff）で作り、1 つ前の導関数の数値微分と照合してから使う（cas.verifyDerivative）。
//     係数 f^(k)(a)/k! は、a が有理数で、導関数の値が有理数の計算（と sin 0 = 0 などの決まった値）だけで求まるときに「厳密」。
//     それ以外（sin 1 など）は、式のままなら厳密な式として、値は近似として出す。
//     多項式とグラフの重ね描きは「図」：テイラー多項式が f に近いこと・収束することは、このアプリは判定しない（剰余項の評価は行わない）。
//   級数の部分和：S_n = Σ_{k=k0}^{n} a_k。項が有理数で求まれば有理数の和（厳密）、そうでなければ浮動小数点の和（近似、丸めの目安つき）。
//     部分和を有限個計算しただけで、級数が収束するか・和がいくつかは判定しない（計算しない）。

import { parse, freeVars } from './parser.js';
import { Q, Q0, Q1 } from './rational.js';
import { diff, simplify, texOf, constQ, fnOf, verifyDerivative, checkInput, strictCompile } from './cas.js';

export const FILE_VERSION = '0.34.0';
export const TAYLOR_MAX = 15;        // 次数の上限（導関数の式が大きくなりすぎるため）
export const SUM_MAX = 500;          // 部分和の項の数の上限
const NODE_MAX = 4000;               // 導関数の式の大きさの上限
const TEX_MAX = 160;                 // 係数を式のまま見せる長さの上限

function size(a) {
  switch (a.t) {
    case 'bin': return 1 + size(a.a) + size(a.b);
    case 'neg': case 'call': return 1 + size(a.a);
    case 'tuple': return 1 + a.items.reduce((s, x) => s + size(x), 0);
    default: return 1;
  }
}
// 変数 v に式 r を代入した構文木
export function subst(ast, v, r) {
  switch (ast.t) {
    case 'var': return ast.n === v ? r : ast;
    case 'neg': return { ...ast, a: subst(ast.a, v, r) };
    case 'call': return { ...ast, a: subst(ast.a, v, r) };
    case 'bin': return { ...ast, a: subst(ast.a, v, r), b: subst(ast.b, v, r) };
    case 'tuple': return { ...ast, items: ast.items.map(x => subst(x, v, r)) };
    default: return ast;
  }
}
const intAst = (k) => (k < 0 ? { t: 'neg', a: { t: 'num', v: -k, raw: String(-k) } } : { t: 'num', v: k, raw: String(k) });

// 定数の式の値を有理数で（cas.constQ に、決まった値の関数を足したもの）。求まらなければ null
//   sin 0 = tan 0 = arcsin 0 = arctan 0 = sinh 0 = tanh 0 = 0、cos 0 = exp 0 = cosh 0 = 1、ln 1 = 0、√(平方数)、|q|
const SQ = (n) => { if (n < 0n) return null; let r = BigInt(Math.floor(Math.sqrt(Number(n)))); while (r * r > n) r--; while ((r + 1n) * (r + 1n) <= n) r++; return r * r === n ? r : null; };
// 整数 n の q 乗根が整数ならそれを、そうでなければ null
function iroot(n, q) {
  if (n < 0n) return null;
  if (n < 2n) return n;
  let r = BigInt(Math.round(Math.pow(Number(n), 1 / q)));
  for (const c of [r - 1n, r, r + 1n]) if (c >= 0n && c ** BigInt(q) === n) return c;
  return null;
}
export function exactValue(ast) {
  switch (ast.t) {
    case 'num': case 'var': return constQ(ast);
    case 'neg': { const a = exactValue(ast.a); return a && a.neg(); }
    case 'bin': {
      const a = exactValue(ast.a), b = exactValue(ast.b);
      if (!a || !b) return null;
      if (ast.op === '+') return a.add(b);
      if (ast.op === '-') return a.sub(b);
      if (ast.op === '*') return a.mul(b);
      if (ast.op === '/') return b.isZero() ? null : a.div(b);
      if (ast.op === '^') {
        if (b.isInt()) return constQ({ t: 'bin', op: '^', a: qNode(a), b: qNode(b) });
        // 有理数の指数 p/q：底が 0 以上で、分子・分母がともに q 乗数のときだけ（(9/4)^{1/2} = 3/2）。それ以外は有理数にならないか、定めない
        if (a.sign() < 0 || (a.isZero() && b.sign() < 0) || b.d > 12n) return null;
        const q = Number(b.d), rn = iroot(a.n, q), rd = iroot(a.d, q);
        if (rn == null || rd == null) return null;
        return constQ({ t: 'bin', op: '^', a: qNode(new Q(rn, rd)), b: qNode(new Q(b.n)) });
      }
      return null;
    }
    case 'call': {
      const u = exactValue(ast.a);
      if (!u) return null;
      const z = u.isZero(), one = u.eq(Q1);
      switch (ast.f) {
        case 'sin': case 'tan': case 'asin': case 'arcsin': case 'atan': case 'arctan': case 'sinh': case 'tanh': return z ? Q0 : null;
        case 'cos': case 'exp': case 'cosh': return z ? Q1 : null;
        case 'acos': case 'arccos': return one ? Q0 : null;
        case 'ln': case 'log': return one ? Q0 : null;
        case 'sqrt': { if (u.sign() < 0) return null; const n = SQ(u.n), d = SQ(u.d); return n != null && d != null ? new Q(n, d) : null; }
        case 'abs': return u.abs();
        default: return null;
      }
    }
    default: return null;
  }
}
function qNode(q) {
  const a = q.abs(), body = a.isInt() ? { t: 'num', v: Number(a.n), raw: String(a.n) } : { t: 'bin', op: '/', a: { t: 'num', v: Number(a.n), raw: String(a.n) }, b: { t: 'num', v: Number(a.d), raw: String(a.d) } };
  return q.sign() < 0 ? { t: 'neg', a: body } : body;
}
export const qTeX = (q) => (q.isInt() ? String(q.n) : `${q.sign() < 0 ? '-' : ''}\\frac{${q.abs().n}}{${q.d}}`);
const fact = (k) => { let r = 1n; for (let i = 2n; i <= BigInt(k); i++) r *= i; return r; };

// 中心 a（文字列の定数の式）を読む：{ ast, value, q（有理数なら） } か { error }
export function readCenter(src) {
  const s = String(src ?? '').trim();
  if (!s) return { error: '中心 a を入れてください' };
  const c = checkInput(s);
  if (c) return { error: `中心 a：${c}` };
  let ast;
  try { ast = parse(s); } catch (e) { return { error: `中心 a を読めません：${e.message}` }; }
  if (freeVars(ast).size) return { error: '中心 a は数（π・√2 なども可）にしてください' };
  const v = strictCompile(ast)({});
  if (typeof v !== 'number' || !Number.isFinite(v)) return { error: '中心 a の値が定まりません' };
  return { ast, value: v, q: exactValue(ast), tex: texOf(simplify(ast)) };
}

// テイラー多項式：f（x の式）の a のまわりの n 次まで
//   戻り値：{ error } か { coeffs: [{ k, value, q?, tex, status }], order（求まった次数）, stop?（次数の途中で止めた理由）,
//            center, T(x)（多項式の値）, f(x), tex（多項式の TeX）, exact（係数がすべて有理数）}
export function taylor(src, centerSrc, n) {
  const c = checkInput(src);
  if (c) return { error: c };
  let ast;
  try { ast = parse(src); } catch (e) { return { error: `式を読めません：${e.message}` }; }
  const bad = [...freeVars(ast)].filter(v => v !== 'x');
  if (bad.length) return { error: `x 以外の文字（${bad.join('・')}）は使えません` };
  if (!Number.isInteger(n) || n < 0 || n > TAYLOR_MAX) return { error: `次数は 0 から ${TAYLOR_MAX} までの整数` };
  const C = readCenter(centerSrc);
  if (C.error) return { error: C.error };
  const a = C.value, f = fnOf(ast);
  if (!Number.isFinite(f(a))) return { error: 'f が中心 a で定義されていません（テイラー多項式を作れません）' };
  const coeffs = [];
  let d = ast, prev = null, stop = null;
  for (let k = 0; k <= n; k++) {
    if (k > 0) {
      try { d = simplify(diff(d, 'x')); } catch (e) { stop = { k, reason: `${k} 次導関数を記号で求められません（${e.message}）` }; break; }
      if (size(d) > NODE_MAX) { stop = { k, reason: `${k} 次導関数の式が大きくなりすぎたので、ここで止めます` }; break; }
      // 記号の導関数を、1 つ前の導関数の数値微分と照合する（誤りを見つけるための検査。正しさの証明ではない）
      const w = Math.max(1, Math.abs(a)) * 0.5;
      const chk = verifyDerivative(fnOf(prev), fnOf(d), a - w, a + w, 24);
      if (!chk.ok) { stop = { k, reason: chk.checked ? `${k} 次導関数の記号の計算が数値微分と合いませんでした（このアプリの計算の誤りの可能性があります）` : `${k} 次導関数を a の近くで数値微分と照合できませんでした（滑らかでない点が近くにある可能性）` }; break; }
    }
    const fd = fnOf(d), v = fd(a);
    if (!Number.isFinite(v)) { stop = { k, reason: `${k} 次導関数が a で定まりません（f は a で ${k} 回微分できない可能性があります）` }; break; }
    const at = simplify(subst(d, 'x', C.ast));
    const q = C.q ? exactValue(subst(d, 'x', qNode(C.q))) : exactValue(at);
    const kf = fact(k);
    if (q) coeffs.push({ k, value: Number(q.n) / Number(q.d) / Number(kf), q: q.div(new Q(kf)), status: 'exact', tex: qTeX(q.div(new Q(kf))) });
    else {
      const t = texOf(at);
      coeffs.push(t.length <= TEX_MAX
        ? { k, value: v / Number(kf), status: 'symbolic', tex: k < 2 ? t : `\\frac{${t}}{${k}!}` }
        : { k, value: v / Number(kf), status: 'approx', tex: fmtG(v / Number(kf)) });
    }
    prev = d;
  }
  const order = coeffs.length - 1;
  const T = (x) => { let s = 0; for (let i = coeffs.length - 1; i >= 0; i--) s = s * (x - a) + coeffs[i].value; return s; };
  return { coeffs, order, stop, center: C, T, f, tex: polyTeX(coeffs, C), exact: coeffs.every(c => c.status === 'exact') };
}
const fmtG = (v) => { const s = Number(v).toPrecision(8); return s.includes('e') ? s.replace(/e\+?(-?\d+)/, '\\times 10^{$1}') : String(+s); };
function polyTeX(coeffs, C) {
  const zero = C.q && C.q.isZero();
  const base = zero ? 'x' : `(x ${C.q && C.q.sign() < 0 ? '+' : '-'} ${C.q ? qTeX(C.q.abs()) : C.tex})`;
  const terms = [];
  for (const c of coeffs) {
    if (c.status === 'exact' && c.q.isZero()) continue;
    const pw = c.k === 0 ? '' : c.k === 1 ? base : `${base}^{${c.k}}`;
    if (c.status === 'exact') {
      const s = c.q.sign(), m = c.q.abs();
      const coef = c.k && m.eq(Q1) ? '' : qTeX(m);
      terms.push({ s, body: `${coef}${coef && pw ? ' ' : ''}${pw}` || '1' });
    } else terms.push({ s: 1, body: `\\left(${c.tex}\\right)${pw ? ' ' + pw : ''}` });
  }
  if (!terms.length) return '0';
  return terms.map((t, i) => (i === 0 ? (t.s < 0 ? '-' : '') : t.s < 0 ? ' - ' : ' + ') + t.body).join('');
}

// 級数の部分和：項 a_k（k の式。x を含めば関数の級数）
//   numeric（x を含まない）：S_{k0}…S_n を返す。exact（すべて有理数の和）か approx（浮動小数点の和、丸めの目安つき）
//   function（x を含む）：S_N(x) を評価する関数 partial(N) を返す（グラフに重ねるための「図」）
export function partialSums(termSrc, k0, n) {
  const c = checkInput(termSrc);
  if (c) return { error: c };
  let ast;
  try { ast = parse(termSrc); } catch (e) { return { error: `項の式を読めません：${e.message}` }; }
  const vs = [...freeVars(ast)];
  const bad = vs.filter(v => v !== 'k' && v !== 'x');
  if (bad.length) return { error: `k・x 以外の文字（${bad.join('・')}）は使えません` };
  if (!Number.isInteger(k0) || !Number.isInteger(n) || k0 < 0 || n < k0) return { error: '項の番号は 0 以上の整数で、始め ≤ 終わり' };
  if (n - k0 + 1 > SUM_MAX) return { error: `項の数は ${SUM_MAX} までにしてください` };
  const g = strictCompile(ast);
  const term = (k, x) => { const v = g({ k, x }); return typeof v === 'number' ? v : NaN; };
  if (vs.includes('x')) {
    return { kind: 'function', k0, n, term, partial: (N) => (x) => { let s = 0; for (let k = k0; k <= N; k++) { const t = term(k, x); if (!Number.isFinite(t)) return NaN; s += t; } return s; } };
  }
  const sums = [];
  let sq = Q0, exact = true, s = 0, comp = 0, absSum = 0, undef = null;
  for (let k = k0; k <= n; k++) {
    const t = term(k, 0);
    if (!Number.isFinite(t)) { undef = k; break; }
    if (exact) {
      const q = exactValue(subst(ast, 'k', intAst(k)));
      // 分母・分子の桁が大きくなりすぎたら、有理数の和をやめる（画面を止めないため）
      if (q && sq.n.toString().length + sq.d.toString().length < 4000) sq = sq.add(q); else exact = false;
    }
    const yk = t - comp, tt = s + yk; comp = (tt - s) - yk; s = tt;   // カハンの補正つきの和
    absSum += Math.abs(t);
    sums.push(exact ? { k, value: Number(sq.n) / Number(sq.d), q: sq } : { k, value: s });
  }
  if (!exact) for (const x of sums) delete x.q;
  return { kind: 'numeric', k0, n, sums, status: exact ? 'exact' : 'approx', roundErr: exact ? 0 : 4 * sums.length * Number.EPSILON * absSum, undef, term };
}
