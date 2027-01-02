// 数学知識体系の画面：講義ページ（概念・定理）、一覧、知識マップ（4種類）、演習の画面に重ねる説明、問題の画面の概念・定理
//   HTML の文字列を作る（DOM を使わない）。数式は $…$ のまま出し、表示の側で KaTeX にする。
//   docs/design/MATHEMATICAL_LEARNING_DESIGN.md §3・§5。

import { AREAS, AREA_NAME, RELATIONS, CHECK_MODES, PATH_STAGES, PATH_BASIS, learningPath, LINK_USAGE, EVIDENCE_IN, FACT_KINDS, UNREGISTERED_KINDS, PROOF_CHECKS, ODE_VALUED, ODE_FIELDS, proofReport, proofSummary, proofFacts, inheritedUnregistered, THEOREM_KINDS, STATEMENT_CLASSES, STEP_ROLES, LINK_KINDS, LINK_BASIS, GRAPHS,
  relationsOf, prerequisitesOf, nextToLearn, edgesOf, layers, learningOrder, checkedExamples, theoremsAbout, linksFor, linksForProblem, proofRequires } from './kb.js';
import { standaloneBlockHTML } from './rich.js';

export const FILE_VERSION = '0.34.0';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const hrefOf = (r) => (r.type === 'theorem' ? `#theorem=${encodeURIComponent(r.id)}` : `#concept=${encodeURIComponent(r.id)}`);
export const kindLabel = (r) => (r.type === 'theorem' ? THEOREM_KINDS[r.kind] || '定理' : '概念');
export function kbText(s, K) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\{\{([ct]):([a-z0-9.\-]+)\}\}/g, (_, k, id) => {
    const r = K.resolve(id);
    return r ? `<a class="kb-ref" href="${hrefOf(r)}">${esc(r.name)}</a>` : esc(id);
  });
}
export function chip(r, cls = '') { return `<a class="chip kb-chip ${r.type}${cls ? ' ' + cls : ''}" href="${hrefOf(r)}" data-kb="${esc(r.id)}"><span class="kb-k">${kindLabel(r)}</span>${esc(r.name)}</a>`; }
const link = (K, id) => { const x = K.byId.get(id); return x ? `<a href="${hrefOf(x)}">${esc(x.name)}</a>` : esc(id); };
export function reviewBadge(r) {
  const rv = r.review || {}, pv = r.provenance || {};
  return rv.status === 'reviewed'
    ? `<span class="kb-badge ok">${esc(rv.reviewer)} が ${esc(rv.reviewed)} に確認</span>`
    : `<span class="kb-badge draft">${pv.author === 'ai' ? 'AI が作成した下書き' : '下書き'}・人による確認はまだ</span>`;
}
export function verificationText(r) {
  const { checked, total } = checkedExamples(r);
  const cls = STATEMENT_CLASSES[(r.verification || {}).statement] || '';
  return `${esc(cls)}${total ? `<br><span class="small">具体例・反例 ${total} 件のうち ${checked} 件を検算で確かめた（印 ✓検算）。「厳密」は有理数・多項式の厳密な計算、「数値・証明ではない」は浮動小数点で近い値になることを見ただけ</span>` : ''}`;
}
function sourcesHTML(r) {
  const ss = r.sources || [], pv = r.provenance || {};
  return `<h2 id="kb-sec-src">出典・作成者・確認状態</h2><dl class="kb-dl">
    <dt>出典</dt><dd>${ss.length ? `<ul class="kb-src">${ss.map(s => `<li>${esc(s.author ? s.author + '『' + s.title + '』' : s.title)}${s.publisher ? `（${esc(s.publisher)}）` : ''}${s.locator ? `・${esc(s.locator)}` : ''}${s.checked ? '' : ' <span class="muted small">（記述との照合はまだ）</span>'}</li>`).join('')}</ul>` : '<span class="muted">なし</span>'}</dd>
    <dt>作成者</dt><dd>${pv.author === 'ai' ? 'AI' : '人'}（${esc(pv.created || '')}）${pv.method ? `<br><span class="muted small">${esc(pv.method)}</span>` : ''}${r.migratedFrom ? `<br><span class="muted small">旧形式（${esc(r.migratedFrom)}）から読み替えたデータ</span>` : ''}</dd>
    <dt>確認状態</dt><dd>${reviewBadge(r)}</dd>
    <dt>自動での確かめ</dt><dd>${verificationText(r)}</dd>
  </dl>`;
}
const CK_SHORT = { exact: '厳密', points: '有理点で一致', numeric: '数値・証明ではない', 'exact+numeric': '厳密＋数値' };
// 検算の印：厳密な計算か、数値で確かめただけかを書き分ける
function ckBadge(r, id) {
  const c = (r.checks || []).find(x => x.id === id), m = c && c.mode;
  return `<span class="kb-ck${m === 'numeric' ? ' num' : ''}" title="${esc(m ? CHECK_MODES[m] : '検算で確かめた')}">✓検算${m ? `（${esc(CK_SHORT[m])}）` : ''}</span>`;
}
let CUR = null;   // いま描いている項目（検算の種類を引くため）
const ck = (x) => (x.check ? ' ' + ckBadge(CUR, x.check) : '');
function exampleList(items, K, cls = '') {
  return items && items.length ? `<ul class="kb-ex ${cls}">${items.map(x => `<li>${kbText(x.text, K)}${ck(x)}</li>`).join('')}</ul>` : '';
}
// 段・補助命題への移動ボタンの並び（「使う段：S1・S3」など）
const stepJumps = (ids) => ids.map(x => `<button type="button" class="kb-hlink" data-jump="kb-${esc(x)}">${esc(x)}</button>`).join('・');
function statementHTML(K, r) {
  const cps = r.conclusionParts || [], p = r.proof || {}, steps = p.steps || [], lemmas = p.lemmas || [];
  const usesH = (h) => [...lemmas.filter(l => (l.hypotheses || []).includes(h)), ...steps.filter(s => (s.hypotheses || []).includes(h))].map(x => x.id);
  const showsC = (c) => steps.filter(s => (s.shows || []).includes(c)).map(s => s.id);
  const defs = (r.statement_uses || []).map(id => K.byId.get(id)).filter(Boolean);
  return `<section class="kb-thm" aria-label="命題"><p class="kb-def-t">${esc(kindLabel(r))}</p><p>${kbText(r.statement, K)}</p></section>
    ${defs.length ? `<p class="kb-def-t">記号・用語（命題を読むのに使う定義）</p><p class="chips kb-sdefs">${defs.map(x => chip(x)).join('')}</p>` : ''}
    <div class="kb-hc">
    <div class="kb-hc-h"><p class="kb-def-t">仮定（適用条件）</p>
    <ol class="kb-hyp">${(r.hypotheses || []).map(h => { const u = usesH(h.id); return `<li id="kb-${esc(h.id)}"><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text, K)}${u.length ? `<span class="kb-used small">使う段：${stepJumps(u)}</span>` : ''}</span></li>`; }).join('')}</ol></div>
    <div class="kb-hc-c"><p class="kb-def-t">結論</p><p class="kb-concl">${kbText(r.conclusion, K)}</p>
    ${cps.length ? `<ol class="kb-hyp kb-cps">${cps.map(c => { const sh = showsC(c.id); return `<li id="kb-${esc(c.id)}"><span class="kb-hid">${esc(c.id)}</span><span>${kbText(c.text, K)}<span class="kb-used small">${sh.length ? `示す段：${stepJumps(sh)}` : '<span class="kb-nosh">示す段の記録なし</span>'}</span></span></li>`; }).join('')}</ol>` : ''}</div>
    </div>
    ${odeHTML(K, r)}`;
}
// 微分方程式の定理：定義域・値域・初期条件・連続性・リプシッツ条件・存在・一意性の対応表
function odeHTML(K, r) {
  const o = r.ode;
  if (!o) return '';
  const textOf = (ref) => { const h = (r.hypotheses || []).find(x => x.id === ref) || (r.conclusionParts || []).find(x => x.id === ref); return h ? kbText(h.text, K) : ''; };
  const rows = Object.entries(ODE_FIELDS).filter(([k]) => o[k]);
  return `<p class="kb-def-t">方程式の型：${esc(ODE_VALUED[o.valued] || '')}</p>
    ${rows.length ? `<table class="kb-ode"><caption class="small muted">仮定（H）・結論（C）のどれが何に当たるか</caption><tbody>${rows.map(([k, label]) => `<tr><th scope="row">${esc(label)}</th><td><button type="button" class="kb-hlink" data-jump="kb-${esc(o[k])}">${esc(o[k])}</button></td><td>${textOf(o[k])}</td></tr>`).join('')}</tbody></table>` : ''}`;
}
// 証明の構造検査（6 つ）。合格でも「数学的に正しい」とは書かない
const ST_LABEL = { pass: '合格', warn: '警告', fail: '不合格' };
export function proofCheckHTML(K, r) {
  const R = proofReport(r, K), sm = proofSummary(R);
  return `<section class="kb-pchk" aria-label="証明の構造検査">
    <p class="kb-def-t">証明の構造検査（自動）</p>
    <p class="small"><strong>構造検査は、参照・つながりの形・根拠の登録を確かめるだけで、各段の推論が正しいかは確かめていません。</strong>すべて合格でも、証明が数学的に正しいことは保証されません（人による確認はまだ）。</p>
    <table class="kb-pchk-t"><tbody>${Object.entries(PROOF_CHECKS).map(([k, c]) => `<tr class="${R[k].status}" data-check="${k}"><th scope="row">${esc(c.name)}</th><td><span class="kb-st ${R[k].status}">${ST_LABEL[R[k].status]}</span></td><td class="small">${esc(c.desc)}${R[k].msgs.length ? `<ul>${R[k].msgs.map(m => `<li>${kbText(m.replace(/^[a-z]\.[a-z]{2}\.[a-z0-9.\-]+：/, ''), K)}</li>`).join('')}</ul>` : ''}</td></tr>`).join('')}</tbody></table>
    <p class="small muted">合格 ${sm.pass}・警告 ${sm.warn}・不合格 ${sm.fail}。未使用の仮定と未登録の根拠は警告で、証明の誤りとは区別する。</p>
  </section>`;
}
// 証明で使う知識（種類ごと、使う段つき）と、未登録の根拠の警告
export function proofFactsHTML(K, r) {
  const F = proofFacts(K, r), inh = inheritedUnregistered(K, r.id);
  const jumps = (steps) => steps.map(x => `<button type="button" class="kb-hlink" data-jump="kb-${esc(x)}">${esc(x)}</button>`).join(' ');
  const row = (name, steps, extra = '') => `<tr><td>${name}${extra}</td><td class="kb-fsteps">${jumps(steps)}</td></tr>`;
  const sec = (kind, rows) => rows.length ? `<tr class="kb-fk"><th colspan="2" scope="rowgroup">${esc(FACT_KINDS[kind] || '未登録の根拠')}（${rows.length}）</th></tr>${rows.join('')}` : '';
  const body = [
    sec('definition', F.definition.map(x => row(link(K, x.id), x.steps))),
    sec('theorem', F.theorem.map(x => row(link(K, x.id), x.steps, ` <span class="muted small">${esc(kindLabel(K.byId.get(x.id)))}</span>`))),
    sec('identity', F.identity.map(x => row(link(K, x.id), x.steps))),
    sec('local_lemma', F.local_lemma.map(x => row(`<button type="button" class="kb-hlink" data-jump="kb-${esc(x.id)}">${esc(x.id)}</button> ${kbText(x.lemma.statement, K)}`, x.steps))),
  ].join('');
  const warn = F.unregistered.length || inh.length ? `<div class="kb-unreg" role="note">
      ${F.unregistered.length ? `<p><strong>未登録の根拠が ${F.unregistered.length} 件あります。</strong>この証明は、知識体系にまだ登録していない次の事実を使っています。</p>
      <ul>${F.unregistered.map(x => `<li><span class="kb-tag">${esc(UNREGISTERED_KINDS[x.kind] || '')}</span> ${kbText(x.text, K)} <span class="kb-fsteps">${jumps(x.steps)}</span></li>`).join('')}</ul>` : ''}
      ${inh.length ? `<p class="small">証明で使う定理・補題をさかのぼると、さらに ${inh.length} 件の未登録の根拠があります：</p>
      <ul class="small">${inh.map(x => `<li>${link(K, x.via)}：${kbText(x.text, K)}</li>`).join('')}</ul>` : ''}
    </div>` : '<p class="small muted">この証明で使う事実は、さかのぼっても、すべて知識体系に登録されています（推論の正しさとは別）。</p>';
  return `<p class="kb-def-t" id="kb-facts">証明で使う知識</p>
    ${body ? `<table class="kb-facts"><thead><tr><th scope="col">定義・定理・基本公式・補助命題</th><th scope="col">使う段</th></tr></thead><tbody>${body}</tbody></table>` : ''}
    ${warn}
    <p class="small"><a href="#kmap=view:proof,${encodeURIComponent(r.id)}">証明の依存の図で、必要な知識をさかのぼる ›</a></p>`;
}
function lemmasHTML(K, r) {
  const ls = (r.proof || {}).lemmas || [];
  const usedIn = (id) => ((r.proof || {}).steps || []).filter(s => (s.lemmas || []).includes(id)).map(s => s.id);
  return ls.length ? `<p class="kb-def-t">証明の中で使う補助命題</p><ol class="kb-steps kb-lemmas">${ls.map(l => `<li id="kb-${esc(l.id)}" class="kb-step lemma">
      <p class="kb-step-h"><span class="kb-sid">${esc(l.id)}</span><span class="kb-role">補助命題</span>${usedIn(l.id).length ? `<span class="kb-used small">使う段：${stepJumps(usedIn(l.id))}</span>` : ''}</p>
      <p>${kbText(l.statement, K)}</p>
      <p class="small"><span class="kb-basis-k">理由</span>${kbText(l.justification, K)}</p>
      ${basisHTML(K, l)}
      <p class="kb-auto small">自動検証：なし（人が確かめる論理）</p></li>`).join('')}</ol>` : '';
}
const jumpBtn = (id, label) => `<button type="button" class="kb-hlink" data-jump="kb-${esc(id)}">${esc(label || id)}</button>`;
function basisHTML(K, s) {
  const groups = [
    ['前の段', (s.from || []).map(f => jumpBtn(f, f))],
    ['仮定', (s.hypotheses || []).map(h => jumpBtn(h, h))],
    ['補助命題', (s.lemmas || []).map(l => jumpBtn(l, l))],
    ['定義・定理', (s.uses || []).map(u => link(K, u))],
    ['未登録', (s.unregistered || []).map(x => `<span class="kb-unreg-i">${esc(UNREGISTERED_KINDS[x.kind] || '根拠')}：${kbText(x.text, K)}</span>`)],
  ].filter(([, v]) => v.length);
  return groups.length ? `<p class="kb-basis small"><span class="kb-basis-k">根拠</span>${groups.map(([k, v]) => `<span class="kb-bg"><span class="kb-bgk">${k}</span>${v.join('、')}</span>`).join('')}</p>` : '';
}
// 構造化された証明
export function proofHTML(K, r) {
  const p = r.proof || {}, steps = p.steps || [];
  if (!steps.length) return '';
  const legacy = p.structure === 'legacy';
  return `${r.proofIdea ? `<p class="kb-def-t">証明の要点</p><p>${kbText(r.proofIdea, K)}</p>` : ''}
    ${legacy ? '<p class="small muted">旧形式のデータから読み替えた証明です。各段の仮定・前の段とのつながりは整理されていません。</p>' : ''}
    ${proofFactsHTML(K, r)}
    ${lemmasHTML(K, r)}
    <p class="kb-def-t">証明</p>
    <p class="small muted">各段の論理（「…から…が言える」）は自動では確かめていません。根拠に挙げた定理・仮定・前の段と照らして読んでください。</p>
    <p class="small muted">各段の「根拠」はその段で使うもの（前の段・仮定・補助命題・定義と定理）、「示す」は命題の結論のどの部分を示すか、「この段を使う」は後のどの段がこの段の結果を使うかです。</p>
    <ol class="kb-steps">${steps.map(s => { const later = steps.filter(x => (x.from || []).includes(s.id)).map(x => x.id); return `<li id="kb-${esc(s.id)}" class="kb-step ${esc(s.role || '')}">
      <p class="kb-step-h"><span class="kb-sid">${esc(s.id)}</span><span class="kb-role">${esc(STEP_ROLES[s.role] || '')}</span>${(s.shows || []).length ? `<span class="kb-shows">示す：${stepJumps(s.shows)}</span>` : ''}</p>
      <p>${kbText(s.text, K)}</p>${s.tex ? `<div class="rx-dm">\\[${esc(s.tex)}\\]</div>` : ''}
      ${basisHTML(K, s)}${later.length ? `<p class="kb-later small"><span class="kb-basis-k">この段を使う</span>${stepJumps(later)}</p>` : ''}
      ${s.note ? `<p class="kb-note small">補足：${kbText(s.note, K)}</p>` : ''}
      <p class="kb-auto small">${s.check ? `${ckBadge(r, s.check)} この段の計算だけを検算（${esc(s.check)}）で確かめた。論理のつながりは自動では確かめていない` : '自動検証：なし（人が確かめる論理）'}</p>
    </li>`; }).join('')}</ol><p class="rx-qed" aria-label="証明終わり">□</p>
    ${proofCheckHTML(K, r)}`;
}
function figuresHTML(r) {
  const fs = r.figures || [];
  if (!fs.length) return '';
  return fs.map((f, i) => standaloneBlockHTML(f, r.objects || {}, { pfx: `kbf-${r.id.replace(/[^a-z0-9]/g, '')}`, num: i + 1 })).join('');
}
// 問題との関係の確認状態（未確認（AI）・確認済み（人））
export function linkStatusHTML(l) {
  return l.status === 'reviewed' && l.reviewer
    ? `<span class="kb-ls ok" title="人が確認した関係">確認済み（${esc(l.reviewer)}）</span>`
    : `<span class="kb-ls draft" title="AI が解答を読んで付けた関係。人の確認はまだ">未確認（AI）</span>`;
}
// 関係の使われ方・根拠の場所・ほかの種類
export function linkMetaHTML(l, { usage = true } = {}) {
  const parts = [];
  if (l.usage && usage) parts.push(`<span class="kb-lu ${esc(l.usage)}">${esc(LINK_USAGE[l.usage])}</span>`);
  if (l.evidenceIn) parts.push(`<span class="small muted">根拠：${esc(EVIDENCE_IN[l.evidenceIn])}</span>`);
  if ((l.secondaryKinds || []).length) parts.push(`<span class="small muted">ほかに：${l.secondaryKinds.map(k => esc(LINK_KINDS[k])).join('・')}</span>`);
  return parts.join(' ');
}
function problemsHTML(K, r, ctx) {
  const ls = linksFor(K, r.id);
  const ok = ls.filter(l => l.basis === 'solution-read'), cand = ls.filter(l => l.basis !== 'solution-read');
  const rich = (ctx.richUsage && ctx.richUsage.get(r.id)) || [];
  const row = (p, extra = '') => { const th = ctx.problemTitle ? ctx.problemTitle(p) : ''; return `<a class="kb-prow" href="#ids=${esc(p)}"><span class="kb-pid">${esc(p)}</span><span>${esc(th || '')}${extra}</span><span class="muted small">解く ›</span></a>`; };
  let h = '';
  // 使われ方ごとに分ける：解答で使う問題と、問題文に出てくるだけ（解答では確かめていない）・一般化・例/反例の問題を混ぜない。種類は行ごとに
  const kOrder = Object.keys(LINK_KINDS);
  for (const [u, label] of Object.entries(LINK_USAGE)) {
    const g = ok.filter(l => (l.usage || 'uses') === u).sort((a, b) => kOrder.indexOf(a.kind) - kOrder.indexOf(b.kind) || a.problem.localeCompare(b.problem));
    if (g.length) h += `<p class="kb-def-t kb-uh"><span class="kb-lu ${esc(u)}">${esc(label)}</span>（${g.length}）</p><div class="kb-plist" data-usage="${esc(u)}">${g.map(l => row(l.problem, `<br><span class="kb-lk">${esc(LINK_KINDS[l.kind] || '')}</span> <span class="small muted">${esc(l.evidence)}</span> ${linkMetaHTML(l, { usage: false })} ${linkStatusHTML(l)}`)).join('')}</div>`;
  }
  if (cand.length) h += `<p class="kb-def-t">候補（${esc(LINK_BASIS['v1-title-match'])}。題名に名前があるだけで、解答は読んでいない）</p><div class="kb-plist">${cand.map(l => row(l.problem)).join('')}</div>`;
  if (rich.length) h += `<p class="kb-def-t">この${r.type === 'theorem' ? '定理' : '概念'}を使う詳しい解説</p><div class="kb-plist">${rich.map(p => row(p)).join('')}</div>`;
  const nRev = ok.filter(l => l.status === 'reviewed').length;
  return h ? `${h}<p class="small muted">関係は、解答の本文を読んでその${r.type === 'theorem' ? '定理' : '概念'}を使う箇所を確かめたもの。確認済み ${nRev} 件・未確認（AI）${ok.length - nRev} 件。</p>` : '';
}
function techHTML(r, ctx) {
  const ts = (r.techniques || []).map(t => ({ id: t, name: ctx.techName ? ctx.techName(t) : t })).filter(t => t.name);
  return ts.length ? `<h2>関連する解法カード</h2><p class="chips">${ts.map(t => `<a class="chip tech" href="#tech=${esc(t.id)}">${esc(t.name)}</a>`).join('')}</p>` : '';
}
function relationsHTML(K, r) {
  const rows = relationsOf(K, r.id);
  return rows.length ? `<h2 id="kb-sec-rel">関係（すべて）</h2><dl class="kb-dl rel">${rows.map(x => `<dt>${esc(x.label)}</dt><dd class="chips">${x.ids.map(id => chip(K.byId.get(id))).join('')}</dd>`).join('')}</dl>` : '';
}
function prereqHTML(K, r) {
  const learn = prerequisitesOf(K, r.id, 'learn'), math = new Set(prerequisitesOf(K, r.id, 'math'));
  if (!learn.length) return `<p class="small muted">データの上では、前提とする概念・定理はありません。</p>`;
  const direct = new Set(edgesOf(K, 'learn').filter(e => e.from === r.id).map(e => e.to));
  return `<p class="small muted">学ぶ順（前提が先）。太字は直接の前提。「定義」の印は数学的依存（定義・命題を述べるのに必要）、印のないものは証明・学ぶ順のための前提。</p>
    <ol class="kb-pre">${learn.map(id => { const x = K.byId.get(id); return `<li class="${direct.has(id) ? 'direct' : ''}"><a href="${hrefOf(x)}">${esc(x.name)}</a> <span class="muted small">${kindLabel(x)}・${esc(AREA_NAME[x.area])}</span>${math.has(id) ? ' <span class="kb-tag">定義</span>' : ''}</li>`; }).join('')}</ol>
    <p class="small"><a href="#kmap=view:learn,${encodeURIComponent(r.id)}">学ぶ順の図 ›</a>　<a href="#kmap=view:math,${encodeURIComponent(r.id)}">数学的依存の図 ›</a>${r.type === 'theorem' ? `　<a href="#kmap=view:proof,${encodeURIComponent(r.id)}">証明の依存の図 ›</a>` : ''}</p>`;
}
function theoremBrief(K, t) {
  return `<div class="kb-tbrief"><p class="kb-def-t"><a href="${hrefOf(t)}">${esc(t.name)}</a> <span class="muted small">${esc(kindLabel(t))}</span></p><p class="small">${kbText(t.statement, K)}</p></div>`;
}
function nextHTML(K, r) {
  const ns = nextToLearn(K, r.id).map(id => K.byId.get(id));
  return ns.length ? `<p class="chips">${ns.map(x => chip(x)).join('')}</p>` : '<p class="small muted">データの上では、これを直接の前提にする項目はまだありません。</p>';
}
// 講義の形の節：[キー, 見出し, 中身]。中身が空の節は出さない
function lecture(K, r, ctx) {
  CUR = r;
  const isT = r.type === 'theorem';
  const S = [];
  S.push(['intuition', '直観的な説明', r.intuition ? `<p>${kbText(r.intuition, K)}</p>` : '']);
  S.push(['def', isT ? '正確な命題' : '正確な定義', isT ? statementHTML(K, r) : `<section class="kb-def" aria-label="定義"><p class="kb-def-t">定義</p><p>${kbText(r.definition, K)}</p></section>${r.explanation ? `<p>${kbText(r.explanation, K)}</p>` : ''}`]);
  S.push(['examples', '具体例', exampleList(r.examples, K)]);
  if (isT) {
    const fails = (r.failures || []).filter(f => f.violates), mis = (r.failures || []).filter(f => f.kind === 'misconception');
    S.push(['counter', '反例・適用できない例', `${fails.length ? `<ul class="kb-ex non">${fails.map(f => `<li><span class="kb-viol">破れている仮定：${f.violates.map(v => `<button type="button" class="kb-hlink" data-jump="kb-${esc(v)}">${esc(v)}</button>`).join('・')}</span>${kbText(f.text, K)}${ck(f)}</li>`).join('')}</ul>` : ''}${mis.length ? `<p class="kb-def-t">誤解しやすい点</p><ul class="kb-ex mis">${mis.map(f => `<li>${kbText(f.text, K)}${ck(f)}</li>`).join('')}</ul>` : ''}`]);
    const usedT = proofRequires(r).map(id => K.byId.get(id)).filter(x => x && x.type === 'theorem');
    const usedBy = K.theorems.filter(t => proofRequires(t).includes(r.id));
    const directT = new Set(usedT.map(t => t.id));
    const indirectT = prerequisitesOf(K, r.id, 'proof').map(id => K.byId.get(id)).filter(x => x && x.type === 'theorem' && !directT.has(x.id));
    S.push(['theorems', '定理', `${usedT.length ? `<p class="kb-def-t">証明で直接使う定理・補題（${usedT.length}）</p>${usedT.map(t => theoremBrief(K, t)).join('')}` : ''}${indirectT.length ? `<details class="kb-ind kb-indt"><summary class="kb-def-t">さかのぼって使う定理・補題（間接、${indirectT.length}）</summary><p class="small muted">直接使う定理の証明が、さらに使う定理・補題（証明の依存をさかのぼったもの）。</p><p class="chips">${indirectT.map(t => chip(t)).join('')}</p></details>` : ''}${usedBy.length ? `<p class="kb-def-t">この定理を証明で使う定理</p><p class="chips">${usedBy.map(t => chip(t)).join('')}</p>` : ''}`]);
    S.push(['proof', '証明', proofHTML(K, r)]);
  } else {
    S.push(['counter', '反例・当てはまらない例', exampleList(r.nonExamples, K, 'non')]);
    const ts = theoremsAbout(K, r.id).map(id => K.byId.get(id));
    S.push(['theorems', '定理', ts.map(t => theoremBrief(K, t)).join('')]);
    const proved = K.theorems.filter(t => proofRequires(t).includes(r.id));
    S.push(['proof', '証明', proved.length ? `<p class="small">この概念（の定義）を証明で使う定理：</p><p class="chips">${proved.map(t => chip(t)).join('')}</p><p class="small muted">各定理のページに、段ごとの証明があります。</p>` : '']);
  }
  S.push(['figures', '図・グラフ', figuresHTML(r)]);
  S.push(['problems', '関連する問題', problemsHTML(K, r, ctx)]);
  S.push(['next', '次に学ぶ内容', nextHTML(K, r)]);
  return S.filter(([, , body]) => body);
}

