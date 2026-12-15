"""院試類題の公開品質監査 Phase 1。

類題（provenance.rights = adapted）について、人が確認する順番を決めるための「疑いの信号」を集める。
公開・非公開の判断はしない（問題データも公開状態も変えない）。AI による類似度の判定で公開の可否を確定しない。

入力
  リポジトリの content/（類題の本文）
  --workbook       参考元を含む統合管理表（リポジトリの外に置く。中にあれば断る）
  --memo-workbook  取り込み前の管理表（メモ列に「原題の誤植を指摘」などの作成時の記録が残っている。任意）
出力
  docs/audit/adapted-phase1.md, .csv   公開してよい監査結果（ID・信号・優先度だけ。参考元の情報は入れない）
  --private-out    参考元・照合した式・確認欄を含む確認用の管理表（.xlsx、リポジトリの外だけ）

  python3 tools/audit_adapted.py --workbook ~/EUCLEA問題管理表.xlsx --memo-workbook 元の管理表.xlsx --private-out /tmp/類題監査.xlsx
  python3 tools/audit_adapted.py --check     公開ファイルに参考元らしい文字列が無いこと・ID と公開状態が今のデータと合うこと（CI 用）
"""
import argparse, csv, collections, io, json, random, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUB_MD = ROOT / 'docs/audit/adapted-phase1.md'
PUB_CSV = ROOT / 'docs/audit/adapted-phase1.csv'
SEED = 20261215
SAMPLE_N = 100

# 原題・前問などへの参照
REF = re.compile(r'原題|原問題|元の問題|元問題|原典|原文|原著|原解答|元の設問')
SELF = re.compile(r'前問|前の問題|上の問題|問 ?\d+ ?の(結果|記号|設定)|下図|上図|右図|左図|図のよう|図に示|前述の|先の問')
# 作成時のメモに残る「原題を細部まで写して直した」記録（誤植・誤記・不備の指摘）
TRACK = re.compile(r'原題.{0,40}(誤植|誤記|脱字|不備|欠落|欠如|食い違|冗長|誤り|不明瞭|曖昧|判読|修正)')
# 公開してよいファイルに入ってはいけない文字列（参考元の手がかり）
LEAK = re.compile(r'大学|University|Qualifying|資格試験|入試|年度|『|』|演習編|近代数学講座|Day ?\d|Problem ?\d|第\d+問|研究科|専攻')

SIGNALS = {
    'TRACK': '作成時のメモに、原題の誤植・不備を直した記録がある（原題を細部まで写している疑い）',
    'EXACT': '参考元の記録にある原題の特徴的な式が、問題文にそのまま含まれる',
    'SKEL': '参考元の記録にある原題の式と、数字だけが違う式が問題文に含まれる',
    'SELF_Q': '問題文が「前問」「図」など、この問題の外にあるものを参照している',
    'REF_X': '答え・解説・アイデア・テーマに「原題」への言及がある',
    'SELF_X': '答え・解説・アイデアが「前問」などを参照している',
    'REF_Q': '問題文が「原題」を参照している（非公開の 278問）',
    'ORIG_ITEM': '「原題の $\\cdots$ で同じことを行え」のように、元の問題の式・主張を書き写した小問がある（言い換えると元の問題そのものの出題になる）',
}

