// 1変数関数の小さな記号計算と数値解析（ワークベンチの「微分積分」）
//   土台は js/parser.js の構文木。汎用の数式処理系ではない。できることと、できないことを分けて返す：
//     exact  ：記号の計算・有理数の計算で求めた（丸めていない）
//     approx ：数値計算（誤差の見積もりか桁を添える）
//     none   ：計算しない（理由を添える）
//   記号微分の結果は、必ず数値微分と照合してから使う（verifyDerivative）。合わなければ使わない。
//   ただし照合は誤りを見つけるための検査で、正しさの証明ではない（導関数が「厳密」なのは、微分の規則を構文木に当てた結果だから）。
//
// 「厳密」と表示する条件（2026-12-17 の監査で明文化。docs/design/EUCLEA_LEARNING_ENVIRONMENT_DESIGN.md §5-2）
//   1. 値・式が、有理数の演算（js/rational.js、BigInt）か記号の規則だけで得られている
//   2. 入力の数が、入力どおりの有理数として扱える（文字列で受け取った有限小数・分数。π・√2・倍精度の小数は除く）
//   3. 判定（増減の符号・大小）も有理数の計算で行っている
//   分数・根号で書けることは、厳密である理由にならない。
//
// 数値の評価は strictFn（途中で ±∞・NaN になったら NaN）。1/(1/x) の x=0 を 0 としない。
// 0^0 は 1 とする（多項式・べき級数の慣習。x^0 を定数 1 とする扱いと合わせる）。負の指数の 0^(−k) は定めない。

import { parse, toTeX, freeVars, FN } from './parser.js';
import { Q, Q0, Q1, P, Surd, allRoots } from './rational.js';
import { integralEnclosure, evalInterval, add as iAdd, sub as iSub, mul as iMul, div as iDiv } from './interval.js';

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
    case 'num': return ast.raw ? Q.parse(ast.raw) : Q.fromNumber(ast.v);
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
        if (a.isZero() && b.sign() < 0) return null;
        // 桁が大きくなりすぎるものは扱わない（((2^64)^64)^64 など。ブラウザを止めないため）
        const bits = Math.max(a.n.toString(16).length, a.d.toString(16).length) * 4 * Math.abs(Number(b.n));
        if (bits > 65536) return null;
        return a.pow(Number(b.n));
      }
      return null;
    }
    default: return null;
  }
}
function qAst(q) {
  const a = q.abs();
  const nn = (b) => ({ t: 'num', v: Number(b), raw: String(b) });
  const body = a.isInt() ? nn(a.n) : bin('/', nn(a.n), nn(a.d));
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
            // 正の整数どうしだけ（(x⁻¹)⁻¹ → x のように定義域が広がる変形はしない）
            if (qp && qp.isInt() && qb.isInt() && qp.sign() > 0 && qb.sign() > 0) return simplify(bin('^', a.a, qAst(qp.mul(qb))));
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

// 厳密に扱う多項式の次数の上限（これより高い次数は、根・増減表を厳密に求める計算が重くなるので数値の扱いに回す）
export const POLY_MAX_DEG = 40;

// ---------------------------------------------------------------- 多項式として読む（係数は有理数。文字は今の値を代入）
export function toPoly(ast, v = 'x', params = {}) {
  const rec = (e) => {
    switch (e.t) {
      case 'num': return P.norm([e.raw ? Q.parse(e.raw) : Q.fromNumber(e.v)]);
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
          if (P.deg(base) * Number(k.n) > POLY_MAX_DEG) return null;
          let r = [Q1]; for (let i = 0n; i < k.n; i++) r = P.mul(r, base);
          return r;
        }
        const a = rec(e.a), b = rec(e.b);
        if (!a || !b) return null;
        if (e.op === '+') return P.add(a, b);
        if (e.op === '-') return P.sub(a, b);
        if (e.op === '*') return P.deg(a) + P.deg(b) > POLY_MAX_DEG ? null : P.mul(a, b);
        if (e.op === '/') { if (P.deg(b) !== 0) return null; return P.scale(a, b[0].inv()); }
        return null;
      }
      default: return null;
    }
  };
  try { return rec(ast); } catch { return null; }
}

// ---------------------------------------------------------------- 数値の道具
// 途中の値が ±∞・NaN になったら NaN にする評価（1/(1/x) の x=0、(x⁻¹)⁻¹ の x=0 を「定義されない」とする）
const FIN = (y) => (typeof y === 'number' && Number.isFinite(y) ? y : NaN);
function strictCode(ast) {
  switch (ast.t) {
    case 'num': return `(${ast.v})`;
    case 'const': return ast.n === 'pi' ? 'Math.PI' : 'Math.E';
    case 'var': return `K(s[${JSON.stringify(ast.n)}])`;
    case 'neg': return `(-${strictCode(ast.a)})`;
    case 'call': return `K(F.${ast.f}(${strictCode(ast.a)}))`;
    case 'bin':
      if (ast.op === '^') return `K(F.pow(${strictCode(ast.a)},${strictCode(ast.b)}))`;
      return `K(${strictCode(ast.a)}${ast.op}${strictCode(ast.b)})`;
  }
  throw new Error('この式は評価できません');
}
export function strictCompile(ast) {
  const fn = new Function('F', 'K', 's', `return ${strictCode(ast)};`);
  return (scope) => fn(FN, FIN, scope);
}
export function fnOf(ast, v = 'x') {
  const f = strictCompile(ast);
  return (x, params = {}) => { const s = { ...params, [v]: x }; const y = f(s); return typeof y === 'number' ? y : NaN; };
}

// 数値微分（リチャードソン補外つき中心差分）。f が x の近くで定まらないときは NaN
//   noise：f の値の丸め誤差が差分商に入る大きさの目安（|f| が大きいと桁落ちする。x + 10^20 など）
export function numDeriv(f, x) {
  const h = 1e-3 * Math.max(1, Math.abs(x));
  const D = (h) => (f(x + h) - f(x - h)) / (2 * h);
  const d1 = D(h), d2 = D(h / 2), d3 = D(h / 4);
  const r1 = (4 * d2 - d1) / 3, r2 = (4 * d3 - d2) / 3;
  const r = (16 * r2 - r1) / 15;
  const M = Math.max(Math.abs(f(x + h)), Math.abs(f(x - h)), Math.abs(f(x)));
  return { value: r, spread: Math.abs(r2 - r1), noise: 64 * Number.EPSILON * M / (h / 4) };
}

