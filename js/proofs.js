// 証明・導出の練習（euclea.proof/1）：検査・出題・採点・表示
//   docs/design/LEARNING_SYSTEM_DESIGN.md §8・§11-4。DOM を使わない（node のテストで同じ採点をする）。
//   ・段は知識体系の定理の証明から読む（書き写さない）。正解もデータに重ねて書かず、証明の構造から決める：
//       order（段の並べ替え）     … 各段の「前の段（from）」がすべてその段より前にある並びはどれも正解（模範の並び 1 つと比べない）
//       justify（根拠の選択）     … 選んだ定理が、その段の根拠（uses）に挙がっていれば正解
//       hypothesis（仮定の必要性）… 外した仮定（drop）だけを破り（ほかの仮定はみたし）、結論も成り立たない例がすべて正解
//                                   （Phase 4 で「drop を含む」から「drop だけ」に強めた。2 つ以上の仮定を破る例は、drop だけの必要性を示さない）
//       blank（空欄補充）         … 段の中の式を埋める。答えは answer.js の式の採点（同値な式はすべて正解）
//       write（自力で記述）       … 証明を書き、段と結論の部分ごとに自己採点する（記録しない）
//   ・練習を作ったときの証明の構造を basis（指紋）として持ち、定理の証明が変わったら検査で止める（採点の根拠が変わるので、人が見直す）
//   ・flaw は設計だけ（§8-2）。まだ作らない

import { orderReadiness, reviewOf, contentBasis } from './kb.js';
import { parseSpec, checkField } from './answer.js';

export const FILE_VERSION = '0.34.0';

