// 学習記録 schema 5（v0.21、Phase 6）の画面：前の保存先からの移行、講義・学習カード・証明の練習の記録、ブックマーク、分野の進み具合
//   node tests/e2e_records6.mjs
import fs from 'fs';
import path from 'path';
import { chromium, startServer, openPage, root, UI_STATE, PHONE, PC } from './ui_screens.mjs';

const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const LD = J('data/learn.json');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('    FAIL ' + m); } };
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const rec = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v2') || 'null'));
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const LEC = 'l.la.eigen-diagonalization';

const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
try {
  // ---- 前の保存先（euclea.v1、schema 4）だけがある端末：移行して使い、前の保存先は書きかえない
  { const ctx = await browser.newContext({ viewport: PHONE });
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('euclea.v1', s); } }, UI_STATE);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(U + '#today'); await wait(page, 1500);
    const v1 = await page.evaluate(() => localStorage.getItem('euclea.v1'));
    await page.goto(U + '#lecture=' + LEC); await wait(page, 1500);
    const st = await rec(page), seed = JSON.parse(UI_STATE);
    ok(st && st.schema === 5 && st.log.length === seed.log.length && st.lectures[LEC], `前の保存先の記録（${seed.log.length} 件）を移行して、新しい保存先に schema 5 で保存する`);
    ok(await page.evaluate(() => localStorage.getItem('euclea.v1')) === v1 && v1 === UI_STATE, '前の保存先（euclea.v1）は書きかえない');
    ok(errs.length === 0, `移行でページのエラーなし ${errs}`);
    await ctx.close(); }

  for (const [vp, scheme, tag] of [[PHONE, 'light', 'スマートフォン・ライト'], [PC, 'dark', 'PC・ダーク']]) {
    const { ctx, page } = await openPage(browser, { viewport: vp, scheme });
    // ---- 講義：開いた時刻・理解度チェック・読んだ位置・読み終えた印
    await page.goto(U + '#lecture=' + LEC); await wait(page, 1500);
    ok(await page.locator('[data-resume]').count() === 0 && await page.locator('[data-done]').count() === 1 && await page.locator('.lx-page .rc-mark').count() === 1, `${tag}：初めて開いた講義（「続きから」なし・読み終えた・ブックマーク）`);
    await page.locator('[data-check="q1"] input[value="0"]').check(); await page.locator('[data-check="q1"] [data-check-go]').click();
    await page.locator('[data-check="q2"] input[type=text]').fill('2, 4'); await page.locator('[data-check="q2"] [data-check-go]').click();
    await page.locator('[data-check="q4"] [data-check-go]').click(); await wait(page, 300);
    let st = await rec(page);
    ok(st.lectures[LEC].checks.q1.g === 1 && st.lectures[LEC].checks.q2.g === 0 && st.lectures[LEC].checks.q4.g === 2, `${tag}：理解度チェックを記録（正しい 1・正しくない 0・模範を見た 2）`);
    const hid = await page.locator('.lx-page h2[id]').nth(3).getAttribute('id');
    await page.locator('#' + hid).scrollIntoViewIfNeeded(); await page.evaluate((h) => document.getElementById(h).scrollIntoView({ block: 'start' }), hid); await wait(page, 1500);
    st = await rec(page);
    ok(st.lectures[LEC].pos === hid, `${tag}：読んだ位置（見出し ${hid}）を記録`);
    await page.locator('[data-done]').click(); await wait(page, 200);
    ok((await rec(page)).lectures[LEC].done === true && /印を外す/.test(await page.locator('[data-done]').innerText()), `${tag}：読み終えた印`);
    await page.goto(U + '#today'); await page.goto(U + '#lecture=' + LEC); await wait(page, 1500);
    ok(await page.locator('[data-resume]').count() === 1, `${tag}：もう一度開くと「前回の続きから」`);
    await page.locator('[data-resume]').click(); await wait(page, 400);
    const y = await page.locator('#' + hid).evaluate(e => e.getBoundingClientRect().top);
    ok(y > -5 && y < 200, `${tag}：「続きから」で前回の見出しへ（${Math.round(y)}）`);
    // ---- 学習カード：想起の確認
    await page.goto(U + '#card=c.la.eigenvalue'); await wait(page, 1200);
    await page.locator('[data-kgrade="3"]').click(); await wait(page, 300);
    st = await rec(page);
    ok(st.kcards['c.la.eigenvalue'] && st.kcards['c.la.eigenvalue'].reps === 1 && st.kcards['c.la.eigenvalue'].g === 3 && /次に確かめるのは/.test(await page.locator('.rc-recall-r').innerText()), `${tag}：想起の確認を記録し、次の時期を出す`);
    await page.goto(U + '#cards=AL-08'); await wait(page, 1000);
    ok(await page.locator('a[href="#card=c.la.eigenvalue"] .rc-seen').count() === 1, `${tag}：カードの一覧に「確かめた」`);
    // 時期が来たカード（last を 30 日前にする）
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('euclea.v2')); s.kcards['c.la.eigenvalue'].last -= 30 * 86400000; localStorage.setItem('euclea.v2', JSON.stringify(s)); });
    await page.reload(); await wait(page, 1500);
    ok(await page.locator('a[href="#card=c.la.eigenvalue"] .rc-due').count() === 1 && /確かめる時期のカードが 1 枚/.test(await page.locator('.lx-cards').innerText()), `${tag}：時期が来たカードに印`);
    await page.goto(U + '#today'); await wait(page, 1200);
    ok(/確かめる時期の学習カード 1 枚/.test(await page.locator('#learnlink').innerText()), `${tag}：今日の画面の入口に、確かめる時期のカードの数`);
    // ---- 証明の練習：採点の結果を記録
    const pid = 'pf.an.mvt.order';
    await page.goto(U + '#proof=' + pid); await wait(page, 1200);
    ok(/まだ取り組んでいません/.test(await page.locator('.rc-hist').innerText()), `${tag}：練習の記録がまだ無い`);
    await page.locator('[data-grade]').click(); await wait(page, 300);
    st = await rec(page);
    const pr = st.proofs.filter(x => x.pf === pid);
    ok(pr.length === 1 && pr[0].score === 0 && pr[0].fmt === 'order' && /これまで 1 回・最高 0%/.test(await page.locator('.rc-hist').innerText()), `${tag}：採点の結果（並べ替えの誤り＝0）を記録し、これまでの回数を出す`);
    const want = LD.proofs[pid] && J('data/kb.json').theorems.find(t => t.id === LD.proofs[pid].theorem).proof.steps.map(s => s.id);
    for (const [i, sid] of want.entries()) for (let k = 0; k < want.length; k++) { const cur = await page.locator('.pf-order li').evaluateAll(ls => ls.map(l => l.dataset.step)); if (cur.indexOf(sid) <= i) break; await page.locator(`.pf-order li[data-step="${sid}"] [data-move="-1"]`).click(); }
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok((await rec(page)).proofs.filter(x => x.pf === pid).map(x => x.score).join() === '0,1' && /最高 100%/.test(await page.locator('.rc-hist').innerText()), `${tag}：正解も記録（0 → 1）`);
    // ---- ブックマーク（講義・カード・練習）
    await page.locator('.pf-page .rc-mark').click();
    await page.goto(U + '#card=c.la.eigenvalue'); await wait(page, 1000); await page.locator('.lx-card-page .rc-mark').click();
    await page.goto(U + '#lecture=' + LEC); await wait(page, 1200); await page.locator('.lx-page .rc-mark').click();
    st = await rec(page);
    ok([pid, 'c.la.eigenvalue', LEC].every(id => st.marks[id] && st.marks[id].on) && Object.keys(st.bookmarks || {}).every(k => !k.startsWith('pf.') && !k.startsWith('l.')), `${tag}：講義・カード・練習のブックマーク（問題のブックマークとは別）`);
    await page.goto(U + '#learn'); await wait(page, 1200);
    ok(await page.locator('h2', { hasText: 'ブックマーク' }).count() === 1 && await page.locator(`a[href="#proof=${pid}"], a[href="#card=c.la.eigenvalue"], a[href="#lecture=${LEC}"]`).count() >= 3, `${tag}：学ぶの入口にブックマークを並べる`);
    await page.goto(U + '#proof=' + pid); await wait(page, 1000); await page.locator('.pf-page .rc-mark').click();
    ok((await rec(page)).marks[pid].on === false && /☆/.test(await page.locator('.pf-page .rc-mark').innerText()), `${tag}：ブックマークを外せる（外した印を残す）`);
    // ---- 分野の進み具合（4 種を別々に）
    await page.goto(U + '#learn=AL-08'); await wait(page, 1200);
    const prog = await page.locator('.rc-prog').innerText();
    const nP = J('data/index.json').problems.filter(e => e.f === 'AL-08').length;
    ok(new RegExp(`講義\\s*1 / 1 本`).test(prog) && /学習カード\s*1 \/ \d+ 枚/.test(prog) && new RegExp(`/ ${nP} 問`).test(prog) && /証明の練習\s*0 \/ \d+ 問/.test(prog) && /1 つの点数にまとめていません/.test(await page.locator('.lx-learn').innerText()), `${tag}：分野のページに 4 種を別々に（講義 1/1・カード 1・問題 ${nP}・練習 0）`);
    ok(/読み終えた ✓/.test(await page.locator('.lx-lrow').innerText()), `${tag}：講義の行に「読み終えた」`);
    await page.goto(U + '#learn=AN-01'); await wait(page, 1200);
    ok(await page.locator(`a[href="#proof=${pid}"]`).innerText().then(t => t.startsWith('✓')), `${tag}：取り組んだ練習に ✓`);
    ok(await over(page) <= 1 && await page.locator('.katex-error').count() === 0, `${tag}：はみ出し・数式のエラーなし`);
    ok(page.errors.length === 0, `${tag}：ページのエラーなし ${page.errors}`);
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }

console.log(`e2e_records6: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
