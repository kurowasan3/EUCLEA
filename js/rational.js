// 有理数（BigInt の分数）と、有理数係数の多項式・2次の無理数 p+q√r
//   ワークベンチ（js/cas.js・js/linalg.js）の「厳密」な計算はすべてここを通す。浮動小数点は使わない。
//   小数の入力は、10 進の表記どおりの分数に直す（0.1 → 1/10）。入力が「0.1 に最も近い倍精度の数」である、とは扱わない。

export const FILE_VERSION = '0.34.0';

const babs = (a) => (a < 0n ? -a : a);
export function bgcd(a, b) { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; }

export class Q {
  constructor(n, d = 1n) {
    n = BigInt(n); d = BigInt(d);
    if (d === 0n) throw new RangeError('0 で割ることになります');
    if (d < 0n) { n = -n; d = -d; }
    const g = bgcd(n, d) || 1n;
    this.n = n / g; this.d = d / g;
    Object.freeze(this);
  }
  static of(v) {
    if (v instanceof Q) return v;
    if (typeof v === 'bigint') return new Q(v);
    if (typeof v === 'number') return Q.fromNumber(v);
    return Q.parse(String(v));
  }
  // 数（JS の number）を、その最短の 10 進表記どおりの分数に（0.1 → 1/10、1e-3 → 1/1000）
  static fromNumber(v) {
    if (!Number.isFinite(v)) throw new RangeError('有限の数ではありません');
    return Q.parse(String(v));
  }
  // "3"・"-2/5"・"0.25"・"1.5e-3"
  static parse(s) {
    s = String(s).trim().replace(/[−–]/g, '-');
    let m = s.match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
    if (m) return new Q(BigInt(m[1]), BigInt(m[2]));
    m = s.match(/^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
    if (!m || (!m[2] && !m[3])) throw new SyntaxError(`数として読めません：「${s}」`);
    const frac = m[3] || '';
    let n = BigInt((m[2] || '0') + frac), d = 10n ** BigInt(frac.length);
    const e = m[4] ? parseInt(m[4], 10) : 0;
    if (Math.abs(e) > 400) throw new RangeError('指数が大きすぎます');
    if (e > 0) n *= 10n ** BigInt(e); else if (e < 0) d *= 10n ** BigInt(-e);
    return new Q(m[1] === '-' ? -n : n, d);
  }
  add(o) { o = Q.of(o); return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { o = Q.of(o); return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { o = Q.of(o); return new Q(this.n * o.n, this.d * o.d); }
  div(o) { o = Q.of(o); if (o.n === 0n) throw new RangeError('0 で割ることになります'); return new Q(this.n * o.d, this.d * o.n); }
  neg() { return new Q(-this.n, this.d); }
  inv() { return new Q(this.d, this.n); }
  pow(k) {
    if (!Number.isInteger(k)) throw new RangeError('整数乗だけ');
    if (k < 0) return this.inv().pow(-k);
    return new Q(this.n ** BigInt(k), this.d ** BigInt(k));
  }
  isZero() { return this.n === 0n; }
  isInt() { return this.d === 1n; }
  sign() { return this.n > 0n ? 1 : this.n < 0n ? -1 : 0; }
  cmp(o) { o = Q.of(o); const a = this.n * o.d, b = o.n * this.d; return a < b ? -1 : a > b ? 1 : 0; }
  eq(o) { o = Q.of(o); return this.n === o.n && this.d === o.d; }
  abs() { return this.n < 0n ? this.neg() : this; }
  toNumber() {
    const n = this.n, d = this.d;
    const a = Number(n), b = Number(d);
    if (Number.isFinite(a) && Number.isFinite(b)) return a / b;
    // 桁が大きいとき：桁をそろえて割る
    const shift = BigInt(Math.max(0, d.toString().length - 300));
    return Number(n / 10n ** shift) / Number(d / 10n ** shift);
  }
  toString() { return this.d === 1n ? `${this.n}` : `${this.n}/${this.d}`; }
  toTeX() {
    if (this.d === 1n) return `${this.n}`;
    return `${this.n < 0n ? '-' : ''}\\frac{${babs(this.n)}}{${this.d}}`;
  }
}
export const Q0 = new Q(0n), Q1 = new Q(1n);

// ---------------------------------------------------------------- 整数の平方因子・約数
// n = s^2 · r（r は平方因子を持たない）。大きすぎる数は調べきれないので null
export function squarePart(n) {
  n = babs(BigInt(n));
  if (n === 0n) return { s: 0n, r: 1n };
  let s = 1n, r = 1n, m = n;
  for (let p = 2n; p * p <= m; p += p === 2n ? 1n : 2n) {
    if (p > 2000000n) return null;
    let k = 0;
    while (m % p === 0n) { m /= p; k++; }
    if (k) { s *= p ** BigInt(k >> 1); if (k & 1) r *= p; }
  }
  r *= m;
  return { s, r };
}
function divisors(n, limit = 4000) {
  n = babs(n);
  if (n === 0n) return null;
  if (n > 10n ** 14n) return null;
  const small = [], large = [];
  for (let i = 1n; i * i <= n; i++) {
    if (n % i === 0n) { small.push(i); if (i * i !== n) large.push(n / i); }
    if (small.length + large.length > limit) return null;
  }
  return [...small, ...large.reverse()];
}

// ---------------------------------------------------------------- 多項式（係数は低次から：[a0, a1, …]）
export const P = {
  norm(p) { const q = p.map(Q.of); while (q.length && q[q.length - 1].isZero()) q.pop(); return q; },
  deg(p) { return P.norm(p).length - 1; },             // 零多項式は −1
  add(a, b) { const n = Math.max(a.length, b.length); return P.norm(Array.from({ length: n }, (_, i) => (a[i] || Q0).add(b[i] || Q0))); },
  sub(a, b) { return P.add(a, b.map(c => c.neg())); },
  scale(a, c) { return P.norm(a.map(x => x.mul(c))); },
  mul(a, b) {
    if (!a.length || !b.length) return [];
    const out = Array.from({ length: a.length + b.length - 1 }, () => Q0);
    a.forEach((x, i) => b.forEach((y, j) => { out[i + j] = out[i + j].add(x.mul(y)); }));
    return P.norm(out);
  },
  deriv(a) { return P.norm(a.slice(1).map((c, i) => c.mul(i + 1))); },
  integ(a) { return P.norm([Q0, ...a.map((c, i) => c.div(i + 1))]); },
  eval(a, x) { x = Q.of(x); let r = Q0; for (let i = a.length - 1; i >= 0; i--) r = r.mul(x).add(a[i]); return r; },
  evalNum(a, x) { let r = 0; for (let i = a.length - 1; i >= 0; i--) r = r * x + a[i].toNumber(); return r; },
  divmod(a, b) {
    a = P.norm(a); b = P.norm(b);
    if (!b.length) throw new RangeError('零多項式で割ることになります');
    let r = a.slice(); const q = Array.from({ length: Math.max(0, a.length - b.length + 1) }, () => Q0);
    const lb = b[b.length - 1];
    while (r.length >= b.length && r.length) {
      const k = r.length - b.length, c = r[r.length - 1].div(lb);
      q[k] = c;
      r = P.norm(r.map((x, i) => (i >= k && i - k < b.length ? x.sub(c.mul(b[i - k])) : x)));
    }
    return { q: P.norm(q), r };
  },
  monic(a) { a = P.norm(a); return a.length ? P.scale(a, a[a.length - 1].inv()) : a; },
  // 正の数を掛けて、整数係数で係数の最大公約数が 1 の多項式に（符号は変えない。ユークリッドの互除法の係数の膨張を抑える）
  primitive(a) {
    a = P.norm(a);
    if (!a.length) return a;
    let L = 1n; for (const c of a) L = L / bgcd(L, c.d) * c.d;
    const ints = a.map(c => c.n * (L / c.d));
    const g = ints.reduce((x, y) => bgcd(x, y), 0n) || 1n;
    return ints.map(x => new Q(x / g));
  },
  gcd(a, b) { a = P.primitive(a); b = P.primitive(b); while (b.length) [a, b] = [b, P.primitive(P.divmod(a, b).r)]; return P.monic(a); },
  // 平方因子を持たない部分（重根を1つにする）：p / gcd(p, p')
  squarefree(a) { const g = P.gcd(a, P.deriv(a)); return P.monic(P.divmod(a, g).q); },
  toPlain(a, v = 'x') { return P.toTeX(a, v, true); },
  toTeX(a, v = 'x', plain = false) {
    a = P.norm(a);
    if (!a.length) return '0';
    let s = '';
    for (let i = a.length - 1; i >= 0; i--) {
      const c = a[i]; if (c.isZero()) continue;
      const neg = c.sign() < 0, m = c.abs();
      const mon = i === 0 ? '' : i === 1 ? v : plain ? `${v}^${i}` : `${v}^{${i}}`;
      let coef = m.eq(Q1) && i > 0 ? '' : plain ? (m.isInt() || i === 0 ? m.toString() : `(${m})`) : m.toTeX();
      if (plain && coef && mon) coef += '*';
      s += (s ? (neg ? ' - ' : ' + ') : (neg ? '-' : '')) + coef + mon;
    }
    return s;
  },
};

// ---------------------------------------------------------------- 2次の無理数 a + b√r（r は平方因子の無い整数、負なら複素数）
export class Surd {
  constructor(a, b = Q0, r = 1n) {
    this.a = Q.of(a); this.b = Q.of(b); this.r = BigInt(r);
    if (this.r === 1n) { this.a = this.a.add(this.b); this.b = Q0; }
    if (this.b.isZero()) this.r = 1n;
    Object.freeze(this);
  }
  isRational() { return this.b.isZero(); }
  isReal() { return this.r > 0n; }
  add(o) { o = Surd.of(o, this.r); return new Surd(this.a.add(o.a), this.b.add(o.b), this.r === 1n ? o.r : this.r); }
  mul(o) {
    o = Surd.of(o, this.r);
    const r = this.r === 1n ? o.r : this.r;
    return new Surd(this.a.mul(o.a).add(this.b.mul(o.b).mul(new Q(r))), this.a.mul(o.b).add(this.b.mul(o.a)), r);
  }
  static of(v, r = 1n) {
    if (v instanceof Surd) { if (v.r !== 1n && r !== 1n && v.r !== r) throw new RangeError('異なる無理数どうしの計算'); return v; }
    return new Surd(Q.of(v), Q0, r);
  }
  // 数値（実数なら number、複素数なら {re, im}）
  toNumber() {
    const a = this.a.toNumber(), b = this.b.toNumber(), rn = Number(this.r);
    if (this.r > 0n) return a + b * Math.sqrt(rn);
    return { re: a, im: b * Math.sqrt(-rn) };
  }
  toTeX() {
    if (this.b.isZero()) return this.a.toTeX();
    const rr = babs(this.r);
    const rad = rr === 1n ? '' : `\\sqrt{${rr}}`;
    const unit = this.r < 0n ? (rr === 1n ? 'i' : `${rad}\\,i`) : rad;
    const bAbs = this.b.abs();
    let bs;
    if (bAbs.eq(Q1)) bs = unit;
    else if (bAbs.isInt()) bs = `${bAbs.n}${unit}`;
    else bs = `\\frac{${bAbs.n === 1n ? '' : bAbs.n}${unit}}{${bAbs.d}}`;
    const sgn = this.b.sign() < 0 ? '-' : '+';
    return this.a.isZero() ? (sgn === '-' ? '-' : '') + bs : `${this.a.toTeX()} ${sgn} ${bs}`;
  }
}

// ---------------------------------------------------------------- 根
// 有理根（重複度つき）と、残りの多項式（有理根を持たない）
export function rationalRoots(p) {
  p = P.norm(p);
  const roots = [];
  if (p.length <= 1) return { roots, rest: p, complete: true };
  let k = 0; while (k < p.length - 1 && p[k].isZero()) k++;
  if (k) { roots.push({ q: Q0, mult: k }); p = p.slice(k); }
  // 整数係数に
  let L = 1n; for (const c of p) L = L / bgcd(L, c.d) * c.d;
  let ints = p.map(c => c.n * (L / c.d));
  const g = ints.reduce((a, b) => bgcd(a, b), 0n) || 1n; ints = ints.map(x => x / g);
  const a0 = ints[0], an = ints[ints.length - 1];
  const dp = divisors(a0), dq = divisors(an);
  if (!dp || !dq || dp.length * dq.length > 200000) return { roots, rest: p, complete: false };
  const cands = new Map();
  for (const u of dp) for (const v of dq) for (const s of [1n, -1n]) { const c = new Q(s * u, v); cands.set(c.toString(), c); }
  let rest = p;
  for (const c of cands.values()) {
    let mult = 0;
    while (rest.length > 1 && P.eval(rest, c).isZero()) { rest = P.divmod(rest, [c.neg(), Q1]).q; mult++; }
    if (mult) roots.push({ q: c, mult });
  }
  roots.sort((x, y) => x.q.cmp(y.q));
  return { roots, rest, complete: true };
}

// 2次式 c0 + c1 x + c2 x^2 の根（Surd 2つ）
export function quadraticRoots(c) {
  const [c0, c1, c2] = c.map(Q.of);
  const D = c1.mul(c1).sub(c0.mul(c2).mul(4));
  // √(n/d) = √(n·d)/d = (s/d)√r
  const sp = squarePart(D.n * D.d);
  if (!sp) return null;
  const sgn = D.sign() < 0 ? -1n : 1n;
  const coef = new Q(sp.s, D.d);                         // √|D| = coef·√r
  const a = c1.neg().div(c2.mul(2)), b = coef.div(c2.mul(2)).abs();
  if (D.isZero()) return [new Surd(a), new Surd(a)];
  const r = sgn * sp.r;
  return [new Surd(a, b.neg(), r), new Surd(a, b, r)];
}

// 数値の根（アバース法）。係数は Q か number。戻り値：{re, im} の配列
export function numericRoots(p) {
  const c = P.norm(p).map(x => x.toNumber());
  const n = c.length - 1;
  if (n < 1) return [];
  const an = c[n];
  const a = c.map(x => x / an);
  // 根の大きさの上限（コーシー）
  const R = 1 + Math.max(...a.slice(0, n).map(Math.abs));
  let z = Array.from({ length: n }, (_, k) => { const t = 2 * Math.PI * k / n + 0.4; return { re: R * 0.5 * Math.cos(t), im: R * 0.5 * Math.sin(t) }; });
  const mul = (x, y) => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
  const div = (x, y) => { const d = y.re * y.re + y.im * y.im; return { re: (x.re * y.re + x.im * y.im) / d, im: (x.im * y.re - x.re * y.im) / d }; };
  const sub = (x, y) => ({ re: x.re - y.re, im: x.im - y.im });
  const add = (x, y) => ({ re: x.re + y.re, im: x.im + y.im });
  const evalPD = (x) => {
    let pv = { re: a[n], im: 0 }, dv = { re: 0, im: 0 };
    for (let i = n - 1; i >= 0; i--) { dv = add(mul(dv, x), pv); pv = add(mul(pv, x), { re: a[i], im: 0 }); }
    return [pv, dv];
  };
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      const [pv, dv] = evalPD(zi);
      if (pv.re === 0 && pv.im === 0) return zi;
      const ratio = div(pv, dv);
      let s = { re: 0, im: 0 };
      z.forEach((zj, j) => { if (j !== i) s = add(s, div({ re: 1, im: 0 }, sub(zi, zj))); });
      const w = div(ratio, sub({ re: 1, im: 0 }, mul(ratio, s)));
      moved = Math.max(moved, Math.hypot(w.re, w.im) / (1 + Math.hypot(zi.re, zi.im)));
      return sub(zi, w);
    });
    if (moved < 1e-15) break;
  }
  // 実数か複素数かは、ここでは決めない（虚部が小さいだけの複素数がある）。allRoots がシュトゥルム列で決める
  return z.sort((x, y) => x.re - y.re || x.im - y.im);
}