# 類似 15組の分類（AI の提案。人が確定する）。重複の判定と、参考元との類似（著作権）の判定は別に記録する。
PAIR_CLASS = {
    ('AN-CPX-302', 'AN-CPX-319'): ('同じ原理・異なる状況', '両方残す', '被積分関数が別．どちらも有理関数の留数計算の練習'),
    ('AL-GRP-049', 'AL-GRP-051'): ('文章だけが似ている', '両方残す', '問題文は定型文「位数 N の群を決定せよ」で同じだが，位数 52 と 42 で構造が違う'),
    ('AL-GRP-097', 'AL-GRP-196'): ('数値や条件だけを変えた（部分重複）', '統合を検討', '3小問のうち 2つ（$|HK|$ の公式，$S_3$ の例）が同一'),
    ('AL-GRP-152', 'AL-GRP-168'): ('同じ原理・異なる状況', '両方残す', '位数が違い，論法も異なる（元の数え上げ／$n_5=1$）'),
    ('AN-CPX-036', 'AN-CPX-1323'): ('完全重複', '片方に統合', '関数・小問・答えが実質同一'),
    ('AN-CPX-603', 'AN-CPX-683'): ('数値や条件だけを変えた', '統合または小問の差し替えを検討', '(1) は $\\cos$ の符号が違うだけで同じ式．残りの小問は別'),
    ('AL-RNG-167', 'AL-RNG-188'): ('数値や条件だけを変えた（部分重複）', '統合を検討', '扱う 3つの環が同じ（UFD か PID かの問い方だけが違う）'),
    ('AL-GRP-155', 'AL-GRP-168'): ('数値や条件だけを変えた', '難易度別の価値を確認', '同じ $n_5=1$ の論法で位数だけ違う．1225 は可換性の小問が加わる'),
    ('AN-CPX-128', 'AN-CPX-270'): ('数値や条件だけを変えた', '難易度別の価値を確認', '一方は一般の $a$，他方は $a$ に具体値を入れた計算'),
    ('AN-CPX-002', 'AN-CPX-1247'): ('同じ原理・異なる状況（部分重複）', '両方残す（重なる小問を確認）', '$\\int\\log x/(x^2+a^2)^2$ が両方にある'),
    ('AN-CPX-019', 'AN-CPX-025'): ('数値や条件だけを変えた', '両方残す（同じ型の練習）', '多項式だけ違うルーシェの定理の練習'),
    ('AN-CPX-229', 'AN-CPX-270'): ('同じ原理・異なる状況', '両方残す', '被積分関数が別．どちらも鍵穴積分'),
    ('AN-CPX-138', 'AN-CPX-197'): ('数値や条件だけを変えた（部分重複）', '両方残す（重なる小問を確認）', '一般の $a$ と $a=2$．後者は別の小問を含む'),
    ('AN-CPX-151', 'AN-CPX-157'): ('同じ原理・異なる状況', '両方残す', '$x\\sin x/(x^2+a^2)$ を共通に使うが，問う積分が違う'),
    ('AN-CPX-258', 'AN-CPX-269'): ('数値や条件だけを変えた', '統合を検討', '接する 2円の三日月形を平行移動・回転しただけで手順が同じ'),
}


def inside_repo(p):
    t = Path(p).expanduser().resolve()
    return t == ROOT or t.is_relative_to(ROOT)


def load_problems():
    out = {}
    for f in sorted((ROOT / 'content/problems').glob('*.json')):
        d = json.load(open(f, encoding='utf-8'))
        for p in (d if isinstance(d, list) else d.get('problems', [])):
            out[p['id']] = p
    return out


def fields(p):
    return {'theme': p.get('theme', ''), 'statement': p['statement']['tex'], 'answer': p['answer']['tex'],
            'solution': '\n'.join(s['tex'] for s in p.get('solutions', [])), 'idea': p.get('idea', {}).get('tex', '')}


def norm(s):
    s = re.sub(r'\\(displaystyle|left|right|,|;|!|quad|qquad|big|Big)', '', s)
    s = re.sub(r'\s+', '', s)
    return s.replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac')


def skel(s):
    return re.sub(r'\d+', '#', norm(s))


def source_note(src):
    """参考元の最後の（…）にある原題の要約"""
    m = re.findall(r'（([^（）]*(?:（[^（）]*）[^（）]*)*)）', src or '')
    return m[-1] if m else ''


def source_kind(src):
    s = src or ''
    if '『' in s:
        return '演習書'
    if re.search(r'研究科|専攻|修士|博士', s):
        return '国内院試'
    if re.search(r'Qualifying|QE|PhD|資格試験|University|大学', s):
        return '海外の資格試験'
    return 'その他'


def read_workbook(path, sheet='問題一覧'):
    import openpyxl
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True)[sheet]
    rows = ws.iter_rows(values_only=True)
    head = next(rows)
    return {r[0]: dict(zip(head, r)) for r in rows if r and r[0]}


