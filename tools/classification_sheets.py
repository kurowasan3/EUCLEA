#!/usr/bin/env python3
"""単元分類の人手検証（EUCLEA Phase 2）の確認シートを作る。2段階で、人の判断が AI に引きずられないようにする。

第1段（AI も既存の分類も見ない）：docs/review/classification-0N-blind.csv
  問題 ID・今の分野・今の単元・AI の予測・確信度・AI が推す分野・AI の見立てを一切入れない。整理番号で問題を指し、
  テーマ・問題文・答えを載せる。人が問題を読み、単元の一覧（classification-units.csv）から分野と単元を選び、理由を書く。
第2段（AI と比べる）：python3 tools/classification_sheets.py --compare 記入済みの第1段.csv
  整理番号を問題 ID に戻し、第1段の判断に、今の分野・単元と AI の予測を並べたシートを作る。人が最終判定・判断理由を書き、tools/record_classification.py で記録する。
  第1段の判断は記録に残り、AI を見て判断を変えたかどうかが分かる。

対象：
  01 … 既存の割り当てと AI の予測が食い違い、AI の確信度が高い既存の問題（全件。無作為標本ではない）
  02 … 同じコースの別の分野の単元のほうがずっと近い院試類題（分野の組ごとに 2問）
  03 … AI判定の単元候補（院試類題。分野ごとに 高 3問・中 2問）
抜き取りと整理番号の並びは乱数の種で決まる（SEED）。選び方そのものは AI の判定にもとづくので、「AI と食い違いがある問題だ」ということは第1段でも分かる（避けられない）。
問題文で検索すれば問題 ID は分かるが、第1段を書き終えるまで調べない（手引きに書く）。

  python3 tools/classification_sheets.py                    # 第1段のシートと、第2段の材料（AI 側、classification-ai.json）
  python3 tools/classification_sheets.py --compare 01.csv  # 第2段のシートを標準出力に
"""
import argparse, csv, collections, io, json, random, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs/review'
SEED = 20261216
PER_PAIR, MIN_PAIR = 2, 5          # 02：問題が5問以上ある分野の組から 2問ずつ（組ごとの傾向を見る。気になる組は増やす）
PER_FIELD = {'高': 3, '中': 2}      # 03：分野ごとに 高 3問・中 2問

# 第1段：問題 ID（接頭辞が分野を示す）・分野・今の単元・AI の情報を出さない。整理番号で問題を指し、問題文と答えを載せる
BLIND = ['整理番号', 'テーマ', '問題文', '答え',
         '人の判定（AIを見る前）の分野', '人の判定（AIを見る前）の単元', '人の判定（AIを見る前）の理由', '確認者', '確認日']
JUDGE = ['人の判定（AIを見る前）の単元', '人の判定（AIを見る前）の分野', '人の判定（AIを見る前）の理由']
# 第2段：ここで初めて問題 ID・今の分野と単元・AI の予測を出す
COMPARE = ['整理番号', '問題ID', '区分', '分野', 'テーマ', '現在の単元', '現在の単元名'] + JUDGE + [
    'AIの予測', 'AIの予測の単元名', '参考：上位3候補', '確信度', 'AIが推す分野', 'AIの見立て（参考）',
    '判定', '確定する単元', '新しい単元の案', '正しい分野', '判断理由', '確認者', '確認日', 'メモ']

# 01 の 16問：AI が問題文と単元名を読んで付けた参考意見（判定ではない）。第2段のシートにだけ出す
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


def csv_text(head, rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=head, lineterminator='\n', extrasaction='ignore')
    w.writeheader()
    for r in rows:
        w.writerow({**{k: '' for k in head}, **r})
    return '﻿' + buf.getvalue()    # Excel で文字化けしないよう BOM つき


