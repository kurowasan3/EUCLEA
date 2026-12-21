#!/usr/bin/env node
// 知識体系の監査（docs/design/KNOWLEDGE_CLOSURE_DESIGN.md §4）
//   node tools/kb_audit.mjs          → docs/audit/kb-closure-report.md を書く
//   node tools/kb_audit.mjs --check  → 文書が今のデータと合っているか（古ければ失敗）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, auditKB, proofFacts, inheritedUnregistered, UNREGISTERED_KINDS, LINK_KINDS, LINK_USAGE, EVIDENCE_IN, validateKB, sizeConditionCandidates, multiPartCandidates, learningPath, PATH_STAGES } from '../js/kb.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/audit/kb-closure-report.md');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const kb = { schema: 'euclea.kb/2', concepts: J('content/knowledge/concepts.json').records, theorems: J('content/knowledge/theorems.json').records, links: J('content/knowledge/problem-links.json').links };
const K = indexKB(kb), A = auditKB(K);
const name = (id) => `${K.byId.get(id).name}（\`${id}\`）`;
const list = (ids) => ids.length ? ids.map(id => `- ${name(id)}`).join('\n') : '- なし';
const L = [];
L.push('# 知識体系の監査（自動生成）', '',
  '`node tools/kb_audit.mjs` が `content/knowledge/` から作る。手で書き換えない（`--check` で、データと合っているかをテストが確かめる）。',
  'ここに出るのは参照・依存の**形**の監査で、数学的内容の正しさは確かめていない。項目・関係はすべて AI が作成し、人の確認はまだ。', '',
  '## 件数', '',
  `- 概念 ${A.counts.concepts}・定理 ${A.counts.theorems}（うち基本公式 ${K.theorems.filter(t => t.kind === 'identity').length}）・問題との関係 ${A.counts.links}`,
  `- 局所補題 ${K.theorems.reduce((s, t) => s + ((t.proof.lemmas || []).length), 0)}（${K.theorems.filter(t => (t.proof.lemmas || []).length).length} 定理）`, '',
  '## 未登録の根拠', '',
  `- 直接の未登録の根拠をもつ定理：${A.directUnregistered.length}`,
  `- 証明の依存を辿って未登録の根拠に行き着く定理：${A.indirectUnregistered.length}`, '');
if (A.unregisteredFacts.length) { L.push('| 種類 | 事実 | 出現箇所 |', '|---|---|---|'); for (const f of A.unregisteredFacts) L.push(`| ${UNREGISTERED_KINDS[f.kind]} | ${f.text.replace(/\|/g, '\\|')} | ${f.at.join('、')} |`); L.push(''); }
else L.push('証明の段・局所補題に書いた未登録の根拠はない。', '');
L.push('注意：これは「証明の段に書いた根拠がすべて登録済み」という意味で、段の文の中で暗黙に使っている初等的な事実（実数・体の演算、不等式の変形、数学的帰納法、平方完成など）まで洗い出したことは意味しない。どの事実を根拠として書くかは AI の判断で、人の確認はまだ。', '');
L.push('### 説明の文の中で「未登録」と書いた事実（証明の根拠ではない）', '');
L.push(A.explanationNotes.length ? A.explanationNotes.map(n => `- ${name(n.id)}：${n.text.join(' ')}`).join('\n') : '- なし', '');
L.push('## 循環', '');
for (const [v, cs] of Object.entries(A.cycles)) L.push(`- ${v}：${cs.length ? cs.map(c => c.join(' → ')).join('；') : 'なし'}`);
L.push('', '## 重複（名前・別名・命題の文）', '', A.duplicates.length ? A.duplicates.map(d => `- ${d.what}「${d.value}」：${d.ids.join('・')}`).join('\n') : '- なし', '');
L.push('## 孤立した項目（どのグラフにも辺がなく、関係・問題との関係もない）', '', list(A.isolated), '');
L.push('## 証明で参照されていない登録項目', '', 'どの定理の証明の段・局所補題の uses にも現れない項目。誤りではない（命題の到達点の定理や、問題・説明で使う概念）。', '',
  `### 概念（${A.unreferencedInProofs.concepts.length}）`, '', list(A.unreferencedInProofs.concepts), '', `### 定理（${A.unreferencedInProofs.theorems.length}）`, '', list(A.unreferencedInProofs.theorems), '');
L.push('## 問題との関係', '', `- 合計 ${A.links.total}（未確認 ${A.links.unreviewed}）`, ...Object.entries(LINK_KINDS).map(([k, l]) => `- ${l}：${A.links.byKind[k] || 0}`), '',
  `### 関係のない項目（${A.links.withoutLinks.length}）`, '', list(A.links.withoutLinks), '');