# ---------- 非公開 278問の直しやすさ ----------
def fixability(st):
    """非公開の問題文で「原題」を参照している箇所が、どの小問にあるか・直後に原題の式や主張が書き写されているかを見る。
    返り値：(区分, 理由, 原題の内容を小問に含むか)"""
    parts = re.split(r'\\item', st)
    head, items = parts[0], parts[1:]
    refs = []
    for idx, part in enumerate([head] + items):
        for m in REF.finditer(part):
            after = part[m.end():m.end() + 14]
            refs.append((idx, bool(re.match(r'\s*(の|と同じ|では)?\s*(\$|（|\\\[|「)', after))))
    if not refs:
        return '要確認', '参照が見つからない', False
    copied = any(e for _, e in refs)
    ref_items = {i for i, _ in refs if i > 0}
    if any(i == 0 for i, _ in refs) or not items or len(ref_items) >= len(items):
        return 'B 作り直しが要る', '問題文の前提、またはすべての小問が原題に依存する', copied
    return 'A 小問を削れば自己完結する見込み', f'{len(items)}小問のうち {len(ref_items)}小問だけが原題を参照する', copied


def analyse(probs, wb, memo_wb):
    adapted = {k: p for k, p in probs.items() if p.get('provenance', {}).get('rights') == 'adapted'}
    # 式の珍しさ：全問題の問題文での出現数
    all_st = [norm(p['statement']['tex']) for p in probs.values()]
    all_sk = [skel(p['statement']['tex']) for p in probs.values()]
    rec = {}
    for pid, p in sorted(adapted.items()):
        F = fields(p)
        w = (wb or {}).get(pid, {})
        src = w.get('参考元（非公開）') or ''
        memo = ' '.join(str(x.get('メモ') or '') for x in ((memo_wb or {}).get(pid, {}), w) if x)
        sig, detail = [], []
        if REF.search(F['statement']):
            sig.append('REF_Q')
        if any(REF.search(F[f]) for f in ('answer', 'solution', 'idea', 'theme')):
            sig.append('REF_X')
        if SELF.search(F['statement']):
            sig.append('SELF_Q')
        if any(SELF.search(F[f]) for f in ('answer', 'solution', 'idea')):
            sig.append('SELF_X')
        m = TRACK.search(memo)
        if m:
            sig.append('TRACK'); detail.append('メモ：' + memo[max(0, m.start() - 10):m.end() + 30])
        note = source_note(src)
        st, sk = norm(F['statement']), skel(F['statement'])
        exact, near = [], []
        for f in re.findall(r'\$([^$]+)\$', note):
            n = norm(f)
            if len(n) < 8:
                continue
            if n in st and sum(n in s for s in all_st) <= 3:
                exact.append(f)
            elif skel(f) in sk and sum(skel(f) in s for s in all_sk) <= 3:
                near.append(f)
        if exact:
            sig.append('EXACT'); detail.append('一致した式：' + '，'.join(exact))
        if near:
            sig.append('SKEL'); detail.append('数字だけ違う式：' + '，'.join(near))
        status = p['quality']['status']
        if status == 'hidden':
            prio = 'P3'
        elif {'TRACK', 'EXACT', 'SELF_Q'} & set(sig):
            prio = 'P1'
        elif {'SKEL', 'REF_X', 'SELF_X'} & set(sig):
            prio = 'P2'
        else:
            prio = ''
        fix = fixability(F['statement']) if status == 'hidden' else ('', '', False)
        if fix[2]:
            sig.append('ORIG_ITEM')
        rec[pid] = dict(id=pid, status=status, field=p['field'], level=p['level'], theme=p['theme'], signals=sig,
                        priority=prio, fix=fix[0], fix_note=fix[1], src=src, kind=source_kind(src), note=note,
                        detail=' / '.join(detail), memo=memo.strip())
    # 抜き取り：信号のない公開問題から、分野の比で SAMPLE_N 問
    quiet = [r for r in rec.values() if r['status'] == 'published' and not r['priority']]
    by = collections.defaultdict(list)
    for r in quiet:
        by[r['field']].append(r)
    rng = random.Random(SEED)
    quota = {f: max(1, round(SAMPLE_N * len(v) / len(quiet))) for f, v in by.items()}
    while sum(quota.values()) > SAMPLE_N:
        quota[max(quota, key=lambda f: quota[f])] -= 1
    for f, v in sorted(by.items()):
        for r in rng.sample(sorted(v, key=lambda r: r['id']), min(quota[f], len(v))):
            r['priority'] = 'S'
    return rec