// 記号の導関数 df が f の導関数として正しいかを、区間の中の点で数値微分と照合する
export function verifyDerivative(f, df, lo = -3, hi = 3, n = 40) {
  let checked = 0, maxErr = 0, bad = null;
  for (let i = 0; i < n; i++) {
    const x = lo + (hi - lo) * ((i + 0.5) / n + 0.37 / n * Math.sin(i * 12.9898));
    const y = f(x), dy = df(x);
    if (!Number.isFinite(y) || !Number.isFinite(dy)) continue;
    const { value, spread, noise } = numDeriv(f, x);
    if (!Number.isFinite(value) || spread > 1e-4 * (1 + Math.abs(value)) + noise) continue;   // 近くに滑らかでない点がある
    if (noise > 1e-3 * (1 + Math.abs(dy))) continue;   // 桁落ちが大きく、この点では照合の意味がない
    const err = Math.abs(value - dy) / (1 + Math.abs(dy));
    checked++;
    if (err > maxErr) maxErr = err;
    if (Math.abs(value - dy) > 1e-6 * (1 + Math.abs(dy)) + 4 * noise && !bad) bad = x;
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
  // 極・跳び：隣どうしの差が、前後の差より目立って大きい組だけを2分して調べる（滑らかな所は調べない＝速い）
  const ds = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
  const fin = ds.filter(Number.isFinite).sort((a, b) => a - b), med = fin.length ? fin[fin.length >> 1] : 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(ys[i]) || !Number.isFinite(ys[i + 1])) continue;
    const nb = Math.max(Number.isFinite(ds[i - 1]) ? ds[i - 1] : 0, Number.isFinite(ds[i + 1]) ? ds[i + 1] : 0);
    // |f| の標本の極大の両隣も調べる：左右とも同じ向きに発散する極（1/sin²x の x=π）は、差が目立たないので
    const peak = (k) => k > 0 && k < n && Number.isFinite(ys[k - 1]) && Number.isFinite(ys[k + 1]) && Math.abs(ys[k]) >= Math.abs(ys[k - 1]) && Math.abs(ys[k]) >= Math.abs(ys[k + 1]) && Math.abs(ys[k]) > 4 * med;
    if (peak(i)) { const r = poleNear(f, xs[i - 1], xs[i + 1]); if (r) breaks.push(r); }
    if (!(ds[i] > 2 * nb || ds[i] > 50 * med)) continue;
    const r = jumpAt(f, xs[i], xs[i + 1], ys[i], ys[i + 1]);
    if (r) breaks.push(r);
  }
  return { undefinedRanges, breaks: dedupe(breaks, (hi - lo) / n) };
}
// [a, b] の中で |f| を最大にする点を三分探索で探し、近づくほど |f| が育ち続けるなら極
function poleNear(f, a, b) {
  for (let k = 0; k < 120; k++) {
    const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
    const g1 = Math.abs(f(m1)), g2 = Math.abs(f(m2));
    if (!Number.isFinite(g1)) return { x: m1, kind: 'point' };
    if (!Number.isFinite(g2)) return { x: m2, kind: 'point' };
    if (g1 < g2) a = m1; else b = m2;
    if (!(b - a > 4 * Number.EPSILON * (1 + Math.abs(a)))) break;
  }
  const c = (a + b) / 2, dl = 1e-6 * (1 + Math.abs(c));
  const r = Math.abs(f(c + dl / 1000)) / Math.abs(f(c + dl)), l = Math.abs(f(c - dl / 1000)) / Math.abs(f(c - dl));
  return r > 100 && l > 100 ? { x: c, kind: 'pole' } : null;
}
// 定まる点 a と定まらない点 b の境目
function edge(f, a, b) {
  for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (Number.isFinite(f(m))) a = m; else b = m; }
  return a;
}
function jumpAt(f, a, b, fa, fb) {
  const d0 = Math.abs(fb - fa), m0 = Math.max(Math.abs(fa), Math.abs(fb));
  if (d0 === 0) return null;
  for (let k = 0; k < 64; k++) {
    const m = (a + b) / 2;
    if (m <= a || m >= b) break;
    const fm = f(m);
    if (!Number.isFinite(fm)) return { x: m, kind: 'point' };
    if (Math.abs(fm - fa) >= Math.abs(fb - fm)) { b = m; fb = fm; } else { a = m; fa = fm; }
  }
  const d = Math.abs(fb - fa), scale = 1 + Math.max(Math.abs(fa), Math.abs(fb));
  // 左右とも同じ向きに発散する極：差は目立たないが、|f| が大きく育ち、近づくほどさらに育つ（有限の細い山は育ち続けない）
  if (scale > 1e8 * (1 + m0)) {
    const c = (a + b) / 2, dl = 1e-6 * (1 + Math.abs(c));
    const g1 = Math.abs(f(c + dl)), g2 = Math.abs(f(c + dl / 1000)), g3 = Math.abs(f(c - dl)), g4 = Math.abs(f(c - dl / 1000));
    if (g2 > 100 * g1 && g4 > 100 * g3) return { x: c, kind: 'pole', left: fa, right: fb };
  }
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
  let K = WK[7] * fc, G = WG[3] * fc, KA = WK[7] * Math.abs(fc), ok = Number.isFinite(fc);
  for (let j = 0; j < 7; j++) {
    const dx = h * XK[j], f1 = f(c - dx), f2 = f(c + dx);
    if (!Number.isFinite(f1) || !Number.isFinite(f2)) ok = false;
    K += WK[j] * (f1 + f2); KA += WK[j] * (Math.abs(f1) + Math.abs(f2));
    if (j % 2 === 1) G += WG[(j - 1) / 2] * (f1 + f2);
  }
  // 丸め誤差の目安：15 個の値の和と、区間の和（|K15−G7| は打ち切りの誤差だけで、丸めを含まない）
  return { a, b, K: K * h, err: Math.abs((K - G) * h), KA: KA * Math.abs(h), ok };
}
// 戻り値：{ value, err, ok, reason }。err は |K15 − G7| の和。
//   これは誤差の「推定値」で、保証された上界ではない（標本点の間にある細い山などは見落としうる）。
//   panels：最初に区間を何等分しておくか（細い山を見落としにくくする。definiteIntegral は 200）
export function integrate(f, a, b, { tol = 1e-11, maxIntervals = 6000, panels = 1 } = {}) {
  if (a === b) return { value: 0, err: 0, ok: true };
  if (a > b) { const r = integrate(f, b, a, { tol, maxIntervals, panels }); return { ...r, value: -r.value }; }
  let parts = [];
  for (let k = 0; k < panels; k++) parts.push(gk15(f, a + (b - a) * k / panels, k === panels - 1 ? b : a + (b - a) * (k + 1) / panels));
  for (let it = 0; it < maxIntervals; it++) {
    if (parts.some(p => !p.ok)) return { ok: false, reason: 'nonfinite' };
    const err = parts.reduce((s, p) => s + p.err, 0);
    const val = parts.reduce((s, p) => s + p.K, 0);
    if (err <= Math.max(tol, tol * Math.abs(val))) return { value: val, err: err + roundErr(parts), ok: true };
    parts.sort((p, q) => q.err - p.err);
    const w = parts.shift(), m = (w.a + w.b) / 2;
    if (!(m > w.a && m < w.b)) { parts.push(w); break; }
    parts.push(gk15(f, w.a, m), gk15(f, m, w.b));
  }
  if (parts.some(p => !p.ok)) return { ok: false, reason: 'nonfinite' };
  const err = parts.reduce((s, p) => s + p.err, 0), val = parts.reduce((s, p) => s + p.K, 0);
  return { value: val, err: err + roundErr(parts), ok: true, loose: true };
}
const roundErr = (parts) => (16 + parts.length) * Number.EPSILON * parts.reduce((s, p) => s + p.KA, 0);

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

