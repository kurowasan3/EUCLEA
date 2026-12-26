#!/usr/bin/env python3
"""収録状況を実データから集計する（EUCLEA の監査用）。

読むもの：content/（problems・taxonomy・syllabus・techniques・collections）、data/index.json、README.md、js/catalog.js
書くもの：
  docs/audit/coverage-report.json … 集計のすべて（分野・単元・難易度・レビュー状態・目標と不足・優先度）
  docs/coverage.md                … 単元ごとの網羅表（content/syllabus.json から作る。手で直さない）

  python3 tools/coverage_report.py            # 集計して書き出す
  python3 tools/coverage_report.py --check    # 書き出さずに検査だけ（テストで実行。食い違いがあれば終了コード 1）

検査すること：
  - 全問がどこかの単元に入っている／単元が指す問題が存在する／単元ID が重複しない
  - README の問題数・コースごとの数・解法カードの枚数が実データと一致する
  - docs/coverage.md と docs/audit/coverage-report.json が最新（--check のとき）

数値はすべてこのスクリプトの出力から引用する（docs/EUCLEA_*.md も同じ）。推測値は書かない。
"""
import json, re, sys, glob, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

COURSES = [  # js/catalog.js の COURSES と同じ（検査で照合する）
    ('univ', '大学数学', ['解析', '代数', '幾何', 'その他']),
    ('grad', '大学院', ['代数幾何学']),
    ('suken1', '数学検定1級', ['数学検定1級']),
    ('stat', '統計検定', ['統計検定2級', '統計検定準1級', '統計検定1級']),
    ('actuary', 'アクチュアリー（1次）', ['アクチュアリー数学', '生保数理', '損保数理', '年金数理', '会計・経済・投資理論']),
]
UNIV_LEVELS = ['基礎', '標準', '演習', '院試', '院試難関']
EXAM_LEVELS = {1: '易', 2: '標準', 3: '難'}

# 単元ごとの難易度別の目標問題数（importance と分野の profile で決まる）。単元に "target" を書けばそちらが優先。
# 大学数学は [基礎, 標準, 演習, 院試, 院試難関]、検定は [易, 標準, 難]。
TARGETS = {
    'computational': {3: [2, 2, 1, 1, 0], 2: [1, 1, 1, 0, 0], 1: [0, 1, 0, 0, 0]},
    'theoretical':   {3: [0, 2, 2, 1, 0], 2: [0, 1, 1, 1, 0], 1: [0, 0, 1, 0, 0]},
    'exam':          {3: [1, 2, 1], 2: [0, 1, 1], 1: [0, 1, 0]},
    'exam-basic':    {3: [1, 2, 1], 2: [1, 1, 0], 1: [0, 1, 0]},   # 統計検定2級（本番は易・標準が中心）
}
# 院試難関（単元をまたぐ総合問題）は単元ではなく分野ごとに目標を持つ
FIELD_HARD = {'computational': 2, 'theoretical': 3}
# 優先度の重み（docs/EUCLEA_COVERAGE_PLAN.md §5）
W = {'imp': 0.35, 'found': 0.25, 'grad': 0.20, 'stumble': 0.10, 'cheap': 0.10}


sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_state as RS  # noqa: E402


def load(p):
    return json.loads((ROOT / p).read_text(encoding='utf-8'))


def norm_stmt(t):
    t = re.sub(r'\\[a-zA-Z]+', lambda m: m.group(0), t)
    return re.sub(r'[\s　，,．.。、]', '', t)


def shingles(t, k=4):
    return {t[i:i + k] for i in range(max(0, len(t) - k + 1))}


