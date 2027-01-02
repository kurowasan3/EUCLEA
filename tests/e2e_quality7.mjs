// 品質の検証（Phase 7）：学ぶ・ワークベンチの新しい画面の表示・操作・数式・性能・データ量・オフライン
//   node tests/e2e_quality7.mjs
//   docs/design/LEARNING_SYSTEM_DESIGN.md §14・§24。自動の測定で 0 件でも、アクセシビリティ・数学的な正しさが完了したとは扱わない。
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, root, UI_STATE, PHONE, PC } from './ui_screens.mjs';
import { EXCEPTIONS, pass1, pass2 } from './ui_measure.mjs';
import { indexKB } from '../js/kb.js';

const J = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const LD = J('data/learn.json'), K = indexKB(J('data/kb.json'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('    FAIL ' + m); } };
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// 測る画面（学ぶ・ワークベンチで Phase 2〜6 に足したもの）
const NEW = [
  ['学ぶの入口', '#learn'], ['分野（線形代数）', '#learn=AL-08'], ['講義', '#lecture=l.la.eigen-diagonalization'], ['カードの一覧', '#cards=AL-08'],
  ['カード（定理）', '#card=t.la.distinct-diagonalizable'], ['カード（比較）', '#card=m.la.diagonalizable-cases'],
  ['並べ替え', '#proof=pf.an.lhopital.order'], ['根拠の選択', '#proof=pf.an.mvt.justify'], ['仮定の必要性', '#proof=pf.an.rolle.hypothesis'],
  ['空欄補充', '#proof=pf.la.cauchy-schwarz.blank'], ['自力で記述', '#proof=pf.an.mvt.write'],
  ['級数', '#wb=taylor:sin(x);0;5'], ['微分方程式', '#wb=ode:x-y@0,2'], ['2 変数', '#wb=multi:x^3-3x+y^2'],
];
// 44px 以上にすると決めた、新しい画面の操作（文中のリンク・ラジオボタン〔ラベルが 44px〕・戻るのリンクは、今までの基準どおり数えるだけ）
const MUST44 = '.rc-mark, .pf-item-b .btn, .rc-grades .btn, [data-check-go], [data-grade], [data-hint], [data-reveal], [data-done], .lx-pchips .chip, .wb-mode button, .wb-sub button, .lx-toc .rx-toc-i';

