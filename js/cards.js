// 学習カード：知識体系の記録 1 件を短く示す（カード専用の本文は持たない）。講義の中の定義・定理のパネルも同じ部品
//   docs/design/LEARNING_SYSTEM_DESIGN.md §5・§12-4。HTML の文字列を作る（DOM を使わない）。数式は $…$ のまま出し、表示の側で KaTeX にする。
//   ・「学習カード」は解法カード（content/techniques.json、間隔反復の記録 state.cards）とは別のもの
//   ・定義・定理の本文は知識体系（content/knowledge）のものをそのまま出す。直観は「直観」の印で定義と分ける
//   panelHTML(K, r, show, ctx)：記録の見せ方（definition・statement・proof・failures・examples・card・table）
//   cardPageHTML(K, id, ctx)：1 枚のページ（#card=ID）
//   cardListHTML(K, field, ctx)：分野のカードの一覧（単元ごと）

import { THEOREM_KINDS, ITEM_KINDS, ITEM_ROLES, STEP_ROLES, AREA_NAME } from './kb.js';
import { kbText, reviewBadge, hrefOf } from './kbview.js';

export const FILE_VERSION = '0.34.0';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const cardHref = (id) => `#card=${encodeURIComponent(id)}`;
const FAILURE_KIND = { failure: '仮定が破れる例', misconception: '誤解しやすい点' };

// 記録の種類の名前（カードの印）
export function cardKind(r) {
  if (!r) return '';
  if (r.type === 'concept') return '定義';
  if (r.type === 'theorem') return THEOREM_KINDS[r.kind] || '定理';
  if (r.type === 'comparison') return '比較';
  if (r.type === 'item') {
    if (r.inline) return r.role === 'failure' ? FAILURE_KIND[r.kind === 'misconception' ? 'misconception' : 'failure'] : r.role === 'non-example' ? '例でないもの' : '例';
    return ITEM_KINDS[r.kind] || '例';
  }
  return '';
}
// カードの名前：例・反例（概念・定理の中のもの）は名前を持たないので、親の名前から
export function cardName(K, r) {
  if (!r) return '';
  if (r.type === 'item' && r.inline) { const p = K.resolve(r.parent); return `${p ? p.name : r.parent}の${cardKind(r)}`; }
  return r.name || r.id;
}
const itemText = (r) => r.text || r.statement || '';
const nameLink = (K, r) => `<a class="lx-name" href="${cardHref(r.id)}">${esc(cardName(K, r))}</a>`;