export function recordPageHTML(K, id, ctx = {}) {
  const r = K.byId.get(id);
  const secs = lecture(K, r, ctx);
  return `<div class="fade-in kb-page kb-lecture" data-kb-page="${esc(r.id)}">
    <a class="back" href="#kb">‹ 概念・定理の一覧</a>
    <div class="kicker">${esc(AREA_NAME[r.area])}・${esc(r.category || '')}・${kindLabel(r)}</div>
    <h1>${esc(r.name)}</h1>
    ${r.aliases && r.aliases.length ? `<p class="muted small">別名：${r.aliases.map(esc).join('、')}</p>` : ''}
    <p>${reviewBadge(r)}</p>
    <p class="kb-pathlink"><a class="btn small" href="#path=${encodeURIComponent(r.id)}">この${r.type === 'theorem' ? '定理' : '概念'}の学習経路（7 段階）›</a></p>
    <nav class="kb-toc" aria-label="講義の目次"><button type="button" class="kb-toc-i" data-jump="kb-sec-pre">前提知識</button>${secs.map(([k, t], i) => `<button type="button" class="kb-toc-i" data-jump="kb-sec-${k}">${i + 1}. ${esc(t)}</button>`).join('')}<button type="button" class="kb-toc-i" data-jump="kb-sec-src">出典・確認状態</button></nav>
    <h2 id="kb-sec-pre">前提知識</h2>${prereqHTML(K, r)}
    ${secs.map(([k, t, body], i) => `<section class="kb-sec" data-sec="${k}"><h2 id="kb-sec-${k}"><span class="kb-secn">${i + 1}</span>${esc(t)}</h2>${body}</section>`).join('')}
    ${relationsHTML(K, r)}
    ${techHTML(r, ctx)}
    ${sourcesHTML(r)}
  </div>`;
}
export const conceptPageHTML = recordPageHTML;
export const theoremPageHTML = recordPageHTML;

