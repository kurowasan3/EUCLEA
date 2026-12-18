// リッチ解説の検算（checks）を実行する。テスト（tests/rich.test.mjs）と、手で確かめるとき（node tools/rich_checks.mjs）に使う。
//   解説に書いた主張（値・導関数・固有値・極限・級数の和など）を cas.js・linalg.js・有理数の計算で確かめる。
//   mode：
//     exact   … 有理数（BigInt）の計算・記号の計算で確かめた
//     points  … 有理数の点で厳密に一致を確かめた（多項式の恒等式なら、各変数の次数 < 点の数 のとき証明になる）
//     numeric … 浮動小数点の数値計算で確かめた（証明ではない。許容誤差を添える）
//   どの mode も「人による確認」ではない。

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse, freeVars } from '../js/parser.js';
import { diff, simplify, strictCompile } from '../js/cas.js';
import { Q, Q0, Q1 } from '../js/rational.js';
import { parseMatrix, eigen, det, M } from '../js/linalg.js';
import { exactEval, exprOf, num } from '../js/plot.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qs = (x) => Q.parse(String(x));
const astOf = (ref, objects) => exprOf(ref, objects);
const numFn = (ast) => { const f = strictCompile(ast); return (scope) => { const v = f(scope); return typeof v === 'number' ? v : NaN; }; };
// 有理数の点（0 を避け、符号・大きさを散らす）
const PTS = ['-5/2', '-3/2', '-2/3', '1/3', '3/4', '5/4', '7/3', '3'].map(qs);

// 2つの式が等しいか：有理数の点で厳密に（どちらも有理式なら）、できなければ数値で
function sameExpr(a, b, vars, label) {
  const grid = vars.length === 1 ? PTS.map(p => ({ [vars[0]]: p })) : PTS.slice(0, 6).flatMap(p => PTS.slice(1, 7).map(q => ({ [vars[0]]: p, [vars[1]]: q })));
  let exact = true, n = 0;
  for (const g of grid) {
    const x = exactEval(a, g), y = exactEval(b, g);
    if (!x || !y) { exact = false; break; }
    if (!x.eq(y)) return { ok: false, mode: 'points', detail: `${label}：点 ${JSON.stringify(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.toString()])))} で ${x.toString()} ≠ ${y.toString()}` };
    n++;
  }
  if (exact) return { ok: true, mode: 'points', detail: `${label}：有理数の点 ${n} 個で厳密に一致` };
  const fa = numFn(a), fb = numFn(b);
  let checked = 0;
  for (let i = 0; i < 60; i++) {
    const s = {}; vars.forEach((v, k) => { s[v] = -2.7 + 5.3 * ((i * (k ? 0.618 : 0.414) + 0.37) % 1); });
    const x = fa(s), y = fb(s);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x - y) > 1e-9 * (1 + Math.abs(x))) return { ok: false, mode: 'numeric', detail: `${label}：${JSON.stringify(s)} で ${x} ≠ ${y}` };
    checked++;
  }
  return checked >= 20 ? { ok: true, mode: 'numeric', detail: `${label}：${checked} 点で相対誤差 1e-9 以内` } : { ok: false, mode: 'numeric', detail: `${label}：比べられる点が少なすぎます（${checked}）` };
}
function varsOf(...asts) { const s = new Set(); for (const a of asts) for (const v of freeVars(a)) s.add(v); return [...s].sort(); }

