// 数学知識体系の画面：概念・定理のページ、一覧、知識マップ（SVG）、演習の画面に重ねて出す短い説明
//   HTML の文字列を作る（DOM を使わない）。数式は $…$ のまま出し、表示の側で KaTeX にする。
//   docs/design/KNOWLEDGE_BASE_DESIGN.md §3。

import { AREAS, AREA_NAME, RELATIONS, THEOREM_KINDS, STATEMENT_CLASSES, relationsOf, prerequisitesOf, dependencyEdges, layers, learningOrder, checkedExamples } from './kb.js';

export const FILE_VERSION = '0.34.0';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const hrefOf = (r) => (r.type === 'theorem' ? `#theorem=${encodeURIComponent(r.id)}` : `#concept=${encodeURIComponent(r.id)}`);
export const kindLabel = (r) => (r.type === 'theorem' ? THEOREM_KINDS[r.kind] || '定理' : '概念');
// 文：$…$ はそのまま、**強調**、{{c:ID}}・{{t:ID}} はリンク
export function kbText(s, K) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\{\{([ct]):([a-z0-9.\-]+)\}\}/g, (_, k, id) => {
    const r = K.resolve(id);
    return r ? `<a class="kb-ref" href="${hrefOf(r)}">${esc(r.name)}</a>` : esc(id);
  });
}
export function chip(r, cls = '') { return `<a class="chip kb-chip ${r.type}${cls ? ' ' + cls : ''}" href="${hrefOf(r)}" data-kb="${esc(r.id)}"><span class="kb-k">${kindLabel(r)}</span>${esc(r.name)}</a>`; }
function reviewBadge(r) {
  const rv = r.review || {}, pv = r.provenance || {};
  return rv.status === 'reviewed'
    ? `<span class="kb-badge ok">${esc(rv.reviewer)} が ${esc(rv.reviewed)} に確認</span>`
    : `<span class="kb-badge draft">${pv.author === 'ai' ? 'AI が作成した下書き' : '下書き'}・人による確認はまだ</span>`;
}
function sourcesHTML(r) {
  const ss = r.sources || [];
  const pv = r.provenance || {};
  return `<h2>出典・作成者・確認状態</h2><dl class="kb-dl">
    <dt>出典</dt><dd>${ss.length ? `<ul class="kb-src">${ss.map(s => `<li>${esc(s.author ? s.author + '『' + s.title + '』' : s.title)}${s.publisher ? `（${esc(s.publisher)}）` : ''}${s.locator ? `・${esc(s.locator)}` : ''}${s.checked ? '' : ' <span class="muted small">（記述との照合はまだ）</span>'}</li>`).join('')}</ul>` : '<span class="muted">なし</span>'}</dd>
    <dt>作成者</dt><dd>${pv.author === 'ai' ? 'AI' : '人'}（${esc(pv.created || '')}）${pv.method ? `<br><span class="muted small">${esc(pv.method)}</span>` : ''}</dd>
    <dt>確認状態</dt><dd>${reviewBadge(r)}</dd>
    <dt>自動での確かめ</dt><dd>${verificationText(r)}</dd>
  </dl>`;
}
export function verificationText(r) {
  const { checked, total } = checkedExamples(r);
  const cls = STATEMENT_CLASSES[(r.verification || {}).statement] || '';
  return `${esc(cls)}${total ? `<br><span class="small">具体例・反例 ${total} 件のうち ${checked} 件を検算で確かめた（印 <span class="kb-ck" aria-label="検算で確かめた">✓検算</span>）</span>` : ''}`;
}
function exampleList(items, K, title, cls = '') {
  if (!items || !items.length) return '';
  return `<h2>${title}</h2><ul class="kb-ex ${cls}">${items.map(x => `<li>${kbText(x.text, K)}${x.check ? ' <span class="kb-ck" title="検算で確かめた">✓検算</span>' : ''}</li>`).join('')}</ul>`;
}
function problemsHTML(r, ctx, title = '関連問題') {
  const ps = r.problems || [];
  const rich = (ctx.richUsage && ctx.richUsage.get(r.id)) || [];
  if (!ps.length && !rich.length) return '';
  const row = (p) => { const th = ctx.problemTitle ? ctx.problemTitle(p) : null; return `<a class="kb-prow" href="#ids=${esc(p)}"><span class="kb-pid">${esc(p)}</span><span>${esc(th || '')}</span><span class="muted small">解く ›</span></a>`; };
  return `${ps.length ? `<h2>${title}</h2><div class="kb-plist">${ps.map(row).join('')}</div>` : ''}`
    + (rich.length ? `<h2>この${r.type === 'theorem' ? '定理' : '概念'}を使う詳しい解説</h2><div class="kb-plist">${rich.map(row).join('')}</div>` : '');
}
function techHTML(r, ctx) {
  const ts = (r.techniques || []).map(t => ({ id: t, name: ctx.techName ? ctx.techName(t) : t })).filter(t => t.name);
  return ts.length ? `<h2>関連する解法カード</h2><p class="chips">${ts.map(t => `<a class="chip tech" href="#tech=${esc(t.id)}">${esc(t.name)}</a>`).join('')}</p>` : '';
}
function relationsHTML(K, r) {
  const rows = relationsOf(K, r.id);
  if (!rows.length) return '';
  return `<h2>関係</h2><dl class="kb-dl rel">${rows.map(x => `<dt>${esc(x.label)}</dt><dd class="chips">${x.ids.map(id => chip(K.byId.get(id))).join('')}</dd>`).join('')}</dl>`;
}
// 前提：直接の前提と、さかのぼった全体（学ぶ順）
function prereqHTML(K, r) {
  const all = prerequisitesOf(K, r.id);
  if (!all.length) return `<h2>前提知識</h2><p class="muted small">データの上では、前提とする概念・定理はありません。</p>`;
  const direct = new Set(r.type === 'concept' ? (r.relations || []).filter(x => RELATIONS[x.type]?.dep).map(x => x.to) : (r.uses || []));
  return `<h2>前提知識</h2><p class="small muted">学ぶ順（前提が先）。太字は直接の前提。</p><ol class="kb-pre">${all.map(id => { const x = K.byId.get(id); return `<li class="${direct.has(id) ? 'direct' : ''}"><a href="${hrefOf(x)}">${esc(x.name)}</a> <span class="muted small">${kindLabel(x)}・${esc(AREA_NAME[x.area])}</span></li>`; }).join('')}</ol><p><a class="small" href="#kmap=${encodeURIComponent(r.id)}">知識マップで見る ›</a></p>`;
}
function head(r) {
  return `<a class="back" href="#kb">‹ 概念・定理の一覧</a>
    <div class="kicker">${esc(AREA_NAME[r.area])}・${esc(r.category || '')}・${kindLabel(r)}</div>
    <h1>${esc(r.name)}</h1>
    ${r.aliases && r.aliases.length ? `<p class="muted small">別名：${r.aliases.map(esc).join('、')}</p>` : ''}
    <p>${reviewBadge(r)}</p>`;
}

