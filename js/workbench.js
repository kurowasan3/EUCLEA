// 数学ワークベンチ（#wb）：計算とグラフを1つの画面で。微分積分（js/cas.js）と線形代数（js/linalg.js）
//   結果にはすべて「厳密」「近似」「計算しない」の札を付ける。式は端末の中にだけ保存し（localStorage）、学習記録・習熟には入れない。

import { parse, toPlain, freeVars } from './parser.js';
import { analyzeFunction, fmt } from './cas.js';
import { Q } from './rational.js';
import { parseMatrix, parseVector, M, rref, det, inverse, solve, eigen, texM, texV, texCharPoly, fmtComplex } from './linalg.js';
import { seriesPanel, odePanel, multiPanel } from './workbench2.js';

export const FILE_VERSION = '0.34.0';
const KEY = 'euclea.wb.v1';
// ser・ode・multi は v0.18（Phase 3）で足した。古い保存（これらの無いもの）は既定値で補う
const DEF = { mode: 'calc', f: 'x^3-3x', x0: '2', a: '0', b: '2', A: '2 1\n1 2', bv: '', show: { d1: true, d2: false, tan: true, area: true }, params: {},
  ser: { kind: 'taylor', f: 'sin(x)', a: '0', n: 5, term: '1/k^2', k0: 1, N: 30 },
  ode: { kind: 'scalar', f: 'x - y', fx: 'y', gy: '-x - y/5', initS: [[0, 2], [0, -1]], initP: [[2, 0]] },
  multi: { f: 'x^3 - 3x + y^2', px: '2', py: '1' } };
export const WB_MODES = ['calc', 'series', 'ode', 'multi', 'lin'];

function load() {
  const fresh = () => JSON.parse(JSON.stringify(DEF));
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (o && typeof o === 'object') {
      const d = fresh();
      const sub = (k) => ({ ...d[k], ...(o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? o[k] : {}) });
      const st = { ...d, ...o, show: { ...d.show, ...(o.show || {}) }, ser: sub('ser'), ode: sub('ode'), multi: sub('multi') };
      if (!WB_MODES.includes(st.mode)) st.mode = 'calc';
      for (const k of ['initS', 'initP']) if (!Array.isArray(st.ode[k]) || st.ode[k].some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) st.ode[k] = d.ode[k];
      return st;
    }
  } catch {}
  return fresh();
}
function store(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} }

// グラフの色（js/graph.js の COLORS から）：f 青・f′ 赤・f″ 紫・接線 橙・積分 緑（負の部分は青緑）
const COL = { f: '#2f6fdf', d1: '#d9463b', d2: '#8e4fd6', tan: '#e08a1e', area: '#2e9d5b', areaNeg: '#1a9aa8' };
const BADGE = { exact: ['厳密', 'wb-exact'], approx: ['近似', 'wb-approx'], fig: ['図', 'wb-fig'], none: ['計算しない', 'wb-none'] };
const badge = (s) => { const [t, c] = BADGE[s] || BADGE.none; return `<span class="wb-badge ${c}">${t}</span>`; };
const m = (src, display = false) => `<span class="wb-m${display ? ' d' : ''}" data-tex="${String(src).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></span>`;
const plainNum = (x) => { const s = fmt(x, 10); return s.includes('×') ? x.toPrecision(12) : s; };

