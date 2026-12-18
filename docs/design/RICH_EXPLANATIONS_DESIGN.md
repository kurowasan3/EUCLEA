# リッチ解説・図解・グラフの設計（Phase 3、2026-12-18）

ブランチ `euclea-rich-explanations`（`workbench-phase2` の `67145af` から。Phase 2 と最終レビューの修正をすべて引き継ぐ）。

## 1. 現状（調査の結果）

### 1-1. 解説データ

| 項目 | 今の仕組み |
|---|---|
| 正規データ | `content/problems/<分野>.json` の各問題に `solutions: [{id, kind, tex}]`（LaTeX の長い文字列）・`idea.tex`（核となるアイデア）・`answer.tex` |
| 確認の状態 | `quality: {status, checks: {dual, sympy, human}, verified}`・`provenance.method`（例：「AI作成」）。人の確認は `content/quality/human.json` |
| アプリ用 | `tools/build_app_data.py` が本文を `data/b/<塊>.json` の `s`（解説の HTML）・`k`（核のアイデア）・`af`（答えの図）に。一覧は `data/index.json` |
| 表示 | `js/app.js` の `solutionHTML()`：`formatSolution`（文末で改行・∫Σlim を大きく）→ `solutionSections`（小問 (1)(2)… で区切る）→ KaTeX の auto-render（`math(el)`） |
| 図 | 問題の図 `content/figures.json`（474 問。グラフの式）、答えの図 `af`。どちらも `mountGraph`（canvas の対話的なグラフ） |
| 問題との結びつき | 問題 ID（`AL-01-002` など。変えない） |
| オフライン | Service Worker が `data/*` を初回に保存（データの版ごと）。本文の塊はハッシュつき URL で「まずキャッシュ」 |

### 1-2. グラフ・図

| 部品 | 中身 | 使い方 |
|---|---|---|
| `js/graph.js` | 2D グラフ（canvas）。陽関数・陰関数・不等式・媒介変数・極座標・点・スライダー・タップ・跳びで線を切る・穴 | 問題の図・答えの図・グラフのタブ・ワークベンチ |
| `js/graph3d.js` | 曲面・空間曲線 | 3D の答えの図 |
| `js/plane.js` | 複素数平面・ベクトル | 複素数平面の図 |
| `js/workbench.js` | 2×2 の線形写像の SVG（`drawMap`） | ワークベンチ |
| `js/cas.js`・`linalg.js`・`interval.js` | 記号微分・定義域・積分・行列の厳密な計算 | ワークベンチ |

不足：

- 解説の中に、文章と並べて置く静的で正確な図（拡大しても潰れない・代替テキスト・凡例・目盛り）が無い。
- 数列・等高線の図が無い。
- 解説の文章と図の数値が同じデータから作られていない。

### 1-3. 方針（重複して作らない）

- **数式**：KaTeX と、`app.js` の `math`・`tex` を使う。
- **計算**：`cas.js`（関数・導関数・定義域・積分）と `linalg.js`（行列・固有値）を使う。図に描く数値も、文章に書く数値も、ここから取る。
- **対話的なグラフ**：既存の `mountGraph` を使う（解説の中で「グラフのタブに写す」もできる）。
- **新しく作るもの**：
  - 解説の中の静的な図の SVG（`js/plot.js`）
  - リッチ解説のデータ形式・検査・表示（`js/rich.js`）
  - 操作できる教材の部品（`js/rich.js` の interactive）

## 2. データ形式 `euclea.rich/1`

保存場所：`content/rich/<問題ID>.json`（1 問 1 ファイル）。

- ビルドで `data/rich.json` にまとめる。
- 既存の問題データ（`content/problems`・`data/b`）は変えない（移行しない）。
- リッチ解説が無い問題は、今までどおりの解説だけを出す（後方互換）。

```json
{
  "schema": "euclea.rich/1",
  "problem": "AL-01-002",
  "title": "…",
  "review": { "status": "draft", "author": "ai", "created": "2026-12-18", "reviewer": null, "reviewed": null },
  "concepts": ["c.la.eigenvalue"],
  "objects": { "A": { "type": "matrix", "value": "4 1; 2 3" }, "f": { "type": "function", "expr": "x^3-3x" } },
  "checks": [ { "id": "eig", "type": "eigenvalues", "matrix": "A", "expect": ["2", "5"] } ],
  "blocks": [ { "id": "b1", "type": "heading", "section": "overview", "text": "問題の概要" } ]
}
```

### 2-1. 共通の項目（ブロック）

| 項目 | 意味 |
|---|---|
| `id` | ブロックの ID（文書の中で一意。必須） |
| `type` | 種類（下の表） |
| `section` | 標準構造の段（§3）。見出しの目次と「短い解説」の選び方に使う |
| `detail` | `true` なら「詳しい解説」だけで出す |
| `concepts` | 関連する概念 ID（`c.…`。[設計と今後](../EUCLEA_ARCHITECTURE_ROADMAP.md) §4） |
| `problems` | 関連する問題 ID |
| `uses` | 使う図・グラフ・定理・検算の ID |