// ---------------------------------------------------------------- 入力の上限（ブラウザを止めないため）
export const INPUT_LIMITS = { chars: 300, nodes: 400, depth: 20 };   // 括弧 20 段（Phase 2：40 段では計算に数秒かかる式があった）
// 対応していない関数名：parser は知らない文字の並びを文字の積として読む（sec x → s·e·c·x、log10(x) → ln(10)·x）。
//   黙って別の式を計算しないように、ここで止めて書き方を示す
const UNSUPPORTED = { arsinh: 'ln(x+sqrt(x^2+1))', asinh: 'ln(x+sqrt(x^2+1))', arcosh: 'ln(x+sqrt(x^2-1))', acosh: 'ln(x+sqrt(x^2-1))',
  artanh: 'ln((1+x)/(1-x))/2', atanh: 'ln((1+x)/(1-x))/2', arcsec: 'arccos(1/x)', arccsc: 'arcsin(1/x)', arccot: 'arctan(1/x)（x>0）',
  cosec: '1/sin(x)', sech: '1/cosh(x)', csch: '1/sinh(x)', coth: 'cosh(x)/sinh(x)', sec: '1/cos(x)', csc: '1/sin(x)', cot: 'cos(x)/sin(x)',
  log10: 'ln(x)/ln(10)', log2: 'ln(x)/ln(2)', lg: 'ln(x)/ln(10)', erf: '（対応していません）', sgn: 'sign(x)' };
const UNSUPPORTED_RE = new RegExp(`(?<![A-Za-z])(${Object.keys(UNSUPPORTED).sort((a, b) => b.length - a.length).join('|')})`);
// 数の書き方の誤り（1.2.3・2..3）：parser は 1.2・2 と読んでしまう。ワークベンチでは止める（P2-01）。
//   parser 自体は変えない（採点が同じ parser を使うため。最終レビュー 2026-12-18：採点の結果を変えない）
export function badNumber(src) {
  for (const m of String(src ?? '').matchAll(/[0-9.]+/g)) if (!/^(\d+\.?\d*|\.\d+)$/.test(m[0])) return `数の書き方が正しくありません：「${m[0]}」`;
  return null;
}
export function checkInput(src) {
  const s = String(src ?? '');
  if (!s.trim()) return '式が空です';
  const bn = badNumber(s);
  if (bn) return bn;
  const um = s.match(UNSUPPORTED_RE);
  if (um) return `「${um[1]}」は使えません（対応していない関数です）。${UNSUPPORTED[um[1]].startsWith('（') ? '' : `${UNSUPPORTED[um[1]]} のように書いてください`}`;
  if (s.length > INPUT_LIMITS.chars) return `式が長すぎます（${s.length}文字。${INPUT_LIMITS.chars}文字までにしてください）`;
  let d = 0, m = 0;
  for (const c of s) { if ('([{'.includes(c)) m = Math.max(m, ++d); else if (')]}'.includes(c)) d--; }
  if (m > INPUT_LIMITS.depth) return `括弧の入れ子が深すぎます（${m}段。${INPUT_LIMITS.depth}段までにしてください）`;
  return null;
}
function astSize(ast) {
  switch (ast.t) {
    case 'bin': return 1 + astSize(ast.a) + astSize(ast.b);
    case 'neg': case 'call': return 1 + astSize(ast.a);
    case 'tuple': return 1 + ast.items.reduce((s, x) => s + astSize(x), 0);
    default: return 1;
  }
}

// 区間の端・接線の点の入力：文字列は式として読み、有理数なら q（厳密に使える）。数（number）は整数のときだけ q を持つ
export function resolveNumber(x) {
  if (x == null || x === '') return null;
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) return { error: '有限の数を入れてください' };
    return { v: x, q: Number.isSafeInteger(x) ? Q.of(BigInt(x)) : null, src: String(x), enc: [x, x] };   // 数（倍精度）は、その値そのもの
  }
  const src = String(x).trim();
  if (!src) return null;
  const bn = badNumber(src);
  if (bn) return { error: bn };
  let ast;
  try { ast = parse(src); } catch (e) { return { error: `「${src}」：${e.message}` }; }
  if (freeVars(ast).size) return { error: `「${src}」は数ではありません（π・e・分数・√ は使えます。∞ は扱いません）` };
  const v = strictCompile(ast)({});
  if (!Number.isFinite(v)) return { error: `「${src}」の値が定まりません` };
  // enc：入力した式の真の値を必ず含む区間（区間演算。π・√2・0.1 など、倍精度で表せない値のため）。求まらなければ null
  return { v, q: constQ(ast), src, enc: evalInterval(ast, [0, 0]) };
}

// 記号で分かる「定義されない点」：多項式の分母の実根・負の指数の底の実根・対数の引数の実根
//   約分しない（x/x の x=0 も定義されない点）。根が厳密に書けるときは exact
// 有理数 c, d で x = cπ + d と書ける点の TeX
function piPointTeX(c, d) {
  let s = '';
  if (!c.isZero()) {
    const a = c.abs(), sg = c.sign() < 0 ? '-' : '';
    s = a.isInt() ? `${sg}${a.eq(Q1) ? '' : a.n}\\pi` : `${sg}\\frac{${a.n === 1n ? '' : a.n}\\pi}{${a.d}}`;
  }
  if (!d.isZero()) s = s ? `${s} ${d.sign() < 0 ? '-' : '+'} ${d.abs().toTeX()}` : d.toTeX();
  return s || '0';
}

