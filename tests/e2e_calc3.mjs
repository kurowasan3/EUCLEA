// 数学ワークベンチの「級数」「微分方程式」「2 変数」（v0.18、Phase 3）の画面：スマートフォン・PC、ライト・ダーク、古い保存、dist（CSP）・オフライン
//   node tests/e2e_calc3.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, root, UI_STATE, PHONE, PC } from './ui_screens.mjs';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('    FAIL ' + m); } };
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const txt = (page, s) => page.locator(s).innerText();
const secText = async (page, title) => { const s = page.locator('.wb-sec').filter({ hasText: title }).first(); return (await s.count()) ? s.innerText() : ''; };
const tapGraph = async (page, fx = 0.5, fy = 0.5) => { const b = await page.locator('.wb-graph canvas').boundingBox(); await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy); };

const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
try {
  for (const [vp, scheme, tag] of [[PHONE, 'light', 'スマートフォン・ライト'], [PC, 'dark', 'PC・ダーク']]) {
    const { ctx, page } = await openPage(browser, { viewport: vp, scheme });
    await page.goto(U + '#today'); await page.evaluate(() => localStorage.removeItem('euclea.wb.v1'));
    // ---- 級数：テイラー多項式
    await page.goto(U + '#wb=taylor:sin(x);0;3'); await wait(page, 1800);
    ok(await page.locator('.wb-mode button').count() === 5 && await page.locator('.wb-mode button[data-m="series"]').getAttribute('aria-pressed') === 'true', `${tag}：モードは 5 つ、URL から「級数」で開く`);
    let t = await secText(page, 'テイラー多項式');
    ok(/厳密/.test(t) && /6/.test(t) && !/5040/.test(t), `${tag}：sin x の 3 次のテイラー多項式（厳密）`);
    await page.locator('#wsn').fill('7'); await wait(page, 900);
    t = await secText(page, 'テイラー多項式');
    ok(/5040/.test(t) && (await page.locator('#wsns').inputValue()) === '7', `${tag}：次数を 7 にすると 1/5040 の項が出て、スライダーも 7`);
    ok(/図/.test(await secText(page, 'グラフの重ね描き')) && /判定しません/.test(await secText(page, 'グラフの重ね描き')), `${tag}：重ね描きは「図」で、収束を判定しないと書く`);
    await page.locator('#wsf').fill('abs(x)'); await wait(page, 900);
    ok(/1 次導関数が a で定まりません/.test(await secText(page, 'テイラー多項式')), `${tag}：|x| の 0 は 1 次で止めて理由を出す`);
    await page.locator('#wsf').fill('x*y'); await wait(page, 900);
    ok(/x 以外の文字/.test(await txt(page, '.wb-err')), `${tag}：読めない式は知らせる`);
    // ---- 級数の部分和
    await page.goto(U + '#wb=sum:1/k^2;1;10'); await wait(page, 1500);
    ok(/1968329/.test(await secText(page, '部分和 S')) && /厳密/.test(await secText(page, '部分和 S')), `${tag}：Σ 1/k² の 10 項を有理数で（厳密）`);
    ok(/計算しない/.test(await secText(page, '収束について')), `${tag}：収束は判定しない（計算しない）`);
    await page.locator('.wb-sub button[data-k="taylor"]').click(); await wait(page, 900);
    ok(await page.locator('#wsf').count() === 1, `${tag}：部分和とテイラー多項式を切り替えられる`);
    // ---- 微分方程式
    await page.goto(U + '#wb=ode:x-y@0,2'); await wait(page, 2000);
    ok(await page.locator('.wb-mode button[data-m="ode"]').getAttribute('aria-pressed') === 'true' && await page.locator('.wb-sec').filter({ hasText: '数値解' }).locator('li').count() === 1, `${tag}：URL の初期値で解曲線 1 本`);
    ok(/近似/.test(await secText(page, '数値解')) && /誤差の推定値/.test(await secText(page, '数値解')), `${tag}：数値解は「近似」で誤差の推定値つき`);
    await tapGraph(page, 0.3, 0.3); await wait(page, 1500);
    ok(await page.locator('.wb-sec').filter({ hasText: '数値解' }).locator('li').count() === 2, `${tag}：グラフをタップすると初期値を足す`);
    await page.locator('.wb-clear').click(); await wait(page, 900);
    ok(/タップして初期値/.test(await secText(page, '数値解')), `${tag}：初期値を消せる`);
    // y′ = √(1 − x²) は x > 1 で右辺が定まらない：表示範囲の中で止めて理由を出す（y′ = y² の発散は、表示範囲を出たところで止まるので理由は出ない）
    await page.goto(U + '#wb=ode:sqrt(1-x^2)@0,0'); await wait(page, 2000);
    ok(/右辺の値が定まらない/.test(await secText(page, '数値解')), `${tag}：右辺が定まらない点（x = ±1）で止めて理由を出す`);
    await page.locator('.wb-sub button[data-k="system"]').click(); await wait(page, 1500);
    ok(await page.locator('#wog').count() === 1, `${tag}：連立（相図）に切り替えられる`);
    await page.locator('#wog').fill('-x+t'); await wait(page, 900);
    ok(/t を使えません/.test(await txt(page, '.wb-err')), `${tag}：連立で t を使うと知らせる`);
    // ---- 2 変数
    await page.goto(U + '#wb=multi:x^3-3x+y^2'); await page.locator('#wmx').waitFor(); await wait(page, 300);
    await page.locator('#wmx').fill('2'); await page.locator('#wmy').fill('1'); await wait(page, 1500);
    const sp = await secText(page, '停留点');
    ok(/鞍点/.test(sp) && /極小/.test(sp) && (sp.match(/厳密/g) || []).length >= 3, `${tag}：停留点 (−1, 0) 鞍点・(1, 0) 極小を厳密に`);
    const gr = await secText(page, '勾配');
    ok(/厳密/.test(gr) && /9/.test(gr), `${tag}：(2, 1) の勾配 (9, 2)（厳密）`);
    ok(/f\s*x\s*x?/.test(await secText(page, '偏導関数')) && /厳密/.test(await secText(page, '偏導関数')), `${tag}：偏導関数（厳密）`);
    const before = await page.locator('#wmx').inputValue();
    await tapGraph(page, 0.7, 0.4); await wait(page, 1200);
    ok((await page.locator('#wmx').inputValue()) !== before, `${tag}：グラフをタップすると勾配の点が変わる`);
    ok(await over(page) <= 1 && await page.locator('.katex-error').count() === 0, `${tag}：2 変数の画面がはみ出さず、数式のエラーがない`);
    // ---- どのモードもはみ出さない・エラーなし
    for (const m of ['calc', 'series', 'ode', 'multi', 'lin']) {
      await page.locator(`.wb-mode button[data-m="${m}"]`).click(); await wait(page, 1200);
      ok(await over(page) <= 1 && await page.locator('.katex-error').count() === 0, `${tag}：${m} の画面（はみ出し ${await over(page)}px）`);
    }
    ok(page.errors.length === 0, `${tag}：ページのエラーなし ${page.errors.join(' / ')}`);
    await ctx.close();
  }
  // 古い保存（v0.17 までの形：ser・ode・multi が無い）から開いても、新しいモードが既定値で動く
  { const { ctx, page } = await openPage(browser, { viewport: PHONE });
    await page.goto(U + '#today'); await page.evaluate(() => localStorage.setItem('euclea.wb.v1', JSON.stringify({ mode: 'lin', f: 'x^2', A: '1 2\n3 4', show: { d1: true } })));
    await page.goto(U + '#wb'); await wait(page, 1500);
    ok(await page.locator('.wb-mode button[data-m="lin"]').getAttribute('aria-pressed') === 'true' && (await page.locator('#wbA').inputValue()) === '1 2\n3 4', '古い保存：線形代数の行列を保ったまま開く');
    for (const m of ['series', 'ode', 'multi']) { await page.locator(`.wb-mode button[data-m="${m}"]`).click(); await wait(page, 1500); ok((await txt(page, '.wb-err')) === '' && await page.locator('.wb-sec').count() >= 1, `古い保存：${m} が既定値で動く`); }
    await page.evaluate(() => localStorage.setItem('euclea.wb.v1', JSON.stringify({ mode: 'ode', ode: { kind: 'scalar', f: 'y', initS: 'こわれた値' } })));
    await page.goto(U + '#today'); await page.goto(U + '#wb'); await wait(page, 1800);
    ok(page.errors.length === 0 && await page.locator('.wb-sec').filter({ hasText: '誤差の推定値' }).locator('li').count() === 2, '壊れた初期値の保存でも止まらない（既定値の 2 本に戻す）');
    await ctx.close(); }
} finally { await browser.close(); srv.close(); }