export const PROOF_SCHEMA = 'euclea.proof/1';
export const PROOF_FORMATS = { order: '段の並べ替え', justify: '根拠の選択', hypothesis: '仮定の必要性', blank: '空欄補充', write: '自力で記述' };
export const RESERVED_FORMATS = { flaw: '誤りの発見' };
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
// 仮定の必要性の選択肢：定理の failures（id のあるもの）、定理の例（id のあるもの。仮定をすべてみたし結論も成り立つ）、独立した例・反例で of にこの定理があるもの
function hypothesisItems(K, t) {
  const out = [];
  for (const f of t.failures || []) if (f.id) out.push({ id: f.id, text: f.text, violates: f.violates || [], kind: f.kind || null });
  for (const e of t.examples || []) if (e.id) out.push({ id: e.id, text: e.text, violates: [], kind: 'example' });
  for (const x of K.items ? K.items.values() : []) {
    if (x.inline) continue;
    const o = (x.of || []).find(y => y.id === t.id);
    if (o) out.push({ id: x.id, text: x.statement, violates: o.role === 'violates' ? o.hypotheses || [] : [], kind: o.role === 'violates' ? null : 'misconception' });
  }
  return out;
}
const correctHypothesis = (K, t, drop) => hypothesisItems(K, t).filter(x => x.violates.length === 1 && x.violates[0] === drop && x.kind !== 'misconception' && x.kind !== 'example').map(x => x.id);
// 空欄補充：段の表示の文の中で、式（$…$）の中にちょうど 1 回出てくる部分を空欄にする
const mathSegments = (s) => [...String(s).matchAll(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g)].map(m => m[0]);
export function blankSpec(b) { return parseSpec(String(b.answer)).parts[0].fields[0]; }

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
    if (p.format === 'blank') {
      if (!Array.isArray(p.blanks) || !p.blanks.length || p.blanks.length > 4) E(`${at}：blanks（空欄）は 1〜4 個`);
      for (const [i, b] of (p.blanks || []).entries()) {
        const s = steps.find(y => y.id === b.step);
        if (!s) { E(`${at}：空欄 ${i + 1} の段「${b.step}」が証明にありません`); continue; }
        const segs = mathSegments(stepText(s)).filter(m => m.includes(b.tex));
        const count = mathSegments(stepText(s)).reduce((n, m) => n + m.split(b.tex).length - 1, 0);
        if (!b.tex || !segs.length || count !== 1) E(`${at}：空欄 ${i + 1} の式「${b.tex}」が段 ${b.step} の式の中にちょうど 1 回ありません（${count} 回）`);
        try { const f = blankSpec(b); if (!f || f.kind !== 'expr') E(`${at}：空欄 ${i + 1} の答え「${b.answer}」は式で書きます`); }
        catch (e) { E(`${at}：空欄 ${i + 1} の答え「${b.answer}」を読めません（${e.message}）`); }
      }
      const keys = (p.blanks || []).map(b => `${b.step}|${b.tex}`);
      if (new Set(keys).size !== keys.length) E(`${at}：同じ空欄が 2 回あります`);
    }
    if (p.format === 'write' && steps.length < 2) E(`${at}：自力で記述する練習には、段が 2 つ以上の証明が要ります`);
    if (p.format === 'hypothesis') {
      const hs = new Set((t.hypotheses || []).map(h => h.id));
      if (!hs.has(p.drop)) E(`${at}：drop（外す仮定）の「${p.drop}」が定理の仮定にありません`);
      const items = hypothesisItems(K, t), ids = new Set(items.map(x => x.id));
      if (!Array.isArray(p.options) || p.options.length < 2) E(`${at}：options（例・反例）は 2 つ以上`);
      for (const o of p.options || []) if (!ids.has(o)) E(`${at}：選択肢「${o}」がこの定理の例・反例（id のある failures か、of にこの定理がある例・反例）にありません`);
      const good = correctHypothesis(K, t, p.drop).filter(x => (p.options || []).includes(x));
      if (!good.length) E(`${at}：選択肢に正解（${p.drop} だけを破り、結論も成り立たない例）がありません`);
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
    const others = x.violates.filter(v => v !== p.drop);
    const why = should ? `仮定 ${p.drop} だけが成り立たず、結論も成り立たない例`
      : x.kind === 'misconception' ? `仮定 ${p.drop} は成り立たないが、結論は成り立つ例（仮定は十分条件で、必要条件ではない）`
      : x.kind === 'example' ? `仮定はすべて成り立ち、結論も成り立つ例（${p.drop} は破れていない）`
      : x.violates.includes(p.drop) && others.length ? `${p.drop} のほかに ${others.join('・')} も破れているので、${p.drop} だけを外したときの例にならない`
      : x.violates.length ? `破れているのは ${x.violates.join('・')} で、${p.drop} ではない` : `仮定 ${p.drop} は成り立っている`;
    return { id: o, selected: sel.has(o), should, correct: sel.has(o) === should, why };
  });
  return { correct: rows.every(r => r.correct), rows };
}

// blank：{ 空欄の番号: 入力した式 }
export function gradeBlank(p, K, answers) {
  const rows = (p.blanks || []).map((b, i) => {
    const got = String(answers[i] ?? '').trim();
    let ok = false, msg = '';
    if (got) { try { const r = checkField(blankSpec(b), { mode: 'plain', text: got }); ok = !!r.ok; msg = r.msg || ''; } catch (e) { msg = e.message; } }
    return { i, got, correct: ok, tex: b.tex, msg };
  });
  return { correct: rows.every(r => r.correct), rows };
}
// write：自己採点。要点は証明の段（表示の文）と、結論（結論の部分があればその部分ごと）
export function writePoints(p, K) {
  const t = K.resolve(p.theorem);
  const steps = t.proof.steps.map(s => ({ key: s.id, text: stepText(s), tex: s.tex || null, kind: 'step' }));
  const concl = (t.conclusionParts || []).length ? t.conclusionParts.map(c => ({ key: c.id, text: c.text, kind: 'conclusion' })) : [{ key: 'C', text: t.conclusion, kind: 'conclusion' }];
  return [...steps, ...concl];
}
export function gradeWrite(p, K, checked) {
  const pts = writePoints(p, K), set = new Set(checked);
  return { correct: pts.every(x => set.has(x.key)), score: pts.filter(x => set.has(x.key)).length, total: pts.length, self: true };
}

