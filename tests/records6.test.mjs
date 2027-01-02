// 学習記録 schema 5（Phase 6）：入れ物の追加・保存先の移行・合わせ方・古い版のアプリとの同期・習熟は問題だけ
//   node tests/records6.test.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §11-6・§23
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createMockSupabase } from './mock-supabase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const S = await import('../js/store.js');
const SY = await import('../js/sync.js');
const OLD = await import('./fixtures/app-v0.20/store.js');
const OLDSY = await import('./fixtures/app-v0.20/sync.js');
const { SUPABASE_KEY } = await import('../js/config.js');

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const base = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/state-v0.6.json'), 'utf8'));
const NOW = 1900000000000;
const memStorage = () => { const map = new Map(); return { map, getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k), key: i => [...map.keys()][i] ?? null, get length() { return map.size; } }; };

// 新しい記録の例
const kc = (S0, last) => ({ S: S0, D: 5, last, reps: 1, lapses: 0, g: 3 });
const lec = (first, last, extra = {}) => ({ first, last, done: false, pos: 'h2', checks: {}, ...extra });
const pr = (pf, t, score = 1) => ({ pf, t, fmt: pf.split('.').pop(), score, self: pf.endsWith('.write') });

// ---------------------------------------------------------------- 1. 版・入れ物・保存先
ok(S.SCHEMA === 5 && OLD.SCHEMA === 4, '今の版は schema 5（比べる古い版は 4）');
ok(S.KEY === 'euclea.v2' && JSON.stringify(S.LEGACY_KEYS) === '["euclea.v1"]' && OLD.KEY === 'euclea.v1', '保存先は euclea.v2（前は euclea.v1）');
{ const f = S.freshState(); ok(S.stable(f.kcards) === '{}' && S.stable(f.lectures) === '{}' && S.stable(f.proofs) === '[]' && S.stable(f.marks) === '{}', '新しい記録には 4 つの入れ物がある'); }
ok(S.structural({ ...S.freshState(), proofs: [{ pf: 'x' }] }).some(x => x.code === 'bad_proofs') && S.structural({ ...S.freshState(), kcards: [] }).some(x => x.key === 'kcards'), '入れ物の形の確認（練習の記録に時刻が無い・入れ物の型が違う）');

