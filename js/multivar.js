// 2 変数関数：偏導関数・勾配・等高線・停留点（ワークベンチの「2 変数」。Phase 3。docs/design/LEARNING_SYSTEM_DESIGN.md §7-2 の 3・§20）
//   DOM を使わない。札の付け方は js/cas.js の冒頭の規則に従う。
//
//   偏導関数：記号微分（cas.diff を変数を指定して使う）。y（または x）を固定した 1 変数の関数として、数値微分と照合してから使う。
//   勾配：点が有理数で、値が有理数の計算で求まれば厳密、そうでなければ近似。
//   停留点：表示範囲の格子の点から出発するニュートン法（数値）。見つかった点を小さい分母の有理数に直し、
//     ∇f = 0 が有理数の計算で確かめられたら「厳密」。種類（極小・極大・鞍点）はヘッセ行列式 D = f_xx f_yy − f_xy² と f_xx の符号で判定し、
//     D = 0 なら 2 次の判定では決まらない（計算しない）。
//     数値の探索なので、表示範囲の外の停留点・見落とした停留点があり得る（「すべての停留点」とは言わない）。
//   等高線は「図」（描画。何も主張しない）。

import { parse, freeVars } from './parser.js';
import { Q } from './rational.js';
import { diff, simplify, texOf, fnOf, verifyDerivative, checkInput, strictCompile } from './cas.js';
import { exactValue, subst, qTeX } from './series.js';

export const FILE_VERSION = '0.34.0';
const NODE_MAX = 4000;

const compile2 = (ast) => { const g = strictCompile(ast); return (x, y) => { const v = g({ x, y }); return typeof v === 'number' ? v : NaN; }; };
function size(a) { return a.t === 'bin' ? 1 + size(a.a) + size(a.b) : a.t === 'neg' || a.t === 'call' ? 1 + size(a.a) : 1; }
function qNode(q) {
  const a = q.abs(), nn = (b) => ({ t: 'num', v: Number(b), raw: String(b) });
  const body = a.isInt() ? nn(a.n) : { t: 'bin', op: '/', a: nn(a.n), b: nn(a.d) };
  return q.sign() < 0 ? { t: 'neg', a: body } : body;
}
const at2 = (ast, qx, qy) => exactValue(subst(subst(ast, 'x', qNode(qx)), 'y', qNode(qy)));

// 偏導関数 ∂f/∂v を記号で求め、もう一方の変数を固定した 1 変数の関数として数値微分と照合する
function partial(ast, v, box) {
  let d;
  try { d = simplify(diff(ast, v)); } catch (e) { return { status: 'none', reason: `∂/∂${v} を記号で求められません（${e.message}）` }; }
  if (size(d) > NODE_MAX) return { status: 'none', reason: '導関数の式が大きくなりすぎました' };
  const w = v === 'x' ? 'y' : 'x';
  const [lo, hi] = v === 'x' ? [box.xmin, box.xmax] : [box.ymin, box.ymax];
  const [wlo, whi] = v === 'x' ? [box.ymin, box.ymax] : [box.xmin, box.xmax];
  const F = strictCompile(ast), D = strictCompile(d);
  let checked = 0, bad = false;
  for (let i = 0; i < 5; i++) {
    const c = wlo + (whi - wlo) * (i + 0.5) / 5 + 1e-3 * Math.sin(i * 7.31);   // 格子に乗らないように少しずらす
    const f1 = (t) => { const s = F({ [v]: t, [w]: c }); return typeof s === 'number' ? s : NaN; };
    const d1 = (t) => { const s = D({ [v]: t, [w]: c }); return typeof s === 'number' ? s : NaN; };
    const r = verifyDerivative(f1, d1, lo, hi, 16);
    checked += r.checked;
    if (r.bad != null) bad = true;
  }
  if (bad) return { status: 'none', failed: true, reason: `∂f/∂${v} の記号の計算が数値微分と合いませんでした（このアプリの計算の誤りの可能性があります）` };
  if (!checked) return { status: 'none', reason: `∂f/∂${v} を表示範囲で数値微分と照合できませんでした（滑らかでない点が多い・定義されない範囲が広い）` };
  return { status: 'exact', ast: d, tex: texOf(d), fn: compile2(d), checked };
}

