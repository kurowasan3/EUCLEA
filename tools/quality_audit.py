#!/usr/bin/env python3
"""大学数学の問題の質の監査：全数の機械集計と、層化標本の AI による判定の集計。

  python3 tools/quality_audit.py --sample [出力フォルダ]   層化標本（乱数の種は固定）の ID と本文を書き出す
  python3 tools/quality_audit.py --write                   docs/audit/quality-audit.json と quality-audit-tables.md を作る
  python3 tools/quality_audit.py --check                   判定の記録の形と、標本が今の決め方で再現できるかを確かめる

機械集計は言葉の有無で数えたもの（問いの形の目安）で、数学的な正しさ・難しさの判定ではない。
標本の判定（docs/audit/quality-audit-judgments.json）は AI によるもので、人による確認ではない（content/quality/human.json とは無関係）。
"""
import collections
import hashlib
import json
import random
import re
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUD = ROOT / 'docs/audit'
JUDGE = AUD / 'quality-audit-judgments.json'
SEED = 'euclea-quality-2026-12-26'
SUBJECTS = ('AN', 'AL', 'GE', 'OT', 'AG')
PER_CELL = {('adapted', 2): 1, ('adapted', 3): 2, ('adapted', 4): 2, ('own', 3): 1, ('own', 4): 1}
# この監査のあとに足した問題。標本は「監査した時点」の問題から選ぶので除く
ADDED_AFTER = AUD / 'quality-added.json'

PATTERNS = {
    'proof': r'示せ|証明せよ|証明し|示し[，,．て]|確かめよ|説明せよ|導け',
    'counterexample': r'反例|成り立たない(?:こと|例)|でない例|ならない例|例を(?:一つ|1つ|ひとつ|挙|与|作|構成|示)|構成せよ',
    'judge': r'正しいか|成り立つか|判定せよ|存在するか|言えるか|真偽|必要十分',
    'drop_hypothesis': r'仮定を|条件を(?:外|除|弱|落)|外す|外せない|除く(?:と|こと)|必要であること',
    'generalize': r'一般(?:に|の|化)',
    'strategy_given': r'を用いて(?:示せ|求めよ|計算せよ)|を利用して|に注意して|とおいて|を使って|を適用して|ヒント',
}
HANDWAVE = r'明らか|容易に|簡単に(?:分|わ)か|同様に(?:示|分|わ)|自明に'


def load_problems():
    out = []
    for f in sorted((ROOT / 'content/problems').glob('*.json')):
        d = json.loads(f.read_text(encoding='utf-8'))
        out += d if isinstance(d, list) else d.get('problems', [])
    return [p for p in out if p['field'][:2] in SUBJECTS and p['quality']['status'] == 'published']


def cohort(p):
    return 'adapted' if p.get('provenance', {}).get('rights') == 'adapted' else 'own'


def norm(s):
    return re.sub(r'\s+|\\,|\\!|\\;|\\displaystyle', '', s).replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac')


def title_leaks(p):
    """題名の数式のうち、問題文に無く答えにある部分（題名が答えを明かしている疑い。下限の目安）"""
    q, a = norm(p['statement']['tex']), norm(p['answer']['tex'])
    out = []
    for fr in re.findall(r'\$([^$]+)\$', p.get('theme') or ''):
        fr = norm(fr)
        for x in [fr] + fr.split('=')[1:]:
            if len(x) >= 2 and re.search(r'\d|\\', x) and x not in q and x in a:
                out.append(x)
    return out


def items(p):
    return max(1, len(re.findall(r'\\item\b', p['statement']['tex'])))


def machine(p):
    q, s, k = p['statement']['tex'], p['solutions'][0]['tex'] if p['solutions'] else '', (p.get('idea') or {}).get('tex', '')
    m = {n: bool(re.search(r, q)) for n, r in PATTERNS.items()}
    m['computation_only'] = not any(m[x] for x in ('proof', 'counterexample', 'judge'))
    m['solution_equals_idea'] = s.strip() == k.strip()
    n = items(p)
    m['solution_covers_items'] = n == 1 or all(f'({i})' in s for i in range(1, n + 1))
    m['handwave'] = bool(re.search(HANDWAVE, s))
    m['title_leak'] = bool(title_leaks(p))
    m['mentions_original'] = bool(re.search(r'原題|元の問題', q + s + p['answer']['tex'] + (p.get('theme') or '')))
    m['self_graded_only'] = 'grading' not in p
    return m


def sample(ps):
    added = set(json.loads(ADDED_AFTER.read_text(encoding='utf-8'))['ids']) if ADDED_AFTER.exists() else set()
    cells = collections.defaultdict(list)
    for p in ps:
        if p['id'] not in added:
            cells[(p['field'], cohort(p), p['level'])].append(p['id'])
    out = []
    for key in sorted(cells):
        n = PER_CELL.get(key[1:], 0)
        ids = sorted(cells[key])
        seed = int(hashlib.sha256(f'{SEED}:{key}'.encode()).hexdigest()[:12], 16)
        out += random.Random(seed).sample(ids, min(n, len(ids)))
    return out


