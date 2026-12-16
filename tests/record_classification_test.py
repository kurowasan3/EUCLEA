"""tools/record_classification.py（単元分類の人手検証の記録）の単体テスト。実データのファイルは書きかえない
（記録・反映の通しの試験は、一時フォルダのコピーで行う）。"""
import copy, csv, datetime, hashlib, io, json, shutil, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
import record_classification as R
import classification_sheets as CS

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
H = CS.COMPARE

def rows_csv(rows, base=None):
    buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=H, extrasaction='ignore'); w.writeheader()
    for r in rows:
        w.writerow({**{k: '' for k in H}, '確認者': 'mitoka', '確認日': '2026-12-16', '判断理由': '問題文を読んで判断',
                    '人の判定（AIを見る前）の単元': 'AL-09.u08', '人の判定（AIを見る前）の理由': 'AI を見る前の理由', **r})
    return buf.getvalue()

def run(rows, doc=None, update=False):
    rs, e = R.read_csv(rows_csv(rows))
    return R.plan(rs, probs, syl, uai, doc, update=update, today=datetime.date(2026, 12, 16))

# ---- 判定ごとの単元
recs, errs = run([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}])
ok('既存が正しい：単元は変えない・AI を見て変えていない', not errs and recs[0]['after'] == ['AL-09.u08'] == recs[0]['before'] and recs[0]['changedAfterAI'] is False)
recs, errs = run([{'問題ID': 'E1', '判定': 'AIの予測が正しい', 'AIの予測': 'AL-09.u16'}])
ok('AI が正しい（既存）：置き換え・AI を見て判断を変えたと記録', not errs and recs[0]['after'] == ['AL-09.u16'] and recs[0]['changedAfterAI'] is True
   and recs[0]['blind'] == {'units': ['AL-09.u08'], 'reason': 'AI を見る前の理由'} and recs[0]['ai']['units'] == ['AL-09.u16'])
recs, errs = run([{'問題ID': 'E1', '判定': '複数単元', 'AIの予測': 'AL-09.u16', '人の判定（AIを見る前）の単元': 'AL-09.u08 AL-09.u16'}])
ok('複数単元：AI の予測を足す（見る前の判断と同じ）', not errs and recs[0]['after'] == ['AL-09.u08', 'AL-09.u16'] and recs[0]['changedAfterAI'] is False)
recs, errs = run([{'問題ID': 'A1', '判定': 'AIの予測が正しい', '人の判定（AIを見る前）の単元': 'AL-10.u01'}])
ok('AI が正しい（院試類題）：units_ai の候補を確定', not errs and recs[0]['after'] == ['AL-10.u01'] and recs[0]['before'] == [])
recs, errs = run([{'問題ID': 'A2', '判定': '別の単元が正しい', '確定する単元': 'AL-10.u01', '人の判定（AIを見る前）の単元': 'AL-10.u01'}])
ok('別の単元が正しい', not errs and recs[0]['after'] == ['AL-10.u01'])
recs, errs = run([{'問題ID': 'A3', '判定': '該当する単元が無い', '新しい単元の案': '代数曲線の種数', '人の判定（AIを見る前）の単元': ''}])
ok('該当する単元が無い：見る前の判定が分野だけでも、単元か分野のどちらかが要る', errs)
recs, errs = run([{'問題ID': 'A3', '判定': '該当する単元が無い', '新しい単元の案': '代数曲線の種数', '人の判定（AIを見る前）の単元': '', '人の判定（AIを見る前）の分野': 'AL-10'}])
ok('該当する単元が無い：未割り当てのまま、案を残す', not errs and recs[0]['after'] == [] and recs[0]['newUnit'] == '代数曲線の種数')
recs, errs = run([{'問題ID': 'A3', '判定': '分野が誤り', '正しい分野': 'AL-09', '人の判定（AIを見る前）の単元': '', '人の判定（AIを見る前）の分野': 'AL-09'}])
ok('分野が誤り：記録だけ', not errs and recs[0]['field'] == 'AL-09' and recs[0]['after'] == [] and recs[0]['changedAfterAI'] is False)
recs, errs = run([{'問題ID': 'E1', '判定': '未確認'}, {'問題ID': 'A1', '判定': ''}])
ok('未確認・空欄は飛ばす', not errs and not recs)

