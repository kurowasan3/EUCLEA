"""tools/audit_adapted.py（院試類題の公開品質監査）の単体テスト。"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
import audit_adapted as A

n = bad = 0
def ok(name, cond):
    global n, bad
    n += 1
    if not cond:
        bad += 1; print('NG', name)

# 非公開の直しやすさ
st = r'\begin{enumerate} \item $z^6-5z^3+1$ の根の数を求めよ． \item 原題 $2z^5-6z^2+z+1$ で同じことを行え． \item (1) の根を求めよ． \end{enumerate}'
k, _, copied = A.fixability(st)
ok('一部の小問だけ → A', k.startswith('A')); ok('原題の式を書き写した小問 → ORIG_ITEM', copied)
k, _, copied = A.fixability(r'\begin{enumerate} \item 原題の主張を示せ． \item $x$ を求めよ． \end{enumerate}')
ok('式の無い参照 → 書き写しではない', not copied and k.startswith('A'))
k, _, _ = A.fixability(r'原題の関数 $f$ について次を示せ． \begin{enumerate} \item $f$ は連続． \item $f$ は有界． \end{enumerate}')
ok('前提が原題に依存 → B', k.startswith('B'))
k, _, _ = A.fixability(r'\begin{enumerate} \item 原題の (a) を示せ． \item 原題の (b) を示せ． \end{enumerate}')
ok('すべての小問が原題に依存 → B', k.startswith('B'))
ok('参照なし → 要確認', A.fixability('$x$ を求めよ．')[0] == '要確認')

# 参考元の要約・種類
ok('要約の取り出し', A.source_note('某大学 2020年度 問1（$x^2$ の積分）') == '$x^2$ の積分')
ok('入れ子の括弧', A.source_note('本（第2版） 問1（$f$（連続）の性質）') == '$f$（連続）の性質')
ok('演習書', A.source_kind('著者『演習』 第1章 問2') == '演習書')
ok('国内の院試', A.source_kind('某大学 数理科学研究科 修士入試') == '国内院試')

# 式の比較
ok('空白と \\displaystyle を無視', A.norm(r'\displaystyle \int_0^1 x\,dx') == A.norm(r'\int_0^1 x dx'))
ok('数字だけ違う式の骨格が一致', A.skel('x^5-6x+3') == A.skel('x^4-6x+2'))

# 公開ファイルの漏れ検出と出力先
for s in ['京都大学', 'Harvard University', 'Qualifying Exam', '2025年度', '『演習』', '第3問', '研究科']:
    ok(f'参考元らしい文字列を検出：{s}', A.LEAK.search(s))
for s in ['院試類題', '参考元は非公開', '数学的独立性']:
    ok(f'説明文は誤検出しない：{s}', not A.LEAK.search(s))
ok('リポジトリの中は断る', A.inside_repo(A.ROOT / 'docs' / 'x.xlsx'))
ok('リポジトリの外は通す', not A.inside_repo('/tmp/x.xlsx'))
ok('main も中への出力を断る', A.main(['--workbook', '/tmp/none.xlsx', '--private-out', str(A.ROOT / 'x.xlsx')]) == 2)

# 類似の組の分類はどれも 4分類のどれか
CL = ('完全重複', '数値や条件だけを変えた', '同じ原理・異なる状況', '文章だけが似ている')
ok('組の分類', all(v[0].startswith(CL) for v in A.PAIR_CLASS.values()))

# 公開してある監査ファイルが今のデータと合い、参考元を含まない
ok('公開ファイルの検査', A.check() == 0)

print(f'{n - bad}/{n} 件 OK')
sys.exit(1 if bad else 0)
