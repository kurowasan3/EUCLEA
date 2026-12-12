#!/usr/bin/env python3
"""人による数学的確認の結果を content/quality/human.json に記録する（問題データ・管理表は書きかえない）。

確認済みにできるのは、このツール（または tools/audit_problems.py --reviewed … --record --reviewer 名前）で記録した問題だけ。
自動検査・AI による検算・管理表の「検証:人間確認」「検証済み」の印では確認済みにならない。

  python3 tools/record_review.py --template > 確認.csv     # 記入用の CSV（見出しと記入例）
  python3 tools/record_review.py 確認.csv                  # 検査だけ（記録しない）
  python3 tools/record_review.py 確認.csv --write          # 誤りが無ければ記録し、python3 tools/build_app_data.py でアプリに反映

CSV の列（UTF-8、Excel で保存したものでよい。確認の手引き docs/REVIEW_GUIDE.md）：
  問題ID   … 例 AN-01-001
  確認者   … ハンドル名でよい（実名は必須でない。公開データに入る。メールアドレスは書かない）
  確認日   … YYYY-MM-DD（実在する日付）
  問題文・解答・証明・解説・難易度・分類 … 項目ごとに独立に OK ／ 要修正 ／ 未確認（空欄も未確認）／ 該当なし（証明だけ）
             OK＝自分で正しさを確認できた。要修正＝具体的な誤り・条件不足・論理の欠落を見つけた。未確認＝確認できていない・判断できない
             数学的確認：問題文・解答・証明・解説。証明の小問が無い問題の証明は「該当なし」か空欄だけ（OK・要修正は誤り）。
             証明の小問がある問題の証明は「該当なし」にできない
             教材として：難易度（対象レベル）・分類（単元・分野・関連概念・解法）
  メモ     … 要修正の項目があるときは必須（具体的な問題点と修正内容。公開データに入る）。
             道具が確かめるのは空でないことだけ。具体的に書かれているかは、記録する前に運用担当が読んで確かめる（--write の前の検査で一覧を出す）
  確認時間（分）・迷った点 … 任意。試行の測定用で、記録（human.json）には入れない（tools/review_pilot_report.py で集計）

判定（必須の項目だけで決める）：問題文・解答・解説（証明の小問がある問題は証明も）がすべて OK →「人による数学的確認済み」。
      必須の項目のどれかが要修正 →「修正待ち」。一部だけ OK →「一部だけ人が確認」。難易度・分類は数学的確認の判定を変えず、別に記録する。
要修正の問題を直したら、直した内容でもう一度記録する（前の記録は history に残り、すべて OK なら「修正確認済み」）。
記録のあとで問題文・答え・解説を変えると、その記録は無効になり「人による確認前」に戻る。
"""
import csv, io, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HEAD = ['問題ID', '確認者', '確認日', '問題文', '解答', '証明', '解説', '難易度', '分類', 'メモ']
EXTRA = ['確認時間（分）', '迷った点']   # 試行の測定用（記録には入れない。tools/review_pilot_report.py が集計する）
ITEM_COLS = [('問題文', 'statement'), ('解答', 'answer'), ('証明', 'proof'), ('解説', 'solution'), ('難易度', 'level'), ('分類', 'classification')]


def read_rows(text):
    rows = list(csv.reader(io.StringIO(text.lstrip('\ufeff'))))
    if not rows or [c.strip() for c in rows[0][:len(HEAD)]] != HEAD:
        return [], [f'1行目の見出しが {"・".join(HEAD)} でない']
    head = [c.strip() for c in rows[0]]
    cols = HEAD + [c for c in EXTRA if c in head[len(HEAD):]]   # 試行の測定用の列（任意）も読む
    pos = {c: (head.index(c) if c in head else None) for c in cols}
    out = []
    for r in rows[1:]:
        if not r or not r[0].strip():
            continue
        out.append({c: (r[i].strip() if i is not None and i < len(r) else '') for c, i in pos.items()})
    return out, []


def check_rows(rows, probs):
    """(記録する行, 誤り)。誤りが1つでもあれば記録しない。何も評価していない行は飛ばす"""
    out, errs, seen = [], [], set()
    for n, r in enumerate(rows, 2):
        where = f'{n}行目（{r["問題ID"] or "ID なし"}）：'
        pid = r['問題ID']
        items = {}
        for col, key in ITEM_COLS:
            v = r[col] or '未確認'
            if v not in RS.VALUE_JA:
                errs.append(where + f'{col}は OK・要修正・未確認・該当なし のどれか（{v}）')
                continue
            items[key] = RS.VALUE_JA[v]
        if all(v in ('unchecked', 'na') for v in items.values()) and len(items) == len(ITEM_COLS):
            continue   # まだ何も評価していない行（記入途中のシート）
        if pid not in probs:
            errs.append(where + '問題が無い'); continue
        if pid in seen:
            errs.append(where + '同じ問題が2行ある'); continue
        seen.add(pid)
        errs += [where + e for e in RS.reviewer_errors(r['確認者'])]
        if not RS.valid_date(r['確認日']):
            errs.append(where + f'確認日が実在する YYYY-MM-DD でない（{r["確認日"]}）')
        if 'proof' in items:
            errs += [where + e for e in RS.proof_errors(probs[pid], items['proof'])]
        if any(k != 'proof' and v == 'na' for k, v in items.items()):
            errs.append(where + '「該当なし」にできるのは証明だけ')
        if any(v == 'fix' for v in items.values()) and not r['メモ']:
            errs.append(where + '要修正の項目があるときは、メモに具体的な問題点と修正内容を書く')
        out.append({'pid': pid, 'reviewer': r['確認者'], 'at': r['確認日'], 'items': items, 'note': r['メモ']})
    return out, errs


def apply(rows, probs, doc, method='tools/record_review.py'):
    for r in rows:
        RS.add_record(doc, probs[r['pid']], r['items'], r['reviewer'], r['at'], method, note=r['note'])
    return doc


def main():
    args = sys.argv[1:]
    if '--template' in args:
        w = csv.writer(sys.stdout)
        w.writerow(HEAD)
        w.writerow(['AN-01-001', 'ハンドル名', '2027-01-10', 'OK', 'OK', '該当なし', 'OK', 'OK', 'OK', ''])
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
    tally = {}
    for r in recs:
        st, _ = RS.state_of(probs[r['pid']], {'h': RS.content_hash(probs[r['pid']]), 'reviewer': r['reviewer'], 'at': r['at'], 'items': r['items']})
        tally[st] = tally.get(st, 0) + 1
        if st == 'partial':
            need = [RS.SCOPES[x] for x in RS.required_scope(probs[r['pid']]) if r['items'].get(x) != 'ok']
            print(f'  {r["pid"]}：{"・".join(need)} が OK でないので「一部だけ人が確認」になる')
        pg = [RS.PEDAGOGY[k] for k in RS.PEDAGOGY if r['items'].get(k) == 'fix']
        if pg:
            print(f'  {r["pid"]}：{"・".join(pg)}の見直しが必要（数学的確認の判定とは別に記録）')
    print(f'{len(recs)}問を記録する予定：' + '・'.join(f'{RS.LABEL[k]} {v}問' for k, v in tally.items()))
    memos = [(r['pid'], r['note']) for r in recs if any(v == 'fix' for v in r['items'].values())]
    if memos:
        print('要修正のメモ（具体的な問題点と修正内容が書かれているかを、記録する前に読んで確かめる）：')
        for pid, note in memos:
            print(f'  {pid}：{note}')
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
