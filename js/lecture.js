// 講義（euclea.lecture/1）と講義の索引（euclea.lecture-index/1）の検査
//   docs/design/LEARNING_SYSTEM_DESIGN.md §6・§11-2。DOM を使わない（node のテストで同じ検査をする）。
//   ・ブロックはリッチ解説（js/rich.js）と同じ部品で検査する。講義では次の 5 種類を足す：
//       ref（知識体系の記録を差し込む）・check（理解度チェック）・tool（道具）・practice（演習への入口）・aside（直観・補足・発展・歴史）
//   ・定義・定理は講義に書き写さない：rich の theorem・proof のブロックは講義では使えない。知識体系の記録を ref で差し込む。
//     講義の中にしか無い補題も作らない（証明の依存の検査が、講義の中の定理にも及ぶように）。
//   ・AI が作った講義は draft のまま。確認済み（reviewed）には人の名前と日付が要る（知識体系と同じ規則）。
//   validateLecture(doc, ctx) → { ok, errors, warnings }
//   validateLectureIndex(index, ctx) → { ok, errors, warnings }
//   ctx：kb（js/kb.js の indexKB の結果）・problemIds（公開中の問題 ID の集合）・fieldKeys（分野キーの集合）・
//        unitField（単元 ID → 分野キー）・lectureIds（講義 ID の集合）・proofIds（証明の練習 ID の集合。まだ無ければ省く）

import { BLOCK_TYPES, validateBlocks, validateObjects, richContext, richBlockHTML, richInline } from './rich.js';
import { validateTool, toolHref, toolLabel } from './tools.js';
import { parseSpec, fieldHint } from './answer.js';
import { panelHTML, cardHref } from './cards.js';
import { reviewBadge } from './kbview.js';
import { PROOF_FORMATS } from './proofs.js';
import { contentBasis, reviewedNow } from './kb.js';

export const FILE_VERSION = '0.34.0';

export const LECTURE_SCHEMA = 'euclea.lecture/1';
export const LECTURE_INDEX_SCHEMA = 'euclea.lecture-index/1';

// 講義のブロックの種類：リッチ解説の種類から theorem・proof を除き、5 種類を足す
const { theorem: _t, proof: _p, ...BASE_TYPES } = BLOCK_TYPES;
export const LECTURE_BLOCK_TYPES = {
  ...BASE_TYPES,
  ref: ['ref', 'show'], check: ['kind', 'prompt', 'answer'], tool: ['tool', 'alt'], practice: [], aside: ['kind', 'text'],
};
// ref で差し込む記録の種類ごとの見せ方
export const REF_SHOW = {
  concept: { card: 'カード', definition: '定義', examples: '例と例でないもの' },
  theorem: { card: 'カード', statement: '命題（仮定と結論）', proof: '証明', failures: '仮定が破れる例' },
  item: { card: 'カード' },
  comparison: { card: 'カード', table: '比較の表' },
};
export const CHECK_KINDS = { choice: '選択', input: '入力', self: '自己採点' };
export const ASIDE_KINDS = { intuition: '直観', remark: '補足', advanced: '発展', history: '歴史' };
export const PRACTICE_ROLES = { apply: '使ってみる', prove: '証明する', explore: '確かめる' };

const LECTURE_ID = /^l\.[a-z]{2,8}\.[a-z0-9][a-z0-9-]*$/;
const CHAPTER_ID = /^ch\.[a-z]{2,8}\.[a-z0-9][a-z0-9-]*$/;
const PROOF_ID = /^pf\.[a-z]{2,8}\.[a-z0-9][a-z0-9.-]*$/;
const PROBLEM_ID = /^[A-Z]{2}-[A-Z0-9]{2,3}-\d{3,4}$/;
const FIELD_KEY = /^[A-Z][A-Z0-9]-\d{2}$/;
const UNIT_ID = /^[A-Z][A-Z0-9]-\d{2}\.u\d{2}$/;
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const kindOf = (r) => r && (r.type === 'concept' || r.type === 'theorem' || r.type === 'item' || r.type === 'comparison') ? r.type : null;

