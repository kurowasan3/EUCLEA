// 計算・可視化の拡張（Phase 3）：級数・常微分方程式・2 変数関数の計算の正しさ
//   node tests/calc3.test.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §7-2・§14「計算」・§20。既知の解・既知の値と照合する。
//   数値解は「誤差の推定値が実際の誤差以上」であることを確かめる（推定値が楽観的でないこと）。これらは部品の検査で、一般の入力での正しさの証明ではない。
import { taylor, partialSums, exactValue, readCenter, TAYLOR_MAX } from '../js/series.js';
import { integrate, solveChecked, readRHS, trajectory, fieldSamples, STOP_REASONS } from '../js/ode.js';
import { analyze2, gradientAt, stationaryPoints, contourLevels } from '../js/multivar.js';
import { validateTool, toolHref, fromWbArg } from '../js/tools.js';
import { applyWbArg } from '../js/workbench.js';
import { parse } from '../js/parser.js';
import { Q } from '../js/rational.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const qs = (q) => (q ? `${q.n}/${q.d}` : 'null');

// ---------------------------------------------------------------- 1. テイラー多項式
{
  const co = (f, a, k) => taylor(f, a, k).coeffs.map(c => c.q ? qs(c.q) : null);
  const fr = (xs) => xs.map(([p, q]) => `${p}/${q}`);
  ok(co('sin(x)', '0', 7).join() === fr([[0, 1], [1, 1], [0, 1], [-1, 6], [0, 1], [1, 120], [0, 1], [-1, 5040]]).join(), 'sin x の 7 次までの係数（0, 1, 0, −1/6, 0, 1/120, 0, −1/5040）');
  ok(co('cos(x)', '0', 6).join() === fr([[1, 1], [0, 1], [-1, 2], [0, 1], [1, 24], [0, 1], [-1, 720]]).join(), 'cos x の係数');
  ok(co('exp(x)', '0', 8).every((c, k) => c === `1/${[1, 1, 2, 6, 24, 120, 720, 5040, 40320][k]}`), 'e^x の係数 1/k!');
  ok(co('ln(1+x)', '0', 6).join() === fr([[0, 1], [1, 1], [-1, 2], [1, 3], [-1, 4], [1, 5], [-1, 6]]).join(), 'ln(1+x) の係数 (−1)^{k+1}/k');
  ok(co('1/(1-x)', '0', 5).every(c => c === '1/1'), '1/(1−x) の係数はすべて 1');
  ok(co('sqrt(x)', '4', 3).join() === fr([[2, 1], [1, 4], [-1, 64], [1, 512]]).join(), '√x の x = 4 のまわり（2, 1/4, −1/64, 1/512）');
  ok(co('x^3-2x', '1', 4).join() === fr([[-1, 1], [1, 1], [3, 1], [1, 1], [0, 1]]).join(), '多項式は展開し直しと一致（4 次以上は 0）');
  ok(co('(1+x)^(1/2)', '0', 4).join() === fr([[1, 1], [1, 2], [-1, 8], [1, 16], [-5, 128]]).join(), '二項級数 (1+x)^{1/2}');
  ok(co('atan(x)', '0', 5).join() === fr([[0, 1], [1, 1], [0, 1], [-1, 3], [0, 1], [1, 5]]).join(), 'arctan x の係数');
  ok(co('x^2', '1/3', 2).join() === fr([[1, 9], [2, 3], [1, 1]]).join(), '中心が分数でも厳密（x² の 1/3 のまわり）');
  // 中心・導関数の値が有理数でないときは、式のまま（厳密な式）で、値は正しい
  { const r = taylor('cos(x)', '1', 3); ok(r.coeffs.every(c => c.status === 'symbolic') && Math.abs(r.coeffs[0].value - Math.cos(1)) < 1e-15 && Math.abs(r.coeffs[2].value + Math.cos(1) / 2) < 1e-15 && /\\cos/.test(r.coeffs[0].tex), 'cos x の x = 1 のまわり：係数は式のまま、値は cos 1・−cos 1/2'); }
  { const r = taylor('exp(x)', 'pi', 2); ok(r.coeffs.every(c => c.status === 'symbolic') && Math.abs(r.coeffs[1].value - Math.exp(Math.PI)) < 1e-9, '中心 π：式のまま、値は e^π'); }
  // 剰余の次数：|f(a+h) − T_n(a+h)| / h^{n+1} が h を小さくしてもほぼ一定（n+1 次の無限小）
  for (const [f, a, k, c] of [['exp(x)', '0', 4, 1 / 120], ['sin(x)', '0', 6, -1 / 5040], ['ln(1+x)', '0', 3, -1 / 4]]) {
    // h を小さくしすぎると f − T の桁落ちで比が乱れるので、0.2・0.1・0.05 で見る
    const r = taylor(f, a, k), rat = [0.2, 0.1, 0.05].map(h => (r.f(+a + h) - r.T(+a + h)) / h ** (k + 1));
    ok(Math.abs(rat[2] - c) < 0.05 * Math.abs(c) && Math.abs(rat[2] - c) <= Math.abs(rat[0] - c), `${f}：剰余 / h^{${k + 1}} → 次の係数 ${c}（${rat.map(v => v.toFixed(6)).join(', ')}）`);
  }
  // 止める・読めない
  { const r = taylor('abs(x)', '0', 3); ok(r.order === 0 && r.stop && /1 次導関数が a で定まりません/.test(r.stop.reason), '|x| の 0：1 次で止める（微分できない点）'); }
  { const r = taylor('sqrt(x)', '0', 2); ok(r.order === 0 && r.stop, '√x の 0：1 次で止める'); }
  { const r = taylor('tan(x)', '0', TAYLOR_MAX); ok(r.order >= 5 && r.stop && /大きくなりすぎた/.test(r.stop.reason) && co('tan(x)', '0', 5).join() === fr([[0, 1], [1, 1], [0, 1], [1, 3], [0, 1], [2, 15]]).join(), `tan x：導関数の式が大きくなったら止める（${r.order} 次まで。それまでの係数は正しい）`); }
  ok(/定義されていません/.test(taylor('ln(x)', '0', 2).error || ''), 'a で f が定義されないと作らない');
  ok(/x 以外/.test(taylor('x*y', '0', 2).error || '') && /次数/.test(taylor('x', '0', 99).error || '') && /中心 a/.test(taylor('x', 'x', 2).error || ''), '読めない入力（文字・次数・中心）');
  ok(taylor('sin(x)', '0', 7).tex === 'x - \\frac{1}{6} x^{3} + \\frac{1}{120} x^{5} - \\frac{1}{5040} x^{7}', '多項式の TeX');
  ok(taylor('sqrt(x)', '4', 1).tex === '2 + \\frac{1}{4} (x - 4)' && taylor('x^2', '-1', 2).tex.includes('(x + 1)'), '中心が 0 でないときの (x − a)');
  // 決まった値
  const ev = (s) => qs(exactValue(parse(s)));
  ok(ev('(9/4)^(1/2)') === '3/2' && ev('8^(2/3)') === '4/1' && ev('2^(1/2)') === 'null' && ev('(-8)^(1/3)') === 'null' && ev('0^(-1/2)') === 'null', '有理数の指数：q 乗数のときだけ有理数（負の底・0 の負の指数は定めない）');
  ok(ev('sin(0)') === '0/1' && ev('cos(0)+exp(0)') === '2/1' && ev('ln(1)') === '0/1' && ev('sqrt(9/4)') === '3/2' && ev('sin(1)') === 'null' && ev('sqrt(2)') === 'null' && ev('pi') === 'null', '決まった値（sin 0・cos 0・e⁰・ln 1・√(平方数)）だけを有理数にする');
  ok(readCenter('1/3').q.eq(new Q(1n, 3n)) && !readCenter('pi').q && Math.abs(readCenter('pi').value - Math.PI) < 1e-15, '中心の読み取り');
}