export function conceptPageHTML(K, id, ctx = {}) {
  const r = K.byId.get(id);
  return `<div class="fade-in kb-page" data-kb-page="${esc(r.id)}">${head(r)}
    <section class="kb-def" aria-label="定義"><p class="kb-def-t">定義</p><p>${kbText(r.definition, K)}</p></section>
    ${r.intuition ? `<h2>直観的な説明</h2><p>${kbText(r.intuition, K)}</p>` : ''}
    ${r.explanation ? `<h2>数学的な説明</h2><p>${kbText(r.explanation, K)}</p>` : ''}
    ${exampleList(r.examples, K, '具体例')}
    ${exampleList(r.nonExamples, K, '反例・当てはまらない例', 'non')}
    ${prereqHTML(K, r)}
    ${relationsHTML(K, r)}
    ${problemsHTML(r, ctx)}
    ${techHTML(r, ctx)}
    ${sourcesHTML(r)}
  </div>`;
}

export function theoremPageHTML(K, id, ctx = {}) {
  const r = K.byId.get(id);
  const hyp = (r.hypotheses || []);
  const fails = (r.failures || []).filter(f => f.violates), mis = (r.failures || []).filter(f => f.kind === 'misconception');
  return `<div class="fade-in kb-page" data-kb-page="${esc(r.id)}">${head(r)}
    <section class="kb-thm" aria-label="命題"><p class="kb-def-t">${esc(kindLabel(r))}</p><p>${kbText(r.statement, K)}</p></section>
    <h2>仮定（適用条件）</h2>
    <ol class="kb-hyp">${hyp.map(h => `<li id="kb-${esc(h.id)}"><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text, K)}</span></li>`).join('')}</ol>
    <h2>結論</h2>
    <p class="kb-concl">${kbText(r.conclusion, K)}</p>
    ${r.proofIdea ? `<h2>証明の要点</h2><p>${kbText(r.proofIdea, K)}</p>` : ''}
    ${r.proof && r.proof.steps && r.proof.steps.length ? `<details class="kb-proof"><summary>証明</summary><ol>${r.proof.steps.map(s => `<li><p>${kbText(s.text, K)}</p>${s.uses && s.uses.length ? `<p class="small muted">使うもの：${s.uses.map(u => { const x = K.byId.get(u); return x ? `<a href="${hrefOf(x)}">${esc(x.name)}</a>` : esc(u); }).join('、')}</p>` : ''}</li>`).join('')}</ol><p class="rx-qed" aria-label="証明終わり">□</p></details>` : ''}
    ${r.uses && r.uses.length ? `<h2>使う定義・補題</h2><p class="chips">${r.uses.map(u => chip(K.byId.get(u))).join('')}</p>` : ''}
    ${exampleList(r.examples, K, '具体例')}
    ${fails.length ? `<h2>適用できない例（仮定が破れると）</h2><ul class="kb-ex non">${fails.map(f => `<li><span class="kb-viol">破れている仮定：${f.violates.map(v => `<button type="button" class="kb-hlink" data-jump="kb-${esc(v)}">${esc(v)}</button>`).join('・')}</span>${kbText(f.text, K)}${f.check ? ' <span class="kb-ck" title="検算で確かめた">✓検算</span>' : ''}</li>`).join('')}</ul>` : ''}
    ${mis.length ? `<h2>誤解しやすい点</h2><ul class="kb-ex mis">${mis.map(f => `<li>${kbText(f.text, K)}${f.check ? ' <span class="kb-ck" title="検算で確かめた">✓検算</span>' : ''}</li>`).join('')}</ul>` : ''}
    ${prereqHTML(K, r)}
    ${relationsHTML(K, r)}
    ${problemsHTML(r, ctx)}
    ${techHTML(r, ctx)}
    ${sourcesHTML(r)}
  </div>`;
}