// 前の保存先（euclea.v1）だけにある記録：移行して読み、前の保存先は書きかえない
{ const ls = memStorage(), raw = JSON.stringify(base); ls.setItem('euclea.v1', raw);
  const st = S.createStore(ls, { now: () => NOW }), L = st.load();
  ok(L.status === 'migrated' && L.from === 'euclea.v1' && L.applied[0] === '保存先 euclea.v1 → euclea.v2' && L.applied.includes('schema 4→5') && S.stable(L.state.log) === S.stable(base.log), '前の保存先の記録を読み、schema 5 に移行する');
  ok(ls.getItem('euclea.v2') === null && ls.getItem('euclea.v1') === raw, '読んだだけでは、どちらの保存先も書きかえない');
  L.state.proofs.push(pr('pf.an.mvt.order', NOW));
  ok(st.save(L.state).ok && JSON.parse(ls.getItem('euclea.v2')).proofs.length === 1 && ls.getItem('euclea.v1') === raw, '保存は新しい保存先に。前の保存先はそのまま（古い版のアプリが残っていても新しい記録を読まない）');
  const L2 = S.createStore(ls, { now: () => NOW }).load();
  ok(L2.status === 'ok' && L2.state.proofs.length === 1, '次からは新しい保存先を読む');
  // 古い版のアプリ（schema 4、euclea.v1）は前の記録をそのまま読み、新しい記録を上書きしない
  const O = OLD.createStore(ls, { now: () => NOW }), OL = O.load();
  ok(OL.status === 'ok' && !OL.state.proofs && O.save({ ...OL.state, log: [...OL.state.log, { p: 'q01', t: NOW + 5 }] }).ok && JSON.parse(ls.getItem('euclea.v2')).proofs.length === 1, '古い版のアプリは euclea.v1 を読み書きし、euclea.v2（新しい記録）には触らない');
  // 置き換え（消去・ログアウトして消す）では前の保存先も消す
  const st3 = S.createStore(ls, { now: () => NOW }); const cur = st3.load().state;
  ok(st3.replace(cur, S.freshState(), null).ok && ls.getItem('euclea.v1') === null && JSON.parse(ls.getItem('euclea.v2')).log.length === 0, '置き換えでは前の保存先の記録も消す（共用の端末に残さない）'); }
{ const ls = memStorage(); ls.setItem('euclea.v1', JSON.stringify(base)); ls.setItem('euclea.v2', JSON.stringify({ ...S.freshState(), log: [{ p: 'x', t: NOW }] }));
  const L = S.createStore(ls).load(); ok(L.status === 'ok' && L.state.log.length === 1, '新しい保存先があれば、前の保存先は読まない'); }
{ const ls = memStorage(); ls.setItem('euclea.v1', '{こわれた'); const L = S.createStore(ls, { now: () => NOW }).load();
  ok(L.status === 'broken' && L.quarantined && ls.getItem('euclea.v1') === '{こわれた', '前の保存先の記録が読めない：退避して、元は残す'); }
{ const ls = memStorage(); ls.setItem('euclea.v1', JSON.stringify({ ...base, schema: 9 })); const st = S.createStore(ls), L = st.load();
  ok(L.status === 'newer' && !st.save(L.state).ok && ls.getItem('euclea.v2') === null, '前の保存先に新しい版の記録：移行も保存もしない'); }
{ const ls = memStorage(); const realGet = ls.getItem; ls.getItem = (k) => { if (k === 'euclea.v1') throw new Error('IOError'); return realGet(k); };
  const L = S.createStore(ls).load(); ok(L.status === 'unavailable', '前の保存先を読めないときは「記録が無い」とは扱わない'); }

// ---------------------------------------------------------------- 2. 移行・点検・控え
{ const m = S.migrate(clone(base));
  ok(m.state.schema === 5 && Object.keys(base).every(k => k === 'schema' || S.stable(m.state[k]) === S.stable(base[k])), 'schema 4 → 5：入れ物を足すだけで、ほかは同じ');
  const st = { ...m.state, kcards: { 'c.la.eigenvalue': kc(3, NOW) }, lectures: { 'l.la.eigen-diagonalization': lec(NOW - 100, NOW, { checks: { q1: { t: NOW, g: 1 } } }) }, proofs: [pr('pf.an.mvt.order', NOW, 0.5)], marks: { 'pf.an.mvt.order': { on: true, t: NOW } } };
  const a = S.audit(st, { now: NOW }); ok(a.errors.length === 0 && a.stats.kcards === 1 && a.stats.lectures === 1 && a.stats.proofs === 1 && a.stats.marks === 1, '点検：正しい記録は誤りなし、数を数える');
  const badSt = { ...st, kcards: { x: { S: -1, last: NOW, reps: 1 } }, lectures: { y: { first: NOW, last: NOW - 1, done: 'はい' } }, proofs: [{ pf: 'z', t: NOW, fmt: 'order', score: 2 }], marks: { w: { on: 1, t: NOW } } };
  const b = S.audit(badSt, { now: NOW }); ok(['kcard_invalid', 'lecture_invalid', 'proof_invalid', 'mark_invalid'].every(c => b.errors.some(e => e.code === c)), '点検：壊れた値を入れ物ごとに見つける');
  const c = S.counts(st); ok(c.kcards === 1 && c.lectures === 1 && c.proofs === 1 && c.marks === 1, 'バックアップの数にも入れる');
  const bk = S.makeBackup(st, 'test', NOW), rb = S.readBackup(JSON.parse(JSON.stringify(bk)), { now: NOW });
  ok(S.stable(rb.state.proofs) === S.stable(st.proofs) && S.stable(rb.state.lectures) === S.stable(st.lectures), 'バックアップの書き出しと読み込みで新しい記録も残る'); }