// 分母の小さい有理数に近づける（連分数）。誤差が tol 以内のものだけ
function rationalize(v, tol, maxDen = 1000) {
  if (!Number.isFinite(v)) return null;
  let h0 = 1, h1 = Math.floor(v), k0 = 0, k1 = 1, x = v - Math.floor(v);
  for (let i = 0; i < 20 && Math.abs(h1 / k1 - v) > tol; i++) {
    if (x < 1e-15) break;
    const a = Math.floor(1 / x); x = 1 / x - a;
    [h0, h1] = [h1, a * h1 + h0]; [k0, k1] = [k1, a * k1 + k0];
    if (k1 > maxDen) return null;
  }
  return Math.abs(h1 / k1 - v) <= tol ? new Q(BigInt(h1), BigInt(k1)) : null;
}

// 2 変数関数 f(x, y) を調べる。box：表示範囲 { xmin, xmax, ymin, ymax }
export function analyze2(src, box) {
  const c = checkInput(src);
  if (c) return { error: c };
  let ast;
  try { ast = parse(src); } catch (e) { return { error: `式を読めません：${e.message}` }; }
  const bad = [...freeVars(ast)].filter(v => v !== 'x' && v !== 'y');
  if (bad.length) return { error: `x・y 以外の文字（${bad.join('・')}）は使えません` };
  const f = compile2(ast);
  const fx = partial(ast, 'x', box), fy = partial(ast, 'y', box);
  const out = { ast, tex: texOf(simplify(ast)), f, fx, fy, box };
  if (fx.status === 'exact' && fy.status === 'exact') {
    out.fxx = partial(fx.ast, 'x', box); out.fxy = partial(fx.ast, 'y', box);
    out.fyx = partial(fy.ast, 'x', box); out.fyy = partial(fy.ast, 'y', box);
  }
  out.levels = contourLevels(f, box);   // 停留点の高さを足す前の既定（画面は停留点の高さも足して選び直す）
  return out;
}

// 点 (x0, y0) での値と勾配。px・py は入力の文字列（有理数なら厳密に使う）
export function gradientAt(A, px, py) {
  const rd = (s) => { try { const a = parse(String(s)); if (freeVars(a).size) return null; const v = strictCompile(a)({}); return typeof v === 'number' && Number.isFinite(v) ? { v, q: exactValue(a) } : null; } catch { return null; } };
  const X = rd(px), Y = rd(py);
  if (!X || !Y) return { status: 'none', reason: '点の座標を数で入れてください' };
  const fv = A.f(X.v, Y.v);
  if (!Number.isFinite(fv)) return { status: 'none', reason: 'f がこの点で定義されていません' };
  if (A.fx.status !== 'exact' || A.fy.status !== 'exact') return { status: 'none', reason: '偏導関数を求められなかったので、勾配は出しません' };
  const gx = A.fx.fn(X.v, Y.v), gy = A.fy.fn(X.v, Y.v);
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return { status: 'none', reason: 'この点で偏微分係数が定まりません（微分できない点の可能性）' };
  const res = { x: X.v, y: Y.v, f: fv, gx, gy, status: 'approx' };
  if (X.q && Y.q) {
    const qf = at2(A.ast, X.q, Y.q), qx = at2(A.fx.ast, X.q, Y.q), qy = at2(A.fy.ast, X.q, Y.q);
    if (qf && qx && qy) Object.assign(res, { status: 'exact', qx: X.q, qy: Y.q, qf, qgx: qx, qgy: qy });
  }
  return res;
}

