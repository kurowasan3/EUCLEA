"""数学エンジンの差分テスト：SymPy（記号）・mpmath（任意精度）を参照にして、エンジンの結果と突き合わせる（Phase 2、2026-12-17）

参照は実装と別の計算だが、無条件の正解ではない。
  - 実数の解析の約束をエンジンと合わせる（√・分数乗は負の数で定義しない。ただし分母が奇数の分数乗は実数の根。tests/audit_math_phase2.test.mjs と同じ）
  - 数値の積分の参照は、解析解のあるものだけを使う（mpmath の数値積分は跳びのある関数で誤る：floor(1/x) で確かめた）
  - 固有値の重複度は SymPy の平方因子分解、幾何的重複度は mpmath の特異値（60 桁）で数える（エンジンの厳密な方法とは別）

  python3 tests/differential_sympy.py        （tests/run.mjs から呼ぶ。失敗したら終了コード 1）
"""
import json, os, random, subprocess, sys, tempfile, math
import sympy as sp
import mpmath as mp

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
x = sp.Symbol('x', real=True)
lam = sp.Symbol('lam')
NS = {'x': x, 'Rational': sp.Rational, 'pi': sp.pi, 'E': sp.E, 'log': sp.log, 'Abs': sp.Abs, 'sin': sp.sin, 'cos': sp.cos, 'tan': sp.tan,
      'exp': sp.exp, 'sqrt': sp.sqrt, 'asin': sp.asin, 'acos': sp.acos, 'atan': sp.atan, 'sinh': sp.sinh, 'cosh': sp.cosh, 'tanh': sp.tanh,
      'floor': sp.floor, 'ceiling': sp.ceiling, 'sign': sp.sign}
fails = []


def fail(*a):
    fails.append(a)


def S(s, evaluate=True):
    # evaluate=False：SymPy の自動の簡約（(√(2x))² → 2x など、定義域を広げる）をさせない
    with sp.evaluate(evaluate):
        return eval(s, {'__builtins__': {}}, NS)


def dump(kind, cases):
    with tempfile.TemporaryDirectory() as d:
        i, o = os.path.join(d, 'in.json'), os.path.join(d, 'out.json')
        json.dump(cases, open(i, 'w'))
        subprocess.run(['node', os.path.join(ROOT, 'tests', 'differential_dump.mjs'), kind, i, o], check=True)
        return json.load(open(o))


# ---------------------------------------------------------------- 実数の値（エンジンと同じ約束）
class Undefined(Exception):
    pass


def _rpow(b, p, q):
    # b^(p/q)（p/q は既約）。負の底は q が奇数のときだけ実数の根
    b, p, q = mp.mpf(b), int(p), int(q)
    if b > 0:
        return mp.power(b, mp.mpf(p) / q)
    if b == 0:
        if p > 0:
            return mp.mpf(0)
        raise Undefined()
    if q % 2 == 1:
        r = mp.power(-b, mp.mpf(p) / q)
        return -r if p % 2 else r
    raise Undefined()


def _chk(v):
    if isinstance(v, mp.mpc):
        if abs(v.imag) > mp.mpf('1e-25') * (1 + abs(v.real)):
            raise Undefined()
        v = v.real
    if not mp.isfinite(v):
        raise Undefined()
    return v


MODS = {
    'sqrt': lambda t: mp.sqrt(t) if t >= 0 else (_ for _ in ()).throw(Undefined()),
    'log': lambda t: mp.log(t) if t > 0 else (_ for _ in ()).throw(Undefined()),
    'asin': lambda t: mp.asin(t) if abs(t) <= 1 else (_ for _ in ()).throw(Undefined()),
    'acos': lambda t: mp.acos(t) if abs(t) <= 1 else (_ for _ in ()).throw(Undefined()),
    'tan': lambda t: _chk(mp.tan(t)),
    'sign': mp.sign, 'floor': mp.floor, 'ceiling': mp.ceil,
    'DiracDelta': lambda t: mp.mpf(0) if t != 0 else (_ for _ in ()).throw(Undefined()),
}
RP = sp.Function('rpow')


