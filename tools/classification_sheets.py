#!/usr/bin/env python3
"""単元分類の人手検証（EUCLEA Phase 2）の確認シートを作る。記入したら tools/record_classification.py で記録する。

  docs/review/classification-01.csv … 既存の割り当てと AI の予測が食い違い、AI の確信度が高い問題（全件）
  docs/review/classification-02.csv … 同じコースの別の分野の単元のほうがずっと近い院試類題（分野の組ごとに抜き取り）
  docs/review/classification-03.csv … AI判定の単元候補（院試類題。分野ごと・確信度ごとに抜き取り）

抜き取りは乱数の種を固定（SEED）しているので、作り直しても同じ問題が選ばれる。
「AIの見立て（参考）」は 01 だけ（AI が問題文を読んで付けた参考意見。判定ではない）。02・03 は先入観を避けるため空欄。

  python3 tools/classification_sheets.py
"""
import csv, collections, io, json, random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs/review'
SEED = 20261216
PER_PAIR, MIN_PAIR = 2, 5          # 02：問題が5問以上ある分野の組から 2問ずつ（組ごとの傾向を見る。気になる組は増やす）
PER_FIELD = {'高': 3, '中': 2}      # 03：分野ごとに 高 3問・中 2問

HEAD = ['問題ID', '区分', '分野', 'テーマ', '現在の単元', '現在の単元名', 'AIの予測', 'AIの予測の単元名', '参考：上位3候補', '確信度', 'AIが推す分野',
        'AIの見立て（参考）', '判定', '確定する単元', '新しい単元の案', '正しい分野', '確認者', '確認日', 'メモ']

# 01 の 16問：AI が問題文と単元名を読んで付けた参考意見（判定ではない。確認者は無視してよい）
AI_VIEW = {
    'AL-02-015': '複数単元：(1)(2) は半直積、(3)(4) はシロー部分群の個数と位数 39 の群の分類 → AL-09.u08 と AL-09.u16',
    'AN-06-002': '既存の割り当てが正しい：内積・直交・フーリエ係数まで。ベッセルの不等式・パーセバルの等式は使わない',
    'KK-02-014': '複数単元：(1) で IS-LM から総需要曲線を導く → KK-60.u13 に KK-60.u04 を足す',
    'KK-03-011': '既存の割り当てが正しい：APT の価格付けと裁定。ポートフォリオの語は出るが平均分散の理論ではない',
    'LI-01-010': '複数単元：生存関数が修正ド・モアブル型 → LI-50.u09 に LI-50.u02 を足す',
    'LI-02-004': '複数単元：(3) が責任準備金 → LI-51.u04 に LI-51.u05 を足す',
    'LI-02-013': '複数単元：UDD の仮定（分数年齢）と月払の純保険料 → LI-51.u08 に LI-51.u04 を足す',
    'OT-03-002': '既存の割り当てが正しい：可算集合と対関数。(3) は冪集合との対応の準備だが対角線論法は使わない',
    'OT-04-008': '複数単元（補助）：(2) は母関数を θ のフーリエ級数とみてパーセバル型の等式を出す → OT-23.u09 を足すかは要判断',
    'PE-03-009': '複数単元：(3) で増加額を過去勤務債務として償却 → PE-58.u07 に PE-58.u02 を足す',
    'SK-02-015': '単元の粒度が不適切：SK-25.u10（階数列からの決定）は SK-25.u09（ジョルダン標準形）の一部。割り当ては今のままでよい',
    'SK-05-015': '複数単元：半円の路の留数計算（u15）と対数の分枝（u16）の両方を使う',
    'T2-01-001': '既存の割り当てが正しい：中央値を含む階級を選ぶだけで、補間はしない',
    'T2-03-006': '既存の割り当てが正しい：F と t の関係。χ² 分布は背景で、問われていない',
    'T2-04-004': '既存の割り当てが正しい：母比率の標本の大きさ（AI は母平均の単元と取り違えた）',
    'T2-04-015': '既存の割り当てが正しい：母分散の比（F）。AI は1標本の母分散の単元と取り違えた',
}