// ---------------------------------------------------------------- 表示（HTML の文字列。画面は app.js が載せる）
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const stepText = (s) => s.display || s.text;
// 段の本文と、段の別行の式（tex。ライプニッツの公式の等式など）。v0.19 で別行の式も出すようにした（それまでは本文だけで、「下の等式」が見えなかった）
const stepBody = (s, kbText, txt = stepText(s)) => `${kbText(txt)}${s.tex ? `<div class="rx-dm">\\[${esc(s.tex)}\\]</div>` : ''}`;

export function proofExerciseHTML(p, K, { kbText = (s) => esc(s), reviewBadge = '' } = {}) {
  const t = K.resolve(p.theorem);
  const hyp = `<ol class="kb-hyp">${(t.hypotheses || []).map(h => `<li><span class="kb-hid">${esc(h.id)}</span><span>${kbText(h.text)}</span></li>`).join('')}</ol>`;
  const head = `<div class="pf-thm"><p class="pf-k">${t.kind === 'lemma' ? '補題' : t.kind === 'proposition' ? '命題' : '定理'}</p><p class="pf-name"><a href="#card=${encodeURIComponent(t.id)}">${esc(t.name)}</a></p><p>${kbText(t.statement)}</p><p class="kb-def-t">仮定</p>${hyp}<p class="kb-def-t">結論</p><p>${kbText(t.conclusion)}</p></div>`;
  let body = '';
  if (p.format === 'order') {
    const given = (p.given || []).map(id => t.proof.steps.find(s => s.id === id));
    const start = orderStart(p, K);
    body = `${given.length ? `<p class="kb-def-t">初めの段（固定）</p><ol class="pf-given">${given.map(s => `<li>${stepBody(s, kbText)}</li>`).join('')}</ol>` : ''}
      <p class="small muted">段を「上へ」「下へ」で並べ替えて、証明として正しい順にしてください。前の段の結果を使う段は、その段より後ろに置きます。</p>
      <ol class="pf-order" aria-label="並べ替える段">${start.map((id, i) => { const s = t.proof.steps.find(x => x.id === id); return `<li class="pf-item" data-step="${esc(id)}"><div class="pf-item-t">${stepBody(s, kbText)}</div><div class="pf-item-b"><button type="button" class="btn small" data-move="-1" aria-label="この段を上へ">上へ</button><button type="button" class="btn small" data-move="1" aria-label="この段を下へ">下へ</button></div></li>`; }).join('')}</ol>`;
  } else if (p.format === 'justify') {
    body = `<p class="small muted">証明の全体を示します。問われている段について、その段で使う定理を選んでください（定義は選択肢にありません）。</p><ol class="pf-steps">${t.proof.steps.map(s => {
      const q = (p.targets || []).includes(s.id);
      return `<li class="${q ? 'pf-q' : ''}"><p>${stepBody(s, kbText)}</p>${q ? `<fieldset class="pf-opts" data-target="${esc(s.id)}"><legend>この段で使う定理</legend>${p.options.map(o => { const r = K.resolve(o); return `<label class="pf-opt"><input type="radio" name="pf-${esc(s.id)}" value="${esc(o)}"> ${esc(r.name)}</label>`; }).join('')}</fieldset>` : ''}</li>`;
    }).join('')}</ol>`;
  } else if (p.format === 'blank') {
    const nums = '①②③④';
    body = `<p class="small muted">証明の全体を示します。□ の式を埋めてください（同じ値になる式なら、書き方は問いません）。</p><ol class="pf-steps">${t.proof.steps.map(s => {
      let txt = stepText(s);
      (p.blanks || []).forEach((b, i) => { if (b.step === s.id) txt = txt.replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, (m) => m.includes(b.tex) ? m.replace(b.tex, `\\boxed{\\text{${nums[i]}}}`) : m); });
      return `<li><p>${stepBody(s, kbText, txt)}</p></li>`;
    }).join('')}</ol>
      <div class="pf-blanks">${(p.blanks || []).map((b, i) => `<label class="pf-blank"><span>${nums[i]}</span><input type="text" data-blank="${i}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="空欄 ${nums[i]} の式"${b.placeholder ? ` placeholder="${esc(b.placeholder)}"` : ''}></label>`).join('')}</div>`;
  } else if (p.format === 'write') {
    const pts = writePoints(p, K);
    body = `<p class="small muted">この定理の証明を、紙かこの欄に自分で書いてください。書き終えたら「要点を見る」で、証明の段と結論の部分ごとに、書けたかを自分で確かめます（この欄の文は保存しません）。</p>
      <textarea class="pf-write" rows="8" aria-label="証明を書く欄"></textarea>
      <div class="pf-points" hidden><p class="kb-def-t">要点（証明の段と結論）</p>${pts.map(x => `<label class="pf-opt pf-point"><input type="checkbox" value="${esc(x.key)}"> <span>${x.kind === 'conclusion' ? '<b>結論</b>：' : ''}${kbText(x.text)}${x.tex ? `<span class="rx-dm">\\[${esc(x.tex)}\\]</span>` : ''}</span></label>`).join('')}</div>`;
  } else if (p.format === 'hypothesis') {
    const h = (t.hypotheses || []).find(x => x.id === p.drop);
    body = `<p>仮定 <b>${esc(p.drop)}</b>（${kbText(h.text)}）を外すとどうなるか。<b>ほかの仮定はすべてみたし、${esc(p.drop)} だけが成り立たず、結論も成り立たない例</b>をすべて選んでください。</p>
      <fieldset class="pf-opts pf-multi"><legend>例・反例</legend>${p.options.map(o => { const x = hypothesisItems(K, t).find(y => y.id === o); return `<label class="pf-opt"><input type="checkbox" value="${esc(o)}"> <span>${kbText(x.text)}</span></label>`; }).join('')}</fieldset>`;
  }
  return `<div class="fade-in pf-page" data-proof="${esc(p.id)}">
    <div class="kicker">証明・導出の練習・${esc(PROOF_FORMATS[p.format])}・証明の難易度 ${esc(p.pdiff)}（${esc(PDIFF[p.pdiff])}）</div>
    <h1>${esc(p.title || t.name)}</h1>
    <p>${reviewBadge}</p>
    ${p.prompt ? `<p>${kbText(p.prompt)}</p>` : ''}
    ${head}
    <div class="pf-work">${body}</div>
    <div class="pf-actions">${p.format === 'write' ? '<button type="button" class="btn" data-reveal>要点を見る</button>' : ''}<button type="button" class="btn primary" data-grade${p.format === 'write' ? ' hidden' : ''}>${p.format === 'write' ? '自己採点をまとめる' : '答え合わせ'}</button>${(p.hints || []).length ? '<button type="button" class="btn" data-hint>ヒント</button>' : ''}</div>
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
  if (p.format === 'blank') return verdict + `<ul>${res.rows.map(r => `<li>${r.correct ? '○' : '×'} ${'①②③④'[r.i]}：${r.got ? esc(r.got) : '（空欄）'}${r.correct ? '' : `　答えは ${kbText('$' + r.tex + '$')}`}</li>`).join('')}</ul>`;
  if (p.format === 'write') return `<p class="pf-verdict ${res.correct ? 'ok' : 'ng'}">自己採点：${res.score} / ${res.total}</p><p class="small muted">自分で確かめた結果です（アプリは記述の正しさを判定していません）。書けなかった段は、定理のページの証明で読み直してください。</p>`;
  return verdict;
}
