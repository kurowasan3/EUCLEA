# Phase 10-D：Phase 10-C の監査の指摘 N1〜N7 の修正

**この文書は AI（Claude）による修正の記録です。人による数学的確認はまだです。** 構造の検査・数値の確かめの合格は、推論の正しさを保証しません。

文中の件数は `<!--n:キー-->値<!--/n-->` の目印で囲み、`node tools/kb_audit.mjs` が監査の記録から書き込みます。

## 1. 対象

- 起点：Phase 10-B の `3ef9154`（ブランチ `euclea-proof-fixes-phase10`）。作業：ブランチ `euclea-proof-fixes-phase10d`。main（`8cbb8d1`）は変更していない
- 根拠：Phase 10-C の監査報告（[phase10c-audit.md](phase10c-audit.md)、保存して以後書き換えない）の N1〜N7
- 比較用に `3ef9154` のデータを `tests/fixtures/kb-v2-phase10/` に保存した
- 変えていないもの：問題データ・問題 ID・学習記録・権利情報、D-2 の例、D-4 の極限の定義の本文、D-5 の局所補題（テストで `3ef9154` と比べる）
- 知識体系：概念 <!--n:kb.concepts-->42<!--/n-->・定理 <!--n:kb.theorems-->57<!--/n-->（増減なし）。監査の記録は全体で <!--n:all.total-->67<!--/n--> 件（未解決 <!--n:all.open-->0<!--/n-->）

## 2. 各指摘の対応

| 指摘 | 記録 | 対象 | 修正前 | 修正後 |
|---|---|---|---|---|
| N1 | V10-13 | `c.an.continuity` | 「$a$ が定義域の集積点なら $\lim_{x\to a}f(x)=f(a)$ と同じ」（両側極限の定義が使えない端点も含む言い方） | 定義の文（ε-δ）は変えず、(a) 両側のまわりで定義 → 両側極限、(b) 端点のような点 → 片側極限、(c) 一般の集積点 → 定義域の点だけで近づく極限（(a)・(b) はその特別な場合）、孤立点では必ず連続 |
| N2 | V10-14 | `c.an.indeterminate-form` | 関係は `defines` → `c.an.function-limit` だけ | `defines` → `c.an.infinite-limit` を足した。`defines` は数学的依存と学ぶ順の両方のグラフに入る（`learning_prerequisite` は学ぶ順だけ）。循環なし |
| N3 | V10-15 | `t.an.limit-laws` S5 | 「右辺は $0$ に近づく」、from は S3 | 右辺は $|b_n-\beta|\to0$ の定数倍なので S1（定数倍）で $0$ に近づき、左辺はそれ以下なので ε で挟む、と書いた。**S1 は実際に使っている**ので from に足した。同じ定理は uses に入れない |
| N4 | V10-17 | `t.an.lhopital` S4 | 「$x\to a+0$ で $\frac{g(y)}{g(x)}\to0$、$\frac{f(y)}{g(x)}\to0$ なので」 | $y$ を固定したまま、$|g(x)|\to\infty$ の定義（任意の $K$ に $\eta$）から $\left|\frac1{g(x)}\right|<\frac1K$、$\left|\frac{g(y)}{g(x)}\right|<\frac{|g(y)|}K$、$\left|\frac{f(y)}{g(x)}\right|<\frac{|f(y)|}K$。4ε の評価の 3 つの不等式を同時にみたす $K=\max(1,|g(y)|,\frac{|L||g(y)|}\varepsilon,\frac{|f(y)|}\varepsilon)$ と範囲 $a<x<\min(y,a+\eta)$。$L=+\infty$ の補足は $K=\max(1,2|g(y)|,|f(y)|)$。分解の式・4ε・段の順序は変えない |
| N5 | V10-16 | `t.an.limit-laws` 命題・H2・結論・C6・S6 | 関数の極限の (iv)「$a$ の近くで有界」を $x\to\pm\infty$ にも使っていた | 「近づく先の近く」：$x\to a$ は $a$ の十分小さい近傍、片側は片側の近傍、$x\to+\infty$ は $x$ が十分大きい範囲、$x\to-\infty$ は $x$ が十分小さい範囲。証明（S6）の範囲 $\pm x>K$ と一致 |
| N6 | V10-18 | `t.la.det-basic-properties` S5 | 行の場合だけ | 列の操作を転置で行の操作に直し、行の場合を ${}^tA$ に使ってから (i) で戻す（$\det B=\det{}^tB=\det{}^tA=\det A$）。from に S2 |
| N7 | V10-19 | `t.de.linear-system-eigen` S2・S3 | 「1次結合も解」、「$x,y$ は $I$ で連続なので」に根拠の記録なし | S2：微分の線形性（`t.an.derivative-rules` の和・定数倍、成分ごと）と行列の積の線形性（`c.la.matrix`）を分けた。S3：`t.an.differentiable-continuous`。**この定理の仮定は「$a$ を含む開区間で微分可能」なので、$J$ の端点（片側の微分）にはそのままは使えない**。同じ議論（$h\cdot$差分商 $\to0$）で片側の連続になる、と書いた。ピカールの一意性の当てはめは変えない |

