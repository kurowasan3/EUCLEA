// 1変数関数の小さな記号計算と数値解析（ワークベンチの「微分積分」）
//   土台は js/parser.js の構文木。汎用の数式処理系ではない。できることと、できないことを分けて返す：
//     exact  ：記号の計算・有理数の計算で求めた（丸めていない）
//     approx ：数値計算（誤差の見積もりか桁を添える）
//     none   ：計算しない（理由を添える）
//   記号微分の結果は、必ず数値微分と照合してから使う（verifyDerivative）。合わなければ使わない。

import { parse, compile, toTeX, freeVars } from './parser.js';
import { Q, Q0, Q1, P, Surd, allRoots } from './rational.js';

export const FILE_VERSION = '0.34.0';

// ---------------------------------------------------------------- 構文木の組み立て
const num = (v) => (v < 0 ? { t: 'neg', a: { t: 'num', v: -v } } : { t: 'num', v });
const bin = (op, a, b) => ({ t: 'bin', op, a, b });
const call = (f, a) => ({ t: 'call', f, a });
const neg = (a) => ({ t: 'neg', a });
const isNum = (a, v) => a.t === 'num' && (v === undefined || a.v === v);
const hasVar = (ast, v) => freeVars(ast).has(v);

// 定数の部分木を有理数として読めるなら Q、読めなければ null（π・e・関数を含むもの）
export function constQ(ast, params = {}) {
  switch (ast.t) {
    case 'num': return Q.fromNumber(ast.v);
    case 'var': return ast.n in params && Number.isFinite(params[ast.n]) ? Q.fromNumber(params[ast.n]) : null;
    case 'neg': { const a = constQ(ast.a, params); return a && a.neg(); }
    case 'bin': {
      const a = constQ(ast.a, params), b = constQ(ast.b, params);
      if (!a || !b) return null;
      if (ast.op === '+') return a.add(b);
      if (ast.op === '-') return a.sub(b);
      if (ast.op === '*') return a.mul(b);
      if (ast.op === '/') return b.isZero() ? null : a.div(b);
      if (ast.op === '^') {
        if (!b.isInt() || Math.abs(Number(b.n)) > 64) return null;
        if (a.isZero() && b.sign() <= 0) return null;
        return a.pow(Number(b.n));
      }
      return null;
    }
    default: return null;
  }
}
function qAst(q) {
  const a = q.abs();
  const body = a.isInt() ? { t: 'num', v: Number(a.n) } : bin('/', { t: 'num', v: Number(a.n) }, { t: 'num', v: Number(a.d) });
  return q.sign() < 0 ? neg(body) : body;
}

// 積・商の定数をまとめる：(2·u)·(3·v)/(4·w) → (3/2)·u·v/w
function factors(e, out) {
  if (e.t === 'bin' && e.op === '*') { factors(e.a, out); factors(e.b, out); }
  else if (e.t === 'neg') { out.q = out.q.neg(); factors(e.a, out); }
  else { const q = constQ(e); if (q) out.q = out.q.mul(q); else out.f.push(e); }
  return out;
}
function product(a, b, den) {
  const top = factors(a, { q: Q1, f: [] });
  if (b) { const r = factors(b, { q: Q1, f: [] }); top.q = top.q.mul(r.q); top.f.push(...r.f); }
  let bot = { q: Q1, f: [] };
  if (den) bot = factors(den, bot);
  if (bot.q.isZero()) return bin('/', a, den);
  let q = top.q.div(bot.q);
  if (q.isZero()) return num(0);
  const group = (fs) => {
    const m = new Map();
    for (const x of fs) { const k = JSON.stringify(x); const g = m.get(k); if (g) g.n++; else m.set(k, { x, n: 1 }); }
    const rank = (x) => (x.t === 'var' ? 0 : x.t === 'bin' && x.op === '^' && x.a.t === 'var' ? 1 : 2);
    return [...m.values()].map(({ x, n }) => (n > 1 ? bin('^', x, num(n)) : x)).sort((u, v) => rank(u) - rank(v));
  };
  top.f = group(top.f); bot.f = group(bot.f);
  const chain = (fs) => fs.reduce((acc, x) => (acc ? { t: 'bin', op: '*', a: acc, b: x, implicit: true } : x), null);
  const sgn = q.sign() < 0; q = q.abs();
  let numer = chain(top.f), denom = chain(bot.f);
  if (!numer && !denom) return qAst(sgn ? q.neg() : q);
  if (denom) {
    // 分子の係数は分子に、分母の係数は分母に
    const nq = new Q(q.n), dq = new Q(q.d);
    if (!nq.eq(Q1)) numer = numer ? { t: 'bin', op: '*', a: qAst(nq), b: numer, implicit: true } : qAst(nq);
    if (!numer) numer = num(1);
    if (!dq.eq(Q1)) denom = { t: 'bin', op: '*', a: qAst(dq), b: denom, implicit: true };
    const r = bin('/', numer, denom);
    return sgn ? neg(r) : r;
  }
  const r = q.eq(Q1) ? numer : { t: 'bin', op: '*', a: qAst(q), b: numer, implicit: true };
  return sgn ? neg(r) : r;
}

