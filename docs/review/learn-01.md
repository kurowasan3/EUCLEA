# 人による確認のシート：講義「固有値と対角化」（l.la.eigen-diagonalization）

- 作った日：2027-01-02。手引きは [docs/REVIEW_GUIDE.md](../REVIEW_GUIDE.md) §8。記入は同じ名前の .csv に、記録は `node tools/learn_review.mjs record ….csv --write`。
- 項目は 11 件。講義を確認済みにするには、上の項目（差し込む定義・定理・比較、練習）がすべて OK である必要がある。項目ごとに独立に判定する。
- **自分で確かめたことだけを OK にする**。自動の検算・AI の説明を根拠に OK にしない。判断できないときは未確認。要修正にはメモ（具体的な問題点と直し方）が必須。
- このシートには AI による事前分析・注意点を載せていない。アプリの画面でも同じ内容を見られる（各項目のリンク）。
- 数式は GitHub の Markdown で表示される形にしている。崩れる式はアプリの画面で見る。

---

## 1. 概念：固有多項式

ID `c.la.char-poly`　照合値 `60e3efda5458e214`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=c.la.char-poly)

**定義**：$n$ 次正方行列 $A$ の**固有多項式**は $\varphi_A(\lambda)=\det(\lambda E-A)$（$\lambda$ の $n$ 次の多項式）。

**直観**：固有値を「多項式の根」として求めるための道具。

**説明**：$\det(A-\lambda E)=(-1)^n\varphi_A(\lambda)$ なので、どちらの形で書いても根は同じ。$\varphi_A(\lambda)=\lambda^2-(\operatorname{tr}A)\lambda+\det A\ (n=2)$。相似な行列の固有多項式は等しい。

**例**
- $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ では $\varphi_A(\lambda)=\lambda^2-7\lambda+10=(\lambda-2)(\lambda-5)$。

自動の検算（1 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：det(λE−A) = (λ−2)(λ−5)（λ を x と書いた）

**確かめること**
- [ ] 定義が正確か（量化・体・次元などの条件が足りているか）
- [ ] 例・例でないものが本当にそうか（自分で計算して確かめる）
- [ ] 直観・説明が定義と食い違わないか

---

## 2. 概念：対角化

ID `c.la.diagonalization`　照合値 `f9df51644d65bb5e`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=c.la.diagonalization)

**定義**：$n$ 次正方行列 $A$ が（体 $K$ の上で）**対角化可能**とは、$K$ の成分の正則行列 $P$ があって $P^{-1}AP$ が対角行列になること。

**直観**：基底をうまく取り替えると、$A$ が「各軸の方向に伸び縮みするだけ」の写像に見える。

**説明**：$A$ が対角化可能 $\iff$ $A$ の固有ベクトルからなる $K^n$ の基底がある。このとき $P$ の列は固有ベクトル、対角成分は対応する固有値。$A^n=PD^nP^{-1}$ の計算に使う。

**例**
- `x.la.diagonalization.a` $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ は $P=\begin{pmatrix}1&1\\1&-2\end{pmatrix}$ で $P^{-1}AP=\operatorname{diag}(5,2)$。

**例でないもの**
- $\begin{pmatrix}2&1\\0&2\end{pmatrix}$ は対角化できない（固有値 $2$ の固有空間が1次元）。

自動の検算（2 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：AP = PD／[[2,1],[0,2]] は対角化できない

**確かめること**
- [ ] 定義が正確か（量化・体・次元などの条件が足りているか）
- [ ] 例・例でないものが本当にそうか（自分で計算して確かめる）
- [ ] 直観・説明が定義と食い違わないか

---

## 3. 概念：固有値・固有ベクトル

ID `c.la.eigenvalue`　照合値 `f6e099d265516a48`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=c.la.eigenvalue)

**定義**：$n$ 次正方行列 $A$（成分は体 $K$）について、$Av=\lambda v$ をみたす $\lambda\in K$ と零でないベクトル $v\in K^n$ があるとき、$\lambda$ を**固有値**、$v$ を $\lambda$ に属する**固有ベクトル**という。

