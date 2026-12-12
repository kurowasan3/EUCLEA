#!/usr/bin/env python3
"""docs/coverage.md（手書きの網羅表）とアクチュアリーの「単元」から content/syllabus.json を作る（初回の移行用）。

一度作ったあとは content/syllabus.json が正（単元ID は変えない）。docs/coverage.md は
tools/coverage_report.py が syllabus.json から書き出す。

  python3 tools/syllabus_from_coverage.py            # syllabus.json が無いときだけ作る
  python3 tools/syllabus_from_coverage.py --force    # 作り直す（単元ID が振り直されるので注意）
"""
import json, re, sys, glob
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'content' / 'syllabus.json'


def main():
    if OUT.exists() and '--force' not in sys.argv:
        print(f'{OUT.relative_to(ROOT)} はすでにある（作り直すときは --force）')
        return 0
    tx = json.loads((ROOT / 'content' / 'taxonomy.json').read_text(encoding='utf-8'))
    subj_name = {s['id']: s['name'] for s in tx['subjects']}
    by_name = {(f['subject'], f['name']): f['key'] for f in tx['fields']}
    probs = {}
    for fp in sorted(glob.glob(str(ROOT / 'content' / 'problems' / '*.json'))):
        for p in json.loads(Path(fp).read_text(encoding='utf-8')):
            probs[p['id']] = p
    units = {f['key']: [] for f in tx['fields']}
    subject = field = None
    for line in (ROOT / 'docs' / 'coverage.md').read_text(encoding='utf-8').splitlines():
        if line.startswith('## '):
            subject = line[3:].strip()
        elif line.startswith('### '):
            name = re.sub(r'（\d+/\d+ 単元）$', '', line[4:].strip())
            field = by_name.get((subject, name))
            if field is None:
                raise SystemExit(f'分野が見つからない：{subject} / {name}')
        elif m := re.match(r'- \[( |x)\] (.+?) — (.+)$', line):
            rest = m.group(3)
            ids = [] if m.group(1) == ' ' else re.findall(r'\b[A-Z][A-Z0-9]-\d{2}-\d{3}\b', rest)
            note = re.sub(r'\b[A-Z][A-Z0-9]-\d{2}-\d{3}\b', '', rest).strip(' ,、') if m.group(1) == 'x' else ''
            note = re.sub(r'^[（(](.*)[)）]$', r'\1', note.replace('）, ', '）').strip(' ,'))
            for i in ids:
                if i not in probs:
                    raise SystemExit(f'{field} の単元「{m.group(2)}」の問題 {i} が無い')
            units[field].append({'name': m.group(2).strip(), 'problems': ids, **({'note': note} if note else {})})
    # アクチュアリー：問題の「単元」列（unit）から
    for p in probs.values():
        if p.get('unit') and not any(u['name'] == p['unit'] for u in units[p['field']]):
            units[p['field']].append({'name': p['unit'], 'problems': []})
        if p.get('unit'):
            u = next(u for u in units[p['field']] if u['name'] == p['unit'])
            u['problems'].append(p['id'])
    fields = []
    for f in tx['fields']:
        us = [{'id': f"{f['key']}.u{n:02d}", **u} for n, u in enumerate(units[f['key']], 1)]
        fields.append({'field': f['key'], 'name': f['name'], 'subject': subj_name.get(f['key'][:2], f['subject']), 'units': us})
    data = {
        'schema': 'euclea.syllabus/1',
        'note': '単元の一覧と、単元ごとの問題。単元ID（<分野ID>.uNN）は変えない・再利用しない。'
                'importance は 1=周辺 2=標準 3=中核（院試・他分野の土台）。target は難易度別の目標問題数（未設定なら coverage_report.py の既定）。',
        'fields': fields,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    n = sum(len(f['units']) for f in fields)
    print(f'{OUT.relative_to(ROOT)}：{len(fields)}分野・{n}単元')
    return 0


if __name__ == '__main__':
    sys.exit(main())
