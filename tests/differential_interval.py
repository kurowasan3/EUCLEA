"""区間演算（js/interval.js）の独立検証：mpmath（60 桁）の値が、エンジンの区間に入っているか（最終レビュー、2026-12-18）

包含の確かめ方：浮動小数点数の入力 x は、その2進の値そのもの（mpmath.mpf(float) は厳密）で真の値を計算する。
区間の端（浮動小数点数）も厳密に mpf にして比べる。真の値が区間の外なら、それは保証の破れ（不具合）。
区間が null（証明できない）のは破れではない。ただし、null が多すぎないか（実用性）も数える。

  python3 tests/differential_interval.py   （tests/run.mjs から呼ぶ。破れが1つでもあれば終了コード 1）
"""
import json, os, random, struct, subprocess, sys, tempfile
import mpmath as mp

mp.mp.dps = 60
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
viol, nulls, checked = [], [], 0


def run(tasks):
    with tempfile.TemporaryDirectory() as d:
        i, o = os.path.join(d, 'in.json'), os.path.join(d, 'out.json')
        json.dump(tasks, open(i, 'w'))
        subprocess.run(['node', os.path.join(ROOT, 'tests', 'differential_interval_dump.mjs'), i, o], check=True)
        return json.load(open(o))


def nxt(x, n=1):
    """x から n 個隣の浮動小数点数"""
    b = struct.unpack('<q', struct.pack('<d', x))[0]
    if x == 0:
        return n * 5e-324
    b += n if x > 0 else -n
    return struct.unpack('<d', struct.pack('<q', b))[0]


def inside(r, val, what):
    global checked
    if r is None:
        nulls.append(what)
        return
    checked += 1
    if not (mp.mpf(r[0]) <= val <= mp.mpf(r[1])):
        viol.append((what, r, mp.nstr(val, 25)))


# ---------------------------------------------------------------- 実数の関数（mpmath。エンジンと同じ実数の約束）
def F(name, x):
    x = mp.mpf(x)
    return {'sin': mp.sin, 'cos': mp.cos, 'tan': mp.tan, 'exp': mp.exp, 'ln': mp.log, 'sqrt': mp.sqrt, 'atan': mp.atan, 'asin': mp.asin,
            'acos': mp.acos, 'sinh': mp.sinh, 'cosh': mp.cosh, 'tanh': mp.tanh}[name](x)


def check_constants():
    out = run([{'kind': 'const', 'name': n} for n in ('PI', 'HALFPI', 'LN2', 'E')])
    for (n, ref), o in zip([('PI', mp.pi), ('HALFPI', mp.pi / 2), ('LN2', mp.log(2)), ('E', mp.e)], out):
        inside(o['r'], ref, f'定数 {n}')
    return '定数 π・π/2・ln 2・e（4 個）'


def check_points():
    P, PH = 3.141592653589793, 1.5707963267948966
    pts = {
        'exp': [0.0, 1e-300, -1e-300, 1.0, -1.0, 0.6931471805599453, 0.34657359027997264, 709.0, -700.0, -744.0, -745.1, -745.3, 1e-8, 20.5, -20.5, 100.25],
        'ln': [5e-324, 1e-310, 2.2250738585072014e-308, 1.0, nxt(1.0), nxt(1.0, -1), 1.4142135623730951, nxt(1.4142135623730951), 2.0, 1e300, 1.7976931348623157e308, 0.1, 10.0],
        'sin': [0.0, 1e-300, P, nxt(P), nxt(P, -1), PH, nxt(PH), nxt(PH, -1), 2 * P, 1e7, 2.0 ** 26, -2.0 ** 26, 0.7853981633974483, 3 * PH, 100.0, 1e-8, 355.0],
        'cos': [0.0, P, nxt(P), PH, nxt(PH), nxt(PH, -1), 1e7, 2.0 ** 26, 0.7853981633974483, 3 * PH, 1e-8, 355.0],
        'tan': [1.0, 1.5, 1.57, nxt(PH, -1), nxt(PH, -100), -1.5, 0.7853981633974483],
        'atan': [0.0, 1e-300, 0.3, 0.41421356237309503, 1.0, nxt(1.0), 2.0, 1e10, 1e300, -1e300],
        'asin': [0.0, 0.3, 0.5, nxt(0.5), nxt(0.5, -1), 0.9, nxt(1.0, -1), 1.0, -1.0, 1e-300],
        'acos': [0.0, 0.5, nxt(1.0, -1), 1.0, -1.0, -0.99],
        'sqrt': [0.0, 5e-324, 2.0, 1e-300, 0.5, 1.7976931348623157e308, 3.0],
        'sinh': [0.0, 1e-300, 1e-8, 0.5, 19.0, 20.0, 700.0, -700.0],
        'cosh': [0.0, 1e-8, 0.5, 19.0, 700.0, -700.0],
        'tanh': [0.0, 1e-300, 1e-8, 0.5, 18.99, 19.01, 30.0, -30.0, 400.0],
    }
    tasks, meta = [], []
    for name, xs in pts.items():
        for x in xs:
            tasks.append({'kind': 'eval', 'f': f'{name}(x)', 'X': [x, x]})
            meta.append((name, x))
    out = run(tasks)
    for (name, x), o in zip(meta, out):
        inside(o.get('r'), F(name, x), f'{name}({x!r})')
    return f'関数の値（境界・隣り合う浮動小数点数・非正規数・桁あふれの近く）：{len(tasks)} 点'


