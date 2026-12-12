#!/usr/bin/env python3
"""人による確認の試行を集計する（記入した確認シートの CSV から。記録 human.json は読まない・書かない）。

試行は「20問の正誤を確かめる」ことに加えて、1,030問を人が確認するための作業量と品質管理の方法を測る実験として扱う
（docs/REVIEW_GUIDE.md §5）。この道具はその測定値を出す。

  python3 tools/review_pilot_report.py docs/review/pilot-01.csv                     # 画面に要約
  python3 tools/review_pilot_report.py docs/review/pilot-01.csv --md 出力.md         # Markdown の報告も書く

出すもの：
  - 評価した問題の数・判定ごとの数（確認済み・修正待ち・一部だけ・確認前。tools/review_state.py と同じ判定）
  - 項目ごとの OK・要修正・未確認・該当なしの数と、要修正率（評価した問題に対する割合）
  - 要修正率（必須の項目のどれかが要修正の問題の割合）、未確認の残る問題の割合
  - 確認時間（分）：合計・平均・中央値・最小・最大、難易度別・証明の小問の有無別の平均。残りの問題にかかる時間の見積もり
  - 迷った点・要修正のメモの一覧（運用ルールの見直しに使う）
CSV に誤りがあれば（record_review.py と同じ検査）集計しない。
"""
import csv, io, json, statistics, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402
import record_review as RR  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
LV_UNIV = ['基礎', '標準', '演習', '院試', '院試難関']


def minutes(v):
    try:
        x = float(str(v).replace('分', '').strip())
        return x if x > 0 else None
    except ValueError:
        return None


def summarize(rows, probs, total_problems):
    recs, errs = RR.check_rows(rows, probs)
    if errs:
        return None, errs
    by_pid = {r['問題ID']: r for r in rows}
    states = {}
    for r in recs:
        p = probs[r['pid']]
        states[r['pid']] = RS.state_of(p, {'h': RS.content_hash(p), 'reviewer': r['reviewer'], 'at': r['at'], 'items': r['items']})[0]
    n = len(recs)
    items = {k: {v: 0 for v in RS.VALUES} for k in RS.ITEMS}
    for r in recs:
        it = dict(r['items'])
        if 'proof' not in RS.required_scope(probs[r['pid']]):
            it['proof'] = 'na'
        for k in RS.ITEMS:
            items[k][it.get(k, 'unchecked')] += 1
    fixed = [r['pid'] for r in recs if states[r['pid']] == 'fix']
    open_ = [r['pid'] for r in recs if any(r['items'].get(k, 'unchecked') == 'unchecked' for k in RS.required_scope(probs[r['pid']]))]
    times = {r['pid']: minutes(by_pid[r['pid']].get('確認時間（分）', '')) for r in recs}
    tv = [t for t in times.values() if t]
    def avg_by(key):
        g = {}
        for pid, t in times.items():
            if t:
                g.setdefault(key(pid), []).append(t)
        return {k: (round(statistics.mean(v), 1), len(v)) for k, v in sorted(g.items())}
    lvname = lambda pid: LV_UNIV[probs[pid]['level']] if probs[pid]['field'][:2] in ('AN', 'AL', 'GE', 'OT') else {1: '易', 2: '標準', 3: '難'}[probs[pid]['level']]
    rep = {
        'evaluated': n, 'states': {RS.LABEL[k]: sum(1 for s in states.values() if s == k) for k in RS.LABEL},
        'items': {RS.ITEMS[k]: {RS.VALUES[v]: c for v, c in items[k].items()} for k in RS.ITEMS},
        'fixRate': round(len(fixed) / n, 3) if n else None, 'fixProblems': fixed,
        'uncheckedRate': round(len(open_) / n, 3) if n else None, 'uncheckedProblems': open_,
        'itemFixRate': {RS.ITEMS[k]: (round(items[k]['fix'] / (n - items[k]['na']), 3) if n - items[k]['na'] else None) for k in RS.ITEMS},
        'time': None,
        'hesitations': [(pid, by_pid[pid].get('迷った点', '')) for pid in by_pid if by_pid[pid].get('迷った点', '')],
        'memos': [(r['pid'], r['note']) for r in recs if r['note']],
    }
    if tv:
        mean = statistics.mean(tv)
        rest = total_problems - n
        rep['time'] = {'recorded': len(tv), 'total': round(sum(tv), 1), 'mean': round(mean, 1), 'median': round(statistics.median(tv), 1),
                       'min': min(tv), 'max': max(tv), 'byLevel': avg_by(lvname),
                       'byProof': avg_by(lambda pid: '証明あり' if 'proof' in RS.required_scope(probs[pid]) else '証明なし'),
                       'restProblems': rest, 'restHours': round(rest * mean / 60, 1)}
    return rep, []


