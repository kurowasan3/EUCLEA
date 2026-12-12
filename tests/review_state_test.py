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
    return {'id': pid, 'field': 'AN-01', 'level': 1, 'statement': {'tex': tex}, 'answer': {'tex': '3'}, 'solutions': [{'id': 'main', 'kind': 'main', 'tex': '解説'}],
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

# ---- 証明の欄（2026-12-12 の見直し）：必須の項目だけで判定する
for v in ['ok', 'fix']:
    try:
        rec_of(P, items(proof=v)); ok(False, f'証明の小問が無い問題で証明を {v} にできない')
    except ValueError:
        ok(True, '')
r_un = rec_of(P, items(proof='unchecked'))
ok(r_un['items']['proof'] == 'na' and RS.state_of(P, r_un)[0] == 'verified', '証明の小問が無い問題で証明が空欄（未確認）なら「該当なし」として記録し、判定は確認済み')
legacy_fix = {'h': RS.content_hash(P), 'at': '2026-12-12', 'reviewer': 'A', 'result': 'fix',
              'items': {'statement': 'ok', 'answer': 'ok', 'proof': 'fix', 'solution': 'ok', 'level': 'ok', 'classification': 'ok'}}
ok(RS.state_of(P, legacy_fix)[0] == 'verified', '証明が不要な問題の証明の値（記録に要修正があっても）は判定を変えない')
legacy_ok = {**legacy_fix, 'items': {**legacy_fix['items'], 'proof': 'ok', 'answer': 'unchecked'}}
ok(RS.state_of(P, legacy_ok)[0] == 'partial', '証明が不要な問題の証明の OK で確認済みに近づくこともない（必須の項目だけで判定）')
ok(RS.state_of(P, {'h': RS.content_hash(P), 'at': '2026-12-12', 'reviewer': 'A', 'result': 'done', 'scope': ['statement', 'answer', 'proof', 'solution']})[0] == 'verified',
   '旧形式（scope だけ）で証明が不要な問題に proof があっても判定は変わらない')
ok(RS.state_of(PP, rec_of(PP, items(proof='unchecked')))[0] == 'partial' and RS.state_of(PP, rec_of(PP, items(proof='ok')))[0] == 'verified',
   '証明が必要な問題では証明の OK が必須')
ok(RS.state_of(PP, rec_of(PP, items(proof='unchecked', answer='unchecked', statement='unchecked', solution='unchecked', level='ok')))[0] == 'pending',
   '判断できない（未確認）項目だけなら確認前のまま')
_, errs = RR.check_rows(RR.read_rows(H + 'P1,A,2026-12-12,OK,OK,OK,OK,OK,OK,\nP3,A,2026-12-12,OK,OK,要修正,OK,OK,OK,x\nP2,A,2026-12-12,OK,OK,該当なし,OK,OK,OK,\n')[0], probs)
ok(sum('証明の小問が無い問題なので' in e for e in errs) == 2 and any('「該当なし」にできない' in e for e in errs), 'CSV の事前検査で証明の欄の不正な組み合わせ（不要なのに OK・要修正、必要なのに該当なし）を断る')
rows_b, _ = RR.read_rows(H + 'P1,A,2026-12-12,OK,,,,,,\n')
recs_b, errs_b = RR.check_rows(rows_b, probs)
ok(not errs_b and recs_b[0]['items']['answer'] == 'unchecked' and recs_b[0]['items']['solution'] == 'unchecked', '空欄は未確認として扱う')

# ---- 日付（実在する日付だけ）
for d_, good in [('2026-12-12', True), ('2028-02-29', True), ('2026-02-29', False), ('2026-13-01', False), ('2026-12-32', False), ('2026-00-10', False), ('2026-1-1', False), ('', False)]:
    ok(RS.valid_date(d_) == good, f'日付 {d_!r} は{"有効" if good else "無効"}')
for bad_d in ['2026-02-29', '2026-13-01', '2026-12-32']:
    try:
        rec_of(P, items(), at=bad_d); ok(False, f'実在しない日付 {bad_d} の記録を断る')
    except ValueError:
        ok(True, '')
    _, e_ = RR.check_rows(RR.read_rows(H + f'P1,A,{bad_d},OK,OK,,OK,OK,OK,\n')[0], probs)
    ok(any('実在する' in e for e in e_), f'CSV で実在しない日付 {bad_d} を断る')
    ok(any('実在する' in e for e in RS.validate({'schema': RS.SCHEMA, 'results': {'P1': {**r, 'at': bad_d}}}, {'P1': P})), f'human.json の実在しない日付 {bad_d} を誤りにする')

# ---- 既存の記録との互換性
v1 = {'schema': 'lemma.quality.human/1', 'results': {'P1': {'h': RS.content_hash(P), 'at': '2026-11-23', 'result': 'done', 'method': 'x', 'items': {'数学的正確性': 'OK'}}}}
ok(not [e for e in RS.validate(v1, {'P1': P}) if 'P1' in e], 'lemma.quality.human/1 の記録は誤りにしない')
ok(RS.state_of(P, v1['results']['P1'])[0] == 'pending', 'lemma.quality.human/1 の記録は確認済みにしない')
v2a = {'schema': RS.SCHEMA, 'results': {'P1': {'h': RS.content_hash(P), 'at': '2026-12-12', 'reviewer': 'A', 'result': 'done', 'scope': ['statement', 'answer', 'solution'], 'method': 'x'}}}
ok(RS.validate(v2a, {'P1': P}) == [] and RS.state_of(P, v2a['results']['P1'])[0] == 'verified', 'scope だけの記録（euclea.quality.human/2 の初期の形）は今も読める')
d2 = copy.deepcopy(v2a); RS.add_record(d2, P, items(), 'B', '2026-12-13', 'test')
ok(d2['results']['P1']['history'][0]['scope'] == ['statement', 'answer', 'solution'] and RS.validate(d2, {'P1': P}) == [], '旧形式の記録に新しい記録を足すと、旧記録は history に残る')

# ---- 既存の問題の状態（記録が無いので全問「人による確認前」。集計とアプリ用データが一致。数は実データから）
real_all = RS.load_problems(ROOT)
st_all = RS.states(real_all, RS.load_human(ROOT))
n_pub = sum(1 for p in real_all.values() if p['quality']['status'] == 'published')
ok(len(real_all) >= 1030 and all(s_ == 'pending' for s_, _ in st_all.values()), f'既存の {len(real_all)}問はすべて「人による確認前」のまま')
idx0 = json.loads((ROOT / 'data' / 'index.json').read_text(encoding='utf-8'))
ok(len(idx0['problems']) == n_pub and all('rv' not in e for e in idx0['problems']), f'アプリ用データ（公開の {n_pub}問）もすべて確認前（rv なし）')
rep = json.loads((ROOT / 'docs' / 'audit' / 'coverage-report.json').read_text(encoding='utf-8'))
ok(rep['totals']['review'] == {'pending': len(real_all)}, f'収録状況の集計も すべて確認前（{rep["totals"]["review"]}）')

# ---- 試行シート：AI による問題別の注意点が残っていない
md = (ROOT / 'docs' / 'review' / 'pilot-01.md').read_text(encoding='utf-8')
ids_csv = [row[0] for row in __import__('csv').reader((ROOT / 'docs' / 'review' / 'pilot-01.csv').read_text(encoding='utf-8-sig').splitlines())][1:]
cards = json.loads((ROOT / 'content' / 'techniques.json').read_text(encoding='utf-8'))['techniques']
cmap = {c['id']: c for c in cards}
leak = [pid for pid in ids_csv if (cmap.get(real_all[pid].get('technique_main') or '') or {}).get('caution') and cmap[real_all[pid]['technique_main']]['caution'] in md]
ok(len(ids_csv) == 20 and not leak and '注意点（確認の観点' not in md and '事前分析' not in md.replace('AI による問題別の注意点・事前分析を載せていない', ''),
   f'試行シートに AI による問題別の注意点が無い（{leak}）')
ok(all(f'## {pid}' in md for pid in ids_csv), '試行シートの .md と .csv の問題が一致')
csv_rows = list(__import__('csv').reader((ROOT / 'docs' / 'review' / 'pilot-01.csv').read_text(encoding='utf-8-sig').splitlines()))[1:]
ok(all((row[5] == '該当なし') == ('proof' not in RS.required_scope(real_all[row[0]])) for row in csv_rows), '試行の CSV：証明の小問が無い問題だけ証明に「該当なし」が入っている')
ok(RR.check_rows(RR.read_rows((ROOT / 'docs' / 'review' / 'pilot-01.csv').read_text(encoding='utf-8-sig'))[0], real_all) == ([], []), '未記入の試行 CSV は誤りなし・記録0件')

# ---- AI の事前分析の出力先：リポジトリの中はどこでも断る
import review_sheet as RSH  # noqa: E402
import os
outside = Path(tempfile.mkdtemp())
for bad_out in [ROOT / 'README.md', ROOT / 'docs' / 'x.md', ROOT / 'ai.md', ROOT, ROOT / 'tools' / '..' / 'notes.md', ROOT / 'docs' / '..' / '..' / ROOT.name / 'w.md']:
    ok(RSH.ai_notes_path_error(str(bad_out)) is not None, f'AI の事前分析をリポジトリの中（{bad_out}）に書かない')
link = outside / 'repo-link'
os.symlink(ROOT, link)
ok(RSH.ai_notes_path_error(str(link / 'notes.md')) is not None, 'リポジトリを指すシンボリックリンクの先にも書かない')
ok(RSH.ai_notes_path_error(str(outside / 'notes.md')) is None, 'リポジトリの外（一時フォルダ）には書ける')
r_cli = subprocess.run([sys.executable, str(ROOT / 'tools' / 'review_sheet.py'), '--ai-notes', 'AN-01-001', str(ROOT / 'ai-notes-test.md')], capture_output=True, text=True)
ok(r_cli.returncode == 1 and not (ROOT / 'ai-notes-test.md').exists(), '--ai-notes はリポジトリの中への出力を断り、ファイルを作らない')
shutil.rmtree(outside, ignore_errors=True)

# ---- 試行の集計（review_pilot_report.py）と測定用の列
import review_pilot_report as RPR  # noqa: E402
H2 = '問題ID,確認者,確認日,問題文,解答,証明,解説,難易度,分類,メモ,確認時間（分）,迷った点\n'
rows2, e2 = RR.read_rows(H2 + 'P1,A,2026-12-12,OK,OK,該当なし,OK,OK,OK,,12,\nP2,A,2026-12-12,OK,要修正,OK,OK,要修正,OK,(1) の値が違う：3 ではなく 4,20,難易度の基準\nP3,A,2026-12-12,OK,OK,,,OK,OK,,abc,\n')
ok(not e2 and rows2[0]['確認時間（分）'] == '12' and rows2[1]['迷った点'] == '難易度の基準', '測定用の列（確認時間・迷った点）を読む')
rep2, er2 = RPR.summarize(rows2, probs, 100)
ok(not er2 and rep2['evaluated'] == 3 and rep2['states']['人による数学的確認済み'] == 1 and rep2['states']['修正待ち'] == 1 and rep2['states']['一部だけ人が確認'] == 1,
   '試行の集計：判定ごとの数が状態判定と同じ')
ok(rep2['fixRate'] == round(1 / 3, 3) and rep2['itemFixRate']['解答'] == round(1 / 3, 3) and rep2['itemFixRate']['証明'] == 0.0 and rep2['items']['証明']['該当なし'] == 2,
   '試行の集計：要修正率（証明の要らない問題は証明の分母に入れない）')
ok(rep2['time']['recorded'] == 2 and rep2['time']['mean'] == 16.0 and rep2['time']['restProblems'] == 97, '試行の集計：確認時間（数でない記入は数えない）と残りの見積もり')
d3 = RS.new_doc(); RR.apply(RR.check_rows(rows2, probs)[0], probs, d3)
ok(all('確認時間（分）' not in json.dumps(v, ensure_ascii=False) and '迷った点' not in json.dumps(v, ensure_ascii=False) for v in d3['results'].values()), '測定用の列は記録（human.json）に入れない')
_, erx = RPR.summarize(RR.read_rows(H2 + 'P1,A,2026-02-29,OK,OK,,OK,OK,OK,,5,\n')[0], probs, 10)
ok(erx, '試行の集計も CSV の誤り（実在しない日付など）があれば集計しない')

# ---- 試行前に直した問題（AN-01-018 (2)：N=0 の場合）
an018 = real_all['AN-01-018']['solutions'][0]['tex']
ok('$N=0$ のとき' in an018 and '以下 $N\\ge1$ とする' in an018, 'AN-01-018 (2) の解説で N=0（ε>2）の場合を扱っている')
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