def gen(d, rnd):
    if d == 0:
        return rnd.choice(['x', 'x', str(rnd.randint(1, 4)), '0.1', 'pi'])
    r = rnd.random()
    if r < .2: return f'({gen(d-1, rnd)}+{gen(d-1, rnd)})'
    if r < .32: return f'({gen(d-1, rnd)}-{gen(d-1, rnd)})'
    if r < .45: return f'({gen(d-1, rnd)}*{gen(d-1, rnd)})'
    if r < .55: return f'({gen(d-1, rnd)})/({gen(d-1, rnd)})'
    if r < .62: return f'({gen(d-1, rnd)})^{rnd.choice(["2", "3", "(-1)", "(1/2)", "4"])}'
    return f'{rnd.choice(["sin", "cos", "exp", "ln", "sqrt", "atan", "tan", "abs", "sinh", "tanh", "floor"])}({gen(d-1, rnd)})'


def mpeval(src, x):
    """エンジンの式（parser の書き方）を mpmath で（実数の約束）。定まらなければ None"""
    s = src.replace('^', '**').replace('pi', 'PI')
    env = {'x': mp.mpf(x), 'PI': mp.pi, 'sin': mp.sin, 'cos': mp.cos, 'tan': mp.tan, 'exp': mp.exp, 'atan': mp.atan, 'sinh': mp.sinh,
           'tanh': mp.tanh, 'abs': abs, 'floor': mp.floor,
           'ln': lambda t: mp.log(t) if t > 0 else (_ for _ in ()).throw(ValueError()),
           'sqrt': lambda t: mp.sqrt(t) if t >= 0 else (_ for _ in ()).throw(ValueError())}
    try:
        v = eval(s.replace('**(1/2)', '**(mp.mpf(1)/2)'), {'__builtins__': {}, 'mp': mp}, env)
        if isinstance(v, mp.mpc):
            return None
        return v if mp.isfinite(v) else None
    except (ValueError, ZeroDivisionError, OverflowError, TypeError):
        return None


def check_random_intervals():
    rnd = random.Random(20261218)
    tasks, meta = [], []
    for _ in range(300):
        f = gen(rnd.choice([2, 3, 3, 4]), rnd)
        c = rnd.choice([rnd.uniform(-4, 4), 3.141592653589793 / 2, 3.141592653589793, -3.141592653589793 / 2, 0.0, 1.0])
        w = 10 ** rnd.uniform(-12, 0.5)
        X = [c - w * rnd.random(), c + w * rnd.random()]
        if X[0] > X[1]: X.reverse()
        tasks.append({'kind': 'eval', 'f': f, 'X': X})
        tasks.append({'kind': 'evalD', 'f': f, 'X': X})
        meta.append((f, X))
    out = run(tasks)
    proven = 0
    for k, (f, X) in enumerate(meta):
        r, rd = out[2 * k].get('r'), out[2 * k + 1].get('r')
        if r is None:
            continue
        proven += 1
        pts = [X[0], X[1]] + [X[0] + (X[1] - X[0]) * rnd.random() for _ in range(6)]
        for x in pts:
            v = mpeval(f, x)
            if v is None:
                viol.append(('区間で定義されると言ったのに、点で定まらない', f, X, x))
                continue
            inside(r, v, f'{f} on {X} at {x!r}')
            if rd is not None:
                mp.mp.dps = 60
                try:
                    dv = mp.diff(lambda t: mpeval(f, t), mp.mpf(x))
                except Exception:
                    continue
                if dv is not None and mp.isfinite(dv):
                    inside(rd, dv, f"d/dx {f} on {X} at {x!r}")
    return f'乱数の式 300 個を乱数の区間で（極値・0 の近く・幅 10⁻¹²〜3）：証明できたもの {proven} 個、値と導関数の包含'


