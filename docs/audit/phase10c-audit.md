# EUCLEA Phase 10-C：Phase 10-B（3ef9154）の数学的・構造的監査（調査報告）

**この報告は AI（Claude）による監査です。** 判定に「confirmed」と書いたものも、人による数学的確認ではありません。テストの合格は判定の根拠にしていません。

**独立性についての注意**：この監査をしたのは、Phase 10-B を実装したのと同じ AI（同じ会話の続き）です。依頼の「実装担当 AI とは独立した観点」は、手順の上では満たしています（登録された本文だけを根拠にし、命題と定義から証明を組み立て直した）。しかし、書き手と同じ見落としを共有している可能性は残ります。完全に独立した監査には、別のモデルか人による確認が要ります。

---

## 0. Git の状態と対象

- ブランチ `euclea-proof-fixes-phase10`、HEAD `3ef9154`（= リモート）。作業ツリーに変更はない（監査の前後とも `git status` は 0 件）
- `3ef9154` は Phase 10-B の最終コミット。main は `8cbb8d1` のまま
- Phase 9（`38a6694`）からの変更ファイル（28 件）：
  - 知識体系：`content/knowledge/concepts.json`・`theorems.json`・`verification-findings.json`
  - データ（作り直し）：`data/` の 7 件（問題の中身は不変、`dataVersion` と `kb.json`）
  - 文書：`README.md`、`docs/audit/` の 6 件
  - コード：`js/app.js`（版の文字列だけ）、`sw.js`、`tools/kb_audit.mjs`
  - テスト：`tests/kb.test.mjs`・`tests/math_verify.test.mjs`・`tests/e2e_kb.mjs`、`tests/fixtures/kb-v2-phase9/` の 4 件
- 監査した本文：`c.an.function-limit`、`c.an.infinite-limit`、`c.an.continuity`、`c.an.derivative`、`c.an.indeterminate-form`、`t.an.limit-laws`、`t.an.lhopital`、`t.an.lhopital-infinity`、`t.an.leibniz-integral-rule`、`t.de.linear-system-eigen`、`t.de.picard-lindelof-vector`（使われ方だけ）、V9-05 の 9 定理

---

## 1. D-4：極限概念の定義

### 1-A. 各定義の正確性（本文から読み取った形）

| 場合 | 定義域の前提 | 量化と近傍 | 判定 |
|---|---|---|---|
| $x\to a$、値 $L\in\mathbb R$ | $a$ を除いた $a$ のまわり（$0<|x-a|<r$）で定義 | $\forall\varepsilon>0\ \exists\delta>0$：$0<|x-a|<\delta$ の定義域の $x$ で $|f(x)-L|<\varepsilon$ | confirmed |
| $x\to a+0$／$a-0$ | $(a,a+r)$／$(a-r,a)$ で定義 | 同上で $a<x<a+\delta$／$a-\delta<x<a$ | confirmed |
| $x\to a$ で $+\infty$／$-\infty$ | $a$ を除いたまわり（片側は (2) と同じ） | $\forall M\in\mathbb R\ \exists\delta$：$f(x)>M$／$f(x)<M$ | confirmed |
| $x\to+\infty$、値 $L$ または $\pm\infty$ | $(c,\infty)$ で定義 | $\forall\varepsilon\ \exists K$：$x>K$ で $|f-L|<\varepsilon$。$\pm\infty$ は $\forall M\ \exists K$ | confirmed |
| $x\to-\infty$ | $(-\infty,c)$ で定義 | (2) の $x>K$ を $x<K$ に替える | confirmed（不等号の向きは正しい：$x<K$ で $K\to-\infty$ の向きに範囲が縮む） |
| $|g(x)|\to\infty$ | 上の各場合 | 関数 $|g|$ が $+\infty$ に発散 | confirmed（符号一定を要求していない） |