// ---------------------------------------------------------------- 簡約（表示を読みやすくするための、意味を変えない変形だけ）
//   0·a → 0 のような「定義域を広げる」変形もする。定義域は常に元の f で判定するので、表示の上でだけ消える。
export function simplify(ast) {
  switch (ast.t) {
    case 'neg': {
      const a = simplify(ast.a);
      if (a.t === 'neg') return a.a;
      if (isNum(a, 0)) return a;
      return neg(a);
    }
    case 'call': {
      const u = simplify(ast.a);
      if ((ast.f === 'ln' || ast.f === 'log') && u.t === 'const' && u.n === 'e') return num(1);
      if (ast.f === 'exp' && isNum(u, 0)) return num(1);
      return call(ast.f, u);
    }
    case 'tuple': return { t: 'tuple', items: ast.items.map(simplify) };
    case 'bin': {
      const a = simplify(ast.a), b = simplify(ast.b);
      const qa = constQ(a), qb = constQ(b);
      if (qa && qb && !(ast.op === '/' && qb.isZero())) {
        const r = constQ(bin(ast.op, a, b));
        if (r && r.n < 10n ** 12n && r.d < 10n ** 12n && r.n > -(10n ** 12n)) return qAst(r);
      }
      switch (ast.op) {
        case '+':
          if (qa && qa.isZero()) return b;
          if (qb && qb.isZero()) return a;
          if (b.t === 'neg') return simplify(bin('-', a, b.a));
          if (qb && qb.sign() < 0) return bin('-', a, qAst(qb.neg()));
          return bin('+', a, b);
        case '-':
          if (qb && qb.isZero()) return a;
          if (qa && qa.isZero()) return simplify(neg(b));
          if (b.t === 'neg') return simplify(bin('+', a, b.a));
          if (qb && qb.sign() < 0) return bin('+', a, qAst(qb.neg()));
          return bin('-', a, b);
        case '*': return product(a, b, null);
        case '/': {
          if (qa && qa.isZero()) return num(0);
          if (qb && qb.eq(Q1)) return a;
          return product(a, null, b);
        }
        case '^':
          if (qb && qb.isZero()) return num(1);
          if (qb && qb.eq(Q1)) return a;
          if (qa && qa.eq(Q1)) return num(1);
          if (qb && a.t === 'bin' && a.op === '^') {                        // (u^p)^q → u^(pq)（整数のときだけ）
            const qp = constQ(a.b);
            if (qp && qp.isInt() && qb.isInt()) return simplify(bin('^', a.a, qAst(qp.mul(qb))));
          }
          return bin('^', a, b);
      }
      return bin(ast.op, a, b);
    }
    default: return ast;
  }
}

// TeX：先頭の「−(積)」を括弧なしの「−積」で書く（それ以外は parser の toTeX）
export function texOf(ast) {
  if (ast.t === 'neg') {
    const a = ast.a;
    if ((a.t === 'bin' && (a.op === '*' || a.op === '/' || a.op === '^')) || a.t === 'call' || a.t === 'var' || a.t === 'num' || a.t === 'const') return '-' + texOf(a);
    return toTeX(ast);
  }
  if (ast.t === 'bin' && (ast.op === '+' || ast.op === '-')) {
    const r = toTeX(ast.b);
    const wrapB = ast.b.t === 'neg' || (ast.op === '-' && ast.b.t === 'bin' && (ast.b.op === '+' || ast.b.op === '-'));
    return `${texOf(ast.a)} ${ast.op} ${wrapB ? `\\left(${r}\\right)` : r}`;
  }
  return toTeX(ast);
}

