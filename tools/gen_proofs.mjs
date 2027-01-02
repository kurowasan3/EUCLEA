#!/usr/bin/env node
// 証明・導出の練習を、知識体系の定理の証明から規則で作る（Phase 4。docs/design/LEARNING_SYSTEM_DESIGN.md §8・§21）
//   node tools/gen_proofs.mjs            # 足りない練習を作る（既にある練習は 1 バイトも変えない）
//   node tools/gen_proofs.mjs --check    # 作るものの数だけを表示（書きかえない）
//
//   作った練習はすべて AI 作成・人の確認前（review.status: draft）。規則で作るのは「練習の設定」（どの段を問うか、選択肢）だけで、
//   正解は練習に書かず、採点のときに定理の証明の構造から決める（js/proofs.js）。
//   規則：
//     order      … 並べ替えに使える定理（段 3 以上・段の番号を含む段に display がある）すべて。段が 6 以上なら最初の段を固定して見せる
//     justify    … 根拠に定理を挙げた段を最大 3 つ。選択肢は、正解（各段の根拠の定理）と、紛らわしい候補。
//                  候補は同じ分野の定理のうち、この証明で使わず、正解の定理と「証明で使う・使われる」の関係（たどれるもの全部）にないもの。
//                  ほかの正しい根拠になり得る定理を選択肢に入れないための規則で、完全ではない（人の確認で見る）
//     hypothesis … 「その仮定だけを破り、結論も成り立たない例」があり、正解でない選択肢（ほかの仮定を破る例・誤解しやすい点・仮定をすべてみたす例）も作れる仮定。
//                  1 定理に 1 問（正解の多い仮定）
//     write      … 段が 2 つ以上の証明すべて
//     blank      … 下の BLANKS に書いた空欄だけ（空欄の式と答えは人が読んで確かめる対象）
//   例・反例に id が無いと選択肢にできないので、人の確認前の定理の failures・examples に id（x.<分野>.<定理>.f1 など）を付ける。
//   人の確認済みの定理は書きかえない（照合値が変わり、確認が無効になるため）。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, orderReadiness, reviewOf } from '../js/kb.js';
import { proofBasis, validateProof } from '../js/proofs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const W = (p, d) => fs.writeFileSync(path.join(ROOT, p), JSON.stringify(d, null, 2) + '\n');
const CREATED = '2027-01-02';
const CHECK = process.argv.includes('--check');

// 空欄補充の設定：段の表示の文の式の中にちょうど 1 回ある部分（tex）と、その答え（式。answer.js で採点）
//   答えの式は answer.js で読める形（1 文字の変数・abs・exp など）。添字や記号で書けない量は placeholder で文字の置き方を示す
export const BLANKS = {
  't.an.mvt': [{ step: 'S1', tex: '\\frac{f(b)-f(a)}{b-a}', answer: '(q-p)/(b-a)', placeholder: 'f(a) を p、f(b) を q と書く' }],
  't.an.triangle-inequality': [{ step: 'S3', tex: '|a-b|+|b|', answer: 'abs(a-b)+abs(b)', placeholder: '絶対値は |…| か abs(…)' }],
  't.an.exp-properties': [{ step: 'S6', tex: 'ce^{ct}', answer: 'c*exp(c*t)' }],
  't.sr.ratio-test': [{ step: 'S2', tex: 'a_Ns^{n-N}', answer: 'A*s^(n-N)', placeholder: 'a_N を A と書く' }],
  't.la.cauchy-schwarz': [
    { step: 'S2', tex: '-\\frac{x\\cdot y}{\\|y\\|^2}', answer: '-p/q', placeholder: 'x·y を p、‖y‖² を q と書く' },
    { step: 'S3', tex: '(\\|x\\|+\\|y\\|)^2', answer: '(p+q)^2', placeholder: '‖x‖ を p、‖y‖ を q と書く' },
  ],
  't.de.gronwall': [
    { step: 'S2', tex: 'Ce^{-L(t-t_0)}', answer: 'C*exp(-L*(t-s))', placeholder: 't₀ を s と書く' },
    { step: 'S4', tex: 'Ce^{L(t-t_0)}', answer: 'C*exp(L*(t-s))', placeholder: 't₀ を s と書く' },
  ],
};