3 つの区別：$g\to+\infty$（$g>M$）、$g\to-\infty$（$g<M$）、$|g|\to\infty$（$|g|>M$）は別の条件として書かれ、前の 2 つが 3 つ目を導き、逆は成り立たないと明記されている。**confirmed**。

### 1-B. 相互関係

- **既存の有限値の定義は変わっていない（confirmed）**：Phase 9 の本文も「$f$ が点 $a$ のまわり（$a$ 自身を除いてよい）で定義されているとする」で、同じ前提だった（`tests/fixtures/kb-v2-phase9/concepts.json` と比べた）。Phase 10 は片側極限を説明から定義の (2) に移しただけ。
- **片側と両側の関係（confirmed）**：説明の「(1) が存在 $\iff$ (2) の左右が存在して等しい（$\delta$ は小さいほう）」は正しい。⇒ は (1) の $\delta$ がそのまま左右で使え、⇐ は $\delta=\min(\delta_+,\delta_-)$。
- **例（confirmed）**：
  - $\frac1{x^2}\to+\infty$（$x\to0$）。例は $M>0$ だけを扱うが、$M\le0$ では任意の $\delta$ でよいので問題ない
  - $e^{-x}$ は $x\to+\infty$ で $0$、$x\to-\infty$ で $+\infty$
  - $\frac1x$ は片側では $\pm\infty$ に発散し、両側では $|g|\to\infty$ だが $\pm\infty$ ではない。依頼にある $-\frac1x$ の例はないが、$\frac1x$ の片側の 2 つの例で区別は示されている
  - $x\sin x$：$x=2n\pi$ で $0$ なので、$\pm\infty$ にも $|\cdot|\to\infty$ にもならない
- **新規指摘 N1（incomplete、Phase 10 より前からある）**：`c.an.continuity` の「$a$ が定義域の集積点なら、これは $\lim_{x\to a}f(x)=f(a)$ と同じ」は、極限の定義 (1)（$a$ を除いたまわり全体で定義）が使えない点（区間の端点など）も含む言い方になっている。端点では (2) の片側極限と同じ、と読む必要がある。Phase 9 の定義でも同じだったので Phase 10 が持ち込んだものではないが、Phase 10 で片側極限が定義になったので直しやすい。

### 1-C. 参照関係

- ロピタルの 2 定理・極限の基本性質は、命題（statement_uses）と、無限大・無限遠の極限を使う段（ロピタル S2〜S5、無限遠の版 S2・S4・S5、局所補題）で `c.an.infinite-limit` を参照している。**confirmed**
- **新規指摘 N2（incomplete）**：`c.an.indeterminate-form`（不定形）の定義は $\frac\infty\infty$、$0\cdot\infty$、$\infty-\infty$、$1^\infty$、$\infty^0$ を挙げ、無限大への発散を前提にしているが、関係は `c.an.function-limit` への `defines` だけで、`c.an.infinite-limit` を参照していない。足しても循環しない（`c.an.infinite-limit` は不定形に依存しない）
- 本文で $\pm\infty$ の関数の極限を使っていて新しい概念を参照していない項目を機械的に探した。不定形のほかは、数列の極限（$n\to\infty$、`c.an.sequence-limit`）の誤検出だけだった

---

## 2. D-2：ライプニッツの公式の H2 だけを破る例

登録された本文：$R=[-\frac14,\frac14]\times[0,1]$、$\beta(s)=s^2(1-s)^2$（$0\le s\le1$）、外では $0$。$f(x,t)=\operatorname{sgn}x\sqrt{|x|}\,\beta(t/\sqrt{|x|}-1)$（$x\ne0$）、$f(0,t)=0$。積分区間は固定の $[0,1]$（H3 は定数 $a=0,b=1$ で成り立つ）。