export function kbIndexHTML(K, ctx = {}) {
  const q = (ctx.query || '').trim().toLowerCase();
  const hit = (r) => !q || [r.name, ...(r.aliases || []), r.category, r.id].some(s => String(s || '').toLowerCase().includes(q));
  const nDraft = K.all.filter(r => (r.review || {}).status !== 'reviewed').length;
  const nLinks = K.links.filter(l => l.basis === 'solution-read').length;
  return `<div class="fade-in kb-page kb-index">
    <div class="kicker">数学の知識体系</div>
    <h1>概念・定理</h1>
    <p class="lead">定義・定理と、その前提・証明・関連問題を講義の形で。${K.concepts.length} の概念、${K.theorems.length} の定理、問題との関係 ${nLinks} 件（試作。${nDraft === K.all.length ? 'すべて AI が作成した下書きで、人による確認はまだ' : `${nDraft} 件が未確認`}）。</p>
    <form id="kbform" class="kb-search" role="search"><label for="kbq" class="sr-only">名前で絞り込む</label><input id="kbq" type="search" placeholder="名前で絞り込む（例：固有値、一様収束）" value="${esc(ctx.query || '')}"><button class="btn" type="submit">絞り込む</button></form>
    <p class="chips"><a class="btn small" href="#kmap=view:learn">学ぶ順の図</a> <a class="btn small" href="#kmap=view:math">数学的依存の図</a> <a class="btn small" href="#kmap=view:proof">証明の依存の図</a> <a class="btn small" href="#kmap=view:areas">分野別の全体構造</a></p>
    ${AREAS.map(a => {
      const cs = K.concepts.filter(r => r.area === a.key && hit(r)), ts = K.theorems.filter(r => r.area === a.key && hit(r));
      if (!cs.length && !ts.length) return '';
      const order = learningOrder(K, [...cs, ...ts].map(r => r.id));
      const row = (id) => { const r = K.byId.get(id); return `<a class="kb-row ${r.type}" href="${hrefOf(r)}"><span class="kb-k">${kindLabel(r)}</span><span class="nm">${esc(r.name)}</span><span class="muted small">${esc(r.category || '')}</span></a>`; };
      return `<section class="kb-area" data-area="${a.key}"><h2>${esc(a.name)} <a class="small" href="#kmap=view:learn,area:${a.key}">マップ ›</a></h2><div class="kb-rows">${order.map(row).join('')}</div></section>`;
    }).join('') || '<p class="muted">当てはまる概念・定理はありません。</p>'}
  </div>`;
}