export function kbIndexHTML(K, ctx = {}) {
  const q = (ctx.query || '').trim().toLowerCase();
  const hit = (r) => !q || [r.name, ...(r.aliases || []), r.category, r.id].some(s => String(s || '').toLowerCase().includes(q));
  const nDraft = K.all.filter(r => (r.review || {}).status !== 'reviewed').length;
  return `<div class="fade-in kb-page kb-index">
    <div class="kicker">数学の知識体系</div>
    <h1>概念・定理</h1>
    <p class="lead">定義・定理と、その前提・関係・関連問題。${K.concepts.length} の概念と ${K.theorems.length} の定理（試作。${nDraft === K.all.length ? 'すべて AI が作成した下書きで、人による確認はまだ' : `${nDraft} 件が未確認`}）。</p>
    <form id="kbform" class="kb-search" role="search"><label for="kbq" class="sr-only">名前で絞り込む</label><input id="kbq" type="search" placeholder="名前で絞り込む（例：固有値、極限）" value="${esc(ctx.query || '')}"><button class="btn" type="submit">絞り込む</button></form>
    <p><a class="btn small" href="#kmap">知識マップ（依存関係の図）</a></p>
    ${AREAS.map(a => {
      const cs = K.concepts.filter(r => r.area === a.key && hit(r)), ts = K.theorems.filter(r => r.area === a.key && hit(r));
      if (!cs.length && !ts.length) return '';
      const order = learningOrder(K, [...cs, ...ts].map(r => r.id));
      const row = (id) => { const r = K.byId.get(id); return `<a class="kb-row ${r.type}" href="${hrefOf(r)}"><span class="kb-k">${kindLabel(r)}</span><span class="nm">${esc(r.name)}</span><span class="muted small">${esc(r.category || '')}</span></a>`; };
      return `<section class="kb-area" data-area="${a.key}"><h2>${esc(a.name)} <a class="small" href="#kmap=area:${a.key}">マップ ›</a></h2><div class="kb-rows">${order.map(row).join('')}</div></section>`;
    }).join('') || '<p class="muted">当てはまる概念・定理はありません。</p>'}
  </div>`;
}

