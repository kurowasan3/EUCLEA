# 数学知識体系（概念・定理）の設計（Phase 4、2026-12-19）

ブランチ `euclea-knowledge-base`（`euclea-rich-explanations` の `cd28ea8` から。Phase 2 の `fa3efd3`・最終レビューの修正・Phase 3 の4コミットを含む）。

## 1. 現状（調査の結果）

| もの | 今の仕組み | Phase 4 での扱い |
|---|---|---|
| 問題 | `content/problems/*.json`。ID は `AN-01-011` など | 変えない。概念・定理から問題IDで参照するだけ |
| 解法カード | `content/techniques.json`（`pre`・`rec`・`rel`・`alt` の関係、`#tech=ID` の画面） | 変えない。「解き方」の単位。概念・定理から `techniques` で参照する |
| リッチ解説 | `content/rich/*.json`（`euclea.rich/1`）。ブロックの `concepts` に ID（`c.an.lhopital` など 14 個）。定理ブロックは文書の中だけの `ref` | ID の欄はそのまま。知識ベースの `former`（旧 ID）で今の ID に解決する。新しく `{{c:ID}}`・`{{t:ID}}` の参照と、定理ブロックの `kb` を足す |
| 概念・定理の本体 | 無い（ID だけ） | 新しく作る |

Phase 3 のリッチ解説には、定理を `c.` で書いた ID があります（例：`c.an.lhopital`・`c.an.ratio-test`・`c.an.taylor`）。
これらは書き換えず、定理の側に `former: ["c.an.lhopital"]` を持たせて解決します（解法カードの `former` と同じ考え方）。

## 2. データ（`euclea.kb/1`）

保存：`content/knowledge/concepts.json`・`content/knowledge/theorems.json`（`{ schema, records: [...] }`）。
ビルドで `data/kb.json` にまとめる（`dataVersion` つき、オフラインは `data/*` と同じ）。

### 2-1. 共通の項目

| 項目 | 意味 |
|---|---|
| `id` | `c.<分野>.<名前>`（概念）・`t.<分野>.<名前>`（定理）。分野：`an` 解析・`sr` 数列と級数・`la` 線形代数・`de` 微分方程式 |
| `name`・`aliases` | 名前・別名 |
| `area`・`category` | 分野（上の4つ）・分類（例：極限、固有値） |
| `former` | 以前の ID（リッチ解説の旧 ID を解決） |
| `problems` | 関連問題（公開中の問題ID） |
| `techniques` | 関連する解法カード |
| `sources` | 出典：`{ title, author, locator, checked }`。`checked: false` は「記述と照合していない」 |
| `provenance` | 作成者：`{ author: "ai" \| "human", created, method }` |
| `review` | 確認状態：`{ status: "draft" \| "reviewed", reviewer, reviewed }`。AI は確認者にできない（リッチ解説と同じ規則） |
| `verification` | 自動で確かめられる範囲の分類（§4） |
| `objects`・`checks` | 具体例を確かめる検算（リッチ解説の `tools/rich_checks.mjs` と同じ種類） |

### 2-2. 概念

`definition`（定義）・`intuition`（直観的な説明）・`explanation`（数学的な説明）・`examples`・`nonExamples`（反例・当てはまらない例）・`relations`。

### 2-3. 定理・命題

| 項目 | 意味 |
|---|---|
| `kind` | theorem・proposition・lemma・corollary |
| `statement` | 正確な命題（仮定と結論を含む全文） |
| `hypotheses` | 仮定：`[{ id: "H1", text }]`。番号つきで、反例から参照する |
| `conclusion` | 結論 |
| `proof` | 証明：`{ steps: [{ text, uses }] }` |
| `proofIdea` | 証明の要点 |
| `uses` | 使う定義（概念）・補題（定理） |
| `examples` | 具体例 |
| `failures` | 適用できない例：`{ text, violates: ["H2"] }`（どの仮定が破れているかを必ず書く）、または誤解しやすい例：`{ text, kind: "misconception" }` |

**適用条件を曖昧にしないため**：

- 仮定は1つずつ番号をつけ、適用できない例は、破れている仮定の番号を必ず持つ（検査で確かめる）。
- 定理（kind が theorem・proposition・lemma・corollary）は仮定を1つ以上持つ。
- 「成り立たない」例（仮定が破れていて結論も成り立たない）と、「誤解しやすい」例（逆は成り立たない・定理の外の話）を分ける。

### 2-4. 関係

概念の `relations: [{ type, to }]`：

| type | 意味（A → B） | 向き | 循環の検査 |
|---|---|---|---|
| `requires` | A は B を前提とする | あり | する |
| `extends` | A は B を発展させた概念 | あり | する |
| `special-case-of` | A は B の特殊な場合 | あり | する |
| `uses-theorem` | A は定理 B を利用する | あり（B は定理） | しない（下の注） |
| `equivalent` | A と B は同値 | なし | 同値な組をまとめてから検査 |
| `related` | 関連する | なし | しない |

定理の `uses`（使う定義・補題）も、依存の辺として循環の検査に入れる。
`uses-theorem` は入れない：「固有値」を扱うのに「固有方程式の定理」を使い、その定理が「固有値」の定義を使うのは循環ではないため（定義の依存ではなく、使い方の関係）。
逆向きの関係（「この概念を前提にする」「一般化」「この概念を使う定理」）は保存せず、表示のときに計算する（両方に書いて食い違うことを防ぐ）。

検査（`validateKB`）：