export function kbSummaryHTML(K, id) {
  const r = K.resolve(id);
  if (!r) return '';
  const pre = edgesOf(K, 'learn').filter(e => e.from === r.id).map(e => K.byId.get(e.to)).filter(Boolean);
  const body = r.type === 'concept'
    ? `<p class="kb-def-t">定義</p><p>${kbText(r.definition, K)}</p>${r.intuition ? `<p class="small">${kbText(r.intuition, K)}</p>` : ''}`
    : `${r.intuition ? `<p class="small">${kbText(r.intuition, K)}</p>` : ''}<p class="kb-def-t">仮定</p><ol class="kb-hyp">${(r.hypotheses || []).map(h => `<li><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text, K)}</span></li>`).join('')}</ol><p class="kb-def-t">結論</p><p>${kbText(r.conclusion, K)}</p>`;
  return `<div class="kb-sum" data-kb="${esc(r.id)}"><p class="kicker">${esc(AREA_NAME[r.area])}・${kindLabel(r)}</p><h2 id="kbsheet-t">${esc(r.name)}</h2>${reviewBadge(r)}${body}
    ${pre.length ? `<p class="kb-def-t">前提</p><p class="chips">${pre.map(x => `<button type="button" class="chip kb-chip ${x.type}" data-kb="${esc(x.id)}"><span class="kb-k">${kindLabel(x)}</span>${esc(x.name)}</button>`).join('')}</p>` : ''}
    <p><a class="btn small" href="${hrefOf(r)}" target="_blank" rel="noopener">講義のページを新しいタブで開く</a> <a class="btn small" href="#path=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">学習経路</a></p></div>`;
}
const USAGE_SHORT = { states: '問題文', generalizes: '一般化', illustrates: '例・反例' };
// 問題の画面：この問題に関係する概念・定理（解答の本文を読んで確かめた関係だけ）
export function problemKBHTML(K, pid) {
  const ls = linksForProblem(K, pid);
  if (!ls.length) return '';
  const nRev = ls.filter(l => l.status === 'reviewed').length;
  return `<div class="kb-pkb"><p class="small muted">この問題に関係する概念・定理（押すと説明。${nRev === ls.length ? '人が確認した関係' : nRev ? `確認済み ${nRev} 件・未確認（AI）${ls.length - nRev} 件` : 'AI が解答を読んで付けた関係で、人の確認はまだ'}）</p><p class="chips">${ls.map(l => { const r = K.resolve(l.target); const rev = l.status === 'reviewed' && l.reviewer; return `<button type="button" class="chip kb-chip ${r.type} ${rev ? 'reviewed' : 'draft'}" data-kb="${esc(r.id)}" data-status="${rev ? 'reviewed' : 'draft'}" data-usage="${esc(l.usage || 'uses')}" title="${esc(l.evidence)}（${esc(LINK_USAGE[l.usage || 'uses'])}。${rev ? `確認済み：${esc(l.reviewer)}` : '未確認（AI）'}）"><span class="kb-k">${esc(LINK_KINDS[l.kind] || '')}</span>${esc(r.name)}${l.usage && l.usage !== 'uses' ? ` <span class="kb-cu">${esc(USAGE_SHORT[l.usage] || '')}</span>` : ''}${rev ? ' <span class="kb-ls ok">確認済み</span>' : ''}</button>`; }).join('')}</p>${ls.some(l => l.usage && l.usage !== 'uses') ? `<p class="small muted">印のないものは解答で使う。${[...new Set(ls.filter(l => l.usage && l.usage !== 'uses').map(l => l.usage))].map(u => `「${esc(USAGE_SHORT[u])}」は${esc(LINK_USAGE[u])}`).join('。')}。</p>` : ''}</div>`;
}

