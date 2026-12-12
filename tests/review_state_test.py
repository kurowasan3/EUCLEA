#!/usr/bin/env python3
"""人による確認の状態（tools/review_state.py・record_review.py・build_app_data.py）の検査。
確認前の問題が自動で確認済みにならないこと、項目ごとの独立した評価からの判定、記録の形、アプリ用データへの反映を確かめる。"""
import json, sys, shutil, tempfile, subprocess, copy, glob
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

def items(**kw):
    base = {'statement': 'ok', 'answer': 'ok', 'proof': 'na', 'solution': 'ok', 'level': 'ok', 'classification': 'ok'}
    return {**base, **kw}

P = prob('P1')                                                           # 証明なし
PP = prob('P2', spec='(1) 3\n(2) 記述：要点', tex='$x$ を求め，$y$ を示せ．')   # 証明の小問あり
def rec_of(p, it, reviewer='確認者A', at='2027-01-10'):
    d = RS.new_doc(); RS.add_record(d, p, it, reviewer, at, 'test'); return d['results'][p['id']]

# ---- 判定（数学的確認の項目：問題文・解答・証明・解説）
ok(RS.state_of(P, None)[0] == 'pending', '記録が無い問題は「人による確認前」')
ok(P['quality']['verified'] and RS.state_of(P, None)[0] == 'pending', '管理表の「検証済み」「検証:人間確認＝済」の印だけでは確認済みにならない')
r = rec_of(P, items())
st, info = RS.state_of(P, r)
ok(st == 'verified' and info['by'] == '確認者A' and info['at'] == '2027-01-10' and info['sc'] == ['statement', 'answer', 'solution'], '問題文・解答・解説が OK（証明は該当なし）で「人による数学的確認済み」。確認者・確認日・確認した項目つき')
ok(r['h'] == RS.content_hash(P) and r['items']['answer'] == 'ok' and r['result'] == 'done', '記録に照合値・項目ごとの評価・結果を残す')
ok(RS.state_of(P, rec_of(P, items(level='fix', classification='fix')))[0] == 'verified', '難易度・分類の要修正は数学的確認の判定を変えない（教材としての見直しは別に記録）')
ok(RS.state_of(P, rec_of(P, items(level='fix')))[1]['pg'] == {'level': 'fix', 'classification': 'ok'}, '難易度・分類の評価は画面用の詳細に出す')
for k in ['statement', 'answer', 'solution']:
    ok(RS.state_of(P, rec_of(P, items(**{k: 'fix'})))[0] == 'fix', f'{RS.SCOPES[k]}が要修正なら「修正待ち」（ほかが OK でも）')
    ok(RS.state_of(P, rec_of(P, items(**{k: 'unchecked'})))[0] == 'partial', f'{RS.SCOPES[k]}が未確認なら「一部だけ人が確認」（確認済みにしない）')
ok(RS.state_of(PP, rec_of(PP, items(proof='unchecked')))[0] == 'partial', '証明の小問がある問題は、証明が未確認なら確認済みにしない')
ok(RS.state_of(PP, rec_of(PP, items(proof='ok')))[0] == 'verified', '証明も OK なら確認済み')
ok(RS.state_of(PP, rec_of(PP, items(proof='fix')))[0] == 'fix', '証明が要修正なら「修正待ち」（答えが合っていても）')
try:
    rec_of(PP, items(proof='na')); ok(False, '証明の小問がある問題で証明を「該当なし」にできない')
except ValueError:
    ok(True, '')
