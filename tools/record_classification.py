#!/usr/bin/env python3
"""単元分類の人手検証の結果を記録し、人が決めた単元の割り当てだけを content/syllabus.json に反映する。

AI の判定（docs/audit/euclea_classification_audit.csv・content/units_ai.json）は、このツールで人が記録するまで
確認済みにならない。記録は content/quality/classification.json に残り、各記録に「変更前の単元」を持つので元に戻せる
（--revert 問題ID）。

  python3 tools/record_classification.py 記入済み.csv            # 検査と、syllabus.json への変更の一覧（書きこまない）
  python3 tools/record_classification.py 記入済み.csv --write    # 誤りが無ければ記録・反映（そのあと build_app_data.py）
  python3 tools/record_classification.py --revert AL-02-015 --write   # 最後の記録の前の単元に戻す（戻したことも記録する）
  python3 tools/record_classification.py --check                 # 記録の形と、syllabus.json が記録と合うか（CI 用）

記入する CSV（docs/review/classification-*.csv）の列：
  問題ID … そのまま
  判定 … 次のどれか（空欄・未確認の行は飛ばす）
    既存の割り当てが正しい   … 単元は変えない（既存の問題だけ）
    AIの予測が正しい         … 「AIの予測」の単元にする（既存の問題は置き換え、院試類題は AI の候補を確定）
    既存の割り当てが誤り     … 「確定する単元」に書いた単元にする（既存の問題だけ）
    別の単元が正しい         … 「確定する単元」に書いた単元にする（院試類題）
    複数単元                 … 今の単元に「確定する単元」（空欄なら AI の予測）を足す
    単元の粒度が不適切       … 単元は変えない。「新しい単元の案」に、どう分ける・まとめるかを書く（必須）
    該当する単元が無い       … 単元は変えない（院試類題は未割り当てのまま）。「新しい単元の案」が必須
    分野が誤り               … 単元は変えない。「正しい分野」が必須（分野の変更は問題データの変更なので、ここでは記録だけ）
    どちらも妥当でない       … 単元は変えない。分類体系の見直しの候補として、メモが必須
  確定する単元 … 単元 ID を空白区切り（例 AL-09.u08 AL-09.u16）。単元表にある ID だけ
  新しい単元の案・正しい分野 … 上のとおり
  確認者・確認日 … ハンドル名（公開データに入る）・YYYY-MM-DD
  メモ … 任意（上の必須の場合を除く）
"""
import argparse, csv, datetime, io, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
REC = ROOT / 'content/quality/classification.json'
SYL = ROOT / 'content/syllabus.json'
UAI = ROOT / 'content/units_ai.json'
SCHEMA = 'euclea.classification.human/1'

DECISIONS = {
    '既存の割り当てが正しい': 'keep', 'AIの予測が正しい': 'ai', '既存の割り当てが誤り': 'fix', '別の単元が正しい': 'fix',
    '複数単元': 'multi', '単元の粒度が不適切': 'grain', '該当する単元が無い': 'nounit', '分野が誤り': 'field', 'どちらも妥当でない': 'system',
}
CHANGES = {'ai', 'fix', 'multi'}          # 単元の割り当てを変える判定
NEED = ['問題ID', '判定', '確認者', '確認日']


def load(p, default=None):
    return json.load(open(p, encoding='utf-8')) if p.exists() else default


def human_units(syl):
    m = {}
    for f in syl['fields']:
        for u in f['units']:
            for pid in u['problems']:
                m.setdefault(pid, []).append(u['id'])
    return m


def read_csv(text):
    rows = list(csv.DictReader(io.StringIO(text.lstrip('﻿'))))
    if not rows:
        return [], ['行がない']
    miss = [c for c in NEED if c not in rows[0]]
    return rows, ([f'列 {"・".join(miss)} がない'] if miss else [])