L.push('## 定理ごとの証明の根拠', '', '| 定理 | 定義 | 定理・補題 | 基本公式 | 局所補題 | 未登録（直接） | 未登録（さかのぼり） |', '|---|---|---|---|---|---|---|');
for (const t of K.theorems) { const F = proofFacts(K, t); L.push(`| ${t.name} | ${F.definition.length} | ${F.theorem.length} | ${F.identity.length} | ${F.local_lemma.length} | ${F.unregistered.length} | ${inheritedUnregistered(K, t.id).length} |`); }
// ---------------------------------------------------------------- Phase 8・9：監査の記録・前の Phase との比較・学習経路・関係の使われ方
const FND = J('content/knowledge/verification-findings.json');
const CAT = { 'proof-gap': '証明の不備', hypothesis: '仮定・条件', omission: '説明の省略', unregistered: '未登録の事実', reference: '本文の参照', link: '問題との関係', path: '学習経路', check: '検査の不足', record: '記録・報告' };
const ST = { fixed: '修正', open: '未解決', wontfix: '修正しない', noissue: '問題なし' };
const fixture = (d) => ({ schema: 'euclea.kb/2', concepts: J(`${d}/concepts.json`).records, theorems: J(`${d}/theorems.json`).records, links: J(`${d}/problem-links.json`).links });
const p7 = fixture('tests/fixtures/kb-v2-phase7'), p8 = fixture('tests/fixtures/kb-v2-phase8'), p9 = fixture('tests/fixtures/kb-v2-phase9');
const K7 = indexKB(p7), K8 = indexKB(p8), K9 = indexKB(p9), w7 = validateKB(p7, {}).warnings, w8 = validateKB(p8, {}).warnings, w9 = validateKB(p9, {}).warnings, wNow = validateKB(kb, {}).warnings;
const cnt = (ws, re) => ws.filter(w => re.test(w)).length;
const idx = J('data/index.json'), lvOf = new Map(idx.problems.map(e => [e.id, e.lv]));
const pathSizes = (KK) => { const z = Object.fromEntries(PATH_STAGES.map(st => [st.key, []])); for (const r of KK.all) for (const st of learningPath(KK, r.id, { level: (p) => lvOf.get(p) }).stages) z[st.key].push(st.items.length); return z; };
const sizesTable = (cols) => ['| 段階 | ' + cols.map(c => `${c[0]}（平均・最大）`).join(' | ') + ' |', '|---|' + cols.map(() => '---|').join(''),
  ...PATH_STAGES.map(st => `| ${st.name} | ${cols.map(([, z]) => `${(z[st.key].reduce((a, b) => a + b, 0) / z[st.key].length).toFixed(1)}・${Math.max(...z[st.key])}`).join(' | ')} |`)];
// 記録の状態：ある Phase の終わりの状態は、それより後の Phase で書いた history（変更前の状態）から戻す
const statusAt = (f, ph) => { const h = (f.history || []).filter(x => x.phase > ph).sort((a, b) => a.phase - b.phase)[0]; return h ? h.from : f.status; };
// ある Phase の終わりの集計には、その Phase までに見つけた記録（ID の V 番号がその Phase 以下）だけを入れる
const foundIn = (f) => +f.id.match(/^V(\d+)-/)[1];
const sel = (pfx, ph) => FND.findings.filter(f => (!pfx || f.id.startsWith(pfx + '-')) && (!ph || foundIn(f) <= ph)).map(f => ({ ...f, status: ph ? statusAt(f, ph) : f.status }));
const COUNT = { 'kb.concepts': K.concepts.length, 'kb.theorems': K.theorems.length, 'kb.links': K.links.length,
  'kb8.concepts': K8.concepts.length, 'kb8.theorems': K8.theorems.length, 'kb8.links': K8.links.length, 'kb7.concepts': K7.concepts.length, 'kb7.theorems': K7.theorems.length, 'kb7.links': K7.links.length,
  'kb9.concepts': K9.concepts.length, 'kb9.theorems': K9.theorems.length, 'kb9.links': K9.links.length }, IDS = {};
