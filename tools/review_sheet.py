#!/usr/bin/env python3
"""人による確認のシート（読む用の Markdown と記入用の CSV）を作る。手引きは docs/REVIEW_GUIDE.md。

  python3 tools/review_sheet.py --pilot docs/review/pilot-01        # 試行の20問（下の選び方）を pilot-01.md・pilot-01.csv に
  python3 tools/review_sheet.py --ids AN-01-001,AL-01-013 docs/review/batch-02   # 問題を指定して

試行の選び方（決まった手順。乱数を使わない）：
  収録計画の段階 A（土台の8分野：微分積分学・多変数解析・実解析・複素解析・線形代数・群論・集合と位相・確率論）の
  中核単元（syllabus.json の importance 3）に入っている問題から、分野ごとの数（QUOTA）だけ、単元の優先度の高い順に選ぶ。
  同じ分野では難易度が偏らないように、まだ選んでいない難易度を先にとる。証明の小問を含む問題を合わせて6問以上にする。
確認シートには問題文・答え・解説・確認項目と一般的な確認事項だけを載せ、AI による問題別の注意点・事前分析は載せない
（確認者の判断を誘導しないため）。AI の事前分析は --ai-notes で別のファイルに書き、確認者が判定を確定するまで見せない：
  python3 tools/review_sheet.py --ai-notes AN-01-001,AN-01-014 /tmp/ai-notes.md     # リポジトリの外だけ（中は断る）
Markdown は GitHub で数式が表示される形に寄せる（\\[ \\] → $$、enumerate → (1)(2)…）。崩れる式はアプリで開いて見る（各問題のリンク）。
"""
import csv, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
APP = 'https://kurowasan3.github.io/EUCLEA/'
QUOTA = {'AN-01': 3, 'AL-08': 3, 'AN-02': 3, 'OT-20': 3, 'GE-14': 2, 'AN-03': 2, 'AN-04': 2, 'AL-09': 2}
LV_UNIV = ['基礎', '標準', '演習', '院試', '院試難関']
LV_EXAM = {1: '易', 2: '標準', 3: '難'}


def load(p):
    return json.loads((ROOT / p).read_text(encoding='utf-8'))


def md_tex(t):
    t = t or ''
    t = re.sub(r'\\\[(.*?)\\\]', lambda m: '\n$$\n' + m.group(1).strip() + '\n$$\n', t, flags=re.S)
    t = re.sub(r'\\begin\{enumerate\}\s*', '\n', t)
    t = re.sub(r'\s*\\end\{enumerate\}', '\n', t)
    k = 0
    def item(m):
        nonlocal k
        k += 1
        return f'\n\n({k}) '
    t = re.sub(r'\s*\\item\s*', item, t)
    t = re.sub(r'\\textbf\{([^{}]*)\}', r'**\1**', t)
    t = re.sub(r'\\emph\{([^{}]*)\}', r'*\1*', t)
    t = t.replace('\\\\', '  \n')
    return re.sub(r'\n{3,}', '\n\n', t).strip()


def pick_pilot(probs, syl, rep):
    pri = {u['id']: u['priority'] for u in rep['units']}
    chosen = []
    for field, q in QUOTA.items():
        f = next(x for x in syl['fields'] if x['field'] == field)
        units = sorted([u for u in f['units'] if u.get('importance') == 3 and u['problems']], key=lambda u: (-pri.get(u['id'], 0), u['id']))
        cands = []
        for u in units:
            for pid in u['problems']:
                if pid in probs and pid not in cands and pid not in chosen:
                    cands.append(pid)
        got, lvs = [], set()
        for pid in cands:          # まだ選んでいない難易度を先に
            if len(got) < q and probs[pid]['level'] not in lvs:
                got.append(pid); lvs.add(probs[pid]['level'])
        for pid in cands:
            if len(got) < q and pid not in got:
                got.append(pid)
        chosen += got
    # 証明の小問を含む問題が6問未満なら、同じ分野の候補と入れ替える（同じ分野・中核単元のまま）
    need_proof = lambda pid: 'proof' in RS.required_scope(probs[pid])
    if sum(map(need_proof, chosen)) < 6:
        for field in QUOTA:
            f = next(x for x in syl['fields'] if x['field'] == field)
            extra = [pid for u in f['units'] if u.get('importance') == 3 for pid in u['problems'] if pid in probs and need_proof(pid) and pid not in chosen]
            mine = [pid for pid in chosen if probs[pid]['field'] == field and not need_proof(pid)]
            if extra and mine and sum(map(need_proof, chosen)) < 6:
                chosen[chosen.index(mine[-1])] = extra[0]
    return chosen


