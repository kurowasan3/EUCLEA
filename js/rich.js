// リッチ解説（euclea.rich/1）：データの検査・HTML の組み立て・画面での動き（数式・目次・参照・操作できる教材）
//   docs/design/RICH_EXPLANATIONS_DESIGN.md §2・§3・§5・§6。
//   ・既存の解説（problems の solutions）には手を付けない。リッチ解説は「詳しい解説」として足すだけ。
//   ・AI が作った文書は draft のまま。人の確認済み（reviewed）にするには reviewer と日付が要る。AI の名前は reviewer にできない。
//   validateRich(doc) → { ok, errors, warnings }
//   renderRich(doc, opts) → HTML（DOM を使わない。node のテストでも同じものを作れる）
//   mountRich(root, doc, ctx) → 数式・目次・参照・教材の動き（ブラウザ）

import { parse, freeVars, toPlain } from './parser.js';
import { texOf, simplify, diff, fnOf, analyzeFunction, definiteIntegral, resolveNumber } from './cas.js';
import { Q } from './rational.js';
import { parseMatrix, eigen, det } from './linalg.js';
import { renderPlot, swatch, exprOf, exactEval, fmtNum, niceTeX, PLOT_KINDS } from './plot.js';

export const FILE_VERSION = '0.34.0';
export const SCHEMA = 'euclea.rich/1';

// 標準の構造（§3）。short：短い解説でも出すか
export const SECTIONS = [
  { key: 'overview', label: '問題の概要', short: true },
  { key: 'prereq', label: '必要な知識', short: true },
  { key: 'setup', label: '状況の整理', short: false },
  { key: 'strategy', label: '解法の方針', short: true },
  { key: 'solution', label: '詳しい解答', short: true },
  { key: 'visual', label: '図・グラフで理解する', short: true },
  { key: 'why', label: 'なぜそう考えるのか', short: false },
  { key: 'verify', label: '検算', short: false },
  { key: 'pitfall', label: 'つまずき注意', short: true },
  { key: 'generalize', label: '一般化・発展', short: false },
];
const SECTION_OF = Object.fromEntries(SECTIONS.map((s, i) => [s.key, { ...s, i }]));

// ブロックの種類と必須の項目
export const BLOCK_TYPES = {
  paragraph: ['text'], heading: ['text'], math: ['tex'], equation: ['tex', 'label'], derivation: ['steps'],
  figure: ['figure', 'alt'], graph: ['plot', 'alt'], table: ['rows'], list: ['items'], callout: ['text'],
  theorem: ['text'], proof: [], example: ['text'], summary: ['items'], interactive: ['widget', 'alt'],
};
export const CALLOUT_KINDS = { note: '補足', why: 'なぜ？', warning: '注意', check: '確かめ' };
export const THEOREM_KINDS = { definition: '定義', theorem: '定理', lemma: '補題', proposition: '命題', formula: '公式' };
export const WIDGETS = ['param-function', 'tangent', 'integral', 'sequence', 'matrix-map'];
const FIGURE_KINDS = ['vectors', 'linear-map', 'contour'];
const PROBLEM_ID = /^[A-Z]{1,3}-\d{2}-\d{3}$/;
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------- 検査
// 文の中の参照：{{eq:ラベル}}・{{thm:参照名}}・{{ck:検算ID}}・{{fig:ブロックID}}
const REF = /\{\{(eq|thm|ck|fig|c|t):([A-Za-z0-9_.\-]+)\}\}/g;   // c・t：数学知識体系（data/kb.json）の概念・定理
function textsOf(b) {
  const out = [];
  const add = (s) => { if (typeof s === 'string') out.push(s); };
  add(b.text); add(b.caption); add(b.title); add(b.name);
  for (const it of b.items || []) add(it);
  for (const s of b.steps || []) { add(s.why); add(s.text); }
  for (const r of b.rows || []) for (const c of r) add(c);
  for (const h of b.head || []) add(h);
  return out;
}
// $ の数を数えて、閉じていない数式を見つける（\$ は数えない）
function unbalancedDollar(s) { const n = (s.replace(/\\\$/g, '').match(/\$/g) || []).length; return n % 2 === 1; }

