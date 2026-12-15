// units.js（単元別の集計）の単体テスト：AI判定の候補を単元の数に混ぜない・未割り当てを別に数える・非公開の問題を数えない
import fs from 'node:fs';
import { indexUnits, statsOf, fieldUnitStats, latestResults } from '../js/units.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };

const d = {
  fields: { 'AN-01': [['AN-01.u01', '数列', 3], ['AN-01.u02', '級数', 2], ['AN-01.u03', '空の単元', 1]] },
  h: { P1: ['AN-01.u01'], P2: ['AN-01.u01', 'AN-01.u02'], GONE: ['AN-01.u02'] },
  ai: { P3: [['AN-01.u02', 1]], P4: [['AN-01.u01', 2], ['AN-01.u02', 2]], P1: [['AN-01.u03', 1]] },
};
const U = indexUnits(d);
ok(U.human.get('AN-01.u01').join() === 'P1,P2', '人の割り当て');
ok(U.ai.get('AN-01.u03').length === 0, '人の割り当てがある問題の AI 候補は使わない');
ok(U.ai.get('AN-01.u02').map(x => x.pid + x.c).join() === 'P3高,P4中', 'AI の候補と確信度');
ok(U.assigned.has('P2') && !U.assigned.has('P3'), '割り当て済みの集合');

const entryById = new Map(['P1', 'P2', 'P3', 'P4', 'P5'].map((id, i) => [id, { id, f: 'AN-01', lv: i % 3, kind: 'bank' }]));
entryById.set('X1', { id: 'X1', f: 'AN-02', lv: 1, kind: 'bank' });
const t0 = Date.UTC(2026, 0, 1);
const state = { problems: { P1: { n: 2, last: t0 + 2 }, P3: { n: 1, last: t0 + 3 } }, log: [{ p: 'P1', t: t0, g: 1 }, { p: 'P1', t: t0 + 2, g: 4 }, { p: 'P3', t: t0 + 3, g: 2 }] };
const ctx = { state, entryById, last: latestResults(state.log), linked: new Set(['P1']) };

const s1 = statsOf(U.human.get('AN-01.u01'), ctx);
ok(s1.total === 2 && s1.solved === 1 && s1.fresh === 1, '総数・演習済み・未演習');
ok(s1.tried === 1 && s1.accuracy === 1, '正答率は最新の結果（P1 は最後に完答）');
ok(s1.mastery === null, '5問未満は習得度を出さない');
ok(s1.cardCoverage === 0.5, '解法カードの充足');
ok(s1.byLevel[0] === 1 && s1.byLevel[1] === 1, '難易度別');
const s2 = statsOf(U.human.get('AN-01.u02'), ctx);
ok(s2.total === 1, '一覧に無い問題（非公開・削除）は数えない');

const F = fieldUnitStats('AN-01', U, ctx);
ok(F.rows.length === 3 && F.covered === 2, '問題のある単元の数（AI の候補は入れない）');
ok(F.rows.find(r => r.id === 'AN-01.u03').stats.total === 0, 'AI の候補しか無い単元は 0問');
ok(F.unassignedIds.sort().join() === 'P3,P4,P5', '単元未割り当て（AI の候補がある問題も含む・別の分野は入れない）');
ok(F.unassignedWithAi === 2, '未割り当てのうち AI の候補あり');
ok(F.unassigned.tried === 1 && F.unassigned.full === 0, '未割り当ての集計');

// 実データ：data/units.json が今の一覧と合う
const units = JSON.parse(fs.readFileSync(new URL('../data/units.json', import.meta.url)));
const index = JSON.parse(fs.readFileSync(new URL('../data/index.json', import.meta.url)));
ok(units.dataVersion === index.dataVersion, 'units.json の dataVersion が一覧と同じ');
const pub = new Set(index.problems.map(e => e.id));
ok(Object.keys(units.h).every(id => pub.has(id)) && Object.keys(units.ai).every(id => pub.has(id)), '非公開・存在しない問題が入っていない');
ok(Object.keys(units.ai).every(id => !units.h[id]), '人の割り当てと AI の候補が重ならない');
const RU = indexUnits(units);
const real = new Map(index.problems.map(e => [e.id, e]));
const asg = new Set(); let un = 0;   // 人の割り当ては別の分野の単元に入ることもある（分野をまたぐ問題）ので、全体の和集合で数える
for (const f of Object.keys(units.fields)) {
  const r = fieldUnitStats(f, RU, { state: { problems: {} }, entryById: real, last: new Map() });
  r.rows.forEach(x => RU.human.get(x.id).forEach(id => real.has(id) && asg.add(id))); un += r.unassigned.total;
}
const assigned = asg.size;
ok(assigned + un === index.problems.filter(e => units.fields[e.f]).length, `人の割り当て ${assigned}問 ＋ 未割り当て ${un}問 ＝ 単元表のある分野の公開問題`);

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