**直観**：$A$ で写しても向きが変わらず（同じ直線の上にとどまり）、$\lambda$ 倍されるだけのベクトル。

**説明**：固有値は固有方程式 $\det(\lambda E-A)=0$ の $K$ の中の解。どの体で考えるか（$\mathbb R$ か $\mathbb C$）で、固有値があるかどうかが変わる。

**例**
- $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ の固有値は $2,5$。
- $(1,1)$ は固有値 $5$ に属する固有ベクトル。

**例でないもの**
- 回転 $\begin{pmatrix}0&-1\\1&0\end{pmatrix}$ は実数の固有値をもたない（固有方程式 $\lambda^2+1=0$）。複素数の範囲では $\pm i$。

自動の検算（2 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：固有値 2, 5／(1,1) は λ=5 の固有ベクトル

**確かめること**
- [ ] 定義が正確か（量化・体・次元などの条件が足りているか）
- [ ] 例・例でないものが本当にそうか（自分で計算して確かめる）
- [ ] 直観・説明が定義と食い違わないか

---

## 4. 定理：固有値がすべて異なる行列は対角化可能

ID `t.la.distinct-diagonalizable`　照合値 `de2406bed3b41f34`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=t.la.distinct-diagonalizable)

**命題**：体 $K$ の成分の $n$ 次正方行列 $A$ の固有多項式が、$K$ の中に相異なる $n$ 個の根をもつならば、$A$ は $K$ の上で対角化可能である。

**仮定**
- H1：$A$ は体 $K$ の成分の $n$ 次正方行列
- H2：固有多項式 $\varphi_A$ は $K$ の中に相異なる $n$ 個の根をもつ

**結論**：$A$ は $K$ の上で対角化可能：各固有値の固有ベクトルを並べた $P$ で $P^{-1}AP$ が対角行列。

**直観**：固有値が $n$ 個ばらばらなら、伸び縮みする方向が $n$ 本そろい、それを軸にとれば $A$ は各軸を伸ばすだけの写像になる。

**証明の方針**：$n$ 個の相異なる固有値の固有ベクトルは一次独立なので、$K^n$ の基底になる。

**証明**（段・前の段・根拠・使う仮定）
- **S1**：H2 と固有値と固有方程式の定理より、$A$ は $K$ の中に相異なる $n$ 個の固有値 $\lambda_1,\dots,\lambda_n$ をもつ。各々の固有ベクトル $v_i\in K^n$ をとる。<br>　根拠：固有値と固有方程式（`t.la.eigen-char-eq`）<br>　仮定：H1・H2
- **S2**（S1 から）：異なる固有値の固有ベクトルなので、$v_1,\dots,v_n$ は一次独立。<br>　根拠：異なる固有値の固有ベクトルは一次独立（`t.la.distinct-eigen-independent`）
- **S3**（S2 から）：$P=(v_1\cdots v_n)$ は列が一次独立なので正則で、$AP=P\operatorname{diag}(\lambda_1,\dots,\lambda_n)$。<br>　根拠：対角化（`c.la.diagonalization`）、正方行列の単射・全射・正則（`t.la.injective-iff-invertible`）
- **S4**（S3 から）：$P^{-1}AP$ は対角行列で、$A$ は $K$ の上で対角化可能。

**例**
- $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ は固有値 $2,5$（相異なる）なので対角化可能。

**仮定が破れる例・誤解しやすい点**
- `x.la.distinct-diagonalizable.jordan` ［破れる仮定：H2］$\begin{pmatrix}2&1\\0&2\end{pmatrix}$ は固有値が重なり（$2$ が2重）、対角化できない。
- `x.la.distinct-diagonalizable.rotation` ［破れる仮定：H2］$K=\mathbb R$ で回転 $\begin{pmatrix}0&-1\\1&0\end{pmatrix}$：根 $\pm i$ が $\mathbb R$ の中にないので、実数の範囲では対角化できない（複素数の範囲ではできる）。
- `x.la.distinct-diagonalizable.identity` ［誤解しやすい点］逆は成り立たない：単位行列 $E$ は固有値が重なっている（$1$ が2重）が、すでに対角行列（対角化可能）。

