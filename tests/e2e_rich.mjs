// リッチ解説（Phase 3）のブラウザでのテスト（Playwright・Chromium）
//   node tests/e2e_rich.mjs
//   ・iPhone（390）・iPad 縦（820）・iPad 横（1180）・PC（1280）の幅、ライト・ダーク
//   ・既存の解説がそのまま出て、その下に「詳しい解説」が足される。リッチ解説の無い問題は今までどおり
//   ・数式（KaTeX）・図（SVG）が描かれる、画面全体が横にはみ出さない、広い画面では問題文と解説が左右に並ぶ
//   ・短く／詳しく、目次・参照の移動、操作できる教材（接線・行列・数列・2次関数・定積分）
//   ・配信用の dist/（CSP つき）・Service Worker で、オフラインでも詳しい解説が出る
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, selfMode, root, UI_STATE } from './ui_screens.mjs';

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const SIZES = [
  { name: 'iPhone', viewport: { width: 390, height: 844 }, wide: false },
  { name: 'iPad 縦', viewport: { width: 820, height: 1180 }, wide: false },
  { name: 'iPad 横', viewport: { width: 1180, height: 820 }, wide: true },
  { name: 'PC', viewport: { width: 1280, height: 860 }, wide: true },
];
// なめらかに送る動きが止まるまで待つ（決まった時間だけ待つと、送っている途中の位置を測ってしまう）
async function settle(page) {
  await page.waitForTimeout(200);
  for (let last = null, same = 0, i = 0; i < 80 && same < 4; i++) {
    const y = await page.evaluate(() => scrollY);
    same = y === last ? same + 1 : 0; last = y;
    await page.waitForTimeout(100);
  }
}
async function openSolution(page, U, pid) {
  await selfMode(page, U);
  await page.evaluate((id) => __lemma.open([id]), pid); await page.waitForTimeout(900);
  await page.locator('#conf button').nth(1).click(); await page.click('#reveal');
  await page.waitForSelector('.rx .katex', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
}

const srv = await startServer();
const U = srv.url;
const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- 1. 画面の大きさ × ライト・ダーク
  for (const size of SIZES) for (const scheme of ['light', 'dark']) {
    const tag = `${size.name}・${scheme}`;
    const { ctx, page } = await openPage(browser, { viewport: size.viewport, scheme });
    await openSolution(page, U, 'AN-02-001');
    ok(await page.locator('#solbox').count() === 1, `${tag}：既存の「解答・解説」が1つ`);
    ok(await page.locator('.rx').count() === 1, `${tag}：詳しい解説が出る`);
    ok(await page.evaluate(() => { const a = document.querySelector('#solbox'), b = document.querySelector('.rx'); return !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)); }), `${tag}：詳しい解説は既存の解説の後`);
    ok(/AI が作成した下書き・人による確認はまだ/.test(await page.locator('.rx-badge').innerText()), `${tag}：未確認の表示`);
    const m = await page.evaluate(() => ({
      katex: document.querySelectorAll('.rx .katex').length, kerr: document.querySelectorAll('.rx .katex-error').length,
      svg: document.querySelectorAll('.rx svg.rxp').length, raw: /\$[^$]+\$/.test(document.querySelector('.rx').innerText.replace(/\s+/g, ' ')),
      hscroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rx: document.querySelector('.rx').getBoundingClientRect().toJSON(),
      side: document.querySelector('.rx-side').getBoundingClientRect().toJSON(), main: document.querySelector('.rx-main').getBoundingClientRect().toJSON(),
      sticky: getComputedStyle(document.querySelector('.rx-side')).position,
      qopen: document.querySelector('.rx-q').open,
      bg: getComputedStyle(document.querySelector('.rxp-bg')).fill, line: getComputedStyle(document.querySelector('.rxp-line.s1')).stroke,
      text: getComputedStyle(document.querySelector('.rx-p')).color, card: getComputedStyle(document.querySelector('.rx')).backgroundColor,
      over: [...document.querySelectorAll('.rx .rx-p, .rx .rx-fig, .rx .rx-int, .rx .rx-tablewrap')].filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length,
    }));
    ok(m.katex > 80 && m.kerr === 0 && !m.raw, `${tag}：数式が KaTeX で描画される（${m.katex} 個、エラー ${m.kerr}）`);
    ok(m.svg >= 3, `${tag}：図が SVG で描かれる（${m.svg}）`);
    ok(m.hscroll <= 0 && m.over === 0, `${tag}：画面全体が横にはみ出さない（${m.hscroll}px・はみ出す要素 ${m.over}）`);
    if (size.wide) ok(m.side.right <= m.main.left && m.sticky === 'sticky' && m.qopen && m.rx.width > 900, `${tag}：問題文・目次が左、解説が右に並ぶ（${Math.round(m.side.right)} ≤ ${Math.round(m.main.left)}、幅 ${Math.round(m.rx.width)}）`);
    else ok(m.side.bottom <= m.main.top + 1 && !m.qopen, `${tag}：狭い画面では縦に並び、問題文は閉じておく`);
    ok(m.bg !== m.line && m.text !== m.card, `${tag}：図の線と地・文字と地の色が違う（${m.line} / ${m.bg}）`);
    ok(page.errors.length === 0, `${tag}：エラーなし ${page.errors.join(' / ')}`);
    if (size.name === 'iPhone' || size.name === 'PC') await page.locator('.rx').screenshot({ path: path.join(os.tmpdir(), `rx-${size.name}-${scheme}.png`) }).catch(() => {});
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2. 操作：短く／詳しく・目次・参照・教材
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await openSolution(page, U, 'AN-02-001');
    const vis = (sel) => page.locator(sel).first().isVisible();
    ok(await vis('[data-sec="why"]') && await vis('[data-sec="verify"]'), '詳しく：「なぜ」「検算」の段が見える');
    await page.click('.rx-mode [data-mode="short"]'); await page.waitForTimeout(200);
    ok(!(await vis('[data-sec="why"]')) && !(await vis('[data-sec="verify"]')) && await vis('[data-sec="solution"]'), '短く：「なぜ」「検算」を隠し、「詳しい解答」は残す');
    ok(await page.getAttribute('.rx-mode [data-mode="short"]', 'aria-pressed') === 'true', '短く：aria-pressed');
    ok(!(await vis('[data-detail="1"]')), '短く：詳しい解説だけのブロックを隠す');
    await page.click('.rx-mode [data-mode="detailed"]'); await page.waitForTimeout(200);
    ok(await vis('[data-sec="why"]'), '詳しく に戻すと見える');
    // 目次：押すとその段が画面に入る（ページ内の # リンクではないので、アプリの画面は変わらない）
    const hash0 = await page.evaluate(() => location.hash);
    await page.click('.rx-toc-i[data-jump$="-s-verify"]'); await settle(page);
    const top = await page.evaluate(() => document.querySelector('[data-sec="verify"]').getBoundingClientRect().top);
    ok(top >= -2 && top < 300 && await page.evaluate(() => location.hash) === hash0, `目次で「検算」へ移動し、画面は変わらない（top ${Math.round(top)}）`);
    // 参照：式番号のボタンで式へ
    await page.locator('.rx-ref[data-jump$="-eq-fx"]').first().click(); await settle(page);
    const eqTop = await page.evaluate(() => document.querySelector('[id$="-eq-fx"]').getBoundingClientRect().top);
    ok(eqTop >= -2 && eqTop < 300, `参照 (1) で式へ移動（top ${Math.round(eqTop)}）`);
    // 接線の教材：スライダーを動かすと傾きが変わる（g(x) = 2x³ − 3x²、x₀ = 1 で 0、x₀ = 3/2 で 9/2）
    const tang = page.locator('.rx-int[data-block="v3"]');
    await tang.scrollIntoViewIfNeeded();
    const readSlope = async () => (await tang.locator('.rx-int-out dd').nth(1).innerText()).replace(/\s+/g, '');
    await tang.locator('input[type=range]').fill('1'); await page.waitForTimeout(250);
    ok(/=0$/.test((await readSlope()).split('\n').pop()) || (await readSlope()).endsWith('=0'), `接線：x₀=1 で傾き 0（${await readSlope()}）`);
    await tang.locator('input[type=range]').fill('1.5'); await page.waitForTimeout(250);
    ok(/92/.test(await readSlope()), `接線：x₀=3/2 で傾き 9/2（${await readSlope()}）`);
    ok(/1\.5/.test(await tang.locator('output').innerText()), 'スライダーの値の表示');
    ok(page.errors.length === 0, `操作：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 860 }, scheme: 'dark' });
    await openSolution(page, U, 'AL-01-002');
    const w = page.locator('.rx-int[data-block="v2"]');
    await w.scrollIntoViewIfNeeded();
    const det = async () => (await w.locator('.rx-int-out dd').first().innerText()).replace(/\s+/g, '');
    ok(/10/.test(await det()), `行列：初めは det A = 10（${await det()}）`);
    await w.locator('input[data-i="0"][data-j="1"]').fill('0'); await page.waitForTimeout(250);
    ok(/12/.test(await det()), `行列：(1,2) 成分を 0 にすると det A = 12（${await det()}）`);
    const eigLines = await w.locator('.rxp-eig').count();
    ok(eigLines === 2, `行列：固有ベクトルの線 2 本（${eigLines}）`);
    await w.locator('input[data-i="0"][data-j="0"]').fill('abc'); await page.waitForTimeout(250);
    ok(await w.locator('.rx-err').count() === 1, '行列：読めない成分はエラーを表示（図はそのまま）');
    await w.locator('[data-reset]').click(); await page.waitForTimeout(250);
    ok(/10/.test(await det()), '行列：元に戻す');
    ok(page.errors.length === 0, `行列の教材：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 820, height: 1180 } });
    await openSolution(page, U, 'AN-01-003');
    const w = page.locator('.rx-int[data-block="v3"]');
    await w.scrollIntoViewIfNeeded();
    await w.locator('input[type=range]').fill('20'); await page.waitForTimeout(250);
    ok(await w.locator('.rx-int-fig svg.rxp .rxp-mk.square').count() === 20, '数列：N=20 で部分和の点が 20 個');
    ok(/5\.9995/.test(await w.locator('.rx-int-out').innerText()), `数列：S₂₀ ≈ 5.9995（${(await w.locator('.rx-int-out').innerText()).replace(/\s+/g, ' ')}）`);
    ok(page.errors.length === 0, `数列の教材：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // テスト用の文書で、2次関数・定積分の教材（サンプルに無い種類）
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await page.goto(U + '#today'); await page.waitForTimeout(800);
    await page.evaluate(async () => {
      const doc = await (await fetch('tests/fixtures/rich-widgets.json')).json();
      const m = await import('./js/rich.js');
      const host = document.createElement('div'); host.id = 'fx'; document.querySelector('#view').appendChild(host);
      host.innerHTML = m.renderRich(doc);
      m.mountRich(host, doc, { math: (el) => window.renderMathInElement && window.renderMathInElement(el, { delimiters: [{ left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false }], throwOnError: false }), tex: (el, s) => window.katex.render(s, el, { throwOnError: false }) });
    });
    await page.waitForTimeout(400);
    const q = page.locator('#fx .rx-int[data-block="w1"]');
    await q.locator('input[data-k="a"]').fill('0.5'); await q.locator('input[data-k="b"]').fill('1'); await q.locator('input[data-k="c"]').fill('2'); await page.waitForTimeout(250);
    const qo = (await q.locator('.rx-int-out').innerText()).replace(/\s+/g, '');
    ok(/D−3/.test(qo) || /D-3/.test(qo), `2次関数：a=1/2, b=1, c=2 で判別式 −3（${qo}）`);
    const integ = page.locator('#fx .rx-int[data-block="w3"]');
    await integ.locator('input[data-k="b"]').fill('2'); await page.waitForTimeout(250);
    ok(/−43|-43/.test((await integ.locator('.rx-int-out').innerText()).replace(/\s+/g, '')), `定積分：∫₀² (x²−2x) dx = −4/3（${(await integ.locator('.rx-int-out').innerText()).replace(/\s+/g, '')}）`);
    await integ.locator('input[data-k="a"]').fill('3'); await page.waitForTimeout(250);
    ok(await integ.locator('input[data-k="a"]').inputValue() === '2', '定積分：下端は上端を超えない（a ≤ b を保つ）');
    ok(page.errors.length === 0, `2次関数・定積分の教材：エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 3. リッチ解説の無い問題は今までどおり
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await openSolution(page, U, 'AN-01-001');
    await page.waitForTimeout(800);
    ok(await page.locator('#solbox').count() === 1 && await page.locator('.rx').count() === 0, 'リッチ解説の無い問題：既存の解説だけ');
    ok(await page.locator('#self button').count() > 0, 'リッチ解説の無い問題：自己採点もそのまま');
    ok(page.errors.length === 0, `エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // data/rich.json が読めない（古い配信・通信の失敗）ときも、既存の解説は出る
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await ctx.route('**/data/rich.json', r => r.fulfill({ status: 404, body: '' }));
    await openSolution(page, U, 'AN-02-001');
    ok(await page.locator('#solbox').count() === 1 && await page.locator('.rx').count() === 0, 'rich.json が読めなくても既存の解説は出る');
    ok(page.errors.filter(e => !/404|Failed to load resource/.test(e)).length === 0, `エラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // 学習記録：解説を開いて自己採点しても、記録の形は今までどおり（リッチ解説の項目を足さない）
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await openSolution(page, U, 'AN-02-001');
    await page.click('.rx-mode [data-mode="short"]');
    await page.locator('#self button[data-g="full"]').click(); await page.waitForTimeout(400);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')));
    ok(st.problems['AN-02-001'] && !JSON.stringify(st).includes('rich') && !JSON.stringify(st).includes('"rx'), '学習記録にリッチ解説の項目が入らない（短く／詳しく も保存しない）');
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}

// ---------------------------------------------------------------- 4. dist/（CSP つき）とオフライン
{
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-rich-dist-'));
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });
  ok(fs.existsSync(path.join(dist, 'data/rich.json')) && fs.existsSync(path.join(dist, 'js/rich.js')) && fs.existsSync(path.join(dist, 'js/plot.js')), 'dist に rich.json・rich.js・plot.js が入る');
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
    const ctx = await b2.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
    // 記録あり・解答の形式は自己採点（解説をすぐ出すため）
    const st = JSON.parse(UI_STATE); st.settings.answer = 'self';
    await ctx.addInitScript((s) => { if (!localStorage.getItem('euclea.v1')) localStorage.setItem('euclea.v1', s); }, JSON.stringify(st));
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); });
    await page.goto(D + '#today'); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await page.reload(); await page.waitForTimeout(2500);   // 起動の後で rich.json を先に取っておく
    // 問題の本文はオンラインで開いたことのある分だけオフラインで読める（既存の仕組み）。解説は開かずに戻る
    await page.evaluate(() => __lemma.open(['AN-01-011'])); await page.waitForTimeout(1500);
    await page.goto(D + '#today'); await page.waitForTimeout(500);
    await ctx.setOffline(true);
    await page.reload().catch(() => {}); await page.waitForTimeout(1500);
    await page.evaluate(() => __lemma.open(['AN-01-011'])); await page.waitForTimeout(1200);
    if (await page.locator('#conf button').count()) await page.locator('#conf button').nth(1).click();
    if (await page.locator('#reveal').count()) await page.click('#reveal');
    await page.waitForSelector('.rx .katex', { timeout: 8000 }).catch(() => {});
    ok(await page.locator('.rx').count() === 1 && await page.locator('.rx svg.rxp').count() >= 3, 'dist・オフライン：解説を開いたことのない問題でも詳しい解説と図が出る（起動時に取っておいた rich.json）');
    ok(errs.length === 0, `dist（CSP）：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`rich e2e: ${pass} 件 OK${fail ? `、${fail} 件失敗` : ''}`);
process.exitCode = fail ? 1 : 0;
