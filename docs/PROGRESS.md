# 進捗（質の改善）

次に続けるときは、最初にこのファイルを読む。計画は [ロードマップ](EUCLEA_QUALITY_ROADMAP.md)、根拠は [質の監査](audit/quality-audit-2026-12-26.md)。

最終更新：2026-12-26

## 場所

- ブランチ：`euclea-difficulty-quality`（`origin/euclea-geometry-fields` の e4a233c から）。HEAD は `git log -1` で確かめる。worktree は使っていない。
- `main` へ直接 push・マージしない。
- **依存関係**：`main` には、`workbench-phase2` から `euclea-geometry-fields` までの一直線のブランチ（58コミット）がまだ入っていない。この作業の PR の base は `euclea-geometry-fields`。先に `euclea-geometry-fields` を `main` へ入れる必要がある。

## 済んだこと

- 全数の集計と、標本 164問の判定（`tools/quality_audit.py`、`docs/audit/quality-audit*`）。
- 新規 14問（[設計の記録](audit/quality-new-problems.md)）、改訂 14問（`docs/audit/quality-revised.json` に理由）。
- 解法カード 2枚（`counterexample-design`、`finite-to-infinite-compactness`）。
- 画面：要点だけの解説に断り書き、答えを明かす疑いのある題名を解く前の一覧で隠す。
- 難易度4の条件（[収録計画 §3-4](EUCLEA_COVERAGE_PLAN.md)）、[問題の作り方](problem-guide.md) への追記。
- `tests/e2e_modes.mjs` が、空白を含むフォルダで 404 になる不具合の修正。

## 済んでいないこと

- 解説が要点だけの類題 6,141問。
- 標本で「改訂」と判定した残り：難易度4 が 27問、難易度2・3 が 29問。「発展化」が 8問。
- 改善後の標本を、別の判定者が採点すること。

## テスト

- `node tests/run.mjs` と同じ内容（52項目）：すべて合格。
- ブラウザの通し操作 10本：すべて合格。
- 合格は、数学的な正しさを示すものではない。

## 人の確認が必要なもの

- 新規 14問・改訂 14問の数学的確認（人による確認は全体で 0問）。
- [ロードマップ](EUCLEA_QUALITY_ROADMAP.md) の「人の判断を待つもの」。
- 管理表（xlsx）への反映：`docs/audit/quality-sheet-rows.csv`（28問）。**写す前に古い管理表から取り込むと、改訂が元に戻る。** 解法カード 2枚と `content/units_ai.json` も手元の管理表にはない。

## 次の作業

難易度4で「改訂」と判定した次の問題の解説を完結させる（判定の理由は `docs/audit/quality-audit-judgments.json`）。

AL-04-008、AL-FLD-046、AL-GAL-031、AL-GRP-048、AL-LIN-121、AL-LIN-126、AL-RNG-1213、AL-RNG-1245、AL-RNG-602、AN-07-008、AN-CAL-100、AN-CPX-059、AN-FUN-4824、AN-MVA-040、AN-MVA-077、AN-PDE-037、AN-REA-167、AN-REA-2598、GE-05-008、GE-ATP-048、GE-DGE-1003、GE-LGE-002、GE-TOP-2181、OT-03-008、OT-04-008、OT-PRB-6324、OT-PRB-6918

手順：

1. 問題を解き直し、`content/problems/*.json` の `statement`・`answer`・`solutions`・`idea` を直す。
2. `docs/audit/quality-revised.json` に ID と理由を足す。
3. `python3 tools/build_app_data.py` → `python3 tools/make_values.py content` → `node tools/make_figures.mjs content` → `node tools/make_choices.mjs content` → もう一度 `build_app_data.py`。
4. `python3 tools/coverage_report.py`、`python3 tools/quality_audit.py --write`、`python3 tools/sheet_rows.py > docs/audit/quality-sheet-rows.csv`。
5. 作成とは別の AI が解き直す。`node tests/run.mjs --e2e`。