def pairs_of(probs):
    nd = json.load(open(ROOT / 'docs/audit/coverage-report.json', encoding='utf-8'))['nearDuplicates']
    ad = lambda i: probs.get(i, {}).get('provenance', {}).get('rights') == 'adapted'
    return [(a, b, s) for a, b, s in nd if ad(a) and ad(b)]


# ---------- 公開ファイル ----------
def public_rows(rec):
    out = []
    for r in sorted(rec.values(), key=lambda r: ({'P1': 0, 'P2': 1, 'P3': 2, 'S': 3}.get(r['priority'], 9), r['id'])):
        if not (r['priority'] or r['signals']):
            continue
        out.append({'ID': r['id'], '公開状態': {'published': '公開', 'hidden': '非公開'}[r['status']], '優先度': r['priority'] or '-',
                    '信号': ' '.join(r['signals']), '非公開の直しやすさ': r['fix']})
    return out


def write_public(rec, probs):
    rows = public_rows(rec)
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator='\n')
    w.writeheader(); w.writerows(rows)
    PUB_CSV.write_text(buf.getvalue(), encoding='utf-8')
    c = collections.Counter(r['priority'] for r in rec.values())
    pub = [r for r in rec.values() if r['status'] == 'published']
    sigc = collections.Counter(s for r in rec.values() for s in r['signals'])
    sigp = collections.Counter(s for r in pub for s in r['signals'])
    fixc = collections.Counter(r['fix'] for r in rec.values() if r['status'] == 'hidden')
    ids = lambda pr: '、'.join(r['id'] for r in sorted(rec.values(), key=lambda r: r['id']) if r['priority'] == pr)
    L = ['# 院試類題の公開品質監査 Phase 1', '',
         '`tools/audit_adapted.py` が作る。**問題データと公開状態は変えていない。** ここにあるのは人が確認する順番を決めるための「疑いの信号」で、',
         '公開してよいか・著作権上問題があるかの判定ではない。判定は人が、元の問題と見比べて行う（AI の類似度だけで公開の可否を確定しない）。', '',
         '参考元（元の問題の出典と要約）は非公開の統合管理表にだけあり、このファイルと CSV には入れていない。確認用の管理表（参考元・照合した式・確認欄つき）は',
         '`--private-out` でリポジトリの外に書き出す。', '',
         '## 対象', '',
         f'類題 {len(rec):,}問（公開 {len(pub):,}問・非公開 {len(rec) - len(pub)}問）。', '',
         '## 確かめられること・確かめられないこと', '',
         '- 元の問題の全文は手元に無い。照合できるのは、統合管理表の参考元に書かれた元の問題の短い要約（式を含むものは '
         f'{sum(1 for r in rec.values() if re.search(r"[$]", r["note"]))}問）と、作成時のメモだけ。',
         '- したがって「信号が無い」は「元の問題に似ていない」ことを意味しない。信号の無い問題からも抜き取り（優先度 S）で人が確認し、見落としの割合を見積もる。',
         '- `EXACT` は記録された式が問題文にそのまま現れることを見るだけなので、広く使われる記号（例：$H_n-\\log n$）の一致も拾う。逆に、要約に式が無い問題では働かない。',
         '- 解説が元の解答の表現を引き継いでいるか（解答の独立性）は、元の解答が手元に無いので機械的には調べられない。確認者が元の解答と見比べる。', '',
         '## 信号', '',
         '| 信号 | 意味 | 公開中 | 全体 |', '|---|---|---:|---:|']
    for k, v in SIGNALS.items():
        L.append(f'| `{k}` | {v} | {sigp[k]} | {sigc[k]} |')
    L += ['', '## 確認の優先度', '',
          '| 優先度 | 対象 | 問題数 |', '|---|---|---:|',
          f'| P1 | 公開中で `TRACK`・`EXACT`・`SELF_Q` のどれかがある（元の問題を細部まで写した疑い・自己完結でない） | {c["P1"]} |',
          f'| P2 | 公開中で `SKEL`・`REF_X`・`SELF_X` のどれかがある | {c["P2"]} |',
          f'| P3 | 非公開（問題文が「原題」を参照）。直しやすさの見込みつき | {c["P3"]} |',
          f'| S | 信号の無い公開問題からの抜き取り（分野の比で {SAMPLE_N}問、乱数の種 {SEED}） | {c["S"]} |', '',
          '確認者は 4つの観点を別々に判定する（確認用の管理表に欄がある）。', '',
          '- **独自性**：元の問題の文章・構成・特徴的な表現を引き継いでいないか', '- **数学的独立性**：数値や記号を変えただけで、実質的に元の問題を複製していないか',
          '- **解答の独立性**：解説が元の解答の表現や論理展開をそのまま引き継いでいないか', '- **自己完結性**：元の問題を見なくても解けるか', '',
          '## 非公開 278問の直しやすさ（見込み）', '',
          '「原題」の語を消すだけでは足りない。問題を解くのに必要な条件・定義が問題文にあるか、どの小問が元の問題に依存するかで分けた（AI の見込み。直す人が確かめる）。', '',
          '| 区分 | 問題数 | うち `ORIG_ITEM` |', '|---|---:|---:|']
    for k in sorted(fixc):
        L.append(f'| {k} | {fixc[k]} | {sum(1 for r in rec.values() if r["fix"] == k and "ORIG_ITEM" in r["signals"])} |')
    L += ['', '- A：一部の小問だけが元の問題を参照する。その小問を削れば、残りは問題文だけで解ける見込み。',
          '- B：問題文の前提、またはすべての小問が元の問題に依存する。元の問題を見られる人が、条件・定義を書き足して作り直す。',
          f'- `ORIG_ITEM`（{sigc["ORIG_ITEM"]}問）：参照している小問に、元の問題の式や主張がそのまま書き写されている'
          '（例：「原題 $\\cdots$ で同じことを行え」）。「原題」の語を消せば読めるようになるが、それは元の問題そのものを出題することになるので、'
          '言い換えて残すか削るかは人が判断する。**語を消すだけの修正はしない。**', '',
          '## 公開中で「原題」への言及が残る問題（`REF_X`）', '',
          f'公開中で、答え・解説・アイデア・テーマのどれかに言及があるもの {sigp["REF_X"]}問（取り込み時に「直す候補」とした 79問）。言及を消すだけでなく、言及していた内容（元の問題の誤り・仮定の不足など）が',
          '問題文の条件に反映されているかを確かめる。', '',
          '## 類似している 15組', '',
          '重複かどうかの分類（AI の提案）。**重複の判定と、元の問題との類似（著作権）の判定は別に行う。** 下の表は重複の判定だけで、各問題の元の問題との類似は上の優先度に従って確認する。', '',
          '| 組 | 類似度 | 分類（提案） | 対応（提案） | 理由 |', '|---|---:|---|---|---|']
    for a, b, s in pairs_of(probs):
        cls = PAIR_CLASS.get((a, b)) or PAIR_CLASS.get((b, a)) or ('未分類', '人が分類する', '')
        L.append(f'| {a} / {b} | {s:.2f} | {cls[0]} | {cls[1]} | {cls[2]} |')
    L += ['', '## 問題の一覧', '', '問題ごとの信号と優先度は `docs/audit/adapted-phase1.csv`。', '',
          '### P1', '', ids('P1'), '', '### P2', '', ids('P2'), '', '### S（抜き取り）', '', ids('S'), '',
          '## 次の作業', '',
          '1. 確認用の管理表（リポジトリの外）で P1 から順に、元の問題と見比べて 4観点を判定する。',
          '2. 判定が「要修正」の公開問題は、直すまで非公開にするかを人が決める（このツールは公開状態を変えない）。',
          '3. 非公開 278問は A から直す。`ORIG_ITEM` の小問は、語を消して残すのではなく、削るか独自の問いに作り直す。直したら、問題文だけで解けるかと元の問題との類似を、別の人が確かめてから公開する。',
          '4. S の結果から、信号の無い問題での見落としの割合を見積もり、全件確認が要るかを決める。', '']
    PUB_MD.write_text('\n'.join(L), encoding='utf-8')
    return rows