// ---------------------------------------------------------------- 2. 級数の部分和
{
  const r = partialSums('1/k^2', 1, 10); ok(r.status === 'exact' && qs(r.sums[9].q) === '1968329/1270080', 'Σ_{k=1}^{10} 1/k² = 1968329/1270080（有理数の和）');
  const g = partialSums('(1/2)^k', 0, 20); ok(g.status === 'exact' && g.sums.every((s, i) => s.q.eq(new Q(2n).sub(new Q(1n, 2n ** BigInt(i))))), '等比級数の部分和 2 − 2^{−n}（すべて厳密に一致）');
  const h = partialSums('(-1)^k/(2k+1)', 0, 499); ok(Math.abs(h.sums[499].value - Math.PI / 4) < 1.1 / 1000 && h.sums.length === 500, 'ライプニッツ級数の 500 項（π/4 との差は 1/1000 程度）');
  const s = partialSums('sin(k)/k^2', 1, 50); ok(s.status === 'approx' && s.roundErr > 0 && !('q' in s.sums[0]), 'sin k / k²：有理数で求まらないので近似（丸めの目安つき）');
  { let t = 0; for (let k = 1; k <= 50; k++) t += Math.sin(k) / k / k; ok(Math.abs(s.sums[49].value - t) <= s.roundErr + 1e-15, '近似の和と素朴な和の差は丸めの目安以内'); }
  const u = partialSums('1/(k-3)', 1, 5); ok(u.undef === 3 && u.sums.length === 2, '項が定まらない k で止める');
  const f = partialSums('x^k', 0, 8); ok(f.kind === 'function' && [0.3, -0.7, 0.9].every(x => Math.abs(f.partial(8)(x) - (1 - x ** 9) / (1 - x)) < 1e-14), '関数の級数：部分和 S_8(x) = (1 − x⁹)/(1 − x)');
  ok(/k・x 以外/.test(partialSums('y/k', 1, 3).error || '') && /500/.test(partialSums('1/k', 1, 1000).error || '') && /始め/.test(partialSums('1/k', 5, 2).error || ''), '読めない入力');
}