def pct(a, b):
    return f'{100 * a / b:.1f}%' if b else '—'


def aggregate(ps):
    r = {'fields': {}, 'machine': {}}
    for c in ('own', 'adapted'):
        for lv in range(5):
            L = [p for p in ps if cohort(p) == c and p['level'] == lv]
            if not L:
                continue
            ms = [machine(p) for p in L]
            r['machine'][f'{c}/{lv}'] = {'n': len(L), 'solutionMedianChars': statistics.median(len(p['solutions'][0]['tex']) for p in L),
                                         **{k: sum(m[k] for m in ms) for k in ms[0]}}
    for f in sorted({p['field'] for p in ps}):
        L = [p for p in ps if p['field'] == f]
        r['fields'][f] = {'n': len(L), 'levels': [sum(p['level'] == i for p in L) for i in range(5)],
                          'solutionEqualsIdea': sum(machine(p)['solution_equals_idea'] for p in L)}
    return r


def report(ps):
    names = {f['key']: f['name'] for f in json.loads((ROOT / 'content/taxonomy.json').read_text(encoding='utf-8'))['fields']}
    r = aggregate(ps)
    L = ['# 質の監査の集計（自動生成）', '', '`python3 tools/quality_audit.py --write` が作る。手で直さない。読み方と結論は [quality-audit-2026-12-26.md](quality-audit-2026-12-26.md)。', '',
         '## 分野×難易度（公開・大学数学と大学院）', '', '| 分野 | 計 | 0 | 1 | 2 | 3 | 4 | 4 の割合 | 解説＝アイデアと同文 |', '|---|--:|--:|--:|--:|--:|--:|--:|--:|']
    for f, d in r['fields'].items():
        L.append(f'| {f} {names[f]} | {d["n"]} | ' + ' | '.join(map(str, d['levels'])) + f' | {pct(d["levels"][4], d["n"])} | {pct(d["solutionEqualsIdea"], d["n"])} |')
    keys = [('proof', '証明・説明を求める'), ('counterexample', '反例・例・構成'), ('judge', '真偽・存在・必要十分'), ('drop_hypothesis', '仮定の変更'), ('generalize', '「一般に」'),
            ('strategy_given', '方針を問題文が指定'), ('computation_only', '計算だけ（証明・反例・判定なし）'), ('solution_equals_idea', '解説＝アイデアと同文'), ('solution_covers_items', '解説が全小問に触れる'),
            ('handwave', '「明らか」等'), ('title_leak', '題名が答えを明かす疑い'), ('mentions_original', '「原題」等の語'), ('self_graded_only', '自動採点なし')]
    cols = list(r['machine'])
    L += ['', '## 問いと解説の形（全数・語の有無による目安）', '', '| 指標 | ' + ' | '.join(c.replace('own', '独自').replace('adapted', '類題') for c in cols) + ' |', '|---|' + '--:|' * len(cols),
          '| 問題数 | ' + ' | '.join(str(r['machine'][c]['n']) for c in cols) + ' |', '| 解説の文字数の中央値 | ' + ' | '.join(f'{r["machine"][c]["solutionMedianChars"]:g}' for c in cols) + ' |']
    for k, ja in keys:
        L.append(f'| {ja} | ' + ' | '.join(pct(r['machine'][c][k], r['machine'][c]['n']) for c in cols) + ' |')
    if JUDGE.exists():
        J = json.loads(JUDGE.read_text(encoding='utf-8'))['judgments']
        G = collections.OrderedDict((k, []) for k in ('own/3', 'own/4', 'adapted/2', 'adapted/3', 'adapted/4'))
        for j in J:
            G[f'{j["cohort"]}/{j["level"]}'].append(j)
        L += ['', f'## 層化標本 {len(J)}問の判定（AI による判定。人の確認ではない）', '', '| 指標 | ' + ' | '.join(k.replace('own', '独自').replace('adapted', '類題') for k in G) + ' |', '|---|' + '--:|' * len(G),
              '| 標本数 | ' + ' | '.join(str(len(v)) for v in G.values()) + ' |']
        rows = [('誤りの指摘あり', lambda j: j['correct'] == 'error'), ('正しさを判断できない', lambda j: j['correct'] == 'unsure'), ('解説が完結', lambda j: j['solution'] == 2),
                ('解説は骨子だけ', lambda j: j['solution'] == 0), ('定理の条件を明示（要る問題のうち）', None), ('方針の発見が要る（2以上）', lambda j: j['discovery'] >= 2), ('概念を2つ以上つなぐ', lambda j: j['concepts'] >= 2),
                ('定型だけで解ける', lambda j: j['routine']), ('単独で解ける', lambda j: j['selfContained']), ('ラベルより易しい', lambda j: j['judgedLevel'] < j['level']), ('ラベルより難しい', lambda j: j['judgedLevel'] > j['level'])]
        for ja, fn in rows:
            if fn is None:
                L.append(f'| {ja} | ' + ' | '.join(pct(sum(j['conditions'] == 'yes' for j in v), sum(j['conditions'] != 'na' for j in v)) for v in G.values()) + ' |')
            else:
                L.append(f'| {ja} | ' + ' | '.join(pct(sum(map(fn, v)), len(v)) for v in G.values()) + ' |')
        L += ['', '判定した難易度の分布（行：ラベル、列：AI が判定した難易度）', '', '| ラベル | 0 | 1 | 2 | 3 | 4 |', '|---|--:|--:|--:|--:|--:|']
        for k, v in G.items():
            L.append(f'| {k.replace("own", "独自").replace("adapted", "類題")} | ' + ' | '.join(str(sum(j['judgedLevel'] == i for j in v)) for i in range(5)) + ' |')
        c = collections.Counter(j['action'] for j in J)
        L += ['', '処置の候補：' + '・'.join(f'{ja} {c[k]}' for k, ja in (('keep', '維持'), ('revise', '改訂'), ('advance', '発展化'), ('replace', '置換'))) + '。', '',
              '### 標本と判定の一覧', '', '| ID | ラベル | 判定 | 正しさ | 解説(0-2) | 発見(0-3) | 処置 | メモ |', '|---|--:|--:|---|--:|--:|---|---|']
        for j in J:
            L.append(f'| {j["id"]} | {j["level"]} | {j["judgedLevel"]} | {j["correct"]} | {j["solution"]} | {j["discovery"]} | {j["action"]} | {j["note"].replace("|", "∣")} |')
    return r, '\n'.join(L) + '\n'