// 数値の根 x の近くの有理数（連分数の近似分数）で、本当に根になるものを探す（厳密に P(c) = 0 を確かめる）
function recoverRational(p, x) {
  if (!Number.isFinite(x)) return null;
  const cands = [];
  let h0 = 1n, h1 = 0n, k0 = 0n, k1 = 1n, y = x;
  for (let it = 0; it < 30; it++) {
    const a = Math.floor(y);
    if (!Number.isFinite(a) || Math.abs(a) > 1e17) break;
    const A = BigInt(a);
    [h0, h1] = [A * h0 + h1, h0]; [k0, k1] = [A * k0 + k1, k0];
    if (k0 > 10n ** 12n) break;
    cands.push(new Q(h0, k0));
    const fr = y - a; if (fr < 1e-12) break; y = 1 / fr;
  }
  for (const c of cands) if (P.eval(p, c).isZero()) return c;
  return null;
}

// 平方因子の分解（ユンの算法）：p = c·Π g_m^m（g_m は平方因子を持たず、互いに素、モニック）
export function squarefreeDecomposition(p) {
  p = P.norm(p);
  const out = [];
  if (P.deg(p) < 1) return out;
  let g = P.gcd(p, P.deriv(p)), w = P.divmod(P.monic(p), g).q, mult = 1;
  while (P.deg(w) >= 1) {
    const y = P.gcd(w, g), z = P.divmod(w, y).q;
    if (P.deg(z) >= 1) out.push({ poly: P.monic(z), mult });
    w = y; g = P.divmod(g, y).q; mult++;
  }
  return out;
}

