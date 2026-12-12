#!/usr/bin/env python3
"""解法カードと問題の結びつき（主な解法・補助の解法）が崩れていないかを確かめる。

1. 主・補助の決め方（tools/build_app_data.py の select_techniques）。期待値はこのファイルに直接書く：
   主あり・補助あり／主あり・補助なし／主なし・補助あり／主なし・補助なし／自動（タグ）／
   明示の主なしと自動の主なしの区別／片方だけの指定・重複・主と同じ補助・無い解法・予約語の誤り。
   予約語（「主な解法なし」「補助の解法なし」）をカード名に使うと検査で誤り。
2. 管理表の取り込み（tools/xlsx_to_content.py）：その場で作る .xlsx で、新しい2列と、止まるべき入力（片方だけ空欄・
   旧「解法」列〈v0.29.1 から読まない〉・解法の列が無いのに content に明示の指定がある）を確かめる。
3. 書き出したデータ全体：主は1問に1つまで・主は結びつき（ids）に含まれる・nomain／manual が content の指定と一致・
   全問が規則どおり（指定のある問題は指定どおり、無い問題はタグから自動）・指定に誤りが無い・旧形式の techniques が無い。
4. EUCLEA：独自の問題には主な解法が明示され、アプリのデータでもその解法が主になっている（院試類題はタグから自動でもよい）。
5. タグの無いカードは指定した問題にだけ結びつく。
"""
import csv
import json
import shutil
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from build_app_data import MISSING, NO_MAIN, NO_SUPPORT, select_techniques, spec_errors, technique_spec  # noqa: E402

bad = []


def expect(cond, msg):
    if not cond:
        bad.append(msg)


# 1. 主・補助の決め方（タグ a は解法 X の主になれる、タグ b は解法 Y の補助だけ＝weak）
t2t = {'a': [('X', False)], 'b': [('Y', True)]}
tn = {'X': 'X', 'Xの名前': 'X', 'Y': 'Y', 'Z': 'Z', 'W': 'W'}
S = select_techniques
expect(S(MISSING, MISSING, ['b', 'a'], t2t, tn) == ('auto', ['Y', 'X'], ['X'], []), '自動：weak 以外の最初が主、当たった解法すべてが結びつく')
expect(S(MISSING, MISSING, ['b'], t2t, tn) == ('auto', ['Y'], [], []), '自動：weak だけなら主なし・補助あり（自動の主なし）')
expect(S('Z', ['Xの名前', 'W'], ['b'], t2t, tn) == ('manual', ['Z', 'X', 'W'], ['Z'], []), '主あり・補助あり：書いた順、タグは使わない')
expect(S('Z', [], ['a'], t2t, tn) == ('manual', ['Z'], ['Z'], []), '主あり・補助なし（明示）')
expect(S(None, ['W', 'Y'], ['a'], t2t, tn) == ('none', ['W', 'Y'], [], []), '主なし・補助あり（明示）：タグの X を主にしない')
expect(S(None, [], ['a', 'b'], t2t, tn) == ('none', [], [], []), '主なし・補助なし（明示）：タグを使わない')
expect(S(MISSING, MISSING, ['b'], t2t, tn)[0] == 'auto' and S(None, ['Y'], ['b'], t2t, tn)[0] == 'none', '自動の主なしと明示の主なしを区別できる')
for args, why in [((None, MISSING), '主だけ指定'), ((MISSING, ['W']), '補助だけ指定'), (('Z', ['Z']), '主と同じ補助'),
                  (('Z', ['W', 'W']), '補助の重複'), (('Z', ['Xの名前', 'X']), '別名で同じ補助'), (('無い解法', []), '無い主'),
                  (('Z', ['無い解法']), '無い補助'), ((NO_MAIN, []), '予約語を主の名前として'), (('Z', [NO_SUPPORT]), '予約語を補助の名前として'),
                  (('Z', 'W'), '補助が並びでない')]:
    how, ms, m, errs = S(*args, ['a'], t2t, tn)
    expect(errs, f'誤りになるべき指定（{why}）が通った')
    expect('X' not in m, f'誤った指定（{why}）でタグから主を選んだ')
expect(spec_errors({'techniques': ['X']}, tn), '旧形式の techniques が誤りにならない')

# 予約語をカードの名前に使ったら検査で誤り（一時フォルダでカードの名前を変えて確かめる）
import audit_techniques as AT  # noqa: E402
for word in (NO_MAIN, NO_SUPPORT):
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / 'content').mkdir(); (d / 'data').mkdir()
        doc = json.loads((ROOT / 'content/techniques.json').read_text())
        doc['techniques'][0]['name'] = word
        (d / 'content/techniques.json').write_text(json.dumps(doc, ensure_ascii=False))
        for f in ('techniques.json', 'index.json'):
            shutil.copy(ROOT / 'data' / f, d / 'data' / f)
        E, _, _ = AT.check(d)
        expect(any(word in e for e in E), f'予約語「{word}」をカードの名前に使ったのに検査で誤りにならない')
