// 数学知識体系（Phase 4・5）のブラウザでのテスト（Playwright・Chromium）
//   node tests/e2e_kb.mjs
//   ・一覧・講義ページ（概念・定理）・知識マップ 4 種類（スマートフォン・PC、ライト・ダーク）：数式・はみ出し・エラー
//   ・講義の目次・定理の仮定（H1…）・証明の段（S1…）の根拠への移動、図の中の動かせる教材、旧 ID のリンク、無い ID、絞り込み
//   ・知識マップの種類の切り替え（学ぶ順・数学的依存・証明の依存・分野別）、枠から各ページへ
//   ・問題の画面の「関係する概念・定理」（解答を読んで確かめた関係だけ）
//   期待する個数は data/kb.json から計算する（数を手で書かない）
//   ・演習の詳しい解説から概念・定理の説明を重ねて開く（画面は移らない・記録は今までどおり）
//   ・data/kb.json が読めなくても詳しい解説は出る
//   ・配信用の dist/（CSP）・Service Worker で、オフラインでも概念・定理の画面が開く
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { chromium, startServer, openPage, selfMode, root, UI_STATE } from './ui_screens.mjs';
import { indexKB, edgesOf, linksForProblem, linksFor, proofRequires, proofFacts, inheritedUnregistered, learningPath } from '../js/kb.js';
import { mapIds } from '../js/kbview.js';

