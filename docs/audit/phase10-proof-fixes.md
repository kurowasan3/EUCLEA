# Phase 10-B：Phase 10-A の独立検証に基づく修正

**この文書は AI（Claude）による修正の記録です。「確かめた」「成り立つ」と書いたことも、人による数学的確認ではありません。** 構造の検査（`shows` を含む）や数値の確かめに合格したことは、段の推論が正しいことを保証しません。

文中の件数は `<!--n:キー-->値<!--/n-->` の目印で囲み、`node tools/kb_audit.mjs` が監査の記録（`content/knowledge/verification-findings.json`）とデータから書き込みます。ID の一覧は `<!--ids:キー-->` で囲んで照合します。

## 1. 対象とバージョン

- 起点：Phase 9（v0.14.0、`euclea-proof-presentation` の `38a6694`）。作業：v0.15.0、ブランチ `euclea-proof-fixes-phase10`。main は変更していない
- 根拠：Phase 10-A の独立検証の報告（[phase10a-independent-verification.md](phase10a-independent-verification.md)、保存して以後書き換えない）の D-1〜D-11
- 比較用に Phase 9 の終わりのデータを `tests/fixtures/kb-v2-phase9/`、監査の文書を `docs/audit/kb-closure-report-phase9.md` に保存した
- 問題 ID・問題データ（問題文・解答・採点）・学習記録・権利情報は変更していない（`data/*.json` で変わったのは `dataVersion` と `kb.json` だけ）
- 知識体系：概念 <!--n:kb.concepts-->42<!--/n-->・定理 <!--n:kb.theorems-->57<!--/n-->・問題との関係 <!--n:kb.links-->113<!--/n-->（Phase 9 は概念 <!--n:kb9.concepts-->41<!--/n-->・定理 <!--n:kb9.theorems-->57<!--/n-->）
- 監査の記録：Phase 10 で <!--n:v10.total-->22<!--/n--> 件（修正 <!--n:v10.fixed-->21<!--/n-->・問題なし <!--n:v10.noissue-->1<!--/n-->・未解決 <!--n:v10.open-->0<!--/n-->）。記録全体で <!--n:all.total-->67<!--/n--> 件（未解決 <!--n:all.open-->0<!--/n-->）

作業は依頼のまとまりごとに分け、それぞれ検査してからコミットした：D-3/D-4（10-1）、D-1/D-2（10-2）、D-5/D-6（10-3）、D-7〜D-11（10-4）。

## 2. 各項目の実施結果

| 項目 | 区分 | 対象 | 実施内容 | 記録 |
|---|---|---|---|---|
| D-3 | 知識体系の不足 | `t.an.limit-laws` | (v) 商と仮定 H3（$\beta\ne0$）、段 S5 を足した | V10-01 |
| D-4 | 知識体系の不足 | `c.an.function-limit`・新規 `c.an.infinite-limit` | 片側極限を定義に入れ、$\pm\infty$ への発散・$x\to\pm\infty$・$|g|\to\infty$ を新しい概念で定義 | V10-02 |
| D-1 | 説明の不足 | `t.an.leibniz-integral-rule` S3 | $\eta$・$h_0$・$(x+h,t)\in R$ を書いた | V10-03 |
| D-2 | 説明の不足 | 同 failures | H2 だけを破る例を足した | V10-04 |
| D-5 | 説明の不足 | `t.an.lhopital` S5、`t.an.lhopital-infinity` S1・S2・S4・S5 | 極限の変数変換を局所補題（L2、L1・L2）にし、連鎖律と分けた | V10-05 |
| D-6 | 根拠の記録 | `t.an.lhopital` S1 | 連続性の根拠を書き、uses に足した | V10-06 |
| D-7 | 適用範囲 | `t.de.linear-system-eigen` | 仮定 H4（区間 $J$ 上の解）、S3 を任意の $t_0$ で | V10-07 |
| D-8 | 説明の不足 | `t.la.steinitz` | 前半と基底の個数を分け、基底が有限であることを書いた | V10-08 |
| D-9 | 説明の不足 | `t.an.limit-laws` S6 | 関数の極限の段を (a)〜(d) に分けた | V10-09 |
| D-10 | 結論と段の対応 | 9 定理 | 結論の部分と shows（V9-05 を閉じた） | V10-11 |
| D-11 | 説明の不足 | `t.an.lhopital-infinity` failures | H3 が破れる例の文を書き直した | V10-10 |
| — | 変更なし | 8 定理 | 独立検証で成り立つと判断（推論は変えない） | V10-12 |