// 演習の画面に重ねて出す短い説明（画面は移らない）
export function kbSummaryHTML(K, id) {
  const r = K.resolve(id);
  if (!r) return '';
  const pre = r.type === 'concept' ? (r.relations || []).filter(x => RELATIONS[x.type]?.dep).map(x => K.byId.get(x.to)).filter(Boolean) : (r.uses || []).map(u => K.byId.get(u)).filter(Boolean);
  const body = r.type === 'concept'
    ? `<p class="kb-def-t">定義</p><p>${kbText(r.definition, K)}</p>${r.intuition ? `<p class="small">${kbText(r.intuition, K)}</p>` : ''}`
    : `<p class="kb-def-t">仮定</p><ol class="kb-hyp">${(r.hypotheses || []).map(h => `<li><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text, K)}</span></li>`).join('')}</ol><p class="kb-def-t">結論</p><p>${kbText(r.conclusion, K)}</p>`;
  return `<div class="kb-sum" data-kb="${esc(r.id)}"><p class="kicker">${esc(AREA_NAME[r.area])}・${kindLabel(r)}</p><h2 id="kbsheet-t">${esc(r.name)}</h2>${reviewBadge(r)}${body}
    ${pre.length ? `<p class="kb-def-t">前提</p><p class="chips">${pre.map(x => `<button type="button" class="chip kb-chip ${x.type}" data-kb="${esc(x.id)}"><span class="kb-k">${kindLabel(x)}</span>${esc(x.name)}</button>`).join('')}</p>` : ''}
    <p><a class="btn small" href="${hrefOf(r)}" target="_blank" rel="noopener">全体のページを新しいタブで開く</a></p></div>`;
}