const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- 1. コントラスト・押せる大きさ（ライト・ダーク）
  for (const scheme of ['light', 'dark']) {
    for (const [name, h] of NEW) {
      const { ctx, page } = await openPage(browser, { scheme });
      await page.goto(U + h); await wait(page, 1600);
      const items = await page.evaluate(pass1, { exceptions: EXCEPTIONS.map(x => x.sel) });
      const texts = items.filter(x => x.kind === 'text');
      const step = Math.max(1, Math.floor(texts.length / 20));
      const px = await pass2(page, texts.filter((x, i) => !x.inKatex && (x.flag || i % step === 0)));
      const fails = texts.map(x => { const p = px[x.key]; return { ...x, final: x.flag ? (p ?? x.ratio) : (p != null ? Math.min(p, x.ratio) : x.ratio) }; }).filter(x => x.final < x.need);
      ok(fails.length === 0, `${scheme}・${name}：文字のコントラスト不足 0（${fails.slice(0, 3).map(f => `${f.text.slice(0, 10)} ${f.final}`).join('・')}）`);
      const small = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => `${e.className}:${Math.round(e.getBoundingClientRect().height)}`), MUST44);
      ok(small.length === 0, `${scheme}・${name}：新しい操作はすべて 44px 以上 ${small.slice(0, 3).join(' / ')}`);
      ok(page.errors.length === 0, `${scheme}・${name}：ページのエラーなし ${page.errors[0] || ''}`);
      await ctx.close();
    }
  }

  // ---------------------------------------------------------------- 2. キーボード：フォーカスの印・切り替えの aria-pressed
  for (const [name, h] of [['講義', '#lecture=l.la.eigen-diagonalization'], ['並べ替え', '#proof=pf.an.mvt.order'], ['自力で記述', '#proof=pf.an.mvt.write'], ['カード', '#card=c.la.eigenvalue'], ['微分方程式', '#wb=ode:x-y@0,2']]) {
    const { ctx, page } = await openPage(browser);
    await page.goto(U + h); await wait(page, 1500);
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); scrollTo(0, 0); });
    const seen = new Map();
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const a = document.activeElement; if (!a || a === document.body) return null;
        const s = getComputedStyle(a);
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || (s.boxShadow !== 'none' && /\b[2-9]px|\b\d{2}px/.test(s.boxShadow) && a.matches(':focus-visible'));
        if (!a.dataset.q7) a.dataset.q7 = String(document.querySelectorAll('[data-q7]').length);
        return { k: a.dataset.q7 + '|' + a.tagName + '.' + (typeof a.className === 'string' ? a.className : ''), ring };
      });
      if (!f) continue;
      if (seen.has(f.k)) break;
      seen.set(f.k, f);
    }
    const none = [...seen.values()].filter(x => !x.ring);
    ok(seen.size >= 3 && none.length === 0, `${name}：Tab で ${seen.size} 個に移れ、すべてにフォーカスの印（印なし ${none.slice(0, 3).map(x => x.k).join(' / ')}）`);
    const toggles = await page.evaluate(() => [...document.querySelectorAll('.rc-mark, [data-done], .wb-mode button, .wb-sub button')].filter(b => !b.hasAttribute('aria-pressed')).map(b => b.className));
    ok(toggles.length === 0, `${name}：切り替えのボタンに aria-pressed ${toggles.join(' ')}`);
    await ctx.close();
  }
  // 並べ替えはキーボードだけで完了できる（上へ・下へのボタンに Enter）
  { const { ctx, page } = await openPage(browser);
    const p = LD.proofs['pf.an.mvt.order'], want = K.resolve(p.theorem).proof.steps.map(s => s.id);
    await page.goto(U + '#proof=' + p.id); await wait(page, 1200);
    for (const [i, sid] of want.entries()) for (let k = 0; k < want.length; k++) {
      const cur = await page.locator('.pf-order li').evaluateAll(ls => ls.map(l => l.dataset.step));
      if (cur.indexOf(sid) <= i) break;
      await page.locator(`.pf-order li[data-step="${sid}"] [data-move="-1"]`).focus(); await page.keyboard.press('Enter');
    }
    await page.locator('[data-grade]').focus(); await page.keyboard.press('Enter'); await wait(page, 300);
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()), 'キーボードだけで並べ替えを完了できる');
    await ctx.close(); }

  // ---------------------------------------------------------------- 3. すべての講義・カード・練習・分野のページ（スマートフォンの幅）
  { const { ctx, page } = await openPage(browser);
    const cardIds = [...K.all.map(r => r.id), ...K.comparisons.keys(), ...[...K.items.values()].filter(x => !x.inline).map(x => x.id)];
    const inlineIds = [...K.items.values()].filter(x => x.inline).map(x => x.id);
    const fields = [...new Set([...Object.values(LD.proofs).map(p => p.field), ...Object.keys(LD.index.fields)])];
    const pages = [...Object.keys(LD.lectures).map(id => '#lecture=' + id), ...Object.keys(LD.proofs).map(id => '#proof=' + id), ...cardIds.map(id => '#card=' + id), ...inlineIds.map(id => '#card=' + id), ...fields.flatMap(f => ['#learn=' + f, '#cards=' + f])];
    const badPages = [];
    await page.goto(U + '#learn'); await wait(page, 1500);
    for (const h of pages) {
      await page.evaluate((x) => { location.hash = x; }, h);
      await page.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(120);
      const r = await page.evaluate(() => ({ h1: !!document.querySelector('#view h1'), kerr: document.querySelectorAll('.katex-error').length, ov: document.documentElement.scrollWidth - document.documentElement.clientWidth, nf: /見つかりません/.test(document.querySelector('#view').innerText) }));
      if (!r.h1 || r.kerr || r.ov > 1 || r.nf) badPages.push(`${h}（h1 ${r.h1}・数式エラー ${r.kerr}・はみ出し ${r.ov}${r.nf ? '・見つからない' : ''}）`);
    }
    ok(badPages.length === 0 && page.errors.length === 0, `全 ${pages.length} ページ（講義 ${Object.keys(LD.lectures).length}・練習 ${Object.keys(LD.proofs).length}・カード ${cardIds.length + inlineIds.length}・分野 ${fields.length * 2}）：見出し・数式のエラー 0・はみ出し 0 ${badPages.slice(0, 4).join(' / ')} ${page.errors[0] || ''}`);
    await ctx.close(); }

  // ---------------------------------------------------------------- 4. 読み込み：学ぶのデータは使うときだけ。描画の時間
  { const { ctx, page } = await openPage(browser);
    const req = []; page.on('request', r => req.push(new URL(r.url()).pathname));
    await page.goto(U + '#today'); await wait(page, 700);
    const early = req.filter(p => /data\//.test(p)).map(p => p.split('/').pop());
    await wait(page, 1800);
    // kb.json は、オフラインでも出せるように描画の後（1.5 秒後）に先に取っておく設計（app.js）。最初の描画の前には読まない
    ok(!early.includes('kb.json') && !early.includes('learn.json'), `今日の画面の最初の描画までに知識体系・学ぶのデータを読まない（${early.join('・')}）`);
    ok(!req.some(p => /data\/learn\.json$/.test(p)), '今日の画面では learn.json を読まない（学ぶを開いたときだけ）');
    await page.evaluate(() => { location.hash = '#learn'; }); await wait(page, 1500);
    ok(req.some(p => /data\/learn\.json$/.test(p)), '学ぶを開いたときに learn.json を読む');
    // 講義・長い練習の描画の時間（ハッシュを変えてから、数式まで描き終わるまで）。CI の遅い環境も見込んだ上限
    const timeTo = async (hash, sel, min) => {
      await page.evaluate(() => { location.hash = '#learn'; }); await wait(page, 600);
      return page.evaluate(async ({ hash, sel, min }) => {
        const t0 = performance.now(); location.hash = hash;
        for (let i = 0; i < 400; i++) { if (document.querySelectorAll(sel).length >= min) return performance.now() - t0; await new Promise(r => setTimeout(r, 10)); }
        return Infinity;
      }, { hash, sel, min });
    };
    const tl = await timeTo('#lecture=l.la.eigen-diagonalization', '.lx-page .katex', 40);
    const tp = await timeTo('#proof=pf.an.lhopital.order', '.pf-page .katex', 40);
    const tc = await timeTo('#card=t.an.lhopital', '.lx-card-page .katex', 5);
    console.log(`    描画の時間：講義 ${Math.round(tl)}ms・並べ替え（ロピタル） ${Math.round(tp)}ms・カード ${Math.round(tc)}ms`);
    ok(tl < 3000 && tp < 3000 && tc < 3000, `描画は 3 秒以内（講義 ${Math.round(tl)}ms・練習 ${Math.round(tp)}ms・カード ${Math.round(tc)}ms）`);
    const tw = await page.evaluate(async () => { const t0 = performance.now(); location.hash = '#wb=multi:x^3-3x+y^2'; for (let i = 0; i < 500; i++) { const s = [...document.querySelectorAll('.wb-sec')].find(e => /停留点/.test(e.textContent)); if (s) return performance.now() - t0; await new Promise(r => setTimeout(r, 10)); } return Infinity; });
    const to = await page.evaluate(async () => { location.hash = '#learn'; await new Promise(r => setTimeout(r, 400)); const t0 = performance.now(); location.hash = '#wb=ode:y;-x-y/5@2,0;0,3;-2,1;1,-2'; for (let i = 0; i < 500; i++) { if ((document.querySelectorAll('.wb-sec li') || []).length >= 4) return performance.now() - t0; await new Promise(r => setTimeout(r, 10)); } return Infinity; });
    console.log(`    計算と描画：2 変数 ${Math.round(tw)}ms・微分方程式（解曲線 4 本）${Math.round(to)}ms`);
    ok(tw < 3000 && to < 3000, `ワークベンチの計算と描画は 3 秒以内（2 変数 ${Math.round(tw)}ms・微分方程式 ${Math.round(to)}ms）`);
    await ctx.close(); }

  // ---------------------------------------------------------------- 5. データ量
  { const size = (p) => fs.statSync(path.join(root, p)).size;
    const idx = J('data/index.json');
    ok(!('lectures' in idx) && !('proofs' in idx) && !JSON.stringify(idx.fields).includes('lecture'), '最初に読む data/index.json に講義・練習の中身を入れていない');
    ok(size('data/learn.json') < 400 * 1024 && size('data/kb.json') < 800 * 1024, `学ぶのデータの大きさ（learn.json ${Math.round(size('data/learn.json') / 1024)}KB < 400KB・kb.json ${Math.round(size('data/kb.json') / 1024)}KB < 800KB）`); }
} finally { await browser.close(); srv.close(); }