1. **$R$ 全体で連続**：$\beta'(s)=2s(1-s)(1-2s)$ なので $\beta'(0)=\beta'(1)=0$ で、$0$ に延ばした $\beta$ は $\mathbb R$ で $C^1$、$0\le\beta\le\beta(\frac12)=\frac1{16}$。$x\ne0$ の点では連続関数の合成で連続。点 $(0,t_0)$ では $|f(x,t)|\le\frac{\sqrt{|x|}}{16}\to0=f(0,t_0)$（$t$ によらない評価なので 2 変数の連続性）。**confirmed**
2. **$\partial f/\partial x$ がすべての点で存在**：
   - $x>0$ では $f=x^{1/2}\beta(tx^{-1/2}-1)$、$x<0$ では $f=-(-x)^{1/2}\beta(t(-x)^{-1/2}-1)$。どちらも $C^1$ 関数の合成なので微分できる。区分の境目は $\beta$ の $s=0,1$ と $x=0$ だが、前者は $\beta\in C^1$ で問題にならない
   - $x=0$ の点：差分商は $\frac{f(h,t)-f(0,t)}h=\frac{\operatorname{sgn}h\sqrt{|h|}}h\beta\!\left(\frac t{\sqrt{|h|}}-1\right)=\frac1{\sqrt{|h|}}\beta\!\left(\frac t{\sqrt{|h|}}-1\right)$（$\frac{\operatorname{sgn}h}h=\frac1{|h|}$）。$t>0$ なら $\sqrt{|h|}<\frac t2$（$|h|<\frac{t^2}4$）で引数 $>1$ となり $\beta=0$、商は $0$。$t=0$ なら引数 $-1$ で $\beta=0$。よって $x=0$ 上のすべての点で $\partial_xf(0,t)=0$
   - $x=\pm\frac14$ では片側（H2 の書き方どおり）
   - **confirmed**
3. **$\partial f/\partial x$ は連続でない**：$x>0$、$s=tx^{-1/2}-1$ で $\frac{ds}{dx}=-\frac{s+1}{2x}$ なので、$\partial_xf=\frac{\beta(s)}{2\sqrt x}+\sqrt x\,\beta'(s)\cdot\left(-\frac{s+1}{2x}\right)=\frac{\beta(s)-(s+1)\beta'(s)}{2\sqrt x}$（本文と一致）。点列 $(x_n,t_n)=(\frac1{n^2},\frac3{2n})$（$n\ge2$、$R$ に入る）は $(0,0)$ に近づき、$s=\frac12$ で $\beta'=0$ なので $\partial_xf(x_n,t_n)=\frac n{32}\to\infty$。一方 $\partial_xf(0,0)=0$。**confirmed**
4. **$F$ の計算**：$0<|x|\le\frac14$ で、$t\mapsto\beta(t/\sqrt{|x|}-1)$ の台は $[\sqrt{|x|},2\sqrt{|x|}]\subset[0,1]$（$2\sqrt{|x|}\le1\iff|x|\le\frac14$）。$t=\sqrt{|x|}(s+1)$（$dt=\sqrt{|x|}\,ds$、$\sqrt{|x|}>0$ なので向きは変わらない）で $F(x)=\operatorname{sgn}x\sqrt{|x|}\cdot\sqrt{|x|}\int_0^1\beta=\frac x{30}$。$x<0$ でも $\operatorname{sgn}x\cdot|x|=x$ で同じ式。$\int_0^1s^2(1-s)^2ds=B(3,3)=\frac{2!\,2!}{5!}=\frac1{30}$。$F(0)=0$。**confirmed**
5. **$F'(0)=\frac1{30}$**：$F(x)=\frac x{30}$ が $[-\frac14,\frac14]$ 全体で成り立つので。**confirmed**
6. **$\int_0^1\partial_xf(0,t)\,dt=0$**：2 より被積分関数が恒等的に $0$。**confirmed**
7. **異なる**：$\frac1{30}\ne0$。**confirmed**