// 極限：数値で、近づけた点の列で誤差が小さくなり、最後に許容範囲に入るか
function limitCheck(c, objects) {
  const ast = astOf(c.expr, objects), v = c.var || 'x', f = numFn(ast);
  const L = num(c.expect, '極限の値').v, tol = c.tol ?? 1e-5 * (1 + Math.abs(L));
  let xs;
  if (c.to === 'inf') xs = [1e2, 1e3, 1e4, 1e5, 1e6];
  else {
    const a = num(c.to).v, sides = c.side === '+' ? [1] : c.side === '-' ? [-1] : [1, -1];
    const hs = c.hs || [1e-2, 1e-3, 1e-4, 1e-5];
    xs = sides.flatMap(sg => hs.map(h => a + sg * h));
  }
  const errs = xs.map(x => Math.abs(f({ [v]: x }) - L));
  if (errs.some(e => !Number.isFinite(e))) return { ok: false, mode: 'numeric', detail: '近づける点で値が定まりません' };
  const k = xs.length / (c.side || c.to === 'inf' ? 1 : 2);
  const last = c.side || c.to === 'inf' ? errs[errs.length - 1] : Math.max(errs[k - 1], errs[2 * k - 1]);
  const ok = last <= tol;
  return { ok, mode: 'numeric', detail: `${c.to === 'inf' ? `${v}=10^2…10^6` : `${v} → ${c.to}${c.side || ''}（距離 ${(c.hs || [1e-2, 1e-5]).at(0)}…${(c.hs || [1e-2, 1e-5]).at(-1)}）`} で誤差 ${errs.map(e => e.toExponential(1)).join(', ')}（許容 ${tol.toExponential(1)}）` };
}
// 級数の和：部分和と、比 a_{n+1}/a_n ≤ r < 1 からの残りの評価（浮動小数点の範囲で）
function seriesCheck(term, v, from, L, N = 200) {
  const f = numFn(term);
  // 項が浮動小数点で 0 に潰れる手前で止める（比が計算できなくなるので）
  while (N > from + 10 && !(Math.abs(f({ [v]: N + 52 })) > 1e-290)) N = Math.floor(N * 0.8);
  let S = 0;
  for (let n = from; n <= N; n++) S += f({ [v]: n });
  // 残り Σ_{n>N} |a_n| を、比 |a_{n+1}/a_n| が N から先で増えないこと（N…N+50 で確かめる）と等比級数で上から押さえる（交代級数も絶対値で）
  const A = (n) => Math.abs(f({ [v]: n }));
  const r = A(N + 1) / A(N);
  let tail = Infinity;
  if (r > 0 && r < 1) {
    let mono = true; for (let n = N; n < N + 50; n++) if (A(n + 2) / A(n + 1) > A(n + 1) / A(n) + 1e-15) mono = false;
    if (mono) tail = A(N + 1) / (1 - r);
  }
  const err = Math.abs(S - L);
  return { S, tail, ok: err <= tail + 1e-12 * (1 + Math.abs(L)) && tail < 1e-9 * (1 + Math.abs(L)), detail: `S_${N} = ${S}、|S_${N} − 和| = ${err.toExponential(2)}、残りの評価 ≤ ${tail.toExponential(2)}` };
}
// 階乗の比：fact: { num: [{ arg, pow }], den: [...] } を整数 n で厳密に
function factTerm(spec, n) {
  const fact = (k) => { let r = 1n; for (let i = 2n; i <= k; i++) r *= i; return r; };
  const at = (arg) => { const q = exactEval(parse(String(arg)), { n: Q.of(BigInt(n)) }); if (!q || !q.isInt() || q.sign() < 0) throw new Error(`${arg} が負でない整数になりません`); return q.n; };
  let nu = 1n, de = 1n;
  for (const t of spec.num || []) nu *= fact(at(t.arg)) ** BigInt(t.pow ?? 1);
  for (const t of spec.den || []) de *= fact(at(t.arg)) ** BigInt(t.pow ?? 1);
  return new Q(nu, de);
}
function matPow(A, n) { let R = M.id(A.length); for (let k = 0; k < n; k++) R = M.mul(R, A); return R; }
const matOf = (ref, objects) => parseMatrix(objects[ref] && objects[ref].type === 'matrix' ? objects[ref].value : ref);