for (const [k, pfx, ph] of [['v8@8', 'V8', 8], ['v8', 'V8', null], ['v9@9', 'V9', 9], ['v9', 'V9', null], ['v10', 'V10', null], ['all@9', null, 9], ['all', null, null]]) {
  const fs = sel(pfx, ph);
  COUNT[`${k}.total`] = fs.length;
  for (const s of Object.keys(ST)) { COUNT[`${k}.${s}`] = fs.filter(f => f.status === s).length; IDS[`${k}.${s}`] = fs.filter(f => f.status === s).map(f => f.id); }
  COUNT[`${k}.major`] = fs.filter(f => f.severity === 'major').length; IDS[`${k}.major`] = fs.filter(f => f.severity === 'major').map(f => f.id);
  COUNT[`${k}.notfixed`] = fs.filter(f => f.status !== 'fixed').length; IDS[`${k}.notfixed`] = fs.filter(f => f.status !== 'fixed').map(f => f.id);
  IDS[`${k}.changed`] = fs.filter(f => (f.history || []).length).map(f => f.id); COUNT[`${k}.changed`] = IDS[`${k}.changed`].length;
}
// ある Phase で状態を変えた記録（history の phase）
for (const ph of [9, 10]) { IDS[`changed.p${ph}`] = FND.findings.filter(f => (f.history || []).some(h => h.phase === ph)).map(f => f.id); COUNT[`changed.p${ph}`] = IDS[`changed.p${ph}`].length; }
const changedLine = (ph) => IDS[`changed.p${ph}`].length ? IDS[`changed.p${ph}`].map(id => { const f = FND.findings.find(x => x.id === id), h = f.history.find(x => x.phase === ph); return `${id}（${ST[h.from]} → ${ST[h.to]}）`; }).join('、') : 'なし';
const countLine = (k) => `${COUNT[`${k}.total`]} 件（${Object.entries(ST).map(([s, l]) => `${l} ${COUNT[`${k}.${s}`]}`).join('・')}。うち重いもの ${COUNT[`${k}.major`]}）`;
// 状態は今のもの。atPh を渡すと、その Phase の終わりと違う記録に「（Phase n の終わりは…）」を添える
const findingsTable = (fs, atPh) => ['| ID | 対象 | 箇所 | 分類 | 重さ | 状態 | 内容 |', '|---|---|---|---|---|---|---|',
  ...fs.map(f => { const at = atPh ? statusAt(f, atPh) : f.status; return `| ${f.id} | \`${f.target}\` | ${f.where} | ${CAT[f.category]} | ${f.severity === 'major' ? '重' : '軽'} | ${ST[f.status]}${at !== f.status ? `（Phase ${atPh} の終わりは${ST[at]}）` : ''} | ${f.summary.replace(/\|/g, '\\|')} |`; })];
// ---- Phase 8 の文書の自動生成の部分（Phase 8 の終わりのデータ tests/fixtures/kb-v2-phase8 から。状態だけは今のもの）
const v8 = FND.findings.filter(f => f.id.startsWith('V8-'));
const block = [];
block.push('### 監査の記録（`content/knowledge/verification-findings.json` の V8-）', '',
  `Phase 8 の終わり：${countLine('v8@8')}。`, `今（後の Phase で状態を変えたものを含む）：${countLine('v8')}。`,
  'すべて AI による監査で、人の確認はまだ。', '', ...findingsTable(v8, 8));
block.push('', '### Phase 7 との比較（Phase 8 の終わりのデータ）', '', '| 項目 | Phase 7 | Phase 8 |', '|---|---|---|',
  `| 概念・定理 | ${K7.concepts.length}・${K7.theorems.length} | ${K8.concepts.length}・${K8.theorems.length} |`,
  `| 問題との関係 | ${K7.links.length} | ${K8.links.length} |`,
  `| 検査の警告：本文の参照 | ${cnt(w7, /本文の参照/)} | ${cnt(w8, /本文の参照/)} |`,
  `| 検査の警告：同じ問題と項目の関係が複数 | ${cnt(w7, /同じ問題と項目の関係が複数/)} | ${cnt(w8, /同じ問題と項目の関係が複数/)} |`,
  `| 大きさの条件の食い違いの候補 | ${sizeConditionCandidates(K7).length} | ${sizeConditionCandidates(K8).length} |`,
  `| 説明の中の「未登録」 | ${auditKB(K7).explanationNotes.length} | ${auditKB(K8).explanationNotes.length} |`,
  `| 学習経路で欠けていた必要な定義（延べ） | ${FND.findings.find(f => f.id === 'V8-19').before.missingTotal}（修正前のコードで計測） | ${FND.findings.find(f => f.id === 'V8-19').after.missingTotal} |`, '',
  '### 問題との関係の使われ方・根拠の場所（Phase 8 の終わり）', '',
  ...Object.entries(LINK_USAGE).map(([k, l]) => `- ${l}：${K8.links.filter(x => x.usage === k).length}`),
  ...Object.entries(EVIDENCE_IN).map(([k, l]) => `- 根拠が${l}：${K8.links.filter(x => x.evidenceIn === k).length}`),
  `- 種類が複数（secondaryKinds）：${K8.links.filter(x => (x.secondaryKinds || []).length).length}`, '',
  '### 学習経路の段階ごとの項目数（全項目の経路、Phase 8 の終わりのデータを今のコードで）', '', ...sizesTable([['Phase 8', pathSizes(K8)]]));
