// 分野の区分（v0.16・v0.20）：幾何の大区分・大学院コース（代数幾何学）・環論から移した問題・分野名の変更（Phase 5）
//   node tests/fields.test.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
globalThis.fetch = async (url) => {
  const p = path.join(root, String(url).split('?')[0]);
  if (!fs.existsSync(p)) return { ok: false, status: 404, json: async () => { throw new Error('404'); } };
  const text = fs.readFileSync(p, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(text) };
};
const CAT = await import('../js/catalog.js');
let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

const tax = J('content/taxonomy.json');
const byKey = Object.fromEntries(tax.fields.map(f => [f.key, f]));
const sorted = tax.fields.slice().sort((a, b) => a.order - b.order);

// ---- 幾何：4つの大区分と、その下の今の6分野（分野ID は変えない）
const ge = sorted.filter(f => f.subject === '幾何');
ok(JSON.stringify(ge.map(f => [f.key, f.group, f.name])) === JSON.stringify([
  ['GE-14', '集合と位相', '集合と位相'],
  ['GE-15', '古典幾何学', 'アフィン幾何・射影幾何'],   // v0.20（Phase 5、利用者の決定）：線形幾何・古典・現代幾何学から改名
  ['GE-17', '微分幾何学', '曲線と曲面'],
  ['GE-18', '微分幾何学', 'リーマン幾何'],
  ['GE-19', '微分幾何学', '多様体・微分トポロジー'],
  ['GE-16', '位相幾何学', '代数的位相幾何学'],   // v0.20：位相幾何から改名
]), '幾何の並び・大区分・分野名 ' + JSON.stringify(ge.map(f => [f.key, f.group, f.name])));
ok(new Set(tax.fields.map(f => f.order)).size === tax.fields.length, 'order は重複しない');
// 同じ科目の中で同じ大区分は続けて並ぶ（飛び飛びにならない）
for (const s of tax.subjects.map(x => x.name)) {
  const gs = sorted.filter(f => f.subject === s).map(f => f.group || null);
  const runs = gs.filter((g, i) => i === 0 || g !== gs[i - 1]);
  ok(runs.length === new Set(runs).size, `${s}：大区分が続けて並ぶ（${gs}）`);
}
ok(tax.fields.filter(f => f.group).every(f => f.subject === '幾何'), '大区分があるのは今は幾何だけ');

// ---- 大学院：代数幾何学
ok(byKey['AG-62'] && byKey['AG-62'].subject === '代数幾何学' && byKey['AG-62'].name === '代数幾何学', '分野 AG-62 代数幾何学');
ok(tax.subjects.some(s => s.id === 'AG' && s.name === '代数幾何学'), '科目 代数幾何学');

// ---- アプリ（catalog.js）
await CAT.loadCatalog();
const grad = CAT.COURSES.find(c => c.id === 'grad');
ok(grad && grad.name === '大学院' && !grad.exam && JSON.stringify(grad.subjects) === '["代数幾何学"]', 'コース 大学院（検定ではない・科目は代数幾何学）');
ok(CAT.courseOfField('AG-62') === 'grad', '代数幾何学は大学院コース');
ok(CAT.courseOfField('GE-17') === 'univ' && CAT.courseOfField('AL-10') === 'univ', '幾何・環論は大学数学のまま');
ok(JSON.stringify(CAT.courseFieldKeys('grad')) === '["AG-62"]', '大学院コースの分野は AG-62 だけ');
ok(CAT.levelNameOf(4, 'AG-62') === '院試難関' && CAT.levelNameOf(3, 'AG-62') === '院試', '大学院の難易度の名前は大学数学と同じ5段階');
ok(!CAT.courseFieldKeys('univ').includes('AG-62'), '大学数学コースに代数幾何学は入らない');
const sub = CAT.subjectsWithFields('univ').find(s => s.name === '幾何');
const groups = CAT.fieldGroups(sub.fields);
ok(JSON.stringify(groups.map(g => [g.name, g.fields.map(f => f.key)])) === JSON.stringify([
  ['集合と位相', ['GE-14']], ['古典幾何学', ['GE-15']], ['微分幾何学', ['GE-17', 'GE-18', 'GE-19']], ['位相幾何学', ['GE-16']],
]), 'fieldGroups：幾何は4つの大区分 ' + JSON.stringify(groups.map(g => [g.name, g.fields.map(f => f.key)])));
const an = CAT.subjectsWithFields('univ').find(s => s.name === '解析');
ok(!CAT.hasGroups(an.fields) && CAT.fieldGroups(an.fields).length === 1 && CAT.fieldGroups(an.fields)[0].name === null, '大区分の無い科目は見出しなしの1区分');
ok(CAT.fieldGroups([{ key: 'a', group: 'x' }, { key: 'b' }, { key: 'c', group: 'x' }]).map(g => g.name).join() === 'x,,x', 'fieldGroups は並びを変えない（続いている分だけまとめる）');
const idx = J('data/index.json');
ok(idx.fields.filter(f => f.subject === '幾何').every(f => f.group) && idx.fields.filter(f => f.subject !== '幾何').every(f => !('group' in f)), 'data/index.json の分野に大区分が書き出される');

