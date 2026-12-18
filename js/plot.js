// 解説の中の静的な図・グラフ（SVG の文字列を作る。DOM を使わないので、node のテストでも同じものを作れる）
//   docs/design/RICH_EXPLANATIONS_DESIGN.md §4。
//   ・図の数値は、データの式（objects）から計算する。データに座標・値を手で書かない（点の y、接線の傾き、固有ベクトル）。
//   ・関数の値は cas.js の厳密な評価（途中で ±∞・NaN なら NaN）。定まらない点・極の前後で線を切る。
//   ・色だけで区別しない：線の種類（実線・破線・点線・一点鎖線）と点の形（● ○ ■ ◆）を変える。
//   ・色は CSS 変数（ライト・ダーク）。viewBox なので拡大しても潰れない。role="img" と <title>・<desc>。
//   renderPlot(spec, objects) → { svg, legend: [{ style, tex, text }], data, desc, errors }

import { parse, toPlain } from './parser.js';
const TEX = (ast) => niceTeX(texOf(ast));
import { fnOf, strictCompile, diff, simplify, texOf, resolveNumber } from './cas.js';
import { Q, Q0, Q1 } from './rational.js';
import { parseMatrix, eigen } from './linalg.js';

export const FILE_VERSION = '0.34.0';

// 線の種類（色だけに頼らない）
export const STYLES = [
  { cls: 's1', dash: '', name: '実線' },
  { cls: 's2', dash: '7 4', name: '破線' },
  { cls: 's3', dash: '1.5 3.5', name: '点線' },
  { cls: 's4', dash: '9 3 2 3', name: '一点鎖線' },
];
export const MARKERS = ['dot', 'hole', 'square', 'diamond'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (v) => Math.round(v * 100) / 100;
let uidN = 0;

// ---------------------------------------------------------------- 数・式
// "1/3"・"pi/2"・2 などを数に。{ v, q（有理数なら Q）}
export function num(x, what = '数') {
  const r = resolveNumber(x);
  if (!r || r.error) throw new Error(`${what}「${x}」を数として読めません${r && r.error ? `（${r.error}）` : ''}`);
  return r;
}
// 式 → 構文木（objects の名前なら、その式）
export function exprOf(ref, objects = {}) {
  const o = objects[ref];
  const src = o ? (o.expr ?? o.term) : ref;
  if (o && o.type === 'matrix') throw new Error(`「${ref}」は行列です`);
  return parse(String(src));
}
// 有理数の代入で厳密に評価（+ − × ÷ と整数のべきだけ）。できなければ null
export function exactEval(ast, qs) {
  switch (ast.t) {
    case 'num': return ast.raw ? Q.parse(ast.raw) : Q.fromNumber(ast.v);
    case 'var': return qs[ast.n] || null;
    case 'neg': { const a = exactEval(ast.a, qs); return a && a.neg(); }
    case 'bin': {
      const a = exactEval(ast.a, qs), b = exactEval(ast.b, qs);
      if (!a || !b) return null;
      if (ast.op === '+') return a.add(b);
      if (ast.op === '-') return a.sub(b);
      if (ast.op === '*') return a.mul(b);
      if (ast.op === '/') return b.isZero() ? null : a.div(b);
      if (ast.op === '^') { if (!b.isInt() || Math.abs(Number(b.n)) > 64 || (a.isZero() && b.sign() < 0)) return null; return a.pow(Number(b.n)); }
      return null;
    }
    default: return null;
  }
}
// 曲線の参照：'f'、"f'"（導関数）、"f''"
export function curveOf(ref, objects, v = 'x') {
  const m = /^(.*?)('*)$/.exec(String(ref));
  let ast = exprOf(m[1], objects);
  for (let i = 0; i < m[2].length; i++) ast = simplify(diff(ast, v));
  return ast;
}
// 数の表示（有理数なら分数、そうでなければ小数）。マイナスは U+2212
export function fmtNum(v, q) {
  if (q) { const s = q.toString(); return s.replace(/^-/, '−'); }
  if (!Number.isFinite(v)) return '—';
  const s = Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(3) : String(Math.round(v * 1e4) / 1e4);
  return s.replace(/^-/, '−');
}
// 表示用の TeX：数と文字の積の「·」を省く（2·x³ → 2x³）。数と数の積（2·5ⁿ）は残す
export function niceTeX(t) { return String(t).replace(/(\d)\s*\\cdot\s*(?=\{?[a-zA-Z]|\\(?!cdot)[a-zA-Z])/g, '$1'); }
const qTeX = (q, v) => (q ? q.toTeX() : fmtNum(v).replace('−', '-'));

// ---------------------------------------------------------------- 座標・目盛り
function niceStep(span, target = 6) {
  const raw = span / target, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
function ticks(lo, hi, step) {
  const out = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + 1e-9 * step; k++) out.push(Math.round(k * step * 1e9) / 1e9);
  return out;
}
const tickLabel = (t) => (Math.abs(t) < 1e-12 ? '0' : String(Math.round(t * 1e6) / 1e6).replace(/^-/, '−'));

function frame(spec, { equal = false } = {}) {
  const [x0, x1] = spec.x.map(Number), [y0, y1] = spec.y.map(Number);
  if (!(x1 > x0) || !(y1 > y0)) throw new Error('範囲は「小さい方, 大きい方」の順に書きます');
  const W = 400, L = 34, R = 14, T = 14, B = 28;
  let H = spec.height || 270;
  if (equal) H = Math.round(Math.min(460, Math.max(180, (W - L - R) * (y1 - y0) / (x1 - x0) + T + B)));
  const pw = W - L - R, ph = H - T - B;
  const X = (x) => L + (x - x0) / (x1 - x0) * pw, Y = (y) => T + (y1 - y) / (y1 - y0) * ph;
  return { x0, x1, y0, y1, W, H, L, R, T, B, pw, ph, X, Y };
}

function axes(F, spec) {
  const { x0, x1, y0, y1, X, Y, L, T, pw, ph } = F;
  const sx = spec.xstep || niceStep(x1 - x0), sy = spec.ystep || niceStep(y1 - y0);
  const xt = ticks(x0, x1, sx), yt = ticks(y0, y1, sy);
  let g = `<g class="rxp-grid">`;
  for (const t of xt) g += `<line x1="${r2(X(t))}" y1="${T}" x2="${r2(X(t))}" y2="${T + ph}"/>`;
  for (const t of yt) g += `<line x1="${L}" y1="${r2(Y(t))}" x2="${L + pw}" y2="${r2(Y(t))}"/>`;
  g += `</g>`;
  // 軸（0 が範囲の中にあれば 0 の位置、なければ枠の端）
  const ax = y0 <= 0 && 0 <= y1 ? Y(0) : T + ph, ay = x0 <= 0 && 0 <= x1 ? X(0) : L;
  g += `<g class="rxp-axis"><line x1="${L}" y1="${r2(ax)}" x2="${L + pw}" y2="${r2(ax)}"/><line x1="${r2(ay)}" y1="${T}" x2="${r2(ay)}" y2="${T + ph}"/>`;
  for (const t of xt) g += `<line x1="${r2(X(t))}" y1="${r2(ax - 3)}" x2="${r2(X(t))}" y2="${r2(ax + 3)}"/>`;
  for (const t of yt) g += `<line x1="${r2(ay - 3)}" y1="${r2(Y(t))}" x2="${r2(ay + 3)}" y2="${r2(Y(t))}"/>`;
  g += `</g><g class="rxp-ticks">`;
  // 目盛りの数（下と左の外側に置き、曲線と重ねない）
  for (const t of xt) g += `<text x="${r2(X(t))}" y="${T + ph + 15}" text-anchor="middle">${tickLabel(t)}</text>`;
  for (const t of yt) g += `<text x="${L - 4}" y="${r2(Y(t) + 4)}" text-anchor="end">${tickLabel(t)}</text>`;
  g += `</g><g class="rxp-axname"><text x="${L + pw - 2}" y="${r2(ax - 6)}" text-anchor="end">${esc(spec.xlabel || 'x')}</text><text x="${r2(ay + 6)}" y="${T + 11}">${esc(spec.ylabel || 'y')}</text></g>`;
  return g;
}

function marker(kind, x, y, cls) {
  const c = `class="rxp-mk ${cls} ${kind}"`;
  if (kind === 'square') return `<rect ${c} x="${r2(x - 4)}" y="${r2(y - 4)}" width="8" height="8"/>`;
  if (kind === 'diamond') return `<path ${c} d="M${r2(x)} ${r2(y - 5.5)}L${r2(x + 5.5)} ${r2(y)}L${r2(x)} ${r2(y + 5.5)}L${r2(x - 5.5)} ${r2(y)}Z"/>`;
  return `<circle ${c} cx="${r2(x)}" cy="${r2(y)}" r="${kind === 'hole' ? 4.2 : 4}"/>`;
}
const pathAttr = (st) => `class="rxp-line ${st.cls}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}`;

function wrap(F, spec, body, defs, desc, uid) {
  const title = spec.alt || '';
  return `<svg class="rxp" viewBox="0 0 ${F.W} ${F.H}" role="img" aria-labelledby="${uid}-t ${uid}-d" xmlns="http://www.w3.org/2000/svg">`
    + `<title id="${uid}-t">${esc(title)}</title><desc id="${uid}-d">${esc(desc)}</desc>`
    + `<defs><clipPath id="${uid}-c"><rect x="${F.L}" y="${F.T}" width="${F.pw}" height="${F.ph}"/></clipPath>`
    + `<pattern id="${uid}-h" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="rxp-hatch"/></pattern>`
    + `<marker id="${uid}-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="rxp-arrowhead"/></marker>${defs}</defs>`
    + `<rect class="rxp-bg" x="${F.L}" y="${F.T}" width="${F.pw}" height="${F.ph}"/>`
    + body + `</svg>`;
}

// ---------------------------------------------------------------- 関数のグラフ
// 標本：n 等分。値が定まらない点・極の前後で線を切る（中間の3点で、端の値から大きく外れたら極とみなす）
export function sampleCurve(f, x0, x1, ylo, yhi, n = 480) {
  const span = yhi - ylo, segs = [];
  let cur = [];
  const clampY = (y) => Math.max(ylo - 4 * span, Math.min(yhi + 4 * span, y));
  let px = null, py = null;
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, y = f(x);
    if (!Number.isFinite(y)) { if (cur.length) segs.push(cur); cur = []; px = null; continue; }
    if (px !== null) {
      let pole = false;
      const big = Math.max(Math.abs(py), Math.abs(y), span) * 8;
      for (const s of [0.25, 0.5, 0.75]) {
        const ym = f(px + (x - px) * s);
        if (!Number.isFinite(ym) || Math.abs(ym) > big) { pole = true; break; }
      }
      if (!pole && (py > yhi + span && y < ylo - span || py < ylo - span && y > yhi + span)) pole = true;
      if (pole) { if (cur.length) segs.push(cur); cur = []; }
    }
    cur.push([x, clampY(y)]); px = x; py = y;
  }
  if (cur.length) segs.push(cur);
  return segs.filter(s => s.length > 1);
}
const segPath = (F, segs) => segs.map(s => 'M' + s.map(([x, y]) => `${r2(F.X(x))} ${r2(F.Y(y))}`).join('L')).join('');

function pointData(p, objects, v = 'x') {
  const xr = num(p.x, '点の x');
  let y, yq = null;
  if (p.on) {
    const ast = curveOf(p.on, objects, v);
    yq = xr.q ? exactEval(ast, { [v]: xr.q }) : null;
    y = yq ? yq.toNumber() : fnOf(ast, v)(xr.v);
    if (p.y != null) {   // y も書いてあるなら、曲線の上にあるか確かめる
      const yr = num(p.y, '点の y');
      if (!(Math.abs(yr.v - y) <= 1e-9 * (1 + Math.abs(y)))) throw new Error(`点 (${p.x}, ${p.y}) が曲線 ${p.on} の上にありません（${p.on}(${p.x}) = ${fmtNum(y, yq)}）`);
    }
  } else {
    const yr = num(p.y, '点の y'); y = yr.v; yq = yr.q;
  }
  if (!Number.isFinite(y)) throw new Error(`点 x = ${p.x} で ${p.on} の値が定まりません`);
  const xy = `(${fmtNum(xr.v, xr.q)}, ${fmtNum(y, yq)})`;
  const label = p.label == null ? '' : String(p.label).replace('{xy}', xy).replace('{x}', fmtNum(xr.v, xr.q)).replace('{y}', fmtNum(y, yq));
  return { x: xr.v, y, xq: xr.q, yq, label, marker: p.hole ? 'hole' : (p.marker || 'dot'), hole: !!p.hole };
}

function functionPlot(spec, objects, uid) {
  const F = frame(spec, { equal: !!spec.equal });
  const v = spec.var || 'x';
  let body = axes(F, spec), defs = '';
  const legend = [], data = { curves: [], points: [], tangent: null, secant: null, area: null, asymptotes: [] }, descs = [];
  const clip = `clip-path="url(#${uid}-c)"`;
  // 面積（網かけ）：曲線と x 軸の間。描くのは定義域の中だけ
  if (spec.area) {
    const ast = curveOf(spec.area.of, objects, v), f = fnOf(ast, v);
    const a = num(spec.area.from, '積分の下端'), b = num(spec.area.to, '積分の上端');
    const segs = sampleCurve(f, Math.min(a.v, b.v), Math.max(a.v, b.v), F.y0, F.y1, 240);
    let d = '';
    for (const s of segs) d += `M${r2(F.X(s[0][0]))} ${r2(F.Y(0))}` + s.map(([x, y]) => `L${r2(F.X(x))} ${r2(F.Y(y))}`).join('') + `L${r2(F.X(s[s.length - 1][0]))} ${r2(F.Y(0))}Z`;
    body += `<g ${clip}><path class="rxp-area" d="${d}"/><path d="${d}" fill="url(#${uid}-h)" class="rxp-area-h"/></g>`;
    data.area = { of: spec.area.of, a: a.v, b: b.v, aq: a.q, bq: b.q };
    legend.push({ style: { area: true }, tex: `\\displaystyle\\int_{${qTeX(a.q, a.v)}}^{${qTeX(b.q, b.v)}} ${TEX(ast)}\\,d${v}`, text: spec.area.label || '網かけの部分（x 軸より上は正、下は負として数える）' });
    descs.push(`${fmtNum(a.v, a.q)} から ${fmtNum(b.v, b.q)} までの網かけ`);
  }
  // 漸近線・補助線（一点鎖線は使わず、細い破線）
  for (const as of spec.asymptotes || []) {
    if (as.x != null) { const x = num(as.x).v; body += `<line class="rxp-asym" x1="${r2(F.X(x))}" y1="${F.T}" x2="${r2(F.X(x))}" y2="${F.T + F.ph}" stroke-dasharray="3 3"/>`; data.asymptotes.push({ x }); descs.push(`漸近線 x = ${fmtNum(x)}`); }
    if (as.y != null) { const yv = num(as.y); body += `<line class="rxp-asym" x1="${F.L}" y1="${r2(F.Y(yv.v))}" x2="${F.L + F.pw}" y2="${r2(F.Y(yv.v))}" stroke-dasharray="3 3"/>`; data.asymptotes.push({ y: yv.v }); descs.push(`漸近線 y = ${fmtNum(yv.v, yv.q)}`); }
    if (as.label) legend.push({ style: { asym: true }, tex: as.x != null ? `x = ${qTeX(num(as.x).q, num(as.x).v)}` : `y = ${qTeX(num(as.y).q, num(as.y).v)}`, text: as.label });
  }
  // 曲線
  (spec.curves || []).forEach((c, i) => {
    const st = STYLES[(c.style ?? i) % STYLES.length];
    const ast = curveOf(c.of, objects, v), f = fnOf(ast, v);
    const lo = c.from != null ? num(c.from).v : F.x0, hi = c.to != null ? num(c.to).v : F.x1;
    const segs = sampleCurve(f, Math.max(lo, F.x0), Math.min(hi, F.x1), F.y0, F.y1);
    body += `<path ${pathAttr(st)} ${clip} d="${segPath(F, segs)}"/>`;
    const tex = `${c.name || 'y'} = ${TEX(ast)}`;
    data.curves.push({ of: c.of, tex, segments: segs, style: st.cls });
    legend.push({ style: st, tex, text: c.label || '' });
    descs.push(`曲線 ${c.name || 'y'} = ${toPlainSafe(ast)}（${st.name}）`);
  });
  // 接線（導関数は記号微分。傾き・接点はデータの式から計算する）
  if (spec.tangent) {
    const t = spec.tangent, ast = curveOf(t.of, objects, v), d = simplify(diff(ast, v));
    const a = num(t.at, '接点'), f = fnOf(ast, v), df = fnOf(d, v);
    const yq = a.q ? exactEval(ast, { [v]: a.q }) : null, mq = a.q ? exactEval(d, { [v]: a.q }) : null;
    const y0 = yq ? yq.toNumber() : f(a.v), m = mq ? mq.toNumber() : df(a.v);
    if (!Number.isFinite(y0) || !Number.isFinite(m)) throw new Error(`x = ${t.at} で接線が定まりません`);
    const st = STYLES[(t.style ?? 1) % STYLES.length];
    const L = (x) => y0 + m * (x - a.v);
    body += `<line ${pathAttr(st)} ${clip} x1="${r2(F.X(F.x0))}" y1="${r2(F.Y(L(F.x0)))}" x2="${r2(F.X(F.x1))}" y2="${r2(F.Y(L(F.x1)))}"/>`;
    body += marker('diamond', F.X(a.v), F.Y(y0), st.cls);
    data.tangent = { x0: a.v, y0, m, x0q: a.q, y0q: yq, mq };
    const b0q = yq && mq && a.q ? yq.sub(mq.mul(a.q)) : null;
    const lineTeX = mq && b0q ? `y = ${linTeX(mq, b0q, v)}` : `y = ${fmtNum(m)}(${v} - ${fmtNum(a.v)}) + ${fmtNum(y0)}`;
    legend.push({ style: { ...st, marker: 'diamond' }, tex: lineTeX, text: t.label || `${v} = ${fmtNum(a.v, a.q)} での接線（傾き ${fmtNum(m, mq)}）` });
    descs.push(`点 (${fmtNum(a.v, a.q)}, ${fmtNum(y0, yq)}) での接線、傾き ${fmtNum(m, mq)}`);
  }
  // 弦（2点を結ぶ直線）：端点・傾きはデータの式から計算する
  if (spec.secant) {
    const sc = spec.secant, ast = curveOf(sc.of, objects, v), f = fnOf(ast, v);
    const a = num(sc.from, '弦の左端'), b = num(sc.to, '弦の右端');
    const faq = a.q ? exactEval(ast, { [v]: a.q }) : null, fbq = b.q ? exactEval(ast, { [v]: b.q }) : null;
    const fa = faq ? faq.toNumber() : f(a.v), fb = fbq ? fbq.toNumber() : f(b.v);
    if (!Number.isFinite(fa) || !Number.isFinite(fb) || a.v === b.v) throw new Error('弦の端点で値が定まりません');
    const mq = faq && fbq && a.q && b.q ? fbq.sub(faq).div(b.q.sub(a.q)) : null, m = mq ? mq.toNumber() : (fb - fa) / (b.v - a.v);
    const st = STYLES[(sc.style ?? 2) % STYLES.length];
    const Ls = (x) => fa + m * (x - a.v);
    body += `<line ${pathAttr(st)} ${clip} x1="${r2(F.X(F.x0))}" y1="${r2(F.Y(Ls(F.x0)))}" x2="${r2(F.X(F.x1))}" y2="${r2(F.Y(Ls(F.x1)))}"/>`;
    body += marker('square', F.X(a.v), F.Y(fa), st.cls) + marker('square', F.X(b.v), F.Y(fb), st.cls);
    data.secant = { a: a.v, b: b.v, fa, fb, m, mq };
    legend.push({ style: { ...st, marker: 'square' }, tex: '', text: sc.label || `${fmtNum(a.v, a.q)} と ${fmtNum(b.v, b.q)} を結ぶ弦（傾き ${fmtNum(m, mq)}）` });
    descs.push(`点 (${fmtNum(a.v, a.q)}, ${fmtNum(fa, faq)}) と (${fmtNum(b.v, b.q)}, ${fmtNum(fb, fbq)}) を結ぶ弦、傾き ${fmtNum(m, mq)}`);
  }
  // 点
  for (const p of spec.points || []) {
    const P = pointData(p, objects, v);
    data.points.push(P);
    body += marker(P.marker, F.X(P.x), F.Y(P.y), p.on ? STYLES[(spec.curves || []).findIndex(c => c.of === p.on) % STYLES.length]?.cls || 's1' : 's1');
    if (P.label) {
      const right = F.X(P.x) < F.L + F.pw * 0.7;
      const dy = p.below ? 16 : -8;
      body += `<text class="rxp-plabel" x="${r2(F.X(P.x) + (right ? 7 : -7))}" y="${r2(F.Y(P.y) + dy)}" text-anchor="${right ? 'start' : 'end'}">${esc(P.label)}</text>`;
    }
    descs.push(`${P.hole ? '白丸（その点では定義されない）' : '点'} ${P.label || `(${fmtNum(P.x, P.xq)}, ${fmtNum(P.y, P.yq)})`}`);
  }
  if ((spec.points || []).some(p => p.hole)) legend.push({ style: { marker: 'hole' }, tex: '', text: '白丸：その点では関数が定義されない（近づく値）' });
  const desc = `${v} が ${fmtNum(F.x0)} から ${fmtNum(F.x1)}、y が ${fmtNum(F.y0)} から ${fmtNum(F.y1)} の範囲。` + descs.join('。');
  return { svg: wrap(F, spec, body, defs, desc, uid), legend, data, desc };
}
function toPlainSafe(ast) { try { return toPlain(ast); } catch { return ''; } }
function linTeX(m, b, v) {
  const mt = m.isZero() ? '' : m.eq(Q1) ? v : m.eq(Q1.neg()) ? `-${v}` : `${m.toTeX()}${v}`;
  if (!mt) return b.toTeX();
  if (b.isZero()) return mt;
  return `${mt} ${b.sign() < 0 ? '-' : '+'} ${b.abs().toTeX()}`;
}

// ---------------------------------------------------------------- 数列・部分和
function sequencePlot(spec, objects, uid) {
  const F = frame({ ...spec, xlabel: spec.xlabel || 'n', ylabel: spec.ylabel || '' });
  const v = spec.var || 'n';
  const ast = exprOf(spec.of, objects), f = fnOf(ast, v);
  const [n0, n1] = spec.n.map(Number);
  if (!Number.isInteger(n0) || !Number.isInteger(n1) || n1 < n0 || n1 - n0 > 400) throw new Error('n の範囲は整数で、400 項まで');
  let body = axes(F, { ...spec, xlabel: spec.xlabel || 'n', ylabel: spec.ylabel || '', xstep: spec.xstep || Math.max(1, niceStep(n1 - n0)) }), defs = '';
  const clip = `clip-path="url(#${uid}-c)"`;
  const legend = [], descs = [];
  const terms = [], sums = [];
  let S = 0;
  for (let n = n0; n <= n1; n++) { const a = f(n); if (!Number.isFinite(a)) throw new Error(`n = ${n} で項が定まりません`); terms.push([n, a]); S += a; sums.push([n, S]); }
  const data = { terms, partial: spec.partial ? sums : null, limit: null, eps: null };
  if (spec.limit != null) {
    const L = num(spec.limit, '極限');
    data.limit = { v: L.v, q: L.q };
    if (spec.eps != null) {
      const e = num(spec.eps, 'ε');
      data.eps = e.v;
      body += `<g ${clip}><rect class="rxp-band" x="${F.L}" y="${r2(F.Y(L.v + e.v))}" width="${F.pw}" height="${r2(F.Y(L.v - e.v) - F.Y(L.v + e.v))}"/><rect fill="url(#${uid}-h)" class="rxp-area-h" x="${F.L}" y="${r2(F.Y(L.v + e.v))}" width="${F.pw}" height="${r2(F.Y(L.v - e.v) - F.Y(L.v + e.v))}"/></g>`;
      legend.push({ style: { area: true }, tex: `|y - ${qTeX(L.q, L.v)}| < ${qTeX(e.q, e.v)}`, text: '網かけの帯（ε の幅）' });
    }
    body += `<line class="rxp-line s4" stroke-dasharray="${STYLES[3].dash}" x1="${F.L}" y1="${r2(F.Y(L.v))}" x2="${F.L + F.pw}" y2="${r2(F.Y(L.v))}"/>`;
    legend.push({ style: STYLES[3], tex: `y = ${qTeX(L.q, L.v)}`, text: spec.limitLabel || '極限の値' });
    descs.push(`極限の値 ${fmtNum(L.v, L.q)} の水平線`);
  }
  if (!spec.hideTerms) {
    for (const [n, a] of terms) body += marker('dot', F.X(n), F.Y(a), 's1');
    legend.push({ style: { ...STYLES[0], marker: 'dot', noline: true }, tex: `a_{${v}} = ${TEX(ast)}`, text: spec.termLabel || '各項（●）' });
    descs.push(`項 a_n（●）を n = ${n0} から ${n1} まで`);
  }
  if (spec.partial) {
    body += `<path ${pathAttr(STYLES[2])} ${clip} d="M${sums.map(([n, s]) => `${r2(F.X(n))} ${r2(F.Y(s))}`).join('L')}"/>`;
    for (const [n, s] of sums) body += marker('square', F.X(n), F.Y(s), 's3');
    legend.push({ style: { ...STYLES[2], marker: 'square' }, tex: `S_{N} = \\sum_{${v}=${n0}}^{N} ${TEX(ast)}`, text: spec.partialLabel || '部分和（■）' });
    descs.push(`部分和 S_N（■）。S_${n1} ≈ ${fmtNum(S)}`);
  }
  const desc = `n が ${n0} から ${n1}。` + descs.join('。');
  return { svg: wrap(F, { ...spec }, body, defs, desc, uid), legend, data, desc };
}

// ---------------------------------------------------------------- 等高線（2変数）・勾配
// 格子での近似（marching squares）。点の位置・分類は検算（checks）で確かめる
function contourPlot(spec, objects, uid) {
  const F = frame(spec, { equal: true });
  const ast = exprOf(spec.of, objects), g = strictCompile(ast);
  const val = (x, y) => { const z = g({ x, y }); return typeof z === 'number' && Number.isFinite(z) ? z : NaN; };
  let body = axes(F, spec);
  const clip = `clip-path="url(#${uid}-c)"`;
  const N = spec.grid || 72, xs = [], ys = [], Z = [];
  for (let i = 0; i <= N; i++) { xs.push(F.x0 + (F.x1 - F.x0) * i / N); ys.push(F.y0 + (F.y1 - F.y0) * i / N); }
  for (let j = 0; j <= N; j++) { Z.push([]); for (let i = 0; i <= N; i++) Z[j].push(val(xs[i], ys[j])); }
  const levels = (spec.levels || []).map(l => num(l, '等高線の値'));
  const legend = [], data = { levels: levels.map(l => l.v), segments: {}, points: [], gradient: [] };
  levels.forEach((lv, k) => {
    const c = lv.v, segs = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const v = [Z[j][i], Z[j][i + 1], Z[j + 1][i + 1], Z[j + 1][i]];
      if (v.some(z => !Number.isFinite(z))) continue;
      const P = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
      const cross = [];
      for (let e = 0; e < 4; e++) {
        const a = v[e] - c, b = v[(e + 1) % 4] - c;
        if ((a < 0) !== (b < 0)) { const t = a / (a - b); cross.push([P[e][0] + t * (P[(e + 1) % 4][0] - P[e][0]), P[e][1] + t * (P[(e + 1) % 4][1] - P[e][1])]); }
      }
      if (cross.length === 2) segs.push(cross);
      else if (cross.length === 4) { segs.push([cross[0], cross[1]]); segs.push([cross[2], cross[3]]); }
    }
    data.segments[c] = segs.length;
    const zero = Math.abs(c) < 1e-15;
    body += `<path class="rxp-contour${zero ? ' zero' : ''}" ${clip} ${zero ? '' : `stroke-dasharray="${k % 2 ? '4 3' : ''}"`} d="${segs.map(([[a, b], [p, q]]) => `M${r2(F.X(a))} ${r2(F.Y(b))}L${r2(F.X(p))} ${r2(F.Y(q))}`).join('')}"/>`;
  });
  legend.push({ style: { contour: true }, tex: `${spec.name || 'f'}(x, y) = c\\quad (c = ${levels.map(l => qTeX(l.q, l.v)).join(',\\ ')})`, text: '等高線（太線は c = 0。実線と破線を交互に）' });
  if (spec.gradient) {
    const gx = simplify(diff(ast, 'x')), gy = simplify(diff(ast, 'y'));
    const fx = strictCompile(gx), fy = strictCompile(gy);
    const M = spec.gradient === true ? 7 : spec.gradient, len = Math.min(F.pw, F.ph) / M * 0.42;
    let gpath = '';
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = F.x0 + (F.x1 - F.x0) * (i + 0.5) / M, y = F.y0 + (F.y1 - F.y0) * (j + 0.5) / M;
      const u = fx({ x, y }), w = fy({ x, y }), n = Math.hypot(u, w);
      if (!Number.isFinite(n) || n < 1e-9) continue;
      const X0 = F.X(x), Y0 = F.Y(y), dx = u / n * len, dy = -w / n * len;
      gpath += `<line x1="${r2(X0 - dx / 2)}" y1="${r2(Y0 - dy / 2)}" x2="${r2(X0 + dx / 2)}" y2="${r2(Y0 + dy / 2)}" marker-end="url(#${uid}-a)"/>`;
      data.gradient.push({ x, y, u, w });
    }
    body += `<g class="rxp-grad">${gpath}</g>`;
    legend.push({ style: { arrow: true }, tex: `\\nabla ${spec.name || 'f'} = \\left(${TEX(gx)},\\ ${TEX(gy)}\\right)`, text: '矢印：勾配の向き（長さはそろえてある）。等高線と直交する' });
  }
  for (const p of spec.points || []) {
    const x = num(p.x), y = num(p.y);
    const zq = x.q && y.q ? exactEval(ast, { x: x.q, y: y.q }) : null;
    const z = zq ? zq.toNumber() : val(x.v, y.v);
    const xy = `(${fmtNum(x.v, x.q)}, ${fmtNum(y.v, y.q)})`;
    const label = String(p.label || '').replace('{xy}', xy).replace('{z}', fmtNum(z, zq));
    data.points.push({ x: x.v, y: y.v, xq: x.q, yq: y.q, z, zq, label, kind: p.kind || null });
    body += marker(p.marker || (p.kind === 'saddle' ? 'diamond' : 'dot'), F.X(x.v), F.Y(y.v), 's2');
    if (label) body += `<text class="rxp-plabel" x="${r2(F.X(x.v) + 7)}" y="${r2(F.Y(y.v) - 7)}">${esc(label)}</text>`;
  }
  const desc = `x が ${fmtNum(F.x0)} から ${fmtNum(F.x1)}、y が ${fmtNum(F.y0)} から ${fmtNum(F.y1)} の範囲の等高線 ${levels.map(l => fmtNum(l.v, l.q)).join('、')}。` + data.points.map(p => `点 ${p.label}`).join('。');
  return { svg: wrap(F, spec, body, '', desc, uid), legend, data, desc };
}

