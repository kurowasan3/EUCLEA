"""大規模化の監査（docs/audit/euclea_scale_audit.md の数値の元）。

既存の問題（provenance.rights が adapted でないもの）と院試類題（adapted）を分けて、次を出す。
  1. データの整合性（ID・欠損・分野・タグ・難易度・非公開の混入・表示数）
  2. 単元の分類候補（AI判定）           → docs/audit/euclea_classification_audit.csv
  3. 解法カードとの関連付けの候補（AI判定）→ docs/audit/euclea_solution_link_audit.csv
  4. 難易度の監査（AI判定）             → docs/audit/euclea_difficulty_audit.csv
  5. 単元候補のうち確信度「高」「中」を content/units_ai.json に（アプリで「AI判定」と表示し、単元の充足率には入れない）
  集計は docs/audit/scale-audit.json。

分類の方法：問題文・答え・解説・アイデア・テーマ・タグを、日本語は文字 2-gram、数式は LaTeX の命令と記号で表し、TF-IDF で
単元（単元名＋人が割り当てた問題の本文）・解法カード（名前・タグ・要約＋人が結びつけた問題の本文）と比べる。キーワードの一致ではなく
本文全体の重なりで比べる。確信度のしきい値は、人が割り当てた既存の問題で「その問題を除いて」予測した的中率から決める（一つ抜き）。
AI の判定は人の確認済みとして扱わない（CSV の人手確認状態はすべて「未確認」）。

  python3 tools/scale_audit.py            # すべて書き出す
  python3 tools/scale_audit.py --check    # units_ai.json の形と、今のデータ・syllabus.json との整合（CI 用）
"""
import csv, collections, io, json, math, re, statistics, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUD = ROOT / 'docs/audit'
UNITS_AI = ROOT / 'content/units_ai.json'


def load(p):
    return json.load(open(ROOT / p, encoding='utf-8'))


def problems():
    out = []
    for f in sorted((ROOT / 'content/problems').glob('*.json')):
        d = json.load(open(f, encoding='utf-8'))
        out += d if isinstance(d, list) else d.get('problems', [])
    return out


adapted = lambda p: p.get('provenance', {}).get('rights') == 'adapted'
cohort = lambda p: '類題' if adapted(p) else '既存'

# ---------------------------------------------------------------- 文書の表現
MATH = re.compile(r'\$[^$]*\$|\\\[.*?\\\]', re.S)
CMD = re.compile(r'\\[A-Za-z]+(?:\{[A-Za-z]+\})?|[A-Za-z]{2,}|[∫∑∏∂∇]')
JA = re.compile(r'[\u3040-\u30ff\u4e00-\u9fff]+')
STOP = set('する。ある。示せ。求めよ。とする。について。である。これを。ただし。次の。以下の。'.split('。'))


def tokens(text):
    toks = []
    for m in MATH.findall(text):
        toks += [t for t in CMD.findall(m) if t not in ('\\left', '\\right', '\\displaystyle', '\\dfrac', '\\frac', '\\quad', '\\text', '\\mathrm')]
    plain = MATH.sub(' ', text)
    for w in JA.findall(plain):
        if w in STOP:
            continue
        toks += [w[i:i + 2] for i in range(len(w) - 1)] or [w]
    toks += [t.lower() for t in re.findall(r'[A-Za-z]{3,}', plain)]
    return toks


def doc(p):
    sol = '\n'.join(s['tex'] for s in p.get('solutions', []))[:800]
    tags = ' '.join(p.get('tags', []))
    return '\n'.join([p.get('theme', '')] * 2 + [tags] * 2 + [p['statement']['tex'], p['answer']['tex'], p.get('idea', {}).get('tex', ''), sol])


def vectorizer(docs):
    from sklearn.feature_extraction.text import TfidfVectorizer
    v = TfidfVectorizer(analyzer=tokens, sublinear_tf=True, min_df=2, max_df=0.3)
    v.fit(docs)
    return v


def topterms(v, a, b, k=5):
    """2つの文書ベクトルに共通して重みの大きい語（判定根拠）"""
    a, b = a.tocsr(), b.tocsr()
    common = set(a.indices) & set(b.indices)
    if not common:
        return []
    names = v.get_feature_names_out()
    w = {i: a[0, i] * b[0, i] for i in common}
    return [names[i] for i, _ in sorted(w.items(), key=lambda x: -x[1])[:k]]


def calibrate(stats, hits, hi=0.85, mid=0.7, nbins=10):
    """一つ抜きの結果を統計量の大きい順に nbins 等分し、その区間と上のすべての区間の的中率が hi（mid）以上である最小の境界を返す。"""
    import numpy as np
    stats, hits = np.asarray(stats, float), np.asarray(hits, float)
    bins = np.array_split(np.argsort(-stats), nbins)
    def edge(prec):
        e = None
        for b in bins:
            if hits[b].mean() < prec:
                break
            e = float(stats[b].min())
        return e
    th, tm = edge(hi), edge(mid)
    th = th if th is not None else float('inf'); tm = tm if tm is not None else th
    table = [{'下限': round(float(stats[b].min()), 3), '的中率': round(float(hits[b].mean()), 3), '件数': len(b)} for b in bins]
    return th, tm, table