function hypothesesHTML(K, t) {
  return `<p class="lx-sub">仮定</p><ol class="lx-hyp">${(t.hypotheses || []).map(h => `<li><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text, K)}</span></li>`).join('')}</ol>
    <p class="lx-sub">結論</p><p class="lx-concl">${kbText(t.conclusion || '', K)}</p>`;
}
function proofStepsHTML(K, t) {
  const p = t.proof || {}, steps = p.steps || [];
  const name = (id) => { const r = K.resolve(id); return r ? `<a href="${hrefOf(r)}">${esc(r.name)}</a>` : esc(id); };
  return `${t.proofIdea ? `<p class="lx-sub">証明の着想</p><p>${kbText(t.proofIdea, K)}</p>` : ''}
    <ol class="lx-steps">${steps.map(s => `<li><span class="kb-sid">${esc(s.id)}</span><span class="kb-role">${esc(STEP_ROLES[s.role] || '')}</span><p>${kbText(s.text, K)}</p>${s.tex ? `<div class="rx-dm">\\[${esc(s.tex)}\\]</div>` : ''}${(s.uses || []).length || (s.hypotheses || []).length || (s.from || []).length ? `<p class="lx-basis small"><span class="kb-basis-k">根拠</span>${[...(s.from || []), ...(s.hypotheses || [])].map(esc).concat((s.uses || []).map(name)).join('・')}</p>` : ''}</li>`).join('')}</ol>
    <p class="rx-qed" aria-label="証明終わり">□</p>
    <p class="small muted">各段の論理のつながりは自動では確かめていません。段ごとの根拠の詳細は <a href="${hrefOf(t)}">${esc(t.name)}のページ</a> にあります。</p>`;
}
function comparisonTableHTML(K, m) {
  const items = (m.items || []).map(id => K.resolveAny(id));
  // 広い画面は表（観点 × 比べるもの）、狭い画面は比べるものごとに観点を並べる（表が横にはみ出さないように）
  return `<div class="rx-tablewrap lx-cmp-wide"><table class="rx-table lx-cmp"><caption>${esc(m.name)}</caption><thead><tr><th scope="col">観点</th>${items.map((x, i) => `<th scope="col"><a href="${cardHref(m.items[i])}">（${i + 1}）</a> <span class="muted small">${esc(cardKind(x))}</span></th>`).join('')}</tr></thead>
    <tbody>${(m.aspects || []).map(a => `<tr><th scope="row">${esc(a.name)}</th>${m.items.map(id => `<td>${kbText(a.values[id] || '', K)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>

    <div class="lx-cmp-narrow">${m.items.map((id, i) => `<div class="lx-cmp-item"><p class="lx-k"><a href="${cardHref(id)}">（${i + 1}）</a><span class="lx-kind">${esc(cardKind(items[i]))}</span></p><dl>${(m.aspects || []).map(a => `<dt>${esc(a.name)}</dt><dd>${kbText(a.values[id] || '', K)}</dd>`).join('')}</dl></div>`).join('')}</div>
    ${m.summary ? `<p class="lx-cmp-sum">${kbText(m.summary, K)}</p>` : ''}`;
}

// 記録の見せ方。講義の ref ブロックとカードのページで同じものを使う
export function panelHTML(K, r, show = 'card', ctx = {}) {
  const kind = cardKind(r);
  const head = (cls) => `<div class="lx-panel ${cls}" data-ref="${esc(r.id)}"><p class="lx-k"><span class="lx-kind">${esc(kind)}</span>${nameLink(K, r)}</p>`;
  if (r.type === 'concept') {
    if (show === 'examples') {
      const ex = r.examples || [], nx = r.nonExamples || [];
      return `${head('lx-ex')}${ex.length ? `<p class="lx-sub">例</p><ul>${ex.map(x => `<li>${kbText(x.text, K)}${x.id ? ` <a class="small" href="${cardHref(x.id)}">カード ›</a>` : ''}</li>`).join('')}</ul>` : ''}${nx.length ? `<p class="lx-sub">例でないもの</p><ul>${nx.map(x => `<li>${kbText(x.text, K)}${x.id ? ` <a class="small" href="${cardHref(x.id)}">カード ›</a>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
    }
    return `${head('lx-def')}<p>${kbText(r.definition, K)}</p></div>`;
  }
  if (r.type === 'theorem') {
    if (show === 'proof') return `<details class="lx-panel lx-proof" data-ref="${esc(r.id)}"${ctx.openProof ? ' open' : ''}><summary><span class="lx-kind">証明</span>${esc(r.name)}</summary>${proofStepsHTML(K, r)}</details>`;
    if (show === 'failures') {
      const fs = r.failures || [];
      return `${head('lx-fail')}<ul>${fs.map(f => `<li>${f.violates ? `<span class="kb-viol">破れている仮定：${f.violates.map(esc).join('・')}</span>` : `<span class="kb-viol">${esc(FAILURE_KIND[f.kind] || '')}</span>`}${kbText(f.text, K)}${f.id ? ` <a class="small" href="${cardHref(f.id)}">カード ›</a>` : ''}</li>`).join('')}</ul></div>`;
    }
    return `${head('lx-thm')}<p>${kbText(r.statement, K)}</p>${show === 'statement' || show === 'card' ? hypothesesHTML(K, r) : ''}</div>`;
  }
  if (r.type === 'item') {
    const parent = r.inline ? K.resolve(r.parent) : null;
    const of = r.inline ? [] : (r.of || []).map(o => ({ r: K.resolve(o.id), o })).filter(x => x.r);
    const viol = r.inline ? (r.violates || []) : of.flatMap(x => x.o.hypotheses || []);
    return `${head('lx-item')}${viol.length ? `<p><span class="kb-viol">破れている仮定：${viol.map(esc).join('・')}</span></p>` : ''}<p>${kbText(itemText(r), K)}</p>
      <p class="small muted">${parent ? `<a href="${cardHref(parent.id)}">${esc(parent.name)}</a>の${esc(cardKind(r))}` : of.map(x => `<a href="${cardHref(x.r.id)}">${esc(x.r.name)}</a>の${esc(ITEM_ROLES[x.o.role] || '')}`).join('・')}</p></div>`;
  }
  if (r.type === 'comparison') return `<div class="lx-panel lx-cmpw" data-ref="${esc(r.id)}"><p class="lx-k"><span class="lx-kind">比較</span>${nameLink(K, r)}</p>${comparisonTableHTML(K, r)}</div>`;
  return '';
}

// カード 1 枚のページ
export function cardPageHTML(K, id, ctx = {}) {
  const r = K.resolveAny(id);
  if (!r) return '';
  const inb = (kinds) => (ctx.inbound ? ctx.inbound(r.id, kinds) : []);
  const lectures = inb(['lecture_ref']).map(x => x.from).filter((x, i, a) => a.indexOf(x) === i);
  const proofs = (ctx.proofsFor ? ctx.proofsFor(r.id) : []);
  const problems = inb(['problem_link']).map(x => x.from).filter((x, i, a) => a.indexOf(x) === i);
  const parent = r.type === 'item' && r.inline ? K.resolve(r.parent) : null;
  const rec = r.type === 'concept' || r.type === 'theorem' ? r : parent;
  const fields = (r.fields || (parent && parent.fields) || []).map(f => (ctx.fieldName ? ctx.fieldName(f) : f));
  const units = (r.units || []).map(u => (ctx.unitName ? ctx.unitName(u) : u));
  const intu = r.type === 'concept' && r.intuition ? `<aside class="lx-aside lx-a-intuition"><p class="lx-aside-k">直観</p><p>${kbText(r.intuition, K)}</p></aside>` : '';
  const idea = r.type === 'theorem' && r.proofIdea ? `<aside class="lx-aside lx-a-remark"><p class="lx-aside-k">証明の着想</p><p>${kbText(r.proofIdea, K)}</p></aside>` : '';
  const itemsOf = (rec && (r.type === 'concept' || r.type === 'theorem')) ? [...(r.examples || []), ...(r.nonExamples || []), ...(r.failures || [])].filter(x => x.id) : [];
  const row = (href, label, sub = '') => `<a class="lx-prow" href="${href}"><span>${label}</span><span class="muted small">${sub}</span></a>`;
  return `<div class="fade-in lx-card-page" data-card="${esc(r.id)}">
    <a class="back" href="${ctx.back || '#learn'}">‹ ${esc(ctx.backLabel || '学ぶ')}</a>
    <div class="kicker">学習カード・${esc(cardKind(r))}${fields.length ? `・${fields.map(esc).join('・')}` : ''}${units.length ? `・${units.map(esc).join('・')}` : ''}</div>
    <h1>${esc(cardName(K, r))}</h1>
    <p>${reviewBadge(r.type === 'item' && r.inline ? parent : r)}</p>
    ${panelHTML(K, r, r.type === 'comparison' ? 'table' : r.type === 'concept' ? 'definition' : 'card')}
    ${intu}${idea}
    ${itemsOf.length ? `<h2>例・反例のカード</h2><div class="lx-plist">${itemsOf.map(x => { const it = K.resolveAny(x.id); return row(cardHref(x.id), esc(cardKind(it)), ''); }).join('')}</div>` : ''}
    ${lectures.length ? `<h2>このカードを使う講義</h2><div class="lx-plist">${lectures.map(l => row(`#lecture=${encodeURIComponent(l)}`, esc(ctx.lectureTitle ? ctx.lectureTitle(l) : l), '読む ›')).join('')}</div>` : ''}
    ${proofs.length ? `<h2>証明・導出の練習</h2><div class="lx-plist">${proofs.map(p => row(`#proof=${encodeURIComponent(p.id)}`, esc(p.title), `${esc(p.formatName)} ›`)).join('')}</div>` : ''}
    ${problems.length ? `<h2>関連する問題</h2><div class="lx-plist">${problems.map(p => row(`#ids=${encodeURIComponent(p)}`, `<span class="kb-pid">${esc(p)}</span> ${esc(ctx.problemTitle ? ctx.problemTitle(p) : '')}`, '解く ›')).join('')}</div>` : ''}
    <p class="kb-pathlink">${rec ? `<a class="btn small" href="${hrefOf(rec)}">${esc(rec.name)}のページ（前提・証明・関係のすべて）›</a>` : ''}</p>
  </div>`;
}

// 分野のカードの一覧：単元ごと（単元は syllabus の順）。単元を書いていない記録は最後に
export function cardListHTML(K, field, ctx = {}) {
  const recs = [...K.all, ...K.comparisons.values(), ...[...K.items.values()].filter(x => !x.inline)].filter(r => (r.fields || []).includes(field));
  const units = ctx.units || [];
  const groups = units.map(u => ({ name: u.name, id: u.id, recs: recs.filter(r => (r.units || []).includes(u.id)) })).filter(g => g.recs.length);
  const rest = recs.filter(r => !(r.units || []).some(u => units.some(x => x.id === u)));
  if (rest.length) groups.push({ name: '単元をまだ決めていないカード', id: null, recs: rest });
  const order = { concept: 0, theorem: 1, item: 2, comparison: 3 };
  const rowOf = (r) => `<a class="lx-crow" href="${cardHref(r.id)}"><span class="lx-kind">${esc(cardKind(r))}</span><span class="lx-crow-n">${esc(cardName(K, r))}</span>${(r.review || {}).status === 'reviewed' ? '<span class="kb-badge ok small">確認済み</span>' : ''}</a>`;
  return `<div class="fade-in lx-cards">
    <a class="back" href="#learn=${encodeURIComponent(field)}">‹ ${esc(ctx.fieldName ? ctx.fieldName(field) : field)}を学ぶ</a>
    <div class="kicker">学習カード・${esc(ctx.fieldName ? ctx.fieldName(field) : field)}</div>
    <h1>学習カード</h1>
    <p class="small muted">定義・定理・例・反例・比較を 1 枚ずつ。カードの本文は、概念・定理のページと同じ知識体系のデータです（書き写していません）。AI が作成したもので、人が確認したカードには確認者と日付を、それ以外には「人による確認はまだ」と表示しています。</p>
    ${groups.map(g => `<section class="lx-cgroup"><h2>${esc(g.name)}<span class="muted small">（${g.recs.length}）</span></h2>${g.recs.slice().sort((a, b) => order[a.type] - order[b.type]).map(rowOf).join('')}</section>`).join('') || '<p class="muted">この分野のカードはまだありません。</p>'}
  </div>`;
}
export { AREA_NAME };