// 式 e の実数の零点（[lo, hi] の中）。{ pts, complete }：complete = false は、見つけきれていない可能性がある
//   多項式（有理数・2次の無理数は厳密）、sin・cos・tan（引数が1次式）、|u|・√u・積・商・正の指数の累乗・符号の反転は内側の零点
export function zerosOf(e, v = 'x', params = {}, lo = -Infinity, hi = Infinity) {
  const pts = [];
  let complete = true;
  const inR = (x) => x >= lo - 1e-12 * (1 + Math.abs(lo)) && x <= hi + 1e-12 * (1 + Math.abs(hi));
  const periodic = (u, phase) => {   // u = a x + b、u = phase + kπ（phase は π の有理数倍 c0π）
    const p = toPoly(u, v, params);
    if (!p || P.deg(p) !== 1) { complete = false; return; }
    const a = p[1], b = p[0] || Q0;
    const av = a.toNumber(), bv = b.toNumber();
    const kAt = (x) => (av * x + bv - phase * Math.PI) / Math.PI;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { complete = false; return; }
    let k0 = Math.ceil(Math.min(kAt(lo), kAt(hi)) - 1e-9), k1 = Math.floor(Math.max(kAt(lo), kAt(hi)) + 1e-9);
    if (k1 - k0 > 2000) { complete = false; return; }
    for (let k = k0; k <= k1; k++) {
      // x = ((phase + k)π − b)/a
      const c = new Q(BigInt(Math.round(phase * 2)) + BigInt(2 * k), 2n).div(a), d = b.neg().div(a);
      const x = c.toNumber() * Math.PI + d.toNumber();
      if (inR(x)) pts.push({ x, exact: true, xTeX: piPointTeX(c, d) });
    }
  };
  const rec = (e) => {
    const poly = toPoly(e, v, params);
    if (poly) {
      if (P.deg(poly) < 1) return;   // 0 でない定数（零多項式は「恒等的に 0」：下で扱う）
      for (const r of allRoots(poly)) {
        if (r.approx.im !== 0 || !inR(r.approx.re)) continue;
        pts.push({ x: r.approx.re, exact: !!r.exact, xTeX: r.exact ? r.exact.toTeX() : fmt(r.approx.re), surd: r.exact });
      }
      return;
    }
    switch (e.t) {
      case 'neg': return rec(e.a);
      case 'bin':
        if (e.op === '*') { rec(e.a); rec(e.b); return; }
        if (e.op === '/') { rec(e.a); return; }
        if (e.op === '^') { const k = constQ(e.b, params); if (k && k.sign() > 0) return rec(e.a); complete = false; return; }
        complete = false; return;
      case 'call':
        if (['abs', 'sqrt', 'sinh', 'tanh', 'asin', 'arcsin', 'atan', 'arctan'].includes(e.f)) return rec(e.a);
        if (e.f === 'exp' || e.f === 'cosh') return;   // 零点なし
        if (e.f === 'sin' || e.f === 'tan') return periodic(e.a, 0);
        if (e.f === 'cos') return periodic(e.a, 0.5);
        complete = false; return;
      case 'const': return;
      default: complete = false;
    }
  };
  rec(e);
  pts.sort((a, b) => a.x - b.x);
  return { pts: pts.filter((p, i) => !i || Math.abs(p.x - pts[i - 1].x) > 1e-12 * (1 + Math.abs(p.x))), complete };
}

// 記号で分かる「定義されない点」（[lo, hi] の中）：分母の零点・負の指数の底の零点・対数の引数の零点・tan の極
//   約分しない（x/x の x=0 も定義されない点）。零点を見つけきれない部分があれば complete = false
export function singularPoints(ast, v = 'x', params = {}, lo = -Infinity, hi = Infinity) {
  const out = [];
  let complete = true;
  const add = (e, why) => { const z = zerosOf(e, v, params, lo, hi); complete = complete && z.complete; for (const p of z.pts) out.push({ ...p, why }); };
  const walk = (e) => {
    switch (e.t) {
      case 'bin':
        if (e.op === '/') add(e.b, '分母が 0');
        if (e.op === '^') { const k = constQ(e.b, params); if (k && k.sign() < 0) add(e.a, '負の指数の底が 0'); }
        walk(e.a); walk(e.b); break;
      case 'call':
        if (e.f === 'ln' || e.f === 'log') add(e.a, '対数の引数が 0');
        if (e.f === 'tan') add({ t: 'call', f: 'cos', a: e.a }, 'tan の極（cos が 0）');
        walk(e.a); break;
      case 'neg': walk(e.a); break;
      case 'tuple': e.items.forEach(walk); break;
    }
  };
  walk(ast);
  out.sort((a, b) => a.x - b.x);
  const pts = out.filter((p, i) => !i || Math.abs(p.x - out[i - 1].x) > 1e-12 * (1 + Math.abs(p.x)));
  pts.complete = complete;
  return pts;
}