def confidence(rel, top, t_hi, t_mid, floor):
    if top < floor:
        return '低'
    return '高' if rel >= t_hi else '中' if rel >= t_mid else '低'


# ---------------------------------------------------------------- 1. 整合性
def integrity(P):
    tax = load('content/taxonomy.json')
    fields = {f['key'] if 'key' in f else f.get('field') for f in (tax.get('fields') or [])} if isinstance(tax, dict) else set()
    if not fields:
        fields = {f['field'] for f in load('content/syllabus.json')['fields']}
    idx = load('data/index.json')
    idx_ids = [e['id'] for e in idx['problems']]
    s_ids = {it[0] for it in load('data/search.json')['items']}
    bodies = set()
    for f in (ROOT / 'data/b').glob('*.json'):
        bodies |= {k for k in json.load(open(f, encoding='utf-8')) if k != '_meta'}
    pub = {p['id'] for p in P if p['quality']['status'] == 'published'}
    hidden = {p['id'] for p in P if p['quality']['status'] != 'published'}
    out = {}
    for name, ps in (('既存', [p for p in P if not adapted(p)]), ('類題', [p for p in P if adapted(p)])):
        ids = [p['id'] for p in ps]
        empty = lambda f: [p['id'] for p in ps if not f(p).strip()]
        out[name] = {
            '問題数': len(ps), '公開': sum(1 for p in ps if p['quality']['status'] == 'published'), '非公開': sum(1 for p in ps if p['quality']['status'] != 'published'),
            'ID の重複': len(ids) - len(set(ids)),
            '問題文が空': len(empty(lambda p: p['statement']['tex'])), '答えが空': len(empty(lambda p: p['answer']['tex'])),
            '解説が空': len([p for p in ps if not any(s['tex'].strip() for s in p.get('solutions', []))]),
            'アイデアが空': len(empty(lambda p: p.get('idea', {}).get('tex', ''))), 'テーマが空': len(empty(lambda p: p.get('theme', ''))),
            'タグなし': sum(1 for p in ps if not p.get('tags')),
            '分野が単元表に無い': sum(1 for p in ps if p['field'] not in fields),
            '難易度なし・範囲外': sum(1 for p in ps if p.get('level') not in (0, 1, 2, 3, 4)),
            '想定時間なし': sum(1 for p in ps if not p.get('minutes')),
            '難易度の分布': dict(sorted(collections.Counter(p['level'] for p in ps).items())),
            '自動採点（入力用の答えあり）': sum(1 for p in ps if p.get('grading')),
        }
    all_ids = [p['id'] for p in P]
    out['全体'] = {
        'ID の重複（全体）': len(all_ids) - len(set(all_ids)),
        '一覧（data/index.json）の問題数': len(idx_ids), '一覧と公開問題の差': len(set(idx_ids) ^ pub),
        '非公開が一覧に混入': len(hidden & set(idx_ids)), '非公開が検索索引に混入': len(hidden & s_ids), '非公開が本文に混入': len(hidden & bodies),
        '本文の無い公開問題': len(pub - bodies), '検索索引に無い公開問題': len(pub - s_ids) if s_ids else None,
    }
    return out


# ---------------------------------------------------------------- 2. 単元
COURSE_SUBJECTS = {'grad': ['代数幾何学'], 'suken1': ['数学検定1級'], 'stat': ['統計検定2級', '統計検定準1級', '統計検定1級'],
                   'actuary': ['アクチュアリー数学', '生保数理', '損保数理', '年金数理', '会計・経済・投資理論']}   # js/catalog.js の COURSES と同じ


def course_of():
    subj = {f['key']: f['subject'] for f in load('content/taxonomy.json')['fields']}
    return {k: next((c for c, ss in COURSE_SUBJECTS.items() if s in ss), 'univ') for k, s in subj.items()}


