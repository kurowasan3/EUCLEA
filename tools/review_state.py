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

確認は6つの項目を独立に評価する（items。値は ok＝問題なし・fix＝要修正・unchecked＝未確認・na＝該当なし）。
  数学的確認の項目：statement＝問題文（条件・記号・定義）、answer＝解答（計算・論理・結論）、
                    proof＝証明（証明の小問がある問題だけ。無ければ na）、solution＝解説（論理の省略・定理の適用条件）
  教材としての項目：level＝難易度・対象レベル、classification＝単元・分野・関連概念・解法
判定に使うのは必須の項目だけ：問題文・解答・解説、証明の小問がある問題は証明も。
必須の項目がすべて ok →「人による数学的確認済み」。必須の項目に1つでも fix →「修正待ち」。
証明の小問が無い問題の証明は「該当なし」だけ（ok・fix は記録しない。旧形式の記録にあっても判定に使わない）。
証明の小問がある問題の証明は「該当なし」にできない。確認日は実在する日付。教材としての項目は数学的確認の状態を変えず、別に表示する。
証明が要るのは、入力用の答えに「記述」の小問があるか、問題文に「示せ」「証明せよ」がある問題。
記録には 確認者（reviewer。ハンドル名でよい。メールアドレスは不可）・確認日（at）・項目（items）・内容の照合値（h）が要る。
照合値が今の内容と違う記録は「記録のあとで内容が変わった」として確認前に戻す（直したら確認し直す）。
旧形式の記録（items が無く scope と result だけ）は、scope の項目を ok として読む。

  python3 tools/review_state.py --explain AN-01-001   # 1問の判定の理由
  python3 tools/review_state.py            # 状態の集計
  python3 tools/review_state.py --check    # human.json の形・問題 ID・アプリ用データの rv が記録と合っているかを検査（テスト）