# ---------- 確認用の管理表（非公開） ----------
def write_private(rec, probs, path):
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.worksheet.datavalidation import DataValidation
    wb = openpyxl.Workbook()
    us = wb.active; us.title = '使い方'
    for line in ['院試類題の公開品質監査 Phase 1（確認用・非公開）', '',
                 'このファイルは参考元を含むので、公開リポジトリに置かない。',
                 '信号は AI と機械的な照合による「疑い」で、判定ではない。元の問題と見比べて、4つの観点を別々に判定する。',
                 '判定：OK＝自分で問題ないと確認できた／要修正＝具体的な問題を見つけた（メモに書く）／未確認＝確認できていない',
                 '結論：公開継続／修正して公開継続／修正まで非公開／削除候補（重複など）',
                 '', '信号の意味'] + [f'{k}：{v}' for k, v in SIGNALS.items()]:
        us.append([line])
    us.column_dimensions['A'].width = 120
    head = ['優先度', 'ID', '公開状態', '分野', '難易度', 'テーマ', '信号', '照合の詳細', '参考元（非公開）', '参考元の種類', '原題の要約', '作成時のメモ',
            '非公開の直しやすさ', '見込みの理由', '独自性', '数学的独立性', '解答の独立性', '自己完結性', '結論', '確認者', '確認日', 'メモ']
    fill = PatternFill('solid', fgColor='FFF2CC')
    v4 = DataValidation(type='list', formula1='"OK,要修正,未確認"', allow_blank=True)
    vc = DataValidation(type='list', formula1='"公開継続,修正して公開継続,修正まで非公開,削除候補"', allow_blank=True)

    def sheet(name, rows):
        ws = wb.create_sheet(name)
        ws.append(head)
        for c in ws[1]:
            c.font = Font(bold=True)
        for r in rows:
            ws.append([r['priority'], r['id'], {'published': '公開', 'hidden': '非公開'}[r['status']], r['field'], r['level'], r['theme'],
                       ' '.join(r['signals']), r['detail'], r['src'], r['kind'], r['note'], r['memo'], r['fix'], r['fix_note']] + [''] * 8)
        n = ws.max_row
        if n > 1:
            dv4 = DataValidation(type='list', formula1='"OK,要修正,未確認"', allow_blank=True); ws.add_data_validation(dv4)
            dvc = DataValidation(type='list', formula1='"公開継続,修正して公開継続,修正まで非公開,削除候補"', allow_blank=True); ws.add_data_validation(dvc)
            dv4.add(f'O2:R{n}'); dvc.add(f'S2:S{n}')
            for row in ws.iter_rows(min_row=2, min_col=15, max_col=22):
                for c in row:
                    c.fill = fill
        for col, wdt in zip('ABCDEFGHIJKLMNOPQRSTUV', [6, 13, 7, 8, 5, 40, 14, 40, 40, 10, 30, 30, 18, 30, 9, 9, 9, 9, 14, 10, 11, 30]):
            ws.column_dimensions[col].width = wdt
        ws.freeze_panes = 'C2'
        return ws

    order = lambda r: r['id']
    sheet('P1 公開中・強い信号', sorted([r for r in rec.values() if r['priority'] == 'P1'], key=order))
    sheet('P2 公開中・弱い信号', sorted([r for r in rec.values() if r['priority'] == 'P2'], key=order))
    sheet('P3 非公開278', sorted([r for r in rec.values() if r['priority'] == 'P3'], key=lambda r: (r['fix'], r['id'])))
    sheet('S 抜き取り', sorted([r for r in rec.values() if r['priority'] == 'S'], key=order))
    ws = wb.create_sheet('類似15組')
    ws.append(['ID 1', 'ID 2', '類似度', '分類（AI の提案）', '対応（AI の提案）', '理由', 'ID 1 の参考元', 'ID 2 の参考元', '同じ参考元か',
               '重複の判定（人）', '著作権上の類似の判定（人）', '確認者', '確認日', 'メモ'])
    for c in ws[1]:
        c.font = Font(bold=True)
    for a, b, s in pairs_of(probs):
        cls = PAIR_CLASS.get((a, b)) or PAIR_CLASS.get((b, a)) or ('未分類', '人が分類する', '')
        sa, sb = rec[a]['src'], rec[b]['src']
        yr = lambda x: set(re.findall(r'(?:19|20)\d\d', x))
        same = '同じ可能性' if sa and sa[:4] == sb[:4] and yr(sa) & yr(sb) else ''
        ws.append([a, b, s, *cls, sa, sb, same, '', '', '', '', ''])
    for col, wdt in zip('ABCDEFGHIJKLMN', [12, 12, 7, 22, 22, 40, 40, 40, 8, 14, 14, 10, 11, 30]):
        ws.column_dimensions[col].width = wdt
    allws = wb.create_sheet('全件の信号')
    allws.append(['ID', '公開状態', '分野', '優先度', '信号', '参考元の種類'])
    for r in sorted(rec.values(), key=order):
        allws.append([r['id'], r['status'], r['field'], r['priority'], ' '.join(r['signals']), r['kind']])
    wb.save(path)