def classify(P):
    course = course_of()
    from sklearn.preprocessing import normalize
    import numpy as np, scipy.sparse as sp
    syl = load('content/syllabus.json')
    units, ufield = {}, {}
    human = collections.defaultdict(list)          # problem -> [unit]
    for f in syl['fields']:
        for u in f['units']:
            units[u['id']] = u; ufield[u['id']] = f['field']
            for pid in u['problems']:
                human[pid].append(u['id'])
    byid = {p['id']: p for p in P}
    docs = [doc(p) for p in P]
    uname = {k: (u['name'] + ' ') * 3 for k, u in units.items()}
    v = vectorizer(docs + list(uname.values()))
    X = normalize(v.transform(docs))
    row = {p['id']: i for i, p in enumerate(P)}
    U = list(units)
    N = normalize(v.transform([uname[k] for k in U]))
    # 単元の重心：単元名 ＋ 人が割り当てた問題（各問題は割り当て単元の数で割って足す）
    S = sp.lil_matrix((len(U), X.shape[1]))
    uidx = {k: i for i, k in enumerate(U)}
    memb = collections.defaultdict(list)
    for pid, us in human.items():
        if pid in row:
            for u in us:
                memb[uidx[u]].append(row[pid])
    S = N.tolil() * 1.0
    for ui, rows in memb.items():
        S[ui] = S[ui] + X[rows].sum(axis=0)
    S = S.tocsr()
    fieldmask = collections.defaultdict(list)
    for k in U:
        fieldmask[ufield[k]].append(uidx[k])

    def scores(i, exclude=()):
        x = X[i]
        cent = S
        if exclude:
            cent = S.tolil()
            for ui in exclude:
                cent[ui] = cent[ui] - x
            cent = cent.tocsr()
        C = normalize(cent)
        return np.asarray((C @ x.T).todense()).ravel()

    # 一つ抜き：既存の問題で、自分を除いて単元を当てる
    loo, loo_pred = [], {}
    for pid, us in human.items():
        if pid not in row:
            continue
        i = row[pid]; p = byid[pid]
        sc = scores(i, exclude=[uidx[u] for u in us])
        cand = fieldmask[p['field']]
        order = sorted(cand, key=lambda ui: -sc[ui])
        top, second = sc[order[0]], (sc[order[1]] if len(order) > 1 else 0)
        same = [ui for ui in range(len(U)) if course[ufield[U[ui]]] == course[p['field']]]   # 分野の確認は同じコースの中だけ（v0.6.1）
        g = max(same, key=lambda ui: sc[ui])
        ga = int(np.argmax(sc))                                                                   # 旧定義（v0.6）：全コース
        loo_pred[pid] = (U[order[0]], top, top - second)
        loo.append((top, top - second, U[order[0]] in us, any(U[o] in us for o in order[:3]), float(sc[g] / max(top, 1e-9)) if ufield[U[g]] != p['field'] else 1.0,
                    float(sc[ga] / max(top, 1e-9)) if ufield[U[ga]] != p['field'] else 1.0))
    # 確信度：1位と2位の差の比（差 ÷ 1位のスコア）。既存の問題の一つ抜きで、区間ごとの的中率が 85%・70% 以上の境界
    rel = [r[1] / max(r[0], 1e-9) for r in loo]
    t_hi, t_mid, table = calibrate(rel, [r[2] for r in loo])
    floor = float(np.percentile([r[0] for r in loo], 5))
    # 分野の確認：別の分野の単元が自分の分野の 1位より何倍高いか。既存の問題で 99% が下回る倍率
    f_ratio = float(np.percentile([r[4] for r in loo], 99))
    f_ratio_all = float(np.percentile([r[5] for r in loo], 99))   # 旧定義のしきい値（全コースで比べた倍率の 99% 点）
    loo_course = [course[byid[pid]['field']] for pid in human if pid in row]
    per_course = {}
    for c in sorted(set(loo_course)):
        a_ = [r[5] for r, cc in zip(loo, loo_course) if cc == c]; n_ = [r[4] for r, cc in zip(loo, loo_course) if cc == c]
        per_course[c] = {'既存の問題': len(a_), '旧定義の倍率の99%点': round(float(np.percentile(a_, 99)), 3), '新定義の倍率の99%点': round(float(np.percentile(n_, 99)), 3),
                         '全コースで最も近い分野が別のコース': sum(1 for x, y in zip(a_, n_) if x > y + 1e-9)}
    acc = {'一つ抜きの件数': len(loo), '1位の的中率': round(sum(r[2] for r in loo) / len(loo), 3), '上位3位以内の的中率': round(sum(r[3] for r in loo) / len(loo), 3),
           '確信度の統計量': '（1位−2位）÷1位', 'しきい値（高）': round(t_hi, 3), 'しきい値（中）': round(t_mid, 3), 'スコアの下限（既存の5%点）': round(floor, 3),
           '分野の確認の倍率（既存の99%点）': round(f_ratio, 3), '旧定義の倍率（全コース、既存の99%点）': round(f_ratio_all, 3), '分野の確認の倍率（コース別）': per_course, '区間ごとの的中率': table}
    for name in ('高', '中', '低'):
        sel = [r for r, x in zip(loo, rel) if confidence(x, r[0], t_hi, t_mid, floor) == name]
        acc[f'確信度{name}の的中率（既存）'] = round(sum(r[2] for r in sel) / len(sel), 3) if sel else None
        acc[f'確信度{name}の件数（既存）'] = len(sel)
    # 本番：全問題
    rows_out, ai = [], {}
    course_units = collections.defaultdict(list)
    for ui, k in enumerate(U):
        course_units[course[ufield[k]]].append(ui)
    C = normalize(S)
    allsc = (C @ X.T).toarray()   # 単元 × 問題
    for p in P:
        i = row[p['id']]; sc = allsc[:, i]
        cand = fieldmask[p['field']]
        order = sorted(cand, key=lambda ui: -sc[ui])
        top = sc[order[0]]; second = sc[order[1]] if len(order) > 1 else 0
        conf = confidence((top - second) / max(top, 1e-9), top, t_hi, t_mid, floor)
        rec = [U[order[0]]]
        if len(order) > 1 and second >= 0.85 * top and top >= floor:
            rec.append(U[order[1]])   # 2位が1位に近い：複数の単元にまたがる候補
        same = course_units[course[p['field']]]
        g = max(same, key=lambda ui: sc[ui]); gfield = ufield[U[g]]
        field_flag = gfield != p['field'] and sc[g] >= f_ratio * top
        ga = int(np.argmax(sc)); ga_field = ufield[U[ga]]
        ratio_c = float(sc[g] / max(top, 1e-9)) if gfield != p['field'] else 1.0
        ratio_a = float(sc[ga] / max(top, 1e-9)) if ga_field != p['field'] else 1.0
        old_flag = ga_field != p['field'] and sc[ga] >= f_ratio_all * top
        reason_none = ''
        if conf == '低':
            reason_none = ('単元名・既存の問題との本文の重なりが小さい（既存の単元では表しにくい内容の可能性）' if top < floor
                           else '上位の単元が拮抗して決められない（複数の単元にまたがるか、単元の区切りが内容に比べて細かい）')
        why = topterms(v, X[i], C[order[0]])
        cur = human.get(p['id'], [])
        if cur:
            # 既存の問題は、自分を除いた予測（一つ抜き）と人の割り当てを比べる
            lu, lt, lm = loo_pred[p['id']]
            lconf = confidence(lm / max(lt, 1e-9), lt, t_hi, t_mid, floor)
            rec, conf, top = [lu], lconf, lt
            why = topterms(v, X[i], C[uidx[lu]])
            if lu in cur:
                state = '人の割り当てあり（AI の予測と一致）'
            elif lconf == '高':
                state = '人の割り当てあり（AI の予測と不一致・要確認）'
            else:
                state = '人の割り当てあり（AI の予測と不一致・確信度が低いので参考）'
        elif conf == '低':
            state = '未分類（要人手確認）'
        else:
            state = 'AI判定（未確認）' + ('・複数単元' if len(rec) > 1 else '')
        if field_flag:
            state += '・分野の確認'
        rows_out.append({'問題ID': p['id'], '区分': cohort(p), '公開状態': '公開' if p['quality']['status'] == 'published' else '非公開',
                         '現在の分野': p['field'], '現在の単元': ' '.join(cur) or '未割り当て',
                         '推奨分野': gfield if field_flag else p['field'],
                         '推奨単元': ' '.join(rec) if conf != '低' else '', '推奨単元名': ' / '.join(units[u]['name'] for u in rec) if conf != '低' else '',
                         '参考：上位3候補': ' '.join(U[o] for o in order[:3]),
                         '別分野の倍率（同じコース）': f'{ratio_c:.3f}', '同じコースで最も近い別分野': gfield if gfield != p['field'] else '',
                         '別分野の倍率（全コース）': f'{ratio_a:.3f}', '全コースで最も近い分野': ga_field if ga_field != p['field'] else '',
                         '旧定義の分野の確認（v0.6）': 'はい' if old_flag else '',
                         '確信度': conf, 'スコア': f'{top:.3f}',
                         '判定根拠': ('共通の特徴語：' + '，'.join(why)) if why else '共通の特徴語なし',
                         'AI判定状態': state, '人手確認状態': '未確認', '未分類の理由': reason_none})
        if adapted(p) and p['quality']['status'] == 'published' and conf in ('高', '中'):
            ai[p['id']] = [{'u': u, 'c': conf} for u in rec]
    return rows_out, ai, acc