// ---------------------------------------------------------------- 3. 常微分方程式
{
  const cases = [
    ['y', 0, 1, 3, t => Math.exp(t)],
    ['-2*x*y', 0, 1, 3, t => Math.exp(-t * t)],
    ['-y+sin(x)', 0, 0, 10, t => 0.5 * (Math.sin(t) - Math.cos(t) + Math.exp(-t))],
    ['y*(1-y)', 0, 0.1, 8, t => 1 / (1 + 9 * Math.exp(-t))],
    ['x+y', 0, 0, 2, t => Math.exp(t) - t - 1],
    ['sqrt(1-y^2)', 0, 0, 1.4, t => Math.sin(t)],
    ['y', 0, 1, -3, t => Math.exp(t)],
  ];
  for (const [f, t0, y0, t1, ex] of cases) {
    const R = readRHS('scalar', f), r = solveChecked(R.rhs, t0, [y0], t1, { scale: 10 });
    let act = 0; for (const p of r.pts) act = Math.max(act, Math.abs(p.y[0] - ex(p.t)));
    ok(!r.stop && r.pts.length === 241 && act < 1e-8 && r.est >= act && r.est > 0, `y′ = ${f}（${t0}→${t1}）：既知の解との差 ${act.toExponential(1)} ≤ 推定値 ${r.est.toExponential(1)}`);
  }
  // 連立：調和振動子（円）・減衰振動・ロトカ＝ヴォルテラの保存量
  { const R = readRHS('system', 'y', '-x'), r = solveChecked(R.rhs, 0, [1, 0], 20, { scale: 10 });
    let act = 0; for (const p of r.pts) act = Math.max(act, Math.hypot(p.y[0] - Math.cos(p.t), p.y[1] + Math.sin(p.t)));
    ok(!r.stop && act < 1e-8 && r.est >= act, `x′ = y, y′ = −x：(cos t, −sin t) との差 ${act.toExponential(1)} ≤ 推定値 ${r.est.toExponential(1)}`); }
  { const R = readRHS('system', 'y', '-x-y/5'), r = solveChecked(R.rhs, 0, [2, 0], 15, { scale: 10 });
    const w = Math.sqrt(1 - 0.01), ex = (t) => Math.exp(-t / 10) * (2 * Math.cos(w * t) + 0.2 / w * Math.sin(w * t));
    let act = 0; for (const p of r.pts) act = Math.max(act, Math.abs(p.y[0] - ex(p.t)));
    ok(!r.stop && act < 1e-8 && r.est >= act, `減衰振動 x″ + x′/5 + x = 0：既知の解との差 ${act.toExponential(1)} ≤ 推定値 ${r.est.toExponential(1)}`); }
  { const R = readRHS('system', 'x-x*y', '-y+x*y'), H = (x, y) => x - Math.log(x) + y - Math.log(y), r = solveChecked(R.rhs, 0, [2, 1], 30, { scale: 10 });
    const H0 = H(2, 1); let drift = 0; for (const p of r.pts) drift = Math.max(drift, Math.abs(H(p.y[0], p.y[1]) - H0));
    ok(!r.stop && drift < 1e-8, `ロトカ＝ヴォルテラ：保存量 x − ln x + y − ln y のずれ ${drift.toExponential(1)}`); }
  // 有限の時刻で発散：y′ = y², y(0) = 1（解 1/(1−x) は x = 1 で発散）
  { const R = readRHS('scalar', 'y^2'), r = solveChecked(R.rhs, 0, [1], 2, { scale: 10 });
    ok(r.stop && r.stop.reason === 'blowup' && Math.abs(r.stop.t - 1) < 1e-3 && r.pts.every(p => p.t < 1), `y′ = y²：x ≈ ${r.stop && r.stop.t.toFixed(5)} で「発散の可能性」として止め、x = 1 を越えて描かない`);
    let act = 0; for (const p of r.pts) act = Math.max(act, Math.abs(p.y[0] - 1 / (1 - p.t)));
    ok(r.est >= act, `止めるまでの区間でも推定値 ${r.est.toExponential(1)} ≥ 実際の誤差 ${act.toExponential(1)}`); }
  // 右辺が定まらない点：y′ = 1/(x−1) を 0 から 2 へ
  { const R = readRHS('scalar', '1/(x-1)'), r = solveChecked(R.rhs, 0, [0], 2, { scale: 10 });
    ok(r.stop && r.pts.every(p => p.t < 1) && ['undefined', 'stiff', 'blowup', 'disagree'].includes(r.stop.reason), `y′ = 1/(x − 1)：x = 1 の手前で止める（${r.stop && STOP_REASONS[r.stop.reason]}）`); }
  { const R = readRHS('scalar', 'sqrt(y)'), r = solveChecked(R.rhs, 0, [-1], 1, { scale: 10 });
    ok(r.stop && r.stop.reason === 'undefined' && r.pts.length === 1, 'y′ = √y、y(0) = −1：最初から定まらないので描かない'); }
  // 粗い解と細かい解は別の計算（出力の時刻に刻みを合わせない側がある）。推定値が 0 にならない
  { const f = (t, u) => [u[0]], ts = Array.from({ length: 100 }, (_, i) => (i + 1) * 0.03);
    const a = integrate(f, 0, [1], ts, { rtol: 1e-6, atol: 1e-9, clip: false }), b = integrate(f, 0, [1], ts, { rtol: 1e-10, atol: 1e-13 });
    const d = Math.max(...a.ys.map((y, i) => Math.abs(y[0] - b.ys[i][0])));
    ok(d > 0 && a.steps < b.steps, `粗い解（補間）と細かい解は別の計算で、差は 0 でない（${d.toExponential(1)}、刻みの数 ${a.steps} < ${b.steps}）`); }
  // 軌道・場
  { const box = { xmin: -4, xmax: 4, ymin: -3, ymax: 3 };
    const tr = trajectory(readRHS('scalar', 'x-y'), [0, 2], box);
    const L0 = tr.legs[0], L1 = tr.legs[1];
    ok(tr.legs.length === 2 && L0.pts[L0.pts.length - 1][0] === 4 && !L0.stop && L1.stop && L1.stop.reason === 'left' && L1.pts[L1.pts.length - 1][0] > -4, '1 階：x の増える向きは表示範囲の端まで。減る向きは解が範囲から大きく離れたところで止める（3e^{−x} が急に増える）');
    const ex = (x) => x - 1 + 3 * Math.exp(-x); let act = 0; for (const L of tr.legs) for (const [x, y] of L.pts) act = Math.max(act, Math.abs(y - ex(x)));
    ok(act <= tr.est && act < 1e-8, `y′ = x − y、y(0) = 2 の解 x − 1 + 3e^{−x} との差 ${act.toExponential(1)} ≤ 推定値 ${tr.est.toExponential(1)}`);
    const fs = fieldSamples(readRHS('scalar', 'y/x'), box, 8, 6); ok(fs.length === 48 && fs.every(s => Number.isFinite(s.vx) && Number.isFinite(s.vy)), '方向場の標本（値が定まる点だけ）');
    const fs2 = fieldSamples(readRHS('scalar', 'sqrt(x)'), box, 8, 6); ok(fs2.length === 24, '定まらない点（x < 0 の √x）は除く'); }
  // 入力
  const thr = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
  ok(/t を使えません/.test(thr(() => readRHS('system', 'y', '-x+t'))) && /x・y 以外/.test(thr(() => readRHS('scalar', 'a*y'))) && /空/.test(thr(() => readRHS('scalar', ''))), '読めない入力（連立の t・文字・空）');
}

