// 単元別の画面（#units）と、検索の分野の絞り込み・言葉なしの一覧・条件のリセット（Playwright・Chromium・スマートフォンの幅）
import { chromium, startServer, openPage } from './ui_screens.mjs';

let failed = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { failed++; console.log('    FAIL ' + m); } };
const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
const { ctx, page } = await openPage(browser, { scheme: 'light', seeded: true });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const idx = await (await page.request.get(U + 'data/index.json')).json();
const units = await (await page.request.get(U + 'data/units.json')).json();

// ---- 単元別：解析（AN-04 複素関数論）
const F = 'AN-04';
await page.goto(U + '#practice=' + encodeURIComponent('解析')); await page.waitForTimeout(1200);
ok(await page.locator(`a.unit-link[href="#units=${F}"]`).count() === 1, '分野の一覧から「単元別」へ移れる');
await page.click(`a.unit-link[href="#units=${F}"]`); await page.waitForTimeout(1500);
const nUnits = units.fields[F].length;
ok(await page.locator('.urow[data-u]').count() === nUnits, `単元の行が単元表と同じ数（${nUnits}）`);
const fieldPub = idx.problems.filter(e => e.f === F).map(e => e.id);
const assigned = new Set(Object.keys(units.h));
const expectUn = fieldPub.filter(id => !assigned.has(id)).length;
const unText = await page.locator('.urow.unassigned').innerText();
ok(unText.includes(`${expectUn}問`), `単元未割り当て ${expectUn}問（${unText.split('\n').slice(0, 2).join(' ')}）`);
const first = units.fields[F].find(([id]) => Object.values(units.h).some(us => us.includes(id)))[0];
const nh = Object.values(units.h).filter(us => us.includes(first)).length;
const rowText = await page.locator(`.urow[data-u="${first}"]`).innerText();
ok(rowText.includes(`${nh}問`) && rowText.includes('未演習') && rowText.includes('正答率') && rowText.includes('習得度') && rowText.includes('解法カード'), `単元の行に問題数・未演習・正答率・習得度・解法カード（${first}）`);
const aiOnly = units.fields[F].map(([id]) => id).find(id => Object.values(units.ai).some(cs => cs.some(c => c[0] === id)) && !Object.values(units.h).some(us => us.includes(id)));
if (aiOnly) {
  const t = await page.locator(`.urow[data-u="${aiOnly}"]`).innerText();
  ok(/^[\s\S]*\n?0問/.test(t) && t.includes('AI判定の候補'), 'AI判定の候補だけの単元は 0問（候補は別に表示）');
}
ok((await page.locator('#ubox').innerText()).includes('人の確認前'), 'AI判定は人の確認前と明記');
const ow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
ok(ow <= 1, `スマートフォンの幅で横にはみ出さない（${ow}px）`);
await page.locator(`.urow[data-u="${first}"] [data-go="h"]`).click(); await page.waitForTimeout(1500);
ok(await page.locator('#quit').count() === 1, '単元から演習を始められる');
await page.click('#quit').catch(() => {}); await page.waitForTimeout(300);

// ---- 検索：分野だけで一覧・言葉と分野の組み合わせ・リセット
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('euclea.v1')); Object.assign(s.practice, { sfield: '', sfilter: 'all', srv: 'all', sort: 'rel' }); localStorage.setItem('euclea.v1', JSON.stringify(s)); });
await page.goto(U + '#search='); await page.reload(); await page.waitForTimeout(1200);
ok(await page.locator('#sfield').count() === 1 && await page.locator('#sreset').count() === 0, '最初は分野「すべて」で、リセットのボタンは出さない');
await page.selectOption('#sfield', F); await page.waitForTimeout(1200);
const cnt = await page.locator('#scount').innerText();
const lvs = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')).practice.levels);
const expect = idx.problems.filter(e => e.f === F && (lvs || [0, 1, 2, 3, 4]).includes(e.lv)).length;
ok(cnt.includes(`${expect}問`), `言葉なしで分野の問題を一覧（${cnt} / 期待 ${expect}）`);
ok(await page.locator('#sreset').count() === 1, '条件を変えるとリセットのボタンが出る');
await page.goto(U + '#search=' + encodeURIComponent('留数')); await page.waitForTimeout(1500);
const ids = await page.locator('.results .res-row').evaluateAll(rs => rs.map(r => r.dataset.pid));
ok(ids.length > 0 && ids.every(id => idx.problems.find(e => e.id === id).f === F), `言葉と分野の組み合わせ（${ids.length}件すべて ${F}）`);
await page.click('#sreset'); await page.waitForTimeout(1200);
ok(await page.locator('#sfield').inputValue() === '' && await page.locator('#sreset').count() === 0, 'リセットで分野・絞り込み・並べ方が初期に戻る');
const all = await page.locator('#scount').innerText();
ok(/\d+問 見つかりました/.test(all), `リセット後の件数（${all}）`);

ok(errs.length === 0, 'ページのエラーなし ' + errs);
await ctx.close(); await browser.close(); srv.close();
console.log(`  ${n - failed}/${n} 件 OK`);
process.exit(failed ? 1 : 0);