// 停留点の探索（数値）と分類
export function stationaryPoints(A, { n = 11, maxPoints = 12 } = {}) {
  if (!A.fxx || [A.fxx, A.fxy, A.fyy].some(p => p.status !== 'exact')) return { status: 'none', reason: '2 階の偏導関数を求められなかったので、停留点は探しません', points: [] };
  const { box } = A, sc = Math.max(box.xmax - box.xmin, box.ymax - box.ymin);
  const gx = A.fx.fn, gy = A.fy.fn, hxx = A.fxx.fn, hxy = A.fxy.fn, hyy = A.fyy.fn;
  const found = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let x = box.xmin + (box.xmax - box.xmin) * (i + 0.5) / n, y = box.ymin + (box.ymax - box.ymin) * (j + 0.5) / n, ok = false;
    // 退化した停留点（x⁴ + y⁴ の原点など）ではニュートン法の収束が 1 次に落ちるので、反復を多めにとる
    for (let it = 0; it < 300; it++) {
      const a = hxx(x, y), b = hxy(x, y), d = hyy(x, y), u = gx(x, y), v = gy(x, y);
      const det = a * d - b * b;
      if (![a, b, d, u, v].every(Number.isFinite) || Math.abs(det) < 1e-300) break;
      const dx = (d * u - b * v) / det, dy = (a * v - b * u) / det;
      x -= dx; y -= dy;
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) break;
      if (Math.hypot(dx, dy) < 1e-13 * (1 + Math.hypot(x, y)) || (gx(x, y) === 0 && gy(x, y) === 0)) { ok = true; break; }
    }
    if (!ok) continue;
    const pad = 0.02 * sc;
    if (x < box.xmin - pad || x > box.xmax + pad || y < box.ymin - pad || y > box.ymax + pad) continue;
    const res = Math.hypot(gx(x, y), gy(x, y));
    if (!(res <= 1e-8 * (1 + Math.abs(A.f(x, y))))) continue;
    if (found.some(p => Math.hypot(p.x - x, p.y - y) < 1e-6 * sc)) continue;
    found.push({ x, y, res });
    if (found.length >= maxPoints) break;
  }
  const points = found.map(p => classify(A, p)).sort((a, b) => a.x - b.x || a.y - b.y);
  return { status: points.length ? 'found' : 'none-found', points, note: '表示範囲の格子の点から出発した数値の探索です。範囲の外の停留点や、見落とした停留点があり得ます。' };
}
function classify(A, p) {
  const qx = rationalize(p.x, 1e-9), qy = rationalize(p.y, 1e-9);
  if (qx && qy) {
    const g1 = at2(A.fx.ast, qx, qy), g2 = at2(A.fy.ast, qx, qy);
    if (g1 && g2 && g1.isZero() && g2.isZero()) {
      const a = at2(A.fxx.ast, qx, qy), b = at2(A.fxy.ast, qx, qy), d = at2(A.fyy.ast, qx, qy), fv = at2(A.ast, qx, qy);
      if (a && b && d) {
        const D = a.mul(d).sub(b.mul(b));
        const kind = D.sign() > 0 ? (a.sign() > 0 ? 'min' : 'max') : D.sign() < 0 ? 'saddle' : 'undetermined';
        return { x: Number(qx.n) / Number(qx.d), y: Number(qy.n) / Number(qy.d), status: 'exact', qx, qy, qf: fv, D: Number(D.n) / Number(D.d), qD: D, qfxx: a, kind, tex: `(${qTeX(qx)},\\ ${qTeX(qy)})` };
      }
    }
  }
  const a = A.fxx.fn(p.x, p.y), b = A.fxy.fn(p.x, p.y), d = A.fyy.fn(p.x, p.y);
  const D = a * d - b * b, tol = 1e-7 * (1 + Math.abs(a * d) + b * b);
  const kind = D > tol ? (a > 0 ? 'min' : 'max') : D < -tol ? 'saddle' : 'undetermined';
  return { x: p.x, y: p.y, status: 'approx', res: p.res, D, kind };
}
export const KIND_JA = { min: '極小', max: '極大', saddle: '鞍点（極値ではない）', undetermined: 'D = 0：2 次の判定では決まらない' };

// 等高線の高さ：表示範囲で標本をとり、値の分布の 10%・20%・…・90% の点（分位点）を 2 桁に丸めたもの（重なりは除く。最大 9 本）。
//   等間隔にすると、x³ のように値の幅が大きい関数で、停留点のまわりの形が見えなくなるため。extra（停留点の値など）を足せる。これは描画のための選び方
export function contourLevels(f, box, n = 48, extra = []) {
  const vals = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const v = f(box.xmin + (box.xmax - box.xmin) * i / n, box.ymin + (box.ymax - box.ymin) * j / n);
    if (Number.isFinite(v)) vals.push(v);
  }
  if (vals.length < 4) return [];
  vals.sort((a, b) => a - b);
  const span = vals[vals.length - 1] - vals[0];
  const round2 = (v) => (v === 0 || !Number.isFinite(v) ? 0 : +v.toPrecision(2));
  const out = [];
  const add = (v) => { if (Number.isFinite(v) && !out.some(u => Math.abs(u - v) <= 1e-9 * (1 + span))) out.push(v); };
  for (const v of extra) add(+(+v).toPrecision(6));
  for (let q = 1; q <= 9; q++) add(round2(vals[Math.min(vals.length - 1, Math.floor(vals.length * q / 10))]));
  return out.sort((a, b) => a - b).slice(0, 12);
}