### 2-2. ブロックの種類

| type | 内容 | 必須 |
|---|---|---|
| paragraph | `text`（インラインの `$…$`、`**強調**`、参照 `{{eq:ラベル}}`・`{{thm:ID}}`・`{{ck:ID}}`） | text |
| heading | `text`・`level`（2・3） | text |
| math | `tex`（独立した数式） | tex |
| equation | `tex`・`label`（式番号を自動で振る。`{{eq:label}}` で参照） | tex, label |
| derivation | `steps: [{tex, why}]`（途中式と、その変形の理由） | steps |
| figure | `figure`（模式図：`vectors`・`linear-map`・`contour`）・`caption`・`alt` | figure, alt |
| graph | `plot`（関数・数列のグラフ）・`caption`・`alt` | plot, alt |
| table | `head`・`rows`・`caption` | rows |
| list | `items`・`ordered` | items |
| callout | `kind`（note・why・warning・check）・`title`・`text` | text |
| theorem | `kind`（definition・theorem・lemma・proposition）・`name`・`text`・`ref`（`{{thm:ref}}` で参照） | text |
| proof | `text` または `steps` | text か steps |
| example | `title`・`text` | text |
| summary | `items` | items |
| interactive | `widget`（param-function・tangent・integral・sequence・matrix-map）と設定・`alt` | widget, alt |

### 2-3. 数式と図を同じデータから

- `objects` に関数・行列を一度だけ書く。図（`plot`・`figure`）も、検算（`checks`）も、文章の参照（`{{ck:ID}}`）も、この名前で参照する。
- **凡例の数式**は、式から自動で作る（`toTeX`）。手で書いた凡例と式が食い違わない。
- **点の y 座標・接線の傾き・面積の値**は、表示するときに `cas.js` で計算する。データに数値を書かない。
- **点の位置**：点に `on: "f"` とあれば、その点が曲線の上にあることをテストで確かめる。
- **検算 `checks`**：解説に書いた主張（固有値・導関数・値・極限・級数の和・臨界点など）を、テストが `cas.js`・`linalg.js`・数値計算で確かめる。
  - 文章の `{{ck:ID}}` は、その検算の `expect` を TeX で表示する。確かめた値と書いてある値は同じもの。
- **確かめ方の区別**：
  - 厳密：有理数・記号の計算。
  - 数値：極限・級数の和。誤差の許容を持たせる。
  - 数値の確かめは「証明」ではないと、記録に書く。

### 2-4. 版と検査

- `schema` の主版（`/1`）が違う文書は表示せず、既存の解説だけを出す。
- 検査（`validateRich`、`js/rich.js`）：
  - 必須の項目、ブロックの種類と項目、ID の一意性。
  - 参照の解決（`{{eq:}}`・`{{thm:}}`・`{{ck:}}`、`objects` の名前）。
  - 式が読めるか、図の範囲の順序。
  - 代替テキストの必須。
  - 確認の状態の約束（下）。
- 確認の状態：
  - `author: "ai"` の文書は `status: "draft"` のまま。
  - `reviewed` にするには `reviewer` に人の名前と `reviewed` の日付が要る。
  - `AI`・`Claude` などの名前は使えない（検査で止める）。
  - 画面には「AI が作成した下書き・人による確認はまだ」と出す。

## 3. 解説の標準構造

`section` の値と見出し：

| section | 見出し | 短い解説で出すか |
|---|---|---|
| overview | 問題の概要 | 出す |
| prereq | 必要な知識 | 出す |
| setup | 状況の整理 | 詳しい解説だけ |
| strategy | 解法の方針 | 出す |
| solution | 詳しい解答 | 出す（`detail` のブロックを除く） |
| visual | 図・グラフで理解する | 出す |
| why | なぜ？ | 詳しい解説だけ |
| verify | 検算 | 詳しい解説だけ |
| pitfall | つまずき注意 | 出す |
| generalize | 一般化 | 詳しい解説だけ |

すべてを埋める必要は無い。

## 4. 図・グラフ（`js/plot.js`、SVG）

`plot.kind`：

- **function**：`curves`（関数・導関数 `of: "f'"`・`"f''"`）、`points`、`tangent`、`area`、`asymptotes`、範囲 `x`・`y`。
  - 数値は `cas.js` の厳密な評価（途中で ∞ なら NaN）で標本を取る。定まらない点・跳びで線を切る。