// ---------------------------------------------------------------- 3. 合わせ方
{ const A = S.migrate(clone(base)).state, B = S.migrate(clone(base)).state;
  A.kcards = { a: kc(2, NOW + 10), b: kc(5, NOW) }; B.kcards = { a: kc(9, NOW + 5), c: kc(1, NOW) };
  A.lectures = { L: lec(NOW - 50, NOW + 20, { pos: 'h3', checks: { q1: { t: NOW + 20, g: 0 } } }) };
  B.lectures = { L: lec(NOW - 90, NOW + 10, { pos: 'h5', done: true, checks: { q1: { t: NOW + 1, g: 1 }, q2: { t: NOW + 10, g: 2 } } }), M: lec(NOW, NOW) };
  A.proofs = [pr('pf.a.x.order', NOW + 1), pr('pf.a.x.order', NOW + 3, 0)]; B.proofs = [pr('pf.a.x.order', NOW + 1), pr('pf.a.y.write', NOW + 2, 0.5)];
  A.marks = { p: { on: false, t: NOW + 9 } }; B.marks = { p: { on: true, t: NOW + 5 }, q: { on: true, t: NOW } };
  const M = S.mergeState(clone(A), clone(B)), MB = S.mergeState(clone(B), clone(A));
  ok(M.kcards.a.S === 2 && M.kcards.b && M.kcards.c, '学習カード：項目ごとに last の新しい方、両方の項目を残す');
  ok(M.lectures.L.pos === 'h3' && M.lectures.L.first === NOW - 90 && M.lectures.L.done === true && M.lectures.L.checks.q1.g === 0 && M.lectures.L.checks.q2.g === 2 && M.lectures.M, '講義：位置は last の新しい方、最初の時刻は早い方、読み終えた印は残す、理解度チェックはブロックごとに新しい方');
  ok(M.proofs.length === 3 && M.proofs.every((p, i) => !i || M.proofs[i - 1].t <= p.t), '練習の記録：（練習・時刻）で和集合、時刻順');
  ok(M.marks.p.on === false && M.marks.q.on === true, 'ブックマーク：最後に付け外しした方（外した印も残す）');
  const pick = (x) => S.stable({ k: x.kcards, l: x.lectures, p: x.proofs, m: x.marks });
  ok(pick(M) === pick(MB), '新しい入れ物は、合わせる順番によらない');
  ok(pick(S.mergeState(clone(M), clone(B))) === pick(M) && pick(S.mergeState(clone(M), clone(M))) === pick(M), '何度合わせても変わらない');
  // 消した印（resetAt）より前の新しい記録は持ち込まない
  const R = { ...clone(B), resetAt: NOW + 4 }, MR = S.mergeState(clone(A), R);
  // 消したのは B の側：消していない A の側の、消した時刻より前の記録だけを落とす（B 自身の記録は消したあとのもの）
  ok(!MR.kcards.b && MR.kcards.a.last === NOW + 10 && MR.kcards.c && !MR.proofs.some(p => p.pf === 'pf.a.x.order' && p.t === NOW + 3) && MR.proofs.some(p => p.pf === 'pf.a.y.write') && MR.marks.p.t === NOW + 9 && MR.marks.q, '消した時刻より前の学習カード・練習・ブックマークは、消していない側から持ち込まない'); }