export function validateLecture(doc, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (!doc || typeof doc !== 'object') return { ok: false, errors: ['講義がありません'], warnings };
  if (typeof doc.schema !== 'string' || !doc.schema.startsWith('euclea.lecture/')) E('schema が euclea.lecture/… ではありません');
  else if (doc.schema !== LECTURE_SCHEMA) E(`この版（${LECTURE_SCHEMA}）では読めない形式です：${doc.schema}`);
  if (!LECTURE_ID.test(doc.id || '')) E(`id の形が正しくありません（l.＋分野＋英小文字・数字・ハイフン）：${doc.id}`);
  if (!doc.title) E('title がありません');
  if (!doc.summary) W('summary（概要）がありません');
  // 分類：分野と単元（単元の分野は、講義の分野か relatedFields のどれか）
  if (!FIELD_KEY.test(doc.field || '')) E(`field（分野キー）が正しくありません：${doc.field}`);
  else if (ctx.fieldKeys && !ctx.fieldKeys.has(doc.field)) E(`分野「${doc.field}」が分類（taxonomy）にありません`);
  for (const f of doc.relatedFields || []) if (ctx.fieldKeys && !ctx.fieldKeys.has(f)) E(`relatedFields の「${f}」が分類にありません`);
  if (!Array.isArray(doc.units) || !doc.units.length) E('units（単元。1 つ以上）がありません');
  for (const u of doc.units || []) {
    if (!UNIT_ID.test(u)) { E(`単元 ID「${u}」の形が正しくありません`); continue; }
    if (ctx.unitField && !ctx.unitField.has(u)) E(`単元「${u}」が単元表（syllabus）にありません`);
    else if (ctx.unitField && ![doc.field, ...(doc.relatedFields || [])].includes(ctx.unitField.get(u))) E(`単元「${u}」の分野が講義の field・relatedFields にありません`);
  }
  if (doc.goals != null && (!Array.isArray(doc.goals) || doc.goals.some(g => typeof g !== 'string' || !g.trim()))) E('goals（学習目標）は文の配列');
  if (!(doc.goals || []).length) W('goals（学習目標）がありません');
  // 前提：知識体系の記録か、ほかの講義
  for (const p of doc.prerequisites || []) {
    if (/^l\./.test(p)) { if (p === doc.id) E('prerequisites に自分自身があります'); else if (ctx.lectureIds && !ctx.lectureIds.has(p)) E(`prerequisites の講義「${p}」がありません`); }
    else if (ctx.kb && !ctx.kb.resolveAny(p)) E(`prerequisites の「${p}」が知識体系にありません`);
  }
  // 作成と確認
  const pv = doc.provenance || {};
  if (!['ai', 'human'].includes(pv.author)) E('provenance.author は ai か human');
  if (!DATE.test(pv.created || '')) E('provenance.created（YYYY-MM-DD）がありません');
  const rv = doc.review || {};
  if (!['draft', 'reviewed'].includes(rv.status)) E('review.status は draft か reviewed');
  if (rv.status === 'reviewed') {
    if (!rv.reviewer || AI_NAMES.test(rv.reviewer)) E('reviewed には人の確認者（review.reviewer）が要ります。AI は確認者にできません');
    if (!DATE.test(rv.reviewed || '')) E('reviewed には確認した日（review.reviewed）が要ります');
    if ((rv.checklist || []).some(c => !c.done)) E('確認項目（review.checklist）に済んでいないものがあるのに reviewed です');
    if (!rv.basis) E('reviewed には確認の照合値（review.basis）が要ります（tools/learn_review.mjs で記録します）');
    else if (rv.basis !== contentBasis(doc)) E('確認のあとで講義の内容が変わりました（review.basis が今の内容と合いません）。確認し直すか、draft に戻します');
    // 講義に差し込んで見せる定義・定理・例・比較が、すべて人の確認済みであること
    if (ctx.kb) for (const b of doc.blocks || []) if (b && b.type === 'ref' && ctx.kb.resolveAny(b.ref) && !reviewedNow(ctx.kb, b.ref)) E(`${b.id}：差し込んでいる「${b.ref}」が人の確認前（または確認のあとで変わった）なのに、講義を確認済みにできません`);
  } else if (rv.reviewer || rv.reviewed || rv.basis) E('draft なのに確認者・確認日・照合値が書いてあります');
  for (const c of rv.checklist || []) if (!c || !c.item || typeof c.done !== 'boolean') E('review.checklist は { item, done }');
  // objects・checks（リッチ解説と同じ形）
  validateObjects(doc.objects || {}, E);
  const checkIds = new Set();
  for (const c of doc.checks || []) {
    if (!c.id) { E('checks に id のないものがあります'); continue; }
    if (checkIds.has(c.id)) E(`checks の id が重複：${c.id}`);
    checkIds.add(c.id);
    if (!c.type) E(`checks.${c.id} に type がありません`);
    if (!c.claim) W(`checks.${c.id} に claim（何を確かめるか）がありません`);
  }
  // ブロック
  const isProblem = (p) => PROBLEM_ID.test(p) && (!ctx.problemIds || ctx.problemIds.has(p));
  const refs = [];
  const extra = (b, at, E2, W2) => {
    if (b.type === 'heading' && b.level == null) E2(`${at}：講義の見出しには level（2 か 3）を書きます`);
    if (b.type === 'ref') {
      refs.push(b.ref);
      const r = ctx.kb ? ctx.kb.resolveAny(b.ref) : null;
      if (ctx.kb && !r) { E2(`${at}：ref「${b.ref}」が知識体系にありません`); return; }
      if (r) {
        const shows = REF_SHOW[kindOf(r)] || {};
        if (!shows[b.show]) E2(`${at}：${b.ref} の見せ方（show）は ${Object.keys(shows).join('・')}`);
        if (r.id !== b.ref && !(r.type === 'item' || r.type === 'comparison')) W2(`${at}：ref「${b.ref}」は旧 ID です（今は ${r.id}）`);
        if (b.show === 'proof' && !((r.proof || {}).steps || []).length) E2(`${at}：${b.ref} には証明の段がありません`);
      }
    }
    if (b.type === 'check') {
      if (!CHECK_KINDS[b.kind]) { E2(`${at}：check の kind は ${Object.keys(CHECK_KINDS).join('・')}`); return; }
      if (b.kind === 'choice') {
        if (!Array.isArray(b.options) || b.options.length < 2 || b.options.some(o => typeof o !== 'string' || !o.trim())) E2(`${at}：選択の check には options（2 つ以上の文）が要ります`);
        else if (!Number.isInteger(b.answer) || b.answer < 0 || b.answer >= b.options.length) E2(`${at}：選択の check の answer は正しい選択肢の番号（0 から）`);
        else if (new Set(b.options).size !== b.options.length) E2(`${at}：選択肢が重複しています`);
      } else if (b.kind === 'input') {
        let sp = null;
        try { sp = parseSpec(String(b.answer)); } catch (e) { E2(`${at}：入力の check の answer を読めません：${e.message}`); return; }
        if (!sp || !sp.parts.length) E2(`${at}：入力の check の answer（問題の「入力用の答え」と同じ書式）がありません`);
      } else if (typeof b.answer !== 'string' || b.answer.trim().length < 10) E2(`${at}：自己採点の check の answer（模範の答え）が短すぎます`);
      if (!b.explain) W2(`${at}：check に explain（答えの説明）がありません`);
    }
    if (b.type === 'tool') {
      const v = validateTool(b.tool, { objects: doc.objects || {} });
      for (const m of v.errors) E2(`${at}：道具の指定：${m}`);
      if (String(b.alt || '').length < 15) W2(`${at} の代替テキストが短すぎます`);
    }
    if (b.type === 'practice') {
      const ps = b.problems || [], pf = b.proofs || [];
      if (!ps.length && !pf.length) E2(`${at}：practice には problems か proofs が要ります`);
      for (const x of pf) {
        if (!PROOF_ID.test(x)) E2(`${at}：proofs の「${x}」の形が正しくありません`);
        else if (ctx.proofIds && !ctx.proofIds.has(x)) E2(`${at}：証明の練習「${x}」がありません`);
      }
      if (b.role != null && !PRACTICE_ROLES[b.role]) E2(`${at}：practice の role は ${Object.keys(PRACTICE_ROLES).join('・')}`);
    }
    if (b.type === 'aside' && !ASIDE_KINDS[b.kind]) E2(`${at}：aside の kind は ${Object.keys(ASIDE_KINDS).join('・')}`);
  };
  const bl = validateBlocks(doc, { kb: ctx.kb }, { types: LECTURE_BLOCK_TYPES, sections: false, headingLevels: [2, 3], problemId: isProblem, extra, checkIds });
  errors.push(...bl.errors); warnings.push(...bl.warnings);
  if (!(doc.blocks || []).some(b => b && b.type === 'heading')) W('見出し（heading）がありません（目次が作れません）');
  // 前提に書いた記録を、本文で先に使っていないか（前提は講義の外で学ぶもの。本文で定義するなら前提に書かない）
  for (const p of doc.prerequisites || []) if (refs.includes(p)) W(`前提の「${p}」を本文でも ref しています（前提か本文のどちらか）`);
  return { ok: errors.length === 0, errors, warnings };
}