自動の検算（4 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：実数の範囲で対角化できる／[[2,1],[0,2]] は対角化できない／回転は実数の範囲で対角化できない／E は対角化可能

**確かめること**
- [ ] 命題の仮定が足りているか・余分でないか
- [ ] 証明の各段が、書いてある前の段・根拠・仮定から本当に言えるか
- [ ] 仮定が破れる例が本当にその仮定を破り、結論も成り立たないか（誤解しやすい点は、結論が成り立つ例か）

---

## 5. 定理：異なる固有値の固有ベクトルは一次独立

ID `t.la.distinct-eigen-independent`　照合値 `90275d7d8857220f`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=t.la.distinct-eigen-independent)

**命題**：$n$ 次正方行列 $A$ の相異なる固有値 $\lambda_1,\dots,\lambda_k$ に属する固有ベクトル $v_1,\dots,v_k$ は一次独立である。

**仮定**
- H1：$A$ は体 $K$ の成分の $n$ 次正方行列
- H2：$\lambda_1,\dots,\lambda_k\in K$ は $A$ の固有値で、互いに異なる
- H3：$v_i$ は $\lambda_i$ に属する固有ベクトル（$v_i\ne0,\ Av_i=\lambda_iv_i$）

**結論**：$v_1,\dots,v_k$ は一次独立。

**直観**：違う倍率で伸び縮みする方向どうしは、互いの組み合わせでは作れない。

**証明の方針**：$k$ についての帰納法。$\sum c_iv_i=0$ に $A$ を掛けたものと $\lambda_k$ 倍したものの差をとり、$v_k$ を消去する。

**証明**（段・前の段・根拠・使う仮定）
- **S1**：$k$ についての帰納法。$k=1$ は $v_1\ne0$（H3）から一次独立。$k-1$ 個で成り立つとして、$\sum_{i=1}^kc_iv_i=0$ とする。<br>　根拠：一次独立（線形独立）（`c.la.linear-independence`）<br>　仮定：H3
- **S2**（S1 から）：両辺に $A$ を掛けると $\sum c_i\lambda_iv_i=0$（H1・H3）、$\lambda_k$ 倍すると $\sum c_i\lambda_kv_i=0$。差をとって $\sum_{i<k}c_i(\lambda_i-\lambda_k)v_i=0$。<br>　根拠：固有値・固有ベクトル（`c.la.eigenvalue`）<br>　仮定：H1・H3
- **S3**（S1・S2 から）：帰納法の仮定から $c_i(\lambda_i-\lambda_k)=0\ (i<k)$。H2（$\lambda_i\ne\lambda_k$）より $c_i=0$。<br>　根拠：一次独立（線形独立）（`c.la.linear-independence`）<br>　仮定：H2
- **S4**（S3 から）：すると $c_kv_k=0$ で $v_k\ne0$ より $c_k=0$。よって $v_1,\dots,v_k$ は一次独立。<br>　仮定：H3

**例**
- $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ の固有値 $5,2$ の固有ベクトル $(1,1),(1,-2)$ は一次独立（行列式 $-3\ne0$）。

**仮定が破れる例・誤解しやすい点**
- ［破れる仮定：H2］同じ固有値に属する固有ベクトルどうしは一次従属になりうる：$(1,1)$ と $(2,2)$ はどちらも固有値 $5$ に属する。

自動の検算（2 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：det[[1,1],[1,−2]] = −3／(2,2) も λ=5 の固有ベクトル

**確かめること**
- [ ] 命題の仮定が足りているか・余分でないか
- [ ] 証明の各段が、書いてある前の段・根拠・仮定から本当に言えるか
- [ ] 仮定が破れる例が本当にその仮定を破り、結論も成り立たないか（誤解しやすい点は、結論が成り立つ例か）

---

## 6. 定理：固有値と固有方程式

ID `t.la.eigen-char-eq`　照合値 `2bf6978d4ebfa92b`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=t.la.eigen-char-eq)

