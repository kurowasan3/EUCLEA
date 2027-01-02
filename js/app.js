import { parse, toTeX, relationToTeX, equivalent, sameNumberSet } from './parser.js';
import { Graph, COLORS } from './graph.js';
import { Graph3D } from './graph3d.js';
// 版の確認用（古いファイルに FILE_VERSION が無くても読み込みが止まらないよう名前空間で取り込む）
import * as M_G3 from './graph3d.js';
import * as M_CONTENT from './content.js';
import * as M_SCHED from './scheduler.js';
import * as M_GRAPH from './graph.js';
import * as M_PLANE from './plane.js';
import * as M_PARSER from './parser.js';
import * as M_CAT from './catalog.js';
import * as M_MAST from './mastery.js';
import * as M_UNITS from './units.js';
import * as M_ANS from './answer.js';
import * as M_UI from './ui.js';
import * as M_DRILL from './drill.js';
import * as M_STORE from './store.js';
import { freshState, createStore, audit, repair, makeBackup, readBackup, restoreState, counts, mergeState, BROKEN_PREFIX, KEY as STORE_KEY } from './store.js';
import { parseSpec, checkField, fieldHint, fieldUnit, fieldTeX, condTeX, exprTeX } from './answer.js';
import { ICON, play, setSound, applyTheme, BIRD_SVG, BIRD_NAME, birdMessage } from './ui.js';
import { renderDrillHome } from './drill.js';
import { renderWorkbench } from './workbench.js';
import * as M_WB from './workbench.js';
import * as M_CAS from './cas.js';
import * as M_LIN from './linalg.js';
import * as M_RAT from './rational.js';
import * as M_IV from './interval.js';
import * as M_RICH from './rich.js';
import * as M_PLOT from './plot.js';
import { validateRich, renderRich, mountRich } from './rich.js';
import * as M_KB from './kb.js';
import * as M_KBV from './kbview.js';
import { indexKB, richUsage } from './kb.js';
import { recordPageHTML, learningPathHTML, kbIndexHTML, kbSummaryHTML, knowledgeMapSVG, areaMapSVG, mapIds, mapLegendHTML, problemKBHTML, MAP_VIEWS, hrefOf as kbHref, kindLabel as kbKind } from './kbview.js';
import { mountWidget } from './rich.js';
import * as M_TOOLS from './tools.js';
import * as M_LECT from './lecture.js';
import * as M_LINKS from './links.js';
import * as M_PROOFS from './proofs.js';
import * as M_CARDS from './cards.js';
import * as M_WB2 from './workbench2.js';
import * as M_REC from './records.js';
import * as M_SER from './series.js';
import * as M_ODE from './ode.js';
import * as M_MV from './multivar.js';
import { CARDS, cardById, problemById, unitById, subjectById } from './content.js';
import { review, retrievability, dayKey } from './scheduler.js';
import {
  LEVELS, EXAM_LEVELS, COURSES, courseById, courseFieldKeys, courseOfField, levelNameOf, levelNamesFor, lvPass,
  FIELDS, ENTRIES, META, fieldByKey, entryById, loadCatalog, ensureBodies, getBody,
  subjectsWithFields, fieldGroups, hasGroups, pool, pickPractice, pickReview, dueEntries, nextReviewTime, pickToday, similarTo, loadTechniques, loadRich, loadKB,
} from './catalog.js';
import { techMastery, techCandidates, masterChecklist, makeCtx, transferTargets, transferWhy, MASTER, STATUS, TRANSFER, TRANSFER_KIND } from './mastery.js';

const VERSION = '0.34.0';
const KEY = STORE_KEY;   // v0.21：学習記録の本体は euclea.v2（js/store.js の KEY。前の euclea.v1 から移行）
let sync = null, syncApplying = false, syncStatus = null;   // アカウントと同期（initSync で用意）
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

// ---------- 保存（v0.23：読み書き・移行・控えは js/store.js） ----------
//   読めない記録は上書きせずに退避、保存に失敗したら前の記録のまま、別のタブの保存とは合わせてから保存する。
// localStorage そのものを使えない環境（一部のプライベートモード・保存を禁止した設定）だけ、この画面の中だけで動く。
//   getItem の一時的な失敗はここでは判定しない（store.js が「読めない」として扱い、保存のときに読み直す）
let LS, noStorage = false;
try { LS = window.localStorage; if (!LS) throw new Error('no localStorage'); } catch {
  noStorage = true;
  const m = new Map();
  LS = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
const store = createStore(LS, { app: VERSION });
const boot = store.load();
let state = boot.state;
// ---------- EUCLEA：コースと難易度 ----------
// コース（大学数学／数検1級／統計検定2級・準1級・1級）ごとに演習する。難易度の選択は、大学数学（0〜4）と検定（1〜3）で別に持つ
function ensurePractice() {
  if (!state.practice || typeof state.practice !== 'object') state.practice = { fields: null, size: 8 };
  const p = state.practice;
  const okLv = (a, lo, hi) => Array.isArray(a) ? a.filter(l => Number.isInteger(l) && l >= lo && l <= hi) : [];
  p.levels = okLv(p.levels, 0, 4); if (!p.levels.length) p.levels = [0, 1, 2, 3, 4];
  p.examLevels = okLv(p.examLevels, 1, 3); if (!p.examLevels.length) p.examLevels = [1, 2, 3];
  // 旧コース ID（v0.4 までの stat2・statp1・stat1）は統合したコースへ
  const c = COURSES.find(x => x.id === p.course || (x.former || []).includes(p.course));
  p.course = c ? c.id : 'univ';
}
ensurePractice();
const LVP = () => ({ univ: state.practice.levels.slice(), exam: state.practice.examLevels.slice() });
const curCourse = () => courseById(state.practice.course);
const curFields = () => courseFieldKeys(state.practice.course);
// 選んでいる難易度の説明（今のコースの呼び名で）
const levelsText = () => { const c = curCourse(), names = levelNamesFor(c.id), sel = c.exam ? state.practice.examLevels : state.practice.levels; return sel.map(l => names[l]).join('・') || 'なし'; };
// コースのタブ（ホーム・定着度）
function courseTabs(onChange) {
  const pr = state.practice;
  return {
    html: `<div class="course-tabs" role="tablist" aria-label="コース">${COURSES.map(c =>
      `<button role="tab" data-c="${c.id}" class="${pr.course === c.id ? 'on' : ''}" aria-selected="${pr.course === c.id}">${esc(c.short)}</button>`).join('')}</div>`,
    bind() {
      $$('.course-tabs button').forEach(b => b.addEventListener('click', () => {
        if (pr.course === b.dataset.c) return;
        pr.course = b.dataset.c; pr.fields = null; save(); play('tap'); onChange();
      }));
    },
  };
}
// 設定・選んだ分野などが変わった時刻（端末どうしで食い違ったら新しい方を採る）
let lwwSig = null;
let saveWarned = false;
let persistAsked = false;
const SAVE_MSG = {
  quota: 'この端末の保存領域がいっぱいで、記録を保存できませんでした（前に保存した記録は残っています）。設定から書き出しておいてください。',
  write: 'この端末に記録を書き込めませんでした（前に保存した記録は残っています）。設定から書き出しておいてください。',
  read: 'この端末に保存した記録を読めないため、上書きしないよう保存を止めています。しばらくしてから再読み込みしてください。',
  verify: '記録を保存できたか確かめられませんでした。設定から書き出しておいてください。',
  verify_read: '記録を保存できたか確かめられませんでした。設定から書き出しておいてください。',
  conflict: 'ほかの画面と同時に保存が重なりました。この画面の記録は残っています。もう一度操作すると保存します。',
  invalid: '記録の形が正しくないため、保存を止めました（前に保存した記録は残っています）。設定から書き出しておいてください。',
  broken: '読めなかった記録を退避できなかったため、この端末への保存を止めています。設定から書き出しておいてください。',
  migrate: '記録を新しい形に移せなかったため、元の記録を守るよう保存を止めています。アプリを更新してから再読み込みしてください。',
  newer: '新しい版の EUCLEA で保存された記録なので、この版では保存しません（元の記録はそのまま）。ページを再読み込みしてアプリを更新してください。',
  serialize: '記録を保存できませんでした。設定から書き出しておいてください。',
};
const BIG = 3e6;   // 保存している記録がこの文字数を超えたら1回知らせる（localStorage は多くのブラウザで約500万文字）
let bigWarned = false;
const lwwOf = (st) => JSON.stringify([st.settings, st.practice, st.graphExprs, st.graph3Exprs, st.graphCExprs, st.graphVExprs]);
function save() {
  const sig = lwwOf(state);
  if (lwwSig !== null && sig !== lwwSig) state.settingsAt = Date.now();
  lwwSig = sig;
  const r = store.save(state);
  // 別のタブが先に保存していた：その記録と合わせた結果を、この画面の記録にも入れる（同じオブジェクトのまま）
  if (r.merged) {
    for (const k of Object.keys(state)) if (!(k in r.merged)) delete state[k];
    for (const k of Object.keys(r.merged)) state[k] = r.merged[k];
    lwwSig = lwwOf(state);   // ほかのタブで変えた設定を、この画面で変えたことにしない
  }
  if (!r.ok && !saveWarned) {   // 黙って失うと気づけないので、1回だけ知らせる
    saveWarned = true; setTimeout(() => toast(SAVE_MSG[r.reason] || SAVE_MSG.serialize), 0);
  }
  if (r.ok) saveWarned = false;
  if (r.ok && r.size > BIG && !bigWarned) { bigWarned = true; setTimeout(() => toast('保存している学習記録が大きくなり、この端末の保存領域の上限に近づいています。設定から書き出しておいてください。'), 0); }
  if (sync && !syncApplying) sync.schedule();
  return r.ok;
}

// ---------- アカウントと同期（js/sync.js を読めないときは、この機能なしで動く）
function initSync() {
  import('./sync.js').then((M) => {
    if (M.FILE_VERSION !== VERSION) showBanner(`<b>古いファイルが混ざっています（v${VERSION}）</b>js/sync.js が更新されていません。リポジトリにzipの中身をすべて上書きアップロードしてください。`);
    if (!M.enabled()) return;
    sync = M.createSync({
      getState: () => state,
      applyState: (merged) => {
        syncApplying = true;
        // 通信している間にこの端末で解いた分を落とさないよう、今の記録ともう一度合わせてから入れる
        merged = mergeState(state, merged);
        for (const k of Object.keys(merged)) state[k] = merged[k];
        save();
        syncApplying = false;
        // 解いている途中でなければ、画面を描き直して新しい記録を見せる
        const tab = (location.hash || '#today').slice(1).split('=')[0];
        if (!session && ['today', 'map', 'settings'].includes(tab) && !document.activeElement?.matches('input, textarea')) route();
      },
      onStatus: (s) => { syncStatus = s; const el = $('#acct'); if (el) drawAccount(); },
    });
    syncStatus = sync.status();
    if ((location.hash || '').startsWith('#settings')) renderSettings();
    if (sync.loggedIn()) sync.syncNow({ auto: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sync.syncNow({ auto: true }); });
    window.addEventListener('online', () => sync.syncNow({ auto: true }));
  }).catch(() => { /* 同期なし */ });
}
// ログイン直後：端末とアカウントの両方に記録があるときだけ、合わせるかを聞く（共用の端末で他人の記録が混ざらないように）
async function firstSyncAfterLogin() {
  let remote = null;
  try { remote = await sync.peek(); } catch { /* 取れなければいつもの同期に任せる */ }
  if (remote && remote.n && hasRecords(state)) {
    const ln = state.log.length, last = remote.last ? new Date(remote.last).toLocaleDateString('ja-JP') : '';
    const k = await choose({ title: 'この端末の記録をアカウントに合わせますか？',
      body: `この端末に解答の記録が ${ln}件、アカウントに ${remote.n}件（最後は ${esc(last)}）あります。`,
      options: [{ key: 'merge', label: '合わせる（両方の記録を残す）', cls: 'primary' },
        { key: 'remote', label: 'アカウントの記録だけを使う（この端末の分は書き出してから消す）' }] });
    if (k === 'remote') {
      download(`EUCLEA-この端末の記録-${dayKey()}.json`, JSON.stringify(makeBackup(state, VERSION), null, 1), 'application/json');
      // 端末の記録を空にしてから同期すると、アカウントの記録だけになる（設定は端末のまま）
      //   fence：ほかのタブに残っている古い記録が、あとで持ち込まれないようにする
      const next = { ...freshState(), settings: state.settings, practice: state.practice, settingsAt: state.settingsAt, graphExprs: state.graphExprs, graph3Exprs: state.graph3Exprs, graphCExprs: state.graphCExprs, graphVExprs: state.graphVExprs };
      const r = store.replace(state, next, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（切り替えていません）`); await sync.logout(); return; }
      state = r.state; lwwSig = null; session = null;
      await sync.syncNow(); toast('アカウントの記録に切り替えました'); route(); return;
    }
    if (!k) { await sync.logout(); toast('ログインを取りやめました'); return; }
  }
  await sync.syncNow(); toast('ログインしました'); route();
}
function drawAccount() {
  const box = $('#acct');
  if (!box) return;
  if (!sync) { box.innerHTML = '<p class="muted" style="margin:0">この版では同期を使えません。</p>'; return; }
  const s = syncStatus || sync.status();
  if (!sync.loggedIn()) {
    box.innerHTML = `
      <p style="margin:0 0 10px">ログインすると、学習記録を複数の端末で使え、サーバーにも保存されます。ログインしなくても、今まで通りこの端末だけで使えます。</p>
      <div id="acct-step1">
        <input class="field-in" type="email" id="acct-email" placeholder="メールアドレス" autocomplete="email" inputmode="email">
        <button class="btn primary block" id="acct-send" style="margin-top:8px">ログイン用のコードを送る</button>
      </div>
      <div id="acct-step2" hidden>
        <p class="muted" style="margin:0 0 6px"><span id="acct-to"></span> に届いたコード（数字）を入れてください（届くまで1分ほどかかることがあります）。</p>
        <input class="field-in code" type="text" id="acct-code" placeholder="123456" inputmode="numeric" autocomplete="one-time-code" maxlength="10">
        <button class="btn primary block" id="acct-verify" style="margin-top:8px">ログイン</button>
        <button class="linkbtn" id="acct-back" style="margin-top:6px">メールアドレスを入れ直す</button>
      </div>
      <p class="acct-err" id="acct-err">${s.error ? esc(s.error) : ''}</p>
      <p class="muted small" style="margin:6px 0 0">保存するのはメールアドレスと学習記録だけです。<a href="privacy.html">プライバシーポリシー</a>・<a href="terms.html">利用規約</a></p>`;
    const err = (m) => { $('#acct-err').textContent = m || ''; };
    $('#acct-send').addEventListener('click', async (ev) => {
      const email = $('#acct-email').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err('メールアドレスを確かめてください。'); return; }
      ev.target.disabled = true; err('');
      try {
        await sync.sendCode(email);
        $('#acct-step1').hidden = true; $('#acct-step2').hidden = false; $('#acct-to').textContent = email;
        $('#acct-code').focus();
      } catch (e) { err(e.message); }
      ev.target.disabled = false;
    });
    $('#acct-email').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#acct-send').click(); });
    $('#acct-code').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#acct-verify').click(); });
    $('#acct-back').addEventListener('click', () => { $('#acct-step1').hidden = false; $('#acct-step2').hidden = true; err(''); });
    $('#acct-verify').addEventListener('click', async (ev) => {
      ev.target.disabled = true; err('');
      try {
        await sync.verify($('#acct-email').value.trim(), $('#acct-code').value, { autoSync: false });
        await firstSyncAfterLogin();
        drawAccount();
      } catch (e) { err(e.message); ev.target.disabled = false; }
    });
    return;
  }
  const when = s.lastSync ? new Date(s.lastSync).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ';
  const label = { syncing: '同期しています…', ok: `最後の同期：${when}`, idle: `最後の同期：${when}`, offline: `オフラインのため同期待ち（最後の同期：${when}）`, error: '同期できませんでした' }[s.status] || '';
  box.innerHTML = `
    <div class="setting" style="padding-top:0"><span><b>${esc(s.email || '')}</b><br><span class="muted small" id="acct-state">${esc(label)}</span></span>
      <button class="btn" id="acct-now" ${s.status === 'syncing' ? 'disabled' : ''}>今すぐ同期</button></div>
    ${s.error && s.status !== 'offline' ? `<p class="acct-err">${esc(s.error)}${s.halted ? '<br>同じ失敗を繰り返さないよう、自動の同期を止めています。対処したら「今すぐ同期」を押してください。' : ''}</p>` : ''}
    <p class="muted small" style="margin:8px 0">この端末の記録とサーバーの記録は、解答の記録を足し合わせ、復習の予定は新しい方を使って合わせます。</p>
    <div class="btn-row" style="margin-top:4px"><button class="btn ghost" id="acct-out">ログアウト</button><button class="btn ghost danger" id="acct-del">退会する</button></div>
    <p class="muted small" style="margin:6px 0 0"><a href="privacy.html">プライバシーポリシー</a>・<a href="terms.html">利用規約</a></p>`;
  $('#acct-now').addEventListener('click', () => sync.syncNow());
  $('#acct-out').addEventListener('click', async () => {
    const k = await choose({ title: 'ログアウト', body: 'サーバーの記録はそのまま残ります。この端末の記録をどうしますか？（家族や学校の共用の端末なら、消すのがおすすめです）',
      options: [{ key: 'keep', label: 'この端末の記録は残してログアウト', cls: 'primary' }, { key: 'wipe', label: 'この端末の記録も消してログアウト' }] });
    if (!k) return;
    const synced = await sync.syncNow();
    // 消す前に、サーバーに送れたことを確かめる（送れていない記録を消さない）
    if (k === 'wipe' && !synced) { toast('サーバーと同期できなかったため、この端末の記録は消していません（ログアウトもしていません）'); drawAccount(); return; }
    await sync.logout();
    if (k === 'wipe') {
      const r = store.replace(state, { ...freshState(), settings: state.settings }, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（この端末の記録は消していません）`); route(); return; }
      state = r.state; lwwSig = null; session = null; clearSavedSession();
    }
    toast(k === 'wipe' ? 'ログアウトし、この端末の記録を消しました' : 'ログアウトしました'); route();
  });
  $('#acct-del').addEventListener('click', async () => {
    if (!confirm('退会すると、アカウントとサーバーに保存した学習記録がすべて消えます（この端末の記録は残ります）。元に戻せません。')) return;
    try { await sync.deleteAccount(); toast('退会しました'); } catch (e) { toast(e.message); }
    drawAccount();
  });
}

// ---------- 表示ユーティリティ ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
function math(el) {
  if (!window.renderMathInElement) { setTimeout(() => math(el), 60); return; }
  window.renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false },
    ],
    throwOnError: false,
  });
}
function tex(el, src, display = false) {
  if (!window.katex) { el.textContent = src; return; }
  window.katex.render(src, el, { throwOnError: false, displayMode: display });
}
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('show'), 1800);
}
function relTime(t) {
  const d = (t - Date.now()) / 86400000;
  if (d <= 0) return '今';
  if (d < 1 / 24) return `${Math.max(1, Math.round(d * 1440))}分後`;
  if (d < 1) return `${Math.round(d * 24)}時間後`;
  return `${Math.round(d)}日後`;
}

const view = $('#view');

// 問題数の表記（計画 v3 §3.4）。「問題数」は出題できる全部（入試問題＋内蔵の練習問題）。内訳が要る所ではこれを使う
function countLabel() {
  const bank = ENTRIES.filter(e => e.kind === 'bank').length, builtin = ENTRIES.length - bank, n = (x) => x.toLocaleString('ja-JP');
  return builtin && bank ? `${n(ENTRIES.length)}問（演習問題 ${n(bank)}・内蔵の練習問題 ${n(builtin)}）` : `${n(ENTRIES.length)}問`;
}

// 切り替えのボタン（難易度・自信・自己採点・想起・テーマ・選択肢など）は、見た目の「選んだ状態」（class="on"）と
// aria-pressed を常にそろえる。各画面のコードは今のまま class だけを変え、ここで一か所で読み上げ用の状態に写す
const PRESSABLE = '.toggles > button, .segment > button, .seg3 > button, .feel > button, button.choice, button.subj';
function syncPressed(el) {
  if (!(el instanceof Element)) return;
  const set = (b) => { const v = String(b.classList.contains('on')); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); };
  if (el.matches(PRESSABLE)) set(el);
  el.querySelectorAll(PRESSABLE).forEach(set);
}
syncPressed(document.body);
new MutationObserver((muts) => {
  for (const m of muts) {
    if (m.type === 'attributes') syncPressed(m.target);
    else m.addedNodes.forEach(syncPressed);
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

let activeGraphs = [];
function clearGraphs() { activeGraphs.forEach(g => g.destroy()); activeGraphs = []; }

// グラフ部品（ツールボタンとスライダー付き）
function mountGraph(host, exprs, { view: bounds, sliders, sketch = false, hidden = false, height, three = false, mode } = {}) {
  if (height) host.style.height = height + 'px';
  let g;
  try { g = three ? new Graph3D(host) : new Graph(host, { mode }); }
  catch (e) { host.innerHTML = `<p class="graph-error">グラフを表示できませんでした：${esc(e.message)}</p>`; throw e; }
  activeGraphs.push(g);
  g.setExpressions(exprs.map((src, i) => ({ src, color: COLORS[i % COLORS.length] })));
  if (bounds) g.setView(bounds);
  if (hidden) g.setRevealed(false);
  if (sketch) g.setSketchMode(true);
  const tools = document.createElement('div');
  tools.className = 'graph-tools';
  tools.innerHTML = `
    <button data-z="in" aria-label="拡大">＋</button>
    <button data-z="out" aria-label="縮小">−</button>
    <button data-z="home" aria-label="表示を戻す"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7 M6 10v10h12V10"/></svg></button>`;
  host.appendChild(tools);
  tools.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.z === 'in') g.zoomBy(1.4);
    if (b.dataset.z === 'out') g.zoomBy(1 / 1.4);
    if (b.dataset.z === 'home') g.resetView();
  });
  if (sliders) renderSliders(sliders, g);
  return g;
}

function renderSliders(box, g, onChange = null) {
  const names = g.paramNames();
  box.innerHTML = names.map(n => {
    const v = g.params[n];
    return `<div class="slider" data-p="${esc(n)}">
      <span class="name">${esc(n)}</span>
      <input type="range" min="-10" max="10" step="0.05" value="${v}" aria-label="${esc(n)} の値">
      <input type="number" step="0.1" value="${+v.toFixed(2)}" aria-label="${esc(n)} の値">
    </div>`;
  }).join('');
  $$('.slider', box).forEach(row => {
    const n = row.dataset.p;
    const [range, num] = $$('input', row);
    range.addEventListener('input', () => { g.setParam(n, +range.value); num.value = (+range.value).toFixed(2); onChange && refreshNotes(); });
    num.addEventListener('change', () => {
      const v = parseFloat(num.value); if (!Number.isFinite(v)) return;
      if (v > +range.max) range.max = Math.ceil(v); if (v < +range.min) range.min = Math.floor(v);
      range.value = v; g.setParam(n, v); onChange && refreshNotes();
    });
  });
  // スライダーを動かしたら、値だけ表示する式（内積など）も更新
  function refreshNotes() {
    const list = box.parentElement && box.parentElement.querySelector('.expr-list');
    if (!list || !g.noteOf) return;
    $$('.expr', list).forEach((row, i) => {
      const err = row.nextElementSibling;
      if (err && err.classList.contains('note')) err.textContent = g.noteOf(g.items[i]) || '';
    });
  }
}

// ---------- ルーティング ----------
let session = null; // { steps, i, results: [], extra }
// 中断した演習：端末の中だけに保存（同期はしない）。答え終えた問題の次から再開する
const SKEY = 'euclea.session.v1';
function saveSession() {
  if (!session) return;
  const cur = session.steps[session.i];
  const answered = cur && session.results.length && session.results[session.results.length - 1].pid === cur.pid;
  const i = session.i + (answered ? 1 : 0);
  try {
    if (i >= session.steps.length) localStorage.removeItem(SKEY);
    else localStorage.setItem(SKEY, JSON.stringify({ steps: session.steps, i, results: session.results, cfg: session.cfg, t: Date.now() }));
  } catch { /* 保存できない環境では再開できないだけ */ }
}
function clearSavedSession() { try { localStorage.removeItem(SKEY); } catch { /* なし */ } }
function savedSession() {
  try {
    const d = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (!d || !Array.isArray(d.steps) || !Number.isInteger(d.i) || d.i >= d.steps.length) return null;
    if (Date.now() - d.t > 14 * 86400000) { clearSavedSession(); return null; }   // 2週間たったら捨てる
    const left = d.steps.slice(d.i).filter(st => st.kind !== 'problem' || entryById.has(st.pid));
    return left.some(st => st.kind === 'problem') ? d : null;
  } catch { return null; }
}

let ready = false;
let greeted = false;
let timer = null;
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
function route() {
  stopTimer();
  if (!ready) { view.innerHTML = '<p class="muted" style="padding:40px 4px">問題データを読み込んでいます…</p>'; return; }
  let tab = (location.hash || '#today').slice(1);
  let arg = '';
  if (tab.includes('=')) { arg = decodeURIComponent(tab.slice(tab.indexOf('=') + 1)); tab = tab.slice(0, tab.indexOf('=')); }
  // 共有リンク：#set=<問題セットID>、#ids=<問題ID,…>（開いたら「今日」に戻してから出題）
  if (tab === 'set' || tab === 'ids') {
    history.replaceState(null, '', '#today');
    if (tab === 'set') openCollection(arg); else openIds(arg.split(',').map(x => x.trim()).filter(Boolean));
    return;
  }
  $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === (['practice', 'search', 'techs', 'tech', 'sets', 'review', 'units', 'kb', 'concept', 'theorem', 'kmap', 'path', 'learn', 'lecture', 'card', 'cards', 'proof'].includes(tab) ? 'today' : tab === 'wb' ? 'graph' : tab)));
  document.body.dataset.tab = tab;
  clearGraphs();
  document.body.classList.remove('immersive');
  window.scrollTo(0, 0);
  $('#bird')?.classList.remove('talk'); // 画面を移ったら吹き出しは閉じる
  if (tab === 'graph') return renderGraphPage();
  if (tab === 'map') return renderMap();
  if (tab === 'settings') return renderSettings();
  if (tab === 'practice') return renderPractice(arg);
  if (tab === 'sets') return renderSets();
  if (tab === 'search') return renderSearch(arg);
  if (tab === 'techs') return renderTechs(arg);
  if (tab === 'tech') return renderTech(arg);
  if (tab === 'kb') return renderKB(arg);
  if (tab === 'concept' || tab === 'theorem') return renderKBRecord(tab, arg);
  if (tab === 'kmap') return renderKMap(arg);
  if (tab === 'path') return renderPath(arg);
  if (tab === 'learn') return renderLearn(arg);
  if (tab === 'lecture') return renderLecture(arg);
  if (tab === 'cards') return renderCards(arg);
  if (tab === 'card') return renderCard(arg);
  if (tab === 'proof') return renderProof(arg);
  if (tab === 'drill') return renderDrillHome(view, drillCtx);
  if (tab === 'wb') return renderWorkbench(view, { ...drillCtx, mountGraph: (host, ex, o) => mountGraph(host, ex, o) }, arg);
  if (tab === 'review') return renderReviewAbout();
  if (tab === 'units') return renderUnits(arg);
  // 結果画面を見たあとに「今日」へ戻ったら、ホームを出す
  if (session && session.shown && !session.steps[session.i]) session = null;
  if (session) return renderStep();
  return renderToday();
}
window.addEventListener('hashchange', route);

// ---------- 問題の確認状況について（全体のお知らせ）
function renderReviewAbout() {
  const all = ENTRIES.filter(e => e.kind === 'bank');
  const c = M_CAT.reviewCounts(all);
  const n = (x) => x.toLocaleString('ja-JP');
  const byCourse = COURSES.map(co => { const keys = new Set(courseFieldKeys(co.id)); const cc = M_CAT.reviewCounts(all.filter(e => keys.has(e.f))); return { co, cc }; });
  view.innerHTML = `<div class="fade-in review-about">
    <div class="kicker">お知らせ</div>
    <h1>問題の確認状況</h1>
    <div class="panel">
      <p style="margin-top:0">EUCLEA の問題は${c.ai === c.total ? 'すべて' : `${n(c.ai)}問が`}AIによって作成されています。${c.adapted ? `そのうち ${n(c.adapted)}問は、大学院入試・Qualifying Exam・演習書などの既存の問題を参考に作り直した類題です（参考元は公開していません）。` : ''}収録している ${n(c.total)}問のうち、<b>人による数学的な正確性・解説の十分性の確認が完了しているのは ${n(c.verified + c.fixed)}問</b>です。</p>
      <p>自動検査（数式が表示できるか・答えの形式・入力用の答えと答えが一致するか）はすべての問題で通っていますが、これは答えや論理が正しいことの確認ではありません。AI による検算も、人による確認とは別に扱っています。</p>
      <p style="margin-bottom:0">問題の画面の「問題の確認状況」で、問題ごとの状態を確かめられます。検索では確認状況で絞り込めます。誤りに気づいたら、問題番号を添えて知らせてください。</p>
    </div>
    <h2>状態の意味</h2>
    <div class="panel"><dl class="rv-dl">
      <dt>公開</dt><dd>アプリで解ける（確認が済んでいることは意味しない）</dd>
      <dt>自動検査を通過</dt><dd>数式の表示・答えの形式・入力用の答えと答えの一致を機械で確かめた</dd>
      <dt>${M_CAT.REVIEW_LABEL.verified}</dt><dd>人が問題文・解答・解説（証明の小問は証明も）を確かめた。確認日・確認者・確認した対象を記録している</dd>
      <dt>${M_CAT.REVIEW_LABEL.fixed}</dt><dd>人の確認で指摘された点を直し、もう一度人が確かめた</dd>
      <dt>${M_CAT.REVIEW_LABEL.fix}</dt><dd>人の確認で直す必要があるとされ、まだ直していない</dd>
      <dt>${M_CAT.REVIEW_LABEL.pending}</dt><dd>人による確認が完了していない（記録のあとで問題が直された場合も、確認し直すまでこの状態に戻る）</dd>
    </dl></div>
    <h2>コースごとの確認状況</h2>
    <div class="panel"><table class="rv-table"><thead><tr><th>コース</th><th>問題</th><th>確認済み</th><th>修正待ち</th><th>確認前</th></tr></thead><tbody>
      ${byCourse.map(({ co, cc }) => `<tr><td>${esc(co.name)}</td><td>${n(cc.total)}</td><td>${n(cc.verified + cc.fixed)}</td><td>${n(cc.fix)}</td><td>${n(cc.pending + cc.partial)}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
}