# ---------------------------------------------------------------- 3. 解法カード
def solution_links(P):
    from sklearn.preprocessing import normalize
    import numpy as np, scipy.sparse as sp
    techs = load('content/techniques.json')['techniques']
    dt = load('data/techniques.json')['techniques']
    linked_main = collections.defaultdict(list); linked_any = collections.defaultdict(list)
    for c in dt:
        for i in c.get('main', []):
            linked_main[i].append(c['id'])
        for i in c.get('ids', []):
            linked_any[i].append(c['id'])
    name2id = {c['name']: c['id'] for c in techs}
    cdoc = {c['id']: '\n'.join([c['name']] * 3 + [' '.join(c.get('tags', []))] * 2 + [c.get('summary', ''), c.get('essence', ''), c.get('when', ''), c.get('cue', '')]) for c in techs}
    docs = [doc(p) for p in P]
    v = vectorizer(docs + list(cdoc.values()))
    X = normalize(v.transform(docs))
    row = {p['id']: i for i, p in enumerate(P)}
    K = list(cdoc)
    kidx = {k: i for i, k in enumerate(K)}
    S = normalize(v.transform([cdoc[k] for k in K])).tolil()
    # 人が「主な解法」を書いた既存の問題を足す
    human_main = {}
    for p in P:
        m = p.get('technique_main')
        if m and m in kidx:
            human_main[p['id']] = m
        elif m and m in name2id:
            human_main[p['id']] = name2id[m]
    for pid, k in human_main.items():
        S[kidx[k]] = S[kidx[k]] + X[row[pid]]
    S = S.tocsr()
    # 一つ抜き
    loo = []
    for pid, k in human_main.items():
        x = X[row[pid]]
        cent = S.tolil(); cent[kidx[k]] = cent[kidx[k]] - x
        sc = np.asarray((normalize(cent.tocsr()) @ x.T).todense()).ravel()
        order = np.argsort(-sc)
        loo.append((sc[order[0]], K[order[0]] == k, k in [K[o] for o in order[:3]], sc[order[0]] - sc[order[1]], int(np.where(order == kidx[k])[0][0])))
    rel = [r[3] / max(r[0], 1e-9) for r in loo]
    t_hi, t_mid, table = calibrate(rel, [r[1] for r in loo])
    floor = float(np.percentile([r[0] for r in loo], 5))
    acc = {'一つ抜きの件数': len(loo), '1位の的中率': round(sum(r[1] for r in loo) / len(loo), 3), '上位3位以内の的中率': round(sum(r[2] for r in loo) / len(loo), 3),
           '確信度の統計量': '（1位−2位）÷1位', 'しきい値（高）': round(t_hi, 3), 'しきい値（中）': round(t_mid, 3), 'スコアの下限（既存の5%点）': round(floor, 3),
           '人の主な解法が AI の10位以下になる割合（既存）': round(sum(1 for r in loo if r[4] >= 10) / len(loo), 4), '区間ごとの的中率': table}
    C = normalize(S)
    allsc = (C @ X.T).toarray()
    cname = {c['id']: c['name'] for c in techs}
    rows, newcard = [], collections.defaultdict(list)
    for p in P:
        if p['quality']['status'] != 'published':
            continue
        i = row[p['id']]; sc = allsc[:, i]
        order = list(np.argsort(-sc)[:3])
        top = sc[order[0]]
        conf = confidence((top - sc[order[1]]) / max(top, 1e-9), top, t_hi, t_mid, floor)
        rec = [K[order[0]]] + [K[o] for o in order[1:] if sc[o] >= 0.9 * top and top >= floor]
        cur_main, cur_any = linked_main.get(p['id'], []), linked_any.get(p['id'], [])
        why = topterms(v, X[i], C[order[0]])
        if not cur_any:
            if conf == '低':
                status = '新しいカードの候補・または関連付け不要（要人手確認）'
                newcard[(p['field'], tuple(sorted(p.get('tags', []))[:2]))].append(p['id'])
            else:
                status = '既存カードで対応できる候補（AI判定・要確認）' + ('・複数カード' if len(rec) > 1 else '')
        else:
            # 今の主な解法が AI の上位10位に入らず、そのスコアも低ければ「不適切の疑い」
            ranks = {K[o]: r for r, o in enumerate(np.argsort(-sc))}
            worst = [m for m in cur_main if ranks.get(m, 999) >= 10] if cur_main else []
            if worst:
                status = '今の関連付けが不適切の疑い（AI判定・要確認）'
            elif cur_main and K[order[0]] not in cur_any and conf == '高':
                status = '追加の関連付けの候補（AI判定・要確認）'
            else:
                status = '問題なし（AI判定）'
        rows.append({'問題ID': p['id'], '区分': cohort(p), '分野': p['field'],
                     '関連解法カード（主）': ' '.join(cur_main), '関連解法カード（すべて）': ' '.join(cur_any),
                     '推奨関連付け': ' '.join(rec) if conf != '低' else '', '推奨カード名': ' / '.join(cname[k] for k in rec) if conf != '低' else '',
                     '確信度': conf, 'スコア': f'{top:.3f}', '判定根拠': ('共通の特徴語：' + '，'.join(why)) if why else '共通の特徴語なし',
                     '要確認状態': status, '人手確認状態': '未確認'})
    # 新しいカードの候補：分野ごとに、低スコアの未結合問題のタグを集計
    tagc = collections.defaultdict(collections.Counter)
    for r in rows:
        if r['要確認状態'].startswith('新しいカード'):
            p = next(q for q in P if q['id'] == r['問題ID'])
            for t in p.get('tags', []):
                tagc[p['field']][t] += 1
    proposals = {f: [(t, n) for t, n in c.most_common(8) if n >= 4] for f, c in tagc.items()}
    return rows, acc, {f: v for f, v in proposals.items() if v}