// ---------------------------------------------------------------- 知識マップ
export const MAP_VIEWS = { learn: '学ぶ順', math: '数学的依存', proof: '証明の依存', areas: '分野別の全体構造' };
export function mapIds(K, arg = '') {
  const parts = String(arg || '').split(',').map(s => s.trim()).filter(Boolean);
  let view = 'learn', area = null, id = null;
  for (const p of parts) {
    if (p.startsWith('view:')) view = MAP_VIEWS[p.slice(5)] ? p.slice(5) : 'learn';
    else if (p.startsWith('area:')) area = p.slice(5);
    else id = p;
  }
  if (view === 'areas') return { view, ids: K.all.map(r => r.id), focus: null, area: null, title: MAP_VIEWS.areas };
  if (id) {
    const r = K.resolve(id);
    if (!r) return { view, ids: [], focus: null, area, title: '' };
    const after = edgesOf(K, view).filter(e => e.to === r.id).map(e => e.from);
    return { view, ids: [...new Set([...prerequisitesOf(K, r.id, view), r.id, ...after])], focus: r.id, area: null, title: r.name };
  }
  let ids = K.all.map(r => r.id);
  if (view === 'proof') { const es = edgesOf(K, 'proof'); const s = new Set(es.flatMap(e => [e.from, e.to])); ids = ids.filter(x => s.has(x) || K.byId.get(x).type === 'theorem'); }
  if (area) ids = ids.filter(x => K.byId.get(x).area === area);
  return { view, ids, focus: null, area, title: area ? AREA_NAME[area] || area : 'すべて' };
}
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
  defines: { label: '定義に使う', dash: '', cls: 'def' },
  statement_uses: { label: '命題に使う定義', dash: '', cls: 'stu' },
  proof_requires: { label: '証明で使う', dash: '6 3', cls: 'prf' },
  learning_prerequisite: { label: '先に学ぶとよい', dash: '2 3', cls: 'lrn' },
  extends: { label: '発展させた', dash: '9 3 2 3', cls: 'ext' },
  special_case_of: { label: '特殊な場合（分類。配置には使わない）', dash: '1 4', cls: 'spc' },
};
export function knowledgeMapSVG(K, ids, { focus = null, view = 'learn' } = {}) {
  const set = new Set(ids);
  const L = layers(K, ids, view);
  const nLayers = Math.max(0, ...[...L.values()]) + 1;
  const rows = Array.from({ length: nLayers }, () => []);
  const areaIdx = Object.fromEntries(AREAS.map((a, i) => [a.key, i]));
  for (const id of [...set].sort((a, b) => areaIdx[K.byId.get(a).area] - areaIdx[K.byId.get(b).area] || a.localeCompare(b))) rows[L.get(id)].push(id);
  const edges = edgesOf(K, view).filter(e => set.has(e.from) && set.has(e.to));
  const extra = view === 'math' ? edgesOf(K, 'class').filter(e => set.has(e.from) && set.has(e.to)) : [];
  const pos = new Map();
  const place = () => rows.forEach(row => row.forEach((id, i) => pos.set(id, i - (row.length - 1) / 2)));
  place();
  const nb = (id, dir) => edges.filter(e => (dir === 'up' ? e.from === id : e.to === id)).map(e => (dir === 'up' ? e.to : e.from));
  for (let it = 0; it < 4; it++) {
    for (const [k, row] of rows.entries()) { if (k === 0) continue; const bc = (id) => { const ns = nb(id, 'up'); return ns.length ? ns.reduce((s, x) => s + pos.get(x), 0) / ns.length : pos.get(id); }; row.sort((a, b) => bc(a) - bc(b)); place(); }
    for (let k = rows.length - 2; k >= 0; k--) { const row = rows[k]; const bc = (id) => { const ns = nb(id, 'down'); return ns.length ? ns.reduce((s, x) => s + pos.get(x), 0) / ns.length : pos.get(id); }; row.sort((a, b) => bc(a) - bc(b)); place(); }
  }
  // 層が横に長いときは、8 個ずつの段に折り返す（同じ層の中には辺がないので、向きは上から下のまま）
  const PER = 8, NW = 156, NH = 44, GX = 18, GY = 58, GS = 22, PAD = 16;
  const bands = rows.map(row => { const out = []; for (let i = 0; i < row.length; i += PER) out.push(row.slice(i, i + PER)); return out.length ? out : [[]]; });
  const maxRow = Math.max(1, ...rows.map(r => Math.min(PER, r.length)));
  const W = PAD * 2 + maxRow * NW + (maxRow - 1) * GX;
  const xy = new Map();
  let y = PAD;
  bands.forEach((subs, k) => {
    subs.forEach((sub, j) => { const rw = sub.length * NW + (sub.length - 1) * GX; const x0 = (W - rw) / 2; sub.forEach((id, i) => xy.set(id, { x: x0 + i * (NW + GX), y })); y += NH + (j < subs.length - 1 ? GS : 0); });
    y += GY;
  });
  const H = y - GY + PAD + 8;
  const r2 = (v) => Math.round(v * 10) / 10;
  const verb = { defines: 'を定義に使う', statement_uses: 'を命題に使う', proof_requires: 'を証明で使う', learning_prerequisite: 'を先に学ぶとよい', extends: 'を発展させた', special_case_of: 'の特殊な場合' };
  let body = '';
  for (const e of [...edges, ...extra]) {
    const a = xy.get(e.to), b = xy.get(e.from), st = MAP_EDGE_STYLES[e.type] || MAP_EDGE_STYLES.defines;
    const up = L.get(e.to) < L.get(e.from);
    const x1 = a.x + NW / 2, y1 = up ? a.y + NH : a.y + NH / 2, x2 = b.x + NW / 2, y2 = up ? b.y - 2 : b.y + NH / 2;
    const my = (y1 + y2) / 2;
    const hi = focus && (e.from === focus || e.to === focus) ? ' hi' : '';
    body += `<path class="kbm-e ${st.cls}${hi}" d="M${r2(x1)} ${r2(y1)}C${r2(x1)} ${r2(my)} ${r2(x2)} ${r2(my)} ${r2(x2)} ${r2(y2)}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''} marker-end="url(#kbm-a)"><title>${esc(K.byId.get(e.from).name)} は ${esc(K.byId.get(e.to).name)} ${verb[e.type] || 'に依存する'}</title></path>`;
  }
  for (const [id, p] of xy) {
    const r = K.byId.get(id), lines = wrapName(r.name);
    body += `<a href="${hrefOf(r)}" class="kbm-n ${r.type}${id === focus ? ' focus' : ''}" data-id="${esc(id)}"><title>${esc(kindLabel(r))}：${esc(r.name)}（${esc(AREA_NAME[r.area])}）</title>`
      + `<rect x="${r2(p.x)}" y="${r2(p.y)}" width="${NW}" height="${NH}" rx="${r.type === 'concept' ? 10 : 2}"/>`
      + (r.type === 'theorem' ? `<rect class="inner" x="${r2(p.x + 3)}" y="${r2(p.y + 3)}" width="${NW - 6}" height="${NH - 6}" rx="1"/>` : '')
      + lines.map((ln, i) => `<text x="${r2(p.x + NW / 2)}" y="${r2(p.y + NH / 2 + (i - (lines.length - 1) / 2) * 15 + 4)}" text-anchor="middle">${esc(ln)}</text>`).join('')
      + `<text class="kbm-area" x="${r2(p.x + 6)}" y="${r2(p.y + 10)}">${esc(r.area)}</text></a>`;
  }
  const svg = `<svg class="kbm" viewBox="0 0 ${r2(W)} ${r2(H)}" width="${r2(W)}" height="${r2(H)}" role="group" aria-label="知識マップ（${esc(GRAPHS[view] ? GRAPHS[view].name : view)}）：${set.size} 個の概念・定理と ${edges.length} 本の関係" xmlns="http://www.w3.org/2000/svg">`
    + `<defs><marker id="kbm-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="kbm-ah"/></marker></defs>${body}</svg>`;
  return { svg, layers: rows, edges, extra, positions: xy, width: W, height: H };
}
export function areaStructure(K) {
  const count = Object.fromEntries(AREAS.map(a => [a.key, { concepts: 0, theorems: 0, inner: 0 }]));
  for (const r of K.all) count[r.area][r.type === 'theorem' ? 'theorems' : 'concepts']++;
  const cross = new Map();
  for (const e of edgesOf(K, 'learn')) {
    const a = K.byId.get(e.to).area, b = K.byId.get(e.from).area;
    if (a === b) count[a].inner++;
    else cross.set(`${a}>${b}`, (cross.get(`${a}>${b}`) || 0) + 1);
  }
  return { count, cross: [...cross].map(([k, n]) => ({ from: k.split('>')[0], to: k.split('>')[1], n })) };
}
export function areaMapSVG(K) {
  const st = areaStructure(K);
  const W = 640, H = 380, BW = 190, BH = 96;
  const at = { an: { x: 40, y: 30 }, sr: { x: 410, y: 30 }, la: { x: 40, y: 250 }, de: { x: 410, y: 250 } };
  let body = '';
  for (const e of st.cross) {
    const a = at[e.from], b = at[e.to];
    const x1 = a.x + BW / 2, y1 = a.y + BH / 2, x2 = b.x + BW / 2, y2 = b.y + BH / 2;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const off = 10, ox = -uy * off, oy = ux * off;
    const sx = x1 + ux * 70 + ox, sy = y1 + uy * 60 + oy, ex = x2 - ux * 70 + ox, ey = y2 - uy * 60 + oy;
    body += `<line class="kbm-e area" x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke-width="${Math.min(6, 1 + e.n / 2).toFixed(1)}" marker-end="url(#kbm-a)"><title>${esc(AREA_NAME[e.to])} は ${esc(AREA_NAME[e.from])} の項目を ${e.n} 回前提にする</title></line>`
      + `<text class="kbm-cnt" x="${((sx + ex) / 2 + ox * 1.2).toFixed(1)}" y="${((sy + ey) / 2 + oy * 1.2 + 4).toFixed(1)}" text-anchor="middle">${e.n}</text>`;
  }
  for (const a of AREAS) {
    const p = at[a.key], c = st.count[a.key];
    body += `<a href="#kmap=view:learn,area:${a.key}" class="kbm-n area"><title>${esc(a.name)}：概念 ${c.concepts}・定理 ${c.theorems}（分野の中の依存 ${c.inner} 本）</title><rect x="${p.x}" y="${p.y}" width="${BW}" height="${BH}" rx="12"/>`
      + `<text x="${p.x + BW / 2}" y="${p.y + 34}" text-anchor="middle" class="kbm-an">${esc(a.name)}</text><text x="${p.x + BW / 2}" y="${p.y + 58}" text-anchor="middle">概念 ${c.concepts}・定理 ${c.theorems}</text><text x="${p.x + BW / 2}" y="${p.y + 78}" text-anchor="middle" class="kbm-area">分野の中の依存 ${c.inner} 本</text></a>`;
  }
  const svg = `<svg class="kbm" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="分野別の全体構造：4分野と、分野をまたぐ依存の本数" xmlns="http://www.w3.org/2000/svg"><defs><marker id="kbm-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="kbm-ah"/></marker></defs>${body}</svg>`;
  return { svg, ...st };
}
export function mapLegendHTML(view = 'learn') {
  const sw = (st) => `<svg class="kbm-sw" viewBox="0 0 40 12" aria-hidden="true"><path class="kbm-e ${st.cls}" d="M2 6L34 6"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}/><path d="M32 2L38 6L32 10" class="kbm-e ${st.cls}" fill="none"/></svg>`;
  const kinds = { learn: ['defines', 'statement_uses', 'proof_requires', 'learning_prerequisite', 'extends'], math: ['defines', 'statement_uses', 'special_case_of'], proof: ['proof_requires'], areas: [] }[view] || [];
  return `<ul class="kbm-legend"><li><svg class="kbm-sw" viewBox="0 0 40 16" aria-hidden="true"><rect x="2" y="2" width="36" height="12" rx="5" class="kbm-swn concept"/></svg>概念（角の丸い枠）</li><li><svg class="kbm-sw" viewBox="0 0 40 16" aria-hidden="true"><rect x="2" y="2" width="36" height="12" rx="1" class="kbm-swn theorem"/><rect x="4" y="4" width="32" height="8" rx="1" class="kbm-swn theorem"/></svg>定理（二重の枠）</li>${kinds.map(k => `<li>${sw(MAP_EDGE_STYLES[k])}${esc(MAP_EDGE_STYLES[k].label)}</li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------- 学習経路（7 段階を 1 つずつ）
const BASIS_CLS = { target: 'tgt', statement: 'math', math: 'math', indirect: 'ind', recommended: 'rec', about: 'about', proof: 'prf', link: 'lnk', application: 'app', generalization: 'gen' };
const LEVEL_NAME = ['基礎', '標準', '演習', '院試', '院試難関'];
export function learningPathHTML(K, id, ctx = {}) {
  const P = learningPath(K, id, ctx);
  if (!P) return '';
  const r = K.byId.get(P.target);
  const nm = (x) => esc(K.byId.get(x).name);
  const forText = (ids) => !ids || !ids.length ? '' : `${ids.slice(0, 2).map(nm).join('・')}${ids.length > 2 ? ` ほか ${ids.length - 2}` : ''}`;
  const lvText = (x) => x.unrated ? '<span class="kb-lv none">難易度なし</span>' : `<span class="kb-lv" title="問題を作ったときに付けた難易度（人の確認はまだ）">難易度 ${x.level}${LEVEL_NAME[x.level] ? `（${LEVEL_NAME[x.level]}）` : ''}・作成時の値</span>`;
  const item = (x, inGroup = false) => {
    if (x.problem) {
      const t = K.byId.get(x.target);
      return `<li class="kb-pi"><a class="kb-prow" href="#ids=${esc(x.problem)}"><span class="kb-pid">${esc(x.problem)}</span><span>${esc(ctx.problemTitle ? ctx.problemTitle(x.problem) : '')}<br><span class="small muted">${esc(LINK_KINDS[x.kind] || '')}：${esc(t.name)}。${esc(x.evidence)}</span></span><span class="muted small">解く ›</span></a>${lvText(x)} ${linkMetaHTML(x)} ${linkStatusHTML(x)}${x.basis === 'generalization' ? ' <span class="kb-pb gen">一般化を扱う問題</span>' : ''}</li>`;
    }
    const y = K.byId.get(x.id);
    let sub = '';
    if (x.proofOf) sub = `この定理の証明を読む${x.deeper ? `（証明の依存をさかのぼると定理・補題 ${x.deeper} 件）` : ''}`;
    else if (x.direct) sub = `${forText(x.for)}の証明が直接使う${x.deeper ? `。この定理の証明はさらに ${x.deeper} 件の定理・補題に依存（図で確認）` : ''}`;
    else if (x.basis === 'math' && x.for && x.for.some(f => f !== P.target)) sub = `${forText(x.for.filter(f => f !== P.target))}の命題に必要`;
    else if (x.basis === 'proof' && x.for && x.for.length && !(inGroup && x.for.every(f => f === P.target))) sub = `${forText(x.for)}の証明（とそこで使う定理の命題）を読むのに必要`;
    else if (x.basis === 'application' && x.extra && x.extra.length) sub = `追加で要る定義：${x.extra.map(nm).join('・')}`;
    else if (x.basis === 'indirect' && x.via && x.via.length) sub = `<span class="kb-via">必要になる経路：${x.via.map(nm).join(' → ')} → この定義</span>`;
    return `<li class="kb-pi"><a href="${hrefOf(y)}">${esc(y.name)}</a> <span class="muted small">${esc(kindLabel(y))}</span>
      ${inGroup ? '' : `<span class="kb-pb ${BASIS_CLS[x.basis] || ''}">${esc(PATH_BASIS[x.basis] || '')}</span>`}${x.direct ? ' <span class="kb-pb dir">直接</span>' : ''}${sub ? ` <span class="small muted">${sub}</span>` : ''}
      ${y.intuition && (x.basis === 'target' || x.basis === 'statement') && P.stages[0].items.includes(x) ? `<p class="small">${kbText(y.intuition, K)}</p>` : ''}</li>`;
  };
  const groups = (items) => {   // 定義の習得：根拠ごとに見出しを分ける（数学的依存と学ぶ順の推奨を混ぜない）
    const order = [['math', '数学的に必要（定義・命題の依存）'], ['proof', '証明を読むのに必要'], ['indirect', '間接に必要（証明で使う定理の証明を、さらにさかのぼると要る。開くと経路を表示）'], ['recommended', '推奨（学ぶ順の関係だけ。依存関係では必要でない）'], ['target', '目標の定義']];
    return order.map(([b, label]) => {
      const g = items.filter(x => (b === 'math' ? ['math', 'statement'] : [b]).includes(x.basis));
      if (!g.length) return '';
      const body = `<ol class="kb-pitems">${g.map(x => item(x, true)).join('')}</ol>`;
      const head = `<span class="kb-pb ${BASIS_CLS[b]}">${esc(label)}</span>（${g.length}）`;
      return b === 'indirect' ? `<details class="kb-ind"><summary class="kb-def-t">${head}</summary>${body}</details>` : `<p class="kb-def-t">${head}</p>${body}`;
    }).join('');
  };
  const empty = { example: 'この項目に結びついた例題（定義の理解・概念の理解・計算）は、まだありません。', exercise: 'この項目に結びついた演習問題（定理の適用・証明・反例）は、まだありません。' };
  return `<div class="fade-in kb-page kb-pathpage" data-path="${esc(r.id)}">
    <a class="back" href="${hrefOf(r)}">‹ ${esc(r.name)}</a>
    <div class="kicker">学習経路・${esc(AREA_NAME[r.area])}</div>
    <h1>${esc(r.name)}の学習経路</h1>
    <p class="small">知識体系のデータ（関係・証明の依存・問題との関係）から作った順序です。<span class="kb-pb math">数学的に必要</span>・<span class="kb-pb prf">証明を読むのに必要</span>は依存関係、<span class="kb-pb rec">推奨（学ぶ順）</span>は学ぶ順の提案で、区別して表示します。項目・関係はすべて AI が作成し、人の確認はまだです。</p>
    <ol class="kb-steps-nav" role="tablist" aria-label="学習経路の段階">${P.stages.map((s, i) => `<li><button type="button" role="tab" class="kb-stage-t" data-stage="${i}" aria-selected="${i === 0}" aria-controls="kb-stage-${i}"><span class="kb-secn">${i + 1}</span>${esc(s.name)}<span class="kb-cnt">${s.items.length}</span></button></li>`).join('')}</ol>
    ${P.stages.map((s, i) => `<section class="kb-stage" id="kb-stage-${i}" role="tabpanel" data-key="${s.key}" ${i ? 'hidden' : ''}>
      <h2><span class="kb-secn">${i + 1}</span>${esc(s.name)}</h2>
      ${s.key === 'definition' && s.items.length ? `<p class="small muted">前提が先の順。グループの中も、前提の項目が先です。</p>${groups(s.items)}` : s.items.length ? `<ol class="kb-pitems">${s.items.map(item).join('')}</ol>` : `<p class="small muted">${esc(empty[s.key] || 'この段階に当たる項目は、データにはありません。')}</p>`}
      ${['example', 'exercise'].includes(s.key) && s.items.length ? '<p class="small muted">難易度は問題を作ったときに付けた値（0 基礎〜4 院試難関、人の確認はまだ）の低い順。値の無い問題は最後に置きます。</p>' : ''}
      ${s.key === 'proof' ? `<p class="small"><a href="#kmap=view:proof,${encodeURIComponent(r.type === 'theorem' ? r.id : (P.stages[2].items[0] || {}).id || r.id)}">証明の依存をさかのぼった全体（図）›</a></p>` : ''}
      ${s.key === 'definition' ? `<p class="small"><a href="#kmap=view:math,${encodeURIComponent(r.id)}">数学的依存の図 ›</a>　<a href="#kmap=view:learn,${encodeURIComponent(r.id)}">学ぶ順の図 ›</a></p>` : ''}
      <p class="kb-stage-nav">${i ? `<button type="button" class="btn small" data-stage="${i - 1}">‹ ${esc(P.stages[i - 1].name)}</button>` : ''} ${i < P.stages.length - 1 ? `<button type="button" class="btn small primary" data-stage="${i + 1}">${esc(P.stages[i + 1].name)} ›</button>` : ''}</p>
    </section>`).join('')}
  </div>`;
}
