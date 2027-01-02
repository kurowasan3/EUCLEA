// 常微分方程式の数値解（ワークベンチの「微分方程式」。Phase 3。docs/design/LEARNING_SYSTEM_DESIGN.md §7-2 の 2・§20）
//   DOM を使わない（node のテストで、既知の解との照合と「誤差の推定値が実際の誤差以上」を確かめる）。
//
//   解法：Dormand–Prince 5(4)（刻み幅の制御つきのルンゲ＝クッタ法）。
//   照合：同じ初期値を 2 つの許容誤差（粗い・細かい）で解き、同じ時刻の値を比べる。
//     ・描くのは細かい方の解。誤差の推定値として「2 つの解の差の最大値」を示す（細かい方の誤差より大きめの目安になる）。
//     ・差が描画の目安（表示範囲の大きさ × 1e-3）を超えたら、そこから先は描かない（理由を返す）。
//     ・値が定まらない（NaN・±∞）、大きくなりすぎる（発散の疑い）、刻み幅が小さくなりすぎる、反復の上限、のどれかでも止める。
//   これは数値解（近似）であって、解の存在・一意性・大域的な振る舞いの証明ではない。

import { parse, freeVars } from './parser.js';
import { strictCompile, checkInput } from './cas.js';

export const FILE_VERSION = '0.34.0';

// Dormand–Prince 5(4) の係数
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];
const EC = B5.map((b, i) => b - B4[i]);

export const STOP_REASONS = {
  undefined: '右辺の値が定まらない点（定義域の外・割る数が 0 など）に来た',
  blowup: '解の値が非常に大きくなった（有限の時刻で発散している可能性がある）',
  stiff: '刻み幅が小さくなりすぎた（解が急に変わる点・特異点の近く、または硬い方程式の可能性がある）',
  steps: '計算の回数の上限に達した',
  disagree: '2 つの許容誤差で解いた結果が食い違った（この先は数値解を信頼できない）',
  left: '表示範囲から大きく離れた',
};

// 1 歩（Dormand–Prince）。f(t, y) → 配列。戻り値：{ y5, err（成分ごとの誤差の推定） } か null（値が定まらない）
function dpStep(f, t, y, h) {
  const n = y.length, k = [];
  for (let s = 0; s < 7; s++) {
    const ys = y.slice();
    for (let j = 0; j < s; j++) { const a = A[s][j]; if (a) for (let i = 0; i < n; i++) ys[i] += h * a * k[j][i]; }
    const d = f(t + C[s] * h, ys);
    if (!d || d.some(v => !Number.isFinite(v))) return null;
    k.push(d);
  }
  const y5 = y.slice(), err = new Array(n).fill(0);
  for (let s = 0; s < 7; s++) for (let i = 0; i < n; i++) { y5[i] += h * B5[s] * k[s][i]; err[i] += h * EC[s] * k[s][i]; }
  return { y5, err, k0: k[0], k6: k[6] };   // k6 = f(t + h, y5)（最後の段の点は y5 そのもの）
}

// t0 から、出力の時刻 ts（単調。t0 と同じ向き）まで解く。
//   clip = true：刻みを出力の時刻にちょうど合わせる（細かい方の解。出力の値は刻みの端の値そのもの）
//   clip = false：刻みは誤差の制御だけで決め、出力の値は歩の両端の値と傾きから 3 次のエルミート補間で求める（粗い方の解。
//     刻みが出力の間隔に縛られないので、細かい方と本当に違う計算になる。補間の誤差も推定値の側に入る）
//   戻り値：{ ys（到達した出力の値）, stop: null | { reason, t } , steps }
export function integrate(f, t0, y0, ts, { rtol = 1e-6, atol = 1e-9, bound = 1e8, maxSteps = 50000, h0 = null, clip = true } = {}) {
  if (!clip) return integrateDense(f, t0, y0, ts, { rtol, atol, bound, maxSteps, h0 });
  const dir = ts.length && ts[ts.length - 1] < t0 ? -1 : 1;
  const span = Math.abs((ts.length ? ts[ts.length - 1] : t0) - t0) || 1;
  const hmin = span * 1e-13;
  let t = t0, y = y0.slice(), h = dir * Math.abs(h0 || span / 100), steps = 0;
  const f0 = f(t, y);
  if (!f0 || f0.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return { ys: [], stop: { reason: 'undefined', t }, steps };
  const ys = [];
  for (const tOut of ts) {
    while (dir * (tOut - t) > 0) {
      if (++steps > maxSteps) return { ys, stop: { reason: 'steps', t }, steps };
      let hh = h;
      const last = dir * (t + hh - tOut) >= 0;
      if (last) hh = tOut - t;
      const r = dpStep(f, t, y, hh);
      if (!r) {   // 値が定まらない：刻みを縮めて試し直し、縮めきったら止める
        if (Math.abs(hh) <= hmin) return { ys, stop: { reason: 'undefined', t }, steps };
        h = hh / 4; continue;
      }
      let e = 0;
      for (let i = 0; i < y.length; i++) e = Math.max(e, Math.abs(r.err[i]) / (atol + rtol * Math.max(Math.abs(y[i]), Math.abs(r.y5[i]))));
      if (e <= 1) {
        t = last ? tOut : t + hh; y = r.y5;
        if (y.some(v => Math.abs(v) > bound)) return { ys, stop: { reason: 'blowup', t }, steps };
        const grow = e === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * e ** -0.2));
        if (!last) h = hh * grow; else if (grow > 1) h = h * Math.min(grow, 2);
      } else {
        h = hh * Math.max(0.1, 0.9 * e ** -0.2);
        if (Math.abs(h) < hmin) return { ys, stop: { reason: 'stiff', t }, steps };
      }
    }
    ys.push(y.slice());
  }
  return { ys, stop: null, steps };
}

