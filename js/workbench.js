// 数学ワークベンチ（#wb）：計算とグラフを1つの画面で。微分積分（js/cas.js）と線形代数（js/linalg.js）
//   結果にはすべて「厳密」「近似」「計算しない」の札を付ける。式は端末の中にだけ保存し（localStorage）、学習記録・習熟には入れない。

import { parse, toPlain, freeVars } from './parser.js';
import { analyzeFunction, fmt } from './cas.js';
import { Q } from './rational.js';
import { parseMatrix, parseVector, M, rref, det, inverse, solve, eigen, texM, texV, texCharPoly, fmtComplex } from './linalg.js';

export const FILE_VERSION = '0.34.0';
const KEY = 'euclea.wb.v1';
const DEF = { mode: 'calc', f: 'x^3-3x', x0: '2', a: '0', b: '2', A: '2 1\n1 2', bv: '', show: { d1: true, d2: false, tan: true, area: true }, params: {} };

function load() {
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && typeof o === 'object') return { ...DEF, ...o, show: { ...DEF.show, ...(o.show || {}) } }; } catch {}
  return { ...DEF, show: { ...DEF.show } };
}
function store(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} }

// グラフの色（js/graph.js の COLORS から）：f 青・f′ 赤・f″ 紫・接線 橙・積分 緑（負の部分は青緑）
const COL = { f: '#2f6fdf', d1: '#d9463b', d2: '#8e4fd6', tan: '#e08a1e', area: '#2e9d5b', areaNeg: '#1a9aa8' };
const BADGE = { exact: ['厳密', 'wb-exact'], approx: ['近似', 'wb-approx'], none: ['計算しない', 'wb-none'] };
const badge = (s) => { const [t, c] = BADGE[s] || BADGE.none; return `<span class="wb-badge ${c}">${t}</span>`; };
const m = (src, display = false) => `<span class="wb-m${display ? ' d' : ''}" data-tex="${String(src).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></span>`;
const plainNum = (x) => { const s = fmt(x, 10); return s.includes('×') ? x.toPrecision(12) : s; };