### D-3 商の極限

$|b_n-\beta|<\frac{|\beta|}2$ となる番号 $N_1$ から先で、三角不等式から $|b_n|>\frac{|\beta|}2>0$（分母が $0$ でない。数列 $\frac{a_n}{b_n}$ はそこから先で定義され、最初の有限個の項は極限に関係しない）。その範囲で $\left|\frac1{b_n}-\frac1\beta\right|=\frac{|\beta-b_n|}{|b_n||\beta|}\le\frac{2|b_n-\beta|}{|\beta|^2}$（$|b_n|>\frac{|\beta|}2$ を使う。範囲の外では成り立つとは限らない）。よって $\frac1{b_n}\to\frac1\beta$ で、積 (ii) から商。ロピタル S3（$Q(x)\to\frac{f(y)}{g(y)}$）と微分の基本公式 S3（$\frac{-1}{t(t+h)}\to-\frac1{t^2}$）は、もとからこの定理を根拠に挙げていたので、命題に (v) が入って根拠と内容が一致した。

### D-4 極限の定義

**一つの概念に詰め込まず、有限の値の極限（既存の `c.an.function-limit`）と、無限大・無限遠の極限（新しい `c.an.infinite-limit`）に分けた。** 既存の ε-δ の定義の意味を変えないためと、学ぶ順として後者が前者を発展させたもの（`extends`）だからである。

- `c.an.function-limit`：(1) 両側（$0<|x-a|<\delta$）、(2) 片側（$a<x<a+\delta$、$a-\delta<x<a$）。値は実数
- `c.an.infinite-limit`：(1) 有限の点で $+\infty$（$f(x)>M$）・$-\infty$（$f(x)<M$）に発散、片側を含む。(2) $x\to+\infty$（$x>K$）の極限（値は実数・$\pm\infty$）。(3) $x\to-\infty$（$x<K$）。(4) $|g(x)|\to\infty$ は $|g|$ が $+\infty$ に発散すること
- $g\to+\infty$、$g\to-\infty$ はそれぞれ $|g|\to\infty$ を導くが、逆は成り立たない（$\frac1x$ は $x\to0$ で $|g|\to\infty$ だが $\pm\infty$ に発散しない）。ロピタルの H3 は $|g|\to\infty$ だけを仮定する
- ロピタルの 2 定理・極限の基本性質の命題が使う定義に足した。循環はない（新しい概念は `c.an.function-limit` を発展させたもので、逆向きの関係はない）

### D-1 ライプニッツの公式 S3

(1) $f$ は点 $(x,u)\in R$ で連続なので、$\varepsilon$ に $\eta$ があり、$R$ の点 $(s,t)$ が $|s-x|<\eta$ かつ $|t-u|<\eta$ なら $|f(s,t)-f(x,u)|<\varepsilon$。(2) $b$ は $x$ で微分可能なので連続で、$h_0$ があり $|h|<h_0$ なら $|k|<\eta$。(3) $|h|<\min(\eta,h_0)$ なら、$u$ と $u+k$ の間の $t$ は $|t-u|<\eta$ で、$u,u+k\in[p,q]$ なので $t\in[p,q]$、$(x+h,t)\in R$。点での連続性から動く区間上の評価が出るのは、区間が $h$ とともに 1 点 $u$ に縮み、$\eta$ が $t$ によらない（1 点のまわりの近傍）からである。長方形全体の一様連続性（L1）は使わない（L1 は S2 だけで使う）。命題・仮定・根拠・つながり・式は変えていない（テストで Phase 9 と比べる）。

### D-2 H2 だけを破る例

$R=[-\frac14,\frac14]\times[0,1]$、$\beta(s)=s^2(1-s)^2$（$0\le s\le1$、外では $0$。$\beta'(0)=\beta'(1)=0$ なので $\mathbb R$ で $C^1$）、$f(x,t)=\operatorname{sgn}x\sqrt{|x|}\,\beta(t/\sqrt{|x|}-1)$（$x\ne0$）、$f(0,t)=0$。解析的に確かめたこと：

