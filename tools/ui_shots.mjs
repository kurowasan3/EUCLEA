// 画面写真（計画 v3 §7.2）。同じ記録（tests/fixtures/state-ui.json）・同じ手順で主な画面を撮る。配信物には入らない
//   node tools/ui_shots.mjs OUT [--dir DIR]        DIR（既定はこのリポジトリ）を配信して OUT/ に撮る
//   node tools/ui_shots.mjs --diff BEFORE AFTER OUT 同じ名前の写真を画素で比べ、差のある画面と差の画像を OUT/ に出す
// 撮るもの：スマホ 390×844 のライト（m）・ダーク（md）、PC 1280×860 のライト（d）。初回（記録なし）と記録ありの各画面。
import fs from 'fs';
import path from 'path';
import { chromium, startServer, openPage, SCREENS, PHONE, PC } from '../tests/ui_screens.mjs';

const args = process.argv.slice(2);

if (args[0] === '--diff') {
  const [, A, B, OUT] = args;
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [];
  for (const f of fs.readdirSync(A).filter(f => f.endsWith('.png')).sort()) {
    if (!fs.existsSync(path.join(B, f))) { rows.push(`${f}：後の写真が無い`); continue; }
    const r = await page.evaluate(async ({ a, b }) => {
      const load = async (u) => createImageBitmap(await (await fetch(u)).blob());
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
      const ca = new OffscreenCanvas(w, h), cb = new OffscreenCanvas(w, h), cd = new OffscreenCanvas(w, h);
      ca.getContext('2d').drawImage(ia, 0, 0); cb.getContext('2d').drawImage(ib, 0, 0);
      const da = ca.getContext('2d').getImageData(0, 0, w, h).data, db = cb.getContext('2d').getImageData(0, 0, w, h).data;
      const g = cd.getContext('2d'); g.drawImage(ib, 0, 0); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(0, 0, w, h);
      const out = g.getImageData(0, 0, w, h);
      let n = 0, y0 = h, y1 = -1;
      for (let i = 0; i < da.length; i += 4) {
        if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) {
          n++; out.data[i] = 230; out.data[i + 1] = 0; out.data[i + 2] = 60; out.data[i + 3] = 255;
          const y = Math.floor(i / 4 / w); if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      g.putImageData(out, 0, 0);
      const blob = await cd.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { n, pct: +(n / (w * h) * 100).toFixed(2), size: `${ia.width}×${ia.height} → ${ib.width}×${ib.height}`, y: n ? `${y0}〜${y1}` : '', png: btoa(s) };
    }, { a: 'data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64'), b: 'data:image/png;base64,' + fs.readFileSync(path.join(B, f)).toString('base64') });
    if (r.n) fs.writeFileSync(path.join(OUT, 'diff_' + f), Buffer.from(r.png, 'base64'));
    rows.push(`${f}：差 ${r.n}画素（${r.pct}%）${r.n ? `・y ${r.y}` : ''}・${r.size}`);
  }
  fs.writeFileSync(path.join(OUT, 'diff.txt'), rows.join('\n') + '\n');
  console.log(rows.join('\n'));
  await browser.close();
} else {
  const OUT = args[0];
  if (!OUT) { console.log('使い方：node tools/ui_shots.mjs OUT [--dir DIR]'); process.exit(2); }
  const i = args.indexOf('--dir');
  const srv = await startServer(i > 0 ? path.resolve(args[i + 1]) : undefined);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  for (const [tag, viewport, scheme] of [['m', PHONE, 'light'], ['md', PHONE, 'dark'], ['d', PC, 'light']]) {
    { // 初回（記録なし）
      const { ctx, page } = await openPage(browser, { viewport, scheme, seeded: false });
      await page.goto(srv.url + '#today'); await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(OUT, `${tag}_00_first.png`), fullPage: true });
      errors.push(...page.errors); await ctx.close();
    }
    for (const [n, sc] of SCREENS.entries()) {
      const { ctx, page } = await openPage(browser, { viewport, scheme });
      await sc.go(page, srv.url);
      await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
      const name = `${tag}_${String(n + 1).padStart(2, '0')}_${sc.id}`;
      await page.screenshot({ path: path.join(OUT, `${name}_fold.png`) });
      await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
      errors.push(...page.errors); await ctx.close();
    }
  }
  await browser.close(); srv.close();
  console.log(`${fs.readdirSync(OUT).length}枚を ${OUT} に撮りました。ページのエラー ${errors.length}`, errors.slice(0, 3));
  process.exitCode = errors.length ? 1 : 0;
}