// ---------------------------------------------------------------- ベクトル・線形写像
function arrow(F, a, b, cls, uid, dash = '') {
  return `<line class="rxp-vec ${cls}" x1="${r2(F.X(a[0]))}" y1="${r2(F.Y(a[1]))}" x2="${r2(F.X(b[0]))}" y2="${r2(F.Y(b[1]))}" marker-end="url(#${uid}-a)"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}
function vecLabel(F, p, text) {
  return `<text class="rxp-plabel" x="${r2(F.X(p[0]) + 6)}" y="${r2(F.Y(p[1]) - 6)}">${esc(text)}</text>`;
}
export function matrixOf(ref, objects) {
  const o = objects[ref];
  return parseMatrix(o && o.type === 'matrix' ? o.value : ref);
}
// 2×2 の固有値・固有ベクトル（有理数の固有値だけ、向きを描く）
export function eigen2(Aq) {
  const e = eigen(Aq);
  return e.values.filter(v => v.real && v.exact && v.exact.isRational() && v.vectors).map(v => ({ lambda: v.exact.a, vectors: v.vectors }));
}
function linearMapPlot(spec, objects, uid) {
  const F = frame(spec, { equal: true });
  const Aq = matrixOf(spec.matrix, objects);
  if (Aq.length !== 2 || Aq[0].length !== 2) throw new Error('線形写像の図は 2×2 の行列だけ');
  const A = Aq.map(r => r.map(x => x.toNumber()));
  const ap = (v) => [A[0][0] * v[0] + A[0][1] * v[1], A[1][0] * v[0] + A[1][1] * v[1]];
  let body = axes(F, spec);
  const clip = `clip-path="url(#${uid}-c)"`;
  const legend = [], data = { matrix: A, images: {}, eigen: [] }, descs = [];
  const show = new Set(spec.show || ['grid', 'square', 'basis', 'eigen']);
  if (show.has('grid')) {
    let d = '';
    for (let k = -6; k <= 6; k++) {
      const p = ap([k, -40]), q = ap([k, 40]), r = ap([-40, k]), s = ap([40, k]);
      d += `M${r2(F.X(p[0]))} ${r2(F.Y(p[1]))}L${r2(F.X(q[0]))} ${r2(F.Y(q[1]))}M${r2(F.X(r[0]))} ${r2(F.Y(r[1]))}L${r2(F.X(s[0]))} ${r2(F.Y(s[1]))}`;
    }
    body += `<path class="rxp-mapgrid" ${clip} d="${d}"/>`;
    legend.push({ style: { mapgrid: true }, tex: '', text: '細線：方眼の線（x = 整数, y = 整数）が A で写った先' });
  }
  if (show.has('square')) {
    const sq = [[0, 0], [1, 0], [1, 1], [0, 1]], im = sq.map(ap);
    body += `<path class="rxp-line s3" stroke-dasharray="${STYLES[2].dash}" d="M${sq.map(p => `${r2(F.X(p[0]))} ${r2(F.Y(p[1]))}`).join('L')}Z"/>`;
    body += `<g ${clip}><path class="rxp-area" d="M${im.map(p => `${r2(F.X(p[0]))} ${r2(F.Y(p[1]))}`).join('L')}Z"/><path fill="url(#${uid}-h)" class="rxp-area-h" d="M${im.map(p => `${r2(F.X(p[0]))} ${r2(F.Y(p[1]))}`).join('L')}Z"/><path class="rxp-line s1" fill="none" d="M${im.map(p => `${r2(F.X(p[0]))} ${r2(F.Y(p[1]))}`).join('L')}Z"/></g>`;
    data.images.square = im;
    const dq = Aq[0][0].mul(Aq[1][1]).sub(Aq[0][1].mul(Aq[1][0]));
    legend.push({ style: STYLES[2], tex: '', text: '点線：単位正方形' });
    legend.push({ style: { area: true }, tex: `\\det A = ${dq.toTeX()}`, text: '網かけ：単位正方形の像（面積は |det A| 倍、向きは det A の符号）' });
    descs.push(`単位正方形の像は平行四辺形（面積 ${fmtNum(Math.abs(dq.toNumber()))}）`);
  }
  if (show.has('basis')) {
    const e1 = ap([1, 0]), e2 = ap([0, 1]);
    body += arrow(F, [0, 0], [1, 0], 's2', uid, STYLES[1].dash) + arrow(F, [0, 0], [0, 1], 's2', uid, STYLES[1].dash);
    body += arrow(F, [0, 0], e1, 's1', uid) + arrow(F, [0, 0], e2, 's1', uid);
    body += vecLabel(F, e1, 'Ae₁') + vecLabel(F, e2, 'Ae₂');
    data.images.e1 = e1; data.images.e2 = e2;
    legend.push({ style: { ...STYLES[0], arrow: true }, tex: `A\\boldsymbol e_1 = (${Aq[0][0].toTeX()},\\ ${Aq[1][0].toTeX()}),\\ A\\boldsymbol e_2 = (${Aq[0][1].toTeX()},\\ ${Aq[1][1].toTeX()})`, text: '実線の矢印：基本ベクトルの像（A の列）。破線の矢印：e₁, e₂' });
    descs.push(`Ae₁ = (${fmtNum(e1[0])}, ${fmtNum(e1[1])})、Ae₂ = (${fmtNum(e2[0])}, ${fmtNum(e2[1])})`);
  }
  if (show.has('eigen')) {
    const eg = eigen2(Aq);
    eg.forEach((e, k) => {
      for (const vq of e.vectors) {
        const v = vq.map(x => x.toNumber());
        const n = Math.hypot(v[0], v[1]), far = 40 / n;
        body += `<line class="rxp-eig" ${clip} stroke-dasharray="${STYLES[3].dash}" x1="${r2(F.X(-v[0] * far))}" y1="${r2(F.Y(-v[1] * far))}" x2="${r2(F.X(v[0] * far))}" y2="${r2(F.Y(v[1] * far))}"/>`;
        const Av = ap(v);
        body += arrow(F, [0, 0], v, 's4', uid) + vecLabel(F, k ? [v[0], v[1] - 0.2] : v, `v (λ=${fmtNum(e.lambda.toNumber(), e.lambda)})`);
        data.eigen.push({ lambda: e.lambda.toNumber(), lambdaQ: e.lambda, v, Av });
        descs.push(`固有値 ${fmtNum(e.lambda.toNumber(), e.lambda)} の固有ベクトル (${v.map(x => fmtNum(x)).join(', ')}) の方向の直線（写しても同じ直線の上）`);
      }
    });
    if (eg.length) legend.push({ style: STYLES[3], tex: eg.map(e => `\\lambda = ${e.lambda.toTeX()}`).join(',\\ '), text: '一点鎖線：固有ベクトルの方向（A で写しても、この直線の上で λ 倍されるだけ）' });
  }
  const desc = `行列 A = [[${A[0].join(', ')}], [${A[1].join(', ')}]] による平面の写り方。` + descs.join('。');
  return { svg: wrap(F, spec, body, '', desc, uid), legend, data, desc };
}
function vectorsPlot(spec, objects, uid) {
  const F = frame(spec, { equal: true });
  let body = axes(F, spec);
  const legend = [], data = { vectors: [] }, descs = [];
  (spec.vectors || []).forEach((vv, i) => {
    const st = STYLES[(vv.style ?? i) % STYLES.length];
    const from = (vv.from || ['0', '0']).map(x => num(x).v);
    const comp = (objects[vv.to] ? String(objects[vv.to].value) : String(vv.to)).split(/[\s,]+/).filter(Boolean).map(x => num(x));
    const to = [from[0] + comp[0].v, from[1] + comp[1].v];
    body += arrow(F, from, to, st.cls, uid, st.dash);
    if (vv.label) body += vecLabel(F, to, vv.label);
    data.vectors.push({ from, to });
    legend.push({ style: { ...st, arrow: true }, tex: `${vv.name || ''} = (${comp.map(c => qTeX(c.q, c.v)).join(',\\ ')})`, text: vv.text || '' });
    descs.push(`ベクトル ${vv.label || ''} = (${comp.map(c => fmtNum(c.v, c.q)).join(', ')})`);
  });
  const desc = descs.join('。');
  return { svg: wrap(F, spec, body, '', desc, uid), legend, data, desc };
}

// ---------------------------------------------------------------- 入口
const KINDS = { function: functionPlot, sequence: sequencePlot, contour: contourPlot, 'linear-map': linearMapPlot, vectors: vectorsPlot };
export const PLOT_KINDS = Object.keys(KINDS);
export function renderPlot(spec, objects = {}, { uid } = {}) {
  const k = KINDS[spec.kind];
  if (!k) throw new Error(`図の種類「${spec.kind}」はありません（${PLOT_KINDS.join('・')}）`);
  if (!Array.isArray(spec.x) || !Array.isArray(spec.y)) {
    if (spec.kind === 'sequence' && !spec.x) spec = { ...spec, x: [spec.n[0] - 0.5, spec.n[1] + 0.5] };
    if (!Array.isArray(spec.x) || !Array.isArray(spec.y)) throw new Error('図の範囲 x・y が必要です');
  }
  return k(spec, objects, uid || `rxp${++uidN}`);
}

// 凡例（HTML）：線の見本の小さな SVG と、式（KaTeX は表示の側で）
export function swatch(st = {}) {
  let s = `<svg class="rxp-sw" viewBox="0 0 34 14" aria-hidden="true">`;
  if (st.area) s += `<rect x="2" y="2" width="30" height="10" class="rxp-area"/><path d="M4 12L12 2M12 12L20 2M20 12L28 2" class="rxp-hatch"/>`;
  else if (st.contour) s += `<path d="M2 11C10 2 22 2 32 11" class="rxp-contour zero" fill="none"/>`;
  else if (st.mapgrid) s += `<path d="M2 4L32 2M2 12L32 10M8 1L6 13M24 1L22 13" class="rxp-mapgrid"/>`;
  else if (st.asym) s += `<line x1="2" y1="7" x2="32" y2="7" class="rxp-asym" stroke-dasharray="3 3"/>`;
  else if (st.cls && !st.noline) s += `<line x1="2" y1="7" x2="32" y2="7" class="rxp-line ${st.cls}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}/>`;
  if (st.arrow) s += `<path d="M27 3L32 7L27 11" class="rxp-line ${st.cls || ''}" fill="none"/>`;
  if (st.marker) s += marker(st.marker, 17, 7, st.cls || 's1');
  return s + `</svg>`;
}
