// tests/differential_sympy.py から呼ぶ：エンジンの結果を JSON にする（参照との突き合わせ用）
//   node tests/differential_dump.mjs <kind> <入力.json> <出力.json>   kind = func | poly | matrix
import fs from 'fs';
import { parse } from '../js/parser.js';
import { analyzeFunction } from '../js/cas.js';
import { Q, P, allRoots, rationalRoots, sturmCount } from '../js/rational.js';
import { parseMatrix, det, inverse, rref, eigen, charPoly } from '../js/linalg.js';

// 構文木 → SymPy の式（参照の側で読む。関数名だけ置き換える）
const toSym = (a) => {
  switch (a.t) {
    case 'num': return a.raw ? `Rational('${a.raw}')` : `Rational('${a.v}')`;
    case 'const': return a.n === 'pi' ? 'pi' : 'E';
    case 'var': return a.n;
    case 'neg': return `(-(${toSym(a.a)}))`;
    case 'call': { const m = { ln: 'log', log: 'log', abs: 'Abs', arcsin: 'asin', arccos: 'acos', arctan: 'atan', ceil: 'ceiling' }; return `${m[a.f] || a.f}(${toSym(a.a)})`; }
    case 'bin': return `((${toSym(a.a)})${a.op === '^' ? '**' : a.op}(${toSym(a.b)}))`;
  }
  throw new Error('組は扱わない');
};
const [kind, inp, outp] = process.argv.slice(2);
const cases = JSON.parse(fs.readFileSync(inp, 'utf8'));
let out;
if (kind === 'func') out = cases.map(c => {
  const r = { src: c.f };
  try { r.sym = toSym(parse(c.f)); } catch (e) { r.parseError = e.message; return r; }
  const A = analyzeFunction(c.f, { range: c.range || [-6, 6], interval: c.interval || null });
  if (A.error) { r.error = A.error; return r; }
  const pts = c.pts || [-2.7, -1.3, -0.45, 0.37, 0.91, 1.6, 2.8];
  r.d1 = A.deriv && A.deriv.status === 'exact' ? pts.map(x => [x, A.deriv.df(x)]) : null;
  r.d2 = A.deriv2 && A.deriv2.status === 'exact' ? pts.map(x => [x, A.deriv2.df(x)]) : null;
  r.f = pts.map(x => [x, A.f(x)]);
  r.F = A.antideriv.status === 'exact' ? toSym(A.antideriv.ast) : null;
  const I = A.integral;
  r.integral = I && { status: I.status, value: I.value, err: I.err ?? null, bound: I.bound || null, kind: I.kind || null, unreliable: !!(I.disagree || I.unreliable) };
  r.breaks = (A.domain.breaks || []).filter(b => b.exact).map(b => b.x);
  return r;
});
if (kind === 'poly') out = cases.map(({ a, b }) => {
  const qp = (s) => P.norm(s.map(t => Q.parse(t))); const A = qp(a), B = qp(b), r = {};
  r.mul = P.mul(A, B).map(String); r.add = P.add(A, B).map(String); r.deg = P.deg(A);
  try { const d = P.divmod(A, B); r.q = d.q.map(String); r.r = d.r.map(String); } catch (e) { r.divErr = e.message; }
  r.gcd = P.gcd(A, B).map(String);
  if (P.deg(A) >= 1) { r.sqf = P.squarefree(A).map(String); r.sturm = sturmCount(A); r.roots = allRoots(A).map(z => ({ re: z.approx.re, im: z.approx.im, mult: z.mult, exact: !!z.exact })); r.rat = rationalRoots(A).roots.map(z => [z.q.toString(), z.mult]); }
  return r;
});
if (kind === 'matrix') out = cases.map(s => {
  const A = parseMatrix(s), R = rref(A), r = { s, rank: R.rank, rref: R.R.map(row => row.map(String)) };
  if (A.length === A[0].length) {
    r.det = det(A).toString(); const iv = inverse(A); r.inv = iv && iv.map(row => row.map(String)); r.cp = charPoly(A).map(String);
    const E = eigen(A);
    r.eig = E.values.map(v => ({ re: v.approx.re, im: v.approx.im, mult: v.mult, geom: v.geom ?? null, geomSum: v.geomSum ?? null, real: v.real, exact: !!v.exact }));
    r.diag = { ok: E.diag.ok, field: E.diag.field };
  }
  return r;
});
fs.writeFileSync(outp, JSON.stringify(out));
