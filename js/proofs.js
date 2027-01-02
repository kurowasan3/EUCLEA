// 証明・導出の練習（euclea.proof/1）：検査・出題・採点・表示
//   docs/design/LEARNING_SYSTEM_DESIGN.md §8・§11-4。DOM を使わない（node のテストで同じ採点をする）。
//   ・段は知識体系の定理の証明から読む（書き写さない）。正解もデータに重ねて書かず、証明の構造から決める：
//       order（段の並べ替え）     … 各段の「前の段（from）」がすべてその段より前にある並びはどれも正解（模範の並び 1 つと比べない）
//       justify（根拠の選択）     … 選んだ定理が、その段の根拠（uses）に挙がっていれば正解
//       hypothesis（仮定の必要性）… 外した仮定（drop）を破り、結論も成り立たない例（failures の violates に drop がある例）がすべて正解
//   ・練習を作ったときの証明の構造を basis（指紋）として持ち、定理の証明が変わったら検査で止める（採点の根拠が変わるので、人が見直す）
//   ・blank・write・flaw は設計だけ（§8-2）。まだ作らない

import { orderReadiness, reviewOf, contentBasis } from './kb.js';

export const FILE_VERSION = '0.34.0';

export const PROOF_SCHEMA = 'euclea.proof/1';
export const PROOF_FORMATS = { order: '段の並べ替え', justify: '根拠の選択', hypothesis: '仮定の必要性' };
export const RESERVED_FORMATS = { blank: '空欄補充', write: '自力で記述', flaw: '誤りの発見' };
export const PDIFF = { 1: '型どおり', 2: '補題・根拠の選択が要る', 3: '構成が要る' };
const PF_ID = /^pf\.(an|sr|la|de)\.[a-z0-9][a-z0-9-]*\.(order|justify|hypothesis|blank|write|flaw)$/;
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// 証明の構造の指紋（段の ID・前の段・根拠・使う仮定）。並べ替え・根拠の採点はこれだけに依存する
export function proofBasis(t) {
  const steps = ((t && t.proof && t.proof.steps) || []).map(s => [s.id, (s.from || []).join(','), (s.uses || []).join(','), (s.hypotheses || []).join(',')].join('|'));
  const fails = ((t && t.failures) || []).map(f => [f.id || '', (f.violates || []).join(','), f.kind || ''].join('|'));
  const s = `${steps.join(';')}#${fails.join(';')}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
// 定理の証明の段で、根拠（uses）に定理を挙げているもの
const theoremUses = (K, s) => (s.uses || []).map(u => K.resolve(u)).filter(r => r && r.type === 'theorem').map(r => r.id);
// 仮定の必要性の選択肢：定理の failures（id のあるもの）と、独立した例・反例で of にこの定理があるもの
function hypothesisItems(K, t) {
  const out = [];
  for (const f of t.failures || []) if (f.id) out.push({ id: f.id, text: f.text, violates: f.violates || [], kind: f.kind || null });
  for (const x of K.items ? K.items.values() : []) {
    if (x.inline) continue;
    const o = (x.of || []).find(y => y.id === t.id);
    if (o) out.push({ id: x.id, text: x.statement, violates: o.role === 'violates' ? o.hypotheses || [] : [], kind: o.role === 'violates' ? null : 'misconception' });
  }
  return out;
}
const correctHypothesis = (K, t, drop) => hypothesisItems(K, t).filter(x => x.violates.includes(drop) && x.kind !== 'misconception').map(x => x.id);

export function validateProof(p, ctx = {}) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  const K = ctx.kb;
  const at = (p && p.id) || '(id なし)';
  if (!p || typeof p !== 'object') return { ok: false, errors: ['練習がありません'], warnings };
  if (!PF_ID.test(p.id || '')) E(`${at}：id の形が正しくありません（pf.＋分野＋定理の名前＋.形式）`);
  if (!['proof', 'derivation'].includes(p.kind)) E(`${at}：kind は proof か derivation`);
  if (RESERVED_FORMATS[p.format]) E(`${at}：形式「${p.format}」（${RESERVED_FORMATS[p.format]}）はまだ作っていません`);
  else if (!PROOF_FORMATS[p.format]) E(`${at}：format は ${Object.keys(PROOF_FORMATS).join('・')}`);
  else if (p.id && !p.id.endsWith('.' + p.format)) E(`${at}：id の末尾が形式（${p.format}）と違います`);
  if (![1, 2, 3].includes(p.pdiff)) E(`${at}：pdiff（証明の難易度）は 1・2・3`);
  if (!p.prompt) W(`${at}：prompt（問いの文）がありません`);
  const t = K ? K.resolve(p.theorem) : null;
  if (!t || t.type !== 'theorem') { E(`${at}：theorem「${p.theorem}」が知識体系の定理にありません`); }
  else {
    if (t.id !== p.theorem) E(`${at}：theorem は今の ID（${t.id}）で書きます`);
    if (p.id && p.id.split('.')[2] !== t.id.split('.')[2]) E(`${at}：id の定理の部分が theorem（${t.id}）と違います`);
    if (![...(t.fields || []), ...(t.relatedFields || [])].includes(p.field)) E(`${at}：field（${p.field}）が定理の分野にありません`);
    if (p.basis !== proofBasis(t)) E(`${at}：定理 ${t.id} の証明の構造が、練習を作ったときと変わりました（basis ${p.basis} → ${proofBasis(t)}）。採点の根拠が変わるので、練習を見直してから basis を更新します`);
    const steps = (t.proof && t.proof.steps) || [], sid = new Set(steps.map(s => s.id));
    if (p.format === 'order') {
      const rd = orderReadiness(t);
      if (!rd.eligible) E(`${at}：並べ替えに使えません（段が 3 未満か、段の番号を含む段に display がない：${rd.missing.join('・')}）`);
      for (const g of p.given || []) if (!sid.has(g)) E(`${at}：given の「${g}」が証明の段にありません`);
      if ((p.given || []).length >= steps.length - 1) E(`${at}：given が多すぎて、並べる段が残りません`);
    }
    if (p.format === 'justify') {
      if (!Array.isArray(p.targets) || !p.targets.length) E(`${at}：targets（根拠を問う段）がありません`);
      for (const x of p.targets || []) {
        const s = steps.find(y => y.id === x);
        if (!s) { E(`${at}：targets の「${x}」が証明の段にありません`); continue; }
        if (!theoremUses(K, s).length) E(`${at}：段 ${x} の根拠に定理がありません（定義だけの段は問えない）`);
      }
      if (!Array.isArray(p.options) || p.options.length < 3) E(`${at}：options（選択肢の定理）は 3 つ以上`);
      for (const o of p.options || []) { const r = K.resolve(o); if (!r || r.type !== 'theorem') E(`${at}：選択肢「${o}」が知識体系の定理にありません`); }
      if (new Set(p.options || []).size !== (p.options || []).length) E(`${at}：選択肢が重複しています`);
      for (const x of p.targets || []) { const s = steps.find(y => y.id === x); if (s && !theoremUses(K, s).some(u => (p.options || []).includes(u))) E(`${at}：段 ${x} の正解（${theoremUses(K, s).join('・')}）が選択肢にありません`); }
      if ((p.options || []).includes(t.id)) E(`${at}：証明している定理そのものを選択肢にしない`);
    }
    if (p.format === 'hypothesis') {
      const hs = new Set((t.hypotheses || []).map(h => h.id));
      if (!hs.has(p.drop)) E(`${at}：drop（外す仮定）の「${p.drop}」が定理の仮定にありません`);
      const items = hypothesisItems(K, t), ids = new Set(items.map(x => x.id));
      if (!Array.isArray(p.options) || p.options.length < 2) E(`${at}：options（例・反例）は 2 つ以上`);
      for (const o of p.options || []) if (!ids.has(o)) E(`${at}：選択肢「${o}」がこの定理の例・反例（id のある failures か、of にこの定理がある例・反例）にありません`);
      const good = correctHypothesis(K, t, p.drop).filter(x => (p.options || []).includes(x));
      if (!good.length) E(`${at}：選択肢に正解（${p.drop} を破り、結論も成り立たない例）がありません`);
      if (good.length === (p.options || []).length) E(`${at}：選択肢がすべて正解です（区別を問えません）`);
    }
  }
  if (p.field && ctx.fieldKeys && !ctx.fieldKeys.has(p.field)) E(`${at}：分野「${p.field}」が分類にありません`);
  for (const u of p.units || []) if (ctx.unitField && ctx.unitField.get(u) !== p.field) E(`${at}：単元「${u}」が分野 ${p.field} の単元表にありません`);
  for (const l of p.lectures || []) if (ctx.lectureIds && !ctx.lectureIds.has(l)) E(`${at}：講義「${l}」がありません`);
  const pv = p.provenance || {}, rv = p.review || {};
  if (!['ai', 'human'].includes(pv.author)) E(`${at}：provenance.author は ai か human`);
  if (!DATE.test(pv.created || '')) E(`${at}：provenance.created（YYYY-MM-DD）がありません`);
  if (!['draft', 'reviewed'].includes(rv.status)) E(`${at}：review.status は draft か reviewed`);
  if (rv.status === 'reviewed') {
    if (!rv.reviewer || AI_NAMES.test(rv.reviewer)) E(`${at}：reviewed には人の確認者が要ります。AI は確認者にできません`);
    if (!DATE.test(rv.reviewed || '')) E(`${at}：reviewed には確認した日が要ります`);
    if (t && reviewOf(t) !== 'reviewed') E(`${at}：定理 ${t.id} が人の確認前（または確認のあとで変わった）なのに、練習を確認済みにできません（採点の根拠が未確認）`);
    if (!rv.basis) E(`${at}：reviewed には確認の照合値（review.basis）が要ります（tools/learn_review.mjs で記録します）`);
    else if (rv.basis !== contentBasis(p)) E(`${at}：確認のあとで練習の内容が変わりました（review.basis が今の内容と合いません）。確認し直すか、draft に戻します`);
  } else if (rv.reviewer || rv.reviewed || rv.basis) E(`${at}：draft なのに確認者・確認日・照合値が書いてあります`);
  return { ok: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------- 出題（並べ替えの初めの並びは ID から決まる：毎回同じ。正しい並びにはしない）
function seeded(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return () => { h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }; }
export function orderStart(p, K) {
  const t = K.resolve(p.theorem);
  const given = new Set(p.given || []);
  const ids = t.proof.steps.map(s => s.id).filter(id => !given.has(id));
  const rnd = seeded(p.id);
  const a = ids.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (gradeOrder(p, K, a).correct) a.push(a.shift());   // 初めから正しい並びにはしない（段が 2 つ以上あれば、回すと依存に反する）
  return a;
}

// ---------------------------------------------------------------- 採点
// order：並び（段の ID の配列。given の段は含めても含めなくてもよい）。前の段がその段より後ろにある組を返す
export function gradeOrder(p, K, order) {
  const t = K.resolve(p.theorem);
  const steps = t.proof.steps, given = new Set(p.given || []);
  const want = steps.map(s => s.id).filter(id => !given.has(id));
  const seq = order.filter(id => !given.has(id));
  if (seq.length !== want.length || new Set(seq).size !== seq.length || !seq.every(id => want.includes(id))) return { correct: false, complete: false, violations: [] };
  // given は証明の初めに固定（元の順）で置かれているものとして、全体の並びで依存を確かめる
  const full = [...steps.map(s => s.id).filter(id => given.has(id)), ...seq];
  const pos = new Map(full.map((id, i) => [id, i]));
  const violations = [];
  for (const s of steps) for (const f of s.from || []) if (pos.get(f) > pos.get(s.id)) violations.push({ before: f, after: s.id });
  return { correct: violations.length === 0, complete: true, violations };
}
// justify：{ 段 ID: 選んだ定理 ID }
export function gradeJustify(p, K, answers) {
  const t = K.resolve(p.theorem);
  const rows = (p.targets || []).map(x => {
    const s = t.proof.steps.find(y => y.id === x), right = theoremUses(K, s), got = answers[x] || null;
    return { step: x, chosen: got, correct: !!got && right.includes(got), answers: right };
  });
  return { correct: rows.every(r => r.correct), rows };
}
// hypothesis：選んだ例・反例の ID の配列（すべて選ぶ）
export function gradeHypothesis(p, K, selected) {
  const t = K.resolve(p.theorem);
  const good = new Set(correctHypothesis(K, t, p.drop));
  const items = new Map(hypothesisItems(K, t).map(x => [x.id, x]));
  const sel = new Set(selected);
  const rows = (p.options || []).map(o => {
    const x = items.get(o), should = good.has(o);
    const why = should ? `仮定 ${p.drop} が成り立たず、結論も成り立たない例` : x.kind === 'misconception' ? `仮定 ${p.drop} は成り立たないが、結論は成り立つ例（仮定は十分条件で、必要条件ではない）` : x.violates.length ? `破れているのは ${x.violates.join('・')} で、${p.drop} ではない` : `仮定 ${p.drop} は成り立っている`;
    return { id: o, selected: sel.has(o), should, correct: sel.has(o) === should, why };
  });
  return { correct: rows.every(r => r.correct), rows };
}

// ---------------------------------------------------------------- 表示（HTML の文字列。画面は app.js が載せる）
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const stepText = (s) => s.display || s.text;

export function proofExerciseHTML(p, K, { kbText = (s) => esc(s), reviewBadge = '' } = {}) {
  const t = K.resolve(p.theorem);
  const hyp = `<ol class="kb-hyp">${(t.hypotheses || []).map(h => `<li><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text)}</span></li>`).join('')}</ol>`;
  const head = `<div class="pf-thm"><p class="pf-k">${t.kind === 'lemma' ? '補題' : t.kind === 'proposition' ? '命題' : '定理'}</p><p class="pf-name"><a href="#card=${encodeURIComponent(t.id)}">${esc(t.name)}</a></p><p>${kbText(t.statement)}</p><p class="kb-def-t">仮定</p>${hyp}<p class="kb-def-t">結論</p><p>${kbText(t.conclusion)}</p></div>`;
  let body = '';
  if (p.format === 'order') {
    const given = (p.given || []).map(id => t.proof.steps.find(s => s.id === id));
    const start = orderStart(p, K);
    body = `${given.length ? `<p class="kb-def-t">初めの段（固定）</p><ol class="pf-given">${given.map(s => `<li>${kbText(stepText(s))}</li>`).join('')}</ol>` : ''}
      <p class="small muted">段を「上へ」「下へ」で並べ替えて、証明として正しい順にしてください。前の段の結果を使う段は、その段より後ろに置きます。</p>
      <ol class="pf-order" aria-label="並べ替える段">${start.map((id, i) => { const s = t.proof.steps.find(x => x.id === id); return `<li class="pf-item" data-step="${esc(id)}"><div class="pf-item-t">${kbText(stepText(s))}</div><div class="pf-item-b"><button type="button" class="btn small" data-move="-1" aria-label="この段を上へ">上へ</button><button type="button" class="btn small" data-move="1" aria-label="この段を下へ">下へ</button></div></li>`; }).join('')}</ol>`;
  } else if (p.format === 'justify') {
    body = `<p class="small muted">証明の全体を示します。問われている段について、その段で使う定理を選んでください（定義は選択肢にありません）。</p><ol class="pf-steps">${t.proof.steps.map(s => {
      const q = (p.targets || []).includes(s.id);
      return `<li class="${q ? 'pf-q' : ''}"><p>${kbText(stepText(s))}</p>${q ? `<fieldset class="pf-opts" data-target="${esc(s.id)}"><legend>この段で使う定理</legend>${p.options.map(o => { const r = K.resolve(o); return `<label class="pf-opt"><input type="radio" name="pf-${esc(s.id)}" value="${esc(o)}"> ${esc(r.name)}</label>`; }).join('')}</fieldset>` : ''}</li>`;
    }).join('')}</ol>`;
  } else if (p.format === 'hypothesis') {
    const h = (t.hypotheses || []).find(x => x.id === p.drop);
    body = `<p>仮定 <b>${esc(p.drop)}</b>（${kbText(h.text)}）を外すとどうなるか。<b>${esc(p.drop)} が成り立たず、結論も成り立たない例</b>をすべて選んでください。</p>
      <fieldset class="pf-opts pf-multi"><legend>例・反例</legend>${p.options.map(o => { const x = hypothesisItems(K, t).find(y => y.id === o); return `<label class="pf-opt"><input type="checkbox" value="${esc(o)}"> <span>${kbText(x.text)}</span></label>`; }).join('')}</fieldset>`;
  }
  return `<div class="fade-in pf-page" data-proof="${esc(p.id)}">
    <div class="kicker">証明・導出の練習・${esc(PROOF_FORMATS[p.format])}・証明の難易度 ${esc(p.pdiff)}（${esc(PDIFF[p.pdiff])}）</div>
    <h1>${esc(p.title || t.name)}</h1>
    <p>${reviewBadge}</p>
    ${p.prompt ? `<p>${kbText(p.prompt)}</p>` : ''}
    ${head}
    <div class="pf-work">${body}</div>
    <div class="pf-actions"><button type="button" class="btn primary" data-grade>答え合わせ</button>${(p.hints || []).length ? '<button type="button" class="btn" data-hint>ヒント</button>' : ''}</div>
    <div class="pf-hints" hidden>${(p.hints || []).map(h => `<p class="pf-hint">${kbText(h)}</p>`).join('')}</div>
    <div class="pf-result" aria-live="polite"></div>
    <p class="small muted">採点は、知識体系に登録した証明の構造（各段が使う前の段・根拠・仮定が破れる例）から決めています。${(p.review || {}).status === 'reviewed' ? 'この練習と、もとの定理の証明の構造は、人が確認しました（確認者と日付は上）。' : 'この構造自体も AI が作成したもので、人による確認はまだです。採点が正しいことの保証ではありません。'}</p>
    <p class="small"><a href="#theorem=${encodeURIComponent(t.id)}">この定理の証明を全部読む ›</a></p>
  </div>`;
}
// 採点の結果（画面の下に出す）
export function proofResultHTML(p, K, res, { kbText = (s) => esc(s) } = {}) {
  const t = K.resolve(p.theorem);
  const name = (id) => { const r = K.resolve(id); return r ? r.name : id; };
  const verdict = `<p class="pf-verdict ${res.correct ? 'ok' : 'ng'}">${res.correct ? '正しい' : '正しくない'}</p>`;
  if (p.format === 'order') {
    if (!res.complete) return `${verdict}<p>すべての段を 1 回ずつ並べてください。</p>`;
    const txt = (id) => kbText(stepText(t.proof.steps.find(s => s.id === id)));
    return verdict + (res.violations.length ? `<p>次の段は、前提にしている段より前に置かれています：</p><ul>${res.violations.map(v => `<li>「${txt(v.after)}」は「${txt(v.before)}」の結果を使います</li>`).join('')}</ul>` : '<p>各段が、使う前の段より後ろにあります。</p>');
  }
  if (p.format === 'justify') return verdict + `<ul>${res.rows.map(r => `<li>${r.correct ? '○' : '×'} 段「${kbText(stepText(t.proof.steps.find(s => s.id === r.step)))}」：${r.chosen ? `選んだのは${esc(name(r.chosen))}。` : '選んでいません。'}${r.correct ? '' : ` 使う定理は ${r.answers.map(a => esc(name(a))).join('・')}。`}</li>`).join('')}</ul>`;
  if (p.format === 'hypothesis') return verdict + `<ul>${res.rows.map(r => `<li>${r.correct ? '○' : '×'} ${r.selected ? '選んだ' : '選ばなかった'}：${esc(r.why)}</li>`).join('')}</ul>`;
  return verdict;
}