# ---- 拒否する入力
for rows, why in [
    ([{'問題ID': 'Z9', '判定': 'AIの予測が正しい'}], '未知の問題 ID'),
    ([{'問題ID': 'E1', '判定': '別の単元が正しい', '確定する単元': 'AL-99.u01'}], '単元表に無い単元'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '人の判定（AIを見る前）の単元': 'XX-01.u01'}], 'AI を見る前の単元が単元表に無い'),
    ([{'問題ID': 'A3', '判定': '分野が誤り', '正しい分野': 'XX-99', '人の判定（AIを見る前）の分野': 'AL-09'}], '分野が一覧に無い'),
    ([{'問題ID': 'A3', '判定': '分野が誤り', '正しい分野': 'AL-09', '人の判定（AIを見る前）の単元': '', '人の判定（AIを見る前）の分野': 'XX-99'}], 'AI を見る前の分野が一覧に無い'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': ''}], '確認者が空'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認日': ''}], '確認日が空'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認日': '2026-02-30'}], '実在しない日付'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認日': '2026-12-17'}], '未来の日付'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': 'a@b.jp'}], '確認者にメールアドレス'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': 'dryrun'}], '確認者 dryrun（試験用の名義）'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': 'AI'}], '確認者 AI'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '確認者': 'Claude'}], '確認者 Claude'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい', '判断理由': ''}], '判断理由が空'),
    ([{'問題ID': 'A1', '判定': 'AIの予測が正しい', '人の判定（AIを見る前）の単元': ''}], 'AI の候補だけ（AI を見る前の判定が無い）では記録しない'),
    ([{'問題ID': 'A1', '判定': 'AIの予測が正しい', '人の判定（AIを見る前）の単元': 'AL-10.u01', '人の判定（AIを見る前）の理由': ''}], 'AI を見る前の理由が空'),
    ([{'問題ID': 'A1', '判定': '既存の割り当てが正しい'}], '人の割り当てが無い問題に「既存が正しい」'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが誤り'}], '確定する単元が無い'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが誤り', '確定する単元': 'AL-09.u08'}], '今と同じ単元'),
    ([{'問題ID': 'E1', '判定': '複数単元'}], '足す単元が無い'),
    ([{'問題ID': 'E1', '判定': '単元の粒度が不適切'}], '新しい単元の案が無い'),
    ([{'問題ID': 'E1', '判定': 'どちらも妥当でない'}], 'メモが無い'),
    ([{'問題ID': 'E1', '判定': 'たぶん正しい'}], '使えない判定'),
    ([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}, {'問題ID': 'E1', '判定': '既存の割り当てが正しい'}], '同じ CSV に同じ問題が2回'),
]:
    recs, errs = run(rows)
    ok(f'拒否：{why}', bool(errs))
rs, e = R.read_csv('問題ID,判定,確認者,確認日\nE1,既存の割り当てが正しい,mitoka,2026-12-16\n')
ok('第1段の列の無い CSV（AI を見る前の判定・判断理由が無い）は読まない', e)
recs, errs = run([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}], doc={'records': [{'id': 'E1'}]})
ok('すでに記録のある問題は --update なしでは拒否', errs and not recs)
recs, errs = run([{'問題ID': 'E1', '判定': '既存の割り当てが正しい'}], doc={'records': [{'id': 'A2'}, {'id': 'E1'}]}, update=True)
ok('--update：前の記録の番号を supersedes に残す', not errs and recs[0]['supersedes'] == 1)