**既存の例との違い**：既存の $f=\frac{x^3}{t^2}e^{-x^2/t}$ は $f(x,x^2)=\frac{e^{-1}}x$ で $f$ 自体が $(0,0)$ の近くで有界でなく、H1 も破れる。新しい例は H1・H3 と H2 の「存在」をみたし、**H2 の「連続」だけが破れる**ことを確かめた。本文の「差分商は各 $t$ で $0$ に収束するが一様でない（$t=\frac32\sqrt h$ で $\frac1{16\sqrt h}$）」も正しい（$\beta(\frac12)/\sqrt h$）。**D-2 は confirmed**。

数値の検査（`tests/math_verify.test.mjs`）は上の計算と同じ値を確かめているが、判定の根拠にはしていない。

---

## 3. D-5：ロピタルの極限の変数変換

### 3-A. 有限の点の左右（`t.an.lhopital` L2・S5）

- **定義域**：$H$ は $(c,a)$ で定義（$c<a$）、$x\mapsto H(-x)$ は $(-a,-c)$ で定義。$x\in(-a,-c)\iff-x\in(c,a)$。confirmed
- **右と左の対応**：$-a<x<-a+\delta\iff a-\delta<-x<a$。$L$ の近傍 $V$（有限・$(M,\infty)$・$(-\infty,M)$）について、両辺の条件は $u=-x$ で同じなので、同じ $\delta$ で同値。極限の値の符号や向きは変わらない（変数だけを反転し、値は $H$ のまま）。confirmed
- **微分**：$\tilde f'(x)=-f'(-x)$、$\tilde g'(x)=-g'(-x)$ で、比は $\frac{f'(-x)}{g'(-x)}$（$-1$ が約分できる）。連鎖律の仮定（$x\mapsto-x$ は微分可能、$f$ は開区間 $(c,a)$ の点 $-x$ で微分可能）はみたされる。confirmed
- **仮定の移り方**：L2 を $f$、$g$、$|g|$、$f'/g'$ に使うと、左側の H3（$\frac00$ または $|g|\to\infty$）・H4 が $\tilde f,\tilde g$ の点 $-a$ の右側の H3・H4 になる。結論は L2 を $f/g$ に使って戻す。両側は $\delta$ の小さいほうをとる。confirmed

### 3-B. 正の無限遠（`t.an.lhopital-infinity` L1・S1〜S4）

- **対応**：$t\mapsto\frac1t$ は $(0,\frac1c)$ から $(c,\infty)$ への全単射（$c>0$）。(⇒) $K'=\max(K,c,1)$、$0<t<\frac1{K'}$ なら $\frac1t>K'\ge K$ で、$t<\frac1{K'}\le\frac1c$ なので $t$ は定義域に入る（$1$ を入れる必要はないが害はない）。(⇐) $\delta\le\frac1c$ とすれば $x>\frac1\delta\ge c$ で $x$ は定義域に入り、$0<\frac1x<\delta$。confirmed
- **微分**：$F'(t)=-\frac{f'(1/t)}{t^2}$、$G'(t)=-\frac{g'(1/t)}{t^2}\ne0$。比は $\frac{f'}{g'}(1/t)$。confirmed
- **0/0 型と ∞ 型の対応**：H3 の 2 つの場合は、L1 を $f$、$g$、$|g|$ にそれぞれ使って移る。$F,G$ は $(0,\frac1c)$ で H1・H2 をみたし、有限の点の版（$a=0$、$b=\frac1c$）の仮定がそろう。confirmed

### 3-C. 負の無限遠（`t.an.lhopital-infinity` L2・S5）

$x\mapsto-x$ は $(c,\infty)$ から $(-\infty,-c)$ への全単射で、$x>K\iff-x<-K$。(3) の定義の「$x<K$」の形と対応する。confirmed

### 連鎖律と極限の変数変換の循環