// ---------------------------------------------------------------- 4. 2 変数関数
{
  const box = { xmin: -3, xmax: 3, ymin: -3, ymax: 3 };
  const A = analyze2('x^3-3x+y^2', box);
  ok(A.fx.status === 'exact' && A.fy.status === 'exact' && [[0.3, -1.2], [2, 1], [-1.7, 0.4]].every(([x, y]) => Math.abs(A.fx.fn(x, y) - (3 * x * x - 3)) < 1e-12 && Math.abs(A.fy.fn(x, y) - 2 * y) < 1e-12), '偏導関数 f_x = 3x² − 3・f_y = 2y');
  ok(A.fxx.fn(2, 0) === 12 && A.fxy.fn(1, 1) === 0 && A.fyy.fn(0, 0) === 2, '2 階の偏導関数');
  { const S = stationaryPoints(A); ok(S.points.length === 2 && S.points.every(p => p.status === 'exact') && S.points.map(p => `${qs(p.qx)},${qs(p.qy)}:${p.kind}`).join(' ') === '-1/1,0/1:saddle 1/1,0/1:min' && S.points[1].qD.eq(new Q(12n)), '停留点：(−1, 0) 鞍点・(1, 0) 極小（D = 12）を厳密に'); }
  const kinds = (f, b = box) => stationaryPoints(analyze2(f, b)).points.map(p => `${p.status === 'exact' ? `${qs(p.qx)},${qs(p.qy)}` : `${p.x.toFixed(6)},${p.y.toFixed(6)}`}:${p.kind}`).join(' ');
  ok(kinds('x^2+x*y+y^2-3x') === '2/1,-1/1:min', '2 次式の極小 (2, −1)');
  ok(kinds('x^2-y^2') === '0/1,0/1:saddle' && kinds('-(x^2)-2*y^2+4') === '0/1,0/1:max', '鞍点・極大');
  ok(kinds('x^4+y^4') === '0/1,0/1:undetermined' && kinds('x^3-3*x*y^2') === '0/1,0/1:undetermined', '退化した停留点（D = 0）は「2 次の判定では決まらない」');
  { const S = stationaryPoints(analyze2('x*y*exp(-(x^2+y^2)/2)', box)), pts = S.points;
    const want = [[-1, -1, 'max'], [-1, 1, 'min'], [0, 0, 'saddle'], [1, -1, 'min'], [1, 1, 'max']];
    ok(pts.length === 5 && want.every(([x, y, k], i) => Math.abs(pts[i].x - x) < 1e-9 && Math.abs(pts[i].y - y) < 1e-9 && pts[i].kind === k) && pts[2].status === 'exact' && pts[0].status === 'approx', 'xy e^{−(x²+y²)/2}：(±1, ±1) の極値は近似（e が入る）、原点の鞍点は厳密'); }
  { const S = stationaryPoints(analyze2('sin(x)*cos(y)', box)); ok(S.points.length === 4 && S.points.every(p => p.status === 'approx' && Math.abs(Math.abs(p.x) + Math.abs(p.y) - Math.PI / 2) < 1e-9), 'sin x cos y：表示範囲の 4 点（±π/2, 0）・（0, ±π/2）を近似で'); }
  ok(stationaryPoints(analyze2('x+y', box)).points.length === 0 && stationaryPoints(analyze2('(x^2+y^2)^(1/2)', box)).points.length === 0, '停留点の無い関数・微分できない点は、停留点にしない');
  { const G = gradientAt(analyze2('x^2*y+y^3', box), '1', '1/2'); ok(G.status === 'exact' && qs(G.qgx) === '1/1' && qs(G.qgy) === '7/4' && qs(G.qf) === '5/8', '勾配：(1, 1/2) で (1, 7/4)、値 5/8（厳密）'); }
  { const G = gradientAt(analyze2('x^2+y^2', box), 'pi', '1'); ok(G.status === 'approx' && Math.abs(G.gx - 2 * Math.PI) < 1e-12, '点に π を含むと近似'); }
  ok(gradientAt(analyze2('ln(x)+y', box), '-1', '0').status === 'none', '定義されない点では勾配を出さない');
  { const lv = contourLevels(A.f, box, 48, [2]); ok(lv.includes(2) && lv.length <= 12 && lv.every((v, i) => i === 0 || v > lv[i - 1]), '等高線の高さ：鞍点の値（2）を含み、昇順・12 本まで'); }
  ok(/x・y 以外/.test(analyze2('x*z', box).error || ''), '読めない入力');
}

