#!/usr/bin/env python3
"""解説が要点だけの問題（b.ol）・題名が答えを明かす疑いのある問題（e.tl）の印が、content の実際の内容と合っているかを確かめる。"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
import build_app_data as BA  # noqa: E402
import quality_audit as QA  # noqa: E402

base = {'id': 'AN-01-999', 'field': 'AN-01', 'level': 3, 'kind': 'written', 'minutes': 5, 'tags': [], 'theme': r'積分の値 $\frac{\pi}{2}$', 'topic': '',
        'statement': {'tex': '積分を求めよ．'}, 'answer': {'tex': r'$\frac{\pi}{2}$'}, 'solutions': [{'id': 'main', 'kind': 'main', 'tex': '留数定理．'}], 'idea': {'tex': '留数定理．'},
        'provenance': {'method': 'AI作成'}, 'quality': {'status': 'published'}}
assert QA.title_leaks(base), '題名の値が答えにあり問題文に無いなら疑いあり'
assert not QA.title_leaks({**base, 'statement': {'tex': r'値が $\frac{\pi}{2}$ であることを示せ．'}}), '問題文に書いてある値は疑いにしない'
assert not QA.title_leaks({**base, 'theme': '留数定理による実積分'}), '数式の無い題名は疑いにしない'

content = {}
for f in (ROOT / 'content/problems').glob('*.json'):
    for p in json.loads(f.read_text(encoding='utf-8')):
        content[p['id']] = p
index = {e['id']: e for e in json.loads((ROOT / 'data/index.json').read_text(encoding='utf-8'))['problems']}
_, bodies, bad = BA.load_bodies_checked(ROOT / 'data')
assert not bad, bad[:5]
n_ol = n_tl = 0
for pid, e in index.items():
    p = content[pid]
    body = bodies[pid][1] if isinstance(bodies[pid], (tuple, list)) else bodies[pid]
    outline = bool(p['solutions']) and p['solutions'][0]['tex'].strip() == (p.get('idea') or {}).get('tex', '').strip() != ''
    assert bool(body.get('ol')) == outline, f'{pid}：要点だけの印'
    assert bool(e.get('tl')) == bool(QA.title_leaks(p)), f'{pid}：題名の印'
    n_ol += outline
    n_tl += bool(e.get('tl'))
added = json.loads((ROOT / 'docs/audit/quality-added.json').read_text(encoding='utf-8'))['ids']
revised = json.loads((ROOT / 'docs/audit/quality-revised.json').read_text(encoding='utf-8'))['revised']
for pid in added + [r['id'] for r in revised if r['solutionRewritten']]:
    p = content[pid]
    assert p['solutions'][0]['tex'] != p['idea']['tex'], f'{pid}：解説がアイデアと同じ'
    assert QA.machine(p)['solution_covers_items'], f'{pid}：解説がすべての小問に触れていない'
    # 非公開の問題はアプリの索引に無いので、題名は中身から直接調べる
    assert not QA.title_leaks(p), f'{pid}：題名が答えを明かしている'
    assert pid in index or p['quality']['status'] == 'hidden', f'{pid}：索引に無い'
    assert p['quality']['checks']['human'] is False and p['quality']['verified'] is False, f'{pid}：人の確認を AI が付けてはいけない'
print(f'解説が要点だけ {n_ol}問・題名を伏せる {n_tl}問：印と内容が一致。追加 {len(added)}問・改訂 {len(revised)}問を確認')
