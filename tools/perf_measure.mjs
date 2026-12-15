// 実測：起動・検索・一覧・問題の表示・単元別・メモリ（Playwright・Chromium、スマートフォンの幅、CPU を 4 倍遅くして端末を近似）
//   node tools/perf_measure.mjs [アプリのフォルダ（省略時はこのリポジトリ）] [回数（既定 3）]
//   各項目は中央値（ミリ秒）。通信は手元のサーバなので、回線の遅さは入らない（ファイルの大きさは別に出す）。
import fs from 'node:fs';
import path from 'node:path';
import { chromium, startServer, UI_STATE } from '../tests/ui_screens.mjs';

const dir = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '..'));
const RUNS = +(process.argv[3] || 3);
const srv = await startServer(dir); const U = srv.url;
const browser = await chromium.launch();
const med = (a) => { const s = a.filter(x => x != null).sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor(s.length / 2)]) : null; };
const R = {};
const put = (k, v) => { (R[k] = R[k] || []).push(v); };
const until = async (page, fn, arg, ms = 30000) => { const t0 = Date.now(); await page.waitForFunction(fn, arg, { timeout: ms, polling: 16 }); return Date.now() - t0; };

for (let i = 0; i < RUNS; i++) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('euclea.v1', s); } }, UI_STATE);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  // 起動：ホームの「今日」が描かれるまで
  let t0 = Date.now();
  await page.goto(U + '#today');
  await page.waitForSelector('#todaygo, #firstgo', { timeout: 60000 });
  put('起動（ホームが出るまで）', Date.now() - t0);
  const heap = async () => { const m = await cdp.send('Performance.getMetrics'); return Math.round(m.metrics.find(x => x.name === 'JSHeapUsedSize').value / 1e5) / 10; };
  put('起動後の JS ヒープ（MB）', await heap());
  // 検索（索引の初回読み込みを含む）と結果の描画
  t0 = Date.now();
  await page.goto(U + '#search=' + encodeURIComponent('留数'));
  await page.waitForSelector('.results .res-row', { timeout: 60000 });
  put('検索「留数」初回（索引の読み込みを含む）', Date.now() - t0);
  t0 = Date.now();
  await page.goto(U + '#search=' + encodeURIComponent('固有値 対角化'));
  await page.waitForSelector('.results .res-row', { timeout: 60000 });
  put('検索 2回目（索引は読み込み済み）', Date.now() - t0);
  // 問題を開いて数式を描くまで
  t0 = Date.now();
  await page.evaluate(() => __lemma.open(['AN-04-001']));
  await page.waitForSelector('.katex', { timeout: 60000 });
  put('問題を開いて数式が出るまで', Date.now() - t0);
  put('問題の画面の数式の数', await page.locator('.katex').count());
  await page.click('#quit').catch(() => {});
  // 単元別（このページが無い版では測らない）
  if (fs.existsSync(path.join(dir, 'js/units.js'))) {
    t0 = Date.now();
    await page.goto(U + '#units=AN-04');
    await page.waitForSelector('.urow', { timeout: 60000 });
    put('単元別（AN-04、units.json の読み込みを含む）', Date.now() - t0);
  }
  // スクロール：結果 90件を描いてから、下まで動かす間の長いタスク
  await page.goto(U + '#search=' + encodeURIComponent('群'));
  await page.waitForSelector('.results .res-row', { timeout: 60000 });
  if (await page.locator('#smore').count()) { await page.click('#smore'); await page.waitForTimeout(500); }
  const lt = await page.evaluate(async () => {
    const long = []; const obs = new PerformanceObserver(l => long.push(...l.getEntries().map(e => e.duration))); obs.observe({ type: 'longtask', buffered: false });
    for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }
    obs.disconnect(); return { n: long.length, max: long.length ? Math.max(...long) : 0 };
  });
  put('スクロール中の長いタスク（件）', lt.n); put('スクロール中の最長タスク（ms）', lt.max);
  put('最後の JS ヒープ（MB）', await heap());
  await ctx.close();
}
const size = (f) => fs.existsSync(path.join(dir, f)) ? Math.round(fs.statSync(path.join(dir, f)).size / 1024) : null;
const out = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, med(v)]));
out['data/index.json（KB）'] = size('data/index.json'); out['data/search.json（KB）'] = size('data/search.json'); out['data/units.json（KB）'] = size('data/units.json');
out['js/app.js（KB）'] = size('js/app.js');
console.log(JSON.stringify(out, null, 1));
await browser.close(); srv.close();