def main():
    check = '--check' in sys.argv
    errors, warns = [], []
    tx = load('content/taxonomy.json')
    syl = load('content/syllabus.json')
    probs = {}
    dup_ids = []
    for fp in sorted(glob.glob(str(ROOT / 'content' / 'problems' / '*.json'))):
        for p in json.loads(Path(fp).read_text(encoding='utf-8')):
            if p['id'] in probs:
                dup_ids.append(p['id'])
            probs[p['id']] = p
    if dup_ids:
        errors.append(f'問題ID の重複：{dup_ids}')
    fields = {f['key']: f for f in tx['fields']}
    subj_of = {k: f['subject'] for k, f in fields.items()}
    course_of_subj = {s: c for c, _, ss in COURSES for s in ss}
    course_of = {k: course_of_subj.get(subj_of[k]) for k in fields}
    for k, c in course_of.items():
        if c is None:
            errors.append(f'分野 {k}（{subj_of[k]}）がどのコースにも入っていない')
    # catalog.js の COURSES と照合
    cat = (ROOT / 'js' / 'catalog.js').read_text(encoding='utf-8')
    for cid, _, ss in COURSES:
        m = re.search(r"\{ id: '%s',[^}]*subjects: \[([^\]]*)\]" % cid, cat)
        got = re.findall(r"'([^']+)'", m.group(1)) if m else None
        if got != ss:
            errors.append(f'コース {cid} の科目が js/catalog.js と違う：{got} ≠ {ss}')

    idx = load('data/index.json')
    app_ids = {e['id'] for e in idx['problems']}
    techs = load('content/techniques.json')
    cards = techs['techniques'] if isinstance(techs, dict) else techs
    card_names = {c['id'] for c in cards} | {c['name'] for c in cards} | {x for c in cards for x in c.get('former', [])}
    dtech = load('data/techniques.json')
    linked_main = {i for c in dtech['techniques'] for i in c.get('main', [])}
    linked_any = {i for c in dtech['techniques'] for i in c.get('ids', [])}

    # ---- 問題ごとの属性 ----
    def lvname(p):
        return EXAM_LEVELS.get(p['level'], str(p['level'])) if course_of[p['field']] not in ('univ', 'grad') else UNIV_LEVELS[p['level']]

    rstate = RS.states(probs, RS.load_human(ROOT))
    syl0 = load('content/syllabus.json')
    in_unit_ids = {i for f in syl0['fields'] for u in f['units'] for i in u['problems']}
    per = {}
    for i, p in probs.items():
        q = p.get('quality', {})
        sols = p.get('solutions') or []
        per[i] = {
            'field': p['field'], 'course': course_of[p['field']], 'level': p['level'],
            'status': q.get('status'),
            'review': rstate[i][0],   # 人による確認（tools/review_state.py。管理表の印・AI の検算からは決めない）
            'answer': bool((p.get('answer') or {}).get('tex', '').strip()),
            'solution': any(s.get('tex', '').strip() for s in sols),
            'alt': max(0, len(sols) - 1),
            'idea': bool((p.get('idea') or {}).get('tex', '').strip()),
            'hints': len(p.get('hints') or []),
            'input': bool((p.get('grading') or {}).get('spec', '').strip()),
            'tech_main': p.get('technique_main'),
            'tech_ok': p.get('technique_main') in card_names if p.get('technique_main') else False,
            'tech_support': len(p.get('technique_support') or []),
            'in_app': i in app_ids,
            'proof': bool(re.search(r'記述', (p.get('grading') or {}).get('spec', ''))),
            'rights': p.get('provenance', {}).get('rights') or 'original',
            'unit': p['id'] in in_unit_ids,
        }

    # ---- 単元 ----
    seen_units = set()
    in_unit = collections.defaultdict(list)
    unit_rows = []
    for f in syl['fields']:
        if f['field'] not in fields:
            errors.append(f'syllabus の分野 {f["field"]} が taxonomy に無い')
            continue
        prof = f.get('profile', 'exam')
        fac = f.get('factors', {})
        for u in f['units']:
            if u['id'] in seen_units:
                errors.append(f'単元ID の重複：{u["id"]}')
            seen_units.add(u['id'])
            for i in u['problems']:
                if i not in probs:
                    errors.append(f'単元 {u["id"]} の問題 {i} が無い')
                else:
                    in_unit[i].append(u['id'])
            imp = u.get('importance', 2)
            tgt = u.get('target') or TARGETS[prof][imp]
            exam = prof.startswith('exam')
            nlv = 3 if exam else 5
            have = [0] * nlv
            for i in u['problems']:
                if i in probs:
                    lv = probs[i]['level'] - 1 if exam else probs[i]['level']
                    if 0 <= lv < nlv:
                        have[lv] += 1
            # 目標の枠を埋める：その難易度の枠が空いていなければ、1つ上・1つ下の段の空きに入れる（難易度の境目は厳密でないため）
            free = list(tgt)
            filled = 0
            for k, h in enumerate(have):
                for _ in range(h):
                    for kk in (k, k + 1, k - 1):
                        if 0 <= kk < nlv and free[kk] > 0:
                            free[kk] -= 1
                            filled += 1
                            break
            need = sum(tgt)
            gap = 1 - filled / need if need else 0.0
            # 難易度の段の不足：目標より少ない段
            short = [(EXAM_LEVELS[k + 1] if exam else UNIV_LEVELS[k], f) for k, f in enumerate(free) if f > 0]
            cheap = 1 - fac.get('cost', 0.5)
            score = 100 * gap * (W['imp'] * imp / 3 + W['found'] * fac.get('found', 0.5) + W['grad'] * fac.get('grad', 0.5)
                                 + W['stumble'] * fac.get('stumble', 0.5) + W['cheap'] * cheap)
            unit_rows.append({
                'id': u['id'], 'field': f['field'], 'fieldName': f['name'], 'subject': f['subject'], 'course': course_of[f['field']],
                'name': u['name'], 'importance': imp, 'problems': u['problems'], 'count': len(u['problems']),
                'byLevel': have, 'target': tgt, 'filled': filled, 'need': need, 'short': short,
                'priority': round(score, 1), 'note': u.get('note', ''),
            })
    unmapped = sorted(i for i in probs if i not in in_unit)
    # AI の単元候補（content/units_ai.json）だけがある独自の問題も「未割り当て」として数え、人の割り当てを待つ。
    # 独自に作った問題は必ず単元に入れる。院試類題（provenance.rights = adapted）は単元の割り当てが済むまで「単元未割り当て」として数える
    ai_cand = json.loads((ROOT / 'content/units_ai.json').read_text(encoding='utf-8'))['candidates']
    bad_unmapped = [i for i in unmapped if probs[i].get('provenance', {}).get('rights') != 'adapted' and i not in ai_cand]
    if bad_unmapped:
        errors.append(f'どの単元にも入っていない問題：{len(bad_unmapped)}問（{bad_unmapped[:5]}…）')

    # ---- 分野・コース ----
    def summarize(ids):
        ids = list(ids)
        c = collections.Counter
        return {
            'problems': len(ids),
            'byLevel': dict(sorted(c(per[i]['level'] for i in ids).items())),
            'status': dict(c(per[i]['status'] for i in ids)),
            'review': dict(c(per[i]['review'] for i in ids)),
            'withAnswer': sum(per[i]['answer'] for i in ids),
            'withSolution': sum(per[i]['solution'] for i in ids),
            'withAltSolution': sum(per[i]['alt'] > 0 for i in ids),
            'withIdea': sum(per[i]['idea'] for i in ids),
            'withStagedHints': sum(per[i]['hints'] > 0 for i in ids),
            'withInput': sum(per[i]['input'] for i in ids),
            'withProofPart': sum(per[i]['proof'] for i in ids),
            'withTechMain': sum(per[i]['tech_ok'] for i in ids),
            'techMainInData': sum(i in linked_main for i in ids),
            'inApp': sum(per[i]['in_app'] for i in ids),
            'adapted': sum(per[i]['rights'] == 'adapted' for i in ids),
            'unitUnassigned': sum(not per[i]['unit'] for i in ids),
        }

    by_field = []
    for f in tx['fields']:
        ids = [i for i in probs if per[i]['field'] == f['key']]
        us = [u for u in unit_rows if u['field'] == f['key']]
        prof = next((x.get('profile', 'exam') for x in syl['fields'] if x['field'] == f['key']), 'exam')
        hard_t = FIELD_HARD.get(prof, 0)
        hard_h = sum(1 for i in ids if per[i]['level'] == 4) if not prof.startswith('exam') else 0
        by_field.append({
            'field': f['key'], 'subject': f['subject'], 'name': f['name'], 'course': course_of[f['key']], 'profile': prof,
            **summarize(ids),
            'units': len(us), 'unitsCovered': sum(1 for u in us if u['count']),
            'unitsFull': sum(1 for u in us if u['filled'] >= u['need']),
            'target': sum(u['need'] for u in us) + hard_t, 'filled': sum(u['filled'] for u in us) + min(hard_h, hard_t),
            'hardTarget': hard_t, 'hardHave': hard_h,
        })
    by_course = [{'course': cid, 'name': nm, **summarize(i for i in probs if per[i]['course'] == cid),
                  'fields': sum(1 for f in by_field if f['course'] == cid)} for cid, nm, _ in COURSES]

    # ---- 重複・孤立 ----
    sh = {i: shingles(norm_stmt(p['statement']['tex'])) for i, p in probs.items()}
    # 近い問題文：全組を比べると問題数の2乗で遅いので、大学数学は同じ分野の中、検定・アクチュアリーは同じコースの中だけ比べる
    near = []
    groups = collections.defaultdict(list)
    for i in sorted(probs):
        groups[per[i]['field'] if per[i]['course'] in ('univ', 'grad') else per[i]['course']].append(i)
    for g in sorted(groups):
        ids = groups[g]
        for a in range(len(ids)):
            x = sh[ids[a]]
            for b in range(a + 1, len(ids)):
                y = sh[ids[b]]
                if not x or not y or min(len(x), len(y)) / max(len(x), len(y)) < 0.6:
                    continue
                j = len(x & y) / len(x | y)
                if j >= 0.6:
                    near.append([ids[a], ids[b], round(j, 2)])
    near.sort(key=lambda r: (-r[2], r[0], r[1]))
    cols = {}
    for fp in sorted(glob.glob(str(ROOT / 'content' / 'collections' / '*.json'))):
        c = json.loads(Path(fp).read_text(encoding='utf-8'))
        missing = [it['id'] for it in c['items'] if it['id'] not in probs]
        if missing:
            errors.append(f'問題セット {c["id"]} に無い問題：{missing}')
        cols[c['id']] = len(c['items'])
    orphan_cards = [c['id'] for c in dtech['techniques'] if not c.get('ids')]
    multi_unit = {i: u for i, u in in_unit.items() if len(u) > 1}
    cross_field = sorted({(u['id'], i) for u in unit_rows for i in u['problems'] if i in per and per[i]['field'] != u['field']})

    # ---- README との照合 ----
    readme = (ROOT / 'README.md').read_text(encoding='utf-8')
    pub = {i for i in probs if per[i]['status'] == 'published'}
    tot = len(pub)
    cnt = {cid: sum(1 for i in pub if per[i]['course'] == cid) for cid, _, _ in COURSES}
    adapted = sum(1 for i in pub if per[i]['rights'] == 'adapted')
    hidden = len(probs) - len(pub)
    expect = [
        (f'収録数は {tot:,}問', '総数（公開）'),
        (f'計{cnt["univ"]:,}問', '大学数学'),
        (f'計{cnt["grad"]:,}問', '大学院'),
        (f'計{cnt["suken1"] + cnt["stat"]}問', '数検・統計検定'),
        (f'計{cnt["actuary"]}問', 'アクチュアリー'),
        (f'院試類題 {adapted:,}問', '院試類題'),
        (f'非公開 {hidden:,}問', '非公開'),
        (f'{len(cards)}枚', '解法カード'),
    ]
    for s, what in expect:
        if s not in readme:
            errors.append(f'README の{what}の数が実データと違う（「{s}」が無い）')

    units_total = len(unit_rows)
    report = {
        'schema': 'euclea.coverage-report/1',
        'dataVersion': idx.get('dataVersion'),
        'totals': {
            'problems': len(probs), 'published': tot, 'hidden': hidden, 'inApp': len(app_ids & set(probs)), 'appOnly': sorted(app_ids - set(probs)),
            'unitUnassignedIds': len(unmapped),
            'fields': len(fields), 'units': units_total,
            'unitsCovered': sum(1 for u in unit_rows if u['count']),
            'unitsFull': sum(1 for u in unit_rows if u['filled'] >= u['need']),
            'target': sum(f['target'] for f in by_field), 'filled': sum(f['filled'] for f in by_field),
            'techniqueCards': len(cards), 'cardsWithoutProblems': orphan_cards,
            'collections': cols,
            **summarize(probs),
        },
        'byCourse': by_course,
        'byField': by_field,
        'units': unit_rows,
        'priorities': sorted([u for u in unit_rows if u['priority'] > 0], key=lambda u: -u['priority'])[:80],
        'nearDuplicates': near,
        'problemsInSeveralUnits': len(multi_unit),
        'crossFieldUnitLinks': len(cross_field),
        'errors': errors,
    }

    out_json = json.dumps(report, ensure_ascii=False, indent=1) + '\n'
    out_md = coverage_md(report)
    jp, mp = ROOT / 'docs' / 'audit' / 'coverage-report.json', ROOT / 'docs' / 'coverage.md'
    if check:
        if not jp.exists() or jp.read_text(encoding='utf-8') != out_json:
            errors.append('docs/audit/coverage-report.json が古い（python3 tools/coverage_report.py で作り直す）')
        if mp.read_text(encoding='utf-8') != out_md:
            errors.append('docs/coverage.md が古い（python3 tools/coverage_report.py で作り直す）')
    else:
        jp.parent.mkdir(parents=True, exist_ok=True)
        jp.write_text(out_json, encoding='utf-8')
        mp.write_text(out_md, encoding='utf-8')
    t = report['totals']
    print(f'問題 {t["problems"]}問（公開 {t["published"]}・アプリ {t["inApp"]}・単元未割り当て {t["unitUnassignedIds"]}）・{t["fields"]}分野・{t["units"]}単元（問題あり {t["unitsCovered"]}・目標達成 {t["unitsFull"]}）'
          f'・目標の枠 {t["target"]} のうち {t["filled"]} を満たす・人による数学的確認済み {t["review"].get("verified", 0) + t["review"].get("fixed", 0)}問・近い問題文 {len(near)}組')
    for e in errors:
        print('  誤り：' + e)
    return 1 if errors else 0