- **sequence**：`term`（n の式）・`n` の範囲・部分和 `partial`・極限の線 `limit`・ε の帯 `eps`。
- **vectors**：ベクトル・内積・射影。
- **linear-map**：行列で平面の格子・単位正方形がどこへ移るか。固有ベクトルの方向は `linalg.js` から。
- **contour**：2 変数関数の等高線（格子で計算する近似）・点・勾配。

描き方の約束：

- 軸・目盛り・軸の名前・凡例。
- 色だけに頼らない：線の種類（実線・破線・点線）と点の形（●○■）。
- ダークモードは CSS 変数。
- `viewBox` で拡大しても潰れない。
- `role="img"`・`aria-label`（代替テキスト）・キャプション。
- 定義域の外は描かない。

## 5. 操作できる教材（interactive）

共通の形：

- 設定（式・パラメータの範囲）→ スライダー・入力 → 図（`plot.js`）と値（`cas.js`）を描き直す。
- 値は計算して表示し、「厳密」「近似」の区別は `cas.js` の結果に従う。

| widget | 操作 | 表示 |
|---|---|---|
| param-function | 係数 a・b・c をスライダーで | グラフと今の式 |
| tangent | 接点 x₀ をスライダーで | 接線と傾き f′(x₀) |
| integral | 区間の端 a・b をスライダーで | 面積と定積分の値（多項式は厳密、それ以外は近似と保証された範囲） |
| sequence | 項数 N をスライダーで | 部分和の推移と S_N |
| matrix-map | 行列の成分を入力で | 格子の行き先・固有ベクトル |

## 6. 画面

- 「解答・解説」の下に「詳しい解説（AI 作成・未確認）」を出す。
- 「短い／詳しい」の切り替え。見出しの目次から移動できる。
- 定理・式番号の参照は、その場所へのリンク。
- 幅 900px 以上（iPad 横・PC）では、問題文を横に並べて固定する。スマートフォンでは「問題文をもう一度見る」を開いて読む。
- 数式・表は、その場で横にスクロールする。画面全体は横にはみ出さない。
- ライト・ダークの両方。

## 7. 進め方

| 段 | 内容 |
|---|---|
| 3-A | この調査と設計 |
| 3-B | データ形式・検査・表示（`js/rich.js`）・ビルド |
| 3-C | 図・グラフ（`js/plot.js`） |
| 3-D | 操作できる教材 |
| 3-E | サンプル解説 4 問（AN-02-001 微分・積分（2 変数の極値）・AL-01-002 線形代数・AN-01-003 数列・級数・AN-01-011 関数・解析） |
| 3-F | 画面とテスト（各段でもテストする） |

## 8. 範囲の外（今回しない）

- 3D の静的な図（既存の `graph3d` を、答えの図と同じく対話的なまま使う）。
- 概念・定理のデータ（`c.…`・`t.…`）の本体。ID の欄だけ用意する。
- 既存の解説の一括変換。

## 9. 実装（2026-12-18、v0.8.0）

| 部品 | ファイル |
|---|---|
| 検査・表示・教材 | `js/rich.js`（`validateRich`・`renderRich`・`mountRich`・`widgetState`・`widgetCompute`） |
| 図・グラフ（SVG） | `js/plot.js`（`renderPlot`：function・sequence・contour・linear-map・vectors） |
| 検算の実行 | `tools/rich_checks.mjs`（`node tools/rich_checks.mjs` で一覧） |
| データ | `content/rich/<問題ID>.json` → `tools/build_app_data.py` → `data/rich.json`（`catalog.js` の `loadRich`） |
| 画面 | `js/app.js` の `mountRichHost`（解答・解説の下に足す。起動の後に `data/rich.json` を先に取っておき、オフラインでも出せるように） |
| テスト | `tests/rich.test.mjs`（単体）・`tests/e2e_rich.mjs`（ブラウザ）・`tests/fixtures/rich-widgets.json`（教材5種類のテスト用文書） |

検算の種類（`checks[].type`）：`derivative`・`identity`・`value`・`critical-points`・`hessian`・`eigenvalues`・`eigenvector`・`diagonalization`・`matrix-power-entry`・`matrix`・`limit`・`series-sum`・`power-series`・`factorial-ratio`・`factorial-value`・`partial-sums`。
結果は exact（有理数・記号）・points（有理数の点で厳密に一致）・numeric（浮動小数点。証明ではない）を区別する。

図と文章の食い違いを防ぐ仕組み：

- 点の y・接線・固有ベクトル・凡例の式は、表示のたびにデータの式から計算する。
- 図の点に `check` を付けると、その値が検算の値と一致することをテストで確かめる（白丸の極限の値など）。
- 数列の極限の線は、同じ数列の検算（級数の和・極限）の値と一致しなければテストが落ちる。

人による確認が必要な箇所は [docs/audit/rich-explanations-review-2026-12-18.md](../audit/rich-explanations-review-2026-12-18.md)。
