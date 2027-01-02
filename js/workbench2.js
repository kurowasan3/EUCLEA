// 数学ワークベンチの「級数」「微分方程式」「2 変数」（v0.18、Phase 3。docs/design/LEARNING_SYSTEM_DESIGN.md §7-2・§20）
//   計算は js/series.js・js/ode.js・js/multivar.js（DOM を使わない）。ここは入力・グラフ・結果の表示だけ。
//   札は 厳密・近似・図・計算しない。図（グラフに重ねた多項式・方向場・等高線）は何も主張しない。

import { taylor, partialSums, qTeX, TAYLOR_MAX, SUM_MAX } from './series.js';
import { readRHS, trajectory, STOP_REASONS } from './ode.js';
import { analyze2, gradientAt, stationaryPoints, contourLevels, KIND_JA } from './multivar.js';
import { fmt } from './cas.js';

export const FILE_VERSION = '0.34.0';

const PAL = ['#d9463b', '#2e9d5b', '#8e4fd6', '#e08a1e', '#1a9aa8', '#b3366b'];
const F_COL = '#2f6fdf';
const g6 = (v) => (Number.isFinite(v) ? fmt(v, 6) : '—');
const qOrNum = (q, v) => (q ? qTeX(q) : `\\approx ${g6(v)}`);

// 表示範囲が変わったら、少し待ってから描き直す（解き直す）
function onViewDebounced(g, fn, ms = 250) {
  let t = null, first = true;
  g.onView = () => { if (first) { first = false; return; } if (t) clearTimeout(t); t = setTimeout(() => { t = null; fn(); }, ms); };
  return () => { if (t) clearTimeout(t); g.onView = null; };
}

