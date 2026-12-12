#!/usr/bin/env python3
"""問題の「人による確認」の状態を決める（アプリ用データの rv、網羅表・監査の集計、テストで共通に使う）。

人による確認の記録は content/quality/human.json（tools/record_review.py で書く）。
状態は記録だけから決め、自動検査・AI による検算・管理表の「検証:人間確認」「検証済み」の印からは決めない。

  状態         | 意味                                               | アプリ用データ（index.json の rv）
  pending      | 人による確認前（記録が無い・記録のあとで内容が変わった） | （書かない）
  partial      | 人が一部だけ確認した（確認対象が足りない）             | "p"
  fix          | 人の確認で修正が必要とされ、まだ直していない           | "x"
  verified     | 人による数学的確認済み                               | "v"
  fixed        | 指摘を直したあと、人が確認し直した（修正確認済み）      | "f"

確認対象（scope）：statement＝問題文、answer＝解答、proof＝証明、solution＝解説。
「確認済み」に必要なのは 問題文・解答・解説、証明の小問（入力用の答えに「記述」がある）を含む問題では証明も。
記録には 確認者（reviewer）・確認日（at）・確認対象（scope）・内容の照合値（h）が要る。照合値が今の内容と違う記録は
「記録のあとで内容が変わった」として確認前に戻す（直したら確認し直す）。

  python3 tools/review_state.py            # 状態の集計
  python3 tools/review_state.py --check    # human.json の形・問題 ID・アプリ用データの rv が記録と合っているかを検査（テスト）
"""
import json, re, sys, glob, hashlib, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HUMAN = Path('content') / 'quality' / 'human.json'
SCHEMA = 'euclea.quality.human/2'
SCOPES = {'statement': '問題文', 'answer': '解答', 'proof': '証明', 'solution': '解説'}
SCOPE_JA = {v: k for k, v in SCOPES.items()}
RESULTS = {'done': '確認済み', 'fix': '要修正'}
CODE = {'pending': None, 'partial': 'p', 'fix': 'x', 'verified': 'v', 'fixed': 'f'}
LABEL = {'pending': '人による確認前', 'partial': '一部だけ人が確認', 'fix': '修正待ち', 'verified': '人による数学的確認済み', 'fixed': '修正確認済み'}
DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')


def content_hash(p):
    """tools/verify_math.py・audit_problems.py と同じ照合値（問題文・答え・解説・核となるアイデア）"""
    s = '\n'.join([p['statement']['tex'], p.get('answer', {}).get('tex', ''), *[x.get('tex', '') for x in p.get('solutions', [])], p.get('idea', {}).get('tex', '')])
    return hashlib.sha1(s.encode('utf-8')).hexdigest()[:12]


def required_scope(p):
    spec = (p.get('grading') or {}).get('spec', '')
    need = ['statement', 'answer', 'solution']
    if re.search(r'記述', spec) or re.search(r'示せ|証明せよ', p['statement']['tex']):
        need.append('proof')
    return need


def load_human(root=ROOT):
    path = root / HUMAN
    if not path.exists():
        return {'schema': SCHEMA, 'results': {}}
    return json.loads(path.read_text(encoding='utf-8'))


def state_of(p, rec):
    """(状態, 詳細)。詳細は画面に出す確認者・確認日・確認対象（確認済み・修正確認済み・一部のときだけ）"""
    if not rec or rec.get('h') != content_hash(p):
        return 'pending', None
    if rec.get('result') == 'fix':
        return 'fix', {'at': rec.get('at'), 'by': rec.get('reviewer')}
    if rec.get('result') != 'done' or not rec.get('reviewer') or not rec.get('at'):
        return 'pending', None   # 確認者・確認日の無い記録（旧形式）は確認済みにしない
    scope = [s for s in rec.get('scope') or [] if s in SCOPES]
    info = {'at': rec['at'], 'by': rec['reviewer'], 'sc': scope}
    if not set(required_scope(p)) <= set(scope):
        return 'partial', info
    fixed_before = any(h.get('result') == 'fix' for h in rec.get('history') or [])
    return ('fixed' if fixed_before else 'verified'), info