// ---------- 解法カード（data/techniques.json）と解法の習熟（mastery.js） ----------
let TECH = null;   // 読みこみ後：{ groups, kinds, list, byId, byProblem, manual }
// カードの文章：エスケープして **強調** だけ太字に（数式は math() が描く）
const techText = (s) => esc(s || '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const techName = (id) => { const t = TECH && TECH.byId.get(id); return t ? t.name : id; };
// 推薦の理由に入れる名前（数式を含む名前は $ を外して読める形に）
const plainName = (id) => techName(id).replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2').replace(/\\/g, ''));
const STATUS_CLS = { none: 'st-none', learning: 'st-learning', review: 'st-review', mastered: 'st-mastered' };
const statusChip = (m) => `<span class="chip st ${STATUS_CLS[m.status]}">${STATUS[m.status]}</span>`;
// 解法ごとの「文脈」（別の分野・組み合わせ・補助）。解法カードを読み込んだあと一度だけ作る
const CTX = new Map();
function ctxFor(t) { if (!CTX.has(t.id)) CTX.set(t.id, makeCtx(t, entryById, TECH.byProblem)); return CTX.get(t.id); }
function techM(t) { return techMastery(state, t, entryById, Date.now(), ctxFor(t)); }
function candidates() { return techCandidates(state, TECH.list, entryById, Date.now(), ctxFor); }

function techChipsHTML(pid) {
  const ts = TECH && TECH.byProblem.get(pid);
  if (!ts || !ts.length) return '';
  const src = TECH.manual.has(pid) ? '' : '<span class="muted small" title="問題のタグから自動で結びつけたもの">（自動）</span>';
  return `<div class="tech-chips"><span class="muted small">この問題の解法</span>${ts.map(x => `<a class="chip tech${x.main ? ' main' : ''}" href="#tech=${esc(x.id)}" title="${x.main ? '主な解法' : '補助的に使う解法'}">${techText(techName(x.id))}</a>`).join('')}${src}</div>`;
}
function techHitsHTML(q) {
  if (!TECH || !q) return '';
  const k = q.replace(/\s+/g, '');
  const hits = TECH.list.filter(t => t.name.replace(/\s+/g, '').includes(k) || k.includes(t.name.replace(/[（(].*$/, '').replace(/\s+/g, ''))).slice(0, 3);
  return hits.length ? `<div class="tech-hits">${hits.map(t => `<a class="tech-row" href="#tech=${esc(t.id)}"><b>解法</b><span>${techText(t.name)}</span><span class="muted small">${t.ids.length}問 ›</span></a>`).join('')}</div>` : '';
}
// 解法の問題から出題：選んだ難易度の中で、主な解法の問題を先に、未着手（やさしい順・頻出度の高い順）→ 久しぶりの順
function pickFromIds(ids, { levels = null, size = 8, main = null, pred = null } = {}) {
  const lp = lvPass(levels);
  const ms = main ? new Set(main) : null;
  return ids.map(id => entryById.get(id)).filter(e => e && (!lp || lp(e)) && (!pred || pred(e)))
    .map(e => { const rec = state.problems[e.id]; return { e, key: [rec ? 1 : 0, ms && !ms.has(e.id) ? 1 : 0, rec ? rec.last : e.lv, -(e.v || 2)] }; })
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2] || a.key[3] - b.key[3])
    .slice(0, size).map(x => ({ kind: 'problem', pid: x.e.id }));
}
// ---------- 数学知識体系（概念・定理・知識マップ。docs/design/KNOWLEDGE_BASE_DESIGN.md） ----------
let KB = null;   // { K：索引, usage：概念・定理 → それを使う詳しい解説の問題 }
async function ensureKB() {
  if (KB) return KB;
  const [d, rich] = await Promise.all([loadKB(), loadRich().catch(() => ({}))]);
  const K = indexKB(d);
  KB = { K, usage: richUsage(K, rich) };
  return KB;
}
async function withKB(fn) {
  if (!KB) {
    view.innerHTML = '<p class="muted" style="padding:40px 4px">概念・定理を読み込んでいます…</p>';
    try { await ensureKB(); } catch (e) { view.innerHTML = `<p class="muted" style="padding:40px 4px">概念・定理のデータを読み込めませんでした（${esc(e.message)}）。オフラインで、まだ一度も読み込んでいないときに起きます。</p><a class="btn" href="#today">今日へ</a>`; return; }
    if (!TECH) { try { TECH = await loadTechniques(); } catch { /* 解法カードの名前は ID のまま */ } }
  }
  fn();
}
// 問題の主題（th）は作成の段階で HTML にしてある（一覧は innerHTML にそのまま入れる）。概念・定理・講義・カードは
// 受け取った文字列を esc するので、ここで文字に戻して渡す（二重にエスケープすると「$a&gt;0$」が数式のエラーになる。v0.22 で修正）
const problemTitleText = (p) => { const th = entryById.get(p)?.th; if (!th) return ''; const t = document.createElement('template'); t.innerHTML = th; return t.content.textContent; };
const kbCtx = () => ({ problemTitle: problemTitleText, techName: (t) => (TECH && TECH.byId.get(t) ? TECH.byId.get(t).name.replace(/\*\*/g, '') : t), richUsage: KB.usage });
// ページの中の移動（仮定の番号など）：# リンクを使わない（画面の切り替えと衝突しないように）
function kbJumps(root) {
  root.addEventListener('click', (ev) => {
    const j = ev.target.closest('[data-jump]');
    if (!j) return;
    const t = document.getElementById(j.dataset.jump);
    if (t) { t.scrollIntoView({ behavior: 'smooth', block: /^H[1-6]$/.test(t.tagName) ? 'start' : 'center' }); t.classList.add('rx-flash'); setTimeout(() => t.classList.remove('rx-flash'), 1200); }
  });
}
function renderKB(q = '') {
  if (!KB) return withKB(() => renderKB(q));
  view.innerHTML = kbIndexHTML(KB.K, { query: q });
  math(view);
  $('#kbform').addEventListener('submit', (ev) => { ev.preventDefault(); location.hash = '#kb=' + encodeURIComponent($('#kbq').value.trim()); });
}
// 学習経路：7 段階を 1 つずつ表示（前へ・次へ、段階の一覧から選ぶ）
function renderPath(id) {
  if (!KB) return withKB(() => renderPath(id));
  const r = KB.K.resolve(id);
  if (!r) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その概念・定理は見つかりません。</p><a class="btn" href="#kb">概念・定理の一覧へ</a>'; return; }
  if (r.id !== id) history.replaceState(null, '', `#path=${encodeURIComponent(r.id)}`);
  view.innerHTML = learningPathHTML(KB.K, r.id, { ...kbCtx(), level: (p) => entryById.get(p)?.lv });   // 難易度が無ければ undefined（数を作らない。学習経路では「難易度なし」として最後に置く）
  document.title = `${r.name}の学習経路｜EUCLEA`;
  math(view);
  const show = (i) => {
    view.querySelectorAll('.kb-stage').forEach((s, k) => { s.hidden = k !== i; });
    view.querySelectorAll('.kb-stage-t').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
    view.querySelector(`#kb-stage-${i} h2`)?.scrollIntoView({ block: 'nearest' });
  };
  view.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-stage]'); if (b) show(Number(b.dataset.stage)); });
}
function renderKBRecord(tab, id) {
  if (!KB) return withKB(() => renderKBRecord(tab, id));
  const r = KB.K.resolve(id);
  if (!r) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その概念・定理は見つかりません。</p><a class="btn" href="#kb">概念・定理の一覧へ</a>'; return; }
  if (r.id !== id || (tab === 'concept') !== (r.type === 'concept')) { history.replaceState(null, '', kbHref(r)); }   // 旧 ID・種類の違うハッシュは今のページへ
  view.innerHTML = recordPageHTML(KB.K, r.id, kbCtx());
  document.title = `${r.name}｜EUCLEA`;
  math(view);
  kbJumps(view);
  // 図・グラフの中の動かせる教材（リッチ解説と同じ部品）
  for (const host of view.querySelectorAll('.rx-int')) {
    const f = (r.figures || []).find(x => x.id === host.dataset.block);
    if (f) mountWidget(host.querySelector('.rx-int-body'), f, r.objects || {}, { math, tex });
  }
}
// ---------- 学ぶ：講義・学習カード・証明の練習（docs/design/LEARNING_SYSTEM_DESIGN.md §12・§18）
//   データは知識体系（data/kb.json）と講義・練習（data/learn.json）。定義・定理の本文は知識体系のものをそのまま出す
let LEARN = null;   // { d：data/learn.json, lectures：ID → 講義, proofs：ID → 練習, L：相互参照 }
async function withLearn(fn) {
  if (!LEARN || !KB) {
    view.innerHTML = '<p class="muted" style="padding:40px 4px">講義・学習カードを読み込んでいます…</p>';
    try {
      await ensureKB();
      const d = await M_CAT.loadLearn();
      const lectures = new Map(Object.entries(d.lectures || {})), proofs = new Map(Object.entries(d.proofs || {}));
      const L = M_LINKS.buildLinks({ kb: KB.K, lectures, proofs });
      // 単元の名前（data/units.json。読めなければ単元 ID のまま）
      let units = {};
      try { units = (await M_CAT.loadUnits()).fields || {}; } catch { /* 単元名なしで続ける */ }
      LEARN = { d, lectures, proofs, L, units };
    } catch (e) { view.innerHTML = `<p class="muted" style="padding:40px 4px">講義・学習カードのデータを読み込めませんでした（${esc(e.message)}）。オフラインで、まだ一度も読み込んでいないときに起きます。</p><a class="btn" href="#today">今日へ</a>`; return; }
  }
  fn();
}
const fieldNameOf = (k) => FIELDS.find(f => f.key === k)?.name || k;
const unitsOfField = (f) => ((LEARN && LEARN.units[f]) || []).map(([id, name]) => ({ id, name }));
function unitNameOf(u) { const x = unitsOfField(u.split('.')[0]).find(y => y.id === u); return x ? x.name : u; }
const learnCtx = () => ({
  K: KB.K, proofs: LEARN.proofs, fieldName: fieldNameOf, unitName: unitNameOf,
  problemTitle: problemTitleText,
  lectureTitle: (l) => LEARN.lectures.get(l)?.title || l,
  chapterOf: (l) => { for (const f of Object.values((LEARN.d.index || {}).fields || {})) for (const c of f.chapters || []) if (c.lectures.includes(l)) return c; return null; },
  inbound: (id, kinds) => M_LINKS.inboundOf(LEARN.L, id, kinds),
  proofsFor: (id) => [...LEARN.proofs.values()].filter(p => p.theorem === id).map(p => ({ id: p.id, title: p.title, formatName: M_PROOFS.PROOF_FORMATS[p.format] })),
});
const cardIdsOfField = (k) => [...KB.K.all, ...KB.K.comparisons.values(), ...[...KB.K.items.values()].filter(x => !x.inline)].filter(r => (r.fields || []).includes(k)).map(r => r.id);
const cardsOfField = (k) => cardIdsOfField(k).length;
// v0.21（Phase 6）：分野の進み具合（問題・講義・カード・練習の 4 種を別々に）
const progressOf = (k) => M_REC.fieldProgress(state, { problemIds: ENTRIES.filter(e => e.f === k).map(e => e.id), lectureIds: [...LEARN.lectures.values()].filter(l => l.field === k).map(l => l.id), cardIds: cardIdsOfField(k), proofIds: [...LEARN.proofs.values()].filter(p => p.field === k).map(p => p.id) });
// ブックマークした講義・カード・練習（学ぶの入口に並べる）
const markedLearn = () => M_REC.markedIds(state).map(id => {
  if (LEARN.lectures.has(id)) return { id, href: `#lecture=${encodeURIComponent(id)}`, kind: '講義', name: LEARN.lectures.get(id).title };
  if (LEARN.proofs.has(id)) return { id, href: `#proof=${encodeURIComponent(id)}`, kind: '証明の練習', name: LEARN.proofs.get(id).title };
  const r = KB.K.resolveAny(id); return r ? { id, href: M_CARDS.cardHref(id), kind: '学習カード', name: M_CARDS.cardName(KB.K, r) } : null;
}).filter(Boolean);
// 学ぶ画面の★ボタン：押したら記録して、ボタンの表示を変える
function bindMark(root, id) {
  const b = root.querySelector('[data-mark]');
  if (!b) return;
  b.addEventListener('click', () => {
    const on = M_REC.toggleMark(state, id); save();
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.textContent = `${on ? '★' : '☆'} ブックマーク`;
  });
}
function renderLearn(field = '') {
  if (!LEARN || !KB) return withLearn(() => renderLearn(field));
  const ctx = learnCtx();
  if (!field) {
    const keys = new Set([...Object.keys((LEARN.d.index || {}).fields || {}), ...[...LEARN.proofs.values()].map(p => p.field), ...KB.K.all.flatMap(r => r.fields || [])]);
    const fields = FIELDS.filter(f => keys.has(f.key)).map(f => ({ key: f.key, name: f.name, lectures: [...LEARN.lectures.values()].filter(l => l.field === f.key).length, cards: cardsOfField(f.key), proofs: [...LEARN.proofs.values()].filter(p => p.field === f.key).length }))
      .sort((a, b) => (b.lectures + b.proofs) - (a.lectures + a.proofs));
    view.innerHTML = M_LECT.learnHomeHTML({ fields, marks: markedLearn(), kdue: Object.keys(state.kcards || {}).filter(id => M_REC.kcardDue(state, id)).length });
    document.title = '学ぶ｜EUCLEA';
    return;
  }
  const order = new Map(KB.K.all.map((r, i) => [r.id, i]));
  view.innerHTML = M_LECT.learnFieldHTML(field, { index: LEARN.d.index, lectures: LEARN.lectures, proofs: LEARN.proofs, cardCount: cardsOfField(field), fieldName: fieldNameOf, unitName: unitNameOf,
    progressHTML: M_REC.progressHTML(progressOf(field)), lectureRec: (id) => (state.lectures || {})[id] || null, proofDone: (id) => M_REC.proofHistory(state, id).length > 0,
    theoremName: (id) => (KB.K.resolve(id) || {}).name || id, theoremOrder: (id) => order.get(id) ?? 1e9 });
  document.title = `${fieldNameOf(field)}を学ぶ｜EUCLEA`;
}
function renderLecture(id) {
  if (!LEARN || !KB) return withLearn(() => renderLecture(id));
  const doc = LEARN.lectures.get(id);
  if (!doc) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その講義は見つかりません。</p><a class="btn" href="#learn">学ぶへ</a>'; return; }
  view.innerHTML = M_LECT.lectureHTML(doc, learnCtx());
  document.title = `${doc.title}｜EUCLEA`;
  math(view);
  // 操作はこのページの要素にだけ付ける（view は画面の間で使い回すので、view に付けると別の画面に残る）
  const root = view.querySelector('.lx-page');
  kbJumps(root);
  // v0.21：講義の記録（開いた時刻・読んだ位置・読み終えた印・理解度チェック）。前回の位置があれば「続きから」
  const prev = (state.lectures || {})[id] ? { ...state.lectures[id] } : null;
  M_REC.lectureOpen(state, id); save();
  const h1 = root.querySelector('h1');
  if (h1) h1.insertAdjacentHTML('afterend', `<p class="rc-bar">${M_REC.markButtonHTML(M_REC.isMarked(state, id))}${prev && prev.pos && root.querySelector('#' + CSS.escape(prev.pos)) ? ` <button type="button" class="btn small" data-resume>前回の続き（${esc(root.querySelector('#' + CSS.escape(prev.pos)).textContent.trim())}）から</button>` : ''}</p>`);
  bindMark(root, id);
  root.insertAdjacentHTML('beforeend', `<div class="rc-done"><button type="button" class="btn ${state.lectures[id].done ? '' : 'primary'}" data-done aria-pressed="${state.lectures[id].done}">${state.lectures[id].done ? '読み終えた（印を外す）' : '読み終えた'}</button></div>`);
  let posTimer = null;
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => {
    if (!document.contains(root)) { io.disconnect(); return; }
    const seen = ents.filter(e => e.isIntersecting).map(e => e.target.id).filter(Boolean);
    if (!seen.length) return;
    if (posTimer) clearTimeout(posTimer);
    posTimer = setTimeout(() => { if (document.contains(root)) { M_REC.lecturePos(state, id, seen[seen.length - 1]); save(); } }, 800);
  }, { rootMargin: '0px 0px -60% 0px' }) : null;
  if (io) root.querySelectorAll('h2[id], h3[id]').forEach(h => io.observe(h));
  for (const host of root.querySelectorAll('.rx-int')) {
    const b = doc.blocks.find(x => x.id === host.dataset.block);
    if (b && b.type === 'tool') mountWidget(host.querySelector('.rx-int-body'), { id: b.id, type: 'interactive', widget: b.tool.widget, config: b.tool.config }, doc.objects || {}, { math, tex });
  }
  root.addEventListener('click', (ev) => {
    const k = ev.target.closest('button.rx-kbref[data-kb]');
    if (k) { location.hash = M_CARDS.cardHref(k.dataset.kb); return; }
    if (ev.target.closest('[data-resume]')) { const h = root.querySelector('#' + CSS.escape(prev.pos)); if (h) h.scrollIntoView({ block: 'start' }); return; }
    const dn = ev.target.closest('[data-done]');
    if (dn) {
      const on = !state.lectures[id].done; M_REC.lectureDone(state, id, on); save();
      dn.classList.toggle('primary', !on); dn.setAttribute('aria-pressed', String(on)); dn.textContent = on ? '読み終えた（印を外す）' : '読み終えた';
      return;
    }
    const g = ev.target.closest('[data-check-go]');
    if (g) {
      const box = g.closest('[data-check]'), b = doc.blocks.find(x => x.id === box.dataset.check), out = box.querySelector('.lx-check-r');
      let verdict = null;
      if (b.kind === 'choice') {
        const sel = box.querySelector('input[type=radio]:checked');
        if (!sel) { out.innerHTML = '<p class="small muted">選択肢を選んでください。</p>'; return; }
        verdict = Number(sel.value) === b.answer;
      } else if (b.kind === 'input') {
        const text = box.querySelector('input[type=text]').value;
        if (!text.trim()) { out.innerHTML = '<p class="small muted">答えを入力してください。</p>'; return; }
        const r = checkField(parseSpec(String(b.answer)).parts[0].fields[0], { mode: 'plain', text });
        verdict = r.ok === true ? true : r.ok === false ? false : null;
        if (r.error && r.ok !== true) out.dataset.err = r.error;
      }
      const gv = verdict === true ? 1 : verdict === false ? 0 : b.kind === 'self' ? 2 : null;
      if (gv !== null) { M_REC.lectureCheck(state, id, b.id, gv); save(); }
      out.innerHTML = M_LECT.checkFeedbackHTML(doc, b, verdict) + (out.dataset.err && verdict !== true ? `<p class="small muted">${esc(out.dataset.err)}</p>` : '');
      delete out.dataset.err;
      math(out);
      return;
    }
    const t = ev.target.closest('[data-tool]');
    if (t) {
      const b = doc.blocks.find(x => x.id === t.dataset.tool);
      const mode = { graph2d: '2d', graph3d: '3d', complex: 'complex' }[b && b.tool.engine];
      if (mode) { state.graphMode = mode; state[GKEYS[mode]] = b.tool.exprs.map(src => ({ src })); save(); location.hash = '#graph'; }
    }
  });
}
function renderCards(field) {
  if (!LEARN || !KB) return withLearn(() => renderCards(field));
  view.innerHTML = M_CARDS.cardListHTML(KB.K, field, { fieldName: fieldNameOf, units: unitsOfField(field) });
  document.title = `学習カード・${fieldNameOf(field)}｜EUCLEA`;
  // v0.21：想起を確かめる時期のカードに印（問題の復習とは別に数える）
  const due = cardIdsOfField(field).filter(id => M_REC.kcardDue(state, id));
  for (const a of view.querySelectorAll('a[href^="#card="]')) {
    const cid = decodeURIComponent(a.getAttribute('href').slice(6));
    if (due.includes(cid)) a.insertAdjacentHTML('beforeend', '<span class="rc-due">確かめる時期</span>');
    else if ((state.kcards || {})[cid]) a.insertAdjacentHTML('beforeend', '<span class="rc-seen">確かめた</span>');
  }
  const h1 = view.querySelector('h1');
  if (h1 && due.length) h1.insertAdjacentHTML('afterend', `<p class="rc-bar"><b>思い出せるか確かめる時期のカードが ${due.length} 枚あります。</b></p>`);
  math(view);
}
function renderCard(id) {
  if (!LEARN || !KB) return withLearn(() => renderCard(id));
  const r = KB.K.resolveAny(id);
  if (!r) { view.innerHTML = '<p class="muted" style="padding:40px 4px">そのカードは見つかりません。</p><a class="btn" href="#learn">学ぶへ</a>'; return; }
  const fields = r.fields || (r.parent && KB.K.resolve(r.parent)?.fields) || [];
  view.innerHTML = M_CARDS.cardPageHTML(KB.K, r.id, { ...learnCtx(), back: fields[0] ? `#cards=${encodeURIComponent(fields[0])}` : '#learn', backLabel: fields[0] ? `${fieldNameOf(fields[0])}の学習カード` : '学ぶ' });
  document.title = `${M_CARDS.cardName(KB.K, r)}｜EUCLEA`;
  // v0.21：ブックマークと、想起の確認（学習カードの間隔反復）
  const h1 = view.querySelector('h1');
  if (h1) h1.insertAdjacentHTML('afterend', `<p class="rc-bar">${M_REC.markButtonHTML(M_REC.isMarked(state, r.id))}</p>`);
  const drawRecall = () => {
    const old = view.querySelector('.rc-recall'); if (old) old.remove();
    const host = view.querySelector('.lx-card-page');   // 操作は view ではなくページの要素に付ける（画面をまたいで残らないように）
    host.insertAdjacentHTML('beforeend', M_REC.recallHTML((state.kcards || {})[r.id] || null, { due: M_REC.kcardDue(state, r.id), next: M_REC.kcardNext(state, r.id) }));
  };
  drawRecall();
  bindMark(view.querySelector('.lx-card-page'), r.id);
  view.querySelector('.lx-card-page').addEventListener('click', (ev) => {
    const gb = ev.target.closest('[data-kgrade]');
    if (!gb) return;
    M_REC.kcardReview(state, r.id, Number(gb.dataset.kgrade)); save();
    drawRecall();
    const d = new Date(M_REC.kcardNext(state, r.id));
    view.querySelector('.rc-recall-r').textContent = `記録しました。次に確かめるのは ${d.getMonth() + 1}月${d.getDate()}日ごろです。`;
  });
  math(view);
}
function renderProof(id) {
  if (!LEARN || !KB) return withLearn(() => renderProof(id));
  const p = LEARN.proofs.get(id);
  if (!p || !KB.K.resolve(p.theorem)) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その練習は見つかりません。</p><a class="btn" href="#learn">学ぶへ</a>'; return; }
  const K = KB.K, kt = (s) => M_KBV.kbText(s, K);
  view.innerHTML = `<a class="back" href="#learn=${encodeURIComponent(p.field)}">‹ ${esc(fieldNameOf(p.field))}を学ぶ</a>` + M_PROOFS.proofExerciseHTML(p, K, { kbText: kt, reviewBadge: M_KBV.reviewBadge(p) });
  document.title = `${p.title}｜EUCLEA`;
  math(view);
  const root = view.querySelector('.pf-page'), list = root.querySelector('.pf-order');
  // v0.21：ブックマークと、これまでの記録
  const hist = () => { const h = M_REC.proofHistory(state, p.id); return h.length ? `これまで ${h.length} 回・最高 ${Math.round(Math.max(...h.map(x => x.score)) * 100)}%${p.format === 'write' ? '（自己採点）' : ''}` : 'まだ取り組んでいません'; };
  root.querySelector('h1').insertAdjacentHTML('afterend', `<p class="rc-bar">${M_REC.markButtonHTML(M_REC.isMarked(state, p.id))} <span class="small muted rc-hist">${esc(hist())}</span></p>`);
  bindMark(root, p.id);
  root.addEventListener('click', (ev) => {
    const mv = ev.target.closest('[data-move]');
    if (mv && list) {
      const li = mv.closest('li'), d = Number(mv.dataset.move);
      if (d < 0 && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      if (d > 0 && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      mv.focus();
      root.querySelector('.pf-result').innerHTML = '';
      return;
    }
    if (ev.target.closest('[data-hint]')) { const h = root.querySelector('.pf-hints'); h.hidden = !h.hidden; return; }
    if (ev.target.closest('[data-reveal]')) {   // 自力で記述：要点を見せて、自己採点のボタンを出す
      root.querySelector('.pf-points').hidden = false; ev.target.closest('[data-reveal]').hidden = true;
      root.querySelector('[data-grade]').hidden = false; math(root.querySelector('.pf-points'));
      return;
    }
    if (ev.target.closest('[data-grade]')) {
      let res;
      if (p.format === 'order') res = M_PROOFS.gradeOrder(p, K, [...list.querySelectorAll('li')].map(li => li.dataset.step));
      else if (p.format === 'justify') res = M_PROOFS.gradeJustify(p, K, Object.fromEntries([...root.querySelectorAll('fieldset[data-target]')].map(f => [f.dataset.target, f.querySelector('input:checked')?.value || null])));
      else if (p.format === 'blank') res = M_PROOFS.gradeBlank(p, K, Object.fromEntries([...root.querySelectorAll('[data-blank]')].map(i => [Number(i.dataset.blank), i.value])));
      else if (p.format === 'write') res = M_PROOFS.gradeWrite(p, K, [...root.querySelectorAll('.pf-points input:checked')].map(i => i.value));
      else res = M_PROOFS.gradeHypothesis(p, K, [...root.querySelectorAll('.pf-multi input:checked')].map(i => i.value));
      const out = root.querySelector('.pf-result');
      M_REC.proofRecord(state, p, res); save();
      root.querySelector('.rc-hist').textContent = hist();
      out.innerHTML = M_PROOFS.proofResultHTML(p, K, res, { kbText: kt });
      math(out);
    }
  });
}
function renderKMap(arg = '') {
  if (!KB) return withKB(() => renderKMap(arg));
  const K = KB.K, sel = mapIds(K, arg);
  if (!sel.ids.length) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その概念・定理は見つかりません。</p><a class="btn" href="#kmap">知識マップへ</a>'; return; }
  const viewTab = (v) => { const a = [`view:${v}`, ...(v !== 'areas' && sel.focus ? [sel.focus] : []), ...(v !== 'areas' && sel.area ? [`area:${sel.area}`] : [])].join(','); return `<a class="chip${sel.view === v ? ' on' : ''}" href="#kmap=${a}"${sel.view === v ? ' aria-current="page"' : ''}>${esc(MAP_VIEWS[v])}</a>`; };
  const areaTab = (a, label) => { const on = (sel.area || '') === a && !sel.focus; return `<a class="chip${on ? ' on' : ''}" href="#kmap=view:${sel.view === 'areas' ? 'learn' : sel.view}${a ? ',area:' + a : ''}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`; };
  let fig, list;
  if (sel.view === 'areas') {
    const m = areaMapSVG(K);
    fig = m.svg;
    list = `<table class="kb-atable"><caption class="small muted">分野ごとの項目数と、分野をまたぐ依存（学ぶ順）の本数</caption><thead><tr><th scope="col">分野</th><th scope="col">概念</th><th scope="col">定理</th><th scope="col">分野の中の依存</th></tr></thead><tbody>${M_KB.AREAS.map(a => `<tr><th scope="row"><a href="#kmap=view:learn,area:${a.key}">${esc(a.name)}</a></th><td>${m.count[a.key].concepts}</td><td>${m.count[a.key].theorems}</td><td>${m.count[a.key].inner}</td></tr>`).join('')}</tbody></table>
      <ul class="kbm-list">${m.cross.map(e => `<li>${esc(M_KB.AREA_NAME[e.to])} は ${esc(M_KB.AREA_NAME[e.from])} の項目を ${e.n} 回前提にする</li>`).join('')}</ul>`;
  } else {
    const m = knowledgeMapSVG(K, sel.ids, { focus: sel.focus, view: sel.view });
    fig = m.svg;
    list = `<ol class="kbm-list">${m.layers.flat().map(id => {
      const r = K.byId.get(id);
      const dep = m.edges.filter(e => e.from === id).map(e => K.byId.get(e.to));
      return `<li><a href="${kbHref(r)}">${esc(r.name)}</a> <span class="muted small">${kbKind(r)}</span>${dep.length ? `<span class="small">　← ${dep.map(x => esc(x.name)).join('、')}</span>` : ''}</li>`;
    }).join('')}</ol>`;
  }
  view.innerHTML = `<div class="fade-in kb-page kb-mappage">
    <a class="back" href="#kb">‹ 概念・定理の一覧</a>
    <div class="kicker">数学の知識体系</div>
    <h1>知識マップ：${esc(MAP_VIEWS[sel.view])}${sel.focus ? `（${esc(sel.title)}）` : sel.area ? `（${esc(sel.title)}）` : ''}</h1>
    <p class="sub">${sel.view === 'areas' ? '分野ごとの項目数と、分野をまたぐ依存。分野を押すとその分野の学ぶ順の図へ。' : `${esc(M_KB.GRAPHS[sel.view].note)}から作った図。上が前提、下がそれに依存するもの。${sel.focus ? 'この項目の前提をさかのぼった全体と、これを直接使うもの。' : ''}枠を押すとそのページへ。`}</p>
    <p class="chips kb-views" aria-label="図の種類">${['learn', 'math', 'proof', 'areas'].map(viewTab).join('')}</p>
    ${sel.view === 'areas' ? '' : `<p class="chips kb-areas" aria-label="分野">${areaTab('', 'すべて')}${M_KB.AREAS.map(a => areaTab(a.key, a.name)).join('')}</p>`}
    ${mapLegendHTML(sel.view)}
    <div class="kbm-wrap" tabindex="0" aria-label="知識マップ（横に動かせます）">${fig}</div>
    ${sel.view === 'learn' ? '<p class="small muted">関連（related）・特殊な場合・利用する定理の線は、この図では省いています。各ページの「関係」に一覧があります。</p>' : ''}
    <h2>文字の一覧${sel.view === 'areas' ? '' : '（上の図と同じ順。← の右は前提）'}</h2>
    ${list}
  </div>`;
  const f = view.querySelector('.kbm-n.focus');
  if (f) { const w = view.querySelector('.kbm-wrap'); const r = f.getBBox(); w.scrollLeft = Math.max(0, r.x + r.width / 2 - w.clientWidth / 2); w.scrollTop = Math.max(0, r.y - 80); }
}
// 演習の画面に重ねて出す説明（画面は移らない。全体のページは新しいタブ）
function openKBSheet(id, opener) {
  let wrap = document.getElementById('kbsheet');
  const show = (html) => {
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'kbsheet'; wrap.className = 'kb-sheet-wrap';
      wrap.innerHTML = '<div class="kb-sheet" role="dialog" aria-modal="true" aria-labelledby="kbsheet-t"><button type="button" class="kb-close btn small" aria-label="閉じる">閉じる</button><div class="kb-sheet-body"></div></div>';
      document.body.appendChild(wrap);
      const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); if (opener && opener.isConnected) opener.focus(); };
      const onKey = (ev) => {
        if (ev.key === 'Escape') return close();
        if (ev.key !== 'Tab') return;
        // 開いている間は、フォーカスを説明の中にとどめる
        const fs = [...wrap.querySelectorAll('button, a[href]')];
        if (!fs.length) return;
        const first = fs[0], last = fs[fs.length - 1];
        if (ev.shiftKey && (document.activeElement === first || !wrap.contains(document.activeElement))) { ev.preventDefault(); last.focus(); }
        else if (!ev.shiftKey && (document.activeElement === last || !wrap.contains(document.activeElement))) { ev.preventDefault(); first.focus(); }
      };
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('click', (ev) => {
        if (ev.target === wrap || ev.target.closest('.kb-close')) return close();
        const k = ev.target.closest('button[data-kb]');
        if (k) openKBSheet(k.dataset.kb, opener);
      });
    }
    const body = wrap.querySelector('.kb-sheet-body');
    body.innerHTML = html;
    math(body);
    wrap.querySelector('.kb-close').focus();
  };
  ensureKB().then(({ K }) => show(kbSummaryHTML(K, id) || '<p class="muted">この概念・定理の説明はまだありません。</p>'))
    .catch(() => show('<p class="muted">概念・定理のデータを読み込めませんでした（オフラインで、まだ一度も読み込んでいないときなど）。</p>'));
}

async function withTech(fn) {
  if (!TECH) {
    view.innerHTML = '<p class="muted" style="padding:40px 4px">解法カードを読み込んでいます…</p>';
    try { TECH = await loadTechniques(); } catch (e) { view.innerHTML = `<p class="muted" style="padding:40px 4px">解法カードを読み込めませんでした（${esc(e.message)}）。</p>`; return; }
  }
  fn();
}

function renderTechs(q = '') {
  if (!TECH) return withTech(() => renderTechs(q));
  const k = q.trim();
  const match = (t) => !k || (t.name + t.summary).includes(k);
  const kindName = Object.fromEntries(TECH.kinds.map(x => [x.id, x.name]));
  view.innerHTML = `
    <div class="fade-in">
      <a class="back" href="#today">‹ 今日</a>
      <h1>解法から選ぶ</h1>
      <p class="sub">大学数学・検定の解法・技法 ${TECH.list.length}枚。カードには考え方の要点・使う場面・注意点と、その解法を使う問題があります。</p>
      <p><a class="btn small" href="#kb">概念・定理の一覧</a> <a class="btn small" href="#kmap">知識マップ</a></p>
      <form class="search" id="tform" role="search"><input id="tq" type="search" placeholder="解法を探す（例：留数定理、対角化、優収束定理）" value="${esc(k)}" aria-label="解法を探す"><button class="btn">探す</button></form>
      ${TECH.groups.map(g => {
        const ts = TECH.list.filter(t => t.group === g.id && match(t));
        if (!ts.length) return '';
        return `<h2>${esc(g.name)}</h2><div class="tech-list">${ts.map(t => {
          const m = techM(t);
          return `<a class="tech-row" href="#tech=${esc(t.id)}"><span class="nm">${techText(t.name)}<span class="muted small kind">${esc(kindName[t.kind] || '')}</span></span><span class="small">${m.status === 'none' ? `<span class="muted">${t.ids.length}問</span>` : statusChip(m)}</span></a>`;
        }).join('')}</div>`;
      }).join('') || '<p class="muted">見つかりませんでした。</p>'}
    </div>`;
  math(view);
  $('#tform').addEventListener('submit', (ev) => { ev.preventDefault(); location.hash = '#techs=' + encodeURIComponent($('#tq').value.trim()); });
}