# ---------------------------------------------------------------- 4. 難易度
def difficulty(P):
    import numpy as np
    def feats(p):
        st = p['statement']['tex']; sol = '\n'.join(s['tex'] for s in p.get('solutions', []))
        n_items = max(1, st.count('\\item'))
        proof = bool(re.search(r'示せ|証明せよ|示しなさい', st))
        return {'min': p.get('minutes') or 0, 'sol': len(sol) + len(p['answer']['tex']), 'items': n_items, 'proof': proof}
    groups = collections.defaultdict(list)
    for p in P:
        groups[(p['field'], cohort(p))].append(p)
    rows, by_field = [], {}
    for (field, co), ps in groups.items():
        F = {p['id']: feats(p) for p in ps}
        # 手間の指標：想定時間（著者の見積もり）と解答・解説の長さの対数を、同じ分野・同じ区分の中で標準化して平均
        lm = np.array([math.log(1 + F[p['id']]['min']) for p in ps]); ls = np.array([math.log(1 + F[p['id']]['sol']) for p in ps])
        z = lambda a: (a - a.mean()) / (a.std() or 1)
        e = (z(lm) + z(ls)) / 2
        E = {p['id']: float(x) for p, x in zip(ps, e)}
        med = {}
        for lv in sorted({p['level'] for p in ps}):
            vals = [E[p['id']] for p in ps if p['level'] == lv]
            if len(vals) >= 5:
                med[lv] = statistics.median(vals)
        by_field[f'{field}/{co}'] = {'問題数': len(ps), '難易度の分布': dict(sorted(collections.Counter(p['level'] for p in ps).items())),
                                     '難易度ごとの想定時間の中央値': {lv: statistics.median([F[p['id']]['min'] for p in ps if p['level'] == lv]) for lv in sorted({p['level'] for p in ps})},
                                     '手間の指標の中央値（難易度ごと）': {k: round(v, 2) for k, v in med.items()},
                                     '難易度と手間の指標の順位相関': round(spearman([p['level'] for p in ps], [E[p['id']] for p in ps]), 3) if len(ps) >= 10 else None}
        for p in ps:
            f = F[p['id']]; cur = p['level']
            rec, why, state = cur, [], '変更なし（AI判定）'
            if len(med) >= 2:
                near = min(med, key=lambda lv: abs(med[lv] - E[p['id']]))
                if abs(near - cur) >= 2:
                    rec = near
                    why.append(f'同じ分野の難易度 {near} の問題に近い手間（指標 {E[p["id"]]:+.2f}，難易度 {cur} の中央値 {med.get(cur, float("nan")):+.2f}）')
                    state = '要確認（AI判定）'
            if f['min'] <= 10 and cur >= 4:
                why.append(f'院試難関なのに想定時間 {f["min"]}分'); state = '要確認（AI判定）'
            if f['min'] >= 40 and cur <= 1:
                why.append(f'標準以下なのに想定時間 {f["min"]}分'); state = '要確認（AI判定）'
            if not why:
                why.append(f'想定時間 {f["min"]}分・解答と解説 {f["sol"]}字・小問 {f["items"]}・{"証明あり" if f["proof"] else "計算・判定"}．同じ分野の同じ難易度の範囲内')
            rows.append({'問題ID': p['id'], '区分': cohort(p), '分野': field, '公開状態': '公開' if p['quality']['status'] == 'published' else '非公開',
                         '現在の難易度': cur, '推奨難易度': rec if state.startswith('要確認') and rec != cur else cur,
                         '想定時間（分）': f['min'], '小問数': f['items'], '証明を含む': 'はい' if f['proof'] else 'いいえ',
                         '判定根拠': '；'.join(why), '確認状態': state, '人手確認状態': '未確認'})
    return rows, by_field