// ---------------------------------------------------------------- 級数（テイラー多項式・部分和）
export function seriesPanel(root, ctx, st, K) {
  const { esc } = ctx;
  const S = st.ser;
  root.innerHTML = `
    <div class="segment wb-sub" style="grid-template-columns:repeat(2,1fr)">
      <button data-k="taylor" class="${S.kind === 'taylor' ? 'on' : ''}" aria-pressed="${S.kind === 'taylor'}">テイラー多項式</button>
      <button data-k="sum" class="${S.kind === 'sum' ? 'on' : ''}" aria-pressed="${S.kind === 'sum'}">級数の部分和</button>
    </div>
    <div class="wb-ser-in"></div>
    <div class="wb-err" role="status"></div>
    <div class="gp wb-graph"></div>
    <div class="wb-legend muted wb-note"></div>
    <div class="wb-out" aria-live="polite"></div>`;
  const $ = (s) => root.querySelector(s);
  const g = ctx.mountGraph($('.wb-graph'), [], { mode: 'xy' });
  let timer = null;
  const inputs = () => {
    $('.wb-ser-in').innerHTML = S.kind === 'taylor' ? `
      <div class="wb-input"><span class="wb-fx">f(x) =</span><input id="wsf" value="${esc(S.f)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="f(x) の式"></div>
      <div class="wb-row">
        <label>中心 a <input id="wsa" value="${esc(S.a)}" aria-label="中心 a"></label>
        <label>次数 n <input id="wsn" type="number" min="0" max="${TAYLOR_MAX}" value="${S.n}" aria-label="次数 n"></label>
      </div>
      <div class="sliders"><div class="slider"><span class="name">n</span><input id="wsns" type="range" min="0" max="${TAYLOR_MAX}" step="1" value="${S.n}" aria-label="次数 n"></div></div>` : `
      <div class="wb-input"><span class="wb-fx">a<sub>k</sub> =</span><input id="wst" value="${esc(S.term)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="項 a_k の式（k の式。x を含めば関数の級数）"></div>
      <div class="wb-row">
        <label>k の始め <input id="wsk0" type="number" min="0" value="${S.k0}" aria-label="k の始め"></label>
        <label>終わり N <input id="wsN" type="number" min="0" max="${SUM_MAX}" value="${S.N}" aria-label="終わり N"></label>
      </div>`;
    root.querySelectorAll('.wb-ser-in input').forEach(el => el.addEventListener('input', () => {
      if (el.id === 'wsns') $('#wsn').value = el.value;
      if (el.id === 'wsn') { const s = $('#wsns'); if (s) s.value = el.value; }
      schedule();
    }));
  };
  const read = () => {
    if (S.kind === 'taylor') { S.f = $('#wsf').value; S.a = $('#wsa').value; S.n = Math.max(0, Math.min(TAYLOR_MAX, parseInt($('#wsn').value, 10) || 0)); }
    else { S.term = $('#wst').value; S.k0 = Math.max(0, parseInt($('#wsk0').value, 10) || 0); S.N = Math.max(0, parseInt($('#wsN').value, 10) || 0); }
    K.store(st);
  };
  const recompute = () => {
    timer = null; read();
    const err = $('.wb-err'), out = $('.wb-out'), leg = $('.wb-legend');
    g.layers = []; g.setExpressions([]);
    if (S.kind === 'taylor') {
      const r = taylor(S.f, S.a, S.n);
      err.textContent = r.error || '';
      if (r.error) { out.innerHTML = ''; leg.textContent = ''; g.draw(); return; }
      g.setExpressions([{ src: 'y=0', color: F_COL }]);
      if (g.items[0]) g.items[0].a = { kind: 'fx', f: (sc) => r.f(sc.x), params: new Set() };
      g.layers = [
        { kind: 'path', pts: sample(r.T, g), color: PAL[0], width: 2.5 },
        { kind: 'dot', x: r.center.value, y: r.f(r.center.value), color: PAL[0] },
      ];
      g.draw();
      leg.innerHTML = `<i class="wb-sw" style="background:${F_COL}"></i> f(x)　<i class="wb-sw" style="background:${PAL[0]}"></i> ${r.order} 次のテイラー多項式 ${K.badge('fig')}`;
      const coefRows = r.coeffs.map(c => `<tr><td>${c.k}</td><td>${K.m(c.tex)}</td><td>${c.status === 'exact' ? K.badge('exact') : c.status === 'symbolic' ? `${K.badge('exact')}<span class="muted small">式のまま（値 ≈ ${g6(c.value)}）</span>` : K.badge('approx')}</td></tr>`).join('');
      out.innerHTML = K.sec(`テイラー多項式（a = ${esc(S.a)} のまわり）`, r.exact ? 'exact' : 'exact', `
        ${K.m(`T_{${r.order}}(x) = ${r.tex}`, true)}
        ${r.stop ? `<p class="wb-note">${esc(r.stop.reason)}（${r.order} 次まで）。</p>` : ''}
        <div class="wb-table-wrap"><table class="wb-table"><thead><tr><th>k</th><th>係数 f<sup>(k)</sup>(a)/k!</th><th></th></tr></thead><tbody>${coefRows}</tbody></table></div>
        <p class="muted wb-note">各次の導関数は微分の規則を式に当てて求め、1 つ前の導関数の数値微分と照合してから使っています（照合は誤りを見つけるための検査で、正しさの証明ではありません）。係数は a と導関数の値が有理数で求まれば有理数、そうでなければ式のままです。</p>`)
        + K.sec('グラフの重ね描き', 'fig', `<p class="wb-note">f とテイラー多項式を重ねた図です。図は何も主張しません：a から離れたところで多項式が f に近いかどうか、次数を上げると f に近づくか（収束するか）は、このアプリは判定しません（剰余項の評価をしていません）。</p>`);
    } else {
      const r = partialSums(S.term, S.k0, S.N);
      err.textContent = r.error || '';
      if (r.error) { out.innerHTML = ''; leg.textContent = ''; g.draw(); return; }
      if (r.kind === 'function') {
        const Ns = [...new Set([S.k0, S.k0 + 1, S.k0 + 2, Math.round((S.k0 + S.N) / 2), S.N].filter(N => N >= S.k0 && N <= S.N))].slice(-5);
        g.layers = Ns.map((N, i) => ({ kind: 'path', pts: sample(r.partial(N), g), color: PAL[i % PAL.length], width: i === Ns.length - 1 ? 2.75 : 1.75, alpha: i === Ns.length - 1 ? 1 : 0.75 }));
        g.draw();
        leg.innerHTML = Ns.map((N, i) => `<i class="wb-sw" style="background:${PAL[i % PAL.length]}"></i> S<sub>${N}</sub>(x)`).join('　') + ' ' + K.badge('fig');
        out.innerHTML = K.sec('部分和の関数', 'fig', `${K.m(`S_N(x) = \\sum_{k=${S.k0}}^{N} a_k(x)`, true)}<p class="wb-note">x を含む項なので、部分和 S<sub>N</sub>(x) を x の関数として重ねて描きました（図）。項の値が定まらない x では描きません。級数が収束するか・どの x で収束するかは判定しません（計算しない）。</p>`);
      } else {
        const pts = r.sums.map(s => [s.k, s.value]);
        g.layers = [{ kind: 'path', pts, color: PAL[1], width: 1.5, alpha: 0.6 }, ...pts.slice(-60).map(([x, y]) => ({ kind: 'dot', x, y, color: PAL[1] }))];
        const ys = pts.map(p => p[1]).filter(Number.isFinite);
        if (ys.length) { const lo = Math.min(...ys), hi = Math.max(...ys), pad = Math.max(1e-9, (hi - lo) * 0.15 || Math.abs(hi) * 0.2 || 1); g.setView({ xmin: S.k0 - 1, xmax: S.N + 1, ymin: lo - pad, ymax: hi + pad, free: true }); }
        g.draw();
        leg.innerHTML = `<i class="wb-sw" style="background:${PAL[1]}"></i> 点 (n, S<sub>n</sub>) ${K.badge('fig')}`;
        const last = r.sums[r.sums.length - 1];
        const show = r.sums.length <= 12 ? r.sums : [...r.sums.slice(0, 6), null, ...r.sums.slice(-5)];
        const rows = show.map(s => s ? `<tr><td>${s.k}</td><td>${s.q ? K.m(qTeX(s.q)) : ''}</td><td>${g6(s.value)}</td></tr>` : '<tr><td>⋮</td><td></td><td></td></tr>').join('');
        out.innerHTML = (last ? K.sec(`部分和 S<sub>${last.k}</sub>`, r.status, `
          ${K.m(`S_{${last.k}} = \\sum_{k=${S.k0}}^{${last.k}} a_k ${last.q ? '= ' + qTeX(last.q) : ''} ${last.q ? '\\approx' : '\\approx'} ${g6(last.value)}`, true)}
          ${r.status === 'exact' ? '<p class="muted wb-note">項がすべて有理数で求まったので、有理数の和として計算しました（丸めていません）。</p>' : `<p class="muted wb-note">浮動小数点の和です（丸めの誤差の目安 ${r.roundErr.toExponential(1)} 以下）。</p>`}
          ${r.undef != null ? `<p class="wb-note">k = ${r.undef} で項の値が定まらないので、そこで止めました。</p>` : ''}
          <div class="wb-table-wrap"><table class="wb-table"><thead><tr><th>n</th><th>S<sub>n</sub>（有理数）</th><th>値</th></tr></thead><tbody>${rows}</tbody></table></div>`) : K.sec('部分和', 'none', `<p>k = ${r.undef} で項の値が定まりません。</p>`))
          + K.sec('収束について', 'none', '<p class="wb-note">有限個の部分和を計算しただけなので、級数が収束するか・和がいくつかは判定しません。部分和が落ち着いて見えても、収束の証明にはなりません（例：調和級数 1/k の部分和はゆっくり増え続けます）。</p>');
      }
    }
    K.renderMath(root, ctx);
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 150); };
  root.querySelectorAll('.wb-sub button').forEach(b => b.addEventListener('click', () => {
    if (S.kind === b.dataset.k) return;
    S.kind = b.dataset.k; K.store(st);
    root.querySelectorAll('.wb-sub button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    g.setView({ xmin: -6, xmax: 6, ymin: -4, ymax: 4 });
    inputs(); recompute();
  }));
  inputs();
  const off = onViewDebounced(g, () => { if (S.kind === 'taylor' || (S.kind === 'sum' && /x/.test(S.term))) recompute(); });
  requestAnimationFrame(recompute);
  return () => { if (timer) clearTimeout(timer); off(); };
}
// 画面の幅の点で標本をとる（NaN で線を切る。急に跳ぶところも切る）
function sample(fn, g, n = 480) {
  const b = g.bounds(), pts = [], span = b.ymax - b.ymin;
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const x = b.xmin + (b.xmax - b.xmin) * i / n;
    let y = fn(x);
    if (!Number.isFinite(y)) y = NaN;
    if (prev != null && Number.isFinite(prev) && Number.isFinite(y) && Math.abs(y - prev) > 4 * span) pts.push([NaN, NaN]);
    pts.push([x, y]); prev = y;
  }
  return pts;
}