function renderTech(id) {
  if (!TECH) return withTech(() => renderTech(id));
  const t = TECH.byId.get(id);
  if (!t) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その解法カードは見つかりません。</p><a class="btn" href="#techs">解法の一覧へ</a>'; return; }
  if (t.id !== id) { history.replaceState(null, '', '#tech=' + t.id); }   // 旧 ID は今の ID へ
  const pr = state.practice;
  const group = (TECH.groups.find(g => g.id === t.group) || {}).name || '';
  const kind = (TECH.kinds.find(k => k.id === t.kind) || {}).name || '';
  const m = techM(t);
  const mainSet = new Set(t.main);
  // 難易度ごと（大学数学の 0〜4 と検定の 易・標準・難 は別の組）
  const gk = (e) => (courseById(courseOfField(e.f)).exam ? 'x' : 'u') + e.lv;
  const byLv = {};
  for (const pid of t.ids) { const e = entryById.get(pid); if (e) (byLv[gk(e)] = byLv[gk(e)] || []).push(e); }
  for (const lv in byLv) byLv[lv].sort((a, b) => mainSet.has(b.id) - mainSet.has(a.id));
  const link = (x) => { const u = TECH.byId.get(x); return u ? `<a class="chip tech" href="#tech=${esc(u.id)}">${techText(u.name)}</a>` : ''; };
  // 関係：前提（必須・推奨）、発展（この解法を前提にする解法）、別のアプローチ・組み合わせ（向きなし）、データ上よく一緒に結びつく解法
  const others = TECH.list.filter(u => u.id !== t.id);
  const next = others.filter(u => u.pre.includes(t.id) || u.rec.includes(t.id)).map(u => u.id);
  const alt = [...new Set([...t.alt, ...others.filter(u => u.alt.includes(t.id)).map(u => u.id)])];
  const rel = [...new Set([...t.rel, ...others.filter(u => u.rel.includes(t.id)).map(u => u.id)])].filter(x => !alt.includes(x) && !t.pre.includes(x) && !t.rec.includes(x) && !next.includes(x));
  const shown = new Set([...t.pre, ...t.rec, ...next, ...alt, ...rel]);
  const withData = t.with.filter(([x]) => !shown.has(x));
  const relRow = (label, ids, note = '') => ids.length ? `<dt>${label}</dt><dd class="chips">${ids.map(link).join('')}${note}</dd>` : '';
  const cx = ctxFor(t);
  const inLv = pickFromIds(t.ids, { levels: LVP(), size: pr.size, main: t.main });
  // 違う文脈：その解法の問題が最も多い分野以外・他の解法と組み合わせる問題（データから判定できるものだけ）
  // 転用を確かめる問題：推薦（今日の演習）と同じ定義（mastery.js の transferTargets）
  const tSet = new Set(transferTargets(state, t, cx, m));
  const transfer = m.transfer.stage === 'none' ? pickFromIds([...tSet], { levels: LVP(), size: pr.size }) : [];
  const due = new Set(dueEntries(state).map(e => e.id));
  const dueHere = t.ids.filter(x => due.has(x));
  const checks = masterChecklist(m);
  view.innerHTML = `
    <div class="fade-in tech-page">
      <a class="back" href="#techs">‹ 解法の一覧</a>
      <div class="kicker">${esc(group)}・${esc(kind)}</div>
      <h1>${techText(t.name)}</h1>
      <p class="lead">${techText(t.summary)}</p>
      <dl class="tech-dl">
        <dt>核心</dt><dd>${techText(t.essence)}</dd>
        <dt>使う場面</dt><dd>${techText(t.when)}</dd>
        <dt>着眼点</dt><dd>${techText(t.cue)}</dd>
        ${t.caution ? `<dt>注意点</dt><dd>${techText(t.caution)}</dd>` : ''}
      </dl>
      ${t.reviewed ? '' : '<p class="muted small">このカードの説明は、まだ人による確認を受けていません。</p>'}
      ${t.pre.length + t.rec.length + next.length + alt.length + rel.length + withData.length ? `
      <h2>解法の位置づけ</h2>
      <dl class="tech-dl rel">
        ${relRow('必須の前提', t.pre)}
        ${relRow('先に学ぶとよい', t.rec)}
        ${relRow('発展', next)}
        ${relRow('別のアプローチ', alt)}
        ${relRow('組み合わせて使う', rel)}
        ${relRow('同じ問題によく出る', withData.map(([x]) => x), '<span class="muted small">（結びつく問題の重なりから）</span>')}
      </dl>` : ''}
      <h2>あなたの習熟</h2>
      <div class="panel">
        <p style="margin:0">${statusChip(m)}　${m.n ? `${t.ids.length}問のうち ${m.n}問を解いた・最後に完答 ${m.full.length}問${m.score != null ? `・得意度 ${Math.round(m.score * 100)}` : ''}` : `${t.ids.length}問のうち、まだ1問も解いていません。`}</p>
        ${m.status === 'review' ? `<p class="small" style="margin:6px 0 0">${m.lapses.length ? `一度完答した問題を最近解けませんでした（${m.lapses.length}問）。` : m.twoMiss ? 'この解法の問題が2回続けて完答できませんでした。' : '完答できない問題が多くなっています。'}要点を読み直してから、もう一度解いてください。</p>` : ''}
        ${m.n ? recallBreakdownHTML(m) : ''}
        ${m.full.length ? transferHTML(m, cx) : ''}
        ${dueHere.length ? `<p class="muted small" style="margin:6px 0 0">復習の時期が来ている問題：${dueHere.length}問</p>` : ''}
        ${m.status !== 'none' && m.status !== 'mastered' ? `<details class="checks"><summary>「習得」までの基準</summary><ul>${checks.map(c => `<li class="${c.ok ? 'ok' : ''}">${c.ok ? '✓' : '・'} ${esc(c.label)}<span class="muted">（いま ${c.now}）</span></li>`).join('')}</ul></details>` : ''}
        <div class="btn-row">
          <button class="btn primary" id="tgo" ${inLv.length ? '' : 'disabled'}>この解法の問題を解く ${inLv.length}問</button>
          ${m.wrong.length ? `<button class="btn" id="twrong">完答できなかった問題 ${Math.min(m.wrong.length, 20)}問</button>` : ''}
          ${transfer.length ? `<button class="btn" id="ttransfer">違う文脈で使う ${transfer.length}問</button>` : ''}
        </div>
        <p class="muted small" style="margin:8px 0 0">「出題の設定」の難易度（大学数学：${pr.levels.map(l => LEVELS[l]).join('・') || 'なし'}／検定：${pr.examLevels.map(l => EXAM_LEVELS[l]).join('・') || 'なし'}）の中から、この解法を主に使う問題を、まだ解いていないものからやさしい順に出します。ここから解いた結果は「解法を知らされて解いた」として記録し、習得の判定では区別します。</p>
      </div>
      <h2>この解法を使う問題</h2>
      <p class="muted small" style="margin:-4px 0 6px">主に使う ${t.main.length}問・補助的に使う ${t.ids.length - t.main.length}問。${TECH.manual.size ? '' : '問題のタグから自動で結びつけています。'}</p>
      ${Object.keys(byLv).length ? Object.keys(byLv).sort().map(lv => {
        const es = byLv[lv];
        const solvedN = es.filter(e => state.problems[e.id]).length;
        return `<details class="tech-lv">
          <summary><span class="chip lv${es[0].lv}">${lv[0] === 'x' ? '検定・' : ''}${levelNameOf(es[0].lv, es[0].f)}</span> ${es.length}問<span class="muted small">（解いた ${solvedN}）</span><button class="btn small" data-lv="${lv}">解く</button></summary>
          <div class="results">${es.slice(0, 60).map(e => resRow(e, mainSet.has(e.id) ? '' : '補助')).join('')}</div>
          ${es.length > 60 ? `<p class="muted small">ほか ${es.length - 60}問（「解く」ではすべてから選びます）</p>` : ''}
        </details>`;
      }).join('') : '<p class="muted">この解法に結びついた問題はまだありません。</p>'}
    </div>`;
  math(view);
  const go = (steps) => { if (steps.length) startSession(steps.map(s => ({ ...s, why: `解法「${plainName(t.id)}」の練習` })), { tech: t.id, size: steps.length }); };
  $('#tgo').addEventListener('click', () => go(inLv));
  $('#twrong')?.addEventListener('click', () => go(m.wrong.slice(0, 20).map(pid => ({ kind: 'problem', pid }))));
  $('#ttransfer')?.addEventListener('click', () => { if (transfer.length) startSession(transfer.map(s => ({ ...s, why: transferWhy(cx, s.pid, plainName(t.id)) })), { tech: t.id, size: transfer.length }); });
  $$('.tech-lv summary .btn').forEach(b => b.addEventListener('click', (ev) => {
    ev.preventDefault();
    const k = b.dataset.lv;
    go(pickFromIds(t.ids, { pred: (e) => gk(e) === k, size: pr.size, main: t.main }));
  }));
  $$('.tech-page .res-row').forEach(b => b.addEventListener('click', () => openIds([b.dataset.pid])));
}

// 想起の内訳（解法カード）。答えていない回は「未回答」として別に数える
function recallBreakdownHTML(m) {
  const rows = [
    ['解法を知らされずに完答', m.solo.length, '「浮かばなかった」と答えた問題を除く'],
    ['想起を確認（浮かんで完答）', m.recalled.length, '本人の回答'],
    ['浮かばなかったが完答', m.noRecall.length, '別の方法で解けた可能性'],
    ['浮かんだが完答できず', m.missed.length, '実行（計算・場合分け）で崩れた'],
    ['想起は未回答', m.unanswered.length, '成功にも失敗にも数えない'],
  ].filter(([, n]) => n);
  if (!rows.length) return '';
  return `<table class="recall-table">${rows.map(([l, n, note]) => `<tr><th>${l}</th><td>${n}問</td><td class="muted">${note}</td></tr>`).join('')}</table>`;
}
// 転用の段階と根拠（代理の指標であることを明記）
function transferHTML(m, cx) {
  const t = m.transfer;
  const kinds = t.kinds.map(k => TRANSFER_KIND[k]).join('・');
  const msg = {
    unavailable: 'この解法の収録問題は文脈が1種類なので、転用は判定できません（習得の条件から外しています）。',
    none: '違う2つの文脈の問題を、解法を知らされずに完答した記録がまだありません。力が足りないという意味ではなく、まだ確かめていないということです。',
    candidate: `違う文脈（${kinds}）の問題で完答しています。問題の分類からの判断で、その解法を実際に使ったかは確認していません。`,
    recalled: `違う文脈（${kinds}）の問題で完答し、その問題で解法が浮かんだという回答もあります。問題の分類と本人の回答からの判断です。`,
  }[t.stage];
  return `<p class="small" style="margin:6px 0 0"><b>違う文脈：${TRANSFER[t.stage]}</b>　${msg}</p>${m.retention === 'unknown' && m.full.length ? '<p class="small muted" style="margin:4px 0 0">今も覚えているか：問題ごとの復習の記録がない古い記録だけなので、確認できません（習得の条件を満たしません）。</p>' : ''}`;
}

// 定着度の「次にやること」：記録から当てはまる規則を上から3つまで。各規則の根拠をそのまま文にする
let NEXT_ACTS = [];
function nextActions() {
  const acts = [];
  const n = state.log.length;
  if (n < 10) return [{ text: `まだ判定に使える記録が少ないため（${n}回）、得意・苦手や解法の習熟は保留しています。あと${10 - n}問ほど解くと判定が始まります。`, label: '今日の演習へ', href: '#today' }];
  const now = Date.now(), cut = now - 14 * 86400000;
  const recent = state.log.filter(l => l.t >= cut), before = state.log.filter(l => l.t < cut);
  const rate = (ls) => ls.filter(l => l.g >= 3).length / ls.length;
  const lastOf = new Map(); for (const l of state.log) lastOf.set(l.p, l);
  if (recent.length >= 10 && before.length >= 10 && rate(recent) - rate(before) <= -0.15) {
    const ids = [...lastOf.values()].filter(l => l.t >= cut && l.g < 3 && entryById.has(l.p)).map(l => l.p).slice(-8);
    if (ids.length) acts.push({ text: `直近2週間の完答率（${Math.round(rate(recent) * 100)}%）が、それ以前（${Math.round(rate(before) * 100)}%）より下がっています。`, label: `最近完答できなかった問題を解き直す ${ids.length}問`, steps: ids.map(pid => ({ kind: 'problem', pid, why: '最近完答できなかった問題の解き直し' })) });
  }
  const due = dueEntries(state).length;
  if (due > 2 * state.practice.size) acts.push({ text: `復習の時期が来た問題が ${due}問たまっています。今日の演習では新しい問題の枠を残すため、一部しか出しません。`, label: '復習だけ解く', review: true });
  if (TECH) {
    const cand = candidates();
    const rv = cand.review[0];
    if (rv) {
      const steps = pickFromIds(rv.main, { size: state.practice.size, main: rv.main }).map(s => ({ ...s, why: `要復習の解法「${plainName(rv.id)}」の問題` }));
      acts.push({ text: `解法「${techName(rv.id)}」が要復習です（${STATUS_REASON(cand.ms.get(rv.id))}）。`, label: 'この解法の問題をやさしい順に', steps, tech: rv.id, card: rv.id });
    }
    const tr = cand.transfer.find(t => cand.ms.get(t.id).full.length >= 3);
    if (tr) acts.push({ text: `解法「${techName(tr.id)}」は ${cand.ms.get(tr.id).full.length}問完答していますが、転用（違う文脈の問題で、解法を知らされずに完答）はまだ確認できていません。今日の演習で、そうした問題を混ぜて出します。`, label: '今日の演習へ', href: '#today', card: tr.id });
    const nr = TECH.list.find(t => cand.ms.get(t.id).noRecall.length >= 2);
    if (nr) acts.push({ text: `解法「${techName(nr.id)}」は、解けても解法が浮かばなかった問題が ${cand.ms.get(nr.id).noRecall.length}問あります。カードの「着眼点」を読んでおくと、問題を見たときに浮かびやすくなります。`, label: '解法カードを開く', href: '#tech=' + nr.id });
    const fr = cand.fresh[0];
    if (fr && !acts.length) acts.push({ text: `まだ学んでいない解法のうち「${techName(fr.id)}」から始めるのがおすすめです（必須の前提を学び始めていて、問題が多い解法）。`, label: '解法カードを開く', href: '#tech=' + fr.id });
  }
  if (!acts.length) acts.push({ text: '今のところ、特に手当てが必要な点は見つかっていません。今日の演習を続けてください。', label: '今日の演習へ', href: '#today' });
  return acts.slice(0, 3);
}
function STATUS_REASON(m) {
  return m.lapses.length ? '一度完答した問題を最近解けなかった' : m.twoMiss ? '2回続けて完答できなかった' : '完答できない問題が多い';
}
function nextActionsHTML() {
  if (!NEXT_ACTS.length) return '';
  return `<div class="next-acts"><h2 style="margin-top:0">次にやること</h2>${NEXT_ACTS.map((a, i) => `<div class="next-act"><p>${techText(a.text)}</p>${a.href ? `<a class="btn small" href="${esc(a.href)}">${esc(a.label)}</a>` : `<button class="btn small primary" data-act="${i}">${esc(a.label)}</button>`}${a.card ? ` <a class="small" href="#tech=${esc(a.card)}">解法カード ›</a>` : ''}</div>`).join('')}</div>`;
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('.next-act [data-act]');
  if (!b) return;
  const a = NEXT_ACTS[+b.dataset.act];
  if (!a) return;
  if (a.review) { const steps = pickReview(state, { size: state.practice.size }); if (steps.length) startSession(steps, { review: true, size: state.practice.size }); return; }
  if (a.steps && a.steps.length) startSession(a.steps, a.tech ? { tech: a.tech, size: a.steps.length } : { size: a.steps.length });
});

// 定着度：解法の習熟（状態ごとの数・分類ごと・要復習の解法・次に学ぶとよい解法）
function techStrengthHTML() {
  if (!TECH) return '';
  const cand = candidates();
  const cnt = { mastered: 0, learning: 0, review: 0, none: 0 };
  for (const m of cand.ms.values()) cnt[m.status]++;
  const touched = TECH.list.length - cnt.none;
  const row = (t, extra = '') => `<a class="tech-row" href="#tech=${esc(t.id)}"><span class="nm">${techText(t.name)}</span><span class="small">${extra}</span></a>`;
  return `
    <h2>解法の習熟</h2>
    <div class="panel">
      ${touched ? `
      <div class="st-counts">${['mastered', 'learning', 'review', 'none'].map(k => `<div class="${STATUS_CLS[k]}"><b>${cnt[k]}</b><span>${STATUS[k]}</span></div>`).join('')}</div>
      <table class="st-table"><thead><tr><th></th><th>習得</th><th>学習中</th><th>要復習</th><th>未学習</th></tr></thead><tbody>
        ${TECH.groups.map(g => { const ts = TECH.list.filter(t => t.group === g.id); const c = { mastered: 0, learning: 0, review: 0, none: 0 }; ts.forEach(t => c[cand.ms.get(t.id).status]++); return `<tr><th>${esc(g.name)}</th>${['mastered', 'learning', 'review', 'none'].map(k => `<td class="${c[k] && k !== 'none' ? STATUS_CLS[k] : 'muted'}">${c[k]}</td>`).join('')}</tr>`; }).join('')}
      </tbody></table>
      ${cand.review.length ? `<h3>要復習の解法</h3><div class="tech-list">${cand.review.slice(0, 5).map(t => row(t, statusChip(cand.ms.get(t.id)))).join('')}</div>` : ''}
      ${cand.fresh.length ? `<h3>次に学ぶとよい解法</h3><p class="muted small" style="margin:0 0 4px">まだ学んでいない解法のうち、必須の前提を学び始めているもの（問題の多い順）。</p><div class="tech-list">${cand.fresh.slice(0, 3).map(t => row(t, `<span class="muted">${t.main.length}問</span>`)).join('')}</div>` : ''}
      ` : `<p class="muted" style="margin:0">解いた問題に結びつく解法ごとに、未学習・学習中・要復習・習得を判定します。</p>`}
      <details class="checks"><summary>判定の基準</summary><ul>
        <li><b>習得</b>：完答 ${MASTER.full}問以上・解法を知らされずに完答 ${MASTER.solo}問以上（「浮かばなかった」と答えた問題を除く）・転用（違う2つの文脈で知らされずに完答）・3日以上あけて同じ問題をもう一度完答・得意度 ${Math.round(MASTER.score * 100)} 以上・完答した問題のどれかがまだ解き直しの時期になっていない（問題ごとの復習の記録がない古い記録だけでは確認できないので満たしません）。想起の質問に答えていない回は、想起の成功にも失敗にも数えません</li>
        <li><b>転用</b>の「違う文脈」は、問題データから分かる代理の指標（その解法の主な分野以外の問題か、ほかの解法も結びつく問題か）で、その解法を実際に使ったことを確かめたものではありません。「異なる文脈の問題で完答」は、応用力が身についたという判定ではありません</li>
        <li><b>要復習</b>：3問以上解いて得意度 50 未満、一度完答した問題を直近30日に解けなかった、または最後の2回が続けて完答でない</li>
        <li><b>学習中</b>：解いたことがあり、上のどちらでもない</li>
      </ul><p class="muted small">問題ごとの復習（いつもう一度解くか）は、これとは別に問題ごとの記録で決めています。</p></details>
      <a class="btn ghost block" href="#techs" style="margin-top:10px">解法の一覧へ</a>
    </div>`;
}

// ---------- 今日 ----------
function levelToolbar(pr, onChange) {
  // 今のコースの難易度（大学数学は5段階、検定は 易・標準・難）
  const exam = !!curCourse().exam, names = exam ? EXAM_LEVELS : LEVELS, prop = exam ? 'examLevels' : 'levels';
  return {
    html: `<div class="toolbar">
        <div class="toggles" id="lv">${Object.entries(names).map(([k, v]) => `<button class="tog lv${k} ${pr[prop].includes(+k) ? 'on' : ''}" data-l="${k}">${v}</button>`).join('')}</div>
        <select id="tsize" aria-label="問題数">${[4, 6, 8, 10, 15, 20].map(k => `<option value="${k}" ${k === pr.size ? 'selected' : ''}>${k}問</option>`).join('')}</select>
      </div>`,
    bind() {
      $$('#lv .tog').forEach(b => b.addEventListener('click', () => {
        const k = +b.dataset.l, set = new Set(pr[prop]);
        if (set.has(k) && set.size === 1) { toast('難易度は1つ以上選んでください'); return; }
        set.has(k) ? set.delete(k) : set.add(k);
        pr[prop] = [...set].sort((x, y) => x - y); save(); onChange();
      }));
      $('#tsize').addEventListener('change', (e) => { pr.size = +e.target.value; save(); onChange(); });
    },
  };
}

// 今日の演習：復習（scheduler）＋解法の習熟（mastery.js）＋苦手分野＋新しい問題。解法カードを読み込む前は解法の部分なし
function todayPlan(pr, weak) {
  const tech = TECH ? { ...candidates(), name: plainName, transferWhy: (id, pid) => transferWhy(ctxFor(TECH.byId.get(id)), pid, plainName(id)) } : null;
  return pickToday(state, { levels: LVP(), fields: curFields(), size: pr.size, weak: weak ? weak.f.key : null, weakName: weak ? weak.f.name : '', tech });
}
function planSummary(plan) {
  const c = plan.count;
  return [c.due ? `復習 ${c.due}問` : '', c.tech ? `要復習の解法 ${c.tech}問` : '', c.new ? `新しい解法 ${c.new}問` : '',
    c.transfer ? `違う文脈の問題 ${c.transfer}問` : '', c.weak ? `苦手分野 ${c.weak}問` : '', c.fresh ? `新しい問題 ${c.fresh}問` : ''].filter(Boolean).join('・')
    + (plan.short ? `（${plan.short.text}）` : '');
}
const COURSE_BLURB = {
  univ: '大学数学の全分野から、分野を混ぜて出します。',
  suken1: '数検1級の1次・2次と同じ形式で、分野を混ぜて出します。',
  stat: '統計検定2級・準1級・1級の範囲から、本番に近い形式で出します。',
  actuary: 'アクチュアリー1次の5科目から、本番に近い形式で出します。',
};
// 科目の表示名（数I → 数学I、融合 → 融合問題）
const subjLabel = (name) => name;
// 選んだ難易度の要約：続いていれば「基礎〜入試基礎」、全部なら「全難易度」
// コースに合わせる：大学数学は LEVELS（5段階）、検定は EXAM_LEVELS（易・標準・難）
function levelsLabel(exam = !!curCourse().exam, levels = exam ? state.practice.examLevels : state.practice.levels) {
  const N = exam ? EXAM_LEVELS : LEVELS;
  const ls = [...levels].sort((x, y) => x - y);
  if (ls.length === Object.keys(N).length) return '全難易度';
  if (ls.length === 1) return N[ls[0]];
  const run = ls.every((v, i) => !i || v === ls[i - 1] + 1);
  return run ? `${N[ls[0]]}〜${N[ls.at(-1)]}` : ls.map(k => N[k]).join('・');
}

// 出題の設定（難易度・問題数）を下から出すシートで変える。保存先は今と同じ practice.levels・practice.size
function openLevelSheet(onChange) {
  const pr = state.practice;
  const opener = document.activeElement;
  const el = document.createElement('div');
  el.className = 'c-sheet';
  el.innerHTML = `<div class="c-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lvsheet-t">
    <div class="sheet-head"><b id="lvsheet-t">出題の設定</b><button class="c-btn c-btn--ghost" id="lvdone">閉じる</button></div>
    <div class="sheet-body" id="lvsheet"></div></div>`;
  document.body.appendChild(el);
  const draw = () => {
    const bar = levelToolbar(pr, () => { draw(); onChange(); });
    $('#lvsheet').innerHTML = `<p class="sheet-label">難易度（${esc(curCourse().name)}・複数選べます）</p>${bar.html}
      <p class="sheet-note">今日の演習・全分野ランダム・分野から選ぶ演習に使います。いまの範囲：<b>${levelsLabel()}・${pr.size}問</b>（${pool({ fields: curFields(), levels: LVP() }).length}問から）</p>`;
    bar.bind();
  };
  draw();
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); if (opener && document.contains(opener)) opener.focus(); else $('#lvopen')?.focus(); };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', (ev) => { if (ev.target === el) close(); });
  $('#lvdone', el).addEventListener('click', close);
  $('#lv button', el)?.focus();
}

function renderToday() {
  const pr = state.practice;
  const course = curCourse(), cf = curFields();
  const due = dueEntries(state, { fields: cf }).length;
  const marked = markedIds();
  const tabs = courseTabs(renderToday);
  const today = dayKey();
  const doneN = state.log.filter(l => dayKey(l.t) === today).length;
  const goal = pr.size;
  const resume = savedSession();
  const weak = weakestField(cf);
  // 今日の演習の中身をここで決め、ボタンの説明と実際の出題を一致させる
  if (!TECH) loadTechniques().then(t => { TECH = t; if ((location.hash || '#today') === '#today' && !session) renderToday(); }).catch(() => {});
  const plan = todayPlan(pr, weak);
  const firstRun = !state.log.length && !resume;   // 初めて：説明と「まず8問」だけを大きく出す
  const planText = planSummary(plan);
  const solved = (list) => list.filter(e => state.problems[e.id]).length;
  const row = (attrs, title, desc = '', count = '') => `<button class="c-row" ${attrs}><span class="c-row__body"><span class="c-row__title">${title}</span>${desc ? `<span class="c-row__desc">${desc}</span>` : ''}</span>${count ? `<span class="c-row__count">${count}</span>` : ''}<span class="c-row__chev" aria-hidden="true">›</span></button>`;
  // 今日の演習のカード。初めての人は「まず8問」が主役なので、問題を探すの下に置く（最初の画面で吹き出しに隠れないように）
  const todayCard = `
      <section class="today-card${firstRun ? ' is-sub' : ''}" aria-label="今日の演習">
        <button class="${firstRun ? 'hero alt' : 'hero'}" id="todaygo" ${plan.steps.length ? '' : 'disabled'}>
          <b>今日の演習を始める</b>
          <span>${planText || '今は出題できる問題がありません'}。${COURSE_BLURB[course.id] || ''}どの解法を使うかを見抜く練習になります。</span>
        </button>
        <button class="lv-summary" id="lvopen" aria-haspopup="dialog"><span>出題の設定：<b>${levelsLabel()}・${pr.size}問</b></span><span class="lv-summary__go">変更 ›</span></button>
      </section>
`;
  view.innerHTML = `
    <div class="fade-in home">
      <div class="home-head">
        <h1 class="home-h1">今日</h1>
        ${firstRun ? '' : `<div class="goal" aria-label="今日の進み具合">
          <span><b>${doneN}</b> / ${goal}問${doneN >= goal ? '　目標達成' : ''}${due ? `<span class="goal-due">・復習待ち ${due}問</span>` : ''}</span>
          <span class="bar"><div style="width:${Math.min(100, Math.round(doneN / Math.max(1, goal) * 100))}%"></div></span>
        </div>`}
      </div>
      ${tabs.html}
      ${firstRun ? `<div class="panel first-run">
        <p style="margin:0;line-height:1.8"><b>EUCLEA は、大学数学・数学検定1級・統計検定・アクチュアリー試験の問題を解きながら「解法」（考え方の型）を身につけるアプリです。</b>解いた結果から、問題ごとに解き直す時期と、解法ごとの身につき具合を記録し、次に解く問題を選びます。上のタブでコースを選べます。</p>
        <button class="hero" id="firstgo" style="margin-top:12px"><b>まず8問解いてみる</b><span>${course.exam ? `${esc(course.name)}の易しめ〜標準の問題` : '基礎〜演習の問題'}を、分野を混ぜて出します。紙と鉛筆を用意してください。</span></button>
        <p class="muted small" style="margin:8px 0 0">慣れてきたら、「出題の設定」で難易度と問題数を変えられます。解法の一覧は「解法から選ぶ」から見られます。</p>
      </div>` : ''}
      ${firstRun ? '' : todayCard}
      ${resume ? `<div class="resume-row">
        <button class="c-row resume" id="resume"><span class="c-row__body"><span class="c-row__title">前回の続き</span><span class="c-row__desc">全${resume.steps.length}問の ${resume.i + 1}問目から再開します</span></span><span class="c-row__chev" aria-hidden="true">›</span></button>
        <button class="linkbtn" id="dropresume">続きを破棄</button>
      </div>` : ''}
      ${firstRun ? '' : `<div class="c-list home-list">
        ${due ? row('id="review"', `復習待ち ${due}問`, '解き直す時期が来た問題だけを解く') : `<div class="c-row is-empty"><span class="c-row__body"><span class="c-row__title">復習待ちはありません</span></span></div>`}
        ${weak ? row('id="weakgo"', `苦手な分野：${esc(weak.f.name)}`, `得意度 ${Math.round(weak.score * 100)}・${weak.n}問の結果${weak.n < 10 ? '・暫定' : ''}。この分野だけ演習する`) : ''}
      </div>`}
      <form class="search home-search" id="sform" role="search">
        <input type="search" id="sq" placeholder="問題を探す（番号・語。例：留数、シロー、AN-04-005）" enterkeyhint="search" autocomplete="off" aria-label="問題を探す">
        <button class="btn" type="submit">検索</button>
      </form>
      ${firstRun ? todayCard : ''}
      <div class="c-section"><h2 class="c-section__title">分野から選ぶ</h2><a class="c-section__more" href="#practice" id="pick">組み合わせて選ぶ ›</a></div>
      <div class="subj-grid">${subjectsWithFields(course.id).map(sub => {
        const list = pool({ fields: sub.fields.map(f => f.key), levels: LVP() }), d = solved(list);
        return `<a class="subj-cell" href="#practice=${encodeURIComponent(sub.name)}" data-s="${esc(sub.name)}">
          <b>${esc(subjLabel(sub.name))}</b><span class="ct">${d} / ${list.length}</span>
          <span class="bar"><div style="width:${list.length ? Math.round(d / list.length * 100) : 0}%"></div></span></a>`;
      }).join('')}</div>
      <div class="c-list home-list" style="margin-top:12px">
        <a class="c-row" href="#learn" id="learnlink"><span class="c-row__body"><span class="c-row__title">講義・学習カード・証明の練習</span><span class="c-row__desc">理論を読み、定義・定理を確かめ、証明を組み立てる（試作）${(() => { const n = Object.keys(state.kcards || {}).filter(id => M_REC.kcardDue(state, id)).length; return n ? `<br><b>思い出せるか確かめる時期の学習カード ${n} 枚</b>` : ''; })()}</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
        <a class="c-row" href="#techs" id="techlink"><span class="c-row__body"><span class="c-row__title">解法から選ぶ</span><span class="c-row__desc">考え方の型${TECH ? ` ${TECH.list.length}枚` : ''}と、身につき具合</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
      </div>
      <div class="c-section"><h2 class="c-section__title">その他</h2></div>
      <div class="c-list home-list">
        ${marked.length ? row('id="bmset"', `★ ブックマーク ${marked.length}問`) : ''}
        <a class="c-row" href="#sets" id="setslink"><span class="c-row__body"><span class="c-row__title">問題セット</span><span class="c-row__desc" id="setsdesc">決まった問題を順に解く</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
        ${row('id="random"', course.exam ? 'このコースをランダム' : '全分野ランダム', `${esc(course.short || course.name)}・${levelsLabel()}から${pr.size}問`)}
        <a class="c-row" href="#review" id="rvlink"><span class="c-row__body"><span class="c-row__title">問題の確認状況</span><span class="c-row__desc">人による数学的確認 ${(() => { const c = M_CAT.reviewCounts(ENTRIES.filter(e => e.kind === 'bank')); return `済み ${(c.verified + c.fixed).toLocaleString('ja-JP')} / ${c.total.toLocaleString('ja-JP')}問`; })()}</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
      </div>
      <details class="howto">
        <summary>このアプリの学び方</summary>
        <ol style="margin:0;padding-left:1.2em">
          <li><strong>紙に解いてから答え合わせ。</strong>解説を読む前に自力で考える方が、記憶に残ります。</li>
          <li><strong>ヒントは答えを出さない。</strong>詰まったら「考え方」だけを見られます。</li>
          <li><strong>答え合わせの前に自信度を選ぶ。</strong>「わかったつもり」とのズレを定着度ページで見られます。</li>
          <li><strong>証明は要点で自己採点。</strong>値が決まる小問は自動採点、証明・説明は解答の骨子と見比べて自分で採点します。</li>
          <li><strong>忘れかけた頃に復習。</strong>解けなかった問題・自信なく正解した問題ほど早く、解けた問題は間をあけて復習に出します。</li>
        </ol>
      </details>
    </div>`;
  tabs.bind();
  if (!greeted) { greeted = true; setTimeout(() => birdSay(birdMessage('greet'), { sound: false }), 700); }
  const go = (fields) => {
    const cfg = { fields, levels: LVP(), size: pr.size };
    const st = pickPractice(state, cfg);
    if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
  };
  $('#random').addEventListener('click', () => go(cf));
  $('#todaygo').addEventListener('click', () => {
    if (plan.steps.length) startSession(plan.steps, { today: true, levels: LVP(), fields: cf, size: pr.size }); else toast('今は出題できる問題がありません');
  });
  $('#lvopen').addEventListener('click', () => openLevelSheet(renderToday));
  $('#resume')?.addEventListener('click', () => resumeSession(resume));
  $('#firstgo')?.addEventListener('click', () => {
    const lv = { univ: [0, 1, 2], exam: [1, 2] };
    const steps = pickPractice(state, { fields: cf, levels: lv, size: 8 }).map(s => ({ ...s, why: course.exam ? 'はじめての演習（易〜標準）' : 'はじめての演習（基礎〜演習）' }));
    if (steps.length) startSession(steps, { fields: cf, levels: lv, size: 8 });
  });
  $('#dropresume')?.addEventListener('click', () => { if (confirm('中断した演習の続きを破棄しますか？（解いた記録は残ります）')) { clearSavedSession(); renderToday(); } });
  $('#weakgo')?.addEventListener('click', () => go([weak.f.key]));
  $('#sform').addEventListener('submit', (ev) => { ev.preventDefault(); const q = $('#sq').value.trim(); if (q) location.hash = '#search=' + encodeURIComponent(q); });
  $('#review')?.addEventListener('click', () => {
    const st = pickReview(state, { fields: cf, size: pr.size });
    if (st.length) startSession(st, { review: true, fields: cf, size: pr.size });
  });
  // ブックマーク：混ぜて最大30問（交互練習になるように、付けた順ではなく混ぜる）
  $('#bmset')?.addEventListener('click', () => openIds(shuffle(marked).slice(0, 30)));
  // 問題セットの行：セットの数と、途中まで解いたセットの数
  if (M_CAT.loadCollections) M_CAT.loadCollections().then(cols => {
    const d = $('#setsdesc'); if (!d || !cols.length) return;
    const going = cols.filter(c => { const k = M_CAT.collectionProgress(state, c); return k > 0 && k < c.items.length; }).length;
    d.textContent = `${cols.length}セット${going ? `・続きから ${going}セット` : ''}`;
  }).catch(() => {});
}

