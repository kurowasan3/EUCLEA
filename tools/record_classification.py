#!/usr/bin/env python3
"""単元分類の人手検証の結果を記録し、人が決めた単元の割り当てだけを content/syllabus.json に反映する。

AI の判定（docs/audit/euclea_classification_audit.csv・content/units_ai.json）は、このツールで人が記録するまで
確認済みにならない。AI の候補だけでは単元は変わらない（人の第1段の判定・判断理由・確認者・確認日が要る）。

確認は2段階（docs/review/CLASSIFICATION_GUIDE.md）：
  第1段 … AI も既存の分類も問題 ID も見ずに、問題文から分野と単元を選び、理由を書く（classification-0N-blind.csv）
  第2段 … tools/classification_sheets.py --compare で AI の予測を並べ、最終判定と判断理由を書く → このツールで記録
記録（content/quality/classification.json）には、変更前の人の割り当て・第1段の判定・その時点の AI の候補・最終判定・
判断理由・確認者・確認日が残る。AI を見て判断を変えたかどうか（changedAfterAI）も残る。記録は追記だけで、消さない。

  python3 tools/record_classification.py 第2段.csv                 # 検査と変更の一覧だけ（ファイルは一切変えない）
  python3 tools/record_classification.py 第2段.csv --write         # 誤りが無ければ記録・反映（そのあと build_app_data.py）
  python3 tools/record_classification.py 第2段.csv --write --update  # すでに記録のある問題を判定し直す（前の記録は残る）
  python3 tools/record_classification.py --revert 問題ID --by 確認者 --at 日付 --reason 理由 --write   # 最後の記録の前の単元に戻す
  python3 tools/record_classification.py --check                    # 記録の形と、syllabus.json が記録と合うか（CI 用）

判定（「判定」列。空欄・未確認の行は飛ばす）：
  既存の割り当てが正しい … 単元は変えない（既存の問題だけ）
  AIの予測が正しい       … 「AIの予測」の単元にする（既存の問題は置き換え、院試類題は AI の候補を確定）
  既存の割り当てが誤り   … 「確定する単元」にする（既存の問題だけ）
  別の単元が正しい       … 「確定する単元」にする（院試類題）
  複数単元               … 今の単元に「確定する単元」（空欄なら AI の予測）を足す
  単元の粒度が不適切     … 単元は変えない。「新しい単元の案」が必須
  該当する単元が無い     … 単元は変えない。「新しい単元の案」が必須
  分野が誤り             … 単元は変えない。「正しい分野」が必須（分野の変更は問題データの変更なので、ここでは記録だけ）
  どちらも妥当でない     … 単元は変えない。メモが必須（体系のどこを見直すか）
"""
import argparse, datetime, hashlib, csv, io, json, re, sys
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
NEED = ['問題ID', '判定', '判断理由', '確認者', '確認日', '人の判定（AIを見る前）の単元', '人の判定（AIを見る前）の分野', '人の判定（AIを見る前）の理由']
# 人の判定として記録できない確認者名（AI・試験用の名義で記録しないため）
RESERVED = re.compile(r'^(ai|claude|gpt|chatgpt|bot|auto|dry ?run|test|テスト|自動|ＡＩ)\b|ai判定|dryrun', re.I)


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
    return rows, ([f'列 {"・".join(miss)} がない（第2段のシートを使う：tools/classification_sheets.py --compare）'] if miss else [])


def reviewer_errors(who):
    if not who:
        return ['確認者が空']
    if RESERVED.search(who.strip()):
        return [f'確認者「{who}」は人の判定として記録できない名前（AI・試験用の名義）']
    return RS.reviewer_errors(who)


