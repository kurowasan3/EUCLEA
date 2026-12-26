#!/usr/bin/env python3
"""質の監査で足した・直した問題を、管理表（xlsx。リポジトリには無い）へ写すための CSV を書き出す。
  python3 tools/sheet_rows.py > docs/audit/quality-sheet-rows.csv
管理表に写す前に古い管理表から取り込むと、content/ の改訂が元に戻る。問題データは書きかえない。"""
import csv, glob, json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
A = json.loads((ROOT / 'docs/audit/quality-added.json').read_text(encoding='utf-8'))['ids']
R = {r['id']: r['why'] for r in json.loads((ROOT / 'docs/audit/quality-revised.json').read_text(encoding='utf-8'))['revised']}
P = {p['id']: p for f in glob.glob(str(ROOT / 'content/problems/*.json')) for p in json.loads(Path(f).read_text(encoding='utf-8'))}
tex = lambda x: x.get('tex', '') if isinstance(x, dict) else '\n\n'.join(map(tex, x)) if isinstance(x, list) else (x or '')
w = csv.writer(sys.stdout, lineterminator='\n')
w.writerow(['ID', '区分', '分野', '単元・テーマ', '難易度', '想定時間(分)', '問題文（LaTeX）', '答え', '解答・解説', '核となるアイデア',
            '検証:人間確認', '主な解法', '補助の解法', 'タグ', '入力用の答え', '改訂の理由'])
for i in sorted(A) + sorted(R):
    p = P[i]
    w.writerow([i, '新規' if i in A else '改訂', p['field'], p['theme'], p['level'], p['minutes'], tex(p['statement']), tex(p['answer']),
                tex(p['solutions']), tex(p['idea']), '未', p.get('technique_main') or '', '、'.join(p.get('technique_support') or []),
                '、'.join(p.get('tags') or []), json.dumps(p.get('grading'), ensure_ascii=False), R.get(i, '')])
