// 数学知識体系（Phase 4）のブラウザでのテスト（Playwright・Chromium）
//   node tests/e2e_kb.mjs
//   ・一覧・概念・定理・知識マップの画面（スマートフォン・PC、ライト・ダーク）：数式・はみ出し・エラー
//   ・定理の仮定（H1…）への移動、旧 ID のリンク、無い ID、絞り込み、知識マップの枠から各ページへ
//   ・演習の詳しい解説から概念・定理の説明を重ねて開く（画面は移らない・記録は今までどおり）
//   ・data/kb.json が読めなくても詳しい解説は出る
//   ・配信用の dist/（CSP）・Service Worker で、オフラインでも概念・定理の画面が開く
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, selfMode, root, UI_STATE } from './ui_screens.mjs';

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const metrics = (page) => page.evaluate(() => ({
  hs: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  katex: document.querySelectorAll('#view .katex').length, kerr: document.querySelectorAll('.katex-error').length,
  raw: /\$[^$\s][^$]*\$/.test(document.querySelector('#view').innerText),
  h1: document.querySelector('#view h1')?.textContent || '',
}));

const srv = await startServer();
const U = srv.url;
const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- 1. 画面の大きさ × ライト・ダーク
  for (const [vname, viewport] of [['スマートフォン', { width: 390, height: 844 }], ['PC', { width: 1280, height: 860 }]]) for (const scheme of ['light', 'dark']) {
    const tag = `${vname}・${scheme}`;
    const { ctx, page } = await openPage(browser, { viewport, scheme });
    for (const [hash, h1] of [['#kb', '概念・定理'], ['#concept=c.la.eigenvalue', '固有値・固有ベクトル'], ['#theorem=t.an.lhopital', 'ロピタルの定理'], ['#theorem=t.de.picard-lindelof', '解の存在と一意性'], ['#kmap', '知識マップ'], ['#kmap=t.an.taylor', '知識マップ：テイラー']]) {
      await page.goto(U + hash); await page.waitForTimeout(900);
      const m = await metrics(page);
      ok(m.h1.startsWith(h1), `${tag} ${hash}：見出し（${m.h1}）`);
      ok(m.hs <= 0, `${tag} ${hash}：画面全体が横にはみ出さない（${m.hs}px）`);
      ok(m.kerr === 0 && !m.raw && (hash.startsWith('#kmap') || hash === '#kb' || m.katex > 3), `${tag} ${hash}：数式が描画される（${m.katex} 個、エラー ${m.kerr}）`);
    }
    // ダーク：知識マップの枠と地・文字の色が違う
    await page.goto(U + '#kmap'); await page.waitForTimeout(700);
    const col = await page.evaluate(() => { const r = document.querySelector('.kbm-n rect'), t = document.querySelector('.kbm-n text'), w = document.querySelector('.kbm-wrap'); return { fill: getComputedStyle(r).fill, stroke: getComputedStyle(r).stroke, text: getComputedStyle(t).fill, bg: getComputedStyle(w).backgroundColor }; });
    ok(col.stroke !== col.fill && col.text !== col.fill, `${tag}：知識マップの枠・文字・地の色が違う（${JSON.stringify(col)}）`);
    ok(page.errors.length === 0, `${tag}：エラーなし ${page.errors.join(' / ')}`);
    if (scheme === 'dark') await page.screenshot({ path: path.join(os.tmpdir(), `kb-${vname}-map.png`) }).catch(() => {});
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2. 画面の操作
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    // 定理：破れている仮定のボタンで仮定へ（ハッシュは変わらない）
    await page.goto(U + '#theorem=t.an.rolle'); await page.waitForTimeout(800);
    const hyp = await page.locator('.kb-hyp li').count();
    ok(hyp === 3, `ロルの定理：仮定 H1〜H3（${hyp}）`);
    ok(await page.locator('.kb-viol').count() === 3, 'ロルの定理：適用できない例 3 つに、破れている仮定');
    await page.locator('.kb-hlink[data-jump="kb-H2"]').first().click(); await page.waitForTimeout(800);
    const top = await page.evaluate(() => document.getElementById('kb-H2').getBoundingClientRect().top);
    ok(top > 0 && top < 844 && await page.evaluate(() => location.hash) === '#theorem=t.an.rolle', `仮定 H2 へ移動し、画面は変わらない（top ${Math.round(top)}）`);
    // 証明を開く
    await page.locator('.kb-proof summary').click(); await page.waitForTimeout(200);
    ok(await page.locator('.kb-proof li').first().isVisible(), '証明を開ける');
    // 使う定理のチップ → そのページ
    await page.locator('.chips .kb-chip.theorem').first().click(); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === '#theorem=t.an.evt', `使う定理（最大値・最小値の定理）のページへ（${await page.evaluate(() => location.hash)}）`);
    // 旧 ID・種類の違うハッシュは今のページへ
    await page.goto(U + '#concept=c.an.lhopital'); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === '#theorem=t.an.lhopital' && (await page.locator('h1').innerText()) === 'ロピタルの定理', '旧 ID（#concept=c.an.lhopital）は今のページ（#theorem=t.an.lhopital）へ');
    await page.goto(U + '#concept=c.la.nothing'); await page.waitForTimeout(600);
    ok(/見つかりません/.test(await page.locator('#view').innerText()), '無い ID は「見つかりません」');
    // 一覧の絞り込み
    await page.goto(U + '#kb'); await page.waitForTimeout(700);
    await page.fill('#kbq', '固有'); await page.click('#kbform button'); await page.waitForTimeout(600);
    const rows = await page.locator('.kb-row').allInnerTexts();
    ok(rows.length >= 3 && rows.every(t => /固有/.test(t)), `一覧の絞り込み「固有」（${rows.length} 件）`);
    // 概念のページ：前提（学ぶ順）・関連問題
    await page.goto(U + '#concept=c.la.diagonalization'); await page.waitForTimeout(800);
    ok(await page.locator('.kb-pre li').count() >= 3 && await page.locator('.kb-pre li.direct').count() === 2, '対角化：前提の全体と、直接の前提 2 つ');
    ok(await page.locator('.kb-prow').count() >= 3, '対角化：関連問題・使う詳しい解説');
    // 関連問題を押すと、その問題の演習が始まる（既存の #ids= の仕組み）
    await page.locator('.kb-prow').first().click(); await page.waitForTimeout(1500);
    ok(await page.locator('.qhtml').count() >= 1, '関連問題から演習を始められる');
    // 知識マップ：枠を押すとそのページへ
    await page.goto(U + '#kmap=area:la'); await page.waitForTimeout(800);
    const nn = await page.locator('.kbm-n').count();
    ok(nn === 12, `線形代数の知識マップ：8 概念 + 4 定理（${nn}）`);
    ok(await page.locator('.kbm-list li').count() === nn, '知識マップと同じ内容の文字の一覧');
    await page.locator('.kbm-n[data-id="c.la.jordan"]').click(); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === '#concept=c.la.jordan', '知識マップの枠からページへ');
    // 解法カードの一覧から入れる
    await page.goto(U + '#techs'); await page.waitForTimeout(1200);
    ok(await page.locator('a[href="#kb"]').count() >= 1 && await page.locator('a[href="#kmap"]').count() >= 1, '解法カードの一覧から概念・定理・知識マップへ');
    ok(page.errors.length === 0, `操作：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 3. 詳しい解説から概念・定理の説明を重ねて開く
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await selfMode(page, U);
    await page.evaluate(() => __lemma.open(['AN-01-011'])); await page.waitForTimeout(900);
    await page.locator('#conf button').nth(1).click(); await page.click('#reveal');
    await page.waitForSelector('.rx-kbrow .kb-chip', { timeout: 8000 }).catch(() => {});
    ok(await page.locator('.rx-kbrow .kb-chip').count() >= 3, `使う概念・定理のチップ（${await page.locator('.rx-kbrow .kb-chip').count()}）`);
    ok(await page.locator('.rx-kbref').count() >= 1, '文の中の概念へのリンク');
    const h0 = await page.evaluate(() => location.hash);
    await page.locator('.rx-thm .kb-chip').first().click(); await page.waitForTimeout(700);
    ok(await page.locator('#kbsheet [role="dialog"]').count() === 1 && /ロピタルの定理/.test(await page.locator('#kbsheet h2').innerText()), '定理ブロックからロピタルの定理の説明を重ねて開く');
    ok(await page.locator('#kbsheet .kb-hyp li').count() === 4, '重ねた説明に仮定 H1〜H4');
    ok(await page.evaluate(() => location.hash) === h0 && await page.locator('#solbox').count() === 1, '画面は移らない（演習の画面のまま）');
    ok(await page.evaluate(() => document.activeElement.classList.contains('kb-close')), '開いたら「閉じる」にフォーカス');
    for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
    ok(await page.evaluate(() => !!document.activeElement.closest('#kbsheet')), 'Tab を押してもフォーカスは説明の中');
    await page.locator('#kbsheet button[data-kb]').first().click(); await page.waitForTimeout(500);
    ok(/コーシーの平均値の定理/.test(await page.locator('#kbsheet h2').innerText()), '説明の中の前提から、別の説明へ');
    ok((await page.locator('#kbsheet a[target="_blank"]').getAttribute('href')).startsWith('#theorem='), '全体のページは新しいタブ');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('#kbsheet').count() === 0, 'Esc で閉じる');
    await page.locator('.rx-kbref').first().click(); await page.waitForTimeout(500);
    ok(/不定形/.test(await page.locator('#kbsheet h2').innerText()), '文の中のリンクから概念「不定形」');
    await page.locator('#kbsheet').click({ position: { x: 5, y: 5 } }); await page.waitForTimeout(200);
    ok(await page.locator('#kbsheet').count() === 0, '外側を押すと閉じる');
    // 閉じたあと、自己採点はそのまま（学習記録の形は今までどおり）
    await page.locator('#self button[data-g="full"]').click(); await page.waitForTimeout(400);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')));
    ok(st.problems['AN-01-011'] && !/"(c|t)\.(an|sr|la|de)\./.test(JSON.stringify(st)), '自己採点は記録され、記録に知識体系の項目は入らない');
    ok(page.errors.length === 0, `重ねた説明：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // data/kb.json が読めないときも詳しい解説は出る（チップが出ないだけ）
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await ctx.route('**/data/kb.json', r => r.fulfill({ status: 404, body: '' }));
    await selfMode(page, U);
    await page.evaluate(() => __lemma.open(['AN-02-001'])); await page.waitForTimeout(900);
    await page.locator('#conf button').nth(1).click(); await page.click('#reveal');
    await page.waitForSelector('.rx .katex', { timeout: 8000 }).catch(() => {});
    ok(await page.locator('.rx').count() === 1 && await page.locator('.rx-kbrow').count() === 0, 'kb.json が読めなくても詳しい解説は出る（チップなし）');
    await page.goto(U + '#kb'); await page.waitForTimeout(800);
    ok(/読み込めませんでした/.test(await page.locator('#view').innerText()), 'kb.json が読めないときは一覧で知らせる');
    ok(page.errors.filter(e => !/404|Failed to load resource/.test(e)).length === 0, `エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}

// ---------------------------------------------------------------- 4. dist/（CSP）とオフライン
{
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-kb-dist-'));
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });
  ok(['data/kb.json', 'js/kb.js', 'js/kbview.js'].every(f => fs.existsSync(path.join(dist, f))), 'dist に kb.json・kb.js・kbview.js が入る');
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
    const ctx = await b2.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow', colorScheme: 'dark' });
    await ctx.addInitScript((s) => { if (!localStorage.getItem('euclea.v1')) localStorage.setItem('euclea.v1', s); }, UI_STATE);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); });
    await page.goto(D + '#today'); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await page.reload(); await page.waitForTimeout(2500);   // 起動の後で kb.json を先に取っておく
    await page.goto(D + '#theorem=t.la.distinct-diagonalizable'); await page.waitForTimeout(1200);
    ok(/対角化可能/.test(await page.locator('h1').innerText()), 'dist（CSP）：定理のページ');
    await ctx.setOffline(true);
    await page.reload().catch(() => {}); await page.waitForTimeout(1500);
    await page.goto(D + '#kmap=area:de').catch(() => {}); await page.waitForTimeout(1200);
    ok(await page.locator('.kbm-n').count() === 9, `dist・オフライン：微分方程式の知識マップ（${await page.locator('.kbm-n').count()}）`);
    await page.goto(D + '#concept=c.de.lipschitz').catch(() => {}); await page.waitForTimeout(1000);
    ok(/リプシッツ/.test(await page.locator('h1').innerText()) && await page.locator('.katex').count() > 3, 'dist・オフライン：概念のページと数式');
    ok(errs.length === 0, `dist（CSP）：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`kb e2e: ${pass} 件 OK${fail ? `、${fail} 件失敗` : ''}`);
process.exitCode = fail ? 1 : 0;