// ---------------------------------------------------------------- 記号微分
const NONSMOOTH = new Set(['floor', 'ceil', 'sign']);
export function diff(ast, v = 'x') {
  const d = (e) => diff(e, v);
  if (!hasVar(ast, v)) return num(0);
  switch (ast.t) {
    case 'var': return num(ast.n === v ? 1 : 0);
    case 'neg': return neg(d(ast.a));
    case 'tuple': throw new Error('組（点・ベクトル）は微分しません');
    case 'bin': {
      const { a, b } = ast;
      switch (ast.op) {
        case '+': return bin('+', d(a), d(b));
        case '-': return bin('-', d(a), d(b));
        case '*': return bin('+', bin('*', d(a), b), bin('*', a, d(b)));
        case '/':
          if (!hasVar(b, v)) return bin('/', d(a), b);
          return bin('/', bin('-', bin('*', d(a), b), bin('*', a, d(b))), bin('^', b, num(2)));
        case '^':
          if (!hasVar(b, v)) return bin('*', bin('*', b, bin('^', a, bin('-', b, num(1)))), d(a));
          if (!hasVar(a, v)) return bin('*', bin('*', ast, call('ln', a)), d(b));
          // a^b = e^{b ln a}（a > 0 の範囲）
          return bin('*', ast, bin('+', bin('*', d(b), call('ln', a)), bin('/', bin('*', b, d(a)), a)));
      }
      break;
    }
    case 'call': {
      const u = ast.a, du = d(u);
      const ch = (g) => bin('*', g, du);
      switch (ast.f) {
        case 'sin': return ch(call('cos', u));
        case 'cos': return ch(neg(call('sin', u)));
        case 'tan': return bin('/', du, bin('^', call('cos', u), num(2)));
        case 'exp': return ch(call('exp', u));
        case 'ln': case 'log': return bin('/', du, u);
        case 'sqrt': return bin('/', du, bin('*', num(2), call('sqrt', u)));
        case 'abs': return bin('/', bin('*', u, du), call('abs', u));   // u = 0 では定まらない（微分できない点）
        case 'asin': case 'arcsin': return bin('/', du, call('sqrt', bin('-', num(1), bin('^', u, num(2)))));
        case 'acos': case 'arccos': return neg(bin('/', du, call('sqrt', bin('-', num(1), bin('^', u, num(2))))));
        case 'atan': case 'arctan': return bin('/', du, bin('+', num(1), bin('^', u, num(2))));
        case 'sinh': return ch(call('cosh', u));
        case 'cosh': return ch(call('sinh', u));
        case 'tanh': return bin('/', du, bin('^', call('cosh', u), num(2)));
        default:
          if (NONSMOOTH.has(ast.f)) return num(0);   // 跳びの点を除いて 0。跳びの点は数値の検査で見つける
      }
      throw new Error(`${ast.f} の導関数は扱いません`);
    }
  }
  throw new Error('この式は微分できません');
}

// ---------------------------------------------------------------- 多項式として読む（係数は有理数。文字は今の値を代入）
export function toPoly(ast, v = 'x', params = {}) {
  const rec = (e) => {
    switch (e.t) {
      case 'num': return P.norm([Q.fromNumber(e.v)]);
      case 'const': return null;
      case 'var':
        if (e.n === v) return [Q0, Q1];
        if (e.n in params && Number.isFinite(params[e.n])) return P.norm([Q.fromNumber(params[e.n])]);
        return null;
      case 'neg': { const a = rec(e.a); return a && a.map(c => c.neg()); }
      case 'bin': {
        if (e.op === '^') {
          const base = rec(e.a), k = constQ(e.b, params);
          if (!base || !k || !k.isInt() || k.sign() < 0 || k.n > 60n) return null;
          let r = [Q1]; for (let i = 0n; i < k.n; i++) r = P.mul(r, base);
          return r;
        }
        const a = rec(e.a), b = rec(e.b);
        if (!a || !b) return null;
        if (e.op === '+') return P.add(a, b);
        if (e.op === '-') return P.sub(a, b);
        if (e.op === '*') return P.mul(a, b);
        if (e.op === '/') { if (P.deg(b) !== 0) return null; return P.scale(a, b[0].inv()); }
        return null;
      }
      default: return null;
    }
  };
  try { return rec(ast); } catch { return null; }
}

// ---------------------------------------------------------------- 数値の道具
export function fnOf(ast, v = 'x') {
  const f = compile(ast);
  return (x, params = {}) => { const s = { ...params, [v]: x }; const y = f(s); return typeof y === 'number' ? y : NaN; };
}

// 数値微分（リチャードソン補外つき中心差分）。f が x の近くで定まらないときは NaN
export function numDeriv(f, x) {
  const h = 1e-3 * Math.max(1, Math.abs(x));
  const D = (h) => (f(x + h) - f(x - h)) / (2 * h);
  const d1 = D(h), d2 = D(h / 2), d3 = D(h / 4);
  const r1 = (4 * d2 - d1) / 3, r2 = (4 * d3 - d2) / 3;
  const r = (16 * r2 - r1) / 15;
  return { value: r, spread: Math.abs(r2 - r1) };
}

// 記号の導関数 df が f の導関数として正しいかを、区間の中の点で数値微分と照合する
export function verifyDerivative(f, df, lo = -3, hi = 3, n = 40) {
  let checked = 0, maxErr = 0, bad = null;
  for (let i = 0; i < n; i++) {
    const x = lo + (hi - lo) * ((i + 0.5) / n + 0.37 / n * Math.sin(i * 12.9898));
    const y = f(x), dy = df(x);
    if (!Number.isFinite(y) || !Number.isFinite(dy)) continue;
    const { value, spread } = numDeriv(f, x);
    if (!Number.isFinite(value) || spread > 1e-4 * (1 + Math.abs(value))) continue;   // 近くに滑らかでない点がある
    const err = Math.abs(value - dy) / (1 + Math.abs(dy));
    checked++;
    if (err > maxErr) maxErr = err;
    if (err > 1e-6 && !bad) bad = x;
  }
  return { ok: checked > 0 && !bad, checked, maxErr, bad };
}

