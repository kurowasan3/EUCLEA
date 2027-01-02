// 分野の区分の画面（v0.16）：大学院のタブ、幾何の大区分の見出し（科目のページ・分野を選ぶ・定着度・検索）（Playwright・スマートフォンの幅）
import fs from 'fs';
import path from 'path';
import { chromium, startServer, openPage, root } from './ui_screens.mjs';

let failed = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { failed++; console.log('    FAIL ' + m); } };
const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
const { ctx, page } = await openPage(browser, { scheme: 'light', seeded: true });
const idx = await (await page.request.get(U + 'data/index.json')).json();
const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ---- ホーム：コースのタブに大学院
await page.goto(U + '#today'); await page.waitForTimeout(1200);
const tabs = await page.locator('.course-tabs button').allInnerTexts();
ok(tabs.includes('大学院') && tabs.indexOf('大学院') === tabs.indexOf('大学数学') + 1, 'コースのタブ：大学数学の次に大学院 ' + tabs);
ok(await over() <= 1, `タブが増えても横にはみ出さない（${await over()}px）`);

// ---- 幾何の科目のページ：4つの大区分の見出しと、その下の分野
await page.goto(U + '#practice=' + encodeURIComponent('幾何')); await page.waitForTimeout(1200);
const heads = await page.locator('.grp-row b').allInnerTexts();
ok(heads.join() === '集合と位相,古典幾何学,微分幾何学,位相幾何学', '大区分の見出し ' + heads);
const rows = await page.locator('.subj-block > *').evaluateAll(es => es.map(e => e.classList.contains('grp-row') ? 'G:' + e.querySelector('b').textContent : e.querySelector('.unit-row') ? e.querySelector('.unit-row').dataset.f : ''));
ok(rows.filter(Boolean).join() === 'G:集合と位相,GE-14,G:古典幾何学,GE-15,G:微分幾何学,GE-17,GE-18,GE-19,G:位相幾何学,GE-16', '見出しの下に分野が並ぶ ' + rows);
const names = await page.locator('.unit-row .nm').allInnerTexts();
ok(names.join() === '集合と位相,アフィン幾何・射影幾何,曲線と曲面,リーマン幾何,多様体・微分トポロジー,代数的位相幾何学', '分野名 ' + names);
const dgCount = idx.problems.filter(e => ['GE-17', 'GE-18', 'GE-19'].includes(e.f)).length;
ok((await page.locator('.grp-row', { hasText: '微分幾何学' }).innerText()).includes(`/ ${dgCount}`), `微分幾何学の見出しに3分野の合計（${dgCount}問）`);
ok(await over() <= 1, `科目のページが横にはみ出さない（${await over()}px）`);
await page.locator('.grp-row', { hasText: '微分幾何学' }).click(); await page.waitForTimeout(1500);
ok(await page.locator('#quit').count() === 1, '大区分の見出しから演習を始められる');
const chip = await page.locator('.chip', { hasText: '幾何・' }).first().innerText().catch(() => '');
ok(['幾何・曲線と曲面', '幾何・リーマン幾何', '幾何・多様体・微分トポロジー'].includes(chip.trim()), '出題は微分幾何学の分野から（' + chip + '）');
await page.click('#quit').catch(() => {}); await page.waitForTimeout(400);

// ---- 解析（大区分なし）は今までどおり見出しなし
await page.goto(U + '#practice=' + encodeURIComponent('解析')); await page.waitForTimeout(1000);
ok(await page.locator('.grp-row').count() === 0 && await page.locator('.unit-row').count() === 7, '解析は見出しなしで7分野');