// ---------------------------------------------------------------- 5. 道具の指定・URL
{
  const T = (s) => validateTool(s);
  ok(T({ engine: 'wb-series', kind: 'taylor', f: 'sin(x)', a: '0', n: 7 }).ok && T({ engine: 'wb-series', kind: 'sum', term: '1/k^2', k0: 1, n: 50 }).ok && T({ engine: 'wb-ode', kind: 'scalar', f: 'x-y', init: [[0, 1]] }).ok && T({ engine: 'wb-ode', kind: 'system', f: 'y', g: '-x' }).ok && T({ engine: 'wb-multi', f: 'x^2-y^2' }).ok, '新しい道具（級数・微分方程式・2 変数）を指定できる');
  ok(!T({ engine: 'wb-series', kind: 'taylor', f: 'x*y' }).ok && !T({ engine: 'wb-series', kind: 'taylor', f: 'x', n: 99 }).ok && !T({ engine: 'wb-series', kind: 'x' }).ok && !T({ engine: 'wb-ode', kind: 'system', f: 'y', g: 't' }).ok && !T({ engine: 'wb-ode', kind: 'scalar', f: 'y', init: [[0]] }).ok && !T({ engine: 'wb-multi', f: 'x*z' }).ok, '読めない指定は誤り');
  const specs = [
    { engine: 'wb-series', kind: 'taylor', f: 'sin(x)', a: '0', n: 7 },
    { engine: 'wb-series', kind: 'taylor', f: 'sqrt(x)', a: '1/4', n: 3 },
    { engine: 'wb-series', kind: 'sum', term: '(-1)^k/(2k+1)', k0: 0, n: 100 },
    { engine: 'wb-ode', kind: 'scalar', f: 'x-y', init: [[0, 2], [0, -1]] },
    { engine: 'wb-ode', kind: 'system', f: 'y', g: '-x-y/5', init: [[2, 0]] },
    { engine: 'wb-multi', f: 'x^3-3x+y^2' },
  ];
  for (const s of specs) {
    const h = toolHref(s), arg = decodeURIComponent(h.slice(4)), back = fromWbArg(arg);
    ok(h.startsWith('#wb=') && JSON.stringify(back) === JSON.stringify(s), `URL の往復：${h}`);
    const st = applyWbArg({ mode: 'calc', ser: {}, ode: {}, multi: {} }, arg);
    const same = s.engine === 'wb-series' ? st.mode === 'series' && st.ser.kind === s.kind && (s.kind === 'taylor' ? st.ser.f === s.f && st.ser.a === s.a && st.ser.n === s.n : st.ser.term === s.term && st.ser.k0 === s.k0 && st.ser.N === s.n)
      : s.engine === 'wb-ode' ? st.mode === 'ode' && st.ode.kind === s.kind && JSON.stringify(s.kind === 'scalar' ? st.ode.initS : st.ode.initP) === JSON.stringify(s.init) && (s.kind === 'scalar' ? st.ode.f === s.f : st.ode.fx === s.f && st.ode.gy === s.g)
      : st.mode === 'multi' && st.multi.f === s.f;
    ok(same, `ワークベンチが同じ状態で開く：${s.engine}・${s.kind || ''}`);
  }
}

console.log(`calc3: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