ok(RS.state_of(P, rec_of(P, {'level': 'ok'}))[0] == 'pending', '難易度だけ確かめた記録は、数学的確認としては「確認前」')
P_changed = copy.deepcopy(P); P_changed['answer']['tex'] = '4'
ok(RS.state_of(P_changed, r)[0] == 'pending', '記録のあとで答えが変わったら「人による確認前」に戻る')
P_sol = copy.deepcopy(P); P_sol['solutions'][0]['tex'] = '解説（直した）'
ok(RS.state_of(P_sol, r)[0] == 'pending', '記録のあとで解説が変わっても「人による確認前」に戻る')
ok(RS.state_of(P, {k: v for k, v in r.items() if k != 'reviewer'})[0] == 'pending', '確認者の無い記録は確認済みにしない')
ok(RS.state_of(P, {'h': RS.content_hash(P), 'result': 'done', 'at': '2026-11-23', 'method': 'x'})[0] == 'pending', 'lemma.quality.human/1 の記録（確認者・項目なし）は確認済みにしない')
ok(RS.state_of(P, {'h': RS.content_hash(P), 'result': 'done', 'at': '2026-12-12', 'reviewer': 'A', 'scope': ['statement', 'answer', 'solution']})[0] == 'verified', '前の形（scope だけの記録）は scope の項目を OK として読む')

# 要修正 → 直す → 確認し直す ＝ 修正確認済み
doc = RS.new_doc()
RS.add_record(doc, P, items(answer='fix'), '確認者B', '2027-01-10', 'test', note='解答の符号')
ok(RS.state_of(P, doc['results']['P1'])[0] == 'fix' and RS.state_of(P, doc['results']['P1'])[1]['fx'] == ['answer'], '要修正の項目を詳細に残す')
P2 = copy.deepcopy(P); P2['answer']['tex'] = '-3'
ok(RS.state_of(P2, doc['results']['P1'])[0] == 'pending', '直したあと、確認し直すまでは「人による確認前」（直しただけでは確認済みにしない）')
RS.add_record(doc, P2, items(), '確認者B', '2027-01-12', 'test')
r2 = doc['results']['P1']
ok(RS.state_of(P2, r2)[0] == 'fixed' and len(r2['history']) == 1 and r2['history'][0]['result'] == 'fix', '直したあとにすべて OK なら「修正確認済み」。前の記録は history に残る')
ok('修正確認済み' in RS.explain(P2, r2) and '解答 OK（必要）' in RS.explain(P2, r2), '判定の理由を説明できる（--explain）')

# 記録の検査・確認者の名前の決まり
for args, msg in [((items(), '', '2027-01-10'), '確認者が空'), ((items(), 'a@example.com', '2027-01-10'), 'メールアドレス'),
                  ((items(), 'x' * 41, '2027-01-10'), '長すぎる名前'), ((items(), 'A', '2027/01/10'), '日付の形'),
                  (({'statement': 'good'}, 'A', '2027-01-10'), '評価の値'), (({'figure': 'ok'}, 'A', '2027-01-10'), '項目の名前'),
                  (({}, 'A', '2027-01-10'), '評価した項目が無い')]:
    try:
        RS.add_record(RS.new_doc(), P, *args, 'test'); ok(False, f'不正な記録を断る：{msg}')
    except ValueError:
        ok(True, '')
ok(RS.reviewer_errors('kuro_w') == [] and RS.reviewer_errors('島田') == [], 'ハンドル名・名字だけでよい（実名は必須でない）')
errs = RS.validate({'schema': RS.SCHEMA, 'results': {'NOPE': r}}, {'P1': P})
ok(any('問題が無い' in e for e in errs), 'human.json の存在しない問題 ID を誤りにする')
ok(RS.validate(doc, {'P1': P2}) == [], '正しい記録には誤りが無い')

# ---- CSV（record_review.py）
probs = {'P1': P, 'P2': PP, 'P3': prob('P3')}
H = '問題ID,確認者,確認日,問題文,解答,証明,解説,難易度,分類,メモ\n'
rows, e0 = RR.read_rows('﻿' + H + 'P1,kuro,2027-01-10,OK,OK,該当なし,OK,OK,OK,\nP2,kuro,2027-01-10,OK,OK,要修正,OK,OK,要修正,(2) で収束の条件を使っていない\nP3,,,,,,,,,\n')
recs, errs = RR.check_rows(rows, probs)
ok(not e0 and not errs and len(recs) == 2 and recs[0]['items']['proof'] == 'na' and recs[1]['items']['proof'] == 'fix' and recs[1]['items']['classification'] == 'fix',
   'CSV を項目ごとに読む。まだ評価していない行（記入途中）は飛ばす')
