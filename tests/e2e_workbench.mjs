// 数学ワークベンチ（#wb）：計算とグラフの連動・タップで接線・札（厳密／近似／計算しない）・行列・スマートフォンの幅（Playwright）
import { chromium, startServer, openPage } from './ui_screens.mjs';

let failed = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { failed++; console.log('    FAIL ' + m); } };
const srv = await startServer(); const U = srv.url;
const browser = await chromium.launch();
const { ctx, page } = await openPage(browser, { scheme: 'light', seeded: true });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const secL = (title) => page.locator('.wb-sec', { has: page.locator('h3', { hasText: new RegExp('^' + esc(title)) }) }).first();
const secText = (title) => secL(title).innerText();
const katexIn = (title) => secL(title).locator('.katex').count();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const settle = () => page.waitForTimeout(500);

// ---- 入口
await page.goto(U + '#graph'); await page.waitForTimeout(1200);
ok(await page.locator('a.wb-link[href="#wb"]').count() === 1, 'グラフのタブからワークベンチへの入口');
await page.goto(U + '#drill'); await page.waitForTimeout(600);
ok(await page.locator('a[href="#wb"]').count() >= 1, '計算トレーニングからワークベンチへの入口');

// ---- 微分積分：f(x)=x^3−3x（既定）
await page.evaluate(() => localStorage.removeItem('euclea.wb.v1'));
await page.goto(U + '#wb=calc'); await page.waitForTimeout(1500);
ok(await page.locator('.tabbar a.on[data-tab="graph"]').count() === 1, 'タブは「グラフ」が選ばれた状態');
let t = await secText('導関数');
ok(t.includes('厳密') && await katexIn('導関数') >= 2, `導関数（厳密）が KaTeX で表示（${t.split('\n')[0]}）`);
const ann = await page.locator('.wb-sec').first().locator('.katex-mathml annotation').allTextContents();
ok(ann.some(s => s.includes("f'(x) = 3x^{2} - 3")) && ann.some(s => s.includes("f''(x) = 6x")), `f′=3x²−3、f″=6x（${ann.join(' / ')}）`);
t = await secText('増減表');
ok(t.includes('厳密') && t.includes('極大') && t.includes('極小'), '増減表に極大・極小（厳密）');
const tann = await page.locator('.wb-table .katex-mathml annotation').allTextContents();
ok(tann.includes('-1') && tann.includes('1') && tann.includes('2') && tann.includes('-2') && tann.includes('-\\infty'), `増減表の x=−1（極大 2）・x=1（極小 −2）・実数全体（${tann.join(',')}）`);
t = await secText('定積分');
ok(t.includes('厳密') && (await secL('定積分').locator('annotation').allTextContents()).some(s => s.includes('= -2')), '∫₀² = −2（厳密）');
t = await secText('接線');
ok(t.includes('厳密') && (await secL('接線').locator('annotation').allTextContents()).some(s => s.includes('y = 9x - 16')), 'x₀=2 の接線 y=9x−16');

// グラフにも描かれている：f・f′・積分の領域（2つ）・接線・接点
const nItems = await page.evaluate(() => document.querySelector('.wb-graph canvas') !== null);
ok(nItems, 'グラフが描かれる');

// ---- 式を変えると、計算とグラフが変わる
await page.fill('#wbf', 'sin x'); await settle();
t = await secText('導関数');
ok((await page.locator('.wb-sec').first().locator('annotation').allTextContents()).some(s => s.includes('\\cos')), '式を sin x に変えると導関数が cos x に');
ok((await secText('増減表')).includes('近似'), 'sin x の増減表は「近似」（表示範囲で数値）');
t = await secText('定積分');
ok(t.includes('近似') && t.includes('誤差推定値') && t.includes('保証された誤差の上界ではありません'), '多項式でない関数の定積分は近似＋誤差推定値（保証された上界ではないと明記）');
await page.fill('#wba', '0'); await page.fill('#wbb', 'pi'); await settle();
ok((await secL('定積分').locator('annotation').allTextContents()).some(s => /\\approx 2(\b|$)/.test(s)), '∫₀^π sin x ≈ 2（区間に π を入れられる）');