// ---- 環論から移した問題：問題 ID は変えず field だけ AG-62。人の単元の割り当ては付けない
const ag = J('content/problems/AG-62.json'), al = J('content/problems/AL-10.json');
ok(ag.length === 127 && ag.every(p => p.field === 'AG-62' && /^AL-RNG-\d+$/.test(p.id)), `AG-62：127問・ID は AL-RNG- のまま（${ag.length}）`);
ok(al.length === 520 && al.every(p => p.field === 'AL-10'), `AL-10：520問（${al.length}）`);
ok(!ag.some(p => al.some(q => q.id === p.id)), '同じ問題が両方にない');
const syl = J('content/syllabus.json');
const sag = syl.fields.find(f => f.field === 'AG-62');
ok(sag && sag.units.length >= 10 && sag.units.every(u => u.problems.length === 0), '代数幾何学の単元表：単元はあり、問題の割り当て（人が行うもの）は空');
const pubAG = idx.problems.filter(e => e.f === 'AG-62');
ok(pubAG.length === 119, `アプリの代数幾何学 119問（公開分。${pubAG.length}）`);


// ---- v0.20（Phase 5）：分野名の変更。キー・問題・単元・学習記録のキーは変えず、名前と大区分の名前だけを変える。旧名は former に残して検索できる
{ const RENAMED = { 'GE-15': ['アフィン幾何・射影幾何', '線形幾何'], 'GE-16': ['代数的位相幾何学', '位相幾何'], 'AN-05': ['常微分方程式・力学系', '常微分方程式'], 'OT-23': ['数値解析・応用解析', '応用数学'] };
  ok(Object.entries(RENAMED).every(([k, [nm, old]]) => byKey[k].name === nm && JSON.stringify(byKey[k].former) === JSON.stringify([old])), '4 分野の新しい名前と旧名（former）');
  ok(tax.fields.filter(f => !RENAMED[f.key]).every(f => !f.former), 'ほかの分野は名前を変えていない（former なし）');
  ok(!tax.fields.some(f => f.group === '古典・現代幾何学'), '大区分「古典・現代幾何学」は「古典幾何学」に');
  const syl = J('content/syllabus.json');
  ok(syl.fields.every(f => f.name === byKey[f.field].name), 'シラバスの分野名は分類と同じ');
  const idx = J('data/index.json');
  ok(Object.entries(RENAMED).every(([k, [nm]]) => idx.fields.find(f => f.key === k).name === nm), 'アプリ用データの分野名');
  // 問題は名前の変更で 1 つも動かない（分野ごとの数・ID）
  const counts = (ps) => Object.fromEntries(Object.keys(RENAMED).map(k => [k, ps.filter(e => e.field === k).map(e => e.id).sort().join()]));
  ok(Object.keys(RENAMED).every(k => fs.existsSync(path.join(root, `content/problems/${k}.json`)) && J(`content/problems/${k}.json`).every(p => p.field === k)), '4 分野の問題ファイルと field はそのまま');
  ok(Object.keys(RENAMED).every(k => { const ids = new Set(J(`content/problems/${k}.json`).map(p => p.id)), es = idx.problems.filter(e => e.f === k); return es.length > 0 && es.every(e => ids.has(e.id)); }), 'アプリ用データでも 4 分野の問題は同じ分野のまま（ID は分野の問題ファイルのもの）');
  // 旧名で検索しても見つかる（検索の語に旧名を入れる）
  const search = new Map(J('data/search.json').items);
  ok(Object.entries(RENAMED).every(([k, [nm, old]]) => idx.problems.filter(e => e.f === k).length > 0 && idx.problems.filter(e => e.f === k).every(e => { const w = search.get(e.id) || '', n1 = nm.replace(/・/g, ''), n0 = old.replace(/・/g, ''); return w.includes(n1) && w.replace(n1, '').includes(n0);   /* 検索の語は「・」を除いて持つ */ })), '4 分野のすべての問題で、検索の語に新しい名前と旧名の両方が入る（新しい名前を除いても旧名が残る）'); }

console.log(`fields: ${pass} / ${pass + fail} 件 OK`);
process.exit(fail ? 1 : 0);
