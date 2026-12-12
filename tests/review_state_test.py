#!/usr/bin/env python3
"""人による確認の状態（tools/review_state.py・record_review.py・build_app_data.py）の検査。
確認前の問題が自動で確認済みにならないこと、記録の形、アプリ用データへの反映を確かめる。"""
import json, sys, shutil, tempfile, subprocess, copy
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
import review_state as RS  # noqa: E402
import record_review as RR  # noqa: E402

n = bad = 0
def ok(c, m):
    global n, bad
    n += 1
    if not c:
        bad += 1
        print('  FAIL ' + m)

def prob(pid, spec='(1) 3', tex='$x$ を求めよ．'):
    return {'id': pid, 'statement': {'tex': tex}, 'answer': {'tex': '3'}, 'solutions': [{'id': 'main', 'kind': 'main', 'tex': '解説'}],
            'idea': {'tex': '考え方'}, 'grading': {'format': 'lemma-input/1', 'spec': spec}, 'quality': {'status': 'published', 'checks': {'human': True}, 'verified': True}}

P = prob('P1')
PP = prob('P2', spec='(1) 3\n(2) 記述：要点', tex='$x$ を求め，$y$ を示せ．')
full = ['statement', 'answer', 'solution']

# ---- 状態
ok(RS.state_of(P, None)[0] == 'pending', '記録が無い問題は「人による確認前」')
ok(RS.state_of(P, None)[0] == 'pending' and P['quality']['verified'], '管理表の「検証済み」「検証:人間確認＝済」の印だけでは確認済みにならない')
doc = RS.new_doc()
RS.add_record(doc, P, 'done', '確認者A', '2027-01-10', full, 'test')
rec = doc['results']['P1']
ok(RS.state_of(P, rec) == ('verified', {'at': '2027-01-10', 'by': '確認者A', 'sc': full}), '問題文・解答・解説を確かめた記録で「人による数学的確認済み」（確認者・確認日・確認対象つき）')
ok(rec['h'] == RS.content_hash(P) and rec['reviewer'] == '確認者A' and rec['scope'] == full, '記録に照合値・確認者・確認対象を残す')
P_changed = copy.deepcopy(P); P_changed['answer']['tex'] = '4'
ok(RS.state_of(P_changed, rec)[0] == 'pending', '記録のあとで答えが変わったら「人による確認前」に戻る')
ok(RS.state_of(P, {**rec, 'scope': ['statement', 'answer']})[0] == 'partial', '解説を確かめていなければ「一部だけ人が確認」（確認済みにしない）')
ok(RS.state_of(PP, {**rec, 'h': RS.content_hash(PP)})[0] == 'partial', '証明の小問がある問題は、証明も確かめないと確認済みにならない')
ok(RS.state_of(PP, {**rec, 'h': RS.content_hash(PP), 'scope': full + ['proof']})[0] == 'verified', '証明も確かめれば確認済み')
ok(RS.state_of(P, {k: v for k, v in rec.items() if k != 'reviewer'})[0] == 'pending', '確認者の無い記録（旧形式）は確認済みにしない')
ok(RS.state_of(P, {'h': RS.content_hash(P), 'result': 'done', 'at': '2026-11-23', 'method': 'x'})[0] == 'pending', 'lemma.quality.human/1 の記録（確認者・確認対象なし）は確認済みにしない')

# 要修正 → 直す → 確認し直す ＝ 修正確認済み
doc = RS.new_doc()
RS.add_record(doc, P, 'fix', '確認者B', '2027-01-10', full, 'test', note='解答の符号')
ok(RS.state_of(P, doc['results']['P1'])[0] == 'fix', '要修正の記録で「修正待ち」')
P2 = copy.deepcopy(P); P2['answer']['tex'] = '-3'
ok(RS.state_of(P2, doc['results']['P1'])[0] == 'pending', '直したあと、確認し直すまでは「人による確認前」（修正したことだけでは確認済みにしない）')
RS.add_record(doc, P2, 'done', '確認者B', '2027-01-12', full, 'test')
r2 = doc['results']['P1']
ok(RS.state_of(P2, r2)[0] == 'fixed' and len(r2['history']) == 1 and r2['history'][0]['result'] == 'fix', '直したあとに確認し直すと「修正確認済み」。前の記録は history に残る')