def coverage_md(r):
    L = ['# EUCLEA 網羅表', '',
         '単元ごとの問題 ID と難易度別の数。`content/syllabus.json` から `python3 tools/coverage_report.py` が作る（**手で直さない**。単元・目標は syllabus.json を直す）。',
         '`[ ]` は問題の無い単元。「目標」は難易度別の目標問題数（大学数学は 基礎/標準/演習/院試/院試難関、検定は 易/標準/難）で、',
         '重要度（★★★ 中核・★★ 標準・★ 周辺）と分野の性格から決まる初期案（[EUCLEA_COVERAGE_PLAN.md](EUCLEA_COVERAGE_PLAN.md)）。', '']
    t = r['totals']
    L.append(f'全 {t["problems"]}問・{t["units"]}単元（問題あり {t["unitsCovered"]}・目標達成 {t["unitsFull"]}）。目標の枠（単元×難易度。1問が複数の単元に入れば重ねて数える）{t["target"]} のうち {t["filled"]} を満たす。')
    L.append('')
    cur_subj = None
    for f in r['byField']:
        if f['subject'] != cur_subj:
            cur_subj = f['subject']
            L += [f'## {cur_subj}', '']
        L += [f'### {f["name"]}（{f["field"]}・{f["problems"]}問・{f["unitsCovered"]}/{f["units"]} 単元・目標 {f["filled"]}/{f["target"]}）', '']
        exam = f['profile'].startswith('exam')
        for u in [u for u in r['units'] if u['field'] == f['field']]:
            star = '★' * u['importance']
            lv = '/'.join(str(x) for x in u['byLevel'])
            tg = '/'.join(str(x) for x in u['target'])
            ids = ', '.join(u['problems']) if u['problems'] else '未カバー'
            note = f'（{u["note"]}）' if u['note'] else ''
            L.append(f'- [{"x" if u["count"] else " "}] {u["name"]} {star} — {ids}{note} ｜ {lv}（目標 {tg}）')
        if not exam:
            L.append(f'- 院試難関（総合問題・分野ごと）— {f["hardHave"]}問（目標 {f["hardTarget"]}）')
        L.append('')
    return '\n'.join(L)


if __name__ == '__main__':
    sys.exit(main())