// ---------------------------------------------------------------- まとめ：f(x) を調べる
// opts：{ v, params, range:[lo,hi]（表示範囲＝数値の調べの範囲）, interval:[a,b]（定積分。文字列か数。null 可）, at:x0（接線。文字列か数。null 可） }
export function analyzeFunction(src, opts = {}) {
  const v = opts.v || 'x', params = opts.params || {};
  const [lo, hi] = opts.range || [-6, 6];
  const out = { src, v, notes: [] };
  const bad = checkInput(src);
  if (bad) return { ...out, error: bad };
  let ast;
  try { ast = parse(src); } catch (e) { return { ...out, error: e instanceof RangeError ? '式が複雑すぎます' : e.message }; }
  if (ast.t === 'tuple') return { ...out, error: '1つの式 f(x) を入れてください（組は扱いません）' };
  if (astSize(ast) > INPUT_LIMITS.nodes) return { ...out, error: `式が複雑すぎます（${INPUT_LIMITS.nodes} 個の項・演算までにしてください）` };
  const fv = [...freeVars(ast)];
  const unknown = fv.filter(n => n !== v && !(n in params));
  if (unknown.length) return { ...out, error: `文字 ${unknown.join('・')} の値が決まっていません`, unknown };
  out.ast = ast;
  out.params = params;
  out.tex = texOf(ast);
  const f0 = fnOf(ast, v), f = (x) => f0(x, params);
  out.f = f;
  const poly = toPoly(ast, v, params);
  out.poly = poly;
  out.usesParams = fv.some(n => n !== v);

  // 表示範囲のどこでも定義されないなら、何も計算しない
  if (!poly) {
    let any = false;
    for (let i = 0; i <= 600 && !any; i++) any = Number.isFinite(f(lo + (hi - lo) * i / 600));
    if (!any) return { ...out, error: `表示範囲 [${fmt(lo, 4)}, ${fmt(hi, 4)}] で調べた 601 点のどこでも f(x) の値が定まりません（定義域を確かめてください。孤立した点でだけ定義される場合は、この調べでは見つけられません）` };
  }

  // 導関数：表示は簡約した式、数値は簡約前の式（簡約で定義域が広がらないように）で、さらに f の定義域に制限する
  let d1r, d1, d2r, d2;
  //   f″ は簡約した f′ から求め（簡約前の式どうしでは式が爆発的に大きくなる）、定義域は f と簡約前の f′ で制限する
  try { d1r = diff(ast, v); d1 = simplify(d1r); d2r = diff(d1, v); d2 = astSize(d2r) > 20000 ? null : simplify(d2r); }
  catch (e) { out.deriv = { status: 'none', reason: e instanceof RangeError ? '式が複雑すぎて微分できません' : e.message }; }
  if (d1) {
    const big1 = astSize(d1r) > 3000, big2 = !d2;
    const g1 = fnOf(d1r, v), g2 = big2 ? () => NaN : fnOf(d2, v);
    const df = (x) => (Number.isFinite(f(x)) ? g1(x, params) : NaN);
    const ddf = (x) => (Number.isFinite(f(x)) && Number.isFinite(g1(x, params)) ? g2(x, params) : NaN);
    const chk = verifyDerivative(f, df, lo, hi);
    const chk2 = verifyDerivative(df, ddf, lo, hi);
    out.plot = { f, d1: df, d2: ddf };
    if (!chk.ok && chk.checked > 0) out.deriv = { status: 'none', failed: true, reason: `記号の導関数が数値微分と合いませんでした（x≈${fmt(chk.bad)}）。計算の誤りの可能性があるため表示しません`, check: chk };
    else {
      const p1 = poly && P.deriv(poly), p2 = p1 && P.deriv(p1);
      out.deriv = { status: 'exact', ast: d1, raw: d1r, tex: p1 ? P.toTeX(p1, v) : texOf(d1), df, check: chk };
      out.deriv.heavy = big1;
      out.deriv2 = big2 ? { status: 'none', reason: '式が複雑すぎるため、第2次導関数は求めません' }
        : !chk2.ok && chk2.checked > 0 ? { status: 'none', failed: true, reason: '第2次導関数が数値微分と合いませんでした' }
        : { status: 'exact', ast: d2, tex: p2 ? P.toTeX(p2, v) : texOf(d2), df: ddf, check: chk2 };
      if (chk.checked === 0) out.notes.push('表示範囲に、導関数を数値で照合できる点がありませんでした（桁落ち・特異点のため）');
    }
  }

  // 定義域・不連続（多項式は全体で連続。それ以外は数値の調べ＋記号で分かる特異点）
  if (poly) out.domain = { exact: true, undefinedRanges: [], breaks: [] };
  else {
    const sc = scanDomain(f, lo, hi);
    const sing = singularPoints(ast, v, params, lo, hi);
    const tol = (hi - lo) / 300;
    const breaks = sc.breaks.filter(b => !sing.some(s => Math.abs(s.x - b.x) < tol));
    for (const s of sing) {
      const near = sc.breaks.find(b => Math.abs(b.x - s.x) < tol);
      breaks.push({ x: s.x, kind: near && near.kind === 'pole' ? 'pole' : 'point', exact: s.exact, xTeX: s.xTeX, why: s.why });
    }
    breaks.sort((a, b) => a.x - b.x);
    // 定義されるか：跳び（記号の特異点でない）は「定義されるが連続でない」、点・極は「定義されない」
    for (const b of breaks) b.defined = b.kind === 'jump';
    // 穴：定義されない点で、左右の極限が有限で等しいもの（x/x の x=0、(x²−1)/(x−1) の x=1）。極限は数値で（近似）
    out.holes = [];
    for (const b of breaks) {
      if (b.kind !== 'point') continue;
      const lim = (s) => { const vs = [1e-5, 1e-6, 1e-7].map(h => f(b.x + s * h * (1 + Math.abs(b.x)))); return vs.every(Number.isFinite) && Math.abs(vs[2] - vs[1]) <= 1e-6 * (1 + Math.abs(vs[2])) ? vs[2] : NaN; };
      const L = lim(-1), R = lim(1);
      if (Number.isFinite(L) && Number.isFinite(R) && Math.abs(L - R) <= 1e-6 * (1 + Math.abs(L))) out.holes.push({ x: b.x, y: (L + R) / 2, exact: !!b.exact, xTeX: b.xTeX });
    }
    out.domain = { exact: false, undefinedRanges: sc.undefinedRanges, breaks, singular: sing, singularComplete: sing.complete };
  }

  out.table = increaseTable(out, lo, hi);

  // 不定積分
  const F = antiderivative(ast, v, params);
  if (F) {
    const Ff = ((g) => (x) => g(x, params))(fnOf(F.ast, v));
    const chk = verifyDerivative(Ff, f, lo, hi);
    if (F.how === 'poly' || chk.ok) out.antideriv = { status: 'exact', ast: F.ast, tex: F.poly ? P.toTeX(F.poly, v) : texOf(F.ast), F: Ff, poly: F.poly, how: F.how };
    else out.antideriv = { status: 'none', reason: '求めた原始関数を微分しても f に戻ることを確かめられなかったため、表示しません' };
    if (F.how === 'table' && /ln|log/.test(out.antideriv.tex || '')) out.notes.push('ln|ax+b| の原始関数は、ax+b=0 をまたがない区間ごとに成り立ちます（積分定数は区間ごとに別）');
  } else out.antideriv = { status: 'none', reason: '原始関数を記号で求めるのは、多項式と sin・cos・e^(ax+b)・1/(ax+b)・sinh・cosh の和だけです' };

  if (opts.interval) {
    const a = resolveNumber(opts.interval[0]), b = resolveNumber(opts.interval[1]);
    if (!a || !b) out.integral = null;
    else if (a.error || b.error) out.integral = { status: 'none', kind: 'input', reason: a.error || b.error };
    else out.integral = definiteIntegral(out, a, b);
  }
  if (opts.at != null && opts.at !== '') {
    const x0 = resolveNumber(opts.at);
    if (x0 && x0.error) out.tangent = { status: 'none', kind: 'input', reason: x0.error };
    else if (x0) out.tangent = tangentAt(out, x0);
  }
  return out;
}

export function fmt(x, digits = 6) {
  if (!Number.isFinite(x)) return String(x);
  if (Math.abs(x) < 1e-12) return '0';
  const s = Math.abs(x) >= 1e6 || Math.abs(x) < 1e-4 ? x.toExponential(digits - 1) : String(+x.toPrecision(digits));
  return s.replace(/e\+?/, '×10^');
}
const surdNum = (s) => { const v = s.toNumber(); return typeof v === 'number' ? v : NaN; };

