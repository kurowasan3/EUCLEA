// Lemma の検査をまとめて実行する（GitHub Actions でも同じものを実行）
//   node tests/run.mjs          データと単体テスト
//   node tests/run.mjs --e2e    ブラウザでの通し操作も（Playwright が必要）
// どれか1つでも失敗したら終了コード 1。
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const py = process.env.PYTHON || 'python3';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lemma-'));

const steps = [
  ['データの監査（ID の重複・消えた ID・一覧と本文の一致）', py, ['tools/audit_data.py']],
  ['正規データの Schema', py, ['tools/check_schema.py']],
  ['content/ から data/ を作り直すと同じになる', py, ['-c', `
import json, sys, subprocess
sys.path.insert(0, 'tools')
import build_app_data as BA, compare_data as CD
r = BA.build('content', ${JSON.stringify(path.join(tmp, 'data'))})
ok = CD.report(CD.compare('data', ${JSON.stringify(path.join(tmp, 'data'))}))
v = json.load(open('data/index.json')).get('dataVersion')
if v != r['dataVersion']:
    print('data/ の dataVersion', v, 'と content/ から作った', r['dataVersion'], 'が違う → python3 tools/build_app_data.py'); ok = False
sys.exit(0 if ok else 1)`]],
  ['内蔵問題の書き出し（builtin.json・methods.json）が js/content.js と同じ', 'node', ['-e', `
const { execFileSync } = require('child_process'); const fs = require('fs'); const p = require('path');
const t = ${JSON.stringify(path.join(tmp, 'content'))};
fs.mkdirSync(t, { recursive: true }); fs.copyFileSync('content/taxonomy.json', p.join(t, 'taxonomy.json'));
execFileSync('node', ['tools/builtin_to_content.mjs', t]);
let ok = true;
for (const f of ['problems/builtin.json', 'methods.json']) {
  if (fs.readFileSync(p.join(t, f), 'utf8') !== fs.readFileSync(p.join('content', f), 'utf8')) { console.log(f + ' が古い → node tools/builtin_to_content.mjs'); ok = false; }
}
process.exit(ok ? 0 : 1);`]],
  ['解法カードと問題の結びつき（参照先・循環・ID の消失・索引との整合）', py, ['tools/audit_techniques.py']],
  ['入力用の答え（読める・正解を入れると正解になる）', 'node', ['tools/check_answers.mjs', 'data']],
  ['選択式の選択肢（content/choices.json）が入力用の答えと合っている', 'node', ['tools/make_choices.mjs', 'content', '--check']],
  ['問題の図（content/figures.json）が問題文と合っている', 'node', ['tools/make_figures.mjs', 'content', '--check']],
  ['頻出度の自動判定（content/values.json）が「主な解法」「補助の解法」と合っている', py, ['tools/make_values.py', 'content', '--check']],
  ['すべての数式を KaTeX で描画できる', 'node', ['tools/check_katex.cjs']],
  ['収録状況（単元表 content/syllabus.json・README の問題数・docs/coverage.md が実データと合っている）', py, ['tools/coverage_report.py', '--check']],
  ['人による確認の記録（content/quality/human.json）の形と、アプリ用データの確認状況（rv）が記録と合っている', py, ['tools/review_state.py', '--check']],
  ['確認状況の決め方（確認前を自動で確認済みにしない・確認者・確認日・確認対象・修正確認済み）', py, ['tests/review_state_test.py']],
  ['自動採点の回帰テスト', 'node', ['tests/answer.test.mjs']],
  ['catalog.js の単体テスト（getProblem・v0.6 の学習記録）', 'node', ['tests/catalog.test.mjs']],
  ['分野の区分（幾何の大区分・大学院コースの代数幾何学・環論から移した問題の ID と field）', 'node', ['tests/fields.test.mjs']],
  ['解法の習熟度（mastery.js）の単体テスト', 'node', ['tests/mastery.test.mjs']],
  ['単元別の集計（units.js：AI判定の候補を単元の数に混ぜない・未割り当てを別に数える）', 'node', ['tests/units.test.mjs']],
  ['AI判定の単元候補（content/units_ai.json）の形と、人の割り当て・分野との整合', py, ['tools/scale_audit.py', '--check']],
  ['単元分類の人手検証の記録（判定の検査・syllabus.json への反映・取り消し・確認シート）', py, ['tests/record_classification_test.py']],
  ['品質監査（人の記入の検証・優先順）の単体テスト', py, ['tests/audit_problems_test.py']],
  ['院試類題の公開品質監査（公開ファイルに参考元が無い・ID と公開状態が今のデータと合う・直しやすさの分類）', py, ['tests/audit_adapted_test.py']],
  ['自動検証（verify_math）の単体テスト', py, ['tests/verify_math_test.py']],
  ['管理表の「答えの図」列の読み取り', py, ['tests/answer_figures_test.py']],
  ['取り込みの安全装置（古い管理表で項目が消えるのを止める）', py, ['tests/import_guard_test.py']],
  ['本文の置き方と監査ツールの異常系（compare_data・check_answers・build_dist・validate_new）', py, ['tests/data_tools_test.py']],
  ['解法カードの主な解法（問題ごとに確かめた結びつき）', py, ['tests/technique_links_test.py']],
  ['自動検証の記録が今のデータと合っているか（内容が変わった問題の数）', py, ['tools/verify_math.py', '--status']],
  ['推薦のストレステスト（架空の学習者8人）', 'node', ['tests/recommend.test.mjs']],
  ['同期の単体テスト（記録の合わせ方・にせ Supabase との通信）', 'node', ['tests/sync.test.mjs']],
  ['学習記録の保存・点検・バックアップ・移行（store.js）の単体テスト', 'node', ['tests/store.test.mjs']],
  ['学習記録の保全の境界条件（新しい schema・バックアップ形式・保存先の障害・複数タブ・移行の再試行）', 'node', ['tests/store_edge.test.mjs']],
  ['学習記録 schema 5（Phase 6：入れ物の追加・保存先 euclea.v1 → v2・合わせ方・古い版のアプリとの同期・習熟は問題だけ）', 'node', ['tests/records6.test.mjs']],
  ['学習記録の点検ツール（v0.6 の実際の記録にエラーが無い）', 'node', ['tools/audit_state.mjs', 'tests/fixtures/state-v0.6.json']],
  ['サーバー側の書き込み制限（supabase/guard.sql を PostgreSQL＝PGlite で）', 'node', ['tests/server_guard.test.mjs']],
  ['CSS の変数に定義の無いものが無い', 'node', ['tools/css_unused.mjs', '--check']],
  ['複素数平面・ベクトルの式（plane.js）の単体テスト', 'node', ['tests/plane.test.mjs']],
  ['ワークベンチの記号計算・数値解析（cas.js・rational.js：既知の導関数・積分・根・特異点・増減表）', 'node', ['tests/cas.test.mjs']],
  ['級数・常微分方程式・2 変数関数の計算（Phase 3：テイラー係数・部分和・既知の解との照合と誤差の推定値・停留点の分類・道具の URL）', 'node', ['tests/calc3.test.mjs']],
  ['ワークベンチの行列の厳密な計算（linalg.js：行列式・逆行列・連立方程式・固有値・対角化・恒等式）', 'node', ['tests/linalg.test.mjs']],
  ['ワークベンチの敵対的監査（2026-12-17）の再現テスト：厳密の条件・特異点・広義積分・細い山・桁落ち・対角化・グラフの跳び・入力の上限', 'node', ['tests/audit_math.test.mjs']],
  ['数学エンジンの独立検証 Phase 2 の再現テストと性質のテスト（数の書き方・未対応の関数・三角関数の零点・極・区間演算の保証された範囲・幾何的重複度）', 'node', ['tests/audit_math_phase2.test.mjs']],
  ['数学エンジンの差分テスト（SymPy・mpmath を参照に：導関数・不定積分・定積分・多項式・行列）', py, ['tests/differential_sympy.py']],
  ['区間演算の独立検証（mpmath 60 桁の値が区間に入るか：定数・境界の点・乱数の式と区間・自動微分・定積分の保証された範囲）', py, ['tests/differential_interval.py']],
  ['最終レビュー：代数的重複度と幾何的重複度が違う例・実数／複素数の範囲での対角化', 'node', ['tests/final_review.test.mjs']],
  ['問題の図（自動で取り出した式・管理表の「図の式」）', 'node', ['tests/figures.test.mjs']],
  ['リッチ解説（形式の検査・後方互換・表示・KaTeX・検算・図と式の整合・図の部品・操作できる教材）', 'node', ['tests/rich.test.mjs']],
  ['リッチ解説の検算（content/rich の checks をすべて実行）', 'node', ['tools/rich_checks.mjs']],
  ['数学知識体系（ID・存在しない参照・循環・関係の整合・定理の仮定と結論・検算・リッチ解説との相互リンク・知識マップ）', 'node', ['tests/kb.test.mjs']],
  ['学習の基盤と「固有値と対角化」（Phase 2a・2b・2c：知識体系の分類と例・反例・比較・表示用の文、道具の指定、講義と索引の検査、相互参照、講義・学習カード・証明の練習の表示と採点、人による確認の照合値・依存・確認のシートと記録の道具）', 'node', ['tests/learning.test.mjs']],
  ['証明・導出の練習を全定理に（Phase 4：練習の数と形式・並べ替えの採点を全順列で・根拠の候補の規則・仮定だけを破る例・空欄補充・自力で記述・表示用の文）', 'node', ['tests/proofs4.test.mjs']],
  ['学習コンテンツの相互参照と講義の検査（解決できない参照 0）', 'node', ['tools/link_audit.mjs']],
  ['数学的内容の数値による確かめ（置換の符号・行列式・余因子展開・階数・2×2 の補題・指数関数・置換積分。証明ではない）', 'node', ['tests/math_verify.test.mjs']],
  ['知識体系の監査（docs/audit/kb-closure-report.md が今のデータと合っている：未登録の根拠・循環・孤立・重複・監査の記録・Phase 7 との比較・docs/audit/phase8-mathematical-verification.md の自動生成部分）', 'node', ['tools/kb_audit.mjs', '--check']],
  ['配信用の dist/（必要なファイルだけ・CSP・配信してはいけないものが無い）', py, ['tools/build_dist.py', path.join(tmp, 'dist')]],
];
if (process.argv.includes('--e2e')) steps.push(['ブラウザでの通し操作', 'node', ['tests/e2e.mjs']], ['解答の形式（記述式・選択式・自己採点）', 'node', ['tests/e2e_modes.mjs']], ['配信用の dist/ を CSP つきで動かす', 'node', ['tests/e2e_dist.mjs']], ['画面の測定（コントラスト・フォーカス・aria-pressed。自動で測れる範囲だけ）', 'node', ['tests/e2e_ui.mjs']], ['問題の確認状況の表示（問題の画面・一覧・絞り込み・お知らせ）', 'node', ['tests/e2e_review.mjs']], ['単元別の画面と、検索の分野の絞り込み・リセット（スマートフォンの幅）', 'node', ['tests/e2e_units.mjs']], ['数学ワークベンチ（計算とグラフの連動・タップで接線・厳密／近似／計算しない・行列）', 'node', ['tests/e2e_workbench.mjs']], ['リッチ解説（iPhone・iPad・PC の幅、ライト・ダーク、操作、既存の解説との共存、dist・オフライン）', 'node', ['tests/e2e_rich.mjs']], ['数学知識体系（概念・定理・知識マップの画面、解説から重ねて開く説明、スマートフォン・PC、ライト・ダーク、dist・オフライン）', 'node', ['tests/e2e_kb.mjs']], ['分野の区分の画面（大学院のタブ・幾何の大区分の見出し：科目のページ・分野を選ぶ・定着度・検索）', 'node', ['tests/e2e_fields.mjs']], ['講義・学習カード・証明の練習（固有値と対角化：スマートフォン・PC、ライト・ダーク、理解度チェック・並べ替え・根拠・仮定、dist・オフライン）', 'node', ['tests/e2e_learn.mjs']], ['ワークベンチの級数・微分方程式・2 変数（スマートフォン・PC、ライト・ダーク、タップで初期値・勾配、古い保存、dist・オフライン）', 'node', ['tests/e2e_calc3.mjs']], ['証明・導出の練習を全定理に（分野のページを定理ごとに・空欄補充・自力で記述・仮定の必要性・並べ替え・根拠、スマートフォン・PC）', 'node', ['tests/e2e_proofs4.mjs']], ['学習記録 schema 5（前の保存先からの移行・講義の位置と理解度チェック・学習カードの想起・練習の記録・ブックマーク・分野の進み具合、スマートフォン・PC）', 'node', ['tests/e2e_records6.mjs']], ['品質の検証（学ぶ・ワークベンチの新しい画面：コントラスト・押せる大きさ・フォーカス、全講義・カード・練習のページの数式とはみ出し、遅延読み込み・描画の時間・データ量、dist・オフライン）', 'node', ['tests/e2e_quality7.mjs']]);

let failed = 0;
for (const [name, cmd, args] of steps) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
  const ok = r.status === 0;
  const out = ((r.stdout || '') + (r.stderr || '')).split('\n')
    .filter(l => l.trim() && !/No character metrics|UserWarning|warn\(msg\)/.test(l));
  console.log(`${ok ? '✓' : '✗'} ${name}（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  if (!ok) {
    failed++;
    console.log(out.slice(-25).map(l => '    ' + l).join('\n') || `    ${r.error || '終了コード ' + r.status}`);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} 件失敗しました` : '\nすべて通りました');
process.exitCode = failed ? 1 : 0;
