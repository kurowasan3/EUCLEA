// 画面の測定（計画 v3 §7.1・§7.5）
//   node tests/e2e_ui.mjs                 主な5画面（今日・演習・解説・検索・定着度）× ライト・ダーク、390×844
//   node tests/e2e_ui.mjs --all           ほかの画面も測る（数は出すが、合否には使わない）
//   node tests/e2e_ui.mjs --json OUT.json 結果を書き出す（PR の前後の比較用）
//   node tests/e2e_ui.mjs --dir DIR       別のフォルダ（前の版など）を測る
// 合否：本文のコントラスト不足 0（押せない状態は 3:1）・フォーカスリングが見える・切り替えに aria-pressed・ページのエラー 0
// 自動で0件でも、アクセシビリティが完了したとは扱わない（読み上げ・拡大・色覚・実機は別に確かめる）。
import fs from 'fs';
import path from 'path';
import { chromium, startServer, openPage, SCREENS, root, selfMode } from './ui_screens.mjs';
import { EXCEPTIONS, pass1, pass2, tapTargets, inputBorders } from './ui_measure.mjs';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const all = process.argv.includes('--all');
const dir = arg('--dir') ? path.resolve(arg('--dir')) : root;
const srv = await startServer(dir);
const U = srv.url;
const browser = await chromium.launch();
let fail = 0;
const bad = (msg) => { fail++; console.log('FAIL', msg); };
const report = { screens: {}, focus: {}, pressed: {} };
const SAMPLE = 20;

