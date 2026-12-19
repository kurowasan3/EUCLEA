#!/usr/bin/env node
// 知識体系の監査（docs/design/KNOWLEDGE_CLOSURE_DESIGN.md §4）
//   node tools/kb_audit.mjs          → docs/audit/kb-closure-report.md を書く
//   node tools/kb_audit.mjs --check  → 文書が今のデータと合っているか（古ければ失敗）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { indexKB, auditKB, proofFacts, inheritedUnregistered, UNREGISTERED_KINDS, LINK_KINDS } from '../js/kb.js';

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
const text = L.join('\n') + '\n';
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== text) { console.log('docs/audit/kb-closure-report.md が古い → node tools/kb_audit.mjs'); process.exit(1); }
  console.log(`知識体系の監査：未登録（直接 ${A.directUnregistered.length}・さかのぼり ${A.indirectUnregistered.length}）・循環 ${Object.values(A.cycles).flat().length}・孤立 ${A.isolated.length}・重複 ${A.duplicates.length}`);
} else { fs.writeFileSync(out, text); console.log('wrote', path.relative(root, out)); }
