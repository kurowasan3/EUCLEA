#!/usr/bin/env node
// 講義・学習カード・証明の練習の「人による確認」（Phase 2c。docs/REVIEW_GUIDE.md §8、docs/design/LEARNING_SYSTEM_DESIGN.md §19）
//
//   node tools/learn_review.mjs scope  l.la.eigen-diagonalization                 # 講義を確認済みにするのに確認が要る項目と、今の状態
//   node tools/learn_review.mjs sheet  l.la.eigen-diagonalization docs/review/learn-01   # 読む用の .md と記入用の .csv
//   node tools/learn_review.mjs record 記入済み.csv                                # 検査だけ（書きかえない）
//   node tools/learn_review.mjs record 記入済み.csv --write                        # 誤りが無ければ記録し、アプリ用データを作り直す
//
// 規則（問題の確認 docs/REVIEW_GUIDE.md と同じ考え方）
//   ・確認済みにできるのは、この道具で記録した項目だけ。自動検査・AI による検算・AI の監査を根拠に OK にしない。
//   ・判定は OK（自分で正しさを確かめた）・要修正（具体的な誤りを見つけた。メモが必須）・未確認（空欄も）。
//   ・OK の項目には確認者・確認日・内容の照合値（review.basis）を書く。そのあとで内容を変えると検査で止まる（確認し直す）。
//   ・シートの照合値と今の内容が違う行は記録しない（確認者が見た内容と、記録する内容を一致させる）。
//   ・講義は、差し込んでいる定義・定理・例・比較がすべて確認済みでないと確認済みにできない。証明の練習は、その定理が確認済みであること。
//   ・確認の記録（OK・要修正）は content/quality/learn-review.json に履歴として残す。要修正の項目は下書きのまま。
//   ・シートには AI による事前分析・注意点を載せない（確認者の判断を誘導しない）。
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { indexKB, contentBasis, reviewOf } from '../js/kb.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KB_FILES = { concept: 'content/knowledge/concepts.json', theorem: 'content/knowledge/theorems.json', comparison: 'content/knowledge/comparisons.json' };
const LOG = 'content/quality/learn-review.json';
const LOG_SCHEMA = 'euclea.quality.learn-review/1';
const AI_NAMES = /\b(ai|claude|gpt|chatgpt|gemini|llm|copilot|bot)\b|AI|ＡＩ|人工知能/i;
const HEAD = ['ID', '種類', '名前', '照合値', '確認者', '確認日', '判定', 'メモ'];
const KIND_JA = { concept: '概念', theorem: '定理', comparison: '比較', proof: '証明の練習', lecture: '講義' };
const RESULT = { 'OK': 'ok', '要修正': 'fix', '未確認': 'unchecked', '': 'unchecked' };
const APP = 'https://kurowasan3.github.io/EUCLEA/';