_, errs = RR.check_rows(RR.read_rows(H + 'X9,A,2027-01-10,OK,OK,,OK,OK,OK,\nP1,,2027-1-1,OK,OK,,OK,OK,OK,\nP2,A,2027-01-10,OK,OK,該当なし,OK,OK,OK,\nP3,A,2027-01-10,済,OK,,OK,OK,OK,\nP1,a@b.jp,2027-01-10,OK,要修正,,OK,OK,OK,\n')[0], probs)
for key, msg in [('問題が無い', 'ID'), ('確認者が無い', '確認者'), ('YYYY-MM-DD', '日付'), ('該当なし」にできない', '証明の該当なし'),
                 ('OK・要修正・未確認・該当なし', '値'), ('同じ問題が2行', '重複')]:
    ok(any(key in e for e in errs), f'CSV の誤りを見つける：{msg}')
_, errs = RR.check_rows(RR.read_rows(H + 'P1,A,2027-01-10,OK,要修正,,OK,OK,OK,\n')[0], probs)
ok(any('メモ' in e for e in errs), '要修正の項目があるのにメモが空なら誤り')
ok(RR.read_rows('ID,名前\nP1,A\n')[1], '見出しが違う CSV を断る')

# ---- アプリ用データへの反映（一時フォルダで取り込み）
tmp = Path(tempfile.mkdtemp())
try:
    shutil.copytree(ROOT / 'content', tmp / 'content')
    real = RS.load_problems(ROOT)
    d = RS.new_doc()
    a, b2, c = 'AN-01-001', 'AN-01-002', 'AN-01-003'
    full = lambda p: items(proof='ok' if 'proof' in RS.required_scope(p) else 'na')
    RS.add_record(d, real[a], full(real[a]), 'kuro', '2027-02-01', 'test')
    RS.add_record(d, real[b2], {**full(real[b2]), 'answer': 'fix'}, 'kuro', '2027-02-01', 'test', note='x')
    RS.add_record(d, real[c], {**full(real[c]), 'solution': 'unchecked'}, 'kuro', '2027-02-01', 'test')
    (tmp / 'content' / 'quality').mkdir(exist_ok=True)
    (tmp / 'content' / 'quality' / 'human.json').write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
    rr = subprocess.run([sys.executable, str(ROOT / 'tools' / 'build_app_data.py'), str(tmp / 'content'), str(tmp / 'data')], capture_output=True, text=True)
    ok(rr.returncode == 0, 'build_app_data.py が人の確認の記録つきで動く ' + rr.stderr[-300:])
    idx = json.loads((tmp / 'data' / 'index.json').read_text(encoding='utf-8'))
    rv = {x['id']: x.get('rv') for x in idx['problems']}
    ok(rv[a] == 'v' and rv[b2] == 'x' and rv[c] == 'p' and sum(1 for v in rv.values() if v) == 3, 'アプリ用データ：確認済み v・修正待ち x・一部 p。記録の無い問題は確認前（rv なし）')
    ok(all('ok' not in x for x in idx['problems']), 'アプリ用データに旧形式の確認の印（ok）を出さない')
    body = {}
    for f in glob.glob(str(tmp / 'data' / 'b' / '*.json')):
        body.update(json.loads(Path(f).read_text(encoding='utf-8')))
    ok(body[a]['rv']['by'] == 'kuro' and body[a]['rv']['at'] == '2027-02-01' and 'answer' in body[a]['rv']['sc'] and body[b2]['rv']['fx'] == ['answer'], '本文に確認日・確認者・確認した項目・要修正の項目を出す')
    base = json.loads((ROOT / 'data' / 'index.json').read_text(encoding='utf-8'))
    ok(idx['dataVersion'] != base['dataVersion'], '人の確認の記録が変わるとデータの版（dataVersion）が変わる（古いキャッシュを使わない）')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f'review_state_test: {n - bad} / {n} 件 OK')
sys.exit(1 if bad else 0)