# ---------- CI 用の検査 ----------
def check():
    errs = []
    probs = load_problems()
    for f in (PUB_MD, PUB_CSV):
        if not f.exists():
            errs.append(f'{f.relative_to(ROOT)} が無い'); continue
        for i, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            m = LEAK.search(line)
            if m:
                errs.append(f'{f.relative_to(ROOT)}:{i} に参考元らしい文字列「{m.group(0)}」')
    if PUB_CSV.exists():
        for r in csv.DictReader(open(PUB_CSV, encoding='utf-8')):
            p = probs.get(r['ID'])
            if not p:
                errs.append(f'{r["ID"]} が content に無い'); continue
            if p.get('provenance', {}).get('rights') != 'adapted':
                errs.append(f'{r["ID"]} は類題ではない')
            st = {'公開': 'published', '非公開': 'hidden'}[r['公開状態']]
            if p['quality']['status'] != st:
                errs.append(f'{r["ID"]} の公開状態が今のデータ（{p["quality"]["status"]}）と違う → 監査をやり直す')
    for (a, b) in PAIR_CLASS:
        for i in (a, b):
            if i not in probs:
                errs.append(f'類似の組の {i} が content に無い')
    if errs:
        print('\n'.join(errs[:30])); return 1
    print('院試類題の監査ファイル：参考元らしい文字列なし・ID と公開状態は今のデータと一致')
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--workbook'); ap.add_argument('--memo-workbook'); ap.add_argument('--private-out'); ap.add_argument('--check', action='store_true')
    a = ap.parse_args(argv)
    if a.check:
        return check()
    if not a.workbook:
        ap.error('--workbook（参考元を含む統合管理表）が要る')
    for p in (a.workbook, a.memo_workbook, a.private_out):
        if p and inside_repo(p):
            print(f'{p} はリポジトリの中。参考元を含むファイルはリポジトリの外に置く'); return 2
    probs = load_problems()
    wb = read_workbook(a.workbook)
    memo = read_workbook(a.memo_workbook) if a.memo_workbook else None
    rec = analyse(probs, wb, memo)
    write_public(rec, probs)
    if a.private_out:
        write_private(rec, probs, a.private_out)
    c = collections.Counter(r['priority'] for r in rec.values())
    print('類題', len(rec), '優先度', dict(c))
    return check()


if __name__ == '__main__':
    sys.exit(main())