**命題**：体 $K$ の成分の $n$ 次正方行列 $A$ と $\lambda\in K$ について、$\lambda$ が $A$ の固有値 $\iff\det(\lambda E-A)=0$。

**仮定**
- H1：$A$ は体 $K$ の成分の $n$ 次正方行列
- H2：$\lambda$ は $K$ の元（固有値は $K$ の中で考える）

**結論**：$\lambda$ が $A$ の固有値 $\iff\varphi_A(\lambda)=\det(\lambda E-A)=0$。

**直観**：$\lambda$ が固有値であることは「$\lambda E-A$ がある方向のベクトルを $0$ につぶす」ことで、それは行列式が $0$ になることと同じ。

**証明の方針**：$\lambda$ が固有値 $\iff(\lambda E-A)v=0$ が零でない解をもつ $\iff\lambda E-A$ が正則でない $\iff\det(\lambda E-A)=0$。

**証明**（段・前の段・根拠・使う仮定）
- **S1**：$Av=\lambda v\ (v\ne0)\iff(\lambda E-A)v=0\ (v\ne0)$。<br>　根拠：固有値・固有ベクトル（`c.la.eigenvalue`）<br>　仮定：H1・H2
- **S2**（S1 から）：$(\lambda E-A)v=0$ が零でない解をもつ $\iff$ $\lambda E-A$ が正則でない。<br>　根拠：正方行列の単射・全射・正則（`t.la.injective-iff-invertible`）<br>　仮定：H1
- **S3**（S2 から）：$\lambda E-A$ が正則でない $\iff\det(\lambda E-A)=0$。<br>　根拠：正則行列と行列式（`t.la.det-invertible`）、固有多項式（`c.la.char-poly`）
- **S4**（S1・S3 から）：S1〜S3 をつなげて、$\lambda$ が固有値 $\iff\varphi_A(\lambda)=0$。

**例**
- $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$：$\det(\lambda E-A)=(\lambda-2)(\lambda-5)$ で、固有値は $2,5$。

**仮定が破れる例・誤解しやすい点**
- `x.la.eigen-char-eq.rotation` ［破れる仮定：H2］$K=\mathbb R$ で回転 $\begin{pmatrix}0&-1\\1&0\end{pmatrix}$：固有方程式 $\lambda^2+1=0$ の根 $\pm i$ は $\mathbb R$ の元でないので、実数の固有値はない（$\lambda\in K$ という条件が大事）。

自動の検算（1 件。正しさの証明ではなく、計算の食い違いを見つけるためのもの）：固有値 2, 5

**確かめること**
- [ ] 命題の仮定が足りているか・余分でないか
- [ ] 証明の各段が、書いてある前の段・根拠・仮定から本当に言えるか
- [ ] 仮定が破れる例が本当にその仮定を破り、結論も成り立たないか（誤解しやすい点は、結論が成り立つ例か）

---

## 7. 比較：固有値が相異なる場合・重なる場合の対角化

ID `m.la.diagonalizable-cases`　照合値 `2b27db7f467c9c7d`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#card=m.la.diagonalizable-cases)

**要点**：「固有値が相異なる」は対角化可能であるための十分条件で、必要条件ではない。固有値が重なっても対角化できる行列（単位行列）と、できない行列（ジョルダン細胞）がある。

| 観点 | `x.la.diagonalization.a` | `x.la.distinct-diagonalizable.identity` | `x.la.distinct-diagonalizable.jordan` |

|---|---|---|---|

| 行列 | $\begin{pmatrix}4&1\\2&3\end{pmatrix}$ | $E=\begin{pmatrix}1&0\\0&1\end{pmatrix}$ | $\begin{pmatrix}2&1\\0&2\end{pmatrix}$ |
| 固有値 | $2,\ 5$（相異なる） | $1$（2重） | $2$（2重） |
| 固有空間の次元の和 | $1+1=2$ | $2$ | $1$ |
| 定理「固有値がすべて異なる行列は対角化可能」の仮定 H2 | みたす | みたさない | みたさない |
| 実数の範囲で対角化できるか | できる | できる（すでに対角行列） | できない |

比べている例の本文：