// 講義の索引：分野 → 章 → 講義の並び。lectures は講義 ID → 講義の文書
export function validateLectureIndex(index, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (!index || index.schema !== LECTURE_INDEX_SCHEMA) return { ok: false, errors: [`schema が ${LECTURE_INDEX_SCHEMA} ではありません`], warnings };
  const lectures = ctx.lectures || new Map();
  const placed = new Map(), chapters = new Set();
  for (const [key, f] of Object.entries(index.fields || {})) {
    if (ctx.fieldKeys && !ctx.fieldKeys.has(key)) E(`分野「${key}」が分類にありません`);
    const order = [];
    for (const ch of (f && f.chapters) || []) {
      if (!CHAPTER_ID.test(ch.id || '')) E(`${key}：章の id「${ch.id}」の形が正しくありません`);
      if (chapters.has(ch.id)) E(`${key}：章の id「${ch.id}」が重複しています`);
      chapters.add(ch.id);
      if (!ch.title) E(`${ch.id}：title がありません`);
      if (!Array.isArray(ch.lectures) || !ch.lectures.length) E(`${ch.id}：lectures（講義の並び）がありません`);
      for (const id of ch.lectures || []) {
        if (placed.has(id)) { E(`講義「${id}」が索引に 2 回あります（${placed.get(id)} と ${ch.id}）`); continue; }
        placed.set(id, ch.id);
        const d = lectures.get(id);
        if (!d) { E(`${ch.id}：講義「${id}」の文書がありません`); continue; }
        if (d.field !== key) E(`${ch.id}：講義「${id}」の field（${d.field}）が索引の分野（${key}）と違います`);
        for (const p of d.prerequisites || []) if (/^l\./.test(p) && lectures.has(p) && lectures.get(p).field === key && !order.includes(p)) E(`${id}：前提の講義「${p}」が同じ分野の索引で後ろ（か索引の外）にあります`);
        order.push(id);
      }
    }
  }
  for (const id of lectures.keys()) if (!placed.has(id)) W(`講義「${id}」が索引にありません（一覧に出ません）`);
  return { ok: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------- 表示（HTML の文字列。数式は $…$ のまま。画面の側で KaTeX にし、教材・理解度チェックを動かす）
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const lectureHref = (id) => `#lecture=${encodeURIComponent(id)}`;
export const proofHref = (id) => `#proof=${encodeURIComponent(id)}`;

// 講義の 1 ブロック。リッチ解説の種類は rich.js の描画をそのまま使い、講義の 5 種類と見出しはここで描く
function lectureBlockHTML(b, doc, ctx, L) {
  const id = `${ctx.pfx}-${esc(b.id)}`;
  const t = (s) => richInline(s, ctx);
  switch (b.type) {
    case 'heading': return `<h${b.level} class="lx-h" id="${id}">${t(b.text)}</h${b.level}>`;
    case 'ref': {
      const r = L.K.resolveAny(b.ref);
      return r ? `<div id="${id}">${panelHTML(L.K, r, b.show)}</div>` : `<p class="rx-err" id="${id}">参照「${esc(b.ref)}」が見つかりません</p>`;
    }
    case 'aside': return `<aside class="lx-aside lx-a-${esc(b.kind)}" id="${id}"><p class="lx-aside-k">${esc(ASIDE_KINDS[b.kind] || '')}</p><p>${t(b.text)}</p></aside>`;
    case 'check': {
      let ctl = '';
      if (b.kind === 'choice') ctl = `<fieldset class="lx-opts"><legend class="sr-only">選択肢</legend>${b.options.map((o, i) => `<label class="pf-opt"><input type="radio" name="${id}-o" value="${i}"> <span>${t(o)}</span></label>`).join('')}</fieldset>`;
      else if (b.kind === 'input') {
        const f = parseSpec(String(b.answer)).parts[0].fields[0];
        ctl = `<label class="lx-in"><span class="small muted">${esc(fieldHint(f) || '答え')}</span><input type="text" inputmode="text" autocomplete="off" spellcheck="false" aria-label="答え"></label>`;
      } else ctl = `<label class="lx-in"><span class="small muted">自分の答え（メモ。採点はしません）</span><textarea rows="3"></textarea></label>`;
      return `<div class="lx-check" id="${id}" data-check="${esc(b.id)}" data-kind="${esc(b.kind)}"><p class="lx-check-k">理解度チェック・${esc(CHECK_KINDS[b.kind])}</p><p>${t(b.prompt)}</p>${ctl}
        <p><button type="button" class="btn small" data-check-go>${b.kind === 'self' ? '模範の答えを見る' : '答え合わせ'}</button></p><div class="lx-check-r" aria-live="polite"></div></div>`;
    }
    case 'tool': {
      const spec = b.tool;
      if (spec.engine === 'widget') return richBlockHTML({ id: b.id, type: 'interactive', widget: spec.widget, config: spec.config, title: b.title || '', caption: b.caption, alt: b.alt }, doc, ctx);
      const href = toolHref(spec, { objects: doc.objects || {} });
      return `<div class="lx-tool" id="${id}"><p class="lx-tool-k">${esc(toolLabel(spec))}</p><p class="small">${esc(b.alt)}</p>${href ? `<a class="btn small" href="${href}">開く ›</a>` : `<button type="button" class="btn small" data-tool="${esc(b.id)}">グラフで開く ›</button>`}${b.caption ? `<p class="small muted">${t(b.caption)}</p>` : ''}</div>`;
    }
    case 'practice': {
      const ps = b.problems || [], pf = b.proofs || [];
      return `<div class="lx-practice" id="${id}"><p class="lx-tool-k">${esc(PRACTICE_ROLES[b.role] || '演習')}</p><div class="lx-plist">
        ${pf.map(x => { const p = L.proofs && L.proofs.get(x); return `<a class="lx-prow" href="${proofHref(x)}"><span>${esc(p ? p.title : x)}</span><span class="muted small">証明・導出の練習${p ? `・${esc(PROOF_FORMATS[p.format])}` : ''} ›</span></a>`; }).join('')}
        ${ps.map(x => `<a class="lx-prow" href="#ids=${encodeURIComponent(x)}"><span><span class="kb-pid">${esc(x)}</span> ${esc(L.problemTitle ? L.problemTitle(x) : '')}</span><span class="muted small">解く ›</span></a>`).join('')}
      </div></div>`;
    }
    default: return richBlockHTML(b, doc, ctx);
  }
}

// 講義のページ。L：{ K（知識体系の索引）, proofs（練習 ID → 練習）, problemTitle, fieldName, unitName, chapterOf（講義 ID → 章） }
export function lectureHTML(doc, L) {
  const pfx = `lx-${doc.id.replace(/[^a-z0-9]/g, '')}`;
  const ctx = richContext(doc, { kb: L.K }, pfx);
  const heads = doc.blocks.filter(b => b.type === 'heading');
  const pre = (doc.prerequisites || []).map(p => {
    if (/^l\./.test(p)) return `<a class="chip" href="${lectureHref(p)}">講義：${esc(L.lectureTitle ? L.lectureTitle(p) : p)}</a>`;
    const r = L.K.resolveAny(p);
    return r ? `<a class="chip kb-chip ${r.type}" href="${cardHref(r.id)}">${esc(r.name || r.id)}</a>` : '';
  }).join('');
  const ch = L.chapterOf ? L.chapterOf(doc.id) : null;
  return `<article class="fade-in lx-page" data-lecture="${esc(doc.id)}">
    <a class="back" href="#learn=${encodeURIComponent(doc.field)}">‹ ${esc(L.fieldName ? L.fieldName(doc.field) : doc.field)}を学ぶ</a>
    <div class="kicker">講義・${esc(L.fieldName ? L.fieldName(doc.field) : doc.field)}${ch ? `・${esc(ch.title)}` : ''}</div>
    <h1>${esc(doc.title)}</h1>
    <p>${reviewBadge(doc)}</p>
    ${doc.summary ? `<p class="lx-summary">${richInline(doc.summary, ctx)}</p>` : ''}
    <div class="lx-grid"><aside class="lx-side">
      <nav class="rx-toc lx-toc" aria-label="講義の目次">${heads.map(h => `<button type="button" class="rx-toc-i" data-jump="${pfx}-${esc(h.id)}">${richInline(h.text, ctx)}</button>`).join('')}</nav>
    </aside><div class="lx-main">
      ${(doc.goals || []).length ? `<section class="lx-goals"><p class="lx-sub">学習目標</p><ul>${doc.goals.map(g => `<li>${richInline(g, ctx)}</li>`).join('')}</ul></section>` : ''}
      ${pre ? `<section class="lx-pre"><p class="lx-sub">前提知識</p><p class="chips">${pre}</p></section>` : ''}
      ${doc.blocks.map(b => lectureBlockHTML(b, doc, ctx, L)).join('\n')}
      <p class="small muted lx-foot">${(doc.review || {}).status === 'reviewed'
        ? `この講義は ${esc(doc.review.reviewer)} が ${esc(doc.review.reviewed)} に確認しました（差し込んでいる定義・定理・例も確認済み）。`
        : `この講義は${(doc.provenance || {}).author === 'ai' ? ' AI が作成した' : ''}下書きで、人による確認はまだです。${(doc.review && doc.review.checklist || []).length ? `確認する項目：${doc.review.checklist.map(c => esc(c.item)).join('／')}。` : ''}`}定義・定理は知識体系の記録をそのまま表示しています。図・教材・数値は理解のためのもので、証明ではありません。</p>
    </div></div>
  </article>`;
}

// 理解度チェックの答え合わせ（画面の入力から）。input は answer.js と同じ判定
export function gradeCheck(b, value) {
  if (b.kind === 'choice') return { ok: Number(value) === b.answer, answered: value != null && value !== '' };
  if (b.kind === 'input') {
    if (!String(value || '').trim()) return { ok: false, answered: false };
    return { ok: null, answered: true };   // 実際の判定は画面側で answer.js の checkField（式の同値）を使う
  }
  return { ok: null, answered: true };
}

// 分野の「学ぶ」ページ：講義（章ごと）・学習カード・証明の練習・問題演習への入口
//   F：{ index（講義の索引）, lectures（ID → 講義）, proofs（ID → 練習）, cardCount, fieldName, unitName, progress（講義 ID → 既読）}
export function learnFieldHTML(field, F) {
  const chapters = (((F.index || {}).fields || {})[field] || {}).chapters || [];
  const proofs = [...(F.proofs || new Map()).values()].filter(p => p.field === field);
  const name = F.fieldName ? F.fieldName(field) : field;
  return `<div class="fade-in lx-learn" data-field="${esc(field)}">
    <a class="back" href="#learn">‹ 学ぶ</a>
    <div class="kicker">学ぶ・試作</div>
    <h1>${esc(name)}</h1>
    <p class="small muted">講義・学習カード・証明の練習は試作で、AI が作成しました。人が確認したものには確認者と日付を表示し、それ以外は下書き（人による確認はまだ）です。</p>
    ${F.progressHTML || ''}
    <h2>講義</h2>
    ${chapters.length ? chapters.map(c => `<section class="lx-chapter"><p class="lx-sub">${esc(c.title)}</p><div class="lx-plist">${c.lectures.map(id => { const d = F.lectures.get(id); const rec = F.lectureRec ? F.lectureRec(id) : null; return d ? `<a class="lx-prow lx-lrow" href="${lectureHref(id)}"><span><b>${esc(d.title)}</b><br><span class="small muted">${esc((d.units || []).map(u => F.unitName ? F.unitName(u) : u).join('・'))}</span></span><span class="muted small">${rec ? (rec.done ? '読み終えた ✓' : '続きを読む ›') : '読む ›'}</span></a>` : ''; }).join('')}</div></section>`).join('') : '<p class="muted">この分野の講義はまだありません。</p>'}
    <h2>学習カード</h2>
    <a class="lx-prow" href="#cards=${encodeURIComponent(field)}"><span>定義・定理・例・反例・比較（${F.cardCount || 0} 枚）</span><span class="muted small">一覧 ›</span></a>
    <h2>証明・導出の練習</h2>
    ${proofs.length ? proofGroupsHTML(proofs, F) : '<p class="muted">この分野の証明の練習はまだありません。</p>'}
    <h2>問題演習</h2>
    <a class="lx-prow" href="#units=${encodeURIComponent(field)}"><span>単元ごとの問題と進み具合</span><span class="muted small">›</span></a>
  </div>`;
}

// 証明の練習を定理ごとにまとめる（v0.19、Phase 4：1 定理に最大 5 形式）。定理の並びは F.theoremOrder（学ぶ順）があればそれ、なければ練習の並び
const FORMAT_ORDER = ['order', 'justify', 'hypothesis', 'blank', 'write'];
function proofGroupsHTML(proofs, F) {
  const by = new Map();
  for (const p of proofs) { if (!by.has(p.theorem)) by.set(p.theorem, []); by.get(p.theorem).push(p); }
  const ids = [...by.keys()];
  if (F.theoremOrder) ids.sort((a, b) => F.theoremOrder(a) - F.theoremOrder(b));
  const reviewed = proofs.filter(p => (p.review || {}).status === 'reviewed').length;
  return `<p class="small muted">${proofs.length} 問（${ids.length} 定理）。人が確認した練習は ${reviewed} 問で、ほかは AI が作成した下書きです。</p><div class="lx-plist">${ids.map(id => {
    const ps = by.get(id).sort((a, b) => FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format));
    return `<div class="lx-prow lx-pgroup"><span><b>${esc(F.theoremName ? F.theoremName(id) : id)}</b></span><span class="lx-pchips">${ps.map(p => `<a class="chip${(p.review || {}).status === 'reviewed' ? ' on' : ''}" href="${proofHref(p.id)}" title="${esc(p.title)}（証明の難易度 ${p.pdiff}${(p.review || {}).status === 'reviewed' ? '・人が確認済み' : ''}${F.proofDone && F.proofDone(p.id) ? '・取り組んだ' : ''}）">${F.proofDone && F.proofDone(p.id) ? '✓ ' : ''}${esc(PROOF_FORMATS[p.format])}</a>`).join('')}</span></div>`;
  }).join('')}</div>`;
}

// 「学ぶ」の入口：講義・カード・練習のある分野の一覧
export function learnHomeHTML(F) {
  const rows = F.fields.map(f => `<a class="lx-prow" href="#learn=${encodeURIComponent(f.key)}"><span><b>${esc(f.name)}</b><br><span class="small muted">講義 ${f.lectures}・カード ${f.cards}・証明の練習 ${f.proofs}</span></span><span class="muted small">›</span></a>`).join('');
  return `<div class="fade-in lx-learn">
    <a class="back" href="#today">‹ 今日</a>
    <div class="kicker">学ぶ・試作</div>
    <h1>講義・学習カード・証明の練習</h1>
    <p class="small muted">講義で理論を読み、学習カードで定義・定理を確かめ、証明・導出の練習で証明を組み立てます。いまは試作で、講義は線形代数の「固有値と対角化」だけ、証明の練習は知識体系の定理ごとにあります。AI が作成したもので、人が確認したものには確認者と日付を表示し、それ以外は下書き（人による確認はまだ）です。</p>
    ${F.kdue ? `<p class="rc-bar"><b>思い出せるか確かめる時期の学習カードが ${F.kdue} 枚あります</b>（分野のカードの一覧に印があります）。</p>` : ''}
    <div class="lx-plist">${rows}</div>
    ${(F.marks || []).length ? `<h2>ブックマーク</h2><div class="lx-plist">${F.marks.map(m => `<a class="lx-prow" href="${m.href}"><span>${esc(m.name)}</span><span class="muted small">${esc(m.kind)} ›</span></a>`).join('')}</div>` : ''}
    <p class="small"><a href="#kb">概念・定理の一覧 ›</a>　<a href="#kmap">知識マップ ›</a></p>
  </div>`;
}


// 理解度チェックの答え合わせの結果（正誤と説明。数式・検算の値は講義と同じ描き方）
export function checkFeedbackHTML(doc, b, verdict) {
  const ctx = richContext(doc, {}, `lx-${doc.id.replace(/[^a-z0-9]/g, '')}`);
  const t = (s) => richInline(s, ctx);
  const head = verdict === true ? '<p class="pf-verdict ok">正しい</p>' : verdict === false ? '<p class="pf-verdict ng">正しくない</p>' : '';
  const model = b.kind === 'self' ? `<p class="lx-sub">模範の答え</p><p>${t(b.answer)}</p>` : b.kind === 'choice' && verdict === false ? `<p>正しいのは「${t(b.options[b.answer])}」。</p>` : '';
  return `${head}${model}${b.explain ? `<p class="lx-explain">${t(b.explain)}</p>` : ''}`;
}