E, _, rep = AT.check(ROOT)
expect(not E, '解法の検査の誤り：' + '／'.join(E[:3]))

# 2. 管理表の取り込み（その場で作る .xlsx）
try:
    import openpyxl
    import xlsx_to_content as XC
except ImportError:
    openpyxl = None
    print('（openpyxl が無いので、取り込みの確認は飛ばす）')


def import_rows(headers, rows, existing=None):
    """見出し（解法の列だけ）と行（ID と解法の列の値）で .xlsx を作って取り込む。戻り値：(ID → 解法の項目, 誤り)
    existing：取り込む前の content にある問題（取り込み先の上書きの確認用）"""
    tax = json.loads((ROOT / 'content/taxonomy.json').read_text())
    f0 = tax['fields'][0]
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / 'content').mkdir()
        shutil.copy(ROOT / 'content/taxonomy.json', d / 'content/taxonomy.json')
        if existing:
            (d / 'content/problems').mkdir()
            (d / 'content/problems/X.json').write_text(json.dumps(existing, ensure_ascii=False))
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = '問題一覧'
        ws.append(['ID', '科目', '分野', '難易度', '問題文（LaTeX）', '答え', 'タグ', *headers])
        for pid, *vals in rows:
            ws.append([pid, f0['subject'], f0['name'], 1, 'x', 'y', 'a、b', *vals])
        wb.save(d / 't.xlsx')
        try:
            XC.convert(d / 't.xlsx', d / 'content')
        except XC.ImportFailure as e:
            return None, str(e)
        got = {}
        for f in (d / 'content/problems').glob('*.json'):
            for p in json.loads(f.read_text()):
                got[p['id']] = {k: p[k] for k in ('technique_main', 'technique_support', 'techniques') if k in p}
        return got, None


if openpyxl:
    got, err = import_rows(['主な解法', '補助の解法'], [
        ('T-1', None, None), ('T-2', 'Xの名前', 'W、Y'), ('T-3', 'Z', NO_SUPPORT), ('T-4', NO_MAIN, 'W'), ('T-5', NO_MAIN, NO_SUPPORT)])
    expect(err is None, f'新しい2列の取り込みが止まった：{err}')
    expect(got == {'T-1': {}, 'T-2': {'technique_main': 'Xの名前', 'technique_support': ['W', 'Y']},
                   'T-3': {'technique_main': 'Z', 'technique_support': []}, 'T-4': {'technique_main': None, 'technique_support': ['W']},
                   'T-5': {'technique_main': None, 'technique_support': []}}, f'新しい2列の読み方が違う：{got}')
    if got:
        res = {pid: S(*technique_spec(v), ['a', 'b'], t2t, tn) for pid, v in got.items()}
        expect(res['T-1'][:3] == ('auto', ['X', 'Y'], ['X']), '取り込み後：両方空欄は自動')
        expect(res['T-2'][:3] == ('manual', ['X', 'W', 'Y'], ['X']), '取り込み後：主あり・補助あり')
        expect(res['T-3'][:3] == ('manual', ['Z'], ['Z']), '取り込み後：主あり・補助なし')
        expect(res['T-4'][:3] == ('none', ['W'], []), '取り込み後：主なし・補助あり')
        expect(res['T-5'][:3] == ('none', [], []), '取り込み後：主なし・補助なし')
    for headers, rows, why in [(['主な解法', '補助の解法'], [('T-1', 'Z', None)], '補助だけ空欄'),
                               (['主な解法', '補助の解法'], [('T-1', None, 'W')], '主だけ空欄'),
                               (['主な解法', '補助の解法'], [('T-1', 'Z、W', 'Y')], '主に2つ'),
                               (['主な解法', '補助の解法'], [('T-1', 'Z', f'W、{NO_SUPPORT}')], '補助の予約語を並べる'),
                               (['主な解法'], [('T-1', 'Z')], '列が片方だけ'),
                               (['解法', '主な解法', '補助の解法'], [('T-1', 'Z', 'Z', NO_SUPPORT)], '新旧の列が両方'),
                               (['解法'], [('T-1', 'Z、W')], '旧「解法」列（v0.29.1 から読まない）'),
                               (['解法'], [('T-1', None)], '旧「解法」列（空欄だけでも列があれば止める）')]:
        got, err = import_rows(headers, rows)
        expect(err is not None, f'取り込みが止まるべき入力（{why}）が通った：{got}')
    spec_p = {'id': 'T-9', 'technique_main': 'Z', 'technique_support': []}
    got, err = import_rows([], [('T-1',)], existing=[spec_p])
    expect(err is not None and 'T-9' in err, f'解法の列が無いのに content の明示の指定が消える取り込みが通った：{got}')
    got, err = import_rows([], [('T-1',)], existing=[{'id': 'T-9'}])
    expect(err is None and got == {'T-1': {}}, f'解法の列が無く明示の指定も無いときの取り込みが止まった：{err}')

