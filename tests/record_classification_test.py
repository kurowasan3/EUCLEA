"""tools/record_classification.py（単元分類の人手検証の記録）の単体テスト。実データのファイルは書きかえない。"""
import copy, csv, io, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
import record_classification as R

n = bad = 0
def ok(name, cond):
    global n, bad
    n += 1
    if not cond:
        bad += 1; print('NG', name)

syl = {'fields': [
    {'field': 'AL-09', 'units': [{'id': 'AL-09.u08', 'name': '半直積', 'problems': ['E1']}, {'id': 'AL-09.u16', 'name': 'シロー', 'problems': []}]},
    {'field': 'AL-10', 'units': [{'id': 'AL-10.u01', 'name': '環', 'problems': []}, {'id': 'AL-10.u02', 'name': 'イデアル', 'problems': []}]},
]}
uai = {'candidates': {'A1': [{'u': 'AL-10.u01', 'c': '高'}], 'A2': [{'u': 'AL-10.u02', 'c': '中'}]}}
probs = {'E1': {}, 'A1': {}, 'A2': {}, 'A3': {}}
H = ['問題ID', '判定', '確定する単元', '新しい単元の案', '正しい分野', 'AIの予測', '確認者', '確認日', 'メモ']

def run(rows):
    buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=H); w.writeheader()
    for r in rows:
        w.writerow({**{k: '' for k in H}, '確認者': 'mitoka', '確認日': '2026-12-16', **r})
    rs, e = R.read_csv(buf.getvalue())
    return R.plan(rs, probs, syl, uai)

recs, errs = run([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}])
ok('既存が正しい：単元は変えない', not errs and recs[0]['after'] == ['AL-09.u08'] == recs[0]['before'])
recs, errs = run([{'問題ID': 'E1', '判定': 'AIの予測が正しい', 'AIの予測': 'AL-09.u16'}])
ok('AI が正しい（既存）：置き換え', not errs and recs[0]['after'] == ['AL-09.u16'] and recs[0]['before'] == ['AL-09.u08'])
recs, errs = run([{'問題ID': 'E1', '判定': '複数単元', 'AIの予測': 'AL-09.u16'}])
ok('複数単元：AI の予測を足す', not errs and recs[0]['after'] == ['AL-09.u08', 'AL-09.u16'])
recs, errs = run([{'問題ID': 'A1', '判定': 'AIの予測が正しい'}])
ok('AI が正しい（院試類題）：units_ai の候補を確定', not errs and recs[0]['after'] == ['AL-10.u01'] and recs[0]['before'] == [])
recs, errs = run([{'問題ID': 'A2', '判定': '別の単元が正しい', '確定する単元': 'AL-10.u01'}])
ok('別の単元が正しい', not errs and recs[0]['after'] == ['AL-10.u01'])
recs, errs = run([{'問題ID': 'A3', '判定': '該当する単元が無い', '新しい単元の案': '代数曲線の種数'}])
ok('該当する単元が無い：未割り当てのまま、案を残す', not errs and recs[0]['after'] == [] and recs[0]['newUnit'] == '代数曲線の種数')
recs, errs = run([{'問題ID': 'A3', '判定': '分野が誤り', '正しい分野': 'AL-09'}])
ok('分野が誤り：記録だけ', not errs and recs[0]['field'] == 'AL-09' and recs[0]['after'] == [])
recs, errs = run([{'問題ID': 'E1', '判定': '未確認'}, {'問題ID': 'A1', '判定': ''}])
ok('未確認・空欄は飛ばす', not errs and not recs)

for rows, why in [
    ([{'問題ID': 'A1', '判定': '既存の割り当てが正しい'}], '人の割り当てが無い問題に「既存が正しい」'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが誤り'}], '確定する単元が無い'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが誤り', '確定する単元': 'AL-09.u08'}], '今と同じ単元'),
    ([{'問題ID': 'E1', '判定': '複数単元'}], '足す単元が無い（AI の予測も無い）'),
    ([{'問題ID': 'E1', '判定': '単元の粒度が不適切'}], '新しい単元の案が無い'),
    ([{'問題ID': 'A3', '判定': '分野が誤り', '正しい分野': 'XX-99'}], '分野が一覧に無い'),
    ([{'問題ID': 'E1', '判定': 'どちらも妥当でない'}], 'メモが無い'),
    ([{'問題ID': 'E1', '判定': 'たぶん正しい'}], '使えない判定'),
    ([{'問題ID': 'E1', '判定': '別の単元が正しい', '確定する単元': 'AL-99.u01'}], '単元表に無い単元'),
    ([{'問題ID': 'Z9', '判定': 'AIの予測が正しい'}], '問題が無い'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認日': '2026-02-30'}], '実在しない日付'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認日': '2999-01-01'}], '未来の日付'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': 'a@b.jp'}], '確認者にメールアドレス'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}, {'問題ID': 'E1', '判定': '複数単元', 'AIの予測': 'AL-09.u16'}], '同じ問題が2回'),
]:
    recs, errs = run(rows)
    ok(f'誤りを検出：{why}', errs)

# 反映：syllabus.json と units_ai.json（コピーで）
s2, u2 = copy.deepcopy(syl), copy.deepcopy(uai)
recs, _ = run([{'問題ID': 'E1', '判定': 'AIの予測が正しい', 'AIの予測': 'AL-09.u16'}, {'問題ID': 'A1', '判定': 'AIの予測が正しい'}, {'問題ID': 'A3', '判定': '該当する単元が無い', '新しい単元の案': 'x'}])
R.apply(s2, u2, recs)
cur = R.human_units(s2)
ok('反映：既存を置き換え', cur.get('E1') == ['AL-09.u16'])
ok('反映：院試類題を割り当て、AI の候補から外す', cur.get('A1') == ['AL-10.u01'] and 'A1' not in u2['candidates'] and 'A2' in u2['candidates'])
ok('反映：該当なしは割り当てない', 'A3' not in cur)
# 取り消し（before と after を入れ替えた記録）で元に戻る
R.apply(s2, u2, [{'id': 'E1', 'before': ['AL-09.u16'], 'after': ['AL-09.u08']}])
ok('取り消しで元の単元に戻る', R.human_units(s2).get('E1') == ['AL-09.u08'])
ok('元の syllabus は変えていない', R.human_units(syl).get('E1') == ['AL-09.u08'])

# 実データの記録の検査（記録が無ければそのまま通る）
ok('記録の検査', R.check() == 0)

# 確認シート：判定の欄は空、AI の見立ては 01 だけ、単元 ID は単元表にある
units = {u['id'] for f in json.load(open(R.SYL, encoding='utf-8'))['fields'] for u in f['units']}
for name in ('classification-01.csv', 'classification-02.csv', 'classification-03.csv'):
    rows = list(csv.DictReader(open(R.ROOT / 'docs/review' / name, encoding='utf-8-sig')))
    ok(f'{name}：行がある', rows)
    ok(f'{name}：判定・確認者は空欄（AI が埋めていない）', all(not r['判定'] and not r['確認者'] and not r['確定する単元'] for r in rows))
    ok(f'{name}：AI の予測は単元表にある', all(u in units for r in rows for u in r['AIの予測'].split()))
    ok(f'{name}：AI の見立ては 01 だけ', all(bool(r['AIの見立て（参考）']) == (name == 'classification-01.csv') for r in rows))

print(f'{n - bad}/{n} 件 OK')
sys.exit(1 if bad else 0)
