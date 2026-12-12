// 問題の確認状況（人による確認）の表示：問題の画面・検索の一覧と絞り込み・お知らせの画面・ホームの行（Playwright・Chromium）
//   全問が「人による確認前」の実データと、index.json・本文を書きかえて「確認済み」「修正待ち」にした場合の両方を確かめる。
import { chromium, startServer, openPage } from './ui_screens.mjs';

let failed = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { failed++; console.log('    FAIL ' + m); } };
const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();

// ---- 実データ（公開の問題すべて人による確認前）
{
  const { ctx, page } = await openPage(browser, { scheme: 'light', seeded: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(U + '#today'); await page.waitForTimeout(1200);
  const desc = await page.locator('#rvlink').innerText();
  const NPUB = (await (await page.request.get(U + 'data/index.json')).json()).problems.length.toLocaleString('ja-JP');
  ok(new RegExp(`人による数学的確認\\s*済み 0 / ${NPUB}問`).test(desc), `ホームの「問題の確認状況」の行に件数（${desc.replace(/\s+/g, ' ')}）`);
  await page.evaluate(() => __lemma.open(['AN-04-001'])); await page.waitForTimeout(1200);
  ok(await page.locator('#rvbox').count() === 1, '問題の画面に「問題の確認状況」がある');
  ok(!(await page.locator('#rvbox').evaluate(d => d.open)), '確認状況は閉じた1行で出す（大きな警告にしない）');
  ok((await page.locator('#rvbox summary').innerText()).includes('人による確認前'), '確認状況：人による確認前');
  await page.click('#rvbox summary'); await page.waitForTimeout(200);
  const t = await page.locator('#rvbox').innerText();
  ok(t.includes('この問題はAIによって作成されています') && t.includes('人による数学的な正確性・解説の十分性の確認は完了していません'), '何が未確認かを明記する');
  ok(/公開\s*公開中/.test(t) && /自動検査[^\n]*\n?\s*通過/.test(t) && /人による数学的確認\s*未完了/.test(t), '公開・自動検査・人による確認を分けて示す');
  await page.click('#quit').catch(() => {}); await page.waitForTimeout(300);
  await page.goto(U + '#search=' + encodeURIComponent('留数')); await page.waitForTimeout(1500);
  const rows = await page.locator('.results .res-row').count();
  const tags = await page.locator('.results .res-row .rv-tag').allInnerTexts();
  ok(rows > 0 && tags.length === rows && tags.every(x => x === '確認前'), `検索の一覧に小さな確認状況（${tags.length}/${rows}）`);
  await page.selectOption('#srv', 'verified'); await page.waitForTimeout(800);
  ok((await page.locator('#sres').innerText()).includes('「人が確認済み」の問題はありません'), '確認状況で絞り込める（人が確認済みは 0問）');
  await page.selectOption('#srv', 'pending'); await page.waitForTimeout(800);
  ok(await page.locator('.results .res-row').count() === rows, '「人による確認前」で絞り込むと全件');
  await page.selectOption('#srv', 'all'); await page.waitForTimeout(500);
  await page.goto(U + '#review'); await page.waitForTimeout(800);
  const about = await page.locator('.review-about').innerText();
  ok(about.includes('完了しているのは 0問') && about.includes('すべてAIによって作成') && about.includes('AI による検算も、人による確認とは別に扱って'), 'お知らせの画面：現状と、AI の検算を人の確認と区別することを説明');
  await page.goto(U + '#settings'); await page.waitForTimeout(800);
  ok(await page.locator('a[href="#review"]').count() >= 1, '設定から確認状況のお知らせへ移れる');
  ok(errs.length === 0, 'ページのエラーなし ' + errs);
  await ctx.close();
}

// ---- 記録がある場合（index.json と本文を書きかえる）：確認済み・修正確認済み・修正待ち・一部だけ
{
  const { ctx, page } = await openPage(browser, { scheme: 'dark', seeded: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const SET = { 'AN-04-002': 'v', 'AN-04-003': 'f', 'AN-04-004': 'x', 'AN-04-005': 'p' };
  const INFO = { 'AN-04-002': { at: '2027-01-10', by: '確認者A', sc: ['statement', 'answer', 'solution'], pg: { level: 'ok', classification: 'fix' } }, 'AN-04-003': { at: '2027-01-12', by: '確認者B', sc: ['statement', 'answer', 'solution'] },
    'AN-04-004': { at: '2027-01-11', by: '確認者B', sc: ['statement'], fx: ['answer'] }, 'AN-04-005': { at: '2027-01-13', by: '確認者C', sc: ['statement', 'answer'] } };
  await page.route('**/data/index.json*', async (route) => {
    const res = await route.fetch(); const j = await res.json();
    for (const e of j.problems) if (SET[e.id]) e.rv = SET[e.id];
    await route.fulfill({ response: res, json: j });
  });
  await page.route('**/data/b/AN-04-0.json*', async (route) => {
    const res = await route.fetch(); const j = await res.json();
    for (const [id, info] of Object.entries(INFO)) if (j[id]) j[id].rv = info;
    await route.fulfill({ response: res, json: j });
  });
  await page.goto(U + '#today'); await page.waitForTimeout(1500);
  ok((await page.locator('#rvlink').innerText()).includes(`済み 2 / ${(await (await page.request.get(U + 'data/index.json')).json()).problems.length.toLocaleString('ja-JP')}問`), 'ホームの件数は確認済み＋修正確認済みだけ（一部・修正待ちは数えない）');
  const open = async (id) => { await page.goto(U + '#today'); await page.waitForTimeout(600); await page.evaluate((x) => __lemma.open([x]), id); await page.waitForTimeout(1200); await page.click('#rvbox summary'); await page.waitForTimeout(200); return page.locator('#rvbox').innerText(); };
  let t = await open('AN-04-002');
  ok(t.includes('人による数学的確認済み') && t.includes('2027-01-10') && t.includes('確認者A') && t.includes('問題文・解答・解説') && /人による数学的確認\s*済み/.test(t), '確認済み：確認日・確認者・確認した対象を出す');
  ok(!t.includes('完了していません'), '確認済みの問題に「未確認」の文を出さない');
  ok(/難易度・分類（教材としての確認）\s*OK・見直し待ち/.test(t), '難易度・分類の確認は数学的確認と別の行に出す');
  await page.click('#quit').catch(() => {});
  t = await open('AN-04-003');
  ok(t.includes('修正確認済み') && t.includes('もう一度確認しました') && t.includes('確認者B'), '修正確認済み');
  await page.click('#quit').catch(() => {});
  t = await open('AN-04-004');
  ok(t.includes('修正待ち') && t.includes('誤りがある可能性') && t.includes('要修正：解答'), '修正待ち：要修正の項目を出す');
  await page.click('#quit').catch(() => {});
  t = await open('AN-04-005');
  ok(t.includes('一部だけ人が確認') && t.includes('問題文・解答') && /人による数学的確認\s*一部のみ/.test(t), '一部だけ確認：確認済みにしない');
  await page.click('#quit').catch(() => {});
  await page.goto(U + '#search=AN-04-00'); await page.waitForTimeout(1500);
  const tagOf = async (id) => (await page.locator(`.res-row[data-pid="${id}"] .rv-tag`).innerText()).trim();
  ok(await tagOf('AN-04-002') === '✓ 人が確認済み' && await tagOf('AN-04-003') === '✓ 修正確認済み' && await tagOf('AN-04-004') === '修正待ち' && await tagOf('AN-04-005') === '一部確認' && await tagOf('AN-04-001') === '確認前',
    '一覧の小さな表示が状態ごとに変わる');
  await page.selectOption('#srv', 'verified'); await page.waitForTimeout(800);
  const ids = await page.locator('.results .res-row').evaluateAll(bs => bs.map(b => b.dataset.pid));
  ok(ids.sort().join() === 'AN-04-002,AN-04-003', `「人が確認済み」で絞り込むと確認済み・修正確認済みだけ（${ids}）`);
  await page.selectOption('#srv', 'fix'); await page.waitForTimeout(800);
  ok((await page.locator('.results .res-row').evaluateAll(bs => bs.map(b => b.dataset.pid))).join() === 'AN-04-004', '「修正待ち」で絞り込める');
  await page.selectOption('#srv', 'pending'); await page.waitForTimeout(800);
  const pend = await page.locator('.results .res-row').evaluateAll(bs => bs.map(b => b.dataset.pid));
  ok(pend.includes('AN-04-005') && pend.includes('AN-04-001') && !pend.includes('AN-04-002') && !pend.includes('AN-04-004'), '「人による確認前」には一部だけ確認した問題も入る');
  await page.selectOption('#srv', 'all'); await page.waitForTimeout(300);
  await page.goto(U + '#review'); await page.waitForTimeout(800);
  const row = await page.locator('.rv-table tbody tr').first().innerText();
  const univN = (await (await page.request.get(U + 'data/index.json')).json()).problems.filter(e => /^(AN|AL|GE|OT)-/.test(e.f)).length;
  const fmt = (x) => x.toLocaleString('ja-JP');
  ok(new RegExp(`大学数学\\s+${fmt(univN)}\\s+2\\s+1\\s+${fmt(univN - 3)}`).test(row), `お知らせの表：大学数学 確認済み 2・修正待ち 1・確認前 ${univN - 3}（${row.replace(/\s+/g, ' ')}）`);
  ok(errs.length === 0, 'ページのエラーなし ' + errs);
  await ctx.close();
}

await browser.close(); srv.close();
console.log(`e2e_review: ${n - failed} / ${n} 件 OK`);
process.exit(failed ? 1 : 0);