def realize(e):
    """分数乗を rpow に（負の底を実数の約束で扱う）、整数でない記号の指数は負の底で未定義"""
    def rep(p):
        ex = p.exp
        if ex.is_number and not ex.is_Rational:
            with sp.evaluate(True):
                ex = sp.nsimplify(ex.doit(), rational=False) if ex.doit().is_Rational else ex.doit()
        if ex.is_Integer:
            return sp.Pow(p.base, ex, evaluate=False)
        if ex.is_Rational:
            return RP(p.base, ex.p, ex.q)
        return p
    return e.replace(lambda t: t.is_Pow, rep)


_cache = {}


def realval(e, xv):
    k = sp.srepr(e)
    if k not in _cache:
        ee = realize(e)
        try:
            _cache[k] = sp.lambdify(x, ee, modules=[dict(MODS, rpow=_rpow), 'mpmath'])
        except Exception:
            _cache[k] = None
    g = _cache[k]
    if g is None:
        return None
    mp.mp.dps = 40
    try:
        v = g(mp.mpf(str(xv)))
        fv = float(_chk(mp.mpf(v) if not isinstance(v, mp.mpc) else v))
        return fv if math.isfinite(fv) else None   # 倍精度で表せない大きさ（エンジンは定まらないとする）
    except (Undefined, ZeroDivisionError, ValueError, OverflowError, TypeError):
        return None


# ---------------------------------------------------------------- 1. 導関数（記号の微分と、別の経路の SymPy の微分）
def gen(d, rnd):
    if d == 0:
        return rnd.choice(['x', str(rnd.randint(1, 4)), 'x'])
    r = rnd.random()
    if r < .2: return f'({gen(d-1, rnd)}+{gen(d-1, rnd)})'
    if r < .35: return f'({gen(d-1, rnd)}*{gen(d-1, rnd)})'
    if r < .45: return f'({gen(d-1, rnd)})/({gen(d-1, rnd)})'
    if r < .55: return f'({gen(d-1, rnd)})^{rnd.choice(["2", "3", "(-1)", "(1/2)", "(3/2)", "(1/3)"])}'
    return f'{rnd.choice(["sin", "cos", "exp", "ln", "sqrt", "atan", "tan", "abs", "sinh"])}({gen(d-1, rnd)})'


def check_derivatives():
    rnd = random.Random(20261217)
    cur = ['x^7-3x^4+x-9', '(2x+1)^5', '1/x', 'x^(-3)', '(x^2+1)^(-2)', '(x-1)/(x+2)', '(x^2-1)/(x-1)', 'x/x', '1/(1/x)', 'sin(3x)^2', 'cos(x^2)',
           'tan(2x+1)', 'e^(x^2)', 'exp(-x)sin x', '2^x', 'x^x', 'ln(x)', 'ln(x^2)', 'log(abs(x))', 'sqrt(x)', 'sqrt(x^2)', 'sqrt(1-x^2)', 'x^(2/3)',
           'x^(1/3)', 'abs(x)', 'abs(x^2-1)', 'abs(sin x)', 'arcsin(x/3)', 'arccos(x/3)', 'arctan(x^2)', 'sinh(x)cosh(x)', 'tanh(1/x)',
           'sin(cos(tan(x)))', 'e^(sin(e^(x/3)))', 'ln(1+e^x)', 'sqrt(1+sqrt(1+x^2))', '(sin x)^(cos x)', 'x^2 ln(x)^3', '1/(1+e^(-x))',
           'x/(1+x^2)^(3/2)', 'sin(x)/x', '(1-cos x)/x^2', 'x*floor(x)', 'sign(x) x^2', '3', '0', 'pi x', 'x^0', '0*x', 'x^1.5', 'x^(-0.5)',
           '(x^3-x)^(1/3)', 'ln(sin x)', 'sqrt(sin(x))', '1/sin(x)', 'tan(x)cos(x)', 'e^(-1/x^2)', 'x sin(1/x)', 'x^(5/3)-x^(4/3)']
    cases = [{'f': f} for f in cur + [gen(rnd.choice([2, 3, 3, 4]), rnd) for _ in range(220)]]
    out = dump('func', cases)
    checked = 0
    for c in out:
        if 'error' in c or 'parseError' in c:
            continue
        f = S(c['sym'], evaluate=False)
        d1 = sp.diff(f, x)
        d2 = sp.diff(d1, x)
        for key, ref in (('f', f), ('d1', d1), ('d2', d2)):
            for xv, ev in c.get(key) or []:
                fv = realval(f, xv)
                rv = realval(ref, xv)
                fin = isinstance(ev, (int, float)) and ev is not None and math.isfinite(ev)
                if fv is None:
                    if fin:
                        fail('定義域の外で値を出す', c['src'], key, xv, ev)
                    continue
                if rv is None:
                    continue   # f は定まるが導関数は定まらない（角・尖点）
                if not fin:
                    # 参照は定まるがエンジンは NaN：f の値が非常に大きい・小さいなど以外は誤り
                    if key == 'f' or abs(rv) < 1e12:
                        fail('定義域の中で値を出さない', c['src'], key, xv, rv)
                    continue
                checked += 1
                if abs(ev - rv) > 1e-8 * (1 + abs(rv)):
                    fail('値が違う', c['src'], key, xv, ev, rv)
    return f'導関数：{len(out)} 式、{checked} 点（f・f′・f″）'