def plan(rows, probs, syl, uai, doc=None, update=False, today=None):
    """(記録, 誤り)。誤りが1つでもあれば何も記録しない"""
    today = today or datetime.date.today()
    units = {u['id'] for f in syl['fields'] for u in f['units']}
    fields = {f['field'] for f in syl['fields']}
    cur = human_units(syl)
    ai = (uai or {}).get('candidates', {})
    recorded = {r['id']: i for i, r in enumerate((doc or {}).get('records', []))}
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
        if pid in recorded and not update:
            errs.append(where + 'すでに記録がある（判定し直すときは --update。前の記録は残る）'); continue
        if dec not in DECISIONS:
            errs.append(where + f'判定「{dec}」は使えない（{"／".join(DECISIONS)}）'); continue
        code = DECISIONS[dec]
        who, at = g('確認者'), g('確認日')
        errs += [where + e for e in reviewer_errors(who)]
        if not at:
            errs.append(where + '確認日が空')
        elif not RS.valid_date(at):
            errs.append(where + f'確認日「{at}」が YYYY-MM-DD の実在する日付でない')
        elif datetime.date.fromisoformat(at) > today:
            errs.append(where + '確認日が未来')
        if not g('判断理由'):
            errs.append(where + '判断理由が空')
        # 第1段（AI を見る前）の判定：単元か分野のどちらかと理由
        b_units, b_field, b_reason = g('人の判定（AIを見る前）の単元').split(), g('人の判定（AIを見る前）の分野'), g('人の判定（AIを見る前）の理由')
        if not (b_units or b_field):
            errs.append(where + 'AI を見る前の判定（単元か分野）が無い。AI の候補だけでは記録しない')
        if not b_reason:
            errs.append(where + 'AI を見る前の判定の理由が空')
        if [u for u in b_units if u not in units]:
            errs.append(where + f'AI を見る前の単元 {" ".join(u for u in b_units if u not in units)} が単元表に無い')
        if b_field and b_field not in fields:
            errs.append(where + f'AI を見る前の分野 {b_field} が分野の一覧に無い')
        before = cur.get(pid, [])
        given = g('確定する単元').split()
        bad = [u for u in given if u not in units]
        if bad:
            errs.append(where + f'単元 {" ".join(bad)} は単元表に無い'); continue
        ai_units = [c['u'] for c in ai.get(pid, [])] or g('AIの予測').split()
        if [u for u in ai_units if u not in units]:
            errs.append(where + 'AI の予測の単元が単元表に無い'); continue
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
            after = list(dict.fromkeys(before + (given or ai_units)))
            if len(after) < 2:
                errs.append(where + '複数単元にするには 2つ以上の単元が要る（「確定する単元」に書く）'); continue
        elif code in ('grain', 'nounit') and not g('新しい単元の案'):
            errs.append(where + '「新しい単元の案」が要る'); continue
        elif code == 'field' and g('正しい分野') not in fields:
            errs.append(where + f'「正しい分野」（{g("正しい分野") or "空欄"}）が分野の一覧に無い'); continue
        elif code == 'system' and not g('メモ'):
            errs.append(where + 'メモ（体系のどこを見直すか）が要る'); continue
        after = after if code in CHANGES else before
        if code in CHANGES and set(after) == set(before):
            errs.append(where + '単元が変わらない（判定を見直す）'); continue
        rec = {'id': pid, 'decision': dec, 'before': before, 'after': after,
               'blind': {'units': b_units, **({'field': b_field} if b_field else {}), 'reason': b_reason},
               'ai': {'units': ai_units, **({'field': g('AIが推す分野')} if g('AIが推す分野') else {})},
               'reason': g('判断理由'),
               'changedAfterAI': changed_after_ai(code, after, b_units, b_field, g('正しい分野')),
               'by': who, 'at': at}
        for k, col in (('newUnit', '新しい単元の案'), ('field', '正しい分野'), ('note', 'メモ')):
            if g(col):
                rec[k] = g(col)
        if pid in recorded:
            rec['supersedes'] = recorded[pid]     # 前の記録の番号（records の添字）。前の記録は消さない
        out.append(rec)
    return out, errs


def changed_after_ai(code, after, b_units, b_field, final_field):
    """AI を見たあとの最終判定が、AI を見る前の判定と違うか（比べられないときは None）"""
    if code == 'field':
        return b_field != final_field
    if code == 'nounit':
        return bool(b_units)            # 見る前は単元を選んだのに、最終は該当なし
    if code in ('grain', 'system'):
        return None
    return set(after) != set(b_units) if b_units else None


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