// arg：'calc'・'lin'・'calc:<式>'・'lin:<行列>'
export function renderWorkbench(view, ctx, arg = '') {
  const st = load();
  if (arg) {
    const i = arg.indexOf(':');
    const mode = i < 0 ? arg : arg.slice(0, i), body = i < 0 ? '' : arg.slice(i + 1);
    if (mode === 'calc' || mode === 'lin') st.mode = mode;
    if (body && mode === 'calc') st.f = body;
    if (body && mode === 'lin') st.A = body.replace(/;/g, '\n');
    store(st);
  }
  view.innerHTML = `<div class="fade-in wb">
    <div class="kicker">数学ワークベンチ</div>
    <h1>計算と可視化</h1>
    <p class="sub">式を入れると、計算とグラフが一緒に変わります。結果には<span class="wb-badge wb-exact">厳密</span><span class="wb-badge wb-approx">近似</span><span class="wb-badge wb-none">計算しない</span>のどれかを付けています。</p>
    <div class="segment wb-mode" style="grid-template-columns:repeat(2,1fr)">
      <button data-m="calc" class="${st.mode === 'calc' ? 'on' : ''}" aria-pressed="${st.mode === 'calc'}">微分積分</button>
      <button data-m="lin" class="${st.mode === 'lin' ? 'on' : ''}" aria-pressed="${st.mode === 'lin'}">線形代数</button>
    </div>
    <div class="wb-body"></div>
  </div>`;
  let cleanup = null;
  const draw = () => {
    if (cleanup) cleanup();
    const body = view.querySelector('.wb-body');
    cleanup = st.mode === 'calc' ? calcPanel(body, ctx, st) : linPanel(body, ctx, st);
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
  const num = (s) => { const t = String(s).trim(); if (!t) return null; try { const v = parse(t); if (freeVars(v).size) return NaN; return compileConst(v); } catch { return NaN; } };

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
    const x0 = num(st.x0), a = num(st.a), b = num(st.b);
    A = analyzeFunction(st.f, { params, range: [Math.min(lo, hi), Math.max(lo, hi)], interval: a != null && b != null && Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null, at: x0 != null && Number.isFinite(x0) ? x0 : null });
    err.textContent = A.error || ([x0, a, b].some(v => Number.isNaN(v)) ? '接線の点・積分区間は数（π や 1/3 も可）で入れてください' : '');
    drawSliders(names, params);
    drawGraph(params, x0, a, b);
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

  function drawGraph(params, x0, a, b) {
    const ex = [];
    const ok = !A.error;
    if (ok) {
      ex.push({ src: `y=${st.f}`, color: COL.f });
      const plainOf = (ast) => { try { const s = toPlain(ast); parse(s); return s; } catch { return null; } };
      if (st.show.d1 && A.deriv && A.deriv.status === 'exact') { const s = plainOf(A.deriv.ast); if (s) ex.push({ src: `y=${s}`, color: COL.d1 }); }
      if (st.show.d2 && A.deriv2 && A.deriv2.status === 'exact') { const s = plainOf(A.deriv2.ast); if (s) ex.push({ src: `y=${s}`, color: COL.d2 }); }
      if (st.show.area && A.integral && A.integral.status !== 'none') {
        const lo = Math.min(a, b), hi = Math.max(a, b);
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

// 定数の式（π・e・分数）を数に
function compileConst(ast) {
  // parser の compile を使わず、ここでは小さく評価する（文字を含まないことは呼び出し側で確かめている）
  switch (ast.t) {
    case 'num': return ast.v;
    case 'const': return ast.n === 'pi' ? Math.PI : Math.E;
    case 'neg': return -compileConst(ast.a);
    case 'bin': {
      const a = compileConst(ast.a), b = compileConst(ast.b);
      return ast.op === '+' ? a + b : ast.op === '-' ? a - b : ast.op === '*' ? a * b : ast.op === '/' ? a / b : Math.pow(a, b);
    }
    case 'call': { const x = compileConst(ast.a); const F = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log, abs: Math.abs }[ast.f]; return F ? F(x) : NaN; }
    default: return NaN;
  }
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
      <p class="muted wb-note">記号の微分（約分などの整理はしていません）。${c.checked ? `表示範囲の ${c.checked} 点で数値微分と照合し、一致しました（相対誤差 ${c.maxErr.toExponential(1)} 以下）。` : ''}微分できない点では、この式は使えません。</p>`));
  } else out.push(sec('導関数', 'none', `<p>${A.deriv ? A.deriv.reason : ''}</p>`));
  // 定義域
  const D = A.domain;
  if (D.exact) out.push(sec('定義域と気をつける点', 'exact', '<p>多項式なので、実数全体で定義され、何回でも微分できます。</p>'));
  else {
    const items = [];
    for (const [l, r] of D.undefinedRanges) items.push(`<li>${m(`x \\in [${fmt(l, 5)},\\ ${fmt(r, 5)}]`)} 付近で値が定まらない（定義域の外）</li>`);
    for (const b of D.breaks) items.push(`<li>${m(`x \\approx ${fmt(b.x, 6)}`)}：${b.kind === 'pole' ? '発散（極）' : b.kind === 'jump' ? `跳び（左 ${fmt(b.left, 4)}・右 ${fmt(b.right, 4)}）` : '値が定まらない点'}</li>`);
    out.push(sec('定義域と気をつける点', 'approx', `${items.length ? `<ul>${items.join('')}</ul>` : '<p>表示範囲では、値の定まらない点・不連続点は見つかりませんでした。</p>'}
      <p class="muted wb-note">表示範囲 ${m(`[${fmt(A.table.range ? A.table.range[0] : 0, 4)},\\ ${fmt(A.table.range ? A.table.range[1] : 0, 4)}]`)} を数値で調べた結果です。範囲の外・調べた点の間の細かい変化は見落とすことがあります。</p>`));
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
    if (I.status === 'exact') out.push(sec('定積分', 'exact', `<p>${head} ${m(`= ${I.valueTeX}`)}${/frac/.test(I.valueTeX) ? `（${m(`\\approx ${fmt(I.value, 10)}`)}）` : ''}</p><p class="muted wb-note">${I.cond}。区間の端は入力どおりの有限小数として計算しています。</p>`));
    else if (I.status === 'approx') out.push(sec('定積分', 'approx', `<p>${head} ${m(`\\approx ${fmt(I.value, 12)}`)}</p>
      <p class="muted wb-note">${I.method}。誤差の見積もり ${m(`${I.err.toExponential(1)}`)}${I.loose ? '（目標の精度に届きませんでした）' : ''}。${I.cond}。${I.byAntideriv != null ? `原始関数による値 ${m(fmt(I.byAntideriv, 12))} と照合できます。` : ''}</p>`));
    else out.push(sec('定積分', 'none', `<p>${I.reason}</p>`));
  }
  // 接線
  const T = A.tangent;
  if (T) {
    if (T.status === 'none') out.push(sec('接線', 'none', `<p>${T.reason}</p>`));
    else if (T.exact) out.push(sec('接線', 'exact', `<p>${m(`x_0 = ${T.exact.x0.toTeX()}`)} で ${m(`f(x_0) = ${T.exact.y0.toTeX()}`)}、${m(`f'(x_0) = ${T.exact.m.toTeX()}`)}</p>${m(`y = ${tanTeX(T.exact.m, T.exact.x0, T.exact.y0)}`, true)}`));
    else out.push(sec('接線', 'approx', `<p>${m(`x_0 = ${fmt(T.x0, 8)}`)} で ${m(`f(x_0) \\approx ${fmt(T.y0, 8)}`)}、${m(`f'(x_0) \\approx ${fmt(T.m, 8)}`)}</p><p class="muted wb-note">導関数の式に x₀ を代入した値（浮動小数点）。</p>`));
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
      const lab = p.ext === 'max' ? '<small>極大</small>' : p.ext === 'min' ? '<small>極小</small>' : '';
      r2.push(`<td>${p.valueTeX && p.valueTeX !== '—' ? m(p.valueTeX) : '—'}${lab}</td>`);
    }
  }
  head.push(`<td>${m(edgeR)}</td>`); r1.push('<td></td>'); r2.push('<td></td>');
  const kinds = pts.filter(p => p.kind !== 'crit').map(p => `${m(`x \\approx ${fmt(p.x, 6)}`)}：${p.kind === 'corner' ? '関数は定まるが微分できない（角・縦の接線）' : p.kind === 'edge' ? '定義域の端' : '不連続・発散'}`);
  const note = T.scope === 'all'
    ? (T.status === 'exact' ? "f′(x)=0 を厳密に解き、各区間の符号は区間の中の点で確かめました。" : "f′(x)=0 の根の一部は厳密に書けないため、近似値で表示しています（近似の根は「近似」と付けています）。")
    : `表示範囲 ${m(`[${fmt(T.range[0], 4)},\\ ${fmt(T.range[1], 4)}]`)} の中で、f′ の符号の変化・接する零点・微分できない点を数値で探しました。範囲の外は調べていません。`;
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
  let timer = null;
  const recompute = () => {
    timer = null;
    st.A = $('#wbA').value; st.bv = $('#wbbv').value; store(st);
    let A, b = null;
    try { A = parseMatrix(st.A); b = st.bv.trim() ? parseVector(st.bv) : null; $('.wb-err').textContent = ''; }
    catch (e) { $('.wb-err').textContent = e.message; $('.wb-out').innerHTML = ''; $('.wb-map').innerHTML = ''; return; }
    $('.wb-out').innerHTML = linResults(A, b);
    drawMap($('.wb-map'), A);
    renderMath(root, ctx);
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(recompute, 150); };
  $('#wbA').addEventListener('input', schedule);
  $('#wbbv').addEventListener('input', schedule);
  recompute();
  return () => { if (timer) clearTimeout(timer); };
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
      const lam = v.exact ? m(`\\lambda = ${v.exact.toTeX()}`) : m(`\\lambda \\approx ${fmtComplex(v.approx, 10)}`);
      const mult = v.mult > 1 ? `（重複度 ${v.mult}）` : '';
      let vec = '';
      if (v.vectors) vec = `固有空間の基底：${v.vectors.map(w => m(texV(w))).join('、')}`;
      else if (v.vector2) vec = `固有ベクトル：${m(texV(v.vector2))}`;
      else if (!v.exact) vec = '<span class="muted">固有ベクトルは出しません（固有値が近似のため）</span>';
      else vec = '<span class="muted">固有ベクトルは 2×2 のときだけ厳密に出します</span>';
      return `<li>${lam}${mult} ${v.exact ? '' : badge('approx')}<br>${vec}</li>`;
    });
    out.push(sec('固有値と固有ベクトル', allExact ? 'exact' : 'approx', `<ul class="wb-eig">${rows.join('')}</ul>
      <p class="muted wb-note">固有多項式の有理根と2次の因数の根は厳密に、それ以外は数値（アバース法）で求めています。</p>`));
    const D = E.diag;
    out.push(sec('対角化', D.ok === null ? 'none' : 'exact', `<p>${D.ok === true ? `対角化できます${D.field === 'C' ? '（複素数の範囲で。実数の範囲ではできません）' : ''}。` : D.ok === false ? '対角化できません。' : ''}${D.why}。</p>`));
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
