#!/usr/bin/env python3
"""人による数学的確認の結果を content/quality/human.json に記録する（問題データ・管理表は書きかえない）。

確認済みにできるのは、このツール（または tools/audit_problems.py --reviewed … --record --reviewer 名前）で記録した問題だけ。
自動検査・AI による検算・管理表の「検証:人間確認」「検証済み」の印では確認済みにならない。

  python3 tools/record_review.py --template > 確認.csv     # 記入用の CSV（見出しと記入例）
  python3 tools/record_review.py 確認.csv                  # 検査だけ（記録しない）
  python3 tools/record_review.py 確認.csv --write          # 誤りが無ければ記録し、python3 tools/build_app_data.py でアプリに反映

CSV の列（UTF-8、Excel で保存したものでよい）：
  問題ID   … 例 AN-01-001
  確認者   … 名前（公開データに入る。イニシャル・ハンドル名でもよい）
  確認日   … YYYY-MM-DD
  確認対象 … 問題文・解答・証明・解説 のうち確かめたもの（「・」「、」区切り）。
             確認済みになるのは 問題文・解答・解説（証明の小問がある問題は証明も）をすべて確かめたとき。足りなければ「一部だけ人が確認」
  結果     … 確認済み ／ 要修正
  メモ     … 任意（要修正なら直す内容。公開データに入る）

要修正の問題を直したら、直した内容でもう一度「確認済み」を記録する（前の記録は history に残り、状態は「修正確認済み」になる）。
記録のあとで問題文・答え・解説を変えると、その記録は無効になり「人による確認前」に戻る。
"""
import csv, io, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HEAD = ['問題ID', '確認者', '確認日', '確認対象', '結果', 'メモ']
RESULT_JA = {'確認済み': 'done', '要修正': 'fix'}


def read_rows(text):
    rows = list(csv.reader(io.StringIO(text.lstrip('﻿'))))
    if not rows or [c.strip() for c in rows[0][:len(HEAD)]] != HEAD:
        return [], [f'1行目の見出しが {"・".join(HEAD)} でない']
    return [dict(zip(HEAD, [c.strip() for c in r] + [''] * len(HEAD))) for r in rows[1:] if any(c.strip() for c in r)], []


def check_rows(rows, probs):
    """(記録する行, 誤り)。誤りが1つでもあれば記録しない"""
    out, errs, seen = [], [], set()
    for n, r in enumerate(rows, 2):
        where = f'{n}行目（{r["問題ID"] or "ID なし"}）：'
        pid = r['問題ID']
        if pid not in probs:
            errs.append(where + '問題が無い'); continue
        if pid in seen:
            errs.append(where + '同じ問題が2行ある'); continue
        seen.add(pid)
        if not r['確認者']:
            errs.append(where + '確認者が空')
        if not RS.DATE.match(r['確認日']):
            errs.append(where + f'確認日が YYYY-MM-DD でない（{r["確認日"]}）')
        names = [x for x in re.split(r'[・、,，/／\s]+', r['確認対象']) if x]
        bad = [x for x in names if x not in RS.SCOPE_JA]
        if bad or not names:
            errs.append(where + f'確認対象は 問題文・解答・証明・解説 から（{"・".join(bad) or "空"}）')
        if r['結果'] not in RESULT_JA:
            errs.append(where + f'結果は 確認済み か 要修正（{r["結果"] or "空"}）')
        if r['結果'] == '要修正' and not r['メモ']:
            errs.append(where + '要修正のときはメモに直す内容を書く')
        out.append({'pid': pid, 'reviewer': r['確認者'], 'at': r['確認日'], 'scope': [RS.SCOPE_JA[x] for x in names if x in RS.SCOPE_JA],
                    'result': RESULT_JA.get(r['結果']), 'note': r['メモ']})
    return out, errs


def apply(rows, probs, doc, method='tools/record_review.py'):
    for r in rows:
        RS.add_record(doc, probs[r['pid']], r['result'], r['reviewer'], r['at'], r['scope'], method, note=r['note'])
    return doc


def main():
    args = sys.argv[1:]
    if '--template' in args:
        w = csv.writer(sys.stdout)
        w.writerow(HEAD)
        w.writerow(['AN-01-001', '確認者の名前', '2027-01-10', '問題文・解答・解説', '確認済み', ''])
        return 0
    files = [a for a in args if not a.startswith('--')]
    if not files:
        print(__doc__)
        return 2
    probs = RS.load_problems()
    rows, errs = read_rows(Path(files[0]).read_text(encoding='utf-8'))
    recs, errs2 = check_rows(rows, probs)
    errs += errs2
    for e in errs:
        print('誤り：' + e)
    if errs:
        print('誤りがあるので記録しませんでした')
        return 1
    print(f'{len(recs)}問：確認済み {sum(r["result"] == "done" for r in recs)}・要修正 {sum(r["result"] == "fix" for r in recs)}')
    for r in recs:
        st, _ = RS.state_of(probs[r['pid']], {'h': RS.content_hash(probs[r['pid']]), **r, 'scope': r['scope']})
        if st == 'partial':
            need = [RS.SCOPES[x] for x in RS.required_scope(probs[r['pid']]) if x not in r['scope']]
            print(f'  {r["pid"]}：確認対象に {"・".join(need)} が無いので「一部だけ人が確認」になる')
    if '--write' not in args:
        print('（検査だけ。記録するには --write）')
        return 0
    path = ROOT / RS.HUMAN
    doc = json.loads(path.read_text(encoding='utf-8')) if path.exists() else RS.new_doc()
    apply(recs, probs, doc)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{path.relative_to(ROOT)} に記録しました。python3 tools/build_app_data.py でアプリ用データに反映してください')
    return 0


if __name__ == '__main__':
    sys.exit(main())