def history(doc, pid):
    """その問題の記録の履歴（古い順）"""
    return [r for r in doc.get('records', []) if r['id'] == pid]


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
        tag = f'{i}（{r.get("id")}）'
        if r.get('decision') not in DECISIONS and r.get('decision') != '取り消し':
            errs.append(f'{tag}: 判定 {r.get("decision")}')
        if r.get('id') not in probs:
            errs.append(f'{tag}: 問題が無い')
        if not RS.valid_date(r.get('at', '')) or reviewer_errors(r.get('by', '')):
            errs.append(f'{tag}: 確認者・確認日')
        if not r.get('reason'):
            errs.append(f'{tag}: 判断理由が無い')
        if r.get('decision') != '取り消し' and not (r.get('blind', {}).get('units') or r.get('blind', {}).get('field')):
            errs.append(f'{tag}: AI を見る前の判定が無い')
        for u in r.get('before', []) + r.get('after', []):
            if u not in units:
                errs.append(f'{tag}: 単元 {u} が無い')
        if r.get('id') in last and r.get('supersedes') is None and r.get('decision') != '取り消し':
            errs.append(f'{tag}: 同じ問題の2つ目の記録なのに supersedes が無い')
        if set(r.get('before', [])) != set(last[r['id']]['after']) if r.get('id') in last else False:
            errs.append(f'{tag}: before が前の記録の after と違う（記録の外で単元が変えられた）')
        last[r.get('id')] = r
    for pid, r in last.items():
        if set(cur.get(pid, [])) != set(r.get('after', [])):
            errs.append(f'{pid}：syllabus.json の単元 {cur.get(pid, [])} が最後の記録 {r.get("after")} と違う')
    if errs:
        print('\n'.join(errs[:20])); return 1
    print(f'単元分類の人手検証の記録 {len(doc.get("records", []))}件（{len(last)}問）：形・履歴・syllabus.json との一致に問題なし')
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('csv', nargs='?'); ap.add_argument('--write', action='store_true'); ap.add_argument('--check', action='store_true')
    ap.add_argument('--update', action='store_true'); ap.add_argument('--revert'); ap.add_argument('--by'); ap.add_argument('--at'); ap.add_argument('--reason')
    a = ap.parse_args(argv)
    if a.check:
        return check()
    probs = RS.load_problems()
    syl, uai = load(SYL), load(UAI)
    doc = load(REC) or {'schema': SCHEMA, 'note': '単元分類の人手検証の記録（tools/record_classification.py）。追記だけで消さない。before＝記録する前の人の割り当て、blind＝AI を見る前の人の判定、ai＝その時点の AI の候補（参考）、changedAfterAI＝AI を見て判断を変えたか、supersedes＝判定し直した前の記録の番号。', 'records': []}
    if a.revert:
        prev = history(doc, a.revert)
        if not prev:
            print(f'{a.revert} の記録が無い'); return 1
        errs = reviewer_errors(a.by or '') + ([] if RS.valid_date(a.at or '') else ['--at（YYYY-MM-DD）が要る']) + ([] if a.reason else ['--reason（取り消す理由）が要る'])
        if errs:
            print('\n'.join(errs)); return 1
        r = prev[-1]
        recs = [{'id': a.revert, 'decision': '取り消し', 'before': r['after'], 'after': r['before'], 'by': a.by, 'at': a.at,
                 'reason': a.reason, 'supersedes': doc['records'].index(r), 'note': f'{r["at"]} の「{r["decision"]}」（{r["by"]}）を取り消す'}]
    else:
        if not a.csv:
            ap.error('記入済みの第2段の CSV が要る')
        rows, errs = read_csv(Path(a.csv).read_text(encoding='utf-8'))
        if errs:
            print('\n'.join(errs)); return 1
        recs, errs = plan(rows, probs, syl, uai, doc, update=a.update)
        if errs:
            print('誤り（記録しない）：'); print('\n'.join('  ' + e for e in errs)); return 1
    changed = [r for r in recs if set(r['before']) != set(r['after'])]
    print(f'記録 {len(recs)}件（単元が変わる {len(changed)}問、AI を見て判断を変えた {sum(1 for r in recs if r.get("changedAfterAI"))}問）')
    for r in changed:
        print(f'  {r["id"]}：{" ".join(r["before"]) or "未割り当て"} → {" ".join(r["after"]) or "未割り当て"}（{r["decision"]}）')
    for r in recs:
        if r['decision'] in ('単元の粒度が不適切', '該当する単元が無い', '分野が誤り', 'どちらも妥当でない'):
            print(f'  {r["id"]}：{r["decision"]}（単元は変えない）{r.get("newUnit") or r.get("field") or r.get("note", "")}')
    if not a.write:
        print('（検査だけ。ファイルは変えていない。--write で記録・反映）'); return 0
    apply(syl, uai, recs)
    doc['records'] += recs
    save(REC, doc); save(SYL, syl)
    if uai:
        UAI.write_text(json.dumps(uai, ensure_ascii=False, indent=0, separators=(',', ':')) + '\n', encoding='utf-8')
    print('記録しました。python3 tools/build_app_data.py でアプリに反映してください')
    return check()


if __name__ == '__main__':
    sys.exit(main())