// ---------------------------------------------------------------- 定義域・不連続点の数値の調べ
// [lo, hi] を n 等分した点と、その間を2分して、値の定まらない範囲・極（発散）・跳びを探す。数値の調べなので「候補」。
export function scanDomain(f, lo, hi, n = 600) {
  const xs = Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n);
  const ys = xs.map(x => f(x));
  const undefinedRanges = [], breaks = [];
  // 値の定まらない範囲（NaN・±∞）
  let start = null;
  for (let i = 0; i <= n; i++) {
    const bad = !Number.isFinite(ys[i]);
    if (bad && start === null) start = i;
    if ((!bad || i === n) && start !== null) {
      const end = bad ? n : i - 1;
      const l = start > 0 ? edge(f, xs[start - 1], xs[start]) : xs[start];
      const r = end < n ? edge(f, xs[end + 1], xs[end]) : xs[end];
      if (start === end && start > 0 && end < n) breaks.push({ x: xs[start], kind: 'point' });
      else undefinedRanges.push([l, r]);
      start = null;
    }
  }
  // 極・跳び
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(ys[i]) || !Number.isFinite(ys[i + 1])) continue;
    const r = jumpAt(f, xs[i], xs[i + 1], ys[i], ys[i + 1]);
    if (r) breaks.push(r);
  }
  return { undefinedRanges, breaks: dedupe(breaks, (hi - lo) / n) };
}
// 定まる点 a と定まらない点 b の境目
function edge(f, a, b) {
  for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (Number.isFinite(f(m))) a = m; else b = m; }
  return a;
}
function jumpAt(f, a, b, fa, fb) {
  const d0 = Math.abs(fb - fa);
  if (d0 === 0) return null;
  for (let k = 0; k < 64; k++) {
    const m = (a + b) / 2;
    if (m <= a || m >= b) break;
    const fm = f(m);
    if (!Number.isFinite(fm)) return { x: m, kind: 'point' };
    if (Math.abs(fm - fa) >= Math.abs(fb - fm)) { b = m; fb = fm; } else { a = m; fa = fm; }
  }
  const d = Math.abs(fb - fa), scale = 1 + Math.max(Math.abs(fa), Math.abs(fb));
  if (d < 1e-6 * scale || d < 1e-3 * d0) return null;
  const x = (a + b) / 2;
  const big = Math.max(Math.abs(fa), Math.abs(fb));
  return { x, kind: big > 1e7 ? 'pole' : 'jump', left: fa, right: fb };
}
function dedupe(list, tol) {
  const out = [];
  for (const p of list.sort((u, v) => u.x - v.x)) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < tol) { if (p.kind === 'pole') q.kind = 'pole'; continue; }
    out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- 数値積分（適応ガウス＝クロンロッド 7-15）
const XK = [0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926,
  0.741531185599394439863864773280788, 0.586087235467691130294144845693013, 0.405845151377397166906606412076961,
  0.207784955007898467600689403773245, 0];
const WK = [0.022935322010529224963732008058970, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518,
  0.140653259715525918745189590510238, 0.169004726639267902826583426598550, 0.190350578064785409913256402421014,
  0.204432940075298892414161999234649, 0.209482141084727828012999174891714];
const WG = [0.129484966168869693270611432679082, 0.279705391489276667901467771423780, 0.381830050505118944950369775488975,
  0.417959183673469387755102040816327];
function gk15(f, a, b) {
  const c = (a + b) / 2, h = (b - a) / 2;
  const fc = f(c);
  let K = WK[7] * fc, G = WG[3] * fc, ok = Number.isFinite(fc);
  for (let j = 0; j < 7; j++) {
    const dx = h * XK[j], f1 = f(c - dx), f2 = f(c + dx);
    if (!Number.isFinite(f1) || !Number.isFinite(f2)) ok = false;
    K += WK[j] * (f1 + f2);
    if (j % 2 === 1) G += WG[(j - 1) / 2] * (f1 + f2);
  }
  return { a, b, K: K * h, err: Math.abs((K - G) * h), ok };
}
// 戻り値：{ value, err, ok, reason }。err は |K15 − G7| の和（保守的な見積もり）
export function integrate(f, a, b, { tol = 1e-11, maxIntervals = 4000 } = {}) {
  if (a === b) return { value: 0, err: 0, ok: true };
  if (a > b) { const r = integrate(f, b, a, { tol, maxIntervals }); return { ...r, value: -r.value }; }
  let parts = [gk15(f, a, b)];
  for (let it = 0; it < maxIntervals; it++) {
    if (parts.some(p => !p.ok)) return { ok: false, reason: 'nonfinite' };
    const err = parts.reduce((s, p) => s + p.err, 0);
    const val = parts.reduce((s, p) => s + p.K, 0);
    if (err <= Math.max(tol, tol * Math.abs(val))) return { value: val, err, ok: true };
    parts.sort((p, q) => q.err - p.err);
    const w = parts.shift(), m = (w.a + w.b) / 2;
    if (!(m > w.a && m < w.b)) { parts.push(w); break; }
    parts.push(gk15(f, w.a, m), gk15(f, m, w.b));
  }
  if (parts.some(p => !p.ok)) return { ok: false, reason: 'nonfinite' };
  const err = parts.reduce((s, p) => s + p.err, 0), val = parts.reduce((s, p) => s + p.K, 0);
  return { value: val, err, ok: true, loose: true };
}