// ---------------------------------------------------------------- dist（CSP）とオフライン
{
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-calc3-dist-'));
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });
  ok(['js/series.js', 'js/ode.js', 'js/multivar.js', 'js/workbench2.js'].every(f => fs.existsSync(path.join(dist, f))), 'dist に新しいモジュールが入る');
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
    await ctx.addInitScript((s) => { if (!localStorage.getItem('euclea.v1')) localStorage.setItem('euclea.v1', s); }, UI_STATE);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); });
    await page.goto(D + '#today'); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await page.reload(); await wait(page, 2000);
    await page.goto(D + '#wb=ode:y;-x@1,0'); await wait(page, 2000);
    ok(await page.locator('.wb-sec').filter({ hasText: '数値解' }).locator('li').count() === 1, 'dist（CSP）：微分方程式');
    await ctx.setOffline(true);
    await page.goto(D + '#wb=taylor:exp(x);0;4').catch(() => {}); await wait(page, 1800);
    ok(/1\s*24|24/.test(await secText(page, 'テイラー多項式')), 'dist・オフライン：テイラー多項式');
    await page.goto(D + '#wb=multi:x^2-y^2').catch(() => {}); await wait(page, 1800);
    ok(/鞍点/.test(await secText(page, '停留点')), 'dist・オフライン：2 変数');
    ok(errs.length === 0, `dist（CSP）：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`e2e_calc3: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