# ---------------------------------------------------------------- 2. 不定積分（記号で D(F) = f）
def check_antiderivatives():
    fs = ['x^5-2x+1', '3x^2/7', 'sin(3x)', 'cos(2x+1)/3', 'e^(2x-1)', 'exp(-x/2)', '5/(2x+3)', '2-1/(x-1)', 'sinh(2x)+cosh(x/3)', 'x+sin x+e^x',
          '-sin(x)+3cos(4x)', '1/(3-x)', 'e^x/2', '0.25 x^3 - 1/7', '(2x+1)^3', '7']
    out = dump('func', [{'f': f} for f in fs])
    n = 0
    for c in out:
        if not c.get('F'):
            fail('原始関数が無い', c['src'])
            continue
        dd = sp.simplify(sp.diff(S(c['F']), x) - S(c['sym']))
        # ln|u| の微分は u = 0 で zoo の Piecewise になる：定義域の点で 0 なら良い
        if dd != 0 and any(abs(realval(dd, t) or 0) > 1e-25 for t in (0.3, 1.7, 2.9, -2.2)):
            fail('D(F) ≠ f', c['src'], c['F'])
        n += 1
    return f'不定積分：{n} 式で D(F) = f（SymPy の簡約）'


# ---------------------------------------------------------------- 3. 定積分（解析解のあるもの）
def check_integrals():
    cases = [('x^20', '0', '1'), ('x^3-3x', '-2', '3'), ('x^2', '2', '-1'), ('sin x', '0', 'pi'), ('e^x', '0', '1'), ('1/(1+x^2)', '-1', '1'),
             ('sin(100x)', '0', '3'), ('sin(x)^2', '0', '2pi'), ('e^(-x^2)', '-10', '10'), ('e^(-10000(x-0.3)^2)', '0', '1'), ('sqrt(x)', '0', '1'),
             ('ln(x)', '0.0001', '1'), ('abs(x-0.5)', '0', '1'), ('floor(3x)', '0', '2'), ('sign(x-0.3)', '-1', '1'), ('e^(-x)', '0', '50'),
             ('cos(x) e^(-x/10)', '0', '100'), ('1/x', '1', '10'), ('cos(x)^(-2)', '0', '1.5'), ('floor(1/x)', '0.1', '1'), ('1/(x^2+0.000001)', '-1', '1'),
             ('sqrt(x^2)', '-1', '1'), ('x^(1/3)', '-1', '8')]
    out = dump('func', [{'f': f, 'interval': [a, b]} for f, a, b in cases])
    n = 0
    for (f, a, b), c in zip(cases, out):
        I = c.get('integral') or {}
        if I.get('status') not in ('exact', 'approx'):
            fail('積分しない', f, a, b, I)
            continue
        A, B = [S(t.replace('2pi', '2*pi').replace('^', '**')) for t in (a, b)]
        if f == 'x^(1/3)':
            ref = sp.Rational(3, 4) * (2 ** 4 - 1)   # 実数の立方根：∫_{−1}^8 x^{1/3} = (3/4)(8^{4/3} − 1)
        elif f == 'floor(1/x)':
            ref = sp.harmonic(10) - 1                # (1/(k+1), 1/k] で floor(1/x) = k
        elif f == 'floor(3x)':
            ref = sp.Rational(15, 3)                 # [k/3, (k+1)/3) で値 k（k = 0..5）、Σ k/3 = 5
        elif f == 'sign(x-0.3)':
            ref = sp.Rational(-13, 10) + sp.Rational(7, 10)
        else:
            ref = sp.integrate(S(c['sym']), (x, A, B))
        refv = float(sp.N(ref, 30))
        d = abs(I['value'] - refv)
        if I['status'] == 'exact' and d > 1e-15 * (1 + abs(refv)):
            fail('厳密な定積分が違う', f, a, b, I['value'], refv)
        if I['status'] == 'approx':
            if d > max(I['err'] or 0, 0):
                fail('誤差推定より本当の誤差が大きい', f, a, b, I['value'], refv, I['err'])
            if I.get('bound') and not (I['bound']['lo'] <= refv <= I['bound']['hi']):
                fail('保証された範囲の外', f, a, b, I['bound'], refv)
        n += 1
    return f'定積分：{n} 個（解析解と比べた）'