// 問題セットの一覧（#sets）。ホームから1つ深い所に移した（中身・共有リンク #set= の動きは今のまま）
function renderSets() {
  view.innerHTML = `<div class="fade-in">
    <a class="back-link" href="#today">‹ 今日</a>
    <h1>問題セット</h1>
    <p class="sub">決まった問題を順に解きます。途中でやめても、次は続きから出します。</p>
    <div id="sets"><p class="muted">読み込んでいます…</p></div>
  </div>`;
  drawSets();
}

// ---------- 問題セット・共有リンク・検索 ----------
const shareURL = (frag) => location.href.split('#')[0] + '#' + frag;
async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); toast('リンクをコピーしました'); }
  catch { toast(url); }
}
async function drawSets() {
  const box = $('#sets');
  if (!box || !M_CAT.loadCollections) return;
  // EUCLEA：今のコースの問題セットだけ（先頭の問題の分野で判定）
  const cols = (await M_CAT.loadCollections()).filter(c => { const e = c.items.length && entryById.get(c.items[0].id); return e && courseOfField(e.f) === state.practice.course; });
  if (!cols.length || !document.body.contains(box)) return;
  box.innerHTML = `${cols.map(c => {
    const done = M_CAT.collectionProgress(state, c), n = c.items.length;
    return `<div class="set-card">
      <button class="set-main" data-set="${esc(c.id)}">
        <span class="set-head"><b>${esc(c.title)}</b><span class="ct">${done} / ${n}問</span></span>
        ${c.description ? `<span class="muted set-desc">${esc(c.description)}</span>` : ''}
        <span class="bar"><div style="width:${Math.round(done / n * 100)}%"></div></span>
      </button>
      <div class="set-foot"><span class="set-go">${done >= n ? 'もう一周 ›' : done ? '続きから ›' : '始める ›'}</span><button class="linkbtn" data-share="${esc(c.id)}">リンクをコピー</button></div>
    </div>`;
  }).join('')}`;
  $$('[data-set]', box).forEach(b => b.addEventListener('click', () => openCollection(b.dataset.set)));
  $$('.set-go', box).forEach(x => x.addEventListener('click', () => openCollection(x.closest('.set-card').querySelector('[data-set]').dataset.set)));
  $$('[data-share]', box).forEach(b => b.addEventListener('click', () => copyLink(shareURL('set=' + b.dataset.share))));
}
async function openCollection(id) {
  const col = (await M_CAT.loadCollections()).find(c => c.id === id);
  if (!col) { toast('この問題セットは見つかりません'); route(); return; }
  const steps = M_CAT.pickCollection(state, col, state.practice.size);
  startSession(steps, { collection: id, size: state.practice.size });
}
function resRow(e, note = '') {
  const f = fieldByKey[e.f] || {};
  return `<button class="res-row" data-pid="${esc(e.id)}">
        <span class="nm">${e.th || esc(e.id)}${note ? `<span class="muted small note">${esc(note)}</span>` : ''}</span>
        <span class="muted small"><span class="rid">${esc(e.id)}</span>　${esc(f.subject || '')}・${esc(f.name || '')}　<span class="chip lv${e.lv}">${levelNameOf(e.lv, e.f)}</span>${valueChip(e)} ${reviewTag(e)}${state.problems[e.id] ? '　✓ 解いた' : ''}${(e.tg || []).length ? '　' + e.tg.slice(0, 3).map(esc).join('・') : ''}</span>
      </button>`;
}
function openIds(ids) {
  const ok = ids.filter(id => entryById.has(id)).slice(0, 50);
  if (!ok.length) { toast('リンクの問題が見つかりません'); route(); return; }
  startSession(ok.map(pid => ({ kind: 'problem', pid })), { ids: ok, size: ok.length });
}
let searchShown = 30;
// 検索結果の並べ方（関連度＝検索の順。同じ値どうしは関連度の順のまま）
const SORTS = { rel: '関連度', freq: '頻出度', easy: 'やさしい', hard: '難しい' };
const sortKey = () => (SORTS[state.practice.sort] ? state.practice.sort : 'rel');
// 学習状態での絞り込み：未着手・間違えた（最後の結果が完答でない）・復習待ち・ブックマーク
const SFILTERS = { all: 'すべて', fresh: '未着手', wrong: '間違えた', due: '復習待ち', marked: 'ブックマーク' };
const sfilterKey = () => (SFILTERS[state.practice.sfilter] ? state.practice.sfilter : 'all');
// 確認状況での絞り込み（人が確認済み＝人による数学的確認済み・修正確認済み）
const RFILTERS = { all: '確認状況：すべて', verified: '人が確認済み', pending: '人による確認前', fix: '修正待ち' };
const rfilterKey = () => (RFILTERS[state.practice.srv] ? state.practice.srv : 'all');
function reviewFilter(res) {
  const k = rfilterKey();
  if (k === 'all') return res;
  if (k === 'verified') return res.filter(e => M_CAT.isHumanVerified(e));
  if (k === 'fix') return res.filter(e => M_CAT.reviewOf(e) === 'fix');
  return res.filter(e => ['pending', 'partial'].includes(M_CAT.reviewOf(e)));
}
function filterResults(res) {
  res = reviewFilter(res);
  const k = sfilterKey();
  if (k === 'all') return res;
  if (k === 'fresh') return res.filter(e => !state.problems[e.id]);
  if (k === 'marked') return res.filter(e => isMarked(e.id));
  if (k === 'due') { const d = new Set(dueEntries(state).map(e => e.id)); return res.filter(e => d.has(e.id)); }
  const last = new Map(); for (const l of state.log) last.set(l.p, l);
  return res.filter(e => { const l = last.get(e.id); return l && l.g < 3; });
}
function sortResults(res) {
  const k = sortKey(), v = (e) => (e && e.v) || 2;
  const cmp = { freq: (a, b) => v(b) - v(a) || a.lv - b.lv, easy: (a, b) => a.lv - b.lv || v(b) - v(a), hard: (a, b) => b.lv - a.lv || v(b) - v(a) }[k];
  return cmp ? res.map((e, i) => [e, i]).sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1]).map(x => x[0]) : res;
}
// 分野での絞り込み（空＝すべての分野）。言葉を入れなくても、分野を選べばその分野の問題を一覧できる
const sfieldKey = () => (fieldByKey[state.practice.sfield] ? state.practice.sfield : '');
const searchDefault = () => sfilterKey() === 'all' && rfilterKey() === 'all' && sortKey() === 'rel' && !sfieldKey();
async function renderSearch(q) {
  const pr = state.practice;
  const bar = levelToolbar(pr, () => renderSearch(q));
  view.innerHTML = `<div class="fade-in">
    <div class="kicker">${ENTRIES.filter(e => e.kind === 'bank').length.toLocaleString('ja-JP')}問から探す</div>
    <h1>検索</h1>
    <form class="search" id="sform" role="search">
      <input type="search" id="sq" value="${esc(q)}" placeholder="例：留数 実積分、シロー、問題番号 AN-04-020" enterkeyhint="search" autocomplete="off">
      <button class="btn" type="submit">検索</button>
    </form>
    ${bar.html}
    <div id="sres"><p class="muted">探しています…</p></div>
  </div>`;
  bar.bind();
  $('#sform').addEventListener('submit', (ev) => { ev.preventDefault(); const v = $('#sq').value.trim(); searchShown = 30; location.hash = '#search=' + encodeURIComponent(v); });
  const box = $('#sres');
  const fkey = sfieldKey();
  const fieldSel = `<select id="sfield" aria-label="分野で絞り込む"><option value="">分野：すべて</option>${subjectsWithFields().map(sb => fieldGroups(sb.fields).map(g => `<optgroup label="${esc(subjLabel(sb.name) + (g.name ? '・' + g.name : ''))}">${g.fields.map(f => `<option value="${esc(f.key)}" ${fkey === f.key ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</optgroup>`).join('')).join('')}</select>`;
  const tools = `<div class="sres-tools">${fieldSel}<select id="sfilter" aria-label="絞り込み">${Object.entries(SFILTERS).map(([k, v]) => `<option value="${k}" ${sfilterKey() === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select id="srv" aria-label="確認状況で絞り込む">${Object.entries(RFILTERS).map(([k, v]) => `<option value="${k}" ${rfilterKey() === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select id="ssort" aria-label="並べ方">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${sortKey() === k ? 'selected' : ''}>${v}順</option>`).join('')}</select>
      ${searchDefault() ? '' : '<button class="btn small ghost" id="sreset" type="button">条件をリセット</button>'}</div>`;
  const bindTools = () => {
    $('#ssort').addEventListener('change', (ev) => { pr.sort = ev.target.value; save(); renderSearch(q); });
    $('#sfilter').addEventListener('change', (ev) => { pr.sfilter = ev.target.value; save(); searchShown = 30; renderSearch(q); });
    $('#srv').addEventListener('change', (ev) => { pr.srv = ev.target.value; save(); searchShown = 30; renderSearch(q); });
    $('#sfield').addEventListener('change', (ev) => { pr.sfield = ev.target.value; save(); searchShown = 30; renderSearch(q); });
    $('#sreset')?.addEventListener('click', () => { pr.sfilter = 'all'; pr.srv = 'all'; pr.sort = 'rel'; pr.sfield = ''; save(); searchShown = 30; renderSearch(q); });
  };
  if (!q && !fkey) {
    box.innerHTML = `<div class="toolbar" style="margin:4px 0 10px">${tools}</div><p class="muted">テーマ・タグ・問題文の言葉で探せます。空白で区切ると、すべてを含む問題を探します。分野を選ぶと、言葉を入れなくてもその分野の問題を一覧できます。</p>`;
    bindTools(); return;
  }
  let res;
  if (q) {
    try { res = await M_CAT.searchProblems(q, { levels: LVP() }); }
    catch (e) { box.innerHTML = `<p class="muted">検索の索引を読めませんでした（${esc(e.message)}）。</p>`; return; }
    if (fkey) {
      const hb = res.hiddenByLevel;
      res = res.filter(e => e.f === fkey);
      res.hiddenByLevel = hb ? (await M_CAT.searchProblems(q)).filter(e => e.f === fkey).length - res.length : 0;
    }
  } else {
    // 言葉なし・分野だけ：その分野の問題（難易度の選択に従う）
    res = pool({ fields: [fkey], levels: LVP() }).filter(e => e.kind === 'bank');
    res.hiddenByLevel = pool({ fields: [fkey] }).filter(e => e.kind === 'bank').length - res.length;
  }
  dataWarn();
  const found = res.length, hiddenByLevel = res.hiddenByLevel || 0;
  // 問題番号がそのまま一致した問題は，並べ方・絞り込みにかかわらず先頭に出す
  const exact = q ? M_CAT.exactIdHit(q) : null;
  res = sortResults(filterResults(res));
  if (exact && found && !res.includes(exact)) res = [exact, ...res];
  else if (exact && res.includes(exact)) res = [exact, ...res.filter(e => e !== exact)];
  const hiddenNote = hiddenByLevel ? `<p class="small muted" style="margin:0 0 8px">選んでいない難易度に、ほかに ${hiddenByLevel}問あります（上の難易度ボタンで広げられます）。</p>` : '';
  if (!found) { box.innerHTML = `<div class="toolbar" style="margin:4px 0 10px">${tools}</div>` + (hiddenByLevel ? `<p class="muted">選んだ難易度では見つかりませんでした。ほかの難易度に ${hiddenByLevel}問あります。上の難易度ボタンで広げてください。</p>` : `<p class="muted">見つかりませんでした。${fkey ? '分野を「すべて」にするか、' : ''}言葉を短くしてみてください。</p>`); bindTools(); return; }
  const flabel = [fkey ? fieldByKey[fkey].name : '', sfilterKey() !== 'all' ? SFILTERS[sfilterKey()] : '', rfilterKey() !== 'all' ? RFILTERS[rfilterKey()] : ''].filter(Boolean).join('・');
  if (!res.length) { box.innerHTML = `<div class="toolbar" style="margin:4px 0 10px"><p class="sub" style="margin:0">${found}問のうち「${flabel}」の問題はありません</p>${tools}</div>`; bindTools(); return; }
  const fresh = res.filter(e => !state.problems[e.id]);
  const pickIds = [...fresh, ...res.filter(e => state.problems[e.id])].slice(0, pr.size).map(e => e.id);
  const head = q ? (!flabel ? `${res.length}問 見つかりました（未着手 ${fresh.length}問）` : `${found}問のうち「${flabel}」${res.length}問（未着手 ${fresh.length}問）`)
    : `「${flabel}」${res.length}問（未着手 ${fresh.length}問）`;
  box.innerHTML = `<div class="toolbar" style="margin:4px 0 10px"><p class="sub" style="margin:0" id="scount">${head}</p>
      ${tools}</div>
    <div class="btn-row" style="margin-top:0"><button class="btn primary" id="sgo">${pickIds.length}問 演習する</button>${q ? '<button class="btn ghost" id="sshare">リンクをコピー</button>' : ''}${fkey ? `<a class="btn ghost" href="#units=${esc(fkey)}">単元別に見る</a>` : ''}</div>
    ${hiddenNote}${q ? techHitsHTML(q) : ''}
    <div class="results">${res.slice(0, searchShown).map(e => resRow(e)).join('')}</div>
    ${res.length > searchShown ? `<button class="btn ghost block" id="smore">さらに表示（残り ${res.length - searchShown}問）</button>` : ''}`;
  math(box);
  $('#sgo').addEventListener('click', () => startSession(pickIds.map(pid => ({ kind: 'problem', pid })), { ids: pickIds, size: pickIds.length }));
  bindTools();
  $('#sshare')?.addEventListener('click', () => copyLink(shareURL('search=' + encodeURIComponent(q))));
  $('#smore')?.addEventListener('click', () => { searchShown += 60; renderSearch(q); });
  $$('.res-row', box).forEach(b => b.addEventListener('click', () => openIds([b.dataset.pid])));
}

// 問題の本文を読み込めなかったとき：理由と「もう一度読み込む」「今日の学習へ戻る」（学習記録・中断した演習はそのまま）
function loadFailed(e, retry) {
  const offline = navigator.onLine === false;
  view.innerHTML = `<div class="panel load-failed fade-in" role="alert">
    <h2 style="margin-top:0">問題を読み込めませんでした</h2>
    <p class="sub">${offline ? 'オフラインのようです。電波のある場所で、もう一度読み込んでください。一度開いた問題は、オフラインでも開けます。' : '通信がうまくいきませんでした。少し待ってから、もう一度読み込んでください。'}</p>
    <p class="small muted">${esc(e && e.message || '')}</p>
    <button class="btn primary block" id="lretry">もう一度読み込む</button>
    <button class="btn ghost block" id="lback" style="margin-top:10px">今日の学習へ戻る</button>
  </div>`;
  $('#lretry').addEventListener('click', () => retry());
  $('#lback').addEventListener('click', () => { if (location.hash !== '#today') location.hash = '#today'; else route(); });
}

async function startSession(steps, cfg = null) {
  view.innerHTML = '<p class="muted" style="padding:40px 4px">問題を読み込んでいます…</p>';
  try { await ensureBodies(steps.map(s => s.pid).filter(Boolean)); dataWarn(); }
  catch (e) { return loadFailed(e, () => startSession(steps, cfg)); }
  session = { steps, i: 0, results: [], cfg };
  saveSession();
  if (!studyStart || Date.now() - lastActivity > 15 * 60000) { studyStart = Date.now(); breakNotified = 0; }
  lastActivity = Date.now();
  const hr = new Date().getHours();
  if (hr >= 0 && hr < 4) setTimeout(() => birdSay(birdMessage('late')), 800);
  if (location.hash !== '#today') location.hash = '#today'; else route();
}

async function resumeSession(d) {
  const steps = d.steps.slice(d.i).filter(st => st.kind !== 'problem' || entryById.has(st.pid));
  view.innerHTML = '<p class="muted" style="padding:40px 4px">問題を読み込んでいます…</p>';
  try { await ensureBodies(steps.map(s => s.pid).filter(Boolean)); dataWarn(); }
  catch (e) { return loadFailed(e, () => resumeSession(d)); }
  // 進み具合の表示を保つため、解き終えた分も steps に残して i から始める
  session = { steps: [...d.steps.slice(0, d.i), ...steps], i: d.i, results: Array.isArray(d.results) ? d.results : [], cfg: d.cfg || null };
  saveSession();
  studyStart = Date.now(); breakNotified = 0; lastActivity = Date.now();
  if (location.hash !== '#today') location.hash = '#today'; else route();
}

// ---------- セッション ----------
function renderStep() {
  document.body.classList.add('immersive');
  const step = session.steps[session.i];
  if (!step) { session.shown = true; clearSavedSession(); return renderSummary(); }
  if (step.kind === 'intro') return renderIntro(step);
  return renderProblem(step);
}

function topBar() {
  const done = session.i, total = session.steps.length;
  return `<div class="player-top">
    <button class="icon-btn" id="quit" aria-label="中断">×</button>
    <div class="progress"><div style="width:${Math.round(done / total * 100)}%"></div></div>
  </div>`;
}
function bindQuit() {
  $('#quit').addEventListener('click', () => {
    if (session.results.length && !confirm('中断しますか？ここまでの結果は保存されています。ホームの「前回の続き」から再開できます。')) return;
    saveSession(); session = null; route();
  });
}
function nextStep() { lastActivity = Date.now(); stopTimer(); session.i++; saveSession(); clearGraphs(); window.scrollTo(0, 0); renderStep(); }

function renderIntro(step) {
  const c = cardById[step.cid];
  view.innerHTML = `
    <div class="fade-in intro">
      ${topBar()}
      <div class="kicker">新しい解法 · ${esc(subjectById[unitById[c.unit].subject].name)} ${esc(unitById[c.unit].name)}</div>
      <h1>${rich(c.name)}</h1>
      <div class="panel" style="margin-top:14px">
        <div class="point">${rich(c.point)}</div>
        ${c.example ? `<div class="example"><span class="chip plain">例</span> ${rich(c.example)}</div>` : ''}
      </div>
      ${c.graph ? '<div id="ig"></div><div class="sliders" id="isl"></div>' : ''}
      <button class="btn primary block" id="go" style="margin-top:16px">この解法で問題を解く</button>
    </div>`;
  math(view);
  bindQuit();
  if (c.graph) mountGraph($('#ig'), c.graph, { sliders: $('#isl'), height: 240 });
  $('#go').addEventListener('click', nextStep);
}

const CONF = [{ id: 'low', label: '自信なし' }, { id: 'mid', label: 'たぶん' }, { id: 'high', label: '確実' }];
const FEEL = [
  { k: 1, label: '手が出ない' }, { k: 2, label: '苦戦' }, { k: 3, label: 'ふつう' }, { k: 4, label: 'ほぼ解けた' }, { k: 5, label: '余裕' },
];

// 答えの図（管理表の「答えの図」列）：図示せよ・軌跡・領域などの答えを，解説の中にグラフで描く
function answerFigureHTML(list) {
  return (Array.isArray(list) ? list : [list]).map(af => `<div class="afig"><div class="afig-title">${af.t ? `答えの図：${af.t}` : '答えの図'}</div>
    <div class="afig-host" data-af="${encodeURIComponent(JSON.stringify(af))}"></div>
    <div class="sliders afig-sl"></div>
    ${af.n ? `<p class="afig-note">${af.n}</p>` : ''}</div>`).join('') +
    '<p class="muted small afig-help">境界の実線は含む，破線は含まない。指でずらす・＋−で拡大縮小できます。</p>';
}
// リッチ解説（data/rich.json にあるときだけ。既存の解説はそのまま、その下に足す）。読めない・形が合わないときは出さない
// 問題に関係する概念・定理（解答の本文を読んで確かめた関係だけ）。押すと演習の画面の上に説明
function mountProblemKB(root) {
  const host = root.querySelector('.kb-host:not([data-done])');
  if (!host) return;
  host.dataset.done = '1';
  ensureKB().then(({ K }) => {
    if (!host.isConnected) return;
    host.innerHTML = problemKBHTML(K, host.dataset.pid);
    host.addEventListener('click', (ev) => { const k = ev.target.closest('[data-kb]'); if (k) openKBSheet(k.dataset.kb, k); });
  }).catch(() => { /* 知識体系が読めないときは出さない */ });
}
function mountRichHost(root, problemHTML) {
  mountProblemKB(root);
  const host = root.querySelector('.rx-host:not([data-done])');
  if (!host) return;
  host.dataset.done = '1';
  const pid = host.dataset.pid;
  loadRich().then(async docs => {
    const doc = docs[pid];
    if (!doc || !host.isConnected) return;
    // 知識体系は無くても表示する（概念のチップが出ないだけ）
    const kb = await ensureKB().then(x => x.K).catch(() => null);
    const v = validateRich(doc, { kb });
    if (!v.ok) { console.warn(`リッチ解説 ${pid} を表示しません：`, v.errors); return; }
    host.innerHTML = renderRich(doc, { problemHTML, kb });
    mountRich(host, doc, { math, tex, openKB: openKBSheet });
  }).catch(() => { /* オフラインで未取得など：既存の解説だけを出す */ });
}
function mountAnswerFigures(root) {
  $$('.afig-host:not([data-on])', root).forEach((host) => {
    host.dataset.on = '1';
    let af; try { af = JSON.parse(decodeURIComponent(host.dataset.af)); } catch (e) { return; }
    const view = af.v ? { xmin: af.v[0], xmax: af.v[1], ymin: af.v[2], ymax: af.v[3], free: !!af.f } : undefined;
    try {
      const g = mountGraph(host, af.e, { view, three: af.m === '3d', mode: af.m === '3d' ? undefined : af.m === 'complex' ? 'complex' : 'xy' });
      const sl = host.parentElement.querySelector('.afig-sl');
      if (sl && g.paramNames && g.paramNames().length) renderSliders(sl, g);
    } catch (e) { /* 描けないときは mountGraph がメッセージを出す */ }
  });
}

// 解説を読みやすく：文の終わりで改行し、∫・Σ・lim を大きく表示する
function bigOps(html) {
  return html.replace(/\$([^$]+)\$/g, (m, body) => /\\(int|iint|sum|prod|lim)\b/.test(body) && !/\\displaystyle/.test(body) ? `$\\displaystyle ${body}$` : m);
}
function formatSolution(html) {
  if (!html) return '';
  const keep = [];
  // 数式とタグを退避してから、文末の「．」「。」の後で改行
  let t = html.replace(/\$[^$]*\$|\\\[[\s\S]*?\\\]|<[^>]+>/g, (m) => { keep.push(m); return `\u0000${keep.length - 1}\u0000`; });
  t = t.replace(/([．。])(?=\s*[^\s<\u0000)）」』．。,，、]|\s*\u0000\d+\u0000\s*[^<\s])/g, '$1<br>');
  t = t.replace(/\u0000(\d+)\u0000/g, (_, k) => keep[+k]);
  // 数式の直後の句読点だけが次の行に送られないようにする
  t = t.replace(/\$([^$]+)\$([．。，、])/g, (m, body, p) => `$${body}\\text{${p}}$`);
  t = t.replace(/(<br>\s*){2,}/g, '<br>').replace(/<br>\s*(<\/?(div|ol|ul|li|table)\b)/g, '$1').replace(/<br>\s*$/, '');
  return bigOps(t);
}

// 「答」の枠に入れるのは答えだけにする。太字（\boldsymbol）の答えを含む1文を，途中の計算（枠の上にふつうの文として出す）と
// 答え（枠の中）に分ける。
//   ・太字の数式より前に数式があれば，そこまでは計算として枠の外へ。前が短い言葉だけ（「よって最大値は」など）なら枠に残す
//   ・太字と同じ数式の中に計算があるとき（$a+b=\frac12+\frac13=\boldsymbol{\frac56}$ など）は，その数式を（太字をはずして）枠の外に出し，
//     枠には「左辺＝答え」（左辺が短い名前のときだけ）か答えだけを入れる
const ANSWER_BOLD = /\\boldsymbol/;
const MATH_SEG = /\$[^$]*\$|\\\[[\s\S]*?\\\]/g;
function stripBold(tex) {
  let out = '', i = 0;
  while (i < tex.length) {
    const k = tex.indexOf('\\boldsymbol', i);
    if (k < 0) { out += tex.slice(i); break; }
    out += tex.slice(i, k); let j = k + 11;
    while (tex[j] === ' ') j++;
    if (tex[j] !== '{') { i = j; continue; }
    let d = 0, e = j;
    for (; e < tex.length; e++) { if (tex[e] === '{') d++; else if (tex[e] === '}' && --d === 0) break; }
    out += tex.slice(j + 1, e); i = e + 1;
  }
  return out;
}
// 数式の中の，入れ子の外にある「=」で分ける
function topLevelEq(tex) {
  const parts = []; let d = 0, last = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '{' || c === '(' || c === '[') d++;
    else if (c === '}' || c === ')' || c === ']') d--;
    else if (c === '=' && d === 0 && tex[i - 1] !== '\\') { parts.push(tex.slice(last, i)); last = i + 1; }
  }
  parts.push(tex.slice(last));
  return parts;
}
// 左辺が「名前」と言える短い式か（S，V(l)，P_n，f(0)+f(1)，\mathrm{MQ} など。分数・積分などの計算を含まない）
const simpleLHS = (t) => { const x = t.trim(); return !!x && x.length <= 24 && !/\\(d?frac|t?frac|int|sum|lim|cdot|times|log|sqrt|left|right|binom)\b/.test(x); };
// 入れ子の外の「\\」（別行立ての数式の改行）で行に分ける
function splitRows(tex) {
  const rows = []; let d = 0, last = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '{') d++; else if (c === '}') d--;
    else if (c === '\\' && tex[i + 1] === '\\' && d === 0) {
      rows.push(tex.slice(last, i)); i++;
      const m = tex.slice(i + 1).match(/^\s*\[[^\]]*\]/); if (m) i += m[0].length;
      last = i + 1;
    }
  }
  rows.push(tex.slice(last));
  return rows.map(r => r.trim()).filter(Boolean);
}
const tidyEnd = (t) => t.replace(/(\\text\{[．。，、]\}|\\quad|\\qquad|[.,．，;\s])+$/, '');
// 1つの式（行）から枠に入れる答えを取り出す。太字がなければ null（計算の行）。calc は「この行に計算が含まれる」
function answerPiece(row) {
  const k = row.indexOf('\\boldsymbol');
  if (k < 0) return { piece: null, calc: true };
  let calc = false, piece = row;
  const before = row.slice(0, k);
  if (before.trim()) {
    const eq = topLevelEq(before);                         // 末尾が「=」なら最後は空
    const lhs = eq.length >= 2 && !eq[eq.length - 1].trim() ? eq[0] : null;
    if (!(lhs !== null && eq.length === 2 && simpleLHS(lhs))) {   // 同じ式の中に計算がある
      calc = true;
      piece = (lhs !== null && simpleLHS(lhs) ? lhs.trim() + '=' : '') + row.slice(k);
    }
  }
  piece = tidyEnd(piece);
  // 太字の中が「A=（計算）=答え」のときは，最初の左辺と最後の値だけを枠に（a=b=1 のような短い連なり・並べた答えはそのまま）
  piece = piece.replace(/\\boldsymbol\s*\{([\s\S]*)\}$/, (all, inner) => {
    const eqs = topLevelEq(inner);
    if (eqs.length < 3 || /\\q?quad|\\text|[,;]/.test(inner) || eqs.slice(1, -1).every(x => /^[A-Za-z0-9_'{}\\ ]{1,8}$/.test(x.trim()))) return all;
    calc = true;
    return `\\boldsymbol{${eqs[0].trim()}=${eqs[eqs.length - 1].trim()}}`;
  });
  return { piece: balanceLR(tidyEnd(piece)), calc };
}
// 途中で切った式の \left・\right の数をそろえる（相手のないものは外す）
function balanceLR(t) {
  const L = (t.match(/\\left\b/g) || []).length, R = (t.match(/\\right\b/g) || []).length;
  if (R > L) { let n = R - L; t = t.replace(/\\right\s*(\\[{}|]|\\[a-z]+|[)\]|.])/g, (m) => n-- > 0 ? '' : m); }
  if (L > R) { let n = L - R; t = t.replace(/\\left\s*(\\[{}|]|\\[a-z]+|[(\[|.])/g, (m) => n-- > 0 ? '' : m); }
  return t;
}
function splitAnswerLine(h) {
  if (/\\text\s*\{[^}]*\$/.test(h)) return { pre: '', ans: h };   // \text{$x$ …} のように数式が入れ子：分けずにこれまでどおり
  const segs = [...h.matchAll(MATH_SEG)];
  const pieces = []; let clean = true;
  for (const m of segs) {
    const display = m[0].startsWith('\\[');
    let body = display ? m[0].slice(2, -2) : m[0].slice(1, -1);
    if (!body.includes('\\boldsymbol')) { clean = false; continue; }   // 太字のない数式＝途中の計算
    if (display) {
      clean = false;                                       // 別行立ての数式は枠の外に残し，枠には答えだけを1行で
      body = body.replace(/\\(begin|end)\{(gathered|aligned|align\*?|gather\*?|split)\}/g, '');
      if (/\\begin\{/.test(body)) return { pre: '', ans: h };            // cases・array など：分けずにこれまでどおり
    }
    const rows = display ? splitRows(body) : [body];
    for (let row of rows) {
      row = row.replace(/&amp;|&(?!(?:lt|gt|amp|quot|#\d+);)/g, '').trim();
      const r = answerPiece(row);
      if (r.calc) clean = false;
      if (r.piece) pieces.push(r.piece);
    }
  }
  const text = h.replace(MATH_SEG, '').replace(/<[^>]+>/g, '').trim();
  if (text.length > 24) clean = false;                     // 長い説明の文も枠の外へ
  if (clean || !pieces.length) return { pre: '', ans: h };
  return { pre: h.replace(MATH_SEG, (m) => m.includes('\\boldsymbol') ? stripBold(m) : m), ans: pieces.map(x => `$${x}$`).join('，') };
}

// 解説を小問ごとの枠に分ける（見出しバー・別解の枠・点線の区切り・答の枠）。
// 区切るのは入れ子の外の改行だけで、数式とタグの中では区切らない。
function solutionSections(html) {
  if (!html) return '';
  const lines = []; let cur = '', depth = 0, sep = null;
  const re = /\$[^$]*\$|\\\[[\s\S]*?\\\]|<br\b[^>]*>|<\/?([a-zA-Z]+)\b[^>]*>|[^$<\\]+|[\s\S]/g;
  for (const m of html.matchAll(re)) {
    const tok = m[0];
    if (/^<br\b/i.test(tok) && depth === 0) { lines.push({ sep, html: cur }); cur = ''; sep = /class="p"/.test(tok) ? 'p' : 'br'; continue; }
    const tag = m[1] && m[1].toLowerCase();
    if (tag && /^(div|ol|ul|li|table|tr|td|span|details|p)$/.test(tag) && !tok.endsWith('/>')) depth += tok[1] === '/' ? -1 : 1;
    cur += tok;
  }
  lines.push({ sep, html: cur });
  const secs = []; let sec = null, next = 1;
  for (const ln of lines) {
    const t = ln.html.replace(/^\s+/, '');
    // 小問の見出しは次の番号の (n) だけ（まとめの「(1)：…」などで区切らない）
    let num = t.match(/^\((\d+)\)\s*/);
    if (num && +num[1] !== next) num = null;
    const alt = t.match(/^<b>\s*(別解[^<]*)<\/b>\s*[：:．.]?\s*/) || t.match(/^（(別解\d*)[：:]\s*/);
    if (num || alt || !sec) {
      if (num) next++;
      const back = sec && sec.kind !== 'bekkai' ? sec : null;
      sec = { head: num ? `(${num[1]})` : alt ? alt[1].trim() : '', kind: alt ? 'bekkai' : '', paren: !!(alt && t.startsWith('（')), lines: [] };
      secs.push(sec);
      if (num || alt) { ln.html = t.slice((num || alt)[0].length); ln.sep = null; }
    }
    if (ln.html.trim()) sec.lines.push(ln);
    // 「（別解：…）」は閉じ括弧で枠を終え、続きは元の小問に戻す
    if (sec.paren && /）\s*$/.test(ln.html)) {
      ln.html = ln.html.replace(/）\s*$/, '');
      sec.paren = false;
      const prev = secs.slice(0, -1).reverse().find(x => x.kind !== 'bekkai');
      sec = { head: '', kind: 'cont', lines: [], ofHead: prev ? prev.head : '' };
      secs.push(sec);
    }
  }
  const lineHTML = (h) => {
    const a = h.replace(/^\s*(?:<b>)?答[：:](?:<\/b>)?\s*/, '');
    const box = (x) => `<div class="ansrow"><span class="al">答</span><span class="aa">${x}</span></div>`;
    if (a !== h) return box(a);
    // 太字はふつう答えの印。ただし \boldsymbol u・\boldsymbol{v} のような1文字はベクトルの記号なので，それだけの文は答えにしない
    if (!/\\boldsymbol/.test(h) || !ANSWER_BOLD.test(h.replace(/\\boldsymbol\s*(\{\s*[A-Za-z]\s*\}|[A-Za-z](?![A-Za-z]))/g, ''))) return h;
    const { pre, ans } = splitAnswerLine(h);
    return pre ? `${pre}${box(ans)}` : box(ans);
  };
  return secs.filter(x => x.lines.length || (x.head && x.kind !== 'cont')).map(x => {
    let body = '';
    x.lines.forEach((ln, i) => {
      const h = lineHTML(ln.html), box = h.startsWith('<div class="ansrow">');
      if (i) body += ln.sep === 'p' ? '<hr class="sdash">' : box || body.endsWith('</div>') ? '' : '<br>';
      body += h;
    });
    return `<section class="solsec${x.kind ? ' ' + x.kind : ''}${x.head ? '' : ' nohead'}"${x.kind === 'bekkai' ? ' aria-label="別解"' : ''}>${x.head ? `<div class="sh">${x.head}</div>` : ''}<div class="sb">${body}</div></section>`;
  }).join('');
}

// 大学で習う用語が出てきたら、高校の言葉で説明を添える
const GLOSSARY = [
  ['有界', 'ある定数 $M$ があって，すべてについて $|\\text{値}|\\leqq M$ となること（ある範囲からはみ出さないこと）。「上に有界」は ある定数以下、「下に有界」は ある定数以上 に収まること。'],
  ['上限', '（大学の用語として）値の全体以上になる数のうち最小のもの。最大値がなくても決まる。例：$0<x<1$ の上限は $1$。'],
  ['下限', '（大学の用語として）値の全体以下になる数のうち最大のもの。例：$x>0$ の下限は $0$。'],
  ['単射', '異なるものには異なる値が対応すること（$x\\neq x\'\\Rightarrow f(x)\\neq f(x\')$）。'],
  ['全単射', '「異なるものには異なる値」かつ「どの値も必ず現れる」こと。1対1の対応。'],
  ['全射', '行き先のどの値も、どれかの値として必ず現れること。'],
  ['写像', '集合の各要素に、別の集合の要素を1つずつ対応させる規則（関数を一般にしたもの）。'],
  ['一様', '場所（$x$ など）によらず，同じ定数で評価できること。'],
  ['稠密', 'どんなに短い区間をとっても，その中に必ず含まれること（例：有理数は実数の中で稠密）。'],
  ['凸関数', 'グラフが下に凸な関数。'],
];
function glossaryHTML(text) {
  const found = GLOSSARY.filter(([w]) => text.includes(w)).filter(([w], i, arr) => !(w === '全射' && arr.some(([v]) => v === '全単射')));
  if (!found.length) return '';
  return `<div class="glossary"><b>用語</b>${found.map(([w, d]) => `<p><strong>${w}</strong>：${d}</p>`).join('')}</div>`;
}

// ---------- 亀「ゼノ」
let birdTimer = null;
// 吹き出しが主な操作（今日の演習・検索など）に重なるなら、吹き出しの高さを詰めて（中はスクロール）重ならないようにする。
// 端末の文字の大きさ・名言の長さで高さが変わるため。詰めても読めない高さなら閉じる。戻り値：出したままか
let birdFitTimer = null;
function fitBubble() {
  const el = $('#bird'), bub = $('#bird .bubble');
  if (!el || !bub) return false;
  // 主な操作：初めての画面では「まず8問解いてみる」と検索、それ以外は今日の演習・出題の設定・前回の続き・復習・検索
  const keys = $$($('#firstgo') ? '#firstgo, #sq' : '#todaygo, #lvopen, #resume, #review, #sq').map(x => x.getBoundingClientRect()).filter(r => r.height);
  bub.style.maxHeight = '';
  const b = bub.getBoundingClientRect();
  // 吹き出しの上の端が食い込んでいる操作だけを見る（吹き出しより下にある操作は、画面を動かせば見える）
  const hit = keys.filter(r => r.left < b.right && b.left < r.right && r.top < b.top + 4 && b.top < r.bottom);
  if (!hit.length) return true;
  const room = b.bottom - Math.max(...hit.map(r => r.bottom)) - 12;
  if (room < 56) { el.classList.remove('talk'); return false; }
  bub.style.maxHeight = room + 'px';
  return true;
}
function birdSay(msg, { sound = true, ms = 9000 } = {}) {
  let el = $('#bird');
  if (!el) return;
  const bub = $('#bird .bubble');
  bub.innerHTML = `<b>${BIRD_NAME}</b>${esc(msg).replace(/\n/g, '<br>')}`;
  bub.style.maxHeight = '';
  el.classList.add('talk');
  if (!fitBubble()) return;
  // 画面の描き直し（解法カードの読み込みのあとなど）で操作の位置が変わることがあるので、話している間は確かめ続ける
  clearInterval(birdFitTimer);
  birdFitTimer = setInterval(() => { if (!el.classList.contains('talk')) { clearInterval(birdFitTimer); return; } fitBubble(); }, 250);
  if (sound && state.settings.sound !== false) play('bird');
  clearTimeout(birdTimer);
  birdTimer = setTimeout(() => el.classList.remove('talk'), ms);
}
function mountBird() {
  if ($('#bird') || state.settings.bird === false) return;
  const el = document.createElement('div');
  el.id = 'bird';
  el.innerHTML = `<div class="bubble" role="status"></div><button class="bird-btn" aria-label="${BIRD_NAME}に話しかける">${BIRD_SVG}</button>`;
  document.body.appendChild(el);
  $('.bird-btn', el).addEventListener('click', () => {
    if (el.classList.contains('talk')) { el.classList.remove('talk'); return; }
    birdSay(birdMessage('random'));
  });
  $('.bubble', el).addEventListener('click', () => el.classList.remove('talk'));
  // 吹き出しが出ているあいだは、ページの下の余白を吹き出しの高さだけ増やし、いちばん下の操作が吹き出しの下に隠れないようにする
  new MutationObserver(() => {
    const on = el.classList.contains('talk');
    document.body.classList.toggle('bird-talk', on);
    if (on) document.body.style.setProperty('--bird-h', Math.ceil($('.bubble', el).getBoundingClientRect().height + 16) + 'px');
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
}
let studyStart = null, breakNotified = 0, lastActivity = 0;
function birdCheckBreak() {
  if (!studyStart) return;
  const min = Math.floor((Date.now() - studyStart) / 60000);
  const step = min >= 50 ? 2 : min >= 25 ? 1 : 0;
  if (step > breakNotified) { breakNotified = step; birdSay(birdMessage('break', { min }), { ms: 12000 }); }
}

// 共通の問題ビュー（catalog.js が古いときは一覧の項目から作る：一部だけ更新された場合でも動くように）
function problemView(e) {
  if (M_CAT.getProblem) return M_CAT.getProblem(e.id);
  const f = fieldByKey[e.f] || {};
  return { id: e.id, kind: e.kind === 'bank' ? 'written' : 'interactive', subject: f.subject, fieldName: f.name,
    level: e.lv, levelName: levelNameOf(e.lv, e.f), minutes: e.t || null, grading: e.in ? {} : null };
}
// 頻出度（難易度とは別。高・中・低。付いていない問題は中）
const VALUE_NAMES = { 1: '低', 2: '中', 3: '高' };
function valueChip(e) {
  const v = (e && e.v) || 2;
  return `<span class="chip val v${v}" title="頻出度：院試・検定や他の分野で繰り返し使われる考え方を扱う問題ほど高い">頻出度 ${VALUE_NAMES[v]}</span>`;
}
// この問題を出した理由（今日の演習・解法カード・類題）。理由のない演習（分野・検索など）では出さない
function whyHTML() {
  const st = session && session.steps[session.i];
  return st && st.why ? `<p class="why">${esc(st.why)}</p>` : '';
}
function metaChips(e) {
  const p = problemView(e);
  return `<span class="chip">${esc(p.subject)}・${esc(p.fieldName)}</span>
        <span class="chip lv${p.level}">${p.levelName}</span>
        ${e.kind === 'builtin' ? '' : valueChip(e)}
        ${p.minutes ? `<span class="chip plain">目安 ${p.minutes}分</span>` : ''}
        ${p.kind === 'written' ? `<span class="chip plain">${gradingLabel(e, p)}</span>` : ''}`;
}
// ---------- 問題の確認状況（人による確認。tools/review_state.py・content/quality/human.json の記録だけから決まる）
// 「公開」「自動検査」「人による数学的確認」を分けて示す。AI による検算・自動検査は人の確認として扱わない。
const SCOPE_JA = { statement: '問題文', answer: '解答', proof: '証明', solution: '解説' };
const RV_SHORT = { pending: '確認前', partial: '一部確認', fix: '修正待ち', verified: '人が確認済み', fixed: '修正確認済み' };
function reviewInfoText(info) {
  if (!info) return '';
  const sc = (info.sc || []).map(k => SCOPE_JA[k] || k).join('・');
  return `確認日 ${esc(info.at || '')}・確認者 ${esc(info.by || '')}${sc ? `・確認した対象：${esc(sc)}` : ''}`;
}
function reviewStatusHTML(e) {
  const p = problemView(e);
  const r = p.review || 'pending', info = p.reviewInfo;
  const made = (p.ai ? 'この問題はAIによって作成されています。' : '') + (p.adapted ? '大学院入試・演習書などの既存の問題を参考に作り直した類題です（参考元は公開していません）。' : '');
  const body = {
    pending: `${made}現在、人による数学的な正確性・解説の十分性の確認は完了していません。`,
    partial: `${made}人が一部を確認しました（${reviewInfoText(info)}）。それ以外の部分の確認は完了していません。`,
    fix: `人による確認で修正が必要とされ、修正を待っています（確認日 ${esc(info && info.at || '')}${info && info.fx && info.fx.length ? `・要修正：${info.fx.map(k => SCOPE_JA[k] || k).join('・')}` : ''}）。答え・解説に誤りがある可能性があります。`,
    verified: `${p.adapted ? '既存の問題を参考に作り直した類題です。' : ''}人が数学的な正確性・解説の十分性を確認しました（${reviewInfoText(info)}）。`,
    fixed: `人による確認で指摘された点を修正し、もう一度確認しました（${reviewInfoText(info)}）。`,
  }[r];
  const human = r === 'verified' || r === 'fixed' ? '済み' : r === 'partial' ? '一部のみ' : r === 'fix' ? '修正待ち' : '未完了';
  return `<details class="review-status rv-${r}" id="rvbox">
        <summary><span class="rv-k">問題の確認状況</span><b class="rv-v">${M_CAT.REVIEW_LABEL[r]}</b></summary>
        <p>${body}</p>
        <ul class="rv-list">
          <li><span>公開</span><b>公開中</b></li>
          <li><span>自動検査（${p.grading ? '数式の表示・答えの形式・入力用の答えと答えの一致' : '数式の表示'}）</span><b>通過</b></li>
          <li><span>人による数学的確認</span><b>${human}</b></li>
          ${info && info.pg ? `<li><span>難易度・分類（教材としての確認）</span><b>${['level', 'classification'].map(k => ({ ok: 'OK', fix: '見直し待ち', unchecked: '未確認' }[info.pg[k]] || '未確認')).join('・')}</b></li>` : ''}
        </ul>
        <a href="#review" class="small">確認状況について</a>
      </details>`;
}
// 一覧の小さな表示（確認前は控えめに、人が確認したものは印をつける）
function reviewTag(e) {
  const r = M_CAT.reviewOf(e);
  return `<span class="rv-tag rv-${r}" title="${M_CAT.REVIEW_LABEL[r]}">${r === 'verified' || r === 'fixed' ? '✓ ' : ''}${RV_SHORT[r]}</span>`;
}

// ---------- ブックマーク：{ 問題ID: { on, t } }（外したときも on:false で残し、同期でよみがえらないようにする）
function isMarked(id) { const b = (state.bookmarks || {})[id]; return !!(b && b.on); }
function markedIds() {
  return Object.entries(state.bookmarks || {}).filter(([id, b]) => b && b.on && entryById.has(id)).sort((a, b) => b[1].t - a[1].t).map(([id]) => id);
}
function bmButton(id) {
  const on = isMarked(id);
  return `<button class="chip bm ${on ? 'on' : ''}" data-bm="${esc(id)}" aria-pressed="${on}" title="ブックマーク">${on ? '★' : '☆'}<span> ブックマーク</span></button>`;
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('[data-bm]');
  if (!b) return;
  const id = b.dataset.bm, on = !isMarked(id);
  state.bookmarks = { ...(state.bookmarks || {}), [id]: { on, t: Date.now() } };
  save(); play('tap');
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.firstChild.textContent = on ? '★' : '☆';
  toast(on ? 'ブックマークしました' : 'ブックマークを外しました');
});

// ---------- 選択肢つきの確認（confirm の代わり。ボタンの文言で何が起きるかを書けるように）
// choose({ title, body, options: [{ key, label, cls }] }) → 押したボタンの key（閉じたら null）
function choose({ title, body, options }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'chooser';
    wrap.innerHTML = `<div class="chooser-box" role="dialog" aria-modal="true" aria-labelledby="ch-title">
        <h3 id="ch-title">${esc(title)}</h3>
        ${body ? `<p>${body}</p>` : ''}
        <div class="chooser-btns">${options.map(o => `<button class="btn block ${o.cls || ''}" data-k="${esc(o.key)}">${esc(o.label)}</button>`).join('')}
          <button class="btn ghost block" data-k="">キャンセル</button></div>
      </div>`;
    const done = (k) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(k || null); };
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) return done(null);
      const btn = e.target.closest('button[data-k]');
      if (btn) done(btn.dataset.k);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(wrap);
    wrap.querySelector('button')?.focus();
  });
}
const hasRecords = (st) => !!(st && ((st.log || []).length || Object.keys(st.pstat || {}).length));

// 解答の形式（設定）：input＝記述式（答えを入力して自動採点）・choice＝選択式・self＝自己採点（紙に解いて答え合わせ）
const ANSWER_MODES = [['input', '記述式'], ['choice', '選択式'], ['self', '自己採点']];
function answerMode() { return ['input', 'choice', 'self'].includes(state.settings.answer) ? state.settings.answer : 'input'; }
function gradingLabel(e, p) {
  const m = answerMode();
  if (m === 'self' || !p.grading) return '自己採点';
  if (m === 'choice' && e.ch) return '選択式';
  return '入力して採点';
}

function recordResult(pid, grade, extra) {
  // 初めて解いたとき：ブラウザに「この記録を勝手に消さないで」と頼む（対応していない環境では何もしない）
  if (!persistAsked) { persistAsked = true; try { navigator.storage?.persist?.(); } catch { /* なし */ } }
  const now = Date.now();
  state.pstat[pid] = review(state.pstat[pid], grade, now);
  state.problems[pid] = { last: now, n: ((state.problems[pid] || {}).n || 0) + 1 };
  // 解法カードから始めた演習（解法を知らされて解いた）は k:'t' を付ける。解法の習得判定で区別する
  state.log.push({ p: pid, t: now, g: grade, ...extra, ...(session && session.cfg && session.cfg.tech ? { k: 't' } : {}) });
  // v0.23：5000件での切り捨てをやめた（古い記録が消えていた）。保存できなくなったら save() が知らせる
  const today = dayKey(now);
  if (state.streak.last !== today) {
    const y = dayKey(now - 86400000);
    state.streak = { last: today, count: state.streak.last === y ? state.streak.count + 1 : 1 };
  }
  save();
  session.results.push({ pid, grade });
  saveSession();
  return state.log[state.log.length - 1];
}

function renderProblem(step) {
  const entry = entryById.get(step.pid);
  if (!entry) { nextStep(); return; }
  if (entry.kind === 'bank') return renderWritten(step, entry);
  const p = problemById[step.pid];
  const t0 = Date.now();
  const a = { hints: 0, conf: null, attempts: 0, choice: null, done: false, correct: false, firstCorrect: null, grade: null };
  const order = p.type === 'choice' ? shuffle(p.choices.map((_, i) => i)) : null;

  view.innerHTML = `
    <div class="fade-in">
      ${topBar()}
      <div class="meta">
        ${metaChips(entry)}<span class="chip plain">自動判定</span>${bmButton(entry.id)}${graphButton()}
        <span class="count">${session.i + 1} / ${session.steps.length}</span>
      </div>
      ${whyHTML()}
      <div class="question">${rich(p.q)}</div>
      <div id="answer"></div>
      <div id="conf"></div>
      <div class="btn-row" id="actions"></div>
      <div class="hint-list" id="hints"></div>
      <div id="feedback"></div>
    </div>`;
  math($('.question'));
  bindQuit();

  const answerBox = $('#answer');
  let input = null, graph = null;

  if (p.type === 'choice') {
    answerBox.innerHTML = `<div class="choices">${order.map(i => `<button class="choice" data-i="${i}">${rich(p.choices[i])}</button>`).join('')}</div>`;
    math(answerBox);
    $$('.choice', answerBox).forEach(b => b.addEventListener('click', () => {
      if (a.done) return;
      a.choice = +b.dataset.i;
      $$('.choice', answerBox).forEach(x => x.classList.toggle('on', x === b));
      updateActions();
    }));
  } else if (p.type === 'sketch') {
    answerBox.innerHTML = `<div id="sg"></div><p class="muted" style="margin:6px 2px 0">1本指で描く・2本指で移動/拡大。描き直すときは「消す」。</p>`;
    graph = mountGraph($('#sg'), p.graph, { view: p.view, sketch: true, hidden: true, height: 300 });
  } else {
    answerBox.innerHTML = `
      <div class="answer-row">
        ${p.prefix ? `<span class="prefix">${esc(p.prefix)}</span>` : ''}
        <input class="answer-input" id="ans" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          placeholder="${p.type === 'nums' ? '例: 1, -3' : p.type === 'num' ? '例: 14/3, e^2, pi/4' : '例: 3x^2 + 2x'}" aria-label="答え">
      </div>
      <div class="preview" id="pv"></div>
      <div class="keypad">${['^', '(', ')', '/', '√', 'π', 'e', 'sin', 'cos', 'log', ','].map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
      <div class="inline-err" id="ierr"></div>`;
    input = $('#ans');
    const pv = $('#pv');
    const preview = () => {
      $('#ierr').textContent = '';
      const v = input.value.trim();
      if (!v) { pv.textContent = ''; pv.className = 'preview'; updateActions(); return; }
      try {
        const parts = p.type === 'nums' ? v.split(/[,、，]/).filter(s => s.trim()) : [v];
        tex(pv, parts.map(s => s.includes('=') ? relationToTeX(s) : toTeX(parse(s))).join(',\\ '));
        pv.className = 'preview';
      } catch (e) { pv.textContent = e.message; pv.className = 'preview err'; }
      updateActions();
    };
    input.addEventListener('input', preview);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#judge')?.click(); });
    $$('.keypad button', answerBox).forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k;
      const ins = ['sin', 'cos', 'log', '√'].includes(k) ? k + '(' : k;
      const s = input.selectionStart ?? input.value.length, e2 = input.selectionEnd ?? s;
      input.value = input.value.slice(0, s) + ins + input.value.slice(e2);
      input.focus();
      input.setSelectionRange(s + ins.length, s + ins.length);
      preview();
    }));
  }

  // 自信度（スケッチ以外）
  if (p.type !== 'sketch') {
    $('#conf').innerHTML = `<div class="label">答える前に：どのくらい自信がある？</div>
      <div class="segment conf">${CONF.map(c => `<button data-c="${c.id}">${ICON[c.id]}<span>${c.label}</span></button>`).join('')}</div>`;
    $$('#conf button').forEach(b => b.addEventListener('click', () => {
      if (a.done) return;
      a.conf = b.dataset.c;
      $$('#conf button').forEach(x => x.classList.toggle('on', x === b));
      updateActions();
    }));
  }

  function hasAnswer() {
    if (p.type === 'choice') return a.choice !== null;
    if (p.type === 'sketch') return true;
    return input && input.value.trim() !== '';
  }

  function updateActions() {
    const box = $('#actions');
    if (a.done) { box.innerHTML = ''; return; }
    const hintBtn = a.hints < p.hints.length ? `<button class="btn ghost" id="hint">ヒント ${a.hints}/${p.hints.length}</button>` : '';
    if (p.type === 'sketch') {
      box.innerHTML = `${hintBtn}<button class="btn" id="clear">消す</button><button class="btn primary" id="reveal">答え合わせ</button>`;
      $('#clear').addEventListener('click', () => graph.clearSketch());
      $('#reveal').addEventListener('click', revealSketch);
    } else {
      const ready = hasAnswer() && a.conf;
      box.innerHTML = `${hintBtn}<button class="btn primary" id="judge" ${ready ? '' : 'disabled'}>${a.attempts ? 'もう一度判定' : '判定'}</button>`;
      $('#judge').addEventListener('click', judge);
    }
    $('#hint')?.addEventListener('click', showHint);
  }

  function showHint() {
    if (a.hints >= p.hints.length) return;
    const h = document.createElement('div');
    h.className = 'hint fade-in';
    h.innerHTML = `<b>ヒント${a.hints + 1}</b>${rich(p.hints[a.hints])}`;
    $('#hints').appendChild(h);
    math(h);
    a.hints++;
    updateActions();
  }

  function judge() {
    let res;
    if (p.type === 'choice') res = { ok: a.choice === 0 };
    else if (p.type === 'nums') res = sameNumberSet(input.value, p.ans);
    else res = equivalent(input.value, p.ans, p.vars || {});
    if (res.error && !res.ok && p.type !== 'choice') {
      $('#ierr').textContent = res.error;
      if (/使えない|形が正しく|括弧|途中|空|必要/.test(res.error)) return; // 書式の誤りは試行に数えない
    }
    a.attempts++;
    if (a.firstCorrect === null) a.firstCorrect = res.ok;
    const fb = $('#feedback');
    if (res.ok) {
      a.correct = true;
      // 自信なしで正解したときは「ヒントあり」と同じ短い間隔（早めに復習）
      const grade = a.attempts > 1 || a.hints > 0 || a.conf === 'low' ? 2 : (a.conf === 'high' ? 4 : 3);
      finish(grade);
      play('correct');
      fb.innerHTML = `<div class="result ok fade-in"><span class="mark">${ICON.ok}</span><div>正解${a.hints ? `<small>ヒント${a.hints}つで到達</small>` : a.attempts > 1 ? '<small>2回目以降で正解</small>' : ''}</div></div>`;
      if (p.type === 'choice') markChoices();
      showSolution();
    } else {
      play('wrong');
      fb.innerHTML = `<div class="result ng fade-in"><span class="mark">${ICON.ng}</span><div>違うようです<small>どこで考え違いをしたか、もう一度確かめてみよう。</small></div></div>
        <div class="btn-row"><button class="btn" id="retry">もう一度考える</button><button class="btn" id="giveup">解答を見る</button></div>`;
      $('#retry').addEventListener('click', () => { fb.innerHTML = ''; if (input) { input.focus(); input.select(); } });
      $('#giveup').addEventListener('click', () => {
        finish(1);
        fb.innerHTML = `<div class="result ng"><span class="mark">${ICON.ng}</span><div>今回は解けず<small>近いうちにもう一度出題します。</small></div></div>`;
        if (p.type === 'choice') markChoices();
        showSolution(true);
      });
      if (p.type === 'choice') { a.choice = null; $$('.choice').forEach(x => x.classList.remove('on')); }
      updateActions();
    }
  }

  function markChoices() {
    $$('.choice').forEach(x => {
      const i = +x.dataset.i;
      if (i === 0) x.classList.add('right'); else if (x.classList.contains('on')) x.classList.add('wrong');
    });
  }

  function revealSketch() {
    graph.setRevealed(true);
    graph.setSketchMode(false);
    a.done = true;
    updateActions();
    const fb = $('#feedback');
    fb.innerHTML = `<div class="label">重ねて見比べよう。予想はどうだった？</div>
      <div class="segment" id="self">
        <button data-g="1">違っていた</button><button data-g="2">一部ずれていた</button><button data-g="3">ほぼ合っていた</button>
      </div>`;
    $$('#self button').forEach(b => b.addEventListener('click', () => {
      const g = Math.min(+b.dataset.g, a.hints ? 2 : 4);
      a.conf = null;
      finish(g, true);
      $$('#self button').forEach(x => { x.disabled = true; x.classList.toggle('on', x === b); });
      showSolution(false, true);
    }));
  }

  function finish(grade, sketch = false) {
    if (a.done && a.grade) return;
    a.done = true;
    a.grade = grade;
    const now = Date.now();
    for (const cid of p.cards) {
      const g = cid === p.cards[0] ? grade : (grade >= 3 ? 3 : null);
      if (g === null || (cid !== p.cards[0] && !state.cards[cid]?.reps)) continue;
      state.cards[cid] = review(state.cards[cid], g, now);
    }
    a.log = recordResult(p.id, grade, { h: a.hints, c: sketch ? null : a.conf, ok: sketch ? grade >= 3 : !!a.firstCorrect, min: Math.max(1, Math.round((now - t0) / 60000)) });
    updateActions();
    $$('#conf button').forEach(x => x.disabled = true);
    if (input) input.readOnly = true;
  }

  function showSolution(gaveUp = false, sketch = false) {
    const fb = $('#feedback');
    const box = document.createElement('div');
    box.className = 'fade-in';
    const names = p.cards.map(id => `<span class="chip plain">${rich(cardById[id].name)}</span>`).join('');
    const key = cardById[p.cards[0]];
    const canGraph = (p.graph || p.graph3) && !sketch;
    box.innerHTML = `
      <div class="solution">
        <div class="title">解答</div>
        <div>${rich(p.sol)}</div>
        <div class="methods">${names}</div>
        <div class="keypoint"><b>要点</b>${rich(key.point)}</div>
      </div>
      ${canGraph ? '<div class="btn-row"><button class="btn" id="showg">グラフで確かめる</button></div><div id="pg" style="margin-top:12px"></div><div class="sliders" id="psl"></div>' : ''}
      <div class="label">${gaveUp ? '次に同じ型を見たら、最初に何をする？' : 'この問題で最初に気づくべきことを1行で'}</div>
      <textarea class="explain" id="explain" placeholder="例：交点の x 座標を出して1/6公式"></textarea>
      <p class="muted" style="margin:6px 2px 0">自分の言葉で書くと、次に初見の問題で方針が立ちやすくなります（任意）。</p>
      <button class="btn primary block" id="next" style="margin-top:14px">${session.i + 1 < session.steps.length ? '次へ' : '結果を見る'}</button>`;
    fb.appendChild(box);
    math(box);
    $('#showg')?.addEventListener('click', (e) => {
      e.target.closest('.btn-row').remove();
      mountGraph($('#pg'), p.graph3 || p.graph, { view: p.view, sliders: $('#psl'), height: 300, three: !!p.graph3 });
    });
    $('#next').addEventListener('click', () => {
      const t = $('#explain').value.trim();
      if (t) {
        state.explains[p.id] = [...(state.explains[p.id] || []), { t: Date.now(), text: t }].slice(-5);
        if (a.log) a.log.note = t;
        save();
      }
      nextStep();
    });
  }

  updateActions();
  if (input) setTimeout(() => input.focus({ preventScroll: true }), 50);
}

// 問題管理表の問題：入力用の答えがあれば入力して自動採点、なければ紙に解いて自己採点
// 並びは左から 不正解 → 一部正解 → 完答（良い方が右）
const SELF = [
  { id: 'none', label: '不正解', icon: 'none' },
  { id: 'part', label: '一部正解', icon: 'part' },
  { id: 'full', label: '完答', icon: 'full' },
];
const CONF_ICON = { low: 'low', mid: 'mid', high: 'high' };
const KEYS = ['^', '(', ')', '/', '√', 'π', 'e', 'sin', 'cos', 'log', ',', '<', '>', '≦', '≧', '±', '|'];

function labelHTML(label) {
  if (!label) return '';
  return esc(label);
}

function renderWritten(step, e) {
  const b = getBody(e.id);
  if (!b) { showBanner('<b>問題本文がありません</b>' + esc(e.id)); nextStep(); return; }
  let spec = null;
  try { spec = b.in ? parseSpec(b.in) : null; } catch (err) { spec = null; }
  const mode = answerMode();
  if (mode === 'self') spec = null;                       // 自己採点：入力用の答えがあっても使わない
  const useChoice = mode === 'choice' && !!spec && Array.isArray(b.ch) && b.ch.some(Boolean);
  const t0 = Date.now();
  currentFigure = b.fg ? { fg: b.fg, revealed: () => !!a.revealed } : null;
  const a = { conf: null, hint: false, revealed: false, sg: null, feel: null, log: null, min: null, attempts: 0, results: null, firstAllOk: null, disputes: [] };
  // 入力欄の状態：fields[k] = { f, part, mode: 'plain'|'cases', text, rows }
  const fields = [];
  if (spec) spec.parts.forEach((p, pi) => p.fields.forEach(f => fields.push({ f, part: p.n, pi, mode: 'plain', text: '', rows: [{ cond: '', val: '' }, { cond: '', val: '' }] })));
  // 選択式：選択肢のある欄はボタンで選ぶ（b.ch[k] の先頭が正解。並びは毎回混ぜる）。選択肢のない欄は入力のまま
  if (useChoice) fields.forEach((x, k) => {
    const opts = b.ch[k];
    if (opts && x.f.kind !== 'self') { x.mode = 'choice'; x.opts = opts; x.order = shuffle(opts.map((_, i) => i)); x.pick = null; }
  });
  const typedFields = fields.filter(x => x.f.kind !== 'self' && x.mode !== 'choice');
  const inputNote = mode === 'choice' && spec && !useChoice ? '<p class="muted pen">この問題には選択肢がないので、答えを入力します。</p>' : '';
  const autoFields = fields.filter(x => x.f.kind !== 'self');
  const selfParts = spec ? [...new Set(fields.filter(x => x.f.kind === 'self').map(x => x.part))] : [];
  let focused = null;

  view.innerHTML = `
    <div class="fade-in written">
      ${topBar()}
      <div class="meta">
        ${metaChips(e)}
        <span class="chip plain timer" id="clock">0:00</span>${bmButton(e.id)}${b.fg ? figButton(b.fg) : ''}${graphButton()}
        <span class="count">${session.i + 1} / ${session.steps.length}</span>
      </div>
      ${whyHTML()}
      <div class="question qhtml">${bigOps(b.q)}</div>
      ${reviewStatusHTML(e)}
      ${spec ? inputNote + '<div id="inputs" class="inputs"></div>' : '<p class="muted pen">この問題は紙に解いてから、答え合わせで自己採点します。</p>'}
      <div id="conf"><div class="label">${spec ? '判定の前に' : '答え合わせの前に'}：どのくらい自信がある？</div>
        <div class="segment conf">${CONF.map(c => `<button data-c="${c.id}">${ICON[CONF_ICON[c.id]]}<span>${c.label}</span></button>`).join('')}</div></div>
      <div class="btn-row" id="actions"></div>
      <div class="hint-list" id="hints"></div>
      <div id="feedback"></div>
      <div class="pid muted">${esc(e.id)}</div>
    </div>`;
  math($('.question'));
  bindQuit();
  const clock = $('#clock');
  const tick = () => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    clock.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    if (e.t && sec > e.t * 60) clock.classList.add('over');
    birdCheckBreak();
  };
  timer = setInterval(tick, 1000);

  // ---------- 入力欄
  function drawInputs() {
    if (!spec) return;
    const box = $('#inputs');
    const byPart = {};
    fields.forEach((x, k) => { (byPart[x.part] = byPart[x.part] || []).push(k); });
    box.innerHTML = Object.entries(byPart).map(([n, ks]) => `
      <div class="part">
        ${n ? `<div class="pn">(${esc(n)})</div>` : ''}
        <div class="pf">${ks.map(k => fieldHTML(k)).join('')}</div>
      </div>`).join('') + (typedFields.length ? `<div class="keypad sticky" id="kp">${KEYS.map(k => `<button type="button" data-k="${esc(k)}">${esc(k)}</button>`).join('')}${extraKeys()}</div>` : '');
    math(box);
    bindInputs();
  }
  function extraKeys() {
    const letters = new Set();
    for (const x of typedFields) for (const ch of (x.f.src || '').match(/[α-ω]/g) || []) letters.add(ch);
    return [...letters].map(k => `<button type="button" data-k="${k}">${k}</button>`).join('') + '<button type="button" data-k="または" class="wide">または</button>';
  }
  function fieldHTML(k) {
    const x = fields[k], f = x.f;
    const res = a.results && a.results[k];
    const mark = res ? (res.ok === true ? `<span class="fmark ok">${ICON.ok}</span>` : res.ok === false ? `<span class="fmark ng">${ICON.ng}</span>` : '') : '';
    const lab = f.label ? `<span class="flabel">${labelHTML(f.label)}</span>` : '';
    if (f.kind === 'self') {
      return `<div class="field self">${lab}<span class="selfnote">${ICON.self} ${esc(f.sub === '証明' ? '証明' : f.sub === '図示' ? '図示' : '記述')}：紙に書いて、答え合わせで自己採点</span></div>`;
    }
    if (x.mode === 'choice') {
      const done = !!res || a.revealed;
      return `<div class="field pick ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
        ${lab || mark ? `<div class="frow">${lab}${mark}</div>` : ''}
        <div class="choices opts">${x.order.map(i => {
          const cls = done ? (i === 0 ? 'right' : i === x.pick ? 'wrong' : '') : (i === x.pick ? 'on' : '');
          return `<button class="choice ${cls}" data-k="${k}" data-i="${i}" ${done ? 'disabled' : ''}>$\\displaystyle ${esc(x.opts[i])}$</button>`;
        }).join('')}</div>
      </div>`;
    }
    const canCases = f.kind === 'expr' || f.kind === 'cases';
    const unit = fieldUnit(f);
    const locked = a.revealed || (res && res.ok === true);
    if (x.mode === 'cases') {
      return `<div class="field cases ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
        <div class="frow">${lab}<span class="muted">場合分け</span>${mark}${canCases && !locked ? `<button class="mini" data-act="plain" data-k="${k}">場合分けをやめる</button>` : ''}</div>
        ${x.rows.map((r, i) => `<div class="caserow">
          <input class="answer-input cond" data-k="${k}" data-row="${i}" data-part="cond" value="${esc(r.cond)}" placeholder="条件　例：a<0" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          <span class="arrow">→</span>
          <input class="answer-input val" data-k="${k}" data-row="${i}" data-part="val" value="${esc(r.val)}" placeholder="値" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          ${!locked && x.rows.length > 1 ? `<button class="mini del" data-act="delrow" data-k="${k}" data-row="${i}" aria-label="この場合を消す">×</button>` : ''}
        </div>`).join('')}
        ${!locked ? `<button class="mini add" data-act="addrow" data-k="${k}">＋ 場合を追加</button>` : ''}
        ${res && res.error ? `<div class="inline-err">${esc(res.error)}</div>` : ''}
      </div>`;
    }
    return `<div class="field ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
      <div class="answer-row">
        ${lab}
        <input class="answer-input" data-k="${k}" value="${esc(x.text)}" placeholder="${esc(fieldHint(f) || (f.kind === 'expr' ? '答えを入力' : ''))}" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="text">
        ${unit ? `<span class="unit">${esc(unit)}</span>` : ''}
        ${mark}
      </div>
      <div class="preview" data-pv="${k}"></div>
      ${canCases && !locked ? `<button class="mini" data-act="cases" data-k="${k}">${ICON.cases} 場合分けする</button>` : ''}
      ${res && res.error ? `<div class="inline-err">${esc(res.error)}</div>` : ''}
    </div>`;
  }
  function preview(k) {
    const x = fields[k], pv = $(`[data-pv="${k}"]`);
    if (!pv) return;
    const v = x.text.trim();
    if (!v || /^-?\d+(\.\d+)?$/.test(v)) { pv.textContent = ''; return; }
    try {
      const t = x.f.kind === 'range' ? condTeX(v) : x.f.kind === 'set' ? v.split(/[,，、]/).map(s => exprTeX(s.trim()) ?? s).join(',\\ ') : (exprTeX(v.replace(/^[^=<>]*=(?!=)/, '')) ?? null);
      if (t == null) throw new Error();
      tex(pv, t); pv.className = 'preview';
    } catch { pv.textContent = '…'; pv.className = 'preview err'; }
  }
  function bindInputs() {
    $$('#inputs .choice').forEach(btn => btn.addEventListener('click', () => {
      const x = fields[+btn.dataset.k];
      if (a.results || a.revealed) return;
      x.pick = +btn.dataset.i;
      $$(`#inputs .choice[data-k="${btn.dataset.k}"]`).forEach(o => o.classList.toggle('on', o === btn));
      play('tap');
      actions();
    }));
    $$('#inputs input').forEach(inp => {
      const k = +inp.dataset.k, x = fields[k];
      inp.addEventListener('focus', () => { focused = inp; });
      inp.addEventListener('input', () => {
        if (inp.dataset.row != null) x.rows[+inp.dataset.row][inp.dataset.part] = inp.value;
        else { x.text = inp.value; preview(k); }
        if (a.results && a.results[k]) { a.results[k] = null; }
        actions();
      });
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#judge')?.click(); } });
      if (inp.dataset.row == null) preview(k);
    });
    $$('#inputs [data-act]').forEach(btn => btn.addEventListener('click', () => {
      const k = +btn.dataset.k, x = fields[k];
      if (btn.dataset.act === 'cases') { x.mode = 'cases'; if (x.text) x.rows[0].val = x.text; }
      if (btn.dataset.act === 'plain') x.mode = 'plain';
      if (btn.dataset.act === 'addrow') x.rows.push({ cond: '', val: '' });
      if (btn.dataset.act === 'delrow') x.rows.splice(+btn.dataset.row, 1);
      if (a.results) a.results[k] = null;
      drawInputs(); actions();
      const target = $(`#inputs [data-k="${k}"] input:not([readonly])`); target && target.focus();
    }));
    $$('#kp button').forEach(btn => btn.addEventListener('mousedown', (ev) => ev.preventDefault()));
    $$('#kp button').forEach(btn => btn.addEventListener('click', () => {
      const inp = focused && document.body.contains(focused) ? focused : $('#inputs input:not([readonly])');
      if (!inp || inp.readOnly) return;
      const key = btn.dataset.k;
      const ins = { 'sin': 'sin(', 'cos': 'cos(', 'log': 'log(', '√': 'sqrt(', '≦': '<=', '≧': '>=', 'または': ' または ' }[key] ?? key;
      const st = inp.selectionStart ?? inp.value.length, en = inp.selectionEnd ?? st;
      inp.value = inp.value.slice(0, st) + ins + inp.value.slice(en);
      inp.focus(); inp.setSelectionRange(st + ins.length, st + ins.length);
      inp.dispatchEvent(new Event('input'));
    }));
  }

  $$('#conf button').forEach(btn => btn.addEventListener('click', () => {
    if (a.revealed || a.attempts) return;
    a.conf = btn.dataset.c;
    $$('#conf button').forEach(x => x.classList.toggle('on', x === btn));
    play('tap');
    actions();
  }));

  function filled() {
    return autoFields.every(x => x.mode === 'choice' ? x.pick !== null : x.mode === 'cases' ? x.rows.some(r => r.cond.trim() && r.val.trim()) : x.text.trim());
  }
  function actions() {
    const box = $('#actions');
    if (a.revealed) { box.innerHTML = ''; return; }
    const hintBtn = b.k && !a.hint ? `<button class="btn ghost" id="hint">${ICON.hint} ヒント：考え方</button>` : '';
    if (!spec) {
      box.innerHTML = `${hintBtn}<button class="btn primary" id="reveal" ${a.conf ? '' : 'disabled'}>答え合わせ</button>`;
      $('#reveal').addEventListener('click', () => reveal());
    } else {
      const ready = a.conf && filled();
      box.innerHTML = `${hintBtn}<button class="btn primary" id="judge" ${ready ? '' : 'disabled'}>${a.attempts ? 'もう一度判定' : '判定'}</button>
        ${a.attempts ? '<button class="btn" id="giveup">答えを見る</button>' : ''}`;
      $('#judge').addEventListener('click', judge);
      $('#giveup')?.addEventListener('click', () => reveal());
    }
    $('#hint')?.addEventListener('click', () => {
      a.hint = true;
      const h = document.createElement('div');
      h.className = 'hint fade-in';
      h.innerHTML = `<b>考え方</b>${b.k}`;
      $('#hints').appendChild(h);
      math(h);
      actions();
    });
  }

  function checkOne(x) {
    if (x.f.kind === 'self') return { ok: null };
    if (x.mode === 'choice') return { ok: x.pick === 0, choice: true };
    const r = checkField(x.f, x.mode === 'cases' ? { mode: 'cases', rows: x.rows } : { mode: 'plain', text: x.text });
    return r.undecided ? { ...r, ok: null, part: x.part } : r;   // 同値を確かめられない欄は自己採点に回す（不正解にしない）
  }
  // 自己採点する小問：もともと自己採点の小問 ＋ 自動で確かめられなかった欄の小問
  const selfNow = () => [...new Set([...selfParts, ...(a.results || []).filter(r => r && r.undecided).map(r => r.part)])];
  function judge() {
    const res = fields.map(checkOne);
    // 書き方の誤りだけなら、試行に数えずに知らせる
    if (res.some(r => r.syntax)) {
      a.results = res.map(r => r.syntax ? r : null);
      drawInputs(); actions(); play('wrong');
      return;
    }
    a.attempts++;
    a.results = res;
    const auto = res.filter(r => r.ok !== null);
    const allOk = auto.every(r => r.ok);
    if (a.firstAllOk === null) a.firstAllOk = allOk;
    drawInputs();
    if (allOk) { play('correct'); reveal(); return; }
    play('wrong');
    if (useChoice) { reveal(); return; }                    // 選択式はやり直しなし（当てずっぽうで正解にならないように）
    const fb = $('#feedback');
    const nOk = auto.filter(r => r.ok).length;
    fb.innerHTML = `<div class="result ng fade-in"><span class="mark">${ICON.ng}</span><div>${nOk ? `${auto.length}つのうち${nOk}つ正解` : '違うようです'}<small>×の欄を見直して、もう一度判定できます。</small></div></div>`;
    actions();
  }

  function reveal() {
    a.revealed = true;
    $$('[data-fig-sheet].locked').forEach(x => { x.classList.remove('locked'); x.title = '問題の図を開く'; });
    a.min = Math.max(1, Math.round((Date.now() - t0) / 60000));
    stopTimer();
    $$('#conf button').forEach(x => x.disabled = true);
    if (spec) {
      // 判定していない欄は、いま判定する（答えを見る前の最終状態）
      a.results = fields.map((x, k) => (a.results && a.results[k]) || checkOne(x));
      drawInputs();
    }
    actions();
    const fb = $('#feedback');
    const autoRes = spec ? a.results.filter(r => r.ok !== null) : [];
    const autoAll = autoRes.length && autoRes.every(r => r.ok);
    const answerKey = spec ? specAnswerHTML() : `<div class="ans qhtml">${b.a}</div>`;
    const sp = selfNow();
    const needSelf = !spec || sp.length > 0;   // 自己採点がある＝先に解答・解説を見せてから聞く
    fb.innerHTML = `
      ${spec && autoRes.length ? `<div id="autores">${autoBanner()}</div>` : ''}
      <div class="solution anskey-box fade-in">
        <div class="ansrow big"><span class="al">答</span><div class="aa">${answerKey}</div></div>
        ${spec ? `<details class="orig"><summary>問題管理表の答えの表記</summary><div class="qhtml">${b.a}</div></details>` : ''}
      </div>
      ${spec && autoRes.some(r => !r.ok && !r.choice) ? '<p class="muted dispute-note">自分の答えも正しいはずなのに×のときは、欄の横の「判定がおかしい？」を押してください。記録に残り、テスト記録のCSVにも出ます。</p>' : ''}
      ${needSelf ? solutionHTML() : ''}
      ${needSelf ? `<div class="label">${spec ? `解答と見比べて、自己採点の小問（${sp.map(n => n ? `(${n})` : '').join('')}）はどうだった？` : '解答と見比べて、自分の答案はどうだった？'}</div>
        <div class="segment self" id="self">${SELF.map(x => `<button data-g="${x.id}">${ICON[x.icon]}<span>${x.label}</span></button>`).join('')}</div>` : ''}
      <div id="after"></div>`;
    math(fb);
    mountAnswerFigures(fb);
    mountRichHost(fb, b.q);
    addDisputeButtons();
    $$('#self button').forEach(btn => btn.addEventListener('click', () => grade(btn.dataset.g)));
    if (spec && !sp.length) grade(null);
  }

  function solutionHTML() {
    return `<div class="solution fade-in" id="solbox">
        <div class="title">解答・解説</div>
        <div class="qhtml sol">${solutionSections(formatSolution(b.s)) || '（解説なし）'}</div>
        ${b.af ? answerFigureHTML(b.af) : ''}
        ${b.k ? `<div class="keypoint"><b>核となるアイデア</b>${b.k}</div>` : ''}
        ${techChipsHTML(e.id)}
        ${e.th || e.tg ? `<div class="methods">${e.th ? `<span class="chip plain">${e.th}</span>` : ''}${(e.tg || []).map(t => `<span class="chip plain">${esc(t)}</span>`).join('')}</div>` : ''}
        ${glossaryHTML(b.q + b.s + b.k)}
      </div><div class="kb-host" data-pid="${esc(e.id)}"></div><div class="rx-host" data-pid="${esc(e.id)}"></div>`;
  }

  function specAnswerHTML() {
    return `<div class="anskey">${spec.parts.map(p => `<div class="akrow">${p.n ? `<span class="pn">(${esc(p.n)})</span>` : ''}<span>${p.fields.map(f => {
      if (f.kind === 'self') return `<span class="muted">${esc(f.sub)}${f.text ? '：' + esc(f.text) : '（解説を参照）'}</span>`;
      const lab = f.label ? `${labelHTML(f.label)} ＝ ` : '';
      return `<span class="akf">${lab}$\\displaystyle ${esc(fieldTeX(f))}$</span>`;
    }).join('')}</span></div>`).join('')}</div>`;
  }

  function addDisputeButtons() {
    if (!spec || !a.results) return;
    fields.forEach((x, k) => {
      const r = a.results[k];
      if (!r || r.ok !== false || x.mode === 'choice') return;
      const el = $(`#inputs .field[data-k="${k}"]`);
      if (!el || el.querySelector('.dispute')) return;
      const btn = document.createElement('button');
      btn.className = 'mini dispute';
      btn.textContent = '判定がおかしい？';
      btn.addEventListener('click', () => {
        a.results[k] = { ok: true, disputed: true };
        a.disputes.push(`(${x.part || '-'})${x.f.label ? ' ' + x.f.label : ''}：${x.mode === 'cases' ? x.rows.map(r2 => `${r2.cond}→${r2.val}`).join(' | ') : x.text}`);
        btn.replaceWith(Object.assign(document.createElement('span'), { className: 'muted small', textContent: '正解として記録しました' }));
        if (a.log) { a.log.disp = a.disputes.slice(); save(); }
        el.classList.remove('is-ng'); el.classList.add('is-ok');
        const m = el.querySelector('.fmark'); if (m) { m.className = 'fmark ok'; m.innerHTML = ICON.ok; }
        if (a.sg) regrade();
      });
      el.appendChild(btn);
    });
  }

  function autoScore() {
    const auto = (a.results || []).filter(r => r && r.ok !== null);
    return { n: auto.length, ok: auto.filter(r => r.ok).length };
  }
  function combine(selfSg) {
    const { n, ok } = autoScore();
    if (!spec) return selfSg;
    const autoSg = !n ? null : ok === n ? 'full' : ok === 0 ? 'none' : 'part';
    if (!selfSg) return autoSg;
    if (!autoSg) return selfSg;
    if (autoSg === selfSg) return autoSg;
    return (autoSg === 'none' && selfSg === 'none') ? 'none' : 'part';
  }
  let selfChoice = null;
  function autoBanner() {
    const autoRes = (a.results || []).filter(r => r && r.ok !== null);
    const autoAll = autoRes.every(r => r.ok);
    return `<div class="result ${autoAll ? 'ok' : 'ng'} fade-in"><span class="mark">${autoAll ? ICON.ok : ICON.ng}</span><div>${autoAll ? (a.attempts > 1 ? '正解（2回目以降）' : '正解') : `${useChoice ? '答え' : '入力した答え'}：${autoRes.filter(r => r.ok).length} / ${autoRes.length} 正解`}${a.hint ? '<small>ヒントあり</small>' : ''}</div></div>`;
  }
  // 「判定がおかしい？」で採点が変わったとき：記録と表示を直す（復習の予定は、この回の前の状態から計算し直す）
  function regrade() {
    const sg = combine(selfChoice);
    const ar = $('#autores'); if (ar) ar.innerHTML = autoBanner();
    if (sg === a.sg) return;
    a.sg = sg;
    const v = $('.verdict');
    if (v) { v.className = `verdict v-${sg}`; v.innerHTML = `${ICON[sg]}<b>${SELF.find(x => x.id === sg).label}</b>`; }
    if (a.log) {
      a.log.sg = sg; a.log.ok = sg === 'full';
      a.log.g = gradeOf(sg);
      state.pstat[e.id] = review(a.prevStat, a.log.g, a.log.t);
      const r = [...session.results].reverse().find(x => x.pid === e.id);
      if (r) r.grade = a.log.g;
      save();
    }
  }
  function gradeOf(sg) {
    // 選択式で正解したときは、思い出して書けたときより定着が弱いとみて「確実」でも 3 まで。
    // 自信なしで正解したときは「ヒントあり」と同じ 2（早めに復習）
    return sg === 'full' ? (a.hint || a.attempts > 1 || a.conf === 'low' ? 2 : a.conf === 'high' && !useChoice ? 4 : 3) : sg === 'part' ? 2 : 1;
  }

  function grade(selfSg) {
    if (a.sg) return;
    selfChoice = selfSg;
    const sg = combine(selfSg);
    a.sg = sg;
    a.prevStat = state.pstat[e.id];
    $$('#self button').forEach(x => { x.disabled = true; x.classList.toggle('on', x.dataset.g === selfSg); });
    play(sg === 'full' ? 'full' : sg === 'part' ? 'part' : 'wrong');
    a.log = recordResult(e.id, gradeOf(sg), { h: a.hint ? 1 : 0, c: a.conf, ok: sg === 'full', sg, min: a.min, in: spec ? 1 : 0, md: useChoice ? 'choice' : spec ? 'input' : 'self', disp: a.disputes.length ? a.disputes.slice() : undefined });
    const after = $('#after');
    after.innerHTML = `
      <div class="verdict v-${sg} fade-in">${ICON[sg]}<b>${SELF.find(x => x.id === sg).label}</b></div>
      ${confNoteHTML(sg, a.conf, $('#solbox') ? '' : b.k)}
      ${recallHTML(e.id)}
      ${$('#solbox') ? '' : solutionHTML()}
      <div class="label">手応え（任意）</div>
      <div class="feel" id="feel">${FEEL.map(f => `<button data-k="${f.k}"><b>${f.k}</b><span>${f.label}</span></button>`).join('')}</div>
      <div class="label">${sg === 'full' ? 'この問題で最初に気づくべきことを1行で（任意）' : 'どこで詰まった？（任意）'}</div>
      <textarea class="explain" id="explain" placeholder="${sg === 'full' ? '例：交点の x 座標を出して1/6公式' : '例：(2) の場合分けで a=1 を落とした'}"></textarea>
      <div class="btn-row">
        ${similarTo(state, e.id, session.steps.map(st => st.pid), TECH && TECH.byProblem) ? `<button class="btn" id="similar">類題を1問追加</button>` : ''}
        <button class="btn primary" id="next">${session.i + 1 < session.steps.length ? '次へ' : '結果を見る'}</button>
      </div>`;
    math(after); mountAnswerFigures(after); mountRichHost(after, b.q);
    $('#similar')?.addEventListener('click', (ev) => addSimilar(e.id, ev.currentTarget));
    bindRecall(e.id, sg);
    $$('#feel button').forEach(btn => btn.addEventListener('click', () => {
      a.feel = +btn.dataset.k;
      $$('#feel button').forEach(x => x.classList.toggle('on', x === btn));
    }));
    $('#next').addEventListener('click', () => {
      const t = $('#explain').value.trim();
      if (a.log) { if (t) a.log.note = t; if (a.feel) a.log.feel = a.feel; if (a.disputes.length) a.log.disp = a.disputes.slice(); }
      if (t) state.explains[e.id] = [...(state.explains[e.id] || []), { t: Date.now(), text: t }].slice(-5);
      save();
      nextStep();
    });
  }

  drawInputs();
  actions();
}