// ---- 分野を選ぶ：大区分の名前で3分野をまとめて選ぶ／外す
await page.goto(U + '#practice'); await page.waitForTimeout(1000);
await page.click('#none'); await page.waitForTimeout(300);
ok((await page.locator('.grp-tog').allInnerTexts()).join() === '集合と位相,古典幾何学,微分幾何学,位相幾何学', '分野を選ぶ：幾何の大区分');
await page.locator('.grp-tog', { hasText: '微分幾何学' }).click(); await page.waitForTimeout(300);
const on = await page.locator('.tog.on[data-f]').evaluateAll(bs => bs.map(b => b.dataset.f));
ok(on.sort().join() === 'GE-17,GE-18,GE-19', '大区分を押すとその分野だけ選ばれる ' + on);
await page.locator('.grp-tog', { hasText: '微分幾何学' }).click(); await page.waitForTimeout(300);
ok(await page.locator('.tog.on[data-f]').count() === 0, 'もう一度押すと外れる');
await page.click('#all'); await page.waitForTimeout(300);

// ---- 定着度：幾何の分野の一覧に大区分の見出し
await page.goto(U + '#map'); await page.waitForTimeout(1200);
ok((await page.locator('h3.grp-h').allInnerTexts()).join() === '集合と位相,古典幾何学,微分幾何学,位相幾何学', '定着度：大区分の見出し');
ok(await over() <= 1, `定着度が横にはみ出さない（${await over()}px）`);

// ---- 検索の分野の絞り込み：「幾何・微分幾何学」のように分かれる
await page.goto(U + '#search='); await page.waitForTimeout(1200);
const og = await page.locator('#sfield optgroup').evaluateAll(gs => gs.map(g => g.label));
ok(og.includes('幾何・微分幾何学') && og.includes('代数幾何学') && og.includes('解析'), '検索の分野：大区分つきの見出しと代数幾何学 ' + og.filter(x => /幾何/.test(x)));

// ---- 大学院のタブ：代数幾何学だけ
await page.goto(U + '#today'); await page.waitForTimeout(1000);
await page.locator('.course-tabs button', { hasText: '大学院' }).click(); await page.waitForTimeout(1200);
const cells = await page.locator('.subj-cell b').allInnerTexts();
ok(cells.join() === '代数幾何学', '大学院：科目は代数幾何学 ' + cells);
const agN = idx.problems.filter(e => e.f === 'AG-62').length;
await page.locator('.subj-cell').first().click(); await page.waitForTimeout(1000);
ok((await page.locator('.unit-row').innerText()).includes(`/ ${agN}`), `代数幾何学 ${agN}問`);
await page.locator('.unit-row').click(); await page.waitForTimeout(1500);
ok(await page.locator('#quit').count() === 1, '代数幾何学の演習を始められる');
await page.click('#quit').catch(() => {}); await page.waitForTimeout(400);
await page.goto(U + '#map'); await page.waitForTimeout(1200);
ok(await page.locator('svg.radar').count() === 0 && (await page.locator('.card-row .nm').allInnerTexts()).join() === '代数幾何学', '大学院の定着度：1分野なのでレーダー図は出さない');
await page.goto(U + '#units=AG-62'); await page.waitForTimeout(1500);
ok(await page.locator('.urow[data-u]').count() >= 10 && (await page.locator('.urow.unassigned').innerText()).includes(`${agN}問`), '代数幾何学の単元別：単元はあり、問題はすべて単元未割り当て');
// v0.20（Phase 5）：旧名で検索しても、その分野の問題が見つかる（分野名の変更の前に覚えた名前で探せる）
for (const [q, key] of [['線形幾何', 'GE-15'], ['応用数学', 'OT-23']]) {
  await page.goto(U + '#search=' + encodeURIComponent(q)); await page.waitForTimeout(1500);
  const ids = await page.locator('.results .res-row').evaluateAll(bs => bs.map(b => b.dataset.pid));
  const idx = JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8'));
  const inField = new Set(idx.problems.filter(e => e.f === key).map(e => e.id));
  ok(ids.length > 0 && ids.filter(id => inField.has(id)).length >= Math.min(10, ids.length / 2), `旧名「${q}」で検索すると ${key} の問題が出る（${ids.filter(id => inField.has(id)).length}/${ids.length}）`);
}
ok(page.errors.length === 0, 'ページのエラーなし ' + page.errors);

await ctx.close(); await browser.close(); srv.close();
console.log(`e2e_fields: ${n - failed} / ${n} 件 OK`);
process.exit(failed ? 1 : 0);