// 増減表
//   多項式：f′ の実根（有理数・2次の無理数は厳密、他は近似）で区切り、各区間の符号は「区間の中の有理数の点」で f′ を有理数で評価して決める。
//          点がすべて厳密で、その有理数の点が区間の中にあることも厳密に確かめられたときだけ status = exact
//   それ以外：表示範囲で数値に調べる（status = approx）。f′ の符号の変化が細かすぎて格子で調べきれないときは作らない（none）
function increaseTable(A, lo, hi) {
  const { f, poly } = A;
  if (!A.deriv || A.deriv.status !== 'exact') return { status: 'none', reason: '導関数が求まらないため作りません' };
  const df = A.deriv.df;
  if (A.deriv.heavy) return { status: 'none', reason: '導関数の式が大きすぎて、表示範囲を数値で調べるのに時間がかかりすぎるため作りません' };
  if (!poly && isNum(A.deriv.ast, 0)) return { status: 'none', reason: '導関数が（定義域で、跳びの点を除いて）恒等的に 0 なので、増減表は作りません（区間ごとに定数）' };
  if (poly) return polyTable(A);

  const tolX = (hi - lo) / 300;
  // 格子で調べきれるか：f′ の符号の変化の数が、格子を倍にしても同じで、多すぎないこと
  const changes = (n) => { let c = 0, last = 0; for (let i = 0; i <= n; i++) { const y = df(lo + (hi - lo) * i / n); if (!Number.isFinite(y) || y === 0) continue; const s = Math.sign(y); if (last && s !== last) c++; last = s; } return c; };
  const c1 = changes(1200), c2 = changes(2400);
  if (c1 !== c2 || c2 > 150) return { status: 'none', reason: `表示範囲では f′ の符号が細かく変わりすぎて、数値で調べきれません（格子 1200 点で ${c1} 回、2400 点で ${c2} 回）。表示範囲を狭めてください`, range: [lo, hi] };

  const brk = A.domain.breaks;
  let points = [];
  const dsc = scanDomain(df, lo, hi);
  for (const z of realZeros(df, lo, hi, { skip: [...brk.map(b => b.x), ...dsc.breaks.map(b => b.x)] })) {
    if (Number.isFinite(f(z.x))) points.push({ x: z.x, kind: 'crit', exact: false, cross: z.cross });
  }
  const edges = [];
  for (const [l, r] of A.domain.undefinedRanges) { if (l > lo) edges.push(l); if (r < hi) edges.push(r); }
  // f が定まり連続なのに f′ が跳ぶ・発散する点 → 微分できない点（定義域の端・f の不連続点は除く）
  for (const b of dsc.breaks) {
    if (brk.some(s => Math.abs(s.x - b.x) < tolX) || edges.some(e => Math.abs(e - b.x) < tolX)) continue;
    if (!Number.isFinite(f(b.x))) continue;
    // 微分できない点（角・尖点）と言うのは、f がそこで連続なときだけ（極・跳びのそばを角としない）
    const hh = 1e-7 * (1 + Math.abs(b.x)), fb = f(b.x), fl = f(b.x - hh), fr = f(b.x + hh);
    if (!(Number.isFinite(fl) && Number.isFinite(fr)) || Math.abs(fl - fb) > 1e-3 * (1 + Math.abs(fb)) || Math.abs(fr - fb) > 1e-3 * (1 + Math.abs(fb))) continue;
    points.push({ x: b.x, kind: 'corner', exact: false });
  }
  for (const b of brk) points.push({ x: b.x, kind: 'break', sub: b.kind, exact: !!b.exact, xTeX: b.xTeX });
  for (const e of edges) points.push({ x: e, kind: 'edge', exact: false });
  points = points.filter(p => p.x > lo && p.x < hi).sort((a, b) => a.x - b.x);
  points = points.filter((p, i) => !i || Math.abs(p.x - points[i - 1].x) > 1e-9 * (1 + Math.abs(p.x)));
  for (const p of points) {
    if (!p.xTeX) p.xTeX = fmt(p.x);
    if (p.kind === 'break' || p.kind === 'edge') { p.valueTeX = '—'; continue; }
    p.value = f(p.x); p.valueTeX = fmt(p.value);
  }
  const signs = intervalSigns([lo, ...points.map(p => p.x), hi], f, df);
  for (let i = 0; i < points.length; i++) {
    const L = signs[i], R = signs[i + 1], p = points[i];
    p.ext = null;
    if (p.kind === 'break' || p.kind === 'edge' || L === null || R === null) continue;
    // 食い違いの検査：符号が変わると判定した零点の両側で符号が同じ、などは数値の調べが信用できない
    if (p.kind === 'crit' && p.cross && L === R) return { status: 'none', reason: `x≈${fmt(p.x)} の前後で f′ の符号の判定が食い違いました。表示範囲を狭めてください`, range: [lo, hi] };
    p.ext = L > 0 && R < 0 ? 'max' : L < 0 && R > 0 ? 'min' : null;
  }
  return { status: 'approx', scope: 'range', range: [lo, hi], points, signs, signProof: 'numeric' };
}
function intervalSigns(edges, f, df) {
  const signs = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const a = edges[i], b = edges[i + 1];
    const xs = [0.5, 0.3, 0.7, 0.15, 0.85].map(t => a + (b - a) * t).filter(x => Number.isFinite(f(x)) && Number.isFinite(df(x)));
    if (!xs.length) { signs.push(null); continue; }
    const s = df(xs[0]);
    signs.push(Math.abs(s) < 1e-13 ? 0 : Math.sign(s));
  }
  return signs;
}