- `x.la.diagonalization.a`：$A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ は $P=\begin{pmatrix}1&1\\1&-2\end{pmatrix}$ で $P^{-1}AP=\operatorname{diag}(5,2)$。
- `x.la.distinct-diagonalizable.identity`：逆は成り立たない：単位行列 $E$ は固有値が重なっている（$1$ が2重）が、すでに対角行列（対角化可能）。
- `x.la.distinct-diagonalizable.jordan`：$\begin{pmatrix}2&1\\0&2\end{pmatrix}$ は固有値が重なり（$2$ が2重）、対角化できない。

**確かめること**
- [ ] 表の各欄が正しいか（自分で計算して確かめる）
- [ ] 要点の文が表と合っているか

---

## 8. 証明の練習：固有値と固有方程式：各段の根拠

ID `pf.la.eigen-char-eq.justify`　照合値 `a9943bedadfcbd5f`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#proof=pf.la.eigen-char-eq.justify)

**定理**：固有値と固有方程式（`t.la.eigen-char-eq`）　**形式**：根拠の選択

**問い**：「$\lambda$ が固有値 $\iff\det(\lambda E-A)=0$」の証明で、問われている段がどの定理を使っているかを選ぶ。

**選択肢**：正方行列の単射・全射・正則（`t.la.injective-iff-invertible`）、正則行列と行列式（`t.la.det-invertible`）、行列式の乗法性（`t.la.det-multiplicative`）、次元定理（`t.la.rank-nullity`）

- **S2**：$(\lambda E-A)v=0$ が零でない解をもつ $\iff$ $\lambda E-A$ が正則でない。<br>　正解（この段の根拠にある定理）：正方行列の単射・全射・正則（`t.la.injective-iff-invertible`）
- **S3**：$\lambda E-A$ が正則でない $\iff\det(\lambda E-A)=0$。<br>　正解（この段の根拠にある定理）：正則行列と行列式（`t.la.det-invertible`）

**ヒント**
- 「零でない解をもつ」は、行列が表す線形写像が単射でないこと。
- 正則かどうかを数で判定するのが行列式。

**確かめること**
- [ ] 問いの文が定理の証明と合っているか
- [ ] 正解として採点されるものが本当に正しく、正解でないものが本当に誤りか
- [ ] ヒントが誤りに導かないか

---

## 9. 証明の練習：異なる固有値の固有ベクトルの一次独立性：証明を組み立てる

ID `pf.la.distinct-eigen-independent.order`　照合値 `4ae98e3003c9a39a`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#proof=pf.la.distinct-eigen-independent.order)

**定理**：異なる固有値の固有ベクトルは一次独立（`t.la.distinct-eigen-independent`）　**形式**：並べ替え

**問い**：帰納法による証明の 4 つの段を、正しい順に並べる。

**並べる段**（画面には下の文だけを出す）
- S1：$k$ についての帰納法。$k=1$ は $v_1\ne0$（H3）から一次独立。$k-1$ 個で成り立つとして、$\sum_{i=1}^kc_iv_i=0$ とする。
- S2：両辺に $A$ を掛けると $\sum c_i\lambda_iv_i=0$（H1・H3）、$\lambda_k$ 倍すると $\sum c_i\lambda_kv_i=0$。差をとって $\sum_{i<k}c_i(\lambda_i-\lambda_k)v_i=0$。
- S3：帰納法の仮定から $c_i(\lambda_i-\lambda_k)=0\ (i<k)$。H2（$\lambda_i\ne\lambda_k$）より $c_i=0$。
- S4：すると $c_kv_k=0$ で $v_k\ne0$ より $c_k=0$。よって $v_1,\dots,v_k$ は一次独立。

**採点**：次の依存（前の段の結果を使う）に反しない並びをすべて正解にする：S1 → S2、S1・S2 → S3、S3 → S4

**ヒント**
- 帰納法の仮定（$k-1$ 個では一次独立）を使えるのは、$v_k$ を消した式を作ったあと。
- $c_k=0$ は、ほかの係数がすべて 0 と分かってから言える。