# ---------------------------------------------------------------- 5. 採点（小問ごとの自動採点の見込み）
def grading(P):
    """院試類題の小問を、答えの形で分ける（見込み。実際に自動採点にするかは入力用の答えを人が書いてから）。
    証明・説明     … 問題文の小問が「示せ・証明せよ・説明せよ」、または答えが「証明・略・解説」 → 自動採点しない
    数値           … 答えが変数を含まない式（分数・根号・π・e を含んでよい）
    記号の式       … 1文字の変数を含む式（同値の判定に代入を使う）
    集合・構造・その他 … 群・環の同型類、集合、反例、はい/いいえ など → 自己採点を続ける"""
    out = collections.Counter(); per = collections.Counter()
    for p in P:
        if not adapted(p) or p['quality']['status'] != 'published':
            continue
        st = p['statement']['tex']
        items = re.split(r'\\item', st)[1:] or [st]
        ans = p['answer']['tex']
        parts = re.split(r'(?=\(\d+\))', ans)
        parts = [x for x in parts if x.strip()] or [ans]
        kinds = []
        for k, it in enumerate(items):
            a = parts[k] if k < len(parts) else ''
            a = re.sub(r'^\(\d+\)\s*', '', a).strip()
            if re.search(r'示せ|証明せよ|説明せよ|論ぜよ|述べよ', it) or re.search(r'^(証明|略|解説|下の解説|上の解説)', a) or not a:
                kinds.append('証明・説明')
                continue
            m = ' '.join(re.findall(r'\$([^$]*)\$', a)) or a
            body = re.sub(r'\\(frac|dfrac|sqrt|pi|cdot|times|log|ln|left|right|displaystyle|,)', ' ', m)
            letters = set(re.findall(r'(?<![A-Za-z\\])[a-zA-Z](?![A-Za-z])', body)) - {'e', 'i'}
            if re.search(r'\\cong|\\mathbb|\\{|\\}|\\rtimes|\\oplus|同型|反例|はい|いいえ|存在|ない|ある|正しい|偽|真', a):
                kinds.append('集合・構造・その他')
            elif not letters and re.search(r'\d|\\pi|\\infty', body):
                kinds.append('数値')
            elif letters and len(body) < 120:
                kinds.append('記号の式')
            else:
                kinds.append('集合・構造・その他')
        for k in kinds:
            out[k] += 1
        per['すべての小問が証明・説明' if all(k == '証明・説明' for k in kinds) else '自動採点できる見込みの小問を含む' if any(k in ('数値', '記号の式') for k in kinds) else 'その他'] += 1
    return {'小問の数（類題・公開）': sum(out.values()), '小問の内訳': dict(out), '問題の内訳': dict(per)}