3 つの局所補題の根拠（uses）は `c.an.function-limit`・`c.an.infinite-limit` だけで、連鎖律を使わない。連鎖律（`t.an.chain-rule`）の証明は関数の極限の定義と連続性によるもので、これらの局所補題やロピタルを使わない。**循環はない（confirmed）**。

---

## 4. D-10：9 定理の結論と証明の段の対応

| 定理 | 結論の部分 ← 段 | 命題と一致 | 段が示している | 判定 |
|---|---|---|---|---|
| `t.de.linear-system-eigen` | C1←S1、C2←S3 | はい（C2 は H3・H4 のもと） | S1 は代入、S3 は基底展開と一意性 | confirmed（N7 を参照） |
| `t.an.limit-laws` | C1←S1、C2←S3、C3←S4、C4←S2、C5←S5、C6←S6 | はい | 各段が対応する性質を示す。S3 は S1・S2 を from で使う | confirmed（N3・N5 を参照） |
| `t.la.basis-extension` | C1・C2←S2 | はい | S2 は「交換定理で一次独立な組は $n$ 個以下」（C2）と「止まったとき基底」（C1）の両方を述べる | confirmed |
| `t.la.rank-nullity` | C1←S4、C2←S5 | はい | S5 は $\operatorname{rank}A=\dim\operatorname{Im}A$（`c.la.rank` の定義）で C1 に帰着 | confirmed |
| `t.la.sign-multiplicative` | C1←S1・S2、C2←S3、C3←S4 | はい | S1 が $\pm1$、S2 が乗法性と逆置換。C1 は 2 段で示されている | confirmed。S5 の「$r$ 個の互換の積なら $(-1)^r$」は命題にない系だが、S2・S3 から正しく出るので問題ない |
| `t.la.det-basic-properties` | C1←S2、C2←S3、C3←S4、C4←S1、C5←S5 | はい | 置き直し（S2・S4）を一つずつ確かめた。等しい行の打ち消しも組の積が等しい | confirmed（N6 を参照） |
| `t.la.cofactor-expansion` | C1←S2、C2←S3、C3←S4 | はい | C1 は S1（多重線形）と S2（$\det A^{(i,j)}=C_{ij}$）を合わせたもので、S2 は from に S1 を持つ。S3 の $({}^tA)_{ji}={}^t(A_{ij})$ と余因子の対応も確かめた | confirmed |
| `t.la.steinitz` | C1←S4、C2←S5 | はい | S4 は S3 の背理法の結論、S5 は S4 を 2 回使う | confirmed |
| `t.an.exp-properties` | C1←S1・S2、C2←S3、C3←S4・S5、C4←S6 | はい | C1 は収束（S1）と導関数（S2）、C3 は指数法則と逆数（S4）と正値（S5） | confirmed |

shows の過剰・不足：証明されていない結論部分に shows を付けたもの、示していない段に付けたものはなかった。前の段の結果を使う依存は from で表されている（例外は N3）。

---

## 5. その他の変更