def plan(rows, probs, syl, uai):
    """(記録, 誤り)。記録には変更前・変更後の単元を入れる"""
    units = {u['id'] for f in syl['fields'] for u in f['units']}
    fields = {f['field'] for f in syl['fields']}
    cur = human_units(syl)
    ai = (uai or {}).get('candidates', {})
    out, errs, seen = [], [], set()
    for n, r in enumerate(rows, 2):
        g = lambda k: (r.get(k) or '').strip()
        pid, dec = g('問題ID'), g('判定')
        if not pid or dec in ('', '未確認'):
            continue
        where = f'{n}行目（{pid}）：'
        if pid not in probs:
            errs.append(where + '問題が無い'); continue
        if pid in seen:
            errs.append(where + '同じ問題が2回ある'); continue
        seen.add(pid)
        if dec not in DECISIONS:
            errs.append(where + f'判定「{dec}」は使えない（{"／".join(DECISIONS)}）'); continue
        code = DECISIONS[dec]
        who, at = g('確認者'), g('確認日')
        errs += [where + e for e in RS.reviewer_errors(who)]
        if not RS.valid_date(at):
            errs.append(where + f'確認日「{at}」が YYYY-MM-DD の実在する日付でない')
        elif datetime.date.fromisoformat(at) > datetime.date.today():
            errs.append(where + '確認日が未来')
        before = cur.get(pid, [])
        given = g('確定する単元').split()
        bad = [u for u in given if u not in units]
        if bad:
            errs.append(where + f'単元 {" ".join(bad)} は単元表に無い'); continue
        # AI の予測：院試類題は units_ai.json の候補、既存の問題は CSV の「AIの予測」列
        ai_units = [c['u'] for c in ai.get(pid, [])] or g('AIの予測').split()
        after = list(before)
        if code == 'keep':
            if not before:
                errs.append(where + '人の割り当てが無い問題に「既存の割り当てが正しい」は使えない'); continue
        elif code == 'ai':
            if not ai_units:
                errs.append(where + 'AI の予測が無い'); continue
            after = list(dict.fromkeys(ai_units))
        elif code == 'fix':
            if dec == '既存の割り当てが誤り' and not before:
                errs.append(where + '人の割り当てが無い問題は「別の単元が正しい」を使う'); continue
            if not given:
                errs.append(where + '「確定する単元」が要る'); continue
            if set(given) == set(before):
                errs.append(where + '「確定する単元」が今の割り当てと同じ'); continue
            after = list(dict.fromkeys(given))
        elif code == 'multi':
            add = given or ai_units
            after = list(dict.fromkeys(before + add))
            if len(after) < 2:
                errs.append(where + '複数単元にするには 2つ以上の単元が要る（「確定する単元」に書く）'); continue
        elif code in ('grain', 'nounit') and not g('新しい単元の案'):
            errs.append(where + '「新しい単元の案」が要る'); continue
        elif code == 'field':
            if g('正しい分野') not in fields:
                errs.append(where + f'「正しい分野」（{g("正しい分野") or "空欄"}）が分野の一覧に無い'); continue
        elif code == 'system' and not g('メモ'):
            errs.append(where + 'メモ（体系のどこを見直すか）が要る'); continue
        rec = {'id': pid, 'decision': dec, 'before': before, 'after': after if code in CHANGES else before, 'by': who, 'at': at}
        for k, col in (('newUnit', '新しい単元の案'), ('field', '正しい分野'), ('note', 'メモ')):
            if g(col):
                rec[k] = g(col)
        if code in CHANGES and set(rec['after']) == set(before):
            errs.append(where + '単元が変わらない（判定を見直す）'); continue
        out.append(rec)
    return out, errs


def apply(syl, uai, recs):
    """syllabus.json の problems を記録どおりに直す。院試類題で人が割り当てた問題は AI の候補から外す"""
    where = {u['id']: u for f in syl['fields'] for u in f['units']}
    for r in recs:
        for u in set(r['before']) - set(r['after']):
            where[u]['problems'] = [x for x in where[u]['problems'] if x != r['id']]
        for u in r['after']:
            if r['id'] not in where[u]['problems']:
                where[u]['problems'].append(r['id'])
        if uai and r['after'] and r['id'] in uai.get('candidates', {}):
            del uai['candidates'][r['id']]