const J = (p, root = ROOT) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const writeJSON = (p, d, root = ROOT) => fs.writeFileSync(path.join(root, p), JSON.stringify(d, null, 2) + '\n');
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// ---------------------------------------------------------------- 内容を読む（content/ から。data/ と同じ内容：照合値はどちらでも同じになることをテストで確かめる）
export function loadContent(root = ROOT) {
  const kbRaw = { concept: J(KB_FILES.concept, root), theorem: J(KB_FILES.theorem, root), comparison: J(KB_FILES.comparison, root) };
  const K = indexKB({ schema: 'euclea.kb/2', concepts: kbRaw.concept.records, theorems: kbRaw.theorem.records, links: [], comparisons: kbRaw.comparison.records });
  const lectures = new Map(), lectureFile = new Map();
  const walk = (d) => { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.json') && f.name !== 'index.json') { const x = J(p, root); lectures.set(x.id, x); lectureFile.set(x.id, p); } } };
  walk('content/lectures');
  const proofs = new Map(), proofFile = new Map(), proofDocs = new Map();
  for (const f of fs.readdirSync(path.join(root, 'content/proofs')).filter(f => f.endsWith('.json'))) {
    const p = path.join('content/proofs', f), d = J(p, root); proofDocs.set(p, d);
    for (const r of d.records) { proofs.set(r.id, r); proofFile.set(r.id, p); }
  }
  return { root, kbRaw, K, lectures, lectureFile, proofs, proofFile, proofDocs };
}
const kindOfId = (C, id) => C.lectures.has(id) ? 'lecture' : C.proofs.has(id) ? 'proof' : C.K.comparisons.has(id) ? 'comparison' : (C.K.resolve(id) || {}).type || null;
function recordOf(C, id) {
  const k = kindOfId(C, id);
  if (k === 'lecture') return C.lectures.get(id);
  if (k === 'proof') return C.proofs.get(id);
  if (k) return C.kbRaw[k].records.find(r => r.id === id);
  return null;
}

// ---------------------------------------------------------------- 講義を確認済みにするのに確認が要る項目
//   差し込む記録（中の例・反例はその概念・定理）・比較とその比べる項目・練習とその定理・講義そのもの。順は 概念 → 定理 → 比較 → 練習 → 講義
export function scopeOf(C, lectureId) {
  const L = C.lectures.get(lectureId);
  if (!L) throw new Error(`講義「${lectureId}」がありません`);
  const ids = new Set();
  const addKB = (id) => {
    const r = C.K.resolveAny(id);
    if (!r) return;
    if (r.type === 'item') { if (r.inline) ids.add(r.parent); return; }
    if (r.type === 'comparison') { ids.add(r.id); for (const i of r.items || []) addKB(i); return; }
    ids.add(r.id);
  };
  for (const b of L.blocks || []) if (b.type === 'ref') addKB(b.ref);
  const proofs = [];
  for (const b of L.blocks || []) if (b.type === 'practice') for (const p of b.proofs || []) if (C.proofs.has(p)) { proofs.push(p); addKB(C.proofs.get(p).theorem); }
  const order = { concept: 0, theorem: 1, comparison: 2 };
  const kb = [...ids].sort((a, b) => order[kindOfId(C, a)] - order[kindOfId(C, b)] || a.localeCompare(b));
  return [...kb, ...proofs, lectureId].map(id => {
    const r = recordOf(C, id);
    return { id, kind: kindOfId(C, id), name: r.name || r.title || id, basis: contentBasis(r), state: reviewOf(r), record: r };
  });
}

// ---------------------------------------------------------------- 読む用のシート
const md = (s) => String(s == null ? '' : s).replace(/\\\[/g, '$$$$').replace(/\\\]/g, '$$$$');
// 文中の参照（{{t:…}}・{{c:…}}・{{ck:…}} など）を、読める形に置き換える
function mdRefs(C, doc, s) {
  return md(s).replace(/\{\{(\w+):([^}|]+)(?:\|([^}]*))?\}\}/g, (m, k, id, label) => {
    if (k === 'ck') { const c = (doc.checks || []).find(x => x.id === id); return c ? `［検算 ${id}：${c.claim || ''}］` : m; }
    const r = C.K.resolveAny(id);
    return r ? `${label || r.name || r.text || id}（\`${id}\`）` : m;
  });
}
const theoremUses = (K, s) => (s.uses || []).map(u => K.resolve(u)).filter(r => r && r.type === 'theorem').map(r => r.id);
function kbSection(C, e) {
  const r = e.record, K = C.K, o = [];
  if (e.kind === 'concept') {
    o.push(`**定義**：${md(r.definition)}`);
    for (const [k, t] of [['intuition', '直観'], ['explanation', '説明']]) if (r[k]) o.push(`**${t}**：${md(r[k])}`);
    if ((r.examples || []).length) o.push('**例**', ...r.examples.map(x => `- ${x.id ? `\`${x.id}\` ` : ''}${md(x.text)}`));
    if ((r.nonExamples || []).length) o.push('**例でないもの**', ...r.nonExamples.map(x => `- ${x.id ? `\`${x.id}\` ` : ''}${md(x.text)}`));
  } else if (e.kind === 'theorem') {
    o.push(`**命題**：${md(r.statement)}`);
    if ((r.hypotheses || []).length) o.push('**仮定**', ...r.hypotheses.map(h => `- ${h.id}：${md(h.text)}`));
    if (r.conclusion) o.push(`**結論**：${md(r.conclusion)}`);
    for (const [k, t] of [['intuition', '直観'], ['proofIdea', '証明の方針']]) if (r[k]) o.push(`**${t}**：${md(r[k])}`);
    const steps = (r.proof && r.proof.steps) || [];
    if (steps.length) o.push('**証明**（段・前の段・根拠・使う仮定）', ...steps.map(s => `- **${s.id}**${s.from && s.from.length ? `（${s.from.join('・')} から）` : ''}：${md(s.text)}${s.display ? `<br>　並べ替えで見せる文：${md(s.display)}` : ''}${(s.uses || []).length ? `<br>　根拠：${s.uses.map(u => `${(K.resolveAny(u) || {}).name || u}（\`${u}\`）`).join('、')}` : ''}${(s.hypotheses || []).length ? `<br>　仮定：${s.hypotheses.join('・')}` : ''}`));
    if ((r.examples || []).length) o.push('**例**', ...r.examples.map(x => `- ${x.id ? `\`${x.id}\` ` : ''}${md(x.text)}`));
    if ((r.failures || []).length) o.push('**仮定が破れる例・誤解しやすい点**', ...r.failures.map(x => `- ${x.id ? `\`${x.id}\` ` : ''}${x.kind === 'misconception' ? '［誤解しやすい点］' : `［破れる仮定：${(x.violates || []).join('・')}］`}${md(x.text)}`));
  } else if (e.kind === 'comparison') {
    o.push(`**要点**：${md(r.summary)}`);
    const name = (i) => { const x = K.resolveAny(i); return x ? `\`${i}\`` : i; };
    o.push('', `| 観点 | ${r.items.map(name).join(' | ')} |`, `|---|${r.items.map(() => '---').join('|')}|`, ...r.aspects.map(a => `| ${md(a.name)} | ${r.items.map(i => md(a.values[i])).join(' | ')} |`));
    o.push('', '比べている例の本文：', ...r.items.map(i => `- \`${i}\`：${md((K.resolveAny(i) || {}).text || (K.resolveAny(i) || {}).statement || '')}`));
  }
  if ((r.checks || []).length) o.push('', `自動の検算（${r.checks.length} 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：${r.checks.map(c => md(c.claim || c.id)).join('／')}`);
  return o;
}
function proofSection(C, e) {
  const p = e.record, K = C.K, t = K.resolve(p.theorem), o = [];
  const steps = (t.proof && t.proof.steps) || [];
  o.push(`**定理**：${t.name}（\`${t.id}\`）　**形式**：${{ order: '並べ替え', justify: '根拠の選択', hypothesis: '仮定の必要性' }[p.format] || p.format}`, `**問い**：${md(p.prompt)}`);
  if (p.format === 'order') {
    o.push('**並べる段**（画面には下の文だけを出す）', ...steps.map(s => `- ${s.id}：${md(s.display || s.text)}`));
    o.push(`**採点**：次の依存（前の段の結果を使う）に反しない並びをすべて正解にする：${steps.map(s => (s.from || []).length ? `${s.from.join('・')} → ${s.id}` : null).filter(Boolean).join('、') || '（依存なし）'}`);
  } else if (p.format === 'justify') {
    o.push(`**選択肢**：${p.options.map(x => `${(K.resolve(x) || {}).name || x}（\`${x}\`）`).join('、')}`);
    for (const id of p.targets) { const s = steps.find(x => x.id === id); const ok = theoremUses(K, s).filter(x => p.options.includes(x)); o.push(`- **${id}**：${md(s.text)}<br>　正解（この段の根拠にある定理）：${ok.map(x => `${(K.resolve(x) || {}).name}（\`${x}\`）`).join('、') || '（なし）'}`); }
  } else if (p.format === 'hypothesis') {
    const h = (t.hypotheses || []).find(x => x.id === p.drop);
    o.push(`**外す仮定**：${p.drop}：${md(h && h.text)}`, '**選択肢と採点**（「仮定が成り立たず、結論も成り立たない例」を正解にする）');
    for (const x of p.options) { const f = (t.failures || []).find(y => y.id === x) || {}; const right = (f.violates || []).includes(p.drop) && f.kind !== 'misconception'; o.push(`- ${right ? '正解' : '正解でない'}：\`${x}\` ${md(f.text)}`); }
  }
  if ((p.hints || []).length) o.push('**ヒント**', ...p.hints.map(h => `- ${md(h)}`));
  return o;
}
function lectureSection(C, e) {
  const L = e.record, K = C.K, o = [];
  const R = (x) => mdRefs(C, L, x);
  o.push(`**概要**：${R(L.summary)}`);
  if ((L.goals || []).length) o.push('**学習目標**', ...L.goals.map(g => `- ${R(g)}`));
  if ((L.prerequisites || []).length) o.push(`**前提**（リンクだけ。本文には出さない）：${L.prerequisites.map(x => `\`${x}\``).join('、')}`);
  o.push('', '**本文**（上から順に。`ref` は上の項目をそのまま差し込む場所）', '');
  for (const b of L.blocks) {
    const at = `\`${b.id}\``;
    if (b.type === 'heading') o.push(`#### ${R(b.text)}`);
    else if (b.type === 'paragraph') o.push(`${at} ${R(b.text)}`, '');
    else if (b.type === 'ref') { const r = K.resolveAny(b.ref) || {}; const nm = r.type === 'item' && r.inline ? `${(K.resolve(r.parent) || {}).name}の例` : r.name || ''; o.push(`${at} ［差し込み：${nm} \`${b.ref}\` の ${b.show}］`, ''); }
    else if (b.type === 'derivation') o.push(`${at} ［導出］${b.title ? R(b.title) : ''}`, ...(b.steps || []).map((s, i) => `${i + 1}. $${s.tex}$${s.note ? `　（理由：${R(s.note)}）` : ''}${s.text ? ` ${R(s.text)}` : ''}`), '');
    else if (b.type === 'check') o.push(`${at} ［理解度チェック・${{ choice: '選択', input: '入力', self: '自己採点' }[b.kind]}］${R(b.prompt)}`, ...(b.kind === 'choice' ? b.options.map((x, i) => `- ${i === b.answer ? '**正解**' : '　'}：${R(x)}`) : [`- 正解：${R(b.answer)}`]), `- 説明：${R(b.explain)}`, '');
    else if (b.type === 'aside') o.push(`${at} ［${{ intuition: '直観', remark: '補足', advanced: '発展', history: '歴史' }[b.kind]}］${b.title ? R(b.title) + '：' : ''}${R(b.text)}`, '');
    else if (b.type === 'callout') o.push(`${at} ［${b.kind || '注意'}］${b.title ? R(b.title) + '：' : ''}${R(b.text)}`, '');
    else if (b.type === 'tool') o.push(`${at} ［教材・道具：${b.tool.engine}${b.tool.widget ? '・' + b.tool.widget : ''}］${R(b.alt)}`, '');
    else if (b.type === 'practice') o.push(`${at} ［練習への導線］${[...(b.problems || []), ...(b.proofs || [])].map(x => `\`${x}\``).join('、')}`, '');
    else o.push(`${at} ［${b.type}］${R(b.text || '')}`, '');
  }
  const objs = Object.entries(L.objects || {});
  if (objs.length) o.push(`**式の定義**（objects）：${objs.map(([k, v]) => `${k} = ${v.value}`).join('、')}`);
  if ((L.checks || []).length) o.push(`**自動の検算**（${L.checks.length} 件。正しさの証明ではない）：${L.checks.map(c => R(c.claim || c.id)).join('／')}`);
  if (((L.review || {}).checklist || []).length) o.push('', '**この講義で特に確かめること**', ...L.review.checklist.map(c => `- [ ] ${R(c.item)}`));
  return o;
}
const GENERAL = {
  concept: ['定義が正確か（量化・体・次元などの条件が足りているか）', '例・例でないものが本当にそうか（自分で計算して確かめる）', '直観・説明が定義と食い違わないか'],
  theorem: ['命題の仮定が足りているか・余分でないか', '証明の各段が、書いてある前の段・根拠・仮定から本当に言えるか', '仮定が破れる例が本当にその仮定を破り、結論も成り立たないか（誤解しやすい点は、結論が成り立つ例か）'],
  comparison: ['表の各欄が正しいか（自分で計算して確かめる）', '要点の文が表と合っているか'],
  proof: ['問いの文が定理の証明と合っているか', '正解として採点されるものが本当に正しく、正解でないものが本当に誤りか', 'ヒントが誤りに導かないか'],
  lecture: ['各段落の推論に飛躍・誤りがないか', '理解度チェックの正解と説明が正しいか', '直観・図の説明が、証明の代わりに読めてしまう書き方になっていないか'],
};
// Markdown の段落を分ける（箇条書き・表・番号つきの行は続ける）
const LISTY = /^(- |\| |\d+\. )/;
function spaced(lines) {
  const out = [];
  for (const l of lines) {
    const prev = out.length ? out[out.length - 1] : '';
    if (l !== '' && prev !== '' && !(LISTY.test(l) && (LISTY.test(prev) || /^\*\*[^*]+\*\*(（.*）)?$/.test(prev)))) out.push('');
    out.push(l);
  }
  return out;
}
export function sheetMarkdown(C, lectureId, scope = scopeOf(C, lectureId)) {
  const L = C.lectures.get(lectureId);
  const o = [`# 人による確認のシート：講義「${L.title}」（${lectureId}）`, '',
    `- 作った日：${new Date().toISOString().slice(0, 10)}。手引きは [docs/REVIEW_GUIDE.md](../REVIEW_GUIDE.md) §8。記入は同じ名前の .csv に、記録は \`node tools/learn_review.mjs record ….csv --write\`。`,
    `- 項目は ${scope.length} 件。講義を確認済みにするには、上の項目（差し込む定義・定理・比較、練習）がすべて OK である必要がある。項目ごとに独立に判定する。`,
    '- **自分で確かめたことだけを OK にする**。自動の検算・AI の説明を根拠に OK にしない。判断できないときは未確認。要修正にはメモ（具体的な問題点と直し方）が必須。',
    '- このシートには AI による事前分析・注意点を載せていない。アプリの画面でも同じ内容を見られる（各項目のリンク）。',
    '- 数式は GitHub の Markdown で表示される形にしている。崩れる式はアプリの画面で見る。', ''];
  scope.forEach((e, i) => {
    const link = e.kind === 'lecture' ? `#lecture=${e.id}` : e.kind === 'proof' ? `#proof=${e.id}` : `#card=${e.id}`;
    o.push('---', '', `## ${i + 1}. ${KIND_JA[e.kind]}：${e.name}`, '', `ID \`${e.id}\`　照合値 \`${e.basis}\`　今の状態：${{ reviewed: '確認済み', stale: '確認のあとで内容が変わった', draft: '人による確認前' }[e.state]}　[アプリで開く](${APP}${link})`, '');
    o.push(...spaced(e.kind === 'proof' ? proofSection(C, e) : e.kind === 'lecture' ? lectureSection(C, e) : kbSection(C, e)));
    o.push('', '**確かめること**', ...GENERAL[e.kind].map(x => `- [ ] ${x}`), '');
  });
  return o.join('\n') + '\n';
}
const csvCell = (s) => /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s);
export function sheetCSV(scope) {
  return '\ufeff' + [HEAD, ...scope.map(e => [e.id, KIND_JA[e.kind], e.name, e.basis, '', '', '', ''])].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- 記入済みの CSV を読んで検査する
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = text.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
export function checkRows(C, text) {
  const errors = [], rows = parseCSV(text), out = [];
  if (!rows.length || HEAD.some((h, i) => (rows[0][i] || '').trim() !== h)) return { errors: [`1 行目の見出しが ${HEAD.join('・')} でない`], rows: [] };
  const seen = new Set();
  rows.slice(1).forEach((r, i) => {
    const at = `${i + 2} 行目`, [id, , , basis, reviewer, date, res, memo] = r.map(c => (c || '').trim());
    const E = (m) => errors.push(`${at}（${id || 'ID なし'}）：${m}`);
    const kind = kindOfId(C, id);
    if (!kind || !KIND_JA[kind]) return E('ID が講義・証明の練習・概念・定理・比較にありません');
    if (seen.has(id)) return E('同じ ID が 2 回あります');
    seen.add(id);
    if (!(res in RESULT)) return E(`判定は OK・要修正・未確認（空欄も未確認）のどれか：「${res}」`);
    const result = RESULT[res];
    if (result === 'unchecked') { out.push({ id, kind, result }); return; }
    if (!reviewer) E('確認者がありません');
    else if (AI_NAMES.test(reviewer)) E('AI は確認者にできません');
    else if (/@/.test(reviewer)) E('確認者にメールアドレスは書きません（公開データに入る）');
    if (!validDate(date)) E(`確認日は実在する日付（YYYY-MM-DD）：「${date}」`);
    else if (date > new Date().toISOString().slice(0, 10)) E(`確認日が未来です：${date}`);
    if (result === 'fix' && !memo) E('要修正にはメモ（具体的な問題点と直し方）が必須です');
    const now = contentBasis(recordOf(C, id));
    if (basis !== now) E(`シートを作ったあとで内容が変わりました（シートの照合値 ${basis || '（空）'}、今 ${now}）。新しいシートで確認し直します`);
    out.push({ id, kind, result, reviewer, at: date, memo, basis: now });
  });
  // 講義・練習・比較を OK にするなら、依存する項目が「すでに確認済み」か「この CSV で OK」であること
  const okNow = (id) => { const r = out.find(x => x.id === id); if (r) return r.result === 'ok'; const rec = recordOf(C, id); return !!rec && reviewOf(rec) === 'reviewed'; };
  for (const r of out.filter(x => x.result === 'ok')) {
    const deps = r.kind === 'lecture' ? scopeOf(C, r.id).filter(e => e.id !== r.id && e.kind !== 'proof').map(e => e.id)
      : r.kind === 'proof' ? [C.proofs.get(r.id).theorem]
      : r.kind === 'comparison' ? [...new Set((C.K.comparisons.get(r.id).items || []).map(i => { const x = C.K.resolveAny(i); return x && x.inline ? x.parent : i; }))] : [];
    const miss = deps.filter(d => !okNow(d));
    if (miss.length) errors.push(`${r.id}：${miss.join('・')} が OK でない（確認済みでない）ので、${KIND_JA[r.kind]}を OK として記録できません。${KIND_JA[r.kind]}は「未確認」にして、先に直してください`);
  }
  return { errors, rows: out };
}

// ---------------------------------------------------------------- 記録する
export function applyRows(C, rows) {
  const touched = new Set();
  const log = fs.existsSync(path.join(C.root, LOG)) ? J(LOG, C.root) : { schema: LOG_SCHEMA, note: '講義・学習カード・証明の練習の人による確認の履歴（tools/learn_review.mjs が書く。手で書きかえない）。OK の項目は各記録の review にも書く', entries: [] };
  for (const r of rows.filter(x => x.result !== 'unchecked')) {
    log.entries.push({ id: r.id, kind: r.kind, result: r.result, reviewer: r.reviewer, at: r.at, basis: r.basis, ...(r.memo ? { memo: r.memo } : {}) });
    if (r.result !== 'ok') continue;
    const rec = recordOf(C, r.id);
    const rv = { status: 'reviewed', reviewer: r.reviewer, reviewed: r.at, basis: r.basis };
    if ((rec.review || {}).checklist) rv.checklist = rec.review.checklist.map(c => ({ item: c.item, done: true }));
    rec.review = rv;
    touched.add(r.kind === 'lecture' ? C.lectureFile.get(r.id) : r.kind === 'proof' ? C.proofFile.get(r.id) : KB_FILES[r.kind]);
  }
  for (const f of touched) {
    if (f === KB_FILES.concept) writeJSON(f, C.kbRaw.concept, C.root);
    else if (f === KB_FILES.theorem) writeJSON(f, C.kbRaw.theorem, C.root);
    else if (f === KB_FILES.comparison) writeJSON(f, C.kbRaw.comparison, C.root);
    else if (C.proofDocs.has(f)) writeJSON(f, C.proofDocs.get(f), C.root);
    else { const id = [...C.lectureFile].find(([, p]) => p === f)[0]; writeJSON(f, C.lectures.get(id), C.root); }
  }
  if (rows.some(x => x.result !== 'unchecked')) { fs.mkdirSync(path.join(C.root, path.dirname(LOG)), { recursive: true }); writeJSON(LOG, log, C.root); touched.add(LOG); }
  return [...touched];
}

// ---------------------------------------------------------------- コマンド
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2);
  const C = loadContent();
  if (cmd === 'scope') {
    for (const e of scopeOf(C, a)) console.log(`${e.state.padEnd(8)} ${KIND_JA[e.kind].padEnd(6)} ${e.id}  ${e.basis}  ${e.name}`);
  } else if (cmd === 'sheet') {
    if (!a || !b) { console.error('使い方：node tools/learn_review.mjs sheet 講義ID 出力の名前（拡張子なし）'); process.exit(2); }
    const scope = scopeOf(C, a);
    fs.mkdirSync(path.dirname(path.resolve(b)), { recursive: true });
    fs.writeFileSync(b + '.md', sheetMarkdown(C, a, scope));
    fs.writeFileSync(b + '.csv', sheetCSV(scope));
    console.log(`${b}.md・${b}.csv（${scope.length} 項目）`);
  } else if (cmd === 'record') {
    const { errors, rows } = checkRows(C, fs.readFileSync(a, 'utf8'));
    const n = (k) => rows.filter(r => r.result === k).length;
    console.log(`OK ${n('ok')}・要修正 ${n('fix')}・未確認 ${n('unchecked')}`);
    for (const r of rows.filter(x => x.result === 'fix')) console.log(`  要修正 ${r.id}：${r.memo}`);
    if (errors.length) { console.log(`誤り ${errors.length} 件（記録しません）`); for (const e of errors) console.log('  ' + e); process.exit(1); }
    if (b !== '--write') { console.log('検査だけ（記録するには --write）'); process.exit(0); }
    const files = applyRows(C, rows);
    execFileSync(process.env.PYTHON || 'python3', [path.join(ROOT, 'tools/build_app_data.py')], { stdio: 'inherit' });
    try { execFileSync('node', [path.join(ROOT, 'tools/link_audit.mjs')], { stdio: 'pipe' }); }
    catch (e) { console.log('記録のあとの検査で誤りが出ました（git で戻してください）：\n' + String(e.stdout || '').split('\n').slice(-15).join('\n')); process.exit(1); }
    console.log(`記録しました：${files.join('・')}。data/ を作り直しました`);
  } else {
    console.log('使い方：scope 講義ID ／ sheet 講義ID 出力 ／ record CSV [--write]');
    process.exit(2);
  }
}