// 自信度と結果のずれへの一言：正解だが自信なし → 早めに復習／確実なのに解けず → 思い込みの確認
function confNoteHTML(sg, conf, key) {
  if (sg === 'full' && conf === 'low') return `<p class="conf-note fade-in">自信がないまま正解しました。定着しきっていないので、早めに復習に出します。</p>`;
  if (sg !== 'full' && conf === 'high') return `<div class="conf-note warn fade-in"><b>「確実」だったのに解けませんでした。</b>思い込みや見落としがなかったか、解説の「核となるアイデア」と照らし合わせてください。復習でも優先して出します。${key ? `<div class="keypoint">${key}</div>` : ''}</div>`;
  return '';
}
// 解法の想起（任意の1タップ）：主な解法がある問題で、解法を知らされていない演習のときだけ聞く。
// 答えは直前の記録に r（1=すぐ浮かんだ 2=考えるうちに気づいた 3=浮かばなかった・別の方法で解いた）として残し、解法の習熟の判定に使う
// 画面では左から「浮かばなかった → 考えるうちに気づいた → すぐ浮かんだ」の順に並べる（記録の値 r は変えない）
const RECALL = [[3, '浮かばなかった・別の方法'], [2, '考えるうちに気づいた'], [1, 'すぐ浮かんだ']];
function recallMain(pid) {
  if (!TECH || (session && session.cfg && session.cfg.tech)) return null;
  const m = (TECH.byProblem.get(pid) || []).find(x => x.main);
  return m ? TECH.byId.get(m.id) : null;
}
function recallHTML(pid) {
  const t = recallMain(pid);
  if (!t) return '';
  return `<div class="recall" id="recall"><p class="small" style="margin:0 0 6px">この問題の主な解法「<a href="#tech=${esc(t.id)}">${techText(t.name)}</a>」は、問題を見て浮かびましたか？<span class="muted">（任意）</span></p>
    <div class="seg3">${RECALL.map(([v, l]) => `<button class="btn small" data-r="${v}">${l}</button>`).join('')}</div><p class="small recall-msg" id="recallmsg"></p></div>`;
}
function bindRecall(pid, sg) {
  const t = recallMain(pid);
  if (!t) return;
  $$('#recall [data-r]').forEach(b => b.addEventListener('click', () => {
    const v = +b.dataset.r;
    const l = [...state.log].reverse().find(x => x.p === pid);
    if (!l) return;
    l.r = v; save();
    $$('#recall [data-r]').forEach(x => x.classList.toggle('on', x === b));
    const full = sg === 'full';
    const tn = techText(t.name);
    $('#recallmsg').innerHTML = full
      ? (v === 3 ? `記録しました。解法が浮かばずに解けた回は、解法の習熟では「知らされずに完答」に数えません。<a href="#tech=${esc(t.id)}">「${tn}」の着眼点</a>を読んでおくと、次は浮かびやすくなります。` : '記録しました。')
      : (v === 3 ? `記録しました。まず<a href="#tech=${esc(t.id)}">「${tn}」の要点と着眼点</a>を確認してから、類題で使ってみてください。` : '記録しました。解法は浮かんでいたので、解説と自分の答案のどこで分かれたか（計算・場合分け・条件の確認）を見直してください。');
    math($('#recallmsg'));
  }));
}