// arg：'calc'・'lin'・'series'・'ode'・'multi'、または 'calc:<式>'・'lin:<行列>'・'taylor:<f>;<a>;<n>'・'sum:<a_k>;<k0>;<N>'・
//   'ode:<f>[@x,y;…]'（1 階 y′ = f）・'ode:<f>;<g>[@x,y;…]'（連立）・'multi:<f>'（§20。js/tools.js の toolHref と同じ形）
export function applyWbArg(st, arg) {
  const i = arg.indexOf(':');
  const mode = i < 0 ? arg : arg.slice(0, i), body = i < 0 ? '' : arg.slice(i + 1);
  const ints = (s, lo, hi) => { const v = parseInt(s, 10); return Number.isInteger(v) && v >= lo && v <= hi ? v : null; };
  if (mode === 'calc' || mode === 'lin' || mode === 'series' || mode === 'ode' || mode === 'multi') st.mode = mode;
  if (body && mode === 'calc') st.f = body;
  if (body && mode === 'lin') st.A = body.replace(/;/g, '\n');
  if (mode === 'taylor' || mode === 'sum') {
    st.mode = 'series'; st.ser.kind = mode;
    const [e, p, q] = body.split(';');
    if (mode === 'taylor') { if (e) st.ser.f = e; if (p) st.ser.a = p; const n = ints(q, 0, 15); if (n != null) st.ser.n = n; }
    else { if (e) st.ser.term = e; const k0 = ints(p, 0, 1e6); if (k0 != null) st.ser.k0 = k0; const N = ints(q, 0, 1e6); if (N != null) st.ser.N = N; }
  }
  if (mode === 'ode' && body) {
    const [eqs, init] = body.split('@');
    const [f, g] = eqs.split(';');
    const pts = (init || '').split(';').map(s => s.split(',').map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite)).slice(0, 4);
    if (g != null && g.trim()) { st.ode.kind = 'system'; st.ode.fx = f; st.ode.gy = g; if (init != null) st.ode.initP = pts; }
    else { st.ode.kind = 'scalar'; st.ode.f = f; if (init != null) st.ode.initS = pts; }
  }
  if (mode === 'multi' && body) st.multi.f = body;
  return st;
}
export function renderWorkbench(view, ctx, arg = '') {
  const st = load();
  if (arg) { applyWbArg(st, arg); store(st); }
  view.innerHTML = `<div class="fade-in wb">
    <div class="kicker">数学ワークベンチ</div>
    <h1>計算と可視化</h1>
    <p class="sub">式を入れると、計算とグラフが一緒に変わります。結果には<span class="wb-badge wb-exact">厳密</span><span class="wb-badge wb-approx">近似</span><span class="wb-badge wb-none">計算しない</span>のどれかを付けています（級数・微分方程式・2 変数では、グラフに重ねた線に<span class="wb-badge wb-fig">図</span>を付けます。図は何も主張しません）。</p>
    <div class="segment wb-mode">
      ${[['calc', '微分積分'], ['series', '級数'], ['ode', '微分方程式'], ['multi', '2 変数'], ['lin', '線形代数']].map(([k, l]) => `<button data-m="${k}" class="${st.mode === k ? 'on' : ''}" aria-pressed="${st.mode === k}">${l}</button>`).join('')}
    </div>
    <div class="wb-body"></div>
  </div>`;
  let cleanup = null;
  const draw = () => {
    if (cleanup) cleanup();
    const body = view.querySelector('.wb-body');
    const K = { badge, m, sec, renderMath, store };
    cleanup = st.mode === 'calc' ? calcPanel(body, ctx, st) : st.mode === 'series' ? seriesPanel(body, ctx, st, K) : st.mode === 'ode' ? odePanel(body, ctx, st, K) : st.mode === 'multi' ? multiPanel(body, ctx, st, K) : linPanel(body, ctx, st);
  };
  view.querySelectorAll('.wb-mode button').forEach(b => b.addEventListener('click', () => {
    if (st.mode === b.dataset.m) return;
    st.mode = b.dataset.m; store(st);
    view.querySelectorAll('.wb-mode button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    draw();
  }));
  draw();
}

function renderMath(root, ctx) { root.querySelectorAll('.wb-m[data-tex]').forEach(el => ctx.tex(el, el.dataset.tex, el.classList.contains('d'))); }

// ---------------------------------------------------------------- 微分積分
function calcPanel(root, ctx, st) {
  const { esc } = ctx;
  root.innerHTML = `
    <div class="wb-input"><span class="wb-fx">f(x) =</span><input id="wbf" value="${esc(st.f)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="f(x) の式"></div>
    <div class="wb-err" role="status"></div>
    <div class="gp wb-graph"></div>
    <div class="wb-toggles" role="group" aria-label="グラフに描くもの">
      <span class="wb-tog"><i class="wb-sw" style="background:${COL.f}"></i>f(x)</span>
      ${[['d1', "f′(x)"], ['d2', "f″(x)"], ['tan', '接線'], ['area', '積分の領域']].map(([k, l]) => `<label class="wb-tog"><input type="checkbox" data-k="${k}" ${st.show[k] ? 'checked' : ''}><i class="wb-sw" style="background:${COL[k]}"></i>${l}</label>`).join('')}
    </div>
    <div class="sliders wb-sl"></div>
    <div class="wb-row">
      <label>接線の点 x₀ <input id="wbx0" inputmode="decimal" value="${esc(st.x0)}" aria-label="接線の点 x0"></label>
      <label>積分区間 <input id="wba" inputmode="decimal" value="${esc(st.a)}" aria-label="積分区間の下端"> 〜 <input id="wbb" inputmode="decimal" value="${esc(st.b)}" aria-label="積分区間の上端"></label>
    </div>
    <p class="muted wb-hint">グラフをタップすると、その点の接線と微分係数を出します。文字（a, b など）はスライダーで動かせます。書き方はグラフのタブと同じです。</p>
    <div class="wb-out" aria-live="polite"></div>
    <div class="btn-row" style="margin-top:12px">
      <button class="btn wb-copy">グラフのタブに写す</button>
      <a class="btn" href="#drill">計算トレーニングで練習する</a>
    </div>`;
  const g = ctx.mountGraph(root.querySelector('.wb-graph'), [], { mode: 'xy' });
  let A = null, timer = null;
  const $ = (s) => root.querySelector(s);

  const recompute = () => {
    timer = null;
    st.f = $('#wbf').value; st.x0 = $('#wbx0').value; st.a = $('#wba').value; st.b = $('#wbb').value; store(st);
    const err = $('.wb-err');
    // 文字（パラメータ）：グラフのスライダーと同じ値
    let names = [];
    try { names = [...freeVars(parse(st.f))].filter(n => n !== 'x'); } catch {}
    if (names.includes('y')) { err.textContent = 'y は使えません（f(x) の右辺だけを入れてください）'; return; }
    const params = {};
    for (const n of names) params[n] = Number.isFinite(st.params[n]) ? st.params[n] : 1;
    const lo = g.wx(0), hi = g.wx(g.W || 360);
    // 区間の端・接線の点は文字列のまま渡す（有理数なら厳密に使えるように。π・√ は近似）
    A = analyzeFunction(st.f, { params, range: [Math.min(lo, hi), Math.max(lo, hi)], interval: st.a.trim() && st.b.trim() ? [st.a, st.b] : null, at: st.x0.trim() || null });
    err.textContent = A.error || '';
    drawSliders(names, params);
    drawGraph(params);
    $('.wb-out').innerHTML = A.error ? '' : results(A, params);
    renderMath(root, ctx);
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 120); };

  function drawSliders(names, params) {
    const box = $('.wb-sl');
    const have = [...box.querySelectorAll('.slider')].map(r => r.dataset.p).join();
    if (have === names.join()) return;
    box.innerHTML = names.map(n => `<div class="slider" data-p="${esc(n)}">
      <span class="name">${esc(n)}</span>
      <input type="range" min="-10" max="10" step="0.05" value="${params[n]}" aria-label="${esc(n)} の値">
      <input type="number" step="0.1" value="${+params[n].toFixed(2)}" aria-label="${esc(n)} の値">
    </div>`).join('');
    box.querySelectorAll('.slider').forEach(row => {
      const n = row.dataset.p, [range, numIn] = row.querySelectorAll('input');
      range.addEventListener('input', () => { st.params[n] = +range.value; numIn.value = (+range.value).toFixed(2); schedule(); });
      numIn.addEventListener('change', () => { const v = parseFloat(numIn.value); if (!Number.isFinite(v)) return; st.params[n] = v; range.value = v; schedule(); });
    });
  }

  // 計算と描画の分担：f・f′・f″ は cas.js が数値に評価する関数（途中で ∞ になったら NaN、f の定義域の外は NaN）をそのまま描く。
  //   グラフの線は画素ごとの標本で、描画の精度は計算の精度とは別（結果の欄の値・札が計算の結果）
  function drawGraph(params) {
    const ex = [], fnItems = [];
    const ok = !A.error;
    if (ok) {
      fnItems.push([ex.length, A.plot ? A.plot.f : null]); ex.push({ src: `y=${st.f}`, color: COL.f });
      if (st.show.d1 && A.deriv && A.deriv.status === 'exact') { fnItems.push([ex.length, A.plot.d1]); ex.push({ src: 'y=0', color: COL.d1 }); }
      if (st.show.d2 && A.deriv2 && A.deriv2.status === 'exact') { fnItems.push([ex.length, A.plot.d2]); ex.push({ src: 'y=0', color: COL.d2 }); }
      if (st.show.area && A.integral && A.integral.status !== 'none') {
        const lo = Math.min(A.integral.a, A.integral.b), hi = Math.max(A.integral.a, A.integral.b);
        ex.push({ src: `0<=y<=${st.f}, ${plainNum(lo)}<=x<=${plainNum(hi)}`, color: COL.area });
        ex.push({ src: `${st.f}<=y<=0, ${plainNum(lo)}<=x<=${plainNum(hi)}`, color: COL.areaNeg });
      }
      const T = A.tangent;
      if (st.show.tan && T && T.status !== 'none') {
        ex.push({ src: `y=${plainNum(T.m)}(x-(${plainNum(T.x0)}))+(${plainNum(T.y0)})`, color: COL.tan });
        ex.push({ src: `(${plainNum(T.x0)}, ${plainNum(T.y0)})`, color: COL.tan });
      }
    }
    for (const [k, v] of Object.entries(params)) ex.push({ src: `${k}=${plainNum(v)}`, hidden: true });
    g.setExpressions(ex);
    let swapped = false;
    for (const [i, fn] of fnItems) if (fn && g.items[i]) { g.items[i].a = { kind: 'fx', f: (sc) => fn(sc.x), params: new Set() }; swapped = true; }
    g.holes = ok && A.holes ? A.holes.map(h => ({ x: h.x, y: h.y, color: COL.f })) : [];
    if (swapped || g.holes.length) g.draw();
  }

  g.onTap = (tr) => {
    // 表示の細かさに合わせて丸める（厳密な計算は、丸めた有限小数で行う）
    const span = Math.abs(g.wx(g.W || 360) - g.wx(0)) || 12;
    const step = 10 ** Math.floor(Math.log10(span / 200));
    const x = Math.round(tr.x / step) * step;
    $('#wbx0').value = String(+x.toFixed(Math.max(0, -Math.floor(Math.log10(step)))));
    st.show.tan = true; const cb = root.querySelector('input[data-k="tan"]'); if (cb) cb.checked = true;
    recompute();
  };
  ['#wbf', '#wbx0', '#wba', '#wbb'].forEach(s => $(s).addEventListener('input', schedule));
  root.querySelectorAll('.wb-tog input').forEach(cb => cb.addEventListener('change', () => { st.show[cb.dataset.k] = cb.checked; store(st); recompute(); }));
  root.querySelector('.wb-copy').addEventListener('click', () => {
    const list = [{ src: `y=${st.f}` }];
    if (A && A.deriv && A.deriv.status === 'exact') { try { list.push({ src: `y=${toPlain(A.deriv.ast)}` }); } catch {} }
    const names = A && A.ast ? [...freeVars(A.ast)].filter(n => n !== 'x') : [];
    for (const k of names) list.push({ src: `${k}=${plainNum(Number.isFinite(st.params[k]) ? st.params[k] : 1)}` });
    ctx.state.graphExprs = list; ctx.state.graphMode = '2d'; ctx.save();
    ctx.toast('グラフのタブ（平面）に写しました');
  });
  // 表示範囲が決まってから最初の計算
  requestAnimationFrame(recompute);
  return () => { if (timer) clearTimeout(timer); };
}