const blockText = block.join('\n');
// ---- Phase 9 の文書の自動生成の部分
const v9 = FND.findings.filter(f => f.id.startsWith('V9-'));
const withParts = (KK) => KK.theorems.filter(t => (t.conclusionParts || []).length);
const shown = (KK) => withParts(KK).filter(t => t.conclusionParts.every(c => t.proof.steps.some(s => (s.shows || []).includes(c.id))));
const mp9 = multiPartCandidates(K9), mp = multiPartCandidates(K);
const b9 = [];
b9.push('### 監査の記録（`content/knowledge/verification-findings.json` の V9-）', '', `Phase 9 の終わり：${countLine('v9@9')}。`, `今（後の Phase で状態を変えたものを含む）：${countLine('v9')}。`, 'すべて AI による監査で、人の確認はまだ。', '', ...findingsTable(v9, 9),
  '', `Phase 9 で状態を変えた記録：${changedLine(9)}。`,
  `記録全体（Phase 9 の終わり）：${countLine('all@9')}。`);
b9.push('', '### Phase 8 との比較（Phase 9 の終わりのデータ tests/fixtures/kb-v2-phase9）', '', '| 項目 | Phase 8 | Phase 9 |', '|---|---|---|',
  `| 概念・定理 | ${K8.concepts.length}・${K8.theorems.length} | ${K9.concepts.length}・${K9.theorems.length} |`,
  `| 問題との関係 | ${K8.links.length} | ${K9.links.length} |`,
  `| 結論の部分（C#）を分けた定理 | ${withParts(K8).length} | ${withParts(K9).length} |`,
  `| そのうち、すべての部分を示す段（shows）がある定理 | ${shown(K8).length} | ${shown(K9).length} |`,
  `| 検査の警告：結論の部分を示す段がない | ${cnt(w8, /を示す段（shows）がありません/)} | ${cnt(w9, /を示す段（shows）がありません/)} |`,
  `| 検査の警告（すべて） | ${w8.length} | ${w9.length} |`, '',
  `### 結論の部分を分けていない、命題が複数の部分からなりそうな定理（Phase 9 の終わり：${mp9.length}、V9-05）`, '',
  '文の形（(i)(ii)…・「特に」・「同様」・「さらに」）からの機械的な候補。すべてが分けるべきものとは限らない。', '',
  ...(mp9.length ? mp9.map(x => `- ${name(x.id)}：${x.why.join('・')}`) : ['- なし']), '',
  '### 学習経路の段階ごとの項目数（全項目の経路）', '', ...sizesTable([['Phase 8', pathSizes(K8)], ['Phase 9', pathSizes(K9)]]));
const b9Text = b9.join('\n');
// ---- Phase 10 の文書の自動生成の部分（今のデータと Phase 9 の終わりのデータ）
const v10 = FND.findings.filter(f => f.id.startsWith('V10-'));
const nLemmas = (KK) => KK.theorems.reduce((s, t) => s + ((t.proof.lemmas || []).length), 0);
const b10 = [];
b10.push('### 監査の記録（`content/knowledge/verification-findings.json` の V10-）', '', `${countLine('v10')}。すべて AI による監査で、人の確認はまだ。`, '', ...findingsTable(v10, null),
  '', `Phase 10 で状態を変えた記録：${changedLine(10)}。`, `記録全体：${countLine('all')}。`);
b10.push('', '### Phase 9 との比較', '', '| 項目 | Phase 9 | Phase 10 |', '|---|---|---|',
  `| 概念・定理 | ${K9.concepts.length}・${K9.theorems.length} | ${K.concepts.length}・${K.theorems.length} |`,
  `| 問題との関係 | ${K9.links.length} | ${K.links.length} |`,
  `| 局所補題 | ${nLemmas(K9)} | ${nLemmas(K)} |`,
  `| 結論の部分（C#）を分けた定理 | ${withParts(K9).length} | ${withParts(K).length} |`,
  `| そのうち、すべての部分を示す段（shows）がある定理 | ${shown(K9).length} | ${shown(K).length} |`,
  `| 命題が複数の部分からなりそうなのに分けていない定理の候補（V9-05） | ${mp9.length} | ${mp.length} |`,
  `| 検査の警告（すべて） | ${w9.length} | ${wNow.length} |`, '',
  `### 結論の部分を分けていない、命題が複数の部分からなりそうな定理（今：${mp.length}）`, '',
  ...(mp.length ? mp.map(x => `- ${name(x.id)}：${x.why.join('・')}`) : ['- なし']), '',
  '### 学習経路の段階ごとの項目数（全項目の経路）', '', ...sizesTable([['Phase 9', pathSizes(K9)], ['Phase 10', pathSizes(K)]]));