def to_md(rep, src):
    L = [f'# 確認の試行の集計（{src}）', '', '`tools/review_pilot_report.py` が記入した確認シートから作った。記録（human.json）とは別。', '',
         f"評価した問題：{rep['evaluated']}問", '', '| 判定 | 問題 |', '|---|---|']
    L += [f'| {k} | {v} |' for k, v in rep['states'].items()]
    L += ['', '## 項目ごと', '', '| 項目 | OK | 要修正 | 未確認 | 該当なし | 要修正率 |', '|---|---|---|---|---|---|']
    for k, v in rep['items'].items():
        r = rep['itemFixRate'][k]
        L.append(f"| {k} | {v['OK']} | {v['要修正']} | {v['未確認']} | {v['該当なし']} | {'' if r is None else f'{r:.0%}'} |")
    L += ['', f"- 要修正率（必須の項目のどれかが要修正）：{rep['fixRate']:.0%}（{', '.join(rep['fixProblems']) or 'なし'}）" if rep['fixRate'] is not None else '',
          f"- 必須の項目に未確認が残る問題：{rep['uncheckedRate']:.0%}（{', '.join(rep['uncheckedProblems']) or 'なし'}）" if rep['uncheckedRate'] is not None else '', '']
    t = rep['time']
    L += ['## 確認時間', '']
    if t:
        L += [f"- 記入あり {t['recorded']}問・合計 {t['total']}分・平均 {t['mean']}分・中央値 {t['median']}分・最小 {t['min']}分・最大 {t['max']}分",
              '- 難易度別の平均：' + '・'.join(f'{k} {m}分（{c}問）' for k, (m, c) in t['byLevel'].items()),
              '- 証明の小問の有無別の平均：' + '・'.join(f'{k} {m}分（{c}問）' for k, (m, c) in t['byProof'].items()),
              f"- 見積もり：残り {t['restProblems']}問 × 平均 {t['mean']}分 ≒ {t['restHours']}時間（1人で。難易度の構成が試行と違うので目安）", '']
    else:
        L += ['（確認時間の記入なし）', '']
    L += ['## 迷った点', ''] + ([f'- {pid}：{x}' for pid, x in rep['hesitations']] or ['（なし）']) + ['']
    L += ['## 要修正などのメモ', ''] + ([f'- {pid}：{x}' for pid, x in rep['memos']] or ['（なし）']) + ['']
    return '\n'.join(x for x in L if x is not None) + '\n'


def main():
    args = sys.argv[1:]
    files = [a for a in args if not a.startswith('--') and (not args or args[max(0, args.index(a) - 1)] != '--md')]
    if not files:
        print(__doc__); return 2
    probs = RS.load_problems(ROOT)
    rows, e0 = RR.read_rows(Path(files[0]).read_text(encoding='utf-8'))
    rep, errs = summarize(rows, probs, len(probs)) if not e0 else (None, e0)
    if errs:
        for e in errs:
            print('誤り：' + e)
        print('誤りがあるので集計しませんでした'); return 1
    md = to_md(rep, files[0])
    print(md)
    if '--md' in args:
        Path(args[args.index('--md') + 1]).write_text(md, encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