// ---------------------------------------------------------------- 実根の数値（符号の変化と2分法）
function bisect(g, a, b, ga, gb) {
  for (let k = 0; k < 200; k++) {
    const m = (a + b) / 2;
    if (m <= a || m >= b) break;
    const gm = g(m);
    if (gm === 0) return m;
    if ((gm < 0) === (ga < 0)) { a = m; ga = gm; } else { b = m; gb = gm; }
  }
  return (a + b) / 2;
}
// g の零点（符号の変わるもの・接するもの）を [lo, hi] で探す。跳び・極の位置 skip の前後は符号が変わっても零点としない
export function realZeros(g, lo, hi, { n = 1200, skip = [] } = {}) {
  const xs = Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n);
  const ys = xs.map(g);
  const out = [];
  const near = (x) => skip.some(s => Math.abs(s - x) < (hi - lo) / n * 1.01);
  for (let i = 0; i < n; i++) {
    const a = ys[i], b = ys[i + 1];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (a === 0) { if (i > 0 && ys[i - 1] !== 0 && b !== 0) out.push({ x: xs[i], cross: (ys[i - 1] < 0) !== (b < 0) }); continue; }
    if ((a < 0) !== (b < 0) && b !== 0) {
      const x = bisect(g, xs[i], xs[i + 1], a, b);
      if (skip.some(s => s > xs[i] - 1e-12 && s < xs[i + 1] + 1e-12)) continue;
      if (Math.abs(g(x)) < 1e-6 * (1 + Math.abs(a) + Math.abs(b))) out.push({ x, cross: true });
    }
  }
  // 接する零点（符号が変わらない）：|g| の極小で値がほぼ 0
  for (let i = 1; i < n; i++) {
    const a = Math.abs(ys[i - 1]), b = Math.abs(ys[i]), c = Math.abs(ys[i + 1]);
    if (!(b <= a && b <= c) || !Number.isFinite(a + b + c) || near(xs[i]) || ys[i] === 0) continue;
    let L = xs[i - 1], R = xs[i + 1];
    for (let k = 0; k < 100; k++) {
      const m1 = L + (R - L) * 0.382, m2 = L + (R - L) * 0.618;
      if (Math.abs(g(m1)) < Math.abs(g(m2))) R = m2; else L = m1;
    }
    const x = (L + R) / 2;
    const scale = 1 + Math.max(...ys.slice(Math.max(0, i - 20), i + 21).filter(Number.isFinite).map(Math.abs));
    if (Math.abs(g(x)) < 1e-10 * scale) out.push({ x, cross: false });
  }
  out.sort((p, q) => p.x - q.x);
  const tol = (hi - lo) / n;
  return out.filter((p, i) => !i || Math.abs(p.x - out[i - 1].x) > tol);
}

// ---------------------------------------------------------------- 不定積分（表で求め、微分して確かめる）
// 多項式・c·sin(ax+b)・c·cos(ax+b)・c·e^(ax+b)・c·exp(ax+b)・c/(ax+b)・sinh・cosh の和だけ。他は null。
export function antiderivative(ast, v = 'x', params = {}) {
  const poly = toPoly(ast, v, params);
  if (poly) return { ast: polyAst(P.integ(poly), v), poly: P.integ(poly), how: 'poly' };
  const terms = [];
  const split = (e, s) => {
    if (e.t === 'bin' && (e.op === '+' || e.op === '-')) { split(e.a, s); split(e.b, e.op === '-' ? -s : s); }
    else if (e.t === 'neg') split(e.a, -s);
    else terms.push({ e, s });
  };
  split(ast, 1);
  const out = [];
  for (const { e, s } of terms) {
    const r = integTerm(e, v, params);
    if (!r) return null;
    out.push(s < 0 ? neg(r) : r);
  }
  const F = simplify(out.reduce((acc, t) => (acc ? bin('+', acc, t) : t), null));
  return { ast: F, how: 'table' };
}
function integTerm(e, v, params) {
  const p = toPoly(e, v, params);
  if (p) return polyAst(P.integ(p), v);
  // 定数倍を外す：c·g、g·c、g/c
  if (e.t === 'bin' && e.op === '*') {
    const ca = constQ(e.a, params), cb = constQ(e.b, params);
    if (ca) { const r = integTerm(e.b, v, params); return r && bin('*', qAst(ca), r); }
    if (cb) { const r = integTerm(e.a, v, params); return r && bin('*', qAst(cb), r); }
    return null;
  }
  if (e.t === 'bin' && e.op === '/') {
    const cb = constQ(e.b, params);
    if (cb && !cb.isZero()) { const r = integTerm(e.a, v, params); return r && bin('/', r, qAst(cb)); }
    const ca = constQ(e.a, params), lin = linear(e.b, v, params);
    if (ca && lin) return bin('*', qAst(ca.div(lin.a)), call('ln', call('abs', e.b)));   // c/(ax+b) → (c/a) ln|ax+b|
    return null;
  }
  // g(ax+b)
  let f = null, u = null;
  if (e.t === 'call') { f = e.f; u = e.a; }
  else if (e.t === 'bin' && e.op === '^' && e.a.t === 'const' && e.a.n === 'e') { f = 'exp'; u = e.b; }
  if (!f) return null;
  const lin = linear(u, v, params);
  if (!lin) return null;
  const k = qAst(lin.a.inv());
  const G = { sin: neg(call('cos', u)), cos: call('sin', u), exp: call('exp', u), sinh: call('cosh', u), cosh: call('sinh', u) }[f];
  return G ? bin('*', k, G) : null;
}
function linear(u, v, params) {
  const p = toPoly(u, v, params);
  if (!p || P.deg(p) !== 1) return null;
  return { a: p[1], b: p[0] || Q0 };
}
function polyAst(p, v) {
  p = P.norm(p);
  if (!p.length) return num(0);
  return simplify(parse(P.toPlain(p, v)));
}