function polyTable(A) {
  const { poly } = A;
  const p1 = P.deriv(poly);
  if (P.deg(p1) < 1) return { status: 'exact', scope: 'all', points: [], signs: [], note: P.deg(p1) < 0 ? '定数関数' : '1次関数：単調', constant: P.deg(p1) < 0, signProof: 'exact' };
  const points = [];
  for (const r of allRoots(p1)) {
    if (r.approx.im !== 0) continue;
    const pt = { x: r.approx.re, kind: 'crit', mult: r.mult, surd: r.exact };
    if (r.exact) {
      pt.xTeX = r.exact.toTeX();
      const val = evalPolySurd(poly, r.exact);
      pt.valueTeX = val.toTeX(); pt.value = surdNum(val); pt.exact = true;
    } else { pt.xTeX = `${fmt(r.approx.re)}\\ (\\text{近似})`; pt.value = P.evalNum(poly, r.approx.re); pt.valueTeX = fmt(pt.value); pt.exact = false; }
    points.push(pt);
  }
  points.sort((a, b) => a.x - b.x);
  // 区間の中の有理数の点 t_i を選び、f′(t_i) の符号を有理数で求める
  const allExact = points.every(p => p.exact);
  const signs = [];
  let proof = allExact ? 'exact' : 'numeric';
  for (let i = 0; i <= points.length; i++) {
    const L = i > 0 ? points[i - 1] : null, R = i < points.length ? points[i] : null;
    const xf = L && R ? (L.x + R.x) / 2 : L ? L.x + 1 + Math.abs(L.x) : R ? R.x - 1 - Math.abs(R.x) : 0;
    let t = Q.fromNumber(xf);
    if (allExact) {
      const inside = (!L || cmpQSurd(t, L.surd) > 0) && (!R || cmpQSurd(t, R.surd) < 0);
      if (!inside) proof = 'numeric';
    }
    signs.push(P.eval(p1, t).sign());
  }
  for (let i = 0; i < points.length; i++) {
    const L = signs[i], R = signs[i + 1];
    points[i].ext = L > 0 && R < 0 ? 'max' : L < 0 && R > 0 ? 'min' : null;
  }
  return { status: allExact && proof === 'exact' ? 'exact' : 'approx', scope: 'all', points, signs, signProof: proof };
}

// 多項式の値を a+b√r で厳密に
function evalPolySurd(poly, s) {
  let r = new Surd(Q0, Q0, s.r);
  for (let i = poly.length - 1; i >= 0; i--) r = r.mul(s).add(new Surd(poly[i], Q0, s.r));
  return r;
}

// 定積分。a, b は resolveNumber の結果 { v, q, src }
//   kind（計算しない理由）：input・improper-endpoint（端で定まらない＝広義積分）・interior-singularity（中で発散・定義されない。
//   主値積分も扱わない）・domain（定義域の外を含む）・numeric（数値積分の失敗）
export function definiteIntegral(A, a, b) {
  const { f, poly } = A;
  if (!a || !b) return null;
  if (poly) {
    const F = P.integ(poly);
    if (a.q && b.q) {
      const val = P.eval(F, b.q).sub(P.eval(F, a.q));
      return { status: 'exact', a: a.v, b: b.v, aTeX: a.q.toTeX(), bTeX: b.q.toTeX(), valueTeX: val.toTeX(), value: val.toNumber(), cond: '多項式は連続なので、どの有限区間でも積分できる。原始関数に区間の端（有理数）を代入して有理数で計算した' };
    }
    const val = P.evalNum(F, b.v) - P.evalNum(F, a.v);
    // 保証された範囲：厳密な原始関数 F を、区間の端の真の値を含む区間で評価する（区間のホーナー法）
    const qI = (q) => { const n = Number(q.n), d = Number(q.d); return Number.isFinite(n) && Number.isFinite(d) ? iMul([n, n], iDiv([1, 1], [d, d])) : null; };   // Number(BigInt) は最近接丸め
    const FI = (E) => { if (!E) return null; let r = [0, 0]; for (let i = F.length - 1; i >= 0; i--) { r = iAdd(iMul(r, E), qI(F[i])); if (!r) return null; } return r; };
    const Bd = iSub(FI(b.enc), FI(a.enc));
    return { status: 'approx', a: a.v, b: b.v, value: val, errKind: 'rounding', bound: Bd ? { lo: Bd[0], hi: Bd[1] } : null, boundedProof: true,
      method: '原始関数（厳密）に区間の端の小数の値を代入', cond: '区間の端が有理数でない（π・√ など）ため、値は浮動小数点の近似。保証された範囲は、原始関数を区間の端の真の値を含む区間で評価した' };
  }
  const lo = Math.min(a.v, b.v), hi = Math.max(a.v, b.v);
  const none = (kind, reason) => ({ status: 'none', kind, reason, a: a.v, b: b.v });
  if (a.v === b.v) {
    if (!Number.isFinite(f(a.v))) return none('domain', `x=${fmt(a.v)} で f が定義されません（区間の長さは 0 だが、f が定義されない点での積分は考えない）`);
    return { status: 'exact', a: a.v, b: b.v, valueTeX: '0', value: 0, cond: '区間の長さが 0' };
  }
  // 記号で分かる特異点
  const sing = singularPoints(A.ast, A.v, A.params || {}, lo, hi);
  const endSing = sing.find(s => Math.abs(s.x - lo) <= 1e-12 * (1 + Math.abs(lo)) || Math.abs(s.x - hi) <= 1e-12 * (1 + Math.abs(hi)));
  if (endSing) return none('improper-endpoint', `区間の端 x=${endSing.xTeX} で f が定義されません（${endSing.why}）。広義積分は扱いません`);
  if (sing.length) return none('interior-singularity', `区間の中の x=${sing[0].xTeX} で f が定義されません（${sing[0].why}）。広義積分・主値積分は扱いません`);
  if (!Number.isFinite(f(a.v)) || !Number.isFinite(f(b.v))) {
    return none('improper-endpoint', `区間の端（x=${fmt(Number.isFinite(f(a.v)) ? b.v : a.v)}）で f の値が定まりません。広義積分は扱いません`);
  }
  const sc = scanDomain(f, lo, hi, 2000);
  if (sc.undefinedRanges.length) return none('domain', `区間の中に f の値が定まらない範囲（x≈${fmt(sc.undefinedRanges[0][0])}〜${fmt(sc.undefinedRanges[0][1])}）があるため計算しません`);
  const poles = sc.breaks.filter(p => p.kind === 'pole' || p.kind === 'point');
  if (poles.length) return none('interior-singularity', `区間の中の x≈${fmt(poles[0].x)} で f が発散するか定まらないため計算しません（広義積分・主値積分は扱いません）`);
  const jumps = sc.breaks.filter(p => p.kind === 'jump').map(p => p.x);
  const cuts = [lo, ...jumps, hi];
  const run = (panels) => {
    let value = 0, err = 0, loose = false;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const w = (cuts[i + 1] - cuts[i]) / (hi - lo);
      const r = integrate(f, cuts[i], cuts[i + 1], { panels: Math.max(4, Math.round(panels * w)) });
      if (!r.ok) return null;
      value += r.value; err += r.err; loose = loose || !!r.loose;
    }
    return { value, err, loose };
  };
  const r1 = run(200), r2 = r1 && run(137);
  if (!r1 || !r2) return none('numeric', '数値積分の途中で値が定まらない点に当たったため、計算をやめました（区間の中に特異点がある可能性）');
  let value = r1.value, err = r1.err;
  let disagree = Math.abs(r1.value - r2.value) > 10 * (r1.err + r2.err) + 1e-13 * Math.abs(r1.value);
  // 区間演算で ∫ を必ず挟む（f が [lo, hi] で定義され有界であることの証明にもなる）。挟めなければ bound は無し
  // 区間演算の評価の回数：初等関数は級数で計算するので重い。式の大きさと初等関数の数で抑える（回数が少ないと範囲が広くなるだけで、正しさは変わらない）
  const trans = (e) => e.t === 'call' ? (['floor', 'ceil', 'sign', 'abs'].includes(e.f) ? 0 : 1) + trans(e.a) : e.t === 'bin' ? trans(e.a) + trans(e.b) + (e.op === '^' && !(e.b.t === 'num' && Number.isInteger(e.b.v)) ? 1 : 0) : e.t === 'neg' ? trans(e.a) : 0;
  const cost = astSize(A.ast) + 25 * trans(A.ast);
  let enc = integralEnclosure(A.ast, lo, hi, { v: A.v, params: A.params || {}, budget: Math.max(120, Math.min(4000, Math.floor(6e4 / cost))), target: 1e-10 });
  // 真の端は浮動小数点数 a.v・b.v と違いうる（π・0.1 など）。∫_{真の a}^{真の b} = ∫_{a.v}^{b.v} + (端の分)。
  //   端の分は |真の端 − 浮動小数点数の端| × max|f|（その間で）以下。どちらも区間演算で上界を取る（求まらなければ保証しない）
  if (enc) {
    let S = [enc.lo, enc.hi];
    for (const e of [a, b]) {
      if (!e.enc) { S = null; break; }
      const H = [Math.min(e.enc[0], e.v), Math.max(e.enc[1], e.v)];
      if (H[0] === H[1]) continue;
      const F = evalInterval(A.ast, H, A.v, A.params || {});
      if (!F) { S = null; break; }
      // 端の分 ∈ (区間 H の長さ) × [−max|f|, max|f|]。区間演算（外向きの丸め）で足す
      const M = Math.max(Math.abs(F[0]), Math.abs(F[1]));
      S = iAdd(S, iMul(iSub([H[1], H[1]], [H[0], H[0]]), [-M, M]));
      if (!S) break;
    }
    enc = S ? { ...enc, lo: S[0], hi: S[1] } : null;
  }
  let unreliable = false, method = '適応ガウス＝クロンロッド法（7-15 点、最初に 200 等分。137 等分でも計算して照合）';
  if (enc) {
    const inside = (v) => v >= enc.lo && v <= enc.hi;
    if (!inside(r1.value) || !inside(r2.value)) {
      // 数値積分が保証された範囲の外：区間演算の分割（細い山の近くが細かい）で計算し直す
      let v3 = 0, e3 = 0, ok3 = true;
      for (const [l, r] of enc.parts) { const q = integrate(f, l, r); if (!q.ok) { ok3 = false; break; } v3 += q.value; e3 += q.err; }
      if (ok3 && inside(v3)) { value = v3; err = e3; method += '。区間演算の範囲から外れたため、区間演算の分割で計算し直した'; }
      else { value = (enc.lo + enc.hi) / 2; err = (enc.hi - enc.lo) / 2; unreliable = true; }
      disagree = false;
    }
  }
  if (a.v > b.v) value = -value;
  const bound = enc ? (a.v > b.v ? { lo: -enc.hi, hi: -enc.lo } : { lo: enc.lo, hi: enc.hi }) : null;
  const res = { status: 'approx', a: a.v, b: b.v, value, err, errKind: unreliable ? 'bound' : 'estimate', loose: r1.loose || r2.loose || disagree, disagree, unreliable,
    bound, method, boundedProof: !!enc };
  res.cond = jumps.length ? `区間の中の跳び（x≈${jumps.map(x => fmt(x)).join('、')}）で区間を分けて計算（有界で不連続点が有限個なら積分できる）` : '区間で f は有界で、数値の調べでは不連続点が見つからなかった';
  if (A.antideriv && A.antideriv.status === 'exact' && !A.antideriv.poly && !jumps.length) {
    const Fb = A.antideriv.F(b.v), Fa = A.antideriv.F(a.v);
    if (Number.isFinite(Fb - Fa)) res.byAntideriv = Fb - Fa;
  }
  return res;
}