def validate(doc, probs):
    """human.json の誤り（問題 ID が無い・値の形が違う）"""
    errs = []
    if doc.get('schema') != SCHEMA:
        errs.append(f'schema が {SCHEMA} でない（{doc.get("schema")}）')
    for pid, r in (doc.get('results') or {}).items():
        where = f'{pid}：'
        if pid not in probs:
            errs.append(where + '問題が無い')
        for rr in [r]:   # 前の記録（history）は旧形式のこともあるので検査しない
            if rr.get('result') not in RESULTS:
                errs.append(where + f'結果が {list(RESULTS)} のどれでもない（{rr.get("result")}）')
            if not DATE.match(str(rr.get('at', ''))):
                errs.append(where + f'確認日が YYYY-MM-DD でない（{rr.get("at")}）')
            if not str(rr.get('reviewer', '')).strip():
                errs.append(where + '確認者が無い')
            bad = [s for s in rr.get('scope') or [] if s not in SCOPES]
            if bad or not rr.get('scope'):
                errs.append(where + f'確認対象が無い、または不正（{bad or rr.get("scope")}）')
            if not re.match(r'^[0-9a-f]{12}$', str(rr.get('h', ''))):
                errs.append(where + '照合値（h）が無い')
    return errs


def new_doc():
    return {'schema': SCHEMA,
            'note': '人による数学的確認の記録（tools/record_review.py で書く）。h は確認した時点の内容の照合値で、内容が変わると記録は無効になる。'
                    '自動検査・AI による検算の結果はここに書かない。history は前の記録（新しい記録を足すと、前のものをここに移す）。',
            'results': {}}


def add_record(doc, p, result, reviewer, at, scope, method, note='', items=None):
    """1問の確認の記録を足す。前の記録は history に移す（修正確認済みの判定に使う）"""
    if result not in RESULTS:
        raise ValueError(f'結果が不正：{result}')
    if not str(reviewer or '').strip():
        raise ValueError('確認者が無い')
    if not DATE.match(str(at)):
        raise ValueError(f'確認日が YYYY-MM-DD でない：{at}')
    bad = [x for x in scope if x not in SCOPES]
    if bad or not scope:
        raise ValueError(f'確認対象が不正：{bad or scope}')
    if doc.get('schema') != SCHEMA:   # 旧形式（lemma.quality.human/1）は確認者・確認対象が無いので、そのまま history に残す
        doc['schema'] = SCHEMA
    res = doc.setdefault('results', {})
    old = res.get(p['id'])
    hist = []
    if old:
        hist = list(old.get('history') or []) + [{k: v for k, v in old.items() if k != 'history'}]
    rec = {'h': content_hash(p), 'at': at, 'reviewer': reviewer.strip(), 'result': result,
           'scope': [x for x in SCOPES if x in scope], 'method': method}
    if note:
        rec['note'] = note
    if items:
        rec['items'] = items
    if hist:
        rec['history'] = hist
    res[p['id']] = rec
    doc['results'] = dict(sorted(res.items()))
    return rec


def load_problems(root=ROOT):
    probs = {}
    for fp in sorted(glob.glob(str(root / 'content' / 'problems' / '*.json'))):
        for p in json.loads(Path(fp).read_text(encoding='utf-8')):
            probs[p['id']] = p
    return probs


def states(probs, doc):
    res = doc.get('results') or {}
    return {pid: state_of(p, res.get(pid)) for pid, p in probs.items()}


def main():
    probs = load_problems()
    doc = load_human()
    st = states(probs, doc)
    cnt = collections.Counter(s for s, _ in st.values())
    stale = sum(1 for pid, r in (doc.get('results') or {}).items() if pid in probs and r.get('h') != content_hash(probs[pid]))
    print('人による確認：' + '・'.join(f'{LABEL[k]} {cnt.get(k, 0)}問' for k in LABEL) + (f'（記録のあとで内容が変わった {stale}問は確認前に戻した）' if stale else ''))
    if '--check' not in sys.argv:
        return 0
    errs = validate(doc, probs)
    idx = json.loads((ROOT / 'data' / 'index.json').read_text(encoding='utf-8'))
    for e in idx['problems']:
        want = CODE[st[e['id']][0]] if e['id'] in st else None
        if e.get('rv') != want:
            errs.append(f'{e["id"]}：data/index.json の rv が {e.get("rv")}、記録からは {want}（python3 tools/build_app_data.py で作り直す）')
        if e.get('ok'):
            errs.append(f'{e["id"]}：data/index.json に旧形式の確認の印 ok がある（人の確認の記録以外で確認済みにしない）')
    for e in errs[:30]:
        print('  誤り：' + e)
    return 1 if errs else 0


if __name__ == '__main__':
    sys.exit(main())