// ---------------------------------------------------------------- まとめ：f(x) を調べる
// opts：{ v, params, range:[lo,hi]（表示範囲＝数値の調べの範囲）, interval:[a,b]（定積分。null 可）, at:x0（接線。null 可） }
export function analyzeFunction(src, opts = {}) {
  const v = opts.v || 'x', params = opts.params || {};
  const [lo, hi] = opts.range || [-6, 6];
  const out = { src, v, notes: [] };
  let ast;
  try { ast = parse(src); } catch (e) { return { ...out, error: e.message }; }
  if (ast.t === 'tuple') return { ...out, error: '1つの式 f(x) を入れてください（組は扱いません）' };
  const fv = [...freeVars(ast)];
  const unknown = fv.filter(n => n !== v && !(n in params));
  if (unknown.length) return { ...out, error: `文字 ${unknown.join('・')} の値が決まっていません`, unknown };
  out.ast = ast;
  out.tex = texOf(ast);
  const f0 = fnOf(ast, v), f = (x) => f0(x, params);
  out.f = f;

  // 多項式なら厳密に
  const poly = toPoly(ast, v, params);
  out.poly = poly;
  out.usesParams = fv.some(n => n !== v);

  // 導関数
  let d1, d2;
  try { d1 = simplify(diff(ast, v)); d2 = simplify(diff(d1, v)); }
  catch (e) { out.deriv = { status: 'none', reason: e.message }; }
  if (d1) {
    const df = ((g) => (x) => g(x, params))(fnOf(d1, v));
    const ddf = ((g) => (x) => g(x, params))(fnOf(d2, v));
    const chk = verifyDerivative(f, df, lo, hi);
    const chk2 = verifyDerivative(df, ddf, lo, hi);
    if (!chk.ok && chk.checked > 0) out.deriv = { status: 'none', reason: `記号の導関数が数値微分と合いませんでした（x≈${fmt(chk.bad)}）。表示しません` };
    else {
      const p1 = poly && P.deriv(poly), p2 = p1 && P.deriv(p1);
      out.deriv = { status: 'exact', ast: d1, tex: p1 ? P.toTeX(p1, v) : texOf(d1), df, check: chk };
      out.deriv2 = chk2.ok || chk2.checked === 0 ? { status: 'exact', ast: d2, tex: p2 ? P.toTeX(p2, v) : texOf(d2), df: ddf, check: chk2 } : { status: 'none', reason: '第2次導関数が数値微分と合いませんでした' };
      if (chk.checked === 0) out.notes.push('表示範囲に、導関数を数値で照合できる点がありませんでした');
    }
  }

  // 定義域・不連続（数値の調べ。多項式は全体で連続なので調べない）
  out.domain = poly ? { exact: true, undefinedRanges: [], breaks: [] } : { exact: false, ...scanDomain(f, lo, hi) };

  // 臨界点・増減表
  out.table = increaseTable(out, lo, hi);

  // 不定積分
  const F = antiderivative(ast, v, params);
  if (F) {
    const Ff = ((g) => (x) => g(x, params))(fnOf(F.ast, v));
    // 確かめる：F' = f
    const chk = verifyDerivative(Ff, f, lo, hi);
    if (chk.ok || (F.how === 'poly')) out.antideriv = { status: 'exact', ast: F.ast, tex: F.poly ? P.toTeX(F.poly, v) : texOf(F.ast), F: Ff, poly: F.poly, how: F.how };
    else out.antideriv = { status: 'none', reason: '求めた原始関数を微分しても f に戻らなかったため、表示しません' };
    if (F.how === 'table' && /ln/.test(out.antideriv.tex || '')) out.notes.push('ln|ax+b| の原始関数は、ax+b=0 をまたがない区間ごとに成り立ちます（積分定数は区間ごとに別）');
  } else out.antideriv = { status: 'none', reason: '原始関数を記号で求めるのは、多項式と sin・cos・e^(ax+b)・1/(ax+b)・sinh・cosh の和だけです' };

  // 定積分
  if (opts.interval) out.integral = definiteIntegral(out, opts.interval[0], opts.interval[1]);

  // 接線
  if (opts.at != null && Number.isFinite(opts.at)) out.tangent = tangentAt(out, opts.at);
  return out;
}