1. **連続**：$0\le\beta\le\frac1{16}$ なので $|f|\le\frac{\sqrt{|x|}}{16}$。$x\ne0$ では連続関数の合成、$(0,t_0)$ では $|f(x,t)|\to0$
2. **$\partial_xf$ が各点で存在**：$x\ne0$ では $\beta\in C^1$ から。$x=0$ では $t>0$ を固定すると $\sqrt{|h|}<\frac t2$ で $\frac t{\sqrt{|h|}}-1>1$ なので $f(h,t)=0$、$t=0$ では $\beta(-1)=0$。よって $\partial_xf(0,t)=0$
3. **$\partial_xf$ は連続でない**：$x>0$、$s=\frac t{\sqrt x}-1$ で $\partial_xf=\frac{\beta(s)-(s+1)\beta'(s)}{2\sqrt x}$。$\beta'(\frac12)=0$、$\beta(\frac12)=\frac1{16}$ なので $t=\frac32\sqrt x$ で $\frac1{32\sqrt x}\to\infty$
4. **$F$ の計算**：$|x|\le\frac14$ なら $2\sqrt{|x|}\le1$ で、$t=\sqrt{|x|}(s+1)$ と置換して $F(x)=\operatorname{sgn}x\sqrt{|x|}\cdot\sqrt{|x|}\int_0^1\beta=\frac x{30}$（$\int_0^1s^2(1-s)^2ds=B(3,3)=\frac1{30}$）
5. **不一致**：$F'(0)=\frac1{30}$、$\int_0^1\partial_xf(0,t)dt=0$

既存の例（H1・H2 を同時に破る）は残した。数値の確かめ（`tests/math_verify.test.mjs`）は上の計算の確認で、正当性の根拠ではない。

### D-5・D-6 ロピタルの定理

| 局所補題 | 主張 | 定義域・区間の対応 | 根拠 |
|---|---|---|---|
| `t.an.lhopital` L2 | $\lim_{u\to a-0}H(u)=L\iff\lim_{x\to-a+0}H(-x)=L$ | $(-a,-c)\to(c,a)$ の全単射、$-a<x<-a+\delta\iff a-\delta<-x<a$ | 片側極限・無限大への発散の定義だけ |
| `t.an.lhopital-infinity` L1 | $\lim_{x\to+\infty}H(x)=L\iff\lim_{t\to0+0}H(1/t)=L$ | $(0,\frac1c)\to(c,\infty)$ の全単射（$c>0$）、$x>K\iff0<t<\frac1K$（$K>0$） | 無限遠の極限の定義だけ |
| `t.an.lhopital-infinity` L2 | $\lim_{x\to-\infty}H(x)=L\iff\lim_{x\to+\infty}H(-x)=L$ | $(c,\infty)\to(-\infty,-c)$、$x>K\iff-x<-K$ | 同上 |

どの局所補題も $L\in\mathbb R\cup\{\pm\infty\}$ について近傍の言葉で示し、**連鎖律を使わない**。段は【微分】（連鎖律で $\tilde f'/\tilde g'$ が $f'/g'$ に移る）と【極限】（局所補題で H3・H4・結論が移る）に分けた。局所補題を作ったのは、同じ変数変換を H3・H4・結論の 3 か所で使うため。S1 の連続性は「$(a,b)$ で微分可能なので $[x,y]$ で連続」で、`t.an.differentiable-continuous` を根拠に足した。

### D-7 固有ベクトル解

依頼のとおり、任意の初期時刻 $t_0$ で書く方を選んだ（定義域を $\mathbb R$ に限るより適用範囲が広い）。基底展開：$n$ 個の一次独立なベクトルは基底の延長で付け加えるものがなく $\mathbb R^n$ の基底。一意性：$J$ の中の $t_0$ を含む 1 点でない有界閉区間 $I$ ごとに、$R=[t_0-a,t_0+a]\times\overline B(x(t_0),B+1)$（$a$ は $I$ を含む幅、$B$ は $I$ 上の $x,y$ のずれの上界）でピカールの一意性（C2）を使う。$J$ が 1 点なら解の意味がないので、H4 で除き、その例を足した。

### D-8 シュタイニッツ

知識体系の基底の定義（`c.la.basis-dimension`）は有限個のベクトルの組なので、もう一方の基底も定義から有限。そのうえで、無限個のベクトルの集まり（どの有限個も一次独立）が $V$ を張ることはない理由（$m+1$ 個を取り出すと前半に反する）を書いた。

### D-9 関数の極限の段

(a) 2 つの範囲の共通部分（$\delta=\min$、$K=\max$）、(b) 有界性は範囲の中だけ（「$a$ の近くで有界」）、(c) 大小は範囲の共通部分に定義域の点があることを使う、(d) 商は $|g|>\frac{|\beta|}2$ の範囲で。**依頼の「数列版の定理を uses に追加」はしていない**：数列の版は同じ定理の段 S1〜S5 なので、uses に入れると定理から自分自身への辺になる。段どうしのつながりは from（S1〜S5）で表した。

### D-10 9 定理の結論の部分

| 定理 | 結論の部分 ← 示す段 |
|---|---|
| `t.de.linear-system-eigen` | C1 ← S1、C2 ← S3 |
| `t.an.limit-laws` | C1 ← S1、C2 ← S3、C3 ← S4、C4 ← S2、C5 ← S5、C6 ← S6 |
| `t.la.basis-extension` | C1・C2 ← S2 |
| `t.la.rank-nullity` | C1 ← S4、C2 ← S5 |
| `t.la.sign-multiplicative` | C1 ← S1・S2、C2 ← S3、C3 ← S4 |
| `t.la.det-basic-properties` | C1 ← S2、C2 ← S3、C3 ← S4、C4 ← S1、C5 ← S5 |
| `t.la.cofactor-expansion` | C1 ← S2、C2 ← S3、C3 ← S4 |
| `t.la.steinitz` | C1 ← S4、C2 ← S5 |
| `t.an.exp-properties` | C1 ← S1・S2、C2 ← S3、C3 ← S4・S5、C4 ← S6 |

各部分は命題の文の部分に対応する。示す段は Phase 10-A で読み直したもの。**shows は段と部分の対応の記録で、段の推論が正しいことは保証しない。**

## 3. 既存の定理・証明への影響

- 命題が変わったもの：`t.an.limit-laws`（(v) と H3 を足した。(i)〜(iv) はそのまま）、`t.de.linear-system-eigen`（後半を区間 $J$ 上の解に一般化し H4 を足した）。どちらも、それまでの主張を含む
- 段の番号が変わったもの：`t.an.limit-laws`（関数の極限 S5 → S6、結論 S6 → S7）、`t.la.steinitz`（結論 S4 → S6）、`t.an.lhopital-infinity`（結論 S4 → S6、Phase 9 で）。ほかの定理の本文からこれらの段番号を参照している箇所はない（本文の参照の検査で確かめる）
- 証明の依存に足した辺：`t.de.linear-system-eigen` → `t.la.basis-extension`、`t.an.lhopital` S1 → `t.an.differentiable-continuous`、極限の定理・ロピタル → `c.an.infinite-limit`。循環はない
- 問題との関係・学習記録・問題データは変えていない

## 4. 新しく判明した問題

Phase 10-A で報告したもの以外に、数学的な誤りは見つからなかった。作業中に見つけたのは道具の誤り 1 件：Phase の終わりの件数に、後の Phase で見つけた記録（V10-）まで数えていた（`tools/kb_audit.mjs` を直し、その Phase までの記録だけを数える）。コミットの前の検査で見つけ、push 前に直した。

## 5. 未解決・問題なし

未解決：<!--n:all.open-->0<!--/n--> 件。

修正しない（<!--n:all.wontfix-->2<!--/n-->）：

<!--ids:all.wontfix-->
- V8-18 対数関数（範囲外）
- V8-30 段の中で暗黙に使う初等的な事実（方針）
<!--/ids-->

問題なし（<!--n:all.noissue-->5<!--/n-->。AI が読んで判断したもので、人の確認ではない）：

<!--ids:all.noissue-->
- V8-31 2×2 の局所補題
- V9-06・V9-08・V9-09 ロピタル・基本定理・置換積分の再検証
- V10-12 独立検証で一致した 8 定理
<!--/ids-->

Phase 10 で状態を変えた記録：

<!--ids:changed.p10-->
- V9-05（未解決 → 修正）
<!--/ids-->

## 6. 人による確認の優先順位

1. `t.an.limit-laws` の S5（商）と S6（関数の極限）
2. `c.an.infinite-limit` の定義の 4 つの場合（量化・定義域）
3. ロピタルの局所補題 3 つと、段の【微分】【極限】の分け方
4. `t.an.leibniz-integral-rule` S3 と、新しい例の 5 つの計算
5. `t.de.linear-system-eigen` S3（ピカールの一意性の当てはめ）

## 7. テストが確かめること・確かめないこと

| 種類 | 確かめること | 確かめないこと |
|---|---|---|
| 構造の検査・単体テスト（`tests/kb.test.mjs` 6f） | 参照・循環・つながり・結論の部分と shows の対応、局所補題が段から使われ連鎖律を使わないこと、9 定理の対応表、Phase 9 のデータの互換、命題・式を変えていないこと（D-1・D-5） | 段の推論が正しいこと |
| 数値の確かめ（`tests/math_verify.test.mjs`） | 逆数の差の評価が範囲の中で成り立ち外では成り立たない値があること、H2 だけを破る例の各性質 | 定理が一般に成り立つこと |
| 表示（`tests/e2e_kb.mjs`） | 新しい概念・局所補題・例・結論の部分の表示、ダーク・390px | 説明が分かりやすいこと |
| 数学的な正しさ | — | **どのテストも確かめない**。AI の判断で、人の確認はまだ |

## 8. 自動生成の部分

<!-- 自動生成ここから（node tools/kb_audit.mjs・phase10） -->
### 監査の記録（`content/knowledge/verification-findings.json` の V10-）

22 件（修正 21・未解決 0・修正しない 0・問題なし 1。うち重いもの 2）。すべて AI による監査で、人の確認はまだ。

| ID | 対象 | 箇所 | 分類 | 重さ | 状態 | 内容 |
|---|---|---|---|---|---|---|
| V10-01 | `t.an.limit-laws` | statement・S5 | 未登録の事実 | 重 | 修正 | 商の極限（$g\to\beta\ne0$ なら $f/g\to\alpha/\beta$）がどこにも登録されていなかったが、ロピタル S3 と微分の基本公式 S3 が使っていた |
| V10-02 | `c.an.function-limit` | definition・(新規) c.an.infinite-limit | 未登録の事実 | 重 | 修正 | 極限の値が $\pm\infty$ の場合・$x\to\pm\infty$ の極限・$\|g\|\to\infty$ が定義されていなかった（ロピタルの 2 定理の命題が使う） |
| V10-03 | `t.an.leibniz-integral-rule` | S3 | 説明の省略 | 軽 | 修正 | S3 の「$f$ は点 $(x,u)$ で連続なので上限は $0$ に近づく」が、$\|k\|<\eta$ を得る $h$ の条件と $(x+h,t)\in R$ を書いていなかった |
| V10-04 | `t.an.leibniz-integral-rule` | failures | 説明の省略 | 軽 | 修正 | 適用できない例が H1・H2 を同時に破るものだけで、偏導関数の連続性（H2）がなぜ要るかを単独では示していなかった |
| V10-05 | `t.an.lhopital` | S5（と t.an.lhopital-infinity の S1・S2・S4・S5） | 説明の省略 | 軽 | 修正 | 左側極限・無限遠への帰着で、極限の変数変換（$x\mapsto-x$、$x=1/t$）を示さず「同じ」とだけ書き、連鎖律と区別していなかった |
| V10-06 | `t.an.lhopital` | S1 | 本文の参照 | 軽 | 修正 | S1 でコーシーの平均値の定理を使うための $[x,y]$ での連続性を「微分可能なら連続」から得ていたが、その根拠を段に挙げていなかった |
| V10-07 | `t.de.linear-system-eigen` | statement・H4・S3 | 仮定・条件 | 軽 | 修正 | 「すべての解」の定義域が書かれておらず、S3 は $\mathbb R$ 全体で定義された解（$x(0)$ と $[-T,T]$）を暗に仮定していた |
| V10-08 | `t.la.steinitz` | S4・S5 | 説明の省略 | 軽 | 修正 | 「基底の個数は取り方によらない」で、もう一方の基底が無限個のベクトルからなる場合に触れていなかった |
| V10-09 | `t.an.limit-laws` | S6（旧 S5） | 説明の省略 | 軽 | 修正 | 関数の極限の段が「置き換えて同じ評価」の一文だけで、$\delta$ の最小・「$a$ の近くで有界」を書かず、from に S2（有界性）がなかった |
| V10-10 | `t.an.lhopital-infinity` | failures | 説明の省略 | 軽 | 修正 | 適用できない例の文の前半（「…扱う誤りはない（∞/∞ 型）が」）が意味をなさなかった |
| V10-11 | `(9 定理)` | conclusionParts・shows | 検査の不足 | 軽 | 修正 | V9-05 の残り 9 定理の結論を部分（C#）に分け、示す段（shows）を書いた |
| V10-12 | `(6 定理と 2 定理)` | 証明全体 | 説明の省略 | 軽 | 問題なし | 基底の延長・次元定理・置換の符号・行列式の基本性質・余因子展開・指数関数と、コーシーの平均値の定理・連鎖律は、独立に組み立てた証明と一致し、変更しない |
| V10-13 | `c.an.continuity` | definition | 説明の省略 | 軽 | 修正 | 「$a$ が定義域の集積点なら $\lim_{x\to a}f(x)=f(a)$ と同じ」が、両側極限の定義（$a$ を除いたまわり全体で定義）を使えない区間の端点も含んでいた |
| V10-14 | `c.an.indeterminate-form` | relations | 本文の参照 | 軽 | 修正 | 不定形の定義は $\frac\infty\infty$・$0\cdot\infty$・$\infty-\infty$ などを挙げるのに、無限大への発散の定義（`c.an.infinite-limit`）を参照していなかった |
| V10-15 | `t.an.limit-laws` | S5 | 本文の参照 | 軽 | 修正 | S5 の「右辺は $0$ に近づく」は定数倍の性質（S1）を使うが、from は S3 だけだった |
| V10-16 | `t.an.limit-laws` | statement・H2・C6・S6 | 説明の省略 | 軽 | 修正 | 関数の極限の (iv)「$a$ の近くで有界」を $x\to\pm\infty$ にもそのまま使っていた |
| V10-17 | `t.an.lhopital` | S4 | 説明の省略 | 軽 | 修正 | S4 で、$\|g(x)\|\to\infty$ から $\frac{g(y)}{g(x)}\to0$・$\frac{f(y)}{g(x)}\to0$ を出す部分（$\frac1{g(x)}\to0$）を書いていなかった |
| V10-18 | `t.la.det-basic-properties` | S5 | 説明の省略 | 軽 | 修正 | (v) の列の場合を書いていなかった（C5 は行と列を含む） |
| V10-19 | `t.de.linear-system-eigen` | S2・S3 | 本文の参照 | 軽 | 修正 | S2 の「線形結合も解」（微分の線形性と行列の積の線形性）と、S3 の「$x,y$ は $I$ で連続」（微分可能なら連続）の根拠を挙げていなかった |
| V10-20 | `t.de.linear-system-eigen` | S3 | 説明の省略 | 軽 | 修正 | 10-D（N7）で S3 に書いた端点の連続性の式が、初期時刻と同じ文字 $t_0$ を端点に使っていた |
| V10-21 | `t.de.linear-system-eigen` | S2 | 本文の参照 | 軽 | 修正 | S2 は指数関数の微分 $(e^{\lambda_it})'=\lambda_ie^{\lambda_it}$ を使うが、本文にその根拠を書いていなかった（uses には 10-D で `t.an.exp-properties` を足していた） |
| V10-22 | `c.an.continuity` | definition | 説明の省略 | 軽 | 修正 | 孤立点では連続であることは書いたが、孤立点では極限を考えない（極限は集積点を前提とする）ことを書いていなかった |

Phase 10 で状態を変えた記録：V9-05（未解決 → 修正）。
記録全体：67 件（修正 60・未解決 0・修正しない 2・問題なし 5。うち重いもの 14）。

### Phase 9 との比較

| 項目 | Phase 9 | Phase 10 |
|---|---|---|
| 概念・定理 | 41・57 | 42・57 |
| 問題との関係 | 113 | 113 |
| 局所補題 | 15 | 18 |
| 結論の部分（C#）を分けた定理 | 7 | 16 |
| そのうち、すべての部分を示す段（shows）がある定理 | 7 | 16 |
| 命題が複数の部分からなりそうなのに分けていない定理の候補（V9-05） | 9 | 0 |
| 検査の警告（すべて） | 0 | 0 |

### 結論の部分を分けていない、命題が複数の部分からなりそうな定理（今：0）

- なし

### 学習経路の段階ごとの項目数（全項目の経路）

| 段階 | Phase 9（平均・最大） | Phase 10（平均・最大） |
|---|---|---|
| 概念の理解 | 1.6・4 | 1.6・4 |
| 定義の習得 | 6.7・24 | 7.3・26 |
| 定理の理解 | 1.2・5 | 1.2・5 |
| 証明の理解 | 3.7・15 | 3.8・17 |
| 例題 | 0.6・3 | 0.6・3 |
| 演習問題 | 0.9・5 | 0.9・5 |
| 発展内容 | 3.6・24 | 3.6・26 |
<!-- 自動生成ここまで（phase10） -->