| 項目 | 確かめたこと | 判定 |
|---|---|---|
| D-1 ライプニッツ S3 | (1) 点 $(x,u)$ での連続性の $\eta$、(2) $b$ の連続性による $h_0$、(3) $|h|<\min(\eta,h_0)$ で間の $t$ が $|t-u|\le|k|<\eta$ かつ $[p,q]$ に入り、$(x+h,t)\in R$。$\frac{|k|}{|h|}$ の有界性は $k/h\to b'(x)$ から。L1 を使わない。量化の順序（$\varepsilon\to\eta\to h_0$）も正しい | confirmed |
| D-3 商 | $|b_n-\beta|<\frac{|\beta|}2$ から $|b_n|\ge|\beta|-|b_n-\beta|>\frac{|\beta|}2$。逆数の差は $\frac{|\beta-b_n|}{|b_n||\beta|}<\frac{2|b_n-\beta|}{|\beta|^2}$。積への帰着も正しい | confirmed（N3 を参照） |
| D-6 ロピタル S1 | $[x,y]\subset(a,b)$ の各点で微分可能なので連続。コーシーの平均値の定理の仮定（$[x,y]$ で連続・$(x,y)$ で微分可能・$g'\ne0$）がそろう | confirmed |
| D-7 固有ベクトル解 | 任意の $t_0\in J$、$c_i=d_ie^{-\lambda_it_0}$ で $y(t_0)=x(t_0)$。ピカール（ベクトル）の一意性 C2 は「$t_0$ を含む区間 $J\subset[t_0-a,t_0+a]$ 上の 2 つの解でグラフが $R$ に入るもの」で、存在区間 $[t_0-h,t_0+h]$ に限らないので、$I\subset[t_0-a,t_0+a]$、$b=B+1$ で当てはまる。$f=Ax$ は $R$ で連続、リプシッツ定数 $\|A\|$。$J$ の各点はある $I$ に入る | confirmed（N7 を参照） |
| D-8 シュタイニッツ | 基底の定義は有限個の組なので、別の基底も有限。$m'\le m$ と $m\le m'$。無限個の一次独立な集まりは $m+1$ 個を取り出して矛盾（実際には「張らない」より強く「存在しない」が言える） | confirmed |
| D-9 関数の極限 | (a) $\delta=\min$、$K=\max$（範囲を「$\pm x>K$」の形で書いているので、$-\infty$ でも $\max$ で正しい）、(b) 局所有界、(c) 大小、(d) 商。数列の版の評価式を使うが、数列の版の定理を経由しない（点列による特徴づけも使わない）ので循環はない | confirmed（N5 を参照） |
| D-11 無限遠のロピタルの例 | $f=\frac1x$、$g=1+\frac1x$：$g'=-\frac1{x^2}\ne0$（H1・H2 はみたす）、$g\to1$ で H3 をみたさない、$\frac{f'}{g'}=1$（H4 はみたす）、実際の極限 $0$ | confirmed |

---

## 6. 知識グラフの整合性

| 確かめたこと | 結果 |
|---|---|
| 存在しない ID への参照 | なし（検査の誤り 0） |
| uses と from の混同 | なし。定理・定義は uses、同じ証明の中の段は from。同じ定理を自分の uses に入れたものはない |
| 循環 | 数学的依存・証明・学ぶ順・分類のどれにもない |
| 段の from の順序 | すべての from が前の段を指す |
| 構造検査 | 57 定理すべてで 6 つの検査が合格（推論の正しさとは別） |
| 新しい概念の孤立 | `c.an.infinite-limit` は 3 定理から参照され、`c.an.function-limit` を発展させたもの。孤立していない |
| 定義の重複 | `c.an.infinite-limit` は有限値の極限と重ならない。不定形（`c.an.indeterminate-form`）とは役割が違う（N2 は参照の不足） |
| 段番号の付け替え | `t.an.limit-laws`（S5 → S6、S6 → S7）、`t.la.steinitz`（S4 の結論 → S6）。古い監査の記録（V8-06 の S3、V9-03 の S5、V8-11 の S3）は、どれも番号の変わっていない段を指している |

---

## 7. 新規指摘の一覧

| ID | 分類 | 対象（ファイル・箇所） | 内容 | 根拠 | 影響範囲 | 修正案 |
|---|---|---|---|---|---|---|
| N1 | incomplete（Phase 10 より前から） | `concepts.json` `c.an.continuity` definition | 「$a$ が定義域の集積点なら $\lim_{x\to a}f(x)=f(a)$ と同じ」は、極限の定義 (1)（$a$ を除いたまわりで定義）が使えない区間の端点も含む | 端点 $a$ の $[a,b]$ 上の関数では (1) の前提がない。片側極限 (2) なら成り立つ | 概念の説明の 1 文。定理の証明は ε-δ の連続性の定義を直接使うので影響なし | 「$a$ のまわりで定義されていれば $\lim_{x\to a}f(x)=f(a)$ と同じ。区間の端点では片側極限と同じ」 |
| N2 | incomplete | `concepts.json` `c.an.indeterminate-form` relations | $\frac\infty\infty$ などの不定形を定義しながら、無限大への発散の定義（`c.an.infinite-limit`）を参照していない | 定義の本文に $\infty$ への発散が現れる | 学習経路で、不定形の前に無限大の極限が出ない | `defines` → `c.an.infinite-limit` を足す（循環しない） |
| N3 | incomplete（軽微） | `theorems.json` `t.an.limit-laws` S5 | 「右辺は $0$ に近づく」は、$0$ に近づく数列の定数倍（S1）を使うが、from は S3 だけ | 本文の論理 | 構造の記録だけ | from に S1 を足す |
| N4 | incomplete（軽微、Phase 10 より前から） | 同 `t.an.lhopital` S4 | $|g|\to\infty$ から $\frac{g(y)}{g(x)}\to0$、$\frac{f(y)}{g(x)}\to0$（すなわち $\frac1g\to0$）を出す一行を書いていない | $|g(x)|>M$ なら $\left|\frac1{g(x)}\right|<\frac1M$ | 本文の説明 | S4 に「$|g(x)|>\frac{|g(y)|+|f(y)|+1}{\varepsilon'}$ の範囲で…」の一文、または `c.an.infinite-limit` の説明に「$|g|\to\infty$ なら $\frac1g\to0$」 |
| N5 | incomplete（軽微） | 同 `t.an.limit-laws` statement・S6 | 関数の極限の (iv)「$a$ の近くで有界」を $x\to\pm\infty$ にもそのまま使っている。$x\to\pm\infty$ では「$|x|$ が十分大きい範囲で」と読む必要がある | 文言 | 命題の文言 | 「$a$ の近く（$x\to\pm\infty$ なら $\pm x$ が十分大きい範囲）」 |
| N6 | incomplete（軽微、Phase 10 より前から） | 同 `t.la.det-basic-properties` S5 | (v) の「列」の場合を書いていない（C5 は行と列を含む） | S5 は行だけ。列は (i) で行に直せる | 本文の説明 | S5 に「列は (i) で行に直す」 |
| N7 | incomplete（軽微、一部は Phase 10 より前から） | 同 `t.de.linear-system-eigen` S2・S3 | S3 の「$x,y$ は $I$ で連続」（微分可能なら連続）、S2 の「線形結合も解」（微分の線形性）の根拠を uses に挙げていない | 本文の論理 | 根拠の記録だけ | S3 に `t.an.differentiable-continuous`、S2 に `t.an.derivative-rules` |

**defect（数学的な誤り・論理の飛躍・誤った定義）は見つからなかった。** not_reproduced・needs_human_review に当たる指摘はない（下の人による確認は、判定を確定させるためのもの）。

---

## 8. 人による確認が必要な箇所

AI の判定を人が確かめる順：

1. D-2 の例の 7 つの性質（特に 2 の $x=0$ 上の偏微分と、3 の点列）
2. `c.an.infinite-limit` の 4 つの場合の量化（特に (3) の $x<K$ と (4)）
3. ロピタルの局所補題 3 つ（特に無限遠の版 L1 の定義域の扱い）
4. `t.de.linear-system-eigen` S3 でピカールの一意性を区間 $I$ に当てはめる部分
5. N1〜N7 を直すかどうかの判断

---

## 9. 監査中に変更を加えていないこと

- 監査の前後で `git status --short` は 0 件、HEAD は `3ef9154`（リモートと同じ）
- 使ったのは読み取りだけ（JSON の読み出し、`validateKB`・`auditKB`・`proofReport` の実行）。この報告書はリポジトリの外（`/tmp/p10c/`）に書いた
- コミット・push・PR・マージはしていない