**確かめること**
- [ ] 問いの文が定理の証明と合っているか
- [ ] 正解として採点されるものが本当に正しく、正解でないものが本当に誤りか
- [ ] ヒントが誤りに導かないか

---

## 10. 証明の練習：対角化の十分条件：仮定 H2 は外せるか

ID `pf.la.distinct-diagonalizable.hypothesis`　照合値 `ccad2e082f181486`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#proof=pf.la.distinct-diagonalizable.hypothesis)

**定理**：固有値がすべて異なる行列は対角化可能（`t.la.distinct-diagonalizable`）　**形式**：仮定の必要性

**問い**：「固有値がすべて異なる行列は対角化可能」の仮定 H2 の役割を、例で確かめる。

**外す仮定**：H2：固有多項式 $\varphi_A$ は $K$ の中に相異なる $n$ 個の根をもつ

**選択肢と採点**（「仮定が成り立たず、結論も成り立たない例」を正解にする）
- 正解：`x.la.distinct-diagonalizable.jordan` $\begin{pmatrix}2&1\\0&2\end{pmatrix}$ は固有値が重なり（$2$ が2重）、対角化できない。
- 正解でない：`x.la.distinct-diagonalizable.identity` 逆は成り立たない：単位行列 $E$ は固有値が重なっている（$1$ が2重）が、すでに対角行列（対角化可能）。
- 正解：`x.la.distinct-diagonalizable.rotation` $K=\mathbb R$ で回転 $\begin{pmatrix}0&-1\\1&0\end{pmatrix}$：根 $\pm i$ が $\mathbb R$ の中にないので、実数の範囲では対角化できない（複素数の範囲ではできる）。

**ヒント**
- 「仮定が成り立たない」と「結論が成り立たない」は別のこと。両方が起きる例を選ぶ。

**確かめること**
- [ ] 問いの文が定理の証明と合っているか
- [ ] 正解として採点されるものが本当に正しく、正解でないものが本当に誤りか
- [ ] ヒントが誤りに導かないか

---

## 11. 講義：固有値と対角化