"""
import json, re, sys, glob, hashlib, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HUMAN = Path('content') / 'quality' / 'human.json'
SCHEMA = 'euclea.quality.human/2'
SCOPES = {'statement': '問題文', 'answer': '解答', 'proof': '証明', 'solution': '解説'}          # 数学的確認の項目
PEDAGOGY = {'level': '難易度', 'classification': '分類'}                                          # 教材としての項目
ITEMS = {**SCOPES, **PEDAGOGY}
SCOPE_JA = {v: k for k, v in SCOPES.items()}
ITEM_JA = {v: k for k, v in ITEMS.items()}
VALUES = {'ok': 'OK', 'fix': '要修正', 'unchecked': '未確認', 'na': '該当なし'}
VALUE_JA = {v: k for k, v in VALUES.items()}
RESULTS = {'done': '確認済み', 'fix': '要修正'}
CODE = {'pending': None, 'partial': 'p', 'fix': 'x', 'verified': 'v', 'fixed': 'f'}
LABEL = {'pending': '人による確認前', 'partial': '一部だけ人が確認', 'fix': '修正待ち', 'verified': '人による数学的確認済み', 'fixed': '修正確認済み'}
DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')


def valid_date(s):
    """YYYY-MM-DD の形で、実在する日付（2026-02-29・2026-13-01・2026-12-32 は不可）"""
    import datetime
    s = str(s or '')
    if not DATE.match(s):
        return False
    try:
        datetime.date.fromisoformat(s)
    except ValueError:
        return False
    return True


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


def items_of(p, rec):
    """記録の項目ごとの評価。旧形式（scope・result だけ）は scope の項目を ok として読む"""
    if rec.get('items') and any(k in ITEMS for k in rec['items']):
        it = {k: rec['items'].get(k, 'unchecked') for k in ITEMS}
    else:
        sc = set(rec.get('scope') or [])
        it = {k: ('ok' if k in sc else 'unchecked') for k in ITEMS}
        if rec.get('result') == 'fix':   # 旧形式の要修正：どの項目かは分からないので、確かめた対象を要修正とみなす
            it = {k: ('fix' if k in sc else 'unchecked') for k in ITEMS}
    if 'proof' not in required_scope(p):
        it['proof'] = 'na'   # 証明が要らない問題では、証明の欄の値（旧形式の記録を含む）を判定に使わない
    return it


def state_of(p, rec):
    """(状態, 詳細)。詳細は画面に出す確認日・確認者・確認した項目・教材としての項目（記録が今の内容に合うときだけ）"""
    if not rec or rec.get('h') != content_hash(p):
        return 'pending', None
    if not str(rec.get('reviewer', '')).strip() or not rec.get('at'):
        return 'pending', None   # 確認者・確認日の無い記録（旧形式）は確認済みにしない
    it = items_of(p, rec)
    need = required_scope(p)                 # 判定に使うのは必須の項目だけ（証明は証明の小問がある問題だけ）
    math = {k: it[k] for k in SCOPES if k in need}
    info = {'at': rec['at'], 'by': rec['reviewer'], 'sc': [k for k in SCOPES if math.get(k) == 'ok'],
            'pg': {k: it[k] for k in PEDAGOGY}}
    if any(v == 'fix' for v in math.values()):
        return 'fix', {**info, 'fx': [k for k in SCOPES if math.get(k) == 'fix']}
    if all(math[k] == 'ok' for k in need):
        fixed_before = any(h.get('result') == 'fix' for h in rec.get('history') or [])
        return ('fixed' if fixed_before else 'verified'), info
    if not info['sc']:
        return 'pending', None
    return 'partial', info


def explain(p, rec):
    """判定の理由（人が読む文）"""
    if not rec:
        return '記録が無い → 人による確認前'
    if rec.get('h') != content_hash(p):
        return f'記録の照合値 {rec.get("h")} が今の内容 {content_hash(p)} と違う（記録のあとで問題が直された）→ 人による確認前'
    st, info = state_of(p, rec)
    it = items_of(p, rec)
    need = required_scope(p)
    lines = [f'確認者 {rec.get("reviewer")}・確認日 {rec.get("at")}',
             '数学的確認：' + '・'.join(f'{SCOPES[k]} {VALUES[it[k]]}{"（必要）" if k in need else ""}' for k in SCOPES),
             '教材として：' + '・'.join(f'{PEDAGOGY[k]} {VALUES[it[k]]}' for k in PEDAGOGY),
             f'→ {LABEL[st]}' + ('（前に要修正の記録がある）' if st == 'fixed' else '')]
    return '\n'.join(lines)


def proof_errors(p, v):
    """証明の欄の値と、証明が要るかどうかの組み合わせ"""
    if 'proof' in required_scope(p):
        return ['証明の小問がある問題なので、証明は「該当なし」にできない'] if v == 'na' else []
    return [] if v in ('na', 'unchecked') else [f'証明の小問が無い問題なので、証明は「該当なし」（または空欄）にする（{VALUES.get(v, v)}）']


def reviewer_errors(name):
    """確認者の名前の決まり：ハンドル名でよい（実名は必須でない）。メールアドレス・長すぎる名前は不可（個人情報を出さない）"""
    name = str(name or '').strip()
    if not name:
        return ['確認者が無い']
    if '@' in name or re.search(r'https?://', name):
        return ['確認者にメールアドレス・URL は書かない（ハンドル名でよい）']
    if len(name) > 40:
        return ['確認者の名前が長すぎる（40字まで）']
    return []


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
            if not rr.get('reviewer') and not any(k in ITEMS for k in (rr.get('items') or {})):
                continue     # lemma.quality.human/1 の記録（確認者・項目なし）：誤りにはしないが、確認済みにもならない（state_of）
            if rr.get('result') not in RESULTS:
                errs.append(where + f'結果が {list(RESULTS)} のどれでもない（{rr.get("result")}）')
            if not valid_date(rr.get('at')):
                errs.append(where + f'確認日が実在する YYYY-MM-DD でない（{rr.get("at")}）')
            errs += [where + e for e in reviewer_errors(rr.get('reviewer'))]
            if not re.match(r'^[0-9a-f]{12}$', str(rr.get('h', ''))):
                errs.append(where + '照合値（h）が無い')
            it = rr.get('items') if any(k in ITEMS for k in (rr.get('items') or {})) else None
            if not it:       # euclea.quality.human/2 の初期の形（scope だけ）：scope の値を確かめる
                bad = [x for x in rr.get('scope') or [] if x not in SCOPES]
                if bad or not rr.get('scope'):
                    errs.append(where + f'確認対象（scope）が無い、または不正（{bad or rr.get("scope")}）')
                continue
            bad = [f'{k}={v}' for k, v in it.items() if k not in ITEMS or v not in VALUES]
            if bad:
                errs.append(where + f'評価の項目・値が不正（{bad}）')
            if pid in probs:
                errs += [where + e for e in proof_errors(probs[pid], it.get('proof', 'unchecked'))]
    return errs


def new_doc():
    return {'schema': SCHEMA,
            'note': '人による数学的確認の記録（tools/record_review.py で書く）。h は確認した時点の内容の照合値で、内容が変わると記録は無効になる。'
                    '自動検査・AI による検算の結果はここに書かない。history は前の記録（新しい記録を足すと、前のものをここに移す）。',
            'results': {}}


def add_record(doc, p, items, reviewer, at, method, note=''):
    """1問の確認の記録を足す（items は項目ごとの評価）。前の記録は history に移す（修正確認済みの判定に使う）"""
    errs = reviewer_errors(reviewer)
    if errs:
        raise ValueError(errs[0])
    if not valid_date(at):
        raise ValueError(f'確認日が実在する YYYY-MM-DD でない：{at}')
    bad = [f'{k}={v}' for k, v in items.items() if k not in ITEMS or v not in VALUES]
    if bad:
        raise ValueError(f'評価の項目・値が不正：{bad}')
    it = {k: items.get(k, 'unchecked') for k in ITEMS}
    perr = proof_errors(p, it['proof'])
    if perr:
        raise ValueError(perr[0])
    if 'proof' not in required_scope(p):
        it['proof'] = 'na'
    if all(v in ('unchecked', 'na') for v in it.values()):
        raise ValueError('評価した項目が無い')
    doc['schema'] = SCHEMA
    res = doc.setdefault('results', {})
    old = res.get(p['id'])
    hist = []
    if old:
        hist = list(old.get('history') or []) + [{k: v for k, v in old.items() if k != 'history'}]
    rec = {'h': content_hash(p), 'at': at, 'reviewer': reviewer.strip(),
           'result': 'fix' if any(it[k] == 'fix' for k in required_scope(p)) else 'done',
           'items': it, 'scope': [k for k in SCOPES if it[k] == 'ok'], 'method': method}
    if note:
        rec['note'] = note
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
    if '--explain' in sys.argv:
        pid = sys.argv[sys.argv.index('--explain') + 1]
        if pid not in probs:
            print(f'{pid} は無い'); return 1
        print(pid + '\n' + explain(probs[pid], (doc.get('results') or {}).get(pid)))
        return 0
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