def sheet(ids, out, title, note):
    probs = RS.load_problems(ROOT)
    syl = load('content/syllabus.json')
    tax = {f['key']: f for f in load('content/taxonomy.json')['fields']}
    cards = {c['id']: c for c in load('content/techniques.json')['techniques']}
    units_of = {}
    for f in syl['fields']:
        for u in f['units']:
            for pid in u['problems']:
                units_of.setdefault(pid, []).append(f"{u['id']} {u['name']}" + (' ★中核' if u.get('importance') == 3 else ''))
    human = (RS.load_human(ROOT).get('results') or {})
    L = [f'# {title}', '', note, '',
         '確認の手引き：[REVIEW_GUIDE.md](../REVIEW_GUIDE.md)。記入は同じ名前の CSV（Excel で開ける）。',
         '6項目（問題文・解答・証明・解説・難易度・分類）を**独立に**評価する。値は OK／要修正／未確認（空欄）／該当なし（証明だけ）。',
         'GitHub で式が崩れるときは、各問題の「アプリで開く」で見る。', '',
         '| # | 問題ID | 分野 | 難易度 | 証明の小問 | 今の状態 |', '|---|---|---|---|---|---|']
    for k, pid in enumerate(ids, 1):
        p = probs[pid]
        exam = not p['field'][:2] in ('AN', 'AL', 'GE', 'OT')
        lv = LV_EXAM.get(p['level']) if exam else LV_UNIV[p['level']]
        L.append(f"| {k} | [{pid}](#{pid.lower()}) | {tax[p['field']]['name']} | {lv} | {'あり' if 'proof' in RS.required_scope(p) else 'なし'} | {RS.LABEL[RS.state_of(p, human.get(pid))[0]]} |")
    L.append('')
    for k, pid in enumerate(ids, 1):
        p = probs[pid]
        exam = not p['field'][:2] in ('AN', 'AL', 'GE', 'OT')
        lv = LV_EXAM.get(p['level']) if exam else LV_UNIV[p['level']]
        mc = cards.get(p.get('technique_main') or '')
        sup = [cards[x]['name'] for x in p.get('technique_support') or [] if x in cards]
        proof = 'proof' in RS.required_scope(p)
        L += ['---', '', f'## {pid}', '',
              f"**{k}. {p.get('theme', '')}**　{tax[p['field']]['subject']}・{tax[p['field']]['name']}　難易度 {lv}（{p['level']}）・目安 {p.get('minutes', '?')}分　[アプリで開く]({APP}#ids={pid})", '',
              f"- 単元：{'／'.join(units_of.get(pid, ['（単元表に無い）']))}",
              f"- 主な解法：{mc['name'] + '（' + mc['id'] + '）' if mc else 'なし'}" + (f"　補助：{'・'.join(sup)}" if sup else ''),
              f"- タグ：{'・'.join(p.get('tags') or [])}",
              f"- 証明の小問：{'**あり**（証明の項目も確認する）' if proof else 'なし（証明は「該当なし」）'}",
              f"- 照合値：`{RS.content_hash(p)}`（記録したときの内容。直すと変わる）", '']
        L += ['### 問題文', '', md_tex(p['statement']['tex']), '',
              '### 答え', '', md_tex(p['answer']['tex']), '',
              '### 入力用の答え', '', '```', (p.get('grading') or {}).get('spec', ''), '```', '',
              '### 解説', '', md_tex(p['solutions'][0]['tex'] if p.get('solutions') else ''), '']
        for s_ in (p.get('solutions') or [])[1:]:
            L += [f"### 別解（{s_.get('id')}）", '', md_tex(s_.get('tex')), '']
        L += ['### 核となるアイデア（アプリのヒント）', '', md_tex((p.get('idea') or {}).get('tex', '')), '',
              '### 確認', '',
              '| 項目 | 見ること | 評価 |', '|---|---|---|',
              '| 問題文 | 仮定・量化記号・記号と定義の流儀・答えの一意性 | |',
              '| 解答 | 計算し直し・場合分けと境界・十分性・入力用の答えとの一致 | |',
              f"| 証明 | {'定理の適用条件・収束の条件・論理の向き・反例・「記述：要点」との対応' if proof else '（該当なし）'} | {'' if proof else '該当なし'} |",
              '| 解説 | 方針・省略の大きさ・定理の名前と仮定の確認・誤解を招く表現 | |',
              '| 難易度 | 対象レベル・想定時間 | |',
              '| 分類 | 単元・分野・主な解法・タグ | |', '']
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.with_suffix('.md').write_text('\n'.join(L) + '\n', encoding='utf-8')
    with open(out.with_suffix('.csv'), 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.writer(fh)
        from record_review import HEAD, EXTRA
        w.writerow(HEAD + EXTRA)
        for pid in ids:
            w.writerow([pid, '', '', '', '', '' if 'proof' in RS.required_scope(probs[pid]) else '該当なし', '', '', '', ''] + [''] * len(EXTRA))
    return ids


def ai_notes_path_error(out):
    """AI の事前分析の出力先はリポジトリの外だけ（リポジトリの中なら、どこでも断る。シンボリックリンクは解決して判定）"""
    target = Path(out).expanduser().resolve()
    if target == ROOT.resolve() or target.is_relative_to(ROOT.resolve()):
        return f'AI の事前分析はリポジトリの外に書く（{target} はリポジトリの中。例：/tmp/ai-notes.md）'
    return None


def ai_notes(ids, out):
    """AI による事前分析（今は解法カードの注意点）を、確認シートとは別のファイルに書く。
    確認者が判定を確定する前には見せない（docs/REVIEW_GUIDE.md §5）。リポジトリには置かない前提で、出力先を必ず指定する。"""
    probs = RS.load_problems(ROOT)
    cards = {c['id']: c for c in load('content/techniques.json')['techniques']}
    L = ['# AI による事前分析（確認者が判定を確定したあとに開く）', '',
         'この内容は AI が作成した解法カードの注意点で、人の確認を受けていない。確認の判定の根拠にしない。', '']
    for pid in ids:
        mc = cards.get(probs[pid].get('technique_main') or '')
        L += [f'## {pid}', '', (mc or {}).get('caution') or '（なし）', '']
    Path(out).write_text('\n'.join(L) + '\n', encoding='utf-8')


def main():
    args = sys.argv[1:]
    if '--pilot' in args:
        out = args[args.index('--pilot') + 1]
        probs = RS.load_problems(ROOT)
        ids = pick_pilot(probs, load('content/syllabus.json'), load('docs/audit/coverage-report.json'))
        sheet(ids, out, '確認シート：試行（20問）',
              '人による確認の運用（[手引き](../REVIEW_GUIDE.md)）を試すための20問。収録計画の段階 A（土台の8分野）の中核単元から、'
              '`tools/review_sheet.py --pilot` の決まった手順で選んだ（分野ごとの数・単元の優先度・難易度の偏りを避ける・証明の小問を含む問題を6問以上）。'
              'このシートには AI による問題別の注意点・事前分析を載せていない（手引き §1-6）。')
    elif '--ids' in args:
        ids = args[args.index('--ids') + 1].split(',')
        out = [a for a in args if not a.startswith('--') and a != args[args.index('--ids') + 1]][0]
        sheet(ids, out, f'確認シート（{len(ids)}問）', '')
    elif '--ai-notes' in args:
        i = args.index('--ai-notes')
        ids, out = args[i + 1].split(','), args[i + 2]
        err = ai_notes_path_error(out)
        if err:
            print(err); return 1
        ai_notes(ids, out)
    else:
        print(__doc__); return 2
    print(f'{len(ids)}問：{",".join(ids)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
