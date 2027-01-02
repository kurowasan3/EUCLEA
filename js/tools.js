// 道具の指定（euclea.tool/1）：講義・カード・解説・ワークベンチの URL から、同じ計算・グラフの部品を開くための共通の形
//   docs/design/LEARNING_SYSTEM_DESIGN.md §7-1・§11-5。DOM を使わない（node のテストで同じ判定をする）。
//   ・計算・描画のエンジンは増やさない。既存の部品（workbench・graph・graph3d・plane・rich の教材）に振り分けるだけ。
//   ・検査は、それぞれの部品と同じ読み方（parser・linalg・graph の analyze・plane・rich の widgetState）で行う。
//     ここで読めた式は、開いた先でも同じように読める。
//   validateTool(spec, { objects }) → { ok, errors }
//   toolHref(spec, { objects }) → URL のハッシュ（ワークベンチで開けるもの）か null
//   toolLabel(spec) → 画面に出す名前
//   fromWbArg(arg) → ワークベンチの URL（#wb=…）の引数を道具の指定に

import { parse, freeVars } from './parser.js';
import { parseMatrix } from './linalg.js';
import { analyzeFlat } from './graph.js';
import { analyzeSpace } from './graph3d.js';
import { analyzePlane } from './plane.js';
import { WIDGETS, widgetState } from './rich.js';
import { taylor, partialSums, readCenter, TAYLOR_MAX, SUM_MAX } from './series.js';
import { readRHS } from './ode.js';
import { analyze2 } from './multivar.js';

export const FILE_VERSION = '0.34.0';

export const TOOL_SCHEMA = 'euclea.tool/1';
// engine → 画面の名前。reserved は設計だけ（Phase 3 で作る。今は「計算しない」と理由を出す）
export const ENGINES = {
  'wb-calc': { name: '数学ワークベンチ（微分積分）' },
  'wb-lin': { name: '数学ワークベンチ（線形代数）' },
  graph2d: { name: 'グラフ（座標平面）' },
  graph3d: { name: 'グラフ（空間）' },
  complex: { name: 'グラフ（複素数平面）' },
  widget: { name: '動かして確かめる教材' },
  'wb-series': { name: '数学ワークベンチ（級数・テイラー多項式）' },   // v0.18（Phase 3）
  'wb-ode': { name: '数学ワークベンチ（微分方程式）' },
  'wb-multi': { name: '数学ワークベンチ（2 変数関数）' },
  conformal: { name: '複素関数による格子の写像', reserved: true },   // §7-2 の 4。まだ作っていない
};
// ワークベンチと同じ上限（docs/design/EUCLEA_LEARNING_ENVIRONMENT_DESIGN.md §5-2「入力の上限」）
const MAX_EXPR = 300, MAX_MATRIX = 8, MAX_LINES = 8;

const matrixSrc = (v, objects) => {
  if (typeof v !== 'string') return null;
  const o = objects && Object.prototype.hasOwnProperty.call(objects, v) ? objects[v] : null;
  if (o) return o.type === 'matrix' ? String(o.value) : null;
  return v;
};