def select():
    """(シート名 → 問題の行 [AI 側の情報つき], 集計)"""
    aud = list(csv.DictReader(open(ROOT / 'docs/audit/euclea_classification_audit.csv', encoding='utf-8')))
    syl = load('content/syllabus.json')
    uname = {u['id']: u['name'] for f in syl['fields'] for u in f['units']}
    names = lambda ids: ' / '.join(uname.get(u, u) for u in ids.split())
    theme, body = {}, {}
    for f in (ROOT / 'content/problems').glob('*.json'):
        for p in json.load(open(f, encoding='utf-8')):
            theme[p['id']] = p['theme']; body[p['id']] = (p['statement']['tex'], p['answer']['tex'])

    def row(r):
        ai_u = r['推奨単元'] or r['参考：上位3候補'].split()[0]
        cur = '' if r['現在の単元'] == '未割り当て' else r['現在の単元']
        return {'問題ID': r['問題ID'], '区分': r['区分'], '分野': r['現在の分野'], 'テーマ': theme.get(r['問題ID'], ''),
                '問題文': body[r['問題ID']][0], '答え': body[r['問題ID']][1],
                '現在の単元': cur, '現在の単元名': names(cur) if cur else '',
                'AIの予測': ai_u, 'AIの予測の単元名': names(ai_u),
                '参考：上位3候補': ' / '.join(f'{u} {uname.get(u, "")}' for u in r['参考：上位3候補'].split()), '確信度': r['確信度'],
                'AIが推す分野': r['推奨分野'] if r['推奨分野'] != r['現在の分野'] else '', 'AIの見立て（参考）': AI_VIEW.get(r['問題ID'], '')}

    rng = random.Random(SEED)
    s1 = [row(r) for r in aud if r['区分'] == '既存' and '要確認' in r['AI判定状態']]
    cand = [r for r in aud if r['区分'] == '類題' and r['公開状態'] == '公開' and '分野の確認' in r['AI判定状態']]
    by = collections.defaultdict(list)
    for r in cand:
        by[(r['現在の分野'], r['推奨分野'])].append(r)
    s2, pairs = [], []
    for k, v in sorted(by.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        pairs.append((k, len(v)))
        if len(v) >= MIN_PAIR:
            s2 += [row(r) for r in rng.sample(sorted(v, key=lambda r: r['問題ID']), PER_PAIR)]
    cand3 = [r for r in aud if r['区分'] == '類題' and r['公開状態'] == '公開' and r['確信度'] in PER_FIELD]
    by3 = collections.defaultdict(list)
    for r in cand3:
        by3[(r['現在の分野'], r['確信度'])].append(r)
    s3 = []
    for (f, c), v in sorted(by3.items()):
        s3 += [row(r) for r in rng.sample(sorted(v, key=lambda r: r['問題ID']), min(PER_FIELD[c], len(v)))]
    stats = {'01': len(s1), '02': len(s2), '02の分野の組': len(pairs), '02の抜き取り元の組（5問以上）': sum(1 for _, n in pairs if n >= MIN_PAIR),
             '02の対象全体': sum(n for _, n in pairs), '03': len(s3), '03の対象全体': len(cand3), '03の分野数': len({f for f, _ in by3})}
    # 整理番号：シートの中で並びを混ぜてから振る（02 で同じ分野の組が並ばないように）。乱数の種で決まる
    for k, rows in (('01', s1), ('02', s2), ('03', s3)):
        random.Random(f'{SEED}-{k}').shuffle(rows)
        for i, r in enumerate(rows, 1):
            r['整理番号'] = f'C{k}-{i:03d}'
    return {'01': s1, '02': s2, '03': s3}, stats, pairs


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--compare', help='記入済みの第1段のシート')
    a = ap.parse_args(argv)
    sheets, stats, pairs = select()
    byno = {r['整理番号']: r for rows in sheets.values() for r in rows}
    if a.compare:
        filled = list(csv.DictReader(io.StringIO(Path(a.compare).read_text(encoding='utf-8').lstrip('\ufeff'))))
        out, miss, unknown = [], [], []
        for r in filled:
            no = (r.get('整理番号') or '').strip()
            if not no:
                continue
            if no not in byno:
                unknown.append(no); continue
            if not (r.get('人の判定（AIを見る前）の単元', '').strip() or r.get('人の判定（AIを見る前）の分野', '').strip()):
                miss.append(no); continue
            out.append({**byno[no], **{k: r.get(k, '') for k in JUDGE + ['確認者', '確認日']}})
        if unknown:
            print(f'整理番号が今のシートに無い（シートを作り直した？）：{" ".join(unknown)}', file=sys.stderr); return 1
        if miss:
            print(f'第1段の判定（AI を見る前の単元か分野）が無い行は第2段に出さない：{" ".join(miss)}', file=sys.stderr)
        sys.stdout.write(csv_text(COMPARE, out))
        return 0
    # 単元の一覧（第1段で単元を選ぶため。問題の割り当ては載せない）
    syl = load('content/syllabus.json'); fname = {f['key']: f['name'] for f in load('content/taxonomy.json')['fields']}
    ref = [{'分野': f['field'], '分野名': fname.get(f['field'], ''), '単元': u['id'], '単元名': u['name']} for f in syl['fields'] for u in f['units']]
    (OUT / 'classification-units.csv').write_text(csv_text(['分野', '分野名', '単元', '単元名'], ref), encoding='utf-8')
    for k, rows in sheets.items():
        (OUT / f'classification-{k}-blind.csv').write_text(csv_text(BLIND, sorted(rows, key=lambda r: r['整理番号'])), encoding='utf-8')
        old = OUT / f'classification-{k}.csv'
        if old.exists():
            old.unlink()      # AI の予測を先に見せる旧形式のシートは置かない
    (OUT / 'classification-sheets.json').write_text(json.dumps({'seed': SEED, 'stats': stats, 'pairs': [[x, y, n] for (x, y), n in pairs]},
                                                               ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps(stats, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