export function fmt(x, digits = 6) {
  if (!Number.isFinite(x)) return String(x);
  if (Math.abs(x) < 1e-12) return '0';
  const s = Math.abs(x) >= 1e6 || Math.abs(x) < 1e-4 ? x.toExponential(digits - 1) : String(+x.toPrecision(digits));
  return s.replace(/e\+?/, '×10^');
}
const surdNum = (s) => { const v = s.toNumber(); return typeof v === 'number' ? v : NaN; };

// 増減表：多項式は実数全体で厳密に（根が厳密に書けないときは近似）、それ以外は表示範囲で数値に
function increaseTable(A, lo, hi) {
  const { f, poly, v } = A;
  if (!A.deriv || A.deriv.status !== 'exact') return { status: 'none', reason: '導関数が求まらないため作りません' };
  const df = A.deriv.df;
  if (!poly && isNum(A.deriv.ast, 0)) return { status: 'none', reason: '導関数が（跳びの点を除いて）恒等的に 0 なので、増減表は作りません（区間ごとに定数）' };
  let points = [];   // { x, exactTeX|null, kind: 'crit'|'corner'|'break'|'edge', valueTeX, value }
  let scope;
  if (poly) {
    scope = 'all';
    const p1 = P.deriv(poly);
    if (P.deg(p1) < 1) return { status: 'exact', scope, rows: [], constant: P.deg(p1) < 0, note: P.deg(p1) < 0 ? '定数関数' : '1次関数：単調' };
    for (const r of allRoots(p1)) {
      if (r.approx.im !== 0) continue;
      const pt = { x: r.approx.re, kind: 'crit', mult: r.mult };
      if (r.exact) {
        pt.xTeX = r.exact.toTeX();
        const val = evalPolySurd(poly, r.exact);
        pt.valueTeX = val.toTeX(); pt.value = surdNum(val); pt.exact = true;
      } else { pt.xTeX = `${fmt(r.approx.re)}\\ (\\text{近似})`; pt.value = P.evalNum(poly, r.approx.re); pt.valueTeX = fmt(pt.value); pt.exact = false; }
      points.push(pt);
    }
  } else {
    scope = 'range';
    const skip = A.domain.breaks.map(b => b.x);
    const dsc = scanDomain(df, lo, hi);
    for (const z of realZeros(df, lo, hi, { skip: [...skip, ...dsc.breaks.map(b => b.x)] })) points.push({ x: z.x, kind: 'crit', exact: false });
    // f が定まり連続なのに f' が跳ぶ・発散する点 → 微分できない点
    for (const b of dsc.breaks) {
      if (skip.some(s => Math.abs(s - b.x) < (hi - lo) / 300)) continue;
      if (!Number.isFinite(f(b.x))) continue;
      points.push({ x: b.x, kind: 'corner', exact: false });
    }
    for (const b of A.domain.breaks) points.push({ x: b.x, kind: 'break', sub: b.kind, exact: false });
    for (const [l, r] of A.domain.undefinedRanges) { if (l > lo) points.push({ x: l, kind: 'edge', exact: false }); if (r < hi) points.push({ x: r, kind: 'edge', exact: false }); }
    points = points.filter(p => p.x > lo && p.x < hi);
    for (const p of points) {
      // 端の点・跳び・極では値は片側の極限で、表には出さない
      if (p.kind === 'break' || p.kind === 'edge') { p.valueTeX = '—'; continue; }
      const y = f(p.x);
      p.value = y; p.xTeX = `${fmt(p.x)}`; p.valueTeX = Number.isFinite(y) ? fmt(y) : '—';
    }
    for (const p of points) if (!p.xTeX) p.xTeX = fmt(p.x);
  }
  points.sort((a, b) => a.x - b.x);
  points = points.filter((p, i) => !i || Math.abs(p.x - points[i - 1].x) > 1e-9 * (1 + Math.abs(p.x)));
  // 各区間の f' の符号（区間の中央で評価）
  const edges = scope === 'all' ? [-Infinity, ...points.map(p => p.x), Infinity] : [lo, ...points.map(p => p.x), hi];
  const signs = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    let a = edges[i], b = edges[i + 1];
    if (!Number.isFinite(a)) a = Number.isFinite(b) ? b - 1 - Math.abs(b) : -1;
    if (!Number.isFinite(b)) b = a + 1 + Math.abs(a);
    let m = (a + b) / 2, s = df(m);
    if (!Number.isFinite(s) || !Number.isFinite(f(m))) {
      // 中央が定義域の外：区間全体が外かを確かめる
      const xs = [0.25, 0.75].map(t => a + (b - a) * t).filter(x => Number.isFinite(f(x)) && Number.isFinite(df(x)));
      if (!xs.length) { signs.push(null); continue; }
      s = df(xs[0]);
    }
    signs.push(Math.abs(s) < 1e-13 ? 0 : Math.sign(s));
  }
  for (let i = 0; i < points.length; i++) {
    const L = signs[i], R = signs[i + 1], p = points[i];
    if (p.kind === 'break' || p.kind === 'edge') { p.ext = null; continue; }
    if (L === null || R === null) { p.ext = null; continue; }
    p.ext = L > 0 && R < 0 ? 'max' : L < 0 && R > 0 ? 'min' : null;
  }
  return { status: poly && points.every(p => p.exact) ? 'exact' : 'approx', scope, range: [lo, hi], points, signs };
}