try {
  for (const scheme of ['light', 'dark']) {
    for (const sc of SCREENS.filter(s => all || s.main)) {
      const { ctx, page } = await openPage(browser, { scheme });
      await sc.go(page, U);
      const items = await page.evaluate(pass1, { exceptions: EXCEPTIONS.map(x => x.sel) });
      const texts = items.filter(x => x.kind === 'text');
      const step = Math.max(1, Math.floor(texts.length / SAMPLE));
      // KaTeX の記号は字形の箱が隣と重なり、隣の字を背景と取り違えるので画素では測らない（計算だけ）
      const pick = texts.filter((x, i) => !x.inKatex && (x.flag || i % step === 0));
      const px = await pass2(page, pick);
      const rows = texts.map(x => {
        const p = px[x.key];
        return { ...x, pixel: p ?? null, final: x.flag ? (p ?? x.ratio) : (p != null ? Math.min(p, x.ratio) : x.ratio) };
      });
      // 計算と画素の差が大きいもの（測り方の誤りを調べる）。計算で決めた要素だけ
      const diff = rows.filter(x => !x.flag && x.pixel != null && Math.abs(x.pixel - x.ratio) >= 0.3);
      const failRows = rows.filter(x => x.final < x.need);
      const tap = await page.evaluate(tapTargets);
      const borders = (await page.evaluate(inputBorders)).filter(b => b.ratio < 3);
      const r = {
        texts: rows.length, flagged: rows.filter(x => x.flag).length, pixelMeasured: Object.keys(px).length,
        flaggedNoPixel: rows.filter(x => x.flag && x.pixel == null).length,
        exceptions: items.filter(x => x.kind === 'exception').length,
        fail: failRows.length, failDisabled: failRows.filter(x => x.disabled).length,
        failExamples: failRows.slice(0, 12).map(x => `${x.text}｜${x.tag}｜${x.final}（必要 ${x.need}${x.flag ? '・' + x.flag : ''}）`),
        diff: diff.slice(0, 8).map(x => `${x.text}｜計算 ${x.ratio}・画素 ${x.pixel}`),
        tapUnder44: tap.length, inputBorderUnder3: borders.length,
        errors: page.errors.slice(0, 3),
      };
      report.screens[`${scheme}/${sc.id}`] = r;
      console.log(`${scheme.padEnd(5)} ${sc.name.padEnd(8, '　')} 文字 ${String(r.texts).padStart(4)}・画素 ${String(r.pixelMeasured).padStart(3)}・例外 ${r.exceptions}・画素で測れず計算のみ ${r.flaggedNoPixel}｜不足 ${r.fail}（押せない ${r.failDisabled}）｜差0.3以上 ${diff.length}｜44px未満 ${r.tapUnder44}｜入力欄の枠3:1未満 ${r.inputBorderUnder3}`);
      for (const e of r.failExamples) console.log('    ', e);
      for (const e of r.diff) console.log('     差', e);
      if (sc.main && r.fail) bad(`${scheme}/${sc.id}：コントラスト不足 ${r.fail}`);
      if (page.errors.length) bad(`${scheme}/${sc.id}：ページのエラー ${page.errors[0]}`);
      await ctx.close();
    }
  }

  // 演習中の ×（中断）：ページをどこまで送っても、上部の帯に隠れず押せる（iPhone のホーム画面アプリと同じ上の余白 59px でも）
  for (const inset of [0, 59]) for (const id of ['problem', 'solution']) {
    const { ctx, page } = await openPage(browser);
    const cdp = await ctx.newCDPSession(page);
    if (inset) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, bottom: 34 } });
    await SCREENS.find(s => s.id === id).go(page, U);
    for (const y of [0, 60, 400, 99999]) {
      const r = await page.evaluate(async (y) => {
        scrollTo(0, y); await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)));
        const q = document.querySelector('#quit'), b = q.getBoundingClientRect(), bar = getComputedStyle(document.body, '::before');
        const cover = bar.display === 'none' ? 0 : bar.boxSizing === 'border-box' ? parseFloat(bar.height) : parseFloat(bar.height) + parseFloat(bar.paddingTop);
        const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { top: b.top, cover, y: scrollY, hit: !!at && q.contains(at) };
      }, y);
      if (!r.hit || r.top < r.cover || r.top < inset) bad(`${id}（上の余白 ${inset}・送り ${Math.round(r.y)}）：× が隠れる（× の上端 ${r.top}・帯の下端 ${r.cover}）`);
    }
    await page.evaluate(() => scrollTo(0, 99999));
    const p = await page.evaluate(() => { const b = document.querySelector('#quit').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
    page.on('dialog', d => d.accept());
    if (p[1] > 0) { await page.mouse.click(...p); await page.waitForTimeout(400); }
    if (await page.locator('#quit').count()) bad(`${id}（上の余白 ${inset}）：下まで送ったあとの × で演習を終えられない`);
    if (await page.evaluate(() => document.body.classList.contains('in-player'))) bad(`${id}：演習を終えても in-player が残る`);
    await ctx.close();
  }

  // フォーカスリング：Tab で順にたどり、フォーカスした物に見える印（outline 2px 以上、または box-shadow）があるか
  for (const sc of SCREENS.filter(s => ['home', 'problem', 'search', 'solution'].includes(s.id))) {
    const { ctx, page } = await openPage(browser);
    await sc.go(page, U);
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); scrollTo(0, 0); });
    const seen = new Map();
    for (let i = 0; i < 150; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const a = document.activeElement; if (!a || a === document.body) return null;
        const s = getComputedStyle(a);
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || (s.boxShadow !== 'none' && /\b[2-9]px|\b\d{2}px/.test(s.boxShadow) && a.matches(':focus-visible'));
        if (!a.dataset.uiF) a.dataset.uiF = String(document.querySelectorAll('[data-ui-f]').length);
        return { k: a.dataset.uiF + '|' + a.tagName + '#' + a.id + '.' + (typeof a.className === 'string' ? a.className : '') + '|' + (a.innerText || a.getAttribute('aria-label') || a.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 12), ring, fv: a.matches(':focus-visible') };
      });
      if (!f) continue;
      if (seen.has(f.k)) break;
      seen.set(f.k, f);
    }
    const none = [...seen.values()].filter(x => !x.ring);
    report.focus[sc.id] = { reached: seen.size, noRing: none.map(x => x.k) };
    console.log(`フォーカス ${sc.name}：${seen.size}個にたどり着き、印なし ${none.length}`);
    for (const x of none.slice(0, 6)) console.log('    ', x.k);
    if (none.length) bad(`${sc.id}：フォーカスの印が無い ${none.length}`);
    if (seen.size < 3) bad(`${sc.id}：Tab でほとんど移れない（${seen.size}）`);
    await ctx.close();
  }

  // ホームの配置（計画 v3 §3.8）：最初の画面（390×844）に「今日の演習」「前回の続き」「復習待ち」「問題を探す」が入り、
  // ルートの吹き出しがそれらと下のタブバーに重ならない。高さも記録する
  // 初めての人（記録なし）は「まず8問」と「問題を探す」を見る
  for (let [scheme, first] of [['light', false], ['dark', false], ['light', true]]) {
    const { ctx, page } = await openPage(browser, { scheme, seeded: !first });
    await page.goto(U + '#today'); await page.waitForTimeout(1000);
    if (!first) {
      await page.evaluate(() => __lemma.open(['AN-02-007'])); await page.waitForTimeout(900);
      await page.click('#quit'); await page.waitForTimeout(300);
    }
    await page.reload(); await page.waitForSelector('#todaygo'); await page.waitForTimeout(1500);   // 再読み込み後の最初の画面（あいさつの吹き出しが出る）
    const r = await page.evaluate((first) => {
      const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { sel, top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
      const main = (first ? ['#firstgo', '#sq'] : ['#todaygo', '#lvopen', '#resume', '#review', '#sq']).map(box);
      const bub = document.querySelector('#bird.talk .bubble') ? box('#bird .bubble') : null;
      const tab = box('.tabbar');
      const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return { main, bub, tab, overlap: bub ? main.filter(m => hit(m, bub)).map(m => m.sel).concat(hit(bub, tab) ? ['.tabbar'] : []) : [], inFold: main.every(m => m && m.bottom <= innerHeight - (tab ? tab.bottom - tab.top : 0)), height: document.documentElement.scrollHeight };
    }, first);
    if (first) scheme += '・初回';
    report.home = report.home || {}; report.home[scheme] = r;
    console.log(`ホーム ${scheme}：最初の画面に主な操作 ${r.inFold ? 'すべて入る' : '入らない'}・吹き出し ${r.bub ? '出ている' : '出ていない'}・重なり ${r.overlap.length ? r.overlap.join(' ') : 'なし'}・高さ ${r.height}px`);
    if (!r.inFold) bad(`ホーム ${scheme}：最初の画面に主な操作が入らない ${JSON.stringify(r.main.map(m => m && [m.sel, Math.round(m.bottom)]))}`);
    if (!r.bub) bad(`ホーム ${scheme}：あいさつの吹き出しが出ていない（重なりを測れない）`);
    if (r.overlap.length) bad(`ホーム ${scheme}：吹き出しが主な操作に重なる ${r.overlap}`);
    await ctx.close();
  }

  // 切り替えのボタンに aria-pressed（難易度・自信・自己採点・想起・テーマ）
  {
    const { ctx, page } = await openPage(browser);
    const check = async (name, sel) => {
      const n = await page.locator(sel).count();
      const withAttr = await page.locator(sel + '[aria-pressed]').count();
      const on = await page.locator(sel + '.on').count(), onPressed = await page.locator(sel + '.on[aria-pressed="true"]').count();
      report.pressed[name] = { n, withAttr, on, onPressed };
      console.log(`aria-pressed ${name}：${withAttr}/${n}（選んだ物 ${onPressed}/${on}）`);
      if (!n || withAttr !== n || on !== onPressed) bad(`${name} の aria-pressed`);
    };
    await page.goto(U + '#today'); await page.waitForTimeout(1300);
    await page.click('#lvopen'); await page.waitForTimeout(300);
    await check('難易度', '#lv button');
    await page.click('#lvdone');
    await selfMode(page, U);
    await page.evaluate(() => __lemma.open(['AN-02-007'])); await page.waitForTimeout(1200);
    await page.locator('#conf button').nth(1).click(); await page.waitForTimeout(150);
    await check('自信', '#conf button');
    await page.click('#reveal'); await page.waitForTimeout(900);
    await check('自己採点', '#self button');
    await page.locator('#self button').nth(2).click(); await page.waitForTimeout(400);
    if (await page.locator('#recall [data-r]').count()) { await page.locator('#recall [data-r]').nth(1).click(); await page.waitForTimeout(150); await check('想起', '#recall [data-r]'); }
    await page.goto(U + '#settings'); await page.waitForTimeout(900);
    await check('テーマ', '.segment.theme button');
    await ctx.close();
  }
} finally {
  await browser.close(); srv.close();
}
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(report, null, 1));
console.log(fail ? `\n${fail} 件の不合格` : '\n合格（自動で測れる範囲。読み上げ・拡大・色覚・実機は別に確かめる）');
process.exitCode = fail ? 1 : 0;