FIELDS = {'correct': ('ok', 'error', 'unsure'), 'solution': (0, 1, 2), 'conditions': ('yes', 'no', 'na'), 'discovery': (0, 1, 2, 3), 'concepts': (1, 2, 3), 'routine': (True, False),
          'selfContained': (True, False), 'judgedLevel': (0, 1, 2, 3, 4), 'action': ('keep', 'revise', 'advance', 'replace')}


def check(ps):
    errs = []
    J = json.loads(JUDGE.read_text(encoding='utf-8'))
    by = {p['id']: p for p in ps}
    got = [j['id'] for j in J['judgments']]
    if len(set(got)) != len(got):
        errs.append('判定に同じ ID が2回ある')
    if J.get('by') != 'ai':
        errs.append('判定の by は ai でなければならない')
    if J.get('ids') != sorted(got):
        errs.append('標本の ID の一覧と判定が合わない')
    for j in J['judgments']:
        if j['id'] not in by:
            errs.append(f'{j["id"]}：公開中の問題に無い')
        for k, ok in FIELDS.items():
            if j.get(k) not in ok:
                errs.append(f'{j["id"]}：{k} の値 {j.get(k)!r}')
    # 標本の再現：監査した時点の level で選んだので、level を変えた問題は記録の level に戻して選び直す
    was = {j['id']: j['level'] for j in J['judgments']} | J.get('relabeled', {})
    if sorted(sample([{**p, 'level': was.get(p['id'], p['level'])} for p in ps])) != J['ids']:
        errs.append('標本が今の決め方で再現できない（問題を足したら docs/audit/quality-added.json に ID を書く）')
    r, md = report(ps)
    if (AUD / 'quality-audit-tables.md').read_text(encoding='utf-8') != md:
        errs.append('docs/audit/quality-audit-tables.md が古い → python3 tools/quality_audit.py --write')
    for e in errs:
        print('  ', e)
    print(f'質の監査：標本 {len(got)}問' + ('' if not errs else f'、問題 {len(errs)}件'))
    return 1 if errs else 0


def main():
    ps = load_problems()
    if '--sample' in sys.argv:
        ids = sample(ps)
        by = {p['id']: p for p in ps}
        i = sys.argv.index('--sample')
        out = Path(sys.argv[i + 1]) if len(sys.argv) > i + 1 else None
        if out:
            out.mkdir(parents=True, exist_ok=True)
            for s in SUBJECTS:
                L = [by[x] for x in ids if by[x]['field'][:2] == s]
                (out / f'sample-{s}.json').write_text(json.dumps([{'id': p['id'], 'field': p['field'], 'cohort': cohort(p), 'level': p['level'], 'theme': p['theme'], 'q': p['statement']['tex'],
                                                                  'a': p['answer']['tex'], 's': p['solutions'][0]['tex']} for p in L], ensure_ascii=False, indent=1), encoding='utf-8')
        print(len(ids), collections.Counter(by[x]['field'][:2] for x in ids))
        return 0
    if '--check' in sys.argv:
        return check(ps)
    r, md = report(ps)
    if '--write' in sys.argv:
        (AUD / 'quality-audit.json').write_text(json.dumps(r, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        (AUD / 'quality-audit-tables.md').write_text(md, encoding='utf-8')
    else:
        print(md)
    return 0


if __name__ == '__main__':
    sys.exit(main())