function integrateDense(f, t0, y0, ts, { rtol, atol, bound, maxSteps, h0 }) {
  const dir = ts.length && ts[ts.length - 1] < t0 ? -1 : 1;
  const tEnd = ts.length ? ts[ts.length - 1] : t0;
  const span = Math.abs(tEnd - t0) || 1, hmin = span * 1e-13;
  let t = t0, y = y0.slice(), h = dir * Math.abs(h0 || span / 100), steps = 0, j = 0;
  const f0 = f(t, y);
  if (!f0 || f0.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return { ys: [], stop: { reason: 'undefined', t }, steps };
  const ys = [];
  while (j < ts.length) {
    if (++steps > maxSteps) return { ys, stop: { reason: 'steps', t }, steps };
    let hh = h;
    if (dir * (t + hh - tEnd) > 0) hh = tEnd - t;
    const r = dpStep(f, t, y, hh);
    if (!r) { if (Math.abs(hh) <= hmin) return { ys, stop: { reason: 'undefined', t }, steps }; h = hh / 4; continue; }
    let e = 0;
    for (let i = 0; i < y.length; i++) e = Math.max(e, Math.abs(r.err[i]) / (atol + rtol * Math.max(Math.abs(y[i]), Math.abs(r.y5[i]))));
    if (e > 1) { h = hh * Math.max(0.1, 0.9 * e ** -0.2); if (Math.abs(h) < hmin) return { ys, stop: { reason: 'stiff', t }, steps }; continue; }
    const t1 = t + hh;
    // この歩に入る出力の時刻を、3 次のエルミート補間で
    while (j < ts.length && dir * (ts[j] - t1) <= 1e-15 * span) {
      const th = (ts[j] - t) / hh, h00 = (1 + 2 * th) * (1 - th) ** 2, h10 = th * (1 - th) ** 2, h01 = th * th * (3 - 2 * th), h11 = th * th * (th - 1);
      ys.push(y.map((v, i) => h00 * v + h10 * hh * r.k0[i] + h01 * r.y5[i] + h11 * hh * r.k6[i]));
      j++;
    }
    t = t1; y = r.y5;
    if (y.some(v => Math.abs(v) > bound)) return { ys, stop: { reason: 'blowup', t }, steps };
    h = hh * (e === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * e ** -0.2)));
  }
  return { ys, stop: null, steps };
}

// 2 つの許容誤差で解いて照合する。t0 → t1（t1 < t0 なら逆向き）
//   scale：表示範囲の大きさ（誤差の許容・描画の目安の基準）。box があれば、そこから大きく離れたら止める（誤りではない）
export function solveChecked(f, t0, y0, t1, { n = 240, scale = 10, box = null, keep = null } = {}) {
  const ts = Array.from({ length: n }, (_, i) => t0 + (t1 - t0) * (i + 1) / n);
  const coarse = integrate(f, t0, y0, ts, { rtol: 1e-6, atol: 1e-9 * scale, bound: 1e6 * scale, clip: false });
  const fine = integrate(f, t0, y0, ts, { rtol: 1e-10, atol: 1e-13 * scale, bound: 1e6 * scale, maxSteps: 200000 });
  const tol = 1e-3 * scale;
  const pts = [{ t: t0, y: y0.slice() }];
  let est = 0, stop = null;
  const m = Math.min(coarse.ys.length, fine.ys.length);
  for (let i = 0; i < m; i++) {
    const d = Math.max(...fine.ys[i].map((v, j) => Math.abs(v - coarse.ys[i][j])));
    if (!(d <= tol)) { stop = { reason: 'disagree', t: ts[i] }; break; }
    est = Math.max(est, d);
    pts.push({ t: ts[i], y: fine.ys[i] });
    if (box && keep && !keep(fine.ys[i], box)) { stop = { reason: 'left', t: ts[i] }; break; }
  }
  if (!stop && m < n) {
    const s = fine.ys.length < coarse.ys.length ? fine.stop : coarse.stop || fine.stop;
    stop = s ? { reason: s.reason, t: s.t } : { reason: 'steps', t: ts[m] };
  }
  return { pts, est, stop, tol };
}