## 3. 追加・変更した参照関係

- 概念の関係：`c.an.indeterminate-form` → `c.an.infinite-limit`（defines）
- 段の from：`t.an.limit-laws` S5 に S1、`t.la.det-basic-properties` S5 に S2
- 段の uses：`t.de.linear-system-eigen` S2 に `t.an.derivative-rules`・`t.an.exp-properties`・`c.la.matrix`、S3 に `t.an.differentiable-continuous`
- 循環・存在しない参照・段の順序の誤りはない（`node tools/kb_audit.mjs --check`）

## 4. 数学的な主張への影響

- 命題・仮定・結論の部分が変わった定理はない。`t.an.limit-laws` だけは N5 で文言を替えたが、主張の範囲は同じ（テストで、ほかの定理の命題・仮定・結論の部分が `3ef9154` と同じことを確かめる）
- 新しい数学的な誤りは見つからなかった

## 5. 未解決

なし（監査の記録全体で未解決 <!--n:all.open-->0<!--/n--> 件）。Phase 10-D の 7 件はすべて新しい記録で、既存の記録の状態は変えていない。

## 5a. 追加修正（Phase 10-D の後の確認による 3 点）

| 記録 | 対象 | 修正前 | 修正後 |
|---|---|---|---|
| V10-20 | `t.de.linear-system-eigen` S3 | 端点の連続性を $x(t_0+h)-x(t_0)=h\cdot\frac{x(t_0+h)-x(t_0)}h\to0$ と書いた（$t_0$ は S3 の冒頭で初期時刻を表す文字） | $J$ に属する端点を $s$ とし、$h$ を $s+h\in J$ の向きに限る。差分商は $h\to0$ で有限の $x'(s)$ に近づき（H4）、極限をもつので $0$ の近くで有界（極限の基本性質 (iv)、片側）。$x(s+h)-x(s)=h\cdot$（差分商）$\to0\cdot x'(s)=0$（積の極限、各成分） |
| V10-21 | 同 S2 | 「微分の線形性（和と定数倍）から $y'=\sum c_i\lambda_ie^{\lambda_it}v_i$」 | 微分の線形性と、指数関数の微分 $(e^{\lambda_it})'=\lambda_ie^{\lambda_it}$（`t.an.exp-properties` の (iv)、C4）から、と書いた |
| V10-22 | `c.an.continuity` | 「孤立点なら $f$ は $a$ で必ず連続」 | 連続性の条件が $x=a$ だけで成り立つこと、極限は集積点を前提とするので孤立点では考えず、「極限が $f(a)$」の言い換えは使えないことを足した |

**N7 の端点で使った仮定**：`t.de.linear-system-eigen` の H4「$x$ は 1 点でない区間 $J$ で定義された解：$J$ の各点で微分可能（**端点では片側**）で $x'(t)=Ax(t)$」。$J$ に属する端点では、片側の差分商が有限の極限 $x'(s)$ をもつことがこの仮定そのもので、内点だけの微分可能性を仮定しているのではない。よって端点での片側の連続性は既存の仮定から導け、仮定は足していない。`t.an.differentiable-continuous`（仮定は「$a$ を含む開区間で微分可能」）は $J$ の内点と、$\mathbb R$ 上で定義された $y$ にだけ使う。

テストが通ることは、この端点の議論が数学的に正しいことを保証しない（テストは本文に $s$・H4・積の極限が書かれていることを確かめるだけ）。

## 6. 人による確認の優先順位

1. `c.an.continuity` の (a)〜(c) と孤立点の文
2. `t.an.lhopital` S4 の $K$ の選び方（3 つの不等式が同時に成り立つこと）
3. `t.de.linear-system-eigen` S3 の端点での連続性の扱い（V10-20 の書き方で、H4 から導けているか）