const K = indexKB(JSON.parse(fs.readFileSync(path.join(root, 'data/kb.json'), 'utf8')));
const T = (id) => K.byId.get(id);
const inArea = (a) => K.all.filter(r => r.area === a).length;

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
    for (const [hash, h1] of [['#kb', '概念・定理'], ['#concept=c.la.eigenvalue', '固有値・固有ベクトル'], ['#theorem=t.an.lhopital', 'ロピタルの定理'], ['#theorem=t.de.picard-lindelof', T('t.de.picard-lindelof').name], ['#kmap', '知識マップ：学ぶ順'], ['#kmap=t.an.taylor', '知識マップ：学ぶ順（テイラー'], ['#kmap=view:math', '知識マップ：数学的依存'], ['#kmap=view:proof,t.an.evt', '知識マップ：証明の依存（最大値'], ['#kmap=view:areas', '知識マップ：分野別'], ['#concept=c.an.uniform-convergence', '一様収束'], ['#theorem=t.an.bolzano-weierstrass', T('t.an.bolzano-weierstrass').name], ['#theorem=t.de.picard-lindelof-vector', T('t.de.picard-lindelof-vector').name], ['#theorem=t.la.rank-nullity', '次元定理'], ['#path=t.la.det-multiplicative', '行列式の乗法性の学習経路'], ['#path=c.an.continuity', T('c.an.continuity').name + 'の学習経路'], ['#theorem=t.la.det-characterization', T('t.la.det-characterization').name]]) {
      await page.goto(U + hash); await page.waitForTimeout(900);
      const m = await metrics(page);
      ok(m.h1.startsWith(h1), `${tag} ${hash}：見出し（${m.h1}）`);
      ok(m.hs <= 0, `${tag} ${hash}：画面全体が横にはみ出さない（${m.hs}px）`);
      ok(m.kerr === 0 && !m.raw && (hash.startsWith('#kmap') || hash.startsWith('#path') || hash === '#kb' || m.katex > 3), `${tag} ${hash}：数式が描画される（${m.katex} 個、エラー ${m.kerr}）`);
    }
    // ダーク：知識マップの枠と地・文字の色が違う
    await page.goto(U + '#kmap'); await page.waitForTimeout(700);
    const col = await page.evaluate(() => { const r = document.querySelector('.kbm-n rect'), t = document.querySelector('.kbm-n text'), w = document.querySelector('.kbm-wrap'); return { fill: getComputedStyle(r).fill, stroke: getComputedStyle(r).stroke, text: getComputedStyle(t).fill, bg: getComputedStyle(w).backgroundColor }; });
    ok(col.stroke !== col.fill && col.text !== col.fill, `${tag}：知識マップの枠・文字・地の色が違う（${JSON.stringify(col)}）`);
    await page.goto(U + '#theorem=t.an.mvt'); await page.waitForTimeout(900);
    const sc = await page.evaluate(() => { const s = document.querySelector('.kb-step'), c = getComputedStyle(s); return { bg: c.backgroundColor, fg: c.color, bd: c.borderColor, svg: document.querySelectorAll('.kb-sec[data-sec="figures"] svg').length }; });
    ok(sc.bg !== sc.fg && sc.bd !== sc.bg && sc.svg >= 1, `${tag}：証明の段の地・文字・枠の色が違い、図がある（${JSON.stringify(sc)}）`);
    ok(page.errors.length === 0, `${tag}：エラーなし ${page.errors.join(' / ')}`);
    if (scheme === 'dark') await page.screenshot({ path: path.join(os.tmpdir(), `kb-${vname}-map.png`) }).catch(() => {});
    await ctx.close();
  }

  // ---------------------------------------------------------------- Phase 9：ダークモードのスマートフォン幅で、証明の表示がはみ出さない
  { const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 }, scheme: 'dark' });
    for (const h of ['#theorem=t.an.lhopital', '#theorem=t.an.leibniz-integral-rule', '#theorem=t.an.mvt', '#path=t.an.substitution']) {
      await page.goto(U + h); await page.waitForTimeout(900);
      const r = await page.evaluate(() => ({ ov: document.documentElement.scrollWidth - window.innerWidth, dark: matchMedia('(prefers-color-scheme: dark)').matches, kerr: document.querySelectorAll('.katex-error').length }));
      ok(r.dark && r.ov <= 0 && r.kerr === 0, `ダーク・390px：${h} は横にはみ出さず、数式の誤りなし`);
    }
    await ctx.close(); }
  // ---------------------------------------------------------------- Phase 10：新しい概念・局所補題・例の表示（スマートフォン幅・ダーク）
  { const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 }, scheme: 'dark' });
    const il = K.byId.get('c.an.infinite-limit');
    await page.goto(U + '#concept=c.an.infinite-limit'); await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent || '', ov: document.documentElement.scrollWidth - innerWidth, kerr: document.querySelectorAll('.katex-error').length, txt: document.querySelector('#view').innerText }));
    ok(r.h1 === il.name && r.ov <= 0 && r.kerr === 0 && ['(1)（有限の点で', '(2)（', '(3)（', '(4)（'].every(x => r.txt.includes(x)), `新しい概念「${il.name}」：4 つの場合を表示、はみ出さず数式の誤りなし`);
    await page.goto(U + '#theorem=t.an.lhopital-infinity'); await page.waitForTimeout(900);
    const li = T('t.an.lhopital-infinity');
    ok(await page.locator('.kb-lemmas .kb-step').count() === li.proof.lemmas.length && await page.locator('#kb-L1 .kb-used .kb-hlink').count() === li.proof.steps.filter(x => (x.lemmas || []).includes('L1')).length, `無限遠のロピタル：局所補題（${li.proof.lemmas.length}）と、それを使う段`);
    await page.goto(U + '#theorem=t.an.leibniz-integral-rule'); await page.waitForTimeout(900);
    const lb = T('t.an.leibniz-integral-rule');
    ok(await page.locator('.kb-viol').count() === lb.failures.filter(f => f.violates).length && await page.evaluate(() => document.querySelectorAll('.katex-error').length) === 0, `ライプニッツ：適用できない例（${lb.failures.filter(f => f.violates).length}）すべてに破れている仮定、数式の誤りなし`);
    await page.goto(U + '#theorem=t.an.limit-laws'); await page.waitForTimeout(900);
    ok(await page.locator('.kb-cps li').count() === T('t.an.limit-laws').conclusionParts.length && await page.locator('#kb-C5 .kb-used .kb-hlink[data-jump="kb-S5"]').count() === 1, '極限の基本性質：結論の部分（6）と、商（C5）を示す段 S5');
    await ctx.close(); }
  // ---------------------------------------------------------------- 2. 画面の操作
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    // 定理：破れている仮定のボタンで仮定へ（ハッシュは変わらない）
    const rolle = T('t.an.rolle');
    await page.goto(U + '#theorem=t.an.rolle'); await page.waitForTimeout(800);
    const hyp = await page.locator('.kb-lecture .kb-hyp li').count();
    ok(hyp === rolle.hypotheses.length, `ロルの定理：仮定 H1〜（${hyp}）`);
    ok(await page.locator('.kb-viol').count() === rolle.failures.filter(f => f.violates).length, 'ロルの定理：適用できない例すべてに、破れている仮定');
    await page.locator('.kb-viol .kb-hlink[data-jump="kb-H2"]').first().click(); await page.waitForTimeout(800);
    const top = await page.evaluate(() => document.getElementById('kb-H2').getBoundingClientRect().top);
    ok(top > 0 && top < 844 && await page.evaluate(() => location.hash) === '#theorem=t.an.rolle', `仮定 H2 へ移動し、画面は変わらない（top ${Math.round(top)}）`);
    // 講義の目次 → 証明の節
    await page.locator('.kb-toc-i[data-jump="kb-sec-proof"]').click(); await page.waitForTimeout(800);
    const ptop = await page.evaluate(() => document.getElementById('kb-sec-proof').getBoundingClientRect().top);
    ok(ptop >= -2 && ptop < 300, `目次から「証明」の節へ（top ${Math.round(ptop)}）`);
    // 証明の段：すべて表示され、根拠の段へ移れる
    ok(await page.locator('.kb-step').count() === rolle.proof.steps.length, `証明の段（${rolle.proof.steps.length}）をすべて表示`);
    const last = rolle.proof.steps.at(-1), back = last.from[0];
    await page.locator(`#kb-${last.id} .kb-hlink[data-jump="kb-${back}"]`).click(); await page.waitForTimeout(800);
    const stop = await page.evaluate((id) => document.getElementById('kb-' + id).getBoundingClientRect().top, back);
    ok(stop > 0 && stop < 844, `結論の段 ${last.id} の根拠 ${back} へ移動（top ${Math.round(stop)}）`);
    ok(await page.locator('.kb-auto').filter({ hasText: '自動検証：なし' }).count() === rolle.proof.steps.filter(x => !x.check).length, '検算のない段はすべて「自動検証：なし」');
    // 証明で使う定理 → そのページ
    const firstT = proofRequires(rolle).find(x => x.startsWith('t.'));
    await page.locator('.kb-sec[data-sec="theorems"] .kb-tbrief a').first().click(); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === `#theorem=${firstT}`, `証明で使う定理のページへ（${await page.evaluate(() => location.hash)}）`);
    // Phase 6：証明で使う知識・局所補題・未登録の根拠・構造検査・方程式の型
    const pv = T('t.de.picard-lindelof-vector'), Fv = proofFacts(K, pv);
    await page.goto(U + '#theorem=t.de.picard-lindelof-vector'); await page.waitForTimeout(900);
    const nFacts = Fv.definition.length + Fv.theorem.length + Fv.identity.length + Fv.local_lemma.length;
    ok(await page.locator('.kb-facts tbody tr:not(.kb-fk)').count() === nFacts, `ベクトル値版：証明で使う知識の表（${nFacts} 行）`);
    ok(await page.locator('.kb-unreg li').count() === Fv.unregistered.length + inheritedUnregistered(K, pv.id).length, 'ベクトル値版：未登録の根拠の警告（直接・さかのぼった分）');
    ok(await page.locator('.kb-pchk-t tr').count() === 6 && /保証されません/.test(await page.locator('.kb-pchk').innerText()), '構造検査の表（6 行）と、正しさは保証しない旨');
    const regSt = Fv.unregistered.length ? 'warn' : 'pass';
    ok(await page.locator(`.kb-pchk-t tr[data-check="registered"] .kb-st.${regSt}`).count() === 1 && await page.locator('.kb-pchk-t .kb-st.fail').count() === 0, `根拠の登録は、未登録の根拠があれば「警告」、なければ「合格」（今は ${regSt}）。不合格なし`);
    await page.locator('#kb-S6 .kb-hlink[data-jump="kb-L3"]').click(); await page.waitForTimeout(800);
    const ltop = await page.evaluate(() => document.getElementById('kb-L3').getBoundingClientRect().top);
    ok(ltop > 0 && ltop < 844, `段 S6 から局所補題 L3（時間の反転）へ移動（top ${Math.round(ltop)}）`);
    await page.locator('.kb-ode .kb-hlink[data-jump="kb-H5"]').click(); await page.waitForTimeout(800);
    const htop = await page.evaluate(() => document.getElementById('kb-H5').getBoundingClientRect().top);
    ok(htop > 0 && htop < 844 && await page.locator('.kb-ode tr').count() === 7, `方程式の型の表（7 行）から仮定 H5（リプシッツ条件）へ（top ${Math.round(htop)}）`);
    const fr = Fv.definition.find(x => x.id === 'c.la.norm');
    await page.locator(`.kb-facts a[href="#concept=c.la.norm"]`).first().click(); await page.waitForTimeout(800);
    ok(fr && await page.evaluate(() => location.hash) === '#concept=c.la.norm', '証明で使う知識の表から、依存する知識のページへ');
    await page.goto(U + '#theorem=t.la.eigen-char-eq'); await page.waitForTimeout(900);
    const inhE = inheritedUnregistered(K, 't.la.eigen-char-eq');
    ok(inhE.length ? /さかのぼると/.test(await page.locator('.kb-unreg').innerText()) : (await page.locator('.kb-unreg').count() === 0 && /すべて知識体系に登録されています/.test(await page.locator('.kb-sec[data-sec="proof"]').innerText())), `固有方程式：さかのぼった未登録の根拠の表示（データでは ${inhE.length} 件）`);
    ok(await page.locator('.kb-facts a[href="#theorem=t.la.injective-iff-invertible"]').count() === 1, '固有方程式：次元定理から出る「正方行列の単射・全射・正則」を証明で使う知識に');
    // Phase 7：学習経路（7 段階を 1 つずつ）
    const P = learningPath(K, 'c.la.eigenvalue');
    await page.goto(U + '#concept=c.la.eigenvalue'); await page.waitForTimeout(800);
    await page.locator('.kb-pathlink a').click(); await page.waitForTimeout(900);
    ok(await page.evaluate(() => location.hash) === '#path=c.la.eigenvalue' && await page.locator('.kb-stage-t').count() === 7, '概念のページから学習経路へ（7 段階）');
    ok(await page.locator('.kb-stage:not([hidden])').count() === 1 && await page.locator('#kb-stage-0').isVisible(), '最初は「概念の理解」の段階だけを表示');
    for (let i = 0; i < 6; i++) await page.locator(`#kb-stage-${i} .kb-stage-nav button[data-stage="${i + 1}"]`).click();
    await page.waitForTimeout(300);
    ok(await page.locator('#kb-stage-6').isVisible() && await page.locator('.kb-stage-t[aria-selected="true"]').getAttribute('data-stage') === '6', '「次へ」で発展内容まで順に進める');
    await page.locator('.kb-stage-t[data-stage="5"]').click(); await page.waitForTimeout(300);
    ok(await page.locator('#kb-stage-5 .kb-pi').count() === P.stages[5].items.length && await page.locator('#kb-stage-5 .kb-ls.draft').count() === P.stages[5].items.length, `演習問題（${P.stages[5].items.length}）：段階のタブで移動、関係はすべて「未確認（AI）」`);
    await page.locator('.kb-stage-t[data-stage="1"]').click(); await page.waitForTimeout(300);
    ok(await page.locator('#kb-stage-1 .kb-def-t:has(.kb-pb.math) + ol .kb-pi').count() === P.stages[1].items.filter(x => x.basis === 'math').length && await page.locator('#kb-stage-1 .kb-def-t:has(.kb-pb.rec) + ol .kb-pi').count() === P.stages[1].items.filter(x => x.basis === 'recommended').length, '定義の習得：数学的依存と推奨（学ぶ順）を見出しで分けて表示');
    if (P.stages[5].items.length) { await page.locator('.kb-stage-t[data-stage="5"]').click(); await page.locator('#kb-stage-5 .kb-prow').first().click(); await page.waitForTimeout(1500); ok(await page.locator('.qhtml').count() >= 1, '学習経路の演習問題から演習を始められる'); }
    // Phase 8：定義の習得は根拠ごとの見出し、証明の理解は「直接」とさかのぼった数、問題は作成時の難易度
    const PT = learningPath(K, 't.de.linear-system-eigen', { level: (p) => JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8')).problems.find(e => e.id === p)?.lv });
    await page.goto(U + '#path=t.de.linear-system-eigen'); await page.waitForTimeout(900);
    await page.locator('.kb-stage-t[data-stage="1"]').click(); await page.waitForTimeout(300);
    const heads = await page.locator('#kb-stage-1 .kb-def-t').allInnerTexts();
    ok(heads.some(h => /数学的に必要/.test(h)) && heads.some(h => /証明を読むのに必要/.test(h)) && await page.locator('#kb-stage-1 .kb-pi').count() === PT.stages[1].items.length, `定義の習得：根拠ごとの見出し（${heads.length}）で ${PT.stages[1].items.length} 件`);
    await page.locator('.kb-stage-t[data-stage="3"]').click(); await page.waitForTimeout(300);
    ok(await page.locator('#kb-stage-3 .kb-pb.dir').count() === PT.stages[3].items.filter(x => x.direct).length && /さらに \d+ 件/.test(await page.locator('#kb-stage-3').innerText()), '証明の理解：「直接」の印と、さかのぼった数');
    const pex = [...PT.stages[4].items, ...PT.stages[5].items];
    if (pex.length) { const st = PT.stages[5].items.length ? 5 : 4; await page.locator(`.kb-stage-t[data-stage="${st}"]`).click(); await page.waitForTimeout(300);
      ok(/作成時の値/.test(await page.locator(`#kb-stage-${st}`).innerText()) && await page.locator(`#kb-stage-${st} .kb-lv`).count() === PT.stages[st].items.length, '例題・演習：難易度は「作成時の値」と表示'); }
    await page.goto(U + '#concept=c.an.uniform-continuity'); await page.waitForTimeout(800);
    ok(await page.locator('.kb-sec[data-sec="problems"] .kb-lu').count() >= 1 && /根拠：/.test(await page.locator('.kb-sec[data-sec="problems"]').innerText()), '講義ページの関連問題：使われ方と根拠の場所');
    await page.goto(U + '#path=c.an.lhopital'); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === '#path=t.an.lhopital', '学習経路：旧 ID は今の ID へ');
    // 旧 ID・種類の違うハッシュは今のページへ
    await page.goto(U + '#concept=c.an.lhopital'); await page.waitForTimeout(800);
    ok(await page.evaluate(() => location.hash) === '#theorem=t.an.lhopital' && (await page.locator('h1').innerText()) === T('t.an.lhopital').name, '旧 ID（#concept=c.an.lhopital）は今のページ（#theorem=t.an.lhopital）へ');
    // Phase 9：仮定・結論の部分・段の対応、直接と間接の定理、使われ方ごとの問題、間接に必要な定義の経路
    { const lh = T('t.an.lhopital');
      await page.goto(U + '#theorem=t.an.lhopital'); await page.waitForTimeout(900);
      ok(await page.locator('.kb-cps li .kb-used .kb-hlink').count() === lh.conclusionParts.length && await page.locator('.kb-step .kb-shows').count() === lh.proof.steps.filter(s => (s.shows || []).length).length, `ロピタル：結論の部分（${lh.conclusionParts.length}）ごとに示す段、段の「示す」`);
      await page.locator('#kb-C3 .kb-hlink[data-jump="kb-S5"]').click(); await page.waitForTimeout(800);
      const t5 = await page.evaluate(() => document.getElementById('kb-S5').getBoundingClientRect().top);
      ok(t5 > 0 && t5 < 844 && await page.evaluate(() => location.hash) === '#theorem=t.an.lhopital', `結論の部分 C3 から示す段 S5 へ移動（top ${Math.round(t5)}）`);
      ok(await page.locator('#kb-H3 .kb-used .kb-hlink').count() === lh.proof.steps.filter(s => (s.hypotheses || []).includes('H3')).length + lh.proof.lemmas.filter(l => (l.hypotheses || []).includes('H3')).length, '仮定 H3 を使う段・補助命題をすべて表示');
      ok(await page.locator('#kb-S1 .kb-later .kb-hlink').count() === lh.proof.steps.filter(s => (s.from || []).includes('S1')).length && await page.locator('#kb-L1 .kb-used .kb-hlink').count() === lh.proof.steps.filter(s => (s.lemmas || []).includes('L1')).length, '段の「この段を使う」と、補助命題を使う段');
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'ロピタル：390px 幅で横にはみ出さない');
      const lb = T('t.an.leibniz-integral-rule'), dT = proofRequires(lb).filter(x => x.startsWith('t.'));
      await page.goto(U + '#theorem=t.an.leibniz-integral-rule'); await page.waitForTimeout(900);
      ok(await page.locator('.kb-sec[data-sec="theorems"] > .kb-tbrief, .kb-sec[data-sec="theorems"] .kb-tbrief').count() === dT.length && await page.locator('.kb-sec[data-sec="theorems"] details.kb-indt').count() === 1 && !(await page.locator('.kb-sec[data-sec="theorems"] details.kb-indt').evaluate(d => d.open)), `積分記号下の微分：直接使う定理（${dT.length}）と、さかのぼって使う定理（折りたたみ）`);
      await page.goto(U + '#theorem=t.an.mvt'); await page.waitForTimeout(900);
      const us = K.links.filter(l => K.resolve(l.target).id === 't.an.mvt'), heads9 = await page.locator('.kb-sec[data-sec="problems"] .kb-uh').allInnerTexts();
      ok(heads9.length === new Set(us.map(l => l.usage)).size && await page.locator('.kb-sec[data-sec="problems"] .kb-plist[data-usage="uses"] .kb-prow').count() === us.filter(l => l.usage === 'uses').length && await page.locator('.kb-sec[data-sec="problems"] .kb-lk').count() === us.length, `平均値の定理：関連する問題を使われ方ごとに分け（${heads9.length}）、種類は行ごと`);
      const PS = learningPath(K, 't.an.substitution'), ind = PS.stages[1].items.filter(x => x.basis === 'indirect');
      await page.goto(U + '#path=t.an.substitution'); await page.waitForTimeout(900);
      await page.locator('.kb-stage-t[data-stage="1"]').click(); await page.waitForTimeout(300);
      if (ind.length) { ok(!(await page.locator('#kb-stage-1 details.kb-ind').evaluate(d => d.open)), '間接に必要な定義は初めは折りたたむ');
        await page.locator('#kb-stage-1 details.kb-ind summary').click(); await page.waitForTimeout(300);
        const vias = await page.locator('#kb-stage-1 details.kb-ind .kb-via').allInnerTexts();
        ok(vias.length === ind.length && vias.every(t => /必要になる経路：.+→ この定義/.test(t)), `開くと、間接に必要な定義（${ind.length}）ごとに必要になる経路`); } }
    await page.goto(U + '#concept=c.la.nothing'); await page.waitForTimeout(600);
    ok(/見つかりません/.test(await page.locator('#view').innerText()), '無い ID は「見つかりません」');
    // 一覧の絞り込み
    await page.goto(U + '#kb'); await page.waitForTimeout(700);
    await page.fill('#kbq', '固有'); await page.click('#kbform button'); await page.waitForTimeout(600);
    const rows = await page.locator('.kb-row').allInnerTexts();
    ok(rows.length >= 3 && rows.every(t => /固有/.test(t)), `一覧の絞り込み「固有」（${rows.length} 件）`);
    // 概念のページ：前提（学ぶ順）・関連問題
    const dg = 'c.la.diagonalization', directN = new Set(edgesOf(K, 'learn').filter(e => e.from === dg).map(e => e.to)).size;
    await page.goto(U + '#concept=' + dg); await page.waitForTimeout(800);
    ok(await page.locator('.kb-pre li').count() >= directN && await page.locator('.kb-pre li.direct').count() === directN, `対角化：前提の全体と、直接の前提 ${directN} つ`);
    ok(await page.locator('.kb-sec[data-sec="problems"] .kb-prow').count() >= linksFor(K, dg).length && linksFor(K, dg).length >= 1, '対角化：関連問題（解答を読んで確かめた関係）');
    await page.locator('.kb-prow').first().click(); await page.waitForTimeout(1500);
    ok(await page.locator('.qhtml').count() >= 1, '関連問題から演習を始められる');
    // 図の中の動かせる教材（リッチ解説の部品）
    await page.goto(U + '#concept=c.an.derivative'); await page.waitForTimeout(1200);
    ok(await page.locator('.kb-sec[data-sec="figures"] .rx-int svg').count() >= 1, '微分のページ：接線の教材が動く形で表示される');
    // 知識マップ：分野・種類の切り替え、枠を押すとそのページへ
    await page.goto(U + '#kmap=area:la'); await page.waitForTimeout(800);
    const nn = await page.locator('.kbm-n').count();
    ok(nn === inArea('la'), `線形代数の知識マップ（${nn}）`);
    ok(await page.locator('.kbm-list li').count() === nn, '知識マップと同じ内容の文字の一覧');
    await page.locator('.kb-views a', { hasText: '数学的依存' }).click(); await page.waitForTimeout(800);
    const mm = mapIds(K, 'view:math,area:la'), mset = new Set(mm.ids);
    const want = edgesOf(K, 'math').filter(e => mset.has(e.from) && mset.has(e.to)).length + edgesOf(K, 'class').filter(e => mset.has(e.from) && mset.has(e.to)).length;
    ok(await page.evaluate(() => location.hash) === '#kmap=view:math,area:la' && await page.locator('.kbm path.kbm-e').count() === want, `種類の切り替え：数学的依存（分野はそのまま、線 ${want} 本）`);
    await page.locator('.kb-views a', { hasText: '証明の依存' }).click(); await page.waitForTimeout(800);
    ok(await page.locator('.kbm-n').count() === mapIds(K, 'view:proof,area:la').ids.length, '種類の切り替え：証明の依存');
    await page.locator('.kb-views a', { hasText: '分野別' }).click(); await page.waitForTimeout(800);
    ok(await page.locator('.kbm-n.area').count() === 4 && await page.locator('.kb-atable tbody tr').count() === 4, '分野別の全体構造：4 分野と表');
    await page.locator('.kbm-n.area').nth(2).click(); await page.waitForTimeout(800);
    ok(/^#kmap=view:learn,area:/.test(await page.evaluate(() => location.hash)), '分野を押すとその分野の学ぶ順の図へ');
    await page.goto(U + '#kmap=area:la'); await page.waitForTimeout(800);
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
    ok(await page.locator('#kbsheet .kb-hyp li').count() === T('t.an.lhopital').hypotheses.length, '重ねた説明に仮定がすべて');
    ok(await page.evaluate(() => location.hash) === h0 && await page.locator('#solbox').count() === 1, '画面は移らない（演習の画面のまま）');
    ok(await page.evaluate(() => document.activeElement.classList.contains('kb-close')), '開いたら「閉じる」にフォーカス');
    for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
    ok(await page.evaluate(() => !!document.activeElement.closest('#kbsheet')), 'Tab を押してもフォーカスは説明の中');
    await page.locator('#kbsheet button[data-kb]').first().click(); await page.waitForTimeout(500);
    const firstPre = T(edgesOf(K, 'learn').find(e => e.from === 't.an.lhopital').to).name;
    ok((await page.locator('#kbsheet h2').innerText()) === firstPre, `説明の中の前提から、別の説明へ（${firstPre}）`);
    const preR = K.all.find(r => r.name === firstPre);
    ok((await page.locator('#kbsheet a[target="_blank"]').first().getAttribute('href')) === `#${preR.type}=${preR.id}`, '全体のページ（講義ページ）は新しいタブ');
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
  // 問題の画面：この問題に関係する概念・定理（解答を読んで確かめた関係だけ）
  {
    const pid = 'AN-05-007', ls = linksForProblem(K, pid);
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 860 } });
    await selfMode(page, U);
    await page.evaluate((p) => __lemma.open([p]), pid); await page.waitForTimeout(900);
    ok(await page.locator('.kb-pkb').count() === 0, '解答を開く前は出さない');
    await page.locator('#conf button').nth(1).click(); await page.click('#reveal');
    await page.waitForSelector('.kb-pkb .kb-chip', { timeout: 8000 }).catch(() => {});
    ok(ls.length >= 1 && await page.locator('.kb-pkb .kb-chip').count() === ls.length, `${pid}：関係する概念・定理のチップ（${ls.length}）`);
    ok(/人の確認はまだ/.test(await page.locator('.kb-pkb').innerText()) && await page.locator('.kb-pkb .kb-chip[data-status="draft"]').count() === ls.length, '関係は AI によるもので未確認と表示（チップごとに確認状態）');
    const h0 = await page.evaluate(() => location.hash);
    await page.locator('.kb-pkb .kb-chip[data-kb="t.de.gronwall"]').click(); await page.waitForTimeout(700);
    ok(/グロンウォール/.test(await page.locator('#kbsheet h2').innerText()) && await page.evaluate(() => location.hash) === h0, 'チップからグロンウォールの不等式の説明を重ねて開き、画面は移らない');
    ok(await page.locator('#kbsheet a[href="#path=t.de.gronwall"]').count() === 1, '重ねた説明から学習経路へ（新しいタブ）');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.locator('#self button[data-g="full"]').click(); await page.waitForTimeout(400);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('euclea.v1')));
    ok(st.problems[pid] && !/"(c|t)\.(an|sr|la|de)\./.test(JSON.stringify(st)), '自己採点は今までどおり記録され、記録に知識体系の項目は入らない');
    // 関係のない問題には何も出さない
    const none = [...new Set(JSON.parse(fs.readFileSync(path.join(root, 'data/index.json'), 'utf8')).problems.map(e => e.id))].find(p => !linksForProblem(K, p).length && /^AN-01-/.test(p));
    await page.evaluate((p) => __lemma.open([p]), none); await page.waitForTimeout(900);
    await page.locator('#conf button').nth(1).click(); await page.click('#reveal'); await page.waitForTimeout(1500);
    ok(await page.locator('.kb-pkb').count() === 0, `関係のない問題（${none}）には出さない`);
    ok(page.errors.length === 0, `問題の画面：エラーなし ${page.errors.join(' / ')}`);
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
    ok(await page.locator('.kbm-n').count() === inArea('de'), `dist・オフライン：微分方程式の知識マップ（${await page.locator('.kbm-n').count()}）`);
    await page.goto(D + '#kmap=view:proof').catch(() => {}); await page.waitForTimeout(1200);
    ok(await page.locator('.kbm-n').count() === mapIds(K, 'view:proof').ids.length, 'dist・オフライン：証明の依存の図');
    await page.goto(D + '#theorem=t.de.gronwall').catch(() => {}); await page.waitForTimeout(1200);
    ok(await page.locator('.kb-step').count() === T('t.de.gronwall').proof.steps.length && await page.locator('.kb-sec[data-sec="figures"] svg, .kb-sec .katex').count() > 3, 'dist・オフライン：定理の講義ページ（証明の段・数式）');
    await page.goto(D + '#theorem=t.de.picard-lindelof-vector').catch(() => {}); await page.waitForTimeout(1200);
    ok(await page.locator('.kb-pchk-t tr').count() === 6 && await page.locator('.kb-lemmas .kb-step').count() === 3 && await page.locator('.kb-ode').count() === 1, 'dist・オフライン：ベクトル値版（構造検査・局所補題・方程式の型）');
    await page.goto(D + '#path=t.la.rank-nullity').catch(() => {}); await page.waitForTimeout(1200);
    ok(await page.locator('.kb-stage-t').count() === 7 && await page.locator('.kb-stage:not([hidden])').count() === 1, 'dist・オフライン：学習経路');
    await page.goto(D + '#concept=c.de.lipschitz').catch(() => {}); await page.waitForTimeout(1000);
    ok(/リプシッツ/.test(await page.locator('h1').innerText()) && await page.locator('.katex').count() > 3, 'dist・オフライン：概念のページと数式');
    ok(errs.length === 0, `dist（CSP）：エラー・CSP 違反なし ${errs.join(' / ')}`);
    await ctx.close();
  } finally { await b2.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
}

console.log(`kb e2e: ${pass} 件 OK${fail ? `、${fail} 件失敗` : ''}`);
process.exitCode = fail ? 1 : 0;