// ---------------------------------------------------------------- 式から右辺を作る
//   scalar：y' = f(x, y)（x が独立変数）。system：x' = f(x, y)・y' = g(x, y)（自励系。独立変数は t、式に t は使わない）
export function readRHS(kind, fSrc, gSrc = '') {
  const one = (src, what) => {
    const c = checkInput(src);
    if (c) throw new Error(`${what}：${c}`);
    const ast = parse(src);
    const bad = [...freeVars(ast)].filter(v => v !== 'x' && v !== 'y');
    if (bad.length) throw new Error(`${what} に x・y 以外の文字（${bad.join('・')}）があります${bad.includes('t') ? '（連立の形では t を使えません。自励系 x′ = f(x, y)・y′ = g(x, y) だけを扱います）' : ''}`);
    const fn = strictCompile(ast);
    return { ast, fn: (x, y) => { const v = fn({ x, y }); return typeof v === 'number' ? v : NaN; } };
  };
  if (kind === 'scalar') {
    const F = one(fSrc, 'f(x, y)');
    return { kind, f: F, rhs: (t, u) => [F.fn(t, u[0])], slope: (x, y) => [1, F.fn(x, y)] };
  }
  if (kind === 'system') {
    const F = one(fSrc, 'f(x, y)'), G = one(gSrc, 'g(x, y)');
    return { kind, f: F, g: G, rhs: (t, u) => [F.fn(u[0], u[1]), G.fn(u[0], u[1])], slope: (x, y) => [F.fn(x, y), G.fn(x, y)] };
  }
  throw new Error(`種類「${kind}」は扱いません`);
}

// 方向場（scalar）・ベクトル場（system）の標本：格子の点 (x, y) と向き (vx, vy)。値が定まらない点は除く。これは「図」
export function fieldSamples(R, box, nx = 17, ny = 13) {
  const out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const x = box.xmin + (box.xmax - box.xmin) * (i + 0.5) / nx, y = box.ymin + (box.ymax - box.ymin) * (j + 0.5) / ny;
    const [vx, vy] = R.slope(x, y);
    if (Number.isFinite(vx) && Number.isFinite(vy)) out.push({ x, y, vx, vy });
  }
  return out;
}

// 初期値から、前向き・後ろ向きの両方に解く（表示範囲に合わせて）。点列は平面の点 [x, y]
//   scalar：独立変数 x を表示範囲の端まで。system：t を ±T まで（範囲から離れたら止める）
export function trajectory(R, p0, box, { T = 30, n = 300 } = {}) {
  const scale = Math.max(box.xmax - box.xmin, box.ymax - box.ymin);
  const far = { xmin: box.xmin - scale, xmax: box.xmax + scale, ymin: box.ymin - scale, ymax: box.ymax + scale };
  const inside = (u, b) => R.kind === 'scalar' ? (u[0] >= b.ymin && u[0] <= b.ymax) : (u[0] >= b.xmin && u[0] <= b.xmax && u[1] >= b.ymin && u[1] <= b.ymax);
  const legs = [];
  for (const dir of [1, -1]) {
    let r;
    if (R.kind === 'scalar') {
      const t1 = dir > 0 ? box.xmax : box.xmin;
      if (dir * (t1 - p0[0]) <= 0) { legs.push({ dir, pts: [p0.slice()], est: 0, stop: null }); continue; }
      r = solveChecked(R.rhs, p0[0], [p0[1]], t1, { n, scale, box: far, keep: inside });
      legs.push({ dir, pts: r.pts.map(p => [p.t, p.y[0]]), est: r.est, stop: r.stop, tol: r.tol });
    } else {
      r = solveChecked(R.rhs, 0, [p0[0], p0[1]], dir * T, { n, scale, box: far, keep: inside });
      legs.push({ dir, pts: r.pts.map(p => [p.y[0], p.y[1]]), est: r.est, stop: r.stop, tol: r.tol });
    }
  }
  return { p0, legs, est: Math.max(...legs.map(l => l.est)), scale };
}
