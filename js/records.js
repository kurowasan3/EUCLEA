// 講義・学習カード・証明の練習の学習記録（schema 5。v0.21、Phase 6。docs/design/LEARNING_SYSTEM_DESIGN.md §11-6・§23）
//   DOM を使わない（node のテストで同じ計算をする）。記録の入れ物は js/store.js の kcards・lectures・proofs・marks。
//   ・習熟（mastery.js）・定着度（scheduler.js の問題・解法カード）には入れない。ここで数えるものは、分野のページに 4 種を別々に並べる（1 つの点数に合成しない）
//   ・学習カードの想起の確認は、解法カードと同じ間隔反復（scheduler.js の review・retrievability）を別の入れ物 kcards で使う

import { review, retrievability, TARGET_R } from './scheduler.js';

export const FILE_VERSION = '0.34.0';
const DAY = 86400000;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const need = (st) => {
  if (!st.kcards || typeof st.kcards !== 'object') st.kcards = {};
  if (!st.lectures || typeof st.lectures !== 'object') st.lectures = {};
  if (!Array.isArray(st.proofs)) st.proofs = [];
  if (!st.marks || typeof st.marks !== 'object') st.marks = {};
  return st;
};

// ---------------------------------------------------------------- 講義
export function lectureOpen(st, id, now = Date.now()) {
  need(st);
  const r = st.lectures[id];
  st.lectures[id] = r ? { ...r, last: Math.max(r.last, now) } : { first: now, last: now, done: false, pos: null, checks: {} };
  return st.lectures[id];
}
export function lecturePos(st, id, pos, now = Date.now()) {
  const r = lectureOpen(st, id, now);
  r.pos = pos || null;
  return r;
}
export function lectureDone(st, id, done = true, now = Date.now()) {
  const r = lectureOpen(st, id, now);
  r.done = !!done;
  return r;
}
// 理解度チェック：g は 1（正しい）・0（正しくない）・2（自己採点で模範を見た）
export function lectureCheck(st, id, block, g, now = Date.now()) {
  const r = lectureOpen(st, id, now);
  r.checks = { ...(r.checks || {}), [block]: { t: now, g } };
  return r;
}

// ---------------------------------------------------------------- 証明の練習
// 採点の結果から 0〜1 の点数（形式ごと）。order は正しいかどうか、ほかは問ごとの正答の割合、write は自己採点の割合
export function proofScore(fmt, res) {
  if (!res) return 0;
  if (fmt === 'order') return res.correct ? 1 : 0;
  if (fmt === 'write') return res.total ? res.score / res.total : 0;
  const rows = res.rows || [];
  return rows.length ? rows.filter(r => r.correct).length / rows.length : (res.correct ? 1 : 0);
}
export function proofRecord(st, p, res, now = Date.now()) {
  need(st);
  const score = Math.round(proofScore(p.format, res) * 1000) / 1000;
  const detail = p.format === 'order' ? { v: (res.violations || []).length } : p.format === 'write' ? { s: res.score, n: res.total } : { ok: (res.rows || []).filter(r => r.correct).length, n: (res.rows || []).length };
  const rec = { pf: p.id, t: now, fmt: p.format, score, detail, self: p.format === 'write' };
  // 同じ時刻の記録は 1 つ（合わせ方の鍵が（練習・時刻））
  st.proofs = st.proofs.filter(x => !(x.pf === rec.pf && x.t === rec.t));
  st.proofs.push(rec);
  return rec;
}
export const proofHistory = (st, pf) => (st.proofs || []).filter(x => x.pf === pf).sort((a, b) => a.t - b.t);

// ---------------------------------------------------------------- 学習カード（想起の確認）
export function kcardReview(st, id, g, now = Date.now()) {
  need(st);
  const r = review(st.kcards[id], g, now);
  st.kcards[id] = { ...r, g };
  return st.kcards[id];
}
export const kcardDue = (st, id, now = Date.now()) => { const r = (st.kcards || {})[id]; return !!(r && r.reps > 0 && retrievability(r, now) < TARGET_R); };
// 次に確かめる日（R が目標を切る日）。記録が無ければ null
export function kcardNext(st, id) {
  const r = (st.kcards || {})[id];
  if (!r || !r.reps) return null;
  // R(t) = 1 / (1 + t / (9S)) < 0.9  ⇔  t > S 日
  return r.last + r.S * DAY;
}