// x0 は resolveNumber の結果。多項式で x0 が有理数なら厳密
export function tangentAt(A, x0) {
  const { f } = A;
  const x = x0.v, y0 = f(x);
  if (!Number.isFinite(y0)) return { status: 'none', x0: x, reason: `x=${fmt(x)} は定義域の外です` };
  if (!A.deriv || A.deriv.status !== 'exact') return { status: 'none', x0: x, y0, reason: '導関数が求まっていません' };
  if (A.domain && A.domain.breaks && A.domain.breaks.some(b => b.exact && Math.abs(b.x - x) < 1e-12 * (1 + Math.abs(x)))) return { status: 'none', x0: x, reason: `x=${fmt(x)} では f が定義されません` };
  const m = A.deriv.df(x);
  const h = 1e-6 * Math.max(1, Math.abs(x));
  const left = (y0 - f(x - h)) / h, right = (f(x + h) - y0) / h;
  if (!Number.isFinite(m) || !Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left - right) > 1e-3 * (1 + Math.abs(left) + Math.abs(right))) {
    return { status: 'none', x0: x, y0, left, right, reason: `x=${fmt(x)} で微分できません（左右の差分商 ${fmt(left, 4)}・${fmt(right, 4)}）` };
  }
  if (A.poly && x0.q) {
    const qy = P.eval(A.poly, x0.q), qm = P.eval(P.deriv(A.poly), x0.q);
    return { status: 'exact', x0: x, y0: qy.toNumber(), m: qm.toNumber(), exact: { x0: x0.q, y0: qy, m: qm } };
  }
  return { status: 'approx', x0: x, y0, m, exact: null, why: A.poly ? '点が有理数でない（π・√ など）ため、浮動小数点で計算' : '導関数の式に点の値を浮動小数点で代入' };
}

// 有理数 t と実数 s = a + b√r（r > 0）の大小を厳密に：sign(t − s)
export function cmpQSurd(t, s) {
  t = Q.of(t);
  const c = t.sub(s.a);
  if (s.b.isZero()) return c.sign();
  if (s.r < 0n) throw new RangeError('複素数とは比べられません');
  const sb = s.b.sign();
  if (c.sign() !== sb) return c.isZero() ? -sb : c.sign();
  const lhs = c.mul(c), rhs = s.b.mul(s.b).mul(new Q(s.r));
  const k = lhs.cmp(rhs);
  return k === 0 ? 0 : k > 0 ? c.sign() : -c.sign();
}