// ---------------------------------------------------------------- 微分方程式（方向場・解曲線・相図）
export function odePanel(root, ctx, st, K) {
  const { esc } = ctx;
  const O = st.ode;
  root.innerHTML = `
    <div class="segment wb-sub" style="grid-template-columns:repeat(2,1fr)">
      <button data-k="scalar" class="${O.kind === 'scalar' ? 'on' : ''}" aria-pressed="${O.kind === 'scalar'}">1 階 y′ = f(x, y)</button>
      <button data-k="system" class="${O.kind === 'system' ? 'on' : ''}" aria-pressed="${O.kind === 'system'}">連立（相図）</button>
    </div>
    <div class="wb-ode-in"></div>
    <div class="wb-err" role="status"></div>
    <div class="gp wb-graph"></div>
    <div class="wb-legend muted wb-note"></div>
    <div class="btn-row" style="margin-top:8px"><button class="btn wb-clear">初期値をすべて消す</button></div>
    <p class="muted wb-hint">グラフをタップすると、その点を初期値にした解曲線を足します（4 本まで。古いものから消えます）。</p>
    <div class="wb-out" aria-live="polite"></div>`;
  const $ = (s) => root.querySelector(s);
  const g = ctx.mountGraph($('.wb-graph'), [], { mode: 'xy' });
  let timer = null;
  const inputs = () => {
    $('.wb-ode-in').innerHTML = O.kind === 'scalar' ? `
      <div class="wb-input"><span class="wb-fx">y′ =</span><input id="wof" value="${esc(O.f)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="y′ = f(x, y) の右辺"></div>` : `
      <div class="wb-input"><span class="wb-fx">x′ =</span><input id="wof" value="${esc(O.fx)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="x′ = f(x, y) の右辺"></div>
      <div class="wb-input" style="margin-top:6px"><span class="wb-fx">y′ =</span><input id="wog" value="${esc(O.gy)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="y′ = g(x, y) の右辺"></div>`;
    root.querySelectorAll('.wb-ode-in input').forEach(el => el.addEventListener('input', schedule));
  };
  const pts = () => (O.kind === 'scalar' ? O.initS : O.initP);
  const recompute = () => {
    timer = null;
    if (O.kind === 'scalar') O.f = $('#wof').value; else { O.fx = $('#wof').value; O.gy = $('#wog').value; }
    K.store(st);
    const err = $('.wb-err'), out = $('.wb-out'), leg = $('.wb-legend');
    let R;
    try { R = O.kind === 'scalar' ? readRHS('scalar', O.f) : readRHS('system', O.fx, O.gy); err.textContent = ''; }
    catch (e) { err.textContent = e.message; g.layers = []; g.draw(); out.innerHTML = ''; leg.textContent = ''; return; }
    const box = g.bounds();
    const trs = pts().map(p => trajectory(R, p, box));
    g.layers = [{ kind: 'field', slope: R.slope, arrows: O.kind === 'system' }];
    trs.forEach((tr, i) => {
      for (const L of tr.legs) g.layers.push({ kind: 'path', pts: L.pts, color: PAL[i % PAL.length], width: 2.5 });
      g.layers.push({ kind: 'dot', x: tr.p0[0], y: tr.p0[1], color: PAL[i % PAL.length] });
    });
    g.draw();
    leg.innerHTML = `${O.kind === 'scalar' ? '短い線分：方向場（各点での傾き f(x, y)）' : '短い矢印：ベクトル場 (f, g) の向き（長さはそろえた）'} ${K.badge('fig')}　色の線：数値解 ${K.badge('approx')}`;
    const dir = (L) => (O.kind === 'scalar' ? (L.dir > 0 ? 'x が増える向き' : 'x が減る向き') : (L.dir > 0 ? 't が増える向き' : 't が減る向き'));
    const rows = trs.map((tr, i) => `<li><i class="wb-sw" style="background:${PAL[i % PAL.length]}"></i> 初期値 ${K.m(O.kind === 'scalar' ? `y(${g6(tr.p0[0])}) = ${g6(tr.p0[1])}` : `(x, y)(0) = (${g6(tr.p0[0])},\\ ${g6(tr.p0[1])})`)}：誤差の推定値 ${tr.est.toExponential(1)}
      ${tr.legs.filter(L => L.stop && L.stop.reason !== 'left').map(L => `<br><span class="wb-note">${dir(L)}：${O.kind === 'scalar' ? 'x' : 't'} ≈ ${g6(L.stop.t)} で止めました（${esc(STOP_REASONS[L.stop.reason] || L.stop.reason)}）</span>`).join('')}</li>`).join('');
    out.innerHTML = K.sec('数値解', trs.length ? 'approx' : 'none', trs.length ? `<ul class="wb-list">${rows}</ul>
      <p class="muted wb-note">刻み幅を自動で調整するルンゲ＝クッタ法（Dormand–Prince 5(4)）で、許容誤差を 2 通りに変えて解き、細かい方を描いています。誤差の推定値は 2 つの解の差の最大値で、描いた解の誤差の目安です（保証ではありません）。2 つの解が食い違った・値が定まらない・大きくなりすぎた点で止め、その先は描きません。</p>` : '<p>グラフをタップして初期値を選んでください。</p>')
      + K.sec('方向場・図について', 'fig', `<p class="wb-note">${O.kind === 'scalar' ? '方向場は、格子の各点で傾き f(x, y) の向きに引いた短い線分です。' : 'ベクトル場の矢印は、各点での速度 (f, g) の向きです（長さはそろえています）。'}図は何も主張しません。解の存在・一意性、平衡点の安定性、解が長い時間のあとどうなるかは、図や数値解からは証明できません（判定しません）。</p>`);
    K.renderMath(root, ctx);
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 200); };
  g.onTap = (tr) => {
    const p = [+tr.x.toPrecision(4), +tr.y.toPrecision(4)];
    const list = pts(); list.push(p); while (list.length > 4) list.shift();
    K.store(st); g.trace = null; recompute();
  };
  root.querySelectorAll('.wb-sub button').forEach(b => b.addEventListener('click', () => {
    if (O.kind === b.dataset.k) return;
    O.kind = b.dataset.k; K.store(st);
    root.querySelectorAll('.wb-sub button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    inputs(); recompute();
  }));
  $('.wb-clear').addEventListener('click', () => { pts().length = 0; K.store(st); recompute(); });
  inputs();
  const off = onViewDebounced(g, recompute, 350);
  requestAnimationFrame(recompute);
  return () => { if (timer) clearTimeout(timer); off(); };
}