export function runCheck(c, objects = {}) {
  try {
    switch (c.type) {
      case 'derivative': {
        const v = c.var || 'x', d = simplify(diff(astOf(c.of, objects), v)), e = parse(String(c.expect));
        return sameExpr(d, e, varsOf(d, e, astOf(c.of, objects)), `∂/∂${v}`);
      }
      case 'identity': {   // 式の恒等式 lhs = rhs
        const a = astOf(c.lhs, objects), b = astOf(c.rhs, objects);
        return sameExpr(a, b, varsOf(a, b), '恒等式');
      }
      case 'value': {
        const ast = c.of ? (c.d ? c.d.reduce((a, v) => simplify(diff(a, v)), astOf(c.of, objects)) : astOf(c.of, objects)) : parse(String(c.expr));
        const at = Object.fromEntries(Object.entries(c.at || {}).map(([k, x]) => [k, num(x)]));
        const want = num(c.expect, '期待する値');
        const allQ = Object.values(at).every(r => r.q);
        const q = allQ ? exactEval(ast, Object.fromEntries(Object.entries(at).map(([k, r]) => [k, r.q]))) : null;
        if (q && want.q) return { ok: q.eq(want.q), mode: 'exact', detail: `値 ${q.toString()}（期待 ${want.q.toString()}）` };
        const y = numFn(ast)(Object.fromEntries(Object.entries(at).map(([k, r]) => [k, r.v])));
        const tol = c.tol ?? 1e-12 * (1 + Math.abs(want.v));
        return { ok: Math.abs(y - want.v) <= tol, mode: 'numeric', detail: `値 ${y}（期待 ${want.v}、許容 ${tol.toExponential(1)}）` };
      }
      case 'critical-points': {   // f(x, y) の臨界点：書いた点で勾配が 0（厳密）＋ 範囲の中に他に無い（数値の探索）
        const f = astOf(c.of, objects), fx = simplify(diff(f, 'x')), fy = simplify(diff(f, 'y'));
        const pts = c.expect.map(([x, y]) => ({ x: qs(x), y: qs(y) }));
        for (const p of pts) { const a = exactEval(fx, p), b = exactEval(fy, p); if (!a || !b || !a.isZero() || !b.isZero()) return { ok: false, mode: 'exact', detail: `(${p.x}, ${p.y}) で勾配が 0 でない` }; }
        // ニュートン法を格子の各点から（[-R, R]^2）。見つかった零点がすべて書いた点のどれかか
        const R = c.range ?? 4, gx = numFn(fx), gy = numFn(fy);
        const hx = numFn(simplify(diff(fx, 'x'))), hxy = numFn(simplify(diff(fx, 'y'))), hyy = numFn(simplify(diff(fy, 'y')));
        const found = [];
        for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
          let x = -R + 2 * R * i / 24 + 0.013, y = -R + 2 * R * j / 24 - 0.007;
          for (let k = 0; k < 60; k++) {
            const s = { x, y }, a = gx(s), b = gy(s), p = hx(s), q = hxy(s), r = hyy(s), D = p * r - q * q;
            if (!Number.isFinite(D) || Math.abs(D) < 1e-14) break;
            const dx = (a * r - b * q) / D, dy = (p * b - q * a) / D;
            x -= dx; y -= dy;
            if (Math.hypot(dx, dy) < 1e-13) break;
          }
          if (Math.abs(x) <= R && Math.abs(y) <= R && Math.hypot(gx({ x, y }), gy({ x, y })) < 1e-9) found.push([x, y]);
        }
        const stray = found.find(([x, y]) => !pts.some(p => Math.hypot(x - p.x.toNumber(), y - p.y.toNumber()) < 1e-6));
        if (stray) return { ok: false, mode: 'numeric', detail: `書いていない臨界点の候補 (${stray[0]}, ${stray[1]})` };
        return { ok: true, mode: 'exact+numeric', detail: `書いた ${pts.length} 点で勾配が 0（厳密）。[-${R}, ${R}]² の 625 点からのニュートン法で他の零点は見つからない（数値の探索）` };
      }
      case 'hessian': {   // 臨界点の分類：D = f_xx f_yy − f_xy² と f_xx（厳密）
        const f = astOf(c.of, objects), fx = simplify(diff(f, 'x')), fy = simplify(diff(f, 'y'));
        const p = { x: qs(c.at[0]), y: qs(c.at[1]) };
        const a = exactEval(simplify(diff(fx, 'x')), p), b = exactEval(simplify(diff(fx, 'y')), p), d = exactEval(simplify(diff(fy, 'y')), p);
        const D = a.mul(d).sub(b.mul(b));
        const kind = D.sign() > 0 ? (a.sign() > 0 ? 'min' : 'max') : D.sign() < 0 ? 'saddle' : 'undetermined';
        return { ok: kind === c.expect, mode: 'exact', detail: `D = ${D.toString()}、f_xx = ${a.toString()} → ${kind}（期待 ${c.expect}）` };
      }
      case 'eigenvalues': {
        const A = matOf(c.matrix, objects), e = eigen(A);
        const got = e.values.flatMap(v => Array(v.mult).fill(v)).map(v => (v.exact && v.exact.isRational() ? v.exact.a.toString() : null));
        const want = c.expect.map(x => qs(x).toString());
        const ok = got.every(Boolean) && got.slice().sort().join() === want.slice().sort().join();
        return { ok, mode: 'exact', detail: `固有値 ${got.join(', ')}（期待 ${want.join(', ')}）` };
      }
      case 'eigenvector': {
        const A = matOf(c.matrix, objects), l = qs(c.lambda), v = String(c.vector).split(/[\s,]+/).filter(Boolean).map(qs);
        if (v.every(x => x.isZero())) return { ok: false, mode: 'exact', detail: '零ベクトル' };
        const Av = A.map(r => r.reduce((s, x, j) => s.add(x.mul(v[j])), Q0));
        const ok = Av.every((x, i) => x.eq(l.mul(v[i])));
        return { ok, mode: 'exact', detail: `Av = (${Av.join(', ')})、λv = (${v.map(x => l.mul(x)).join(', ')})` };
      }
      case 'diagonalization': {   // AP = PD、det P ≠ 0、P^{-1} の主張があれば P P^{-1} = E
        const A = matOf(c.matrix, objects), P = parseMatrix(c.P), D = parseMatrix(c.D);
        const ok1 = JSON.stringify(M.mul(A, P).map(r => r.map(String))) === JSON.stringify(M.mul(P, D).map(r => r.map(String)));
        let ok2 = true;
        if (c.Pinv) { const I = M.mul(P, parseMatrix(c.Pinv)); ok2 = I.every((r, i) => r.every((x, j) => x.eq(i === j ? Q1 : Q0))); }
        return { ok: ok1 && ok2, mode: 'exact', detail: `AP = PD：${ok1}${c.Pinv ? `、P·P⁻¹ = E：${ok2}` : ''}` };
      }
      case 'matrix-power-entry': {
        const A = matOf(c.matrix, objects), e = parse(String(c.expect)), [i, j] = c.entry, [n0, n1] = c.n || [1, 12];
        for (let n = n0; n <= n1; n++) {
          const got = matPow(A, n)[i][j], want = exactEval(e, { n: Q.of(BigInt(n)) });
          if (!want || !got.eq(want)) return { ok: false, mode: 'exact', detail: `n = ${n} で ${got} ≠ ${want}` };
        }
        return { ok: true, mode: 'exact', detail: `n = ${n0}…${n1} で A^n の (${i + 1},${j + 1}) 成分と式が一致（有理数）。すべての n についての証明ではない` };
      }
      case 'matrix': {   // 行列の式の値（A^2 など）
        const A = matOf(c.matrix, objects), got = matPow(A, c.power), want = parseMatrix(c.expect);
        const ok = got.every((r, i) => r.every((x, j) => x.eq(want[i][j])));
        return { ok, mode: 'exact', detail: `A^${c.power} = [${got.map(r => r.join(' ')).join('; ')}]` };
      }
      case 'determinant': {   // 行列式の値（厳密）
        const A = matOf(c.matrix, objects), d = det(A);
        return { ok: d.eq(qs(c.expect)), mode: 'exact', detail: `det = ${d}（期待 ${c.expect}）` };
      }
      case 'diagonalizable': {   // 対角化できるか（field：R なら実数の範囲、C なら複素数の範囲）。linalg.js の判定（重複度・最小多項式）
        const A = matOf(c.matrix, objects), dg = eigen(A).diag;
        const got = c.field === 'R' ? dg.ok && dg.field === 'R' : dg.ok;
        return { ok: got === c.expect, mode: 'exact', detail: `${c.field === 'R' ? '実数' : '複素数'}の範囲で対角化${got ? 'できる' : 'できない'}（${dg.why}）（期待 ${c.expect ? 'できる' : 'できない'}）` };
      }
      case 'limit': return limitCheck(c, objects);
      case 'series-sum': {
        const t = astOf(c.term, objects), r = seriesCheck(t, c.var || 'n', c.from ?? 1, num(c.expect).v, c.N || 200);
        return { ok: r.ok, mode: 'numeric', detail: r.detail };
      }
      case 'power-series': {   // Σ term(n, x) = closed(x) を、いくつかの x で
        const t = astOf(c.term, objects), cl = numFn(astOf(c.closed, objects));
        const out = [];
        for (const xs of c.at) {
          const x = num(xs).v, sub = { t: 'num', v: x };
          const tx = substituteVar(t, 'x', sub), L = cl({ x });
          const r = seriesCheck(tx, 'n', c.from ?? 1, L, c.N || 400);
          if (!r.ok) return { ok: false, mode: 'numeric', detail: `x = ${xs}：${r.detail}` };
          out.push(`x = ${xs}：${L}`);
        }
        return { ok: true, mode: 'numeric', detail: `部分和と残りの評価で一致：${out.join('、')}` };
      }
      case 'factorial-ratio': {   // b_{n+1}/b_n（b_n は階乗の積・商）が式 expect に等しい（n = 1…30 で厳密）
        const e = parse(String(c.expect));
        for (let n = 1; n <= 30; n++) {
          const r = factTerm(c.fact, n + 1).div(factTerm(c.fact, n)), w = exactEval(e, { n: Q.of(BigInt(n)) });
          if (!w || !r.eq(w)) return { ok: false, mode: 'exact', detail: `n = ${n} で ${r} ≠ ${w}` };
        }
        return { ok: true, mode: 'exact', detail: 'n = 1…30 で b_{n+1}/b_n と式が一致（有理数）' };
      }
      case 'factorial-value': {   // 階乗の積・商の n での値（厳密）
        const v = factTerm(c.fact, c.n);
        return { ok: v.eq(qs(c.expect)), mode: 'exact', detail: `n = ${c.n} で ${v}（期待 ${c.expect}）` };
      }
      case 'partial-sums': {   // 初めの部分和の値（厳密）
        const t = astOf(c.term, objects);
        let S = Q0;
        for (let n = c.from ?? 1; n <= c.N; n++) S = S.add(exactEval(t, { n: Q.of(BigInt(n)) }));
        return { ok: S.eq(qs(c.expect)), mode: 'exact', detail: `S_${c.N} = ${S}（期待 ${c.expect}）` };
      }
      default: return { ok: false, mode: '-', detail: `検算の種類「${c.type}」はありません` };
    }
  } catch (e) { return { ok: false, mode: '-', detail: `計算できません：${e.message}` }; }
}
function substituteVar(ast, v, node) {
  if (ast.t === 'var' && ast.n === v) return node;
  const o = { ...ast };
  for (const k of ['a', 'b']) if (o[k] && typeof o[k] === 'object') o[k] = substituteVar(o[k], v, node);
  if (Array.isArray(o.items)) o.items = o.items.map(x => substituteVar(x, v, node));
  return o;
}
export function runChecks(doc) {
  return (doc.checks || []).map(c => ({ id: c.id, type: c.type, claim: c.claim, ...runCheck(c, doc.objects || {}) }));
}
export function loadRichDocs(dir = path.join(ROOT, 'content', 'rich')) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => ({ file: f, doc: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const { file, doc } of loadRichDocs()) {
    console.log(`■ ${file}（${doc.review?.status}）`);
    for (const r of runChecks(doc)) { console.log(`  ${r.ok ? '✓' : '✗'} ${r.id} [${r.mode}] ${r.claim || ''}\n      ${r.detail}`); if (!r.ok) bad++; }
  }
  process.exit(bad ? 1 : 0);
}