# 記録の検査
for args, msg in [(('done', '', '2027-01-10', full), '確認者が空'), (('done', 'A', '2027/01/10', full), '日付の形'),
                  (('done', 'A', '2027-01-10', []), '確認対象が空'), (('done', 'A', '2027-01-10', ['figure']), '確認対象の値'), (('ok', 'A', '2027-01-10', full), '結果の値')]:
    try:
        RS.add_record(RS.new_doc(), P, *args, 'test'); ok(False, f'不正な記録を断る：{msg}')
    except ValueError:
        ok(True, '')
errs = RS.validate({'schema': RS.SCHEMA, 'results': {'NOPE': {**rec}}}, {'P1': P})
ok(any('問題が無い' in e for e in errs), 'human.json の存在しない問題 ID を誤りにする')
ok(RS.validate(doc, {'P1': P}) == [], '正しい記録には誤りが無い')

# ---- CSV（record_review.py）
probs = {'P1': P, 'P2': PP}
rows, e0 = RR.read_rows('﻿問題ID,確認者,確認日,確認対象,結果,メモ\nP1,A,2027-01-10,問題文・解答・解説,確認済み,\nP2,A,2027-01-10,問題文、解答,要修正,(2) の論理\n')
recs, errs = RR.check_rows(rows, probs)
ok(not e0 and not errs and recs[0]['scope'] == full and recs[1]['result'] == 'fix', 'CSV を読み、確認対象を日本語から変換する')
_, errs = RR.check_rows(RR.read_rows('問題ID,確認者,確認日,確認対象,結果,メモ\nX9,A,2027-01-10,問題文,確認済み,\nP1,,2027-1-1,図,済,\nP2,A,2027-01-10,解答,要修正,\n')[0], probs)
ok(any('問題が無い' in e for e in errs) and any('確認者が空' in e for e in errs) and any('YYYY-MM-DD' in e for e in errs)
   and any('確認対象は' in e for e in errs) and any('結果は' in e for e in errs) and any('メモ' in e for e in errs), 'CSV の誤り（ID・確認者・日付・確認対象・結果・要修正のメモ）を見つける')
ok(RR.read_rows('ID,名前\nP1,A\n')[1], '見出しが違う CSV を断る')

# ---- アプリ用データへの反映（一時フォルダで取り込み）
tmp = Path(tempfile.mkdtemp())
try:
    shutil.copytree(ROOT / 'content', tmp / 'content')
    pid = 'AN-01-001'
    real = RS.load_problems(ROOT)[pid]
    d = RS.new_doc()
    RS.add_record(d, real, 'done', '確認者C', '2027-02-01', RS.required_scope(real), 'test')
    (tmp / 'content' / 'quality').mkdir(exist_ok=True)
    (tmp / 'content' / 'quality' / 'human.json').write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
    r = subprocess.run([sys.executable, str(ROOT / 'tools' / 'build_app_data.py'), str(tmp / 'content'), str(tmp / 'data')], capture_output=True, text=True)
    ok(r.returncode == 0, 'build_app_data.py が人の確認の記録つきで動く ' + r.stderr[-300:])
    idx = json.loads((tmp / 'data' / 'index.json').read_text(encoding='utf-8'))
    e = next(x for x in idx['problems'] if x['id'] == pid)
    others = [x for x in idx['problems'] if x['id'] != pid]
    ok(e.get('rv') == 'v' and all('rv' not in x for x in others), 'アプリ用データ：記録した1問だけ rv=v、ほかは確認前（rv なし）')
    ok(all('ok' not in x for x in idx['problems']), 'アプリ用データに旧形式の確認の印（ok）を出さない')
    import glob
    body = None
    for f in glob.glob(str(tmp / 'data' / 'b' / '*.json')):
        bj = json.loads(Path(f).read_text(encoding='utf-8'))
        if pid in bj:
            body = bj[pid]
    ok(body and body['rv']['at'] == '2027-02-01' and body['rv']['by'] == '確認者C' and set(body['rv']['sc']) == set(RS.required_scope(real)), '本文に確認日・確認者・確認対象を出す')
    base = json.loads((ROOT / 'data' / 'index.json').read_text(encoding='utf-8'))
    ok(idx['dataVersion'] != base['dataVersion'], '人の確認の記録が変わるとデータの版（dataVersion）が変わる（古いキャッシュを使わない）')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f'review_state_test: {n - bad} / {n} 件 OK')
sys.exit(1 if bad else 0)