// 多項式の値を a+b√r で厳密に
function evalPolySurd(poly, s) {
  let r = new Surd(Q0, Q0, s.r);
  for (let i = poly.length - 1; i >= 0; i--) r = r.mul(s).add(new Surd(poly[i], Q0, s.r));
  return r;
}

export function definiteIntegral(A, a, b) {
  const { f, poly } = A;
  if (!(Number.isFinite(a) && Number.isFinite(b))) return { status: 'none', reason: '区間の端は有限の数にしてください（広義積分は扱いません）' };
  if (poly) {
    // 多項式：区間の端が有限小数（入力どおり）なら厳密
    const qa = Q.fromNumber(a), qb = Q.fromNumber(b), F = P.integ(poly);
    const val = P.eval(F, qb).sub(P.eval(F, qa));
    return { status: 'exact', a, b, valueTeX: val.toTeX(), value: val.toNumber(), cond: '多項式は連続なので、どの有限区間でも積分できる' };
  }
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (!Number.isFinite(f(a)) || !Number.isFinite(f(b))) {
    return { status: 'none', reason: `区間の端（x=${fmt(Number.isFinite(f(a)) ? b : a)}）で f の値が定まりません。広義積分は扱いません` };
  }
  const sc = scanDomain(f, lo, hi, 2000);
  if (sc.undefinedRanges.length) return { status: 'none', reason: `区間の中に f の値が定まらない範囲（x≈${fmt(sc.undefinedRanges[0][0])}〜${fmt(sc.undefinedRanges[0][1])}）があるため計算しません` };
  const poles = sc.breaks.filter(p => p.kind === 'pole' || p.kind === 'point');
  if (poles.length) return { status: 'none', reason: `区間の中の x≈${fmt(poles[0].x)} で f が発散するか定まらないため計算しません（広義積分は扱いません）` };
  const jumps = sc.breaks.filter(p => p.kind === 'jump').map(p => p.x);
  const cuts = [lo, ...jumps, hi];
  let value = 0, err = 0, loose = false;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const r = integrate(f, cuts[i], cuts[i + 1]);
    if (!r.ok) return { status: 'none', reason: '数値積分の途中で値が定まらない点に当たったため、計算をやめました' };
    value += r.value; err += r.err; loose = loose || !!r.loose;
  }
  if (a > b) value = -value;
  const res = { status: 'approx', a, b, value, err, loose, method: '適応ガウス＝クロンロッド法（7-15 点）' };
  res.cond = jumps.length ? `区間の中の跳び（x≈${jumps.map(x => fmt(x)).join('、')}）で区間を分けて計算（有界で不連続点が有限個なら積分できる）` : '区間で f は有界で、数値の調べでは不連続点が見つからなかった';
  // 原始関数があれば照合して示す
  if (A.antideriv && A.antideriv.status === 'exact' && !A.antideriv.poly && !jumps.length) {
    const Fb = A.antideriv.F(b), Fa = A.antideriv.F(a);
    if (Number.isFinite(Fb - Fa)) res.byAntideriv = Fb - Fa;
  }
  return res;
}

export function tangentAt(A, x0) {
  const { f } = A;
  const y0 = f(x0);
  if (!Number.isFinite(y0)) return { status: 'none', x0, reason: `x=${fmt(x0)} は定義域の外です` };
  if (!A.deriv || A.deriv.status !== 'exact') return { status: 'none', x0, y0, reason: '導関数が求まっていません' };
  const m = A.deriv.df(x0);
  // 片側の差分商が合うか（角・縦の接線）
  const h = 1e-6 * Math.max(1, Math.abs(x0));
  const left = (y0 - f(x0 - h)) / h, right = (f(x0 + h) - y0) / h;
  if (!Number.isFinite(m) || !Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left - right) > 1e-3 * (1 + Math.abs(left) + Math.abs(right))) {
    return { status: 'none', x0, y0, left, right, reason: `x=${fmt(x0)} で微分できません（左右の差分商 ${fmt(left, 4)}・${fmt(right, 4)}）` };
  }
  let exact = null;
  if (A.poly) {
    // 点が有限小数なら、傾きと値を厳密に
    const q = Q.fromNumber(x0);
    const qy = P.eval(A.poly, q), qm = P.eval(P.deriv(A.poly), q);
    exact = { x0: q, y0: qy, m: qm };
  }
  return { status: exact ? 'exact' : 'approx', x0, y0, m, exact };
}
