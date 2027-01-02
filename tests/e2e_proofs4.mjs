// 証明・導出の練習を全定理に（v0.19、Phase 4）の画面：スマートフォン・PC、ライト・ダーク
//   node tests/e2e_proofs4.mjs
//   期待する数・正解は data/learn.json・data/kb.json から計算する（数を手で書かない）
import fs from 'fs';
import path from 'path';
import { chromium, startServer, openPage, root, PHONE, PC } from './ui_screens.mjs';
import { indexKB } from '../js/kb.js';

const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const LD = J('data/learn.json'), K = indexKB(J('data/kb.json'));
const P = Object.values(LD.proofs);
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('    FAIL ' + m); } };
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const verdict = async (page) => (await page.locator('.pf-result').innerText()).trim();
const theoremUses = (s) => (s.uses || []).map(u => K.resolve(u)).filter(r => r && r.type === 'theorem').map(r => r.id);

const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
try {
  for (const [vp, scheme, tag] of [[PHONE, 'light', 'スマートフォン・ライト'], [PC, 'dark', 'PC・ダーク']]) {
    const { ctx, page } = await openPage(browser, { viewport: vp, scheme });
    // ---- 学ぶの入口・分野のページ（定理ごとにまとめる）
    await page.goto(U + '#learn'); await wait(page, 1500);
    for (const f of ['AN-01', 'AN-02', 'AN-05', 'AL-08']) {
      const row = page.locator(`a[href="#learn=${f}"]`);
      ok(await row.count() === 1 && new RegExp(`証明の練習 ${P.filter(p => p.field === f).length}`).test(await row.innerText()), `${tag}：入口に ${f}（証明の練習 ${P.filter(p => p.field === f).length}）`);
    }
    await page.goto(U + '#learn=AN-01'); await wait(page, 1200);
    const an = P.filter(p => p.field === 'AN-01');
    ok(await page.locator('.lx-pgroup').count() === new Set(an.map(p => p.theorem)).size && await page.locator('.lx-pchips a[href^="#proof="]').count() === an.length, `${tag}：微分積分学の練習 ${an.length} 問を ${new Set(an.map(p => p.theorem)).size} 定理にまとめる`);
    ok(await over(page) <= 1, `${tag}：分野のページがはみ出さない（${await over(page)}px）`);
    await page.goto(U + '#learn=AL-08'); await wait(page, 1200);
    ok(await page.locator('.lx-pchips .chip.on').count() === P.filter(p => p.review.status === 'reviewed').length, `${tag}：人が確認した練習（${P.filter(p => p.review.status === 'reviewed').length} 問）は印を変える`);
    // ---- 空欄補充
    await page.goto(U + '#proof=pf.la.cauchy-schwarz.blank'); await wait(page, 1500);
    ok(await page.locator('[data-blank]').count() === 2 && await page.locator('.pf-page .katex-error').count() === 0, `${tag}：空欄補充の画面（入力 2・数式のエラーなし）`);
    await page.locator('[data-blank="0"]').fill('p/q'); await page.locator('[data-blank="1"]').fill('p^2+q^2'); await page.locator('[data-grade]').click(); await wait(page, 400);
    ok(/^正しくない/.test(await verdict(page)) && (await page.locator('.pf-result').innerText()).includes('答えは'), `${tag}：空欄の誤答で、正しい式を出す`);
    await page.locator('[data-blank="0"]').fill('-(p/q)'); await page.locator('[data-blank="1"]').fill('p^2+2pq+q^2'); await page.locator('[data-grade]').click(); await wait(page, 400);
    ok(/^正しい/.test(await verdict(page)), `${tag}：同じ値の別の書き方でも正解`);
    // ---- 自力で記述
    const wp = LD.proofs['pf.an.mvt.write'], wt = K.resolve(wp.theorem);
    await page.goto(U + '#proof=pf.an.mvt.write'); await wait(page, 1500);
    ok(await page.locator('.pf-write').count() === 1 && await page.locator('.pf-points').isHidden() && await page.locator('[data-grade]').isHidden(), `${tag}：自力で記述：初めは要点と自己採点のボタンを隠す`);
    await page.locator('.pf-write').fill('m = (f(b)-f(a))/(b-a) とおき、g にロルの定理を使う。');
    await page.locator('[data-reveal]').click(); await wait(page, 400);
    const npts = wt.proof.steps.length + Math.max(1, (wt.conclusionParts || []).length);
    ok(await page.locator('.pf-points input').count() === npts && await page.locator('[data-grade]').isVisible(), `${tag}：「要点を見る」で要点 ${npts} つと自己採点のボタン`);
    for (const cb of await page.locator('.pf-points input').all()) await cb.check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(new RegExp(`自己採点：${npts} / ${npts}`).test(await verdict(page)), `${tag}：自己採点 ${npts} / ${npts}`);
    // ---- 仮定の必要性（その仮定だけを破る例が正解）
    const hp = LD.proofs['pf.an.leibniz-integral-rule.hypothesis'], ht = K.resolve(hp.theorem);
    const right = hp.options.filter(o => { const f = (ht.failures || []).find(x => x.id === o); return f && (f.violates || []).length === 1 && f.violates[0] === hp.drop && f.kind !== 'misconception'; });
    const multi = hp.options.find(o => { const f = (ht.failures || []).find(x => x.id === o); return f && (f.violates || []).length > 1 && f.violates.includes(hp.drop); });
    await page.goto(U + '#proof=' + hp.id); await wait(page, 1500);
    for (const o of [...right, ...(multi ? [multi] : [])]) await page.locator(`.pf-multi input[value="${o}"]`).check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(multi ? /^正しくない/.test(await verdict(page)) && /のほかに/.test(await verdict(page)) : true, `${tag}：2 つの仮定を破る例を選ぶと、その理由を出して正解にしない`);
    if (multi) await page.locator(`.pf-multi input[value="${multi}"]`).uncheck();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test(await verdict(page)), `${tag}：その仮定だけを破る例を選ぶと正解`);
    // ---- 並べ替え（最初の段を固定・別行の式も出す）
    const op = LD.proofs['pf.an.leibniz-integral-rule.order'], ot = K.resolve(op.theorem);
    await page.goto(U + '#proof=' + op.id); await wait(page, 1500);
    ok(await page.locator('.pf-order .rx-dm .katex, .pf-given .rx-dm .katex').count() === ot.proof.steps.filter(s => s.tex).length && await page.locator('.pf-page .katex-error').count() === 0, `${tag}：段の別行の式（${ot.proof.steps.filter(s => s.tex).length}）を出す`);
    const want = ot.proof.steps.map(s => s.id).filter(id => !(op.given || []).includes(id));
    for (const [i, sid] of want.entries()) for (let k = 0; k < want.length; k++) {
      const cur = await page.locator('.pf-order li').evaluateAll(ls => ls.map(l => l.dataset.step));
      if (cur.indexOf(sid) <= i) break;
      await page.locator(`.pf-order li[data-step="${sid}"] [data-move="-1"]`).click(); await wait(page, 60);
    }
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test(await verdict(page)), `${tag}：並べ替え（ライプニッツの公式）をボタンで正解にできる`);
    // ---- 根拠の選択
    const jp = LD.proofs['pf.an.mvt.justify'], jt = K.resolve(jp.theorem);
    await page.goto(U + '#proof=' + jp.id); await wait(page, 1500);
    for (const x of jp.targets) await page.locator(`fieldset[data-target="${x}"] input[value="${theoremUses(jt.proof.steps.find(s => s.id === x))[0]}"]`).check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test(await verdict(page)), `${tag}：根拠の選択（平均値の定理）の正解`);
    // ---- 定理のカードから 5 形式へ
    await page.goto(U + '#card=t.an.mvt'); await wait(page, 1200);
    ok(await page.locator('a[href^="#proof=pf.an.mvt."]').count() === P.filter(p => p.theorem === 't.an.mvt').length, `${tag}：平均値の定理のカードから練習 ${P.filter(p => p.theorem === 't.an.mvt').length} 形式へ`);
    ok(page.errors.length === 0, `${tag}：ページのエラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }

console.log(`e2e_proofs4: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