// 類題を今の問題の次に差し込む
async function addSimilar(pid, btn) {
  const sim = similarTo(state, pid, session.steps.map(st => st.pid), TECH && TECH.byProblem);
  if (!sim) { btn.disabled = true; btn.textContent = '類題が見つかりません'; return; }
  btn.disabled = true; btn.textContent = '読み込んでいます…';
  try { await ensureBodies([sim.id]); } catch (err) { btn.disabled = false; btn.textContent = '類題を1問追加'; toast('類題を読み込めませんでした'); return; }
  const shared = TECH ? (TECH.byProblem.get(sim.id) || []).filter(x => (TECH.byProblem.get(pid) || []).some(y => y.id === x.id)).map(x => x.id) : [];
  session.steps.splice(session.i + 1, 0, { kind: 'problem', pid: sim.id, why: shared.length ? `類題（解法「${plainName(shared[0])}」が共通）` : '類題（同じ分野・共通のタグ）' });
  saveSession();
  btn.textContent = `類題を追加しました（${levelNameOf(sim.lv, sim.f)}）`;
  const nx = $('#next'); if (nx) nx.textContent = '次へ（類題）';
}

function renderSummary() {
  const r = session.results;
  const solo = r.filter(x => x.grade >= 3).length;
  const withHint = r.filter(x => x.grade === 2).length;
  const missed = r.filter(x => x.grade === 1).length;
  const next = nextReviewTime(state);
  const today = dayKey();
  const doneN = state.log.filter(l => dayKey(l.t) === today).length, goal = state.practice.size;
  const first = state.log.length === r.length;
  // 完答できなかった問題の主な解法（重複なし・最大2つ）：次に読むべき解法カード
  const missTech = TECH ? [...new Set(r.filter(x => x.grade < 3).map(x => ((TECH.byProblem.get(x.pid) || []).find(y => y.main) || {}).id).filter(Boolean))].slice(0, 2) : [];
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">おつかれさま</div>
      <h1>${r.length}問 解きました</h1>
      <div class="stat-row">
        <div class="stat"><b>${solo}</b><span>自力で完答</span></div>
        <div class="stat"><b>${withHint}</b><span>一部・ヒントあり</span></div>
        <div class="stat"><b>${missed}</b><span>解けず</span></div>
      </div>
      <div class="panel">
        <p style="margin:0">解けなかった問題は近いうちに、解けた問題は間をあけて復習に出します。${next ? `次の復習は <strong>${relTime(next)}</strong>。` : ''}</p>
        <p class="muted" style="margin:8px 0 0">難しく感じた日の方が、あとで解ける力は伸びています。</p>
      </div>
      ${first ? `<div class="panel"><p style="margin:0"><b>記録の使われ方</b></p><p class="small" style="margin:6px 0 0;line-height:1.8">いま解いた結果から、問題ごとに次に解き直す時期を決め、問題に結びつく解法（考え方の型）ごとに「学習中」などの状態を記録しました。明日からの「今日の演習」は、解き直しの時期が来た問題と、まだ学んでいない解法の問題を組み合わせて出します。様子は<a href="#map">定着度</a>で見られます。</p></div>` : ''}
      ${missTech.length ? `<h2>次に読むとよい解法</h2><p class="muted small" style="margin:-4px 0 6px">完答できなかった問題の主な解法です。要点と着眼点を確認してから類題に進むと、同じところでつまずきにくくなります。</p><div class="tech-list">${missTech.map(id => `<a class="tech-row" href="#tech=${esc(id)}"><span class="nm">${techText(techName(id))}</span><span class="muted small">›</span></a>`).join('')}</div>` : ''}
      <p class="sub" style="margin:14px 2px 0">今日 ${doneN} / ${goal}問${doneN >= goal ? '　今日の目標を達成しました。' : `　あと ${goal - doneN}問で今日の目標です。`}</p>
      <div class="btn-row">
        <button class="btn${doneN < goal ? ' primary' : ''}" id="more">${session.cfg && session.cfg.today ? (doneN < goal ? '続けて今日の演習' : 'もう一度今日の演習') : '同じ条件でもう一度'}</button>
        <button class="btn${doneN >= goal ? ' primary' : ''}" id="home">ホームへ</button>
      </div>
    </div>`;
  math(view);
  play('finish');
  setTimeout(() => birdSay(birdMessage('summary', { solo, missed, n: r.length }), { sound: false }), 600);
  $('#home').addEventListener('click', () => { session = null; route(); });
  $('#more').addEventListener('click', () => {
    const cfg = session.cfg || { size: 8 };
    if (cfg.collection) { openCollection(cfg.collection); return; }
    if (cfg.ids) { openIds(cfg.ids); return; }
    const steps = cfg.today ? todayPlan({ levels: cfg.levels, size: cfg.size }, weakestField(cfg.fields || curFields())).steps : cfg.review ? pickReview(state, cfg) : pickPractice(state, cfg);
    if (!steps.length) { toast('今は出題できる問題がありません'); return; }
    startSession(steps, cfg);
  });
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- グラフ ----------
const DEFAULT_EXPRS = ['y=e^(-(x-m)^2/(2s^2))/(s sqrt(2pi))', 'm=0', 's=1'];
const PRESETS = [
  { name: '正規分布の密度', exprs: ['y=e^(-(x-m)^2/(2s^2))/(s sqrt(2pi))', 'm=0', 's=1'] },
  { name: 'テイラー近似', exprs: ['y=sin(x)', 'y=x-x^3/6+x^5/120-x^7/5040'] },
  { name: '一様収束しない関数列', exprs: ['y=x^n', 'n=5', 'y=0'] },
  { name: 'フーリエ級数（矩形波）', exprs: ['y=4/pi(sin(x)+sin(3x)/3+sin(5x)/5+sin(7x)/7+sin(9x)/9)'] },
  { name: 'カージオイド（極方程式）', exprs: ['r=a(1+cos(θ))', 'a=1'] },
  { name: 'リサジュー曲線', exprs: ['(sin(3t), sin(2t)) t:0..7'] },
  { name: '楕円曲線', exprs: ['y^2=x^3-x+c', 'c=0'] },
  { name: '2次形式の等高線', exprs: ['x^2+b x y+y^2=1', 'b=1'] },
  { name: 'ニュートン法の接線', exprs: ['y=x^3-2x-5', 'y=(3a^2-2)(x-a)+a^3-2a-5', 'a=3'] },
];

const PRESETS3 = [
  { name: '鞍点', exprs: ['z=x^2-y^2'] },
  { name: '球と平面', exprs: ['x^2+y^2+z^2=4', 'x+y+z=k', 'k=1'] },
  { name: '楕円面', exprs: ['x^2/4+y^2+z^2/2=1'] },
  { name: 'らせん', exprs: ['(cos(t), sin(t), t/4) t:-10..10'] },
  { name: '円柱と平面', exprs: ['(cos(u), sin(u), v) u:0..2pi v:-3..3', 'z=y+a', 'a=0'] },
  { name: '回転体', exprs: ['(v, sin(v)cos(u), sin(v)sin(u)) u:0..2pi v:0..pi'] },
  { name: '曲面と接平面', exprs: ['z=x^2+y^2', 'z=2a(x-a)+a^2', 'a=1'] },
  { name: '極値と鞍点', exprs: ['z=x y e^(-(x^2+y^2)/2)'] },
  { name: 'トーラス', exprs: ['((2+cos(v))cos(u), (2+cos(v))sin(u), sin(v)) u:0..2pi v:0..2pi'] },
  { name: 'メビウスの帯', exprs: ['((2+v cos(u/2))cos(u), (2+v cos(u/2))sin(u), v sin(u/2)) u:0..2pi v:-0.6..0.6'] },
  // 空間ベクトル（p が動く点の位置ベクトル。plane.js の vector3 が読む）
  { name: 'ベクトル：直線と平面', exprs: ['A=(1,0,2)', 'a=(1,2,2)', 'p=A+ta', 'n=(2,-1,1)', 'n·(p-A)=0'] },
  { name: 'ベクトル：三角形', exprs: ['A=(2,0,0)', 'B=(0,2,0)', 'C=(0,0,2)', 'p=A+s(B-A)+t(C-A), s>=0, t>=0, s+t<=1', 'p=A+t(B-A), 0<=t<=1'] },
  { name: 'ベクトル：球', exprs: ['A=(1,1,0)', '|p-A|=r', 'r=2', 'B=(0,0,3)', '(p-B)·(p-A)=0'] },
  { name: 'ベクトル：外積', exprs: ['a=(2,0,1)', 'b=(0,2,1)', 'a×b', 'p=sa+tb, 0<=s<=1, 0<=t<=1', '|a×b|'] },
];

// 複素数平面・ベクトルの例（plane.js が解析する）
const PRESETS_C = [
  { name: '円・アポロニウス', exprs: ['|z-1|=2', '|z+1|=2|z-1|', 'α=1+i', '|z-α|=k', 'k=1'] },
  { name: '垂直二等分線', exprs: ['α=2+i', 'β=-1+2i', '|z-α|=|z-β|'] },
  { name: '偏角', exprs: ['arg(z)=π/4', 'arg((z-1)/(z+1))=π/2'] },
  { name: '1の3乗根', exprs: ['z^3=1', '|z|=1'] },
  { name: '領域', exprs: ['1<=|z|<=2, Re(z)>=0'] },
  { name: '回転', exprs: ['α=2+i', 'β=α(cos(θ)+i sin(θ))', 'θ=1', '|z|=|α|'] },
  { name: '曲線 z(t)', exprs: ['z=e^(it)+e^(3it)/3 t:0..2π'] },
];
const PRESETS_V = [
  { name: '直線と線分', exprs: ['A=(1,3)', 'B=(4,1)', 'p=A+t(B-A)', 'p=A+t(B-A), 0<=t<=1'] },
  { name: '円', exprs: ['A=(1,1)', 'B=(4,3)', '|p-A|=2', '(p-A)·(p-B)=0'] },
  { name: '三角形の内部', exprs: ['a=(3,1)', 'b=(1,2)', 'p=sa+tb, s>=0, t>=0, s+t<=1'] },
  { name: '平行四辺形', exprs: ['a=(3,0)', 'b=(1,2)', 'p=sa+tb, 0<=s<=1, 0<=t<=1', 'a+b'] },
  { name: '法線ベクトル', exprs: ['n=(1,2)', 'A=(2,1)', 'n·(p-A)=0', 'n·A'] },
  { name: '内分点', exprs: ['A=(0,3)', 'B=(5,0)', 'P=(2A+3B)/5', 'p=A+t(B-A), 0<=t<=1'] },
];
// グラフのモードは3つ：平面（ベクトルを含む）・空間（ベクトルを含む）・複素数平面。旧版の「ベクトル」は平面に入った
const GMODES = [['2d', '平面'], ['3d', '空間'], ['complex', '複素数平面']];
const gmodeOf = (m) => (m === 'vector' ? '2d' : GKEYS[m] ? m : '2d');
const GKEYS = { '2d': 'graphExprs', complex: 'graphCExprs', vector: 'graphVExprs', '3d': 'graph3Exprs' };
const GSYNTAX = {
  '2d': `<code>y=x^2-2x</code> 関数　<code>x^2+y^2=4</code> 陰関数　<code>y&gt;=x^2</code> 領域<br>
        <code>x^2&lt;=y&lt;=x+2</code> 連立不等式　<code>(cos t, sin t)</code> 媒介変数　<code>r=1+cos θ</code> 極座標<br>
        <code>(1,2)</code> 点　<code>a=2</code> などの文字はスライダーになります。<code>(t, t^2) t:-1..2</code> で t の範囲。<br>
        関数：sin cos tan log（自然対数）exp sqrt abs、定数 pi e。グラフをタップすると座標を表示。<br>
        <b>ベクトル</b>（p が動く点の位置ベクトル）：小文字 <code>a=(2,1)</code> は矢印、大文字 <code>A=(1,3)</code> は点。<br>
        <code>p=A+t(B-A)</code> 直線　<code>…, 0&lt;=t&lt;=1</code> 線分　<code>|p-A|=2</code> 円　<code>(p-A)·(p-B)=0</code> AB が直径の円<br>
        <code>p=sa+tb, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 領域　<code>n·(p-A)=0</code> 法線ベクトルと直線　<code>a·b</code> 内積の値`,
  complex: `z が動く点（z = x + yi）。<code>|z-1|=2</code> 円　<code>arg(z)=π/4</code> 半直線　<code>|z-α|=|z-β|</code> 垂直二等分線<br>
        <code>1&lt;=|z|&lt;=2, Re(z)&gt;=0</code> 領域（カンマで「かつ」）　<code>|z|=1, Im(z)&gt;=0</code> 条件つきの曲線<br>
        <code>z^3=1</code> 方程式の解を点で　<code>α=1+2i</code> 点（以後 α として使える）　<code>z=e^(it) t:0..π</code> 曲線<br>
        関数：Re Im conj（共役）arg abs（|z|）sqrt exp log sin cos。<code>k=1</code> などの文字はスライダー。`,
  vector: `p が動く点の位置ベクトル（p = (x, y)）。小文字 <code>a=(2,1)</code> は矢印、大文字 <code>A=(1,3)</code> は点。<br>
        <code>p=A+t(B-A)</code> 直線　<code>p=A+t(B-A), 0&lt;=t&lt;=1</code> 線分　<code>|p-A|=2</code> 円　<code>(p-A)·(p-B)=0</code> AB が直径の円<br>
        <code>p=sa+tb, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 領域（s, t は1次まで）　<code>n·(p-A)=0</code> 法線ベクトルと直線　<code>a·b</code> 内積の値<br>
        内積は <code>·</code> か <code>*</code>（ベクトルどうしの積は内積）。<code>|a|</code> は大きさ。<code>k=1</code> などの文字はスライダー。`,
  '3d': `<code>z=x^2-y^2</code> 曲面　<code>x+2y+3z=6</code> 平面　<code>x^2+y^2+z^2=4</code> 球（z について2次までの式）<br>
        <code>(cos t, sin t, t/4) t:0..12</code> 空間曲線　<code>(cos u, sin u, v) u:0..2pi v:-2..2</code> 媒介変数曲面<br>
        <code>(1,2,3)</code> 点　<code>a=2</code> などの文字はスライダー。1本指で回転、2本指・＋−で表示範囲を変更。<br>
        <b>空間ベクトル</b>（p が動く点の位置ベクトル）：小文字 <code>a=(1,2,2)</code> は矢印、大文字 <code>A=(1,0,2)</code> は点。<br>
        <code>p=A+ta</code> 直線　<code>p=A+t(B-A), 0&lt;=t&lt;=1</code> 線分　<code>p=A+sa+tb</code> 平面　<code>…, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 三角形<br>
        <code>|p-A|=2</code> 球　<code>n·(p-A)=0</code> 平面　<code>a×b</code> 外積（矢印）　<code>a·b</code>・<code>|a×b|</code> 値`,
};

// グラフの作業場（式の一覧・スライダー・例・書き方）。グラフ画面と、問題を解きながら開くシートで共用
// 戻り値の destroy() で、グラフを片付ける（シートを閉じるとき）
// figure：問題の図（{ m: モード, e: [式], s: 'auto'|'manual' }）を渡すと、その式で開く（保存はしない。モードの切り替えもなし）
function graphWorkspace(root, { compact = false, figure = null } = {}) {
  migrateVectorGraphs();
  const mode = gmodeOf(figure ? figure.m : state.graphMode);
  const is3 = mode === '3d';
  const key = figure ? null : GKEYS[mode];
  const presets = { '2d': [...PRESETS, ...PRESETS_V.map(p => ({ ...p, name: `ベクトル：${p.name}` }))], complex: PRESETS_C, '3d': PRESETS3 }[mode];
  const defaults = is3 ? PRESETS3[1].exprs : mode === 'complex' ? PRESETS_C[0].exprs.slice(0, 2) : DEFAULT_EXPRS;
  const exprs = figure ? figure.e.map(src => ({ src })) : state[key] && state[key].length ? state[key] : defaults.map(src => ({ src }));
  const modeName = (GMODES.find(([m]) => m === mode) || [, ''])[1];
  root.innerHTML = `
      ${figure ? `<p class="muted fig-note">${figure.s === 'manual' ? '' : '問題文から自動で取り出した式です。'}${modeName}のグラフ。文字はスライダーで動かせます。式を足したり直したりしても、ここでの変更は保存されません。</p>`
        : `<div class="segment mode-switch gmode">
        ${GMODES.map(([m, label]) => `<button data-m="${m}" class="${m === mode ? 'on' : ''}">${label}</button>`).join('')}
      </div>`}
      <div class="gp"></div>
      <div class="expr-list"></div>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn gadd">＋ 式を追加</button>
        ${mode === '2d' ? '<button class="btn gsk">予想を描く</button>' : ''}
        ${figure ? '<button class="btn gcopy">グラフに写す</button>' : ''}
      </div>
      <div class="sliders gsl"></div>
      ${compact ? '<details class="gmore"><summary>例と書き方</summary>' : ''}
      <h2>例</h2>
      <div class="presets gpre">${presets.map((p, i) => `<button data-i="${i}">${esc(p.name)}</button>`).join('')}</div>
      <h2>書き方</h2>
      <div class="panel syntax">${GSYNTAX[mode]}</div>
      ${compact ? '</details>' : ''}`;
  let g;
  const destroy = () => { if (g) { g.destroy(); activeGraphs = activeGraphs.filter(x => x !== g); g = null; } };
  $$('.gmode button', root).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.m === mode) return;
    state.graphMode = b.dataset.m; save(); destroy();
    api.inner = graphWorkspace(root, { compact });
  }));
  g = mountGraph($('.gp', root), [], { three: is3, mode: is3 ? undefined : (mode === '2d' ? 'xy' : mode) });
  let list = exprs.map(e => ({ src: e.src, hidden: !!e.hidden }));
  const el = $('.expr-list', root);
  const apply = () => {
    const items = g.setExpressions(list.map((e, i) => ({ src: e.src, hidden: e.hidden, color: COLORS[i % COLORS.length] })));
    if (key) { state[key] = list; save(); }
    $$('.expr', el).forEach((row, i) => {
      const err = row.nextElementSibling;
      if (!err || !err.classList.contains('expr-err')) return;
      const note = !items[i]?.error && g.noteOf ? g.noteOf(items[i]) : '';
      err.textContent = items[i]?.error || note;
      err.classList.toggle('note', !!note);
    });
    renderSliders($('.gsl', root), g, apply);
  };
  const renderList = () => {
    el.innerHTML = list.map((e, i) => `
      <div class="expr" data-i="${i}">
        <button class="dot ${e.hidden ? 'off' : ''}" style="border-color:${COLORS[i % COLORS.length]};background:${COLORS[i % COLORS.length]}" aria-label="表示切替"></button>
        <input value="${esc(e.src)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="式 ${i + 1}">
        <button class="del" aria-label="削除">×</button>
      </div><div class="expr-err"></div>`).join('');
    $$('.expr', el).forEach(row => {
      const i = +row.dataset.i;
      $('input', row).addEventListener('input', (ev) => { list[i].src = ev.target.value; apply(); });
      $('.dot', row).addEventListener('click', (ev) => { list[i].hidden = !list[i].hidden; ev.target.classList.toggle('off', list[i].hidden); apply(); });
      $('.del', row).addEventListener('click', () => { list.splice(i, 1); renderList(); apply(); });
    });
  };
  renderList(); apply();
  $('.gadd', root).addEventListener('click', () => {
    list.push({ src: '' }); renderList(); apply();
    $$('.expr input', el).at(-1).focus();
  });
  $('.gsk', root)?.addEventListener('click', (ev) => {
    const on = !g.sketchMode;
    g.setSketchMode(on);
    ev.target.textContent = on ? '描き終わる' : '予想を描く';
    ev.target.classList.toggle('primary', on);
    if (on) { g.clearSketch(); g.setRevealed(false); toast('指で概形を描いて、終わったらボタンを押す'); }
    else g.setRevealed(true);
  });
  $('.gcopy', root)?.addEventListener('click', () => {
    const k = GKEYS[mode];
    state[k] = list.map(e => ({ src: e.src, hidden: !!e.hidden })); state.graphMode = mode; save();
    toast(`グラフ（${modeName}）に写しました。下の「グラフ」から続きを描けます`);
  });
  $('.gpre', root).addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    list = presets[+b.dataset.i].exprs.map(src => ({ src }));
    g.params = {};
    renderList(); apply(); g.resetView();
  });
  const api = { get graph() { return api.inner ? api.inner.graph : g; }, destroy() { if (api.inner) api.inner.destroy(); else destroy(); }, inner: null };
  return api;
}

// 旧版（v0.12〜0.13）の「ベクトル」モードの式は、平面の式の後ろに移す（1回だけ）
function migrateVectorGraphs() {
  if (state.graphMode === 'vector') state.graphMode = '2d';
  const v = state.graphVExprs;
  if (Array.isArray(v) && v.length) {
    const base = state.graphExprs && state.graphExprs.length ? state.graphExprs : DEFAULT_EXPRS.map(src => ({ src }));
    const have = new Set(base.map(e => e.src));
    state.graphExprs = [...base, ...v.filter(e => e.src && !have.has(e.src))];
    state.graphVExprs = null;
    save();
  }
}

function renderGraphPage() {
  view.innerHTML = `<a class="wb-link" href="#wb">数学ワークベンチ：導関数・増減表・積分・行列の計算をグラフと一緒に →</a>
    <div class="graph-page fade-in" id="gwrap"></div>`;
  graphWorkspace($('#gwrap'));
}

// ---------- 問題を解きながらグラフを開く（下から出るシート。問題の画面はそのまま残る）
let graphSheet = null;
let currentFigure = null;   // 表示中の問題の図（renderWritten が入れる）
function openGraphSheet(figure = null) {
  if (graphSheet) return;
  const wrap = document.createElement('div');
  wrap.className = 'gsheet';
  const title = figure ? '問題の図' : 'グラフ';
  wrap.innerHTML = `<div class="gsheet-box" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="gsheet-head"><b>${title}</b><span class="muted">問題はそのまま残っています</span><button class="icon-btn gsheet-close" aria-label="閉じる">✕</button></div>
      <div class="gsheet-body graph-page"></div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');
  const ws = graphWorkspace($('.gsheet-body', wrap), { compact: true, figure });
  const close = () => {
    if (!graphSheet) return;
    ws.destroy(); wrap.remove(); graphSheet = null;
    document.body.classList.remove('sheet-open');
    window.removeEventListener('hashchange', close);
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  graphSheet = { close };
  $('.gsheet-close', wrap).addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  window.addEventListener('hashchange', close);
  document.addEventListener('keydown', onKey);
}
document.addEventListener('click', (ev) => {
  if (!ev.target.closest) return;
  if (ev.target.closest('[data-graph-sheet]')) openGraphSheet();
  if (ev.target.closest('[data-fig-sheet]')) {
    const cf = currentFigure;
    if (!cf) return;
    // 図そのものが答えになる問題（図示せよ・概形をかけ）は、答え合わせのあとで
    if (cf.fg.a && !cf.revealed()) { toast('図そのものが答えになる問題なので、答え合わせのあとで見られます'); return; }
    openGraphSheet(cf.fg);
  }
});
const figButton = (fg) => `<button class="chip gbtn fig ${fg.a ? 'locked' : ''}" data-fig-sheet title="${fg.a ? '答え合わせのあとで開けます' : '問題の図を開く'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M4 20V4M7 15l4-6 4 4 4-8"/><circle cx="11" cy="9" r="1.4"/><circle cx="15" cy="13" r="1.4"/></svg><span class="lbl"> 問題の図</span></button>`;
const graphButton = () => `<button class="chip gbtn" data-graph-sheet title="グラフを開く（問題はそのまま）"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18M4 4v16M6 16c3-9 6-9 8-3s4 6 6-6"/></svg><span> グラフ</span></button>`;

// ---------- 定着度 ----------
function fieldStats(keys) {
  const set = new Set(keys);
  const list = ENTRIES.filter(e => set.has(e.f));
  const logs = state.log.filter(l => { const e = entryById.get(l.p); return e && set.has(e.f); });
  // 各問題の最新の結果
  const last = new Map();
  for (const l of logs) last.set(l.p, l);
  const latest = [...last.values()];
  return {
    total: list.length,
    solved: list.filter(e => state.problems[e.id]).length,
    full: latest.filter(l => l.g >= 3).length,
    tried: latest.length,
    due: dueEntries(state, { fields: keys }).length,
  };
}

// 得意度：各問題の最新の結果（完答 1・一部やヒント 0.5・解けず 0）を難易度で重みづけした平均。
// 少ない回数で極端にならないよう 0.5 に2問分寄せる。5問未満は「データ不足」、10問未満は「暫定」。
function strength(keys) {
  const set = new Set(keys);
  const last = new Map();
  for (const l of state.log) { const e = entryById.get(l.p); if (e && set.has(e.f)) last.set(l.p, { l, e }); }
  let sw = 0, ss = 0;
  for (const { l, e } of last.values()) {
    const w = 1 + 0.25 * e.lv;
    const sc = l.g >= 3 ? 1 : l.g === 2 ? 0.5 : 0;
    sw += w; ss += w * sc;
  }
  const n = last.size;
  return { n, score: n >= MIN_JUDGE ? (ss + 1) / (sw + 2) : null };
}
const MIN_JUDGE = 5;
// いちばん苦手な分野（得意度 0.5 未満で、5問以上の結果があるもの）
function weakestField(keys = null) {
  let w = null;
  const ks = keys && new Set(keys);
  for (const f of FIELDS) {
    if (ks && !ks.has(f.key)) continue;
    const st = strength([f.key]);
    if (st.score != null && st.score < 0.5 && (!w || st.score < w.score)) w = { f, ...st };
  }
  return w;
}
const SUBJ_SHORT = { '数学検定1級': '数検1級', '統計検定2級': '2級', '統計検定準1級': '準1級', '統計検定1級': '1級', 'アクチュアリー数学': '数学', '会計・経済・投資理論': 'KKT' };
// 得意度 → タイルの色（苦手＝赤系、得意＝緑系、データ不足＝無地）
function strengthStyle(sc) {
  if (sc == null) return '';
  const t = Math.round(Math.min(1, Math.abs(sc - 0.5) * 2) * 55 + 8);
  return `background:color-mix(in srgb, var(${sc >= 0.5 ? '--good' : '--bad'}) ${t}%, var(--card));`;
}
// 科目のレーダー図（SVG）：外側ほど得意。データ不足の科目は中心に点線
function radarSVG(items) {
  const N = items.length, R = 104, cx = 150, cy = 136;
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const ring = (f) => items.map((_, i) => pt(i, R * f).map(v => v.toFixed(1)).join(',')).join(' ');
  const val = items.map((it, i) => pt(i, R * (it.score ?? 0)).map(v => v.toFixed(1)).join(',')).join(' ');
  const has = items.some(it => it.score != null);
  return `<svg class="radar" viewBox="0 0 300 278" role="img" aria-label="科目ごとの得意度">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" class="rg${f === 0.5 ? ' mid' : ''}"/>`).join('')}
    ${items.map((_, i) => { const [x, y] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="rg"/>`; }).join('')}
    ${has ? `<polygon points="${val}" class="rv"/>` : ''}
    ${items.map((it, i) => it.score == null ? '' : (() => { const [x, y] = pt(i, R * it.score); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" class="rp"/>`; })()).join('')}
    ${items.map((it, i) => { const [x, y] = pt(i, R + 20); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" class="rl${it.score == null ? ' none' : ''}">${esc(it.label)}<tspan class="rs" x="${x.toFixed(1)}" dy="13">${it.score == null ? '—' : Math.round(it.score * 100)}</tspan></text>`; }).join('')}
    <text x="${cx + 4}" y="${cy - R * 0.5 + 3}" class="rt">50</text>
  </svg>`;
}
function strengthHTML() {
  const subs = subjectsWithFields(state.practice.course);
  const cfs = new Set(curFields());
  const fs = FIELDS.filter(f => cfs.has(f.key)).map(f => ({ f, ...strength([f.key]) }));
  const judged = fs.filter(x => x.score != null).sort((a, b) => b.score - a.score);
  const good = judged.filter(x => x.score >= 0.6).slice(0, 3);
  const weak = judged.filter(x => x.score < 0.5).slice(-3).reverse();
  // 科目が3つ以上（大学数学）なら科目ごと、検定は分野ごとのレーダー図
  const radar = subs.length >= 3 ? radarSVG(subs.map(s => ({ label: SUBJ_SHORT[s.name] || s.name, ...strength(s.fields.map(f => f.key)) })))
    : fs.length >= 3 ? radarSVG(fs.map(x => ({ label: x.f.name.length > 7 ? x.f.name.slice(0, 6) + '…' : x.f.name, score: x.score }))) : '';
  const name = (x) => esc(x.f.name);
  return `
    <h2>得意・苦手</h2>
    <div class="panel strength">
      ${judged.length ? '' : `<p class="muted" style="margin:0 0 8px">1つの分野で${MIN_JUDGE}問以上解くと、その分野の得意・苦手が出ます（10問までは暫定）。</p>`}
      ${radar}
      <div class="sw-cols">
        <div><b class="sw-good">得意</b>${good.length ? good.map(x => `<span>${name(x)} <em>${Math.round(x.score * 100)}</em>${x.n < 10 ? '<small>暫定</small>' : ''}</span>`).join('') : '<span class="muted">まだありません</span>'}</div>
        <div><b class="sw-weak">苦手</b>${weak.length ? weak.map(x => `<span>${name(x)} <em>${Math.round(x.score * 100)}</em>${x.n < 10 ? '<small>暫定</small>' : ''}</span>`).join('') : '<span class="muted">まだありません</span>'}</div>
      </div>
      <div class="tiles">${subs.map(s => `<div class="tile-row"><span class="tile-sub">${esc(SUBJ_SHORT[s.name] || s.name)}</span><div class="tile-grid">${s.fields.map(f => {
        const x = fs.find(y => y.f.key === f.key);
        return `<button class="tile" data-f="${esc(f.key)}" style="${strengthStyle(x.score)}"><span>${esc(f.name)}</span><b>${x.score == null ? (x.n ? `${x.n}問` : '—') : Math.round(x.score * 100) + (x.n < 10 ? '?' : '')}</b></button>`;
      }).join('')}</div></div>`).join('')}</div>
      <p class="muted legend"><i class="lg-weak"></i>苦手<i class="lg-mid"></i>ふつう<i class="lg-good"></i>得意　数字は得意度（0〜100）。最後に解いた結果を難しい問題ほど重く数えます。「?」は10問未満の暫定値。タップでその分野を演習。</p>
      ${trendHTML()}
    </div>`;
}
// 最近の伸び：直近14日とそれ以前の完答率。どちらも10回以上あるときだけ比べる
function trendHTML(now = Date.now()) {
  const cut = now - 14 * 86400000;
  const rate = (ls) => ls.filter(l => l.g >= 3).length / ls.length;
  const recent = state.log.filter(l => l.t >= cut), before = state.log.filter(l => l.t < cut);
  if (recent.length < 10 || before.length < 10) return `<p class="muted trend">最近の伸びは、直近2週間とそれ以前にそれぞれ10回以上の解答がたまると表示します。</p>`;
  const a = rate(recent), b = rate(before), d = Math.round((a - b) * 100);
  return `<p class="trend">完答率：直近2週間 <b>${Math.round(a * 100)}%</b>（${recent.length}回）／それ以前 ${Math.round(b * 100)}%（${before.length}回）${Math.abs(d) < 5 ? '　ほぼ同じ' : d > 0 ? `　<span class="up">+${d}</span>` : `　<span class="down">${d}</span>`}<br><span class="muted small">解く問題の難易度が変わると完答率も変わります。目安として見てください。</span></p>`;
}

function renderMap() {
  const mapTabs = courseTabs(renderMap);
  if (!TECH) loadTechniques().then(t => { TECH = t; if (location.hash.startsWith('#map')) renderMap(); }).catch(() => {});
  const withConf = state.log.filter(l => l.c);
  NEXT_ACTS = nextActions();
  const high = withConf.filter(l => l.c === 'high');
  const low = withConf.filter(l => l.c === 'low');
  const over = high.filter(l => !l.ok).length;
  const under = low.filter(l => l.ok).length;
  const total = state.log.length;
  const solo = state.log.filter(l => l.g >= 3).length;
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">${esc(curCourse().name)} · ${curFields().length}分野・${pool({ fields: curFields() }).length.toLocaleString('ja-JP')}問</div>
      <h1>定着度</h1>
      ${mapTabs.html}
      <p class="sub">分野ごとの進み具合と、最後に解いたときに完答できた割合です。</p>
      ${(() => { const all = pool({ fields: curFields(), levels: LVP() }); return `<p class="sub" id="solvedline">解いた問題 ${all.filter(e => state.problems[e.id]).length.toLocaleString('ja-JP')} / ${all.length.toLocaleString('ja-JP')}問（出題の設定の難易度：${levelsLabel()}）</p>`; })()}
      ${nextActionsHTML()}
      ${strengthHTML()}
      ${techStrengthHTML()}
      <h2>自信と結果のズレ</h2>
      <div class="calib">
        <div class="stat"><b>${pct(over, high.length)}</b><span>「確実」で完答できず（過信）</span></div>
        <div class="stat"><b>${pct(under, low.length)}</b><span>「自信なし」で完答</span></div>
      </div>
      <p class="muted" style="margin:8px 2px 0">${total ? `これまで ${total}回解答、うち自力で完答 ${solo}回。` : 'まだ記録がありません。'}過信が多いときは、解き終えたら検算する習慣を。</p>
      ${subjectsWithFields(state.practice.course).map(sub => `
        <h2>${esc(sub.name)}</h2>
        ${fieldGroups(sub.fields).map(g => `${g.name ? `<h3 class="grp-h">${esc(g.name)}</h3>` : ''}${g.fields.map(f => {
          const st = fieldStats([f.key]);
          const rate = st.tried ? st.full / st.tried : 0;
          return `<button class="card-row" data-f="${esc(f.key)}">
            <span><span class="nm">${esc(f.name)}</span><br>
              <span class="muted">解いた ${st.solved} / ${st.total}問・完答率 ${pct(st.full, st.tried)}${st.due ? `・復習待ち ${st.due}問` : ''}</span></span>
            <span class="chip ${st.due ? 'st-due' : st.tried ? 'st-learning' : 'st-new'}">${st.due ? '復習' : st.tried ? '学習中' : '未着手'}</span>
            <span class="bar"><div style="width:${Math.round(st.solved / Math.max(1, st.total) * 100)}%;background:${rate >= 0.7 ? 'var(--good)' : 'var(--accent)'}"></div></span>
          </button>`;
        }).join('')}`).join('')}`).join('')}
    </div>`;
  mapTabs.bind();
  $$('.card-row, .tile').forEach(b => b.addEventListener('click', () => {
    const f = b.dataset.f;
    const rev = pickReview(state, { fields: [f], size: state.practice.size });
    if (rev.length) { startSession(rev, { review: true, fields: [f], size: state.practice.size }); return; }
    const cfg = { fields: [f], levels: LVP(), size: state.practice.size };
    const st = pickPractice(state, cfg);
    if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
  }));
}

// ---------- 単元別（#units=<分野>）：人が割り当てた問題で単元ごとに集計。AI判定の候補と単元未割り当ては別に出す ----------
let UNITS = null;
async function renderUnits(fieldKey) {
  const f = fieldByKey[fieldKey];
  if (!f) { location.hash = '#today'; return; }
  const sub = subjectsWithFields(courseOfField(fieldKey)).find(x => x.fields.some(y => y.key === fieldKey));
  view.innerHTML = `<div class="fade-in"><a class="back-link" href="#practice=${esc(sub ? sub.name : '')}">‹ ${esc(sub ? subjLabel(sub.name) : '戻る')}</a>
    <h1>${esc(f.name)}の単元</h1><div id="ubox"><p class="muted">単元を読み込んでいます…</p></div></div>`;
  let d, linked = null;
  try { d = await M_CAT.loadUnits(); } catch (e) { $('#ubox').innerHTML = `<p class="muted">単元のデータを読めませんでした（${esc(e.message)}）。</p>`; return; }
  try { const T = await loadTechniques(); linked = new Set(T.byProblem.keys()); } catch { /* 解法カードを読めなくても単元は出す */ }
  if (location.hash !== '#units=' + encodeURIComponent(fieldKey) && location.hash !== '#units=' + fieldKey) return;   // 読み込み中に移った
  UNITS = UNITS && UNITS.src === d ? UNITS : { src: d, ...M_UNITS.indexUnits(d) };
  const ctx = { state, entryById, last: M_UNITS.latestResults(state.log), linked };
  const fs = M_UNITS.fieldUnitStats(fieldKey, UNITS, ctx);
  const pct = (x) => x == null ? '—' : Math.round(x * 100) + '%';
  const lvChips = (bl) => Object.entries(bl).sort((a, b) => a[0] - b[0]).map(([lv, n]) => `<span class="uchip">${esc(levelNameOf(+lv, fieldKey))} ${n}</span>`).join('');
  const row = (r) => {
    const st = r.stats, aiN = r.ai.length;
    return `<div class="urow${st.total ? '' : ' empty'}" data-u="${esc(r.id)}">
      <div class="uhead"><b>${esc(r.name)}</b>${r.imp >= 3 ? '<span class="uimp">中核</span>' : ''}</div>
      <div class="unums"><span>${st.total}問</span><span>演習済み ${st.solved}</span><span>未演習 ${st.fresh}</span><span>正答率 ${pct(st.accuracy)}</span><span>習得度 ${st.mastery == null ? 'データ不足' : pct(st.mastery)}</span><span>解法カード ${pct(st.cardCoverage)}</span></div>
      <div class="ulv">${lvChips(st.byLevel)}${aiN ? `<span class="uchip ai">AI判定の候補 ${aiN}問</span>` : ''}</div>
      ${st.total || aiN ? `<div class="btn-row" style="margin-top:6px">${st.total ? `<button class="btn small" data-go="h">${Math.min(st.total, state.practice.size)}問 演習</button>` : ''}${aiN ? `<button class="btn small ghost" data-go="ai">AI判定の候補で演習</button>` : ''}</div>` : ''}
    </div>`;
  };
  const un = fs.unassigned;
  $('#ubox').innerHTML = `<p class="sub">単元の問題数・正答率・習得度は、人が単元に割り当てた問題だけで数えます。<b>AI判定の候補</b>は人の確認前の分類で、単元の問題数には入れていません。</p>
    <p class="small muted">単元 ${fs.rows.length}（問題のある単元 ${fs.covered}）・単元未割り当て ${un.total}問（うち AI判定の候補あり ${fs.unassignedWithAi}問）</p>
    <div class="ulist">${fs.rows.map(row).join('')}</div>
    <div class="urow unassigned"><div class="uhead"><b>単元未割り当て</b></div>
      <div class="unums"><span>${un.total}問</span><span>演習済み ${un.solved}</span><span>未演習 ${un.fresh}</span><span>正答率 ${pct(un.accuracy)}</span></div>
      <div class="ulv">${lvChips(un.byLevel)}</div>
      ${un.total ? `<div class="btn-row" style="margin-top:6px"><button class="btn small" id="ugo-un">${Math.min(un.total, state.practice.size)}問 演習</button></div>` : ''}</div>`;
  const start = (ids, label) => {
    const fresh = ids.filter(id => !state.problems[id]), old = ids.filter(id => state.problems[id]).sort((a, b) => state.problems[a].last - state.problems[b].last);
    const pick = [...fresh, ...old].slice(0, state.practice.size);
    if (!pick.length) { toast('この単元の問題はありません'); return; }
    startSession(pick.map(pid => ({ kind: 'problem', pid })), { ids: pick, size: pick.length, label });
  };
  $$('.urow[data-u] [data-go]').forEach(b => b.addEventListener('click', () => {
    const uid = b.closest('.urow').dataset.u;
    const ids = b.dataset.go === 'ai' ? UNITS.ai.get(uid).map(x => x.pid) : UNITS.human.get(uid).filter(id => entryById.has(id));
    start(ids.filter(id => entryById.has(id)), UNITS.units.get(uid).name);
  }));
  $('#ugo-un')?.addEventListener('click', () => start(fs.unassignedIds, '単元未割り当て'));
}

// ---------- 分野を選ぶ ----------
function renderSubject(sub) {
  const pr = state.practice;
  const solved = (list) => list.filter(e => state.problems[e.id]).length;
  const draw = () => {
    const bar = levelToolbar(pr, draw);
    const subAll = pool({ fields: sub.fields.map(f => f.key), levels: LVP() });
    view.innerHTML = `<div class="fade-in">
      <a class="back-link" href="#today">‹ 今日</a>
      <h1>${esc(subjLabel(sub.name))}</h1>
      <p class="sub">分野を押すと、その分野から ${pr.size}問を出します（まだ解いていない問題・久しぶりの問題を優先）。</p>
      ${bar.html}
      <div class="subj-block">
        <button class="subj-row" data-s="${esc(sub.name)}" ${subAll.length ? '' : 'disabled'}>
          <b>${esc(subjLabel(sub.name))}をまとめて</b><span>${solved(subAll)} / ${subAll.length}</span><i>始める ›</i>
        </button>
        ${fieldGroups(sub.fields).map(g => {
          const gAll = g.name ? pool({ fields: g.fields.map(f => f.key), levels: LVP() }) : null;
          const head = g.name ? `<button class="grp-row" data-g="${esc(g.fields.map(f => f.key).join(','))}" ${gAll.length ? '' : 'disabled'}>
            <b>${esc(g.name)}</b><span>${solved(gAll)} / ${gAll.length}</span><i>まとめて ›</i></button>` : '';
          return head + g.fields.map(f => {
          const list = pool({ fields: [f.key], levels: LVP() }), d = solved(list);
          return `<div class="unit-wrap${g.name ? ' in-grp' : ''}"><button class="unit-row" data-f="${esc(f.key)}" ${list.length ? '' : 'disabled'}>
            <span class="nm">${esc(f.name)}</span><span class="ct">${d} / ${list.length}</span>
            <span class="bar"><div style="width:${list.length ? Math.round(d / list.length * 100) : 0}%"></div></span>
          </button><a class="unit-link" href="#units=${esc(f.key)}" aria-label="${esc(f.name)}の単元別の進み具合">単元別 ›</a></div>`;
          }).join('');
        }).join('')}
      </div>
      <div class="btn-row"><a class="btn ghost" href="#practice">複数の分野を組み合わせて選ぶ</a></div>
    </div>`;
    bar.bind();
    const go = (fields) => {
      const cfg = { fields, levels: LVP(), size: pr.size };
      const st = pickPractice(state, cfg);
      if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
    };
    $$('.unit-row').forEach(b => b.addEventListener('click', () => go([b.dataset.f])));
    $$('.grp-row').forEach(b => b.addEventListener('click', () => go(b.dataset.g.split(','))));
    $('.subj-row').addEventListener('click', () => go(sub.fields.map(f => f.key)));
  };
  draw();
}
function renderPractice(arg = '') {
  const pr = state.practice;
  // #practice=<科目>：ホームの「分野から選ぶ」の格子から。科目の中の分野を1つ押せばすぐ演習
  const sub = arg && subjectsWithFields(curCourse().id).find(x => x.name === arg);
  if (sub) return renderSubject(sub);
  const cf = curFields(), cfs = new Set(cf);
  let fields = new Set((pr.fields && pr.fields.length ? pr.fields : cf).filter(k => cfs.has(k)));
  const draw = () => {
    const n = pool({ fields: [...fields], levels: LVP() }).length;
    const bar = levelToolbar(pr, draw);
    view.innerHTML = `
      <div class="fade-in">
        <div class="kicker">演習モード · ${esc(curCourse().name)}</div>
        <h1>分野を選ぶ</h1>
        <p class="sub">選んだ範囲から、まだ解いていない問題・久しぶりの問題を優先して、分野を混ぜて出します。</p>
        ${bar.html}
        <div class="btn-row" style="margin-top:4px"><button class="btn ghost" id="all">すべて選択</button><button class="btn ghost" id="none">すべて解除</button></div>
        ${subjectsWithFields(pr.course).map(sub => {
          const allOn = sub.fields.every(f => fields.has(f.key));
          const togHTML = (f) => `<button class="tog ${fields.has(f.key) ? 'on' : ''}" data-f="${esc(f.key)}">${esc(f.name)}<small>${pool({ fields: [f.key], levels: LVP() }).length}</small></button>`;
          return `<div class="subject">
            <button class="subj ${allOn ? 'on' : ''}" data-s="${esc(sub.name)}">${esc(sub.name)}</button>
            ${hasGroups(sub.fields) ? fieldGroups(sub.fields).map(g => `<div class="grp">${g.name ? `<button class="grp-tog ${g.fields.every(f => fields.has(f.key)) ? 'on' : ''}" data-g="${esc(g.fields.map(f => f.key).join(','))}">${esc(g.name)}</button>` : ''}
              <div class="toggles">${g.fields.map(togHTML).join('')}</div></div>`).join('')
            : `<div class="toggles">${sub.fields.map(togHTML).join('')}</div>`}
          </div>`;
        }).join('')}
        <button class="btn primary block" id="go" style="margin-top:20px" ${n ? '' : 'disabled'}>${n ? `始める（該当 ${n}問から ${Math.min(n, pr.size)}問）` : '該当する問題がありません'}</button>
      </div>`;
    bar.bind();
    const persist = () => { pr.fields = [...fields]; save(); draw(); };
    $$('.tog[data-f]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.f; fields.has(k) ? fields.delete(k) : fields.add(k); persist(); }));
    $$('.grp-tog').forEach(b => b.addEventListener('click', () => {
      const ks = b.dataset.g.split(','), allOn = ks.every(k => fields.has(k));
      ks.forEach(k => allOn ? fields.delete(k) : fields.add(k));
      persist();
    }));
    $$('.subj').forEach(b => b.addEventListener('click', () => {
      const ks = FIELDS.filter(f => f.subject === b.dataset.s).map(f => f.key);
      const allOn = ks.every(k => fields.has(k));
      ks.forEach(k => allOn ? fields.delete(k) : fields.add(k));
      persist();
    }));
    $('#all').addEventListener('click', () => { fields = new Set(cf); persist(); });
    $('#none').addEventListener('click', () => { fields = new Set(); persist(); });
    $('#go').addEventListener('click', () => {
      const cfg = { fields: [...fields], levels: LVP(), size: pr.size };
      const st = pickPractice(state, cfg);
      if (st.length) startSession(st, cfg);
    });
  };
  draw();
}

// ---------- 設定 ----------
// 問題管理表の「弟テスト記録」シートと同じ列で書き出す
function testLogCSV(since = 0) {
  const head = ['日付', '問題ID', '科目', '分野', '難易度', '正誤', '所要時間(分)', '手応え(1-5)', 'どこで詰まったか', '感想・改善点'];
  const q = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const mark = (l) => l.sg ? { full: '○', part: '△', none: '×' }[l.sg] : (l.g >= 3 ? '○' : l.g === 2 ? '△' : '×');
  const rows = state.log.filter(l => l.t > since).map(l => {
    const e = entryById.get(l.p), f = e && fieldByKey[e.f];
    const d = new Date(l.t);
    const date = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    const disp = l.disp && l.disp.length ? `判定に異議：${l.disp.join(' / ')}` : '';
    const comment = [l.sg === 'full' ? (l.note || '') : '', disp].filter(Boolean).join('　');
    return [date, l.p, f ? f.subject : '', f ? f.name : '', e ? e.lv : '', mark(l), l.min || '', l.feel || '', l.sg === 'full' ? '' : (l.note || ''), comment].map(q).join(',');
  });
  return '﻿' + [head.join(','), ...rows].join('\r\n');
}
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 記録の点検に使う ID の一覧（今の問題データ・解法カード）
function idContext() {
  return { problemIds: new Set(ENTRIES.map(e => e.id)), cardIds: new Set(CARDS.map(c => c.id)) };
}
function backupFile() {
  download(`EUCLEA-${dayKey()}.json`, JSON.stringify(makeBackup(state, VERSION), null, 1), 'application/json');
}
const REASON_LABEL = (r) => esc(r || '');
// 読み込み・控えへの復帰の共通部分：今の記録の控えを残す → 新しい記録を保存 → 点検。失敗したら元のまま
async function applyRestore(incoming, mode, reason) {
  const before = counts(state);
  const next = restoreState(state, incoming, mode);
  const rep = audit(next, idContext());
  if (rep.errors.length) { toast('読み込んだ結果に正しくない値があるため、取りやめました（今の記録はそのままです）'); return false; }
  const r = store.replace(state, next, reason);
  if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（読み込みは取りやめました。今の記録はそのままです）`); return false; }
  if (!r.snapshotted) backupFile();   // 端末に控えを残せなかったときは、置き換える前の記録をファイルで残す（この時点では保存前の state）
  state = r.state; lwwSig = null; session = null;
  const after = counts(state);
  const warn = rep.warnings.reduce((a, w) => a + w.count, 0);
  await choose({ title: '読み込みました',
    body: `解答の記録 ${before.log} → ${after.log}件、復習状態 ${before.pstat} → ${after.pstat}問、ブックマーク ${before.bookmarks} → ${after.bookmarks}件。${warn ? `注意 ${warn}件（今のデータに無い問題IDの記録など。記録は残してあります）。` : '点検で問題はありませんでした。'}${r.snapshotted ? '読み込む前の記録は、設定の「自動の控え」から戻せます。' : '読み込む前の記録はファイルに書き出しました。'}`,
    options: [{ key: 'ok', label: 'OK', cls: 'primary' }] });
  route();
  if (sync && sync.loggedIn()) sync.syncNow();
  return true;
}

// 設定の「学習記録のバックアップ」：点検の結果・自動の控え・読めなかった記録
function integrityHTML() {
  const rep = audit(state, idContext());
  const nw = rep.warnings.reduce((a, w) => a + w.count, 0), ne = rep.errors.reduce((a, w) => a + w.count, 0);
  const items = [...rep.errors.map(x => ['bad', x]), ...rep.warnings.map(x => ['', x])];
  const snaps = store.snapshots(), broken = store.brokenKeys(), use = store.usage();
  const kb = (n) => `${Math.round(n / 1024).toLocaleString('ja-JP')}KB`;
  return `<details class="integrity" style="margin-top:10px"><summary class="muted small">記録の点検：${ne ? `<b style="color:var(--bad-ink)">正しくない値 ${ne}件</b>` : '正しくない値はありません'}${nw ? `・注意 ${nw}件` : ''}（解答の記録 ${rep.stats.log}件）</summary>
      ${items.length ? `<ul class="small" style="margin:6px 0;padding-left:1.1em">${items.map(([c, x]) => `<li${c ? ' style="color:var(--bad-ink)"' : ''}>${esc(x.msg)}：${x.count}件（${esc(x.ids.slice(0, 5).join(', '))}${x.count > 5 ? ' ほか' : ''}）</li>`).join('')}</ul>
        <p class="muted small" style="margin:0">記録は自動では直しません（消える記録が出ないように）。今のデータに無い問題の記録は、そのまま残してあります。</p>` : ''}
      <p class="muted small" style="margin:4px 0 0">この端末に保存している量：記録 ${kb(use.main)}・控え ${kb(use.snaps)}${use.broken ? `・退避 ${kb(use.broken)}` : ''}（多くのブラウザの上限は約5MB）</p>
    </details>
    ${snaps.length || broken.length ? `<div class="small" style="margin-top:10px"><b>自動の控え</b>（この端末の中だけ。移行・読み込み・消去の前に残します）
      <ul style="margin:6px 0;padding-left:1.1em">${snaps.map((sn, i) => `<li>${new Date(sn.at).toLocaleString('ja-JP')}：${esc(sn.reason || '')}（解答 ${sn.n}件） <button class="btn ghost snap-back" data-i="${i}" style="padding:2px 10px">戻す</button></li>`).join('')}
      ${broken.map(k => `<li>読めなかった記録（${new Date(+k.slice(BROKEN_PREFIX.length)).toLocaleString('ja-JP')}） <button class="btn ghost broken-dl" data-k="${esc(k)}" style="padding:2px 10px">書き出す</button></li>`).join('')}</ul>
      <button class="btn ghost" id="snap-clear" style="padding:2px 10px">控えを消す</button></div>` : ''}`;
}

function renderSettings() {
  const since = state.csvExportedAt || 0;
  const newCount = state.log.filter(l => l.t > since).length;
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">EUCLEA v0.22.0（エンジン v${VERSION}）</div>
      <h1>設定</h1>
      ${sync ? '<h2>アカウントと同期</h2><div class="panel" id="acct"></div>' : ''}
      <h2>解答の形式</h2>
      <div class="panel">
        <div class="setting"><span>答え方</span>
          <div class="segment amode" id="amode">${ANSWER_MODES.map(([k, v]) => `<button data-m="${k}" class="${answerMode() === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
        <p class="muted" style="margin:8px 0 0">${{
          input: '<b>記述式</b>：答えを入力して自動で採点します。証明・図示の小問と、入力用の答えがない問題は自己採点です。',
          choice: '<b>選択式</b>：4つの選択肢から選びます（やり直しはなし）。選択肢のない欄は入力、証明・図示は自己採点です。',
          self: '<b>自己採点</b>：紙に解いてから、答えと解説を見て自分で採点します。',
        }[answerMode()]}</p>
      </div>
      <h2>問題の確認状況</h2>
      <div class="panel"><a class="c-row" href="#review" style="padding:0"><span class="c-row__body"><span class="c-row__title">問題の確認状況について</span><span class="c-row__desc">AI が作成した問題と、人による数学的確認の進み具合</span></span><span class="c-row__chev" aria-hidden="true">›</span></a></div>
      <h2>表示と音</h2>
      <div class="panel">
        <div class="setting"><span>画面のテーマ</span>
          <div class="segment theme" id="theme">${[['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']].map(([k, v]) => `<button data-t="${k}" class="${(state.settings.theme || 'auto') === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
        <div class="setting"><span>効果音</span><button class="switch ${state.settings.sound !== false ? 'on' : ''}" id="snd" role="switch" aria-checked="${state.settings.sound !== false}"><i></i></button></div>
        <div class="setting"><span>${BIRD_NAME}（亀）の声かけ</span><button class="switch ${state.settings.bird !== false ? 'on' : ''}" id="brd" role="switch" aria-checked="${state.settings.bird !== false}"><i></i></button></div>
      </div>
      <h2>テスト記録の書き出し</h2>
      <div class="panel">
        <div class="btn-row" style="margin-top:0">
          <button class="btn primary" id="csvnew" ${newCount ? '' : 'disabled'}>新しい${newCount}件</button>
          <button class="btn" id="csvall" ${state.log.length ? '' : 'disabled'}>すべて（${state.log.length}件）</button>
        </div>
        ${since ? `<p class="muted" style="margin:8px 0 0">前回の書き出し：${new Date(since).toLocaleString('ja-JP')}</p>` : ''}
      </div>
      <h2>学習記録のバックアップ</h2>
      <div class="panel">
        <p class="muted" style="margin:0 0 10px">${sync && sync.loggedIn() ? '学習記録はこの端末とアカウント（サーバー）に保存されています。手元にも残したいときは書き出してください。' : '学習記録はこの端末のブラウザ内だけに保存されます。機種変更の前に書き出してください。Safari で使っていて7日以上開かないと、記録が消えることがあります（ホーム画面に追加すると消えにくくなります）。'}</p>
        <div class="btn-row" style="margin-top:0">
          <button class="btn" id="exp">書き出す</button>
          <label class="btn" for="imp">読み込む</label>
          <input type="file" id="imp" accept="application/json" hidden>
        </div>
        ${integrityHTML()}
        <button class="btn ghost block" id="reset" style="margin-top:10px;color:var(--bad-ink)">記録をすべて消す</button>
      </div>
      <h2>設計の根拠</h2>
      <div class="panel">
        <ul class="refs" style="margin:0;padding-left:1.1em">
          <li><strong>想起練習・分散学習</strong>：学習法10種の比較で最も評価が高い2つ。<a href="https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html" target="_blank" rel="noopener">Dunlosky ほか 2013</a></li>
          <li><strong>交互練習</strong>：中学1年787人の無作為化試験で、1か月後のテストが 61% 対 38%。<a href="https://www.structural-learning.com/research-briefings/mix-it-up" target="_blank" rel="noopener">Rohrer ほか 2020</a></li>
          <li><strong>答えを出さないヒント</strong>：制限なしのAIで練習した生徒は、AIなしの試験で成績が下がった。<a href="https://papers.ssrn.com/abstract=4895486" target="_blank" rel="noopener">Bastani ほか 2025</a></li>
        </ul>
        <p class="muted" style="margin:10px 0 0">復習間隔は FSRS の考え方を簡略化したモデルで推定しています。大学数学の院試・院試難関レベルでの効果は未検証です。</p>
      </div>
    </div>`;
  drawAccount();
  $$('#amode button').forEach(b => b.addEventListener('click', () => {
    state.settings.answer = b.dataset.m; save(); play('tap'); renderSettings();
  }));
  $$('#theme button').forEach(b => b.addEventListener('click', () => {
    state.settings.theme = b.dataset.t; save(); applyTheme(b.dataset.t); renderSettings();
  }));
  $('#snd').addEventListener('click', () => {
    state.settings.sound = state.settings.sound === false; save(); setSound(state.settings.sound); if (state.settings.sound) play('correct'); renderSettings();
  });
  $('#brd').addEventListener('click', () => {
    state.settings.bird = state.settings.bird === false; save();
    if (state.settings.bird) { mountBird(); birdSay('よろしくね。'); } else $('#bird')?.remove();
    renderSettings();
  });
  const csv = (from) => {
    download(`EUCLEA-テスト記録-${dayKey()}.csv`, testLogCSV(from), 'text/csv');
    state.csvExportedAt = Date.now(); save(); renderSettings();
  };
  $('#csvnew').addEventListener('click', () => csv(since));
  $('#csvall').addEventListener('click', () => csv(0));
  $('#exp').addEventListener('click', backupFile);
  $('#imp').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data;
    try {
      if (f.size > 50e6) throw new Error('大きすぎるファイルです');
      let obj;
      try { obj = JSON.parse(await f.text()); } catch { throw new Error('ファイルが壊れていて読めません（JSON ではありません）'); }
      data = readBackup(obj, idContext());
    } catch (err) { toast(err && err.message ? err.message : '読み込めないファイルです'); return; }
    const k = hasRecords(state) ? await choose({ title: 'バックアップを読み込む',
      body: `ファイルには解答の記録が ${data.state.log.length}件あります${data.meta.createdAt ? `（${new Date(data.meta.createdAt).toLocaleString('ja-JP')} に書き出し）` : ''}。今の記録（${state.log.length}件）をどうしますか？`,
      options: [{ key: 'merge', label: '今の記録と合わせる', cls: 'primary' }, { key: 'replace', label: '今の記録を、ファイルの記録に置き換える' }] }) : 'replace';
    if (!k) return;
    await applyRestore(data.state, k, k === 'merge' ? 'バックアップと合わせる前' : 'バックアップで置き換える前');
  });
  $$('.snap-back').forEach(b => b.addEventListener('click', async () => {
    const sn = store.snapshots()[+b.dataset.i];
    if (!sn) return;
    let data;
    try { data = readBackup(JSON.parse(sn.raw), idContext()); } catch (err) { toast(`この控えは読めません：${err.message}`); return; }
    const k = await choose({ title: '控えの時点に戻す', body: `${new Date(sn.at).toLocaleString('ja-JP')}（${REASON_LABEL(sn.reason)}）の記録 ${data.state.log.length}件に戻します。今の記録（${state.log.length}件）は新しい控えとして残します。`,
      options: [{ key: 'replace', label: 'この時点に戻す', cls: 'primary' }, { key: 'merge', label: '今の記録と合わせる' }] });
    if (!k) return;
    await applyRestore(data.state, k, '控えに戻す前');
  }));
  $('#snap-clear')?.addEventListener('click', async () => {
    const k = await choose({ title: '自動の控えを消す', body: 'この端末に残している控え（と、読めなかった記録の退避）を消します。学習記録の本体は消えません。',
      options: [{ key: 'y', label: '消す', cls: 'danger' }] });
    if (!k) return;
    const r = store.clearSnapshots();
    if (!r.ok) toast(`${r.failed.length}件の控えを消せませんでした（学習記録の本体は変わっていません）`);
    renderSettings();
  });
  $$('.broken-dl').forEach(b => b.addEventListener('click', () => {
    const v = store.get(b.dataset.k);
    if (v) download(`EUCLEA-読めなかった記録-${b.dataset.k.slice(BROKEN_PREFIX.length)}.json`, v, 'application/json');
  }));
  $('#reset').addEventListener('click', async () => {
    const logged = sync && sync.loggedIn();
    const k = await choose({ title: '記録をすべて消す',
      body: (logged ? '解答の記録・復習の予定・ブックマーク・メモを消します（設定は残ります）。' : '学習記録をすべて消します（設定は残ります）。')
        + '消す前の記録は、この端末に控えとして残ります（設定の「自動の控え」から戻せます。控えも消すには「控えを消す」）。',
      options: logged
        ? [{ key: 'all', label: 'この端末とアカウントの記録を消す', cls: 'danger' }, { key: 'device', label: 'ログアウトして、この端末の記録だけ消す' }]
        : [{ key: 'all', label: '消す', cls: 'danger' }] });
    if (!k) return;
    const keep = { settings: state.settings, practice: state.practice, settingsAt: state.settingsAt, graphExprs: state.graphExprs, graph3Exprs: state.graph3Exprs, graphCExprs: state.graphCExprs, graphVExprs: state.graphVExprs };
    if (k === 'device') {
      // この端末の分だけ消す：先にサーバーへ送れたことを確かめる（送れていない記録を消さない）
      if (!(await sync.syncNow())) { toast('サーバーと同期できなかったため、消していません'); return; }
      await sync.logout();
      const r = store.replace(state, { ...freshState(), ...keep }, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（消していません）`); return; }
      state = r.state;
    } else {
      const next = { ...freshState(), ...keep, resetAt: Date.now() };   // 消した印：同期で、ほかの端末・サーバーの古い記録を持ち込まない
      const r = store.replace(state, next, '消去の前');
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（消していません）`); return; }
      if (!r.snapshotted) backupFile();
      state = r.state;
    }
    lwwSig = null; session = null; clearSavedSession(); toast('消去しました'); route();
    if (k === 'all' && logged) sync.syncNow();
  });
}

// テスト・確認用：指定した問題IDでセットを始める（例：__lemma.open(['I-EXP-001'])）
window.__lemma = { open: (ids) => startSession(ids.map(pid => ({ kind: 'problem', pid })), { size: ids.length }) };

// ---------- 起動 ----------
applyTheme(state.settings.theme || 'auto');
setSound(state.settings.sound !== false);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(state.settings.theme || 'auto'));
mountBird();
const drillCtx = { state, save, math, tex, esc, toast, play, ICON, birdSay, setImmersive: (on) => document.body.classList.toggle('immersive', on), go: (h) => { location.hash = h; } };
route();
bootWarn();
loadCatalog().then((meta) => {
  ready = true;
  setTimeout(() => loadTechniques().then(t => { TECH = t; }).catch(() => {}), 800);   // 解説の解法リンク・定着度で使う
  setTimeout(() => { loadRich().catch(() => {}); loadKB().catch(() => {}); }, 1500);   // リッチ解説・知識体系（小さい）：オフラインでも出せるように先に取っておく（Service Worker が保存する）
  route();
  initSync();
  if (meta.ok) dataWarn();
  if (!meta.ok) showBanner(`<b>問題データを読み込めませんでした</b>${esc(meta.error || '')}。リポジトリに data フォルダがアップロードされているか確認してください。内蔵の${ENTRIES.length}問だけで動いています。`);
});
// アップロード漏れの検出：各ファイルの版が app.js と一致するか
function staleFiles() {
  const cssV = getComputedStyle(document.documentElement).getPropertyValue('--lemma-version').replace(/['"\s]/g, '');
  const list = { 'js/answer.js': M_ANS.FILE_VERSION, 'js/ui.js': M_UI.FILE_VERSION, 'js/drill.js': M_DRILL.FILE_VERSION, 'js/workbench.js': M_WB.FILE_VERSION, 'js/cas.js': M_CAS.FILE_VERSION, 'js/linalg.js': M_LIN.FILE_VERSION, 'js/rational.js': M_RAT.FILE_VERSION, 'js/interval.js': M_IV.FILE_VERSION, 'js/rich.js': M_RICH.FILE_VERSION, 'js/plot.js': M_PLOT.FILE_VERSION, 'js/kb.js': M_KB.FILE_VERSION, 'js/kbview.js': M_KBV.FILE_VERSION, 'js/tools.js': M_TOOLS.FILE_VERSION, 'js/lecture.js': M_LECT.FILE_VERSION, 'js/links.js': M_LINKS.FILE_VERSION, 'js/proofs.js': M_PROOFS.FILE_VERSION, 'js/cards.js': M_CARDS.FILE_VERSION, 'js/workbench2.js': M_WB2.FILE_VERSION, 'js/records.js': M_REC.FILE_VERSION, 'js/series.js': M_SER.FILE_VERSION, 'js/ode.js': M_ODE.FILE_VERSION, 'js/multivar.js': M_MV.FILE_VERSION, 'js/store.js': M_STORE.FILE_VERSION, 'js/catalog.js': M_CAT.FILE_VERSION, 'js/mastery.js': M_MAST.FILE_VERSION, 'js/units.js': M_UNITS.FILE_VERSION, 'js/content.js': M_CONTENT.FILE_VERSION, 'js/scheduler.js': M_SCHED.FILE_VERSION, 'js/graph.js': M_GRAPH.FILE_VERSION, 'js/plane.js': M_PLANE.FILE_VERSION, 'js/graph3d.js': M_G3.FILE_VERSION, 'js/parser.js': M_PARSER.FILE_VERSION, 'css/style.css': cssV };
  return Object.entries(list).filter(([, v]) => v !== VERSION).map(([k]) => k);
}
// 起動時の記録の読み込みで起きたこと（読めない・一部壊れていた・新しい版の記録）
function bootWarn() {
  const where = '設定の「学習記録のバックアップ」から書き出せます。';
  const msg = {
    broken: boot.quarantined ? `<b>保存されていた記録を読めませんでした</b>元の記録は消さずに退避してあります（${where}）。` : '<b>保存されていた記録を読めませんでした</b>元の記録を退避できなかったため、この端末への保存を止めています。新しく解いた記録は、この画面を閉じると残りません。',
    salvaged: `<b>記録の一部が壊れていました</b>壊れていた部分（${esc(boot.issues.map(i => i.key || i.code).join('・'))}）だけを初期値に戻し、ほかの記録はそのまま使います。元の記録は退避してあります（${where}）。`,
    newer: '<b>新しい版の EUCLEA で保存された記録です</b>この版のアプリは古いため、記録を守るよう<b>保存も同期もしません</b>（解いた結果は残りません）。ページを再読み込みしてアプリを更新してください。',
    migrate_failed: `<b>記録を新しい形に移せませんでした</b>元の記録を守るため、この端末への保存を止めています（解いた結果は残りません）。アプリを更新してから再読み込みすると、もう一度移します。元の記録は退避もしてあります（${where}）。`,
    unavailable: '<b>この端末に保存した記録を読めませんでした</b>記録を上書きしないよう、保存を止めています。しばらくしてから再読み込みしてください（保存できるようになれば、保存されている記録と合わせてから保存します）。',
  }[boot.status] || (noStorage ? '<b>この環境では記録を保存できません</b>プライベートモードなどで、ブラウザの保存領域が使えません。解いた結果は画面を閉じると残りません。' : '');
  if (msg) showBanner(msg);
}
// 同じ端末の別のタブが記録を保存した：この画面の記録と合わせる（解いている途中なら、画面は描き直さない）
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || e.storageArea !== LS) return;
  save();
  if (!session && !document.activeElement?.matches('input, textarea')) route();
});
function showBanner(html) {
  let b = $('.banner');
  if (!b) { b = document.createElement('div'); b.className = 'banner'; document.body.prepend(b); }
  b.innerHTML = html;
}
// 問題データの版の食い違い（一部の data/ ファイルだけ古い、形式が新しすぎる）
function dataWarn() {
  const files = M_CAT.staleDataFiles ? M_CAT.staleDataFiles() : [];
  const msgs = [...(META.warnings || [])];
  if (files.length) msgs.push(`${files.map(esc).join('、')} が data/index.json と違う版です。data フォルダをすべて上書きアップロードしてください。`);
  if (msgs.length) showBanner(`<b>問題データの版が揃っていません</b>${msgs.join('<br>')}`);
}
setTimeout(() => {
  const stale = staleFiles();
  if (stale.length) showBanner(`<b>古いファイルが混ざっています（v${VERSION}）</b>${stale.map(esc).join('、')} が更新されていません。リポジトリにzipの中身をすべて上書きアップロードしてください。`);
}, 400);
// 予期しないエラーを画面に出す（報告用）
window.addEventListener('error', (e) => showBanner(`<b>エラー</b>${esc(e.message || '')} <small>${esc((e.filename || '').split('/').pop())}:${e.lineno || ''}</small>`));
window.addEventListener('unhandledrejection', (e) => showBanner(`<b>エラー</b>${esc(String(e.reason && e.reason.message || e.reason))}`));

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !/claude|claudeusercontent/.test(location.hostname)) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