export function validateTool(spec, { objects = {} } = {}) {
  const errors = [];
  const E = (m) => errors.push(m);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, errors: ['道具の指定がオブジェクトではありません'] };
  const eng = ENGINES[spec.engine];
  if (!eng) return { ok: false, errors: [`engine「${spec.engine}」は使えません（${Object.keys(ENGINES).join('・')}）`] };
  if (eng.reserved) return { ok: false, errors: [`engine「${spec.engine}」はまだ作っていません（設計だけ）`] };
  const lines = (k) => {
    const xs = spec[k];
    if (!Array.isArray(xs) || !xs.length || xs.some(x => typeof x !== 'string' || !x.trim())) { E(`${k} は空でない式の配列`); return null; }
    if (xs.length > MAX_LINES) E(`${k} は ${MAX_LINES} 行まで`);
    for (const x of xs) if (x.length > MAX_EXPR) E(`${k} の式は ${MAX_EXPR} 文字まで`);
    return xs;
  };
  if (spec.engine === 'wb-calc') {
    if (typeof spec.f !== 'string' || !spec.f.trim()) E('f（関数の式）がありません');
    else if (spec.f.length > MAX_EXPR) E(`f は ${MAX_EXPR} 文字まで`);
    else {
      try {
        const vs = [...freeVars(parse(spec.f))].filter(v => v !== 'x' && !(spec.params || []).includes(v));
        if (vs.length) E(`f に x 以外の文字（${vs.join('・')}）があります。スライダーにするなら params に書きます`);
      } catch (e) { E(`f を読めません：${e.message}`); }
    }
    const a = spec.a, b = spec.b;
    if ((a == null) !== (b == null)) E('積分の区間は a と b の両方を書きます');
    else if (a != null && !(typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && a < b)) E('積分の区間は有限の数で a < b');
  } else if (spec.engine === 'wb-lin') {
    const src = matrixSrc(spec.A, objects);
    if (src == null) E('A（行列。objects の名前か「1 2; 3 4」の形）がありません');
    else {
      try {
        const M = parseMatrix(src);
        const rows = M.length, cols = rows ? M[0].length : 0;
        if (rows > MAX_MATRIX || cols > MAX_MATRIX) E(`行列は ${MAX_MATRIX}×${MAX_MATRIX} まで`);
        if (spec.b != null) {
          const bsrc = matrixSrc(spec.b, objects);
          const B = bsrc == null ? null : parseMatrix(bsrc);
          if (!B || B.length !== rows) E('右辺 b の行の数が A と違います');
        }
      } catch (e) { E(`A を読めません：${e.message}`); }
    }
  } else if (spec.engine === 'graph2d') {
    const xs = lines('exprs');
    if (xs) analyzeFlat(xs).forEach((r, i) => { if (!r || r.error) E(`exprs[${i}] を読めません：${(r && r.error) || ''}`); });
  } else if (spec.engine === 'graph3d') {
    const xs = lines('exprs');
    if (xs) analyzeSpace(xs).forEach((r, i) => { if (!r || r.error) E(`exprs[${i}] を読めません：${(r && r.error) || ''}`); });
  } else if (spec.engine === 'complex') {
    const xs = lines('exprs');
    if (xs) analyzePlane(xs, 'complex').forEach((r, i) => { if (!r || r.error) E(`exprs[${i}] を読めません：${(r && r.error) || ''}`); });
  } else if (spec.engine === 'wb-series') {
    if (spec.kind === 'taylor') {
      if (typeof spec.f !== 'string' || !spec.f.trim()) E('f（関数の式）がありません');
      else if (spec.f.length > MAX_EXPR) E(`f は ${MAX_EXPR} 文字まで`);
      const a = spec.a == null ? '0' : String(spec.a);
      const n = spec.n == null ? 5 : spec.n;
      if (!Number.isInteger(n) || n < 0 || n > TAYLOR_MAX) E(`n（次数）は 0 から ${TAYLOR_MAX} までの整数`);
      else if (typeof spec.f === 'string' && spec.f.trim()) { const r = taylor(spec.f, a, 0); if (r.error) E(`テイラー多項式の指定を読めません：${r.error}`); }
      else if (readCenter(a).error) E(readCenter(a).error);
    } else if (spec.kind === 'sum') {
      if (typeof spec.term !== 'string' || !spec.term.trim()) E('term（項 a_k の式）がありません');
      else {
        const k0 = spec.k0 == null ? 1 : spec.k0, n = spec.n == null ? 30 : spec.n;
        const r = partialSums(spec.term, k0, Number.isInteger(n) && Number.isInteger(k0) ? Math.min(n, k0 + SUM_MAX - 1) : n);
        if (r.error) E(`部分和の指定を読めません：${r.error}`);
      }
    } else E('kind は taylor（テイラー多項式）か sum（級数の部分和）');
  } else if (spec.engine === 'wb-ode') {
    try { readRHS(spec.kind, spec.f == null ? '' : String(spec.f), spec.g == null ? '' : String(spec.g)); }
    catch (e) { E(`微分方程式の指定を読めません：${e.message}`); }
    if (spec.init != null && !(Array.isArray(spec.init) && spec.init.length <= 4 && spec.init.every(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v))))) E('init は初期値 [x, y] の配列（4 つまで）');
  } else if (spec.engine === 'wb-multi') {
    if (typeof spec.f !== 'string' || !spec.f.trim()) E('f（2 変数関数の式）がありません');
    else { const r = analyze2(spec.f, { xmin: -1, xmax: 1, ymin: -1, ymax: 1 }); if (r.error) E(`f を読めません：${r.error}`); }
  } else if (spec.engine === 'widget') {
    if (!WIDGETS.includes(spec.widget)) E(`widget「${spec.widget}」は使えません（${WIDGETS.join('・')}）`);
    else { try { widgetState(spec, objects); } catch (e) { E(`教材の設定が読めません：${e.message}`); } }
  }
  if (spec.view != null) {
    const v = spec.view;
    if (!Array.isArray(v) || v.length !== 4 || v.some(x => typeof x !== 'number' || !Number.isFinite(x)) || !(v[0] < v[1] && v[2] < v[3])) E('view は [xmin, xmax, ymin, ymax]（有限の数で min < max）');
  }
  return { ok: errors.length === 0, errors };
}