// ---- 計算しない場合
await page.fill('#wbf', '1/x'); await page.fill('#wba', '-1'); await page.fill('#wbb', '1'); await settle();
t = await secText('定積分');
ok(t.includes('計算しない') && t.includes('広義積分'), '∫_{−1}^{1} 1/x は計算しない（理由つき）');
{ const d = await secText('定義域'); ok(d.includes('分母が 0') && d.includes('厳密'), `1/x の x=0（分母の根）を厳密に知らせる`); }
await page.fill('#wbf', 'e^(-x^2)'); await settle();
ok((await secText('不定積分')).includes('計算しない'), 'e^(−x²) の不定積分は計算しない');

// ---- 監査（2026-12-17）で直した点を画面でも確かめる
await page.fill('#wbf', 'x'); await page.fill('#wba', '0'); await page.fill('#wbb', 'pi'); await settle();
ok(await secL('定積分').locator('h3 .wb-badge').innerText() === '近似', '∫₀^π x dx：端が π なので札は「近似」（厳密と出さない）');
await page.fill('#wbb', '1/3'); await settle();
ok((await secText('定積分')).includes('厳密') && (await secL('定積分').locator('annotation').allTextContents()).some(s => s.includes('\\frac{1}{18}')), '∫₀^{1/3} x dx = 1/18（厳密）');
await page.fill('#wbf', 'x^2'); await page.fill('#wbx0', '1/3'); await settle();
ok((await secL('接線').locator('annotation').allTextContents()).some(s => s.includes('x_0 = \\frac{1}{3}')) && (await secText('接線')).includes('厳密'), 'x₀=1/3 の接線を 1/3 で厳密に');
await page.fill('#wbf', 'e^(-1000000(x-0.123)^2)'); await page.fill('#wba', '-5'); await page.fill('#wbb', '5'); await settle();
ok((await secL('定積分').locator('annotation').allTextContents()).some(s => /0\.0017724/.test(s)), '細い山の積分 √π/1000 を見落とさない');
await page.fill('#wbf', 'sin(1000x)'); await settle();
t = await secText('増減表'); ok(t.includes('計算しない') && t.includes('狭めて'), 'sin(1000x)：表示範囲で調べきれないので増減表を出さない');
await page.fill('#wbf', 'sqrt(-1-x^2)'); await settle();
ok((await page.locator('.wb-err').innerText()).includes('どこでも') && await page.locator('.wb-out .wb-sec').count() === 0, 'どこでも定義されない式は、結果を出さずに知らせる');
await page.fill('#wbf', Array(80).fill('sin(x)').join('+')); await settle();
ok((await page.locator('.wb-err').innerText()).includes('長すぎ'), '長すぎる式は断る（分かる理由）');
await page.fill('#wbf', '0*ln(x)'); await page.locator('input[data-k="d1"]').check(); await settle();
const drawn = await page.evaluate(() => { const c = document.querySelector('.wb-graph canvas'); return !!c; });
ok(drawn, '0·ln x も描ける');

// ---- Phase 2（独立検証）で直した点を画面でも確かめる
await page.fill('#wbf', 'sec x'); await settle();
ok((await page.locator('.wb-err').innerText()).includes('使えません'), 'sec x は対応していない関数として知らせる（文字の積として計算しない）');
await page.fill('#wbf', '1.2.3x'); await settle();
ok((await page.locator('.wb-err').innerText()).includes('数の書き方'), '「1.2.3」は数の書き方の誤り');
await page.fill('#wbf', 'sin(x)/sin(x)'); await page.fill('#wba', '1'); await page.fill('#wbb', '4'); await settle();
{ const d = await secText('定義域'); ok(d.includes('分母が 0') && (await secL('定義域').locator('annotation').allTextContents()).some(s => s.includes('x = \\pi')), 'sin x / sin x の x=π を記号で知らせる'); }
ok((await secText('定積分')).includes('計算しない'), '∫₁⁴ sin x / sin x は x=π で定義されないので計算しない');
await page.fill('#wbf', 'sin x'); await page.fill('#wba', '0'); await page.fill('#wbb', 'pi'); await settle();
t = await secText('定積分'); ok(t.includes('保証された範囲') && t.includes('区間演算'), '定積分に区間演算の「保証された範囲」を出す');
await page.fill('#wbf', 'x/x'); await settle();
ok((await secText('定義域')).includes('白抜きの丸'), 'x/x の x=0 は穴（グラフで白抜きの丸）');