// ---------------------------------------------------------------- 4. 古い版（schema 4）のアプリとの合わせ方・同期
{ // 古い版の合わせ方は、知らない入れ物を相手から持ち込む（消さない）。ただし手元に古い写しがあると手元が勝つ → だから schema を上げて同期を止める
  const newer = { ...S.migrate(clone(base)).state, kcards: { a: kc(9, NOW + 100) } };
  const oldLocal = clone(base);
  const m1 = OLD.mergeState(clone(oldLocal), clone(newer));
  ok(m1.kcards.a.S === 9 && m1.schema === 4, '古い版の合わせ方：手元に無い新しい入れ物は相手から持ち込む');
  const m2 = OLD.mergeState({ ...clone(oldLocal), kcards: { a: kc(1, NOW) } }, clone(newer));
  ok(m2.kcards.a.S === 1, '（危険の確認）古い版は、手元の古い写しで新しい入れ物を上書きしてしまう → schema を上げて古い版の同期を止める理由');
  // 今の版の合わせ方は、古い写しを持ち込まれても項目ごとに新しい方を選ぶ
  const m3 = S.mergeState(clone(newer), { ...clone(oldLocal), kcards: { a: kc(1, NOW) } });
  ok(m3.kcards.a.S === 9, '今の版：相手（古い版が送った記録）に古い写しがあっても、新しい学習カードを残す');
  // にせ Supabase で：今の版が schema 5 を送ったあと、古い版のアプリは同期を止める（サーバー・手元とも変えない）
  const mock = createMockSupabase({ key: SUPABASE_KEY });
  globalThis.fetch = mock.fetch;
  const device = (SYNC, initial) => { let st = clone(initial); const sync = SYNC.createSync({ getState: () => st, applyState: (m) => { st = m; }, retryDelay: 5 }); return { sync, get: () => st }; };
  mem.clear();
  const NEW = device(SY, { ...S.migrate(clone(base)).state, proofs: [pr('pf.an.mvt.order', NOW)] });
  await NEW.sync.sendCode('r6@example.com'); await NEW.sync.verify('r6@example.com', '123456');
  await NEW.sync.syncNow();
  const uid = [...mock.users.values()].find(u => u.email === 'r6@example.com').id;
  const row = clone(mock.rows.get(uid));
  ok(row.state.schema === 5 && row.state.proofs.length === 1, '今の版は schema 5 の記録をサーバーに送る');
  const O = device(OLDSY, { ...clone(base), log: [...base.log, { p: 'q01', t: NOW + 7, g: 3 }] });
  const before = S.stable(O.get());
  await O.sync.syncNow();
  ok(O.sync.status().status === 'error' && /新しい版/.test(O.sync.status().error) && S.stable(mock.rows.get(uid)) === S.stable(row) && S.stable(O.get()) === before, '古い版（schema 4）のアプリは schema 5 の記録と同期せず、サーバーも手元も変えない');
  // 古い版が先に送った schema 4 の記録とは、今の版は移行して合わせる
  mock.rows.set(uid, { ...row, state: { ...clone(base), log: [...base.log, { p: 'q02', t: NOW + 8, g: 4 }] } });
  await NEW.sync.syncNow();
  ok(NEW.get().schema === 5 && NEW.get().log.some(l => l.p === 'q02') && NEW.get().proofs.length === 1 && mock.rows.get(uid).state.schema === 5, 'サーバーに古い版の記録（schema 4）があれば、今の版は合わせて schema 5 で送る（新しい記録も残る）'); }

// ---------------------------------------------------------------- 5. 習熟・定着度は問題の結果だけ
{ const M = await import('../js/mastery.js'), SC = await import('../js/scheduler.js');
  const st = S.migrate(clone(base)).state, st2 = { ...clone(st), kcards: { 'c.la.eigenvalue': kc(50, NOW) }, lectures: { L: lec(NOW, NOW, { done: true }) }, proofs: [pr('pf.an.mvt.order', NOW)], marks: { x: { on: true, t: NOW } } };
  ok(SC.countDue(st, NOW) === SC.countDue(st2, NOW), '復習の数（問題・解法カード）は、講義・学習カード・練習の記録で変わらない');
  const keys = Object.keys(M).filter(k => typeof M[k] === 'function');
  ok(keys.length > 0, `習熟の関数（${keys.length}）`);
  const src = fs.readFileSync(path.join(root, 'js/mastery.js'), 'utf8') + fs.readFileSync(path.join(root, 'js/scheduler.js'), 'utf8');
  ok(!/\b(kcards|lectures|proofs|marks)\b/.test(src.replace(/\/\/.*$/gm, '')), '習熟（mastery.js）・定着度（scheduler.js）は新しい記録を読まない'); }

console.log(`records6: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