const b10Text = b10.join('\n');
L.push('', '## Phase 8 の監査（docs/audit/phase8-mathematical-verification.md）', '', blockText, '', '## Phase 9 の再検証（docs/audit/phase9-proof-presentation.md）', '', b9Text, '', '## Phase 10 の修正（docs/audit/phase10-proof-fixes.md）', '', b10Text);
const text = L.join('\n') + '\n';
// ---- 文書の手書きの部分の件数（<!--n:キー-->値<!--/n-->）と ID の一覧（<!--ids:キー--> … <!--/ids-->）を JSON と合わせる
const DOCS = [
  ['docs/audit/phase8-mathematical-verification.md', '<!-- 自動生成ここから（node tools/kb_audit.mjs） -->', '<!-- 自動生成ここまで -->', blockText],
  ['docs/audit/phase9-proof-presentation.md', '<!-- 自動生成ここから（node tools/kb_audit.mjs・phase9） -->', '<!-- 自動生成ここまで（phase9） -->', b9Text],
  ['docs/audit/phase10-proof-fixes.md', '<!-- 自動生成ここから（node tools/kb_audit.mjs・phase10） -->', '<!-- 自動生成ここまで（phase10） -->', b10Text],
  ['docs/audit/phase10d-fixes.md', null, null, null],
  ['README.md', null, null, null],
];
const idTokens = (s) => { const out = []; for (const m of s.matchAll(/V(\d+)-(\d+)((?:・\d+)*)/g)) { out.push(`V${m[1]}-${m[2]}`); for (const x of m[3].split('・').filter(Boolean)) out.push(`V${m[1]}-${x}`); } return out; };
const problems = [];
const render = (rel, b0, b1, body) => {
  const P = path.join(root, rel), cur = fs.existsSync(P) ? fs.readFileSync(P, 'utf8') : '';
  let t = cur;
  if (b0) { if (!t.includes(b0)) problems.push(`${rel}：自動生成の目印がない`); else t = t.replace(new RegExp(`${b0}[\\s\\S]*?${b1}`), () => `${b0}\n${body}\n${b1}`); }
  t = t.replace(/<!--n:([a-z0-9@.]+)-->([\s\S]*?)<!--\/n-->/g, (m, k) => { if (!(k in COUNT)) { problems.push(`${rel}：件数のキー「${k}」がない`); return m; } return `<!--n:${k}-->${COUNT[k]}<!--/n-->`; });
  for (const m of t.matchAll(/<!--ids:([a-z0-9@.]+)-->([\s\S]*?)<!--\/ids-->/g)) {
    if (!(m[1] in IDS)) { problems.push(`${rel}：ID の一覧のキー「${m[1]}」がない`); continue; }
    const a = [...new Set(idTokens(m[2]))].sort(), b = [...IDS[m[1]]].sort();
    if (a.join() !== b.join()) problems.push(`${rel}：一覧「${m[1]}」の ID が監査の記録と合わない（文書 ${a.join('・') || 'なし'}、記録 ${b.join('・') || 'なし'}）`);
  }
  return { P, cur, t };
};
const rendered = DOCS.map(d => render(...d));
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== text) { console.log('docs/audit/kb-closure-report.md が古い → node tools/kb_audit.mjs'); process.exit(1); }
  for (const r of rendered) if (r.cur !== r.t) { console.log(`${path.relative(root, r.P)} の自動生成の部分・件数が古い → node tools/kb_audit.mjs`); process.exit(1); }
  if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
  console.log(`知識体系の監査：未登録（直接 ${A.directUnregistered.length}・さかのぼり ${A.indirectUnregistered.length}）・循環 ${Object.values(A.cycles).flat().length}・孤立 ${A.isolated.length}・重複 ${A.duplicates.length}・監査の記録 ${countLine('all')}`);
} else {
  fs.writeFileSync(out, text); console.log('wrote', path.relative(root, out));
  for (const r of rendered) if (r.cur !== r.t) { fs.writeFileSync(r.P, r.t); console.log('wrote', path.relative(root, r.P)); }
  if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
}