function results(A, params) {
  const out = [];
  const pnote = Object.keys(params).length ? `<p class="muted wb-note">文字は今の値（${Object.entries(params).map(([k, v]) => `${k}=${plainNum(v)}`).join('、')}）を代入して計算しています。</p>` : '';
  out.push(pnote);
  // 導関数
  if (A.deriv && A.deriv.status === 'exact') {
    const c = A.deriv.check;
    out.push(sec('導関数', 'exact', `${m(`f'(x) = ${A.deriv.tex}`, true)}
      ${A.deriv2 && A.deriv2.status === 'exact' ? m(`f''(x) = ${A.deriv2.tex}`, true) : `<p class="muted">第2次導関数：${A.deriv2 ? A.deriv2.reason : ''}</p>`}
      <p class="muted wb-note">微分の規則（和・積・商・合成関数）を式に当てて求めた記号の導関数です（約分などの整理はしていません）。${c.checked ? `誤りを見つけるための検査として、表示範囲の ${c.checked} 点で数値微分と照合し、一致しました（相対的な差 ${c.maxErr.toExponential(1)} 以下）。この照合は正しさの証明ではありません。` : '桁落ち・特異点のため、数値微分との照合はできませんでした。'}式は f の定義域の中で、微分できる点でだけ意味を持ちます。</p>`));
  } else out.push(sec('導関数', 'none', `<p>${A.deriv ? A.deriv.reason : ''}</p>${A.deriv && A.deriv.failed ? '<p class="muted wb-note">記号の計算と数値の照合が食い違うのは、このアプリの計算の誤りの可能性があります。式を添えて知らせてください。</p>' : ''}`));
  // 定義域
  const D = A.domain;
  if (D.exact) out.push(sec('定義域と気をつける点', 'exact', '<p>多項式なので、実数全体で定義され、何回でも微分できます。</p>'));
  else {
    const items = [];
    for (const [l, r] of D.undefinedRanges) items.push(`<li>${m(`x \\in [${fmt(l, 5)},\\ ${fmt(r, 5)}]`)} 付近で値が定まらない（定義域の外）</li>`);
    for (const b of D.breaks) {
      const hole = (A.holes || []).find(h => Math.abs(h.x - b.x) < 1e-12 * (1 + Math.abs(b.x)));
      const what = b.kind === 'pole' ? '定義されない（発散する。極）' : b.kind === 'jump' ? `定義されるが連続でない（跳び：左 ${fmt(b.left, 4)}・右 ${fmt(b.right, 4)}）` : hole ? `定義されない（左右の極限は等しく ${m(`\\approx ${fmt(hole.y, 8)}`)}。グラフでは白抜きの丸）` : '定義されない';
      items.push(`<li>${b.exact ? `${m(`x = ${b.xTeX}`)} ${badge('exact')}` : m(`x \\approx ${fmt(b.x, 6)}`)}：${what}${b.why ? `（${b.why}）` : ''}</li>`);
    }
    out.push(sec('定義域と気をつける点', 'approx', `${items.length ? `<ul>${items.join('')}</ul>` : '<p>表示範囲では、値の定まらない点・不連続点は見つかりませんでした。</p>'}
      <p class="muted wb-note">「厳密」の札の点は記号で求めました（分母・負の指数の底・対数の引数の零点と tan の極。多項式の根と、sin・cos・tan の引数が1次式のときの x = (kπ − b)/a。約分はしないので、x/x の x=0 も定義されない点）。${D.singularComplete === false ? '<b>式の一部は零点を記号で求められないため、その部分は数値の調べに頼っています。</b>' : ''}札の無い点・範囲は表示範囲を数値で調べた結果で、調べた点の間の細かい変化や範囲の外は見落とすことがあります。微分できない点（角）は増減表に出します。</p>`));
  }
  // 増減表
  out.push(tableSec(A));
  // 不定積分
  if (A.antideriv.status === 'exact') out.push(sec('不定積分', 'exact', `${m(`\\int f(x)\\,dx = ${A.antideriv.tex} + C`, true)}<p class="muted wb-note">${A.antideriv.how === 'poly' ? '多項式の項ごとの積分。' : '公式の表から求め、微分して f に戻ることを確かめました。'}${A.notes.filter(n => /ln/.test(n)).join('')}</p>`));
  else out.push(sec('不定積分', 'none', `<p>${A.antideriv.reason}。定積分は下で数値で求めます。</p>`));
  // 定積分
  const I = A.integral;
  if (I) {
    const head = m(`\\int_{${fmt(I.a ?? 0, 6)}}^{${fmt(I.b ?? 0, 6)}} f(x)\\,dx`);
    if (I.status === 'exact') out.push(sec('定積分', 'exact', `<p>${head} ${m(`= ${I.valueTeX}`)}${/frac/.test(I.valueTeX) ? `（${m(`\\approx ${fmt(I.value, 10)}`)}）` : ''}</p><p class="muted wb-note">${I.cond}。区間の端は、入力した表記どおりの有理数（有限小数・分数）として扱っています。</p>`));
    else if (I.status === 'approx' && I.errKind === 'rounding') out.push(sec('定積分', 'approx', `<p>${head} ${m(`\\approx ${fmt(I.value, 12)}`)}</p><p class="muted wb-note">${I.method}。${I.cond}。</p>`));
    else if (I.status === 'approx') {
      const bd = I.bound ? `<p>保証された範囲：${m(`${fmt(I.bound.lo, 12)} \\le \\int \\le ${fmt(I.bound.hi, 12)}`)} <span class="wb-badge wb-exact">保証</span></p><p class="muted wb-note">区間演算（値の範囲を必ず含む区間で計算し、丸めを外側に広げる）で求めた上界・下界です。sin・exp などはブラウザの関数を使わず、剰余項の上界つきの級数で計算しているので、前提は JavaScript の四則演算の丸めの規則（IEEE 754、言語の仕様で決まっている）だけです。区間の端が π・0.1 のように小数で表せないときも、真の端で挟んでいます。f が区間で定義され有界であることの証明にもなっています。</p>` : '<p class="muted wb-note"><b>区間演算で、f が区間で有界であることを証明できませんでした</b>（数値の調べでは特異点は見つかっていません）。下の値は推定だけです。</p>';
      out.push(sec('定積分', 'approx', `<p>${head} ${m(`\\approx ${fmt(I.value, 12)}`)}</p>${bd}
      <p class="muted wb-note">${I.unreliable ? '<b>数値積分の値が保証された範囲と合わなかったため、範囲の中点を示しています（ずれは保証された範囲の半幅以下）。</b>' : `${I.method}。誤差推定値 ${m(`${I.err.toExponential(1)}`)}（保証された誤差の上界ではありません）。`}${I.disagree ? '<b>区間の分け方を変えると結果が食い違いました。この値は信用しないでください。</b>' : I.loose ? '目標の精度に届きませんでした。' : ''}${I.cond}。${I.byAntideriv != null ? `原始関数による値 ${m(fmt(I.byAntideriv, 12))} と照合できます。` : ''}</p>`));
    }
    else out.push(sec('定積分', 'none', `<p>${I.reason}</p>`));
  }
  // 接線
  const T = A.tangent;
  if (T) {
    if (T.status === 'none') out.push(sec('接線', 'none', `<p>${T.reason}</p>`));
    else if (T.exact) out.push(sec('接線', 'exact', `<p>${m(`x_0 = ${T.exact.x0.toTeX()}`)} で ${m(`f(x_0) = ${T.exact.y0.toTeX()}`)}、${m(`f'(x_0) = ${T.exact.m.toTeX()}`)}</p>${m(`y = ${tanTeX(T.exact.m, T.exact.x0, T.exact.y0)}`, true)}`));
    else out.push(sec('接線', 'approx', `<p>${m(`x_0 = ${fmt(T.x0, 8)}`)} で ${m(`f(x_0) \\approx ${fmt(T.y0, 8)}`)}、${m(`f'(x_0) \\approx ${fmt(T.m, 8)}`)}</p><p class="muted wb-note">${T.why || '導関数の式に x₀ を代入した値'}（浮動小数点）。</p>`));
  }
  return out.join('');
}
function tanTeX(mq, x0, y0) {
  // y = m x + (y0 − m x0)
  const c = y0.sub(mq.mul(x0));
  const mt = mq.isZero() ? '' : mq.eq(Q.of(1)) ? 'x' : mq.eq(Q.of(-1)) ? '-x' : `${mq.toTeX()}x`;
  if (!mt) return c.toTeX();
  if (c.isZero()) return mt;
  return `${mt} ${c.sign() < 0 ? '-' : '+'} ${c.abs().toTeX()}`;
}
function sec(title, status, body) {
  return `<section class="wb-sec"><h3>${title} ${badge(status)}</h3>${body}</section>`;
}
function tableSec(A) {
  const T = A.table;
  if (T.status === 'none' || !T.points) return sec('増減表', 'none', `<p>${T.reason || T.note || ''}</p>`);
  if (!T.points.length && T.scope === 'all' && (T.note || T.constant)) return sec('増減表', 'exact', `<p>${T.note}</p>`);
  const pts = T.points, signs = T.signs;
  const arrow = (s) => (s === 1 ? '↗' : s === -1 ? '↘' : s === 0 ? '→' : '');
  const sgn = (s) => (s === 1 ? '+' : s === -1 ? '−' : s === 0 ? '0' : '×');
  const head = [`<th>${m('x')}</th>`], r1 = [`<th>${m("f'(x)")}</th>`], r2 = [`<th>${m('f(x)')}</th>`];
  const edgeL = T.scope === 'all' ? '-\\infty' : fmt(T.range[0], 4), edgeR = T.scope === 'all' ? '\\infty' : fmt(T.range[1], 4);
  head.push(`<td>${m(edgeL)}</td>`); r1.push('<td></td>'); r2.push('<td></td>');
  for (let i = 0; i <= pts.length; i++) {
    head.push('<td>⋯</td>');
    r1.push(`<td>${signs[i] === null ? '<span class="muted">定義外</span>' : sgn(signs[i])}</td>`);
    r2.push(`<td class="wb-arrow">${signs[i] === null ? '' : arrow(signs[i])}</td>`);
    if (i < pts.length) {
      const p = pts[i];
      head.push(`<td>${m(p.xTeX)}</td>`);
      r1.push(`<td>${p.kind === 'crit' ? '0' : '<span title="微分できない・定まらない">×</span>'}</td>`);
      const lab = p.ext === 'max' ? '<small>極大</small>' : p.ext === 'min' ? '<small>極小</small>' : p.kind === 'crit' && signs[i] !== null && signs[i + 1] !== null ? '<small>極値でない</small>' : '';
      r2.push(`<td>${p.valueTeX && p.valueTeX !== '—' ? m(p.valueTeX) : '—'}${lab}</td>`);
    }
  }
  head.push(`<td>${m(edgeR)}</td>`); r1.push('<td></td>'); r2.push('<td></td>');
  const kinds = pts.filter(p => p.kind !== 'crit').map(p => `${m(`x \\approx ${fmt(p.x, 6)}`)}：${p.kind === 'corner' ? '関数は定まるが微分できない（角・縦の接線）' : p.kind === 'edge' ? '定義域の端' : '不連続・発散'}`);
  const note = T.scope === 'all'
    ? (T.status === 'exact' ? "f′(x)=0 の根を厳密に求め、各区間の f′ の符号は、区間の中にあることを厳密に確かめた有理数の点で、有理数の計算で決めました。極値は局所的なもので、最大値・最小値（大域）は示していません。" : "f′(x)=0 の根の一部は厳密に書けないため、近似値で表示しています（近似の根は「近似」と付けています）。極値は局所的なものです。")
    : `表示範囲 ${m(`[${fmt(T.range[0], 4)},\\ ${fmt(T.range[1], 4)}]`)} の中で、f′ の符号の変化・接する零点・微分できない点を数値で探しました。範囲の外は調べていません。極値は局所的なもので、最大値・最小値（大域）は示していません。臨界点（f′=0）でも、前後で符号が変わらなければ極値ではありません。`;
  return sec('増減表', T.status, `<div class="wb-table-wrap"><table class="wb-table"><tbody><tr>${head.join('')}</tr><tr>${r1.join('')}</tr><tr>${r2.join('')}</tr></tbody></table></div>
    ${kinds.length ? `<ul class="wb-note">${kinds.map(k => `<li>${k}</li>`).join('')}</ul>` : ''}<p class="muted wb-note">${note}</p>`);
}

// ---------------------------------------------------------------- 線形代数
function linPanel(root, ctx, st) {
  const { esc } = ctx;
  root.innerHTML = `
    <label class="wb-label" for="wbA">行列 A（行は改行か「;」、成分は空白か「,」で区切る。分数 1/2・小数も可）</label>
    <textarea id="wbA" rows="3" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="行列 A">${esc(st.A)}</textarea>
    <label class="wb-label" for="wbbv">右辺 b（任意。Ax = b を解く）</label>
    <input id="wbbv" value="${esc(st.bv)}" placeholder="例：1 2" autocomplete="off" aria-label="右辺 b">
    <div class="wb-err" role="status"></div>
    <div class="wb-map"></div>
    <div class="wb-out" aria-live="polite"></div>
    <div class="btn-row" style="margin-top:12px"><a class="btn" href="#drill">計算トレーニング「行列と固有値」で練習する</a></div>`;
  const $ = (s) => root.querySelector(s);
  let timer = null, seq = 0, worker = null, watchdog = null;
  // 計算は別のスレッド（js/wb-worker.js）で。使えなければ、この場で計算する
  const startWorker = () => { try { worker = new Worker(new URL('./wb-worker.js', import.meta.url), { type: 'module' }); worker.onmessage = onResult; worker.onerror = () => { worker = null; }; } catch { worker = null; } };
  const onResult = (e) => {
    const { id, html, error } = e.data || {};
    if (id !== seq) return;
    clearTimeout(watchdog);
    if (error) { $('.wb-err').textContent = error; $('.wb-out').innerHTML = ''; return; }
    $('.wb-out').innerHTML = html;
    renderMath(root, ctx);
  };
  const recompute = () => {
    timer = null;
    st.A = $('#wbA').value; st.bv = $('#wbbv').value; store(st);
    let A, b = null;
    try { A = parseMatrix(st.A); b = st.bv.trim() ? parseVector(st.bv) : null; $('.wb-err').textContent = ''; }
    catch (e) { $('.wb-err').textContent = e.message; $('.wb-out').innerHTML = ''; $('.wb-map').innerHTML = ''; return; }
    drawMap($('.wb-map'), A);
    renderMath($('.wb-map'), ctx);
    const id = ++seq;
    if (!worker) startWorker();
    if (worker) {
      $('.wb-out').innerHTML = '<p class="muted wb-note wb-busy">計算しています…</p>';
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        // 時間がかかりすぎる計算は打ち切る（結果を出さない。誤った結果も出さない）
        if (id !== seq) return;
        worker.terminate(); worker = null;
        $('.wb-out').innerHTML = '<section class="wb-sec"><h3>計算を中止しました <span class="wb-badge wb-none">計算しない</span></h3><p>8 秒以内に終わらなかったため、計算を打ち切りました。成分の桁数（分数の分母・分子）を減らすか、行列を小さくしてください。</p></section>';
      }, 8000);
      worker.postMessage({ id, A: st.A, b: st.bv });
    } else {
      $('.wb-out').innerHTML = linResults(A, b);
      renderMath(root, ctx);
    }
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 150); };
  $('#wbA').addEventListener('input', schedule);
  $('#wbbv').addEventListener('input', schedule);
  recompute();
  return () => { if (timer) clearTimeout(timer); clearTimeout(watchdog); if (worker) worker.terminate(); };
}

// 別のスレッドから呼ぶ（js/wb-worker.js）：文字列の行列・右辺から、結果の HTML を作る（数式は TeX のまま。画面の側で描く）
export function linResultsHTML(Asrc, bsrc) {
  const A = parseMatrix(Asrc), b = bsrc && String(bsrc).trim() ? parseVector(bsrc) : null;
  return linResults(A, b);
}

function linResults(A, b) {
  const n = A.length, mcols = A[0].length, sq = n === mcols;
  const out = [];
  out.push(sec('入力', 'exact', `${m(`A = ${texM(A)}`, true)}<p class="muted wb-note">${n}×${mcols} 行列。成分は入力どおりの有理数（小数は 10 進の表記どおりの分数）として扱います。</p>`));
  const R = rref(A);
  out.push(sec('階数と簡約階段形', 'exact', `<p>${m(`\\operatorname{rank} A = ${R.rank}`)}</p>${m(`${texM(R.R)}`, true)}<p class="muted wb-note">行基本変形 ${R.steps.length} 回（入れ替え・定数倍・ある行の定数倍を足す）。</p>`));
  if (sq) {
    const d = det(A);
    out.push(sec('行列式', 'exact', `<p>${m(`\\det A = ${d.toTeX()}`)}</p>`));
    const inv = inverse(A);
    out.push(inv ? sec('逆行列', 'exact', `${m(`A^{-1} = ${texM(inv)}`, true)}<p class="muted wb-note">${M.eq(M.mul(A, inv), M.id(n)) ? `${m('AA^{-1}=I')} を有理数の計算で確かめました。` : ''}</p>`)
      : sec('逆行列', 'exact', `<p>${m('\\det A = 0')} なので、逆行列はありません（正則でない）。</p>`));
  } else out.push(sec('行列式・逆行列・固有値', 'none', '<p>正方行列ではないため計算しません。</p>'));
  if (b) {
    try {
      const s = solve(A, b);
      if (s.kind === 'unique') out.push(sec('Ax = b', 'exact', `<p>ただ1つの解：</p>${m(`x = ${texV(s.x)}`, true)}`));
      else if (s.kind === 'many') out.push(sec('Ax = b', 'exact', `<p>解は無数（自由度 ${s.basis.length}）：</p>${m(`x = ${texV(s.x)}${s.basis.map((v, i) => ` + t_{${i + 1}}${texV(v)}`).join('')}`, true)}<p class="muted wb-note">${m('t_i')} は任意の実数。</p>`));
      else out.push(sec('Ax = b', 'exact', `<p>解なし：${m(`\\operatorname{rank} A = ${s.rankA} < \\operatorname{rank}[A\\,|\\,b] = ${s.rankAug}`)}</p>`));
    } catch (e) { out.push(sec('Ax = b', 'none', `<p>${e.message}</p>`)); }
  }
  if (sq) {
    const E = eigen(A);
    out.push(sec('固有多項式', 'exact', `${m(`\\det(\\lambda I - A) = ${texCharPoly(E.charPoly)}`, true)}`));
    const allExact = E.values.every(v => v.exact);
    const rows = E.values.map(v => {
      // 近似の固有値は、誤差の目安で支えられる桁だけを出す
      const dig = v.exact ? 0 : Math.max(2, Math.min(12, Math.floor(-Math.log10((v.err || 1e-12) / (Math.hypot(v.approx.re, v.approx.im) || 1)))));
      const lam = v.exact ? m(`\\lambda = ${v.exact.toTeX()}`) : `${m(`\\lambda \\approx ${fmtComplex(v.approx, dig)}`)}<span class="muted wb-note">（誤差の目安 ${Number.isFinite(v.err) ? v.err.toExponential(0) : '不明'}）</span>`;
      const mult = v.mult > 1 ? `（重複度 ${v.mult}）` : '';
      let vec = '';
      const gm = v.geom != null ? `幾何的重複度 ${v.geom}（代数的重複度 ${v.mult}）` : v.geomSum ? `この因子の ${v.geomSum.of} 個の根の幾何的重複度の和は ${v.geomSum.sum}（根ごとには決めていません）` : '';
      if (v.vectors) vec = `固有空間の基底：${v.vectors.map(w => m(texV(w))).join('、')}`;
      else if (v.vector2) vec = `固有ベクトル：${m(texV(v.vector2))}`;
      else if (!v.exact) vec = '<span class="muted">固有ベクトルは出しません（固有値が近似のため）</span>';
      else vec = '<span class="muted">固有ベクトルは 2×2 のときだけ厳密に出します</span>';
      return `<li>${lam}${mult} ${v.exact ? '' : badge('approx')}<br>${vec}${gm ? `<br><span class="muted wb-note">${gm}</span>` : ''}</li>`;
    });
    out.push(sec('固有値と固有ベクトル', allExact ? 'exact' : 'approx', `<ul class="wb-eig">${rows.join('')}</ul>
      <p class="muted wb-note">固有多項式の有理根と2次の因数の根は厳密に、それ以外は数値（アバース法）で求めています。</p>`));
    const D = E.diag;
    out.push(sec('対角化', 'exact', `<p>${D.ok ? `対角化できます${D.field === 'C' ? '（複素数の範囲で。固有値に実数でないものがあるので、実数の範囲ではできません）' : '（実数の範囲で）'}。` : '対角化できません（複素数の範囲でも）。'}${D.why}。</p><p class="muted wb-note">固有値が近似でも、この判定は有理数の計算（最小多項式・シュトゥルム列）で行っています。異なる固有値は ${D.distinct} 個、そのうち実数は ${D.realRoots} 個。</p>`));
  }
  return out.join('');
}

// 2×2：格子・単位正方形・固有ベクトルの方向が、I から A へ動くようす
function drawMap(box, A) {
  if (!(A.length === 2 && A[0].length === 2)) { box.innerHTML = ''; return; }
  const a = A.map(r => r.map(x => x.toNumber()));
  const E = eigen(A);
  const dirs = E.values.filter(v => v.real).flatMap(v => v.vectors ? v.vectors.map(w => w.map(x => x.toNumber())) : v.vector2 ? [v.vector2.map(s => s.toNumber())] : []);
  box.innerHTML = `<div class="wb-sec"><h3>線形写像 ${m('x \\mapsto Ax')} の図</h3>
    <svg class="wb-svg" viewBox="-4.2 -4.2 8.4 8.4" role="img" aria-label="線形写像の図"></svg>
    <label class="wb-t">${m('t')} <input type="range" min="0" max="1" step="0.01" value="1" aria-label="I から A への変化"><span>1.00</span></label>
    <p class="muted wb-note">${m('(1-t)I + tA')} が格子と単位正方形（緑）をどこへ移すか。破線は実数の固有ベクトルの方向で、${m('t=1')} のときその上の点は同じ直線の上にとどまります（${m('Av=\\lambda v')}）。図は浮動小数点で描いています。</p></div>`;
  const svg = box.querySelector('svg'), range = box.querySelector('input'), lab = box.querySelector('.wb-t span');
  const paint = () => {
    const t = +range.value; lab.textContent = t.toFixed(2);
    const T = [[1 - t + t * a[0][0], t * a[0][1]], [t * a[1][0], 1 - t + t * a[1][1]]];
    const P = (x, y) => [T[0][0] * x + T[0][1] * y, -(T[1][0] * x + T[1][1] * y)];
    const line = (p, q, cls) => `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" class="${cls}"/>`;
    let s = '';
    for (let k = -6; k <= 6; k++) { s += line(P(k, -6), P(k, 6), k ? 'g' : 'ax'); s += line(P(-6, k), P(6, k), k ? 'g' : 'ax'); }
    for (const d of dirs) { const L = 8 / Math.hypot(d[0], d[1]); s += line([-d[0] * L, d[1] * L], [d[0] * L, -d[1] * L], 'ev'); }
    const sq = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)];
    s += `<polygon points="${sq.map(p => p.join(',')).join(' ')}" class="sq"/>`;
    s += line([0, 0], P(1, 0), 'e1') + line([0, 0], P(0, 1), 'e2');
    svg.innerHTML = s;
  };
  range.addEventListener('input', paint);
  paint();
}