const th = J('content/knowledge/theorems.json');
const kbDoc = { schema: 'euclea.kb/2', concepts: J('content/knowledge/concepts.json').records, theorems: th.records, links: [], comparisons: J('content/knowledge/comparisons.json').records };

// ---------------------------------------------------------------- 1. 例・反例に id を付ける（人の確認前の定理だけ）
let idsAdded = 0;
const used = new Set();
const collect = (r) => { for (const k of ['examples', 'nonExamples', 'failures']) for (const x of r[k] || []) if (x.id) used.add(x.id); };
kbDoc.concepts.forEach(collect); kbDoc.theorems.forEach(collect);
for (const t of kbDoc.theorems) {
  if (t.review && t.review.status === 'reviewed') continue;
  const [, area, name] = t.id.split('.');
  for (const [k, pre] of [['failures', 'f'], ['examples', 'e']]) {
    let i = 0;
    for (const x of t[k] || []) {
      i++;
      if (x.id) continue;
      let id = `x.${area}.${name}.${pre}${i}`;
      while (used.has(id)) id += 'x';
      // id は text の前に置く（既存の記録と同じ並び）
      const nx = { id, ...x };
      t[k][t[k].indexOf(x)] = nx;
      used.add(id); idsAdded++;
    }
  }
}

// ---------------------------------------------------------------- 2. 練習を作る
const K = indexKB(kbDoc);
const T = K.all.filter(r => r.type === 'theorem');
const theoremUses = (s) => (s.uses || []).map(u => K.resolve(u)).filter(r => r && r.type === 'theorem').map(r => r.id);
// 定理どうしの「証明で使う」関係と、その推移的な閉包（使う側・使われる側の両方）
const usesOf = new Map(T.map(t => [t.id, new Set((t.proof.steps || []).flatMap(theoremUses))]));
function closure(id, dir) {
  const out = new Set(), stack = [id];
  while (stack.length) {
    const x = stack.pop();
    const next = dir === 'down' ? [...(usesOf.get(x) || [])] : T.filter(t => (usesOf.get(t.id) || new Set()).has(x)).map(t => t.id);
    for (const y of next) if (!out.has(y)) { out.add(y); stack.push(y); }
  }
  return out;
}
const seeded = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return () => { h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }; };
const shuffle = (a, seed) => { const r = seeded(seed), x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const base = (t, fmt, extra) => ({
  id: `pf.${t.id.split('.')[1]}.${t.id.split('.')[2]}.${fmt}`, kind: 'proof', theorem: t.id, format: fmt,
  field: t.fields[0], ...(t.units && t.units.length ? { units: t.units } : {}), ...extra,
  basis: proofBasis(t),
  provenance: { author: 'ai', created: CREATED, method: 'tools/gen_proofs.mjs（規則で作成）' },
  review: { status: 'draft', reviewer: null, reviewed: null },
});
function make(t) {
  const out = [], steps = t.proof.steps;
  // order
  if (orderReadiness(t).eligible) out.push(base(t, 'order', {
    title: `${t.name}：証明を組み立てる`, pdiff: steps.length >= 5 ? 2 : 1,
    prompt: `「${t.name}」の証明の段を、正しい順に並べる。`,
    ...(steps.length >= 6 && !(steps[0].from || []).length ? { given: [steps[0].id] } : {}),
    hints: ['各段が、どの段の結果を使っているかに注目する。', 'ほかの段の結果を使わない段から考える。'],
  }));
  // justify
  const cand = steps.filter(s => theoremUses(s).length);
  if (cand.length) {
    const pick = cand.length <= 3 ? cand : [cand[0], cand[Math.floor(cand.length / 2)], cand[cand.length - 1]];
    const right = [...new Set(pick.flatMap(theoremUses))];
    const usedHere = new Set(steps.flatMap(theoremUses));
    const related = new Set(right.flatMap(r => [...closure(r, 'down'), ...closure(r, 'up')]));
    const pool = (f) => T.filter(x => x.id !== t.id && !usedHere.has(x.id) && !related.has(x.id) && !right.includes(x.id) && f(x)).map(x => x.id);
    let extra = shuffle(pool(x => x.fields[0] === t.fields[0]), t.id);
    if (right.length + extra.length < 4) extra = [...extra, ...shuffle(pool(x => x.fields[0] !== t.fields[0] && x.area === t.area), t.id + 'a')];
    const opts = shuffle([...right, ...extra.slice(0, Math.max(0, 4 - right.length))], t.id + 'o');
    if (opts.length >= 3) out.push(base(t, 'justify', {
      title: `${t.name}：各段の根拠`, pdiff: extra.some(e => K.resolve(e).fields[0] === t.fields[0]) ? 2 : 1,
      prompt: `「${t.name}」の証明で、問われている段がどの定理を使っているかを選ぶ。`,
      targets: pick.map(s => s.id), options: opts,
      hints: ['その段で「何から何を導いているか」を言葉にしてから、それを保証する定理を探す。'],
    }));
  }
  // hypothesis
  const items = [...(t.failures || []).filter(f => f.id).map(f => ({ id: f.id, v: f.violates || [], kind: f.kind || null })), ...(t.examples || []).filter(e => e.id).map(e => ({ id: e.id, v: [], kind: 'example' }))];
  let best = null;
  for (const h of t.hypotheses || []) {
    const good = items.filter(x => x.v.length === 1 && x.v[0] === h.id && x.kind !== 'misconception' && x.kind !== 'example');
    const bad = items.filter(x => !good.includes(x));
    if (good.length && bad.length && (!best || good.length > best.good.length)) best = { h, good, bad };
  }
  if (best) {
    const opts = shuffle([...best.good.slice(0, 3), ...best.bad.slice(0, Math.max(1, 4 - Math.min(3, best.good.length)))], t.id + 'h').map(x => x.id);
    out.push(base(t, 'hypothesis', {
      title: `${t.name}：仮定 ${best.h.id} は外せるか`, pdiff: 1,
      prompt: `「${t.name}」の仮定 ${best.h.id} の役割を、例で確かめる。`,
      drop: best.h.id, options: opts,
      hints: [`「仮定が成り立たない」と「結論が成り立たない」は別のこと。ほかの仮定はすべてみたし、${best.h.id} だけを破る例を選ぶ。`],
    }));
  }
  // blank
  for (const b of BLANKS[t.id] || []) {
    out.push(base(t, 'blank', {
      title: `${t.name}：空欄の式`, pdiff: 1, prompt: `「${t.name}」の証明の空欄の式を埋める。`,
      blanks: (BLANKS[t.id] || []).map(({ step, tex, answer, placeholder }) => ({ step, tex, answer, ...(placeholder ? { placeholder } : {}) })),
      hints: ['空欄の前後の式とのつながり（代入・変形）を確かめる。'],
    }));
    break;
  }
  // write
  if (steps.length >= 2) out.push(base(t, 'write', {
    title: `${t.name}：自分で証明を書く`, pdiff: steps.length >= 5 ? 3 : 2,
    prompt: `「${t.name}」を証明する。`,
    hints: ['仮定を 1 つずつ書き出し、結論を示すのにどれをどこで使うかを先に決める。'],
  }));
  return out;
}

// 既存の練習（content/proofs/*.json）は残し、無い ID だけを足す
const files = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'content/proofs')).filter(f => f.endsWith('.json'))) files.set(f.replace(/\.json$/, ''), J(`content/proofs/${f}`));
const have = new Set([...files.values()].flatMap(d => d.records.map(r => r.id)));
let added = 0;
const byFmt = {};
for (const t of T) for (const p of make(t)) {
  if (have.has(p.id)) continue;
  const v = validateProof(p, { kb: K });
  if (!v.ok) { console.error(`作れない：${p.id}：${v.errors.join(' / ')}`); continue; }
  if (!files.has(p.field)) files.set(p.field, { schema: 'euclea.proof/1', note: '証明・導出の練習（docs/design/LEARNING_SYSTEM_DESIGN.md §8）。正解は書かず、採点のときに知識体系の証明の構造から決める', records: [] });
  files.get(p.field).records.push(p);
  byFmt[p.format] = (byFmt[p.format] || 0) + 1; added++;
}
console.log(`例・反例に付けた id：${idsAdded}　足した練習：${added}（${Object.entries(byFmt).map(([k, v]) => `${k} ${v}`).join('・')}）`);
if (!CHECK) {
  W('content/knowledge/theorems.json', th);
  for (const [f, d] of files) W(`content/proofs/${f}.json`, d);
}
