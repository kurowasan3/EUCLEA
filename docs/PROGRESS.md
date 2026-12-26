# 進捗（質の改善）

次に続けるときは、最初にこのファイルを読む。計画は [ロードマップ](EUCLEA_QUALITY_ROADMAP.md)、根拠は [質の監査](audit/quality-audit-2026-12-26.md)。

最終更新：2026-12-26

## 場所

- PR：[kurowasan3/EUCLEA#1](https://github.com/kurowasan3/EUCLEA/pull/1)（base は `euclea-geometry-fields`）
- ブランチ：`euclea-difficulty-quality`（`origin/euclea-geometry-fields` の e4a233c から）。HEAD は `git log -1` で確かめる。worktree は使っていない。
- `main` へ直接 push・マージしない。
- **依存関係**：`main` には、`workbench-phase2` から `euclea-geometry-fields` までの一直線のブランチ（58コミット）がまだ入っていない。この作業の PR の base は `euclea-geometry-fields`。先に `euclea-geometry-fields` を `main` へ入れる必要がある。

## 済んだこと

- 全数の集計と、標本 164問の判定（`tools/quality_audit.py`、`docs/audit/quality-audit*`）。
- 新規 14問（[設計の記録](audit/quality-new-problems.md)）、改訂 312問（標本で見つけた誤り 8問を含む。`docs/audit/quality-revised.json` に理由）。
- 改訂したうち 3問（GE-TOP-107・AN-CPX-412・GE-DGE-5384）は非公開のまま。後の2問は、第15弾の抽出で `quality.status` を見ずに選んだもの。次からは `quality.status` が `hidden` の問題を除いて選ぶ。
- 解法カード 2枚（`counterexample-design`、`finite-to-infinite-compactness`）。
- 画面：要点だけの解説に断り書き、答えを明かす疑いのある題名を解く前の一覧で隠す。
- 難易度4の条件（[収録計画 §3-4](EUCLEA_COVERAGE_PLAN.md)）、[問題の作り方](problem-guide.md) への追記。
- `tests/e2e_modes.mjs` が、空白を含むフォルダで 404 になる不具合の修正。
- `tests/server_guard.test.mjs` が、時刻の重なり（同じミリ秒）でまれに失敗する不具合の修正。
- 画面：別行立ての数式の直後の小問「(2)」が、前の小問の枠に入ってしまう不具合を修正（検定のコースを含む 161問の表示。文章は変えていない）。用語「上限」の説明が途中で切れる不具合も修正。
- ホーム画面アプリで、演習中の × が上部の帯「EUCLEA」に隠れて押せない不具合を修正。帯の高さに上の余白が二重に足されていた。演習中は帯の文字を出さず、× の段を上部に固定する（`tests/e2e_ui.mjs` に、上の余白 59px での検査を追加）。実機ではまだ確かめていない。

## 済んでいないこと

- 解説が要点だけの類題 5,850問。
- 標本で判定した分の残り：「発展化」が 8問（「改訂」はすべて直した）。
- 改善後の標本を、別の判定者が採点すること。

## テスト

- `node tests/run.mjs` と同じ内容（52項目）：すべて合格。
- ブラウザの通し操作 10本：すべて合格。
- 合格は、数学的な正しさを示すものではない。

## 人の確認が必要なもの

- 新規 14問・改訂 312問の数学的確認（人による確認は全体で 0問）。
- [ロードマップ](EUCLEA_QUALITY_ROADMAP.md) の「人の判断を待つもの」。
- AL-FLD-082 と AL-FLD-1884（改訂済み）はほぼ同じ内容。片方を残すか、082 を別の内容にするか。今は 082 に手を付けていない。
- GE-TOP-107 を公開に戻すかどうか。問題文が「原題」を参照していたため非公開だったが、改訂で単独で読めるようになった。今は非公開のまま。
- 管理表（xlsx）への反映：`docs/audit/quality-sheet-rows.csv`（326問）。**写す前に古い管理表から取り込むと、改訂が元に戻る。** 解法カード 2枚と `content/units_ai.json` も手元の管理表にはない。

## 次の作業

1. 標本で「発展化」と判定した 8問（`docs/audit/quality-audit-judgments.json` の `action`）。
2. ロードマップの段3：難易度4の類題を分野ごとに 10〜20問ずつ。解説が要点だけの類題 5,850問が対象。

手順：

1. 問題を解き直し、`content/problems/*.json` の `statement`・`answer`・`solutions`・`idea` を直す。
2. `docs/audit/quality-revised.json` に ID と理由を足す。
3. `python3 tools/build_app_data.py` → `python3 tools/make_values.py content` → `node tools/make_figures.mjs content` → `node tools/make_choices.mjs content` → もう一度 `build_app_data.py`。
4. `python3 tools/coverage_report.py`、`python3 tools/quality_audit.py --write`、`python3 tools/sheet_rows.py > docs/audit/quality-sheet-rows.csv`。
5. 作成とは別の AI が解き直す。`node tests/run.mjs --e2e`。

## 進行中：第17弾（2026-12-27 に抽出、未着手のものは次回ここから）

公開中（`quality.status` が `hidden` でない）・難易度4・解説がアイデアと同じ問題から選んだ 20問：
GE-ATP-684, GE-ATP-1211, GE-ATP-127, AL-RNG-654, AL-RNG-155, AN-CPX-647, AN-CPX-1088, AN-FUN-3124, AN-FUN-039, AN-REA-920, AN-REA-1085, OT-PRB-6321, GE-RIE-5674, AL-GRP-056, AL-LIN-339, AL-GAL-640, AN-ODE-3368, GE-DGE-5657, AN-MVA-042, GE-DTP-057。

- AN-CPX-1088(3)：元の解説は最小値をとる点を z=±3 としているが、正しくは z=3i（最小値 10 は正しい）。
- GE-ATP-127 は改訂済みの GE-ATP-3915 と内容が近いので、一般の自由群に広げて区別する。