# ---------------------------------------------------------------- 4. 多項式（SymPy の多項式と）
def check_polys():
    rnd = random.Random(11)
    t = sp.Symbol('t')

    def rq():
        return sp.Rational(rnd.randint(-9, 9), rnd.choice([1, 1, 2, 3, 5]))
    cases = [{'a': a, 'b': b} for a, b in [([], ['1']), (['0'], ['1']), (['5'], ['3']), (['0', '0', '1'], ['0', '1']), (['1', '-2', '1'], ['-1', '1']),
                                           (['-1', '0', '0', '0', '1'], ['1', '0', '1']), (['0', '0', '0', '1'], ['0', '0', '1']), (['4', '0', '-4', '0', '1'], ['-2', '0', '1']),
                                           (['1', '0', '1'], ['2']), (['1', '2'], [])]]
    for _ in range(120):
        fac = []
        for _ in range(rnd.randint(1, 4)):
            k = rnd.random()
            f = (t - rq()) if k < .5 else (t ** 2 - rnd.randint(-5, 7)) if k < .8 else (t ** 3 + rq() * t + rq())
            fac.append(f ** rnd.choice([1, 1, 2, 3]))
        A = sp.Poly(sp.expand(rq() * sp.Mul(*fac)), t)
        B = sp.Poly(sp.expand(rq() * (t - rq()) ** rnd.randint(1, 2) * (fac[0] if rnd.random() < .5 else 1)), t)
        cases.append({'a': [str(c) for c in reversed(A.all_coeffs())], 'b': [str(c) for c in reversed(B.all_coeffs())]})
    out = dump('poly', cases)

    def E(lst):
        return sp.expand(sum(sp.Rational(c) * t ** i for i, c in enumerate(lst))) if lst else sp.Integer(0)
    for c, r in zip(cases, out):
        A, B = sp.Poly(E(c['a']), t, domain='QQ'), sp.Poly(E(c['b']), t, domain='QQ')
        ex = lambda p: sp.expand(p.as_expr())
        if sp.expand(E(r['mul']) - ex(A * B)) != 0: fail('積', c)
        if sp.expand(E(r['add']) - ex(A + B)) != 0: fail('和', c)
        if r['deg'] != (A.degree() if not A.is_zero else -1): fail('次数', c, r['deg'])
        if B.is_zero:
            if 'divErr' not in r: fail('零多項式で割れてしまう', c)
        else:
            q, rr = sp.div(A, B)
            if sp.expand(E(r['q']) - ex(q)) != 0 or sp.expand(E(r['r']) - ex(rr)) != 0: fail('商と余り', c)
        g = sp.gcd(A, B)
        g = g.monic() if not g.is_zero else g
        if sp.expand(E(r['gcd']) - ex(g)) != 0: fail('最大公約多項式', c)
        if A.degree() >= 1:
            sq = sp.Poly(sp.prod([f for f, k in sp.sqf_list(A)[1]]), t).monic()
            if sp.expand(E(r['sqf']) - ex(sq)) != 0: fail('平方因子の無い部分', c)
            if r['sturm'] != len(sp.real_roots(sq)): fail('シュトゥルム列（実根の数）', c, r['sturm'])
            allr = {}
            for z in A.all_roots():
                allr[z] = allr.get(z, 0) + 1
            ref = sorted([(complex(sp.N(z, 30)), k) for z, k in allr.items()], key=lambda z: (round(z[0].real, 7), round(z[0].imag, 7)))
            got = sorted([(complex(z['re'], z['im']), z['mult']) for z in r['roots']], key=lambda z: (round(z[0].real, 7), round(z[0].imag, 7)))
            if len(ref) != len(got) or any(abs(p[0] - q_[0]) > 1e-7 * (1 + abs(p[0])) or p[1] != q_[1] for p, q_ in zip(ref, got)): fail('根と重複度', c, ref, got)
            ratref = sorted([[str(z), k] for z, k in allr.items() if z.is_rational], key=lambda z: sp.Rational(z[0]))
            if sorted(r['rat'], key=lambda z: sp.Rational(z[0])) != ratref: fail('有理根', c, r['rat'], ratref)
    return f'多項式：{len(cases)} 組（積・和・次数・商と余り・最大公約多項式・平方因子・実根の数・根と重複度・有理根）'