// 数値の根 z の誤差の目安：円板 |w − z| ≤ n·|p(z)/p′(z)| には p の根がある（古典的な結果）。
//   p(z) は浮動小数点で評価するので、評価の丸め誤差の上限 2n·ε·Σ|c_i||z|^i を足す。浮動小数点の計算なので「目安」で、保証ではない
export function rootErr(poly, z) {
  const c = P.norm(poly).map(x => x.toNumber()), n = c.length - 1;
  let pr = c[n], pi = 0, dr = 0, di = 0, bound = Math.abs(c[n]);
  const az = Math.hypot(z.re, z.im);
  for (let i = n - 1; i >= 0; i--) {
    [dr, di] = [dr * z.re - di * z.im + pr, dr * z.im + di * z.re + pi];
    [pr, pi] = [pr * z.re - pi * z.im + c[i], pr * z.im + pi * z.re];
    bound = bound * az + Math.abs(c[i]);
  }
  const pv = Math.hypot(pr, pi) + 2 * n * Number.EPSILON * bound, dv = Math.hypot(dr, di);
  return dv > 0 ? n * pv / dv : Infinity;
}

// 多項式のすべての根：厳密に書けるもの（有理数・2次の無理数）と数値のもの
//   戻り値：[{ exact: Surd | null, approx: {re, im}, mult }]
export function allRoots(p) {
  p = P.norm(p);
  const out = [];
  const { roots, rest, complete } = rationalRoots(p);
  for (const r of roots) out.push({ exact: new Surd(r.q), approx: { re: r.q.toNumber(), im: 0 }, mult: r.mult });
  let restP = rest;
  // 有理根の候補が多すぎて調べきれなかったとき：数値の根に近い有理数を推測し、厳密に確かめて外す
  if (!complete) {
    for (let found = true; found && P.deg(restP) >= 1;) {
      found = false;
      for (const z of numericRoots(restP)) {
        if (Math.abs(z.im) > 1e-6 * (1 + Math.abs(z.re))) continue;
        const c = recoverRational(restP, z.re);
        if (!c) continue;
        let mult = 0;
        while (P.deg(restP) >= 1 && P.eval(restP, c).isZero()) { restP = P.divmod(restP, [c.neg(), Q1]).q; mult++; }
        out.push({ exact: new Surd(c), approx: { re: c.toNumber(), im: 0 }, mult });
        found = true; break;
      }
    }
  }
  // 残りの重根：平方因子の分解（gcd）で重複度をそろえる
  const pieces = [];
  if (P.deg(restP) >= 1) {
    let cur = P.monic(restP), mult = 1;
    // 単純な方法：gcd を繰り返して重複度ごとに分ける（ユンの算法）
    let g = P.gcd(cur, P.deriv(cur));
    let w = P.divmod(cur, g).q;
    while (P.deg(w) >= 1) {
      const y = P.gcd(w, g);
      const z = P.divmod(w, y).q;
      if (P.deg(z) >= 1) pieces.push({ poly: P.monic(z), mult });
      w = y; g = P.divmod(g, y).q; mult++;
    }
  }
  for (const { poly, mult } of pieces) {
    const d = P.deg(poly);
    if (d === 1) { const q = poly[0].neg().div(poly[1]); out.push({ exact: new Surd(q), approx: { re: q.toNumber(), im: 0 }, mult }); continue; }
    if (d === 2) {
      const rs = quadraticRoots(poly);
      if (rs) { for (const s of rs) { const v = s.toNumber(); out.push({ exact: s, approx: typeof v === 'number' ? { re: v, im: 0 } : v, mult }); } continue; }
    }
    // 実根の数はシュトゥルム列で厳密に数え、虚部の小さい順にその数だけを実数とする
    const zs = numericRoots(poly), k = sturmCount(poly);
    const order = zs.map((z, i) => [Math.abs(z.im), i]).sort((a, b) => a[0] - b[0]);
    const realIdx = new Set(order.slice(0, k).map(([, i]) => i));
    zs.forEach((z, i) => out.push({ exact: null, approx: realIdx.has(i) ? { re: z.re, im: 0 } : z, mult, err: rootErr(poly, z) }));
  }
  return out.sort((x, y) => x.approx.re - y.approx.re || x.approx.im - y.approx.im);
}

// シュトゥルム列：多項式 p の相異なる実根の個数（厳密。浮動小数点を使わない）
export function sturmCount(p) {
  p = P.norm(p);
  if (P.deg(p) < 1) return 0;
  const seq = [P.primitive(p), P.primitive(P.deriv(p))];
  while (P.deg(seq[seq.length - 1]) > 0) {
    const r = P.divmod(seq[seq.length - 2], seq[seq.length - 1]).r;
    if (!r.length) break;
    seq.push(P.primitive(r.map(c => c.neg())));   // 正の数倍は符号の変化の数を変えない
  }
  // 重根があるときは gcd で割った列と同じ数になる（最後の項で割っても符号の変化の数は変わらない）
  const changes = (signs) => { let c = 0, last = 0; for (const s of signs) { if (!s) continue; if (last && s !== last) c++; last = s; } return c; };
  const lead = (q) => q[q.length - 1].sign();
  const atNeg = seq.map(q => (P.deg(q) % 2 === 0 ? 1 : -1) * lead(q)), atPos = seq.map(lead);
  return changes(atNeg) - changes(atPos);
}