- ID の形・一意性（旧 ID も含めて重複しない）。
- 存在しない ID（関係・`uses`・`problems`・`techniques`）。
- 自分自身への関係、同じ組の重複、関係の種類と相手の種類（`uses-theorem` の相手は定理、それ以外は概念）。
- 同値と前提の矛盾（A ≡ B なのに A が B を前提にする）。
- 循環：同値な概念をまとめたうえで、依存の辺（`requires`・`extends`・`special-case-of`・定理の `uses`）に有向の閉路がないこと（強連結成分で見つけ、閉路の ID を示す）。
- 定理の仮定・結論・適用できない例の参照。
- 確認状態の規則。

## 3. 画面

| 画面 | ハッシュ | 内容 |
|---|---|---|
| 一覧 | `#kb` | 分野ごとの概念・定理、名前で絞り込み、確認状態 |
| 概念 | `#concept=ID` | 定義・直観・説明・例・反例・前提（さかのぼった全部を、学ぶ順に）・関係（両方向）・関連定理・関連問題・使っている詳しい解説・出典・確認状態 |
| 定理 | `#theorem=ID` | 命題・仮定（H1…）・結論・証明（各段の使う定理）・要点・使う定義と補題・例・適用できない例（破れている仮定）・関連問題・出典・確認状態 |
| 知識マップ | `#kmap`・`#kmap=ID`・`#kmap=area:an` | データから作る依存関係の図（SVG）。前提が上、発展が下。ID を指定すると、その前提と直接の発展だけ |

知識マップ：

- 層の割り当て（前提からの最長の道の長さ）と、層の中の並べ替え（重心法）で配置する。
- 概念は角丸の長方形、定理は二重線の長方形。関係の種類は線の種類で区別（色だけにしない）。
- 図と同じ内容を、文字の一覧（学ぶ順）でも出す（読み上げ・図が読みにくい人のため）。

リッチ解説との統合：

- ブロックの `concepts` は、知識ベースにあれば名前のチップとして出す。
- 文の中の `{{c:ID}}`・`{{t:ID}}`、定理ブロックの `kb` もチップにする。
- 演習の画面では、押すと**画面の上に開く小さな説明**（定義・仮定と結論・前提）を出し、演習の画面から移らない（解答の途中の状態を失わないため）。全体のページは新しいタブで開く。

## 4. 品質管理

`verification.statement`：

| 値 | 意味 |
|---|---|
| `definition` | 定義（取り決め）。正しさではなく、標準的な定義と合っているかを人が確かめる |
| `needs-proof` | 一般の命題。自動では確かめていない。証明を人が確かめる |
| `computational` | 有限の計算で決まる主張。検算で確かめた |

具体例・反例は `check` で検算と結びつけられる（`tools/rich_checks.mjs` の種類を再利用）。
画面には「自動で確かめた例 k / n」「命題そのものは自動では確かめていない」と出す。

- AI が作ったものは `provenance.author: "ai"`・`review.status: "draft"`。
- 出典は書名だけで、`checked: false`（章・頁と記述の照合は未実施）。
- 人による確認は開発の妨げにしない：未確認のデータでも検査・表示・テストはすべて動く。

## 5. 初期データ

解析（`an`）・数列と級数（`sr`）・線形代数（`la`）・微分方程式（`de`）を少数ずつ。
量より、関係と参照の正しさを優先する。リッチ解説の 14 個の ID はすべて解決できるようにする。

## 6. 変えないもの

- 問題 ID・学習記録・採点。
- 解法カードのデータ。
- リッチ解説の既存の ID（`former` で解決する）。
- 既存の数式・グラフエンジン（検算に cas.js・linalg.js、図に SVG を自前で）。
- 依存パッケージは増やさない。

## 7. 実装（2026-12-19、v0.9.0）

| 部品 | ファイル |
|---|---|
| 検査・関係の計算・循環の検出（強連結成分、再帰なし） | `js/kb.js`（`validateKB`・`indexKB`・`relationsOf`・`prerequisitesOf`・`layers`・`findCycles`・`richUsage`） |
| 画面の HTML・知識マップの SVG | `js/kbview.js`（`conceptPageHTML`・`theoremPageHTML`・`kbIndexHTML`・`kbSummaryHTML`・`knowledgeMapSVG`・`mapIds`） |
| データ | `content/knowledge/concepts.json`（28）・`theorems.json`（20）→ `tools/build_app_data.py` → `data/kb.json`（`catalog.js` の `loadKB`） |
| 画面 | `js/app.js`：`#kb`・`#concept=`・`#theorem=`・`#kmap`、演習の画面に重ねる説明（`openKBSheet`）、解法カードの一覧からの入口 |
| リッチ解説 | `js/rich.js`：`{{c:ID}}`・`{{t:ID}}`、定理ブロックの `kb`、使う概念・定理のチップ。`validateRich(doc, { kb })` で ID を確かめる |
| 検算 | `tools/rich_checks.mjs` に `determinant`・`diagonalizable` を追加（linalg.js の判定） |
| テスト | `tests/kb.test.mjs`（単体）・`tests/e2e_kb.mjs`（ブラウザ・dist・オフライン） |

知識マップの配置：

- 層は前提からの最長の道の長さで決め、層の中は重心法で4回並べ替える。
- 依存の辺はすべて上（前提）から下（発展）へ向く（テストで確かめる）。
- 関連（related）と「利用する定理」の線は図では省き、各ページの「関係」に出す。

人による確認が必要な箇所は [docs/audit/knowledge-base-review-2026-12-19.md](../audit/knowledge-base-review-2026-12-19.md)。