ID `l.la.eigen-diagonalization`　照合値 `0147af7b2c2cb2bd`　今の状態：人による確認前　[アプリで開く](https://kurowasan3.github.io/EUCLEA/#lecture=l.la.eigen-diagonalization)

**概要**：行列で写しても同じ直線の上にとどまり、定数倍されるだけのベクトル（固有ベクトル）とその倍率（固有値）を定義し、固有方程式で固有値を求める。固有値がすべて異なれば対角化できることを示し、それが十分条件であって必要条件ではないことを例で確かめる。

**学習目標**
- 固有値・固有ベクトルの定義を正確に述べ、$v\ne0$ を要求する理由を説明できる
- 固有方程式 $\det(\lambda E-A)=0$ から固有値を求め、それが固有値のすべてである理由を説明できる
- 固有ベクトルを並べた行列で対角化し、その計算を確かめられる
- 「固有値がすべて異なる」が対角化可能の十分条件であって必要条件ではないことを、例で説明できる

**前提**（リンクだけ。本文には出さない）：`c.la.matrix`、`c.la.determinant`、`c.la.linear-independence`、`t.la.det-invertible`

**本文**（上から順に。`ref` は上の項目をそのまま差し込む場所）

#### 1. 写しても同じ直線の上にとどまるベクトル

`p1` $2$ 次正方行列 $A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ を、平面のベクトル $v$ を $Av$ に写す変換と見る。ほとんどのベクトルは写すと向きが変わるが、$(1,1)$ は $A\begin{pmatrix}1\\1\end{pmatrix}=\begin{pmatrix}5\\5\end{pmatrix}=5\begin{pmatrix}1\\1\end{pmatrix}$ と、向きを変えずに $5$ 倍される。

`w1` ［教材・道具：widget・matrix-map］行列 A による平面の写り方の図。成分を変えると、行列式・固有値・固有ベクトルの方向の線が更新される教材

`a1` ［直観］図の中で、固有ベクトルの方向の直線は $A$ で写しても同じ直線に重なる。これは理解のための図であって、数学的な意味は次の定義が決める。図を見て「固有ベクトルがある・ない」と判断したことは、証明ではない。

`r1` ［差し込み：固有値・固有ベクトル `c.la.eigenvalue` の definition］

`p2` 定義で $v\ne0$ を要求するのは、$v=0$ ならどんな $\lambda$ についても $A0=\lambda0$ が成り立ち、$\lambda$ について何も言えないからである。一方、固有値 $\lambda$ そのものは $0$ でもよい。

#### 2. 固有値の求め方：固有方程式

`r2` ［差し込み：固有多項式 `c.la.char-poly` の definition］

`r3` ［差し込み：固有値と固有方程式 `t.la.eigen-char-eq` の statement］

`r4` ［差し込み：固有値と固有方程式 `t.la.eigen-char-eq` の proof］

`d1` ［導出］例：$A=\begin{pmatrix}4&1\\2&3\end{pmatrix}$ の固有値

1. $\varphi_A(\lambda)=\det\begin{pmatrix}\lambda-4&-1\\-2&\lambda-3\end{pmatrix}=(\lambda-4)(\lambda-3)-2$
2. $=\lambda^2-7\lambda+10=(\lambda-2)(\lambda-5)$

`p1b` 固有方程式 $\varphi_A(\lambda)=0$ の解は ［検算 eig：A の固有値は 2 と 5］。固有値と固有方程式の定理（固有値と固有方程式（`t.la.eigen-char-eq`））から、これが $A$ の固有値のすべてである。

`p3` 固有ベクトルは、各固有値 $\lambda$ について連立方程式 $(\lambda E-A)v=0$ の零でない解として求まる。$\lambda=5$ では $(1,1)$、$\lambda=2$ では $(1,-2)$ が固有ベクトルである（どちらも零でない定数倍をしてよい）。

`p4` 同じ定理から、$0$ が $A$ の固有値であることは $\det(0E-A)=\det(-A)=0$ と同値である。$n$ 次正方行列では、行列式の多重線形性（行列式の基本性質（転置・多重線形性・交代性・正規化）（`t.la.det-basic-properties`））から $\det(-A)=(-1)^n\det A$ なので、これは $\det A=0$、つまり（正則行列と行列式（`t.la.det-invertible`） により）$A$ が正則でないことと同値になる。

`c1` ［warning］固有値は体 K の中で考える：定理の仮定 H2 のとおり、固有値は成分の体 $K$ の中で考える。実数の範囲では、回転行列 $\begin{pmatrix}0&-1\\1&0\end{pmatrix}$ の固有方程式 $\lambda^2+1=0$ は実数解をもたないので、実数の固有値はない。

`r5` ［差し込み：固有値と固有方程式の例 `x.la.eigen-char-eq.rotation` の card］

`q1` ［理解度チェック・選択］実数の範囲で考えるとき、回転行列 $R=\begin{pmatrix}0&-1\\1&0\end{pmatrix}$ の固有値について正しいものはどれか。

- **正解**：実数の固有値はない
- 　：固有値は $1$ と $-1$
- 　：固有値は $0$ だけ
- 説明：固有方程式は $\lambda^2+1=0$。実数解がないので、実数の固有値はない（複素数の範囲では $\pm i$）。

`q2` ［理解度チェック・入力］$B=\begin{pmatrix}3&1\\0&2\end{pmatrix}$ の固有値をすべて求めよ。

- 正解：{3, 2}
- 説明：$B$ は上三角行列なので $\varphi_B(\lambda)=(\lambda-3)(\lambda-2)$、固有値は ［検算 eigB：B の固有値は 3 と 2］。

`w2` ［教材・道具：wb-lin］行列 A の固有値・固有ベクトル・対角化を、数学ワークベンチで有理数の厳密な計算で確かめる

#### 3. 対角化

`r6` ［差し込み：対角化 `c.la.diagonalization` の definition］

`r7` ［差し込み：異なる固有値の固有ベクトルは一次独立 `t.la.distinct-eigen-independent` の statement］

`r8` ［差し込み：固有値がすべて異なる行列は対角化可能 `t.la.distinct-diagonalizable` の statement］

`p3b` 固有ベクトルを列に並べて $P=\begin{pmatrix}1&1\\1&-2\end{pmatrix}$ とおく。

`d2` ［導出］例：$A$ の対角化

1. $AP=\begin{pmatrix}5&2\\5&-4\end{pmatrix}=P\begin{pmatrix}5&0\\0&2\end{pmatrix}$
2. $\det P=-3\ne0,\qquad P^{-1}AP=\begin{pmatrix}5&0\\0&2\end{pmatrix}$

#### 4. 十分条件であって、必要条件ではない

`p5` 固有値がすべて異なることは、対角化可能であるための**十分条件**である。**必要条件ではない**：固有値が重なっても、対角化できる行列とできない行列がある。

`r9` ［差し込み：固有値が相異なる場合・重なる場合の対角化 `m.la.diagonalizable-cases` の table］

`a2` ［発展］一般には、$A$ が $K$ の上で対角化可能であることは、固有多項式が $K$ の上で 1 次式の積に分解し、かつ各固有値について固有空間の次元がその重複度に等しいことと同値である。この講義ではこれを証明しない（ジョルダン標準形の講義で扱う予定）。

`q3` ［理解度チェック・選択］$J=\begin{pmatrix}2&1\\0&2\end{pmatrix}$ が実数の範囲で対角化できない理由として正しいものはどれか。

- **正解**：固有値 $2$ の固有空間が 1 次元で、一次独立な固有ベクトルを 2 本とれない
- 　：固有値が実数でない
- 　：行列式が $0$ である
- 説明：$J-2E=\begin{pmatrix}0&1\\0&0\end{pmatrix}$ の核は $(1,0)$ の定数倍だけで 1 次元。固有ベクトルを並べて正則な $P$ を作れない。なお $\det J=4\ne0$。

`q4` ［理解度チェック・自己採点］「固有値がすべて異なる」が対角化可能であるための必要条件ではないことを、例を挙げて説明せよ。

- 正解：2 次の単位行列 $E$ は固有値が $1$（2 重）だけで、相異なる 2 つの固有値をもたない。しかし $P=E$ とすれば $P^{-1}EP=E$ は対角行列なので、$E$ は対角化可能である。よって「固有値がすべて異なる」は対角化可能の必要条件ではない。
- 説明：「必要条件ではない」ことは、条件をみたさないのに結論が成り立つ例を 1 つ挙げれば示せる。

#### 5. 練習

`x1` ［練習への導線］`pf.la.eigen-char-eq.justify`、`pf.la.distinct-eigen-independent.order`、`pf.la.distinct-diagonalizable.hypothesis`

`x2` ［練習への導線］`AL-01-002`、`AL-01-004`、`AL-01-013`、`AL-LIN-005`

**式の定義**（objects）：A = 4 1; 2 3、B = 3 1; 0 2、P = 1 1; 1 -2、J = 2 1; 0 2

**自動の検算**（8 件。正しさの証明ではない）：A の固有値は 2 と 5／φ_A(λ) = (λ − 4)(λ − 3) − 2 = (λ − 2)(λ − 5)（λ を x と書いた）／(1, 1) は固有値 5 に属する固有ベクトル／(1, −2) は固有値 2 に属する固有ベクトル／B の固有値は 3 と 2／AP = P diag(5, 2)／det P = −3（P は正則）／J は実数の範囲で対角化できない

**この講義で特に確かめること**
- [ ] 定義・命題が知識体系の記録と食い違わない（ref で差し込むので本文には書き写していない）
- [ ] 各段落の推論に飛躍がない（特に p4 の det(−A) = (−1)^n det A の根拠）
- [ ] 十分条件と必要条件の書き分けが正しい（§4）
- [ ] 発展（a2）の同値条件の述べ方が正確
- [ ] 理解度チェックの正解と説明が正しい

**確かめること**
- [ ] 各段落の推論に飛躍・誤りがないか
- [ ] 理解度チェックの正解と説明が正しいか
- [ ] 直観・図の説明が、証明の代わりに読めてしまう書き方になっていないか