def save(p, d):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def check():
    """記録の形と、記録で決めた単元が今の syllabus.json と合うか（記録のあとに手で崩していないか）"""
    doc = load(REC)
    if doc is None:
        print('単元分類の人手検証の記録はまだ無い'); return 0
    errs = []
    if doc.get('schema') != SCHEMA:
        errs.append('schema が違う')
    probs = set(RS.load_problems())
    syl = load(SYL); cur = human_units(syl)
    units = {u['id'] for f in syl['fields'] for u in f['units']}
    last = {}
    for i, r in enumerate(doc.get('records', [])):
        if r.get('decision') not in DECISIONS and r.get('decision') != '取り消し':
            errs.append(f'{i}: 判定 {r.get("decision")}')
        if r.get('id') not in probs:
            errs.append(f'{i}: 問題 {r.get("id")} が無い')
        if not RS.valid_date(r.get('at', '')) or RS.reviewer_errors(r.get('by', '')):
            errs.append(f'{i}: 確認者・確認日')
        for u in r.get('before', []) + r.get('after', []):
            if u not in units:
                errs.append(f'{i}: 単元 {u} が無い')
        last[r.get('id')] = r
    for pid, r in last.items():
        if set(cur.get(pid, [])) != set(r.get('after', [])):
            errs.append(f'{pid}：syllabus.json の単元 {cur.get(pid, [])} が最後の記録 {r.get("after")} と違う')
    if errs:
        print('\n'.join(errs[:20])); return 1
    n = len(doc.get('records', []))
    print(f'単元分類の人手検証の記録 {n}件（{len(last)}問）：形と syllabus.json との一致に問題なし')
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('csv', nargs='?'); ap.add_argument('--write', action='store_true'); ap.add_argument('--check', action='store_true')
    ap.add_argument('--revert'); ap.add_argument('--by'); ap.add_argument('--at')
    a = ap.parse_args(argv)
    if a.check:
        return check()
    probs = RS.load_problems()
    syl, uai = load(SYL), load(UAI)
    doc = load(REC) or {'schema': SCHEMA, 'note': '単元分類の人手検証の記録（tools/record_classification.py）。before は記録する前の人の割り当て（元に戻すため）。AI の判定はここに入らない。', 'records': []}
    if a.revert:
        prev = [r for r in doc['records'] if r['id'] == a.revert]
        if not prev:
            print(f'{a.revert} の記録が無い'); return 1
        if not a.by or not RS.valid_date(a.at or ''):
            print('--by（確認者）と --at（YYYY-MM-DD）が要る'); return 1
        r = prev[-1]
        recs = [{'id': a.revert, 'decision': '取り消し', 'before': r['after'], 'after': r['before'], 'by': a.by, 'at': a.at, 'note': f'{r["at"]} の「{r["decision"]}」を取り消す'}]
    else:
        if not a.csv:
            ap.error('記入済みの CSV が要る')
        rows, errs = read_csv(Path(a.csv).read_text(encoding='utf-8'))
        if errs:
            print('\n'.join(errs)); return 1
        recs, errs = plan(rows, probs, syl, uai)
        if errs:
            print('誤り（記録しない）：'); print('\n'.join('  ' + e for e in errs)); return 1
    changed = [r for r in recs if set(r['before']) != set(r['after'])]
    print(f'記録 {len(recs)}件（単元が変わる {len(changed)}問）')
    for r in changed:
        print(f'  {r["id"]}：{" ".join(r["before"]) or "未割り当て"} → {" ".join(r["after"]) or "未割り当て"}（{r["decision"]}）')
    for r in recs:
        if r['decision'] in ('単元の粒度が不適切', '該当する単元が無い', '分野が誤り', 'どちらも妥当でない'):
            print(f'  {r["id"]}：{r["decision"]}（単元は変えない）{r.get("newUnit") or r.get("field") or r.get("note", "")}')
    if not a.write:
        print('（検査だけ。--write で記録・反映）'); return 0
    apply(syl, uai, recs)
    doc['records'] += recs
    save(REC, doc); save(SYL, syl)
    if uai:
        UAI.write_text(json.dumps(uai, ensure_ascii=False, indent=0, separators=(',', ':')) + '\n', encoding='utf-8')
    print('記録しました。python3 tools/build_app_data.py でアプリに反映してください')
    return check()


if __name__ == '__main__':
    sys.exit(main())
