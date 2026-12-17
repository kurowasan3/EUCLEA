// 配信用の dist/ を、_headers のセキュリティヘッダー（CSP など）つきで配信して、アプリが動くかを確かめる（Playwright・Chromium）
//   node tests/e2e_dist.mjs
// CSP を厳しくしすぎてアプリが動かなくなる事故（グラフ・採点・KaTeX・同期の通信）を、公開前に見つけるため。
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'lemma-dist-'));
execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });

// _headers（Cloudflare Pages の書式）を読んで、パスに合うヘッダーを付ける
const rules = [];
let cur = null;
for (const line of fs.readFileSync(path.join(dist, '_headers'), 'utf8').split('\n')) {
  if (!line.trim()) continue;
  if (!/^\s/.test(line)) { cur = { pat: line.trim(), h: {} }; rules.push(cur); continue; }
  const i = line.indexOf(':'); cur.h[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const match = (pat, p) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(p);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const hits = [];   // サーバーに来た要求（Service Worker がキャッシュから返した分は来ない）
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  hits.push(p);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f) || p.startsWith('/_headers')) { res.writeHead(404); return res.end(); }
  const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
  for (const r of rules) if (match(r.pat, p)) Object.assign(h, r.h);
  res.writeHead(200, h);
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const U = `http://localhost:${server.address().port}/`;

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' || /Content Security Policy/.test(m.text())) errs.push(m.text()); });
  const resp = await page.goto(U + '#today');
  ok(/script-src 'self'/.test(resp.headers()['content-security-policy'] || ''), 'CSP ヘッダーが付いている');
  await page.waitForTimeout(1500);
  ok(await page.locator('#random').count() === 1, 'ホームが出る');
  // 入力式の採点（parser.js の compile）。本文は dist の塊（data/b/）から，その問題の分だけ読む
  const got = [];
  page.on('response', r => { const u = new URL(r.url()); if (u.pathname.includes('/data/b/') || u.pathname.includes('/data/f-')) got.push([u.pathname.split('/data/')[1], r.status()]); });
  await page.evaluate("__lemma.open(['AN-04-001'])"); await page.waitForTimeout(1000);
  ok(got.length === 1 && got[0][0] === 'b/AN-04-0.json' && got[0][1] === 200, `dist の本文の塊を1つだけ読む（${got.map(x => x.join(':'))}）`);
  await page.locator('#conf button').nth(1).click();
  const inp = page.locator('#inputs input');
  await inp.nth(0).fill('0'); await inp.nth(1).fill('0'); await inp.nth(2).fill('3'); await inp.nth(3).fill('2sqrt(2)');
  await page.click('#judge'); await page.waitForTimeout(600);
  ok(await page.locator('.katex').count() > 0, 'KaTeX で数式が出る');
  ok(await page.locator('#inputs .is-ok, .banner.ok, .ok').count() > 0, '採点できる');
  // グラフ（式を関数にする）
  await page.goto(U + '#graph'); await page.waitForTimeout(1200);
  ok(await page.locator('canvas').count() > 0, 'グラフが描ける');
  // 数学ワークベンチ：微分積分（区間演算を含む）と、線形代数を別のスレッド（Web Worker）で計算できる（CSP の worker-src）
  await page.goto(U + '#wb=calc:sin(x)/sin(x)'); await page.waitForTimeout(1500);
  ok((await page.locator('.wb-out').innerText()).includes('分母が 0'), 'dist：ワークベンチ（微分積分）が動く');
  await page.goto(U + '#wb=lin:0 2 1 0;1 0 0 1;0 0 0 2;0 0 1 0'); await page.waitForTimeout(2500);
  ok((await page.locator('.wb-out').innerText()).includes('幾何的重複度 1（代数的重複度 2）'), 'dist：ワークベンチ（線形代数）を別のスレッドで計算できる');
  // 配信してはいけないもの
  for (const p of ['content/meta.json', 'tools/build_app_data.py', 'tests/run.mjs', 'README.md', 'supabase/schema.sql']) {
    const r = await page.request.get(U + p);
    ok(r.status() === 404, `${p} は配信されない`);
  }
  ok((await (await page.request.get(U + 'robots.txt')).text()).includes('Disallow: /'), 'robots.txt で収集を断る');
  ok(errs.length === 0, `CSP 違反・エラーなし ${errs.join(' / ')}`);
  // Service Worker（CSP つき）：開いた問題はオフラインでも開ける。サーバーへの本文の要求は2回目から0
  {
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
    const p2 = await c2.newPage();
    const e2 = []; p2.on('pageerror', e => e2.push(String(e))); p2.on('console', m => { if (/Content Security Policy/.test(m.text())) e2.push(m.text()); });
    await p2.goto(U + '#today'); await p2.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await p2.reload(); await p2.waitForTimeout(1200);
    hits.length = 0;
    await p2.evaluate("__lemma.open(['AN-04-001','AL-02-005'])"); await p2.waitForTimeout(1200);
    const first = hits.filter(h => h.includes('/data/b/')).length;
    await p2.goto(U + '#today'); await p2.reload(); await p2.waitForTimeout(1200);
    hits.length = 0;
    await p2.evaluate("__lemma.open(['AN-04-001','AL-02-005'])"); await p2.waitForTimeout(1200);
    ok(first === 2 && hits.filter(h => h.includes('/data/b/')).length === 0, `2回目はサーバーに本文を取りに行かない（1回目 ${first}件 → 2回目 ${hits.filter(h => h.includes('/data/b/')).length}件）`);
    await c2.setOffline(true);
    await p2.reload().catch(() => {}); await p2.waitForTimeout(1500);
    await p2.evaluate("__lemma.open(['AN-04-001'])"); await p2.waitForTimeout(1200);
    ok(await p2.locator('#inputs input').count() > 0, 'dist：オフラインでも開いた問題が開ける');
    ok(e2.length === 0, `Service Worker でも CSP 違反・エラーなし ${e2.join(' / ')}`);
    await c2.close();
  }
} finally {
  await browser.close();
  server.close();
  fs.rmSync(dist, { recursive: true, force: true });
}
console.log(`dist: ${pass} 件 OK${fail ? `、${fail} 件失敗` : ''}`);
process.exitCode = fail ? 1 : 0;