def spearman(a, b):
    import numpy as np
    from scipy.stats import spearmanr
    if len(set(a)) < 2:
        return float('nan')
    return float(spearmanr(a, b).correlation)


def write_csv(path, rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator='\n')
    w.writeheader(); w.writerows(rows)
    path.write_text(buf.getvalue(), encoding='utf-8')


def katex_summary():
    r = subprocess.run(['node', str(ROOT / 'tools/check_katex.cjs')], capture_output=True, text=True, cwd=ROOT)
    m = re.search(r'([\d,]+)\s*個', r.stdout + r.stderr)
    return {'終了コード': r.returncode, '出力': (r.stdout.strip().splitlines() or [''])[-1][:200]}


def main():
    P = problems()
    summary = {'整合性': integrity(P), '数式の描画（data/ の全数式を KaTeX で）': katex_summary()}
    crow, ai, cacc = classify(P)
    write_csv(AUD / 'euclea_classification_audit.csv', crow)
    pubA = [r for r in crow if r['区分'] == '類題' and r['公開状態'] == '公開']
    summary['単元'] = {'一つ抜きの検証（既存）': cacc,
                     '類題（公開）の確信度': dict(collections.Counter(r['確信度'] for r in pubA)),
                     '類題（公開）の状態': dict(collections.Counter(r['AI判定状態'] for r in pubA)),
                     '類題（公開）の未分類の理由': dict(collections.Counter(r['未分類の理由'] for r in pubA if r['未分類の理由'])),
                     '既存の状態': dict(collections.Counter(r['AI判定状態'] for r in crow if r['区分'] == '既存')),
                     '分野の確認（全体）': sum(1 for r in crow if '分野の確認' in r['AI判定状態'])}
    # 分野の確認の新旧（v0.6 の全コース定義 → v0.6.1 の同じコースの定義）。公開中の院試類題で、問題 ID の集合として比べる
    course = course_of()
    acc_ = cacc
    new_ids = {r['問題ID'] for r in pubA if '分野の確認' in r['AI判定状態']}
    old_ids = {r['問題ID'] for r in pubA if r['旧定義の分野の確認（v0.6）']}
    byid_r = {r['問題ID']: r for r in pubA}
    t_new, t_old = acc_['分野の確認の倍率（既存の99%点）'], acc_['旧定義の倍率（全コース、既存の99%点）']
    def why_removed(r):
        a = r['全コースで最も近い分野']
        return '全コースで最も近い分野が別のコース（新定義では比べない）' if a and course.get(a) != course.get(r['現在の分野']) else 'その他'
    def why_added(r):
        a = r['全コースで最も近い分野']
        if a and course.get(a) != course.get(r['現在の分野']):
            return '全コースで最も近いのは別のコースの分野だった（旧定義ではその倍率で判定）。同じコースの別分野の倍率が新しいしきい値以上'
        if not a:
            return '全コースで最も近いのは自分の分野（旧定義では判定しない）'
        return f'同じ別分野の倍率が {t_new}〜{t_old} 倍（しきい値が下がった分）'
    removed = sorted(old_ids - new_ids); added = sorted(new_ids - old_ids)
    summary['分野の確認の新旧'] = {
        '旧定義（v0.6）': f'自分の分野の単元の1位のスコアに対し、全コースの全単元の中で最も高いスコアが別の分野で、その比が既存の問題（一つ抜き）の 99% 点 {t_old} 倍以上',
        '新定義（v0.6.1）': f'比べる単元を同じコースの分野に限る。しきい値も同じ定義で既存の問題から求め直した 99% 点 {t_new} 倍以上',
        'コースと科目の対応（js/catalog.js の COURSES と同じ）': {**COURSE_SUBJECTS, 'univ': '上のどれにも入らない科目（解析・代数・幾何・その他）'},
        '旧定義の件数': len(old_ids), '新定義の件数': len(new_ids), '両方': len(old_ids & new_ids),
        '旧定義だけ（外れた）': len(removed), '新定義だけ（加わった）': len(added),
        '外れた理由': dict(collections.Counter(why_removed(byid_r[i]) for i in removed)),
        '加わった理由': dict(collections.Counter(why_added(byid_r[i]) for i in added)),
        '問題 ID の重複': {'旧': len(old_ids) != sum(1 for r in pubA if r['旧定義の分野の確認（v0.6）']), '新': len(new_ids) != sum(1 for r in pubA if '分野の確認' in r['AI判定状態'])},
        'しきい値が下がった理由': '旧定義では、内容の重なる別のコースの単元（例：数検の解析と大学数学の微分積分）とも比べるため、既存の問題でも別のコースの単元が一番近くなることがあり、どのコースでも倍率の分布の上側が大きく、99% 点が高く出ていた（コース別の値は 単元 → 一つ抜きの検証 → 分野の確認の倍率（コース別））。しきい値が下がった分が増加の主因',
    }

    # 単元の粒度：人の割り当て数・AI の候補数（類題）の分布と、未分類の類題のタグから新しい単元の候補
    syl = load('content/syllabus.json')
    byid = {p['id']: p for p in P}
    ai_per_unit = collections.Counter(c['u'] for cs in ai.values() for c in cs)
    sizes = [len(u['problems']) for f in syl['fields'] for u in f['units']]
    newunit = collections.defaultdict(collections.Counter)
    for r in pubA:
        if r['確信度'] == '低':
            for t in byid[r['問題ID']].get('tags', []):
                newunit[r['現在の分野']][t] += 1
    summary['単元の粒度'] = {'単元数': len(sizes), '人の割り当てが0問の単元': sizes.count(0), '1問の単元': sizes.count(1), '2問以上の単元': sum(1 for x in sizes if x >= 2),
                         'AI の候補が付いた単元': len(ai_per_unit), 'AI の候補が20問以上の単元（粗すぎる可能性）': {u: n for u, n in ai_per_unit.most_common() if n >= 20},
                         '新しい単元の候補（未分類の類題に多いタグ、分野ごと上位）': {f: [(t, n) for t, n in c.most_common(6) if n >= 10] for f, c in sorted(newunit.items()) if any(n >= 10 for n in c.values())}}
    syl_units = {u['id'] for f in load('content/syllabus.json')['fields'] for u in f['units']}
    UNITS_AI.write_text(json.dumps({'schema': 'euclea.units_ai/1',
        'note': 'AI判定の単元候補（tools/scale_audit.py）。人の確認前。単元の充足率（syllabus.json・coverage）には入れない。確信度 高・中だけを載せる。人が確認したら syllabus.json の problems に移す。',
        'method': 'TF-IDF（文字 2-gram と LaTeX の命令）で単元名＋人が割り当てた問題と比べる。しきい値は既存の問題での一つ抜きの的中率 80%/60%。',
        'validation': cacc, 'candidates': dict(sorted(ai.items()))}, ensure_ascii=False, indent=0, separators=(',', ':')) + '\n', encoding='utf-8')
    srows, sacc, newc = solution_links(P)
    write_csv(AUD / 'euclea_solution_link_audit.csv', srows)
    summary['解法カード'] = {'一つ抜きの検証（既存の主な解法）': sacc, '状態（区分ごと）': {co: dict(collections.Counter(r['要確認状態'] for r in srows if r['区分'] == co)) for co in ('既存', '類題')},
                         '新しいカードの候補（分野ごとのタグ）': newc}
    drows, dfield = difficulty(P)
    write_csv(AUD / 'euclea_difficulty_audit.csv', drows)
    summary['難易度'] = {'状態（区分ごと）': {co: dict(collections.Counter(r['確認状態'] for r in drows if r['区分'] == co)) for co in ('既存', '類題')}, '分野ごと': dfield}
    summary['採点'] = grading(P)
    (AUD / 'scale-audit.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding='utf-8')
    print(json.dumps({k: summary[k] for k in ('整合性', '単元')}, ensure_ascii=False, indent=1)[:4000])
    print(json.dumps(summary['解法カード'], ensure_ascii=False)[:1500])
    print(json.dumps(summary['難易度']['状態（区分ごと）'], ensure_ascii=False))


def check():
    errs = []
    d = json.load(open(UNITS_AI, encoding='utf-8'))
    P = {p['id']: p for p in problems()}
    units = {u['id']: f['field'] for f in load('content/syllabus.json')['fields'] for u in f['units']}
    human = {pid for f in load('content/syllabus.json')['fields'] for u in f['units'] for pid in u['problems']}
    if d.get('schema') != 'euclea.units_ai/1':
        errs.append('schema が違う')
    for pid, cs in d['candidates'].items():
        p = P.get(pid)
        if not p:
            errs.append(f'{pid} が content に無い'); continue
        if p['quality']['status'] != 'published':
            errs.append(f'{pid} は非公開なのに候補がある')
        if pid in human:
            errs.append(f'{pid} は人の割り当てがあるのに AI の候補がある')
        for c in cs:
            if c['u'] not in units:
                errs.append(f'{pid} の候補 {c["u"]} は単元表に無い')
            elif units[c['u']] != p['field']:
                errs.append(f'{pid} の候補 {c["u"]} は別の分野')
            if c['c'] not in ('高', '中'):
                errs.append(f'{pid} の確信度 {c["c"]}')
    if errs:
        print('\n'.join(errs[:20])); return 1
    print(f'AI判定の単元候補 {len(d["candidates"])}問：形・分野・単元・人の割り当てとの重なりに問題なし')
    return 0


if __name__ == '__main__':
    sys.exit(check() if '--check' in sys.argv else main())
