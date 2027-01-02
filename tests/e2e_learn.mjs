// 学ぶ（講義・学習カード・証明の練習）の画面（v0.17、Phase 2b）：スマートフォン・PC、ライト・ダーク、dist（CSP）・オフライン
//   node tests/e2e_learn.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §12・§18。期待する数は data/learn.json・data/kb.json から計算する（数を手で書かない）
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, root, UI_STATE, PHONE, PC } from './ui_screens.mjs';
import { indexKB } from '../js/kb.js';
import { gradeOrder } from '../js/proofs.js';

const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const LD = J('data/learn.json'), K = indexKB(J('data/kb.json'));
const LEC = LD.lectures['l.la.eigen-diagonalization'];
const nRef = LEC.blocks.filter(b => b.type === 'ref').length, nCheck = LEC.blocks.filter(b => b.type === 'check').length, nHead = LEC.blocks.filter(b => b.type === 'heading').length;
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('    FAIL ' + m); } };
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
try {
  for (const [vp, scheme, tag] of [[PHONE, 'light', 'スマートフォン・ライト'], [PC, 'dark', 'PC・ダーク']]) {
    const { ctx, page } = await openPage(browser, { viewport: vp, scheme });
    // ---- 今日 → 学ぶ → 分野
    await page.goto(U + '#today'); await wait(page, 1200);
    ok(await page.locator('#learnlink').count() === 1, `${tag}：今日の画面に「講義・学習カード・証明の練習」の入口`);
    await page.locator('#learnlink').click(); await wait(page, 1500);
    ok(/講義・学習カード・証明の練習/.test(await page.locator('h1').innerText()) && await page.locator('a[href="#learn=AL-08"]').count() === 1, `${tag}：学ぶの入口に線形代数`);
    ok(await page.locator('.tabbar a.on').getAttribute('data-tab') === 'today', `${tag}：下のタブは「今日」のまま`);
    await page.locator('a[href="#learn=AL-08"]').click(); await wait(page, 900);
    // Phase 4 で練習を全定理に広げた：分野のページには、その分野の練習だけを定理ごとに出す
    const nAL = Object.values(LD.proofs).filter(p => p.field === 'AL-08').length;
    ok(await page.locator('a[href="#lecture=l.la.eigen-diagonalization"]').count() === 1 && await page.locator('a[href^="#proof="]').count() === nAL && await page.locator('a[href="#cards=AL-08"]').count() === 1, `${tag}：分野のページに講義・証明の練習 ${nAL}・カードの一覧`);
    ok(await over(page) <= 1, `${tag}：分野のページが横にはみ出さない`);
    // ---- 講義
    await page.locator('a[href="#lecture=l.la.eigen-diagonalization"]').click(); await wait(page, 1800);
    // 2027-01-02 に人の確認を記録した：確認者と日付が出て、「確認はまだ」は出ない
    ok((await page.locator('h1').innerText()).trim() === LEC.title && (await page.locator('.lx-page').innerText()).includes(`${LEC.review.reviewer} が ${LEC.review.reviewed} に確認`) && !/人による確認はまだ/.test(await page.locator('.lx-foot').innerText()), `${tag}：講義の題と確認者・日付`);
    ok(await page.locator('.lx-toc .rx-toc-i').count() === nHead && await page.locator('.lx-page [data-ref]').count() === nRef && await page.locator('.lx-check').count() === nCheck, `${tag}：目次 ${nHead}・知識体系の差し込み ${nRef}・理解度チェック ${nCheck}`);
    ok(await page.locator('.lx-page .katex-error').count() === 0 && await page.locator('.lx-page .katex').count() > 40, `${tag}：数式のエラーなし（${await page.locator('.lx-page .katex').count()} 個）`);
    ok(await over(page) <= 1, `${tag}：講義が横にはみ出さない（${await over(page)}px）`);
    ok(await page.locator('.lx-page .rx-int .rx-int-fig > svg').count() === 1, `${tag}：行列の教材が動く（図が描かれる）`);
    ok(/#wb=lin:/.test(await page.locator('.lx-tool a.btn').getAttribute('href')), `${tag}：ワークベンチ（線形代数）を開くリンク`);
    // 差し込んだ定義の本文は知識体系のもの
    const defText = await page.locator('.lx-page [data-ref="c.la.eigenvalue"]').first().innerText();
    ok(/固有値/.test(defText) && /固有ベクトル/.test(defText), `${tag}：定義のパネルに知識体系の定義`);
    if (vp === PHONE) {
      // 目次から節へ移る
      // 節 2（ページの終わりに近い節は、それ以上スクロールできず上端に来ないので、途中の節で確かめる）
      await page.locator('.lx-toc .rx-toc-i').nth(1).click(); await wait(page, 1200);
      const y = await page.locator(`#lx-llaeigendiagonalization-h2`).evaluate(e => e.getBoundingClientRect().top);
      ok(y >= -5 && y < 200, `目次から「2.」の節へ移る（${Math.round(y)}）`);
      // 証明は畳んである。開ける
      const pr = page.locator('details.lx-proof').first();
      ok(!(await pr.evaluate(e => e.open)), '証明は初めは畳んである');
      await pr.locator('summary').click(); await wait(page, 300);
      ok(await pr.evaluate(e => e.open) && await pr.locator('.lx-steps li').count() === K.resolve('t.la.eigen-char-eq').proof.steps.length, '証明を開くと段が出る');
    }
    // 理解度チェック：選択（誤り → 正しい）・入力（順不同の集合）・自己採点
    const q1 = page.locator('[data-check="q1"]');
    await q1.locator('input[value="1"]').check(); await q1.locator('[data-check-go]').click(); await wait(page, 300);
    ok(/正しくない/.test(await q1.locator('.lx-check-r').innerText()) && /実数の固有値はない/.test(await q1.locator('.lx-check-r').innerText()), `${tag}：選択の誤答で、正解と説明が出る`);
    await q1.locator('input[value="0"]').check(); await q1.locator('[data-check-go]').click(); await wait(page, 300);
    ok(/^正しい/.test((await q1.locator('.lx-check-r').innerText()).trim()), `${tag}：選択の正答`);
    const q2 = page.locator('[data-check="q2"]');
    await q2.locator('input[type=text]').fill('2, 3'); await q2.locator('[data-check-go]').click(); await wait(page, 300);
    ok(/^正しい/.test((await q2.locator('.lx-check-r').innerText()).trim()), `${tag}：入力の答え（順不同）を式として判定`);
    await q2.locator('input[type=text]').fill('2, 4'); await q2.locator('[data-check-go]').click(); await wait(page, 300);
    ok(/正しくない/.test(await q2.locator('.lx-check-r').innerText()), `${tag}：入力の誤答`);
    const q4 = page.locator('[data-check="q4"]');
    await q4.locator('[data-check-go]').click(); await wait(page, 300);
    ok(/模範の答え/.test(await q4.locator('.lx-check-r').innerText()) && await q4.locator('.lx-check-r .katex').count() > 0, `${tag}：自己採点は模範の答えを出す`);
    // 文中の定理のリンク → カード
    await page.locator('.lx-page button.rx-kbref[data-kb="t.la.det-invertible"]').first().click(); await wait(page, 1000);
    ok(/#card=t\.la\.det-invertible/.test(page.url()) && /正則行列と行列式/.test(await page.locator('h1').innerText()), `${tag}：文中の定理からカードへ`);
    // ---- カード
    await page.goto(U + '#card=m.la.diagonalizable-cases'); await wait(page, 1200);
    ok(await page.locator(vp === PHONE ? '.lx-cmp-narrow .lx-cmp-item' : '.lx-cmp-wide table').first().isVisible() && await over(page) <= 1, `${tag}：比較のカード（${vp === PHONE ? '狭い画面は例ごと' : '広い画面は表'}）・はみ出さない`);
    ok(await page.locator('a[href="#lecture=l.la.eigen-diagonalization"]').count() >= 1, `${tag}：比較のカードから講義へ`);
    await page.goto(U + '#card=x.la.distinct-diagonalizable.identity'); await wait(page, 1000);
    ok(/誤解しやすい点/.test(await page.locator('.kicker').innerText()) && await page.locator('a[href="#theorem=t.la.distinct-diagonalizable"]').count() === 1, `${tag}：例のカード（種類と、定理のページへのリンク）`);
    await page.goto(U + '#cards=AL-08'); await wait(page, 1000);
    ok(await page.locator('.lx-cgroup').count() === 3 && await page.locator('.lx-crow').count() === K.all.filter(r => r.fields.includes('AL-08')).length + K.comparisons.size, `${tag}：カードの一覧（単元 2 つと未定、${await page.locator('.lx-crow').count()} 枚）`);
    // ---- 証明の練習：並べ替え（ボタンだけで正解にできる）
    const po = LD.proofs['pf.la.distinct-eigen-independent.order'];
    await page.goto(U + '#proof=' + po.id); await wait(page, 1200);
    const order = async () => page.locator('.pf-order li').evaluateAll(ls => ls.map(l => l.dataset.step));
    const start = await order();
    ok(start.length === 4 && !gradeOrder(po, K, start).correct, `${tag}：並べ替えの初めは正解でない（${start.join(',')}）`);
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/正しくない/.test(await page.locator('.pf-result').innerText()) && /結果を使います/.test(await page.locator('.pf-result').innerText()), `${tag}：依存に反した段を示す`);
    // 正しい順（S1〜S4）になるまで「上へ」で動かす
    for (const sid of ['S1', 'S2', 'S3', 'S4']) {
      for (let k = 0; k < 4; k++) {
        const cur = await order(), want = ['S1', 'S2', 'S3', 'S4'].indexOf(sid);
        if (cur.indexOf(sid) <= want) break;
        await page.locator(`.pf-order li[data-step="${sid}"] [data-move="-1"]`).click(); await wait(page, 80);
      }
    }
    ok((await order()).join() === 'S1,S2,S3,S4', `${tag}：ボタンで並べ替えられる`);
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()), `${tag}：正しい並びを正解にする`);
    ok(await over(page) <= 1, `${tag}：並べ替えの画面がはみ出さない`);
    // 根拠の選択
    await page.goto(U + '#proof=pf.la.eigen-char-eq.justify'); await wait(page, 1200);
    await page.locator('fieldset[data-target="S2"] input[value="t.la.injective-iff-invertible"]').check();
    await page.locator('fieldset[data-target="S3"] input[value="t.la.det-multiplicative"]').check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/正しくない/.test(await page.locator('.pf-result').innerText()) && /正則行列と行列式/.test(await page.locator('.pf-result').innerText()), `${tag}：根拠の選択の誤りと、正しい定理`);
    await page.locator('fieldset[data-target="S3"] input[value="t.la.det-invertible"]').check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()), `${tag}：根拠の選択の正解`);
    // 仮定の必要性
    await page.goto(U + '#proof=pf.la.distinct-diagonalizable.hypothesis'); await wait(page, 1200);
    for (const id of ['x.la.distinct-diagonalizable.jordan', 'x.la.distinct-diagonalizable.identity']) await page.locator(`.pf-multi input[value="${id}"]`).check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/正しくない/.test(await page.locator('.pf-result').innerText()) && /結論は成り立つ/.test(await page.locator('.pf-result').innerText()), `${tag}：単位行列を選ぶと「結論は成り立つ」と説明`);
    await page.locator('.pf-multi input[value="x.la.distinct-diagonalizable.identity"]').uncheck();
    await page.locator('.pf-multi input[value="x.la.distinct-diagonalizable.rotation"]').check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()), `${tag}：仮定の必要性の正解`);
    await page.locator('[data-hint]').click(); await wait(page, 200);
    ok(await page.locator('.pf-hints').isVisible(), `${tag}：ヒントを開ける`);
    // 画面を移ったあと、前の画面の操作が残っていない（view に付けない）
    await page.goto(U + '#lecture=l.la.eigen-diagonalization'); await wait(page, 1500);
    await page.goto(U + '#proof=pf.la.distinct-eigen-independent.order'); await wait(page, 1200);
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok((await page.locator('.pf-result').innerText()).trim().length > 0 && page.errors.length === 0, `${tag}：画面を行き来しても操作が重ならない`);
    // 見つからない ID
    await page.goto(U + '#lecture=l.la.none'); await wait(page, 600);
    ok(/見つかりません/.test(await page.locator('#view').innerText()), `${tag}：無い講義は知らせる`);
    ok(page.errors.length === 0, `${tag}：ページのエラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // data/learn.json が読めないときは知らせる（ほかの画面は動く）
  { const { ctx, page } = await openPage(browser, { viewport: PHONE });
    await ctx.route('**/data/learn.json', r => r.fulfill({ status: 404, body: '' }));
    await page.goto(U + '#learn'); await wait(page, 1500);
    ok(/読み込めませんでした/.test(await page.locator('#view').innerText()), 'learn.json が読めないときは知らせる');
    await page.goto(U + '#theorem=t.la.distinct-diagonalizable'); await wait(page, 1200);
    ok(/対角化可能/.test(await page.locator('h1').innerText()), 'そのときも定理のページは出る');
    await ctx.close(); }
} finally { await browser.close(); srv.close(); }

// ---------------------------------------------------------------- dist（CSP）とオフライン
{
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-learn-dist-'));
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });
  ok(['data/learn.json', 'js/lecture.js', 'js/cards.js', 'js/proofs.js', 'js/tools.js', 'js/links.js'].every(f => fs.existsSync(path.join(dist, f))), 'dist に learn.json と新しいモジュールが入る');
  const rules = []; let cur = null;
  for (const line of fs.readFileSync(path.join(dist, '_headers'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { pat: line.trim(), h: {} }; rules.push(cur); continue; }
    const i = line.indexOf(':'); cur.h[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const match = (pat, p) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(p);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dist, p);
    if (!f.startsWith(dist) || !fs.existsSync(f) || p.startsWith('/_headers')) { res.writeHead(404); return res.end(); }
    const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
    for (const r of rules) if (match(r.pat, p)) Object.assign(h, r.h);
    res.writeHead(200, h); fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, r));
  const D = `http://localhost:${server.address().port}/`;
  const b2 = await chromium.launch();
  try {
    const ctx = await b2.newContext({ viewport: PHONE, serviceWorkers: 'allow', colorScheme: 'light' });
    await ctx.addInitScript((s) => { if (!localStorage.getItem('euclea.v2')) localStorage.setItem('euclea.v2', s); }, UI_STATE);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); });
    await page.goto(D + '#today'); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await page.reload(); await wait(page, 2000);
    await page.goto(D + '#lecture=l.la.eigen-diagonalization'); await wait(page, 2000);   // オンラインで一度読む（data/learn.json・kb.json・units.json をキャッシュ）
    ok(await page.locator('.lx-page [data-ref]').count() === nRef, 'dist（CSP）：講義');
    await ctx.setOffline(true);
    await page.reload().catch(() => {}); await wait(page, 2000);
    ok(await page.locator('.lx-page [data-ref]').count() === nRef && await page.locator('.lx-page .katex').count() > 40 && await page.locator('.lx-page .rx-int-fig > svg').count() === 1, 'dist・オフライン：講義（差し込み・数式・教材）');
    await page.goto(D + '#proof=pf.la.distinct-diagonalizable.hypothesis').catch(() => {}); await wait(page, 1200);
    await page.locator('.pf-multi input[value="x.la.distinct-diagonalizable.jordan"]').check();
    await page.locator('.pf-multi input[value="x.la.distinct-diagonalizable.rotation"]').check();
    await page.locator('[data-grade]').click(); await wait(page, 300);
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()), 'dist・オフライン：証明の練習の採点');
    await page.goto(D + '#card=t.la.eigen-char-eq').catch(() => {}); await wait(page, 1000);
    ok(/固有値と固有方程式/.test(await page.locator('h1').innerText()), 'dist・オフライン：カード');
    ok(errs.length === 0, `dist（CSP）：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`e2e_learn: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