def load(p):
    return json.load(open(ROOT / p, encoding='utf-8'))


def write(name, rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=HEAD, lineterminator='\n', extrasaction='ignore')
    w.writeheader()
    for r in rows:
        w.writerow({**{k: '' for k in HEAD}, **r})
    (OUT / name).write_text('﻿' + buf.getvalue(), encoding='utf-8')   # Excel で文字化けしないよう BOM つき


def main():
    aud = list(csv.DictReader(open(ROOT / 'docs/audit/euclea_classification_audit.csv', encoding='utf-8')))
    syl = load('content/syllabus.json')
    uname = {u['id']: u['name'] for f in syl['fields'] for u in f['units']}
    names = lambda ids: ' / '.join(uname.get(u, u) for u in ids.split())

    def row(r, view=''):
        return {'問題ID': r['問題ID'], '区分': r['区分'], '分野': r['現在の分野'], 'テーマ': '',
                '現在の単元': '' if r['現在の単元'] == '未割り当て' else r['現在の単元'], '現在の単元名': '' if r['現在の単元'] == '未割り当て' else names(r['現在の単元']),
                'AIの予測': r['推奨単元'] or r['参考：上位3候補'].split()[0], 'AIの予測の単元名': names(r['推奨単元'] or r['参考：上位3候補'].split()[0]),
                '参考：上位3候補': ' / '.join(f'{u} {uname.get(u, "")}' for u in r['参考：上位3候補'].split()), '確信度': r['確信度'],
                'AIが推す分野': r['推奨分野'] if r['推奨分野'] != r['現在の分野'] else '', 'AIの見立て（参考）': view}

    theme = {}
    for f in (ROOT / 'content/problems').glob('*.json'):
        for p in json.load(open(f, encoding='utf-8')):
            theme[p['id']] = p['theme']
    fill = lambda rows: [{**r, 'テーマ': theme.get(r['問題ID'], '')} for r in rows]

    # 01：食い違い・確信度 高（既存）
    r1 = [row(r, AI_VIEW.get(r['問題ID'], '')) for r in aud if r['区分'] == '既存' and '要確認' in r['AI判定状態']]
    # 一つ抜きの予測は CSV の推奨単元に入っている
    write('classification-01.csv', fill(r1))

    rng = random.Random(SEED)
    # 02：分野の確認（公開中の院試類題）
    cand = [r for r in aud if r['区分'] == '類題' and r['公開状態'] == '公開' and '分野の確認' in r['AI判定状態']]
    by = collections.defaultdict(list)
    for r in cand:
        by[(r['現在の分野'], r['推奨分野'])].append(r)
    r2, pairs = [], []
    for k, v in sorted(by.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        pairs.append((k, len(v)))
        if len(v) >= MIN_PAIR:
            r2 += [row(r) for r in rng.sample(sorted(v, key=lambda r: r['問題ID']), PER_PAIR)]
    write('classification-02.csv', fill(r2))

    # 03：AI判定の単元候補（公開中の院試類題、確信度 高・中）
    cand = [r for r in aud if r['区分'] == '類題' and r['公開状態'] == '公開' and r['確信度'] in PER_FIELD]
    by = collections.defaultdict(list)
    for r in cand:
        by[(r['現在の分野'], r['確信度'])].append(r)
    r3 = []
    for (f, c), v in sorted(by.items()):
        r3 += [row(r) for r in rng.sample(sorted(v, key=lambda r: r['問題ID']), min(PER_FIELD[c], len(v)))]
    write('classification-03.csv', fill(r3))
    stats = {'01': len(r1), '02': len(r2), '02の分野の組': len(pairs), '02の抜き取り元の組（5問以上）': sum(1 for _, n in pairs if n >= MIN_PAIR),
             '02の対象全体': sum(n for _, n in pairs), '03': len(r3), '03の対象全体': len(cand),
             '03の分野数': len({f for f, _ in by})}
    (OUT / 'classification-sheets.json').write_text(json.dumps({'seed': SEED, 'stats': stats, 'pairs': [[a, b, n] for (a, b), n in pairs]},
                                                               ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == '__main__':
    main()