// ---------------------------------------------------------------- 6. dist（CSP）・オフラインで、新しい画面と記録
{
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'euclea-q7-dist-'));
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'tools/build_dist.py'), dist], { stdio: 'pipe' });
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
    const ctx = await b2.newContext({ viewport: PHONE, serviceWorkers: 'allow' });
    await ctx.addInitScript((s) => { if (!localStorage.getItem('euclea.v2')) localStorage.setItem('euclea.v2', s); }, UI_STATE);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); });
    await page.goto(D + '#today'); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    await page.reload(); await wait(page, 2000);
    await page.goto(D + '#learn=AN-01'); await wait(page, 1500);   // 学ぶのデータを一度読む（キャッシュ）
    await ctx.setOffline(true);
    await page.goto(D + '#proof=pf.la.cauchy-schwarz.blank').catch(() => {}); await wait(page, 1800);
    await page.locator('[data-blank="0"]').fill('-p/q'); await page.locator('[data-blank="1"]').fill('(p+q)^2'); await page.locator('[data-grade]').click(); await wait(page, 400);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v2')));
    ok(/^正しい/.test((await page.locator('.pf-result').innerText()).trim()) && st.schema === 5 && st.proofs.some(x => x.pf === 'pf.la.cauchy-schwarz.blank' && x.score === 1), 'dist・オフライン：空欄補充の採点と、練習の記録の保存');
    await page.goto(D + '#proof=pf.an.mvt.write').catch(() => {}); await wait(page, 1500);
    await page.locator('[data-reveal]').click(); await wait(page, 300);
    ok(await page.locator('.pf-points input').count() > 0 && await page.locator('.pf-page .katex-error').count() === 0, 'dist・オフライン：自力で記述の要点');
    await page.goto(D + '#card=c.la.eigenvalue').catch(() => {}); await wait(page, 1200);
    await page.locator('[data-kgrade="4"]').click(); await wait(page, 300);
    ok((await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v2')).kcards['c.la.eigenvalue'].g)) === 4, 'dist・オフライン：学習カードの想起の確認を保存');
    await page.goto(D + '#wb=taylor:exp(x);0;4').catch(() => {}); await wait(page, 1500);
    ok(/24/.test(await page.locator('.wb-out').innerText()), 'dist・オフライン：ワークベンチ（級数）');
    ok(errs.length === 0, `dist（CSP）・オフライン：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`e2e_quality7: ${n - bad} / ${n} 件 OK`);
process.exit(bad ? 1 : 0);