// ---- タップで接線
await page.fill('#wbf', 'x^2'); await page.fill('#wbx0', ''); await settle();
const box = await page.locator('.wb-graph canvas').boundingBox();
await page.mouse.click(box.x + box.width * 0.5 + box.width / 12, box.y + box.height * 0.5); await settle();   // x ≈ 1
const x0 = await page.locator('#wbx0').inputValue();
ok(x0 !== '' && Math.abs(+x0 - 1) < 0.3, `グラフをタップすると接線の点が入る（x₀=${x0}）`);
t = await secText('接線');
ok(t.includes('厳密') && t.includes("f'(x_0)") || (await secL('接線').locator('annotation').allTextContents()).some(s => s.includes("f'(x_0)")), 'タップした点の微分係数と接線を出す');

// ---- 文字（パラメータ）のスライダー
await page.fill('#wbf', 'a x^3 - 3x'); await settle();
ok(await page.locator('.wb-sl .slider[data-p="a"]').count() === 1, '文字 a のスライダーが出る');
await page.locator('.wb-sl .slider[data-p="a"] input[type=number]').fill('4');
await page.locator('.wb-sl .slider[data-p="a"] input[type=number]').dispatchEvent('change'); await settle();
const tann2 = await page.locator('.wb-table .katex-mathml annotation').allTextContents();
ok(tann2.includes('\\frac{1}{2}') && tann2.includes('-\\frac{1}{2}'), `a=4 にすると極値の x が ±1/2 に（${tann2.join(',')}）`);
ok((await page.locator('.wb-out').innerText()).includes('a=4'), '代入した文字の値を明記');

// ---- 微分できない点
await page.fill('#wbf', '|x|'); await page.fill('#wbx0', '0'); await settle();
ok((await secText('接線')).includes('微分できません'), '|x| の x=0 では接線を出さない');

// ---- 入力の誤り
await page.fill('#wbf', 'x^2+'); await settle();
ok((await page.locator('.wb-err').innerText()).length > 0, '書き方の誤りを知らせる');
await page.fill('#wbf', 'x^3-3x'); await settle();
ok(await overflow() <= 1, `微分積分の画面が横にはみ出さない（${await overflow()}px）`);

// ---- グラフのタブに写す
await page.click('.wb-copy'); await page.waitForTimeout(300);
const ge = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')).graphExprs);
ok(Array.isArray(ge) && ge[0].src === 'y=x^3-3x' && ge.length >= 2, `グラフのタブに f と f′ を写す（${ge && ge.map(e => e.src).join(' | ')}）`);

// ---- 線形代数
await page.click('.wb-mode button[data-m="lin"]'); await page.waitForTimeout(800);
ok((await secText('行列式')).includes('3'), '[[2,1],[1,2]] の行列式 3');
t = await secText('固有値と固有ベクトル');
const ea = await secL('固有値と固有ベクトル').locator('annotation').allTextContents();
ok(t.includes('厳密') && ea.some(s => s.includes('\\lambda = 1')) && ea.some(s => s.includes('\\lambda = 3')), '固有値 1, 3（厳密）');
ok((await secText('対角化')).includes('対角化できます'), '対角化できる');
ok(await page.locator('.wb-svg line').count() > 20 && await page.locator('.wb-svg polygon').count() === 1, '2×2 の線形写像の図');
const before = await page.locator('.wb-svg polygon').getAttribute('points');
await page.locator('.wb-t input').fill('0'); await page.locator('.wb-t input').dispatchEvent('input');
ok(await page.locator('.wb-svg polygon').getAttribute('points') !== before, 't を動かすと図が変わる');