# ---- 通し（一時フォルダ）：検査だけではファイルが一切変わらない／記録・判定し直し・取り消しの履歴
tmp = Path(tempfile.mkdtemp())
real = R.load(R.SYL)
pid = next(p for f in real['fields'] for u in f['units'] for p in u['problems'])
u0 = next(u['id'] for f in real['fields'] for u in f['units'] if pid in u['problems'])
fld = next(f for f in real['fields'] if any(u['id'] == u0 for u in f['units']))
u1 = next(u['id'] for u in fld['units'] if u['id'] != u0 and pid not in u['problems'])
shutil.copy(R.SYL, tmp / 'syllabus.json'); shutil.copy(R.UAI, tmp / 'units_ai.json')
R.SYL, R.UAI, R.REC = tmp / 'syllabus.json', tmp / 'units_ai.json', tmp / 'classification.json'
digest = lambda: {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in tmp.iterdir()}
def write_csv(rows, name):
    rs = rows_csv([{**r, '人の判定（AIを見る前）の単元': r.get('人の判定（AIを見る前）の単元', u0)} for r in rows])
    (tmp / name).write_text(rs, encoding='utf-8'); return str(tmp / name)
c1 = write_csv([{'問題ID': pid, '判定': '複数単元', '確定する単元': u1, '確認日': datetime.date.today().isoformat()}], 'a.csv')
before = digest()
ok('検査だけ：終了コード 0', R.main([c1]) == 0)
ok('検査だけ：ファイルが一切変わらない（記録ファイルも作らない）', digest() == before and not R.REC.exists())
ok('記録・反映', R.main([c1, '--write']) == 0 and set(R.human_units(R.load(R.SYL))[pid]) == {u0, u1})
ok('同じ問題をもう一度は拒否', R.main([c1, '--write']) == 1)
c2 = write_csv([{'問題ID': pid, '判定': '既存の割り当てが誤り', '確定する単元': u0, '判断理由': '見直した', '確認者': 'reviewer2', '確認日': datetime.date.today().isoformat()}], 'b.csv')
ok('--update で判定し直す', R.main([c2, '--write', '--update']) == 0 and R.human_units(R.load(R.SYL))[pid] == [u0])
h = R.history(R.load(R.REC), pid)
ok('履歴：誰が・いつ・何を（2件、2件目は1件目を supersedes）', len(h) == 2 and h[0]['by'] == 'mitoka' and h[1]['by'] == 'reviewer2' and h[1]['supersedes'] == 0
   and h[1]['before'] == h[0]['after'] and h[0]['blind']['units'] == [u0])
ok('取り消しは理由が要る', R.main(['--revert', pid, '--by', 'reviewer2', '--at', datetime.date.today().isoformat(), '--write']) == 1)
ok('取り消し', R.main(['--revert', pid, '--by', 'reviewer2', '--at', datetime.date.today().isoformat(), '--reason', '誤記', '--write']) == 0
   and set(R.human_units(R.load(R.SYL))[pid]) == {u0, u1})
h = R.history(R.load(R.REC), pid)
ok('取り消しも履歴に残る（3件）', len(h) == 3 and h[2]['decision'] == '取り消し' and h[2]['supersedes'] == 1)
doc = R.load(R.REC); s2 = R.load(R.SYL)
for f in s2['fields']:
    for u in f['units']:
        u['problems'] = [x for x in u['problems'] if x != pid]
R.save(R.SYL, s2)
ok('記録の外で単元を変えると検査で見つかる', R.check() == 1)
shutil.rmtree(tmp)