// ---------------------------------------------------------------- 知識マップ
// 表示する ID：all・area:xx・概念／定理の ID（その前提の全体と、直接の発展）
export function mapIds(K, arg = '') {
  if (!arg) return { ids: K.all.map(r => r.id), focus: null, title: 'すべて' };
  if (arg.startsWith('area:')) { const a = arg.slice(5); return { ids: K.all.filter(r => r.area === a).map(r => r.id), focus: null, title: AREA_NAME[a] || a }; }
  const r = K.resolve(arg);
  if (!r) return { ids: [], focus: null, title: '' };
  const after = dependencyEdges(K).filter(e => e.to === r.id).map(e => e.from);
  return { ids: [...new Set([...prerequisitesOf(K, r.id), r.id, ...after])], focus: r.id, title: r.name };
}
// 名前を2行に折り返す（全角を 1、半角を 0.55 と数える）
function wrapName(s, w = 11) {
  const plain = String(s).replace(/\$([^$]*)\$/g, '$1').replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, '');
  const lines = []; let cur = '', n = 0;
  for (const ch of plain) {
    const cw = /[\x00-\x7f]/.test(ch) ? 0.55 : 1;
    if (n + cw > w && cur) { lines.push(cur); cur = ''; n = 0; if (lines.length === 2) break; }
    cur += ch; n += cw;
  }
  if (lines.length < 2 && cur) lines.push(cur);
  else if (cur && lines.length === 2) lines[1] = lines[1].slice(0, -1) + '…';
  return lines;
}
export const MAP_EDGE_STYLES = {
  requires: { label: '前提とする（矢印は前提 → 発展の向き）', dash: '', cls: 'req' },
  extends: { label: '発展させた', dash: '7 4', cls: 'ext' },
  'special-case-of': { label: '特殊な場合（一般 → 特殊）', dash: '2 4', cls: 'spc' },
  uses: { label: '定理が使う定義・補題', dash: '', cls: 'use' },
  equivalent: { label: '同値', dash: '', cls: 'eqv' },
};
export function knowledgeMapSVG(K, ids, { focus = null } = {}) {
  const set = new Set(ids);
  const L = layers(K, ids);
  const nLayers = Math.max(0, ...[...L.values()]) + 1;
  const rows = Array.from({ length: nLayers }, () => []);
  // 初めの並び：分野の順・ID の順
  const areaIdx = Object.fromEntries(AREAS.map((a, i) => [a.key, i]));
  for (const id of [...set].sort((a, b) => areaIdx[K.byId.get(a).area] - areaIdx[K.byId.get(b).area] || a.localeCompare(b))) rows[L.get(id)].push(id);
  const edges = dependencyEdges(K).filter(e => set.has(e.from) && set.has(e.to));
  const eq = [];
  for (const r of K.concepts) for (const x of r.relations || []) if (x.type === 'equivalent' && set.has(r.id) && set.has(x.to)) eq.push({ from: r.id, to: x.to, type: 'equivalent' });
  // 層の中の並べ替え（重心法、上下に4回）
  const pos = new Map();
  const place = () => rows.forEach(row => row.forEach((id, i) => pos.set(id, i - (row.length - 1) / 2)));
  place();
  const nb = (id, dir) => edges.filter(e => (dir === 'up' ? e.from === id : e.to === id)).map(e => (dir === 'up' ? e.to : e.from));
  for (let it = 0; it < 4; it++) {
    for (const [k, row] of rows.entries()) { if (k === 0) continue; const bc = (id) => { const ns = nb(id, 'up'); return ns.length ? ns.reduce((s, x) => s + pos.get(x), 0) / ns.length : pos.get(id); }; row.sort((a, b) => bc(a) - bc(b)); place(); }
    for (let k = rows.length - 2; k >= 0; k--) { const row = rows[k]; const bc = (id) => { const ns = nb(id, 'down'); return ns.length ? ns.reduce((s, x) => s + pos.get(x), 0) / ns.length : pos.get(id); }; row.sort((a, b) => bc(a) - bc(b)); place(); }
  }
  const NW = 156, NH = 44, GX = 18, GY = 58, PAD = 16;
  const maxRow = Math.max(1, ...rows.map(r => r.length));
  const W = PAD * 2 + maxRow * NW + (maxRow - 1) * GX, H = PAD * 2 + nLayers * NH + (nLayers - 1) * GY + 8;
  const xy = new Map();
  rows.forEach((row, k) => { const rw = row.length * NW + (row.length - 1) * GX; const x0 = (W - rw) / 2; row.forEach((id, i) => xy.set(id, { x: x0 + i * (NW + GX), y: PAD + k * (NH + GY) })); });
  const r2 = (v) => Math.round(v * 10) / 10;
  let body = '';
  for (const e of edges) {
    // 前提（e.to）→ 依存する側（e.from）。前提が上
    const a = xy.get(e.to), b = xy.get(e.from), st = MAP_EDGE_STYLES[e.type] || MAP_EDGE_STYLES.requires;
    const x1 = a.x + NW / 2, y1 = a.y + NH, x2 = b.x + NW / 2, y2 = b.y - 2;
    const my = (y1 + y2) / 2;
    const hi = focus && (e.from === focus || e.to === focus) ? ' hi' : '';
    body += `<path class="kbm-e ${st.cls}${hi}" d="M${r2(x1)} ${r2(y1)}C${r2(x1)} ${r2(my)} ${r2(x2)} ${r2(my)} ${r2(x2)} ${r2(y2)}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''} marker-end="url(#kbm-a)"><title>${esc(K.byId.get(e.from).name)} は ${esc(K.byId.get(e.to).name)} を${e.type === 'uses' ? '使う' : e.type === 'extends' ? '発展させた' : e.type === 'special-case-of' ? '特殊な場合とする' : '前提とする'}</title></path>`;
  }
  for (const e of eq) {
    const a = xy.get(e.from), b = xy.get(e.to);
    body += `<path class="kbm-e eqv" d="M${r2(a.x + NW / 2)} ${r2(a.y + NH / 2)}L${r2(b.x + NW / 2)} ${r2(b.y + NH / 2)}"/>`;
  }
  for (const [id, p] of xy) {
    const r = K.byId.get(id), lines = wrapName(r.name);
    const cls = `kbm-n ${r.type}${id === focus ? ' focus' : ''}`;
    body += `<a href="${hrefOf(r)}" class="${cls}" data-id="${esc(id)}"><title>${esc(kindLabel(r))}：${esc(r.name)}（${esc(AREA_NAME[r.area])}）</title>`
      + `<rect x="${r2(p.x)}" y="${r2(p.y)}" width="${NW}" height="${NH}" rx="${r.type === 'concept' ? 10 : 2}"/>`
      + (r.type === 'theorem' ? `<rect class="inner" x="${r2(p.x + 3)}" y="${r2(p.y + 3)}" width="${NW - 6}" height="${NH - 6}" rx="1"/>` : '')
      + lines.map((ln, i) => `<text x="${r2(p.x + NW / 2)}" y="${r2(p.y + NH / 2 + (i - (lines.length - 1) / 2) * 15 + 4)}" text-anchor="middle">${esc(ln)}</text>`).join('')
      + `<text class="kbm-area" x="${r2(p.x + 6)}" y="${r2(p.y + 10)}">${esc(r.area)}</text></a>`;
  }
  const svg = `<svg class="kbm" viewBox="0 0 ${r2(W)} ${r2(H)}" width="${r2(W)}" height="${r2(H)}" role="group" aria-label="知識マップ：${set.size} 個の概念・定理と ${edges.length} 本の依存関係" xmlns="http://www.w3.org/2000/svg">`
    + `<defs><marker id="kbm-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="kbm-ah"/></marker></defs>${body}</svg>`;
  return { svg, layers: rows, edges, equivalents: eq, positions: xy, width: W, height: H };
}
export function mapLegendHTML() {
  const sw = (st) => `<svg class="kbm-sw" viewBox="0 0 40 12" aria-hidden="true"><path class="kbm-e ${st.cls}" d="M2 6L34 6"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}/><path d="M32 2L38 6L32 10" class="kbm-e ${st.cls}" fill="none"/></svg>`;
  return `<ul class="kbm-legend"><li><svg class="kbm-sw" viewBox="0 0 40 16" aria-hidden="true"><rect x="2" y="2" width="36" height="12" rx="5" class="kbm-swn concept"/></svg>概念（角の丸い枠）</li><li><svg class="kbm-sw" viewBox="0 0 40 16" aria-hidden="true"><rect x="2" y="2" width="36" height="12" rx="1" class="kbm-swn theorem"/><rect x="4" y="4" width="32" height="8" rx="1" class="kbm-swn theorem"/></svg>定理（二重の枠）</li>${['requires', 'extends', 'special-case-of', 'uses'].map(k => `<li>${sw(MAP_EDGE_STYLES[k])}${esc(MAP_EDGE_STYLES[k].label)}</li>`).join('')}</ul>`;
}