# 3. 書き出したデータ全体の整合
data = json.loads((ROOT / 'data/techniques.json').read_text())
index = {e['id']: e for e in json.loads((ROOT / 'data/index.json').read_text())['problems']}
main, linked = defaultdict(list), defaultdict(list)
for t in data['techniques']:
    for i in t['main']:
        main[i].append(t['id'])
    for i in t['ids']:
        linked[i].append(t['id'])
for i, ms in main.items():
    expect(len(ms) == 1, f'{i} の主な解法が {len(ms)} つある（{ms}）')
    expect(all(m in linked[i] for m in ms), f'{i} の主な解法が結びつく解法に無い')
cards = json.loads((ROOT / 'content/techniques.json').read_text())['techniques']
name2id = {x: t['id'] for t in cards for x in [t['id'], t['name'], *t.get('former', [])]}
for w in (NO_MAIN, NO_SUPPORT):
    expect(w not in name2id, f'予約語「{w}」が解法カードの ID・名前・旧 ID にある')
probs = {}
for f in (ROOT / 'content/problems').glob('*.json'):
    for p in json.loads(f.read_text()):
        if p['quality']['status'] == 'published' and p['id'] in index:
            probs[p['id']] = p
explicit = {i for i, p in probs.items() if technique_spec(p) != (MISSING, MISSING)}
expect(set(data['manual']) == explicit, '明示の指定（主か補助を書いた問題）と data の manual が合わない')
expect(set(data.get('nomain', [])) == {i for i in explicit if probs[i].get('technique_main', MISSING) is None},
       '明示の「主な解法なし」と data の nomain が合わない')
import tags as TG  # noqa: E402
cmap = TG.canonical_map(TG.load(ROOT / 'content'))
t2t, tn = {}, {}
for t in cards:
    for x in [t['id'], t['name'], *t.get('former', [])]:
        tn[x] = t['id']
    weak = {TG.to_canonical(w, cmap) for w in t.get('weak', [])}
    for tg in t['tags']:
        c = TG.to_canonical(tg, cmap)
        t2t.setdefault(c, []).append((t['id'], c in weak))
n_auto = 0
for i, p in probs.items():
    errs = spec_errors(p, tn)
    expect(not errs, f'{i}: 解法の指定の誤り {errs}')
    how, ms, m, _ = select_techniques(*technique_spec(p), index[i].get('tg', []), t2t, tn)
    expect(main.get(i, []) == m, f'{i}: 主な解法が {main.get(i, [])}（規則では {m}・{how}）')
    expect(sorted(linked.get(i, [])) == sorted(ms), f'{i}: 結びつく解法が規則と違う')
    n_auto += how == 'auto'

# 4. EUCLEA：独自に作った問題（出典の種類が空欄）には「主な解法」を明示している。主はその指定どおり
#    院試類題（provenance.rights = adapted）は指定が無ければタグから自動（3. で規則どおりかを確かめる）
for i, p in probs.items():
    m = p.get('technique_main', MISSING)
    if p.get('provenance', {}).get('rights') == 'adapted' and m is MISSING:
        continue
    expect(m not in (MISSING, None), f'{i}: 主な解法が明示されていない')
    expect(m in (MISSING, None) or main.get(i) == [tn.get(m)], f'{i}: 主な解法が {main.get(i)}（指定 {m}）')

# 5. タグの無い解法カードは、指定した問題にだけ結びつく
for t in cards:
    if t.get('tags'):
        continue
    named = {i for i in explicit if any(name2id.get(x) == t['id'] for x in
                                        [probs[i].get('technique_main'), *(probs[i].get('technique_support') or [])] if x)}
    dc = next((c for c in data['techniques'] if c['id'] == t['id']), None)
    expect(dc is not None, f'解法カード {t["id"]} が data/techniques.json に無い（再ビルドが必要）')
    expect(dc is None or set(dc['ids']) == named, f'タグの無い {t["id"]} の結びつきが「主な解法」「補助の解法」の指定と違う')

for b in bad:
    print('✗', b)
print(f'解法の結びつき（明示の指定 {len(explicit)}問：うち主な解法なし {len(data.get("nomain", []))}）・自動 {n_auto}問・'
      + ('OK' if not bad else f'{len(bad)}件合わない'))
sys.exit(1 if bad else 0)