// ワークベンチで開けるものは、既存の URL（#wb=calc:<式>・#wb=lin:<行列。行は ;>）にする。同じ URL を手で開いたときと同じ状態になる
export function toolHref(spec, { objects = {} } = {}) {
  if (!validateTool(spec, { objects }).ok) return null;
  if (spec.engine === 'wb-calc') return `#wb=calc:${encodeURIComponent(spec.f)}`;
  if (spec.engine === 'wb-lin') return `#wb=lin:${encodeURIComponent(matrixSrc(spec.A, objects).replace(/\s*[\n;]\s*/g, '; ').trim())}`;
  // v0.18：区切りは「;」、微分方程式の初期値は「@x,y;x,y」（式に ; と @ は使わない）。js/workbench.js の applyWbArg と同じ形
  if (spec.engine === 'wb-series') return spec.kind === 'taylor'
    ? `#wb=taylor:${encodeURIComponent(`${spec.f};${spec.a == null ? '0' : spec.a};${spec.n == null ? 5 : spec.n}`)}`
    : `#wb=sum:${encodeURIComponent(`${spec.term};${spec.k0 == null ? 1 : spec.k0};${spec.n == null ? 30 : spec.n}`)}`;
  if (spec.engine === 'wb-ode') {
    const eq = spec.kind === 'system' ? `${spec.f};${spec.g}` : spec.f;
    return `#wb=ode:${encodeURIComponent(eq + (spec.init ? '@' + spec.init.map(p => p.join(',')).join(';') : ''))}`;
  }
  if (spec.engine === 'wb-multi') return `#wb=multi:${encodeURIComponent(spec.f)}`;
  return null;   // グラフ・教材はその場に埋め込む（画面の側で mount する）
}

export function toolLabel(spec) {
  const eng = spec && ENGINES[spec.engine];
  return eng ? eng.name : '道具';
}

// #wb=calc:x^2 → { engine: 'wb-calc', f: 'x^2' }。読めなければ null
export function fromWbArg(arg) {
  const s = String(arg || '');
  const i = s.indexOf(':');
  if (i < 0) return null;
  const mode = s.slice(0, i), body = s.slice(i + 1);
  if (!body) return null;
  if (mode === 'calc') return { engine: 'wb-calc', f: body };
  if (mode === 'lin') return { engine: 'wb-lin', A: body.replace(/;/g, '\n') };
  if (mode === 'taylor' || mode === 'sum') {
    const [e, p, q] = body.split(';'), int = (s) => (s != null && /^\d+$/.test(s.trim()) ? +s : undefined);
    return mode === 'taylor' ? { engine: 'wb-series', kind: 'taylor', f: e, a: p == null ? undefined : p, n: int(q) } : { engine: 'wb-series', kind: 'sum', term: e, k0: int(p), n: int(q) };
  }
  if (mode === 'ode') {
    const [eqs, init] = body.split('@'), [f, g] = eqs.split(';');
    const spec = g != null && g.trim() ? { engine: 'wb-ode', kind: 'system', f, g } : { engine: 'wb-ode', kind: 'scalar', f };
    if (init != null) spec.init = init.split(';').filter(Boolean).map(s => s.split(',').map(Number));
    return spec;
  }
  if (mode === 'multi') return { engine: 'wb-multi', f: body };
  return null;
}