def check_integrals():
    cases = [  # (f, [a, b], 真の値)
        ('sin x', ['0', 'pi'], mp.mpf(2)),
        ('e^x', ['0', '0.1'], mp.e ** mp.mpf('0.1') - 1),               # 端 0.1 は倍精度で表せない（真の端 1/10）
        ('x^2', ['0', 'sqrt 2'], 2 * mp.sqrt(2) / 3),
        ('sin x', ['1/3', 'pi/3'], mp.cos(mp.mpf(1) / 3) - mp.cos(mp.pi / 3)),
        ('e^(-1000000(x-0.123)^2)', ['-5', '5'], mp.sqrt(mp.pi) / 1000 * (mp.erf(1000 * (5 - mp.mpf('0.123'))) + mp.erf(1000 * (5 + mp.mpf('0.123')))) / 2),
        ('1/x', ['0.00000001', '1'], mp.log(mp.mpf(10) ** 8)),        # 特異点の近く
        ('sqrt(x)', ['0', '1'], mp.mpf(2) / 3),                        # 定義域の境界
        ('x', ['-1', '1'], mp.mpf(0)),                                # 0 を含む・値 0（厳密）
        ('x^3-x', ['-pi', '1/3'], (mp.mpf(1) / 3) ** 4 / 4 - (mp.mpf(1) / 3) ** 2 / 2 - (mp.pi ** 4 / 4 - mp.pi ** 2 / 2)),   # 多項式で端が無理数
        ('sin(50x)', ['0', '3'], (1 - mp.cos(150)) / 50),             # 振動
        ('e^x', ['-745', '-700'], mp.e ** -700 - mp.e ** -745),         # 非常に小さい値
        ('e^x', ['600', '700'], mp.e ** 700 - mp.e ** 600),             # 非常に大きい値
        ('(1-cos(x))/x^2', ['0.00000001', '1'], mp.quad(lambda t: (1 - mp.cos(t)) / t ** 2, [mp.mpf('1e-8'), 1])),   # 桁落ち
        ('floor(1/x)', ['0.1', '1'], mp.harmonic(10) - 1),
        ('abs(sin(x))', ['-2', '2'], 2 * (1 - mp.cos(2))),
        ('tan(x)', ['0', '1.5'], -mp.log(mp.cos(mp.mpf('1.5')))),        # 極の近く
        ('atan(x)', ['-1000', '1000'], mp.mpf(0)),
    ]
    out = run([{'kind': 'integral', 'f': f, 'ab': ab} for f, ab, _ in cases])
    global checked
    for (f, ab, ref), o in zip(cases, out):
        if o.get('status') == 'exact':   # 厳密な値（多項式・有理数の端）は範囲でなく値で
            checked += 1
            if abs(mp.mpf(o['value']) - ref) > mp.mpf('1e-15') * (1 + abs(ref)): viol.append((f'∫ {f} on {ab}（厳密）', o['value'], mp.nstr(ref, 20)))
            continue
        inside(o.get('r'), ref, f'∫ {f} on {ab}')
    return f'定積分の保証された範囲（真の端で、解析解・mpmath と）：{len(cases)} 個'


if __name__ == '__main__':
    for fn in (check_constants, check_points, check_random_intervals, check_integrals):
        print('  ' + fn())
    print(f'  包含を確かめた数 {checked}、証明できない（null）{len(nulls)}')
    for v in viol[:30]:
        print('  破れ', *[str(a)[:140] for a in v])
    print(f'保証の破れ {len(viol)} 件')
    sys.exit(1 if viol else 0)