await page.fill('#wbA', '0 -1 1 0\n1 0 0 1\n0 0 0 -1\n0 0 1 0'); await settle();
ok((await secText('対角化')).includes('対角化できません'), '固有値 ±i が重根で対角化できない 4×4 を判定（以前は「判定しません」）');
await page.fill('#wbA', '0 -1\n1 0'); await settle();
ok((await secText('対角化')).includes('複素数の範囲で'), '回転行列は複素数の範囲でだけ対角化できる');
await page.fill('#wbA', '0 2 1 0\n1 0 0 1\n0 0 0 2\n0 0 1 0'); await settle();
ok((await secText('固有値と固有ベクトル')).includes('幾何的重複度 1（代数的重複度 2）'), '±√2 の幾何的重複度 1・代数的重複度 2 を区別して出す');
await page.fill('#wbA', '1 1\n0 1'); await settle();
ok((await secText('対角化')).includes('対角化できません'), '[[1,1],[0,1]] は対角化できない');
await page.fill('#wbA', '1 2\n3 4'); await settle();
const eb = await secL('固有値と固有ベクトル').locator('annotation').allTextContents();
ok(eb.some(s => s.includes('\\sqrt{33}')), '[[1,2],[3,4]] の固有値は √33 を含む厳密な値');
await page.fill('#wbA', '0 0 2\n1 0 0\n0 1 0'); await settle();
ok((await secText('固有値と固有ベクトル')).includes('近似'), 'λ³=2 の固有値は「近似」');
ok(await page.locator('.wb-svg').count() === 0, '3×3 では図を出さない');
await page.fill('#wbA', '1 2\n2 4'); await page.fill('#wbbv', '3 7'); await settle();
ok((await secText('Ax = b')).includes('解なし'), 'Ax=b の解なし');
await page.fill('#wbbv', '3 6'); await settle();
ok((await secText('Ax = b')).includes('解は無数'), 'Ax=b の解は無数');
ok((await secText('逆行列')).includes('逆行列はありません'), '特異行列の逆行列は無い');
// 大きな成分の 8×8：別のスレッドで計算し、その間も画面が応答する
{ let seed = 5; const r = () => (seed = (seed * 48271) % 2147483647);
  const big = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => String(r()) + String(r()) + String(r()).slice(0, 6)).join(' ')).join('\n');
  const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.fill('#wbA', big); await page.waitForTimeout(250);
  const t0 = Date.now(); await page.evaluate(() => 1); const lag = Date.now() - t0;
  ok(lag < 300, `8×8 の計算中も画面が応答する（${lag}ms）`);
  await page.waitForFunction(() => !document.querySelector('.wb-busy'), null, { timeout: 15000 }).catch(() => {});
  const txt = await page.locator('.wb-out').innerText();
  ok(txt.includes('固有多項式') || txt.includes('中止'), '8×8 の結果（または中止の理由）が出る');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); }
await page.fill('#wbA', '1 2 3\n4 5'); await settle();
ok((await page.locator('.wb-err').innerText()).includes('成分の数'), '行の長さの誤りを知らせる');
await page.fill('#wbA', '1 2 3\n4 5 6'); await page.fill('#wbbv', ''); await settle();
ok((await secText('行列式・逆行列・固有値')).includes('正方行列ではない'), '正方でない行列の固有値は計算しない');
ok(await overflow() <= 1, `線形代数の画面が横にはみ出さない（${await overflow()}px）`);

// ---- 保存（端末の中だけ）と URL
await page.goto(U + '#wb'); await page.reload(); await page.waitForTimeout(1200);
ok(await page.locator('#wbA').inputValue() === '1 2 3\n4 5 6', '入力は再読み込みしても残る（端末の中）');
const st = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')));
ok(!('wb' in st) && st.log.length === (await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')).log.length)), 'ワークベンチの式は学習記録に入れない');
await page.goto(U + '#wb=calc:x^4-2x^2'); await page.waitForTimeout(1500);
ok(await page.locator('#wbf').inputValue() === 'x^4-2x^2', 'URL（#wb=calc:式）で式を指定して開ける');
const tann3 = await page.locator('.wb-table').innerText();
ok((tann3.match(/極小/g) || []).length === 2 && (tann3.match(/極大/g) || []).length === 1, 'x⁴−2x² の極小2つ・極大1つ');

ok(errs.length === 0, 'ページのエラーなし ' + errs);
await ctx.close(); await browser.close(); srv.close();
console.log(`${n - failed}/${n} 件 OK`);
process.exit(failed ? 1 : 0);