// opts.kb：数学知識体系の索引（js/kb.js の indexKB）。あれば概念・定理の ID を確かめる（旧 ID も解決できればよい）
export function validateRich(doc, opts = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (!doc || typeof doc !== 'object') return { ok: false, errors: ['文書がありません'], warnings };
  if (typeof doc.schema !== 'string' || !doc.schema.startsWith('euclea.rich/')) E('schema が euclea.rich/… ではありません');
  else if (doc.schema !== SCHEMA) E(`この版（${SCHEMA}）では読めない形式です：${doc.schema}`);
  if (!PROBLEM_ID.test(doc.problem || '')) E(`problem（問題ID）が正しくありません：${doc.problem}`);
  if (!Number.isInteger(doc.version) || doc.version < 1) E('version（文書の改訂番号）は 1 以上の整数');
  if (!doc.title) W('title がありません');
  // 確認の状態
  const rv = doc.review || {};
  if (!['draft', 'reviewed'].includes(rv.status)) E('review.status は draft か reviewed');
  if (!['ai', 'human'].includes(rv.author)) E('review.author は ai か human');
  if (rv.status === 'reviewed') {
    if (!rv.reviewer || typeof rv.reviewer !== 'string') E('reviewed には review.reviewer（確認した人）が要ります');
    else if (AI_NAMES.test(rv.reviewer)) E(`review.reviewer に AI を書けません：${rv.reviewer}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rv.reviewed || '')) E('reviewed には review.reviewed（確認した日 YYYY-MM-DD）が要ります');
  } else if (rv.reviewer || rv.reviewed) E('draft なのに reviewer・reviewed が書いてあります');
  validateObjects(doc.objects || {}, E);
  // checks（中身の計算はテストで。ここでは形だけ）
  const checkIds = new Set();
  for (const c of doc.checks || []) {
    if (!c.id) { E('checks に id のないものがあります'); continue; }
    if (checkIds.has(c.id)) E(`checks の id が重複：${c.id}`);
    checkIds.add(c.id);
    if (!c.type) E(`checks.${c.id} に type がありません`);
    if (!c.claim) W(`checks.${c.id} に claim（何を確かめるか）がありません`);
  }
  const bl = validateBlocks(doc, opts, { checkIds });
  errors.push(...bl.errors); warnings.push(...bl.warnings);
  return { ok: errors.length === 0, errors, warnings };
}

// objects（関数・行列などの名前つきの対象）の検査。リッチ解説と講義で共通
export function validateObjects(objects, E) {
  for (const [k, o] of Object.entries(objects)) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(k)) E(`objects の名前「${k}」は英字で始めます`);
    try {
      if (o.type === 'matrix') parseMatrix(o.value);
      else if (o.type === 'vector') String(o.value).split(/[\s,]+/).filter(Boolean).forEach(x => { const r = resolveNumber(x); if (!r || r.error) throw new Error(x); });
      else if (['function', 'function2', 'sequence'].includes(o.type)) {
        const ast = parse(String(o.expr ?? o.term));
        const allowed = o.type === 'function2' ? ['x', 'y'] : [o.var || (o.type === 'sequence' ? 'n' : 'x')];
        const extra = [...freeVars(ast)].filter(v => !allowed.includes(v) && !(o.params || []).includes(v));
        if (extra.length) E(`objects.${k} に決まっていない文字があります：${extra.join('・')}`);
      } else E(`objects.${k} の type「${o.type}」は使えません`);
    } catch (e) { E(`objects.${k} を読めません：${e.message}`); }
  }
}

// ブロックの検査（リッチ解説と講義で共通。講義は js/lecture.js から種類・見出しの段・問題の ID の決まりを変えて呼ぶ）
//   spec.types：ブロックの種類 → 必須の項目（既定はリッチ解説の BLOCK_TYPES）
//   spec.sections：段（section）を検査するか（リッチ解説だけ）
//   spec.headingLevels：見出しの level（リッチ解説は問題の画面の中なので 3・4）
//   spec.problemId(id)：問題 ID として正しいか（既定は ID の形だけ）
//   spec.extra(b, at, E, W)：種類ごとの追加の検査
//   spec.checkIds：検算の ID（{{ck:}} の参照先）
export function validateBlocks(doc, opts = {}, spec = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  const types = spec.types || BLOCK_TYPES, useSections = spec.sections !== false, levels = spec.headingLevels || [3, 4];
  const isProblem = spec.problemId || ((p) => PROBLEM_ID.test(p));
  const checkIds = spec.checkIds || new Set();
  const objects = doc.objects || {};
  // blocks
  const ids = new Set(), labels = new Set(), thms = new Set();
  let lastSec = -1;
  if (!Array.isArray(doc.blocks) || !doc.blocks.length) E('blocks がありません');
  for (const [i, b] of (doc.blocks || []).entries()) {
    const at = `blocks[${i}]${b && b.id ? `（${b.id}）` : ''}`;
    if (!b || typeof b !== 'object') { E(`${at} がオブジェクトではありません`); continue; }
    if (!b.id || !/^[A-Za-z0-9_\-]+$/.test(b.id)) E(`${at} の id がないか、使えない文字があります`);
    else if (ids.has(b.id)) E(`${at} の id が重複しています`);
    ids.add(b.id);
    const need = types[b.type];
    if (!need) { E(`${at} の type「${b.type}」は使えません`); continue; }
    for (const k of need) if (b[k] == null || (Array.isArray(b[k]) && !b[k].length)) E(`${at}（${b.type}）に ${k} がありません`);
    if (useSections) {
      const sec = SECTION_OF[b.section];
      if (!sec) E(`${at} の section「${b.section}」は使えません`);
      else { if (sec.i < lastSec) E(`${at}：段（section）の順が戻っています（${b.section}）`); lastSec = Math.max(lastSec, sec.i); }
    }
    for (const k of ['concepts', 'problems', 'uses']) if (b[k] != null && !Array.isArray(b[k])) E(`${at} の ${k} は配列`);
    for (const p of b.problems || []) if (!isProblem(p)) E(`${at} の problems に問題IDでないもの：${p}`);
    if (b.type === 'equation') { if (labels.has(b.label)) E(`${at} の式ラベルが重複：${b.label}`); labels.add(b.label); }
    if (b.type === 'theorem') { if (b.kind && !THEOREM_KINDS[b.kind]) E(`${at} の kind「${b.kind}」は使えません`); if (b.ref) thms.add(b.ref); }
    if (b.type === 'callout' && b.kind && !CALLOUT_KINDS[b.kind]) E(`${at} の kind「${b.kind}」は使えません`);
    if (b.type === 'heading' && b.level != null && !levels.includes(b.level)) E(`${at} の level は ${levels.join(' か ')}`);
    if (b.type === 'derivation') for (const [j, s] of (b.steps || []).entries()) if (!s.tex) E(`${at} の steps[${j}] に tex がありません`);
    if (b.type === 'proof' && !b.text && !(b.steps || []).length) E(`${at}（proof）に text か steps が要ります`);
    if (b.type === 'table') { const w = (b.head || b.rows[0] || []).length; for (const r of b.rows || []) if (!Array.isArray(r) || r.length !== w) E(`${at} の表の列の数がそろっていません`); }
    if ((b.type === 'graph' || b.type === 'figure') && b.alt && String(b.alt).length < 15) W(`${at} の代替テキストが短すぎます`);
    if (b.type === 'graph' && !['function', 'sequence'].includes(b.plot && b.plot.kind)) E(`${at}（graph）の plot.kind は function か sequence`);
    if (b.type === 'figure' && !FIGURE_KINDS.includes(b.figure && b.figure.kind)) E(`${at}（figure）の figure.kind は ${FIGURE_KINDS.join('・')}`);
    if (b.type === 'graph' || b.type === 'figure') {
      try { const r = renderPlot({ ...(b.plot || b.figure), alt: b.alt }, objects, { uid: 'v' }); if (!r.svg) E(`${at} の図を作れません`); }
      catch (e) { E(`${at} の図を作れません：${e.message}`); }
    }
    if (b.type === 'interactive') {
      if (!WIDGETS.includes(b.widget)) E(`${at} の widget「${b.widget}」は使えません（${WIDGETS.join('・')}）`);
      else { try { widgetState(b, objects); } catch (e) { E(`${at} の教材の設定が読めません：${e.message}`); } }
    }
    for (const s of textsOf(b)) if (unbalancedDollar(s)) E(`${at} の文に閉じていない $ があります`);
    for (const t of [b.tex, ...(b.steps || []).map(s => s.tex)]) if (typeof t === 'string' && /\$/.test(t)) E(`${at} の tex に $ を書かないでください（数式の中です）`);
    if (spec.extra) spec.extra(b, at, E, W);
  }
  // 参照の解決
  for (const b of doc.blocks || []) for (const s of textsOf(b)) for (const m of s.matchAll(REF)) {
    const [, kind, key] = m;
    if (kind === 'eq' && !labels.has(key)) E(`${b.id} の {{eq:${key}}} に当たる式がありません`);
    if (kind === 'thm' && !thms.has(key)) E(`${b.id} の {{thm:${key}}} に当たる定理・定義がありません`);
    if (kind === 'ck' && !checkIds.has(key)) E(`${b.id} の {{ck:${key}}} に当たる検算がありません`);
    if (kind === 'fig' && !ids.has(key)) E(`${b.id} の {{fig:${key}}} に当たるブロックがありません`);
    if ((kind === 'c' || kind === 't') && opts.kb) { const r = opts.kb.resolve(key); if (!r) E(`${b.id} の {{${kind}:${key}}} に当たる${kind === 'c' ? '概念' : '定理'}がありません`); else if ((kind === 'c') !== (r.type === 'concept')) E(`${b.id} の {{${kind}:${key}}} は${r.type === 'concept' ? '概念' : '定理'}です`); }
  }
  if (opts.kb) {
    for (const b of doc.blocks || []) {
      for (const c of b.concepts || []) if (!opts.kb.resolve(c)) E(`${b.id} の concepts「${c}」が知識体系にありません`);
      if (b.kb != null && !opts.kb.resolve(b.kb)) E(`${b.id} の kb「${b.kb}」が知識体系にありません`);
    }
    for (const c of doc.concepts || []) if (!opts.kb.resolve(c)) E(`concepts「${c}」が知識体系にありません`);
  }
  for (const b of doc.blocks || []) if (b.kb != null && b.type !== 'theorem') E(`${b.id}：kb は定理ブロック（theorem）だけに書けます`);
  for (const b of doc.blocks || []) for (const u of b.uses || []) if (!ids.has(u) && !checkIds.has(u) && !thms.has(u)) E(`${b.id} の uses「${u}」に当たるものがありません`);
  return { errors, warnings, ids, labels, thms };
}

// ---------------------------------------------------------------- HTML
// 検算の値（expect）を TeX に
export function expectTeX(c) {
  // 小数はそのまま、整数・分数は有理数の TeX（符号を前に）、それ以外は式の TeX
  const one = (x) => {
    const t = String(x).trim();
    if (/^-?\d+\.\d+$/.test(t)) return t;
    if (/^-?\d+(\/\d+)?$/.test(t)) return Q.parse(t).toTeX();
    try { return niceTeX(texOf(parse(t))); } catch { return esc(t); }
  };
  if (Array.isArray(c.expect)) return c.expect.map(one).join(',\\ ');
  return one(c.expect);
}
function inline(s, ctx) {
  let h = esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(REF, (_, kind, key) => {
    if (kind === 'eq') { const n = ctx.eqNum.get(key); return `<button type="button" class="rx-ref" data-jump="${ctx.pfx}-eq-${esc(key)}">(${n ?? '?'})</button>`; }
    if (kind === 'thm') { const t = ctx.thm.get(key); return `<button type="button" class="rx-ref" data-jump="${ctx.pfx}-thm-${esc(key)}">${esc(t ? t.label : key)}</button>`; }
    if (kind === 'fig') { const n = ctx.figNum.get(key); return `<button type="button" class="rx-ref" data-jump="${ctx.pfx}-${esc(key)}">図${n ?? '?'}</button>`; }
    if (kind === 'c' || kind === 't') {
      const r = ctx.kb && ctx.kb.resolve(key);
      return `<button type="button" class="rx-kbref" data-kb="${esc(key)}">${esc(r ? r.name : key)}</button>`;
    }
    const c = ctx.checks.get(key);
    return c ? `<span class="rx-ck" title="検算 ${esc(key)} で確かめる値">\\(${esc(expectTeX(c))}\\)</span>` : '?';
  });
  return h;
}
const dm = (tex) => `<div class="rx-dm">\\[${esc(tex)}\\]</div>`;

function figureHTML(b, doc, ctx, num) {
  const spec = { ...(b.plot || b.figure), alt: b.alt };
  let r;
  try { r = renderPlot(spec, doc.objects || {}, { uid: `${ctx.pfx}-${b.id}-p` }); }
  catch (e) { return `<div class="rx-err" role="note">図を作れませんでした：${esc(e.message)}</div>`; }
  const leg = r.legend.length ? `<ul class="rx-legend">${r.legend.map(l => `<li>${swatch(l.style)}<span>${l.tex ? `\\(${esc(l.tex)}\\)` : ''}${l.tex && l.text ? '　' : ''}${l.text ? `<span class="muted">${esc(l.text)}</span>` : ''}</span></li>`).join('')}</ul>` : '';
  return `<figure class="rx-fig" id="${ctx.pfx}-${esc(b.id)}" data-kind="${esc(spec.kind)}"><div class="rx-svg">${r.svg}</div>`
    + `<figcaption><b>図${num}</b>　${b.caption ? inline(b.caption, ctx) : ''}</figcaption>${leg}</figure>`;
}
function stepsHTML(steps, ctx) {
  return `<ol class="rx-deriv">${steps.map(s => `<li>${s.text ? `<p>${inline(s.text, ctx)}</p>` : ''}${s.tex ? dm(s.tex) : ''}${s.why ? `<p class="rx-why"><span class="rx-why-k">理由</span>${inline(s.why, ctx)}</p>` : ''}</li>`).join('')}</ol>`;
}
function relatedHTML(b) {
  const ps = b.problems || [];
  if (!ps.length) return '';
  return `<p class="rx-rel"><span class="muted small">関連する問題：</span>${ps.map(p => `<a class="rx-plink" href="#ids=${esc(p)}" target="_blank" rel="noopener">${esc(p)}</a>`).join(' ')}</p>`;
}

function blockHTML(b, doc, ctx) {
  const det = b.detail ? ' data-detail="1"' : '';
  const id = `${ctx.pfx}-${esc(b.id)}`;
  const concepts = (b.concepts || []).length ? ` data-concepts="${esc(b.concepts.join(' '))}"` : '';
  switch (b.type) {
    case 'paragraph': return `<p class="rx-p" id="${id}"${det}${concepts}>${inline(b.text, ctx)}</p>`;
    case 'heading': return `<h${(b.level || 3) + 2} class="rx-h" id="${id}"${det}>${inline(b.text, ctx)}</h${(b.level || 3) + 2}>`;
    case 'math': return `<div class="rx-math" id="${id}"${det}>${dm(b.tex)}</div>`;
    case 'equation': return `<div class="rx-eq" id="${ctx.pfx}-eq-${esc(b.label)}"${det}><div class="rx-eqb">${dm(b.tex)}</div><span class="rx-eqn">(${ctx.eqNum.get(b.label)})</span></div>`;
    case 'derivation': return `<div class="rx-derivw" id="${id}"${det}>${b.title ? `<p class="rx-dt">${inline(b.title, ctx)}</p>` : ''}${stepsHTML(b.steps, ctx)}</div>`;
    case 'graph': case 'figure': return `<div${det}>${figureHTML(b, doc, ctx, ctx.figNum.get(b.id))}</div>`;
    case 'table': return `<div class="rx-tablewrap" id="${id}"${det}><table class="rx-table">${b.caption ? `<caption>${inline(b.caption, ctx)}</caption>` : ''}${b.head ? `<thead><tr>${b.head.map(h => `<th scope="col">${inline(h, ctx)}</th>`).join('')}</tr></thead>` : ''}<tbody>${b.rows.map(r => `<tr>${r.map((c, j) => (j === 0 && b.rowHead ? `<th scope="row">${inline(c, ctx)}</th>` : `<td>${inline(c, ctx)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
    case 'list': { const t = b.ordered ? 'ol' : 'ul'; return `<${t} class="rx-list" id="${id}"${det}>${b.items.map(x => `<li>${inline(x, ctx)}</li>`).join('')}</${t}>`; }
    case 'callout': { const k = CALLOUT_KINDS[b.kind] ? b.kind : 'note'; return `<aside class="rx-call rx-c-${k}" id="${id}"${det}><p class="rx-call-t"><span class="rx-call-k">${CALLOUT_KINDS[k]}</span>${b.title ? esc(b.title) : ''}</p><p>${inline(b.text, ctx)}</p></aside>`; }
    case 'theorem': {
      const t = ctx.thm.get(b.ref) || { label: THEOREM_KINDS[b.kind || 'theorem'] };
      const kr = b.kb && ctx.kb ? ctx.kb.resolve(b.kb) : null;
      const kbl = kr ? `<p class="rx-rel"><button type="button" class="chip kb-chip ${kr.type}" data-kb="${esc(kr.id)}"><span class="kb-k">${kr.type === 'theorem' ? '定理' : '概念'}</span>${esc(kr.name)}：仮定・証明・例を見る</button></p>` : '';
      return `<div class="rx-thm rx-t-${esc(b.kind || 'theorem')}" id="${b.ref ? `${ctx.pfx}-thm-${esc(b.ref)}` : id}"${det}${concepts}><p class="rx-thm-t"><b>${esc(THEOREM_KINDS[b.kind || 'theorem'])}</b>${b.name ? `（${esc(b.name)}）` : ''}</p><p>${inline(b.text, ctx)}</p>${kbl}${relatedHTML(b)}</div>`;
    }
    case 'proof': return `<div class="rx-proof" id="${id}"${det}><p class="rx-proof-t">証明</p>${b.text ? `<p>${inline(b.text, ctx)}</p>` : ''}${b.steps ? stepsHTML(b.steps, ctx) : ''}<p class="rx-qed" aria-label="証明終わり">□</p></div>`;
    case 'example': return `<div class="rx-ex" id="${id}"${det}><p class="rx-ex-t">例${b.title ? `：${inline(b.title, ctx)}` : ''}</p><p>${inline(b.text, ctx)}</p></div>`;
    case 'summary': return `<div class="rx-sum" id="${id}"${det}><p class="rx-sum-t">まとめ</p><ul>${b.items.map(x => `<li>${inline(x, ctx)}</li>`).join('')}</ul></div>`;
    case 'interactive': return `<div class="rx-int" id="${id}" data-block="${esc(b.id)}"${det}><p class="rx-int-t">動かして確かめる${b.title ? `：${inline(b.title, ctx)}` : ''}</p><div class="rx-int-body" aria-live="polite"><p class="muted small">読み込んでいます…</p></div>${b.caption ? `<p class="rx-int-c">${inline(b.caption, ctx)}</p>` : ''}</div>`;
    default: return '';
  }
}

// opts.mode：'detailed'（既定）か 'short'
// 描画の文脈（式番号・図番号・定理の名前・検算）。講義（js/lecture.js）も同じものを使う
export function richContext(doc, opts = {}, pfx) {
  const ctx = { pfx, kb: opts.kb || null, eqNum: new Map(), thm: new Map(), figNum: new Map(), checks: new Map((doc.checks || []).map(c => [c.id, c])) };
  let eq = 0, fig = 0;
  for (const b of doc.blocks) {
    if (b.type === 'equation') ctx.eqNum.set(b.label, ++eq);
    if (b.type === 'graph' || b.type === 'figure') ctx.figNum.set(b.id, ++fig);
    if (b.type === 'theorem' && b.ref) ctx.thm.set(b.ref, { label: b.name || THEOREM_KINDS[b.kind || 'theorem'] });
  }
  return ctx;
}
export const richBlockHTML = (b, doc, ctx) => blockHTML(b, doc, ctx);
export const richInline = (s, ctx) => inline(s, ctx);
export function renderRich(doc, opts = {}) {
  const pfx = `rx-${String(doc.problem).replace(/[^A-Za-z0-9]/g, '')}`;
  const ctx = richContext(doc, opts, pfx);
  // 段ごとにまとめる（並びはデータの順のまま）
  const secs = [];
  for (const b of doc.blocks) {
    if (!secs.length || secs[secs.length - 1].key !== b.section) secs.push({ key: b.section, blocks: [] });
    secs[secs.length - 1].blocks.push(b);
  }
  const rv = doc.review || {};
  const badge = rv.status === 'reviewed'
    ? `<span class="rx-badge ok">${esc(rv.reviewer)} が ${esc(rv.reviewed)} に確認</span>`
    : `<span class="rx-badge draft">${rv.author === 'ai' ? 'AI が作成した下書き' : '下書き'}・人による確認はまだ</span>`;
  const short = opts.mode === 'short';
  // この解説で使う概念・定理（知識体系にあるものだけ。旧 ID は今の ID に）
  let kbRow = '';
  if (opts.kb) {
    const seen = new Map();
    const add = (id) => { const r = opts.kb.resolve(id); if (r && !seen.has(r.id)) seen.set(r.id, r); };
    for (const c of doc.concepts || []) add(c);
    for (const b of doc.blocks) { for (const c of b.concepts || []) add(c); if (b.kb) add(b.kb); for (const m of JSON.stringify(b).matchAll(/\{\{[ct]:([A-Za-z0-9_.\-]+)\}\}/g)) add(m[1]); }
    if (seen.size) kbRow = `<div class="rx-kbrow"><p class="small muted">この解説で使う概念・定理（押すと説明）</p><p class="chips">${[...seen.values()].map(r => `<button type="button" class="chip kb-chip ${r.type}" data-kb="${esc(r.id)}"><span class="kb-k">${r.type === 'theorem' ? '定理' : '概念'}</span>${esc(r.name)}</button>`).join('')}</p></div>`;
  }
  const toc = `<nav class="rx-toc" aria-label="解説の目次">${secs.map(s => `<button type="button" class="rx-toc-i" data-jump="${pfx}-s-${s.key}" data-short="${SECTION_OF[s.key].short ? 1 : 0}">${SECTION_OF[s.key].label}</button>`).join('')}</nav>`;
  // 問題文（opts.problemHTML：アプリが表示している問題文の HTML。広い画面では左に固定、狭い画面では開いて見る）
  const q = opts.problemHTML ? `<details class="rx-q"><summary>問題文</summary><div class="qhtml">${opts.problemHTML}</div></details>` : '';
  return `<section class="rx${short ? ' short' : ''}" data-problem="${esc(doc.problem)}" data-version="${doc.version}" aria-label="詳しい解説">`
    + `<header class="rx-head"><p class="rx-title">詳しい解説${doc.title ? `<span class="rx-sub">${esc(doc.title)}</span>` : ''}</p>${badge}`
    + `<div class="rx-mode" role="group" aria-label="解説の長さ"><button type="button" data-mode="short" aria-pressed="${short}">短く</button><button type="button" data-mode="detailed" aria-pressed="${!short}">詳しく</button></div></header>`
    + `<div class="rx-grid"><aside class="rx-side">${q}${toc}${kbRow}</aside><div class="rx-main">`
    + secs.map(s => `<section class="rx-sec" id="${pfx}-s-${s.key}" data-sec="${s.key}" data-short="${SECTION_OF[s.key].short ? 1 : 0}"><h4 class="rx-sec-h">${SECTION_OF[s.key].label}</h4>${s.blocks.map(b => blockHTML(b, doc, ctx)).join('')}</section>`).join('')
    + `</div></div></section>`;
}

// ---------------------------------------------------------------- 文書の外での図（知識体系の講義ページ）
// b：graph・figure・interactive のブロック。文書の参照（{{…}}）は使わない
export function standaloneBlockHTML(b, objects, { pfx = 'kbf', num = 1 } = {}) {
  const ctx = { pfx, kb: null, eqNum: new Map(), thm: new Map(), figNum: new Map(), checks: new Map() };
  if (b.type === 'graph' || b.type === 'figure') return figureHTML(b, { objects }, ctx, num);
  if (b.type === 'interactive') return blockHTML(b, { objects }, ctx);
  return '';
}

// ---------------------------------------------------------------- 操作できる教材
// 設定を読み、初めの状態を作る（検査でも使う）
function rangeOf(r, what) {
  if (!r || typeof r !== 'object') throw new Error(`${what} の範囲がありません`);
  const min = Number(r.min), max = Number(r.max), step = Number(r.step ?? 1), value = Number(r.value ?? min);
  if (![min, max, step, value].every(Number.isFinite) || !(max > min) || !(step > 0) || value < min || value > max) throw new Error(`${what} の範囲（min・max・step・value）が正しくありません`);
  return { min, max, step, value, label: r.label || what };
}
export function widgetState(b, objects) {
  const c = b.config || {};
  const s = { kind: b.widget, x: c.x, y: c.y, values: {} };
  if (b.widget === 'param-function') {
    const ast = parse(String(c.expr));
    s.expr = c.expr; s.params = Object.entries(c.params || {}).map(([k, r]) => ({ key: k, ...rangeOf(r, k) }));
    const vars = [...freeVars(ast)].filter(v => v !== 'x');
    const miss = vars.filter(v => !s.params.some(p => p.key === v));
    if (miss.length) throw new Error(`文字 ${miss.join('・')} の範囲がありません`);
    for (const p of s.params) s.values[p.key] = p.value;
    s.readouts = (c.readouts || []).map(r => ({ label: r.label, ast: parse(String(r.expr)) }));
  } else if (b.widget === 'tangent') {
    s.of = c.of; exprOf(c.of, objects); s.params = [{ key: 'x0', ...rangeOf(c.x0, '接点 x₀') }];
    s.values.x0 = s.params[0].value;
  } else if (b.widget === 'integral') {
    s.of = c.of; exprOf(c.of, objects); s.params = [{ key: 'a', ...rangeOf(c.a, '下端 a') }, { key: 'b', ...rangeOf(c.b, '上端 b') }];
    s.values.a = s.params[0].value; s.values.b = s.params[1].value;
  } else if (b.widget === 'sequence') {
    s.of = c.of; exprOf(c.of, objects); s.params = [{ key: 'N', ...rangeOf(c.N, '項数 N') }];
    if (!Number.isInteger(s.params[0].min) || !Number.isInteger(s.params[0].max) || s.params[0].max > 400) throw new Error('項数 N は整数で 400 まで');
    s.values.N = s.params[0].value; s.limit = c.limit; s.eps = c.eps; s.partial = c.partial !== false; s.from = c.from ?? 1;
  } else if (b.widget === 'matrix-map') {
    const A = (objects[c.matrix] && objects[c.matrix].value) || c.matrix;
    const M = parseMatrix(A);
    if (M.length !== 2 || M[0].length !== 2) throw new Error('2×2 の行列だけ');
    s.entries = M.map(r => r.map(x => x.toString()));
  }
  if (b.widget !== 'matrix-map' && (!Array.isArray(c.x) || !Array.isArray(c.y))) throw new Error('図の範囲 x・y がありません');
  return s;
}
// 有理数として読む（スライダーの値 0.25 など。倍精度の値をそのまま有理数にしない：表示の桁で丸めた 10 進の文字列から）
const qOfStep = (v, step) => {
  const d = Math.max(0, Math.min(12, -Math.floor(Math.log10(step)) + 1));
  return Q.parse(v.toFixed(d));
};
// 今の状態で、図と値を計算する（DOM を使わない。テストでも同じ計算）
export function widgetCompute(b, objects, values) {
  const s = widgetState(b, objects), c = b.config || {};
  const vals = { ...s.values, ...values };
  const out = { readouts: [] };
  if (b.widget === 'param-function') {
    const qs = Object.fromEntries(s.params.map(p => [p.key, qOfStep(vals[p.key], p.step)]));
    const sub = (ast) => substitute(ast, qs);
    const fast = simplify(sub(parse(String(c.expr))));
    const objs = { ...objects, f: { type: 'function', expr: toSrc(fast) } };
    out.plot = renderPlot({ kind: 'function', x: c.x, y: c.y, curves: [{ of: 'f' }], alt: b.alt }, objs, { uid: `w-${b.id}` });
    out.tex = `f(x) = ${niceTeX(texOf(fast))}`;
    for (const r of s.readouts) { const q = exactEval(r.ast, qs); out.readouts.push({ label: r.label, tex: q ? q.toTeX() : '—', exact: !!q }); }
  } else if (b.widget === 'tangent') {
    const x0 = qOfStep(vals.x0, s.params[0].step);
    out.plot = renderPlot({ kind: 'function', x: c.x, y: c.y, curves: [{ of: c.of, name: c.name ? `${c.name}(x)` : 'y' }], tangent: { of: c.of, at: x0.toString() }, alt: b.alt }, objects, { uid: `w-${b.id}` });
    const t = out.plot.data.tangent;
    out.readouts.push({ label: '接点', tex: `\\left(${x0.toTeX()},\\ ${t.y0q ? t.y0q.toTeX() : fmtNum(t.y0)}\\right)`, exact: !!t.y0q });
    out.readouts.push({ label: '接線の傾き', tex: `${c.name || 'f'}'(${x0.toTeX()}) = ${t.mq ? t.mq.toTeX() : fmtNum(t.m)}`, exact: !!t.mq });
  } else if (b.widget === 'integral') {
    const a = qOfStep(vals.a, s.params[0].step), bq = qOfStep(vals.b, s.params[1].step);
    out.plot = renderPlot({ kind: 'function', x: c.x, y: c.y, curves: [{ of: c.of }], area: { of: c.of, from: a.toString(), to: bq.toString() }, alt: b.alt }, objects, { uid: `w-${b.id}` });
    const src = objects[c.of] ? objects[c.of].expr : c.of;
    const A = analyzeFunction(String(src), { range: [Math.min(a.toNumber(), bq.toNumber()) - 1, Math.max(a.toNumber(), bq.toNumber()) + 1] });
    const I = A.error ? null : definiteIntegral(A, resolveNumber(a.toString()), resolveNumber(bq.toString()));
    const valTeX = !I ? '—' : I.status === 'exact' ? I.valueTeX : I.status === 'approx' ? `\\approx ${fmtNum(I.value)}` : '—';
    out.readouts.push({ label: '定積分', tex: `\\int_{${a.toTeX()}}^{${bq.toTeX()}} ${niceTeX(texOf(exprOf(c.of, objects)))}\\,dx ${I && I.status === 'approx' ? '' : '='} ${valTeX}`, exact: !!I && I.status === 'exact', note: I && I.status === 'none' ? I.reason : I && I.status === 'approx' ? '近似値' : '' });
  } else if (b.widget === 'sequence') {
    const N = Math.round(vals.N), from = Number(s.from);
    out.plot = renderPlot({ kind: 'sequence', of: c.of, n: [from, N], x: [from - 0.5, N + 0.5], y: c.y, partial: s.partial, limit: s.limit, eps: s.eps, alt: b.alt }, objects, { uid: `w-${b.id}` });
    const S = out.plot.data.partial ? out.plot.data.partial[out.plot.data.partial.length - 1][1] : null;
    if (S != null) out.readouts.push({ label: `部分和 S_${N}`, tex: `S_{${N}} \\approx ${fmtNum(S)}`, exact: false });
    if (S != null && s.limit != null) { const L = resolveNumber(String(s.limit)); out.readouts.push({ label: '極限との差', tex: `|S_{${N}} - ${texOf(parse(String(s.limit)))}| \\approx ${fmtNum(Math.abs(S - L.v))}`, exact: false }); }
  } else if (b.widget === 'matrix-map') {
    const ent = values.entries || s.entries;
    let M;
    try { M = parseMatrix(ent.map(r => r.join(' ')).join(';')); }
    catch (e) { out.error = e.message; return out; }
    const src = ent.map(r => r.join(' ')).join(';');
    out.plot = renderPlot({ kind: 'linear-map', matrix: src, x: c.x || [-4, 6], y: c.y || [-4, 6], alt: b.alt }, {}, { uid: `w-${b.id}` });
    out.readouts.push({ label: '行列式', tex: `\\det A = ${det(M).toTeX()}`, exact: true });
    const e = eigen(M);
    out.readouts.push({ label: '固有値', tex: e.values.map(v => `\\lambda = ${v.exact ? v.exact.toTeX() : fmtNum(v.approx.re) + (v.approx.im ? ` ${v.approx.im < 0 ? '-' : '+'} ${fmtNum(Math.abs(v.approx.im))}i` : '')}`).join(',\\ '), exact: e.values.every(v => v.exact) });
    if (!out.plot.data.eigen.length) out.readouts.push({ label: '固有ベクトルの方向', tex: '', exact: true, note: '有理数の実固有値がないので、方向の線は描いていません' });
  }
  return out;
}
// 構文木の文字に有理数を代入する
function substitute(ast, qs) {
  if (ast.t === 'var' && qs[ast.n]) {
    const q = qs[ast.n], a = q.abs(), int = (b) => ({ t: 'num', v: Number(b), raw: String(b) });
    const body = a.isInt() ? int(a.n) : { t: 'bin', op: '/', a: int(a.n), b: int(a.d) };
    return q.sign() < 0 ? { t: 'neg', a: body } : body;
  }
  const o = { ...ast };
  for (const k of ['a', 'b']) if (o[k] && typeof o[k] === 'object') o[k] = substitute(o[k], qs);
  if (Array.isArray(o.args)) o.args = o.args.map(x => substitute(x, qs));
  return o;
}
const toSrc = (ast) => toPlain(ast);

// ---------------------------------------------------------------- 画面
// ctx：{ math(el), tex(el, src, display) }（app.js の表示の道具）
export function mountRich(root, doc, ctx) {
  const box = root.querySelector('.rx');
  if (!box) return;
  ctx.math(box);
  // 広い画面では問題文を開いておく（左の列に固定して、解説と見比べられるように）
  const q = box.querySelector('.rx-q');
  if (q && typeof matchMedia === 'function' && matchMedia('(min-width: 960px)').matches) q.open = true;
  box.addEventListener('click', (ev) => {
    const k = ev.target.closest('[data-kb]');
    if (k && ctx.openKB) { ev.preventDefault(); ctx.openKB(k.dataset.kb, k); return; }
    const j = ev.target.closest('[data-jump]');
    if (j) {
      const t = document.getElementById(j.dataset.jump);
      if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'start' }); t.classList.add('rx-flash'); setTimeout(() => t.classList.remove('rx-flash'), 1200); }
      return;
    }
    const m = ev.target.closest('[data-mode]');
    if (m) {
      const short = m.dataset.mode === 'short';
      box.classList.toggle('short', short);
      box.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.mode === m.dataset.mode)));
    }
  });
  for (const host of box.querySelectorAll('.rx-int')) {
    const b = doc.blocks.find(x => x.id === host.dataset.block);
    if (b) mountWidget(host.querySelector('.rx-int-body'), b, doc.objects || {}, ctx);
  }
}
export function mountWidget(body, b, objects, ctx) {
  let s;
  try { s = widgetState(b, objects); } catch (e) { body.innerHTML = `<p class="rx-err">教材を作れませんでした：${esc(e.message)}</p>`; return; }
  const values = { ...s.values };
  const uid = `rxw-${b.id}`;
  let controls = '';
  if (s.params) controls = s.params.map(p => `<label class="rx-slider"><span class="rx-sl-l">${esc(p.label)} = <output id="${uid}-${p.key}-o">${fmtNum(p.value)}</output></span><input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}" data-k="${esc(p.key)}" aria-label="${esc(p.label)}"></label>`).join('');
  if (s.entries) controls = `<div class="rx-mat" role="group" aria-label="行列 A の成分"><span class="rx-mat-l">A =</span><div class="rx-mat-g">${s.entries.flatMap((r, i) => r.map((x, j) => `<input type="text" inputmode="decimal" value="${esc(x)}" data-i="${i}" data-j="${j}" aria-label="${i + 1}行${j + 1}列" maxlength="12">`)).join('')}</div><button type="button" class="btn small" data-reset>元に戻す</button></div>`;
  body.innerHTML = `<div class="rx-int-ctl">${controls}</div><div class="rx-int-tex" aria-live="polite"></div><div class="rx-int-fig"></div><dl class="rx-int-out"></dl>`;
  const draw = () => {
    let out;
    try { out = widgetCompute(b, objects, values); } catch (e) { out = { error: e.message }; }
    const fig = body.querySelector('.rx-int-fig'), dl = body.querySelector('.rx-int-out'), tx = body.querySelector('.rx-int-tex');
    if (out.error) { dl.innerHTML = `<dt>入力</dt><dd class="rx-err">${esc(out.error)}</dd>`; return; }
    fig.innerHTML = out.plot.svg + (out.plot.legend.length ? `<ul class="rx-legend">${out.plot.legend.map(l => `<li>${swatch(l.style)}<span>${l.tex ? `<span class="rx-k" data-tex="${esc(l.tex)}"></span>` : ''}${l.text ? ` <span class="muted">${esc(l.text)}</span>` : ''}</span></li>`).join('')}</ul>` : '');
    tx.innerHTML = out.tex ? `<span class="rx-k" data-tex="${esc(out.tex)}"></span>` : '';
    dl.innerHTML = out.readouts.map(r => `<dt>${esc(r.label)}</dt><dd>${r.tex ? `<span class="rx-k" data-tex="${esc(r.tex)}"></span>` : ''}${r.exact ? '' : '<span class="rx-approx">近似</span>'}${r.note ? ` <span class="muted small">${esc(r.note)}</span>` : ''}</dd>`).join('');
    for (const el of body.querySelectorAll('.rx-k')) ctx.tex(el, el.dataset.tex, false);
  };
  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.dataset.k) {
      let v = Number(t.value);
      // 積分の区間：a ≤ b を保つ（逆向きの積分は、この教材では扱わない）
      if (s.kind === 'integral') { if (t.dataset.k === 'a' && v > values.b) v = values.b; if (t.dataset.k === 'b' && v < values.a) v = values.a; t.value = v; }
      values[t.dataset.k] = v;
      const o = body.querySelector(`#${uid}-${t.dataset.k}-o`); if (o) o.textContent = fmtNum(v);
    } else if (t.dataset.i != null) {
      values.entries = values.entries || s.entries.map(r => [...r]);
      values.entries[+t.dataset.i][+t.dataset.j] = t.value.trim() || '0';
    }
    draw();
  });
  body.addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-reset]')) return;
    delete values.entries;
    body.querySelectorAll('.rx-mat-g input').forEach(inp => { inp.value = s.entries[+inp.dataset.i][+inp.dataset.j]; });
    draw();
  });
  draw();
}
export { PLOT_KINDS };
