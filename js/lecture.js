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

import { BLOCK_TYPES, validateBlocks, validateObjects } from './rich.js';
import { validateTool } from './tools.js';
import { parseSpec } from './answer.js';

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
  } else if (rv.reviewer || rv.reviewed) E('draft なのに確認者・確認日が書いてあります');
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