# ---- 確認シート：第1段は AI の情報も既存の分類も含まない。第2段で初めて出す
import contextlib
syl_now = json.load(open(R.ROOT / 'content/syllabus.json', encoding='utf-8'))
uid_re = __import__('re').compile(r'\b[A-Z0-9]{2}-\d{2}\.u\d{2}\b')
cur_units = R.human_units(syl_now)
all_ids = set(R.RS.load_problems())
id_re = __import__('re').compile(r'\b[A-Z]{2}-(?:\d{2}|[A-Z]{3})-\d{3,}\b')
for k in ('01', '02', '03'):
    p = R.ROOT / 'docs/review' / f'classification-{k}-blind.csv'
    rows = list(csv.DictReader(open(p, encoding='utf-8-sig')))
    head = list(rows[0].keys()) if rows else []
    ok(f'{p.name}：行がある', rows)
    ok(f'{p.name}：列は整理番号・テーマ・問題文・答えと記入欄だけ', head == CS.BLIND)
    ok(f'{p.name}：問題 ID・今の分野・今の単元・AI の列が無い', not ({'問題ID', '分野', '現在の単元', '現在の単元名', 'AIの予測', '確信度', 'AIが推す分野', 'AIの見立て（参考）'} & set(head)))
    ok(f'{p.name}：問題文と答えがある', all(r['問題文'].strip() and r['答え'].strip() for r in rows))
    ok(f'{p.name}：どの欄にも単元 ID・問題 ID が出ない', not any(uid_re.search(v or '') for r in rows for v in r.values())
       and not any(m in all_ids for r in rows for v in r.values() for m in id_re.findall(v or '')))
    ok(f'{p.name}：人の判定・確認者は空欄', all(not r['人の判定（AIを見る前）の単元'] and not r['人の判定（AIを見る前）の分野'] and not r['確認者'] for r in rows))
ok('旧形式（AI・既存の分類を先に見せる）のシートを置かない', not any((R.ROOT / 'docs/review' / f'classification-{k}.csv').exists() for k in ('01', '02', '03')))
units_ref = list(csv.DictReader(open(R.ROOT / 'docs/review/classification-units.csv', encoding='utf-8-sig')))
ok('単元の一覧：全単元があり、問題の割り当ては載せない', len(units_ref) == sum(len(f['units']) for f in syl_now['fields']) and list(units_ref[0].keys()) == ['分野', '分野名', '単元', '単元名'])

# 第2段：整理番号から問題 ID に戻し、今の分類と AI の予測を並べる
tmp = Path(tempfile.mkdtemp())
rows = list(csv.DictReader(open(R.ROOT / 'docs/review/classification-01-blind.csv', encoding='utf-8-sig')))
for r in rows[:3]:
    r['人の判定（AIを見る前）の分野'] = 'AL-09'; r['人の判定（AIを見る前）の理由'] = '問題文から'; r['確認者'] = 'mitoka'; r['確認日'] = '2026-12-16'
(tmp / 'b.csv').write_text(CS.csv_text(CS.BLIND, rows), encoding='utf-8')
buf = io.StringIO()
with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
    rc = CS.main(['--compare', str(tmp / 'b.csv')])
cmp_rows = list(csv.DictReader(io.StringIO(buf.getvalue().lstrip('\ufeff'))))
ok('第2段：記入した 3行だけ出る', rc == 0 and len(cmp_rows) == 3)
ok('第2段：問題 ID・今の単元・AI の予測が出て、第1段の判断を引き継ぐ', all(r['問題ID'] and r['現在の単元'] == ' '.join(cur_units.get(r['問題ID'], [])) and r['AIの予測']
   and r['人の判定（AIを見る前）の分野'] == 'AL-09' and r['確認者'] == 'mitoka' for r in cmp_rows))
rs, e = R.read_csv(buf.getvalue())
ok('第2段のシートは記録の道具がそのまま読める', not e)
(tmp / 'x.csv').write_text(CS.csv_text(CS.BLIND, [{**rows[0], '整理番号': 'C01-999'}]), encoding='utf-8')
with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
    ok('第2段：今のシートに無い整理番号は断る', CS.main(['--compare', str(tmp / 'x.csv')]) == 1)
shutil.rmtree(tmp)

print(f'{n - bad}/{n} 件 OK')
sys.exit(1 if bad else 0)