# ---------------------------------------------------------------- 5. 行列（SymPy の厳密な計算と、mpmath の数値）
def check_matrices():
    rnd = random.Random(7)

    def mstr(Mx):
        return ';'.join(' '.join(str(e) for e in Mx.row(i)) for i in range(Mx.rows))
    C2 = sp.Matrix([[0, 2], [1, 0]])
    D3 = sp.Matrix([[0, 0, 2], [1, 0, 0], [0, 1, 0]])
    J = [sp.Matrix([[2, 1, 0], [0, 2, 0], [0, 0, 3]]), sp.Matrix([[2, 0, 0], [0, 2, 0], [0, 0, 3]]), sp.Matrix([[1, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 0], [0, 0, 0, 1]]),
         sp.diag(sp.Matrix([[0, -1], [1, 0]]), sp.Matrix([[0, -1], [1, 0]])), sp.Matrix([[0, -1, 1, 0], [1, 0, 0, 1], [0, 0, 0, -1], [0, 0, 1, 0]]),
         sp.diag(C2, C2), sp.Matrix(sp.BlockMatrix([[C2, sp.eye(2)], [sp.zeros(2), C2]])), sp.diag(D3, D3), sp.Matrix(sp.BlockMatrix([[D3, sp.eye(3)], [sp.zeros(3), D3]])),
         sp.diag(5, 5, 5, 5, 5), sp.zeros(3, 3), sp.Matrix([[7]]),
         # 最終レビュー：複素数のジョルダン型、根ごとに決められない因子 (λ²−2)(λ²−3)（√2 側だけジョルダン細胞）
         sp.Matrix(sp.BlockMatrix([[sp.Matrix([[1, -2], [1, 1]]), sp.eye(2)], [sp.zeros(2), sp.Matrix([[1, -2], [1, 1]])]])),
         sp.diag(sp.Matrix(sp.BlockMatrix([[C2, sp.eye(2)], [sp.zeros(2), C2]])), sp.Matrix([[0, 3], [1, 0]]), sp.Matrix([[0, 3], [1, 0]]))]
    cases = []
    for Jm in J:
        n = Jm.rows
        while True:
            Pm = sp.Matrix(n, n, lambda i, j: rnd.randint(-3, 3))
            if Pm.det() != 0:
                break
        cases += [Jm, Pm * Jm * Pm.inv()]
    for _ in range(50):
        n = rnd.randint(1, 5)
        Mx = sp.Matrix(n, n, lambda i, j: sp.Rational(rnd.randint(-6, 6), rnd.choice([1, 1, 1, 2, 3])))
        if rnd.random() < .3 and n > 1:
            Mx[n - 1, :] = Mx[0, :] * 2
        cases.append(Mx)
    for _ in range(6):
        cases.append(sp.Matrix(rnd.randint(1, 4), rnd.randint(1, 5), lambda i, j: rnd.randint(-4, 4)))
    out = dump('matrix', [mstr(Mx) for Mx in cases])
    mp.mp.dps = 60
    for Mx, r in zip(cases, out):
        n, m = Mx.shape
        if r['rank'] != Mx.rank(): fail('階数', r['s'])
        if [[sp.Rational(e) for e in row] for row in r['rref']] != Mx.rref()[0].tolist(): fail('簡約階段形', r['s'])
        if n != m:
            continue
        if sp.Rational(r['det']) != Mx.det(): fail('行列式', r['s'])
        if (r['inv'] is None) != (Mx.det() == 0): fail('逆行列の有無', r['s'])
        if r['inv'] and sp.Matrix([[sp.Rational(e) for e in row] for row in r['inv']]) != Mx.inv(): fail('逆行列', r['s'])
        cp = sum(sp.Rational(c) * lam ** k for k, c in enumerate(r['cp']))
        if sp.expand(cp - (lam * sp.eye(n) - Mx).det()) != 0: fail('固有多項式', r['s'])
        groups = []
        for fac, k in sp.sqf_list(sp.Poly(cp, lam))[1]:
            cs = [mp.mpf(sp.Rational(t).p) / sp.Rational(t).q for t in fac.all_coeffs()]
            for z in (mp.polyroots(cs, maxsteps=200, extraprec=300) if len(cs) > 2 else [-cs[1] / cs[0]]):
                groups.append([z, k])
        key = lambda z: (round(float(mp.re(z)), 6), round(float(mp.im(z)), 6))
        groups.sort(key=lambda g: key(g[0]))
        eig = sorted(r['eig'], key=lambda e: (round(e['re'], 6), round(e['im'], 6)))
        if len(groups) != len(eig) or any(abs(complex(g[0]) - complex(e['re'], e['im'])) > 1e-8 * (1 + abs(complex(g[0]))) or g[1] != e['mult'] for g, e in zip(groups, eig)):
            fail('固有値と代数的重複度', r['s'])
            continue
        Mm = mp.matrix([[mp.mpf(sp.Rational(e).p) / sp.Rational(e).q for e in Mx.row(i)] for i in range(n)])
        tot, allreal = 0, True
        sums = {}
        for (z, k), e in zip(groups, eig):
            real = abs(mp.im(z)) < mp.mpf('1e-25')
            allreal = allreal and real
            if e['real'] != real: fail('実数か複素数か', r['s'], e)
            sv = mp.svd_c(Mm - z * mp.eye(n), compute_uv=False)
            g = sum(1 for s_ in sv if abs(s_) < mp.mpf('1e-20') * (1 + mp.mnorm(Mm, 1)))
            tot += g
            if e['geom'] is not None and e['geom'] != g: fail('幾何的重複度', r['s'], e, g)
            if e['geom'] is None and e['geomSum'] is None: fail('幾何的重複度を出さない', r['s'], e)
            if e['geom'] is None and e['geomSum']:
                key = (e['mult'], e['geomSum']['sum'], e['geomSum']['of'])
                sums.setdefault(key, []).append(g)
        for (mult, sm, of), gs in sums.items():
            if len(gs) != of or sum(gs) != sm: fail('幾何的重複度の和', r['s'], (mult, sm, of), gs)
        dg = tot == n
        if r['diag']['ok'] != dg: fail('対角化', r['s'], r['diag'], dg)
        elif dg and (r['diag']['field'] == 'R') != allreal: fail('実数の範囲での対角化', r['s'], r['diag'])
    return f'行列：{len(cases)} 個（階数・簡約階段形・行列式・逆行列・固有多項式・固有値と重複度・実数か・幾何的重複度・対角化）'


if __name__ == '__main__':
    for fn in (check_derivatives, check_antiderivatives, check_integrals, check_polys, check_matrices):
        print('  ' + fn())
    from collections import Counter
    for k, v in Counter(f[0] for f in fails).items():
        print(f'  {k}: {v}')
    for f in fails[:40]:
        print('  NG', *[str(a)[:160] for a in f])
    print(f'不一致 {len(fails)} 件')
    sys.exit(1 if fails else 0)