// ---------------------------------------------------------------- ブックマーク（講義・カード・練習。問題は bookmarks のまま）
export function toggleMark(st, id, now = Date.now()) {
  need(st);
  const on = !((st.marks[id] || {}).on);
  st.marks[id] = { on, t: now };
  return on;
}
export const isMarked = (st, id) => !!((st.marks || {})[id] || {}).on;
export const markedIds = (st) => Object.entries(st.marks || {}).filter(([, v]) => v && v.on).sort((a, b) => b[1].t - a[1].t).map(([k]) => k);

// ---------------------------------------------------------------- 分野の進み具合（4 種を別々に。合成しない）
//   F：{ problemIds, lectureIds, cardIds, proofIds }。st.problems（解いた問題）は今までの記録をそのまま数える
export function fieldProgress(st, F, now = Date.now()) {
  const solved = (F.problemIds || []).filter(id => (st.problems || {})[id] && st.problems[id].n > 0).length;
  const lect = (F.lectureIds || []).map(id => (st.lectures || {})[id]).filter(Boolean);
  const cards = (F.cardIds || []).filter(id => (st.kcards || {})[id] && st.kcards[id].reps > 0);
  const tried = new Set((st.proofs || []).map(x => x.pf));
  const best = new Map();
  for (const x of st.proofs || []) best.set(x.pf, Math.max(best.get(x.pf) || 0, x.score));
  const pIds = F.proofIds || [];
  return {
    problems: { done: solved, total: (F.problemIds || []).length },
    lectures: { done: lect.filter(r => r.done).length, opened: lect.length, total: (F.lectureIds || []).length },
    cards: { done: cards.length, due: cards.filter(id => kcardDue(st, id, now)).length, total: (F.cardIds || []).length },
    proofs: { done: pIds.filter(id => tried.has(id)).length, full: pIds.filter(id => best.get(id) === 1).length, total: pIds.length },
  };
}
export function progressHTML(P) {
  const row = (label, main, sub) => `<div class="rc-prog-i"><span class="rc-prog-l">${esc(label)}</span><span class="rc-prog-v">${main}</span>${sub ? `<span class="rc-prog-s small muted">${sub}</span>` : ''}</div>`;
  return `<div class="rc-prog" aria-label="この分野の進み具合（4 種を別々に数えています）">
    ${row('問題演習', `${P.problems.done} / ${P.problems.total} 問`, '一度でも解いた問題')}
    ${row('講義', `${P.lectures.done} / ${P.lectures.total} 本`, P.lectures.opened > P.lectures.done ? `読みかけ ${P.lectures.opened - P.lectures.done}` : '読み終えた講義')}
    ${row('学習カード', `${P.cards.done} / ${P.cards.total} 枚`, P.cards.due ? `<b>確かめる時期 ${P.cards.due} 枚</b>` : '想起を確かめたカード')}
    ${row('証明の練習', `${P.proofs.done} / ${P.proofs.total} 問`, `満点 ${P.proofs.full} 問`)}
  </div><p class="small muted rc-prog-n">4 つは別々の記録で、1 つの点数にまとめていません。問題演習の習熟・定着度は、今までどおり問題の結果だけで計算しています。</p>`;
}
export function markButtonHTML(on, label = 'ブックマーク') {
  return `<button type="button" class="btn small rc-mark${on ? ' on' : ''}" data-mark aria-pressed="${on}">${on ? '★' : '☆'} ${esc(label)}</button>`;
}
// 想起の確認（カードのページの下）。rec：kcards の記録
export function recallHTML(rec, { due = false, next = null } = {}) {
  const when = next ? new Date(next) : null;
  const fmtD = (d) => `${d.getMonth() + 1}月${d.getDate()}日`;
  return `<section class="rc-recall" aria-label="想起の確認">
    <h2>思い出せるか確かめる</h2>
    <p class="small muted">カードの名前を見て、定義・命題・要点を思い出してから、上の本文と見比べて自分で評価します。評価に合わせて、次に確かめる時期が決まります（問題の復習とは別に数えます）。</p>
    ${rec ? `<p class="small">${due ? '<b>確かめる時期です。</b>' : ''}これまで ${rec.reps} 回・前回 ${esc(['', 'もう一度', '難しかった', 'できた', '簡単'][rec.g] || '')}${when ? `・次は ${fmtD(when)} ごろ` : ''}</p>` : ''}
    <div class="rc-grades" role="group" aria-label="思い出せたか">${[[1, 'もう一度'], [2, '難しかった'], [3, 'できた'], [4, '簡単']].map(([g, l]) => `<button type="button" class="btn small" data-kgrade="${g}">${l}</button>`).join('')}</div>
    <p class="rc-recall-r small" aria-live="polite"></p>
  </section>`;
}