// ---------------------------------------------------------------- 2 変数（偏導関数・勾配・等高線・停留点）
export function multiPanel(root, ctx, st, K) {
  const { esc } = ctx;
  const Mv = st.multi;
  root.innerHTML = `
    <div class="wb-input"><span class="wb-fx">f(x, y) =</span><input id="wmf" value="${esc(Mv.f)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="f(x, y) の式"></div>
    <div class="wb-err" role="status"></div>
    <div class="gp wb-graph"></div>
    <div class="wb-legend muted wb-note"></div>
    <div class="wb-row">
      <label>勾配を見る点 x <input id="wmx" inputmode="decimal" value="${esc(Mv.px)}" aria-label="点の x 座標"></label>
      <label>y <input id="wmy" inputmode="decimal" value="${esc(Mv.py)}" aria-label="点の y 座標"></label>
    </div>
    <p class="muted wb-hint">グラフをタップすると、その点の勾配ベクトルを出します。</p>
    <div class="wb-out" aria-live="polite"></div>`;
  const $ = (s) => root.querySelector(s);
  const g = ctx.mountGraph($('.wb-graph'), [], { mode: 'xy' });
  let timer = null;
  const recompute = () => {
    timer = null;
    Mv.f = $('#wmf').value; Mv.px = $('#wmx').value; Mv.py = $('#wmy').value; K.store(st);
    const err = $('.wb-err'), out = $('.wb-out'), leg = $('.wb-legend');
    const box = g.bounds();
    const A = analyze2(Mv.f, box);
    err.textContent = A.error || '';
    if (A.error) { g.setExpressions([]); g.layers = []; g.draw(); out.innerHTML = ''; leg.textContent = ''; return; }
    // 等高線：f(x, y) = c を陰関数として描く（グラフのタブと同じ描き方）
    const G = A.fx.status === 'exact' && A.fy.status === 'exact' ? gradientAt(A, Mv.px, Mv.py) : { status: 'none', reason: '偏導関数を求められませんでした' };
    const S = stationaryPoints(A);
    // 等高線：値の分布から選んだ高さに、鞍点・判定できない停留点を通る高さを足す（形の分かれ目が見えるように）
    const lv = contourLevels(A.f, box, 48, S.points.filter(p => p.kind === 'saddle' || p.kind === 'undetermined').map(p => A.f(p.x, p.y)));
    g.setExpressions(lv.map((c, i) => ({ src: `${Mv.f}=${c}`, color: PAL[i % PAL.length] })));
    g.layers = [];
    if (G.status !== 'none') {
      const span = Math.max(box.xmax - box.xmin, box.ymax - box.ymin), m = Math.hypot(G.gx, G.gy), L = m > 0 ? Math.min(0.25 * span, m) / m : 0;
      g.layers.push({ kind: 'dot', x: G.x, y: G.y, color: '#333' });
      if (m > 0) g.layers.push({ kind: 'arrow', x0: G.x, y0: G.y, x1: G.x + G.gx * L, y1: G.y + G.gy * L, color: '#e08a1e', label: '' });
    }
    for (const p of S.points) g.layers.push({ kind: 'dot', x: p.x, y: p.y, color: p.kind === 'min' ? '#2e9d5b' : p.kind === 'max' ? '#d9463b' : p.kind === 'saddle' ? '#8e4fd6' : '#6b7280', hollow: p.kind === 'undetermined' });
    g.draw();
    leg.innerHTML = `色の線：等高線 f(x, y) = c（c = ${lv.map(g6).join(', ')}。値の分布から選び、鞍点を通る高さを足した） ${K.badge('fig')}　橙の矢印：勾配（長すぎるときは縮めて描く）　点：停留点（緑 極小・赤 極大・紫 鞍点・白抜き 判定できない）`;
    const part = (label, p) => p && p.status === 'exact' ? `<li>${K.m(`${label} = ${p.tex}`)}</li>` : `<li>${K.m(label)}：${esc((p && p.reason) || '求めていません')}</li>`;
    const sec1 = K.sec('偏導関数', A.fx.status === 'exact' && A.fy.status === 'exact' ? 'exact' : 'none', `<ul class="wb-list">
        ${part('f_x', A.fx)}${part('f_y', A.fy)}${A.fxx ? part('f_{xx}', A.fxx) + part('f_{xy}', A.fxy) + part('f_{yy}', A.fyy) : ''}</ul>
        <p class="muted wb-note">偏微分の規則を式に当てて求め、もう一方の変数を固定した 1 変数の関数として数値微分と照合しました（照合は正しさの証明ではありません）。式は f の定義域の中で、微分できる点でだけ意味を持ちます。${A.fxy && A.fyx && A.fxy.status === 'exact' && A.fyx.status === 'exact' && A.fxy.tex !== A.fyx.tex ? `f<sub>yx</sub> は ${K.m(A.fyx.tex)} と別の形で求まりました（式の形が違っても同じ関数のことがあります）。` : ''}</p>`);
    const sec2 = G.status === 'none' ? K.sec('勾配', 'none', `<p>${esc(G.reason)}</p>`) : K.sec('勾配', G.status, `${K.m(`\\nabla f(${G.status === 'exact' ? qTeX(G.qx) : g6(G.x)},\\ ${G.status === 'exact' ? qTeX(G.qy) : g6(G.y)}) = \\left(${qOrNum(G.qgx, G.gx)},\\ ${qOrNum(G.qgy, G.gy)}\\right)`, true)}
        <p class="muted wb-note">f の値 ${G.status === 'exact' ? K.m(qTeX(G.qf)) : '≈ ' + g6(G.f)}。勾配は等高線に垂直で、f が最も速く増える向きです（偏微分可能なだけでは成り立たず、f が全微分可能な点で成り立つ性質です）。</p>`);
    const rowsS = S.points.map(p => `<li>${p.status === 'exact' ? K.m(p.tex) + ' ' + K.badge('exact') : K.m(`(${g6(p.x)},\\ ${g6(p.y)})`) + ' ' + K.badge('approx')}：${esc(KIND_JA[p.kind])}${p.status === 'exact' ? `（${K.m(`D = ${qTeX(p.qD)}`)}${p.qD.sign() > 0 ? `、${K.m(`f_{xx} = ${qTeX(p.qfxx)}`)}` : ''}）` : `（D ≈ ${g6(p.D)}）`}</li>`).join('');
    const sec3 = K.sec('停留点（表示範囲で探したもの）', S.status === 'none' ? 'none' : S.points.some(p => p.status === 'approx') ? 'approx' : S.points.length ? 'exact' : 'approx',
      S.status === 'none' ? `<p>${esc(S.reason)}</p>` : `${S.points.length ? `<ul class="wb-list">${rowsS}</ul>` : '<p>表示範囲では見つかりませんでした。</p>'}
        <p class="muted wb-note">${esc(S.note)}種類は 2 階の偏導関数による判定（D = f<sub>xx</sub> f<sub>yy</sub> − f<sub>xy</sub>² と f<sub>xx</sub> の符号）です。D = 0 のときはこの判定では決まらないので、判定しません。点が有理数で、∇f = 0 と D を有理数の計算で確かめられたものだけを「厳密」にしています。</p>`);
    out.innerHTML = sec1 + sec2 + sec3;
    K.renderMath(root, ctx);
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 200); };
  ['#wmf', '#wmx', '#wmy'].forEach(s => $(s).addEventListener('input', schedule));
  g.onTap = (tr) => {
    const span = Math.abs(g.wx(g.W || 360) - g.wx(0)) || 12;
    const step = 10 ** Math.floor(Math.log10(span / 200)), dg = Math.max(0, -Math.floor(Math.log10(step)));
    $('#wmx').value = String(+(Math.round(tr.x / step) * step).toFixed(dg)); $('#wmy').value = String(+(Math.round(tr.y / step) * step).toFixed(dg));
    g.trace = null; recompute();
  };
  const off = onViewDebounced(g, recompute, 350);
  requestAnimationFrame(recompute);
  return () => { if (timer) clearTimeout(timer); off(); };
}
